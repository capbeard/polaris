import type {
  AppCollection,
  AppEntry,
  AppsResponse,
  Channel,
  CollectionsConfig,
  ResolvedLocale,
  SiteConfig,
  SupportedPlatform
} from '@/types/contract';
import { classifyAppCategory } from './classify';
import { enforceChannelVersionSafety } from './githubReleases';
import { t } from './i18n';
import { nativeFetchJson } from './native/http';
import {
  TRANSIENT_RETRY_DELAY_MS,
  isDocumentHidden,
  isTransientNetworkError,
  readCachedJson,
  reportNetworkOnline,
  reportOfflineCacheHit,
  saveCachedJson,
  sleepMs
} from './native/offlineCache';
import { isNativeApp } from './native/platform';
import { notifyCatalogLoadedForPersonalAltSource } from './personalAltSource';
import { computeRadarScore, type RadarScoreOptions } from './radar';
import { sanitizeHttpsUrl, sanitizeTelegramUrl } from './url';
import { APP_VERSION } from './version';

const VALID_SUPPORTED_PLATFORMS = new Set<SupportedPlatform>([
  'ios',
  'android',
  'macos',
  'windows',
  'linux'
]);

const DEFAULT_SITE_CONFIG: SiteConfig = {
  version: 3,
  brandLeft: 'Polaris',
  brandRight: '',
  slogan: '开源应用与侧载雷达',
  curatorName: 'capbeard',
  appVersion: APP_VERSION,
  siteUrl: 'https://polarishub.app',
  repoUrl: 'https://github.com/capbeard/polaris',
  telegramChannelUrl: 'https://t.me/polaris_ipa',
  telegramFeedbackUrl: '',
  telegramGroupUrl: 'https://t.me/polaris_ipa_chat',
  telegramNote: '',
  telegramBotUsername: '',
  telegramBotNote: '',
  mirrors: [
    { id: 'ghproxy', name: 'GHProxy 镜像', prefix: 'https://gh-proxy.com/' },
    { id: 'ghproxy-hk', name: 'GHProxy 香港', prefix: 'https://hk.gh-proxy.org/' },
    { id: 'ghproxy-edgeone', name: 'GHProxy EdgeOne', prefix: 'https://edgeone.gh-proxy.org/' },
    { id: 'gh-nxnow', name: 'NXNow 镜像', prefix: 'https://gh.nxnow.top/' }
  ],
  onboardingRecs: {
    iosCert: []
  },
  presetSources: [
    {
      id: 'preset-altgallery',
      name: 'AltGallery 开源合集',
      url: 'https://raw.githubusercontent.com/bebound/AltGallery/master/all-apps.json',
      platform: 'ios',
      summary: '社区公开维护的 AltSource 开源应用聚合源',
      summaryEn: 'Community-maintained AltSource directory of open-source iOS apps'
    },
    {
      id: 'preset-sidestore-community',
      name: 'SideStore 社区公开源',
      url: 'https://community-apps.sidestore.io/sidecommunity.json',
      platform: 'ios',
      summary: 'SideStore 官方维护的社区开源应用聚合源',
      summaryEn: 'Official SideStore community repository of open-source iOS apps'
    },
    {
      id: 'preset-altstore-official',
      name: 'AltStore 官方公开源',
      url: 'https://cdn.altstore.io/file/altstore/apps.json',
      platform: 'ios',
      summary: 'AltStore 官方发布的标杆应用源（Delta / Clip 等）',
      summaryEn: 'Official AltStore source featuring Delta, Clip, and flagship apps'
    }
  ],
  aboutText:
    '发现高质量开源与侧载应用，一站式直链获取、多工具转签、软件源管理与一键收藏追更。',
  termsSummary:
    '本站仅索引公开开源项目与外链，不托管安装包本体，不提供盗版或侵权软件；所有外部文件均由原作者或第三方源提供，请在使用前自行判断与核验。',
  privacySummary:
    '本站为纯静态前端架构，你的收藏、软件源与偏好仅保存在当前浏览器的 localStorage 中。',
  analytics: { cfBeaconToken: '' }
};

