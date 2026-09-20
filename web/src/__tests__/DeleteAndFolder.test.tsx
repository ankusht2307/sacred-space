import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DeleteConfirmModal } from '../components/DeleteConfirmModal';
import { FolderBreadcrumbs } from '../components/FolderBreadcrumbs';
import type { FolderSummary, MediaItem } from '../types';

describe('DeleteConfirmModal Component', () => {
  const mockItem: MediaItem = {
    id: 'del-123',
    filename: 'delete_me.png',
    s3_key: 'media/del-123/delete_me.png',
    mime_type: 'image/png',
    size_bytes: 1024,
    media_type: 'image',
    tags: [],
    is_favorite: false,
    upload_status: 'completed',
    folder_path: 'vacation',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    download_url: 'http://example.com/dl',
    stream_url: 'http://example.com/stream',
  };

  it('renders confirmation modal when open', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    render(
      <DeleteConfirmModal
        isOpen={true}
        item={mockItem}
        isDeleting={false}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    );

    expect(screen.getByText('Delete Asset Permanently?')).toBeDefined();
    expect(screen.getByText(/"delete_me.png"/)).toBeDefined();
    expect(screen.getByText('vacation')).toBeDefined();

    const deleteBtn = screen.getByRole('button', { name: /delete permanently/i });
    fireEvent.click(deleteBtn);
    expect(onConfirm).toHaveBeenCalledWith(mockItem);
  });
});

describe('FolderBreadcrumbs Component', () => {
  const mockFolders: FolderSummary[] = [
    { folder_path: '/', items_count: 5, total_bytes: 5000 },
    { folder_path: 'trips/japan', items_count: 3, total_bytes: 3000 },
  ];

  it('renders folder pills with item counts and responds to folder clicks', () => {
    const onSelectFolder = vi.fn();
    render(
      <FolderBreadcrumbs
        folders={mockFolders}
        currentFolder="All"
        onSelectFolder={onSelectFolder}
      />
    );

    expect(screen.getByText('All Vault')).toBeDefined();
    expect(screen.getByText('Root (/)')).toBeDefined();
    expect(screen.getByText('trips/japan')).toBeDefined();
    expect(screen.getByText('3')).toBeDefined();

    fireEvent.click(screen.getByText('trips/japan'));
    expect(onSelectFolder).toHaveBeenCalledWith('trips/japan');
  });
});
