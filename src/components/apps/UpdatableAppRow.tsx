import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Pin,
  Send
} from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { deriveGitHubRepoUrl, fetchReleaseNotesWithStatus } from '@/lib/data';
import {
  cleanReleaseNotesText,
  extractGitHubRepoKey,
  fetchGitHubHistoryReleases,
  fetchLatestGitHubReleaseBody,
  type HistoryReleaseItem
} from '@/lib/githubReleases';
import {
  applyMirrorUrl,
  formatVersionBadge,
  isPrereleaseVersion
} from '@/lib/mirror';
import {
  IOS_SIGNERS,
  buildSignerUrl,
  getSignerById,
  isNativeApp,
  openInSignerWithFallback,
  openTelegramUrl,
  recordSignerLaunchAndScheduleResignReminder,
  triggerHaptic
} from '@/lib/native';
import {
  STORAGE_CHANGE_EVENT,
  buildAppFavoriteSnapshot,
  getFavoriteTrackedVersion,
  getLastUsedSigner,
  markFavoriteInstalled,
  recordDownloadFavorite,
  setLastUsedSigner,
  skipFavoriteVersion,
  toggleFavoritePin,
  toggleFavoriteTrackingPaused
} from '@/lib/storage';
import {
  isGitHubAvatarUrl,
  isPolarisSelfApp,
  sanitizeAvatarSrc,
  sanitizeHttpsUrl,
  sanitizeSourceUrl,
  sanitizeTelegramUrl
} from '@/lib/url';
import type {
  AppEntry,
  FavoriteRecord,
  IosSignerId,
  SiteConfig,
  UserPrefs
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
  onToggleFavorite: (e: React.MouseEvent, app: AppEntry) => void;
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
  onToggleFavorite,
  onCopy,
  onToast
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [lazyNotes, setLazyNotes] = useState<string | undefined>(undefined);
  const [notesStatus, setNotesStatus] = useState<'idle' | 'loading' | 'success' | 'empty' | 'error'>(
    () => (liveReleaseNotes || app.releaseNotes ? 'success' : 'idle')
  );
  const [notesErrorMsg, setNotesErrorMsg] = useState<string>('更新说明加载失败');
  const [notesRetryCount, setNotesRetryCount] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<HistoryReleaseItem[] | null>(null);
  const [iconFailed, setIconFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number; flipUp: boolean } | null>(
    null
  );
  const splitBtnRef = useRef<HTMLDivElement | null>(null);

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

  const primary = app.channels[0];
  const rawPrimaryUrl = sanitizeSourceUrl(primary?.url);
  const rawReleaseUrl = sanitizeSourceUrl(primary?.releaseUrl);
  const safeTelegramUrl = sanitizeTelegramUrl(app.telegramUrl);
  const resolvedRepoUrl =
    sanitizeHttpsUrl(app.repoUrl) || deriveGitHubRepoUrl(rawReleaseUrl || rawPrimaryUrl);
  const stableRepoKey =
    app.platform === 'ios' || app.platform === 'android'
      ? extractGitHubRepoKey(resolvedRepoUrl)
      : null;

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
          setLazyNotes(idxRes.text);
          setNotesStatus('success');
          return;
        }
        if (stableRepoKey) {
          const ghRes = await fetchLatestGitHubReleaseBody(stableRepoKey, { bypassCache: bypass });
          if (!active) return;
          if (ghRes.status === 'success') {
            setLazyNotes(ghRes.text);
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
        const ghRes = await fetchLatestGitHubReleaseBody(stableRepoKey, { bypassCache: bypass });
        if (!active) return;
        if (ghRes.status === 'success') {
          setLazyNotes(ghRes.text);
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
    notesRetryCount
  ]);

  const safeIcon =
    isPolarisSelf && isGitHubAvatarUrl(app.iconUrl)
      ? isLightTheme
        ? '/icons/icon-light-192.png?v=22'
        : '/icons/icon-192.png?v=22'
      : sanitizeAvatarSrc(app.iconUrl);
  const showIcon = Boolean(safeIcon && !iconFailed);

  const isIosIpa =
    app.platform === 'ios' &&
    primary?.action !== 'page' &&
    Boolean(rawPrimaryUrl && /\.ipa($|\?)/i.test(rawPrimaryUrl));
  const isAndroidApk =
    app.platform === 'android' &&
    primary?.action !== 'page' &&
    Boolean(
      rawPrimaryUrl && (/\.apk(?:$|\?|#)/i.test(rawPrimaryUrl) || primary?.action === 'apk')
    );
  const isDirectPackage = isIosIpa || isAndroidApk;

  const fallbackPageUrl = rawReleaseUrl || rawPrimaryUrl || resolvedRepoUrl || '';
  const actionBaseUrl = isDirectPackage ? rawPrimaryUrl : fallbackPageUrl;
  const mirroredAction = actionBaseUrl ? applyMirrorUrl(actionBaseUrl, prefs, siteConfig) : null;
  const copyTargetUrl = mirroredAction?.url || fallbackPageUrl;

  const activeSigner = getSignerById(getLastUsedSigner(prefs));
  const ipaFileName =
    isIosIpa && mirroredAction
      ? extractFileNameFromUrl(mirroredAction.originalUrl, app.name, '.ipa')
      : '';
  const signerHref =
    isIosIpa && mirroredAction
      ? buildSignerUrl(activeSigner.id, mirroredAction.url, ipaFileName)
      : null;

  const rawVersion = app.latestVersion || primary?.version || '';
  const trackedVer = getFavoriteTrackedVersion(favRecord);
  const trackedVerText = formatVersionBadge(trackedVer);
  const versionText = formatVersionBadge(rawVersion);
  const isPrerelease = isPrereleaseVersion(rawVersion);
  const sizeText = formatCompactSize(primary?.sizeBytes);
  const releaseDateSource =
    app.versionDate || app.updatedAt || primary?.releasedAt || primary?.lastCheckedAt;
  const relTime = formatShortDate(releaseDateSource);
  const isTrackingPaused = Boolean(favRecord.trackingPaused);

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
        onToast(`已通过 ${mirroredAction.mirrorLabel} 打开`);
      }
    },
    [actionBaseUrl, app, isDirectPackage, mirroredAction, onToast, rawVersion]
  );

  const launchSigner = (signerId: IosSignerId, customIpaUrl?: string, customFileName?: string) => {
    const targetUrl = customIpaUrl || mirroredAction?.url;
    if (!targetUrl || (!customIpaUrl && !isIosIpa)) return;
    const targetName = customFileName || ipaFileName;
    setLastUsedSigner(signerId);
    triggerHaptic('medium');
    recordSignerLaunchAndScheduleResignReminder();
    if (!customIpaUrl) handleRecordDownload(true);
    void openInSignerWithFallback({
      signerId,
      ipaUrl: targetUrl,
      fileName: targetName,
      onFallbackCopy: (fallbackUrl, message) => {
        onCopy(fallbackUrl, message);
      }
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
      const estHeight = isIosIpa ? 276 : 112;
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
    if (!stableRepoKey || (app.platform !== 'ios' && app.platform !== 'android')) return;
    const nextOpen = !historyOpen;
    setHistoryOpen(nextOpen);
    if (!nextOpen || historyItems !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    void fetchGitHubHistoryReleases(stableRepoKey, app.platform)
      .then((res) => {
        if (res.ok) setHistoryItems(res.items);
        else setHistoryError(res.message);
      })
      .finally(() => setHistoryLoading(false));
  };

  const iconEl = showIcon ? (
    <div
      className="relative w-10 h-10 rounded-[22.5%] overflow-hidden shrink-0"
      style={{
        backgroundColor: 'var(--polaris-surface)',
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)'
      }}
    >
      <img
        src={safeIcon}
        alt={app.name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setIconFailed(true)}
        className="w-full h-full object-cover"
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
      {app.name.slice(0, 1).toUpperCase()}
    </div>
  );

  return (
    <>
      <div style={{ borderColor: 'var(--polaris-border)' }}>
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
                    aria-label="已置顶"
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
                    {isAndroidApk ? 'APK' : 'IPA'}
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
                    测试版
                  </span>
                )}
                {relTime && <span className="truncate">· {relTime}</span>}
                {!isDirectPackage && (
                  <span
                    className="shrink-0 text-[10.5px] font-medium"
                    style={{ color: 'var(--polaris-amber)' }}
                  >
                    · 需前往发布页
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 flex items-center">
            <div
              ref={splitBtnRef}
              className="inline-flex items-stretch h-[30px] rounded-full overflow-hidden select-none shrink-0 shadow-sm polaris-btn-press"
              style={{
                backgroundColor: 'var(--polaris-amber)',
                color: 'var(--polaris-gold-fg)'
              }}
            >
              {isIosIpa && signerHref ? (
                <a
                  href={signerHref}
                  title={`用 ${activeSigner.name} 打开新版 (${versionText})`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    launchSigner(activeSigner.id);
                  }}
                  className="inline-flex items-center pl-3 pr-2 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                >
                  <span>更新</span>
                </a>
              ) : isAndroidApk && mirroredAction ? (
                <a
                  href={mirroredAction.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`下载新版 APK (${versionText})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRecordDownload();
                  }}
                  className="inline-flex items-center pl-3 pr-2 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                >
                  <span>更新</span>
                </a>
              ) : (
                <a
                  href={mirroredAction?.url || fallbackPageUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="未检测到直装包链接，前往官方发布页下载"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                >
                  <span>发布页</span>
                  <ExternalLink size={10} />
                </a>
              )}
              <button
                type="button"
                aria-label={`展开 ${app.name} 更新选项`}
                aria-expanded={menuOpen}
                title="切换安装器、直接下载或复制链接"
                onClick={handleToggleMenu}
                className="inline-flex items-center justify-center px-1.5 border-l transition-opacity hover:opacity-85"
                style={{ borderColor: 'var(--polaris-amber-divider)' }}
              >
                <ChevronDown size={12} />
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
                <div
                  className="space-y-2 pb-2 border-b"
                  style={{ borderColor: 'var(--polaris-border)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] polaris-num">
                    <span className="min-w-0 truncate" style={{ color: 'var(--polaris-muted)' }}>
                      {trackedVerText ? `已追踪 ${trackedVerText}` : '已收藏'}
                      {sizeText ? ` · ${sizeText}` : ''}
                    </span>
                    <div className="shrink-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const pinned = toggleFavoritePin(favRecord.canonicalId);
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
                                backgroundColor: 'var(--polaris-card)',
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
                                backgroundColor: 'var(--polaris-card)',
                                borderColor: 'var(--polaris-border)',
                                color: 'var(--polaris-muted)'
                              }
                        }
                      >
                        {isTrackingPaused ? <Bell size={10} /> : <BellOff size={10} />}
                        <span>{isTrackingPaused ? '恢复追踪' : '暂停追踪'}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`取消收藏 ${app.name}`}
                        title="取消收藏"
                        onClick={(e) => onToggleFavorite(e, app)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap transition-colors"
                        style={{
                          backgroundColor: 'var(--polaris-card)',
                          borderColor: 'var(--polaris-border)',
                          color: 'var(--polaris-muted)'
                        }}
                      >
                        <Bookmark size={10} fill="currentColor" />
                        <span>已收藏</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {rawVersion && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markFavoriteInstalled(favRecord.canonicalId, rawVersion);
                            triggerHaptic('medium');
                            onToast?.(`已标为最新 ${versionText}`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-gold-soft)',
                            borderColor: 'var(--polaris-gold-border)',
                            color: 'var(--polaris-gold)'
                          }}
                        >
                          <Check size={11} />
                          <span>标记已更</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            skipFavoriteVersion(favRecord.canonicalId, rawVersion);
                            triggerHaptic('light');
                            onToast?.(`已跳过 ${versionText}，下个新版将自动提醒`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-card)',
                            borderColor: 'var(--polaris-border)',
                            color: 'var(--polaris-muted)'
                          }}
                        >
                          <span>跳过</span>
                        </button>
                      </>
                    )}

                    {mirroredAction && (
                      <a
                        href={mirroredAction.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isDirectPackage) handleRecordDownload();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap polaris-btn-press"
                        style={{
                          backgroundColor: 'var(--polaris-card)',
                          borderColor: 'var(--polaris-border)',
                          color: 'var(--polaris-text)'
                        }}
                      >
                        {isDirectPackage ? <Download size={11} /> : <ExternalLink size={11} />}
                        <span>{isDirectPackage ? '下载' : '前往发布页'}</span>
                      </a>
                    )}

                    {copyTargetUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopy(
                            copyTargetUrl,
                            mirroredAction?.mirrored
                              ? `已复制直链（${mirroredAction.mirrorLabel}）`
                              : isDirectPackage
                                ? '已复制新版直链'
                                : '已复制发布页链接'
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap polaris-btn-press"
                        style={{
                          backgroundColor: 'var(--polaris-card)',
                          borderColor: 'var(--polaris-border)',
                          color: 'var(--polaris-text)'
                        }}
                      >
                        <Copy size={11} />
                        <span>复制</span>
                      </button>
                    )}
                  </div>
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
                    未检测到当前平台安装包直链，主动作已回退至官方发布页，避免误装旧版安装包。
                  </p>
                )}

                {app.summary && (
                  <p
                    className="text-xs leading-relaxed whitespace-pre-line"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    {app.summary}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="font-semibold" style={{ color: 'var(--polaris-text)' }}>
                    更新说明
                  </div>
                  {notesStatus === 'loading' ? (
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
                          backgroundColor: 'var(--polaris-card)',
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
                </div>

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
                                if (isNativeApp()) {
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

                    {stableRepoKey && historyOpen && (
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
                        {!historyLoading &&
                          !historyError &&
                          historyItems &&
                          historyItems.length === 0 && (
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
              aria-label={`${app.name} 更新操作菜单`}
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
                    选择安装器打开新版
                  </div>
                  {IOS_SIGNERS.map((signer) => {
                    const isCurrent = signer.id === activeSigner.id;
                    return (
                      <button
                        key={signer.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          if (!isCurrent) {
                            onToast?.(`已切换至 ${signer.name}`);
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
                        <span className="truncate">{signer.name}</span>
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
                  onClick={() => {
                    setMenuOpen(false);
                    handleRecordDownload();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-85"
                  style={{ color: 'var(--polaris-text)' }}
                >
                  <Download size={13} className="shrink-0" style={{ color: 'var(--polaris-muted)' }} />
                  <span className="truncate">
                    直接下载{sizeText ? ` (${sizeText})` : ''}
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
                    <span className="truncate">前往发布页</span>
                  </a>
                )
              )}

              {copyTargetUrl && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onCopy(
                      copyTargetUrl,
                      mirroredAction?.mirrored
                        ? `已复制直链（${mirroredAction.mirrorLabel}）`
                        : isDirectPackage
                          ? '已复制新版直链'
                          : '已复制发布页链接'
                    );
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-left font-medium transition-opacity hover:opacity-85"
                  style={{ color: 'var(--polaris-text)' }}
                >
                  <Copy size={13} className="shrink-0" style={{ color: 'var(--polaris-muted)' }} />
                  <span className="truncate">复制链接</span>
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
