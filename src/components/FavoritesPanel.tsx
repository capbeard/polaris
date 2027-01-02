import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Plus, RefreshCw, Rss, Trash2 } from 'lucide-react';
import { fetchAndParseAltSource } from '@/lib/altsource';
import {
  CUSTOM_SOURCE_CACHE_UPDATED_EVENT,
  buildCustomSourceAppMap,
  hydrateCustomSourceCache,
  saveCustomSourceCacheEntry
} from '@/lib/customSourceCache';
import {
  fetchIosApps,
  fetchSiteConfig
} from '@/lib/data';
import {
  LIVE_RELEASES_UPDATED_EVENT,
  buildRepoIndexMap,
  checkFavoritesLiveUpdates,
  collectFavoriteLiveTargets,
  extractGitHubRepoKey,
  findCatalogEntryForFavorite,
  getCachedLiveReleases,
  getLastLiveCheckAt,
  overlayLiveReleaseOnApp,
  type LiveReleaseInfo
} from '@/lib/githubReleases';
import { compareVersions, isVersionUpdatePending } from '@/lib/mirror';
import { t as translateGlobal, useLocale } from '@/lib/i18n';
import { isNativeApp, triggerHaptic } from '@/lib/native';
import {
  STORAGE_CHANGE_EVENT,
  buildAppFavoriteSnapshot,
  calibrateFreshFavorites,
  getCustomSources,
  getFavoriteTrackedVersion,
  getFavorites,
  getPrefs,
  markAllFavoritesInstalled,
  removeFavorite,
  shouldCalibrateFreshFavorite,
  toggleFavorite
} from '@/lib/storage';
import { formatRelativeTime } from '@/lib/time';
import {
  isPolarisSelfApp,
  sanitizeAvatarSrc,
  sanitizeHttpsUrl,
  sanitizeSourceUrl
} from '@/lib/url';
import { APP_VERSION } from '@/lib/version';
import type {
  AppCategory,
  AppEntry,
  FavoriteRecord,
  ResolvedLocale,
  SiteConfig,
  UserPrefs
} from '@/types/contract';
import AppCard from './apps/AppCard';
import UpdatableAppRow from './apps/UpdatableAppRow';
import BatchGitHubImportModal from './favorites/BatchGitHubImportModal';
import PersonalAltSourceSheet from './favorites/PersonalAltSourceSheet';

const ReviewFavoriteModal = lazy(() =>
  import('./me/MeModals').then((m) => ({ default: m.ReviewFavoriteModal }))
);

function isValidAppCategory(cat?: string): cat is AppCategory {
  return (
    cat === 'media' ||
    cat === 'tool' ||
    cat === 'proxy' ||
    cat === 'game' ||
    cat === 'other'
  );
}

