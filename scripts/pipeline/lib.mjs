import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const PIPELINE_DIR = __dirname;
export const DATA_DIR = path.join(ROOT_DIR, 'public', 'data');

export async function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export const DATA_SCHEMA_VERSION = 1;

export function withContractEnvelope(payload, nowIso = new Date().toISOString()) {
  const base = payload && typeof payload === 'object' ? payload : {};
  const generatedAt =
    typeof base.generatedAt === 'string' && base.generatedAt.trim()
      ? base.generatedAt.trim()
      : typeof base.updatedAt === 'string' && base.updatedAt.trim()
        ? base.updatedAt.trim()
        : nowIso;
  const envelope = {
    schemaVersion: DATA_SCHEMA_VERSION,
    generatedAt,
    ...(typeof base.minAppVersion === 'string' && base.minAppVersion.trim()
      ? { minAppVersion: base.minAppVersion.trim() }
      : {})
  };
  return { ...envelope, ...base, schemaVersion: DATA_SCHEMA_VERSION, generatedAt };
}

export async function writeJsonPretty(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export async function writeCatalogWithSplitNotes(fullJsonPath, payload) {
  const nowIso = new Date().toISOString();
  const wrappedFull = withContractEnvelope(payload, nowIso);
  await writeJsonPretty(fullJsonPath, wrappedFull);
  const dir = path.dirname(fullJsonPath);
  const base = path.basename(fullJsonPath, '.json');
  const items = Array.isArray(wrappedFull?.items) ? wrappedFull.items : [];
  const notes = {};
  const slimItems = items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const { releaseNotes, archived, ...rest } = item;
    const baseItem = archived === true ? { ...rest, archived: true } : rest;
    const rawId = String(baseItem.canonicalId || baseItem.id || '').trim();
    const normalizedId = rawId && !rawId.includes(':') ? `${base}:${rawId}` : rawId;
    if (typeof releaseNotes === 'string' && releaseNotes.trim()) {
      if (normalizedId) notes[normalizedId] = releaseNotes.trim();
      return { ...baseItem, hasReleaseNotes: true };
    }
    return baseItem;
  });
  const indexPath = path.join(dir, `${base}-index.json`);
  const notesPath = path.join(dir, `${base}-notes.json`);
  await fs.writeFile(
    indexPath,
    JSON.stringify(
      withContractEnvelope(
        {
          version: wrappedFull?.version || 3,
          updatedAt: wrappedFull?.updatedAt || nowIso,
          ...(wrappedFull?.minAppVersion ? { minAppVersion: wrappedFull.minAppVersion } : {}),
          items: slimItems
        },
        wrappedFull.generatedAt
      )
    ),
    'utf8'
  );
  await fs.writeFile(
    notesPath,
    JSON.stringify(
      withContractEnvelope(
        {
          version: wrappedFull?.version || 3,
          updatedAt: wrappedFull?.updatedAt || nowIso,
          ...(wrappedFull?.minAppVersion ? { minAppVersion: wrappedFull.minAppVersion } : {}),
          notes
        },
        wrappedFull.generatedAt
      )
    ),
    'utf8'
  );
}

function normalizeOriginUrl(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[?#].*$/, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '');
}

function alnumKey(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
}

function originMatchScore(item) {
  const name = alnumKey(item.name);
  if (!name) return 0;
  const url = String(item.channels?.[0]?.url || '');
  const file = alnumKey(decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, ''));
  const repoName = alnumKey(String(item.repoUrl || '').split('/').pop());
  let score = 0;
  if (file && file.includes(name)) score += 2;
  if (repoName && repoName === name) score += 1;
  return score;
}

/**
 * Collapse same-origin duplicates (same normalized repoUrl + same normalized primary download URL).
 * Keeps the entry whose name best matches the package filename / repo name (ties keep the first).
 */
