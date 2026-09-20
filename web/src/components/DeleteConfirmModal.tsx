import React, { useEffect } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import type { MediaItem } from '../types';
import { formatBytes } from '../services/api';

interface DeleteConfirmModalProps {
  isOpen: boolean;
  item: MediaItem | null;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: (item: MediaItem) => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  item,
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

  if (!isOpen || !item) return null;

  return (
    <div className="modal-backdrop" onClick={!isDeleting ? onClose : undefined}>
      <div
        className="delete-modal-card glass-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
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
          <h3 id="delete-dialog-title" className="delete-modal-title">
            Delete Asset Permanently?
          </h3>
          <p className="delete-modal-description">
            This will permanently remove{' '}
            <span className="delete-filename-highlight">"{item.filename}"</span> (
            {formatBytes(item.size_bytes)}) from your AWS S3 bucket and database. This action
            cannot be undone.
          </p>

          {item.folder_path && item.folder_path !== '/' && (
            <div className="delete-item-folder-badge">
              <span>Location: <strong>{item.folder_path}</strong></span>
            </div>
          )}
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
            onClick={() => onConfirm(item)}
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
                Delete Permanently
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
