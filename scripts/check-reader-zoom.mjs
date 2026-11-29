#!/usr/bin/env bun
/**
 * Comprueba el zoom táctil del lector.
 *
 *   bun scripts/check-reader-zoom.mjs
 *
 * El pellizco se resuelve en dos funciones puras —una para las páginas
 * dibujadas y otra para el cuerpo del texto— y se engancha a los manejadores
 * táctiles que ya existían. Aquí se fijan los topes y se vigila que el
 * pellizco no se confunda con un toque: nada de menús ni de pasar página.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  COMIC_MAX_ZOOM,
  FONT_MAX_SIZE,
  FONT_MIN_SIZE,
  pinchFontSize,
  pinchZoom,
} from '../src/utils/readerZoom.ts';

const READER = fileURLToPath(new URL('../src/components/ReaderView.tsx', import.meta.url));
const reader = fs.readFileSync(READER, 'utf8');

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`✔ ${label}`);
  } else {
    failures += 1;
    console.log(`✖ ${label}`);
  }
}

// Páginas dibujadas: el zoom arranca en 100%, sube con el pellizco y tiene tope.
check('zoom: el pellizco agranda la página', pinchZoom(1, 1.5) === 1.5);
check('zoom: no baja del tamaño original', pinchZoom(1.4, 0.4) === 1);
check('zoom: se frena en el tope', pinchZoom(2, 3) === COMIC_MAX_ZOOM);
check('zoom: la proporción inversa vuelve al punto de partida', pinchZoom(1.6, 0.5) === 1);
check('zoom: dos decimales, sin arrastrar ruido', pinchZoom(1.33, 1.111) === 1.48);

// Texto: el cuerpo se recompagina y queda dentro de lo que permite el lector.
check('texto: el pellizco sube el cuerpo', pinchFontSize(18, 1.5) === 27);
check('texto: se frena en el máximo', pinchFontSize(28, 4) === FONT_MAX_SIZE);
check('texto: no baja del mínimo', pinchFontSize(16, 0.2) === FONT_MIN_SIZE);
check('texto: el cuerpo es entero', Number.isInteger(pinchFontSize(17, 1.06)));

// Enganche con los manejadores táctiles que ya usaba el lector.
check(
  'gesto: el pellizco se detecta al apoyar dos dedos',
  /if \(e\.touches\.length === 2\) \{/.test(reader) &&
    /pinchRef\.current = \{/.test(reader)
);
check(
  'gesto: el movimiento de dos dedos ajusta el zoom',
  /if \(e\.touches\.length === 2 && pinchRef\.current\) \{/.test(reader) &&
    /setComicZoom\(pinchZoom\(pinch\.zoom, ratio\)\)/.test(reader) &&
    /pinchFontSize\(pinch\.fontSize, ratio\)/.test(reader)
);
check(
  'gesto: el pellizco no cuenta como toque',
  /suppressNextClickRef\.current = true;/.test(reader) &&
    /if \(pinchRef\.current\) \{/.test(reader)
);
check('gesto: cancelar deja de ser un pellizco', /pinchRef\.current = null;/.test(reader));
check(
  'botones: el zoom usa el mismo tope que el pellizco',
  !/Math\.min\(2\.2,/.test(reader) && /Math\.min\(COMIC_MAX_ZOOM,/.test(reader)
);
check(
  'texto: el ajuste se persiste sólo cuando cambia el píxel',
  /if \(next !== settings\.fontSize\) onUpdateSettings\(\{fontSize: next\}\);/.test(reader)
);

if (failures > 0) {
  console.log(`\n${failures} comprobación(es) fallida(s).`);
  process.exit(1);
}
console.log('\nTodo en orden: el zoom táctil respeta sus topes y no se come los toques.');
