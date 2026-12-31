import { App } from '@capacitor/app';
import { LOCALE_CHANGE_EVENT, t } from '../i18n';
import { normalizeRoutePathname } from './internalLinks';
import {
  NETWORK_STATE_EVENT,
  formatCacheTimestamp,
  getOfflineBannerState,
  reportNetworkOnline,
  reportOfflineCacheHit,
  type OfflineBannerState
} from './offlineCache';
import { getNativeCapabilities, isNativeApp } from './platform';

let initialized = false;
let wasOffline = false;
let recoverTimer: ReturnType<typeof setTimeout> | null = null;

function resolveActiveTabId(): 'apps' | 'favorites' | 'settings' {
  const p = normalizeRoutePathname(window.location.pathname || '/');
  if (p.startsWith('/favorites')) return 'favorites';
  if (p.startsWith('/settings')) return 'settings';
  return 'apps';
}

function triggerCurrentTabRefresh(): void {
  const tab = resolveActiveTabId();
  window.dispatchEvent(new CustomEvent('polaris:tab-refresh', { detail: { tab } }));
}

function renderBanner(state: OfflineBannerState, recoveredMsg?: string): void {
  const banner = document.getElementById('polaris-offline-banner');
  const textEl = document.getElementById('polaris-offline-banner-text');
  const btnEl = document.getElementById('polaris-offline-banner-refresh');
  if (!banner || !textEl) return;

  if (recoveredMsg) {
    textEl.textContent = recoveredMsg;
    banner.classList.remove('hidden');
    banner.classList.add('flex');
    if (btnEl) btnEl.classList.add('hidden');
    return;
  }

  const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!browserOffline && !state.isUsingCache) {
    banner.classList.add('hidden');
    banner.classList.remove('flex');
    return;
  }

  const ts = formatCacheTimestamp(state.cachedAt);
  let msg = t('shell.offlineDefault');
  if (state.reason === 'bundled-snapshot') {
    msg = ts
      ? t('shell.bundledSnapshotAt', { time: ts })
      : t('shell.bundledSnapshot');
  } else if (state.reason === 'network-error' && !browserOffline) {
    msg = ts
      ? t('shell.networkErrorAt', { time: ts })
      : t('shell.networkError');
  } else if (ts) {
    msg = t('shell.offlineCachedAt', { time: ts });
  }

  textEl.textContent = msg;
  banner.classList.remove('hidden');
  banner.classList.add('flex');
  if (btnEl) btnEl.classList.remove('hidden');
}

export function initOfflineBanner(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  wasOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const btnEl = document.getElementById('polaris-offline-banner-refresh');
  if (btnEl) {
    btnEl.addEventListener('click', () => {
      triggerCurrentTabRefresh();
    });
  }

  const handleStateUpdate = (e: Event) => {
    if (recoverTimer) {
      clearTimeout(recoverTimer);
      recoverTimer = null;
    }
    const detail = (e as CustomEvent<OfflineBannerState>).detail || getOfflineBannerState();
    wasOffline = detail.isUsingCache;
    renderBanner(detail);
  };

  const handleOffline = () => {
    wasOffline = true;
    reportOfflineCacheHit(getOfflineBannerState().cachedAt, 'offline');
    renderBanner(getOfflineBannerState());
  };

  const handleOnline = () => {
    if (recoverTimer) clearTimeout(recoverTimer);
    if (wasOffline) {
      wasOffline = false;
      reportNetworkOnline();
      renderBanner(getOfflineBannerState(), t('shell.networkRecovered'));
      triggerCurrentTabRefresh();
      recoverTimer = setTimeout(() => {
        recoverTimer = null;
        renderBanner(getOfflineBannerState());
      }, 2200);
    } else {
      reportNetworkOnline();
      renderBanner(getOfflineBannerState());
    }
  };

  const handleLocaleChange = () => {
    renderBanner(getOfflineBannerState());
  };

  window.addEventListener(NETWORK_STATE_EVENT, handleStateUpdate);
  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);
  window.addEventListener(LOCALE_CHANGE_EVENT, handleLocaleChange);

  if (isNativeApp() && getNativeCapabilities().app) {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive && (wasOffline || getOfflineBannerState().isUsingCache)) {
        if (navigator.onLine !== false) {
          handleOnline();
        }
      }
    }).catch(() => {});
  }

  if (wasOffline || getOfflineBannerState().isUsingCache) {
    renderBanner(getOfflineBannerState());
  }
}
