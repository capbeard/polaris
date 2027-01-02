import type {
  AppEntry,
  FavoriteRecord,
  ResolvedLocale,
  SiteConfig
} from '@/types/contract';
import { buildCustomSourceAppMap } from './customSourceCache';
import {
  buildRepoIndexMap,
  extractGitHubRepoKey,
  findCatalogEntryForFavorite,
  getCachedLiveReleases,
  overlayLiveReleaseOnApp,
  type LiveReleaseInfo
} from './githubReleases';
import { getCurrentLocale, t } from './i18n';
import { compareVersions, normalizeVersionTag } from './mirror';
import {
  STORAGE_CHANGE_EVENT,
  getEffectiveGitHubToken,
  getFavorites,
  getGistSyncMeta,
  getGistSyncToken
} from './storage';
import { sanitizeHttpsUrl, sanitizeSourceUrl } from './url';

export const PERSONAL_ALTSOURCE_STORAGE_KEY = 'polaris:personal-altsource:v1';
export const PERSONAL_ALTSOURCE_UPDATED_EVENT = 'polaris:personal-altsource-updated';
export const PERSONAL_ALTSOURCE_FILENAME = 'polaris-favorites-source.json';
export const PERSONAL_ALTSOURCE_GIST_DESCRIPTION =
  'Polaris Personal AltSource (Secret Gist · polarishub.app)';
export const PERSONAL_ALTSOURCE_TINT_COLOR = '#D4A359';
export const PERSONAL_ALTSOURCE_ICON_PATH = '/icons/icon-1024.png';
export const PERSONAL_ALTSOURCE_MIN_COOLDOWN_MS = 2 * 60 * 1000;
export const PERSONAL_ALTSOURCE_FAV_DEBOUNCE_MS = 4 * 1000;

