"""Sukukartan selaintesti: CSV-taulukot (Playwright + Chrome).
1) Avaa YSJ.fi:n esipolviluettelon (henkilö riviä kohden), tarkistaa lähdekortin ja paikkojen tilat sekä
   Käytä lähteen koordinaatteja -toiminnon. 2) Tallentaa kartan tapahtumat ohjelman omana CSV-tiedostona ja avaa sen
   uudelleen (tapahtuma riviä kohden). 3) Avaa käsin tehdyn puolipistetaulukon, jossa on Kylä- ja Pitäjä-sarakkeet.
Käyttö: python testit/selaintesti_csv.py esipolvien_synnyinpaikat.csv
"""
import os
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
os.makedirs(OUT, exist_ok=True)
ysj = sys.argv[1]
KASIN = "Nimi;Tapahtuma;Aika;Kylä;Pitäjä\nMatti Testinen;Syntymä;12.3.1750;Kakkuri;Teuva\nMatti Testinen;Kuolema;1801;Perälä;Teuva\nMaria Testinen;Kaste;noin 1755;Anttila;Valkeala\n"
errors = []
info = "() => { const S = SUKUKARTTA.S; return S.lahteet.map(s => [s.nimi, s.muoto, s.henkiloita, s.tapahtumia, s.pois ? s.pois.henkiloita + ' elävää pois' : '', s.virhe || '']); }"
with tempfile.TemporaryDirectory() as td, sync_playwright() as p:
    kasin = os.path.join(td, "kasin.csv")
    open(kasin, "w", encoding="utf-8").write(KASIN)
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None, args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_TUNNEL" not in m.text and "Failed to load resource" not in m.text else None)
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    pg.evaluate("() => localStorage.removeItem('sukukartta.sanasto')")
    pg.reload()
    # 1. YSJ.fi-luettelo
    pg.set_input_files("#fileIn", [ysj])
    pg.wait_for_function("window.SUKUKARTTA && SUKUKARTTA.S.lahteet.length >= 1 && SUKUKARTTA.S.paikat.size > 0", timeout=30000)
    pg.wait_for_timeout(1200)
    print("lähde:", pg.evaluate(info))
    print("tilat:", pg.evaluate("() => { const c = {}; for (const p of SUKUKARTTA.S.paikat.values()) c[p.res.tila] = (c[p.res.tila] || 0) + p.tap.length; return c; }"))
    print("tapahtumia kartalla:", pg.evaluate("() => SUKUKARTTA.S.nakyvat.length"))
    pg.screenshot(path=f"{OUT}/csv_1_tiedostot.png")
    # Tallus: tunnistamaton paikka, sijoitettu Genin koordinaatteihin tarkistettavaksi
    pg.click(".vtabs button[data-v=paikat]")
    pg.click("#pChips button[data-pf=tarkista]")
    pg.fill("#pSearch", "Tallus")
    pg.wait_for_timeout(500)
    pg.click("#pList li[data-p='tallus'] .prow")
    pg.wait_for_timeout(500)
    pg.screenshot(path=f"{OUT}/csv_2_tallus.png")
    print("Tallus ennen:", pg.evaluate("() => { const p = SUKUKARTTA.S.paikat.get('tallus'); return [p.res.tila, p.res.tapa, p.res.sijainti && p.res.sijainti.tyyppi]; }"))
    pg.click("#pList li.sel button[data-act=koord]")
    pg.wait_for_timeout(400)
    print("Tallus jälkeen:", pg.evaluate("() => { const p = SUKUKARTTA.S.paikat.get('tallus'); return [p.res.tila, p.res.tapa, SUKUKARTTA.S.sanasto['tallus']]; }"))
    # Rautalampi: tunnistettu pitäjä, lähteen koordinaatit ja etäisyys näkyvät
    pg.click("#pChips button[data-pf=kaikki]")
    pg.fill("#pSearch", "Kärkkäälä, Rautalampi")
    pg.wait_for_timeout(500)
    pg.click("#pList li[data-p='kärkkäälä, rautalampi'] .prow")
    pg.wait_for_timeout(500)
    print("Kärkkäälä:", pg.inner_text("#pList li.sel .pdet").split("\n")[0:3])
    pg.screenshot(path=f"{OUT}/csv_3_karkkaala.png")
    # Suodata-välilehti: sukuhaarat ilman sukulaisuussuhteita
    pg.click(".vtabs button[data-v=suodata]")
    pg.wait_for_timeout(400)
    pg.screenshot(path=f"{OUT}/csv_4_suodata.png")
    # 2. oma CSV-vienti ja sen avaaminen uudelleen
    pg.click("#saveBtn")
    with pg.expect_download() as dl:
        pg.click("#saveMenu button[data-exp=csv]")
    vienti = os.path.join(td, "sukukartta_tapahtumat.csv")
    dl.value.save_as(vienti)
    nak = pg.evaluate("() => SUKUKARTTA.S.nakyvat.length")
    pg.set_input_files("#fileIn", [vienti])
    pg.wait_for_function("SUKUKARTTA.S.lahteet.length >= 2", timeout=30000)
    pg.wait_for_timeout(1000)
    l2 = pg.evaluate(info)[-1]
    print("vienti avattu uudelleen:", l2, "| viennissä tapahtumia", nak)
    # 3. käsin tehty taulukko
    pg.set_input_files("#fileIn", [kasin])
    pg.wait_for_function("SUKUKARTTA.S.lahteet.length >= 3", timeout=30000)
    pg.wait_for_timeout(800)
    print("käsin tehty:", pg.evaluate(info)[-1])
    print("käsin tehdyn paikat:", pg.evaluate("() => [...SUKUKARTTA.S.paikat.values()].filter(p => p.tap.some(t => t.lahde === SUKUKARTTA.S.lahteet[2].id)).map(p => [p.paikka.teksti, p.res.tila, p.res.kyla ? p.res.kyla.nimi : '', p.tap.map(t => SK.pvmTeksti(t.pvm)).join(' ')])"))
    pg.click(".vtabs button[data-v=tiedostot]")
    pg.wait_for_timeout(300)
    pg.screenshot(path=f"{OUT}/csv_5_kolme.png", full_page=True)
    b.close()
print("virheet:", errors if errors else "ei virheitä")
