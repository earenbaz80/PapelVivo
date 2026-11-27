import React from 'react';
import { ModalPortal } from './ModalPortal';
import { useModalA11y } from '../utils/useModalA11y';
import { Info, X } from 'lucide-react';
import { APP_INFO, formatCreatedAt } from '../config/appInfo';
import type { UIStrings } from '../i18n/translations';
import type { AppLanguage, ReadingTheme } from '../types/reader';
import { THEME_TOKENS } from '../utils/themeTokens';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ReadingTheme;
  ui: UIStrings;
  lang: AppLanguage;
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose, theme, ui, lang }) => {
  const dialogRef = useModalA11y(isOpen, onClose);

  if (!isOpen) return null;

  const t = THEME_TOKENS[theme];

  const rows: Array<{ label: string; value: string }> = [
    { label: ui.aboutDeveloperLabel, value: APP_INFO.developer },
    { label: ui.aboutCreatedLabel, value: formatCreatedAt(lang) },
    { label: ui.aboutVersionLabel, value: APP_INFO.version },
  ];

  return (
    <ModalPortal>
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 focus:outline-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl border ${t.borderClass} ${t.bgClass} ${t.inkClass} shadow-2xl overflow-hidden`}
      >
        <div className={`px-5 py-4 border-b ${t.borderClass} flex items-center justify-between gap-3`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Info className="w-5 h-5 shrink-0" />
            <h2 id="about-title" className="text-base font-semibold truncate">
              {ui.aboutTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui.aboutClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-5 space-y-5">
          <div>
            <p
              className="text-3xl font-bold tracking-tight"
              style={{ fontFamily: 'var(--font-serif-editorial)' }}
            >
              {APP_INFO.name}
            </p>
            <p className={`text-xs mt-1 leading-relaxed ${t.mutedClass}`}>{ui.aboutTagline}</p>
          </div>

          <dl className="space-y-2.5">
            {rows.map((row) => (
              <div
                key={row.label}
                className={`flex items-baseline justify-between gap-4 px-3.5 py-2.5 rounded-xl border ${t.borderClass} ${t.surfaceClass}`}
              >
                <dt className={`text-xs font-medium ${t.mutedClass}`}>{row.label}</dt>
                <dd className="text-sm font-semibold text-right tabular-nums break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
