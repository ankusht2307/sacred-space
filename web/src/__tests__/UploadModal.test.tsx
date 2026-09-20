import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { UploadModal } from '../components/UploadModal';

describe('UploadModal Component & Hook Regression Tests', () => {
  it('should render without error and not violate rules of hooks on open state transition', () => {
    const onClose = vi.fn();
    const onUploadSuccess = vi.fn();

    // 1. Initially render closed
    const { rerender } = render(
      <UploadModal isOpen={false} onClose={onClose} onUploadSuccess={onUploadSuccess} />
    );
    expect(screen.queryByText(/AWS S3 Vault Upload/i)).toBeNull();

    // 2. Open modal (Transitioning from false to true should NOT crash with hook order mismatch!)
    rerender(
      <UploadModal isOpen={true} onClose={onClose} onUploadSuccess={onUploadSuccess} />
    );
    expect(screen.getByText(/AWS S3 Vault Upload/i)).toBeDefined();
    expect(screen.getByText(/Drag & drop files or folders here/i)).toBeDefined();

    // 3. Close modal again
    rerender(
      <UploadModal isOpen={false} onClose={onClose} onUploadSuccess={onUploadSuccess} />
    );
    expect(screen.queryByText(/AWS S3 Vault Upload/i)).toBeNull();
  });

  it('should call onClose when cancel button is clicked', () => {
    const onClose = vi.fn();
    render(
      <UploadModal isOpen={true} onClose={onClose} onUploadSuccess={vi.fn()} />
    );

    const cancelBtn = screen.getByRole('button', { name: /cancel/i });
    fireEvent.click(cancelBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('should handle large batches (300 files) without creating ObjectURLs and maintain virtualized queue', () => {
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL');
    const { container } = render(
      <UploadModal isOpen={true} onClose={vi.fn()} onUploadSuccess={vi.fn()} />
    );

    // Generate 300 mock DSLR JPEG files
    const mockFiles = Array.from({ length: 300 }, (_, i) => {
      const file = new File(['fake-jpg-content'], `_L8A${3000 + i}.JPG`, { type: 'image/jpeg' });
      return file;
    });

    // Find the file input
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeDefined();

    fireEvent.change(fileInput, { target: { files: mockFiles } });

    // Verify 0 ObjectURLs created for queue items (Zero memory leak / Zero main thread decode freeze)
    expect(createObjectURLSpy).not.toHaveBeenCalled();

    // Verify the summary bar indicates 300 files selected
    expect(screen.getByText(/300 files selected/i)).toBeDefined();

    // Verify the primary action button confirms 300 files to Vault
    expect(screen.getByRole('button', { name: /Upload 300 Files to Vault/i })).toBeDefined();

    // Verify virtual scroll container rendered
    const virtualScroll = container.querySelector('.queue-virtual-scroll');
    expect(virtualScroll).not.toBeNull();

    createObjectURLSpy.mockRestore();
  });
});
