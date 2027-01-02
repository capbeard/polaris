import type { AppEntry, ResolvedLocale } from '@/types/contract';
import { t } from './i18n';
import { classifyAppCategory } from './classify';
import {
  cleanReleaseNotesText,
  extractGitHubRepoKey,
  pickBestReleaseAssetClient
} from './githubReleases';
import { getPrimaryEnglishIntentTerm } from './searchSynonyms';
import { getEffectiveGitHubToken } from './storage';
import { sanitizeAvatarSrc, sanitizeHttpsUrl } from './url';

export type GitHubSearchMode = 'ios' | 'android';

export interface GitHubRepoHit {
  id: number;
  fullName: string;
  name: string;
  description: string;
  htmlUrl: string;
  stars: number;
  updatedAt: string;
  topics: string[];
  assetKind: 'ipa' | 'apk' | 'none';
  releaseUrl?: string;
  releaseAssetUrl?: string;
  assetSize?: number;
  releasePublishedAt?: string;
  releaseNotes?: string;
  latestVersion?: string;
  hasIpa?: boolean;
  hasApk?: boolean;
  inspected?: boolean;
  isLowRelevance?: boolean;
}

export type GitHubSearchResult =
  | { ok: true; items: GitHubRepoHit[]; fromCache: boolean }
  | { ok: false; rateLimited: boolean; message: string; fallbackUrl: string };

const CACHE_KEY = 'polaris:gh-search-cache:v6';
const LEGACY_CACHE_KEYS = [
  'polaris:gh-search-cache:v5',
  'polaris:gh-search-cache:v4',
  'polaris:gh-search-cache:v3',
  'polaris:gh-search-cache:v2',
  'nw:gh-search-cache:v1'
] as const;
const CACHE_TTL_MS = 20 * 60 * 1000;

const NOISE_TOPICS = new Set([
  'homebrew',
  'homebrew-cask',
  'homebrew-tap',
  'dotfiles',
  'awesome',
  'awesome-list',
  'awesome-lists',
  'cli',
  'tutorial',
  'tutorials',
  'documentation',
  'docs',
  'cheatsheet',
  'interview',
  'leetcode',
  'wordlist',
  'dictionary',
  'corpus',
  'dataset',
  'datasets',
  'userscript',
  'tampermonkey',
  'greasyfork',
  'violentmonkey',
  'api-collection',
  'public-apis',
  'clash-rules',
  'surge-rules',
  'quantumult-x',
  'adblock-list',
  'filterlist',
  'hosts',
  'roadmap',
  'course',
  'ebook',
  'chrome-extension',
  'browser-extension'
]);

const NON_APP_NAME_RE =
  /(?:^|\/)(?:homebrew-|cask|tap$|.*-cli$|cli-|dotfiles|awesome(?:-|_|$)|.*-awesome$)|(?:^|[-_/.])(?:tutorials?|cheatsheets?|roadmaps?|interviews?|public-apis|userscripts?|tampermonkey|rulesets?|filterlists?|wordlists?|corpus|datasets?|docs)(?:$|[-_/.])/i;

const NON_APP_DESC_RE =
  /(?:教程|学习资料|学习路线|面试|题库|电子书|词库|语料|数据集|油猴|用户脚本|谷歌插件|chrome\s*插件|chrome\s*扩展|浏览器插件|浏览器扩展|规则源|分流规则|去广告规则|规则集|订阅规则|重写规则|接口集合|API\s*集合|公共\s*API|收集整理|资源列表|精选列表|\b(?:awesome\s+list|curated\s+list|cheatsheet|userscripts?|tampermonkey|greasyfork|greasemonkey|chrome\s+extensions?|browser\s+extensions?|wordlists?|corpus|datasets?|public\s+apis?|api\s+collection|filter\s+lists?|adblock\s+rules?|routing\s+rules?)\b)/i;

const CJK_RE = /[\u3400-\u9fff]/;

/**
 * Build the GitHub Search API repository qualifier.
 * - For single CJK terms (no spaces or quotes) matching an intent cluster, maps directly to
 *   its canonical English keyword (`${primaryEn} ${platformFilter}`), keeping only one
 *   parenthesized OR group to avoid GitHub Search API's dual-parenthesized OR 0-result bug.
 * - For unmatched single CJK terms, wraps the term in double quotes (`"${q}" ${platformFilter}`)
 *   to prevent single-character splitting.
 * - Keeps pure English, multi-token, or quoted queries unchanged.
 */
