"""Selaintestien yhteiset apufunktiot (Playwright + Chrome tai Chromium).

Testit eivät sisällä aineistoa: jokaiselle annetaan komentorivillä omat tiedostot (GEDCOM, Genin raportti PDF- tai
tekstimuodossa, CSV). Testit valitsevat kohteensa (paikan, henkilön, kylän) avatusta aineistosta. Jos aineistossa ei
ole vaiheeseen sopivaa kohdetta, vaihe ohitetaan ja siitä tulostetaan rivi OHITETTU.

Tuloste: OK / VIRHE / OHITETTU riviä kohden ja lopuksi yhteenveto. Paluuarvo on 1, jos jokin tarkistus epäonnistui
tai sivulla tapahtui virhe. Kuvakaappaukset tallennetaan kansioon KUVAT (ympäristömuuttuja, oletus järjestelmän
väliaikaiskansion alikansio sk_kuvat).
"""
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIVU = "file://" + os.path.join(ROOT, "sukukartta.html").replace("\\", "/")
OUT = os.environ.get("KUVAT", os.path.join(tempfile.gettempdir(), "sk_kuvat"))
os.makedirs(OUT, exist_ok=True)
CHROMET = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
           "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
           r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"]

virheet, epaonnistui, ohitettu, onnistui = [], [], [], [0]
_tallennetut = set()


def tiedostot(ohje, vahintaan=1):
    """Komentorivin tiedostot. Jos niitä on liian vähän tai jokin puuttuu, tulostaa käyttöohjeen ja lopettaa."""
    files = [a for a in sys.argv[1:] if not a.startswith("--")]
    puuttuu = [f for f in files if not os.path.isfile(f)]
    if len(files) < vahintaan or puuttuu:
        if puuttuu:
            print("Tiedostoa ei löydy: " + ", ".join(puuttuu) + "\n")
        sys.exit((ohje or "").strip() + "\n\nTesti ei sisällä aineistoa: anna omat tiedostosi komentorivillä.")
    return [os.path.abspath(f) for f in files]


def kaynnista(p):
    """Käynnistää selaimen: asennettu Chrome, jos sellainen löytyy, muuten Playwrightin oma Chromium."""
    exe = os.environ.get("CHROME") or next((c for c in CHROMET if os.path.exists(c)), None)
    return p.chromium.launch(executable_path=exe, args=["--no-sandbox"])


