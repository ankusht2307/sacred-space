import React from 'react';
import { ArrowUpDown, FileText, Film, Heart, Image as ImageIcon, LayoutGrid, RotateCw, Search, X } from 'lucide-react';
import type { MediaFilterState } from '../types';

interface FilterControlsProps {
  filters: MediaFilterState;
  onChangeFilters: (filters: Partial<MediaFilterState>) => void;
  onRefresh: () => void;
  isLoading: boolean;
}

export const FilterControls: React.FC<FilterControlsProps> = ({
  filters,
  onChangeFilters,
  onRefresh,
  isLoading,
}) => {
  return (
    <div className="filter-controls-container">
      {/* Type Tabs */}
      <div className="filter-tabs">
        <button
          className={`filter-tab ${filters.mediaType === 'all' && filters.isFavorite === null ? 'filter-tab-active' : ''}`}
          onClick={() => onChangeFilters({ mediaType: 'all', isFavorite: null })}
        >
          <LayoutGrid size={15} />
          <span>All Files</span>
        </button>

        <button
          className={`filter-tab ${filters.mediaType === 'image' && filters.isFavorite === null ? 'filter-tab-active' : ''}`}
          onClick={() => onChangeFilters({ mediaType: 'image', isFavorite: null })}
        >
          <ImageIcon size={15} />
          <span>Photos</span>
        </button>

        <button
          className={`filter-tab ${filters.mediaType === 'video' && filters.isFavorite === null ? 'filter-tab-active' : ''}`}
          onClick={() => onChangeFilters({ mediaType: 'video', isFavorite: null })}
        >
          <Film size={15} />
          <span>Videos</span>
        </button>

        <button
          className={`filter-tab ${filters.mediaType === 'document' && filters.isFavorite === null ? 'filter-tab-active' : ''}`}
          onClick={() => onChangeFilters({ mediaType: 'document', isFavorite: null })}
        >
          <FileText size={15} />
          <span>Docs</span>
        </button>

        <button
          className={`filter-tab ${filters.isFavorite === true ? 'filter-tab-active filter-tab-fav' : ''}`}
          onClick={() => onChangeFilters({ isFavorite: filters.isFavorite === true ? null : true })}
        >
          <Heart size={15} className={filters.isFavorite === true ? 'fill-current' : ''} />
          <span>Favorites</span>
        </button>
      </div>

      {/* Search & Sort Controls */}
      <div className="filter-actions">
        {/* Search Bar */}
        <div className="search-bar">
          <Search size={16} className="search-icon" />
          <input
            type="text"
            placeholder="Search filenames or captions..."
            value={filters.search}
            onChange={(e) => onChangeFilters({ search: e.target.value })}
            className="search-input"
          />
          {filters.search && (
            <button
              onClick={() => onChangeFilters({ search: '' })}
              className="search-clear-btn"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Sort Select */}
        <div className="sort-wrapper">
          <ArrowUpDown size={15} className="sort-icon" />
          <select
            value={filters.sort}
            onChange={(e) => onChangeFilters({ sort: e.target.value })}
            className="sort-select"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="size_desc">Largest Size</option>
            <option value="size_asc">Smallest Size</option>
            <option value="name">Name (A-Z)</option>
          </select>
        </div>

        {/* Refresh Button */}
        <button
          onClick={onRefresh}
          className={`btn-icon ${isLoading ? 'spin-anim' : ''}`}
          title="Refresh vault"
        >
          <RotateCw size={16} />
        </button>
      </div>
    </div>
  );
};
