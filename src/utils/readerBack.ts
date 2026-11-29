/**
 * Escalera de lo que se cierra encima de la página del lector.
 *
 * El gesto de volver del teléfono y Escape la comparten: primero lo más pequeño
 * (la nota de un subrayado), después la selección, el diccionario y por último
 * los paneles. Cuando no queda nada abierto, el lector vuelve a la biblioteca.
 */

export type ReaderBackAction =
  | 'close-highlight'
  | 'close-selection'
  | 'close-dictionary'
  | 'close-panels'
  | 'leave-reader';

export interface ReaderOverlays {
  highlightPopover: boolean;
  selectionMenu: boolean;
  dictionary: boolean;
  panel: boolean;
}

/** Qué capa atiende el gesto ahora, de lo pequeño a lo grande. */
export function readerBackAction(overlays: ReaderOverlays): ReaderBackAction {
  if (overlays.highlightPopover) return 'close-highlight';
  if (overlays.selectionMenu) return 'close-selection';
  if (overlays.dictionary) return 'close-dictionary';
  if (overlays.panel) return 'close-panels';
  return 'leave-reader';
}
