#!/usr/bin/env bun
/**
 * Comprueba el respaldo automático en una carpeta elegida.
 *
 *   bun scripts/check-auto-backup.mjs
 *
 * Lo que cubre:
 *
 *  1. la rotación se queda con los `keep` respaldos más nuevos e ignora lo que
 *     no es un respaldo (nombres con fecha y hora: ordenar como texto es
 *     ordenar en el tiempo);
 *  2. la frecuencia: no corre antes de las 20 h ni aunque el intento anterior
 *     haya fallado, y no corre sin carpeta o apagado;
 *  3. los ajustes se guardan y se leen sin romperse con un JSON inválido;
 *  4. el cableado: plugin nativo con permiso de escritura, puente sólo para
 *     Android, exportación de sólo datos, aviso del sistema en el fallo, el
 *     disparo al abrir la biblioteca y el bloque en la pantalla;
 *  5. los textos, en los seis idiomas.
 *
 * La escritura real en la carpeta se prueba en el teléfono: acá no hay SAF.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const source = (path) => fs.readFileSync(`${ROOT}${path}`, 'utf8');

// `localStorage` en memoria, antes de importar el módulo que lo usa.
const memoria = new Map();
globalThis.localStorage = {
  getItem: (key) => (memoria.has(key) ? memoria.get(key) : null),
  setItem: (key, value) => {
    memoria.set(key, String(value));
  },
  removeItem: (key) => {
    memoria.delete(key);
  },
};

const {
  AUTO_BACKUP_INTERVAL_MS,
  AUTO_BACKUP_KEEP,
  autoBackupDue,
  autoBackupFileName,
  defaultAutoBackupSettings,
  filesToDelete,
  loadAutoBackupSettings,
  saveAutoBackupSettings,
} = await import('../src/utils/autoBackup.ts');

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const AUTO_SOURCE = source('src/utils/autoBackup.ts');
const NATIVE_SOURCE = source('src/utils/backupFolderNative.ts');
const PLUGIN_SOURCE = source('android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java');
const APP_SOURCE = source('src/App.tsx');
const LIBRARY_SOURCE = source('src/components/LibraryView.tsx');
const MANIFEST_SOURCE = source('android/app/src/main/AndroidManifest.xml');
const TRANSLATIONS_SOURCE = source('src/i18n/translations.ts');

// --- 1. Rotación -----------------------------------------------------------

const nuestros = [
  'papelvivo-respaldo-20261125-090000.pvbackup',
  'papelvivo-respaldo-20261124-090000.pvbackup',
  'papelvivo-respaldo-20261123-090000.pvbackup',
  'papelvivo-respaldo-20261129-090000.pvbackup',
  'papelvivo-respaldo-20261126-090000.pvbackup',
  'papelvivo-respaldo-20261127-090000.pvbackup',
].map((name) => ({ name }));

check(
  'la rotación conserva los últimos y borra los viejos',
  filesToDelete(nuestros, 3).join(',') ===
    'papelvivo-respaldo-20261123-090000.pvbackup,papelvivo-respaldo-20261124-090000.pvbackup,papelvivo-respaldo-20261125-090000.pvbackup',
  filesToDelete(nuestros, 3).join(',')
);
check('con menos archivos que el tope no borra nada', filesToDelete(nuestros, 10).length === 0);
check(
  'el tope nunca baja de uno',
  filesToDelete(nuestros, 0).length === nuestros.length - 1,
  `${filesToDelete(nuestros, 0).length}`
);
check(
  'lo que no es un respaldo no se toca',
  filesToDelete([...nuestros, { name: 'notas.txt' }, { name: 'otro.pvbackup' }], 2).every((name) =>
    nuestros.some((file) => file.name === name)
  )
);

// --- 2. Nombres y frecuencia ----------------------------------------------

const nombre = autoBackupFileName(new Date(2026, 10, 29, 15, 45, 7));
check('el nombre lleva fecha y hora', nombre === 'papelvivo-respaldo-20261129-154507.pvbackup', nombre);
check(
  'dos respaldos del mismo día no se pisan',
  autoBackupFileName(new Date(2026, 10, 29, 15, 45, 8)) !== nombre
);

const ahora = 1_700_000_000_000;
const base = { ...defaultAutoBackupSettings(), enabled: true, folder: { uri: 'content://tree/a', name: 'Respaldos' } };
check(
  'no corre antes de que pase el intervalo',
  autoBackupDue({ ...base, lastRunAt: ahora - 1000 }, ahora) === false
);
check(
  'pasado el intervalo corre',
  autoBackupDue({ ...base, lastRunAt: ahora - AUTO_BACKUP_INTERVAL_MS - 1 }, ahora) === true
);
check(
  'un intento fallido reciente también frena',
  autoBackupDue({ ...base, lastAttemptAt: ahora - 1000 }, ahora) === false
);
check('apagado no corre', autoBackupDue({ ...base, enabled: false }, ahora) === false);
check('sin carpeta no hay respaldo', autoBackupDue({ ...base, folder: null }, ahora) === false);

// --- 3. Ajustes ------------------------------------------------------------

const inicial = loadAutoBackupSettings();
check('por defecto está apagado y sin carpeta', inicial.enabled === false && inicial.folder === null);
check('por defecto conserva cinco', inicial.keep === AUTO_BACKUP_KEEP, String(inicial.keep));

const guardado = saveAutoBackupSettings({
  enabled: true,
  folder: { uri: 'content://tree/respaldos', name: 'Respaldos' },
  lastRunAt: ahora,
});
const releido = loadAutoBackupSettings();
check(
  'se guarda la carpeta y encendido',
  releido.enabled === true && releido.folder?.name === 'Respaldos' && guardado.lastRunAt === ahora
);

saveAutoBackupSettings({ keep: 0 });
check('un tope inválido vuelve al de fábrica', loadAutoBackupSettings().keep === AUTO_BACKUP_KEEP);
saveAutoBackupSettings({ lastError: 'sin permiso escribiendo' });
const conFallo = loadAutoBackupSettings();
check(
  'el fallo queda guardado sin perder la carpeta',
  conFallo.lastError === 'sin permiso escribiendo' && conFallo.folder?.uri === 'content://tree/respaldos'
);

memoria.set('papelvivo_auto_backup_v1', '{esto no es json');
const roto = loadAutoBackupSettings();
check('un ajuste roto no rompe la app', roto.enabled === false && roto.folder === null);
memoria.clear();

// --- 4. Cableado -----------------------------------------------------------

check(
  'plugin: elige carpeta con permiso de escritura',
  /public void pickBackupFolder\(PluginCall call\)/.test(PLUGIN_SOURCE) &&
    /FLAG_GRANT_WRITE_URI_PERMISSION/.test(PLUGIN_SOURCE) &&
    /takePersistableUriPermission/.test(PLUGIN_SOURCE)
);
check(
  'plugin: escribe el archivo en la carpeta',
  /public void writeBackupFile\(PluginCall call\)/.test(PLUGIN_SOURCE) &&
    /DocumentsContract\.createDocument\(/.test(PLUGIN_SOURCE) &&
    /openOutputStream\(file, "wt"\)/.test(PLUGIN_SOURCE)
);
check(
  'plugin: lista y borra para rotar',
  /public void listBackupFiles\(PluginCall call\)/.test(PLUGIN_SOURCE) &&
    /public void deleteBackupFiles\(PluginCall call\)/.test(PLUGIN_SOURCE) &&
    /DocumentsContract\.deleteDocument\(/.test(PLUGIN_SOURCE)
);
check(
  'plugin: avisa con una notificación cuando falla',
  /public void notifyBackupFailure\(PluginCall call\)/.test(PLUGIN_SOURCE) &&
    /NotificationChannel/.test(PLUGIN_SOURCE) &&
    /manager\.notify\(BACKUP_NOTIFICATION_ID/.test(PLUGIN_SOURCE)
);
check(
  'puente: habla con el plugin LibraryFolder',
  /registerPlugin<BackupFolderPlugin>\('LibraryFolder'\)/.test(NATIVE_SOURCE)
);
check(
  'puente: sólo en la app de Android',
  /isNativePlatform\(\)\s*&&\s*Capacitor\.getPlatform\(\)\s*===\s*'android'/.test(NATIVE_SOURCE)
);
check(
  'respaldo: exporta sólo datos, sin libros',
  /exportBackup\(state, \{ includeBooks: false \}\)/.test(AUTO_SOURCE)
);
check(
  'respaldo: rota con el tope guardado',
  /filesToDelete\(await listBackupFiles\(settings\.folder\.uri\), settings\.keep\)/.test(AUTO_SOURCE) &&
    /deleteBackupFiles\(settings\.folder\.uri, doomed\)/.test(AUTO_SOURCE)
);
check(
  'respaldo: guarda el motivo del fallo',
  /saveAutoBackupSettings\(\{ lastAttemptAt: now, lastError: reason \}\)/.test(AUTO_SOURCE)
);
check(
  'respaldo: avisa al sistema en el fallo',
  /notifyBackupFailure\(options\.notify\.title, options\.notify\.body\(reason\)\)/.test(AUTO_SOURCE)
);
check(
  'app: lo corre al abrir la biblioteca',
  /if \(!libraryHydrated\) return;\s*\n\s*void runAutoBackup\(backupStateRef\.current/.test(APP_SOURCE)
);
check(
  'app: lo repite a pedido desde la pantalla',
  /runAutoBackup\(backupState, \{ force: true/.test(APP_SOURCE)
);
check(
  'pantalla: elige carpeta, enciende y respalda a mano',
  /pickBackupFolder\(\)/.test(LIBRARY_SOURCE) &&
    /onRunAutoBackup/.test(LIBRARY_SOURCE) &&
    /ui\.autoBackupNow/.test(LIBRARY_SOURCE)
);
check(
  'manifest: pide permiso de notificaciones',
  /android\.permission\.POST_NOTIFICATIONS/.test(MANIFEST_SOURCE)
);

// --- 5. Textos -------------------------------------------------------------

const KEYS = [
  'autoBackupTitle',
  'autoBackupBody',
  'autoBackupEnable',
  'autoBackupChoose',
  'autoBackupKeep',
  'autoBackupLastRun',
  'autoBackupFailed',
  'autoBackupNow',
  'autoBackupNativeOnly',
];
for (const key of KEYS) {
  const count = (TRANSLATIONS_SOURCE.match(new RegExp(`${key}:`, 'g')) ?? []).length;
  check(`textos: ${key} en los seis idiomas`, count === 7, `${count}`);
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nRespaldo automático: rotación, frecuencia, ajustes, aviso del sistema y cableado.');
