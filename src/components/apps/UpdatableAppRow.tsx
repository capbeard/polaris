import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Pin,
  Send,
  Share
} from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { deriveGitHubRepoUrl, fetchReleaseNotesWithStatus } from '@/lib/data';
import { getAppInstallHints } from '@/lib/altsource';
import {
  cleanReleaseNotesText,
  extractGitHubReleaseTag,
  extractGitHubRepoKey,
  fetchGitHubHistoryReleases,
  fetchLatestGitHubReleaseBody,
  type HistoryReleaseItem
} from '@/lib/githubReleases';
import { getAvatarInitial } from '@/lib/format';
import { isBlankIcon } from '@/lib/iconProbe';
import { useLocale } from '@/lib/i18n';
import {
  applyMirrorUrl,
  buildMirrorDownloadCandidates,
  formatVersionBadge,
  isPrereleaseVersion
} from '@/lib/mirror';
import {
  buildSignerUrl,
  detectInstalledSigners,
  getAvailableSigners,
  getSignerById,
  isNativeApp,
  openInSignerWithFallback,
  openTelegramUrl,
  recordSignerLaunchAndScheduleResignReminder,
  resolvePrimarySignerId,
  shareContent,
  triggerHaptic
} from '@/lib/native';
import { useIpaDownload } from '@/lib/native/useIpaDownload';
import {
  STORAGE_CHANGE_EVENT,
  buildAppFavoriteSnapshot,
  getFavoriteTrackedVersion,
  getLastUsedSigner,
  markFavoriteInstalled,
  recordDownloadFavorite,
  setLastUsedSigner,
  skipFavoriteVersion
} from '@/lib/storage';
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
  type SiteConfig,
  type UserPrefs
} from '@/types/contract';
import {
  CollapsibleReleaseNotes,
  extractFileNameFromUrl,
  formatCompactSize,
  formatShortDate
} from './AppCard';

interface Props {
  app: AppEntry;
  favRecord: FavoriteRecord;
  prefs: UserPrefs;
  siteConfig: SiteConfig | null;
  showPlatformBadge?: boolean;
  liveReleaseNotes?: string;
  onCopy: (text: string, msg: string) => void;
  onToast?: (msg: string) => void;
}