/** Base URL for runtime JSON datasets. */
export function getDataBaseUrl(): string {
  const raw = import.meta.env?.PUBLIC_DATA_BASE_URL || '/data';
  return raw.replace(/\/+$/, '');
}

const MEMORY_CACHE_TTL_MS = 60_000;
const dataMemoryCache = new Map<string, { data: unknown; expiresAt: number }>();
const inFlightRequests = new Map<string, Promise<unknown>>();

/** 清理同页短时内存缓存与在途请求记录（用于单测隔离或强制复位） */
export function clearDataMemoryCache(): void {
  dataMemoryCache.clear();
  inFlightRequests.clear();
}

/** Fetch JSON with AbortController timeout, in-flight dedup, and short-lived memory cache. */
export async function fetchJsonWithTimeout<T>(
  relativePath: string,
  opts?: { timeoutMs?: number; bypassCache?: boolean; retryDelayMs?: number }
): Promise<T> {
  const timeoutMs = opts?.timeoutMs ?? 8000;
  const retryDelayMs = opts?.retryDelayMs ?? TRANSIENT_RETRY_DELAY_MS;
  const cleanPath = relativePath.replace(/^\/+/, '');
  const bypassCache = opts?.bypassCache === true;

  if (!bypassCache) {
    const cachedMem = dataMemoryCache.get(cleanPath);
    if (cachedMem) {
      if (cachedMem.expiresAt > Date.now()) {
        return cachedMem.data as T;
      }
      dataMemoryCache.delete(cleanPath);
    }
    const pending = inFlightRequests.get(cleanPath);
    if (pending) {
      return pending as Promise<T>;
    }
  }

  const task: Promise<T> = (async () => {
    if (isNativeApp()) {
      let usedFallback = false;
      const data = await nativeFetchJson<T>(cleanPath, {
        ...opts,
        onCacheFallback: () => {
          usedFallback = true;
        }
      });
      if (!usedFallback) {
        dataMemoryCache.set(cleanPath, { data, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS });
      }
      return data;
    }
    const base = `${getDataBaseUrl()}/${cleanPath}`;
    const url = bypassCache ? `${base}?t=${Date.now()}` : base;

    const runWebAttempt = async (): Promise<T> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new Error(t('data.errOffline'));
        }
        const res = await fetch(url, {
          signal: controller.signal,
          cache: bypassCache ? 'no-store' : 'default'
        });
        if (!res.ok) {
          throw new Error(t('data.errHttp', { status: res.status }));
        }
        return (await res.json()) as T;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let parsed: T;
      try {
        parsed = await runWebAttempt();
      } catch (firstErr) {
        const canRetry =
          !isDocumentHidden() &&
          isTransientNetworkError(firstErr) &&
          (typeof navigator === 'undefined' || navigator.onLine !== false);
        if (!canRetry) throw firstErr;
        await sleepMs(retryDelayMs);
        if (isDocumentHidden()) throw firstErr;
        parsed = await runWebAttempt();
      }
      dataMemoryCache.set(cleanPath, {
        data: parsed,
        expiresAt: Date.now() + MEMORY_CACHE_TTL_MS
      });
      void saveCachedJson(cleanPath, parsed);
      reportNetworkOnline();
      return parsed;
    } catch (err) {
      const hidden = isDocumentHidden();
      const reason =
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'offline'
          : 'network-error';
      const cached = await readCachedJson<T>(cleanPath);
      if (cached) {
        if (!hidden) {
          reportOfflineCacheHit(cached.fetchedAt || cached.dataUpdatedAt, reason);
        }
        return cached.data;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error(t('data.errTimeout'));
      }
      throw err instanceof Error ? err : new Error(t('data.errLoadFailed'));
    }
  })();

  inFlightRequests.set(cleanPath, task);
  try {
    return await task;
  } finally {
    if (inFlightRequests.get(cleanPath) === task) {
      inFlightRequests.delete(cleanPath);
    }
  }
}

