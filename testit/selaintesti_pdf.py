"""Sukukartan selaintesti: Genin raportit PDF- ja tekstimuodossa (Playwright + Chrome).

Avaa annetut Genin esivanhempi- ja jälkipolviraportit ja tarkistaa, että ne tunnistetaan ja luetaan. Jos samasta
raportista annetaan sekä PDF- että tekstiversio, vertaa niiden henkilö- ja tapahtumamääriä. Jälkipolviraportin
tekstiversiossa sukulaisuussuhteet voivat poiketa PDF:stä (ks. README), joten niistä tulostetaan vain epävarmojen
päätelmien määrä.

Käyttö: python testit/selaintesti_pdf.py raportti.pdf [raportti.txt ...]
"""
from playwright.sync_api import sync_playwright
from apu import OUT, avaa, kaynnista, loppu, ohita, tarkista, tiedostot, uusi_sivu

files = tiedostot(__doc__)
with sync_playwright() as p:
    b = kaynnista(p)
    pg = uusi_sivu(b.new_context(viewport={"width": 1500, "height": 900}))
    avaa(pg, files)
    tarkista(pg.evaluate("() => !!window.pdfjsLib && typeof pdfjsLib.getDocument === 'function'"), "ohjelmaan upotettu pdf.js on käytettävissä")
    L = pg.evaluate("""() => SUKUKARTTA.S.lahteet.map(s => ({ nimi: s.nimi, muoto: s.muoto || '', laji: s.laji && s.laji.laji, henkiloita: s.henkiloita, tapahtumia: s.tapahtumia, virhe: s.virhe || '',
        epavarmat: (s.epavarmat || []).length, pdf: /PDF/.test(s.muoto || '') }))""")
    for l in L:
        print("  ", l)
        tarkista(not l["virhe"] and "Genin" in l["muoto"] and l["henkiloita"] > 0, f"{l['nimi']} luetaan Genin raporttina", l["virhe"] or l["muoto"])
    parit = 0
    for a in [l for l in L if l["pdf"] and not l["virhe"]]:
        for t in [l for l in L if not l["pdf"] and not l["virhe"] and l["laji"] == a["laji"]]:
            if abs(a["henkiloita"] - t["henkiloita"]) > max(2, a["henkiloita"] // 20):
                continue      # eri raportti
            parit += 1
            tarkista(a["henkiloita"] == t["henkiloita"] and a["tapahtumia"] == t["tapahtumia"], f"{a['nimi']} ja {t['nimi']}: sama määrä henkilöitä ja tapahtumia", f"{a['henkiloita']}/{a['tapahtumia']} ja {t['henkiloita']}/{t['tapahtumia']}")
            tarkista(a["epavarmat"] == 0, "PDF:stä ei tarvitse tehdä epävarmoja päätelmiä puolisoista", a["epavarmat"])
            if a["laji"] == "jalki":
                print(f"      tekstiversiossa {t['epavarmat']} puolisoriviä kohdistettiin vuosilukujen perusteella")
    if not parit:
        ohita("PDF:n ja tekstin vertailu: anna samasta raportista sekä PDF- että tekstiversio")
    pg.click(".vtabs button[data-v=tiedostot]")
    pg.screenshot(path=f"{OUT}/pdf_tiedostot.png", full_page=True)
    b.close()
loppu()
