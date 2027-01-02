import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, ChevronUp, ExternalLink, Search, X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import AppCard from '@/components/apps/AppCard';
import CollectionGrid from '@/components/apps/CollectionGrid';
import {
  CUSTOM_SOURCE_CACHE_UPDATED_EVENT,
  hydrateCustomSourceCache,
  readCustomSourceCache,
  type CachedCustomSourceData
} from '@/lib/customSourceCache';
import {
  fetchCollectionsConfig,
  fetchIosApps,
  fetchSiteConfig,
  orderCollectionsForLocale
} from '@/lib/data';
import { t as translateGlobal, useLocale } from '@/lib/i18n';
import {
  extractGitHubRepoKey,
  getCachedLiveReleases,
  overlayLiveReleaseOnApp,
  type LiveReleaseInfo
} from '@/lib/githubReleases';
import {
  dedupeLocalSearchGroups,
  fetchGitHubRepoRelease,
  getAppEntityDedupKey,
  getGitHubHitAuxBadge,
  isGitHubHitFolded,
  githubHitToAppEntry,
  pickBestLocalRepoIcon,
  searchGitHubRepos,
  type GitHubRepoHit
} from '@/lib/githubSearch';
import { compareVersions } from '@/lib/mirror';
import { toNativeRouteUrl, triggerHaptic } from '@/lib/native';
import { expandQuerySynonyms, scoreLocalAppMatch } from '@/lib/searchSynonyms';
import {
  STORAGE_CHANGE_EVENT,
  addSearchHistory,
  buildAppFavoriteSnapshot,
  clearSearchHistory,
  getCustomSources,
  getDefaultPrefs,
  getFavorites,
  getPrefs,
  getSearchHistory,
  toggleFavorite
} from '@/lib/storage';
import { sanitizeAvatarSrc, sanitizeHttpsUrl, sanitizeSourceUrl } from '@/lib/url';
import type {
  AppCategory,
  AppCollection,
  AppEntry,
  CollectionsConfig,
  CustomSource,
  FavoriteRecord,
  ResolvedLocale,
  SiteConfig,
  UserPrefs
} from '@/types/contract';

declare global {
  interface Window {
    __polarisOpenSearch?: (opts?: { initialQuery?: string }) => void;
    __polarisPendingOpenSearch?: boolean;
  }
}

type SearchScope = 'local' | 'github';

