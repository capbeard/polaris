import { compareVersions, isPrereleaseVersion } from '@/lib/mirror';
import { getEffectiveGitHubToken } from '@/lib/storage';
import { sanitizeHttpsUrl } from '@/lib/url';
import { APP_VERSION } from '@/lib/version';
import { isNativeApp } from './platform';

export const APP_UPDATE_STORAGE_KEY = 'polaris:app-update-check:v1';
export const APP_UPDATE_EVENT = 'polaris:app-update-state';
export const APP_UPDATE_COOLDOWN_MS = 12 * 60 * 60 * 1000;

const LATEST_RELEASE_API = 'https://api.github.com/repos/capbeard/polaris/releases/latest';
const FALLBACK_RELEASE_URL = 'https://github.com/capbeard/polaris/releases/latest';

export interface AppUpdateState {
  checkedAt: number;
  etag?: string;
  latestVersion?: string;
  releaseUrl?: string;
  hasUpdate: boolean;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function normalizeReleaseVersion(rawTag?: string): string | undefined {
  if (typeof rawTag !== 'string') return undefined;
  const cleaned = rawTag.trim().replace(/^ipa-v/i, '').replace(/^v/i, '');
  return cleaned || undefined;
}

function evaluateHasUpdate(latestVersion?: string): boolean {
  if (!latestVersion || isPrereleaseVersion(latestVersion)) return false;
  return compareVersions(APP_VERSION, latestVersion) === 'update';
}

function emitUpdateState(state: AppUpdateState | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<AppUpdateState | null>(APP_UPDATE_EVENT, { detail: state }));
  } catch {
    // ignore
  }
}

export function getCachedAppUpdateState(): AppUpdateState | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(APP_UPDATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppUpdateState>;
    if (!parsed || typeof parsed !== 'object') return null;
    const latestVersion =
      typeof parsed.latestVersion === 'string' && parsed.latestVersion.trim()
        ? parsed.latestVersion.trim()
        : undefined;
    const releaseUrl = sanitizeHttpsUrl(parsed.releaseUrl) || FALLBACK_RELEASE_URL;
    return {
      checkedAt: typeof parsed.checkedAt === 'number' && Number.isFinite(parsed.checkedAt) ? parsed.checkedAt : 0,
      ...(typeof parsed.etag === 'string' && parsed.etag ? { etag: parsed.etag } : {}),
      ...(latestVersion ? { latestVersion } : {}),
      releaseUrl,
      hasUpdate: evaluateHasUpdate(latestVersion)
    };
  } catch {
    return null;
  }
}

function saveAppUpdateState(state: AppUpdateState): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(APP_UPDATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

/**
 * 原生 IPA 客户端静默检查 GitHub 最新正式 Release（12h 冷却 + ETag 省配额）。
 * 纯 Web / Safari PWA 环境在非强制模式下直接跳过，绝不弹出打断式弹窗。
 */
export async function checkNativeAppUpdate(opts?: { force?: boolean }): Promise<AppUpdateState | null> {
  const force = Boolean(opts?.force);
  if (!force && !isNativeApp()) return null;

  const cached = getCachedAppUpdateState();
  const now = Date.now();
  if (!force && cached && cached.checkedAt > 0 && now - cached.checkedAt < APP_UPDATE_COOLDOWN_MS) {
    emitUpdateState(cached);
    return cached;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json'
    };
    if (cached?.etag && !force) {
      headers['If-None-Match'] = cached.etag;
    }
    const token = getEffectiveGitHubToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(LATEST_RELEASE_API, {
      signal: controller.signal,
      headers
    });

    if (res.status === 304 && cached) {
      const next: AppUpdateState = {
        ...cached,
        checkedAt: now,
        hasUpdate: evaluateHasUpdate(cached.latestVersion)
      };
      saveAppUpdateState(next);
      emitUpdateState(next);
      return next;
    }

    if (!res.ok) {
      return cached;
    }

    const etag = res.headers.get('ETag') || res.headers.get('etag') || cached?.etag;
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      draft?: boolean;
      prerelease?: boolean;
    };

    if (data.draft || data.prerelease) {
      const next: AppUpdateState = {
        checkedAt: now,
        ...(etag ? { etag } : {}),
        ...(cached?.latestVersion ? { latestVersion: cached.latestVersion } : {}),
        releaseUrl: cached?.releaseUrl || FALLBACK_RELEASE_URL,
        hasUpdate: evaluateHasUpdate(cached?.latestVersion)
      };
      saveAppUpdateState(next);
      emitUpdateState(next);
      return next;
    }

    const latestVersion = normalizeReleaseVersion(data.tag_name);
    const releaseUrl = sanitizeHttpsUrl(data.html_url) || FALLBACK_RELEASE_URL;
    const next: AppUpdateState = {
      checkedAt: now,
      ...(etag ? { etag } : {}),
      ...(latestVersion ? { latestVersion } : {}),
      releaseUrl,
      hasUpdate: evaluateHasUpdate(latestVersion)
    };
    saveAppUpdateState(next);
    emitUpdateState(next);
    return next;
  } catch {
    return cached;
  } finally {
    clearTimeout(timer);
  }
}
