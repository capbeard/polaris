function parseUrlWithProtocols(raw: string, allowedProtocols: ReadonlySet<string>): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const protoMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (!protoMatch) return undefined;
  const proto = `${protoMatch[1].toLowerCase()}:`;
  if (!allowedProtocols.has(proto)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (!allowedProtocols.has(parsed.protocol)) return undefined;
    return /[\s\u0080-\uffff]/.test(trimmed) ? parsed.toString() : trimmed;
  } catch {
    try {
      const encoded = encodeURI(trimmed);
      const parsed = new URL(encoded);
      return allowedProtocols.has(parsed.protocol) ? parsed.toString() : undefined;
    } catch {
      return undefined;
    }
  }
}

const HTTPS_ONLY = new Set(['https:']);
const HTTP_OR_HTTPS = new Set(['https:', 'http:']);

/** Strict https:-only URL validation for public external links. */
export function isSafeHttpsUrl(raw: string): boolean {
  return Boolean(parseUrlWithProtocols(raw, HTTPS_ONLY));
}

/** Return trimmed (or safely percent-encoded) https URL or undefined when unsafe/invalid. */
export function sanitizeHttpsUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  return parseUrlWithProtocols(raw, HTTPS_ONLY);
}

/** Allow https: and http: (e.g. Tailscale 100.x / LAN / localhost / *.local) for custom sources. */
export function isSafeSourceUrl(raw: string): boolean {
  return Boolean(parseUrlWithProtocols(raw, HTTP_OR_HTTPS));
}

/** Return trimmed (or safely percent-encoded) http/https URL for custom sources & their assets. */
export function sanitizeSourceUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  return parseUrlWithProtocols(raw, HTTP_OR_HTTPS);
}

/**
 * Strict whitelist validation for Telegram links:
 * Allows only `https://t.me/<path>`, `https://telegram.me/<path>`, and `tg://<path>`.
 */
export function sanitizeTelegramUrl(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;

  if (/^tg:\/\//i.test(trimmed)) {
    const rest = trimmed.slice(5);
    if (!rest || /\s/.test(rest)) return undefined;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'tg:') return undefined;
      if (!parsed.hostname && !parsed.pathname.replace(/^\/+/, '')) return undefined;
      return trimmed;
    } catch {
      return undefined;
    }
  }

  const safeHttps = parseUrlWithProtocols(trimmed, HTTPS_ONLY);
  if (!safeHttps) return undefined;
  try {
    const parsed = new URL(safeHttps);
    const host = parsed.hostname.toLowerCase();
    if (host !== 't.me' && host !== 'telegram.me') return undefined;
    const cleanPath = parsed.pathname.replace(/^\/+/, '');
    if (!cleanPath) return undefined;
    return safeHttps;
  } catch {
    return undefined;
  }
}

/** Match Polaris itself across new and legacy bundle IDs / author metadata. */
export function isPolarisSelfApp(app: {
  bundleId?: string;
  canonicalId?: string;
  name?: string;
  author?: string;
}): boolean {
  const bid = String(app.bundleId || '').trim().toLowerCase();
  const cid = String(app.canonicalId || '').trim().toLowerCase();
  if (
    bid === 'app.polaris.ios' ||
    bid === 'app.newworld.ios' ||
    cid === 'ios:app.polaris.ios' ||
    cid === 'ios:app.newworld.ios'
  ) {
    return true;
  }
  return (
    String(app.name || '').trim().toLowerCase() === 'polaris' &&
    String(app.author || '').trim().toLowerCase() === 'capbeard'
  );
}

/** Detect default GitHub author avatar URLs (or missing URL) that should fall back to Polaris icon. */
export function isGitHubAvatarUrl(rawUrl?: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  return /^https?:\/\/(?:avatars\.githubusercontent\.com\/|github\.com\/capbeard\.png)/i.test(
    rawUrl.trim()
  );
}

/** Allow local static source icon paths under /icons/ or strict https: external URLs. */
export function sanitizeAvatarSrc(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('/icons/') &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('..') &&
    !/\s/.test(trimmed)
  ) {
    return trimmed;
  }
  return isSafeSourceUrl(trimmed) ? trimmed : undefined;
}

export const PRIMARY_WEB_ORIGIN = 'https://polarishub.app';
export const LEGACY_WEB_HOST = 'polaris.finn199502.workers.dev';

/** Show the legacy-domain migration banner only on the old workers.dev web host outside the native shell. */
export function shouldShowLegacyDomainBanner(hostname: string, isNative: boolean): boolean {
  if (isNative) return false;
  return String(hostname || '').trim().toLowerCase() === LEGACY_WEB_HOST;
}
