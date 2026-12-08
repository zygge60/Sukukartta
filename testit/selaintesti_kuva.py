"""Sukukartan selaintesti: karttakuvan tallennus PNG-tiedostona (Playwright + Chrome).
Testiympäristössä karttapalveluihin ei ole yhteyttä, joten taustakartan ruudut korvataan tekaistuilla ruuduilla,
joissa on CORS-otsake (kuten Esrin palvelussa). Ruudun reunaviivoista näkee, että ruudut ovat kuvassa oikeilla kohdillaan.
Käyttö: python testit/selaintesti_kuva.py tiedosto.ged [tiedosto.txt ...]
"""
import io
import os
import re
import sys
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
os.makedirs(OUT, exist_ok=True)
files = sys.argv[1:]
errors = []


def ruutu(route):
    m = re.search(r"/(\d+)/(\d+)/(\d+)(?:\.png)?$", route.request.url)
    z, a, b = m.groups() if m else ("?", "?", "?")
    im = Image.new("RGB", (256, 256), (233, 239, 227))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 255, 255], outline=(180, 195, 170))
    d.text((8, 8), f"{z}/{a}/{b}", fill=(120, 140, 110))
    buf = io.BytesIO(); im.save(buf, "PNG")
    route.fulfill(status=200, body=buf.getvalue(), headers={"Content-Type": "image/png", "Access-Control-Allow-Origin": "*"})


with sync_playwright() as p:
    exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1500, "height": 900}, accept_downloads=True)
    ctx.route(re.compile(r"https://server\.arcgisonline\.com/.*"), ruutu)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_TUNNEL" not in m.text and "Failed to load resource" not in m.text else None)
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    pg.set_input_files("#fileIn", files)
    pg.wait_for_function("window.SUKUKARTTA && window.SUKUKARTTA.S.tapahtumat.length > 0", timeout=30000)
    pg.wait_for_timeout(2500)
    # 1. oletusnäkymä, tallennus Tallenna-valikosta
    pg.click("#saveBtn")
    with pg.expect_download() as dl:
        pg.click("#saveMenu button[data-exp=png]")
    d = dl.value
    d.save_as(f"{OUT}/kuva_1_valikko.png")
    im = Image.open(f"{OUT}/kuva_1_valikko.png")
    print("valikosta:", d.suggested_filename, im.size, im.mode)
    # 2. sukuhaaravärit (isovanhempien haarat), rajaus 1700-1850, tallennus karttapainikkeella
    pg.evaluate("() => { const S = SUKUKARTTA.S; S.haara.jako = 2; S.haara.vari = true; S.f.y1 = 1700; S.f.y2 = 1850; paivitaKaikki({}); MAP.setView([60.9, 26.8], 9, {animate: false}); }")
    pg.wait_for_timeout(1500)
    with pg.expect_download() as dl:
        pg.click("#saveMapBtn")
    d = dl.value
    d.save_as(f"{OUT}/kuva_2_haarat.png")
    im = Image.open(f"{OUT}/kuva_2_haarat.png")
    print("karttapainikkeesta:", d.suggested_filename, im.size)
    # näkymä palautui ennalleen
    print("paneeli näkyy taas:", pg.evaluate("() => !document.body.classList.contains('exporting') && getComputedStyle(document.getElementById('left')).display !== 'none'"))
    b.close()
print("virheet:", errors if errors else "ei virheitä")
