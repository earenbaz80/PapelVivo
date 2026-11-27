import { fill, getUIStrings } from '../i18n/translations';
import React from 'react';
import { FolderPlus } from 'lucide-react';
import type { ReaderSettings } from '../types/reader';
import { triggerHaptic } from '../utils/haptics';
import { THEME_TOKENS } from '../utils/themeTokens';
import { IS_STORE_BUILD } from '../config/storeBuild';
import {PORTAL_NAMES} from '#web-portals';
import { BuiltInBrowser } from './BuiltInBrowser';

interface CatalogViewProps {
  settings: ReaderSettings;
  onTriggerLocalImport: () => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  settings,
  onTriggerLocalImport,
}) => {
  const ui = getUIStrings(settings.uiLanguage ?? 'en');
  const t = THEME_TOKENS[settings.theme];
  const hapticsEnabled = settings.hapticsEnabled ?? true;

  return (
    <section aria-labelledby="catalog-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            id="catalog-heading"
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-balance"
            style={{ fontFamily: 'var(--font-serif-editorial)' }}
          >
            {ui.catalogBrowserTitle}
          </h1>
          <p className={`text-sm mt-1 ${t.mutedClass}`}>
            {IS_STORE_BUILD
              ? ui.catBrowserIntro
              : fill(ui.catBrowserIntroPortal, {
                  epub: PORTAL_NAMES.epub,
                  library: PORTAL_NAMES.library,
                })}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('tap', hapticsEnabled);
            onTriggerLocalImport();
          }}
          className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap ${t.accentBgClass}`}
        >
          <FolderPlus className="w-4 h-4 shrink-0" />
          <span>{ui.brwImportFile}</span>
        </button>
      </div>

      <BuiltInBrowser
        settings={settings}
        onTriggerLocalImport={onTriggerLocalImport}
      />
    </section>
  );
};
