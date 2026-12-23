"""Render knot SVGs to PNG previews (dark app background) with headless Chromium.

usage: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 scripts/render_knots.py [id ...]
Writes /tmp/knot-previews/<file>.png for every SVG and a contact sheet <id>-sheet.png per knot.
"""
import glob, os, sys, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path("/tmp/knot-previews"); OUT.mkdir(exist_ok=True)


def main(ids):
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(device_scale_factor=2)
        for kid in ids:
            files = sorted(glob.glob(str(ROOT / f"site/rigs/{kid}-[0-9]*.svg")),
                           key=lambda f: int(f.rsplit("-", 1)[1].split(".")[0])) + [str(ROOT / f"site/rigs/{kid}.svg")]
            cells = "".join(f'<div><img src="file://{f}"><p>{os.path.basename(f)}</p></div>' for f in files)
            html = ("<html><body style='margin:0;background:#0F141A;font:11px sans-serif;color:#666'>"
                    "<div style='display:grid;grid-template-columns:repeat(2,372px);gap:6px;padding:6px'>"
                    + cells.replace("<div>", "<div style='border:1px solid #223'>") + "</div></body></html>")
            sheet = OUT / f"{kid}-sheet.html"; sheet.write_text(html)
            pg.set_viewport_size({"width": 770, "height": 400})
            pg.goto(f"file://{sheet}"); pg.wait_for_timeout(150)
            pg.screenshot(path=str(OUT / f"{kid}-sheet.png"), full_page=True)
            for f in files:
                pg.set_viewport_size({"width": 360, "height": 240})
                one = OUT / "one.html"
                one.write_text(f"<html><body style='margin:0;background:#0F141A'><img src='file://{f}'></body></html>")
                pg.goto(f"file://{one}")
                pg.wait_for_timeout(50)
                el = pg.query_selector("img")
                el.screenshot(path=str(OUT / (os.path.basename(f)[:-4] + ".png")))
        b.close()


if __name__ == "__main__":
    main(sys.argv[1:])
