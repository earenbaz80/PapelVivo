import React, { useEffect, useRef, useState } from 'react';
import {BookMarked, Check, Download, Plus, Volume2, X} from 'lucide-react';
import type { DownloadedPackRecord } from '../data/dictionaryCatalog';
import {
  DICTIONARY_LANGUAGES,
  lookupOfflineWord,
  normalizeWordKey,
  type DictionaryEntry,
} from '../data/offlineDictionaries';
import type {
  AppLanguage,
  DictionaryCode,
  DictionaryLanguage,
  ReadingTheme,
} from '../types/reader';
import { triggerHaptic } from '../utils/haptics';
import { NATIVE_TTS, nativeTtsSpeak, webSpeechAvailable } from '../utils/nativeTts';
import { fill, getUIStrings } from '../i18n/translations';
import { THEME_TOKENS } from '../utils/themeTokens';

interface DictionaryPopupProps {
  word: string | null;
  anchorRect: { top: number; bottom: number; left: number; width: number } | null;
  preferredLang: DictionaryLanguage;
  customGlossary: Record<string, DictionaryEntry>;
  installedPacks: Record<string, DownloadedPackRecord>;
  theme: ReadingTheme;
  hapticsEnabled?: boolean;
  uiLanguage: AppLanguage;
  onChangePreferredLang: (lang: DictionaryLanguage) => void;
  onSaveCustomDefinition: (key: string, entry: DictionaryEntry) => void;
  onOpenDictionaryManager: () => void;
  onClose: () => void;
}

