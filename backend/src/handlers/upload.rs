use crate::config::Config;
use crate::error::AppError;
use crate::models::{
    detect_media_type, AbortMultipartRequest, CompleteMultipartRequest, CompleteUploadRequest,
    CreateUploadRequest, CreateUploadResponse, InitiateMultipartRequest,
    InitiateMultipartResponse, MediaItem, MediaItemResponse, PresignPartRequest,
    PresignPartResponse,
};
use crate::s3::S3Storage;
use axum::{extract::State, Json};
use sqlx::PgPool;
use std::sync::Arc;
use uuid::Uuid;


#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub s3: Arc<S3Storage>,
    pub config: Arc<Config>,
    pub sync_progress: Arc<tokio::sync::RwLock<crate::models::DeviceSyncProgress>>,
    pub sync_cancel_flag: Arc<std::sync::atomic::AtomicBool>,
    pub sync_pause_flag: Arc<std::sync::atomic::AtomicBool>,
}

pub fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect()
}

pub fn normalize_folder_path(path: Option<&str>) -> String {
    match path {
        Some(p) => {
            let trimmed = p.trim().trim_matches('/');
            if trimmed.is_empty() {
                "/".to_string()
            } else {
                let clean_parts: Vec<String> = trimmed
                    .split('/')
                    .map(|seg| seg.trim())
                    .filter(|seg| !seg.is_empty() && *seg != "..")
                    .map(|seg| sanitize_filename(seg))
                    .collect();
                if clean_parts.is_empty() {
                    "/".to_string()
                } else {
                    clean_parts.join("/")
                }
            }
        }
        None => "/".to_string(),
    }
}

/// POST /api/uploads/presign
/// Prepares a pending upload record and returns a Presigned S3 PUT URL for direct client upload
pub async fn presign_upload(
    State(state): State<AppState>,
    Json(payload): Json<CreateUploadRequest>,
) -> Result<Json<CreateUploadResponse>, AppError> {
    if payload.filename.trim().is_empty() {
        return Err(AppError::BadRequest("Filename cannot be empty".to_string()));
    }

    if payload.size_bytes <= 0 {
        return Err(AppError::BadRequest("Size must be greater than 0".to_string()));
    }

    let upload_id = Uuid::new_v4();
    let sanitized_name = sanitize_filename(&payload.filename);
    let folder_path = normalize_folder_path(payload.folder_path.as_deref());
    let s3_key = if folder_path == "/" {
        format!("media/{}/{}", upload_id, sanitized_name)
    } else {
        format!("{}/{}/{}", folder_path, upload_id, sanitized_name)
    };

    let mime_type = payload.mime_type.unwrap_or_else(|| {
        mime_guess::from_path(&payload.filename)
            .first_or_octet_stream()
            .to_string()
    });

    let media_type = detect_media_type(&mime_type, &payload.filename);
    let expiry_secs = state.config.presigned_upload_expiry_secs;

    // Generate S3 Presigned URL
    let presigned_url = state
        .s3
        .generate_presigned_upload_url(&s3_key, &mime_type, expiry_secs)
        .await?;

    // Create pending database record
    sqlx::query!(
        r#"
        INSERT INTO media_items (
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, media_type, upload_status, folder_path
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)
        "#,
        upload_id,
        payload.filename,
        s3_key,
        state.s3.bucket,
        mime_type,
        payload.size_bytes,
        media_type,
        folder_path,
    )
    .execute(&state.db)
    .await?;

    tracing::info!(
        "📥 Presigned upload: '{}' ({:.2} MB) in folder '{}' [S3 Key: {}]",
        payload.filename,
        payload.size_bytes as f64 / (1024.0 * 1024.0),
        folder_path,
        s3_key
    );

    Ok(Json(CreateUploadResponse {
        upload_id,
        s3_key,
        s3_bucket: state.s3.bucket.clone(),
        presigned_url,
        expires_in_secs: expiry_secs,
        folder_path,
    }))
}

