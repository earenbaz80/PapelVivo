# Runbook — primer tag

Paso a paso para publicar el primer tag `v*` y que salgan los dos workflows sin sorpresas. Sirve también como plantilla para los tags siguientes: a partir del paso 3 todo es igual, sólo cambia el número.

Lo que **no** está acá, porque ya está en el README:

- el valor y la generación de cada secreto → [APK universal desde GitHub Actions](README.md#apk-universal-desde-github-actions) y [Secretos que hay que cargar](README.md#secretos-que-hay-que-cargar);
- qué certificado y qué perfil corresponden a cada método de exportación → [Qué certificado y qué perfil, según el método](README.md#qué-certificado-y-qué-perfil-según-el-método);
- por qué el release nace en borrador → [APK universal desde GitHub Actions](README.md#apk-universal-desde-github-actions);
- cómo se instala el APK o el IPA → [Descargar el APK desde GitHub](README.md#descargar-el-apk-desde-github) y [Cómo se instala el IPA](README.md#cómo-se-instala-el-ipa).

## 1. Antes de empujar

```bash
bun run --bun verify                       # tiene que terminar en "Artefactos al día…"
git status --porcelain                     # vacío
git describe --tags --exact-match main     # el tag que vas a empujar
git rev-parse v1.0.1^{commit} main         # dos líneas con el mismo SHA
git merge-base --is-ancestor origin/main main && echo "fast-forward ok"
ssh -T git@github.com && git ls-remote origin   # ver «Verificar antes de empujar»
```

Las dos últimas son las que cambian de significado si alguna vez se reescribió la historia: mientras `origin/main` siga siendo ancestro de `main`, el push es normal y la historia reescrita no obliga a forzar nada. Si esa línea falla, pará y revisá el remoto antes de pensar en `--force`.

El keystore que se sube como secreto tiene que firmar con la huella que valida el workflow. Si no coincide, el job del APK falla en la validación aunque la firma sea técnicamente correcta:

```bash
pass=$(grep -E '^storePassword=' android/keystore.properties | cut -d= -f2-)
.tools/jdk-21*/bin/keytool -list -v -keystore android/papelvivo-upload.jks -storepass "$pass" \
  | grep SHA256
# 3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A
```

### Los ocho secretos que faltan

Los dos runs del tag `v1.0.1` —[`#46127188966`](https://github.com/earenbaz80/PapelVivo/actions/runs/46127188966) del APK y [`#46127188951`](https://github.com/earenbaz80/PapelVivo/actions/runs/46127188951) del IPA— se detuvieron en el paso «Comprobar los secretos de firma», antes de compilar nada:

```text
Faltan secretos: ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD
Faltan secretos: IOS_CERTIFICATE_P12_BASE64 IOS_CERTIFICATE_PASSWORD IOS_PROVISIONING_PROFILE_BASE64 IOS_TEAM_ID
```

No es un fallo del código ni del YAML: el chequeo del tag pasó (`Tag y versión: 1.0.1`) y el checkout fue correcto; lo que llega vacío al bloque `env:` del runner son estos ocho valores. Los pasos «Guardar el APK/IPA como artefacto» figuran en verde sólo porque llevan `if: always()` y avisan `No files were found`: no hay binario que descargar.

Los nombres son exactos y no se pueden leer de vuelta. El primer paso de cada workflow falla en menos de un minuto nombrando los que faltan, así que una carga incompleta se ve enseguida. Van como **repository secrets** (*Settings → Secrets and variables → Actions → Secrets*, no *Variables* ni *Environments*): los workflows leen `secrets.*`, y un secreto de environment no llega.

`android-apk.yml`:

- [ ] `ANDROID_KEYSTORE_BASE64` — el `.jks` en base64; sin él no hay con qué firmar el APK
- [ ] `ANDROID_KEYSTORE_PASSWORD` — contraseña del store; sin ella `keytool` y Gradle no abren la clave
- [ ] `ANDROID_KEY_ALIAS` — el alias de la clave (`papelvivo`); el workflow comprueba que exista
- [ ] `ANDROID_KEY_PASSWORD` — contraseña de la clave; sin ella el alias no se desbloquea

`ios-ipa.yml`:

- [ ] `IOS_CERTIFICATE_P12_BASE64` — certificado con su clave privada; sin él el llavero temporal queda sin identidad de firma
- [ ] `IOS_CERTIFICATE_PASSWORD` — contraseña del `.p12`
- [ ] `IOS_PROVISIONING_PROFILE_BASE64` — perfil de `com.papelvivo.app`; sin él `xcodebuild` no sabe con qué firmar
- [ ] `IOS_TEAM_ID` — Team ID de 10 caracteres (*developer.apple.com → Membership*)

Variable opcional del repositorio, sólo si no querés el método por defecto (`ad-hoc`):

- [ ] `IOS_EXPORT_METHOD` = `development` o `app-store-connect`

Comprobación después de cargarlos —lista nombres, nunca valores—: tienen que aparecer los ocho.

```bash
gh secret list --repo earenbaz80/PapelVivo
```

Con los ocho cargados, los dos runs del tag se arreglan sin tocar el código: *Actions → el workflow → Re-run failed jobs*. Empujar un tag nuevo también sirve, con el mismo commit.

### Acceso al remoto por SSH (configurado en esta máquina)

El remoto quedó en SSH y la clave vive fuera del repo, en el home:

| Qué | Dónde |
|---|---|
| clave privada | `~/.ssh/papelvivo_ed25519` (permisos `600`, cifrada con passphrase) |
| clave pública | `~/.ssh/papelvivo_ed25519.pub` |
| comando ssh del repo | `core.sshCommand` **local** con `-i` y `-o IdentitiesOnly=yes` |
| remoto | `git@github.com:earenbaz80/PapelVivo.git` |

Con estos comandos quedó así:

```bash
ssh-keygen -t ed25519 -C "papelvivo@<máquina>" -f ~/.ssh/papelvivo_ed25519   # pide passphrase
git config core.sshCommand "ssh -i ~/.ssh/papelvivo_ed25519 -o IdentitiesOnly=yes -o AddKeysToAgent=yes"
git remote set-url origin git@github.com:earenbaz80/PapelVivo.git
```

El `-o IdentitiesOnly=yes` es lo que impide que SSH ofrezca otras claves antes y que GitHub corte la conexión por demasiados intentos. La configuración es por repo: no toca `~/.ssh/config` ni la global de git.

La clave tiene passphrase y nunca se escribe en el repo. Para que `git push` no la pida en cada operación está cargada en el agente del escritorio: `gcr-ssh-agent`, con `SSH_AUTH_SOCK=/run/user/1000/gcr/ssh`, levantado por `gcr-ssh-agent.socket` de `systemd --user`, así que sobrevive a cerrar la terminal. El `-o AddKeysToAgent=yes` cubre el caso de que la clave no esté cargada: ssh la pide una vez y la deja en el agente.

Después de reiniciar, si el llavero no se desbloqueó solo, se recarga a mano una vez:

```bash
ssh-add ~/.ssh/papelvivo_ed25519
ssh-add -l          # tiene que listar la huella SHA256:H1Td/…
```

La pública se carga una sola vez en GitHub → *Settings → SSH and GPG keys → New SSH key*:

```bash
cat ~/.ssh/papelvivo_ed25519.pub
```

#### Verificar antes de empujar

Dos comprobaciones, de menor a mayor alcance. Si las dos pasan, el push va a autenticar igual.

```bash
# 1. GitHub acepta la clave. Tiene que saludar con el usuario y aclarar que no hay shell.
ssh -T git@github.com
# Hi earenbaz80! You've successfully authenticated, but GitHub does not provide shell access.

# 2. git llega al repo con esa misma clave: lista las refs del remoto.
git ls-remote origin
```

Qué significa cada fallo:

| Salida | Causa | Qué hacer |
|---|---|---|
| `Permission denied (publickey)` | GitHub no tiene esa pública cargada | cargarla en *Settings → SSH and GPG keys* |
| `Host key verification failed` | primera conexión, host desconocido | aceptar la huella de GitHub cuando la pida |
| `Permission denied` con la clave ya cargada | SSH ofrece otra identidad primero | revisar que `core.sshCommand` tenga `-o IdentitiesOnly=yes` |
| `Enter passphrase for key …` | la clave no está en el agente | `ssh-add ~/.ssh/papelvivo_ed25519` |

`ssh -T` prueba la autenticación; `git ls-remote origin` prueba además que git usa el comando ssh correcto y que el remoto apunta a donde tiene que apuntar. Por eso conviene correr las dos antes del primer push de una máquina nueva.

Para volver a HTTPS —por ejemplo para leer sin credenciales, ya que el repo es público— alcanza con `git remote set-url origin https://github.com/earenbaz80/PapelVivo.git`.

## 2. Orden de empuje

Un solo camino, con los pasos en este orden: commit, tag apuntando a ese commit, y
push de rama y tag juntos.

```bash
git commit -am "docs: …"                          # 1: el cambio, commiteado
git tag -f -a v1.0.2 -m "PapelVivo 1.0.2"         # 2: el tag apunta a ese commit
git push -u origin main --follow-tags             # 3: el -u, sólo la primera vez
```

`--follow-tags` empuja `main` y los tags anotados alcanzables desde ella, así que
rama y tag viajan en el mismo push. Primero la rama, después el tag: si se empuja
el tag solo, GitHub lo acepta y crea el release, pero el commit queda fuera de
`main` hasta que empujes la rama, y el repo se ve incoherente —un release
apuntando a un commit que la rama no tiene—.

El `-u` sólo hace falta la primera vez: deja `main` siguiendo a `origin/main`, y a
partir de ahí `git status` muestra cuántos commits hay adelante o atrás. Con el
upstream ya configurado, el comando queda `git push origin main --follow-tags`.

Qué dispara cada parte:

| Parte del push | Workflows |
|---|---|
| `main` | ninguno: los dos escuchan sólo tags |
| el tag | `android-apk.yml` e `ios-ipa.yml`, en paralelo |

### Cuándo hace falta forzar el tag

`--follow-tags` **no** toca un tag que ya existe en el remoto con otro sha. Si el
tag se movió después de haberlo empujado, el push normal lo deja como estaba y la
corrida usa el árbol viejo; ahí sí hay que forzarlo, después de comprobar que el
local es el bueno:

```bash
git ls-remote --tags origin     # sha del tag en el remoto
git rev-parse 'v1.0.2^{}'       # sha local: si coinciden, no hay nada que forzar
git push --force origin v1.0.2  # sólo si difieren
```

**El síntoma de invertirlo** —tag empujado antes del commit, o tag movido después de empujarlo— es que no hay error: la corrida sale en verde y el release se publica igual, pero con el árbol anterior. Se nota en dos lugares:

- `git ls-remote --tags origin` devuelve el sha viejo, distinto del commit local que uno cree publicado;
- el cuerpo del release repite el texto anterior aunque en `main` ya esté corregido, porque `publish-release.sh` lee `notas-release-<tag>.md` del checkout del tag.

`verify` local tampoco lo delata: compara contra el tag **local**, que sí quedó bien. Se arregla moviendo el tag al commit correcto y forzando el push del tag; la corrida siguiente reescribe las notas y vuelve a subir los adjuntos con `--clobber`.

## 3. Qué mirar mientras corre

### APK (~6–12 min)

En orden, en el log:

1. `Tag y versión: 1.0.1` — el tag coincide con `package.json`.
2. `Secretos completos (alias papelvivo).`
3. `Android SDK: … build-tools: 36.0.0` — lo imprime `build-apk.mjs --print-tools`, es exactamente lo que usa la validación.
4. El bloque de validación con `✔` en paquete, `versionCode` (`10001`), `versionName` (`1.0.1`), `minSdkVersion` (`24`), `targetSdkVersion` (`36`), firma v2, huella, web empaquetada, APK universal sin librerías nativas y frescura.
5. `Release v1.0.1 publicado con el APK (sin IPA).` El IPA es opcional: si llega, se adjunta al release ya publicado.

### IPA (~20–35 min)

1. `Secretos completos (método de exportación: ad-hoc).`
2. `1 identidad(es) de firma disponibles en el llavero.`
3. `Perfil ad-hoc con dispositivos registrados.` y `Perfil instalado: <nombre> (<uuid>)`.
4. `xcodebuild archive` sin errores de firma y el export generando el `.ipa`.

## 4. Si el APK termina antes que el IPA

Es lo esperado: el APK tarda unos 10 minutos y el IPA el doble o el triple. **No hay nada que arreglar y no hay que publicar nada a mano.**

El APK crea el release en borrador, sube `papelvivo-1.0.1.apk` y su `.sha256`, y lo publica en el mismo paso: el IPA es opcional. En el log se lee `Release v1.0.1 publicado con el APK (sin IPA).`

Para confirmarlo:

```bash
gh release view v1.0.1 --json isDraft,assets -q '{draft: .isDraft, assets: [.assets[].name]}'
# {draft: false, assets: ["papelvivo-1.0.1.apk", "papelvivo-1.0.1.apk.sha256"]}
```

Cuando el IPA termina, su paso de publicación sube el archivo al mismo release y el log lo dice: `Release v1.0.1 ya estaba publicado; sólo se actualizaron los archivos.`

Si el IPA falla, no hay nada roto: el release ya está público con el APK y sirve. Para reintentarlo:

```bash
gh workflow run ios-ipa.yml --ref v1.0.1    # arreglar el secreto y reintentar sobre el tag
```

Eso también se hace desde la UI: *Actions → IPA de iOS → Re-run failed jobs*.

## 5. Verificación final

```bash
gh release view v1.0.1 --json isDraft,assets -q '{draft: .isDraft, assets: [.assets[].name]}'
# {draft: false, assets: ["papelvivo-1.0.1.apk", "papelvivo-1.0.1.apk.sha256", "papelvivo-1.0.1.ipa"]}

gh release download v1.0.1 --pattern 'papelvivo-1.0.1.apk*'
sha256sum -c papelvivo-1.0.1.apk.sha256     # tiene que decir OK
```

Queda fuera del log, y por lo tanto hay que probarlo a mano: instalar el APK en un teléfono y el IPA en un dispositivo con UDID registrado.

## 6. Si algo falla

| Síntoma en el log | Causa | Qué hacer |
|---|---|---|
| `Faltan secretos: …` | secreto ausente o con otro nombre | cargarlo y re-lanzar |
| `✖ huella del certificado: esperado 3D:07…, obtenido …` | el `.jks` cargado no es la clave de subida | corregir `ANDROID_KEYSTORE_BASE64` |
| `El .p12 no dejó ninguna identidad de firma válida` | certificado caducado o exportado sin clave privada | reexportar el `.p12` |
| `El perfil es para …, no para com.papelvivo.app` | perfil de otra app | descargar el correcto |
| `El perfil caducó el …` | perfil vencido | renovarlo en el portal |
| `El método es ad-hoc y el perfil no tiene ProvisionedDevices` | perfil de App Store con método ad-hoc | usar un perfil Ad Hoc con UDIDs o cambiar `IOS_EXPORT_METHOD` |
| El release sigue en borrador | el APK no se subió | revisar el paso «Adjuntar el APK y publicar el release» |
| `Tag y versión` no coincide | tag y `package.json` distintos | rehacer el tag |

Rehacer un tag mal puesto:

```bash
git tag -d v1.0.1
git tag -a v1.0.1 -m "PapelVivo 1.0.1 (versionCode 10001)" main
git push --force origin v1.0.1     # sólo si el tag ya estaba en GitHub
```

Si el tag todavía no está en GitHub, terminá en el segundo comando: no hay nada que forzar. Ya publicado, el `--force` es obligatorio —un tag no avanza solo— y vuelve a disparar los dos workflows; el release se reutiliza por nombre, así que el borrador se actualiza en vez de duplicarse.

## 7. Tags siguientes

Se repite desde el paso 1 con el número nuevo. Antes hay que subir `version` en `package.json` y volver a compilar: el workflow del APK aborta si el tag no coincide con `package.json`, y el `versionCode` sale de esa misma versión.

El tag se crea cuando el commit ya es el definitivo. Si después entra un commit de mantenimiento, hay que recrearlo antes de empujar —`git tag -d v1.0.1` y `git tag -a v1.0.1 -m "PapelVivo 1.0.1 (versionCode 10001)" main`—; si ya estaba publicado, además con `--force`, según la sección 6.

## 8. Compilar el APK firmado en esta máquina

Camino sin Actions ni secretos de firma: usa el keystore local
(`android/papelvivo-upload.jks`, permisos 600, ignorado por git) y el toolchain
portátil de `.tools/`. Sirve cuando los workflows no pueden correr o cuando se
quiere publicar fuera de Play.

```bash
JDK21=$(find .tools -maxdepth 1 -type d -name 'jdk-21*' | head -1)
export JAVA_HOME="$PWD/$JDK21"
export PATH="$JAVA_HOME/bin:$PATH"
# build-apk.mjs encuentra .tools/android-sdk solo: no hace falta ANDROID_HOME

# 1. La huella del keystore tiene que ser 3D:07:CB:…:02:13:4A
pass=$(grep -E '^storePassword=' android/keystore.properties | cut -d= -f2-)
"$JAVA_HOME/bin/keytool" -list -v -keystore android/papelvivo-upload.jks \
  -alias papelvivo -storepass "$pass" | grep SHA256

# 2. Compilar, validar y dejar la copia con el nombre que se publica
bun scripts/build-apk.mjs --copy=dist/papelvivo-1.0.1.apk
```

- **JDK 21, no 17**: `.tools/` tiene los dos —el 17 es el pedido original, el 21 lo
  exige Capacitor 8— y el build usa el 21. Si `.tools/jdk-21*` no existe, se arma
  como describe el README y `java -version` tiene que decir `21`.
- **SDK**: `.tools/android-sdk`, hoy con `build-tools;36.0.0` y
  `platforms;android-36`. `bun scripts/build-apk.mjs --print-tools` imprime cuál
  eligió, que es exactamente el que usa la validación.

El script arma la build de tienda, sincroniza Capacitor, corre `assembleRelease`
y **valida**: paquete, `versionCode`, `versionName`, `minSdk`, `targetSdk`, firma
v2, huella del certificado, web empaquetada y frescura contra `dist/index.html`.
Si algo no coincide sale con código 1, así un APK viejo o firmado con otra clave
no se publica.

Comprobación posterior, con las herramientas del mismo SDK. Va con su propio
`JAVA_HOME` porque `apksigner` es un script que invoca `java`, y en una terminal
nueva el bloque anterior ya no está exportado:

```bash
export JAVA_HOME="$PWD/$(find .tools -maxdepth 1 -type d -name 'jdk-21*' | head -1)"
export PATH="$JAVA_HOME/bin:$PATH"
APK=android/app/build/outputs/apk/release/app-release.apk
BT="$PWD/.tools/android-sdk/build-tools/36.0.0"

"$BT/apksigner" verify --print-certs "$APK"   # firmante y esquema v2
"$BT/aapt2" dump badging "$APK" | head -1     # versionCode y versionName
sha256sum "$APK" dist/papelvivo-1.0.1.apk     # mismo hash en las dos copias
```

El SHA-256 cambia en cada compilación —los ZIP internos llevan fecha—, así que el
`.sha256` que se publica tiene que generarse desde el archivo que se sube y no
reusarse de una corrida anterior. Se genera dentro de `dist/` para que quede el
nombre relativo, que es lo que espera `sha256sum -c` cuando los dos archivos están
en la misma carpeta:

```bash
cd dist
sha256sum papelvivo-1.0.1.apk > papelvivo-1.0.1.apk.sha256
sha256sum -c papelvivo-1.0.1.apk.sha256      # papelvivo-1.0.1.apk: OK
cd ..
```

Con eso el par queda listo para el release, que recibe los dos archivos como
argumentos:

```bash
bash scripts/publish-release.sh v1.0.1 \
  dist/papelvivo-1.0.1.apk dist/papelvivo-1.0.1.apk.sha256
```

El script crea el release en borrador, sube los dos archivos y **lo publica en el mismo paso**: no hace falta `gh release edit --draft=false`. El IPA es opcional; si existiera, se sumaría al mismo release.

El cuerpo del release sale de `notas-release-v<versión>.md` —con la `v` del tag, el mismo nombre que el archivo—, no de `--generate-notes`. `check:release-notes` lo controla en `verify` y como paso propio en los dos workflows, siempre antes de compilar, y verifica tres cosas: que el archivo exista con ese nombre; que el tag local `v<versión>`, si existe, traiga el archivo con el mismo texto que el árbol; y que el cuerpo salga del commit del tag —el workflow hace checkout del tag, no de `main`—.

Un tag atrasado con la nota igual **no** rompe `verify`: avisa con `⚠ El tag … no apunta a HEAD`, porque el texto que se publicaría es el mismo. Lo que sí falla es el cuerpo viejo:

| Mensaje | Qué pasó | Cómo se arregla |
| --- | --- | --- |
| `Falta notas-release-v<versión>.md` | la nota no está en el árbol | escribirla en la raíz y commitearla |
| `El tag … tiene otra versión de …` | la nota cambió después del tag | commitear la nota y repuntar el tag |
| `El tag … no incluye …` | el tag se creó antes de la nota | commitear la nota y repuntar el tag |

Para repuntar: `git tag -f -a v<versión> -m "PapelVivo <versión>" <commit>`. Después, `bun run --bun verify` tiene que quedar en verde antes de empujar.

Regenerar `dist/` —un build de tienda o `bun run --bun sites:app`— borra el
`.sha256`, así que se crea justo antes de publicar. El keystore no se sube a
Actions para esto: se queda en `android/`, y `.tools/`, `android/app/build/` y
`dist/` están ignorados por git.

## 9. Formato del respaldo (versión 2)

Lo que exporta Ajustes → «Respaldo y espacio» es un ZIP, descargado como
`papelvivo-respaldo-AAAAMMDD.pvbackup`:

```
backup.json                  manifiesto con los datos
images/<libro>/cover.jpg     portada del libro
images/<libro>/page-01.jpg   páginas de cómic, en orden
```

**Por defecto el contenedor sólo lleva `backup.json`**: progreso, marcadores,
subrayados, colecciones, estadísticas y ajustes, unos pocos kilobytes. La casilla
«Incluir libros e imágenes» agrega `library.books` y los archivos de `images/`,
con cada imagen como binario dentro del ZIP y no en base64. Los libros del
catálogo no viajan nunca: vienen con la app y se referencian por `id`.

Los archivos van con compresión `STORE`: las imágenes ya vienen comprimidas y
recomprimirlas sólo cuesta tiempo.

### Manifiesto

```json
{
  "format": "papelvivo-backup",
  "formatVersion": 2,
  "exportedAt": "2026-11-28T18:27:12.050Z",
  "appVersion": "1.0.2",
  "library": { "books": [] },
  "progress": {},
  "bookmarks": [],
  "highlights": [],
  "collections": { "customNames": [], "assignments": {} },
  "stats": { "dailyGoalMinutes": 30, "logs": {}, "monthlyHistory": [] },
  "settings": {}
}
```

| Campo | Tipo | Obligatorio | Regla |
| --- | --- | --- | --- |
| `format` | string | sí | exactamente `papelvivo-backup` |
| `formatVersion` | entero | sí | exactamente 2; una mayor se rechaza y la 1 también, porque cambió el contenedor |
| `exportedAt` | string ISO | no | informativo |
| `appVersion` | string | no | informativo |

Sólo con el encabezado el manifiesto ya es válido: todas las secciones son
opcionales y lo que falta se toma vacío. Los campos desconocidos se ignoran, así
que un archivo con datos extra sigue importándose.

### Secciones

- **`library.books[]`** — sólo los libros **importados** (los que están en
  IndexedDB), no los del catálogo. Cada entrada es `{id, savedAt, book}`: `id` no
  vacío y sin repetir, `savedAt` en milisegundos, y `book` con la forma de
  `BookItem` (`title` obligatorio y no vacío; `author`, `category`,
  `formatLabel`, `synopsis`, `coverUrl`, `chapters`, `comicPages`,
  `preferredTheme`, `isUserImported`). Las imágenes no van dentro del JSON:
  `book.coverUrl` y `comicPages[].imageUrl` llevan la ruta
  `images/<libro>/<archivo>`, que tiene que existir dentro del ZIP. Un `data:`
  URL se rechaza con el motivo en el mensaje. Techo: 5000 libros.
- **`progress`** — objeto indexado por id de libro:
  `{bookId, pageIndex ≥ 0, totalPages ≥ 0, percentage 0–100, lastReadAt, completed?, completedAt?}`.
  Una entrada inválida invalida el archivo entero (no se saltea en silencio).
  Si falta `lastReadAt` se toma 0 —la más vieja posible—, nunca la hora de la
  importación: un archivo sin fechas no puede pisar una lectura más reciente.
- **`bookmarks[]`** — `{id, bookId, pageIndex, label, createdAt}`. Si falta `id`
  se arma con `bookId-pageIndex`; si faltan `label` o `createdAt` van vacíos.
- **`highlights[]`** — `{id, bookId, chapterTitle, pageIndex, selectedText, note?, color, createdAt}`,
  con `color` en `amber`, `sage`, `sky` o `rose` (otro valor se guarda como
  `amber`). Techo de 50 000 marcadores y 50 000 subrayados.
- **`collections`** — `{customNames: string[], assignments: {[bookId]: string[]}}`.
  Los nombres vacíos y las listas vacías se descartan. Se valida al importar,
  pero no se aplica salvo que se pida: ver «Cómo se importa».
- **`stats`** — `{dailyGoalMinutes > 0, logs: {"YYYY-MM-DD": {date, minutes ≥ 0, pagesRead ≥ 0}}, monthlyHistory: [{monthKey, label, completedCount ≥ 0}]}`.
  Los registros diarios sueltos con números inválidos se descartan; que `stats`
  tenga el tipo equivocado (`logs` no objeto, `monthlyHistory` no lista) sí
  rechaza el archivo.
- **`settings`** — sólo claves conocidas y del tipo correcto; el resto se ignora
  en vez de romper el archivo. Números: `fontSize`, `brightness`, `warmth`,
  `speechRate`. Booleanos: `einkRefreshFlash`, `comicDoubleSpread`,
  `comicShowCaptions`, `quickLookup`, `focusMode`, `hapticsEnabled`,
  `uiLanguageExplicit`. Strings: `uiLanguage`, `theme`, `fontFamily`,
  `lineHeight`, `margins`, `verticalMargins`, `contentWidth`, `lineMeasure`,
  `paragraphSpacing`, `alignment`, `layoutPreference`, `scrollDirection`,
  `orientationLock`, `dictionaryLang`, `libraryFolderName`. Se **validan** al
  importar, pero no se aplican salvo que se pida: ver «Cómo se importa».

### Qué no viaja

- **Los libros del catálogo**: vienen con la app y se identifican por `id`, así
  que el respaldo guarda sólo el progreso, los marcadores y los subrayados que
  los referencian.
- El libro abierto (`papelvivo_active_book_v1`) y el flag de bienvenida
  (`papelvivo_onboarding_v1`).
- El índice de la carpeta (`papelvivo_library_index_v1`) y el permiso sobre esa
  carpeta: al restaurar hay que volver a elegirla.
- Los diccionarios agregados a mano, los accesos del navegador interno y el modo
  de vista de la biblioteca.

### Cómo se importa

Se valida el contenedor entero antes de tocar nada; si algo falla, la interfaz
muestra `No se pudo importar: <motivo>` y no se escribe nada.

Elegir el archivo **tampoco escribe**: se parsea, se cuenta el merge con los
mismos criterios de `applyBackup` (`previewBackup`) y el resumen aparece en
pantalla con los botones «Confirmar importación» y «Cancelar». El resumen dice
cuántos progresos del archivo ganan por `lastReadAt` y cuántos quedan como
están, cuántas notas son nuevas, cuántas reemplazan a una del mismo id y
cuántas del equipo quedan sin tocar, más los libros con imágenes si el
contenedor los trae. El archivo queda en memoria hasta la confirmación, así que
no se vuelve a leer ni se parsea dos veces; cancelar lo descarta sin tocar nada. Un JSON de la
versión 1 no se lee: el contenedor cambió y el mensaje lo dice. Límites: 150 MiB
de archivo, 20 000 entradas, `backup.json` de hasta 32 MiB, cada imagen de hasta
16 MiB y `formatVersion` exactamente 2.

El tope de archivo bajó de 400 a 150 MiB por la medición de «Cuánto pesa»: al
importar se copia el contenedor entero a memoria y el pico ronda 3,7× su tamaño,
así que 400 MiB pedían ~1,5 GB y reventaban un móvil de gama media; 150 MiB
piden ~550 MB, que sí entra. **El mismo tope rige para exportar**: si con libros
el contenedor pasaría de 150 MiB, la exportación se corta antes de armar el ZIP
y el mensaje propone exportar sin libros, en vez de generar un archivo que la
propia app rechazaría al abrirlo. Un respaldo más grande que el tope se rechaza al
importar con el mensaje `el archivo pasa de 150 MiB`.

Nada se borra. El progreso gana por `lastReadAt` más reciente —un respaldo viejo
no devuelve la página atrás ni desmarca un libro, y en empate se queda lo que ya
había, así que importar dos veces el mismo archivo no cambia nada—, notas y
libros por `id`, y de las estadísticas se guarda el mayor de cada día. Todo eso
lo comprueba `bun run check:library-backup`, que corre dentro de `verify`.

**Ajustes y colecciones no se aplican solos.** Importar recupera datos, no cambia
cómo se ve la app: el tema, el tamaño de letra, el idioma y el resto de
preferencias del dispositivo se quedan como están, y las colecciones que ya tiene
armadas tampoco se tocan. Para copiarlos hace falta marcar «Aplicar también los
ajustes y las colecciones del respaldo» antes de importar, y recién entonces se
superponen las claves de `settings` que pasaron la validación y se unen las
colecciones.

La razón es que un cambio de tema, de idioma o de estanterías por sorpresa es
mucho más visible que el progreso recuperado, y nadie espera que importar un
archivo le cambie el idioma a la app ni le reordene la biblioteca. Quien migra de
teléfono y quiere llevarse también esas preferencias tiene la casilla a mano; el
caso normal no la toca.

### Cuánto pesa

Antes de exportar, Ajustes muestra el **peso estimado**. La cifra sale del mismo
manifiesto ya serializado más 320 B de cabeceras del ZIP, así que la de «sólo
datos» coincide con el archivo que se descarga (±400 B, lo comprueba
`check:library-backup`). Con libros marcados se le suma el espacio que el
navegador informa como usado por la biblioteca: sin leer las imágenes no hay
forma de pesarlas, y por eso ese número va como «alrededor de».

Medición con tres cómics de 24 páginas: 75 imágenes JPEG de 1200×1800, 7,04 MiB
en crudo.

| Contenido | Tamaño | Respecto del original |
| --- | --- | --- |
| Sólo datos (por defecto) | 0,5 KB | — |
| Con libros e imágenes (ZIP) | 7,06 MiB | 100,3 % |
| Los mismos libros en base64 (formato anterior) | 9,39 MiB | 133,4 % |

El ZIP ahorra un 24,8 % frente al base64 y evita las copias gigantes en memoria
del formato anterior, porque arma el contenedor con los blobs tal cual. Con un
CBZ de 100 páginas la diferencia es la misma proporción, sobre cientos de
megabytes: por eso las imágenes son opcionales y el caso normal queda en
kilobytes.
