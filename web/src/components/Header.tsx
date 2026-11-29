import React from 'react';
import { ArrowLeft, Cloud, HardDrive, Plus, Sparkles } from 'lucide-react';
import type { StorageStats } from '../types';
import { formatBytes } from '../services/api';

interface HeaderProps {
  stats: StorageStats | null;
  onOpenUpload: () => void;
  currentView?: 'explorer' | 'upload' | 'iphone-sync';
  onBackToVault?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  stats,
  onOpenUpload,
  currentView = 'explorer',
  onBackToVault,
}) => {
  const isStudioView = currentView === 'upload' || currentView === 'iphone-sync';

  return (
    <header className="header-container">
      <div className="header-left">
        <div
          className="logo-group"
          style={{ cursor: isStudioView ? 'pointer' : 'default' }}
          onClick={() => {
            if (isStudioView && onBackToVault) {
              onBackToVault();
            }
          }}
          title={isStudioView ? 'Return to Vault Explorer' : 'Sacred Space Vault'}
        >
          <div className="logo-icon-wrapper">
            <Sparkles className="logo-icon" size={22} />
          </div>
          <div>
            <div className="logo-title-row">
              <h1 className="logo-title">SACRED SPACE</h1>
              <span className="badge-s3">
                <Cloud size={12} /> AWS S3
              </span>
            </div>
            <p className="logo-subtitle">Personal Cloud & Media Vault</p>
          </div>
        </div>
      </div>

      <div className="header-right">
        {stats && (
          <div className="storage-quick-stat glass-pill">
            <HardDrive size={15} className="stat-icon-drive" />
            <div className="storage-stat-text">
              <span className="storage-amount">{formatBytes(stats.total_bytes)}</span>
              <span className="storage-divider">/</span>
              <span className="storage-count">{stats.total_items} items</span>
            </div>
          </div>
        )}

        {isStudioView ? (
          <button
            onClick={onBackToVault || onOpenUpload}
            className="btn btn-secondary"
            id="back-vault-button"
            title="Return to Vault Explorer"
          >
            <ArrowLeft size={16} />
            <span>Back to Vault</span>
          </button>
        ) : (
          <button
            onClick={onOpenUpload}
            className="btn btn-primary pulse-glow"
            id="upload-button"
          >
            <Plus size={18} />
            <span>Upload Media</span>
          </button>
        )}
      </div>
    </header>
  );
};

