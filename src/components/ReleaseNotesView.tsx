import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Languages } from 'lucide-react';
import {
  parseGitHubAlertMarker,
  pickPreferredReleaseNotes,
  tokenizeInlineMarkdown,
  type GitHubAlertKind,
  type InlineMarkdownToken
} from '@/lib/githubReleases';
import { useLocale } from '@/lib/i18n';
import {
  detectReleaseNotesTranslationTarget,
  translateReleaseNotes,
  triggerHaptic
} from '@/lib/native';

export { parseGitHubAlertMarker, pickPreferredReleaseNotes };

const ALERT_ACCENT_COLORS: Record<GitHubAlertKind, { border: string; badgeBg: string; badgeFg: string }> = {
  note: {
    border: 'var(--polaris-border)',
    badgeBg: 'var(--polaris-action-bg)',
    badgeFg: 'var(--polaris-text)'
  },
  tip: {
    border: 'var(--polaris-gold-border)',
    badgeBg: 'var(--polaris-gold-soft)',
    badgeFg: 'var(--polaris-gold)'
  },
  important: {
    border: 'var(--polaris-gold-border)',
    badgeBg: 'var(--polaris-gold-soft)',
    badgeFg: 'var(--polaris-gold)'
  },
  warning: {
    border: 'var(--polaris-gold-border)',
    badgeBg: 'var(--polaris-gold-soft)',
    badgeFg: 'var(--polaris-amber)'
  },
  caution: {
    border: 'var(--polaris-gold-border)',
    badgeBg: 'var(--polaris-gold-soft)',
    badgeFg: 'var(--polaris-amber)'
  }
};

function renderTokens(tokens: InlineMarkdownToken[], keyPrefix: string): ReactNode[] {
  return tokens.map((token, idx) => {
    if (token.type === 'text') return token.text;
    if (token.type === 'code') {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="px-1 py-0.5 rounded font-mono text-[11px]"
          style={{
            backgroundColor: 'var(--polaris-bg)',
            color: 'var(--polaris-text)'
          }}
        >
          {token.text}
        </code>
      );
    }
    if (token.type === 'bold') {
      return (
        <strong
          key={`${keyPrefix}-b-${idx}`}
          className="font-semibold"
          style={{ color: 'var(--polaris-text)' }}
        >
          {renderTokens(token.children, `${keyPrefix}-b-${idx}`)}
        </strong>
      );
    }
    return (
      <a
        key={`${keyPrefix}-a-${idx}`}
        href={token.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="underline underline-offset-2"
        style={{ color: 'var(--polaris-text)' }}
      >
        {renderTokens(token.children, `${keyPrefix}-a-${idx}`)}
      </a>
    );
  });
}

/**
 * Render safe inline markdown tokens (**bold**, `code`, [label](https://...))
 * with controlled recursion (depth < 2) and without dangerouslySetInnerHTML.
 */
function renderInline(line: string, keyPrefix: string, depth = 0): ReactNode[] {
  return renderTokens(tokenizeInlineMarkdown(line, depth), keyPrefix);
}

interface Props {
  text?: string;
  headerTitle?: string;
}

/**
 * Pure React Markdown renderer for GitHub / AltSource release notes.
 * Never exposes raw `##`, `###`, `**`, or backtick markers.
 */
