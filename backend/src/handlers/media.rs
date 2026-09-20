use crate::error::AppError;
use crate::handlers::upload::AppState;
use crate::models::{
    FolderSummary, MediaFilterQuery, MediaItem, MediaItemResponse, PaginatedResponse, StorageStats,
    UpdateMediaRequest,
};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde_json::{json, Value};
use uuid::Uuid;

/// Helper to convert a MediaItem to MediaItemResponse with presigned URLs
async fn to_response(item: MediaItem, state: &AppState) -> Result<MediaItemResponse, AppError> {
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

    Ok(MediaItemResponse {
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
    })
}

/// GET /api/media
/// List media items with filtering, search, sorting, and pagination
pub async fn list_media(
    State(state): State<AppState>,
    Query(query): Query<MediaFilterQuery>,
) -> Result<Json<PaginatedResponse<MediaItemResponse>>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(50).clamp(1, 100);
    let offset = (page - 1) * limit;

    let search_pattern = query.search.as_ref().map(|s| format!("%{}%", s.trim().to_lowercase()));
    let media_type = query.media_type.as_deref();
    let is_favorite = query.is_favorite;
    let tag = query.tag.as_deref();
    let search_ref = search_pattern.as_deref();
    let folder_ref = match query.folder.as_deref() {
        Some(f) if f != "All" && !f.trim().is_empty() => Some(f.trim()),
        _ => None,
    };

    // Query total count
    let total: i64 = sqlx::query_scalar!(
        r#"
        SELECT COUNT(*)
        FROM media_items
        WHERE upload_status = 'completed'
          AND s3_bucket = $1
          AND ($2::TEXT IS NULL OR media_type = $2)
          AND ($3::BOOLEAN IS NULL OR is_favorite = $3)
          AND ($4::TEXT IS NULL OR $4 = ANY(tags))
          AND ($5::TEXT IS NULL OR (LOWER(filename) LIKE $5 OR LOWER(COALESCE(caption, '')) LIKE $5))
          AND ($6::TEXT IS NULL OR folder_path = $6)
        "#,
        state.s3.bucket,
        media_type as Option<&str>,
        is_favorite as Option<bool>,
        tag as Option<&str>,
        search_ref as Option<&str>,
        folder_ref as Option<&str>,
    )
    .fetch_one(&state.db)
    .await?
    .unwrap_or(0);

    // Fetch items with sorting
    let sort_order = query.sort.as_deref().unwrap_or("newest");
    let items = match sort_order {
        "oldest" => {
            sqlx::query_as!(
                MediaItem,
                r#"
                SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
                       media_type, width, height, duration_seconds, caption,
                       tags, is_favorite, upload_status, folder_path, created_at, updated_at
                FROM media_items
                WHERE upload_status = 'completed'
                  AND s3_bucket = $1
                  AND ($2::TEXT IS NULL OR media_type = $2)
                  AND ($3::BOOLEAN IS NULL OR is_favorite = $3)
                  AND ($4::TEXT IS NULL OR $4 = ANY(tags))
                  AND ($5::TEXT IS NULL OR (LOWER(filename) LIKE $5 OR LOWER(COALESCE(caption, '')) LIKE $5))
                  AND ($6::TEXT IS NULL OR folder_path = $6)
                ORDER BY created_at ASC
                LIMIT $7 OFFSET $8
                "#,
                state.s3.bucket,
                media_type as Option<&str>,
                is_favorite as Option<bool>,
                tag as Option<&str>,
                search_ref as Option<&str>,
                folder_ref as Option<&str>,
                limit,
                offset
            )
            .fetch_all(&state.db)
            .await?
        }
        "size_desc" => {
            sqlx::query_as!(
                MediaItem,
                r#"
                SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
                       media_type, width, height, duration_seconds, caption,
                       tags, is_favorite, upload_status, folder_path, created_at, updated_at
                FROM media_items
                WHERE upload_status = 'completed'
                  AND s3_bucket = $1
                  AND ($2::TEXT IS NULL OR media_type = $2)
                  AND ($3::BOOLEAN IS NULL OR is_favorite = $3)
                  AND ($4::TEXT IS NULL OR $4 = ANY(tags))
                  AND ($5::TEXT IS NULL OR (LOWER(filename) LIKE $5 OR LOWER(COALESCE(caption, '')) LIKE $5))
                  AND ($6::TEXT IS NULL OR folder_path = $6)
                ORDER BY size_bytes DESC
                LIMIT $7 OFFSET $8
                "#,
                state.s3.bucket,
                media_type as Option<&str>,
                is_favorite as Option<bool>,
                tag as Option<&str>,
                search_ref as Option<&str>,
                folder_ref as Option<&str>,
                limit,
                offset
            )
            .fetch_all(&state.db)
            .await?
        }
        "size_asc" => {
            sqlx::query_as!(
                MediaItem,
                r#"
                SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
                       media_type, width, height, duration_seconds, caption,
                       tags, is_favorite, upload_status, folder_path, created_at, updated_at
                FROM media_items
                WHERE upload_status = 'completed'
                  AND s3_bucket = $1
                  AND ($2::TEXT IS NULL OR media_type = $2)
                  AND ($3::BOOLEAN IS NULL OR is_favorite = $3)
                  AND ($4::TEXT IS NULL OR $4 = ANY(tags))
                  AND ($5::TEXT IS NULL OR (LOWER(filename) LIKE $5 OR LOWER(COALESCE(caption, '')) LIKE $5))
                  AND ($6::TEXT IS NULL OR folder_path = $6)
                ORDER BY size_bytes ASC
                LIMIT $7 OFFSET $8
                "#,
                state.s3.bucket,
                media_type as Option<&str>,
                is_favorite as Option<bool>,
                tag as Option<&str>,
                search_ref as Option<&str>,
                folder_ref as Option<&str>,
                limit,
                offset
            )
            .fetch_all(&state.db)
            .await?
        }
        "name" => {
            sqlx::query_as!(
                MediaItem,
                r#"
                SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
                       media_type, width, height, duration_seconds, caption,
                       tags, is_favorite, upload_status, folder_path, created_at, updated_at
                FROM media_items
                WHERE upload_status = 'completed'
                  AND s3_bucket = $1
                  AND ($2::TEXT IS NULL OR media_type = $2)
                  AND ($3::BOOLEAN IS NULL OR is_favorite = $3)
                  AND ($4::TEXT IS NULL OR $4 = ANY(tags))
                  AND ($5::TEXT IS NULL OR (LOWER(filename) LIKE $5 OR LOWER(COALESCE(caption, '')) LIKE $5))
                  AND ($6::TEXT IS NULL OR folder_path = $6)
                ORDER BY LOWER(filename) ASC
                LIMIT $7 OFFSET $8
                "#,
                state.s3.bucket,
                media_type as Option<&str>,
                is_favorite as Option<bool>,
                tag as Option<&str>,
                search_ref as Option<&str>,
                folder_ref as Option<&str>,
                limit,
                offset
            )
            .fetch_all(&state.db)
            .await?
        }
        _ => {
            // Default: newest first
            sqlx::query_as!(
                MediaItem,
                r#"
                SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
                       media_type, width, height, duration_seconds, caption,
                       tags, is_favorite, upload_status, folder_path, created_at, updated_at
                FROM media_items
                WHERE upload_status = 'completed'
                  AND s3_bucket = $1
                  AND ($2::TEXT IS NULL OR media_type = $2)
                  AND ($3::BOOLEAN IS NULL OR is_favorite = $3)
                  AND ($4::TEXT IS NULL OR $4 = ANY(tags))
                  AND ($5::TEXT IS NULL OR (LOWER(filename) LIKE $5 OR LOWER(COALESCE(caption, '')) LIKE $5))
                  AND ($6::TEXT IS NULL OR folder_path = $6)
                ORDER BY created_at DESC
                LIMIT $7 OFFSET $8
                "#,
                state.s3.bucket,
                media_type as Option<&str>,
                is_favorite as Option<bool>,
                tag as Option<&str>,
                search_ref as Option<&str>,
                folder_ref as Option<&str>,
                limit,
                offset
            )
            .fetch_all(&state.db)
            .await?
        }
    };

    let mut response_items = Vec::with_capacity(items.len());
    for item in items {
        response_items.push(to_response(item, &state).await?);
    }

    let total_pages = (total as f64 / limit as f64).ceil() as i64;

    Ok(Json(PaginatedResponse {
        items: response_items,
        total,
        page,
        limit,
        total_pages,
    }))
}

