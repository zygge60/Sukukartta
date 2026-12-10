"""Ajaa kaikki selaintestit annetuilla tiedostoilla ja tulostaa yhteenvedon.

Käyttö: python testit/aja_kaikki.py tiedosto.ged raportti.pdf raportti.txt taulukko.csv ...
                                    [--esi ESIPOLVITIEDOSTO] [--jalki JÄLKIPOLVITIEDOSTO] [--ilman-verkkoa]

Tiedostot jaetaan testeille päätteen mukaan (.ged, .pdf, .txt, .csv). Testit eivät sisällä aineistoa, joten anna omat
sukututkimustiedostosi tai itse tekemäsi koetiedostot; mitä monipuolisempi aineisto, sitä useampi vaihe ajetaan.
--esi ja --jalki nimeävät tiedostot näkymä- ja sukuhaaratestille (selaintesti3.py): esipolvitiedosto on Genin
esivanhempiraportti tai esipolvi-GEDCOM ja jälkipolvitiedosto Genin jälkipolviraportti tai jälkipolvi-GEDCOM.
--ilman-verkkoa välitetään karttakuvatestille. Paluuarvo on 1, jos jokin testi epäonnistui.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[1:]


def valinta(nimi):
    if nimi in args:
        i = args.index(nimi)
        arvo = args[i + 1] if i + 1 < len(args) else None
        del args[i:i + 2]
        return arvo
    return None


esi, jalki = valinta("--esi"), valinta("--jalki")
verkko = ["--ilman-verkkoa"] if "--ilman-verkkoa" in args else []
files = [a for a in args if not a.startswith("--")]
puuttuu = [f for f in files + [x for x in (esi, jalki) if x] if not os.path.isfile(f)]
if not files or puuttuu:
    sys.exit(("Tiedostoa ei löydy: " + ", ".join(puuttuu) + "\n\n" if puuttuu else "") + __doc__.strip())
paate = lambda f: os.path.splitext(f)[1].lower()
csvt = [f for f in files if paate(f) in (".csv", ".tsv")]
raportit = [f for f in files if paate(f) in (".pdf", ".txt")]
muut = [f for f in files if f not in csvt]

ajot = [("selaintesti.py", files), ("selaintesti2.py", files), ("selaintesti_koord.py", (muut or files)[:1]), ("selaintesti_kuva.py", (muut or files)[:1] + verkko), ("selaintesti_ulko.py", [])]
ajot += [("selaintesti_pdf.py", raportit)] if raportit else []
ajot += [("selaintesti_csv.py", [f]) for f in csvt]
ajot += [("selaintesti3.py", [esi] + ([jalki] if jalki else []))] if esi else []
tulokset = []
for testi, a in ajot:
    print(f"\n===== {testi} {' '.join(os.path.basename(x) for x in a)}", flush=True)
    tulokset.append((testi, a, subprocess.call([sys.executable, os.path.join(HERE, testi)] + a)))
print("\n===== Yhteenveto")
for testi, a, koodi in tulokset:
    print(("OK    " if koodi == 0 else "VIRHE ") + testi + " " + " ".join(os.path.basename(x) for x in a))
ajamatta = [t for t, ehto in (("selaintesti_pdf.py (anna Genin raportti .pdf tai .txt)", raportit), ("selaintesti_csv.py (anna .csv)", csvt), ("selaintesti3.py (anna --esi)", esi)) if not ehto]
for t in ajamatta:
    print("AJAMATTA " + t)
sys.exit(1 if any(k for _, _, k in tulokset) else 0)
