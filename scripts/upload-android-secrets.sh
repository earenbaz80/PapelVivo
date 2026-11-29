#!/usr/bin/env bash
#
# Sube los cuatro secretos de firma de Android al repositorio de GitHub.
#
# Los valores salen de `android/keystore.properties` y de `android/*.jks`, y
# viajan por stdin a `gh secret set`: no se imprimen, no se pasan como argumento
# —quedarían visibles en `ps` y en el historial del shell— y no se escriben en
# ningún archivo temporal. La única salida son los nombres de los secretos.
#
#   scripts/upload-android-secrets.sh --dry-run   # muestra el plan, no toca GitHub
#   scripts/upload-android-secrets.sh             # requiere `gh auth login` antes
#
# Requisitos: `git`, `gh` 2.x y `base64`. Si está `.tools/jdk-21*`, usa su
# `keytool` para comprobar que la contraseña y el alias abren el keystore antes de
# subir nada; si no, lo intenta con el `keytool` del PATH y, si no hay, se saltea
# la comprobación avisando.
#
# Los secretos que crea o sobrescribe son los mismos que exige
# `.github/workflows/android-apk.yml`: ANDROID_KEYSTORE_BASE64,
# ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS y ANDROID_KEY_PASSWORD.
#
# Códigos de salida: 0 si subió (o si el `--dry-run` salió limpio), 1 por un
# problema de los valores o del entorno, 2 por uso incorrecto.
set -euo pipefail

DRY_RUN=0
REPO="${GH_REPO:-}"

