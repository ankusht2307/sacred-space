import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Film,
  Folder,
  Image as ImageIcon,
  Loader2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unlock,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  cancelDeviceSync,
  fetchDeviceCatalog,
  fetchDeviceStatus,
  fetchDeviceSyncProgress,
  formatBytes,
  formatDuration,
  pauseDeviceSync,
  resumeDeviceSync,
  startDeviceSync,
} from '../services/api';
import type {
  DeviceCatalogResponse,
  DeviceStatusResponse,
  DeviceSyncProgress,
  DeviceSyncRequest,
} from '../types';

interface IPhoneSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSyncComplete: (targetFolder?: string) => void;
}

export const IPhoneSyncModal: React.FC<IPhoneSyncModalProps> = ({
  isOpen,
  onClose,
  onSyncComplete,
}) => {
  // Device & Catalog state
  const [status, setStatus] = useState<DeviceStatusResponse | null>(null);
  const [catalog, setCatalog] = useState<DeviceCatalogResponse | null>(null);
  const [isScanningStatus, setIsScanningStatus] = useState(false);
  const [isScanningCatalog, setIsScanningCatalog] = useState(false);

  // Sync settings
  const [baseFolder, setBaseFolder] = useState('iPhone');
  const [autoYearMonth, setAutoYearMonth] = useState(true);
  const [onlyNew, setOnlyNew] = useState(true);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'photos' | 'videos'>('all');

  // Sync progress state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<DeviceSyncProgress | null>(null);
  const [syncFinished, setSyncFinished] = useState(false);
  const [syncCancelled, setSyncCancelled] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [isPausingOrResuming, setIsPausingOrResuming] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  // Poll device status
  const checkStatus = useCallback(async (autoLoadCatalog = true) => {
    setIsScanningStatus(true);
    try {
      const devStatus = await fetchDeviceStatus();
      if (!isMountedRef.current) return;
      setStatus(devStatus);

      // If connected and unlocked, automatically fetch catalog if not already loaded
      if (devStatus.connected && !devStatus.locked && autoLoadCatalog) {
        loadCatalog();
      }
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setStatus({
        connected: false,
        locked: false,
        error: err.message || 'Failed to detect device',
      });
    } finally {
      if (isMountedRef.current) {
        setIsScanningStatus(false);
      }
    }
  }, []);

  // Load device catalog & cross reference
  const loadCatalog = useCallback(async () => {
    setIsScanningCatalog(true);
    try {
      const cat = await fetchDeviceCatalog();
      if (!isMountedRef.current) return;
      setCatalog(cat);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setSyncError(err.message || 'Failed to scan iPhone photos');
    } finally {
      if (isMountedRef.current) {
        setIsScanningCatalog(false);
      }
    }
  }, []);

  // Check sync status on mount in case one was already in progress
  useEffect(() => {
    if (!isOpen) return;

    fetchDeviceSyncProgress().then((p) => {
      if (p.is_syncing) {
        setIsSyncing(true);
        setSyncProgress(p);
      } else {
        checkStatus();
      }
    });
  }, [isOpen, checkStatus]);

  // Auto-poll status when device is locked so it automatically detects when user unlocks phone
  useEffect(() => {
    if (!isOpen || isSyncing) return;

    if (status?.connected && status?.locked) {
      const lockPoll = setInterval(() => {
        fetchDeviceStatus().then((newStatus) => {
          if (!newStatus.locked) {
            setStatus(newStatus);
            loadCatalog();
          }
        });
      }, 2500);

      return () => clearInterval(lockPoll);
    }
  }, [isOpen, status?.connected, status?.locked, isSyncing, loadCatalog]);

  // Poll sync progress during active sync
  useEffect(() => {
    if (!isSyncing) return;

    pollTimerRef.current = setInterval(async () => {
      try {
        const prog = await fetchDeviceSyncProgress();
        if (!isMountedRef.current) return;

        setSyncProgress(prog);

        if (!prog.is_syncing) {
          setIsSyncing(false);
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
          }
          if (prog.error) {
            setSyncError(prog.error);
          } else if (prog.is_cancelled) {
            setSyncCancelled(true);
          } else {
            setSyncFinished(true);
          }
        }
      } catch (e) {
        console.error('Error polling sync progress:', e);
      }
    }, 1200);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, [isSyncing]);

  // Handle start sync
  const handleStartSync = async () => {
    setSyncError(null);
    setSyncFinished(false);
    setSyncCancelled(false);

    const req: DeviceSyncRequest = {
      base_folder: baseFolder.trim() || 'iPhone',
      auto_year_month: autoYearMonth,
      only_new: onlyNew,
      media_filter: mediaFilter,
    };

    try {
      setIsSyncing(true);
      const res = await startDeviceSync(req);
      if (res.status === 'up_to_date') {
        setIsSyncing(false);
        setSyncFinished(true);
      }
    } catch (err: any) {
      setIsSyncing(false);
      setSyncError(err.message || 'Failed to start sync');
    }
  };

  // Pause / Resume / Cancel handlers
  const handlePauseSync = async () => {
    setIsPausingOrResuming(true);
    setSyncError(null);
    try {
      await pauseDeviceSync();
      setSyncProgress((prev) => (prev ? { ...prev, is_paused: true, status: 'Sync paused by user.' } : null));
    } catch (err: any) {
      setSyncError(err.message || 'Failed to pause sync');
    } finally {
      setIsPausingOrResuming(false);
    }
  };

  const handleResumeSync = async () => {
    setIsPausingOrResuming(true);
    setSyncError(null);
    try {
      await resumeDeviceSync();
      setSyncProgress((prev) => (prev ? { ...prev, is_paused: false, status: 'Resuming sync...' } : null));
    } catch (err: any) {
      setSyncError(err.message || 'Failed to resume sync');
    } finally {
      setIsPausingOrResuming(false);
    }
  };

  const handleCancelSync = async () => {
    setShowCancelConfirm(false);
    setIsCancelling(true);
    setSyncError(null);
    try {
      await cancelDeviceSync();
      setIsSyncing(false);
      setSyncCancelled(true);
      const prog = await fetchDeviceSyncProgress().catch(() => null);
      if (prog) {
        setSyncProgress(prog);
      }
    } catch (err: any) {
      setSyncError(err.message || 'Failed to cancel sync');
    } finally {
      setIsCancelling(false);
    }
  };

  // Safe Close logic (prevents accidental closing during active sync or clicking backdrop)
  const handleAttemptClose = () => {
    if (isSyncing) {
      setShowCloseConfirm(true);
    } else {
      if (syncFinished || syncCancelled) {
        onSyncComplete(baseFolder || 'iPhone');
      }
      onClose();
    }
  };

  const handleConfirmClose = async () => {
    setShowCloseConfirm(false);
    try {
      await cancelDeviceSync();
    } catch (e) {
      console.error(e);
    }
    setIsSyncing(false);
    onClose();
  };

  if (!isOpen) return null;

  // Filtered catalog count calculation
  const filteredFiles = (catalog?.files || []).filter((f) => {
    if (mediaFilter === 'photos' && f.isMovie) return false;
    if (mediaFilter === 'videos' && !f.isMovie) return false;
    if (onlyNew && f.already_in_vault) return false;
    return true;
  });

  const targetCount = filteredFiles.length;
  const targetBytes = filteredFiles.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);

  const percentComplete =
    syncProgress && syncProgress.total_bytes > 0
      ? Math.min(100, Math.round((syncProgress.bytes_synced / syncProgress.total_bytes) * 100))
      : syncProgress && syncProgress.total_files > 0
      ? Math.min(100, Math.round((syncProgress.current_index / syncProgress.total_files) * 100))
      : 0;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        // Prevent closing modal on accidental backdrop click
        if (e.target === e.currentTarget) {
          e.stopPropagation();
        }
      }}
    >
      <div className="iphone-sync-modal glass-panel">
        {/* Header */}
        <div className="upload-modal-header">
          <div className="flex items-center gap-3">
            <div className="iphone-modal-icon-badge">
              <Smartphone size={20} className="text-cyan-400" />
            </div>
            <div>
              <h3 className="modal-title">iPhone Direct Vault Sync</h3>
              <p className="modal-desc">
                Hardware USB tethered transfer directly into AWS S3
              </p>
            </div>
          </div>
          <button
            onClick={handleAttemptClose}
            className="modal-close-btn"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="iphone-modal-body">
          {/* Active Sync In Progress Screen */}
          {isSyncing && (
            <div className={`sync-in-progress-card glass-panel ${syncProgress?.is_paused ? 'sync-card-paused' : ''}`}>
              <div className="sync-progress-header">
                <div className="sync-pulse-indicator">
                  {syncProgress?.is_paused ? (
                    <Pause size={28} className="text-amber-400" />
                  ) : (
                    <UploadCloud size={28} className="text-cyan-400 spin-slow" />
                  )}
                </div>
                <div>
                  <div className="sync-title-with-badge">
                    <h4 className="sync-title">
                      Syncing {syncProgress?.device_name || 'iPhone'} to AWS S3 Vault
                    </h4>
                    {syncProgress?.is_paused && (
                      <span className="sync-paused-badge">Paused</span>
                    )}
                  </div>
                  <p className="sync-sub">
                    {syncProgress?.is_paused
                      ? 'Transfer paused. Press Resume to continue streaming photos.'
                      : 'Streaming photos directly over USB without cluttering local disk'}
                  </p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="sync-progress-bar-wrap">
                <div className="sync-progress-bar-bg">
                  <div
                    className={`sync-progress-bar-fill ${syncProgress?.is_paused ? 'fill-paused' : ''}`}
                    style={{ width: `${percentComplete}%` }}
                  />
                </div>
                <div className="sync-progress-stats-row">
                  <span className="sync-stat-pct">{percentComplete}% Completed</span>
                  <span className="sync-stat-counts">
                    {syncProgress?.current_index || 0} / {syncProgress?.total_files || targetCount} files
                  </span>
                </div>
              </div>

              {/* Active Sync Action Controls */}
              <div className="sync-active-controls">
                {syncProgress?.is_paused ? (
                  <button
                    type="button"
                    className="btn btn-sync-action btn-sync-resume pulse-glow"
                    onClick={handleResumeSync}
                    disabled={isPausingOrResuming}
                  >
                    <Play size={15} />
                    <span>Resume Transfer</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sync-action btn-sync-pause"
                    onClick={handlePauseSync}
                    disabled={isPausingOrResuming}
                  >
                    <Pause size={15} />
                    <span>Pause Transfer</span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-sync-action btn-sync-cancel"
                  onClick={() => setShowCancelConfirm(true)}
                  disabled={isCancelling}
                >
                  <X size={15} />
                  <span>Cancel Sync</span>
                </button>
              </div>

              {/* Real-time Status details */}
              <div className="sync-status-box">
                <div className="sync-status-row">
                  <span className="sync-label">Status:</span>
                  <span className={`sync-val ${syncProgress?.is_paused ? 'text-amber-300' : 'text-cyan-300'}`}>
                    {syncProgress?.status || (syncProgress?.is_paused ? 'Paused' : 'Connecting to device stream...')}
                  </span>
                </div>
                {syncProgress?.current_file && (
                  <div className="sync-status-row">
                    <span className="sync-label">Current File:</span>
                    <span className="sync-val font-mono">{syncProgress.current_file}</span>
                  </div>
                )}
                {syncProgress?.current_folder && (
                  <div className="sync-status-row">
                    <span className="sync-label">Vault Folder:</span>
                    <span className="sync-val font-mono">📁 {syncProgress.current_folder}</span>
                  </div>
                )}
                {syncProgress && syncProgress.total_bytes > 0 && (
                  <div className="sync-status-row">
                    <span className="sync-label">Data Transferred:</span>
                    <span className="sync-val">
                      {formatBytes(syncProgress.bytes_synced)} / {formatBytes(syncProgress.total_bytes)}
                    </span>
                  </div>
                )}
              </div>

              <div className="sync-warning-pill">
                <span>⚠️ Please keep your iPhone connected until sync finishes.</span>
              </div>
            </div>
          )}

          {/* Sync Completed Screen */}
          {!isSyncing && syncFinished && (
            <div className="sync-complete-card glass-panel">
              <div className="sync-success-icon-wrap">
                <CheckCircle2 size={48} className="text-emerald-400" />
              </div>
              <h4 className="sync-complete-title">iPhone Vault Sync Complete!</h4>
              <p className="sync-complete-desc">
                All designated photos and videos have been safely uploaded to AWS S3 under{' '}
                <code className="folder-code">/{baseFolder}/...</code>.
              </p>
              <div className="sync-complete-actions">
                <button
                  type="button"
                  onClick={() => {
                    onSyncComplete(baseFolder || 'iPhone');
                    onClose();
                  }}
                  className="btn btn-primary pulse-glow"
                >
                  <Folder size={16} />
                  <span>Open "{baseFolder}" in Vault</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSyncFinished(false);
                    checkStatus();
                  }}
                  className="btn btn-secondary"
                >
                  <RefreshCw size={15} />
                  <span>Check for New Media</span>
                </button>
              </div>
            </div>
          )}

          {/* Sync Cancelled Screen */}
          {!isSyncing && !syncFinished && (syncCancelled || syncProgress?.is_cancelled) && (
            <div className="sync-complete-card sync-cancelled-card glass-panel">
              <div className="sync-cancelled-icon-wrap">
                <AlertTriangle size={48} className="text-amber-400" />
              </div>
              <h4 className="sync-complete-title">iPhone Vault Sync Cancelled</h4>
              <p className="sync-complete-desc">
                The sync session was stopped by user request. {syncProgress?.current_index || 0} photos
                have been safely transferred to your AWS S3 Vault under{' '}
                <code className="folder-code">/{baseFolder || 'iPhone'}/...</code>.
                Unsynced media remains untouched on your iPhone.
              </p>
              <div className="sync-complete-actions">
                <button
                  type="button"
                  onClick={() => {
                    onSyncComplete(baseFolder || 'iPhone');
                    onClose();
                  }}
                  className="btn btn-primary pulse-glow"
                >
                  <Folder size={16} />
                  <span>Open "{baseFolder || 'iPhone'}" in Vault</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSyncCancelled(false);
                    setSyncProgress(null);
                    checkStatus();
                  }}
                  className="btn btn-secondary"
                >
                  <RefreshCw size={15} />
                  <span>Return to Catalog / Start New Sync</span>
                </button>
              </div>
            </div>
          )}

          {/* Pre-sync Device Discovery & Catalog Inspection Screen */}
          {!isSyncing && !syncFinished && !syncCancelled && !syncProgress?.is_cancelled && (
            <>
              {/* Device Status Bar */}
              <div className="device-status-banner glass-panel">
                <div className="device-status-left">
                  <div
                    className={`device-dot ${
                      status?.connected
                        ? status.locked
                          ? 'dot-amber'
                          : 'dot-emerald'
                        : 'dot-red'
                    }`}
                  />
                  <div>
                    <div className="device-name-row">
                      <span className="device-name font-semibold">
                        {status?.connected
                          ? status.name || 'Apple iPhone'
                          : 'No iPhone Detected'}
                      </span>
                      {status?.connected && (
                        <span
                          className={`device-pill ${
                            status.locked ? 'pill-locked' : 'pill-unlocked'
                          }`}
                        >
                          {status.locked ? (
                            <>
                              <Lock size={12} /> Locked
                            </>
                          ) : (
                            <>
                              <Unlock size={12} /> Unlocked & Ready
                            </>
                          )}
                        </span>
                      )}
                    </div>
                    <span className="device-subtext">
                      {status?.connected
                        ? status.locked
                          ? 'Screen is locked. Unlock device with Passcode/Face ID.'
                          : 'Native ImageCapture bridge active.'
                        : 'Connect iPhone via USB cable to this Mac.'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => checkStatus()}
                  className={`btn-toolbar-icon ${isScanningStatus ? 'btn-spin' : ''}`}
                  title="Rescan USB devices"
                  disabled={isScanningStatus || isScanningCatalog}
                >
                  <RefreshCw size={15} />
                </button>
              </div>

              {/* Lock Warning Notice */}
              {status?.connected && status.locked && (
                <div className="iphone-lock-alert glass-panel">
                  <AlertTriangle size={24} className="text-amber-400 shrink-0" />
                  <div>
                    <h5 className="alert-title">iPhone Screen is Locked</h5>
                    <p className="alert-desc">
                      Apple security requires your iPhone to be unlocked to allow photo transfer over
                      USB. Unlock your iPhone with your <strong>Passcode</strong> or{' '}
                      <strong>Face ID</strong>. This window will automatically detect it once
                      unlocked!
                    </p>
                  </div>
                </div>
              )}

              {/* Not Connected Screen */}
              {!status?.connected && (
                <div className="device-not-connected-card">
                  <div className="empty-plug-icon">
                    <Smartphone size={40} className="text-slate-400" />
                  </div>
                  <h4>No iPhone Found on USB</h4>
                  <p>
                    Please plug your iPhone into your Mac using a USB-C or Lightning cable.
                    If prompted on your phone, tap <strong>"Trust This Computer"</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => checkStatus()}
                    className="btn btn-secondary mt-3"
                    disabled={isScanningStatus}
                  >
                    <RefreshCw size={15} className={isScanningStatus ? 'spin-anim' : ''} />
                    <span>{isScanningStatus ? 'Scanning USB...' : 'Scan for iPhone'}</span>
                  </button>
                </div>
              )}

              {/* Unlocked & Catalog View */}
              {status?.connected && !status.locked && (
                <>
                  {isScanningCatalog ? (
                    <div className="catalog-loading-card">
                      <Loader2 size={32} className="spin-anim text-cyan-400" />
                      <p>Reading iPhone media catalog and comparing against S3 Vault...</p>
                    </div>
                  ) : catalog ? (
                    <>
                      {/* Catalog Quick Stats Row */}
                      <div className="catalog-stats-grid">
                        <div className="catalog-stat-card glass-panel">
                          <span className="stat-card-label">Total on iPhone</span>
                          <span className="stat-card-val text-slate-200">
                            {catalog.total_count}
                          </span>
                          <span className="stat-card-sub">Photos & Videos</span>
                        </div>

                        <div className="catalog-stat-card glass-panel">
                          <span className="stat-card-label">Already in Vault</span>
                          <span className="stat-card-val text-emerald-400">
                            {catalog.already_synced_count}
                          </span>
                          <span className="stat-card-sub">Skipped (No Duplicates)</span>
                        </div>

                        <div className="catalog-stat-card glass-panel stat-card-highlight">
                          <span className="stat-card-label">New to Sync</span>
                          <span className="stat-card-val text-cyan-400">
                            {catalog.new_items_count}
                          </span>
                          <span className="stat-card-sub">Ready for S3 Vault</span>
                        </div>
                      </div>

                      {/* Sync Configuration Options */}
                      <div className="sync-options-card glass-panel">
                        <h5 className="options-title">Backup Options</h5>

                        {/* Media Filter Select */}
                        <div className="options-row">
                          <label className="option-label">Media Type:</label>
                          <div className="filter-pill-group">
                            <button
                              type="button"
                              className={`pill-btn ${mediaFilter === 'all' ? 'active' : ''}`}
                              onClick={() => setMediaFilter('all')}
                            >
                              All Media
                            </button>
                            <button
                              type="button"
                              className={`pill-btn ${mediaFilter === 'photos' ? 'active' : ''}`}
                              onClick={() => setMediaFilter('photos')}
                            >
                              Photos Only
                            </button>
                            <button
                              type="button"
                              className={`pill-btn ${mediaFilter === 'videos' ? 'active' : ''}`}
                              onClick={() => setMediaFilter('videos')}
                            >
                              Videos Only
                            </button>
                          </div>
                        </div>

                        {/* Organization & Subfolders */}
                        <div className="options-row">
                          <label className="option-label">Destination:</label>
                          <div className="flex items-center gap-2 flex-1">
                            <span className="text-slate-400 text-sm">/</span>
                            <input
                              type="text"
                              value={baseFolder}
                              onChange={(e) => setBaseFolder(e.target.value.replace(/^\/+|\/+$/g, ''))}
                              placeholder="iPhone"
                              className="folder-name-input"
                            />
                            <span className="text-slate-400 text-sm">
                              {autoYearMonth ? '/YYYY/MM/photo.heic' : '/photo.heic'}
                            </span>
                          </div>
                        </div>

                        {/* Checkboxes */}
                        <div className="options-checkbox-group">
                          <label className="checkbox-label">
                            <input
                              type="checkbox"
                              checked={autoYearMonth}
                              onChange={(e) => setAutoYearMonth(e.target.checked)}
                            />
                            <span>
                              Categorize automatically by Year & Month (e.g.{' '}
                              <code>/{baseFolder || 'iPhone'}/2026/09/...</code>)
                            </span>
                          </label>

                          <label className="checkbox-label">
                            <input
                              type="checkbox"
                              checked={onlyNew}
                              onChange={(e) => setOnlyNew(e.target.checked)}
                            />
                            <span>
                              Skip already backed-up photos (Incremental sync)
                            </span>
                          </label>
                        </div>
                      </div>

                      {/* Preview List of Files */}
                      <div className="catalog-preview-container glass-panel">
                        <div className="catalog-preview-header">
                          <span className="preview-title">
                            Media to Backup ({targetCount} {targetCount === 1 ? 'item' : 'items'} •{' '}
                            {formatBytes(targetBytes)})
                          </span>
                        </div>

                        <div className="catalog-preview-list custom-scrollbar">
                          {filteredFiles.length === 0 ? (
                            <div className="empty-preview-state">
                              <ShieldCheck size={32} className="text-emerald-400 mb-1" />
                              <p className="text-emerald-300 font-medium">Vault is Up to Date!</p>
                              <span className="text-slate-400 text-xs">
                                All {catalog.total_count} items from your iPhone are already safely
                                stored in your S3 Vault.
                              </span>
                            </div>
                          ) : (
                            filteredFiles.slice(0, 100).map((file) => (
                              <div key={file.name} className="preview-file-row">
                                <div className="preview-file-icon">
                                  {file.isMovie ? (
                                    <Film size={14} className="text-amber-400" />
                                  ) : (
                                    <ImageIcon size={14} className="text-cyan-400" />
                                  )}
                                </div>
                                <div className="preview-file-info">
                                  <span className="preview-filename">{file.name}</span>
                                  <div className="preview-file-meta">
                                    <span>{file.year}/{file.month}</span>
                                    <span>•</span>
                                    <span>{formatBytes(file.sizeBytes)}</span>
                                    {file.durationSeconds ? (
                                      <>
                                        <span>•</span>
                                        <span>{formatDuration(file.durationSeconds)}</span>
                                      </>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="preview-file-status">
                                  {file.already_in_vault ? (
                                    <span className="tag-synced">Synced</span>
                                  ) : (
                                    <span className="tag-new">New</span>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                          {filteredFiles.length > 100 && (
                            <div className="preview-more-files">
                              + {filteredFiles.length - 100} more items...
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="p-4 text-center">
                      <button
                        type="button"
                        onClick={() => loadCatalog()}
                        className="btn btn-primary"
                      >
                        Scan iPhone Photos
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Sync Error Banner */}
              {syncError && (
                <div className="sync-error-banner glass-panel">
                  <AlertCircle size={18} className="text-rose-400 shrink-0" />
                  <span className="text-rose-300 text-sm">{syncError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="upload-modal-footer">
          {isSyncing ? (
            <div className="modal-footer-sync-actions">
              {syncProgress?.is_paused ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sync-resume pulse-glow"
                  onClick={handleResumeSync}
                  disabled={isPausingOrResuming}
                >
                  <Play size={15} />
                  <span>Resume Sync</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sync-pause"
                  onClick={handlePauseSync}
                  disabled={isPausingOrResuming}
                >
                  <Pause size={15} />
                  <span>Pause Sync</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCancelConfirm(true)}
                className="btn btn-danger-soft"
                disabled={isCancelling}
              >
                <X size={15} />
                <span>Cancel Sync</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleAttemptClose}
              className="btn btn-secondary"
              disabled={isScanningCatalog}
            >
              Close
            </button>
          )}

          {!isSyncing && !syncFinished && !syncCancelled && !syncProgress?.is_cancelled && status?.connected && !status.locked && catalog && (
            <button
              type="button"
              onClick={handleStartSync}
              className="btn btn-primary pulse-glow"
              disabled={targetCount === 0 || isScanningCatalog}
            >
              <UploadCloud size={16} />
              <span>
                {targetCount === 0
                  ? 'All Photos Up to Date'
                  : `Sync ${targetCount} ${targetCount === 1 ? 'Photo' : 'Photos'} to Vault`}
              </span>
            </button>
          )}
        </div>

        {/* Cancel Sync Confirmation Dialog */}
        {showCancelConfirm && (
          <div className="close-confirm-overlay glass-panel">
            <div className="close-confirm-content">
              <AlertTriangle size={36} className="text-amber-400" />
              <h4 className="confirm-title">Cancel iPhone Sync?</h4>
              <p className="confirm-desc">
                Are you sure you want to stop the ongoing sync? Photos already transferred ({syncProgress?.current_index || 0} files)
                will remain safely saved in your S3 Vault. Unsynced photos will stay on your iPhone.
              </p>
              <div className="confirm-buttons-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCancelConfirm(false)}
                >
                  Continue Syncing
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleCancelSync}
                  disabled={isCancelling}
                >
                  {isCancelling ? 'Cancelling...' : 'Yes, Cancel Sync'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Interrupt Confirmation Dialog */}
        {showCloseConfirm && (
          <div className="close-confirm-overlay glass-panel">
            <div className="close-confirm-content">
              <AlertTriangle size={36} className="text-amber-400" />
              <h4 className="confirm-title">Sync in Progress!</h4>
              <p className="confirm-desc">
                Photos are actively transferring to AWS S3. If you close this modal, the sync will
                stop. Unsynced photos will remain safely on your iPhone for next time.
              </p>
              <div className="confirm-buttons-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCloseConfirm(false)}
                >
                  Keep Syncing
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleConfirmClose}
                >
                  Stop Sync & Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
