"""
Convierte las tipografías de la app (woff2 variables) a TTF estáticos para los
assets de la ficha, porque Pillow no lee woff2.

    /tmp/venv-fonts/bin/python play-store/make_fonts.py

Requiere `fonttools` y `brotli` (el venv de /tmp/venv-fonts los tiene). Deja los
TTF en `play-store/fonts/`, que es lo que consume `compose.py`; así la ficha se
recompone sin volver a tocar woff2.
"""
import pathlib
import sys

from fontTools.ttLib import TTFont
from fontTools.ttLib.woff2 import decompress
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / 'public' / 'fonts'
OUT = ROOT / 'play-store' / 'fonts'

# (woff2 de origen, nombre de salida, peso al que se instancia)
JOBS = [
    ('fraunces--normal--400-700--latin.woff2', 'fraunces-700.ttf', 700),
    ('lora--normal--400-700--latin.woff2', 'lora-400.ttf', 400),
    ('lora--italic--400-700--latin.woff2', 'lora-italic-400.ttf', 400),
    ('plus-jakarta-sans--normal--400-700--latin.woff2', 'plus-jakarta-sans-400.ttf', 400),
    ('plus-jakarta-sans--normal--400-700--latin.woff2', 'plus-jakarta-sans-700.ttf', 700),
]

# Ejes que no son de peso: se fijan en su valor neutro para que el TTF sea
# predecible en el render (Fraunces trae SOFT y WONK). `opsz` se deja en su
# valor por defecto: su tabla STAT no declara el 14 y el instanciador falla.
NEUTRAL_AXES = {'SOFT': 0, 'WONK': 0, 'wdth': 100, 'ital': 0}


def build(src_name: str, out_name: str, weight: int) -> None:
    source = SRC / src_name
    if not source.exists():
        raise SystemExit(f'Falta {source}')

    # woff2 -> ttf en memoria
    font = TTFont(source, recalcBBoxes=False, recalcTimestamp=False)
    font.flavor = None

    axes = {axis.axisTag: axis for axis in font['fvar'].axes} if 'fvar' in font else {}
    wanted: dict[str, float] = {}
    if 'wght' in axes:
        wanted['wght'] = weight
    for tag, value in NEUTRAL_AXES.items():
        if tag in axes:
            default = axes[tag].defaultValue
            # Sólo se fijan los ejes que no estén ya en el valor neutro.
            if default != value:
                wanted[tag] = value

    if wanted and 'fvar' in font:
        # Sin renombrar: la tabla STAT de estos subconjuntos no cubre todos los
        # valores fijados y `updateFontNames` aborta la conversión.
        font = instantiateVariableFont(font, wanted, inplace=True, updateFontNames=False)

    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / out_name
    font.save(target)
    name = font['name'].getDebugName(4) or out_name
    print(f'{src_name:52} -> {out_name:26} {target.stat().st_size / 1024:6.0f} KiB  ({name})')


def main() -> int:
    print('ejes detectados:')
    for src_name, _, _ in dict.fromkeys(JOBS):
        font = TTFont(SRC / src_name)
        if 'fvar' in font:
            print(' ', src_name, [a.axisTag for a in font['fvar'].axes])
    for job in JOBS:
        build(*job)
    return 0


if __name__ == '__main__':
    sys.exit(main())
