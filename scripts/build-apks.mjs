#!/usr/bin/env bun
/**
 * Genera `android/app/build/outputs/bundletool/papelvivo.apks` y lo valida.
 *
 *   bun scripts/build-apks.mjs
 *   bun scripts/build-apks.mjs --build
 *   bun scripts/build-apks.mjs --bundle=ruta/app.aab --output=ruta/app.apks
 *
 * Sin `--build` usa el AAB ya compilado. Con `--build` ejecuta primero
 * `bun run --bun cap:sync` y `./gradlew bundleRelease --rerun-tasks`.
 *
 * El script no pide contraseñas por terminal ni las imprime: lee
 * `android/keystore.properties`, las pasa a bundletool mediante archivos
 * temporales con permisos 600 y los borra al terminar.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEFAULT_AAB = path.join(ROOT, 'android/app/build/outputs/bundle/release/app-release.aab');
const DEFAULT_APKS = path.join(ROOT, 'android/app/build/outputs/bundletool/papelvivo.apks');
const KEYSTORE_PROPS = path.join(ROOT, 'android/keystore.properties');
const PACKAGE_JSON = path.join(ROOT, 'package.json');
const VARIABLES_GRADLE = path.join(ROOT, 'android/variables.gradle');

const EXPECTED_FINGERPRINT =
  '3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A';
// Matriz esperada del AAB actual. Si cambia la lista de idiomas o densidades,
// actualizá estos valores de forma deliberada junto con la matriz de splits.
const EXPECTED_SPLIT_COUNT = 83;
const EXPECTED_SPLITS_SHA256 = '9979565340a81adb447b139594c8650e8cdcd418a2d3d95f48c10026486f27ec';
const REQUIRED_SPLITS = [
  'base-master.apk',
  'base-master_2.apk',
  'base-en.apk',
  'base-es.apk',
  'base-xxhdpi.apk',
  'base-xxxhdpi.apk',
];

function usage() {
  console.log(`Uso: bun scripts/build-apks.mjs [opciones]

  --build                 Recompila la web de tienda y el AAB antes de generar el .apks.
  --bundle=<ruta>         AAB de entrada (por defecto ${path.relative(ROOT, DEFAULT_AAB)}).
  --output=<ruta>         .apks de salida (por defecto ${path.relative(ROOT, DEFAULT_APKS)}).
  -h, --help              Muestra esta ayuda.`);
}

function parseArgs(argv) {
  const options = { build: false, bundle: DEFAULT_AAB, output: DEFAULT_APKS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--build') {
      options.build = true;
    } else if (arg === '--bundle') {
      options.bundle = argv[++i];
      if (!options.bundle) throw new Error('--bundle requiere una ruta');
    } else if (arg.startsWith('--bundle=')) {
      options.bundle = arg.slice('--bundle='.length);
    } else if (arg === '--output') {
      options.output = argv[++i];
      if (!options.output) throw new Error('--output requiere una ruta');
    } else if (arg.startsWith('--output=')) {
      options.output = arg.slice('--output='.length);
    } else if (arg === '-h' || arg === '--help') {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Argumento desconocido: ${arg}`);
    }
  }
  options.bundle = path.resolve(ROOT, options.bundle);
  options.output = path.resolve(ROOT, options.output);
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

function runCapture(command, args, env, label) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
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
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} falló (exit ${result.status})`);
}

function readProperties(file) {
  const props = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const index = trimmed.indexOf('=');
    props[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
  }
  return props;
}

function readGradleInt(file, name) {
  const text = fs.readFileSync(file, 'utf8');
  const match = text.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`));
  if (!match) throw new Error(`No se encontró ${name} en ${path.relative(ROOT, file)}`);
  return Number.parseInt(match[1], 10);
}

function expectedVersionCode(version) {
  const parts = version
    .split('.')
    .map((part) => Number.parseInt(part.replace(/[^0-9].*$/, ''), 10) || 0);
  return parts[0] * 10000 + (parts[1] ?? 0) * 100 + (parts[2] ?? 0);
}

function getManifestAttribute(xml, name) {
  return xml.match(new RegExp(`android:${name}="([^"]+)"`))?.[1] ?? null;
}

function listZipEntries(zipPath, env) {
  let result = spawnSync('unzip', ['-Z1', zipPath], {
    encoding: 'utf8',
    env,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    result = spawnSync('jar', ['tf', zipPath], {
      encoding: 'utf8',
      env,
      maxBuffer: 64 * 1024 * 1024,
    });
  }
  if (result.error) throw new Error(`No se pudo leer ${zipPath}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`No se pudo leer ${zipPath} (exit ${result.status})`);
  }
  return result.stdout.split(/\r?\n/).filter(Boolean);
}

function extractZipEntry(zipPath, entry, destination, env) {
  const result = spawnSync('unzip', ['-p', zipPath, entry], {
    env,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) throw new Error(`No se pudo extraer ${entry}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`No se pudo extraer ${entry} (exit ${result.status})`);
  fs.writeFileSync(destination, result.stdout);
}

function certificateFromKeytool(keytool, aab, env) {
  const output = runCapture(
    keytool,
    ['-J-Duser.language=en', '-J-Duser.country=US', '-printcert', '-jarfile', aab],
    env,
    'keytool'
  );
  const line = output.split(/\r?\n/).find((entry) => /SHA256:/.test(entry));
  return line?.replace(/^.*SHA256:\s*/, '').trim().toUpperCase() ?? '';
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const jdkHome = findJdkHome();
  const java = jdkHome ? path.join(jdkHome, 'bin', 'java') : 'java';
  const keytool = jdkHome ? path.join(jdkHome, 'bin', 'keytool') : 'keytool';
  const jarsigner = jdkHome ? path.join(jdkHome, 'bin', 'jarsigner') : 'jarsigner';
  const androidHome = findAndroidHome();
  const aapt2 = findAndroidTool(androidHome, 'aapt2');
  const apksigner = findAndroidTool(androidHome, 'apksigner');
  const bundletool = process.env.BUNDLETOOL_JAR
    ? path.resolve(ROOT, process.env.BUNDLETOOL_JAR)
    : path.join(ROOT, '.tools/bundletool-all-1.18.3.jar');

  const env = {
    ...process.env,
    ...(jdkHome ? { JAVA_HOME: jdkHome } : {}),
    ...(androidHome ? { ANDROID_HOME: androidHome, ANDROID_SDK_ROOT: androidHome } : {}),
    PATH: [
      jdkHome ? path.join(jdkHome, 'bin') : null,
      androidHome ? path.join(androidHome, 'platform-tools') : null,
      aapt2 ? path.dirname(aapt2) : null,
      process.env.PATH,
    ]
      .filter(Boolean)
      .join(path.delimiter),
  };

  if (!fs.existsSync(bundletool)) throw new Error(`No se encontró bundletool: ${bundletool}`);
  if (!fs.existsSync(KEYSTORE_PROPS)) throw new Error(`No se encontró ${KEYSTORE_PROPS}`);

  if (options.build) {
    console.log('→ bun run --bun cap:sync');
    runInherit('bun', ['run', '--bun', 'cap:sync'], env, 'cap:sync');
    console.log('→ ./gradlew bundleRelease --rerun-tasks');
    runInherit(
      path.join(ROOT, 'android', 'gradlew'),
      ['bundleRelease', '--no-daemon', '--rerun-tasks'],
      env,
      'bundleRelease',
      path.join(ROOT, 'android')
    );
  }

  if (!fs.existsSync(options.bundle)) {
    throw new Error(`No existe el AAB ${options.bundle}. Usá --build o compilá bundleRelease primero.`);
  }

  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  const expected = {
    packageName: 'com.papelvivo.app',
    versionName: pkg.version,
    versionCode: expectedVersionCode(pkg.version),
    minSdk: readGradleInt(VARIABLES_GRADLE, 'minSdkVersion'),
    targetSdk: readGradleInt(VARIABLES_GRADLE, 'targetSdkVersion'),
  };
  const manifestXml = runCapture(
    java,
    ['-jar', bundletool, 'dump', 'manifest', `--bundle=${options.bundle}`],
    env,
    'bundletool dump manifest'
  );
  const manifest = {
    packageName: manifestXml.match(/package="([^"]+)"/)?.[1] ?? null,
    versionCode: getManifestAttribute(manifestXml, 'versionCode'),
    versionName: getManifestAttribute(manifestXml, 'versionName'),
    minSdk: getManifestAttribute(manifestXml, 'minSdkVersion'),
    targetSdk: getManifestAttribute(manifestXml, 'targetSdkVersion'),
  };

  const props = readProperties(KEYSTORE_PROPS);
  for (const key of ['storeFile', 'storePassword', 'keyAlias', 'keyPassword']) {
    if (!props[key]) throw new Error(`Falta ${key} en android/keystore.properties`);
  }
  const storeFile = path.isAbsolute(props.storeFile)
    ? props.storeFile
    : path.join(ROOT, 'android', props.storeFile);
  if (!fs.existsSync(storeFile)) throw new Error(`No existe el keystore ${storeFile}`);

  fs.mkdirSync(path.dirname(options.output), { recursive: true });
  const passwordDir = fs.mkdtempSync(path.join(os.tmpdir(), 'papelvivo-apks-'));
  try {
    fs.chmodSync(passwordDir, 0o700);
    fs.writeFileSync(path.join(passwordDir, 'ks.pass'), `${props.storePassword}\n`, { mode: 0o600 });
    fs.writeFileSync(path.join(passwordDir, 'key.pass'), `${props.keyPassword}\n`, { mode: 0o600 });
    console.log(`→ bundletool build-apks: ${path.relative(ROOT, options.output)}`);
    const bundletoolArgs = [
      '-jar',
      bundletool,
      'build-apks',
      `--bundle=${options.bundle}`,
      `--output=${options.output}`,
      `--ks=${storeFile}`,
      `--ks-key-alias=${props.keyAlias}`,
      `--ks-pass=file:${path.join(passwordDir, 'ks.pass')}`,
      `--key-pass=file:${path.join(passwordDir, 'key.pass')}`,
      '--mode=default',
      '--overwrite',
    ];
    if (aapt2) bundletoolArgs.push(`--aapt2=${aapt2}`);
    runInherit(java, bundletoolArgs, env, 'bundletool build-apks');
  } finally {
    fs.rmSync(passwordDir, { recursive: true, force: true });
  }

  const failures = [];
  const pass = (label, detail) => console.log(`✔ ${label}: ${detail}`);
  const fail = (label, detail) => {
    console.error(`✖ ${label}: ${detail}`);
    failures.push(label);
  };
  const checkEqual = (label, actual, wanted) => {
    if (String(actual) === String(wanted)) pass(label, String(actual));
    else fail(label, `esperado ${wanted}, obtenido ${actual}`);
  };

  checkEqual('paquete', manifest.packageName, expected.packageName);
  checkEqual('versionCode', manifest.versionCode, expected.versionCode);
  checkEqual('versionName', manifest.versionName, expected.versionName);
  checkEqual('minSdkVersion', manifest.minSdk, expected.minSdk);
  checkEqual('targetSdkVersion', manifest.targetSdk, expected.targetSdk);

  const actualFingerprint = certificateFromKeytool(keytool, options.bundle, env);
  checkEqual('huella del AAB', actualFingerprint, EXPECTED_FINGERPRINT);
  runCapture(jarsigner, ['-verify', options.bundle], env, 'jarsigner');
  pass('firma JAR del AAB', 'válida');

  const entries = listZipEntries(options.output, env);
  const splits = entries
    .filter((entry) => entry.startsWith('splits/') && entry.endsWith('.apk'))
    .map((entry) => path.basename(entry))
    .sort();
  const splitHash = crypto.createHash('sha256').update(splits.join('\n')).digest('hex');
  checkEqual('cantidad de splits', splits.length, EXPECTED_SPLIT_COUNT);
  if (splitHash === EXPECTED_SPLITS_SHA256) {
    pass('matriz de splits', EXPECTED_SPLITS_SHA256);
  } else {
    fail('matriz de splits', `esperado ${EXPECTED_SPLITS_SHA256}, obtenido ${splitHash}`);
  }
  if (entries.includes('toc.pb')) pass('toc.pb', 'presente');
  else fail('toc.pb', 'ausente');
  for (const required of REQUIRED_SPLITS) {
    if (splits.includes(required)) pass(`split ${required}`, 'presente');
    else fail(`split ${required}`, 'ausente');
  }

  if (!apksigner) {
    fail('firma de splits', 'no se encontró apksigner en Android SDK build-tools');
  } else {
    const splitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'papelvivo-split-'));
    const expectedHex = EXPECTED_FINGERPRINT.replace(/:/g, '').toLowerCase();
    let verified = 0;
    let bad = 0;
    try {
      for (const split of splits) {
        const target = path.join(splitDir, split);
        extractZipEntry(options.output, `splits/${split}`, target, env);
        const output = runCapture(apksigner, ['verify', '--print-certs', target], env, `apksigner ${split}`);
        // Igual que en `build-apk.mjs`: build-tools 36 dice «Signer #1
        // certificate SHA-256 digest» y la 37, «V2 Signer: certificate SHA-256
        // digest». Se busca la parte común y se exige la huella completa.
        const digest = output.match(/certificate SHA-256 digest:\s*([0-9a-f]{64})/i)?.[1]?.toLowerCase();
        verified += 1;
        if (digest !== expectedHex) {
          bad += 1;
          console.error(`✖ firma ${split}: ${digest ?? 'sin huella'}`);
        }
      }
    } finally {
      fs.rmSync(splitDir, { recursive: true, force: true });
    }
    if (bad === 0) pass('firma de splits', `${verified}/${splits.length} con la huella documentada`);
    else fail('firma de splits', `${bad} de ${verified} no coinciden`);
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} comprobación(es) fallida(s).`);
    process.exitCode = 1;
    return;
  }
  console.log(`\n✔ .apks generado y validado: ${path.relative(ROOT, options.output)}`);
  console.log(`  splits: ${splits.length}`);
  console.log(`  huella: ${EXPECTED_FINGERPRINT}`);
}

try {
  main();
} catch (error) {
  console.error(`✖ ${error.message}`);
  process.exitCode = 1;
}
