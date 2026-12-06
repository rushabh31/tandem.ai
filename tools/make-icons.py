#!/usr/bin/env python3
"""Generate Tandem's app icons with the standard library only (zlib + struct).

The mark is the app logo (a house holding a circle and a rounded square, one for
each person) in white on the brand green, drawn with signed distance fields so
edges are antialiased.

Usage: python3 tools/make-icons.py [output-dir]   (default: web/icons next to this folder)
"""
import math
import os
import struct
import sys
import zlib

BRAND = (0x2F, 0x6B, 0x52)
WHITE = (0xFF, 0xFF, 0xFF)

# Logo geometry in its own 32x32 viewBox (same as the in-app SVG).
HOUSE_TOP = [(4.0, 15.0), (16.0, 5.0), (28.0, 15.0)]


def sd_segment(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    qx, qy = ax + t * dx - px, ay + t * dy - py
    return math.hypot(qx, qy)


def sd_polygon(px, py, pts):
    d = float('inf')
    inside = False
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        d = min(d, sd_segment(px, py, ax, ay, bx, by))
        if (ay > py) != (by > py):
            x = ax + (py - ay) * (bx - ax) / (by - ay)
            if px < x:
                inside = not inside
    return -d if inside else d


def sd_round_rect(px, py, x, y, w, h, r):
    cx, cy = x + w / 2, y + h / 2
    qx = abs(px - cx) - (w / 2 - r)
    qy = abs(py - cy) - (h / 2 - r)
    outside = math.hypot(max(qx, 0.0), max(qy, 0.0))
    return outside + min(max(qx, qy), 0.0) - r


def sd_circle(px, py, cx, cy, r):
    return math.hypot(px - cx, py - cy) - r


def sd_house(px, py):
    # Roof pentagon down to y=26, body to y=28 with 2-unit rounded bottom corners.
    roof = sd_polygon(px, py, [(4, 15), (16, 5), (28, 15), (28, 26), (4, 26)])
    body = sd_round_rect(px, py, 4, 15, 24, 13, 2)
    return min(roof, body)


def cover(d, px_size):
    """Coverage of one output pixel from a signed distance in logo units."""
    return max(0.0, min(1.0, 0.5 - d / px_size))


def over(dst, src_rgb, a):
    """Composite straight-alpha src over premultiplied dst (r, g, b, a in 0..1)."""
    r, g, b, da = dst
    sr, sg, sb = (c / 255.0 for c in src_rgb)
    return (sr * a + r * (1 - a), sg * a + g * (1 - a), sb * a + b * (1 - a), a + da * (1 - a))


def render(size, mark_frac, rounded):
    """mark_frac: share of the icon's width the 24-unit-wide house spans.
    rounded: rounded-square tile with transparent corners; otherwise full bleed."""
    unit = size * mark_frac / 24.0          # output pixels per logo unit
    # Centre the house's bounding box (x 4..28, y 5..28) in the tile.
    ox = size / 2 - 16 * unit
    oy = size / 2 - 16.5 * unit
    tile_r = size * 0.225
    rows = []
    for j in range(size):
        row = bytearray([0])
        py_px = j + 0.5
        ly = (py_px - oy) / unit
        for i in range(size):
            px_px = i + 0.5
            lx = (px_px - ox) / unit
            col = (0.0, 0.0, 0.0, 0.0)
            if rounded:
                a = cover(sd_round_rect(px_px, py_px, 0, 0, size, size, tile_r), 1.0)
            else:
                a = 1.0
            if a > 0:
                col = over(col, BRAND, a)
                h = cover(sd_house(lx, ly), 1.0 / unit)
                if h > 0:
                    col = over(col, WHITE, h * a)
                    c = cover(sd_circle(lx, ly, 12, 19.5, 3.6), 1.0 / unit)
                    if c > 0:
                        col = over(col, BRAND, c * a)
                    s = cover(sd_round_rect(lx, ly, 17, 16, 7, 7, 2), 1.0 / unit)
                    if s > 0:
                        col = over(col, BRAND, s * 0.8 * a)
            r, g, b, al = col
            if al > 0:
                row += bytes((round(r / al * 255), round(g / al * 255), round(b / al * 255), round(al * 255)))
            else:
                row += b'\x00\x00\x00\x00'
        rows.append(bytes(row))
    return b''.join(rows)


def png(size, raw, opaque):
    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    if opaque:
        # Drop the alpha channel: Apple touch icons and maskable icons should be opaque.
        stride = size * 4 + 1
        out = bytearray()
        for j in range(size):
            line = raw[j * stride:(j + 1) * stride]
            out.append(0)
            px = line[1:]
            for i in range(size):
                out += px[i * 4:i * 4 + 3]
        raw, ctype = bytes(out), 2
    else:
        ctype = 6
    ihdr = struct.pack('>IIBBBBB', size, size, 8, ctype, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="7.2" fill="#2F6B52"/>
  <g transform="translate(16 16.5) scale(.72) translate(-16 -16.5)">
    <path fill="#FFFFFF" d="M4 15L16 5l12 10v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>
    <circle cx="12" cy="19.5" r="3.6" fill="#2F6B52"/>
    <rect x="17" y="16" width="7" height="7" rx="2" fill="#2F6B52" opacity=".8"/>
  </g>
</svg>
'''

# name, size, share of width for the house, rounded tile, opaque
ICONS = [
    ('icon-192.png', 192, 0.54, True, False),
    ('icon-512.png', 512, 0.54, True, False),
    ('maskable-512.png', 512, 0.46, False, True),   # stays inside the 80% safe circle
    ('apple-touch-icon.png', 180, 0.56, False, True),  # iOS rounds the corners itself
]


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', 'web', 'icons')
    os.makedirs(out, exist_ok=True)
    for name, size, frac, rounded, opaque in ICONS:
        data = png(size, render(size, frac, rounded), opaque)
        with open(os.path.join(out, name), 'wb') as f:
            f.write(data)
        print('wrote', name, size, len(data), 'bytes')
    with open(os.path.join(out, 'icon.svg'), 'w') as f:
        f.write(SVG)
    print('wrote icon.svg')


if __name__ == '__main__':
    main()
