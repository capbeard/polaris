import { CapacitorHttp } from '@capacitor/core';
import type { AppEntry, Channel, CustomSourceKind, InstallHint } from '@/types/contract';
import { classifyAppCategory } from './classify';
import { enforceChannelVersionSafety } from './githubReleases';
import { t } from './i18n';
import { isNativeApp } from './native/platform';
import { parseValidReleaseTimestamp } from './time';
import {
  isGitHubAvatarUrl,
  isPolarisSelfApp,
  isSafeSourceUrl,
  sanitizeHttpsUrl,
  sanitizeSourceUrl,
  sanitizeTelegramUrl
} from './url';

export interface DetectedSourceInfo {
  kind: CustomSourceKind;
  name: string;
  normalizedUrl: string;
  previewUrl?: string;
}

function cleanSourceNotes(raw: unknown, maxLen = 1200): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\uFE0F\u200D]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen).trim()}...` : cleaned;
}

function deriveRepoFromUrl(raw?: string): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  const match = raw.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:\/|$)/i);
  if (!match) return undefined;
  return `https://github.com/${match[1].replace(/\.git$/i, '')}`;
}

const INLINE_TG_URL_RE = /(?:https:\/\/(?:t\.me|telegram\.me)\/[^\s<>"')\]，。；]+|tg:\/\/[^\s<>"')\]，。；]+)/i;

function extractTelegramUrlFromObj(
  obj: Record<string, unknown>,
  latestVerObj?: Record<string, unknown>
): string | undefined {
  const explicitKeys = [
    'telegramURL',
    'telegramUrl',
    'telegram',
    'tgURL',
    'tgUrl',
    'channelURL',
    'channelUrl',
    'postURL',
    'postUrl',
    'sourceURL',
    'sourceUrl',
    'repoUrl',
    'repoURL',
    'website',
    'websiteURL'
  ];
  for (const key of explicitKeys) {
    const val = obj[key];
    if (typeof val === 'string') {
      const safe = sanitizeTelegramUrl(val);
      if (safe) return safe;
    }
    const verVal = latestVerObj?.[key];
    if (typeof verVal === 'string') {
      const safe = sanitizeTelegramUrl(verVal);
      if (safe) return safe;
    }
  }

  const textCandidates = [
    obj.versionDescription,
    obj.localizedDescription,
    obj.description,
    obj.subtitle,
    latestVerObj?.localizedDescription,
    latestVerObj?.description
  ];
  for (const candidate of textCandidates) {
    if (typeof candidate !== 'string' || !candidate) continue;
    const match = candidate.match(INLINE_TG_URL_RE);
    if (match?.[0]) {
      const safe = sanitizeTelegramUrl(match[0]);
      if (safe) return safe;
    }
  }
  return undefined;
}

/** Identify whether a custom source URL is a JSON repository (rejects Telegram channels). */
export function detectCustomSourceKind(rawUrl: string): DetectedSourceInfo | null {
  const trimmed = rawUrl.trim();
  if (!isSafeSourceUrl(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 't.me' || host === 'telegram.me' || host === 'telegram.dog') {
      return null;
    }

    return {
      kind: 'altsource',
      name: parsed.hostname,
      normalizedUrl: trimmed
    };
  } catch {
    return null;
  }
}

function normalizeTintColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(cleaned)) return undefined;
  return `#${cleaned.toLowerCase()}`;
}

export interface ParsedSourceResult {
  ok: true;
  sourceName: string;
  sourceIconUrl?: string;
  tintColor?: string;
  apps: AppEntry[];
}

export interface ParsedSourceError {
  ok: false;
  errorType: 'cors' | 'format' | 'empty';
  message: string;
}

