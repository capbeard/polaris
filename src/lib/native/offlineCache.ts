const DB_NAME = 'polaris-offline-cache-v1';
const LEGACY_DB_NAME = 'nw-offline-cache-v1';
const STORE_NAME = 'json';
const DB_VERSION = 1;

export const NETWORK_STATE_EVENT = 'polaris:network-state';
export const TRANSIENT_RETRY_DELAY_MS = 700;
let legacyDbDeleted = false;

export type OfflineReason = 'offline' | 'network-error' | 'bundled-snapshot';

/** 判断页面是否处于后台（iOS 切后台时会取消在途请求，不应触发断网误报） */
export function isDocumentHidden(
  doc?: Pick<Document, 'hidden' | 'visibilityState'> | null
): boolean {
  const target = doc !== undefined ? doc : typeof document !== 'undefined' ? document : null;
  if (!target) return false;
  return target.hidden === true || target.visibilityState === 'hidden';
}

/** 判断错误是否属于前后台切换/刚唤醒/4G 短暂抖动导致的瞬时网络异常（可静默重试 1 次） */
export function isTransientNetworkError(err: unknown, isOffline?: boolean): boolean {
  const offline =
    isOffline !== undefined
      ? isOffline
      : typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline || !err) return false;

  const name =
    typeof err === 'object' && 'name' in err && typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  const message =
    typeof err === 'string'
      ? err
      : typeof err === 'object' &&
          'message' in err &&
          typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';

  // 服务端明确的 HTTP 状态码错误（如 404/503）不视作瞬时传输抖动
  if (/\bHTTP\s+\d{3}\b/i.test(message) || /内置快照/.test(message)) {
    return false;
  }
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  if (err instanceof TypeError) return true;
  return /(?:abort|cancel|timed?\s*out|timeout|network|load failed|failed to fetch|connection\s*(?:lost|reset|closed|refused|aborted)|socket|econn|etimedout|enotfound|nsurlerror|offline|cannot connect|could not connect|cannot find host)/i.test(
    message
  );
}

export function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface CachedJsonRecord<T = unknown> {
  key: string;
  fetchedAt: string;
  dataUpdatedAt?: string;
  data: T;
}

export interface OfflineBannerState {
  isUsingCache: boolean;
  cachedAt: string | null;
  reason: OfflineReason | null;
}

const memoryFallback = new Map<string, CachedJsonRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let currentState: OfflineBannerState = {
  isUsingCache: false,
  cachedAt: null,
  reason: null
};

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!legacyDbDeleted) {
    legacyDbDeleted = true;
    try {
      window.indexedDB.deleteDatabase(LEGACY_DB_NAME);
    } catch {
      // ignore
    }
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function emitNetworkState(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OfflineBannerState>(NETWORK_STATE_EVENT, { detail: { ...currentState } })
  );
}

export function extractDataUpdatedAt(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const obj = data as { generatedAt?: unknown; updatedAt?: unknown };
  if (typeof obj.generatedAt === 'string' && obj.generatedAt.trim()) return obj.generatedAt.trim();
  if (typeof obj.updatedAt === 'string' && obj.updatedAt.trim()) return obj.updatedAt.trim();
  return undefined;
}

export async function saveCachedJson(key: string, data: unknown): Promise<void> {
  const cleanKey = key.trim();
  if (!cleanKey) return;
  const record: CachedJsonRecord = {
    key: cleanKey,
    fetchedAt: new Date().toISOString(),
    dataUpdatedAt: extractDataUpdatedAt(data),
    data
  };
  memoryFallback.set(cleanKey, record);

  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function readCachedJson<T>(key: string): Promise<CachedJsonRecord<T> | null> {
  const cleanKey = key.trim();
  if (!cleanKey) return null;

  const db = await openCacheDb();
  if (db) {
    const fromDb = await new Promise<CachedJsonRecord<T> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(cleanKey);
        req.onsuccess = () => resolve((req.result as CachedJsonRecord<T>) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (fromDb) return fromDb;
  }

  return (memoryFallback.get(cleanKey) as CachedJsonRecord<T> | undefined) || null;
}

export function formatCacheTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getOfflineBannerState(): OfflineBannerState {
  return { ...currentState };
}

export function reportNetworkOnline(): void {
  if (!currentState.isUsingCache && !currentState.cachedAt && !currentState.reason) return;
  currentState = { isUsingCache: false, cachedAt: null, reason: null };
  emitNetworkState();
}

export function reportOfflineCacheHit(
  cachedAt: string | undefined | null,
  reason: OfflineReason
): void {
  if (isDocumentHidden()) return;
  const nextAt = cachedAt || currentState.cachedAt || null;
  if (
    currentState.isUsingCache &&
    currentState.reason === reason &&
    currentState.cachedAt === nextAt
  ) {
    return;
  }
  currentState = {
    isUsingCache: true,
    cachedAt: nextAt,
    reason
  };
  emitNetworkState();
}
