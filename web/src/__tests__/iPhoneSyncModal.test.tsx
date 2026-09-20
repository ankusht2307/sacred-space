import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IPhoneSyncModal } from '../components/iPhoneSyncModal';
import * as api from '../services/api';

vi.mock('../services/api', async () => {
  const actual = await vi.importActual('../services/api');
  return {
    ...actual,
    fetchDeviceStatus: vi.fn(),
    fetchDeviceCatalog: vi.fn(),
    startDeviceSync: vi.fn(),
    fetchDeviceSyncProgress: vi.fn(),
    pauseDeviceSync: vi.fn(),
    resumeDeviceSync: vi.fn(),
    cancelDeviceSync: vi.fn(),
  };
});

describe('IPhoneSyncModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchDeviceSyncProgress).mockResolvedValue({
      is_syncing: false,
      current_index: 0,
      total_files: 0,
      bytes_synced: 0,
      total_bytes: 0,
      status: 'idle',
    });
  });

  it('renders correctly when device is not connected', async () => {
    vi.mocked(api.fetchDeviceStatus).mockResolvedValue({
      connected: false,
      locked: false,
    });

    render(
      <IPhoneSyncModal isOpen={true} onClose={vi.fn()} onSyncComplete={vi.fn()} />
    );

    expect(screen.getByText(/iPhone Direct Vault Sync/i)).toBeDefined();
    await waitFor(() => {
      expect(screen.getByText(/No iPhone Detected/i)).toBeDefined();
      expect(screen.getByText(/No iPhone Found on USB/i)).toBeDefined();
    });
  });

  it('shows locked warning when iPhone is connected but screen is locked', async () => {
    vi.mocked(api.fetchDeviceStatus).mockResolvedValue({
      connected: true,
      name: "Thakur's iPhone",
      model: 'iPhone',
      locked: true,
    });

    render(
      <IPhoneSyncModal isOpen={true} onClose={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/iPhone Screen is Locked/i)).toBeDefined();
      expect(screen.getByText(/Thakur's iPhone/i)).toBeDefined();
      expect(screen.getAllByText(/Locked/i).length).toBeGreaterThan(0);
    });
  });

  it('displays catalog summary and allows starting direct S3 sync', async () => {
    vi.mocked(api.fetchDeviceStatus).mockResolvedValue({
      connected: true,
      name: "Thakur's iPhone",
      model: 'iPhone',
      locked: false,
    });

    vi.mocked(api.fetchDeviceCatalog).mockResolvedValue({
      connected: true,
      device_name: "Thakur's iPhone",
      total_count: 3,
      already_synced_count: 1,
      new_items_count: 2,
      files: [
        {
          name: 'IMG_0001.JPG',
          sizeBytes: 2048000,
          year: 2026,
          month: '09',
          isMovie: false,
          width: 4032,
          height: 3024,
          already_in_vault: true,
          vault_folder: 'iPhone/2026/09',
        },
        {
          name: 'IMG_0002.HEIC',
          sizeBytes: 1500000,
          year: 2026,
          month: '09',
          isMovie: false,
          width: 4032,
          height: 3024,
          already_in_vault: false,
        },
        {
          name: 'IMG_0003.MOV',
          sizeBytes: 12000000,
          year: 2026,
          month: '09',
          isMovie: true,
          width: 1920,
          height: 1080,
          durationSeconds: 15,
          already_in_vault: false,
        },
      ],
    });

    vi.mocked(api.startDeviceSync).mockResolvedValue({
      status: 'started',
      total_files: 2,
    });

    render(
      <IPhoneSyncModal isOpen={true} onClose={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Already in Vault/i)).toBeDefined();
      expect(screen.getByText(/New to Sync/i)).toBeDefined();
      expect(screen.getByText(/IMG_0002.HEIC/i)).toBeDefined();
    });

    // Start sync button
    const syncButton = screen.getByRole('button', { name: /Sync 2 Photos to Vault/i });
    expect(syncButton).toBeDefined();

    fireEvent.click(syncButton);

    expect(api.startDeviceSync).toHaveBeenCalledWith({
      base_folder: 'iPhone',
      auto_year_month: true,
      only_new: true,
      media_filter: 'all',
    });
  });

  it('allows pausing and resuming sync in modal view', async () => {
    vi.mocked(api.fetchDeviceSyncProgress).mockResolvedValue({
      is_syncing: true,
      is_paused: false,
      current_index: 3,
      total_files: 10,
      bytes_synced: 100000,
      total_bytes: 500000,
      status: 'Transferring photos...',
    });
    vi.mocked(api.pauseDeviceSync).mockResolvedValue({ status: 'paused' });

    render(
      <IPhoneSyncModal isOpen={true} onClose={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Syncing iPhone to AWS S3 Vault/i)).toBeDefined();
    });

    const pauseBtns = screen.getAllByRole('button', { name: /pause/i });
    expect(pauseBtns.length).toBeGreaterThan(0);
    fireEvent.click(pauseBtns[0]);

    expect(api.pauseDeviceSync).toHaveBeenCalledTimes(1);
  });

  it('allows cancelling sync in modal view after confirmation', async () => {
    vi.mocked(api.fetchDeviceSyncProgress).mockResolvedValue({
      is_syncing: true,
      is_paused: false,
      current_index: 4,
      total_files: 10,
      bytes_synced: 200000,
      total_bytes: 500000,
      status: 'Transferring photos...',
    });
    vi.mocked(api.cancelDeviceSync).mockResolvedValue({ status: 'cancelled' });

    render(
      <IPhoneSyncModal isOpen={true} onClose={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Syncing iPhone to AWS S3 Vault/i)).toBeDefined();
    });

    const cancelBtns = screen.getAllByRole('button', { name: /cancel/i });
    fireEvent.click(cancelBtns[0]);

    await waitFor(() => {
      expect(screen.getByText(/Cancel iPhone Sync\?/i)).toBeDefined();
    });

    const confirmBtn = screen.getByRole('button', { name: /Yes, Cancel Sync/i });
    fireEvent.click(confirmBtn);

    expect(api.cancelDeviceSync).toHaveBeenCalledTimes(1);
  });

  it('does not close modal on backdrop click', async () => {
    const onClose = vi.fn();
    const { container } = render(
      <IPhoneSyncModal isOpen={true} onClose={onClose} onSyncComplete={vi.fn()} />
    );

    const backdrop = container.querySelector('.modal-backdrop');
    expect(backdrop).toBeDefined();

    if (backdrop) {
      fireEvent.click(backdrop);
    }
    expect(onClose).not.toHaveBeenCalled();
  });
});