export const IPA_OR_TIPA_URL_RE = /\.t?ipa(?:$|\?|#)/i;
export const TIPA_URL_RE = /\.tipa(?:$|\?|#)/i;

const JIT_ENTITLEMENTS = new Set([
  'dynamic-codesigning',
  'com.apple.security.cs.allow-jit'
]);

const TROLLSTORE_ENTITLEMENTS = new Set([
  'com.apple.private.security.no-sandbox',
  'platform-application',
  'com.apple.private.skip-library-validation'
]);

function normalizeMinOsCandidate(raw: unknown): string | undefined {
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '0' || trimmed === '0.0') return undefined;
  return trimmed.slice(0, 24);
}

function extractAltSourceMinOsVersion(
  obj: Record<string, unknown>,
  versions: Record<string, unknown>[]
): string | undefined {
  if (versions.length > 0) {
    const ordered = versions
      .map((ver, idx) => ({
        ver,
        idx,
        ts: typeof ver.date === 'string' ? Date.parse(ver.date.trim()) : Number.NaN
      }))
      .sort((a, b) => {
        const aValid = Number.isFinite(a.ts);
        const bValid = Number.isFinite(b.ts);
        if (aValid && bValid && a.ts !== b.ts) return b.ts - a.ts;
        return a.idx - b.idx;
      });
    for (const entry of ordered) {
      const candidate =
        normalizeMinOsCandidate(entry.ver.minOSVersion) ??
        normalizeMinOsCandidate(entry.ver.minOsVersion);
      if (candidate) return candidate;
    }
  }
  return (
    normalizeMinOsCandidate(obj.minOSVersion) ??
    normalizeMinOsCandidate(obj.minOsVersion)
  );
}

function collectEntitlementKeys(raw: unknown, out: string[]): void {
  if (!raw) return;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        out.push(item.trim().toLowerCase());
      }
    }
    return;
  }
  if (typeof raw === 'object') {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (!key.trim()) continue;
      if (val === false || val === null || val === undefined || val === 0 || val === '') continue;
      out.push(key.trim().toLowerCase());
    }
  }
}

export function deriveInstallHints(options: {
  downloadUrl?: string;
  appPermissions?: unknown;
  entitlements?: unknown;
  existingHints?: unknown;
}): InstallHint[] | undefined {
  const hints = new Set<InstallHint>();

  if (Array.isArray(options.existingHints)) {
    for (const item of options.existingHints) {
      if (item === 'trollstore' || item === 'jit') hints.add(item);
    }
  }

  if (typeof options.downloadUrl === 'string' && TIPA_URL_RE.test(options.downloadUrl)) {
    hints.add('trollstore');
  }

  const keys: string[] = [];
  if (options.appPermissions && typeof options.appPermissions === 'object') {
    collectEntitlementKeys((options.appPermissions as Record<string, unknown>).entitlements, keys);
  }
  collectEntitlementKeys(options.entitlements, keys);

  for (const key of keys) {
    if (JIT_ENTITLEMENTS.has(key) || key.endsWith('.dynamic-codesigning')) {
      hints.add('jit');
    }
    if (TROLLSTORE_ENTITLEMENTS.has(key)) {
      hints.add('trollstore');
    }
  }

  const ordered: InstallHint[] = [];
  if (hints.has('trollstore')) ordered.push('trollstore');
  if (hints.has('jit')) ordered.push('jit');
  return ordered.length > 0 ? ordered : undefined;
}

export function getAppInstallHints(
  app: Pick<AppEntry, 'installHints' | 'channels'>,
  primaryUrl?: string
): InstallHint[] {
  const hints = new Set<InstallHint>();
  if (Array.isArray(app.installHints)) {
    for (const item of app.installHints) {
      if (item === 'trollstore' || item === 'jit') hints.add(item);
    }
  }
  if (typeof primaryUrl === 'string' && TIPA_URL_RE.test(primaryUrl)) {
    hints.add('trollstore');
  } else if (Array.isArray(app.channels)) {
    for (const ch of app.channels) {
      if (ch.action !== 'page' && typeof ch.url === 'string' && TIPA_URL_RE.test(ch.url)) {
        hints.add('trollstore');
        break;
      }
    }
  }
  const ordered: InstallHint[] = [];
  if (hints.has('trollstore')) ordered.push('trollstore');
  if (hints.has('jit')) ordered.push('jit');
  return ordered;
}

