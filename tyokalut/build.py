#!/usr/bin/env python3
"""Sukukartan rakennusskripti.

Lukee Kansallisarkiston kyläaineiston (Suomen kylät 1540-1940, CSV), tekee siitä tiiviin
JSON-datan pitäjähakemistoineen ja upottaa sen HTML-pohjaan yhdessä ohjelmakoodin
(logiikka.js) ja Leaflet-karttakirjaston kanssa. Tulos on yksi HTML-tiedosto, joka
toimii selaimessa ilman asennuksia.

Käyttö projektikansiossa (esim. C:\\gedcom-kartta):
    python tyokalut\\build.py                       (käyttää tiedostoa aineisto\\Suomen_kylat_v1.csv
                                                    tai versio1.1\\Suomen_kylat_v1.csv)
    python tyokalut\\build.py polku\\Suomen_kylat_v2.csv

Lisäksi luetaan tyokalut-kansiosta:
    pitajankartasto_astia.tsv  pitäjänkartaston karttaluettelo (Astia-linkit kylän korttiin)
    pitajat_alias.tsv          pitäjien rinnakkaisnimet (ruotsinkieliset ja vanhat nimet)
    kaupungit.tsv              kaupunkien keskipisteet (kaupungit eivät ole maakirjakyliä)
    kunnat_1939.tsv            luovutetun alueen 1900-luvulla perustetut kunnat kylineen (puuttuvat kyläaineistosta)
    maarekisteri_kylat.tsv     luovutetun Karjalan kylien kirjoitusasut ja kuntatiedot maarekisterin mukaan
    logiikka.js                ohjelman logiikka (jäsentimet, paikantunnistus)
    lib/pdfjs/                 pdf.js (Mozilla) PDF-tiedostojen tekstin lukemiseen
    pohja.html                 käyttöliittymä

ja aineisto-kansiosta Suomen ulkopuolisten paikkojen valmiiksi tiivistetyt aineistot (versiosta 0.17; jos
tiedosto puuttuu, ohjelma toimii ilman sitä):
    ruotsi.json      Ruotsin pitäjät ja kaupungit (Lantmäteriet) ja kylät (Riksarkivet, TORA), ks. ruotsi_aineisto.py
    viabundus.json   Pohjois-Euroopan kaupungit ja kylät 1350–1650 (Viabundus), ks. viabundus_aineisto.py
    kaupungit.json   Itämeren alueen nykyiset kaupungit ja Inkerin pitäjät (Wikidata)

Tuottaa projektikansioon:
    sukukartta.html   ohjelma
    index.html        sama ohjelma GitHub Pagesia varten

Vaatii vain Pythonin (3.8+) vakiokirjaston.
"""
import base64
import csv
import datetime as dt
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from pitajanimet import fold, first_names, keys_for  # noqa: E402

TEMPLATE = os.path.join(HERE, "pohja.html")
LOGIC = os.path.join(HERE, "logiikka.js")
LIBDIR = os.path.join(HERE, "lib")
# Kyläaineisto: julkaisussa kansiossa aineisto/, kehityskansiossa Suomen kylät -haun kansiossa versio1.1/
CSV_CANDIDATES = [os.path.join(ROOT, "aineisto", "Suomen_kylat_v1.csv"),
                  os.path.join(ROOT, "versio1.1", "Suomen_kylat_v1.csv")]
DEFAULT_CSV = next((p for p in CSV_CANDIDATES if os.path.exists(p)), CSV_CANDIDATES[0])
VERSION = "0.17"

VCOLS = ["v1550", "v1600", "v1650", "v1700", "v1750", "v1800",
         "v1850", "v1900", "v1950", "v2000", "v2023"]
