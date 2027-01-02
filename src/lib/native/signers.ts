import { AppLauncher } from '@capacitor/app-launcher';
import type { CustomSignerConfig, InstallHint, IosSignerId, ResolvedLocale } from '@/types/contract';
import { t } from '../i18n';
import { getNativeCapabilities, isNativeApp } from './platform';

export interface IosSignerDef {
  id: IosSignerId;
  name: string;
  shortLabel: string;
  scheme: string;
  note: string;
}

export interface CustomSignerTemplateValidation {
  valid: boolean;
  scheme?: string;
  reason?: string;
}

export interface CustomSignerPreset {
  id: string;
  name: string;
  template: string;
  note: string;
  noteEn: string;
}

/**
 * 经公开源码/官方文档核验的自定义安装器快速预设清单（按需一键填入，不膨胀主列表）。
 * - KSign (Nyasami/Ksign): ksign://install/<raw https:// URL>（URL+scheme.swift 校验明文 https://）
 * - zContainer (getzeusapp/LiveContainer zcontainer): zcontainer://install?url=<encoded>
 * - BariStore (barismd/BariStore): ashell://baristore%20open%20ipa%20<encoded>
 */
export const CUSTOM_SIGNER_PRESETS: readonly CustomSignerPreset[] = [
  {
    id: 'ksign',
    name: 'KSign',
    template: 'ksign://install/{rawUrl}',
    note: '开源证书签名器（Feather 分支）',
    noteEn: 'Open-source certificate signer (Feather fork)'
  },
  {
    id: 'zcontainer',
    name: 'zContainer',
    template: 'zcontainer://install?url={url}',
    note: 'LiveContainer 分支容器',
    noteEn: 'LiveContainer fork container'
  },
  {
    id: 'baristore',
    name: 'BariStore',
    template: 'ashell://baristore%20open%20ipa%20{url}',
    note: '基于 a-Shell 的轻量安装器',
    noteEn: 'Lightweight installer via a-Shell'
  }
] as const;

const CUSTOM_SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;
const BLOCKED_CUSTOM_SIGNER_SCHEMES = new Set([
  'http',
  'https',
  'javascript',
  'data',
  'vbscript',
  'file',
  'blob',
  'about',
  'ftp',
  'ws',
  'wss',
  'mailto',
  'tel',
  'sms'
]);

/**
 * 校验用户自定义安装器 URL Scheme 模板：
 * - 仅允许合法自定义协议头（^[a-zA-Z][a-zA-Z0-9+.-]*://）
 * - 严格拒绝 http/https/javascript/data/vbscript/file/blob/about 等危险或非自定义协议
 * - 必须包含 {url} 或 {rawUrl} 占位符，且不含空白或控制字符
 */
export function validateCustomSignerTemplate(
  template: string,
  locale: ResolvedLocale = 'zh-CN'
): CustomSignerTemplateValidation {
  const isEn = locale === 'en';
  const trimmed = typeof template === 'string' ? template.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      reason: isEn ? 'Enter a URL scheme template' : '请填写 URL Scheme 模板'
    };
  }
  if (trimmed.length > 512) {
    return {
      valid: false,
      reason: isEn ? 'Template must be 512 characters or fewer' : '模板长度不能超过 512 个字符'
    };
  }
  if (/[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      valid: false,
      reason: isEn ? 'Template cannot contain spaces or line breaks' : '模板不能包含空格或换行符'
    };
  }

  const schemeMatch = CUSTOM_SCHEME_PREFIX_RE.exec(trimmed);
  if (!schemeMatch) {
    return {
      valid: false,
      reason: isEn
        ? 'Must start with a custom scheme (e.g. gonix://install?url={url})'
        : '必须以自定义协议开头（例如 gonix://install?url={url}）'
    };
  }

  const schemeName = schemeMatch[1].toLowerCase();
  if (BLOCKED_CUSTOM_SIGNER_SCHEMES.has(schemeName)) {
    return {
      valid: false,
      reason: isEn
        ? `${schemeName}:// is not allowed — use an app URL scheme`
        : `不允许使用 ${schemeName}:// 协议，请填写应用自定义 URL Scheme`
    };
  }

  if (!trimmed.includes('{url}') && !trimmed.includes('{rawUrl}')) {
    return {
      valid: false,
      reason: isEn
        ? 'Template must include {url} or {rawUrl}'
        : '模板必须包含 {url} 或 {rawUrl} 占位符'
    };
  }

  return { valid: true, scheme: `${schemeName}://` };
}

/**
 * 卡片主按钮防折行短名截断：中文/宽字符最多 6 字，英文/ASCII 最多 13 字符（完整兼容 zContainer / LiveContainer），缺省为「自定义」。
 */
