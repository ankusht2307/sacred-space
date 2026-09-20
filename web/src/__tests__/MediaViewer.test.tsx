import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MediaViewer } from '../components/MediaViewer';
import type { MediaItem } from '../types';

const mockItem: MediaItem = {
  id: 'test-item-123',
  filename: 'test_photo.jpg',
  s3_key: 'media/test-item-123/test_photo.jpg',
  mime_type: 'image/jpeg',
  size_bytes: 2048576,
  media_type: 'image',
  width: 1920,
  height: 1080,
  duration_seconds: null,
  caption: 'Initial photo description',
  tags: ['vacation', 'beach'],
  is_favorite: false,
  upload_status: 'completed',
  folder_path: '/',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  download_url: 'https://s3.example.com/download',
  stream_url: 'https://s3.example.com/stream',
};

describe('MediaViewer Component & Hook Regression Tests', () => {
  it('should render null gracefully without crashing hooks when item is null', () => {
    const onClose = vi.fn();
    const { rerender, container } = render(
      <MediaViewer item={null} onClose={onClose} onItemUpdated={vi.fn()} onDelete={vi.fn()} />
    );
    expect(container.firstChild).toBeNull();

    // Re-rendering with item must preserve consistent hook calls
    rerender(
      <MediaViewer item={mockItem} onClose={onClose} onItemUpdated={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByText('test_photo.jpg')).toBeDefined();
    expect(screen.getByText(/1920 × 1080/)).toBeDefined();
    expect(screen.getByText(/MB/i)).toBeDefined();
    expect(screen.getByText(/vacation/)).toBeDefined();
    expect(screen.getByText(/beach/)).toBeDefined();
  });

  it('should trigger close when close button is clicked', () => {
    const onClose = vi.fn();
    render(
      <MediaViewer item={mockItem} onClose={onClose} onItemUpdated={vi.fn()} onDelete={vi.fn()} />
    );

    const closeBtn = screen.getByTitle(/close viewer/i);
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
