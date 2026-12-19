# Kyläaineisto

`Suomen_kylat_v1.csv` on Kansallisarkiston julkaisema aineisto, jonka pohjalta ohjelma rakennetaan (`python tyokalut/build.py`). Valmiissa ohjelmassa (`index.html`, `sukukartta.html`) aineisto on jo mukana, joten tätä tiedostoa tarvitaan vain ohjelman rakentamiseen.

- **Aineisto:** Kansallisarkisto (2023). *Suomen kylät 1540–1940*, versio 1, julkaistu 20.12.2023. Zenodo. https://doi.org/10.5281/zenodo.10408884
- **Lisenssi:** Creative Commons Nimeä 4.0 Kansainvälinen (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/deed.fi
- **Muutokset:** tiedosto on sellaisenaan. Rakennusskripti tiivistää siitä ohjelmaan pitäjähakemiston ja kylien nimimuodot, pitäjät ja koordinaatit.

Aineiston kuvaus (PDF) ja mahdolliset uudemmat versiot löytyvät Zenodosta. Uudemman version voi antaa rakennusskriptille: `python tyokalut/build.py polku/Suomen_kylat_v2.csv`.

# Viipurin läänin maarekisterien kylät

Kaksi taulukkoa, joihin on koottu Viipurin läänin luovutettujen ja osittain luovutettujen kuntien rekisterikylät maarekisterien sisällysluetteloista. Niistä on koottu ohjelman taulukot `tyokalut/kunnat_1939.tsv` ja `tyokalut/maarekisteri_kylat.tsv`; ohjelma tai rakennusskripti ei lue näitä tiedostoja suoraan.

- **Lähde:** Kansallisarkisto, Viipurin läänin maanmittauskonttorin maanmittausarkisto, Maarekisterit (148 nidettä), https://digihakemisto.net/aineisto/773557464. Kylät on luettu 10.12.2026 niteiden ensimmäisten kuvien sisällysluetteloista (sarake Kylä). Talojen nimiä ei ole litteroitu.
- **`Viipurin_laanin_maarekisterit_niteet.tsv`:** yksi rivi nidettä kohti (148 nidettä): niteen numero ja nimi, Digihakemiston tunniste, sisällysluettelon kylät luettelon järjestyksessä sekä luetut kuvat ja huomautukset (jatko-osat, jakokunnat, vesialueet, lisämerkinnät).
- **`Viipurin_laanin_maarekisterit_kylat.tsv`:** yksi rivi kunnan ja kylän paria kohti (46 kuntaa, 1 174 paria) yhdistettynä kyläaineistoon. Sarake *luovutusmerkintä* kertoo, jos sisällysluetteloon on merkitty kylän jääneen kokonaan tai osittain Suomen puolelle ja mihin kuntaan se siirrettiin (Jääski, Korpiselkä, Säkkijärvi, Vahviala).
- **Yhdistäminen kyläaineistoon:** kylä on haettu nimellä (myös rinnakkaisnimet) ja valittu kunnan muita kyliä lähin enintään 40 km päästä. 1 111 kylää löytyi, 63 ei löytynyt tällä nimellä. Yhdistäminen on koneellinen: huomautus kertoo, jos nimi on eri muodossa, samannimisiä oli useita tai kylä on kaukana kunnan muista kylistä.
- **Niteet ilman sisällysluetteloa:** 15 niteen alussa ei ole kylien sisällysluetteloa: Korpiselkä II ja IV, vesirekisterit ja vesijätöt (81, 87, 111, 142), irtoarkit (112) ja kaikki kahdeksan Terijoen nidettä (113–120). Terijoki puuttuu siksi kylätaulukosta. Sarjasta puuttuvat niteet Muolaa IV ja Korpiselkä III; Korpiselän koko luettelo on niteessä I.
- **Tarkkuus:** nimet on luettu kuvista käsialasta. Lukemat on verrattu Digihakemiston nidekuvauksiin ja poikkeamat tarkistettu suurennoksesta; Kivennapa IV:n 16 kylää ovat vain kuvista, koska kuvauksessa niitä ei ole. Kunnan nimi on päätelty niteen nimestä (Sortavala = Sortavalan mlk, Viipuri = Viipurin mlk, Koivisto = Koiviston mlk, Käkisalmi = Käkisalmen mlk).

# Suomen ulkopuolisten paikkojen aineistot (versiosta 0.17)

Kolme tiivistettyä JSON-tiedostoa, jotka rakennusskripti (`tyokalut/build.py`) liittää ohjelmaan. Valmiissa ohjelmassa ne ovat jo mukana. Jos tiedosto puuttuu, ohjelma rakennetaan ilman sitä, eikä kyseisen aineiston paikkoja sijoiteta kartalle.

## `ruotsi.json` – Ruotsin pitäjät ja kylät

- **Pitäjät ja kaupungit:** Lantmäteriet, *Geoshapes för socknar i Sverige*, versio 1.2. Zenodo. https://doi.org/10.5281/zenodo.15021532 · Lisenssi CC0 1.0. Tiedosto `socken-lantmateriet.geojson`.
- **Kylät:** Riksarkivet (Karsvall, O. ym.), *Nationalutgåva av de äldre geometriska kartorna 1630–1655*, taulukko `Basic_settlement_unit_v1.0.csv` (TORA-tunnisteet). Zenodo. https://doi.org/10.5281/zenodo.15121019 · Lisenssi CC BY 4.0.
- **Muutokset:** skripti `tyokalut/ruotsi_aineisto.py` laskee jokaiselle pitäjälle keskipisteen (polygonin sisällä oleva piste), nimet ja läänit sekä selvittää, minkä pitäjän rajojen sisään kukin kylä osuu. Tuloksena 2 473 pitäjää tai kaupunkia ja 11 904 kylää. Koordinaatit on pyöristetty noin metrin tarkkuuteen.

```
python tyokalut/ruotsi_aineisto.py socken-lantmateriet.geojson Basic_settlement_unit_v1.0.csv aineisto/ruotsi.json
```

## `viabundus.json` – muiden maiden kaupungit ja kylät

- **Aineisto:** Holterman, B. ym., *Viabundus. Map of premodern European transport and mobility*, versio 2.1. Zenodo. https://zenodo.org/records/25012263 · Lisenssi CC BY 4.0. Tiedostot `nodes.csv` ja `alternativenames.csv`.
- **Muutokset:** skripti `tyokalut/viabundus_aineisto.py` poimii paikkojen nimet, rinnakkaisnimet, koordinaatit, lajin (kaupunki, kylä, tulli, satama …) ja Viabunduksen tunnisteen. Jokaiselle paikalle on lisätty nykyinen maakoodi lähimmän GeoNames-paikkakunnan mukaan (reverse_geocoder-kirjasto). Suomen ja Ahvenanmaan paikat on jätetty pois, koska Suomen paikat haetaan Kansallisarkiston kyläaineistosta. Tuloksena 6 734 paikkaa, joista 1 540 kaupunkia.

```
python tyokalut/viabundus_aineisto.py nodes.csv alternativenames.csv aineisto/viabundus.json
```

## `kaupungit.json` – Itämeren alueen kaupungit ja Inkerin pitäjät

- **Aineisto:** Wikidata (https://www.wikidata.org/), haettu SPARQL-kyselyillä 19.12.2026. Lisenssi CC0 1.0.
- **Rajaus:** kaupungit ja taajamat, joita ei ole Viabundus-aineistossa: Venäjän luoteisosa, Kaliningrad, Tver ja Moskova (vähintään 20 000 asukasta), Viro (2 000), Latvia (5 000), Liettua (15 000), Puola (50 000), Saksa (100 000), Tanska (15 000) ja Norja (15 000). Mukana ovat Wikidatan tunniste, nimi, maakoodi, koordinaatit, asukasluku ja muut nimet (suomeksi, ruotsiksi, englanniksi, saksaksi, venäjäksi ja paikalliset nimet). 220 kaupunkia.
- **Inkerin pitäjät:** 28 Inkerin luterilaisen pitäjän kirkonkylää tai kirkkoa (rivin viimeinen kenttä `inkeri`). Soikkolan sijainti on Soikinan niemimaan keskikohta (likimääräinen). Venjoen, Inkeren ja Väärnojan kirkonkyliä ei löytynyt.
