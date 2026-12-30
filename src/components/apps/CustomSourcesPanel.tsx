import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ModalPortal from '@/components/ModalPortal';
import {
  AlertTriangle,
  ArrowUpDown,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Menu,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Send,
  Star,
  Trash2,
  X
} from 'lucide-react';
import { fetchAndParseAltSource } from '@/lib/altsource';
import {
  evaluateCustomSourceHealth,
  isCustomSourceStale,
  readCustomSourceCache,
  recordCustomSourceFetchFailure,
  removeCustomSourceCacheEntry,
  saveCustomSourceCacheEntry
} from '@/lib/customSourceCache';
import { formatGitHubStars, getAvatarInitial } from '@/lib/format';
import { searchGitHubAltSources } from '@/lib/githubSearch';
import { formatVersionBadge } from '@/lib/mirror';
import { triggerHaptic, type ShareImportPayload } from '@/lib/native';
import {
  addCustomSource,
  getCustomSources,
  removeCustomSource,
  reorderCustomSources,
  updateCustomSourceMeta
} from '@/lib/storage';
import { formatRelativeTime } from '@/lib/time';
import {
  isGitHubAvatarUrl,
  isPolarisSelfApp,
  isSafeSourceUrl,
  sanitizeAvatarSrc,
  sanitizeHttpsUrl
} from '@/lib/url';
import type {
  AppEntry,
  CustomSource,
  FavoriteRecord,
  SiteConfig,
  UserPrefs
} from '@/types/contract';
import AppCard from './AppCard';

interface SourceLoadState {
  loading: boolean;
  refreshing?: boolean;
  sourceName?: string;
  sourceIconUrl?: string;
  tintColor?: string;
  apps?: AppEntry[];
  lastRefreshedAt?: number;
  lastStatus?: 'ok' | 'error';
  lastLatencyMs?: number;
  lastError?: string;
  lastErrorAt?: number;
  errorMsg?: string;
}

const ACTIVE_SOURCE_SESSION_PREFIX = 'polaris:active-custom-source:v1:';

function readSessionActiveSource(
  platform: 'ios' | 'android',
  sources: CustomSource[]
): string {
  if (sources.length === 0) return '';
  if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
    try {
      const saved = window.sessionStorage.getItem(`${ACTIVE_SOURCE_SESSION_PREFIX}${platform}`);
      if (saved && saved !== 'all' && sources.some((s) => s.id === saved)) {
        return saved;
      }
    } catch {
      // ignore sessionStorage errors
    }
  }
  return sources[0].id;
}

function writeSessionActiveSource(platform: 'ios' | 'android', sourceId: string): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') {
    return;
  }
  try {
    const key = `${ACTIVE_SOURCE_SESSION_PREFIX}${platform}`;
    if (!sourceId) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, sourceId);
    }
  } catch {
    // ignore sessionStorage errors
  }
}

function isTelegramBackedSource(name: string, url: string, apps?: AppEntry[]): boolean {
  if (/telestore/i.test(`${name} ${url}`)) return true;
  if (!Array.isArray(apps) || apps.length < 2) return false;
  const tgCount = apps.filter((a) => Boolean(a.telegramUrl)).length;
  return tgCount / apps.length >= 0.6;
}

function getSourceEyebrow(src: CustomSource, apps?: AppEntry[]): string {
  const hasIos = (apps || []).some((a) => a.platform !== 'android');
  const hasAndroid = (apps || []).some((a) => a.platform === 'android');
  if (hasIos && hasAndroid) return '双端';
  if (hasAndroid) return 'ANDROID';
  return src.kind === 'fdroid' ? 'F-DROID' : 'ALTSOURCE';
}

function formatSourceDisplayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

function buildInitialSourceStates(
  customSources: CustomSource[]
): Record<string, SourceLoadState> {
  const cache = readCustomSourceCache();
  const initial: Record<string, SourceLoadState> = {};
  for (const src of customSources) {
    const entry = cache[src.id];
    if (entry && Array.isArray(entry.apps)) {
      initial[src.id] = {
        loading: false,
        refreshing: false,
        sourceName: entry.sourceName || src.name,
        sourceIconUrl: entry.sourceIconUrl || src.iconUrl,
        tintColor: entry.tintColor || src.tintColor,
        apps: entry.apps,
        lastRefreshedAt: entry.lastRefreshedAt,
        lastStatus: entry.lastStatus,
        lastLatencyMs: entry.lastLatencyMs,
        lastError: entry.lastError,
        lastErrorAt: entry.lastErrorAt
      };
    }
  }
  return initial;
}

const FALLBACK_TINTS = [
  '#334155',
  '#3f4f6b',
  '#3b5249',
  '#52435e',
  '#5c4738',
  '#36515c'
] as const;

function pickDeterministicTint(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return FALLBACK_TINTS[Math.abs(hash) % FALLBACK_TINTS.length];
}

function SourceIconBadge({
  name,
  iconUrl,
  tintColor,
  sizeClass = 'w-8 h-8 rounded-xl text-xs'
}: {
  name: string;
  iconUrl?: string;
  tintColor?: string;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeIcon = sanitizeAvatarSrc(iconUrl);

  useEffect(() => {
    setFailed(false);
  }, [safeIcon]);

  if (safeIcon && !failed) {
    return (
      <img
        src={safeIcon}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) setFailed(true);
        }}
        onError={() => setFailed(true)}
        className={`${sizeClass} object-cover shrink-0 border`}
        style={{
          borderColor: 'var(--polaris-border)',
          backgroundColor: 'var(--polaris-surface)'
        }}
      />
    );
  }

  const validTint =
    tintColor && /^#[0-9a-f]{6}$/i.test(tintColor.trim())
      ? tintColor.trim()
      : pickDeterministicTint(name || 'S');

  return (
    <div
      className={`${sizeClass} flex items-center justify-center font-bold shrink-0 text-white`}
      style={{ backgroundColor: validTint }}
      aria-hidden="true"
    >
      {getAvatarInitial(name, 'S')}
    </div>
  );
}

interface Props {
  platform: 'ios' | 'android';
  prefs: UserPrefs;
  siteConfig: SiteConfig | null;
  customSources: CustomSource[];
  favorites: FavoriteRecord[];
  pendingImport?: ShareImportPayload | null;
  onClearPendingImport?: () => void;
  onToggleFavorite: (e: React.MouseEvent, app: AppEntry) => void;
  onCopy: (text: string, msg: string) => void;
  onToast: (msg: string) => void;
}