export function buildGitHubSearchQualifier(
  rawQuery: string,
  mode: GitHubSearchMode = 'ios'
): string {
  const q = rawQuery.trim();
  const platformFilter = mode === 'ios' ? '(ipa OR ios OR sideload)' : '(apk OR android)';
  if (!q) return platformFilter;

  if (CJK_RE.test(q) && !/\s/.test(q) && !q.includes('"')) {
    const primaryEn = getPrimaryEnglishIntentTerm(q);
    if (primaryEn) {
      return `${primaryEn} ${platformFilter}`;
    }
    return `"${q}" ${platformFilter}`;
  }

  return `${q} ${platformFilter}`;
}

const EXPLICIT_PLATFORM_TERM_RE = /\b(?:ipa|ios|sideload|apk|android)\b|topic:/i;

/**
 * Build a bare repository search qualifier without platform keywords so cross-platform
 * projects whose descriptions omit `ipa`/`ios`/`sideload` (e.g. `itv`) can still be
 * discovered and verified via their GitHub Releases `.ipa` assets.
 */
export function buildGitHubBareSearchQualifier(rawQuery: string): string {
  const q = rawQuery.trim();
  if (!q) return '';
  if (CJK_RE.test(q) && !/\s/.test(q) && !q.includes('"')) {
    const primaryEn = getPrimaryEnglishIntentTerm(q);
    if (primaryEn) return primaryEn;
    return `"${q}"`;
  }
  return q;
}

function isSpecificProjectNameQuery(rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (!q || /\s/.test(q) || q.includes('"')) return false;
  if (CJK_RE.test(q) && Boolean(getPrimaryEnglishIntentTerm(q))) return false;
  return true;
}

function isExactRepoNameMatch(
  hit: Pick<GitHubRepoHit, 'name' | 'fullName'>,
  rawQuery: string
): boolean {
  const qLower = rawQuery.trim().toLowerCase();
  if (!qLower) return false;
  return hit.name.toLowerCase() === qLower || hit.fullName.toLowerCase() === qLower;
}

/**
 * Decide whether to run a single supplemental bare-keyword GitHub repo search after the
 * platform-qualified search, balancing cross-platform recall against API quota:
 * - Skip when the user already typed explicit platform/topic qualifiers.
 * - Trigger when qualified search found 0 target-package hits, <4 non-noise hits,
 *   or a specific project name query did not yet yield an exact-name target-package hit.
 */
export function shouldSupplementBareGitHubSearch(
  rawQuery: string,
  qualifiedHits: GitHubRepoHit[],
  mode: GitHubSearchMode = 'ios'
): boolean {
  const q = rawQuery.trim();
  if (!q || EXPLICIT_PLATFORM_TERM_RE.test(q)) return false;

  const targetExt = mode === 'android' ? 'apk' : 'ipa';
  const matchedPackageHits = qualifiedHits.filter((h) => h.assetKind === targetExt);
  if (matchedPackageHits.length === 0) return true;

  const nonNoiseHits = qualifiedHits.filter((h) => !h.isLowRelevance);
  if (nonNoiseHits.length < 4) return true;

  if (
    isSpecificProjectNameQuery(q) &&
    !matchedPackageHits.some((h) => isExactRepoNameMatch(h, q))
  ) {
    return true;
  }

  return false;
}

/**
 * Identify clearly non-installable repositories (tutorials, docs, wordlists/corpora,
 * userscripts, API collections, proxy/adblock rulesets, awesome lists, CLI/Homebrew)
 * so they can be folded below real app hits when lacking a same-platform package.
 */
export function isNoiseRepo(
  fullName: string,
  name: string,
  topics: string[],
  mode: GitHubSearchMode,
  description = ''
): boolean {
  if (mode !== 'ios' && mode !== 'android') return false;
  if (NON_APP_NAME_RE.test(fullName) || NON_APP_NAME_RE.test(name)) return true;
  if (description && NON_APP_DESC_RE.test(description)) return true;
  return topics.some((t) => NOISE_TOPICS.has(t.toLowerCase()));
}

