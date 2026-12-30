import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  RefreshCw,
  RotateCcw,
  X
} from 'lucide-react';
import {
  fetchAndroidApps,
  fetchCollectionsConfig,
  fetchIosApps,
  fetchSiteConfig,
  getLocalizedCollectionText,
  orderCollectionsForLocale,
  resolveCollectionApps,
  sortAppsByDownloads,
  sortAppsByHeat,
  sortAppsByTrending,
  sortAppsByUpdatedAt
} from '@/lib/data';
import {
  fetchGitHubRepoByFullName,
  fetchGitHubRepoRelease,
  getGitHubHitAuxBadge,
  githubHitToAppEntry,
  type GitHubRepoHit
} from '@/lib/githubSearch';
import { getCategoryLabel, useLocale } from '@/lib/i18n';
import { ensureAutoMirrorSpeedtest } from '@/lib/mirror';
import {
  QUICK_ACTION_EVENT,
  SHARE_IMPORT_EVENT,
  consumePendingQuickAction,
  consumePendingShareImport,
  triggerHaptic,
  type QuickActionId,
  type ShareImportPayload
} from '@/lib/native';
import {
  STORAGE_CHANGE_EVENT,
  buildAppFavoriteSnapshot,
  getCustomSources,
  getDefaultPrefs,
  getFavorites,
  getPrefs,
  getSavedAppsTab,
  savePrefs,
  setSavedAppsTab,
  toggleFavorite
} from '@/lib/storage';
import { formatRelativeTime } from '@/lib/time';
import { usePullToRefresh } from '@/lib/usePullToRefresh';
import {
  type AppCategory,
  type AppCollection,
  type AppEntry,
  type CollectionsConfig,
  type CustomSource,
  type FavoriteRecord,
  type SiteConfig,
  type UserPrefs
} from '@/types/contract';
import ModalPortal from './ModalPortal';
import AppCard from './apps/AppCard';
import CollectionGrid from './apps/CollectionGrid';

const CustomSourcesPanel = lazy(() => import('./apps/CustomSourcesPanel'));

type AppsTab = 'trending' | 'sources';
type CatalogSort = 'heat' | 'updated' | 'downloads' | 'stars';

const APPS_PAGE_SIZE = 20;

