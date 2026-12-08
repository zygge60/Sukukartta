"""Pitäjä- ja kuntamerkintöjen pilkkominen hakuavaimiksi (käytetään build.py:ssä).

Kyläaineiston pitäjäsarakkeissa on yhdistelmiä, esim.
  'Hollola, Nastolan kappeli'  -> hollola, nastola
  'Asikkala (Hollolan yl. kihlak. Kym. l.), Hollolan pastoraatti' -> asikkala, hollola
  'Uusikylä/Orimattila, Lapinjärven Artjärven kappeli' -> uusikylä, orimattila, artjärvi, lapinjärvi
Genetiivimuodot (Nastolan, Artjärven) muutetaan perusmuotoon vertaamalla aineistossa
esiintyviin pitäjien perusmuotoisiin nimiin.
"""
import re
import unicodedata

def fold(s):
    return unicodedata.normalize('NFC', (s or '').lower()).strip()

# Jälkiliitteet, jotka kertovat hallintoyksikön tyypin (genetiivin jälkeen)
UNIT_WORDS = (r'(tehdasseurakunta|saariseurakunta|maaseurakunta|seurakunta|saarnahuonekunta|neljänneskunta|korpikunta|'
              r'maalaiskunta|verokunta|kappeli|pastoraatti|lääni|kauppala|kunta|pitäjä|osa|alue)')
NOMINATIVE_UNITS = ('pitäjä', 'maalaiskunta', 'kunta', 'kauppala', 'maaseurakunta', 'neljänneskunta', 'korpikunta')

GEN_RULES = [  # (genetiivin loppu, perusmuodon loppu)
    ('joen', 'joki'), ('järven', 'järvi'), ('lahden', 'lahti'), ('niemen', 'niemi'), ('mäen', 'mäki'),
    ('veden', 'vesi'), ('kosken', 'koski'), ('salmen', 'salmi'), ('saaren', 'saari'), ('lammin', 'lampi'),
    ('rannan', 'ranta'), ('kankaan', 'kangas'), ('virran', 'virta'), ('kylän', 'kylä'), ('isten', 'inen'),
    ('nnön', 'ntö'), ('nnon', 'nto'), ('llan', 'lta'), ('rran', 'rta'), ('ngin', 'nki'), ('ngan', 'nka'),
    ('ksen', 's'),
]
# Yleiset säännöt: tuottavat ehdokkaita, joita verrataan aineiston tunnettuihin nimiin
GEN_GENERIC = [
    ('nnin', 'nti'), ('tin', 'tti'), ('pin', 'ppi'), ('kin', 'kki'), ('kan', 'kka'), ('kän', 'kkä'), ('tan', 'tta'),
    ('pan', 'ppa'), ('don', 'to'), ('dan', 'ta'), ('dän', 'tä'), ('een', 'e'), ('en', 'i'), ('in', 'i'), ('in', ''), ('n', ''),
]

def gen_candidates(w):
    """Palauttaa (erityissääntöjen ehdokkaat, yleiset ehdokkaat)."""
    w = fold(w)
    if w.startswith('uuden') and len(w) > 7:          # Uudenkaupungin -> Uusikaupunki
        sp, gp = gen_candidates(w[5:])
        return ['uusi' + x for x in sp], ['uusi' + x for x in gp]
    if not w.endswith('n'):
        return [], [w]
    spec = [w[:-len(a)] + b for a, b in GEN_RULES if w.endswith(a)]
    gen = [w[:-len(a)] + b for a, b in GEN_GENERIC if w.endswith(a)]
    return list(dict.fromkeys(spec)), list(dict.fromkeys(gen))

def to_nominative(w, known, abbr=None):
    """Genetiivi -> perusmuoto. Ensisijaisesti aineistossa esiintyvä nimi."""
    spec, gen = gen_candidates(w)
    for x in spec + gen:
        if abbr and (x + ' ' + abbr) in known:
            return x + ' ' + abbr
        if x in known:
            return x
    if spec:
        return spec[0]
    w = fold(w)
    # pisin yhteinen alku tunnettuihin nimiin (vain lähes koko sanan mittainen)
    best, bl = None, 0
    for k in known:
        n = 0
        for a, b in zip(w, k):
            if a != b: break
            n += 1
        if n >= max(4, len(k) - 2, len(w) - 3) and n > bl:
            best, bl = k, n
    return best or (gen[-1] if gen else w)

def clean_part(p):
    p = re.sub(r'\(.*?\)', ' ', p)          # sulkeissa olevat tarkennukset
    p = p.replace('?', ' ')
    p = re.sub(r'\s+', ' ', p).strip(' .')
    return p

def first_names(value):
    """Merkinnän ensimmäiset (perusmuotoiset) pitäjänimet, perusmuotojen sanaston rakentamiseen."""
    v = clean_part(value.split(',')[0])
    out = []
    for alt in v.split('/'):
        alt = fold(alt)
        if alt and alt != 'x' and not re.search(r'\b' + UNIT_WORDS + r'\b', alt) and not re.search(r'\b(mlk|kaupunki)$', alt):
            out.append(alt)
    return out

def keys_for(value, known):
    """Palauttaa listan (avain, rooli): rooli 0 = varsinainen pitäjä/kunta, 1 = kappeli tai pastoraatti."""
    res = []
    parts = [clean_part(p) for p in value.split(',')]
    for pi, part in enumerate(parts):
        if not part or fold(part) == 'x':
            continue
        for alt in part.split('/'):
            a = fold(alt).strip()
            a = re.sub(r'\b(kappeli|pitäjä)n\s+\w*osa$', r'\1', a)   # 'Askolan kappelin itäosa', 'pitäjän länsiosa'
            if not a:
                continue
            m = re.match(r'^(.*?)\s*\b' + UNIT_WORDS + r'\b(.*)$', a)
            if m:
                words = m.group(1).split()
                unit = m.group(2)
                if unit in NOMINATIVE_UNITS:
                    # 'Porvoon pitäjä', 'Helsingin pitäjän länsiosa', 'Lohjan kunta'
                    if words:
                        res.append((' '.join(words[:-1] + [to_nominative(words[-1], known)]), 0 if pi == 0 else 1))
                        if unit == 'pitäjä':
                            res.append((' '.join(words) + ' pitäjä', 0 if pi == 0 else 1))
                    continue
                if unit == 'osa':           # 'Inkoo, osa (…)'
                    continue
                # 'Nastolan kappeli', 'Lapinjärven Artjärven kappeli', 'Kosken Hl. kappeli'
                ws = [w for w in words if not re.match(r'^[a-zåäö]{1,3}\.$', w)]
                abbr = [w for w in words if re.match(r'^[a-zåäö]{1,3}\.$', w)]
                for k, w in enumerate(ws):
                    ab = abbr[0].rstrip('.') if (k == len(ws) - 1 and abbr) else None
                    nom = to_nominative(w, known, ab)
                    res.append((nom, 1))
                    if ab and not nom.endswith(' ' + ab):
                        res.append((nom + ' ' + ab, 1))
                continue
            a = re.sub(r'\s+(mlk|maalaiskunta|kaupunki)$', '', a)
            res.append((a, 0 if pi == 0 else 1))
    seen, out = set(), []
    for k, r in res:
        if k and k not in seen:
            seen.add(k); out.append((k, r))
    return out
