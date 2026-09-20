import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Film,
  Folder,
  FolderCheck,
  FolderUp,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCw,
  Tag,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  completeUpload,
  formatBytes,
  requestPresignedUpload,
  uploadDirect,
  uploadMultipartToS3,
  uploadToS3,
} from '../services/api';
import { isHeicFile } from '../services/heicPreview';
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
  const [hasStarted, setHasStarted] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);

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
  const progressThrottleRef = useRef<{ [id: string]: number }>({});

  useEffect(() => {
    if (initialFolder && initialFolder !== 'All') {
      setDestinationFolder(initialFolder);
      setIsChangingFolder(false);
    } else {
      setDestinationFolder('/');
      setIsChangingFolder(false);
    }
  }, [initialFolder, isOpen]);

  // Reset modal state when closed
  useEffect(() => {
    if (!isOpen) {
      setQueue([]);
      setIsUploading(false);
      setHasStarted(false);
      setShowCloseConfirm(false);
      setGlobalCaption('');
      setGlobalTags('');
      progressThrottleRef.current = {};
    }
  }, [isOpen]);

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
      // Fast lightweight preview only for small standard images
      // As requested: keep HEIC as is without heavy client-side transcoding
      const previewUrl = isImg && !isHeic && file.size < 15 * 1024 * 1024
        ? URL.createObjectURL(file)
        : undefined;

      const relPath = (file as any).webkitRelativePath || file.name;

      return {
        id: Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
        file,
        previewUrl,
        progress: 0,
        status: 'queued',
        relativePath: relPath,
      };
    });

    setQueue((prev) => [...prev, ...newItems]);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
    // Reset file input value to allow re-selecting the same file if needed
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  // Throttled progress update to keep 60 FPS UI responsiveness
  const updateItemProgress = (id: string, pct: number) => {
    const last = progressThrottleRef.current[id] || 0;
    if (pct - last >= 4 || pct === 100) {
      progressThrottleRef.current[id] = pct;
      setQueue((prev) =>
        prev.map((it) => (it.id === id ? { ...it, progress: pct } : it))
      );
    }
  };

  // Helper to extract image/video dimensions & duration in browser
  const extractMediaDetails = async (
    file: File
  ): Promise<{ width?: number; height?: number; duration?: number }> => {
    // Only attempt browser metadata extraction for reasonable sizes to prevent hangs
    if (file.size > 200 * 1024 * 1024) {
      return {};
    }

    if (file.type.startsWith('image/') && !isHeicFile(file.name)) {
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

    if (file.type.startsWith('video/') && file.size < 500 * 1024 * 1024) {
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
    const MULTIPART_THRESHOLD = 100 * 1024 * 1024; // 100 MB (Mandatory for >5GB AWS S3 limit)

    try {
      let savedMedia: MediaItem;
      const meta = await extractMediaDetails(item.file);

      if (item.file.size > MULTIPART_THRESHOLD) {
        // Large File (>100MB up to 5TB, e.g. 9.5GB videos): Use S3 Presigned Multipart Upload
        setQueue((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'uploading', progress: 5 } : it
          )
        );

        savedMedia = await uploadMultipartToS3(
          item.file,
          targetFolder,
          {
            caption: globalCaption.trim() || undefined,
            tags: parsedTags.length > 0 ? parsedTags : undefined,
            width: meta.width,
            height: meta.height,
            duration_seconds: meta.duration,
          },
          (pct) => {
            updateItemProgress(item.id, pct);
          }
        );
      } else {
        // Standard File (<=100MB): Single PUT Presigned Upload
        setQueue((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'presigning', progress: 5 } : it
          )
        );

        try {
          const presignRes = await requestPresignedUpload(item.file, targetFolder);

          setQueue((prev) =>
            prev.map((it) =>
              it.id === item.id ? { ...it, status: 'uploading', progress: 10 } : it
            )
          );

          const etag = await uploadToS3(presignRes.presigned_url, item.file, (pct) => {
            updateItemProgress(item.id, Math.max(10, Math.min(95, pct)));
          });

          setQueue((prev) =>
            prev.map((it) =>
              it.id === item.id ? { ...it, status: 'completing', progress: 96 } : it
            )
          );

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
          savedMedia = await uploadDirect(
            item.file,
            {
              caption: globalCaption.trim() || undefined,
              tags: parsedTags.length > 0 ? parsedTags : undefined,
              folder_path: targetFolder,
            },
            (pct) => {
              updateItemProgress(item.id, Math.max(20, Math.min(95, pct)));
            }
          );
        }
      }

      // Step: Done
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
  const startUpload = async (itemsToUpload?: UploadProgressItem[]) => {
    const targetItems = itemsToUpload || queue.filter((i) => i.status !== 'done');
    if (targetItems.length === 0 || isUploading) return;

    setIsUploading(true);
    setHasStarted(true);

    const parsedTags = globalTags
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);

    const CONCURRENCY = 4;
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < targetItems.length) {
        const item = targetItems[nextIndex++];
        await uploadSingleItem(item, parsedTags);
      }
    };

    const workers = Array.from(
      { length: Math.min(CONCURRENCY, targetItems.length) },
      () => worker()
    );

    await Promise.all(workers);
    setIsUploading(false);
    onUploadSuccess();
  };

  // Retry failed items
  const retryFailedUploads = () => {
    const failedItems = queue.filter((i) => i.status === 'error');
    // Reset failed items status to queued
    setQueue((prev) =>
      prev.map((it) => (it.status === 'error' ? { ...it, status: 'queued', progress: 0, error: undefined } : it))
    );
    startUpload(failedItems);
  };

  // Safe close handler with upload-in-progress confirmation
  const handleAttemptClose = () => {
    if (isUploading) {
      setShowCloseConfirm(true);
    } else {
      onClose();
    }
  };

  const handleConfirmCancelAndClose = () => {
    setShowCloseConfirm(false);
    setIsUploading(false);
    onClose();
  };

  // Deduplicate available folders list
  const distinctFoldersList = useMemo(() => {
    const map = new Map<string, FolderSummary>();
    availableFolders.forEach((f) => {
      if (f.folder_path && f.folder_path !== '/') {
        map.set(f.folder_path, f);
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      a.folder_path.localeCompare(b.folder_path)
    );
  }, [availableFolders]);

  const completedCount = queue.filter((i) => i.status === 'done').length;
  const failedCount = queue.filter((i) => i.status === 'error').length;
  const totalBytes = useMemo(
    () => queue.reduce((sum, it) => sum + it.file.size, 0),
    [queue]
  );
  const isAllFinished =
    hasStarted && !isUploading && queue.length > 0 && completedCount + failedCount === queue.length;

  if (!isOpen) return null;

  const currentLockedFolder = initialFolder && initialFolder !== 'All' ? initialFolder : null;

  return (
    <div className="modal-backdrop">
      {/* Intentionally NO onClick on backdrop so accidental clicks outside never close the modal */}
      <div className="modal-dialog upload-modal-container" onClick={(e) => e.stopPropagation()}>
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

        {/* Modal Header */}
        <div className="upload-modal-header">
          <div className="modal-title-group">
            <h3 className="modal-title">AWS S3 Vault Upload</h3>
            <p className="modal-desc">
              Parallel direct streaming to AWS S3 bucket.
            </p>
          </div>
          <button
            onClick={handleAttemptClose}
            className="modal-close-btn"
            title="Close"
          >
            <X size={20} />
          </button>
        </div>


        {/* Destination Folder Selector / Locked Target Badge */}
        {currentLockedFolder && !isChangingFolder ? (
          <div className="folder-selection-panel target-folder-locked-banner">
            <div className="target-locked-info">
              <FolderCheck size={18} className="text-accent" />
              <div className="target-locked-text">
                <span className="target-locked-label">Uploading directly into folder:</span>
                <strong className="target-locked-name">{currentLockedFolder}</strong>
              </div>
            </div>
            {!isUploading && (
              <button
                type="button"
                className="btn-change-target-folder"
                onClick={() => setIsChangingFolder(true)}
              >
                Change folder
              </button>
            )}
          </div>
        ) : (
          <div className="folder-selection-panel">
            <div className="folder-selection-inner">
              <div className="folder-icon-tag">
                <Folder size={16} className="text-secondary" />
                <span className="folder-label">Destination Folder:</span>
              </div>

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

        {/* --- DYNAMIC SECTION: Dropzone vs Compact Queue Bar --- */}
        {queue.length === 0 ? (
          /* Dropzone shown when queue is empty */
          <div
            className={`dropzone ${dragActive ? 'dropzone-active' : ''}`}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
          >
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
                Supports S3 multipart streaming, large 4K videos up to 5 TB, and recursive directory trees.
              </p>
            </div>
          </div>
        ) : (
          /* Sleek compact bar when files are selected: Hides large dropzone as requested! */
          <div className="queue-summary-bar glass-pill">
            <div className="queue-summary-left">
              <FolderCheck size={18} className="text-accent" />
              <span className="queue-summary-text">
                <strong>{queue.length} files selected</strong> ({formatBytes(totalBytes)})
              </span>
            </div>
            {!isUploading && !isAllFinished && (
              <div className="queue-summary-actions">
                <button
                  type="button"
                  className="btn-summary-action"
                  onClick={() => fileInputRef.current?.click()}
                  title="Add more files to queue"
                >
                  <Plus size={14} /> Add Files
                </button>
                <button
                  type="button"
                  className="btn-summary-action"
                  onClick={() => folderInputRef.current?.click()}
                  title="Add another folder"
                >
                  <FolderUp size={14} /> Add Folder
                </button>
                <button
                  type="button"
                  className="btn-summary-action btn-summary-clear"
                  onClick={() => setQueue([])}
                  title="Clear selected queue"
                >
                  <Trash2 size={14} /> Clear
                </button>
              </div>
            )}
          </div>
        )}

        {/* Optional Metadata Inputs (only if not finished) */}
        {queue.length > 0 && !isAllFinished && (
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
              <div className="meta-input-icon-wrap">
                <Tag size={14} className="meta-input-icon" />
                <input
                  type="text"
                  placeholder="e.g. travel, family, drone"
                  value={globalTags}
                  onChange={(e) => setGlobalTags(e.target.value)}
                  disabled={isUploading}
                  className="meta-input with-icon"
                />
              </div>
            </div>
          </div>
        )}

        {/* Completion Status Banners */}
        {isAllFinished && (
          failedCount === 0 ? (
            <div className="upload-finish-banner upload-success-banner glass-pill">
              <CheckCircle2 size={24} className="text-emerald-400 flex-shrink-0" />
              <div className="banner-text-group">
                <h4 className="banner-heading">All Files Uploaded Successfully!</h4>
                <p className="banner-sub">
                  All {completedCount} files ({formatBytes(totalBytes)}) have been safely stored in your Vault.
                </p>
              </div>
            </div>
          ) : (
            <div className="upload-finish-banner upload-warning-banner glass-pill">
              <AlertCircle size={24} className="text-amber-400 flex-shrink-0" />
              <div className="banner-text-group">
                <h4 className="banner-heading">{completedCount} Uploaded, {failedCount} Failed</h4>
                <p className="banner-sub">
                  Some files could not be uploaded. You can retry the failed files below.
                </p>
              </div>
            </div>
          )
        )}

        {/* Selected Files Queue List */}
        {queue.length > 0 && (
          <div className="upload-queue-section">
            <div className="queue-header">
              <span className="queue-title">Selected Files ({queue.length})</span>
              <span className="queue-success-count">
                {completedCount} of {queue.length} completed
              </span>
            </div>

            <div className="queue-list smooth-scroll">
              {queue.map((item) => {
                const isHeic = isHeicFile(item.file.name);
                const isImg = item.file.type.startsWith('image/') || isHeic;
                const isVid = item.file.type.startsWith('video/');
                const isLarge = item.file.size > 100 * 1024 * 1024;

                return (
                  <div key={item.id} className="queue-item glass-pill">
                    {/* Item Thumbnail */}
                    <div className="queue-thumb-wrap">
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt="preview"
                          className="queue-thumb"
                        />
                      ) : isVid ? (
                        <div className="queue-icon-box">
                          <Film size={18} className="text-accent" />
                        </div>
                      ) : isHeic ? (
                        <div className="queue-icon-box heic-badge-box">
                          <span className="heic-badge-text">HEIC</span>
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
                            <span
                              className="queue-folder-tag"
                              title={`Target: ${getEffectiveFolderForItem(item)}`}
                            >
                              📁 {getEffectiveFolderForItem(item)}
                            </span>
                          )}
                          {isLarge && (
                            <span className="queue-large-tag">
                              S3 Multipart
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
                          {item.status === 'uploading' &&
                            (isLarge
                              ? `S3 Multipart Uploading: ${item.progress}%`
                              : `Direct uploading to S3: ${item.progress}%`)}
                          {item.status === 'completing' && 'Finalizing metadata...'}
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

        {/* Modal Footer (State Machine) */}
        <div className="upload-modal-footer">
          {isAllFinished ? (
            /* Finished State: Clear primary "Done" or "Retry" */
            failedCount === 0 ? (
              <button
                onClick={onClose}
                className="btn btn-primary btn-full-width"
              >
                Done / Close Window
              </button>
            ) : (
              <>
                <button onClick={onClose} className="btn btn-secondary">
                  Close Window
                </button>
                <button onClick={retryFailedUploads} className="btn btn-primary">
                  <RotateCw size={15} /> Retry Failed ({failedCount})
                </button>
              </>
            )
          ) : (
            /* Pre-upload / Uploading State */
            <>
              <button
                onClick={handleAttemptClose}
                className="btn btn-secondary"
              >
                {isUploading ? 'Cancel Upload' : 'Cancel'}
              </button>

              {queue.length > 0 && (
                <button
                  onClick={() => startUpload()}
                  className="btn btn-primary pulse-glow"
                  disabled={isUploading}
                >
                  {isUploading ? (
                    <>
                      <Loader2 size={16} className="spin-anim" />
                      <span>
                        Uploading ({completedCount}/{queue.length})...
                      </span>
                    </>
                  ) : (
                    <span>
                      Upload {queue.length} {queue.length === 1 ? 'File' : 'Files'} to Vault
                    </span>
                  )}
                </button>
              )}
            </>
          )}
        </div>

        {/* Safe Exit Confirmation Overlay */}
        {showCloseConfirm && (
          <div className="close-confirm-overlay glass-panel">
            <div className="close-confirm-content">
              <AlertTriangle size={36} className="text-amber-400" />
              <h4 className="confirm-title">Upload in Progress!</h4>
              <p className="confirm-desc">
                Files are currently uploading to S3. If you close this window now, the remaining{' '}
                <strong>{queue.length - completedCount} files</strong> will not be uploaded.
              </p>
              <div className="confirm-buttons-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCloseConfirm(false)}
                >
                  Keep Window Open
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleConfirmCancelAndClose}
                >
                  Stop Uploads & Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
