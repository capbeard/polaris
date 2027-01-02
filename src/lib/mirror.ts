import type { MirrorSource, ResolvedLocale, SiteConfig, UserPrefs } from '@/types/contract';
import { t } from './i18n';
import { getPrefs, savePrefs } from './storage';
import { isSafeHttpsUrl } from './url';

const MIRROR_BENCH_SESSION_KEY = 'polaris:mirror-bench:v1';
const LEGACY_MIRROR_BENCH_SESSION_KEY = 'nw:mirror-bench:v1';
const MIRROR_BENCH_TTL_MS = 30 * 60 * 1000;
let runtimeFallbackDirect = false;
let lastFastestLatencyMs: number | null = null;
let benchInFlight: Promise<MirrorBenchmarkReport | null> | null = null;

function readCachedBench(): { testedAt?: number; fastestId?: string | null; fastestLatencyMs?: number | null } | null {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return null;
  try {
    let raw = window.sessionStorage.getItem(MIRROR_BENCH_SESSION_KEY);
    if (!raw) {
      const legacy = window.sessionStorage.getItem(LEGACY_MIRROR_BENCH_SESSION_KEY);
      if (legacy) {
        window.sessionStorage.setItem(MIRROR_BENCH_SESSION_KEY, legacy);
        window.sessionStorage.removeItem(LEGACY_MIRROR_BENCH_SESSION_KEY);
        raw = legacy;
      }
    }
    if (!raw) return null;
    return JSON.parse(raw) as { testedAt?: number; fastestId?: string | null; fastestLatencyMs?: number | null };
  } catch {
    return null;
  }
}

export function getCachedMirrorBenchmark(): {
  fresh: boolean;
  fastestId: string | null;
  latencyMs: number | null;
} {
  const cached = readCachedBench();
  if (cached && typeof cached.testedAt === 'number' && Date.now() - cached.testedAt < MIRROR_BENCH_TTL_MS) {
    runtimeFallbackDirect = cached.fastestId === null;
    lastFastestLatencyMs = typeof cached.fastestLatencyMs === 'number' ? cached.fastestLatencyMs : null;
    return {
      fresh: true,
      fastestId: cached.fastestId ?? null,
      latencyMs: lastFastestLatencyMs
    };
  }
  return { fresh: false, fastestId: null, latencyMs: null };
}

export function isMirrorRuntimeFallbackDirect(): boolean {
  return runtimeFallbackDirect;
}

function localizeMirrorLabel(label: string, locale: ResolvedLocale): string {
  if (locale !== 'en') return label;
  if (label === '自定义镜像') return 'Custom Mirror';
  if (label === '官方直连') return 'Direct';
  return label.replace(/\s*镜像站$/, ' Mirror').replace(/\s*镜像$/, ' Mirror');
}

export function getMirrorRuntimeLabel(
  prefs: UserPrefs,
  config: SiteConfig | null,
  isTesting = false,
  locale: ResolvedLocale = 'zh-CN'
): string {
  if (!prefs.mirror.enabled) return t('settings.mirrorRuntimeOff', undefined, locale);
  if (isTesting) return t('settings.mirrorRuntimeTesting', undefined, locale);
  if (runtimeFallbackDirect) return t('settings.mirrorRuntimeFallback', undefined, locale);
  const resolved = resolveMirrorConfig(prefs, config);
  if (resolved.enabled && resolved.prefix) {
    const localizedLabel = localizeMirrorLabel(resolved.label, locale);
    const latency =
      typeof lastFastestLatencyMs === 'number'
        ? lastFastestLatencyMs
        : getCachedMirrorBenchmark().latencyMs;
    return latency !== null
      ? t('settings.mirrorRuntimeAutoLatency', { label: localizedLabel, ms: latency }, locale)
      : t('settings.mirrorRuntimeAuto', { label: localizedLabel }, locale);
  }
  return t('settings.mirrorRuntimeDirect', undefined, locale);
}

export interface MirrorProbeResult {
  id: string;
  name: string;
  prefix: string;
  ok: boolean;
  latencyMs: number | null;
  error?: string;
}

export interface MirrorBenchmarkReport {
  testedAt: number;
  results: MirrorProbeResult[];
  fastestId: string | null;
}

const MIRROR_PROBE_TARGET =
  'https://raw.githubusercontent.com/capbeard/polaris/main/public/data/config/site.json';

const GITHUB_DOWNLOAD_HOSTS = new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
]);

/**
 * Return true ONLY for GitHub binary release asset direct downloads.
 * Strictly excludes HTML pages such as `/releases/tag/...`, `/releases`, or repo homepages.
 */
