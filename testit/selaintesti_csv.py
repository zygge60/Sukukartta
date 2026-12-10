"""Sukukartan selaintesti: CSV-taulukot (Playwright + Chrome).

1) Avaa annetun CSV-taulukon (esim. YSJ.fi:n esipolvien synnyinpaikat tai muu henkilö tai tapahtuma riviä kohden
   -taulukko) ja tarkistaa lähdekortin. Jos taulukossa on koordinaatteja, kokeilee Käytä lähteen koordinaatteja
   -toimintoa paikalla, jolle se on tarjolla.
2) Tallentaa kartan tapahtumat ohjelman omana CSV-tiedostona ja avaa sen uudelleen.
3) Avaa testin itse tekemän pienen puolipistetaulukon, jossa on Kylä- ja Pitäjä-sarakkeet (keksityt henkilöt).

Käyttö: python testit/selaintesti_csv.py taulukko.csv
"""
import csv
import os
import tempfile
from playwright.sync_api import sync_playwright
from apu import OUT, avaa, avaa_paikka, etsi_paikka, kaynnista, lataa, loppu, ohita, paina, tarkista, tiedostot, tila, tulos, tuo, uusi_sivu

taulukko = tiedostot(__doc__)[0]
KASIN = "Nimi;Tapahtuma;Aika;Kylä;Pitäjä\nMatti Testinen;Syntymä;12.3.1750;Kakkuri;Teuva\nMatti Testinen;Kuolema;1801;Perälä;Teuva\nMaria Testinen;Kaste;noin 1755;Anttila;Valkeala\n"
LAHDE = "i => { const s = SUKUKARTTA.S.lahteet[i]; return s && { nimi: s.nimi, muoto: s.muoto, henkiloita: s.henkiloita, tapahtumia: s.tapahtumia, virhe: s.virhe || '' }; }"
with tempfile.TemporaryDirectory() as td, sync_playwright() as p:
    b = kaynnista(p)
    ctx = b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
    pg = uusi_sivu(ctx)
    avaa(pg, [taulukko])
    l = pg.evaluate(LAHDE, 0)
    print("lähde:", l)
    if not tarkista(l and not l["virhe"] and "CSV" in (l["muoto"] or ""), "tiedosto tunnistetaan CSV-taulukoksi", l and (l["virhe"] or l["muoto"])):
        b.close()
        loppu()
    tarkista(l["henkiloita"] > 0 and l["tapahtumia"] > 0, "taulukosta luettiin henkilöitä ja tapahtumia", f"{l['henkiloita']} / {l['tapahtumia']}")
    print("tilat:", pg.evaluate("() => { const c = {}; for (const p of SUKUKARTTA.S.paikat.values()) c[p.res.tila] = (c[p.res.tila] || 0) + p.tap.length; return c; }"))
    pg.click(".vtabs button[data-v=suodata]")
    pg.wait_for_timeout(300)
    tarkista(pg.evaluate("() => [...document.querySelectorAll('#fNakyma input[data-nlaji]')].filter(x => x.dataset.nlaji !== 'kaikki').every(x => x.disabled)"), "ilman sukulaisuussuhteita esivanhempi- ja jälkipolvinäkymä eivät ole valittavissa")
    pg.screenshot(path=f"{OUT}/csv_1_suodata.png")

    # Käytä lähteen koordinaatteja: paikka, jolla painike on tarjolla
    k = etsi_paikka(pg, "(p) => p.paikka.lat != null && !p.paikka.koordOletus && p.res.tila !== 'oma' && p.res.tila !== 'kayttaja'")
    if k and paina(pg, k, "button[data-act=koord]"):
        r = tulos(pg, k)
        kv = pg.evaluate("k => { const v = SUKUKARTTA.S.paikat.get(k).paikka; return [+v.lat.toFixed(5), +v.lon.toFixed(5)]; }", k)
        tarkista(r["tila"] == "kayttaja" and r["sij"] == kv, f"Käytä lähteen koordinaatteja sijoittaa paikan lähteen koordinaatteihin ({r['teksti']})", r["sij"])
        tarkista(pg.evaluate("k => (SUKUKARTTA.S.sanasto[k] || {}).tyyppi", k) == "koord", "päätös tallentuu paikkasanastoon")
        pg.screenshot(path=f"{OUT}/csv_2_koordinaatit.png")
        paina(pg, k, "button[data-act=palauta]")
    else:
        ohita("Käytä lähteen koordinaatteja: taulukossa ei ole paikkaa, jolle toiminto on tarjolla")

    # Oma CSV-vienti ja sen avaaminen uudelleen
    n = tila(pg)["nakyvat"]
    if n:
        polku, nimi = lataa(pg, "csv")
        rivit = list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))
        tarkista(len(rivit) - 1 == n, "viennissä on kartalla näkyvät tapahtumat", f"{len(rivit) - 1} / {n}")
        tuo(pg, [polku])
        l2 = pg.evaluate(LAHDE, 1)
        print("vienti uudelleen:", l2)
        tarkista(l2 and not l2["virhe"] and l2["tapahtumia"] == n, "ohjelman oma CSV aukeaa uudelleen ja tapahtumia on yhtä monta", l2 and l2["tapahtumia"])
    else:
        ohita("oma CSV-vienti: kartalla ei ole tapahtumia")

    # Käsin tehty taulukko, jossa on Kylä- ja Pitäjä-sarakkeet
    kasin = os.path.join(td, "kasin.csv")
    open(kasin, "w", encoding="utf-8").write(KASIN)
    i = pg.evaluate("() => SUKUKARTTA.S.lahteet.length")
    tuo(pg, [kasin])
    l3 = pg.evaluate(LAHDE, i)
    tarkista(l3 and l3["henkiloita"] == 2 and l3["tapahtumia"] == 3, "käsin tehdystä taulukosta luetaan 2 henkilöä ja 3 tapahtumaa", l3)
    pk = dict(pg.evaluate("i => { const id = SUKUKARTTA.S.lahteet[i].id; return [...SUKUKARTTA.S.paikat.values()].filter(p => p.tap.some(t => t.lahde === id)).map(p => [p.paikka.teksti, [p.res.tila, p.res.kyla ? p.res.kyla.nimi : '', p.res.pitaja ? p.res.pitaja.nimi : '']]); }", i))
    tarkista(pk.get("Perälä, Teuva", [None])[1:] == ["Perälä", "Teuva"], "Kylä- ja Pitäjä-sarakkeet yhdistetään paikaksi (Perälä, Teuva)", pk.get("Perälä, Teuva"))
    tarkista(pk.get("Anttila, Valkeala", [None])[1:] == ["Anttila", "Valkeala"], "Anttila, Valkeala tunnistetaan kyläksi", pk.get("Anttila, Valkeala"))
    tarkista(pk.get("Kakkuri, Teuva", [None, None])[1] == "" and pk.get("Kakkuri, Teuva", [None, None, None])[2] == "Teuva", "talon nimi (Kakkuri) jää pitäjätasolle", pk.get("Kakkuri, Teuva"))
    pg.click(".vtabs button[data-v=tiedostot]")
    pg.screenshot(path=f"{OUT}/csv_3_tiedostot.png", full_page=True)
    b.close()
loppu()
