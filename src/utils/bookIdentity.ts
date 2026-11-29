/**
 * Identidad de un libro por su contenido.
 *
 * El id viejo salía de la ruta dentro de la carpeta (`folder-<hash>`): renombrar
 * o mover un archivo lo convertía en otro libro y el progreso quedaba huérfano.
 * Ahora el id sale del tamaño y de dos ventanas de 64 KB, una al principio y otra
 * al final del archivo:
 *
 *   `book-<hex(SHA-256(size ‖ cabeza ‖ cola))[0..12]>`
 *
 * Se calcula leyendo 128 KB, no el libro entero, así que sirve igual para un PDF
 * de 300 MB. Dos copias del mismo archivo en carpetas distintas dan el mismo id:
 * eso es lo que permite detectar duplicados.
 */

/** Ventana que se lee de cada extremo. Suficiente para distinguir ediciones. */
const CONTENT_WINDOW_BYTES = 64 * 1024;
const CONTENT_ID_PREFIX = 'book-';

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/**
 * Sin `crypto.subtle` no hay id de contenido: sólo falta en contextos no
 * seguros (http fuera de localhost). Ahí se sigue con el id por ruta y la
 * próxima relectura en la app lo migra. Un segundo algoritmo daría otros ids
 * para el mismo archivo y rompería la detección de duplicados, así que no hay
 * respaldo casero.
 */
async function digest(bytes: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('crypto.subtle no disponible');
  return new Uint8Array(
    await subtle.digest('SHA-256', bytes as unknown as BufferSource)
  );
}

/** Id de contenido a partir del tamaño y las dos ventanas ya leídas. */
export async function contentBookIdFromParts(
  size: number,
  head: Uint8Array,
  tail: Uint8Array
): Promise<string> {
  const buffer = new Uint8Array(8 + head.length + tail.length);
  const view = new DataView(buffer.buffer);
  // El tamaño va en 8 bytes grandes; el contenido lo distinguen las ventanas.
  view.setBigUint64(0, BigInt(Math.max(0, Math.trunc(size))));
  buffer.set(head, 8);
  buffer.set(tail, 8 + head.length);
  return CONTENT_ID_PREFIX + toHex(await digest(buffer)).slice(0, 12);
}

function bytesFromBase64(data: string): Uint8Array {
  if (!data) return new Uint8Array(0);
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Id de contenido cuando las ventanas ya vienen del plugin nativo en base64. */
export function contentBookIdFromBase64(
  size: number,
  headBase64: string,
  tailBase64: string
): Promise<string> {
  return contentBookIdFromParts(
    size,
    bytesFromBase64(headBase64),
    bytesFromBase64(tailBase64)
  );
}

/**
 * Id de contenido de un `File` ya disponible (copia en caché, selector web o
 * carpeta de escritorio). Lee sólo las dos ventanas.
 */
export async function contentBookIdFromFile(file: File): Promise<string> {
  const size = file.size;
  const head = new Uint8Array(await file.slice(0, CONTENT_WINDOW_BYTES).arrayBuffer());
  const tail =
    size > CONTENT_WINDOW_BYTES
      ? new Uint8Array(
          await file.slice(Math.max(0, size - CONTENT_WINDOW_BYTES)).arrayBuffer()
        )
      : head;
  return contentBookIdFromParts(size, head, tail);
}
