#!/usr/bin/env bun
/**
 * Comprueba el gesto de volver del teléfono.
 *
 *   bun scripts/check-phone-gestures.mjs
 *
 * El gesto llega por `@capacitor/app`; sin manejador la app se cierra desde
 * cualquier pantalla. Aquí se fija el reparto real: primero el diálogo abierto,
 * después lo que esté encima de la página del lector (nota, selección,
 * diccionario, paneles) y, recién sin nada abierto, la vuelta a la biblioteca;
 * sin nadie que lo atienda, la app se va a segundo plano.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {pushBackHandler, runBackHandlers} from '../src/utils/backGesture.ts';
import {readerBackAction} from '../src/utils/readerBack.ts';
import {SHELF_SECTION, leavesSection} from '../src/utils/libraryBack.ts';

const read = (path) => fs.readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const backGesture = read('../src/utils/backGesture.ts');
const androidBack = read('../src/hooks/useAndroidBack.ts');
const app = read('../src/App.tsx');
const reader = read('../src/components/ReaderView.tsx');
const library = read('../src/components/LibraryView.tsx');
const pkg = JSON.parse(read('../package.json'));

let failures = 0;
function check(label, condition) {
  if (condition) console.log(`✔ ${label}`);
  else {
    failures += 1;
    console.log(`✖ ${label}`);
  }
}

// Pila: lo último montado atiende primero y corta el gesto.
const order = [];
const removeTop = pushBackHandler(() => {
  order.push('abajo');
  return false;
});
const removeDialog = pushBackHandler(() => {
  order.push('arriba');
  return true;
});
check('pila: atiende primero lo que montó último', runBackHandlers() === true && order.join('>') === 'arriba');

order.length = 0;
removeDialog();
check('pila: al desmontar, el gesto pasa al de abajo', runBackHandlers() === false && order.join('>') === 'abajo');

removeTop();
check('pila: sin manejadores nadie toma el gesto', runBackHandlers() === false);

// Un manejador que no cierra nada deja seguir al de abajo.
let reached = false;
const removeDead = pushBackHandler(() => false);
const removeLive = pushBackHandler(() => {
  reached = true;
  return true;
});
check('pila: un "no" arriba no frena al de abajo', runBackHandlers() === true && reached);
removeLive();
removeDead();

// Escalera del lector: la decide `readerBackAction`, la misma que corre en la app.
const ladder = {highlightPopover: true, selectionMenu: true, dictionary: true, panel: true};
const closed = [];
for (;;) {
  const action = readerBackAction(ladder);
  if (action === 'leave-reader') break;
  closed.push(action);
  if (action === 'close-highlight') ladder.highlightPopover = false;
  else if (action === 'close-selection') ladder.selectionMenu = false;
  else if (action === 'close-dictionary') ladder.dictionary = false;
  else if (action === 'close-panels') ladder.panel = false;
}
check(
  'lector: cierra la nota, la selección, el diccionario y los paneles, en ese orden',
  closed.join('>') === 'close-highlight>close-selection>close-dictionary>close-panels'
);
check('lector: recién sin nada abierto queda salir', readerBackAction(ladder) === 'leave-reader');

// Composición real: el lector monta un solo manejador y, mientras está en
// pantalla, App no monta el suyo (sólo lo hace en la pantalla de espera). Con la
// hoja abierta el gesto la cierra; sin nada abierto, vuelve a la biblioteca.
let overlays = {highlightPopover: false, selectionMenu: false, dictionary: false, panel: true};
const visited = [];
const removeReader = pushBackHandler(() => {
  const action = readerBackAction(overlays);
  if (action === 'leave-reader') {
    visited.push('biblioteca');
    return true;
  }
  if (action === 'close-panels') overlays = {...overlays, panel: false};
  visited.push(action);
  return true;
});
check(
  'lector: con la hoja abierta, el gesto la cierra y no sale a la biblioteca',
  runBackHandlers() === true && overlays.panel === false && visited.join('>') === 'close-panels'
);
check(
  'lector: sin nada abierto, el gesto vuelve a la biblioteca',
  runBackHandlers() === true && visited.join('>') === 'close-panels>biblioteca'
);
removeReader();
check(
  'lector: al desmontarse, el manejador ya no queda colgado',
  runBackHandlers() === false && visited.join('>') === 'close-panels>biblioteca'
);

// Biblioteca: catálogo, estadísticas, ajustes y «todos» se abren encima de la
// estantería, así que el gesto vuelve a ella en vez de mandar la app a segundo
// plano; en la estantería el gesto sigue su curso.
check(
  'biblioteca: las secciones vuelven a la estantería',
  ['catalog', 'stats', 'settings', 'all'].every((section) => leavesSection(section)) &&
    SHELF_SECTION === 'home'
);
check('biblioteca: en la estantería el gesto no se queda ahí', leavesSection(SHELF_SECTION) === false);

// Composición real: el manejador que monta `LibraryView`.
let section = 'stats';
const removeLibrary = pushBackHandler(() => {
  if (!leavesSection(section)) return false;
  section = SHELF_SECTION;
  return true;
});
check(
  'biblioteca: desde una sección el gesto vuelve a la estantería',
  runBackHandlers() === true && section === 'home'
);
check(
  'biblioteca: desde la estantería nadie toma el gesto',
  runBackHandlers() === false && section === 'home'
);
removeLibrary();
check(
  'biblioteca: al desmontarse, el manejador ya no queda colgado',
  runBackHandlers() === false && section === 'home'
);

// Diálogos: se cierran con el mismo Escape que ya usaban.
check(
  'diálogos: el gesto usa Escape sobre el diálogo abierto',
  /getElementById\('modal-root'\)/.test(backGesture) &&
    /new KeyboardEvent\('keydown', \{ key: 'Escape'/.test(backGesture)
);

// Escucha del plugin y orden de decisiones.
check('android: escucha el gesto del teléfono', /addListener\('backButton'/.test(androidBack));
check(
  'android: primero el diálogo, después la pila, después segundo plano',
  /if \(closeOpenDialog\(\)\) return;/.test(androidBack) &&
    /if \(runBackHandlers\(\)\) return;/.test(androidBack) &&
    /App\.minimizeApp\(\)/.test(androidBack)
);
check('android: sólo en el teléfono', /Capacitor\.isNativePlatform\(\)/.test(androidBack));

// Quién registra el gesto. App no puede registrar el del lector mientras
// `ReaderView` está montado: los efectos del hijo corren antes que los del padre
// y el manejador de App quedaría por encima, saliendo a la biblioteca con la
// hoja todavía abierta.
const appHandlers = app.match(/useBackHandler\(/g) ?? [];
check(
  'app: el gesto del lector ya no se registra desde App',
  appHandlers.length === 2 && /activeBookId !== null && !activeBook\);/.test(app)
);
check(
  'app: App sólo atiende la política y la pantalla de espera del lector',
  /closePrivacyRoute\(\);/.test(app) && /privacyOpen\);/.test(app) && /setActiveBookId\(null\);/.test(app)
);
check(
  'lector: el gesto se atiende desde ReaderView',
  (reader.match(/useBackHandler\(/g) ?? []).length === 1 &&
    /useBackHandler\(\(\) => \{[\s\S]{0,120}if \(closeReaderOverlays\(\)\) return true;[\s\S]{0,120}onBackToLibrary\(\);/.test(reader)
);
check(
  'lector: la escalera sale de `readerBackAction`',
  /closeReaderOverlays = useCallback/.test(reader) &&
    /const action = readerBackAction\(\{/.test(reader) &&
    /case|action === 'close-highlight'/.test(reader)
);
check(
  'biblioteca: LibraryView atiende el gesto desde la sección abierta',
  /useBackHandler\(\(\) => \{[\s\S]{0,120}if \(!leavesSection\(activeSection\)\) return false;[\s\S]{0,120}selectSectionWithHaptic\(SHELF_SECTION\);/.test(
    library
  )
);
// La hoja del libro se abre por encima de la sección: el gesto la cierra a ella
// antes de mover la pestaña, así que necesita su propio manejador.
check(
  'biblioteca: el detalle del libro se cierra con el gesto antes que la sección',
  /useBackHandler\(\(\) => \{\s*setBookSheetId\(null\);\s*return true;\s*\}, bookSheetId !== null\);/.test(
    library
  )
);
check('dependencia: @capacitor/app instalado', Boolean(pkg.dependencies?.['@capacitor/app']));

if (failures > 0) {
  console.log(`\n${failures} comprobación(es) fallida(s).`);
  process.exit(1);
}
console.log('\nTodo en orden: el gesto cierra lo de arriba primero y no mata la app.');
