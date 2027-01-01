import { useMemo, useState } from 'react';
import { isBlankIcon } from '@/lib/iconProbe';
import {
  getLocalizedCollectionText,
  orderCollectionsForLocale,
  resolveCollectionApps
} from '@/lib/data';
import { useLocale } from '@/lib/i18n';
import { triggerHaptic } from '@/lib/native';
import type { AppCollection, AppEntry } from '@/types/contract';

interface Props {
  collections: AppCollection[];
  apps: AppEntry[];
  activeCollectionId?: string | null;
  onSelect: (collection: AppCollection) => void;
}

function CollectionMiniIcon({ app }: { app: AppEntry }) {
  const [failed, setFailed] = useState(false);
  const initial = (app.name.trim().charAt(0) || 'P').toUpperCase();

  if (app.iconUrl && !failed) {
    return (
      <img
        src={app.iconUrl}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        decoding="async"
        onLoad={(e) => {
          void isBlankIcon(app.iconUrl || '', e.currentTarget).then((b) => {
            if (b) setFailed(true);
          });
        }}
        onError={() => setFailed(true)}
        className="w-7 h-7 rounded-[8px] object-cover ring-2 shrink-0"
        style={{
          backgroundColor: 'var(--polaris-surface)',
          '--tw-ring-color': 'var(--polaris-card)'
        } as React.CSSProperties}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="w-7 h-7 rounded-[8px] ring-2 shrink-0 inline-flex items-center justify-center text-[11px] font-bold"
      style={{
        backgroundColor: 'var(--polaris-surface)',
        color: 'var(--polaris-muted)',
        '--tw-ring-color': 'var(--polaris-card)'
      } as React.CSSProperties}
    >
      {initial}
    </span>
  );
}

/**
 * Shared 2x3 compact collection grid (used in GlobalSearchModal empty state & AppsHub bottom sheet).
 * Strictly zero backdrop-filter to preserve 120Hz scrolling performance.
 */
export default function CollectionGrid({
  collections,
  apps,
  activeCollectionId,
  onSelect
}: Props) {
  const { locale, t } = useLocale();
  const resolvedList = useMemo(
    () =>
      orderCollectionsForLocale(collections, locale).map((col) => {
        const matched = resolveCollectionApps(col, apps);
        const localized = getLocalizedCollectionText(col, locale);
        return {
          col,
          title: localized.title,
          matchedCount: matched.length > 0 ? matched.length : col.appIds.length,
          previewApps: matched.slice(0, 3)
        };
      }),
    [collections, apps, locale]
  );

  if (resolvedList.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-2.5">
      {resolvedList.map(({ col, title, matchedCount, previewApps }) => {
        const isActive = activeCollectionId === col.id;
        return (
          <button
            key={col.id}
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              onSelect(col);
            }}
            className="text-left rounded-2xl border p-3 space-y-2.5 transition-colors polaris-btn-press"
            style={
              isActive
                ? {
                    backgroundColor: 'var(--polaris-gold-soft)',
                    borderColor: 'var(--polaris-gold-border)'
                  }
                : {
                    backgroundColor: 'var(--polaris-card)',
                    borderColor: 'var(--polaris-border)'
                  }
            }
          >
            <div className="flex items-center -space-x-2 min-h-[28px]">
              {previewApps.length > 0
                ? previewApps.map((app) => <CollectionMiniIcon key={app.canonicalId} app={app} />)
                : [0, 1, 2].map((idx) => (
                    <span
                      key={idx}
                      aria-hidden="true"
                      className="w-7 h-7 rounded-[8px] ring-2 shrink-0 inline-flex items-center justify-center text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--polaris-surface)',
                        color: 'var(--polaris-muted)',
                        '--tw-ring-color': 'var(--polaris-card)'
                      } as React.CSSProperties}
                    >
                      {title.charAt(0)}
                    </span>
                  ))}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div
                className="text-[13px] font-semibold leading-snug truncate"
                style={{ color: isActive ? 'var(--polaris-gold)' : 'var(--polaris-text)' }}
              >
                {title}
              </div>
              <div
                className="text-[11px] leading-none polaris-num"
                style={{ color: 'var(--polaris-muted)' }}
              >
                {t('apps.collections.itemCount', { count: matchedCount })}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