function parseAltStoreApps(
  raw: Record<string, unknown>,
  sourceLabel: string
): AppEntry[] {
  const list = Array.isArray(raw.apps) ? raw.apps : [];
  const nowIso = new Date().toISOString();
  const parsed: AppEntry[] = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;

    const versions = Array.isArray(obj.versions)
      ? obj.versions.filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
      : [];
    const latestVerObj = versions[0];

    const downloadUrl =
      sanitizeSourceUrl(typeof obj.downloadURL === 'string' ? obj.downloadURL : undefined) ||
      sanitizeSourceUrl(typeof obj.downloadUrl === 'string' ? obj.downloadUrl : undefined) ||
      sanitizeSourceUrl(typeof obj.ipaURL === 'string' ? obj.ipaURL : undefined) ||
      sanitizeSourceUrl(typeof obj.url === 'string' ? obj.url : undefined) ||
      sanitizeSourceUrl(
        latestVerObj && typeof latestVerObj.downloadURL === 'string'
          ? latestVerObj.downloadURL
          : latestVerObj && typeof latestVerObj.downloadUrl === 'string'
            ? latestVerObj.downloadUrl
            : latestVerObj && typeof latestVerObj.url === 'string'
              ? latestVerObj.url
              : undefined
      );

    if (!downloadUrl) continue;

    const isIpaUrl = IPA_OR_TIPA_URL_RE.test(downloadUrl);
    const detectedPlatform = 'ios' as const;

    const bundleId =
      typeof obj.bundleIdentifier === 'string' && obj.bundleIdentifier.trim()
        ? obj.bundleIdentifier.trim()
        : typeof obj.packageName === 'string' && obj.packageName.trim()
          ? obj.packageName.trim()
          : undefined;

    const rawSummary =
      (typeof obj.subtitle === 'string' && obj.subtitle.trim()) ||
      (typeof obj.localizedDescription === 'string' && obj.localizedDescription.trim()) ||
      (typeof obj.description === 'string' && obj.description.trim()) ||
      (typeof obj.versionDescription === 'string' && obj.versionDescription.trim()) ||
      t('altsource.fallbackCommunitySummary');
    const summary = cleanSourceSummary(rawSummary) || t('altsource.fallbackCommunitySummary');

    const rawVer =
      (typeof obj.version === 'string' || typeof obj.version === 'number')
        ? String(obj.version).trim()
        : latestVerObj && (typeof latestVerObj.version === 'string' || typeof latestVerObj.version === 'number')
          ? String(latestVerObj.version).trim()
          : '';
    const version = rawVer || undefined;

    const releasedAt = (() => {
      const cands = [
        obj.versionDate,
        ...versions.map((v) => (v as Record<string, unknown>).date)
      ]
        .filter((d): d is string => typeof d === 'string' && Number.isFinite(Date.parse(d.trim())))
        .map((d) => d.trim());
      if (cands.length === 0) {
        const raw =
          (typeof obj.versionDate === 'string' && obj.versionDate.trim()) ||
          (latestVerObj && typeof latestVerObj.date === 'string' ? latestVerObj.date.trim() : undefined);
        return raw || undefined;
      }
      return cands.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
    })();

    const parseSize = (v: unknown): number | undefined => {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
      if (typeof v === 'string' && v.trim()) {
        const n = Number(v.trim());
        if (Number.isFinite(n) && n > 0) return n;
      }
      return undefined;
    };
    const sizeBytes = parseSize(obj.size) ?? (latestVerObj ? parseSize(latestVerObj.size) : undefined);

    const author =
      typeof obj.developerName === 'string' && obj.developerName.trim()
        ? obj.developerName.trim()
        : undefined;

    const releaseNotes = cleanSourceNotes(
      latestVerObj?.localizedDescription ?? latestVerObj?.description ?? obj.versionDescription
    );

    const rawRepoUrl =
      deriveRepoFromUrl(downloadUrl) ||
      (typeof obj.sourceURL === 'string' ? deriveRepoFromUrl(obj.sourceURL) : undefined) ||
      (typeof obj.repoUrl === 'string' ? sanitizeHttpsUrl(obj.repoUrl) : undefined);
    const repoTelegramUrl = sanitizeTelegramUrl(rawRepoUrl);
    const telegramUrl = extractTelegramUrlFromObj(obj, latestVerObj) || repoTelegramUrl;
    const repoUrl = repoTelegramUrl ? undefined : rawRepoUrl;

    const channel: Channel = {
      kind: 'altsource',
      action: isIpaUrl ? 'ipa' : 'page',
      label: sourceLabel,
      url: downloadUrl,
      version,
      releasedAt,
      sizeBytes,
      lastCheckedAt: nowIso,
      status: 'ok'
    };

    const nameSlug = name
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);

    const rawIconUrl = sanitizeSourceUrl(
      typeof obj.iconURL === 'string'
        ? obj.iconURL
        : typeof obj.iconUrl === 'string'
          ? obj.iconUrl
          : typeof obj.icon === 'string'
            ? obj.icon
            : typeof obj.icon_url === 'string'
              ? obj.icon_url
              : latestVerObj && typeof latestVerObj.iconURL === 'string'
                ? latestVerObj.iconURL
                : latestVerObj && typeof latestVerObj.icon === 'string'
                  ? latestVerObj.icon
                  : undefined
    );
    const canonicalId = bundleId
      ? `${detectedPlatform}:${bundleId}`
      : `${detectedPlatform}:custom:${sourceLabel}:${nameSlug || i}-${i}`;
    const resolvedIconUrl =
      detectedPlatform === 'ios' &&
      isPolarisSelfApp({ bundleId, canonicalId, name, author }) &&
      isGitHubAvatarUrl(rawIconUrl)
        ? '/icons/icon-192.png?v=22'
        : rawIconUrl;

    const minOsVersion = extractAltSourceMinOsVersion(obj, versions);
    const installHints = deriveInstallHints({
      downloadUrl,
      appPermissions: obj.appPermissions ?? latestVerObj?.appPermissions,
      entitlements: obj.entitlements ?? latestVerObj?.entitlements
    });

    parsed.push({
      canonicalId,
      platform: detectedPlatform,
      name,
      author,
      repoUrl,
      ...(telegramUrl ? { telegramUrl } : {}),
      ...(minOsVersion ? { minOsVersion } : {}),
      ...(installHints ? { installHints } : {}),
      bundleId,
      iconUrl: resolvedIconUrl,
      summary: summary.slice(0, 120),
      releaseNotes,
      category: classifyAppCategory(name, summary, obj.category),
      featured: false,
      isOfficial: false,
      updatedAt: releasedAt,
      latestVersion: version,
      channels: [channel]
    });
  }

  return parsed;
}

