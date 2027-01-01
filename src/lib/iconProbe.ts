const cache = new Map<string, Promise<boolean>>();

/**
 * Resolve true when an icon is a blank / fully transparent placeholder.
 * Uses a CORS-enabled probe image; when pixels are unreadable (no CORS) only
 * degenerate sizes are treated as blank.
 */
export function isBlankIcon(src: string, el?: HTMLImageElement | null): Promise<boolean> {
  if (typeof window === 'undefined' || !src) return Promise.resolve(false);
  if (el && el.naturalWidth > 0 && el.naturalWidth <= 2 && el.naturalHeight <= 2) {
    return Promise.resolve(true);
  }
  const hit = cache.get(src);
  if (hit) return hit;
  const p = new Promise<boolean>((resolve) => {
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.referrerPolicy = 'no-referrer';
    probe.onload = () => {
      try {
        const size = 16;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(false);
        ctx.drawImage(probe, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] > 12) return resolve(false);
        }
        resolve(true);
      } catch {
        resolve(false);
      }
    };
    probe.onerror = () => resolve(false);
    probe.src = src;
  });
  cache.set(src, p);
  return p;
}
