/**
 * Gesto de volver del teléfono.
 *
 * En Android el gesto de volver (y el botón atrás) no es del WebView: llega por
 * el plugin `@capacitor/app`, y sin escucharlo la app se cierra desde cualquier
 * pantalla. Acá vive la pila de manejadores que se lo reparten: el último
 * montado atiende primero —lo que está encima se cierra antes que lo de
 * abajo— y, si nadie lo atiende, la app se va a segundo plano.
 */

export type BackHandler = () => boolean;

const handlers: BackHandler[] = [];

/** Suma un manejador; devuelve con qué sacarlo. */
export function pushBackHandler(handler: BackHandler): () => void {
  handlers.push(handler);
  return () => {
    const index = handlers.lastIndexOf(handler);
    if (index >= 0) handlers.splice(index, 1);
  };
}

/** Atiende el gesto con el manejador de más arriba. `false` = nadie lo tomó. */
export function runBackHandlers(): boolean {
  for (let index = handlers.length - 1; index >= 0; index -= 1) {
    if (handlers[index]()) return true;
  }
  return false;
}

/**
 * Cierra el diálogo abierto, si hay uno, con el mismo camino que Escape: los
 * diálogos ya se ocupan de su foco y del fondo inerte.
 */
export function closeOpenDialog(): boolean {
  const host = document.getElementById('modal-root');
  if (!host || host.childElementCount === 0) return false;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}
