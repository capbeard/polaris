import type { AppEntry, ResolvedLocale } from '@/types/contract';
import { t } from './i18n';

const CUSTOM_SOURCE_CACHE_KEY = 'polaris:custom-source-cache:v1';
const CUSTOM_SOURCES_STORAGE_KEY = 'polaris:custom-sources:v3';
export const CUSTOM_SOURCE_STALE_MS = 30 * 60 * 1000;
export const CUSTOM_SOURCE_SLOW_MS = 3000;

export type CustomSourceHealthLevel = 'healthy' | 'degraded' | 'error' | 'unknown';

export interface CachedCustomSourceData {
  sourceName: string;
  sourceIconUrl?: string;
  tintColor?: string;
  apps: AppEntry[];
  lastRefreshedAt: number;
  lastStatus?: 'ok' | 'error';
  lastLatencyMs?: number;
  lastError?: string;
  lastErrorAt?: number;
}

export interface CustomSourceHealthInput {
  hasApps: boolean;
  lastStatus?: 'ok' | 'error';
  lastLatencyMs?: number;
  lastError?: string;
  lastRefreshedAt?: number;
}

export interface CustomSourceHealthResult {
  level: CustomSourceHealthLevel;
  latencyText?: string;
  statusHint?: string;
}

export function formatSourceLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/**
 * Pure health classification for a custom source card.
 * Backward-compatible with legacy cache entries that omit lastStatus / lastLatencyMs.
 */
export function evaluateCustomSourceHealth(
  input: CustomSourceHealthInput,
  locale: ResolvedLocale = 'zh-CN'
): CustomSourceHealthResult {
  const { hasApps, lastStatus, lastLatencyMs, lastError } = input;
  const hasValidLatency =
    typeof lastLatencyMs === 'number' && Number.isFinite(lastLatencyMs) && lastLatencyMs >= 0;

  if (!hasApps) {
    if (lastStatus === 'error' || Boolean(lastError)) {
      return { level: 'error', statusHint: t('sources.statusUnreachable', undefined, locale) };
    }
    return { level: 'unknown' };
  }

  if (lastStatus === 'error') {
    return {
      level: 'degraded',
      statusHint: t('sources.healthDegradedCache', undefined, locale)
    };
  }

  if (hasValidLatency && lastLatencyMs >= CUSTOM_SOURCE_SLOW_MS) {
    const latencyText = formatSourceLatency(lastLatencyMs);
    return {
      level: 'degraded',
      latencyText,
      statusHint: t('sources.healthSlow', { latency: latencyText }, locale)
    };
  }

  return {
    level: 'healthy',
    ...(hasValidLatency ? { latencyText: formatSourceLatency(lastLatencyMs) } : {})
  };
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function readCustomSourceCache(): Record<string, CachedCustomSourceData> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_SOURCE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, CachedCustomSourceData>;
  } catch {
    return {};
  }
}

function compactAppsForCache(apps: AppEntry[], maxNotesLen: number): AppEntry[] {
  return apps.map((app) => ({
    ...app,
    ...(typeof app.releaseNotes === 'string' && app.releaseNotes.length > maxNotesLen
      ? { releaseNotes: `${app.releaseNotes.slice(0, maxNotesLen).trim()}...` }
      : {})
  }));
}