export default function ReleaseNotesView({ text, headerTitle }: Props) {
  const { locale, t } = useLocale();
  const preferred = pickPreferredReleaseNotes(text, locale);
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [translating, setTranslating] = useState(false);
  const translateSeqRef = useRef(0);

  useEffect(() => {
    translateSeqRef.current += 1;
    setTranslatedText(null);
    setShowingOriginal(false);
    setTranslating(false);
    return () => {
      translateSeqRef.current += 1;
    };
  }, [preferred, locale]);

  const activeBody = translatedText && !showingOriginal ? translatedText : preferred || '';

  const blocks = useMemo(() => {
    if (!activeBody) return [];
    const lines = activeBody.split('\n');
    const blocks: ReactNode[] = [];
    let listItems: ReactNode[] = [];
    let listKind: 'ul' | 'ol' | null = null;
    let blockKey = 0;

  const flushList = () => {
    if (!listKind || listItems.length === 0) return;
    if (listKind === 'ol') {
      blocks.push(
        <ol
          key={`ol-${blockKey++}`}
          className="list-decimal pl-4 space-y-1 leading-relaxed break-words"
          style={{ color: 'var(--polaris-muted)' }}
        >
          {listItems}
        </ol>
      );
    } else {
      blocks.push(
        <ul
          key={`ul-${blockKey++}`}
          className="list-disc pl-4 space-y-1 leading-relaxed break-words"
          style={{ color: 'var(--polaris-muted)' }}
        >
          {listItems}
        </ul>
      );
    }
    listItems = [];
    listKind = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      blocks.push(
        <hr
          key={`hr-${blockKey++}`}
          className="border-t my-1.5"
          style={{ borderColor: 'var(--polaris-border)' }}
        />
      );
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      blocks.push(
        <div
          key={`h-${blockKey++}`}
          className="font-semibold pt-1 leading-snug"
          style={{ color: 'var(--polaris-text)' }}
        >
          {renderInline(headingMatch[1].trim(), `h-${i}`)}
        </div>
      );
      continue;
    }

    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushList();
      const quoteLines: string[] = [quoteMatch[1]];
      let j = i + 1;
      while (j < lines.length) {
        const nextMatch = lines[j].trim().match(/^>\s?(.*)$/);
        if (!nextMatch) break;
        quoteLines.push(nextMatch[1]);
        j += 1;
      }
      i = j - 1;

      const firstNonEmptyIdx = quoteLines.findIndex((l) => l.trim().length > 0);
      const alertInfo =
        firstNonEmptyIdx !== -1 ? parseGitHubAlertMarker(quoteLines[firstNonEmptyIdx], locale) : null;

      if (alertInfo) {
        const accent = ALERT_ACCENT_COLORS[alertInfo.kind];
        const bodyLines: string[] = [];
        if (alertInfo.rest) bodyLines.push(alertInfo.rest);
        for (let k = firstNonEmptyIdx + 1; k < quoteLines.length; k++) {
          const content = quoteLines[k].trim();
          if (content) bodyLines.push(content);
        }
        blocks.push(
          <blockquote
            key={`alert-${blockKey++}`}
            className="pl-2.5 py-1 border-l-2 space-y-1 leading-relaxed break-words"
            style={{ borderColor: accent.border, color: 'var(--polaris-muted)' }}
          >
            <div>
              <span
                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none"
                style={{ backgroundColor: accent.badgeBg, color: accent.badgeFg }}
              >
                {alertInfo.label}
              </span>
            </div>
            {bodyLines.map((bLine, bIdx) => (
              <p key={`ab-${i}-${bIdx}`} className="leading-relaxed break-words">
                {renderInline(bLine, `ab-${i}-${bIdx}`)}
              </p>
            ))}
          </blockquote>
        );
      } else {
        const nonEmptyQuoteLines = quoteLines.map((l) => l.trim()).filter(Boolean);
        blocks.push(
          <blockquote
            key={`q-${blockKey++}`}
            className="pl-2.5 border-l-2 space-y-1 leading-relaxed break-words"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
          >
            {nonEmptyQuoteLines.map((qLine, qIdx) => (
              <p key={`ql-${i}-${qIdx}`} className="leading-relaxed break-words">
                {renderInline(qLine, `q-${i}-${qIdx}`)}
              </p>
            ))}
          </blockquote>
        );
      }
      continue;
    }

    const ulMatch = trimmed.match(/^(?:[-*+•]|·)\s+(.+)$/);
    if (ulMatch) {
      if (listKind !== 'ul') {
        flushList();
        listKind = 'ul';
      }
      listItems.push(
        <li key={`li-${i}`}>{renderInline(ulMatch[1], `ul-${i}`)}</li>
      );
      continue;
    }

    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (listKind !== 'ol') {
        flushList();
        listKind = 'ol';
      }
      listItems.push(
        <li key={`li-${i}`}>{renderInline(olMatch[1], `ol-${i}`)}</li>
      );
      continue;
    }

    flushList();
    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className="leading-relaxed break-words"
        style={{ color: 'var(--polaris-muted)' }}
      >
        {renderInline(trimmed, `p-${i}`)}
      </p>
    );
  }

    flushList();
    return blocks;
  }, [activeBody, locale]);

  if (!preferred) {
    return <p style={{ color: 'var(--polaris-muted)' }}>{t('card.noReleaseNotesShort')}</p>;
  }

  const targetLang = detectReleaseNotesTranslationTarget(preferred, locale);

  const handleTranslateClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!targetLang || translating) return;
    const reqId = ++translateSeqRef.current;
    triggerHaptic('selection');
    setTranslating(true);
    try {
      const res = await translateReleaseNotes(preferred, targetLang);
      if (reqId !== translateSeqRef.current) return;
      if (res.outcome === 'translated') {
        setTranslatedText(res.text);
        setShowingOriginal(false);
        triggerHaptic('success');
      }
    } finally {
      if (reqId === translateSeqRef.current) {
        setTranslating(false);
      }
    }
  };

  const showControls = Boolean(translatedText || targetLang);
  const showHeaderRow = Boolean(headerTitle || showControls);

  return (
    <div className="space-y-1.5 text-xs">
      {showHeaderRow && (
        <div className="flex items-center justify-between gap-2 pb-0.5 min-h-[22px]">
          <div className="flex items-center gap-1.5 min-w-0">
            {headerTitle && (
              <span className="font-semibold shrink-0" style={{ color: 'var(--polaris-text)' }}>
                {headerTitle}
              </span>
            )}
            {translatedText && !showingOriginal && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium leading-none shrink-0"
                style={{
                  backgroundColor: 'var(--polaris-gold-soft)',
                  color: 'var(--polaris-gold)'
                }}
              >
                <Languages size={10} />
                <span>{t('notes.translatedBadge')}</span>
              </span>
            )}
          </div>

          {showControls &&
            (translatedText ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerHaptic('selection');
                  setShowingOriginal((prev) => !prev);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium shrink-0 whitespace-nowrap transition-opacity hover:opacity-85 polaris-btn-press"
                style={{
                  backgroundColor: 'var(--polaris-card)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-gold)'
                }}
              >
                {showingOriginal && <Languages size={10} />}
                <span>{showingOriginal ? t('notes.viewTranslated') : t('notes.viewOriginal')}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={translating}
                onClick={(e) => void handleTranslateClick(e)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium shrink-0 whitespace-nowrap transition-opacity hover:opacity-85 disabled:opacity-60 polaris-btn-press"
                style={{
                  backgroundColor: 'var(--polaris-card)',
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-muted)'
                }}
              >
                <Languages size={10} />
                <span>{translating ? t('notes.translating') : t('notes.translate')}</span>
              </button>
            ))}
        </div>
      )}
      {blocks}
    </div>
  );
}
