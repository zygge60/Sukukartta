/* PDF-tiedoston tekstipalat Node.js:ssä samassa muodossa kuin selaimessa (pdf.js).
   Vaatii pdfjs-dist-paketin: npm install pdfjs-dist  (tai ympäristömuuttuja PDFJS_DIST = paketin polku). */
'use strict';
const fs = require('fs');
const path = require('path');
async function pdfSivut(tiedosto) {
  const base = process.env.PDFJS_DIST || 'pdfjs-dist';
  const abs = path.isAbsolute(base);      // PDFJS_DIST voi olla paketin polku (myös Windowsissa) tai paketin nimi
  const mod = abs ? require('url').pathToFileURL(path.join(base, 'legacy/build/pdf.mjs')).href : base + '/legacy/build/pdf.mjs';
  let pdfjs;
  try { pdfjs = await import(mod); }
  catch (e) { throw new Error('PDF-tiedostojen lukuun Node.js:ssä tarvitaan pdfjs-dist: aja  npm install pdfjs-dist  tai aseta ympäristömuuttuja PDFJS_DIST osoittamaan pakettiin. Selaimessa PDF luetaan ohjelmaan upotetulla kirjastolla. (' + e.message.split('\n')[0] + ')'); }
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