export function dedupeCatalogByOrigin(items) {
  const list = Array.isArray(items) ? items : [];
  const groups = new Map();
  list.forEach((item, idx) => {
    const repo = normalizeOriginUrl(item?.repoUrl);
    const dl = normalizeOriginUrl(item?.channels?.[0]?.url);
    if (!repo || !dl) return;
    const key = `${repo}|${dl}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(idx);
  });
  const drop = new Set();
  const removed = [];
  for (const idxs of groups.values()) {
    if (idxs.length < 2) continue;
    let best = idxs[0];
    for (const i of idxs.slice(1)) {
      if (originMatchScore(list[i]) > originMatchScore(list[best])) best = i;
    }
    for (const i of idxs) {
      if (i !== best) {
        drop.add(i);
        removed.push({ removed: list[i].canonicalId, kept: list[best].canonicalId });
      }
    }
  }
  return { items: list.filter((_, i) => !drop.has(i)), removed };
}

export function stripEmoji(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\uFE0F\u200D]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonSafe(url, headers = {}, timeoutMs = 8500) {
  try {
    const mergedHeaders = { Accept: 'application/json', 'User-Agent': 'polaris-pipeline/1.2', ...headers };
    if (url.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN) {
      mergedHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    const res = await fetchWithTimeout(url, { headers: mergedHeaders }, timeoutMs);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchTextSafe(url, timeoutMs = 9500) {
  try {
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; PolarisPipeline/1.2)',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
        }
      },
      timeoutMs
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export function extractGitHubOwnerRepo(url) {
  if (typeof url !== 'string') return null;
  const ghMatch = url.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  if (ghMatch) return ghMatch[1].replace(/\.git$/i, '');
  const rawMatch = url.match(/^https:\/\/raw\.githubusercontent\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  if (rawMatch) return rawMatch[1];
  return null;
}

/**
 * Batch-query GitHub repository stars & pushed_at using Search API (8 repos/query)
 * so both local runs (no GITHUB_TOKEN) and CI runs avoid 60/hr core rate limits.
 */
export async function fetchGitHubBatchRepos(ownerRepos, chunkSize = 8) {
  const unique = [...new Set((ownerRepos || []).map((r) => String(r || '').trim()).filter((r) => /^[^/\s]+\/[^/\s]+$/.test(r)))];
  const map = new Map();
  if (unique.length === 0) return map;

  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const q = `${chunk.map((r) => `repo:${r}`).join(' ')} fork:true`;
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=30`;
    const data = await fetchJsonSafe(url, {}, 10000);
    if (data && Array.isArray(data.items)) {
      for (const item of data.items) {
        const full = String(item?.full_name || '').toLowerCase();
        if (!full) continue;
        map.set(full, {
          stars: typeof item.stargazers_count === 'number' ? item.stargazers_count : undefined,
          pushedAt: typeof item.pushed_at === 'string' ? item.pushed_at : undefined,
          htmlUrl: typeof item.html_url === 'string' ? item.html_url : `https://github.com/${item.full_name}`,
          description: stripEmoji(String(item.description || '')),
          archived: item.archived === true
        });
      }
    }
    if (i + chunkSize < unique.length) {
      await sleep(process.env.GITHUB_TOKEN ? 350 : 1250);
    }
  }

  // Direct /repos fallback for repos missed by Search API (e.g. forks, archived, or rate-limited chunks)
  const missing = unique.filter((r) => !map.has(r.toLowerCase()));
  if (missing.length > 0 && process.env.GITHUB_TOKEN) {
    for (const r of missing) {
      const repoData = await fetchJsonSafe(`https://api.github.com/repos/${r}`, {}, 8000);
      if (repoData && typeof repoData === 'object' && typeof repoData.stargazers_count === 'number') {
        const info = {
          stars: repoData.stargazers_count,
          pushedAt: typeof repoData.pushed_at === 'string' ? repoData.pushed_at : undefined,
          htmlUrl: typeof repoData.html_url === 'string' ? repoData.html_url : `https://github.com/${r}`,
          description: stripEmoji(String(repoData.description || '')),
          archived: repoData.archived === true
        };
        map.set(r.toLowerCase(), info);
        if (typeof repoData.full_name === 'string' && repoData.full_name) {
          map.set(repoData.full_name.toLowerCase(), info);
        }
      }
      await sleep(80);
    }
  }
  return map;
}

export function extractPreferredChineseSection(raw) {
  let text = String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<a\s+[^>]*><\/a>/gi, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!text) return '';

  // Remove top bilingual switcher lines such as:
  //   "English | [简体中文](...)" / "[English](...) | 简体中文" / "**目录 / Contents**：..."
  text = text
    .replace(
      /^(?:(?:\[?English\]?(?:\([^)]*\))?)\s*[|｜·/]\s*(?:\[?(?:简体中文|中文|繁體中文)\]?(?:\([^)]*\))?)|(?:\[?(?:简体中文|中文|繁體中文)\]?(?:\([^)]*\))?)\s*[|｜·/]\s*(?:\[?English\]?(?:\([^)]*\))?))\s*\n+/i,
      ''
    )
    .replace(/^\*{0,2}目录\s*\/\s*Contents\*{0,2}\s*[:：][^\n]*\n+/im, '')
    .trim();

  const countZh = (s) => (String(s || '').match(/[\u4e00-\u9fff]/g) || []).length;
  const totalZh = countZh(text);
  if (totalZh < 15) return text;

  const lines = text.split('\n');

  // Case 1: Explicit Chinese heading exists (handles English-first & Chinese-second like MeloX/Silverphase/AirBeep)
  const zhHeadingRe =
    /^#{1,4}\s*(?:简体中文|中文(?:\s*(?:版|版本|说明|更新|日志|[/／·|-].*))?|更新日志|更新内容|更新说明|发行说明|主要更新|核心修复与优化)\s*$/i;
  const enHeadingRe =
    /^#{1,3}\s*(?:english(?:\s*(?:version|notes|changelog|[/／·|-].*))?|changelog\s*\(en\)|release\s+notes\s*\(en\)|what'?s\s+changed\s*\(en\))\s*$/i;

  let firstZhIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (zhHeadingRe.test(trimmed)) {
      firstZhIdx = i;
      break;
    }
  }

  if (firstZhIdx !== -1) {
    // Only trim earlier lines if they look like a separate English section before the Chinese heading
    const beforeText = lines.slice(0, firstZhIdx).join('\n');
    const beforeLatin = (beforeText.match(/[A-Za-z]/g) || []).length;
    const beforeZh = countZh(beforeText);
    const shouldDropBefore =
      firstZhIdx > 0 &&
      beforeLatin >= 40 &&
      (beforeZh <= Math.max(8, beforeLatin * 0.08) || /#{1,3}\s*English\b/i.test(beforeText));

    let endIdx = lines.length;
    for (let j = firstZhIdx + 1; j < lines.length; j++) {
      const trimmed = lines[j].trim();
      if (enHeadingRe.test(trimmed)) {
        endIdx = j;
        break;
      }
    }

    if (shouldDropBefore) {
      const headingLine = lines[firstZhIdx].trim();
      const isGenericLangHeader = /^#{1,4}\s*(?:简体中文|中文)\s*$/i.test(headingLine);
      const startLine = isGenericLangHeader ? firstZhIdx + 1 : firstZhIdx;
      const zhBlock = lines.slice(startLine, endIdx).join('\n').replace(/\n*[-*_]{3,}\s*$/, '').trim();
      if (countZh(zhBlock) >= 15) return zhBlock;
    } else if (endIdx < lines.length) {
      const zhBlock = lines.slice(0, endIdx).join('\n').replace(/\n*[-*_]{3,}\s*$/, '').trim();
      if (countZh(zhBlock) >= 15) return zhBlock;
    }
  }

  // Case 2: Chinese text comes first, followed by an English heading or horizontal divider + pure English block
  let zhSeenBeforeHeading = 0;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const isEnDivider =
      enHeadingRe.test(trimmed) ||
      /^(?:#{1,4}\s*)?(?:english(?:\s+(?:version|notes|changelog))?|changelog\s*\(en\)|what'?s\s+changed(?:\s*\(en\))?)[:\s]*$/i.test(
        trimmed
      ) ||
      /^[-*_]{3,}\s*$/.test(trimmed);

    if (isEnDivider && zhSeenBeforeHeading >= 15) {
      const rest = lines.slice(i + 1).join('\n');
      const restZh = countZh(rest);
      const restLatin = (rest.match(/[A-Za-z]/g) || []).length;
      if (restLatin >= 40 && restZh <= Math.max(5, restLatin * 0.06)) {
        return lines.slice(0, i).join('\n').trim();
      }
    }
    zhSeenBeforeHeading += countZh(trimmed);
  }

  return text;
}

