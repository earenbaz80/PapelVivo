#!/usr/bin/env bun
/**
 * Pantalla de diagnóstico escondida: carpeta, índice, páginas en disco y último
 * resultado de importación.
 *
 *   bun scripts/check-diagnostics.mjs
 *
 * Lo que se comprueba:
 *
 *  1. el registro del último resultado sobrevive al guardado y descarta basura,
 *  2. el listado de páginas no confunde «no hay plugin» con «no hay carpetas»,
 *  3. la pantalla muestra lo que hay que ver: contentId, fallos del índice,
 *     directorios con dueño y el último resultado,
 *  4. se abre con siete toques en la versión y se puede cerrar,
 *  5. los textos están declarados una vez y traducidos a los seis idiomas.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadImportReport, saveImportReport} from '../src/utils/importReport.ts';
import {listNativePageDirs} from '../src/utils/libraryFolderNative.ts';

const DIAGNOSTICS = fileURLToPath(new URL('../src/components/DiagnosticsView.tsx', import.meta.url));
const ABOUT = fileURLToPath(new URL('../src/components/AboutModal.tsx', import.meta.url));
const LIBRARY = fileURLToPath(new URL('../src/components/LibraryView.tsx', import.meta.url));
const APP = fileURLToPath(new URL('../src/App.tsx', import.meta.url));
const TRANSLATIONS = fileURLToPath(new URL('../src/i18n/translations.ts', import.meta.url));

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

// 1. El último resultado se guarda y se lee igual.
{
  // En Bun puede no haber `localStorage`: el registro usa el mismo contrato.
  if (typeof globalThis.localStorage === 'undefined') {
    const store = new Map();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
        clear: () => store.clear(),
      },
    });
  }
  localStorage.clear();
  check('registro: sin nada importado todavía', loadImportReport() === null);

  saveImportReport({
    kind: 'folder',
    source: 'Books',
    imported: 2,
    unchanged: 17,
    failures: [{name: 'roto.pdf', path: 'pdfs/roto.pdf', reason: 'memory'}],
  });
  const saved = loadImportReport();
  check('registro: se guarda el resultado', saved?.source === 'Books' && saved?.imported === 2);
  check('registro: se guarda el motivo de cada fallo', saved?.failures[0]?.reason === 'memory');
  check('registro: lleva la hora', typeof saved?.at === 'number' && saved.at > 0);

  localStorage.setItem('papelvivo_import_report_v1', '{esto no es json');
  check('registro: un registro roto no rompe la pantalla', loadImportReport() === null);

  saveImportReport({kind: 'open-with', source: 'novela.epub', imported: 1, unchanged: 0, failures: []});
  check('registro: también guarda lo que llega de otra app', loadImportReport()?.kind === 'open-with');

  saveImportReport({kind: 'cualquiera', source: 'x', imported: 0, unchanged: 0, failures: []});
  check('registro: un tipo desconocido cae en carpeta', loadImportReport()?.kind === 'folder');
}

// 2. En la web no hay plugin: se distingue de un listado vacío.
{
  const dirs = await listNativePageDirs();
  check('páginas: sin plugin el listado es desconocido, no vacío', dirs === null);
}

// 3. La pantalla muestra lo que hace falta verificar en el teléfono.
{
  const view = fs.readFileSync(DIAGNOSTICS, 'utf8');
  check('pantalla: muestra el estado de la carpeta', /loadNativeLibraryFolder\(\)/.test(view));
  check(
    'pantalla: lista las entradas del índice con su contentId',
    /Object\.values\(loadFolderIndex\(\)\)/.test(view) && /contentId: \{entry\.contentId/.test(view)
  );
  check(
    'pantalla: muestra el motivo y los intentos de los fallos',
    /entry\.failure\.reason/.test(view) && /entry\.failure\.attempts/.test(view)
  );
  check(
    'pantalla: lista los directorios de páginas con su dueño',
    /listNativePageDirs\(\)/.test(view) && /nativePagesDirOf\(book\)/.test(view) && /diagnosticsPagesOrphan/.test(view)
  );
  check('pantalla: muestra el último resultado', /loadImportReport\(\)/.test(view));
  check('pantalla: se refresca al abrirse', /void refresh\(\);/.test(view));
}

// 4. Se abre con siete toques en la versión y se cierra.
{
  const about = fs.readFileSync(ABOUT, 'utf8');
  check(
    'acceso: siete toques en la versión',
    /const DIAGNOSTICS_TAPS = 7;/.test(about) && /count >= DIAGNOSTICS_TAPS/.test(about)
  );
  check(
    'acceso: toques lentos reinician el conteo',
    /TAP_WINDOW_MS/.test(about) && /now - taps\.current\.last <= TAP_WINDOW_MS/.test(about)
  );
  check('acceso: el modal avisa a la biblioteca', /onOpenDiagnostics\(\);/.test(about));

  const library = fs.readFileSync(LIBRARY, 'utf8');
  check(
    'acceso: la biblioteca abre la pantalla y le pasa los libros',
    /<DiagnosticsView[\s\S]{0,400}books=\{libraryBooks\}/.test(library)
  );
  check(
    'acceso: se puede cerrar',
    /onClose=\{\(\) => setDiagnosticsOpen\(false\)\}/.test(library)
  );
}

// 5. El último resultado se escribe en los dos caminos de importación.
{
  const library = fs.readFileSync(LIBRARY, 'utf8');
  check(
    'registro: la relectura de carpeta lo apunta',
    (library.match(/saveImportReport\(\{/g) ?? []).length === 2
  );
  const app = fs.readFileSync(APP, 'utf8');
  check(
    "registro: abrir desde otra app lo apunta",
    /kind: 'open-with'/.test(app)
  );
  check(
    'registro: un archivo que no se puede leer queda como fallo',
    /failures: book\s*\?\s*\[\]\s*:\s*\[\{name: opened\.name, path: opened\.path, reason: 'unknown'\}\]/.test(app)
  );
}

// 6. Textos: declarados una vez y presentes en los seis idiomas.
{
  const source = fs.readFileSync(TRANSLATIONS, 'utf8');
  const keys = [
    'diagnosticsTitle',
    'diagnosticsClose',
    'diagnosticsRefresh',
    'diagnosticsFolderTitle',
    'diagnosticsFolderNone',
    'diagnosticsIndexTitle',
    'diagnosticsIndexEmpty',
    'diagnosticsPagesTitle',
    'diagnosticsPagesEmpty',
    'diagnosticsPagesNativeOnly',
    'diagnosticsPagesOrphan',
    'diagnosticsLastImportTitle',
    'diagnosticsNoImport',
    'diagnosticsImported',
    'diagnosticsUnchanged',
    'diagnosticsFailures',
    'diagnosticsAttempts',
  ];
  for (const key of keys) {
    const uses = source.match(new RegExp(`\\b${key}:`, 'g')) ?? [];
    check(`textos: ${key} en los seis idiomas`, uses.length === 7, `${uses.length}`);
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nDiagnóstico oculto: carpeta, índice, páginas en disco y último resultado.');
