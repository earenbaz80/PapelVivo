# PapelVivo — Lector de libros y cómics

Lector de libros electrónicos instalable (PWA) con un modo papel mate pensado
para pantallas de bajo brillo, lectura nocturna y cómics a color. Funciona entera en el navegador:
no hay backend ni claves de API, y la biblioteca, los progresos, las notas y los
diccionarios se guardan en el propio dispositivo.

## Funciones principales

- **Cuatro modos de pantalla**: Papel Día, Cálido, Nocturno y Modo Color, con
  brillo y calidez simulados por capas de software.
- **Tipografía ajustable**: Lora, Fraunces, Plus Jakarta Sans y Atkinson
  Hyperlegible; tamaño, interlineado, alineación, márgenes, espaciado de
  párrafos y una o dos columnas según el tamaño de pantalla.
- **Maquetación real por páginas** (`src/utils/pagination.ts`) con paso de página
  horizontal o desplazamiento vertical continuo (modo webtoon).
- **Importación local** de EPUB, CBZ, FB2, PDF, TXT/Markdown e imágenes sueltas
  (`src/utils/bookImporter.ts`). Los libros importados se guardan en IndexedDB.

### Importación de EPUB: validación, errores y límites

`importEpub` valida por pasos antes de descomprimir nada y falla con un
`ImportError` (código estable en `src/utils/importErrors.ts`); la biblioteca
traduce el código (`importErr*` en `src/i18n/translations.ts`) y muestra qué
falló y qué hacer. Sin red y sin telemetría: sólo se lee el archivo elegido.

1. tamaño del archivo · 2. firma ZIP (descarta descargas incompletas o archivos
renombrados) · 3. apertura del ZIP · 4. número de entradas y tamaño descomprimido
(anti *zip-bomb*) · 5. `mimetype` = `application/epub+zip` · 6.
`META-INF/encryption.xml` (DRM) · 7. `container.xml` y el `.opf` · 8. spine con
capítulos · 9. texto legible en algún capítulo.

Sin tope de tamaño de archivo: lo que queda en `EPUB_LIMITS` son guardas del
ZIP —**5.000** entradas, **60 MB** por entrada y **500 MB** de total
descomprimido—, que es lo que evita que un archivo pequeño agote la memoria al
descomprimirse. Lo mismo vale para la carpeta del teléfono: el plugin copia por
bloques y ya no rechaza ningún libro por peso. Las rutas del manifiesto se
buscan con y sin `%20`.

Antes de descomprimir nada, `src/utils/importMemory.ts` compara el peso del
archivo con la memoria que el WebView declara libre (`performance.memory`): si
abrirlo pide más de lo que hay, el libro se rechaza con un aviso que dice cuánto
pesa, cuánto necesita y cuánto queda. Sigue sin haber un tope en bytes —el mismo
libro entra en un teléfono con más memoria—; el pico se estima en tres veces el
archivo para EPUB y CBZ (el ZIP y lo descomprimido viven a la vez) y en dos para
PDF y FB2. Si el motor no declara memoria, no hay guarda: se intenta abrir.
- **Diccionario offline multilingüe**: diez paquetes incluidos (ES, EN, DE, FR,
  IT, PT, CA, LA, JA, RU) que viajan dentro de la app, con búsqueda por lema y
  notas personales; ninguna consulta sale del dispositivo.
- **Primera ejecución**: selector de idioma (es, en, de, fr, it, pt) y tutorial
  de cuatro pasos, ambos omisibles. El idioma inicial se toma del sistema y el
  resultado se guarda en `papelvivo_onboarding_v1`.
- **Lectura en voz alta** con Web Speech API, resaltado de la frase hablada y
  control de voz y velocidad.
- **Subrayados y notas** con exportación a Markdown, marcadores e índice.
- **Estadísticas de lectura** con racha, gráficas semanales y mensuales.
- **Navegador integrado** con accesos directos configurables y aviso explícito
  cuando un sitio bloquea su visualización en `iframe`.

## Carpeta de la biblioteca: relectura incremental

Además del archivo suelto, la biblioteca puede leer una carpeta entera: File
System Access en el navegador y el selector de carpetas del sistema en Android
(`src/utils/libraryFolder.ts`, `libraryFolderNative.ts`). Cada libro recibe un id
calculado sobre su ruta, así que dos `01.cbz` en subcarpetas distintas son dos
libros y reimportar actualiza en vez de duplicar.

«Releer carpeta» no vuelve a copiar ni a parsear todo: `src/utils/libraryIndex.ts`
guarda por libro nombre, tamaño y fecha en `localStorage`
(`papelvivo_library_index_v1`), indexado por `carpeta::ruta`, y en cada relectura
sólo se lee lo que cambió.

| Huella guardada | Lo que informa el proveedor | Resultado |
|---|---|---|
| mismo tamaño y misma fecha | tamaño y fecha | se saltea |
| tamaño distinto | tamaño (con o sin fecha) | se reimporta |
| mismo tamaño, otra fecha | tamaño y fecha | se reimporta: el archivo se reescribió |
| mismo tamaño, sin fecha | tamaño, fecha `0` | se saltea |
| cualquier huella | **sin tamaño** (`-1`) | **nunca se saltea**: se reimporta y se parsea entero |

Un archivo que se copia pero no se puede importar —dañado, demasiado grande para
la memoria del WebView— se anota en el índice con el motivo del último intento y
la huella que tenía. Copiar en cada relectura 200 MB de un PDF
que nunca entra no tiene sentido, así que después de **3 intentos** con el mismo
tamaño y la misma fecha deja de copiarse; la pantalla lo sigue listando con su
motivo. Si el archivo cambia —otro tamaño u otra fecha— se vuelve a probar, y si
el proveedor no informa el tamaño nunca se bloquea, porque no hay forma de saber
que es el mismo archivo.

El índice es una comodidad: si no se puede escribir en `localStorage` o se vacía,
todo se reimporta y la biblioteca queda igual, porque los ids por ruta son
estables. Se recorta a **2000 entradas** (`MAX_ENTRIES`) descartando las que se
registraron primero, que se vuelven a leer en la próxima relectura; al quitar un
libro se borra su entrada (`forgetBooks`) para que la relectura lo traiga de
vuelta.

Un archivo que no se puede importar no corta la carpeta: entran los demás y la
pantalla dice el motivo de cada fallo.

## Requisitos

- Node.js 20 o superior (o Bun) y npm/Bun para instalar dependencias.
- No se necesita ninguna variable de entorno.

## Puesta en marcha

```bash
bun install        # o: npm install
bun run dev        # o: npm run dev
```

La app queda disponible en <http://localhost:3000>.

## Scripts

| Script | Qué hace |
| --- | --- |
| `dev` | Servidor de desarrollo de Vite en el puerto 3000 |
| `build` | Compila a `dist/` (incluye manifest y service worker PWA) |

El service worker **no existe en `dev`** (`devOptions.enabled: false` en
`vite.config.ts`): probar la PWA con `vite preview` o con el build. Si un
navegador conserva uno de una sesión anterior, `src/main.tsx` lo desregistra y
vacía `CacheStorage` al cargar, para que ninguna recarga sirva un `index.html`
precacheado ni se midan peticiones que ya no existen.
| `build:store` | Igual, pero con `VITE_STORE_BUILD=true` y **aborta si el bundle conserva cualquier mención a portales de descarga** (dominio, id, token o etiqueta) |
| `preview` | Sirve la compilación de producción |
| `lint` | Comprobación de tipos con `tsc --noEmit` (modo `strict`) |
| `clean` | Borra `dist/` |
| `apks` | Genera y valida el `.apks` desde el AAB existente |
| `apks:build` | Recompila el AAB y genera/valida el `.apks` |
| `apk` | Compila y valida el APK universal firmado (el que se reparte fuera de Play) |

Si tu `node` del sistema es antiguo y `tsc`/`vite` fallan al arrancar, ejecuta
los mismos scripts con Bun: `bun run --bun build`, `bun run --bun tsc --noEmit`.

## Apps nativas (Android e iOS)

