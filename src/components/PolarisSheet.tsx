import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';

export interface PolarisSheetCloseButtonProps {
  onClick: () => void;
  ariaLabel: string;
  disabled?: boolean;
}

/**
 * iOS 26 液态玻璃圆形关闭钮：视觉 30×30px 无硬框微光圆钮 + 透明扩充至 44×44pt 触控热区。
 */
export function PolarisSheetCloseButton({
  onClick,
  ariaLabel,
  disabled = false
}: PolarisSheetCloseButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onClick();
      }}
      className="shrink-0 w-11 h-11 -m-[7px] inline-flex items-center justify-center rounded-full polaris-btn-press disabled:opacity-45"
    >
      <span
        aria-hidden="true"
        className="w-[30px] h-[30px] rounded-full polaris-sheet-close-orb inline-flex items-center justify-center"
      >
        <X size={15} strokeWidth={2} />
      </span>
    </button>
  );
}

export interface PolarisSheetProps {
  title: ReactNode;
  subtitle?: ReactNode;
  ariaLabel: string;
  closeAriaLabel: string;
  onClose: () => void;
  closeDisabled?: boolean;
  /** 面板最大宽度，默认 max-w-[480px] */
  maxWidthClass?: string;
  /** 面板最大高度，默认 max-h-[84dvh] */
  maxHeightClass?: string;
  /** 遮罩层层级，默认 z-[100] */
  zIndexClass?: string;
  /** scroll: 整面板纵向滚动（默认）；flex: 顶/底固定、中间内容区独立滚动 */
  layout?: 'scroll' | 'flex';
  /** 仅在 layout="flex" 时固定渲染于底部的操作区 */
  footer?: ReactNode;
  /** 内容区附加 className */
  bodyClassName?: string;
  children: ReactNode;
}

/**
 * Polaris 全站唯一统一 Sheet 外壳（iOS 26 液态玻璃 + Apple HIG 同心圆角几何）。
 */
export default function PolarisSheet({
  title,
  subtitle,
  ariaLabel,
  closeAriaLabel,
  onClose,
  closeDisabled = false,
  maxWidthClass = 'max-w-[480px]',
  maxHeightClass = 'max-h-[84dvh]',
  zIndexClass = 'z-[100]',
  layout = 'scroll',
  footer,
  bodyClassName = '',
  children
}: PolarisSheetProps) {
  useEffect(() => {
    const onEsc = () => {
      if (!closeDisabled) onClose();
    };
    window.addEventListener('polaris:escape', onEsc);
    return () => window.removeEventListener('polaris:escape', onEsc);
  }, [closeDisabled, onClose]);

  const isFlex = layout === 'flex';

  return (
    <ModalPortal>
      <div
        className={`fixed inset-0 ${zIndexClass} bg-black/60 flex items-end justify-center lg:items-center lg:p-4`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!closeDisabled) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`w-full ${maxWidthClass} ${maxHeightClass} polaris-sheet rounded-t-[28px] lg:rounded-[28px] border-t lg:border p-4 pt-3 ${
            isFlex
              ? 'flex flex-col gap-3.5 overflow-hidden'
              : `overflow-y-auto overscroll-contain space-y-3.5 ${bodyClassName}`
          }`}
          style={{
            color: 'var(--polaris-text)',
            paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))'
          }}
        >
          <div className="polaris-sheet-handle lg:hidden shrink-0" aria-hidden="true" />

          <div className="flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0 flex-1 pt-0.5">
              <h3
                className="text-[15px] font-semibold leading-snug"
                style={{ color: 'var(--polaris-text)' }}
              >
                {title}
              </h3>
              {subtitle && (
                <p
                  className="text-xs mt-1 leading-relaxed"
                  style={{ color: 'var(--polaris-muted)' }}
                >
                  {subtitle}
                </p>
              )}
            </div>
            <PolarisSheetCloseButton
              onClick={onClose}
              ariaLabel={closeAriaLabel}
              disabled={closeDisabled}
            />
          </div>

          {isFlex ? (
            <>
              <div
                className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${bodyClassName}`}
              >
                {children}
              </div>
              {footer && <div className="shrink-0 pt-1">{footer}</div>}
            </>
          ) : (
            children
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
