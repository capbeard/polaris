import { AppLauncher } from '@capacitor/app-launcher';
import { Browser } from '@capacitor/browser';
import { sanitizeTelegramUrl } from '@/lib/url';
import { getNativeCapabilities, isNativeApp } from './platform';
import { canDownloadIpaNatively } from './polarisNative';

let installed = false;

function parseExternalHttpUrl(rawHref: string): string | null {
  if (!rawHref) return null;
  try {
    const parsed = new URL(rawHref, window.location.href);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.origin === window.location.origin) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  const safe = parseExternalHttpUrl(url);
  if (!safe) return;

  const caps = getNativeCapabilities();
  if (caps.isNative && caps.browser) {
    try {
      await Browser.open({ url: safe, presentationStyle: 'popover' });
      return;
    } catch {
      // Fallback to default window open if Browser plugin fails
    }
  }
  window.open(safe, '_blank', 'noopener,noreferrer');
}

/**
 * 打开 Telegram 白名单链接（支持 https://t.me / https://telegram.me / tg://）。
 * 原生端优先调用 AppLauncher 直接唤起 Telegram 客户端，避免困在应用内浏览器。
 */
export async function openTelegramUrl(rawUrl: string): Promise<void> {
  const safe = sanitizeTelegramUrl(rawUrl);
  if (!safe) return;

  if (isNativeApp()) {
    try {
      const res = await AppLauncher.openUrl({ url: safe });
      if (res?.completed) return;
    } catch {
      // Fall back to Browser/window when scheme cannot be launched
    }
    if (safe.startsWith('https://')) {
      await openExternalUrl(safe);
    }
    return;
  }
  window.open(safe, '_blank', 'noopener,noreferrer');
}

/**
 * 原生壳外链拦截：所有外部 http/https 链接（原帖、仓库、Docker Hub、外链下载等）
 * 统一交由系统浏览器打开，不困在 WebView；Telegram 白名单链接直唤客户端；
 * 不拦截同源路由及 loadcontroller:// 等自定义协议。
 */
export function installExternalLinkInterceptor(): void {
  if (installed || !isNativeApp() || typeof document === 'undefined') return;
  installed = true;

  document.addEventListener(
    'click',
    (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      // Native in-place .ipa download handles these itself (see useIpaDownload).
      if (anchor.hasAttribute('data-polaris-download') && canDownloadIpaNatively()) return;

      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#')) return;

      const tgUrl = sanitizeTelegramUrl(rawHref);
      if (tgUrl) {
        event.preventDefault();
        void openTelegramUrl(tgUrl);
        return;
      }

      const externalUrl = parseExternalHttpUrl(rawHref);
      if (!externalUrl) return;

      event.preventDefault();
      void openExternalUrl(externalUrl);
    },
    true
  );
}
