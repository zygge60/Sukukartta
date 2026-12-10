"""Sukukartan selaintesti 2: kylän valinta kartalta, Vain pitäjä, Ei kartalle, Palauta, lähteen piilotus ja poisto
sekä paikkasanaston pysyvyys (Playwright + Chrome). Kohteet valitaan avatusta aineistosta.

Käyttö: python testit/selaintesti2.py tiedosto.ged [toinen_tiedosto ...]
Lähteen poisto testataan, jos tiedostoja on vähintään kaksi.
"""
from playwright.sync_api import sync_playwright
from apu import OUT, SIVU, avaa, avaa_paikka, etsi_paikka, kaynnista, loppu, ohita, paina, tarkista, tiedostot, tila, tulos, tuo, uusi_sivu

files = tiedostot(__doc__)
with sync_playwright() as p:
    b = kaynnista(p)
    ctx = b.new_context(viewport={"width": 1500, "height": 900})
    pg = uusi_sivu(ctx)
    avaa(pg, files)
    t0 = tila(pg)
    print("aineisto:", t0)

    # 1. Kylän valinta kartalta: pitäjätason paikka ja jokin sen pitäjän kylä, jolla on koordinaatit
    key = etsi_paikka(pg, "(p) => p.res.tila === 'pitaja' && p.res.pitaja && p.res.pitaja.rivit.some(r => r.x != null)")
    if key:
        ennen = tulos(pg, key)
        kyla = pg.evaluate("k => { const r = SUKUKARTTA.S.paikat.get(k).res.pitaja.rivit.find(r => r.x != null); return { id: r.id, nimi: r.nimi }; }", key)
        tarkista(paina(pg, key, "button[data-act=kartta]"), f"pitäjätason paikalla on painike Valitse kartalta ({ennen['teksti']})")
        pg.wait_for_timeout(800)
        pg.evaluate("id => { const r = SUKUKARTTA.A.BY_ID.get(id); MAP.setView([r.lat, r.lon], 13, { animate: false }); }", kyla["id"])
        pg.wait_for_timeout(1000)
        xy = pg.evaluate("id => { const r = SUKUKARTTA.A.BY_ID.get(id), q = MAP.latLngToContainerPoint([r.lat, r.lon]), m = document.getElementById('map').getBoundingClientRect(); return [m.left + q.x, m.top + q.y]; }", kyla["id"])
        pg.screenshot(path=f"{OUT}/21_valitse_kartalta.png")
        pg.mouse.click(xy[0], xy[1])
        pg.wait_for_timeout(700)
        r = tulos(pg, key)
        # samassa pisteessä voi olla useita kyliä, joten hyväksytään mikä tahansa kylä, joka on valitun pisteen kohdalla
        sama = r["kylaId"] is not None and pg.evaluate("([a, b]) => { const x = SUKUKARTTA.A.BY_ID.get(a), y = SUKUKARTTA.A.BY_ID.get(b); return Math.hypot(x.x - y.x, x.y - y.y) < 500; }", [r["kylaId"], kyla["id"]])
        tarkista(r["tila"] == "kayttaja" and sama, f"kartalta napsautettu kylä ({kyla['nimi']}) tulee paikan kyläksi", r["kyla"])
        tarkista(pg.evaluate("k => (SUKUKARTTA.S.sanasto[k] || {}).tyyppi", key) == "kyla", "valinta tallentuu paikkasanastoon")
        # 2. Vain pitäjä
        if paina(pg, key, "button[data-act=pitaja]"):
            r = tulos(pg, key)
            tarkista(r["tila"] == "pitaja" and r["kyla"] is None, "Vain pitäjä poistaa kylän ja pitää paikan pitäjätasolla")
        else:
            ohita("Vain pitäjä: painiketta ei ole tälle paikalle")
    else:
        ohita("kylän valinta kartalta: aineistossa ei ole pitäjätason paikkaa, jonka pitäjällä on kyliä")

    # 3. Ei kartalle ja Palauta automaattinen toisella paikalla
    k2 = etsi_paikka(pg, "(p, S) => p.res.sijainti && !S.sanasto[p.avain]")
    if k2:
        ennen = tulos(pg, k2)
        n0 = tila(pg)["nakyvat"]
        tarkista(paina(pg, k2, "button[data-act=ohita]") and tulos(pg, k2)["tila"] == "ohita", f"Ei kartalle ({ennen['teksti']})")
        tarkista(tila(pg)["nakyvat"] < n0, "Ei kartalle vähentää kartan tapahtumia")
        tarkista(paina(pg, k2, "button[data-act=palauta]"), "ohitetulla paikalla on painike Palauta automaattinen")
        r = tulos(pg, k2)
        tarkista(r["tila"] == ennen["tila"] and r["kylaId"] == ennen["kylaId"] and tila(pg)["nakyvat"] == n0, "Palauta automaattinen palauttaa alkuperäisen tunnistuksen")
        tarkista(not pg.evaluate("k => !!SUKUKARTTA.S.sanasto[k]", k2), "palautettu paikka poistuu paikkasanastosta")
    else:
        ohita("Ei kartalle: aineistossa ei ole kartalle sijoitettua paikkaa")

    # 4. Lähteen piilotus ja poisto
    pg.click(".vtabs button[data-v=tiedostot]")
    n0 = tila(pg)["nakyvat"]
    pg.click("#srcList button[data-hide]")
    pg.wait_for_timeout(500)
    tarkista(tila(pg)["nakyvat"] < n0, "Piilota kartalta vähentää kartan tapahtumia")
    pg.click("#srcList button[data-hide]")
    pg.wait_for_timeout(500)
    tarkista(tila(pg)["nakyvat"] == n0, "Näytä kartalla palauttaa tapahtumat")
    if len(files) >= 2:
        t1 = tila(pg)
        pg.query_selector_all("#srcList button[data-del]")[-1].click()
        pg.wait_for_timeout(700)
        t2 = tila(pg)
        tarkista(t2["lahteet"] == t1["lahteet"] - 1 and t2["tapahtumat"] < t1["tapahtumat"] and t2["henkilot"] < t1["henkilot"], "Poista poistaa viimeisen tiedoston henkilöineen ja tapahtumineen")
    else:
        ohita("lähteen poisto: anna vähintään kaksi tiedostoa")

    # 5. Paikkasanaston pysyvyys: uusi sivu samassa selaimessa, ensimmäinen tiedosto uudelleen
    if key and pg.evaluate("k => !!SUKUKARTTA.S.sanasto[k]", key):
        paatos = pg.evaluate("k => SUKUKARTTA.S.sanasto[k].tyyppi", key)
        pg2 = uusi_sivu(ctx)
        pg2.goto(SIVU)
        tuo(pg2, files[:1])
        r = tulos(pg2, key)
        if r is None:
            ohita("sanaston pysyvyys: paikka ei ole ensimmäisessä tiedostossa")
        else:
            tarkista(pg2.evaluate("k => (SUKUKARTTA.S.sanasto[k] || {}).tyyppi", key) == paatos, "paikkasanaston päätös on voimassa uudelleen avatussa tiedostossa", paatos)
            pg2.screenshot(path=f"{OUT}/22_uusi_sivu.png")
    else:
        ohita("sanaston pysyvyys: omaa päätöstä ei tehty")
    b.close()
loppu()