/// POST /api/uploads/complete
/// Marks upload as complete and stores extracted metadata (dimensions, duration, tags)
pub async fn complete_upload(
    State(state): State<AppState>,
    Json(payload): Json<CompleteUploadRequest>,
) -> Result<Json<MediaItemResponse>, AppError> {
    let tags = payload.tags.unwrap_or_default();

    let item = sqlx::query_as!(
        MediaItem,
        r#"
        UPDATE media_items
        SET
            upload_status = 'completed',
            etag = COALESCE($2, etag),
            width = COALESCE($3, width),
            height = COALESCE($4, height),
            duration_seconds = COALESCE($5, duration_seconds),
            caption = COALESCE($6, caption),
            tags = $7,
            updated_at = NOW()
        WHERE id = $1
        RETURNING
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
            media_type, width, height, duration_seconds, caption,
            tags, is_favorite, upload_status, folder_path, created_at, updated_at
        "#,
        payload.upload_id,
        payload.etag,
        payload.width,
        payload.height,
        payload.duration_seconds,
        payload.caption,
        &tags[..],
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Upload not found".to_string()))?;

    let total_count: i64 = sqlx::query_scalar!(
        "SELECT COUNT(*) FROM media_items WHERE s3_bucket = $1 AND upload_status = 'completed'",
        state.s3.bucket
    )
    .fetch_one(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or(0);


    tracing::info!(
        "✅ Upload Completed: '{}' ({:.2} MB) in folder '{}' [Total Vault Items: {}]",
        item.filename,
        item.size_bytes as f64 / (1024.0 * 1024.0),
        item.folder_path,
        total_count
    );

    let download_url = state
        .s3
        .generate_presigned_download_url(
            &item.s3_key,
            &item.filename,
            state.config.presigned_download_expiry_secs,
        )
        .await?;

    let stream_url = state
        .s3
        .generate_presigned_view_url(
            &item.s3_key,
            &item.filename,
            state.config.presigned_download_expiry_secs,
        )
        .await?;

    Ok(Json(MediaItemResponse {
        id: item.id,
        filename: item.filename,
        s3_key: item.s3_key,
        mime_type: item.mime_type,
        size_bytes: item.size_bytes,
        media_type: item.media_type,
        width: item.width,
        height: item.height,
        duration_seconds: item.duration_seconds,
        caption: item.caption,
        tags: item.tags,
        is_favorite: item.is_favorite,
        upload_status: item.upload_status,
        folder_path: item.folder_path,
        created_at: item.created_at,
        updated_at: item.updated_at,
        download_url,
        stream_url,
    }))
}

/// POST /api/uploads/direct
/// Accepts multipart form upload, streams directly into S3/MinIO via backend S3 client,
/// records into PostgreSQL, and returns the completed MediaItemResponse.
pub async fn direct_upload(
    State(state): State<AppState>,
    mut multipart: axum::extract::Multipart,
) -> Result<Json<MediaItemResponse>, AppError> {
    let mut file_data: Option<Vec<u8>> = None;
    let mut filename: Option<String> = None;
    let mut mime_type: Option<String> = None;
    let mut caption: Option<String> = None;
    let mut raw_folder_path: Option<String> = None;
    let mut tags: Vec<String> = Vec::new();

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart read error: {}", e)))?
    {
        let name = field.name().unwrap_or_default().to_string();
        if name == "file" {
            filename = field.file_name().map(|s| s.to_string());
            mime_type = field.content_type().map(|s| s.to_string());
            let data = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("Failed to read file bytes: {}", e)))?;
            file_data = Some(data.to_vec());
        } else if name == "caption" {
            let text = field.text().await.unwrap_or_default();
            if !text.trim().is_empty() {
                caption = Some(text.trim().to_string());
            }
        } else if name == "folder_path" {
            let text = field.text().await.unwrap_or_default();
            if !text.trim().is_empty() {
                raw_folder_path = Some(text.trim().to_string());
            }
        } else if name == "tags" {
            let text = field.text().await.unwrap_or_default();
            tags = text
                .split(',')
                .map(|t| t.trim().trim_start_matches('#').to_string())
                .filter(|t| !t.is_empty())
                .collect();
        }
    }

    let bytes = file_data
        .ok_or_else(|| AppError::BadRequest("No file field provided in multipart form".to_string()))?;
    let raw_filename = filename.unwrap_or_else(|| "upload.bin".to_string());
    let size_bytes = bytes.len() as i64;
    let upload_id = Uuid::new_v4();
    let sanitized_name = sanitize_filename(&raw_filename);
    let folder_path = normalize_folder_path(raw_folder_path.as_deref());
    let s3_key = if folder_path == "/" {
        format!("media/{}/{}", upload_id, sanitized_name)
    } else {
        format!("{}/{}/{}", folder_path, upload_id, sanitized_name)
    };

    let mime = mime_type.unwrap_or_else(|| {
        mime_guess::from_path(&raw_filename)
            .first_or_octet_stream()
            .to_string()
    });

    let media_type = detect_media_type(&mime, &raw_filename);

    // Upload to S3
    let etag = state.s3.put_object_data(&s3_key, &mime, bytes).await?;

    // Insert completed record into database
    let item = sqlx::query_as!(
        MediaItem,
        r#"
        INSERT INTO media_items (
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
            media_type, caption, tags, is_favorite, upload_status, folder_path
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, 'completed', $11)
        RETURNING
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
            media_type, width, height, duration_seconds, caption,
            tags, is_favorite, upload_status, folder_path, created_at, updated_at
        "#,
        upload_id,
        raw_filename,
        s3_key,
        state.s3.bucket,
        mime,
        size_bytes,
        Some(etag),
        media_type,
        caption,
        &tags[..],
        folder_path,
    )
    .fetch_one(&state.db)
    .await?;

    let download_url = state
        .s3
        .generate_presigned_download_url(
            &item.s3_key,
            &item.filename,
            state.config.presigned_download_expiry_secs,
        )
        .await?;

    let stream_url = state
        .s3
        .generate_presigned_view_url(
            &item.s3_key,
            &item.filename,
            state.config.presigned_download_expiry_secs,
        )
        .await?;

    Ok(Json(MediaItemResponse {
        id: item.id,
        filename: item.filename,
        s3_key: item.s3_key,
        mime_type: item.mime_type,
        size_bytes: item.size_bytes,
        media_type: item.media_type,
        width: item.width,
        height: item.height,
        duration_seconds: item.duration_seconds,
        caption: item.caption,
        tags: item.tags,
        is_favorite: item.is_favorite,
        upload_status: item.upload_status,
        folder_path: item.folder_path,
        created_at: item.created_at,
        updated_at: item.updated_at,
        download_url,
        stream_url,
    }))
}

