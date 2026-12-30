import type { AppEntry, Channel, FavoriteRecord, ResolvedLocale } from '@/types/contract';
import { compareVersions } from './mirror';
import { getEffectiveGitHubToken } from './storage';
import { sanitizeHttpsUrl, sanitizeSourceUrl } from './url';

export const ETAG_CACHE_KEY = 'polaris:gh-etag-cache:v2';
const LAST_CHECK_KEY = 'polaris:gh-fav-last-check:v1';
export const LIVE_RELEASES_UPDATED_EVENT = 'polaris:live-releases-updated';
export const AUTO_LIVE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const CONCURRENCY_LIMIT = 4;
const REQUEST_TIMEOUT_MS = 6500;
const GITHUB_TOKEN_INVALID_MSG = '本地 GitHub Token 已失效，请前往设置→进阶重新配置或清除';

/**
 * Strip HTML comments/tags (e.g. <details>, <summary>, <p>, <br>),
 * decode common HTML entities, and collapse excessive blank lines.
 */
export function cleanReleaseNotesText(raw?: string): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\r\n?/g, '\n');
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(?:p|div|li|tr|h[1-6]|summary|details|ul|ol|blockquote|section|article)\s*>/gi, '\n');
  text = text.replace(/<(?:p|div|li|tr|h[1-6]|summary|details|ul|ol|blockquote|section|article)\b[^>]*>/gi, '\n');
  text = text.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*\b(?:\s+[^<>]*?)?\/?>/g, '');
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&');
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

/**
 * Prefer the section matching the active UI locale ('zh-CN' | 'en') when release notes contain
 * clear bilingual blocks (e.g. `### 中文` / `### English`, `[CN]` / `[EN]`, or `---` bilingual splits).
 * Never calls any third-party translation API; falls back to full cleaned text when monolingual.
 */
