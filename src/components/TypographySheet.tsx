import React from 'react';
import {
  AlignJustify,
  AlignLeft,
  BookOpen,
  Columns2,
  Download,
  Eye,
  EyeOff,
  Languages,
  Minus,
  MoveHorizontal,
  MoveVertical,
  Plus,
  RotateCcw,
  Smartphone,
  Tablet,
  Vibrate,
  X,
} from 'lucide-react';
import { DICTIONARY_LANGUAGES } from '../data/offlineDictionaries';
import type {
  ContentWidthMode,
  LayoutPreference,
  LineHeightPreset,
  LineMeasurePreset,
  MarginPreset,
  OrientationLock,
  ParagraphSpacingPreset,
  ReaderFontFamily,
  ReaderSettings,
  ReadingTheme,
  ScrollDirection,
  VerticalMarginPreset,
  WindowSizeClass,
} from '../types/reader';
import { triggerHaptic } from '../utils/haptics';
import { FONT_FAMILY_META, THEME_TOKENS } from '../utils/themeTokens';
import {
  FONT_DESC_KEYS,
  LINE_MEASURE_KEYS,
  MARGIN_LABEL_KEYS,
  PARAGRAPH_SPACING_KEYS,
  THEME_ICONS,
  THEME_LABEL_KEYS,
  THEME_SUB_KEYS,
  VERTICAL_MARGIN_LABEL_KEYS,
} from '../utils/readerOptionKeys';
import { getUIStrings, type UIStrings } from '../i18n/translations';

interface TypographySheetProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  sizeClass: WindowSizeClass;
  isComic: boolean;
  onOpenDictionaryManager?: () => void;
}

const LINE_HEIGHT_KEYS: Record<LineHeightPreset, keyof UIStrings> = {
  compact: 'typLineTight',
  normal: 'typLineNormal',
  relaxed: 'typLineLoose',
};

