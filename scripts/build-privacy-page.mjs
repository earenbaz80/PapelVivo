#!/usr/bin/env bun
/**
 * Genera la política de privacidad como sitio estático para GitHub Pages.
 *
 *   bun scripts/build-privacy-page.mjs
 *   bun scripts/build-privacy-page.mjs --out pages-dist --base https://usuario.github.io/PapelVivo
 *
 * El texto sale de `src/i18n/privacyContent.ts`, la misma fuente que usa la app
 * en `/privacidad`, así que no hay una copia que se pueda desincronizar.
 *
 * Se emite una carpeta por idioma (`/privacidad/` para español y
 * `/privacidad/<código>/` para el resto) con HTML plano y CSS en línea: así
 * `/privacidad/` responde 200 en Pages, donde el fallback de SPA devolvería 404,
 * y todos los enlaces son relativos para que funcionen bajo `/<repo>/`.
 *
 * No nombra portales de descarga: esta página es la que lee el revisor de Play.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PRIVACY_CONTACT_EMAIL, PRIVACY_CONTENT } from '../src/i18n/privacyContent.ts';

const DEFAULT_LANG = 'es';
const LANGUAGES = Object.keys(PRIVACY_CONTENT);
const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const args = process.argv.slice(2);

function readFlag(name, fallback) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`--${name} necesita un valor`);
  }
  return value;
}

const outDir = path.resolve(readFlag('out', 'pages-dist'));
const base = readFlag('base', 'https://earenbaz80.github.io/PapelVivo').replace(/\/+$/, '');
const email = PRIVACY_CONTACT_EMAIL;

// `--langs es,en` limita los idiomas publicados; por defecto van los seis. Sirve
// para publicar sólo el español sin dejar enlaces a traducciones que no existen.
const requestedLangs = readFlag('langs', LANGUAGES.join(','))
  .split(',')
  .map((code) => code.trim())
  .filter(Boolean);
for (const code of requestedLangs) {
  if (!LANGUAGES.includes(code)) {
    throw new Error(`Idioma desconocido: ${code} (disponibles: ${LANGUAGES.join(', ')})`);
  }
}
const LANGS = requestedLangs;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Negritas `**texto**` y `{email}` como enlace, igual que la app. */
function inline(text) {
  const html = text
    .split('**')
    .map((part, index) => (index % 2 === 1 ? `<strong>${escapeHtml(part)}</strong>` : escapeHtml(part)))
    .join('');
  return html.replaceAll(
    '{email}',
    `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`
  );
}

function renderBlock(block) {
  if (block.kind === 'ul') {
    const items = block.items.map((item) => `        <li>${inline(item)}</li>`).join('\n');
    return `      <ul>\n${items}\n      </ul>`;
  }
  return `      <p>${inline(block.text)}</p>`;
}

function renderSection(title, body) {
  return `    <section>\n      <h2>${escapeHtml(title)}</h2>\n${body}\n    </section>`;
}

