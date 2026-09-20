import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  FileText,
  Film,
  Folder,
  FolderCheck,
  FolderUp,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RotateCw,
  Tag,
  Trash2,
  UploadCloud,
  X,
  Zap,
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

export interface UploadPageProps {
  onBack: () => void;
  onUploadSuccess: () => void;
  initialFolder?: string;
  availableFolders?: FolderSummary[];
  onNavigateFolder?: (folderPath: string) => void;
}

export const UploadPage: React.FC<UploadPageProps> = ({
  onBack,
  onUploadSuccess,
  initialFolder = '/',
  availableFolders = [],
  onNavigateFolder,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<UploadProgressItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const [globalCaption, setGlobalCaption] = useState('');
  const [globalTags, setGlobalTags] = useState('');
  const [destinationFolder, setDestinationFolder] = useState<string>(
    initialFolder && initialFolder !== 'All' ? initialFolder : '/'
  );
  const [isCustomFolder, setIsCustomFolder] = useState(false);
  const [customFolderInput, setCustomFolderInput] = useState('');
  const [isChangingFolder, setIsChangingFolder] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const progressThrottleRef = useRef<{ [id: string]: number }>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(480);

  // Measure virtual scroll container height dynamically
  useEffect(() => {
    if (typeof ResizeObserver !== 'undefined' && scrollContainerRef.current) {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.height > 0) {
            setContainerHeight(entry.contentRect.height);
          }
        }
      });
      ro.observe(scrollContainerRef.current);
      return () => ro.disconnect();
    }
  }, [queue.length]);

  // Virtualization constants
  const ITEM_HEIGHT = 76;
  const OVERSCAN = 4;

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  };

  const startIndex = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(containerHeight / ITEM_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(queue.length, startIndex + visibleCount);

  const visibleItems = queue.slice(startIndex, endIndex);
  const topSpacerHeight = startIndex * ITEM_HEIGHT;
  const bottomSpacerHeight = Math.max(0, (queue.length - endIndex) * ITEM_HEIGHT);

  // Sync initial folder when prop changes
  useEffect(() => {
    if (initialFolder && initialFolder !== 'All') {
      setDestinationFolder(initialFolder);
      setIsChangingFolder(false);
    } else {
      setDestinationFolder('/');
      setIsChangingFolder(false);
    }
  }, [initialFolder]);

  // Prevent accidental tab closure while uploads are streaming
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isUploading) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isUploading]);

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
      const relPath = (file as any).webkitRelativePath || file.name;

      return {
        id: Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
        file,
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

  const updateItemProgress = (id: string, pct: number) => {
    const last = progressThrottleRef.current[id] || 0;
    if (pct - last >= 4 || pct === 100) {
      progressThrottleRef.current[id] = pct;
      setQueue((prev) =>
        prev.map((it) => (it.id === id ? { ...it, progress: pct } : it))
      );
    }
  };

  // High-performance binary header parser: reads width/height in 0.01ms without decoding raw pixels
  const getImageDimensionsFromHeader = async (
    file: File
  ): Promise<{ width?: number; height?: number }> => {
    try {
      const slice = file.slice(0, 131072);
      const buffer = await slice.arrayBuffer();
      const view = new DataView(buffer);

      if (buffer.byteLength >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
        return { width: view.getUint32(16), height: view.getUint32(20) };
      }

      if (buffer.byteLength >= 4 && view.getUint16(0) === 0xffd8) {
        let offset = 2;
        while (offset < buffer.byteLength - 8) {
          if (view.getUint8(offset) !== 0xff) {
            offset++;
            continue;
          }
          const marker = view.getUint8(offset + 1);
          if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
            const height = view.getUint16(offset + 5);
            const width = view.getUint16(offset + 7);
            return { width, height };
          }
          if (marker === 0xd9 || marker === 0xda) break;
          if (offset + 4 > buffer.byteLength) break;
          const len = view.getUint16(offset + 2);
          offset += 2 + len;
        }
      }
    } catch {
      // Non-fatal fallback
    }
    return {};
  };

  const extractMediaDetails = async (
    file: File
  ): Promise<{ width?: number; height?: number; duration?: number }> => {
    if (file.size > 200 * 1024 * 1024) {
      return {};
    }

    if (file.type.startsWith('image/') && !isHeicFile(file.name)) {
      const dims = await getImageDimensionsFromHeader(file);
      if (dims.width && dims.height) {
        return dims;
      }
      return {};
    }

    if (file.type.startsWith('video/') && file.size < 200 * 1024 * 1024) {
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
    const MULTIPART_THRESHOLD = 100 * 1024 * 1024; // 100 MB

    try {
      let savedMedia: MediaItem;
      const meta = await extractMediaDetails(item.file);

      if (item.file.size > MULTIPART_THRESHOLD) {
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

  // Parallel Upload Pool (4 concurrent uploads)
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

  const retryFailedUploads = () => {
    const failedItems = queue.filter((i) => i.status === 'error');
    setQueue((prev) =>
      prev.map((it) => (it.status === 'error' ? { ...it, status: 'queued', progress: 0, error: undefined } : it))
    );
    startUpload(failedItems);
  };

  const handleAttemptBack = () => {
    if (isUploading) {
      setShowExitConfirm(true);
    } else {
      onBack();
    }
  };

  const handleConfirmCancelAndExit = () => {
    setShowExitConfirm(false);
    setIsUploading(false);
    onBack();
  };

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

  const currentLockedFolder = initialFolder && initialFolder !== 'All' ? initialFolder : null;
  const effectiveTargetFolder = (
    isCustomFolder
      ? customFolderInput.trim().replace(/^\/+|\/+$/g, '')
      : destinationFolder.trim().replace(/^\/+|\/+$/g, '')
  ) || '/';

  const addTagSuggestion = (tag: string) => {
    const cleanTag = tag.replace(/^#/, '');
    const current = globalTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (!current.includes(cleanTag)) {
      setGlobalTags(current.length > 0 ? `${current.join(', ')}, ${cleanTag}` : cleanTag);
    }
  };

  return (
    <div className="upload-page-container">
      {/* Hidden file & folder inputs */}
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

      {/* Top Navigation & Status Bar */}
      <div className="upload-page-topbar glass-panel">
        <div className="upload-topbar-left">
          <button
            type="button"
            className="btn-back-vault"
            onClick={handleAttemptBack}
            title="Return to Vault Explorer"
          >
            <ArrowLeft size={18} />
            <span>Back to Vault</span>
          </button>

          <div className="upload-topbar-breadcrumbs">
            <span className="breadcrumb-vault">Vault</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">AWS S3 Upload Studio</span>
            <span className="badge-s3-pulse">
              <Cloud size={12} /> AWS S3 Direct
            </span>
          </div>
        </div>

        <div className="upload-topbar-right">
          {queue.length > 0 && (
            <div className="upload-topbar-stat glass-pill">
              <Layers size={14} className="text-accent" />
              <span>
                <strong>{queue.length} files</strong> ({formatBytes(totalBytes)})
              </span>
              {completedCount > 0 && (
                <span className="stat-completed-badge">
                  {completedCount}/{queue.length} done
                </span>
              )}
            </div>
          )}

          {isAllFinished ? (
            failedCount === 0 ? (
              <button
                type="button"
                className="btn btn-primary pulse-glow"
                onClick={() => {
                  if (onNavigateFolder && effectiveTargetFolder !== '/') {
                    onNavigateFolder(effectiveTargetFolder);
                  } else {
                    onBack();
                  }
                }}
              >
                <FolderCheck size={16} />
                <span>View Files in Vault</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary pulse-glow"
                onClick={retryFailedUploads}
              >
                <RotateCw size={15} />
                <span>Retry {failedCount} Failed Files</span>
              </button>
            )
          ) : (
            queue.length > 0 && (
              <button
                type="button"
                className="btn btn-primary pulse-glow"
                onClick={() => startUpload()}
                disabled={isUploading}
              >
                {isUploading ? (
                  <>
                    <Loader2 size={16} className="spin-anim" />
                    <span>Uploading ({completedCount}/{queue.length})...</span>
                  </>
                ) : (
                  <>
                    <UploadCloud size={16} />
                    <span>Upload {queue.length} {queue.length === 1 ? 'File' : 'Files'} to Vault</span>
                  </>
                )}
              </button>
            )
          )}
        </div>
      </div>

      {/* Main Studio Grid: Two-column layout with sidebar and spacious main queue */}
      <div className="upload-studio-grid">
        {/* Left Sidebar: Destination, Batch Metadata & Engine Performance */}
        <aside className="upload-sidebar-panel">
          {/* Destination Folder Card */}
          <div className="studio-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <Folder size={17} className="text-accent" />
                <h4 className="studio-card-title">Destination Folder</h4>
              </div>
            </div>

            {currentLockedFolder && !isChangingFolder ? (
              <div className="target-locked-box">
                <div className="target-locked-content">
                  <span className="target-locked-label">Uploading directly into folder:</span>
                  <div className="target-locked-path-row">
                    <FolderCheck size={18} className="text-accent" />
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
              <div className="folder-select-controls">
                {!isCustomFolder ? (
                  <>
                    <label className="sidebar-field-label">Select Target Folder</label>
                    <div className="folder-select-wrapper">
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
                            📁 {f.folder_path} ({f.items_count} items)
                          </option>
                        ))}
                        <option value="__new__">+ Create New Folder...</option>
                      </select>
                    </div>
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
                        Back to "{initialFolder}"
                      </button>
                    )}
                  </>
                ) : (
                  <div className="custom-folder-wrap">
                    <label className="sidebar-field-label">New Folder Path</label>
                    <input
                      type="text"
                      placeholder="e.g. photos/vacation"
                      value={customFolderInput}
                      onChange={(e) => setCustomFolderInput(e.target.value)}
                      className="meta-input custom-folder-input"
                      autoFocus
                      disabled={isUploading}
                    />
                    <div className="custom-folder-actions">
                      <button
                        type="button"
                        className="btn-text-cancel"
                        onClick={() => setIsCustomFolder(false)}
                        disabled={isUploading}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Batch Metadata Card */}
          <div className="studio-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <Tag size={17} className="text-accent" />
                <h4 className="studio-card-title">Batch Metadata</h4>
              </div>
            </div>

            <div className="studio-meta-fields">
              <div className="meta-field">
                <label className="sidebar-field-label">Caption (applied to all files)</label>
                <input
                  type="text"
                  placeholder="e.g. Wedding Reception Highlights"
                  value={globalCaption}
                  onChange={(e) => setGlobalCaption(e.target.value)}
                  disabled={isUploading}
                  className="meta-input"
                />
              </div>

              <div className="meta-field">
                <label className="sidebar-field-label">Tags (comma separated)</label>
                <div className="meta-input-icon-wrap">
                  <Tag size={14} className="meta-input-icon" />
                  <input
                    type="text"
                    placeholder="e.g. wedding, reception, 4k"
                    value={globalTags}
                    onChange={(e) => setGlobalTags(e.target.value)}
                    disabled={isUploading}
                    className="meta-input with-icon"
                  />
                </div>
                {/* Suggested quick tags */}
                <div className="suggested-tags-row">
                  {['#wedding', '#reception', '#family', '#photos', '#raw'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="suggested-tag-pill"
                      onClick={() => addTagSuggestion(t)}
                      disabled={isUploading}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* S3 Engine & Transfer Architecture Specs */}
          <div className="studio-card engine-specs-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <Zap size={16} className="text-amber-400" />
                <h4 className="studio-card-title">S3 Transfer Engine</h4>
              </div>
            </div>
            <ul className="engine-specs-list">
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>Direct S3 Streaming:</strong> Files stream directly from browser to S3 via presigned PUT.
                </div>
              </li>
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>S3 Multipart Support:</strong> Large files (&gt;100MB up to 5TB) auto-split into concurrent parts.
                </div>
              </li>
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>Parallel Concurrency:</strong> 4 workers upload simultaneously with real-time progress.
                </div>
              </li>
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>Instant Header Extraction:</strong> Reads image &amp; video metadata without RAM freezing.
                </div>
              </li>
            </ul>
          </div>
        </aside>

        {/* Right Main Studio Area: Hero Dropzone + Expansive Virtual Queue */}
        <main className="upload-main-panel">
          {/* Completion Celebration Card */}
          {isAllFinished && (
            failedCount === 0 ? (
              <div className="upload-finish-banner upload-success-banner glass-panel">
                <CheckCircle2 size={32} className="text-emerald-400 flex-shrink-0" />
                <div className="banner-text-group">
                  <h3 className="banner-heading">Upload Batch Complete!</h3>
                  <p className="banner-sub">
                    All {completedCount} files ({formatBytes(totalBytes)}) have been safely streamed and indexed into AWS S3 Vault under <strong>{effectiveTargetFolder}</strong>.
                  </p>
                </div>
                <div className="banner-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setQueue([]);
                      setHasStarted(false);
                    }}
                  >
                    Upload Another Batch
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      if (onNavigateFolder && effectiveTargetFolder !== '/') {
                        onNavigateFolder(effectiveTargetFolder);
                      } else {
                        onBack();
                      }
                    }}
                  >
                    View in Vault
                  </button>
                </div>
              </div>
            ) : (
              <div className="upload-finish-banner upload-warning-banner glass-panel">
                <AlertCircle size={32} className="text-amber-400 flex-shrink-0" />
                <div className="banner-text-group">
                  <h3 className="banner-heading">{completedCount} Uploaded, {failedCount} Failed</h3>
                  <p className="banner-sub">
                    Some items encountered network errors. You can retry the failed items without re-uploading successful files.
                  </p>
                </div>
                <div className="banner-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={retryFailedUploads}
                  >
                    <RotateCw size={15} /> Retry Failed Files
                  </button>
                </div>
              </div>
            )
          )}

          {/* Dropzone Hero / Quick Action Bar */}
          {queue.length === 0 ? (
            <div
              className={`upload-dropzone-hero glass-panel ${dragActive ? 'dropzone-active' : ''}`}
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
            >
              <div className="hero-dropzone-icon-circle pulse-glow">
                <UploadCloud size={44} className="text-accent" />
              </div>
              <h3 className="hero-dropzone-title">
                Drag & drop files or folders here
              </h3>
              <p className="hero-dropzone-desc">
                Select high-resolution DSLR photos, RAW files, HEIC images, or 4K/8K videos up to 5 TB.
              </p>

              <div className="hero-dropzone-buttons">
                <button
                  type="button"
                  className="btn-studio-action"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                >
                  <ImageIcon size={18} />
                  <span>Browse Media Files</span>
                </button>

                <button
                  type="button"
                  className="btn-studio-action btn-studio-folder"
                  onClick={() => folderInputRef.current?.click()}
                  disabled={isUploading}
                >
                  <FolderUp size={18} />
                  <span>Upload Entire Folder</span>
                </button>
              </div>

              <div className="hero-dropzone-footer">
                <span>📁 Preserves folder directory structure</span>
                <span>•</span>
                <span>⚡ 4x Parallel S3 streaming</span>
                <span>•</span>
                <span>🔒 Secure direct AWS signature</span>
              </div>
            </div>
          ) : (
            <div className="upload-compact-drop-bar glass-panel">
              <div className="compact-drop-info">
                <FolderCheck size={20} className="text-accent" />
                <div className="compact-drop-text">
                  <span className="compact-drop-count">
                    <strong>{queue.length} files selected</strong> ({formatBytes(totalBytes)})
                  </span>
                  <span className="compact-drop-hint">
                    Destination: <code>{effectiveTargetFolder}</code>
                  </span>
                </div>
              </div>

              {!isUploading && !isAllFinished && (
                <div className="compact-drop-actions">
                  <button
                    type="button"
                    className="btn-compact-action"
                    onClick={() => fileInputRef.current?.click()}
                    title="Add more files to queue"
                  >
                    <Plus size={14} /> Add Files
                  </button>
                  <button
                    type="button"
                    className="btn-compact-action"
                    onClick={() => folderInputRef.current?.click()}
                    title="Add another folder"
                  >
                    <FolderUp size={14} /> Add Folder
                  </button>
                  <button
                    type="button"
                    className="btn-compact-action btn-compact-clear"
                    onClick={() => setQueue([])}
                    title="Clear queue"
                  >
                    <Trash2 size={14} /> Clear All
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Virtualized File Queue Section */}
          {queue.length > 0 && (
            <div className="upload-studio-queue-section glass-panel">
              <div className="studio-queue-header">
                <div className="queue-header-left">
                  <h4 className="queue-header-title">Selected Upload Queue</h4>
                  <span className="queue-count-pill">{queue.length} items</span>
                </div>
                <div className="queue-header-right">
                  <span className="queue-status-summary">
                    {completedCount} of {queue.length} completed
                  </span>
                </div>
              </div>

              <div
                ref={scrollContainerRef}
                className="queue-virtual-scroll smooth-scroll"
                onScroll={handleScroll}
                style={{ height: '560px', overflowY: 'auto' }}
              >
                <div style={{ height: topSpacerHeight, width: '100%' }} />
                {visibleItems.map((item) => {
                  const ext = item.file.name.split('.').pop()?.toUpperCase() || 'FILE';
                  const isHeic = isHeicFile(item.file.name);
                  const isImg = item.file.type.startsWith('image/') || isHeic;
                  const isVid = item.file.type.startsWith('video/');
                  const isLarge = item.file.size > 100 * 1024 * 1024;
                  const effectiveItemFolder = getEffectiveFolderForItem(item);

                  return (
                    <div key={item.id} className="studio-queue-card glass-pill">
                      {/* Thumbnail / Type Badge */}
                      <div className="queue-thumb-wrap">
                        {isVid ? (
                          <div className="queue-icon-box vid-box">
                            <Film size={18} className="text-accent" />
                            <span className="queue-ext-badge">{ext}</span>
                          </div>
                        ) : isHeic ? (
                          <div className="queue-icon-box heic-badge-box">
                            <span className="heic-badge-text">HEIC</span>
                          </div>
                        ) : isImg ? (
                          <div className="queue-icon-box img-box">
                            <ImageIcon size={18} className="text-amber-400" />
                            <span className="queue-ext-badge">{ext}</span>
                          </div>
                        ) : (
                          <div className="queue-icon-box doc-box">
                            <FileText size={18} className="text-secondary" />
                            <span className="queue-ext-badge">{ext}</span>
                          </div>
                        )}
                      </div>

                      {/* Main Item Info & Progress */}
                      <div className="queue-item-details">
                        <div className="queue-item-top">
                          <div className="queue-item-name-folder">
                            <span className="queue-filename" title={item.file.name}>
                              {item.file.name}
                            </span>
                            {effectiveItemFolder !== '/' && (
                              <span
                                className="queue-folder-tag"
                                title={`Destination folder: ${effectiveItemFolder}`}
                              >
                                📁 {effectiveItemFolder}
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
                          type="button"
                          onClick={() => removeQueueItem(item.id)}
                          className="queue-remove-btn"
                          title="Remove file"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  );
                })}
                <div style={{ height: bottomSpacerHeight, width: '100%' }} />
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Safe Exit Confirmation Modal */}
      {showExitConfirm && (
        <div className="modal-backdrop">
          <div className="close-confirm-overlay glass-panel">
            <div className="close-confirm-content">
              <AlertTriangle size={40} className="text-amber-400" />
              <h4 className="confirm-title">Upload in Progress!</h4>
              <p className="confirm-desc">
                Files are currently uploading to S3. If you leave this page now, the remaining{' '}
                <strong>{queue.length - completedCount} files</strong> will not be uploaded.
              </p>
              <div className="confirm-buttons-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowExitConfirm(false)}
                >
                  Keep Uploading
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleConfirmCancelAndExit}
                >
                  Stop Uploads & Leave
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