const GIST_API_BASE = 'https://api.github.com/gists';
const REQUEST_TIMEOUT_MS = 15_000;
const IPA_URL_RE = /\.t?ipa(?:$|\?|#)/i;

export interface AltSourceVersionEntry {
  version: string;
  date: string;
  downloadURL: string;
  size: number;
  localizedDescription: string;
}

export interface AltSourceAppEntry {
  name: string;
  bundleIdentifier: string;
  developerName: string;
  localizedDescription: string;
  iconURL: string;
  tintColor: string;
  versions: AltSourceVersionEntry[];
}

export interface PersonalAltSourceDocument {
  name: string;
  identifier: string;
  subtitle: string;
  description: string;
  iconURL: string;
  tintColor: string;
  apps: AltSourceAppEntry[];
}

export interface PersonalAltSourceBuildItem {
  canonicalId: string;
  bundleIdentifier: string;
  name: string;
  version: string;
  downloadURL: string;
  app: AltSourceAppEntry;
}

export interface PersonalAltSourceBuildResult {
  document: PersonalAltSourceDocument;
  json: string;
  fingerprint: string;
  includedCount: number;
  skippedCount: number;
  items: PersonalAltSourceBuildItem[];
}

export interface PersonalAltSourceState {
  gistId?: string;
  rawUrl?: string;
  htmlUrl?: string;
  ownerLogin?: string;
  sourceName?: string;
  autoSync: boolean;
  lastFingerprint?: string;
  lastSyncedAt?: string;
  lastSyncAttemptAt?: number;
  lastError?: string;
}

export type PersonalAltSourceSyncResult =
  | {
      ok: true;
      created: boolean;
      skipped?: false;
      state: PersonalAltSourceState;
      includedCount: number;
      skippedCount: number;
    }
  | {
      ok: true;
      created: false;
      skipped: true;
      reason: 'disabled' | 'no_gist' | 'no_token' | 'cooldown' | 'unchanged' | 'in_flight' | 'empty';
      state: PersonalAltSourceState;
    }
  | {
      ok: false;
      status: number;
      reason: 'no_token' | 'empty' | 'auth' | 'permission' | 'not_found' | 'network' | 'unknown';
      message: string;
      state: PersonalAltSourceState;
    };

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function emitPersonalAltSourceChange(): void {
  if (!isBrowser()) return;
  try {
    window.dispatchEvent(new CustomEvent(PERSONAL_ALTSOURCE_UPDATED_EVENT));
  } catch {
    // Ignore event errors in restricted environments
  }
}

/** Read local personal AltSource state (strictly isolated from cloud sync Gist meta). */
export function getPersonalAltSourceState(): PersonalAltSourceState {
  if (!isBrowser()) return { autoSync: true };
  try {
    const raw = window.localStorage.getItem(PERSONAL_ALTSOURCE_STORAGE_KEY);
    if (!raw) return { autoSync: true };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return { autoSync: true };
    const gistId = typeof parsed.gistId === 'string' && parsed.gistId.trim() ? parsed.gistId.trim() : undefined;
    const rawUrl = typeof parsed.rawUrl === 'string' ? sanitizeHttpsUrl(parsed.rawUrl) : undefined;
    const htmlUrl = typeof parsed.htmlUrl === 'string' ? sanitizeHttpsUrl(parsed.htmlUrl) : undefined;
    const ownerLogin =
      typeof parsed.ownerLogin === 'string' && parsed.ownerLogin.trim()
        ? parsed.ownerLogin.trim()
        : undefined;
    const sourceName =
      typeof parsed.sourceName === 'string' && parsed.sourceName.trim()
        ? parsed.sourceName.trim()
        : undefined;
    const autoSync = typeof parsed.autoSync === 'boolean' ? parsed.autoSync : true;
    const lastFingerprint =
      typeof parsed.lastFingerprint === 'string' && parsed.lastFingerprint.trim()
        ? parsed.lastFingerprint.trim()
        : undefined;
    const lastSyncedAt =
      typeof parsed.lastSyncedAt === 'string' && parsed.lastSyncedAt.trim()
        ? parsed.lastSyncedAt.trim()
        : undefined;
    const lastSyncAttemptAt =
      typeof parsed.lastSyncAttemptAt === 'number' && Number.isFinite(parsed.lastSyncAttemptAt)
        ? parsed.lastSyncAttemptAt
        : undefined;
    const lastError =
      typeof parsed.lastError === 'string' && parsed.lastError.trim()
        ? parsed.lastError.trim()
        : undefined;

    return {
      ...(gistId ? { gistId } : {}),
      ...(rawUrl ? { rawUrl } : {}),
      ...(htmlUrl ? { htmlUrl } : {}),
      ...(ownerLogin ? { ownerLogin } : {}),
      ...(sourceName ? { sourceName } : {}),
      autoSync,
      ...(lastFingerprint ? { lastFingerprint } : {}),
      ...(lastSyncedAt ? { lastSyncedAt } : {}),
      ...(lastSyncAttemptAt !== undefined ? { lastSyncAttemptAt } : {}),
      ...(lastError ? { lastError } : {})
    };
  } catch {
    return { autoSync: true };
  }
}

export function savePersonalAltSourceState(next: PersonalAltSourceState): boolean {
  if (!isBrowser()) return false;
  try {
    const clean: PersonalAltSourceState = {
      autoSync: Boolean(next.autoSync)
    };
    if (next.gistId?.trim()) clean.gistId = next.gistId.trim();
    const safeRaw = next.rawUrl ? sanitizeHttpsUrl(next.rawUrl) : undefined;
    if (safeRaw) clean.rawUrl = safeRaw;
    const safeHtml = next.htmlUrl ? sanitizeHttpsUrl(next.htmlUrl) : undefined;
    if (safeHtml) clean.htmlUrl = safeHtml;
    if (next.ownerLogin?.trim()) clean.ownerLogin = next.ownerLogin.trim();
    if (next.sourceName?.trim()) clean.sourceName = next.sourceName.trim();
    if (next.lastFingerprint?.trim()) clean.lastFingerprint = next.lastFingerprint.trim();
    if (next.lastSyncedAt?.trim()) clean.lastSyncedAt = next.lastSyncedAt.trim();
    if (typeof next.lastSyncAttemptAt === 'number' && Number.isFinite(next.lastSyncAttemptAt)) {
      clean.lastSyncAttemptAt = next.lastSyncAttemptAt;
    }
    if (next.lastError?.trim()) clean.lastError = next.lastError.trim();

    window.localStorage.setItem(PERSONAL_ALTSOURCE_STORAGE_KEY, JSON.stringify(clean));
    emitPersonalAltSourceChange();
    return true;
  } catch {
    return false;
  }
}

export function updatePersonalAltSourceState(
  patch: Partial<PersonalAltSourceState>
): PersonalAltSourceState {
  const current = getPersonalAltSourceState();
  const next: PersonalAltSourceState = {
    ...current,
    ...patch
  };
  savePersonalAltSourceState(next);
  return getPersonalAltSourceState();
}

/**
 * Unbind personal AltSource Gist locally without touching cloud sync Gist or deleting remote Gist.
 */
export function unbindPersonalAltSource(): PersonalAltSourceState {
  const current = getPersonalAltSourceState();
  const next: PersonalAltSourceState = {
    ...(current.sourceName ? { sourceName: current.sourceName } : {}),
    ...(current.ownerLogin ? { ownerLogin: current.ownerLogin } : {}),
    autoSync: true
  };
  savePersonalAltSourceState(next);
  return getPersonalAltSourceState();
}

/**
 * Strict Gist isolation guard: personal AltSource MUST NEVER share gistId with cloud sync backup Gist.
 */
export function isConflictingSyncGistId(
  candidateGistId?: string | null,
  syncGistId?: string | null
): boolean {
  const c = typeof candidateGistId === 'string' ? candidateGistId.trim() : '';
  const s = typeof syncGistId === 'string' ? syncGistId.trim() : '';
  return Boolean(c && s && c === s);
}

/**
 * Prefer Gist sync token (known to hold gist scope); fall back to effective GitHub token.
 */
export function getPersonalAltSourceToken(): string {
  return getGistSyncToken() || getEffectiveGitHubToken();
}

/**
 * Build a permanent, commit-SHA-free raw Gist URL so AltStore/SideStore/Feather
 * subscriptions always fetch the latest version after every PATCH.
 */
export function buildStableGistRawUrl(params: {
  ownerLogin?: string;
  gistId?: string;
  rawUrlFromApi?: string;
  filename?: string;
}): string | undefined {
  const filename = (params.filename || PERSONAL_ALTSOURCE_FILENAME).trim() || PERSONAL_ALTSOURCE_FILENAME;
  const owner = typeof params.ownerLogin === 'string' ? params.ownerLogin.trim() : '';
  const gistId = typeof params.gistId === 'string' ? params.gistId.trim() : '';

  if (owner && gistId) {
    return `https://gist.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(gistId)}/raw/${encodeURIComponent(filename)}`;
  }

  const rawCandidate = params.rawUrlFromApi ? sanitizeHttpsUrl(params.rawUrlFromApi) : undefined;
  if (!rawCandidate) return undefined;

  try {
    const u = new URL(rawCandidate);
    if (u.hostname !== 'gist.githubusercontent.com') return rawCandidate;
    // Pattern: /<owner>/<gistId>/raw/<commitSha>/<filename> -> /<owner>/<gistId>/raw/<filename>
    const segments = u.pathname.split('/').filter(Boolean);
    if (segments.length >= 5 && segments[2] === 'raw') {
      const parsedOwner = segments[0];
      const parsedGistId = segments[1];
      const parsedFile = segments.slice(4).join('/');
      return `https://gist.githubusercontent.com/${parsedOwner}/${parsedGistId}/raw/${parsedFile}`;
    }
    if (segments.length >= 4 && segments[2] === 'raw') {
      return `${u.origin}/${segments.join('/')}`;
    }
  } catch {
    // Fallback below
  }
  return rawCandidate;
}

/** Deterministic lightweight 64-bit FNV-1a hex hash (pure JS, zero deps). */
function fnv1a64Hex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computePersonalAltSourceFingerprint(
  sourceName: string,
  items: ReadonlyArray<{ canonicalId: string; version: string; downloadURL: string }>
): string {
  const normalizedName = sourceName.trim();
  const sorted = [...items]
    .map((item) => `${item.canonicalId.trim().toLowerCase()}|${item.version.trim()}|${item.downloadURL.trim()}`)
    .sort();
  return `fnv1a:${fnv1a64Hex(`${normalizedName}\n${sorted.join('\n')}`)}`;
}

function sanitizeBundleSegment(raw: string, fallback = 'app'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!cleaned) return fallback;
  return /^[a-z]/.test(cleaned) ? cleaned : `a${cleaned}`;
}

