import React, { useEffect } from 'react';
import { AlertTriangle, Folder, Loader2, Trash2, X } from 'lucide-react';
import type { FolderSummary } from '../types';
import { formatBytes } from '../services/api';

interface DeleteFolderModalProps {
  isOpen: boolean;
  folder: FolderSummary | null;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: (folder: FolderSummary) => void;
}

export const DeleteFolderModal: React.FC<DeleteFolderModalProps> = ({
  isOpen,
  folder,
  isDeleting,
  onClose,
  onConfirm,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'Escape' && !isDeleting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isDeleting, onClose]);

  if (!isOpen || !folder) return null;

  return (
    <div className="modal-backdrop" onClick={!isDeleting ? onClose : undefined}>
      <div
        className="delete-modal-card glass-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-folder-dialog-title"
      >
        <div className="delete-modal-header">
          <div className="delete-warning-icon-wrapper">
            <AlertTriangle size={24} className="text-rose-400" />
          </div>
          <button
            className="btn-icon-close"
            onClick={onClose}
            disabled={isDeleting}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="delete-modal-body">
          <h3 id="delete-folder-dialog-title" className="delete-modal-title">
            Delete Folder Permanently?
          </h3>
          <p className="delete-modal-description">
            This will permanently delete the folder{' '}
            <span className="delete-filename-highlight">"{folder.folder_path}"</span> and all{' '}
            <strong>{folder.items_count} files</strong> ({formatBytes(folder.total_bytes)}) inside
            it from your AWS S3 bucket and database.
          </p>

          <div className="delete-item-folder-badge flex items-center gap-1.5">
            <Folder size={13} className="text-accent" />
            <span>Target: <strong>{folder.folder_path}</strong></span>
          </div>
        </div>

        <div className="delete-modal-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={isDeleting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger-confirm"
            onClick={() => onConfirm(folder)}
            disabled={isDeleting}
            autoFocus
          >
            {isDeleting ? (
              <>
                <Loader2 size={16} className="animate-spin mr-2" />
                Deleting from S3...
              </>
            ) : (
              <>
                <Trash2 size={16} className="mr-2" />
                Delete Folder & Files
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
