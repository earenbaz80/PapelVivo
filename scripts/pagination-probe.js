/**
 * Probe de paginado en el navegador: corre la misma auditoría que
 * `check-pagination.mjs`, pero acá `paginateChapters` mide con canvas, igual que
 * el lector. El informe queda en `<pre id="pagination-report">` para que el
 * verificador lo lea con `--dump-dom`.
 *
 * Se abre con el servidor de desarrollo: http://127.0.0.1:<puerto>/scripts/pagination-probe.html
 */
import { runPaginationAudit } from './lib/pagination-audit.mjs';

const output = document.getElementById('pagination-report');

/**
 * `document.fonts.ready` no alcanza: esta página no pinta texto en las
 * tipografías del lector, así que sus caras se quedan sin pedir y el canvas
 * mide la serif de reserva (con Lora daba 66 páginas donde el lector hace 77).
 * Hay que pedirlas explícitamente, a los cuerpos que usan las geometrías.
 */
const FAMILIES = ['Lora', 'Fraunces', 'Plus Jakarta Sans', 'Atkinson Hyperlegible'];
const SIZES = [16, 18, 20, 22, 24, 32];

async function loadFonts() {
  if (!document.fonts?.load) return;
  await Promise.all(
    FAMILIES.flatMap((family) =>
      SIZES.map((size) => document.fonts.load(`${size}px "${family}"`).catch(() => undefined))
    )
  );
  await document.fonts.ready;
}

async function main() {
  await loadFonts();
  const report = runPaginationAudit();
  output.textContent = JSON.stringify(report);
  document.title = `paginado: ${report.engine}`;
}

main().catch((error) => {
  output.textContent = `error: ${error?.stack ?? error}`;
  document.title = 'paginado: error';
});
