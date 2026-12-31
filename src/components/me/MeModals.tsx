import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MessageSquare,
  Send,
  Share,
  Shield,
  X
} from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { useLocale } from '@/lib/i18n';
import { isNativeIos } from '@/lib/native';
import { sanitizeHttpsUrl } from '@/lib/url';
import type { FavoriteRecord, FavoriteType, SiteConfig } from '@/types/contract';

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

interface ReviewModalProps {
  fav: FavoriteRecord;
  latestHref?: string;
  onClose: () => void;
}

export function ReviewFavoriteModal({ fav, latestHref, onClose }: ReviewModalProps) {
  const { t } = useLocale();
  const safeExternalUrl = sanitizeHttpsUrl(fav.snapshot.url);
  const resolvedKeyPoints = fav.snapshot.keyPoints || [];
  const resolvedBackground = fav.snapshot.background;
  const typeLabelMap: Record<'all' | FavoriteType, string> = {
    all: t('favorites.typeAll'),
    feed: t('favorites.typeFeed'),
    app: t('favorites.typeApp'),
    docker: t('favorites.typeDocker'),
    guide: t('favorites.typeGuide'),
    enhancement: t('favorites.typeEnhancement')
  };

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={fav.snapshot.title}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[82dvh] polaris-sheet border-t p-4 pt-3 overflow-y-auto space-y-3"
        style={{
          color: 'var(--polaris-text)',
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
        }}
      >
        <div className="polaris-sheet-handle" />
        <div
          className="flex items-start justify-between gap-2 pb-2 border-b"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <h3 className="text-sm font-semibold leading-snug">{fav.snapshot.title}</h3>
          <button
            type="button"
            aria-label={t('favorites.reviewCloseAria')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="shrink-0 p-1 rounded-lg border"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--polaris-muted)' }}>
          <span>{typeLabelMap[fav.type] || t('favorites.typeSaved')}</span>
          {(fav.snapshot.sourceName) && (
            <span>{t('favorites.reviewSource', { name: fav.snapshot.sourceName })}</span>
          )}
          {(fav.snapshot.publishedAt) && (
            <span>· {formatShortDate(fav.snapshot.publishedAt)}</span>
          )}
        </div>

        {(fav.snapshot.summary) && (
          <p className="text-xs leading-relaxed">
            {fav.snapshot.summary}
          </p>
        )}

        {resolvedKeyPoints.length > 0 && (
          <div
            className="p-3 rounded-xl border space-y-1.5 text-xs"
            style={{
              backgroundColor: 'var(--polaris-surface)',
              borderColor: 'var(--polaris-border)'
            }}
          >
            <div className="font-semibold">{t('favorites.reviewKeyPoints')}</div>
            <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--polaris-muted)' }}>
              {resolvedKeyPoints.map((pt, i) => (
                <li key={i} className="leading-relaxed">
                  {pt}
                </li>
              ))}
            </ul>
          </div>
        )}

        {resolvedBackground && (
          <div
            className="p-3 rounded-xl border space-y-1 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--polaris-bg)',
              borderColor: 'var(--polaris-border)'
            }}
          >
            <div className="font-semibold">{t('favorites.reviewBackground')}</div>
            <p style={{ color: 'var(--polaris-muted)' }}>{resolvedBackground}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          {latestHref && (
            <a
              href={latestHref}
              className="flex-1 py-2.5 rounded-xl text-center font-semibold"
              style={{
                backgroundColor: 'var(--polaris-primary-bg)',
                color: 'var(--polaris-primary-fg)'
              }}
            >
              {t('favorites.reviewOpenPage')}
            </a>
          )}
          {safeExternalUrl && (
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-1 py-2.5 rounded-xl border font-medium"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)',
                color: 'var(--polaris-text)'
              }}
            >
              <span>{t('favorites.reviewOpenOriginal')}</span>
              <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

interface ExportModalProps {
  exportJson: string;
  onClose: () => void;
  onCopy: (text: string, msg: string) => void;
  onDownload: () => void;
}

