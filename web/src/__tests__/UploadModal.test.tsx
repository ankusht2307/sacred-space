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
});