LINK_PATTERNS = {
    "placeid": r"^https?://paikkatiedot\.fi/so/1000772/(\d+)$",
    "wikidata": r"^https?://www\.wikidata\.org/wiki/Q?(\d+)$",
    "ysopaikka": r"^https?://finto\.fi/yso-paikat/fi/page/(p\d+)$",
    "bebyggelsenamn": r"^https?://bebyggelsenamn\.sls\.fi/bebyggelsenamn/(.+)$",
    "heraldica": r"^https?://heraldica\.narc\.fi/toimija\.html\?id=(\d+)$",
    "df": r"^https?://df\.narc\.fi/place/(\d+)$",
}
ABBR_RE = re.compile(r"^(.+?) (ul|tl|hl|vpl|ol|ll|al|kl|ml)$")


def load_pitajankartasto(path):
    """Pitäjänkartaston luettelo (sama kuin Suomen kylät -haun versiossa 1.1)."""
    if not os.path.exists(path):
        return None
    maps, index = [], {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not line or line.startswith("#") or "\t" not in line:
                continue
            title, aid = line.rsplit("\t", 1)
            m = re.match(r"^(\d{4}) (\d{1,2})", title)
            if not m:
                continue
            base = m.group(1)
            if "-/-" in title:
                head = title.split("Ia.")[0] if "Ia." in title else title.split("-/-")[0]
                tail = title.split("-/-")[-1]
                var = re.match(r"^\s*-?\s*(_\d+)?", tail).group(1) or ""
                name = re.sub(r"^\s*-?\s*(?:_\d+)?\s*", "", tail).strip()
            else:
                mm = re.match(r"^([\d +]+?)(_\d+)?\s+([^\d+].*)$", title)
                head, var, name = (mm.group(1), mm.group(2) or "", mm.group(3)) if mm else (title, "", "")
            sheets, cur = [], base
            for part in head.strip().split("+"):
                part = part.strip()
                mm = re.match(r"^(\d{4}) (\d{1,2})", part)
                if mm:
                    cur = mm.group(1)
                    sheets.append("%s %02d" % (cur, int(mm.group(2))))
                else:
                    mm = re.match(r"^(\d{1,2})\b", part)
                    if mm:
                        sheets.append("%s %02d" % (cur, int(mm.group(1))))
            sheets = list(dict.fromkeys(sheets))
            label = "+".join(sheets[:1] + [s[5:] if s[:4] == sheets[0][:4] else s for s in sheets[1:]]) + var
            maps.append([name, label, int(aid)])
            for sh in sheets:
                index.setdefault(sh.replace(" ", ""), []).append(len(maps) - 1)
    return maps, index


def read_tsv(path):
    out = []
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not line.strip() or line.startswith("#"):
                continue
            out.append([c.strip() for c in line.split("\t")])
    return out


def css_with_inline_images(css):
    def repl(m):
        path = os.path.join(LIBDIR, "images", m.group(1))
        if not os.path.exists(path):
            return m.group(0)
        with open(path, "rb") as fh:
            return "url(data:image/png;base64,%s)" % base64.b64encode(fh.read()).decode("ascii")
    return re.sub(r"url\(images/([\w\-.]+)\)", repl, css)


def pdfjs_moduuli():
    """pdf.js (ES-moduuli) upotettavaksi: viimeinen export-lause korvataan globaalilla pdfjsLib-oliolla."""
    path = os.path.join(LIBDIR, "pdfjs", "pdf.min.mjs")
    if not os.path.exists(path):
        return None, None
    with open(path, encoding="utf-8") as fh:
        src = fh.read()
    i = src.rindex("export{")
    j = src.index("}", i)
    parts = []
    for item in src[i + 7:j].split(","):
        item = item.strip()
        if not item:
            continue
        if " as " in item:
            loc, exp = [x.strip() for x in item.split(" as ")]
        else:
            loc = exp = item
        parts.append("%s:%s" % (exp, loc))
    src = src[:i] + "globalThis.pdfjsLib={" + ",".join(parts) + "}" + src[j + 1:]
    with open(os.path.join(LIBDIR, "pdfjs", "pdf.worker.min.mjs"), encoding="utf-8") as fh:
        worker = fh.read()
    return src, worker


def nice_name(key, originals):
    if key in originals:
        return originals[key]
    m = ABBR_RE.match(key)
    if m:
        return nice_name(m.group(1), originals) + " " + m.group(2).capitalize() + "."
    # 'mikkelin pitäjä' -> 'Mikkelin pitäjä', 'koski' -> 'Koski'; yhdysnimet isolla (Ylä-Vieksi)
    return re.sub(r"(^|-)(\w)", lambda mm: mm.group(1) + mm.group(2).upper(), key)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    only_data = "--testidata" in sys.argv          # testit/aineisto.json Node-testejä varten
    csv_path = os.path.abspath(args[0]) if args else DEFAULT_CSV
    if not os.path.exists(csv_path):
        print(__doc__)
        sys.exit("Kyläaineistoa ei löydy: " + csv_path)
    report = []
    with open(csv_path, encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.DictReader(fh, delimiter=";"))
    report.append("Kyliä: %d" % len(rows))

    parishes, pidx = [""], {"": 0}

    def pid(v):
        v = v.strip()
        if v not in pidx:
            pidx[v] = len(parishes)
            parishes.append(v)
        return pidx[v]

    compact, no_coords = [], 0
    for r in rows:
        rid = int(r["id"])
        x = int(float(r["x"])) if r["x"].strip() else None
        y = int(float(r["y"])) if r["y"].strip() else None
        if x is None or y is None:
            no_coords += 1
            x = y = None
        links = {}
        for key, pat in LINK_PATTERNS.items():
            m = re.match(pat, r.get(key, "").strip())
            links[key] = m.group(1) if m else ""
        nimi, nimi2 = r["nimi"].strip(), r["nimi_2"].strip()
        compact.append([
            rid, x, y, nimi, "" if nimi2 == nimi else nimi2, r["nimi_muu"].strip(),
            int(r["start"]) if r["start"].strip() else None, int(r["end"]) if r["end"].strip() else None,
            [pid(r[c]) for c in VCOLS],
            r["rekisteritunnus"].strip(), pid(r["rekisterikunta2013"]), r["rekisterikyla2013"].strip(),
            links["placeid"], links["wikidata"], links["ysopaikka"], links["bebyggelsenamn"], links["heraldica"], links["df"],
            r["asutus1560luv"].strip(), int(r["maara"]) if r["maara"].strip() else 0,
        ])
    report.append("Ilman koordinaatteja: %d" % no_coords)

    # --- Pitäjähakemisto: jokaisesta pitäjämerkinnästä hakuavaimet (pitäjä, kappeli, pastoraatti) ---
    known, originals = set(), {}
    for v in parishes:
        for n in first_names(v):
            known.add(n)
        first = re.sub(r"\(.*?\)", "", v.split(",")[0]).replace("?", "").strip(" .")
        for alt in first.split("/"):
            alt = alt.strip()
            if alt and fold(alt) not in originals and not re.search(r"\b(kappeli|lääni|osa)\b", alt.lower()):
                originals[fold(alt).rstrip(".")] = alt
    keys, kidx, pvals = [], {}, []

    def kid(k):
        if k not in kidx:
            kidx[k] = len(keys)
            keys.append(k)
        return kidx[k]

    for v in parishes:
        lst = []
        for k, role in (keys_for(v, known) if v else []):
            k = k.replace(".", "").strip()
            lst.append([kid(k), role])
            m = ABBR_RE.match(k)
            if m:                                   # 'pyhäjärvi ul' -> myös 'pyhäjärvi' (heikompi)
                lst.append([kid(m.group(1)), 2])
        pvals.append(lst)
    # --- Luovutetun alueen 1900-luvulla perustetut kunnat: kunta lisätään kylälle yhdeksi pitäjäksi (ajankohta 1950) ---
    by_id = {int(r["id"]): r for r in rows}
    extra, extra_bad, extra_names = [], [], []
    for row in read_tsv(os.path.join(HERE, "kunnat_1939.tsv")):
        if len(row) < 2 or not row[1].isdigit():
            continue
        kunta, rid = row[0], int(row[1])
        r = by_id.get(rid)
        if r is None or (len(row) > 2 and row[2] and fold(row[2]) != fold(r["nimi"])):
            extra_bad.append("%s: %s %s" % (kunta, row[1], row[2] if len(row) > 2 else ""))
            continue
        k = fold(kunta)
        originals.setdefault(k, kunta)
        extra.append([rid, kid(k)])
        if kunta not in extra_names:
            extra_names.append(kunta)
    # --- Maarekisterin kirjoitusasut ja kuntatiedot luovutetun Karjalan kylille (maarekisteri_kylat.tsv) ---
    # Kirjoitusasu lisätään kylän rinnakkaisnimeksi; kunta lisätään pitäjäksi, jos sarakkeessa 5 on K (ajankohta 1950)
    # tai P (kylällä ei aineistossa pitäjää: ajankohdat 1850–1950). kunnat_1939.tsv:n viides sarake on samoin rinnakkaisnimi.
    reg_names, reg_links, reg_alias = 0, 0, {}
    def add_alias(rid, name):
        r = by_id[rid]
        known = {fold(x) for x in [r["nimi"], r["nimi_2"]] + r["nimi_muu"].split(";") if x.strip()}
        known |= {fold(re.sub(r"\s*\(.*?\)\s*|\s+\d+$", "", x)) for x in [r["nimi"], r["nimi_2"]] if x.strip()}
        if name and fold(name) not in known and name not in reg_alias.setdefault(rid, []):
            reg_alias[rid].append(name)
    for row in read_tsv(os.path.join(HERE, "kunnat_1939.tsv")):
        if len(row) >= 5 and row[1].isdigit() and int(row[1]) in by_id and fold(row[2]) == fold(by_id[int(row[1])]["nimi"]):
            add_alias(int(row[1]), row[4].strip())
    mk_path = os.path.join(HERE, "maarekisteri_kylat.tsv")
    for row in (read_tsv(mk_path) if os.path.exists(mk_path) else []):
        if len(row) < 4 or not row[1].isdigit():
            continue
        kunta, rid = row[0], int(row[1])
        r = by_id.get(rid)
        if r is None or fold(row[2]) != fold(r["nimi"]):
            extra_bad.append("%s: %s %s" % (kunta, row[1], row[2]))
            continue
        add_alias(rid, row[3].strip())
        flag = row[4].strip() if len(row) > 4 else ""
        k = fold(kunta)
        if flag in ("K", "P") and k in kidx:
            extra.append([rid, kid(k), 1 if flag == "K" else 2])
            reg_links += 1
    for c in compact:
        if c[0] in reg_alias:
            c[5] = "; ".join([x for x in [c[5]] if x] + reg_alias[c[0]])
            reg_names += len(reg_alias[c[0]])
    names = [nice_name(k, originals) for k in keys]
    report.append("Maarekisterin kirjoitusasuja lisätty: %d, kuntatietoja lisätty: %d" % (reg_names, reg_links))
    report.append("Pitäjä- ja kuntamerkintöjä: %d, hakuavaimia: %d" % (len(parishes) - 1, len(keys)))

    # --- Kaupungit ja rinnakkaisnimet ---
    towns = []
    for row in read_tsv(os.path.join(HERE, "kaupungit.tsv")):
        if len(row) >= 3:
            towns.append([row[0], float(row[1]), float(row[2])])
    town_keys = {fold(t[0]) for t in towns}
    aliases, bad = {}, []
    for row in read_tsv(os.path.join(HERE, "pitajat_alias.tsv")):
        if len(row) < 2:
            continue
        a, target = fold(row[0]).replace(".", ""), fold(row[1]).replace(".", "")
        if target in kidx or target in town_keys:
            aliases[a] = target
        else:
            bad.append("%s -> %s" % (row[0], row[1]))
    report.append("Kaupunkeja: %d, rinnakkaisnimiä: %d" % (len(towns), len(aliases)))
    if bad:
        report.append("Rinnakkaisnimet, joiden kohdetta ei löytynyt aineistosta (ohitettu): " + ", ".join(bad))
    report.append("Luovutetun alueen 1900-luvun kuntia: %d, kyliä niissä: %d" % (len(extra_names), sum(1 for e in extra if len(e) == 2)))
    if extra_bad:
        report.append("kunnat_1939.tsv / maarekisteri_kylat.tsv: kylää ei löytynyt tai nimi ei täsmää tunnisteeseen (ohitettu): " + "; ".join(extra_bad))

    pk = load_pitajankartasto(os.path.join(HERE, "pitajankartasto_astia.tsv"))
    built = dt.date.today()
    meta = {
        "lahde": "Kansallisarkisto: Suomen kylät 1540–1940, versio 1 (20.12.2023)",
        "doi": "https://doi.org/10.5281/zenodo.10408884",
        "lisenssi": "CC BY 4.0",
        "csv": os.path.basename(csv_path),
        "rakennettu": "%d.%d.%d" % (built.day, built.month, built.year),
        "rivit": len(rows),
        "versio": VERSION,
    }
    data = {"meta": meta, "p": parishes, "r": compact,
            "pa": {"k": keys, "n": names, "v": pvals}, "al": aliases, "kau": towns, "lk": extra}
    if pk:
        data["pk"] = {"m": pk[0], "k": pk[1]}
    data_js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    if only_data:
        path = os.path.join(ROOT, "testit", "aineisto.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(data_js)
        report.append("Kirjoitettu: %s" % path)
        print("\n".join(report))
        return

    with open(TEMPLATE, encoding="utf-8") as fh:
        html = fh.read()
    with open(LOGIC, encoding="utf-8") as fh:
        logic_js = fh.read()
    with open(os.path.join(LIBDIR, "leaflet.js"), encoding="utf-8") as fh:
        leaflet_js = fh.read()
    with open(os.path.join(LIBDIR, "leaflet.css"), encoding="utf-8") as fh:
        leaflet_css = css_with_inline_images(fh.read())
    pdfjs, pdfjs_worker = pdfjs_moduuli()
    if pdfjs is None:
        report.append("pdf.js puuttuu (tyokalut/lib/pdfjs) – PDF-tiedostojen luku ei ole käytössä")
        pdfjs, pdfjs_worker = "", ""
    # Suomen ulkopuolisten paikkojen aineistot (0.17). Puuttuva tiedosto ei estä rakentamista.
    ulko = []
    for ph, nimi in (("/*__DATA_RUOTSI__*/", "ruotsi.json"), ("/*__DATA_VIABUNDUS__*/", "viabundus.json"),
                     ("/*__DATA_KAUPUNGIT__*/", "kaupungit.json")):
        path = os.path.join(ROOT, "aineisto", nimi)
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                d = json.load(fh)
            ulko.append((ph, json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")))
            report.append("%s: %d riviä" % (nimi, len(d.get("n") or d.get("k") or [])))
        else:
            ulko.append((ph, "null"))
            report.append("%s puuttuu – nämä Suomen ulkopuoliset paikat jäävät kartalta" % nimi)
    for ph, val in (("/*__LEAFLET_CSS__*/", leaflet_css), ("/*__LEAFLET_JS__*/", leaflet_js),
                    ("/*__LOGIIKKA__*/", logic_js), ("/*__PDFJS__*/", pdfjs), ("/*__PDFJS_WORKER__*/", pdfjs_worker),
                    ("/*__DATA__*/", data_js), *ulko):
        if ph not in html:
            raise SystemExit("Pohjasta puuttuu paikka " + ph)
        html = html.replace(ph, val.replace("</script", "<\\/script"), 1)
    html = html.replace("__VERSIO__", VERSION)

    for name in ("sukukartta.html", "index.html"):
        path = os.path.join(ROOT, name)
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(html)
        report.append("Kirjoitettu: %s (%d kt)" % (path, os.path.getsize(path) // 1024))
    print("\n".join(report))


if __name__ == "__main__":
    main()
