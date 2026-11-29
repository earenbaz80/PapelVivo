/**
 * Cambio de id de un libro sin perder lo que cuelga de él.
 *
 * Cuando un libro de la carpeta pasa del id por ruta al id por contenido, todo
 * lo guardado con el id viejo —progreso, notas, subrayados, colecciones, libro
 * activo y el registro de IndexedDB— tiene que seguir al libro. Estas funciones
 * hacen ese renombre sobre las estructuras en memoria; escribir en el
 * almacenamiento queda del lado de quien las llama.
 *
 * Regla cuando ya existe un registro con el id nuevo (el mismo archivo en dos
 * carpetas): gana el que estaba, salvo que el que llega tenga más progreso.
 */

export interface BookIdRename {
  from: string;
  to: string;
}

/**
 * Saca renombres vacíos, los que no cambian nada y los repetidos (gana el
 * último). Los ids por ruta empiezan con `folder-` y los de contenido con
 * `book-`, así que un renombre nunca desemboca en otro: no hay cadenas.
 */
export function normalizeRenames(renames: BookIdRename[]): BookIdRename[] {
  const unique = new Map<string, string>();
  for (const {from, to} of renames) {
    if (from && to && from !== to) unique.set(from, to);
  }
  return [...unique].map(([from, to]) => ({from, to}));
}

function lookupOf(renames: BookIdRename[]): Map<string, string> {
  return new Map(renames.map(({from, to}) => [from, to]));
}

/**
 * Renombra las claves de un mapa indexado por libro. `merge` decide qué pasa
 * cuando el id nuevo ya tenía valor; sin `merge` gana el que ya estaba.
 */
export function renameKeyedMap<T>(
  map: Record<string, T>,
  renames: BookIdRename[],
  merge?: (existing: T, incoming: T) => T
): Record<string, T> {
  if (renames.length === 0) return map;
  const lookup = lookupOf(renames);
  const next: Record<string, T> = {};
  // Primero los ids que no se mueven: son el valor que ya estaba en el destino.
  for (const [key, value] of Object.entries(map)) {
    if (!lookup.has(key)) next[key] = value;
  }
  for (const [key, value] of Object.entries(map)) {
    const target = lookup.get(key);
    if (!target) continue;
    const existing = next[target];
    next[target] =
      existing === undefined || !merge ? existing ?? value : merge(existing, value);
  }
  return next;
}

/** Renombra un campo con id de libro: `id` en libros, `bookId` en el resto. */
function renameField<T, K extends keyof T & string>(
  items: T[],
  field: K,
  renames: BookIdRename[]
): T[] {
  if (renames.length === 0) return items;
  const lookup = lookupOf(renames);
  return items.map((item) => {
    const target = lookup.get(String(item[field]));
    return target ? {...item, [field]: target} : item;
  });
}

/** Renombra el campo `id` (libros de la biblioteca). */
export function renameIdField<T extends {id: string}>(
  items: T[],
  renames: BookIdRename[]
): T[] {
  return renameField(items, 'id', renames);
}

/** Renombra el campo `bookId` (marcadores, subrayados y notas). */
export function renameBookIdField<T extends {bookId: string}>(
  items: T[],
  renames: BookIdRename[]
): T[] {
  return renameField(items, 'bookId', renames);
}

/** Asignaciones a colecciones: al fusionarse dos ids se unen las etiquetas. */
export function renameCollections(
  assignments: Record<string, string[]>,
  renames: BookIdRename[]
): Record<string, string[]> {
  return renameKeyedMap(assignments, renames, (existing, incoming) => [
    ...new Set([...existing, ...incoming]),
  ]);
}

/** El libro abierto también puede estar guardado con el id viejo. */
export function renameActiveBookId(
  activeBookId: string | null,
  renames: BookIdRename[]
): string | null {
  if (!activeBookId) return activeBookId;
  return lookupOf(renames).get(activeBookId) ?? activeBookId;
}

/**
 * Progreso de lectura: si el id nuevo ya tenía progreso, se queda el que está
 * más adelante en el libro. Es el único criterio que no pierde lo leído.
 */
export function mergeProgress<T extends {pageIndex: number}>(
  existing: T,
  incoming: T
): T {
  return incoming.pageIndex > existing.pageIndex ? incoming : existing;
}