export const SUPPORTED_SCHEMA_VERSION = 1;
export const SCHEMA_INCOMPATIBLE_EVENT = 'polaris:schema-incompatible';

function isSemverGreater(a: string, b: string): boolean {
  const parse = (v: string) =>
    String(v || '')
      .trim()
      .replace(/^v/i, '')
      .split(/[+-]/)[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    if ((pa[i] || 0) > (pb[i] || 0)) return true;
    if ((pa[i] || 0) < (pb[i] || 0)) return false;
  }
  return false;
}

/**
 * 容错契约校验：
 * - 缺 schemaVersion（历史文件）视为兼容 1，未知字段自动忽略；
 * - 若 schemaVersion > SUPPORTED_SCHEMA_VERSION 或 minAppVersion > 当前客户端版本，
 *   派发非阻塞更新提示事件（polaris:schema-incompatible），绝不白屏崩溃。
 */
export function checkContractCompatibility(data: unknown, label: string): void {
  if (!data || typeof data !== 'object' || typeof window === 'undefined') return;
  const obj = data as { schemaVersion?: unknown; minAppVersion?: unknown };
  const remoteSchema =
    typeof obj.schemaVersion === 'number' && Number.isFinite(obj.schemaVersion)
      ? obj.schemaVersion
      : SUPPORTED_SCHEMA_VERSION;
  const minAppVersion = typeof obj.minAppVersion === 'string' ? obj.minAppVersion.trim() : '';
  const currentAppVersion =
    (typeof document !== 'undefined' ? document.body?.getAttribute('data-app-version') : null) ||
    DEFAULT_SITE_CONFIG.appVersion;

  if (remoteSchema > SUPPORTED_SCHEMA_VERSION) {
    window.dispatchEvent(
      new CustomEvent(SCHEMA_INCOMPATIBLE_EVENT, {
        detail: {
          label,
          reason: `数据契约已升级至 v${remoteSchema}，建议更新 Polaris 客户端以完整支持。`
        }
      })
    );
    return;
  }

  if (minAppVersion && isSemverGreater(minAppVersion, currentAppVersion)) {
    window.dispatchEvent(
      new CustomEvent(SCHEMA_INCOMPATIBLE_EVENT, {
        detail: {
          label,
          reason: `当前数据建议搭配 Polaris v${minAppVersion} 或更高版本使用。`
        }
      })
    );
  }
}

function assertCompatibleList(
  data: unknown,
  label: string
): asserts data is {
  schemaVersion?: number;
  generatedAt?: string;
  minAppVersion?: string;
  version?: number;
  updatedAt: string;
  items: unknown[];
  archives?: unknown;
} {
  if (!data || typeof data !== 'object') {
    throw new Error(`${label} 数据格式无效`);
  }
  checkContractCompatibility(data, label);
  const obj = data as { version?: unknown; items?: unknown };
  if (!Array.isArray(obj.items)) {
    throw new Error(`${label} 数据格式不符合契约`);
  }
  if (
    obj.version !== undefined &&
    obj.version !== 1 &&
    obj.version !== 2 &&
    obj.version !== 3
  ) {
    // 非阻塞容错：保留 items 数组继续渲染，同时派发更新提示
    checkContractCompatibility(
      { schemaVersion: SUPPORTED_SCHEMA_VERSION + 1 },
      label
    );
  }
}

