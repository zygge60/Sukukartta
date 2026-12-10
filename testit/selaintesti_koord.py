"""Sukukartan selaintesti: kylän haku toisesta pitäjästä, omat koordinaatit eri muodoissa, piste kartalta ja
tallennettujen tiedostojen sijaintitiedot (Playwright + Chrome). Kohteet valitaan avatusta aineistosta.

Käyttö: python testit/selaintesti_koord.py tiedosto.ged | raportti.pdf | raportti.txt | taulukko.csv
"""
import csv
import json
from playwright.sync_api import sync_playwright
from apu import OUT, avaa, avaa_paikka, etsi_paikka, kaynnista, lataa, loppu, ohita, paina, tarkista, tiedostot, tila, tulos, uusi_sivu


def dms(v, pos, neg):
    a = abs(v); d = int(a); m = int((a - d) * 60); s = round((a - d - m / 60) * 3600)
    if s == 60:
        s, m = 0, m + 1
    return f"{d}°{m}′{s}″{pos if v >= 0 else neg}"


def lahella(r, lat, lon, tol):
    return bool(r and r["sij"]) and abs(r["sij"][0] - lat) <= tol and abs(r["sij"][1] - lon) <= tol * 2.5


def syota(pg, key, syote, selite):
    """Avaa paikan koordinaattisyötön, kirjoittaa syötteen ja palauttaa (tulkintateksti, onko tallennus sallittu)."""
    paina(pg, key, "button[data-act=koordsyotto]")
    pg.fill("#koordIn", syote)
    pg.fill("#koordSel", selite)
    pg.wait_for_timeout(600)
    return pg.inner_text("#koordTulk").replace("\n", " "), not pg.is_disabled('#pList button[data-act="koordok"]')


