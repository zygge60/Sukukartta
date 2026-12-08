"""Sukukartan selaintesti 0.7: käänteinen järjestys, kylän pitäjä omassa valinnassa, omat koordinaatit ja CSV-vienti.
Käyttö: python testit/selaintesti_koord.py Valtioneuvos-Juho-Kusti-Paasikivi-Suomen-7-presidentti_ancestors_10.pdf
"""
import csv
import io
import json
import os
import sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
os.makedirs(OUT, exist_ok=True)
pdf = sys.argv[1]
errors = []
RES = "(k) => { const r = SUKUKARTTA.S.paikat.get(k).res; return { tila: r.tila, kyla: r.kyla && r.kyla.nimi, pitaja: r.pitaja && r.pitaja.nimi, tapa: r.tapa, sij: r.sijainti && [r.sijainti.tyyppi, +r.sijainti.lat.toFixed(5), +r.sijainti.lon.toFixed(5), r.sijainti.selite || ''], selitys: r.selitys }; }"


def avaa(pg, key):
    li = pg.query_selector(f'#pList li[data-p="{key}"]')
    if not (li and "sel" in (li.get_attribute("class") or "")):
        pg.query_selector(f'#pList li[data-p="{key}"] .prow').click()
        pg.wait_for_timeout(400)
    return pg.query_selector("#pList li.sel")


def lataa(pg, exp):
    pg.click("#saveBtn")
    with pg.expect_download() as d:
        pg.click(f'#saveMenu button[data-exp="{exp}"]')
    path = d.value.path()
    return open(path, encoding="utf-8-sig").read(), d.value.suggested_filename


