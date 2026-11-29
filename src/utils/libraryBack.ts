/**
 * Gesto de volver en la biblioteca.
 *
 * El catálogo, las estadísticas, los ajustes y «todos» se abren encima de la
 * estantería. El gesto de volver del teléfono vuelve a ella en vez de mandar la
 * app a segundo plano; en la estantería no atiende y el gesto sigue su curso.
 */

/** La estantería: la sección con la que abre la biblioteca. */
export const SHELF_SECTION = 'home';

/** ¿El gesto tiene que salir de la sección hacia la estantería? */
export function leavesSection(section: string): boolean {
  return section !== SHELF_SECTION;
}