/** Detect default GitHub owner/pixel avatars (`github.com/<owner>.png` or `avatars.githubusercontent.com`). */
export function isDefaultGitHubOwnerAvatarUrl(rawUrl?: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  return /^https?:\/\/(?:avatars\.githubusercontent\.com\/|github\.com\/[^/?#]+\.png(?:$|[?#]))/i.test(
    rawUrl.trim()
  );
}

/** Compute normalized entity deduplication key (`repo:<owner/repo>` or fallback `id:<canonicalId>`). */
export function getAppEntityDedupKey(
  app: Pick<AppEntry, 'canonicalId' | 'repoUrl' | 'channels'>,
  extraUrls?: Array<string | undefined>
): string {
  const candidates = [
    app.repoUrl,
    app.channels?.[0]?.url,
    app.channels?.[0]?.releaseUrl,
    ...(extraUrls || [])
  ];
  for (const url of candidates) {
    const repoKey = extractGitHubRepoKey(url);
    if (repoKey) return `repo:${repoKey}`;
  }
  return `id:${String(app.canonicalId || '').trim().toLowerCase()}`;
}

/**
 * Deduplicate local search hits across groups with strict priority:
 * `收藏` (favorites) > `开源库` (catalog) > `软件源` (customSources).
 */
export function dedupeLocalSearchGroups<TFav, TCat, TCustom>(
  groups: {
    favorites: TFav[];
    catalog: TCat[];
    customSources: TCustom[];
  },
  getKey: {
    favorite: (item: TFav) => string;
    catalog: (item: TCat) => string;
    customSource: (item: TCustom) => string;
  }
): {
  favorites: TFav[];
  catalog: TCat[];
  customSources: TCustom[];
} {
  const seen = new Set<string>();
  const takeUnique = <T>(items: T[], keyFn: (item: T) => string): T[] => {
    const out: T[] = [];
    for (const item of items) {
      const k = keyFn(item);
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      out.push(item);
    }
    return out;
  };

  const favorites = takeUnique(groups.favorites, getKey.favorite);
  const catalog = takeUnique(groups.catalog, getKey.catalog);
  const customSources = takeUnique(groups.customSources, getKey.customSource);
  return { favorites, catalog, customSources };
}

/** Return true when a GitHub search hit should be folded into the bottom non-package section. */
export function isGitHubHitFolded(
  hit: Pick<GitHubRepoHit, 'isLowRelevance' | 'inspected' | 'hasIpa' | 'hasApk'>,
  mode: GitHubSearchMode = 'ios'
): boolean {
  if (hit.isLowRelevance) return true;
  if (!hit.inspected) return false;
  return mode === 'android' ? hit.hasApk === false : hit.hasIpa === false;
}

/** Return restrained gray status label for cross-platform or non-package GitHub search hits. */
export function getGitHubHitAuxBadge(
  hit: Pick<GitHubRepoHit, 'assetKind' | 'hasIpa' | 'hasApk' | 'inspected' | 'isLowRelevance'>,
  mode: 'ios' | 'android' = 'ios',
  locale: ResolvedLocale = 'zh-CN'
): string | undefined {
  if (mode === 'ios' && hit.assetKind !== 'ipa') {
    if (hit.hasApk && !hit.hasIpa) return t('search.badgeApkOnly', undefined, locale);
    if (hit.isLowRelevance || hit.inspected) return t('search.badgeNonPackage', undefined, locale);
  }
  return undefined;
}

/** Pick best known local icon for a GitHub repo key, preferring non-avatar real app icons. */
export function pickBestLocalRepoIcon(
  candidates: Array<string | undefined>
): string | undefined {
  let fallbackSafe: string | undefined;
  for (const raw of candidates) {
    const safe = sanitizeAvatarSrc(raw);
    if (!safe) continue;
    if (!isDefaultGitHubOwnerAvatarUrl(safe)) return safe;
    if (!fallbackSafe) fallbackSafe = safe;
  }
  return fallbackSafe;
}

interface CacheEntry {
  savedAt: number;
  items: GitHubRepoHit[];
}

function readCache(cacheId: string): GitHubRepoHit[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    for (const oldKey of LEGACY_CACHE_KEYS) {
      window.localStorage.removeItem(oldKey);
    }
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CacheEntry>;
    const entry = map[cacheId];
    if (!entry || !Array.isArray(entry.items)) return null;
    if (Date.now() - entry.savedAt > CACHE_TTL_MS) return null;
    return entry.items;
  } catch {
    return null;
  }
}

