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
