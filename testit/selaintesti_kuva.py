"""Sukukartan selaintesti: karttakuvan tallennus PNG-tiedostona (Playwright + Chrome).

Tallentaa karttakuvan Tallenna-valikosta ja kartan painikkeesta, tarkistaa kuvan koon ja sen, että näkymä palautuu
tallennuksen jälkeen. Katso tallennetut kuvat kansiosta KUVAT: taustakartan, merkkien ja selitteen ulkoasu on
arvioitava silmämääräisesti.

Käyttö: python testit/selaintesti_kuva.py tiedosto.ged [tiedosto.txt ...] [--ilman-verkkoa]

--ilman-verkkoa korvaa Esrin karttaruudut tyhjillä ruuduilla, joissa on CORS-otsake kuten Esrin palvelussa. Käytä
sitä, jos koneelta ei ole yhteyttä karttapalveluihin; muuten kuva tallentuu ilman taustakarttaa.
"""
import base64
import re
import struct
import sys
from playwright.sync_api import sync_playwright
from apu import OUT, avaa, kaynnista, lataa, loppu, ohita, tarkista, tiedostot, tila, uusi_sivu

RUUTU = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN88f7jfwAJZgPbr4GdmQAAAABJRU5ErkJggg==")   # 1 x 1 pikseliä


def png_koko(polku):
    with open(polku, "rb") as fh:
        alku = fh.read(24)
    return struct.unpack(">II", alku[16:24]) if alku[:8] == b"\x89PNG\r\n\x1a\n" else None


files = tiedostot(__doc__)
with sync_playwright() as p:
    b = kaynnista(p)
    ctx = b.new_context(viewport={"width": 1500, "height": 900}, accept_downloads=True)
    if "--ilman-verkkoa" in sys.argv:
        ctx.route(re.compile(r"https://server\.arcgisonline\.com/.*"), lambda r: r.fulfill(status=200, body=RUUTU, headers={"Content-Type": "image/png", "Access-Control-Allow-Origin": "*"}))
    pg = uusi_sivu(ctx)
    avaa(pg, files)
    pg.wait_for_timeout(2500)
    t = tila(pg)
    if not t["nakyvat"]:
        ohita("karttakuva: kartalla ei ole tapahtumia")
        b.close()
        loppu()
    # 1. oletusnäkymä, tallennus Tallenna-valikosta
    polku, nimi = lataa(pg, "png")
    koko = png_koko(polku)
    print("valikosta:", nimi, koko)
    tarkista(koko is not None and koko[0] >= 1000 and koko[1] >= 500, "Tallenna-valikosta tallentuu PNG-kuva, joka on koko ikkunan levyinen", koko)
    tarkista(pg.evaluate("() => !document.body.classList.contains('exporting') && getComputedStyle(document.getElementById('left')).display !== 'none'"), "näkymä palautuu tallennuksen jälkeen")
    # 2. sukuhaaravärit (jos aineistossa on sukulaisuussuhteita) ja aikarajaus, tallennus kartan painikkeesta
    vuodet = pg.evaluate("() => SUKUKARTTA.S.nakyvat.map(t => t.pvm && t.pvm.vuosi).filter(y => y != null).sort((a, b) => a - b)")
    if vuodet:
        pg.evaluate("([y1, y2]) => { const S = SUKUKARTTA.S; S.haara.jako = 2; S.haara.vari = true; S.f.y1 = y1; S.f.y2 = y2; paivitaKaikki({}); }", [vuodet[0], vuodet[len(vuodet) // 2]])
        pg.wait_for_timeout(1500)
    polku, nimi = lataa(pg, "png", painike="#saveMapBtn")
    koko2 = png_koko(polku)
    print("karttapainikkeesta:", nimi, koko2)
    tarkista(koko2 is not None and koko2[0] >= 1000, "kartan Tallenna karttakuva -painike tallentaa PNG-kuvan", koko2)
    tarkista(pg.evaluate("() => !document.body.classList.contains('exporting') && getComputedStyle(document.getElementById('left')).display !== 'none'"), "näkymä palautuu toisenkin tallennuksen jälkeen")
    print("Tarkista kuvat silmämääräisesti:", OUT)
    b.close()
loppu()
