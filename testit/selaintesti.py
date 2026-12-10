"""Sukukartan selaintesti 1: yleinen läpikäynti (Playwright + Chrome).

Avaa annetut tiedostot ja käy läpi välilehdet: paikan avaaminen ja ehdotuksen hyväksyminen, kylähaku, henkilön
tiedot, kartan merkin kortti, suodatus ajan mukaan ja tallennukset (CSV, GeoJSON, paikkaluettelo, paikkasanasto).
Kohteet valitaan avatusta aineistosta.

Käyttö: python testit/selaintesti.py tiedosto.ged [raportti.pdf tiedosto.csv ...]
"""
import csv
import json
from playwright.sync_api import sync_playwright
from apu import OUT, avaa, avaa_paikka, etsi_paikka, kaynnista, lataa, loppu, ohita, paina, tarkista, tiedostot, tila, tulos, uusi_sivu

files = tiedostot(__doc__)
with sync_playwright() as p:
    b = kaynnista(p)
    ctx = b.new_context(viewport={"width": 1500, "height": 900}, accept_downloads=True)
    pg = uusi_sivu(ctx)
    avaa(pg, files)
    t = tila(pg)
    print("aineisto:", t)
    tarkista(t["lahteet"] == len(files), f"kaikki {len(files)} tiedostoa avautuivat", t["lahteet"])
    tarkista(t["tapahtumat"] > 0 and t["paikat"] > 0, "tiedostoista luettiin tapahtumia ja paikkoja")
    tarkista(t["nakyvat"] > 0 and t["merkit"] > 0, "kartalla on tapahtumia ja merkkejä")
    pg.screenshot(path=f"{OUT}/01_tiedostot.png")

    # Paikat: tarkistettavan ehdotuksen hyväksyminen ja palautus
    k = etsi_paikka(pg, "(p) => p.res.tila === 'tarkista' && p.res.kyla")
    if k:
        ennen = tulos(pg, k)
        tarkista(paina(pg, k, "button.pri[data-valitse]"), f"tarkistettavalla paikalla on Hyväksy-painike ({ennen['teksti']})")
        r = tulos(pg, k)
        tarkista(r["tila"] == "kayttaja" and r["kylaId"] == ennen["kylaId"], "hyväksytty ehdotus on oma valinta ja kylä säilyy", r["kyla"])
        pg.screenshot(path=f"{OUT}/02_paikka.png")
        tarkista(paina(pg, k, "button[data-act=palauta]") and tulos(pg, k)["tila"] == "tarkista", "Palauta automaattinen palauttaa ehdotuksen")
    else:
        ohita("ehdotuksen hyväksyminen: aineistossa ei ole tarkistettavaa kyläehdotusta")

    # Hae kylä: haku paikan oman kylän nimellä löytää kylän
    k = etsi_paikka(pg, "(p) => p.res.kyla && p.res.tila === 'varma'")
    if k:
        r = tulos(pg, k)
        paina(pg, k, "button[data-act=hae]")
        pg.fill("#kylaHaku", r["kyla"])
        pg.wait_for_timeout(700)
        tarkista(pg.query_selector(f'#kylaTulos [data-showkyla="{r["kylaId"]}"]') is not None, f"Hae kylä löytää kylän {r['kyla']}")
        pg.screenshot(path=f"{OUT}/03_hae.png")
    else:
        ohita("Hae kylä: aineistossa ei ole varmasti tunnistettua kylää")

    # Henkilöt: ensimmäinen henkilö, jolla on kartalle sijoitettu tapahtuma
    hid = pg.evaluate("() => { const S = SUKUKARTTA.S, t = S.nakyvat[0]; return t ? t.henkilot[0] : null; }")
    if hid:
        nimi = pg.evaluate("id => SUKUKARTTA.S.henkilot.get(id).nimi", hid)
        pg.click(".vtabs button[data-v=henkilot]")
        pg.fill("#hSearch", nimi)
        pg.wait_for_timeout(500)
        pg.evaluate("id => [...document.querySelectorAll('#hList .hl')].find(x => x.dataset.h === id).click()", hid)
        pg.wait_for_timeout(1000)
        tarkista(nimi in pg.inner_text("#hDetail"), "henkilön tiedot aukeavat nimihaulla")
        tarkista("Tapahtumat" in pg.inner_text("#hDetail"), "henkilön tiedoissa on tapahtumaluettelo")
        pg.screenshot(path=f"{OUT}/04_henkilo.png")
        pg.click("#hBack")
        pg.fill("#hSearch", "")
    else:
        ohita("henkilön tiedot: kartalla ei ole tapahtumia")

    # Kartan merkit: kylän ja pitäjän kortti
    for laji, ehto in (("kylän", "m => m.kyla"), ("pitäjätason", "m => m.tyyppi === 'pitaja'")):
        on = pg.evaluate("f => { const mk = SUKUKARTTA.S.merkit.filter(eval(f)).sort((a, b) => b.tap.length - a.tap.length)[0]; if (!mk) return false; avaaMerkki(mk, { pan: true }); return true; }", ehto)
        if on:
            pg.wait_for_timeout(1000)
            tarkista(pg.is_visible("#card") and "Tapahtumat" in pg.inner_text("#card"), f"{laji} merkin kortti aukeaa ja näyttää tapahtumat")
            pg.screenshot(path=f"{OUT}/05_kortti_{'kyla' if laji == 'kylän' else 'pitaja'}.png")
        else:
            ohita(f"{laji} merkin kortti: sellaista merkkiä ei ole")

    # Suodatus ajan mukaan: aineiston vuosien mediaaniin asti
    vuodet = pg.evaluate("() => SUKUKARTTA.S.nakyvat.map(t => t.pvm && t.pvm.vuosi).filter(y => y != null).sort((a, b) => a - b)")
    if len(vuodet) >= 4 and vuodet[0] < vuodet[-1]:
        raja = vuodet[len(vuodet) // 2 - 1] if vuodet[len(vuodet) // 2 - 1] < vuodet[-1] else vuodet[0]
        odotus = sum(1 for y in vuodet if y <= raja)
        pg.click(".vtabs button[data-v=suodata]")
        pg.fill("#fY1", str(vuodet[0])); pg.fill("#fY2", str(raja)); pg.dispatch_event("#fY2", "change")
        pg.wait_for_timeout(500)
        pg.uncheck("#fNoYear")
        pg.wait_for_timeout(500)
        n = tila(pg)["nakyvat"]
        tarkista(n == odotus, f"aikasuodatus {vuodet[0]}–{raja} jättää näkyviin oikean määrän tapahtumia", f"{n} / odotus {odotus}")
        pg.screenshot(path=f"{OUT}/06_suodata.png")
        pg.click("#fReset")
        pg.wait_for_timeout(500)
        tarkista(tila(pg)["nakyvat"] == t["nakyvat"], "Palauta oletukset palauttaa kaikki tapahtumat")
    else:
        ohita("aikasuodatus: aineistossa on liian vähän vuosilukuja")

    # Tallennukset
    t = tila(pg)
    polku, nimi = lataa(pg, "csv")
    rivit = list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))
    tarkista(len(rivit) - 1 == t["nakyvat"], "CSV:ssä on kartalla näkyvät tapahtumat", f"{len(rivit) - 1} / {t['nakyvat']}")
    tarkista(all(x in rivit[0] for x in ["henkilö", "tapahtuma", "paikka lähteessä", "kylä", "pitäjä", "leveysaste (WGS84)", "ETRS-TM35FIN N"]), "CSV:n otsikkorivillä on odotetut sarakkeet")
    if t["elossa"]:
        polku2, _ = lataa(pg, "csv", "pois")
        n2 = len(list(csv.reader(open(polku2, encoding="utf-8-sig"), delimiter=";"))) - 1
        tarkista(n2 <= len(rivit) - 1, "Jätä elossa olevat pois ei lisää rivejä", f"{len(rivit) - 1} -> {n2}")
    else:
        ohita("elossa olevien poisjättö tallennuksessa: aineistossa ei ole elossa olevia")
    polku, _ = lataa(pg, "csvkaikki")
    n = len(list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))) - 1
    tarkista(n == t["tapahtumat"], "Kaikki tapahtumat -CSV:ssä on jokainen tapahtuma", f"{n} / {t['tapahtumat']}")
    polku, _ = lataa(pg, "geojson")
    gj = json.load(open(polku, encoding="utf-8"))
    tarkista(gj.get("type") == "FeatureCollection" and len(gj["features"]) == t["nakyvat"], "GeoJSON:ssa on kartalla näkyvät tapahtumat", len(gj["features"]))
    polku, _ = lataa(pg, "paikat")
    n = len(list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))) - 1
    tarkista(n == t["paikat"], "paikkaluettelossa on jokainen paikkamerkintä", f"{n} / {t['paikat']}")
    # Paikkasanasto: tehdään yksi oma päätös (Ei kartalle), tallennetaan sanasto ja perutaan päätös
    k = etsi_paikka(pg, "(p) => p.res.sijainti && !p.res.kayttaja")
    if k and paina(pg, k, "button[data-act=ohita]"):
        tarkista(tulos(pg, k)["tila"] == "ohita" and tila(pg)["nakyvat"] < t["nakyvat"], "Ei kartalle poistaa paikan tapahtumat kartalta")
        polku, _ = lataa(pg, "sanasto")
        sj = json.load(open(polku, encoding="utf-8"))
        tarkista(k in sj.get("paatokset", {}), "paikkasanasto tallentuu JSON-tiedostoksi ja sisältää päätöksen")
        paina(pg, k, "button[data-act=palauta]")
        tarkista(tila(pg)["nakyvat"] == t["nakyvat"], "päätöksen peruminen palauttaa tapahtumat kartalle")
    else:
        ohita("paikkasanasto: aineistossa ei ole kartalle sijoitettua paikkaa")

    # Kapea näyttö
    pg.set_viewport_size({"width": 420, "height": 860})
    pg.wait_for_timeout(500)
    tarkista(pg.is_visible("#tabs"), "kapealla näytöllä näkyy alapalkin välilehdet")
    pg.screenshot(path=f"{OUT}/07_kapea.png")
    b.close()
loppu()
