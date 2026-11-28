#!/usr/bin/env bash
# Adjunta archivos al release del tag y lo publica en cuanto está el APK. El IPA
# es opcional: si algún día se compila, se suma al mismo release. Lo llaman los
# dos workflows (APK e IPA), que corren en paralelo.
#
#   bash scripts/publish-release.sh v1.0.1 dist/papelvivo-1.0.1.apk dist/papelvivo-1.0.1.apk.sha256
#
# El release se crea como **borrador** y sale de borrador apenas el APK está
# adjunto, así nadie ve un release sin nada que instalar. Sin IPA —no hay macOS
# en el flujo— el APK solo alcanza. El cuerpo del release son las notas del
# repositorio (`notas-release-v<versión>.md`, con la `v` del tag); sin ese archivo
# el script falla
# antes de crear nada. Necesita `gh` en el PATH y `GH_TOKEN` con permiso de
# escritura sobre los releases.
set -euo pipefail

tag="${1:-}"
if [ -z "$tag" ]; then
  echo "Uso: bash scripts/publish-release.sh <tag> <archivo>..." >&2
  exit 1
fi
shift
if [ "$#" -eq 0 ]; then
  echo "Falta al menos un archivo para adjuntar al release $tag." >&2
  exit 1
fi

version="${tag#v}"
apk_name="papelvivo-${version}.apk"
ipa_name="papelvivo-${version}.ipa"

# 0a. El cuerpo sale de las notas versionadas, no de `--generate-notes`: ese
#     modo dejaba sólo «Full Changelog», así que la ficha de instalación
#     (requisitos, verificación del hash, aviso sobre Play) nunca llegaba a
#     quien descarga. Sin el archivo de la versión del tag no se crea nada:
#     un release con el cuerpo vacío es exactamente lo que hay que evitar.
#     Se buscan dos ubicaciones: la raíz del directorio actual (los workflows
#     corren desde el checkout) y la carpeta de arriba del script. La relativa
#     va primero porque una ruta absoluta armada con `$PWD` puede no abrir en
#     rutas con tildes o guiones en otra normalización Unicode.
#     El nombre lleva la `v` del tag: es el mismo que usa el repositorio
#     (`notas-release-v1.0.2.md` para `v1.0.2`), no el de package.json a secas,
#     para que el archivo y el tag se puedan buscar juntos.
script_dir=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
notes_name="notas-release-${tag}.md"
notes_file=""
for candidate in "$notes_name" "${script_dir}/../${notes_name}"; do
  if [ -f "$candidate" ]; then
    notes_file="$candidate"
    break
  fi
done
if [ -z "$notes_file" ]; then
  echo "Falta $notes_name: el release $tag lo usa como cuerpo." >&2
  echo "Escribilo en la raíz del repositorio y commiteálo antes de empujar el tag." >&2
  exit 1
fi

# 0b. Verificar los archivos antes de crear nada: un release en borrador vacío
#    se queda ahí, invisible, y después estorba al reintentar.
for file in "$@"; do
  if [ ! -f "$file" ]; then
    echo "No existe el archivo a adjuntar: $file" >&2
    exit 1
  fi
done

# 1. Asegurar que el release existe, en borrador. Los dos workflows pueden
#    intentar crearlo a la vez: el que pierde reintenta y sigue.
for attempt in 1 2 3 4 5; do
  if gh release view "$tag" > /dev/null 2>&1; then
    break
  fi
  gh release create "$tag" --draft --title "PapelVivo $version" --notes-file "$notes_file" > /dev/null 2>&1 || true
  # Revisar enseguida: si el create funcionó no hace falta esperar.
  if gh release view "$tag" > /dev/null 2>&1; then
    break
  fi
  sleep 3
done
if ! gh release view "$tag" > /dev/null; then
  echo "No se pudo crear ni encontrar el release $tag." >&2
  exit 1
fi

# 1b. Las notas se reescriben siempre: el release pudo crearlo una corrida
#     anterior (o un tag viejo) con otro cuerpo, y este script es el único que
#     lo arma. Un release ya publicado también se corrige acá.
if ! gh release edit "$tag" --notes-file "$notes_file" > /dev/null; then
  echo "No se pudieron poner las notas de $notes_file en el release $tag." >&2
  exit 1
fi

# 2. Subir cada archivo, con reintentos por si la API falla transitoriamente.
for file in "$@"; do
  uploaded=""
  for attempt in 1 2 3 4 5; do
    if gh release upload "$tag" "$file" --clobber; then
      uploaded=1
      break
    fi
    sleep 5
  done
  if [ -z "$uploaded" ]; then
    echo "No se pudo subir $file al release $tag tras 5 intentos." >&2
    exit 1
  fi
done

# 3. Publicar apenas el APK está adjunto y el release sigue en borrador. El IPA
#    es opcional: sin macOS no se compila, y el APK solo ya sirve para instalar
#    por sideload. Si el IPA llega después, el paso 1 lo encuentra ya publicado.
if [ "$(gh release view "$tag" --json isDraft -q .isDraft)" != "true" ]; then
  echo "El release $tag ya estaba publicado; sólo se actualizaron los archivos."
  exit 0
fi

assets=$(gh release view "$tag" --json assets -q '.assets[].name')
if ! grep -qx "$apk_name" <<< "$assets"; then
  echo "Release $tag en borrador: falta $apk_name. Lo publica el job que lo suba; el IPA es opcional."
  exit 0
fi

if gh release edit "$tag" --draft=false; then
  if grep -qx "$ipa_name" <<< "$assets"; then
    echo "Release $tag publicado con APK e IPA."
  else
    echo "Release $tag publicado con el APK (sin IPA)."
  fi
  exit 0
fi
# Los dos workflows pueden llegar acá en el mismo instante: si el otro publicó
# primero, esto no es un fallo.
if [ "$(gh release view "$tag" --json isDraft -q .isDraft)" = "false" ]; then
  echo "El release $tag ya estaba publicado."
  exit 0
fi
echo "No se pudo publicar el release $tag." >&2
exit 1