function buildFallbackAppEntry(fav: FavoriteRecord, locale: ResolvedLocale = 'zh-CN'): AppEntry {
  const safeUrl = sanitizeSourceUrl(fav.snapshot.url) || '';
  const isIpa = /\.t?ipa(?:$|\?|#)/i.test(safeUrl);
  const ghRepoMatch = safeUrl.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i);
  const repoUrl = sanitizeHttpsUrl(fav.snapshot.repoUrl) || (ghRepoMatch ? `https://github.com/${ghRepoMatch[1]}/${ghRepoMatch[2]}` : undefined);
  const owner = fav.snapshot.author || ghRepoMatch?.[1];
  const iconUrl =
    sanitizeAvatarSrc(fav.snapshot.iconUrl) ||
    (owner && repoUrl?.includes('github.com') ? `https://github.com/${owner}.png?size=80` : undefined);
  const resolvedVer = fav.snapshot.version || fav.downloadedVersion;
  const resolvedUpdatedAt = fav.snapshot.updatedAt || fav.downloadedAt || fav.savedAt;

  return {
    canonicalId: fav.canonicalId,
    platform: fav.canonicalId.startsWith('android:') ? 'android' : 'ios',
    name: fav.snapshot.title,
    ...(owner ? { author: owner } : {}),
    ...(repoUrl ? { repoUrl } : {}),
    ...(fav.snapshot.telegramUrl ? { telegramUrl: fav.snapshot.telegramUrl } : {}),
    ...(iconUrl ? { iconUrl } : {}),
    summary: fav.snapshot.summary || translateGlobal('card.fallbackFavSummary', undefined, locale),
    ...(fav.snapshot.summaryEn ? { summaryEn: fav.snapshot.summaryEn } : {}),
    category: isValidAppCategory(fav.snapshot.category) ? fav.snapshot.category : 'other',
    featured: false,
    isOfficial: typeof fav.snapshot.isOfficial === 'boolean' ? fav.snapshot.isOfficial : Boolean(repoUrl),
    ...(typeof fav.snapshot.stars === 'number' && fav.snapshot.stars > 0 ? { stars: fav.snapshot.stars } : {}),
    ...(resolvedVer ? { latestVersion: resolvedVer } : {}),
    versionDate: resolvedUpdatedAt,
    updatedAt: resolvedUpdatedAt,
    channels: safeUrl
      ? [
          {
            kind: repoUrl ? 'official' : 'altsource',
            action: isIpa ? 'ipa' : 'page',
            label: repoUrl ? 'GitHub' : translateGlobal('card.favDirectLabel', undefined, locale),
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

export default function FavoritesPanel() {
  const { locale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const [favorites, setFavorites] = useState<FavoriteRecord[]>(() => getFavorites());
  const [prefs, setPrefs] = useState<UserPrefs>(() => getPrefs());
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [appCatalog, setAppCatalog] = useState<Record<string, AppEntry>>({});
  const [customCatalog, setCustomCatalog] = useState<Record<string, AppEntry>>(() =>
    buildCustomSourceAppMap()
  );
  const [liveReleases, setLiveReleases] = useState<Record<string, LiveReleaseInfo>>(() =>
    getCachedLiveReleases()
  );
  const [liveCheckedAt, setLiveCheckedAt] = useState<number | null>(() => getLastLiveCheckAt());
  const [checkingLive, setCheckingLive] = useState(false);
  const checkingLiveRef = useRef(false);
  const autoCheckedRef = useRef(false);
  const attemptedAutoReposRef = useRef<Set<string>>(new Set());

  const [popId, setPopId] = useState<string | null>(null);
  const [reviewFav, setReviewFav] = useState<FavoriteRecord | null>(null);
  const [batchImportOpen, setBatchImportOpen] = useState(false);
  const [personalSourceOpen, setPersonalSourceOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const syncLocal = useCallback(() => {
    setFavorites(getFavorites());
    setPrefs(getPrefs());
    setCustomCatalog(buildCustomSourceAppMap());
  }, []);

  useEffect(() => {
    void hydrateCustomSourceCache();
    const onChange = () => syncLocal();
    const onLiveUpdate = () => {
      setLiveReleases(getCachedLiveReleases());
      setLiveCheckedAt(getLastLiveCheckAt());
    };
    const onEsc = () => setReviewFav(null);
    window.addEventListener(STORAGE_CHANGE_EVENT, onChange);
    window.addEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onChange);
    window.addEventListener('storage', onChange);
    window.addEventListener(LIVE_RELEASES_UPDATED_EVENT, onLiveUpdate);
    window.addEventListener('polaris:escape', onEsc);
    return () => {
      window.removeEventListener(STORAGE_CHANGE_EVENT, onChange);
      window.removeEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onChange);
      window.removeEventListener('storage', onChange);
      window.removeEventListener(LIVE_RELEASES_UPDATED_EVENT, onLiveUpdate);
      window.removeEventListener('polaris:escape', onEsc);
    };
  }, [syncLocal]);

  useEffect(() => {
    void fetchSiteConfig().then(setSiteConfig).catch(() => {});
  }, []);

  const refreshCatalogs = useCallback((bypassCache = false) => {
    void fetchIosApps(bypassCache)
      .catch(() => null)
      .then((iosRes) => {
        const appsMap: Record<string, AppEntry> = {};
        for (const app of iosRes?.items || []) {
          appsMap[app.canonicalId] = app;
        }
        if (Object.keys(appsMap).length > 0) setAppCatalog(appsMap);
      });
  }, []);

  useEffect(() => {
    if (favorites.length === 0) return;
    refreshCatalogs(false);
  }, [favorites.length, refreshCatalogs]);

  const buildLiveTargets = useCallback(
    (favList: FavoriteRecord[], catalogMap: Record<string, AppEntry>) =>
      collectFavoriteLiveTargets(favList, catalogMap, customCatalog),
    [customCatalog]
  );

  const runLiveCheck = useCallback(
    async (force: boolean) => {
      const favList = getFavorites();
      if (favList.length === 0) return;
      const targets = buildLiveTargets(favList, appCatalog);
      if (force) {
        refreshCatalogs(true);
        const sources = getCustomSources().filter((s) => (s.platform || 'ios') === 'ios');
        if (sources.length > 0) {
          void Promise.all(
            sources.map(async (src) => {
              const parsed = await fetchAndParseAltSource(src.url, 'ios', { bypassCache: true });
              if (parsed.ok) {
                saveCustomSourceCacheEntry(src.id, {
                  sourceName: parsed.sourceName,
                  sourceIconUrl: parsed.sourceIconUrl,
                  tintColor: parsed.tintColor,
                  apps: parsed.apps,
                  lastRefreshedAt: Date.now()
                });
              }
            })
          ).then(() => {
            setCustomCatalog(buildCustomSourceAppMap());
          });
        }
      }
      if (targets.length === 0) {
        if (force) showToast(tRef.current('favorites.toastNoRepos'));
        return;
      }
      if (checkingLiveRef.current) return;
      checkingLiveRef.current = true;
      setCheckingLive(true);
      try {
        const res = await checkFavoritesLiveUpdates(targets, { force });
        if (!res.fromCache) {
          setLiveReleases(res.liveByRepo);
          setLiveCheckedAt(res.checkedAt);
        }
        if (force) {
          if (res.tokenInvalid) {
            showToast(tRef.current('favorites.toastTokenInvalid'));
          } else if (res.rateLimited) {
            showToast(tRef.current('favorites.toastRateLimited'));
          } else {
            triggerHaptic('success');
            showToast(
              res.updatedCount > 0
                ? tRef.current('favorites.toastCheckedUpdated', { count: res.updatedCount })
                : tRef.current('favorites.toastCheckedClean')
            );
          }
        }
      } finally {
        checkingLiveRef.current = false;
        setCheckingLive(false);
      }
    },
    [appCatalog, buildLiveTargets, refreshCatalogs, showToast]
  );

  useEffect(() => {
    if (favorites.length === 0) return;
    const targets = buildLiveTargets(favorites, appCatalog);
    if (targets.length === 0) return;
    // Wait for catalog only if there are favorites lacking repoUrl in snapshot/canonicalId
    const allHaveRepo = favorites
      .filter((f) => f.type === 'app' && !f.trackingPaused)
      .every((f) =>
        Boolean(
          extractGitHubRepoKey(f.snapshot.repoUrl) ||
            extractGitHubRepoKey(f.snapshot.url) ||
            extractGitHubRepoKey(f.canonicalId)
        )
      );
    if (!allHaveRepo && Object.keys(appCatalog).length === 0) return;
    const hasUnattemptedTarget = targets.some((t) => !attemptedAutoReposRef.current.has(t.repoKey));
    if (autoCheckedRef.current && !hasUnattemptedTarget) return;
    autoCheckedRef.current = true;
    for (const target of targets) {
      attemptedAutoReposRef.current.add(target.repoKey);
    }
    void runLiveCheck(false);
  }, [favorites, appCatalog, buildLiveTargets, runLiveCheck]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('quickAction') === 'updates') {
        params.delete('quickAction');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void runLiveCheck(true);
      }
    } catch {
      // ignore
    }
    const onTabRefresh = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (!detail || detail.tab !== 'favorites') return;
      void runLiveCheck(true);
    };
    window.addEventListener('polaris:tab-refresh', onTabRefresh);
    return () => window.removeEventListener('polaris:tab-refresh', onTabRefresh);
  }, [runLiveCheck]);

  const appCatalogRepoMap = useMemo(() => buildRepoIndexMap(appCatalog), [appCatalog]);
  const customCatalogRepoMap = useMemo(() => buildRepoIndexMap(customCatalog), [customCatalog]);

  const resolveAppEntryWithLive = useCallback(
    (fav: FavoriteRecord): AppEntry => {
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
              summary: catalogEntry.summary || customEntry.summary,
              ...(catalogEntry.summaryEn || customEntry.summaryEn
                ? { summaryEn: catalogEntry.summaryEn || customEntry.summaryEn }
                : {}),
              repoUrl: customEntry.repoUrl || catalogEntry.repoUrl,
              stars: customEntry.stars ?? catalogEntry.stars,
              iconUrl: customEntry.iconUrl || catalogEntry.iconUrl,
              author: customEntry.author || catalogEntry.author
            }
          : catalogEntry;
      } else {
        base = catalogEntry || customEntry || buildFallbackAppEntry(fav, locale);
      }
      const repoKey =
        extractGitHubRepoKey(base.repoUrl) ||
        extractGitHubRepoKey(base.channels[0]?.url) ||
        extractGitHubRepoKey(fav.snapshot.repoUrl) ||
        extractGitHubRepoKey(fav.snapshot.url) ||
        extractGitHubRepoKey(fav.canonicalId);
      const live = repoKey ? liveReleases[repoKey] : undefined;
      return overlayLiveReleaseOnApp(base, live);
    },
    [appCatalog, appCatalogRepoMap, customCatalog, customCatalogRepoMap, liveReleases, locale]
  );

  const resolveLatestVersion = useCallback(
    (fav: FavoriteRecord): string | undefined => {
      if (fav.type !== 'app') return undefined;
      const resolved = resolveAppEntryWithLive(fav);
      return resolved.latestVersion || resolved.channels[0]?.version;
    },
    [resolveAppEntryWithLive]
  );

  // 刚收藏不足 5 分钟、未下载过且未暂停追踪的应用，首次发现更高同平台版本时静默校准基线，避免目录旧缓存误报「有新版本」
  useEffect(() => {
    const pendingCalibrations: Record<string, string> = {};
    let hasPending = false;
    for (const fav of favorites) {
      if (fav.type !== 'app') continue;
      const resolved = resolveAppEntryWithLive(fav);
      if (isNativeApp() && isPolarisSelfApp(resolved)) continue;
      const latestVer = resolved.latestVersion || resolved.channels[0]?.version;
      if (latestVer && shouldCalibrateFreshFavorite(fav, latestVer)) {
        pendingCalibrations[fav.canonicalId] = latestVer;
        hasPending = true;
      }
    }
    if (hasPending) {
      calibrateFreshFavorites(pendingCalibrations);
    }
  }, [favorites, resolveAppEntryWithLive]);

  const isFavUpdatable = useCallback(
    (fav: FavoriteRecord): boolean => {
      if (fav.type !== 'app' || fav.trackingPaused) return false;
      const resolved = resolveAppEntryWithLive(fav);
      const isNativePolarisSelf = isNativeApp() && isPolarisSelfApp(resolved);
      const tracked = isNativePolarisSelf ? APP_VERSION : getFavoriteTrackedVersion(fav);
      if (!tracked) return false;
      const latestVer = resolved.latestVersion || resolved.channels[0]?.version;
      if (!isNativePolarisSelf && shouldCalibrateFreshFavorite(fav, latestVer)) return false;
      return isVersionUpdatePending(tracked, latestVer, fav.ignoredVersion);
    },
    [resolveAppEntryWithLive]
  );

  const updatableFavorites = useMemo(
    () => favorites.filter((f) => isFavUpdatable(f)),
    [favorites, isFavUpdatable]
  );

  const updatableCount = updatableFavorites.length;

  useEffect(() => {
    const hasTracked = favorites.some(
      (f) =>
        f.type === 'app' &&
        !f.trackingPaused &&
        Boolean(
          getFavoriteTrackedVersion(f) ||
            (isNativeApp() && isPolarisSelfApp(resolveAppEntryWithLive(f)))
        )
    );
    const catalogLoaded = Object.keys(appCatalog).length > 0 || Object.keys(customCatalog).length > 0;
    if (hasTracked && !catalogLoaded && Object.keys(liveReleases).length === 0) return;
    try {
      localStorage.setItem('polaris:updatable-count:v1', String(updatableCount));
      const badgeEl = document.getElementById('polaris-fav-badge');
      const linkEl = document.getElementById('polaris-nav-favorites') as HTMLAnchorElement | null;
      if (badgeEl) badgeEl.classList.toggle('hidden', updatableCount <= 0);
      if (linkEl) {
        linkEl.setAttribute('href', '/favorites');
      }
    } catch {
      // ignore
    }
  }, [favorites, appCatalog, customCatalog, liveReleases, updatableCount, resolveAppEntryWithLive]);

  // 排序口径：可更新（pinned → pinnedAt → 更新时间倒序）→ 其他收藏（pinned → pinnedAt → 收藏时间倒序）
  const orderedFavorites = useMemo(() => {
    const matched = favorites.filter((item) => item.type !== 'docker');

    return [...matched].sort((a, b) => {
      const aUp = isFavUpdatable(a) ? 1 : 0;
      const bUp = isFavUpdatable(b) ? 1 : 0;
      if (aUp !== bUp) return bUp - aUp;

      const aPin = a.pinned ? 1 : 0;
      const bPin = b.pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      if (aPin && bPin) {
        const pDiff = String(b.pinnedAt || '').localeCompare(String(a.pinnedAt || ''));
        if (pDiff !== 0) return pDiff;
      }

      if (aUp && bUp) {
        const appA = a.type === 'app' ? resolveAppEntryWithLive(a) : null;
        const appB = b.type === 'app' ? resolveAppEntryWithLive(b) : null;
        const tA = appA?.versionDate || appA?.updatedAt || a.snapshot.updatedAt || a.savedAt || '';
        const tB = appB?.versionDate || appB?.updatedAt || b.snapshot.updatedAt || b.savedAt || '';
        const uDiff = String(tB).localeCompare(String(tA));
        if (uDiff !== 0) return uDiff;
      }

      return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
    });
  }, [favorites, isFavUpdatable, resolveAppEntryWithLive]);

  const copyText = useCallback(
    async (text: string, msg: string, opts?: { skipHaptic?: boolean }) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
        if (!opts?.skipHaptic) triggerHaptic('selection');
        showToast(msg);
      } catch {
        showToast(tRef.current('common.copiedManual'));
      }
    },
    [showToast]
  );

  const handleToggleAppFav = useCallback(
    (e: React.MouseEvent, app: AppEntry) => {
      e.stopPropagation();
      const saved = toggleFavorite({
        type: 'app',
        id: app.canonicalId,
        canonicalId: app.canonicalId,
        snapshot: buildAppFavoriteSnapshot(app)
      });
      if (saved === null) {
        showToast(tRef.current('common.storageFull'));
        return;
      }
      setPopId(app.canonicalId);
      triggerHaptic('light');
      setTimeout(() => setPopId((prev) => (prev === app.canonicalId ? null : prev)), 260);
      showToast(saved ? tRef.current('favorites.toastAdded') : tRef.current('apps.toast.favRemoved'));
    },
    [showToast]
  );

  const handleMarkAllInstalled = () => {
    const entries = updatableFavorites
      .map((fav) => {
        const latestVer = resolveLatestVersion(fav);
        return latestVer ? { canonicalId: fav.canonicalId, latestVersion: latestVer } : null;
      })
      .filter((x): x is { canonicalId: string; latestVersion: string } => x !== null);
    const updated = markAllFavoritesInstalled(entries);
    if (updated > 0) {
      triggerHaptic('medium');
      showToast(t('favorites.markedAllToast', { count: updated }));
    } else if (updated < 0) {
      showToast(t('common.storageWriteFailed'));
    }
  };

  const renderFavoriteItem = (fav: FavoriteRecord) => {
    if (fav.type === 'app') {
      const resolvedApp = resolveAppEntryWithLive(fav);
      const repoKey =
        extractGitHubRepoKey(resolvedApp.repoUrl) ||
        extractGitHubRepoKey(resolvedApp.channels[0]?.url) ||
        extractGitHubRepoKey(fav.snapshot.repoUrl) ||
        extractGitHubRepoKey(fav.snapshot.url);
      const live = repoKey ? liveReleases[repoKey] : undefined;
      const resolvedVer = resolvedApp.latestVersion || resolvedApp.channels[0]?.version;
      const matchedLiveNotes =
        live?.releaseBody &&
        live.latestVersion &&
        resolvedVer &&
        compareVersions(resolvedVer, live.latestVersion) === 'current'
          ? live.releaseBody
          : undefined;
      return (
        <AppCard
          key={fav.canonicalId}
          app={resolvedApp}
          prefs={prefs}
          siteConfig={siteConfig}
          favorites={favorites}
          showCategoryBadge
          showPinButton
          showDownloadedBanner
          liveReleaseNotes={matchedLiveNotes}
          isPopping={popId === resolvedApp.canonicalId}
          onToggleFavorite={handleToggleAppFav}
          onCopy={copyText}
          onToast={showToast}
        />
      );
    }

    const safeUrl = sanitizeHttpsUrl(fav.snapshot.url);
    const savedRel = formatRelativeTime(fav.savedAt, locale);
    return (
      <article
        key={fav.canonicalId}
        className="polaris-card border p-4 space-y-2 text-xs"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setReviewFav(fav)}
                className="text-sm font-semibold leading-snug text-left hover:underline underline-offset-4"
              >
                {fav.snapshot.title}
              </button>
              <span
                className="px-1.5 py-0.5 rounded-full border text-[10px]"
                style={{
                  backgroundColor: 'var(--polaris-surface)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-muted)'
                }}
              >
                {fav.type === 'feed' ? t('favorites.typeFeed') : t('favorites.typeSaved')}
              </span>
            </div>
            {(locale === 'en'
              ? fav.snapshot.summaryEn || fav.snapshot.summary
              : fav.snapshot.summary) && (
              <p className="leading-relaxed line-clamp-2" style={{ color: 'var(--polaris-muted)' }}>
                {locale === 'en'
                  ? fav.snapshot.summaryEn || fav.snapshot.summary
                  : fav.snapshot.summary}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label={t('favorites.removeAria', { name: fav.snapshot.title })}
            onClick={() => {
              if (removeFavorite(fav.type, fav.id)) {
                showToast(t('apps.toast.favRemoved'));
              } else {
                showToast(t('common.storageWriteFailed'));
              }
            }}
            className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center polaris-optical-btn polaris-btn-press"
            style={{ color: 'var(--polaris-muted)' }}
          >
            <Trash2 size={13} />
          </button>
        </div>

        <div
          className="flex items-center justify-between gap-2 pt-2 border-t text-[11px]"
          style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setReviewFav(fav)}
              className="underline underline-offset-4"
              style={{ color: 'var(--polaris-text)' }}
            >
              {t('favorites.reviewSnapshot')}
            </button>
            {safeUrl && (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 underline underline-offset-4"
                style={{ color: 'var(--polaris-text)' }}
              >
                <span>{t('favorites.originalLink')}</span>
                <ExternalLink size={10} />
              </a>
            )}
          </div>
          {savedRel && <span className="shrink-0 polaris-num">{savedRel}</span>}
        </div>
      </article>
    );
  };

  const renderUpdatableRow = (fav: FavoriteRecord) => {
    const resolvedApp = resolveAppEntryWithLive(fav);
    const repoKey =
      extractGitHubRepoKey(resolvedApp.repoUrl) ||
      extractGitHubRepoKey(resolvedApp.channels[0]?.url) ||
      extractGitHubRepoKey(fav.snapshot.repoUrl) ||
      extractGitHubRepoKey(fav.snapshot.url);
    const live = repoKey ? liveReleases[repoKey] : undefined;
    const resolvedVer = resolvedApp.latestVersion || resolvedApp.channels[0]?.version;
    const matchedLiveNotes =
      live?.releaseBody &&
      live.latestVersion &&
      resolvedVer &&
      compareVersions(resolvedVer, live.latestVersion) === 'current'
        ? live.releaseBody
        : undefined;
    return (
      <UpdatableAppRow
        key={fav.canonicalId}
        app={resolvedApp}
        favRecord={fav}
        prefs={prefs}
        siteConfig={siteConfig}
        liveReleaseNotes={matchedLiveNotes}
        onCopy={copyText}
        onToast={showToast}
      />
    );
  };

  const updatableSectionItems = useMemo(
    () => orderedFavorites.filter((item) => item.type === 'app' && isFavUpdatable(item)),
    [orderedFavorites, isFavUpdatable]
  );

  const regularSectionItems = useMemo(
    () => orderedFavorites.filter((item) => !(item.type === 'app' && isFavUpdatable(item))),
    [orderedFavorites, isFavUpdatable]
  );

  const totalFavoriteCount = orderedFavorites.length;
  const hasAnyFavorites = totalFavoriteCount > 0;

  return (
    <div className="space-y-3 pt-1">
      {!hasAnyFavorites ? (
        <section
          className="polaris-card border p-8 text-center space-y-3 text-xs mt-4"
          style={{ color: 'var(--polaris-muted)' }}
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--polaris-text)' }}>
              {t('favorites.emptyTitle')}
            </p>
            <p className="leading-relaxed">
              {t('favorites.emptyDesc')}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <a
              href="/"
              className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--polaris-primary-bg)',
                color: 'var(--polaris-primary-fg)'
              }}
            >
              {t('favorites.emptyCta')}
            </a>
            <button
              type="button"
              onClick={() => setBatchImportOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium polaris-optical-btn polaris-btn-press"
            >
              <Plus size={13} strokeWidth={1.75} />
              <span>{t('favorites.batchEmptyCta')}</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* 单行克制标题栏：左侧仅保留「收藏」，右侧保留轻量「导入」与「刷新」按钮 */}
          <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
            <h1
              className="text-[18px] font-bold tracking-tight leading-none shrink-0"
              style={{ color: 'var(--polaris-text)' }}
            >
              {t('favorites.title')}
            </h1>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-label={t('personalSource.title')}
                onClick={() => {
                  triggerHaptic('selection');
                  setPersonalSourceOpen(true);
                }}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 h-8 rounded-full text-xs font-medium polaris-wallet-glass-btn polaris-btn-press"
              >
                <Rss size={12} strokeWidth={1.85} />
                <span>{t('favorites.personalSourceTrigger')}</span>
              </button>

              <button
                type="button"
                aria-label={t('favorites.batchTitle')}
                onClick={() => setBatchImportOpen(true)}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 h-8 rounded-full text-xs font-medium polaris-wallet-glass-btn polaris-btn-press"
              >
                <Plus size={13} strokeWidth={1.75} />
                <span>{t('favorites.batchTrigger')}</span>
              </button>

              <button
                type="button"
                aria-label={t('favorites.refreshAria')}
                aria-busy={checkingLive}
                title={
                  checkingLive
                    ? t('favorites.refreshTitleBusy')
                    : liveCheckedAt
                      ? t('favorites.refreshTitleLast', {
                          time: formatRelativeTime(new Date(liveCheckedAt).toISOString(), locale)
                        })
                      : t('favorites.refreshTitleDefault')
                }
                disabled={checkingLive}
                onClick={() => void runLiveCheck(true)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-medium polaris-wallet-glass-btn polaris-btn-press disabled:opacity-60"
              >
                <RefreshCw size={13} strokeWidth={1.75} className={checkingLive ? 'animate-spin' : ''} />
                <span>{checkingLive ? t('favorites.refreshing') : t('favorites.refresh')}</span>
              </button>
            </div>
          </div>

          {/* 双密度收藏列表：顶部紧凑分组「有新版本 · N」+ 下方完整卡片「其他收藏 · N」 */}
          <section className="space-y-4">
            {updatableSectionItems.length > 0 ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <h2
                      className="text-xs font-semibold polaris-num"
                      style={{ color: 'var(--polaris-gold)' }}
                    >
                      {t('favorites.updatableHeading', { count: updatableSectionItems.length })}
                    </h2>
                    <button
                      type="button"
                      onClick={handleMarkAllInstalled}
                      className="shrink-0 px-2 py-0.5 text-[11px] font-medium hover:opacity-80 polaris-btn-press"
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      {t('favorites.markAllInstalled')}
                    </button>
                  </div>
                  <div className="polaris-updatable-group lg:grid lg:grid-cols-2 lg:gap-3 lg:items-start">
                    {updatableSectionItems.map(renderUpdatableRow)}
                  </div>
                </div>

                {regularSectionItems.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="px-0.5">
                      <h2
                        className="text-xs font-medium polaris-num"
                        style={{ color: 'var(--polaris-muted)' }}
                      >
                        {t('favorites.otherHeading', { count: regularSectionItems.length })}
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                      {regularSectionItems.map(renderFavoriteItem)}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                {orderedFavorites.map(renderFavoriteItem)}
              </div>
            )}
          </section>
        </>
      )}

      {personalSourceOpen && (
        <PersonalAltSourceSheet
          favorites={favorites}
          appCatalog={appCatalog}
          customCatalog={customCatalog}
          liveReleases={liveReleases}
          siteConfig={siteConfig}
          onCopy={copyText}
          onToast={showToast}
          onClose={() => setPersonalSourceOpen(false)}
        />
      )}

      {batchImportOpen && (
        <BatchGitHubImportModal
          appCatalog={appCatalog}
          onImported={(count) => {
            syncLocal();
            if (count > 0) {
              showToast(t('favorites.batchToastImported', { count }));
            }
          }}
          onClose={() => setBatchImportOpen(false)}
        />
      )}

      {reviewFav && (
        <Suspense fallback={null}>
          <ReviewFavoriteModal
            fav={reviewFav}
            latestHref={
              appCatalog[reviewFav.canonicalId]
                ? `/?app=${encodeURIComponent(reviewFav.canonicalId)}`
                : undefined
            }
            onClose={() => setReviewFav(null)}
          />
        </Suspense>
      )}

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[110] polaris-glass px-4 py-2 max-w-[calc(100vw-2rem)] rounded-2xl text-xs text-center leading-snug font-medium border"
          style={{ borderColor: 'var(--polaris-gold-border)', color: 'var(--polaris-text)' }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
