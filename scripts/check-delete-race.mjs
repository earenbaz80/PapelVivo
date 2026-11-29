#!/usr/bin/env bun
/**
 * La carrera entre guardar y borrar un libro.
 *
 *   bun scripts/check-delete-race.mjs
 *
 * Una relectura de la carpeta puede tener un `saveBookToIndexedDB` en vuelo
 * justo cuando la persona borra el cómic. Sin orden, el guardado gana y el libro
 * vuelve a IndexedDB apuntando a un directorio de páginas que ya se borró.
 *
 * Se ejercita el almacenamiento con IndexedDB en memoria: el guardado se pide,
 * el borrado se pide enseguida y después se mira qué quedó. También se comprueba
 * que el borrado no dependa de que el lector esté cerrado.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {installMemoryIndexedDb} from './memory-indexed-db.mjs';

globalThis.indexedDB = installMemoryIndexedDb();

const {
  deleteBookFromIndexedDB,
  loadBooksFromIndexedDB,
  saveBookToIndexedDB,
} = await import('../src/utils/bookStorage.ts');

const APP = fileURLToPath(new URL('../src/App.tsx', import.meta.url));
const STORAGE = fileURLToPath(new URL('../src/utils/bookStorage.ts', import.meta.url));

let failures = 0;
function check(label, condition, detail = '') {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else {
    failures += 1;
    console.error(`✖ ${line}`);
  }
}

const book = {
  id: 'book-0e82e086ea83',
  title: 'Cómic de prueba',
  author: 'Alguien',
  category: 'comic',
  totalPages: 1,
  chapters: [],
  comicPages: [
    {
      imageUrl: '/_capacitor_file_/data/user/0/com.papelvivo.app/files/library-books/book-0e82e086ea83/p-0001.jpg',
    },
  ],
};

const stored = async () =>
  (await loadBooksFromIndexedDB()).some((item) => item.id === book.id);

// 1. El guardado solo, para descartar que el almacén no esté funcionando.
{
  await saveBookToIndexedDB(book);
  check('almacén: guardar deja el libro', await stored());
  await deleteBookFromIndexedDB(book.id);
  check('almacén: borrar lo quita', !(await stored()));
}

// 2. La carrera: guardado pedido y borrado pedido enseguida, sin esperar.
{
  const saving = saveBookToIndexedDB(book);
  const deleting = deleteBookFromIndexedDB(book.id);
  await Promise.allSettled([saving, deleting]);
  check(
    'carrera: el guardado viejo no resucita el libro borrado',
    !(await stored()),
    'el registro no puede quedar apuntando a las páginas que ya no están'
  );
}

// 3. Volver a importar el mismo contenido después de borrarlo sí se guarda.
{
  await saveBookToIndexedDB(book);
  check('borrado: no bloquea un import posterior del mismo id', await stored());
  await deleteBookFromIndexedDB(book.id);
}

// 4. Un guardado que llega después del borrado no lo pisa.
{
  await saveBookToIndexedDB(book);
  await deleteBookFromIndexedDB(book.id);
  await saveBookToIndexedDB({...book, title: 'Otra vez'});
  const after = await loadBooksFromIndexedDB();
  check(
    'orden: el borrado manda sobre lo que estaba pedido antes',
    after.filter((item) => item.id === book.id).length === 1 &&
      after.find((item) => item.id === book.id)?.title === 'Otra vez'
  );
}

// 5. El código: registro antes que páginas, y sin mirar si el lector está abierto.
{
  const app = fs.readFileSync(APP, 'utf8');
  const storage = fs.readFileSync(STORAGE, 'utf8');
  check(
    'borrado: primero el registro y después el directorio de páginas',
    /await deleteBookFromIndexedDB\(bookId\);\n\s*if \(target\) await deleteNativeBookPages\(target\);/.test(
      app
    )
  );
  check(
    'borrado: no espera a que el lector se cierre',
    !/void deleteBookFromIndexedDB\(bookId\)/.test(app) &&
      !/deleteNativeBookPages[\s\S]{0,120}activeBookId/.test(app)
  );
  check(
    'escrituras: hay una cola y una generación por libro',
    /const writeQueues = new Map/.test(storage) &&
      /generations\.set\(bookId, generationOf\(bookId\) \+ 1\)/.test(storage)
  );
  check(
    'escrituras: el guardado vencido se descarta',
    /if \(generationOf\(book\.id\) !== issuedAt\) return;/.test(storage)
  );
}

if (failures > 0) {
  console.error(`\n${failures} comprobación(es) fallida(s).`);
  process.exit(1);
}
console.log('\nGuardar y borrar: una cola por libro, el borrado manda y no espera al lector.');
