import { useCallback, useEffect, useRef, useState } from 'react';
import { canDownloadIpaNatively, cancelIpaDownload, downloadIpaNative } from './polarisNative';

/**
 * In-place native .ipa download for the iOS shell.
 * `percent` is null when idle, 0-100 while downloading, -1 when size is unknown.
 * `start` returns false when unsupported (Web/PWA) so callers keep the default link behavior.
 */
export function useIpaDownload(onError?: () => void, onComplete?: () => void) {
  const [percent, setPercent] = useState<number | null>(null);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const start = useCallback(
    (url: string, fileName: string): boolean => {
      if (!canDownloadIpaNatively()) return false;
      if (activeRef.current) return true;
      activeRef.current = true;
      setPercent(0);
      downloadIpaNative(url, fileName, (p) => {
        if (mountedRef.current) setPercent(p);
      })
        .then((outcome) => {
          // Only a finished download counts; cancel/failure leaves state untouched.
          if (outcome !== 'cancelled') onCompleteRef.current?.();
        })
        .catch(() => onError?.())
        .finally(() => {
          activeRef.current = false;
          if (mountedRef.current) setPercent(null);
        });
      return true;
    },
    [onError]
  );

  const cancel = useCallback(() => {
    void cancelIpaDownload();
  }, []);

  return { percent, downloading: percent !== null, start, cancel };
}
