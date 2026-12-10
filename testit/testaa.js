#!/usr/bin/env node
/* Sukukartan logiikan testi: jäsentää tiedostot, jättää elävät pois ja tunnistaa paikat.
   Käyttö (projektikansiossa):
     python tyokalut/build.py --testidata          (kirjoittaa testit/aineisto.json)
     node testit/testaa.js tiedosto.ged tiedosto.txt raportti.pdf [--paikat tulos.tsv]
   PDF-tiedostojen lukuun tarvitaan pdfjs-dist (npm install pdfjs-dist tai PDFJS_DIST=polku).    Tulostaa yhteenvedon ja halutessa paikkakohtaisen tuloksen sarkaineroteltuna tiedostona. */
'use strict';
const fs = require('fs');
const path = require('path');
const SK = require('../tyokalut/logiikka.js');
const { lueTiedosto } = require('./pdf_node.js');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--paikat');
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
const files = args.filter((a, i) => !a.startsWith("--") && (outIdx < 0 || i !== outIdx + 1));
if (!files.length) { console.error('Käyttö: node testit/testaa.js tiedosto.ged [raportti.pdf taulukko.csv ...] [--paikat tulos.tsv]\nTesti ei sisällä aineistoa: anna omat tiedostosi komentorivillä.'); process.exit(2); }
const AINEISTO = path.join(__dirname, 'aineisto.json');
if (!fs.existsSync(AINEISTO)) { console.error('Kyläaineisto puuttuu: aja ensin projektikansiossa  python tyokalut/build.py --testidata  (kirjoittaa tiedoston testit/aineisto.json).'); process.exit(2); }
const RAW = JSON.parse(fs.readFileSync(AINEISTO, 'utf8'));
let t0 = Date.now();
const A = SK.luo(RAW);
console.log(`Aineisto ladattu ${Date.now() - t0} ms, kyliä ${A.ROWS.length}`);

(async () => {
const kaikki = [];
for (const f of files) {
  t0 = Date.now();
  const L = await lueTiedosto(SK, f);
  if (L.virhe) { console.log(`${f}: ${L.virhe}`); continue; }
  const h0 = L.henkilot.size, t0n = L.tapahtumat.length;
  const pois = SK.poistaElavat(L, 2026);
  console.log(`\n${path.basename(f)}: ${L.muoto}, merkistö ${L.merkisto}`);
  console.log(`  henkilöitä ${h0}, tapahtumia ${t0n}; elävinä pois ${pois.henkiloita} henkilöä ja ${pois.tapahtumia} tapahtumaa`);
  if (L.varoitukset.length) console.log('  varoitukset: ' + L.varoitukset.join(' '));
  const paikat = new Map();
  for (const t of L.tapahtumat) {
    if (!t.paikka) continue;
    let p = paikat.get(t.paikka.avain);
    if (!p) paikat.set(t.paikka.avain, p = { paikka: t.paikka, tap: [] });
    p.tap.push(t);
  }
  const tila = {}, tilaP = {};
  for (const p of paikat.values()) {
    const ys = p.tap.map(t => t.pvm && t.pvm.vuosi).filter(y => y != null).sort((a, b) => a - b);
    p.res = A.tunnista(p.paikka, ys.length ? ys[Math.floor(ys.length / 2)] : null);
    tila[p.res.tila] = (tila[p.res.tila] || 0) + p.tap.length;
    const k = p.res.tila + (p.res.kyla ? ' / ' + p.res.tapa : '');
    tilaP[k] = (tilaP[k] || 0) + p.tap.length;
  }
  const ilman = L.tapahtumat.filter(t => !t.paikka).length;
  console.log(`  erilaisia paikkamerkintöjä ${paikat.size}, käsittelyaika ${Date.now() - t0} ms`);
  const N = L.tapahtumat.length;
  const pr = (n) => `${n} (${(100 * n / N).toFixed(1).replace('.', ',')} %)`;
  console.log(`  tapahtumia ${N}: ilman paikkaa ${pr(ilman)}`);
  for (const [k, v] of Object.entries(tilaP).sort()) console.log(`    ${k.padEnd(40)} ${pr(v)}`);
  const kyla = [...paikat.values()].filter(p => p.res.kyla).reduce((s, p) => s + p.tap.length, 0);
  const kylaMerk = [...paikat.values()].filter(p => p.res.tila !== 'ulko' && (p.res.kyla || p.res.muutOsat.length)).reduce((s, p) => s + p.tap.length, 0);
  console.log(`  kylään sijoitettu ${kyla}/${kylaMerk} tapahtumaa, joissa on kylätason merkintä (${(100 * kyla / kylaMerk).toFixed(1).replace('.', ',')} %)`);
  const ulko = [...paikat.values()].filter(p => p.res.tila === 'ulko');
  if (ulko.length) console.log(`  Suomen ulkopuolella ${ulko.reduce((s, p) => s + p.tap.length, 0)} tapahtumaa: ${ulko.map(p => p.paikka.teksti).join(' | ')}`);
  for (const p of paikat.values()) kaikki.push({ tiedosto: path.basename(f), ...p });
}
if (outFile) {
  const rows = [['tiedosto', 'paikka', 'tapahtumia', 'tila', 'tapa', 'kylä', 'kylä_id', 'pitäjä', 'muut_osat', 'ehdokkaat', 'selitys'].join('\t')];
  for (const p of kaikki.sort((a, b) => b.tap.length - a.tap.length)) {
    const r = p.res;
    rows.push([p.tiedosto, p.paikka.teksti, p.tap.length, r.tila, r.tapa, r.kyla ? r.kyla.nimi : '', r.kyla ? r.kyla.id : '', r.pitaja ? r.pitaja.nimi : '', r.muutOsat.join(' | '),
      r.ehdokkaat.slice(0, 4).map(e => `${e.rivi.nimi} (${A.pitajaNimi(e.rivi)}, t${e.taso}, ${Math.round(e.pisteet)})`).join(' | '), r.selitys].join('\t'));
  }
  fs.writeFileSync(outFile, rows.join('\n'));
  console.log(`\nPaikat kirjoitettu: ${outFile}`);
}
})();
