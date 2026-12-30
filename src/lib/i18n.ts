import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { AppCategory, LanguagePref, ResolvedLocale } from '@/types/contract';
import { en } from './locales/en';
import { zhCN, type MessageKey } from './locales/zh-CN';

export type { MessageKey };

export const LOCALE_CHANGE_EVENT = 'polaris:locale-change';
const PREFS_STORAGE_KEY = 'polaris:prefs:v3';
const STORAGE_EVENT_NAME = 'polaris:storage-change';

export const LOCALE_MESSAGES: Record<ResolvedLocale, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
  en
};

export function normalizeLanguagePref(raw: unknown): LanguagePref {
  if (raw === 'zh-CN' || raw === 'en' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

function pickPrimaryNavigatorLanguage(
  navigatorLang?: string | readonly string[] | null
): string {
  if (Array.isArray(navigatorLang)) {
    const first = navigatorLang.find((s) => typeof s === 'string' && s.trim().length > 0);
    return typeof first === 'string' ? first.trim() : '';
  }
  if (typeof navigatorLang === 'string') {
    return navigatorLang.trim();
  }
  return '';
}

/**
 * Resolve effective UI locale ('zh-CN' | 'en').
 * When pref is 'auto' (or omitted), returns 'zh-CN' if the system/browser language starts with 'zh'
 * (e.g. zh, zh-CN, zh-Hans, zh-TW, zh-HK), and falls back to 'en' for all other languages.
 */
export function resolveLocale(
  pref?: LanguagePref | string | null,
  navigatorLang?: string | readonly string[] | null
): ResolvedLocale {
  if (pref === 'zh-CN') return 'zh-CN';
  if (pref === 'en') return 'en';

  const rawLang =
    navigatorLang !== undefined
      ? pickPrimaryNavigatorLanguage(navigatorLang)
      : typeof navigator !== 'undefined'
        ? pickPrimaryNavigatorLanguage(
            Array.isArray(navigator.languages) && navigator.languages.length > 0
              ? navigator.languages
              : navigator.language
          )
        : '';

  if (/^zh(?:[-_]|$)/i.test(rawLang)) {
    return 'zh-CN';
  }
  return 'en';
}

/** Read persisted language preference directly from localStorage (SSR-safe). */
export function getStoredLanguagePref(): LanguagePref {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return 'auto';
  }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return 'auto';
    const parsed = JSON.parse(raw) as { language?: unknown } | null;
    return normalizeLanguagePref(parsed?.language);
  } catch {
    return 'auto';
  }
}

export function getCurrentLocale(): ResolvedLocale {
  return resolveLocale(getStoredLanguagePref());
}

/** Sync `<html lang="...">` to the resolved locale and return it. */
export function applyLocaleToDocument(pref?: LanguagePref): ResolvedLocale {
  const resolved = resolveLocale(pref ?? getStoredLanguagePref());
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = resolved;
  }
  return resolved;
}

/** Broadcast live locale change across React islands and Astro layout shell without full reload. */
export function broadcastLocaleChange(pref?: LanguagePref): ResolvedLocale {
  const resolved = applyLocaleToDocument(pref);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCALE_CHANGE_EVENT, { detail: { locale: resolved } }));
  }
  return resolved;
}

export type TranslationVars = Record<string, string | number | null | undefined>;

/**
 * Translate a flat message key with lightweight `{var}` interpolation.
 * Falls back to zh-CN dictionary if a key is ever missing.
 */
export function t(
  key: MessageKey,
  vars?: TranslationVars,
  locale?: ResolvedLocale
): string {
  const activeLocale = locale ?? getCurrentLocale();
  const dict = LOCALE_MESSAGES[activeLocale] || zhCN;
  const template = dict[key] ?? zhCN[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) return match;
    const val = vars[name];
    return val === null || val === undefined ? '' : String(val);
  });
}

export function getCategoryLabel(
  category: 'all' | AppCategory,
  locale: ResolvedLocale
): string {
  switch (category) {
    case 'all':
      return t('category.all', undefined, locale);
    case 'media':
      return t('category.media', undefined, locale);
    case 'tool':
      return t('category.tool', undefined, locale);
    case 'proxy':
      return t('category.proxy', undefined, locale);
    case 'game':
      return t('category.game', undefined, locale);
    case 'other':
    default:
      return t('category.other', undefined, locale);
  }
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * React hook for live, zero-reload locale switching.
 * Initializes with SSR-consistent 'zh-CN' and syncs before first paint on the client
 * via layout effect to prevent both hydration warnings and wrong-language flashes.
 */
export function useLocale(): {
  locale: ResolvedLocale;
  languagePref: LanguagePref;
  t: (key: MessageKey, vars?: TranslationVars) => string;
} {
  const [languagePref, setLanguagePref] = useState<LanguagePref>('auto');
  const [locale, setLocale] = useState<ResolvedLocale>('zh-CN');

  useIsomorphicLayoutEffect(() => {
    const sync = () => {
      const nextPref = getStoredLanguagePref();
      const nextLocale = applyLocaleToDocument(nextPref);
      setLanguagePref(nextPref);
      setLocale(nextLocale);
    };
    sync();
    window.addEventListener(LOCALE_CHANGE_EVENT, sync);
    window.addEventListener(STORAGE_EVENT_NAME, sync);
    window.addEventListener('storage', sync);
    window.addEventListener('languagechange', sync);
    return () => {
      window.removeEventListener(LOCALE_CHANGE_EVENT, sync);
      window.removeEventListener(STORAGE_EVENT_NAME, sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('languagechange', sync);
    };
  }, []);

  const translate = useCallback(
    (key: MessageKey, vars?: TranslationVars) => t(key, vars, locale),
    [locale]
  );

  return { locale, languagePref, t: translate };
}
