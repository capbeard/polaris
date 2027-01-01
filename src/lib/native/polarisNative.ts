import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { IosSignerId, ResolvedLocale } from '@/types/contract';
import { LOCALE_CHANGE_EVENT, getCurrentLocale } from '../i18n';
import { openExternalUrl } from './externalLinks';
import { normalizeRoutePathname, toNativeRouteUrl } from './internalLinks';
import { getNativeCapabilities, isNativeIos } from './platform';
import { IOS_SIGNERS } from './signers';

export type NativeTranslationMode = 'session' | 'presentation' | 'unsupported' | 'fallback';
export type TranslationTargetLang = 'zh-Hans' | 'en';
export type QuickActionId = 'search' | 'updates' | 'add-source';

export const QUICK_ACTION_EVENT = 'polaris:quick-action';

export interface NativeTranslationAvailability {
  supported: boolean;
  mode: 'session' | 'presentation' | 'unsupported';
}

interface NativeTranslateTextResponse {
  supported: boolean;
  mode: NativeTranslationMode;
  translatedText?: string;
  dismissed?: boolean;
  cancelled?: boolean;
  error?: string;
}

interface NativeDetectSignersResponse {
  signers?: Record<string, boolean>;
}

export interface ShareContentInput {
  title?: string;
  text?: string;
  url?: string;
  fileName?: string;
  fileContent?: string;
}

interface NativeShareResponse {
  completed?: boolean;
  dismissed?: boolean;
  activityType?: string;
}

export type ShareContentOutcome =
  | 'shared'
  | 'dismissed'
  | 'downloaded'
  | 'copied'
  | 'unsupported';

export type TranslateNotesResult =
  | { outcome: 'translated'; text: string; mode: 'session' | 'presentation' }
  | { outcome: 'dismissed' }
  | { outcome: 'web-fallback'; url: string };

interface PolarisNativePluginContract {
  getTranslationAvailability(): Promise<NativeTranslationAvailability>;
  translateText(options: {
    text: string;
    targetLang: TranslationTargetLang;
  }): Promise<NativeTranslateTextResponse>;
  detectInstalledSigners(): Promise<NativeDetectSignersResponse>;
  shareContent(options: ShareContentInput): Promise<NativeShareResponse>;
  syncQuickActions(options: { locale: ResolvedLocale }): Promise<{ ok?: boolean }>;
  consumePendingShortcut(): Promise<{ action?: string }>;
  downloadIPA(options: { url: string; fileName?: string }): Promise<{ status?: string }>;
  cancelDownload(): Promise<void>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: { percent?: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'shortcutAction',
    listenerFunc: (data: { action?: string }) => void
  ): Promise<PluginListenerHandle>;
}

type QuickActionWindow = Window & {
  __polarisOpenSearch?: (opts?: { initialQuery?: string }) => void;
  __polarisPendingOpenSearch?: boolean;
  __polarisPendingQuickAction?: QuickActionId;
};

let cachedPlugin: PolarisNativePluginContract | null = null;

function getPolarisNativePlugin(): PolarisNativePluginContract | null {
  if (!isNativeIos()) return null;
  try {
    if (
      typeof Capacitor.isPluginAvailable === 'function' &&
      !Capacitor.isPluginAvailable('PolarisNative')
    ) {
      return null;
    }
    if (!cachedPlugin && typeof registerPlugin === 'function') {
      cachedPlugin = registerPlugin<PolarisNativePluginContract>('PolarisNative');
    }
    return cachedPlugin;
  } catch {
    return null;
  }
}

/** Check Apple Translation framework availability safely (returns unsupported on Web & iOS < 17.4). */
export async function getNativeTranslationAvailability(): Promise<NativeTranslationAvailability> {
  const plugin = getPolarisNativePlugin();
  if (!plugin) {
    return { supported: false, mode: 'unsupported' };
  }
  try {
    const res = await plugin.getTranslationAvailability();
    if (res?.supported && (res.mode === 'session' || res.mode === 'presentation')) {
      return { supported: true, mode: res.mode };
    }
    return { supported: false, mode: 'unsupported' };
  } catch {
    return { supported: false, mode: 'unsupported' };
  }
}

