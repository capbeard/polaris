import type { ResolvedLocale } from '@/types/contract';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Future dates beyond +24h are treated as dirty/invalid data. */
const FUTURE_DATE_TOLERANCE_MS = DAY_MS;

/**
 * Parse a release/update ISO timestamp while rejecting empty, unparseable,
 * or obviously bogus future dates (> now + 24h).
 */
export function parseValidReleaseTimestamp(
  iso?: string,
  nowMs = Date.now()
): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return null;
  if (ts > nowMs + FUTURE_DATE_TOLERANCE_MS) return null;
  return ts;
}

/**
 * True when a valid release timestamp falls within the last 24 hours
 * or within the current local calendar day (excluding future > +24h dirty dates).
 */
export function isRecentUpdateTimestamp(
  iso?: string,
  nowMs = Date.now()
): boolean {
  const ts = parseValidReleaseTimestamp(iso, nowMs);
  if (ts === null) return false;
  if (ts <= nowMs && nowMs - ts <= DAY_MS) return true;
  const target = new Date(ts);
  const now = new Date(nowMs);
  return (
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate()
  );
}

/** Format ISO 8601 UTC timestamp into concise localized relative time (zh-CN / en). */
export function formatRelativeTime(iso?: string, locale: ResolvedLocale = 'zh-CN'): string {
  if (!iso || typeof iso !== 'string') return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';

  const isEn = locale === 'en';
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return isEn ? 'Just now' : '刚刚';

  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return isEn ? 'Just now' : '刚刚';
  if (mins < 60) return isEn ? `${mins}m ago` : `${mins} 分钟前`;

  const hours = Math.floor(mins / 60);
  if (hours < 24) return isEn ? `${hours}h ago` : `${hours} 小时前`;

  const days = Math.floor(hours / 24);
  if (days === 1) return isEn ? 'Yesterday' : '昨天';
  if (days < 30) return isEn ? `${days}d ago` : `${days} 天前`;

  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() !== new Date().getFullYear()) {
    return `${d.getFullYear()}-${mm}-${dd}`;
  }
  return `${mm}-${dd}`;
}
