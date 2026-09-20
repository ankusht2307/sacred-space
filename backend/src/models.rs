use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct MediaItem {
    pub id: Uuid,
    pub filename: String,
    pub s3_key: String,
    pub s3_bucket: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub etag: Option<String>,
    pub media_type: String, // 'image', 'video', 'audio', 'document', 'other'
    pub width: Option<i32>,
    pub height: Option<i32>,
    pub duration_seconds: Option<f32>,
    pub caption: Option<String>,
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub upload_status: String,
    pub folder_path: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaItemResponse {
    pub id: Uuid,
    pub filename: String,
    pub s3_key: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub media_type: String,
    pub width: Option<i32>,
    pub height: Option<i32>,
    pub duration_seconds: Option<f32>,
    pub caption: Option<String>,
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub upload_status: String,
    pub folder_path: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub download_url: String,
    pub stream_url: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateUploadRequest {
    pub filename: String,
    pub mime_type: Option<String>,
    pub size_bytes: i64,
    pub folder_path: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CreateUploadResponse {
    pub upload_id: Uuid,
    pub s3_key: String,
    pub s3_bucket: String,
    pub presigned_url: String,
    pub expires_in_secs: u64,
    pub folder_path: String,
}

#[derive(Debug, Deserialize)]
pub struct CompleteUploadRequest {
    pub upload_id: Uuid,
    pub etag: Option<String>,
    pub width: Option<i32>,
    pub height: Option<i32>,
    pub duration_seconds: Option<f32>,
    pub caption: Option<String>,
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateMediaRequest {
    pub caption: Option<String>,
    pub tags: Option<Vec<String>>,
    pub is_favorite: Option<bool>,
    pub folder_path: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct MediaFilterQuery {
    pub media_type: Option<String>,
    pub is_favorite: Option<bool>,
    pub search: Option<String>,
    pub tag: Option<String>,
    pub folder: Option<String>,
    pub sort: Option<String>, // 'newest', 'oldest', 'size_asc', 'size_desc', 'name'
    pub page: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct PaginatedResponse<T> {
    pub items: Vec<T>,
    pub total: i64,
    pub page: i64,
    pub limit: i64,
    pub total_pages: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderSummary {
    pub folder_path: String,
    pub items_count: i64,
    pub total_bytes: i64,
}

#[derive(Debug, Serialize, FromRow)]
pub struct StorageStats {
    pub total_items: i64,
    pub total_bytes: i64,
    pub images_count: i64,
    pub videos_count: i64,
    pub audio_count: i64,
    pub documents_count: i64,
    pub favorites_count: i64,
    pub folders_count: i64,
}

#[derive(Debug, Deserialize)]
pub struct InitiateMultipartRequest {
    pub filename: String,
    pub mime_type: Option<String>,
    pub size_bytes: i64,
    pub folder_path: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct InitiateMultipartResponse {
    pub upload_id: Uuid,
    pub s3_key: String,
    pub s3_bucket: String,
    pub s3_upload_id: String,
    pub part_size_bytes: u64,
    pub total_parts: u32,
    pub folder_path: String,
}

#[derive(Debug, Deserialize)]
pub struct PresignPartRequest {
    pub upload_id: Uuid,
    pub part_number: i32,
}

#[derive(Debug, Serialize)]
pub struct PresignPartResponse {
    pub presigned_url: String,
    pub part_number: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompletedPartItem {
    pub part_number: i32,
    pub etag: String,
}

#[derive(Debug, Deserialize)]
pub struct CompleteMultipartRequest {
    pub upload_id: Uuid,
    pub parts: Vec<CompletedPartItem>,
    pub caption: Option<String>,
    pub tags: Option<Vec<String>>,
    pub width: Option<i32>,
    pub height: Option<i32>,
    pub duration_seconds: Option<f32>,
}

#[derive(Debug, Deserialize)]
pub struct AbortMultipartRequest {
    pub upload_id: Uuid,
}


pub fn detect_media_type(mime: &str, filename: &str) -> String {
    let lower_mime = mime.to_lowercase();
    let lower_name = filename.to_lowercase();

    if lower_mime.starts_with("image/")
        || lower_name.ends_with(".jpg")
        || lower_name.ends_with(".jpeg")
        || lower_name.ends_with(".png")
        || lower_name.ends_with(".gif")
        || lower_name.ends_with(".webp")
        || lower_name.ends_with(".avif")
        || lower_name.ends_with(".svg")
        || lower_name.ends_with(".heic")
    {
        "image".to_string()
    } else if lower_mime.starts_with("video/")
        || lower_name.ends_with(".mp4")
        || lower_name.ends_with(".mov")
        || lower_name.ends_with(".webm")
        || lower_name.ends_with(".mkv")
        || lower_name.ends_with(".avi")
    {
        "video".to_string()
    } else if lower_mime.starts_with("audio/")
        || lower_name.ends_with(".mp3")
        || lower_name.ends_with(".wav")
        || lower_name.ends_with(".ogg")
        || lower_name.ends_with(".flac")
        || lower_name.ends_with(".m4a")
    {
        "audio".to_string()
    } else if lower_mime.starts_with("application/pdf")
        || lower_mime.contains("document")
        || lower_mime.contains("text")
        || lower_name.ends_with(".pdf")
        || lower_name.ends_with(".txt")
        || lower_name.ends_with(".doc")
        || lower_name.ends_with(".docx")
        || lower_name.ends_with(".md")
    {
        "document".to_string()
    } else {
        "other".to_string()
    }
}

// ==========================================
// Device Bridge & S3 Sync Models
// ==========================================

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeviceStatusResponse {
    pub connected: bool,
    pub name: Option<String>,
    pub model: Option<String>,
    pub locked: bool,
    #[serde(rename = "batteryLevel")]
    pub battery_level: Option<i32>,
    #[serde(rename = "totalFiles")]
    pub total_files: Option<usize>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeviceMediaFile {
    pub name: String,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: i64,
    #[serde(rename = "creationDate")]
    pub creation_date: Option<String>,
    pub year: i32,
    pub month: String,
    pub uti: Option<String>,
    #[serde(rename = "isMovie")]
    pub is_movie: bool,
    pub width: i32,
    pub height: i32,
    #[serde(rename = "durationSeconds")]
    pub duration_seconds: Option<f64>,
    pub already_in_vault: Option<bool>,
    pub vault_folder: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeviceCatalogRawOutput {
    pub connected: bool,
    #[serde(rename = "deviceName")]
    pub device_name: String,
    #[serde(rename = "totalCount")]
    pub total_count: usize,
    pub files: Vec<DeviceMediaFile>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeviceCatalogResponse {
    pub connected: bool,
    pub device_name: String,
    pub total_count: usize,
    pub already_synced_count: usize,
    pub new_items_count: usize,
    pub files: Vec<DeviceMediaFile>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeviceSyncRequest {
    pub base_folder: Option<String>,
    pub auto_year_month: Option<bool>,
    pub only_new: Option<bool>,
    pub media_filter: Option<String>,
    pub file_names: Option<Vec<String>>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct DeviceSyncProgress {
    pub is_syncing: bool,
    #[serde(default)]
    pub is_paused: bool,
    #[serde(default)]
    pub is_cancelled: bool,
    pub device_name: Option<String>,
    pub current_file: Option<String>,
    pub current_index: usize,
    pub total_files: usize,
    pub bytes_synced: u64,
    pub total_bytes: u64,
    pub current_folder: Option<String>,
    pub status: String,
    pub error: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_detect_media_type() {
        assert_eq!(detect_media_type("image/jpeg", "photo.jpg"), "image");
        assert_eq!(detect_media_type("image/png", "screenshot.png"), "image");
        assert_eq!(detect_media_type("application/octet-stream", "nature.webp"), "image");
        assert_eq!(detect_media_type("video/mp4", "movie.mp4"), "video");
        assert_eq!(detect_media_type("application/octet-stream", "clip.mov"), "video");
        assert_eq!(detect_media_type("audio/mpeg", "song.mp3"), "audio");
        assert_eq!(detect_media_type("application/pdf", "doc.pdf"), "document");
        assert_eq!(detect_media_type("application/octet-stream", "notes.txt"), "document");
        assert_eq!(detect_media_type("application/zip", "backup.zip"), "other");
    }
}