/**
 * Determine whether release notes need translation under the active UI locale:
 * - In `zh-CN`: returns `'zh-Hans'` when text is predominantly Latin/non-Chinese.
 * - In `en`: returns `'en'` when text contains substantial CJK characters.
 * - Returns `null` when notes already match the user's reading language or are empty.
 */
export function detectReleaseNotesTranslationTarget(
  text: string | undefined,
  locale: ResolvedLocale = 'zh-CN'
): TranslationTargetLang | null {
  const raw = String(text || '').trim();
  if (!raw) return null;

  // Drop compound bilingual heading lines such as `English / Fixed` or `中文 / 修复`
  // so they do not skew the language ratio.
  const headingRe = /^[ \t]*(?:#{1,6}[ \t]*|\*\*|__)?[ \t]*(?:English|Chinese|中文|简体中文)[ \t]*\/[^\n]{0,40}$/gim;
  const body = raw.replace(headingRe, ' ');
  const stripped = body
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bv?\d+(?:\.\d+)+[A-Za-z0-9._+-]*\b/g, ' ');

  const cjkChars = (stripped.match(/[\u3400-\u9fff]/g) || []).length;
  const latinWords = (stripped.match(/[A-Za-z]{2,}/g) || []).length;

  if (locale === 'zh-CN') {
    if (latinWords >= 4 && cjkChars < latinWords * 1.2) {
      return 'zh-Hans';
    }
    // Bilingual notes: non-Chinese content comes first -> still offer translation.
    const firstCjk = stripped.search(/[\u3400-\u9fff]/);
    const firstLatin = stripped.search(/[A-Za-z]{2,}/);
    if (latinWords >= 4 && firstLatin >= 0 && (firstCjk < 0 || firstLatin < firstCjk)) {
      return 'zh-Hans';
    }
    return null;
  }

  if (cjkChars >= 4) {
    return 'en';
  }
  return null;
}

/** Construct clean web fallback translation URL for Web PWA & iOS 16.0–17.3. */
export function buildWebTranslateUrl(
  text: string,
  targetLang: TranslationTargetLang
): string {
  const tl = targetLang === 'zh-Hans' ? 'zh-CN' : 'en';
  const snippet = String(text || '').trim().slice(0, 3600);
  return `https://translate.google.com/?sl=auto&tl=${tl}&text=${encodeURIComponent(snippet)}&op=translate`;
}

/**
 * Translate release notes on-device via Apple Translation (iOS 18 silent session / iOS 17.4 sheet),
 * gracefully falling back to web translation on iOS 16 and Web PWA.
 */
export async function translateReleaseNotes(
  text: string,
  targetLang: TranslationTargetLang
): Promise<TranslateNotesResult> {
  const clean = String(text || '').trim();
  const fallbackUrl = buildWebTranslateUrl(clean, targetLang);
  if (!clean) {
    return { outcome: 'dismissed' };
  }

  const plugin = getPolarisNativePlugin();
  if (plugin) {
    try {
      const res = await plugin.translateText({ text: clean, targetLang });
      if (typeof res?.translatedText === 'string' && res.translatedText.trim()) {
        return {
          outcome: 'translated',
          text: res.translatedText.trim(),
          mode: res.mode === 'presentation' ? 'presentation' : 'session'
        };
      }
      if (res?.dismissed || res?.cancelled) {
        return { outcome: 'dismissed' };
      }
    } catch {
      // Fall through to web translation fallback
    }
  }

  void openExternalUrl(fallbackUrl);
  return { outcome: 'web-fallback', url: fallbackUrl };
}

const SIGNER_DETECT_TTL_MS = 15_000;
let cachedInstalledSigners: {
  expiresAt: number;
  map: Partial<Record<IosSignerId, boolean>>;
} | null = null;

export function clearInstalledSignersCache(): void {
  cachedInstalledSigners = null;
}

/**
 * Detect installed iOS signers via `UIApplication.canOpenURL` against Info.plist schemes.
 * Returns `{}` cleanly on Web PWA / non-iOS environments without hiding any signers.
 */
