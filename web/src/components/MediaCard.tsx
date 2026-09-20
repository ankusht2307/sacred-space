import React, { useEffect, useState } from 'react';
import { Download, FileText, Film, Folder, Heart, Image as ImageIcon, Loader2, Play, Trash2 } from 'lucide-react';
import type { MediaItem } from '../types';
import { formatBytes, formatDuration } from '../services/api';
import { convertHeicToJpegUrl, isHeicFile } from '../services/heicPreview';

interface MediaCardProps {
  item: MediaItem;
  onSelect: (item: MediaItem) => void;
  onToggleFavorite: (id: string, current: boolean, e: React.MouseEvent) => void;
  onDelete: (item: MediaItem, e: React.MouseEvent) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  item,
  onSelect,
  onToggleFavorite,
  onDelete,
}) => {
  const isImage = item.media_type === 'image';
  const isVideo = item.media_type === 'video';
  const isHeic = isHeicFile(item.filename);

  const [heicPreviewUrl, setHeicPreviewUrl] = useState<string | null>(
    isHeic ? `/api/media/${item.id}/preview` : null
  );
  const [heicLoading, setHeicLoading] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    if (isHeic) {
      convertHeicToJpegUrl(item.stream_url, item.id)
        .then((url) => {
          if (active) {
            setHeicPreviewUrl(url);
            setHeicLoading(false);
          }
        })
        .catch(() => {
          if (active) {
            setHeicPreviewUrl(`/api/media/${item.id}/preview`);
            setHeicLoading(false);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [item.id, item.stream_url, isHeic]);

  const fileExt = item.filename.split('.').pop()?.toUpperCase() || 'FILE';
  const displayImageUrl = isHeic ? (heicPreviewUrl || `/api/media/${item.id}/preview`) : item.stream_url;

  return (
    <div className="media-card glass-panel" onClick={() => onSelect(item)}>
      {/* Media Preview Container */}
      <div className="media-thumbnail-container">
        {isImage ? (
          isHeic && heicLoading ? (
            <div className="media-preview-loading">
              <Loader2 size={24} className="animate-spin text-accent" />
              <span className="text-xs text-muted mt-1">Decoding HEIC...</span>
            </div>
          ) : !imgError && displayImageUrl ? (
            <img
              src={displayImageUrl}
              alt={item.filename}
              loading="lazy"
              className="media-image"
              onError={(e) => {
                const target = e.currentTarget;
                const previewFallback = `/api/media/${item.id}/preview`;
                const streamFallback = `/api/media/${item.id}/stream`;
                if (!target.src.endsWith(previewFallback)) {
                  target.src = previewFallback;
                } else if (!target.src.endsWith(streamFallback)) {
                  target.src = streamFallback;
                } else {
                  setImgError(true);
                }
              }}
            />
          ) : (
            <div className="doc-thumbnail-placeholder">
              <ImageIcon size={42} className="text-amber-400" />
              <span className="doc-ext-badge">{fileExt}</span>
            </div>
          )
        ) : isVideo ? (
          <div className="video-thumbnail-placeholder">
            <video
              src={item.stream_url}
              preload="metadata"
              className="video-preview-stream"
              muted
              onError={(e) => {
                const target = e.currentTarget;
                const fallback = `/api/media/${item.id}/stream`;
                if (!target.src.endsWith(fallback)) {
                  target.src = fallback;
                }
              }}
            />
            <div className="video-play-badge">
              <Play size={20} className="fill-white text-white ml-0.5" />
            </div>
            {item.duration_seconds && (
              <span className="video-duration-tag">
                {formatDuration(item.duration_seconds)}
              </span>
            )}
          </div>
        ) : (
          <div className="doc-thumbnail-placeholder">
            <FileText size={42} className="doc-icon" />
            <span className="doc-ext-badge">{fileExt}</span>
          </div>
        )}

        {/* Hover Action Overlay */}
        <div className="media-overlay">
          <div className="overlay-top">
            <button
              onClick={(e) => onToggleFavorite(item.id, item.is_favorite, e)}
              className={`action-pill ${item.is_favorite ? 'action-pill-fav-active' : ''}`}
              title={item.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Heart
                size={16}
                className={item.is_favorite ? 'fill-current text-rose-500' : ''}
              />
            </button>

            <button
              onClick={(e) => onDelete(item, e)}
              className="action-pill action-pill-danger"
              title="Delete file permanently"
            >
              <Trash2 size={16} />
            </button>
          </div>

          <div className="overlay-bottom">
            <a
              href={item.download_url}
              download={item.filename}
              onClick={(e) => e.stopPropagation()}
              className="action-pill action-pill-download"
              title="Download original file"
            >
              <Download size={16} />
            </a>
          </div>
        </div>

        {/* Media Type & Folder Badges */}
        <div className="media-type-badge">
          {isVideo ? (
            <span className="badge badge-video">
              <Film size={11} /> VIDEO
            </span>
          ) : isImage ? (
            <span className="badge badge-image">
              {isHeic ? 'HEIC' : item.width && item.height ? `${item.width}×${item.height}` : 'PHOTO'}
            </span>
          ) : (
            <span className="badge badge-doc">{fileExt}</span>
          )}

          {item.folder_path && item.folder_path !== '/' && (
            <span className="badge badge-folder" title={`Folder: ${item.folder_path}`}>
              <Folder size={10} /> {item.folder_path}
            </span>
          )}
        </div>
      </div>

      {/* Card Info */}
      <div className="media-card-info">
        <h4 className="media-filename" title={item.filename}>
          {item.filename}
        </h4>
        <div className="media-metadata-row">
          <span className="media-size">{formatBytes(item.size_bytes)}</span>
          {item.caption && (
            <span className="media-caption-snippet" title={item.caption}>
              • {item.caption}
            </span>
          )}
        </div>

        {item.tags && item.tags.length > 0 && (
          <div className="card-tags-list">
            {item.tags.slice(0, 3).map((tag, idx) => (
              <span key={idx} className="card-tag-badge">
                #{tag}
              </span>
            ))}
            {item.tags.length > 3 && (
              <span className="card-tag-badge">+{item.tags.length - 3}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
