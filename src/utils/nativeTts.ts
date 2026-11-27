/**
 * Lectura en voz alta para las apps empaquetadas.
 *
 * El WebView de Android no implementa `window.speechSynthesis`, así que la Web
 * Speech API simplemente no existe en la app nativa. Ahí se usa el motor TTS
 * del sistema (offline, el que ya trae Android/iOS) a través de
 * `@capacitor-community/text-to-speech`. En la web no se toca nada: sigue
 * funcionando con speechSynthesis.
 */

type TtsModule = typeof import('@capacitor-community/text-to-speech');

function detectNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/** true dentro de la app de Android/iOS, false en el navegador. */
export const NATIVE_TTS = detectNativePlatform();

let pluginPromise: Promise<TtsModule> | null = null;

/** Importa el plugin sólo cuando hace falta, para no cargarlo en la web. */
function loadPlugin(): Promise<TtsModule> {
  pluginPromise ??= import('@capacitor-community/text-to-speech');
  return pluginPromise;
}

/** ¿La Web Speech API está disponible? (falso en el WebView de Android) */
export function webSpeechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

const LANG_FALLBACKS = ['es-ES', 'en-US'];

function langCandidates(lang: string): string[] {
  const base = lang.split('-')[0];
  return [...new Set([lang, base, ...LANG_FALLBACKS])].filter(Boolean);
}

/**
 * Elige el primer idioma que el motor del dispositivo pueda pronunciar. El
 * idioma del libro puede no estar instalado; en ese caso se cae a su idioma
 * base y, por último, a español/inglés.
 */
export async function nativeTtsPickLang(lang: string): Promise<string> {
  const { TextToSpeech } = await loadPlugin();
  for (const candidate of langCandidates(lang)) {
    try {
      const { supported } = await TextToSpeech.isLanguageSupported({ lang: candidate });
      if (supported) return candidate;
    } catch {
      // Idioma con formato raro o motor no inicializado: probamos el siguiente.
    }
  }
  throw new Error(`TTS_LANG_NO_DISPONIBLE:${lang}`);
}

/**
 * La app guarda la voz elegida como `${voiceURI}::${lang}::${índice}`; el plugin
 * espera el índice dentro de su lista ordenada de voces, que es la misma que
 * devuelve `nativeTtsVoices()`.
 */
export function voiceIndexFromKey(key: string): number {
  if (!key || key === 'auto') return -1;
  const index = Number(key.split('::')[2]);
  return Number.isInteger(index) && index >= 0 ? index : -1;
}

export interface NativeSpeakOptions {
  text: string;
  lang: string;
  rate: number;
  voiceKey: string;
}

/** Habla un fragmento y resuelve cuando el motor terminó de reproducirlo. */
export async function nativeTtsSpeak(options: NativeSpeakOptions): Promise<void> {
  const { TextToSpeech } = await loadPlugin();
  const lang = await nativeTtsPickLang(options.lang);
  const voice = voiceIndexFromKey(options.voiceKey);
  await TextToSpeech.speak({
    text: options.text,
    lang,
    rate: Math.max(0.1, Math.min(2.5, options.rate)),
    pitch: 1,
    volume: 1,
    ...(voice >= 0 ? { voice } : {}),
  });
}

export async function nativeTtsStop(): Promise<void> {
  if (!NATIVE_TTS) return;
  try {
    const { TextToSpeech } = await loadPlugin();
    await TextToSpeech.stop();
  } catch {
    // No había nada sonando o el motor ya se cerró.
  }
}

/** Voces del sistema, con la misma forma que las de speechSynthesis. */
export async function nativeTtsVoices(): Promise<SpeechSynthesisVoice[]> {
  try {
    const { TextToSpeech } = await loadPlugin();
    const { voices } = await TextToSpeech.getSupportedVoices();
    return voices;
  } catch {
    return [];
  }
}
