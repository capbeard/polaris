import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Wrench, X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { useLocale } from '@/lib/i18n';
import {
  CUSTOM_SIGNER_PRESETS,
  detectInstalledSigners,
  formatCustomSignerShortLabel,
  getAvailableSigners,
  validateCustomSignerTemplate
} from '@/lib/native';
import type { CustomSignerConfig, IosSignerId } from '@/types/contract';

interface Props {
  activeSignerId: IosSignerId;
  customSigner?: CustomSignerConfig | null;
  appName?: string;
  mode?: 'launch' | 'settings';
  onSelect: (signerId: IosSignerId) => void;
  onSetDefault?: (signerId: IosSignerId) => void;
  onSaveCustomSigner?: (config: CustomSignerConfig | null) => void;
  onClose: () => void;
}

export default function SignerPickerModal({
  activeSignerId,
  customSigner,
  appName,
  mode = 'launch',
  onSelect,
  onSetDefault,
  onSaveCustomSigner,
  onClose
}: Props) {
  const { locale, t } = useLocale();
  const [customOpen, setCustomOpen] = useState(false);
  const [customNameInput, setCustomNameInput] = useState(() => customSigner?.name || '');
  const [customTemplateInput, setCustomTemplateInput] = useState(
    () => customSigner?.template || ''
  );
  const [installedSigners, setInstalledSigners] = useState<Partial<Record<IosSignerId, boolean>>>(
    {}
  );

  useEffect(() => {
    let active = true;
    const loadInstalled = (force = false) => {
      void detectInstalledSigners(force).then((map) => {
        if (active) setInstalledSigners(map);
      });
    };
    loadInstalled(false);
    const onVis = () => {
      if (document.visibilityState === 'visible') loadInstalled(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    setCustomNameInput(customSigner?.name || '');
    setCustomTemplateInput(customSigner?.template || '');
  }, [customSigner?.name, customSigner?.template]);

  useEffect(() => {
    const onEsc = () => onClose();
    window.addEventListener('polaris:escape', onEsc);
    return () => window.removeEventListener('polaris:escape', onEsc);
  }, [onClose]);

  const signers = getAvailableSigners(customSigner, locale);
  const trimmedTemplate = customTemplateInput.trim();
  const validation = trimmedTemplate ? validateCustomSignerTemplate(trimmedTemplate, locale) : null;
  const previewShortLabel = formatCustomSignerShortLabel(customNameInput, locale);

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
          aria-label={t('signer.dialogAria')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[480px] max-h-[82dvh] polaris-sheet lg:rounded-3xl border-t lg:border p-4 pt-3 overflow-y-auto space-y-3"
          style={{
            color: 'var(--polaris-text)',
            paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
          }}
        >
          <div className="polaris-sheet-handle lg:hidden" />
          <div
            className="flex items-start justify-between gap-2 pb-2 border-b"
            style={{ borderColor: 'var(--polaris-border)' }}
          >
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">
                {mode === 'settings' ? t('signer.titleSettings') : t('signer.titleLaunch')}
              </h3>
              <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--polaris-muted)' }}>
                {mode === 'settings'
                  ? t('signer.subtitleSettings')
                  : t('signer.subtitleLaunch', { name: appName || 'IPA' })}
              </p>
            </div>
            <button
              type="button"
              aria-label={t('signer.closeAria')}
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

          <div className="space-y-2">
            {signers.map((signer) => {
              const active = signer.id === activeSignerId;
              return (
                <div
                  key={signer.id}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--polaris-gold-soft)' : 'var(--polaris-surface)',
                    borderColor: active ? 'var(--polaris-gold-border)' : 'var(--polaris-border)'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(signer.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-sm font-semibold truncate"
                        style={{ color: active ? 'var(--polaris-gold)' : 'var(--polaris-text)' }}
                      >
                        {signer.name}
                      </span>
                      {installedSigners[signer.id] && (
                        <span
                          className="shrink-0 px-1.5 py-0.5 rounded-full border text-[9.5px] font-medium leading-none"
                          style={{
                            backgroundColor: 'var(--polaris-gold-soft)',
                            borderColor: 'var(--polaris-gold-border)',
                            color: 'var(--polaris-gold)'
                          }}
                        >
                          {t('signer.badgeInstalled')}
                        </span>
                      )}
                      <span
                        className="text-[10px] font-mono shrink-0"
                        style={{ color: 'var(--polaris-muted)' }}
                      >
                        {signer.scheme}
                      </span>
                    </div>
                    <div
                      className="text-[11px] mt-0.5 truncate"
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      {signer.note}
                    </div>
                  </button>
                  {active ? (
                    <span
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)'
                      }}
                    >
                      <Check size={11} />
                      <span>{t('signer.badgeDefault')}</span>
                    </span>
                  ) : (
                    onSetDefault &&
                    mode === 'launch' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetDefault(signer.id);
                        }}
                        className="shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--polaris-card)',
                          borderColor: 'var(--polaris-border)',
                          color: 'var(--polaris-muted)'
                        }}
                      >
                        {t('signer.setDefault')}
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>

          {mode === 'settings' && onSaveCustomSigner && (
            <div
              className="rounded-2xl border overflow-hidden text-xs"
              style={{
                backgroundColor: 'var(--polaris-surface)',
                borderColor: 'var(--polaris-border)'
              }}
            >
              <button
                type="button"
                aria-expanded={customOpen}
                onClick={() => setCustomOpen((prev) => !prev)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Wrench
                    size={13}
                    className="shrink-0"
                    style={{ color: customSigner ? 'var(--polaris-gold)' : 'var(--polaris-muted)' }}
                  />
                  <span className="font-medium truncate">{t('signer.customTitle')}</span>
                </span>
                <span
                  className="inline-flex items-center gap-1 shrink-0 text-[11px]"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  <span>{customSigner ? t('signer.configured') : t('signer.notConfigured')}</span>
                  {customOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </span>
              </button>

              {customOpen && (
                <div
                  className="px-3.5 pb-3.5 pt-2.5 border-t space-y-2.5"
                  style={{ borderColor: 'var(--polaris-border)' }}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="text-[10.5px] shrink-0"
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      {t('signer.customPresetsLabel')}
                    </span>
                    {CUSTOM_SIGNER_PRESETS.map((preset) => {
                      const isMatched = trimmedTemplate === preset.template;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={locale === 'en' ? preset.noteEn : preset.note}
                          onClick={() => {
                            setCustomNameInput(preset.name);
                            setCustomTemplateInput(preset.template);
                          }}
                          className="px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap transition-colors polaris-btn-press"
                          style={{
                            backgroundColor: isMatched
                              ? 'var(--polaris-gold-soft)'
                              : 'var(--polaris-bg)',
                            borderColor: isMatched
                              ? 'var(--polaris-gold-border)'
                              : 'var(--polaris-border)',
                            color: isMatched ? 'var(--polaris-gold)' : 'var(--polaris-text)'
                          }}
                        >
                          {preset.name}
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5">
                    <input
                      type="text"
                      maxLength={24}
                      value={customNameInput}
                      onChange={(e) => setCustomNameInput(e.target.value)}
                      placeholder={t('signer.customNamePlaceholder')}
                      className="w-full px-3 py-1.5 rounded-xl border text-[16px] lg:text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--polaris-bg)',
                        borderColor: 'var(--polaris-border)',
                        color: 'var(--polaris-text)'
                      }}
                    />
                    <input
                      type="text"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={customTemplateInput}
                      onChange={(e) => setCustomTemplateInput(e.target.value)}
                      placeholder={t('signer.customTemplatePlaceholder')}
                      className="w-full px-3 py-1.5 rounded-xl border font-mono text-[16px] lg:text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--polaris-bg)',
                        borderColor:
                          validation && !validation.valid
                            ? 'var(--polaris-health-err)'
                            : 'var(--polaris-border)',
                        color: 'var(--polaris-text)'
                      }}
                    />
                    <p
                      className="text-[10.5px] leading-relaxed"
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      {t('signer.customPlaceholdersHint')}
                    </p>
                  </div>

                  {validation && (
                    <p
                      className="text-[11px] leading-relaxed"
                      style={{
                        color: validation.valid
                          ? 'var(--polaris-gold)'
                          : 'var(--polaris-health-err)'
                      }}
                    >
                      {validation.valid
                        ? t('signer.customValid', {
                            scheme: validation.scheme || '',
                            label: previewShortLabel
                          })
                        : validation.reason}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!validation?.valid}
                      onClick={() => {
                        if (!validation?.valid) return;
                        onSaveCustomSigner({
                          name: customNameInput.trim() || t('signer.customDefaultName'),
                          template: trimmedTemplate
                        });
                        setCustomOpen(false);
                      }}
                      className="flex-1 py-1.5 px-3 rounded-xl text-[11px] font-semibold disabled:opacity-50 polaris-btn-press"
                      style={{
                        backgroundColor: 'var(--polaris-primary-bg)',
                        color: 'var(--polaris-primary-fg)'
                      }}
                    >
                      {t('common.save')}
                    </button>
                    {customSigner && (
                      <button
                        type="button"
                        onClick={() => {
                          onSaveCustomSigner(null);
                          setCustomNameInput('');
                          setCustomTemplateInput('');
                          setCustomOpen(false);
                        }}
                        className="shrink-0 py-1.5 px-3 rounded-xl border text-[11px] font-medium"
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
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
