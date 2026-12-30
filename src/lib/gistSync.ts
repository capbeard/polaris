import type {
  AppIconTheme,
  CustomSource,
  CustomSourceKind,
  ExportPayloadV4,
  FavoriteRecord,
  FavoriteType,
  IosSignerId,
  LanguagePref,
  OnboardingStatus,
  Platform,
  ThemeMode,
  UserPrefs
} from '@/types/contract';
import { detectCustomSourceKind } from './altsource';
import { t } from './i18n';
import { compareVersions } from './mirror';
import { sanitizeCustomSigner } from './native/signers';
import {
  VALID_IOS_SIGNERS,
  applyMergedBackupPayload,
  exportBackupJson,
  getDefaultPrefs,
  getGistSyncMeta,
  getGistSyncToken,
  setGistSyncMeta,
  setGistSyncToken,
  type GistSyncMeta
} from './storage';
import {
  isSafeHttpsUrl,
  isSafeSourceUrl,
  sanitizeAvatarSrc,
  sanitizeHttpsUrl,
  sanitizeTelegramUrl
} from './url';

export const GIST_SYNC_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=Polaris%20Sync&default_expires_at=none';
export const GIST_BACKUP_FILENAME = 'polaris-sync-backup.json';
export const GIST_BACKUP_DESCRIPTION = 'Polaris Sync Backup';
const GIST_API_BASE = 'https://api.github.com/gists';
const GIST_REQUEST_TIMEOUT_MS = 9500;

const VALID_FAVORITE_TYPES = new Set<FavoriteType>([
  'feed',
  'app',
  'guide',
  'docker',
  'enhancement'
]);

const VALID_SOURCE_KINDS = new Set<CustomSourceKind>([
  'altsource',
  'fdroid',
  'polaris',
  'newworld'
]);

const ONBOARDING_RANK: Record<OnboardingStatus, number> = {
  pending: 0,
  skipped: 1,
  done: 2
};

function parseTimestamp(iso?: string): number {
  if (!iso || typeof iso !== 'string') return Number.NaN;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function pickNewerIso(a?: string, b?: string): string | undefined {
  const ta = parseTimestamp(a);
  const tb = parseTimestamp(b);
  if (Number.isFinite(ta) && Number.isFinite(tb)) {
    return tb > ta ? b : a;
  }
  if (Number.isFinite(ta)) return a;
  if (Number.isFinite(tb)) return b;
  return a || b || undefined;
}

function pickEarlierIso(a?: string, b?: string): string | undefined {
  const ta = parseTimestamp(a);
  const tb = parseTimestamp(b);
  if (Number.isFinite(ta) && Number.isFinite(tb)) {
    return tb < ta ? b : a;
  }
  if (Number.isFinite(ta)) return a;
  if (Number.isFinite(tb)) return b;
  return a || b || undefined;
}

function isTelegramUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 't.me' || host === 'telegram.me' || host === 'telegram.dog';
  } catch {
    return false;
  }
}

/** Normalize a custom source URL for reliable cross-device deduplication. */
export function normalizeSourceUrlKey(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const proto = u.protocol.toLowerCase();
    const host = u.hostname.toLowerCase();
    const port =
      (proto === 'https:' && u.port === '443') || (proto === 'http:' && u.port === '80')
        ? ''
        : u.port
          ? `:${u.port}`
          : '';
    const pathname = u.pathname.replace(/\/+$/, '');
    return `${proto}//${host}${port}${pathname}${u.search}`;
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
}

function canonicalFavoriteKey(canonicalId: string): string {
  return /^(?:ios|android|docker):gh:/i.test(canonicalId)
    ? canonicalId.toLowerCase()
    : canonicalId;
}

