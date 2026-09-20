import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExplorerBreadcrumbs } from '../components/ExplorerBreadcrumbs';
import { ExplorerToolbar } from '../components/ExplorerToolbar';
import { FolderCard } from '../components/FolderCard';
import { MediaGrid } from '../components/MediaGrid';
import { UploadModal } from '../components/UploadModal';
import type { FolderSummary, MediaItem } from '../types';

describe('File Explorer Navigation & Components', () => {
  it('ExplorerBreadcrumbs renders correct segments and navigates to parent', () => {
    const onNavigate = vi.fn();
    render(
      <ExplorerBreadcrumbs
        currentPath="trips/japan/tokyo"
        onNavigate={onNavigate}
        itemsCount={4}
      />
    );

    expect(screen.getByText('Vault')).toBeDefined();
    expect(screen.getByText('trips')).toBeDefined();
    expect(screen.getByText('japan')).toBeDefined();
    expect(screen.getByText('tokyo')).toBeDefined();
    expect(screen.getByText('4 items in this directory')).toBeDefined();

    // Click Back button
    const backBtn = screen.getByRole('button', { name: /back/i });
    fireEvent.click(backBtn);
    expect(onNavigate).toHaveBeenCalledWith('trips/japan');

    // Click Vault root breadcrumb
    const vaultBtn = screen.getByRole('button', { name: /vault/i });
    fireEvent.click(vaultBtn);
    expect(onNavigate).toHaveBeenCalledWith('/');
  });

  it('ExplorerToolbar shows dynamic upload button targeting current folder', () => {
    const onOpenUpload = vi.fn();
    const onCreateFolder = vi.fn();

    render(
      <ExplorerToolbar
        currentPath="summer_trip"
        filters={{
          mediaType: 'all',
          isFavorite: null,
          search: '',
          sort: 'newest',
          folder: 'summer_trip',
        }}
        onChangeFilters={vi.fn()}
        onRefresh={vi.fn()}
        isLoading={false}
        onOpenUpload={onOpenUpload}
        onCreateFolder={onCreateFolder}
      />
    );

    const uploadBtn = screen.getByRole('button', { name: /upload to "summer_trip"/i });
    expect(uploadBtn).toBeDefined();
    fireEvent.click(uploadBtn);
    expect(onOpenUpload).toHaveBeenCalledTimes(1);
  });

  it('FolderCard renders folder details and handles click to open', () => {
    const onOpen = vi.fn();
    const onDelete = vi.fn();
    const folder: FolderSummary = {
      folder_path: 'vacation/hawaii',
      items_count: 8,
      total_bytes: 10485760,
    };

    render(<FolderCard folder={folder} onOpen={onOpen} onDelete={onDelete} />);

    expect(screen.getByText('hawaii')).toBeDefined();
    expect(screen.getByText(/8 items/)).toBeDefined();
    expect(screen.getByText(/10 MB/)).toBeDefined();

    // Click the folder title to open
    fireEvent.click(screen.getByText('hawaii'));
    expect(onOpen).toHaveBeenCalledWith('vacation/hawaii');

    // Click delete button
    const deleteBtn = screen.getByRole('button', { name: /delete folder/i });
    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalled();
  });

  it('MediaGrid displays prominent "Upload files in this folder" banner when inside a folder with files', () => {
    const onOpenUpload = vi.fn();
    const mockFile: MediaItem = {
      id: 'file-1',
      filename: 'beach.jpg',
      s3_key: 'media/file-1/beach.jpg',
      mime_type: 'image/jpeg',
      size_bytes: 2048,
      media_type: 'image',
      tags: [],
      is_favorite: false,
      upload_status: 'completed',
      folder_path: 'summer_trip',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      download_url: 'http://example.com/beach.jpg',
      stream_url: 'http://example.com/beach.jpg',
    };

    render(
      <MediaGrid
        currentPath="summer_trip"
        folders={[]}
        items={[mockFile]}
        isLoading={false}
        onOpenFolder={vi.fn()}
        onSelectMedia={vi.fn()}
        onToggleFavorite={vi.fn()}
        onDeleteMedia={vi.fn()}
        onOpenUpload={onOpenUpload}
        hasFilters={false}
        onClearFilters={vi.fn()}
      />
    );

    // Active folder banner must be visible
    expect(screen.getByText('Active Folder:')).toBeDefined();
    expect(screen.getAllByText('summer_trip').length).toBeGreaterThanOrEqual(1);

    // Clear "Upload files in this folder" option
    const uploadInFolderBtn = screen.getByRole('button', {
      name: /upload files in this folder/i,
    });
    expect(uploadInFolderBtn).toBeDefined();

    fireEvent.click(uploadInFolderBtn);
    expect(onOpenUpload).toHaveBeenCalledTimes(1);
  });

  it('MediaGrid displays empty folder prompt with direct upload button when empty', () => {
    const onOpenUpload = vi.fn();

    render(
      <MediaGrid
        currentPath="empty_album"
        folders={[]}
        items={[]}
        isLoading={false}
        onOpenFolder={vi.fn()}
        onSelectMedia={vi.fn()}
        onToggleFavorite={vi.fn()}
        onDeleteMedia={vi.fn()}
        onOpenUpload={onOpenUpload}
        hasFilters={false}
        onClearFilters={vi.fn()}
      />
    );

    expect(screen.getByText('Folder "empty_album" is Empty')).toBeDefined();
    const uploadBtn = screen.getByRole('button', {
      name: /upload files to "empty_album"/i,
    });
    expect(uploadBtn).toBeDefined();
    fireEvent.click(uploadBtn);
    expect(onOpenUpload).toHaveBeenCalledTimes(1);
  });

  it('UploadModal clearly indicates locked target folder without requiring user selection', () => {
    render(
      <UploadModal
        isOpen={true}
        onClose={vi.fn()}
        onUploadSuccess={vi.fn()}
        initialFolder="summer_trip"
        availableFolders={[
          { folder_path: '/', items_count: 1, total_bytes: 100 },
          { folder_path: 'summer_trip', items_count: 2, total_bytes: 200 },
        ]}
      />
    );

    // Should clearly show locked banner targeting summer_trip
    expect(screen.getByText('Uploading directly into folder:')).toBeDefined();
    expect(screen.getByText('summer_trip')).toBeDefined();

    // User can optionally choose to change
    expect(screen.getByRole('button', { name: /change folder/i })).toBeDefined();
  });
});
