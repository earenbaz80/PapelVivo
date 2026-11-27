import React, { useMemo, useRef, useState } from 'react';
import { ModalPortal } from './ModalPortal';
import { useModalA11y } from '../utils/useModalA11y';
import {Check, Download, FolderPlus, Globe, Loader2, Trash2, X} from 'lucide-react';
import {
  countPackEntries,
  DICTIONARY_PACK_CATALOG,
  REMOTE_DICTIONARY_PACKS,
  type DownloadedPackRecord,
} from '../data/dictionaryCatalog';
import {downloadRemotePack, formatPackSize} from '../data/remoteDictionaryPacks';
import { normalizeWordKey } from '../data/offlineDictionaries';
import type { AppLanguage, DictionaryCode, ReadingTheme } from '../types/reader';
import { fill, getUIStrings, type UIStrings } from '../i18n/translations';
import { THEME_TOKENS } from '../utils/themeTokens';
import { localeForLanguage } from '../utils/speechSegments';

interface DictionaryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  installedPacks: Record<string, DownloadedPackRecord>;
  onInstallPack: (pack: DownloadedPackRecord) => void;
  onUninstallPack: (packId: string) => void;
  theme: ReadingTheme;
  uiLanguage: AppLanguage;
}


const PACK_TITLE_KEYS: Record<string, keyof UIStrings> = {
  'pack-es-literario': 'dpkEsTitle',
  'pack-en-es': 'dpkEnTitle',
  'pack-de-es': 'dpkDeTitle',
  'pack-fr-es': 'dpkFrTitle',
  'pack-it-es': 'dpkItTitle',
  'pack-pt-es': 'dpkPtTitle',
  'pack-ca-es': 'dpkCaTitle',
  'pack-la-es': 'dpkLaTitle',
  'pack-ja-es': 'dpkJaTitle',
  'pack-ru-es': 'dpkRuTitle',
};

const PACK_BADGE_KEYS: Record<string, keyof UIStrings> = {
  'pack-es-literario': 'dpkEsBadge',
};

const REMOTE_TITLE_KEYS: Record<string, keyof UIStrings> = {
  'pack-es-wikcionario': 'rpkEsTitle',
  'pack-en-wikcionario': 'rpkEnTitle',
};

const REMOTE_SUBTITLE_KEYS: Record<string, keyof UIStrings> = {
  'pack-es-wikcionario': 'rpkEsSub',
  'pack-en-wikcionario': 'rpkEnSub',
};

const PACK_SUBTITLE_KEYS: Record<string, keyof UIStrings> = {
  'pack-es-literario': 'dpkEsSub',
  'pack-en-es': 'dpkEnSub',
  'pack-de-es': 'dpkDeSub',
  'pack-fr-es': 'dpkFrSub',
  'pack-it-es': 'dpkItSub',
  'pack-pt-es': 'dpkPtSub',
  'pack-ca-es': 'dpkCaSub',
  'pack-la-es': 'dpkLaSub',
  'pack-ja-es': 'dpkJaSub',
  'pack-ru-es': 'dpkRuSub',
};

const FILTER_LANGS: Array<{ code: 'all' | DictionaryCode; label: string }> = [
  { code: 'all', label: '' },
  { code: 'es', label: 'ES' },
  { code: 'en', label: 'EN' },
  { code: 'de', label: 'DE' },
  { code: 'fr', label: 'FR' },
  { code: 'it', label: 'IT' },
  { code: 'pt', label: 'PT' },
  { code: 'ca', label: 'CA' },
  { code: 'la', label: 'LA' },
  { code: 'ja', label: 'JA' },
  { code: 'ru', label: 'RU' },
];

