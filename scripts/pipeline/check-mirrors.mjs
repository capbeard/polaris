import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, PIPELINE_DIR, readJsonSafe, writeJsonPretty } from './lib.mjs';

export const MIRRORS_CONFIG_PATH = path.join(PIPELINE_DIR, 'mirrors.config.json');
export const MIRROR_HEALTH_PATH = path.join(PIPELINE_DIR, 'mirror-health.json');
export const SITE_CONFIG_PATH = path.join(DATA_DIR, 'config', 'site.json');
export const IOS_CATALOG_PATH = path.join(DATA_DIR, 'apps', 'ios.json');

export const DEFAULT_FAILURE_THRESHOLD = 2;
export const DEFAULT_MAX_REDIRECTS = 3;
export const DEFAULT_RETRY_DELAY_MS = 1500;
export const DEFAULT_TIMEOUT_MS = 8000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const REQUEST_HEADERS = {
  'User-Agent': 'PolarisMirrorChecker/1.0 (+https://github.com/capbeard/polaris)',
  Accept: '*/*'
};
const GITHUB_API_HEADERS = {
  'User-Agent': 'PolarisMirrorChecker/1.0 (+https://github.com/capbeard/polaris)',
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28'
};

export function isRawGitHubHost(hostname) {
  if (typeof hostname !== 'string' || !hostname.trim()) return false;
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  return (
    host === 'github.com' ||
    host === 'githubusercontent.com' ||
    host.endsWith('.githubusercontent.com')
  );
}

export function hasZipMagicBytes(bytes) {
  if (!bytes || bytes.length < 4) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function buildMirrorProbeUrl(prefix, targetUrl) {
  const normalizedPrefix = String(prefix || '').trim().replace(/\/+$/, '') + '/';
  return `${normalizedPrefix}${targetUrl}`;
}

async function readFirstBytes(body, count = 4) {
  if (!body || typeof body.getReader !== 'function') {
    return new Uint8Array(0);
  }
  const reader = body.getReader();
  const collected = [];
  let total = 0;
  try {
    while (total < count) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.length > 0) {
        const needed = Math.min(value.length, count - total);
        collected.push(value.subarray(0, needed));
        total += needed;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    try {
      reader.releaseLock();
    } catch {
      // ignore release errors after cancel
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of collected) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function toHexPreview(bytes) {
  if (!bytes || bytes.length === 0) return 'empty';
  return Array.from(bytes.slice(0, 4))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function probeMirrorOnce(mirror, targetUrl, options = {}) {
  const {
    fetchImpl = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRedirects = DEFAULT_MAX_REDIRECTS
  } = options;

  let currentUrl = buildMirrorProbeUrl(mirror.prefix, targetUrl);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          ...REQUEST_HEADERS,
          Range: 'bytes=0-3'
        },
        signal: controller.signal
      });
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        return { ok: false, status: 0, reason: 'timeout' };
      }
      const msg = String(err?.cause?.code || err?.code || err?.message || 'network-error').slice(0, 80);
      return { ok: false, status: 0, reason: `network:${msg}` };
    }

    try {
      if (REDIRECT_STATUSES.has(res.status)) {
        if (res.body && typeof res.body.cancel === 'function') {
          await res.body.cancel().catch(() => {});
        }
        const location = res.headers?.get?.('location');
        if (!location) {
          return { ok: false, status: res.status, reason: 'redirect-missing-location' };
        }
        let nextUrl;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          return { ok: false, status: res.status, reason: 'invalid-redirect-url' };
        }
        if (isRawGitHubHost(nextUrl.hostname)) {
          return {
            ok: false,
            status: res.status,
            reason: `raw-github-redirect:${nextUrl.hostname.toLowerCase()}`
          };
        }
        if (hop === maxRedirects) {
          return { ok: false, status: res.status, reason: 'too-many-redirects' };
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      if (res.status !== 200 && res.status !== 206) {
        if (res.body && typeof res.body.cancel === 'function') {
          await res.body.cancel().catch(() => {});
        }
        return { ok: false, status: res.status, reason: `http-${res.status}` };
      }

      const bytes = await readFirstBytes(res.body, 4);
      if (!hasZipMagicBytes(bytes)) {
        return {
          ok: false,
          status: res.status,
          reason: `invalid-magic:${toHexPreview(bytes)}`
        };
      }

      return { ok: true, status: res.status, reason: null };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, status: 0, reason: 'timeout' };
      }
      const msg = String(err?.cause?.code || err?.code || err?.message || 'read-error').slice(0, 80);
      return { ok: false, status: 0, reason: `read:${msg}` };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, status: 0, reason: 'too-many-redirects' };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function probeMirrorWithRetry(mirror, targetUrl, options = {}) {
  const {
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    sleepImpl = defaultSleep,
    ...probeOpts
  } = options;

  const first = await probeMirrorOnce(mirror, targetUrl, probeOpts);
  if (first.ok) {
    return { ...first, attempts: 1 };
  }

  if (retryDelayMs > 0) {
    await sleepImpl(retryDelayMs);
  }
  const second = await probeMirrorOnce(mirror, targetUrl, probeOpts);
  return { ...second, attempts: 2 };
}

