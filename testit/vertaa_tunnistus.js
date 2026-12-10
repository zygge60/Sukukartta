#!/usr/bin/env node
/* Vertaa kahden logiikkaversion paikkatunnistusta: listaa paikkamerkinnät, joiden tila, kylä tai pitäjä muuttui.
   Käyttö (projektikansiossa): node testit/vertaa_tunnistus.js vanha/logiikka.js tiedosto.ged raportti.pdf … [--tsv muutokset.tsv]
   Uusi versio on tyokalut/logiikka.js. PDF-tiedostoja varten tarvitaan pdfjs-dist (PDFJS_DIST=polku). */
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const ti = args.indexOf('--tsv'), tsv = ti >= 0 ? args[ti + 1] : null;
const [vanha, ...files] = args.filter((a, i) => !a.startsWith('--') && (ti < 0 || i !== ti + 1));
if (!vanha || !files.length) { console.error('Käyttö: node testit/vertaa_tunnistus.js vanha/logiikka.js tiedosto.ged [raportti.pdf ...] [--tsv muutokset.tsv]\nVanha logiikka.js on esimerkiksi edellisen version kopio (git show HEAD:tyokalut/logiikka.js > vanha_logiikka.js).'); process.exit(2); }
const S0 = require(path.resolve(vanha)), S1 = require('../tyokalut/logiikka.js');
const { lueTiedosto } = require('./pdf_node.js');
const AINEISTO = path.join(__dirname, 'aineisto.json');
if (!fs.existsSync(AINEISTO)) { console.error('Kyläaineisto puuttuu: aja ensin projektikansiossa  python tyokalut/build.py --testidata  (kirjoittaa tiedoston testit/aineisto.json).'); process.exit(2); }
const RAW = JSON.parse(fs.readFileSync(AINEISTO, 'utf8'));
const A0 = S0.luo(RAW), A1 = S1.luo(RAW);
const kuvaa = (A, r) => `${r.tila}: ${r.kyla ? r.kyla.nimi + ' (' + A.pitajaNimi(r.kyla) + ')' : '–'} / ${r.pitaja ? r.pitaja.nimi : '–'}`;
(async () => {
  let kaikki = 0; const tilat = {}, rivit = [];
  for (const f of files) {
    const L = await lueTiedosto(S1, f);
    const P = new Map();
    for (const t of L.tapahtumat) if (t.paikka) { let e = P.get(t.paikka.avain); if (!e) P.set(t.paikka.avain, e = { p: t.paikka, y: t.pvm && t.pvm.vuosi, n: 0 }); e.n++; }
    let n = 0;
    for (const { p, y, n: tap } of P.values()) {
      kaikki++;
      const r0 = A0.tunnista(p, y), r1 = A1.tunnista(p, y), a = kuvaa(A0, r0), b = kuvaa(A1, r1);
      if (a === b) continue;
      n++; const k = r0.tila + ' → ' + r1.tila; tilat[k] = (tilat[k] || 0) + 1;
      rivit.push([path.basename(f), tap, p.teksti, a, b, r1.tapa].join('\t'));
    }
    console.log(`${path.basename(f)}: paikkoja ${P.size}, muuttui ${n}`);
  }
  console.log(`Yhteensä muuttui ${rivit.length} / ${kaikki} paikkamerkintää`, tilat);
  for (const r of rivit) console.log('  ' + r.split('\t').slice(1).join(' | '));
  if (tsv) fs.writeFileSync(tsv, 'tiedosto\ttapahtumia\tpaikka\tennen\tjälkeen\ttunnistus\n' + rivit.join('\n') + '\n');
})();