export async function detectInstalledSigners(
  forceRefresh = false
): Promise<Partial<Record<IosSignerId, boolean>>> {
  if (!isNativeIos()) return {};

  if (!forceRefresh && cachedInstalledSigners && cachedInstalledSigners.expiresAt > Date.now()) {
    return cachedInstalledSigners.map;
  }

  const map: Partial<Record<IosSignerId, boolean>> = {};
  const plugin = getPolarisNativePlugin();
  if (plugin) {
    try {
      const res = await plugin.detectInstalledSigners();
      if (res?.signers && typeof res.signers === 'object') {
        for (const s of IOS_SIGNERS) {
          if (s.id === 'trollstore') continue;
          if (typeof res.signers[s.id] === 'boolean') {
            map[s.id] = res.signers[s.id];
          }
        }
        cachedInstalledSigners = { expiresAt: Date.now() + SIGNER_DETECT_TTL_MS, map };
        return map;
      }
    } catch {
      // Fall back to AppLauncher below if available
    }
  }

  const caps = getNativeCapabilities();
  if (caps.appLauncher) {
    await Promise.all(
      IOS_SIGNERS.filter((s) => s.id !== 'trollstore').map(async (s) => {
        try {
          const check = await AppLauncher.canOpenUrl({ url: s.scheme });
          map[s.id] = Boolean(check?.value);
        } catch {
          map[s.id] = false;
        }
      })
    );
    cachedInstalledSigners = { expiresAt: Date.now() + SIGNER_DETECT_TTL_MS, map };
  }

  return map;
}

async function copyTextFallback(value: string): Promise<boolean> {
  if (!value || typeof window === 'undefined') return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isMobileWebUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
}

/**
 * Share links, text, or temporary JSON backup files:
 * 1. Native iOS: `UIActivityViewController` (AirDrop, Save to Files / iCloud Drive, Messages, etc.)
 * 2. Web PWA: `navigator.share` (on supported browsers) -> Blob file download / clipboard copy fallback.
 */
export async function shareContent(
  input: ShareContentInput
): Promise<{ outcome: ShareContentOutcome }> {
  const plugin = getPolarisNativePlugin();
  if (plugin) {
    try {
      const res = await plugin.shareContent(input);
      return { outcome: res?.completed ? 'shared' : 'dismissed' };
    } catch {
      // Fall through to Web fallback if native call rejects
    }
  }

  // File share / export path (e.g. JSON backup)
  if (typeof input.fileContent === 'string' && input.fileContent.length > 0) {
    const safeFileName = (input.fileName || 'polaris-backup.json').trim() || 'polaris-backup.json';

    if (
      isMobileWebUserAgent() &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof File === 'function'
    ) {
      try {
        const file = new File([input.fileContent], safeFileName, {
          type: 'application/json;charset=utf-8'
        });
        if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
          await navigator.share({
            ...(input.title ? { title: input.title } : {}),
            files: [file]
          });
          return { outcome: 'shared' };
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return { outcome: 'dismissed' };
        }
        // Fall through to Blob download
      }
    }

    if (
      typeof document !== 'undefined' &&
      typeof Blob === 'function' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      try {
        const blob = new Blob([input.fileContent], { type: 'application/json;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = safeFileName;
        anchor.click();
        URL.revokeObjectURL(blobUrl);
        return { outcome: 'downloaded' };
      } catch {
        // Fall through to clipboard
      }
    }

    const copied = await copyTextFallback(input.fileContent);
    return { outcome: copied ? 'copied' : 'unsupported' };
  }

  // Text / link share path
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        ...(input.title ? { title: input.title } : {}),
        ...(input.text ? { text: input.text } : {}),
        ...(input.url ? { url: input.url } : {})
      });
      return { outcome: 'shared' };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { outcome: 'dismissed' };
      }
      // Fall through to clipboard fallback
    }
  }

  const copyCandidate = input.url || input.text || input.title || '';
  const copied = await copyTextFallback(copyCandidate);
  return { outcome: copied ? 'copied' : 'unsupported' };
}

export function normalizeQuickActionId(raw?: string | null): QuickActionId | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'search' || s === 'app.polaris.ios.shortcut.search') return 'search';
  if (s === 'updates' || s === 'app.polaris.ios.shortcut.updates') return 'updates';
  if (s === 'add-source' || s === 'app.polaris.ios.shortcut.add-source') return 'add-source';
  return null;
}