function parseNewWorldApps(
  raw: Record<string, unknown>,
  sourceLabel: string
): AppEntry[] {
  const list = Array.isArray(raw.items) ? raw.items : [];
  const nowIso = new Date().toISOString();
  const parsed: AppEntry[] = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const rawChannels = Array.isArray(obj.channels) ? obj.channels : [];
    const channels: Channel[] = [];
    for (const rc of rawChannels) {
      if (!rc || typeof rc !== 'object') continue;
      const c = rc as Record<string, unknown>;
      const url = sanitizeSourceUrl(typeof c.url === 'string' ? c.url : undefined);
      if (!url) continue;
      channels.push({
        kind: 'altsource',
        action: IPA_OR_TIPA_URL_RE.test(url) ? 'ipa' : 'page',
        label: typeof c.label === 'string' && c.label ? c.label : sourceLabel,
        url,
        version:
          typeof c.version === 'string' || typeof c.version === 'number'
            ? String(c.version).trim()
            : undefined,
        releasedAt: typeof c.releasedAt === 'string' ? c.releasedAt : undefined,
        sizeBytes: typeof c.sizeBytes === 'number' ? c.sizeBytes : undefined,
        lastCheckedAt: typeof c.lastCheckedAt === 'string' ? c.lastCheckedAt : nowIso,
        status: 'ok'
      });
    }

    if (channels.length === 0) continue;

    const platform = 'ios' as const;

    const summary =
      (typeof obj.summary === 'string' && cleanSourceSummary(obj.summary)) ||
      t('altsource.fallbackCustomSummary');
    const summaryEn =
      typeof obj.summaryEn === 'string' && cleanSourceSummary(obj.summaryEn)
        ? cleanSourceSummary(obj.summaryEn)
        : undefined;

    const rawIconUrl = sanitizeSourceUrl(
      typeof obj.iconUrl === 'string'
        ? obj.iconUrl
        : typeof obj.iconURL === 'string'
          ? obj.iconURL
          : typeof obj.icon === 'string'
            ? obj.icon
            : typeof obj.icon_url === 'string'
              ? obj.icon_url
              : undefined
    );
    const canonicalId =
      typeof obj.canonicalId === 'string' && obj.canonicalId
        ? obj.canonicalId
        : `${platform}:custom:${sourceLabel}:${i}`;
    const author = typeof obj.author === 'string' && obj.author.trim() ? obj.author.trim() : undefined;
    const bundleId = typeof obj.bundleId === 'string' ? obj.bundleId : undefined;
    const rawRepoUrl =
      (typeof obj.repoUrl === 'string' ? sanitizeHttpsUrl(obj.repoUrl) : undefined) ||
      deriveRepoFromUrl(channels[0]?.url);
    const repoTelegramUrl = sanitizeTelegramUrl(rawRepoUrl);
    const telegramUrl = extractTelegramUrlFromObj(obj) || repoTelegramUrl;
    const resolvedRepoUrl = repoTelegramUrl ? undefined : rawRepoUrl;
    const resolvedIconUrl =
      isPolarisSelfApp({ bundleId, canonicalId, name, author }) && isGitHubAvatarUrl(rawIconUrl)
        ? '/icons/icon-192.png?v=22'
        : rawIconUrl;

    const itemLatestVersion =
      (typeof obj.latestVersion === 'string' && obj.latestVersion.trim()) ||
      channels[0]?.version;
    const itemInstallHints = deriveInstallHints({
      downloadUrl: channels.find((c) => c.action !== 'page')?.url,
      appPermissions: obj.appPermissions,
      entitlements: obj.entitlements,
      existingHints: obj.installHints
    });

    parsed.push(
      enforceChannelVersionSafety({
        canonicalId,
        platform,
        name,
        author,
        repoUrl: resolvedRepoUrl,
        ...(telegramUrl ? { telegramUrl } : {}),
        ...(itemInstallHints ? { installHints: itemInstallHints } : {}),
        bundleId,
        iconUrl: resolvedIconUrl,
        summary,
        ...(summaryEn ? { summaryEn } : {}),
        releaseNotes: cleanSourceNotes(obj.releaseNotes ?? obj.versionDescription),
        category: classifyAppCategory(name, summary, obj.category),
        featured: false,
        isOfficial: false,
        updatedAt: channels[0]?.releasedAt,
        latestVersion: itemLatestVersion,
        channels
      })
    );
  }

  return parsed;
}

