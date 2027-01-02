import type { AppEntry, ResolvedLocale } from '@/types/contract';
import { t } from './i18n';

const CUSTOM_SOURCE_CACHE_KEY = 'polaris:custom-source-cache:v1';
const CUSTOM_SOURCES_STORAGE_KEY = 'polaris:custom-sources:v3';
const IDB_DB_NAME = 'polaris-custom-source-cache';
const IDB_DB_VERSION = 1;
const IDB_STORE_NAME = 'sources';

export const CUSTOM_SOURCE_CACHE_UPDATED_EVENT = 'polaris:custom-source-cache-updated';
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

interface StoredCustomSourceRecord extends CachedCustomSourceData {
  sourceId: string;
}

// Synchronous in-memory primary cache layer (avoids 5MB localStorage quota eviction)
const memoryCache = new Map<string, CachedCustomSourceData>();
const sessionMutatedIds = new Set<string>();
let sessionPrunedKeepIds: Set<string> | null = null;
let hydrated = false;
let hydratePromise: Promise<Record<string, CachedCustomSourceData>> | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;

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
  return typeof window !== 'undefined';
}

function getSafeLocalStorage(): Storage | null {
  if (!isBrowser()) return null;
  try {
    return typeof window.localStorage !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function getSafeIndexedDB(): IDBFactory | null {
  if (!isBrowser()) return null;
  try {
    const idb =
      (window as Window & { indexedDB?: IDBFactory }).indexedDB ??
      (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
    return idb && typeof idb.open === 'function' ? idb : null;
  } catch {
    return null;
  }
}

function emitCacheUpdated(): void {
  if (!isBrowser() || typeof window.dispatchEvent !== 'function') return;
  try {
    const event =
      typeof CustomEvent === 'function'
        ? new CustomEvent(CUSTOM_SOURCE_CACHE_UPDATED_EVENT)
        : new Event(CUSTOM_SOURCE_CACHE_UPDATED_EVENT);
    window.dispatchEvent(event);
  } catch {
    // Ignore event dispatch errors
  }
}

function normalizeCacheEntry(data: CachedCustomSourceData): CachedCustomSourceData {
  return {
    sourceName: data.sourceName,
    ...(data.sourceIconUrl ? { sourceIconUrl: data.sourceIconUrl } : {}),
    ...(data.tintColor ? { tintColor: data.tintColor } : {}),
    apps: Array.isArray(data.apps) ? data.apps : [],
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
}

function isValidCacheEntry(value: unknown): value is CachedCustomSourceData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return typeof obj.sourceName === 'string' && Array.isArray(obj.apps);
}

function snapshotMemoryCache(): Record<string, CachedCustomSourceData> {
  const result: Record<string, CachedCustomSourceData> = {};
  for (const [sourceId, entry] of memoryCache.entries()) {
    result[sourceId] = entry;
  }
  return result;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const idb = getSafeIndexedDB();
  if (!idb) return Promise.resolve(null);

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = idb.open(IDB_DB_NAME, IDB_DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
            db.createObjectStore(IDB_STORE_NAME, { keyPath: 'sourceId' });
          }
        } catch {
          // Ignore upgrade errors; onerror/onsuccess will handle fallback
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // Ignore close errors
          }
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbReadAll(): Promise<Record<string, CachedCustomSourceData>> {
  const db = await openCacheDb();
  if (!db) return {};
  return new Promise<Record<string, CachedCustomSourceData>>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = Array.isArray(req.result) ? req.result : [];
        const out: Record<string, CachedCustomSourceData> = {};
        for (const rec of records) {
          if (!rec || typeof rec !== 'object') continue;
          const record = rec as StoredCustomSourceRecord;
          if (typeof record.sourceId !== 'string' || !record.sourceId) continue;
          if (!isValidCacheEntry(record)) continue;
          const { sourceId, ...rest } = record;
          out[sourceId] = normalizeCacheEntry(rest);
        }
        resolve(out);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

async function idbPutEntries(entries: Array<[string, CachedCustomSourceData]>): Promise<boolean> {
  if (entries.length === 0) return true;
  const db = await openCacheDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      for (const [sourceId, entry] of entries) {
        const record: StoredCustomSourceRecord = { sourceId, ...entry };
        store.put(record);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDeleteEntry(sourceId: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).delete(sourceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbPruneEntries(keepSourceIds: ReadonlySet<string>): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      if (keepSourceIds.size === 0) {
        store.clear();
      } else {
        const keysReq = store.getAllKeys();
        keysReq.onsuccess = () => {
          const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
          for (const key of keys) {
            if (typeof key === 'string' && !keepSourceIds.has(key)) {
              store.delete(key);
            }
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function readLegacyLocalStorageCache(): Record<string, CachedCustomSourceData> | null {
  const ls = getSafeLocalStorage();
  if (!ls) return null;
  try {
    const raw = ls.getItem(CUSTOM_SOURCE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, CachedCustomSourceData> = {};
    for (const [sourceId, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!sourceId || !isValidCacheEntry(val)) continue;
      out[sourceId] = normalizeCacheEntry(val);
    }
    return out;
  } catch {
    return null;
  }
}

function removeLegacyLocalStorageCache(): void {
  const ls = getSafeLocalStorage();
  if (!ls) return;
  try {
    ls.removeItem(CUSTOM_SOURCE_CACHE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

/**
 * Idempotently hydrate the in-memory cache from IndexedDB and perform a one-time
 * migration of any legacy localStorage cache (`polaris:custom-source-cache:v1`).
 * Silently degrades to memory-only when IndexedDB is unavailable or denied.
 */
export function hydrateCustomSourceCache(): Promise<Record<string, CachedCustomSourceData>> {
  if (!isBrowser()) return Promise.resolve({});
  if (hydrated) return Promise.resolve(snapshotMemoryCache());
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const idbEntries = await idbReadAll();
      const legacyEntries = readLegacyLocalStorageCache();
      const merged: Record<string, CachedCustomSourceData> = { ...idbEntries };
      const toMigrate: Array<[string, CachedCustomSourceData]> = [];

      if (legacyEntries) {
        for (const [sourceId, entry] of Object.entries(legacyEntries)) {
          const existing = merged[sourceId];
          const existingTs = existing?.lastRefreshedAt ?? 0;
          const legacyTs = entry.lastRefreshedAt ?? 0;
          if (!existing || legacyTs > existingTs) {
            merged[sourceId] = entry;
            toMigrate.push([sourceId, entry]);
          }
        }
        if (toMigrate.length > 0) {
          await idbPutEntries(toMigrate);
        }
        removeLegacyLocalStorageCache();
      }

      let changed = false;
      for (const [sourceId, entry] of Object.entries(merged)) {
        if (sessionMutatedIds.has(sourceId)) continue;
        if (sessionPrunedKeepIds !== null && !sessionPrunedKeepIds.has(sourceId)) continue;
        if (!memoryCache.has(sourceId)) {
          memoryCache.set(sourceId, entry);
          changed = true;
        }
      }

      hydrated = true;
      if (changed) {
        emitCacheUpdated();
      }
    } catch {
      hydrated = true;
    } finally {
      hydratePromise = null;
    }
    return snapshotMemoryCache();
  })();

  return hydratePromise;
}

/** Reset in-memory cache and hydration state (intended for unit tests). */
export function resetCustomSourceCacheForTesting(): void {
  memoryCache.clear();
  sessionMutatedIds.clear();
  sessionPrunedKeepIds = null;
  hydrated = false;
  hydratePromise = null;
  const existingDbPromise = dbPromise;
  dbPromise = null;
  if (existingDbPromise) {
    void existingDbPromise.then((db) => {
      try {
        db?.close();
      } catch {
        // Ignore close errors
      }
    });
  }
}

export function readCustomSourceCache(): Record<string, CachedCustomSourceData> {
  if (!isBrowser()) return {};
  return snapshotMemoryCache();
}

export function saveCustomSourceCacheEntry(
  sourceId: string,
  data: CachedCustomSourceData
): void {
  if (!isBrowser() || !sourceId) return;
  const normalized = normalizeCacheEntry(data);
  memoryCache.set(sourceId, normalized);
  sessionMutatedIds.add(sourceId);
  emitCacheUpdated();
  void idbPutEntries([[sourceId, normalized]]);
}

export function recordCustomSourceFetchFailure(
  sourceId: string,
  errorMsg: string,
  nowMs = Date.now()
): CachedCustomSourceData | null {
  if (!isBrowser() || !sourceId) return null;
  const existing = memoryCache.get(sourceId);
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
  const existed = memoryCache.delete(sourceId);
  sessionMutatedIds.add(sourceId);
  if (existed) {
    emitCacheUpdated();
  }
  void idbDeleteEntry(sourceId);
}

/** Prune orphaned custom source cache entries whose IDs are no longer in the active source list. */
export function pruneCustomSourceCache(keepSourceIds: ReadonlySet<string>): void {
  if (!isBrowser()) return;
  const keepSnapshot = new Set(keepSourceIds);
  sessionPrunedKeepIds = keepSnapshot;
  let changed = false;
  if (keepSnapshot.size === 0) {
    if (memoryCache.size > 0) {
      memoryCache.clear();
      changed = true;
    }
  } else {
    for (const key of Array.from(memoryCache.keys())) {
      if (!keepSnapshot.has(key)) {
        memoryCache.delete(key);
        sessionMutatedIds.add(key);
        changed = true;
      }
    }
  }
  if (changed) {
    emitCacheUpdated();
  }
  void idbPruneEntries(keepSnapshot);
}

function readActiveCustomSourceIds(): Set<string> {
  const ids = new Set<string>();
  const ls = getSafeLocalStorage();
  if (!ls) return ids;
  try {
    const raw = ls.getItem(CUSTOM_SOURCES_STORAGE_KEY);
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
