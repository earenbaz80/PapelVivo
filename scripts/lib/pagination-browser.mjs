/**
 * Medición con canvas en un navegador real.
 *
 * El verificador de paginado corre en Bun, donde no hay DOM: el paginador cae a
 * la estimación por caracteres y los conteos pueden no coincidir con el lector,
 * que mide con canvas. Cuando hay un navegador disponible, esta sonda abre la
 * página `scripts/pagination-probe.html` del servidor de desarrollo, deja que
 * corra la misma auditoría adentro y devuelve su informe.
 *
 * Busca el navegador en `PAGINATION_BROWSER` o, si no, en el PATH. Si no hay
 * navegador o servidor, el verificador lo avisa y sigue con el estimador.
 */
import { existsSync } from 'node:fs';

const BROWSERS = [
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  'microsoft-edge',
  'brave-browser',
];

export function findBrowser() {
  const override = process.env.PAGINATION_BROWSER;
  if (override) {
    return existsSync(override)
      ? { path: override }
      : { error: `PAGINATION_BROWSER=${override} no existe` };
  }
  for (const name of BROWSERS) {
    const path = Bun.which(name);
    if (path) return { path };
  }
  return { error: 'no hay Chromium, Chrome, Edge ni Brave en el PATH' };
}

const PROBE_PATH = '/scripts/pagination-probe.html';
const DEFAULT_PROBE_URLS = [
  `http://127.0.0.1:4184${PROBE_PATH}`,
  `http://127.0.0.1:5173${PROBE_PATH}`,
];

export async function findProbeUrl() {
  const explicit = process.env.PAGINATION_PROBE_URL;
  const urls = explicit ? [explicit] : DEFAULT_PROBE_URLS;
  const tried = [];
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return { url };
      tried.push(`${url} (HTTP ${response.status})`);
    } catch {
      tried.push(`${url} (sin respuesta)`);
    }
  }
  return {
    error:
      'no hay servidor de desarrollo sirviendo la página del probe' +
      (explicit ? '' : ' (levantá `bun run dev`)') +
      `: ${tried.join(', ')}`,
  };
}

const decodeEntities = (html) =>
  html
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

function parseReport(dom) {
  const match = /<pre[^>]*id="pagination-report"[^>]*>([\s\S]*?)<\/pre>/.exec(dom);
  if (!match) return { error: 'la página del probe no publicó el informe' };
  const text = decodeEntities(match[1]).trim();
  if (!text || text.startsWith('midiendo')) return { error: 'el informe quedó vacío' };
  try {
    return { report: JSON.parse(text) };
  } catch (error) {
    return { error: `informe ilegible: ${error?.message ?? error}` };
  }
}

async function dumpDom(binary, headlessFlag, url) {
  const proc = Bun.spawn(
    [
      binary,
      headlessFlag,
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--virtual-time-budget=20000',
      '--dump-dom',
      url,
    ],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  const timer = setTimeout(() => proc.kill(), 60000);
  const [dom, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  clearTimeout(timer);
  return { dom, stderr, code };
}

export async function measureInBrowser(binary, url) {
  let last = { error: 'el navegador no devolvió el informe' };
  for (const flag of ['--headless=new', '--headless']) {
    const { dom, stderr } = await dumpDom(binary, flag, url);
    const parsed = parseReport(dom);
    if (parsed.report) return { report: parsed.report, flag };
    last = { error: parsed.error, detail: stderr.trim().split('\n').slice(-3).join(' ') };
    // Si la bandera de headless no existe, el navegador ni siquiera arranca:
    // se prueba la otra. Si sí arrancó y no publicó informe, no vale reintentar.
    if (dom.trim().length > 0) break;
  }
  return last;
}
