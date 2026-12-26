#!/usr/bin/env python3
"""Regenerate Android launcher icons and splash screens for Orbit Tap.

Usage: python3 scripts/android-assets.py   (needs rsvg-convert + Pillow)

Reads the brand mark from public/favicon.svg (kept inline below so the script
is self-contained) and writes into android/app/src/main/res/.
"""
from pathlib import Path
import subprocess

from PIL import Image
import io

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android/app/src/main/res"

DEFS = """
  <defs>
    <radialGradient id="bg" cx="50%" cy="35%" r="80%">
      <stop offset="0" stop-color="#12265c"/>
      <stop offset="1" stop-color="#050817"/>
    </radialGradient>
    <radialGradient id="core" cx="40%" cy="35%" r="75%">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset=".55" stop-color="#9ff3ff"/>
      <stop offset="1" stop-color="#2fa9ff"/>
    </radialGradient>
    <radialGradient id="orb" cx="40%" cy="35%" r="75%">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset=".5" stop-color="#9ff3ff"/>
      <stop offset="1" stop-color="#22b8ff"/>
    </radialGradient>
  </defs>
"""

# The orbit mark in its 64x64 design space (from public/favicon.svg, without background).
def mark(transform=""):
    return f"""
  <g transform="{transform}">
    <circle cx="32" cy="32" r="19.5" fill="none" stroke="#6fa8ff" stroke-opacity=".42" stroke-width="1.7" stroke-dasharray="0.1 4.6" stroke-linecap="round"/>
    <circle cx="32" cy="32" r="10.5" fill="url(#core)" opacity=".26"/>
    <circle cx="32" cy="32" r="6.6" fill="url(#core)"/>
    <circle cx="45.5" cy="18.5" r="5.6" fill="#7df9ff" opacity=".32"/>
    <circle cx="45.5" cy="18.5" r="3.1" fill="url(#orb)"/>
  </g>"""


def render(svg: str, size: int | None, out: Path) -> None:
    cmd = ["rsvg-convert", "-f", "png"]
    if size:
        cmd += ["-w", str(size), "-h", str(size)]
    png = subprocess.run(cmd, input=svg.encode(), capture_output=True, check=True).stdout
    img = Image.open(io.BytesIO(png))
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, optimize=True)


def foreground_svg() -> str:
    # 108dp adaptive canvas, artwork kept inside the 66dp safe zone.
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">'
        + DEFS
        + mark("translate(54 54) scale(1.2) translate(-32 -32)")
        + "</svg>"
    )


def legacy_svg(round_icon: bool) -> str:
    clip = (
        '<clipPath id="clip"><circle cx="32" cy="32" r="32"/></clipPath>'
        if round_icon
        else '<clipPath id="clip"><rect width="64" height="64" rx="15"/></clipPath>'
    )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">'
        + DEFS
        + clip
        + '<g clip-path="url(#clip)"><rect width="64" height="64" fill="url(#bg)"/></g>'
        + mark()
        + "</svg>"
    )


def splash_svg(w: int, h: int) -> str:
    short = min(w, h)
    mark_px = short * 0.42
    scale = mark_px / 49.4
    cy = h * 0.44
    tx = w / 2 - 32 * scale
    ty = cy - 32 * scale
    font = max(24, round(short * 0.086))
    text_y = cy + mark_px * 0.5 + font * 0.95
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
        + DEFS
        + f'<rect width="{w}" height="{h}" fill="url(#bg)"/>'
        + mark(f"translate({tx:.2f} {ty:.2f}) scale({scale:.4f})")
        + f'<text x="{w / 2}" y="{text_y:.1f}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" '
        + f'font-weight="bold" font-size="{font}" letter-spacing="{font * 0.02:.1f}" fill="#e6f3ff">Orbit Tap</text>'
        + "</svg>"
    )


DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def main() -> None:
    fg = foreground_svg()
    legacy = legacy_svg(False)
    legacy_round = legacy_svg(True)
    for d, mult in DENSITIES.items():
        render(fg, int(108 * mult), RES / f"mipmap-{d}/ic_launcher_foreground.png")
        render(legacy, int(48 * mult), RES / f"mipmap-{d}/ic_launcher.png")
        render(legacy_round, int(48 * mult), RES / f"mipmap-{d}/ic_launcher_round.png")

    splashes = {
        "drawable-port-mdpi/splash.png": (320, 480),
        "drawable-port-hdpi/splash.png": (480, 800),
        "drawable-port-xhdpi/splash.png": (720, 1280),
        "drawable-port-xxhdpi/splash.png": (960, 1600),
        "drawable-port-xxxhdpi/splash.png": (1280, 1920),
        "drawable-land-mdpi/splash.png": (480, 320),
        "drawable-land-hdpi/splash.png": (800, 480),
        "drawable-land-xhdpi/splash.png": (1280, 720),
        "drawable-land-xxhdpi/splash.png": (1600, 960),
        "drawable-land-xxxhdpi/splash.png": (1920, 1280),
        "drawable/splash.png": (480, 320),
    }
    for rel, (w, h) in splashes.items():
        render(splash_svg(w, h), None, RES / rel)
    print(f"updated launcher icons + {len(splashes)} splash images")


if __name__ == "__main__":
    main()
