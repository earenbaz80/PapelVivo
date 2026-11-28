#!/usr/bin/env bun
/**
 * Prueba `scripts/publish-release.sh` contra un `gh` falso: comprueba que el
 * release nace en borrador, que su cuerpo son las notas de `notas-release-<versión>.md`,
 * que se publica apenas está el APK y que el IPA es opcional —si llega, se suma
 * al mismo release—.
 *
 *   bun scripts/check-release-draft.mjs
 *
 * No toca la red ni GitHub. El `gh` falso guarda el estado del release en un
 * directorio temporal y falla si el script lo crea publicado, así que un cambio
 * que publique antes de tener el APK rompe este chequeo.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'publish-release.sh');
const TAG = 'v1.0.1';
const VERSION = TAG.slice(1);
const APK = `papelvivo-${VERSION}.apk`;
const SHA = `${APK}.sha256`;
const IPA = `papelvivo-${VERSION}.ipa`;
const NOTES = `# PapelVivo ${VERSION}\n\n## Requisitos\n\n- Android 7.0 o posterior.\n\n## Cómo instalarlo\n\n1. Bajá el APK de este release.\n`;

// `gh` de mentira: imita release view/create/upload/edit sobre dos archivos.
// Sin ${...} ni backticks para poder incrustarlo tal cual.
const FAKE_GH = `#!/usr/bin/env bash
set -o pipefail
dir="$FAKE_GH_DIR"
[ -n "$dir" ] || { echo "fake gh: falta FAKE_GH_DIR" >&2; exit 2; }
state="$dir/state"
assets="$dir/assets"
echo "$*" >> "$dir/calls.log"
die() { echo "fake gh: $*" >&2; exit 1; }
[ "$1" = "release" ] || die "comando no soportado: $*"
cmd="$2"; tag="$3"
case "$cmd" in
view)
  [ -f "$state" ] || die "release not found"
  field=""; prev=""
  for arg in "$@"; do
    if [ "$prev" = "--json" ]; then field="$arg"; fi
    prev="$arg"
  done
  case "$field" in
  "") echo "Title: PapelVivo $tag" ;;
  isDraft) if [ "$(cat "$state")" = "draft" ]; then echo true; else echo false; fi ;;
  assets) [ -f "$assets" ] && cat "$assets" ;;
  *) die "campo no soportado: $field" ;;
  esac
  ;;
create)
  [ -f "$state" ] && die "release already exists"
  if [ "$FAKE_GH_CREATE_RACE" = "1" ] && [ ! -f "$dir/race-done" ]; then
    : > "$dir/race-done"
    echo draft > "$state"; : > "$assets"
    die "release already exists (lo creó el otro job)"
  fi
  case " $* " in *" --draft "*) ;; *) die "create sin --draft" ;; esac
  notes=""; prev=""
  for arg in "$@"; do
    if [ "$prev" = "--notes-file" ]; then notes="$arg"; fi
    prev="$arg"
  done
  [ -n "$notes" ] || die "create sin --notes-file"
  [ -f "$notes" ] || die "notas inexistentes: $notes"
  cp "$notes" "$dir/body"
  echo draft > "$state"; : > "$assets"
  ;;
upload)
  [ -f "$state" ] || die "release not found"
  shift 3
  for file in "$@"; do
    case "$file" in --*) continue ;; esac
    [ -f "$file" ] || die "archivo inexistente: $file"
    name=$(basename "$file")
    grep -qxF "$name" "$assets" || echo "$name" >> "$assets"
  done
  ;;
edit)
  notes=""; prev=""; publish=""
  for arg in "$@"; do
    if [ "$prev" = "--notes-file" ]; then notes="$arg"; fi
    case "$arg" in --draft=false) publish=1 ;; esac
    prev="$arg"
  done
  if [ -n "$notes" ]; then
    [ -f "$notes" ] || die "notas inexistentes: $notes"
    cp "$notes" "$dir/body"
  fi
  if [ -z "$publish" ]; then
    [ -n "$notes" ] || die "edit no soportado"
    exit 0
  fi
  if [ "$FAKE_GH_RACE" = "1" ]; then echo published > "$state"; die "already published by the other job"; fi
  [ "$(cat "$state")" = "draft" ] || die "already published"
  echo published > "$state"
  ;;
*) die "comando no soportado: $cmd" ;;
esac
`;

const failures = [];
const ok = (label) => console.log(`✔ ${label}`);
const bad = (label, detail) => {
  console.error(`✖ ${label}: ${detail}`);
  failures.push(label);
};
const check = (label, condition, detail) => (condition ? ok(label) : bad(label, detail));

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'papelvivo-release-'));
  const bin = path.join(dir, 'bin');
  const dist = path.join(dir, 'dist');
  fs.mkdirSync(bin);
  fs.mkdirSync(dist);
  fs.writeFileSync(path.join(bin, 'gh'), FAKE_GH, { mode: 0o755 });
  for (const name of [APK, SHA, IPA]) fs.writeFileSync(path.join(dist, name), '');
  // Las notas de la versión viven junto a los archivos que se publican: el
  // script las busca en el directorio actual, que es lo que hace el workflow
  // desde la raíz del checkout.
  fs.writeFileSync(path.join(dist, `notas-release-${VERSION}.md`), NOTES);
  return {
    dir,
    dist,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      FAKE_GH_DIR: path.join(dir, 'state'),
    },
  };
}

function releaseState(ctx) {
  const file = path.join(ctx.dir, 'state', 'state');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : 'sin release';
}

function releaseAssets(ctx) {
  const file = path.join(ctx.dir, 'state', 'assets');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).sort();
}

function releaseBody(ctx) {
  const file = path.join(ctx.dir, 'state', 'body');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function run(ctx, files, extraEnv = {}) {
  fs.mkdirSync(path.join(ctx.dir, 'state'), { recursive: true });
  const result = spawnSync('bash', [SCRIPT, ...files], {
    cwd: ctx.dist,
    env: { ...ctx.env, ...extraEnv },
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function reset(ctx) {
  fs.rmSync(path.join(ctx.dir, 'state'), { recursive: true, force: true });
}

const asset = (ctx, name) => path.join(ctx.dist, name);

// 1. Sólo el APK: publica igual, sin esperar el IPA.
{
  const ctx = setup();
  const result = run(ctx, [TAG, asset(ctx, APK), asset(ctx, SHA)]);
  check('APK solo: sale con 0', result.status === 0, `exit ${result.status}`);
  check('APK solo: el release queda publicado', releaseState(ctx) === 'published', releaseState(ctx));
  check(
    'APK solo: sube el APK y su .sha256',
    JSON.stringify(releaseAssets(ctx)) === JSON.stringify([APK, SHA].sort()),
    JSON.stringify(releaseAssets(ctx))
  );
  check('APK solo: lo dice en el log', result.output.includes('publicado con el APK (sin IPA)'), result.output.trim());
  check('APK solo: el cuerpo son las notas de la versión', releaseBody(ctx) === NOTES, releaseBody(ctx).slice(0, 80));
  check('APK solo: no queda el «Full Changelog» genérico', !releaseBody(ctx).includes('Full Changelog'), releaseBody(ctx).slice(0, 80));
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 2. Sólo el IPA: queda en borrador y no publica.
{
  const ctx = setup();
  const result = run(ctx, [TAG, asset(ctx, IPA)]);
  check('IPA solo: sale con 0', result.status === 0, `exit ${result.status}`);
  check('IPA solo: el release queda en borrador', releaseState(ctx) === 'draft', releaseState(ctx));
  check('IPA solo: sube el IPA', JSON.stringify(releaseAssets(ctx)) === JSON.stringify([IPA]), JSON.stringify(releaseAssets(ctx)));
  check('IPA solo: avisa que falta el APK', result.output.includes(APK), result.output.trim());
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 3. APK y después IPA: publica al llegar el segundo.
{
  const ctx = setup();
  const first = run(ctx, [TAG, asset(ctx, APK), asset(ctx, SHA)]);
  const afterFirst = releaseState(ctx);
  const second = run(ctx, [TAG, asset(ctx, IPA)]);
  check('APK→IPA: el primero publica sin IPA', first.status === 0 && afterFirst === 'published', afterFirst);
  check('APK→IPA: el segundo sale con 0', second.status === 0, `exit ${second.status}`);
  check('APK→IPA: queda con los tres archivos', releaseState(ctx) === 'published' && releaseAssets(ctx).length === 3, `${releaseState(ctx)} ${JSON.stringify(releaseAssets(ctx))}`);
  check('APK→IPA: el segundo avisa que ya estaba publicado', second.output.includes('ya estaba publicado'), second.output.trim());
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 4. IPA y después APK: el orden inverso también publica.
{
  const ctx = setup();
  const first = run(ctx, [TAG, asset(ctx, IPA)]);
  const afterFirst = releaseState(ctx);
  const second = run(ctx, [TAG, asset(ctx, APK), asset(ctx, SHA)]);
  check('IPA→APK: el primero deja borrador', first.status === 0 && afterFirst === 'draft', afterFirst);
  check('IPA→APK: el segundo publica', second.status === 0 && releaseState(ctx) === 'published', `${releaseState(ctx)} (exit ${second.status})`);
  check('IPA→APK: lo dice en el log', second.output.includes('publicado con APK e IPA'), second.output.trim());
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 5. Carrera: el otro workflow publica justo antes de nuestro edit.
{
  const ctx = setup();
  run(ctx, [TAG, asset(ctx, IPA)]);   // deja el release en borrador
  const result = run(ctx, [TAG, asset(ctx, APK), asset(ctx, SHA)], { FAKE_GH_RACE: '1' });
  check('carrera: el edit falla pero el job no rompe', result.status === 0, `exit ${result.status}`);
  check('carrera: el release queda publicado', releaseState(ctx) === 'published', releaseState(ctx));
  check('carrera: lo explica en el log', result.output.includes('ya estaba publicado'), result.output.trim());
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 6. Release ya publicado: sólo actualiza archivos, no falla.
{
  const ctx = setup();
  run(ctx, [TAG, asset(ctx, APK), asset(ctx, SHA)]);
  run(ctx, [TAG, asset(ctx, IPA)]);
  const again = run(ctx, [TAG, asset(ctx, APK)]);
  check('ya publicado: sale con 0', again.status === 0, `exit ${again.status}`);
  check('ya publicado: sigue publicado', releaseState(ctx) === 'published', releaseState(ctx));
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 7. Carrera al crear: el otro workflow gana el create y el bucle lo encuentra.
{
  const ctx = setup();
  const result = run(ctx, [TAG, asset(ctx, APK), asset(ctx, SHA)], { FAKE_GH_CREATE_RACE: '1' });
  const raced = fs.existsSync(path.join(ctx.dir, 'state', 'race-done'));
  const calls = fs.existsSync(path.join(ctx.dir, 'state', 'calls.log'))
    ? fs.readFileSync(path.join(ctx.dir, 'state', 'calls.log'), 'utf8')
    : '';
  check('carrera de creación: el primer create falla', raced, 'el gh falso no simuló la carrera');
  check('carrera de creación: el bucle lo encuentra y sale con 0', result.status === 0, `exit ${result.status}`);
  check('carrera de creación: hubo un create fallido', calls.includes('release create'), calls.trim());
  check(
    'carrera de creación: el release termina publicado con el APK',
    releaseState(ctx) === 'published' && releaseAssets(ctx).includes(APK),
    `${releaseState(ctx)} ${JSON.stringify(releaseAssets(ctx))}`
  );
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 8. Errores de uso: tienen que fallar, no publicar nada.
{
  const ctx = setup();
  const noFiles = run(ctx, [TAG]);
  const missing = run(ctx, [TAG, asset(ctx, 'no-existe.ipa')]);
  const noTag = run(ctx, []);
  check('sin archivos: exit 1', noFiles.status === 1, `exit ${noFiles.status}`);
  check('archivo inexistente: exit 1', missing.status === 1, `exit ${missing.status}`);
  check('sin tag: exit 1', noTag.status === 1, `exit ${noTag.status}`);
  check('errores: no crea release', releaseState(ctx) === 'sin release', releaseState(ctx));
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

// 9. Sin notas de la versión: falla antes de crear el release.
{
  const ctx = setup();
  const tag = 'v9.9.9';
  const apk = 'papelvivo-9.9.9.apk';
  fs.writeFileSync(asset(ctx, apk), '');
  const result = run(ctx, [tag, asset(ctx, apk)]);
  check('sin notas: exit 1', result.status === 1, `exit ${result.status}`);
  check('sin notas: nombra el archivo de la versión', result.output.includes('notas-release-9.9.9.md'), result.output.trim());
  check('sin notas: no crea el release', releaseState(ctx) === 'sin release', releaseState(ctx));
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} comprobación(es) fallida(s): ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nRelease: publica con el APK y el IPA es opcional. Comportamiento correcto.');