export function saveCustomSourceCacheEntry(
  sourceId: string,
  data: CachedCustomSourceData
): void {
  if (!isBrowser() || !sourceId) return;
  const cache = readCustomSourceCache();
  cache[sourceId] = {
    sourceName: data.sourceName,
    ...(data.sourceIconUrl ? { sourceIconUrl: data.sourceIconUrl } : {}),
    ...(data.tintColor ? { tintColor: data.tintColor } : {}),
    apps: data.apps,
    lastRefreshedAt: data.lastRefreshedAt,
    ...(data.lastStatus ? { lastStatus: data.lastStatus } : {}),
    ...(typeof data.lastLatencyMs === 'number' && Number.isFinite(data.lastLatencyMs)
      ? { lastLatencyMs: Math.max(0, Math.round(data.lastLatencyMs)) }
      : {}),
    ...(data.lastStatus === 'error' && data.lastError ? { lastError: data.lastError } : {}),
    ...(data.lastStatus === 'error' && typeof data.lastErrorAt === 'number'
      ? { lastErrorAt: data.lastErrorAt }
      : {})
  };
  try {
    window.localStorage.setItem(CUSTOM_SOURCE_CACHE_KEY, JSON.stringify(cache));
    return;
  } catch {
    // Quota fallback 1: trim releaseNotes to 400 chars
  }
  try {
    const trimmedCache: Record<string, CachedCustomSourceData> = {};
    for (const [k, v] of Object.entries(cache)) {
      trimmedCache[k] = { ...v, apps: compactAppsForCache(v.apps, 400) };
    }
    window.localStorage.setItem(CUSTOM_SOURCE_CACHE_KEY, JSON.stringify(trimmedCache));
    return;
  } catch {
    // Quota fallback 2: drop releaseNotes completely
  }
  try {
    const leanCache: Record<string, CachedCustomSourceData> = {};
    for (const [k, v] of Object.entries(cache)) {
      leanCache[k] = {
        ...v,
        apps: v.apps.map(({ releaseNotes: _rn, ...rest }) => rest)
      };
    }
    window.localStorage.setItem(CUSTOM_SOURCE_CACHE_KEY, JSON.stringify(leanCache));
    return;
  } catch {
    // Quota fallback 3: evict other sources and keep only the current lean entry
  }
  try {
    const singleLean: Record<string, CachedCustomSourceData> = {
      [sourceId]: {
        ...cache[sourceId],
        apps: cache[sourceId].apps.map(({ releaseNotes: _rn, ...rest }) => rest)
      }
    };
    window.localStorage.setItem(CUSTOM_SOURCE_CACHE_KEY, JSON.stringify(singleLean));
  } catch {
    // Final fallback: clear custom source cache so favorites/prefs are never starved
    try {
      window.localStorage.removeItem(CUSTOM_SOURCE_CACHE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
}

export function recordCustomSourceFetchFailure(
  sourceId: string,
  errorMsg: string,
  nowMs = Date.now()
): CachedCustomSourceData | null {
  if (!isBrowser() || !sourceId) return null;
  const cache = readCustomSourceCache();
  const existing = cache[sourceId];
  if (!existing || !Array.isArray(existing.apps)) return null;
  const updated: CachedCustomSourceData = {
    ...existing,
    lastStatus: 'error',
    lastError: errorMsg,
    lastErrorAt: nowMs
  };
  saveCustomSourceCacheEntry(sourceId, updated);
  return updated;
}

export function removeCustomSourceCacheEntry(sourceId: string): void {
  if (!isBrowser() || !sourceId) return;
  try {
    const cache = readCustomSourceCache();
    if (!(sourceId in cache)) return;
    delete cache[sourceId];
    window.localStorage.setItem(CUSTOM_SOURCE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage errors
  }
}

/** Prune orphaned custom source cache entries whose IDs are no longer in the active source list. */
export function pruneCustomSourceCache(keepSourceIds: ReadonlySet<string>): void {
  if (!isBrowser()) return;
  try {
    if (keepSourceIds.size === 0) {
      window.localStorage.removeItem(CUSTOM_SOURCE_CACHE_KEY);
      return;
    }
    const cache = readCustomSourceCache();
    let changed = false;
    for (const key of Object.keys(cache)) {
      if (!keepSourceIds.has(key)) {
        delete cache[key];
        changed = true;
      }
    }
    if (changed) {
      window.localStorage.setItem(CUSTOM_SOURCE_CACHE_KEY, JSON.stringify(cache));
    }
  } catch {
    // Ignore storage errors
  }
}

function readActiveCustomSourceIds(): Set<string> {
  const ids = new Set<string>();
  if (!isBrowser()) return ids;
  try {
    const raw = window.localStorage.getItem(CUSTOM_SOURCES_STORAGE_KEY);
    if (!raw) return ids;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return ids;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (obj.kind === 'telegram') continue;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const url = typeof obj.url === 'string' ? obj.url.trim() : '';
      if (!id || !url) continue;
      try {
        const host = new URL(url).hostname.toLowerCase();
        if (host === 't.me' || host === 'telegram.me' || host === 'telegram.dog') continue;
      } catch {
        continue;
      }
      ids.add(id);
    }
  } catch {
    // Ignore malformed JSON
  }
  return ids;
}

export function isCustomSourceStale(
  entry?: CachedCustomSourceData,
  now = Date.now()
): boolean {
  if (!entry || !Array.isArray(entry.apps)) return true;
  if (typeof entry.lastRefreshedAt !== 'number' || entry.lastRefreshedAt <= 0) return true;
  return now - entry.lastRefreshedAt >= CUSTOM_SOURCE_STALE_MS;
}

/** Build a lookup map of active cached custom source apps (both iOS and Android) keyed by canonicalId. */
export function buildCustomSourceAppMap(
  activeSourceIds?: ReadonlySet<string>
): Record<string, AppEntry> {
  const keepIds = activeSourceIds ?? readActiveCustomSourceIds();
  if (keepIds.size === 0) return {};
  const cache = readCustomSourceCache();
  const map: Record<string, AppEntry> = {};
  for (const [sourceId, entry] of Object.entries(cache)) {
    if (!keepIds.has(sourceId) || !entry || !Array.isArray(entry.apps)) continue;
    for (const app of entry.apps) {
      if (!app?.canonicalId) continue;
      const existing = map[app.canonicalId];
      if (!existing) {
        map[app.canonicalId] = app;
        continue;
      }
      const prevTime = Date.parse(existing.versionDate || existing.updatedAt || '');
      const nextTime = Date.parse(app.versionDate || app.updatedAt || '');
      if (Number.isFinite(nextTime) && (!Number.isFinite(prevTime) || nextTime > prevTime)) {
        map[app.canonicalId] = app;
      }
    }
  }
  return map;
}