/// POST /api/uploads/multipart/initiate
/// Initiates S3 multipart upload for large files (> 5 GB or multi-gigabyte media)
pub async fn initiate_multipart_upload(
    State(state): State<AppState>,
    Json(payload): Json<InitiateMultipartRequest>,
) -> Result<Json<InitiateMultipartResponse>, AppError> {
    if payload.filename.trim().is_empty() {
        return Err(AppError::BadRequest("Filename cannot be empty".to_string()));
    }

    if payload.size_bytes <= 0 {
        return Err(AppError::BadRequest("Size must be greater than 0".to_string()));
    }

    let upload_id = Uuid::new_v4();
    let sanitized_name = sanitize_filename(&payload.filename);
    let folder_path = normalize_folder_path(payload.folder_path.as_deref());
    let s3_key = if folder_path == "/" {
        format!("media/{}/{}", upload_id, sanitized_name)
    } else {
        format!("{}/{}/{}", folder_path, upload_id, sanitized_name)
    };

    let mime_type = payload.mime_type.unwrap_or_else(|| {
        mime_guess::from_path(&payload.filename)
            .first_or_octet_stream()
            .to_string()
    });

    let media_type = detect_media_type(&mime_type, &payload.filename);

    // Call S3 to initiate multipart upload
    let s3_upload_id = state
        .s3
        .create_multipart_upload(&s3_key, &mime_type)
        .await?;

    // Standard part size: 50 MB
    let part_size_bytes = 50 * 1024 * 1024;
    let total_parts = ((payload.size_bytes as f64) / (part_size_bytes as f64)).ceil() as u32;

    // Record in database with s3_upload_id
    sqlx::query!(
        r#"
        INSERT INTO media_items (
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, media_type, upload_status, folder_path, s3_upload_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, $9)
        "#,
        upload_id,
        payload.filename,
        s3_key,
        state.s3.bucket,
        mime_type,
        payload.size_bytes,
        media_type,
        folder_path,
        s3_upload_id
    )
    .execute(&state.db)
    .await?;

    tracing::info!(
        "📦 [Multipart Initiated] '{}' ({:.2} GB, {} parts of {} MB) -> S3 Key: '{}'",
        payload.filename,
        payload.size_bytes as f64 / (1024.0 * 1024.0 * 1024.0),
        total_parts,
        part_size_bytes / (1024 * 1024),
        s3_key
    );

    Ok(Json(InitiateMultipartResponse {
        upload_id,
        s3_key,
        s3_bucket: state.s3.bucket.clone(),
        s3_upload_id,
        part_size_bytes,
        total_parts,
        folder_path,
    }))
}

