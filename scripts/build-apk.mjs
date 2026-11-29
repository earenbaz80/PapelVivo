#!/usr/bin/env bun
/**
 * Compila el APK universal firmado (`app-release.apk`) y lo valida.
 *
 *   bun scripts/build-apk.mjs             # build de tienda + copy + assembleRelease + validación
 *   bun scripts/build-apk.mjs --no-build  # valida el APK que ya está en disco
 *   bun scripts/build-apk.mjs --copy=dist/papelvivo.apk  # además deja una copia con otro nombre
 *
 * El APK universal es el que se reparte fuera de Play (por ejemplo como asset
 * de un release de GitHub): un solo archivo que instala en cualquier teléfono,
 * a diferencia del `.apks` de bundletool, que necesita su instalador.
 *
 * La validación replica la de `scripts/build-apks.mjs`: paquete, `versionCode`,
 * `versionName`, `minSdk`, `targetSdk`, huella del certificado, contenido web
 * empaquetado y frescura respecto de `dist/index.html`. Falla con código 1 si
 * algo no coincide, así un APK viejo o firmado con otra clave no se publica.
 *
 * La copia a `android/` no usa `cap` de `node_modules/.bin`: ese shim arranca
 * con el `node` del sistema y falla si es antiguo, así que se invoca el CLI de
 * Capacitor con Bun.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const APK = path.join(ROOT, 'android/app/build/outputs/apk/release/app-release.apk');
const DIST_INDEX = path.join(ROOT, 'dist/index.html');
const CAPACITOR_CLI = path.join(ROOT, 'node_modules/@capacitor/cli/bin/capacitor');
const PACKAGE_JSON = path.join(ROOT, 'package.json');
const VARIABLES_GRADLE = path.join(ROOT, 'android/variables.gradle');

const EXPECTED_PACKAGE = 'com.papelvivo.app';
const EXPECTED_FINGERPRINT =
  '3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A';

function usage() {
  console.log(`Uso: bun scripts/build-apk.mjs [opciones]

  --no-build        No recompila: valida el APK que ya está en
                    ${path.relative(ROOT, APK)}.
  --copy=<ruta>     Copia el APK validado a esa ruta (por ejemplo para adjuntarlo
                    a un release de GitHub).
  --print-tools     Muestra el Android SDK y las herramientas de build-tools
                    que usa la validación, y termina. El workflow lo consulta
                    para no anunciar una versión distinta de la real.
  -h, --help        Muestra esta ayuda.`);
}

function parseArgs(argv) {
  const options = { build: true, copy: null, printTools: false };
  for (const arg of argv) {
    if (arg === '--no-build') {
      options.build = false;
    } else if (arg === '--print-tools') {
      options.printTools = true;
    } else if (arg.startsWith('--copy=')) {
      options.copy = path.resolve(ROOT, arg.slice('--copy='.length));
    } else if (arg === '-h' || arg === '--help') {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Argumento desconocido: ${arg}`);
    }
  }
  return options;
}

function findJdkHome() {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(process.env.JAVA_HOME);
  const tools = path.join(ROOT, '.tools');
  if (fs.existsSync(tools)) {
    for (const name of fs.readdirSync(tools).filter((entry) => /^jdk-21/.test(entry)).sort().reverse()) {
      candidates.push(path.join(tools, name));
    }
  }
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'bin', 'java'))) ?? null;
}

function findAndroidHome() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(ROOT, '.tools/android-sdk'),
  ].filter(Boolean);
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'build-tools'))) ?? null;
}

function findAndroidTool(androidHome, name) {
  if (!androidHome) return null;
  const buildTools = path.join(androidHome, 'build-tools');
  const versions = fs.existsSync(buildTools)
    ? fs.readdirSync(buildTools).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).reverse()
    : [];
  for (const version of versions) {
    const candidate = path.join(buildTools, version, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function runCapture(command, args, env, label, cwd = ROOT) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`${label} falló (exit ${result.status})${detail ? `:\n${detail}` : ''}`);
  }
  return result.stdout;
}

function runInherit(command, args, env, label, cwd = ROOT) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} falló (exit ${result.status})`);
}

function readGradleInt(file, name) {
  const text = fs.readFileSync(file, 'utf8');
  const match = text.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`));
  if (!match) throw new Error(`No se encontró ${name} en ${path.relative(ROOT, file)}`);
  return Number.parseInt(match[1], 10);
}

function expectedVersionCode(version) {
  const parts = version.split('.').map((part) => Number.parseInt(part.replace(/[^0-9].*$/, ''), 10) || 0);
  return parts[0] * 10000 + (parts[1] ?? 0) * 100 + (parts[2] ?? 0);
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function listZipEntries(zipPath, env) {
  let result = spawnSync('unzip', ['-Z1', zipPath], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    result = spawnSync('jar', ['tf', zipPath], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  }
  if (result.error) throw new Error(`No se pudo leer ${zipPath}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`No se pudo leer ${zipPath} (exit ${result.status})`);
  return result.stdout.split(/\r?\n/).filter(Boolean);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const jdkHome = findJdkHome();
  const androidHome = findAndroidHome();
  const aapt2 = findAndroidTool(androidHome, 'aapt2');
  const apksigner = findAndroidTool(androidHome, 'apksigner');
  if (!androidHome) throw new Error('No se encontró el Android SDK (definí ANDROID_HOME o usá .tools/android-sdk)');
  if (!aapt2) throw new Error('No se encontró aapt2 en Android SDK build-tools');
  if (!apksigner) throw new Error('No se encontró apksigner en Android SDK build-tools');

  // Una sola fuente de verdad para resolver el SDK: `findAndroidTool` busca
  // cada herramienta por separado y ambas pueden venir de versiones distintas
  // de build-tools. El workflow pide estas líneas con --print-tools en vez de
  // repetir la búsqueda y anunciar algo que el script no usa.
  const toolsVersions = [...new Set([aapt2, apksigner].map((tool) => path.basename(path.dirname(tool))))].join(' + ');

  if (options.printTools) {
    console.log(`Android SDK:  ${androidHome}`);
    console.log(`build-tools:  ${toolsVersions}`);
    console.log(`aapt2:        ${aapt2}`);
    console.log(`apksigner:    ${apksigner}`);
    return;
  }

  console.log(`SDK: ${androidHome} · build-tools ${toolsVersions}`);

  const env = {
    ...process.env,
    ...(jdkHome ? { JAVA_HOME: jdkHome } : {}),
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    PATH: [jdkHome ? path.join(jdkHome, 'bin') : null, aapt2 ? path.dirname(aapt2) : null, process.env.PATH]
      .filter(Boolean)
      .join(path.delimiter),
  };

  if (options.build) {
    console.log('→ bun run --bun build:store');
    runInherit('bun', ['run', '--bun', 'build:store'], env, 'build:store');
    // `sync` (copy + update) y no `copy`: `android/capacitor-cordova-android-plugins/`
    // está en `android/.gitignore` y sólo la genera `update`, así que en un
    // checkout limpio Gradle fallaba en `capacitor.build.gradle:10` porque no
    // encontraba `cordova.variables.gradle`.
    console.log('→ capacitor sync android');
    runInherit('bun', [CAPACITOR_CLI, 'sync', 'android'], env, 'capacitor sync android');
    console.log('→ ./gradlew assembleRelease');
    // `--rerun-tasks` igual que en `build-apks.mjs`: sin eso Gradle puede dar la
    // tarea por actualizada aunque la web recién copiada tenga otra fecha, y
    // quedaría en disco un APK anterior a `dist/index.html`.
    runInherit(
      path.join(ROOT, 'android', 'gradlew'),
      ['assembleRelease', '--no-daemon', '--rerun-tasks'],
      env,
      'assembleRelease',
      path.join(ROOT, 'android')
    );
  }

  if (!fs.existsSync(APK)) {
    throw new Error(`No existe ${path.relative(ROOT, APK)}. Corré el script sin --no-build.`);
  }

  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  const expected = {
    packageName: EXPECTED_PACKAGE,
    versionName: pkg.version,
    versionCode: expectedVersionCode(pkg.version),
    minSdk: readGradleInt(VARIABLES_GRADLE, 'minSdkVersion'),
    targetSdk: readGradleInt(VARIABLES_GRADLE, 'targetSdkVersion'),
  };

  const badging = runCapture(aapt2, ['dump', 'badging', APK], env, 'aapt2 dump badging');
  const actual = {
    packageName: badging.match(/package: name='([^']+)'/)?.[1] ?? null,
    versionCode: badging.match(/versionCode='(\d+)'/)?.[1] ?? null,
    versionName: badging.match(/versionName='([^']+)'/)?.[1] ?? null,
    minSdk: badging.match(/minSdkVersion:'(\d+)'/)?.[1] ?? null,
    targetSdk: badging.match(/targetSdkVersion:'(\d+)'/)?.[1] ?? null,
  };

  const failures = [];
  const pass = (label, detail) => console.log(`✔ ${label}: ${detail}`);
  const fail = (label, detail) => {
    console.error(`✖ ${label}: ${detail}`);
    failures.push(label);
  };
  const checkEqual = (label, value, wanted) => {
    if (String(value) === String(wanted)) pass(label, String(value));
    else fail(label, `esperado ${wanted}, obtenido ${value}`);
  };

  checkEqual('paquete', actual.packageName, expected.packageName);
  checkEqual('versionCode', actual.versionCode, expected.versionCode);
  checkEqual('versionName', actual.versionName, expected.versionName);
  checkEqual('minSdkVersion', actual.minSdk, expected.minSdk);
  checkEqual('targetSdkVersion', actual.targetSdk, expected.targetSdk);

  const manifestTree = runCapture(
    aapt2,
    ['dump', 'xmltree', '--file', 'AndroidManifest.xml', APK],
    env,
    'aapt2 dump xmltree'
  );
  if (/debuggable/i.test(manifestTree)) fail('modo depurable', 'el manifiesto declara android:debuggable');
  else pass('modo depurable', 'ausente (release)');

  const signature = runCapture(apksigner, ['verify', '--verbose', '--print-certs', APK], env, 'apksigner verify');
  if (/Verified using v2 scheme \(APK Signature Scheme v2\): true/.test(signature)) pass('firma v2', 'válida');
  else fail('firma v2', 'no verificada');
  // apksigner cambió el prefijo según la versión de build-tools: la 36 imprime
  // «Signer #1 certificate SHA-256 digest» y la 37, «V2 Signer: certificate
  // SHA-256 digest». Se busca la parte que no cambia; exigir «certificate »
  // evita quedarse con la huella de la clave pública, que viene después.
  const digest =
    signature.match(/certificate SHA-256 digest:\s*([0-9a-f]{64})/i)?.[1]?.toUpperCase() ?? '';
  const expectedHex = EXPECTED_FINGERPRINT.replace(/:/g, '');
  if (digest === expectedHex) pass('huella del certificado', EXPECTED_FINGERPRINT);
  else fail('huella del certificado', `esperado ${EXPECTED_FINGERPRINT}, obtenido ${digest || 'sin huella'}`);

  const entries = listZipEntries(APK, env);
  if (entries.includes('assets/public/index.html')) pass('web empaquetada', 'assets/public/index.html presente');
  else fail('web empaquetada', 'falta assets/public/index.html');
  if (entries.includes('assets/capacitor.config.json')) pass('config nativa', 'assets/capacitor.config.json presente');
  else fail('config nativa', 'falta assets/capacitor.config.json');
  if (entries.some((entry) => entry.startsWith('lib/'))) {
    fail('APK universal', 'contiene librerías nativas: revisá si necesita splits por ABI');
  } else {
    pass('APK universal', 'sin librerías nativas, instala en cualquier dispositivo');
  }

  const apkStat = fs.statSync(APK);
  if (fs.existsSync(DIST_INDEX)) {
    const distStat = fs.statSync(DIST_INDEX);
    if (apkStat.mtimeMs >= distStat.mtimeMs) {
      pass('frescura', `APK ${new Date(apkStat.mtimeMs).toISOString()} >= dist ${new Date(distStat.mtimeMs).toISOString()}`);
    } else {
      fail('frescura', 'el APK es anterior a dist/index.html: recompilá sin --no-build');
    }
  } else {
    fail('frescura', 'no existe dist/index.html para comparar');
  }

  const bytes = fs.readFileSync(APK);
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');

  if (options.copy) {
    fs.mkdirSync(path.dirname(options.copy), { recursive: true });
    fs.copyFileSync(APK, options.copy);
    console.log(`→ copia: ${path.relative(ROOT, options.copy)}`);
  }

  console.log('\nAPK universal');
  console.log(`  ruta:    ${path.relative(ROOT, APK)}`);
  console.log(`  fecha:   ${new Date(apkStat.mtimeMs).toISOString()}`);
  console.log(`  tamaño:  ${formatBytes(apkStat.size)} (${apkStat.size} bytes)`);
  console.log(`  sha256:  ${hash}`);
  console.log(`  versión: ${expected.versionName} (${expected.versionCode})`);
  console.log(`  huella:  ${EXPECTED_FINGERPRINT}`);

  if (failures.length > 0) {
    console.error(`\n${failures.length} comprobación(es) fallida(s): ${failures.join(', ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('\n✔ APK universal compilado y validado.');
}

try {
  main();
} catch (error) {
  console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
