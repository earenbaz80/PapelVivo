# Runbook — primer tag

Paso a paso para publicar el primer tag `v*`, pedir los binarios firmados y mirar cómo corren. El tag, solo, deja el release en borrador: los adjuntos se piden a mano, porque firmarlos depende de secretos que el repositorio puede no tener. Sirve también como plantilla para los tags siguientes: cambia el número y, si ya hay secretos cargados, nada más.

Lo que **no** está acá, porque ya está en el README:

- la generación, el respaldo y la rotación de la clave de subida → [Clave de subida: respaldo y rotación](README.md#clave-de-subida-respaldo-y-rotación);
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

### Chromium para `verify`

`verify` abre un navegador dos veces —el cotejo del paginado y la medición del onboarding— y los dos fallan si no hay ninguno: en local sirve el que esté en el `PATH`, el que deja `bun node_modules/playwright/cli.js install chromium` o el que indiques con `PAGINATION_BROWSER` y `ONBOARDING_BROWSER`. En CI no se usa el Chrome de la imagen: Verificaciones instala el Chromium del `playwright` de `devDependencies` —la versión sale de `bun.lock`, no de una cadena suelta en el workflow— y lo cachea en `~/.cache/ms-playwright` con la clave `<os>-playwright-<hash de bun.lock>`, así que la descarga se paga una vez por versión. Para subirla: `bun add -d --exact playwright@<versión>`, que cambia el lockfile y con él la clave de la caché, después `bun node_modules/playwright/cli.js install chromium` si querés el binario en local, y `bun run --bun verify` antes de empujar. Se lanza con `bun node_modules/playwright/cli.js`, no con `bunx`: el binario de Playwright es un script con shebang de node y el node de esta máquina es 10.

El keystore que se sube como secreto tiene que firmar con la huella que valida el workflow. Si no coincide, el job del APK falla en la validación aunque la firma sea técnicamente correcta:

```bash
pass=$(grep -E '^storePassword=' android/keystore.properties | cut -d= -f2-)
.tools/jdk-21*/bin/keytool -list -v -keystore android/papelvivo-upload.jks -storepass "$pass" \
  | grep SHA256
# 3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A
```

### Los secretos de firma

**Estado al 2026-11-29:** los cuatro de Android están cargados en el repositorio y el release `v1.0.2` salió publicado con su APK y su `.sha256`. Faltan los cuatro de iOS, que no se pueden derivar de este repositorio ni de esta máquina: necesitan una cuenta de **Apple Developer Program** activa. Mientras falten, `ios-ipa.yml` se detiene a propósito en «Comprobar los secretos de firma», en menos de un minuto y antes de encender macOS.

Los nombres son exactos y no se pueden leer de vuelta desde la interfaz: `gh secret list --repo earenbaz80/PapelVivo` muestra los que hay con la fecha de carga, nunca el valor. Si falta alguno, el primer paso del workflow falla en menos de un minuto nombrándolo, así que una carga incompleta se ve enseguida:

```text
Faltan secretos: ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD
```

Van como **repository secrets** (*Settings → Secrets and variables → Actions → Secrets*, no *Variables* ni *Environments*): los workflows leen `secrets.*`, y un secreto de environment no llega.

Qué lee cada uno, y en qué se nota si falta o está mal:

| Secreto | Dónde se usa | Si falta o no corresponde |
|---|---|---|
| `ANDROID_KEYSTORE_BASE64` | se decodifica a `android/papelvivo-upload.jks` en el runner | `Faltan secretos`; con otro `.jks`, el job falla en «huella del certificado» |
| `ANDROID_KEYSTORE_PASSWORD` | `keytool -list` y `storePassword` | `keytool` no abre el store |
| `ANDROID_KEY_ALIAS` | `keyAlias` y `keytool -alias` | `keytool` no encuentra la entrada aunque el store abra |
| `ANDROID_KEY_PASSWORD` | `keyPassword` | `assembleRelease` no firma |
| `IOS_CERTIFICATE_P12_BASE64` | se importa al llavero temporal | `El .p12 no dejó ninguna identidad de firma válida` |
| `IOS_CERTIFICATE_PASSWORD` | contraseña del `.p12` al importarlo | el `security import` falla |
| `IOS_PROVISIONING_PROFILE_BASE64` | se instala en `~/Library/MobileDevice/Provisioning Profiles` | `xcodebuild` no sabe con qué firmar |
| `IOS_TEAM_ID` | `DEVELOPMENT_TEAM` y `teamID` del export | la firma manual queda sin equipo |

`IOS_EXPORT_METHOD` **no** es un secreto: es una variable (`vars.IOS_EXPORT_METHOD`), vale `ad-hoc` cuando no está, y sólo hay que definirla para usar otro método.

#### Cómo se publicó `v1.0.2`

El release se armó el 29 nov en cuatro movimientos, y ninguno de los fallos del camino fue del código de la app:

1. **Los cuatro secretos de Android, cargados** con `scripts/upload-android-secrets.sh` —los valores salen de `android/keystore.properties` y del `.jks`, viajan por *stdin* y el script comprueba antes que el keystore abra con `keytool`—. Abajo está el equivalente a mano.
2. **Tres intentos del APK en rojo por cambios del runner**, ya corregidos en el workflow y en los scripts: `android-actions/setup-android` ejecuta `sdkmanager tools`, un paquete que dejó de publicarse; `capacitor copy` no genera `android/capacitor-cordova-android-plugins/`, que está en `android/.gitignore` y la crea `sync`; y la huella se leía con el texto de `apksigner` de build-tools 36 mientras la imagen ya traía la 37.
3. **El run `46243126995` compiló, firmó y publicó**: `Release v1.0.2 publicado con el APK (sin IPA).`
4. **El tag se movió a `2a8fab7`** —force sólo de la ref del tag, `main` nunca— para que el CI compile con los scripts corregidos. El árbol cambió en `scripts/` y `.github/workflows/`, no en la app.

El botón *Run workflow* sí sirve hoy: los pasos de publicación ya no llevan `if: startsWith(github.ref, 'refs/tags/')`, el guard que hacía que una ejecución manual desde `main` (`github.ref = refs/heads/main`) compilara, dejara el artefacto de 14 días y no tocara el release. Un *Re-run* sigue siendo válido para un run viejo, porque conserva `github.ref = refs/tags/v1.0.2`.

#### Primero, autenticar `gh`

Los comandos de carga usan el token de `gh`, no la clave SSH del repositorio. Son
dos credenciales distintas: `git push` puede funcionar —el remoto está por SSH,
ver «Acceso al remoto»— y `gh secret set` fallar igual con

```text
To get started with GitHub CLI, please run:  gh auth login
```

Esa línea no habla de secretos ni de permisos del repositorio, y con la tubería
puesta (`base64 … | gh secret set …`) aparece como si no hubiera pasado nada:
`gh` ni siquiera llega a leer lo que viene por *stdin*. Por eso va primero.

```bash
gh auth login          # cuenta earenbaz80; HTTPS o SSH, con scope repo
gh auth status         # tiene que nombrar la cuenta y decir «Logged in to github.com»
gh secret list --repo earenbaz80/PapelVivo   # si responde sin error, ya se puede cargar
```

`gh auth login` es interactivo: elegí *GitHub.com*, el protocolo y autenticá en el
navegador (o pegá un token con scope `repo`). No hace falta repetirlo por cada
secreto, ni cargar los ocho de una vez: con la sesión abierta, cada `gh secret set`
pide su valor y sale.

Sin `gh` —o si preferís no darle un token a esta máquina—, los ocho se pegan en la
UI: [Cargarlos desde la web, sin `gh`](#cargarlos-desde-la-web-sin-gh).

#### Android: los cuatro valores ya están en esta máquina

No hay nada que generar. La clave es `android/papelvivo-upload.jks` (PKCS12, RSA 4096, permisos 600, en `.gitignore`) y sus datos están en `android/keystore.properties`, al lado. Antes de subirla hay que confirmar que **es** la que valida el workflow: `build-apk.mjs` compara el SHA-256 del firmante con `EXPECTED_FINGERPRINT`, así que un `.jks` distinto compila, firma correctamente y aun así deja el job en rojo.

```bash
KEYTOOL=$(find .tools -maxdepth 3 -name keytool -type f | head -1); KEYTOOL=${KEYTOOL:-keytool}
pass=$(grep -E '^storePassword=' android/keystore.properties | cut -d= -f2-)
"$KEYTOOL" -list -v -keystore android/papelvivo-upload.jks -alias papelvivo -storepass "$pass" | grep SHA256
# 3D:07:CB:A0:E0:48:2C:B7:28:03:2E:EA:18:DB:DF:F0:56:D4:EF:C4:9C:CA:BC:A5:C4:2C:B7:C9:AF:02:13:4A
```

Con esa línea igual a la de arriba y `gh` autenticado, los cuatro se cargan leyendo de disco. Los valores no pasan por la pantalla, ni por el historial del shell, ni por la línea de comandos: `gh` los recibe por *stdin*.

```bash
pass=$(grep -E '^storePassword=' android/keystore.properties | cut -d= -f2-)
alias=$(grep -E '^keyAlias=' android/keystore.properties | cut -d= -f2-)
keypass=$(grep -E '^keyPassword=' android/keystore.properties | cut -d= -f2-)

base64 -w0 android/papelvivo-upload.jks | gh secret set ANDROID_KEYSTORE_BASE64 --repo earenbaz80/PapelVivo
printf '%s' "$pass"    | gh secret set ANDROID_KEYSTORE_PASSWORD --repo earenbaz80/PapelVivo
printf '%s' "$alias"   | gh secret set ANDROID_KEY_ALIAS --repo earenbaz80/PapelVivo
printf '%s' "$keypass" | gh secret set ANDROID_KEY_PASSWORD --repo earenbaz80/PapelVivo
```

`printf '%s'` en vez de `cat` es a propósito: `gh` toma lo que llega por *stdin* tal cual, y un salto de línea final se guardaría dentro del secreto. En `-storepass` o en `keyPassword` eso no se ve hasta que Gradle falla con un mensaje que no menciona el `\n`. `base64 -w0` no agrega salto, así que el primero no lo necesita.

Si querés comprobar la codificación antes de subir nada, la ida y vuelta tiene que ser idéntica:

```bash
base64 -w0 android/papelvivo-upload.jks | base64 -d | cmp - android/papelvivo-upload.jks && echo "ida y vuelta OK"
```

#### iOS: sin cuenta de pago no hay nada que generar

Los cuatro de iOS no se pueden derivar de este repositorio ni de esta máquina: un certificado de distribución y un perfil de aprovisionamiento sólo existen si hay una cuenta de **Apple Developer Program** activa (99 USD al año). Sin ella, el job se detiene a propósito en «Comprobar los secretos de firma» en menos de un minuto, antes de gastar minutos de macOS; no es un fallo que se arregle por el lado del YAML.

Qué certificado y qué perfil van con cada método está en [Qué certificado y qué perfil, según el método](README.md#qué-certificado-y-qué-perfil-según-el-método). Con el método por defecto (`ad-hoc`) hacen falta un certificado **Apple Distribution** y un perfil **Ad Hoc** del bundle `com.papelvivo.app`, con el UDID de cada dispositivo donde se vaya a instalar.

Todo el circuito se puede hacer desde Linux, sin Mac. El certificado se pide con un CSR propio, así la clave privada nunca sale de esta máquina:

```bash
mkdir -p ~/papelvivo-firma && chmod 700 ~/papelvivo-firma
cd ~/papelvivo-firma

# Clave privada + pedido de certificado. El .key se queda acá; el .csr se sube.
openssl req -new -newkey rsa:2048 -nodes \
  -keyout distribution.key -out distribution.csr \
  -subj "/CN=PapelVivo Distribution/O=PapelVivo/C=ES"
```

1. *developer.apple.com → Certificates, Identifiers & Profiles → Certificates → +*: elegí **Apple Distribution** (o **Apple Development** si el método es `development`), subí `distribution.csr` y descargá `distribution.cer`.
2. En *Identifiers*, el App ID explícito `com.papelvivo.app` tiene que existir: es el que usa el proyecto (`PRODUCT_BUNDLE_IDENTIFIER`).
3. Sólo para `ad-hoc`: *Devices → +* con el UDID de cada dispositivo. El UDID se lee en el portal o con `idevice_id -l` (paquete `libimobiledevice`); en macOS, Finder → el dispositivo. En iOS recientes Apple ya no lo muestra en Ajustes, así que sin Mac o sin `libimobiledevice` no hay forma de sacarlo.
4. *Profiles → +* → **Ad Hoc** (o **iOS App Development**, o **App Store**) → App ID `com.papelvivo.app` → el certificado del paso 1 → los dispositivos → descargá el `.mobileprovision`. Tiene que ser el perfil del método: uno de App Store no instala por ad-hoc aunque el nombre engañe.

El `.cer` que baja el portal viene en DER y sin la clave: hay que juntarlos en un `.p12`, que es lo que espera el workflow.

```bash
openssl x509 -inform DER -in distribution.cer -out distribution.pem
openssl pkcs12 -export -inkey distribution.key -in distribution.pem \
  -name "Apple Distribution" -out distribution.p12
# pide una contraseña de exportación: esa es IOS_CERTIFICATE_PASSWORD
```

Dos comprobaciones antes de subirlo, que son las mismas que hace el runner:

```bash
read -rs P12PASS     # no se imprime ni queda en el historial
openssl pkcs12 -in distribution.p12 -passin pass:"$P12PASS" -nokeys | openssl x509 -noout -subject -enddate
# subject=… Apple Distribution: …   notAfter=…  (tiene que estar vigente)
openssl pkcs12 -in distribution.p12 -passin pass:"$P12PASS" -nocerts -nodes | grep -c 'BEGIN PRIVATE KEY'
# 1  (si da 0, exportaste sólo el certificado: «El .p12 no dejó ninguna identidad de firma válida»)
```

El perfil también se inspecciona en Linux, sin `security` ni `plutil`, porque es un CMS con un plist adentro:

```bash
openssl smime -inform der -verify -noverify -in perfil.mobileprovision > perfil.plist
grep -A1 -E '<key>(Name|application-identifier|ExpirationDate)</key>' perfil.plist | sed 's/<[^>]*>//g' | sed '/^--$/d'
sed -n '/<key>ProvisionedDevices<\/key>/,/<\/array>/p' perfil.plist | grep -c '<string>'
# número de UDIDs incluidos; con método ad-hoc tiene que ser > 0
```

Con `Name`, `application-identifier` (`….com.papelvivo.app`), una fecha futura y los dispositivos adentro, se cargan los cuatro:

```bash
base64 -w0 distribution.p12 | gh secret set IOS_CERTIFICATE_P12_BASE64 --repo earenbaz80/PapelVivo
read -rs P12PASS
printf '%s' "$P12PASS" | gh secret set IOS_CERTIFICATE_PASSWORD --repo earenbaz80/PapelVivo
base64 -w0 perfil.mobileprovision | gh secret set IOS_PROVISIONING_PROFILE_BASE64 --repo earenbaz80/PapelVivo
read -r TEAM_ID      # 10 caracteres, developer.apple.com → Membership details
printf '%s' "$TEAM_ID" | gh secret set IOS_TEAM_ID --repo earenbaz80/PapelVivo

# Sólo si el método no es ad-hoc
gh variable set IOS_EXPORT_METHOD --repo earenbaz80/PapelVivo --body app-store-connect
```

#### Cargarlos desde la web, sin `gh`

*Settings → Secrets and variables → Actions → New repository secret*, con el nombre exacto y el contenido pegado entero. El base64 tiene que ir en **una sola línea**: un salto metido por el portapapeles lo deja inválido y el `base64 -d` del runner falla o produce un archivo truncado. Para los cuatro de Android es más seguro el bloque de arriba, que lee del `.jks` sin que el valor se muestre nunca.

#### Comprobar y relanzar

```bash
gh secret list --repo earenbaz80/PapelVivo    # nombres y fecha; nunca valores
gh variable list --repo earenbaz80/PapelVivo
```

Con los cuatro de Android alcanza para que el release salga publicado: el IPA es opcional y `publish-release.sh` publica en cuanto está el APK. No hace falta empujar un tag nuevo ni tocar código; se relanza sobre el tag que ya existe:

```bash
gh workflow run android-apk.yml -f tag=v1.0.2
gh workflow run ios-ipa.yml -f tag=v1.0.2
gh run list --limit 4
```

El tag va como input (`-f tag=…`), no como `--ref`: el workflow hace checkout de ese tag, así que compila exactamente el árbol que se publica, se lance desde la rama que se lance. Vale `v1.0.2` o `1.0.2`: el workflow lo normaliza (sin espacios, con la `v`) y valida la forma antes del checkout. Desde la UI es *Actions → el workflow → Run workflow*, escribiendo el tag en el campo. *Re-run* sobre un run anterior reusa el tag con el que se lanzó.

#### Lo que no se puede deshacer

- Los valores no se leen de vuelta: GitHub los muestra sólo por nombre y fecha. Si se pierde el `.jks`, no se recupera de Actions; el respaldo está en [Clave de subida: respaldo y rotación](README.md#clave-de-subida-respaldo-y-rotación).
- Reemplazar el `.jks` obliga a actualizar `ANDROID_KEYSTORE_BASE64` **y** las dos contraseñas, y a cambiar `EXPECTED_FINGERPRINT` en `scripts/build-apk.mjs` con la huella nueva; si no, el job falla en la validación.
- Un `.p12` de otro equipo o un perfil de otro bundle se cargan sin error: el que falla es el job, con los mensajes de la sección 6.
- Los cuatro de iOS caducan: el certificado a los 12 meses y el perfil ad-hoc con él. Cuando vence, el job avisa `El perfil caducó el …`; hay que renovar, volver a exportar y recargar los dos secretos.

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
push de rama y tag juntos. Los binarios firmados son un paso aparte, después del
tag, y no bloquean nada: si no se piden, el release se queda en borrador.

```bash
git commit -am "docs: …"                          # 1: el cambio, commiteado
git tag -f -a v1.0.2 -m "PapelVivo 1.0.2"         # 2: el tag apunta a ese commit
git push -u origin main --follow-tags             # 3: el -u, sólo la primera vez
```

`--follow-tags` empuja `main` y los tags anotados alcanzables desde ella, así que
rama y tag viajan en el mismo push. Primero la rama, después el tag: si se empuja
el tag solo, GitHub lo acepta y crea el borrador del release, pero el commit
queda fuera de `main` hasta que empujes la rama, y el repo se ve incoherente —un
release apuntando a un commit que la rama no tiene—.

El `-u` sólo hace falta la primera vez: deja `main` siguiendo a `origin/main`, y a
partir de ahí `git status` muestra cuántos commits hay adelante o atrás. Con el
upstream ya configurado, el comando queda `git push origin main --follow-tags`.

Qué dispara cada parte, y qué se pide después:

| Acción | Workflow | Qué deja |
|---|---|---|
| `git push` de `main` | ninguno | nada: ningún workflow escucha la rama |
| `git push` del tag | `tag-release.yml` (~10 s) | el release en borrador, con las notas y sin adjuntos |
| `gh workflow run android-apk.yml -f tag=v1.0.2` | `android-apk.yml` | el APK adjunto y el release publicado |
| `gh workflow run ios-ipa.yml -f tag=v1.0.2` | `ios-ipa.yml` | el IPA adjunto, si hay con qué firmarlo |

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

**El síntoma de invertirlo** —tag empujado antes del commit, o tag movido después de empujarlo— es que no hay error: `tag-release.yml` sale en verde y deja el borrador, pero con el árbol anterior. Se nota en dos lugares:

- `git ls-remote --tags origin` devuelve el sha viejo, distinto del commit local que uno cree publicado;
- el cuerpo del borrador repite el texto anterior aunque en `main` ya esté corregido, porque el workflow hace checkout del tag y lee `notas-release-<tag>.md` de ese árbol.

`verify` local tampoco lo delata: compara contra el tag **local**, que sí quedó bien. Se arregla moviendo el tag al commit correcto y forzando el push del tag: la corrida siguiente reescribe las notas del mismo release. Los binarios no se recompilan solos: si ya se habían pedido con el tag viejo, hay que volver a pedirlos con `-f tag=…` para que compilen el árbol nuevo (ahí `publish-release.sh` vuelve a subir sus adjuntos con `--clobber`).

## 3. Qué mirar mientras corre

### Release en borrador (~10 s, al empujar el tag)

1. `Tag y versión: 1.0.2`.
2. `✔ Notas del release: notas-release-v1.0.2.md (v1.0.2, … líneas, … secciones, igual al tag v1.0.2)`.
3. `Release v1.0.2 creado en borrador con las notas de notas-release-v1.0.2.md.` Si el tag ya se había empujado y se reempujó con `--force`, en cambio dice `ya existía: notas actualizadas`.
4. En el resumen del run quedan los dos `gh workflow run …` listos para copiar.

Medido: los dos runs del 29 nov tardaron **9 s** (`46243124140`) y **12 s** (`46236958888`). Si tarda bastante más, está esperando un runner, no trabajando.

Es el único workflow que corre por el tag, y no usa secretos: si este job falla, el problema es la versión o las notas, nunca la firma.

### APK, al pedirlo (~2–4 min)

En orden, en el log:

1. `Tag y versión: 1.0.2` — el tag coincide con `package.json`.
2. `Secretos completos (alias papelvivo).`
3. `SDK: /usr/local/lib/android/sdk · sdkmanager: …/cmdline-tools/latest/bin/sdkmanager` — el paso que prepara el SDK que ya trae el runner, en lugar de `android-actions/setup-android`. No instala nada: comprueba que el SDK exista y deja `sdkmanager` en el `PATH`.
4. `Android SDK: …` y `build-tools: 37.0.0` — lo imprime `build-apk.mjs --print-tools` dentro del paso que instala plataforma y build-tools.
5. `La validación usa build-tools 37.0.0, la misma que instala este workflow.` — compara lo que resuelve `--print-tools` con `BUILD_TOOLS`; si el runner trae una más nueva que la declarada, el job se corta acá y no compila con otra.
6. El bloque de validación con `✔` en paquete, `versionCode` (`10002`), `versionName` (`1.0.2`), `minSdkVersion` (`24`), `targetSdkVersion` (`36`), firma v2, huella, web empaquetada, APK universal sin librerías nativas y frescura.
7. `Release v1.0.2 publicado con el APK (sin IPA).` El IPA es opcional: si llega, se adjunta al release ya publicado.

El run completo del 29 nov (`46243126995`) tardó **2 min 07 s**, con `BUILD SUCCESSFUL in 1m 37s`: el SDK y las dependencias ya vienen en la imagen. Los primeros runs de cada serie, con todo frío, tardan unos minutos más.

### IPA, al pedirlo (estimación sin medir)

1. `Secretos completos (método de exportación: ad-hoc).`
2. `1 identidad(es) de firma disponibles en el llavero.`
3. `Perfil ad-hoc con dispositivos registrados.` y `Perfil instalado: <nombre> (<uuid>)`.
4. `xcodebuild archive` sin errores de firma y el export generando el `.ipa`.

**No hay duración medida.** Ninguna corrida de iOS pasó del paso de los secretos: las dos del 28 nov (`46127188951` y `46186928716`) terminaron en 10–15 s, sin llegar a compilar. Los 20–35 minutos que decía antes esta sección eran una estimación de lo que suele tardar un `xcodebuild archive` con dependencias frías, no una medición de este repo; el primer IPA real dirá cuánto es.

## 4. Si el APK termina antes que el IPA

Es lo esperado: el APK tarda unos 2–4 minutos y el IPA, cuando el workflow llega a compilar, bastante más —todavía sin medición (ver la sección 3)—. **No hay nada que arreglar y no hay que publicar nada a mano.**

El APK completa el borrador —lo crea si no existe, por ejemplo si el release nunca se armó—, sube `papelvivo-1.0.2.apk` y su `.sha256`, y lo publica en el mismo paso: el IPA es opcional. En el log se lee `Release v1.0.2 publicado con el APK (sin IPA).`

Para confirmarlo:

```bash
gh release view v1.0.2 --json isDraft,assets -q '{draft: .isDraft, assets: [.assets[].name]}'
# {draft: false, assets: ["papelvivo-1.0.2.apk", "papelvivo-1.0.2.apk.sha256"]}
```

Cuando el IPA termina, su paso de publicación sube el archivo al mismo release y el log lo dice: `Release v1.0.2 ya estaba publicado; sólo se actualizaron los archivos.`

Si el IPA falla, no hay nada roto: el release ya está público con el APK y sirve. Para reintentarlo:

```bash
gh workflow run ios-ipa.yml -f tag=v1.0.2   # arreglar el secreto y reintentar sobre el tag
```

Eso también se hace desde la UI: *Actions → IPA de iOS → Re-run failed jobs*.

## 5. Verificación final

```bash
gh release view v1.0.2 --json isDraft,assets -q '{draft: .isDraft, assets: [.assets[].name]}'
# {draft: false, assets: ["papelvivo-1.0.2.apk", "papelvivo-1.0.2.apk.sha256", "papelvivo-1.0.2.ipa"]}

gh release download v1.0.2 --pattern 'papelvivo-1.0.2.apk*'
sha256sum -c papelvivo-1.0.2.apk.sha256     # tiene que decir OK
```

Queda fuera del log, y por lo tanto hay que probarlo a mano: instalar el APK en un teléfono y el IPA en un dispositivo con UDID registrado.

## 6. Si algo falla

| Síntoma en el log | Causa | Qué hacer |
|---|---|---|
| `Faltan secretos: …` | secreto ausente o con otro nombre | cargarlo y pedir el binario otra vez (`-f tag=…`) o *Re-run failed jobs* |
| `El tag «…» no tiene la forma vX.Y.Z` | el input no es una versión: un nombre de rama, `latest`, o algo con otras letras | pasar `v1.0.2` (o `1.0.2`) |
| `reference not found` en el checkout | el formato era válido pero ese tag no existe | crear el tag, o pasar uno que exista (`git tag -l`) |
| `✖ huella del certificado: esperado 3D:07…, obtenido 3D:0…` | el `.jks` cargado no es la clave de subida | corregir `ANDROID_KEYSTORE_BASE64` |
| `✖ huella del certificado: esperado 3D:07…, obtenido sin huella` | la validación no encontró el digest en la salida de `apksigner` (build-tools 37 lo escribe como `V2 Signer: certificate SHA-256 digest`) | actualizar la lectura en `scripts/build-apk.mjs` y `build-apks.mjs`; con la firma v2 en verde, el keystore está bien |
| `La validación usaría build-tools X, no la Y` | el runner trae una build-tools más alta que la declarada en `BUILD_TOOLS` | subir `BUILD_TOOLS` en `android-apk.yml`; el job no compila hasta que coincidan |
| `Could not read script …/cordova.variables.gradle as it does not exist` | falta `android/capacitor-cordova-android-plugins/`, que no está versionada | usar `capacitor sync` (lo hace `build-apk.mjs`); no versionar esa carpeta |
| `El .p12 no dejó ninguna identidad de firma válida` | certificado caducado o exportado sin clave privada | reexportar el `.p12` |
| `El perfil es para …, no para com.papelvivo.app` | perfil de otra app | descargar el correcto |
| `El perfil caducó el …` | perfil vencido | renovarlo en el portal |
| `El método es ad-hoc y el perfil no tiene ProvisionedDevices` | perfil de App Store con método ad-hoc | usar un perfil Ad Hoc con UDIDs o cambiar `IOS_EXPORT_METHOD` |
| El release sigue en borrador | el APK no se subió | pedirlo con `gh workflow run android-apk.yml -f tag=…` y revisar ese paso |
| `Tag y versión` no coincide | el tag pasado al workflow no es el de `package.json` | pasar el tag correcto con `-f tag=…`, o rehacer el tag si está mal puesto |

Rehacer un tag mal puesto:

```bash
git tag -d v1.0.2
git tag -a v1.0.2 -m "PapelVivo 1.0.2 (versionCode 10002)" main
git push --force origin v1.0.2     # sólo si el tag ya estaba en GitHub
```

Si el tag todavía no está en GitHub, terminá en el segundo comando: no hay nada que forzar. Ya publicado, el `--force` es obligatorio —un tag no avanza solo— y vuelve a correr `tag-release.yml`, que actualiza las notas del mismo release en vez de duplicarlo. Los workflows de firma no se disparan solos: si ya se habían pedido los binarios, hay que pedirlos de nuevo con `-f tag=…` para que compilen el árbol nuevo.

## 7. Tags siguientes

Se repite desde el paso 1 con el número nuevo. Antes hay que subir `version` en
`package.json`: el APK se compila en el runner, y ese workflow aborta si el tag
que se le pasa con `-f tag=…` no coincide con esa versión; el `versionCode` sale
de ella. Después del push, el APK se pide con `gh workflow run android-apk.yml -f tag=v1.0.3`; sin eso el release queda en borrador, que es lo que se ve como «no hay release».

El tag se crea cuando el commit ya es el definitivo. Si después entra un commit de mantenimiento, hay que recrearlo antes de empujar —`git tag -d v1.0.2` y `git tag -a v1.0.2 -m "PapelVivo 1.0.2 (versionCode 10002)" main`—; si ya estaba publicado, además con `--force`, según la sección 6.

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
bun scripts/build-apk.mjs --copy=dist/papelvivo-1.0.2.apk
```

- **JDK 21, no 17**: `.tools/` tiene los dos —el 17 es el pedido original, el 21 lo
  exige Capacitor 8— y el build usa el 21. Si `.tools/jdk-21*` no existe, se arma
  como describe el README y `java -version` tiene que decir `21`.
- **SDK**: `.tools/android-sdk`, hoy con `build-tools;37.0.0` y
  `platforms;android-36`. La elección no es configurable: `build-apk.mjs` toma la
  build-tools **más alta** que haya en el SDK, y `--print-tools` imprime cuál
  eligió. Por eso, si hay más de una versión instalada, la que vale es la mayor:
  instalá 37.0.0 y no des por buena una 36 que quede al lado.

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
BT="$PWD/.tools/android-sdk/build-tools/37.0.0"

"$BT/apksigner" verify --print-certs "$APK"   # firmante y esquema v2
"$BT/aapt2" dump badging "$APK" | head -1     # versionCode y versionName
sha256sum "$APK" dist/papelvivo-1.0.2.apk     # mismo hash en las dos copias
```

El SHA-256 cambia en cada compilación —los ZIP internos llevan fecha—, así que el
`.sha256` que se publica tiene que generarse desde el archivo que se sube y no
reusarse de una corrida anterior. Se genera dentro de `dist/` para que quede el
nombre relativo, que es lo que espera `sha256sum -c` cuando los dos archivos están
en la misma carpeta:

```bash
cd dist
sha256sum papelvivo-1.0.2.apk > papelvivo-1.0.2.apk.sha256
sha256sum -c papelvivo-1.0.2.apk.sha256      # papelvivo-1.0.2.apk: OK
cd ..
```

Con eso el par queda listo para el release, que recibe los dos archivos como
argumentos:

```bash
bash scripts/publish-release.sh v1.0.2 \
  dist/papelvivo-1.0.2.apk dist/papelvivo-1.0.2.apk.sha256
```

El script crea el release en borrador, sube los dos archivos y **lo publica en el mismo paso**: no hace falta `gh release edit --draft=false`. El IPA es opcional; si existiera, se sumaría al mismo release.

El cuerpo del release sale de `notas-release-v<versión>.md` —con la `v` del tag, el mismo nombre que el archivo—, no de `--generate-notes`. `check:release-notes` lo controla en `verify` y como paso propio en los tres workflows, siempre antes de compilar o de crear el borrador, y verifica tres cosas: que el archivo exista con ese nombre; que el tag local `v<versión>`, si existe, traiga el archivo con el mismo texto que el árbol; y que el cuerpo salga del commit del tag —el workflow hace checkout del tag, no de `main`—.

Un tag atrasado con la nota igual **no** rompe `verify`: avisa con `⚠ El tag … no apunta a HEAD`, porque el texto del borrador sería el mismo. Lo que sí falla es el cuerpo viejo:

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
