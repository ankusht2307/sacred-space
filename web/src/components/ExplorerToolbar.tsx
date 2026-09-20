import React, { useState } from 'react';
import {
  FolderPlus,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  UploadCloud,
  X,
} from 'lucide-react';
import type { DeviceStatusResponse, MediaFilterState } from '../types';

interface ExplorerToolbarProps {
  currentPath: string;
  filters: MediaFilterState;
  onChangeFilters: (newFilters: Partial<MediaFilterState>) => void;
  onRefresh: () => void;
  isLoading: boolean;
  onOpenUpload: () => void;
  onCreateFolder: (folderName: string) => void;
  onOpeniPhoneSync?: () => void;
  deviceStatus?: DeviceStatusResponse | null;
}

export const ExplorerToolbar: React.FC<ExplorerToolbarProps> = ({
  currentPath,
  filters,
  onChangeFilters,
  onRefresh,
  isLoading,
  onOpenUpload,
  onCreateFolder,
  onOpeniPhoneSync,
  deviceStatus,
}) => {
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const isRoot = currentPath === '/' || currentPath === '';
  const currentFolderName = isRoot
    ? 'Vault'
    : currentPath.split('/').filter(Boolean).pop() || currentPath;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim().replace(/^\/+|\/+$/g, '');
    if (clean) {
      // If inside a folder, prefix it with currentPath
      const fullPath = isRoot ? clean : `${currentPath}/${clean}`;
      onCreateFolder(fullPath);
      setNewFolderName('');
      setIsCreatingFolder(false);
    }
  };

  return (
    <div className="explorer-toolbar-container glass-panel">
      {/* Left: Search & Sort */}
      <div className="toolbar-left-group">
        {/* Search Field */}
        <div className="toolbar-search-wrap">
          <Search size={15} className="toolbar-search-icon" />
          <input
            type="text"
            placeholder={`Search in ${currentFolderName}...`}
            value={filters.search}
            onChange={(e) => onChangeFilters({ search: e.target.value })}
            className="toolbar-search-input"
          />
          {filters.search && (
            <button
              type="button"
              onClick={() => onChangeFilters({ search: '' })}
              className="toolbar-search-clear"
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Sort Selector */}
        <div className="toolbar-sort-wrap">
          <select
            value={filters.sort}
            onChange={(e) => onChangeFilters({ sort: e.target.value })}
            className="toolbar-sort-select"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="name">Name (A-Z)</option>
            <option value="size_desc">Size (Largest)</option>
            <option value="size_asc">Size (Smallest)</option>
          </select>
        </div>

        {/* Refresh Button */}
        <button
          type="button"
          onClick={onRefresh}
          className={`toolbar-btn-icon ${isLoading ? 'btn-spin' : ''}`}
          title="Refresh files and folders"
          disabled={isLoading}
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {/* Right: Actions (New Folder & Upload Target) */}
      <div className="toolbar-right-group">
        {/* Inline New Folder Form or Button */}
        {isCreatingFolder ? (
          <form onSubmit={handleCreateSubmit} className="toolbar-new-folder-form">
            <input
              type="text"
              placeholder="Folder name..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              className="toolbar-new-folder-input"
              autoFocus
            />
            <button type="submit" className="toolbar-btn-save-folder" title="Create Folder">
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="toolbar-btn-cancel-folder"
              onClick={() => {
                setIsCreatingFolder(false);
                setNewFolderName('');
              }}
              title="Cancel"
            >
              <X size={14} />
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="btn-toolbar-secondary"
            onClick={() => setIsCreatingFolder(true)}
            title="Create a new folder here"
          >
            <FolderPlus size={15} />
            <span>+ Folder</span>
          </button>
        )}

        {/* Upload Button: clearly indicates current folder target */}
        <button
          type="button"
          onClick={onOpenUpload}
          className="btn-toolbar-primary pulse-glow"
          title={`Upload files to ${currentFolderName}`}
        >
          <UploadCloud size={16} />
          <span>
            {isRoot ? 'Upload to Vault' : `Upload to "${currentFolderName}"`}
          </span>
        </button>

        {/* iPhone Direct Sync Button */}
        {onOpeniPhoneSync && (
          <button
            type="button"
            onClick={onOpeniPhoneSync}
            className="btn-toolbar-iphone"
            title={
              deviceStatus?.connected
                ? `iPhone connected: ${deviceStatus.name || 'iPhone'} (${
                    deviceStatus.locked ? 'Locked' : 'Unlocked'
                  })`
                : 'Connect iPhone via USB for direct S3 vault sync'
            }
          >
            <Smartphone size={15} />
            <span>iPhone Sync</span>
            {deviceStatus?.connected && (
              <span
                className={
                  deviceStatus.locked
                    ? 'iphone-badge-locked'
                    : 'iphone-badge-connected'
                }
                title={deviceStatus.locked ? 'Device is locked' : 'Device is ready'}
              />
            )}
          </button>
        )}
      </div>
    </div>
  );
};