with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_TUNNEL" not in m.text and "Failed to load resource" not in m.text else None)
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    pg.evaluate("() => localStorage.clear()")
    pg.reload()
    pg.set_input_files("#fileIn", [pdf])
    pg.wait_for_function("window.SUKUKARTTA && SUKUKARTTA.S.tapahtumat.length > 0", timeout=60000)
    pg.wait_for_timeout(1000)
    key = pg.evaluate("[...SUKUKARTTA.S.paikat.keys()].find(a => a.startsWith('orivesi pajukanta sakkola'))")
    print("1. automaattinen:", json.dumps(pg.evaluate(RES, key), ensure_ascii=False))
    pg.click(".vtabs button[data-v=paikat]")
    pg.click("#pChips button[data-pf=kaikki]")
    pg.fill("#pSearch", "Pajukanta Sakkola")
    pg.wait_for_timeout(500)
    li = avaa(pg, key)
    pg.query_selector("#pList li.sel .pdet").screenshot(path=f"{OUT}/k1_kaanteinen.png")
    # 2. Kylä toisesta pitäjästä: pitäjä vaihtuu kylän mukaan
    li.query_selector("button[data-act=hae]").click()
    pg.fill("#kylaHaku", "Sakkola")
    pg.wait_for_timeout(700)
    pg.click('#kylaTulos button[data-valitse="22572"]')
    pg.wait_for_timeout(500)
    print("2. valittu Sakkola (Kannas):", json.dumps(pg.evaluate(RES, key), ensure_ascii=False))
    # 3. Omat koordinaatit (ETRS-TM35FIN)
    li = avaa(pg, key)
    li.query_selector("button[data-act=koordsyotto]").click()
    pg.fill("#koordIn", "N 6833544 E 364637")
    pg.fill("#koordSel", "Sakkolan talo, Pajukanta")
    pg.wait_for_timeout(600)
    print("3. tulkinta:", pg.inner_text("#koordTulk"))
    pg.query_selector("#pList li.sel .pdet").screenshot(path=f"{OUT}/k2_koordinaatit.png")
    pg.click('#pList button[data-act="koordok"]')
    pg.wait_for_timeout(500)
    r3 = pg.evaluate(RES, key)
    print("   tulos:", json.dumps(r3, ensure_ascii=False))
    print("   sanasto:", json.dumps(pg.evaluate(f"SUKUKARTTA.S.sanasto[{json.dumps(key)}]"), ensure_ascii=False))
    print("   rivi:", pg.inner_text(f'#pList li[data-p="{key}"] .prow'))
    # 4. Virheellinen syöte
    li = avaa(pg, key)
    li.query_selector("button[data-act=koordsyotto]").click()
    pg.fill("#koordIn", "N 61.6 24.4")
    pg.wait_for_timeout(500)
    print("4. virhe:", pg.inner_text("#koordTulk"), "| painike pois käytöstä:", pg.is_disabled('#pList button[data-act="koordok"]'))
    # 5. Tarkka piste kartalta
    pg.fill("#koordSel", "osoitettu kartalta")
    pg.click('#pList button[data-act="koordpiste"]')
    pg.wait_for_timeout(800)
    print("5. vihje:", pg.inner_text("#mapHint"))
    box = pg.query_selector("#map").bounding_box()
    pg.mouse.click(box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.5)
    pg.wait_for_timeout(600)
    print("   tulos:", json.dumps(pg.evaluate(RES, key), ensure_ascii=False))
    print("   sanasto:", json.dumps(pg.evaluate(f"SUKUKARTTA.S.sanasto[{json.dumps(key)}]"), ensure_ascii=False))
    pg.screenshot(path=f"{OUT}/k3_kartta.png")
    # 6. Takaisin annettuihin koordinaatteihin (WGS84 asteina) ja merkin kortti
    pg.click(".vtabs button[data-v=paikat]")
    pg.wait_for_timeout(300)
    li = avaa(pg, key)
    li.query_selector("button[data-act=koordsyotto]").click()
    pg.fill("#koordIn", "61°36'41\"N 24°26'51\"E")
    pg.fill("#koordSel", "Sakkolan talo, Pajukanta")
    pg.wait_for_timeout(500)
    pg.press("#koordIn", "Enter")
    pg.wait_for_timeout(600)
    print("6. tulos:", json.dumps(pg.evaluate(RES, key), ensure_ascii=False))
    mk = pg.evaluate("() => { const m = SUKUKARTTA.S.merkit.find(m => m.tyyppi === 'kayttaja'); return m && [m.key, m.selite, m.tap.length]; }")
    print("   merkki:", mk)
    # 7. Viennit
    txt, nimi = lataa(pg, "csv")
    rows = list(csv.reader(io.StringIO(txt), delimiter=";"))
    print("7. CSV", nimi, "rivejä", len(rows) - 1)
    print("   otsikot:", rows[0])
    for r in rows[1:]:
        if "Pajukanta" in r[6]:
            print("   rivi:", r)
    open(os.path.join(OUT, "vienti.csv"), "w", encoding="utf-8-sig").write(txt)
    txt, nimi = lataa(pg, "csvkaikki")
    rows2 = list(csv.reader(io.StringIO(txt), delimiter=";"))
    i = rows2[0].index("näkyy kartalla")
    jak = {}
    for r in rows2[1:]:
        jak[r[i]] = jak.get(r[i], 0) + 1
    print("   kaikki:", nimi, "rivejä", len(rows2) - 1, jak, "| tapahtumia ohjelmassa", pg.evaluate("SUKUKARTTA.S.tapahtumat.length"))
    print("   esimerkki:", rows2[1][:3], rows2[2][:3])
    txt, nimi = lataa(pg, "paikat")
    rows3 = list(csv.reader(io.StringIO(txt), delimiter=";"))
    print("   paikat:", rows3[0])
    for r in rows3[1:]:
        if r[0].startswith("Orivesi Pajukanta"):
            print("   ", r[:12])
    txt, nimi = lataa(pg, "geojson")
    gj = json.loads(txt)
    f = [x for x in gj["features"] if "Pajukanta" in x["properties"]["paikka_lahteessa"]]
    print("   geojson:", json.dumps(f[0]["properties"], ensure_ascii=False) if f else None)
    # 8. Henkilöt-luettelo: pitäjä kylän mukaan
    pg.evaluate("SUKUKARTTA.S.sanasto = {}")
    print("8. virheet:", errors or "ei")
    b.close()
