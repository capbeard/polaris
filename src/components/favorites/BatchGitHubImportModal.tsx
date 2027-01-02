import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardPaste, Loader2, X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { fetchIosApps } from '@/lib/data';
import { buildRepoIndexMap, extractGitHubRepoKey } from '@/lib/githubReleases';
import {
  fetchGitHubRepoDetailed,
  githubHitToAppEntry,
  parseBatchGitHubRepos
} from '@/lib/githubSearch';
import { useLocale } from '@/lib/i18n';
import { triggerHaptic } from '@/lib/native';
import {
  buildAppFavoriteSnapshot,
  getFavorites,
  isAppFavorited,
  toggleFavorite
} from '@/lib/storage';
import type { AppEntry } from '@/types/contract';

const MAX_BATCH_REPOS = 20;
const IMPORT_CONCURRENCY = 2;

interface FailedImportItem {
  repo: string;
  reason: 'not_found' | 'rate_limited' | 'network' | 'storage';
}

interface BatchImportSummary {
  imported: number;
  skipped: number;
  failed: FailedImportItem[];
}

interface Props {
  appCatalog: Record<string, AppEntry>;
  onImported?: (importedCount: number) => void;
  onClose: () => void;
}

export default function BatchGitHubImportModal({
  appCatalog,
  onImported,
  onClose
}: Props) {
  const { t } = useLocale();
  const [rawText, setRawText] = useState('');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<BatchImportSummary | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const onEsc = () => {
      if (!importing) onClose();
    };
    window.addEventListener('polaris:escape', onEsc);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('polaris:escape', onEsc);
    };
  }, [importing, onClose]);

  const parsed = useMemo(
    () => parseBatchGitHubRepos(rawText, MAX_BATCH_REPOS),
    [rawText]
  );

  const handlePasteFromClipboard = async () => {
    if (importing) return;
    setPasteHint(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setPasteHint(t('favorites.batchPasteUnsupported'));
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText || !clipText.trim()) {
        setPasteHint(t('favorites.batchPasteEmpty'));
        return;
      }
      setRawText((prev) =>
        prev.trim() ? `${prev.replace(/\s+$/, '')}\n${clipText.trim()}` : clipText
      );
      if (summary) setSummary(null);
      triggerHaptic('selection');
    } catch {
      setPasteHint(t('favorites.batchPasteDenied'));
    }
  };

  const handleStartImport = async () => {
    if (importing || parsed.repos.length === 0) return;
    setImporting(true);
    setSummary(null);
    setProgress({ done: 0, total: parsed.repos.length });

    let catalogMap = appCatalog;
    if (Object.keys(catalogMap).length === 0) {
      const iosRes = await fetchIosApps(false).catch(() => null);
      if (iosRes?.items?.length) {
        const nextMap: Record<string, AppEntry> = {};
        for (const item of iosRes.items) nextMap[item.canonicalId] = item;
        catalogMap = nextMap;
      }
    }
    const repoIndex = buildRepoIndexMap(catalogMap);

    const existingFavs = getFavorites();
    const existingRepoKeys = new Set<string>();
    for (const fav of existingFavs) {
      const keys = [
        extractGitHubRepoKey(fav.canonicalId),
        extractGitHubRepoKey(fav.snapshot.repoUrl),
        extractGitHubRepoKey(fav.snapshot.url)
      ];
      for (const k of keys) {
        if (k) existingRepoKeys.add(k);
      }
    }

    let imported = 0;
    let skipped = 0;
    const failed: FailedImportItem[] = [];
    let completed = 0;
    let cursor = 0;

    const advance = () => {
      completed += 1;
      if (mountedRef.current) {
        setProgress({ done: completed, total: parsed.repos.length });
      }
    };

    const worker = async () => {
      while (cursor < parsed.repos.length) {
        const idx = cursor;
        cursor += 1;
        const repoKey = parsed.repos[idx];
        if (!repoKey) continue;

        if (existingRepoKeys.has(repoKey)) {
          skipped += 1;
          advance();
          continue;
        }

        // Prefer built-in catalog match to save GitHub API quota
        const catalogHit = repoIndex.get(`ios:${repoKey}`) || repoIndex.get(repoKey);
        if (catalogHit) {
          if (isAppFavorited(getFavorites(), catalogHit)) {
            existingRepoKeys.add(repoKey);
            skipped += 1;
            advance();
            continue;
          }
          const saved = toggleFavorite({
            type: 'app',
            id: catalogHit.canonicalId,
            canonicalId: catalogHit.canonicalId,
            snapshot: buildAppFavoriteSnapshot(catalogHit)
          });
          if (saved === true) {
            existingRepoKeys.add(repoKey);
            imported += 1;
          } else if (saved === null) {
            failed.push({ repo: repoKey, reason: 'storage' });
          } else {
            skipped += 1;
          }
          advance();
          continue;
        }

        const fetched = await fetchGitHubRepoDetailed(repoKey, 'ios');
        if (!fetched.ok) {
          failed.push({
            repo: repoKey,
            reason: fetched.reason === 'invalid' ? 'not_found' : fetched.reason
          });
          advance();
          continue;
        }

        const entry = githubHitToAppEntry(fetched.hit, 'ios');
        if (isAppFavorited(getFavorites(), entry)) {
          existingRepoKeys.add(repoKey);
          skipped += 1;
          advance();
          continue;
        }

        const saved = toggleFavorite({
          type: 'app',
          id: entry.canonicalId,
          canonicalId: entry.canonicalId,
          snapshot: buildAppFavoriteSnapshot(entry)
        });
        if (saved === true) {
          existingRepoKeys.add(repoKey);
          imported += 1;
        } else if (saved === null) {
          failed.push({ repo: repoKey, reason: 'storage' });
        } else {
          skipped += 1;
        }
        advance();
      }
    };

    const workers = Array.from(
      { length: Math.min(IMPORT_CONCURRENCY, parsed.repos.length) },
      () => worker()
    );
    await Promise.all(workers);

    if (!mountedRef.current) return;
    setImporting(false);
    setSummary({ imported, skipped, failed });
    if (imported > 0) {
      triggerHaptic('success');
      onImported?.(imported);
    }
  };

  const hasRateLimited = Boolean(summary?.failed.some((f) => f.reason === 'rate_limited'));

  const reasonLabel = (reason: FailedImportItem['reason']): string => {
    switch (reason) {
      case 'not_found':
        return t('favorites.batchReasonNotFound');
      case 'rate_limited':
        return t('favorites.batchReasonRateLimited');
      case 'storage':
        return t('favorites.batchReasonStorage');
      case 'network':
      default:
        return t('favorites.batchReasonNetwork');
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center lg:items-center"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!importing) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('favorites.batchTitle')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[500px] max-h-[84dvh] polaris-sheet lg:rounded-3xl border-t lg:border p-4 pt-3 overflow-y-auto space-y-3"
          style={{
            color: 'var(--polaris-text)',
            paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
          }}
        >
          <div className="polaris-sheet-handle lg:hidden" />

          <div
            className="flex items-start justify-between gap-2 pb-2 border-b"
            style={{ borderColor: 'var(--polaris-border)' }}
          >
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">{t('favorites.batchTitle')}</h3>
              <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
                {t('favorites.batchSubtitle')}
              </p>
            </div>
            <button
              type="button"
              disabled={importing}
              aria-label={t('favorites.batchCloseAria')}
              onClick={onClose}
              className="shrink-0 p-1 rounded-lg border disabled:opacity-50"
              style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
            >
              <X size={15} />
            </button>
          </div>

          <div className="space-y-2">
            <textarea
              rows={5}
              disabled={importing}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                if (summary) setSummary(null);
                if (pasteHint) setPasteHint(null);
              }}
              placeholder={t('favorites.batchPlaceholder')}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full px-3 py-2 rounded-2xl border font-mono text-[16px] lg:text-xs leading-relaxed outline-none resize-y min-h-[112px]"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)',
                color: 'var(--polaris-text)'
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] px-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span style={{ color: 'var(--polaris-muted)' }}>
                  {t('favorites.batchDetected', { count: parsed.repos.length })}
                </span>
                {parsed.truncated && (
                  <span className="font-medium" style={{ color: 'var(--polaris-amber)' }}>
                    {t('favorites.batchTruncated', { max: MAX_BATCH_REPOS })}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={() => void handlePasteFromClipboard()}
                className="inline-flex items-center justify-center gap-1 shrink-0 min-h-[44px] -my-2.5 px-2.5 -mr-1.5 rounded-full text-[11px] font-medium polaris-btn-press disabled:opacity-50"
                style={{
                  color: 'var(--polaris-muted)'
                }}
              >
                <ClipboardPaste size={12} strokeWidth={1.75} />
                <span>{t('favorites.batchPasteBtn')}</span>
              </button>
            </div>
            {pasteHint && (
              <p className="text-[11px] px-0.5" style={{ color: 'var(--polaris-amber)' }}>
                {pasteHint}
              </p>
            )}
          </div>

          {importing && progress && (
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-2xl border text-xs"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)',
                color: 'var(--polaris-text)'
              }}
            >
              <Loader2 size={14} className="animate-spin shrink-0" style={{ color: 'var(--polaris-gold)' }} />
              <span className="polaris-num">
                {t('favorites.batchProgress', { done: progress.done, total: progress.total })}
              </span>
            </div>
          )}

          {summary && (
            <div
              className="rounded-2xl border p-3 space-y-2 text-xs"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)'
              }}
            >
              <div className="flex items-center gap-1.5 font-medium polaris-num">
                <CheckCircle2
                  size={14}
                  className="shrink-0"
                  style={{ color: summary.imported > 0 ? 'var(--polaris-gold)' : 'var(--polaris-muted)' }}
                />
                <span>
                  {t('favorites.batchResultSummary', {
                    imported: summary.imported,
                    skipped: summary.skipped,
                    failed: summary.failed.length
                  })}
                </span>
              </div>

              {summary.failed.length > 0 && (
                <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--polaris-border)' }}>
                  {summary.failed.map((item) => (
                    <div
                      key={item.repo}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="font-mono truncate" style={{ color: 'var(--polaris-text)' }}>
                        {item.repo}
                      </span>
                      <span className="shrink-0" style={{ color: 'var(--polaris-health-err)' }}>
                        {reasonLabel(item.reason)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {hasRateLimited && (
                <div
                  className="flex items-start gap-1.5 pt-1.5 border-t text-[11px] leading-relaxed"
                  style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
                >
                  <AlertCircle size={13} className="shrink-0 mt-0.5" style={{ color: 'var(--polaris-amber)' }} />
                  <span>
                    {t('favorites.batchRateLimitHint')}{' '}
                    <a
                      href="/settings"
                      className="underline underline-offset-2 font-medium"
                      style={{ color: 'var(--polaris-text)' }}
                    >
                      {t('favorites.batchGoSettings')}
                    </a>
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-3.5 py-2 rounded-full border text-xs font-medium polaris-btn-press disabled:opacity-50"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)',
                color: 'var(--polaris-text)'
              }}
            >
              {summary ? t('favorites.batchDone') : t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={importing || parsed.repos.length === 0}
              onClick={() => void handleStartImport()}
              className="px-4 py-2 rounded-full text-xs font-semibold polaris-btn-press disabled:opacity-50"
              style={{
                backgroundColor: 'var(--polaris-primary-bg)',
                color: 'var(--polaris-primary-fg)'
              }}
            >
              {importing
                ? t('favorites.batchImportingBtn')
                : t('favorites.batchStartBtn', { count: parsed.repos.length })}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
