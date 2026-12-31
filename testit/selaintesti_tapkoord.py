#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sukukartta – selaintesti: tapahtuman omat koordinaatit (0.19)

Tarkistaa, että yksittäiselle tapahtumalle voi antaa omat koordinaatit Henkilöt-välilehdellä: saman paikkamerkinnän
muut tapahtumat pysyvät paikallaan, paikaton tapahtuma tulee kartalle, piste voidaan osoittaa kartalta, koordinaatit
säilyvät uudelleen avattaessa ja paikkasanaston tiedostossa, ja ne voi muuttaa ja poistaa.

Käyttö projektikansiossa (ohjelma rakennettuna):
    python testit/selaintesti_tapkoord.py [polku/sukukartta.html]

Testi käyttää omaa keksittyä GEDCOM-tiedostoaan, joten omia tiedostoja ei tarvita. Jokainen tarkistus tulostaa rivin
OK tai VIRHE, ja paluuarvo on 1, jos jokin tarkistus epäonnistui. Tarvitsee Pythonin Playwright-kirjaston.
Ympäristömuuttujat: CHROME = käytettävä selain, KUVAT = kansio kuvakaappauksille ja tallennetuille tiedostoille.
"""
import json, os, sys, tempfile
from playwright.sync_api import sync_playwright

juuri = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
html = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(juuri, 'sukukartta.html')
kuvat = os.environ.get('KUVAT') or os.path.join(tempfile.gettempdir(), 'sk_kuvat')
os.makedirs(kuvat, exist_ok=True)

# Keksitty suku: sama paikkamerkintä neljällä tapahtumalla, paikaton syntymä, tunnistamaton paikka,
# vihkiminen (kaksi henkilöä) ja kaksi samannimistä henkilöä ilman vuosia.
GED = """0 HEAD
1 SOUR Testi
1 GEDC
2 VERS 5.5.1
2 FORM LINEAGE-LINKED
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Aatu /Koetalo/
1 SEX M
1 BIRT
2 DATE 12 MAR 1850
2 PLAC Laitikkala, Pälkäne
1 DEAT
2 DATE 4 MAY 1920
2 PLAC Pälkäne
1 FAMS @F1@
0 @I2@ INDI
1 NAME Bertta /Koetalo/
1 SEX F
1 BIRT
2 DATE 1855
1 DEAT
2 DATE 1930
2 PLAC Laitikkala, Pälkäne
1 FAMS @F1@
0 @I3@ INDI
1 NAME Cecilia /Koetalo/
1 SEX F
1 BIRT
2 DATE 2 FEB 1880
2 PLAC Laitikkala, Pälkäne
1 RESI
2 DATE 1900
2 PLAC Korpitorppa
1 FAMC @F1@
0 @I4@ INDI
1 NAME Daavid /Koetalo/
1 SEX M
1 BIRT
2 DATE 3 MAR 1882
2 PLAC Laitikkala, Pälkäne
1 FAMC @F1@
0 @I5@ INDI
1 NAME Anna /Nimetön/
1 SEX F
1 DEAT
2 DATE 1900
0 @I6@ INDI
1 NAME Anna /Nimetön/
1 SEX F
1 DEAT
2 DATE 1900
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I4@
1 MARR
2 DATE 1 JUN 1878
2 PLAC Pälkäne
0 TRLR
"""
tyo = tempfile.mkdtemp(prefix='sk_tapkoord_')
ged, ged2 = os.path.join(tyo, 'koesuku.ged'), os.path.join(tyo, 'koesuku_kopio.ged')
for polku in (ged, ged2):
    with open(polku, 'w', encoding='utf-8') as fh: fh.write(GED)

virheet, tulos = [], []
def ok(nimi, ehto, lisa=''):
    tulos.append(bool(ehto))
    print(('OK     ' if ehto else 'VIRHE  ') + nimi + (('  ' + str(lisa)) if lisa != '' and not ehto else ''))

with sync_playwright() as p:
    args = ['--disable-gpu'] + (['--no-sandbox'] if hasattr(os, 'geteuid') and os.geteuid() == 0 else [])
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=args)
    pg = b.new_context(viewport={'width': 1500, 'height': 950}, accept_downloads=True).new_page()
    pg.on('console', lambda m: virheet.append(m.text) if m.type == 'error' and 'net::' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.on('pageerror', lambda e: virheet.append('PAGEERROR ' + str(e)))
    pg.on('dialog', lambda d: d.accept())
    valmis = 'typeof A !== "undefined" && typeof S !== "undefined"'

    def avaa(tiedosto, n):
        pg.set_input_files('#fileIn', tiedosto)
        pg.wait_for_function('S.lahteet.length === %d && document.querySelector("#busy").hidden' % n, timeout=60000)
    def henkilo(nimi):
        pg.evaluate('(nimi) => { const h = [...S.henkilot.values()].find(x => x.nimi === nimi); valitseHenkilo(h.id); }', nimi)
        pg.wait_for_timeout(200)
    def tap(nimi, tyyppi, lahde=0):
        return pg.evaluate('''([nimi, tyyppi, lahde]) => { const lid = S.lahteet[lahde].id; const h = [...S.kaikki.henkilot.values()].find(x => x.nimi === nimi && x.lahde === lid); const t = h.tap.find(x => x.tyyppi === tyyppi); const r = tRes(t);
            return { avain: t.avain, oma: !!t.oma, tila: r ? r.tila : null, lat: r && r.sijainti ? r.sijainti.lat : null, lon: r && r.sijainti ? r.sijainti.lon : null, styyppi: r && r.sijainti ? r.sijainti.tyyppi : null,
              selite: r && r.sijainti ? r.sijainti.selite || '' : '', nakyy: S.nakyvat.includes(t), vienti: r ? tapahtumaRivi(t).sijainti : '' }; }''', [nimi, tyyppi, lahde])
    def rivi(laji):
        return pg.locator('#hDetail table.evt tbody tr:not(.kedit)').filter(has_text=laji).first
    def avaa_ruutu(laji):
        rivi(laji).locator('[data-tkoord]').click(); pg.wait_for_timeout(200)
    def huomautus():
        return pg.locator('.kedit .sub').last.inner_text()

    pg.goto('file://' + html); pg.wait_for_function(valmis, timeout=60000)
    pg.evaluate('localStorage.clear()'); pg.reload(); pg.wait_for_function(valmis, timeout=60000)
    print('Sukukartta', pg.evaluate('document.querySelector("meta[name=version]").content'), '·', html)
    avaa(ged, 1)
    alku = pg.evaluate('laske()')

    print('\n--- Tapahtumien tunnisteet ---')
    ok('jokaisella tapahtumalla on tunniste', pg.evaluate('S.kaikki.tapahtumat.every(t => /^t[0-9a-f]{16}$/.test(t.avain))'))
    ok('tunnisteet ovat yksilölliset, myös samannimisillä henkilöillä ilman vuosia', pg.evaluate('new Set(S.kaikki.tapahtumat.map(t => t.avain)).size === S.kaikki.tapahtumat.length'))

    print('\n--- Koordinaatit yhdelle tapahtumalle ---')
    henkilo('Aatu Koetalo')
    ok('jokaisella tapahtumarivillä on painike Anna koordinaatit…', pg.locator('#hDetail [data-tkoord]').count() == pg.locator('#hDetail table.evt tbody tr:not(.kedit)').count())
    avaa_ruutu('Syntymä')
    ok('syöttöruutu aukeaa, ja Sijoita koordinaatteihin on aluksi pois käytöstä', pg.locator('#tKoordIn').is_visible() and pg.locator('#hDetail [data-tact="ok"]').is_disabled())
    ok('syöttöruutu kertoo, että paikkamerkintä on myös kolmella muulla tapahtumalla', '3 muulla tapahtumalla' in huomautus(), huomautus())
    pg.fill('#tKoordIn', 'abc'); pg.wait_for_timeout(100)
    ok('virheellinen syöte antaa virheilmoituksen', 'virhe' in pg.locator('#tKoordTulk').get_attribute('class') and pg.locator('#hDetail [data-tact="ok"]').is_disabled())
    pg.fill('#tKoordIn', '61.33000, 24.30000'); pg.fill('#tKoordSel', 'Koetalon torppa'); pg.wait_for_timeout(150)
    ok('tulkinta näyttää koordinaatit ja lähimmän maakirjakylän', '61,33000 24,30000' in pg.locator('#tKoordTulk').inner_text() and 'Lähin maakirjakylä' in pg.locator('#tKoordTulk').inner_text(), pg.locator('#tKoordTulk').inner_text())
    pg.screenshot(path=os.path.join(kuvat, 'tapkoord_1_syotto.png'))
    pg.click('#hDetail [data-tact="ok"]'); pg.wait_for_timeout(400)
    x = tap('Aatu Koetalo', 'synt')
    ok('tapahtuma on annetuissa koordinaateissa ja näkyy kartalla', x['oma'] and abs(x['lat'] - 61.33) < 1e-6 and abs(x['lon'] - 24.30) < 1e-6 and x['tila'] == 'kayttaja' and x['nakyy'], x)
    ok('syöttöruutu sulkeutuu, ja painike on Muuta koordinaatteja…', pg.locator('#tKoordIn').count() == 0 and rivi('Syntymä').locator('[data-tkoord]').inner_text() == 'Muuta koordinaatteja…')
    for nimi, laji in (('Cecilia Koetalo', 'synt'), ('Daavid Koetalo', 'synt'), ('Bertta Koetalo', 'kuol')):
        y = tap(nimi, laji); ok('saman paikkamerkinnän toinen tapahtuma pysyy kylässä: ' + nimi, not y['oma'] and y['styyppi'] == 'kyla', y)
    ok('kartalla on oma merkki, jonka nimi on selite', pg.evaluate('S.merkit.some(m => m.key === "u61.33000,24.30000" && m.tap.length === 1 && merkinNimi(m) === "Koetalon torppa")'))
    ok('tallennettavissa tiedostoissa sijainnin tarkkuus on tapahtuman omat koordinaatit', x['vienti'] == 'tapahtuman omat koordinaatit', x['vienti'])
    muisti = pg.evaluate('localStorage.getItem("sukukartta.omatTapahtumat")') or ''
    ok('selaimen muistiin ei tallennu nimeä eikä vuotta', 'Koetalon torppa' in muisti and 'aatu' not in muisti.lower() and 'koetalo ' not in muisti.lower() and '1850' not in muisti, muisti)

    print('\n--- Tapahtuma ilman paikkaa ---')
    henkilo('Bertta Koetalo')
    y0 = tap('Bertta Koetalo', 'synt'); ok('paikaton tapahtuma ei ole aluksi kartalla', y0['tila'] is None and not y0['nakyy'])
    avaa_ruutu('Syntymä')
    ok('syöttöruutu kertoo, ettei tapahtumalla ole lähteessä paikkaa', 'ei ole lähteessä paikkaa' in huomautus(), huomautus())
    pg.fill('#tKoordIn', 'N 6803000 E 356000'); pg.press('#tKoordIn', 'Enter'); pg.wait_for_timeout(400)
    y = tap('Bertta Koetalo', 'synt'); ok('paikaton tapahtuma tulee kartalle (ETRS-TM35FIN, Enter-näppäin)', y['oma'] and y['nakyy'] and 61.2 < y['lat'] < 61.5, y)
    ok('Ei paikkatietoa -laskuri pienenee yhdellä', pg.evaluate('laske().eiPaikkaa') == alku['eiPaikkaa'] - 1)

    print('\n--- Piste kartalta ja Paikat-välilehti ---')
    henkilo('Cecilia Koetalo')
    avaa_ruutu('Asuinpaikka'); pg.click('#hDetail [data-tact="piste"]'); pg.wait_for_timeout(300)
    ok('kartan vihje pyytää osoittamaan sijainnin tapahtumalle', 'Osoita sijainti tapahtumalle' in pg.locator('#mapHint').inner_text())
    bb = pg.locator('#map').bounding_box(); pg.mouse.click(bb['x'] + bb['width'] * 0.55, bb['y'] + bb['height'] * 0.5); pg.wait_for_timeout(400)
    y = tap('Cecilia Koetalo', 'asui'); ok('kartalta osoitettu piste tallentuu tapahtumalle', y['oma'] and y['nakyy'] and y['vienti'] == 'tapahtuman omat koordinaatit (kartalta osoitettu)', y)
    ok('tunnistamaton paikkamerkintä poistuu Ei tunnistettu -luettelosta', pg.evaluate('laske().paikat.ei') == alku['paikat']['ei'] - 1)
    pg.click('button[data-v="paikat"]'); pg.wait_for_timeout(200); pg.click('#pChips [data-pf="kaikki"]'); pg.wait_for_timeout(200)
    rivit = {e.locator('.pt').inner_text().strip(): e.locator('.pr').inner_text() for e in pg.locator('#pList li').all()}
    ok('paikkaluettelo kertoo tapahtumien omista koordinaateista', '1 tapahtumalla omat koordinaatit' in rivit.get('Laitikkala, Pälkäne', '') and 'omat koordinaatit' in rivit.get('Korpitorppa', ''), rivit)
    for e in pg.locator('#pList li').all():
        if e.locator('.pt').inner_text().strip() == 'Laitikkala, Pälkäne': e.locator('.prow').click(); break
    pg.wait_for_timeout(300)
    ok('paikkakortissa on huomautus tapahtuman omista koordinaateista', 'annettu Henkilöt-välilehdellä' in pg.locator('#pList li.sel .note').first.inner_text())
    pg.screenshot(path=os.path.join(kuvat, 'tapkoord_2_paikat.png'))
    pg.evaluate('''() => { const p = [...S.paikat.values()].find(x => x.paikka.teksti === 'Laitikkala, Pälkäne'); asetaPaatos(p, { tyyppi: 'koord', oma: 'syote', lat: 61.4, lon: 24.5, selite: 'koko merkintä' }); }'''); pg.wait_for_timeout(300)
    x, y = tap('Aatu Koetalo', 'synt'), tap('Daavid Koetalo', 'synt')
    ok('paikkamerkinnän omat koordinaatit eivät ohita tapahtuman koordinaatteja', abs(x['lat'] - 61.33) < 1e-6 and abs(y['lat'] - 61.4) < 1e-6, (x['lat'], y['lat']))
    pg.evaluate('''() => { const p = [...S.paikat.values()].find(x => x.paikka.teksti === 'Laitikkala, Pälkäne'); asetaPaatos(p, null); }'''); pg.wait_for_timeout(200)

    print('\n--- Paikkasanaston tiedosto ja pysyvyys ---')
    with pg.expect_download() as dl: pg.evaluate('vieSanasto()')
    sanasto = os.path.join(kuvat, 'tapkoord_sanasto.json'); dl.value.save_as(sanasto)
    teksti = open(sanasto, encoding='utf-8').read(); j = json.loads(teksti)
    ok('sanastotiedostossa on kolmen tapahtuman koordinaatit eikä yhtään nimeä', len(j.get('tapahtumat', {})) == 3 and not any(n in teksti for n in ('Aatu', 'Bertta', 'Cecilia', 'Koetalo ')))
    pg.reload(); pg.wait_for_function(valmis, timeout=60000); avaa(ged, 1)
    ok('koordinaatit ovat voimassa, kun tiedosto avataan uudelleen', pg.evaluate('S.kaikki.tapahtumat.filter(t => t.oma).length') == 3 and tap('Aatu Koetalo', 'synt')['selite'] == 'Koetalon torppa')
    ok('Tiedostot-välilehti kertoo tapahtumien koordinaattien määrän', '3 tapahtumalle on annettu omat koordinaatit' in pg.locator('#sanastoInfo').inner_text(), pg.locator('#sanastoInfo').inner_text())
    pg.click('#sanastoInfo [data-sanasto="tyhjenna"]'); pg.wait_for_timeout(300)
    ok('Tyhjennä poistaa myös tapahtumien koordinaatit', pg.evaluate('Object.keys(S.omat).length') == 0 and pg.evaluate('S.kaikki.tapahtumat.filter(t => t.oma).length') == 0)
    pg.set_input_files('#sanastoIn', sanasto); pg.wait_for_timeout(500)
    ok('sanastotiedostosta luettuna koordinaatit palaavat', pg.evaluate('S.kaikki.tapahtumat.filter(t => t.oma).length') == 3)

    print('\n--- Sama suku toisesta tiedostosta, muutos ja poisto ---')
    avaa(ged2, 2)
    a1, a2 = tap('Aatu Koetalo', 'synt', 0), tap('Aatu Koetalo', 'synt', 1)
    ok('sama tapahtuma toisessa tiedostossa saa samat koordinaatit', a1['avain'] == a2['avain'] and a2['oma'] and abs(a2['lat'] - 61.33) < 1e-6)
    henkilo('Aatu Koetalo'); avaa_ruutu('Syntymä')
    ok('syöttöruutu kertoo, että tapahtuma on avatuissa tiedostoissa kahdesti', '2 kertaa' in huomautus(), huomautus())
    ok('syöttöruudussa ovat aiempi syöte ja selite', pg.input_value('#tKoordIn') == '61.33000, 24.30000' and pg.input_value('#tKoordSel') == 'Koetalon torppa')
    pg.fill('#tKoordIn', '61°20′00″N 24°20′00″E'); pg.wait_for_timeout(100); pg.click('#hDetail [data-tact="ok"]'); pg.wait_for_timeout(300)
    x = tap('Aatu Koetalo', 'synt'); ok('koordinaatit voi muuttaa (asteet ja minuutit)', abs(x['lat'] - 61.333333) < 1e-5 and abs(x['lon'] - 24.333333) < 1e-5, (x['lat'], x['lon']))
    avaa_ruutu('Syntymä'); pg.click('#hDetail [data-tact="poista"]'); pg.wait_for_timeout(300)
    x = tap('Aatu Koetalo', 'synt'); ok('poiston jälkeen tapahtuma palaa paikkamerkinnän sijaintiin', not x['oma'] and x['styyppi'] == 'kyla' and pg.evaluate('Object.keys(S.omat).length') == 2)

    print('\n--- Kahden henkilön tapahtuma, kortti ja tallennus ---')
    pg.evaluate('asetaElavat(true)'); pg.wait_for_timeout(200); pg.evaluate('asetaElavat(false)'); pg.wait_for_timeout(200)
    pg.evaluate('poistaLahde(S.lahteet[1].id)'); pg.wait_for_timeout(300)
    henkilo('Aatu Koetalo'); avaa_ruutu('Vihkiminen')
    pg.fill('#tKoordIn', '61.3391, 24.2676'); pg.click('#hDetail [data-tact="ok"]'); pg.wait_for_timeout(300)
    henkilo('Bertta Koetalo')
    ok('vihkimisen koordinaatit näkyvät myös puolison tiedoissa', 'tapahtuman omat koordinaatit' in rivi('Vihkiminen').inner_text())
    rivi('Vihkiminen').locator('td').first.click(); pg.wait_for_timeout(300)
    ok('tapahtumarivin napsautus avaa paikan kortin', pg.locator('#card').is_visible() and 'Omat koordinaatit' in pg.locator('#card').inner_text())
    with pg.expect_download() as dl: pg.evaluate('vie("csvkaikki", { kysytty: true })')
    csv = os.path.join(kuvat, 'tapkoord_kaikki.csv'); dl.value.save_as(csv)
    rivit = [r for r in open(csv, encoding='utf-8-sig').read().splitlines() if 'tapahtuman omat koordinaatit' in r]
    ok('Kaikki tapahtumat -CSV:ssä on kolme tapahtumaa omilla koordinaateillaan', len(rivit) == 3, len(rivit))
    with pg.expect_download() as dl: pg.evaluate('vie("geojson", { kysytty: true })')
    gj = json.loads(open(dl.value.path(), encoding='utf-8').read())
    ok('GeoJSON-tiedostossa tapahtumat ovat omissa koordinaateissaan', sum(1 for f in gj['features'] if f['properties']['sijainti'].startswith('tapahtuman omat koordinaatit')) == 3)
    pg.screenshot(path=os.path.join(kuvat, 'tapkoord_3_lopuksi.png'))
    pg.click('#helpBtn'); pg.wait_for_timeout(200)
    ok('ohjeessa on kohta Tapahtuman omat koordinaatit', pg.evaluate('document.querySelector("#helpDlg").innerText.includes("Tapahtuman omat koordinaatit.")'))
    b.close()

ok('selaimen konsolissa ei ole virheitä', not virheet, virheet)
print('\n%d tarkistusta, %d virhettä. Kuvat ja tiedostot: %s' % (len(tulos), tulos.count(False), kuvat))
sys.exit(1 if tulos.count(False) else 0)
