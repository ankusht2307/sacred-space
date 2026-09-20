import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Film,
  Folder,
  FolderCheck,
  FolderUp,
  Image as ImageIcon,
  Loader2,
  Tag,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  completeUpload,
  formatBytes,
  requestPresignedUpload,
  uploadDirect,
  uploadToS3,
} from '../services/api';
import { convertHeicToJpegUrl, isHeicFile } from '../services/heicPreview';
import type { FolderSummary, MediaItem, UploadProgressItem } from '../types';

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadSuccess: () => void;
  initialFolder?: string;
  availableFolders?: FolderSummary[];
}

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen,
  onClose,
  onUploadSuccess,
  initialFolder = 'All',
  availableFolders = [],
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<UploadProgressItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [globalCaption, setGlobalCaption] = useState('');
  const [globalTags, setGlobalTags] = useState('');
  const [destinationFolder, setDestinationFolder] = useState<string>(
    initialFolder !== 'All' ? initialFolder : '/'
  );
  const [isCustomFolder, setIsCustomFolder] = useState(false);
  const [customFolderInput, setCustomFolderInput] = useState('');
  const [isChangingFolder, setIsChangingFolder] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialFolder && initialFolder !== 'All') {
      setDestinationFolder(initialFolder);
      setIsChangingFolder(false);
    } else {
      setDestinationFolder('/');
      setIsChangingFolder(false);
    }
  }, [initialFolder, isOpen]);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  }, []);

  const getEffectiveFolderForItem = (item: UploadProgressItem): string => {
    const base = (
      isCustomFolder
        ? customFolderInput.trim().replace(/^\/+|\/+$/g, '')
        : destinationFolder.trim().replace(/^\/+|\/+$/g, '')
    ) || '/';

    if (item.relativePath && item.relativePath.includes('/')) {
      const parts = item.relativePath.split('/');
      parts.pop(); // remove filename
      const dir = parts.join('/');
      return base === '/' ? dir : `${base}/${dir}`;
    }

    return base;
  };

  const processFiles = (files: FileList | File[]) => {
    const fileList = Array.from(files);
    const newItems: UploadProgressItem[] = fileList.map((file) => {
      const isImg = file.type.startsWith('image/');
      const isHeic = isHeicFile(file.name);
      const previewUrl = isImg && !isHeic ? URL.createObjectURL(file) : undefined;
      const relPath = (file as any).webkitRelativePath || file.name;

      const item: UploadProgressItem = {
        id: Math.random().toString(36).substring(2, 9),
        file,
        previewUrl,
        progress: 0,
        status: 'queued',
        relativePath: relPath,
      };

      // Asynchronously decode HEIC for preview
      if (isHeic) {
        convertHeicToJpegUrl(file)
          .then((heicUrl) => {
            setQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, previewUrl: heicUrl } : q))
            );
          })
          .catch((err) => {
            console.debug('HEIC preview could not be generated:', err);
          });
      }

      return item;
    });

    setQueue((prev) => [...prev, ...newItems]);
  };

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        processFiles(e.dataTransfer.files);
      }
    },
    []
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  // Helper to extract image/video dimensions & duration in browser
  const extractMediaDetails = async (
    file: File
  ): Promise<{ width?: number; height?: number; duration?: number }> => {
    if (file.type.startsWith('image/')) {
      return new Promise((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve({});
        };
        img.src = url;
      });
    }

    if (file.type.startsWith('video/')) {
      return new Promise((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        const url = URL.createObjectURL(file);
        video.onloadedmetadata = () => {
          URL.revokeObjectURL(url);
          resolve({
            width: video.videoWidth || undefined,
            height: video.videoHeight || undefined,
            duration: video.duration || undefined,
          });
        };
        video.onerror = () => {
          URL.revokeObjectURL(url);
          resolve({});
        };
        video.src = url;
      });
    }

    return {};
  };

  const uploadSingleItem = async (
    item: UploadProgressItem,
    parsedTags: string[]
  ): Promise<void> => {
    const targetFolder = getEffectiveFolderForItem(item);

    try {
      let savedMedia: MediaItem;

      // Step 1: Request presigned S3 URL with target folder
      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: 'presigning', progress: 5 } : it
        )
      );

      try {
        const presignRes = await requestPresignedUpload(item.file, targetFolder);

        // Step 2: Upload directly to S3 via PUT stream
        setQueue((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'uploading', progress: 10 } : it
          )
        );

        const etag = await uploadToS3(presignRes.presigned_url, item.file, (pct) => {
          setQueue((prev) =>
            prev.map((it) =>
              it.id === item.id ? { ...it, progress: Math.max(10, Math.min(95, pct)) } : it
            )
          );
        });

        // Step 3: Extract client metadata & notify backend
        setQueue((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'completing', progress: 96 } : it
          )
        );

        const meta = await extractMediaDetails(item.file);

        savedMedia = await completeUpload(presignRes.upload_id, {
          etag,
          width: meta.width,
          height: meta.height,
          duration_seconds: meta.duration,
          caption: globalCaption.trim() || undefined,
          tags: parsedTags.length > 0 ? parsedTags : undefined,
        });
      } catch (s3Err) {
        console.warn('Presigned S3 PUT failed, falling back to direct server proxy:', s3Err);
        setQueue((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'uploading', progress: 20 } : it
          )
        );

        savedMedia = await uploadDirect(
          item.file,
          {
            caption: globalCaption.trim() || undefined,
            tags: parsedTags.length > 0 ? parsedTags : undefined,
            folder_path: targetFolder,
          },
          (pct) => {
            setQueue((prev) =>
              prev.map((it) =>
                it.id === item.id ? { ...it, progress: Math.max(20, Math.min(95, pct)) } : it
              )
            );
          }
        );
      }

      // Step 4: Done
      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, status: 'done', progress: 100, mediaItem: savedMedia }
            : it
        )
      );
    } catch (err: any) {
      console.error('Upload failed for item:', item.file.name, err);
      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, status: 'error', error: err.message || 'Upload failed' }
            : it
        )
      );
    }
  };

  // Parallel Upload Pool (concurrency = 4)
  const startUpload = async () => {
    if (queue.length === 0 || isUploading) return;
    setIsUploading(true);

    const parsedTags = globalTags
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);

    const pendingItems = queue.filter((i) => i.status !== 'done');
    const CONCURRENCY = 4;
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < pendingItems.length) {
        const item = pendingItems[nextIndex++];
        await uploadSingleItem(item, parsedTags);
      }
    };

    const workers = Array.from(
      { length: Math.min(CONCURRENCY, pendingItems.length) },
      () => worker()
    );

    await Promise.all(workers);

    setIsUploading(false);
    onUploadSuccess();
  };

  if (!isOpen) return null;

  const completedCount = queue.filter((i) => i.status === 'done').length;
  const distinctFoldersList = availableFolders.filter((f) => f.folder_path !== '/');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="upload-modal glass-panel" onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div className="upload-modal-header">
          <div>
            <h2 className="modal-title">AWS S3 Vault Upload</h2>
            <p className="modal-desc">
              Direct parallel multi-part streaming to S3 bucket <strong>wormhole-vault</strong>.
            </p>
          </div>
          <button onClick={onClose} className="btn-icon" disabled={isUploading}>
            <X size={18} />
          </button>
        </div>

        {/* Destination Folder Indicator */}
        {destinationFolder !== '/' && !isChangingFolder ? (
          <div className="upload-target-locked-banner glass-pill">
            <div className="target-locked-info">
              <div className="target-locked-icon">
                <FolderCheck size={18} className="text-accent" />
              </div>
              <div className="target-locked-texts">
                <span className="target-locked-label">Uploading directly into folder:</span>
                <span className="target-locked-name">{destinationFolder}</span>
              </div>
            </div>
            <button
              type="button"
              className="btn-change-target"
              onClick={() => setIsChangingFolder(true)}
              disabled={isUploading}
              title="Change destination folder"
            >
              Change folder
            </button>
          </div>
        ) : (
          <div className="upload-folder-config">
            <div className="folder-config-label">
              <Folder size={16} className="text-accent mr-1" />
              <span>Destination Folder:</span>
            </div>
            <div className="folder-config-controls">
              {!isCustomFolder ? (
                <div className="folder-select-row">
                  <select
                    className="folder-select-dropdown"
                    value={destinationFolder}
                    onChange={(e) => {
                      if (e.target.value === '__new__') {
                        setIsCustomFolder(true);
                        setCustomFolderInput('');
                      } else {
                        setDestinationFolder(e.target.value);
                      }
                    }}
                    disabled={isUploading}
                  >
                    <option value="/">Root Directory (/)</option>
                    {distinctFoldersList.map((f) => (
                      <option key={f.folder_path} value={f.folder_path}>
                        {f.folder_path} ({f.items_count} items)
                      </option>
                    ))}
                    <option value="__new__">+ New Folder...</option>
                  </select>
                  {initialFolder && initialFolder !== '/' && initialFolder !== 'All' && (
                    <button
                      type="button"
                      className="btn-text-cancel"
                      onClick={() => {
                        setDestinationFolder(initialFolder);
                        setIsChangingFolder(false);
                      }}
                      disabled={isUploading}
                    >
                      Done
                    </button>
                  )}
                </div>
              ) : (
                <div className="custom-folder-wrap">
                  <input
                    type="text"
                    placeholder="e.g. photos/vacation"
                    value={customFolderInput}
                    onChange={(e) => setCustomFolderInput(e.target.value)}
                    className="meta-input custom-folder-input"
                    autoFocus
                    disabled={isUploading}
                  />
                  <button
                    type="button"
                    className="btn-text-cancel"
                    onClick={() => setIsCustomFolder(false)}
                    disabled={isUploading}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Drop Zone & File/Folder Pickers */}
        <div
          className={`dropzone ${dragActive ? 'dropzone-active' : ''}`}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          {/* Hidden inputs for Files and Folders */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={handleFileChange}
            accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip,.heic,.HEIC,.raw"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={handleFolderChange}
            {...({ webkitdirectory: '', directory: '' } as any)}
          />

          <div className="dropzone-content">
            <div className="dropzone-icon-circle pulse-glow">
              <UploadCloud size={34} className="text-accent" />
            </div>
            <p className="dropzone-prompt">
              Drag & drop files or folders here, or choose an upload option
            </p>

            <div className="dropzone-buttons-row">
              <button
                type="button"
                className="btn-dropzone-action"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                disabled={isUploading}
              >
                <ImageIcon size={15} />
                <span>Browse Files</span>
              </button>

              <button
                type="button"
                className="btn-dropzone-action btn-dropzone-folder"
                onClick={(e) => {
                  e.stopPropagation();
                  folderInputRef.current?.click();
                }}
                disabled={isUploading}
              >
                <FolderUp size={15} />
                <span>Upload Entire Folder</span>
              </button>
            </div>

            <p className="dropzone-hint">
              Supports parallel syncing, HEIC preview decoding, RAW photos, 4K videos, and recursive directories.
            </p>
          </div>
        </div>

        {/* Optional Metadata Inputs */}
        {queue.length > 0 && (
          <div className="upload-meta-inputs">
            <div className="meta-field">
              <label className="meta-label">Caption (optional):</label>
              <input
                type="text"
                placeholder="e.g. Summer Vacation Trip"
                value={globalCaption}
                onChange={(e) => setGlobalCaption(e.target.value)}
                disabled={isUploading}
                className="meta-input"
              />
            </div>

            <div className="meta-field">
              <label className="meta-label">Tags (comma separated):</label>
              <div className="tag-input-wrap">
                <Tag size={14} className="tag-icon" />
                <input
                  type="text"
                  placeholder="e.g. travel, family, drone"
                  value={globalTags}
                  onChange={(e) => setGlobalTags(e.target.value)}
                  disabled={isUploading}
                  className="meta-input tag-field"
                />
              </div>
            </div>
          </div>
        )}

        {/* Selected Files Queue */}
        {queue.length > 0 && (
          <div className="upload-queue-container">
            <div className="queue-header-row">
              <span className="queue-title">
                Queue ({queue.length} files •{' '}
                {formatBytes(queue.reduce((acc, curr) => acc + curr.file.size, 0))})
              </span>
              {completedCount > 0 && (
                <span className="queue-success-count">
                  {completedCount} of {queue.length} completed
                </span>
              )}
            </div>

            <div className="queue-list">
              {queue.map((item) => {
                const isImg = item.file.type.startsWith('image/') || isHeicFile(item.file.name);
                const isVid = item.file.type.startsWith('video/');

                return (
                  <div key={item.id} className="queue-item glass-pill">
                    {/* Item Thumbnail */}
                    <div className="queue-thumb-wrap">
                      {isImg && item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt="preview"
                          className="queue-thumb"
                        />
                      ) : isVid ? (
                        <div className="queue-icon-box">
                          <Film size={18} className="text-accent" />
                        </div>
                      ) : isImg ? (
                        <div className="queue-icon-box">
                          <ImageIcon size={18} className="text-amber-400" />
                        </div>
                      ) : (
                        <div className="queue-icon-box">
                          <FileText size={18} className="text-secondary" />
                        </div>
                      )}
                    </div>

                    {/* Item Info & Progress */}
                    <div className="queue-item-details">
                      <div className="queue-item-top">
                        <div className="queue-item-name-folder">
                          <span className="queue-filename" title={item.file.name}>
                            {item.file.name}
                          </span>
                          {getEffectiveFolderForItem(item) !== '/' && (
                            <span className="queue-folder-tag" title={`Target: ${getEffectiveFolderForItem(item)}`}>
                              📁 {getEffectiveFolderForItem(item)}
                            </span>
                          )}
                        </div>
                        <span className="queue-filesize">{formatBytes(item.file.size)}</span>
                      </div>

                      {/* Progress Bar */}
                      <div className="progress-bar-bg">
                        <div
                          className={`progress-bar-fill ${
                            item.status === 'done'
                              ? 'progress-done'
                              : item.status === 'error'
                              ? 'progress-error'
                              : 'progress-active'
                          }`}
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>

                      {/* Status row */}
                      <div className="queue-status-row">
                        <span className="queue-status-text">
                          {item.status === 'queued' && 'Ready to upload'}
                          {item.status === 'presigning' && 'Requesting S3 Presigned URL...'}
                          {item.status === 'uploading' && `Direct uploading to S3: ${item.progress}%`}
                          {item.status === 'completing' && 'Saving metadata...'}
                          {item.status === 'done' && 'Uploaded to S3'}
                          {item.status === 'error' && (
                            <span className="text-rose-400 flex items-center gap-1">
                              <AlertCircle size={12} /> {item.error}
                            </span>
                          )}
                        </span>

                        <span className="queue-status-icon">
                          {item.status === 'done' && (
                            <CheckCircle2 size={16} className="text-emerald-400" />
                          )}
                          {(item.status === 'presigning' ||
                            item.status === 'uploading' ||
                            item.status === 'completing') && (
                            <Loader2 size={15} className="spin-anim text-accent" />
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Remove Action */}
                    {!isUploading && item.status !== 'done' && (
                      <button
                        onClick={() => removeQueueItem(item.id)}
                        className="queue-remove-btn"
                        title="Remove file"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="upload-modal-footer">
          <button
            onClick={onClose}
            className="btn btn-secondary"
            disabled={isUploading}
          >
            {completedCount === queue.length && queue.length > 0 ? 'Close' : 'Cancel'}
          </button>

          {queue.length > 0 && completedCount < queue.length && (
            <button
              onClick={startUpload}
              className="btn btn-primary pulse-glow"
              disabled={isUploading}
            >
              {isUploading ? (
                <>
                  <Loader2 size={16} className="spin-anim" />
                  <span>Parallel Uploading ({completedCount}/{queue.length})...</span>
                </>
              ) : (
                <>
                  <UploadCloud size={16} />
                  <span>
                    Upload {queue.length} {queue.length === 1 ? 'File' : 'Files'} to {destinationFolder === '/' ? 'Vault' : `"${destinationFolder}"`}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
