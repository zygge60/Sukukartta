#!/usr/bin/env node
/* Vertaa kahta sukutiedostoa (GEDCOM, Genin raportti tekstinä tai PDF:nä): henkilöt, vanhemmat, puolisot ja tapahtumat.
   Käyttö: node testit/vertaa.js A B [--elavat] [--tarkat]
     --elavat  jätä elävät pois kuten ohjelmassa (oletuksena kaikki henkilöt mukana)
     --tarkat  tulosta kaikki erot (oletuksena enintään 15 esimerkkiä kustakin)
   PDF-tiedostoja varten tarvitaan pdfjs-dist (npm install pdfjs-dist tai PDFJS_DIST=polku). */
'use strict';
const path = require('path');
const SK = require('../tyokalut/logiikka.js');
const { lueTiedosto } = require('./pdf_node.js');
const { fold } = SK;

const args = process.argv.slice(2);
const [fa, fb] = args.filter(a => !a.startsWith('--'));
if (!fa || !fb) { console.error('Käyttö: node testit/vertaa.js A B [--elavat] [--tarkat]\nA ja B ovat saman suvun tiedostoja (GEDCOM, Genin raportti PDF- tai tekstimuodossa). Testi ei sisällä aineistoa.'); process.exit(2); }
const ELAVAT = args.includes('--elavat'), TARKAT = args.includes('--tarkat');
const MAX = TARKAT ? 1e9 : 15;

function etunimi(h) { return fold((h.etu || h.nimi || '').split(/\s+/)[0] || ''); }
// Ensisijainen tapahtuma: syntymä ennen kastetta, kuolema ennen hautausta; päivätty ennen päiväämätöntä
function tapahtuma(L, id, tyypit) {
  const omat = L.tapahtumat.filter(t => t.henkilot.length === 1 && t.henkilot[0] === id && tyypit.includes(t.tyyppi));
  omat.sort((a, b) => (!a.pvm - !b.pvm) || tyypit.indexOf(a.tyyppi) - tyypit.indexOf(b.tyyppi));
  return omat[0];
}
function pvmAvain(d) { return d && d.vuosi != null ? `${d.vuosi}-${d.kk || ''}-${d.pv || ''}` : ''; }
function tiedot(L) {
  const out = new Map();
  for (const h of L.henkilot.values()) {
    const s = tapahtuma(L, h.id, ['synt', 'kaste']), k = tapahtuma(L, h.id, ['kuol', 'haud']);
    out.set(h.id, { h, s, k, sp: pvmAvain(s && s.pvm), kp: pvmAvain(k && k.pvm), sy: s && s.pvm ? s.pvm.vuosi : null, ky: k && k.pvm ? k.pvm.vuosi : null, etu: etunimi(h) });
  }
  return out;
}
// Täsmää henkilöt: (1) etunimi + täysi syntymäpäivä, (2) etunimi + syntymä- ja kuolinvuosi, (3) koko nimi + vuodet
function tasmaa(A, B) {
  const ia = tiedot(A), ib = tiedot(B), pari = new Map(), kaytetty = new Set();
  const nimet = x => [x.h.nimi, ...(x.h.muutNimet || [])];
  const avaimet = [
    x => x.sp && x.sp.split('-')[2] ? x.etu + '|' + x.sp : null,
    x => x.sp && x.sp.split('-')[2] && x.kp && x.kp.split('-')[2] ? x.sp + '|' + x.kp : null,     // täydet syntymä- ja kuolinpäivät
    x => nimet(x).map(n => fold(n).split(/\s+/)[0] + '|' + x.sp).filter(() => x.sp && x.sp.split('-')[2]),
    x => x.sy != null && x.ky != null ? x.etu + '|' + x.sy + '|' + x.ky : null,
    x => (x.sy != null || x.ky != null) ? fold(x.h.nimi) + '|' + (x.sy ?? '') + '|' + (x.ky ?? '') : null,
    x => x.sy != null ? x.etu + '|' + x.sy + '|' + fold(x.h.suku || '') : null,
    x => fold(x.h.nimi)                        // pelkkä nimi, jos se on yksiselitteinen molemmissa
  ];
  for (const f of avaimet) {
    const ib2 = new Map();
    const ks = x => { const k = f(x); return !k ? [] : Array.isArray(k) ? [...new Set(k)] : [k]; };
    for (const [id, x] of ib) { if (kaytetty.has(id)) continue; for (const k of ks(x)) ib2.set(k, ib2.has(k) && ib2.get(k) !== id ? null : id); }
    const ia2 = new Map();
    for (const [id, x] of ia) { if (pari.has(id)) continue; for (const k of ks(x)) ia2.set(k, ia2.has(k) && ia2.get(k) !== id ? null : id); }
    for (const [k, ida] of ia2) { const idb = ib2.get(k); if (ida && idb && !pari.has(ida) && !kaytetty.has(idb)) { pari.set(ida, idb); kaytetty.add(idb); } }
  }
  return { pari, ia, ib };
}
function nimi(L, id) { const h = L.henkilot.get(id); if (!h) return '–'; const t = tiedot1(L, id); return `${h.nimi} (${t})`; }
function tiedot1(L, id) { const s = tapahtuma(L, id, ['synt', 'kaste']), k = tapahtuma(L, id, ['kuol', 'haud']); return `${s && s.pvm ? SK.pvmTeksti(s.pvm) : '?'}–${k && k.pvm ? SK.pvmTeksti(k.pvm) : ''}`; }

