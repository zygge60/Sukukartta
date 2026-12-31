#!/usr/bin/env python3
"""Poimii SQLite-tietokannasta pelkät paikkamerkinnät Sukukartan paikantunnistuksen testaamista varten.

Skripti ajetaan omalla koneella. Tietokanta avataan vain lukua varten, eikä sitä muuteta. Tuloksena on
kaksi tekstitiedostoa, joissa EI ole henkilöiden nimiä, päivämääriä eikä muita henkilötietoja:

    pasaset_paikat.tsv    erilaiset paikkamerkinnät: lähdesarake, merkintä, esiintymien määrä sekä
                          varhaisin ja myöhäisin tapahtumavuosi (vuosi vain, ei päivämäärää)
    pasaset_rakenne.txt   tietokannan rakenne: taulujen ja sarakkeiden nimet, rivimäärät ja sarakkeiden
                          tilastot (täytettyjen ja erilaisten arvojen määrä, keskipituus). Ei arvoja.

Käyttö projektikansiossa:
    python3 poimi_paikat.py                      (käyttää tiedostoa pasaset.db skriptin kansiossa)
    python3 poimi_paikat.py polku/kanta.db
    python3 poimi_paikat.py --vain-rakenne       (kirjoittaa vain rakennetiedoston)

Paikkasarakkeet tunnistetaan sarakkeen nimestä (paikka, place, pitäjä, kylä, kunta, seurakunta ...).
Jos tunnistus ei osu, sarakkeet voi antaa itse:
    --sarakkeet taulu.sarake[:pvmsarake],taulu.sarake2[:pvmsarake2]
    --yhdista taulu:talo+kyla+pitaja[:pvmsarake]   (osat yhdistetään muotoon "talo, kylä, pitäjä")

Vaatii vain Pythonin (3.8+) vakiokirjaston.
"""
import os
import re
import sqlite3
import sys
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_PITUUS = 150          # pidemmät arvot ovat vapaata tekstiä, eivät paikkamerkintöjä: jätetään pois

# Sarakkeen nimi viittaa paikkaan
PAIKKA_RE = re.compile(
    r"(paik|place|plac(?![a-z]*holder)|location|locality|sijain|pitaj|pitäj|parish|seurakun|srk|kunta|kunna|municip|"
    r"kyla|kylä|village|(?<![a-zåäö])talo(?![a-zåäö])|farm(?!er)|asuin|residence|kotip|domicile|socken|forsaml|församl|"
    r"kaupun|(?<![a-z])city(?![a-z])|town|laani|lääni|county|provin|maakun|country|(?<![a-zåäö])maa(?![a-zåäö])|valtio)", re.I)
# ...mutta ei tunniste, koordinaatti, laskuri tai tyyppikoodi
EI_PAIKKA_RE = re.compile(r"(_id$|^id$|id$|_ref$|_fk$|lat|lon|lng|koord|coord|count(?!r|y)|maara|määrä|lkm|tyyppi|type|koodi|code|"
                          r"tarkkuus|varmuus|status|url|link|lahde|lähde|source|huom|note|kommentti|replace|omist|owner|henk|person)", re.I)
# Taulun nimi on paikkataulun nimi (kaikki nimen osat paikkasanoja): sen nimisarake on paikkamerkintä.
# Muiden taulujen nimisarakkeita ei poimita, koska niissä voi olla henkilöiden nimiä.
PAIKKATAULU_SANAT = set("""paikat paikka paikkojen paikannimet paikannimi place places placename placenames plac location locations
    locality localities sijainti sijainnit pitajat pitäjät pitaja pitäjä parish parishes kylat kylät kyla kylä village villages
    kunnat kunta seurakunnat seurakunta tbl dim geo nimi nimet name names list lista luettelo uniikit unique distinct all kaikki
    raw cache geokoodatut geokoodaus geocoded geocode koordinaatit coords tunnistetut tunnistus""".split())


def on_paikkataulu(nimi):
    osat = [o for o in re.split(r"[_\W\d]+", nimi.lower()) if o]
    return bool(osat) and all(o in PAIKKATAULU_SANAT for o in osat) and any(PAIKKA_RE.search(o) for o in osat)
NIMI_RE = re.compile(r"^(nimi|name|title|otsikko|teksti|text|full_?name|koko_?nimi|label|selite|kuvaus|description|merkinta|merkintä|raw|alkuperainen|original)$", re.I)
# Päivämäärä- tai vuosisarake
PVM_RE = re.compile(r"(pvm|date|dat$|aika|vuosi|year|paiva|päivä|datum|syntynyt|kuollut|kastettu|vihitty|haudattu|born|died|"
                    r"^birth$|^death$|^synt$|^kuol$)", re.I)
