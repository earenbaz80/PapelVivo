import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { getUIStrings } from '../i18n/translations';
import type { AppLanguage } from '../types/reader';

interface PWAInstallButtonProps {
  compact?: boolean;
  uiLanguage?: AppLanguage;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  install: () => Promise<boolean>;
}

/** Convierte «texto **negrita** texto» en nodos con <strong>, respetando el orden de cada idioma. */
const withBold = (text: string) =>
  text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <span key={index}>{part}</span>
    )
  );

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  uiLanguage = 'en',
  isInstallable,
  isInstalled,
  isIOS,
  install,
}) => {
  const ui = getUIStrings(uiLanguage);
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-current/20 text-xs font-medium hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? ui.pwaInstallShort : ui.pwaInstallAndroid}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 rounded-lg border border-current/15 text-xs font-medium hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>{compact ? ui.pwaMobile : ui.pwaInstallApp}</span>
      </button>

      {showGuide && (
        <div
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#F3F2EC] dark:bg-[#1A1C1F] text-[#181816] dark:text-[#D8D4CA] border border-[#D5D2C7] dark:border-[#2B2E33] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <h3 id="pwa-guide-title" className="text-lg font-semibold">
                {ui.pwaGuideTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={ui.pwaGuideClose}
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-4 space-y-2 text-sm leading-relaxed opacity-90 list-decimal pl-5">
                <li>{withBold(ui.pwaIosStep1)}</li>
                <li>{withBold(ui.pwaIosStep2)}</li>
                <li>{ui.pwaIosStep3}</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2 text-sm leading-relaxed opacity-90 list-decimal pl-5">
                <li>{ui.pwaAndroidStep1}</li>
                <li>{withBold(ui.pwaAndroidStep2)}</li>
                <li>{ui.pwaAndroidStep3}</li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-xl bg-[#181816] dark:bg-[#D97706] text-[#F3F2EC] dark:text-[#111214] text-sm font-semibold cursor-pointer"
            >
              {ui.pwaGuideOk}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