export default function UpdatableAppRow({
  app,
  favRecord,
  prefs,
  siteConfig,
  showPlatformBadge = false,
  liveReleaseNotes,
  onCopy,
  onToast
}: Props) {
  const { locale, t } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [lazyNotesEntry, setLazyNotesEntry] = useState<{ key: string; text: string } | null>(
    null
  );
  const [notesStatus, setNotesStatus] = useState<'idle' | 'loading' | 'success' | 'empty' | 'error'>(
    () => (liveReleaseNotes || app.releaseNotes ? 'success' : 'idle')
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number; flipUp: boolean } | null>(
    null
  );
  const splitBtnRef = useRef<HTMLDivElement | null>(null);
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const copyMenuCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (copyMenuCloseTimerRef.current !== null) {
        window.clearTimeout(copyMenuCloseTimerRef.current);
      }
    };
  }, []);

  const isPolarisSelf = isPolarisSelfApp(app);
  const [isLightTheme, setIsLightTheme] = useState<boolean>(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-theme') === 'light'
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

  useEffect(() => {
    if (!menuOpen || typeof window === 'undefined') return;
    const close = () => setMenuOpen(false);
    window.addEventListener('polaris:escape', close);
    window.addEventListener('scroll', close, { passive: true, capture: true });
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('polaris:escape', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menuOpen]);

  const [installedSigners, setInstalledSigners] = useState<Partial<Record<IosSignerId, boolean>>>(
    {}
  );

  useEffect(() => {
    if (!menuOpen) return;
    let active = true;
    void detectInstalledSigners(false).then((map) => {
      if (active) setInstalledSigners(map);
    });
    return () => {
      active = false;
    };
  }, [menuOpen]);

  const primary = app.channels[0];
  const rawPrimaryUrl = sanitizeSourceUrl(primary?.url);
  const rawReleaseUrl = sanitizeSourceUrl(primary?.releaseUrl);
  const rawRepoUrl =
    sanitizeHttpsUrl(app.repoUrl) || deriveGitHubRepoUrl(rawReleaseUrl || rawPrimaryUrl);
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
  }, [
    expanded,
    hasInlineNotes,
    lazyNotes,
    app.hasReleaseNotes,
    app.platform,
    app.canonicalId,
    stableRepoKey,
    stableReleaseTag,
    notesVersionKey,
    notesRetryCount
  ]);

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

  const fallbackPageUrl = rawReleaseUrl || rawPrimaryUrl || resolvedRepoUrl || '';
  const actionBaseUrl = isDirectPackage ? rawPrimaryUrl : fallbackPageUrl;
  const mirroredAction = actionBaseUrl ? applyMirrorUrl(actionBaseUrl, prefs, siteConfig) : null;
  const copyTargetUrl = mirroredAction?.url || fallbackPageUrl;

  const availableSigners = getAvailableSigners(prefs.customSigner, locale);
  const isTrollStoreAutoRouted = isIosIpa && installHints.includes('trollstore');
  const activeSigner = getSignerById(
    resolvePrimarySignerId(getLastUsedSigner(prefs), installHints),
    prefs.customSigner,
    locale
  );
  const ipaFileName =
    isIosIpa && mirroredAction
      ? extractFileNameFromUrl(mirroredAction.originalUrl, app.name, '.ipa')
      : '';
  const signerHref =
    isIosIpa && mirroredAction
      ? buildSignerUrl(activeSigner.id, mirroredAction.url, ipaFileName, prefs.customSigner)
      : null;

  const rawVersion = app.latestVersion || primary?.version || '';
  const trackedVer =
    isNativeApp() && isPolarisSelf ? APP_VERSION : getFavoriteTrackedVersion(favRecord);
  const trackedVerText = formatVersionBadge(trackedVer);
  const versionText = formatVersionBadge(rawVersion);
  const isPrerelease = isPrereleaseVersion(rawVersion);
  const sizeText = formatCompactSize(primary?.sizeBytes);
  const releaseDateSource =
    app.versionDate || app.updatedAt || primary?.releasedAt || primary?.lastCheckedAt;
  const relTime = formatShortDate(releaseDateSource, locale);

  const handleRecordDownload = useCallback(
    (skipHaptic = false) => {
      if (!skipHaptic) triggerHaptic('medium');
      if (!actionBaseUrl || !isDirectPackage) return;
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
    },
    [actionBaseUrl, app, isDirectPackage, mirroredAction, onToast, rawVersion, t]
  );

  const ipaDl = useIpaDownload(
    ({ usedMirror }) =>
      onToast?.(t(usedMirror ? 'card.downloadFailedMirror' : 'card.downloadFailed')),
    () => handleRecordDownload(true)
  );
  const downloadProgressLabel =
    ipaDl.percent === null ? null : ipaDl.percent >= 0 ? `${ipaDl.percent}%` : '...';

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

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic('selection');
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = splitBtnRef.current?.getBoundingClientRect();
    if (rect && typeof window !== 'undefined') {
      const estHeight = isIosIpa ? availableSigners.length * 36 + 100 : 112;
      const flipUp = rect.bottom + estHeight > window.innerHeight - 88 && rect.top > estHeight;
      const right = Math.max(12, window.innerWidth - rect.right);
      const top = flipUp ? rect.top - 6 : rect.bottom + 6;
      setMenuPos({ top, right, flipUp });
    } else {
      setMenuPos({ top: 120, right: 16, flipUp: false });
    }
    setMenuOpen(true);
  };

  const handleToggleHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!stableRepoKey || app.platform !== 'ios') return;
    const nextOpen = !historyOpen;
    setHistoryOpen(nextOpen);
    if (!nextOpen || historyItems !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    void fetchGitHubHistoryReleases(stableRepoKey, 'ios')
      .then((res) => {
        if (res.ok) setHistoryItems(res.items);
        else setHistoryError(res.message);
      })
      .finally(() => setHistoryLoading(false));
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

  const triggerDismiss = (action: 'markUpdated' | 'skip') => {
    if (exiting || !rawVersion) return;

    const commit = () => {
      if (action === 'markUpdated') {
        if (!markFavoriteInstalled(favRecord.canonicalId, rawVersion)) {
          setExiting(false);
          onToast?.(t('common.storageWriteFailed'));
          return;
        }
        onToast?.(t('card.markedLatestToast', { version: versionText }));
      } else {
        if (!skipFavoriteVersion(favRecord.canonicalId, rawVersion)) {
          setExiting(false);
          onToast?.(t('common.storageWriteFailed'));
          return;
        }
        onToast?.(t('card.skippedToast', { version: versionText }));
      }
    };

    triggerHaptic(action === 'markUpdated' ? 'medium' : 'light');

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      commit();
      return;
    }

    setExiting(true);
    setMenuOpen(false);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      commit();
    }, 200);
  };

  return (
    <>
      <div className="polaris-updatable-item" data-exiting={exiting ? 'true' : undefined}>
        <div className="polaris-collapse-inner">
        {/* 紧凑默认行（约 66px）：图标 + 应用名（置顶黄钉）+ 旧版 → 新版 · 相对时间 + [更新 | ▾] */}
        <div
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
          className="px-3.5 py-2.5 min-h-[66px] flex items-center justify-between gap-2.5 cursor-pointer select-none"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="shrink-0">{iconEl}</div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3
                  className="text-[13.5px] font-semibold leading-snug truncate"
                  style={{ color: 'var(--polaris-text)' }}
                >
                  {app.name}
                </h3>
                {favRecord.pinned && (
                  <Pin
                    size={11}
                    fill="currentColor"
                    aria-label={t('card.pinned')}
                    className="shrink-0"
                    style={{ color: 'var(--polaris-gold)' }}
                  />
                )}
                {showPlatformBadge && isDirectPackage && (
                  <span
                    className="shrink-0 px-1 py-[0.5px] rounded border text-[9.5px] font-medium leading-tight"
                    style={{
                      backgroundColor: 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-muted)'
                    }}
                  >
                    {isIosIpa ? 'IPA' : 'APP'}
                  </span>
                )}
              </div>

              <div
                className="flex items-center gap-1 min-w-0 text-[11.5px] leading-tight polaris-num truncate"
                style={{ color: 'var(--polaris-muted)' }}
              >
                {trackedVerText && <span className="shrink-0">{trackedVerText}</span>}
                {trackedVerText && versionText && (
                  <span className="shrink-0 opacity-70" aria-hidden="true">
                    →
                  </span>
                )}
                {versionText && (
                  <span
                    className="shrink-0 font-semibold"
                    style={{ color: 'var(--polaris-gold)' }}
                  >
                    {versionText}
                  </span>
                )}
                {isPrerelease && (
                  <span
                    className="shrink-0 px-1 py-[0.5px] rounded border text-[9.5px] font-medium leading-tight"
                    style={{
                      backgroundColor: 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-amber)'
                    }}
                  >
                    {t('card.prerelease')}
                  </span>
                )}
                {relTime && <span className="truncate">· {relTime}</span>}
                {!isDirectPackage && (
                  <span
                    className="shrink-0 text-[10.5px] font-medium"
                    style={{ color: 'var(--polaris-amber)' }}
                  >
                    {t('card.needReleasePage')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 flex items-center">
            <div
              ref={splitBtnRef}
              className="inline-flex items-stretch h-[30px] rounded-full overflow-hidden select-none shrink-0 polaris-update-cta polaris-btn-press"
            >
              {isIosIpa && signerHref ? (
                <a
                  href={signerHref}
                  title={t('card.updateOpenSignerTitle', {
                    signer: activeSigner.name,
                    version: versionText
                  })}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    launchSigner(activeSigner.id, undefined, undefined, {
                      skipRemember: isTrollStoreAutoRouted
                    });
                  }}
                  className="inline-flex items-center pl-3 pr-2 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                >
                  <span>{isTrollStoreAutoRouted ? 'TrollStore' : t('card.update')}</span>
                </a>
              ) : (
                <a
                  href={mirroredAction?.url || fallbackPageUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t('card.updateFallbackTitle')}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                >
                  <span>{t('card.releasePage')}</span>
                  <ExternalLink size={10} strokeWidth={1.75} />
                </a>
              )}
              <button
                type="button"
                aria-label={t('card.updateMenuAria', { name: app.name })}
                aria-expanded={menuOpen}
                title={t('card.updateMenuTitle')}
                onClick={handleToggleMenu}
                className="inline-flex items-center justify-center px-1.5 border-l transition-opacity hover:opacity-85"
                style={{ borderColor: 'var(--polaris-amber-divider)' }}
              >
                <ChevronDown size={12} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </div>

        {/* 就地展开完整详情（更新说明、标记已更、跳过、下载、复制、历史版本、官方仓库） */}
        {hasOpened && (
          <div className="polaris-collapse" data-open={expanded ? 'true' : 'false'}>
            <div className="polaris-collapse-inner">
              <div
                className="px-3.5 pb-3.5 pt-2.5 border-t space-y-2.5 text-xs polaris-fade-in"
                style={{
                  borderColor: 'var(--polaris-border)',
                  backgroundColor: 'var(--polaris-surface)'
                }}
              >
                {/* 单行清爽顶栏：左侧已追踪基线与体积，右侧仅保留「标记已更 / 跳过」更新决策按钮 */}
                <div
                  className="flex items-center justify-between gap-2 pb-2.5 border-b"
                  style={{ borderColor: 'var(--polaris-border)' }}
                >
                  <span
                    className="min-w-0 truncate text-[11px] polaris-num"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    {trackedVerText
                      ? t('card.trackedVersion', { version: trackedVerText })
                      : t('card.tracking')}
                    {sizeText ? ` · ${sizeText}` : ''}
                  </span>
                  {rawVersion && (
                    <div className="shrink-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={exiting}
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerDismiss('markUpdated');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap polaris-btn-press disabled:opacity-50"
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
                        disabled={exiting}
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerDismiss('skip');
                        }}
                        className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap polaris-btn-press disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--polaris-action-bg)',
                          color: 'var(--polaris-muted)'
                        }}
                      >
                        <span>{t('card.skip')}</span>
                      </button>
                    </div>
                  )}
                </div>

                {!isDirectPackage && (
                  <p
                    className="px-2.5 py-1.5 rounded-xl border text-[11px] leading-relaxed"
                    style={{
                      backgroundColor: 'var(--polaris-gold-soft)',
                      borderColor: 'var(--polaris-gold-border)',
                      color: 'var(--polaris-gold)'
                    }}
                  >
                    {t('card.noDirectPackageHint')}
                  </p>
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

                {(locale === 'en' ? app.summaryEn || app.summary : app.summary) && (
                  <p
                    className="text-xs leading-relaxed line-clamp-4 break-words"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    {locale === 'en' ? app.summaryEn || app.summary : app.summary}
                  </p>
                )}

                <div className="space-y-1.5">
                  {notesStatus === 'loading' ? (
                    <>
                      <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                        {t('card.releaseNotes')}
                      </div>
                      <div className="space-y-1.5 py-1 animate-pulse">
                        <div
                          className="h-3 w-4/5 rounded"
                          style={{ backgroundColor: 'var(--polaris-card)' }}
                        />
                        <div
                          className="h-3 w-3/5 rounded"
                          style={{ backgroundColor: 'var(--polaris-card)' }}
                        />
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
                            backgroundColor: 'var(--polaris-card)',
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
                </div>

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

                {(stableRepoKey || resolvedRepoUrl || safeTelegramUrl) && (
                  <div
                    className="pt-2 border-t space-y-2"
                    style={{ borderColor: 'var(--polaris-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      {stableRepoKey ? (
                        <button
                          type="button"
                          aria-expanded={historyOpen}
                          onClick={handleToggleHistory}
                          className="inline-flex items-center gap-1 py-1 text-xs font-medium no-underline whitespace-nowrap transition-opacity hover:opacity-80"
                          style={{
                            color: historyOpen ? 'var(--polaris-text)' : 'var(--polaris-muted)'
                          }}
                        >
                          <span>{t('card.historyVersions')}</span>
                          {historyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      ) : (
                        <span />
                      )}

                      {(safeTelegramUrl || resolvedRepoUrl) && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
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

                    {stableRepoKey && historyOpen && (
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
                        {!historyLoading &&
                          !historyError &&
                          historyItems &&
                          historyItems.length === 0 && (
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
                                    backgroundColor: 'var(--polaris-card)',
                                    borderColor: 'var(--polaris-border)'
                                  }}
                                >
                                  <div className="min-w-0 flex items-center gap-1.5 truncate">
                                    <span
                                      className="font-medium"
                                      style={{ color: 'var(--polaris-text)' }}
                                    >
                                      {relVer}
                                    </span>
                                    {relSize && (
                                      <span style={{ color: 'var(--polaris-muted)' }}>
                                        {relSize}
                                      </span>
                                    )}
                                    {rel.publishedAt && (
                                      <span
                                        className="truncate opacity-80"
                                        style={{ color: 'var(--polaris-muted)' }}
                                      >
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
                                          launchSigner(
                                            activeSigner.id,
                                            relMirrored.url,
                                            rel.assetName
                                          );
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
        </div>
      </div>

      {menuOpen && menuPos && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[115]"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
            }}
          >
            <div
              role="menu"
              aria-label={t('card.updateMenuLabel', { name: app.name })}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[120] min-w-[192px] max-w-[240px] rounded-2xl border p-1.5 text-xs polaris-glass"
              style={{
                top: `${menuPos.top}px`,
                right: `${menuPos.right}px`,
                transform: menuPos.flipUp ? 'translateY(-100%)' : undefined,
                borderColor: 'var(--polaris-glass-border)',
                color: 'var(--polaris-text)'
              }}
            >
              {isIosIpa && (
                <>
                  <div
                    className="px-2.5 pt-1 pb-1 text-[10px] font-medium select-none"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    {t('card.chooseSignerHeading')}
                  </div>
                  {availableSigners.map((signer) => {
                    const isCurrent = signer.id === activeSigner.id;
                    return (
                      <button
                        key={signer.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          if (!isCurrent) {
                            onToast?.(t('card.signerSwitchedToast', { name: signer.name }));
                          }
                          launchSigner(signer.id);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors"
                        style={
                          isCurrent
                            ? {
                                backgroundColor: 'var(--polaris-gold-soft)',
                                color: 'var(--polaris-gold)',
                                fontWeight: 600
                              }
                            : { color: 'var(--polaris-text)' }
                        }
                      >
                        <span className="min-w-0 flex items-center gap-1.5 truncate">
                          <span className="truncate">{signer.name}</span>
                          {installedSigners[signer.id] && (
                            <span
                              className="shrink-0 px-1.5 py-0.5 rounded-full border text-[9px] font-medium leading-none"
                              style={{
                                backgroundColor: 'var(--polaris-gold-soft)',
                                borderColor: 'var(--polaris-gold-border)',
                                color: 'var(--polaris-gold)'
                              }}
                            >
                              {t('signer.badgeInstalled')}
                            </span>
                          )}
                        </span>
                        {isCurrent && <Check size={12} className="shrink-0" />}
                      </button>
                    );
                  })}
                  <div
                    className="my-1 border-t"
                    style={{ borderColor: 'var(--polaris-border)' }}
                  />
                </>
              )}

              {isDirectPackage && mirroredAction ? (
                <a
                  href={mirroredAction.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  data-polaris-download=""
                  onClick={(e) => {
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
                    setMenuOpen(false);
                    handleRecordDownload();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-85 polaris-dl-pill"
                  style={{ color: 'var(--polaris-text)' }}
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
                  <Download size={13} strokeWidth={1.75} className="relative z-10 shrink-0" style={{ color: 'var(--polaris-muted)' }} />
                  <span className={`relative z-10 truncate${downloadProgressLabel ? ' polaris-num' : ''}`}>
                    {downloadProgressLabel ?? t('card.directDownload')}
                    {!downloadProgressLabel && sizeText ? ` (${sizeText})` : ''}
                  </span>
                </a>
              ) : (
                fallbackPageUrl && (
                  <a
                    href={fallbackPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-85"
                    style={{ color: 'var(--polaris-text)' }}
                  >
                    <ExternalLink
                      size={13}
                      className="shrink-0"
                      style={{ color: 'var(--polaris-muted)' }}
                    />
                    <span className="truncate">{t('card.goReleasePage')}</span>
                  </a>
                )
              )}

                {copyTargetUrl && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    const localizedSummary =
                      locale === 'en' ? app.summaryEn || app.summary : app.summary;
                    void shareContent({
                      title: app.name,
                      text: `${app.name}${versionText ? ` ${versionText}` : ''}${
                        localizedSummary ? ` — ${localizedSummary}` : ''
                      }`,
                      url: copyTargetUrl
                    }).then((res) => {
                      if (res.outcome === 'copied') {
                        onToast?.(t('card.copiedUpdateDirect'));
                      }
                    });
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-85"
                  style={{ color: 'var(--polaris-text)' }}
                >
                  <Share size={13} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--polaris-muted)' }} />
                  <span className="truncate">{t('card.share')}</span>
                </button>
              )}
              {copyTargetUrl && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCopy(
                      copyTargetUrl,
                      mirroredAction?.mirrored
                        ? t('card.copiedMirrored', { mirror: mirroredAction.mirrorLabel })
                        : isDirectPackage
                          ? t('card.copiedUpdateDirect')
                          : t('card.copiedReleasePage')
                    );
                    setCopiedFeedback(true);
                    if (copyTimerRef.current !== null) {
                      window.clearTimeout(copyTimerRef.current);
                    }
                    copyTimerRef.current = window.setTimeout(() => {
                      setCopiedFeedback(false);
                      copyTimerRef.current = null;
                    }, 1500);
                    if (copyMenuCloseTimerRef.current !== null) {
                      window.clearTimeout(copyMenuCloseTimerRef.current);
                    }
                    copyMenuCloseTimerRef.current = window.setTimeout(() => {
                      setMenuOpen(false);
                      copyMenuCloseTimerRef.current = null;
                    }, 360);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left font-medium transition-colors duration-200 hover:opacity-85"
                  style={
                    copiedFeedback
                      ? {
                          backgroundColor: 'var(--polaris-copied-bg)',
                          color: 'var(--polaris-health-ok)'
                        }
                      : { color: 'var(--polaris-text)' }
                  }
                >
                  {copiedFeedback ? (
                    <Check size={13} strokeWidth={2} className="shrink-0" />
                  ) : (
                    <Copy
                      size={13}
                      strokeWidth={1.75}
                      className="shrink-0"
                      style={{ color: 'var(--polaris-muted)' }}
                    />
                  )}
                  <span className="truncate">
                    {copiedFeedback ? t('card.copied') : t('card.copyLink')}
                  </span>
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