export function consumePendingQuickAction(): QuickActionId | null {
  if (typeof window === 'undefined') return null;
  const win = window as QuickActionWindow;
  const pending = win.__polarisPendingQuickAction || null;
  if (pending) {
    delete win.__polarisPendingQuickAction;
  }
  return pending;
}

export function routeQuickAction(rawAction?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  const action = normalizeQuickActionId(rawAction);
  if (!action) return false;

  const win = window as QuickActionWindow;
  try {
    window.sessionStorage?.setItem('polaris:home-redirected', '1');
  } catch {
    // ignore
  }

  if (action === 'search') {
    if (typeof win.__polarisOpenSearch === 'function') {
      win.__polarisOpenSearch();
    } else {
      win.__polarisPendingOpenSearch = true;
      window.dispatchEvent(new CustomEvent('polaris:open-search'));
    }
    return true;
  }

  const pathname = normalizeRoutePathname(window.location.pathname);

  if (action === 'updates') {
    if (pathname === '/favorites') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      window.dispatchEvent(new CustomEvent('polaris:tab-refresh', { detail: { tab: 'favorites' } }));
    } else {
      window.location.href = toNativeRouteUrl('/favorites?quickAction=updates');
    }
    return true;
  }

  // action === 'add-source'
  if (pathname === '/') {
    win.__polarisPendingQuickAction = 'add-source';
    window.dispatchEvent(
      new CustomEvent<{ action: QuickActionId }>(QUICK_ACTION_EVENT, {
        detail: { action: 'add-source' }
      })
    );
  } else {
    window.location.href = toNativeRouteUrl('/?tab=sources&quickAction=add-source');
  }
  return true;
}

export async function syncNativeQuickActions(locale?: ResolvedLocale): Promise<void> {
  const plugin = getPolarisNativePlugin();
  if (!plugin) return;
  try {
    await plugin.syncQuickActions({ locale: locale ?? getCurrentLocale() });
  } catch {
    // Ignore on unsupported platforms
  }
}

let quickActionsInitialized = false;

export function initQuickActionsBridge(): void {
  if (quickActionsInitialized || !isNativeIos() || typeof window === 'undefined') return;
  const plugin = getPolarisNativePlugin();
  if (!plugin) return;
  quickActionsInitialized = true;

  void syncNativeQuickActions(getCurrentLocale());

  window.addEventListener(LOCALE_CHANGE_EVENT, () => {
    void syncNativeQuickActions(getCurrentLocale());
  });

  void plugin
    .consumePendingShortcut()
    .then((res) => {
      if (res?.action) {
        routeQuickAction(res.action);
      }
    })
    .catch(() => {});

  void plugin
    .addListener('shortcutAction', (data) => {
      void plugin.consumePendingShortcut().catch(() => {});
      if (data?.action) {
        routeQuickAction(data.action);
      }
    })
    .catch(() => {});
}

export type IpaDownloadOutcome = 'shared' | 'dismissed' | 'cancelled';

/** True only inside the Polaris iOS shell with the native downloader available. */
export function canDownloadIpaNatively(): boolean {
  return getPolarisNativePlugin() !== null;
}

/**
 * Download an .ipa natively (follows redirects, no CORS) and present the iOS share sheet.
 * `onProgress` receives 0-100, or -1 when the total size is unknown.
 */
export async function downloadIpaNative(
  url: string,
  fileName: string,
  onProgress: (percent: number) => void
): Promise<IpaDownloadOutcome> {
  const plugin = getPolarisNativePlugin();
  if (!plugin) throw new Error('native downloader unavailable');
  let handle: PluginListenerHandle | null = null;
  try {
    handle = await plugin.addListener('downloadProgress', (data) => {
      if (typeof data?.percent === 'number') onProgress(data.percent);
    });
    const res = await plugin.downloadIPA({ url, fileName });
    return res?.status === 'cancelled' || res?.status === 'dismissed' ? res.status : 'shared';
  } finally {
    void handle?.remove();
  }
}

export async function cancelIpaDownload(): Promise<void> {
  try {
    await getPolarisNativePlugin()?.cancelDownload();
  } catch {
    // ignore
  }
}