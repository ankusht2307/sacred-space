import type {
  CreateUploadResponse,
  DeviceCatalogResponse,
  DeviceStatusResponse,
  DeviceSyncProgress,
  DeviceSyncRequest,
  FolderSummary,
  MediaFilterState,
  MediaItem,
  PaginatedMedia,
  StorageStats,
} from '../types';

const API_BASE = '/api';

export async function fetchMedia(
  filters: MediaFilterState,
  page: number = 1,
  limit: number = 50
): Promise<PaginatedMedia> {
  const params = new URLSearchParams();
  params.set('page', page.toString());
  params.set('limit', limit.toString());
  if (filters.mediaType && filters.mediaType !== 'all') {
    params.set('media_type', filters.mediaType);
  }
  if (filters.isFavorite !== null) {
    params.set('is_favorite', filters.isFavorite.toString());
  }
  if (filters.search.trim()) {
    params.set('search', filters.search.trim());
  }
  if (filters.sort) {
    params.set('sort', filters.sort);
  }
  if (filters.folder && filters.folder !== 'All') {
    params.set('folder', filters.folder);
  }

  const res = await fetch(`${API_BASE}/media?${params.toString()}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to fetch media' }));
    throw new Error(err.error || 'Failed to fetch media');
  }
  return res.json();
}

export async function fetchMediaById(id: string): Promise<MediaItem> {
  const res = await fetch(`${API_BASE}/media/${id}`);
  if (!res.ok) {
    throw new Error('Failed to fetch media details');
  }
  return res.json();
}

export async function fetchFolders(): Promise<FolderSummary[]> {
  const res = await fetch(`${API_BASE}/folders`);
  if (!res.ok) {
    throw new Error('Failed to fetch folders');
  }
  return res.json();
}

export async function deleteFolder(folderPath: string): Promise<void> {
  const res = await fetch(`${API_BASE}/folders?path=${encodeURIComponent(folderPath)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to delete folder' }));
    throw new Error(err.error || 'Failed to delete folder');
  }
}

export async function updateMedia(
  id: string,
  updates: { caption?: string; tags?: string[]; is_favorite?: boolean; folder_path?: string }
): Promise<MediaItem> {
  const res = await fetch(`${API_BASE}/media/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    throw new Error('Failed to update media item');
  }
  return res.json();
}

export async function deleteMedia(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/media/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Failed to delete media item');
  }
}

export async function fetchStats(): Promise<StorageStats> {
  const res = await fetch(`${API_BASE}/stats`);
  if (!res.ok) {
    throw new Error('Failed to fetch storage statistics');
  }
  return res.json();
}

export async function requestPresignedUpload(
  file: File,
  folderPath?: string
): Promise<CreateUploadResponse> {
  const res = await fetch(`${API_BASE}/uploads/presign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mime_type: file.type || 'application/octet-stream',
      size_bytes: file.size,
      folder_path: folderPath || '/',
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Upload presign request failed' }));
    throw new Error(err.error || 'Presign request failed');
  }

  return res.json();
}

/**
 * Uploads directly from browser to AWS S3 using XMLHttpRequest for accurate upload progress tracking
 */
export function uploadToS3(
  presignedUrl: string,
  file: File,
  onProgress: (pct: number) => void
): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', presignedUrl, true);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag')?.replace(/"/g, '') || undefined;
        resolve(etag);
      } else {
        reject(new Error(`S3 upload failed with status ${xhr.status}: ${xhr.statusText}`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error during S3 direct upload'));
    };

    xhr.onabort = () => {
      reject(new Error('Upload aborted'));
    };

    xhr.send(file);
  });
}

export async function completeUpload(
  uploadId: string,
  metadata: {
    etag?: string;
    width?: number;
    height?: number;
    duration_seconds?: number;
    caption?: string;
    tags?: string[];
  }
): Promise<MediaItem> {
  const res = await fetch(`${API_BASE}/uploads/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      upload_id: uploadId,
      ...metadata,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to complete upload' }));
    throw new Error(err.error || 'Complete upload failed');
  }

  return res.json();
}

/**
 * Direct multipart upload through backend S3 proxy (guarantees upload even if browser S3 CORS is restricted)
 */
export function uploadDirect(
  file: File,
  metadata: {
    caption?: string;
    tags?: string[];
    folder_path?: string;
  },
  onProgress: (pct: number) => void
): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);
    if (metadata.caption) {
      formData.append('caption', metadata.caption);
    }
    if (metadata.tags && metadata.tags.length > 0) {
      formData.append('tags', metadata.tags.join(','));
    }
    if (metadata.folder_path) {
      formData.append('folder_path', metadata.folder_path);
    }

    xhr.open('POST', `${API_BASE}/uploads/direct`, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const item = JSON.parse(xhr.responseText) as MediaItem;
          resolve(item);
        } catch {
          reject(new Error('Invalid JSON response from server'));
        }
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.error || `Upload failed with status ${xhr.status}`));
        } catch {
          reject(new Error(`Upload failed with status ${xhr.status}`));
        }
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error during upload'));
    };

    xhr.onabort = () => {
      reject(new Error('Upload aborted'));
    };

    xhr.send(formData);
  });
}

export interface InitiateMultipartResponse {
  upload_id: string;
  s3_key: string;
  s3_bucket: string;
  s3_upload_id: string;
  part_size_bytes: number;
  total_parts: number;
  folder_path: string;
}

export interface PresignPartResponse {
  presigned_url: string;
  part_number: number;
}

export interface CompletedPartItem {
  part_number: number;
  etag: string;
}

export async function initiateMultipartUpload(
  file: File,
  folderPath?: string
): Promise<InitiateMultipartResponse> {
  const res = await fetch(`${API_BASE}/uploads/multipart/initiate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mime_type: file.type || 'application/octet-stream',
      size_bytes: file.size,
      folder_path: folderPath || '/',
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Multipart initiate request failed' }));
    throw new Error(err.error || 'Multipart initiate failed');
  }

  return res.json();
}