EI_PVM_RE = re.compile(r"(creat|updat|modif|muokat|luotu|tallen|import|haettu|paivit|päivit|added|changed|timestamp)", re.I)
PAIKKA_SANAT = re.compile(r"(paikkakunta|paikka|paik|place|plac|location|locality|sijainti|pitaja|pitäjä|parish|seurakunta|srk|kunta|"
                          r"kyla|kylä|village|talo|farm|city|town)", re.I)
PVM_SANAT = re.compile(r"(pvm|date|dat$|aika|vuosi|year|paiva|päivä|datum)", re.I)


def yhteinen_alku(a, b):
    n = 0
    while n < min(len(a), len(b)) and a[n] == b[n]:
        n += 1
    return n
# Paikan osat erillisissä sarakkeissa: yhdistetään järjestyksessä tarkimmasta yleisimpään
OSAT = [("talo", re.compile(r"(talo|farm|house|torppa)", re.I)),
        ("kyla", re.compile(r"(kyla|kylä|village|by$)", re.I)),
        ("pitaja", re.compile(r"(pitaj|pitäj|parish|seurakun|srk|kunta|kunna|municip|socken|city|town|kaupun)", re.I)),
        ("laani", re.compile(r"(laani|lääni|county|provin|maakun|state|stae)", re.I)),
        ("maa", re.compile(r"(country|ctry|(?<![a-zåäö])maa(?![a-zåäö])|valtio)", re.I))]
OSA_SANAT = re.compile(r"(talo|farm|house|torppa|kylä|kyla|village|pitäjä|pitaja|parish|seurakunta|srk|kunta|municipality|socken|"
                       r"city|town|kaupunki|lääni|laani|county|province|maakunta|state|stae|country|ctry|maa|valtio)", re.I)
VUOSI_RE = re.compile(r"(?<!\d)(1[4-9]\d\d|20\d\d)(?!\d)")
SISAISET = re.compile(r"^(sqlite_|.*_(content|data|idx|docsize|config|segments|segdir|stat)$)")


def q(nimi):
    return '"' + nimi.replace('"', '""') + '"'


