import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Film,
  Folder,
  FolderCheck,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Unlock,
  UploadCloud,
  X,
  Zap,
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

export interface IPhoneSyncPageProps {
  onBack: () => void;
  onSyncComplete: (targetFolder?: string) => void;
}

export const IPhoneSyncPage: React.FC<IPhoneSyncPageProps> = ({
  onBack,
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
  const [searchFilter, setSearchFilter] = useState('');

  // Sync progress state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<DeviceSyncProgress | null>(null);
  const [syncFinished, setSyncFinished] = useState(false);
  const [syncCancelled, setSyncCancelled] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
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

  // Prevent accidental tab closure while active sync is streaming
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isSyncing) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isSyncing]);

  // Load device catalog & cross reference with S3 vault
  const loadCatalog = useCallback(async () => {
    setIsScanningCatalog(true);
    setSyncError(null);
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

  // Poll device status
  const checkStatus = useCallback(async (autoLoadCatalog = true) => {
    setIsScanningStatus(true);
    try {
      const devStatus = await fetchDeviceStatus();
      if (!isMountedRef.current) return;
      setStatus(devStatus);

      // If connected and unlocked, auto-fetch catalog if needed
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
  }, [loadCatalog]);

  // Check sync status on mount in case one was already in progress
  useEffect(() => {
    fetchDeviceSyncProgress().then((p) => {
      if (p.is_syncing) {
        setIsSyncing(true);
        setSyncProgress(p);
      } else {
        checkStatus();
      }
    });
  }, [checkStatus]);

  // Auto-poll status when device is locked so it automatically detects when user unlocks phone
  useEffect(() => {
    if (isSyncing) return;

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
  }, [status?.connected, status?.locked, isSyncing, loadCatalog]);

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

  // Safe Exit logic
  const handleAttemptBack = () => {
    if (isSyncing) {
      setShowExitConfirm(true);
    } else {
      if (syncFinished || syncCancelled) {
        onSyncComplete(baseFolder || 'iPhone');
      }
      onBack();
    }
  };

  const handleConfirmCancelAndExit = async () => {
    setShowExitConfirm(false);
    try {
      await cancelDeviceSync();
    } catch (e) {
      console.error(e);
    }
    setIsSyncing(false);
    onBack();
  };

  // Filtered catalog count calculation
  const filteredFiles = useMemo(() => {
    return (catalog?.files || []).filter((f) => {
      if (mediaFilter === 'photos' && f.isMovie) return false;
      if (mediaFilter === 'videos' && !f.isMovie) return false;
      if (onlyNew && f.already_in_vault) return false;
      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase();
        return f.name.toLowerCase().includes(q) || `${f.year}/${f.month}`.includes(q);
      }
      return true;
    });
  }, [catalog?.files, mediaFilter, onlyNew, searchFilter]);

  const targetCount = filteredFiles.length;
  const targetBytes = filteredFiles.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);

  const percentComplete =
    syncProgress && syncProgress.total_bytes > 0
      ? Math.min(100, Math.round((syncProgress.bytes_synced / syncProgress.total_bytes) * 100))
      : syncProgress && syncProgress.total_files > 0
      ? Math.min(100, Math.round((syncProgress.current_index / syncProgress.total_files) * 100))
      : 0;

  return (
    <div className="iphone-page-container">
      {/* Top Navigation & Device Live Status Bar */}
      <div className="iphone-page-topbar glass-panel">
        <div className="iphone-topbar-left">
          <button
            type="button"
            className="btn-back-vault"
            onClick={handleAttemptBack}
            title="Return to Vault Explorer"
          >
            <ArrowLeft size={18} />
            <span>Back to Vault</span>
          </button>

          <div className="iphone-topbar-breadcrumbs">
            <span className="breadcrumb-vault">Vault</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">iPhone Direct S3 Sync Studio</span>
          </div>

          {/* Live Device Status Pill */}
          <div className="iphone-device-status-pill">
            {status?.connected ? (
              status.locked ? (
                <span className="device-pill-badge pill-locked">
                  <Lock size={13} />
                  <span>{status.name || 'iPhone'} • Locked (Unlock Screen)</span>
                </span>
              ) : (
                <span className="device-pill-badge pill-unlocked">
                  <Unlock size={13} />
                  <span>{status.name || 'iPhone'} • Ready</span>
                </span>
              )
            ) : (
              <span className="device-pill-badge pill-disconnected">
                <Smartphone size={13} />
                <span>No iPhone Detected</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => checkStatus()}
              className={`btn-toolbar-icon ${isScanningStatus ? 'btn-spin' : ''}`}
              title="Rescan USB devices"
              disabled={isScanningStatus || isScanningCatalog}
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        <div className="iphone-topbar-right">
          {isSyncing ? (
            <div className="iphone-topbar-sync-actions">
              <div className={`iphone-sync-running-pill glass-pill ${syncProgress?.is_paused ? 'pill-paused' : ''}`}>
                {syncProgress?.is_paused ? (
                  <Pause size={14} className="text-amber-400" />
                ) : (
                  <Loader2 size={14} className="spin-anim text-cyan-400" />
                )}
                <span>
                  {syncProgress?.is_paused ? 'Paused' : 'Syncing'} {syncProgress?.current_index || 0} /{' '}
                  {syncProgress?.total_files || targetCount}
                </span>
              </div>

              {syncProgress?.is_paused ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-sync-resume pulse-glow"
                  onClick={handleResumeSync}
                  disabled={isPausingOrResuming}
                  title="Resume photo transfer"
                >
                  <Play size={14} />
                  <span>Resume</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-sync-pause"
                  onClick={handlePauseSync}
                  disabled={isPausingOrResuming}
                  title="Pause photo transfer"
                >
                  <Pause size={14} />
                  <span>Pause</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-danger-soft btn-sm btn-sync-cancel"
                onClick={() => setShowCancelConfirm(true)}
                disabled={isCancelling}
                title="Cancel sync session"
              >
                <X size={14} />
                <span>Cancel</span>
              </button>
            </div>
          ) : syncFinished ? (
            <button
              type="button"
              className="btn btn-primary pulse-glow"
              onClick={() => {
                onSyncComplete(baseFolder || 'iPhone');
                onBack();
              }}
            >
              <FolderCheck size={16} />
              <span>Open "{baseFolder}" in Vault</span>
            </button>
          ) : syncCancelled || syncProgress?.is_cancelled ? (
            <div className="iphone-topbar-sync-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSyncCancelled(false);
                  setSyncProgress(null);
                  checkStatus();
                }}
              >
                <RefreshCw size={14} />
                <span>Restart Sync</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm pulse-glow"
                onClick={() => {
                  onSyncComplete(baseFolder || 'iPhone');
                  onBack();
                }}
              >
                <FolderCheck size={14} />
                <span>Open in Vault</span>
              </button>
            </div>
          ) : (
            status?.connected &&
            !status.locked &&
            catalog && (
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
                    : `Sync ${targetCount} ${targetCount === 1 ? 'Item' : 'Items'} to Vault`}
                </span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Main Studio Grid: Sidebar + Expansive Media Catalog */}
      <div className="iphone-studio-grid">
        {/* Left Sidebar: Device Info, Organization Options, and Transfer Architecture */}
        <aside className="iphone-sidebar-panel">
          {/* Device Info Card */}
          <div className="studio-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <Smartphone size={17} className="text-cyan-400" />
                <h4 className="studio-card-title">iPhone Hardware Bridge</h4>
              </div>
            </div>

            <div className="iphone-device-info-list">
              <div className="device-info-item">
                <span className="info-label">Device Name:</span>
                <span className="info-val font-semibold">
                  {status?.connected ? status.name || 'Apple iPhone' : 'Not Connected'}
                </span>
              </div>
              <div className="device-info-item">
                <span className="info-label">Connection:</span>
                <span className="info-val text-cyan-300">
                  {status?.connected ? 'USB Direct Hardware Bus' : 'Unplugged'}
                </span>
              </div>
              <div className="device-info-item">
                <span className="info-label">Screen Lock:</span>
                <span className={`info-val ${status?.locked ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {status?.connected
                    ? status.locked
                      ? 'Locked (Requires Passcode/FaceID)'
                      : 'Unlocked & Authorized'
                    : 'N/A'}
                </span>
              </div>
              <div className="device-info-item">
                <span className="info-label">Bridge Driver:</span>
                <span className="info-val text-slate-400">Native Apple ImageCapture</span>
              </div>
            </div>
          </div>

          {/* Backup Organization Card */}
          <div className="studio-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <Folder size={17} className="text-accent" />
                <h4 className="studio-card-title">Backup Organization</h4>
              </div>
            </div>

            <div className="studio-meta-fields">
              <div className="meta-field">
                <label className="sidebar-field-label">Target Base Folder</label>
                <div className="folder-prefix-input-wrap">
                  <span className="folder-slash">/</span>
                  <input
                    type="text"
                    value={baseFolder}
                    onChange={(e) => setBaseFolder(e.target.value.replace(/^\/+|\/+$/g, ''))}
                    placeholder="iPhone"
                    disabled={isSyncing}
                    className="meta-input"
                  />
                </div>
                <span className="folder-structure-hint">
                  Destination preview: <code>/{baseFolder || 'iPhone'}{autoYearMonth ? '/YYYY/MM/photo.heic' : '/photo.heic'}</code>
                </span>
              </div>

              <div className="options-checkbox-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={autoYearMonth}
                    onChange={(e) => setAutoYearMonth(e.target.checked)}
                    disabled={isSyncing}
                  />
                  <span>
                    Auto-categorize by Year &amp; Month (<code>/{baseFolder || 'iPhone'}/2026/09/...</code>)
                  </span>
                </label>

                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={onlyNew}
                    onChange={(e) => setOnlyNew(e.target.checked)}
                    disabled={isSyncing}
                  />
                  <span>
                    Skip already backed-up photos (Fast incremental sync)
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Media Filter Card */}
          <div className="studio-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <HardDrive size={17} className="text-cyan-400" />
                <h4 className="studio-card-title">Media Selection</h4>
              </div>
            </div>

            <div className="filter-pill-group">
              <button
                type="button"
                className={`pill-btn ${mediaFilter === 'all' ? 'active' : ''}`}
                onClick={() => setMediaFilter('all')}
                disabled={isSyncing}
              >
                All Media
              </button>
              <button
                type="button"
                className={`pill-btn ${mediaFilter === 'photos' ? 'active' : ''}`}
                onClick={() => setMediaFilter('photos')}
                disabled={isSyncing}
              >
                Photos Only
              </button>
              <button
                type="button"
                className={`pill-btn ${mediaFilter === 'videos' ? 'active' : ''}`}
                onClick={() => setMediaFilter('videos')}
                disabled={isSyncing}
              >
                Videos Only
              </button>
            </div>
          </div>

          {/* Transfer Engine Card */}
          <div className="studio-card engine-specs-card glass-panel">
            <div className="studio-card-header">
              <div className="studio-card-title-group">
                <Zap size={16} className="text-amber-400" />
                <h4 className="studio-card-title">Transfer Architecture</h4>
              </div>
            </div>
            <ul className="engine-specs-list">
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>Zero Local Storage Clutter:</strong> Photos stream directly from USB memory into AWS S3 without filling your Mac's hard drive.
                </div>
              </li>
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>SHA-256 Deduplication:</strong> Exact file hashes prevent re-uploading identical photos across sync sessions.
                </div>
              </li>
              <li className="engine-spec-item">
                <span className="spec-bullet" />
                <div>
                  <strong>HEIC &amp; 4K Video Support:</strong> Full fidelity preservation of Live Photos, ProRAW, and high frame rate videos.
                </div>
              </li>
            </ul>
          </div>
        </aside>

        {/* Right Main Studio Area: Device State / Active Sync / Catalog Browser */}
        <main className="iphone-main-panel">
          {/* 1. Active Syncing Screen */}
          {isSyncing && (
            <div className={`sync-in-progress-card glass-panel ${syncProgress?.is_paused ? 'sync-card-paused' : ''}`}>
              <div className="sync-progress-header">
                <div className="sync-pulse-indicator">
                  {syncProgress?.is_paused ? (
                    <Pause size={36} className="text-amber-400" />
                  ) : (
                    <UploadCloud size={36} className="text-cyan-400 spin-slow" />
                  )}
                </div>
                <div>
                  <div className="sync-title-with-badge">
                    <h3 className="sync-title">
                      Streaming {syncProgress?.device_name || 'iPhone'} to AWS S3 Vault
                    </h3>
                    {syncProgress?.is_paused && (
                      <span className="sync-paused-badge">Paused</span>
                    )}
                  </div>
                  <p className="sync-sub">
                    {syncProgress?.is_paused
                      ? 'Transfer paused. Press Resume to continue streaming photos.'
                      : 'Direct hardware pipeline over USB directly into bucket wormhole-vault'}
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
                    <Play size={16} />
                    <span>Resume Transfer</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sync-action btn-sync-pause"
                    onClick={handlePauseSync}
                    disabled={isPausingOrResuming}
                  >
                    <Pause size={16} />
                    <span>Pause Transfer</span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-sync-action btn-sync-cancel"
                  onClick={() => setShowCancelConfirm(true)}
                  disabled={isCancelling}
                >
                  <X size={16} />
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
                <span>⚠️ Please keep your iPhone connected via USB until the backup completes.</span>
              </div>
            </div>
          )}

          {/* 2. Sync Completed Screen */}
          {!isSyncing && syncFinished && (
            <div className="sync-complete-card glass-panel">
              <div className="sync-success-icon-wrap pulse-glow">
                <CheckCircle2 size={56} className="text-emerald-400" />
              </div>
              <h3 className="sync-complete-title">iPhone Vault Sync Complete!</h3>
              <p className="sync-complete-desc">
                All designated photos and videos have been successfully streamed and indexed into AWS S3 under{' '}
                <code className="folder-code">/{baseFolder}/...</code>.
              </p>
              <div className="sync-complete-actions">
                <button
                  type="button"
                  onClick={() => {
                    onSyncComplete(baseFolder || 'iPhone');
                    onBack();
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

          {/* 3. Sync Cancelled Screen */}
          {!isSyncing && !syncFinished && (syncCancelled || syncProgress?.is_cancelled) && (
            <div className="sync-complete-card sync-cancelled-card glass-panel">
              <div className="sync-cancelled-icon-wrap">
                <AlertTriangle size={56} className="text-amber-400" />
              </div>
              <h3 className="sync-complete-title">iPhone Vault Sync Cancelled</h3>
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
                    onBack();
                  }}
                  className="btn btn-primary pulse-glow"
                >
                  <FolderCheck size={16} />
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

          {/* 4. Pre-sync State: Disconnected / Locked / Unlocked Catalog */}
          {!isSyncing && !syncFinished && !syncCancelled && !syncProgress?.is_cancelled && (
            <>
              {/* Not Connected State */}
              {!status?.connected && (
                <div className="device-not-connected-hero glass-panel">
                  <div className="empty-plug-icon-circle pulse-glow">
                    <Smartphone size={48} className="text-cyan-400" />
                  </div>
                  <h3 className="not-connected-title">No iPhone Detected on USB</h3>
                  <p className="not-connected-desc">
                    Connect your iPhone to this Mac using a USB-C or Lightning cable.
                    If prompted on your phone, tap <strong>"Trust This Computer"</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => checkStatus()}
                    className="btn btn-primary"
                    disabled={isScanningStatus}
                  >
                    <RefreshCw size={16} className={isScanningStatus ? 'spin-anim' : ''} />
                    <span>{isScanningStatus ? 'Scanning USB Ports...' : 'Scan for iPhone'}</span>
                  </button>
                </div>
              )}

              {/* Locked Screen Alert */}
              {status?.connected && status.locked && (
                <div className="iphone-lock-hero glass-panel">
                  <div className="lock-icon-circle">
                    <Lock size={44} className="text-amber-400" />
                  </div>
                  <h3 className="lock-hero-title">iPhone Screen is Locked</h3>
                  <p className="lock-hero-desc">
                    Apple security requires your iPhone to be unlocked to authorize USB photo access.
                    Please unlock your iPhone with your <strong>Passcode</strong> or <strong>Face ID</strong>.
                    This page will automatically detect the device as soon as it is unlocked!
                  </p>
                  <div className="lock-auto-detect-indicator">
                    <Loader2 size={16} className="spin-anim text-amber-400" />
                    <span>Listening for device unlock...</span>
                  </div>
                </div>
              )}

              {/* Unlocked & Ready: Catalog Overview & Media Table */}
              {status?.connected && !status.locked && (
                <>
                  {isScanningCatalog ? (
                    <div className="catalog-loading-hero glass-panel">
                      <Loader2 size={44} className="spin-anim text-cyan-400 mb-3" />
                      <h4>Reading iPhone Media Catalog...</h4>
                      <p className="text-slate-400 text-sm">
                        Scanning camera roll and cross-referencing against existing AWS S3 Vault keys.
                      </p>
                    </div>
                  ) : catalog ? (
                    <>
                      {/* 3 Metric Cards */}
                      <div className="catalog-stats-grid">
                        <div className="catalog-stat-card glass-panel">
                          <span className="stat-card-label">Total on iPhone</span>
                          <span className="stat-card-val text-slate-200">{catalog.total_count}</span>
                          <span className="stat-card-sub">Photos &amp; Videos</span>
                        </div>

                        <div className="catalog-stat-card glass-panel">
                          <span className="stat-card-label">Already in Vault</span>
                          <span className="stat-card-val text-emerald-400">{catalog.already_synced_count}</span>
                          <span className="stat-card-sub">Skipped (No Duplicates)</span>
                        </div>

                        <div className="catalog-stat-card glass-panel stat-card-highlight">
                          <span className="stat-card-label">New to Sync</span>
                          <span className="stat-card-val text-cyan-400">{catalog.new_items_count}</span>
                          <span className="stat-card-sub">Ready for S3 Vault</span>
                        </div>
                      </div>

                      {/* Media Catalog Preview List with Search */}
                      <div className="catalog-preview-container glass-panel">
                        <div className="catalog-preview-header">
                          <div className="preview-header-left">
                            <h4 className="preview-title">
                              Media Catalog Preview ({targetCount} {targetCount === 1 ? 'item' : 'items'} • {formatBytes(targetBytes)})
                            </h4>
                          </div>

                          <div className="preview-search-wrap">
                            <Search size={14} className="preview-search-icon" />
                            <input
                              type="text"
                              placeholder="Search photos & videos..."
                              value={searchFilter}
                              onChange={(e) => setSearchFilter(e.target.value)}
                              className="preview-search-input"
                            />
                            {searchFilter && (
                              <button
                                type="button"
                                onClick={() => setSearchFilter('')}
                                className="toolbar-search-clear"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="catalog-preview-list custom-scrollbar" style={{ maxHeight: '540px', overflowY: 'auto' }}>
                          {filteredFiles.length === 0 ? (
                            <div className="empty-preview-state">
                              <ShieldCheck size={36} className="text-emerald-400 mb-2" />
                              <h4 className="text-emerald-300 font-semibold">Vault is Up to Date!</h4>
                              <p className="text-slate-400 text-sm">
                                All {catalog.total_count} items from your iPhone are already safely backed up in your S3 Vault.
                              </p>
                            </div>
                          ) : (
                            filteredFiles.slice(0, 150).map((file) => (
                              <div key={file.name} className="preview-file-row">
                                <div className="preview-file-icon">
                                  {file.isMovie ? (
                                    <Film size={16} className="text-amber-400" />
                                  ) : (
                                    <ImageIcon size={16} className="text-cyan-400" />
                                  )}
                                </div>
                                <div className="preview-file-info">
                                  <span className="preview-filename">{file.name}</span>
                                  <div className="preview-file-meta">
                                    <span>{file.year}/{file.month}</span>
                                    <span>•</span>
                                    <span>{formatBytes(file.sizeBytes)}</span>
                                    {file.width && file.height ? (
                                      <>
                                        <span>•</span>
                                        <span>{file.width}x{file.height}</span>
                                      </>
                                    ) : null}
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
                          {filteredFiles.length > 150 && (
                            <div className="preview-more-files">
                              + {filteredFiles.length - 150} more items in iPhone catalog...
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="catalog-loading-hero glass-panel">
                      <button
                        type="button"
                        onClick={() => loadCatalog()}
                        className="btn btn-primary"
                      >
                        <RefreshCw size={16} />
                        <span>Scan iPhone Photos</span>
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Error Banner */}
              {syncError && (
                <div className="sync-error-banner glass-panel">
                  <AlertCircle size={20} className="text-rose-400 shrink-0" />
                  <span className="text-rose-300 text-sm">{syncError}</span>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Cancel Sync Confirmation Dialog */}
      {showCancelConfirm && (
        <div className="modal-backdrop">
          <div className="close-confirm-overlay glass-panel">
            <div className="close-confirm-content">
              <AlertTriangle size={40} className="text-amber-400" />
              <h4 className="confirm-title">Cancel iPhone Sync?</h4>
              <p className="confirm-desc">
                Are you sure you want to stop the ongoing sync? Photos already transferred ({syncProgress?.current_index || 0} files)
                will remain safely stored in your S3 Vault. Unsynced photos will stay on your iPhone.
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
        </div>
      )}

      {/* Interrupt Confirmation Dialog */}
      {showExitConfirm && (
        <div className="modal-backdrop">
          <div className="close-confirm-overlay glass-panel">
            <div className="close-confirm-content">
              <AlertTriangle size={40} className="text-amber-400" />
              <h4 className="confirm-title">Sync in Progress!</h4>
              <p className="confirm-desc">
                Photos are actively transferring over USB directly to AWS S3. If you leave this page now,
                the sync will be stopped. Unsynced photos will remain safely on your iPhone.
              </p>
              <div className="confirm-buttons-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowExitConfirm(false)}
                >
                  Keep Syncing
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleConfirmCancelAndExit}
                >
                  Stop Sync & Leave
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
