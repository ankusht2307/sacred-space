import React from 'react';
import { ArrowLeft, ChevronRight, Folder, Home } from 'lucide-react';

interface ExplorerBreadcrumbsProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  itemsCount?: number;
}

export const ExplorerBreadcrumbs: React.FC<ExplorerBreadcrumbsProps> = ({
  currentPath,
  onNavigate,
  itemsCount,
}) => {
  const isRoot = currentPath === '/' || currentPath === '';
  const segments = currentPath.split('/').filter(Boolean);

  // Compute parent path for Back button
  const getParentPath = () => {
    if (segments.length <= 1) return '/';
    return segments.slice(0, -1).join('/');
  };

  return (
    <div className="explorer-breadcrumbs-bar">
      <div className="breadcrumbs-left">
        {!isRoot && (
          <button
            type="button"
            className="btn-back-folder"
            onClick={() => onNavigate(getParentPath())}
            title="Go to parent directory"
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
        )}

        <nav className="breadcrumbs-trail" aria-label="Breadcrumb">
          {/* Root / Vault anchor */}
          <button
            type="button"
            className={`breadcrumb-item ${isRoot ? 'breadcrumb-current' : ''}`}
            onClick={() => onNavigate('/')}
          >
            <Home size={15} className="breadcrumb-icon" />
            <span>Vault</span>
          </button>

          {/* Segment anchors */}
          {segments.map((seg, idx) => {
            const pathUpToHere = segments.slice(0, idx + 1).join('/');
            const isLast = idx === segments.length - 1;

            return (
              <React.Fragment key={pathUpToHere}>
                <ChevronRight size={14} className="breadcrumb-separator" />
                <button
                  type="button"
                  className={`breadcrumb-item ${isLast ? 'breadcrumb-current' : ''}`}
                  onClick={() => onNavigate(pathUpToHere)}
                  disabled={isLast}
                >
                  <Folder size={14} className="breadcrumb-icon text-accent" />
                  <span>{seg}</span>
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <div className="breadcrumbs-right">
        {itemsCount !== undefined && (
          <span className="folder-summary-badge">
            {itemsCount} {itemsCount === 1 ? 'item' : 'items'} in this directory
          </span>
        )}
      </div>
    </div>
  );
};