export async function fetchSiteConfig(): Promise<SiteConfig> {
  try {
    const raw = await fetchJsonWithTimeout<Partial<SiteConfig>>('config/site.json');
    if (!raw || typeof raw !== 'object') return DEFAULT_SITE_CONFIG;
    checkContractCompatibility(raw, '站点配置');
    return {
      ...DEFAULT_SITE_CONFIG,
      ...raw,
      mirrors:
        Array.isArray(raw.mirrors) && raw.mirrors.length > 0
          ? raw.mirrors
          : DEFAULT_SITE_CONFIG.mirrors
    };
  } catch {
    return DEFAULT_SITE_CONFIG;
  }
}

function normalizeCanonicalId(rawId: unknown, kind: 'ios' = 'ios'): string {
  const s = String(rawId ?? '').trim();
  if (!s) return '';
  if (s.includes(':')) return s;
  return `${kind}:${s}`;
}

function inferChannelAction(
  kind: Channel['kind'],
  url: string,
  rawAction: unknown
): Channel['action'] {
  if (rawAction === 'ipa' || rawAction === 'apk' || rawAction === 'repo' || rawAction === 'page') {
    return rawAction;
  }
  if (kind === 'post') return 'page';
  if (kind === 'altsource') return 'repo';
  if (/\.t?ipa(?:$|\?|#)/i.test(url)) return 'ipa';
  if (/\.apk($|\?)/i.test(url)) return 'apk';
  return 'page';
}

function normalizeChannel(raw: Record<string, unknown>): Channel {
  const kind: Channel['kind'] =
    raw.kind === 'official' || raw.kind === 'altsource' || raw.kind === 'post'
      ? raw.kind
      : 'official';
  const url = typeof raw.url === 'string' ? raw.url : '';
  const status: Channel['status'] =
    raw.status === 'ok' || raw.status === 'broken' || raw.status === 'unknown' ? raw.status : 'ok';

  return {
    kind,
    action: inferChannelAction(kind, url, raw.action),
    label: typeof raw.label === 'string' && raw.label ? raw.label : '发布渠道',
    url,
    releaseUrl: typeof raw.releaseUrl === 'string' ? raw.releaseUrl : undefined,
    version: typeof raw.version === 'string' ? raw.version : undefined,
    releasedAt: typeof raw.releasedAt === 'string' ? raw.releasedAt : undefined,
    sizeBytes: typeof raw.sizeBytes === 'number' ? raw.sizeBytes : undefined,
    sha256: typeof raw.sha256 === 'string' ? raw.sha256 : undefined,
    lastCheckedAt:
      typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : new Date().toISOString(),
    status
  };
}

export function deriveGitHubRepoUrl(rawUrl?: string): string | undefined {
  if (typeof rawUrl !== 'string' || !rawUrl) return undefined;
  const ghMatch = rawUrl.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/|$)/i
  );
  if (!ghMatch) return undefined;
  return `https://github.com/${ghMatch[1]}/${ghMatch[2].replace(/\.git$/i, '')}`;
}

export function deriveGitHubOwner(rawUrl?: string): string | undefined {
  const repoUrl = deriveGitHubRepoUrl(rawUrl);
  if (!repoUrl) return undefined;
  const match = repoUrl.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\//i);
  return match?.[1];
}

type NotesScope = 'ios';
const releaseNotesCache: Partial<Record<NotesScope, Record<string, string>>> = {};
const releaseNotesInflight: Partial<Record<NotesScope, Promise<Record<string, string>>>> = {};

function clearReleaseNotesCache(scope: NotesScope): void {
  delete releaseNotesCache[scope];
  delete releaseNotesInflight[scope];
}

export type ReleaseNotesFetchResult =
  | { status: 'success'; text: string }
  | { status: 'empty' }
  | { status: 'error'; message: string };

const NOTES_FETCH_TIMEOUT_MS = 5000;

