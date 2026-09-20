use crate::error::AppError;
use crate::handlers::upload::{normalize_folder_path, sanitize_filename, AppState};
use crate::models::{
    detect_media_type, DeviceCatalogRawOutput, DeviceCatalogResponse, DeviceStatusResponse,
    DeviceSyncProgress, DeviceSyncRequest,
};
use axum::{extract::State, http::StatusCode, Json};
use serde_json::json;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use tracing::{error, info, warn};
use uuid::Uuid;

/// Helper to locate the compiled wormhole-device-bridge binary
fn get_bridge_binary_path() -> PathBuf {
    // Check relative to current working directory
    let candidate = PathBuf::from("backend/bin/wormhole-device-bridge");
    if candidate.exists() {
        return candidate;
    }
    let candidate2 = PathBuf::from("bin/wormhole-device-bridge");
    if candidate2.exists() {
        return candidate2;
    }
    // Fallback: check ../backend/bin
    let candidate3 = PathBuf::from("../backend/bin/wormhole-device-bridge");
    if candidate3.exists() {
        return candidate3;
    }
    candidate
}

/// GET /api/device/status
pub async fn get_device_status(
    State(_state): State<AppState>,
) -> Result<Json<DeviceStatusResponse>, AppError> {
    let bridge_path = get_bridge_binary_path();

    if !bridge_path.exists() {
        return Ok(Json(DeviceStatusResponse {
            connected: false,
            name: None,
            model: None,
            locked: false,
            battery_level: None,
            total_files: None,
            error: Some("Device bridge helper is not compiled. Please run './run-all' to initialize.".to_string()),
        }));
    }

    let output = tokio::task::spawn_blocking(move || {
        Command::new(&bridge_path)
            .arg("status")
            .output()
    })
    .await
    .map_err(|e| AppError::Internal(format!("Failed to execute bridge task: {}", e)))?
    .map_err(|e| AppError::Internal(format!("Bridge process execution error: {}", e)))?;

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    match serde_json::from_str::<DeviceStatusResponse>(&stdout_str) {
        Ok(status) => Ok(Json(status)),
        Err(e) => {
            warn!("Failed to parse device status JSON: {} - output was: {}", e, stdout_str);
            Ok(Json(DeviceStatusResponse {
                connected: false,
                name: None,
                model: None,
                locked: false,
                battery_level: None,
                total_files: None,
                error: Some(format!("Could not read device status: {}", stdout_str.trim())),
            }))
        }
    }
}

