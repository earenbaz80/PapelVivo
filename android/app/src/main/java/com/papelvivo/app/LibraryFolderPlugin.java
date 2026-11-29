package com.papelvivo.app;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Parcelable;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import android.content.res.AssetFileDescriptor;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.UUID;
import java.util.Arrays;
import java.util.Locale;

/**
 * Selector de carpetas y libros para la biblioteca.
 *
 * La versión web usa File System Access; el WebView de Android no lo tiene, así
 * que aquí se habla con el Storage Access Framework del sistema: el usuario
 * elige una carpeta, se guarda el permiso de lectura para las próximas veces y
 * la app recorre el árbol para leer los libros compatibles.
 *
 * No pide permisos de almacenamiento: el acceso lo concede el propio selector.
 *
 * El libro no viaja por el puente: se copia a la caché de la app y la web lo
 * lee con `Capacitor.convertFileSrc`. Un cómic de decenas de MB en base64
 * habría ocupado más que el propio archivo en memoria del WebView.
 */
@CapacitorPlugin(name = "LibraryFolder")
public class LibraryFolderPlugin extends Plugin {

    private static final String[] BOOK_EXTENSIONS = {".epub", ".cbz", ".fb2", ".pdf", ".txt", ".md"};
    private static final int MAX_FILES = 250;
    private static final int MAX_DEPTH = 6;
    private static final String CACHE_DIR = "library-import";
    /**
     * Páginas de cómic descomprimidas. Va en `filesDir` y no en la caché: el
     * sistema puede vaciar `cacheDir` y el libro quedaría con las páginas en
     * blanco. Un subdirectorio por libro permite borrarlo entero.
     */
    private static final String BOOKS_DIR = "library-books";
    /** Mismos techos que el importador web (`EPUB_LIMITS`). */
    private static final long MAX_PAGE_BYTES = 60L * 1024 * 1024;
    private static final long MAX_TOTAL_BYTES = 500L * 1024 * 1024;
    private static final int MAX_PAGES = 5000;
    /** Bloque del respaldo: 1 MB en base64 son ~1,4 MB de cadena, sin riesgo. */
    private static final int CHUNK_BYTES = 1024 * 1024;
    /** Ventana de bytes en cada extremo para identificar un libro por contenido. */
    private static final int FINGERPRINT_WINDOW = 64 * 1024;

