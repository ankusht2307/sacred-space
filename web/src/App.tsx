import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './App.css';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { DeleteFolderModal } from './components/DeleteFolderModal';
import { ExplorerBreadcrumbs } from './components/ExplorerBreadcrumbs';
import { ExplorerToolbar } from './components/ExplorerToolbar';
import { Header } from './components/Header';
import { MediaGrid } from './components/MediaGrid';
import { MediaViewer } from './components/MediaViewer';
import { StatsBar } from './components/StatsBar';
import { UploadModal } from './components/UploadModal';
import { UploadPage } from './components/UploadPage';
import { IPhoneSyncModal } from './components/iPhoneSyncModal';
import { IPhoneSyncPage } from './components/IPhoneSyncPage';
import {
  deleteFolder,
  deleteMedia,
  fetchDeviceStatus,
  fetchFolders,
  fetchMedia,
  fetchStats,
  updateMedia,
} from './services/api';
import type {
  DeviceStatusResponse,
  FolderSummary,
  MediaFilterState,
  MediaItem,
  PaginatedMedia,
  StorageStats,
} from './types';

/**
 * Extracts immediate child folders for a given directory path from the flat list of all folders
 */
function getDirectChildFolders(allFolders: FolderSummary[], currentPath: string): FolderSummary[] {
  const normalizedCurrent = currentPath === '/' ? '' : currentPath.replace(/^\/+|\/+$/g, '');
  const prefix = normalizedCurrent ? `${normalizedCurrent}/` : '';

  const childMap = new Map<string, { items_count: number; total_bytes: number }>();

  for (const f of allFolders) {
    if (f.folder_path === '/') continue;
    const p = f.folder_path.replace(/^\/+|\/+$/g, '');

    if (!normalizedCurrent) {
      // At root: extract the top-level folder name (e.g. "summer_trip" from "summer_trip/beach")
      const topSegment = p.split('/')[0];
      const existing = childMap.get(topSegment) || { items_count: 0, total_bytes: 0 };
      childMap.set(topSegment, {
        items_count: existing.items_count + f.items_count,
        total_bytes: existing.total_bytes + f.total_bytes,
      });
    } else if (p.startsWith(prefix)) {
      // Inside a folder: extract the next subfolder level
      const remainder = p.slice(prefix.length);
      const nextSegment = remainder.split('/')[0];
      const fullChildPath = `${normalizedCurrent}/${nextSegment}`;
      const existing = childMap.get(fullChildPath) || { items_count: 0, total_bytes: 0 };
      childMap.set(fullChildPath, {
        items_count: existing.items_count + f.items_count,
        total_bytes: existing.total_bytes + f.total_bytes,
      });
    }
  }

  return Array.from(childMap.entries())
    .map(([folder_path, stats]) => ({
      folder_path,
      items_count: stats.items_count,
      total_bytes: stats.total_bytes,
    }))
    .sort((a, b) => a.folder_path.localeCompare(b.folder_path));
}