export async function fetchReleaseNotesWithStatus(
  scope: NotesScope,
  canonicalId: string
): Promise<ReleaseNotesFetchResult> {
  if (!canonicalId) return { status: 'empty' };
  const lookupNote = (dict: Record<string, string>): string | undefined =>
    dict[canonicalId] || dict[canonicalId.replace(/^(ios|android):/, '')];

  const cached = releaseNotesCache[scope];
  if (cached) {
    const hit = lookupNote(cached);
    return hit ? { status: 'success', text: hit } : { status: 'empty' };
  }

  let pending = releaseNotesInflight[scope];
  if (!pending) {
    pending = fetchJsonWithTimeout<{ notes?: Record<string, unknown> }>(
      `apps/${scope}-notes.json`,
      { timeoutMs: NOTES_FETCH_TIMEOUT_MS }
    )
      .then((res) => {
        const dict: Record<string, string> = {};
        if (res?.notes && typeof res.notes === 'object') {
          for (const [k, v] of Object.entries(res.notes)) {
            if (typeof v === 'string' && v.trim()) dict[k] = v.trim();
          }
        }
        releaseNotesCache[scope] = dict;
        return dict;
      })
      .finally(() => {
        delete releaseNotesInflight[scope];
      });
    releaseNotesInflight[scope] = pending;
  }

  try {
    const resolved = await pending;
    const hit = lookupNote(resolved);
    return hit ? { status: 'success', text: hit } : { status: 'empty' };
  } catch (err) {
    const msg =
      err instanceof Error && /(?:超时|timed out)/i.test(err.message)
        ? t('card.notesLoadTimeout')
        : t('card.notesLoadFailed');
    return { status: 'error', message: msg };
  }
}

export async function fetchReleaseNotesForItem(
  scope: NotesScope,
  canonicalId: string
): Promise<string | undefined> {
  const res = await fetchReleaseNotesWithStatus(scope, canonicalId);
  return res.status === 'success' ? res.text : undefined;
}

