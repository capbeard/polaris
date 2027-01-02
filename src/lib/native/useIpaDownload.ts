import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerHaptic } from './haptics';
import { canDownloadIpaNatively, cancelIpaDownload, downloadIpaNative } from './polarisNative';

export interface IpaDownloadErrorInfo {
  usedMirror: boolean;
  triedCount: number;
}

/**
 * In-place native .ipa download for the iOS shell with silent multi-candidate failover.
 * `percent` is null when idle, 0-100 while downloading, -1 when size is unknown.
 * `start` accepts a single URL or an ordered candidate list and returns false when unsupported
 * (Web/PWA) so callers keep the default link behavior.
 */
export function useIpaDownload(
  onError?: (info: IpaDownloadErrorInfo) => void,
  onComplete?: () => void
) {
  const [percent, setPercent] = useState<number | null>(null);
  const activeRef = useRef(false);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);
  const onErrorRef = useRef(onError);
  const onCompleteRef = useRef(onComplete);
  onErrorRef.current = onError;
  onCompleteRef.current = onComplete;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const start = useCallback(
    (urlOrCandidates: string | string[], fileName: string): boolean => {
      if (!canDownloadIpaNatively()) return false;
      const candidates = (Array.isArray(urlOrCandidates) ? urlOrCandidates : [urlOrCandidates])
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter(Boolean);
      if (candidates.length === 0) return false;
      if (activeRef.current) return true;

      activeRef.current = true;
      cancelledRef.current = false;
      setPercent(0);

      void (async () => {
        let triedCount = 0;
        try {
          for (let i = 0; i < candidates.length; i++) {
            if (cancelledRef.current) return;
            if (i > 0 && mountedRef.current) {
              setPercent(0);
            }
            triedCount += 1;
            try {
              const outcome = await downloadIpaNative(candidates[i], fileName, (p) => {
                if (mountedRef.current && !cancelledRef.current) setPercent(p);
              });
              // User cancelled: terminate the entire chain immediately without failover.
              if (outcome === 'cancelled' || cancelledRef.current) {
                return;
              }
              triggerHaptic('success');
              onCompleteRef.current?.();
              return;
            } catch {
              if (cancelledRef.current) return;
              if (i < candidates.length - 1) {
                continue;
              }
              triggerHaptic('error');
              onErrorRef.current?.({
                usedMirror: candidates.length > 1,
                triedCount
              });
              return;
            }
          }
        } finally {
          activeRef.current = false;
          cancelledRef.current = false;
          if (mountedRef.current) setPercent(null);
        }
      })();
      return true;
    },
    []
  );

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    void cancelIpaDownload();
  }, []);

  return { percent, downloading: percent !== null, start, cancel };
}
