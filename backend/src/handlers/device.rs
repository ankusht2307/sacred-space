use crate::error::AppError;
use crate::handlers::upload::{normalize_folder_path, sanitize_filename, AppState};
use crate::models::{
    detect_media_type, DeviceCatalogRawOutput, DeviceCatalogResponse, DeviceMediaFile,
    DeviceStatusResponse, DeviceSyncProgress, DeviceSyncRequest,
};
use axum::{extract::State, http::StatusCode, Json};
use serde_json::json;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use tracing::{error, info, warn};
use uuid::Uuid;

/// Helper to locate the compiled sacred-space-device-bridge binary
fn get_bridge_binary_path() -> PathBuf {
    // Check relative to current working directory
    let candidate = PathBuf::from("backend/bin/sacred-space-device-bridge");
    if candidate.exists() {
        return candidate;
    }
    let candidate2 = PathBuf::from("bin/sacred-space-device-bridge");
    if candidate2.exists() {
        return candidate2;
    }
    // Fallback: check ../backend/bin
    let candidate3 = PathBuf::from("../backend/bin/sacred-space-device-bridge");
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
            "sacred-space-device-bridge executable not found. Please compile it with swiftc.".to_string(),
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

#[derive(Debug, serde::Deserialize)]
#[serde(tag = "event")]
enum BridgeWorkerEvent {
    #[serde(rename = "ready")]
    Ready {
        #[serde(rename = "deviceName")]
        _device_name: Option<String>,
        #[serde(rename = "totalFiles")]
        _total_files: Option<usize>,
    },
    #[serde(rename = "download_completed")]
    DownloadCompleted {
        success: bool,
        name: String,
        path: Option<String>,
        #[serde(rename = "sizeBytes")]
        _size_bytes: Option<i64>,
        error: Option<String>,
    },
    #[serde(rename = "disconnected")]
    Disconnected {
        error: Option<String>,
    },
}

async fn cleanup_staging(dir: &Path) {
    if let Ok(mut entries) = tokio::fs::read_dir(dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let _ = tokio::fs::remove_file(entry.path()).await;
        }
    }
}