function writeCache(cacheId: string, items: GitHubRepoHit[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CacheEntry>) : {};
    map[cacheId] = { savedAt: Date.now(), items };
    const entries = Object.entries(map)
      .sort((a, b) => b[1].savedAt - a[1].savedAt)
      .slice(0, 18);
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchWithTimeout(url: string, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const token = getEffectiveGitHubToken();
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers
    });
  } finally {
    clearTimeout(timer);
  }
}

export interface InspectedReleaseResult {
  inspected: boolean;
  matched: boolean;
  hasIpa: boolean;
  hasApk: boolean;
  releaseUrl?: string;
  releaseAssetUrl?: string;
  assetSize?: number;
  publishedAt?: string;
  releaseNotes?: string;
  latestVersion?: string;
}

async function inspectReleaseAsset(
  fullName: string,
  ext: 'ipa' | 'apk'
): Promise<InspectedReleaseResult> {
  try {
    const res = await fetchWithTimeout(
      `https://api.github.com/repos/${fullName}/releases/latest`,
      5500
    );
    if (res.status === 404) {
      return { inspected: true, matched: false, hasIpa: false, hasApk: false };
    }
    if (!res.ok) {
      return { inspected: false, matched: false, hasIpa: false, hasApk: false };
    }
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      published_at?: string;
      body?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    };
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const ipaAsset = pickBestReleaseAssetClient(assets, 'ipa');
    const apkAsset = pickBestReleaseAssetClient(assets, 'apk');
    const targetAsset = ext === 'ipa' ? ipaAsset : apkAsset;
    const safeRelease = sanitizeHttpsUrl(data.html_url);
    const cleanedNotes =
      typeof data.body === 'string' ? cleanReleaseNotesText(data.body).slice(0, 1200) : '';
    return {
      inspected: true,
      matched: Boolean(targetAsset),
      hasIpa: Boolean(ipaAsset),
      hasApk: Boolean(apkAsset),
      releaseUrl: safeRelease,
      releaseAssetUrl: targetAsset?.url,
      assetSize: targetAsset?.size,
      publishedAt: typeof data.published_at === 'string' ? data.published_at : undefined,
      releaseNotes: cleanedNotes || undefined,
      latestVersion:
        typeof data.tag_name === 'string' ? data.tag_name.replace(/^v/i, '') : undefined
    };
  } catch {
    return { inspected: false, matched: false, hasIpa: false, hasApk: false };
  }
}

/** On-demand resolve latest release assets for an uninspected GitHub search result. */
export async function fetchGitHubRepoRelease(
  fullName: string,
  mode: 'ios' | 'android'
): Promise<InspectedReleaseResult> {
  return inspectReleaseAsset(fullName, mode === 'android' ? 'apk' : 'ipa');
}

const GITHUB_RESERVED_OWNERS = new Set([
  'topics',
  'orgs',
  'settings',
  'features',
  'explore',
  'marketplace',
  'sponsors',
  'trending',
  'collections',
  'events',
  'about',
  'pricing',
  'enterprise',
  'login',
  'signup',
  'join',
  'search',
  'notifications',
  'issues',
  'pulls',
  'codespaces',
  'discussions',
  'security',
  'apps',
  'site',
  'contact',
  'customer-stories',
  'solutions',
  'readme',
  'new'
]);

const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const GITHUB_URL_GLOBAL_RE =
  /(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9_.-]+)(?=$|[/?#\s)\]>"'<,;:!！。；：？（）【】《》，、]|[^\x00-\x7F])/gi;
const BARE_OWNER_REPO_RE = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9_.-]+)$/;

export interface BatchGitHubReposParseResult {
  /** Normalized lowercase `owner/repo` list (deduped in order, capped at maxCount). */
  repos: string[];
  /** Total unique valid repositories matched before truncation. */
  totalMatched: number;
  /** True when unique matches exceeded maxCount. */
  truncated: boolean;
}

/**
 * Parse a freeform paste (newlines, spaces, commas, mixed chat logs, Markdown, HTML bookmarks,
 * GitHub URLs or bare `owner/repo`) into normalized lowercase `owner/repo` identifiers,
 * filtering reserved paths and non-repository URLs while preserving source order.
 */