def uusi_sivu(ctx):
    """Uusi sivu, jonka virheet kerätään. Karttaruutujen latausvirheitä ei lasketa (testin voi ajaa ilman verkkoa)."""
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: virheet.append(f"pageerror: {e}"))
    pg.on("console", lambda m: virheet.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_" not in m.text and "Failed to load resource" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    return pg


def avaa(pg, files, tyhjenna=True, aika=180000):
    """Avaa ohjelman ja tuo tiedostot. tyhjenna=True tyhjentää selaimen muistin (paikkasanasto, valinnat)."""
    pg.goto(SIVU)
    if tyhjenna:
        pg.evaluate("() => localStorage.clear()")
        pg.reload()
    tuo(pg, files, aika)


def tuo(pg, files, aika=180000):
    n = pg.evaluate("() => window.SUKUKARTTA ? SUKUKARTTA.S.lahteet.length : 0")
    pg.set_input_files("#fileIn", files)
    pg.wait_for_function(f"SUKUKARTTA.S.lahteet.length >= {n + len(files)} && document.querySelector('#busy').hidden", timeout=aika)
    pg.wait_for_timeout(800)
    for nimi, virhe in pg.evaluate("() => SUKUKARTTA.S.lahteet.filter(s => s.virhe).map(s => [s.nimi, s.virhe])"):
        print(f"HUOM  {nimi}: {virhe}")


def tarkista(ehto, kuvaus, lisa=None):
    print(("OK    " if ehto else "VIRHE ") + kuvaus + (f"  [{lisa}]" if lisa is not None else ""))
    if ehto:
        onnistui[0] += 1
    else:
        epaonnistui.append(kuvaus)
    return bool(ehto)


def ohita(kuvaus):
    print("OHITETTU " + kuvaus)
    ohitettu.append(kuvaus)


def vastaa_elossa(pg, valinta="kaikki"):
    """Tallennus kysyy, jos mukana on elossa olevia koskevia tietoja: vastataan kyselyyn, jos se aukeaa."""
    pg.wait_for_timeout(300)
    if pg.evaluate("() => { const d = document.querySelector('#elavaDlg'); return !!(d && d.open); }"):
        pg.click(f"#elavaDlg button[data-el={valinta}]")


def lataa(pg, muoto, valinta="kaikki", painike=None):
    """Tallentaa Tallenna-valikosta (tai annetulla painikkeella) ja palauttaa (polku, ehdotettu nimi)."""
    with pg.expect_download(timeout=60000) as dl:
        if painike:
            pg.click(painike)
        else:
            pg.click("#saveBtn")
            pg.click(f"#saveMenu button[data-exp={muoto}]")
        vastaa_elossa(pg, valinta)
    d = dl.value
    polku = os.path.join(OUT, ("ilman_elossa_olevia_" if valinta == "pois" else "") + d.suggested_filename)
    n = 1
    while polku in _tallennetut:
        n += 1
        juuri, paate = os.path.splitext(d.suggested_filename)
        polku = os.path.join(OUT, f"{juuri}_{n}{paate}")
    _tallennetut.add(polku)
    d.save_as(polku)
    return polku, d.suggested_filename


TULOS = """k => { const p = SUKUKARTTA.S.paikat.get(k); if (!p) return null; const r = p.res, s = r.sijainti;
  return { teksti: p.paikka.teksti, tila: r.tila, tapa: r.tapa, kyla: r.kyla ? r.kyla.nimi : null, kylaId: r.kyla ? r.kyla.id : null,
           pitaja: r.pitaja ? r.pitaja.nimi : null, sij: s ? [+s.lat.toFixed(5), +s.lon.toFixed(5)] : null, tyyppi: s ? s.tyyppi : null, selite: s && s.selite ? s.selite : '' }; }"""


def tulos(pg, avain):
    return pg.evaluate(TULOS, avain)


def etsi_paikka(pg, ehto_js):
    """Ensimmäisen ehdon täyttävän paikkamerkinnän avain (eniten tapahtumia ensin). ehto_js: (p, S, A) => totuusarvo."""
    return pg.evaluate("""f => { const S = SUKUKARTTA.S, A = SUKUKARTTA.A, e = eval(f);
        const l = [...S.paikat.values()].filter(p => { try { return e(p, S, A); } catch (x) { return false; } }).sort((a, b) => b.tap.length - a.tap.length);
        return l.length ? l[0].avain : null; }""", ehto_js)


def avaa_paikka(pg, avain):
    """Avaa paikan Paikat-välilehdellä (rajaa luettelon paikan tekstillä) ja palauttaa avatun rivin."""
    pg.click(".vtabs button[data-v=paikat]")
    pg.click("#pChips button[data-pf=kaikki]")
    pg.fill("#pSearch", pg.evaluate("k => SUKUKARTTA.S.paikat.get(k).paikka.teksti", avain))
    pg.wait_for_timeout(500)
    auki = pg.evaluate("""k => { const li = [...document.querySelectorAll('#pList li')].find(x => x.dataset.p === k); if (!li) return null;
        if (!li.classList.contains('sel')) li.querySelector('.prow').click(); return true; }""", avain)
    if not auki:
        raise RuntimeError("Paikkaa ei löytynyt luettelosta: " + avain)
    pg.wait_for_timeout(400)
    return pg.query_selector("#pList li.sel")


def paina(pg, avain, valitsin):
    """Painaa avatun paikan toimintopainiketta. Palauttaa False, jos painiketta ei ole."""
    li = avaa_paikka(pg, avain)
    b = li.query_selector(valitsin)
    if not b:
        return False
    b.click()
    pg.wait_for_timeout(500)
    return True


def tila(pg):
    return pg.evaluate("""() => { const S = SUKUKARTTA.S; return { lahteet: S.lahteet.filter(s => !s.virhe).length, henkilot: S.henkilot.size, tapahtumat: S.tapahtumat.length,
        nakyvat: S.nakyvat.length, merkit: S.merkit.length, paikat: S.paikat.size, elossa: [...S.henkilot.values()].filter(h => h.elossa).length }; }""")


def loppu():
    print()
    if virheet:
        print("Sivuvirheet:\n  " + "\n  ".join(virheet))
    print(f"Yhteenveto: {onnistui[0]} OK, {len(epaonnistui)} virhettä, {len(ohitettu)} ohitettu" + ("" if not virheet else f", {len(virheet)} sivuvirhettä") + f". Kuvat: {OUT}")
    for e in epaonnistui:
        print("  VIRHE " + e)
    sys.exit(1 if (epaonnistui or virheet) else 0)
