import path from 'node:path';
import {
  evaluateCatalogRadar,
  updateStarsHistorySnapshot
} from '../../src/lib/radar.ts';
import {
  DATA_DIR,
  PIPELINE_DIR,
  classifyAppCategoryNode,
  cleanReleaseBody,
  dedupeCatalogByOrigin,
  extractGitHubOwnerRepo,
  extractReleaseTagFromUrl,
  fetchGitHubBatchRepos,
  fetchGitHubLatestReleaseOnly,
  fetchJsonSafe,
  readJsonSafe,
  sleep,
  stripEmoji,
  writeCatalogWithSplitNotes,
  writeJsonPretty
} from './lib.mjs';

function isSafeHttpsGitHubUrl(url) {
  if (typeof url !== 'string') return false;
  if (!url.startsWith('https://')) return false;
  return (
    url.startsWith('https://github.com/') ||
    url.startsWith('https://raw.githubusercontent.com/') ||
    url.startsWith('https://objects.githubusercontent.com/')
  );
}

/**
 * Sync real versionDate from upstream lcsign.json for curated iOS apps,
 * merge public open-source GitHub apps from AltGallery (and GitHub search if needed)
 * to expand catalog to 100+ items without touching LCSign's non-official flag.
 */
async function main() {
  const cfg = await readJsonSafe(path.join(PIPELINE_DIR, 'sources.config.json'));
  const summariesZh = (await readJsonSafe(path.join(PIPELINE_DIR, 'ios-summaries-zh.json'), {})) || {};
  const summariesEn = (await readJsonSafe(path.join(PIPELINE_DIR, 'ios-summaries-en.json'), {})) || {};
  const isEnglishSummaryCandidate = (raw) => {
    const clean = stripEmoji(String(raw || '')).trim();
    if (!clean) return false;
    const cjkCount = (clean.match(/[\u3400-\u9fff]/g) || []).length;
    const latinCount = (clean.match(/[A-Za-z]/g) || []).length;
    return cjkCount === 0 && latinCount >= 6;
  };
  const pickSummaryZh = (item, fallbackRaw) => {
    const cid = typeof item?.canonicalId === 'string' ? item.canonicalId.trim() : '';
    const bid = typeof item?.bundleId === 'string' ? item.bundleId.trim() : '';
    const hit =
      (cid && typeof summariesZh[cid] === 'string' ? summariesZh[cid].trim() : '') ||
      (bid && typeof summariesZh[`ios:${bid}`] === 'string' ? summariesZh[`ios:${bid}`].trim() : '') ||
      (bid && typeof summariesZh[bid] === 'string' ? summariesZh[bid].trim() : '');
    return hit || stripEmoji(fallbackRaw || '');
  };
  const pickSummaryEn = (item, ...fallbackCandidates) => {
    const cid = typeof item?.canonicalId === 'string' ? item.canonicalId.trim() : '';
    const bid = typeof item?.bundleId === 'string' ? item.bundleId.trim() : '';
    const hit =
      (cid && typeof summariesEn[cid] === 'string' ? summariesEn[cid].trim() : '') ||
      (bid && typeof summariesEn[`ios:${bid}`] === 'string' ? summariesEn[`ios:${bid}`].trim() : '') ||
      (bid && typeof summariesEn[bid] === 'string' ? summariesEn[bid].trim() : '');
    if (hit) return stripEmoji(hit);
    for (const cand of [item?.summaryEn, ...fallbackCandidates]) {
      if (isEnglishSummaryCandidate(cand)) {
        return stripEmoji(String(cand)).slice(0, 140);
      }
    }
    return '';
  };
  const upstreamUrl = cfg?.iosUpstreamUrl;
  const altGalleryUrl = cfg?.iosExtraSources?.altGalleryUrl;
  const featuredRepoSet = new Set(
    (Array.isArray(cfg?.iosFeaturedRepos) ? cfg.iosFeaturedRepos : []).map((r) =>
      String(r || '').trim().toLowerCase()
    )
  );

  const iosPath = path.join(DATA_DIR, 'apps', 'ios.json');
  const localIos = await readJsonSafe(iosPath, null);
  if (!localIos || !Array.isArray(localIos.items)) {
    throw new Error('Invalid local public/data/apps/ios.json');
  }

  // Build fallback maps of existing positive stars & downloads so transient batch failures never wipe them
  const existingStarsByKey = new Map();
  const existingDownloadsByKey = new Map();
  for (const prevItem of localIos.items) {
    if (!prevItem || typeof prevItem !== 'object') continue;
    const cidLower =
      typeof prevItem.canonicalId === 'string' && prevItem.canonicalId.trim()
        ? prevItem.canonicalId.trim().toLowerCase()
        : '';
    const prevRepo = extractGitHubOwnerRepo(
      prevItem.repoUrl || prevItem.channels?.[0]?.url || prevItem.channels?.[0]?.releaseUrl || ''
    );
    if (typeof prevItem.stars === 'number' && prevItem.stars > 0) {
      if (cidLower) existingStarsByKey.set(cidLower, prevItem.stars);
      if (prevRepo) existingStarsByKey.set(prevRepo.toLowerCase(), prevItem.stars);
    }
    if (typeof prevItem.downloads === 'number' && Number.isFinite(prevItem.downloads) && prevItem.downloads >= 0) {
      if (cidLower) existingDownloadsByKey.set(cidLower, Math.round(prevItem.downloads));
      if (prevRepo) existingDownloadsByKey.set(prevRepo.toLowerCase(), Math.round(prevItem.downloads));
    }
  }

  const nowIso = new Date().toISOString();
  const [upstream, altGallery] = await Promise.all([
    upstreamUrl ? fetchJsonSafe(upstreamUrl) : null,
    altGalleryUrl ? fetchJsonSafe(altGalleryUrl) : null
  ]);

  const upstreamApps = Array.isArray(upstream?.apps) ? upstream.apps : [];
  const byBundle = new Map();
  const byName = new Map();
  for (const app of upstreamApps) {
    if (!app || typeof app !== 'object') continue;
    const bid = typeof app.bundleIdentifier === 'string' ? app.bundleIdentifier.trim() : '';
    const name = typeof app.name === 'string' ? app.name.trim().toLowerCase() : '';
    const date =
      (typeof app.versionDate === 'string' && app.versionDate.trim()) ||
      (Array.isArray(app.versions) && typeof app.versions[0]?.date === 'string'
        ? app.versions[0].date.trim()
        : '');
    const ver =
      (typeof app.version === 'string' && app.version.trim()) ||
      (Array.isArray(app.versions) && typeof app.versions[0]?.version === 'string'
        ? app.versions[0].version.trim()
        : '');
    const dlUrl =
      (typeof app.downloadURL === 'string' && app.downloadURL.trim()) ||
      (Array.isArray(app.versions) && typeof app.versions[0]?.downloadURL === 'string'
        ? app.versions[0].downloadURL.trim()
        : '');
    const sizeBytes =
      typeof app.size === 'number' && app.size > 0
        ? app.size
        : Array.isArray(app.versions) && typeof app.versions[0]?.size === 'number' && app.versions[0].size > 0
          ? app.versions[0].size
          : undefined;
    const notes = cleanReleaseBody(
      (Array.isArray(app.versions) && app.versions[0]?.localizedDescription) ||
        app.versionDescription ||
        ''
    );

    const rawDesc = stripEmoji(String(app.subtitle || app.localizedDescription || '')).slice(0, 140);
    const info = { date, ver, dlUrl, sizeBytes, notes, rawDesc };
    if (bid) byBundle.set(bid, info);
    if (name) byName.set(name, info);
  }

  let matchedCount = 0;
  const seenBundles = new Set();
  const seenNames = new Set();

  const mergedItems = localIos.items.map((item) => {
    const bid = typeof item.bundleId === 'string' ? item.bundleId.trim() : '';
    const cid = typeof item.canonicalId === 'string' ? item.canonicalId.replace(/^ios:/, '') : '';
    const nameKey = typeof item.name === 'string' ? item.name.trim().toLowerCase() : '';
    if (bid) seenBundles.add(bid.toLowerCase());
    if (cid) seenBundles.add(cid.toLowerCase());
    if (nameKey) seenNames.add(nameKey);

    const hit = byBundle.get(bid) || byBundle.get(cid) || byName.get(nameKey);
    const cleanName = stripEmoji(item.name || '');
    const cleanSummary = pickSummaryZh(item, item.summary || '');
    const cleanSummaryEn = pickSummaryEn(item, hit?.rawDesc);
    const normalizedCat = classifyAppCategoryNode(cleanName, cleanSummary, item.category);

    // Explicitly protect LCSign from ever being marked official automatically
    const isLcSign = /lcsign/i.test(cleanName) || /lcsign/i.test(bid);
    const channels = Array.isArray(item.channels)
      ? item.channels.map((ch, idx) => {
          const safeHitUrl = hit?.dlUrl && hit.dlUrl.startsWith('https://') ? hit.dlUrl : '';
          const nextCh =
            idx === 0 && hit && (hit.date || safeHitUrl)
              ? {
                  ...ch,
                  ...(safeHitUrl ? { url: safeHitUrl } : {}),
                  ...(hit.sizeBytes ? { sizeBytes: hit.sizeBytes } : {}),
                  ...(hit.ver ? { version: hit.ver } : {}),
                  ...(hit.date ? { releasedAt: hit.date } : {})
                }
              : { ...ch };
          if (isLcSign && nextCh.kind === 'official') {
            nextCh.kind = 'post';
            nextCh.label = nextCh.label === 'GitHub Releases' ? '开发者发布页' : nextCh.label;
          }
          return nextCh;
        })
      : item.channels;

    if (hit?.date) matchedCount += 1;

    return {
      ...item,
      name: cleanName || item.name,
      summary: cleanSummary || item.summary,
      ...(cleanSummaryEn ? { summaryEn: cleanSummaryEn } : {}),
      category: normalizedCat,
      ...(isLcSign ? { isOfficial: false } : {}),
      ...(hit?.ver ? { latestVersion: hit.ver } : {}),
      ...(hit?.date ? { versionDate: hit.date, updatedAt: hit.date } : {}),
      ...(hit?.notes ? { releaseNotes: hit.notes } : {}),
      channels
    };
  });

  // Expand catalog using AltGallery public open-source GitHub direct-link apps
  let extraAdded = 0;
  const altApps = Array.isArray(altGallery?.apps) ? altGallery.apps : [];
  for (const app of altApps) {
    if (!app || typeof app !== 'object') continue;
    const rawName = stripEmoji(String(app.name || ''));
    const bid = typeof app.bundleIdentifier === 'string' ? app.bundleIdentifier.trim() : '';
    if (!rawName || !bid) continue;
    if (/lcsign/i.test(rawName) || /lcsign/i.test(bid)) continue;

    const nameKey = rawName.toLowerCase();
    if (seenBundles.has(bid.toLowerCase()) || seenNames.has(nameKey)) continue;

    const firstVer = Array.isArray(app.versions) && app.versions[0] ? app.versions[0] : {};
    const dl = String(app.downloadURL || firstVer.downloadURL || '').trim();
    if (!isSafeHttpsGitHubUrl(dl)) continue;

    const ownerRepo = extractGitHubOwnerRepo(dl);
    const ver = String(app.version || firstVer.version || '').trim();
    const verDate = String(app.versionDate || firstVer.date || nowIso).trim();
    const sizeBytes = typeof app.size === 'number'
      ? app.size
      : typeof firstVer.size === 'number'
        ? firstVer.size
        : undefined;
    const rawDesc = stripEmoji(String(app.subtitle || app.localizedDescription || '')).slice(0, 110);
    const canonicalId = `ios:${bid}`;
    const summary =
      pickSummaryZh({ canonicalId, bundleId: bid }, rawDesc) ||
      `${rawName} 开源 iOS 应用（来自 GitHub Releases 公开直链）。`;
    const summaryEn = pickSummaryEn({ canonicalId, bundleId: bid }, rawDesc);
    const releaseNotes = cleanReleaseBody(firstVer.localizedDescription || app.versionDescription || '');
    const iconUrl = typeof app.iconURL === 'string' && app.iconURL.startsWith('https://')
      ? app.iconURL.trim()
      : undefined;

    seenBundles.add(bid.toLowerCase());
    seenNames.add(nameKey);
    extraAdded += 1;

    mergedItems.push({
      canonicalId,
      platform: 'ios',
      name: rawName,
      bundleId: bid,
      ...(iconUrl ? { iconUrl } : {}),
      summary,
      ...(summaryEn ? { summaryEn } : {}),
      ...(releaseNotes ? { releaseNotes } : {}),
      category: classifyAppCategoryNode(rawName, summary, app.category),
      featured: false,
      isOfficial: true,
      ...(ownerRepo ? { githubOwnerRepo: ownerRepo } : {}),
      ...(ver ? { latestVersion: ver } : {}),
      versionDate: verDate,
      updatedAt: verDate,
      channels: [
        {
          kind: 'official',
          action: /\.(ipa|tipa)($|\?)/i.test(dl) ? 'ipa' : 'page',
          label: 'GitHub Releases',
          url: dl,
          ...(ownerRepo ? { releaseUrl: `https://github.com/${ownerRepo}/releases` } : {}),
          ...(ver ? { version: ver } : {}),
          releasedAt: verDate,
          ...(typeof sizeBytes === 'number' && sizeBytes > 0 ? { sizeBytes } : {}),
          lastCheckedAt: nowIso,
          status: 'ok'
        }
      ]
    });
  }

  // Expand catalog with curated open-source iOS repos (strictly gated on real .ipa/.tipa GitHub Release asset)
  let curatedAdded = 0;
  const curatedSpecs = Array.isArray(cfg?.iosCuratedRepos) ? cfg.iosCuratedRepos : [];
  const existingReposLower = new Set(
    mergedItems
      .map((it) =>
        (
          it.githubOwnerRepo ||
          extractGitHubOwnerRepo(it.repoUrl || it.channels?.[0]?.url || it.channels?.[0]?.releaseUrl || '') ||
          ''
        ).toLowerCase()
      )
      .filter(Boolean)
  );
  for (const rawSpec of curatedSpecs) {
    const spec =
      typeof rawSpec === 'string'
        ? { repo: rawSpec.trim() }
        : rawSpec && typeof rawSpec === 'object'
          ? rawSpec
          : null;
    const repo = typeof spec?.repo === 'string' ? spec.repo.trim() : '';
    if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) continue;
    const repoLower = repo.toLowerCase();
    const [owner, repoName] = repo.split('/');
    const displayName = stripEmoji(String(spec.name || repoName || '')).trim();
    const bid = String(spec.bundleId || `com.github.${owner}.${repoName}`.replace(/[^A-Za-z0-9_.-]/g, '')).trim();
    const canonicalId = String(spec.canonicalId || `ios:${bid}`).trim();
    if (
      existingReposLower.has(repoLower) ||
      seenBundles.has(bid.toLowerCase()) ||
      seenBundles.has(canonicalId.replace(/^ios:/, '').toLowerCase()) ||
      seenNames.has(displayName.toLowerCase())
    ) {
      continue;
    }

    const rel = await fetchGitHubLatestReleaseOnly(repo, 'ipa', '');
    if (!rel?.assetUrl || !/\.(ipa|tipa)($|\?)/i.test(rel.assetUrl)) {
      console.warn(`[sync-ios] skipped curated repo ${repo}: no .ipa/.tipa release asset`);
      continue;
    }

    const summary =
      pickSummaryZh({ canonicalId, bundleId: bid }, spec.summary || '') ||
      `${displayName} 开源 iOS 应用（来自 GitHub Releases 公开直链）。`;
    const summaryEn = pickSummaryEn({ canonicalId, bundleId: bid }, spec.summaryEn, spec.summary);
    const verDate = rel.publishedAt || rel.updatedAt || nowIso;
    const iconUrl =
      typeof spec.iconUrl === 'string' && spec.iconUrl.startsWith('https://')
        ? spec.iconUrl.trim()
        : owner && /^[A-Za-z0-9_.-]+$/.test(owner)
          ? `https://github.com/${owner}.png?size=128`
          : undefined;

    existingReposLower.add(repoLower);
    seenBundles.add(bid.toLowerCase());
    seenNames.add(displayName.toLowerCase());
    curatedAdded += 1;

    mergedItems.push({
      canonicalId,
      platform: 'ios',
      name: displayName,
      author: owner,
      repoUrl: `https://github.com/${repo}`,
      bundleId: bid,
      ...(iconUrl ? { iconUrl } : {}),
      summary,
      ...(summaryEn ? { summaryEn } : {}),
      ...(rel.releaseNotes ? { releaseNotes: rel.releaseNotes } : {}),
      category: classifyAppCategoryNode(displayName, summary, spec.category),
      featured: featuredRepoSet.has(repoLower),
      isOfficial: true,
      ...(typeof rel.downloads === 'number' ? { downloads: rel.downloads } : {}),
      ...(Array.isArray(rel.supportedPlatforms) && rel.supportedPlatforms.length > 0
        ? { supportedPlatforms: rel.supportedPlatforms }
        : {}),
      githubOwnerRepo: repo,
      ...(rel.latestVersion ? { latestVersion: rel.latestVersion } : {}),
      versionDate: verDate,
      updatedAt: verDate,
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub Releases',
          url: rel.assetUrl,
          releaseUrl: rel.releaseUrl || `https://github.com/${repo}/releases`,
          ...(rel.latestVersion ? { version: rel.latestVersion } : {}),
          releasedAt: verDate,
          ...(typeof rel.assetSize === 'number' && rel.assetSize > 0 ? { sizeBytes: rel.assetSize } : {}),
          lastCheckedAt: nowIso,
          status: 'ok'
        }
      ]
    });
  }

  // Deduplicate repoTargets (case-insensitive) and enrich all repos when GITHUB_TOKEN is available
  const seenRepoKeys = new Set();
  const uniqueRepoTargets = [];
  for (const it of mergedItems) {
    const chUrl = it.channels?.[0]?.url || it.channels?.[0]?.releaseUrl || '';
    const repo = it.githubOwnerRepo || extractGitHubOwnerRepo(chUrl);
    if (repo) {
      it._resolvedRepo = repo;
      const lower = repo.toLowerCase();
      if (!seenRepoKeys.has(lower)) {
        seenRepoKeys.add(lower);
        uniqueRepoTargets.push(repo);
      }
    }
  }

  const hasToken = Boolean(process.env.GITHUB_TOKEN);
  const batchCap = hasToken ? uniqueRepoTargets.length : 64;
  const ghMap = await fetchGitHubBatchRepos(uniqueRepoTargets.slice(0, batchCap), 8);

  // Enrich releaseNotes from GitHub Releases (all with GITHUB_TOKEN; up to 24 locally prioritizing bilingual/missing)
  let relCalls = 0;
  let notesEnriched = 0;
  const maxLocalRel = 24;

  const hasChinese = (s) => ((String(s || '').match(/[\u4e00-\u9fff]/g) || []).length >= 12);
  const needsBilingualRefresh = (s) =>
    /English\s*\|\s*简体中文|^\s*#{1,3}\s*English\b|###\s*English\s*\/|\*\*目录\s*\/\s*Contents\*\*|本页仅包含桌面端|只需下载\s+`[^`]+\.apk`|^#\s+\S+\s+Android\s+\d/im.test(
      String(s || '')
    );

  const alignVersionWithDownloadUrl = (entry) => {
    const ch = Array.isArray(entry.channels) ? entry.channels[0] : null;
    if (!ch || typeof ch.url !== 'string') return;
    let urlTag = '';
    const m = ch.url.match(/\/releases\/download\/([^/]+)\//i);
    if (m && m[1]) {
      try {
        urlTag = decodeURIComponent(m[1]).trim();
      } catch {
        urlTag = m[1].trim();
      }
    }
    if (!urlTag) return;
    // Skip non-version rolling tags like "alpha", "nightly", "latest", "master-build-..."
    if (/^(?:alpha|beta|nightly|latest|canary|edge|dev)$/i.test(urlTag)) return;
    if (/^master-build/i.test(urlTag)) return;
    if (!/\d/.test(urlTag)) return;
    const normalizedTag = urlTag.replace(/^v/i, '');
    entry.latestVersion = normalizedTag;
    ch.version = normalizedTag;
  };

  let alignedCount = 0;
  const finalItems = [];
  for (const it of mergedItems) {
    const repo = it._resolvedRepo;
    const { _resolvedRepo, githubOwnerRepo, ...rest } = it;
    const gh = repo ? ghMap.get(repo.toLowerCase()) : null;
    if (gh) {
      if (gh.archived === true) {
        rest.archived = true;
      } else {
        delete rest.archived;
      }
    } else if (rest.archived !== true) {
      delete rest.archived;
    }
    if (gh && typeof gh.stars === 'number' && gh.stars > 0) {
      rest.stars = gh.stars;
    } else if (typeof rest.stars !== 'number' || rest.stars <= 0) {
      const cidKey = typeof rest.canonicalId === 'string' ? rest.canonicalId.toLowerCase() : '';
      const fallbackStars =
        (cidKey && existingStarsByKey.get(cidKey)) ??
        (repo ? existingStarsByKey.get(repo.toLowerCase()) : undefined);
      if (typeof fallbackStars === 'number' && fallbackStars > 0) {
        rest.stars = fallbackStars;
      }
    }
    if (repo) {
      const owner = repo.split('/')[0];
      if (owner) rest.author = owner;
      rest.repoUrl = `https://github.com/${repo}`;
      if (featuredRepoSet.size > 0) {
        rest.featured = featuredRepoSet.has(repo.toLowerCase());
      }
      const currentChUrl = rest.channels?.[0]?.url || '';
      const isCurrentIpa = /\.(ipa|tipa)($|\?)/i.test(currentChUrl);
      const currentPkgTag =
        extractReleaseTagFromUrl(currentChUrl) ||
        extractReleaseTagFromUrl(rest.channels?.[0]?.releaseUrl);
      const mustRefresh = needsBilingualRefresh(rest.releaseNotes);
      if (hasToken || ((mustRefresh || !rest.releaseNotes || typeof rest.downloads !== 'number') && relCalls < maxLocalRel)) {
        const rel = await fetchGitHubLatestReleaseOnly(repo, 'ipa', currentPkgTag);
        relCalls += 1;
        if (typeof rel?.downloads === 'number' && Number.isFinite(rel.downloads) && rel.downloads >= 0) {
          rest.downloads = Math.round(rel.downloads);
        }
        if (Array.isArray(rel?.supportedPlatforms) && rel.supportedPlatforms.length > 0) {
          rest.supportedPlatforms = rel.supportedPlatforms;
        }
        const canAcceptReleaseNotes =
          Boolean(rel?.assetUrl) || !isCurrentIpa || Boolean(rel?.tagMatchedCurrent);
        if (canAcceptReleaseNotes && rel?.releaseNotes) {
          // Prefer official Chinese release notes if already present and GitHub notes are pure English
          if (mustRefresh || !(hasChinese(rest.releaseNotes) && !hasChinese(rel.releaseNotes))) {
            rest.releaseNotes = rel.releaseNotes;
          }
        }
        // Only bump card/channel version when we also get a matching .ipa/.tipa asset URL!
        if (rel?.assetUrl && Array.isArray(rest.channels) && rest.channels[0]) {
          rest.channels[0] = {
            ...rest.channels[0],
            url: rel.assetUrl,
            ...(rel.releaseUrl ? { releaseUrl: rel.releaseUrl } : {}),
            ...(typeof rel.assetSize === 'number' && rel.assetSize > 0
              ? { sizeBytes: rel.assetSize }
              : {}),
            ...(rel.latestVersion ? { version: rel.latestVersion } : {}),
            ...(rel.publishedAt ? { releasedAt: rel.publishedAt } : {})
          };
          if (rel.latestVersion) rest.latestVersion = rel.latestVersion;
          if (rel.publishedAt) {
            rest.versionDate = rel.publishedAt;
            rest.updatedAt = rel.publishedAt;
          }
        } else if (!rest.channels?.[0]?.url?.match(/\.(ipa|tipa)($|\?)/i) && rel?.latestVersion) {
          // Non-.ipa page link can track latest release page safely
          if (rel.releaseUrl && Array.isArray(rest.channels) && rest.channels[0]) {
            rest.channels[0] = {
              ...rest.channels[0],
              releaseUrl: rel.releaseUrl,
              version: rel.latestVersion,
              ...(rel.publishedAt ? { releasedAt: rel.publishedAt } : {})
            };
          }
          rest.latestVersion = rel.latestVersion;
          if (rel.publishedAt) {
            rest.versionDate = rel.publishedAt;
            rest.updatedAt = rel.publishedAt;
          }
        }
        if (hasToken && relCalls % 10 === 0) await sleep(200);
      }
    }

    if (typeof rest.downloads !== 'number' || !Number.isFinite(rest.downloads) || rest.downloads < 0) {
      const cidKey = typeof rest.canonicalId === 'string' ? rest.canonicalId.toLowerCase() : '';
      const fallbackDl =
        (cidKey && existingDownloadsByKey.get(cidKey)) ??
        (repo ? existingDownloadsByKey.get(repo.toLowerCase()) : undefined);
      if (typeof fallbackDl === 'number' && fallbackDl >= 0) {
        rest.downloads = fallbackDl;
      }
    }

    const beforeVer = rest.latestVersion;
    alignVersionWithDownloadUrl(rest);
    if (rest.latestVersion !== beforeVer) alignedCount += 1;

    const nextSummary = pickSummaryZh(rest, rest.summary || '');
    if (nextSummary) rest.summary = nextSummary;
    const nextSummaryEn = pickSummaryEn(rest, gh?.description);
    if (nextSummaryEn) {
      rest.summaryEn = nextSummaryEn;
    } else {
      delete rest.summaryEn;
    }

    if (rest.releaseNotes) notesEnriched += 1;
    finalItems.push(rest);
  }

  const dedupRes = dedupeCatalogByOrigin(finalItems);
  finalItems.splice(0, finalItems.length, ...dedupRes.items);
  for (const r of dedupRes.removed) {
    console.log(`[sync-ios] deduped same-origin entry: removed ${r.removed}, kept ${r.kept}`);
  }

  const prevCount = localIos.items.length;
  const nextCount = finalItems.length;
  if (nextCount === 0 || (prevCount > 0 && nextCount < prevCount * 0.7)) {
    console.error(
      `[sync-ios] safety gate aborted write: prev=${prevCount}, next=${nextCount} (empty or >30% drop)`
    );
    process.exit(1);
  }

  const starsHistoryPath = path.join(PIPELINE_DIR, 'stars-history.json');
  const todayKey = nowIso.slice(0, 10);
  const prevStarsHistory = await readJsonSafe(starsHistoryPath, { schemaVersion: 1, days: {} });
  for (const item of finalItems) {
    delete item.starsDelta7d;
    delete item.radarBadge;
  }
  const radarMetrics = evaluateCatalogRadar(finalItems, {
    now: nowIso,
    dateKey: todayKey,
    history: prevStarsHistory
  });
  let badgeCount = 0;
  for (let i = 0; i < finalItems.length; i += 1) {
    const item = finalItems[i];
    const m = radarMetrics[i];
    item.heatScore = m.heatScore;
    if (typeof m.starsDelta7d === 'number') {
      item.starsDelta7d = m.starsDelta7d;
    }
    if (m.radarBadge) {
      item.radarBadge = m.radarBadge;
      badgeCount += 1;
    }
  }
  const nextStarsHistory = updateStarsHistorySnapshot(prevStarsHistory, finalItems, todayKey, 14);
  await writeJsonPretty(starsHistoryPath, nextStarsHistory);

  await writeCatalogWithSplitNotes(iosPath, {
    version: 3,
    updatedAt: nowIso,
    items: finalItems
  });

  console.log(
    `[sync-ios] wrote ${finalItems.length} iOS apps (lcsign matched: ${matchedCount}, AltGallery added: ${extraAdded}, curated added: ${curatedAdded}, GitHub stars enriched: ${ghMap.size}, releaseNotes: ${notesEnriched}, versions aligned: ${alignedCount}, radar badges: ${badgeCount})`
  );
}

main().catch((err) => {
  console.error('[sync-ios] failed:', err);
  process.exit(1);
});
