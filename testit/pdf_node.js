/* PDF-tiedoston tekstipalat Node.js:ssä samassa muodossa kuin selaimessa (pdf.js).
   Vaatii pdfjs-dist-paketin: npm install pdfjs-dist  (tai ympäristömuuttuja PDFJS_DIST = paketin polku). */
'use strict';
const fs = require('fs');
const path = require('path');
async function pdfSivut(tiedosto) {
  const base = process.env.PDFJS_DIST || 'pdfjs-dist';
  const mod = base.startsWith('/') ? path.join(base, 'legacy/build/pdf.mjs') : base + '/legacy/build/pdf.mjs';
  const pdfjs = await import(mod.startsWith('/') ? 'file://' + mod : mod);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(tiedosto)), isEvalSupported: false, verbosity: 0 }).promise;
  let otsikko = '';
  try { const md = await doc.getMetadata(); otsikko = (md.info && md.info.Title) || ''; } catch (e) {}
  const sivut = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    sivut.push(tc.items.filter(it => 'str' in it).map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height })));
  }
  return { sivut, otsikko };
}
// Lukee minkä tahansa tuetun tiedoston (GEDCOM, Genin raportti tekstinä tai PDF:nä)
async function lueTiedosto(SK, tiedosto) {
  const bytes = fs.readFileSync(tiedosto);
  let L = SK.jasennaTiedosto(path.basename(tiedosto), bytes);
  if (L.pdf) { const { sivut, otsikko } = await pdfSivut(tiedosto); L = SK.jasennaGeniPdf(sivut, otsikko); L.merkisto = 'PDF'; }
  return L;
}
module.exports = { pdfSivut, lueTiedosto };