(async () => {
  const A = await lueTiedosto(SK, fa), B = await lueTiedosto(SK, fb);
  for (const [L, f] of [[A, fa], [B, fb]]) {
    if (L.virhe) { console.log(f + ': ' + L.virhe); process.exit(1); }
    if (ELAVAT) L.pois = SK.poistaElavat(L);
  }
  const nA = path.basename(fa), nB = path.basename(fb);
  console.log(`A: ${nA} – ${A.muoto}, ${A.henkilot.size} henkilöä, ${A.tapahtumat.length} tapahtumaa${A.pois ? `, elävinä pois ${A.pois.henkiloita}` : ''}`);
  console.log(`B: ${nB} – ${B.muoto}, ${B.henkilot.size} henkilöä, ${B.tapahtumat.length} tapahtumaa${B.pois ? `, elävinä pois ${B.pois.henkiloita}` : ''}`);
  const { pari } = tasmaa(A, B);
  const kaanteinen = new Map([...pari].map(([a, b]) => [b, a]));
  console.log(`\nHenkilöt: täsmätty ${pari.size}, vain A:ssa ${A.henkilot.size - pari.size}, vain B:ssä ${B.henkilot.size - pari.size}`);
  const vainA = [...A.henkilot.keys()].filter(id => !pari.has(id)), vainB = [...B.henkilot.keys()].filter(id => !kaanteinen.has(id));
  if (vainA.length) console.log('  Vain A:ssa, esim.: ' + vainA.slice(0, MAX).map(id => nimi(A, id)).join('; '));
  if (vainB.length) console.log('  Vain B:ssä, esim.: ' + vainB.slice(0, MAX).map(id => nimi(B, id)).join('; '));

  // Vanhemmat: täsmätyille lapsille, joiden vanhempi on täsmätty molemmissa
  const st = { sama: 0, eri: 0, puuttuuA: 0, puuttuuB: 0, eiVertailtavissa: 0 }, erot = [];
  for (const [a, b] of pari) {
    const ha = A.henkilot.get(a), hb = B.henkilot.get(b);
    for (const r of ['isa', 'aiti']) {
      const va = ha[r], vb = hb[r];
      if (!va && !vb) continue;
      if (va && !vb) { if (pari.has(va)) { st.puuttuuB++; erot.push(`${r === 'isa' ? 'isä' : 'äiti'} puuttuu B:stä: ${nimi(A, a)} → ${nimi(A, va)}`); } else st.eiVertailtavissa++; continue; }
      if (!va && vb) { if (kaanteinen.has(vb)) { st.puuttuuA++; erot.push(`${r === 'isa' ? 'isä' : 'äiti'} puuttuu A:sta: ${nimi(B, b)} → ${nimi(B, vb)}`); } else st.eiVertailtavissa++; continue; }
      if (pari.get(va) === vb) st.sama++;
      else if (pari.has(va) || kaanteinen.has(vb)) { st.eri++; erot.push(`${r === 'isa' ? 'isä' : 'äiti'} eri: ${nimi(A, a)}: A ${nimi(A, va)} / B ${nimi(B, vb)}`); }
      else st.eiVertailtavissa++;
    }
  }
  console.log(`\nVanhempi-lapsi-suhteet (täsmätyt henkilöt): samat ${st.sama}, eri ${st.eri}, puuttuu A:sta ${st.puuttuuA}, puuttuu B:stä ${st.puuttuuB}, ei vertailtavissa (vanhempi vain toisessa) ${st.eiVertailtavissa}`);
  erot.slice(0, MAX).forEach(e => console.log('  ' + e));

  // Puolisot
  const pp = { sama: 0, vainA: 0, vainB: 0 }, perot = [];
  const parit = (L) => { const s = new Set(); for (const h of L.henkilot.values()) for (const q of h.puolisot) if (h.id < q) s.add(h.id + '|' + q); return s; };
  const pa = parit(A), pb = parit(B);
  const pbM = new Set([...pb].map(k => k.split('|').sort().join('|')));
  for (const k of pa) {
    const [x, y] = k.split('|');
    if (!pari.has(x) || !pari.has(y)) continue;
    const kb = [pari.get(x), pari.get(y)].sort().join('|');
    if (pbM.has(kb)) pp.sama++; else { pp.vainA++; perot.push(`puolisot vain A:ssa: ${nimi(A, x)} + ${nimi(A, y)}`); }
  }
  for (const k of pb) {
    const [x, y] = k.split('|');
    if (!kaanteinen.has(x) || !kaanteinen.has(y)) continue;
    const ka = [kaanteinen.get(x), kaanteinen.get(y)];
    if (!pa.has(ka.slice().sort().join('|')) && !pa.has(ka.join('|')) && !pa.has(ka.slice().reverse().join('|'))) { pp.vainB++; perot.push(`puolisot vain B:ssä: ${nimi(B, x)} + ${nimi(B, y)}`); }
  }
  console.log(`\nPuolisosuhteet (molemmat täsmätty): samat ${pp.sama}, vain A:ssa ${pp.vainA}, vain B:ssä ${pp.vainB}`);
  perot.slice(0, MAX).forEach(e => console.log('  ' + e));

  // Syntymä ja kuolema: päivämäärä ja paikka
  const et = { pvmSama: 0, pvmEri: 0, paikkaSama: 0, paikkaEri: 0, vainA: 0, vainB: 0 }, eerot = [];
  const paikka = t => t && t.paikka ? fold(t.paikka.teksti) : '';
  for (const [a, b] of pari) {
    for (const [ty, nimiT] of [[['synt', 'kaste'], 'syntymä'], [['kuol', 'haud'], 'kuolema']]) {
      const ta = tapahtuma(A, a, ty), tb = tapahtuma(B, b, ty);
      if (!ta && !tb) continue;
      if (ta && !tb) { et.vainA++; continue; }
      if (!ta && tb) { et.vainB++; continue; }
      const da = ta.pvm ? SK.pvmTeksti(ta.pvm) : '', db = tb.pvm ? SK.pvmTeksti(tb.pvm) : '';
      if (da === db) et.pvmSama++; else { et.pvmEri++; eerot.push(`${nimiT} pvm: ${A.henkilot.get(a).nimi}: A "${da}" / B "${db}"`); }
      if (paikka(ta) === paikka(tb)) et.paikkaSama++; else { et.paikkaEri++; eerot.push(`${nimiT} paikka: ${A.henkilot.get(a).nimi}: A "${ta.paikka ? ta.paikka.teksti : ''}" / B "${tb.paikka ? tb.paikka.teksti : ''}"`); }
    }
  }
  console.log(`\nSyntymät ja kuolemat (täsmätyt): päivämäärä sama ${et.pvmSama}, eri ${et.pvmEri}; paikka sama ${et.paikkaSama}, eri ${et.paikkaEri}; tapahtuma vain A:ssa ${et.vainA}, vain B:ssä ${et.vainB}`);
  eerot.slice(0, MAX).forEach(e => console.log('  ' + e));
  const tyypit = L => { const c = {}; for (const t of L.tapahtumat) c[t.tyyppi] = (c[t.tyyppi] || 0) + 1; return JSON.stringify(c); };
  console.log(`\nTapahtumat lajeittain: A ${tyypit(A)}\n                       B ${tyypit(B)}`);
  if (A.epavarmat && A.epavarmat.length) console.log('\nA:n epävarmat päätelmät: ' + A.epavarmat.map(e => JSON.stringify(e)).join('\n  '));
  if (B.epavarmat && B.epavarmat.length) console.log('\nB:n epävarmat päätelmät: ' + B.epavarmat.map(e => JSON.stringify(e)).join('\n  '));
})();
