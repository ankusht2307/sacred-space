const previewCache = new Map<string, string>();

/**
 * Checks if a filename has a HEIC/HEIF extension
 */
export function isHeicFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith('.heic') || lower.endsWith('.heif');
}

/**
 * Converts a HEIC Blob or stream URL to a browser-renderable JPEG Blob URL.
 * Uses dynamic import so heic2any is only evaluated when Web Worker support is present.
 */
export async function convertHeicToJpegUrl(
  source: Blob | string,
  cacheKey?: string
): Promise<string> {
  if (cacheKey && previewCache.has(cacheKey)) {
    return previewCache.get(cacheKey)!;
  }

  if (typeof window === 'undefined' || typeof (window as any).Worker === 'undefined') {
    throw new Error('Web Worker not supported in current environment');
  }

  try {
    const heicModule = await import('heic2any');
    const heic2any = heicModule.default || heicModule;

    let blob: Blob;
    if (typeof source === 'string') {
      try {
        const res = await fetch(source);
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching HEIC image`);
        blob = await res.blob();
      } catch (fetchErr) {
        // If direct S3 fetch failed (e.g. CORS), fallback to backend preview
        if (cacheKey) {
          const fallbackRes = await fetch(`/api/media/${cacheKey}/preview`);
          if (fallbackRes.ok) {
            const fallbackBlob = await fallbackRes.blob();
            const fallbackUrl = URL.createObjectURL(fallbackBlob);
            previewCache.set(cacheKey, fallbackUrl);
            return fallbackUrl;
          }
        }
        throw fetchErr;
      }
    } else {
      blob = source;
    }

    try {
      const converted = await heic2any({
        blob,
        toType: 'image/jpeg',
        quality: 0.85,
      });

      const singleBlob = Array.isArray(converted) ? converted[0] : converted;
      const url = URL.createObjectURL(singleBlob);

      if (cacheKey) {
        previewCache.set(cacheKey, url);
      }
      return url;
    } catch (convErr) {
      // If browser wasm decoder failed (e.g. ERR_LIBHEIF for modern Apple 10-bit HDR profiles),
      // fetch high-quality transcode from backend native decoder
      if (cacheKey) {
        const fallbackRes = await fetch(`/api/media/${cacheKey}/preview`);
        if (fallbackRes.ok) {
          const fallbackBlob = await fallbackRes.blob();
          const fallbackUrl = URL.createObjectURL(fallbackBlob);
          previewCache.set(cacheKey, fallbackUrl);
          return fallbackUrl;
        }
      }
      throw convErr;
    }
  } catch (err: any) {
    // If cacheKey is available, return direct backend preview URL as last resort
    if (cacheKey) {
      const fallbackUrl = `/api/media/${cacheKey}/preview`;
      previewCache.set(cacheKey, fallbackUrl);
      return fallbackUrl;
    }
    console.warn('HEIC conversion failed:', err?.message || err);
    throw err;
  }
}