export async function fetchIosApps(bypassCache = false): Promise<AppsResponse> {
  if (bypassCache) clearReleaseNotesCache('ios');
  const indexPath = 'apps/ios-index.json';
  const fallbackPath = 'apps/ios.json';
  const label = 'iOS 应用';
  let raw: unknown;
  try {
    raw = await fetchJsonWithTimeout<unknown>(indexPath, { bypassCache });
  } catch {
    raw = await fetchJsonWithTimeout<unknown>(fallbackPath, { bypassCache });
  }
  assertCompatibleList(raw, label);

  const items: AppEntry[] = raw.items
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const name = String(item.name ?? '');
      const summary = String(item.summary ?? '');
      const summaryEn =
        typeof item.summaryEn === 'string' && item.summaryEn.trim()
          ? item.summaryEn.trim()
          : undefined;
      const channels = Array.isArray(item.channels)
        ? item.channels
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
            .map(normalizeChannel)
        : [];
      const primary = channels[0];
      // Do not auto-mark LCSign as official until station master confirms
      const isLcsign = /lcsign/i.test(name);
      const isOfficial =
        typeof item.isOfficial === 'boolean'
          ? item.isOfficial
          : !isLcsign && primary?.kind === 'official';

      const repoUrl =
        (typeof item.repoUrl === 'string' ? sanitizeHttpsUrl(item.repoUrl) : undefined) ||
        channels
          .map((c) => deriveGitHubRepoUrl(c.releaseUrl || c.url))
          .find((u): u is string => Boolean(u));
      const author =
        (typeof item.author === 'string' && item.author.trim()) ||
        deriveGitHubOwner(repoUrl) ||
        undefined;
      const releaseNotes =
        typeof item.releaseNotes === 'string' && item.releaseNotes.trim()
          ? item.releaseNotes.trim()
          : typeof item.versionDescription === 'string' && item.versionDescription.trim()
            ? item.versionDescription.trim()
            : undefined;

      const versionDate =
        (typeof item.versionDate === 'string' && item.versionDate) ||
        (typeof primary?.releasedAt === 'string' && primary.releasedAt) ||
        (typeof item.updatedAt === 'string' && item.updatedAt) ||
        undefined;
      const updatedAt =
        (typeof item.updatedAt === 'string' && item.updatedAt) ||
        (typeof item.versionDate === 'string' && item.versionDate) ||
        primary?.releasedAt ||
        primary?.lastCheckedAt;
      const radarBadge = item.radarBadge === 'rising' ? 'rising' : undefined;
      const telegramUrl =
        typeof item.telegramUrl === 'string' ? sanitizeTelegramUrl(item.telegramUrl) : undefined;
      const supportedPlatforms = Array.isArray(item.supportedPlatforms)
        ? Array.from(
            new Set(
              item.supportedPlatforms.filter(
                (p): p is SupportedPlatform =>
                  typeof p === 'string' && VALID_SUPPORTED_PLATFORMS.has(p as SupportedPlatform)
              )
            )
          )
        : undefined;

      return enforceChannelVersionSafety({
        canonicalId: normalizeCanonicalId(item.canonicalId, 'ios'),
        platform: 'ios',
        name,
        author,
        repoUrl,
        ...(telegramUrl ? { telegramUrl } : {}),
        bundleId: typeof item.bundleId === 'string' ? item.bundleId : undefined,
        iconUrl: sanitizeHttpsUrl(typeof item.iconUrl === 'string' ? item.iconUrl : undefined),
        summary,
        ...(summaryEn ? { summaryEn } : {}),
        releaseNotes,
        hasReleaseNotes:
          typeof item.hasReleaseNotes === 'boolean'
            ? item.hasReleaseNotes
            : Boolean(releaseNotes),
        category: classifyAppCategory(name, summary, item.category),
        featured: Boolean(item.featured),
        isOfficial,
        ...(item.archived === true ? { archived: true } : {}),
        stars:
          typeof item.stars === 'number' && Number.isFinite(item.stars) ? item.stars : undefined,
        downloads:
          typeof item.downloads === 'number' && Number.isFinite(item.downloads) && item.downloads >= 0
            ? Math.round(item.downloads)
            : undefined,
        starsDelta7d:
          typeof item.starsDelta7d === 'number' && Number.isFinite(item.starsDelta7d)
            ? item.starsDelta7d
            : undefined,
        heatScore:
          typeof item.heatScore === 'number' && Number.isFinite(item.heatScore)
            ? item.heatScore
            : undefined,
        ...(radarBadge ? { radarBadge } : {}),
        versionDate,
        updatedAt,
        latestVersion:
          (typeof item.latestVersion === 'string' && item.latestVersion) || primary?.version,
        minOsVersion:
          typeof item.minOsVersion === 'string'
            ? item.minOsVersion
            : typeof item.minIosVersion === 'string'
              ? item.minIosVersion
              : undefined,
        ...(() => {
          const hintSet = new Set<'trollstore' | 'jit'>();
          if (Array.isArray(item.installHints)) {
            for (const h of item.installHints) {
              if (h === 'trollstore' || h === 'jit') hintSet.add(h);
            }
          }
          if (channels.some((c) => c.action !== 'page' && /\.tipa(?:$|\?|#)/i.test(c.url))) {
            hintSet.add('trollstore');
          }
          const ordered: Array<'trollstore' | 'jit'> = [];
          if (hintSet.has('trollstore')) ordered.push('trollstore');
          if (hintSet.has('jit')) ordered.push('jit');
          return ordered.length > 0 ? { installHints: ordered } : {};
        })(),
        requiresComputer:
          typeof item.requiresComputer === 'boolean' ? item.requiresComputer : undefined,
        guideSlug:
          typeof item.guideSlug === 'string' && item.guideSlug
            ? item.guideSlug
            : typeof item.guideId === 'string' && item.guideId
              ? item.guideId
              : undefined,
        ...(supportedPlatforms && supportedPlatforms.length > 0 ? { supportedPlatforms } : {}),
        channels
      });
    });

  notifyCatalogLoadedForPersonalAltSource(items);

  return {
    version: typeof raw.version === 'number' ? raw.version : 3,
    schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : undefined,
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : undefined,
    minAppVersion: typeof raw.minAppVersion === 'string' ? raw.minAppVersion : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    items
  };
}