const CSS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: #F3F2EC; color: #26221B;
    font: 16px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }
  main { max-width: 46rem; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  .brand { font-size: .7rem; letter-spacing: .12em; text-transform: uppercase; color: #7A7364; }
  .badge {
    display: inline-flex; align-items: center; gap: .4rem; margin: 2rem 0 0;
    border: 1px solid #DDD6C7; border-radius: 999px; padding: .3rem .75rem;
    font-size: .7rem; font-weight: 600; color: #5B5547;
  }
  h1 {
    font-family: "Fraunces", Georgia, serif; font-weight: 600;
    font-size: clamp(1.8rem, 5vw, 2.4rem); line-height: 1.15; margin: .75rem 0 .5rem;
    letter-spacing: -0.01em;
  }
  .meta { color: #5B5547; font-size: .875rem; margin: 0; }
  .cards { display: grid; gap: .75rem; margin: 2rem 0 0; }
  @media (min-width: 40rem) { .cards { grid-template-columns: repeat(3, 1fr); } }
  .card { border: 1px solid #DDD6C7; background: #FAF8F2; border-radius: 1rem; padding: 1rem; }
  .card p { margin: 0; }
  .card .title { font-weight: 600; font-size: .875rem; }
  .card .body { margin-top: .25rem; font-size: .75rem; line-height: 1.5; color: #5B5547; }
  nav.langs { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; margin-top: 1.5rem; }
  nav.langs span { font-size: .7rem; letter-spacing: .1em; text-transform: uppercase; color: #7A7364; margin-right: .25rem; }
  nav.langs a {
    display: inline-block; padding: .3rem .55rem; border: 1px solid #DDD6C7; border-radius: .5rem;
    font-size: .7rem; font-weight: 600; text-transform: uppercase; text-decoration: none; color: #5B5547;
  }
  nav.langs a[aria-current="page"] { background: #26221B; border-color: #26221B; color: #F3F2EC; }
  section { margin-top: 2.25rem; }
  h2 { font-size: 1.05rem; font-weight: 600; margin: 0 0 .5rem; letter-spacing: -0.01em; }
  section p, section li { margin: 0 0 .5rem; color: #3F3B32; font-size: .9rem; }
  ul { padding-left: 1.15rem; margin: 0 0 .5rem; }
  li { margin-bottom: .3rem; }
  a { color: #B45309; }
  a:hover { color: #8f4207; }
  footer { margin-top: 2.5rem; border-top: 1px solid #DDD6C7; padding-top: 1.25rem; font-size: .75rem; color: #7A7364; }
  footer code { font-size: .75rem; color: #3F3B32; word-break: break-all; }
  .back {
    display: inline-block; padding: .6rem .9rem; border: 1px solid #DDD6C7;
    border-radius: .75rem; font-size: .75rem; font-weight: 600; text-decoration: none; color: #26221B;
  }
  .back:hover { background: rgba(0, 0, 0, .05); }
`;

function documentShell({ lang, title, description, canonical, alternates, body }) {
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${canonical}">
  ${alternates}
  <style>${CSS}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

function renderPrivacyPage(lang) {
  const content = PRIVACY_CONTENT[lang];
  const prefix = lang === DEFAULT_LANG ? '' : '../';
  const canonical = `${base}/privacidad/${lang === DEFAULT_LANG ? '' : `${lang}/`}`;

  // Desde la página en español se enlaza `./` y `en/`; desde una traducción,
  // `../` y `../de/`, para que todo funcione bajo /<repo>/privacidad/.
  const langHref = (code) =>
    code === DEFAULT_LANG ? prefix || './' : `${prefix}${code}/`;

  const alternates = LANGS.map(
    (code) => `<link rel="alternate" hreflang="${code}" href="${langHref(code)}">`
  ).join('\n  ');

  const languageLinks = LANGS.map((code) => {
    const current = code === lang ? ' aria-current="page"' : '';
    return `<a href="${langHref(code)}" hreflang="${code}"${current}>${code}</a>`;
  }).join('\n      ');

  const cards = content.cards
    .map(
      (card) => `      <div class="card">
        <p class="title">${escapeHtml(card.title)}</p>
        <p class="body">${escapeHtml(card.body)}</p>
      </div>`
    )
    .join('\n');

  const sections = content.sections
    .map((section) => renderSection(section.title, section.blocks.map(renderBlock).join('\n')))
    .join('\n');

  const contact = renderSection(
    content.contactTitle,
    [
      `      <p>${inline(content.contactLead)}</p>`,
      `      <p>${inline(content.contactTail)}</p>`,
      `      <p>${inline(content.valid)}</p>`,
    ].join('\n')
  );

  const body = `  <main>
    <div class="top">
      <span class="brand">PapelVivo</span>
      <a class="back" href="${base}/">${escapeHtml(content.back)}</a>
    </div>

    <p class="badge">${escapeHtml(content.badge)}</p>
    <h1>${escapeHtml(content.title)}</h1>
    <p class="meta">${escapeHtml(content.meta)}</p>

    <div class="cards">
${cards}
    </div>

    <nav class="langs" aria-label="${escapeHtml(content.languageLabel)}">
      <span>${escapeHtml(content.languageLabel)}</span>
      ${languageLinks}
    </nav>

${sections}

${contact}

    <footer>
      <p>${escapeHtml(content.urlLabel)} <code>${escapeHtml(canonical)}</code></p>
    </footer>
  </main>`;

  return documentShell({
    lang,
    title: `${content.badge} · PapelVivo`,
    description: content.meta,
    canonical,
    alternates,
    body,
  });
}

function renderIndex() {
  const body = `  <main>
    <span class="brand">PapelVivo</span>
    <h1>Documentos públicos</h1>
    <p class="meta">Páginas estáticas de PapelVivo. La app vive en las tiendas; aquí sólo están los documentos que se enlazan desde fuera.</p>
    <section>
      <h2>Política de privacidad</h2>
      <p><a href="./privacidad/">Leer la política de privacidad</a></p>
    </section>
  </main>`;
  return documentShell({
    lang: 'es',
    title: 'PapelVivo · Documentos públicos',
    description: 'Documentos públicos de PapelVivo.',
    canonical: `${base}/`,
    alternates: '',
    body,
  });
}

const written = [];

async function emit(relativePath, html) {
  const target = path.join(outDir, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, html, 'utf8');
  written.push(relativePath);
}

// No se borra `outDir` entero: puede contener otros archivos (por ejemplo, las
// capturas de `docs/`). Sólo se limpia lo que genera este script.
await rm(path.join(outDir, 'privacidad'), { recursive: true, force: true });
await emit('index.html', renderIndex());
// Un byte (salto de línea) para que regenerar no cambie el archivo ya
// publicado, que Pages creó con ese contenido.
await emit('.nojekyll', '\n');
for (const lang of LANGS) {
  const relative = lang === DEFAULT_LANG ? 'privacidad/index.html' : `privacidad/${lang}/index.html`;
  await emit(relative, renderPrivacyPage(lang));
}

console.log(`Política estática generada en ${path.relative(process.cwd(), outDir) || '.'}`);
for (const file of written) console.log(`  ${file}`);
console.log(`\nURL que se declara: ${base}/privacidad/`);
