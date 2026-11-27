#!/usr/bin/env bun
/**
 * Verifica la URL pública de privacidad.
 *
 *   bun scripts/check-public-privacy.mjs
 *   bun scripts/check-public-privacy.mjs https://papelvivo.app
 *   bun scripts/check-public-privacy.mjs https://papelvivo.app --www=https://www.papelvivo.app
 *   bun scripts/check-public-privacy.mjs https://papelvivo.app --no-www
 *
 * Comprueba DNS, certificado, /privacidad, qué hace www (cuando la URL base es
 * un dominio raíz) y ausencia de marcadores de portales en el HTML y en los
 * bundles servidos. Sin dependencias: usa fetch, dns y tls de Bun/Node.
 *
 * `www` es opcional: Play declara una sola URL, así que si no está configurado
 * se informa como aviso y no bloquea la verificación. Si existe, tiene que
 * resolver, presentar certificado válido y servir la política (redirigiendo al
 * raíz o por su cuenta).
 */
import tls from 'node:tls';
import { resolve4, resolve6, resolveCname } from 'node:dns/promises';

const DEFAULT_BASE = 'https://papelvivo-4f4eqc.freebuff.site';
const MARKERS = ['epublibre', 'z-library', 'zlibrary', 'z-lib', 'singlelogin', '1lib'];
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_ASSETS = 60;
const TIMEOUT_MS = 15000;

const args = process.argv.slice(2);
const baseArg = args.find((arg) => !arg.startsWith('--')) ?? DEFAULT_BASE;
const wwwArg = args.find((arg) => arg.startsWith('--www='))?.slice('--www='.length);
const skipWww = args.includes('--no-www');
const base = new URL(baseArg);
const privacyUrl = new URL('/privacidad', base);
const isApex = base.hostname.split('.').filter(Boolean).length === 2;
const www = skipWww
  ? null
  : wwwArg
    ? new URL(wwwArg)
    : isApex
      ? new URL(`https://www.${base.hostname}`)
      : null;

const results = [];
let failures = 0;

function record(name, ok, detail, warning = false) {
  results.push({ name, ok, detail, warning });
  if (!ok && !warning) failures += 1;
}

function printResults() {
  for (const result of results) {
    const icon = result.ok ? '✓' : result.warning ? '·' : '✗';
    console.log(`${icon} ${result.name}: ${result.detail}`);
  }
  console.log(
    failures === 0
      ? '\nTodo correcto.'
      : `\n${failures} comprobación(es) fallida(s).`
  );
}

async function checkDns(host, required) {
  const [a, aaaa, cname] = await Promise.allSettled([
    resolve4(host),
    resolve6(host),
    resolveCname(host),
  ]);
  const records = [
    ...(a.status === 'fulfilled' ? a.value.map((ip) => `A ${ip}`) : []),
    ...(aaaa.status === 'fulfilled' ? aaaa.value.map((ip) => `AAAA ${ip}`) : []),
    ...(cname.status === 'fulfilled' ? cname.value.map((name) => `CNAME ${name}`) : []),
  ];
  if (!required && records.length === 0) {
    record(`DNS ${host}`, true, 'sin registros (www no configurado todavía)', true);
    return false;
  }
  record(`DNS ${host}`, records.length > 0, records.join(', ') || 'sin registros');
  return records.length > 0;
}

function checkCertificate(host) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok, detail) => {
      if (settled) return;
      settled = true;
      record(`Certificado ${host}`, ok, detail);
      resolve(ok);
    };

    const socket = tls.connect(
      { host, port: 443, servername: host, rejectUnauthorized: true, timeout: TIMEOUT_MS },
      () => {
        const cert = socket.getPeerCertificate();
        const identityError = tls.checkServerIdentity(host, cert);
        const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
        const daysLeft = validTo
          ? Math.floor((validTo.getTime() - Date.now()) / 86400000)
          : null;
        const detail = [
          cert.subject?.CN ? `CN=${cert.subject.CN}` : null,
          cert.issuer?.O ? `emisor=${cert.issuer.O}` : null,
          validTo ? `caduca ${validTo.toISOString().slice(0, 10)} (${daysLeft} días)` : null,
        ]
          .filter(Boolean)
          .join(', ');
        socket.end();
        if (!socket.authorized) {
          finish(false, socket.authorizationError || 'certificado no válido');
        } else if (identityError) {
          finish(false, identityError.message);
        } else if (daysLeft !== null && daysLeft < 0) {
          finish(false, 'certificado caducado');
        } else {
          finish(true, detail || 'válido y a nombre del host');
        }
      }
    );

    socket.on('timeout', () => {
      socket.destroy();
      finish(false, 'tiempo de espera agotado');
    });
    socket.on('error', (error) => finish(false, error.message));
  });
}

async function fetchText(url) {
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'PapelVivo-privacy-check/1.0' },
  });
  return { response, text: await response.text() };
}

