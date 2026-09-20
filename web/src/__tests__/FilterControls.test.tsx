import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FilterControls } from '../components/FilterControls';
import type { MediaFilterState } from '../types';

describe('FilterControls Component', () => {
  const initialFilters: MediaFilterState = {
    mediaType: 'all',
    isFavorite: null,
    search: '',
    sort: 'newest',
  };

  it('renders all filter tabs and reacts to tab clicks', () => {
    const onChangeFilters = vi.fn();
    const onRefresh = vi.fn();

    render(
      <FilterControls
        filters={initialFilters}
        onChangeFilters={onChangeFilters}
        onRefresh={onRefresh}
        isLoading={false}
      />
    );

    expect(screen.getByText('All Files')).toBeDefined();
    expect(screen.getByText('Photos')).toBeDefined();
    expect(screen.getByText('Videos')).toBeDefined();
    expect(screen.getByText('Docs')).toBeDefined();
    expect(screen.getByText('Favorites')).toBeDefined();

    // Click Photos tab
    fireEvent.click(screen.getByText('Photos'));
    expect(onChangeFilters).toHaveBeenCalledWith({ mediaType: 'image', isFavorite: null });

    // Click Videos tab
    fireEvent.click(screen.getByText('Videos'));
    expect(onChangeFilters).toHaveBeenCalledWith({ mediaType: 'video', isFavorite: null });
  });

  it('handles search input correctly', () => {
    const onChangeFilters = vi.fn();

    render(
      <FilterControls
        filters={initialFilters}
        onChangeFilters={onChangeFilters}
        onRefresh={vi.fn()}
        isLoading={false}
      />
    );

    const input = screen.getByPlaceholderText(/search filenames/i);
    fireEvent.change(input, { target: { value: 'sunset' } });
    expect(onChangeFilters).toHaveBeenCalledWith({ search: 'sunset' });
  });
});