export function pickPreferredReleaseNotes(
  raw?: string,
  locale: ResolvedLocale = 'zh-CN'
): string {
  let text = cleanReleaseNotesText(raw);
  if (!text) return '';

  text = text
    .replace(
      /^(?:(?:\[?English\]?(?:\([^)]*\))?)\s*[|｜·/]\s*(?:\[?(?:简体中文|中文|繁體中文)\]?(?:\([^)]*\))?)|(?:\[?(?:简体中文|中文|繁體中文)\]?(?:\([^)]*\))?)\s*[|｜·/]\s*(?:\[?English\]?(?:\([^)]*\))?))\s*\n+/i,
      ''
    )
    .replace(/^\*{0,2}目录\s*\/\s*Contents\*{0,2}\s*[:：][^\n]*\n+/im, '')
    .trim();

  const countZh = (s: string) => (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const countLatin = (s: string) => (s.match(/[A-Za-z]/g) || []).length;
  const isPredominantlyEn = (s: string) => {
    const latin = countLatin(s);
    const zh = countZh(s);
    return latin >= 30 && zh <= Math.max(5, latin * 0.06);
  };
  const isPredominantlyZh = (s: string) => countZh(s) >= 15;

  const zhCount = countZh(text);
  const latinCount = countLatin(text);
  const lines = text.split('\n');

  const pureLangZhHeadingRe =
    /^(?:#{1,4}\s*(?:(?:简体中文|繁體中文|中文)(?:\s*(?:版|版本|说明|更新|日志|[(（](?!.*english)[^)）]*[)）]))?|\[(?:CN|ZH|ZH-CN|中文|简体中文)\])|\*\*(?:简体中文|繁體中文|中文|CN|ZH)\*\*[:：]?|\[(?:CN|ZH|ZH-CN|中文|简体中文)\][:：]?)\s*$/i;
  const changelogZhHeadingRe =
    /^(?:#{1,4}\s*(?:更新内容|更新日志|更新说明|发行说明|主要更新|核心修复与优化)|\*\*(?:更新内容|更新日志|更新说明)\*\*[:：]?)\s*$/i;
  const enHeadingRe =
    /^(?:#{1,4}\s*(?:english(?:\s*(?:version|notes|changelog|[/／·|-].*))?|\[(?:EN|English)\]|EN|changelog\s*\(en\)|release\s+notes\s*\(en\)|what'?s\s+changed(?:\s*\(en\))?)|\*\*(?:english|en)\*\*[:：]?|\[(?:EN|English)\][:：]?|(?:english(?:\s*(?:version|notes|changelog|[/／·|-].*))?|changelog\s*\(en\)|release\s+notes\s*\(en\)|what'?s\s+changed(?:\s*\(en\))?))[:\s]*$/i;

  if (locale === 'en') {
    if (latinCount < 25 || zhCount < 10) return text;

    const findZhCutoff = (afterIdx: number): number => {
      for (let j = afterIdx; j < lines.length; j++) {
        const trimmedLine = lines[j].trim();
        if (pureLangZhHeadingRe.test(trimmedLine) || changelogZhHeadingRe.test(trimmedLine)) {
          return j;
        }
        if (/^[-*_]{3,}\s*$/.test(trimmedLine)) {
          const rest = lines.slice(j + 1).join('\n');
          if (isPredominantlyZh(rest)) {
            return j;
          }
        }
      }
      return lines.length;
    };

    // Priority 1: Explicit English heading (`### English`, `[EN]`, `**English**`, `Changelog (EN)`, etc.)
    const enIdx = lines.findIndex((l) => enHeadingRe.test(l.trim()));
    if (enIdx !== -1) {
      const endIdx = findZhCutoff(enIdx + 1);
      const enBlock = lines
        .slice(enIdx + 1, endIdx)
        .join('\n')
        .replace(/\n*[-*_]{3,}\s*$/, '')
        .trim();
      if (isPredominantlyEn(enBlock)) return enBlock;
    }

    // Priority 2: Explicit Chinese heading with an English block before it
    const zhIdx = lines.findIndex(
      (l) => pureLangZhHeadingRe.test(l.trim()) || changelogZhHeadingRe.test(l.trim())
    );
    if (zhIdx > 0) {
      const beforeBlock = lines
        .slice(0, zhIdx)
        .join('\n')
        .replace(/\n*[-*_]{3,}\s*$/, '')
        .trim();
      if (isPredominantlyEn(beforeBlock)) return beforeBlock;
    }

    // Priority 3: Horizontal rule splitting a Chinese section and an English section
    for (let i = 0; i < lines.length; i++) {
      if (!/^[-*_]{3,}\s*$/.test(lines[i].trim())) continue;
      const before = lines.slice(0, i).join('\n').trim();
      const after = lines.slice(i + 1).join('\n').trim();
      if (isPredominantlyEn(before) && isPredominantlyZh(after)) {
        return before;
      }
      if (isPredominantlyZh(before) && isPredominantlyEn(after)) {
        return after;
      }
    }

    return text;
  }

  if (zhCount < 15) return text;

  const findEnCutoff = (afterIdx: number): number => {
    for (let j = afterIdx; j < lines.length; j++) {
      const trimmedLine = lines[j].trim();
      if (enHeadingRe.test(trimmedLine)) {
        return j;
      }
      if (/^[-*_]{3,}\s*$/.test(trimmedLine)) {
        const rest = lines.slice(j + 1).join('\n');
        const restZh = countZh(rest);
        const restLatin = countLatin(rest);
        if (restLatin >= 40 && restZh <= Math.max(5, restLatin * 0.06)) {
          return j;
        }
      }
    }
    return lines.length;
  };

  // Priority 1: Standalone `中文` / `简体中文` / `[CN]` section heading -> directly slice body after it
  const langZhIdx = lines.findIndex((l) => pureLangZhHeadingRe.test(l.trim()));
  if (langZhIdx !== -1) {
    const endIdx = findEnCutoff(langZhIdx + 1);
    const zhBlock = lines
      .slice(langZhIdx + 1, endIdx)
      .join('\n')
      .replace(/\n*[-*_]{3,}\s*$/, '')
      .trim();
    if (countZh(zhBlock) >= 15) return zhBlock;
  }

  // Priority 2: Standalone `更新内容` / `更新日志` / `更新说明` heading -> slice after it when preceded only by preamble/bilingual text
  const changelogZhIdx = lines.findIndex((l) => changelogZhHeadingRe.test(l.trim()));
  if (changelogZhIdx !== -1) {
    const beforeLines = lines.slice(0, changelogZhIdx);
    const beforeText = beforeLines.join('\n');
    const beforeLatin = countLatin(beforeText);
    const hasEarlierChineseSectionHeading = beforeLines.some(
      (l) => /^#{1,4}\s+/.test(l.trim()) && countZh(l) >= 2 && !/english/i.test(l)
    );
    const endIdx = findEnCutoff(changelogZhIdx + 1);
    if (changelogZhIdx === 0 || !hasEarlierChineseSectionHeading || beforeLatin >= 25) {
      const zhBlock = lines
        .slice(changelogZhIdx + 1, endIdx)
        .join('\n')
        .replace(/\n*[-*_]{3,}\s*$/, '')
        .trim();
      if (countZh(zhBlock) >= 15) return zhBlock;
    } else if (endIdx < lines.length) {
      const zhBlock = lines
        .slice(0, endIdx)
        .join('\n')
        .replace(/\n*[-*_]{3,}\s*$/, '')
        .trim();
      if (countZh(zhBlock) >= 15) return zhBlock;
    }
  }

  // Priority 3: Chinese-first notes followed by an explicit English duplicate section
  let zhSeenBeforeHeading = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const isEnSectionBoundary = enHeadingRe.test(line) || /^[-*_]{3,}\s*$/.test(line);
    if (isEnSectionBoundary && zhSeenBeforeHeading >= 15) {
      const rest = lines.slice(i + 1).join('\n');
      const restZh = countZh(rest);
      const restLatin = countLatin(rest);
      if (restLatin >= 40 && restZh <= Math.max(5, restLatin * 0.06)) {
        return lines.slice(0, i).join('\n').trim();
      }
    }
    zhSeenBeforeHeading += countZh(line);
  }

  return text;
}

export type GitHubAlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export const GITHUB_ALERT_LABELS: Record<GitHubAlertKind, string> = {
  note: '说明',
  tip: '提示',
  important: '重要',
  warning: '注意',
  caution: '警示'
};

export const GITHUB_ALERT_LABELS_EN: Record<GitHubAlertKind, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution'
};

/**
 * Parse a GitHub Alert marker (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`)
 * at the start of a blockquote line (case-insensitive).
 */
export function parseGitHubAlertMarker(
  line: string,
  locale: ResolvedLocale = 'zh-CN'
): { kind: GitHubAlertKind; label: string; rest: string } | null {
  const match = line.trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i);
  if (!match) return null;
  const kind = match[1].toLowerCase() as GitHubAlertKind;
  return {
    kind,
    label: locale === 'en' ? GITHUB_ALERT_LABELS_EN[kind] : GITHUB_ALERT_LABELS[kind],
    rest: (match[2] || '').trim()
  };
}

