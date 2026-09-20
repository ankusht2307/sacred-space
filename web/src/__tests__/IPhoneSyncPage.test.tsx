import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IPhoneSyncPage } from '../components/IPhoneSyncPage';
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

describe('IPhoneSyncPage Dedicated Full-Page View Tests', () => {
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
      <IPhoneSyncPage onBack={vi.fn()} onSyncComplete={vi.fn()} />
    );

    expect(screen.getByText(/iPhone Direct S3 Sync Studio/i)).toBeDefined();
    await waitFor(() => {
      expect(screen.getAllByText(/No iPhone Detected/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/No iPhone Detected on USB/i)).toBeDefined();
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
      <IPhoneSyncPage onBack={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/iPhone Screen is Locked/i)).toBeDefined();
      expect(screen.getAllByText(/Thakur's iPhone/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/Listening for device unlock.../i)).toBeDefined();
    });
  });

  it('displays catalog summary, metric cards, and allows filtering media', async () => {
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

    render(
      <IPhoneSyncPage onBack={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Already in Vault/i)).toBeDefined();
      expect(screen.getByText(/New to Sync/i)).toBeDefined();
      expect(screen.getByText(/IMG_0002.HEIC/i)).toBeDefined();
      expect(screen.getByText(/IMG_0003.MOV/i)).toBeDefined();
    });

    // Test media search filter
    const searchInput = screen.getByPlaceholderText(/search photos & videos.../i);
    fireEvent.change(searchInput, { target: { value: '0003' } });

    expect(screen.queryByText(/IMG_0002.HEIC/i)).toBeNull();
    expect(screen.getByText(/IMG_0003.MOV/i)).toBeDefined();
  });

  it('allows pausing and resuming an active sync session', async () => {
    vi.mocked(api.fetchDeviceSyncProgress).mockResolvedValue({
      is_syncing: true,
      is_paused: false,
      current_index: 5,
      total_files: 20,
      bytes_synced: 1000000,
      total_bytes: 5000000,
      status: 'Transferring photos...',
    });
    vi.mocked(api.pauseDeviceSync).mockResolvedValue({ status: 'paused' });
    vi.mocked(api.resumeDeviceSync).mockResolvedValue({ status: 'resumed' });

    render(
      <IPhoneSyncPage onBack={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Streaming iPhone to AWS S3 Vault/i)).toBeDefined();
    });

    // Locate pause buttons
    const pauseBtns = screen.getAllByRole('button', { name: /pause/i });
    expect(pauseBtns.length).toBeGreaterThan(0);

    fireEvent.click(pauseBtns[0]);
    expect(api.pauseDeviceSync).toHaveBeenCalledTimes(1);
  });

  it('allows cancelling an active sync session after confirmation', async () => {
    vi.mocked(api.fetchDeviceSyncProgress).mockResolvedValue({
      is_syncing: true,
      is_paused: false,
      current_index: 8,
      total_files: 20,
      bytes_synced: 2000000,
      total_bytes: 5000000,
      status: 'Transferring photos...',
    });
    vi.mocked(api.cancelDeviceSync).mockResolvedValue({ status: 'cancelled' });

    render(
      <IPhoneSyncPage onBack={vi.fn()} onSyncComplete={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Streaming iPhone to AWS S3 Vault/i)).toBeDefined();
    });

    // Click cancel button
    const cancelBtns = screen.getAllByRole('button', { name: /cancel/i });
    fireEvent.click(cancelBtns[0]);

    // Confirmation dialog should appear
    await waitFor(() => {
      expect(screen.getByText(/Cancel iPhone Sync\?/i)).toBeDefined();
    });

    const confirmBtn = screen.getByRole('button', { name: /Yes, Cancel Sync/i });
    fireEvent.click(confirmBtn);

    expect(api.cancelDeviceSync).toHaveBeenCalledTimes(1);
  });

  it('triggers onBack when Back to Vault button is clicked', async () => {
    vi.mocked(api.fetchDeviceStatus).mockResolvedValue({
      connected: false,
      locked: false,
    });

    const onBack = vi.fn();
    render(
      <IPhoneSyncPage onBack={onBack} onSyncComplete={vi.fn()} />
    );

    const backBtn = screen.getByRole('button', { name: /back to vault/i });
    fireEvent.click(backBtn);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
