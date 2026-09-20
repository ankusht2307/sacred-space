import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { UploadPage } from '../components/UploadPage';

describe('UploadPage Dedicated Full-Page View Tests', () => {
  it('renders top bar, sidebar cards, and dropzone hero when queue is empty', () => {
    const onBack = vi.fn();
    const onUploadSuccess = vi.fn();

    render(
      <UploadPage
        onBack={onBack}
        onUploadSuccess={onUploadSuccess}
        initialFolder="/"
        availableFolders={[]}
      />
    );

    // Top navigation bar
    expect(screen.getByRole('button', { name: /back to vault/i })).toBeDefined();
    expect(screen.getByText(/AWS S3 Upload Studio/i)).toBeDefined();

    // Sidebar cards
    expect(screen.getByText(/Destination Folder/i)).toBeDefined();
    expect(screen.getByText(/Batch Metadata/i)).toBeDefined();
    expect(screen.getByText(/S3 Transfer Engine/i)).toBeDefined();

    // Hero dropzone
    expect(screen.getByText(/Drag & drop files or folders here/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /browse media files/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /upload entire folder/i })).toBeDefined();
  });

  it('triggers onBack when Back to Vault button is clicked', () => {
    const onBack = vi.fn();
    render(
      <UploadPage
        onBack={onBack}
        onUploadSuccess={vi.fn()}
        initialFolder="/"
      />
    );

    const backBtn = screen.getByRole('button', { name: /back to vault/i });
    fireEvent.click(backBtn);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('clearly highlights locked target folder when pre-targeted from a folder', () => {
    render(
      <UploadPage
        onBack={vi.fn()}
        onUploadSuccess={vi.fn()}
        initialFolder="vacation_2026"
        availableFolders={[
          { folder_path: '/', items_count: 5, total_bytes: 5000 },
          { folder_path: 'vacation_2026', items_count: 12, total_bytes: 12000 },
        ]}
      />
    );

    expect(screen.getByText('Uploading directly into folder:')).toBeDefined();
    expect(screen.getByText('vacation_2026')).toBeDefined();
    expect(screen.getByRole('button', { name: /change folder/i })).toBeDefined();
  });

  it('handles 300 files batch without creating ObjectURLs and renders virtualized queue', () => {
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL');
    const { container } = render(
      <UploadPage
        onBack={vi.fn()}
        onUploadSuccess={vi.fn()}
        initialFolder="/"
      />
    );

    const mockFiles = Array.from({ length: 300 }, (_, i) => {
      return new File(['mock-content'], `DSC_${4000 + i}.JPG`, { type: 'image/jpeg' });
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeDefined();

    fireEvent.change(fileInput, { target: { files: mockFiles } });

    // No ObjectURLs leaked for queue items
    expect(createObjectURLSpy).not.toHaveBeenCalled();

    // Summary bar and action button show 300 files
    expect(screen.getAllByText(/300 files/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Upload 300 Files to Vault/i })).toBeDefined();

    // Virtual scroll rendered
    const virtualScroll = container.querySelector('.queue-virtual-scroll');
    expect(virtualScroll).not.toBeNull();

    createObjectURLSpy.mockRestore();
  });

  it('displays S3 Multipart tag for large files over 100MB', () => {
    const { container } = render(
      <UploadPage
        onBack={vi.fn()}
        onUploadSuccess={vi.fn()}
        initialFolder="/"
      />
    );

    const largeFile = new File(['x'.repeat(100)], 'huge_4k_footage.mp4', { type: 'video/mp4' });
    Object.defineProperty(largeFile, 'size', { value: 150 * 1024 * 1024 }); // 150 MB

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [largeFile] } });

    expect(screen.getByText('huge_4k_footage.mp4')).toBeDefined();
    expect(screen.getByText('S3 Multipart')).toBeDefined();
  });
});
