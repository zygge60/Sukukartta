"""Kokoaa Sukukartan Ruotsi-aineiston kahdesta avoimesta lähteestä:

  * Lantmäteriet: Geoshapes för socknar i Sverige v1.2 (CC0), https://doi.org/10.5281/zenodo.15021532
      -> pitäjät ja kaupungit (keskipiste, tyyppi)
  * Riksarkivet: Nationalutgåva av de äldre geometriska kartorna 1630–1655, Basic_settlement_unit_v1.0.csv
      (CC BY 4.0), https://doi.org/10.5281/zenodo.15121019 -> kylät ja tilat (TORA-tunniste, koordinaatit)

Kylä liitetään Lantmäteriet-pitäjään sijaintinsa perusteella (piste monikulmion sisällä).
Pitäjän maakunta (landskap) päätellään sen sisällä olevien TORA-kylien maakunnasta.

Käyttö: python3 ruotsi_aineisto.py socken-lantmateriet.geojson Basic_settlement_unit_v1.0.csv ruotsi.json
"""
import csv, json, sys, collections, datetime
from shapely.geometry import shape, Point
from shapely.ops import unary_union
from shapely import STRtree

GEO, KYLAT, ULOS = sys.argv[1:4]

# --- Pitäjät ja kaupungit ---
g = json.load(open(GEO, encoding='utf-8'))
osat = collections.defaultdict(list); tiedot = {}
for f in g['features']:
    p = f['properties']; k = p['sockenstadkod']
    osat[k].append(shape(f['geometry']))
    tiedot.setdefault(k, (p['sockenstadnamn'].strip(), int(p['sockenstadtyp'])))
koodit = sorted(osat, key=lambda k: (tiedot[k][0], k))
geomit = [unary_union(osat[k]) for k in koodit]
pit = []
for k, geom in zip(koodit, geomit):
    c = geom.centroid
    if not geom.contains(c): c = geom.representative_point()
    nimi, typ = tiedot[k]
    pit.append([k, nimi, typ, round(c.y, 4), round(c.x, 4)])
puu = STRtree(geomit)

# --- Kylät ---
R = list(csv.DictReader(open(KYLAT, encoding='utf-8-sig'), delimiter=';'))
TARK = {'high': 0, 'middle': 1, 'low': 2}
kylat, ulkona = [], 0
maak = collections.defaultdict(collections.Counter)
toraPit = []; tpi = {}
for r in R:
    if not r['tora_wgs84_lat'] or r['tora_coordinate_accuracy'] not in TARK: continue
    lat, lon = float(r['tora_wgs84_lat']), float(r['tora_wgs84_long'])
    pt = Point(lon, lat)
    ehd = [int(i) for i in puu.query(pt) if geomit[i].covers(pt)]
    if not ehd:
        i = int(puu.nearest(pt))
        ehd = [i] if geomit[i].distance(pt) < 0.03 else []   # n. 2–3 km
    li = ehd[0] if ehd else -1
    if li < 0: ulkona += 1
    else: maak[li][r['tora_province'].strip()] += 1
    tp = r['parish'].strip()
    if tp not in tpi: tpi[tp] = len(toraPit); toraPit.append(tp)
    alt = [a.strip() for a in r['tora_altLabel'].split(',') if a.strip()]
    rivi = [int(r['toraid']), r['tora_prefLabel'].strip(), li, round(lat, 4), round(lon, 4), TARK[r['tora_coordinate_accuracy']], tpi[tp]]
    if alt: rivi.append('|'.join(alt))
    kylat.append(rivi)

maakunnat = sorted({m for c in maak.values() for m in c if m})
mi = {m: i for i, m in enumerate(maakunnat)}
for i, p in enumerate(pit):
    c = maak.get(i)
    p.append(mi[c.most_common(1)[0][0]] if c and c.most_common(1)[0][0] else -1)

out = {
    'meta': {
        'lahteet': [
            {'nimi': 'Lantmäteriet: Geoshapes för socknar i Sverige, v1.2', 'doi': 'https://doi.org/10.5281/zenodo.15021532', 'lisenssi': 'CC0 1.0'},
            {'nimi': 'Riksarkivet (Karsvall, O. ym.): Nationalutgåva av de äldre geometriska kartorna 1630–1655, Basic_settlement_unit v1.0 (TORA)',
             'doi': 'https://doi.org/10.5281/zenodo.15121019', 'lisenssi': 'CC BY 4.0'}],
        'rakennettu': datetime.date.today().isoformat(), 'pitajia': len(pit), 'kylia': len(kylat)},
    'mk': maakunnat, 'tp': toraPit,
    'p': pit,   # [koodi, nimi, tyyppi (1 socken, 2 stad), lat, lon, maakunta-indeksi]
    'k': kylat, # [TORA-id, nimi, pitäjä-indeksi, lat, lon, tarkkuus (0 korkea, 1 keski, 2 matala), TORA-pitäjä-indeksi, muut nimet]
}
s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
open(ULOS, 'w', encoding='utf-8').write(s)
print(f'pitäjiä {len(pit)}, kyliä {len(kylat)} (pitäjän ulkopuolella {ulkona}), maakuntia {len(maakunnat)}, koko {len(s.encode()) / 1024:.0f} kt')
