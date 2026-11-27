"""
Compone el gráfico destacado 1024×500 para Google Play a partir de la captura
del lector en el teléfono (la primera del teléfono es la estantería vacía, que
no sirve para el gráfico). Se ejecuta después de play-store/capture.mjs y de
`make_fonts.py` (que convierte los woff2 de la app a los TTF de
`play-store/fonts/`).

    /tmp/venv-fonts/bin/python play-store/make_fonts.py
    python3 play-store/compose.py

No se nombran portales de descarga: el texto es propio y la captura sale de la
build de tienda.
"""
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
FONTS = ROOT / 'play-store' / 'fonts'

W, H = 1024, 500
BG = (243, 242, 236)
INK = (38, 34, 27)
MUTED = (91, 85, 71)
ACCENT = (180, 83, 9)
LINE = (221, 214, 199)
FOOTER = (122, 115, 100)

# Tipografías reales de la app: Fraunces para la marca editorial, Lora para el
# cuerpo de lectura y Plus Jakarta Sans para la interfaz.
SERIF = FONTS / 'fraunces-700.ttf'
SANS = FONTS / 'plus-jakarta-sans-400.ttf'
SANS_BOLD = FONTS / 'plus-jakarta-sans-700.ttf'

if not all(p.exists() for p in (SERIF, SANS, SANS_BOLD)):
    sys.exit('Faltan los TTF en play-store/fonts: corré play-store/make_fonts.py primero.')

canvas = Image.new('RGB', (W, H), BG)
draw = ImageDraw.Draw(canvas)

# ── Captura del teléfono a la derecha ────────────────────────────────────────
shot = Image.open(ROOT / 'play-store/phone/phone-03-lector.png').convert('RGB')
target_h = 452
scale = target_h / shot.height
phone = shot.resize((round(shot.width * scale), target_h), Image.LANCZOS)
radius = 12

mask = Image.new('L', phone.size, 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, phone.width, phone.height), radius=radius, fill=255)

phone_x, phone_y = W - phone.width - 44, (H - target_h) // 2
shadow = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
shadow_layer = Image.new('RGBA', phone.size, (0, 0, 0, 0))
shadow_layer.paste(Image.new('RGBA', phone.size, (60, 50, 35, 60)), (0, 0), mask)
shadow.paste(shadow_layer, (phone_x, phone_y + 14), shadow_layer)
shadow = shadow.filter(ImageFilter.GaussianBlur(16))
canvas.paste(shadow, (0, 0), shadow)
canvas.paste(phone, (phone_x, phone_y), mask)

draw.rounded_rectangle(
    (phone_x, phone_y, phone_x + phone.width, phone_y + phone.height),
    radius=radius,
    outline=(214, 206, 190),
    width=2,
)


def font(path: pathlib.Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size)


def fitted(path: pathlib.Path, size: int, text: str, max_width: float) -> ImageFont.FreeTypeFont:
    """El tamaño más grande que entra en `max_width` sin desbordar la columna."""
    while size > 12:
        candidate = font(path, size)
        if draw.textlength(text, font=candidate) <= max_width:
            return candidate
        size -= 1
    return font(path, size)


# ── Texto ────────────────────────────────────────────────────────────────────
x = 64
text_width = phone_x - x - 28

label = 'LECTOR DE LIBROS Y CÓMICS'
label_font = font(SANS_BOLD, 17)
draw.text((x, 108), label, font=label_font, fill=ACCENT, anchor='ls')

wordmark = 'PapelVivo'
title_font = fitted(SERIF, 84, wordmark, text_width)
draw.text((x, 194), wordmark, font=title_font, fill=INK, anchor='ls')

body_font = font(SANS, 21)
draw.text((x, 250), 'Leé EPUB, PDF y cómics en tu teléfono o tablet,', font=body_font, fill=MUTED, anchor='ls')
draw.text((x, 278), 'con modo papel, nocturno, color y lectura en voz alta.', font=body_font, fill=MUTED, anchor='ls')

# Chips
chip_font = font(SANS_BOLD, 16)
chips = ['Funciona sin conexión', 'Sin cuentas', 'Sin anuncios']
chip_x, chip_y, gap, pad_x, chip_h = x, 330, 10, 16, 40
for chip in chips:
    box_w = draw.textlength(chip, font=chip_font) + pad_x * 2
    draw.rounded_rectangle((chip_x, chip_y, chip_x + box_w, chip_y + chip_h), radius=20, outline=LINE, width=2)
    draw.text((chip_x + pad_x, chip_y + chip_h / 2 + 1), chip, font=chip_font, fill=INK, anchor='lm')
    chip_x += box_w + gap

draw.text((x, 438), 'EPUB · CBZ · FB2 · PDF · TXT', font=font(SANS, 16), fill=FOOTER, anchor='ls')

canvas.save(ROOT / 'play-store/feature-graphic-1024x500.png', optimize=True)
print(
    'feature graphic:',
    canvas.size,
    f'· título {title_font.size}px',
    f'· ancho del título {draw.textlength(wordmark, font=title_font):.0f}px de {text_width:.0f}px',
)