/** Extract exact GitHub release tag from `/releases/download/<tag>/...` or `/releases/tag/<tag>`. */
export function extractGitHubReleaseTag(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const match = rawUrl
    .trim()
    .match(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/(?:download|tag)\/([^/?#]+)/i);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

export interface LiveReleaseInfo {
  etag?: string;
  latestVersion?: string;
  publishedAt?: string;
  releaseUrl?: string;
  releaseBody?: string;
  ipaUrl?: string;
  ipaSize?: number;
  apkUrl?: string;
  apkSize?: number;
  checkedAt: number;
}

export interface HistoryReleaseItem {
  id: number;
  version: string;
  tagName: string;
  publishedAt?: string;
  releaseUrl: string;
  assetUrl: string;
  assetName: string;
  assetSize?: number;
}

interface GitHubAssetRaw {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

/** Pick best matching release asset for platform (iOS accepts .ipa/.tipa; Android prefers arm64-v8a > universal > arm32v7). */
export function pickBestReleaseAssetClient(
  assets: GitHubAssetRaw[] | undefined,
  ext: 'ipa' | 'apk'
): { name: string; url: string; size?: number } | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const matchesExt = (nameLower: string): boolean =>
    ext === 'ipa'
      ? nameLower.endsWith('.ipa') || nameLower.endsWith('.tipa')
      : nameLower.endsWith('.apk');
  const candidates = assets
    .map((a) => {
      const name = typeof a?.name === 'string' ? a.name.trim() : '';
      const url = sanitizeHttpsUrl(a?.browser_download_url);
      if (!name || !url || !matchesExt(name.toLowerCase())) return null;
      return {
        name,
        url,
        size: typeof a?.size === 'number' && a.size > 0 ? a.size : undefined
      };
    })
    .filter((x): x is { name: string; url: string; size: number | undefined } => x !== null);
  if (candidates.length === 0) return null;

  if (ext === 'ipa') {
    const nonDebug = candidates.filter((c) => !/debug/i.test(c.name));
    const pool = nonDebug.length > 0 ? nonDebug : candidates;
    return pool.find((c) => c.name.toLowerCase().endsWith('.ipa')) || pool[0];
  }

  const scoreApk = (name: string): number => {
    const n = name.toLowerCase();
    let score = 0;
    const isArm64 = /(arm64-v8a|arm64v8|arm64|aarch64|v8a)/i.test(n);
    const isArm32 = /(armeabi-v7a|arm32v7|armv7|arm32|armeabi|v7a)/i.test(n);
    const isX86 = /(x86_64|x86|x64|mips)/i.test(n);
    const isUniversal = /(universal|all|fat)/i.test(n);

    if (isArm64) score += 300;
    else if (isUniversal || (!isArm32 && !isX86)) score += 200;
    else if (isArm32) score += 100;
    else score += 10;

    if (/debug/i.test(n)) score -= 500;
    if (/(unsigned|wear|tv)/i.test(n)) score -= 200;
    return score;
  };

  return [...candidates].sort((a, b) => scoreApk(b.name) - scoreApk(a.name))[0];
}

const historyCache = new Map<string, HistoryReleaseItem[]>();
const RELEASE_BODY_TIMEOUT_MS = 5000;
const RELEASE_BODY_CACHE_TTL_MS = 10 * 60 * 1000;

export type ReleaseBodyFetchResult =
  | { status: 'success'; text: string }
  | { status: 'empty' }
  | { status: 'error'; message: string };

const bodyCache = new Map<string, { result: { status: 'success'; text: string } | { status: 'empty' }; cachedAt: number }>();

export type GitHubRateLimitResult =
  | { status: 'ok'; remaining: number; limit: number; resetAt?: number }
  | { status: 'invalid'; httpStatus: number }
  | { status: 'network-error' };

export async function fetchGitHubHistoryReleases(
  repoKey: string,
  platform: 'ios' | 'android'
): Promise<{ ok: true; items: HistoryReleaseItem[] } | { ok: false; rateLimited: boolean; message: string }> {
  const normKey = repoKey.trim().toLowerCase();
  const cacheKey = `${platform}:${normKey}`;
  const hit = historyCache.get(cacheKey);
  if (hit) return { ok: true, items: hit };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
    const token = getEffectiveGitHubToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`https://api.github.com/repos/${normKey}/releases?per_page=5`, {
      signal: controller.signal,
      headers
    });
    if (res.status === 401) {
      return { ok: false, rateLimited: false, message: GITHUB_TOKEN_INVALID_MSG };
    }
    if (res.status === 403 || res.status === 429) {
      return { ok: false, rateLimited: true, message: '已达 GitHub 限额（60 次/时），可在设置→进阶配置本地 Token' };
    }
    if (!res.ok) {
      return { ok: false, rateLimited: false, message: `暂无法获取历史版本（HTTP ${res.status}）` };
    }
    const raw = (await res.json()) as Array<{
      id?: number;
      tag_name?: string;
      published_at?: string;
      html_url?: string;
      draft?: boolean;
      assets?: GitHubAssetRaw[];
    }>;
    const list = Array.isArray(raw) ? raw : [];
    const ext = platform === 'android' ? 'apk' : 'ipa';
    const items: HistoryReleaseItem[] = [];
    for (const rel of list) {
      if (!rel || rel.draft) continue;
      const asset = pickBestReleaseAssetClient(rel.assets, ext);
      if (!asset) continue;
      const tagName = typeof rel.tag_name === 'string' ? rel.tag_name.trim() : '';
      const releaseUrl = sanitizeHttpsUrl(rel.html_url) || `https://github.com/${normKey}/releases`;
      items.push({
        id: typeof rel.id === 'number' ? rel.id : items.length + 1,
        tagName,
        version: tagName ? tagName.replace(/^v/i, '') : asset.name,
        publishedAt: typeof rel.published_at === 'string' ? rel.published_at : undefined,
        releaseUrl,
        assetUrl: asset.url,
        assetName: asset.name,
        assetSize: asset.size
      });
      if (items.length >= 5) break;
    }
    historyCache.set(cacheKey, items);
    return { ok: true, items };
  } catch {
    return { ok: false, rateLimited: false, message: '请求超时或网络受限，稍后再试' };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLatestGitHubReleaseBody(
  repoKey: string,
  opts?: { bypassCache?: boolean; releaseTag?: string | null }
): Promise<ReleaseBodyFetchResult> {
  const normKey = repoKey.trim().toLowerCase();
  if (!normKey) return { status: 'empty' };
  const cleanTag = opts?.releaseTag?.trim() || '';
  const cacheKey = cleanTag ? `${normKey}@${cleanTag.toLowerCase()}` : normKey;

  if (!opts?.bypassCache) {
    const cachedMem = bodyCache.get(cacheKey);
    if (cachedMem && Date.now() - cachedMem.cachedAt < RELEASE_BODY_CACHE_TTL_MS) {
      return cachedMem.result;
    }
    const cachedLive = getCachedLiveReleases()[normKey];
    const cachedEtagBody = cachedLive?.releaseBody;
    const tagMatchesCachedLive =
      !cleanTag ||
      (Boolean(cachedLive?.latestVersion) &&
        compareVersions(cleanTag, cachedLive.latestVersion) === 'current');
    if (tagMatchesCachedLive && cachedEtagBody && cachedEtagBody.trim()) {
      const okRes: { status: 'success'; text: string } = {
        status: 'success',
        text: cachedEtagBody.trim()
      };
      bodyCache.set(cacheKey, { result: okRes, cachedAt: Date.now() });
      return okRes;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RELEASE_BODY_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
    const token = getEffectiveGitHubToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const endpoint = cleanTag
      ? `https://api.github.com/repos/${normKey}/releases/tags/${encodeURIComponent(cleanTag)}`
      : `https://api.github.com/repos/${normKey}/releases/latest`;
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers
    });
    if (res.status === 401) {
      return { status: 'error', message: GITHUB_TOKEN_INVALID_MSG };
    }
    if (res.status === 403 || res.status === 429) {
      return { status: 'error', message: 'GitHub 接口限流，请稍后重试' };
    }
    if (res.status === 404) {
      const emptyRes: { status: 'empty' } = { status: 'empty' };
      bodyCache.set(cacheKey, { result: emptyRes, cachedAt: Date.now() });
      return emptyRes;
    }
    if (!res.ok) {
      return { status: 'error', message: '更新说明加载失败' };
    }
    const data = (await res.json()) as { body?: string | null };
    const trimmed = typeof data.body === 'string' ? cleanReleaseNotesText(data.body).slice(0, 1200) : '';
    if (!trimmed) {
      const emptyRes: { status: 'empty' } = { status: 'empty' };
      bodyCache.set(cacheKey, { result: emptyRes, cachedAt: Date.now() });
      return emptyRes;
    }
    const okRes: { status: 'success'; text: string } = { status: 'success', text: trimmed };
    bodyCache.set(cacheKey, { result: okRes, cachedAt: Date.now() });
    return okRes;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'error', message: '更新说明加载超时，请重试' };
    }
    return { status: 'error', message: '更新说明加载失败' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Real connectivity & quota check against GET /rate_limit (5s timeout, does not consume quota).
 * Never logs the token.
 */
export async function verifyGitHubTokenRateLimit(
  rawToken: string
): Promise<GitHubRateLimitResult> {
  const token = rawToken.trim();
  if (!token) return { status: 'invalid', httpStatus: 401 };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.github.com/rate_limit', {
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`
      }
    });
    if (res.status === 401 || res.status === 403) {
      return { status: 'invalid', httpStatus: res.status };
    }
    if (!res.ok) {
      return { status: 'network-error' };
    }
    const data = (await res.json()) as {
      resources?: { core?: { remaining?: number; limit?: number; reset?: number } };
      rate?: { remaining?: number; limit?: number; reset?: number };
    };
    const core = data.resources?.core || data.rate;
    const remaining = typeof core?.remaining === 'number' ? core.remaining : 0;
    const limit = typeof core?.limit === 'number' ? core.limit : 0;
    const resetAt = typeof core?.reset === 'number' ? core.reset * 1000 : undefined;
    if (limit <= 0) return { status: 'network-error' };
    return { status: 'ok', remaining, limit, resetAt };
  } catch {
    return { status: 'network-error' };
  } finally {
    clearTimeout(timer);
  }
}

export interface LiveCheckTarget {
  canonicalId: string;
  repoKey: string;
}

export interface LiveCheckSummary {
  liveByRepo: Record<string, LiveReleaseInfo>;
  checkedCount: number;
  notModifiedCount: number;
  updatedCount: number;
  rateLimited: boolean;
  tokenInvalid?: boolean;
  fromCache: boolean;
  checkedAt: number | null;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

/** Extract normalized `owner/repo` from a GitHub HTTPS URL or `ios:gh:`/`android:gh:` canonicalId. */
export function extractGitHubRepoKey(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  const ghIdMatch = trimmed.match(/^(?:ios|android):gh:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i);
  if (ghIdMatch) {
    const owner = ghIdMatch[1];
    const repo = ghIdMatch[2].replace(/\.git$/i, '');
    if (owner && repo) return `${owner}/${repo}`.toLowerCase();
  }
  const match = trimmed.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/|$|\?|#)/i
  );
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  if (!owner || !repo) return null;
  if (repo.toLowerCase() === 'search' || owner.toLowerCase() === 'topics') return null;
  return `${owner}/${repo}`.toLowerCase();
}

/** Build a lowercase `owner/repo` (plus platform-scoped) lookup index for an AppEntry catalog. */
export function buildRepoIndexMap(catalog: Record<string, AppEntry>): Map<string, AppEntry> {
  const map = new Map<string, AppEntry>();
  for (const entry of Object.values(catalog)) {
    const repoKey =
      extractGitHubRepoKey(entry.repoUrl) || extractGitHubRepoKey(entry.channels?.[0]?.url);
    if (!repoKey) continue;
    const platKey = `${entry.platform}:${repoKey}`;
    if (!map.has(platKey)) map.set(platKey, entry);
    if (!map.has(repoKey)) map.set(repoKey, entry);
  }
  return map;
}

/** Resolve a catalog AppEntry for a favorite: exact canonicalId/targetId first, then same-platform owner/repo fallback. */
export function findCatalogEntryForFavorite(
  fav: Pick<FavoriteRecord, 'canonicalId' | 'snapshot'>,
  catalog: Record<string, AppEntry>,
  repoIndex: Map<string, AppEntry>
): AppEntry | undefined {
  const direct =
    catalog[fav.canonicalId] ||
    (fav.snapshot.targetId ? catalog[fav.snapshot.targetId] : undefined);
  if (direct) return direct;

  const repoKey =
    extractGitHubRepoKey(fav.snapshot.repoUrl) ||
    extractGitHubRepoKey(fav.snapshot.url) ||
    extractGitHubRepoKey(fav.canonicalId);
  if (!repoKey) return undefined;

  const favPlatform: 'ios' | 'android' = fav.canonicalId.startsWith('android:') ? 'android' : 'ios';
  const platHit = repoIndex.get(`${favPlatform}:${repoKey}`);
  if (platHit) return platHit;
  const plainHit = repoIndex.get(repoKey);
  return plainHit && plainHit.platform === favPlatform ? plainHit : undefined;
}

export function getCachedLiveReleases(): Record<string, LiveReleaseInfo> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(ETAG_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, LiveReleaseInfo>;
  } catch {
    return {};
  }
}

export function getLastLiveCheckAt(): number | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(LAST_CHECK_KEY);
    if (!raw) return null;
    const ms = Number.parseInt(raw, 10);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  } catch {
    return null;
  }
}

/**
 * Collect all non-paused app favorites that can be live-checked via GitHub Releases,
 * including non-catalog GitHub-search favorites whose repoUrl or canonicalId carries owner/repo.
 */
export function collectFavoriteLiveTargets(
  favorites: readonly FavoriteRecord[],
  catalogMap: Record<string, AppEntry> = {},
  customCatalogMap: Record<string, AppEntry> = {}
): LiveCheckTarget[] {
  const targets: LiveCheckTarget[] = [];
  for (const fav of favorites) {
    if (!fav || fav.type !== 'app' || fav.trackingPaused) continue;
    const tid = fav.snapshot?.targetId;
    const catalogApp = catalogMap[fav.canonicalId] || (tid ? catalogMap[tid] : undefined);
    const customApp = customCatalogMap[fav.canonicalId] || (tid ? customCatalogMap[tid] : undefined);
    const repoKey =
      extractGitHubRepoKey(catalogApp?.repoUrl) ||
      extractGitHubRepoKey(catalogApp?.channels?.[0]?.url) ||
      extractGitHubRepoKey(customApp?.repoUrl) ||
      extractGitHubRepoKey(customApp?.channels?.[0]?.url) ||
      extractGitHubRepoKey(fav.snapshot?.repoUrl) ||
      extractGitHubRepoKey(fav.snapshot?.url) ||
      extractGitHubRepoKey(fav.canonicalId);
    if (repoKey) {
      targets.push({ canonicalId: fav.canonicalId, repoKey });
    }
  }
  return targets;
}

function saveLiveCache(
  cache: Record<string, LiveReleaseInfo>,
  checkedAt: number
): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(ETAG_CACHE_KEY, JSON.stringify(cache));
    window.localStorage.setItem(LAST_CHECK_KEY, String(checkedAt));
    window.dispatchEvent(new CustomEvent(LIVE_RELEASES_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchLatestWithEtag(
  repoKey: string,
  cached: LiveReleaseInfo | undefined,
  token: string
): Promise<
  | { kind: '304' }
  | { kind: '200'; info: LiveReleaseInfo }
  | { kind: 'unauthorized' }
  | { kind: 'ratelimit' }
  | { kind: 'skip' }
> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json'
    };
    if (cached?.etag) {
      headers['If-None-Match'] = cached.etag;
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`https://api.github.com/repos/${repoKey}/releases/latest`, {
      signal: controller.signal,
      headers
    });

    if (res.status === 304) {
      return { kind: '304' };
    }
    if (res.status === 401) {
      return { kind: 'unauthorized' };
    }
    if (res.status === 403 || res.status === 429) {
      return { kind: 'ratelimit' };
    }
    if (!res.ok) {
      return { kind: 'skip' };
    }

    const etag = res.headers.get('ETag') || res.headers.get('etag') || undefined;
    const data = (await res.json()) as {
      tag_name?: string;
      published_at?: string;
      html_url?: string;
      body?: string | null;
      assets?: GitHubAssetRaw[];
    };
    const rawTag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    const latestVersion = rawTag ? rawTag.replace(/^v/i, '') : cached?.latestVersion;
    const publishedAt =
      typeof data.published_at === 'string' ? data.published_at : cached?.publishedAt;
    const releaseUrl = sanitizeHttpsUrl(data.html_url) || cached?.releaseUrl;
    const bestIpa = pickBestReleaseAssetClient(data.assets, 'ipa');
    const bestApk = pickBestReleaseAssetClient(data.assets, 'apk');
    const versionChanged = Boolean(
      latestVersion && cached?.latestVersion && latestVersion !== cached.latestVersion
    );
    const cleanedBody = typeof data.body === 'string' ? cleanReleaseNotesText(data.body).slice(0, 1200) : '';
    const releaseBody =
      cleanedBody
        ? cleanedBody
        : versionChanged
          ? undefined
          : cached?.releaseBody;

    return {
      kind: '200',
      info: {
        ...(etag ? { etag } : {}),
        ...(latestVersion ? { latestVersion } : {}),
        ...(publishedAt ? { publishedAt } : {}),
        ...(releaseUrl ? { releaseUrl } : {}),
        ...(releaseBody ? { releaseBody } : {}),
        ...(bestIpa?.url ? { ipaUrl: bestIpa.url } : {}),
        ...(typeof bestIpa?.size === 'number' && bestIpa.size > 0 ? { ipaSize: bestIpa.size } : {}),
        ...(bestApk?.url ? { apkUrl: bestApk.url } : {}),
        ...(typeof bestApk?.size === 'number' && bestApk.size > 0 ? { apkSize: bestApk.size } : {}),
        checkedAt: Date.now()
      }
    };
  } catch {
    return { kind: 'skip' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Concurrently check latest GitHub releases for favorited repos using persisted ETags.
 * Hitting HTTP 304 does not count against GitHub's 60 req/hr unauthenticated limit.
 */
export async function checkFavoritesLiveUpdates(
  targets: LiveCheckTarget[],
  opts?: { force?: boolean }
): Promise<LiveCheckSummary> {
  const existingCache = getCachedLiveReleases();
  const lastCheckAt = getLastLiveCheckAt();
  const now = Date.now();

  if (
    !opts?.force &&
    lastCheckAt &&
    now - lastCheckAt < AUTO_LIVE_CHECK_INTERVAL_MS
  ) {
    return {
      liveByRepo: existingCache,
      checkedCount: 0,
      notModifiedCount: 0,
      updatedCount: 0,
      rateLimited: false,
      fromCache: true,
      checkedAt: lastCheckAt
    };
  }

  const uniqueRepos = Array.from(
    new Set(targets.map((t) => t.repoKey.trim().toLowerCase()).filter(Boolean))
  );
  if (uniqueRepos.length === 0) {
    return {
      liveByRepo: existingCache,
      checkedCount: 0,
      notModifiedCount: 0,
      updatedCount: 0,
      rateLimited: false,
      fromCache: false,
      checkedAt: lastCheckAt
    };
  }

  const token = getEffectiveGitHubToken();
  const nextCache: Record<string, LiveReleaseInfo> = { ...existingCache };
  let cursor = 0;
  let checkedCount = 0;
  let notModifiedCount = 0;
  let updatedCount = 0;
  let successCount = 0;
  let rateLimited = false;
  let tokenInvalid = false;

  const worker = async () => {
    while (!rateLimited && !tokenInvalid) {
      const idx = cursor;
      cursor += 1;
      if (idx >= uniqueRepos.length) break;
      const repoKey = uniqueRepos[idx];
      checkedCount += 1;
      const result = await fetchLatestWithEtag(repoKey, nextCache[repoKey], token);
      if (result.kind === 'unauthorized') {
        tokenInvalid = true;
        break;
      }
      if (result.kind === 'ratelimit') {
        rateLimited = true;
        break;
      }
      if (result.kind === '304') {
        successCount += 1;
        notModifiedCount += 1;
        if (nextCache[repoKey]) {
          nextCache[repoKey] = { ...nextCache[repoKey], checkedAt: Date.now() };
        }
      } else if (result.kind === '200') {
        successCount += 1;
        updatedCount += 1;
        nextCache[repoKey] = result.info;
      } else {
        if (nextCache[repoKey]) {
          nextCache[repoKey] = { ...nextCache[repoKey], checkedAt: Date.now() };
        }
      }
    }
  };

  const workers = Array.from(
    { length: Math.min(CONCURRENCY_LIMIT, uniqueRepos.length) },
    () => worker()
  );
  await Promise.all(workers);

  const finalCheckedAt = successCount > 0 ? Date.now() : lastCheckAt;
  if (successCount > 0 && finalCheckedAt !== null) {
    saveLiveCache(nextCache, finalCheckedAt);
  }

  return {
    liveByRepo: nextCache,
    checkedCount,
    notModifiedCount,
    updatedCount,
    rateLimited,
    tokenInvalid,
    fromCache: false,
    checkedAt: finalCheckedAt
  };
}

/**
 * Safety redline: never allow an AppEntry whose displayed `latestVersion` is newer than
 * `channels[0].version` (or whose channel URL is missing) to silently pass through an
 * older version's package link. Falls back to `fallbackReleaseUrl` / `releaseUrl` / `repoUrl`
 * with `action: 'page'` and explicit label.
 */
export function enforceChannelVersionSafety(
  app: AppEntry,
  fallbackReleaseUrl?: string
): AppEntry {
  const latestVer = app.latestVersion?.trim();
  if (!latestVer) return app;

  const primary = app.channels[0];
  const safeFallbackUrl =
    sanitizeHttpsUrl(fallbackReleaseUrl) ||
    sanitizeHttpsUrl(primary?.releaseUrl) ||
    sanitizeHttpsUrl(app.repoUrl);

  if (!primary) {
    if (!safeFallbackUrl) return app;
    return {
      ...app,
      channels: [
        {
          kind: 'official',
          action: 'page',
          label: '前往发布页',
          url: safeFallbackUrl,
          releaseUrl: safeFallbackUrl,
          version: latestVer,
          ...(app.versionDate ? { releasedAt: app.versionDate } : {}),
          lastCheckedAt: app.updatedAt || new Date().toISOString(),
          status: 'ok'
        }
      ]
    };
  }

  const chUrl = sanitizeSourceUrl(primary.url);
  const chVer = primary.version?.trim() || extractGitHubReleaseTag(chUrl || primary.url) || '';
  const isStalePackageChannel =
    Boolean(chVer && compareVersions(chVer, latestVer) === 'update') || !chUrl;

  if (!isStalePackageChannel) return app;

  const targetPageUrl = safeFallbackUrl || '';
  const safePrimary: Channel = {
    ...primary,
    action: 'page',
    label: '前往发布页',
    url: targetPageUrl,
    ...(safeFallbackUrl ? { releaseUrl: safeFallbackUrl } : {}),
    version: latestVer,
    sizeBytes: undefined,
    sha256: undefined
  };

  return {
    ...app,
    channels: [safePrimary, ...app.channels.slice(1)]
  };
}

/**
 * Overlay live GitHub Release info onto a base AppEntry with strict same-platform asset gating:
 * - iOS apps require `live.ipaUrl` to treat `live.latestVersion` as a valid update.
 * - Android apps require `live.apkUrl` to treat `live.latestVersion` as a valid update.
 * - Cross-platform releases (e.g. Android-only `.apk` release on an iOS app) are ignored.
 * - When a same-platform update hits, primary channel `url` & `sizeBytes` are replaced in lockstep.
 * - Always enforces `enforceChannelVersionSafety` so old package URLs are never leaked under a new version.
 */
export function overlayLiveReleaseOnApp(
  base: AppEntry,
  live?: LiveReleaseInfo
): AppEntry {
  const safeBase = enforceChannelVersionSafety(base, live?.releaseUrl);
  if (!live?.latestVersion) return safeBase;

  let safeAssetUrl: string | undefined;
  let assetSize: number | undefined;
  let assetAction: 'ipa' | 'apk' | undefined;

  if (safeBase.platform === 'ios') {
    safeAssetUrl = sanitizeHttpsUrl(live.ipaUrl);
    if (!safeAssetUrl) return safeBase;
    assetSize = typeof live.ipaSize === 'number' && live.ipaSize > 0 ? live.ipaSize : undefined;
    assetAction = 'ipa';
  } else if (safeBase.platform === 'android') {
    safeAssetUrl = sanitizeHttpsUrl(live.apkUrl);
    if (!safeAssetUrl) return safeBase;
    assetSize = typeof live.apkSize === 'number' && live.apkSize > 0 ? live.apkSize : undefined;
    assetAction = 'apk';
  } else {
    const baseVer = safeBase.latestVersion || safeBase.channels[0]?.version;
    if (baseVer && compareVersions(baseVer, live.latestVersion) !== 'update') {
      return safeBase;
    }
    return enforceChannelVersionSafety(
      {
        ...safeBase,
        latestVersion: live.latestVersion,
        ...(live.publishedAt ? { versionDate: live.publishedAt, updatedAt: live.publishedAt } : {})
      },
      live.releaseUrl
    );
  }

  const baseVer = safeBase.latestVersion || safeBase.channels[0]?.version;
  if (baseVer && compareVersions(baseVer, live.latestVersion) !== 'update') {
    return safeBase;
  }

  const safeReleaseUrl = sanitizeHttpsUrl(live.releaseUrl);
  const checkedIso = new Date(live.checkedAt || Date.now()).toISOString();

  const nextPrimary: Channel =
    safeBase.channels.length > 0
      ? {
          ...safeBase.channels[0],
          action: assetAction,
          url: safeAssetUrl,
          version: live.latestVersion,
          sizeBytes: assetSize,
          sha256: undefined,
          ...(safeReleaseUrl ? { releaseUrl: safeReleaseUrl } : {}),
          ...(live.publishedAt ? { releasedAt: live.publishedAt } : {}),
          lastCheckedAt: checkedIso,
          status: 'ok'
        }
      : {
          kind: 'official',
          action: assetAction,
          label: 'GitHub',
          url: safeAssetUrl,
          version: live.latestVersion,
          ...(assetSize !== undefined ? { sizeBytes: assetSize } : {}),
          ...(safeReleaseUrl ? { releaseUrl: safeReleaseUrl } : {}),
          ...(live.publishedAt ? { releasedAt: live.publishedAt } : {}),
          lastCheckedAt: checkedIso,
          status: 'ok'
        };

  return enforceChannelVersionSafety(
    {
      ...safeBase,
      latestVersion: live.latestVersion,
      ...(live.publishedAt ? { versionDate: live.publishedAt, updatedAt: live.publishedAt } : {}),
      channels: [nextPrimary, ...safeBase.channels.slice(1)]
    },
    live.releaseUrl
  );
}

export type InlineMarkdownToken =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'bold'; children: InlineMarkdownToken[] }
  | { type: 'link'; href: string; children: InlineMarkdownToken[] };

/**
 * Tokenize safe inline markdown (**bold**, `code`, [label](https://...))
 * with controlled recursion (depth < 2) and strict HTTPS URL sanitization.
 */
export function tokenizeInlineMarkdown(line: string, depth = 0): InlineMarkdownToken[] {
  const tokens: InlineMarkdownToken[] = [];
  const pattern = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: line.slice(lastIndex, match.index) });
    }
    if (match[2] !== undefined) {
      const inner = match[2];
      tokens.push({
        type: 'bold',
        children:
          depth < 2 ? tokenizeInlineMarkdown(inner, depth + 1) : [{ type: 'text', text: inner }]
      });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'code', text: match[3] });
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const label = match[4];
      const safe = sanitizeHttpsUrl(match[5]);
      const children: InlineMarkdownToken[] =
        depth < 2 ? tokenizeInlineMarkdown(label, depth + 1) : [{ type: 'text', text: label }];
      if (safe) {
        tokens.push({ type: 'link', href: safe, children });
      } else {
        tokens.push(...children);
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: 'text', text: line.slice(lastIndex) });
  }
  return tokens;
}
