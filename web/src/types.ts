export type MediaType = 'image' | 'video' | 'audio' | 'document' | 'other';

export interface MediaItem {
  id: string;
  filename: string;
  s3_key: string;
  mime_type: string;
  size_bytes: number;
  media_type: MediaType;
  width?: number | null;
  height?: number | null;
  duration_seconds?: number | null;
  caption?: string | null;
  tags: string[];
  is_favorite: boolean;
  upload_status: string;
  folder_path: string;
  created_at: string;
  updated_at: string;
  download_url: string;
  stream_url: string;
}

export interface StorageStats {
  total_items: number;
  total_bytes: number;
  images_count: number;
  videos_count: number;
  audio_count: number;
  documents_count: number;
  favorites_count: number;
  folders_count: number;
}

export interface FolderSummary {
  folder_path: string;
  items_count: number;
  total_bytes: number;
}

export interface PaginatedMedia {
  items: MediaItem[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
}

export interface CreateUploadResponse {
  upload_id: string;
  s3_key: string;
  s3_bucket: string;
  presigned_url: string;
  expires_in_secs: number;
  folder_path: string;
}

export interface UploadProgressItem {
  id: string;
  file: File;
  previewUrl?: string;
  progress: number;
  status: 'queued' | 'presigning' | 'uploading' | 'completing' | 'done' | 'error';
  error?: string;
  folderPath?: string;
  relativePath?: string;
  mediaItem?: MediaItem;
}

export interface MediaFilterState {
  mediaType: string;
  isFavorite: boolean | null;
  search: string;
  sort: string;
  folder?: string;
}