function isValidAppleBundleId(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 155 || !trimmed.includes('.')) return false;
  return /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/.test(trimmed);
}

/**
 * Resolve a valid, deterministic Apple Bundle Identifier for AltSource apps.
 */
export function resolveAltSourceBundleId(app: AppEntry, fav?: FavoriteRecord): string {
  if (isValidAppleBundleId(app.bundleId)) {
    return app.bundleId!.trim();
  }

  // If canonicalId is `ios:<bundleId>` (e.g. from built-in catalog or AltSource)
  const rawCid = (app.canonicalId || fav?.canonicalId || '').trim();
  const strippedCid = rawCid.replace(/^ios:/i, '');
  if (!strippedCid.includes('/') && isValidAppleBundleId(strippedCid)) {
    return strippedCid;
  }

  const repoKey =
    extractGitHubRepoKey(app.repoUrl) ||
    extractGitHubRepoKey(app.channels[0]?.url) ||
    extractGitHubRepoKey(fav?.snapshot.repoUrl) ||
    extractGitHubRepoKey(fav?.snapshot.url) ||
    extractGitHubRepoKey(rawCid);

  if (repoKey && repoKey.includes('/')) {
    const [owner, repo] = repoKey.split('/');
    return `app.polarishub.github.${sanitizeBundleSegment(owner, 'owner')}.${sanitizeBundleSegment(repo, 'repo')}`;
  }

  const fallbackSlug = sanitizeBundleSegment(strippedCid || app.name || 'item', 'item');
  const hashSuffix = fnv1a64Hex(rawCid || app.name || 'item').slice(0, 8);
  return `app.polarishub.app.${fallbackSlug}.${hashSuffix}`;
}

