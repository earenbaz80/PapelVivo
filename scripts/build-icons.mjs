#!/usr/bin/env bun
/**
 * Regenera los iconos de la app desde `public/icon.svg`.
 *
 *   bun scripts/build-icons.mjs
 *
 * El icono es sólo el glifo: el SVG no lleva recuadro ni fondo. Android usa ese
 * glifo como capa de frente de un icono adaptativo con el fondo transparente,
 * así que el lanzador no dibuja ninguna caja detrás. iOS y el icono de la
 * pantalla de inicio de iPad/iPhone no admiten transparencia (se verían negros),
 * así que ahí el glifo va sobre el papel del lector.
 *
 * `@capacitor/assets generate` no sirve para esto: compone su propio fondo y
 * marco. Aquí se compone a mano con `sharp`, que ya está en el proyecto como
 * dependencia de Capacitor Assets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SOURCE = path.join(ROOT, 'public/icon.svg');
const RES = path.join(ROOT, 'android/app/src/main/res');

const PAPER = { r: 0xf3, g: 0xf2, b: 0xec, alpha: 1 };
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

/** Proporción del lienzo que ocupa el glifo en cada destino. */
const WEB_ICONS = [
  ['public/pwa-192x192.png', 192, 0.8, CLEAR],
  ['public/pwa-512x512.png', 512, 0.8, CLEAR],
  // Maskable: el lanzador recorta, así que el glifo queda dentro del 80% seguro.
  ['public/pwa-maskable-512x512.png', 512, 0.6, CLEAR],
  ['public/apple-touch-icon.png', 180, 0.78, PAPER],
  // Fuente de Capacitor Assets, por si alguien la vuelve a usar.
  ['assets/icon.png', 1024, 0.86, CLEAR],
];

/** [carpeta, tamaño del icono clásico, tamaño de la capa de frente]. */
const ANDROID_DENSITIES = [
  ['ldpi', 36, 81],
  ['mdpi', 48, 108],
  ['hdpi', 72, 162],
  ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324],
  ['xxxhdpi', 192, 432],
];

function render(size, scale, background) {
  return (async () => {
    const width = Math.max(1, Math.round(size * scale));
    const scaled = await sharp(glyph).resize({ width, fit: 'inside' }).png().toBuffer();
    const { width: w, height: h } = await sharp(scaled).metadata();
    let image = sharp({ create: { width: size, height: size, channels: 4, background } }).composite([
      { input: scaled, left: Math.round((size - w) / 2), top: Math.round((size - h) / 2) },
    ]);
    // iOS rechaza iconos con canal alfa: se aplana sobre el papel.
    if (background !== CLEAR) image = image.flatten({ background: PAPER });
    return image.png({ compressionLevel: 9 }).toBuffer();
  })();
}

// Se rasteriza grande y se recorta el aire del lienzo: cada destino decide
// cuánto margen deja alrededor del glifo.
const rendered = await sharp(fs.readFileSync(SOURCE), { density: 384 }).png().toBuffer();
const glyph = await sharp(rendered).trim({ threshold: 1 }).png().toBuffer();

const written = [];

for (const [relative, size, scale, background] of WEB_ICONS) {
  fs.writeFileSync(path.join(ROOT, relative), await render(size, scale, background));
  written.push(`${relative} (${size}px)`);
}

for (const [density, size, foreground] of ANDROID_DENSITIES) {
  const dir = path.join(RES, `mipmap-${density}`);
  if (!fs.existsSync(dir)) continue;
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), await render(size, 0.86, CLEAR));
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), await render(size, 0.86, CLEAR));
  // 108dp de lienzo: 0.52 deja el glifo dentro de la zona segura de 72dp.
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), await render(foreground, 0.52, CLEAR));
  written.push(`mipmap-${density} (${size}px + frente ${foreground}px)`);
}

const iosIcon = path.join(ROOT, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
fs.writeFileSync(iosIcon, await render(1024, 0.74, PAPER));
written.push('ios AppIcon 1024px');

console.log(`Iconos regenerados desde ${path.relative(ROOT, SOURCE)}:`);
for (const line of written) console.log(`  ✔ ${line}`);