function assetUrlsFromHtml(html, pageUrl) {
  const urls = new Set();
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const raw = match[1];
    if (!raw || raw.startsWith('data:') || raw.startsWith('#')) continue;
    let url;
    try {
      url = new URL(raw, pageUrl);
    } catch {
      continue;
    }
    if (url.origin !== pageUrl.origin) continue;
    const path = url.pathname;
    if (/\.(?:js|css)$/.test(path) || path === '/sw.js') urls.add(url.href);
  }
  // El service worker no suele estar enlazado desde el HTML: se registra
  // desde JS. Se revisa siempre en el origen de la política.
  urls.add(new URL('/sw.js', pageUrl).href);
  return urls;
}

function importUrlsFromBundle(text, bundleUrl) {
  const urls = new Set();
  const patterns = [
    /(?:^|[;\s])import\s*(?:[^"'()]*?\sfrom\s*)?["']([^"']+)["']/g,
    /import\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const raw = match[1];
      if (!raw || raw.startsWith('data:')) continue;
      try {
        const url = new URL(raw, bundleUrl);
        if (url.origin === bundleUrl.origin && /\.js$/.test(url.pathname)) urls.add(url.href);
      } catch {
        // import no resoluble: se ignora
      }
    }
  }
  return urls;
}

async function checkMarkers() {
  const { response, text: html } = await fetchText(privacyUrl.href);
  record(
    `GET ${privacyUrl.pathname}`,
    response.status === 200,
    `HTTP ${response.status}`
  );
  if (response.status !== 200) return;
  record(
    'Content-Type',
    response.headers.get('content-type')?.includes('text/html') ?? false,
    response.headers.get('content-type') || 'sin cabecera'
  );

  const found = [];
  const scan = (label, content) => {
    const lower = content.toLowerCase();
    for (const marker of MARKERS) {
      if (lower.includes(marker)) found.push(`${marker} en ${label}`);
    }
  };
  scan('HTML', html);

  const queue = [...assetUrlsFromHtml(html, privacyUrl)];
  const seen = new Set();
  const unreadable = [];
  let scanned = 0;
  while (queue.length > 0 && scanned < MAX_ASSETS) {
    const url = queue.shift();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    try {
      const { response: assetResponse, text: asset } = await fetchText(url);
      if (assetResponse.status !== 200) {
        unreadable.push(`${new URL(url).pathname} (HTTP ${assetResponse.status})`);
        continue;
      }
      scanned += 1;
      const label = new URL(url).pathname;
      scan(label, asset);
      if (label.endsWith('.js')) {
        for (const imported of importUrlsFromBundle(asset, new URL(url))) {
          if (!seen.has(imported) && queue.length + scanned < MAX_ASSETS) queue.push(imported);
        }
      }
    } catch (error) {
      // Se sigue revisando el resto, pero el fallo queda registrado y hace
      // fallar la verificación: un bundle incompleto no puede pasar por limpio.
      unreadable.push(`${new URL(url).pathname} (${error.message})`);
    }
  }

  const skipped = queue.length;

  record(
    'Marcadores de portales',
    found.length === 0,
    found.length === 0
      ? `ninguno en HTML ni en ${scanned} asset(s)`
      : found.slice(0, 8).join(', ')
  );
  record(
    'Assets JS/CSS legibles',
    unreadable.length === 0 && skipped === 0,
    unreadable.length > 0
      ? `no se pudieron leer ${unreadable.length}: ${unreadable.slice(0, 6).join(', ')}`
      : skipped > 0
        ? `${skipped} asset(s) quedaron fuera del límite de ${MAX_ASSETS}`
        : `${scanned} asset(s) leídos`
  );
}

async function checkWww() {
  if (!www) {
    record(
      'www',
      true,
      skipWww
        ? 'omitido con --no-www'
        : `omitido: ${base.hostname} no es un dominio raíz; pasar --www=<url> para comprobarlo`,
      true
    );
    return;
  }

  const dnsOk = await checkDns(www.hostname, false);
  if (!dnsOk) {
    record('www', true, 'sin registros; es opcional, Play declara sólo el raíz', true);
    return;
  }
  await checkCertificate(www.hostname);

  try {
    const { response } = await fetchText(new URL('/privacidad', www).href);
    const location = response.headers.get('location');
    const redirect = REDIRECTS.has(response.status);
    let target = null;
    if (location) {
      try {
        target = new URL(location, www);
      } catch {
        target = null;
      }
    }
    const targetOk = target?.hostname === base.hostname;
    if (redirect) {
      record(
        'www redirección',
        targetOk,
        `HTTP ${response.status} → ${target?.href ?? location ?? 'sin Location'}`
      );
    } else {
      // Servir su propia copia es una configuración válida: Play declara el
      // raíz, así que no hace falta que www redirija.
      record(
        'www',
        response.status === 200,
        `HTTP ${response.status} sin redirección (sirve su propia copia)`
      );
    }
  } catch (error) {
    record('www redirección', false, error.message);
  }
}

async function main() {
  console.log(`Verificando ${base.href}`);
  const dnsOk = await checkDns(base.hostname, true);
  if (dnsOk) {
    await checkCertificate(base.hostname);
    await checkMarkers();
  }
  await checkWww();
  printResults();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  record('Verificación', false, error.message);
  printResults();
  process.exit(1);
});