function buildSourceIdentifier(sourceName: string, ownerLogin?: string): string {
  if (ownerLogin && ownerLogin.trim()) {
    return `app.polarishub.personal.${sanitizeBundleSegment(ownerLogin, 'user')}`;
  }
  const asciiSlug = sourceName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  if (asciiSlug && /^[a-z]/.test(asciiSlug)) {
    return `app.polarishub.personal.${asciiSlug}`;
  }
  return `app.polarishub.personal.u${fnv1a64Hex(sourceName.trim() || 'polaris').slice(0, 8)}`;
}

export function getDefaultPersonalSourceName(
  locale: ResolvedLocale = getCurrentLocale(),
  ownerLogin?: string
): string {
  const cleanOwner = ownerLogin?.trim();
  if (cleanOwner) {
    return locale === 'en'
      ? `@${cleanOwner}'s Polaris Source`
      : `@${cleanOwner} 的 Polaris 源`;
  }
  return locale === 'en' ? 'My Polaris Source' : '我的 Polaris 源';
}

export function isValidHttpsIpaUrl(rawUrl?: string): string | undefined {
  const safe = sanitizeHttpsUrl(rawUrl);
  if (!safe) return undefined;
  if (!IPA_URL_RE.test(safe)) return undefined;
  return safe;
}

function normalizeAltSourceVersion(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '1.0.0';
  const normalized = normalizeVersionTag(raw).trim();
  const stripped = normalized.replace(/^v(?=\d)/i, '').trim();
  return stripped || '1.0.0';
}

function normalizeAltSourceDate(raw?: string): string {
  if (raw && typeof raw === 'string') {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString();
    }
  }
  return new Date().toISOString();
}

function buildFallbackEntryForExport(fav: FavoriteRecord): AppEntry {
  const safeUrl = sanitizeSourceUrl(fav.snapshot.url) || '';
  const isIpa = IPA_URL_RE.test(safeUrl);
  const ghRepoMatch = safeUrl.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i);
  const repoUrl =
    sanitizeHttpsUrl(fav.snapshot.repoUrl) ||
    (ghRepoMatch ? `https://github.com/${ghRepoMatch[1]}/${ghRepoMatch[2]}` : undefined);
  const owner = fav.snapshot.author || ghRepoMatch?.[1];
  const resolvedVer = fav.snapshot.version || fav.downloadedVersion;
  const resolvedUpdatedAt = fav.snapshot.updatedAt || fav.downloadedAt || fav.savedAt;

  return {
    canonicalId: fav.canonicalId,
    platform: fav.canonicalId.startsWith('android:') ? 'android' : 'ios',
    name: fav.snapshot.title,
    ...(owner ? { author: owner } : {}),
    ...(repoUrl ? { repoUrl } : {}),
    ...(fav.snapshot.iconUrl ? { iconUrl: fav.snapshot.iconUrl } : {}),
    summary: fav.snapshot.summary || '',
    ...(fav.snapshot.summaryEn ? { summaryEn: fav.snapshot.summaryEn } : {}),
    category: 'other',
    featured: false,
    ...(resolvedVer ? { latestVersion: resolvedVer } : {}),
    versionDate: resolvedUpdatedAt,
    updatedAt: resolvedUpdatedAt,
    channels: safeUrl
      ? [
          {
            kind: repoUrl ? 'official' : 'altsource',
            action: isIpa ? 'ipa' : 'page',
            label: repoUrl ? 'GitHub' : 'Direct',
            url: safeUrl,
            ...(resolvedVer ? { version: resolvedVer } : {}),
            ...(typeof fav.snapshot.sizeBytes === 'number' && fav.snapshot.sizeBytes > 0
              ? { sizeBytes: fav.snapshot.sizeBytes }
              : {}),
            releasedAt: resolvedUpdatedAt,
            lastCheckedAt: fav.savedAt,
            status: 'ok'
          }
        ]
      : []
  };
}

