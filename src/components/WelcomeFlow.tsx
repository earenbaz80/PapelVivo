import {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  BookOpen,
  Check,
  ShieldCheck,
  Type,
  X,
  type LucideIcon,
} from 'lucide-react';
import {getUIStrings, UI_LANGUAGE_LABELS, type UIStrings} from '../i18n/translations';
import type {AppLanguage} from '../types/reader';

const LANGUAGES = Object.keys(UI_LANGUAGE_LABELS) as AppLanguage[];

/**
 * Fondo del tutorial. Es la estantería y no la ilustración de lectura: al
 * transparentarse bajo los botones de idioma, la cinta y el punto de la página
 * se leían como manchas detrás de las filas de texto.
 */
const TUTORIAL_BACKGROUND = '/src/assets/images/tutorial_biblioteca.svg';

interface TutorialSlide {
  icon: LucideIcon;
  image?: string;
  titleKey: keyof UIStrings;
  bodyKey: keyof UIStrings;
}

const SLIDES: TutorialSlide[] = [
  {
    icon: BookOpen,
    image: '/src/assets/images/tutorial_biblioteca.svg',
    titleKey: 'onbSlide1Title',
    bodyKey: 'onbSlide1Body',
  },
  {
    icon: Type,
    image: '/src/assets/images/tutorial_lectura.svg',
    titleKey: 'onbSlide2Title',
    bodyKey: 'onbSlide2Body',
  },
  {
    icon: BookMarked,
    image: '/src/assets/images/tutorial_diccionarios.svg',
    titleKey: 'onbSlide3Title',
    bodyKey: 'onbSlide3Body',
  },
  {
    icon: ShieldCheck,
    image: '/src/assets/images/tutorial_privacidad.svg',
    titleKey: 'onbSlide4Title',
    bodyKey: 'onbSlide4Body',
  },
];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Controles alcanzables con Tab dentro del diálogo, en orden de documento. */
function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0
  );
}

const PAPER = '#F3F2EC';
const INK = '#26221B';
const MUTED = '#5B5547';
const ACCENT = '#B45309';
const LINE = '#DAD3C4';

interface WelcomeFlowProps {
  initialLanguage: AppLanguage;
  onFinish: (language: AppLanguage) => void;
  /** Reabre el tutorial desde el primer paso: sin elegir idioma ni cambiarlo. */
  startAtTutorial?: boolean;
}

/**
 * Primera vez que se abre la app: elegir idioma y un tutorial de cuatro pasos.
 * Todo se puede omitir; el resultado se guarda en `onFinish`.
 */
