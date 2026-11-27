import {useEffect, useState, type ReactNode} from 'react';
import {ArrowLeft, CheckCircle2, FileText, Globe2, HardDrive} from 'lucide-react';
import {isNativeShell, privacyUrl} from '../utils/privacyRoute';
import {PRIVACY_CONTENT, type PrivacyBlock} from '../i18n/privacyContent';
import {
  SUPPORTED_UI_LANGUAGES,
  detectInitialLanguage,
  languageFromQuery,
} from '../i18n/detectLanguage';
import {UI_LANGUAGE_LABELS} from '../i18n/translations';
import type {AppLanguage} from '../types/reader';

interface PrivacyViewProps {
  onBack: () => void;
  /** Idioma de la app; la URL (`?lang=`) y el sistema pueden sobrescribirlo. */
  language?: AppLanguage;
}

const CONTACT_EMAIL = 'edelarencibiabaez@gmail.com';

/** Negritas simples (`**texto**`) sin depender de Markdown. */
function RichText({text}: {text: string}) {
  const parts = text.split('**');
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? <strong key={index}>{part}</strong> : <span key={index}>{part}</span>
      )}
    </>
  );
}

function Block({block}: {block: PrivacyBlock}) {
  if (block.kind === 'ul') {
    return (
      <ul className="list-disc space-y-1 pl-5">
        {block.items.map((item, index) => (
          <li key={index}>
            <RichText text={item} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <p>
      <RichText text={block.text} />
    </p>
  );
}

function Section({title, children}: {title: string; children: ReactNode}) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-[#3F3B32]">{children}</div>
    </section>
  );
}

function initialLanguage(fromApp?: AppLanguage): AppLanguage {
  if (typeof window === 'undefined') return fromApp ?? 'en';
  return languageFromQuery(window.location.search) ?? fromApp ?? detectInitialLanguage();
}

/**
 * Política de privacidad pública de PapelVivo.
 *
 * Vive en `/privacidad` dentro de la propia app, así que la URL que se publica
 * con la versión web es la misma que se declara en Google Play. El texto está
 * en los seis idiomas de la app (`src/i18n/privacyContent.ts`): el idioma sale
 * de `?lang=`, del ajuste de la app o del sistema, con inglés como reserva.
 *
 * No se nombran portales de descarga: esta página la lee el revisor de Play y la
 * build de tienda justamente no los menciona.
 */
export function PrivacyView({onBack, language}: PrivacyViewProps) {
  const [lang, setLang] = useState<AppLanguage>(() => initialLanguage(language));
  // En la app nativa la URL interna no significa nada para el usuario.
  const publicUrl = isNativeShell() ? null : privacyUrl();
  const content = PRIVACY_CONTENT[lang];

  // La política puede abrirse en otro idioma distinto al de la app. El idioma
  // del documento y el título de la pestaña deben coincidir con su contenido.
  useEffect(() => {
    const previousLang = document.documentElement.lang;
    const previousTitle = document.title;
    document.documentElement.lang = lang;
    document.title = `${content.badge} · PapelVivo`;
    return () => {
      document.documentElement.lang = previousLang;
      document.title = previousTitle;
    };
  }, [lang, content.badge]);

  const changeLanguage = (next: AppLanguage) => {
    setLang(next);
    if (typeof window === 'undefined') return;
    if (isNativeShell()) {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${window.location.hash.replace(/(\?.*)?$/, '')}?lang=${next}`
      );
      return;
    }
    window.history.replaceState(window.history.state, '', `/privacidad?lang=${next}`);
  };

  return (
    <div lang={lang} className="min-h-dvh bg-[#F3F2EC] text-[#26221B]">
      <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD6C7] px-3 text-xs font-semibold hover:bg-black/5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {content.back}
          </button>
          <span className="text-[11px] uppercase tracking-wider text-[#7A7364]">PapelVivo</span>
        </div>

        <header className="mt-8 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#DDD6C7] px-3 py-1 text-[11px] font-medium text-[#5B5547]">
            <FileText className="w-3.5 h-3.5" />
            {content.badge}
          </div>
          <h1
            className="text-3xl font-semibold tracking-tight sm:text-4xl"
            style={{fontFamily: "'Fraunces', Georgia, serif"}}
          >
            {content.title}
          </h1>
          <p className="text-sm text-[#5B5547]">{content.meta}</p>
        </header>

        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#DDD6C7] bg-[#FAF8F2] p-4">
            <HardDrive className="w-5 h-5 text-[#B45309]" />
            <p className="mt-2 text-sm font-semibold">{content.cards[0].title}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#5B5547]">{content.cards[0].body}</p>
          </div>
          <div className="rounded-2xl border border-[#DDD6C7] bg-[#FAF8F2] p-4">
            <CheckCircle2 className="w-5 h-5 text-[#B45309]" />
            <p className="mt-2 text-sm font-semibold">{content.cards[1].title}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#5B5547]">{content.cards[1].body}</p>
          </div>
          <div className="rounded-2xl border border-[#DDD6C7] bg-[#FAF8F2] p-4">
            <Globe2 className="w-5 h-5 text-[#B45309]" />
            <p className="mt-2 text-sm font-semibold">{content.cards[2].title}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#5B5547]">{content.cards[2].body}</p>
          </div>
        </div>

        <nav aria-label={content.languageLabel} className="mt-6 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] uppercase tracking-wider text-[#7A7364]">
            {content.languageLabel}
          </span>
          {SUPPORTED_UI_LANGUAGES.map((code) => {
            const active = code === lang;
            return (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={active}
                onClick={() => changeLanguage(code)}
                className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-semibold uppercase cursor-pointer ${
                  active
                    ? 'border-transparent bg-[#26221B] text-[#F3F2EC]'
                    : 'border-[#DDD6C7] text-[#5B5547] hover:bg-black/5'
                }`}
                title={UI_LANGUAGE_LABELS[code]}
              >
                {code}
              </button>
            );
          })}
        </nav>

        <div className="mt-10 space-y-8">
          {content.sections.map((section) => (
            <Section key={section.title} title={section.title}>
              {section.blocks.map((block, index) => (
                <Block key={index} block={block} />
              ))}
            </Section>
          ))}

          <Section title={content.contactTitle}>
            <p>
              {content.contactLead.split('{email}').map((part, index, parts) => (
                <span key={index}>
                  {part}
                  {index < parts.length - 1 && (
                    <a
                      href={`mailto:${CONTACT_EMAIL}`}
                      className="font-medium text-[#B45309] underline underline-offset-2 [overflow-wrap:break-word]"
                    >
                      {CONTACT_EMAIL}
                    </a>
                  )}
                </span>
              ))}
            </p>
            <p>{content.contactTail}</p>
            <p>{content.valid}</p>
          </Section>
        </div>

        <footer className="mt-10 border-t border-[#DDD6C7] pt-5 text-xs text-[#7A7364]">
          {publicUrl && (
            <p>
              {content.urlLabel}{' '}
              <span className="font-mono text-[#3F3B32]">{publicUrl}</span>
            </p>
          )}
          <button
            type="button"
            onClick={onBack}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD6C7] px-3 font-semibold hover:bg-black/5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {content.back}
          </button>
        </footer>
      </div>
    </div>
  );
}