function resolveFavoriteAppEntry(
  fav: FavoriteRecord,
  appCatalog: Record<string, AppEntry>,
  appCatalogRepoMap: Map<string, AppEntry>,
  customCatalog: Record<string, AppEntry>,
  customCatalogRepoMap: Map<string, AppEntry>,
  liveReleases: Record<string, LiveReleaseInfo>
): AppEntry {
  const catalogEntry = findCatalogEntryForFavorite(fav, appCatalog, appCatalogRepoMap);
  const customEntry = findCatalogEntryForFavorite(fav, customCatalog, customCatalogRepoMap);

  let base: AppEntry;
  if (catalogEntry && customEntry) {
    const catVer = catalogEntry.latestVersion || catalogEntry.channels[0]?.version;
    const custVer = customEntry.latestVersion || customEntry.channels[0]?.version;
    const customIsNewer =
      Boolean(custVer) && (!catVer || compareVersions(catVer, custVer) === 'update');
    base = customIsNewer
      ? {
          ...catalogEntry,
          ...customEntry,
          bundleId: customEntry.bundleId || catalogEntry.bundleId,
          summary: catalogEntry.summary || customEntry.summary,
          ...(catalogEntry.summaryEn || customEntry.summaryEn
            ? { summaryEn: catalogEntry.summaryEn || customEntry.summaryEn }
            : {}),
          repoUrl: customEntry.repoUrl || catalogEntry.repoUrl,
          iconUrl: customEntry.iconUrl || catalogEntry.iconUrl,
          author: customEntry.author || catalogEntry.author
        }
      : catalogEntry;
  } else {
    base = catalogEntry || customEntry || buildFallbackEntryForExport(fav);
  }

  const repoKey =
    extractGitHubRepoKey(base.repoUrl) ||
    extractGitHubRepoKey(base.channels[0]?.url) ||
    extractGitHubRepoKey(fav.snapshot.repoUrl) ||
    extractGitHubRepoKey(fav.snapshot.url) ||
    extractGitHubRepoKey(fav.canonicalId);
  const live = repoKey ? liveReleases[repoKey] : undefined;
  return overlayLiveReleaseOnApp(base, live);
}

export interface BuildPersonalAltSourceOptions {
  favorites: FavoriteRecord[];
  appCatalog?: Record<string, AppEntry>;
  customCatalog?: Record<string, AppEntry>;
  liveReleases?: Record<string, LiveReleaseInfo>;
  siteConfig?: Pick<SiteConfig, 'siteUrl'> | null;
  sourceName?: string;
  ownerLogin?: string;
  locale?: ResolvedLocale;
}

/**
 * Build a standards-compliant AltSource JSON document from the user's favorites.
 * Automatically filters out favorites without a valid HTTPS `.ipa` / `.tipa` direct link.
 */
export function buildPersonalAltSource(
  options: BuildPersonalAltSourceOptions
): PersonalAltSourceBuildResult {
  const locale = options.locale ?? getCurrentLocale();
  const appCatalog = options.appCatalog ?? {};
  const customCatalog = options.customCatalog ?? {};
  const liveReleases = options.liveReleases ?? {};

  const appCatalogRepoMap = buildRepoIndexMap(appCatalog);
  const customCatalogRepoMap = buildRepoIndexMap(customCatalog);

  const siteBase = (options.siteConfig?.siteUrl || 'https://polarishub.app').replace(/\/+$/, '');
  const sourceIconUrl = `${siteBase}${PERSONAL_ALTSOURCE_ICON_PATH}`;
  const resolvedName =
    (options.sourceName && options.sourceName.trim()) ||
    getDefaultPersonalSourceName(locale, options.ownerLogin);
  const identifier = buildSourceIdentifier(resolvedName, options.ownerLogin);
  const subtitle =
    locale === 'en'
      ? 'Curated with Polaris · polarishub.app'
      : '由 Polaris 整理 · polarishub.app';
  const description =
    locale === 'en'
      ? 'Personal AltSource curated with Polaris · polarishub.app'
      : '由 Polaris 个人收藏自动生成的标准 AltSource 软件源 · polarishub.app';

  const items: PersonalAltSourceBuildItem[] = [];
  const seenBundleIds = new Set<string>();
  let skippedCount = 0;

  for (const fav of options.favorites) {
    if (fav.type !== 'app') continue;
    if (fav.canonicalId.startsWith('android:')) {
      skippedCount += 1;
      continue;
    }

    const resolved = resolveFavoriteAppEntry(
      fav,
      appCatalog,
      appCatalogRepoMap,
      customCatalog,
      customCatalogRepoMap,
      liveReleases
    );

    if (resolved.platform === 'android') {
      skippedCount += 1;
      continue;
    }

    // Pick first channel carrying a valid HTTPS .ipa / .tipa direct URL
    const ipaChannel = resolved.channels.find((ch) => Boolean(isValidHttpsIpaUrl(ch.url)));
    const downloadURL = ipaChannel ? isValidHttpsIpaUrl(ipaChannel.url) : undefined;
    if (!ipaChannel || !downloadURL) {
      skippedCount += 1;
      continue;
    }

    let bundleIdentifier = resolveAltSourceBundleId(resolved, fav);
    if (seenBundleIds.has(bundleIdentifier)) {
      const disambig = fnv1a64Hex(`${resolved.canonicalId}|${downloadURL}`).slice(0, 6);
      bundleIdentifier = `${bundleIdentifier}.d${disambig}`;
    }
    seenBundleIds.add(bundleIdentifier);

    const version = normalizeAltSourceVersion(
      ipaChannel.version || resolved.latestVersion || fav.snapshot.version || fav.downloadedVersion
    );
    const date = normalizeAltSourceDate(
      ipaChannel.releasedAt || resolved.versionDate || resolved.updatedAt || fav.savedAt
    );
    const size =
      typeof ipaChannel.sizeBytes === 'number' && Number.isFinite(ipaChannel.sizeBytes) && ipaChannel.sizeBytes > 0
        ? Math.round(ipaChannel.sizeBytes)
        : typeof fav.snapshot.sizeBytes === 'number' &&
            Number.isFinite(fav.snapshot.sizeBytes) &&
            fav.snapshot.sizeBytes > 0
          ? Math.round(fav.snapshot.sizeBytes)
          : 0;
    const summaryText =
      (locale === 'en' ? resolved.summaryEn || resolved.summary : resolved.summary || resolved.summaryEn) ||
      resolved.name;
    const versionNotes = (resolved.releaseNotes || summaryText || '').trim();
    const iconURL = sanitizeHttpsUrl(resolved.iconUrl) || sourceIconUrl;

    const altApp: AltSourceAppEntry = {
      name: resolved.name || fav.snapshot.title,
      bundleIdentifier,
      developerName: resolved.author?.trim() || fav.snapshot.author?.trim() || 'Open Source',
      localizedDescription: summaryText.trim(),
      iconURL,
      tintColor: PERSONAL_ALTSOURCE_TINT_COLOR,
      versions: [
        {
          version,
          date,
          downloadURL,
          size,
          localizedDescription: versionNotes
        }
      ]
    };

    items.push({
      canonicalId: resolved.canonicalId,
      bundleIdentifier,
      name: altApp.name,
      version,
      downloadURL,
      app: altApp
    });
  }

  // Deterministic ordering by canonicalId
  items.sort((a, b) => a.canonicalId.localeCompare(b.canonicalId));

  const document: PersonalAltSourceDocument = {
    name: resolvedName,
    identifier,
    subtitle,
    description,
    iconURL: sourceIconUrl,
    tintColor: PERSONAL_ALTSOURCE_TINT_COLOR,
    apps: items.map((item) => item.app)
  };

  const fingerprint = computePersonalAltSourceFingerprint(resolvedName, items);
  const json = JSON.stringify(document, null, 2);

  return {
    document,
    json,
    fingerprint,
    includedCount: items.length,
    skippedCount,
    items
  };
}

