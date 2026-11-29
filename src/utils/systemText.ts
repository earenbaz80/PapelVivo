/**
 * Traducción del texto seleccionado, sin servidor propio ni claves de API.
 *
 * En Android el pasaje va a las apps de traducción o diccionario instaladas
 * (`ACTION_PROCESS_TEXT`) y vuelve lo que contesten. En web e iOS no existe ese
 * menú, así que se abre un traductor en el navegador con el texto en la URL.
 *
 * Los dos caminos sacan el texto del dispositivo, así que la interfaz pide
 * confirmación antes de llamar aquí.
 */
import {Capacitor, registerPlugin} from '@capacitor/core';

export interface SystemTextPlugin {
  processText(options: {text: string}): Promise<{text: string} | {canceled: true}>;
}

const SystemText = registerPlugin<SystemTextPlugin>('SystemText');

/** Android trae el selector de apps para procesar texto; iOS y web no. */
export function supportsSystemProcessText(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Unas 1200 letras: la URL completa queda holgada dentro del límite de ~2 KB. */
const WEB_URL_TEXT_LIMIT = 1200;

/**
 * Traductor por URL para web e iOS. Devuelve `false` si el navegador bloqueó la
 * ventana (sin gesto de por medio), para poder avisarlo en vez de no hacer nada.
 */
export function openWebTranslatedText(text: string, target: string): boolean {
  if (typeof window === 'undefined') return false;
  const clipped = text.slice(0, WEB_URL_TEXT_LIMIT);
  const url = `https://translate.google.com/?sl=auto&tl=${encodeURIComponent(
    target
  )}&op=translate&text=${encodeURIComponent(clipped)}`;
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  return opened !== null;
}

/**
 * Lo que devuelve la app elegida: la traducción, la cancelación de la persona o
 * una respuesta vacía. Se distinguen porque la interfaz dice algo distinto en
 * cada caso.
 */
export type ProcessedText =
  | {status: 'ok'; text: string}
  | {status: 'canceled'}
  | {status: 'empty'};

/** Manda el texto a la app que elija la persona. */
export async function processTextWithSystem(text: string): Promise<ProcessedText> {
  const result = await SystemText.processText({text});
  if ('canceled' in result) return {status: 'canceled'};
  const processed = result.text.trim();
  return processed ? {status: 'ok', text: processed} : {status: 'empty'};
}