export function ExportBackupModal({ exportJson, onClose, onCopy, onDownload }: ExportModalProps) {
  const { t } = useLocale();
  const nativeIos = isNativeIos();
  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.exportBtn')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[82dvh] polaris-sheet border-t p-4 pt-3 overflow-y-auto space-y-3"
        style={{
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
        }}
      >
        <div className="polaris-sheet-handle" />
        <div
          className="flex items-center justify-between pb-2 border-b"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <h3 className="text-sm font-semibold">{t('settings.exportModalTitle')}</h3>
          <button
            type="button"
            aria-label={t('common.close')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1 rounded-lg border"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
          >
            <X size={15} />
          </button>
        </div>
        <pre
          className="p-3 rounded-xl border font-mono text-xs overflow-x-auto max-h-60"
          style={{
            backgroundColor: 'var(--polaris-bg)',
            borderColor: 'var(--polaris-border)',
            color: 'var(--polaris-muted)'
          }}
        >
          {exportJson}
        </pre>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onCopy(exportJson, t('settings.exportCopiedToast'))}
            className="py-2 rounded-xl border text-xs font-medium"
            style={{
              backgroundColor: 'var(--polaris-surface)',
              borderColor: 'var(--polaris-border)',
              color: 'var(--polaris-text)'
            }}
          >
            {t('settings.exportCopyAll')}
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--polaris-primary-bg)', color: 'var(--polaris-primary-fg)' }}
          >
            {nativeIos && <Share size={13} />}
            <span>{nativeIos ? t('settings.exportShareFile') : t('settings.exportDownload')}</span>
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

