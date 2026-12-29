import { memo, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Pin,
  Send,
  ShieldCheck,
  Star
} from 'lucide-react';
import { deriveGitHubRepoUrl, fetchReleaseNotesWithStatus } from '@/lib/data';
import {
  cleanReleaseNotesText,
  extractGitHubReleaseTag,
  extractGitHubRepoKey,
  fetchGitHubHistoryReleases,
  fetchLatestGitHubReleaseBody,
  type HistoryReleaseItem
} from '@/lib/githubReleases';
import {
  buildSignerUrl,
  getSignerById,
  isNativeApp,
  openInSignerWithFallback,
  openTelegramUrl,
  recordSignerLaunchAndScheduleResignReminder,
  triggerHaptic
} from '@/lib/native';
import {
  applyMirrorUrl,
  compareVersions,
  formatVersionBadge,
  isPrereleaseVersion,
  isVersionUpdatePending
} from '@/lib/mirror';
import {
  STORAGE_CHANGE_EVENT,
  buildAppFavoriteSnapshot,
  findMatchingFavorite,
  getFavoriteTrackedVersion,
  getLastUsedSigner,
  isAppFavorited,
  markFavoriteInstalled,
  recordDownloadFavorite,
  savePrefs,
  setLastUsedSigner,
  skipFavoriteVersion,
  toggleFavoritePin,
  toggleFavoriteTrackingPaused
} from '@/lib/storage';
import { formatGitHubStars, getAvatarInitial } from '@/lib/format';
import { formatRelativeTime } from '@/lib/time';
import {
  isGitHubAvatarUrl,
  isPolarisSelfApp,
  sanitizeAvatarSrc,
  sanitizeHttpsUrl,
  sanitizeSourceUrl,
  sanitizeTelegramUrl
} from '@/lib/url';
import {
  APP_CATEGORY_META,
  SUPPORTED_PLATFORM_LABELS,
  type AppEntry,
  type FavoriteRecord,
  type IosSignerId,
  type SiteConfig,
  type UserPrefs
} from '@/types/contract';
import ReleaseNotesView from '../ReleaseNotesView';
import SignerPickerModal from './SignerPickerModal';

interface Props {
  app: AppEntry;
  prefs: UserPrefs;
  siteConfig: SiteConfig | null;
  favorites: FavoriteRecord[];
  showCategoryBadge?: boolean;
  showPlatformBadge?: boolean;
  showPinButton?: boolean;
  sourceBadgeLabel?: string;
  auxBadgeLabel?: string;
  liveReleaseNotes?: string;
  onExpandInspect?: () => void;
  isPopping?: boolean;
  onToggleFavorite: (e: React.MouseEvent, app: AppEntry) => void;
  onCopy: (text: string, msg: string) => void;
  onToast?: (msg: string) => void;
  nested?: boolean;
  showDownloadedBanner?: boolean;
  initialExpanded?: boolean;
}

export function formatCompactSize(bytes?: number): string | null {
  if (typeof bytes !== 'number' || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb < 1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const rel = formatRelativeTime(iso);
  if (rel) return rel;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function extractFileNameFromUrl(url: string, fallbackName: string, ext: string): string {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    if (seg && seg.toLowerCase().endsWith(ext)) return decodeURIComponent(seg);
  } catch {
    // ignore
  }
  const clean = fallbackName.replace(/[\\/:*?"<>|\s]+/g, '_').trim() || 'app';
  return clean.toLowerCase().endsWith(ext) ? clean : `${clean}${ext}`;
}

function getStaleWarningLabel(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const days = (Date.now() - ms) / (24 * 60 * 60 * 1000);
  if (days > 365) return '超 1 年未更新';
  return null;
}

const COLLAPSED_NOTES_MAX_PX = 320;
const COLLAPSED_NOTES_THRESHOLD_PX = COLLAPSED_NOTES_MAX_PX + 20;

export function CollapsibleReleaseNotes({ text }: { text: string }) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    setNotesExpanded(false);
  }, [text]);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      setIsOverflowing(el.scrollHeight > COLLAPSED_NOTES_THRESHOLD_PX);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  const collapsed = isOverflowing && !notesExpanded;

  return (
    <div className="space-y-1.5">
      <div
        ref={contentRef}
        className={collapsed ? 'max-h-[320px] overflow-hidden' : undefined}
        style={
          collapsed
            ? {
                maskImage: 'linear-gradient(to bottom, black 78%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, black 78%, transparent 100%)'
              }
            : undefined
        }
      >
        <ReleaseNotesView text={text} />
      </div>
      {isOverflowing && (
        <div className="flex justify-center pt-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setNotesExpanded((prev) => !prev);
            }}
            className="inline-flex items-center justify-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium transition-opacity hover:opacity-80 polaris-btn-press"
            style={{ color: 'var(--polaris-gold)' }}
          >
            <span>{notesExpanded ? '收起' : '展开全文'}</span>
            {notesExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      )}
    </div>
  );
}

