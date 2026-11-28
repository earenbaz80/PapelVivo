PapelVivo 1.0.2: el tutorial entra sin desplazarse, el APK puede abrir una carpeta entera y releerla sin volver a copiar todo, y cada libro que falla dice por qué.

Respecto de 1.0.1: el tutorial se ajusta al alto real (entra completo hasta en 568×320 y pasa a dos columnas en apaisado), «Agregar carpeta» funciona dentro del APK con el selector del sistema y conserva el permiso de lectura entre arranques, releer una carpeta ya no reimporta los libros sin cambios, los que no se pueden importar se listan con nombre y motivo, y el icono quedó sin fondo. Dos `01.cbz` en carpetas distintas ya no se pisan: el id sale de la ruta dentro de la carpeta.

## Requisitos

- Android 7.0 (API 24) o posterior.
- No hace falta cuenta de Google ni Play Store.
- Espacio libre para la app y para tus libros.

## Cómo instalarlo

1. Bajá `papelvivo-1.0.2.apk` de este release.
2. Abrí el archivo desde el navegador o desde el gestor de archivos del teléfono.
3. Cuando Android lo pida, habilitá **instalar apps desconocidas** para la app con la que lo abriste: Ajustes → Apps → Acceso especial → Instalar apps desconocidas → elegí el navegador o el gestor.
4. Tocá *Instalar* y después *Abrir*.

Por cable, si tenés `adb`: `adb install papelvivo-1.0.2.apk`.

Si venís del APK de 1.0.1, que se pueda instalar encima está respaldado por dos datos de los archivos: la misma clave de subida y un `versionCode` mayor (`10002` frente a `10001`), que es lo que Android compara para aceptar la actualización. No está respaldado por una instalación real: acá no hubo teléfono ni emulador donde probarla.

## Verificar la descarga

El release incluye `papelvivo-1.0.2.apk.sha256`. Poné los dos archivos en la misma carpeta y comprobá el hash:

```bash
sha256sum -c papelvivo-1.0.2.apk.sha256       # Linux
shasum -a 256 -c papelvivo-1.0.2.apk.sha256   # macOS
```

Tiene que responder `papelvivo-1.0.2.apk: OK`. Si no coincide, el archivo llegó incompleto o lo modificó alguien: no lo instales.

## Firma

- APK universal, sin librerías nativas: sirve para cualquier arquitectura.
- Firma APK Signature Scheme v2, con el certificado de subida de PapelVivo: `3D:07:CB:A0:…:02:13:4A`.

## Antes de instalar

- **No se instala encima de la versión de Play.** Esa la firma Google con Play App Signing y este APK va firmado con la clave de subida, así que Android lo rechaza con `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. Hay que desinstalar primero, y eso borra la biblioteca, porque vive sólo en el dispositivo. Al revés pasa lo mismo: volver a la versión de Play también exige desinstalar.
- **Guardá el `.apk` o su hash** si vas a reinstalar más adelante: sólo se acepta una actualización firmada con esta misma clave.

Versión `1.0.2` (versionCode `10002`).
