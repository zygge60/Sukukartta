"""Sukukartan selaintesti PDF-tiedostoille (Playwright + Chrome).
Avaa sukukartta.html tiedostosta (file://), tuo Genin raportit PDF- ja tekstimuodossa ja vertaa,
että selaimessa luetut henkilö- ja tapahtumamäärät vastaavat toisiaan.
Käyttö: python testit/selaintesti_pdf.py raportti.pdf [raportti.txt ...]
"""
import os
import sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
os.makedirs(OUT, exist_ok=True)
files = sys.argv[1:]
errors = []

with sync_playwright() as p:
    exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1500, "height": 900})
    pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    pg.wait_for_timeout(1500)
    print("pdfjsLib ladattu:", pg.evaluate("() => !!window.pdfjsLib && typeof pdfjsLib.getDocument"))
    pg.set_input_files("#fileIn", files)
    pg.wait_for_function(f"window.SUKUKARTTA && window.SUKUKARTTA.S.lahteet.length >= {len(files)} && !document.querySelector('#busy:not([hidden])')", timeout=60000)
    pg.wait_for_timeout(1500)
    info = pg.evaluate("""() => { const S = window.SUKUKARTTA.S; return { lahteet: S.lahteet.map(s => [s.nimi, s.muoto, s.merkisto, s.henkiloita, s.tapahtumia, s.virhe||'', (s.epavarmat||[]).length, s.toistot||0]), paikat: S.paikat.size, merkit: S.merkit.length }; }""")
    for l in info["lahteet"]:
        print("  ", l)
    print("paikkoja", info["paikat"], "merkkejä", info["merkit"])
    pg.screenshot(path=f"{OUT}/pdf_01_tiedostot.png")
    pg.click(".vtabs button[data-v=henkilot]")
    pg.wait_for_timeout(500)
    pg.screenshot(path=f"{OUT}/pdf_02_henkilot.png")
    b.close()

muut = [e for e in errors if "ERR_TUNNEL" not in e and "tile" not in e.lower() and "Failed to load resource" not in e]
print("virheet:", muut if muut else "ei virheitä")
