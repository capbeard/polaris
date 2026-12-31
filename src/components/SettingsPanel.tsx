import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import ModalPortal from '@/components/ModalPortal';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  Home,
  Info,
  KeyRound,
  Palette,
  RefreshCw,
  Send,
  Smartphone,
  Unlink,
  Upload,
  Wrench,
  X
} from 'lucide-react';
import siteConfigJson from '../../public/data/config/site.json';
import { fetchJsonWithTimeout, fetchSiteConfig } from '@/lib/data';
import {
  GIST_SYNC_TOKEN_URL,
  connectAndSyncGist,
  overwriteGistWithLocal,
  restoreFromGistMerge,
  syncNowGist
} from '@/lib/gistSync';
import { verifyGitHubTokenRateLimit } from '@/lib/githubReleases';
import { resolveLocale, t as translateGlobal, useLocale } from '@/lib/i18n';
import {
  APP_UPDATE_EVENT,
  checkNativeAppUpdate,
  detectInstalledSigners,
  formatCacheTimestamp,
  getCachedAppUpdateState,
  getNativeCapabilities,
  getSignerById,
  isNativeApp,
  requestLocalNotifyPermission,
  shareContent,
  syncResignReminderSchedule,
  triggerHaptic,
  type AppUpdateState
} from '@/lib/native';
import {
  compareVersions,
  ensureAutoMirrorSpeedtest,
  getCachedMirrorBenchmark,
  getMirrorRuntimeLabel
} from '@/lib/mirror';
import {
  STORAGE_CHANGE_EVENT,
  clearGitHubToken,
  disconnectGistSyncLocal,
  exportBackupJson,
  getEffectiveGitHubToken,
  getGistSyncMeta,
  getGistSyncToken,
  getGitHubToken,
  getGitHubTokenSource,
  getPrefs,
  importBackupJson,
  savePrefs,
  setGitHubToken,
  setLastUsedSigner,
  type GistSyncMeta,
  type GitHubTokenSource
} from '@/lib/storage';
import { formatRelativeTime } from '@/lib/time';
import { sanitizeHttpsUrl } from '@/lib/url';
import { APP_VERSION } from '@/lib/version';
import type {
  CustomSignerConfig,
  IosSignerId,
  LanguagePref,
  Platform,
  SiteConfig,
  ThemeMode,
  UserPrefs
} from '@/types/contract';
import SignerPickerModal from './apps/SignerPickerModal';

const ExportBackupModal = lazy(() =>
  import('./me/MeModals').then((m) => ({ default: m.ExportBackupModal }))
);
const ImportBackupModal = lazy(() =>
  import('./me/MeModals').then((m) => ({ default: m.ImportBackupModal }))
);
const InfoLegalModal = lazy(() =>
  import('./me/MeModals').then((m) => ({ default: m.InfoLegalModal }))
);

type SubmenuKey = 'backup' | 'notifications' | 'gistSync' | null;

// Build-time static defaults guarantee zero CLS on first paint (no async row popping)
const STATIC_SITE_CONFIG = siteConfigJson as SiteConfig;

