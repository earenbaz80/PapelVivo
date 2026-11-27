import fs from 'node:fs';
import path from 'node:path';
import type {Plugin} from 'vite';
import {PORTAL_MARKERS} from '../src/data/portalMarkers';
import {AI_AGENT_EXACT_MARKERS, AI_AGENT_MARKERS} from './aiAgentMarkers';

/**
 * Segunda red de la build de tienda.
 *
 * La garantía de que un portal no se cuele es estructural: con `--mode store`
 * Vite resuelve `#web-portals` a `webPortals.empty.ts`, así que la lista de
 * portales no entra al grafo de módulos. Este guard revisa además el `dist` ya
 * escrito, por si un dominio llega por otra vía (una URL suelta en un
 * componente, un JSON, un CSS, el service worker), y aborta la compilación.
 *
 * También aborta si aparece un agente o proveedor de IA (Freebuff, Codebuff,
 * OpenAI, Copilot, Cursor, etc.): la ficha y el binario no deben anunciar
 * herramientas que no forman parte de la app.
 */

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.txt',
]);

export interface StoreBundleIssue {
  file: string;
  host: string;
  excerpt: string;
  kind: 'portal' | 'ai' | 'bundle';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Se construye desde la misma lista que usa la app: no puede quedar desfasada.
 * No busca dominios sino **cualquier** mención: id, token, etiqueta o URL.
 */
const PORTAL_PATTERN = new RegExp(PORTAL_MARKERS.map(escapeRegExp).join('|'), 'gi');

/** Marcas inequívocas y contextos/dominios, delimitados por palabra. */
const AI_PATTERN = new RegExp(
  `\\b(?:${AI_AGENT_MARKERS.map(escapeRegExp).join('|')})\\b`,
  'gi'
);

/** Nombres de marca que también son palabras comunes; se buscan con su capitalización. */
const AI_EXACT_PATTERN = new RegExp(
  `\\b(?:${AI_AGENT_EXACT_MARKERS.map(escapeRegExp).join('|')})\\b`,
  'g'
);

const CURSOR_MARKER = 'Cursor';
const CURSOR_FONT_CONTEXT = 'TeX Gyre ';

function listBundleFiles(distDir: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(full);
      }
    }
  };
  if (fs.existsSync(distDir)) walk(distDir);
  return files;
}

function excerptAt(text: string, index: number, length: number): string {
  return text
    .slice(Math.max(0, index - 60), index + length + 60)
    .replace(/\s+/g, ' ')
    .trim();
}

export function scanStoreBundle(distDir: string): StoreBundleIssue[] {
  const files = listBundleFiles(distDir);
  if (files.length === 0) {
    return [
      {
        file: path.basename(distDir),
        host: '—',
        excerpt: 'no hay bundle que revisar: ¿se compiló antes del guard?',
        kind: 'bundle',
      },
    ];
  }

  const issues: StoreBundleIssue[] = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(PORTAL_PATTERN)) {
      const index = match.index ?? 0;
      issues.push({
        file: path.relative(distDir, file),
        host: match[0],
        excerpt: excerptAt(text, index, match[0].length),
        kind: 'portal',
      });
    }

    for (const match of text.matchAll(AI_PATTERN)) {
      const index = match.index ?? 0;
      issues.push({
        file: path.relative(distDir, file),
        host: match[0],
        excerpt: excerptAt(text, index, match[0].length),
        kind: 'ai',
      });
    }

    for (const match of text.matchAll(AI_EXACT_PATTERN)) {
      const index = match.index ?? 0;
      if (match[0] === CURSOR_MARKER) {
        const before = text.slice(Math.max(0, index - CURSOR_FONT_CONTEXT.length), index);
        const after = text.slice(index + match[0].length, index + match[0].length + 3);
        // La fuente de PDF.js y «Cursor AI» ya cubierto por la lista principal.
        if (before === CURSOR_FONT_CONTEXT || /^\s+AI\b/i.test(after)) continue;
      }
      issues.push({
        file: path.relative(distDir, file),
        host: match[0],
        excerpt: excerptAt(text, index, match[0].length),
        kind: 'ai',
      });
    }
  }
  return issues;
}

/** Plugin de Vite: sólo se agrega con `--mode store`. */
export function storeBundleGuard(): Plugin {
  let distDir = 'dist';
  let buildFailed = false;
  let log: (message: string) => void = (message) => console.log(message);

  return {
    name: 'papelvivo-store-bundle-guard',
    buildEnd(error) {
      // Si la compilación falló, el `dist` es de una build anterior: no se
      // revisa ni se declara limpio.
      buildFailed = Boolean(error);
    },
    configResolved(config) {
      // Misma condición que usa la app (`IS_STORE_BUILD`): si el flag no llegó,
      // el guard no tiene sentido y la build no debe continuar.
      if (config.mode !== 'store' || config.env.VITE_STORE_BUILD !== 'true') {
        throw new Error(
          'El guard de tienda requiere `vite build --mode store` con VITE_STORE_BUILD=true en .env.store.'
        );
      }
      distDir = path.resolve(config.root, config.build.outDir);
      log = (message) => config.logger.info(message);
    },
    closeBundle() {
      if (buildFailed) return;
      const issues = scanStoreBundle(distDir);
      if (issues.length > 0) {
        throw new Error(
          [
            '✖ La build de tienda menciona portales de descarga o herramientas de IA; se abortó la compilación.',
            ...issues.map(
              (issue) =>
                `  · [${issue.kind === 'ai' ? 'IA' : issue.kind}] ${issue.file}: ${issue.host}\n    ${issue.excerpt}`
            ),
            '  Revisá src/data/portalMarkers.ts y build/aiAgentMarkers.ts, y volvé a compilar con --mode store.',
          ].join('\n')
        );
      }
      log('✔ Build de tienda limpia: cero menciones a portales o IA en el bundle.');
    },
  };
}
