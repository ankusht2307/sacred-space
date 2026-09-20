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

export interface DeviceStatusResponse {
  connected: boolean;
  name?: string | null;
  model?: string | null;
  locked: boolean;
  batteryLevel?: number | null;
  totalFiles?: number | null;
  error?: string | null;
}

export interface DeviceMediaFile {
  name: string;
  sizeBytes: number;
  creationDate?: string | null;
  year: number;
  month: string;
  uti?: string | null;
  isMovie: boolean;
  width: number;
  height: number;
  durationSeconds?: number | null;
  already_in_vault?: boolean | null;
  vault_folder?: string | null;
}

export interface DeviceCatalogResponse {
  connected: boolean;
  device_name: string;
  total_count: number;
  already_synced_count: number;
  new_items_count: number;
  files: DeviceMediaFile[];
  error?: string | null;
}

export interface DeviceSyncRequest {
  base_folder?: string;
  auto_year_month?: boolean;
  only_new?: boolean;
  media_filter?: 'all' | 'photos' | 'videos';
  file_names?: string[];
}

export interface DeviceSyncProgress {
  is_syncing: boolean;
  is_paused?: boolean;
  is_cancelled?: boolean;
  device_name?: string | null;
  current_file?: string | null;
  current_index: number;
  total_files: number;
  bytes_synced: number;
  total_bytes: number;
  current_folder?: string | null;
  status: string;
  error?: string | null;
}

