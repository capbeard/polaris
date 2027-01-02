import { memo, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Pin,
  Send,
  ShieldCheck,
  Star,
  X
} from 'lucide-react';
import {
  deriveGitHubRepoUrl,
  fetchReleaseNotesWithStatus,
  getAppMaintenanceBadge
} from '@/lib/data';
import { getAppInstallHints } from '@/lib/altsource';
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
  resolvePrimarySignerId,
  triggerHaptic
} from '@/lib/native';
import { useIpaDownload } from '@/lib/native/useIpaDownload';
import {
  applyMirrorUrl,
  buildMirrorDownloadCandidates,
  compareVersions,
  formatVersionBadge,
  formatVersionUpgradeText,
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
import { isBlankIcon } from '@/lib/iconProbe';
import { getCategoryLabel, useLocale } from '@/lib/i18n';
import { formatRelativeTime, isRecentUpdateTimestamp } from '@/lib/time';
import {
  isGitHubAvatarUrl,
  isPolarisSelfApp,
  sanitizeAvatarSrc,
  sanitizeHttpsUrl,
  sanitizeSourceUrl,
  sanitizeTelegramUrl
} from '@/lib/url';
import { APP_VERSION } from '@/lib/version';
import {
  SUPPORTED_PLATFORM_LABELS,
  type AppEntry,
  type FavoriteRecord,
  type IosSignerId,
  type ResolvedLocale,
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
  /** Amber stale warning; disabled for external software source cards. */
  showStaleWarning?: boolean;
  /** Subtle warm amber text tint on the right-hand date when updated today / within 24h. */
  highlightRecentDate?: boolean;
  sourceBadgeLabel?: string;
  auxBadgeLabel?: string;
  liveReleaseNotes?: string;
  onExpandInspect?: () => void;
  isPopping?: boolean;
  onToggleFavorite: (e: React.MouseEvent, app: AppEntry) => void;
  onCopy: (text: string, msg: string, opts?: { skipHaptic?: boolean }) => void;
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

export function formatShortDate(iso?: string, locale: ResolvedLocale = 'zh-CN'): string {
  if (!iso) return '';
  const rel = formatRelativeTime(iso, locale);
  if (rel) return rel;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function extractFileNameFromUrl(url: string, fallbackName: string, ext: string): string {
  const normalizedExt = ext.toLowerCase();
  const matchesExt = (name: string): boolean => {
    const lower = name.toLowerCase();
    if (normalizedExt === '.ipa') {
      return lower.endsWith('.ipa') || lower.endsWith('.tipa');
    }
    return lower.endsWith(normalizedExt);
  };
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    if (seg) {
      const decoded = decodeURIComponent(seg);
      if (matchesExt(decoded)) return decoded;
    }
  } catch {
    // ignore
  }
  const clean = fallbackName.replace(/[\\/:*?"<>|\s]+/g, '_').trim() || 'app';
  return matchesExt(clean) ? clean : `${clean}${ext}`;
}

const COLLAPSED_NOTES_MAX_PX = 320;
const COLLAPSED_NOTES_THRESHOLD_PX = COLLAPSED_NOTES_MAX_PX + 20;

export function CollapsibleReleaseNotes({
  text,
  headerTitle
}: {
  text: string;
  headerTitle?: string;
}) {
  const { t } = useLocale();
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
        <ReleaseNotesView text={text} headerTitle={headerTitle} />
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
            <span>{notesExpanded ? t('card.collapse') : t('card.expandFull')}</span>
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
  showStaleWarning = true,
  highlightRecentDate = false,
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
  const { locale, t } = useLocale();
  const [expanded, setExpanded] = useState(initialExpanded);
  const [hasOpened, setHasOpened] = useState(initialExpanded);
  const cardRef = useRef<HTMLElement | null>(null);
  const prevExpandedRef = useRef(initialExpanded);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [lazyNotesEntry, setLazyNotesEntry] = useState<{ key: string; text: string } | null>(null);
  const [notesStatus, setNotesStatus] = useState<'idle' | 'loading' | 'success' | 'empty' | 'error'>(() =>
    liveReleaseNotes || app.releaseNotes ? 'success' : 'idle'
  );
  const [notesErrorMsg, setNotesErrorMsg] = useState<string>('');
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
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const wasExpanded = prevExpandedRef.current;
    prevExpandedRef.current = expanded;
    if (!expanded || wasExpanded || typeof window === 'undefined') return;
    let rafId: number | null = null;
    const timerId = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(() => {
        const el = cardRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const bottomNavClearance = 96;
        const safeBottom = window.innerHeight - bottomNavClearance;
        if (rect.bottom > safeBottom) {
          const overflow = rect.bottom - safeBottom;
          const maxScroll = Math.max(0, rect.top - 16);
          const delta = Math.min(overflow, maxScroll);
          if (delta > 8) {
            window.scrollBy({ top: delta, behavior: 'smooth' });
          }
        }
      });
    }, 220);
    return () => {
      window.clearTimeout(timerId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [expanded]);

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
  const rawRepoUrl =
    sanitizeHttpsUrl(app.repoUrl) ||
    deriveGitHubRepoUrl(rawReleaseUrl || rawPrimaryUrl);
  const repoTelegramUrl = sanitizeTelegramUrl(rawRepoUrl);
  const safeTelegramUrl = sanitizeTelegramUrl(app.telegramUrl) || repoTelegramUrl;
  const resolvedRepoUrl = repoTelegramUrl ? undefined : rawRepoUrl;
  const stableRepoKey =
    app.platform === 'ios' ? extractGitHubRepoKey(resolvedRepoUrl) : null;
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
      if (app.platform !== 'ios') {
        if (active) setNotesStatus('empty');
        return;
      }

      if (app.hasReleaseNotes) {
        setNotesStatus('loading');
        setNotesErrorMsg('');
        const idxRes = await fetchReleaseNotesWithStatus('ios', app.canonicalId);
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
        setNotesErrorMsg('');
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

  const catLabel = getCategoryLabel(app.category, locale);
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
      else {
        setIconLoaded(true);
        void isBlankIcon(safeIcon || '', img).then((b) => {
          if (b) setIconFailed(true);
        });
      }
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
    Boolean(rawPrimaryUrl && /\.t?ipa(?:$|\?|#)/i.test(rawPrimaryUrl));
  const isDirectPackage = isIosIpa;

  const installHints = getAppInstallHints(app, isIosIpa ? rawPrimaryUrl : undefined);
  const installHintText =
    installHints.includes('trollstore') && installHints.includes('jit')
      ? t('card.installHintBoth')
      : installHints.includes('trollstore')
        ? t('card.installHintTrollStore')
        : installHints.includes('jit')
          ? t('card.installHintJit')
          : '';

  const primaryButtonLabel = isDirectPackage ? t('card.download') : t('card.open');

  const isTrollStoreAutoRouted = isIosIpa && installHints.includes('trollstore');
  const activeSigner = getSignerById(
    resolvePrimarySignerId(getLastUsedSigner(prefs), installHints),
    prefs.customSigner,
    locale
  );
  const ipaFileName = isIosIpa && mirroredAction
    ? extractFileNameFromUrl(mirroredAction.originalUrl, app.name, '.ipa')
    : '';
  const signerHref =
    isIosIpa && mirroredAction
      ? buildSignerUrl(activeSigner.id, mirroredAction.url, ipaFileName, prefs.customSigner)
      : null;

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const launchSigner = (
    signerId: IosSignerId,
    customIpaUrl?: string,
    customFileName?: string,
    options?: { skipRemember?: boolean }
  ) => {
    const targetUrl = customIpaUrl || mirroredAction?.url;
    if (!targetUrl || (!customIpaUrl && !isIosIpa)) return;
    const targetName = customFileName || ipaFileName;
    if (!options?.skipRemember) {
      setLastUsedSigner(signerId);
    }
    triggerHaptic('medium');
    void openInSignerWithFallback({
      signerId,
      ipaUrl: targetUrl,
      fileName: targetName,
      customSigner: prefs.customSigner,
      onOpened: () => {
        recordSignerLaunchAndScheduleResignReminder();
        if (!customIpaUrl) handleRecordDownload(true);
      },
      onFallbackCopy: (fallbackUrl, message) => {
        onCopy(fallbackUrl, message);
      },
      onOffline: (message) => onToast?.(message)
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
  const trackedVer = favRecord
    ? isNativeApp() && isPolarisSelf
      ? APP_VERSION
      : getFavoriteTrackedVersion(favRecord)
    : undefined;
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
  const versionUpgradeText =
    favRecord && hasUpdate ? formatVersionUpgradeText(trackedVer, rawVersion) : '';
  const hasVersionUpgrade = Boolean(versionUpgradeText && versionUpgradeText.includes('→'));
  const sizeText = formatCompactSize(primary?.sizeBytes);

  const releaseDateSource = app.versionDate || app.updatedAt || primary?.releasedAt;
  const maintenanceBadge = getAppMaintenanceBadge(
    app,
    releaseDateSource,
    showStaleWarning,
    locale
  );
  const timeSource = releaseDateSource || primary?.lastCheckedAt;
  const dateRight = maintenanceBadge?.label || formatShortDate(timeSource, locale);
  const isRecentDateHighlighted = Boolean(
    highlightRecentDate && !maintenanceBadge && isRecentUpdateTimestamp(releaseDateSource)
  );
  const starsText = formatGitHubStars(app.stars);
  const historyRepoKey =
    app.platform === 'ios' ? extractGitHubRepoKey(resolvedRepoUrl) : null;

  const handleToggleHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!historyRepoKey || app.platform !== 'ios') return;
    const nextOpen = !historyOpen;
    setHistoryOpen(nextOpen);
    if (!nextOpen || historyItems !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    void fetchGitHubHistoryReleases(historyRepoKey, 'ios')
      .then((res) => {
        if (res.ok) setHistoryItems(res.items);
        else setHistoryError(res.message);
      })
      .finally(() => setHistoryLoading(false));
  };

  const ipaDl = useIpaDownload(
    ({ usedMirror }) =>
      onToast?.(t(usedMirror ? 'card.downloadFailedMirror' : 'card.downloadFailed')),
    () => handleRecordDownload(true)
  );
  const handleDirectDownloadClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isDirectPackage || !mirroredAction) return;
    if (ipaDl.downloading) {
      e.preventDefault();
      ipaDl.cancel();
      return;
    }
    const candidates = buildMirrorDownloadCandidates(
      mirroredAction.originalUrl,
      prefs,
      siteConfig
    );
    if (ipaDl.start(candidates, ipaFileName)) {
      e.preventDefault();
      triggerHaptic('medium');
      return;
    }
    handleRecordDownload();
  };
  const downloadProgressLabel =
    ipaDl.percent === null ? null : ipaDl.percent >= 0 ? `${ipaDl.percent}%` : '...';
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
      onToast(t('card.openedViaMirror', { mirror: mirroredAction.mirrorLabel }));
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
          else {
            setIconLoaded(true);
            void isBlankIcon(safeIcon || '', e.currentTarget).then((b) => {
              if (b) setIconFailed(true);
            });
          }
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
      ref={cardRef}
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
      }`}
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
              aria-label={t('card.openRepoAria', { name: app.name })}
              title={t('card.viewRepoTitle')}
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 transition-opacity hover:opacity-85"
            >
              {iconEl}
            </a>
          ) : safeTelegramUrl ? (
            <a
              href={safeTelegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('card.viewOriginalPost')}
              title={t('card.viewOriginalPost')}
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic('light');
                if (isNativeApp() && !e.defaultPrevented) {
                  e.preventDefault();
                  void openTelegramUrl(safeTelegramUrl);
                }
              }}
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
                  title={t('card.officialSource')}
                  aria-label={t('card.officialSource')}
                  className="inline-flex items-center shrink-0"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                </span>
              ) : (
                safeTelegramUrl && (
                  <span
                    title={t('card.hasTelegram')}
                    aria-label={t('card.hasTelegram')}
                    className="inline-flex items-center shrink-0"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                  </span>
                )
              )}
              {isRisingBadge && (
                <span
                  title={t('card.rising')}
                  aria-label={t('card.rising')}
                  className="inline-flex items-center shrink-0 polaris-flame-breath"
                  style={{
                    color: 'var(--polaris-flame)',
                    animationDelay: `-${((app.name.length * 37 + app.name.charCodeAt(0)) % 24) * 0.1}s`
                  }}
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
            </div>

            {app.author && (
              <div className="text-[11px] truncate" style={{ color: 'var(--polaris-muted)' }}>
                {app.author}
              </div>
            )}

            {(locale === 'en' ? app.summaryEn || app.summary : app.summary) && (
              <p
                className={`text-xs leading-relaxed pt-0.5 break-words ${
                  expanded ? 'line-clamp-4' : 'line-clamp-2'
                }`}
                style={{ color: 'var(--polaris-muted)' }}
              >
                {locale === 'en' ? app.summaryEn || app.summary : app.summary}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-1.5">
          {showPinButton && favRecord?.pinned && (
            <button
              type="button"
              aria-label={t('card.unpinAria', { name: app.name })}
              title={t('card.unpin')}
              onClick={(e) => {
                e.stopPropagation();
                if (toggleFavoritePin(favRecord.canonicalId) === null) {
                  onToast?.(t('common.storageWriteFailed'));
                  return;
                }
                triggerHaptic('light');
                onToast?.(t('card.unpinnedToast', { name: app.name }));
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
              title={t('card.starsTitle', { count: starsText })}
            >
              <Star
                size={11}
                fill="currentColor"
                strokeWidth={0}
                aria-hidden="true"
                style={{ color: 'var(--polaris-gh-star)' }}
              />
              <span>{starsText}</span>
            </span>
          )}
        </div>
      </div>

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
          sourceBadgeLabel ? t('card.fromSource', { name: sourceBadgeLabel }) : '',
          showCategoryBadge ? catLabel : ''
        ].filter(Boolean);
        const rawMinOs = typeof app.minOsVersion === 'string' ? app.minOsVersion.trim() : '';
        const minOsLabel = (() => {
          if (!rawMinOs) return '';
          if (/^(ios|ipados)\b/i.test(rawMinOs)) {
            return rawMinOs.endsWith('+') ? rawMinOs : `${rawMinOs}+`;
          }
          const cleaned = rawMinOs.replace(/\.0$/, '');
          return `iOS ${cleaned}${cleaned.endsWith('+') ? '' : '+'}`;
        })();
        const afterVerParts = [sizeText, minOsLabel].filter(Boolean);
        const coreParts = [...beforeVerParts, versionText, ...afterVerParts].filter(Boolean);
        const dateText = !maintenanceBadge ? dateRight : '';
        if (coreParts.length === 0 && !dateText && !maintenanceBadge) return null;
        return (
          <div
            className="flex items-center justify-between gap-2 min-w-0 text-[12px] leading-snug polaris-num"
            style={{ color: 'var(--polaris-muted)' }}
          >
            {hasVersionUpgrade ? (
              <span className="min-w-0 flex items-center gap-1 truncate">
                {beforeVerParts.length > 0 && (
                  <span className="truncate">{`${beforeVerParts.join(' · ')} · `}</span>
                )}
                <span
                  className="shrink-0 whitespace-nowrap font-semibold"
                  style={{ color: 'var(--polaris-gold)' }}
                >
                  {versionUpgradeText}
                </span>
                {isPrerelease && (
                  <span
                    className="shrink-0 px-1 py-[0.5px] rounded text-[10px] font-medium leading-tight border"
                    style={{
                      backgroundColor: 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-amber)'
                    }}
                  >
                    {t('card.prerelease')}
                  </span>
                )}
                {afterVerParts.length > 0 && (
                  <span className="truncate">{`· ${afterVerParts.join(' · ')}`}</span>
                )}
              </span>
            ) : isPrerelease && versionText ? (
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
                  {t('card.prerelease')}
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
              <span
                className="ml-auto shrink-0 whitespace-nowrap text-right"
                style={isRecentDateHighlighted ? { color: 'var(--polaris-amber)' } : undefined}
              >
                {dateText}
              </span>
            )}
            {maintenanceBadge?.kind === 'archived' ? (
              <span
                className="ml-auto shrink-0 whitespace-nowrap px-1.5 py-[1px] rounded text-[10px] font-semibold leading-tight border"
                style={{
                  backgroundColor: 'var(--polaris-surface)',
                  borderColor: 'var(--polaris-flame, #B45309)',
                  color: 'var(--polaris-flame, #B45309)'
                }}
              >
                {maintenanceBadge.label}
              </span>
            ) : maintenanceBadge?.kind === 'stale' ? (
              <span
                className="ml-auto shrink-0 whitespace-nowrap text-right text-[11px] font-semibold"
                style={{ color: 'var(--polaris-flame, #B45309)' }}
              >
                {maintenanceBadge.label}
              </span>
            ) : null}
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
          const pillPad = hasSplitSigner
            ? locale === 'en'
              ? 'px-1.5 py-1 sm:px-2'
              : 'px-2 py-1 sm:px-2.5'
            : 'px-2.5 py-1';
          const pillIconGap = hasSplitSigner ? 'gap-0.5 sm:gap-1' : 'gap-1';
          const leftGap = nested || hasSplitSigner ? 'gap-1 sm:gap-1.5' : 'gap-1.5';
          return (
            <div className="flex items-center justify-between gap-1 sm:gap-1.5 flex-nowrap">
              <div className={`flex items-center shrink-0 flex-nowrap ${leftGap}`}>
                <button
                  type="button"
                  aria-label={
                    isFav
                      ? t('card.unsaveAria', { name: app.name })
                      : t('card.saveAria', { name: app.name })
                  }
                  title={isFav ? t('card.saved') : t('card.save')}
                  onClick={(e) => onToggleFavorite(e, app)}
                  className={`inline-flex items-center justify-center ${pillIconGap} rounded-full text-[11px] font-medium whitespace-nowrap polaris-optical-btn polaris-btn-press ${pillPad} ${isPopping ? 'polaris-pop' : ''}`}
                >
                  <Bookmark
                    size={11}
                    strokeWidth={1.75}
                    fill={isFav ? 'currentColor' : 'none'}
                    style={isFav ? { color: 'var(--polaris-gold)' } : undefined}
                  />
                  <span>{isFav ? t('card.saved') : t('card.save')}</span>
                </button>

                {copyTargetUrl && (
                  <button
                    type="button"
                    aria-label={t('card.copyAria', { name: app.name })}
                    title={t('card.copyTitle')}
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('selection');
                      onCopy(
                        copyTargetUrl,
                        mirroredAction?.mirrored
                          ? t('card.copiedMirrored', { mirror: mirroredAction.mirrorLabel })
                          : t('card.copiedDirect'),
                        { skipHaptic: true }
                      );
                      setCopiedFeedback(true);
                      if (copyTimerRef.current !== null) {
                        window.clearTimeout(copyTimerRef.current);
                      }
                      copyTimerRef.current = window.setTimeout(() => {
                        setCopiedFeedback(false);
                        copyTimerRef.current = null;
                      }, 1500);
                    }}
                    className={`inline-flex items-center justify-center ${pillIconGap} rounded-full text-[11px] font-medium whitespace-nowrap transition-colors duration-200 polaris-optical-btn polaris-btn-press ${pillPad}`}
                    style={
                      copiedFeedback
                        ? {
                            backgroundColor: 'var(--polaris-copied-bg)',
                            borderColor: 'var(--polaris-copied-border)',
                            color: 'var(--polaris-health-ok)'
                          }
                        : undefined
                    }
                  >
                    {copiedFeedback ? (
                      <Check size={11} strokeWidth={2} />
                    ) : (
                      <Copy size={11} strokeWidth={1.75} />
                    )}
                    <span>{copiedFeedback ? t('card.copied') : t('card.copy')}</span>
                  </button>
                )}

                {hasSplitSigner && mirroredAction && (
                  <a
                    href={mirroredAction.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-polaris-download={isDirectPackage ? '' : undefined}
                    onClick={handleDirectDownloadClick}
                    className={`inline-flex items-center justify-center ${pillIconGap} rounded-full text-[11px] font-medium whitespace-nowrap polaris-optical-btn polaris-btn-press polaris-dl-pill ${pillPad}`}
                  >
                    {ipaDl.downloading && (
                      <span
                        aria-hidden="true"
                        className={
                          ipaDl.percent !== null && ipaDl.percent >= 0
                            ? 'polaris-dl-fill'
                            : 'polaris-dl-fill-indeterminate'
                        }
                        style={
                          ipaDl.percent !== null && ipaDl.percent >= 0
                            ? { width: `${Math.max(0, Math.min(100, ipaDl.percent))}%` }
                            : undefined
                        }
                      />
                    )}
                    {downloadProgressLabel ? (
                      <X size={11} strokeWidth={1.75} className="relative z-10 shrink-0" />
                    ) : isDirectPackage ? (
                      <Download size={11} strokeWidth={1.75} className="relative z-10 shrink-0" />
                    ) : (
                      <ExternalLink size={11} strokeWidth={1.75} className="relative z-10 shrink-0" />
                    )}
                    <span className={downloadProgressLabel ? 'relative z-10 polaris-num' : 'relative z-10'}>
                      {downloadProgressLabel ?? primaryButtonLabel}
                    </span>
                  </a>
                )}
              </div>

              <div className="shrink-0 flex items-center flex-nowrap">
                {hasSplitSigner && signerHref ? (
                  <div
                    className={`inline-flex items-stretch rounded-full overflow-hidden select-none shrink-0 polaris-btn-press ${
                      hasUpdate ? 'polaris-update-cta' : 'polaris-card-cta'
                    }`}
                  >
                    <a
                      href={signerHref}
                      title={
                        hasUpdate
                          ? t('card.updateOpenSignerTitle', {
                              signer: activeSigner.name,
                              version: versionText
                            })
                          : t('card.signerOpenTitle', { signer: activeSigner.name })
                      }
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
                        launchSigner(activeSigner.id, undefined, undefined, {
                          skipRemember: isTrollStoreAutoRouted
                        });
                      }}
                      className={`inline-flex items-center py-1 text-[11px] font-semibold whitespace-nowrap touch-manipulation transition-opacity hover:opacity-90 ${
                        nested || locale === 'en' ? 'pl-2 pr-1.5' : 'pl-2 pr-1.5 sm:pl-2.5'
                      }`}
                    >
                      <span>
                        {isTrollStoreAutoRouted
                          ? 'TrollStore'
                          : hasUpdate
                            ? t('card.update')
                            : activeSigner.shortLabel}
                      </span>
                    </a>
                    <button
                      type="button"
                      aria-label={t('card.signerSwitchAria')}
                      title={t('card.signerSwitchTitle')}
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('medium');
                        setShowSignerPicker(true);
                      }}
                      className="inline-flex items-center justify-center px-1.5 py-1 border-l whitespace-nowrap transition-opacity hover:opacity-85"
                      style={{
                        borderColor: hasUpdate
                          ? 'var(--polaris-primary-divider)'
                          : 'var(--polaris-card-cta-divider)'
                      }}
                    >
                      <ChevronDown size={12} strokeWidth={1.75} />
                    </button>
                  </div>
                ) : (
                  mirroredAction && (
                    <a
                      href={mirroredAction.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-polaris-download={isDirectPackage ? '' : undefined}
                      onClick={handleDirectDownloadClick}
                      className={`inline-flex items-center gap-1 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 polaris-btn-press polaris-dl-pill ${
                        hasUpdate ? 'polaris-update-cta' : 'polaris-card-cta'
                      } ${nested ? 'px-2.5' : 'px-3'}`}
                    >
                      {ipaDl.downloading && (
                        <span
                          aria-hidden="true"
                          className={
                            ipaDl.percent !== null && ipaDl.percent >= 0
                              ? 'polaris-dl-fill'
                              : 'polaris-dl-fill-indeterminate'
                          }
                          style={
                            ipaDl.percent !== null && ipaDl.percent >= 0
                              ? { width: `${Math.max(0, Math.min(100, ipaDl.percent))}%` }
                              : undefined
                          }
                        />
                      )}
                      {downloadProgressLabel ? (
                        <X size={12} strokeWidth={1.75} className="relative z-10 shrink-0" />
                      ) : isDirectPackage ? (
                        <Download size={12} strokeWidth={1.75} className="relative z-10 shrink-0" />
                      ) : (
                        <ExternalLink size={12} strokeWidth={1.75} className="relative z-10 shrink-0" />
                      )}
                      <span className={downloadProgressLabel ? 'relative z-10 polaris-num' : 'relative z-10'}>
                        {downloadProgressLabel ?? primaryButtonLabel}
                      </span>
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
                  className="flex items-center justify-between gap-2 pb-2 border-b text-[11px] polaris-num"
                  style={{ borderColor: 'var(--polaris-border)' }}
                >
                  <span
                    className="min-w-0 truncate"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    {hasUpdate && rawVersion
                      ? trackedVerText
                        ? t('card.trackedVersion', { version: trackedVerText })
                        : t('card.tracking')
                      : isTrackingPaused
                        ? t('card.trackingPaused')
                        : isSkippedThisVersion && versionText
                          ? t('card.skippedStatus', { version: versionText })
                          : trackedVerText
                            ? t('card.trackedVersion', { version: trackedVerText })
                            : t('card.saved')}
                  </span>
                  {hasUpdate && rawVersion ? (
                    <div className="shrink-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!markFavoriteInstalled(favRecord.canonicalId, rawVersion)) {
                            onToast?.(t('common.storageWriteFailed'));
                            return;
                          }
                          triggerHaptic('medium');
                          onToast?.(t('card.markedLatestToast', { version: versionText }));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap polaris-btn-press"
                        style={{
                          backgroundColor: 'var(--polaris-gold-soft)',
                          borderColor: 'var(--polaris-gold-border)',
                          color: 'var(--polaris-gold)'
                        }}
                      >
                        <Check size={11} strokeWidth={1.75} />
                        <span>{t('card.markUpdated')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!skipFavoriteVersion(favRecord.canonicalId, rawVersion)) {
                            onToast?.(t('common.storageWriteFailed'));
                            return;
                          }
                          triggerHaptic('light');
                          onToast?.(t('card.skippedToast', { version: versionText }));
                        }}
                        className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-btn-press"
                        style={{
                          backgroundColor: 'var(--polaris-action-bg)',
                          color: 'var(--polaris-muted)'
                        }}
                      >
                        <span>{t('card.skip')}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="shrink-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const pinned = toggleFavoritePin(favRecord.canonicalId);
                          if (pinned === null) {
                            onToast?.(t('common.storageWriteFailed'));
                            return;
                          }
                          triggerHaptic('light');
                          onToast?.(
                            pinned
                              ? t('card.pinnedToast', { name: app.name })
                              : t('card.unpinnedToast', { name: app.name })
                          );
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
                        <span>{favRecord.pinned ? t('card.unpin') : t('card.pin')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const paused = toggleFavoriteTrackingPaused(favRecord.canonicalId);
                          if (paused === null) {
                            onToast?.(t('common.storageWriteFailed'));
                            return;
                          }
                          triggerHaptic('light');
                          onToast?.(paused ? t('card.pausedToast') : t('card.resumedToast'));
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
                        <span>
                          {isTrackingPaused ? t('card.resumeTracking') : t('card.pauseTracking')}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
              {installHintText && (
                <div
                  role="note"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] leading-snug"
                  style={{
                    backgroundColor: 'var(--polaris-gold-soft)',
                    borderColor: 'var(--polaris-gold-border)',
                    color: 'var(--polaris-gold)'
                  }}
                >
                  <AlertTriangle size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0">{installHintText}</span>
                </div>
              )}
              {notesStatus === 'loading' ? (
                <>
                  <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                    {t('card.releaseNotes')}
                  </div>
                  <div className="space-y-1.5 py-1 animate-pulse">
                    <div className="h-3 w-4/5 rounded" style={{ backgroundColor: 'var(--polaris-surface)' }} />
                    <div className="h-3 w-3/5 rounded" style={{ backgroundColor: 'var(--polaris-surface)' }} />
                  </div>
                </>
              ) : notesStatus === 'error' ? (
                <>
                  <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                    {t('card.releaseNotes')}
                  </div>
                  <div className="flex items-center justify-between gap-2 py-0.5 text-[11px]">
                    <span style={{ color: 'var(--polaris-muted)' }}>
                      {notesErrorMsg || t('card.notesLoadFailed')}
                    </span>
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
                      {t('common.retry')}
                    </button>
                  </div>
                </>
              ) : (() => {
                const cleanedNotes = cleanReleaseNotesText(resolvedNotes);
                if (notesStatus === 'empty' || !cleanedNotes) {
                  return (
                    <>
                      <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                        {t('card.releaseNotes')}
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                        {t('card.noReleaseNotes')}
                      </p>
                    </>
                  );
                }
                return (
                  <CollapsibleReleaseNotes
                    text={cleanedNotes}
                    headerTitle={t('card.releaseNotes')}
                  />
                );
              })()}

              {Array.isArray(app.supportedPlatforms) && app.supportedPlatforms.length >= 2 && (
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  {t('card.supportedPlatforms', {
                    platforms: app.supportedPlatforms
                      .map((p) => SUPPORTED_PLATFORM_LABELS[p] || p)
                      .join(' · ')
                  })}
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
                        <span>{t('card.historyVersions')}</span>
                        {historyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    ) : (
                      <span />
                    )}

                    {(resolvedRepoUrl || safeTelegramUrl) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 ml-auto">
                        {resolvedRepoUrl && (
                          <a
                            href={resolvedRepoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 py-1 text-xs font-medium no-underline whitespace-nowrap transition-opacity hover:opacity-80"
                            style={{ color: 'var(--polaris-muted)' }}
                          >
                            <span>{t('card.officialRepo')}</span>
                            <ExternalLink size={12} />
                          </a>
                        )}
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
                            <span>{t('card.viewOriginalPost')}</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {historyRepoKey && historyOpen && (
                    <div className="space-y-1.5">
                      {historyLoading && (
                        <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          {t('card.historyLoading')}
                        </p>
                      )}
                      {!historyLoading && historyError && (
                        <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          {historyError}
                        </p>
                      )}
                      {!historyLoading && !historyError && historyItems && historyItems.length === 0 && (
                        <p className="text-[11px]" style={{ color: 'var(--polaris-muted)' }}>
                          {t('card.historyEmpty')}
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
                                      {formatShortDate(rel.publishedAt, locale)}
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
                                      {t('card.sign')}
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
                                    {t('card.download')}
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
        customSigner={prefs.customSigner}
        appName={app.name}
        onClose={() => setShowSignerPicker(false)}
        onSetDefault={(chosenId) => {
          savePrefs({ defaultSigner: chosenId });
          setLastUsedSigner(chosenId);
          triggerHaptic('selection');
          const chosen = getSignerById(chosenId, prefs.customSigner, locale);
          onToast?.(t('card.signerSetDefaultToast', { name: chosen.name }));
        }}
        onSelect={(chosenId) => {
          savePrefs({ defaultSigner: chosenId });
          setLastUsedSigner(chosenId);
          setShowSignerPicker(false);
          const chosen = getSignerById(chosenId, prefs.customSigner, locale);
          onToast?.(t('card.signerSetDefaultToast', { name: chosen.name }));
          launchSigner(chosenId);
        }}
      />
    )}
    </>
  );
}

export default memo(AppCard);
