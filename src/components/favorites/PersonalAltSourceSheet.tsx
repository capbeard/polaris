import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppLauncher } from '@capacitor/app-launcher';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Rss,
  Unlink
} from 'lucide-react';
import PolarisSheet from '@/components/PolarisSheet';
import { useLocale } from '@/lib/i18n';
import { getNativeCapabilities, isNativeApp, shareContent, triggerHaptic } from '@/lib/native';
import {
  PERSONAL_ALTSOURCE_FILENAME,
  PERSONAL_ALTSOURCE_UPDATED_EVENT,
  buildPersonalAltSource,
  buildSourceSchemeUrl,
  getDefaultPersonalSourceName,
  getPersonalAltSourceState,
  getPersonalAltSourceToken,
  publishPersonalAltSource,
  unbindPersonalAltSource,
  updatePersonalAltSourceState,
  type AltSourceImportTarget,
  type PersonalAltSourceState
} from '@/lib/personalAltSource';
import { STORAGE_CHANGE_EVENT } from '@/lib/storage';
import { formatRelativeTime } from '@/lib/time';
import type { LiveReleaseInfo } from '@/lib/githubReleases';
import type { AppEntry, FavoriteRecord, SiteConfig } from '@/types/contract';

interface Props {
  favorites: FavoriteRecord[];
  appCatalog: Record<string, AppEntry>;
  customCatalog: Record<string, AppEntry>;
  liveReleases: Record<string, LiveReleaseInfo>;
  siteConfig: SiteConfig | null;
  onCopy: (text: string, label: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export default function PersonalAltSourceSheet({
  favorites,
  appCatalog,
  customCatalog,
  liveReleases,
  siteConfig,
  onCopy,
  onToast,
  onClose
}: Props) {
  const { locale, t } = useLocale();
  const [sourceState, setSourceState] = useState<PersonalAltSourceState>(() =>
    getPersonalAltSourceState()
  );
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getPersonalAltSourceToken()));
  const [sourceName, setSourceName] = useState<string>(
    () =>
      getPersonalAltSourceState().sourceName ||
      getDefaultPersonalSourceName(locale, getPersonalAltSourceState().ownerLogin)
  );
  const [syncing, setSyncing] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmUnbind, setConfirmUnbind] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [needsSettingsGuide, setNeedsSettingsGuide] = useState(false);

  useEffect(() => {
    const syncLocal = () => {
      setSourceState(getPersonalAltSourceState());
      setHasToken(Boolean(getPersonalAltSourceToken()));
    };
    window.addEventListener(PERSONAL_ALTSOURCE_UPDATED_EVENT, syncLocal);
    window.addEventListener(STORAGE_CHANGE_EVENT, syncLocal);
    return () => {
      window.removeEventListener(PERSONAL_ALTSOURCE_UPDATED_EVENT, syncLocal);
      window.removeEventListener(STORAGE_CHANGE_EVENT, syncLocal);
    };
  }, []);

  const built = useMemo(
    () =>
      buildPersonalAltSource({
        favorites,
        appCatalog,
        customCatalog,
        liveReleases,
        siteConfig,
        sourceName,
        ownerLogin: sourceState.ownerLogin,
        locale
      }),
    [favorites, appCatalog, customCatalog, liveReleases, siteConfig, sourceName, sourceState.ownerLogin, locale]
  );

  const canExport = built.includedCount > 0;
  const isPublished = Boolean(sourceState.gistId && sourceState.rawUrl);
  const activeError = inlineError || sourceState.lastError || null;

  const persistNameIfChanged = useCallback(
    (nextName: string) => {
      const trimmed = nextName.trim();
      if (trimmed && trimmed !== sourceState.sourceName) {
        updatePersonalAltSourceState({ sourceName: trimmed });
      }
    },
    [sourceState.sourceName]
  );

  const handleDownloadJson = async () => {
    if (!canExport) return;
    persistNameIfChanged(sourceName);
    if (isNativeApp()) {
      try {
        const res = await shareContent({
          title: sourceName.trim() || built.document.name || 'Polaris AltSource',
          fileName: PERSONAL_ALTSOURCE_FILENAME,
          fileContent: built.json
        });
        if (res.outcome === 'shared') {
          triggerHaptic('success');
          onToast(t('personalSource.toastShared'));
        } else if (res.outcome === 'copied') {
          triggerHaptic('light');
          onToast(t('personalSource.toastCopiedFallback'));
        } else if (res.outcome !== 'dismissed') {
          triggerHaptic('error');
          onToast(t('personalSource.toastDownloadFailed'));
        }
      } catch {
        triggerHaptic('error');
        onToast(t('personalSource.toastDownloadFailed'));
      }
      return;
    }
    try {
      const blob = new Blob([built.json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = PERSONAL_ALTSOURCE_FILENAME;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      triggerHaptic('medium');
      onToast(t('personalSource.toastDownloaded'));
    } catch {
      triggerHaptic('error');
      onToast(t('personalSource.toastDownloadFailed'));
    }
  };

  const handleCopyJson = () => {
    if (!canExport) return;
    persistNameIfChanged(sourceName);
    triggerHaptic('light');
    onCopy(built.json, t('personalSource.jsonLabel'));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleCopyRawUrl = () => {
    if (!sourceState.rawUrl) return;
    triggerHaptic('light');
    onCopy(sourceState.rawUrl, t('personalSource.rawUrlLabel'));
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handlePublishOrSync = async () => {
    if (syncing || !canExport) return;
    setSyncing(true);
    setInlineError(null);
    setNeedsSettingsGuide(false);
    persistNameIfChanged(sourceName);
    triggerHaptic('medium');

    try {
      const res = await publishPersonalAltSource({
        favorites,
        appCatalog,
        customCatalog,
        liveReleases,
        siteConfig,
        sourceName: sourceName.trim() || undefined,
        locale
      });

      if (res.ok && !res.skipped) {
        setSourceState(res.state);
        triggerHaptic('success');
        onToast(
          res.created
            ? t('personalSource.toastCreated', { count: res.includedCount })
            : t('personalSource.toastSynced', { count: res.includedCount })
        );
      } else if (!res.ok) {
        setSourceState(res.state);
        setInlineError(res.message);
        triggerHaptic('error');
        if (res.reason === 'no_token' || res.reason === 'auth' || res.reason === 'permission') {
          setNeedsSettingsGuide(true);
        }
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleAutoSync = () => {
    const next = !sourceState.autoSync;
    triggerHaptic('selection');
    setSourceState(updatePersonalAltSourceState({ autoSync: next }));
  };

  const handleOpenInStore = async (target: AltSourceImportTarget) => {
    if (!sourceState.rawUrl) return;
    const schemeUrl = buildSourceSchemeUrl(target, sourceState.rawUrl);
    const storeName =
      target === 'sidestore' ? 'SideStore' : target === 'altstore' ? 'AltStore' : 'Feather';
    triggerHaptic('medium');

    const caps = getNativeCapabilities();
    if (isNativeApp() && caps.appLauncher) {
      try {
        const opened = await AppLauncher.openUrl({ url: schemeUrl });
        if (opened.completed) return;
      } catch {
        // Fallback to copy below
      }
      onCopy(sourceState.rawUrl, t('personalSource.storeFallbackLabel', { name: storeName }));
      return;
    }

    try {
      window.location.href = schemeUrl;
    } catch {
      onCopy(sourceState.rawUrl, t('personalSource.storeFallbackLabel', { name: storeName }));
    }
  };

  const handleConfirmUnbind = () => {
    triggerHaptic('light');
    const next = unbindPersonalAltSource();
    setSourceState(next);
    setConfirmUnbind(false);
    setInlineError(null);
    setNeedsSettingsGuide(false);
    onToast(t('personalSource.toastUnbound'));
  };

  const lastSyncedRel = sourceState.lastSyncedAt
    ? formatRelativeTime(sourceState.lastSyncedAt, locale)
    : '';

  return (
    <PolarisSheet
      title={t('personalSource.title')}
      subtitle={t('personalSource.subtitle')}
      ariaLabel={t('personalSource.title')}
      closeAriaLabel={t('common.close')}
      onClose={onClose}
      closeDisabled={syncing}
    >
      {/* 顶部摘要 + 源名称输入 */}
      <div
        className="rounded-2xl border p-3.5 space-y-3"
        style={{
          backgroundColor: 'var(--polaris-surface)',
          borderColor: 'var(--polaris-border)'
        }}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Rss size={13} style={{ color: 'var(--polaris-gold)' }} />
            <span className="polaris-num" style={{ color: 'var(--polaris-text)' }}>
              {canExport
                ? t('personalSource.includedCount', { count: built.includedCount })
                : t('personalSource.emptyIncluded')}
            </span>
          </div>
          {built.skippedCount > 0 && (
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
              {t('personalSource.skippedHint', { count: built.skippedCount })}
            </p>
          )}
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium" style={{ color: 'var(--polaris-muted)' }}>
            {t('personalSource.nameLabel')}
          </span>
          <input
            type="text"
            value={sourceName}
            maxLength={60}
            disabled={syncing}
            placeholder={getDefaultPersonalSourceName(locale, sourceState.ownerLogin)}
            onChange={(e) => setSourceName(e.target.value)}
            onBlur={() => persistNameIfChanged(sourceName)}
            className="w-full px-3 py-2 rounded-xl border text-[16px] lg:text-xs outline-none transition-colors"
            style={{
              backgroundColor: 'var(--polaris-surface-2)',
              borderColor: 'var(--polaris-border)',
              color: 'var(--polaris-text)'
            }}
          />
        </label>
      </div>

      {/* 动作区 1：零门槛本地导出 */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium px-0.5" style={{ color: 'var(--polaris-muted)' }}>
          {t('personalSource.localSectionTitle')}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!canExport}
            onClick={() => void handleDownloadJson()}
            className="h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 polaris-optical-btn polaris-btn-press disabled:opacity-45"
          >
            <Download size={13} strokeWidth={1.85} />
            <span className="truncate">{t('personalSource.downloadJson')}</span>
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={handleCopyJson}
            className="h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 polaris-optical-btn polaris-btn-press disabled:opacity-45"
          >
            {copiedJson ? (
              <Check size={13} strokeWidth={2} style={{ color: 'var(--polaris-gold)' }} />
            ) : (
              <Copy size={13} strokeWidth={1.85} />
            )}
            <span className="truncate">
              {copiedJson ? t('personalSource.copiedShort') : t('personalSource.copyJson')}
            </span>
          </button>
        </div>
      </div>

      {/* 动作区 2：独立 Secret Gist 个人订阅直链 */}
      <div
        className="rounded-2xl border p-3.5 space-y-3"
        style={{
          backgroundColor: 'var(--polaris-surface)',
          borderColor: isPublished ? 'var(--polaris-gold-border)' : 'var(--polaris-border)'
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--polaris-text)' }}>
            {t('personalSource.gistSectionTitle')}
          </span>
          {isPublished && lastSyncedRel && (
            <span className="text-[11px] polaris-num shrink-0" style={{ color: 'var(--polaris-muted)' }}>
              {t('personalSource.lastSyncedAt', { time: lastSyncedRel })}
            </span>
          )}
        </div>

        {!isPublished ? (
          <div className="space-y-2.5">
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
              {t('personalSource.gistIntro')}
            </p>

            {!hasToken ? (
              <div
                className="rounded-xl border p-2.5 flex items-center justify-between gap-2.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--polaris-surface-2)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-muted)'
                }}
              >
                <span className="leading-snug">{t('personalSource.tokenGuide')}</span>
                <a
                  href="/settings"
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full font-medium polaris-btn-press"
                  style={{
                    backgroundColor: 'var(--polaris-primary-bg)',
                    color: 'var(--polaris-primary-fg)'
                  }}
                >
                  <span>{t('personalSource.goSettings')}</span>
                  <ExternalLink size={11} />
                </a>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canExport || syncing}
                onClick={() => void handlePublishOrSync()}
                className="w-full h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 polaris-btn-press disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--polaris-primary-bg)',
                  color: 'var(--polaris-primary-fg)'
                }}
              >
                {syncing ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Rss size={14} strokeWidth={1.85} />
                )}
                <span>
                  {syncing
                    ? t('personalSource.publishing')
                    : t('personalSource.createGistBtn')}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* 永久稳定 Raw 直链 */}
            <div
              className="rounded-xl border px-2.5 py-2 text-[11px] font-mono break-all select-all leading-relaxed"
              style={{
                backgroundColor: 'var(--polaris-surface-2)',
                borderColor: 'var(--polaris-border)',
                color: 'var(--polaris-text)'
              }}
            >
              {sourceState.rawUrl}
            </div>

            {/* 复制直链 + 立即同步 */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopyRawUrl}
                className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 polaris-btn-press"
                style={{
                  backgroundColor: 'var(--polaris-primary-bg)',
                  color: 'var(--polaris-primary-fg)'
                }}
              >
                {copiedUrl ? <Check size={13} strokeWidth={2} /> : <Copy size={13} strokeWidth={1.85} />}
                <span className="truncate">
                  {copiedUrl ? t('personalSource.copiedShort') : t('personalSource.copyUrlBtn')}
                </span>
              </button>
              <button
                type="button"
                disabled={!canExport || syncing}
                onClick={() => void handlePublishOrSync()}
                className="h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 polaris-optical-btn polaris-btn-press disabled:opacity-45"
              >
                <RefreshCw size={13} strokeWidth={1.85} className={syncing ? 'animate-spin' : ''} />
                <span className="truncate">
                  {syncing ? t('personalSource.syncing') : t('personalSource.syncNowBtn')}
                </span>
              </button>
            </div>

            {/* 一键导入 SideStore / AltStore / Feather（375px 窄屏 3 列单行不折行） */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                aria-label={t('personalSource.openSideStore')}
                title={t('personalSource.openSideStore')}
                onClick={() => void handleOpenInStore('sidestore')}
                className="h-8.5 px-2 rounded-xl text-[11px] font-medium whitespace-nowrap inline-flex items-center justify-center gap-1 polaris-optical-btn polaris-btn-press"
              >
                <ExternalLink size={11} className="shrink-0" />
                <span className="truncate">SideStore</span>
              </button>
              <button
                type="button"
                aria-label={t('personalSource.openAltStore')}
                title={t('personalSource.openAltStore')}
                onClick={() => void handleOpenInStore('altstore')}
                className="h-8.5 px-2 rounded-xl text-[11px] font-medium whitespace-nowrap inline-flex items-center justify-center gap-1 polaris-optical-btn polaris-btn-press"
              >
                <ExternalLink size={11} className="shrink-0" />
                <span className="truncate">AltStore</span>
              </button>
              <button
                type="button"
                aria-label={t('personalSource.openFeather')}
                title={t('personalSource.openFeather')}
                onClick={() => void handleOpenInStore('feather')}
                className="h-8.5 px-2 rounded-xl text-[11px] font-medium whitespace-nowrap inline-flex items-center justify-center gap-1 polaris-optical-btn polaris-btn-press"
              >
                <ExternalLink size={11} className="shrink-0" />
                <span className="truncate">Feather</span>
              </button>
            </div>

            {/* 自动静默同步轻量开关 */}
            <div
              className="flex items-center justify-between gap-3 pt-2.5 border-t"
              style={{ borderColor: 'var(--polaris-border)' }}
            >
              <div className="min-w-0">
                <p className="text-xs font-medium" style={{ color: 'var(--polaris-text)' }}>
                  {t('personalSource.autoSyncLabel')}
                </p>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--polaris-muted)' }}>
                  {t('personalSource.autoSyncDesc')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sourceState.autoSync}
                aria-label={t('personalSource.autoSyncLabel')}
                onClick={handleToggleAutoSync}
                className="shrink-0 relative inline-flex h-6 w-11 items-center rounded-full transition-colors polaris-btn-press"
                style={{
                  backgroundColor: sourceState.autoSync
                    ? 'var(--polaris-gold)'
                    : 'var(--polaris-border)'
                }}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                    sourceState.autoSync ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* 底部轻量解绑 */}
            <div
              className="pt-2 border-t flex items-center justify-between gap-2 text-[11px]"
              style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
            >
              {!confirmUnbind ? (
                <button
                  type="button"
                  onClick={() => setConfirmUnbind(true)}
                  className="inline-flex items-center gap-1 hover:opacity-80 polaris-btn-press"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  <Unlink size={11} />
                  <span>{t('personalSource.unbindBtn')}</span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="truncate">{t('personalSource.unbindConfirm')}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmUnbind(false)}
                      className="px-2 py-0.5 rounded-full"
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmUnbind}
                      className="px-2.5 py-0.5 rounded-full font-medium text-red-500"
                    >
                      {t('personalSource.unbindAction')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 错误展示（不阻断本地导出） */}
        {activeError && (
          <div
            className="rounded-xl border px-2.5 py-2 flex items-start gap-2 text-[11px] leading-relaxed"
            style={{
              backgroundColor: 'var(--polaris-surface-2)',
              borderColor: 'rgba(239, 68, 68, 0.35)',
              color: '#ef4444'
            }}
          >
            <AlertCircle size={13} className="shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <p>{activeError}</p>
              {needsSettingsGuide && (
                <a
                  href="/settings"
                  className="inline-flex items-center gap-1 underline underline-offset-2 font-medium"
                  style={{ color: 'var(--polaris-gold)' }}
                >
                  <span>{t('personalSource.goSettings')}</span>
                  <ExternalLink size={10} />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </PolarisSheet>
  );
}
