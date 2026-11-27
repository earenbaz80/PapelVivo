"""
Arma `play-store/ficha/` con todo lo que pide Google Play, a partir de lo que ya
genera el proyecto:

    python3 play-store/prepare-listing.py

- `icono-512x512.png`: `assets/icon.png` (1024) reducido, con alfa.
- `grafico-destacado-1024x500.png`: copia del gráfico de `compose.py`.
- `capturas/telefono`, `capturas/tablet-7`, `capturas/tablet-10`: las capturas
  de `capture.mjs`, pasadas a RGB (Play no acepta transparencia en capturas).
- `descripcion-corta.txt` y `descripcion-larga.txt`: copiados de
  `play-store/textos/`, que es donde se escriben.

`play-store/ficha/` es salida generada y no se versiona: los originales son el
icono, el gráfico destacado, las capturas y los textos. Falla si alguna imagen
queda fuera de los límites de Play (320–3840 px por lado, proporción entre 1:2 y
2:1) o si un texto se pasa de los 80 / 4000 caracteres.
"""
import pathlib
import shutil
import sys

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'play-store' / 'ficha'

ICON_SRC = ROOT / 'assets' / 'icon.png'
FEATURE_SRC = ROOT / 'play-store' / 'feature-graphic-1024x500.png'
TEXT_SRC = ROOT / 'play-store' / 'textos'
TEXTS = (
    ('descripcion-corta.txt', 80),
    ('descripcion-larga.txt', 4000),
)

SETS = [
    ('telefono', ROOT / 'play-store' / 'phone'),
    ('tablet-7', ROOT / 'play-store' / 'tablet-7'),
    ('tablet-10', ROOT / 'play-store' / 'tablet-10'),
]

MIN_SIDE = 320
MAX_SIDE = 3840
MIN_RATIO = 0.5
MAX_RATIO = 2.0

problems: list[str] = []
rows: list[tuple[str, str, str]] = []


def note(path: pathlib.Path, label: str) -> None:
    rows.append((label, f'{path.stat().st_size / 1024:.0f} KB', str(path.relative_to(ROOT))))


def check_shot(image: Image.Image, name: str) -> None:
    width, height = image.size
    ratio = width / height
    if not (MIN_SIDE <= width <= MAX_SIDE and MIN_SIDE <= height <= MAX_SIDE):
        problems.append(f'{name}: {width}x{height} fuera de {MIN_SIDE}-{MAX_SIDE} px')
    if not (MIN_RATIO <= ratio <= MAX_RATIO):
        problems.append(f'{name}: proporción {ratio:.3f} fuera de 1:2 y 2:1')


OUT.mkdir(parents=True, exist_ok=True)

# ── Ícono ────────────────────────────────────────────────────────────────────
if not ICON_SRC.exists():
    sys.exit(f'Falta {ICON_SRC.relative_to(ROOT)}')
icon = Image.open(ICON_SRC).convert('RGBA').resize((512, 512), Image.LANCZOS)
icon_path = OUT / 'icono-512x512.png'
icon.save(icon_path, optimize=True)
note(icon_path, 'icono 512x512')

# ── Gráfico destacado ────────────────────────────────────────────────────────
if not FEATURE_SRC.exists():
    sys.exit(
        f'Falta {FEATURE_SRC.relative_to(ROOT)}: generálo con compose.py '
        '(necesita play-store/phone/phone-01-inicio.png).'
    )
feature = Image.open(FEATURE_SRC).convert('RGB')
if feature.size != (1024, 500):
    problems.append(f'gráfico destacado: {feature.size[0]}x{feature.size[1]}, Play pide 1024x500')
feature_path = OUT / 'grafico-destacado-1024x500.png'
feature.save(feature_path, optimize=True)
note(feature_path, 'gráfico destacado 1024x500')

# ── Capturas ─────────────────────────────────────────────────────────────────
for folder, source in SETS:
    target = OUT / 'capturas' / folder
    # Se vacía antes de copiar: si una captura cambió de nombre, la vieja no
    # queda dando vueltas en la ficha.
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)
    files = sorted(source.glob('*.png'))
    if len(files) < 2:
        problems.append(f'{folder}: {len(files)} captura(s), Play pide al menos 2')
    for file in files:
        image = Image.open(file).convert('RGB')
        check_shot(image, f'{folder}/{file.name}')
        destination = target / file.name
        image.save(destination, optimize=True)
        note(destination, f'{folder}/{file.stem}')

# ── Textos ───────────────────────────────────────────────────────────────────
for name, limit in TEXTS:
    source = TEXT_SRC / name
    if not source.exists():
        sys.exit(f'Falta {source.relative_to(ROOT)}')
    text = source.read_text(encoding='utf-8')
    length = len(text.strip())
    if length > limit:
        problems.append(f'{name}: {length} caracteres, Play admite {limit}')
    destination = OUT / name
    destination.write_text(text, encoding='utf-8')
    rows.append((name, f'{length} car.', str(destination.relative_to(ROOT))))

print(f'{"pieza":34} {"peso":>8}  ruta')
for label, size, path in rows:
    print(f'{label:34} {size:>8}  {path}')

if problems:
    print('\n✖ Problemas:')
    for problem in problems:
        print(f'  - {problem}')
    sys.exit(1)

print(f'\n✔ {len(rows)} piezas listas en play-store/ficha/')