    /** Abre el selector de carpetas del sistema con permiso de lectura persistente. */
    @PluginMethod
    public void pickDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "directoryPicked"));
    }

    @ActivityCallback
    private void directoryPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri tree = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (tree == null) {
            call.resolve(canceled());
            return;
        }
        try {
            getContext()
                .getContentResolver()
                .takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // Sin permiso persistente la carpeta se puede leer igualmente ahora;
            // al reiniciar habrá que volver a elegirla.
        }
        JSObject folder = new JSObject();
        folder.put("uri", tree.toString());
        folder.put("name", displayName(tree));
        call.resolve(folder);
    }

    /** Recorre la carpeta y devuelve los libros compatibles que contiene. */
    @PluginMethod
    public void listBooks(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null || uri.isEmpty()) {
            call.reject("Falta la carpeta", "EMPTY_URI");
            return;
        }
        Uri tree = Uri.parse(uri);
        JSArray books = new JSArray();
        try {
            walk(tree, DocumentsContract.getTreeDocumentId(tree), "", 0, books);
        } catch (Exception error) {
            call.reject("No se pudo leer la carpeta", "LIST_FAILED", error);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("books", books);
        call.resolve(ret);
    }

    /**
     * Deja elegir varios libros sueltos desde cualquier parte del dispositivo.
     * Sin filtro de tipo: los .cbz o .fb2 suelen llegar como binario genérico y
     * el selector los escondería. La extensión se comprueba al leerlos.
     */
    @PluginMethod
    public void pickBooks(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "booksPicked"));
    }

    @ActivityCallback
    private void booksPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.resolve(canceled());
            return;
        }
        JSArray books = new JSArray();
        try {
            android.content.ClipData clip = data.getClipData();
            if (clip != null) {
                for (int index = 0; index < clip.getItemCount() && books.length() < MAX_FILES; index++) {
                    addBook(clip.getItemAt(index).getUri(), books);
                }
            } else if (data.getData() != null) {
                addBook(data.getData(), books);
            }
        } catch (Exception error) {
            call.reject("No se pudieron leer los archivos", "PICK_FAILED", error);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("books", books);
        call.resolve(ret);
    }

    /**
     * Copia el libro a la caché de la app y devuelve su ruta. La web lo lee de
     * ahí con `convertFileSrc`: el contenido nunca pasa por el puente.
     */
    @PluginMethod
    public void copyToCache(PluginCall call) {
        String uriString = call.getString("uri");
        if (uriString == null || uriString.isEmpty()) {
            call.reject("Falta el archivo", "EMPTY_URI");
            return;
        }
        Uri uri = Uri.parse(uriString);
        ContentResolver resolver = getContext().getContentResolver();
        String name = displayName(uri);
        String relativePath = call.getString("relativePath");
        if (relativePath == null || relativePath.isEmpty()) relativePath = name;
        File directory = new File(getContext().getCacheDir(), CACHE_DIR);
        if (!directory.mkdirs() && !directory.isDirectory()) {
            call.reject("No se pudo preparar la caché", "CACHE_FAILED");
            return;
        }
        // Sólo se tiran las copias que quedaron de lecturas que nunca cerraron.
        pruneStaleCopies(directory);
        // La ruta relativa separa los homónimos y el sufijo separa dos copias
        // del mismo libro: si dos pasadas importan a la vez, cada una escribe
        // su archivo en lugar de truncar el de la otra mientras se lee.
        String unique = UUID.randomUUID().toString().substring(0, 8);
        File target = new File(
            directory,
            unique + "_" + safeFileName(relativePath.replace('/', '_'))
        );

        // Sin tope por libro: se copia en bloques a disco, así que el archivo no
        // se carga entero en memoria acá.
        try (
            InputStream input = resolver.openInputStream(uri);
            OutputStream output = new FileOutputStream(target)
        ) {
            if (input == null) {
                target.delete();
                call.reject("No se pudo abrir el archivo", "OPEN_FAILED");
                return;
            }
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
        } catch (SecurityException error) {
            // El permiso se revocó o el proveedor lo niega: motivo distinto de
            // un archivo ilegible, y la persona puede volver a concederlo.
            target.delete();
            call.reject("Sin permiso para leer el archivo", "NO_PERMISSION", error);
            return;
        } catch (Exception error) {
            target.delete();
            call.reject("No se pudo copiar el archivo", "COPY_FAILED", error);
            return;
        }

        JSObject ret = new JSObject();
        ret.put("path", target.getAbsolutePath());
        ret.put("relativePath", relativePath);
        call.resolve(ret);
    }

    /**
     * Identidad por contenido: tamaño y las dos ventanas de 64 KB, sin copiar el
     * libro.
     *
     * La web arma el hash; el plugin sólo devuelve las ventanas en base64 (unos
     * 171 KB por libro) y se llama una vez por libro viejo, cuando el índice
     * todavía guarda el id por ruta. Un PDF de 300 MB no se copia para esto.
     */
    @PluginMethod
    public void fingerprintBook(PluginCall call) {
        String uriString = call.getString("uri");
        if (uriString == null || uriString.isEmpty()) {
            call.reject("Falta el archivo", "EMPTY_URI");
            return;
        }
        Uri uri = Uri.parse(uriString);
        // Son dos lecturas a disco: fuera del hilo de la interfaz.
        getBridge().execute(() -> {
            try {
                long size = fileSize(uri);
                JSObject ret = new JSObject();
                ret.put("size", size);
                ret.put("modified", fileModified(uri));
                ret.put(
                    "head",
                    Base64.encodeToString(
                        readWindow(uri, false, FINGERPRINT_WINDOW, size),
                        Base64.NO_WRAP
                    )
                );
                ret.put(
                    "tail",
                    Base64.encodeToString(
                        readWindow(uri, true, FINGERPRINT_WINDOW, size),
                        Base64.NO_WRAP
                    )
                );
                call.resolve(ret);
            } catch (SecurityException error) {
                // El permiso del árbol se revocó: no es un archivo dañado.
                call.reject("Sin permiso para leer el archivo", "NO_PERMISSION", error);
            } catch (Exception error) {
                call.reject("No se pudo leer el archivo", "READ_FAILED", error);
            }
        });
    }

    /**
     * Primeros o últimos `max` bytes del archivo. Con tamaño conocido se salta
     * hasta la cola; sin tamaño (proveedores que no lo informan) se lee todo
     * conservando sólo el final.
     */
    private byte[] readWindow(Uri uri, boolean fromEnd, int max, long size)
        throws Exception {
        // La cola se busca con el canal del descriptor: un salto real, sin
        // recorrer el archivo. `skip()` del proveedor puede devolver 0 y leer
        // 100 MB de a un byte tarda una eternidad.
        if (fromEnd && size > max) {
            byte[] tail = readTailByChannel(uri, max);
            if (tail != null) return tail;
        }
        try (
            InputStream input = getContext().getContentResolver().openInputStream(uri)
        ) {
            if (input == null) throw new IllegalStateException("No se pudo abrir");
            if (fromEnd && size > max) skipWithBuffer(input, size - max);
            if (fromEnd && size < 0) return readLastBytes(input, max);
            byte[] buffer = new byte[max];
            int total = 0;
            while (total < max) {
                int read = input.read(buffer, total, max - total);
                if (read == -1) break;
                total += read;
            }
            return Arrays.copyOf(buffer, total);
        }
    }

    /** Cola por el canal del descriptor; `null` si el proveedor no lo ofrece. */
    private byte[] readTailByChannel(Uri uri, int max) {
        try (
            AssetFileDescriptor descriptor =
                getContext().getContentResolver().openAssetFileDescriptor(uri, "r")
        ) {
            if (descriptor == null) return null;
            long length = descriptor.getLength();
            if (length <= 0) return null;
            try (
                FileInputStream input = descriptor.createInputStream();
                FileChannel channel = input.getChannel()
            ) {
                channel.position(Math.max(0, length - max));
                ByteBuffer buffer = ByteBuffer.allocate(max);
                while (buffer.hasRemaining()) {
                    if (channel.read(buffer) <= 0) break;
                }
                return Arrays.copyOf(buffer.array(), buffer.position());
            }
        } catch (Exception ignored) {
            // Sin acceso aleatorio se cae al avance por bloques.
            return null;
        }
    }

    /** Avanza descartando bloques de 64 KB, nunca de a un byte. */
    private void skipWithBuffer(InputStream input, long bytes) throws Exception {
        byte[] scratch = new byte[64 * 1024];
        long remaining = bytes;
        while (remaining > 0) {
            int read = input.read(scratch, 0, (int) Math.min(scratch.length, remaining));
            if (read == -1) return;
            remaining -= read;
        }
    }

    /** Cola de un archivo de tamaño desconocido: se conservan los últimos bytes. */
    private byte[] readLastBytes(InputStream input, int max) throws Exception {
        byte[] window = new byte[max];
        int filled = 0;
        byte[] buffer = new byte[64 * 1024];
        int read;
        while ((read = input.read(buffer)) != -1) {
            if (read >= max) {
                System.arraycopy(buffer, read - max, window, 0, max);
                filled = max;
                continue;
            }
            int keep = Math.min(filled, max - read);
            if (keep > 0) System.arraycopy(window, filled - keep, window, 0, keep);
            System.arraycopy(buffer, 0, window, keep, read);
            filled = keep + read;
        }
        return Arrays.copyOf(window, filled);
    }

    /**
     * Respaldo del `fetch`: entrega la copia en caché por bloques de 1 MB.
     * Se usa cuando el WebView no puede leer la ruta local con `convertFileSrc`,
     * para que un libro no se pierda en silencio.
     */
    @PluginMethod
    public void readCachedChunk(PluginCall call) {
        String path = call.getString("path");
        File file = path == null ? null : new File(path);
        if (file == null || !isInsideCache(file) || !file.isFile()) {
            call.reject("No se encontró la copia del libro", "READ_FAILED");
            return;
        }
        long size = file.length();
        Long requested = call.getLong("offset", 0L);
        long offset = requested == null ? 0 : Math.max(0, requested);
        if (offset >= size) {
            JSObject end = new JSObject();
            end.put("data", "");
            end.put("nextOffset", size);
            end.put("done", true);
            call.resolve(end);
            return;
        }
        try (RandomAccessFile reader = new RandomAccessFile(file, "r")) {
            reader.seek(offset);
            byte[] buffer = new byte[CHUNK_BYTES];
            int read = reader.read(buffer);
            if (read <= 0) {
                call.reject("No se pudo leer la copia del libro", "READ_FAILED");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("data", Base64.encodeToString(Arrays.copyOf(buffer, read), Base64.NO_WRAP));
            ret.put("nextOffset", offset + read);
            ret.put("done", offset + read >= size);
            call.resolve(ret);
        } catch (Exception error) {
            call.reject("No se pudo leer la copia del libro", "READ_FAILED", error);
        }
    }

    /** Borra la copia temporal en cuanto la web la leyó. */
    @PluginMethod
    public void deleteCachedBook(PluginCall call) {
        String path = call.getString("path");
        if (path != null && !path.isEmpty()) {
            File file = new File(path);
            if (isInsideCache(file)) {
                // getCanonicalPath no resuelve fuera de la carpeta: el borrado es seguro.
                file.delete();
            }
        }
        call.resolve();
    }

    /**
     * Descomprime las páginas de un CBZ a `library-books/<clave>`, sin pasar un
     * solo byte por el puente: la web recibe las rutas y las usa con
     * `convertFileSrc`. Escribe en `<clave>.tmp` y recién al final renombra, así
     * una importación fallida no deja páginas a medio escribir ni mezcladas con
     * las de la versión anterior.
     */
    @PluginMethod
    public void extractCbzPages(PluginCall call) {
        String uriString = call.getString("uri");
        String key = call.getString("key");
        if (uriString == null || uriString.isEmpty() || key == null || key.isEmpty()) {
            call.reject("Falta el archivo o el identificador del libro", "EMPTY_URI");
            return;
        }
        File root = booksRoot();
        if (root == null) {
            call.reject("No se pudo preparar la carpeta de páginas", "STORE_FAILED");
            return;
        }
        File staging = new File(root, safeKey(key) + ".tmp");
        File target = new File(root, safeKey(key));
        deleteTree(staging);
        if (!staging.mkdirs() && !staging.isDirectory()) {
            call.reject("No se pudo preparar la carpeta de páginas", "STORE_FAILED");
            return;
        }

        JSArray pages = new JSArray();
        int count = 0;
        long total = 0;
        Uri uri = Uri.parse(uriString);
        ContentResolver resolver = getContext().getContentResolver();
        try (InputStream raw = resolver.openInputStream(uri)) {
            if (raw == null) {
                deleteTree(staging);
                call.reject("No se pudo abrir el archivo", "OPEN_FAILED");
                return;
            }
            java.util.zip.ZipInputStream zip = new java.util.zip.ZipInputStream(raw);
            java.util.zip.ZipEntry entry;
            byte[] buffer = new byte[64 * 1024];
            while ((entry = zip.getNextEntry()) != null) {
                if (entry.isDirectory() || !isPage(entry.getName())) continue;
                count += 1;
                if (count > MAX_PAGES) {
                    deleteTree(staging);
                    call.reject("El CBZ tiene demasiadas páginas", "TOO_LARGE");
                    return;
                }
                String pageName = pageFileName(count, entry.getName());
                File page = new File(staging, pageName);
                long written = 0;
                try (OutputStream output = new FileOutputStream(page)) {
                    int read;
                    while ((read = zip.read(buffer)) != -1) {
                        written += read;
                        total += read;
                        // Se corta con el byte de más, no después de escribirlo.
                        if (written > MAX_PAGE_BYTES) {
                            deleteTree(staging);
                            call.reject("Una página pasa del tope por archivo", "TOO_LARGE");
                            return;
                        }
                        if (total > MAX_TOTAL_BYTES) {
                            deleteTree(staging);
                            call.reject("El CBZ ocupa demasiado al descomprimirse", "TOO_LARGE");
                            return;
                        }
                        output.write(buffer, 0, read);
                    }
                }
                JSObject item = new JSObject();
                item.put("name", entry.getName());
                item.put("path", new File(target, pageName).getAbsolutePath());
                item.put("size", written);
                pages.put(item);
            }
        } catch (SecurityException error) {
            deleteTree(staging);
            call.reject("Sin permiso para leer el archivo", "NO_PERMISSION", error);
            return;
        } catch (Exception error) {
            deleteTree(staging);
            call.reject("No se pudo descomprimir el CBZ", "READ_FAILED", error);
            return;
        }

        if (pages.length() == 0) {
            deleteTree(staging);
            JSObject empty = new JSObject();
            empty.put("pages", pages);
            empty.put("dir", "");
            call.resolve(empty);
            return;
        }

        deleteTree(target);
        if (!staging.renameTo(target)) {
            deleteTree(staging);
            call.reject("No se pudieron guardar las páginas", "STORE_FAILED");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("pages", pages);
        ret.put("dir", target.getAbsolutePath());
        call.resolve(ret);
    }

    /** Borra las páginas de un libro. Idempotente: sin directorio, no hay nada que hacer. */
    @PluginMethod
    public void deleteBookPages(PluginCall call) {
        String dir = call.getString("dir");
        if (dir != null && !dir.isEmpty()) {
            File directory = new File(dir);
            if (isInsideBooks(directory)) deleteTree(directory);
        }
        call.resolve();
    }

    /**
     * Muda el directorio de páginas de un libro al id nuevo.
     *
     * El directorio lleva el id con el que se descomprimió, así que al pasar del
     * id por ruta al id por contenido hay que moverlo: si no, el libro seguiría
     * leyendo una carpeta con el nombre viejo y una reimportación escribiría una
     * segunda copia de las páginas. Si el id nuevo ya tiene directorio, esas
     * páginas son las que manda el libro que ya existía y el viejo se borra.
     */
    @PluginMethod
    public void moveBookPages(PluginCall call) {
        String from = call.getString("from");
        String toId = call.getString("toId");
        if (from == null || from.isEmpty() || toId == null || toId.isEmpty()) {
            call.reject("Falta el directorio o el id del libro", "EMPTY_URI");
            return;
        }
        File root = booksRoot();
        if (root == null) {
            call.reject("No se pudo leer la carpeta de páginas", "STORE_FAILED");
            return;
        }
        File source = new File(from);
        File target = new File(root, safeKey(toId));
        JSObject ret = new JSObject();
        ret.put("moved", false);
        // Fuera de `library-books`, o sin nada que mover: la web deja las rutas.
        if (!isInsideBooks(source) || !source.isDirectory()) {
            call.resolve(ret);
            return;
        }
        if (source.getAbsolutePath().equals(target.getAbsolutePath())) {
            ret.put("moved", true);
            ret.put("dir", target.getAbsolutePath());
            call.resolve(ret);
            return;
        }
        if (target.isDirectory()) {
            deleteTree(source);
            ret.put("moved", true);
            ret.put("merged", true);
            ret.put("dir", target.getAbsolutePath());
            call.resolve(ret);
            return;
        }
        if (source.renameTo(target)) {
            ret.put("moved", true);
            ret.put("dir", target.getAbsolutePath());
        }
        call.resolve(ret);
    }

    // --- respaldo automático -------------------------------------------------

    private static final String BACKUP_FILE_PREFIX = "papelvivo-respaldo-";
    private static final String BACKUP_FILE_SUFFIX = ".pvbackup";
    private static final String BACKUP_CHANNEL_ID = "papelvivo-backup";
    private static final int BACKUP_NOTIFICATION_ID = 4601;

    /** Documento hijo de la carpeta con ese nombre, o `null` si no está. */
    private Uri findChild(ContentResolver resolver, Uri tree, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
            tree, DocumentsContract.getTreeDocumentId(tree)
        );
        String[] projection = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        };
        try (Cursor cursor = resolver.query(children, projection, null, null, null)) {
            if (cursor == null) return null;
            while (cursor.moveToNext()) {
                if (name.equals(cursor.getString(1))) {
                    return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                }
            }
        } catch (Exception ignored) {
            return null;
        }
        return null;
    }

    /**
     * Carpeta del respaldo automático: selector del sistema con permiso de
     * escritura persistente, para que sirva en las próximas aperturas.
     */
    @PluginMethod
    public void pickBackupFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "backupFolderPicked"));
    }

    @ActivityCallback
    private void backupFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri tree = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (tree == null) {
            call.resolve(canceled());
            return;
        }
        try {
            getContext()
                .getContentResolver()
                .takePersistableUriPermission(
                    tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );
        } catch (SecurityException ignored) {
            // Sin permiso persistente la carpeta sirve ahora; al reiniciar habrá
            // que volver a elegirla y el respaldo avisará del fallo.
        }
        JSObject folder = new JSObject();
        folder.put("uri", tree.toString());
        folder.put("name", displayName(tree));
        call.resolve(folder);
    }

    /** Escribe el contenido (base64) como documento dentro de la carpeta. */
    @PluginMethod
    public void writeBackupFile(PluginCall call) {
        String uri = call.getString("uri");
        String name = call.getString("name");
        String data = call.getString("data");
        if (uri == null || uri.isEmpty() || name == null || name.isEmpty() || data == null) {
            call.reject("Falta la carpeta, el nombre o el contenido", "EMPTY_ARGS");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        try {
            Uri tree = Uri.parse(uri);
            // Repetir el mismo nombre reemplaza: la rotación borra los viejos.
            Uri existing = findChild(resolver, tree, name);
            if (existing != null) DocumentsContract.deleteDocument(resolver, existing);
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(
                tree, DocumentsContract.getTreeDocumentId(tree)
            );
            Uri file = DocumentsContract.createDocument(
                resolver, parent, "application/octet-stream", name
            );
            if (file == null) {
                call.reject("La carpeta no aceptó el archivo", "CREATE_FAILED");
                return;
            }
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            try (OutputStream out = resolver.openOutputStream(file, "wt")) {
                if (out == null) {
                    call.reject("No se pudo escribir el respaldo", "WRITE_FAILED");
                    return;
                }
                out.write(bytes);
            }
            JSObject ret = new JSObject();
            ret.put("name", name);
            ret.put("bytes", bytes.length);
            call.resolve(ret);
        } catch (Exception error) {
            String reason = error.getMessage() == null ? "error desconocido" : error.getMessage();
            call.reject("No se pudo escribir el respaldo: " + reason, "WRITE_FAILED");
        }
    }

    /** Respaldo que ya están en la carpeta, para decidir la rotación. */
    @PluginMethod
    public void listBackupFiles(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null || uri.isEmpty()) {
            call.reject("Falta la carpeta", "EMPTY_URI");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        Uri tree = Uri.parse(uri);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
            tree, DocumentsContract.getTreeDocumentId(tree)
        );
        String[] projection = {
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        };
        JSArray files = new JSArray();
        try (Cursor cursor = resolver.query(children, projection, null, null, null)) {
            if (cursor != null) {
                while (cursor.moveToNext()) {
                    String name = cursor.getString(0);
                    if (name == null
                        || !name.startsWith(BACKUP_FILE_PREFIX)
                        || !name.endsWith(BACKUP_FILE_SUFFIX)) continue;
                    JSObject file = new JSObject();
                    file.put("name", name);
                    file.put("size", cursor.isNull(1) ? 0 : cursor.getLong(1));
                    file.put("modified", cursor.isNull(2) ? 0 : cursor.getLong(2));
                    files.put(file);
                }
            }
        } catch (Exception error) {
            call.reject("No se pudo leer la carpeta", "LIST_FAILED");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("files", files);
        call.resolve(ret);
    }

    /** Borra los respaldos que la rotación dejó fuera. */
    @PluginMethod
    public void deleteBackupFiles(PluginCall call) {
        String uri = call.getString("uri");
        JSArray names = call.getArray("names");
        if (uri == null || uri.isEmpty() || names == null) {
            call.reject("Falta la carpeta o los nombres", "EMPTY_ARGS");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        Uri tree = Uri.parse(uri);
        int deleted = 0;
        for (int index = 0; index < names.length(); index += 1) {
            try {
                Uri file = findChild(resolver, tree, names.getString(index));
                if (file != null && DocumentsContract.deleteDocument(resolver, file)) deleted += 1;
            } catch (Exception ignored) {
                // Un archivo que no se puede borrar no invalida el respaldo.
            }
        }
        JSObject ret = new JSObject();
        ret.put("deleted", deleted);
        call.resolve(ret);
    }

    /**
     * Aviso del sistema cuando el respaldo automático falla. Sin permiso de
     * notificaciones devuelve `posted: false`: la app igual guarda el motivo.
     */
    @PluginMethod
    public void notifyBackupFailure(PluginCall call) {
        String title = call.getString("title", "PapelVivo");
        String body = call.getString("body", "");
        Context context = getContext();
        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        JSObject ret = new JSObject();
        boolean allowed = manager != null && manager.areNotificationsEnabled();
        if (allowed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            allowed = context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        if (!allowed) {
            ret.put("posted", false);
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                BACKUP_CHANNEL_ID,
                "Respaldo automático",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            channel.setDescription("Avisos cuando el respaldo automático falla");
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(context, BACKUP_CHANNEL_ID)
            : new Notification.Builder(context);
        builder
            .setSmallIcon(android.R.drawable.stat_notify_error)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(contentIntent);
        manager.notify(BACKUP_NOTIFICATION_ID, builder.build());
        ret.put("posted", true);
        call.resolve(ret);
    }

    /**
     * Directorios de páginas que hay hoy en `library-books`, con ruta absoluta.
     * La web compara esta lista con los libros que tiene y borra lo que sobra.
     */
    @PluginMethod
    public void listPageDirs(PluginCall call) {
        File root = booksRoot();
        if (root == null) {
            call.reject("No se pudo leer la carpeta de páginas", "STORE_FAILED");
            return;
        }
        JSArray dirs = new JSArray();
        File[] children = root.listFiles();
        if (children != null) {
            for (File child : children) {
                if (child.isDirectory()) dirs.put(child.getAbsolutePath());
            }
        }
        JSObject ret = new JSObject();
        ret.put("dirs", dirs);
        call.resolve(ret);
    }

    /** Sólo se escribe o se borra dentro de `library-books`. */
    private boolean isInsideBooks(File file) {
        File directory = new File(getContext().getFilesDir(), BOOKS_DIR);
        try {
            return file.getCanonicalPath().startsWith(directory.getCanonicalPath() + File.separator);
        } catch (Exception error) {
            return false;
        }
    }

    private File booksRoot() {
        File directory = new File(getContext().getFilesDir(), BOOKS_DIR);
        if (!directory.mkdirs() && !directory.isDirectory()) return null;
        return directory;
    }

    /** La clave viene de la web, pero nunca se usa tal cual como ruta. */
    private static String safeKey(String key) {
        String clean = key.replaceAll("[^A-Za-z0-9_-]", "_");
        return clean.isEmpty() ? "book" : clean.substring(0, Math.min(clean.length(), 48));
    }

    private static boolean isPage(String name) {
        String lower = name.toLowerCase(Locale.US);
        return lower.endsWith(".jpg")
            || lower.endsWith(".jpeg")
            || lower.endsWith(".png")
            || lower.endsWith(".webp")
            || lower.endsWith(".gif");
    }

    private static String pageFileName(int index, String entryName) {
        String lower = entryName.toLowerCase(Locale.US);
        int dot = lower.lastIndexOf('.');
        String extension = dot >= 0 ? lower.substring(dot) : ".jpg";
        return String.format(Locale.US, "p-%04d%s", index, extension);
    }

    /** Sólo se lee o se borra dentro de la carpeta de importación. */
    private boolean isInsideCache(File file) {
        File directory = new File(getContext().getCacheDir(), CACHE_DIR);
        try {
            return file.getCanonicalPath().startsWith(directory.getCanonicalPath() + File.separator);
        } catch (Exception error) {
            return false;
        }
    }

    /**
     * Recorre el árbol acumulando la ruta relativa a la carpeta elegida: dos
     * `01.cbz` en subcarpetas distintas no pueden compartir identidad.
     */
    private void walk(Uri tree, String parentId, String parentPath, int depth, JSArray out) throws Exception {
        if (depth > MAX_DEPTH || out.length() >= MAX_FILES) return;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
        String[] projection = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            // Tamaño y fecha viajan en el mismo listado: la web puede saltear los
            // libros sin cambios sin copiarlos ni parsearlos.
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        };
        try (Cursor cursor = getContext().getContentResolver().query(children, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext() && out.length() < MAX_FILES) {
                String id = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                String path = parentPath.isEmpty() ? name : parentPath + "/" + name;
                long size = cursor.isNull(3) ? -1 : cursor.getLong(3);
                long modified = cursor.isNull(4) ? 0 : cursor.getLong(4);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    walk(tree, id, path, depth + 1, out);
                } else if (isBook(name)) {
                    JSObject book = new JSObject();
                    book.put("name", name);
                    book.put("path", path);
                    book.put("size", size);
                    book.put("modified", modified);
                    book.put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, id).toString());
                    out.put(book);
                }
            }
        }
    }

    private void addBook(Uri uri, JSArray books) {
        if (uri == null) return;
        String name = displayName(uri);
        if (!isBook(name)) return;
        books.put(bookJson(uri, name));
    }

    /** Un libro suelto con su huella, como lo espera la web. */
    private JSObject bookJson(Uri uri, String name) {
        JSObject book = new JSObject();
        book.put("name", name);
        // Archivo suelto: no hay carpeta de la que colgar una ruta.
        book.put("path", name);
        book.put("size", fileSize(uri));
        book.put("modified", fileModified(uri));
        book.put("uri", uri.toString());
        return book;
    }

    /** El libro que trajo la última intención y todavía no se importó. */
    private Uri pendingOpenUri;
    private String pendingOpenName;

    /**
     * Abrir con PapelVivo: el gestor de archivos manda `ACTION_VIEW` y otra app
     * manda `ACTION_SEND` con el archivo en `EXTRA_STREAM`.
     *
     * Capacitor llama a esto también al arrancar en frío, antes de que exista el
     * JS: se guarda y la web lo pide con `takeOpenedBook`. Si la app ya estaba
     * abierta, el aviso llega por el evento `openedBook`.
     */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        Uri uri = openedUri(intent);
        if (uri == null) return;
        String name = displayName(uri);
        // Un `EXTRA_STREAM` que no es un libro (una foto, un zip cualquiera) no
        // se abre ni se avisa: la app puede estar en la hoja de compartir de
        // cualquier archivo y no debe hacer nada con lo que no sabe leer.
        if (!isBook(name)) return;
        pendingOpenUri = uri;
        pendingOpenName = name;
        notifyListeners("openedBook", bookJson(uri, name));
    }

    /** Entrega el archivo pendiente una sola vez; sin nada pendiente, `canceled`. */
    @PluginMethod
    public void takeOpenedBook(PluginCall call) {
        Uri uri = pendingOpenUri;
        if (uri == null) {
            call.resolve(canceled());
            return;
        }
        String name = pendingOpenName;
        pendingOpenUri = null;
        pendingOpenName = null;
        call.resolve(bookJson(uri, name));
    }

    /** La uri del libro que trae la intención, si trae uno. */
    private static Uri openedUri(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) return intent.getData();
        if (!Intent.ACTION_SEND.equals(action)) return null;
        Parcelable extra;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            extra = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        } else {
            extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        return extra instanceof Uri ? (Uri) extra : null;
    }

    /** Tamaño declarado por el proveedor; -1 si no lo informa. */
    private long fileSize(Uri uri) {
        Long size = openableColumn(uri, OpenableColumns.SIZE);
        return size == null ? -1 : size;
    }

    /** Fecha de modificación en milisegundos; 0 si no la informa. */
    private long fileModified(Uri uri) {
        Long modified = openableColumn(
            uri,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
        );
        return modified == null ? 0 : modified;
    }

    private Long openableColumn(Uri uri, String column) {
        try (Cursor cursor = getContext()
            .getContentResolver()
            .query(uri, new String[] {column}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                return cursor.getLong(0);
            }
        } catch (Exception ignored) {
            // Sin dato: el libro se importa igual y la relectura lo revisa.
        }
        return null;
    }

    private String displayName(Uri uri) {
        String name = null;
        try (Cursor cursor = getContext()
            .getContentResolver()
            .query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        } catch (Exception ignored) {
            // Se cae al último segmento de la URI.
        }
        if (name != null && !name.isEmpty()) return name;
        String last = uri.getLastPathSegment();
        return last == null ? "" : last;
    }

    /** Nombre válido para el sistema de archivos; el nombre real se devuelve aparte. */
    private static String safeFileName(String name) {
        String base = name == null || name.isEmpty() ? "libro" : name;
        String cleaned = base.replaceAll("[^A-Za-z0-9._-]", "_");
        if (cleaned.isEmpty()) cleaned = "libro";
        if (cleaned.length() > 80) {
            String extension = "";
            int dot = cleaned.lastIndexOf('.');
            if (dot > 0 && cleaned.length() - dot <= 8) extension = cleaned.substring(dot);
            cleaned = cleaned.substring(0, 80 - extension.length()) + extension;
        }
        return cleaned;
    }

    /**
     * Antigüedad a partir de la cual una copia se considera abandonada: la
     * lectura normal vive segundos, no minutos.
     */
    private static final long STALE_COPY_MS = 15 * 60 * 1000L;

    /**
     * Borra las copias dejadas por intentos que no llegaron a borrar la suya.
     *
     * Antes esto era `deleteTree(carpeta entera)` en cada `copyToCache`
     * ("cada importación empieza limpia"), y con dos copias en vuelo —dos
     * libros de la misma relectura o la recuperación de portadas a la vez— la
     * segunda se llevaba el archivo de la primera: la web lo leía como
     * `READ_FAILED` sin haber abierto el libro. El archivo propio ya se borra
     * en `deleteCachedBook` cuando la lectura termina.
     */
    private static void pruneStaleCopies(File directory) {
        File[] children = directory.listFiles();
        if (children == null) return;
        long now = System.currentTimeMillis();
        for (File child : children) {
            if (now - child.lastModified() <= STALE_COPY_MS) continue;
            if (child.isDirectory()) deleteTree(child);
            else child.delete();
        }
    }

    private static void deleteTree(File directory) {
        if (!directory.isDirectory()) return;
        File[] children = directory.listFiles();
        if (children != null) {
            for (File child : children) {
                if (child.isDirectory()) deleteTree(child);
                else child.delete();
            }
        }
        // También el directorio: vaciarlo y dejarlo ahí es dejar basura que el
        // barrido vuelve a ver en cada arranque.
        directory.delete();
    }

    private static boolean isBook(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase(Locale.ROOT);
        for (String extension : BOOK_EXTENSIONS) {
            if (lower.endsWith(extension)) return true;
        }
        return false;
    }

    private static JSObject canceled() {
        JSObject ret = new JSObject();
        ret.put("canceled", true);
        return ret;
    }
}