/// POST /api/uploads/multipart/part-url
/// Returns a presigned PUT URL for a specific part number
pub async fn presign_multipart_part(
    State(state): State<AppState>,
    Json(payload): Json<PresignPartRequest>,
) -> Result<Json<PresignPartResponse>, AppError> {
    if payload.part_number < 1 || payload.part_number > 10000 {
        return Err(AppError::BadRequest("Part number must be between 1 and 10000".to_string()));
    }

    let record = sqlx::query!(
        "SELECT s3_key, s3_upload_id, filename FROM media_items WHERE id = $1 AND s3_bucket = $2",
        payload.upload_id,
        state.s3.bucket
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Upload not found".to_string()))?;

    let s3_upload_id = record
        .s3_upload_id
        .ok_or_else(|| AppError::BadRequest("Item is not a multipart upload".to_string()))?;

    let expiry_secs = state.config.presigned_upload_expiry_secs;
    let presigned_url = state
        .s3
        .generate_presigned_part_url(&record.s3_key, &s3_upload_id, payload.part_number, expiry_secs)
        .await?;

    Ok(Json(PresignPartResponse {
        presigned_url,
        part_number: payload.part_number,
    }))
}

/// POST /api/uploads/multipart/complete
/// Assembles all parts in S3, marks upload completed, and records metadata
pub async fn complete_multipart_upload(
    State(state): State<AppState>,
    Json(payload): Json<CompleteMultipartRequest>,
) -> Result<Json<MediaItemResponse>, AppError> {
    let record = sqlx::query!(
        "SELECT s3_key, s3_upload_id, filename, size_bytes, folder_path FROM media_items WHERE id = $1 AND s3_bucket = $2",
        payload.upload_id,
        state.s3.bucket
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Upload not found".to_string()))?;

    let s3_upload_id = record
        .s3_upload_id
        .ok_or_else(|| AppError::BadRequest("Item is not a multipart upload".to_string()))?;

    let parts: Vec<(i32, String)> = payload
        .parts
        .into_iter()
        .map(|p| (p.part_number, p.etag))
        .collect();

    // Call S3 to complete multipart assembly
    let final_etag = state
        .s3
        .complete_multipart_upload(&record.s3_key, &s3_upload_id, parts)
        .await?;

    let tags = payload.tags.unwrap_or_default();

    let item = sqlx::query_as!(
        MediaItem,
        r#"
        UPDATE media_items
        SET
            upload_status = 'completed',
            etag = COALESCE($2, etag),
            width = COALESCE($3, width),
            height = COALESCE($4, height),
            duration_seconds = COALESCE($5, duration_seconds),
            caption = COALESCE($6, caption),
            tags = $7,
            updated_at = NOW()
        WHERE id = $1
        RETURNING
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
            media_type, width, height, duration_seconds, caption,
            tags, is_favorite, upload_status, folder_path, created_at, updated_at
        "#,
        payload.upload_id,
        final_etag,
        payload.width,
        payload.height,
        payload.duration_seconds,
        payload.caption,
        &tags[..],
    )
    .fetch_one(&state.db)
    .await?;

    let total_count: i64 = sqlx::query_scalar!(
        "SELECT COUNT(*) FROM media_items WHERE s3_bucket = $1 AND upload_status = 'completed'",
        state.s3.bucket
    )
    .fetch_one(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or(0);


    tracing::info!(
        "🎉 [Multipart Complete] '{}' ({:.2} GB) stored in folder '{}' [Total Vault Items: {}]",
        item.filename,
        item.size_bytes as f64 / (1024.0 * 1024.0 * 1024.0),
        item.folder_path,
        total_count
    );

    let download_url = state
        .s3
        .generate_presigned_download_url(
            &item.s3_key,
            &item.filename,
            state.config.presigned_download_expiry_secs,
        )
        .await?;

    let stream_url = state
        .s3
        .generate_presigned_view_url(
            &item.s3_key,
            &item.filename,
            state.config.presigned_download_expiry_secs,
        )
        .await?;

    Ok(Json(MediaItemResponse {
        id: item.id,
        filename: item.filename,
        s3_key: item.s3_key,
        mime_type: item.mime_type,
        size_bytes: item.size_bytes,
        media_type: item.media_type,
        width: item.width,
        height: item.height,
        duration_seconds: item.duration_seconds,
        caption: item.caption,
        tags: item.tags,
        is_favorite: item.is_favorite,
        upload_status: item.upload_status,
        folder_path: item.folder_path,
        created_at: item.created_at,
        updated_at: item.updated_at,
        download_url,
        stream_url,
    }))
}

/// POST /api/uploads/multipart/abort
/// Aborts multipart upload and removes pending DB record
pub async fn abort_multipart_upload(
    State(state): State<AppState>,
    Json(payload): Json<AbortMultipartRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    let record = sqlx::query!(
        "SELECT s3_key, s3_upload_id FROM media_items WHERE id = $1 AND s3_bucket = $2",
        payload.upload_id,
        state.s3.bucket
    )
    .fetch_optional(&state.db)
    .await?;

    if let Some(r) = record {
        if let Some(s3_upload_id) = r.s3_upload_id {
            let _ = state.s3.abort_multipart_upload(&r.s3_key, &s3_upload_id).await;
        }
        let _ = sqlx::query!("DELETE FROM media_items WHERE id = $1", payload.upload_id)
            .execute(&state.db)
            .await;
    }

    Ok(Json(serde_json::json!({ "status": "aborted" })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_filename() {
        assert_eq!(sanitize_filename("my photo.jpg"), "my_photo.jpg");
        assert_eq!(sanitize_filename("vacation/2024#@!.png"), "vacation_2024___.png");
        assert_eq!(sanitize_filename("normal-file_123.mp4"), "normal-file_123.mp4");
    }

    #[test]
    fn test_normalize_folder_path() {
        assert_eq!(normalize_folder_path(None), "/");
        assert_eq!(normalize_folder_path(Some("")), "/");
        assert_eq!(normalize_folder_path(Some("/")), "/");
        assert_eq!(normalize_folder_path(Some("vacation")), "vacation");
        assert_eq!(normalize_folder_path(Some("/vacation/tokyo/")), "vacation/tokyo");
        assert_eq!(normalize_folder_path(Some("my photos/2024")), "my_photos/2024");
    }
}
