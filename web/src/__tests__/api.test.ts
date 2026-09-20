import { describe, expect, it } from 'vitest';
import { formatBytes, formatDate, formatDuration } from '../services/api';

describe('API helper utilities', () => {
  it('formats bytes properly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1048576)).toBe('1 MB');
    expect(formatBytes(1073741824)).toBe('1 GB');
    expect(formatBytes(5242880)).toBe('5 MB');
  });

  it('formats duration in mm:ss', () => {
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(0)).toBe('');
    expect(formatDuration(45)).toBe('0:45');
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(360)).toBe('6:00');
  });

  it('formats date strings', () => {
    const formatted = formatDate('2024-01-15T12:00:00Z');
    expect(formatted).toContain('2024');
    expect(formatted).toContain('Jan');
  });
});