export function cleanReleaseBody(raw, maxLen = 1200) {
  if (typeof raw !== 'string') return undefined;
  const preferred = extractPreferredChineseSection(raw);
  const cleaned = stripEmoji(
    preferred
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/\r\n/g, '\n')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen).trim()}...` : cleaned;
}

function extractVersionSectionFromChangelog(md, latestVersion) {
  const text = String(md || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  const lines = text.split('\n');
  const normVer = String(latestVersion || '').trim().replace(/^v/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let startIdx = -1;

  if (normVer) {
    const exactRe = new RegExp(`^##\\s+\\[?v?${normVer}(?:\\]|\\b|\\s|-|$)`, 'i');
    startIdx = lines.findIndex((l) => exactRe.test(l.trim()));
  }
  if (startIdx === -1) {
    startIdx = lines.findIndex((l) => /^##\s+\[?v?\d+\.\d+/i.test(l.trim()));
  }
  if (startIdx === -1) {
    return text;
  }

  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i].trim())) {
      endIdx = i;
      break;
    }
  }
  // Skip the version heading itself if it just repeats the version number
  return lines.slice(startIdx + 1, endIdx).join('\n').trim();
}

export async function resolveOfficialChineseReleaseNotes(rawBody, latestVersion, maxLen = 1200) {
  if (typeof rawBody !== 'string' || !rawBody.trim()) return undefined;
  const head = rawBody.slice(0, 600);
  const zhLinkMatch = head.match(
    /\[(?:简体中文|中文(?:更新日志|说明)?)\]\((https:\/\/github\.com\/([^/\s)]+)\/([^/\s)]+)\/blob\/([^/\s)]+)\/([^)\s#]+\.md))(?:#[^)\s]*)?\)/i
  );
  if (zhLinkMatch) {
    const [, , owner, repo, ref, filePath] = zhLinkMatch;
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`;
    const md = await fetchTextSafe(rawUrl, 8500);
    if (md) {
      const section = extractVersionSectionFromChangelog(md, latestVersion);
      const zhCount = (section.match(/[\u4e00-\u9fff]/g) || []).length;
      if (zhCount >= 15) {
        return cleanReleaseBody(section, maxLen);
      }
    }
  }
  return cleanReleaseBody(rawBody, maxLen);
}

export function extractReleaseTagFromUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  const m = rawUrl
    .trim()
    .match(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/(?:download|tag)\/([^/?#]+)/i);
  if (!m?.[1]) return '';
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return m[1].trim();
  }
}

export async function fetchGitHubMetrics(ownerRepo, wantedExt = '', currentPackageTag = '') {
  if (!ownerRepo) return null;
  const repo = await fetchJsonSafe(`https://api.github.com/repos/${ownerRepo}`);
  if (!repo || typeof repo !== 'object') return null;

  const stars = typeof repo.stargazers_count === 'number' ? repo.stargazers_count : undefined;
  let updatedAt = typeof repo.pushed_at === 'string' ? repo.pushed_at : undefined;
  let publishedAt;
  let releaseNotes;
  let latestVersion;
  let releaseUrl;
  let assetUrl;
  let assetSize;

  const cleanTag = String(currentPackageTag || '').trim();
  const releaseEndpoint = cleanTag
    ? `https://api.github.com/repos/${ownerRepo}/releases/tags/${encodeURIComponent(cleanTag)}`
    : `https://api.github.com/repos/${ownerRepo}/releases/latest`;
  const release = await fetchJsonSafe(releaseEndpoint);
  if (release && typeof release === 'object') {
    if (typeof release.tag_name === 'string' && release.tag_name) {
      latestVersion = release.tag_name.replace(/^v/i, '');
    }
    if (typeof release.published_at === 'string' && release.published_at) {
      publishedAt = release.published_at;
      updatedAt = release.published_at;
    }
    releaseNotes = await resolveOfficialChineseReleaseNotes(release.body, latestVersion);
    if (typeof release.html_url === 'string' && release.html_url.startsWith('https://')) {
      releaseUrl = release.html_url;
    }
    if (wantedExt && Array.isArray(release.assets)) {
      const extLower = `.${wantedExt.toLowerCase()}`;
      const matched =
        release.assets.find((a) => {
          const n = String(a?.name || '').toLowerCase();
          return n.endsWith(extLower) && !/debug|arm64-v8a-debug|armeabi/i.test(n);
        }) ||
        release.assets.find((a) => String(a?.name || '').toLowerCase().endsWith(extLower));
      if (matched && typeof matched.browser_download_url === 'string' && matched.browser_download_url.startsWith('https://')) {
        assetUrl = matched.browser_download_url;
        assetSize = typeof matched.size === 'number' ? matched.size : undefined;
      }
    }
  }

  return {
    htmlUrl: `https://github.com/${ownerRepo}`,
    stars,
    ...(repo.archived === true ? { archived: true } : {}),
    updatedAt,
    publishedAt,
    releaseNotes,
    latestVersion,
    releaseUrl,
    assetUrl,
    assetSize
  };
}

const SUPPORTED_PLATFORM_ORDER = ['ios', 'android', 'macos', 'windows', 'linux'];

/**
 * Extract deduplicated supported platforms in fixed order from a GitHub Release's asset list.
 * Zero extra API calls: derives solely from existing release asset filenames/URLs.
 */
export function extractSupportedPlatformsFromAssets(assets) {
  if (!Array.isArray(assets) || assets.length === 0) return [];
  const found = new Set();
  for (const asset of assets) {
    const rawName = String(asset?.name || asset?.browser_download_url || '').trim().toLowerCase();
    const cleanName = rawName.split(/[?#]/)[0];
    if (!cleanName) continue;
    if (cleanName.endsWith('.ipa') || cleanName.endsWith('.tipa')) found.add('ios');
    else if (cleanName.endsWith('.apk')) found.add('android');
    else if (cleanName.endsWith('.dmg') || cleanName.endsWith('.pkg')) found.add('macos');
    else if (cleanName.endsWith('.exe') || cleanName.endsWith('.msi')) found.add('windows');
    else if (
      cleanName.endsWith('.appimage') ||
      cleanName.endsWith('.deb') ||
      cleanName.endsWith('.rpm')
    ) {
      found.add('linux');
    }
  }
  return SUPPORTED_PLATFORM_ORDER.filter((p) => found.has(p));
}

function matchesWantedPlatformExt(assetName, wantedExt = '') {
  const n = String(assetName || '').toLowerCase();
  const ext = String(wantedExt || '').toLowerCase().replace(/^\./, '');
  if (!ext) return true;
  if (ext === 'ipa') return n.endsWith('.ipa') || n.endsWith('.tipa');
  return n.endsWith(`.${ext}`);
}

export function pickBestReleaseAsset(assets, wantedExt = '') {
  if (!wantedExt || !Array.isArray(assets)) return null;
  const ext = wantedExt.toLowerCase().replace(/^\./, '');
  const candidates = assets.filter((a) => {
    const n = String(a?.name || '').toLowerCase();
    const u = typeof a?.browser_download_url === 'string' ? a.browser_download_url : '';
    return matchesWantedPlatformExt(n, ext) && u.startsWith('https://');
  });
  if (candidates.length === 0) return null;

  if (ext !== 'apk') {
    const nonDebug = candidates.filter((a) => !/debug/i.test(String(a?.name || '')));
    const pool = nonDebug.length > 0 ? nonDebug : candidates;
    if (ext === 'ipa') {
      return pool.find((a) => String(a?.name || '').toLowerCase().endsWith('.ipa')) || pool[0];
    }
    return pool[0];
  }

  const scoreApk = (asset) => {
    const n = String(asset?.name || '').toLowerCase();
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

  return [...candidates].sort((a, b) => scoreApk(b) - scoreApk(a))[0];
}

const DOWNLOADS_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Compute package downloads for a platform:
 * - Sum asset.download_count for matching platform assets (.ipa/.tipa for ios, .apk for android)
 *   across all non-draft releases published within the last 90 days.
 * - If no matching release was published within 90 days, fall back to the latest 1 release
 *   containing matching platform assets.
 */
export function computeReleasesDownloads(releases, wantedExt = '', nowMs = Date.now()) {
  if (!Array.isArray(releases) || releases.length === 0) return 0;
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const cutoffMs = safeNow - DOWNLOADS_WINDOW_MS;

  const sumReleaseAssets = (rel) => {
    if (!rel || rel.draft || !Array.isArray(rel.assets)) return { matched: false, count: 0 };
    let matched = false;
    let count = 0;
    for (const asset of rel.assets) {
      const name = String(asset?.name || '').toLowerCase();
      if (!matchesWantedPlatformExt(name, wantedExt)) continue;
      matched = true;
      if (
        typeof asset?.download_count === 'number' &&
        Number.isFinite(asset.download_count) &&
        asset.download_count > 0
      ) {
        count += asset.download_count;
      }
    }
    return { matched, count };
  };

  let recentTotal = 0;
  let hasRecentMatch = false;
  let latestFallbackCount;

  for (const rel of releases) {
    if (!rel || rel.draft) continue;
    const { matched, count } = sumReleaseAssets(rel);
    if (!matched) continue;
    if (latestFallbackCount === undefined) {
      latestFallbackCount = count;
    }
    const pubRaw = rel.published_at || rel.created_at;
    const pubMs = typeof pubRaw === 'string' ? Date.parse(pubRaw) : NaN;
    if (Number.isFinite(pubMs) && pubMs >= cutoffMs) {
      hasRecentMatch = true;
      recentTotal += count;
    }
  }

  return hasRecentMatch ? recentTotal : (latestFallbackCount ?? 0);
}

export function computeReleasesHeatScore(releases, wantedExt = '') {
  return computeReleasesDownloads(releases, wantedExt);
}

const AUTO_PRERELEASE_RE =
  /(?:^|[-_.+/\s])(nightly|dev|canary|snapshot|continuous|daily|master-build|ci-build|alpha|beta|rc\d*)(?:$|[-_.+/\s\d])/i;

export function isStableRelease(rel) {
  if (!rel || typeof rel !== 'object' || rel.draft || rel.prerelease) return false;
  const tag = String(rel.tag_name || '').trim();
  const name = String(rel.name || '').trim();
  if (tag && AUTO_PRERELEASE_RE.test(tag)) return false;
  if (name && AUTO_PRERELEASE_RE.test(name)) return false;
  return true;
}

export async function fetchGitHubLatestReleaseOnly(
  ownerRepo,
  wantedExt = '',
  currentPackageTag = ''
) {
  if (!ownerRepo) return null;
  const cleanPkgTag = String(currentPackageTag || '').trim();
  const listRaw = await fetchJsonSafe(`https://api.github.com/repos/${ownerRepo}/releases?per_page=20`);
  const valid = Array.isArray(listRaw)
    ? listRaw.filter((r) => r && typeof r === 'object' && !r.draft)
    : [];
  const downloads =
    valid.length > 0 ? computeReleasesDownloads(valid, wantedExt) : undefined;

  let release = null;
  let tagMatchedCurrent = false;

  if (wantedExt) {
    const hasWantedAsset = (r) => Boolean(pickBestReleaseAsset(r?.assets, wantedExt));
    release =
      valid.find((r) => isStableRelease(r) && hasWantedAsset(r)) ||
      valid.find((r) => hasWantedAsset(r)) ||
      null;

    // When no recent release carries `wantedExt`, align strictly to the card's actual package tag
    // instead of falling back to `/releases/latest` (which may belong to Android/Desktop).
    if (!release && cleanPkgTag) {
      release =
        valid.find(
          (r) => String(r?.tag_name || '').trim().toLowerCase() === cleanPkgTag.toLowerCase()
        ) ||
        (await fetchJsonSafe(
          `https://api.github.com/repos/${ownerRepo}/releases/tags/${encodeURIComponent(cleanPkgTag)}`
        ));
      tagMatchedCurrent = Boolean(
        release &&
          typeof release.tag_name === 'string' &&
          release.tag_name.trim().toLowerCase() === cleanPkgTag.toLowerCase()
      );
    } else if (!release && !cleanPkgTag) {
      release = valid.find(isStableRelease) || null;
      if (!release) {
        const latestCandidate = await fetchJsonSafe(
          `https://api.github.com/repos/${ownerRepo}/releases/latest`
        );
        release = isStableRelease(latestCandidate) ? latestCandidate : valid[0] || null;
      }
    }
  } else if (cleanPkgTag) {
    release =
      valid.find(
        (r) => String(r?.tag_name || '').trim().toLowerCase() === cleanPkgTag.toLowerCase()
      ) ||
      (await fetchJsonSafe(
        `https://api.github.com/repos/${ownerRepo}/releases/tags/${encodeURIComponent(cleanPkgTag)}`
      ));
    tagMatchedCurrent = Boolean(
      release &&
        typeof release.tag_name === 'string' &&
        release.tag_name.trim().toLowerCase() === cleanPkgTag.toLowerCase()
    );
  } else if (valid.length > 0) {
    release = valid.find(isStableRelease) || null;
    if (!release) {
      const latestCandidate = await fetchJsonSafe(
        `https://api.github.com/repos/${ownerRepo}/releases/latest`
      );
      release = isStableRelease(latestCandidate) ? latestCandidate : valid[0] || null;
    }
  } else {
    release = await fetchJsonSafe(`https://api.github.com/repos/${ownerRepo}/releases/latest`);
  }

  if (!release || typeof release !== 'object') {
    return typeof downloads === 'number' && downloads >= 0 ? { downloads } : null;
  }
  const rawTag =
    typeof release.tag_name === 'string' && release.tag_name ? release.tag_name.trim() : undefined;
  if (rawTag && cleanPkgTag && rawTag.toLowerCase() === cleanPkgTag.toLowerCase()) {
    tagMatchedCurrent = true;
  }
  const latestVersion = rawTag ? rawTag.replace(/^v/i, '') : undefined;
  const publishedAt =
    typeof release.published_at === 'string' && release.published_at
      ? release.published_at
      : undefined;
  const updatedAt = publishedAt;
  const releaseNotes = await resolveOfficialChineseReleaseNotes(release.body, latestVersion);
  const releaseUrl =
    typeof release.html_url === 'string' && release.html_url.startsWith('https://')
      ? release.html_url
      : undefined;
  let assetUrl;
  let assetSize;
  const matched = pickBestReleaseAsset(release.assets, wantedExt);
  if (matched) {
    assetUrl = matched.browser_download_url;
    assetSize = typeof matched.size === 'number' ? matched.size : undefined;
  }
  const supportedPlatforms = extractSupportedPlatformsFromAssets(release.assets);
  return {
    latestVersion,
    rawTag,
    tagMatchedCurrent,
    updatedAt,
    publishedAt,
    releaseNotes,
    releaseUrl,
    assetUrl,
    assetSize,
    ...(supportedPlatforms.length > 0 ? { supportedPlatforms } : {}),
    ...(typeof downloads === 'number' ? { downloads } : {})
  };
}

export async function translateEnToZhSafe(text) {
  const clean = stripEmoji(String(text || '')).trim();
  if (!clean) return '';
  const zhChars = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
  if (zhChars >= 4) return clean;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(clean.slice(0, 320))}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 4500);
    if (!res.ok) return '';
    const json = await res.json();
    if (!Array.isArray(json) || !Array.isArray(json[0])) return '';
    const translated = json[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
    return stripEmoji(translated);
  } catch {
    return '';
  }
}

const EXPLICIT_CATEGORY_MAP = {
  media: 'media',
  video: 'media',
  entertainment: 'media',
  music: 'media',
  books: 'media',
  reading: 'media',
  photo: 'media',
  tool: 'tool',
  tools: 'tool',
  utilities: 'tool',
  utility: 'tool',
  productivity: 'tool',
  developer: 'tool',
  proxy: 'proxy',
  network: 'proxy',
  networking: 'proxy',
  vpn: 'proxy',
  game: 'game',
  games: 'game',
  gaming: 'game'
};

const MEDIA_RE =
  /短剧|影视|电影|视频|动漫|追剧|弹幕|漫画|小说|听书|音乐|喜马拉雅|播放器|直播|书库|相册|抖音|b站|bilibili|youtube|emby|plex|jellyfin|iptv|player|video|comic|manga|novel|music|audio|fm|tv|podcast|media/i;
const PROXY_RE =
  /代理|节点|分流|翻墙|科学|梯子|clash|mihomo|sing-box|v2ray|surge|loon|quantumult|shadowrocket|stash|nekobox|wireguard|vpn|proxy|tunnel|tailscale|dns/i;
const GAME_RE =
  /游戏|手柄|串流|模拟器|任天堂|moonlight|retro|game|play|emulator|steam|switch|psp|gba|dolphin|arcade/i;
const TOOL_RE =
  /工具|签名|侧载|软件源|管理|下载|文件|终端|浏览器|清理|效率|笔记|密码|备份|录音|插件|开源|助手|客户端|store|sign|ipa|apk|repo|file|ssh|term|util|tool|manager|reader|recorder|auth|sync|map|weather/i;

export function classifyAppCategoryNode(name, summary, rawCategory) {
  if (typeof rawCategory === 'string') {
    const mapped = EXPLICIT_CATEGORY_MAP[rawCategory.trim().toLowerCase()];
    if (mapped) return mapped;
  }
  const text = `${name || ''} ${summary || ''}`;
  if (PROXY_RE.test(text)) return 'proxy';
  if (MEDIA_RE.test(text)) return 'media';
  if (GAME_RE.test(text)) return 'game';
  if (TOOL_RE.test(text)) return 'tool';
  return 'other';
}