def vuosi(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return int(v) if 1400 <= v <= 2100 else None
    m = VUOSI_RE.search(str(v))
    return int(m.group(1)) if m else None


def kanta(s):
    return re.sub(r"[_\-\s]+", "", s.lower())


def pvm_sarake(paikka, pvmt):
    """Paikkasarakkeen päivämääräsarake: sama kantasana (syntymapaikka ~ syntymaaika) tai taulun ainoa."""
    if not pvmt:
        return None
    k = kanta(PAIKKA_SANAT.sub("", paikka))
    for d in pvmt:
        if kanta(PVM_SANAT.sub("", d)) == k:
            return d
    if k:
        for d in pvmt:
            kd = kanta(PVM_SANAT.sub("", d))
            if kd and (kd.startswith(k) or k.startswith(kd) or yhteinen_alku(kd, k) >= 4):
                return d
    return pvmt[0] if len(pvmt) == 1 else None


def siisti(v):
    if v is None or isinstance(v, (bytes, int, float)):
        return None
    s = re.sub(r"[ \t]+", " ", str(v)).strip()
    if not s or "\n" in s or "\r" in s or len(s) > MAX_PITUUS or "@" in s:
        return None
    if re.fullmatch(r"[\d\s.,;:/+\-]*", s):          # pelkkiä numeroita tai välimerkkejä
        return None
    return s


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    optiot = {}
    it = iter(sys.argv[1:])
    for a in it:
        if a in ("--sarakkeet", "--yhdista"):
            optiot.setdefault(a, []).append(next(it, ""))
            if optiot[a][-1] in args:
                args.remove(optiot[a][-1])
        elif a == "--vain-rakenne":
            optiot[a] = True
        elif a in ("-h", "--help"):
            print(__doc__)
            return
    polku = os.path.abspath(args[0]) if args else os.path.join(HERE, "pasaset.db")
    if not os.path.exists(polku):
        sys.exit("Tietokantaa ei löydy: " + polku)
    with open(polku, "rb") as fh:
        if fh.read(16) != b"SQLite format 3\x00":
            sys.exit("Tiedosto ei ole SQLite-tietokanta: " + polku + "\nKerro Claudelle, missä muodossa tietokanta on.")
    perus = os.path.splitext(os.path.basename(polku))[0]
    ulos_tsv = os.path.join(os.path.dirname(polku), perus + "_paikat.tsv")
    ulos_rak = os.path.join(os.path.dirname(polku), perus + "_rakenne.txt")

    con = sqlite3.connect("file:" + urllib.parse.quote(polku) + "?mode=ro", uri=True)      # vain luku
    con.text_factory = lambda b: b.decode("utf-8", "replace")
    cur = con.cursor()
    taulut = [(n, t) for n, t in cur.execute("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') ORDER BY name")
              if not SISAISET.match(n)]

    # ---------- Rakenne (ei arvoja) ----------
    rak, sarakkeet = [], {}
    rak.append("# Tietokannan rakenne: taulut, sarakkeet, rivimäärät ja sarakkeiden tilastot. Ei arvoja.")
    rak.append("# sarake | tyyppi | täytettyjä | erilaisia | keskipituus | pilkullisia % | numeroita sisältäviä % | tulkinta")
    for nimi, laji in taulut:
        try:
            cols = [(r[1], (r[2] or "").upper()) for r in cur.execute("PRAGMA table_info(%s)" % q(nimi))]
            n = cur.execute("SELECT COUNT(*) FROM %s" % q(nimi)).fetchone()[0]
        except sqlite3.Error as e:
            rak.append("\n[%s] (%s) – ei luettavissa: %s" % (nimi, laji, e))
            continue
        sarakkeet[nimi] = cols
        rak.append("\n[%s] (%s), rivejä %d" % (nimi, "näkymä" if laji == "view" else "taulu", n))
        for c, typ in cols:
            tulk = []
            if PAIKKA_RE.search(c) and not EI_PAIKKA_RE.search(c):
                tulk.append("paikka?")
            if on_paikkataulu(nimi) and NIMI_RE.match(c):
                tulk.append("paikkataulun nimi?")
            if PVM_RE.search(c):
                tulk.append("pvm?")
            try:
                if n and n <= 5_000_000:
                    t, d, pit, pilk, num = cur.execute(
                        "SELECT COUNT(x), COUNT(DISTINCT x), AVG(LENGTH(x)), "
                        "SUM(CASE WHEN typeof(x)='text' AND x LIKE '%%,%%' THEN 1 ELSE 0 END), "
                        "SUM(CASE WHEN typeof(x)='text' AND x GLOB '*[0-9]*' THEN 1 ELSE 0 END) "
                        "FROM (SELECT %s AS x FROM %s WHERE %s IS NOT NULL AND %s <> '')" % (q(c), q(nimi), q(c), q(c))).fetchone()
                    rak.append("  %s | %s | %d | %d | %.0f | %.0f | %.0f | %s" % (
                        c, typ or "-", t, d, pit or 0, 100.0 * (pilk or 0) / t if t else 0, 100.0 * (num or 0) / t if t else 0, ", ".join(tulk)))
                else:
                    rak.append("  %s | %s | - | - | - | - | - | %s" % (c, typ or "-", ", ".join(tulk)))
            except sqlite3.Error:
                rak.append("  %s | %s | (ei tilastoa) | %s" % (c, typ or "-", ", ".join(tulk)))
    try:
        rak.append("\n# Viiteavaimet")
        for nimi, _ in taulut:
            for r in cur.execute("PRAGMA foreign_key_list(%s)" % q(nimi)):
                rak.append("  %s.%s -> %s.%s" % (nimi, r[3], r[2], r[4]))
    except sqlite3.Error:
        pass
    with open(ulos_rak, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(rak) + "\n")
    print("Kirjoitettu: %s (taulujen ja sarakkeiden nimet ja tilastot, ei arvoja)" % ulos_rak)
    if optiot.get("--vain-rakenne"):
        return

    # ---------- Poimittavat sarakkeet ----------
    poiminnat = []        # (lähdenimi, taulu, [paikkasarakkeet], pvmsarake tai None)
    if optiot.get("--sarakkeet") or optiot.get("--yhdista"):
        for arvo in optiot.get("--sarakkeet", []):
            for pala in [p for p in arvo.split(",") if p.strip()]:
                ts, _, pv = pala.strip().partition(":")
                t, _, s = ts.partition(".")
                poiminnat.append(("%s.%s" % (t, s), t, [s], pv or None))
        for arvo in optiot.get("--yhdista", []):
            t, _, loput = arvo.partition(":")
            ss, _, pv = loput.partition(":")
            poiminnat.append(("%s:%s" % (t, ss), t, [x for x in ss.split("+") if x], pv or None))
    else:
        for nimi, cols in sarakkeet.items():
            pvmt = [c for c, _ in cols if PVM_RE.search(c) and not PAIKKA_RE.search(c) and not EI_PVM_RE.search(c)]
            tekstit = [c for c, typ in cols if not re.search(r"INT|REAL|NUM|FLOA|DOUB|BLOB|BOOL", typ)]
            paikat = [c for c in tekstit if PAIKKA_RE.search(c) and not EI_PAIKKA_RE.search(c)]
            if on_paikkataulu(nimi):
                paikat += [c for c in tekstit if NIMI_RE.match(c) and c not in paikat]
            for c in paikat:
                poiminnat.append(("%s.%s" % (nimi, c), nimi, [c], pvm_sarake(c, pvmt)))
            # Paikan osat erillisissä sarakkeissa (kylä + pitäjä ...): yhdistelmä samalta riviltä
            ryhmat = {}
            for c in paikat:
                for osa, rx in OSAT:
                    if rx.search(c):
                        ryhmat.setdefault(kanta(OSA_SANAT.sub("", c)), {}).setdefault(osa, c)
                        break
            for k, osat in ryhmat.items():
                if len(osat) >= 2:
                    js = [osat[o] for o, _ in OSAT if o in osat]
                    poiminnat.append(("%s:%s" % (nimi, "+".join(js)), nimi, js, pvm_sarake(js[0], pvmt) or pvm_sarake(k, pvmt)))

    # ---------- Poiminta ----------
    tulos, yhteenveto, hylatty = [], [], 0
    for lahde, t, ss, pv in poiminnat:
        try:
            sel = ", ".join(q(s) for s in ss) + (", " + q(pv) if pv else "")
            rivit = cur.execute("SELECT %s FROM %s" % (sel, q(t)))
            laskuri = {}
            for r in rivit:
                osat = [siisti(v) for v in r[:len(ss)]]
                if len(ss) == 1:
                    raaka = r[0]
                    if raaka is None or raaka == "":
                        continue
                    if osat[0] is None:
                        hylatty += 1
                        continue
                    arvo = osat[0]
                else:
                    osat = [o for o in osat if o]
                    if len(osat) < 2:
                        continue
                    arvo = ", ".join(osat)
                    if len(arvo) > MAX_PITUUS:
                        hylatty += 1
                        continue
                y = vuosi(r[len(ss)]) if pv else None
                e = laskuri.get(arvo)
                if e is None:
                    laskuri[arvo] = [1, y, y]
                else:
                    e[0] += 1
                    if y is not None:
                        e[1] = y if e[1] is None else min(e[1], y)
                        e[2] = y if e[2] is None else max(e[2], y)
        except sqlite3.Error as e:
            yhteenveto.append("  %-45s ei luettavissa: %s" % (lahde, e))
            continue
        if not laskuri:
            continue
        yhteenveto.append("  %-45s %7d erilaista merkintää, %8d esiintymää%s" % (
            lahde, len(laskuri), sum(v[0] for v in laskuri.values()), ", vuosi sarakkeesta " + pv if pv else ""))
        yleisimmat = sorted(laskuri.items(), key=lambda kv: (-kv[1][0], kv[0]))[:3]
        yhteenveto.append("      esim. " + " | ".join(a for a, _ in yleisimmat))
        for arvo, (n, y1, y2) in sorted(laskuri.items(), key=lambda kv: (-kv[1][0], kv[0])):
            tulos.append("%s\t%s\t%d\t%s\t%s" % (lahde, arvo.replace("\t", " "), n, y1 if y1 is not None else "", y2 if y2 is not None else ""))
    with open(ulos_tsv, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("lahde\tpaikka\tn\tvuosi_min\tvuosi_max\n" + "\n".join(tulos) + ("\n" if tulos else ""))
    print("Kirjoitettu: %s (%d riviä)" % (ulos_tsv, len(tulos)))
    print("\nPoimitut sarakkeet:" if yhteenveto else "\nPaikkasarakkeita ei tunnistettu sarakkeiden nimistä. Anna Claudelle rakennetiedosto.")
    print("\n".join(yhteenveto))
    if hylatty:
        print("\nOhitettu %d arvoa, jotka eivät näytä paikkamerkinnöiltä (yli %d merkkiä, rivinvaihto, @ tai pelkkiä numeroita)." % (hylatty, MAX_PITUUS))
    print("\nTiedostoissa ei ole henkilöiden nimiä eikä päivämääriä. Voit avata ne tekstieditorissa ja tarkistaa sisällön,"
          "\nennen kuin kerrot Claudelle, että ne ovat valmiit.")


if __name__ == "__main__":
    main()