/// GET /api/media/:id
/// Get single media item details and fresh signed URLs
pub async fn get_media(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<MediaItemResponse>, AppError> {
    let item = sqlx::query_as!(
        MediaItem,
        r#"
        SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
               media_type, width, height, duration_seconds, caption,
               tags, is_favorite, upload_status, folder_path, created_at, updated_at
        FROM media_items
        WHERE id = $1
        "#,
        id
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Media not found".to_string()))?;

    let response = to_response(item, &state).await?;
    Ok(Json(response))
}

/// PATCH /api/media/:id
/// Update media tags, caption, favorite status, or move to folder
pub async fn update_media(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateMediaRequest>,
) -> Result<Json<MediaItemResponse>, AppError> {
    let tags_slice = payload.tags.as_deref();
    let folder_normalized = payload
        .folder_path
        .as_deref()
        .map(|f| crate::handlers::upload::normalize_folder_path(Some(f)));

    let item = sqlx::query_as!(
        MediaItem,
        r#"
        UPDATE media_items
        SET
            caption = COALESCE($2, caption),
            is_favorite = COALESCE($3, is_favorite),
            tags = COALESCE($4, tags),
            folder_path = COALESCE($5, folder_path),
            updated_at = NOW()
        WHERE id = $1
        RETURNING
            id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
            media_type, width, height, duration_seconds, caption,
            tags, is_favorite, upload_status, folder_path, created_at, updated_at
        "#,
        id,
        payload.caption,
        payload.is_favorite,
        tags_slice,
        folder_normalized.as_deref(),
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Media not found".to_string()))?;

    let response = to_response(item, &state).await?;
    Ok(Json(response))
}

/// DELETE /api/media/:id
/// Delete object from S3 and remove record from database
pub async fn delete_media(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    let item = sqlx::query_as!(
        MediaItem,
        r#"
        SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
               media_type, width, height, duration_seconds, caption,
               tags, is_favorite, upload_status, folder_path, created_at, updated_at
        FROM media_items
        WHERE id = $1
        "#,
        id
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Media not found".to_string()))?;

    // Attempt S3 deletion
    if let Err(e) = state.s3.delete_object(&item.s3_key).await {
        tracing::warn!("Failed to delete S3 object {}: {:?}", item.s3_key, e);
    }

    // Delete from database
    sqlx::query!(
        r#"
        DELETE FROM media_items
        WHERE id = $1
        "#,
        id
    )
    .execute(&state.db)
    .await?;

    Ok(Json(json!({
        "success": true,
        "deleted_id": id
    })))
}

/// GET /api/stats
/// Overall storage analytics & usage breakdown
pub async fn get_stats(State(state): State<AppState>) -> Result<Json<StorageStats>, AppError> {
    let stats = sqlx::query_as!(
        StorageStats,
        r#"
        SELECT
            COALESCE(COUNT(*), 0)::BIGINT as "total_items!",
            COALESCE(SUM(size_bytes), 0)::BIGINT as "total_bytes!",
            COALESCE(COUNT(*) FILTER (WHERE media_type = 'image'), 0)::BIGINT as "images_count!",
            COALESCE(COUNT(*) FILTER (WHERE media_type = 'video'), 0)::BIGINT as "videos_count!",
            COALESCE(COUNT(*) FILTER (WHERE media_type = 'audio'), 0)::BIGINT as "audio_count!",
            COALESCE(COUNT(*) FILTER (WHERE media_type = 'document'), 0)::BIGINT as "documents_count!",
            COALESCE(COUNT(*) FILTER (WHERE is_favorite = true), 0)::BIGINT as "favorites_count!",
            COALESCE(COUNT(DISTINCT folder_path) FILTER (WHERE folder_path != '/'), 0)::BIGINT as "folders_count!"
        FROM media_items
        WHERE upload_status = 'completed'
          AND s3_bucket = $1
        "#,
        state.s3.bucket
    )
    .fetch_one(&state.db)
    .await?;

    Ok(Json(stats))
}

/// GET /api/folders
/// Returns a list of all distinct folders with item counts and total size
pub async fn list_folders(
    State(state): State<AppState>,
) -> Result<Json<Vec<FolderSummary>>, AppError> {
    let folders = sqlx::query_as!(
        FolderSummary,
        r#"
        SELECT
            folder_path,
            COUNT(*)::BIGINT as "items_count!",
            COALESCE(SUM(size_bytes), 0)::BIGINT as "total_bytes!"
        FROM media_items
        WHERE upload_status = 'completed'
          AND s3_bucket = $1
        GROUP BY folder_path
        ORDER BY (CASE WHEN folder_path = '/' THEN 0 ELSE 1 END), folder_path ASC
        "#,
        state.s3.bucket
    )
    .fetch_all(&state.db)
    .await?;

    Ok(Json(folders))
}

#[derive(Debug, serde::Deserialize)]
pub struct DeleteFolderQuery {
    pub path: String,
}

/// DELETE /api/folders?path=<folder_path>
/// Deletes all items inside a folder from S3 and database
pub async fn delete_folder(
    State(state): State<AppState>,
    Query(query): Query<DeleteFolderQuery>,
) -> Result<Json<Value>, AppError> {
    let folder_path = query.path.trim().trim_matches('/');
    if folder_path.is_empty() || folder_path == "/" {
        return Err(AppError::BadRequest("Cannot delete root directory".to_string()));
    }

    let items = sqlx::query!(
        r#"
        SELECT id, s3_key
        FROM media_items
        WHERE s3_bucket = $1
          AND (folder_path = $2 OR folder_path LIKE $3)
        "#,
        state.s3.bucket,
        folder_path,
        format!("{}/%", folder_path)
    )
    .fetch_all(&state.db)
    .await?;

    for item in &items {
        if let Err(e) = state.s3.delete_object(&item.s3_key).await {
            tracing::warn!("Failed to delete S3 object {}: {:?}", item.s3_key, e);
        }
    }

    let deleted_count = sqlx::query!(
        r#"
        DELETE FROM media_items
        WHERE s3_bucket = $1
          AND (folder_path = $2 OR folder_path LIKE $3)
        "#,
        state.s3.bucket,
        folder_path,
        format!("{}/%", folder_path)
    )
    .execute(&state.db)
    .await?
    .rows_affected();

    Ok(Json(json!({
        "success": true,
        "folder_path": folder_path,
        "deleted_count": deleted_count
    })))
}

/// GET /api/media/:id/preview
/// Returns a browser-renderable image preview (automatically converting HEIC/HEIF to JPEG and caching it).
pub async fn preview_media(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<axum::response::Response, AppError> {
    let item = sqlx::query_as!(
        MediaItem,
        r#"
        SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
               media_type, width, height, duration_seconds, caption,
               tags, is_favorite, upload_status, folder_path, created_at, updated_at
        FROM media_items
        WHERE id = $1
        "#,
        id
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Media not found".to_string()))?;

    let lower_name = item.filename.to_lowercase();
    let is_heic = lower_name.ends_with(".heic")
        || lower_name.ends_with(".heif")
        || item.mime_type.to_lowercase().contains("heic")
        || item.mime_type.to_lowercase().contains("heif");

    if is_heic {
        let cache_dir = std::path::Path::new(".cache").join("previews");
        if let Err(e) = tokio::fs::create_dir_all(&cache_dir).await {
            tracing::warn!("Failed to create preview cache dir: {:?}", e);
        }
        let cached_jpg = cache_dir.join(format!("{}.jpg", id));

        if cached_jpg.exists() {
            if let Ok(bytes) = tokio::fs::read(&cached_jpg).await {
                return axum::response::Response::builder()
                    .header(axum::http::header::CONTENT_TYPE, "image/jpeg")
                    .header(axum::http::header::CACHE_CONTROL, "public, max-age=86400")
                    .header(
                        axum::http::header::CONTENT_DISPOSITION,
                        format!("inline; filename=\"{}.jpg\"", item.filename),
                    )
                    .body(axum::body::Body::from(bytes))
                    .map_err(|e| AppError::Internal(format!("Failed to build response: {}", e)));
            }
        }

        // Fetch original from S3
        let (raw_bytes, _) = state.s3.get_object_bytes(&item.s3_key).await?;

        // Write temporary heic file
        let temp_heic = cache_dir.join(format!("{}.heic", id));
        if let Ok(_) = tokio::fs::write(&temp_heic, &raw_bytes).await {
            // Try sips first (macOS native)
            let sips_res = tokio::process::Command::new("sips")
                .arg("-s")
                .arg("format")
                .arg("jpeg")
                .arg(&temp_heic)
                .arg("--out")
                .arg(&cached_jpg)
                .status()
                .await;

            let converted = match sips_res {
                Ok(status) if status.success() => true,
                _ => {
                    // Fallback to ffmpeg
                    let ffmpeg_res = tokio::process::Command::new("ffmpeg")
                        .arg("-y")
                        .arg("-i")
                        .arg(&temp_heic)
                        .arg("-frames:v")
                        .arg("1")
                        .arg(&cached_jpg)
                        .status()
                        .await;
                    matches!(ffmpeg_res, Ok(status) if status.success())
                }
            };

            let _ = tokio::fs::remove_file(&temp_heic).await;

            if converted && cached_jpg.exists() {
                if let Ok(bytes) = tokio::fs::read(&cached_jpg).await {
                    return axum::response::Response::builder()
                        .header(axum::http::header::CONTENT_TYPE, "image/jpeg")
                        .header(axum::http::header::CACHE_CONTROL, "public, max-age=86400")
                        .header(
                            axum::http::header::CONTENT_DISPOSITION,
                            format!("inline; filename=\"{}.jpg\"", item.filename),
                        )
                        .body(axum::body::Body::from(bytes))
                        .map_err(|e| AppError::Internal(format!("Failed to build response: {}", e)));
                }
            }
        }
    }

    // Default: stream original file
    let (bytes, mime) = state.s3.get_object_bytes(&item.s3_key).await?;

    let response = axum::response::Response::builder()
        .header(axum::http::header::CONTENT_TYPE, mime)
        .header(
            axum::http::header::CONTENT_DISPOSITION,
            format!("inline; filename=\"{}\"", item.filename),
        )
        .header(axum::http::header::CACHE_CONTROL, "public, max-age=86400")
        .body(axum::body::Body::from(bytes))
        .map_err(|e| AppError::Internal(format!("Failed to build response: {}", e)))?;

    Ok(response)
}

/// GET /api/media/:id/stream
/// Streams the media file directly to the client (converting HEIC to JPEG)
pub async fn stream_media(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<axum::response::Response, AppError> {
    preview_media(State(state), Path(id)).await
}

/// GET /api/media/:id/download
/// Serves the file as a downloadable attachment
pub async fn download_media(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<axum::response::Response, AppError> {
    let item = sqlx::query_as!(
        MediaItem,
        r#"
        SELECT id, filename, s3_key, s3_bucket, mime_type, size_bytes, etag,
               media_type, width, height, duration_seconds, caption,
               tags, is_favorite, upload_status, folder_path, created_at, updated_at
        FROM media_items
        WHERE id = $1
        "#,
        id
    )
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Media not found".to_string()))?;

    let (bytes, mime) = state.s3.get_object_bytes(&item.s3_key).await?;

    let response = axum::response::Response::builder()
        .header(axum::http::header::CONTENT_TYPE, mime)
        .header(
            axum::http::header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{}\"", item.filename),
        )
        .body(axum::body::Body::from(bytes))
        .map_err(|e| AppError::Internal(format!("Failed to build response: {}", e)))?;

    Ok(response)
}