export function App() {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [media, setMedia] = useState<PaginatedMedia | null>(null);
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('/');

  const [filters, setFilters] = useState<MediaFilterState>({
    mediaType: 'all',
    isFavorite: null,
    search: '',
    sort: 'newest',
    folder: '/',
  });
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [currentView, setCurrentView] = useState<'explorer' | 'upload' | 'iphone-sync'>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.hash === '#upload') return 'upload';
      if (window.location.hash === '#iphone-sync') return 'iphone-sync';
    }
    return 'explorer';
  });
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [deleteTargetMedia, setDeleteTargetMedia] = useState<MediaItem | null>(null);
  const [deleteTargetFolder, setDeleteTargetFolder] = useState<FolderSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isIPhoneSyncOpen, setIsIPhoneSyncOpen] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusResponse | null>(null);

  // Sync currentView with browser URL hash
  useEffect(() => {
    const handleHashChange = () => {
      if (window.location.hash === '#upload') {
        setCurrentView('upload');
      } else if (window.location.hash === '#iphone-sync') {
        setCurrentView('iphone-sync');
      } else {
        setCurrentView('explorer');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigateToUpload = (targetFolder?: string) => {
    if (targetFolder) {
      setCurrentPath(targetFolder);
    }
    setCurrentView('upload');
    if (window.location.hash !== '#upload') {
      window.location.hash = '#upload';
    }
  };

  const navigateToIPhoneSync = () => {
    setCurrentView('iphone-sync');
    if (window.location.hash !== '#iphone-sync') {
      window.location.hash = '#iphone-sync';
    }
  };

  const navigateToExplorer = (targetFolder?: string) => {
    if (targetFolder) {
      handleNavigate(targetFolder);
    }
    setCurrentView('explorer');
    if (window.location.hash === '#upload' || window.location.hash === '#iphone-sync') {
      window.location.hash = '';
    }
  };

  // Background USB status check for live toolbar pill
  useEffect(() => {
    let isSubscribed = true;
    const checkDev = async () => {
      try {
        const s = await fetchDeviceStatus();
        if (isSubscribed) {
          setDeviceStatus(s);
        }
      } catch {
        // ignore if not connected
      }
    };
    checkDev();
    const interval = setInterval(checkDev, 4000);
    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const loadStats = useCallback(async () => {
    try {
      const data = await fetchStats();
      setStats(data);
    } catch (err) {
      console.error('Failed to load storage statistics:', err);
    }
  }, []);

  const loadFolders = useCallback(async () => {
    try {
      const data = await fetchFolders();
      setFolders(data);
    } catch (err) {
      console.error('Failed to load folders:', err);
    }
  }, []);

  const loadMedia = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchMedia({ ...filters, folder: currentPath }, page, 100);
      setMedia(data);
    } catch (err) {
      console.error('Failed to load directory items:', err);
      showToast('Could not load directory items');
    } finally {
      setIsLoading(false);
    }
  }, [filters, currentPath, page]);

  useEffect(() => {
    loadStats();
    loadFolders();
  }, [loadStats, loadFolders]);

  useEffect(() => {
    loadMedia();
  }, [loadMedia]);

  // Compute child folders for current directory level
  const currentLevelFolders = useMemo(() => {
    return getDirectChildFolders(folders, currentPath);
  }, [folders, currentPath]);

  const handleNavigate = (path: string) => {
    const cleanPath = path === '' ? '/' : path;
    setCurrentPath(cleanPath);
    setFilters((prev) => ({
      ...prev,
      folder: cleanPath,
      search: '', // clear search when navigating
    }));
    setPage(1);
  };

  const handleCreateFolder = (folderPath: string) => {
    setCurrentPath(folderPath);
    setFilters((prev) => ({
      ...prev,
      folder: folderPath,
    }));
    setPage(1);
    navigateToUpload(folderPath);
    showToast(`Created folder "${folderPath}". Ready to upload.`);
  };

  const handleFilterChange = (newFilters: Partial<MediaFilterState>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
    setPage(1);
  };

  const handleClearFilters = () => {
    setFilters((prev) => ({
      ...prev,
      search: '',
      sort: 'newest',
    }));
    setPage(1);
  };

  const handleToggleFavorite = async (
    id: string,
    current: boolean,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    try {
      const updated = await updateMedia(id, { is_favorite: !current });
      setMedia((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          items: prev.items.map((item) => (item.id === id ? updated : item)),
        };
      });
      if (selectedMedia?.id === id) {
        setSelectedMedia(updated);
      }
      loadStats();
      showToast(!current ? 'Added to Favorites' : 'Removed from Favorites');
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
      showToast('Failed to update favorite status');
    }
  };

  const handleDeleteMediaConfirm = async (item: MediaItem) => {
    setIsDeleting(true);
    try {
      await deleteMedia(item.id);
      setMedia((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          items: prev.items.filter((it) => it.id !== item.id),
          total: Math.max(0, prev.total - 1),
        };
      });
      if (selectedMedia?.id === item.id) {
        setSelectedMedia(null);
      }
      setDeleteTargetMedia(null);
      loadStats();
      loadFolders();
      showToast(`Deleted "${item.filename}"`);
    } catch (err) {
      console.error('Failed to delete media:', err);
      showToast('Failed to delete media file');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteFolderConfirm = async (folder: FolderSummary) => {
    setIsDeleting(true);
    try {
      await deleteFolder(folder.folder_path);
      setDeleteTargetFolder(null);
      loadStats();
      loadFolders();
      loadMedia();
      showToast(`Deleted folder "${folder.folder_path}" and its contents`);
    } catch (err) {
      console.error('Failed to delete folder:', err);
      showToast('Failed to delete folder');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleItemUpdated = (updated: MediaItem) => {
    setSelectedMedia(updated);
    setMedia((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
      };
    });
    loadStats();
    loadFolders();
    showToast('Metadata updated');
  };

  const handleUploadSuccess = () => {
    loadStats();
    loadFolders();
    loadMedia();
    showToast('Uploads completed & synced to S3');
  };

  const handleiPhoneSyncComplete = (targetFolder?: string) => {
    loadStats();
    loadFolders();
    if (targetFolder) {
      handleNavigate(targetFolder);
    } else {
      loadMedia();
    }
    showToast('iPhone photos successfully backed up to S3 Vault!');
  };

  const hasActiveSearch = Boolean(filters.search.trim());

  return (
    <div className="app-container">
      {/* Ambient background glows */}
      <div className="ambient-glow-1" />
      <div className="ambient-glow-2" />

      {/* Header with dual-mode awareness */}
      <Header
        stats={stats}
        onOpenUpload={() => navigateToUpload()}
        currentView={currentView}
        onBackToVault={() => navigateToExplorer()}
      />

      {/* Main View: Dedicated Full-Page Upload Studio OR File Explorer */}
      {currentView === 'upload' ? (
        <UploadPage
          onBack={() => navigateToExplorer()}
          onUploadSuccess={handleUploadSuccess}
          initialFolder={currentPath}
          availableFolders={folders}
          onNavigateFolder={(target) => navigateToExplorer(target)}
        />
      ) : currentView === 'iphone-sync' ? (
        <IPhoneSyncPage
          onBack={() => navigateToExplorer()}
          onSyncComplete={handleiPhoneSyncComplete}
        />
      ) : (
        <main className="main-content">
          {/* Storage Stats Bar (Overview) */}
          <StatsBar stats={stats} />

          {/* File Explorer Breadcrumbs */}
          <ExplorerBreadcrumbs
            currentPath={currentPath}
            onNavigate={handleNavigate}
            itemsCount={media?.items.length}
          />

          {/* Explorer Toolbar: Search, Sort, New Folder & Targeted Upload */}
          <ExplorerToolbar
            currentPath={currentPath}
            filters={filters}
            onChangeFilters={handleFilterChange}
            onRefresh={() => {
              loadStats();
              loadFolders();
              loadMedia();
            }}
            isLoading={isLoading}
            onOpenUpload={() => navigateToUpload()}
            onCreateFolder={handleCreateFolder}
            onOpeniPhoneSync={() => navigateToIPhoneSync()}
            deviceStatus={deviceStatus}
          />

          {/* Hierarchical Explorer Grid (Folders & Files) */}
          <MediaGrid
            currentPath={currentPath}
            folders={currentLevelFolders}
            items={media?.items || []}
            isLoading={isLoading}
            onOpenFolder={handleNavigate}
            onDeleteFolder={(folder, e) => {
              e.stopPropagation();
              setDeleteTargetFolder(folder);
            }}
            onSelectMedia={(item) => setSelectedMedia(item)}
            onToggleFavorite={handleToggleFavorite}
            onDeleteMedia={(item, e) => {
              e.stopPropagation();
              setDeleteTargetMedia(item);
            }}
            onOpenUpload={() => navigateToUpload()}
            hasFilters={hasActiveSearch}
            onClearFilters={handleClearFilters}
          />
        </main>
      )}

      {/* Legacy/Direct S3 Upload Modal Fallback if triggered */}
      {isUploadOpen && (
        <UploadModal
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          onUploadSuccess={handleUploadSuccess}
          initialFolder={currentPath}
          availableFolders={folders}
        />
      )}

      {/* Native USB iPhone Direct Sync Modal */}
      {isIPhoneSyncOpen && (
        <IPhoneSyncModal
          isOpen={isIPhoneSyncOpen}
          onClose={() => setIsIPhoneSyncOpen(false)}
          onSyncComplete={handleiPhoneSyncComplete}
        />
      )}

      {/* Media Viewer Lightbox */}
      {selectedMedia && (
        <MediaViewer
          item={selectedMedia}
          onClose={() => setSelectedMedia(null)}
          onItemUpdated={handleItemUpdated}
          onDelete={(item) => setDeleteTargetMedia(item)}
        />
      )}

      {/* Delete File Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(deleteTargetMedia)}
        item={deleteTargetMedia}
        isDeleting={isDeleting}
        onClose={() => setDeleteTargetMedia(null)}
        onConfirm={handleDeleteMediaConfirm}
      />

      {/* Delete Folder Confirmation Modal */}
      <DeleteFolderModal
        isOpen={Boolean(deleteTargetFolder)}
        folder={deleteTargetFolder}
        isDeleting={isDeleting}
        onClose={() => setDeleteTargetFolder(null)}
        onConfirm={handleDeleteFolderConfirm}
      />

      {/* Toast notifications */}
      {toastMessage && (
        <div className="toast-container">
          <div className="toast">
            <span>{toastMessage}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