export default function AppsHub() {
  const { locale, t } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tRef = useRef(t);
  tRef.current = t;
  const [hydrated, setHydrated] = useState(false);
  const [prefs, setPrefs] = useState<UserPrefs>(() => getDefaultPrefs());
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [catalogUpdatedAt, setCatalogUpdatedAt] = useState<string>('');
  const [openAddSourceTick, setOpenAddSourceTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppsTab>('trending');
  const selectAppsTab = useCallback((next: AppsTab) => {
    setActiveTab(next);
    setSavedAppsTab(next);
    triggerHaptic('selection');
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        window.scrollTo(0, 0);
      }
    }
  }, []);
  const [selectedCategory, setSelectedCategory] = useState<'all' | AppCategory>('all');
  const [collectionsConfig, setCollectionsConfig] = useState<CollectionsConfig | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [collectionSheetOpen, setCollectionSheetOpen] = useState(false);
  const [catalogSort, setCatalogSort] = useState<CatalogSort>('heat');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(APPS_PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [favoritesList, setFavoritesList] = useState<FavoriteRecord[]>([]);
  const [popId, setPopId] = useState<string | null>(null);

  const [ghState, setGhState] = useState<{
    loading: boolean;
    query: string;
    items: GitHubRepoHit[];
    fromCache?: boolean;
    errorMsg?: string;
    fallbackUrl?: string;
  } | null>(null);
  const [showLowRelGh, setShowLowRelGh] = useState(false);

  const [customSources, setCustomSources] = useState<CustomSource[]>([]);
  const [pendingImport, setPendingImport] = useState<ShareImportPayload | null>(null);
  const [focusedAppId, setFocusedAppId] = useState<string | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('dark');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const loadReqIdRef = useRef(0);
  const ghReqIdRef = useRef(0);
  const inspectingGhIdsRef = useRef<Set<string>>(new Set());

  const platform: 'ios' | 'android' = prefs.platform === 'android' ? 'android' : 'ios';

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  const syncLocalState = useCallback(() => {
    const nextPrefs = getPrefs();
    setPrefs(nextPrefs);
    setFavoritesList(getFavorites());
    setCustomSources(getCustomSources());
    if (typeof document !== 'undefined') {
      setResolvedTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    syncLocalState();
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const appParam = params.get('app')?.trim() || '';
      const collectionParam = params.get('collection')?.trim() || '';
      const importSource = params.get('importSource');
      const importError = params.get('importError');
      const importRepo = params.get('importRepo')?.trim() || '';
      const quickActionParam = params.get('quickAction')?.trim() || '';
      let effectivePlatform: 'ios' | 'android' =
        getPrefs().platform === 'android' ? 'android' : 'ios';
      if (quickActionParam === 'add-source') {
        setActiveTab('sources');
        setSavedAppsTab('sources');
        setOpenAddSourceTick((n) => n + 1);
        params.delete('quickAction');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
        );
      }
      if (collectionParam) {
        setSelectedCollectionId(collectionParam);
        setActiveTab('trending');
        setSavedAppsTab('trending');
        setSelectedCategory('all');
        params.delete('collection');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
        );
      }
      if (appParam) {
        setFocusedAppId(appParam);
        setActiveTab('trending');
        setSelectedCategory('all');
        if (appParam.startsWith('android:')) {
          savePrefs({ platform: 'android' });
          effectivePlatform = 'android';
        } else if (appParam.startsWith('ios:')) {
          savePrefs({ platform: 'ios' });
          effectivePlatform = 'ios';
        }
      }
      if (tabParam === 'sources' || importSource || importError || quickActionParam === 'add-source') {
        setActiveTab('sources');
        if (tabParam === 'sources' || quickActionParam === 'add-source') setSavedAppsTab('sources');
      } else if (tabParam === 'trending') {
        setActiveTab('trending');
        setSavedAppsTab('trending');
      } else if (!appParam && !collectionParam) {
        setActiveTab(getSavedAppsTab(effectivePlatform));
      }
      if (importRepo) {
        setActiveTab('trending');
        setSavedAppsTab('trending');
        const reqId = ++ghReqIdRef.current;
        setGhState({ loading: true, query: importRepo, items: [] });
        void fetchGitHubRepoByFullName(importRepo, effectivePlatform).then((hit) => {
          if (reqId !== ghReqIdRef.current) return;
          if (hit) {
            setGhState({ loading: false, query: importRepo, items: [hit] });
          } else {
            setGhState({
              loading: false,
              query: importRepo,
              items: [],
              errorMsg: tRef.current('apps.gh.readRepoFailed', { repo: importRepo }),
              fallbackUrl: `https://github.com/${importRepo}`
            });
          }
        });
        params.delete('importRepo');
        const nextQuery = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`);
      } else if (importSource || importError) {
        setPendingImport({
          kind: 'source',
          ...(importSource ? { url: importSource } : {}),
          ...(importError ? { error: importError } : {})
        });
        params.delete('importSource');
        params.delete('importError');
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState(null, '', nextUrl);
      }
    } catch {
      // ignore
    }
    const handleSharePayload = (detail: ShareImportPayload) => {
      if (detail.kind === 'github-repo' && detail.repoFullName) {
        const repoName = detail.repoFullName;
        setActiveTab('trending');
        setSavedAppsTab('trending');
        const reqId = ++ghReqIdRef.current;
        setGhState({ loading: true, query: repoName, items: [] });
        const currPlat: 'ios' | 'android' = getPrefs().platform === 'android' ? 'android' : 'ios';
        void fetchGitHubRepoByFullName(repoName, currPlat).then((hit) => {
          if (reqId !== ghReqIdRef.current) return;
          if (hit) {
            setGhState({ loading: false, query: repoName, items: [hit] });
          } else {
            setGhState({
              loading: false,
              query: repoName,
              items: [],
              errorMsg: detail.error || tRef.current('apps.gh.readRepoFailed', { repo: repoName }),
              fallbackUrl: `https://github.com/${repoName}`
            });
          }
        });
        return;
      }
      setActiveTab('sources');
      setPendingImport(detail);
    };
    const onShareImport = (e: Event) => {
      const detail = (e as CustomEvent<ShareImportPayload>).detail;
      consumePendingShareImport();
      if (!detail) return;
      handleSharePayload(detail);
    };
    const onChange = () => syncLocalState();
    const mqLight =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;
    const onSchemeChange = () => {
      if (typeof document !== 'undefined') {
        setResolvedTheme(
          document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
        );
      }
    };
    const onSelectCollectionEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ collectionId?: string }>).detail;
      const cid = detail?.collectionId?.trim();
      if (!cid) return;
      setActiveTab('trending');
      setSavedAppsTab('trending');
      setSelectedCategory('all');
      setSelectedCollectionId(cid);
      setCollectionSheetOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const onQuickAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: QuickActionId }>).detail;
      consumePendingQuickAction();
      if (detail?.action === 'add-source') {
        setActiveTab('sources');
        setSavedAppsTab('sources');
        setOpenAddSourceTick((n) => n + 1);
      }
    };
    window.addEventListener(SHARE_IMPORT_EVENT, onShareImport);
    window.addEventListener(QUICK_ACTION_EVENT, onQuickAction);
    window.addEventListener('polaris:select-collection', onSelectCollectionEvent);
    const pendingShare = consumePendingShareImport();
    if (pendingShare) handleSharePayload(pendingShare);
    const pendingQuick = consumePendingQuickAction();
    if (pendingQuick === 'add-source') {
      setActiveTab('sources');
      setSavedAppsTab('sources');
      setOpenAddSourceTick((n) => n + 1);
    }
    window.addEventListener(STORAGE_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onChange);
    mqLight?.addEventListener?.('change', onSchemeChange);
    return () => {
      window.removeEventListener(SHARE_IMPORT_EVENT, onShareImport);
      window.removeEventListener(QUICK_ACTION_EVENT, onQuickAction);
      window.removeEventListener('polaris:select-collection', onSelectCollectionEvent);
      window.removeEventListener(STORAGE_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onChange);
      mqLight?.removeEventListener?.('change', onSchemeChange);
    };
  }, [syncLocalState]);

  const loadData = useCallback(
    async (bypassCache = false, targetPlatform: 'ios' | 'android' = platform) => {
      const reqId = ++loadReqIdRef.current;
      if (bypassCache) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [cfg, appsRes, colsRes] = await Promise.all([
          fetchSiteConfig(),
          targetPlatform === 'android'
            ? fetchAndroidApps(bypassCache)
            : fetchIosApps(bypassCache),
          fetchCollectionsConfig(bypassCache)
        ]);
        if (reqId !== loadReqIdRef.current) return;
        setSiteConfig(cfg);
        setApps(appsRes.items);
        setCollectionsConfig(colsRes);
        setCatalogUpdatedAt(appsRes.updatedAt || appsRes.generatedAt || '');
        if (getPrefs().mirror.enabled) {
          void ensureAutoMirrorSpeedtest(cfg, false);
        }
        if (bypassCache) {
          triggerHaptic('success');
          showToast(tRef.current('apps.refreshedToast'));
        }
      } catch (err) {
        if (reqId !== loadReqIdRef.current) return;
        setError(err instanceof Error ? err.message : tRef.current('apps.loadFailedDefault'));
      } finally {
        if (reqId === loadReqIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [platform, showToast]
  );

  useEffect(() => {
    if (!hydrated) return;
    ghReqIdRef.current += 1;
    setGhState(null);
    void loadData(false, platform);
  }, [hydrated, platform, loadData]);

  const { pullDistance, readyToRefresh } = usePullToRefresh({
    tab: 'apps',
    onRefresh: () => loadData(true, platform),
    disabled: refreshing
  });

  const copyText = useCallback(
    async (text: string, msg: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
        triggerHaptic('light');
        showToast(msg);
      } catch {
        showToast(tRef.current('common.copiedManual'));
      }
    },
    [showToast]
  );

  const handleClearPendingImport = useCallback(() => {
    setPendingImport(null);
  }, []);

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | AppCategory, number> = {
      all: apps.length,
      media: 0,
      tool: 0,
      proxy: 0,
      game: 0,
      other: 0
    };
    for (const a of apps) {
      counts[a.category] = (counts[a.category] || 0) + 1;
    }
    return counts;
  }, [apps]);

  const availableCategories = useMemo(
    () =>
      (['all', 'media', 'tool', 'proxy', 'game', 'other'] as const).filter(
        (c) => c === 'all' || categoryCounts[c] > 0
      ),
    [categoryCounts]
  );

  const focusedApp = useMemo(() => {
    if (!focusedAppId) return null;
    return apps.find((a) => a.canonicalId === focusedAppId) || null;
  }, [apps, focusedAppId]);

  const platformCollections = useMemo<AppCollection[]>(
    () =>
      orderCollectionsForLocale(
        platform === 'android'
          ? collectionsConfig?.android || []
          : collectionsConfig?.ios || [],
        locale
      ),
    [collectionsConfig, platform, locale]
  );

  const activeCollection = useMemo<AppCollection | null>(
    () =>
      selectedCollectionId
        ? platformCollections.find((c) => c.id === selectedCollectionId) || null
        : null,
    [platformCollections, selectedCollectionId]
  );

  const activeCollectionText = useMemo(
    () => (activeCollection ? getLocalizedCollectionText(activeCollection, locale) : null),
    [activeCollection, locale]
  );

  const activeCollectionIdSet = useMemo<Set<string> | null>(() => {
    if (!activeCollection) return null;
    const matched = resolveCollectionApps(activeCollection, apps, platform);
    return new Set(matched.map((a) => a.canonicalId));
  }, [activeCollection, apps, platform]);

  const trendingApps = useMemo(() => {
    const base =
      catalogSort === 'stars'
        ? sortAppsByTrending(apps)
        : catalogSort === 'downloads'
          ? sortAppsByDownloads(apps)
          : catalogSort === 'updated'
            ? sortAppsByUpdatedAt(apps)
            : sortAppsByHeat(apps);
    const byCollection = activeCollectionIdSet
      ? base.filter((app) => activeCollectionIdSet.has(app.canonicalId))
      : base;
    const sorted =
      selectedCategory === 'all'
        ? byCollection
        : byCollection.filter((app) => app.category === selectedCategory);
    if (!focusedApp) return sorted;
    return [focusedApp, ...sorted.filter((a) => a.canonicalId !== focusedApp.canonicalId)];
  }, [apps, catalogSort, activeCollectionIdSet, selectedCategory, focusedApp]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onEsc = () => setSortMenuOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('polaris:escape', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('polaris:escape', onEsc);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (!collectionSheetOpen) return;
    const onEsc = () => setCollectionSheetOpen(false);
    window.addEventListener('polaris:escape', onEsc);
    return () => window.removeEventListener('polaris:escape', onEsc);
  }, [collectionSheetOpen]);

  useEffect(() => {
    setVisibleCount(APPS_PAGE_SIZE);
  }, [activeTab, platform, selectedCategory, selectedCollectionId, catalogSort]);

  const displayedTrendingApps = useMemo(
    () => trendingApps.slice(0, visibleCount),
    [trendingApps, visibleCount]
  );
  const hasMoreApps = activeTab === 'trending' && visibleCount < trendingApps.length;

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || loading || error || !hasMoreApps) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => prev + APPS_PAGE_SIZE);
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading, error, hasMoreApps]);

  const handleToggleFav = useCallback(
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
      triggerHaptic('light');
      setPopId(app.canonicalId);
      setTimeout(() => setPopId((prev) => (prev === app.canonicalId ? null : prev)), 260);
      showToast(saved ? tRef.current('apps.toast.favAdded') : tRef.current('apps.toast.favRemoved'));
    },
    [showToast]
  );

  const handleInspectGhHit = useCallback(
    (hit: GitHubRepoHit) => {
      const flightKey = `${platform}:${hit.id}`;
      if (hit.inspected || inspectingGhIdsRef.current.has(flightKey)) return;
      const reqId = ghReqIdRef.current;
      inspectingGhIdsRef.current.add(flightKey);
      void fetchGitHubRepoRelease(hit.fullName, platform)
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
                  assetKind: rel.matched ? (platform === 'android' ? 'apk' : 'ipa') : item.assetKind
                };
              })
            };
          });
        })
        .finally(() => {
          inspectingGhIdsRef.current.delete(flightKey);
        });
    },
    [platform]
  );

  const sortOptions = useMemo<Array<{ id: CatalogSort; label: string; hint: string; triggerLabel: string }>>(
    () => [
      { id: 'heat', label: t('apps.sort.heat'), hint: t('apps.sort.heatHint'), triggerLabel: t('apps.sort.heatShort') },
      { id: 'updated', label: t('apps.sort.updated'), hint: t('apps.sort.updatedHint'), triggerLabel: t('apps.sort.updatedShort') },
      { id: 'downloads', label: t('apps.sort.downloads'), hint: t('apps.sort.downloadsHint'), triggerLabel: t('apps.sort.downloadsShort') },
      { id: 'stars', label: t('apps.sort.stars'), hint: t('apps.sort.starsHint'), triggerLabel: t('apps.sort.starsShort') }
    ],
    [t]
  );

  const tabOptions: Array<{ id: AppsTab; label: string }> = [
    { id: 'trending', label: t('apps.tab.catalog') },
    { id: 'sources', label: t('apps.tab.sources') }
  ];

  const primaryTabBarRef = useRef<HTMLDivElement | null>(null);
  const categoryBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    primaryTabBarRef.current
      ?.querySelector<HTMLElement>('[data-active-pill="true"]')
      ?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    categoryBarRef.current
      ?.querySelector<HTMLElement>('[data-active-pill="true"]')
      ?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [activeTab, selectedCategory]);

  return (
    <div className="space-y-3">
      {(pullDistance > 0 || refreshing) && (
        <div
          className="flex items-center justify-center gap-1.5 text-[11px] overflow-hidden transition-[height] duration-150"
          style={{
            height: `${refreshing ? 34 : pullDistance}px`,
            color: readyToRefresh || refreshing ? 'var(--polaris-gold)' : 'var(--polaris-muted)'
          }}
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
          <span>
            {refreshing
              ? t('apps.pull.refreshing')
              : readyToRefresh
                ? t('apps.pull.release')
                : t('apps.pull.keep')}
          </span>
        </div>
      )}

      {/* 吸顶顶栏（顶部渐隐柔雾 + 右侧悬浮玻璃切换胶囊） */}
      <div className="polaris-topbar-fade sticky top-[env(safe-area-inset-top)] z-30 -mx-4 px-4 pt-2 pb-3 flex items-center justify-between gap-2">
        <div className="shrink-0 flex items-center gap-2 min-w-0">
          <img
            src={resolvedTheme === 'light' ? '/icons/icon-light-192.png?v=22' : '/icons/icon-192.png?v=22'}
            alt="Polaris"
            width={24}
            height={24}
            className="w-6 h-6 rounded-[7px] border object-cover shrink-0"
            style={{ borderColor: 'var(--polaris-border)', backgroundColor: 'var(--polaris-card)' }}
          />
          <h1 className="text-[15px] font-extrabold tracking-tight leading-none" style={{ color: 'var(--polaris-text)' }}>
            Polaris
          </h1>
        </div>

        <div
          ref={primaryTabBarRef}
          className="polaris-glass rounded-full border p-0.5 flex items-center gap-0.5 overflow-x-auto polaris-scroll-hide"
          style={{ borderColor: 'var(--polaris-glass-border)' }}
        >
          {tabOptions.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                data-active-pill={selected ? 'true' : undefined}
                onClick={() => selectAppsTab(tab.id)}
                className="shrink-0 px-3 py-1 rounded-full text-xs polaris-btn-press"
                style={
                  selected
                    ? {
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)',
                        fontWeight: 600
                      }
                    : {
                        backgroundColor: 'transparent',
                        color: 'var(--polaris-muted)',
                        fontWeight: 500
                      }
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 外部导入（ShareExtension / ?importRepo=）的 GitHub 仓库结果卡 */}
      {activeTab === 'trending' && ghState && (
        <div className="space-y-2">
          <section
              className="rounded-2xl border p-3.5 space-y-2.5 text-xs overflow-x-hidden"
              style={{ backgroundColor: 'var(--polaris-surface)', borderColor: 'var(--polaris-border)' }}
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="font-semibold truncate min-w-0">
                  {t('apps.gh.heading', { query: ghState.query })}
                  {ghState.fromCache ? t('apps.gh.cachedSuffix') : ''}
                </span>
                <button
                  type="button"
                  aria-label={t('apps.gh.closeAria')}
                  onClick={() => {
                    ghReqIdRef.current += 1;
                    setGhState(null);
                  }}
                  className="shrink-0 p-1 rounded border"
                  style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
                >
                  <X size={12} />
                </button>
              </div>

              {ghState.loading && (
                <p style={{ color: 'var(--polaris-muted)' }}>
                  {t('apps.gh.loading')}
                </p>
              )}

              {!ghState.loading && ghState.errorMsg && (
                <div className="space-y-2">
                  <p style={{ color: 'var(--polaris-muted)' }}>{ghState.errorMsg}</p>
                  {ghState.fallbackUrl && (
                    <a
                      href={ghState.fallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border font-medium"
                      style={{
                        backgroundColor: 'var(--polaris-card)',
                        borderColor: 'var(--polaris-border)',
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
                <p style={{ color: 'var(--polaris-muted)' }}>{t('apps.gh.empty')}</p>
              )}

              {!ghState.loading && ghState.items.length > 0 && (() => {
                const primaryHits = ghState.items.filter((i) => !i.isLowRelevance);
                const lowRelHits = ghState.items.filter((i) => i.isLowRelevance);
                const hasMixedGhPlatforms =
                  ghState.items.some((i) => i.hasIpa || i.assetKind === 'ipa') &&
                  ghState.items.some((i) => i.hasApk || i.assetKind === 'apk');
                const renderHitCard = (hit: GitHubRepoHit) => {
                  const hitApp = githubHitToAppEntry(hit, platform);
                  const hasHitPackage = hit.assetKind === 'ipa' || hit.assetKind === 'apk';
                  return (
                    <AppCard
                      key={hit.id}
                      app={hitApp}
                      prefs={prefs}
                      siteConfig={siteConfig}
                      favorites={favoritesList}
                      showCategoryBadge={false}
                      auxBadgeLabel={getGitHubHitAuxBadge(hit, platform, locale)}
                      showPlatformBadge={
                        hasHitPackage &&
                        (hasMixedGhPlatforms || Boolean(hit.hasIpa && hit.hasApk))
                      }
                      isPopping={popId === hitApp.canonicalId}
                      onExpandInspect={hit.inspected ? undefined : () => handleInspectGhHit(hit)}
                      onToggleFavorite={handleToggleFav}
                      onCopy={copyText}
                      onToast={showToast}
                    />
                  );
                };

                return (
                  <div className="space-y-2 min-w-0">
                    {primaryHits.length === 0 ? (
                      <p style={{ color: 'var(--polaris-muted)' }}>
                        {t('apps.gh.onlyLowRel', { count: lowRelHits.length })}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                        {primaryHits.map(renderHitCard)}
                      </div>
                    )}
                    {lowRelHits.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowLowRelGh((prev) => !prev)}
                          className="w-full inline-flex items-center justify-center gap-1 py-1.5 rounded-xl border text-[11px] font-medium"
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
                            {lowRelHits.map(renderHitCard)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </section>
        </div>
      )}

      {/* 二级分类快速筛选 */}
      {activeTab === 'trending' && (
        <div
          ref={categoryBarRef}
          className="grid grid-cols-6 gap-1.5 lg:flex lg:items-center lg:overflow-x-auto polaris-scroll-hide"
        >
          {availableCategories.map((cat) => {
            const active = selectedCategory === cat;
            const label = getCategoryLabel(cat, locale);
            return (
              <button
                key={cat}
                type="button"
                data-active-pill={active ? 'true' : undefined}
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[34px] py-1.5 px-1 lg:px-3 lg:shrink-0 rounded-full border inline-flex items-center justify-center whitespace-nowrap transition-colors ${
                  locale === 'en' ? 'text-[11.5px] lg:text-xs' : 'text-[13px] lg:text-xs'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--polaris-primary-bg)',
                        borderColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)',
                        fontWeight: 600
                      }
                    : {
                        backgroundColor: 'var(--polaris-card)',
                        borderColor: 'var(--polaris-border)',
                        color: 'var(--polaris-muted)'
                      }
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* 加载与错误 */}
      {loading && (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-2xl border p-3.5 space-y-2 animate-pulse"
              style={{ backgroundColor: 'var(--polaris-card)', borderColor: 'var(--polaris-border)' }}
            >
              <div className="h-4 w-1/2 rounded" style={{ backgroundColor: 'var(--polaris-surface)' }} />
              <div className="h-3 w-full rounded" style={{ backgroundColor: 'var(--polaris-surface)' }} />
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <div
          className="rounded-2xl border p-5 text-center space-y-2.5"
          style={{ backgroundColor: 'var(--polaris-card)', borderColor: 'var(--polaris-border)' }}
        >
          <p className="text-sm font-medium">{t('apps.loadFailed')}</p>
          <p className="text-xs" style={{ color: 'var(--polaris-muted)' }}>
            {error}
          </p>
          <button
            type="button"
            onClick={() => void loadData(false, platform)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs"
            style={{
              backgroundColor: 'var(--polaris-surface)',
              borderColor: 'var(--polaris-border)',
              color: 'var(--polaris-text)'
            }}
          >
            <RotateCcw size={13} />
            <span>{t('common.retry')}</span>
          </button>
        </div>
      )}

      {/* Tab 1: 精选库（单行统计 + 内联排序下拉，首屏卡片上方严格 <= 4 层） */}
      {!loading && !error && activeTab === 'trending' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--polaris-muted)' }}>
            <span className="polaris-num min-w-0 truncate">
              {platform === 'android' ? t('apps.statsAndroidPrefix') : ''}
              {t('apps.statsCount', { count: trendingApps.length })}
              {(() => {
                const rel = catalogUpdatedAt ? formatRelativeTime(catalogUpdatedAt, locale) : '';
                return rel ? t('apps.statsSynced', { time: rel }) : '';
              })()}
            </span>

            <div className="shrink-0 flex items-center gap-1.5">
              {platformCollections.length > 0 && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={collectionSheetOpen}
                  aria-label={t('apps.collections.aria')}
                  onClick={() => {
                    triggerHaptic('selection');
                    setSortMenuOpen(false);
                    setCollectionSheetOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-wallet-glass-btn polaris-btn-press max-w-[110px]"
                  style={
                    activeCollection
                      ? {
                          borderColor: 'var(--polaris-gold-border)',
                          color: 'var(--polaris-gold)',
                          fontWeight: 600
                        }
                      : undefined
                  }
                >
                  <Layers size={11} strokeWidth={1.75} className="shrink-0" />
                  <span className="truncate">
                    {activeCollectionText ? activeCollectionText.title : t('apps.collections.trigger')}
                  </span>
                </button>
              )}

              <div ref={sortMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={sortMenuOpen}
                  aria-label={t('apps.sort.aria')}
                  onClick={() => setSortMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-wallet-glass-btn polaris-btn-press"
                  style={sortMenuOpen ? { borderColor: 'var(--polaris-gold-border)' } : undefined}
                >
                  <span>{sortOptions.find((o) => o.id === catalogSort)?.triggerLabel || t('apps.sort.heatShort')}</span>
                  <ChevronDown
                    size={11}
                    strokeWidth={1.75}
                    className={`transition-transform duration-150 ${sortMenuOpen ? 'rotate-180' : ''}`}
                    style={{ color: 'var(--polaris-muted)' }}
                  />
                </button>

                {sortMenuOpen && (
                  <div
                    role="menu"
                    aria-label={t('apps.sort.menuAria')}
                    className="absolute right-0 top-full mt-1.5 z-40 w-[228px] rounded-xl border p-1 shadow-lg"
                    style={{
                      backgroundColor: 'var(--polaris-card)',
                      borderColor: 'var(--polaris-border)'
                    }}
                  >
                    {sortOptions.map((opt) => {
                      const active = catalogSort === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            setSortMenuOpen(false);
                            if (catalogSort === opt.id) return;
                            triggerHaptic('selection');
                            setCatalogSort(opt.id);
                          }}
                          className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors"
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--polaris-nav-active-bg)',
                                  color: 'var(--polaris-text)'
                                }
                              : { color: 'var(--polaris-text)' }
                          }
                        >
                          <span className="min-w-0 flex flex-col gap-0.5">
                            <span
                              className={`text-[13px] leading-tight whitespace-nowrap ${
                                active ? 'font-semibold' : 'font-medium'
                              }`}
                              style={{
                                color: active ? 'var(--polaris-text)' : 'var(--polaris-text)',
                                opacity: active ? 1 : 0.88
                              }}
                            >
                              {opt.label}
                            </span>
                            <span
                              className="text-[11px] leading-tight font-normal truncate"
                              style={{ color: 'var(--polaris-muted)', opacity: 0.72 }}
                            >
                              {opt.hint}
                            </span>
                          </span>
                          {active && <Check size={13} className="shrink-0" style={{ color: 'var(--polaris-gold)' }} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {activeCollection && activeCollectionText && (
            <div
              className="px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: 'var(--polaris-gold-soft)',
                borderColor: 'var(--polaris-gold-border)',
                color: 'var(--polaris-text)'
              }}
            >
              <span className="min-w-0 truncate" style={{ color: 'var(--polaris-muted)' }}>
                <strong className="font-semibold mr-1.5" style={{ color: 'var(--polaris-gold)' }}>
                  {activeCollectionText.title}
                </strong>
                {activeCollectionText.subtitle}
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setSelectedCollectionId(null);
                }}
                className="shrink-0 inline-flex items-center gap-0.5 text-[11px] font-semibold polaris-btn-press"
                style={{ color: 'var(--polaris-gold)' }}
              >
                <X size={12} />
                <span>{t('common.clear')}</span>
              </button>
            </div>
          )}

          {trendingApps.length === 0 ? (
            <div
              className="rounded-2xl border p-5 text-center space-y-1.5 text-xs"
              style={{
                backgroundColor: 'var(--polaris-card)',
                borderColor: 'var(--polaris-border)',
                color: 'var(--polaris-muted)'
              }}
            >
              <p className="font-medium" style={{ color: 'var(--polaris-text)' }}>
                {t('apps.empty.title')}
              </p>
              <p>{t('apps.empty.hint')}</p>
            </div>
          ) : (
            <>
              {focusedApp && (
                <div
                  className="px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'var(--polaris-gold-soft)',
                    borderColor: 'var(--polaris-gold-border)',
                    color: 'var(--polaris-gold)'
                  }}
                >
                  <span className="truncate font-medium">
                    {t('apps.focused.label', { name: focusedApp.name })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedAppId(null);
                      try {
                        const params = new URLSearchParams(window.location.search);
                        params.delete('app');
                        const q = params.toString();
                        window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`);
                      } catch {
                        // ignore
                      }
                    }}
                    className="shrink-0 underline underline-offset-2 font-semibold"
                  >
                    {t('apps.focused.showAll')}
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-3 items-start">
                {displayedTrendingApps.map((app) => (
                  <AppCard
                    key={app.canonicalId}
                    app={app}
                    prefs={prefs}
                    siteConfig={siteConfig}
                    favorites={favoritesList}
                    showCategoryBadge={selectedCategory === 'all'}
                    isPopping={popId === app.canonicalId}
                    initialExpanded={focusedApp?.canonicalId === app.canonicalId}
                    onToggleFavorite={handleToggleFav}
                    onCopy={copyText}
                    onToast={showToast}
                  />
                ))}
              </div>
              <div ref={loadMoreRef} className="pt-1">
                {visibleCount < trendingApps.length ? (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + APPS_PAGE_SIZE)}
                    className="w-full py-2.5 rounded-2xl border text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--polaris-card)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-muted)'
                    }}
                  >
                    {t('apps.loadMore', {
                      shown: displayedTrendingApps.length,
                      total: trendingApps.length
                    })}
                  </button>
                ) : (
                  <p className="text-center py-2 text-xs" style={{ color: 'var(--polaris-muted)' }}>
                    {t('apps.allShown', { total: trendingApps.length })}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 2: 自定义源 */}
      {!loading && !error && activeTab === 'sources' && (
        <Suspense fallback={null}>
          <CustomSourcesPanel
            platform={platform}
            prefs={prefs}
            siteConfig={siteConfig}
            customSources={customSources}
            favorites={favoritesList}
            openAddSourceTick={openAddSourceTick}
            pendingImport={pendingImport}
            onClearPendingImport={handleClearPendingImport}
            onToggleFavorite={handleToggleFav}
            onCopy={copyText}
            onToast={showToast}
          />
        </Suspense>
      )}

      {collectionSheetOpen && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('apps.collections.title')}
            className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/55"
            onClick={() => setCollectionSheetOpen(false)}
          >
            <div
              className="w-full max-w-[480px] rounded-t-[26px] sm:rounded-[26px] border-t sm:border p-4 space-y-3.5 max-h-[82vh] overflow-y-auto overscroll-contain polaris-sheet"
              style={{
                borderColor: 'var(--polaris-glass-border)',
                paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* iOS 顶部拖拽指示条 */}
              <div className="flex justify-center -mt-1 pb-0.5 sm:hidden" aria-hidden="true">
                <span
                  className="w-9 h-1 rounded-full opacity-40"
                  style={{ backgroundColor: 'var(--polaris-muted)' }}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-bold leading-snug" style={{ color: 'var(--polaris-text)' }}>
                    {t('apps.collections.title')}
                  </h2>
                  <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                    {t('apps.collections.subtitle', {
                      platform: platform === 'android' ? 'Android' : 'iOS'
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('apps.collections.closeAria')}
                  onClick={() => setCollectionSheetOpen(false)}
                  className="w-7 h-7 rounded-full border inline-flex items-center justify-center shrink-0 polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-muted)'
                  }}
                >
                  <X size={14} />
                </button>
              </div>

              <CollectionGrid
                collections={platformCollections}
                apps={apps}
                platform={platform}
                activeCollectionId={selectedCollectionId}
                onSelect={(col) => {
                  setSelectedCollectionId((prev) => (prev === col.id ? null : col.id));
                  setSelectedCategory('all');
                  setCollectionSheetOpen(false);
                }}
              />

              {activeCollection && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSelectedCollectionId(null);
                    setCollectionSheetOpen(false);
                  }}
                  className="w-full py-2.5 rounded-2xl border text-xs font-medium polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-card)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-muted)'
                  }}
                >
                  {t('apps.collections.clearAll')}
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[110] polaris-glass px-4 py-2 max-w-[calc(100vw-2rem)] rounded-2xl text-xs text-center leading-snug font-medium border"
          style={{
            borderColor: 'var(--polaris-gold-border)',
            color: 'var(--polaris-text)'
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