files = tiedostot(__doc__)
with sync_playwright() as p:
    b = kaynnista(p)
    ctx = b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
    pg = uusi_sivu(ctx)
    avaa(pg, files)
    print("aineisto:", tila(pg))

    # Käänteinen järjestys (pitäjä, kylä, talo): vain tarkistus, jos aineistossa on sellainen merkintä
    k = etsi_paikka(pg, "(p) => /käänteinen/.test(p.res.tapa || '')")
    if k:
        r = tulos(pg, k)
        tarkista(r["tila"] == "tarkista" and r["kyla"], f"käänteisen järjestyksen merkintä on tarkistettava kyläehdotus ({r['teksti']} → {r['kyla']})")
    else:
        ohita("käänteinen järjestys: aineistossa ei ole sellaista merkintää")

    # Kohdepaikka: tunnistettu pitäjä, jolla on kyliä
    key = etsi_paikka(pg, "(p) => p.res.pitaja && p.res.pitaja.k >= 0 && p.res.sijainti && p.res.pitaja.rivit.some(r => r.x != null)")
    if not key:
        ohita("omat koordinaatit: aineistossa ei ole paikkaa, jonka pitäjä on tunnistettu")
        b.close()
        loppu()
    alku = tulos(pg, key)
    print("kohdepaikka:", alku["teksti"], "|", alku["tila"], "|", alku["kyla"], "|", alku["pitaja"])

    # 1. Kylä toisesta pitäjästä: pitäjä vaihtuu kylän mukaan
    muu = pg.evaluate("""k => { const A = SUKUKARTTA.A, r0 = SUKUKARTTA.S.paikat.get(k).res, pk = r0.pitaja.k, nimet = new Map();
        for (const r of A.ROWS) nimet.set(r.nimi, (nimet.get(r.nimi) || 0) + 1);
        const r = A.ROWS.find(r => r.x != null && !r.pk.has(pk) && nimet.get(r.nimi) === 1 && r.nimi.length >= 6 && A.kylanPitaja(r) && A.kylanPitaja(r).nimi !== r0.pitaja.nimi);
        return r ? { id: r.id, nimi: r.nimi, pitaja: A.kylanPitaja(r).nimi } : null; }""", key)
    if muu:
        paina(pg, key, "button[data-act=hae]")
        pg.fill("#kylaHaku", muu["nimi"])
        pg.wait_for_timeout(800)
        nappi = pg.query_selector(f'#kylaTulos button[data-valitse="{muu["id"]}"]')
        if tarkista(nappi is not None, f"Hae kylä löytää kylän koko Suomesta ({muu['nimi']}, {muu['pitaja']})"):
            nappi.click()
            pg.wait_for_timeout(600)
            r = tulos(pg, key)
            tarkista(r["kylaId"] == muu["id"] and r["pitaja"] == muu["pitaja"], "toisesta pitäjästä valittu kylä vaihtaa myös pitäjän", f"{r['kyla']}, {r['pitaja']}")
            paina(pg, key, "button[data-act=palauta]")
    else:
        ohita("kylä toisesta pitäjästä: sopivaa kylää ei löytynyt")

    # 2. Omat koordinaatit neljässä muodossa: piste on pitäjän kylän kohdalla
    piste = pg.evaluate("""k => { const r = SUKUKARTTA.S.paikat.get(k).res.pitaja.rivit.find(r => r.x != null), ykj = SK.Koord.wgsToYKJ(r.lat, r.lon);
        return { nimi: r.nimi, lat: r.lat, lon: r.lon, N: Math.round(r.y), E: Math.round(r.x), P: Math.round(ykj.P), I: Math.round(ykj.I) }; }""", key)
    print("piste:", piste)
    muodot = [("WGS84 desimaaliasteina", f"{piste['lat']:.5f}, {piste['lon']:.5f}", 0.0002),
              ("WGS84 asteina, minuutteina ja sekunteina", dms(piste["lat"], "N", "S") + " " + dms(piste["lon"], "E", "W"), 0.0006),
              ("ETRS-TM35FIN", f"N {piste['N']} E {piste['E']}", 0.0002),
              ("YKJ", None, 0.0002)]
    for nimi, syote, tol in muodot:
        if syote is None:
            syote = f"P {piste['P']} I {piste['I']}"
        tulk, sallittu = syota(pg, key, syote, "Testipiste " + nimi)
        if not tarkista(sallittu, f"{nimi}: syöte {syote} hyväksytään", tulk[:110]):
            continue
        tarkista(piste["nimi"] in tulk or "Lähin maakirjakylä" in tulk, f"{nimi}: tulkinta näyttää lähimmän maakirjakylän")
        pg.click('#pList button[data-act="koordok"]')
        pg.wait_for_timeout(600)
        r = tulos(pg, key)
        tarkista(r["tila"] == "kayttaja" and lahella(r, piste["lat"], piste["lon"], tol) and r["selite"] == "Testipiste " + nimi, f"{nimi}: paikka sijoittuu annettuun pisteeseen selitteineen", r["sij"])
    pg.screenshot(path=f"{OUT}/k1_koordinaatit.png")
    tarkista(tulos(pg, key)["pitaja"] == alku["pitaja"], "pitäjä säilyy, kun piste on sen kylän kohdalla", tulos(pg, key)["pitaja"])

    # 3. Virheellinen syöte
    tulk, sallittu = syota(pg, key, "abc 12", "virhe")
    tarkista(not sallittu, "virheellinen syöte estää tallennuksen", tulk[:90])

    # 4. Piste kartalta
    pg.fill("#koordSel", "osoitettu kartalta")
    pg.click('#pList button[data-act="koordpiste"]')
    pg.wait_for_timeout(800)
    tarkista(pg.is_visible("#mapHint"), "Osoita piste kartalta näyttää ohjeen kartalla")
    box = pg.query_selector("#map").bounding_box()
    odotus = pg.evaluate("([x, y]) => { const ll = MAP.containerPointToLatLng([x, y]); return [ll.lat, ll.lng]; }", [box["width"] * 0.55, box["height"] * 0.5])
    pg.mouse.click(box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.5)
    pg.wait_for_timeout(700)
    r = tulos(pg, key)
    tarkista(lahella(r, odotus[0], odotus[1], 0.002) and r["selite"] == "osoitettu kartalta", "kartalta osoitettu piste tulee paikan sijainniksi", r["sij"])
    pg.screenshot(path=f"{OUT}/k2_kartta.png")
    mk = pg.evaluate("() => { const m = SUKUKARTTA.S.merkit.find(m => m.tyyppi === 'kayttaja'); return m ? [m.selite, m.tap.length] : null; }")
    tarkista(mk is not None and mk[0] == "osoitettu kartalta", "kartalla on oman pisteen merkki, jonka nimenä on selite", mk)

    # 5. Tallennetut tiedostot
    t = tila(pg)
    polku, _ = lataa(pg, "csv")
    rivit = list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))
    o = rivit[0]
    omat = [x for x in rivit[1:] if x[o.index("paikka lähteessä")] == alku["teksti"]]
    tarkista(bool(omat) and all(x[o.index("sijainnin tarkkuus")].startswith("omat koordinaatit") and x[o.index("sijainnin selite")] == "osoitettu kartalta" for x in omat), "CSV:ssä paikan sijainnin tarkkuus on omat koordinaatit ja selite on mukana", len(omat))
    polku, _ = lataa(pg, "csvkaikki")
    rk = list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))
    i = rk[0].index("näkyy kartalla")
    tarkista(len(rk) - 1 == t["tapahtumat"] and sum(1 for x in rk[1:] if x[i] == "kyllä") == t["nakyvat"], "Kaikki tapahtumat -CSV: rivejä on tapahtumien määrä ja sarake näkyy kartalla täsmää", f"{len(rk) - 1} / {t['tapahtumat']}")
    polku, _ = lataa(pg, "paikat")
    rp = list(csv.reader(open(polku, encoding="utf-8-sig"), delimiter=";"))
    oma = [x for x in rp[1:] if x[0] == alku["teksti"]]
    tarkista(bool(oma) and oma[0][rp[0].index("sijainnin selite")] == "osoitettu kartalta", "paikkaluettelossa on paikan selite")
    polku, _ = lataa(pg, "geojson")
    f = [x for x in json.load(open(polku, encoding="utf-8"))["features"] if x["properties"]["paikka_lahteessa"] == alku["teksti"]]
    tarkista(bool(f) and f[0]["properties"]["sijainnin_selite"] == "osoitettu kartalta" and abs(f[0]["geometry"]["coordinates"][1] - r["sij"][0]) < 0.0001, "GeoJSON:ssa on paikan koordinaatit ja selite")
    polku, _ = lataa(pg, "sanasto")
    d = json.load(open(polku, encoding="utf-8"))["paatokset"].get(key, {})
    tarkista(d.get("tyyppi") == "koord" and abs(d.get("lat", 0) - r["sij"][0]) < 0.0001, "paikkasanastossa on koordinaattipäätös", d.get("tyyppi"))

    # 6. Palautus
    tarkista(paina(pg, key, "button[data-act=palauta]") and tulos(pg, key)["tila"] == alku["tila"], "Palauta automaattinen palauttaa alkuperäisen tunnistuksen")
    b.close()
loppu()
