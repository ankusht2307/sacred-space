import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Folder,
  Heart,
  Image as ImageIcon,
  Loader2,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { MediaItem } from '../types';
import { formatBytes, formatDuration, updateMedia } from '../services/api';
import { convertHeicToJpegUrl, isHeicFile } from '../services/heicPreview';

interface MediaViewerProps {
  item: MediaItem | null;
  onClose: () => void;
  onItemUpdated: (updated: MediaItem) => void;
  onDelete: (item: MediaItem) => void;
}

export const MediaViewer: React.FC<MediaViewerProps> = ({
  item,
  onClose,
  onItemUpdated,
  onDelete,
}) => {
  const [caption, setCaption] = useState(item?.caption || '');
  const [tags, setTags] = useState<string[]>(item?.tags || []);
  const [newTagInput, setNewTagInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const isHeic = item ? isHeicFile(item.filename) : false;
  const [heicPreviewUrl, setHeicPreviewUrl] = useState<string | null>(
    item && isHeic ? `/api/media/${item.id}/preview` : null
  );
  const [heicLoading, setHeicLoading] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setCaption(item?.caption || '');
    setTags(item?.tags || []);
    setImgError(false);

    if (item && isHeic) {
      convertHeicToJpegUrl(item.stream_url, item.id)
        .then((url) => {
          setHeicPreviewUrl(url);
          setHeicLoading(false);
        })
        .catch(() => {
          setHeicPreviewUrl(`/api/media/${item.id}/preview`);
          setHeicLoading(false);
        });
    }
  }, [item, isHeic]);

  // Handle ESC key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSaveMetadata = async () => {
    if (!item) return;
    setIsSaving(true);
    try {
      const updated = await updateMedia(item.id, {
        caption: caption.trim() || undefined,
        tags,
      });
      onItemUpdated(updated);
    } catch (err) {
      console.error('Failed to update metadata:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleFavorite = async () => {
    if (!item) return;
    try {
      const updated = await updateMedia(item.id, {
        is_favorite: !item.is_favorite,
      });
      onItemUpdated(updated);
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
    }
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTag = newTagInput.trim().replace(/^#/, '');
    if (cleanTag && !tags.includes(cleanTag)) {
      const updated = [...tags, cleanTag];
      setTags(updated);
      setNewTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleCopyLink = () => {
    if (!item) return;
    navigator.clipboard.writeText(item.stream_url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (!item) return null;

  const isImage = item.media_type === 'image';
  const isVideo = item.media_type === 'video';
  const displayImageUrl = isHeic
    ? (heicPreviewUrl || (item ? `/api/media/${item.id}/preview` : undefined))
    : item.stream_url;

  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div className="viewer-container" onClick={(e) => e.stopPropagation()}>
        {/* Main Canvas / Media Stage */}
        <div className="viewer-stage">
          <button className="viewer-close-floating" onClick={onClose} title="Close viewer (Esc)">
            <X size={20} />
          </button>

          {isImage ? (
            isHeic && heicLoading ? (
              <div className="viewer-loading-stage">
                <Loader2 size={36} className="animate-spin text-accent" />
                <span className="mt-3 text-sm text-muted">Decoding high-resolution HEIC photo...</span>
              </div>
            ) : !imgError && displayImageUrl ? (
              <div className="viewer-image-wrapper">
                <img
                  src={displayImageUrl}
                  alt={item.filename}
                  className="viewer-image"
                  onError={(e) => {
                    const target = e.currentTarget;
                    const previewPath = `/api/media/${item.id}/preview`;
                    const streamPath = `/api/media/${item.id}/stream`;
                    if (!target.src.endsWith(previewPath)) {
                      target.src = previewPath;
                    } else if (!target.src.endsWith(streamPath)) {
                      target.src = streamPath;
                    } else {
                      setImgError(true);
                    }
                  }}
                />
              </div>
            ) : (
              <div className="viewer-doc-wrapper">
                <ImageIcon size={72} className="text-amber-400 mb-4" />
                <h3 className="text-xl font-bold mb-2">{item.filename}</h3>
                <p className="text-secondary text-sm mb-6">HEIC / Raw image format ({formatBytes(item.size_bytes)})</p>
                <a href={item.download_url} download={item.filename} className="btn btn-primary">
                  <Download size={18} />
                  <span>Download Original</span>
                </a>
              </div>
            )
          ) : isVideo ? (
            <div className="viewer-video-wrapper">
              <video
                src={item.stream_url}
                controls
                autoPlay
                className="viewer-video"
                onError={(e) => {
                  const target = e.currentTarget;
                  const fallback = `/api/media/${item.id}/stream`;
                  if (!target.src.endsWith(fallback)) {
                    target.src = fallback;
                  }
                }}
              />
            </div>
          ) : (
            <div className="viewer-doc-wrapper">
              <FileText size={72} className="text-secondary mb-4" />
              <h3 className="text-xl font-bold mb-2">{item.filename}</h3>
              <p className="text-secondary text-sm mb-6">{formatBytes(item.size_bytes)}</p>
              <a
                href={item.download_url}
                download={item.filename}
                className="btn btn-primary"
              >
                <Download size={18} />
                <span>Download Document</span>
              </a>
            </div>
          )}
        </div>

        {/* Details Sidebar */}
        <div className="viewer-sidebar glass-panel">
          <div className="sidebar-header">
            <div className="sidebar-title-row">
              <h3 className="sidebar-title" title={item.filename}>
                {item.filename}
              </h3>
              <button
                onClick={handleToggleFavorite}
                className={`action-pill ${item.is_favorite ? 'action-pill-fav-active' : ''}`}
                title={item.is_favorite ? 'Favorited' : 'Add to favorites'}
              >
                <Heart size={16} className={item.is_favorite ? 'fill-current text-rose-500' : ''} />
              </button>
            </div>
            <span className="sidebar-type-badge">{item.mime_type}</span>
          </div>

          <div className="sidebar-content">
            {/* Quick Actions */}
            <div className="sidebar-actions-grid">
              <a
                href={item.download_url}
                download={item.filename}
                className="btn btn-primary btn-sm flex-1"
              >
                <Download size={15} />
                <span>Download</span>
              </a>

              <button
                onClick={handleCopyLink}
                className="btn btn-secondary btn-sm"
                title="Copy temporary streaming link"
              >
                {copiedLink ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
                <span>{copiedLink ? 'Copied' : 'Link'}</span>
              </button>

              <button
                onClick={() => onDelete(item)}
                className="btn btn-secondary btn-sm text-rose-400 hover:text-rose-300"
                title="Delete from S3 and database"
              >
                <Trash2 size={15} />
              </button>
            </div>

            {/* Technical Metadata Card */}
            <div className="meta-section">
              <span className="section-title">Technical Details</span>
              <div className="meta-details-grid">
                <div className="meta-row">
                  <span className="meta-key">Folder</span>
                  <span className="meta-val flex items-center gap-1">
                    <Folder size={12} className="text-accent" />
                    <strong>{item.folder_path || '/'}</strong>
                  </span>
                </div>

                <div className="meta-row">
                  <span className="meta-key">File Size</span>
                  <span className="meta-val">{formatBytes(item.size_bytes)}</span>
                </div>

                {item.width && item.height && (
                  <div className="meta-row">
                    <span className="meta-key">Dimensions</span>
                    <span className="meta-val">
                      {item.width} × {item.height}
                    </span>
                  </div>
                )}

                {item.duration_seconds && (
                  <div className="meta-row">
                    <span className="meta-key">Duration</span>
                    <span className="meta-val">{formatDuration(item.duration_seconds)}</span>
                  </div>
                )}

                <div className="meta-row">
                  <span className="meta-key">Uploaded</span>
                  <span className="meta-val">
                    {new Date(item.created_at).toLocaleString()}
                  </span>
                </div>

                <div className="meta-row">
                  <span className="meta-key">S3 Key</span>
                  <span className="meta-val font-mono text-xs truncate" title={item.s3_key}>
                    {item.s3_key}
                  </span>
                </div>
              </div>
            </div>

            {/* Caption Editor */}
            <div className="meta-section">
              <span className="section-title">Caption & Description</span>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a description or note about this file..."
                rows={3}
                className="caption-textarea"
              />
            </div>

            {/* Tags Editor */}
            <div className="meta-section">
              <span className="section-title">Tags</span>
              <div className="tags-display-wrap">
                {tags.map((t) => (
                  <span key={t} className="viewer-tag-pill">
                    #{t}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(t)}
                      className="tag-remove-x"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>

              <form onSubmit={handleAddTag} className="add-tag-form">
                <input
                  type="text"
                  placeholder="Add tag and press Enter..."
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  className="add-tag-input"
                />
                <button type="submit" className="btn btn-secondary btn-icon-small">
                  <Plus size={14} />
                </button>
              </form>
            </div>

            {/* Save Button */}
            <div className="sidebar-save-footer">
              <button
                onClick={handleSaveMetadata}
                disabled={isSaving}
                className="btn btn-primary w-full"
              >
                <Save size={16} />
                <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