export const DictionaryPopup: React.FC<DictionaryPopupProps> = ({
  word,
  anchorRect,
  preferredLang,
  customGlossary,
  installedPacks,
  theme,
  hapticsEnabled = true,
  uiLanguage,
  onChangePreferredLang,
  onSaveCustomDefinition,
  onOpenDictionaryManager,
  onClose,
}) => {
  const [activeLookupLang, setActiveLookupLang] = useState<DictionaryLanguage>(preferredLang);
  const [addingNote, setAddingNote] = useState(false);
  const [customText, setCustomText] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [, setViewportTick] = useState(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speakTimerRef = useRef<number | null>(null);
  const ui = getUIStrings(uiLanguage);

  useEffect(() => {
    setActiveLookupLang(preferredLang);
    setAddingNote(false);
    setCustomText('');
    setSavedNotice(false);
  }, [word, preferredLang]);

  useEffect(() => {
    return () => {
      if (speakTimerRef.current !== null) {
        window.clearTimeout(speakTimerRef.current);
      }
      utteranceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const handleViewportChange = () => setViewportTick((tick) => tick + 1);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, []);

  if (!word || !anchorRect) return null;

  const t = THEME_TOKENS[theme];
  const cleanWord = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const { entry, detectedLang } = lookupOfflineWord(
    cleanWord,
    activeLookupLang,
    customGlossary,
    installedPacks
  );

  // Compute safe viewport-clamped position near the pressed word
  const vw = typeof window !== 'undefined' ? window.innerWidth : 800;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cardWidth = Math.min(396, vw - 24);
  const effectiveHeight = Math.min(340, vh - 24);

  const spaceBelow = vh - anchorRect.bottom;
  const placeAbove = spaceBelow < effectiveHeight && anchorRect.top > spaceBelow;

  const top = Math.max(
    12,
    Math.min(
      vh - effectiveHeight - 12,
      placeAbove ? anchorRect.top - effectiveHeight - 10 : anchorRect.bottom + 10
    )
  );

  const idealLeft = anchorRect.left + anchorRect.width / 2 - cardWidth / 2;
  const left = Math.max(12, Math.min(vw - cardWidth - 12, idealLeft));
  const maxCardHeight = Math.max(200, vh - top - 12);

  const langMap: Record<DictionaryCode, string> = {
    es: 'es-ES',
    en: 'en-US',
    de: 'de-DE',
    fr: 'fr-FR',
    it: 'it-IT',
    pt: 'pt-PT',
    ca: 'ca-ES',
    la: 'it-IT',
    ja: 'ja-JP',
    ru: 'ru-RU',
  };

  const canPronounce = NATIVE_TTS || webSpeechAvailable();

  const speakWord = () => {
    if (!canPronounce) return;
    triggerHaptic('tap', hapticsEnabled);

    if (NATIVE_TTS) {
      // App empaquetada: mismo motor del sistema que usa la lectura en voz
      // alta, porque el WebView no implementa speechSynthesis.
      void nativeTtsSpeak({
        text: cleanWord,
        lang: langMap[detectedLang],
        rate: 0.95,
        voiceKey: 'auto',
      }).catch(() => {
        // Sin voz instalada para ese idioma: no hay nada más que hacer.
      });
      return;
    }

    if (speakTimerRef.current !== null) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }

    const startSpeech = () => {
      const utterance = new SpeechSynthesisUtterance(cleanWord);
      utterance.lang = langMap[detectedLang];
      utterance.volume = 1;
      utterance.rate = 0.95;
      utterance.pitch = 1;
      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
      try {
        window.speechSynthesis.resume();
      } catch {
        // Ignore on browsers without queue resume support
      }
    };

    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      speakTimerRef.current = window.setTimeout(startSpeech, 60);
    } else {
      startSpeech();
    }
  };

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customText.trim();
    if (!trimmed) return;
    const targetCode: DictionaryCode =
      activeLookupLang === 'auto' ? detectedLang : activeLookupLang;
    const key = `${targetCode}:${normalizeWordKey(cleanWord)}`;
    onSaveCustomDefinition(key, {
      word: cleanWord,
      pos: ui.dpPersonalNote,
      definitions: [trimmed],
      sourceLabel: fill(ui.dpNoteSource, { lang: targetCode.toUpperCase() }),
    });
    setAddingNote(false);
    setCustomText('');
    setSavedNotice(true);
    triggerHaptic('success', hapticsEnabled);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/20"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={fill(ui.dpAria, { word: cleanWord })}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          top: `${top}px`,
          left: `${left}px`,
          width: `${cardWidth}px`,
          maxWidth: 'calc(100vw - 24px)',
          maxHeight: `${maxCardHeight}px`,
        }}
        className={`fixed overflow-y-auto rounded-2xl border ${t.borderClass} ${t.bgClass} ${t.inkClass} shadow-2xl p-4 space-y-3`}
      >
        {/* Word Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3
                className="text-lg font-bold tracking-tight break-words"
                style={{ fontFamily: 'var(--font-serif-editorial)' }}
              >
                {entry?.word ?? cleanWord}
              </h3>
              {entry?.lemma && (
                <span className={`text-xs ${t.mutedClass}`}>({entry.lemma})</span>
              )}
              {entry?.phonetic && (
                <span className={`text-xs font-mono ${t.mutedClass}`}>{entry.phonetic}</span>
              )}
            </div>
            <p className={`text-xs mt-0.5 break-words ${t.mutedClass}`}>
              {entry
                ? `${entry.pos} · ${entry.sourceLabel}`
                : fill(ui.dpOfflineHeader, { lang: detectedLang.toUpperCase() })}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {canPronounce && (
              <button
                type="button"
                onClick={speakWord}
                aria-label={ui.dictPronounce}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={ui.close}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Offline Language Selector Tabs */}
        <div className={`flex flex-wrap items-center gap-1 p-1 rounded-xl ${t.surfaceClass}`}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('tap', hapticsEnabled);
              setActiveLookupLang('auto');
              onChangePreferredLang('auto');
            }}
            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              activeLookupLang === 'auto' ? t.accentBgClass : 'opacity-75 hover:opacity-100'
            }`}
          >
            {ui.typLayoutAuto}
          </button>
          {DICTIONARY_LANGUAGES.map((dl) => (
            <button
              key={dl.code}
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setActiveLookupLang(dl.code);
                onChangePreferredLang(dl.code);
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold uppercase whitespace-nowrap shrink-0 cursor-pointer ${
                activeLookupLang === dl.code ? t.accentBgClass : 'opacity-75 hover:opacity-100'
              }`}
            >
              {dl.code}
            </button>
          ))}
        </div>

        {/* Definitions Body */}
        {entry ? (
          <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
            <ol className="space-y-1.5 text-sm leading-relaxed">
              {entry.definitions.map((def, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className={`tabular-nums text-xs mt-1 ${t.mutedClass}`}>{idx + 1}.</span>
                  <span>{def}</span>
                </li>
              ))}
            </ol>
            {entry.example && (
              <p className={`text-xs italic pt-1 border-t ${t.borderClass} ${t.mutedClass}`}>
                «{entry.example}»
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className={`text-xs sm:text-sm leading-relaxed ${t.mutedClass}`}>
              {fill(ui.dpNotFound, {
                word: cleanWord,
                lang: activeLookupLang === 'auto' ? ui.typLayoutAuto : activeLookupLang.toUpperCase(),
              })}
            </p>
            {!addingNote && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddingNote(true)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{ui.dictOfflineNote}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Optional Personal Offline Definition Form */}
        {addingNote && (
          <form onSubmit={handleSaveNote} className="space-y-2 pt-1">
            <textarea
              rows={2}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder={ui.dictNotePlaceholder}
              className={`w-full p-2.5 rounded-xl border ${t.borderClass} ${t.surfaceClass} text-xs focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingNote(false)}
                className="min-h-[34px] px-3 rounded-lg text-xs opacity-75 hover:opacity-100 cursor-pointer"
              >
                {ui.cancel}
              </button>
              <button
                type="submit"
                className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${t.accentBgClass}`}
              >
                {ui.save}
              </button>
            </div>
          </form>
        )}

        {savedNotice && (
          <div className={`flex items-center gap-1.5 text-xs font-medium ${t.mutedClass}`}>
            <Check className="w-3.5 h-3.5" />
            <span>{ui.dictSavedOffline}</span>
          </div>
        )}

        <div className={`pt-2 border-t ${t.borderClass} flex flex-wrap items-center justify-between gap-2 text-[11px] ${t.mutedClass}`}>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDictionaryManager();
            }}
            className="inline-flex items-center gap-1 font-semibold hover:opacity-100 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{ui.dictMore}</span>
          </button>
          <span className="inline-flex items-center gap-1">
            <BookMarked className="w-3.5 h-3.5" />
            <span>{ui.dictOfflineReady}</span>
          </span>
        </div>
      </div>
    </div>
  );
};
