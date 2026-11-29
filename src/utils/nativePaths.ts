/**
 * Vuelta atrás de `convertFileSrc`: la ruta local de una URL servida por el
 * WebView (`/_capacitor_file_/...`).
 *
 * Vive aparte de `libraryFolderNative` porque también la necesita el
 * almacenamiento: al guardar un cómic, el catálogo se queda con el directorio
 * de sus páginas en disco y así puede borrarlo o barrerlo sin abrir el libro.
 */
export function nativePathOfUrl(url: string): string | null {
  const marker = '/_capacitor_file_';
  const at = url.indexOf(marker);
  if (at < 0) return null;
  try {
    // La barra inicial es parte de la ruta absoluta: sin ella `new File(...)`
    // resuelve contra el cwd del proceso y no contra el sistema de archivos.
    return `/${decodeURIComponent(url.slice(at + marker.length)).replace(/^\/+/, '')}`;
  } catch {
    return null;
  }
}