async fn process_upload_and_index(
    state: AppState,
    local_path: PathBuf,
    filename: String,
    file_meta: DeviceMediaFile,
    effective_folder: String,
    device_name: String,
) -> Result<(String, u64, String), (String, String)> {
    // 1. Read bytes from local staging path
    let file_bytes = match tokio::fs::read(&local_path).await {
        Ok(b) => b,
        Err(e) => {
            let _ = tokio::fs::remove_file(&local_path).await;
            return Err((filename, format!("Could not read staged file: {}", e)));
        }
    };

    let actual_size = file_bytes.len() as i64;
    let mime_type = mime_guess::from_path(&filename)
        .first_or_octet_stream()
        .to_string();
    let media_type = detect_media_type(&mime_type, &filename);

    // 2. Upload directly to AWS S3
    let media_id = Uuid::new_v4();
    let sanitized_name = sanitize_filename(&filename);
    let s3_key = if effective_folder == "/" {
        format!("media/{}/{}", media_id, sanitized_name)
    } else {
        format!("{}/{}/{}", effective_folder, media_id, sanitized_name)
    };

    let upload_result = state
        .s3
        .upload_file(&s3_key, &mime_type, file_bytes)
        .await;

    // 3. Remove temporary staging file immediately to ensure bounded disk usage
    let _ = tokio::fs::remove_file(&local_path).await;

    let etag = match upload_result {
        Ok(e) => e,
        Err(e) => {
            return Err((filename, format!("S3 upload failed: {}", e)));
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
        state.s3.bucket,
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
    .execute(&state.db)
    .await;

    match db_insert {
        Ok(_) => Ok((filename, actual_size as u64, s3_key)),
        Err(e) => Err((filename, format!("DB insert failed: {}", e))),
    }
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
            "sacred-space-device-bridge executable not found.".to_string(),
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

    // Reset progress state & control flags
    state.sync_cancel_flag.store(false, std::sync::atomic::Ordering::SeqCst);
    state.sync_pause_flag.store(false, std::sync::atomic::Ordering::SeqCst);

    {
        let mut progress = state.sync_progress.write().await;
        *progress = DeviceSyncProgress {
            is_syncing: true,
            is_paused: false,
            is_cancelled: false,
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

    // Spawn async background worker to stream files directly to S3 via persistent Swift worker
    let state_worker = state.clone();
    let device_name = raw_catalog.device_name;

    tokio::spawn(async move {
        info!(
            "📱 Starting high-speed pipelined iPhone sync: {} files ({} MB) to S3 Vault...",
            total_count,
            total_bytes / (1024 * 1024)
        );

        let staging_dir = PathBuf::from(".sacred_space_staging");
        if !staging_dir.exists() {
            let _ = tokio::fs::create_dir_all(&staging_dir).await;
        }

        // Clean any leftover files in staging directory from prior interrupted runs
        cleanup_staging(&staging_dir).await;

        // Spawn persistent Swift bridge worker
        let mut child = match tokio::process::Command::new(&bridge_path)
            .arg("worker")
            .arg("--dest-dir")
            .arg(".sacred_space_staging")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
        {
            Ok(c) => c,
            Err(e) => {
                error!("❌ Failed to spawn sacred-space-device-bridge worker: {}", e);
                let mut p = state_worker.sync_progress.write().await;
                p.is_syncing = false;
                p.status = format!("Failed to spawn device bridge: {}", e);
                p.error = Some(e.to_string());
                return;
            }
        };

        let mut stdin = match child.stdin.take() {
            Some(s) => s,
            None => {
                error!("❌ Failed to capture stdin from bridge child process");
                let mut p = state_worker.sync_progress.write().await;
                p.is_syncing = false;
                p.status = "Failed to open device bridge stdin".to_string();
                return;
            }
        };

        let stdout = match child.stdout.take() {
            Some(s) => s,
            None => {
                error!("❌ Failed to capture stdout from bridge child process");
                let mut p = state_worker.sync_progress.write().await;
                p.is_syncing = false;
                p.status = "Failed to open device bridge stdout".to_string();
                return;
            }
        };

        use tokio::io::AsyncBufReadExt;
        use tokio::io::AsyncWriteExt;
        use tokio::io::BufReader;

        let mut lines = BufReader::new(stdout).lines();

        // 1. Wait for {"event": "ready"}
        {
            let mut p = state_worker.sync_progress.write().await;
            p.status = "Connecting to iPhone ImageCaptureCore session...".to_string();
        }

        let ready_timeout = tokio::time::Duration::from_secs(35);
        let ready_result = tokio::time::timeout(ready_timeout, async {
            while let Ok(Some(line)) = lines.next_line().await {
                if let Ok(BridgeWorkerEvent::Ready { .. }) = serde_json::from_str::<BridgeWorkerEvent>(&line) {
                    return true;
                }
            }
            false
        })
        .await;

        match ready_result {
            Ok(true) => {
                info!("⚡ Bridge worker ready! Beginning pipelined concurrent sync...");
            }
            Ok(false) => {
                error!("❌ Bridge worker closed before emitting 'ready' event.");
                let _ = child.kill().await;
                let mut p = state_worker.sync_progress.write().await;
                p.is_syncing = false;
                p.status = "Failed to initialize ImageCaptureCore worker.".to_string();
                return;
            }
            Err(_) => {
                error!("❌ Timeout waiting for Bridge worker ready event.");
                let _ = child.kill().await;
                let mut p = state_worker.sync_progress.write().await;
                p.is_syncing = false;
                p.status = "Timeout waiting for iPhone camera session.".to_string();
                return;
            }
        }

        // Map target files by name for O(1) metadata lookup
        let mut meta_by_name: HashMap<String, DeviceMediaFile> = HashMap::new();
        let mut ordered_names: Vec<String> = Vec::new();
        for file in target_files {
            ordered_names.push(file.name.clone());
            meta_by_name.insert(file.name.clone(), file);
        }

        const MAX_IN_FLIGHT: usize = 4;
        let mut in_flight: usize = 0;
        let mut next_dispatch_idx: usize = 0;
        let mut completed_files: usize = 0;
        let mut bytes_transferred_so_far: u64 = 0;
        let mut upload_tasks: tokio::task::JoinSet<Result<(String, u64, String), (String, String)>> =
            tokio::task::JoinSet::new();
        let mut is_disconnected = false;

        loop {
            // Check cancellation request
            if state_worker.sync_cancel_flag.load(std::sync::atomic::Ordering::SeqCst) {
                info!("🛑 iPhone sync cancelled by user after {} completed files.", completed_files);
                let _ = stdin.write_all(b"{\"cmd\": \"cancel\"}\n").await;
                let _ = child.kill().await;
                upload_tasks.abort_all();
                cleanup_staging(&staging_dir).await;
                let mut p = state_worker.sync_progress.write().await;
                p.is_syncing = false;
                p.is_paused = false;
                p.is_cancelled = true;
                p.current_file = None;
                p.status = format!("Sync cancelled by user. {} photos uploaded to Vault.", completed_files);
                return;
            }

            let is_paused = state_worker.sync_pause_flag.load(std::sync::atomic::Ordering::SeqCst);

            // If not paused and not disconnected, dispatch downloads to fill the bounded pipeline
            if !is_paused && !is_disconnected {
                while in_flight < MAX_IN_FLIGHT && next_dispatch_idx < total_count {
                    let file_name = &ordered_names[next_dispatch_idx];
                    next_dispatch_idx += 1;
                    in_flight += 1;

                    let staged_path = staging_dir.join(file_name);
                    let cmd_json = json!({
                        "cmd": "download",
                        "name": file_name,
                        "dest": staged_path.to_string_lossy()
                    });
                    let mut cmd_line = cmd_json.to_string();
                    cmd_line.push('\n');

                    if let Err(e) = stdin.write_all(cmd_line.as_bytes()).await {
                        error!("Failed to write download command to bridge stdin: {}", e);
                        in_flight = in_flight.saturating_sub(1);
                        break;
                    }
                    let _ = stdin.flush().await;
                }
            }

            // Check if all files dispatched and all in-flight finished
            if (next_dispatch_idx >= total_count || is_disconnected) && in_flight == 0 && upload_tasks.is_empty() {
                break;
            }

            // Event-driven coordination
            tokio::select! {
                // Branch 1: An S3 upload task completed
                Some(upload_res) = upload_tasks.join_next(), if !upload_tasks.is_empty() => {
                    in_flight = in_flight.saturating_sub(1);
                    match upload_res {
                        Ok(Ok((fname, size, s3_key))) => {
                            completed_files += 1;
                            bytes_transferred_so_far += size;
                            info!("✅ Synced iPhone photo to S3: '{}' -> s3://{}/{}", fname, state_worker.s3.bucket, s3_key);
                            let mut p = state_worker.sync_progress.write().await;
                            p.current_index = completed_files;
                            p.bytes_synced = bytes_transferred_so_far;
                            p.current_file = Some(fname.clone());
                            p.status = format!("Synced [{}/{}] '{}' to S3 Vault", completed_files, total_count, fname);
                        }
                        Ok(Err((fname, err_msg))) => {
                            error!("❌ S3 upload/DB insert failed for '{}': {}", fname, err_msg);
                        }
                        Err(join_err) => {
                            error!("❌ Upload join task panicked or failed: {}", join_err);
                        }
                    }
                }

                // Branch 2: Bridge stdout emitted an event
                line_res = lines.next_line() => {
                    match line_res {
                        Ok(Some(line)) => {
                            match serde_json::from_str::<BridgeWorkerEvent>(&line) {
                                Ok(BridgeWorkerEvent::DownloadCompleted { success, name, path, _size_bytes: _, error }) => {
                                    if success {
                                        let local_path = path.map(PathBuf::from).unwrap_or_else(|| staging_dir.join(&name));
                                        if let Some(file_meta) = meta_by_name.get(&name).cloned() {
                                            let effective_folder = if auto_year_month {
                                                normalize_folder_path(Some(&format!("{}/{}/{}", base_folder, file_meta.year, file_meta.month)))
                                            } else {
                                                normalize_folder_path(Some(&base_folder))
                                            };

                                            let state_clone = state_worker.clone();
                                            let dev_name = device_name.clone();
                                            let fname = name.clone();

                                            // Spawn concurrent upload task
                                            upload_tasks.spawn(async move {
                                                process_upload_and_index(
                                                    state_clone,
                                                    local_path,
                                                    fname,
                                                    file_meta,
                                                    effective_folder,
                                                    dev_name
                                                ).await
                                            });
                                        } else {
                                            warn!("⚠️ Metadata missing for completed download '{}'", name);
                                            in_flight = in_flight.saturating_sub(1);
                                        }
                                    } else {
                                        warn!("⚠️ Failed to download '{}' from iPhone: {:?}", name, error);
                                        in_flight = in_flight.saturating_sub(1);
                                    }
                                }
                                Ok(BridgeWorkerEvent::Disconnected { error }) => {
                                    warn!("⚠️ iPhone disconnected during sync: {:?}", error);
                                    is_disconnected = true;
                                }
                                Ok(BridgeWorkerEvent::Ready { .. }) => {
                                    // Already handled during initialization
                                }
                                Err(_) => {
                                    // Diagnostic or non-event output, ignore
                                }
                            }
                        }
                        Ok(None) => {
                            // Child stdout closed
                            info!("Bridge stdout closed.");
                            break;
                        }
                        Err(e) => {
                            error!("Error reading bridge stdout: {}", e);
                            break;
                        }
                    }
                }

                // Branch 3: Sleep tick when paused to allow checking cancel/pause flags
                _ = tokio::time::sleep(tokio::time::Duration::from_millis(250)), if is_paused => {
                    // Loop continues and checks flags
                }
            }
        }

        // Send exit to child and clean up
        let _ = stdin.write_all(b"{\"cmd\": \"exit\"}\n").await;
        let _ = child.wait().await;
        cleanup_staging(&staging_dir).await;

        // Final status update
        let mut p = state_worker.sync_progress.write().await;
        p.is_syncing = false;
        p.is_paused = false;
        p.current_file = None;
        if is_disconnected {
            p.status = format!("Sync stopped: iPhone was disconnected. {} photos uploaded.", completed_files);
        } else {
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

/// POST /api/device/sync/pause
pub async fn pause_device_sync(
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut progress = state.sync_progress.write().await;
    if !progress.is_syncing {
        return Err(AppError::BadRequest("No active sync in progress to pause.".to_string()));
    }
    state.sync_pause_flag.store(true, std::sync::atomic::Ordering::SeqCst);
    progress.is_paused = true;
    progress.status = "Sync paused by user. Click Resume to continue.".to_string();
    info!("⏸️ iPhone sync paused by user request.");
    Ok(Json(json!({
        "status": "paused",
        "message": "iPhone sync paused."
    })))
}

/// POST /api/device/sync/resume
pub async fn resume_device_sync(
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut progress = state.sync_progress.write().await;
    if !progress.is_syncing {
        return Err(AppError::BadRequest("No active sync in progress to resume.".to_string()));
    }
    state.sync_pause_flag.store(false, std::sync::atomic::Ordering::SeqCst);
    progress.is_paused = false;
    progress.status = "Resuming sync...".to_string();
    info!("▶️ iPhone sync resumed by user request.");
    Ok(Json(json!({
        "status": "resumed",
        "message": "iPhone sync resumed."
    })))
}

/// POST /api/device/sync/cancel
pub async fn cancel_device_sync(
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    state.sync_cancel_flag.store(true, std::sync::atomic::Ordering::SeqCst);
    state.sync_pause_flag.store(false, std::sync::atomic::Ordering::SeqCst);
    let mut progress = state.sync_progress.write().await;
    progress.is_syncing = false;
    progress.is_paused = false;
    progress.is_cancelled = true;
    progress.status = "Sync cancelled by user.".to_string();
    info!("🛑 iPhone sync cancelled by user request.");
    Ok(Json(json!({
        "status": "cancelled",
        "message": "iPhone sync cancelled."
    })))
}