/** 剥离外部软件源简介句首搬运标签前缀（如【今日更新 · 实用工具】）；若剥离后为空则回退原值 */
export function cleanSourceSummary(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/^(?:【[^】]{1,24}】\s*)+/, '').trim();
  return cleaned || trimmed;
}

function withCacheBuster(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set('_t', String(Date.now()));
    return parsed.toString();
  } catch {
    return `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`;
  }
}

/**
 * Pure parser for custom source payloads (AltSource or Polaris `items` JSON).
 * Safe against invalid JSON strings and malformed structures.
 */
export function parseCustomSourcePayload(
  rawInput: string | Record<string, unknown>,
  url: string,
  _platform: 'ios' = 'ios'
): ParsedSourceResult | ParsedSourceError {
  let json: Record<string, unknown> | null = null;
  if (typeof rawInput === 'string') {
    try {
      const parsed = JSON.parse(rawInput) as unknown;
      json = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return {
        ok: false,
        errorType: 'format',
        message: t('altsource.errNotJson')
      };
    }
  } else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    json = rawInput;
  }

  if (!json) {
    return {
      ok: false,
      errorType: 'format',
      message: t('altsource.errInvalidStructure')
    };
  }

  let fallbackHost = 'custom-source';
  try {
    fallbackHost = new URL(url).hostname;
  } catch {
    // keep fallbackHost
  }
  const sourceName =
    (typeof json.name === 'string' && json.name.trim()) ||
    fallbackHost;
  const rawSourceIcon =
    (typeof json.iconURL === 'string' && json.iconURL) ||
    (typeof json.iconUrl === 'string' && json.iconUrl) ||
    (typeof json.icon === 'string' && json.icon) ||
    (typeof json.icon_url === 'string' && json.icon_url) ||
    undefined;
  const sourceIconUrl = sanitizeSourceUrl(rawSourceIcon);
  const tintColor = normalizeTintColor(json.tintColor);

  let apps: AppEntry[] = [];
  if (Array.isArray(json.apps)) {
    apps = parseAltStoreApps(json, sourceName);
  } else if (Array.isArray(json.items)) {
    apps = parseNewWorldApps(json, sourceName);
  } else {
    return {
      ok: false,
      errorType: 'format',
      message: t('altsource.errUnrecognizedFields')
    };
  }

  if (apps.length === 0) {
    return {
      ok: false,
      errorType: 'empty',
      message: t('altsource.errEmptyApps')
    };
  }

  const resolvedSourceIconUrl = sourceIconUrl || apps.find((app) => Boolean(app.iconUrl))?.iconUrl;

  return {
    ok: true,
    sourceName,
    ...(resolvedSourceIconUrl ? { sourceIconUrl: resolvedSourceIconUrl } : {}),
    ...(tintColor ? { tintColor } : {}),
    apps
  };
}