export const TypographySheet: React.FC<TypographySheetProps> = ({
  isOpen,
  onClose,
  settings,
  onChange,
  sizeClass,
  isComic,
  onOpenDictionaryManager,
}) => {
  if (!isOpen) return null;

  const isCompact = sizeClass === 'compact';
  const themeToken = THEME_TOKENS[settings.theme];
  const ui = getUIStrings(settings.uiLanguage ?? 'en');
  const hapticsEnabled = settings.hapticsEnabled ?? true;

  const updateWithHaptic = (
    patch: Partial<ReaderSettings>,
    kind: 'tap' | 'toggle' | 'sliderTick' = 'tap'
  ) => {
    const nextEnabled =
      patch.hapticsEnabled !== undefined ? patch.hapticsEnabled : hapticsEnabled;
    triggerHaptic(kind, nextEnabled);
    onChange(patch);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center md:justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={ui.typAria}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${
          isCompact
            ? 'rounded-t-3xl max-h-[84vh]'
            : 'md:w-[400px] md:h-full md:max-h-screen md:rounded-l-2xl'
        } safe-x ${themeToken.bgClass} ${themeToken.inkClass} border-t md:border-t-0 md:border-l ${themeToken.borderClass} shadow-2xl overflow-y-auto transition-transform duration-200`}
      >
        {isCompact && (
          <div className="pt-3 pb-1 flex justify-center">
            <div className="w-10 h-1.5 rounded-full bg-current/20" />
          </div>
        )}

        <div className={`px-5 py-4 flex items-center justify-between border-b ${themeToken.borderClass}`}>
          <div>
            <h2 className="text-base font-semibold">{ui.typTitle}</h2>
            <p className={`text-xs ${themeToken.mutedClass}`}>
              {isComic ? ui.typSubtitleComic : ui.typSubtitleBook}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui.close}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-6 pb-8 pb-safe">
          {/* Reading Mode */}
          <section aria-label={ui.typScreenMode}>
            <h3 className={`text-xs font-medium mb-2.5 ${themeToken.mutedClass}`}>
              {ui.typScreenMode}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-2 gap-2.5">
              {(Object.keys(THEME_TOKENS) as ReadingTheme[]).map((key) => {
                const t = THEME_TOKENS[key];
                const active = settings.theme === key;
                const ThemeIcon = THEME_ICONS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updateWithHaptic({ theme: key })}
                    className={`min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      active
                        ? 'ring-2 ring-[#B45309] border-[#B45309]'
                        : `${themeToken.borderClass} hover:bg-current/5`
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center border border-black/15 shrink-0"
                      style={{ backgroundColor: t.swatchBg, color: t.swatchInk }}
                    >
                      <ThemeIcon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold break-words">{ui[THEME_LABEL_KEYS[key]]}</span>
                      <span className={`block text-[11px] break-words ${themeToken.mutedClass}`}>
                        {ui[THEME_SUB_KEYS[key]]}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Brightness & Warmth */}
          <section className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className={themeToken.mutedClass}>{ui.typBrightness}</span>
                <span className="tabular-nums font-medium">{settings.brightness}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={settings.brightness}
                onChange={(e) => updateWithHaptic({ brightness: Number(e.target.value) }, 'sliderTick')}
                aria-label={ui.typBrightness}
                className="w-full h-2 rounded-lg accent-[#B45309] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className={themeToken.mutedClass}>{ui.typWarmth}</span>
                <span className="tabular-nums font-medium">{settings.warmth}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                value={settings.warmth}
                onChange={(e) => updateWithHaptic({ warmth: Number(e.target.value) }, 'sliderTick')}
                aria-label={ui.typWarmth}
                className="w-full h-2 rounded-lg accent-[#B45309] cursor-pointer"
              />
            </div>
          </section>

          {!isComic ? (
            <>
              {/* Font Family */}
              <section>
                <h3 className={`text-xs font-medium mb-2.5 ${themeToken.mutedClass}`}>
                  {ui.typFont}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(FONT_FAMILY_META) as ReaderFontFamily[]).map((fontKey) => {
                    const meta = FONT_FAMILY_META[fontKey];
                    const active = settings.fontFamily === fontKey;
                    return (
                      <button
                        key={fontKey}
                        type="button"
                        onClick={() => updateWithHaptic({ fontFamily: fontKey })}
                        className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? `${themeToken.accentBgClass} border-transparent`
                            : `${themeToken.borderClass} hover:bg-current/5`
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className="text-sm font-semibold truncate"
                            style={{ fontFamily: meta.cssFont }}
                          >
                            {meta.label}
                          </span>
                          <span
                            className="text-base opacity-80"
                            style={{ fontFamily: meta.cssFont }}
                          >
                            {meta.sample}
                          </span>
                        </div>
                        <span className="block text-[11px] opacity-75 truncate">
                          {ui[FONT_DESC_KEYS[fontKey]]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Font Size */}
              <section>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className={themeToken.mutedClass}>{ui.typTextSize}</span>
                  <span className="tabular-nums font-medium">{settings.fontSize} px</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      updateWithHaptic({ fontSize: Math.max(14, settings.fontSize - 1) })
                    }
                    aria-label={ui.typTextSizeDown}
                    className={`min-w-[44px] min-h-[44px] rounded-xl border ${themeToken.borderClass} flex items-center justify-center hover:bg-current/5 cursor-pointer`}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={14}
                    max={30}
                    value={settings.fontSize}
                    onChange={(e) =>
                      updateWithHaptic({ fontSize: Number(e.target.value) }, 'sliderTick')
                    }
                    aria-label={ui.typTextSize}
                    className="flex-1 h-2 accent-[#B45309] cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateWithHaptic({ fontSize: Math.min(30, settings.fontSize + 1) })
                    }
                    aria-label={ui.typTextSizeUp}
                    className={`min-w-[44px] min-h-[44px] rounded-xl border ${themeToken.borderClass} flex items-center justify-center hover:bg-current/5 cursor-pointer`}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </section>

              {/* Line height & Paragraph Spacing */}
              <section className="grid grid-cols-2 gap-3">
                <div>
                  <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>{ui.typLineSpacing}</span>
                  <div className={`grid grid-cols-3 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                    {(['compact', 'normal', 'relaxed'] as LineHeightPreset[]).map((lh) => (
                      <button
                        key={lh}
                        type="button"
                        onClick={() => updateWithHaptic({ lineHeight: lh })}
                        className={`min-h-[38px] text-[10px] tracking-tight font-medium rounded-lg transition-colors cursor-pointer ${
                          settings.lineHeight === lh
                            ? `${themeToken.bgClass} shadow-xs`
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        {ui[LINE_HEIGHT_KEYS[lh]]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>{ui.typParagraphs}</span>
                  <div className={`grid grid-cols-3 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                    {(['compact', 'normal', 'relaxed'] as ParagraphSpacingPreset[]).map((ps) => (
                      <button
                        key={ps}
                        type="button"
                        onClick={() => updateWithHaptic({ paragraphSpacing: ps })}
                        className={`min-h-[38px] text-[10px] tracking-tight font-medium rounded-lg transition-colors cursor-pointer ${
                          (settings.paragraphSpacing ?? 'compact') === ps
                            ? `${themeToken.bgClass} shadow-xs`
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        {ui[PARAGRAPH_SPACING_KEYS[ps]]}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Alignment & Adaptive Layout */}
              <section className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-3">
                <div>
                  <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>{ui.typAlignment}</span>
                  <div className={`grid grid-cols-2 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                    <button
                      type="button"
                      onClick={() => updateWithHaptic({ alignment: 'justify' })}
                      className={`min-h-[40px] flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                        settings.alignment === 'justify' ? `${themeToken.bgClass} shadow-xs` : 'opacity-70'
                      }`}
                    >
                      <AlignJustify className="w-4 h-4" />
                      {ui.typJustify}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateWithHaptic({ alignment: 'left' })}
                      className={`min-h-[40px] flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                        settings.alignment === 'left' ? `${themeToken.bgClass} shadow-xs` : 'opacity-70'
                      }`}
                    >
                      <AlignLeft className="w-4 h-4" />
                      {ui.typAlignLeft}
                    </button>
                  </div>
                </div>

                <div>
                  <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>
                    {ui.typLayout}
                  </span>
                  <div className={`grid grid-cols-3 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                    {(
                      [
                        { id: 'auto', labelKey: 'typLayoutAuto', icon: <Smartphone className="w-3.5 h-3.5" /> },
                        { id: 'single', labelKey: 'typLayoutOne', icon: <BookOpen className="w-3.5 h-3.5" /> },
                        { id: 'spread', labelKey: 'typLayoutTwo', icon: <Columns2 className="w-3.5 h-3.5" /> },
                      ] as { id: LayoutPreference; labelKey: keyof UIStrings; icon: React.ReactNode }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateWithHaptic({ layoutPreference: opt.id })}
                        className={`min-h-[40px] flex items-center justify-center gap-1 text-xs font-medium rounded-lg cursor-pointer ${
                          settings.layoutPreference === opt.id
                            ? `${themeToken.bgClass} shadow-xs`
                            : 'opacity-70'
                        }`}
                      >
                        {opt.icon}
                        <span>{ui[opt.labelKey]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </>
          ) : (
            <section className="space-y-3">
              <h3 className={`text-xs font-medium ${themeToken.mutedClass}`}>
                {ui.typComicTitle}
              </h3>
              <label
                className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${themeToken.borderClass} cursor-pointer min-h-[48px]`}
              >
                <span className="text-sm font-medium">{ui.typComicDouble}</span>
                <input
                  type="checkbox"
                  checked={settings.comicDoubleSpread}
                  onChange={(e) =>
                    updateWithHaptic({ comicDoubleSpread: e.target.checked }, 'toggle')
                  }
                  className="w-5 h-5 accent-[#B45309] cursor-pointer"
                />
              </label>
              <label
                className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${themeToken.borderClass} cursor-pointer min-h-[48px]`}
              >
                <span className="text-sm font-medium">{ui.typComicCaptions}</span>
                <input
                  type="checkbox"
                  checked={settings.comicShowCaptions}
                  onChange={(e) =>
                    updateWithHaptic({ comicShowCaptions: e.target.checked }, 'toggle')
                  }
                  className="w-5 h-5 accent-[#B45309] cursor-pointer"
                />
              </label>
            </section>
          )}

          {/* Screen Utilization & Margins (applies to books & comics) */}
          <section className="space-y-3">
            <div>
              <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>
                {ui.screenUsage}
              </span>
              <div className={`grid grid-cols-2 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                {(
                  [
                    { id: 'full', label: ui.widthFull },
                    { id: 'editorial', label: ui.widthEditorial },
                  ] as { id: ContentWidthMode; label: string }[]
                ).map((cw) => (
                  <button
                    key={cw.id}
                    type="button"
                    onClick={() => updateWithHaptic({ contentWidth: cw.id })}
                    className={`min-h-[38px] px-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      (settings.contentWidth ?? 'full') === cw.id
                        ? `${themeToken.bgClass} shadow-xs`
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {cw.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>
                {ui.lineMeasureTitle}
              </span>
              <div className={`grid grid-cols-2 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                {(['full', 'column'] as LineMeasurePreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateWithHaptic({ lineMeasure: preset })}
                    className={`min-h-[38px] px-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      (settings.lineMeasure ?? 'full') === preset
                        ? `${themeToken.bgClass} shadow-xs`
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {ui[LINE_MEASURE_KEYS[preset]]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>
                {ui.sideMargins}
              </span>
              <div className={`grid grid-cols-4 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                {(['minimal', 'narrow', 'medium', 'wide'] as MarginPreset[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateWithHaptic({ margins: m })}
                    className={`min-h-[38px] text-[11px] font-medium rounded-lg transition-colors cursor-pointer ${
                      settings.margins === m
                        ? `${themeToken.bgClass} shadow-xs`
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {ui[MARGIN_LABEL_KEYS[m]]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className={`block text-xs mb-2 ${themeToken.mutedClass}`}>
                {ui.verticalMargins}
              </span>
              <div className={`grid grid-cols-3 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                {(['minimal', 'compact', 'normal'] as VerticalMarginPreset[]).map((vm) => (
                  <button
                    key={vm}
                    type="button"
                    onClick={() => updateWithHaptic({ verticalMargins: vm })}
                    className={`min-h-[38px] text-[11px] font-medium rounded-lg transition-colors cursor-pointer ${
                      (settings.verticalMargins ?? 'minimal') === vm
                        ? `${themeToken.bgClass} shadow-xs`
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {ui[VERTICAL_MARGIN_LABEL_KEYS[vm]]}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Page Scroll Direction (Horizontal vs Vertical) */}
          <section className="space-y-2">
            <span className={`block text-xs ${themeToken.mutedClass}`}>
              {ui.typScroll}
            </span>
            <div className={`grid grid-cols-2 p-1 rounded-xl ${themeToken.surfaceClass}`}>
              {(
                [
                  {
                    id: 'horizontal',
                    labelKey: 'typScrollH',
                    icon: <MoveHorizontal className="w-4 h-4 shrink-0" />,
                  },
                  {
                    id: 'vertical',
                    labelKey: 'typScrollV',
                    icon: <MoveVertical className="w-4 h-4 shrink-0" />,
                  },
                ] as { id: ScrollDirection; labelKey: keyof UIStrings; icon: React.ReactNode }[]
              ).map((dir) => (
                <button
                  key={dir.id}
                  type="button"
                  onClick={() => updateWithHaptic({ scrollDirection: dir.id }, 'toggle')}
                  className={`min-h-[40px] px-2 flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                    settings.scrollDirection === dir.id
                      ? `${themeToken.bgClass} shadow-xs`
                      : 'opacity-70'
                  }`}
                >
                  {dir.icon}
                  <span>{ui[dir.labelKey]}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Orientation lock (best effort; the web API requires fullscreen) */}
          <section className="space-y-2">
            <span className={`block text-xs ${themeToken.mutedClass}`}>
              {ui.typOrientation}
            </span>
            <div className={`grid grid-cols-3 p-1 rounded-xl ${themeToken.surfaceClass}`}>
              {([
                { id: 'auto', label: ui.typOrientationAuto, icon: <RotateCcw className="w-4 h-4 shrink-0" /> },
                { id: 'portrait', label: ui.typOrientationPortrait, icon: <Smartphone className="w-4 h-4 shrink-0" /> },
                { id: 'landscape', label: ui.typOrientationLandscape, icon: <Tablet className="w-4 h-4 shrink-0" /> },
              ] as { id: OrientationLock; label: string; icon: React.ReactNode }[]).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => updateWithHaptic({ orientationLock: option.id }, 'toggle')}
                  aria-pressed={(settings.orientationLock ?? 'auto') === option.id}
                  className={`min-h-[40px] px-1.5 flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-lg cursor-pointer ${
                    (settings.orientationLock ?? 'auto') === option.id
                      ? `${themeToken.bgClass} shadow-xs`
                      : 'opacity-70'
                  }`}
                >
                  {option.icon}
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
            <p className={`text-[11px] leading-snug ${themeToken.mutedClass}`}>
              {ui.typOrientationHint}
            </p>
          </section>

          {/* Offline Dictionary Language & Manager */}
          {!isComic && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <Languages className="w-3.5 h-3.5 opacity-75" />
                  <span className={themeToken.mutedClass}>{ui.typDictHint}</span>
                </div>
              </div>
              <div className={`flex flex-wrap items-center gap-1 p-1 rounded-xl ${themeToken.surfaceClass}`}>
                <button
                  type="button"
                  onClick={() => updateWithHaptic({ dictionaryLang: 'auto' })}
                  className={`min-h-[36px] px-2.5 text-[11px] font-semibold uppercase rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                    settings.dictionaryLang === 'auto' ? `${themeToken.bgClass} shadow-xs` : 'opacity-70'
                  }`}
                >
                  {ui.typLayoutAuto}
                </button>
                {DICTIONARY_LANGUAGES.map((dl) => (
                  <button
                    key={dl.code}
                    type="button"
                    onClick={() => updateWithHaptic({ dictionaryLang: dl.code })}
                    className={`min-h-[36px] px-2.5 text-[11px] font-semibold uppercase rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                      settings.dictionaryLang === dl.code ? `${themeToken.bgClass} shadow-xs` : 'opacity-70'
                    }`}
                  >
                    {dl.code}
                  </button>
                ))}
              </div>
              {onOpenDictionaryManager && (
                <button
                  type="button"
                  onClick={onOpenDictionaryManager}
                  className={`w-full min-h-[42px] px-3.5 rounded-xl border ${themeToken.borderClass} text-xs font-semibold flex items-center justify-center gap-2 hover:bg-current/5 cursor-pointer`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{ui.typDictMore}</span>
                </button>
              )}
            </section>
          )}

          {/* Flujo entre capítulos, foco, refresco de tinta y háptica */}
          <section className="space-y-2.5">
            <label
              className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${themeToken.borderClass} cursor-pointer min-h-[48px]`}
            >
              <div className="flex items-center gap-2.5">
                <BookOpen className="w-4 h-4 opacity-75 shrink-0" />
                <div>
                  <span className="block text-sm font-medium">{ui.chapterFlowTitle}</span>
                  <span className={`block text-[11px] ${themeToken.mutedClass}`}>
                    {ui.chapterFlowDesc}
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.chapterFlow ?? false}
                onChange={(e) =>
                  updateWithHaptic({ chapterFlow: e.target.checked }, 'toggle')
                }
                className="w-5 h-5 accent-[#B45309] cursor-pointer"
              />
            </label>

            <label
              className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${themeToken.borderClass} cursor-pointer min-h-[48px]`}
            >
              <div className="flex items-center gap-2.5">
                <EyeOff className="w-4 h-4 opacity-75 shrink-0" />
                <div>
                  <span className="block text-sm font-medium">{ui.focusMode}</span>
                  <span className={`block text-[11px] ${themeToken.mutedClass}`}>
                    {ui.focusModeDesc}
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.focusMode ?? false}
                onChange={(e) =>
                  updateWithHaptic({ focusMode: e.target.checked }, 'toggle')
                }
                className="w-5 h-5 accent-[#B45309] cursor-pointer"
              />
            </label>

            <label
              className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${themeToken.borderClass} cursor-pointer min-h-[48px]`}
            >
              <div className="flex items-center gap-2.5">
                <Eye className="w-4 h-4 opacity-75 shrink-0" />
                <div>
                  <span className="block text-sm font-medium">{ui.typRefreshTitle}</span>
                  <span className={`block text-[11px] ${themeToken.mutedClass}`}>
                    {ui.typRefreshDesc}
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.einkRefreshFlash}
                onChange={(e) =>
                  updateWithHaptic({ einkRefreshFlash: e.target.checked }, 'toggle')
                }
                className="w-5 h-5 accent-[#B45309] cursor-pointer"
              />
            </label>

            <label
              className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${themeToken.borderClass} cursor-pointer min-h-[48px]`}
            >
              <div className="flex items-center gap-2.5">
                <Vibrate className="w-4 h-4 opacity-75 shrink-0" />
                <div>
                  <span className="block text-sm font-medium">{ui.hapticsTitle}</span>
                  <span className={`block text-[11px] ${themeToken.mutedClass}`}>
                    {ui.hapticsDesc}
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={hapticsEnabled}
                onChange={(e) =>
                  updateWithHaptic({ hapticsEnabled: e.target.checked }, 'toggle')
                }
                className="w-5 h-5 accent-[#B45309] cursor-pointer"
              />
            </label>
          </section>
        </div>
      </div>
    </div>
  );
};