const DEFAULT_COLLECTIONS_CONFIG: CollectionsConfig = {
  schemaVersion: 1,
  updatedAt: '',
  ios: []
};

export async function fetchCollectionsConfig(bypassCache = false): Promise<CollectionsConfig> {
  try {
    const raw = await fetchJsonWithTimeout<Partial<CollectionsConfig>>('config/collections.json', {
      bypassCache
    });
    const sanitizeList = (list: unknown): AppCollection[] =>
      Array.isArray(list)
        ? list
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item) => ({
              id: String(item.id ?? '').trim(),
              title: String(item.title ?? '').trim(),
              titleEn: String(item.titleEn ?? '').trim(),
              subtitle: String(item.subtitle ?? '').trim(),
              subtitleEn: String(item.subtitleEn ?? '').trim(),
              appIds: Array.isArray(item.appIds)
                ? item.appIds.map((id) => String(id ?? '').trim()).filter(Boolean)
                : []
            }))
            .filter((c) => c.id && c.title && c.appIds.length > 0)
        : [];
    return {
      schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      ios: sanitizeList(raw.ios)
    };
  } catch {
    return DEFAULT_COLLECTIONS_CONFIG;
  }
}

/**
 * Resolve objective maintenance status badge for an app card's metadata row:
 * - GitHub archived repositories take priority with a neutral gray "已归档 / Archived" badge
 * - Otherwise, when `showStaleWarning` is enabled and the release is older than 1 year,
 *   returns the "超 1 年未更新 / Inactive >1y" label.
 */
export function getAppMaintenanceBadge(
  app: Pick<AppEntry, 'archived'>,
  releaseDateSource?: string,
  showStaleWarning = false,
  locale: ResolvedLocale = 'zh-CN',
  nowMs: number = Date.now()
): { kind: 'archived' | 'stale'; label: string } | null {
  if (app.archived === true) {
    return { kind: 'archived', label: t('card.archived', undefined, locale) };
  }
  if (!showStaleWarning || !releaseDateSource) return null;
  const ms = Date.parse(releaseDateSource.trim());
  if (!Number.isFinite(ms)) return null;
  const days = (nowMs - ms) / (24 * 60 * 60 * 1000);
  if (days > 365) {
    return { kind: 'stale', label: t('card.staleOverYear', undefined, locale) };
  }
  return null;
}

/** Resolve localized one-line summary (`summaryEn` in English with fallback to `summary`). */
export function getLocalizedSummary(
  item: { summary: string; summaryEn?: string } | null | undefined,
  locale: ResolvedLocale = 'zh-CN'
): string {
  if (!item) return '';
  return locale === 'en' ? item.summaryEn || item.summary : item.summary;
}

/** Resolve localized title & subtitle for a curated collection. */
export function getLocalizedCollectionText(
  collection: Pick<AppCollection, 'title' | 'titleEn' | 'subtitle' | 'subtitleEn'>,
  locale: ResolvedLocale = 'zh-CN'
): { title: string; subtitle: string } {
  if (locale === 'en') {
    return {
      title: collection.titleEn?.trim() || collection.title,
      subtitle: collection.subtitleEn?.trim() || collection.subtitle
    };
  }
  return {
    title: collection.title,
    subtitle: collection.subtitle
  };
}

/**
 * Locale-adaptive ordering for curated topic collections:
 * - zh-CN preserves original ordering ("中文圈热门" -> "侧载必备" first)
 * - en promotes "sideload-essentials" to #1 and moves "cn-popular" to the end
 */
