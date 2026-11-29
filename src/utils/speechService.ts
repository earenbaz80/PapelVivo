/**
 * Lectura en voz alta en Android, delegada a un servicio en primer plano.
 *
 * El WebView no sirve para esto: cuando la pantalla se apaga, el sistema lo
 * congela y la cadena de «hablar fragmento, esperar, hablar el siguiente» se
 * corta. El servicio nativo es dueño de la cola, sostiene el audio con el foco
 * correspondiente y muestra controles en la notificación.
 *
 * La web entrega el texto **por capítulo** y escucha: así el puente no mueve
 * miles de fragmentos de una vez y el servicio pide más cuando le queda poco.
 */
import {Capacitor, registerPlugin, type PluginListenerHandle} from '@capacitor/core';

export interface SpeechServiceState {
  state: 'playing' | 'paused' | 'stopped' | 'ended';
  index: number;
}

export interface SpeechServicePlugin {
  start(options: {
    segments: string[];
    startIndex: number;
    lang: string;
    rate: number;
    voice: number;
    title: string;
    chapter: string;
  }): Promise<void>;
  append(options: {segments: string[]}): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  stop(): Promise<void>;
  setRate(options: {rate: number}): Promise<void>;
  getState(): Promise<{running: boolean}>;
  requestNotifications(): Promise<{granted: boolean}>;
  addListener(
    event: 'segment' | 'state' | 'needSegments' | 'error',
    listener: (data: never) => void
  ): Promise<PluginListenerHandle>;
}

const SpeechService = registerPlugin<SpeechServicePlugin>('SpeechService');

/** Sólo Android tiene el servicio; iOS y la web siguen con lo de siempre. */
export function speechServiceAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

const safely = async (action: () => Promise<unknown>) => {
  try {
    await action();
  } catch {
    // Sin servicio vivo no hay nada que hacer: la interfaz vuelve a «pausa».
  }
};

export const startSpeechService = (options: {
  segments: string[];
  startIndex: number;
  lang: string;
  rate: number;
  voice: number;
  title: string;
  chapter: string;
}) => safely(() => SpeechService.start(options));

export const appendSpeechSegments = (segments: string[]) =>
  safely(() => SpeechService.append({segments}));

export const pauseSpeechService = () => safely(() => SpeechService.pause());
export const resumeSpeechService = () => safely(() => SpeechService.resume());
export const nextSpeechSegment = () => safely(() => SpeechService.next());
export const previousSpeechSegment = () => safely(() => SpeechService.previous());
export const stopSpeechService = () => safely(() => SpeechService.stop());
export const setSpeechServiceRate = (rate: number) =>
  safely(() => SpeechService.setRate({rate}));

/**
 * Permiso de notificaciones, no bloqueante: si se niega, la lectura sigue y
 * sólo faltan los controles visibles. Nunca lanza.
 */
export async function requestSpeechNotifications(): Promise<boolean> {
  try {
    const {granted} = await SpeechService.requestNotifications();
    return granted;
  } catch {
    return false;
  }
}

export function addSpeechListener<T>(
  event: 'segment' | 'state' | 'needSegments' | 'error',
  listener: (data: T) => void
): Promise<PluginListenerHandle> {
  return SpeechService.addListener(event, listener as (data: never) => void);
}
