import React from 'react';
import { CloudUpload, FileText, Folder, FolderOpen, Search } from 'lucide-react';
import type { FolderSummary, MediaItem } from '../types';
import { FolderCard } from './FolderCard';
import { MediaCard } from './MediaCard';

interface MediaGridProps {
  currentPath: string;
  folders: FolderSummary[];
  items: MediaItem[];
  isLoading: boolean;
  onOpenFolder: (folderPath: string) => void;
  onDeleteFolder?: (folder: FolderSummary, e: React.MouseEvent) => void;
  onSelectMedia: (item: MediaItem) => void;
  onToggleFavorite: (id: string, current: boolean, e: React.MouseEvent) => void;
  onDeleteMedia: (item: MediaItem, e: React.MouseEvent) => void;
  onOpenUpload: () => void;
  hasFilters: boolean;
  onClearFilters: () => void;
}

export const MediaGrid: React.FC<MediaGridProps> = ({
  currentPath,
  folders,
  items,
  isLoading,
  onOpenFolder,
  onDeleteFolder,
  onSelectMedia,
  onToggleFavorite,
  onDeleteMedia,
  onOpenUpload,
  hasFilters,
  onClearFilters,
}) => {
  const isRoot = currentPath === '/' || currentPath === '';
  const currentFolderName = isRoot
    ? 'Vault'
    : currentPath.split('/').filter(Boolean).pop() || currentPath;

  if (isLoading && items.length === 0 && folders.length === 0) {
    return (
      <div className="explorer-grid-wrapper">
        <div className="folders-grid">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="folder-card-skeleton glass-panel shimmer" />
          ))}
        </div>
        <div className="media-grid-container mt-6">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="media-card-skeleton glass-panel">
              <div className="skeleton-thumb shimmer" />
              <div className="skeleton-info">
                <div className="skeleton-line shimmer" style={{ width: '70%' }} />
                <div className="skeleton-line shimmer" style={{ width: '40%' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isEmpty = folders.length === 0 && items.length === 0;

  if (isEmpty) {
    return (
      <div className="empty-vault glass-panel">
        {hasFilters ? (
          <>
            <div className="empty-icon-circle">
              <Search size={32} className="text-secondary" />
            </div>
            <h3 className="empty-title">No matching files found</h3>
            <p className="empty-desc">
              No results found in {currentFolderName}. Try clearing your search query.
            </p>
            <button onClick={onClearFilters} className="btn btn-secondary mt-4">
              Clear Search
            </button>
          </>
        ) : (
          <>
            <div className="empty-icon-circle pulse-glow">
              {isRoot ? (
                <CloudUpload size={36} className="text-accent" />
              ) : (
                <FolderOpen size={36} className="text-accent" />
              )}
            </div>
            <h3 className="empty-title">
              {isRoot ? 'Your Vault is Empty' : `Folder "${currentFolderName}" is Empty`}
            </h3>
            <p className="empty-desc">
              {isRoot
                ? 'Create a folder or upload your pictures, videos, and documents directly to AWS S3.'
                : `There are no files or subfolders inside "${currentFolderName}" yet.`}
            </p>
            <button
              onClick={onOpenUpload}
              className="btn btn-primary mt-4 pulse-glow"
            >
              {isRoot ? 'Upload First File' : `Upload files to "${currentFolderName}"`}
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="explorer-grid-wrapper">
      {/* Folder Context Banner (When inside a folder) */}
      {!isRoot && (
        <div className="folder-action-banner glass-panel">
          <div className="folder-action-info">
            <div className="folder-banner-icon-glow">
              <FolderOpen size={24} className="text-accent" />
            </div>
            <div>
              <div className="folder-banner-title-row">
                <span className="folder-banner-label">Active Folder:</span>
                <span className="folder-banner-name">{currentFolderName}</span>
                <span className="folder-banner-path-badge">{currentPath}</span>
              </div>
              <p className="folder-banner-subtitle">
                {items.length} {items.length === 1 ? 'file' : 'files'} stored in this folder
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenUpload}
            className="btn-upload-in-folder pulse-glow"
            title={`Upload files directly into ${currentFolderName}`}
          >
            <CloudUpload size={17} />
            <span>Upload files in this folder</span>
          </button>
        </div>
      )}

      {/* 1. Folders Section */}
      {folders.length > 0 && (
        <section className="explorer-section">
          <div className="explorer-section-header">
            <h3 className="explorer-section-title">
              <Folder size={17} className="text-accent mr-1.5" />
              <span>Folders</span>
              <span className="explorer-count-badge">{folders.length}</span>
            </h3>
          </div>
          <div className="folders-grid">
            {folders.map((folder) => (
              <FolderCard
                key={folder.folder_path}
                folder={folder}
                onOpen={onOpenFolder}
                onDelete={onDeleteFolder}
              />
            ))}
          </div>
        </section>
      )}

      {/* 2. Files Section */}
      {items.length > 0 && (
        <section className="explorer-section mt-6">
          {folders.length > 0 && (
            <div className="explorer-section-header">
              <h3 className="explorer-section-title">
                <FileText size={17} className="text-secondary mr-1.5" />
                <span>Files</span>
                <span className="explorer-count-badge">{items.length}</span>
              </h3>
            </div>
          )}
          <div className="media-grid-container">
            {items.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                onSelect={onSelectMedia}
                onToggleFavorite={onToggleFavorite}
                onDelete={onDeleteMedia}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