/// GET /api/device/catalog
pub async fn get_device_catalog(
    State(state): State<AppState>,
) -> Result<Json<DeviceCatalogResponse>, AppError> {
    let bridge_path = get_bridge_binary_path();

    if !bridge_path.exists() {
        return Err(AppError::Internal(
            "wormhole-device-bridge executable not found. Please compile it with swiftc.".to_string(),
        ));
    }

    let output = tokio::task::spawn_blocking(move || {
        Command::new(&bridge_path)
            .arg("catalog")
            .output()
    })
    .await
    .map_err(|e| AppError::Internal(format!("Catalog task spawn error: {}", e)))?
    .map_err(|e| AppError::Internal(format!("Catalog execution failed: {}", e)))?;

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let mut raw_catalog: DeviceCatalogRawOutput = serde_json::from_str(&stdout_str).map_err(|e| {
        AppError::Internal(format!("Failed to parse catalog JSON: {} (Output: {})", e, stdout_str))
    })?;

    // Cross-reference with PostgreSQL database to find existing vault items
    let existing_records: Vec<(String, String)> = sqlx::query_as(
        "SELECT filename, folder_path FROM media_items WHERE upload_status = 'completed'",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut vault_lookup: HashMap<String, String> = HashMap::new();
    for (filename, folder_path) in existing_records {
        vault_lookup.insert(filename, folder_path);
    }

    let mut already_synced_count = 0;
    for file in &mut raw_catalog.files {
        if let Some(folder) = vault_lookup.get(&file.name) {
            file.already_in_vault = Some(true);
            file.vault_folder = Some(folder.clone());
            already_synced_count += 1;
        } else {
            file.already_in_vault = Some(false);
            file.vault_folder = None;
        }
    }

    let new_items_count = raw_catalog.files.len().saturating_sub(already_synced_count);

    Ok(Json(DeviceCatalogResponse {
        connected: raw_catalog.connected,
        device_name: raw_catalog.device_name,
        total_count: raw_catalog.total_count,
        already_synced_count,
        new_items_count,
        files: raw_catalog.files,
        error: raw_catalog.error,
    }))
}

/// GET /api/device/sync/status
pub async fn get_sync_status(
    State(state): State<AppState>,
) -> Result<Json<DeviceSyncProgress>, AppError> {
    let progress = state.sync_progress.read().await.clone();
    Ok(Json(progress))
}

/// POST /api/device/sync
pub async fn start_device_sync(
    State(state): State<AppState>,
    Json(payload): Json<DeviceSyncRequest>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    // Verify not already syncing
    {
        let progress = state.sync_progress.read().await;
        if progress.is_syncing {
            return Err(AppError::BadRequest(
                "An iPhone sync is already in progress. Please wait for it to complete.".to_string(),
            ));
        }
    }

    let bridge_path = get_bridge_binary_path();
    if !bridge_path.exists() {
        return Err(AppError::Internal(
            "wormhole-device-bridge executable not found.".to_string(),
        ));
    }

    // Fetch catalog to identify files
    let bridge_path_clone = bridge_path.clone();
    let catalog_output = tokio::task::spawn_blocking(move || {
        Command::new(&bridge_path_clone)
            .arg("catalog")
            .output()
    })
    .await
    .map_err(|e| AppError::Internal(format!("Catalog spawn error: {}", e)))?
    .map_err(|e| AppError::Internal(format!("Catalog error: {}", e)))?;

    let stdout_str = String::from_utf8_lossy(&catalog_output.stdout);
    let raw_catalog: DeviceCatalogRawOutput = serde_json::from_str(&stdout_str).map_err(|e| {
        AppError::Internal(format!("Failed to parse catalog JSON for sync: {}", e))
    })?;

    if !raw_catalog.connected || raw_catalog.files.is_empty() {
        return Err(AppError::BadRequest(
            "No files available to sync from iPhone. Ensure device is unlocked.".to_string(),
        ));
    }

    // Existing vault files lookup
    let existing_records: Vec<(String, String)> = sqlx::query_as(
        "SELECT filename, folder_path FROM media_items WHERE upload_status = 'completed'",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut vault_lookup: HashMap<String, String> = HashMap::new();
    for (filename, folder_path) in existing_records {
        vault_lookup.insert(filename, folder_path);
    }

    // Filter files according to request
    let only_new = payload.only_new.unwrap_or(true);
    let auto_year_month = payload.auto_year_month.unwrap_or(true);
    let base_folder = payload.base_folder.unwrap_or_else(|| "iPhone".to_string());
    let media_filter = payload.media_filter.unwrap_or_else(|| "all".to_string());
    let explicit_file_names = payload.file_names;

    let target_files: Vec<_> = raw_catalog
        .files
        .into_iter()
        .filter(|f| {
            // Check explicit names filter if provided
            if let Some(ref names) = explicit_file_names {
                if !names.contains(&f.name) {
                    return false;
                }
            }
            // Check only_new filter
            if only_new && vault_lookup.contains_key(&f.name) {
                return false;
            }
            // Check media type filter
            if media_filter == "photos" && f.is_movie {
                return false;
            }
            if media_filter == "videos" && !f.is_movie {
                return false;
            }
            true
        })
        .collect();

    if target_files.is_empty() {
        return Ok((
            StatusCode::OK,
            Json(json!({
                "status": "up_to_date",
                "message": "All photos are already synced to your Vault!",
                "total_files": 0
            })),
        ));
    }

    let total_count = target_files.len();
    let total_bytes: u64 = target_files.iter().map(|f| f.size_bytes.max(0) as u64).sum();

    // Reset progress state
    {
        let mut progress = state.sync_progress.write().await;
        *progress = DeviceSyncProgress {
            is_syncing: true,
            device_name: Some(raw_catalog.device_name.clone()),
            current_file: None,
            current_index: 0,
            total_files: total_count,
            bytes_synced: 0,
            total_bytes,
            current_folder: Some(base_folder.clone()),
            status: format!("Starting sync of {} files to S3 Vault...", total_count),
            error: None,
        };
    }

    // Spawn async background worker to stream files directly to S3
    let state_worker = state.clone();
    let device_name = raw_catalog.device_name;

    tokio::spawn(async move {
        info!("📱 Starting direct iPhone sync: {} files ({} MB) to S3 Vault...",
            total_count,
            total_bytes / (1024 * 1024)
        );

        let staging_dir = Path::new(".wormhole_staging");
        if !staging_dir.exists() {
            let _ = std::fs::create_dir_all(staging_dir);
        }

        let mut completed_files = 0;
        let mut bytes_transferred_so_far: u64 = 0;

        for (idx, file_meta) in target_files.into_iter().enumerate() {
            let file_index = idx + 1;
            let filename = file_meta.name.clone();

            // Determine target folder
            let effective_folder = if auto_year_month {
                normalize_folder_path(Some(&format!("{}/{}/{}", base_folder, file_meta.year, file_meta.month)))
            } else {
                normalize_folder_path(Some(&base_folder))
            };

            // Update progress
            {
                let mut p = state_worker.sync_progress.write().await;
                p.current_file = Some(filename.clone());
                p.current_index = file_index;
                p.current_folder = Some(effective_folder.clone());
                p.status = format!("Transferring [{}/{}] '{}' to S3...", file_index, total_count, filename);
            }

            let local_staged_path = staging_dir.join(&filename);
            let bridge = bridge_path.clone();
            let fname_for_dl = filename.clone();
            let dest_for_dl = local_staged_path.to_string_lossy().to_string();

            // 1. Download file from iPhone to staging buffer
            let dl_res = tokio::task::spawn_blocking(move || {
                Command::new(&bridge)
                    .arg("download")
                    .arg("--name")
                    .arg(&fname_for_dl)
                    .arg("--dest")
                    .arg(&dest_for_dl)
                    .output()
            })
            .await;

            let download_success = match dl_res {
                Ok(Ok(output)) => {
                    let out_str = String::from_utf8_lossy(&output.stdout);
                    out_str.contains("\"success\" : true") || local_staged_path.exists()
                }
                _ => false,
            };

            if !download_success || !local_staged_path.exists() {
                warn!("⚠️ Failed to download '{}' from iPhone, skipping to next file.", filename);
                continue;
            }

            // 2. Read bytes from local staging path
            let file_bytes = match tokio::fs::read(&local_staged_path).await {
                Ok(b) => b,
                Err(e) => {
                    warn!("⚠️ Could not read staged file '{}': {}", filename, e);
                    let _ = tokio::fs::remove_file(&local_staged_path).await;
                    continue;
                }
            };

            let actual_size = file_bytes.len() as i64;
            let mime_type = mime_guess::from_path(&filename)
                .first_or_octet_stream()
                .to_string();
            let media_type = detect_media_type(&mime_type, &filename);

            // 3. Upload directly to AWS S3
            let media_id = Uuid::new_v4();
            let sanitized_name = sanitize_filename(&filename);
            let s3_key = if effective_folder == "/" {
                format!("media/{}/{}", media_id, sanitized_name)
            } else {
                format!("{}/{}/{}", effective_folder, media_id, sanitized_name)
            };

            let upload_result = state_worker
                .s3
                .upload_file(&s3_key, &mime_type, file_bytes)
                .await;

            // Remove temporary staging file immediately
            let _ = tokio::fs::remove_file(&local_staged_path).await;

            let etag = match upload_result {
                Ok(e) => e,
                Err(e) => {
                    error!("❌ S3 upload failed for '{}': {}", filename, e);
                    continue;
                }
            };

            // 4. Save metadata to Postgres media_items
            let db_insert = sqlx::query!(
                r#"
                INSERT INTO media_items (
                    id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
                    media_type, width, height, duration_seconds, caption, tags,
                    is_favorite, upload_status, folder_path
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, false, 'completed', $14)
                ON CONFLICT (id) DO UPDATE SET upload_status = 'completed'
                "#,
                media_id,
                filename,
                s3_key,
                state_worker.s3.bucket,
                mime_type,
                actual_size,
                Some(etag),
                media_type,
                if file_meta.width > 0 { Some(file_meta.width) } else { None },
                if file_meta.height > 0 { Some(file_meta.height) } else { None },
                file_meta.duration_seconds.map(|d| d as f32),
                Some(format!("Imported from {}", device_name)),
                &vec!["iphone".to_string()] as &[String],
                effective_folder,
            )
            .execute(&state_worker.db)
            .await;

            if let Err(e) = db_insert {
                error!("❌ Failed to insert DB record for '{}': {}", filename, e);
            } else {
                completed_files += 1;
                bytes_transferred_so_far += actual_size as u64;
                info!("✅ Synced iPhone photo to S3: '{}' -> s3://{}/{}", filename, state_worker.s3.bucket, s3_key);
            }

            // Update running bytes
            {
                let mut p = state_worker.sync_progress.write().await;
                p.bytes_synced = bytes_transferred_so_far;
            }
        }

        // Mark completion
        {
            let mut p = state_worker.sync_progress.write().await;
            p.is_syncing = false;
            p.current_file = None;
            p.status = format!("Sync Complete! {} photos safely uploaded to S3 Vault.", completed_files);
        }

        info!("🎉 iPhone gallery sync completed: {} files synced directly to S3.", completed_files);
    });

    Ok((
        StatusCode::ACCEPTED,
        Json(json!({
            "status": "syncing",
            "message": format!("iPhone gallery sync started for {} files.", total_count),
            "total_files": total_count,
            "total_bytes": total_bytes
        })),
    ))
}
