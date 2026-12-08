"""Sukukartan selaintesti (Playwright + Chrome).
Avaa sukukartta.html tiedostosta, tuo testitiedostot, käy näkymät läpi ja ottaa kuvakaappaukset.
Käyttö: python testit/selaintesti.py tiedosto.ged tiedosto.txt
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
    pg.screenshot(path=f"{OUT}/01_alku.png")
    pg.set_input_files("#fileIn", files)
    pg.wait_for_function("window.SUKUKARTTA && window.SUKUKARTTA.S.tapahtumat.length > 0", timeout=30000)
    pg.wait_for_timeout(800)
    pg.screenshot(path=f"{OUT}/02_tiedostot.png")
    info = pg.evaluate("""() => { const S = window.SUKUKARTTA.S; return { lahteet: S.lahteet.map(s => [s.nimi, s.henkiloita, s.tapahtumia, s.virhe||'']), paikat: S.paikat.size, merkit: S.merkit.length, nakyvat: S.nakyvat.length }; }""")
    print(info)
    # Paikat-näkymä ja ensimmäinen tarkistettava paikka
    pg.click(".vtabs button[data-v=paikat]")
    pg.wait_for_timeout(300)
    pg.click("#pList li:first-child .prow")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f"{OUT}/03_paikat.png")
    # Hae kylä -toiminto
    pg.click("#pList li.sel button[data-act=hae]")
    pg.wait_for_timeout(500)
    pg.screenshot(path=f"{OUT}/04_hae.png")
    # Hyväksy ensimmäinen ehdotus
    first = pg.evaluate("() => document.querySelector('#pList li.sel').dataset.p")
    pg.click("#pList li.sel .pdet .row2 button.pri")
    pg.wait_for_timeout(500)
    dec = pg.evaluate("(k) => window.SUKUKARTTA.S.sanasto[k]", first)
    print("päätös:", first, dec)
    # Vain pitäjä -suodatin
    pg.click("#pChips button[data-pf=pitaja]")
    pg.wait_for_timeout(300)
    pg.screenshot(path=f"{OUT}/05_pitaja.png")
    # Henkilöt
    pg.click(".vtabs button[data-v=henkilot]")
    pg.fill("#hSearch", "Säntti")
    pg.wait_for_timeout(500)
    pg.click("#hList .hl:first-child")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f"{OUT}/06_henkilo.png")
    # Kartan merkki ja kortti
    pg.evaluate("""() => { const S = window.SUKUKARTTA.S; const mk = S.merkit.filter(m => m.kyla).sort((a,b)=>b.tap.length-a.tap.length)[0]; window.__mk = mk.key; }""")
    pg.click("#hBack")
    pg.evaluate("""() => { const S = window.SUKUKARTTA.S; const mk = S.merkit.find(m => m.key === window.__mk); document.dispatchEvent(new CustomEvent('x')); }""")
    pg.evaluate("""() => { const S = window.SUKUKARTTA.S; const mk = S.merkit.find(m => m.key === window.__mk); avaaMerkki(mk, {pan: true}); }""")
    pg.wait_for_timeout(1500)
    pg.screenshot(path=f"{OUT}/07_kortti.png")
    # Pitäjätason merkki
    pg.evaluate("""() => { const S = window.SUKUKARTTA.S; const mk = S.merkit.filter(m => m.tyyppi === 'pitaja').sort((a,b)=>b.tap.length-a.tap.length)[0]; avaaMerkki(mk, {pan: true}); }""")
    pg.wait_for_timeout(1500)
    pg.screenshot(path=f"{OUT}/08_pitajakortti.png")
    # Suodata
    pg.click(".vtabs button[data-v=suodata]")
    pg.wait_for_timeout(300)
    pg.fill("#fY1", "1700"); pg.fill("#fY2", "1800"); pg.press("#fY2", "Enter"); pg.click("#fY1")
    pg.wait_for_timeout(500)
    pg.evaluate("() => { document.querySelector('#fY2').dispatchEvent(new Event('change', {bubbles: true})); }")
    pg.wait_for_timeout(500)
    print("suodatettu:", pg.evaluate("() => [window.SUKUKARTTA.S.nakyvat.length, window.SUKUKARTTA.S.merkit.length]"))
    pg.screenshot(path=f"{OUT}/09_suodata.png")
    # Vienti CSV
    pg.click("#fReset")
    with pg.expect_download() as dl:
        pg.click("#saveBtn"); pg.click("#saveMenu button[data-exp=csv]")
    d = dl.value; d.save_as(f"{OUT}/tapahtumat.csv"); print("csv:", d.suggested_filename)
    with pg.expect_download() as dl:
        pg.click("#saveBtn"); pg.click("#saveMenu button[data-exp=geojson]")
    dl.value.save_as(f"{OUT}/tapahtumat.geojson")
    with pg.expect_download() as dl:
        pg.click("#saveBtn"); pg.click("#saveMenu button[data-exp=sanasto]")
    dl.value.save_as(f"{OUT}/sanasto.json")
    # Kapea näyttö
    pg.set_viewport_size({"width": 420, "height": 860})
    pg.wait_for_timeout(500)
    pg.screenshot(path=f"{OUT}/10_kapea.png")
    b.close()

print("\n".join(errors) if errors else "ei konsolivirheitä")