function sanitizeFavoriteRecord(raw: unknown): FavoriteRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const type =
    typeof rec.type === 'string' && VALID_FAVORITE_TYPES.has(rec.type as FavoriteType)
      ? (rec.type as FavoriteType)
      : null;
  const id = typeof rec.id === 'string' ? rec.id.trim() : '';
  if (!type || !id) return null;

  const canonicalId =
    typeof rec.canonicalId === 'string' && rec.canonicalId.trim()
      ? rec.canonicalId.trim()
      : id.includes(':')
        ? id
        : type === 'app'
          ? `ios:${id}`
          : type === 'docker'
            ? `docker:${id}`
            : type === 'enhancement'
              ? `enh:${id}`
              : `${type}:${id}`;

  const snapRaw =
    rec.snapshot && typeof rec.snapshot === 'object'
      ? (rec.snapshot as Record<string, unknown>)
      : {};
  const rawUrl = typeof snapRaw.url === 'string' ? snapRaw.url.trim() : '';
  const rawIconUrl = typeof snapRaw.iconUrl === 'string' ? snapRaw.iconUrl.trim() : '';
  const rawRepoUrl = typeof snapRaw.repoUrl === 'string' ? snapRaw.repoUrl.trim() : '';
  const rawTelegramUrl = typeof snapRaw.telegramUrl === 'string' ? snapRaw.telegramUrl.trim() : '';

  const downloadedVersion =
    typeof rec.downloadedVersion === 'string' && rec.downloadedVersion.trim()
      ? rec.downloadedVersion.trim()
      : undefined;
  const trackedVersion =
    typeof rec.trackedVersion === 'string' && rec.trackedVersion.trim()
      ? rec.trackedVersion.trim()
      : downloadedVersion ||
        (typeof snapRaw.version === 'string' && snapRaw.version.trim()
          ? snapRaw.version.trim()
          : undefined);
  const pinnedAt =
    typeof rec.pinnedAt === 'string' && rec.pinnedAt.trim() ? rec.pinnedAt.trim() : undefined;

  return {
    canonicalId,
    type,
    id,
    starred: typeof rec.starred === 'boolean' ? rec.starred : true,
    savedAt: typeof rec.savedAt === 'string' && rec.savedAt.trim() ? rec.savedAt.trim() : new Date().toISOString(),
    ...(trackedVersion ? { trackedVersion } : {}),
    ...(downloadedVersion ? { downloadedVersion } : {}),
    ...(typeof rec.downloadedAt === 'string' && rec.downloadedAt.trim()
      ? { downloadedAt: rec.downloadedAt.trim() }
      : {}),
    ...(typeof rec.ignoredVersion === 'string' && rec.ignoredVersion.trim()
      ? { ignoredVersion: rec.ignoredVersion.trim() }
      : {}),
    ...(Boolean(rec.pinned || pinnedAt) ? { pinned: true } : {}),
    ...(pinnedAt ? { pinnedAt } : {}),
    ...(rec.trackingPaused === true ? { trackingPaused: true } : {}),
    snapshot: {
      title: typeof snapRaw.title === 'string' && snapRaw.title.trim() ? snapRaw.title.trim() : id,
      summary: typeof snapRaw.summary === 'string' ? snapRaw.summary : '',
      ...(typeof snapRaw.summaryEn === 'string' && snapRaw.summaryEn.trim()
        ? { summaryEn: snapRaw.summaryEn.trim() }
        : {}),
      category: typeof snapRaw.category === 'string' && snapRaw.category ? snapRaw.category : 'other',
      ...(rawUrl && isSafeSourceUrl(rawUrl) ? { url: rawUrl } : {}),
      ...(rawIconUrl && sanitizeAvatarSrc(rawIconUrl) ? { iconUrl: sanitizeAvatarSrc(rawIconUrl) } : {}),
      ...(typeof snapRaw.version === 'string' && snapRaw.version.trim()
        ? { version: snapRaw.version.trim() }
        : {}),
      ...(typeof snapRaw.stars === 'number' && Number.isFinite(snapRaw.stars) && snapRaw.stars > 0
        ? { stars: snapRaw.stars }
        : {}),
      ...(typeof snapRaw.sizeBytes === 'number' &&
      Number.isFinite(snapRaw.sizeBytes) &&
      snapRaw.sizeBytes > 0
        ? { sizeBytes: snapRaw.sizeBytes }
        : {}),
      ...(typeof snapRaw.updatedAt === 'string' && snapRaw.updatedAt.trim()
        ? { updatedAt: snapRaw.updatedAt.trim() }
        : {}),
      ...(typeof snapRaw.author === 'string' && snapRaw.author.trim()
        ? { author: snapRaw.author.trim() }
        : {}),
      ...(rawRepoUrl && isSafeHttpsUrl(rawRepoUrl) ? { repoUrl: rawRepoUrl } : {}),
      ...(rawTelegramUrl && sanitizeTelegramUrl(rawTelegramUrl)
        ? { telegramUrl: sanitizeTelegramUrl(rawTelegramUrl) }
        : {}),
      ...(typeof snapRaw.isOfficial === 'boolean' ? { isOfficial: snapRaw.isOfficial } : {}),
      ...(typeof snapRaw.archiveMonth === 'string' && snapRaw.archiveMonth
        ? { archiveMonth: snapRaw.archiveMonth }
        : {}),
      ...(Array.isArray(snapRaw.keyPoints)
        ? { keyPoints: snapRaw.keyPoints.filter((k): k is string => typeof k === 'string') }
        : {}),
      ...(typeof snapRaw.background === 'string' && snapRaw.background
        ? { background: snapRaw.background }
        : {}),
      ...(typeof snapRaw.sourceName === 'string' && snapRaw.sourceName
        ? { sourceName: snapRaw.sourceName }
        : {}),
      ...(typeof snapRaw.publishedAt === 'string' && snapRaw.publishedAt
        ? { publishedAt: snapRaw.publishedAt }
        : {}),
      ...(typeof snapRaw.feedId === 'string' && snapRaw.feedId ? { feedId: snapRaw.feedId } : {}),
      ...(typeof snapRaw.targetId === 'string' && snapRaw.targetId
        ? { targetId: snapRaw.targetId }
        : {})
    }
  };
}