export function formatCustomSignerShortLabel(
  name?: string | null,
  locale: ResolvedLocale = 'zh-CN'
): string {
  const fallback = locale === 'en' ? 'Custom' : '自定义';
  const cleaned = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (!cleaned) return fallback;

  let units = 0;
  let out = '';
  for (const ch of Array.from(cleaned)) {
    const cp = ch.codePointAt(0) ?? 0;
    const width = cp > 0x2e7f ? 2 : 1;
    if (units + width > 13) break;
    out += ch;
    units += width;
  }
  return out.trim() || fallback;
}

export function sanitizeCustomSigner(raw: unknown): CustomSignerConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const template = typeof obj.template === 'string' ? obj.template.trim() : '';
  if (!validateCustomSignerTemplate(template).valid) return null;
  const rawName = typeof obj.name === 'string' ? obj.name.trim().replace(/\s+/g, ' ').slice(0, 32) : '';
  return {
    name: rawName || '自定义',
    template
  };
}

/**
 * 仅收录已核验公开仓库源码/官方文档 URL Scheme 的 iOS 签名与安装工具。
 * - LCSign: loadcontroller://import?url=<encoded>&name=<encoded>
 * - Feather: feather://install/<raw https:// URL>（源码 URL+validateScheme.swift 校验明文 https://）
 * - SideStore: sidestore://install?url=<encoded>（SideStore URLHandler.swift）
 * - AltStore: altstore://install?url=<encoded>（AltStore AppDelegate.swift）
 * - TrollStore: apple-magnifier://install?url=<encoded>（TrollStore README）
 * - LiveContainer: livecontainer://install?url=<encoded>（LiveContainer URL Scheme）
 */
export const IOS_SIGNERS: readonly IosSignerDef[] = [
  {
    id: 'lcsign',
    name: 'LCSign',
    shortLabel: 'LCSign',
    scheme: 'loadcontroller://',
    note: '证书自签工具（默认推荐）'
  },
  {
    id: 'feather',
    name: 'Feather',
    shortLabel: 'Feather',
    scheme: 'feather://',
    note: '开源证书签名器'
  },
  {
    id: 'sidestore',
    name: 'SideStore',
    shortLabel: 'SideStore',
    scheme: 'sidestore://',
    note: '免费 Apple ID 无线自签'
  },
  {
    id: 'altstore',
    name: 'AltStore',
    shortLabel: 'AltStore',
    scheme: 'altstore://',
    note: '免费 Apple ID 经典自签'
  },
  {
    id: 'trollstore',
    name: 'TrollStore',
    shortLabel: '巨魔',
    scheme: 'apple-magnifier://',
    note: '巨魔永久安装（支持版本）'
  },
  {
    id: 'livecontainer',
    name: 'LiveContainer',
    shortLabel: 'LC容器',
    scheme: 'livecontainer://',
    note: '免安装容器运行（突破 3 应用限制）'
  }
] as const;

function localizeBuiltinSigner(signer: IosSignerDef, locale: ResolvedLocale): IosSignerDef {
  if (locale !== 'en') return signer;
  switch (signer.id) {
    case 'lcsign':
      return { ...signer, note: t('signer.note.lcsign', undefined, 'en') };
    case 'feather':
      return { ...signer, note: t('signer.note.feather', undefined, 'en') };
    case 'sidestore':
      return { ...signer, note: t('signer.note.sidestore', undefined, 'en') };
    case 'altstore':
      return { ...signer, note: t('signer.note.altstore', undefined, 'en') };
    case 'trollstore':
      return { ...signer, shortLabel: 'Troll', note: t('signer.note.trollstore', undefined, 'en') };
    case 'livecontainer':
      return { ...signer, shortLabel: 'LC', note: t('signer.note.livecontainer', undefined, 'en') };
    default:
      return signer;
  }
}

function buildCustomSignerDef(
  customSigner?: CustomSignerConfig | null,
  locale: ResolvedLocale = 'zh-CN'
): IosSignerDef | null {
  const clean = sanitizeCustomSigner(customSigner);
  if (!clean) return null;
  const check = validateCustomSignerTemplate(clean.template, locale);
  if (!check.valid || !check.scheme) return null;
  return {
    id: 'custom',
    name: clean.name,
    shortLabel: formatCustomSignerShortLabel(clean.name, locale),
    scheme: check.scheme,
    note: clean.template
  };
}

export function getAvailableSigners(
  customSigner?: CustomSignerConfig | null,
  locale: ResolvedLocale = 'zh-CN'
): IosSignerDef[] {
  const base = IOS_SIGNERS.map((s) => localizeBuiltinSigner(s, locale));
  const customDef = buildCustomSignerDef(customSigner, locale);
  return customDef ? [...base, customDef] : base;
}

export function getSignerById(
  id?: IosSignerId | string | null,
  customSigner?: CustomSignerConfig | null,
  locale: ResolvedLocale = 'zh-CN'
): IosSignerDef {
  if (id === 'custom') {
    const customDef = buildCustomSignerDef(customSigner, locale);
    if (customDef) return customDef;
  }
  const hit = IOS_SIGNERS.find((s) => s.id === id) || IOS_SIGNERS[0];
  return localizeBuiltinSigner(hit, locale);
}