export function orderCollectionsForLocale(
  collections: readonly AppCollection[],
  locale: ResolvedLocale = 'zh-CN'
): AppCollection[] {
  if (locale !== 'en' || collections.length <= 1) {
    return [...collections];
  }
  const promoted: AppCollection[] = [];
  const middle: AppCollection[] = [];
  const demoted: AppCollection[] = [];
  for (const col of collections) {
    if (col.id === 'sideload-essentials') {
      promoted.push(col);
    } else if (col.id === 'cn-popular') {
      demoted.push(col);
    } else {
      middle.push(col);
    }
  }
  return [...promoted, ...middle, ...demoted];
}

/** Resolve actual AppEntry items belonging to a collection, preserving collection order. */
export function resolveCollectionApps(
  collection: Pick<AppCollection, 'appIds'> | null | undefined,
  apps: readonly AppEntry[]
): AppEntry[] {
  if (!collection || !Array.isArray(collection.appIds) || apps.length === 0) return [];
  const byId = new Map<string, AppEntry>();
  for (const app of apps) {
    byId.set(app.canonicalId, app);
    const bare = app.canonicalId.replace(/^ios:/, '');
    if (bare && !byId.has(bare)) byId.set(bare, app);
  }
  const seen = new Set<string>();
  const matched: AppEntry[] = [];
  for (const rawId of collection.appIds) {
    const normalized = normalizeCanonicalId(rawId, 'ios');
    const hit = byId.get(normalized) || byId.get(rawId);
    if (hit && !seen.has(hit.canonicalId)) {
      seen.add(hit.canonicalId);
      matched.push(hit);
    }
  }
  return matched;
}

/** Default anti-star-worship Radar v2 recommendation sort (stars 30% + downloads 25% + freshness 30% + 7d velocity 15%). */
export function sortAppsByRadar(apps: AppEntry[], opts?: RadarScoreOptions): AppEntry[] {
  const scored = apps.map((app) => ({
    app,
    score: computeRadarScore(app, opts)
  }));
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const tA = a.app.versionDate || a.app.updatedAt || '';
    const tB = b.app.versionDate || b.app.updatedAt || '';
    const dateDiff = tB.localeCompare(tA);
    if (dateDiff !== 0) return dateDiff;
    return a.app.canonicalId.localeCompare(b.app.canonicalId);
  });
  return scored.map((entry) => entry.app);
}

export function sortAppsByHeat(apps: AppEntry[]): AppEntry[] {
  return sortAppsByRadar(apps);
}

/** Sort by 90d/latest package downloads descending, falling back to stars and updatedAt. */
export function sortAppsByDownloads(apps: AppEntry[]): AppEntry[] {
  return [...apps].sort((a, b) => {
    const dlDiff = (b.downloads ?? 0) - (a.downloads ?? 0);
    if (dlDiff !== 0) return dlDiff;
    const starDiff = (b.stars ?? 0) - (a.stars ?? 0);
    if (starDiff !== 0) return starDiff;
    const tA = a.versionDate || a.updatedAt || '';
    const tB = b.versionDate || b.updatedAt || '';
    const dateDiff = tB.localeCompare(tA);
    if (dateDiff !== 0) return dateDiff;
    return a.canonicalId.localeCompare(b.canonicalId);
  });
}

/** Dynamic ranking comparator reserving stars/updatedAt fields for Stage C live pipeline. */
export function sortAppsByTrending(apps: AppEntry[]): AppEntry[] {
  return [...apps].sort((a, b) => {
    const starDiff = (b.stars ?? 0) - (a.stars ?? 0);
    if (starDiff !== 0) return starDiff;
    const tA = a.versionDate || a.updatedAt || '';
    const tB = b.versionDate || b.updatedAt || '';
    return tB.localeCompare(tA);
  });
}

export function sortAppsByUpdatedAt(apps: AppEntry[]): AppEntry[] {
  return [...apps].sort((a, b) => {
    const tA = a.versionDate || a.updatedAt || '';
    const tB = b.versionDate || b.updatedAt || '';
    return tB.localeCompare(tA);
  });
}