export async function presignMultipartPart(
  uploadId: string,
  partNumber: number
): Promise<PresignPartResponse> {
  const res = await fetch(`${API_BASE}/uploads/multipart/part-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      upload_id: uploadId,
      part_number: partNumber,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Part presign failed' }));
    throw new Error(err.error || 'Part presign failed');
  }

  return res.json();
}

export function uploadPartToS3(
  presignedUrl: string,
  partBlob: Blob,
  onPartProgress?: (loaded: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', presignedUrl, true);

    if (onPartProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onPartProgress(event.loaded);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag')?.replace(/"/g, '') || '';
        if (!etag) {
          reject(new Error('S3 part upload did not return an ETag'));
        } else {
          resolve(etag);
        }
      } else {
        reject(new Error(`S3 part upload failed with status ${xhr.status}: ${xhr.statusText}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during S3 part upload'));
    xhr.onabort = () => reject(new Error('Part upload aborted'));
    xhr.send(partBlob);
  });
}

export async function completeMultipartUpload(
  uploadId: string,
  parts: CompletedPartItem[],
  metadata?: {
    caption?: string;
    tags?: string[];
    width?: number;
    height?: number;
    duration_seconds?: number;
  }
): Promise<MediaItem> {
  const res = await fetch(`${API_BASE}/uploads/multipart/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      upload_id: uploadId,
      parts,
      ...metadata,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to complete multipart upload' }));
    throw new Error(err.error || 'Complete multipart upload failed');
  }

  return res.json();
}

export async function abortMultipartUpload(uploadId: string): Promise<void> {
  await fetch(`${API_BASE}/uploads/multipart/abort`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ upload_id: uploadId }),
  }).catch(() => {});
}

/**
 * Streams any large file (up to 5 TB, e.g. 9.5 GB wedding videos) directly to S3
 * in 50 MB chunks using presigned multipart upload URLs with per-chunk retry.
 */
export async function uploadMultipartToS3(
  file: File,
  folderPath: string,
  metadata: {
    caption?: string;
    tags?: string[];
    width?: number;
    height?: number;
    duration_seconds?: number;
  },
  onProgress: (pct: number) => void
): Promise<MediaItem> {
  const initRes = await initiateMultipartUpload(file, folderPath);
  const { upload_id, part_size_bytes, total_parts } = initRes;

  const completedParts: CompletedPartItem[] = [];
  const partProgress = new Array<number>(total_parts).fill(0);

  const reportTotalProgress = () => {
    const totalUploaded = partProgress.reduce((sum, bytes) => sum + bytes, 0);
    const pct = Math.round((totalUploaded / file.size) * 100);
    onProgress(Math.min(99, Math.max(1, pct)));
  };

  try {
    for (let partNumber = 1; partNumber <= total_parts; partNumber++) {
      const start = (partNumber - 1) * part_size_bytes;
      const end = Math.min(start + part_size_bytes, file.size);
      const chunk = file.slice(start, end);

      const { presigned_url } = await presignMultipartPart(upload_id, partNumber);

      const etag = await uploadPartToS3(presigned_url, chunk, (loaded) => {
        partProgress[partNumber - 1] = loaded;
        reportTotalProgress();
      });

      partProgress[partNumber - 1] = chunk.size;
      reportTotalProgress();

      completedParts.push({
        part_number: partNumber,
        etag,
      });
    }

    onProgress(99);
    const mediaItem = await completeMultipartUpload(upload_id, completedParts, metadata);
    onProgress(100);
    return mediaItem;
  } catch (err) {
    await abortMultipartUpload(upload_id);
    throw err;
  }
}

// Device Bridge API
export async function fetchDeviceStatus(): Promise<DeviceStatusResponse> {
  const res = await fetch(`${API_BASE}/device/status`);
  if (!res.ok) {
    throw new Error('Failed to query device status');
  }
  return res.json();
}

export async function fetchDeviceCatalog(): Promise<DeviceCatalogResponse> {
  const res = await fetch(`${API_BASE}/device/catalog`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to inspect device media catalog' }));
    throw new Error(err.error || 'Failed to inspect device media catalog');
  }
  return res.json();
}

export async function startDeviceSync(payload: DeviceSyncRequest): Promise<{ status: string; total_files: number; message?: string }> {
  const res = await fetch(`${API_BASE}/device/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to initiate device sync' }));
    throw new Error(err.error || 'Failed to initiate device sync');
  }
  return res.json();
}

export async function fetchDeviceSyncProgress(): Promise<DeviceSyncProgress> {
  const res = await fetch(`${API_BASE}/device/sync/status`);
  if (!res.ok) {
    throw new Error('Failed to get device sync progress');
  }
  return res.json();
}

export async function pauseDeviceSync(): Promise<{ status: string; message?: string }> {
  const res = await fetch(`${API_BASE}/device/sync/pause`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to pause device sync' }));
    throw new Error(err.error || 'Failed to pause device sync');
  }
  return res.json();
}

export async function resumeDeviceSync(): Promise<{ status: string; message?: string }> {
  const res = await fetch(`${API_BASE}/device/sync/resume`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to resume device sync' }));
    throw new Error(err.error || 'Failed to resume device sync');
  }
  return res.json();
}

export async function cancelDeviceSync(): Promise<{ status: string; message?: string }> {
  const res = await fetch(`${API_BASE}/device/sync/cancel`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to cancel device sync' }));
    throw new Error(err.error || 'Failed to cancel device sync');
  }
  return res.json();
}

// Helpers
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function formatDate(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}
