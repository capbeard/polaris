import path from 'node:path';
import {
  evaluateCatalogRadar,
  updateStarsHistorySnapshot
} from '../../src/lib/radar.ts';
import {
  DATA_DIR,
  PIPELINE_DIR,
  classifyAppCategoryNode,
  dedupeCatalogByOrigin,
  extractReleaseTagFromUrl,
  fetchGitHubBatchRepos,
  fetchGitHubLatestReleaseOnly,
  readJsonSafe,
  sleep,
  stripEmoji,
  writeCatalogWithSplitNotes,
  writeJsonPretty
} from './lib.mjs';

async function main() {
  const cfg = await readJsonSafe(path.join(PIPELINE_DIR, 'sources.config.json'));
  if (!cfg || !Array.isArray(cfg.android)) {
    throw new Error('Invalid sources.config.json android section');
  }
  const summariesZh =
    (await readJsonSafe(path.join(PIPELINE_DIR, 'android-summaries-zh.json'), {})) || {};
  const summariesEn =
    (await readJsonSafe(path.join(PIPELINE_DIR, 'android-summaries-en.json'), {})) || {};
  const isEnglishSummaryCandidate = (raw) => {
    const clean = stripEmoji(String(raw || '')).trim();
    if (!clean) return false;
    const cjkCount = (clean.match(/[\u3400-\u9fff]/g) || []).length;
    const latinCount = (clean.match(/[A-Za-z]/g) || []).length;
    return cjkCount === 0 && latinCount >= 6;
  };
  const pickSummaryZh = (spec, fallbackRaw) => {
    const cid = typeof spec?.canonicalId === 'string' ? spec.canonicalId.trim() : '';
    const pkg = typeof spec?.bundleId === 'string' ? spec.bundleId.trim() : '';
    const hit =
      (cid && typeof summariesZh[cid] === 'string' ? summariesZh[cid].trim() : '') ||
      (pkg && typeof summariesZh[`android:${pkg}`] === 'string'
        ? summariesZh[`android:${pkg}`].trim()
        : '');
    return hit || stripEmoji(fallbackRaw || '');
  };
  const pickSummaryEn = (spec, ...fallbackCandidates) => {
    const cid = typeof spec?.canonicalId === 'string' ? spec.canonicalId.trim() : '';
    const pkg = typeof spec?.bundleId === 'string' ? spec.bundleId.trim() : '';
    const hit =
      (cid && typeof summariesEn[cid] === 'string' ? summariesEn[cid].trim() : '') ||
      (pkg && typeof summariesEn[`android:${pkg}`] === 'string'
        ? summariesEn[`android:${pkg}`].trim()
        : '') ||
      (pkg && typeof summariesEn[pkg] === 'string' ? summariesEn[pkg].trim() : '');
    if (hit) return stripEmoji(hit);
    for (const cand of fallbackCandidates) {
      if (isEnglishSummaryCandidate(cand)) {
        return stripEmoji(String(cand)).slice(0, 140);
      }
    }
    return '';
  };

  const targetPath = path.join(DATA_DIR, 'apps', 'android.json');
  const existing = await readJsonSafe(targetPath, { items: [] });
  const prevMap = new Map(
    (Array.isArray(existing?.items) ? existing.items : []).map((item) => [item.canonicalId, item])
  );

  const nowIso = new Date().toISOString();
  const repoList = cfg.android.map((s) => s.githubOwnerRepo).filter(Boolean);
  const ghBatch = await fetchGitHubBatchRepos(repoList, 8);

  // When running with GITHUB_TOKEN in CI, enrich all .apk direct release links.
  // Locally without token, enrich items missing a version up to 16 calls to avoid 60/hr limit.
  const hasToken = Boolean(process.env.GITHUB_TOKEN);
  let releaseCalls = 0;
  const maxLocalReleaseCalls = 16;

  const nextItems = [];
  let starsSynced = 0;
  let apkSynced = 0;

  for (const spec of cfg.android) {
    const prev = prevMap.get(spec.canonicalId) || {};
    const prevChannel = Array.isArray(prev.channels) ? prev.channels[0] : null;
    const ghRepo = ghBatch.get(String(spec.githubOwnerRepo || '').toLowerCase());

    let rel = null;
    const bilingualStale =
      /English\s*\|\s*简体中文|^\s*#{1,3}\s*English\b|###\s*English\s*\/|\*\*目录\s*\/\s*Contents\*\*/im.test(
        String(prev.releaseNotes || '')
      );
    const hasLegacy32BitApk = /(?:arm32v7|arm32|armeabi-v7a|armeabi|armv7|x86)\.apk($|\?)/i.test(
      String(prevChannel?.url || '')
    );
    const needRelease =
      hasToken ||
      bilingualStale ||
      hasLegacy32BitApk ||
      ((!prev.latestVersion || !prevChannel?.sizeBytes || !prev.releaseNotes || typeof prev.downloads !== 'number') &&
        releaseCalls < maxLocalReleaseCalls);
    const prevChUrl = String(prevChannel?.url || '');
    const prevIsApk = /\.apk($|\?)/i.test(prevChUrl);
    const prevPkgTag =
      extractReleaseTagFromUrl(prevChUrl) || extractReleaseTagFromUrl(prevChannel?.releaseUrl);
    if (spec.githubOwnerRepo && needRelease) {
      rel = await fetchGitHubLatestReleaseOnly(spec.githubOwnerRepo, 'apk', prevPkgTag);
      releaseCalls += 1;
      if (hasToken && releaseCalls % 8 === 0) await sleep(200);
    }

    const stars =
      typeof ghRepo?.stars === 'number' && ghRepo.stars > 0
        ? ghRepo.stars
        : typeof prev.stars === 'number' && prev.stars > 0
          ? prev.stars
          : undefined;
    if (typeof stars === 'number') starsSynced += 1;

    const url =
      rel?.assetUrl ||
      rel?.releaseUrl ||
      prevChannel?.url ||
      `https://github.com/${spec.githubOwnerRepo}/releases`;
    const isApk = /\.apk($|\?)/i.test(url);
    if (isApk) apkSynced += 1;

    const version = (() => {
      if (rel?.assetUrl && rel?.latestVersion) return rel.latestVersion;
      if (!isApk && rel?.latestVersion) return rel.latestVersion;
      const m = url.match(/\/releases\/download\/([^/]+)\//i);
      if (m && m[1]) {
        const decoded = (() => {
          try {
            return decodeURIComponent(m[1]).trim();
          } catch {
            return m[1].trim();
          }
        })();
        if (/\d/.test(decoded) && !/^(?:alpha|beta|nightly|latest|canary|edge|dev)$/i.test(decoded)) {
          return decoded.replace(/^v/i, '');
        }
      }
      return rel?.latestVersion || prev.latestVersion || prevChannel?.version;
    })();
    const updatedAt = rel?.publishedAt || rel?.updatedAt || ghRepo?.pushedAt || prev.versionDate || prev.updatedAt || nowIso;
    const canAcceptRelNotes =
      Boolean(rel?.assetUrl) || !prevIsApk || Boolean(rel?.tagMatchedCurrent);
    const releaseNotes =
      (canAcceptRelNotes ? rel?.releaseNotes : undefined) || prev.releaseNotes || undefined;
    const cleanName = stripEmoji(spec.name);
    const cleanSummary = pickSummaryZh(spec, spec.summary);
    const cleanSummaryEn = pickSummaryEn(
      spec,
      prev.summaryEn,
      spec.summaryEn,
      ghRepo?.description,
      spec.summary
    );
    const owner =
      typeof spec.githubOwnerRepo === 'string' && spec.githubOwnerRepo.includes('/')
        ? spec.githubOwnerRepo.split('/')[0].trim()
        : '';
    const repoUrl = spec.githubOwnerRepo ? `https://github.com/${spec.githubOwnerRepo}` : prev.repoUrl;
    const resolvedIcon =
      (typeof spec.iconUrl === 'string' && spec.iconUrl.startsWith('https://') && spec.iconUrl) ||
      (typeof prev.iconUrl === 'string' && prev.iconUrl.startsWith('https://') && prev.iconUrl) ||
      (owner && /^[A-Za-z0-9_.-]+$/.test(owner) ? `https://github.com/${owner}.png?size=128` : undefined);

    const downloads =
      typeof rel?.downloads === 'number' && Number.isFinite(rel.downloads) && rel.downloads >= 0
        ? Math.round(rel.downloads)
        : typeof prev.downloads === 'number' && Number.isFinite(prev.downloads) && prev.downloads >= 0
          ? Math.round(prev.downloads)
          : undefined;
    const archived = ghRepo ? ghRepo.archived === true : prev.archived === true;
    const supportedPlatforms =
      Array.isArray(rel?.supportedPlatforms) && rel.supportedPlatforms.length > 0
        ? rel.supportedPlatforms
        : Array.isArray(prev.supportedPlatforms) && prev.supportedPlatforms.length > 0
          ? prev.supportedPlatforms
          : undefined;

    nextItems.push({
      canonicalId: spec.canonicalId,
      platform: 'android',
      name: cleanName,
      ...(owner ? { author: owner } : {}),
      ...(repoUrl ? { repoUrl } : {}),
      bundleId: spec.bundleId,
      ...(resolvedIcon ? { iconUrl: resolvedIcon } : {}),
      summary: cleanSummary,
      ...(cleanSummaryEn ? { summaryEn: cleanSummaryEn } : {}),
      ...(releaseNotes ? { releaseNotes } : {}),
      category: classifyAppCategoryNode(cleanName, cleanSummary, spec.category),
      featured: Boolean(spec.featured),
      isOfficial: true,
      ...(archived ? { archived: true } : {}),
      ...(typeof stars === 'number' ? { stars } : {}),
      ...(typeof downloads === 'number' ? { downloads } : {}),
      ...(supportedPlatforms ? { supportedPlatforms } : {}),
      versionDate: updatedAt,
      updatedAt,
      ...(version ? { latestVersion: version } : {}),
      minOsVersion: spec.minOsVersion,
      channels: [
        {
          kind: 'official',
          action: isApk ? 'apk' : 'page',
          label: isApk ? 'GitHub 官方发布' : 'GitHub Releases 列表',
          url,
          releaseUrl:
            rel?.releaseUrl ||
            prevChannel?.releaseUrl ||
            `https://github.com/${spec.githubOwnerRepo}/releases`,
          ...(version ? { version } : {}),
          releasedAt: updatedAt,
          ...(typeof rel?.assetSize === 'number'
            ? { sizeBytes: rel.assetSize }
            : typeof prevChannel?.sizeBytes === 'number'
              ? { sizeBytes: prevChannel.sizeBytes }
              : {}),
          lastCheckedAt: nowIso,
          status: 'ok'
        }
      ]
    });
  }

  const dedupRes = dedupeCatalogByOrigin(nextItems);
  nextItems.splice(0, nextItems.length, ...dedupRes.items);
  for (const r of dedupRes.removed) {
    console.log(`[sync-android] deduped same-origin entry: removed ${r.removed}, kept ${r.kept}`);
  }

  const prevCount = Array.isArray(existing?.items) ? existing.items.length : 0;
  const nextCount = nextItems.length;
  if (nextCount === 0 || (prevCount > 0 && nextCount < prevCount * 0.7)) {
    console.error(
      `[sync-android] safety gate aborted write: prev=${prevCount}, next=${nextCount} (empty or >30% drop)`
    );
    process.exit(1);
  }

  const starsHistoryPath = path.join(PIPELINE_DIR, 'stars-history.json');
  const todayKey = nowIso.slice(0, 10);
  const prevStarsHistory = await readJsonSafe(starsHistoryPath, { schemaVersion: 1, days: {} });
  const radarMetrics = evaluateCatalogRadar(nextItems, {
    now: nowIso,
    dateKey: todayKey,
    history: prevStarsHistory
  });
  let badgeCount = 0;
  for (let i = 0; i < nextItems.length; i += 1) {
    const item = nextItems[i];
    const m = radarMetrics[i];
    delete item.starsDelta7d;
    delete item.radarBadge;
    item.heatScore = m.heatScore;
    if (typeof m.starsDelta7d === 'number') {
      item.starsDelta7d = m.starsDelta7d;
    }
    if (m.radarBadge) {
      item.radarBadge = m.radarBadge;
      badgeCount += 1;
    }
  }
  const nextStarsHistory = updateStarsHistorySnapshot(prevStarsHistory, nextItems, todayKey, 14);
  await writeJsonPretty(starsHistoryPath, nextStarsHistory);

  await writeCatalogWithSplitNotes(targetPath, {
    version: 3,
    updatedAt: nowIso,
    items: nextItems
  });

  console.log(
    `[sync-android] wrote ${nextItems.length} Android apps (stars synced: ${starsSynced}, APK direct: ${apkSynced}, radar badges: ${badgeCount})`
  );
}

main().catch((err) => {
  console.error('[sync-android] failed:', err);
  process.exit(1);
});