export default function CustomSourcesPanel({
  platform,
  prefs,
  siteConfig,
  customSources,
  favorites,
  pendingImport,
  onClearPendingImport,
  onToggleFavorite,
  onCopy,
  onToast
}: Props) {
  const [activeSourceId, setActiveSourceId] = useState<string>(() =>
    readSessionActiveSource(platform, customSources)
  );
  const [listSourceId, setListSourceId] = useState<string>(() =>
    readSessionActiveSource(platform, customSources)
  );
  const [visibleAppCount, setVisibleAppCount] = useState<number>(18);
  const [sourceStates, setSourceStates] = useState<Record<string, SourceLoadState>>(() =>
    buildInitialSourceStates(customSources)
  );
  const activeSourceIdRef = useRef(activeSourceId);
  activeSourceIdRef.current = activeSourceId;
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const carouselSentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const lastCommittedSourceIdRef = useRef<string>(activeSourceId);
  const [showMiniBar, setShowMiniBar] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);

  const [deckDragX, setDeckDragX] = useState(0);
  const deckDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    lockedAxis: 'x' | 'y' | null;
    lastDeltaX: number;
    suppressClickUntil: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lockedAxis: null,
    lastDeltaX: 0,
    suppressClickUntil: 0
  });
  const scrollCarouselToSource = useCallback(
    (_sourceId: string, _behavior: ScrollBehavior = 'smooth') => {
      // Stacked 3D Deck is state-driven by activeIndex; no horizontal scroll container needed.
    },
    []
  );

  const selectActiveSource = useCallback(
    (
      nextId: string,
      opts?: {
        scrollCarousel?: boolean;
        scrollListIntoView?: boolean;
        haptic?: boolean;
        behavior?: ScrollBehavior;
      }
    ) => {
      if (!nextId) return;
      const changed = nextId !== activeSourceIdRef.current;
      setActiveSourceId(nextId);
      activeSourceIdRef.current = nextId;
      lastCommittedSourceIdRef.current = nextId;
      startTransition(() => {
        setListSourceId(nextId);
        setVisibleAppCount(18);
      });
      writeSessionActiveSource(platform, nextId);
      setMoreMenuOpen(false);
      if (changed && opts?.haptic !== false) {
        triggerHaptic('selection');
      }
      if (opts?.scrollCarousel !== false) {
        scrollCarouselToSource(nextId, opts?.behavior ?? 'smooth');
      }
      if (opts?.scrollListIntoView && listTopRef.current && typeof window !== 'undefined') {
        const rect = listTopRef.current.getBoundingClientRect();
        const top = Math.max(0, rect.top + window.scrollY - 108);
        window.scrollTo({ top, behavior: 'smooth' });
      }
    },
    [platform, scrollCarouselToSource]
  );
  const [altSourceSearch, setAltSourceSearch] = useState<{
    loading: boolean;
    query: string;
    items: Array<{ id: number; fullName: string; description: string; stars: number; htmlUrl: string }>;
    errorMsg?: string;
  } | null>(null);
  const [addingPresetId, setAddingPresetId] = useState<string | null>(null);
  const [subCardOpen, setSubCardOpen] = useState(() => customSources.length === 0);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [reorderDraftIds, setReorderDraftIds] = useState<string[]>([]);
  const [draggingSourceId, setDraggingSourceId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const reorderDraftIdsRef = useRef<string[]>([]);
  reorderDraftIdsRef.current = reorderDraftIds;
  const reorderRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragStateRef = useRef<{
    id: string;
    pointerId: number;
    lastSwapY: number;
  } | null>(null);
  const [sourceInput, setSourceInput] = useState('');
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [addingSource, setAddingSource] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    loading: boolean;
    url?: string;
    sourceName?: string;
    sourceIconUrl?: string;
    tintColor?: string;
    apps?: AppEntry[];
    latencyMs?: number;
    errorMsg?: string;
    duplicate?: boolean;
  } | null>(null);
  const autoLoadedIdsRef = useRef<Set<string>>(new Set());
  const previewReqIdRef = useRef(0);
  const altSearchReqIdRef = useRef(0);

  useEffect(() => {
    if (customSources.length === 0) {
      setSubCardOpen(true);
    }
  }, [customSources.length]);

  const presetList = useMemo(() => {
    return (siteConfig?.presetSources || []).filter((p) => p.platform === platform);
  }, [siteConfig, platform]);

  const existingSourceUrls = useMemo(() => {
    return new Set(customSources.map((s) => s.url));
  }, [customSources]);

  const refreshCustomSource = useCallback(
    async (
      src: CustomSource,
      opts?: { silent?: boolean; bypassCache?: boolean; suppressToast?: boolean }
    ): Promise<{ ok: boolean; count: number; error?: string }> => {
      const silent = Boolean(opts?.silent);
      const bypassCache = Boolean(opts?.bypassCache);
      const suppressToast = Boolean(opts?.suppressToast);
      const cached = readCustomSourceCache()[src.id];
      const hasCachedApps = Boolean(cached && Array.isArray(cached.apps) && cached.apps.length > 0);

      setSourceStates((prev) => {
        const existing = prev[src.id];
        const hasApps = hasCachedApps || Boolean(existing?.apps && existing.apps.length > 0);
        return {
          ...prev,
          [src.id]: {
            ...existing,
            loading: !hasApps && !silent,
            refreshing: hasApps || silent,
            ...(hasApps ? {} : { errorMsg: undefined })
          }
        };
      });

      const srcPlatform: 'ios' | 'android' = src.platform === 'android' ? 'android' : 'ios';
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const parsed = await fetchAndParseAltSource(src.url, srcPlatform, { bypassCache });
      const latencyMs = Math.max(
        0,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
      );
      if (!getCustomSources().some((s) => s.id === src.id)) {
        return { ok: false, count: 0, error: '该源已删除' };
      }
      if (parsed.ok) {
        const nowMs = Date.now();
        saveCustomSourceCacheEntry(src.id, {
          sourceName: parsed.sourceName,
          sourceIconUrl: parsed.sourceIconUrl,
          tintColor: parsed.tintColor,
          apps: parsed.apps,
          lastRefreshedAt: nowMs,
          lastStatus: 'ok',
          lastLatencyMs: latencyMs
        });
        updateCustomSourceMeta(src.id, {
          name: parsed.sourceName,
          iconUrl: parsed.sourceIconUrl,
          tintColor: parsed.tintColor
        });
        setSourceStates((prev) => ({
          ...prev,
          [src.id]: {
            loading: false,
            refreshing: false,
            sourceName: parsed.sourceName,
            sourceIconUrl: parsed.sourceIconUrl,
            tintColor: parsed.tintColor,
            apps: parsed.apps,
            lastRefreshedAt: nowMs,
            lastStatus: 'ok',
            lastLatencyMs: latencyMs,
            lastError: undefined,
            lastErrorAt: undefined,
            errorMsg: undefined
          }
        }));
        if (!silent && !suppressToast) {
          triggerHaptic('success');
          onToast(`已刷新「${parsed.sourceName}」：共 ${parsed.apps.length} 款`);
        }
        return { ok: true, count: parsed.apps.length };
      }

      const failNowMs = Date.now();
      recordCustomSourceFetchFailure(src.id, parsed.message, failNowMs);
      setSourceStates((prev) => {
        const existing = prev[src.id];
        const hasApps = hasCachedApps || Boolean(existing?.apps && existing.apps.length > 0);
        return {
          ...prev,
          [src.id]: {
            ...existing,
            loading: false,
            refreshing: false,
            lastStatus: 'error',
            lastError: parsed.message,
            lastErrorAt: failNowMs,
            // Preserve last cached data silently when refresh fails
            ...(hasApps ? {} : { errorMsg: parsed.message })
          }
        };
      });
      if (!silent && !suppressToast) {
        onToast(parsed.message);
      }
      return { ok: false, count: 0, error: parsed.message };
    },
    [onToast]
  );

  const handleRefreshAllSources = useCallback(async () => {
    if (customSources.length === 0 || refreshingAll) return;
    setRefreshingAll(true);
    try {
      const results = await Promise.all(
        customSources.map((src) =>
          refreshCustomSource(src, { silent: false, bypassCache: true, suppressToast: true })
        )
      );
      const okResults = results.filter((r) => r.ok);
      const failResults = results.filter((r) => !r.ok);
      const totalApps = okResults.reduce((acc, r) => acc + r.count, 0);
      if (failResults.length === 0) {
        triggerHaptic('success');
        onToast(`已刷新全部 ${okResults.length} 个源：共 ${totalApps} 款`);
      } else if (okResults.length > 0) {
        onToast(`已刷新 ${okResults.length}/${customSources.length} 个源（共 ${totalApps} 款），${failResults.length} 个源暂不可达`);
      } else {
        onToast(failResults[0]?.error || '刷新失败，已保留本地缓存数据');
      }
    } finally {
      setRefreshingAll(false);
    }
  }, [customSources, refreshingAll, refreshCustomSource, onToast]);

  // 0ms SWR hydration + 30-minute throttled silent background refresh
  useEffect(() => {
    const cache = readCustomSourceCache();
    for (const src of customSources) {
      if (autoLoadedIdsRef.current.has(src.id)) continue;
      autoLoadedIdsRef.current.add(src.id);
      const cached = cache[src.id];
      if (cached && Array.isArray(cached.apps)) {
        setSourceStates((prev) =>
          prev[src.id]?.apps
            ? prev
            : {
                ...prev,
                [src.id]: {
                  loading: false,
                  refreshing: false,
                  sourceName: cached.sourceName || src.name,
                  sourceIconUrl: cached.sourceIconUrl || src.iconUrl,
                  tintColor: cached.tintColor || src.tintColor,
                  apps: cached.apps,
                  lastRefreshedAt: cached.lastRefreshedAt,
                  lastStatus: cached.lastStatus,
                  lastLatencyMs: cached.lastLatencyMs,
                  lastError: cached.lastError,
                  lastErrorAt: cached.lastErrorAt
                }
              }
        );
      }
      if (isCustomSourceStale(cached)) {
        void refreshCustomSource(src, {
          silent: Boolean(cached && Array.isArray(cached.apps) && cached.apps.length > 0),
          bypassCache: false,
          suppressToast: true
        });
      }
    }
  }, [customSources, refreshCustomSource]);

  useEffect(() => {
    if (!pendingImport) return;
    if (pendingImport.error) {
      setImportPreview({ loading: false, errorMsg: pendingImport.error });
      return;
    }
    const rawUrl = (pendingImport.url || '').trim();
    if (!rawUrl) {
      setImportPreview({ loading: false, errorMsg: '未检测到有效的软件源链接。' });
      return;
    }
    if (!isSafeSourceUrl(rawUrl)) {
      setImportPreview({
        loading: false,
        url: rawUrl,
        errorMsg: '仅支持导入 https:// 或 http:// 开头的软件源链接。'
      });
      return;
    }
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      if (host === 't.me' || host === 'telegram.me' || host === 'telegram.dog') {
        setImportPreview({
          loading: false,
          url: rawUrl,
          errorMsg: '不支持导入 Telegram 频道链接，请分享 JSON 软件源地址。'
        });
        return;
      }
    } catch {
      setImportPreview({ loading: false, url: rawUrl, errorMsg: '链接格式无效，请检查后重试。' });
      return;
    }

    let cancelled = false;
    const reqId = ++previewReqIdRef.current;
    const isDup = existingSourceUrls.has(rawUrl);
    setImportPreview({ loading: true, url: rawUrl, duplicate: isDup });
    const previewStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    void fetchAndParseAltSource(rawUrl, platform).then((parsed) => {
      if (cancelled || reqId !== previewReqIdRef.current) return;
      const latencyMs = Math.max(
        0,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - previewStartedAt)
      );
      if (parsed.ok) {
        setImportPreview({
          loading: false,
          url: rawUrl,
          sourceName: parsed.sourceName,
          sourceIconUrl: parsed.sourceIconUrl,
          tintColor: parsed.tintColor,
          apps: parsed.apps,
          latencyMs,
          duplicate: isDup
        });
      } else {
        setImportPreview({
          loading: false,
          url: rawUrl,
          errorMsg: parsed.message,
          duplicate: isDup
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pendingImport, platform, existingSourceUrls]);

  const closeImportPreview = useCallback(() => {
    previewReqIdRef.current += 1;
    setImportPreview(null);
    onClearPendingImport?.();
  }, [onClearPendingImport]);

  useEffect(() => {
    const onEsc = () => closeImportPreview();
    window.addEventListener('polaris:escape', onEsc);
    return () => window.removeEventListener('polaris:escape', onEsc);
  }, [closeImportPreview]);

  const handleConfirmImportSource = () => {
    if (!importPreview || !importPreview.url || !importPreview.apps || importPreview.apps.length === 0) {
      return;
    }
    if (importPreview.duplicate) {
      onToast('该软件源已在列表中');
      closeImportPreview();
      return;
    }
    const res = addCustomSource(importPreview.url, {
      name: importPreview.sourceName,
      platform
    });
    if (!res.ok) {
      setImportPreview((prev) => (prev ? { ...prev, errorMsg: res.error } : prev));
      return;
    }
    autoLoadedIdsRef.current.add(res.source.id);
    const nowMs = Date.now();
    saveCustomSourceCacheEntry(res.source.id, {
      sourceName: importPreview.sourceName || res.source.name,
      sourceIconUrl: importPreview.sourceIconUrl,
      tintColor: importPreview.tintColor,
      apps: importPreview.apps,
      lastRefreshedAt: nowMs,
      lastStatus: 'ok',
      ...(typeof importPreview.latencyMs === 'number' ? { lastLatencyMs: importPreview.latencyMs } : {})
    });
    updateCustomSourceMeta(res.source.id, {
      name: importPreview.sourceName,
      iconUrl: importPreview.sourceIconUrl,
      tintColor: importPreview.tintColor
    });
    setSourceStates((prev) => ({
      ...prev,
      [res.source.id]: {
        loading: false,
        refreshing: false,
        sourceName: importPreview.sourceName,
        sourceIconUrl: importPreview.sourceIconUrl,
        tintColor: importPreview.tintColor,
        apps: importPreview.apps,
        lastRefreshedAt: nowMs,
        lastStatus: 'ok',
        lastLatencyMs: importPreview.latencyMs
      }
    }));
    setSubCardOpen(false);
    const targetId = res.source.id;
    requestAnimationFrame(() =>
      selectActiveSource(targetId, { scrollCarousel: true, haptic: false })
    );
    onToast(`已加入「${importPreview.sourceName || res.source.name}」（${importPreview.apps.length} 款应用）`);
    closeImportPreview();
  };

  const handleAddSinglePreset = async (preset: {
    id: string;
    name: string;
    url: string;
    platform: 'ios' | 'android';
  }) => {
    if (existingSourceUrls.has(preset.url) || addingPresetId) return;
    const res = addCustomSource(preset.url, {
      name: preset.name,
      platform: preset.platform
    });
    if (!res.ok) {
      onToast(res.error);
      return;
    }
    triggerHaptic('selection');
    setAddingPresetId(preset.id);
    autoLoadedIdsRef.current.add(res.source.id);
    const result = await refreshCustomSource(res.source, {
      silent: false,
      bypassCache: true,
      suppressToast: true
    });
    setAddingPresetId(null);
    requestAnimationFrame(() =>
      selectActiveSource(res.source.id, { scrollCarousel: true, haptic: false })
    );
    if (result.ok && result.count > 0) {
      onToast(`已添加「${preset.name}」（${result.count} 款应用）`);
    } else {
      onToast(`已添加「${preset.name}」`);
    }
  };

  const openReorderDrawer = () => {
    setMoreMenuOpen(false);
    const ids = customSources.map((s) => s.id);
    reorderDraftIdsRef.current = ids;
    setReorderDraftIds(ids);
    setDraggingSourceId(null);
    setDragOffsetY(0);
    dragStateRef.current = null;
    setReorderOpen(true);
    triggerHaptic('selection');
  };

  const closeReorderDrawer = useCallback(() => {
    const finalIds = reorderDraftIdsRef.current;
    if (finalIds.length >= 2) {
      reorderCustomSources(finalIds);
    }
    dragStateRef.current = null;
    setDraggingSourceId(null);
    setDragOffsetY(0);
    setReorderOpen(false);
    requestAnimationFrame(() => {
      if (activeSourceIdRef.current) {
        scrollCarouselToSource(activeSourceIdRef.current, 'auto');
      }
    });
  }, [scrollCarouselToSource]);

  const handleReorderPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    sourceId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      id: sourceId,
      pointerId: e.pointerId,
      lastSwapY: e.clientY
    };
    setDraggingSourceId(sourceId);
    setDragOffsetY(0);
    triggerHaptic('selection');
  };

  const handleReorderPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();

    const ids = reorderDraftIdsRef.current;
    const currentIndex = ids.indexOf(drag.id);
    if (currentIndex === -1) return;

    const deltaY = e.clientY - drag.lastSwapY;

    if (deltaY > 0 && currentIndex < ids.length - 1) {
      const nextId = ids[currentIndex + 1];
      const nextEl = reorderRowRefs.current[nextId];
      if (nextEl) {
        const nextRect = nextEl.getBoundingClientRect();
        if (e.clientY > nextRect.top + nextRect.height / 2) {
          const nextIds = [...ids];
          nextIds[currentIndex] = nextId;
          nextIds[currentIndex + 1] = drag.id;
          reorderDraftIdsRef.current = nextIds;
          setReorderDraftIds(nextIds);
          drag.lastSwapY += nextRect.height;
          triggerHaptic('selection');
        }
      }
    } else if (deltaY < 0 && currentIndex > 0) {
      const prevId = ids[currentIndex - 1];
      const prevEl = reorderRowRefs.current[prevId];
      if (prevEl) {
        const prevRect = prevEl.getBoundingClientRect();
        if (e.clientY < prevRect.top + prevRect.height / 2) {
          const nextIds = [...ids];
          nextIds[currentIndex] = prevId;
          nextIds[currentIndex - 1] = drag.id;
          reorderDraftIdsRef.current = nextIds;
          setReorderDraftIds(nextIds);
          drag.lastSwapY -= prevRect.height;
          triggerHaptic('selection');
        }
      }
    }

    setDragOffsetY(e.clientY - drag.lastSwapY);
  };

  const handleReorderPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setDraggingSourceId(null);
    setDragOffsetY(0);
    if (reorderDraftIdsRef.current.length >= 2) {
      reorderCustomSources(reorderDraftIdsRef.current);
    }
  };

  const handleAddSourceSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSourceError(null);
    const trimmed = sourceInput.trim();
    if (!trimmed) {
      setSourceError('请先粘贴源地址');
      return;
    }

    const res = addCustomSource(trimmed, { platform });
    if (!res.ok) {
      setSourceError(res.error);
      return;
    }

    setSourceInput('');
    const created = res.source;
    autoLoadedIdsRef.current.add(created.id);
    setAddingSource(true);
    const result = await refreshCustomSource(created, {
      silent: false,
      bypassCache: true,
      suppressToast: true
    });
    setAddingSource(false);
    requestAnimationFrame(() =>
      selectActiveSource(created.id, { scrollCarousel: true, haptic: false })
    );
    if (result.ok && result.count > 0) {
      setSubCardOpen(false);
      onToast(`已添加软件源，解析出 ${result.count} 个应用`);
    } else {
      onToast('已保存源地址，可在下方复制或检查跨域限制');
    }
  };

  const openPreviewForUrl = useCallback(
    (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed) {
        onToast('剪贴板为空，请先复制软件源链接');
        return;
      }
      if (!isSafeSourceUrl(trimmed)) {
        setSourceError('仅支持导入 https:// 或 http:// 开头的软件源链接');
        return;
      }
      setSourceInput(trimmed);
      setSourceError(null);
      const reqId = ++previewReqIdRef.current;
      const isDup = existingSourceUrls.has(trimmed);
      setImportPreview({ loading: true, url: trimmed, duplicate: isDup });
      void fetchAndParseAltSource(trimmed, platform).then((parsed) => {
        if (reqId !== previewReqIdRef.current) return;
        if (parsed.ok) {
          setImportPreview({
            loading: false,
            url: trimmed,
            sourceName: parsed.sourceName,
            sourceIconUrl: parsed.sourceIconUrl,
            tintColor: parsed.tintColor,
            apps: parsed.apps,
            duplicate: isDup
          });
        } else {
          setImportPreview({
            loading: false,
            url: trimmed,
            errorMsg: parsed.message,
            duplicate: isDup
          });
        }
      });
    },
    [existingSourceUrls, platform, onToast]
  );

  // Explicit user-clicked paste ONLY (never auto-reads clipboard)
  const handlePasteAndAdd = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        onToast('当前环境不支持一键读取剪贴板，请在输入框长按粘贴');
        return;
      }
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        onToast('剪贴板为空，请先复制软件源链接');
        return;
      }
      openPreviewForUrl(text);
    } catch {
      onToast('无法读取剪贴板，请在输入框长按粘贴');
    }
  };

  const handleSearchAltSources = async () => {
    const q = sourceInput.trim();
    if (!q) return;
    const reqId = ++altSearchReqIdRef.current;
    setAltSourceSearch({ loading: true, query: q, items: [] });
    const res = await searchGitHubAltSources(q);
    if (reqId !== altSearchReqIdRef.current) return;
    if (res.ok) {
      setAltSourceSearch({ loading: false, query: q, items: res.items });
    } else {
      setAltSourceSearch({ loading: false, query: q, items: [], errorMsg: res.message });
    }
  };

  const activeSource = useMemo(() => {
    if (customSources.length === 0) return null;
    return customSources.find((s) => s.id === activeSourceId) || customSources[0];
  }, [customSources, activeSourceId]);

  const listSource = useMemo(() => {
    if (customSources.length === 0) return null;
    return customSources.find((s) => s.id === listSourceId) || activeSource;
  }, [customSources, listSourceId, activeSource]);

  const activeSourceState = activeSource ? sourceStates[activeSource.id] : undefined;
  const listSourceState = listSource ? sourceStates[listSource.id] : undefined;
  const totalListApps = listSourceState?.apps?.length ?? 0;

  useEffect(() => {
    const restored = readSessionActiveSource(platform, customSources);
    setActiveSourceId(restored);
    activeSourceIdRef.current = restored;
    lastCommittedSourceIdRef.current = restored;
    startTransition(() => {
      setListSourceId(restored);
      setVisibleAppCount(18);
    });
    if (restored) {
      requestAnimationFrame(() => scrollCarouselToSource(restored, 'auto'));
    }
  }, [platform]);

  useEffect(() => {
    if (customSources.length === 0) {
      if (activeSourceId !== '') {
        setActiveSourceId('');
        activeSourceIdRef.current = '';
        lastCommittedSourceIdRef.current = '';
        setListSourceId('');
        setVisibleAppCount(18);
        writeSessionActiveSource(platform, '');
      }
      setShowMiniBar(false);
      setMoreMenuOpen(false);
      return;
    }
    if (!customSources.some((s) => s.id === activeSourceId)) {
      const fallbackId = customSources[0].id;
      setActiveSourceId(fallbackId);
      activeSourceIdRef.current = fallbackId;
      lastCommittedSourceIdRef.current = fallbackId;
      startTransition(() => {
        setListSourceId(fallbackId);
        setVisibleAppCount(18);
      });
      writeSessionActiveSource(platform, fallbackId);
      requestAnimationFrame(() => scrollCarouselToSource(fallbackId, 'auto'));
    }
  }, [customSources, activeSourceId, platform, scrollCarouselToSource]);

  // 划到即展开：定格到新源时若尚未加载且无错误，按需拉取
  useEffect(() => {
    if (!activeSource) return;
    const st = sourceStates[activeSource.id];
    if (!st || (!st.apps && !st.loading && !st.refreshing && !st.errorMsg)) {
      void refreshCustomSource(activeSource, {
        silent: false,
        bypassCache: false,
        suppressToast: true
      });
    }
  }, [activeSource, sourceStates, refreshCustomSource]);

  // 监听大源卡哨兵：仅当 >=2 个源且轮播区滚出顶栏下方时淡入悬浮极薄图标微条
  useEffect(() => {
    if (customSources.length < 2 || typeof IntersectionObserver === 'undefined') {
      setShowMiniBar(false);
      return;
    }
    const sentinel = carouselSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setShowMiniBar(!entry.isIntersecting && entry.boundingClientRect.top < 140);
      },
      { rootMargin: '-56px 0px 0px 0px', threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [customSources.length]);

  // ··· 玻璃菜单点击外部与 Esc 关闭
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!moreMenuRef.current?.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onEsc = () => setMoreMenuOpen(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('polaris:escape', onEsc);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('polaris:escape', onEsc);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  // 调整顺序抽屉 Esc 关闭
  useEffect(() => {
    if (!reorderOpen) return;
    const onEsc = () => closeReorderDrawer();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeReorderDrawer();
    };
    window.addEventListener('polaris:escape', onEsc);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('polaris:escape', onEsc);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [reorderOpen, closeReorderDrawer]);

  // 渐进渲染哨兵：接近底部 400px 时无缝追加 +24 张全尺寸 AppCard
  useEffect(() => {
    if (
      totalListApps === 0 ||
      visibleAppCount >= totalListApps ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          startTransition(() => {
            setVisibleAppCount((prev) => Math.min(totalListApps, prev + 24));
          });
        }
      },
      { rootMargin: '400px 0px', threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [totalListApps, visibleAppCount, listSource?.id]);

  const handleDeleteActiveSource = useCallback(() => {
    if (!activeSource) return;
    const idx = customSources.findIndex((s) => s.id === activeSource.id);
    const nextFallback =
      customSources[idx + 1]?.id || customSources[idx - 1]?.id || '';
    setMoreMenuOpen(false);
    removeCustomSourceCacheEntry(activeSource.id);
    if (removeCustomSource(activeSource.id)) {
      if (nextFallback) {
        setActiveSourceId(nextFallback);
        activeSourceIdRef.current = nextFallback;
        lastCommittedSourceIdRef.current = nextFallback;
        startTransition(() => {
          setListSourceId(nextFallback);
          setVisibleAppCount(18);
        });
        writeSessionActiveSource(platform, nextFallback);
        requestAnimationFrame(() => scrollCarouselToSource(nextFallback, 'smooth'));
      }
      onToast('已删除该软件源');
    } else {
      onToast('本地存储写入失败，请稍后重试');
    }
  }, [activeSource, customSources, platform, scrollCarouselToSource, onToast]);

  const isSourceInputKeyword = Boolean(
    sourceInput.trim() && !/^https?:\/\//i.test(sourceInput.trim())
  );

  const activeIndex = useMemo(() => {
    if (!activeSource) return 0;
    const idx = customSources.findIndex((s) => s.id === activeSource.id);
    return idx >= 0 ? idx : 0;
  }, [customSources, activeSource]);

  const handleDeckPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (customSources.length < 2) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    deckDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lockedAxis: null,
      lastDeltaX: 0,
      suppressClickUntil: deckDragRef.current.suppressClickUntil
    };
  }, [customSources.length]);

  const handleDeckPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = deckDragRef.current;
    if (!drag.active || (drag.pointerId !== null && drag.pointerId !== e.pointerId)) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.lockedAxis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      drag.lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      if (drag.lockedAxis === 'x') {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors
        }
      }
    }
    if (drag.lockedAxis !== 'x') return;
    const atStart = activeIndex <= 0 && dx > 0;
    const atEnd = activeIndex >= customSources.length - 1 && dx < 0;
    const resisted = atStart || atEnd ? dx * 0.32 : dx;
    const clamped = Math.max(-120, Math.min(120, resisted));
    drag.lastDeltaX = clamped;
    setDeckDragX(clamped);
  }, [activeIndex, customSources.length]);

  const handleDeckPointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = deckDragRef.current;
    if (!drag.active || (drag.pointerId !== null && drag.pointerId !== e.pointerId)) return;
    const wasHorizontal = drag.lockedAxis === 'x';
    const finalDx = drag.lastDeltaX;
    drag.active = false;
    drag.pointerId = null;
    drag.lockedAxis = null;
    drag.lastDeltaX = 0;
    if (wasHorizontal) {
      drag.suppressClickUntil = Date.now() + 260;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      if (finalDx <= -38 && activeIndex < customSources.length - 1) {
        selectActiveSource(customSources[activeIndex + 1].id);
      } else if (finalDx >= 38 && activeIndex > 0) {
        selectActiveSource(customSources[activeIndex - 1].id);
      }
    }
    setDeckDragX(0);
  }, [activeIndex, customSources, selectActiveSource]);

  const renderHeroSourceCard = (
    src: CustomSource,
    index: number,
    isSingle: boolean
  ) => {
    const offset = isSingle ? 0 : index - activeIndex;
    if (!isSingle && Math.abs(offset) > 1) return null;
    const isActive = isSingle || offset === 0;
    const isPrev = !isSingle && offset === -1;
    const isNext = !isSingle && offset === 1;
    const st = sourceStates[src.id];
    const displayName = st?.sourceName || src.name;
    const eyebrow = getSourceEyebrow(src, st?.apps);
    const hasTg = isTelegramBackedSource(displayName, src.url, st?.apps);
    const hasApps = Boolean(st?.apps);
    const health = evaluateCustomSourceHealth({
      hasApps,
      lastStatus: st?.lastStatus,
      lastLatencyMs: st?.lastLatencyMs,
      lastError: st?.lastError || st?.errorMsg,
      lastRefreshedAt: st?.lastRefreshedAt
    });
    const dotColor =
      health.level === 'healthy'
        ? 'var(--polaris-health-ok)'
        : health.level === 'degraded'
          ? 'var(--polaris-health-warn)'
          : health.level === 'error'
            ? 'var(--polaris-health-err)'
            : null;
    const rel = st?.lastRefreshedAt
      ? formatRelativeTime(new Date(st.lastRefreshedAt).toISOString())
      : '';
    const shortError = (st?.errorMsg || st?.lastError || '').trim();
    const statusText = st?.loading
      ? '正在直连解析...'
      : st?.apps
        ? `${st.apps.length} 款应用${
            st.refreshing
              ? ' · 刷新中…'
              : `${rel ? ` · ${rel}` : ''}${
                  health.level === 'degraded' && health.statusHint
                    ? ` · ${health.statusHint}`
                    : health.level === 'healthy' && health.latencyText
                      ? ` · ${health.latencyText}`
                      : ''
                }`
          }`
        : health.level === 'error'
          ? `无法访问${shortError ? ` · ${shortError}` : ''}`
          : '等待加载应用列表';

    const dragActiveShift = (deckDragX * 0.45).toFixed(1);
    const dragSideShift = (deckDragX * 0.16).toFixed(1);
    const cardStyle: React.CSSProperties | undefined = isSingle
      ? undefined
      : isActive
        ? {
            transformOrigin: 'center center',
            transform: `translate3d(${dragActiveShift}px, 0, 0) scale(1)`,
            opacity: 1,
            ...(deckDragX !== 0 ? { transition: 'none' } : {})
          }
        : isPrev
          ? {
              transformOrigin: 'left center',
              transform: `translate3d(${dragSideShift}px, -50%, 0) perspective(340px) rotateY(30deg) scale(0.72)`,
              opacity: 0.42,
              ...(deckDragX !== 0 ? { transition: 'none' } : {})
            }
          : {
              transformOrigin: 'left center',
              transform: `translate3d(${dragSideShift}px, -50%, 0) perspective(340px) rotateY(-30deg) scale(0.72)`,
              opacity: 0.42,
              ...(deckDragX !== 0 ? { transition: 'none' } : {})
            };

    return (
      <div
        key={src.id}
        ref={(el) => {
          slideRefs.current[src.id] = el;
        }}
        data-active={isActive ? 'true' : 'false'}
        onClick={() => {
          if (Date.now() < deckDragRef.current.suppressClickUntil) return;
          if (!isSingle && !isActive) {
            selectActiveSource(src.id, { scrollCarousel: true });
          }
        }}
        className={`polaris-source-hero-card px-3.5 py-3 select-none ${
          isSingle
            ? 'w-full'
            : isActive
              ? 'relative z-20 mx-auto w-[69%] sm:w-[66%] lg:w-[58%]'
              : isPrev
                ? 'absolute top-1/2 left-0 z-10 w-[69%] sm:w-[66%] lg:w-[58%] cursor-pointer'
                : isNext
                  ? 'absolute top-1/2 left-[79%] sm:left-[78%] lg:left-[75%] z-10 w-[69%] sm:w-[66%] lg:w-[58%] cursor-pointer'
                  : 'hidden'
        }`}
        style={cardStyle}
      >
        <div className="flex items-center gap-3 min-w-0">
          <SourceIconBadge
            name={displayName}
            iconUrl={st?.sourceIconUrl || src.iconUrl}
            tintColor={st?.tintColor || src.tintColor}
            sizeClass="w-11 h-11 rounded-[13px] text-sm"
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div
              className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] leading-none"
              style={{ color: 'var(--polaris-hero-card-muted)' }}
            >
              <span>{eyebrow}</span>
              {hasTg && (
                <Send
                  size={10}
                  strokeWidth={1.75}
                  aria-label="含 Telegram 源"
                  className="shrink-0 opacity-85"
                />
              )}
            </div>
            <h2
              className="text-[15px] font-bold leading-snug truncate"
              style={{ color: 'var(--polaris-hero-card-title)' }}
            >
              {displayName}
            </h2>
            <p
              className="text-[11px] leading-tight truncate opacity-80"
              style={{ color: 'var(--polaris-hero-card-muted)' }}
            >
              {formatSourceDisplayUrl(src.url)}
            </p>
          </div>
        </div>

        <div
          className="mt-2.5 pt-2 border-t flex items-center gap-1.5 text-[11px] leading-none polaris-num min-w-0"
          style={{ borderColor: 'var(--polaris-hero-card-divider)', color: 'var(--polaris-hero-card-muted)' }}
        >
          {!st?.loading && dotColor && (
            <span
              className="w-[7px] h-[7px] rounded-full shrink-0"
              style={{ backgroundColor: dotColor }}
              aria-hidden="true"
            />
          )}
          <span className="min-w-0 truncate">{statusText}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* 上滑自动浮现极薄液态玻璃图标微条（仅 >=2 个源且大源卡滚出顶栏下方时平滑淡入） */}
      {customSources.length >= 2 && (
        <div
          aria-hidden={!showMiniBar}
          className={`fixed top-[calc(env(safe-area-inset-top)+62px)] left-1/2 -translate-x-1/2 z-20 transition-all duration-200 ${
            showMiniBar
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-2 pointer-events-none'
          }`}
        >
          <div
            role="tablist"
            aria-label="快速切换软件源"
            className="h-[38px] max-w-[calc(100vw-2rem)] px-2 rounded-full polaris-wallet-glass-btn flex items-center gap-1.5 overflow-x-auto polaris-scroll-hide"
          >
            {customSources.map((src) => {
              const st = sourceStates[src.id];
              const isSelected = activeSource?.id === src.id;
              const name = st?.sourceName || src.name;
              return (
                <button
                  key={src.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`切换到 ${name}`}
                  title={name}
                  tabIndex={showMiniBar ? 0 : -1}
                  onClick={() =>
                    selectActiveSource(src.id, {
                      scrollCarousel: true,
                      scrollListIntoView: true
                    })
                  }
                  className={`shrink-0 rounded-[8px] p-0.5 transition-all duration-150 polaris-btn-press ${
                    isSelected
                      ? 'opacity-100 scale-105 ring-[1.5px] ring-[var(--polaris-primary-bg)]'
                      : 'opacity-55 hover:opacity-85 scale-95'
                  }`}
                >
                  <SourceIconBadge
                    name={name}
                    iconUrl={st?.sourceIconUrl || src.iconUrl}
                    tintColor={st?.tintColor || src.tintColor}
                    sizeClass="w-6 h-6 rounded-[6px] text-[10px]"
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Apple Wallet 风格横向立体源卡轮播 + 液态玻璃控制行（正常文档流，不 sticky） */}
      {customSources.length > 0 && activeSource && (
        <div className="space-y-2.5">
          {customSources.length === 1 ? (
            renderHeroSourceCard(customSources[0], 0, true)
          ) : (
            <div
              ref={carouselRef}
              onPointerDown={handleDeckPointerDown}
              onPointerMove={handleDeckPointerMove}
              onPointerUp={handleDeckPointerEnd}
              onPointerCancel={handleDeckPointerEnd}
              className="relative w-full overflow-hidden pt-1.5 pb-4 -mb-2.5 select-none touch-pan-y"
            >
              {customSources.map((src, idx) => renderHeroSourceCard(src, idx, false))}
            </div>
          )}

          {/* 轮播下方控制行：左侧极简圆点指示器 + 右侧 Apple Wallet 液态玻璃控制组 */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            {customSources.length >= 2 ? (
              <div className="flex items-center gap-1" role="tablist" aria-label="软件源分页">
                {customSources.map((src) => {
                  const isActive = src.id === activeSource.id;
                  const name = sourceStates[src.id]?.sourceName || src.name;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`切换到 ${name}`}
                      onClick={() => selectActiveSource(src.id, { scrollCarousel: true })}
                      className="py-1.5 px-0.5 inline-flex items-center justify-center"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-all duration-200 ${
                          isActive ? 'w-4' : 'w-1.5 opacity-35'
                        }`}
                        style={{
                          backgroundColor: isActive
                            ? 'var(--polaris-primary-bg)'
                            : 'var(--polaris-muted)'
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label={subCardOpen ? '收起添加软件源面板' : '添加软件源'}
                aria-expanded={subCardOpen}
                title={subCardOpen ? '收起添加源' : '添加软件源'}
                onClick={() => {
                  triggerHaptic('selection');
                  setSubCardOpen((prev) => !prev);
                }}
                className="w-8 h-8 rounded-full polaris-wallet-glass-btn inline-flex items-center justify-center polaris-btn-press"
              >
                <Plus
                  size={15}
                  strokeWidth={1.75}
                  className={`transition-transform duration-200 ${subCardOpen ? 'rotate-45' : ''}`}
                />
              </button>

              <div ref={moreMenuRef} className="relative">
                <div className="h-8 rounded-full polaris-wallet-glass-btn inline-flex items-stretch overflow-hidden">
                  <button
                    type="button"
                    aria-label="刷新当前软件源"
                    title="刷新当前源"
                    disabled={Boolean(activeSourceState?.loading || activeSourceState?.refreshing)}
                    onClick={() =>
                      void refreshCustomSource(activeSource, { silent: false, bypassCache: true })
                    }
                    className="px-2.5 inline-flex items-center justify-center disabled:opacity-60 polaris-btn-press"
                  >
                    <RefreshCw
                      size={14}
                      strokeWidth={1.75}
                      className={
                        activeSourceState?.loading || activeSourceState?.refreshing
                          ? 'animate-spin'
                          : ''
                      }
                    />
                  </button>
                  <span
                    aria-hidden="true"
                    className="w-px my-1.5 shrink-0"
                    style={{ backgroundColor: 'var(--polaris-border)' }}
                  />
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    aria-label="更多软件源操作"
                    title="更多操作"
                    onClick={() => {
                      triggerHaptic('selection');
                      setMoreMenuOpen((prev) => !prev);
                    }}
                    className="px-2.5 inline-flex items-center justify-center polaris-btn-press"
                  >
                    <MoreHorizontal size={15} strokeWidth={1.75} />
                  </button>
                </div>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    aria-label="软件源更多操作"
                    className="absolute right-0 top-full mt-2 z-30 min-w-[176px] rounded-2xl border p-1.5 text-xs polaris-glass"
                    style={{
                      borderColor: 'var(--polaris-glass-border)',
                      color: 'var(--polaris-text)'
                    }}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onCopy(activeSource.url, '已复制源地址');
                      }}
                      className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-80"
                    >
                      <Copy size={13} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} />
                      <span>复制当前源地址</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={refreshingAll}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void handleRefreshAllSources();
                      }}
                      className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
                    >
                      <RefreshCw
                        size={13}
                        strokeWidth={1.75}
                        className={refreshingAll ? 'animate-spin' : ''}
                        style={{ color: 'var(--polaris-muted)' }}
                      />
                      <span>刷新全部软件源</span>
                    </button>
                    {customSources.length >= 2 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={openReorderDrawer}
                        className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-80"
                      >
                        <ArrowUpDown
                          size={13}
                          strokeWidth={1.75}
                          style={{ color: 'var(--polaris-muted)' }}
                        />
                        <span>调整顺序</span>
                      </button>
                    )}
                    <div
                      className="my-1 border-t"
                      style={{ borderColor: 'var(--polaris-border)' }}
                    />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleDeleteActiveSource}
                      className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-80"
                      style={{ color: '#ef4444' }}
                    >
                      <Trash2 size={13} strokeWidth={1.75} />
                      <span>删除当前软件源</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div ref={carouselSentinelRef} aria-hidden="true" className="h-px w-full pointer-events-none" />
        </div>
      )}

      {/* 添加软件源面板（无订阅源时默认展开；有订阅源时由右上角 + 玻璃按钮切换） */}
      {(customSources.length === 0 || subCardOpen) && (
      <section className="polaris-card border p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">添加软件源</h3>
          {customSources.length > 0 && (
            <button
              type="button"
              aria-label="关闭添加软件源面板"
              onClick={() => setSubCardOpen(false)}
              className="p-1 -mr-1 rounded-full transition-opacity hover:opacity-80 polaris-btn-press"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <X size={15} strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="space-y-3">
          <form noValidate onSubmit={handleAddSourceSubmit} className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="url"
                value={sourceInput}
                onChange={(e) => {
                  setSourceInput(e.target.value);
                  if (sourceError) setSourceError(null);
                  if (!e.target.value.trim()) {
                    altSearchReqIdRef.current += 1;
                    setAltSourceSearch(null);
                  }
                }}
                placeholder="粘贴 JSON 源链接或搜关键词"
                className="flex-1 min-w-0 h-9 px-3 rounded-xl border text-[16px] lg:text-xs outline-none"
                style={{
                  backgroundColor: 'var(--polaris-bg)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-text)'
                }}
              />
              {sourceInput.trim() ? (
                <button
                  type="submit"
                  disabled={addingSource}
                  className="shrink-0 h-9 inline-flex items-center justify-center px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-60 polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-primary-bg)',
                    color: 'var(--polaris-primary-fg)'
                  }}
                >
                  <span>{addingSource ? '解析中' : '添加'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePasteAndAdd()}
                  className="shrink-0 h-9 inline-flex items-center justify-center gap-1 px-3 rounded-xl text-xs font-semibold whitespace-nowrap polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-primary-bg)',
                    color: 'var(--polaris-primary-fg)'
                  }}
                >
                  <ClipboardPaste size={12} strokeWidth={1.75} />
                  <span>粘贴并添加</span>
                </button>
              )}
            </div>

            {isSourceInputKeyword && (
              <div>
                <button
                  type="button"
                  disabled={altSourceSearch?.loading}
                  onClick={() => void handleSearchAltSources()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-[11px] font-semibold disabled:opacity-60 max-w-full polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-text)'
                  }}
                >
                  <Search size={11} strokeWidth={1.75} className="shrink-0" />
                  <span className="truncate">
                    {altSourceSearch?.loading
                      ? '检索开源源中…'
                      : `搜 GitHub 开源源「${sourceInput.trim()}」`}
                  </span>
                </button>
              </div>
            )}
          </form>

          {altSourceSearch && !altSourceSearch.loading && (
            <div
              className="p-2.5 rounded-xl border space-y-2 text-xs"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold truncate">
                  GitHub 开源源：{altSourceSearch.query}
                </span>
                <button
                  type="button"
                  aria-label="关闭检索结果"
                  onClick={() => {
                    altSearchReqIdRef.current += 1;
                    setAltSourceSearch(null);
                  }}
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  <X size={12} />
                </button>
              </div>
              {altSourceSearch.errorMsg ? (
                <p style={{ color: 'var(--polaris-muted)' }}>{altSourceSearch.errorMsg}</p>
              ) : altSourceSearch.items.length === 0 ? (
                <p style={{ color: 'var(--polaris-muted)' }}>未检索到相关 AltSource 开源仓库。</p>
              ) : (
                <div className="space-y-1.5">
                  {altSourceSearch.items.map((repo) => (
                    <div
                      key={repo.id}
                      className="p-2 rounded-lg border flex items-start justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--polaris-card)',
                        borderColor: 'var(--polaris-border)'
                      }}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-medium truncate">{repo.fullName}</span>
                          <span
                            className="shrink-0 inline-flex items-center gap-0.5 text-[10px] polaris-num"
                            style={{ color: 'var(--polaris-muted)' }}
                          >
                            <Star size={9} />
                            {formatGitHubStars(repo.stars) || repo.stars}
                          </span>
                        </div>
                        <p className="text-[11px] truncate" style={{ color: 'var(--polaris-muted)' }}>
                          {repo.description}
                        </p>
                      </div>
                      <a
                        href={repo.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-0.5 px-2 py-1 rounded-full border text-[10px]"
                        style={{
                          borderColor: 'var(--polaris-border)',
                          color: 'var(--polaris-text)'
                        }}
                      >
                        <span>查看</span>
                        <ExternalLink size={10} />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {sourceError && <p className="text-xs text-red-400">{sourceError}</p>}

          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
            支持 AltSource / Polaris / TeleStore JSON，浏览器直连解析。
          </p>

          {presetList.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div
                className="text-[11px] font-semibold"
                style={{ color: 'var(--polaris-muted)' }}
              >
                推荐公开源
              </div>
              <div
                className="divide-y border-t"
                style={{ borderColor: 'var(--polaris-border)' }}
              >
                {presetList.map((preset) => {
                  const alreadyAdded = existingSourceUrls.has(preset.url);
                  const isAddingThis = addingPresetId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      style={{ borderColor: 'var(--polaris-border)' }}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-semibold truncate">{preset.name}</div>
                        <p
                          className="text-[11px] leading-snug"
                          style={{ color: 'var(--polaris-muted)' }}
                        >
                          {preset.summary}
                        </p>
                      </div>
                      {alreadyAdded ? (
                        <span
                          className="shrink-0 text-[11px] font-medium px-1.5"
                          style={{ color: 'var(--polaris-muted)' }}
                        >
                          已添加
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(addingPresetId)}
                          onClick={() => void handleAddSinglePreset(preset)}
                          className="shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold disabled:opacity-50 polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-primary-bg)',
                            color: 'var(--polaris-primary-fg)'
                          }}
                        >
                          {isAddingThis ? '添加中…' : '添加'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>
      )}

      {/* 当前选中软件源的全尺寸标准 AppCard 应用流（脱离外层容器套娃，首屏渐进渲染 18 张，滚动自动追加 +24 张） */}
      {customSources.length > 0 && listSource && (
        <div ref={listTopRef} className="space-y-3">
          {listSourceState?.loading && !listSourceState?.apps ? (
            <div
              className="polaris-card border p-6 text-center text-xs space-y-1.5"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <RefreshCw size={16} strokeWidth={1.75} className="animate-spin mx-auto" />
              <p>正在直连解析软件源应用列表...</p>
            </div>
          ) : listSourceState?.errorMsg && (!listSourceState.apps || listSourceState.apps.length === 0) ? (
            <div
              className="polaris-card border p-4 text-xs space-y-2.5"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <p className="leading-relaxed">{listSourceState.errorMsg}</p>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onCopy(listSource.url, '已复制源地址')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium polaris-optical-btn polaris-btn-press"
                >
                  <Copy size={11} strokeWidth={1.75} />
                  <span>一键复制源地址</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void refreshCustomSource(listSource, { silent: false, bypassCache: true })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium polaris-optical-btn polaris-btn-press"
                >
                  <RefreshCw size={11} strokeWidth={1.75} />
                  <span>重试</span>
                </button>
              </div>
            </div>
          ) : listSourceState?.apps && listSourceState.apps.length > 0 ? (() => {
            const sourceHasIos = listSourceState.apps.some((a) => a.platform !== 'android');
            const sourceHasAndroid = listSourceState.apps.some((a) => a.platform === 'android');
            const sourceMixed = sourceHasIos && sourceHasAndroid;
            const visibleApps = listSourceState.apps.slice(0, visibleAppCount);
            const hasMore = visibleAppCount < listSourceState.apps.length;
            return (
              <>
                <div
                  key={listSource.id}
                  className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start polaris-fade-in"
                >
                  {visibleApps.map((parsedApp) => (
                    <AppCard
                      key={parsedApp.canonicalId}
                      app={parsedApp}
                      prefs={prefs}
                      siteConfig={siteConfig}
                      favorites={favorites}
                      showCategoryBadge
                      showPlatformBadge={parsedApp.platform === 'android' || sourceMixed}
                      onToggleFavorite={onToggleFavorite}
                      onCopy={onCopy}
                      onToast={onToast}
                    />
                  ))}
                </div>
                {hasMore && (
                  <div ref={loadMoreSentinelRef} aria-hidden="true" className="h-px w-full pointer-events-none" />
                )}
              </>
            );
          })() : (
            <div
              className="polaris-card border p-6 text-center text-xs space-y-2.5"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <p>当前软件源暂无可展示的应用</p>
              <button
                type="button"
                onClick={() =>
                  void refreshCustomSource(listSource, { silent: false, bypassCache: true })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium polaris-optical-btn polaris-btn-press"
              >
                <RefreshCw size={11} strokeWidth={1.75} />
                <span>重新刷新</span>
              </button>
            </div>
          )}
        </div>
      )}

      <p className="text-center text-[11px] pt-1" style={{ color: 'var(--polaris-muted)' }}>
        更多社区整理源可前往{' '}
        <a
          href={sanitizeHttpsUrl(siteConfig?.telegramGroupUrl) || 'https://t.me/polaris_ipa_chat'}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2"
          style={{ color: 'var(--polaris-text)' }}
        >
          Telegram 交流群
        </a>{' '}
        获取
      </p>

      {importPreview && (
        <ModalPortal>
        <div
          className="fixed inset-0 z-[100] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            closeImportPreview();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="导入软件源预览"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] max-h-[84dvh] polaris-sheet sm:rounded-[24px] border p-4 pt-3 flex flex-col gap-3 overflow-hidden"
            style={{
              color: 'var(--polaris-text)',
              paddingBottom: 'calc(1.1rem + env(safe-area-inset-bottom))'
            }}
          >
            <div className="polaris-sheet-handle sm:hidden" />
            <div
              className="flex items-center justify-between gap-2 pb-2 border-b"
              style={{ borderColor: 'var(--polaris-border)' }}
            >
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">导入软件源预览</h3>
                {importPreview.url && (
                  <p className="text-[11px] truncate" style={{ color: 'var(--polaris-muted)' }}>
                    {importPreview.url}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="关闭预览"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  closeImportPreview();
                }}
                className="shrink-0 p-1.5 rounded-full"
                style={{ backgroundColor: 'var(--polaris-pill)', color: 'var(--polaris-muted)' }}
              >
                <X size={14} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 text-xs">
              {importPreview.loading && (
                <div className="py-6 text-center space-y-2" style={{ color: 'var(--polaris-muted)' }}>
                  <p>正在解析软件源并读取应用预览...</p>
                </div>
              )}

              {!importPreview.loading && importPreview.errorMsg && (
                <div
                  className="p-3 rounded-xl border flex items-start gap-2"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-muted)'
                  }}
                >
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" style={{ color: '#f87171' }} />
                  <div className="space-y-1.5 min-w-0">
                    <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                      未能导入此软件源
                    </div>
                    <p className="leading-relaxed break-words">{importPreview.errorMsg}</p>
                    <p className="text-[11px]">未修改当前软件源列表，不会写入坏数据。</p>
                  </div>
                </div>
              )}

              {!importPreview.loading && !importPreview.errorMsg && importPreview.apps && (
                <>
                  <div
                    className="px-3 py-2 rounded-xl border flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)'
                    }}
                  >
                    <span className="font-semibold truncate">
                      {importPreview.sourceName || '未命名软件源'}
                    </span>
                    <span className="shrink-0 polaris-num" style={{ color: 'var(--polaris-gold)' }}>
                      共 {importPreview.apps.length} 款
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {importPreview.apps.slice(0, 6).map((previewApp) => {
                      const ver = previewApp.latestVersion || previewApp.channels[0]?.version;
                      const previewIcon =
                        isPolarisSelfApp(previewApp) && isGitHubAvatarUrl(previewApp.iconUrl)
                          ? typeof document !== 'undefined' &&
                            document.documentElement.getAttribute('data-theme') === 'light'
                            ? '/icons/icon-light-192.png?v=22'
                            : '/icons/icon-192.png?v=22'
                          : previewApp.iconUrl;
                      return (
                        <div
                          key={previewApp.canonicalId}
                          className="p-2.5 rounded-xl border flex items-center gap-2.5"
                          style={{
                            backgroundColor: 'var(--polaris-surface)',
                            borderColor: 'var(--polaris-border)'
                          }}
                        >
                          <SourceIconBadge
                            name={previewApp.name}
                            iconUrl={previewIcon}
                            sizeClass="w-8 h-8 rounded-lg text-xs"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium truncate">{previewApp.name}</span>
                              {ver && (
                                <span className="shrink-0 text-[10px] polaris-num" style={{ color: 'var(--polaris-muted)' }}>
                                  {formatVersionBadge(ver)}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] truncate" style={{ color: 'var(--polaris-muted)' }}>
                              {previewApp.summary}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    {importPreview.apps.length > 6 && (
                      <p className="text-center text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                        仅预览前 6 款，确认加入后可查看全部 {importPreview.apps.length} 款
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            <div
              className="pt-2 border-t flex items-center justify-end gap-2 text-xs"
              style={{ borderColor: 'var(--polaris-border)' }}
            >
              <button
                type="button"
                onClick={closeImportPreview}
                className="px-3.5 py-2 rounded-xl border font-medium"
                style={{
                  backgroundColor: 'var(--polaris-surface)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-text)'
                }}
              >
                {importPreview.errorMsg ? '知道了' : '取消'}
              </button>
              {!importPreview.loading && !importPreview.errorMsg && importPreview.apps && (
                <button
                  type="button"
                  disabled={importPreview.duplicate}
                  onClick={handleConfirmImportSource}
                  className="px-4 py-2 rounded-xl font-semibold disabled:opacity-50 polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-primary-bg)',
                    color: 'var(--polaris-primary-fg)'
                  }}
                >
                  {importPreview.duplicate ? '已添加' : '确认加入软件源'}
                </button>
              )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {reorderOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center lg:items-center"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              closeReorderDrawer();
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="调整软件源顺序"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[480px] max-h-[75dvh] polaris-sheet lg:rounded-3xl border-t lg:border p-4 pt-3 overflow-y-auto space-y-3.5"
              style={{
                color: 'var(--polaris-text)',
                paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
              }}
            >
              <div className="polaris-sheet-handle lg:hidden" />
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">调整软件源顺序</h3>
                <button
                  type="button"
                  onClick={closeReorderDrawer}
                  className="px-3.5 py-1 rounded-full text-xs font-semibold polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-primary-bg)',
                    color: 'var(--polaris-primary-fg)'
                  }}
                >
                  完成
                </button>
              </div>

              <div
                className="rounded-2xl border divide-y overflow-hidden"
                style={{
                  backgroundColor: 'var(--polaris-surface)',
                  borderColor: 'var(--polaris-border)'
                }}
              >
                {reorderDraftIds.map((id) => {
                  const src = customSources.find((s) => s.id === id);
                  if (!src) return null;
                  const st = sourceStates[src.id];
                  const displayName = st?.sourceName || src.name;
                  const appCount = st?.apps?.length;
                  const isDragging = draggingSourceId === src.id;
                  return (
                    <div
                      key={src.id}
                      ref={(el) => {
                        reorderRowRefs.current[src.id] = el;
                      }}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 select-none"
                      style={{
                        borderColor: 'var(--polaris-border)',
                        position: 'relative',
                        zIndex: isDragging ? 20 : undefined,
                        backgroundColor: isDragging ? 'var(--polaris-card)' : undefined,
                        borderRadius: isDragging ? '12px' : undefined,
                        boxShadow: isDragging ? '0 10px 28px rgba(0, 0, 0, 0.22)' : undefined,
                        transform: isDragging
                          ? `translate3d(0, ${dragOffsetY}px, 0) scale(1.015)`
                          : undefined,
                        transition: isDragging ? 'none' : 'transform 160ms ease'
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <SourceIconBadge
                          name={displayName}
                          iconUrl={st?.sourceIconUrl || src.iconUrl}
                          tintColor={st?.tintColor || src.tintColor}
                          sizeClass="w-8 h-8 rounded-xl text-xs"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate">{displayName}</div>
                          <div
                            className="text-[11px] polaris-num truncate"
                            style={{ color: 'var(--polaris-muted)' }}
                          >
                            {typeof appCount === 'number' ? `${appCount} 款应用` : '未解析'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`拖拽调整 ${displayName} 顺序`}
                        onPointerDown={(e) => handleReorderPointerDown(e, src.id)}
                        onPointerMove={handleReorderPointerMove}
                        onPointerUp={handleReorderPointerEnd}
                        onPointerCancel={handleReorderPointerEnd}
                        className="shrink-0 p-2 -mr-1.5 cursor-grab active:cursor-grabbing"
                        style={{
                          color: 'var(--polaris-muted)',
                          touchAction: 'none'
                        }}
                      >
                        <Menu size={16} strokeWidth={1.75} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