export const DictionaryManagerModal: React.FC<DictionaryManagerModalProps> = ({
  isOpen,
  onClose,
  installedPacks,
  onInstallPack,
  onUninstallPack,
  theme,
  uiLanguage,
}) => {
  const [langFilter, setLangFilter] = useState<'all' | DictionaryCode>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importLang, setImportLang] = useState<DictionaryCode>('es');
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const t = THEME_TOKENS[theme];
  const ui = getUIStrings(uiLanguage);
  const dialogRef = useModalA11y(isOpen, onClose);

  const visiblePacks = useMemo(() => {
    if (langFilter === 'all') return DICTIONARY_PACK_CATALOG;
    return DICTIONARY_PACK_CATALOG.filter((p) => p.lang === langFilter);
  }, [langFilter]);

  if (!isOpen) return null;

  const handleCustomImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const entries: DownloadedPackRecord['entries'] = {};

      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        Object.entries(parsed).forEach(([wordKey, val]) => {
          const cleanKey = normalizeWordKey(wordKey);
          if (!cleanKey) return;
          if (typeof val === 'string') {
            entries[cleanKey] = {
              pos: ui.dictLexicon,
              definitions: [val],
              sourceLabel: file.name,
            };
          } else if (val && typeof val === 'object') {
            const obj = val as Record<string, unknown>;
            const defs = Array.isArray(obj.definitions)
              ? obj.definitions.map(String)
              : obj.definition
              ? [String(obj.definition)]
              : [];
            if (defs.length > 0) {
              entries[cleanKey] = {
                pos: typeof obj.pos === 'string' ? obj.pos : ui.dictLexicon,
                phonetic: typeof obj.phonetic === 'string' ? obj.phonetic : undefined,
                definitions: defs,
                sourceLabel: file.name,
              };
            }
          }
        });
      } else {
        // Parse CSV/TSV/TXT lines: word \t definition  OR  word;definition
        text.split(/\r?\n/).forEach((line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) return;
          const sep = trimmed.includes('\t')
            ? '\t'
            : trimmed.includes(';')
            ? ';'
            : ',';
          const idx = trimmed.indexOf(sep);
          if (idx <= 0) return;
          const key = normalizeWordKey(trimmed.slice(0, idx));
          const def = trimmed.slice(idx + 1).trim();
          if (key && def) {
            entries[key] = {
              pos: ui.dictLexicon,
              definitions: [def],
              sourceLabel: file.name,
            };
          }
        });
      }

      if (Object.keys(entries).length === 0) {
        throw new Error(ui.dictNoEntries);
      }

      onInstallPack({
        id: `custom-${Date.now()}`,
        lang: importLang,
        title: file.name.replace(/\.[^.]+$/, ''),
        installedAt: new Date().toLocaleDateString(localeForLanguage(uiLanguage)),
        entries,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : ui.dictImportFailed
      );
    } finally {
      e.target.value = '';
    }
  };

  const customCount = Object.values(installedPacks).filter((p) => p.id.startsWith('custom-')).length;

  return (
    <ModalPortal>
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 focus:outline-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dict-manager-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border ${t.borderClass} ${t.bgClass} ${t.inkClass} shadow-2xl overflow-hidden`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.tsv,.csv,.txt"
          onChange={handleCustomImport}
          className="hidden"
        />

        <div className={`px-5 py-4 border-b ${t.borderClass} flex items-center justify-between gap-3 shrink-0`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Globe className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 id="dict-manager-title" className="text-base font-semibold break-words">
                {ui.dmTitle}
              </h2>
              <p className={`text-xs break-words ${t.mutedClass}`}>
                {fill(ui.dmSubtitle, { count: DICTIONARY_PACK_CATALOG.length })}
                {customCount > 0
                  ? ` · ${fill(customCount === 1 ? ui.dmOwnOne : ui.dmOwnMany, {
                      count: customCount,
                    })}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui.close}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Language Filter Strip */}
        <div className={`px-5 py-2.5 border-b ${t.borderClass} flex flex-wrap items-center gap-1.5 shrink-0`}>
          {FILTER_LANGS.map((item) => (
            <button
              key={item.code}
              type="button"
              onClick={() => setLangFilter(item.code)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                langFilter === item.code ? t.accentBgClass : `${t.surfaceClass} opacity-80 hover:opacity-100`
              }`}
            >
              {item.code === 'all' ? ui.dictFilterAll : item.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 px-4 py-2.5 rounded-xl border border-red-700/40 bg-red-900/10 text-xs flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="underline font-semibold cursor-pointer"
            >
              {ui.close}
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Packs de vocabulario real (descarga opcional de una sola vez) */}
        {REMOTE_DICTIONARY_PACKS.length > 0 && (
          <div className="px-5 pt-4">
            <div className="rounded-xl border border-dashed border-current/25 p-3.5 space-y-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold">{ui.dmRealTitle}</h3>
                <p className={`text-[11px] leading-relaxed ${t.mutedClass}`}>
                  {ui.dmRealBody}
                </p>
              </div>

              {REMOTE_DICTIONARY_PACKS.map((meta) => {
                const installed = Boolean(installedPacks[meta.id]);
                const installing = installingId === meta.id;
                const remoteTitle = REMOTE_TITLE_KEYS[meta.id]
                  ? ui[REMOTE_TITLE_KEYS[meta.id]]
                  : meta.title;
                return (
                  <div
                    key={meta.id}
                    className={`p-3 rounded-lg border ${t.borderClass} ${t.bgClass} flex items-center justify-between gap-3`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <h4 className="text-xs font-semibold break-words">
                        {remoteTitle}
                      </h4>
                      <p className={`text-[11px] break-words ${t.mutedClass}`}>
                        {REMOTE_SUBTITLE_KEYS[meta.id]
                          ? ui[REMOTE_SUBTITLE_KEYS[meta.id]]
                          : meta.subtitle}
                      </p>
                      <p className={`text-[11px] tabular-nums ${t.mutedClass}`}>
                        {meta.lang.toUpperCase()} ·{' '}
                        {fill(ui.dmEntriesCount, { count: meta.entryCount })} ·{' '}
                        {formatPackSize(meta.bytes)} · {meta.license}
                      </p>
                    </div>
                    {installed ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium opacity-80">
                          <Check className="w-3.5 h-3.5" />
                          <span>{ui.dmInstalled}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onUninstallPack(meta.id)}
                          aria-label={fill(ui.dmRemoveAria, { title: remoteTitle })}
                          className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border ${t.borderClass} hover:bg-current/5 cursor-pointer`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={installing || installingId !== null}
                        onClick={async () => {
                          setRemoteError(null);
                          setInstallingId(meta.id);
                          try {
                            const pack = await downloadRemotePack(meta);
                            onInstallPack(pack);
                          } catch (error) {
                            setRemoteError(ui.dictDownloadFailed);
                          } finally {
                            setInstallingId(null);
                          }
                        }}
                        className={`min-h-[40px] px-3 rounded-lg border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 disabled:opacity-60 cursor-pointer shrink-0`}
                      >
                        {installing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>{ui.dmDownloading}</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            <span>{ui.dmDownload}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}

              {remoteError && (
                <p className="text-[11px] text-red-700 dark:text-red-300" role="alert">
                  {remoteError}
                </p>
              )}
              <p className={`text-[10px] leading-relaxed ${t.mutedClass}`}>{ui.dmAttribution}</p>
            </div>
          </div>
        )}

        {/* Pack Catalog List */}
        <div className="p-5 space-y-3">
                    {visiblePacks.map((meta) => (
            <div
              key={meta.id}
              className={`p-4 rounded-xl border ${t.borderClass} ${t.surfaceClass} flex items-center justify-between gap-3`}
            >
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-semibold break-words">
                  {PACK_TITLE_KEYS[meta.id] ? ui[PACK_TITLE_KEYS[meta.id]] : meta.title}
                </h3>
                <p className={`text-xs ${t.mutedClass}`}>
                  {PACK_SUBTITLE_KEYS[meta.id] ? ui[PACK_SUBTITLE_KEYS[meta.id]] : meta.subtitle}
                </p>
                <p className={`text-[11px] tabular-nums ${t.mutedClass}`}>
                  {PACK_BADGE_KEYS[meta.id] ? ui[PACK_BADGE_KEYS[meta.id]] : meta.entryCountLabel} ·{' '}
                  {fill(ui.dmEntriesSample, { count: countPackEntries(meta) })}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium opacity-80 px-2 shrink-0">
                <Check className="w-3.5 h-3.5" />
                <span>{ui.dmIncluded}</span>
              </span>
            </div>
          ))}

          {/* User-installed custom packs */}
          {Object.values(installedPacks)
            .filter((p) => p.id.startsWith('custom-'))
            .map((cp) => (
              <div
                key={cp.id}
                className={`p-4 rounded-xl border ${t.borderClass} ${t.surfaceClass} flex items-center justify-between gap-3`}
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold break-words">{cp.title}</h3>
                  <p className={`text-xs tabular-nums ${t.mutedClass}`}>
                    {fill(ui.dmImported, {
                      lang: cp.lang.toUpperCase(),
                      count: Object.keys(cp.entries).length,
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUninstallPack(cp.id)}
                  className={`min-h-[40px] px-3 rounded-lg border ${t.borderClass} text-xs font-medium inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{ui.dmRemove}</span>
                </button>
              </div>
            ))}
        </div>
        </div>

        {/* Import Custom Dictionary Footer */}
        <div className={`px-5 py-3.5 border-t ${t.borderClass} ${t.surfaceClass} flex flex-wrap items-center justify-between gap-3 shrink-0`}>
          <div className="flex items-center gap-2 text-xs">
            <span className={t.mutedClass}>{ui.dmImportLang}</span>
            <select
              value={importLang}
              onChange={(e) => setImportLang(e.target.value as DictionaryCode)}
              aria-label={ui.dictImportLang}
              className={`min-h-[36px] px-2 rounded-lg border ${t.borderClass} ${t.bgClass} text-xs font-medium uppercase`}
            >
              {FILTER_LANGS.filter((f) => f.code !== 'all').map((f) => (
                <option key={f.code} value={f.code}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`min-h-[40px] px-4 rounded-lg border ${t.borderClass} ${t.bgClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer`}
          >
            <FolderPlus className="w-4 h-4 shrink-0" />
            <span>{ui.dmImportFile}</span>
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