function sanitizeCustomSourceRecord(raw: unknown): CustomSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (s.kind === 'telegram') return null;
  const url = typeof s.url === 'string' ? s.url.trim() : '';
  if (!isSafeSourceUrl(url) || isTelegramUrl(url)) return null;

  const detected = detectCustomSourceKind(url);
  const rawKind =
    typeof s.kind === 'string' && VALID_SOURCE_KINDS.has(s.kind as CustomSourceKind)
      ? (s.kind as CustomSourceKind)
      : detected?.kind || 'altsource';
  const kind: CustomSourceKind = rawKind === 'newworld' ? 'polaris' : rawKind;
  const platform: Platform = s.platform === 'android' ? 'android' : 'ios';
  const rawIcon = typeof s.iconUrl === 'string' ? s.iconUrl.trim() : '';
  const safeIcon = rawIcon ? sanitizeAvatarSrc(rawIcon) : undefined;
  const rawTint = typeof s.tintColor === 'string' ? s.tintColor.trim() : '';
  const safeTint = /^#[0-9a-f]{6}$/i.test(rawTint) ? rawTint.toLowerCase() : undefined;

  let fallbackName = detected?.name || url;
  try {
    fallbackName = detected?.name || new URL(url).hostname;
  } catch {
    // keep fallbackName
  }

  return {
    id:
      typeof s.id === 'string' && s.id.trim()
        ? s.id.trim()
        : `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : fallbackName,
    url,
    kind,
    platform,
    addedAt:
      typeof s.addedAt === 'string' && s.addedAt.trim()
        ? s.addedAt.trim()
        : new Date().toISOString(),
    ...(safeIcon ? { iconUrl: safeIcon } : {}),
    ...(safeTint ? { tintColor: safeTint } : {})
  };
}

/**
 * Sanitize UserPrefs with strict field allowlist so sensitive token fields
 * (e.g. token / githubToken / gistSyncToken) can never leak into sync payloads.
 */
export function sanitizeSyncPrefs(raw: unknown): UserPrefs {
  const defaults = getDefaultPrefs();
  if (!raw || typeof raw !== 'object') return defaults;
  const p = raw as Record<string, unknown>;

  const theme: ThemeMode =
    p.theme === 'dark' || p.theme === 'light' || p.theme === 'system' ? p.theme : defaults.theme;
  const language: LanguagePref =
    p.language === 'zh-CN' || p.language === 'en' || p.language === 'auto'
      ? p.language
      : (defaults.language ?? 'auto');
  const defaultHomeTab: 'apps' | 'favorites' =
    p.defaultHomeTab === 'favorites' ? 'favorites' : 'apps';
  const appIcon: AppIconTheme = p.appIcon === 'piggy' ? 'piggy' : 'pro';
  const customSigner = sanitizeCustomSigner(p.customSigner);
  const rawDefaultSigner: IosSignerId =
    typeof p.defaultSigner === 'string' && VALID_IOS_SIGNERS.has(p.defaultSigner as IosSignerId)
      ? (p.defaultSigner as IosSignerId)
      : 'lcsign';
  const defaultSigner: IosSignerId =
    rawDefaultSigner === 'custom' && !customSigner ? 'lcsign' : rawDefaultSigner;
  const platform: Platform =
    p.platform === 'ios' ||
    p.platform === 'android' ||
    p.platform === 'windows' ||
    p.platform === 'macos'
      ? p.platform
      : defaults.platform;

  const obRaw =
    p.onboarding && typeof p.onboarding === 'object'
      ? (p.onboarding as Record<string, unknown>)
      : {};
  const validOb = (v: unknown): OnboardingStatus =>
    v === 'done' || v === 'skipped' ? v : 'pending';

  const mRaw =
    p.mirror && typeof p.mirror === 'object' ? (p.mirror as Record<string, unknown>) : {};
  const tgRaw =
    p.telegramOverride && typeof p.telegramOverride === 'object'
      ? (p.telegramOverride as Record<string, unknown>)
      : {};

  const validHttps = (v: unknown): string => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s && isSafeHttpsUrl(s) ? s : '';
  };

  return {
    theme,
    language,
    defaultHomeTab,
    appIcon,
    defaultSigner,
    ...(customSigner ? { customSigner } : {}),
    platform,
    onboarding: {
      appsIos: validOb(obRaw.appsIos),
      appsAndroid: validOb(obRaw.appsAndroid),
      selfhost: validOb(obRaw.selfhost)
    },
    mirror: {
      enabled: typeof mRaw.enabled === 'boolean' ? mRaw.enabled : defaults.mirror.enabled,
      mode: mRaw.mode === 'manual' ? 'manual' : 'auto',
      activeMirrorId:
        typeof mRaw.activeMirrorId === 'string' && mRaw.activeMirrorId.trim()
          ? mRaw.activeMirrorId.trim()
          : defaults.mirror.activeMirrorId,
      customPrefix:
        typeof mRaw.customPrefix === 'string' &&
        (!mRaw.customPrefix.trim() || isSafeHttpsUrl(mRaw.customPrefix.trim()))
          ? mRaw.customPrefix.trim()
          : ''
    },
    telegramOverride: {
      channelUrl: validHttps(tgRaw.channelUrl),
      feedbackUrl: validHttps(tgRaw.feedbackUrl)
    },
    localUpdateNotifyEnabled:
      typeof p.localUpdateNotifyEnabled === 'boolean'
        ? p.localUpdateNotifyEnabled
        : defaults.localUpdateNotifyEnabled,
    resignReminderEnabled:
      typeof p.resignReminderEnabled === 'boolean'
        ? p.resignReminderEnabled
        : defaults.resignReminderEnabled,
    ...(typeof p.lastSignedAt === 'string' && p.lastSignedAt.trim()
      ? { lastSignedAt: p.lastSignedAt.trim() }
      : {})
  };
}

/**
 * Strictly sanitize any backup payload into a clean ExportPayloadV4.
 * Drops all non-whitelisted properties (including any accidental token fields).
 */
export function sanitizeSyncPayload(
  raw: unknown,
  nowIso: string = new Date().toISOString()
): ExportPayloadV4 {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawFavs = Array.isArray(obj.favorites)
    ? obj.favorites
    : Array.isArray(obj.nwFavorites)
      ? obj.nwFavorites
      : [];
  const rawSources = Array.isArray(obj.customSources)
    ? obj.customSources
    : Array.isArray(obj.nwCustomSources)
      ? obj.nwCustomSources
      : [];
  const rawPrefs =
    obj.prefs && typeof obj.prefs === 'object'
      ? obj.prefs
      : obj.nwPrefs && typeof obj.nwPrefs === 'object'
        ? obj.nwPrefs
        : undefined;

  const favMap = new Map<string, FavoriteRecord>();
  for (const item of rawFavs) {
    const clean = sanitizeFavoriteRecord(item);
    if (!clean) continue;
    const key = canonicalFavoriteKey(clean.canonicalId);
    if (!favMap.has(key)) favMap.set(key, clean);
  }

  const srcMap = new Map<string, CustomSource>();
  for (const item of rawSources) {
    const clean = sanitizeCustomSourceRecord(item);
    if (!clean) continue;
    const key = normalizeSourceUrlKey(clean.url);
    if (!srcMap.has(key)) srcMap.set(key, clean);
  }

  return {
    app: 'polaris',
    version: 4,
    exportedAt:
      typeof obj.exportedAt === 'string' && obj.exportedAt.trim() ? obj.exportedAt.trim() : nowIso,
    prefs: sanitizeSyncPrefs(rawPrefs),
    syncMeta: {
      provider: 'gist',
      lastSyncedAt: nowIso
    },
    favorites: Array.from(favMap.values()),
    customSources: Array.from(srcMap.values())
  };
}

function pickHigherVersion(
  aVer?: string,
  aTime?: string,
  bVer?: string,
  bTime?: string
): { version?: string; time?: string; winner: 'a' | 'b' | 'none' } {
  const va = aVer?.trim();
  const vb = bVer?.trim();
  if (!va && !vb) return { version: undefined, time: undefined, winner: 'none' };
  if (va && !vb) return { version: va, time: aTime, winner: 'a' };
  if (!va && vb) return { version: vb, time: bTime, winner: 'b' };

  const cmpAB = compareVersions(va!, vb!);
  if (cmpAB === 'update') {
    return { version: vb, time: bTime || aTime, winner: 'b' };
  }
  const cmpBA = compareVersions(vb!, va!);
  if (cmpBA === 'update') {
    return { version: va, time: aTime || bTime, winner: 'a' };
  }

  const ta = parseTimestamp(aTime);
  const tb = parseTimestamp(bTime);
  if (Number.isFinite(tb) && (!Number.isFinite(ta) || tb > ta)) {
    return { version: vb, time: bTime, winner: 'b' };
  }
  return { version: va, time: aTime || bTime, winner: 'a' };
}

function mergeTwoFavorites(local: FavoriteRecord, remote: FavoriteRecord): FavoriteRecord {
  const localActivityTime = local.downloadedAt || local.savedAt;
  const remoteActivityTime = remote.downloadedAt || remote.savedAt;

  // 1. downloadedVersion & downloadedAt: higher version wins; tie/unknown -> newer downloadedAt / savedAt
  const dlPick = pickHigherVersion(
    local.downloadedVersion,
    localActivityTime,
    remote.downloadedVersion,
    remoteActivityTime
  );
  const downloadedVersion = dlPick.version;
  const downloadedAt =
    dlPick.winner === 'b'
      ? remote.downloadedAt || local.downloadedAt
      : dlPick.winner === 'a'
        ? local.downloadedAt || remote.downloadedAt
        : pickNewerIso(local.downloadedAt, remote.downloadedAt);

  // 2. trackedVersion: highest among local tracked, remote tracked, and winning downloadedVersion
  const trackedPick1 = pickHigherVersion(
    local.trackedVersion,
    localActivityTime,
    remote.trackedVersion,
    remoteActivityTime
  );
  const trackedPick2 = pickHigherVersion(
    trackedPick1.version,
    trackedPick1.time,
    downloadedVersion,
    downloadedAt
  );
  const trackedVersion = trackedPick2.version;

  // 3. pinnedAt & pinned: keep pinnedAt from either side (newer timestamp wins)
  const pinnedAt = pickNewerIso(local.pinnedAt, remote.pinnedAt);
  const pinned = Boolean(pinnedAt || local.pinned || remote.pinned);

  // 4. trackingPaused: preserve pause flag if enabled on either side
  const trackingPaused = Boolean(local.trackingPaused || remote.trackingPaused) ? true : undefined;

  // 5. ignoredVersion: pick higher ignored version, then drop if already reached/surpassed by baseline
  const ignoredPick = pickHigherVersion(
    local.ignoredVersion,
    localActivityTime,
    remote.ignoredVersion,
    remoteActivityTime
  );
  let ignoredVersion = ignoredPick.version;
  const baselineVersion = downloadedVersion || trackedVersion;
  if (ignoredVersion && baselineVersion) {
    if (compareVersions(baselineVersion, ignoredVersion) !== 'update') {
      ignoredVersion = undefined;
    }
  }

  // 6. snapshot: prefer fresher metadata while backfilling missing fields from the other side
  const localSnapTime = parseTimestamp(local.snapshot.updatedAt || localActivityTime);
  const remoteSnapTime = parseTimestamp(remote.snapshot.updatedAt || remoteActivityTime);
  const remoteSnapFresher =
    dlPick.winner === 'b' ||
    (dlPick.winner !== 'a' &&
      Number.isFinite(remoteSnapTime) &&
      (!Number.isFinite(localSnapTime) || remoteSnapTime > localSnapTime));

  const primarySnap = remoteSnapFresher ? remote.snapshot : local.snapshot;
  const secondarySnap = remoteSnapFresher ? local.snapshot : remote.snapshot;

  const snapVerPick = pickHigherVersion(
    primarySnap.version,
    primarySnap.updatedAt,
    secondarySnap.version,
    secondarySnap.updatedAt
  );

  const mergedSnapshot: FavoriteRecord['snapshot'] = {
    ...secondarySnap,
    ...primarySnap,
    title: primarySnap.title || secondarySnap.title,
    summary: primarySnap.summary || secondarySnap.summary,
    ...(primarySnap.summaryEn || secondarySnap.summaryEn
      ? { summaryEn: primarySnap.summaryEn || secondarySnap.summaryEn }
      : {}),
    category:
      primarySnap.category && primarySnap.category !== 'other'
        ? primarySnap.category
        : secondarySnap.category || primarySnap.category,
    ...(primarySnap.url || secondarySnap.url
      ? { url: primarySnap.url || secondarySnap.url }
      : {}),
    ...(primarySnap.iconUrl || secondarySnap.iconUrl
      ? { iconUrl: primarySnap.iconUrl || secondarySnap.iconUrl }
      : {}),
    ...(snapVerPick.version ? { version: snapVerPick.version } : {}),
    ...(primarySnap.stars ?? secondarySnap.stars
      ? { stars: Math.max(primarySnap.stars ?? 0, secondarySnap.stars ?? 0) || undefined }
      : {}),
    ...(primarySnap.sizeBytes || secondarySnap.sizeBytes
      ? { sizeBytes: primarySnap.sizeBytes || secondarySnap.sizeBytes }
      : {}),
    ...(pickNewerIso(primarySnap.updatedAt, secondarySnap.updatedAt)
      ? { updatedAt: pickNewerIso(primarySnap.updatedAt, secondarySnap.updatedAt) }
      : {}),
    ...(primarySnap.author || secondarySnap.author
      ? { author: primarySnap.author || secondarySnap.author }
      : {}),
    ...(primarySnap.repoUrl || secondarySnap.repoUrl
      ? { repoUrl: primarySnap.repoUrl || secondarySnap.repoUrl }
      : {}),
    ...(primarySnap.telegramUrl || secondarySnap.telegramUrl
      ? { telegramUrl: primarySnap.telegramUrl || secondarySnap.telegramUrl }
      : {}),
    ...(typeof primarySnap.isOfficial === 'boolean'
      ? { isOfficial: primarySnap.isOfficial }
      : typeof secondarySnap.isOfficial === 'boolean'
        ? { isOfficial: secondarySnap.isOfficial }
        : {})
  };

  return {
    canonicalId: local.canonicalId || remote.canonicalId,
    type: local.type,
    id: local.id || remote.id,
    starred: true,
    savedAt: pickEarlierIso(local.savedAt, remote.savedAt) || local.savedAt || remote.savedAt,
    ...(trackedVersion ? { trackedVersion } : {}),
    ...(downloadedVersion ? { downloadedVersion } : {}),
    ...(downloadedAt ? { downloadedAt } : {}),
    ...(ignoredVersion ? { ignoredVersion } : {}),
    ...(pinned ? { pinned: true } : {}),
    ...(pinnedAt ? { pinnedAt } : {}),
    ...(trackingPaused ? { trackingPaused: true } : {}),
    snapshot: mergedSnapshot
  };
}

/** Lossless union merge of favorites by canonicalId. */
export function mergeFavorites(
  localList: readonly FavoriteRecord[],
  remoteList: readonly FavoriteRecord[]
): FavoriteRecord[] {
  const map = new Map<string, FavoriteRecord>();
  const order: string[] = [];

  for (const rawItem of localList) {
    const clean = sanitizeFavoriteRecord(rawItem);
    if (!clean) continue;
    const key = canonicalFavoriteKey(clean.canonicalId);
    if (!map.has(key)) {
      order.push(key);
      map.set(key, clean);
    } else {
      map.set(key, mergeTwoFavorites(map.get(key)!, clean));
    }
  }

  for (const rawItem of remoteList) {
    const clean = sanitizeFavoriteRecord(rawItem);
    if (!clean) continue;
    const key = canonicalFavoriteKey(clean.canonicalId);
    if (!map.has(key)) {
      order.push(key);
      map.set(key, clean);
    } else {
      map.set(key, mergeTwoFavorites(map.get(key)!, clean));
    }
  }

  return order.map((k) => map.get(k)!);
}

function isHostnameFallbackName(name: string, url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return name.trim().toLowerCase() === host;
  } catch {
    return false;
  }
}

function mergeTwoSources(local: CustomSource, remote: CustomSource): CustomSource {
  const tLocal = parseTimestamp(local.addedAt);
  const tRemote = parseTimestamp(remote.addedAt);
  const remoteNewer = Number.isFinite(tRemote) && (!Number.isFinite(tLocal) || tRemote > tLocal);

  const primary = remoteNewer ? remote : local;
  const secondary = remoteNewer ? local : remote;

  let chosenName = primary.name;
  if (isHostnameFallbackName(primary.name, primary.url) && !isHostnameFallbackName(secondary.name, secondary.url)) {
    chosenName = secondary.name;
  }

  const iconUrl = primary.iconUrl || secondary.iconUrl;
  const tintColor = primary.tintColor || secondary.tintColor;

  return {
    id: local.id || remote.id,
    name: chosenName || secondary.name || local.name,
    url: local.url,
    kind: primary.kind === 'newworld' ? 'polaris' : primary.kind,
    platform: local.platform || remote.platform,
    addedAt: pickNewerIso(local.addedAt, remote.addedAt) || local.addedAt,
    ...(iconUrl ? { iconUrl } : {}),
    ...(tintColor ? { tintColor } : {})
  };
}

/** Lossless union merge of custom sources deduplicated by normalized URL. */
export function mergeCustomSources(
  localList: readonly CustomSource[],
  remoteList: readonly CustomSource[]
): CustomSource[] {
  const map = new Map<string, CustomSource>();
  const order: string[] = [];

  for (const rawItem of localList) {
    const clean = sanitizeCustomSourceRecord(rawItem);
    if (!clean) continue;
    const key = normalizeSourceUrlKey(clean.url);
    if (!map.has(key)) {
      order.push(key);
      map.set(key, clean);
    } else {
      map.set(key, mergeTwoSources(map.get(key)!, clean));
    }
  }

  for (const rawItem of remoteList) {
    const clean = sanitizeCustomSourceRecord(rawItem);
    if (!clean) continue;
    const key = normalizeSourceUrlKey(clean.url);
    if (!map.has(key)) {
      order.push(key);
      map.set(key, clean);
    } else {
      map.set(key, mergeTwoSources(map.get(key)!, clean));
    }
  }

  return order.map((k) => map.get(k)!);
}

/**
 * Merge preferences conservatively: keep local customized settings intact,
 * and adopt remote non-default settings when local is still at default.
 */
export function mergeUserPrefs(localRaw: unknown, remoteRaw?: unknown): UserPrefs {
  const defaults = getDefaultPrefs();
  const local = sanitizeSyncPrefs(localRaw);
  const remote = remoteRaw ? sanitizeSyncPrefs(remoteRaw) : defaults;

  const pickField = <T>(localVal: T, remoteVal: T, defaultVal: T): T => {
    if (localVal !== defaultVal) return localVal;
    if (remoteVal !== defaultVal) return remoteVal;
    return localVal;
  };

  const pickOnboarding = (a: OnboardingStatus, b: OnboardingStatus): OnboardingStatus =>
    ONBOARDING_RANK[b] > ONBOARDING_RANK[a] ? b : a;

  const localMirrorCustomized =
    local.mirror.enabled !== defaults.mirror.enabled ||
    local.mirror.mode !== defaults.mirror.mode ||
    local.mirror.activeMirrorId !== defaults.mirror.activeMirrorId ||
    Boolean(local.mirror.customPrefix);

  const remoteMirrorCustomized =
    remote.mirror.enabled !== defaults.mirror.enabled ||
    remote.mirror.mode !== defaults.mirror.mode ||
    remote.mirror.activeMirrorId !== defaults.mirror.activeMirrorId ||
    Boolean(remote.mirror.customPrefix);

  const mergedLastSignedAt = pickNewerIso(local.lastSignedAt, remote.lastSignedAt);
  const mergedCustomSigner = local.customSigner || remote.customSigner || undefined;
  const rawMergedDefaultSigner = pickField(
    local.defaultSigner ?? 'lcsign',
    remote.defaultSigner ?? 'lcsign',
    defaults.defaultSigner ?? 'lcsign'
  );
  const mergedDefaultSigner: IosSignerId =
    rawMergedDefaultSigner === 'custom' && !mergedCustomSigner
      ? 'lcsign'
      : rawMergedDefaultSigner;

  return {
    theme: pickField(local.theme, remote.theme, defaults.theme),
    language: pickField(
      local.language ?? 'auto',
      remote.language ?? 'auto',
      defaults.language ?? 'auto'
    ),
    defaultHomeTab: pickField(
      local.defaultHomeTab ?? 'apps',
      remote.defaultHomeTab ?? 'apps',
      defaults.defaultHomeTab ?? 'apps'
    ),
    appIcon: pickField(
      local.appIcon ?? 'pro',
      remote.appIcon ?? 'pro',
      defaults.appIcon ?? 'pro'
    ),
    defaultSigner: mergedDefaultSigner,
    ...(mergedCustomSigner ? { customSigner: mergedCustomSigner } : {}),
    platform: pickField(local.platform, remote.platform, defaults.platform),
    onboarding: {
      appsIos: pickOnboarding(local.onboarding.appsIos, remote.onboarding.appsIos),
      appsAndroid: pickOnboarding(local.onboarding.appsAndroid, remote.onboarding.appsAndroid),
      selfhost: pickOnboarding(local.onboarding.selfhost, remote.onboarding.selfhost)
    },
    mirror: localMirrorCustomized
      ? local.mirror
      : remoteMirrorCustomized
        ? remote.mirror
        : local.mirror,
    telegramOverride: {
      channelUrl: local.telegramOverride?.channelUrl || remote.telegramOverride?.channelUrl || '',
      feedbackUrl: local.telegramOverride?.feedbackUrl || remote.telegramOverride?.feedbackUrl || ''
    },
    localUpdateNotifyEnabled: pickField(
      Boolean(local.localUpdateNotifyEnabled),
      Boolean(remote.localUpdateNotifyEnabled),
      Boolean(defaults.localUpdateNotifyEnabled)
    ),
    resignReminderEnabled: pickField(
      Boolean(local.resignReminderEnabled),
      Boolean(remote.resignReminderEnabled),
      Boolean(defaults.resignReminderEnabled)
    ),
    ...(mergedLastSignedAt ? { lastSignedAt: mergedLastSignedAt } : {})
  };
}

/**
 * Pure two-way lossless merge of local & remote backup payloads.
 * Strictly strips any sensitive token fields before returning.
 */
export function mergeSyncPayloads(
  localRaw: unknown,
  remoteRaw: unknown,
  nowIso: string = new Date().toISOString()
): ExportPayloadV4 {
  const cleanLocal = sanitizeSyncPayload(localRaw, nowIso);
  const cleanRemote = sanitizeSyncPayload(remoteRaw, nowIso);

  return {
    app: 'polaris',
    version: 4,
    exportedAt: nowIso,
    prefs: mergeUserPrefs(cleanLocal.prefs, cleanRemote.prefs),
    syncMeta: {
      provider: 'gist',
      lastSyncedAt: nowIso
    },
    favorites: mergeFavorites(cleanLocal.favorites, cleanRemote.favorites),
    customSources: mergeCustomSources(cleanLocal.customSources, cleanRemote.customSources)
  };
}

export interface GistSyncResult {
  ok: boolean;
  action?: 'created' | 'merged' | 'restored' | 'overwritten';
  message: string;
  meta?: GistSyncMeta;
  favoritesCount?: number;
  sourcesCount?: number;
}

interface GistFileRaw {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GistApiRecord {
  id?: string;
  public?: boolean;
  html_url?: string;
  files?: Record<string, GistFileRaw | undefined>;
}

type FetchApiOutcome<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; message: string };

async function fetchGitHubApi<T>(
  url: string,
  token: string,
  init: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {}
): Promise<FetchApiOutcome<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GIST_REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    let bodyStr: string | undefined;
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(init.body);
    }

    const res = await fetch(url, {
      method: init.method || 'GET',
      headers,
      body: bodyStr,
      signal: controller.signal
    });

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        message: t('gist.errTokenInvalid')
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        message: t('gist.errTokenScopeOrRate')
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        status: 404,
        message: init.method === 'POST' ? t('gist.errCreateNoScope') : t('gist.errNotFound')
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: t('gist.errHttp', { status: res.status })
      };
    }

    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 0,
        message: t('gist.errTimeout')
      };
    }
    return {
      ok: false,
      status: 0,
      message: t('gist.errNetwork')
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRawGistText(rawUrl: string): Promise<string | null> {
  const safeUrl = sanitizeHttpsUrl(rawUrl);
  if (!safeUrl) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GIST_REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(safeUrl, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function discoverPrivateSyncGist(
  token: string
): Promise<{ ok: true; gist: GistApiRecord | null } | { ok: false; status: number; message: string }> {
  const res = await fetchGitHubApi<GistApiRecord[]>(`${GIST_API_BASE}?per_page=100`, token);
  if (!res.ok) return res;
  if (!Array.isArray(res.data)) {
    return { ok: false, status: 500, message: t('gist.errBadList') };
  }
  const match =
    res.data.find(
      (g) =>
        g &&
        g.public === false &&
        typeof g.id === 'string' &&
        g.id.trim().length > 0 &&
        Boolean(g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_BACKUP_FILENAME))
    ) || null;
  return { ok: true, gist: match };
}

async function fetchRemoteBackupByGistId(
  token: string,
  gistId: string
): Promise<
  | { ok: true; gistId: string; htmlUrl?: string; payload: unknown }
  | { ok: false; status: number; message: string }
> {
  const res = await fetchGitHubApi<GistApiRecord>(
    `${GIST_API_BASE}/${encodeURIComponent(gistId)}`,
    token
  );
  if (!res.ok) return res;

  const file = res.data.files?.[GIST_BACKUP_FILENAME];
  if (!file) {
    return {
      ok: false,
      status: 404,
      message: t('gist.errMissingFile', { file: GIST_BACKUP_FILENAME })
    };
  }

  let content = typeof file.content === 'string' ? file.content : '';
  if (file.truncated && file.raw_url) {
    const fullText = await fetchRawGistText(file.raw_url);
    if (fullText !== null) content = fullText;
  }

  if (!content.trim()) {
    return { ok: true, gistId, htmlUrl: res.data.html_url, payload: {} };
  }

  try {
    const parsed: unknown = JSON.parse(content);
    return { ok: true, gistId, htmlUrl: res.data.html_url, payload: parsed };
  } catch {
    return {
      ok: false,
      status: 422,
      message: t('gist.errCorruptJson')
    };
  }
}

async function createPrivateSyncGist(
  token: string,
  payload: ExportPayloadV4
): Promise<{ ok: true; gistId: string; htmlUrl?: string } | { ok: false; status: number; message: string }> {
  const res = await fetchGitHubApi<GistApiRecord>(GIST_API_BASE, token, {
    method: 'POST',
    body: {
      description: GIST_BACKUP_DESCRIPTION,
      public: false,
      files: {
        [GIST_BACKUP_FILENAME]: {
          content: JSON.stringify(payload, null, 2)
        }
      }
    }
  });
  if (!res.ok) return res;
  const id = typeof res.data.id === 'string' ? res.data.id.trim() : '';
  if (!id) {
    return { ok: false, status: 500, message: t('gist.errCreateNoId') };
  }
  return { ok: true, gistId: id, htmlUrl: res.data.html_url };
}

async function patchPrivateSyncGist(
  token: string,
  gistId: string,
  payload: ExportPayloadV4
): Promise<{ ok: true; gistId: string; htmlUrl?: string } | { ok: false; status: number; message: string }> {
  const res = await fetchGitHubApi<GistApiRecord>(
    `${GIST_API_BASE}/${encodeURIComponent(gistId)}`,
    token,
    {
      method: 'PATCH',
      body: {
        description: GIST_BACKUP_DESCRIPTION,
        files: {
          [GIST_BACKUP_FILENAME]: {
            content: JSON.stringify(payload, null, 2)
          }
        }
      }
    }
  );
  if (!res.ok) return res;
  return { ok: true, gistId, htmlUrl: res.data.html_url };
}

function buildMetaAndCommit(
  gistId: string,
  nowIso: string,
  payload: ExportPayloadV4,
  htmlUrl?: string
): GistSyncMeta {
  const meta: GistSyncMeta = {
    gistId,
    lastSyncedAt: nowIso,
    ...(htmlUrl ? { htmlUrl } : {}),
    lastFavoritesCount: payload.favorites.length,
    lastSourcesCount: payload.customSources.length
  };
  setGistSyncMeta(meta);
  return meta;
}

async function runDiscoverAndTwoWaySync(
  token: string,
  persistTokenOnSuccess: boolean
): Promise<GistSyncResult> {
  const nowIso = new Date().toISOString();
  const discovered = await discoverPrivateSyncGist(token);
  if (!discovered.ok) {
    return { ok: false, message: discovered.message };
  }

  const localBackup = sanitizeSyncPayload(exportBackupJson(), nowIso);

  if (discovered.gist?.id) {
    const remoteRes = await fetchRemoteBackupByGistId(token, discovered.gist.id);
    if (!remoteRes.ok) {
      return { ok: false, message: remoteRes.message };
    }

    const merged = mergeSyncPayloads(localBackup, remoteRes.payload, nowIso);
    const patched = await patchPrivateSyncGist(token, remoteRes.gistId, merged);
    if (!patched.ok) {
      return { ok: false, message: patched.message };
    }

    const applied = applyMergedBackupPayload(merged);
    if (!applied.ok) {
      return { ok: false, message: t('gist.errStorageFull') };
    }

    if (persistTokenOnSuccess) {
      setGistSyncToken(token);
    }
    const meta = buildMetaAndCommit(
      patched.gistId,
      nowIso,
      merged,
      patched.htmlUrl || remoteRes.htmlUrl
    );
    return {
      ok: true,
      action: 'merged',
      message: t('gist.okMergedFull', {
        favs: applied.favoritesCount,
        sources: applied.sourcesCount
      }),
      meta,
      favoritesCount: applied.favoritesCount,
      sourcesCount: applied.sourcesCount
    };
  }

  const created = await createPrivateSyncGist(token, localBackup);
  if (!created.ok) {
    return { ok: false, message: created.message };
  }

  if (persistTokenOnSuccess) {
    setGistSyncToken(token);
  }
  const meta = buildMetaAndCommit(created.gistId, nowIso, localBackup, created.htmlUrl);
  return {
    ok: true,
    action: 'created',
    message: t('gist.okCreated', {
      favs: localBackup.favorites.length,
      sources: localBackup.customSources.length
    }),
    meta,
    favoritesCount: localBackup.favorites.length,
    sourcesCount: localBackup.customSources.length
  };
}

/**
 * First-time connect & sync: validates token, discovers existing private Gist or creates one,
 * merges & writes back, and only saves the token locally after API verification succeeds.
 */
export async function connectAndSyncGist(rawToken: string): Promise<GistSyncResult> {
  const token = rawToken.trim();
  if (!token) {
    return { ok: false, message: t('settings.gistPasteFirst') };
  }
  return runDiscoverAndTwoWaySync(token, true);
}

/**
 * Subsequent one-tap two-way sync using saved token & gistId.
 * Automatically re-discovers or recreates a private Gist if remote returns 404.
 */
export async function syncNowGist(): Promise<GistSyncResult> {
  const token = getGistSyncToken();
  if (!token) {
    return { ok: false, message: t('gist.errNoTokenConnect') };
  }

  const savedMeta = getGistSyncMeta();
  if (!savedMeta?.gistId) {
    return runDiscoverAndTwoWaySync(token, false);
  }

  const nowIso = new Date().toISOString();
  const remoteRes = await fetchRemoteBackupByGistId(token, savedMeta.gistId);
  if (!remoteRes.ok) {
    if (remoteRes.status === 404) {
      return runDiscoverAndTwoWaySync(token, false);
    }
    return { ok: false, message: remoteRes.message };
  }

  const localBackup = sanitizeSyncPayload(exportBackupJson(), nowIso);
  const merged = mergeSyncPayloads(localBackup, remoteRes.payload, nowIso);
  const patched = await patchPrivateSyncGist(token, remoteRes.gistId, merged);
  if (!patched.ok) {
    if (patched.status === 404) {
      return runDiscoverAndTwoWaySync(token, false);
    }
    return { ok: false, message: patched.message };
  }

  const applied = applyMergedBackupPayload(merged);
  if (!applied.ok) {
    return { ok: false, message: t('gist.errStorageFull') };
  }

  const meta = buildMetaAndCommit(
    patched.gistId,
    nowIso,
    merged,
    patched.htmlUrl || remoteRes.htmlUrl || savedMeta.htmlUrl
  );
  return {
    ok: true,
    action: 'merged',
    message: t('gist.okMergedShort', {
      favs: applied.favoritesCount,
      sources: applied.sourcesCount
    }),
    meta,
    favoritesCount: applied.favoritesCount,
    sourcesCount: applied.sourcesCount
  };
}

/** Pull remote Gist and losslessly merge into local storage without writing back to cloud. */
export async function restoreFromGistMerge(): Promise<GistSyncResult> {
  const token = getGistSyncToken();
  if (!token) {
    return { ok: false, message: t('gist.errNoToken') };
  }

  const nowIso = new Date().toISOString();
  let gistId = getGistSyncMeta()?.gistId || '';
  let remoteRes = gistId ? await fetchRemoteBackupByGistId(token, gistId) : null;

  if (!remoteRes || (!remoteRes.ok && remoteRes.status === 404)) {
    const discovered = await discoverPrivateSyncGist(token);
    if (!discovered.ok) return { ok: false, message: discovered.message };
    if (!discovered.gist?.id) {
      return { ok: false, message: t('gist.errNoRemoteBackup') };
    }
    gistId = discovered.gist.id;
    remoteRes = await fetchRemoteBackupByGistId(token, gistId);
  }

  if (!remoteRes.ok) {
    return { ok: false, message: remoteRes.message };
  }

  const localBackup = sanitizeSyncPayload(exportBackupJson(), nowIso);
  const merged = mergeSyncPayloads(localBackup, remoteRes.payload, nowIso);
  const applied = applyMergedBackupPayload(merged);
  if (!applied.ok) {
    return { ok: false, message: t('gist.errRestoreStorageFull') };
  }

  const meta = buildMetaAndCommit(remoteRes.gistId, nowIso, merged, remoteRes.htmlUrl);
  return {
    ok: true,
    action: 'restored',
    message: t('gist.okRestored', {
      favs: applied.favoritesCount,
      sources: applied.sourcesCount
    }),
    meta,
    favoritesCount: applied.favoritesCount,
    sourcesCount: applied.sourcesCount
  };
}

/** Force-push local data to overwrite the remote private Gist. */
export async function overwriteGistWithLocal(): Promise<GistSyncResult> {
  const token = getGistSyncToken();
  if (!token) {
    return { ok: false, message: t('gist.errNoToken') };
  }

  const nowIso = new Date().toISOString();
  const localBackup = sanitizeSyncPayload(exportBackupJson(), nowIso);
  const savedMeta = getGistSyncMeta();

  if (savedMeta?.gistId) {
    const patched = await patchPrivateSyncGist(token, savedMeta.gistId, localBackup);
    if (patched.ok) {
      const meta = buildMetaAndCommit(
        patched.gistId,
        nowIso,
        localBackup,
        patched.htmlUrl || savedMeta.htmlUrl
      );
      return {
        ok: true,
        action: 'overwritten',
        message: t('gist.okOverwritten', {
          favs: localBackup.favorites.length,
          sources: localBackup.customSources.length
        }),
        meta,
        favoritesCount: localBackup.favorites.length,
        sourcesCount: localBackup.customSources.length
      };
    }
    if (patched.status !== 404) {
      return { ok: false, message: patched.message };
    }
  }

  const discovered = await discoverPrivateSyncGist(token);
  if (!discovered.ok) return { ok: false, message: discovered.message };

  if (discovered.gist?.id) {
    const patched = await patchPrivateSyncGist(token, discovered.gist.id, localBackup);
    if (!patched.ok) return { ok: false, message: patched.message };
    const meta = buildMetaAndCommit(
      patched.gistId,
      nowIso,
      localBackup,
      patched.htmlUrl || discovered.gist.html_url
    );
    return {
      ok: true,
      action: 'overwritten',
      message: t('gist.okOverwritten', {
        favs: localBackup.favorites.length,
        sources: localBackup.customSources.length
      }),
      meta,
      favoritesCount: localBackup.favorites.length,
      sourcesCount: localBackup.customSources.length
    };
  }

  const created = await createPrivateSyncGist(token, localBackup);
  if (!created.ok) return { ok: false, message: created.message };
  const meta = buildMetaAndCommit(created.gistId, nowIso, localBackup, created.htmlUrl);
  return {
    ok: true,
    action: 'created',
    message: t('gist.okCreatedLocal', {
      favs: localBackup.favorites.length,
      sources: localBackup.customSources.length
    }),
    meta,
    favoritesCount: localBackup.favorites.length,
    sourcesCount: localBackup.customSources.length
  };
}