export function parseBatchGitHubRepos(
  rawText: string,
  maxCount = 20
): BatchGitHubReposParseResult {
  if (!rawText || typeof rawText !== 'string') {
    return { repos: [], totalMatched: 0, truncated: false };
  }
  const limit = Math.max(1, Math.floor(maxCount));
  const candidates: Array<{ index: number; key: string }> = [];

  const normalizePair = (owner: string, rawRepo: string): string | null => {
    const ownerLower = owner.toLowerCase();
    if (!GITHUB_OWNER_RE.test(owner) || GITHUB_RESERVED_OWNERS.has(ownerLower)) return null;
    const repo = rawRepo.replace(/\.git$/i, '').replace(/\.+$/, '');
    if (!repo || repo === '.' || repo === '..' || !GITHUB_REPO_RE.test(repo)) return null;
    return `${ownerLower}/${repo.toLowerCase()}`;
  };

  // Pass 1: Global scan for GitHub repository URLs inside HTML attributes, Markdown, or prose.
  const blank = (m: string) => ' '.repeat(m.length);
  const maskedAfterUrls = rawText.replace(GITHUB_URL_GLOBAL_RE, (full, owner: string, rawRepo: string, offset: number) => {
    if (offset > 0 && /[A-Za-z0-9._/-]/.test(rawText[offset - 1])) {
      return full;
    }
    const key = normalizePair(owner, rawRepo);
    if (key) {
      candidates.push({ index: offset, key });
    }
    return blank(full);
  });

  // Mask remaining URLs and HTML tags/attributes so non-GitHub paths or MIME types cannot leak into bare parsing.
  const maskedForBare = maskedAfterUrls
    .replace(/https?:\/\/[^\s"'<>，、；。！？）)】》]+/gi, blank)
    .replace(/<[^>]*>/g, blank);

  // Pass 2: Scan remaining bare `owner/repo` tokens with original offsets intact.
  const tokenRe = /[^\s,;，、。；：！？（）【】《》"'<>`]+/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(maskedForBare)) !== null) {
    const rawToken = match[0];
    const cleaned = rawToken.replace(/^[([{•*·]+|[)\]}.,:;!?]+$/g, '');
    if (!cleaned || cleaned.includes('://')) continue;
    const bareMatch = cleaned.match(BARE_OWNER_REPO_RE);
    if (!bareMatch) continue;
    const key = normalizePair(bareMatch[1], bareMatch[2]);
    if (key) {
      candidates.push({ index: match.index, key });
    }
  }

  candidates.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const all: string[] = [];
  for (const item of candidates) {
    if (!seen.has(item.key)) {
      seen.add(item.key);
      all.push(item.key);
    }
  }

  const truncated = all.length > limit;
  return {
    repos: truncated ? all.slice(0, limit) : all,
    totalMatched: all.length,
    truncated
  };
}

export type FetchGitHubRepoDetailedResult =
  | { ok: true; hit: GitHubRepoHit }
  | { ok: false; reason: 'invalid' | 'not_found' | 'rate_limited' | 'network' };

/** Fetch single GitHub repository + latest release with structured error reason. */
export async function fetchGitHubRepoDetailed(
  fullName: string,
  mode: 'ios' | 'android'
): Promise<FetchGitHubRepoDetailedResult> {
  const clean = fullName.trim().replace(/^\/+|\/+$/g, '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) {
    return { ok: false, reason: 'invalid' };
  }
  try {
    const res = await fetchWithTimeout(`https://api.github.com/repos/${clean}`, 6500);
    if (!res.ok) {
      if (res.status === 404) return { ok: false, reason: 'not_found' };
      if (res.status === 403 || res.status === 429) return { ok: false, reason: 'rate_limited' };
      return { ok: false, reason: 'network' };
    }
    const item = (await res.json()) as {
      id: number;
      full_name?: string;
      name?: string;
      description?: string | null;
      html_url?: string;
      stargazers_count?: number;
      updated_at?: string;
      topics?: string[];
    };
    const htmlUrl = sanitizeHttpsUrl(item.html_url);
    if (!htmlUrl || !item.full_name) return { ok: false, reason: 'not_found' };
    const ext = mode === 'android' ? 'apk' : 'ipa';
    const rel = await inspectReleaseAsset(item.full_name, ext);
    return {
      ok: true,
      hit: {
        id: item.id,
        fullName: item.full_name,
        name: item.name || item.full_name,
        description:
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim()
            : t('gh.noRepoDescription'),
        htmlUrl,
        stars: typeof item.stargazers_count === 'number' ? item.stargazers_count : 0,
        updatedAt: typeof item.updated_at === 'string' ? item.updated_at : '',
        topics: Array.isArray(item.topics) ? item.topics.slice(0, 4) : [],
        assetKind: rel.matched ? ext : 'none',
        releaseUrl: rel.releaseUrl,
        releaseAssetUrl: rel.releaseAssetUrl,
        assetSize: rel.assetSize,
        releasePublishedAt: rel.publishedAt,
        releaseNotes: rel.releaseNotes,
        latestVersion: rel.latestVersion,
        hasIpa: rel.hasIpa,
        hasApk: rel.hasApk,
        inspected: rel.inspected
      }
    };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

/** Fetch single GitHub repository + latest release for Share Extension import. */
export async function fetchGitHubRepoByFullName(
  fullName: string,
  mode: 'ios' | 'android'
): Promise<GitHubRepoHit | null> {
  const res = await fetchGitHubRepoDetailed(fullName, mode);
  return res.ok ? res.hit : null;
}

/** Convert any GitHub search hit into a first-class AppEntry compatible with AppCard & Favorites. */
export function githubHitToAppEntry(
  hit: GitHubRepoHit,
  fallbackPlatform: 'ios' | 'android'
): AppEntry {
  const effectivePlatform: 'ios' | 'android' =
    hit.assetKind === 'apk'
      ? 'android'
      : hit.assetKind === 'ipa'
        ? 'ios'
        : fallbackPlatform;
  const owner = hit.fullName.split('/')[0] || '';
  const channelUrl = hit.releaseAssetUrl || hit.releaseUrl || hit.htmlUrl;
  const action =
    hit.assetKind === 'ipa'
      ? 'ipa'
      : hit.assetKind === 'apk'
        ? 'apk'
        : 'page';
  const updatedAt = hit.releasePublishedAt || hit.updatedAt;

  return {
    canonicalId: `${effectivePlatform}:gh:${hit.fullName.toLowerCase()}`,
    platform: effectivePlatform,
    name: hit.name,
    ...(owner ? { author: owner, iconUrl: `https://github.com/${owner}.png?size=80` } : {}),
    repoUrl: hit.htmlUrl,
    summary: hit.description || t('gh.fallbackRepoSummary'),
    ...(hit.releaseNotes ? { releaseNotes: hit.releaseNotes } : {}),
    hasReleaseNotes: Boolean(hit.releaseNotes),
    category: classifyAppCategory(hit.name, hit.description),
    featured: false,
    isOfficial: false,
    stars: hit.stars > 0 ? hit.stars : undefined,
    latestVersion: hit.latestVersion,
    versionDate: updatedAt || undefined,
    updatedAt: updatedAt || undefined,
    channels: [
      {
        kind: 'official',
        action,
        label: action === 'page' ? t('gh.repoLabel') : 'GitHub Releases',
        url: channelUrl,
        ...(hit.releaseUrl ? { releaseUrl: hit.releaseUrl } : {}),
        ...(hit.latestVersion ? { version: hit.latestVersion } : {}),
        ...(updatedAt ? { releasedAt: updatedAt } : {}),
        ...(typeof hit.assetSize === 'number' && hit.assetSize > 0
          ? { sizeBytes: hit.assetSize }
          : {}),
        lastCheckedAt: new Date().toISOString(),
        status: 'ok'
      }
    ]
  };
}

/** Search public open-source AltSource repositories on GitHub when user enters a non-URL keyword. */
export async function searchGitHubAltSources(
  rawKeyword: string
): Promise<
  | { ok: true; items: Array<{ id: number; fullName: string; description: string; stars: number; htmlUrl: string }> }
  | { ok: false; message: string }
> {
  const q = rawKeyword.trim();
  if (!q) return { ok: false, message: t('gh.enterKeyword') };
  const query = `${q} (topic:altsource OR topic:altstore-source OR altstore-source)`;
  try {
    const res = await fetchWithTimeout(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=8`,
      7000
    );
    if (res.status === 401) {
      return { ok: false, message: t('favorites.toastTokenInvalid') };
    }
    if (res.status === 403 || res.status === 429) {
      return { ok: false, message: t('gh.altSourceRateLimited') };
    }
    if (!res.ok) {
      return { ok: false, message: t('gh.altSourceHttpError', { status: res.status }) };
    }
    const data = (await res.json()) as {
      items?: Array<{
        id: number;
        full_name?: string;
        description?: string | null;
        stargazers_count?: number;
        html_url?: string;
      }>;
    };
    const items = (Array.isArray(data.items) ? data.items : [])
      .map((it) => {
        const htmlUrl = sanitizeHttpsUrl(it.html_url);
        if (!htmlUrl || !it.full_name) return null;
        return {
          id: it.id,
          fullName: it.full_name,
          description: (it.description || t('gh.fallbackAltSourceDesc')).trim(),
          stars: typeof it.stargazers_count === 'number' ? it.stargazers_count : 0,
          htmlUrl
        };
      })
      .filter((x): x is { id: number; fullName: string; description: string; stars: number; htmlUrl: string } => x !== null);
    return { ok: true, items };
  } catch {
    return { ok: false, message: t('gh.networkTimeout') };
  }
}

interface RawGitHubRepoItem {
  id: number;
  full_name?: string;
  name?: string;
  description?: string | null;
  html_url?: string;
  stargazers_count?: number;
  updated_at?: string;
  topics?: string[];
}

function mapRawGitHubItems(rawList: RawGitHubRepoItem[], mode: GitHubSearchMode): GitHubRepoHit[] {
  return rawList
    .map((item): GitHubRepoHit | null => {
      const htmlUrl = sanitizeHttpsUrl(item.html_url);
      if (!htmlUrl || !item.full_name) return null;
      const topics = Array.isArray(item.topics) ? item.topics : [];
      const name = item.name || item.full_name;
      const desc = typeof item.description === 'string' ? item.description : '';
      return {
        id: item.id,
        fullName: item.full_name,
        name,
        description: desc || t('gh.noRepoDescription'),
        htmlUrl,
        stars: typeof item.stargazers_count === 'number' ? item.stargazers_count : 0,
        updatedAt: typeof item.updated_at === 'string' ? item.updated_at : '',
        topics: topics.slice(0, 4),
        assetKind: 'none',
        isLowRelevance: isNoiseRepo(item.full_name, name, topics, mode, desc)
      };
    })
    .filter((x): x is GitHubRepoHit => x !== null);
}

async function inspectGitHubHits(
  targets: GitHubRepoHit[],
  mode: GitHubSearchMode
): Promise<boolean> {
  if (targets.length === 0) return true;
  const ext = mode === 'android' ? 'apk' : 'ipa';
  let allCompleted = true;
  const checks = await Promise.all(targets.map((hit) => inspectReleaseAsset(hit.fullName, ext)));
  checks.forEach((chk, idx) => {
    const target = targets[idx];
    if (!target) return;
    if (!chk.inspected) {
      allCompleted = false;
      target.inspected = false;
      return;
    }
    target.inspected = true;
    target.hasIpa = chk.hasIpa;
    target.hasApk = chk.hasApk;
    target.releaseUrl = chk.releaseUrl;
    target.releaseAssetUrl = chk.releaseAssetUrl;
    target.assetSize = chk.assetSize;
    target.releasePublishedAt = chk.publishedAt;
    target.releaseNotes = chk.releaseNotes;
    target.latestVersion = chk.latestVersion;
    if (chk.matched) {
      target.assetKind = ext;
      target.isLowRelevance = false;
    } else {
      // Completed release probe without a matching package (APK-only, desktop-only, or no assets): fold to bottom
      target.isLowRelevance = true;
    }
  });
  return allCompleted;
}

/** Client-side direct GitHub Search API call with 20m cache and 403/429 graceful fallback. */
export async function searchGitHubRepos(
  rawQuery: string,
  mode: GitHubSearchMode = 'ios'
): Promise<GitHubSearchResult> {
  const q = rawQuery.trim();
  const fallbackUrl = `https://github.com/search?q=${encodeURIComponent(q)}&type=repositories`;
  if (!q) {
    return {
      ok: false,
      rateLimited: false,
      message: t('gh.enterKeywordForGithub'),
      fallbackUrl
    };
  }

  const cacheId = `${mode}:${q.toLowerCase()}`;
  const cached = readCache(cacheId);
  if (cached) {
    return { ok: true, items: cached, fromCache: true };
  }

  const qualifier = buildGitHubSearchQualifier(q, mode);

  const apiUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    qualifier
  )}&sort=stars&order=desc&per_page=12`;

  try {
    const res = await fetchWithTimeout(apiUrl, 7000);
    if (res.status === 401) {
      return {
        ok: false,
        rateLimited: false,
        message: t('favorites.toastTokenInvalid'),
        fallbackUrl
      };
    }
    if (res.status === 403 || res.status === 429) {
      return {
        ok: false,
        rateLimited: true,
        message: t('gh.repoRateLimited'),
        fallbackUrl
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        rateLimited: false,
        message: t('gh.repoHttpError', { status: res.status }),
        fallbackUrl
      };
    }

    const data = (await res.json()) as { items?: RawGitHubRepoItem[] };
    const rawList = Array.isArray(data.items) ? data.items : [];
    const mappedHits = mapRawGitHubItems(rawList, mode);

    const nonNoise = mappedHits.filter((h) => !h.isLowRelevance);
    const noise = mappedHits.filter((h) => h.isLowRelevance);

    const ext = mode === 'android' ? 'apk' : 'ipa';
    let allInspectionsCompleted = await inspectGitHubHits(nonNoise.slice(0, 8), mode);

    const mergedHits: GitHubRepoHit[] = [...nonNoise, ...noise];

    if (shouldSupplementBareGitHubSearch(q, mergedHits, mode)) {
      const bareQualifier = buildGitHubBareSearchQualifier(q);
      if (bareQualifier && bareQualifier.toLowerCase() !== qualifier.toLowerCase()) {
        try {
          const bareUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
            bareQualifier
          )}&sort=stars&order=desc&per_page=8`;
          const bareRes = await fetchWithTimeout(bareUrl, 6500);
          if (bareRes.ok) {
            const bareData = (await bareRes.json()) as { items?: RawGitHubRepoItem[] };
            const seenKeys = new Set(mergedHits.map((h) => h.fullName.toLowerCase()));
            const bareMapped = mapRawGitHubItems(
              Array.isArray(bareData.items) ? bareData.items : [],
              mode
            ).filter((hit) => {
              const key = hit.fullName.toLowerCase();
              if (seenKeys.has(key)) return false;
              seenKeys.add(key);
              return true;
            });

            const qLower = q.toLowerCase();
            const bareNonNoise = bareMapped.filter((h) => !h.isLowRelevance);
            const bareNoise = bareMapped.filter((h) => h.isLowRelevance);

            // Prioritize exact/substring repo name matches for Release probing under quota cap
            const prioritizedBare = [...bareNonNoise].sort((a, b) => {
              const aExact = isExactRepoNameMatch(a, q) ? 0 : a.name.toLowerCase().includes(qLower) ? 1 : 2;
              const bExact = isExactRepoNameMatch(b, q) ? 0 : b.name.toLowerCase().includes(qLower) ? 1 : 2;
              if (aExact !== bExact) return aExact - bExact;
              return b.stars - a.stars;
            });

            const bareTargets = prioritizedBare.slice(0, 5);
            const bareInspectedOk = await inspectGitHubHits(bareTargets, mode);
            if (!bareInspectedOk) {
              allInspectionsCompleted = false;
            }

            // Fold bare-search hits without a matching package into the bottom section
            for (const hit of bareNonNoise) {
              if (hit.assetKind !== ext) {
                hit.isLowRelevance = true;
              }
            }

            mergedHits.push(...bareNonNoise, ...bareNoise);
          } else {
            allInspectionsCompleted = false;
          }
        } catch {
          allInspectionsCompleted = false;
        }
      }
    }

    const baseHits = mergedHits.sort((a, b) => {
      const aTier = a.assetKind === ext ? 0 : a.isLowRelevance ? 2 : 1;
      const bTier = b.assetKind === ext ? 0 : b.isLowRelevance ? 2 : 1;
      if (aTier !== bTier) return aTier - bTier;
      return b.stars - a.stars;
    });

    if (allInspectionsCompleted) {
      writeCache(cacheId, baseHits);
    }
    return { ok: true, items: baseHits, fromCache: false };
  } catch {
    return {
      ok: false,
      rateLimited: false,
      message: t('gh.repoTimeout'),
      fallbackUrl
    };
  }
}
