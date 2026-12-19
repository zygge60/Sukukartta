"""Kokoaa Sukukartan Viabundus-aineiston: Pohjois-Euroopan kaupungit ja kylät 1350–1650.

Lähde: Holterman, B. ym., Viabundus map of premodern European transport and mobility, versio 2.1 (CC BY 4.0),
https://zenodo.org/records/25012263 (tiedostot nodes.csv ja alternativenames.csv).

Mukaan otetaan nimetyt solmut, jotka ovat asutuksia tai kaupunkeja. Suomen paikat jätetään pois, koska
Suomen kylät tunnistetaan Kansallisarkiston aineistosta. Jokaiselle paikalle päätellään nykyinen maa lähimmän
GeoNames-paikkakunnan perusteella (reverse_geocoder, toimii ilman verkkoa).

Käyttö: python3 viabundus_aineisto.py nodes.csv alternativenames.csv viabundus.json
"""
import csv, json, sys, re, collections, datetime
import reverse_geocoder as rg

NODES, ALT, ULOS = sys.argv[1:4]
csv.field_size_limit(10 ** 8)
N = list(csv.DictReader(open(NODES, encoding='utf-8-sig')))
A = list(csv.DictReader(open(ALT, encoding='utf-8-sig')))
alt = collections.defaultdict(list)
for a in A:
    n = (a['prefix'].strip() + ' ' + a['name'].strip()).strip() if a.get('prefix') else a['name'].strip()
    if n: alt[a['nodesid']].append(n)

valitut = []
for r in N:
    nimi = r['name'].strip()
    if not nimi or not (r['Is_Settlement'] == 'y' or r['Is_Town'] == 'y'): continue
    try: lat, lon = float(r['latitude']), float(r['longitude'])
    except ValueError: continue
    valitut.append((r, nimi, lat, lon))
maat = rg.search([(lat, lon) for _, _, lat, lon in valitut], mode=1)

mk, mi, rivit, ohi = [], {}, [], collections.Counter()
for (r, nimi, lat, lon), m in zip(valitut, maat):
    cc = m['cc']
    if cc in ('FI', 'AX'): ohi['FI'] += 1; continue   # Suomi ja Ahvenanmaa: Kansallisarkiston kylät
    if cc not in mi: mi[cc] = len(mk); mk.append(cc)
    kaup = r['Is_Town'] == 'y'
    alku = r['Town_From'] if kaup else r['Settlement_From']
    loppu = r['Town_To'] if kaup else r['Settlement_To']
    wd = (re.search(r'wd:(Q\d+)', r['links'] or '') or [None, None])[1]
    muut = []
    for x in [*(s.strip() for s in (r['alternativename'] or '').split(',')), *alt.get(r['id'], [])]:
        if x and x != nimi and x not in muut: muut.append(x)
    rivi = [int(r['id']), nimi, mi[cc], round(lat, 4), round(lon, 4), (1 if r['Is_Settlement'] == 'y' else 0) | (2 if kaup else 0),
            int(alku) if alku and alku.isdigit() else None, int(loppu) if loppu and loppu.isdigit() else None, wd]
    if muut: rivi.append('|'.join(muut))
    rivit.append(rivi)

out = {'meta': {'nimi': 'Viabundus 2.1: Holterman, B. ym., Viabundus map of premodern European transport and mobility', 'doi': 'https://zenodo.org/records/25012263',
                'lisenssi': 'CC BY 4.0', 'maa': 'nykyinen maa lähimmän GeoNames-paikkakunnan mukaan (reverse_geocoder)', 'rakennettu': datetime.date.today().isoformat(), 'paikkoja': len(rivit)},
       'mk': mk,
       'n': rivit}   # [id, nimi, maa-indeksi, lat, lon, liput (1 asutus, 2 kaupunki), alkuvuosi, loppuvuosi, Wikidata, muut nimet]
s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
open(ULOS, 'w', encoding='utf-8').write(s)
c = collections.Counter(mk[r[2]] for r in rivit)
print(f'paikkoja {len(rivit)} (kaupunkeja {sum(1 for r in rivit if r[5] & 2)}), pois Suomesta {ohi["FI"]}, koko {len(s.encode()) / 1024:.0f} kt')
print('maittain', dict(c.most_common()))