export const WelcomeFlow = ({
  initialLanguage,
  onFinish,
  startAtTutorial = false,
}: WelcomeFlowProps) => {
  const [language, setLanguage] = useState<AppLanguage>(initialLanguage);
  // 0 = idioma · 1..4 = pasos del tutorial. Al repetirlo se entra en el paso 1
  // y el idioma queda fijo en el que ya tenía la app.
  const [step, setStep] = useState(startAtTutorial ? 1 : 0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const ui = getUIStrings(language);
  const isLanguageStep = step === 0;
  const isLastStep = step >= SLIDES.length;

  const finish = useCallback(() => onFinish(language), [onFinish, language]);

  // El foco entra al diálogo al abrirlo y vuelve a donde estaba al cerrarlo.
  // Mientras está abierto, el documento de detrás no se desplaza: el tutorial
  // ocupa la pantalla entera y arrastrar sobre él movía la app de fondo.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, []);

  // Cada paso trae contenido nuevo: el foco vuelve al diálogo para que el
  // lector de pantalla anuncie el paso en vez de quedar en un botón que ya no
  // existe.
  useEffect(() => {
    dialogRef.current?.focus();
  }, [step]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        const container = dialogRef.current;
        if (!container) return;
        const focusable = getFocusable(container);
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const inside = active !== null && container.contains(active);
        if (event.shiftKey && (!inside || active === first)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (!inside || active === last)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === 'Escape') {
        if (!isLanguageStep) finish();
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (isLastStep) finish();
        else setStep((prev) => prev + 1);
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setStep((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finish, isLanguageStep, isLastStep]);

  const slide = isLanguageStep ? null : SLIDES[step - 1];
  const SlideIcon = slide?.icon ?? BookOpen;
  const backgroundImage = TUTORIAL_BACKGROUND;

  const primary =
    'min-h-[46px] px-5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]';
  const primaryStyle = {backgroundColor: INK, color: PAPER};
  const secondaryStyle = {borderColor: LINE, color: INK, backgroundColor: 'transparent'};

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
      tabIndex={-1}
      className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain focus:outline-none"
      style={{
        backgroundColor: PAPER,
        color: INK,
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url('${backgroundImage}')`,
            filter: 'saturate(0.55) sepia(0.12)',
            opacity: isLanguageStep ? 0.18 : 0.25,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(243,242,236,0.88) 0%, rgba(243,242,236,0.66) 40%, rgba(243,242,236,0.96) 100%)',
          }}
        />
      </div>
      {/* El contenido se centra cuando cabe y se desplaza desde arriba cuando
          no: nunca queda cortado por el borde superior. */}
      <div className="relative z-10 flex min-h-full w-full items-center justify-center">
        <div className="w-full max-w-xl px-6 py-[clamp(1rem,4dvh,2rem)]">
        <div className="flex items-center justify-between gap-3">
          <span
            className="text-xl font-semibold tracking-tight"
            style={{fontFamily: 'var(--font-serif-editorial)'}}
          >
            PapelVivo
          </span>
          {!isLanguageStep && (
            <button
              type="button"
              onClick={finish}
              className="min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-black/5"
              style={{color: MUTED}}
            >
              <X className="w-4 h-4" />
              <span>{ui.onbSkip}</span>
            </button>
          )}
        </div>

        {isLanguageStep ? (
          <section aria-labelledby="welcome-title" className="mt-[clamp(1rem,3dvh,2.5rem)]">
            <h1
              id="welcome-title"
              className="text-[clamp(1.5rem,5.5dvh,2.25rem)] font-semibold leading-tight tracking-tight"
              style={{fontFamily: 'var(--font-serif-editorial)'}}
            >
              {ui.onbChooseTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{color: MUTED}}>
              {ui.onbChooseBody}
            </p>

            <div
              role="group"
              aria-label={ui.onbLanguageLabel}
              className="mt-5 grid grid-cols-2 gap-2"
            >
              {LANGUAGES.map((code) => {
                const active = code === language;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    lang={code}
                    onClick={() => setLanguage(code)}
                    className="min-h-[48px] px-3.5 rounded-xl border text-sm font-medium inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    style={{
                      borderColor: active ? ACCENT : LINE,
                      backgroundColor: active ? 'rgba(180, 83, 9, 0.08)' : 'transparent',
                      color: INK,
                    }}
                  >
                    <span>{UI_LANGUAGE_LABELS[code]}</span>
                    {active && <Check className="w-4 h-4" style={{color: ACCENT}} />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setStep(1)}
              className={`mt-6 w-full ${primary}`}
              style={primaryStyle}
            >
              <span>{ui.onbContinue}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </section>
        ) : (
          <section aria-labelledby="welcome-title" className="mt-[clamp(0.5rem,2dvh,1.5rem)]">
            {slide?.image ? (
              // La altura manda: en pantallas bajas la ilustración encoge en vez
              // de empujar los botones fuera de la vista.
              <div
                className="mx-auto overflow-hidden rounded-2xl border"
                style={{borderColor: LINE, height: 'clamp(108px, 22dvh, 232px)', aspectRatio: '2 / 3'}}
              >
                <img
                  src={slide.image}
                  alt=""
                  className="block h-full w-full object-cover object-center"
                />
              </div>
            ) : (
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center"
                style={{backgroundColor: 'rgba(180, 83, 9, 0.10)', color: ACCENT}}
              >
                <SlideIcon className="w-7 h-7" />
              </div>
            )}
            <h1
              id="welcome-title"
              className="mt-5 text-[clamp(1.25rem,4dvh,2rem)] font-semibold leading-tight tracking-tight"
              style={{fontFamily: 'var(--font-serif-editorial)'}}
            >
              {slide ? ui[slide.titleKey] : ''}
            </h1>
            <p className="mt-2 text-sm sm:text-base leading-relaxed" style={{color: MUTED}}>
              {slide ? ui[slide.bodyKey] : ''}
            </p>

            <div className="mt-[clamp(1rem,3dvh,2rem)] flex items-center gap-2" aria-hidden="true">
              {SLIDES.map((_, index) => (
                <span
                  key={index}
                  className="h-1.5 rounded-full transition-all"
                  style={{
                    width: index + 1 === step ? 24 : 8,
                    backgroundColor: index + 1 === step ? ACCENT : LINE,
                  }}
                />
              ))}
            </div>

            <div className="mt-[clamp(1rem,3dvh,1.75rem)] flex flex-col sm:flex-row gap-2.5">
              {/* Al repetir el tutorial no se vuelve al selector de idioma. */}
              {!(startAtTutorial && step === 1) && (
                <button
                  type="button"
                  onClick={() => setStep((prev) => Math.max(startAtTutorial ? 1 : 0, prev - 1))}
                  className={`${primary} sm:w-auto w-full border`}
                  style={secondaryStyle}
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{ui.onbBack}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => (isLastStep ? finish() : setStep((prev) => prev + 1))}
                className={`${primary} flex-1`}
                style={primaryStyle}
              >
                <span>{isLastStep ? ui.onbStart : ui.onbNext}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}
        </div>
      </div>
    </div>
  );
};
