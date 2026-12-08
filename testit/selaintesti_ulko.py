"""Sukukartan selaintesti: Suomen ulkopuolisten paikkojen tunnistus (Playwright + Chrome).
Tekee keksityn Genin esivanhempiraportin, jossa on Suomen ulkopuolisia paikkoja, avaa sen ohjelmassa,
tarkistaa tilat ja kokeilee Tulkitse Suomen paikaksi -toimintoa. Käyttö: python testit/selaintesti_ulko.py
"""
import os
import tempfile
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
os.makedirs(OUT, exist_ok=True)
RAPORTTI = """Ancestors of Testi Testinen
1. Kalle Matinpoika Testinen s. 1850, Lempaala, Finland (Suomi); k. 1900, Pietari, Venäjä
2. Matti Juhonpoika Testinen s. 1820, Pedersöre, Sverige; k. 1880, Vyborg, Leningrad Oblast, Russia
3. Maria Antintytär s. 1825, Hancock, Houghton County, Michigan, USA; k. 1890, Lempäälä, Finland (Suomi)
4. Juho Testinen s. 1790, Lempaala, Inkeri, Venäjä; k. 1850, Pedersöre, Vasa län, Sverige
5. Liisa Matintytär s. 1795, Forsby, Skaraborg län, Västergötland, Sverige (Ruotsi); k. 1860, Sortavala, Republic of Karelia, Russia
"""
odotus = {
    "lempaala": "ulko", "pietari, venäjä": "ulko", "pedersöre, sverige": "ulko", "vyborg, leningrad oblast, russia": "pitaja",
    "hancock, houghton county, michigan, usa": "ulko", "lempäälä": "pitaja", "lempaala, inkeri, venäjä": "ulko",
    "pedersöre, vasa län, sverige": "pitaja", "forsby, skaraborg län, västergötland, sverige (ruotsi)": "ulko",
    "sortavala, republic of karelia, russia": "pitaja",
}
errors = []
with tempfile.TemporaryDirectory() as td:
    f = os.path.join(td, "ulkomaat.txt")
    open(f, "w", encoding="utf-8").write(RAPORTTI)
    with sync_playwright() as p:
        exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
        b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
        pg = b.new_page(viewport={"width": 1500, "height": 900})
        pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_TUNNEL" not in m.text and "Failed to load resource" not in m.text else None)
        pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
        pg.evaluate("() => { localStorage.removeItem('sukukartta.sanasto'); }")
        pg.reload()
        pg.set_input_files("#fileIn", [f])
        pg.wait_for_function("window.SUKUKARTTA && window.SUKUKARTTA.S.tapahtumat.length > 0", timeout=30000)
        pg.wait_for_timeout(800)
        tilat = pg.evaluate("() => Object.fromEntries([...SUKUKARTTA.S.paikat.values()].map(p => [p.avain, p.res.tila]))")
        virheet = 0
        for k, v in sorted(tilat.items()):
            ok = odotus.get(k) == v
            virheet += 0 if ok else 1
            print(("OK  " if ok else "ERO ") + f"{k}: {v} (odotus {odotus.get(k)})")
        pg.screenshot(path=f"{OUT}/ulko_01_tiedostot.png")
        pg.click(".vtabs button[data-v=paikat]")
        pg.click("#pChips button[data-pf=ulko]")
        pg.wait_for_timeout(300)
        pg.click("#pList li[data-p='lempaala'] .prow")
        pg.wait_for_timeout(600)
        pg.screenshot(path=f"{OUT}/ulko_02_paikat.png")
        print("selitys:", pg.inner_text("#pList li.sel .pdet .sel")[:200])
        pg.click("#pList li.sel button[data-act=suomi]")
        pg.wait_for_timeout(400)
        res = pg.evaluate("() => { const p = SUKUKARTTA.S.paikat.get('lempaala'); return [p.res.tila, p.res.pitaja && p.res.pitaja.nimi, !!p.res.sijainti, SUKUKARTTA.S.sanasto['lempaala'].tyyppi]; }")
        print("Tulkitse Suomen paikaksi:", res)
        if res[:3] != ["pitaja", "Lempäälä", True]:
            virheet += 1
        pg.click(".vtabs button[data-v=tiedostot]")
        pg.wait_for_timeout(300)
        pg.screenshot(path=f"{OUT}/ulko_03_yhteenveto.png")
        b.close()
print("virheet:", errors if errors else "ei virheitä", "| tilaerot:", virheet)