interface GistApiResponse {
  id?: string;
  public?: boolean;
  html_url?: string;
  owner?: {
    login?: string;
  };
  files?: Record<
    string,
    | {
        filename?: string;
        raw_url?: string;
      }
    | undefined
  >;
}

type GistRequestOutcome =
  | { ok: true; status: number; data: GistApiResponse }
  | {
      ok: false;
      status: number;
      reason: 'auth' | 'permission' | 'not_found' | 'network' | 'unknown';
      message: string;
    };

async function requestPersonalGistApi(
  url: string,
  token: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  fetchImpl: typeof fetch = fetch
): Promise<GistRequestOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchImpl(url, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        reason: 'auth',
        message: t('personalSource.errTokenInvalid')
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        reason: 'permission',
        message: t('personalSource.errTokenPermission')
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        status: 404,
        reason: method === 'POST' ? 'permission' : 'not_found',
        message:
          method === 'POST'
            ? t('personalSource.errTokenPermission')
            : t('personalSource.errGistNotFound')
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        reason: 'unknown',
        message: t('personalSource.errHttp', { status: res.status })
      };
    }

    const data = (await res.json()) as GistApiResponse;
    return { ok: true, status: res.status, data };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 0,
        reason: 'network',
        message: t('personalSource.errTimeout')
      };
    }
    return {
      ok: false,
      status: 0,
      reason: 'network',
      message: t('personalSource.errNetwork')
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface PublishPersonalAltSourceOptions {
  favorites?: FavoriteRecord[];
  appCatalog?: Record<string, AppEntry>;
  customCatalog?: Record<string, AppEntry>;
  liveReleases?: Record<string, LiveReleaseInfo>;
  siteConfig?: Pick<SiteConfig, 'siteUrl'> | null;
  sourceName?: string;
  locale?: ResolvedLocale;
  token?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}

/**
 * Create or update the user's dedicated Secret Gist for personal AltSource subscription.
 * Enforces strict isolation from the cloud sync Gist (`getGistSyncMeta().gistId`).
 */
export async function publishPersonalAltSource(
  options: PublishPersonalAltSourceOptions = {}
): Promise<PersonalAltSourceSyncResult> {
  const current = getPersonalAltSourceState();
  const token = (options.token ?? getPersonalAltSourceToken()).trim();
  const nowMs = options.nowMs ?? Date.now();

  if (!token) {
    return {
      ok: false,
      status: 0,
      reason: 'no_token',
      message: t('personalSource.errNoToken'),
      state: current
    };
  }

  const favorites = options.favorites ?? getFavorites();
  const customCatalog = options.customCatalog ?? buildCustomSourceAppMap();
  const liveReleases = options.liveReleases ?? getCachedLiveReleases();
  const effectiveSourceName = options.sourceName?.trim() || current.sourceName;

  const built = buildPersonalAltSource({
    favorites,
    appCatalog: options.appCatalog,
    customCatalog,
    liveReleases,
    siteConfig: options.siteConfig,
    sourceName: effectiveSourceName,
    ownerLogin: current.ownerLogin,
    locale: options.locale
  });

  if (built.includedCount === 0) {
    return {
      ok: false,
      status: 0,
      reason: 'empty',
      message: t('personalSource.errNoValidApps'),
      state: current
    };
  }

  const syncGistId = getGistSyncMeta()?.gistId;
  let targetGistId = current.gistId?.trim() || '';

  // STRICT ISOLATION REDLINE: refuse to ever PATCH the cloud sync Gist
  if (isConflictingSyncGistId(targetGistId, syncGistId)) {
    targetGistId = '';
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const payloadFiles = {
    [PERSONAL_ALTSOURCE_FILENAME]: {
      content: built.json
    }
  };

  let created = false;
  let outcome: GistRequestOutcome;

  if (targetGistId) {
    outcome = await requestPersonalGistApi(
      `${GIST_API_BASE}/${encodeURIComponent(targetGistId)}`,
      token,
      'PATCH',
      {
        description: PERSONAL_ALTSOURCE_GIST_DESCRIPTION,
        files: payloadFiles
      },
      fetchImpl
    );
  } else {
    created = true;
    outcome = await requestPersonalGistApi(
      GIST_API_BASE,
      token,
      'POST',
      {
        description: PERSONAL_ALTSOURCE_GIST_DESCRIPTION,
        public: false,
        files: payloadFiles
      },
      fetchImpl
    );
  }

  if (!outcome.ok) {
    const failedState = updatePersonalAltSourceState({
      ...(effectiveSourceName ? { sourceName: effectiveSourceName } : {}),
      lastSyncAttemptAt: nowMs,
      lastError: outcome.message
    });
    return {
      ok: false,
      status: outcome.status,
      reason: outcome.reason,
      message: outcome.message,
      state: failedState
    };
  }

  const resolvedGistId = (outcome.data.id || targetGistId || '').trim();
  if (!resolvedGistId || isConflictingSyncGistId(resolvedGistId, syncGistId)) {
    const errMsg = t('personalSource.errIsolationViolation');
    const failedState = updatePersonalAltSourceState({
      lastSyncAttemptAt: nowMs,
      lastError: errMsg
    });
    return {
      ok: false,
      status: 500,
      reason: 'unknown',
      message: errMsg,
      state: failedState
    };
  }

  const ownerLogin = outcome.data.owner?.login?.trim() || current.ownerLogin;
  const fileInfo = outcome.data.files?.[PERSONAL_ALTSOURCE_FILENAME];
  const rawUrl = buildStableGistRawUrl({
    ownerLogin,
    gistId: resolvedGistId,
    rawUrlFromApi: fileInfo?.raw_url,
    filename: PERSONAL_ALTSOURCE_FILENAME
  });

  // Persist resolved sourceName on first creation so fingerprint stays stable without a ghost second push
  const resolvedStoredName = effectiveSourceName || (created ? built.document.name : current.sourceName);
  const nextState: PersonalAltSourceState = {
    gistId: resolvedGistId,
    ...(rawUrl ? { rawUrl } : current.rawUrl ? { rawUrl: current.rawUrl } : {}),
    ...(outcome.data.html_url ? { htmlUrl: outcome.data.html_url } : current.htmlUrl ? { htmlUrl: current.htmlUrl } : {}),
    ...(ownerLogin ? { ownerLogin } : {}),
    ...(resolvedStoredName ? { sourceName: resolvedStoredName } : {}),
    autoSync: created ? true : current.autoSync,
    lastFingerprint: built.fingerprint,
    lastSyncedAt: new Date(nowMs).toISOString(),
    lastSyncAttemptAt: nowMs
  };

  savePersonalAltSourceState(nextState);

  return {
    ok: true,
    created,
    state: getPersonalAltSourceState(),
    includedCount: built.includedCount,
    skippedCount: built.skippedCount
  };
}

let silentAutoSyncInFlight = false;

export interface AutoSyncPersonalAltSourceOptions extends PublishPersonalAltSourceOptions {
  /** Override minimum cooldown ms (defaults to 2 minutes). */
  minCooldownMs?: number;
}

/**
 * Silent background auto-sync with fingerprint diff + 2-minute cooldown guard.
 * Zero network requests when autoSync is off, gist is unbound, cooldown active, or fingerprint unchanged.
 * Never throws or surfaces blocking UI errors; records lastError silently.
 */
export async function maybeAutoSyncPersonalAltSource(
  options: AutoSyncPersonalAltSourceOptions = {}
): Promise<PersonalAltSourceSyncResult> {
  const current = getPersonalAltSourceState();
  if (!current.gistId) {
    return { ok: true, created: false, skipped: true, reason: 'no_gist', state: current };
  }
  if (!current.autoSync) {
    return { ok: true, created: false, skipped: true, reason: 'disabled', state: current };
  }

  const token = (options.token ?? getPersonalAltSourceToken()).trim();
  if (!token) {
    return { ok: true, created: false, skipped: true, reason: 'no_token', state: current };
  }

  const nowMs = options.nowMs ?? Date.now();
  const minCooldownMs = options.minCooldownMs ?? PERSONAL_ALTSOURCE_MIN_COOLDOWN_MS;
  if (
    typeof current.lastSyncAttemptAt === 'number' &&
    nowMs - current.lastSyncAttemptAt < minCooldownMs
  ) {
    return { ok: true, created: false, skipped: true, reason: 'cooldown', state: current };
  }

  if (silentAutoSyncInFlight) {
    return { ok: true, created: false, skipped: true, reason: 'in_flight', state: current };
  }

  const favorites = options.favorites ?? getFavorites();
  const customCatalog = options.customCatalog ?? buildCustomSourceAppMap();
  const liveReleases = options.liveReleases ?? getCachedLiveReleases();

  const built = buildPersonalAltSource({
    favorites,
    appCatalog: options.appCatalog,
    customCatalog,
    liveReleases,
    siteConfig: options.siteConfig,
    sourceName: options.sourceName ?? current.sourceName,
    ownerLogin: current.ownerLogin,
    locale: options.locale
  });

  if (built.includedCount === 0) {
    return { ok: true, created: false, skipped: true, reason: 'empty', state: current };
  }

  if (current.lastFingerprint && built.fingerprint === current.lastFingerprint) {
    return { ok: true, created: false, skipped: true, reason: 'unchanged', state: current };
  }

  silentAutoSyncInFlight = true;
  try {
    return await publishPersonalAltSource({
      ...options,
      favorites,
      customCatalog,
      liveReleases,
      token,
      nowMs
    });
  } finally {
    silentAutoSyncInFlight = false;
  }
}

export type AltSourceImportTarget = 'sidestore' | 'altstore' | 'feather';

export function buildSourceSchemeUrl(target: AltSourceImportTarget, sourceUrl: string): string {
  if (target === 'feather') {
    // FeatherApp.swift -> validatedScheme(after: "/source/") expects raw unencoded https:// URL
    return `feather://source/${sourceUrl}`;
  }
  const encoded = encodeURIComponent(sourceUrl);
  return target === 'sidestore'
    ? `sidestore://source?url=${encoded}`
    : `altstore://source?url=${encoded}`;
}

let autoSyncWatcherInstalled = false;
let favDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastObservedFavDigest = '';
let cachedCatalogForWatcher: Record<string, AppEntry> = {};

function computeFavDigest(favs: FavoriteRecord[]): string {
  return favs
    .filter((f) => f.type === 'app')
    .map((f) => `${f.canonicalId}:${f.snapshot.version || ''}:${f.snapshot.url || ''}`)
    .sort()
    .join('|');
}

/**
 * Trigger point A: called after fresh iOS catalog items are loaded.
 */
export function notifyCatalogLoadedForPersonalAltSource(items: AppEntry[]): void {
  if (!isBrowser() || !Array.isArray(items) || items.length === 0) return;
  const map: Record<string, AppEntry> = {};
  for (const item of items) {
    map[item.canonicalId] = item;
  }
  cachedCatalogForWatcher = map;

  const state = getPersonalAltSourceState();
  if (!state.gistId || !state.autoSync) return;

  void maybeAutoSyncPersonalAltSource({ appCatalog: map }).catch(() => {});
}

/**
 * Trigger point B: debounced 4s watcher for favorite additions/removals across the whole app.
 * Idempotent; safe to call once on app boot.
 */
export function installPersonalAltSourceAutoSyncWatcher(): void {
  if (autoSyncWatcherInstalled || !isBrowser()) return;
  autoSyncWatcherInstalled = true;
  lastObservedFavDigest = computeFavDigest(getFavorites());

  const onStorageChange = () => {
    const state = getPersonalAltSourceState();
    const nextDigest = computeFavDigest(getFavorites());
    if (nextDigest === lastObservedFavDigest) return;
    lastObservedFavDigest = nextDigest;

    if (!state.gistId || !state.autoSync) return;
    if (favDebounceTimer) clearTimeout(favDebounceTimer);
    favDebounceTimer = setTimeout(() => {
      favDebounceTimer = null;
      void maybeAutoSyncPersonalAltSource({
        appCatalog: cachedCatalogForWatcher
      }).catch(() => {});
    }, PERSONAL_ALTSOURCE_FAV_DEBOUNCE_MS);
  };

  window.addEventListener(STORAGE_CHANGE_EVENT, onStorageChange);
}
