import type { ResolvedLocale } from '@/types/contract';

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
