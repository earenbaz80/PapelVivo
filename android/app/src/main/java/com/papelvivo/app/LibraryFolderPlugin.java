package com.papelvivo.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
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

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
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
    /** Tope por libro: por encima no se copia y se avisa, en vez de arriesgar el WebView. */
    private static final long MAX_BOOK_BYTES = 64L * 1024 * 1024;
    private static final String CACHE_DIR = "library-import";
    /** Bloque del respaldo: 1 MB en base64 son ~1,4 MB de cadena, sin riesgo. */
    private static final int CHUNK_BYTES = 1024 * 1024;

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
        // Cada importación empieza limpia: no se acumulan copias de intentos previos.
        deleteTree(directory);
        if (!directory.mkdirs() && !directory.isDirectory()) {
            call.reject("No se pudo preparar la caché", "CACHE_FAILED");
            return;
        }
        // La ruta relativa también separa las copias de dos libros homónimos.
        File target = new File(directory, safeFileName(relativePath.replace('/', '_')));

        long copied = 0;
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
                copied += read;
                if (copied > MAX_BOOK_BYTES) {
                    output.close();
                    target.delete();
                    call.reject("El archivo supera el límite de 64 MB", "TOO_LARGE");
                    return;
                }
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
        if (size > MAX_BOOK_BYTES) {
            call.reject("El archivo supera el límite de 64 MB", "TOO_LARGE");
            return;
        }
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
        JSObject book = new JSObject();
        book.put("name", name);
        // Archivo suelto: no hay carpeta de la que colgar una ruta.
        book.put("path", name);
        book.put("size", fileSize(uri));
        book.put("modified", fileModified(uri));
        book.put("uri", uri.toString());
        books.put(book);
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

    private static void deleteTree(File directory) {
        if (!directory.isDirectory()) return;
        File[] children = directory.listFiles();
        if (children != null) {
            for (File child : children) {
                if (child.isDirectory()) deleteTree(child);
                else child.delete();
            }
        }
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
