import math
import os
import struct
import zlib
from pathlib import Path

BUILD_DIR = Path(__file__).resolve().parent.parent / "build"


def make_png(size: int) -> bytes:
    w = h = size
    rows = []
    cx = cy = (size - 1) / 2.0
    r_outer = size * 0.44
    r_inner = size * 0.31
    r_core = size * 0.14

    for y in range(h):
        row = bytearray([0])  # filter type 0
        for x in range(w):
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)
            angle = math.atan2(dy, dx)

            # Dark obsidian rounded square background (#0A0B0D -> #121418)
            corner = max(abs(dx), abs(dy))
            if corner > size * 0.48:
                row.extend((0, 0, 0, 0))
                continue

            # Subtle border (#22262E)
            if corner > size * 0.455:
                row.extend((0, 229, 255, 190))
                continue

            r, g, b, a = 10, 11, 13, 255

            # Radial cyan glow
            if dist < r_outer:
                glow = max(0.0, 1.0 - dist / r_outer) ** 2.2
                r = int(r + 0 * glow)
                g = int(g + 75 * glow)
                b = int(b + 100 * glow)

            # Outer orbital ring (#00E5FF)
            if abs(dist - r_inner) < size * 0.022:
                ring_a = 1.0 - abs(dist - r_inner) / (size * 0.022)
                r = int(r * (1 - ring_a) + 0 * ring_a)
                g = int(g * (1 - ring_a) + 229 * ring_a)
                b = int(b * (1 - ring_a) + 255 * ring_a)

            # Golden particle core + scale-of-justice vertical balance motif
            wave = math.sin(angle * 6) * size * 0.025
            if dist < r_core + wave:
                core_a = max(0.0, min(1.0, 1.0 - (dist / (r_core + size * 0.05))))
                r = int(r * (1 - core_a) + 245 * core_a)
                g = int(g * (1 - core_a) + 175 * core_a)
                b = int(b * (1 - core_a) + 35 * core_a)

            # Acid lime accent dot at top-right orbital node (#D4FF00)
            nx = cx + r_inner * math.cos(-0.6)
            ny = cy + r_inner * math.sin(-0.6)
            if math.hypot(x - nx, y - ny) < size * 0.045:
                r, g, b = 212, 255, 0

            row.extend((max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)), a))
        rows.append(bytes(row))

    raw_data = b"".join(rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    idat = zlib.compress(raw_data, 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def make_ico_from_png(png_bytes: bytes, size: int = 256) -> bytes:
    # ICO header with embedded PNG (supported on Vista+ and electron-builder)
    w_byte = 0 if size >= 256 else size
    h_byte = 0 if size >= 256 else size
    icon_dir = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", w_byte, h_byte, 0, 0, 1, 32, len(png_bytes), 6 + 16)
    return icon_dir + entry + png_bytes


def main():
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    png_512 = make_png(512)
    png_256 = make_png(256)
    (BUILD_DIR / "icon.png").write_bytes(png_512)
    (BUILD_DIR / "icon.ico").write_bytes(make_ico_from_png(png_256, 256))
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="44" fill="#0A0B0D" stroke="#22262E" stroke-width="6"/>
  <circle cx="128" cy="128" r="82" fill="none" stroke="#00E5FF" stroke-width="4" stroke-dasharray="10 6"/>
  <circle cx="128" cy="128" r="46" fill="#F5A623" fill-opacity="0.9"/>
  <circle cx="195" cy="82" r="10" fill="#D4FF00"/>
</svg>"""
    (BUILD_DIR / "icon.svg").write_text(svg, encoding="utf-8")
    print("Generated build/icon.png, build/icon.ico, build/icon.svg")


if __name__ == "__main__":
    main()
