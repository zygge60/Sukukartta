# Kyläaineisto

`Suomen_kylat_v1.csv` on Kansallisarkiston julkaisema aineisto, jonka pohjalta ohjelma rakennetaan (`python tyokalut/build.py`). Valmiissa ohjelmassa (`index.html`, `sukukartta.html`) aineisto on jo mukana, joten tätä tiedostoa tarvitaan vain ohjelman rakentamiseen.

- **Aineisto:** Kansallisarkisto (2023). *Suomen kylät 1540–1940*, versio 1, julkaistu 20.12.2023. Zenodo. https://doi.org/10.5281/zenodo.10408884
- **Lisenssi:** Creative Commons Nimeä 4.0 Kansainvälinen (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/deed.fi
- **Muutokset:** tiedosto on sellaisenaan. Rakennusskripti tiivistää siitä ohjelmaan pitäjähakemiston ja kylien nimimuodot, pitäjät ja koordinaatit.

Aineiston kuvaus (PDF) ja mahdolliset uudemmat versiot löytyvät Zenodosta. Uudemman version voi antaa rakennusskriptille: `python tyokalut/build.py polku/Suomen_kylat_v2.csv`.
