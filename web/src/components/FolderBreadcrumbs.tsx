import React, { useState } from 'react';
import { Folder, FolderPlus, Layers, Plus, X } from 'lucide-react';
import type { FolderSummary } from '../types';

interface FolderBreadcrumbsProps {
  folders: FolderSummary[];
  currentFolder: string;
  onSelectFolder: (folder: string) => void;
  onCreateFolder?: (newFolder: string) => void;
}

export const FolderBreadcrumbs: React.FC<FolderBreadcrumbsProps> = ({
  folders,
  currentFolder,
  onSelectFolder,
  onCreateFolder,
}) => {
  const [isCreating, setIsCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim().replace(/^\/+|\/+$/g, '');
    if (trimmed && onCreateFolder) {
      onCreateFolder(trimmed);
      setNewFolderName('');
      setIsCreating(false);
    }
  };

  return (
    <div className="folder-navigation-container">
      <div className="folder-pills-scroll">
        {/* All Items Pill */}
        <button
          className={`folder-pill ${currentFolder === 'All' ? 'folder-pill-active' : ''}`}
          onClick={() => onSelectFolder('All')}
        >
          <Layers size={14} className="folder-pill-icon" />
          <span>All Vault</span>
        </button>

        {/* Existing Folders */}
        {folders.map((f) => {
          const isRoot = f.folder_path === '/';
          const displayName = isRoot ? 'Root (/)' : f.folder_path;
          const isActive = currentFolder === f.folder_path;

          return (
            <button
              key={f.folder_path}
              className={`folder-pill ${isActive ? 'folder-pill-active' : ''}`}
              onClick={() => onSelectFolder(f.folder_path)}
              title={`Folder: ${displayName} (${f.items_count} items)`}
            >
              <Folder size={14} className="folder-pill-icon" />
              <span className="folder-pill-label">{displayName}</span>
              <span className="folder-pill-count">{f.items_count}</span>
            </button>
          );
        })}

        {/* New Folder Creation */}
        {isCreating ? (
          <form onSubmit={handleCreateSubmit} className="new-folder-form">
            <input
              type="text"
              placeholder="e.g. vacation/tokyo"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              className="new-folder-input"
              autoFocus
            />
            <button type="submit" className="btn-save-folder" title="Create Folder">
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="btn-cancel-folder"
              onClick={() => {
                setIsCreating(false);
                setNewFolderName('');
              }}
              title="Cancel"
            >
              <X size={14} />
            </button>
          </form>
        ) : (
          <button
            className="folder-pill folder-pill-create"
            onClick={() => setIsCreating(true)}
            title="Create a new folder"
          >
            <FolderPlus size={14} className="folder-pill-icon" />
            <span>+ Folder</span>
          </button>
        )}
      </div>
    </div>
  );
};