export default function SettingsPanel() {
  const { locale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(STATIC_SITE_CONFIG);
  const [prefs, setPrefs] = useState<UserPrefs>(() => getPrefs());
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuKey>(null);
  const [showSignerPicker, setShowSignerPicker] = useState(false);

  const [exportModalJson, setExportModalJson] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    ok: boolean;
    message: string;
    warnings: string[];
  } | null>(null);

  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [nativeUpdate, setNativeUpdate] = useState<AppUpdateState | null>(() =>
    getCachedAppUpdateState()
  );
  const [mirrorTesting, setMirrorTesting] = useState<boolean>(() => {
    const init = getPrefs();
    return init.mirror.enabled && !getCachedMirrorBenchmark().fresh;
  });
  const [readonlyTokenOpen, setReadonlyTokenOpen] = useState(false);
  const [hasGhToken, setHasGhToken] = useState<boolean>(() => Boolean(getGitHubToken()));
  const [tokenSource, setTokenSource] = useState<GitHubTokenSource>(() => getGitHubTokenSource());
  const [ghTokenInput, setGhTokenInput] = useState<string>(() => getGitHubToken());
  const [tokenCheckState, setTokenCheckState] = useState<
    'idle' | 'checking' | 'verified' | 'invalid' | 'unverified'
  >('idle');
  const [tokenQuota, setTokenQuota] = useState<{ remaining: number; limit: number } | null>(null);
  const [tokenFeedback, setTokenFeedback] = useState<{
    kind: 'ok' | 'error' | 'warn';
    text: string;
  } | null>(null);
  const [hasLocalNotifyCap, setHasLocalNotifyCap] = useState(false);
  const [hasGistSync, setHasGistSync] = useState<boolean>(() => Boolean(getGistSyncToken()));
  const [gistSyncMeta, setGistSyncMeta] = useState<GistSyncMeta | null>(() => getGistSyncMeta());
  const [gistTokenInput, setGistTokenInput] = useState('');
  const [gistBusyAction, setGistBusyAction] = useState<
    null | 'connect' | 'sync' | 'restore' | 'overwrite'
  >(null);
  const [gistFeedback, setGistFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [gistEmergencyOpen, setGistEmergencyOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const syncAll = useCallback(() => {
    setPrefs(getPrefs());
    const nextHasGh = Boolean(getGitHubToken());
    const nextHasGist = Boolean(getGistSyncToken());
    const nextSource = getGitHubTokenSource();
    setHasGhToken(nextHasGh);
    setHasGistSync(nextHasGist);
    setTokenSource((prevSource) => {
      if (prevSource !== nextSource) {
        setTokenCheckState('idle');
        setTokenQuota(null);
        setTokenFeedback(null);
      }
      return nextSource;
    });
    setGistSyncMeta(getGistSyncMeta());
  }, []);

  const runMirrorProbe = useCallback(async (cfg: SiteConfig, force: boolean) => {
    const currPrefs = getPrefs();
    if (!currPrefs.mirror.enabled) {
      setMirrorTesting(false);
      return;
    }
    const cached = getCachedMirrorBenchmark();
    if (!force && cached.fresh) {
      setMirrorTesting(false);
      setPrefs(getPrefs());
      return;
    }
    setMirrorTesting(true);
    try {
      const report = await ensureAutoMirrorSpeedtest(cfg, force);
      setPrefs(getPrefs());
      if (force && report) {
        if (!report.fastestId) {
          showToast(tRef.current('settings.mirrorFallbackToast'));
        } else {
          const hit = report.results.find((r) => r.id === report.fastestId);
          showToast(
            hit && typeof hit.latencyMs === 'number'
              ? tRef.current('settings.mirrorFastestToast', {
                  name: hit.name,
                  ms: hit.latencyMs
                })
              : tRef.current('settings.mirrorDoneToast')
          );
        }
      }
    } finally {
      setMirrorTesting(false);
    }
  }, [showToast]);

  useEffect(() => {
    const currPrefs = getPrefs();
    setPrefs(currPrefs);
    const cached = getCachedMirrorBenchmark();
    if (!currPrefs.mirror.enabled || cached.fresh) {
      setMirrorTesting(false);
    }

    const caps = getNativeCapabilities();
    setHasLocalNotifyCap(caps.isNative && caps.localNotifications);
    try {
      const sub = new URLSearchParams(window.location.search).get('submenu');
      if (sub === 'backup') {
        setActiveSubmenu(sub);
      }
    } catch {
      // ignore
    }

    void fetchSiteConfig()
      .then((cfg) => {
        setSiteConfig(cfg);
        return runMirrorProbe(cfg, false);
      })
      .catch(() => {
        setMirrorTesting(false);
      });

    const onChange = () => syncAll();
    const onEsc = () => {
      setActiveSubmenu(null);
      setShowSignerPicker(false);
      setExportModalJson(null);
      setImportModalOpen(false);
      setAboutModalOpen(false);
    };
    window.addEventListener(STORAGE_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onChange);
    window.addEventListener('polaris:escape', onEsc);
    return () => {
      window.removeEventListener(STORAGE_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onChange);
      window.removeEventListener('polaris:escape', onEsc);
    };
  }, [syncAll, runMirrorProbe]);

  const copyText = async (text: string, msg: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      triggerHaptic('light');
      showToast(msg);
    } catch {
      showToast(t('common.copiedManual'));
    }
  };

  const handleToggleMirror = () => {
    const nextEnabled = !prefs.mirror.enabled;
    const next = savePrefs({
      mirror: {
        ...prefs.mirror,
        enabled: nextEnabled,
        mode: 'auto'
      }
    });
    setPrefs(next);
    if (nextEnabled) {
      void runMirrorProbe(siteConfig, true);
    } else {
      setMirrorTesting(false);
      showToast(t('settings.mirrorOffToast'));
    }
  };

  const handleThemeChange = (mode: ThemeMode) => {
    savePrefs({ theme: mode });
    triggerHaptic('selection');
    showToast(
      mode === 'dark'
        ? t('settings.themeDarkToast')
        : mode === 'light'
          ? t('settings.themeLightToast')
          : t('settings.themeSystemToast')
    );
  };

  const handleLanguageChange = (nextLang: LanguagePref) => {
    savePrefs({ language: nextLang });
    triggerHaptic('selection');
    const nextResolved = resolveLocale(nextLang);
    if (nextLang === 'auto') {
      showToast(translateGlobal('settings.langAutoToast', undefined, nextResolved));
    } else if (nextLang === 'zh-CN') {
      showToast(translateGlobal('settings.langZhToast', undefined, 'zh-CN'));
    } else {
      showToast(translateGlobal('settings.langEnToast', undefined, 'en'));
    }
  };

  const handleDefaultHomeChange = (home: 'apps' | 'favorites') => {
    savePrefs({ defaultHomeTab: home });
    triggerHaptic('selection');
    showToast(
      home === 'favorites'
        ? t('settings.defaultHomeFavsToast')
        : t('settings.defaultHomeAppsToast')
    );
  };

  const handlePlatformChange = (nextPlatform: Platform) => {
    const currentPlatform: 'ios' | 'android' = prefs.platform === 'android' ? 'android' : 'ios';
    if (currentPlatform === nextPlatform) return;
    savePrefs({ platform: nextPlatform });
    triggerHaptic('selection');
    showToast(
      nextPlatform === 'ios'
        ? t('settings.platformIosToast')
        : t('settings.platformAndroidToast')
    );
  };

  const handleOpenExport = () => {
    setActiveSubmenu(null);
    setExportModalJson(JSON.stringify(exportBackupJson(), null, 2));
  };

  const [installedSigners, setInstalledSigners] = useState<Partial<Record<IosSignerId, boolean>>>(
    {}
  );

  useEffect(() => {
    let mounted = true;
    const refreshSigners = (force = false) => {
      void detectInstalledSigners(force).then((map) => {
        if (mounted) setInstalledSigners(map);
      });
    };
    refreshSigners(false);
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshSigners(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const handleDownloadExport = async () => {
    if (!exportModalJson) return;
    const fileName = `polaris-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const res = await shareContent({
      title: 'Polaris Backup',
      fileName,
      fileContent: exportModalJson
    });
    if (res.outcome === 'shared') {
      triggerHaptic('success');
      showToast(t('settings.exportedShareToast'));
    } else if (res.outcome === 'downloaded') {
      showToast(t('settings.downloadedJsonToast'));
    } else if (res.outcome === 'copied') {
      showToast(t('settings.exportCopiedToast'));
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImportText(reader.result);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmImport = () => {
    const res = importBackupJson(importText);
    setImportFeedback(res);
    if (res.ok) showToast(res.message);
  };

  const handleConnectGistSync = async () => {
    const trimmed = gistTokenInput.trim();
    if (!trimmed) {
      setGistFeedback({ kind: 'error', text: t('settings.gistPasteFirst') });
      return;
    }
    setGistBusyAction('connect');
    setGistFeedback(null);
    try {
      const res = await connectAndSyncGist(trimmed);
      if (res.ok) {
        setGistTokenInput('');
        setHasGistSync(true);
        setTokenSource(getGitHubTokenSource());
        if (!getGitHubToken()) {
          setTokenCheckState('idle');
          setTokenQuota(null);
          setTokenFeedback(null);
        }
        setGistSyncMeta(res.meta ?? getGistSyncMeta());
        setGistFeedback({ kind: 'ok', text: res.message });
        triggerHaptic('medium');
        showToast(res.message);
      } else {
        setGistFeedback({ kind: 'error', text: res.message });
        showToast(res.message);
      }
    } finally {
      setGistBusyAction(null);
    }
  };

  const handleRunGistAction = async (mode: 'sync' | 'restore' | 'overwrite') => {
    setGistBusyAction(mode);
    setGistFeedback(null);
    try {
      const res =
        mode === 'sync'
          ? await syncNowGist()
          : mode === 'restore'
            ? await restoreFromGistMerge()
            : await overwriteGistWithLocal();
      if (res.ok) {
        setGistSyncMeta(res.meta ?? getGistSyncMeta());
        setGistFeedback({ kind: 'ok', text: res.message });
        triggerHaptic('medium');
        showToast(res.message);
      } else {
        setGistFeedback({ kind: 'error', text: res.message });
        showToast(res.message);
      }
    } finally {
      setGistBusyAction(null);
    }
  };

  const handleDisconnectGistSync = () => {
    disconnectGistSyncLocal();
    setHasGistSync(false);
    setTokenSource(getGitHubTokenSource());
    if (!getGitHubToken()) {
      setTokenCheckState('idle');
      setTokenQuota(null);
      setTokenFeedback(null);
    }
    setGistSyncMeta(null);
    setGistTokenInput('');
    setGistFeedback(null);
    setGistEmergencyOpen(false);
    triggerHaptic('selection');
    showToast(t('settings.gistDisconnectedToast'));
  };

  useEffect(() => {
    const onUpdateState = (e: Event) => {
      const detail = (e as CustomEvent<AppUpdateState | null>).detail;
      setNativeUpdate(detail ?? getCachedAppUpdateState());
    };
    window.addEventListener(APP_UPDATE_EVENT, onUpdateState);
    return () => window.removeEventListener(APP_UPDATE_EVENT, onUpdateState);
  }, []);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      if (isNativeApp()) {
        const res = await checkNativeAppUpdate({ force: true });
        setNativeUpdate(res);
        if (res?.hasUpdate && res.latestVersion) {
          showToast(t('settings.updateFoundToast', { version: res.latestVersion }));
        } else if (res) {
          showToast(t('settings.updateLatestToast', { version: APP_VERSION }));
        } else {
          showToast(t('settings.updateFailedToast'));
        }
        return;
      }

      const latest = await fetchJsonWithTimeout<SiteConfig>('config/site.json', {
        bypassCache: true
      });
      setSiteConfig(latest);
      if (compareVersions(APP_VERSION, latest.appVersion) === 'update') {
        showToast(t('settings.updateReloadingToast', { version: latest.appVersion }));
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
          await Promise.all(regs.map((r) => r.update().catch(() => {})));
        }
        setTimeout(() => window.location.reload(), 900);
      } else {
        showToast(t('settings.updateLatestToast', { version: APP_VERSION }));
      }
    } catch {
      showToast(t('settings.updateFailedToast'));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const checkTokenQuota = useCallback(
    async (
      rawToken: string,
      mode: 'save' | 'test' | 'silent'
    ): Promise<void> => {
      const trimmed = rawToken.trim();
      if (!trimmed) {
        if (mode === 'save') {
          clearGitHubToken();
          setHasGhToken(false);
          setTokenSource(getGitHubTokenSource());
          setTokenCheckState('idle');
          setTokenQuota(null);
          setTokenFeedback(null);
          showToast(tRef.current('settings.tokenClearedToast'));
        }
        return;
      }

      setTokenCheckState('checking');
      if (mode !== 'silent') setTokenFeedback(null);
      const res = await verifyGitHubTokenRateLimit(trimmed);

      if (res.status === 'ok') {
        if (mode === 'save') {
          setGitHubToken(trimmed);
          setHasGhToken(true);
          setTokenSource(getGitHubTokenSource());
          triggerHaptic('medium');
        }
        setTokenCheckState('verified');
        setTokenQuota({ remaining: res.remaining, limit: res.limit });
        const summaryText = tRef.current('settings.tokenVerifiedToast', {
          remaining: res.remaining.toLocaleString(),
          limit: res.limit.toLocaleString()
        });
        setTokenFeedback({ kind: 'ok', text: summaryText });
        if (mode !== 'silent') {
          showToast(summaryText);
        }
        return;
      }

      if (res.status === 'invalid') {
        // Strictly reject invalid/expired tokens when saving so future API requests won't all 401
        if (mode === 'save') {
          setTokenCheckState(hasGhToken ? 'idle' : 'invalid');
        } else {
          setTokenCheckState('invalid');
          setTokenQuota(null);
        }
        setTokenFeedback({
          kind: 'error',
          text: tRef.current('settings.tokenInvalidDesc')
        });
        if (mode !== 'silent') {
          showToast(tRef.current('settings.tokenInvalidToast'));
        }
        return;
      }

      // Network timeout / offline: allow saving locally with honest unverified hint
      if (mode === 'save') {
        setGitHubToken(trimmed);
        setHasGhToken(true);
        setTokenSource(getGitHubTokenSource());
      }
      setTokenCheckState('unverified');
      setTokenQuota(null);
      const warnText = tRef.current('settings.tokenSavedUnverified');
      setTokenFeedback({ kind: 'warn', text: warnText });
      if (mode !== 'silent') {
        showToast(warnText);
      }
    },
    [hasGhToken, showToast]
  );

  useEffect(() => {
    if (
      activeSubmenu === 'gistSync' &&
      readonlyTokenOpen &&
      hasGhToken &&
      tokenCheckState === 'idle'
    ) {
      void checkTokenQuota(getGitHubToken(), 'silent');
    }
  }, [activeSubmenu, readonlyTokenOpen, hasGhToken, tokenCheckState, checkTokenQuota]);

  const mirrorStatusText = getMirrorRuntimeLabel(prefs, siteConfig, mirrorTesting, locale);
  const activeSigner = getSignerById(prefs.defaultSigner || 'lcsign', prefs.customSigner, locale);
  const safeRepoUrl = sanitizeHttpsUrl(siteConfig.repoUrl || STATIC_SITE_CONFIG.repoUrl);
  const safeTelegramGroupUrl = sanitizeHttpsUrl(
    siteConfig.telegramGroupUrl || STATIC_SITE_CONFIG.telegramGroupUrl
  );
  const hasNativeUpdate = Boolean(
    isNativeApp() && nativeUpdate?.hasUpdate && nativeUpdate.latestVersion
  );
  const nativeUpdateUrl =
    sanitizeHttpsUrl(nativeUpdate?.releaseUrl) ||
    (safeRepoUrl ? `${safeRepoUrl.replace(/\/+$/, '')}/releases/latest` : undefined);

  return (
    <div className="space-y-3.5 pt-1">
      <div className="px-0.5 pt-0.5">
        <h1
          className="text-[18px] font-bold tracking-tight leading-none"
          style={{ color: 'var(--polaris-text)' }}
        >
          {t('settings.title')}
        </h1>
      </div>

      {/* 第 1 组（核心偏好）：默认签名工具 -> 镜像下载加速 -> 外观与通用（语言 / 默认首页 / 应用平台 / 通知） */}
      <section
        className="polaris-card border divide-y text-xs overflow-hidden"
        style={{ borderColor: 'var(--polaris-border)' }}
      >
        <button
          type="button"
          onClick={() => setShowSignerPicker(true)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Wrench size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.defaultSigner')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 shrink-0" style={{ color: 'var(--polaris-muted)' }}>
            {installedSigners[activeSigner.id] && (
              <span
                className="px-1.5 py-0.5 rounded-full border text-[9.5px] font-medium leading-none"
                style={{
                  backgroundColor: 'var(--polaris-gold-soft)',
                  borderColor: 'var(--polaris-gold-border)',
                  color: 'var(--polaris-gold)'
                }}
              >
                {t('signer.badgeInstalled')}
              </span>
            )}
            <span>{activeSigner.name}</span>
            <ChevronRight size={14} />
          </span>
        </button>

        <div className="px-4 py-3.5" style={{ borderColor: 'var(--polaris-border)' }}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2.5 text-sm font-medium">
                <Gauge
                  size={15}
                  strokeWidth={1.75}
                  style={{ color: prefs.mirror.enabled ? 'var(--polaris-gold)' : 'var(--polaris-muted)' }}
                  className="shrink-0"
                />
                <span>{t('settings.mirrorTitle')}</span>
              </div>
              <p className="text-[11px] polaris-num pl-[25px] leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
                {mirrorStatusText}
              </p>
              <p className="text-[11px] pl-[25px] leading-relaxed opacity-85" style={{ color: 'var(--polaris-muted)' }}>
                {t('settings.mirrorDesc')}
              </p>
            </div>
            <div className="shrink-0 flex items-center gap-1.5">
              {prefs.mirror.enabled && (
                <button
                  type="button"
                  disabled={mirrorTesting}
                  onClick={() => void runMirrorProbe(siteConfig, true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)',
                    color: 'var(--polaris-text)'
                  }}
                >
                  <RefreshCw size={11} className={mirrorTesting ? 'animate-spin' : ''} />
                  <span>{t('settings.mirrorRetest')}</span>
                </button>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={prefs.mirror.enabled}
                aria-label={t('settings.mirrorSwitchAria')}
                onClick={handleToggleMirror}
                className="relative inline-flex items-center w-11 h-6 rounded-full shrink-0 transition-colors duration-200 polaris-btn-press"
                style={{
                  backgroundColor: prefs.mirror.enabled
                    ? 'var(--polaris-primary-bg)'
                    : 'var(--polaris-segment-track-bg)'
                }}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    prefs.mirror.enabled ? 'translate-x-[22px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* 外观：内联 3 格迷你分段控件（浅色 | 深色 | 系统） */}
        <div
          className="px-4 py-3 flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Palette size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.appearance')}</span>
          </span>
          <div
            role="group"
            aria-label={t('settings.appearanceAria')}
            className="shrink-0 inline-flex rounded-full p-0.5"
            style={{ backgroundColor: 'var(--polaris-segment-track-bg)' }}
          >
            {(
              [
                { id: 'light', label: t('settings.themeLight') },
                { id: 'dark', label: t('settings.themeDark') },
                { id: 'system', label: t('settings.themeSystem') }
              ] as const
            ).map((opt) => {
              const active = prefs.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleThemeChange(opt.id)}
                  className="px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap polaris-btn-press"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--polaris-primary-bg)',
                          color: 'var(--polaris-primary-fg)',
                          fontWeight: 600
                        }
                      : { color: 'var(--polaris-muted)' }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 语言：内联 3 格无框分段选择器（跟随系统 | 简体中文 | English） */}
        <div
          className="px-4 py-3 flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Globe size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.language')}</span>
          </span>
          <div
            role="group"
            aria-label={t('settings.languageAria')}
            className="shrink-0 inline-flex rounded-full p-0.5"
            style={{ backgroundColor: 'var(--polaris-segment-track-bg)' }}
          >
            {(
              [
                { id: 'zh-CN' as const, label: t('settings.langZh') },
                { id: 'en' as const, label: t('settings.langEn') },
                { id: 'auto' as const, label: t('settings.langAuto') }
              ] as const
            ).map((opt) => {
              const active = (prefs.language || 'auto') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleLanguageChange(opt.id)}
                  className="px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap polaris-btn-press"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--polaris-primary-bg)',
                          color: 'var(--polaris-primary-fg)',
                          fontWeight: 600
                        }
                      : { color: 'var(--polaris-muted)' }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 默认首页：内联 2 格分段控件（应用 | 收藏） */}
        <div
          className="px-4 py-3 flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Home size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.defaultHome')}</span>
          </span>
          <div
            role="group"
            aria-label={t('settings.defaultHome')}
            className="shrink-0 inline-flex rounded-full p-0.5"
            style={{ backgroundColor: 'var(--polaris-segment-track-bg)' }}
          >
            {(
              [
                { id: 'apps', label: t('nav.apps') },
                { id: 'favorites', label: t('nav.favorites') }
              ] as const
            ).map((opt) => {
              const active = (prefs.defaultHomeTab || 'apps') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleDefaultHomeChange(opt.id)}
                  className="px-3 py-1 rounded-full text-[11px] whitespace-nowrap polaris-btn-press"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--polaris-primary-bg)',
                          color: 'var(--polaris-primary-fg)',
                          fontWeight: 600
                        }
                      : { color: 'var(--polaris-muted)' }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 应用平台：内联 2 格分段控件（iOS | 安卓） */}
        <div
          className="px-4 py-3 flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Smartphone size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.platform')}</span>
          </span>
          <div
            role="group"
            aria-label={t('settings.platform')}
            className="shrink-0 inline-flex rounded-full p-0.5"
            style={{ backgroundColor: 'var(--polaris-segment-track-bg)' }}
          >
            {(
              [
                { id: 'ios', label: t('common.platformIos') },
                { id: 'android', label: t('common.platformAndroid') }
              ] as const
            ).map((opt) => {
              const active = (prefs.platform === 'android' ? 'android' : 'ios') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handlePlatformChange(opt.id)}
                  className="px-3 py-1 rounded-full text-[11px] whitespace-nowrap polaris-btn-press"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--polaris-primary-bg)',
                          color: 'var(--polaris-primary-fg)',
                          fontWeight: 600
                        }
                      : { color: 'var(--polaris-muted)' }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {hasLocalNotifyCap && (
          <button
            type="button"
            onClick={() => setActiveSubmenu('notifications')}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
            style={{ borderColor: 'var(--polaris-border)' }}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Bell size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
              <span className="font-medium text-sm">{t('settings.notifications')}</span>
            </span>
            <span
              className="inline-flex items-center gap-1.5 shrink-0 polaris-num"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <span>{prefs.resignReminderEnabled ? t('settings.statusOn') : t('settings.statusOff')}</span>
              <ChevronRight size={14} />
            </span>
          </button>
        )}
      </section>

      {/* 第 2 组（数据与云端）：云端同步与 GitHub 令牌 -> 备份与恢复 */}
      <section
        className="polaris-card border divide-y text-xs overflow-hidden"
        style={{ borderColor: 'var(--polaris-border)' }}
      >
        <button
          type="button"
          onClick={() => {
            setGistFeedback(null);
            setGistEmergencyOpen(false);
            setReadonlyTokenOpen(!hasGistSync && hasGhToken);
            setActiveSubmenu('gistSync');
          }}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Cloud
              size={15}
              strokeWidth={1.75}
              style={{
                color:
                  hasGistSync || (hasGhToken && tokenCheckState !== 'invalid')
                    ? 'var(--polaris-gold)'
                    : 'var(--polaris-muted)'
              }}
              className="shrink-0"
            />
            <span className="font-medium text-sm truncate">{t('settings.cloudSync')}</span>
          </span>
          <span
            className="inline-flex items-center gap-1.5 shrink-0 polaris-num"
            style={{ color: 'var(--polaris-muted)' }}
          >
            <span>
              {hasGistSync
                ? gistSyncMeta?.lastSyncedAt
                  ? t('settings.cloudSyncLast', {
                      time: formatRelativeTime(gistSyncMeta.lastSyncedAt, locale)
                    })
                  : t('settings.cloudSyncConnected')
                : hasGhToken
                  ? tokenCheckState === 'checking'
                    ? t('settings.tokenChecking')
                    : tokenCheckState === 'invalid'
                      ? t('settings.tokenInvalidShort')
                      : t('settings.cloudSyncReadonly')
                  : t('signer.notConfigured')}
            </span>
            <ChevronRight size={14} />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubmenu('backup')}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Download size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.backupRestore')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 shrink-0" style={{ color: 'var(--polaris-muted)' }}>
            <span>{t('settings.backupSummary')}</span>
            <ChevronRight size={14} />
          </span>
        </button>
      </section>

      {/* 第 3 组（社区、更新与关于）：Telegram 交流反馈群 -> 检查更新 -> 关于 Polaris */}
      <section
        className="polaris-card border divide-y text-xs overflow-hidden"
        style={{ borderColor: 'var(--polaris-border)' }}
      >
        {safeTelegramGroupUrl && (
          <a
            href={safeTelegramGroupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full px-4 py-3.5 flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--polaris-border)' }}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Send size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
              <span className="font-medium text-sm">{t('settings.telegramGroup')}</span>
            </span>
            <ExternalLink size={13} style={{ color: 'var(--polaris-muted)' }} />
          </a>
        )}

        <div
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdate()}
            className="min-w-0 flex-1 inline-flex items-center gap-2.5 text-left font-medium disabled:opacity-60"
          >
            <RefreshCw
              size={15}
              strokeWidth={1.75}
              className={checkingUpdate ? 'animate-spin shrink-0' : 'shrink-0'}
              style={{ color: hasNativeUpdate ? 'var(--polaris-amber)' : 'var(--polaris-muted)' }}
            />
            <span className="text-sm truncate">{t('settings.checkUpdate')}</span>
            {hasNativeUpdate && nativeUpdate?.latestVersion && (
              <span
                className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-medium polaris-num"
                style={{ color: 'var(--polaris-amber)' }}
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--polaris-amber)' }}
                />
                <span>{t('settings.updateFoundBadge', { version: nativeUpdate.latestVersion })}</span>
              </span>
            )}
          </button>
          {hasNativeUpdate && nativeUpdateUrl ? (
            <a
              href={nativeUpdateUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap polaris-btn-press"
              style={{
                backgroundColor: 'var(--polaris-primary-bg)',
                color: 'var(--polaris-primary-fg)'
              }}
            >
              <span>{t('settings.updateGo')}</span>
              <ExternalLink size={11} />
            </a>
          ) : (
            <span
              className="shrink-0 text-[11px] polaris-num"
              style={{ color: 'var(--polaris-muted)' }}
            >
              {checkingUpdate ? t('settings.checkingUpdate') : `v${APP_VERSION}`}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setAboutModalOpen(true)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Info size={15} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
            <span className="font-medium text-sm">{t('settings.aboutTitle')}</span>
          </span>
          <ChevronRight size={14} style={{ color: 'var(--polaris-muted)' }} />
        </button>
      </section>

      {/* 底部静态品牌落款与开发者署名（版本号统一收敛至上方「检查更新」行） */}
      <div
        className="pt-2 pb-1 text-center text-[11px] space-y-1.5"
        style={{ color: 'var(--polaris-muted)' }}
      >
        <div className="flex items-center justify-center gap-1.5 select-none">
          <span>Polaris</span>
          <span aria-hidden="true" className="opacity-50">·</span>
          <span>by capbeard</span>
        </div>
        <div className="flex items-center justify-center gap-1.5">
          <a
            href="https://github.com/capbeard/polaris"
            target="_blank"
            rel="noopener noreferrer"
            className="no-underline transition-opacity opacity-75 hover:opacity-100"
            style={{ color: 'var(--polaris-muted)' }}
          >
            {t('settings.footerStar')}
          </a>
          <span aria-hidden="true" className="opacity-45 select-none">·</span>
          <a
            href="https://github.com/capbeard/polaris/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="no-underline transition-opacity opacity-75 hover:opacity-100"
            style={{ color: 'var(--polaris-muted)' }}
          >
            {t('settings.footerIssue')}
          </a>
        </div>
      </div>

      {/* 二级设置抽屉 */}
      {activeSubmenu && (
        <ModalPortal>
        <div
          className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center lg:items-center"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setActiveSubmenu(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('settings.detailDialogAria')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] max-h-[84dvh] polaris-sheet lg:rounded-3xl border-t lg:border p-4 pt-3 overflow-y-auto space-y-4"
            style={{
              color: 'var(--polaris-text)',
              paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
            }}
          >
            <div className="polaris-sheet-handle lg:hidden" />
            <div
              className="flex items-center justify-between gap-2 pb-2.5 border-b"
              style={{ borderColor: 'var(--polaris-border)' }}
            >
              <h3 className="text-sm font-semibold">
                {activeSubmenu === 'notifications'
                  ? t('settings.notifications')
                  : activeSubmenu === 'gistSync'
                    ? t('settings.cloudSync')
                    : t('settings.backupRestore')}
              </h3>
              <button
                type="button"
                aria-label={t('common.close')}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveSubmenu(null);
                }}
                className="p-1 rounded-lg border"
                style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
              >
                <X size={15} />
              </button>
            </div>

            {activeSubmenu === 'notifications' && (
              <div
                className="rounded-2xl border text-xs overflow-hidden"
                style={{
                  backgroundColor: 'var(--polaris-surface)',
                  borderColor: 'var(--polaris-border)'
                }}
              >
                <div className="px-3.5 py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <Clock size={14} strokeWidth={1.75} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
                        <span>{t('settings.resignTitle')}</span>
                      </div>
                      <p
                        className="text-[11px] pl-[22px] leading-relaxed"
                        style={{ color: 'var(--polaris-muted)' }}
                      >
                        {prefs.lastSignedAt
                          ? t('settings.resignDescLast', {
                              time: formatCacheTimestamp(prefs.lastSignedAt)
                            })
                          : t('settings.resignDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label={t('settings.resignTitle')}
                      aria-checked={Boolean(prefs.resignReminderEnabled)}
                      onClick={() => {
                        void (async () => {
                          const nextEnabled = !prefs.resignReminderEnabled;
                          if (nextEnabled) {
                            const perm = await requestLocalNotifyPermission();
                            if (perm === 'denied') {
                              showToast(t('settings.resignPermDenied'));
                            }
                          }
                          const next = savePrefs({ resignReminderEnabled: nextEnabled });
                          setPrefs(next);
                          await syncResignReminderSchedule(nextEnabled, next.lastSignedAt);
                          triggerHaptic('selection');
                          showToast(
                            nextEnabled
                              ? t('settings.resignOnToast')
                              : t('settings.resignOffToast')
                          );
                        })();
                      }}
                      className="shrink-0 px-3 py-1 rounded-full border text-[11px] font-semibold transition-colors polaris-btn-press"
                      style={
                        prefs.resignReminderEnabled
                          ? {
                              backgroundColor: 'var(--polaris-primary-bg)',
                              color: 'var(--polaris-primary-fg)',
                              borderColor: 'var(--polaris-primary-bg)'
                            }
                          : {
                              backgroundColor: 'var(--polaris-card)',
                              color: 'var(--polaris-muted)',
                              borderColor: 'var(--polaris-border)'
                            }
                      }
                    >
                      {prefs.resignReminderEnabled
                        ? t('settings.toggleOn')
                        : t('settings.toggleOff')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeSubmenu === 'gistSync' && (
              <div className="space-y-3.5 text-xs">
                {!hasGistSync ? (
                  <>
                    <div
                      className="rounded-2xl border p-3.5 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--polaris-surface)',
                        borderColor: 'var(--polaris-border)'
                      }}
                    >
                      <a
                        href={GIST_SYNC_TOKEN_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-opacity hover:opacity-90 polaris-btn-press"
                        style={{
                          backgroundColor: 'var(--polaris-gold-soft)',
                          borderColor: 'var(--polaris-gold-border)',
                          color: 'var(--polaris-gold)'
                        }}
                      >
                        <span>{t('settings.gistGenerateBtn')}</span>
                        <ExternalLink size={12} />
                      </a>
                      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
                        {t('settings.gistGenerateDesc')}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="polaris-gist-token-input"
                        className="block text-[11px] font-medium"
                        style={{ color: 'var(--polaris-muted)' }}
                      >
                        {t('settings.gistInputLabel')}
                      </label>
                      <input
                        id="polaris-gist-token-input"
                        type="password"
                        autoComplete="off"
                        value={gistTokenInput}
                        disabled={gistBusyAction !== null}
                        onChange={(e) => {
                          setGistTokenInput(e.target.value);
                          if (gistFeedback?.kind === 'error') setGistFeedback(null);
                        }}
                        placeholder={t('settings.tokenPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border font-mono text-[16px] lg:text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--polaris-bg)',
                          borderColor:
                            gistFeedback?.kind === 'error' ? '#f87171' : 'var(--polaris-border)',
                          color: 'var(--polaris-text)'
                        }}
                      />
                      <button
                        type="button"
                        disabled={gistBusyAction !== null || !gistTokenInput.trim()}
                        onClick={() => void handleConnectGistSync()}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-60 polaris-btn-press"
                        style={{
                          backgroundColor: 'var(--polaris-primary-bg)',
                          color: 'var(--polaris-primary-fg)'
                        }}
                      >
                        <RefreshCw
                          size={13}
                          className={gistBusyAction === 'connect' ? 'animate-spin' : ''}
                        />
                        <span>
                          {gistBusyAction === 'connect'
                            ? t('settings.gistConnectingBtn')
                            : t('settings.gistConnectBtn')}
                        </span>
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="rounded-2xl border p-3.5 space-y-2"
                      style={{
                        backgroundColor: 'var(--polaris-surface)',
                        borderColor: 'var(--polaris-border)'
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 font-semibold"
                          style={{ color: 'var(--polaris-text)' }}
                        >
                          <Check size={13} style={{ color: '#22c55e' }} />
                          <span>{t('settings.gistConnectedTitle')}</span>
                        </span>
                        {gistSyncMeta?.gistId && (
                          <a
                            href={
                              gistSyncMeta.htmlUrl ||
                              `https://gist.github.com/${encodeURIComponent(gistSyncMeta.gistId)}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium hover:opacity-80"
                            style={{ color: 'var(--polaris-gold)' }}
                          >
                            <span>{t('settings.gistViewLink')}</span>
                            <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                      <div
                        className="text-[11px] polaris-num space-y-0.5 leading-relaxed"
                        style={{ color: 'var(--polaris-muted)' }}
                      >
                        <div>
                          {t('settings.gistLastSyncRow', {
                            time: gistSyncMeta?.lastSyncedAt
                              ? formatRelativeTime(gistSyncMeta.lastSyncedAt, locale)
                              : t('settings.gistNeverSynced')
                          })}
                        </div>
                        {typeof gistSyncMeta?.lastFavoritesCount === 'number' &&
                          typeof gistSyncMeta?.lastSourcesCount === 'number' && (
                            <div>
                              {t('settings.gistSnapshotRow', {
                                favs: gistSyncMeta.lastFavoritesCount,
                                sources: gistSyncMeta.lastSourcesCount
                              })}
                            </div>
                          )}
                        <div>{t('settings.gistSecurityHint')}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={gistBusyAction !== null}
                      onClick={() => void handleRunGistAction('sync')}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-60 polaris-btn-press"
                      style={{
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)'
                      }}
                    >
                      <RefreshCw
                        size={13}
                        className={gistBusyAction === 'sync' ? 'animate-spin' : ''}
                      />
                      <span>
                        {gistBusyAction === 'sync'
                          ? t('settings.gistSyncing')
                          : t('settings.gistSyncNow')}
                      </span>
                    </button>

                    <div
                      className="rounded-2xl border overflow-hidden"
                      style={{
                        backgroundColor: 'var(--polaris-surface)',
                        borderColor: 'var(--polaris-border)'
                      }}
                    >
                      <button
                        type="button"
                        aria-expanded={gistEmergencyOpen}
                        onClick={() => setGistEmergencyOpen((prev) => !prev)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-[11px] font-medium"
                        style={{ color: 'var(--polaris-muted)' }}
                      >
                        <span>{t('settings.gistMoreActions')}</span>
                        {gistEmergencyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>

                      {gistEmergencyOpen && (
                        <div
                          className="px-3.5 pb-3 pt-2.5 border-t space-y-2"
                          style={{ borderColor: 'var(--polaris-border)' }}
                        >
                          <button
                            type="button"
                            disabled={gistBusyAction !== null}
                            onClick={() => void handleRunGistAction('restore')}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-medium disabled:opacity-60 polaris-btn-press"
                            style={{
                              backgroundColor: 'var(--polaris-card)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-text)'
                            }}
                          >
                            <CloudDownload size={12} />
                            <span>
                              {gistBusyAction === 'restore'
                                ? t('settings.gistRestoring')
                                : t('settings.gistRestore')}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={gistBusyAction !== null}
                            onClick={() => void handleRunGistAction('overwrite')}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-medium disabled:opacity-60 polaris-btn-press"
                            style={{
                              backgroundColor: 'var(--polaris-card)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-text)'
                            }}
                          >
                            <CloudUpload size={12} />
                            <span>
                              {gistBusyAction === 'overwrite'
                                ? t('settings.gistOverwriting')
                                : t('settings.gistOverwrite')}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={gistBusyAction !== null}
                            onClick={handleDisconnectGistSync}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-medium disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--polaris-card)',
                              borderColor: 'var(--polaris-border)',
                              color: '#f87171'
                            }}
                          >
                            <Unlink size={12} />
                            <span>{t('settings.gistDisconnect')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {gistFeedback && (
                  <p
                    className="text-[11px] leading-relaxed polaris-num"
                    style={{
                      color: gistFeedback.kind === 'error' ? '#f87171' : 'var(--polaris-muted)'
                    }}
                  >
                    {gistFeedback.text}
                  </p>
                )}

                <div
                  className="rounded-2xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--polaris-surface)',
                    borderColor: 'var(--polaris-border)'
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={readonlyTokenOpen}
                    onClick={() => setReadonlyTokenOpen((prev) => !prev)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] font-medium text-left"
                    style={{ color: 'var(--polaris-muted)' }}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <KeyRound size={12} strokeWidth={1.75} className="shrink-0" />
                      <span className="truncate">{t('settings.readonlyTokenToggle')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0 polaris-num">
                      {tokenSource !== 'none' && (
                        <span
                          style={
                            tokenSource === 'gist' && tokenCheckState !== 'invalid'
                              ? { color: 'var(--polaris-gold)' }
                              : undefined
                          }
                        >
                          {tokenCheckState === 'checking'
                            ? t('settings.tokenChecking')
                            : tokenCheckState === 'invalid'
                              ? t('settings.tokenInvalidBadge')
                              : tokenSource === 'gist'
                                ? tokenCheckState === 'verified' && tokenQuota
                                  ? t('settings.tokenReusedQuota', {
                                      remaining: tokenQuota.remaining.toLocaleString()
                                    })
                                  : t('settings.tokenReused')
                                : tokenCheckState === 'verified' && tokenQuota
                                  ? t('settings.tokenQuotaLeft', {
                                      remaining: tokenQuota.remaining.toLocaleString()
                                    })
                                  : tokenCheckState === 'unverified'
                                    ? t('settings.tokenUnverified')
                                    : t('signer.configured')}
                        </span>
                      )}
                      {readonlyTokenOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </span>
                  </button>

                  {readonlyTokenOpen && (
                    <div
                      className="px-3.5 pb-3.5 pt-2.5 border-t space-y-2.5"
                      style={{ borderColor: 'var(--polaris-border)' }}
                    >
                      <div className="space-y-1">
                        {tokenSource === 'gist' && (
                          <p
                            className="text-[11px] leading-relaxed font-medium"
                            style={{ color: 'var(--polaris-gold)' }}
                          >
                            {t('settings.readonlyReusedBanner')}
                          </p>
                        )}
                        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
                          {tokenSource === 'gist'
                            ? t('settings.readonlyReusedDesc')
                            : hasGhToken && tokenCheckState === 'verified' && tokenQuota
                              ? t('settings.readonlyQuotaDesc', {
                                  remaining: tokenQuota.remaining.toLocaleString(),
                                  limit: tokenQuota.limit.toLocaleString()
                                })
                              : t('settings.readonlyDefaultDesc')}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5 text-[11px]">
                          <a
                            href="https://github.com/settings/tokens/new?description=Polaris&default_expires_at=none"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium underline underline-offset-4 transition-opacity hover:opacity-80"
                            style={{ color: 'var(--polaris-gold)' }}
                          >
                            <span>{t('settings.readonlyCreateLink')}</span>
                            <ExternalLink size={11} />
                          </a>
                          <span style={{ color: 'var(--polaris-muted)' }}>
                            {t('settings.readonlyCreateHint')}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          autoComplete="off"
                          value={ghTokenInput}
                          onChange={(e) => {
                            setGhTokenInput(e.target.value);
                            if (tokenFeedback?.kind === 'error') setTokenFeedback(null);
                          }}
                          placeholder={t('settings.tokenPlaceholder')}
                          className="flex-1 min-w-0 px-3 py-1.5 rounded-xl border font-mono text-[16px] lg:text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--polaris-bg)',
                            borderColor:
                              tokenFeedback?.kind === 'error' ? '#f87171' : 'var(--polaris-border)',
                            color: 'var(--polaris-text)'
                          }}
                        />
                        <button
                          type="button"
                          disabled={tokenCheckState === 'checking' || !ghTokenInput.trim()}
                          onClick={() => void checkTokenQuota(ghTokenInput, 'save')}
                          className="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold disabled:opacity-60 polaris-btn-press"
                          style={{
                            backgroundColor: 'var(--polaris-primary-bg)',
                            color: 'var(--polaris-primary-fg)'
                          }}
                        >
                          {tokenCheckState === 'checking'
                            ? t('settings.tokenVerifying')
                            : t('common.save')}
                        </button>
                        {tokenSource !== 'none' && (
                          <button
                            type="button"
                            disabled={tokenCheckState === 'checking'}
                            onClick={() => void checkTokenQuota(getEffectiveGitHubToken(), 'test')}
                            className="shrink-0 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium disabled:opacity-60 polaris-btn-press"
                            style={{
                              backgroundColor: 'var(--polaris-card)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-text)'
                            }}
                          >
                            {t('settings.tokenTest')}
                          </button>
                        )}
                        {hasGhToken && (
                          <button
                            type="button"
                            disabled={tokenCheckState === 'checking'}
                            onClick={() => {
                              clearGitHubToken();
                              const nextSource = getGitHubTokenSource();
                              setGhTokenInput('');
                              setHasGhToken(false);
                              setTokenSource(nextSource);
                              setTokenCheckState('idle');
                              setTokenQuota(null);
                              setTokenFeedback(null);
                              showToast(
                                nextSource === 'gist'
                                  ? t('settings.tokenClearedFallbackToast')
                                  : t('settings.tokenClearedToast')
                              );
                            }}
                            className="shrink-0 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--polaris-card)',
                              borderColor: 'var(--polaris-border)',
                              color: 'var(--polaris-muted)'
                            }}
                          >
                            {t('common.clear')}
                          </button>
                        )}
                      </div>
                      {tokenFeedback && (
                        <p
                          className="text-[11px] leading-relaxed polaris-num"
                          style={{
                            color:
                              tokenFeedback.kind === 'error'
                                ? '#f87171'
                                : tokenFeedback.kind === 'warn'
                                  ? 'var(--polaris-amber)'
                                  : 'var(--polaris-muted)'
                          }}
                        >
                          {tokenFeedback.text}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSubmenu === 'backup' && (
              <div className="space-y-3 text-xs">
                <p style={{ color: 'var(--polaris-muted)' }}>
                  {t('settings.backupDesc')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleOpenExport}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border font-medium"
                    style={{
                      backgroundColor: 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-text)'
                    }}
                  >
                    <Download size={13} />
                    <span>{t('settings.exportBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubmenu(null);
                      setImportFeedback(null);
                      setImportModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border font-medium"
                    style={{
                      backgroundColor: 'var(--polaris-surface)',
                      borderColor: 'var(--polaris-border)',
                      color: 'var(--polaris-text)'
                    }}
                  >
                    <Upload size={13} />
                    <span>{t('settings.importBtn')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        </ModalPortal>
      )}

      {showSignerPicker && (
        <SignerPickerModal
          mode="settings"
          activeSignerId={activeSigner.id}
          customSigner={prefs.customSigner}
          onClose={() => setShowSignerPicker(false)}
          onSelect={(chosenId) => {
            savePrefs({ defaultSigner: chosenId });
            setLastUsedSigner(chosenId);
            setShowSignerPicker(false);
            showToast(
              t('settings.defaultSignerToast', {
                name: getSignerById(chosenId, prefs.customSigner, locale).name
              })
            );
          }}
          onSaveCustomSigner={(config: CustomSignerConfig | null) => {
            const wasCustom = prefs.defaultSigner === 'custom';
            const next = savePrefs({ customSigner: config });
            setPrefs(next);
            triggerHaptic('selection');
            if (config) {
              showToast(
                t('settings.customSignerSaved', {
                  name: next.customSigner?.name || t('signer.customDefaultName')
                })
              );
            } else {
              showToast(
                wasCustom
                  ? t('settings.customSignerClearedFallback')
                  : t('settings.customSignerCleared')
              );
            }
          }}
        />
      )}

      {exportModalJson && (
        <Suspense fallback={null}>
          <ExportBackupModal
            exportJson={exportModalJson}
            onClose={() => setExportModalJson(null)}
            onCopy={(text, msg) => void copyText(text, msg)}
            onDownload={() => void handleDownloadExport()}
          />
        </Suspense>
      )}

      {importModalOpen && (
        <Suspense fallback={null}>
          <ImportBackupModal
            importText={importText}
            importFeedback={importFeedback}
            onChangeText={setImportText}
            onFileChange={handleFileImport}
            onConfirm={handleConfirmImport}
            onClose={() => setImportModalOpen(false)}
          />
        </Suspense>
      )}

      {aboutModalOpen && (
        <Suspense fallback={null}>
          <InfoLegalModal
            appVersion={APP_VERSION}
            siteConfig={siteConfig}
            onClose={() => setAboutModalOpen(false)}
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
