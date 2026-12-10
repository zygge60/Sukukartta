"""Sukukartan selaintesti 3: tiedoston lajin tunnistus, näkymät (kaikki henkilöt, esivanhemmat, jälkipolvet) ja sukuhaarat.

Käyttö: python3 testit/selaintesti3.py ESIPOLVITIEDOSTO [JÄLKIPOLVITIEDOSTO]

ESIPOLVITIEDOSTO on Genin esivanhempiraportti (PDF tai teksti) tai esipolvi-GEDCOM, JÄLKIPOLVITIEDOSTO (valinnainen)
Genin jälkipolviraportti tai jälkipolvi-GEDCOM. Testi tarkistaa:
  1. esipolvitiedosto tunnistuu esipolvitiedostoksi ja avautuu juuren esivanhempinäkymään;
  2. sukuhaarat vanhempien ja isovanhempien mukaan, haararajaus (Vain tämä) ja muiden henkilöiden näyttäminen;
  3. henkilön vaihto Henkilöt-välilehdeltä (Näytä esivanhemmat) ja nimihaulla (Vaihda henkilö);
  4. jälkipolvinäkymä isovanhemmasta (Näytä jälkipolvet), polveutumisnumerot ja CSV-tiedoston sarakkeet;
  5. selain muistaa näkymän tiedoston nimen perusteella;
  6. jälkipolvitiedosto (jos annettu) tunnistuu ja avautuu jälkipolvinäkymään.
Kuvakaappaukset tallennetaan kansioon KUVAT (ympäristömuuttuja; oletus väliaikaiskansion alikansio sk_kuvat). Paluuarvo on 1, jos jokin tarkistus epäonnistuu.
"""
import csv
import io
import os
import sys
from playwright.sync_api import sync_playwright
from apu import OUT, kaynnista

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2 or not all(os.path.isfile(a) for a in sys.argv[1:3]):
    sys.exit(__doc__.strip() + "\n\nTesti ei sisällä aineistoa: anna omat tiedostosi komentorivillä.")
ESI, JALKI = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else None)
os.makedirs(OUT, exist_ok=True)
virheet, epaonnistui = [], []


def tarkista(ehto, kuvaus):
    print(("OK    " if ehto else "VIRHE ") + kuvaus)
    if not ehto:
        epaonnistui.append(kuvaus)


TILA = """() => { const S = SUKUKARTTA.S, s = S.lahteet[S.lahteet.length - 1], j = S.haara.juuret[s.id], t = S.haaraTila[s.id];
  const nimi = id => id && S.henkilot.get(id) ? S.henkilot.get(id).nimi : null;
  return { tiedostonLaji: s.laji && s.laji.laji, nakyma: j && j.laji, juuri: t ? nimi(t.a) : null, pari: t ? nimi(t.b) : null,
           hk: S.hk.size, nakyvat: S.nakyvat.length, tapahtumia: S.tapahtumat.length }; }"""


def avaa(pg, tiedosto, tyhjenna=True):
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    if tyhjenna:
        pg.evaluate("() => localStorage.clear()")
        pg.reload()
    pg.set_input_files("#fileIn", [tiedosto])
    pg.wait_for_function("SUKUKARTTA.S.tapahtumat.length > 0 && document.querySelector('#busy').hidden", timeout=180000)
    pg.wait_for_timeout(500)
    return pg.evaluate(TILA)


def henkilo_sosalla(pg, sosa):
    return pg.evaluate(f"() => {{ for (const [id, e] of SUKUKARTTA.S.hk) if (e.sosa === {sosa}) return id; return null; }}")


def avaa_henkilo(pg, hid):
    nimi = pg.evaluate("id => SUKUKARTTA.S.henkilot.get(id).nimi", hid)
    pg.click(".vtabs button[data-v=henkilot]")
    if pg.is_visible("#hBack"):
        pg.click("#hBack")
    pg.fill("#hSearch", nimi)
    pg.wait_for_timeout(500)
    pg.click(f'#hList .hl[data-h="{hid}"]')
    pg.wait_for_timeout(300)
    return nimi


