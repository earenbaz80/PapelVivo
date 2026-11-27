#!/usr/bin/env python3
"""
Prepara `sites/app/` —los assets que se publican— a partir de `dist/`.

    bun run --bun cap:sync        # deja dist/ con la build de tienda
    python3 sites/prepare.py      # arma sites/app/ listo para desplegar

Por qué no se publica `dist/` tal cual: el despliegue completo (8,4 MiB) es
rechazado por Cloudflare. Se omiten los originales de `dist/src/assets/images`
(4,9 MiB de arte de muestra que la app sólo referencia por ruta) y se sirven
copias a 900 px, con lo que `sites/app` queda en 52 archivos y 5,31 MiB
(5.565.165 bytes; mebibytes, 1 MiB = 1.048.576 bytes, equivalentes a 5,56 MB
decimales).
"""
import pathlib
import shutil
import sys

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
OUT = ROOT / 'sites' / 'app'
SKIP = {'src', '_redirects'}
IMAGE_WIDTH = 900
IMAGE_QUALITY = 78


def main() -> int:
    if not (DIST / 'index.html').exists():
        print('Falta dist/index.html: corré `bun run --bun cap:sync` primero.', file=sys.stderr)
        return 1

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    for entry in sorted(DIST.iterdir()):
        if entry.name in SKIP:
            continue
        target = OUT / entry.name
        if entry.is_dir():
            shutil.copytree(entry, target)
        else:
            shutil.copy2(entry, target)

    images = sorted((DIST / 'src' / 'assets' / 'images').glob('*'))
    if images:
        dest = OUT / 'src' / 'assets' / 'images'
        dest.mkdir(parents=True, exist_ok=True)
        for image in images:
            # El arte vectorial no se reescala: ya pesa poco y perdería la ventaja
            # de escalar en pantalla. Sólo se copia tal cual.
            if image.suffix.lower() == '.svg':
                shutil.copy2(image, dest / image.name)
                continue
            picture = Image.open(image).convert('RGB')
            width = IMAGE_WIDTH
            picture = picture.resize(
                (width, round(picture.height * width / picture.width)), Image.LANCZOS
            )
            picture.save(
                dest / image.name,
                'JPEG',
                quality=IMAGE_QUALITY,
                optimize=True,
                progressive=True,
            )

    files = [p for p in OUT.rglob('*') if p.is_file()]
    total = sum(p.stat().st_size for p in files)
    print(f'sites/app listo: {len(files)} archivos, {total / 1048576:.2f} MiB')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