usage() {
  cat <<'TXT'
Sube los cuatro secretos de firma de Android al repositorio de GitHub.

Los valores salen de android/keystore.properties y de android/*.jks, y viajan
por stdin a `gh secret set`: no se imprimen, no se pasan como argumento y no se
escriben en ningún archivo temporal. La salida sólo muestra nombres y tamaños.

Uso: upload-android-secrets.sh [--dry-run] [--repo owner/nombre]

  --dry-run            muestra qué subiría, sin llamar a gh
  --repo owner/nombre   destino; por defecto, el owner/nombre de remote.origin
  -h, --help            esta ayuda

Requiere gh 2.x con sesión (`gh auth login`), salvo en --dry-run. Antes de subir
nada comprueba con keytool que la contraseña y el alias abran el keystore.
TXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --repo)
      [ $# -ge 2 ] || { echo "--repo necesita owner/nombre" >&2; exit 2; }
      REPO="$2"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "Argumento desconocido: $1" >&2; usage >&2; exit 2 ;;
  esac
done

die() { echo "✖ $*" >&2; exit 1; }
ok() { echo "✔ $*"; }
step() { echo "→ $*"; }

cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2>/dev/null || echo .)"

PROPS="android/keystore.properties"
[ -f "$PROPS" ] || die "no encuentro $PROPS"
[ -r "$PROPS" ] || die "$PROPS no es legible"

# Lee una clave del .properties sin interpretar nada: en un archivo de Java la
# barra invertida es escape, y acá se sube el texto tal cual está escrito, que es
# lo que el workflow vuelve a escapar al escribir su propio archivo.
prop() {
  awk -v key="$1" 'index($0, key "=") == 1 { print substr($0, length(key) + 2) }' "$PROPS" | tr -d '\r'
}

STORE_FILE="$(prop storeFile)"
STORE_PASSWORD="$(prop storePassword)"
KEY_ALIAS="$(prop keyAlias)"
KEY_PASSWORD="$(prop keyPassword)"

[ -n "$STORE_FILE" ] || die "$PROPS no declara storeFile"
[ -n "$STORE_PASSWORD" ] || die "$PROPS no declara storePassword"
[ -n "$KEY_ALIAS" ] || die "$PROPS no declara keyAlias"
[ -n "$KEY_PASSWORD" ] || die "$PROPS no declara keyPassword (el workflow lo exige no vacío)"

KEYSTORE="android/$STORE_FILE"
[ -f "$KEYSTORE" ] || die "no encuentro el keystore $KEYSTORE"

# Una barra invertida en un valor de .properties está duplicada por el escape de
# Java: si aparece, el valor leído no es el literal y hay que revisarlo a mano.
# Se avisa sin imprimir el valor.
for name in storePassword keyAlias keyPassword; do
  value="$(prop "$name")"
  case "$value" in
    *\\*) echo "⚠ $name contiene una barra invertida (escapada en .properties): revisá el valor a mano antes de confiar en lo que se sube." >&2 ;;
  esac
done

if [ "$(uname -s)" = "Darwin" ]; then
  KEYSTORE_B64="$(base64 <"$KEYSTORE" | tr -d '\n')"
else
  KEYSTORE_B64="$(base64 -w0 <"$KEYSTORE")"
fi
[ -n "$KEYSTORE_B64" ] || die "no pude codificar $KEYSTORE en base64"

# Comprobación con keytool: si la contraseña o el alias están mal, esto falla acá
# y no en el runner después de instalar el SDK. La salida se descarta entera para
# que no quede nada del keystore en el log.
JDK="$(find .tools -maxdepth 1 -type d -name 'jdk-21*' 2>/dev/null | head -1 || true)"
if [ -n "$JDK" ] && [ -x "$JDK/bin/keytool" ]; then
  KEYTOOL="$JDK/bin/keytool"
elif command -v keytool >/dev/null 2>&1; then
  KEYTOOL="$(command -v keytool)"
else
  KEYTOOL=""
fi

if [ -n "$KEYTOOL" ]; then
  if "$KEYTOOL" -list -keystore "$KEYSTORE" -storepass "$STORE_PASSWORD" -alias "$KEY_ALIAS" >/dev/null 2>&1; then
    ok "El keystore abre con las credenciales del .properties (alias y contraseña)."
  else
    die "el keystore no abre con storePassword/keyAlias de $PROPS: revisá los valores (no los imprimo)."
  fi
else
  echo "⚠ Sin keytool (ni .tools/jdk-21* ni en el PATH): no compruebo las credenciales antes de subirlas." >&2
fi

if [ -z "$REPO" ]; then
  origin="$(git config --get remote.origin.url || true)"
  [ -n "$origin" ] || die "no hay remote.origin y no pasaste --repo"
  REPO="$(printf '%s' "$origin" | sed -E 's#^git@[^:]+:##; s#^https?://[^/]+/##; s#\.git$##')"
fi
printf '%s' "$REPO" | grep -Eq '^[^/]+/[^/]+$' || die "el repositorio «$REPO» no tiene forma owner/nombre"

if [ "$DRY_RUN" -eq 1 ]; then
  if gh auth status >/dev/null 2>&1; then
    AUTH="con sesión"
  else
    AUTH="sin sesión (para --dry-run da igual; el script real exige «gh auth login»)"
  fi
else
  gh auth status >/dev/null 2>&1 ||
    die "gh no tiene sesión. Corré «gh auth login» (GitHub.com → HTTPS → navegador) y volvé a ejecutar esto."
  AUTH="con sesión"
fi

echo
echo "Repositorio: $REPO"
echo "Keystore:    $KEYSTORE ($(wc -c <"$KEYSTORE" | tr -d ' ') bytes, permisos $(stat -c '%a' "$KEYSTORE" 2>/dev/null || echo '?'))"
echo "gh:          $AUTH"
echo
echo "Secretos que $([ "$DRY_RUN" -eq 1 ] && echo 'se subirían' || echo 'se suben') (se sobrescriben si ya existen):"
printf '  %-28s ← %s\n' ANDROID_KEYSTORE_BASE64 "$KEYSTORE en base64 (${#KEYSTORE_B64} caracteres)"
printf '  %-28s ← %s\n' ANDROID_KEYSTORE_PASSWORD "storePassword de $PROPS"
printf '  %-28s ← %s\n' ANDROID_KEY_ALIAS "keyAlias de $PROPS"
printf '  %-28s ← %s\n' ANDROID_KEY_PASSWORD "keyPassword de $PROPS"
echo

if [ "$DRY_RUN" -eq 1 ]; then
  echo "Comandos que ejecutaría, con el valor por stdin y nunca como argumento:"
  for name in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
    echo "  printf '%s' \"\$valor\" | gh secret set $name --repo $REPO"
  done
  echo
  echo "Después:  gh workflow run android-apk.yml -f tag=v$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' package.json)"
  echo
  ok "Dry run: no se llamó a gh y no se subió nada."
  exit 0
fi

# El valor va por stdin: `gh secret set` lo lee de ahí cuando no recibe --body.
# Así no queda en la tabla de procesos ni en el historial.
upload() {
  local name="$1" value="$2"
  step "Subiendo $name"
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" >/dev/null
}

upload ANDROID_KEYSTORE_BASE64 "$KEYSTORE_B64"
upload ANDROID_KEYSTORE_PASSWORD "$STORE_PASSWORD"
upload ANDROID_KEY_ALIAS "$KEY_ALIAS"
upload ANDROID_KEY_PASSWORD "$KEY_PASSWORD"
unset KEYSTORE_B64 STORE_PASSWORD KEY_PASSWORD

echo
step "Secretos en el repositorio (sólo nombres y fechas):"
gh secret list --repo "$REPO" | grep -E '^ANDROID_' || true
echo
ok "Los cuatro secretos de Android están cargados."
echo "Siguiente paso:  gh workflow run android-apk.yml -f tag=v$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' package.json)"