with sync_playwright() as p:
    b = kaynnista(p)
    pg = b.new_context(accept_downloads=True, viewport={"width": 1680, "height": 860}).new_page()
    pg.on("pageerror", lambda e: virheet.append(f"pageerror: {e}"))

    # 1. Esipolvitiedosto: laji ja alkunäkymä
    t = avaa(pg, ESI)
    print("tila:", t)
    tarkista(t["tiedostonLaji"] == "esi", "esipolvitiedosto tunnistuu esipolvitiedostoksi")
    tarkista(t["nakyma"] == "esi" and t["juuri"], f"avautuu juuren esivanhempinäkymään (juuri {t['juuri']})")
    juuri = t["juuri"]
    print("tiedostokortti:", pg.inner_text("#srcList .stat").replace("\n", " | "))

    # 2. Sukuhaarat
    pg.click(".vtabs button[data-v=suodata]")
    tarkista(pg.is_visible("#fJako") and not pg.is_visible("#fJakoJ"), "esivanhempinäkymässä näkyy vain esivanhempien jako")
    pg.check("#fJako input[value='1']"); pg.wait_for_timeout(400)
    haarat = pg.inner_text("#fHaarat")
    print("haarat (vanhemmat):", haarat.replace("\n", " | "))
    tarkista("Isän puoli" in haarat and "Äidin puoli" in haarat, "jako vanhempien mukaan: isän ja äidin puoli")
    pg.screenshot(path=f"{OUT}/30_vanhemmat.png")
    pg.check("#fJako input[value='2']"); pg.wait_for_timeout(400)
    haarat = pg.inner_text("#fHaarat")
    print("haarat (isovanhemmat):", haarat.replace("\n", " | "))
    tarkista(all(x in haarat for x in ["Isän isän haara", "Isän äidin haara", "Äidin isän haara", "Äidin äidin haara"]), "jako isovanhempien mukaan: neljä haaraa")
    pg.screenshot(path=f"{OUT}/31_isovanhemmat.png")
    kaikki = pg.evaluate("() => SUKUKARTTA.S.nakyvat.length")
    pg.click("#fHaarat button[data-vain='AI']"); pg.wait_for_timeout(500)
    vain = pg.evaluate("() => [SUKUKARTTA.S.nakyvat.length, [...SUKUKARTTA.S.haara.piilo].join(',')]")
    print("vain äidin isän haara:", vain)
    tarkista(0 < vain[0] < kaikki, "Vain tämä rajaa kartan yhteen haaraan")
    pg.screenshot(path=f"{OUT}/32_vain_ai.png")
    pg.click("#fHaarat button[data-kaikkihaarat]"); pg.wait_for_timeout(300)
    ennen = pg.evaluate("() => SUKUKARTTA.S.nakyvat.length")
    pg.check("#fMuut"); pg.wait_for_timeout(400)
    muut = pg.evaluate("() => SUKUKARTTA.S.nakyvat.length")
    tarkista(muut >= ennen, f"Näytä myös muut henkilöt lisää tai säilyttää tapahtumat ({ennen} → {muut})")
    pg.uncheck("#fMuut"); pg.wait_for_timeout(300)
    pg.uncheck("#fHaaraVari"); pg.wait_for_timeout(300)
    tarkista("Syntymä" in pg.inner_text("#legend"), "ilman haaraväritystä selite näyttää tapahtumalajit")
    pg.check("#fHaaraVari")

    # 3. Henkilön vaihto: Henkilöt-välilehti ja nimihaku
    isa = henkilo_sosalla(pg, 2)
    tarkista(isa is not None, "juurella on isä (Sosa 2)")
    if isa:
        nimi = avaa_henkilo(pg, isa)
        print("henkilö:", pg.inner_text("#hDetail").split("\n")[1:4])
        pg.click("#hDetail button[data-nesi]:not([data-puoliso])"); pg.wait_for_timeout(500)
        t = pg.evaluate(TILA)
        tarkista(t["nakyma"] == "esi" and t["juuri"] == nimi, f"Näytä esivanhemmat vaihtaa juureksi isän ({nimi})")
    pg.click(".vtabs button[data-v=suodata]")
    pg.click("#fNakyma button[data-nvaihda]")
    pg.fill("#fNakyma .nhaku", juuri); pg.wait_for_timeout(600)
    tarkista(pg.locator("#fNakyma .nhakutulos button[data-nvalitse]").count() > 0, f"nimihaku löytää henkilön {juuri}")
    pg.click("#fNakyma .nhakutulos button[data-nvalitse] >> nth=0"); pg.wait_for_timeout(500)
    tarkista(pg.evaluate(TILA)["juuri"] == juuri, "nimihaulla valittu henkilö on uusi juuri")

    # 4. Jälkipolvinäkymä isovanhemmasta
    iso = henkilo_sosalla(pg, 4)
    tarkista(iso is not None, "juurella on isän isä (Sosa 4)")
    if iso:
        nimi = avaa_henkilo(pg, iso)
        pg.click("#hDetail button[data-njalki]"); pg.wait_for_timeout(600)
        t = pg.evaluate(TILA)
        print("jälkipolvet:", t)
        tarkista(t["nakyma"] == "jalki" and t["juuri"] == nimi, f"Näytä jälkipolvet avaa henkilön {nimi} jälkipolvinäkymän")
        tiedot = pg.inner_text("#hDetail")
        tarkista("polveutumisnumero 1" in tiedot, "juuren tiedoissa on polveutumisnumero 1")
        pg.click(".vtabs button[data-v=suodata]")
        tarkista(pg.is_visible("#fJakoJ") and not pg.is_visible("#fJako"), "jälkipolvinäkymässä näkyy vain jälkipolvien jako")
        print("haarat (jälkipolvet):", pg.inner_text("#fHaarat").replace("\n", " | "))
        pg.screenshot(path=f"{OUT}/33_jalkipolvet.png")
        with pg.expect_download() as dl:
            pg.evaluate("() => vie('csv', { kysytty: true })")
        rivit = list(csv.reader(io.StringIO(open(dl.value.path(), encoding="utf-8-sig").read()), delimiter=";"))
        tarkista(rivit[0][-3:] == ["sukuhaara", "sukupolvi", "polveutumisnumero"], f"CSV:n viimeiset sarakkeet {rivit[0][-3:]}")
        dl.value.save_as(f"{OUT}/jalkipolvet.csv")

    # 5. Näkymä muistetaan tiedoston nimellä
    t = avaa(pg, ESI, tyhjenna=False)
    tarkista(t["nakyma"] == "jalki", f"uudelleen avattaessa näkymä on muistettu ({t['nakyma']}, {t['juuri']})")

    # 6. Jälkipolvitiedosto
    if JALKI:
        t = avaa(pg, JALKI)
        print("jälkipolvitiedosto:", t)
        tarkista(t["tiedostonLaji"] == "jalki" and t["nakyma"] == "jalki", "jälkipolvitiedosto avautuu jälkipolvinäkymään")
        pg.click(".vtabs button[data-v=suodata]")
        print("haarat:", pg.inner_text("#fHaarat").replace("\n", " | ")[:300])
        pg.screenshot(path=f"{OUT}/34_jalkipolvitiedosto.png")
    b.close()

print("\n".join(virheet) if virheet else "ei sivuvirheitä")
print(f"{len(epaonnistui)} tarkistusta epäonnistui" if epaonnistui else "kaikki tarkistukset onnistuivat")
sys.exit(1 if epaonnistui or virheet else 0)