export function isGitHubDownloadUrl(rawUrl?: string): boolean {
  if (!rawUrl || !isSafeHttpsUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (GITHUB_DOWNLOAD_HOSTS.has(host)) return true;
    if (host === 'github.com') {
      return /^\/[^/]+\/[^/]+\/releases\/download\/.+/i.test(parsed.pathname);
    }
    return false;
  } catch {
    return false;
  }
}

export function resolveMirrorConfig(
  prefs: UserPrefs,
  config: SiteConfig | null
): { enabled: boolean; label: string; prefix: string } {
  const custom = prefs.mirror.customPrefix.trim();
  if (custom && isSafeHttpsUrl(custom)) {
    const prefix = custom.endsWith('/') ? custom : `${custom}/`;
    return {
      enabled: prefs.mirror.enabled,
      label: '自定义镜像',
      prefix
    };
  }

  const mirrors = config?.mirrors || [];
  const matched =
    mirrors.find((m) => m.id === prefs.mirror.activeMirrorId) || mirrors[0];
  if (matched && isSafeHttpsUrl(matched.prefix)) {
    const prefix = matched.prefix.endsWith('/') ? matched.prefix : `${matched.prefix}/`;
    return {
      enabled: prefs.mirror.enabled,
      label: matched.name,
      prefix
    };
  }

  return {
    enabled: false,
    label: '官方直连',
    prefix: ''
  };
}

export const DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS = 6000;

/**
 * Benchmark built-in GitHub mirrors concurrently in the browser.
 * Excludes failed/timeout/hijacked endpoints and picks the lowest-latency mirror.
 */
