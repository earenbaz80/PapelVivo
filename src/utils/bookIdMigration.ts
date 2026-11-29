/**
 * Cambio de id de un libro sin perder lo que cuelga de él.
 *
 * Cuando un libro de la carpeta deja de identificarse por su ruta y pasa a
 * identificarse por su contenido, todo lo guardado con el id viejo —progreso,
 * notas, subrayados, colecciones, libro activo y el registro de IndexedDB— tiene
 * que seguir al libro. Estas funciones hacen ese renombre sobre las estructuras
 * en memoria; escribir en el almacenamiento queda del lado de quien las llama.
 *
 * Regla cuando ya existe un registro con el id nuevo (el mismo archivo en dos
 * carpetas): gana el que estaba, salvo que el que llega tenga más progreso. Nada
 * se descarta en silencio: lo que se pisa se fusiona cuando se puede y, cuando
 * no, se queda el más avanzado.
 */

export interface BookIdRename {
  from: string;
  to: string;
}

/** Saca renombres vacíos, repetidos y cadenas que se anulan entre sí. */
export function normalizeRenames(renames: BookIdRename[]): BookIdRename[] {
  const seen = new Map<string, string>();
  for (const {from, to} of renames) {
    if (!from || !to || from === to) continue;
    seen.set(from, to);
  }
  // Un renombre cuyo destino es a su vez origen de otro se resuelve al final.
  const out: BookIdRename[] = [];
  for (const [from, to] of seen) {
    let target = to;
    const guard = new Set<string>([from]);
    while (seen.has(target) && !guard.has(target)) {
      guard.add(target);
      target = seen.get(target) as string;
    }
    if (target !== from) out.push({from, to: target});
  }
  return out;
}

function renameMapOf(renames: BookIdRename[]): Map<string, string> {
  return new Map(renames.map(({from, to}) => [from, to]));
}

/**
 * Renombra las claves de un mapa indexado por libro. `merge` decide qué pasa si
 * el id nuevo ya tenía valor; sin `merge` se conserva el que ya estaba.
 */
export function renameKeyedMap<T>(
  map: Record<string, T>,
  renames: BookIdRename[],
  merge?: (existing: T, incoming: T) => T
): Record<string, T> {
  if (renames.length === 0) return map;
  const lookup = renameMapOf(renames);
  // Se agrupan primero todos los valores que caen en el mismo id: fusionar al
  // vuelo pierde el valor del id nuevo si su clave aparece más adelante.
  const grouped = new Map<string, T[]>();
  const ownValue = new Map<string, T>();
  for (const [key, value] of Object.entries(map)) {
    const target = lookup.get(key) ?? key;
    const list = grouped.get(target);
    if (list) list.push(value);
    else grouped.set(target, [value]);
    if (target === key) ownValue.set(target, value);
  }
  const next: Record<string, T> = {};
  for (const [target, values] of grouped) {
    if (values.length === 1) next[target] = values[0];
    else if (merge) next[target] = values.reduce((acc, value) => merge(acc, value));
    else next[target] = ownValue.get(target) ?? values[0];
  }
  return next;
}

/** Renombra el campo `id` (libros de la biblioteca). */
export function renameIdField<T extends {id: string}>(
  items: T[],
  renames: BookIdRename[]
): T[] {
  if (renames.length === 0) return items;
  const lookup = renameMapOf(renames);
  return items.map((item) => {
    const target = lookup.get(item.id);
    return target ? {...item, id: target} : item;
  });
}

/** Renombra el campo `bookId` (marcadores, subrayados y notas). */
export function renameBookIdField<T extends {bookId: string}>(
  items: T[],
  renames: BookIdRename[]
): T[] {
  if (renames.length === 0) return items;
  const lookup = renameMapOf(renames);
  return items.map((item) => {
    const target = lookup.get(item.bookId);
    return target ? {...item, bookId: target} : item;
  });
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
  return renameMapOf(renames).get(activeBookId) ?? activeBookId;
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