function AppCard({
  app,
  prefs,
  siteConfig,
  favorites,
  showCategoryBadge = false,
  showPlatformBadge = false,
  showPinButton = false,
  sourceBadgeLabel,
  auxBadgeLabel,
  liveReleaseNotes,
  onExpandInspect,
  isPopping = false,
  onToggleFavorite,
  onCopy,
  onToast,
  nested = false,
  showDownloadedBanner = false,
  initialExpanded = false
}: Props) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const [hasOpened, setHasOpened] = useState(initialExpanded);
  const [lazyNotesEntry, setLazyNotesEntry] = useState<{ key: string; text: string } | null>(null);
  const [notesStatus, setNotesStatus] = useState<'idle' | 'loading' | 'success' | 'empty' | 'error'>(() =>
    liveReleaseNotes || app.releaseNotes ? 'success' : 'idle'
  );
  const [notesErrorMsg, setNotesErrorMsg] = useState<string>('更新说明加载失败');
  const [notesRetryCount, setNotesRetryCount] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<HistoryReleaseItem[] | null>(null);
  const [iconFailed, setIconFailed] = useState(false);
  const [iconLoaded, setIconLoaded] = useState(false);
  const iconImgRef = useRef<HTMLImageElement | null>(null);
  const [showSignerPicker, setShowSignerPicker] = useState(false);
  const expandInspectCalledRef = useRef(false);
  const isPolarisSelf = isPolarisSelfApp(app);
  const [isLightTheme, setIsLightTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light'
  );

  useEffect(() => {
    setIconFailed(false);
  }, [app.iconUrl]);

  useEffect(() => {
    if (!isPolarisSelf || typeof window === 'undefined') return;
    const sync = () => {
      setIsLightTheme(document.documentElement.getAttribute('data-theme') === 'light');
    };
    sync();
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    window.addEventListener(STORAGE_CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    mq?.addEventListener?.('change', sync);
    return () => {
      window.removeEventListener(STORAGE_CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
      mq?.removeEventListener?.('change', sync);
    };
  }, [isPolarisSelf]);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (initialExpanded) {
      setExpanded(true);
      setHasOpened(true);
    }
  }, [initialExpanded]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const expandInspectRef = useRef(onExpandInspect);
  useEffect(() => {
    expandInspectRef.current = onExpandInspect;
  }, [onExpandInspect]);

  const primary = app.channels[0];
  const rawPrimaryUrl = sanitizeSourceUrl(primary?.url);
  const rawReleaseUrl = sanitizeSourceUrl(primary?.releaseUrl);
  const safeTelegramUrl = sanitizeTelegramUrl(app.telegramUrl);
  const resolvedRepoUrl =
    sanitizeHttpsUrl(app.repoUrl) ||
    deriveGitHubRepoUrl(rawReleaseUrl || rawPrimaryUrl);
  const stableRepoKey =
    app.platform === 'ios' || app.platform === 'android'
      ? extractGitHubRepoKey(resolvedRepoUrl)
      : null;
  const stableReleaseTag =
    extractGitHubReleaseTag(rawPrimaryUrl) || extractGitHubReleaseTag(rawReleaseUrl);
  const notesVersionKey = `${app.canonicalId}::${app.latestVersion || ''}::${stableReleaseTag || ''}`;
  const lazyNotes = lazyNotesEntry?.key === notesVersionKey ? lazyNotesEntry.text : undefined;

  const inlineNotes = liveReleaseNotes || app.releaseNotes;
  const resolvedNotes = inlineNotes || lazyNotes;
  const hasInlineNotes = Boolean(inlineNotes && inlineNotes.trim());

  useEffect(() => {
    if (!expanded) return;
    if (expandInspectRef.current && !expandInspectCalledRef.current) {
      expandInspectCalledRef.current = true;
      expandInspectRef.current();
    }
    if (hasInlineNotes) {
      setNotesStatus('success');
      return;
    }
    if (lazyNotes) {
      setNotesStatus('success');
      return;
    }

    let active = true;
    const bypass = notesRetryCount > 0;
    const runFetch = async () => {
      if (app.platform !== 'ios' && app.platform !== 'android') {
        if (active) setNotesStatus('empty');
        return;
      }

      if (app.hasReleaseNotes) {
        setNotesStatus('loading');
        setNotesErrorMsg('更新说明加载失败');
        const idxRes = await fetchReleaseNotesWithStatus(app.platform, app.canonicalId);
        if (!active) return;
        if (idxRes.status === 'success') {
          setLazyNotesEntry({ key: notesVersionKey, text: idxRes.text });
          setNotesStatus('success');
          return;
        }
        if (stableRepoKey) {
          const ghRes = await fetchLatestGitHubReleaseBody(stableRepoKey, {
            bypassCache: bypass,
            releaseTag: stableReleaseTag
          });
          if (!active) return;
          if (ghRes.status === 'success') {
            setLazyNotesEntry({ key: notesVersionKey, text: ghRes.text });
            setNotesStatus('success');
            return;
          }
          if (ghRes.status === 'empty') {
            setNotesStatus('empty');
            return;
          }
          setNotesErrorMsg(ghRes.message);
          setNotesStatus('error');
          return;
        }
        if (idxRes.status === 'empty') {
          setNotesStatus('empty');
        } else {
          setNotesErrorMsg(idxRes.message);
          setNotesStatus('error');
        }
        return;
      }

      if (stableRepoKey) {
        setNotesStatus('loading');
        setNotesErrorMsg('更新说明加载失败');
        const ghRes = await fetchLatestGitHubReleaseBody(stableRepoKey, {
          bypassCache: bypass,
          releaseTag: stableReleaseTag
        });
        if (!active) return;
        if (ghRes.status === 'success') {
          setLazyNotesEntry({ key: notesVersionKey, text: ghRes.text });
          setNotesStatus('success');
        } else if (ghRes.status === 'empty') {
          setNotesStatus('empty');
        } else {
          setNotesErrorMsg(ghRes.message);
          setNotesStatus('error');
        }
        return;
      }

      setNotesStatus('empty');
    };

    void runFetch();
    return () => {
      active = false;
    };
  }, [expanded, hasInlineNotes, lazyNotes, app.hasReleaseNotes, app.platform, app.canonicalId, stableRepoKey, stableReleaseTag, notesVersionKey, notesRetryCount]);

  const catMeta = APP_CATEGORY_META[app.category] || APP_CATEGORY_META.other;
  const safeIcon =
    isPolarisSelf && isGitHubAvatarUrl(app.iconUrl)
      ? isLightTheme
        ? '/icons/icon-light-192.png?v=22'
        : '/icons/icon-192.png?v=22'
      : sanitizeAvatarSrc(app.iconUrl);
  const showIcon = Boolean(safeIcon && !iconFailed);

  useEffect(() => {
    setIconFailed(false);
    setIconLoaded(false);
    const img = iconImgRef.current;
    if (img && img.complete) {
      if (img.naturalWidth === 0) setIconFailed(true);
      else setIconLoaded(true);
    }
  }, [safeIcon]);

  const actionBaseUrl = rawPrimaryUrl || rawReleaseUrl;
  const mirroredAction = actionBaseUrl
    ? applyMirrorUrl(actionBaseUrl, prefs, siteConfig)
    : null;
  const copyTargetUrl = mirroredAction?.url || resolvedRepoUrl || '';

  const isIosIpa =
    app.platform === 'ios' &&
    primary?.action !== 'page' &&
    Boolean(rawPrimaryUrl && /\.ipa($|\?)/i.test(rawPrimaryUrl));
  const isAndroidApk =
    app.platform === 'android' &&
    primary?.action !== 'page' &&
    Boolean(
      rawPrimaryUrl &&
        (/\.apk(?:$|\?|#)/i.test(rawPrimaryUrl) || primary?.action === 'apk')
    );
  const isDirectPackage = isIosIpa || isAndroidApk;

  // Android without .apk direct link must show 「发布页」, never 「下载」
  const primaryButtonLabel =
    app.platform === 'android' && !isAndroidApk ? '发布页' : isDirectPackage ? '下载' : '打开';

  const activeSigner = getSignerById(getLastUsedSigner(prefs));
  const ipaFileName = isIosIpa && mirroredAction
    ? extractFileNameFromUrl(mirroredAction.originalUrl, app.name, '.ipa')
    : '';
  const signerHref =
    isIosIpa && mirroredAction
      ? buildSignerUrl(activeSigner.id, mirroredAction.url, ipaFileName)
      : null;

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const launchSigner = (signerId: IosSignerId, customIpaUrl?: string, customFileName?: string) => {
    const targetUrl = customIpaUrl || mirroredAction?.url;
    if (!targetUrl || (!customIpaUrl && !isIosIpa)) return;
    const targetName = customFileName || ipaFileName;
    setLastUsedSigner(signerId);
    triggerHaptic('medium');
    void openInSignerWithFallback({
      signerId,
      ipaUrl: targetUrl,
      fileName: targetName,
      onOpened: () => {
        recordSignerLaunchAndScheduleResignReminder();
        if (!customIpaUrl) handleRecordDownload(true);
      },
      onFallbackCopy: (fallbackUrl, message) => {
        onCopy(fallbackUrl, message);
      }
    });
  };

  const favLookup = {
    canonicalId: app.canonicalId,
    name: app.name,
    url: rawPrimaryUrl,
    repoUrl: resolvedRepoUrl
  };
  const isFav = isAppFavorited(favorites, favLookup);
  const favRecord = findMatchingFavorite(favorites, favLookup);
  const rawVersion = app.latestVersion || primary?.version || '';
  const trackedVer = favRecord ? getFavoriteTrackedVersion(favRecord) : undefined;
  const isTrackingPaused = Boolean(favRecord?.trackingPaused);
  const hasUpdate =
    !isTrackingPaused &&
    isVersionUpdatePending(trackedVer, rawVersion, favRecord?.ignoredVersion);
  const isRisingBadge = !showDownloadedBanner && !hasUpdate && app.radarBadge === 'rising';
  const verStatus = compareVersions(trackedVer, rawVersion);
  const isSkippedThisVersion = Boolean(
    !isTrackingPaused &&
      !hasUpdate &&
      verStatus === 'update' &&
      favRecord?.ignoredVersion &&
      rawVersion &&
      compareVersions(favRecord.ignoredVersion, rawVersion) !== 'update'
  );
  const trackedVerText = formatVersionBadge(trackedVer);

  const versionText = formatVersionBadge(rawVersion);
  const showUpdateBanner = Boolean(
    showDownloadedBanner && favRecord && hasUpdate && trackedVerText && versionText
  );
  const sizeText = formatCompactSize(primary?.sizeBytes);

  const releaseDateSource = app.versionDate || app.updatedAt || primary?.releasedAt;
  const staleWarning = showDownloadedBanner ? getStaleWarningLabel(releaseDateSource) : null;
  const releaseAgeMs = releaseDateSource ? Date.now() - Date.parse(releaseDateSource) : Number.NaN;
  const hasRealPackageAsset =
    isDirectPackage || primary?.action === 'ipa' || primary?.action === 'apk';
  const isReleasedWithin24h =
    !staleWarning &&
    hasRealPackageAsset &&
    Number.isFinite(releaseAgeMs) &&
    releaseAgeMs >= 0 &&
    releaseAgeMs <= 24 * 60 * 60 * 1000;
  const timeSource = releaseDateSource || primary?.lastCheckedAt;
  const dateRight = staleWarning || formatShortDate(timeSource);
  const starsText = formatGitHubStars(app.stars);
  const historyRepoKey =
    app.platform === 'ios' || app.platform === 'android'
      ? extractGitHubRepoKey(resolvedRepoUrl)
      : null;

  const handleToggleHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!historyRepoKey || (app.platform !== 'ios' && app.platform !== 'android')) return;
    const nextOpen = !historyOpen;
    setHistoryOpen(nextOpen);
    if (!nextOpen || historyItems !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    void fetchGitHubHistoryReleases(historyRepoKey, app.platform)
      .then((res) => {
        if (res.ok) setHistoryItems(res.items);
        else setHistoryError(res.message);
      })
      .finally(() => setHistoryLoading(false));
  };

  const handleRecordDownload = (skipHaptic = false) => {
    if (!skipHaptic) triggerHaptic('medium');
    if (!actionBaseUrl) return;
    recordDownloadFavorite({
      type: 'app',
      id: app.canonicalId,
      canonicalId: app.canonicalId,
      version: rawVersion || undefined,
      snapshot: buildAppFavoriteSnapshot(app)
    });
    if (onToast && mirroredAction?.mirrored) {
      onToast(`已通过 ${mirroredAction.mirrorLabel} 打开`);
    }
  };

  const iconInitial = getAvatarInitial(app.name);
  const iconEl = showIcon ? (
    <div
      className="relative w-10 h-10 rounded-[22.5%] overflow-hidden shrink-0 flex items-center justify-center text-sm font-bold"
      style={{
        backgroundColor: 'var(--polaris-surface)',
        color: 'var(--polaris-text)',
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)'
      }}
    >
      {!iconLoaded && <span aria-hidden="true">{iconInitial}</span>}
      <img
        ref={iconImgRef}
        src={safeIcon}
        alt={app.name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) setIconFailed(true);
          else setIconLoaded(true);
        }}
        onError={() => setIconFailed(true)}
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-150 ${
          iconLoaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[22.5%]"
        style={{ boxShadow: 'var(--polaris-icon-ring)' }}
      />
    </div>
  ) : (
    <div
      className="w-10 h-10 rounded-[22.5%] flex items-center justify-center text-sm font-bold shrink-0"
      style={{
        backgroundColor: 'var(--polaris-surface)',
        color: 'var(--polaris-text)',
        boxShadow: 'var(--polaris-icon-ring), 0 2px 6px rgba(0, 0, 0, 0.08)'
      }}
    >
      {iconInitial}
    </div>
  );

  return (
    <>
    <article
      data-nested-app-card={nested ? 'true' : undefined}
      aria-expanded={expanded}
      onClick={(e) => {
        if ((e.target as HTMLElement | null)?.closest('a, button, input, pre, code')) return;
        if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) return;
        setExpanded((prev) => {
          const next = !prev;
          if (next) setHasOpened(true);
          return next;
        });
      }}
      className={`border cursor-pointer space-y-2.5 ${
        nested ? 'rounded-xl px-2.5 py-3' : 'polaris-card polaris-card-press p-4'
      } ${showDownloadedBanner && hasUpdate ? 'polaris-card-updatable' : ''}`}
      style={
        nested
          ? { backgroundColor: 'var(--polaris-surface)', borderColor: 'var(--polaris-border)' }
          : undefined
      }
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          {resolvedRepoUrl ? (
            <a
              href={resolvedRepoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`打开 ${app.name} 官方仓库`}
              title="查看官方仓库"
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 transition-opacity hover:opacity-85"
            >
              {iconEl}
            </a>
          ) : (
            <div className="shrink-0">{iconEl}</div>
          )}

          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-sm font-semibold leading-snug">{app.name}</h2>
              {app.isOfficial ? (
                <span
                  title="开发者官方源"
                  aria-label="开发者官方源"
                  className="inline-flex items-center shrink-0"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                </span>
              ) : (
                safeTelegramUrl && (
                  <span
                    title="含 Telegram 源/直达"
                    aria-label="含 Telegram 源/直达"
                    className="inline-flex items-center shrink-0"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                  </span>
                )
              )}
              {isRisingBadge && (
                <span
                  title="近期蹿升"
                  aria-label="近期蹿升"
                  className="inline-flex items-center shrink-0"
                  style={{ color: 'var(--polaris-flame)' }}
                >
                  <Flame className="w-3.5 h-3.5 shrink-0" fill="currentColor" />
                </span>
              )}
              {auxBadgeLabel && (
                <span
                  className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] border font-medium"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-muted)'
                  }}
                >
                  {auxBadgeLabel}
                </span>
              )}
              {hasUpdate && !showUpdateBanner && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] border font-medium"
                  style={{
                    backgroundColor: 'var(--polaris-gold-soft)',
                    borderColor: 'var(--polaris-gold-border)',
                    color: 'var(--polaris-gold)'
                  }}
                >
                  可更新
                </span>
              )}
            </div>

            {app.author && (
              <div className="text-[11px] truncate" style={{ color: 'var(--polaris-muted)' }}>
                {app.author}
              </div>
            )}

            {app.summary && (
              <p
                className={`text-xs leading-relaxed pt-0.5 break-words ${
                  expanded ? 'line-clamp-4' : 'line-clamp-2'
                }`}
                style={{ color: 'var(--polaris-muted)' }}
              >
                {app.summary}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-1.5">
          {showPinButton && favRecord?.pinned && (
            <button
              type="button"
              aria-label={`取消置顶 ${app.name}`}
              title="取消置顶"
              onClick={(e) => {
                e.stopPropagation();
                if (toggleFavoritePin(favRecord.canonicalId) === null) {
                  onToast?.('本地存储空间不足，操作未保存');
                  return;
                }
                triggerHaptic('light');
                onToast?.(`已取消置顶 ${app.name}`);
              }}
              className="w-6 h-6 rounded-full border inline-flex items-center justify-center transition-colors"
              style={{
                backgroundColor: 'var(--polaris-gold-soft)',
                borderColor: 'var(--polaris-gold-border)',
                color: 'var(--polaris-gold)'
              }}
            >
              <Pin size={11} fill="currentColor" />
            </button>
          )}
          {starsText && (
            <span
              className="shrink-0 inline-flex items-center gap-0.5 text-[11px] font-medium polaris-num"
              style={{ color: 'var(--polaris-star-fg)' }}
              title={`GitHub 星标 ${starsText}`}
            >
              <Star
                size={11}
                fill="currentColor"
                strokeWidth={0}
                aria-hidden="true"
                style={{ color: 'var(--polaris-gold)' }}
              />
              <span>{starsText}</span>
            </span>
          )}
        </div>
      </div>

      {/* 收藏页异常高亮条：仅「有新版本且未暂停追踪」时在主卡显示，常态收进展开区 */}
      {showUpdateBanner && favRecord && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] polaris-num"
          style={{
            backgroundColor: 'var(--polaris-gold-soft)',
            borderColor: 'var(--polaris-gold-border)',
            color: 'var(--polaris-gold)'
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(true);
              setHasOpened(true);
            }}
            className="min-w-0 truncate text-left underline decoration-dotted underline-offset-2 font-medium"
            title="点击查看更新日志"
          >
            有新版本 {trackedVerText} → {versionText}
          </button>
          {rawVersion && (
            <div className="shrink-0 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!markFavoriteInstalled(favRecord.canonicalId, rawVersion)) {
                    onToast?.('本地存储空间不足，操作未保存');
                    return;
                  }
                  triggerHaptic('medium');
                  onToast?.(`已标为最新 ${versionText}`);
                }}
                className="px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap polaris-btn-press"
                style={{
                  backgroundColor: 'var(--polaris-card)',
                  borderColor: 'var(--polaris-gold-border)',
                  color: 'var(--polaris-gold)'
                }}
              >
                标记已更
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!skipFavoriteVersion(favRecord.canonicalId, rawVersion)) {
                    onToast?.('本地存储空间不足，操作未保存');
                    return;
                  }
                  triggerHaptic('light');
                  onToast?.(`已跳过 ${versionText}，下个新版将自动提醒`);
                }}
                className="px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--polaris-surface)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-muted)'
                }}
              >
                跳过
              </button>
            </div>
          )}
        </div>
      )}

      {/* 极简纯文字元数据行（左对齐图标左边缘，消灭胶囊汤） */}
      {(() => {
        const isPrerelease = isPrereleaseVersion(rawVersion);
        const hasPackageAsset = primary?.action === 'ipa' || primary?.action === 'apk';
        const beforeVerParts = [
          showPlatformBadge && hasPackageAsset
            ? primary.action === 'apk'
              ? 'APK'
              : 'IPA'
            : '',
          sourceBadgeLabel ? `来自 ${sourceBadgeLabel}` : '',
          showCategoryBadge ? catMeta.label : ''
        ].filter(Boolean);
        const afterVerParts = [sizeText].filter(Boolean);
        const coreParts = [...beforeVerParts, versionText, ...afterVerParts].filter(Boolean);
        const dateText = !staleWarning ? dateRight : '';
        if (coreParts.length === 0 && !dateText && !staleWarning) return null;
        return (
          <div
            className="flex items-center gap-1 min-w-0 text-[12px] leading-snug polaris-num"
            style={{ color: 'var(--polaris-muted)' }}
          >
            {isPrerelease && versionText ? (
              <span className="min-w-0 flex items-center gap-1 truncate">
                {beforeVerParts.length > 0 && (
                  <span className="truncate">{`${beforeVerParts.join(' · ')} · `}</span>
                )}
                <span className="shrink-0 whitespace-nowrap">{versionText}</span>
                <span
                  className="shrink-0 px-1 py-[0.5px] rounded text-[10px] font-medium leading-tight border"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-amber)'
                  }}
                >
                  测试版
                </span>
                {afterVerParts.length > 0 && (
                  <span className="truncate">{`· ${afterVerParts.join(' · ')}`}</span>
                )}
              </span>
            ) : (
              coreParts.length > 0 && (
                <span className="min-w-0 truncate">{coreParts.join(' · ')}</span>
              )
            )}
            {dateText && (
              <span className="shrink-0 whitespace-nowrap">
                {coreParts.length > 0 ? '· ' : ''}
                <span
                  className={isReleasedWithin24h ? 'font-medium' : undefined}
                  style={isReleasedWithin24h ? { color: 'var(--polaris-gold)' } : undefined}
                >
                  {dateText}
                </span>
              </span>
            )}
            {staleWarning && (
              <span
                className="shrink-0 whitespace-nowrap text-[11px]"
                style={{ color: 'var(--polaris-muted)' }}
              >
                {coreParts.length > 0 ? '· ' : ''}
                {staleWarning}
              </span>
            )}
          </div>
        );
      })()}

      {/* 直接操作栏：收藏 / 复制 / (iOS .ipa 转 LCSign) / 下载或发布页 */}
      <div
        className="pt-2 border-t space-y-1.5"
        style={{ borderColor: 'var(--polaris-border)' }}
      >
        {(() => {
          const hasSplitSigner = Boolean(signerHref && mirroredAction);
          return (
            <div className="flex items-center justify-between gap-1.5 flex-nowrap">
              <div className={`flex items-center shrink-0 flex-nowrap ${nested ? 'gap-1' : 'gap-1.5'}`}>
                <button
                  type="button"
                  aria-label={isFav ? `取消收藏 ${app.name}` : `收藏 ${app.name}`}
                  title={isFav ? '取消收藏' : '收藏'}
                  onClick={(e) => onToggleFavorite(e, app)}
                  className={`inline-flex items-center justify-center gap-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-btn-press ${
                    nested ? 'px-2.5 py-1' : 'px-3 py-1'
                  } ${isPopping ? 'polaris-pop' : ''}`}
                  style={
                    isFav
                      ? {
                          backgroundColor: 'var(--polaris-gold-soft)',
                          color: 'var(--polaris-amber)'
                        }
                      : {
                          backgroundColor: 'var(--polaris-action-bg)',
                          color: 'var(--polaris-text)'
                        }
                  }
                >
                  <Bookmark size={11} fill={isFav ? 'currentColor' : 'none'} />
                  <span>{isFav ? '已收藏' : '收藏'}</span>
                </button>

                {copyTargetUrl && (
                  <button
                    type="button"
                    aria-label={`复制 ${app.name} 直链`}
                    title="复制下载直链"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopy(
                        copyTargetUrl,
                        mirroredAction?.mirrored
                          ? `已复制直链（${mirroredAction.mirrorLabel}）`
                          : '已复制下载直链'
                      );
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-btn-press ${
                      nested ? 'px-2.5 py-1' : 'px-3 py-1'
                    }`}
                    style={{
                      backgroundColor: 'var(--polaris-action-bg)',
                      color: 'var(--polaris-text)'
                    }}
                  >
                    <Copy size={11} />
                    <span>复制</span>
                  </button>
                )}

                {hasSplitSigner && mirroredAction && (
                  <a
                    href={mirroredAction.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isDirectPackage) handleRecordDownload();
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-btn-press ${
                      nested ? 'px-2.5 py-1' : 'px-3 py-1'
                    }`}
                    style={{
                      backgroundColor: 'var(--polaris-action-bg)',
                      color: 'var(--polaris-text)'
                    }}
                  >
                    {isDirectPackage ? <Download size={11} /> : <ExternalLink size={11} />}
                    <span>{primaryButtonLabel}</span>
                  </a>
                )}
              </div>

              <div className="shrink-0 flex items-center flex-nowrap">
                {hasSplitSigner && signerHref ? (
                  <div
                    className="inline-flex items-stretch rounded-full overflow-hidden select-none shrink-0 shadow-sm polaris-btn-press"
                    style={{
                      backgroundColor: 'var(--polaris-primary-bg)',
                      color: 'var(--polaris-primary-fg)'
                    }}
                  >
                    <a
                      href={signerHref}
                      title={`用 ${activeSigner.name} 打开（短按直接唤起，长按或点右侧箭头切换）`}
                      onPointerDown={(e) => {
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        cancelLongPress();
                        longPressTriggeredRef.current = false;
                        pressStartRef.current = { x: e.clientX, y: e.clientY };
                        longPressTimerRef.current = window.setTimeout(() => {
                          longPressTimerRef.current = null;
                          longPressTriggeredRef.current = true;
                          triggerHaptic('medium');
                          setShowSignerPicker(true);
                        }, 450);
                      }}
                      onPointerMove={(e) => {
                        if (!pressStartRef.current) return;
                        const dx = Math.abs(e.clientX - pressStartRef.current.x);
                        const dy = Math.abs(e.clientY - pressStartRef.current.y);
                        if (dx > 10 || dy > 10) cancelLongPress();
                      }}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelLongPress();
                        longPressTriggeredRef.current = true;
                        setShowSignerPicker(true);
                      }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        launchSigner(activeSigner.id);
                      }}
                      className={`inline-flex items-center py-1 text-[11px] font-semibold whitespace-nowrap touch-manipulation transition-opacity hover:opacity-90 ${
                        nested ? 'pl-2 pr-1.5' : 'pl-2.5 pr-1.5'
                      }`}
                    >
                      <span>{activeSigner.shortLabel}</span>
                    </a>
                    <button
                      type="button"
                      aria-label="切换签名工具"
                      title="切换默认签名工具"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('medium');
                        setShowSignerPicker(true);
                      }}
                      className="inline-flex items-center justify-center px-1.5 py-1 border-l whitespace-nowrap transition-opacity hover:opacity-85"
                      style={{ borderColor: 'var(--polaris-primary-divider)' }}
                    >
                      <ChevronDown size={12} />
                    </button>
                  </div>
                ) : (
                  mirroredAction && (
                    <a
                      href={mirroredAction.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isDirectPackage) handleRecordDownload();
                      }}
                      className={`inline-flex items-center gap-1 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 shadow-sm polaris-btn-press ${
                        nested ? 'px-2.5' : 'px-3'
                      }`}
                      style={{
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)'
                      }}
                    >
                      {isDirectPackage ? <Download size={12} /> : <ExternalLink size={12} />}
                      <span>{primaryButtonLabel}</span>
                    </a>
                  )
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* 展开当前版更新说明（平滑过渡 + 按需懒加载 + Markdown 渲染） */}
      {hasOpened && (
        <div className="polaris-collapse" data-open={expanded ? 'true' : 'false'}>
          <div className="polaris-collapse-inner">
            <div
              className="pt-2.5 border-t space-y-2 text-xs polaris-fade-in"
              style={{ borderColor: 'var(--polaris-border)' }}
            >
              {favRecord && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b text-[11px] polaris-num"
                  style={{ borderColor: 'var(--polaris-border)' }}
                >
                  <span
                    className="min-w-0 truncate"
                    style={{ color: hasUpdate ? 'var(--polaris-gold)' : 'var(--polaris-muted)' }}
                  >
                    {isTrackingPaused
                      ? '已暂停追踪'
                      : hasUpdate && versionText
                        ? `有新版本 ${trackedVerText} → ${versionText}`
                        : isSkippedThisVersion && versionText
                          ? `已跳过 ${versionText}`
                          : trackedVerText
                            ? `已追踪 ${trackedVerText}`
                            : '已收藏'}
                  </span>
                  <div className="shrink-0 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const pinned = toggleFavoritePin(favRecord.canonicalId);
                        if (pinned === null) {
                          onToast?.('本地存储空间不足，操作未保存');
                          return;
                        }
                        triggerHaptic('light');
                        onToast?.(pinned ? `已置顶 ${app.name}` : `已取消置顶 ${app.name}`);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap transition-colors"
                      style={
                        favRecord.pinned
                          ? {
                              backgroundColor: 'var(--polaris-gold-soft)',
                              borderColor: 'var(--polaris-gold-border)',
                              color: 'var(--polaris-gold)'
                            }
                          : {
                              backgroundColor: nested ? 'var(--polaris-card)' : 'var(--polaris-surface)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-muted)'
                            }
                      }
                    >
                      <Pin size={10} fill={favRecord.pinned ? 'currentColor' : 'none'} />
                      <span>{favRecord.pinned ? '取消置顶' : '置顶'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const paused = toggleFavoriteTrackingPaused(favRecord.canonicalId);
                        if (paused === null) {
                          onToast?.('本地存储空间不足，操作未保存');
                          return;
                        }
                        triggerHaptic('light');
                        onToast?.(paused ? '已暂停更新提醒' : '已恢复更新追踪');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap transition-colors"
                      style={
                        isTrackingPaused
                          ? {
                              backgroundColor: 'var(--polaris-gold-soft)',
                              borderColor: 'var(--polaris-gold-border)',
                              color: 'var(--polaris-gold)'
                            }
                          : {
                              backgroundColor: nested ? 'var(--polaris-card)' : 'var(--polaris-surface)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-muted)'
                            }
                      }
                    >
                      {isTrackingPaused ? <Bell size={10} /> : <BellOff size={10} />}
                      <span>{isTrackingPaused ? '恢复追踪' : '暂停追踪'}</span>
                    </button>
                  </div>
                </div>
              )}
              <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                更新说明
              </div>
              {notesStatus === 'loading' ? (
                <div className="space-y-1.5 py-1 animate-pulse">
                  <div className="h-3 w-4/5 rounded" style={{ backgroundColor: 'var(--polaris-surface)' }} />
                  <div className="h-3 w-3/5 rounded" style={{ backgroundColor: 'var(--polaris-surface)' }} />
                </div>
              ) : notesStatus === 'error' ? (
                <div className="flex items-center justify-between gap-2 py-0.5 text-[11px]">
                  <span style={{ color: 'var(--polaris-muted)' }}>{notesErrorMsg}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setNotesRetryCount((c) => c + 1);
                    }}
                    className="shrink-0 px-2.5 py-0.5 rounded-full border font-medium transition-opacity hover:opacity-85"
                    style={{
                      backgroundColor: nested ? 'var(--polaris-card)' : 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-text)'
                    }}
                  >
                    重试
                  </button>
                </div>
              ) : (() => {
                const cleanedNotes = cleanReleaseNotesText(resolvedNotes);
                if (notesStatus === 'empty' || !cleanedNotes) {
                  return (
                    <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                      该版本暂无更新说明
                    </p>
                  );
                }
                return <CollapsibleReleaseNotes text={cleanedNotes} />;
              })()}

              {Array.isArray(app.supportedPlatforms) && app.supportedPlatforms.length >= 2 && (
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  支持平台：
                  {app.supportedPlatforms
                    .map((p) => SUPPORTED_PLATFORM_LABELS[p] || p)
                    .join(' · ')}
                </p>
              )}

              {(historyRepoKey || resolvedRepoUrl || safeTelegramUrl) && (
                <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--polaris-border)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    {historyRepoKey ? (
                      <button
                        type="button"
                        aria-expanded={historyOpen}
                        onClick={handleToggleHistory}
                        className="inline-flex items-center gap-1 py-1 text-xs font-medium no-underline whitespace-nowrap transition-opacity hover:opacity-80"
                        style={{ color: historyOpen ? 'var(--polaris-text)' : 'var(--polaris-muted)' }}
                      >
                        <span>历史版本</span>
                        {historyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    ) : (
                      <span />
                    )}

                    {(safeTelegramUrl || resolvedRepoUrl) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {safeTelegramUrl && (
                          <a
                            href={safeTelegramUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerHaptic('light');
                              if (isNativeApp() && !e.defaultPrevented) {
                                e.preventDefault();
                                void openTelegramUrl(safeTelegramUrl);
                              }
                            }}
                            className="inline-flex items-center gap-1 py-1 text-xs font-medium no-underline whitespace-nowrap transition-opacity hover:opacity-80"
                            style={{ color: 'var(--polaris-muted)' }}
                          >
                            <Send size={11} />
                            <span>Telegram</span>
                          </a>
                        )}
                        {resolvedRepoUrl && (
                          <a
                            href={resolvedRepoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 py-1 text-xs font-medium no-underline whitespace-nowrap transition-opacity hover:opacity-80"
                            style={{ color: 'var(--polaris-muted)' }}
                          >
                            <span>官方仓库</span>
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {historyRepoKey && historyOpen && (
                    <div className="space-y-1.5">
                      {historyLoading && (
                        <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          正在读取最近 5 个 Release 资产...
                        </p>
                      )}
                      {!historyLoading && historyError && (
                        <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          {historyError}
                        </p>
                      )}
                      {!historyLoading && !historyError && historyItems && historyItems.length === 0 && (
                        <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          最近 5 个 Release 中暂无匹配安装包资产。
                        </p>
                      )}
                      {!historyLoading && historyItems && historyItems.length > 0 && (
                        <div className="space-y-1.5">
                          {historyItems.map((rel) => {
                            const relMirrored = applyMirrorUrl(rel.assetUrl, prefs, siteConfig);
                            const relSize = formatCompactSize(rel.assetSize);
                            const relVer = formatVersionBadge(rel.version);
                            return (
                              <div
                                key={rel.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] polaris-num"
                                style={{
                                  backgroundColor: nested ? 'var(--polaris-card)' : 'var(--polaris-surface)',
                                  borderColor: 'var(--polaris-border)'
                                }}
                              >
                                <div className="min-w-0 flex items-center gap-1.5 truncate">
                                  <span className="font-medium" style={{ color: 'var(--polaris-text)' }}>
                                    {relVer}
                                  </span>
                                  {relSize && (
                                    <span style={{ color: 'var(--polaris-muted)' }}>{relSize}</span>
                                  )}
                                  {rel.publishedAt && (
                                    <span className="truncate opacity-80" style={{ color: 'var(--polaris-muted)' }}>
                                      {formatShortDate(rel.publishedAt)}
                                    </span>
                                  )}
                                </div>
                                <div className="shrink-0 flex items-center gap-1.5">
                                  {app.platform === 'ios' && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        launchSigner(activeSigner.id, relMirrored.url, rel.assetName);
                                      }}
                                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold polaris-btn-press"
                                      style={{
                                        backgroundColor: 'var(--polaris-primary-bg)',
                                        color: 'var(--polaris-primary-fg)'
                                      }}
                                    >
                                      转签
                                    </button>
                                  )}
                                  <a
                                    href={relMirrored.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      triggerHaptic('medium');
                                    }}
                                    className="px-2 py-0.5 rounded-full text-[10px] font-medium polaris-btn-press"
                                    style={{
                                      backgroundColor: 'var(--polaris-action-bg)',
                                      color: 'var(--polaris-text)'
                                    }}
                                  >
                                    下载
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </article>

    {showSignerPicker && isIosIpa && (
      <SignerPickerModal
        mode="launch"
        activeSignerId={activeSigner.id}
        appName={app.name}
        onClose={() => setShowSignerPicker(false)}
        onSetDefault={(chosenId) => {
          savePrefs({ defaultSigner: chosenId });
          setLastUsedSigner(chosenId);
          const chosen = getSignerById(chosenId);
          onToast?.(`已设为默认签名工具：${chosen.name}`);
        }}
        onSelect={(chosenId) => {
          savePrefs({ defaultSigner: chosenId });
          setLastUsedSigner(chosenId);
          setShowSignerPicker(false);
          const chosen = getSignerById(chosenId);
          onToast?.(`已设为默认签名工具：${chosen.name}`);
          launchSigner(chosenId);
        }}
      />
    )}
    </>
  );
}

export default memo(AppCard);