El mismo código se empaqueta con [Capacitor](https://capacitorjs.com/) 8 en
`android/` e `ios/`. Los assets compilados viajan dentro del binario: la app
arranca sin red y sólo pide conexión para lo que la necesita (navegador
integrado, búsqueda online del diccionario, sitios externos que abras).

- **Lectura en voz alta**: el WebView de Android no implementa
  `window.speechSynthesis`, así que en las apps la voz sale del motor TTS del
  sistema vía [`@capacitor-community/text-to-speech`](https://github.com/capacitor-community/text-to-speech)
  (8.0.2, compatible con Capacitor 8), que funciona sin red si el dispositivo
  tiene instalada la voz del idioma. La web sigue usando la Web Speech API tal
  cual, y el plugin se carga con `import()` dinámico sólo en nativo. El idioma
  se infiere del libro, con repliegue a su idioma base y a `es-ES`/`en-US`.
- **Abrir con PapelVivo**: Android declara `ACTION_VIEW` y `ACTION_SEND` para
  EPUB, CBZ, FB2 y PDF, por MIME y también por extensión —hay gestores que
  mandan un CBZ como zip o sin tipo—. El plugin toma la uri de la intención
  (también al arrancar en frío), la importa con su id por contenido y abre el
  libro; si ya estaba en la biblioteca lo abre sin volver a copiarlo.
- **Diagnóstico oculto**: siete toques seguidos en la versión de «Acerca de»
  abren una pantalla con la carpeta guardada, las entradas del índice con su
  `contentId` —y el motivo y los intentos de las que fallaron—, los directorios
  de páginas en disco con el libro que reclama cada uno y el último resultado de
  importación. En el teléfono no hay consola: esto cubre lo que antes se miraba
  con `adb`.
- **Portadas de lo que importas**: los EPUB traen la suya (`cover-image` de
  EPUB 3, `<meta name="cover">` de EPUB 2 o la página de la guía), los PDF de
  texto usan la primera página, y CBZ/FB2 ya la extraían; si no hay ninguna
  queda la tapa de reemplazo del proyecto.
- **Tipografías empaquetadas**: Atkinson Hyperlegible, Fraunces, Lora y Plus
  Jakarta Sans viven en `public/fonts/` (`fonts.css` + 20 `.woff2`, 496.585 B
  —unos 485 KB—, y 490 KB con el `OFL.txt`), con los mismos subconjuntos y
  `unicode-range` que servía Google Fonts. `index.html`
  enlaza `/fonts/fonts.css`: no quedan peticiones a `fonts.googleapis.com` ni a
  `fonts.gstatic.com`, tampoco en la web. Las cuatro son **SIL Open Font License
  1.1 y no están cubiertas por el MIT del repositorio**: los avisos de copyright
  y el texto completo de la licencia están en `public/fonts/OFL.txt`, con una
  copia junto a los TTF de la ficha en `play-store/fonts/OFL.txt`. La excepción
  está anotada también al final de `LICENSE`.

```bash
bun run cap:sync           # build de tienda + copia a android/ e ios/ (la que va al AAB)
PV_DEMO=1 bun run build:store  # build de tienda con la biblioteca de ejemplo (desarrollo local)
bun run cap:sync:personal  # build personal (web, con ePubLibre y Z-Library precargados)
bun run android:open      # abre Android Studio
bun run ios:open          # abre Xcode (requiere macOS)
```

- `applicationId` / bundle id: `com.papelvivo.app` (`android/app/build.gradle`).
- SDK Android: `compileSdk` y `targetSdk` 36, `minSdk` 24
  (`android/variables.gradle`), que es lo que Play exige para apps nuevas.
- AAB para Play: Android Studio → *Build → Generate Signed Bundle*, o
  `cd android && ./gradlew bundleRelease` con el keystore configurado. El
  keystore y `keystore.properties` están en `.gitignore`.
- Icono de la app: `public/icon.svg` es la fuente y contiene sólo el glifo, sin
  fondo ni recuadro. `bun scripts/build-icons.mjs` lo rasteriza a Android
  (icono adaptativo con fondo transparente), iOS, PWA, `apple-touch-icon` y
  `assets/icon.png`; iOS no admite transparencia, así que ahí va sobre el papel
  del lector.
- iOS necesita macOS con Xcode para compilar y firmar; en Linux el proyecto se
  genera igual, pero no se puede construir.

### Toolchain portátil (sin sudo)

El AAB se compila con herramientas locales en `.tools/` (ignorado por git):

```bash
JDK17=$(find .tools -maxdepth 1 -type d -name 'jdk-17*' | head -1)   # pedido original
JDK21=$(find .tools -maxdepth 1 -type d -name 'jdk-21*' | head -1)   # requerido por Capacitor 8
export JAVA_HOME="$PWD/$JDK21" ANDROID_HOME="$PWD/.tools/android-sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties
bun run --bun cap:sync
cd android && ./gradlew bundleRelease     # app/build/outputs/bundle/release/app-release.aab
```

- **JDK 21, no 17**: `@capacitor/android` compila con `sourceCompatibility = 21`; con
  17 falla con `invalid source release: 21`. El 17 queda disponible por si otra
  herramienta lo pide, pero el build usa 21.
- **Versión única**: `android/app/build.gradle` lee `package.json` y calcula
  `versionName` (tal cual) y `versionCode` = major×10000 + minor×100 + patch. Hoy
  `1.0.2` → `versionCode 10002`, `versionName "1.0.2"`. Para subir de versión se
  cambia sólo `package.json`.
- **Firma**: `android/keystore.properties` + `android/papelvivo-upload.jks`
  (PKCS12, RSA 4096, 10.000 días), ambos en `.gitignore` y con permisos 600. Es la
  clave de subida: hay que respaldarla fuera del repo; si se pierde, Play no acepta
  actualizaciones de esa app.
- El SDK se instala con `sdkmanager` en `.tools/android-sdk` (`platforms;android-36`,
  `build-tools;37.0.0`, `platform-tools`), también sin sudo. La validación usa
  siempre la build-tools **más alta** que haya en el SDK, así que esa versión y
  la declarada tienen que coincidir: el workflow lo comprueba antes de compilar.

### Generar y validar el APK Set (`.apks`)

`scripts/build-apks.mjs` usa bundletool para generar
`android/app/build/outputs/bundletool/papelvivo.apks` y falla si no coinciden
`versionCode`, `versionName`, `minSdk`, `targetSdk`, la huella del certificado
o la matriz de splits esperada.

```bash
bun run release:android              # flujo completo + fechas, hashes y control de frescura
bun scripts/build-apks.mjs --build   # cap:sync + bundleRelease + .apks + validación
bun scripts/build-apks.mjs           # usa el AAB ya compilado
```

`scripts/release-android.mjs` reutiliza `build-apks.mjs` para ejecutar
`bun run --bun cap:sync`, regenerar el AAB firmado y el `.apks`, y validar
manifiesto, splits y huella. Al final imprime fecha, tamaño y SHA-256 de
`dist/index.html`, del AAB y del `.apks`, y falla si el AAB o el `.apks` son
anteriores a su entrada. Así se detectan artefactos viejos aunque la validación
interna haya pasado.

El script lee `android/keystore.properties`, pasa las contraseñas a bundletool
mediante archivos temporales con permisos 600 y los borra al terminar. No pide
contraseñas por terminal ni las imprime. La lista de splits esperada está
versionada en el script: si cambia la matriz de idiomas o densidades, hay que
actualizar `EXPECTED_SPLIT_COUNT` y `EXPECTED_SPLITS_SHA256` de forma
deliberada.

### Generar y validar el APK universal (`app-release.apk`)

`scripts/build-apk.mjs` es el camino reproducible del APK que se reparte fuera
de Play —por ejemplo como asset de un release de GitHub—. Ejecuta
`build:store`, sincroniza la web y los plugins nativos con `capacitor sync` y compila con
`./gradlew assembleRelease`, y después valida el archivo: paquete,
`versionCode`, `versionName`, `minSdk`, `targetSdk`, firma v2 con la huella
documentada, `android:debuggable` ausente, `assets/public/index.html` y
`capacitor.config.json` empaquetados, y que el APK sea posterior a
`dist/index.html`. Si algo no coincide, termina con código 1 e imprime el
detalle; al final muestra ruta, fecha, tamaño, SHA-256 y versión.

```bash
bun run apk                                     # compila y valida
bun scripts/build-apk.mjs --no-build            # valida el APK que ya está en disco
bun scripts/build-apk.mjs --copy=dist/papelvivo-1.0.2.apk  # deja una copia con otro nombre
bun scripts/build-apk.mjs --print-tools         # SDK y build-tools que usará la validación
```

Es un APK **universal**: la app es WebView pura, sin librerías nativas, así que
un solo archivo instala en cualquier teléfono y no hace falta el instalador de
splits que pide el `.apks`. La copia a `android/` no usa el shim `cap` de
`node_modules/.bin` (arranca con el `node` del sistema y falla si es antiguo):
invoca el CLI de Capacitor con Bun.

Ojo con la firma: este APK va firmado con la clave de subida, mientras que Play
re-firma el AAB con la clave de Play App Signing. Para quien ya tenga PapelVivo
instalado desde Play, el APK de GitHub no lo actualiza: hay que desinstalar la
versión de Play antes de instalarlo.

### APK universal desde GitHub Actions

El tag y los binarios son dos pasos distintos. El tag no firma nada: valida la
versión y las notas y deja el release **en borrador**, sin secretos. Los
binarios firmados se piden a mano, porque firmarlos depende de claves que el
repositorio puede no tener (y un tag de documentación no tiene por qué dejar un
job en rojo).

| Acción | Workflow | Qué deja |
|---|---|---|
| `git push origin v1.0.2` | `tag-release.yml` | el release en borrador, con las notas y sin adjuntos |
| `gh workflow run android-apk.yml -f tag=v1.0.2` | `android-apk.yml` | el APK adjunto y el release publicado |
| `gh workflow run ios-ipa.yml -f tag=v1.0.2` | `ios-ipa.yml` | el IPA adjunto, si hay certificado y perfil |

`android-apk.yml` no toca el camino del AAB que va a Play: usa
`scripts/build-apk.mjs`, el mismo flujo local, y el release de Play sigue
armándose con `bundleRelease`, `build-apks.mjs` y `release-android.mjs` como
siempre.

El keystore no está en el repo: se carga desde cuatro secretos del repositorio
(*Settings → Secrets and variables → Actions*), que con los cuatro de iOS suman
los ocho que necesitan los dos workflows de firma. La lista de los ocho, qué rompe
cada uno y cómo se publicó `v1.0.2`, en
[Los secretos de firma](RUNBOOK.md#los-secretos-de-firma).

| Secreto | Contenido |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | el `.jks` codificado (`base64 -w0 android/papelvivo-upload.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | contraseña del store |
| `ANDROID_KEY_ALIAS` | alias de la clave (`papelvivo`) |
| `ANDROID_KEY_PASSWORD` | contraseña de la clave |

```bash
base64 -w0 android/papelvivo-upload.jks > /tmp/keystore.b64
gh secret set ANDROID_KEYSTORE_BASE64 < /tmp/keystore.b64
gh secret set ANDROID_KEYSTORE_PASSWORD
gh secret set ANDROID_KEY_ALIAS
gh secret set ANDROID_KEY_PASSWORD
rm /tmp/keystore.b64
```

El workflow escribe `android/papelvivo-upload.jks` y `android/keystore.properties`
en el runner, comprueba con `keytool` que el alias exista y los borra en un paso
`if: always()`. Como el APK se valida contra la huella documentada, si el
secreto trae otra clave el trabajo falla en vez de publicar un APK firmado
distinto.

Antes de compilar verifica que el tag del input coincida con `package.json`
(`v1.0.2` ↔ `1.0.2`) y aborta si no; después deja el APK como artefacto de la
corrida durante 14 días, además de adjuntarlo al release.

```bash
gh workflow run android-apk.yml -f tag=v1.0.2   # compila, adjunta y publica
```

El input acepta `v1.0.2` o `1.0.2`. Antes del checkout el workflow le quita los
espacios, le agrega la `v` si falta y valida la forma `vX.Y.Z`: un valor como
`main` o `latest` falla ahí con un mensaje propio, no con el error de git del
checkout.

El release **nace en borrador**, y quien lo crea es el tag
(`.github/workflows/tag-release.yml`): valida la versión y las notas, y lo deja
con el cuerpo puesto y sin adjuntos. No firma nada ni necesita secretos.
`scripts/publish-release.sh` lo completa y lo publica apenas está
`papelvivo-<versión>.apk`, sin esperar al IPA. El cuerpo del release son las
notas versionadas (`notas-release-v<versión>.md`, al lado del README, con la
misma `v` que el tag). El script las usa en vez de `--generate-notes` —que
dejava sólo «Full Changelog»—, así que hay que escribirlas y commitearlas en el
commit del tag: ese mismo texto es el que exige `tag-release.yml` al empujarlo.
El IPA es opcional; si lo compilás, se suma al mismo release. Los dos workflows
de firma corren ese mismo script, que resuelve cualquier orden de llegada: el del
APK publica, y el del IPA lo toma como éxito tanto si llega antes como si llega
después. Mientras el APK no se suba, el release queda en borrador y sólo lo ven
los que tienen permiso de escritura.

`check:release-notes` —dentro de `verify` y como paso propio en los tres
workflows, siempre antes de publicar nada— controla las tres cosas que hacen que
el cuerpo salga bien:

- que exista `notas-release-v<versión>.md`, con la `v` del tag, en la raíz del
  repositorio;
- que el tag local `v<versión>`, si existe, traiga ese archivo con el mismo
  texto que el árbol: el workflow hace checkout del tag, así que una nota
  editada sin commitear o un tag desactualizado dejarían el texto viejo en el
  release;
- si el tag no apunta a HEAD pero el texto coincide, **no** falla: avisa
  (`⚠ El tag … no apunta a HEAD`) porque el cuerpo del release que se armaría es
  el correcto. Así `verify` no se pone rojo tras cada commit posterior al release.

Cuando falla, el mensaje dice cuál de los tres casos es: si falta el archivo,
se escribe y se commitea; si el texto difiere o el tag no lo incluye, se
commitea la nota y se repunta el tag (`git tag -f -a v<versión> -m
"PapelVivo <versión>" <commit>`). `bun run --bun verify` después de eso es lo
que confirma que quedó alineado.

El paso a paso del primer tag —comprobaciones previas, secretos por workflow,
orden de empuje, qué mirar en cada log y qué hacer si el APK termina antes que
el IPA— está en [RUNBOOK.md](RUNBOOK.md).

### Descargar el APK desde GitHub

Cada release adjunta `papelvivo-<versión>.apk` y su `papelvivo-<versión>.apk.sha256`.

- **Requisitos**: Android 7.0 (API 24) o posterior. No hace falta Play Store ni
  cuenta de Google.
- **No actualiza la app instalada desde Play.** La versión de Play la firma
  Google con Play App Signing y este APK va firmado con la clave de subida
  (huella `3D:07:CB…:13:4A`), así que Android rechaza la instalación encima
  (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Hay que desinstalar primero, y eso
  borra lo guardado en el dispositivo, porque la biblioteca vive solo ahí. Al
  revés pasa lo mismo: volver a la versión de Play exige desinstalar el APK.
- **Verificar el SHA-256** antes de instalar, con el `.apk` y el `.sha256` en la
  misma carpeta:

```bash
sha256sum -c papelvivo-1.0.2.apk.sha256       # Linux
shasum -a 256 -c papelvivo-1.0.2.apk.sha256   # macOS
```

El comando tiene que decir `OK`. Si no coincide, el archivo llegó incompleto o
lo modificó alguien: no lo instales. El `.sha256` se publica junto al `.apk` en
el mismo release, así que alcanza con esos dos archivos.

Para instalar: abrí el `.apk` en el teléfono (permitiendo «instalar apps
desconocidas» para el navegador o el gestor de archivos) o `adb install
papelvivo-1.0.2.apk`.

### Publicar un release sin CI ni CLI

Cuando el APK ya está compilado y firmado a mano, el release se puede armar
entero desde el navegador: hace falta una cuenta con permiso de escritura sobre
el repo y nada más.

1. En el repo, abrí **Releases** → *Draft a new release*.
2. En *Choose a tag* elegí el tag que **ya existe** (`v1.0.2`). No lo crees de
   nuevo: el release cuelga del tag, y recrearlo mueve el commit al que apunta.
3. Título `PapelVivo 1.0.2`, y en la descripción los requisitos y cómo instalar.
4. Arrastrá `dist/papelvivo-1.0.2.apk` y `dist/papelvivo-1.0.2.apk.sha256` a la
   caja de adjuntos. Los dos van al mismo release: el `.sha256` es lo que verifica
   quien lo descarga.
5. *Publish release*.

No hace falta `gh`, ni token, ni que los workflows corran. Si el release ya
existe en borrador —lo deja `tag-release.yml` a propósito, con las notas
puestas—, desde esa misma pantalla se edita y se publica; los adjuntos que
falten se agregan ahí mismo.

### IPA de iOS desde GitHub Actions

`.github/workflows/ios-ipa.yml` corre en `macos-latest`: `build:store`,
`capacitor sync ios`, `xcodebuild archive` con firma manual y
`xcodebuild -exportArchive`. Adjunta `papelvivo-<tag>.ipa` al release del tag
—que ya publicó el workflow del APK si llegó primero— y lo deja como artefacto
de la corrida durante 14 días.

Como el del APK, no se dispara con el tag: se pide a mano con `gh workflow run
ios-ipa.yml -f tag=<tag>` o *Run workflow* escribiendo el tag en el campo.

El proyecto usa SwiftPM (`CapApp-SPM`), así que no hay `pod install`. Para que
`xcodebuild` pueda archivar sin Xcode abierto, el esquema `App` queda compartido
en `ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme`.

#### Secretos que hay que cargar

*Settings → Secrets and variables → Actions.*

| Secreto | Contenido |
|---|---|
| `IOS_CERTIFICATE_P12_BASE64` | certificado `.p12` (certificado + clave privada) en base64 |
| `IOS_CERTIFICATE_PASSWORD` | contraseña del `.p12` |
| `IOS_PROVISIONING_PROFILE_BASE64` | archivo `.mobileprovision` en base64 |
| `IOS_TEAM_ID` | Team ID de 10 caracteres (*developer.apple.com → Membership*) |

Variable opcional del repositorio: `IOS_EXPORT_METHOD` con `ad-hoc` (por
defecto), `development` o `app-store-connect`.

Cómo generarlos, cargarlos por `gh` sin que los valores pasen por la pantalla y
comprobar que quedaron: [Los secretos de firma](RUNBOOK.md#los-secretos-de-firma).

#### Qué certificado y qué perfil, según el método

| Método | Certificado | Perfil | Sirve para |
|---|---|---|---|
| `ad-hoc` | **Apple Distribution** | **Ad Hoc** | instalar el IPA en iPhone/iPad con UDID registrado |
| `development` | **Apple Development** | **iOS App Development** | probar en tus dispositivos de desarrollo |
| `app-store-connect` | **Apple Distribution** | **App Store** | subir a TestFlight o a la App Store |

El nombre del perfil no se escribe a mano: el workflow lo lee del propio
`.mobileprovision` (campo `Name`) y lo pasa a `PROVISIONING_PROFILE_SPECIFIER`.
El perfil tiene que corresponder al bundle `com.papelvivo.app` **y** al
certificado cargado.

Antes de compilar, el workflow comprueba eso mismo y falla con un mensaje claro
si el `.p12` no dejó ninguna identidad de firma válida (certificado caducado o
sin clave privada; se cuentan todas, así que «Apple Distribution», «iPhone
Distribution» y «Apple Development» sirven por igual), si el perfil es de otro
bundle, si ya caducó o si el método
es `ad-hoc` y el perfil no tiene `ProvisionedDevices` —un perfil de App Store no
instala por ad-hoc, aunque el nombre engañe—.

#### Cómo exportarlos

```bash
# Certificado: Llavero → Mis certificados → exportar como .p12 con contraseña
base64 -w0 Certificados.p12 > cert.b64        # macOS: base64 -i Certificados.p12 -o cert.b64
base64 -w0 perfil.mobileprovision > perfil.b64

gh secret set IOS_CERTIFICATE_P12_BASE64 < cert.b64
gh secret set IOS_CERTIFICATE_PASSWORD
gh secret set IOS_PROVISIONING_PROFILE_BASE64 < perfil.b64
gh secret set IOS_TEAM_ID
gh variable set IOS_EXPORT_METHOD --body ad-hoc
rm cert.b64 perfil.b64
```

El perfil se descarga de *developer.apple.com → Certificates, Identifiers &
Profiles → Profiles* (no desde Xcode, que lo genera con otro nombre).

Ese circuito asume un Mac con el certificado en el Llavero. Sin Mac se hace todo
igual desde Linux con `openssl` —clave privada y CSR, `.cer` → `.p12`, y el
perfil se inspecciona con `openssl smime`—; el paso a paso, con las mismas
comprobaciones que hace el runner, está en [Los secretos de firma](RUNBOOK.md#los-secretos-de-firma).

#### Cómo se instala el IPA

- **Ad Hoc**: Apple Configurator, Xcode → *Window → Devices and Simulators*, o
  un manifiesto `itms-services`. Solo en dispositivos cuyo UDID esté dentro del
  perfil (100 por año de cuenta).
- **Development**: solo en dispositivos registrados, con el perfil de
desarrollo y el certificado de desarrollo.
- Sin Apple Developer Program (99 USD/año) no hay Apple Distribution ni
  perfiles: el trabajo se detiene en «Comprobar los secretos de firma» antes de
  gastar minutos de macOS.

La versión sale de `package.json` y la inyecta `ios-ipa.yml` al archivar, sin
tocar el proyecto: `xcodebuild archive` recibe `MARKETING_VERSION=1.0.2` y
`CURRENT_PROJECT_VERSION=10002`, el mismo número que el `versionCode` de Android.
El `.pbxproj` conserva `1.0` y `1` como valores de reserva, para compilar a mano
desde Xcode sin pasar por el workflow. El llavero temporal, el perfil instalado y
`build/` se borran en un paso `if: always()`.

### Clave de subida: respaldo y rotación

El proyecto tiene una sola clave de subida para `com.papelvivo.app`:
`android/papelvivo-upload.jks` (PKCS12, RSA 4096, 10.000 días), con alias
`papelvivo` y sus datos en `android/keystore.properties`. Ambos están en
`.gitignore` y con permisos 600. No hay otra clave de subida en el repositorio;
si aparece una clave anterior de la cuenta, hay que reemplazar **los dos**
archivos por esa y volver a firmar.

Huella SHA-256 del certificado de subida actual:

```text
3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A
```

Esa es la huella de la clave que firma hoy. Después de una rotación,
reemplazala por la nueva sólo cuando el AAB nuevo esté validado; hasta entonces
conservá esta para comparar.

El AAB de `android/app/build/outputs/bundle/release/app-release.aab` está
firmado con esa misma huella. Este comando la verifica y falla si no coincide,
sin pedir ni imprimir contraseñas:

```bash
set -euo pipefail

AAB=android/app/build/outputs/bundle/release/app-release.aab
# Actualizá esta constante junto con la huella de arriba al rotar la clave.
EXPECTED='3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A'
KEYTOOL="${JAVA_HOME:+$JAVA_HOME/bin/}keytool"

actual=$("$KEYTOOL" -J-Duser.language=en -J-Duser.country=US \
  -printcert -jarfile "$AAB" \
  | awk '/SHA256:/ {sub(/^.*SHA256:[[:space:]]*/, ""); print; exit}' \
  | tr -d '\r' \
  | tr '[:lower:]' '[:upper:]')

if [ "$actual" != "$EXPECTED" ]; then
  printf 'AAB fingerprint mismatch\nexpected: %s\nactual:   %s\n' "$EXPECTED" "$actual" >&2
  exit 1
fi

printf 'AAB fingerprint OK: %s\n' "$actual"
```

**Respaldo.** Guardá una copia cifrada de `papelvivo-upload.jks` **y**
`keystore.properties` fuera del repositorio; la contraseña va aparte, en un
gestor de contraseñas. Por ejemplo:

```bash
tar -czf - android/papelvivo-upload.jks android/keystore.properties \
  | gpg --symmetric --cipher-algo AES256 -o /ruta/segura/papelvivo-upload.tar.gz.gpg
```

Hacé dos copias en soportes distintos (una offline), verificá que se pueden
descifrar y restaurá ambas en `android/` en un directorio temporal para
comprobar la huella antes de darlas por buenas. Nunca subas el `.jks`, el
`.properties` ni la contraseña al repositorio o a un chat.

**Rotación.** Si la clave se pierde o se compromete, y Play App Signing está
activo, la clave de app sigue administrada por Google: se solicita el reset de
la clave de subida en Play Console → app → *Test and release* → *Setup* →
*App integrity* → *App signing*, se genera una nueva y se sube un AAB firmado
con ella. La clave de subida anterior deja de valer; los usuarios no pierden la
app porque la clave de firma de la app no cambia.

No generes la clave nueva sobre `android/papelvivo-upload.jks` mientras el
alias `papelvivo` ya exista: `keytool -genkeypair` falla con «alias already
exists» y no hay que tocar el archivo que todavía firma la app. Usá un archivo
nuevo o mové el anterior antes de generar.

**Opción recomendada: archivo nuevo.**

```bash
keytool -genkeypair -v \
  -keystore android/papelvivo-upload-rotada.jks \
  -alias papelvivo \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storetype PKCS12 \
  -dname "CN=PapelVivo, OU=Android, O=PapelVivo, L=Madrid, C=ES"
chmod 600 android/papelvivo-upload-rotada.jks
```

Actualizá `android/keystore.properties` para que apunte al archivo nuevo.
`storeFile` se resuelve relativo a `android/`:

```properties
storeFile=papelvivo-upload-rotada.jks
storePassword=<contraseña nueva>
keyAlias=papelvivo
keyPassword=<contraseña nueva>
```

Si preferís conservar el nombre original, mové el archivo viejo **antes** de
generar:

```bash
mv android/papelvivo-upload.jks android/papelvivo-upload-anterior.jks
```

Y después generá con el mismo comando, cambiando `-keystore` por
`android/papelvivo-upload.jks`; en `keystore.properties` dejá
`storeFile=papelvivo-upload.jks` y actualizá las contraseñas.

Dejá la huella nueva para comparar antes de subir el AAB:

```bash
keytool -J-Duser.language=en -list -v \
  -keystore android/papelvivo-upload-rotada.jks \
  -alias papelvivo | sed -n '/SHA256:/p'
```

Anotá esa huella en la sección «Huella SHA-256 del certificado de subida
actual» y comparala con la que muestra Play Console. Si usaste el nombre
original, cambiá la ruta del comando por `android/papelvivo-upload.jks`. No
borres el `.jks` anterior ni la huella vieja hasta que Play Console acepte el
AAB firmado con la clave nueva. Si Play App Signing **no** está activo, la
clave de subida es también la única clave de la app: perderla impide publicar
actualizaciones, así que el respaldo es obligatorio antes del primer envío.
Cuando confirmes la rotación, actualizá también la viñeta **Firma** y el ejemplo
de **Respaldo** para que apunten al archivo nuevo.

**Play App Signing.** La configuración local está lista y el AAB actual firma
con la huella de arriba, pero la inscripción en Play App Signing no se puede
verificar desde el repositorio: hay que confirmarla en Play Console, en
*App integrity* → *App signing*, y comparar el certificado de subida con esa
huella. Hasta esa comprobación externa, el AAB no se da por aprobado.

## Build de tienda (Google Play / App Store)

Las tiendas revisan el contenido precargado de la app, no sólo las intenciones.
Por eso existe una build paralela que no incluye los portales de descarga y que
aborta si algo de eso se cuela en el bundle. La build personal (sin
`--mode store`) sigue saliendo con ePubLibre y Z-Library para uso local y
sideload, pero **no es la que se publica**: el sitio público sirve la build de
tienda (ver «Decisión: el sitio público sirve la build de tienda»).

Los dominios de esos portales no se versionan: viven en
`src/data/webPortals.local.ts`, un archivo ignorado por git. El repositorio
guarda sólo los marcadores que vigila el guard (`src/data/portalMarkers.ts`) y un
sustituto vacío con la misma forma (`src/data/webPortals.local.empty.ts`). Sin el
archivo local, el navegador integrado arranca sin accesos precargados: es el
estado de un clon nuevo y de CI. Ver «Portales de descarga: qué se versiona».

Se activa con la variable `VITE_STORE_BUILD=true`, definida en `.env.store` y
leída en `src/config/storeBuild.ts` (`IS_STORE_BUILD`). No hay que exportar nada
a mano: `vite build --mode store` carga ese archivo solo.

```bash
bun run --bun build:store   # web de tienda en dist/ (con la comprobación)
bun run --bun cap:sync      # ídem + copia a android/ e ios/ (el que va al AAB)
```

**Nota sobre Bun/Node en esta máquina:** el `node` del sistema es v10, demasiado
viejo para Vite y las dependencias actuales: `vite` y `tsc` abortan al arrancar
con errores de sintaxis. Por eso los comandos se ejecutan a través de
Bun, el runtime ya instalado en este equipo: `bun run --bun …`. En una máquina con Node
20 o superior los scripts de Vite corren con `npm run …`, pero `cap:sync`
delega en `bun run build:store`, así que necesita Bun instalado.

Hay **una sola definición** de la build de tienda: `build:store`. Los scripts de
sincronización sólo la encadenan, sin copiar el comando:

| Script | Qué ejecuta |
| --- | --- |
| `build:store` | `vite build --mode store` (con el guard) |
| `cap:sync` | `bun run build:store && cap sync` |
| `cap:sync:store` | `bun run cap:sync` (alias real, sin comandos duplicados) |
| `cap:sync:personal` | `vite build && cap sync` (build personal, no se firma) |

`cap:sync` compila **siempre** en modo tienda: el AAB nunca debe salir de la
build personal. Si el guard aborta la compilación, la cadena se corta y
`cap sync` no llega a copiar nada a `android/` ni `ios/`.

### Portales de descarga: qué se versiona

Los dominios, espejos, etiquetas y placeholders de los portales viven fuera del
repositorio, en `src/data/webPortals.local.ts`. Git lo ignora: el repositorio es
público y no tiene por qué publicar los dominios de sitios de descarga. Lo que sí
se versiona es la forma del módulo y lo que necesita el guard.

| Archivo | ¿Versionado? | Qué tiene |
| --- | --- | --- |
| `src/data/portalMarkers.ts` | sí | `PORTAL_MARKERS`: las seis cadenas que el guard busca en el `dist` |
| `src/data/webPortals.ts` | sí | la lógica: arma accesos, subtítulos, espejos y el buscador de reserva |
| `src/data/webPortals.local.empty.ts` | sí | el sustituto vacío, con la misma forma y sin dominios |
| `src/data/webPortals.local.ts` | **no** | dominios, espejos, plantillas y placeholders reales |

Para tener los accesos precargados en la build personal, partí del sustituto:

```bash
cp src/data/webPortals.local.empty.ts src/data/webPortals.local.ts
# completá origins, hosts, hostLabels, libraryMirrors, urlExample y urlPlaceholder
```

`vite.config.ts` resuelve `#portals-local` al archivo local si existe y al
sustituto si no; `tsconfig.json` repite la regla en `paths`, así que `tsc` compila
en las dos situaciones. La build de tienda no toca ninguno de los dos: con
`--mode store` el alias `#web-portals` ya apunta a `webPortals.empty.ts` y el
guard no deja pasar ni una mención.

### Qué cambia respecto de la web

| Aspecto | Web (`build`) | Tienda (`build:store`) |
| --- | --- | --- |
| Accesos precargados | ePubLibre y Z-Library | lista vacía: sólo los que agregue el usuario |
| Cinta «Accesos:» | siempre (hay 2 precargados) | sólo cuando el usuario agrega alguno |
| Barra de espejos Z-Library | visible al navegar Z-Library | desactivada |
| Búsqueda de texto libre | ePubLibre | DuckDuckGo |
| Selector de portal | presente | oculto (no hay portales) |
| Copia de la pantalla de inicio | «Abre ePubLibre o Z-Library desde aquí…» | «Añade el sitio de lectura o descarga que prefieras…» |
| Placeholder de la barra de direcciones | los dominios de los accesos precargados | «Escribe una URL o busca un libro…» |
| Ejemplo de URL inválida | el dominio del portal precargado | `https://standardebooks.org` |
| Comprobación automática | no aplica | aborta si aparece **cualquier** mención a portales o IA |
| Biblioteca de ejemplo | 4 libros con sus portadas | arranca vacía: sin textos ni imágenes de demostración |
| Estadísticas de ejemplo | semana de 7 días y 4 semanas de historial | arrancan vacías: sólo cuentan los minutos leídos de verdad |
| PWA: service worker, workbox, manifest y `_redirects` | incluidos | no se empaquetan |

El peso también se recorta: con `--mode store` Vite resuelve `#initial-library`
a `src/data/library.empty.ts`, `#pwa` a `src/pwa.empty.ts` y `#default-stats` a
`src/data/defaultStats.empty.ts`, el plugin
`copy-unbundled-src-assets` saltea las siete imágenes que sólo usaba la
biblioteca de ejemplo (portadas y páginas de los libros demo) y
`storeDropWebLeftovers` borra del `dist` el `sw.js`, los `workbox-*.js`, el
`manifest.webmanifest` y el `_redirects` del hosting web. Quedan las imágenes de
los tutoriales y la portada de respaldo de los libros importados: el AAB pasa de
10,8 MB a 6,0 MB. Con `PV_DEMO=1` se arma la build de tienda **con** la
biblioteca de ejemplo, útil para trabajar en local. La ficha de Play no usa esa
build: las capturas de `play-store/` salen de la build de tienda normal, con
contenido real importado, para no prometer libros que la app instalada no trae.

Todo el modo tienda sale de un par de constantes en `vite.config.ts`, no de una
condición repetida en cada plugin:

| Constante | Vale | Qué controla |
| --- | --- | --- |
| `isStoreMode` | `mode === 'store'` | `#web-portals` → `webPortals.empty.ts` y el guard de portales. Sigue activa con `PV_DEMO=1`: una captura tampoco debe nombrar un portal. |
| `isStoreBundle` | `isStoreMode && !process.env.PV_DEMO` | `disable` de `VitePWA`, los alias `#initial-library`, `#pwa` y `#default-stats`, el filtro de imágenes demo y los plugins de limpieza y verificación del `dist`. |

Importa que sean dos y no una: si el guard de portales dependiera de
`isStoreBundle`, una build `PV_DEMO=1` —la que sirve para trabajar con la
biblioteca de ejemplo— se quedaría sin la red que impide nombrar un portal; y si
todo dependiera de `isStoreMode`, `PV_DEMO=1` no podría traer la demo.

### Comprobación automática

La garantía es estructural: con `--mode store` Vite resuelve `#web-portals` a
`src/data/webPortals.empty.ts`, así que el módulo con los portales (accesos,
espejos, ids, etiquetas y plantillas de búsqueda) **no entra al grafo de
módulos**. El código que los usa queda detrás del flag y sus cadenas llegan
vacías: `PORTAL_IDS`, `PORTAL_NAMES`, `PORTAL_SEARCH_TEMPLATES`,
`PORTAL_SUBTITLES`, `PORTAL_URL_EXAMPLE`, `ZLIBRARY_MIRRORS_LABEL` y
`portalFallbackSearch()`.

Encima de eso, `build/storeBundleGuard.ts` corre en `closeBundle` sólo en modo
`store` como segunda red. Recorre **todo** el `dist` (`.js`, `.mjs`, `.cjs`,
`.html`, `.css`, `.json`, `.webmanifest`, `.svg`, `.txt`) y **falla la build**
(exit 1, con archivo y extracto) si encuentra una sola ocurrencia de la lista
`PORTAL_MARKERS` de `src/data/portalMarkers.ts` —`epublibre`, `z-library`,
`zlibrary`, `z-lib`, `singlelogin`, `1lib`— sin importar si es un dominio, un
id interno como `'epublibre'`, una clave de objeto o una etiqueta como
`«Z-Library»`.

El mismo guard revisa `build/aiAgentMarkers.ts` y aborta si aparece una marca
inequívoca de un agente o proveedor de IA: `Freebuff`, `Codebuff`, `OpenAI`,
`ChatGPT`, `Codeium`, `Anysphere`, `Replit`, `Tabnine`, `Sourcegraph`,
`DeepSeek`, `Qwen`, `Ollama`, `Midjourney`, `Bolt.new`, `v0.dev`,
`Stability AI`, `Google AI`, `Azure OpenAI`, `AWS Bedrock` y `Amazon Q`.
Las marcas que también son palabras o nombres comunes —`aider`, `lovable`,
`devin`, `gemini`, `mistral`, `claude`, `copilot`, `windsurf`, `codex`,
`perplexity`, `cohere`, `grok`, `anthropic`— sólo se detectan con su dominio o
contexto de marca (`aider.chat`, `lovable.dev`, `gemini.google.com`,
`GitHub Copilot`, etc.). `Cursor`, `xAI` y `Hugging Face` se buscan con
capitalización de marca; se excluye la fuente `TeX Gyre Cursor` de PDF.js para
no rechazar CSS legítimo.

El guard también aborta si `mode` no es `store` o `VITE_STORE_BUILD` no es
`true` (misma condición que `IS_STORE_BUILD`), si no hay nada que revisar y no
opina cuando la compilación falló: en ese caso el `dist` es de una build
anterior y no se declara limpio. El mensaje final en verde es
`✔ Build de tienda limpia: cero menciones a portales o IA en el bundle.`

La lista de portales es única: `play-store/capture.mjs` importa `PORTAL_MARKERS` para
rechazar capturas cuya interfaz nombre un portal, así que agregar un portal en
`webPortals.ts` endurece las dos comprobaciones a la vez.

### Recorte verificado

`build/storeDistGuard.ts` es la tercera red: el recorte tiene que verse en el
`dist` ya escrito, no sólo en la intención de los plugins. Corre último en la
build de tienda —después de `storeDropWebLeftovers`, así no revisa archivos que
están por borrarse— y **falla la compilación** si reaparece cualquiera de estos:

- `sw.js`, `_redirects` o `manifest.webmanifest` en la raíz del `dist`;
- cualquier `workbox-*.js`;
- cualquiera de las siete imágenes de la biblioteca de ejemplo dentro de
  `dist/src/assets/images`;
- un `index.html` que siga enlazando `manifest.webmanifest`.

El fallo nombra archivo por archivo: `✖ La build de tienda volvió a incluir
restos web o la biblioteca de ejemplo; se abortó la compilación.` y debajo la
lista de restos encontrados. En verde imprime `✔ Build de tienda sin restos web
ni biblioteca de ejemplo.` Como el guard de portales, no opina cuando la
compilación anterior falló (ese `dist` es viejo y no se declara limpio). Se
ejecuta en `build:store` y por lo tanto también en `release:android`, que pasa
por `cap:sync`.

Las listas tampoco se repiten: `STORE_WEB_LEFTOVERS`, `WORKBOX_PATTERN` y
`DEMO_IMAGE_FILES` se exportan desde `build/storeDistGuard.ts`, y
`storeDropWebLeftovers` borra con esas mismas tres —el array de nombres, el
patrón de workbox y el filtro de imágenes—, así que agregar un resto web a la
lista hace que se borre **y** que la guarda lo exija con un solo cambio.

### Orden de publicación

La ficha y los formularios van **antes** de la prueba cerrada: sin ellos Play
Console no deja crear el release del track de pruebas y los 14 días no empiezan
a correr.

1. Cuenta de desarrollador verificada y web publicada con
   `https://<tu-dominio>/privacidad` (la URL es obligatoria para completar los
   formularios).
2. Ficha completa: icono 512, gráfico 1024×500 sin alfa, 5 capturas de teléfono
   y 2 de tablet de `play-store/`, descripción corta y larga, correo de
   contacto. No debe nombrar portales de descarga: la política de propiedad
   intelectual mira la ficha además del binario.
3. App content: política de privacidad (URL), Data safety ("no se recopilan ni
   comparten datos"), clasificación de contenido, público objetivo (13+) y
   declaraciones.
4. Binario: `bun run --bun cap:sync` (no `cap:sync:personal`) y confirmar
   `✔ Build de tienda limpia`; probar en el dispositivo que la búsqueda va a
   DuckDuckGo y que el Navegador arranca sin tarjetas precargadas; subir
   `versionCode` y `versionName` en `android/app/build.gradle`; firmar con el
   keystore de upload (fuera del repo) y dejar que Play App Signing administre
   la clave de app.
5. Prueba interna con ese AAB (instalación real, arranque sin red).
6. Prueba cerrada de 12+ testers × 14 días: **sólo se puede crear el release
   cuando los pasos 2 y 3 están completos**, y el plazo corre desde que el
   release existe. Sumar 14–15 personas para cubrir bajas.
7. Solicitud de acceso a producción, revisión de Google y rollout escalonado
   (10 % → 50 % → 100 %).

## Web pública y URL de privacidad

### Decisión: el sitio público sirve la build de tienda

El sitio que se publica —y que Play Console usa como URL de la app y de la
política— es **siempre la build de tienda** (`bun run --bun build:store`), la
misma que va al AAB: sin ePubLibre ni Z-Library precargados, sin espejos y con
el guard de portales en verde. No es una preferencia estética:

- la URL llega desde la ficha de Play y desde la revisión; si ahí aparecieran
  portales de descarga, el contenido publicado contradiría la declaración de la
  ficha («la app no incluye accesos a sitios de descarga») y expone la cuenta a
  un rechazo o a una retirada;
- la política de privacidad vive en el mismo despliegue, así que la URL que se
  declara en Play debe seguir sirviendo la app limpia y su `/privacidad`;
- las capturas de la ficha también se generan con esa build, de modo que la
  tienda, el sitio y las capturas muestran lo mismo.

La build personal con portales es para uso local (`bun run dev`), sideload
(`bun run cap:sync:personal`) y pruebas propias. **Si se quiere publicar esa web
completa, va en otro proyecto de Sites con su propio `siteId` y su propio
dominio**, nunca reemplazando `papelvivo-4f4eqc.freebuff.site` ni enlazándose
desde Play Console.

Antes de desplegar, la comprobación es la de siempre: `build:store` tiene que
terminar en verde (el guard aborta si encuentra `epublibre`, `z-library`,
`zlibrary`, `z-lib`, `singlelogin` o `1lib` en `dist`). Si el guard falla, no se
publica: se corrige la fuga.

La web publicada sirve esa build de tienda y resuelve cualquier ruta de la SPA
con `index.html`, así que la política responde al entrar directo, al recargar y
desde un enlace externo:

- **URL que se declara en Play Console hoy:**
  <https://earenbaz80.github.io/PapelVivo/privacidad/> (la política sola, en
  GitHub Pages; ver «Política en GitHub Pages»)
- Sitio completo (misma app de tienda): <https://papelvivo-4f4eqc.freebuff.site>

#### Dominio propio (`papelvivo.app`)

La URL de marca prevista es **<https://papelvivo.app/privacidad>** (sitio:
<https://papelvivo.app>). Hoy el dominio no está registrado ni delegado
(`NXDOMAIN`, sin registro RDAP), así que **no se puede declarar en la ficha**:
Play rechaza una URL que no responde y la revisión queda bloqueada. Mientras
tanto la URL declarada es la de GitHub Pages, que ya responde 200.

**Los valores de DNS los da Sites, no este README.** En el panel, cada hostname
muestra su propio destino, y el del raíz no sirve para `www`. La documentación
de Sites pide cargar exactamente esos registros y dejar intactos los que el
panel no menciona (<https://docs.freebuff.page/custom-domains/>).

Qué cargar en el registrador cuando Sites los muestre:

| Hostname | Tipo | Nombre | Valor |
|---|---|---|---|
| raíz | `CNAME` (o `ALIAS`/`ANAME`) | `@` | el destino que muestra Sites para `papelvivo.app` |
| raíz, si no ofrece CNAME | `A` y `AAAA` | `@` | las direcciones que muestra Sites |
| `www` | `CNAME` | `www` | `papelvivo.app`, o el destino que muestre Sites para ese hostname |
| verificación | `TXT` | el nombre que indique Sites | sólo si el panel lo pide |

- **El raíz no acepta CNAME en todos los registradores.** Si el tuyo no hace
  *flattening* ni soporta `ALIAS`/`ANAME` y Sites no da `A`/`AAAA`, la salida es
  mover el DNS a Cloudflare (gratis): ahí el CNAME del raíz se aplana solo.
- **No borres los registros que Sites no menciona** (MX, TXT de correo, etc.).
- `.app` está en la lista HSTS preload de Google: el navegador **no** intenta
  HTTP, así que hasta que Sites emita el certificado la URL no abre de ninguna
  forma. Eso no es un fallo de DNS.
- `www` y el raíz son registros separados y Play declara **sólo** el raíz.

Pasos, en este orden:

1. Registrar `papelvivo.app`.
2. Sites → proyecto **PapelVivo** → *Domains*: agregar `papelvivo.app` y
   `www.papelvivo.app`, y anotar el destino que devuelve cada uno.
3. Cargar esos registros en el registrador (tabla de arriba).
4. Esperar la propagación (de minutos a 24-48 h) y el certificado.
5. Verificar con el checker y con `curl` (abajo).
6. **Sólo si da 200:** cambiar la declaración de privacidad en Play Console y
   la «URL que se declara» de este README.

**Verificación.** `scripts/check-public-privacy.mjs` hace el recorrido completo:
DNS del raíz, certificado, `GET /privacidad`, `Content-Type`, que el HTML y los
bundles no nombren portales, y qué hace `www` con esa ruta.

```bash
# recorrido completo (www se comprueba sólo si el raíz es un dominio raíz)
bun scripts/check-public-privacy.mjs https://papelvivo.app

# sin comprobar www, mientras no esté configurado
bun scripts/check-public-privacy.mjs https://papelvivo.app --no-www

# con un www concreto
bun scripts/check-public-privacy.mjs https://papelvivo.app --www=https://www.papelvivo.app

# la comprobación mínima que decide el paso a Play
curl -sS -o /dev/null -w '%{http_code}\n' https://papelvivo.app/privacidad
```

Salida esperada cuando esté listo (así se ve hoy la URL publicada):

```
✓ DNS papelvivo.app: A …, AAAA …
✓ Certificado papelvivo.app: CN=…, emisor=…, caduca … (N días)
✓ GET /privacidad: HTTP 200
✓ Content-Type: text/html
✓ Marcadores de portales: ninguno en HTML ni en N asset(s)
✓ Assets JS/CSS legibles: N asset(s) leídos
✓ www: …

Todo correcto.
```

Hoy, sin DNS, el checker sale con código 1 y un solo fallo (`DNS
papelvivo.app`); `www` aparece como aviso porque es opcional y Play declara una
sola URL. Ese resultado es el estado correcto, no un error del script.

El despliegue no cambia: sigue siendo la build de tienda con `sites.app.json`.

```bash
bun run --bun cap:sync      # deja dist/ con la build de tienda
python3 sites/prepare.py    # arma sites/app/ (imágenes de muestra a 900 px)
```

`sites/prepare.py` produce 52 archivos y 5,31 MiB (mebibytes; 1 MiB = 1.048.576
bytes, equivalentes a 5,56 MB decimales): publicar el `dist/` completo (8,4 MiB)
lo rechaza Cloudflare (error 100324, demasiados archivos),
y los originales de `dist/src/assets/images` (4,9 MiB) sólo hacen falta como
copias optimizadas.

**El único manifiesto válido es `sites.app.json`** (worker `sites/worker.js` con
fallback de rutas + `assetsDirectory: "./sites/app"`). Se despliega en el hosting
del proyecto y `sites/app/` queda en `.gitignore`. No existe ni se debe recrear un
manifiesto que apunte a `./dist` completo: haría fallar el deploy con el mismo
error 100324.
Para actualizar la política: compilar, `sites/prepare.py` y desplegar con
`sites.app.json`.

#### Política en GitHub Pages

La política vive en <https://earenbaz80.github.io/PapelVivo/privacidad/>
—responde 200; sin barra final da 301— y esa es la URL que declara la ficha.

**Una sola vía: GitHub Pages en modo legacy, rama `main`, carpeta `/docs`**, con
`https_enforced`. El HTML de `docs/` es la copia publicada y se regenera con el
script; no hay workflow de Pages, así que nada puede quedar peleado con esa
configuración. Los commits de `docs/` que ya están en el remoto se hicieron con
la API de GitHub porque en esta máquina no hay credenciales para `git push`.

Qué hay en `docs/`:

- `docs/index.html` — portada con el enlace a la política;
- `docs/privacidad/index.html` (español) y `docs/privacidad/<código>/` para
  en, de, fr, it y pt;
- `docs/.nojekyll` — para que Pages no procese nada con Jekyll.

Las capturas y las comparativas de tipografía que vivían en `docs/capturas-*/` y
`docs/tipografias/` salieron del repositorio: eran 50 archivos (12 MB) que ningún
HTML referenciaba —tres `.jpg` eran la misma comparativa que su `.png`, a menor
resolución, y `verificacion-recorte-es.png` era byte a byte igual a
`capturas-idiomas/biblioteca-es.png`— y viajaban al sitio público sin que nada las
enlazara. Las copias siguen en local, en `capturas-revision/`, que git ignora.

Para cambiar el texto:

```bash
bun scripts/build-privacy-page.mjs --out docs   # regenera los seis idiomas
git add docs && git commit -m "docs: actualizar la politica publicada"
```

El script sólo borra `docs/privacidad/` antes de escribir, así que `index.html` y
`.nojekyll` no se tocan.

`bun run verify` incluye `check:privacy-docs`: regenera la página en un
directorio temporal y falla si `docs/` difiere —falta un archivo, sobra una
traducción que ya no está en el contenido o el HTML quedó viejo—, así que la
política publicada no puede desincronizarse de `src/i18n/privacyContent.ts` sin
que el chequeo lo diga.

Para verlo en local, sin publicar nada:

```bash
bun run privacy:page                        # deja pages-dist/
python3 -m http.server -d pages-dist 8000   # http://127.0.0.1:8000/privacidad/
```

La URL se declara **con barra final**: sin ella Pages responde 301 hacia la
variante con barra.

**Si algún día se pasa a GitHub Actions** (build en CI en vez de HTML
comprometido), el orden importa: primero desplegar para que la política quede
servida por Actions y sólo después cambiar *Settings → Pages → Source*; al
revés, la URL que declara Play queda en 404 hasta el primer despliegue.

## Política de privacidad (`/privacidad`)

La app incluye la política como página propia, no como PDF ni documento aparte:
`src/components/PrivacyView.tsx`, servida en `/privacidad` (y también en
`#/privacidad`), enlazada desde **Ajustes → Privacidad y datos**. El texto
describe el comportamiento real del código:

- datos guardados **sólo en el dispositivo** (libros importados y portadas,
  progreso, marcadores, subrayados, notas, colecciones, ajustes, estadísticas,
  diccionarios instalados y accesos del navegador) en `localStorage` e IndexedDB;
- **sin cuentas, sin analítica, sin publicidad ni rastreadores**;
- las únicas salidas a internet, todas iniciadas por el usuario: el navegador
  integrado y el motor TTS del sistema. Los diccionarios y las tipografías van
  dentro del paquete, así que la consulta de una palabra nunca sale del
  dispositivo;
- tipografías empaquetadas (sin peticiones a Google Fonts), único permiso
  `INTERNET` y cómo borrar los datos (desinstalar o limpiar los datos de la app).

**URL para Play Console**: la del despliegue web, `https://<tu-dominio>/privacidad`.
`public/_redirects` ya incluye el fallback a `index.html` que necesitan Netlify y
Cloudflare Pages; en otros hosts hay que activar la reescritura de rutas del SPA.

## Assets de la ficha (Google Play)

`play-store/` contiene lo que se sube a la ficha, generado desde la **build de
tienda** para que ninguna imagen nombre portales de descarga:

- `phone/*.png` — 6 capturas 1188×2112 (estantería vacía, biblioteca con libros
  importados, lector, tipografía, estadísticas y ajustes). El nombre del archivo
  dice qué pantalla muestra, y la primera es el estado real de una instalación
  recién hecha.
- `tablet-7/*.png` y `tablet-10/*.png` — 3 capturas cada uno, 1200×1920 y 1920×1200
  (biblioteca, lector y estadísticas; en 10" apaisado el lector muestra el pliego).
- `feature-graphic-1024x500.png` — gráfico destacado (PNG, sin transparencia).
- `textos/` — la ficha escrita, que es lo único que no se puede regenerar:
  `descripcion-corta.txt` (≤80 caracteres) y `descripcion-larga.txt` (≤4000).
- `ficha/` — **generada** por `python3 play-store/prepare-listing.py` y fuera de
  git (`.gitignore`): contiene el `icono-512x512.png`, la copia del gráfico
  destacado, las capturas en RGB con los nombres que espera la consola y los
  textos copiados de `textos/`. El script valida 320–3840 px por lado, la
  proporción 1:2–2:1 y los largos de los textos, y falla si algo queda fuera.
  Como no se versiona, cada captura existe una sola vez en el repositorio.

**Declaración de recursos de IA.** Ningún recurso visual de la ficha sale de
un generador de imágenes: el ícono es el render del SVG vectorial
`public/icon.svg` (reducido a 512 desde `assets/icon.png`), el gráfico
destacado lo compone `play-store/compose.py` con Pillow a partir de una
captura real y de las tipografías de la app, y las capturas muestran la app
funcionando. Por eso el paso «Opinión → Declaración de recursos de IA» de Play
Console se responde «No etiquetar recursos», y no hay que deducirlo del código
cada vez.

**Declaraciones de «Contenido de la app».** Las diez respuestas cargadas en la
consola —ID de publicidad, clasificación IARC, seguridad de los datos, público
objetivo, apps de salud, anuncios, detalles de acceso, política de privacidad,
funciones financieras y apps gubernamentales—, con la fecha de verificación y
el motivo detrás de cada una, están en
`play-store/declaraciones-app-content.md`. Ese archivo también dice cuándo hay
que rehacer cada declaración si la app cambia.

`fixtures/` guarda los libros de prueba que se importan antes de capturar:
`el-faro-y-la-marea.epub` (prosa) y tres cómics CBZ. El texto y las
ilustraciones son propios, sin obra ni portadas de terceros, y se regeneran con
`bun play-store/fixtures/make-fixtures.mjs`.

Las capturas no usan la biblioteca de ejemplo —la build de tienda no la trae—
sino que importan esos libros por el mismo `input` que usa el usuario, así que
la estantería que muestra la ficha es una estantería real después de importar.
Si una importación no llega a la biblioteca, `capture.mjs` falla en vez de
capturar una pantalla vacía.

La captura de estadísticas tampoco lleva minutos inyectados: la build de tienda
arranca sin historial porque `#default-stats` sustituye la semana de ejemplo por
`src/data/defaultStats.empty.ts`. El script no escribe nada ahí; abre el libro
real y pasa páginas durante cinco minutos —lo que tarda la app en contar un día
de racha—, así que los minutos y las páginas de la gráfica son los que registró
el lector. Las barras quedan bajas porque eso es lo que se leyó, y si al terminar
no hay minutos registrados la captura falla.

Se regeneran con Playwright sobre `vite preview`; `capture.mjs` aborta si el
texto de una pantalla menciona un portal. El gráfico destacado usa las
tipografías reales de la app (Fraunces para la marca, Plus Jakarta Sans para el
texto): `make_fonts.py` convierte los woff2 de `public/fonts` a los TTF
estáticos de `play-store/fonts/` con `fonttools` + `brotli`, porque Pillow no lee
woff2.

```bash
bun play-store/fixtures/make-fixtures.mjs  # EPUB + CBZ de prueba
bun run --bun build:store
bun run --bun vite preview --port 4173 --host 127.0.0.1
bun add --no-save playwright
bun node_modules/playwright/cli.js install chromium
bun play-store/capture.mjs     # capturas → play-store/{phone,tablet-7,tablet-10}
python3 play-store/prepare-listing.py  # arma play-store/ficha con los tamaños de Play
python3 -m venv /tmp/venv-fonts && /tmp/venv-fonts/bin/pip install fonttools brotli
/tmp/venv-fonts/bin/python play-store/make_fonts.py  # woff2 → play-store/fonts/*.ttf
python3 play-store/compose.py  # gráfico destacado 1024×500
```

## Estructura

```
src/
  App.tsx                 estado global, persistencia y enrutado entre vistas
  components/
    LibraryView.tsx       estantería, colecciones, búsqueda y ajustes
    ReaderView.tsx        lector (paginación, gestos, TTS, notas, diccionario)
    StatsView.tsx         métricas y gráficas
    BuiltInBrowser.tsx    navegador con accesos directos
    TypographySheet.tsx   panel de tipografía y tema
  data/                   biblioteca de ejemplo y diccionarios embebidos
  hooks/                  layout adaptativo e instalación PWA
  utils/                  paginación, importación, almacenamiento y tokens de tema
  types/reader.ts         tipos compartidos
public/dictionaries/      paquetes de diccionario descargables
src/assets/images/        portadas y láminas de ejemplo
```

## Almacenamiento local

- `localStorage`: ajustes, progreso, marcadores, subrayados, colecciones,
  estadísticas, diccionarios propios importados y accesos directos del navegador.
- `IndexedDB` (`papelvivo_library_db`): libros importados y sus imágenes.

## Limitaciones conocidas

- El navegador integrado solo puede mostrar sitios que permitan `iframe`; los
  portales que envían `X-Frame-Options: DENY` deben abrirse en una pestaña nueva.
- Los PDF escaneados se rasterizan (máximo 60 páginas) para poder leerlos como
  láminas, lo que consume bastante almacenamiento.
- La lectura en voz alta depende de las voces que exponga el sistema operativo.
- Las cuatro tipografías viajan empaquetadas en `public/fonts` (20 `.woff2` con
  los subsets latin y latin-ext), así que no hay ninguna petición a Google Fonts
  con ni sin conexión; si un subset falta, el texto cae en la pila del sistema.
- En la app nativa, las descargas lanzadas dentro del navegador integrado
  dependen del WebView; conviene probarlas en un dispositivo real antes de
  publicar y, si no funcionan, usar «Abrir en pestaña nueva».

## Licencia

El código de PapelVivo es **MIT**: puedes usarlo, modificarlo y redistribuirlo
conservando el aviso de copyright. El texto completo está en `LICENSE`, que anota
además la excepción de las tipografías.

Las cuatro tipografías empaquetadas —Atkinson Hyperlegible, Fraunces, Lora y Plus
Jakarta Sans— van aparte y **no** son MIT: se distribuyen bajo **SIL Open Font
License 1.1**, cada una con su propio aviso de copyright. El texto de la licencia
y los avisos están en `public/fonts/OFL.txt`, con una copia junto a los TTF de la
ficha en `play-store/fonts/OFL.txt`.