/**
 * 巨魔专属条目（.tipa 或 AltSource 巨魔私有权限）主按钮自动路由至 TrollStore，
 * 避免按用户默认签名器（如 LCSign / SideStore）误投喂导致无法安装。
 */
export function resolvePrimarySignerId(
  preferredSignerId: IosSignerId,
  installHints?: readonly InstallHint[] | null
): IosSignerId {
  if (Array.isArray(installHints) && installHints.includes('trollstore')) {
    return 'trollstore';
  }
  return preferredSignerId;
}

export function buildSignerUrl(
  signerId: IosSignerId,
  ipaUrl: string,
  fileName: string,
  customSigner?: CustomSignerConfig | null
): string {
  switch (signerId) {
    case 'custom': {
      const clean = sanitizeCustomSigner(customSigner);
      if (clean) {
        return clean.template
          .replace(/\{url\}/g, () => encodeURIComponent(ipaUrl))
          .replace(/\{rawUrl\}/g, () => ipaUrl)
          .replace(/\{name\}/g, () => encodeURIComponent(fileName));
      }
      return `loadcontroller://import?url=${encodeURIComponent(ipaUrl)}&name=${encodeURIComponent(fileName)}`;
    }
    case 'feather':
      // Feather's URL+validateScheme.swift expects raw unencoded https:// right after "/install/"
      return `feather://install/${ipaUrl}`;
    case 'sidestore':
      return `sidestore://install?url=${encodeURIComponent(ipaUrl)}`;
    case 'altstore':
      return `altstore://install?url=${encodeURIComponent(ipaUrl)}`;
    case 'trollstore':
      return `apple-magnifier://install?url=${encodeURIComponent(ipaUrl)}`;
    case 'livecontainer':
      return `livecontainer://install?url=${encodeURIComponent(ipaUrl)}`;
    case 'lcsign':
    default:
      return `loadcontroller://import?url=${encodeURIComponent(ipaUrl)}&name=${encodeURIComponent(fileName)}`;
  }
}

export interface OpenSignerOptions {
  signerId: IosSignerId;
  ipaUrl: string;
  fileName: string;
  customSigner?: CustomSignerConfig | null;
  onOpened?: () => void;
  onFallbackCopy: (ipaUrl: string, message: string) => void;
  /** Called instead of launching when the device is offline. */
  onOffline?: (message: string) => void;
}

/**
 * 打开指定 iOS 签名/安装工具；未安装或无法拉起时自动复制 .ipa 直链回退。
 */
export async function openInSignerWithFallback({
  signerId,
  ipaUrl,
  fileName,
  customSigner,
  onOpened,
  onFallbackCopy,
  onOffline
}: OpenSignerOptions): Promise<void> {
  if (!ipaUrl) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    onOffline?.(t('card.signerOffline'));
    return;
  }
  const signer = getSignerById(signerId, customSigner);
  const targetUrl = buildSignerUrl(signer.id, ipaUrl, fileName, customSigner);
  const fallbackMsg = t('card.signerFallbackCopy', { name: signer.name });

  const caps = getNativeCapabilities();
  if (isNativeApp() && caps.appLauncher) {
    try {
      // 任意自定义 Scheme 无法预写入 Info.plist，直接尝试 openUrl，失败则回退复制 .ipa 直链
      if (signer.id !== 'custom') {
        const can = await AppLauncher.canOpenUrl({ url: signer.scheme });
        if (!can.value) {
          onFallbackCopy(ipaUrl, fallbackMsg);
          return;
        }
      }
      const opened = await AppLauncher.openUrl({ url: targetUrl });
      if (opened.completed) {
        onOpened?.();
        return;
      }
    } catch {
      // Fall through to copy fallback
    }
    onFallbackCopy(ipaUrl, fallbackMsg);
    return;
  }

  let leftPage = false;
  const markLeft = () => {
    leftPage = true;
    cleanup();
    onOpened?.();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') markLeft();
  };
  const cleanup = () => {
    window.removeEventListener('pagehide', markLeft);
    window.removeEventListener('blur', markLeft);
    document.removeEventListener('visibilitychange', onVisibility);
  };

  window.addEventListener('pagehide', markLeft, { once: true });
  window.addEventListener('blur', markLeft, { once: true });
  document.addEventListener('visibilitychange', onVisibility);

  try {
    window.location.href = targetUrl;
  } catch {
    cleanup();
    onFallbackCopy(ipaUrl, fallbackMsg);
    return;
  }

  window.setTimeout(() => {
    cleanup();
    if (!leftPage && document.visibilityState !== 'hidden') {
      onFallbackCopy(ipaUrl, fallbackMsg);
    }
  }, 1100);
}
