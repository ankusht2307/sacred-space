import React from 'react';
import { Folder, Trash2, ChevronRight } from 'lucide-react';
import type { FolderSummary } from '../types';
import { formatBytes } from '../services/api';

interface FolderCardProps {
  folder: FolderSummary;
  onOpen: (folderPath: string) => void;
  onDelete?: (folder: FolderSummary, e: React.MouseEvent) => void;
}

export const FolderCard: React.FC<FolderCardProps> = ({ folder, onOpen, onDelete }) => {
  // Extract display name from path (e.g., "vacation/tokyo" -> "tokyo")
  const pathSegments = folder.folder_path.split('/').filter(Boolean);
  const displayName = pathSegments[pathSegments.length - 1] || folder.folder_path;

  return (
    <div
      className="folder-card glass-panel"
      onClick={() => onOpen(folder.folder_path)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          onOpen(folder.folder_path);
        }
      }}
    >
      <div className="folder-card-top">
        <div className="folder-icon-glow">
          <Folder size={28} className="folder-svg-icon" />
        </div>

        {onDelete && (
          <button
            type="button"
            className="folder-delete-btn"
            title={`Delete folder "${displayName}"`}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(folder, e);
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>

      <div className="folder-card-info">
        <h4 className="folder-card-title" title={folder.folder_path}>
          {displayName}
        </h4>
        <div className="folder-card-meta">
          <span>{folder.items_count} {folder.items_count === 1 ? 'item' : 'items'}</span>
          <span className="meta-separator">•</span>
          <span>{formatBytes(folder.total_bytes)}</span>
        </div>
      </div>

      <div className="folder-card-arrow">
        <ChevronRight size={16} />
      </div>
    </div>
  );
};
