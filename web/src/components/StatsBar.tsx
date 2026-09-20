import React from 'react';
import { FileText, Film, Folder, HardDrive, Heart, Image as ImageIcon } from 'lucide-react';
import type { StorageStats } from '../types';
import { formatBytes } from '../services/api';

interface StatsBarProps {
  stats: StorageStats | null;
}

export const StatsBar: React.FC<StatsBarProps> = ({ stats }) => {
  if (!stats) return null;

  return (
    <div className="stats-grid">
      {/* Total Vault */}
      <div className="stat-card glass-panel">
        <div className="stat-card-header">
          <span className="stat-label">Total Vault</span>
          <div className="stat-icon-badge stat-all">
            <HardDrive size={16} />
          </div>
        </div>
        <div className="stat-value">{stats.total_items}</div>
        <div className="stat-footer">{formatBytes(stats.total_bytes)} storage</div>
      </div>

      {/* Folders */}
      <div className="stat-card glass-panel">
        <div className="stat-card-header">
          <span className="stat-label">Directories</span>
          <div className="stat-icon-badge stat-folder">
            <Folder size={16} />
          </div>
        </div>
        <div className="stat-value">{stats.folders_count}</div>
        <div className="stat-footer">Organized folders</div>
      </div>

      {/* Photos */}
      <div className="stat-card glass-panel">
        <div className="stat-card-header">
          <span className="stat-label">Photos</span>
          <div className="stat-icon-badge stat-photo">
            <ImageIcon size={16} />
          </div>
        </div>
        <div className="stat-value">{stats.images_count}</div>
        <div className="stat-footer">High-res images</div>
      </div>

      {/* Videos */}
      <div className="stat-card glass-panel">
        <div className="stat-card-header">
          <span className="stat-label">Videos</span>
          <div className="stat-icon-badge stat-video">
            <Film size={16} />
          </div>
        </div>
        <div className="stat-value">{stats.videos_count}</div>
        <div className="stat-footer">Direct streaming</div>
      </div>

      {/* Documents */}
      <div className="stat-card glass-panel">
        <div className="stat-card-header">
          <span className="stat-label">Documents</span>
          <div className="stat-icon-badge stat-doc">
            <FileText size={16} />
          </div>
        </div>
        <div className="stat-value">{stats.documents_count}</div>
        <div className="stat-footer">Files & archives</div>
      </div>

      {/* Favorites */}
      <div className="stat-card glass-panel">
        <div className="stat-card-header">
          <span className="stat-label">Favorites</span>
          <div className="stat-icon-badge stat-fav">
            <Heart size={16} />
          </div>
        </div>
        <div className="stat-value">{stats.favorites_count}</div>
        <div className="stat-footer">Starred media</div>
      </div>
    </div>
  );
};
