#!/usr/bin/env node
/* Uskottavuustarkistus luetulle sukuaineistolle (Genin raportti PDF/teksti tai GEDCOM). Paljastaa sekä lähteen
   virheitä että lukuvirheitä: kahdesti syntyneet/kuolleet (yhdistyneet rivit), sukupuolen ja vanhemman roolin
   ristiriidat, sukupolvinumeroiden ristiriidat ja epätodennäköiset iät.
   Käyttö: node testit/uskottavuus.js tiedosto... [--esim N] */
'use strict';
const path = require('path');
const SK = require('../tyokalut/logiikka.js');
const { lueTiedosto } = require('./pdf_node.js');
const args = process.argv.slice(2);
const ESIM = +(args[args.indexOf('--esim') + 1] || 3);
if (!args.some(a => !a.startsWith('--'))) { console.error('Käyttö: node testit/uskottavuus.js tiedosto... [--esim N]\nTesti ei sisällä aineistoa: anna omat tiedostosi komentorivillä.'); process.exit(2); }
(async () => {
  for (const f of args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--esim')) {
    const L = await lueTiedosto(SK, f);
    SK.poistaElavat(L);
    const H = L.henkilot, T = L.tapahtumat;
    const tap = new Map();
    for (const t of T) for (const id of t.henkilot) { if (!tap.has(id)) tap.set(id, []); tap.get(id).push(t); }
    const v = (id, tys) => { const t = (tap.get(id) || []).filter(t => tys.includes(t.tyyppi) && t.pvm && t.pvm.vuosi != null && t.pvm.tarkkuus !== 'ennen' && t.pvm.tarkkuus !== 'jälkeen'); return t.length ? t[0].pvm.vuosi : null; };
    const syn = id => v(id, ['synt', 'kaste']), kuo = id => v(id, ['kuol', 'haud']);
    const nm = id => { const h = H.get(id); return h ? `${h.nimi} ${syn(id) ?? '?'}–${kuo(id) ?? ''}` : '?'; };
    const L_ = {}; const lisaa = (k, s) => (L_[k] = L_[k] || []).push(s);
    for (const h of H.values()) {
      const tt = tap.get(h.id) || [];
      if (tt.filter(t => t.tyyppi === 'synt' && t.henkilot.length === 1).length > 1) lisaa('kaksi syntymää (yhdistyneet rivit?)', nm(h.id));
      if (tt.filter(t => t.tyyppi === 'kuol' && t.henkilot.length === 1).length > 1) lisaa('kaksi kuolemaa (yhdistyneet rivit?)', nm(h.id));
      if (!h.sp) lisaa('sukupuoli tuntematon', h.nimi);
      const s = syn(h.id), k = kuo(h.id);
      if (s != null && k != null && k < s) lisaa('kuollut ennen syntymää', nm(h.id));
      if (s != null && k != null && k - s > 105) lisaa('yli 105-vuotias', nm(h.id));
      const isa = h.isa && H.get(h.isa), aiti = h.aiti && H.get(h.aiti);
      if (isa && isa.sp === 'F') lisaa('isänä nainen', `${h.nimi}: isä ${isa.nimi}`);
      if (aiti && aiti.sp === 'M') lisaa('äitinä mies', `${h.nimi}: äiti ${aiti.nimi}`);
      if (s != null) {
        for (const [p, ala, yla, r, rn] of [[isa, 15, 80, 'isä', 'isän'], [aiti, 13, 52, 'äiti', 'äidin']]) {
          if (!p) continue;
          const ps = syn(p.id), pk = kuo(p.id);
          if (ps != null && (s - ps < ala || s - ps > yla)) lisaa(`${rn} ikä lapsen syntyessä alle ${ala} tai yli ${yla}`, `${nm(h.id)}: ${r} ${nm(p.id)}`);
          if (pk != null && s > pk + (r === 'isä' ? 1 : 0)) lisaa(`syntynyt ${rn} kuoleman jälkeen`, `${nm(h.id)}: ${r} ${nm(p.id)}`);
        }
      }
      // Raportin rakenne: jälkipolviraportin henkilörivillä (sukupolvi >= 2) on oltava vanhempi, esivanhempiraportin
      // henkilöllä (sukupolvi >= 2) lapsi. Puuttuva suhde kertoo väärin luetusta rivistä.
      if (h.sukupolvi >= 2) {
        if (L.jalkipolvet && !isa && !aiti) lisaa('jälkeläinen ilman vanhempaa', nm(h.id));
        if (!L.jalkipolvet && ![...h.lapset].some(id => H.has(id))) lisaa('esivanhempi ilman lasta', nm(h.id));
      }
    }
    for (const t of T) if (t.tyyppi === 'vihk' && t.pvm && t.pvm.vuosi != null) for (const id of t.henkilot) { const s = syn(id), k = kuo(id); if ((s != null && t.pvm.vuosi - s < 14) || (k != null && t.pvm.vuosi > k + 1)) lisaa('vihitty alle 14-vuotiaana tai kuoleman jälkeen', `${nm(id)}, vihitty ${t.pvm.vuosi}`); }
    const vanhSuhteita = [...H.values()].reduce((s, h) => s + !!h.isa + !!h.aiti, 0);
    console.log(`\n${path.basename(f)}: ${L.muoto}, ${H.size} henkilöä, ${vanhSuhteita} vanhempi–lapsi-suhdetta, ${T.length} tapahtumaa`);
    for (const [k, a] of Object.entries(L_)) console.log(`  ${k}: ${a.length}${k === 'sukupuoli tuntematon' ? '' : ' – esim. ' + a.slice(0, ESIM).join(' | ')}`);
  }
})();