const LOCAL_GROUP_PREVIEW_LIMIT = 5;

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
  const ghRepoMatch = safeUrl.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i
  );
  const repoUrl =
    sanitizeHttpsUrl(fav.snapshot.repoUrl) ||
    (ghRepoMatch ? `https://github.com/${ghRepoMatch[1]}/${ghRepoMatch[2]}` : undefined);
  const owner = fav.snapshot.author || ghRepoMatch?.[1];
  const iconUrl =
    sanitizeAvatarSrc(fav.snapshot.iconUrl) ||
    (owner && repoUrl?.includes('github.com')
      ? `https://github.com/${owner}.png?size=80`
      : undefined);
  const resolvedVer = fav.snapshot.version || fav.downloadedVersion;
  const resolvedUpdatedAt = fav.snapshot.updatedAt || fav.downloadedAt || fav.savedAt;

  return {
    canonicalId: fav.canonicalId,
    platform: fav.canonicalId.startsWith('android:') ? 'android' : 'ios',
    name: fav.snapshot.title,
    ...(owner ? { author: owner } : {}),
    ...(repoUrl ? { repoUrl } : {}),
    ...(iconUrl ? { iconUrl } : {}),
    summary: fav.snapshot.summary || translateGlobal('card.fallbackFavSummary', undefined, locale),
    ...(fav.snapshot.summaryEn ? { summaryEn: fav.snapshot.summaryEn } : {}),
    category: isValidAppCategory(fav.snapshot.category) ? fav.snapshot.category : 'other',
    featured: false,
    isOfficial:
      typeof fav.snapshot.isOfficial === 'boolean' ? fav.snapshot.isOfficial : Boolean(repoUrl),
    ...(typeof fav.snapshot.stars === 'number' && fav.snapshot.stars > 0
      ? { stars: fav.snapshot.stars }
      : {}),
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

export default function GlobalSearchModal() {
  const { locale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [searchScope, setSearchScope] = useState<SearchScope>('local');
  const [expandedGroups, setExpandedGroups] = useState<{
    fav: boolean;
    custom: boolean;
    catalog: boolean;
  }>({ fav: false, custom: false, catalog: false });
  const [prefs, setPrefs] = useState<UserPrefs>(() => getDefaultPrefs());
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [favorites, setFavorites] = useState<FavoriteRecord[]>([]);
  const [customSources, setCustomSources] = useState<CustomSource[]>([]);
  const [sourceCache, setSourceCache] = useState<Record<string, CachedCustomSourceData>>({});
  const [iosApps, setIosApps] = useState<AppEntry[]>([]);
  const [collectionsConfig, setCollectionsConfig] = useState<CollectionsConfig | null>(null);
  const [liveReleases, setLiveReleases] = useState<Record<string, LiveReleaseInfo>>({});
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [popId, setPopId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showLowRelGh, setShowLowRelGh] = useState(false);
  const [ghState, setGhState] = useState<{
    loading: boolean;
    query: string;
    items: GitHubRepoHit[];
    fromCache?: boolean;
    errorMsg?: string;
    fallbackUrl?: string;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const ghReqIdRef = useRef(0);
  const inspectingGhIdsRef = useRef<Set<string>>(new Set());
  const loadingCatalogRef = useRef(false);

  const syncLocal = useCallback(() => {
    setPrefs(getPrefs());
    setFavorites(getFavorites());
    setCustomSources(getCustomSources().filter((s) => (s.platform || 'ios') === 'ios'));
    setSourceCache(readCustomSourceCache());
    setLiveReleases(getCachedLiveReleases());
    setSearchHistory(getSearchHistory());
  }, []);

  const ensureCatalogsLoaded = useCallback(async () => {
    if (catalogLoaded || loadingCatalogRef.current) return;
    loadingCatalogRef.current = true;
    setCatalogLoading(true);
    try {
      const [cfg, iosRes, colsRes] = await Promise.all([
        fetchSiteConfig().catch(() => null),
        fetchIosApps(false).catch(() => null),
        fetchCollectionsConfig(false).catch(() => null)
      ]);
      if (cfg) setSiteConfig(cfg);
      if (iosRes?.items) setIosApps(iosRes.items);
      if (colsRes) setCollectionsConfig(colsRes);
      if (iosRes && iosRes.items.length > 0) {
        setCatalogLoaded(true);
      }
    } finally {
      loadingCatalogRef.current = false;
      setCatalogLoading(false);
    }
  }, [catalogLoaded]);

  const resetLocalExpansion = useCallback(() => {
    setExpandedGroups({ fav: false, custom: false, catalog: false });
  }, []);

  const closeModal = useCallback(() => {
    ghReqIdRef.current += 1;
    inspectingGhIdsRef.current.clear();
    setOpen(false);
    setSearchScope('local');
    setGhState(null);
    setShowLowRelGh(false);
    resetLocalExpansion();
  }, [resetLocalExpansion]);

  const handleSelectCollection = useCallback(
    (col: AppCollection) => {
      closeModal();
      const path = typeof window !== 'undefined' ? window.location.pathname : '/';
      const isHome = path === '/' || path === '/index.html';
      if (isHome) {
        window.dispatchEvent(
          new CustomEvent('polaris:select-collection', {
            detail: { collectionId: col.id }
          })
        );
      } else {
        window.location.href = toNativeRouteUrl(`/?collection=${encodeURIComponent(col.id)}`);
      }
    },
    [closeModal]
  );

  const openModalSync = useCallback(
    (opts?: { initialQuery?: string }) => {
      syncLocal();
      inspectingGhIdsRef.current.clear();
      flushSync(() => {
        if (typeof opts?.initialQuery === 'string') {
          setQuery(opts.initialQuery);
        }
        setSearchScope('local');
        setGhState(null);
        setShowLowRelGh(false);
        resetLocalExpansion();
        setOpen(true);
      });
      inputRef.current?.focus();
      void hydrateCustomSourceCache();
      void ensureCatalogsLoaded();
    },
    [syncLocal, ensureCatalogsLoaded, resetLocalExpansion]
  );

  useEffect(() => {
    syncLocal();
    void hydrateCustomSourceCache();
    const onChange = () => syncLocal();
    const onOpenEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ initialQuery?: string }>).detail;
      openModalSync(detail);
    };
    const onEsc = () => {
      setOpen((prev) => {
        if (!prev) return prev;
        ghReqIdRef.current += 1;
        inspectingGhIdsRef.current.clear();
        setSearchScope('local');
        setGhState(null);
        setShowLowRelGh(false);
        resetLocalExpansion();
        return false;
      });
    };

    window.__polarisOpenSearch = openModalSync;
    if (window.__polarisPendingOpenSearch) {
      delete window.__polarisPendingOpenSearch;
      openModalSync();
    }
    window.addEventListener(STORAGE_CHANGE_EVENT, onChange);
    window.addEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onChange);
    window.addEventListener('storage', onChange);
    window.addEventListener('polaris:open-search', onOpenEvent);
    window.addEventListener('polaris:escape', onEsc);

    const triggerBtn = document.getElementById('polaris-global-search-trigger');
    const onTriggerClick = () => {
      triggerHaptic('selection');
      openModalSync();
    };
    triggerBtn?.addEventListener('click', onTriggerClick);

    return () => {
      if (window.__polarisOpenSearch === openModalSync) {
        delete window.__polarisOpenSearch;
      }
      window.removeEventListener(STORAGE_CHANGE_EVENT, onChange);
      window.removeEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onChange);
      window.removeEventListener('storage', onChange);
      window.removeEventListener('polaris:open-search', onOpenEvent);
      window.removeEventListener('polaris:escape', onEsc);
      triggerBtn?.removeEventListener('click', onTriggerClick);
    };
  }, [syncLocal, openModalSync, resetLocalExpansion]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const copyText = useCallback(
    async (text: string, msg: string, opts?: { skipHaptic?: boolean }) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
        if (!opts?.skipHaptic) triggerHaptic('selection');
        setToastMsg(msg);
      } catch {
        setToastMsg(tRef.current('common.copiedManual'));
      }
    },
    []
  );

  const handleToggleFav = useCallback((e: React.MouseEvent, app: AppEntry) => {
    e.stopPropagation();
    const saved = toggleFavorite({
      type: 'app',
      id: app.canonicalId,
      canonicalId: app.canonicalId,
      snapshot: buildAppFavoriteSnapshot(app)
    });
    if (saved === null) {
      setToastMsg(tRef.current('common.storageFull'));
      return;
    }
    triggerHaptic('light');
    setPopId(app.canonicalId);
    setTimeout(() => setPopId((prev) => (prev === app.canonicalId ? null : prev)), 260);
    setToastMsg(saved ? tRef.current('apps.toast.favAdded') : tRef.current('apps.toast.favRemoved'));
  }, []);

  const recordSearchHistory = useCallback((raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setSearchHistory(addSearchHistory(trimmed));
  }, []);

  const handleClearSearchHistory = useCallback(() => {
    triggerHaptic('selection');
    clearSearchHistory();
    setSearchHistory([]);
  }, []);

  const handleGitHubSearch = useCallback(
    async (overrideQuery?: string) => {
      const q = (overrideQuery ?? query).trim();
      if (!q) return;
      recordSearchHistory(q);
      const reqId = ++ghReqIdRef.current;
      inspectingGhIdsRef.current.clear();
      setSearchScope((prev) => {
        if (prev !== 'github') triggerHaptic('selection');
        return 'github';
      });
      setShowLowRelGh(false);
      setGhState({ loading: true, query: q, items: [] });
      const res = await searchGitHubRepos(q, 'ios');
      if (reqId !== ghReqIdRef.current) return;
      if (res.ok) {
        setGhState({
          loading: false,
          query: q,
          items: res.items,
          fromCache: res.fromCache
        });
        return;
      }
      setGhState({
        loading: false,
        query: q,
        items: [],
        errorMsg: res.message,
        fallbackUrl: res.fallbackUrl
      });
    },
    [query, recordSearchHistory]
  );

  const handleSelectHistoryTerm = useCallback(
    (term: string) => {
      triggerHaptic('selection');
      setQuery(term);
      resetLocalExpansion();
      recordSearchHistory(term);
      if (searchScope === 'github') {
        void handleGitHubSearch(term);
      }
    },
    [handleGitHubSearch, recordSearchHistory, resetLocalExpansion, searchScope]
  );

  const handleInspectGhHit = useCallback(
    (hit: GitHubRepoHit) => {
      const flightKey = `ios:${hit.id}`;
      if (hit.inspected || inspectingGhIdsRef.current.has(flightKey)) return;
      const reqId = ghReqIdRef.current;
      inspectingGhIdsRef.current.add(flightKey);
      void fetchGitHubRepoRelease(hit.fullName, 'ios')
        .then((rel) => {
          if (reqId !== ghReqIdRef.current || !rel.inspected) return;
          setGhState((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              items: prev.items.map((item) => {
                if (item.id !== hit.id) return item;
                return {
                  ...item,
                  inspected: true,
                  hasIpa: rel.hasIpa,
                  hasApk: rel.hasApk,
                  releaseUrl: rel.releaseUrl || item.releaseUrl,
                  releaseAssetUrl: rel.releaseAssetUrl || item.releaseAssetUrl,
                  assetSize: rel.assetSize ?? item.assetSize,
                  releasePublishedAt: rel.publishedAt || item.releasePublishedAt,
                  releaseNotes: rel.releaseNotes || item.releaseNotes,
                  latestVersion: rel.latestVersion || item.latestVersion,
                  assetKind: rel.matched ? 'ipa' : item.assetKind,
                  isLowRelevance: rel.matched ? false : true
                };
              })
            };
          });
        })
        .finally(() => {
          inspectingGhIdsRef.current.delete(flightKey);
        });
    },
    []
  );

  const trimmedQuery = query.trim().toLowerCase();

  const catalogMap = useMemo(() => {
    const map: Record<string, AppEntry> = {};
    for (const app of iosApps) map[app.canonicalId] = app;
    return map;
  }, [iosApps]);

  const customAppMap = useMemo(() => {
    const map: Record<string, AppEntry> = {};
    for (const src of customSources) {
      const entry = sourceCache[src.id];
      if (!entry || !Array.isArray(entry.apps)) continue;
      for (const app of entry.apps) {
        if (app?.canonicalId && !map[app.canonicalId]) {
          map[app.canonicalId] = app;
        }
      }
    }
    return map;
  }, [customSources, sourceCache]);

  const localRepoMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        icons: Array<string | undefined>;
        isOfficial?: boolean;
        canonicalId?: string;
        platform?: AppEntry['platform'];
        telegramUrl?: string;
      }
    >();
    const addCandidate = (
      repoKey: string | null,
      info: {
        iconUrl?: string;
        isOfficial?: boolean;
        canonicalId?: string;
        platform?: AppEntry['platform'];
        telegramUrl?: string;
        preferCanonical?: boolean;
      }
    ) => {
      if (!repoKey) return;
      const existing = map.get(repoKey) || { icons: [] };
      if (info.iconUrl) existing.icons.push(info.iconUrl);
      if (info.isOfficial && !existing.isOfficial) existing.isOfficial = true;
      if (info.telegramUrl && !existing.telegramUrl) existing.telegramUrl = info.telegramUrl;
      if (
        info.canonicalId &&
        (!existing.canonicalId || info.preferCanonical)
      ) {
        existing.canonicalId = info.canonicalId;
        existing.platform = info.platform;
      }
      map.set(repoKey, existing);
    };

    for (const app of iosApps) {
      const rk =
        extractGitHubRepoKey(app.repoUrl) ||
        extractGitHubRepoKey(app.channels[0]?.url) ||
        extractGitHubRepoKey(app.channels[0]?.releaseUrl);
      addCandidate(rk, {
        iconUrl: app.iconUrl,
        isOfficial: app.isOfficial,
        canonicalId: app.canonicalId,
        platform: app.platform,
        telegramUrl: app.telegramUrl,
        preferCanonical: true
      });
    }

    for (const src of customSources) {
      const entry = sourceCache[src.id];
      for (const app of entry?.apps || []) {
        const rk =
          extractGitHubRepoKey(app.repoUrl) ||
          extractGitHubRepoKey(app.channels[0]?.url) ||
          extractGitHubRepoKey(app.channels[0]?.releaseUrl);
        addCandidate(rk, {
          iconUrl: app.iconUrl,
          isOfficial: app.isOfficial,
          canonicalId: app.canonicalId,
          platform: app.platform,
          telegramUrl: app.telegramUrl
        });
      }
    }

    for (const fav of favorites) {
      if (fav.type !== 'app') continue;
      const rk =
        extractGitHubRepoKey(fav.snapshot.repoUrl) || extractGitHubRepoKey(fav.snapshot.url);
      addCandidate(rk, {
        iconUrl: fav.snapshot.iconUrl,
        isOfficial: fav.snapshot.isOfficial,
        canonicalId: fav.canonicalId,
        platform: fav.canonicalId.startsWith('android:') ? 'android' : 'ios',
        telegramUrl: fav.snapshot.telegramUrl
      });
    }

    const resolved = new Map<
      string,
      {
        iconUrl?: string;
        isOfficial?: boolean;
        canonicalId?: string;
        platform?: AppEntry['platform'];
        telegramUrl?: string;
      }
    >();
    for (const [rk, val] of map.entries()) {
      resolved.set(rk, {
        iconUrl: pickBestLocalRepoIcon(val.icons),
        isOfficial: val.isOfficial,
        canonicalId: val.canonicalId,
        platform: val.platform,
        telegramUrl: val.telegramUrl
      });
    }
    return resolved;
  }, [iosApps, customSources, sourceCache, favorites]);

  const expandedQuery = useMemo(() => expandQuerySynonyms(trimmedQuery), [trimmedQuery]);

  const rawFavoriteMatches = useMemo(() => {
    if (!expandedQuery.query) return [];
    const matched: Array<{
      fav: FavoriteRecord;
      app: AppEntry;
      repoKey: string | null;
      dedupKey: string;
      score: number;
    }> = [];
    for (const fav of favorites) {
      if (fav.type !== 'app') continue;
      const base =
        catalogMap[fav.canonicalId] ||
        customAppMap[fav.canonicalId] ||
        (fav.snapshot.targetId
          ? catalogMap[fav.snapshot.targetId] || customAppMap[fav.snapshot.targetId]
          : undefined) ||
        buildFallbackAppEntry(fav, locale);
      const score = scoreLocalAppMatch(
        {
          name: [fav.snapshot.title, base.name].filter(Boolean).join(' '),
          author: [fav.snapshot.author, base.author].filter(Boolean).join(' '),
          bundleId: base.bundleId,
          summary: [fav.snapshot.summary, fav.snapshot.summaryEn, base.summary, base.summaryEn]
            .filter(Boolean)
            .join(' ')
        },
        expandedQuery
      );
      if (score <= 0) continue;
      const repoKey =
        extractGitHubRepoKey(base.repoUrl) ||
        extractGitHubRepoKey(base.channels[0]?.url) ||
        extractGitHubRepoKey(fav.snapshot.repoUrl) ||
        extractGitHubRepoKey(fav.snapshot.url);
      const live = repoKey ? liveReleases[repoKey] : undefined;
      let resolved = overlayLiveReleaseOnApp(base, live);
      const localIcon = repoKey ? localRepoMetaMap.get(repoKey)?.iconUrl : undefined;
      if (localIcon) {
        resolved = { ...resolved, iconUrl: localIcon };
      }
      const dedupKey = getAppEntityDedupKey(resolved, [
        fav.snapshot.repoUrl,
        fav.snapshot.url
      ]);
      matched.push({ fav, app: resolved, repoKey, dedupKey, score });
    }
    matched.sort((a, b) => b.score - a.score);
    return matched;
  }, [expandedQuery, favorites, catalogMap, customAppMap, liveReleases, localRepoMetaMap, locale]);

  const rawCustomSourceMatches = useMemo(() => {
    if (!expandedQuery.query) return [];
    const results: Array<{
      key: string;
      app: AppEntry;
      sourceName: string;
      dedupKey: string;
      score: number;
    }> = [];
    for (const src of customSources) {
      const entry = sourceCache[src.id];
      const srcName = entry?.sourceName || src.name;
      for (const app of entry?.apps || []) {
        const score = scoreLocalAppMatch(
          {
            name: app.name,
            author: app.author,
            bundleId: app.bundleId,
            summary: [app.summary, app.summaryEn].filter(Boolean).join(' '),
            extra: srcName
          },
          expandedQuery
        );
        if (score > 0) {
          results.push({
            key: `${src.id}:${app.canonicalId}`,
            app,
            sourceName: srcName,
            dedupKey: getAppEntityDedupKey(app),
            score
          });
        }
      }
    }
    results.sort((a, b) => b.score - a.score);
    return results;
  }, [expandedQuery, customSources, sourceCache]);

  const rawCatalogMatches = useMemo(() => {
    if (!expandedQuery.query) return [];
    const scored: Array<{ app: AppEntry; score: number }> = [];
    for (const app of iosApps) {
      const score = scoreLocalAppMatch(
        {
          name: app.name,
          author: app.author,
          bundleId: app.bundleId,
          summary: [app.summary, app.summaryEn].filter(Boolean).join(' ')
        },
        expandedQuery
      );
      if (score > 0) {
        scored.push({ app, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((item) => item.app);
  }, [expandedQuery, iosApps]);

  const {
    favorites: favoriteMatches,
    catalog: catalogMatches,
    customSources: customSourceMatches
  } = useMemo(
    () =>
      dedupeLocalSearchGroups(
        {
          favorites: rawFavoriteMatches,
          catalog: rawCatalogMatches,
          customSources: rawCustomSourceMatches
        },
        {
          favorite: (item) => item.dedupKey,
          catalog: (app) => getAppEntityDedupKey(app),
          customSource: (entry) => entry.dedupKey
        }
      ),
    [rawFavoriteMatches, rawCatalogMatches, rawCustomSourceMatches]
  );

  const localTotalCount =
    favoriteMatches.length + customSourceMatches.length + catalogMatches.length;
  const hasLocalResults = localTotalCount > 0;
  const ghActiveCount =
    ghState && !ghState.loading && ghState.query === query.trim() ? ghState.items.length : null;

  if (!open) return null;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('search.dialogAria')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
        className="fixed inset-0 z-[100] flex flex-col"
        style={{ backgroundColor: 'var(--polaris-bg)' }}
      >
        {/* 顶部液态玻璃搜索栏（仅固定头层使用 backdrop-filter，保证列表 120Hz 滚动） */}
        <div
          className="polaris-glass shrink-0 border-b px-4 pb-2.5"
          style={{
            borderColor: 'var(--polaris-glass-border)',
            paddingTop: 'calc(0.75rem + env(safe-area-inset-top))'
          }}
        >
          <div className="mx-auto w-full max-w-[480px] lg:max-w-[880px] space-y-2">
            <div className="flex items-center gap-2.5">
              <form
                className="relative flex-1 min-w-0"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleGitHubSearch();
                }}
              >
                <Search
                  size={16}
                  strokeWidth={2}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--polaris-muted)' }}
                />
                <input
                  ref={inputRef}
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  value={query}
                  onChange={(e) => {
                    const next = e.target.value;
                    setQuery(next);
                    resetLocalExpansion();
                    if (!next.trim()) {
                      ghReqIdRef.current += 1;
                      inspectingGhIdsRef.current.clear();
                      setSearchScope('local');
                      setGhState(null);
                      setShowLowRelGh(false);
                    }
                  }}
                  placeholder={t('search.placeholder')}
                  className="w-full h-10 pl-10 pr-9 rounded-2xl border text-[16px] lg:text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--polaris-card)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-text)'
                  }}
                />
                {query && (
                  <button
                    type="button"
                    aria-label={t('search.clearAria')}
                    onClick={() => {
                      ghReqIdRef.current += 1;
                      inspectingGhIdsRef.current.clear();
                      setQuery('');
                      setSearchScope('local');
                      setGhState(null);
                      setShowLowRelGh(false);
                      resetLocalExpansion();
                      inputRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full inline-flex items-center justify-center polaris-btn-press"
                    style={{
                      backgroundColor: 'var(--polaris-pill)',
                      color: 'var(--polaris-muted)'
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </form>

              <button
                type="button"
                onClick={closeModal}
                className="shrink-0 px-2 py-2 text-sm font-medium whitespace-nowrap polaris-btn-press"
                style={{ color: 'var(--polaris-text)' }}
              >
                {t('common.cancel')}
              </button>
            </div>

            {/* 轻量作用域切换栏：本地 | GitHub */}
            <div
              role="tablist"
              aria-label={t('search.scopeAria')}
              className="grid grid-cols-2 p-0.5 rounded-xl border"
              style={{
                backgroundColor: 'var(--polaris-segment-track-bg)',
                borderColor: 'var(--polaris-border)'
              }}
            >
              {(
                [
                  {
                    id: 'local' as const,
                    label: t('search.scopeLocal'),
                    count: trimmedQuery ? localTotalCount : null
                  },
                  {
                    id: 'github' as const,
                    label: t('search.scopeGithub'),
                    count: ghActiveCount
                  }
                ]
              ).map((tab) => {
                const active = searchScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (searchScope === tab.id) return;
                      triggerHaptic('selection');
                      setSearchScope(tab.id);
                    }}
                    className="h-8 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all polaris-btn-press polaris-num"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--polaris-segment-active-bg)',
                            color: 'var(--polaris-segment-active-fg)',
                            boxShadow: 'var(--polaris-segment-active-shadow)'
                          }
                        : { color: 'var(--polaris-muted)' }
                    }
                  >
                    <span>{tab.label}</span>
                    {tab.count !== null && tab.count > 0 && (
                      <span
                        className="text-[11px] font-medium"
                        style={{
                          color: active ? 'var(--polaris-segment-active-sub)' : 'var(--polaris-muted)'
                        }}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 可滚动聚合结果区 */}
        <div
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-4"
          style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto w-full max-w-[480px] lg:max-w-[880px] space-y-5">
            {searchScope === 'local' && !trimmedQuery && !ghState && (() => {
              const activePlatformCollections = orderCollectionsForLocale(
                collectionsConfig?.ios || [],
                locale
              );
              return (
                <div className="space-y-4">
                  {searchHistory.length > 0 && (
                    <section className="space-y-2">
                      <div className="flex items-center justify-between px-0.5 text-xs">
                        <h2 className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                          {t('search.recentTitle')}
                        </h2>
                        <button
                          type="button"
                          onClick={handleClearSearchHistory}
                          className="text-[11px] font-medium transition-opacity hover:opacity-80 polaris-btn-press"
                          style={{ color: 'var(--polaris-muted)' }}
                        >
                          {t('search.recentClear')}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {searchHistory.map((term) => (
                          <button
                            key={term.toLowerCase()}
                            type="button"
                            onClick={() => handleSelectHistoryTerm(term)}
                            className="max-w-full truncate px-3 py-1.5 rounded-xl border text-xs font-medium polaris-btn-press"
                            style={{
                              backgroundColor: 'var(--polaris-card)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-text)'
                            }}
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {activePlatformCollections.length > 0 && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between px-0.5 text-xs">
                        <h2 className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                          {t('apps.collections.title')}
                        </h2>
                        <span className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          {t('apps.collections.featuredLabel', { platform: 'iOS' })}
                        </span>
                      </div>
                      <CollectionGrid
                        collections={activePlatformCollections}
                        apps={iosApps}
                        onSelect={handleSelectCollection}
                      />
                    </section>
                  )}
                  <p
                    className={`text-center text-xs ${
                      activePlatformCollections.length > 0 ? 'pt-1 pb-2' : 'py-12'
                    }`}
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    {t('search.emptyHint')}
                  </p>
                </div>
              );
            })()}

            {/* 本地作用域视图 */}
            {searchScope === 'local' && trimmedQuery && (
              <div
                className="space-y-5"
                onClickCapture={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('article, [data-nested-app-card]')) {
                    recordSearchHistory(query);
                  }
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                    {catalogLoading && !hasLocalResults
                      ? t('search.loadingCatalog')
                      : hasLocalResults
                        ? t('search.localFoundHint', { count: localTotalCount })
                        : t('search.localPressEnterHint')}
                  </span>
                  <button
                    type="button"
                    disabled={ghState?.loading}
                    onClick={() => void handleGitHubSearch()}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold polaris-btn-press disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--polaris-primary-bg)',
                      color: 'var(--polaris-primary-fg)'
                    }}
                  >
                    <Search size={12} />
                    <span>{ghState?.loading ? t('search.searching') : t('search.searchGithubBtn')}</span>
                  </button>
                </div>

                {/* 分组 1：收藏 */}
                {favoriteMatches.length > 0 && (() => {
                  const visible = expandedGroups.fav
                    ? favoriteMatches
                    : favoriteMatches.slice(0, LOCAL_GROUP_PREVIEW_LIMIT);
                  const remaining = favoriteMatches.length - visible.length;
                  return (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between px-0.5 text-xs">
                        <h2 className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                          {t('favorites.title')}
                        </h2>
                        <span className="polaris-num" style={{ color: 'var(--polaris-muted)' }}>
                          {t('search.itemCount', { count: favoriteMatches.length })}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                        {visible.map(({ fav, app, repoKey }) => {
                          const live = repoKey ? liveReleases[repoKey] : undefined;
                          const appVer = app.latestVersion || app.channels[0]?.version;
                          const matchedLiveNotes =
                            live?.releaseBody &&
                            live.latestVersion &&
                            appVer &&
                            compareVersions(appVer, live.latestVersion) === 'current'
                              ? live.releaseBody
                              : undefined;
                          return (
                            <AppCard
                              key={`fav:${fav.canonicalId}`}
                              app={app}
                              prefs={prefs}
                              siteConfig={siteConfig}
                              favorites={favorites}
                              showCategoryBadge
                              showPlatformBadge
                              showDownloadedBanner
                              liveReleaseNotes={matchedLiveNotes}
                              isPopping={popId === app.canonicalId}
                              onToggleFavorite={handleToggleFav}
                              onCopy={copyText}
                              onToast={setToastMsg}
                            />
                          );
                        })}
                      </div>
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedGroups((prev) => ({ ...prev, fav: true }))}
                          className="w-full py-2 rounded-2xl border text-xs font-medium polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-card)',
                            borderColor: 'var(--polaris-border)',
                            color: 'var(--polaris-muted)'
                          }}
                        >
                          {t('search.expandMore', { count: remaining })}
                        </button>
                      )}
                    </section>
                  );
                })()}

                {/* 分组 2：开源库 */}
                {catalogMatches.length > 0 && (() => {
                  const visible = expandedGroups.catalog
                    ? catalogMatches
                    : catalogMatches.slice(0, LOCAL_GROUP_PREVIEW_LIMIT);
                  const remaining = catalogMatches.length - visible.length;
                  return (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between px-0.5 text-xs">
                        <h2 className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                          {t('apps.tab.catalog')}
                        </h2>
                        <span className="polaris-num" style={{ color: 'var(--polaris-muted)' }}>
                          {t('search.itemCount', { count: catalogMatches.length })}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                        {visible.map((app) => (
                          <AppCard
                            key={`cat:${app.canonicalId}`}
                            app={app}
                            prefs={prefs}
                            siteConfig={siteConfig}
                            favorites={favorites}
                            showCategoryBadge
                            showPlatformBadge
                            isPopping={popId === app.canonicalId}
                            onToggleFavorite={handleToggleFav}
                            onCopy={copyText}
                            onToast={setToastMsg}
                          />
                        ))}
                      </div>
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedGroups((prev) => ({ ...prev, catalog: true }))}
                          className="w-full py-2 rounded-2xl border text-xs font-medium polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-card)',
                            borderColor: 'var(--polaris-border)',
                            color: 'var(--polaris-muted)'
                          }}
                        >
                          {t('search.expandMore', { count: remaining })}
                        </button>
                      )}
                    </section>
                  );
                })()}

                {/* 分组 3：已订软件源 */}
                {customSourceMatches.length > 0 && (() => {
                  const visible = expandedGroups.custom
                    ? customSourceMatches
                    : customSourceMatches.slice(0, LOCAL_GROUP_PREVIEW_LIMIT);
                  const remaining = customSourceMatches.length - visible.length;
                  return (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between px-0.5 text-xs">
                        <h2 className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                          {t('apps.tab.sources')}
                        </h2>
                        <span className="polaris-num" style={{ color: 'var(--polaris-muted)' }}>
                          {t('search.itemCount', { count: customSourceMatches.length })}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                        {visible.map((entry) => (
                          <AppCard
                            key={`cs:${entry.key}`}
                            app={entry.app}
                            prefs={prefs}
                            siteConfig={siteConfig}
                            favorites={favorites}
                            sourceBadgeLabel={entry.sourceName}
                            showCategoryBadge
                            showPlatformBadge
                            isPopping={popId === entry.app.canonicalId}
                            onToggleFavorite={handleToggleFav}
                            onCopy={copyText}
                            onToast={setToastMsg}
                          />
                        ))}
                      </div>
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedGroups((prev) => ({ ...prev, custom: true }))}
                          className="w-full py-2 rounded-2xl border text-xs font-medium polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-card)',
                            borderColor: 'var(--polaris-border)',
                            color: 'var(--polaris-muted)'
                          }}
                        >
                          {t('search.expandMore', { count: remaining })}
                        </button>
                      )}
                    </section>
                  );
                })()}

                {!catalogLoading && !hasLocalResults && (
                  <div
                    className="polaris-card border p-6 text-center space-y-3 text-xs"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    <p className="font-medium" style={{ color: 'var(--polaris-text)' }}>
                      {t('search.localEmpty', { query: query.trim() })}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleGitHubSearch()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold polaris-btn-press"
                      style={{
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)'
                      }}
                    >
                      <Search size={12} />
                      <span>{t('search.searchGithubFor', { query: query.trim() })}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* GitHub 作用域视图：首行直接展示加载态与仓库结果 */}
            {searchScope === 'github' && (
              <>
                {!trimmedQuery ? (
                  <div className="space-y-4">
                    {searchHistory.length > 0 && (
                      <section className="space-y-2">
                        <div className="flex items-center justify-between px-0.5 text-xs">
                          <h2 className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                            {t('search.recentTitle')}
                          </h2>
                          <button
                            type="button"
                            onClick={handleClearSearchHistory}
                            className="text-[11px] font-medium transition-opacity hover:opacity-80 polaris-btn-press"
                            style={{ color: 'var(--polaris-muted)' }}
                          >
                            {t('search.recentClear')}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {searchHistory.map((term) => (
                            <button
                              key={term.toLowerCase()}
                              type="button"
                              onClick={() => handleSelectHistoryTerm(term)}
                              className="max-w-full truncate px-3 py-1.5 rounded-xl border text-xs font-medium polaris-btn-press"
                              style={{
                                backgroundColor: 'var(--polaris-card)',
                                borderColor: 'var(--polaris-border)',
                                color: 'var(--polaris-text)'
                              }}
                            >
                              {term}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                    <p
                      className={`text-center text-xs ${searchHistory.length > 0 ? 'pt-2 pb-4' : 'py-12'}`}
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      {t('search.ghEmptyInputHint')}
                    </p>
                  </div>
                ) : !ghState || ghState.query !== query.trim() ? (
                  <div
                    className="polaris-card border p-6 text-center space-y-3 text-xs"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    <p className="font-medium" style={{ color: 'var(--polaris-text)' }}>
                      {t('search.ghReadyHint', { query: query.trim() })}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleGitHubSearch()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold polaris-btn-press"
                      style={{
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)'
                      }}
                    >
                      <Search size={12} />
                      <span>{t('search.searchGithubBtn')}</span>
                    </button>
                  </div>
                ) : (
                  <section className="space-y-2.5 overflow-x-hidden">
                    <div className="flex items-center justify-between gap-2 px-0.5 text-xs min-w-0">
                      <h2 className="font-semibold truncate min-w-0" style={{ color: 'var(--polaris-text)' }}>
                        {t('search.ghPublicRepos')}
                        {ghState.fromCache ? t('apps.gh.cachedSuffix') : ''}
                      </h2>
                      <span className="shrink-0 polaris-num" style={{ color: 'var(--polaris-muted)' }}>
                        {ghState.loading
                          ? t('search.ghSearchingShort')
                          : t('search.itemCount', { count: ghState.items.length })}
                      </span>
                    </div>

                    {ghState.loading && (
                      <p className="text-xs px-0.5" style={{ color: 'var(--polaris-muted)' }}>
                        {t('apps.gh.loading')}
                      </p>
                    )}

                    {!ghState.loading && ghState.errorMsg && (
                      <div className="polaris-card border p-4 space-y-2 text-xs">
                        <p style={{ color: 'var(--polaris-muted)' }}>{ghState.errorMsg}</p>
                        {ghState.fallbackUrl && (
                          <a
                            href={ghState.fallbackUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium polaris-btn-press"
                            style={{
                              backgroundColor: 'var(--polaris-action-bg)',
                              color: 'var(--polaris-text)'
                            }}
                          >
                            <span>{t('apps.gh.openWeb')}</span>
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    )}

                    {!ghState.loading && !ghState.errorMsg && ghState.items.length === 0 && (
                      <p className="text-xs px-0.5" style={{ color: 'var(--polaris-muted)' }}>
                        {t('search.ghNoMatch')}
                      </p>
                    )}

                    {!ghState.loading && ghState.items.length > 0 && (() => {
                      const primaryHits = ghState.items.filter((i) => !isGitHubHitFolded(i, 'ios'));
                      const lowRelHits = ghState.items.filter((i) => isGitHubHitFolded(i, 'ios'));
                      const hasMixedGhPlatforms =
                        ghState.items.some((i) => i.hasIpa || i.assetKind === 'ipa') &&
                        ghState.items.some((i) => i.hasApk || i.assetKind === 'apk');
                      const renderHit = (hit: GitHubRepoHit) => {
                        const baseHitApp = githubHitToAppEntry(hit, 'ios');
                        const localMeta = localRepoMetaMap.get(hit.fullName.toLowerCase());
                        const hitApp: AppEntry = localMeta
                          ? {
                              ...baseHitApp,
                              ...(localMeta.canonicalId && localMeta.platform === baseHitApp.platform
                                ? { canonicalId: localMeta.canonicalId }
                                : {}),
                              ...(localMeta.iconUrl ? { iconUrl: localMeta.iconUrl } : {}),
                              ...(localMeta.isOfficial ? { isOfficial: true } : {}),
                              ...(localMeta.telegramUrl && !baseHitApp.telegramUrl
                                ? { telegramUrl: localMeta.telegramUrl }
                                : {})
                            }
                          : baseHitApp;
                        const hasHitPackage = hit.assetKind === 'ipa' || hit.assetKind === 'apk';
                        const auxBadge = getGitHubHitAuxBadge(hit, 'ios', locale);
                        return (
                          <AppCard
                            key={`gh:${hit.id}`}
                            app={hitApp}
                            prefs={prefs}
                            siteConfig={siteConfig}
                            favorites={favorites}
                            showCategoryBadge={false}
                            auxBadgeLabel={auxBadge}
                            showPlatformBadge={
                              hasHitPackage &&
                              (hasMixedGhPlatforms || Boolean(hit.hasIpa && hit.hasApk))
                            }
                            isPopping={popId === hitApp.canonicalId}
                            onExpandInspect={hit.inspected ? undefined : () => handleInspectGhHit(hit)}
                            onToggleFavorite={handleToggleFav}
                            onCopy={copyText}
                            onToast={setToastMsg}
                          />
                        );
                      };

                      return (
                        <div className="space-y-2.5 min-w-0">
                          {primaryHits.length === 0 ? (
                            <p className="text-xs px-0.5" style={{ color: 'var(--polaris-muted)' }}>
                              {t('search.ghOnlyLowRel', { count: lowRelHits.length })}
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                              {primaryHits.map(renderHit)}
                            </div>
                          )}
                          {lowRelHits.length > 0 && (
                            <div className="space-y-2">
                              <button
                                type="button"
                                onClick={() => setShowLowRelGh((prev) => !prev)}
                                className="w-full inline-flex items-center justify-center gap-1 py-1.5 rounded-xl border text-[11px] font-medium polaris-btn-press"
                                style={{
                                  backgroundColor: 'var(--polaris-card)',
                                  borderColor: 'var(--polaris-border)',
                                  color: 'var(--polaris-muted)'
                                }}
                              >
                                <span>
                                  {showLowRelGh
                                    ? t('apps.gh.hideOther', { count: lowRelHits.length })
                                    : t('apps.gh.showOther', { count: lowRelHits.length })}
                                </span>
                                {showLowRelGh ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              </button>
                              {showLowRelGh && (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                                  {lowRelHits.map(renderHit)}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </section>
                )}
              </>
            )}
          </div>
        </div>

        {toastMsg && (
          <div
            role="status"
            className="fixed bottom-[calc(2rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[120] polaris-glass px-4 py-2 max-w-[calc(100vw-2rem)] rounded-2xl text-xs text-center leading-snug font-medium border"
            style={{
              borderColor: 'var(--polaris-gold-border)',
              color: 'var(--polaris-text)'
            }}
          >
            {toastMsg}
          </div>
        )}
      </div>
    </ModalPortal>
  );
}
