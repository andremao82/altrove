"""Genera le icone PNG del gioco (cubo isometrico su sfondo sfumato) senza librerie esterne.
Uso: python3 tools/make-icons.py
"""
import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"


def hexrgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


BG_TOP, BG_BOT = hexrgb("#f8e1d4"), hexrgb("#c99bc0")
TOP, LEFT, RIGHT = hexrgb("#fbf3ea"), hexrgb("#c9968f"), hexrgb("#ebc2ad")
GEM = hexrgb("#fff1b8")


def inside(px, py, poly):
    res = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / (yj - yi) + xi:
            res = not res
        j = i
    return res


def render(size):
    c30 = math.cos(math.pi / 6)
    s = size * 0.27
    cx, cy = size / 2, size * 0.56
    top = [(cx, cy - s), (cx + s * c30, cy - s / 2), (cx, cy), (cx - s * c30, cy - s / 2)]
    left = [(cx - s * c30, cy - s / 2), (cx, cy), (cx, cy + s), (cx - s * c30, cy + s / 2)]
    right = [(cx, cy), (cx + s * c30, cy - s / 2), (cx + s * c30, cy + s / 2), (cx, cy + s)]
    g = s * 0.16
    gy = cy - s * 1.45
    gem = [(cx, gy - g * 1.4), (cx + g, gy), (cx, gy + g * 1.4), (cx - g, gy)]
    rows = []
    for y in range(size):
        t = y / (size - 1)
        bg = tuple(round(BG_TOP[k] + (BG_BOT[k] - BG_TOP[k]) * t) for k in range(3))
        row = bytearray([0])
        for x in range(size):
            px, py = x + 0.5, y + 0.5
            col = bg
            # alone della gemma
            d = math.hypot(px - cx, py - gy) / (s * 0.9)
            if d < 1:
                a = (1 - d) ** 2 * 0.6
                col = tuple(round(col[k] + (255 - col[k]) * a) for k in range(3))
            for poly, pc in ((left, LEFT), (right, RIGHT), (top, TOP), (gem, GEM)):
                if inside(px, py, poly):
                    col = pc
            row += bytes(col)
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


OUT.mkdir(exist_ok=True)
for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)):
    (OUT / name).write_bytes(render(size))
    print("scritta", OUT / name)
