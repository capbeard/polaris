import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Wrench, X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import {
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
  const [customOpen, setCustomOpen] = useState(false);
  const [customNameInput, setCustomNameInput] = useState(() => customSigner?.name || '');
  const [customTemplateInput, setCustomTemplateInput] = useState(
    () => customSigner?.template || ''
  );

  useEffect(() => {
    setCustomNameInput(customSigner?.name || '');
    setCustomTemplateInput(customSigner?.template || '');
  }, [customSigner?.name, customSigner?.template]);

  useEffect(() => {
    const onEsc = () => onClose();
    window.addEventListener('polaris:escape', onEsc);
    return () => window.removeEventListener('polaris:escape', onEsc);
  }, [onClose]);

  const signers = getAvailableSigners(customSigner);
  const trimmedTemplate = customTemplateInput.trim();
  const validation = trimmedTemplate ? validateCustomSignerTemplate(trimmedTemplate) : null;
  const previewShortLabel = formatCustomSignerShortLabel(customNameInput);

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
          aria-label="选择签名与安装工具"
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
                {mode === 'settings' ? '默认签名工具' : '选择签名工具'}
              </h3>
              <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--polaris-muted)' }}>
                {mode === 'settings'
                  ? '点击任意工具设为应用卡片主按钮的默认唤起目标'
                  : `导入 ${appName || 'IPA'} · 选择即打开并记住为默认`}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭签名工具选择"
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
                      <span>默认</span>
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
                        设为默认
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
                  <span className="font-medium truncate">自定义安装器（URL Scheme）</span>
                </span>
                <span
                  className="inline-flex items-center gap-1 shrink-0 text-[11px]"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  <span>{customSigner ? '已配置' : '未配置'}</span>
                  {customOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </span>
              </button>

              {customOpen && (
                <div
                  className="px-3.5 pb-3.5 pt-2.5 border-t space-y-2.5"
                  style={{ borderColor: 'var(--polaris-border)' }}
                >
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      maxLength={24}
                      value={customNameInput}
                      onChange={(e) => setCustomNameInput(e.target.value)}
                      placeholder="名称（如 GoniX，留空默认“自定义”）"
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
                      placeholder="例如 gonix://install?url={url}"
                      className="w-full px-3 py-1.5 rounded-xl border font-mono text-[16px] lg:text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--polaris-bg)',
                        borderColor:
                          validation && !validation.valid ? '#f87171' : 'var(--polaris-border)',
                        color: 'var(--polaris-text)'
                      }}
                    />
                    <p
                      className="text-[10.5px] leading-relaxed"
                      style={{ color: 'var(--polaris-muted)' }}
                    >
                      支持占位符：{'{url}'}（编码直链）、{'{rawUrl}'}（原始直链）、{'{name}'}（文件名）
                    </p>
                  </div>

                  {validation && (
                    <p
                      className="text-[11px] leading-relaxed"
                      style={{ color: validation.valid ? 'var(--polaris-gold)' : '#f87171' }}
                    >
                      {validation.valid
                        ? `校验通过（${validation.scheme}）· 卡片按钮显示「${previewShortLabel}」`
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
                          name: customNameInput.trim() || '自定义',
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
                      保存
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
                        清除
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
