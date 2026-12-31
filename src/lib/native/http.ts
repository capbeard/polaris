import { CapacitorHttp } from '@capacitor/core';
import {
  TRANSIENT_RETRY_DELAY_MS,
  extractDataUpdatedAt,
  isDocumentHidden,
  isTransientNetworkError,
  readCachedJson,
  reportNetworkOnline,
  reportOfflineCacheHit,
  saveCachedJson,
  sleepMs
} from './offlineCache';

const DEFAULT_REMOTE_DATA_BASE = 'https://polarishub.app/data';

export function getRemoteDataBaseUrl(): string {
  const raw =
    import.meta.env.PUBLIC_NATIVE_DATA_BASE_URL ||
    import.meta.env.PUBLIC_DATA_BASE_URL ||
    DEFAULT_REMOTE_DATA_BASE;
  const trimmed = String(raw).trim().replace(/\/+$/, '');
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  return DEFAULT_REMOTE_DATA_BASE;
}

async function fetchBundledJsonFallback<T>(cleanPath: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`/data/${cleanPath}`, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`内置快照读取失败（HTTP ${res.status}）`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 原生壳数据拉取（Network-First + IndexedDB 缓存兜底 + 随包快照末级兜底）：
 * - 在线成功：写入 IndexedDB 并带 fetchedAt 时间戳，消除离线提示；
 * - 离线/失败：优先返回最近一次 IndexedDB 缓存并展示缓存时间戳；无缓存时读随包 /data/* 快照。
 */
export async function nativeFetchJson<T>(
  relativePath: string,
  opts?: {
    timeoutMs?: number;
    bypassCache?: boolean;
    retryDelayMs?: number;
    onCacheFallback?: () => void;
  }
): Promise<T> {
  const timeoutMs = opts?.timeoutMs ?? 8000;
  const retryDelayMs = opts?.retryDelayMs ?? TRANSIENT_RETRY_DELAY_MS;
  const cleanPath = relativePath.replace(/^\/+/, '');
  const remoteBase = getRemoteDataBaseUrl();
  const url = opts?.bypassCache
    ? `${remoteBase}/${cleanPath}?t=${Date.now()}`
    : `${remoteBase}/${cleanPath}`;

  const runAttempt = async (): Promise<T> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('当前处于离线状态');
    }
    const res = await CapacitorHttp.get({
      url,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      headers: {
        Accept: 'application/json',
        ...(opts?.bypassCache ? { 'Cache-Control': 'no-cache' } : {})
      }
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`数据请求失败（HTTP ${res.status}）`);
    }
    return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T;
  };

  try {
    let parsed: T;
    try {
      parsed = await runAttempt();
    } catch (firstErr) {
      const canRetry =
        !isDocumentHidden() &&
        isTransientNetworkError(firstErr) &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);
      if (!canRetry) throw firstErr;
      await sleepMs(retryDelayMs);
      if (isDocumentHidden()) throw firstErr;
      parsed = await runAttempt();
    }
    void saveCachedJson(cleanPath, parsed);
    reportNetworkOnline();
    return parsed;
  } catch (remoteErr) {
    const hidden = isDocumentHidden();
    const reason =
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'offline'
        : 'network-error';
    const cached = await readCachedJson<T>(cleanPath);
    if (cached) {
      opts?.onCacheFallback?.();
      if (!hidden) {
        reportOfflineCacheHit(cached.fetchedAt || cached.dataUpdatedAt, reason);
      }
      return cached.data;
    }
    try {
      const bundled = await fetchBundledJsonFallback<T>(cleanPath, Math.min(timeoutMs, 4000));
      opts?.onCacheFallback?.();
      if (!hidden) {
        reportOfflineCacheHit(extractDataUpdatedAt(bundled), 'bundled-snapshot');
      }
      return bundled;
    } catch {
      throw remoteErr instanceof Error ? remoteErr : new Error('数据加载失败');
    }
  }
}