export async function benchmarkMirrors(
  mirrors: MirrorSource[],
  timeoutMs = DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS
): Promise<MirrorBenchmarkReport> {
  const validMirrors = mirrors.filter((m) => isSafeHttpsUrl(m.prefix));
  const results = await Promise.all(
    validMirrors.map(async (mirror): Promise<MirrorProbeResult> => {
      const prefix = mirror.prefix.endsWith('/') ? mirror.prefix : `${mirror.prefix}/`;
      const probeUrl = `${prefix}${MIRROR_PROBE_TARGET}?t=${Date.now()}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const res = await fetch(probeUrl, {
          signal: controller.signal,
          cache: 'no-store'
        });
        const latencyMs = Math.max(
          1,
          Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
        );
        if (!res.ok) {
          return {
            id: mirror.id,
            name: mirror.name,
            prefix,
            ok: false,
            latencyMs: null,
            error: `HTTP ${res.status}`
          };
        }
        const text = await res.text();
        if (!text.includes('"appVersion"')) {
          return {
            id: mirror.id,
            name: mirror.name,
            prefix,
            ok: false,
            latencyMs: null,
            error: '响应内容异常'
          };
        }
        return {
          id: mirror.id,
          name: mirror.name,
          prefix,
          ok: true,
          latencyMs
        };
      } catch (err) {
        return {
          id: mirror.id,
          name: mirror.name,
          prefix,
          ok: false,
          latencyMs: null,
          error: err instanceof DOMException && err.name === 'AbortError' ? '超时' : '不可达'
        };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const sortedWorking = results
    .filter((r) => r.ok && typeof r.latencyMs === 'number')
    .sort((a, b) => (a.latencyMs ?? 99999) - (b.latencyMs ?? 99999));

  return {
    testedAt: Date.now(),
    results,
    fastestId: sortedWorking[0]?.id ?? null
  };
}

/**
 * 会话级自动测速（30 分钟节流）：
 * - 若有可用镜像则静默切换至最快源（保持用户开关开启）；
 * - 若全部镜像均不可达，则设置运行时回退标记，由 applyMirrorUrl 透明回退官方直连，不关掉用户开关。
 */
export async function ensureAutoMirrorSpeedtest(
  config: SiteConfig | null,
  force = false
): Promise<MirrorBenchmarkReport | null> {
  const mirrors = config?.mirrors || [];
  if (mirrors.length === 0) return null;
  const curr = getPrefs();
  if (!curr.mirror.enabled) return null;
  if (curr.mirror.customPrefix.trim()) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden')) {
    return null;
  }

  if (!force) {
    const cached = getCachedMirrorBenchmark();
    if (cached.fresh) return null;
  }

  if (benchInFlight) return benchInFlight;
  benchInFlight = benchmarkMirrors(mirrors, DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS)
    .then((report) => {
      const fastestEntry = report.fastestId
        ? report.results.find((r) => r.id === report.fastestId)
        : null;
      const fastestLatencyMs =
        fastestEntry && typeof fastestEntry.latencyMs === 'number'
          ? fastestEntry.latencyMs
          : null;
      lastFastestLatencyMs = fastestLatencyMs;
      if (report.fastestId) {
        runtimeFallbackDirect = false;
        const latest = getPrefs();
        if (
          latest.mirror.enabled &&
          !latest.mirror.customPrefix.trim() &&
          latest.mirror.activeMirrorId !== report.fastestId
        ) {
          savePrefs({
            mirror: {
              ...latest.mirror,
              mode: 'auto',
              activeMirrorId: report.fastestId
            }
          });
        }
        if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
          try {
            window.sessionStorage.setItem(
              MIRROR_BENCH_SESSION_KEY,
              JSON.stringify({
                testedAt: report.testedAt,
                fastestId: report.fastestId,
                fastestLatencyMs
              })
            );
          } catch {
            // ignore
          }
        }
      } else {
        runtimeFallbackDirect = true;
      }
      return report;
    })
    .finally(() => {
      benchInFlight = null;
    });

  return benchInFlight;
}

/** Rewrite GitHub download links when mirror mode is enabled; keep others untouched. */
export function applyMirrorUrl(
  rawUrl: string,
  prefs: UserPrefs,
  config: SiteConfig | null
): {
  url: string;
  originalUrl: string;
  mirrored: boolean;
  eligible: boolean;
  mirrorLabel: string;
} {
  const eligible = isGitHubDownloadUrl(rawUrl);
  const resolved = resolveMirrorConfig(prefs, config);

  if (eligible && resolved.enabled && resolved.prefix && !runtimeFallbackDirect) {
    return {
      url: `${resolved.prefix}${rawUrl}`,
      originalUrl: rawUrl,
      mirrored: true,
      eligible: true,
      mirrorLabel: resolved.label
    };
  }

  return {
    url: rawUrl,
    originalUrl: rawUrl,
    mirrored: false,
    eligible,
    mirrorLabel: '官方直连'
  };
}

/**
 * Build an ordered, deduplicated failover URL list for native .ipa downloads:
 * - Non-GitHub binary URL or mirror disabled -> [rawUrl]
 * - Mirror enabled with valid custom prefix -> [customMirroredUrl, rawUrl]
 * - Mirror enabled with built-in mirrors -> [activeMirrorUrl, ...otherValidMirrorUrls, rawUrl]
 */
export function buildMirrorDownloadCandidates(
  rawUrl: string,
  prefs: UserPrefs,
  config: SiteConfig | null
): string[] {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return [];
  if (!prefs.mirror.enabled || !isGitHubDownloadUrl(trimmed)) {
    return [trimmed];
  }

  const seen = new Set<string>();
  const candidates: string[] = [];
  const pushUnique = (url: string) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    candidates.push(url);
  };

  const custom = prefs.mirror.customPrefix.trim();
  if (custom && isSafeHttpsUrl(custom)) {
    const prefix = custom.endsWith('/') ? custom : `${custom}/`;
    pushUnique(`${prefix}${trimmed}`);
    pushUnique(trimmed);
    return candidates;
  }

  const validMirrors = (config?.mirrors || []).filter((m) => m && isSafeHttpsUrl(m.prefix));
  const activeId = prefs.mirror.activeMirrorId;
  const activeMirror = activeId ? validMirrors.find((m) => m.id === activeId) : undefined;
  const orderedMirrors = activeMirror
    ? [activeMirror, ...validMirrors.filter((m) => m.id !== activeMirror.id)]
    : validMirrors;

  for (const mirror of orderedMirrors) {
    const prefix = mirror.prefix.endsWith('/') ? mirror.prefix : `${mirror.prefix}/`;
    pushUnique(`${prefix}${trimmed}`);
  }
  pushUnique(trimmed);
  return candidates;
}

const PREFIXED_SEMVER_RE =
  /^(?:[A-Za-z][A-Za-z0-9._/-]*?[-_/])?v*(\d+(?:\.\d+)+(?:[-+_][0-9A-Za-z._+-]+)?)$/i;
const SIMPLE_V_VERSION_RE = /^v+(\d+(?:\.\d+)*(?:[-+_][0-9A-Za-z._+-]+)?)$/i;
const BUILD_METADATA_RE = /\+[0-9A-Za-z._+-]+$/;

/**
 * Normalize non-standard GitHub release tags such as "ipa-v0.5.1", "vipa-v0.5.1",
 * "mobile-v0.4.21", or "vmobile-v0.4.21" to clean semantic version strings ("0.5.1", "0.4.21").
 */
export function normalizeVersionTag(version?: string): string {
  if (!version || typeof version !== 'string') return '';
  const trimmed = version.trim().replace(/(\d)[-_]release$/i, '$1');
  if (!trimmed) return '';
  const simple = trimmed.match(SIMPLE_V_VERSION_RE);
  if (simple?.[1]) return simple[1];
  const prefixed = trimmed.match(PREFIXED_SEMVER_RE);
  if (prefixed?.[1]) return prefixed[1];
  return trimmed;
}

const COMPACT_DATE_BUILD_RE = /[-_.]20\d{6}(?:[-_.]\d+)*$/;

/**
 * Format a version string for compact UI display with a single clean leading "v" (e.g. "v0.5.1").
 * Strips SemVer build metadata (`+...`) and compacts long date build suffixes (e.g. `v0.7.0-20261027.1507` -> `v0.7.0-dev`)
 * without affecting underlying version comparison.
 */
export function formatVersionBadge(version?: string): string {
  let cleaned = normalizeVersionTag(version);
  if (!cleaned) return '';

  // Strip SemVer build metadata (+cd260851, +126-forked-engine, etc.)
  cleaned = cleaned.replace(BUILD_METADATA_RE, '');

  // Compact long 8-digit date build suffixes so narrow mobile rows keep relative time visible
  if (COMPACT_DATE_BUILD_RE.test(cleaned)) {
    const withoutDate = cleaned.replace(COMPACT_DATE_BUILD_RE, '');
    if (withoutDate) {
      cleaned = isPrereleaseVersion(withoutDate) ? withoutDate : `${withoutDate}-dev`;
    }
  }

  if (/^v/i.test(cleaned)) return cleaned;
  return /^\d/.test(cleaned) ? `v${cleaned}` : cleaned;
}

const ISO_DATE_TAG_RE =
  /^(?:[A-Za-z][A-Za-z0-9._/-]*?[-_/])?v*(20\d{2})[-_.](\d{1,2})[-_.](\d{1,2})(?:$|[-_.](\d+))$/i;
const COMPACT_DATE_TAG_RE =
  /^(?:[A-Za-z][A-Za-z0-9._/-]*?[-_/])?v*(20\d{2})(\d{2})(\d{2})(?:[-_.](\d+))?$/i;

function parseSemverParts(version: string): number[] | null {
  const withoutBuild = normalizeVersionTag(version).replace(BUILD_METADATA_RE, '');
  if (!withoutBuild) return null;

  const isoDate = withoutBuild.match(ISO_DATE_TAG_RE);
  if (isoDate) {
    const parts = [
      Number.parseInt(isoDate[1], 10),
      Number.parseInt(isoDate[2], 10),
      Number.parseInt(isoDate[3], 10)
    ];
    if (isoDate[4]) parts.push(Number.parseInt(isoDate[4], 10));
    return parts;
  }

  const compactDate = withoutBuild.match(COMPACT_DATE_TAG_RE);
  if (compactDate) {
    const parts = [
      Number.parseInt(compactDate[1], 10),
      Number.parseInt(compactDate[2], 10),
      Number.parseInt(compactDate[3], 10)
    ];
    if (compactDate[4]) parts.push(Number.parseInt(compactDate[4], 10));
    return parts;
  }

  const cleaned = withoutBuild.split(/[-+_]/)[0];
  if (!cleaned || !/^\d+(\.\d+)*$/.test(cleaned)) return null;
  return cleaned.split('.').map((n) => Number.parseInt(n, 10));
}

const PRERELEASE_MARKER_RE =
  /(?:^|[-_.\s])(?:nightly|alpha|beta|rc|canary|dev|pre|snapshot)(?:[-_.\s]?\d*)?(?:$|[-_.\s])|\d+(?:alpha|beta|rc)\d*|[-_.]20\d{6}(?:[-_.]\d+)*(?=$|[-_.\s])/i;

/** Detect pre-release tags/versions including nightly, alpha, beta, rc, canary, dev, pre, snapshot, and 8-digit date builds. */
export function isPrereleaseVersion(version?: string): boolean {
  if (!version || typeof version !== 'string') return false;
  const withoutBuild = version.trim().replace(BUILD_METADATA_RE, '');
  return PRERELEASE_MARKER_RE.test(withoutBuild);
}

const PRERELEASE_STAGE_RANK: Record<string, number> = {
  nightly: 0,
  snapshot: 0,
  dev: 1,
  canary: 1,
  pre: 1,
  alpha: 2,
  beta: 3,
  rc: 4
};

function extractPrereleaseTokens(version: string): string[] | null {
  const withoutBuild = normalizeVersionTag(version).replace(BUILD_METADATA_RE, '');
  if (!withoutBuild) return null;
  // Match suffix after main dotted numeric prefix: 1.0.0-rc.1, 1.0.0_beta2, 1.0.0rc1, 0.7.0-20261027.1507
  const suffixMatch = withoutBuild.match(/^\d+(?:\.\d+)*(?:[-_](.+)|((?:alpha|beta|rc)\d*.*))$/i);
  const rawSuffix = (suffixMatch?.[1] || suffixMatch?.[2] || '').trim();
  if (!rawSuffix) return null;

  const rawParts = rawSuffix.split(/[-_.]+/).filter(Boolean);
  const tokens: string[] = [];
  for (const part of rawParts) {
    const splitMatch = part.match(/^([A-Za-z]+)(\d+)$/);
    if (splitMatch) {
      tokens.push(splitMatch[1].toLowerCase(), splitMatch[2]);
    } else {
      tokens.push(part.toLowerCase());
    }
  }
  return tokens.length > 0 ? tokens : null;
}

function comparePrereleaseSuffixes(downloaded: string, latest: string): 'update' | 'current' {
  const dTokens = extractPrereleaseTokens(downloaded);
  const lTokens = extractPrereleaseTokens(latest);
  if (!dTokens || !lTokens) return 'current';

  const minLen = Math.min(dTokens.length, lTokens.length);
  for (let i = 0; i < minLen; i++) {
    const dt = dTokens[i];
    const lt = lTokens[i];
    if (dt === lt) continue;

    const dIsNum = /^\d+$/.test(dt);
    const lIsNum = /^\d+$/.test(lt);
    if (dIsNum && lIsNum) {
      const dn = Number.parseInt(dt, 10);
      const ln = Number.parseInt(lt, 10);
      if (ln > dn) return 'update';
      if (ln < dn) return 'current';
      continue;
    }

    const dRank = PRERELEASE_STAGE_RANK[dt];
    const lRank = PRERELEASE_STAGE_RANK[lt];
    if (dRank !== undefined && lRank !== undefined) {
      if (lRank > dRank) return 'update';
      if (lRank < dRank) return 'current';
      continue;
    }

    // Incomparable or unknown prerelease tokens: stay conservative to prevent false alerts
    return 'current';
  }

  return lTokens.length > dTokens.length ? 'update' : 'current';
}

/** Compare downloaded version against latest version for update badges. */
export function compareVersions(
  downloaded?: string,
  latest?: string
): 'update' | 'current' | 'unknown' {
  const d = downloaded?.trim();
  const l = latest?.trim();
  if (!d || !l) return 'unknown';

  const dNorm = normalizeVersionTag(d);
  const lNorm = normalizeVersionTag(l);
  if (dNorm === lNorm) return 'current';

  const dPre = isPrereleaseVersion(d);
  const lPre = isPrereleaseVersion(l);
  // Do not prompt stable users to update to a pre-release build
  if (!dPre && lPre) return 'current';

  const dParts = parseSemverParts(dNorm);
  const lParts = parseSemverParts(lNorm);
  if (!dParts || !lParts) {
    return 'unknown';
  }

  const len = Math.max(dParts.length, lParts.length);
  for (let i = 0; i < len; i++) {
    const dv = dParts[i] ?? 0;
    const lv = lParts[i] ?? 0;
    if (lv > dv) return 'update';
    if (lv < dv) return 'current';
  }
  if (dPre && !lPre) return 'update';
  if (dPre && lPre) return comparePrereleaseSuffixes(dNorm, lNorm);
  return 'current';
}

/**
 * Return true when latestVersion is strictly newer than downloadedVersion
 * and not suppressed by ignoredVersion (ignoredVersion >= latestVersion).
 */
export function isVersionUpdatePending(
  downloadedVersion?: string,
  latestVersion?: string,
  ignoredVersion?: string
): boolean {
  if (!downloadedVersion?.trim() || !latestVersion?.trim()) return false;
  if (compareVersions(downloadedVersion, latestVersion) !== 'update') return false;
  if (ignoredVersion?.trim() && compareVersions(ignoredVersion, latestVersion) !== 'update') {
    return false;
  }
  return true;
}

/**
 * Format compact inline version upgrade text (e.g. "v0.4.22 → v0.4.27")
 * when both tracked and latest versions are non-empty and distinct.
 */
export function formatVersionUpgradeText(
  trackedVersion?: string,
  latestVersion?: string
): string {
  const from = formatVersionBadge(trackedVersion);
  const to = formatVersionBadge(latestVersion);
  if (!from || !to || from === to) return to;
  return `${from} → ${to}`;
}
