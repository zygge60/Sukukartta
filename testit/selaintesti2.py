"""Sukukartan selaintesti 2: paikan valinta kartalta, Ei kartalle, Palauta, lähteen poisto ja sanaston pysyvyys."""
import os
import sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
files = sys.argv[1:]
errors = []
with sync_playwright() as p:
    exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1500, "height": 900})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_TUNNEL" not in m.text else None)
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    pg.set_input_files("#fileIn", files)
    pg.wait_for_function("window.SUKUKARTTA.S.tapahtumat.length > 0")
    pg.click(".vtabs button[data-v=paikat]")
    pg.click("#pChips button[data-pf=pitaja]")
    # valitaan "Kakkuri, Teuva" ja kylä kartalta
    key = pg.evaluate("() => [...window.SUKUKARTTA.S.paikat.keys()].find(k => k.startsWith('kakkuri, teuva'))")
    print("paikka:", key)
    pg.click(f"#pList li[data-p='{key}'] .prow")
    pg.wait_for_timeout(300)
    pg.click(f"#pList li[data-p='{key}'] button[data-act=kartta]")
    pg.wait_for_timeout(1200)
    pt = pg.evaluate("""() => { const r = [...SUKUKARTTA.A.ROWS].find(r => r.nimi === 'Perälä' && SUKUKARTTA.A.pitajaNimi(r) === 'Teuva');
        MAP.setView([r.lat, r.lon], 12, {animate: false}); return r.id; }""")
    pg.wait_for_timeout(800)
    xy = pg.evaluate("""(id) => { const r = SUKUKARTTA.A.BY_ID.get(id); const p = MAP.latLngToContainerPoint([r.lat, r.lon]); const b = document.getElementById('map').getBoundingClientRect(); return [b.left + p.x, b.top + p.y]; }""", pt)
    pg.screenshot(path=f"{OUT}/11_valitse_kartalta.png")
    pg.mouse.click(xy[0], xy[1])
    pg.wait_for_timeout(600)
    dec = pg.evaluate("(k) => SUKUKARTTA.S.sanasto[k]", key)
    print("kartalta valittu:", dec)
    res = pg.evaluate("(k) => { const p = SUKUKARTTA.S.paikat.get(k); return [p.res.tila, p.res.kyla && p.res.kyla.nimi]; }", key)
    print("tulos:", res)
    # Ei kartalle ja palauta
    pg.click(".vtabs button[data-v=paikat]")
    pg.click("#pChips button[data-pf=kaikki]")
    k2 = pg.evaluate("() => [...window.SUKUKARTTA.S.paikat.keys()].find(k => k.startsWith('häme'))")
    pg.fill("#pSearch", "Häme"); pg.wait_for_timeout(400)
    pg.click(f"#pList li[data-p='{k2}'] .prow")
    pg.click(f"#pList li[data-p='{k2}'] button[data-act=ohita]")
    print("ohita:", pg.evaluate("(k) => SUKUKARTTA.S.paikat.get(k).res.tila", k2))
    pg.click(f"#pList li[data-p='{k2}'] .prow") if not pg.query_selector(f"#pList li[data-p='{k2}'].sel") else None
    pg.click(f"#pList li[data-p='{k2}'] button[data-act=palauta]")
    print("palautettu:", pg.evaluate("(k) => SUKUKARTTA.S.paikat.get(k).res.tila", k2), pg.evaluate("(k) => !!SUKUKARTTA.S.sanasto[k]", k2))
    # kortti tiivistettynä
    pg.evaluate("""() => { const mk = SUKUKARTTA.S.merkit.filter(m => m.kyla).sort((a,b)=>b.tap.length-a.tap.length)[0]; avaaMerkki(mk, {pan: true}); }""")
    pg.wait_for_timeout(1000)
    pg.screenshot(path=f"{OUT}/12_kortti2.png")
    # lähteen poisto
    pg.click(".vtabs button[data-v=tiedostot]")
    pg.on("dialog", lambda d: d.accept())
    pg.click("#srcList .src:nth-child(2) button[data-del]")
    pg.wait_for_timeout(500)
    print("poiston jälkeen:", pg.evaluate("() => [SUKUKARTTA.S.lahteet.length, SUKUKARTTA.S.tapahtumat.length, SUKUKARTTA.S.paikat.size, SUKUKARTTA.S.henkilot.size]"))
    # sanaston pysyvyys: uusi sivu samassa kontekstissa
    pg2 = ctx.new_page()
    pg2.on("pageerror", lambda e: errors.append(f"pageerror2: {e}"))
    pg2.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    pg2.set_input_files("#fileIn", files[:1])
    pg2.wait_for_function("window.SUKUKARTTA.S.tapahtumat.length > 0")
    print("uudella sivulla:", pg2.evaluate("(k) => { const p = SUKUKARTTA.S.paikat.get(k); return p ? [p.res.tila, p.res.kyla && p.res.kyla.nimi] : null; }", key))
    pg2.click(".vtabs button[data-v=paikat]")
    pg2.wait_for_timeout(300)
    pg2.screenshot(path=f"{OUT}/13_uusi_sivu.png")
    b.close()
print("\n".join(errors) if errors else "ei virheitä")
