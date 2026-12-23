"""Render rig SVGs to PNG previews on the dark app background.

usage: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 scripts/render_rigs.py <id> [<id> ...]
Writes /tmp/rig-previews/<file>.png per SVG and <id>-sheet.png (all of one rig).
"""
import glob, os, sys, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path("/tmp/rig-previews"); OUT.mkdir(exist_ok=True)


def files_for(rid):
    steps = sorted(glob.glob(str(ROOT / f"site/rigs/{rid}-[0-9]*.svg")),
                   key=lambda f: int(f.rsplit("-", 1)[1].split(".")[0]))
    return [str(ROOT / f"site/rigs/{rid}.svg")] + steps


def main(ids):
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(device_scale_factor=2)
        for rid in ids:
            files = files_for(rid)
            for fpath in files:
                one = OUT / "one.html"
                one.write_text(f"<html><body style='margin:0;background:#0F141A'><img src='file://{fpath}'></body></html>")
                pg.set_viewport_size({"width": 360, "height": 300})
                pg.goto(f"file://{one}"); pg.wait_for_timeout(60)
                pg.query_selector("img").screenshot(path=str(OUT / (os.path.basename(fpath)[:-4] + ".png")))
            cells = "".join(f"<div style='border:1px solid #223'><img src='file://{x}'></div>" for x in files[1:])
            html = ("<html><body style='margin:0;background:#0F141A'>"
                    "<div style='display:grid;grid-template-columns:repeat(2,362px);gap:6px;padding:6px'>"
                    + cells + "</div></body></html>")
            sh = OUT / f"{rid}-sheet.html"; sh.write_text(html)
            pg.set_viewport_size({"width": 750, "height": 300})
            pg.goto(f"file://{sh}"); pg.wait_for_timeout(120)
            pg.screenshot(path=str(OUT / f"{rid}-sheet.png"), full_page=True)
        b.close()


if __name__ == "__main__":
    main(sys.argv[1:])