interface ImportModalProps {
  importText: string;
  importFeedback: { ok: boolean; message: string; warnings: string[] } | null;
  onChangeText: (text: string) => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export function ImportBackupModal({
  importText,
  importFeedback,
  onChangeText,
  onFileChange,
  onConfirm,
  onClose
}: ImportModalProps) {
  const { t } = useLocale();
  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.importBtn')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[82dvh] polaris-sheet border-t p-4 pt-3 overflow-y-auto space-y-3"
        style={{
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
        }}
      >
        <div className="polaris-sheet-handle" />
        <div
          className="flex items-center justify-between pb-2 border-b"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <h3 className="text-sm font-semibold">{t('settings.importModalTitle')}</h3>
          <button
            type="button"
            aria-label={t('common.close')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1 rounded-lg border"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
          >
            <X size={15} />
          </button>
        </div>
        <p className="text-xs" style={{ color: 'var(--polaris-muted)' }}>
          {t('settings.importModalHint')}
        </p>
        <label
          className="block w-full py-2 px-3 rounded-xl border text-xs text-center cursor-pointer"
          style={{
            backgroundColor: 'var(--polaris-surface)',
            borderColor: 'var(--polaris-border)',
            color: 'var(--polaris-text)'
          }}
        >
          {t('settings.importSelectFile')}
          <input
            type="file"
            accept="application/json,.json"
            onChange={onFileChange}
            className="hidden"
          />
        </label>
        <textarea
          rows={5}
          value={importText}
          onChange={(e) => onChangeText(e.target.value)}
          placeholder={t('settings.importPlaceholder')}
          className="w-full p-2.5 rounded-xl border font-mono text-[16px] lg:text-xs outline-none"
          style={{
            backgroundColor: 'var(--polaris-bg)',
            borderColor: 'var(--polaris-border)',
            color: 'var(--polaris-text)'
          }}
        />
        {importFeedback && (
          <div
            className="p-2.5 rounded-xl border text-xs space-y-1"
            style={{
              backgroundColor: 'var(--polaris-surface)',
              borderColor: 'var(--polaris-border)'
            }}
          >
            <div
              style={{
                color: importFeedback.ok
                  ? 'var(--polaris-health-ok)'
                  : 'var(--polaris-health-err)'
              }}
            >
              {importFeedback.message}
            </div>
            {importFeedback.warnings.map((w, i) => (
              <div key={i} style={{ color: 'var(--polaris-muted)' }}>
                {w}
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={onConfirm}
          className="w-full py-2.5 rounded-xl text-xs font-semibold"
          style={{ backgroundColor: 'var(--polaris-primary-bg)', color: 'var(--polaris-primary-fg)' }}
        >
          {t('settings.importConfirm')}
        </button>
      </div>
    </div>
    </ModalPortal>
  );
}

interface InfoModalProps {
  mode?: 'about' | 'legal';
  appVersion: string;
  siteConfig: SiteConfig | null;
  onClose: () => void;
}

export function InfoLegalModal({ mode = 'about', appVersion, siteConfig, onClose }: InfoModalProps) {
  const { locale, t } = useLocale();
  const [legalOpen, setLegalOpen] = useState(mode === 'legal');
  const safeRepoUrl =
    sanitizeHttpsUrl(siteConfig?.repoUrl) || 'https://github.com/capbeard/polaris';
  const safeTelegramChannelUrl =
    sanitizeHttpsUrl(siteConfig?.telegramChannelUrl) || 'https://t.me/polaris_ipa';
  const safeIssuesUrl = `${safeRepoUrl.replace(/\/+$/, '')}/issues`;
  const isEn = locale === 'en';

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center lg:items-center"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.aboutTitle')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[82dvh] polaris-sheet lg:rounded-3xl border-t lg:border p-4 pt-3 overflow-y-auto space-y-3.5"
        style={{
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
        }}
      >
        <div className="polaris-sheet-handle lg:hidden" />
        <div
          className="flex items-center justify-between pb-2 border-b"
          style={{ borderColor: 'var(--polaris-border)' }}
        >
          <h3 className="text-sm font-semibold" style={{ color: 'var(--polaris-text)' }}>
            {t('settings.aboutTitle')}
          </h3>
          <button
            type="button"
            aria-label={t('settings.aboutCloseAria')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1 rounded-lg border"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-muted)' }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="space-y-1.5 text-xs leading-relaxed" style={{ color: 'var(--polaris-muted)' }}>
          <div>
            <p style={{ color: 'var(--polaris-text)' }} className="font-semibold text-sm">
              Polaris v{appVersion} — {isEn ? t('settings.aboutSlogan') : (siteConfig?.slogan || t('settings.aboutSlogan'))}
            </p>
            {!isEn && (
              <p className="text-[11px] mt-0.5 opacity-80">
                Open-source app &amp; sideload radar.
              </p>
            )}
          </div>
          <p>{isEn ? t('settings.aboutText') : (siteConfig?.aboutText || t('settings.aboutText'))}</p>
          <p
            className="text-[11px] font-medium pt-0.5"
            style={{ color: 'var(--polaris-text)' }}
          >
            {t('settings.aboutBadges')}
          </p>
        </div>

        <div
          className="rounded-2xl border divide-y text-xs overflow-hidden"
          style={{
            backgroundColor: 'var(--polaris-surface)',
            borderColor: 'var(--polaris-border)'
          }}
        >
          <a
            href={safeRepoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full px-3.5 py-3 flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-text)' }}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="currentColor"
                style={{ color: 'var(--polaris-muted)' }}
                className="shrink-0"
                aria-hidden="true"
              >
                <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.91c.58.11.79-.25.79-.55v-2.14c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.74.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.42.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.55A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              <span>{t('settings.aboutRepo')}</span>
            </span>
            <span
              className="inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <span>github.com/capbeard/polaris</span>
              <ExternalLink size={12} />
            </span>
          </a>

          <a
            href={safeTelegramChannelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full px-3.5 py-3 flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-text)' }}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <Send size={14} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
              <span>{t('settings.aboutChannel')}</span>
            </span>
            <span
              className="inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <span>@polaris_ipa</span>
              <ExternalLink size={12} />
            </span>
          </a>

          <a
            href={safeIssuesUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full px-3.5 py-3 flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--polaris-border)', color: 'var(--polaris-text)' }}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <MessageSquare
                size={14}
                style={{ color: 'var(--polaris-muted)' }}
                className="shrink-0"
              />
              <span>{t('settings.aboutFeedback')}</span>
            </span>
            <span
              className="inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--polaris-muted)' }}
            >
              <span>GitHub Issues</span>
              <ExternalLink size={12} />
            </span>
          </a>

          <div style={{ borderColor: 'var(--polaris-border)' }}>
            <button
              type="button"
              aria-expanded={legalOpen}
              onClick={() => setLegalOpen((prev) => !prev)}
              className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left"
              style={{ color: 'var(--polaris-text)' }}
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <Shield size={14} style={{ color: 'var(--polaris-muted)' }} className="shrink-0" />
                <span>{t('settings.aboutLegal')}</span>
              </span>
              {legalOpen ? (
                <ChevronUp size={13} style={{ color: 'var(--polaris-muted)' }} />
              ) : (
                <ChevronDown size={13} style={{ color: 'var(--polaris-muted)' }} />
              )}
            </button>
            {legalOpen && (
              <div
                className="px-3.5 pb-3 pt-2 border-t space-y-2.5 leading-relaxed"
                style={{
                  borderColor: 'var(--polaris-border)',
                  color: 'var(--polaris-muted)'
                }}
              >
                <div>
                  <div className="font-semibold mb-0.5" style={{ color: 'var(--polaris-text)' }}>
                    {t('settings.aboutTerms')}
                  </div>
                  <p>{isEn ? t('settings.aboutTermsText') : (siteConfig?.termsSummary || t('settings.aboutTermsText'))}</p>
                </div>
                <div>
                  <div className="font-semibold mb-0.5" style={{ color: 'var(--polaris-text)' }}>
                    {t('settings.aboutPrivacy')}
                  </div>
                  <p>{isEn ? t('settings.aboutPrivacyText') : (siteConfig?.privacySummary || t('settings.aboutPrivacyText'))}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