/** Directly fetch and parse a custom JSON repository in the browser without any server proxy. */
export async function fetchAndParseAltSource(
  url: string,
  _platform: 'ios' = 'ios',
  opts?: { bypassCache?: boolean }
): Promise<ParsedSourceResult | ParsedSourceError> {
  if (!isSafeSourceUrl(url)) {
    return {
      ok: false,
      errorType: 'format',
      message: t('sources.errHttpOnly')
    };
  }

  const bypassCache = Boolean(opts?.bypassCache);
  const requestUrl = bypassCache ? withCacheBuster(url) : url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const executeFetch = async (
      targetUrl: string
    ): Promise<{ status: number; json: Record<string, unknown> | null }> => {
      if (isNativeApp()) {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (bypassCache) {
          headers['Cache-Control'] = 'no-cache, no-store';
          headers.Pragma = 'no-cache';
        }
        const nativeRes = await CapacitorHttp.get({
          url: targetUrl,
          connectTimeout: 6000,
          readTimeout: 6000,
          headers
        });
        const resStatus = nativeRes.status;
        if (resStatus >= 200 && resStatus < 300) {
          const rawData =
            typeof nativeRes.data === 'string' ? JSON.parse(nativeRes.data) : nativeRes.data;
          return {
            status: resStatus,
            json: rawData && typeof rawData === 'object' ? (rawData as Record<string, unknown>) : null
          };
        }
        return { status: resStatus, json: null };
      }

      const res = await fetch(targetUrl, {
        signal: controller.signal,
        ...(bypassCache ? { cache: 'no-store' as const } : {})
      });
      const resStatus = res.status;
      if (res.ok) {
        const rawData = await res.json();
        return {
          status: resStatus,
          json: rawData && typeof rawData === 'object' ? (rawData as Record<string, unknown>) : null
        };
      }
      return { status: resStatus, json: null };
    };

    let { status, json } = await executeFetch(requestUrl);
    if (bypassCache && requestUrl !== url && (status < 200 || status >= 300)) {
      const retryRes = await executeFetch(url);
      status = retryRes.status;
      json = retryRes.json;
    }

    if (status < 200 || status >= 300) {
      return {
        ok: false,
        errorType: 'cors',
        message: t('altsource.errHttpStatus', { status })
      };
    }
    if (!json || typeof json !== 'object') {
      return {
        ok: false,
        errorType: 'format',
        message: t('altsource.errInvalidStructure')
      };
    }

    return parseCustomSourcePayload(json, url, 'ios');
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        errorType: 'cors',
        message: t('altsource.errTimeout')
      };
    }
    if (err instanceof SyntaxError) {
      return {
        ok: false,
        errorType: 'format',
        message: t('altsource.errNotJson')
      };
    }
    if (
      !isNativeApp() &&
      /^http:\/\//i.test(url) &&
      typeof window !== 'undefined' &&
      window.location?.protocol === 'https:'
    ) {
      return {
        ok: false,
        errorType: 'cors',
        message: t('altsource.errMixedHttp')
      };
    }
    return {
      ok: false,
      errorType: 'cors',
      message: t('altsource.errCors')
    };
  } finally {
    clearTimeout(timer);
  }
}

type ExternalSortableApp = Pick<AppEntry, 'versionDate' | 'updatedAt'> & {
  channels?: ReadonlyArray<Pick<Channel, 'releasedAt'>>;
};

/**
 * Resolve an external-source app's effective release timestamp (ms),
 * sinking missing, unparseable, or abnormal future (> +24h) dates to null.
 */
export function getExternalAppUpdatedMs(
  app: ExternalSortableApp,
  nowMs = Date.now()
): number | null {
  return (
    parseValidReleaseTimestamp(app.versionDate, nowMs) ??
    parseValidReleaseTimestamp(app.updatedAt, nowMs) ??
    parseValidReleaseTimestamp(app.channels?.[0]?.releasedAt, nowMs)
  );
}

/**
 * Sort external-source apps by effective latest release time descending.
 * Missing, invalid, or abnormal future (> +24h) dates sink to the bottom,
 * and ties preserve original array order (stable sort).
 */
export function sortExternalSourceApps<T extends ExternalSortableApp>(
  apps: readonly T[],
  nowMs = Date.now()
): T[] {
  if (apps.length <= 1) return [...apps];
  return apps
    .map((item, index) => ({
      item,
      index,
      ts: getExternalAppUpdatedMs(item, nowMs)
    }))
    .sort((a, b) => {
      if (a.ts !== null && b.ts !== null) {
        if (b.ts !== a.ts) return b.ts - a.ts;
        return a.index - b.index;
      }
      if (a.ts !== null) return -1;
      if (b.ts !== null) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}