function projectMirrorEntry(entry) {
  return {
    id: String(entry.id),
    name: String(entry.name),
    prefix: String(entry.prefix)
  };
}

function mirrorsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i]?.id !== b[i]?.id ||
      a[i]?.name !== b[i]?.name ||
      a[i]?.prefix !== b[i]?.prefix ||
      Object.keys(a[i] || {}).length !== Object.keys(b[i] || {}).length
    ) {
      return false;
    }
  }
  return true;
}

function healthNodesEqual(prevNodes, nextNodes) {
  const prevKeys = Object.keys(prevNodes || {});
  const nextKeys = Object.keys(nextNodes || {});
  if (prevKeys.length !== nextKeys.length) return false;
  for (const key of nextKeys) {
    const prev = prevNodes?.[key];
    const next = nextNodes[key];
    if (!prev) return false;
    if (
      prev.consecutiveFailures !== next.consecutiveFailures ||
      (prev.lastError ?? null) !== (next.lastError ?? null)
    ) {
      return false;
    }
  }
  return true;
}

export function evaluateMirrorPool({
  candidates,
  previousHealth,
  probeResults,
  currentSiteMirrors,
  failureThreshold = DEFAULT_FAILURE_THRESHOLD
}) {
  const resultMap =
    probeResults instanceof Map
      ? probeResults
      : new Map((probeResults || []).map((r) => [r.id, r]));

  const prevNodes =
    previousHealth && typeof previousHealth.nodes === 'object' && previousHealth.nodes
      ? previousHealth.nodes
      : {};

  const nextNodes = {};
  const healthyMirrors = [];
  const summaryRows = [];

  for (const rawCandidate of candidates) {
    const candidate = projectMirrorEntry(rawCandidate);
    const prev = prevNodes[candidate.id];
    const prevFailures =
      Number.isInteger(prev?.consecutiveFailures) && prev.consecutiveFailures >= 0
        ? prev.consecutiveFailures
        : 0;

    const probe = resultMap.get(candidate.id) || { ok: false, reason: 'missing-probe-result' };
    const consecutiveFailures = probe.ok ? 0 : prevFailures + 1;
    const lastError = probe.ok ? null : String(probe.reason || 'unknown-error');

    nextNodes[candidate.id] = {
      consecutiveFailures,
      lastError
    };

    const removed = consecutiveFailures >= failureThreshold;
    if (!removed) {
      healthyMirrors.push(candidate);
    }

    summaryRows.push({
      id: candidate.id,
      status: probe.ok ? 'healthy' : removed ? 'removed' : 'degraded',
      consecutiveFailures,
      reason: lastError || '-'
    });
  }

  const healthChanged = !healthNodesEqual(prevNodes, nextNodes);
  const nextHealth = healthChanged ? { nodes: nextNodes } : previousHealth;

  const circuitBreakerTripped = healthyMirrors.length === 0;
  const fallbackSiteMirrors = Array.isArray(currentSiteMirrors)
    ? currentSiteMirrors.map(projectMirrorEntry)
    : [];
  const nextMirrors = circuitBreakerTripped ? fallbackSiteMirrors : healthyMirrors;
  const mirrorsChanged = !circuitBreakerTripped && !mirrorsEqual(currentSiteMirrors, nextMirrors);

  return {
    nextHealth,
    healthChanged,
    nextMirrors,
    mirrorsChanged,
    circuitBreakerTripped,
    summaryRows
  };
}

function isGitHubReleaseIpaUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('https://github.com/')) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname.toLowerCase() === 'github.com' &&
      /^\/[^/]+\/[^/]+\/releases\/download\/.+\.ipa$/i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export async function resolveProbeTargetUrl(options = {}) {
  const {
    fetchImpl = fetch,
    githubToken = process.env.GITHUB_TOKEN || '',
    iosCatalogPath = IOS_CATALOG_PATH,
    timeoutMs = DEFAULT_TIMEOUT_MS
  } = options;

  const headers = { ...GITHUB_API_HEADERS };
  if (githubToken) {
    headers.Authorization = `Bearer ${githubToken}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl('https://api.github.com/repos/capbeard/polaris/releases/latest', {
      headers,
      signal: controller.signal
    });
    if (res.ok) {
      const release = await res.json();
      const assets = Array.isArray(release?.assets) ? release.assets : [];
      const ipaAsset = assets.find(
        (asset) =>
          typeof asset?.browser_download_url === 'string' &&
          /\.ipa$/i.test(asset.name || asset.browser_download_url)
      );
      if (ipaAsset?.browser_download_url) {
        return { url: ipaAsset.browser_download_url, source: 'capbeard/polaris@latest' };
      }
    }
  } catch {
    // Fall back to local ios.json catalog
  } finally {
    clearTimeout(timer);
  }

  const catalog = await readJsonSafe(iosCatalogPath);
  const items = Array.isArray(catalog?.items) ? catalog.items : [];
  for (const item of items) {
    const channels = Array.isArray(item?.channels) ? item.channels : [];
    for (const channel of channels) {
      if (isGitHubReleaseIpaUrl(channel?.url)) {
        return { url: channel.url, source: `ios.json:${item.canonicalId || item.name || 'fallback'}` };
      }
    }
  }

  throw new Error('Unable to resolve a valid GitHub Release .ipa probe target URL.');
}

export function formatStepSummary({ targetUrl, targetSource, rows, circuitBreakerTripped, dryRun }) {
  const lines = [
    `### Public Mirror Health Check${dryRun ? ' (Dry Run)' : ''}`,
    '',
    `- Probe target (${targetSource}): \`${targetUrl}\``
  ];
  if (circuitBreakerTripped) {
    lines.push(
      '- **CIRCUIT BREAKER TRIPPED**: 0 healthy mirrors remained after evaluation; kept existing `public/data/config/site.json` mirrors unchanged.'
    );
  }
  lines.push(
    '',
    '| Mirror ID | Status | Consecutive Failures | Reason |',
    '| --- | --- | ---: | --- |'
  );
  for (const row of rows) {
    const safeReason = String(row.reason || '-').replace(/\|/g, '\\|');
    lines.push(`| ${row.id} | ${row.status} | ${row.consecutiveFailures} | ${safeReason} |`);
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const configDoc = await readJsonSafe(MIRRORS_CONFIG_PATH);
  const candidates = Array.isArray(configDoc)
    ? configDoc
    : Array.isArray(configDoc?.mirrors)
      ? configDoc.mirrors
      : [];

  if (candidates.length === 0) {
    throw new Error(`No candidate mirrors found in ${MIRRORS_CONFIG_PATH}`);
  }

  const siteConfig = await readJsonSafe(SITE_CONFIG_PATH);
  if (!siteConfig || typeof siteConfig !== 'object') {
    throw new Error(`Failed to read ${SITE_CONFIG_PATH}`);
  }
  const previousHealth = (await readJsonSafe(MIRROR_HEALTH_PATH)) || { nodes: {} };

  const target = await resolveProbeTargetUrl();
  console.log(`[check-mirrors] target (${target.source}): ${target.url}`);

  const probeResults = new Map();
  for (const candidate of candidates) {
    const result = await probeMirrorWithRetry(candidate, target.url);
    probeResults.set(candidate.id, result);
    const statusText = result.ok
      ? `PASS (HTTP ${result.status}, attempts=${result.attempts})`
      : `FAIL (${result.reason}, attempts=${result.attempts})`;
    console.log(`[check-mirrors] ${candidate.id} (${candidate.prefix}) -> ${statusText}`);
  }

  const evaluation = evaluateMirrorPool({
    candidates,
    previousHealth,
    probeResults,
    currentSiteMirrors: siteConfig.mirrors
  });

  if (evaluation.circuitBreakerTripped) {
    console.warn(
      '::warning::All candidate mirrors failed health check (>=2 consecutive failures). Circuit breaker kept existing site.json mirrors unchanged.'
    );
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = formatStepSummary({
      targetUrl: target.url,
      targetSource: target.source,
      rows: evaluation.summaryRows,
      circuitBreakerTripped: evaluation.circuitBreakerTripped,
      dryRun
    });
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary, 'utf8');
  }

  if (dryRun) {
    console.log(
      `[check-mirrors] dry-run complete: healthChanged=${evaluation.healthChanged}, mirrorsChanged=${evaluation.mirrorsChanged}, circuitBreaker=${evaluation.circuitBreakerTripped}, activeMirrors=[${evaluation.nextMirrors.map((m) => m.id).join(', ')}]`
    );
    return;
  }

  if (evaluation.healthChanged) {
    await writeJsonPretty(MIRROR_HEALTH_PATH, evaluation.nextHealth);
    console.log(`[check-mirrors] updated ${path.relative(process.cwd(), MIRROR_HEALTH_PATH)}`);
  } else {
    console.log('[check-mirrors] mirror-health.json unchanged.');
  }

  if (evaluation.mirrorsChanged) {
    const nextSiteConfig = {
      ...siteConfig,
      mirrors: evaluation.nextMirrors
    };
    await writeJsonPretty(SITE_CONFIG_PATH, nextSiteConfig);
    console.log(
      `[check-mirrors] updated ${path.relative(process.cwd(), SITE_CONFIG_PATH)} (${evaluation.nextMirrors.length} active mirrors)`
    );
  } else {
    console.log('[check-mirrors] site.json mirrors unchanged.');
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err) => {
    console.error('[check-mirrors] fatal:', err);
    process.exit(1);
  });
}
