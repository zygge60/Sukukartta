/* ======================================================================
   Sukukartta – ohjelman logiikka
   Kyläaineiston käsittely, tiedostojen jäsentimet, elävien henkilöiden
   poisjättö ja paikantunnistus. Tiedosto ei käytä selaimen DOMia, joten
   samaa koodia voi testata Node.js:llä (testit/testaa.js).
   ====================================================================== */
(function (root) {
'use strict';

/* ---------------- Koordinaattimuunnokset (JHS 154 / JHS 197, Suomen kylät -haku 1.1) ---------------- */
const D2R = Math.PI / 180;
const ELL = { GRS80: { a: 6378137, f: 1 / 298.257222101 }, INTL: { a: 6378388, f: 1 / 297 } };
function tmSetup(ell) {
  const { a, f } = ell, n = f / (2 - f);
  return {
    A1: a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64),
    e: Math.sqrt(2 * f - f * f),
    hf: [n / 2 - 2 / 3 * n ** 2 + 5 / 16 * n ** 3 + 41 / 180 * n ** 4,
         13 / 48 * n ** 2 - 3 / 5 * n ** 3 + 557 / 1440 * n ** 4,
         61 / 240 * n ** 3 - 103 / 140 * n ** 4,
         49561 / 161280 * n ** 4],
    hi: [n / 2 - 2 / 3 * n ** 2 + 37 / 96 * n ** 3 - 1 / 360 * n ** 4,
         1 / 48 * n ** 2 + 1 / 15 * n ** 3 - 437 / 1440 * n ** 4,
         17 / 480 * n ** 3 - 37 / 840 * n ** 4,
         4397 / 161280 * n ** 4]
  };
}
const TMC = { GRS80: tmSetup(ELL.GRS80), INTL: tmSetup(ELL.INTL) };
const PROJ = {
  tm35: { ell: 'GRS80', lon0: 27, k0: 0.9996, fe: 500000 },
  ykj: { ell: 'INTL', lon0: 27, k0: 1, fe: 3500000 },
  gk: z => ({ ell: 'GRS80', lon0: z, k0: 1, fe: z * 1e6 + 500000 }),
  kkj: z => ({ ell: 'INTL', lon0: 18 + 3 * z, k0: 1, fe: z * 1e6 + 500000 })
};
function tmFwd(lat, lon, p) {
  const c = TMC[p.ell], phi = lat * D2R, l = (lon - p.lon0) * D2R;
  const Q = Math.asinh(Math.tan(phi)) - c.e * Math.atanh(c.e * Math.sin(phi));
  const beta = Math.atan(Math.sinh(Q));
  const etap = Math.atanh(Math.cos(beta) * Math.sin(l));
  const zetap = Math.asin(Math.sin(beta) * Math.cosh(etap));
  let zeta = zetap, eta = etap;
  for (let i = 0; i < 4; i++) {
    const k = 2 * (i + 1);
    zeta += c.hf[i] * Math.sin(k * zetap) * Math.cosh(k * etap);
    eta += c.hf[i] * Math.cos(k * zetap) * Math.sinh(k * etap);
  }
  return [c.A1 * eta * p.k0 + p.fe, c.A1 * zeta * p.k0];
}
function tmInv(E, N, p) {
  const c = TMC[p.ell];
  const zeta = N / (c.A1 * p.k0), eta = (E - p.fe) / (c.A1 * p.k0);
  let zp = zeta, ep = eta;
  for (let i = 0; i < 4; i++) {
    const k = 2 * (i + 1);
    zp -= c.hi[i] * Math.sin(k * zeta) * Math.cosh(k * eta);
    ep -= c.hi[i] * Math.cos(k * zeta) * Math.sinh(k * eta);
  }
  const beta = Math.asin(Math.sin(zp) / Math.cosh(ep));
  const l = Math.asin(Math.tanh(ep) / Math.cos(beta));
  const Q = Math.asinh(Math.tan(beta));
  let Qp = Q + c.e * Math.atanh(c.e * Math.tanh(Q));
  for (let i = 0; i < 6; i++) Qp = Q + c.e * Math.atanh(c.e * Math.tanh(Qp));
  return [Math.atan(Math.sinh(Qp)) / D2R, p.lon0 + l / D2R];
}
function geo2ecef(lat, lon, ell) {
  const { a, f } = ELL[ell], e2 = 2 * f - f * f, phi = lat * D2R, lam = lon * D2R;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  return [N * Math.cos(phi) * Math.cos(lam), N * Math.cos(phi) * Math.sin(lam), N * (1 - e2) * Math.sin(phi)];
}
function ecef2geo(X, Y, Z, ell) {
  const { a, f } = ELL[ell], e2 = 2 * f - f * f, p = Math.hypot(X, Y);
  let phi = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 8; i++) {
    const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    const h = p / Math.cos(phi) - N;
    phi = Math.atan2(Z, p * (1 - e2 * N / (N + h)));
  }
  return [phi / D2R, Math.atan2(Y, X) / D2R];
}
const HELM = { t: [-96.062, -82.428, -121.753], r: [-4.801, -0.345, 1.376].map(s => s / 3600 * D2R), s: 1.496e-6 };
function helmertKKJtoETRS([x, y, z]) {
  const [rx, ry, rz] = HELM.r, m = 1 + HELM.s, t = HELM.t;
  return [t[0] + m * (x + rz * y - ry * z), t[1] + m * (-rz * x + y + rx * z), t[2] + m * (ry * x - rx * y + z)];
}
function helmertETRStoKKJ([X, Y, Z]) {
  const [rx, ry, rz] = HELM.r, m = 1 + HELM.s, t = HELM.t;
  const x = (X - t[0]) / m, y = (Y - t[1]) / m, z = (Z - t[2]) / m;
  return [x - rz * y + ry * z, rz * x + y - rx * z, -ry * x + rx * y + z];
}
const Koord = {
  tm35ToWgs: (x, y) => tmInv(x, y, PROJ.tm35),
  wgsToTm35: (lat, lon) => tmFwd(lat, lon, PROJ.tm35),
  wgsToGK(lat, lon) { const z = Math.min(31, Math.max(19, Math.round(lon))); const [E, N] = tmFwd(lat, lon, PROJ.gk(z)); return { z, E, N, epsg: 3854 + z }; },
  wgsToYKJ(lat, lon) {
    const [kl, kn] = ecef2geo(...helmertETRStoKKJ(geo2ecef(lat, lon, 'GRS80')), 'INTL');
    const [I, P] = tmFwd(kl, kn, PROJ.ykj); return { P, I };
  },
  wgsToKKJ(lat, lon, z) {
    const [kl, kn] = ecef2geo(...helmertETRStoKKJ(geo2ecef(lat, lon, 'GRS80')), 'INTL');
    const [E, N] = tmFwd(kl, kn, PROJ.kkj(z)); return { E, N };
  },
  ylj(lat, lon) {
    const [kl, kn] = ecef2geo(...helmertETRStoKKJ(geo2ecef(lat, lon, 'GRS80')), 'INTL');
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const z = cl(Math.floor((kn - 18) / 3 + 0.5), 0, 5);
    const [E, N] = tmFwd(kl, kn, PROJ.kkj(z)), e = E - z * 1e6;
    const C = cl(Math.floor((e - 420000) / 40000), 0, 3), n = N - 6620000, d2 = Math.floor(n / 120000), R = Math.floor((n - d2 * 120000) / 30000);
    if (d2 < 0 || d2 > 9) return null;
    const d3 = 1 + (C >= 2 ? 2 : 0) + (R >= 2 ? 1 : 0), d4 = 1 + (C % 2 ? 2 : 0) + (R % 2 ? 1 : 0);
    const E0 = 420000 + C * 40000, N0 = 6620000 + d2 * 120000 + R * 30000;
    let col = Math.floor((e - E0) / 10000); const edge = col < 0 || col > 3; col = cl(col, 0, 3);
    const row = Math.floor((N - N0) / 10000), ss = col * 3 + row + 1;
    const q = 'ABCD'[((e - E0 - col * 10000) >= 5000 ? 2 : 0) + ((N - N0 - row * 10000) >= 5000 ? 1 : 0)];
    const l100 = `${z}${d2}${d3}${d4}`, l20 = String(ss).padStart(2, '0');
    return { l100, l20, q, sheet: `${l100} ${l20}`, code: `${l100}${l20}${q}`, edge, extSheet: edge ? `${l100} ${13 + row}` : null };
  }
};
function fmtDDM(v, pos, neg) {
  const h = v >= 0 ? pos : neg; v = Math.abs(v);
  let d = Math.floor(v), m = (v - d) * 60;
  if (+m.toFixed(3) >= 60) { d += 1; m = 0; }
  return `${h} ${d}° ${m.toFixed(3).padStart(6, '0')}'`;
}
function fmtDMS(v, pos, neg) {
  const h = v >= 0 ? pos : neg; v = Math.abs(v);
  let d = Math.floor(v), mf = (v - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
  if (+s.toFixed(1) >= 60) { s = 0; m += 1; } if (m >= 60) { m = 0; d += 1; }
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(1).padStart(4, '0')}"${h}`;
}
function coordFormats(x, y) {
  const [lat, lon] = Koord.tm35ToWgs(x, y);
  const gk = Koord.wgsToGK(lat, lon), ykj = Koord.wgsToYKJ(lat, lon), ylj = Koord.ylj(lat, lon);
  const r = n => Math.round(n);
  return [
    { k: 'ETRS-TM35FIN (EPSG:3067), N, E', v: `${y}, ${x}`, u: 'Karttapaikka, Paikkatietoikkuna – aineiston alkuperäiset koordinaatit' },
    { k: 'ETRS-TM35FIN, x, y (itä ensin)', v: `${x}, ${y}`, u: 'QGIS ja muut paikkatieto-ohjelmat' },
    { k: 'WGS84 desimaaliasteet (EPSG:4326)', v: `${lat.toFixed(6)}, ${lon.toFixed(6)}`, u: 'Google Maps, OpenStreetMap, puhelimet' },
    { k: 'WGS84 asteet ja minuutit', v: `${fmtDDM(lat, 'N', 'S')} ${fmtDDM(lon, 'E', 'W')}`, u: 'GPS-laitteet, geokätköily' },
    { k: 'WGS84 asteet, minuutit, sekunnit', v: `${fmtDMS(lat, 'N', 'S')} ${fmtDMS(lon, 'E', 'W')}`, u: 'Wikipedia, paperikartat' },
    { k: `ETRS-GK${gk.z} (EPSG:${gk.epsg}), N, E`, v: `${r(gk.N)}, ${r(gk.E)}`, u: 'Kuntien kartat' },
    { k: 'KKJ yhtenäiskoordinaatisto (YKJ, EPSG:2393), P, I', v: `${r(ykj.P)}, ${r(ykj.I)}`, u: 'Vanhat peruskartat (ennen 2005)' }
  ].concat(ylj ? [{ k: 'Yleislehtijako: vanha peruskarttalehti 1:20 000', v: ylj.sheet, u: `Pitäjänkartasto (Astia), vanhat peruskartat – 1:10 000 -lehti ${ylj.code}` }] : []);
}
// YKJ (KKJ:n yhtenäiskoordinaatisto) -> WGS84: Newtonin iteraatio muunnoksen wgsToYKJ yli
function ykjToWgs(P, I) {
  let [lat, lon] = Koord.tm35ToWgs(I - 3000000, P);
  for (let n = 0; n < 6; n++) {
    const a = Koord.wgsToYKJ(lat, lon), h = 1e-5;
    const dP = P - a.P, dI = I - a.I;
    if (Math.abs(dP) < 0.001 && Math.abs(dI) < 0.001) break;
    const b = Koord.wgsToYKJ(lat + h, lon), c = Koord.wgsToYKJ(lat, lon + h);
    const j11 = (b.P - a.P) / h, j12 = (c.P - a.P) / h, j21 = (b.I - a.I) / h, j22 = (c.I - a.I) / h, det = j11 * j22 - j12 * j21;
    lat += (j22 * dP - j12 * dI) / det; lon += (j11 * dI - j21 * dP) / det;
  }
  return [lat, lon];
}
/* Käyttäjän antamat koordinaatit tekstinä. Hyväksyy:
   - WGS84 desimaaliasteina: "61.6114, 24.4476", "61,6114 24,4476", "N 61.6114 E 24.4476"
   - WGS84 asteina, minuutteina ja sekunteina: 61°36'41"N 24°26'51"E, "N 61° 36.68' E 24° 26.86'", "61 36 41 24 26 51"
   - ETRS-TM35FIN (N ja E kummassa järjestyksessä tahansa): "N 6833000 E 377000", "6833000, 377000"
   - YKJ (vanhat peruskartat): "P 6836000 I 3377000"
   Ilmansuunnat: N/P = pohjoinen, S = etelä, E/I = itä, W/L = länsi. Palauttaa { lat, lon, muoto, huom } tai { virhe }. */
function lueKoordinaatit(txt) {
  let t = String(txt ?? '').trim();
  if (!t) return { virhe: 'Anna koordinaatit.' };
  t = t.replace(/[‘’′`´]/g, "'").replace(/[“”″]/g, '"').replace(/''/g, '"').replace(/[º˚]/g, '°').replace(/[−–]/g, '-');
  // Suorakulmaiset koordinaatit: kaksi 5–7-numeroista lukua (ei desimaaliosan jatkona)
  const isot = [...t.matchAll(/(?<![\d.,])\d{5,7}(?:[.,]\d+)?(?!\d)/g)].map(m => +m[0].replace(',', '.'));
  if (isot.length) {
    if (isot.length !== 2) return { virhe: 'Suorakulmaisista koordinaateista tarvitaan kaksi lukua: pohjoinen (N) ja itä (E).' };
    const n = isot.find(v => v >= 6500000 && v < 7900000);
    const e = isot.find(v => v !== n);
    if (n == null || e == null) return { virhe: 'Pohjoiskoordinaatin (N) pitää olla Suomen alueella välillä 6 500 000 – 7 900 000.' };
    let lat, lon, muoto;
    if (e >= 3000000 && e < 3900000) { [lat, lon] = ykjToWgs(n, e); muoto = 'YKJ (KKJ:n yhtenäiskoordinaatisto)'; }
    else if (e >= 0 && e < 1000000) { [lat, lon] = Koord.tm35ToWgs(e, n); muoto = 'ETRS-TM35FIN'; }
    else return { virhe: 'Itäkoordinaatti (E) ei sovi ETRS-TM35FIN- eikä YKJ-järjestelmään.' };
    return { lat, lon, muoto };
  }
  // Asteet: desimaalipilkku pisteeksi, jos tekstissä ei ole pisteitä ("61,6114, 24,4476")
  if (!t.includes('.')) t = t.replace(/(\d),(\d)/g, '$1.$2');
  const tok = [];
  const re = /(-?\d+(?:\.\d+)?)\s*([°'"])?|(?<![a-zåäö])([nsewpil])(?![a-zåäö])|([,;\/])/gi;
  for (const m of t.matchAll(re)) {
    if (m[1] != null) tok.push({ n: +m[1], neg: m[1].startsWith('-'), u: m[2] || '' });
    else if (m[3]) tok.push({ h: m[3].toUpperCase() });
    else tok.push({ sep: true });
  }
  const H = tok.filter(x => x.h);
  let osat;
  if (H.length === 2) {
    const i1 = tok.indexOf(H[0]), i2 = tok.indexOf(H[1]);
    const etu = !tok.slice(0, i1).some(x => x.n != null);           // "N 61 E 24" vai "61 N 24 E"
    osat = etu ? [{ h: H[0].h, x: tok.slice(i1 + 1, i2) }, { h: H[1].h, x: tok.slice(i2 + 1) }] : [{ h: H[0].h, x: tok.slice(0, i1) }, { h: H[1].h, x: tok.slice(i1 + 1, i2) }];
  } else if (H.length) return { virhe: 'Merkitse ilmansuunta (N ja E) joko molempiin koordinaatteihin tai ei kumpaankaan.' };
  else {
    const s = tok.findIndex(x => x.sep), nums = tok.filter(x => x.n != null);
    if (s > 0 && tok.slice(0, s).some(x => x.n != null) && tok.slice(s + 1).some(x => x.n != null)) osat = [{ x: tok.slice(0, s) }, { x: tok.slice(s + 1) }];
    else {
      const d = nums.map((x, i) => x.u === '°' ? i : -1).filter(i => i >= 0);
      const jako = d.length === 2 ? d[1] : nums.length % 2 === 0 && nums.length <= 6 ? nums.length / 2 : -1;
      if (jako <= 0) return { virhe: 'Koordinaatteja ei tunnistettu. Anna leveys- ja pituusaste, esim. 61.6114, 24.4476.' };
      osat = [{ x: nums.slice(0, jako) }, { x: nums.slice(jako) }];
    }
  }
  let dms = false;
  const arvot = osat.map(o => {
    const nums = o.x.filter(x => x.n != null);
    if (!nums.length || nums.length > 3) return null;
    let d = null, mi = 0, se = 0;
    if (nums.some(x => x.u)) { for (const x of nums) { if (x.u === "'") mi = x.n; else if (x.u === '"') se = x.n; else if (d == null) d = x.n; else return null; } }
    else [d, mi = 0, se = 0] = nums.map(x => x.n);
    if (d == null || mi < 0 || mi >= 60 || se < 0 || se >= 60) return null;
    if (nums.length > 1) dms = true;
    const neg = nums[0].neg;
    let v = Math.abs(d) + mi / 60 + se / 3600;
    if (neg || o.h === 'S' || o.h === 'W' || o.h === 'L') v = -v;
    return { v, h: o.h };
  });
  if (arvot.some(a => !a)) return { virhe: 'Koordinaatteja ei tunnistettu: tarkista asteet, minuutit (alle 60) ja sekunnit (alle 60).' };
  let [a, b] = arvot, huom = '';
  const onLev = x => x.h === 'N' || x.h === 'S' || x.h === 'P';
  let lat, lon;
  if (a.h) {
    if (onLev(a) === onLev(b)) return { virhe: 'Anna yksi pohjoinen (N) ja yksi itäinen (E) koordinaatti.' };
    [lat, lon] = onLev(a) ? [a.v, b.v] : [b.v, a.v];
  } else {
    [lat, lon] = [a.v, b.v];
    if (Math.abs(lat) <= 40 && lon >= 50 && lon <= 75) { [lat, lon] = [lon, lat]; huom = 'Pituusaste oli ensin, joten järjestys vaihdettiin.'; }
  }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { virhe: 'Leveysasteen pitää olla välillä −90…90 ja pituusasteen välillä −180…180.' };
  return { lat, lon, muoto: dms ? 'WGS84, asteet ja minuutit' : 'WGS84, desimaaliasteet', huom };
}

/* ---------------- Merkkijonot ---------------- */
function fold(s) {
  return String(s ?? '').toLowerCase().normalize('NFD')
    .replace(/ä/g, 'ä').replace(/ö/g, 'ö').replace(/å/g, 'å')
    .replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/\s+/g, ' ').trim();
}
// Kirjoitusasun normalisointi (Suomen kylät -haku 1.1): w/v, c/k, th/t, kaksoiskirjaimet, -inen/-is, -lax/-la ym.
function fuzzyKey(s) {
  let t = fold(s).replace(/[^a-zåäöæøü]/g, '');
  t = t.replace(/l[aä]x$/, 'la').replace(/inen$/, 'is').replace(/sch/g, 's').replace(/ch/g, 'k').replace(/ck/g, 'k')
    .replace(/ph/g, 'f').replace(/qu/g, 'kv').replace(/q/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/c(?=[eiyäö])/g, 's').replace(/c/g, 'k').replace(/ij/g, 'i')
    .replace(/å/g, 'o').replace(/[äæ]/g, 'a').replace(/[öø]/g, 'o').replace(/ü/g, 'y')
    .replace(/b/g, 'p').replace(/d/g, 't').replace(/g/g, 'k').replace(/f/g, 'v')
    .replace(/([^aeiouy])h/g, '$1').replace(/(.)\1+/g, '$1');
  return t;
}
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = new Array(b.length + 1), cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}
const coll = typeof Intl !== 'undefined' ? new Intl.Collator('fi', { sensitivity: 'base' }) : { compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0) };
const YEARS = [1550, 1600, 1650, 1700, 1750, 1800, 1850, 1900, 1950, 2000, 2023];
const nearestPeriod = y => { let b = 0; for (let i = 1; i < YEARS.length; i++) if (Math.abs(YEARS[i] - y) < Math.abs(YEARS[b] - y)) b = i; return b; };

/* ---------------- Tapahtumatyypit ---------------- */
const TYYPIT = {
  synt: { nimi: 'Syntymä', lyh: 's.', ryhma: 's' },
  kaste: { nimi: 'Kaste', lyh: 'kast.', ryhma: 's' },
  vihk: { nimi: 'Vihkiminen', lyh: 'vih.', ryhma: 'v' },
  kuul: { nimi: 'Kuulutus', lyh: 'kuul.', ryhma: 'v' },
  kihl: { nimi: 'Kihlaus', lyh: 'kihl.', ryhma: 'v' },
  ero: { nimi: 'Avioero', lyh: 'ero', ryhma: 'v' },
  asui: { nimi: 'Asuinpaikka', lyh: 'as.', ryhma: 'a' },
  asha: { nimi: 'Asuin- tai hautapaikka', lyh: 'as./haud.', ryhma: 'a' },
  muutto: { nimi: 'Muutto', lyh: 'muutto', ryhma: 'a' },
  ammatti: { nimi: 'Ammatti', lyh: 'amm.', ryhma: 'a' },
  muu: { nimi: 'Muu tapahtuma', lyh: 'muu', ryhma: 'a' },
  kuol: { nimi: 'Kuolema', lyh: 'k.', ryhma: 'k' },
  haud: { nimi: 'Hautaus', lyh: 'haud.', ryhma: 'k' }
};
// Värit on valittu niin, että ne erottuvat maastokartan vihreästä, beigestä ja sinisestä sekä toisistaan
const RYHMAT = {
  s: { nimi: 'Syntymä ja kaste', vari: '#16a34a' },
  v: { nimi: 'Vihkiminen', vari: '#e11d74' },
  a: { nimi: 'Asuinpaikka ja muut', vari: '#f97316' },
  k: { nimi: 'Kuolema ja hautaus', vari: '#5b21b6' }
};

/* ---------------- Päivämäärät ---------------- */
const KK_GED = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const KK_FI = ['tammi', 'helmi', 'maalis', 'huhti', 'touko', 'kesä', 'heinä', 'elo', 'syys', 'loka', 'marras', 'joulu'];
const KK_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const KK_SV = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
function pvm(vuosi, kk, pv, tarkkuus, teksti, vuosi2) {
  const lajittelu = vuosi == null ? null : vuosi * 10000 + (kk || 0) * 100 + (pv || 0);
  return { vuosi: vuosi ?? null, kk: kk || null, pv: pv || null, tarkkuus: tarkkuus || '', teksti: teksti || '', vuosi2: vuosi2 ?? null, lajittelu };
}
function pvmTeksti(d) {
  if (!d || d.vuosi == null) return d && d.teksti ? d.teksti : '';
  let s = d.pv && d.kk ? `${d.pv}.${d.kk}.${d.vuosi}` : d.kk ? `${KK_FI[d.kk - 1]}kuu ${d.vuosi}` : `${d.vuosi}`;
  if (d.tarkkuus === 'noin') s = 'noin ' + s;
  else if (d.tarkkuus === 'ennen') s = 'ennen ' + s;
  else if (d.tarkkuus === 'jälkeen') s = s + ' jälkeen';
  else if (d.tarkkuus === 'väli' && d.vuosi2) s = `${s}–${d.vuosi2}`;
  return s;
}
function lueGedPvm(s) {
  if (!s) return null;
  let t = String(s).toUpperCase().replace(/@#D[A-Z ]+@/g, ' ').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const one = u => {
    const m = /^(?:(\d{1,2}) )?(?:([A-Z]{3}) )?(\d{3,4})(?:\/\d{1,2})?$/.exec(u.trim());
    if (!m) { const y = /(\d{3,4})/.exec(u); return y ? { y: +y[1] } : null; }
    return { y: +m[3], m: m[2] ? KK_GED[m[2]] || null : null, d: m[1] ? +m[1] : null };
  };
  let tark = '', a, b;
  let m;
  if ((m = /^BET (.+) AND (.+)$/.exec(t)) || (m = /^FROM (.+) TO (.+)$/.exec(t))) { a = one(m[1]); b = one(m[2]); tark = 'väli'; }
  else if ((m = /^(ABT|ABOUT|CA|CIRCA|EST|CAL|C\.) (.+)$/.exec(t))) { a = one(m[2]); tark = 'noin'; }
  else if ((m = /^(BEF|BEFORE|TO) (.+)$/.exec(t))) { a = one(m[2]); tark = 'ennen'; }
  else if ((m = /^(AFT|AFTER|FROM) (.+)$/.exec(t))) { a = one(m[2]); tark = 'jälkeen'; }
  else if ((m = /^INT (.+)$/.exec(t))) { a = one(m[1]); }
  else a = one(t);
  if (!a) return pvm(null, null, null, '', s);
  return pvm(a.y, a.m, a.d, tark, s, b ? b.y : null);
}
// Suomen-, englannin- ja ruotsinkieliset sanalliset päivämäärät (Genin raportit). Palauttaa [pvm, loppuosa] tai null.
function lueTekstiPvm0(s) {
  const t = s.trim();
  const fiKk = '(tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu(?:ta|ssa|n)?';
  const enKk = '(' + KK_EN.join('|') + '|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\\.?';
  const kkNro = (nimi, lista) => { const f = fold(nimi); const i = lista.findIndex(k => f.startsWith(k.slice(0, 3))); return i >= 0 ? i + 1 : null; };
  const P = [
    [new RegExp(`^(noin|n\\.|ca\\.?|ennen|jälkeen)?\\s*(\\d{1,2})\\.\\s*${fiKk}\\s+(\\d{3,4})`, 'i'), m => pvm(+m[4], KK_FI.indexOf(fold(m[3])) + 1, +m[2], tarkFi(m[1]))],
    [new RegExp(`^(noin|n\\.|ca\\.?|ennen|jälkeen)?\\s*${fiKk}\\s+(\\d{3,4})`, 'i'), m => pvm(+m[3], KK_FI.indexOf(fold(m[2])) + 1, null, tarkFi(m[1]))],
    [/^(?:noin|n\.|ca\.?)\s+(\d{3,4})\s*[–-]\s*(\d{3,4})/i, m => pvm(+m[1], null, null, 'väli', '', +m[2])],
    [/^ennen\s+vuotta\s+(\d{3,4})/i, m => pvm(+m[1], null, null, 'ennen')],
    [/^vuoden\s+(\d{3,4})\s+jälkeen/i, m => pvm(+m[1], null, null, 'jälkeen')],
    [/^(?:vuosien\s+)?(\d{3,4})\s*(?:–|-|ja)\s*(\d{3,4})(?:\s+välillä)?/i, m => pvm(+m[1], null, null, 'väli', '', +m[2])],
    [/^(?:välillä|between)\s+(\d{3,4})\s+(?:ja|and)\s+(\d{3,4})/i, m => pvm(+m[1], null, null, 'väli', '', +m[2])],
    [new RegExp(`^(circa|about|abt\\.?|before|after)?\\s*${enKk}\\s+(\\d{1,2}),?\\s+(\\d{3,4})`, 'i'), m => pvm(+m[4], kkNro(m[2], KK_EN), +m[3], tarkEn(m[1]))],
    [new RegExp(`^(circa|about|abt\\.?|before|after)?\\s*(\\d{1,2})\\.?\\s+${enKk}\\s+(\\d{3,4})`, 'i'), m => pvm(+m[4], kkNro(m[3], KK_EN), +m[2], tarkEn(m[1]))],
    [new RegExp(`^(circa|about|abt\\.?|before|after)?\\s*${enKk}\\s+(\\d{3,4})`, 'i'), m => pvm(+m[3], kkNro(m[2], KK_EN), null, tarkEn(m[1]))],
    [/^(\d{1,2})\.(\d{1,2})\.(\d{3,4})/, m => pvm(+m[3], +m[2], +m[1], '')],
    [/^(noin|n\.|ca\.?|c\.|circa|about|abt\.?|ennen|before|bef\.?|jälkeen|after|aft\.?)\s+(\d{3,4})/i, m => pvm(+m[2], null, null, tarkFi(m[1]) || tarkEn(m[1]))],
    [/^(\d{3,4})(?!\d)/, m => pvm(+m[1], null, null, '')]
  ];
  for (const [re, f] of P) {
    const m = re.exec(t);
    if (m) { const d = f(m); d.teksti = m[0].trim(); return [d, t.slice(m[0].length)]; }
  }
  return null;
}
// 0.17: Genin raporttien muut aikamääreet. Ilman tätä ne jäivät paikan nimeksi
// ja vuosi puuttui: "noin ennen vuotta 1618", "noin vuoden 1620 jälkeen", "aikaisemmin kuin 2. kesäkuuta 1732",
// "myöhemmin kuin 1. tammikuuta 1600", "päivämäärien 1577 ja 1635 välissä", "jälkeen helmikuu 1669", aikavälit
// "n. 1567 – n. 1625" ja "7. maaliskuuta 1703 – 13. maaliskuuta 1703", vuodeton "25. maaliskuuta", ruotsinkieliset
// "Död efter 1692", "Levde ännu 1614", sekä pilkun jälkeen toistettu aikamääre ("noin 1604, päivämäärien … välissä").
const PVM_ALKU = /^(noin|n\.|ca\.?|c\.|circa|about|abt\.?|ennen|before|jälkeen|after|vuoden|päivämäärien|aikaisemmin kuin|myöhemmin kuin|död|levde|efter|före|senast|omkring|between|\d{1,2}\.\s*(tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu|\d{3,4}(?!\d))/i;
function lueTekstiPvm(s) {
  const alku = String(s).trim();
  let t = alku, tark = null, m;
  const fiKk = '(tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu(?:ta|ssa|n)?';
  if ((m = /^päivämäärien\s+(.+?)\s+ja\s+(.+?)\s+välissä/i.exec(t))) {
    const a = lueTekstiPvm0(m[1]), b = lueTekstiPvm0(m[2]);
    if (a && b && a[0].vuosi != null) return jalkiosa(pvm(a[0].vuosi, a[0].kk, a[0].pv, 'väli', '', b[0].vuosi), t.slice(m[0].length), alku);
  }
  if ((m = /^(aikaisemmin kuin|myöhemmin kuin|död efter|död senast|död före|levde ännu|levde|efter|före|senast|omkring|cirka)\s+/i.exec(t))) {
    const w = fold(m[1]);
    tark = /^(aikaisemmin|död senast|död före|före|senast)/.test(w) ? 'ennen' : /^(omkring|cirka)/.test(w) ? 'noin' : 'jälkeen';
    t = t.slice(m[0].length);
  }
  t = t.replace(/^(noin|n\.)\s+(?=ennen\s+vuotta|vuoden\s+\d)/i, '');
  let r = lueTekstiPvm0(t);
  if (!r && (m = new RegExp(`^(\\d{1,2})\\.\\s*${fiKk}(?=\\s*(,|;|$))`, 'i').exec(t))) r = [pvm(null, KK_FI.indexOf(fold(m[2])) + 1, +m[1], '', m[0]), t.slice(m[0].length)];
  if (!r) return null;
  let [d, loput] = r;
  if (tark) d.tarkkuus = tark;
  if ((m = /^\s*[–-]\s*/.exec(loput)) && d.vuosi != null) {
    const e = lueTekstiPvm0(loput.slice(m[0].length));
    if (e && e[0].vuosi != null) { d = pvm(d.vuosi, d.kk, d.pv, e[0].vuosi === d.vuosi && d.tarkkuus !== 'noin' ? d.tarkkuus : 'väli', '', e[0].vuosi === d.vuosi ? null : e[0].vuosi); loput = e[1]; }
  }
  return jalkiosa(d, loput, alku);
}
function jalkiosa(d, loput, alku) {
  const m = /^\s*,\s*/.exec(loput);
  if (m && PVM_ALKU.test(loput.slice(m[0].length))) { const e = lueTekstiPvm(loput.slice(m[0].length)); if (e) loput = e[1]; }
  d.teksti = alku.slice(0, alku.length - loput.length).replace(/[,;\s–-]+$/, '').trim();
  return [d, loput];
}
// 0.17: genetiivin vartalosta perusmuoto ("Oriveden" -> "orivede" -> "orivesi", "Lahdenkylä" -> "lahti")
const GENETIIVI = [['vede', 'vesi'], ['lahde', 'lahti'], ['joe', 'joki'], ['mäe', 'mäki'], ['lamme', 'lampi'], ['kankaa', 'kangas'], ['selä', 'selkä'], ['ranna', 'ranta'], ['pello', 'pelto'], ['kummu', 'kumpu'], ['virra', 'virta']];
function genetiiviPerusmuodot(v) {
  const out = [];
  for (const [a, b] of GENETIIVI) if (v.endsWith(a)) out.push(v.slice(0, -a.length) + b);
  if (v.endsWith('e')) out.push(v.slice(0, -1) + 'i');
  return out.filter(x => x.length >= 3 && x !== v);
}
function tarkFi(w) { w = fold(w || ''); return /^(noin|n\.|ca)/.test(w) ? 'noin' : w === 'ennen' ? 'ennen' : w === 'jälkeen' ? 'jälkeen' : ''; }
function tarkEn(w) { w = fold(w || ''); return /^(circa|about|abt|c\.|ca)/.test(w) ? 'noin' : /^(before|bef)/.test(w) ? 'ennen' : /^(after|aft)/.test(w) ? 'jälkeen' : ''; }

/* ---------------- Merkistöt ---------------- */
const ANSEL_SPEC = { 0xA1: 'Ł', 0xA2: 'Ø', 0xA3: 'Đ', 0xA4: 'Þ', 0xA5: 'Æ', 0xA6: 'Œ', 0xA7: 'ʹ', 0xA8: '·', 0xA9: '♭', 0xAA: '®', 0xAB: '±', 0xAC: 'Ơ', 0xAD: 'Ư', 0xAE: 'ʼ', 0xB0: 'ʻ', 0xB1: 'ł', 0xB2: 'ø', 0xB3: 'đ', 0xB4: 'þ', 0xB5: 'æ', 0xB6: 'œ', 0xB7: 'ʺ', 0xB8: 'ı', 0xB9: '£', 0xBA: 'ð', 0xBC: 'ơ', 0xBD: 'ư', 0xC0: '°', 0xC1: 'ℓ', 0xC2: '℗', 0xC3: '©', 0xC4: '♯', 0xC5: '¿', 0xC6: '¡', 0xC7: 'ß', 0xC8: '€', 0xCF: 'ß' };
const ANSEL_COMB = { 0xE0: '̉', 0xE1: '̀', 0xE2: '́', 0xE3: '̂', 0xE4: '̃', 0xE5: '̄', 0xE6: '̆', 0xE7: '̇', 0xE8: '̈', 0xE9: '̌', 0xEA: '̊', 0xEB: '︠', 0xEC: '︡', 0xED: '̕', 0xEE: '̋', 0xEF: '̐', 0xF0: '̧', 0xF1: '̨', 0xF2: '̣', 0xF3: '̤', 0xF4: '̥', 0xF5: '̳', 0xF6: '̲', 0xF7: '̦', 0xF8: '̜', 0xF9: '̮', 0xFA: '︢', 0xFB: '︣', 0xFE: '̓' };
function anselDecode(b) {
  let out = '', pend = '';
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (ANSEL_COMB[c]) { pend += ANSEL_COMB[c]; continue; }
    const ch = c < 0x80 ? String.fromCharCode(c) : (ANSEL_SPEC[c] || '�');
    out += ch + pend; pend = '';
  }
  return out.normalize('NFC');
}
function dekoodaa(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const td = (enc, opt) => new TextDecoder(enc, opt);
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return { teksti: td('utf-8').decode(b.subarray(3)), merkisto: 'UTF-8' };
  if (b[0] === 0xFF && b[1] === 0xFE) return { teksti: td('utf-16le').decode(b.subarray(2)), merkisto: 'UTF-16' };
  if (b[0] === 0xFE && b[1] === 0xFF) return { teksti: td('utf-16be').decode(b.subarray(2)), merkisto: 'UTF-16' };
  if (b.length > 3 && b[1] === 0 && b[3] === 0) return { teksti: td('utf-16le').decode(b), merkisto: 'UTF-16' };
  if (b.length > 3 && b[0] === 0 && b[2] === 0) return { teksti: td('utf-16be').decode(b), merkisto: 'UTF-16' };
  let head = '';
  for (let i = 0; i < Math.min(b.length, 6000); i++) head += String.fromCharCode(b[i]);
  const m = /\n\s*1\s+CHAR\s+(\S+)/.exec(head);
  const ch = m ? m[1].toUpperCase() : '';
  if (ch === 'ANSEL') {
    // Jotkin ohjelmat merkitsevät ANSELiksi tiedoston, joka on oikeasti UTF-8:aa
    try { return { teksti: td('utf-8', { fatal: true }).decode(b), merkisto: 'UTF-8 (merkitty ANSEL)' }; } catch (e) { /* oikea ANSEL */ }
    return { teksti: anselDecode(b), merkisto: 'ANSEL' };
  }
  try { return { teksti: td('utf-8', { fatal: true }).decode(b), merkisto: 'UTF-8' }; }
  catch (e) { return { teksti: td('windows-1252').decode(b), merkisto: 'windows-1252 (ANSI)' }; }
}

/* ---------------- Nimet ---------------- */
function nimiOsiin(n) {
  n = String(n || '').replace(/\s+/g, ' ').trim();
  const m = /^(.*?)\/(.*?)\/(.*)$/.exec(n);
  if (m) { const etu = (m[1] + ' ' + m[3]).replace(/\s+/g, ' ').trim(); return { etu, suku: m[2].trim() }; }
  return { etu: n, suku: '' };
}
// Sukupuoli nimestä: patronyymi (-poika/-tytär) on vahvin vihje, sitten yleiset etunimet, sitten -dotter ja patronyymin -son
const NAISET = new Set('maria anna helena kaisa kristiina christina stiina eeva eva liisa elisabet lisa margareta marketta riitta brita kreeta greta ida aina hilja lempi saima saimi sylvi irma helmi helga anja martta aune elvi impi tilda katri katariina kaarina meeri eini arja leila sanni elsa tyyne fanny josefina hilda amanda matilda sandra emma elin ester leena lena annaliisa aino eeti agneta valpuri walborg beata klaara susanna saara sofia kustaava johanna karoliina wilhelmina vilhelmiina elina kerttu agata maija vappu juliana hedvig ulriika liisi priita kirsti anni aili alma hanna hulda selma senja siiri tekla vieno vilma tuulikki kyllikki marjatta sinikka eila raili raija pirkko ritva tuula marja'.split(' '));
const MIEHET = new Set('matti juho johan johannes antti erkki erik eric heikki henrik mikko mikael pekka petter taneli daniel aatami adam sylvester sylvesteri otto oskar elias iisakki isak isaac jakob jaakko taavetti david vilhelm artturi artur eero taavi herman nestori richard rikhard sulo verner toivo martti lauri kalle kaarle kaarlo eino einar einari edvard aarne vihtori jalmari viljo kauko pertti paavo olavi viktor teuvo tuomas yrjö aapo abraham markus samuli risto tahvo paavali eevert aake seelim helge veikko lars lassi juhana gabriel simo sipi sigfrid tobias pietari pietar perttu jooseppi joonas jonas klemetti kustaa gustaf fredrik frans emil oskari väinö urho uuno arvo onni reino tauno lauri aleksanteri aleksander ivan nikolai feodor muisto voipa'.split(' '));
function sukupuoliNimesta(n) {
  const sanat = fold(n).replace(/[(),]/g, ' ').split(/\s+/).filter(Boolean);
  for (const w of sanat) { if (/(tytär|vaimo|emäntä|hustru|dotter)$/.test(w)) return 'F'; if (/(poika|isäntä)$/.test(w)) return 'M'; }
  for (const w of sanat.slice(0, 2)) { if (NAISET.has(w)) return 'F'; if (MIEHET.has(w)) return 'M'; }
  for (const w of sanat) if (/(dotter|dottir|sdr|dr\.?)$/.test(w)) return 'F';
  // -son vain patronyymin paikalla: viimeisenä sanana se on usein sukunimi, jota myös naimisissa olevat naiset
  // käyttävät (Kristina Lovisa Mattsson)
  for (const w of sanat.slice(0, -1)) if (/(sson|son)$/.test(w) && w.length > 5) return 'M';
  return '';
}

/* ---------------- GEDCOM ---------------- */
const GED_EV = { BIRT: 'synt', CHR: 'kaste', BAPM: 'kaste', DEAT: 'kuol', BURI: 'haud', CREM: 'haud', RESI: 'asui', EMIG: 'muutto', IMMI: 'muutto', CENS: 'asui', OCCU: 'ammatti', EVEN: 'muu', CONF: 'muu', FCOM: 'muu', GRAD: 'muu', EDUC: 'muu', PROB: 'muu', WILL: 'muu', ADOP: 'muu', NATU: 'muu', ORDN: 'muu', RETI: 'muu', _MILT: 'muu', MILI: 'muu' };
const GED_FAM_EV = { MARR: 'vihk', MARB: 'kuul', MARL: 'kuul', ENGA: 'kihl', DIV: 'ero', EVEN: 'muu', RESI: 'asui' };
function gedPuu(teksti) {
  const roots = [], stack = [];
  const lines = teksti.split(/\r\n|\r|\n/);
  let virheet = 0;
  for (const raw of lines) {
    const line = raw.replace(/^﻿/, '');
    if (!line.trim()) continue;
    const m = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?: ([\s\S]*))?$/.exec(line);
    if (!m) { virheet++; continue; }
    const lvl = +m[1], tag = m[3].toUpperCase(), val = m[4] ?? '';
    if (tag === 'CONC' || tag === 'CONT') {
      const p = stack[lvl - 1];
      if (p) p.val += (tag === 'CONT' ? '\n' : '') + val;
      continue;
    }
    const node = { lvl, xref: m[2] || null, tag, val, ch: [] };
    if (lvl === 0) roots.push(node);
    else if (stack[lvl - 1]) stack[lvl - 1].ch.push(node);
    else { virheet++; continue; }
    stack[lvl] = node; stack.length = lvl + 1;
  }
  return { roots, virheet };
}
const lapsi = (n, tag) => n.ch.find(c => c.tag === tag);
const lapset = (n, tag) => n.ch.filter(c => c.tag === tag);
function gedKoord(v, neg) {
  if (!v) return null;
  const m = /^([NSEW])?\s*(-?\d+(?:[.,]\d+)?)/i.exec(v.trim());
  if (!m) return null;
  let x = parseFloat(m[2].replace(',', '.'));
  if (m[1] && neg.includes(m[1].toUpperCase())) x = -x;
  return isFinite(x) ? x : null;
}
function gedPaikka(ev) {
  const osat = [];
  let pitaja = null, maa = null, lat = null, lon = null;
  const plac = lapsi(ev, 'PLAC');
  if (plac) {
    if (plac.val) osat.push(...plac.val.split(',').map(s => s.trim()).filter(Boolean));
    const map = lapsi(plac, 'MAP');
    if (map) { lat = gedKoord((lapsi(map, 'LATI') || {}).val, 'S'); lon = gedKoord((lapsi(map, 'LONG') || {}).val, 'W'); }
  }
  const addr = lapsi(ev, 'ADDR');
  if (addr) {
    if (addr.val) osat.push(...addr.val.split(/[\n,]/).map(s => s.trim()).filter(Boolean));
    for (const t of ['ADR1', 'ADR2', 'ADR3']) { const n = lapsi(addr, t); if (n && n.val.trim()) osat.push(...n.val.split(',').map(s => s.trim()).filter(Boolean)); }
    const st = lapsi(addr, 'STAE'); if (st && st.val.trim()) osat.push(st.val.trim());
    const ci = lapsi(addr, 'CITY'); if (ci && ci.val.trim()) pitaja = ci.val.trim();
    const co = lapsi(addr, 'CTRY'); if (co && co.val.trim()) maa = co.val.trim();
  }
  return teePaikka(osat, pitaja, maa, lat, lon);
}
const MAAT = new Set(['finland', 'suomi', 'finland (suomi)', '(suomi)', 'suomen suuriruhtinaskunta', 'grand duchy of finland', 'finnland', 'finlande', 'fi', 'fin']);
// Rakentaa paikkaolion. osat = paikkamerkinnän osat tarkimmasta yleisimpään, pitaja = erillinen pitäjäkenttä (esim. GEDCOMin CITY).
function teePaikka(osat, pitaja, maa, lat, lon) {
  const seen = new Set(), o = [];
  let suomi = false;
  for (const s of osat) {
    const t = String(s).replace(/\s+/g, ' ').trim().replace(/^[,;.\s]+|[,;\s]+$/g, '');
    const f = fold(t);
    if (MAAT.has(f)) { suomi = true; continue; }
    if (!t || seen.has(f)) continue;
    seen.add(f); o.push(t);
  }
  let p = pitaja ? String(pitaja).replace(/\s+/g, ' ').trim() : null;
  if (p && MAAT.has(fold(p))) p = null;
  if (p) { const i = o.findIndex(s => fold(s) === fold(p)); if (i >= 0) o.splice(i, 1); }
  maa = maa ? String(maa).replace(/\s+/g, ' ').trim() : null;
  if (maa && MAAT.has(fold(maa))) { maa = null; suomi = true; }
  if (maa && o.some(s => fold(s) === fold(maa))) maa = null;   // maa on jo merkinnässä
  // Erillinen maakenttä (GEDCOMin CTRY) kuuluu tekstiin, jos maa ei ole Suomi
  const teksti = [...o, p, maa].filter(Boolean).join(', ');
  if (!teksti && lat == null) return null;
  const r = { osat: o, pitaja: p, maa: maa || null, lat, lon, teksti, avain: fold(teksti) + (lat != null ? ` @${lat},${lon}` : '') };
  if (suomi) r.suomi = true;
  return r;
}
function jasennaGedcom(teksti, nimi) {
  const { roots, virheet } = gedPuu(teksti);
  const head = roots.find(r => r.tag === 'HEAD');
  let ohjelma = '', versio = '';
  if (head) {
    const s = lapsi(head, 'SOUR'); if (s) ohjelma = ((lapsi(s, 'NAME') || {}).val || s.val || '').trim();
    const g = lapsi(head, 'GEDC'); if (g) versio = ((lapsi(g, 'VERS') || {}).val || '').trim();
  }
  const H = new Map(), T = [], varoitukset = [];
  if (virheet) varoitukset.push(`${virheet} riviä ei voitu tulkita.`);
  for (const r of roots) {
    if (r.tag !== 'INDI' || !r.xref) continue;
    const nm = lapsi(r, 'NAME');
    let etu = '', suku = '', avio = '';
    if (nm) {
      const o = nimiOsiin(nm.val);
      etu = ((lapsi(nm, 'GIVN') || {}).val || o.etu || '').trim();
      suku = ((lapsi(nm, 'SURN') || {}).val || o.suku || '').trim();
      avio = ((lapsi(nm, '_MARNM') || {}).val || '').trim();
    }
    const sex = ((lapsi(r, 'SEX') || {}).val || '').trim().toUpperCase();
    const h = { id: r.xref, etu, suku, avio: avio && avio !== suku ? avio : '', nimi: [etu, suku].filter(Boolean).join(' ') || '(nimetön)', sp: sex === 'M' || sex === 'F' ? sex : '', isa: null, aiti: null, puolisot: new Set(), lapset: new Set(), tap: [] };
    // muut nimimuodot (Genin näyttönimi, kutsumanimi), joilla sama henkilö esiintyy Genin raporteissa
    const muut = new Set();
    for (const n of lapset(r, 'NAME')) { const o = nimiOsiin(n.val); muut.add([o.etu, o.suku].filter(Boolean).join(' ')); const nk = lapsi(n, 'NICK'); if (nk && nk.val.trim()) muut.add(nk.val.trim() + (suku && !nk.val.includes(suku) ? ' ' + suku : '')); }
    muut.delete(h.nimi); if (muut.size) h.muutNimet = [...muut].filter(Boolean);
    H.set(r.xref, h);
    for (const c of r.ch) {
      const ty = GED_EV[c.tag];
      if (!ty) continue;
      const ev = gedTapahtuma(c, ty, [h.id]);
      if (ev) T.push(ev);
    }
  }
  for (const r of roots) {
    if (r.tag !== 'FAM' || !r.xref) continue;
    const husb = (lapsi(r, 'HUSB') || {}).val, wife = (lapsi(r, 'WIFE') || {}).val;
    const hh = H.get(husb), ww = H.get(wife);
    if (hh && ww) { hh.puolisot.add(ww.id); ww.puolisot.add(hh.id); }
    for (const c of lapset(r, 'CHIL')) {
      const k = H.get(c.val); if (!k) continue;
      if (hh) { k.isa = hh.id; hh.lapset.add(k.id); }
      if (ww) { k.aiti = ww.id; ww.lapset.add(k.id); }
    }
    const ids = [hh, ww].filter(Boolean).map(x => x.id);
    if (!ids.length) continue;
    for (const c of r.ch) {
      const ty = GED_FAM_EV[c.tag];
      if (!ty) continue;
      const ev = gedTapahtuma(c, ty, ids);
      if (ev) T.push(ev);
    }
  }
  const muoto = `GEDCOM${versio ? ' ' + versio : ''}${ohjelma ? ` (${ohjelma})` : ''}`;
  return { muoto, henkilot: H, tapahtumat: T, varoitukset };
}
function gedTapahtuma(c, ty, henkilot) {
  const dn = lapsi(c, 'DATE');
  const d = dn ? lueGedPvm(dn.val) : null;
  const paikka = gedPaikka(c);
  let lisa = '';
  if (ty === 'muu') lisa = ((lapsi(c, 'TYPE') || {}).val || '').trim();
  if (ty === 'ammatti') { lisa = (c.val || '').trim(); if (!paikka) return null; }
  const tapahtui = /^Y/i.test(c.val || '');
  if ((ty === 'muu' || ty === 'asui') && !d && !paikka) return null;
  return { tyyppi: ty, henkilot, pvm: d, paikka, lisa, tapahtui: tapahtui || !!d || !!paikka };
}

/* ---------------- Genin raportit: esivanhemmat ja jälkipolvet, teksti ja PDF ----------------
   Esivanhempiraportti (Ancestors of …): "N. Nimi s. …; k. …", N = sukupolvi. Henkilön jälkeen tulevat
   hänen vanhempansa sukupolvella N+1 (isä ensin).
   Jälkipolviraportti (Descendants of … / Henkilön … jälkeläisiä): "N. Nimi b. …; d. …" ja puolisorivit
   "└ +Puoliso b. …; d. …; m. vihkiminen". Puolisorivin jälkeen tulevat tämän parin lapset (N+1).
   PDF:ssä rivin sisennys kertoo, kenen puoliso rivillä on. Tekstiversiosta sisennys puuttuu, joka toinen
   tai myöhempi puoliso voidaan päätellä vain vuosilukujen ja seuraavien rivien perusteella. */
const KUUT_RE = '(?:tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu|january|february|march|april|may|june|july|august|september|october|november|december';
// "5. heinäkuuta 1849" on jatkorivi, mutta "10. August Edvard Malin" on uusi henkilö: kuukauden nimen jälkeen
// pitää tulla vuosiluku, pilkku, puolipiste tai rivin loppu.
const JATKO_RE = new RegExp(`^\\s*\\d{1,2}\\.\\s+(${KUUT_RE})[a-zä]*(?:\\s+\\d{3,4}(?!\\d)|\\s*[,;]|\\s*$)`, 'i');
const ALKU_HENKILO = /^\s*(\d{1,3})\.\s+(\S.*)$/;
const ALKU_PUOLISO = /^\s*[└├]?\s*\+(-?)\s*(\S.*)$/;
const OTSIKKO_RE = /^(Ancestors of|Descendants of|Exported from|Henkilön .*(esivanhemp|jälkeläi)|Esivanhemmat|Jälkeläiset|Ascendants|Vorfahren|Nachkommen|Förfäder|Ättlingar)/i;
const GENI_MERKIT = { s: 'synt', b: 'synt', k: 'kuol', d: 'kuol', h: 'haud', bur: 'haud', haud: 'haud', bapt: 'kaste', kast: 'kaste', m: 'vihk', v: 'vihk' };

// Jatkorivin liittäminen: rivin lopussa katkennut yhdysnimi ("Suur-" + "Hirvi") liitetään ilman välilyöntiä.
function liitaRivi(a, b) { return /[A-Za-zÅÄÖåäö]-$/.test(a) && /^[A-ZÅÄÖ]/.test(b) ? a + b : a + ' ' + b; }
function onkoGeniTeksti(t) {
  const rivit = t.split(/\r\n|\r|\n/).slice(0, 400);
  let n = 0;
  for (const r of rivit) if (/^\s*\d{1,2}\.\s+\S.*\s(s|k|b|d)\.\s/.test(r)) n++;
  return n >= 2;
}
// Tekstitiedoston rivit merkinnöiksi (henkilö- ja puolisorivit, katkenneet rivit yhdistetään)
function geniMerkinnatTekstista(teksti) {
  const out = [];
  let otsikko = '';
  for (const raw of teksti.split(/\r\n|\r|\n/)) {
    const r = raw.replace(/\s+$/, ''), t = r.trim();
    if (!t) continue;
    if (!out.length && OTSIKKO_RE.test(t)) { if (!/^Exported/i.test(t)) otsikko = otsikko ? otsikko + ' ' + t : t; continue; }
    let m;
    if ((m = ALKU_HENKILO.exec(r)) && !JATKO_RE.test(r)) out.push({ laji: 'h', sp: +m[1], x: null, teksti: m[2] });
    else if (/^\s*[└├+]/.test(r) && (m = ALKU_PUOLISO.exec(r))) out.push({ laji: 'p', ex: !!m[1], x: null, teksti: m[2] });
    else if (out.length) out[out.length - 1].teksti = liitaRivi(out[out.length - 1].teksti, t);
  }
  return { merkinnat: out, otsikko, pdf: false };
}
/**
 * PDF:n tekstipalat merkinnöiksi. sivut = [[{ str, x, y, w, h }]] (pdf.js: transform[4], transform[5], width, height).
 * Genin raporteissa nimi on isommalla kirjasimella kuin tiedot, joten uusi merkintä alkaa rivistä, jonka
 * ensimmäinen pala on tavallista suurempi. Rivin x-koordinaatti (sisennys) säilytetään.
 */
function geniMerkinnatPdf(sivut, metaOtsikko) {
  const hc = new Map();
  for (const s of sivut) for (const it of s) if (it.str && it.str.trim()) { const k = Math.round(it.h * 10) / 10; hc.set(k, (hc.get(k) || 0) + it.str.length); }
  const perusH = ([...hc.entries()].sort((a, b) => b[1] - a[1])[0] || [0])[0];
  const rivita = (tiukka) => {
    const out = [];
    let otsikko = '';
    sivut.forEach((sivu, si) => {
      const lines = [];
      for (const it of sivu) {
        if (!it.str) continue;
        let L = null;
        for (const l of lines) if (Math.abs(l.y - it.y) < 2) { L = l; break; }
        if (!L) lines.push(L = { y: it.y, its: [] });
        L.its.push(it);
      }
      lines.sort((a, b) => b.y - a.y);
      for (const L of lines) {
        L.its.sort((a, b) => a.x - b.x);
        let t = '', end = null;
        for (const it of L.its) { if (end != null && it.x - end > 0.8 && !/\s$/.test(t) && !/^\s/.test(it.str)) t += ' '; t += it.str; end = it.x + it.w; }
        t = t.replace(/\s+/g, ' ').trim();
        if (!t) continue;
        const first = L.its.find(i => i.str.trim());
        if (!out.length) {                                   // otsikko ja "Exported from Geni.com …"
          if (first.h > perusH + 2) { otsikko = otsikko ? otsikko + ' ' + t : t; continue; }
          if (/^Exported/i.test(t)) continue;
        }
        const alku = !tiukka || first.h > perusH + 0.4;
        let m;
        if (alku && (m = ALKU_HENKILO.exec(t)) && !JATKO_RE.test(t)) out.push({ laji: 'h', sp: +m[1], x: first.x, teksti: m[2], sivu: si + 1 });
        else if (alku && /^[└├+]/.test(t) && (m = ALKU_PUOLISO.exec(t))) out.push({ laji: 'p', ex: !!m[1], x: first.x, teksti: m[2], sivu: si + 1 });
        else if (out.length) out[out.length - 1].teksti = liitaRivi(out[out.length - 1].teksti, t);
      }
    });
    return { merkinnat: out, otsikko: metaOtsikko || otsikko, pdf: true };
  };
  const r = rivita(true);
  return r.merkinnat.length >= 2 ? r : rivita(false);
}
// Merkinnän nimi ja tapahtumat: "Kaisa Isakintytär Kukkola b. 3. huhtikuuta 1813, Inkerilä, …; d. …; m. …"
function geniHenkilo(teksti) {
  const body = teksti.replace(/\s+/g, ' ').trim();
  const mm = /(^|\s)(s|k|b|d|h|m|v|bapt|bur|kast|haud)\.\s/.exec(body);
  let nimi = (mm ? body.slice(0, mm.index) : body).trim();
  const tapOsa = mm ? body.slice(mm.index) : '';
  nimi = nimi.replace(/[,;]?\s*[♀-♟☀-⛿†*]+\s*$/u, '').replace(/[,;]\s*$/, '').trim();
  const tapahtumat = [];
  const re = /(?:^|;)\s*(s|k|b|d|h|m|v|bapt|bur|kast|haud)\.\s+([^;]*)/g;
  let e;
  while ((e = re.exec(tapOsa))) {
    const ty = GENI_MERKIT[e[1].toLowerCase()];
    let loput = e[2].trim(), d = null;
    const p = lueTekstiPvm(loput);
    if (p) { d = p[0]; loput = p[1]; }
    loput = loput.replace(/^[,\s–-]+/, '').trim();
    const osat = loput ? loput.split(',').map(s => s.trim()).filter(Boolean) : [];
    tapahtumat.push({ tyyppi: ty, pvm: d, paikka: osat.length ? teePaikka(osat, null, null, null, null) : null });
  }
  const v = ty => { const t = tapahtumat.find(x => x.tyyppi === ty); return t && t.pvm ? t.pvm.vuosi : null; };
  return { nimi, tapahtumat, sy: v('synt') ?? v('kaste'), ky: v('kuol') ?? v('haud'), vy: v('vihk'), sp: sukupuoliNimesta(nimi) };
}
// Patronyymin kanta ("Tanelintytär" -> "tan", "Isaacsdr" -> "isa") isän etunimen vertailuun
function patronyymiKanta(nimi) {
  for (const w of fold(nimi).split(/[\s,]+/)) {
    const m = /^(.+?)(npoika|ntytär|poika|tytär|sson|son|sdotter|dotter|sdr|dr)$/.exec(w);
    if (m && m[1].length >= 3) return fuzzyKey(m[1]).slice(0, 3);
  }
  return '';
}
const etuKanta = h => fuzzyKey((h.etu || h.nimi || '').split(/\s+/)[0] || '').slice(0, 3);

function jasennaGeniRaportti(lahto) {
  const { merkinnat, otsikko, pdf } = lahto;
  const jalk = merkinnat.some(m => m.laji === 'p') || /jälkeläi|descendant|efterkomm|nachkomm/i.test(otsikko || '');
  const H = new Map(), T = [], varoitukset = [], epavarmat = [];
  const avaimet = new Map(), vuodet = new Map();
  let nro = 0, toistot = 0;
  const luo = (g) => {
    const nimi = g.nimi;
    const pv = ty => { const e = g.tapahtumat.find(t => t.tyyppi === ty); return e && e.pvm ? e.pvm.teksti : ''; };
    const nn = /^(n\.?\s?n\.?|nn|tuntematon|unknown)(\s|$)/i.test(nimi);
    const avain = nn || (!pv('synt') && !pv('kuol')) ? null : fold(nimi) + '|' + pv('synt') + '|' + pv('kuol');
    if (avain && avaimet.has(avain)) { toistot++; return H.get(avaimet.get(avain)); }
    const id = 't' + (++nro);
    const sanat = nimi.split(',')[0].replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
    const h = { id, etu: sanat.length > 1 ? sanat.slice(0, -1).join(' ') : sanat.join(' '), suku: sanat.length > 1 ? sanat[sanat.length - 1] : '', avio: '', nimi: nimi || '(nimetön)', sp: g.sp, isa: null, aiti: null, puolisot: new Set(), lapset: new Set(), tap: [] };
    H.set(id, h);
    if (avain) avaimet.set(avain, id);
    vuodet.set(id, { s: g.sy, k: g.ky });
    for (const t of g.tapahtumat) if (t.tyyppi !== 'vihk') T.push({ tyyppi: t.tyyppi, henkilot: [id], pvm: t.pvm, paikka: t.paikka, lisa: '', tapahtui: true });
    return h;
  };
  const liita = (lapsi, vanh, rooli) => {
    if (!vanh || lapsi === vanh) return;
    if (!lapsi[rooli]) { lapsi[rooli] = vanh.id; vanh.lapset.add(lapsi.id); }
  };
  const parit = (a, b) => { if (a && b && a !== b) { a.puolisot.add(b.id); b.puolisot.add(a.id); } };
  const vastakkainen = sp => sp === 'M' ? 'F' : sp === 'F' ? 'M' : '';

  if (!jalk) {
    // --- esivanhempiraportti ---
    const viimeisin = [];
    for (const m of merkinnat) {
      if (m.laji !== 'h') continue;
      const g = geniHenkilo(m.teksti);
      const lapsiH = m.sp > 1 ? viimeisin[m.sp - 1] : null;
      // Sukukadossa sama haara toistuu raportissa. Päiväämätön vanhempi (esim. "Lauri Jauhiainen", "N.N.")
      // tunnistetaan samaksi, jos lapsella on jo saman niminen vanhempi.
      let h = null;
      if (lapsiH) for (const r of ['isa', 'aiti']) { const e = lapsiH[r] && H.get(lapsiH[r]); if (e && fold(e.nimi) === fold(g.nimi)) { h = e; toistot++; } }
      if (!h) h = luo(g);
      if (!h.sukupolvi) h.sukupolvi = m.sp;
      if (lapsiH && lapsiH !== h) {
        let rooli = h.sp === 'F' ? 'aiti' : h.sp === 'M' ? 'isa' : (lapsiH.isa ? 'aiti' : 'isa');
        if (lapsiH[rooli] && lapsiH[rooli] !== h.id) rooli = rooli === 'isa' ? 'aiti' : 'isa';
        if (!lapsiH[rooli]) {
          liita(lapsiH, h, rooli);
          if (!h.sp) h.sp = rooli === 'isa' ? 'M' : 'F';
          const toinen = lapsiH[rooli === 'isa' ? 'aiti' : 'isa'];
          if (toinen) parit(h, H.get(toinen));
        }
      }
      viimeisin[m.sp] = h; viimeisin.length = m.sp + 1;
    }
  } else {
    // --- jälkipolviraportti ---
    const gx = new Map();                      // sukupolvi -> sisennys (PDF)
    for (const m of merkinnat) if (m.laji === 'h' && m.x != null) { if (!gx.has(m.sp)) gx.set(m.sp, []); gx.get(m.sp).push(m.x); }
    const tasoX = x => { let b = null, bd = Infinity; for (const [g, xs] of gx) { const med = xs.slice().sort((a, c) => a - c)[Math.floor(xs.length / 2)]; if (Math.abs(med - x) < bd) { bd = Math.abs(med - x); b = g; } } return bd < 6 ? b : null; };
    const vh = [], puol = [], epav = [];
    let edellinenTaso = null;
    // Tekstiversio: kenen puoliso? Vaihtoehdot A = edellinen henkilö, B = seuraavien lasten vanhempi.
    const uskottavuus = (P, S) => {
      if (!P) return 99;
      const pv = vuodet.get(P.id) || {}; let s = 0;
      if (S.vy && pv.s && S.vy < pv.s + 14) s += 20;          // vihitty ennen kuin henkilö oli 14-vuotias
      if (S.vy && pv.k && S.vy > pv.k + 1) s += 20;           // vihitty henkilön kuoleman jälkeen
      if (S.sy && pv.s) { const d = Math.abs(S.sy - pv.s); s += d > 45 ? 15 : d > 30 ? 8 : 0; }
      if (S.sp && P.sp && S.sp === P.sp) s += 6;
      return s;
    };
    for (let i = 0; i < merkinnat.length; i++) {
      const m = merkinnat[i];
      if (m.laji === 'h') {
        const g = m.sp, h = luo(geniHenkilo(m.teksti));
        if (!h.sukupolvi) h.sukupolvi = g;
        const P = g > 1 ? vh[g - 1] : null;
        if (P && P !== h) {
          const S = puol[g - 1] || null;
          let pm = P.sp || vastakkainen(S && S.sp);
          if (!pm && S) { const pk = patronyymiKanta(h.nimi); if (pk && pk === etuKanta(P)) pm = 'M'; else if (pk && pk === etuKanta(S)) pm = 'F'; }
          if (!P.sp && pm) P.sp = pm;
          if (S && !S.sp && P.sp) S.sp = vastakkainen(P.sp);
          const [isa, aiti] = P.sp === 'F' ? [S, P] : [P, S];
          liita(h, isa, 'isa'); liita(h, aiti, 'aiti');
          if (epav[g - 1]) epavarmat.push({ laji: 'lapsi', lapsi: h.nimi, vanhemmat: [P.nimi, S ? S.nimi : ''].join(' ja '), syy: epav[g - 1] });
        }
        vh[g] = h; vh.length = g + 1; puol.length = g + 1; puol[g] = null; epav.length = g + 1; epav[g] = '';
        edellinenTaso = g;
      } else {
        const gS = geniHenkilo(m.teksti);
        let L = null, syy = '';
        if (m.x != null) L = tasoX(m.x);
        if (L == null) {
          const A = edellinenTaso;
          let j = i + 1; while (j < merkinnat.length && merkinnat[j].laji !== 'h') j++;
          const g2 = j < merkinnat.length ? merkinnat[j].sp : null;
          const B = g2 != null && A != null && g2 - 1 < A ? g2 - 1 : null;
          L = A;
          if (B != null && vh[B]) {
            const seur = j < merkinnat.length ? geniHenkilo(merkinnat[j].teksti) : null;
            let pA = uskottavuus(vh[A], gS), pB = uskottavuus(vh[B], gS);
            // B:n aiempi puoliso kuollut ennen seuraavan lapsen syntymää -> lapset ovat uuden puolison
            const ed = puol[B], edk = ed ? (vuodet.get(ed.id) || {}).k : null;
            if (seur && seur.sy && edk && seur.sy > edk + 1) pA += 15;
            if (seur && seur.sy && gS.sy && seur.sy < gS.sy + 12) pB += 15;     // puoliso liian nuori seuraavan lapsen vanhemmaksi
            if (pB < pA) L = B;
            if (Math.abs(pA - pB) < 5) syy = `puolisorivin "${gS.nimi}" omistaja epävarma (${vh[A].nimi} tai ${vh[B].nimi})`;
            else if (L === B) syy = '';
            if (L === B) epavarmat.push({ laji: 'puoliso', puoliso: gS.nimi, valittu: vh[B].nimi, vaihtoehto: vh[A].nimi, varma: !syy });
          }
        }
        const P = L != null ? vh[L] : null;
        const S = luo(gS);
        if (P && P !== S) {
          parit(P, S);
          if (!S.sp && P.sp) S.sp = vastakkainen(P.sp); else if (!P.sp && S.sp) P.sp = vastakkainen(S.sp);
          const v = gS.tapahtumat.find(t => t.tyyppi === 'vihk');
          if (v && (v.pvm || v.paikka)) T.push({ tyyppi: 'vihk', henkilot: [P.id, S.id], pvm: v.pvm, paikka: v.paikka, lisa: '', tapahtui: true });
        }
        if (L != null) { puol[L] = S; epav[L] = syy; vh.length = L + 1; puol.length = L + 1; epav.length = L + 1; }
        edellinenTaso = L;
      }
    }
  }
  if (!H.size) varoitukset.push('Tiedostosta ei löytynyt henkilöitä.');
  const ep = epavarmat.filter(e => e.laji === 'lapsi').length;
  if (ep) varoitukset.push(`${ep} lapsen toinen vanhempi on epävarma, koska tekstimuotoisesta jälkipolviraportista ei näe, kenen puoliso rivi on. PDF-versiosta suhteet luetaan sisennyksen avulla varmemmin.`);
  const laji = jalk ? 'jälkipolviraportti' : 'esivanhempiraportti';
  return { muoto: `Genin ${laji} (${pdf ? 'PDF' : 'teksti'})`, henkilot: H, tapahtumat: T, varoitukset, epavarmat, jalkipolvet: jalk, otsikko, toistot };
}
function jasennaGeniTeksti(teksti) { return jasennaGeniRaportti(geniMerkinnatTekstista(teksti)); }
function jasennaGeniPdf(sivut, metaOtsikko) {
  const lahto = geniMerkinnatPdf(sivut, metaOtsikko);
  if (lahto.merkinnat.filter(m => m.laji === 'h').length < 2) return { virhe: 'PDF-tiedostosta ei löytynyt Genin esivanhempi- tai jälkipolviraportin rivejä (esim. "1. Nimi s. …"). Skannattuja PDF-tiedostoja ei voi lukea.' };
  return jasennaGeniRaportti(lahto);
}

/* ---------------- Tiedoston tunnistus ja jäsennys ---------------- */
function onkoPdf(nimi, b) { return String(nimi || '').toLowerCase().endsWith('.pdf') || (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46); }
/* ---------------- CSV-tiedostot ----------------
   Sarakkeet tunnistetaan otsikkorivin nimistä. Kaksi muotoa:
   1) henkilö riviä kohden: Nimi, Sukupolvi ja tapahtumakohtaiset sarakkeet, esim. YSJ.fi:n Genistä hakema luettelo
      esipolvien synnyinpaikoista (Synnyinaika, Synnyinpaikka, Synnyinpaikan koordinaatit, Asuin- tai hautapaikka …)
   2) tapahtuma riviä kohden: Nimi, Tapahtuma, Aika, Paikka (tai Kylä ja Pitäjä) ja koordinaatit, esim. Sukukartan oma CSV-vienti.
   CSV-tiedostossa ei ole sukulaisuussuhteita. Lähteen koordinaatit ovat varalla: kartalle sijoitetaan kyläaineistosta
   tunnistettu paikka, ja koordinaatteja käytetään vain, jos paikkaa ei tunnisteta (ks. paikka.koordVara). */
const GENI_SUOMI = [61.92411, 25.74815];      // Genin (Googlen) oletussijainti paikalle "Finland"
function lueCsvRivit(teksti) {
  teksti = teksti.replace(/^﻿/, '');
  const eka = teksti.split(/\r?\n/, 1)[0] || '';
  const laske = ch => { let n = 0, q = false; for (const c of eka) { if (c === '"') q = !q; else if (c === ch && !q) n++; } return n; };
  const erotin = [',', ';', '\t'].map(c => [c, laske(c)]).sort((a, b) => b[1] - a[1])[0][0];
  const rivit = []; let rivi = [], kentta = '', q = false;
  for (let i = 0; i < teksti.length; i++) {
    const c = teksti[i];
    if (q) { if (c === '"') { if (teksti[i + 1] === '"') { kentta += '"'; i++; } else q = false; } else kentta += c; continue; }
    if (c === '"' && kentta.trim() === '') { q = true; kentta = ''; continue; }
    if (c === erotin) { rivi.push(kentta); kentta = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') { rivi.push(kentta); rivit.push(rivi); rivi = []; kentta = ''; continue; }
    kentta += c;
  }
  if (kentta !== '' || rivi.length) { rivi.push(kentta); rivit.push(rivi); }
  return { rivit: rivit.filter(r => r.some(v => v.trim() !== '')), erotin };
}
const CSV_TYYPIT = [
  ['asha', /asuin-?\s+tai\s+hauta|residence or burial/],
  ['synt', /synnyin|syntymä|syntynyt|birth|born/],
  ['kaste', /kaste|kastettu|bapti|christen/],
  ['vihk', /vihki|vihitty|avioliit|marriage|married/],
  ['kuol', /kuolin|kuolema|kuollut|death|died/],
  ['haud', /hautaus|hauta|haudattu|burial|buried/],
  ['asui', /asuin|asui|residence|resided/]
];
function csvSarake(otsikko) {
  const f = fold(otsikko).replace(/\s+/g, ' ').trim();
  if (/^(sukupolvi|generation|gen\.?|polvi)$/.test(f)) return { rooli: 'sukupolvi' };
  if (/^(sukupuoli|sex|gender)$/.test(f)) return { rooli: 'sukupuoli' };
  if (/^(id|tunniste|tunnus|henkilön tunniste|person id)$/.test(f)) return { rooli: 'id' };
  if (/^(etunimi|etunimet|first names?|given names?|forenames?)$/.test(f)) return { rooli: 'etunimi' };
  if (/^(sukunimi|surname|last name|family name)$/.test(f)) return { rooli: 'sukunimi' };
  if (/^(nimi|name|henkilö|henkilo|koko nimi|full name|person|henkilön nimi)$/.test(f)) return { rooli: 'nimi' };
  if (/^(tapahtuma|tapahtumatyyppi|tapahtuman tyyppi|event|event type|tyyppi|type)$/.test(f)) return { rooli: 'tyyppi' };
  const kentta = /koordinaat|coordinat/.test(f) ? 'koord' : /leveys|latitude|^lat\b/.test(f) ? 'lat' : /pituus|longitude|^lon\b|^lng\b/.test(f) ? 'lon'
    : /^(kylä|village)$/.test(f) ? 'kyla' : /^(pitäjä|seurakunta|parish|kunta|municipality)$/.test(f) ? 'pitaja'
    : /paikka|place|location/.test(f) ? 'paikka' : /aika|päivä|pvm|date|vuosi|year/.test(f) ? 'pvm' : null;
  const ty = CSV_TYYPIT.find(([, re]) => re.test(f));
  if (ty) return { rooli: 'tapahtuma', tyyppi: ty[0], kentta: kentta || 'pvm' };
  if (kentta) return { rooli: 'yleinen', kentta };
  return null;
}
function csvTyyppi(s) {
  const lisa = ((/\((.*?)\)/.exec(s) || [])[1] || '').trim();
  const f = fold(String(s).replace(/\(.*?\)/g, ' ')).replace(/\s+/g, ' ').trim();
  for (const [k, t] of Object.entries(TYYPIT)) if (fold(t.nimi) === f) return { tyyppi: k, lisa };
  const g = { birt: 'synt', syntynyt: 'synt', chr: 'kaste', bapm: 'kaste', baptism: 'kaste', christening: 'kaste', kastettu: 'kaste', marr: 'vihk', vihitty: 'vihk',
    deat: 'kuol', kuollut: 'kuol', buri: 'haud', haudattu: 'haud', resi: 'asui', asui: 'asui', engagement: 'kihl', divorce: 'ero' }[f];
  if (g) return { tyyppi: g, lisa: '' };
  const ty = CSV_TYYPIT.find(([, re]) => re.test(f));
  return ty ? { tyyppi: ty[0], lisa: '' } : { tyyppi: 'muu', lisa: String(s).trim() };
}
function lueCsvPvm(s) {
  const alku = String(s || '').trim();
  let t = alku;
  if (!t || /^(lisää|add|-|–|\?+)$/i.test(t)) return null;
  t = t.replace(/^(ennen|jälkeen|before|after)\s+(noin|n\.|ca\.?|c\.|about|abt\.?)\s+/i, '$1 ');
  let m = /^(noin|n\.|ca\.?|ennen|jälkeen)?\s*(\d{1,2})\.(\d{3,4})$/i.exec(t);                       // 7.1600 = heinäkuu 1600
  if (m) return pvm(+m[3], +m[2] >= 1 && +m[2] <= 12 ? +m[2] : null, null, tarkFi(m[1]), alku);
  m = /^(noin|n\.|ca\.?|ennen|jälkeen)?\s*(\d{1,2}|\?\?)\.(\d{1,2}|\?\?)\.(\d{3,4})$/i.exec(t);      // 19.??.1641
  if (m) { const kk = /\d/.test(m[3]) ? +m[3] : null; return pvm(+m[4], kk, kk && /\d/.test(m[2]) ? +m[2] : null, tarkFi(m[1]), alku); }
  m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(t);                                                    // ISO 1700-05-03
  if (m) return pvm(+m[1], +m[2], m[3] ? +m[3] : null, '', alku);
  if (/^\s*(abt|bef|aft|est|cal|bet|from)\b|^\d{1,2}\s+[a-z]{3}\s+\d{3,4}$/i.test(t)) { const g = lueGedPvm(t); if (g && g.vuosi != null) return g; }
  const r = lueTekstiPvm(t);
  if (r) return r[0];
  m = /\b(\d{4})\b/.exec(t);
  return pvm(m ? +m[1] : null, null, null, '', alku);
}
function lueCsvKoord(s) {
  const m = /(-?\d{1,3}(?:[.,]\d+)?)\s*[\s;,]\s*(-?\d{1,3}(?:[.,]\d+)?)/.exec(String(s || ''));
  if (!m) return null;
  let a = +m[1].replace(',', '.'), b = +m[2].replace(',', '.');
  if (Math.abs(a) <= 40 && b >= 50 && b <= 75) [a, b] = [b, a];                // pituus ensin
  if (!isFinite(a) || !isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return [a, b];
}
const lueLuku = s => { const t = String(s || '').trim().replace(',', '.'); return t && isFinite(+t) ? +t : null; };
// Paikka CSV:n tekstistä. Koordinaatit ovat varalla, joten sama paikannimi on sama paikka koordinaateista riippumatta.
// Pelkän maan tai maakunnan ("Finland") koordinaatit pidetään erillään, koska niistä voi päätellä vain alueen.
function csvPaikka(teksti, kyla, pitaja, koord) {
  teksti = String(teksti || '').trim(); kyla = String(kyla || '').trim(); pitaja = String(pitaja || '').trim();
  const lat = koord ? koord[0] : null, lon = koord ? koord[1] : null;
  const osat = teksti ? teksti.split(/\s*,\s*/).filter(Boolean) : kyla ? [kyla] : [];
  const pit = !teksti && pitaja ? pitaja : null;
  if (!osat.length && !pit) return lat != null ? teePaikka([], null, null, lat, lon) : null;
  let p = teePaikka(osat, pit, null, lat, lon);
  if (!p || !p.teksti) {   // vain maa ("Finland")
    const t = teksti || kyla;
    p = { osat: [], pitaja: null, maa: null, lat, lon, teksti: t, avain: fold(t) + (lat != null ? ` @${lat},${lon}` : ''), suomi: true };
  } else if (lat != null && !(osat.every(onPelkkaAlue) && !pit)) p.avain = fold(p.teksti);
  if (lat != null) {
    p.koordVara = true;
    if (Math.abs(lat - GENI_SUOMI[0]) < 1e-4 && Math.abs(lon - GENI_SUOMI[1]) < 1e-4) p.koordOletus = true;
  }
  return p;
}
function csvSukupuoli(s, nimi) {
  const f = fold(s || '');
  if (/^(m|mies|male|man|poika|isä)$/.test(f)) return 'M';
  if (/^(f|n|nainen|female|woman|tytär|äiti)$/.test(f)) return 'F';
  return sukupuoliNimesta(nimi);
}
function onkoCsv(teksti) {
  const eka = teksti.replace(/^﻿/, '').split(/\r?\n/, 1)[0] || '';
  return /[,;\t]/.test(eka) && /(^|[,;\t"])\s*"?(nimi|name|henkilö|sukupolvi|etunimi|sukunimi)"?\s*([,;\t"]|$)/i.test(eka);
}
function jasennaCsv(teksti) {
  const { rivit, erotin } = lueCsvRivit(teksti);
  if (rivit.length < 2) return { virhe: 'CSV-tiedostossa ei ole otsikkorivin lisäksi yhtään riviä.' };
  const ots = rivit[0].map(x => x.trim());
  const SA = ots.map(csvSarake);
  const idx = r => SA.findIndex(x => x && x.rooli === r);
  const iNimi = idx('nimi'), iEtu = idx('etunimi'), iSuku = idx('sukunimi'), iPolvi = idx('sukupolvi'), iSx = idx('sukupuoli'), iId = idx('id'), iTy = idx('tyyppi');
  if (iNimi < 0 && iEtu < 0 && iSuku < 0) return { virhe: `CSV-tiedostosta ei löytynyt nimisaraketta (esim. "Nimi"). Sarakkeet: ${ots.join(', ')}.` };
  const ryhmat = new Map(), yl = {};
  SA.forEach((x, i) => {
    if (!x) return;
    if (x.rooli === 'tapahtuma') { const g = ryhmat.get(x.tyyppi) || {}; if (g[x.kentta] == null) g[x.kentta] = i; ryhmat.set(x.tyyppi, g); }
    else if (x.rooli === 'yleinen' && yl[x.kentta] == null) yl[x.kentta] = i;
  });
  const pitka = iTy >= 0;
  if (!pitka && !ryhmat.size) return { virhe: `CSV-tiedostosta ei löytynyt tapahtumasarakkeita (esim. "Synnyinaika" ja "Synnyinpaikka" tai "Tapahtuma", "Aika" ja "Paikka"). Sarakkeet: ${ots.join(', ')}.` };
  const kaytetty = new Set(SA.map((x, i) => x && (x.rooli !== 'yleinen' || pitka) ? i : -1).filter(i => i >= 0));
  const H = new Map(), T = [], avaimet = new Map(), varoitukset = [];
  let toistot = 0, nro = 0, yksityisia = 0, vainAlue = 0;
  const arvo = (r, i) => i != null && i >= 0 && i < r.length ? r[i].trim() : '';
  const nimiRivilta = r => arvo(r, iNimi) || [arvo(r, iEtu), arvo(r, iSuku)].filter(Boolean).join(' ');
  const uusiHenkilo = (nimi, r) => {
    const sanat = nimi.replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
    const polvi = iPolvi >= 0 ? parseInt(arvo(r, iPolvi), 10) : NaN;
    const h = { id: 'c' + (++nro), etu: arvo(r, iEtu) || (sanat.length > 1 ? sanat.slice(0, -1).join(' ') : sanat.join(' ')), suku: arvo(r, iSuku) || (sanat.length > 1 ? sanat[sanat.length - 1] : ''),
      avio: '', nimi: nimi || '(nimetön)', sp: csvSukupuoli(arvo(r, iSx), nimi), isa: null, aiti: null, puolisot: new Set(), lapset: new Set(), tap: [] };
    if (isFinite(polvi)) h.sukupolvi = polvi;
    H.set(h.id, h);
    return h;
  };
  const yksityinen = nimi => /^(yksityinen|private|privat)(\s|$)/i.test(nimi);
  const nn = nimi => /^(n\.?\s?n\.?|nn|tuntematon|unknown|\(no name\))(\s|$)/i.test(nimi);
  const tapahtuma = (tyyppi, ids, pvmT, paikkaT, kyla, pitaja, koord, lisa) => {
    const d = lueCsvPvm(pvmT), p = csvPaikka(paikkaT, kyla, pitaja, koord);
    if (!d && !p) return;
    if (p && p.teksti && !p.pitaja && p.osat.every(onPelkkaAlue)) vainAlue++;
    T.push({ tyyppi, henkilot: ids, pvm: d, paikka: p, lisa: lisa || '', tapahtui: true });
  };
  const koordRyhmasta = (r, g) => g.koord != null ? lueCsvKoord(arvo(r, g.koord)) : (g.lat != null && g.lon != null && lueLuku(arvo(r, g.lat)) != null && lueLuku(arvo(r, g.lon)) != null ? [lueLuku(arvo(r, g.lat)), lueLuku(arvo(r, g.lon))] : null);
  if (!pitka) {
    // henkilö riviä kohden
    for (const r of rivit.slice(1)) {
      const nimi = nimiRivilta(r);
      if (!nimi && [...ryhmat.values()].every(g => !arvo(r, g.pvm) && !arvo(r, g.paikka))) continue;
      if (yksityinen(nimi)) { yksityisia++; continue; }
      const data = [...ryhmat.values()].map(g => [arvo(r, g.pvm), arvo(r, g.paikka), arvo(r, g.kyla), arvo(r, g.pitaja)].join('|')).join('#');
      const avain = !nn(nimi) && /[^|#]/.test(data) ? fold(nimi) + '#' + data : null;   // sukukadossa sama esivanhempi voi toistua
      if (avain && avaimet.has(avain)) { toistot++; continue; }
      const h = uusiHenkilo(nimi, r);
      if (avain) avaimet.set(avain, h.id);
      for (const [tyyppi, g] of ryhmat) tapahtuma(tyyppi, [h.id], arvo(r, g.pvm), arvo(r, g.paikka), arvo(r, g.kyla), arvo(r, g.pitaja), koordRyhmasta(r, g));
    }
  } else {
    // tapahtuma riviä kohden: henkilöt tunnistetaan tunnisteesta tai nimestä (ja sukupolvesta). Ilman tunnistetta
    // saman niminen henkilö, jolle tulee toinen syntymä tai kaste, on eri henkilö.
    const kenet = new Map(), syntynyt = new Set();
    for (const r of rivit.slice(1)) {
      const nimi = nimiRivilta(r), ty = csvTyyppi(arvo(r, iTy));
      if (!nimi) continue;
      const nimet = ['vihk', 'kuul', 'kihl', 'ero'].includes(ty.tyyppi) && / ja | and | & /.test(nimi) ? nimi.split(/ ja | and | & /).map(x => x.trim()).filter(Boolean) : [nimi];
      if (iId < 0 && nimet.some(yksityinen)) { yksityisia++; continue; }
      const synt = ty.tyyppi === 'synt' || ty.tyyppi === 'kaste';
      // Usean henkilön rivillä ("A ja B") tunnisteetkin ovat muodossa "x ja y" (Sukukartan oma CSV)
      const tunn = iId >= 0 ? String(arvo(r, iId) || '').split(/ ja | and | & /).map(x => x.trim()) : [];
      const ids = nimet.map((n, ni) => {
        const tunniste = iId >= 0 && (nimet.length === 1 ? arvo(r, iId) : tunn.length === nimet.length ? tunn[ni] : '');
        const k = tunniste ? 'id:' + tunniste : 'n:' + fold(n) + '|' + arvo(r, iPolvi);
        if (!kenet.has(k) || (!tunniste && synt && syntynyt.has(kenet.get(k)))) kenet.set(k, uusiHenkilo(n, r).id);
        const id = kenet.get(k);
        if (synt) syntynyt.add(id);
        return id;
      });
      tapahtuma(ty.tyyppi, ids, arvo(r, yl.pvm), arvo(r, yl.paikka), arvo(r, yl.kyla), arvo(r, yl.pitaja), koordRyhmasta(r, yl), ty.lisa);
    }
  }
  // Esipolviluettelossa sukupolvi kertoo, kuinka monta sukupolvea vanhempi henkilö on kuin luettelon juuri (sukupolvi 1).
  // Syntymävuoden yläraja henkilöille, joilla ei ole vuotta: juuri on syntynyt viimeistään 70 vuotta per sukupolvi
  // tunnetun esivanhemman jälkeen, ja sukupolvi g on syntynyt vähintään 12 vuotta per sukupolvi ennen juurta.
  const sy = new Map();
  for (const t of T) if ((t.tyyppi === 'synt' || t.tyyppi === 'kaste') && t.pvm && t.pvm.vuosi != null && t.pvm.tarkkuus !== 'jälkeen') { const id = t.henkilot[0]; sy.set(id, Math.min(sy.get(id) ?? Infinity, t.pvm.vuosi)); }
  const pol = [...H.values()].filter(h => h.sukupolvi != null && sy.has(h.id));
  const ka = g => { const v = pol.filter(h => h.sukupolvi === g).map(h => sy.get(h.id)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const gs = [...new Set(pol.map(h => h.sukupolvi))].sort((a, b) => a - b);
  const esipolvet = gs.length >= 2 && ka(gs[gs.length - 1]) < ka(gs[0]) - 20;
  if (esipolvet) {
    let R = Infinity;
    for (const h of pol) R = Math.min(R, sy.get(h.id) + 70 * (h.sukupolvi - 1));
    for (const h of H.values()) if (h.sukupolvi != null && !sy.has(h.id)) h.syntYlaraja = R - 12 * (h.sukupolvi - 1);
  }
  varoitukset.push('CSV-tiedostossa ei ole sukulaisuussuhteita, joten sukuhaarat eivät ole käytettävissä.');
  if (T.some(t => t.paikka && t.paikka.koordVara)) varoitukset.push('Lähteen koordinaatit ovat varalla: kartalle sijoitetaan kyläaineistosta tunnistettu paikka, ja koordinaatteja käytetään vain, jos paikkaa ei tunnisteta. Paikan tiedoista voi valita Käytä lähteen koordinaatteja.');
  if (vainAlue) varoitukset.push(`${vainAlue} tapahtuman paikkana on vain maa tai maakunta (esim. "Finland"). Niitä ei sijoiteta kartalle, koska lähteen koordinaatit osoittavat silloin vain alueen keskipisteeseen.`);
  if (T.some(t => t.tyyppi === 'asha')) varoitukset.push('Sarakkeen "Asuin- tai hautapaikka" paikat ovat omana tapahtumanaan, koska lähteestä ei näe, onko kyse asuin- vai hautapaikasta.');
  if (yksityisia) varoitukset.push(`${yksityisia} yksityiseksi merkittyä henkilöä jätettiin pois.`);
  const kayttamatta = ots.filter((o, i) => o && !kaytetty.has(i));
  if (kayttamatta.length) varoitukset.push(`Sarakkeita ei käytetty: ${kayttamatta.join(', ')}.`);
  const ysj = iPolvi >= 0 && ryhmat.has('synt') && ryhmat.get('synt').koord != null;
  return { muoto: ysj ? 'YSJ.fi: esipolvien synnyinpaikat (CSV)' : `CSV-taulukko (${pitka ? 'tapahtuma' : 'henkilö'} riviä kohden)`, henkilot: H, tapahtumat: T, varoitukset, toistot, erotin };
}

function jasennaTiedosto(nimi, bytes) {
  const n = String(nimi || '').toLowerCase();
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (onkoPdf(nimi, b)) return { pdf: true };          // PDF luetaan pdf.js:llä (asynkroninen), ks. jasennaGeniPdf
  const { teksti, merkisto } = dekoodaa(b);
  let res;
  if (/^\s*0\s+HEAD\b/.test(teksti.replace(/^﻿/, '').slice(0, 200)) || n.endsWith('.ged') || n.endsWith('.gedcom')) res = jasennaGedcom(teksti, nimi);
  else if (onkoGeniTeksti(teksti)) res = jasennaGeniTeksti(teksti);
  else if (n.endsWith('.csv') || n.endsWith('.tsv') || onkoCsv(teksti)) { res = jasennaCsv(teksti); if (res.virhe) return res; }
  else return { virhe: 'Tiedostomuotoa ei tunnistettu. Tuetut muodot: GEDCOM (.ged), Genin esivanhempi- ja jälkipolviraportit (PDF tai teksti) ja CSV-taulukot.' };
  res.merkisto = merkisto;
  return res;
}

/* ---------------- Elävät henkilöt ---------------- */
// Henkilö arvioidaan eläväksi, jos hänellä ei ole kuolin- tai hautaustietoa ja hän on syntynyt alle 100 vuotta sitten
// tai syntymävuotta ei voi päätellä edes sukulaisista. elavat() vain laskee joukon (käyttöliittymä näyttää elävät
// oletuksena ja piilottaa ne valinnalla); poistaElavat() poistaa elävät ja heitä koskevat tapahtumat aineistosta.
function laskeElavat(L, nyt) {
  nyt = nyt || new Date().getFullYear();
  const H = L.henkilot, raja = nyt - 100;
  const kuollut = new Set(), B = new Map();
  for (const t of L.tapahtumat) {
    for (const id of t.henkilot) {
      if ((t.tyyppi === 'kuol' || t.tyyppi === 'haud') && t.tapahtui) kuollut.add(id);
      const y = t.pvm && t.pvm.vuosi;
      if (y == null) continue;
      if (t.tyyppi === 'synt' || t.tyyppi === 'kaste') { if (!B.has(id) || B.get(id).taso > 0 || y < B.get(id).y) B.set(id, { y, taso: 0 }); }
      else if (t.tyyppi === 'vihk' || t.tyyppi === 'kuul' || t.tyyppi === 'kihl') { if (!B.has(id) || (B.get(id).taso > 1 || (B.get(id).taso === 1 && y - 25 < B.get(id).y))) B.set(id, { y: y - 25, taso: 1 }); }
      else if (t.tyyppi === 'kuol' || t.tyyppi === 'haud') { if (!B.has(id)) B.set(id, { y: y - 60, taso: 2 }); }
      else if (!B.has(id) || B.get(id).taso > 2) B.set(id, { y: y - 30, taso: 3 });
    }
  }
  for (let k = 0; k < 6; k++) {
    let muutos = false;
    for (const h of H.values()) {
      if (B.has(h.id)) continue;
      const ehd = [];
      for (const p of [h.isa, h.aiti]) if (p && B.has(p)) ehd.push(B.get(p).y + 25);
      for (const c of h.lapset) if (B.has(c)) ehd.push(B.get(c).y - 25);
      for (const s of h.puolisot) if (B.has(s)) ehd.push(B.get(s).y);
      if (ehd.length) { B.set(h.id, { y: Math.max(...ehd), taso: 4 }); muutos = true; }
    }
    if (!muutos) break;
  }
  // Esipolviluettelon (CSV) sukupolvesta laskettu syntymävuoden yläraja henkilöille, joilla ei ole vuosilukua
  for (const h of H.values()) if (!B.has(h.id) && h.syntYlaraja != null) B.set(h.id, { y: h.syntYlaraja, taso: 5 });
  const el = new Set();
  for (const h of H.values()) {
    if (kuollut.has(h.id)) continue;
    const b = B.get(h.id);
    if (!b || b.y > raja) el.add(h.id);
  }
  const arvio = new Map();
  for (const h of H.values()) { const b = B.get(h.id); arvio.set(h.id, b ? b.y : null); }
  return { elavat: el, arvio };
}
function poistaElavat(L, nyt) {
  const H = L.henkilot, { elavat, arvio } = laskeElavat(L, nyt);
  for (const id of elavat) H.delete(id);
  for (const h of H.values()) {
    if (elavat.has(h.isa)) h.isa = null;
    if (elavat.has(h.aiti)) h.aiti = null;
    for (const s of [...h.puolisot]) if (elavat.has(s)) h.puolisot.delete(s);
    for (const s of [...h.lapset]) if (elavat.has(s)) h.lapset.delete(s);
    h.arvioSynt = arvio.get(h.id);
  }
  const ennen = L.tapahtumat.length;
  L.tapahtumat = L.tapahtumat.filter(t => !t.henkilot.some(id => elavat.has(id)));
  return { henkiloita: elavat.size, tapahtumia: ennen - L.tapahtumat.length };
}

/* ---------------- Sukuhaarat ---------------- */
// Haarat nimetään juuren (tai juuripariskunnan lapsen) näkökulmasta. Isän puoli siniset, äidin puoli punaiset sävyt.
const HAARAT = {
  J: { nimi: 'Juuri', vari: '#111827' },
  I: { nimi: 'Isän puoli', vari: '#1d4ed8' },
  A: { nimi: 'Äidin puoli', vari: '#dc2626' },
  II: { nimi: 'Isän isän haara', vari: '#1d4ed8' },
  IA: { nimi: 'Isän äidin haara', vari: '#06b6d4' },
  AI: { nimi: 'Äidin isän haara', vari: '#dc2626' },
  AA: { nimi: 'Äidin äidin haara', vari: '#f59e0b' },
  M: { nimi: 'Muut henkilöt', vari: '#9ca3af' }
};
const HAARAKOODIT = { 1: ['J', 'I', 'A', 'M'], 2: ['J', 'II', 'IA', 'AI', 'AA', 'M'] };
const SOSA_HAARA = { 2: 'I', 3: 'A', 4: 'II', 5: 'IA', 6: 'AI', 7: 'AA' };
const idt = x => x ? (x instanceof Set || Array.isArray(x) ? [...x] : []) : [];
/* ---------------- Tiedoston laji ---------------- */
// Esipolvi- tai jälkipolvitiedosto vai laajempi aineisto (kaikki sukulaiset, metsä). Genin raporteissa laji ja juuri
// ovat raportissa (juuri = sukupolvi 1 tai ensimmäinen henkilö). GEDCOMissa juuri on ensimmäinen henkilö (Genissä
// se, josta tiedosto ladattiin), ja laji päätellään siitä, kuinka moni muista henkilöistä on hänen esivanhempiaan
// tai jälkeläisiään puolisoineen. Raja on 90 %.
const LAJI_RAJA = 0.9;
function tiedostonLaji(L) {
  const H = L.henkilot, n = H.size;
  const out = { laji: 'muu', juuri: null, esi: 0, jalki: 0, muita: Math.max(0, n - 1), peruste: 'rakenne', suhteita: false };
  if (!n) return out;
  const sp1 = [...H.values()].filter(h => h.sukupolvi === 1);
  out.juuri = sp1.length === 1 ? sp1[0].id : H.keys().next().value;
  out.suhteita = [...H.values()].some(h => h.isa || h.aiti);
  if (!out.suhteita) { out.peruste = 'ei suhteita'; return out; }
  const r = out.juuri, esi = new Set(), jalk = new Set(), q = [r], q2 = [r];
  while (q.length) { const id = q.pop(); const h = H.get(id); if (!h || esi.has(id)) continue; esi.add(id); if (h.isa) q.push(h.isa); if (h.aiti) q.push(h.aiti); }
  while (q2.length) { const id = q2.pop(); const h = H.get(id); if (!h || jalk.has(id)) continue; jalk.add(id); for (const c of h.lapset) q2.push(c); }
  const puol = new Set();
  for (const id of jalk) for (const p of H.get(id).puolisot) if (!jalk.has(p) && H.has(p)) puol.add(p);
  out.esi = esi.size - 1; out.jalki = jalk.size - 1 + puol.size;
  if (/^Genin /.test(L.muoto || '')) { out.laji = L.jalkipolvet ? 'jalki' : 'esi'; out.peruste = 'raportti'; return out; }
  if (out.muita && out.esi >= LAJI_RAJA * out.muita) out.laji = 'esi';
  else if (out.muita && out.jalki >= LAJI_RAJA * out.muita) out.laji = 'jalki';
  else if (out.muita && out.jalki >= 0.5 * out.muita) {
    // 0.17: jälkipolvitiedosto, jossa on myös jäsenten (puolisoiden) esivanhemmat, jotta
    // esivanhempien näkymä toimii kenelle tahansa tiedoston henkilölle
    const ylos = new Set(), q3 = [...jalk, ...puol];
    while (q3.length) { const h = H.get(q3.pop()); if (!h) continue; for (const v of [h.isa, h.aiti]) if (v && H.has(v) && !ylos.has(v) && !jalk.has(v) && !puol.has(v)) { ylos.add(v); q3.push(v); } }
    if (out.jalki + ylos.size >= LAJI_RAJA * out.muita) { out.laji = 'jalki'; out.esivanhempia = ylos.size; }
  }
  return out;
}
/**
 * Sukuhaarat ja Sosa-numerot. juuri = { a, b } (b = puoliso, jolloin isä on Sosa 2 ja äiti 3), jako 1 = vanhempien,
 * 2 = isovanhempien mukaan. Palauttaa Map(henkilö -> { koodit: Set, sosa }).
 */
function sukuhaarat(H, juuri, jako) {
  const out = new Map();
  if (!juuri || !jako || !H.has(juuri.a)) return out;
  const q = [];
  const A = H.get(juuri.a), B = juuri.b && H.has(juuri.b) ? H.get(juuri.b) : null;
  if (B) { let [m, f] = [A, B]; if (A.sp === 'F' || B.sp === 'M') [m, f] = [B, A]; q.push([m.id, 2], [f.id, 3]); }
  else q.push([A.id, 1]);
  const koodi = n => {
    const g = Math.floor(Math.log2(n));
    if (g < jako) return 'J';
    return SOSA_HAARA[Math.floor(n / 2 ** (g - jako))];
  };
  for (let i = 0; i < q.length; i++) {
    const [id, n] = q[i];
    const h = H.get(id); if (!h) continue;
    const k = koodi(n);
    let e = out.get(id);
    if (!e) out.set(id, e = { koodit: new Set(), sosa: n });
    if (n < e.sosa) e.sosa = n;
    if (e.koodit.has(k)) continue;     // sukukato: sama esivanhempi jo käsitelty tässä haarassa
    e.koodit.add(k);
    if (n > 2 ** 50) continue;
    if (h.isa) q.push([h.isa, 2 * n]);
    if (h.aiti) q.push([h.aiti, 2 * n + 1]);
  }
  return out;
}

/**
 * Jälkipolvihaarat. juuri = { a } (kantaisä tai -äiti), jarj(id) = lajitteluavain lapsille (esim. syntymävuosi).
 * Jokainen juuren lapsi jälkeläisineen on oma haaransa (koodi L1, L2, …); jos lapsia on yli MAX_LAPSIHAARAT, pienimmät
 * haarat yhdistetään haaraan LM (muut lapset). Juuri on J. Jos juurella on vain yksi lapsi, jako tehdään ensimmäisessä
 * polvessa, jossa lapsia on useampi (kanta), ja juuren ja kannan välinen suora linja kuuluu juureen (J).
 * puolisot = myös jälkeläisten (ja juuren) puolisot.
 * Polveutumisnumero: juuri 1, lapset 1.1, 1.2, …, lastenlapset 1.1.1 jne. Sukukadossa henkilö kuuluu kaikkiin
 * haaroihinsa, ja numeroksi tulee lyhin. Palauttaa { henk: Map(id -> { koodit, polvi, numero, puoliso }), haarat }.
 */
const MAX_LAPSIHAARAT = 10;
function jalkipolvihaarat(H, juuri, jarj, puolisot) {
  const henk = new Map(), haarat = [];
  if (!juuri || !H.has(juuri.a)) return { henk, haarat };
  const k = id => (jarj ? jarj(id) : 0) ?? 1e9;
  const lapset = h => [...h.lapset].filter(c => H.has(c)).sort((x, y) => k(x) - k(y));
  const R = H.get(juuri.a);
  let kanta = R, numK = '1';
  const ketju = [[R.id, 1, '1']];
  for (let l = lapset(kanta); l.length === 1 && ketju.length < 60; l = lapset(kanta)) { kanta = H.get(l[0]); numK += '.1'; ketju.push([kanta.id, ketju.length + 1, numK]); }
  const omat = lapset(kanta);
  // Haaran koko: lapsen jälkeläiset itse mukaan lukien
  const koko = c => { const n = new Set(), q = [c]; while (q.length) { const id = q.pop(); if (n.has(id) || !H.has(id)) continue; n.add(id); q.push(...H.get(id).lapset); } return n.size; };
  const koot = omat.map(c => [c, koko(c)]);
  const suurimmat = new Set(koot.slice().sort((x, y) => y[1] - x[1]).slice(0, omat.length > MAX_LAPSIHAARAT ? MAX_LAPSIHAARAT - 1 : MAX_LAPSIHAARAT).map(x => x[0]));
  const koodi = new Map();
  let i = 0;
  for (const [c, n] of koot) {
    if (suurimmat.has(c)) { const kd = 'L' + (++i); koodi.set(c, kd); haarat.push({ koodi: kd, lapsi: c, henkilot: n }); }
  }
  if (omat.length > koodi.size) { for (const [c] of koot) if (!koodi.has(c)) koodi.set(c, 'LM'); haarat.push({ koodi: 'LM', lapsi: null, henkilot: koot.filter(([c]) => koodi.get(c) === 'LM').reduce((a, x) => a + x[1], 0) }); }
  for (const [id, polvi, numero] of ketju) henk.set(id, { koodit: new Set(['J']), polvi, numero, puoliso: false });
  const q = omat.map((c, j) => [c, koodi.get(c), ketju.length + 1, numK + '.' + (j + 1)]);
  for (let x = 0; x < q.length; x++) {
    const [id, kd, polvi, numero] = q[x];
    const h = H.get(id); if (!h) continue;
    let e = henk.get(id);
    if (e && e.koodit.has(kd)) continue;            // sukukato: sama henkilö jo tässä haarassa
    if (!e) henk.set(id, e = { koodit: new Set(), polvi, numero, puoliso: false });
    e.koodit.add(kd);
    lapset(h).forEach((c, j) => q.push([c, kd, polvi + 1, numero + '.' + (j + 1)]));
  }
  if (puolisot) {
    for (const [id, e] of [...henk]) {
      if (e.puoliso) continue;
      for (const p of H.get(id).puolisot) {
        if (!H.has(p) || (henk.has(p) && !henk.get(p).puoliso)) continue;
        let f = henk.get(p);
        if (!f) henk.set(p, f = { koodit: new Set(), polvi: e.polvi, numero: '', puoliso: true, puolisoOf: id });
        e.koodit.forEach(x => f.koodit.add(x));
      }
    }
  }
  return { henk, haarat, kanta: kanta.id };
}

/* ======================================================================
   Kyläaineisto ja paikantunnistus
   ====================================================================== */
const MAAKUNNAT = new Set(['uusimaa', 'varsinais-suomi', 'satakunta', 'häme', 'kanta-häme', 'päijät-häme', 'pirkanmaa', 'kymenlaakso', 'etelä-karjala', 'etelä-savo', 'pohjois-savo', 'pohjois-karjala', 'keski-suomi', 'etelä-pohjanmaa', 'pohjanmaa', 'keski-pohjanmaa', 'pohjois-pohjanmaa', 'kainuu', 'lappi', 'ahvenanmaa', 'åland', 'karjala', 'savo', 'österbotten', 'nyland', 'egentliga finland', 'tavastland', 'satakunda', 'karelen', 'savolax', 'western finland', 'southern finland', 'eastern finland', 'northern finland', 'länsi-suomi', 'etelä-suomi', 'itä-suomi', 'pohjois-suomi', 'oulu province', 'lapland', 'vaasa province', 'turku and pori', 'häme province', 'uusimaa province', 'kymi province', 'mikkeli province', 'kuopio province', 'viipuri province', 'vyborg', 'ostrobothnia', 'tavastia', 'karelia', 'finland proper', 'savonia', 'southern ostrobothnia', 'south ostrobothnia', 'central ostrobothnia', 'northern ostrobothnia', 'north ostrobothnia', 'south karelia', 'north karelia', 'southern savonia', 'south savo', 'northern savonia', 'north savo', 'central finland', 'tavastia proper', 'päijänne tavastia', 'kanta-häme', 'kainuu region', 'satakunta region', 'uusimaa region', 'kymenlaakso region', 'pirkanmaa region', 'sweden', 'sverige', 'ruotsi', 'russia', 'venäjä', 'ryssland', 'russian empire', 'usa', 'united states', 'amerikka', 'norway', 'norja', 'norge', 'estonia', 'viro', 'eesti']);
// Läänien nimet: tulkitaan alueeksi, jos niiden vasemmalla puolella on toinen pitäjä ("Kurikka, Vaasa, Suomi")
const LAANIT = new Set(['vaasa', 'turku', 'turku ja pori', 'oulu', 'mikkeli', 'kuopio', 'hämeenlinna', 'viipuri', 'kymi', 'lappi', 'uusimaa', 'häme', 'ahvenanmaa', 'nyland', 'åbo', 'vasa', 'uleåborg', 's:t michel', 'tavastehus', 'viborg', 'kymmene']);
// 0.18: maakunnan osa-alueet ("Ylä-Savo", "Koillis-Savo", "Etelä-Pirkanmaa") ovat alueita, eivät kyliä
const OSA_ALUE_RE = /^(ylä|ala|sisä|koillis|kaakkois|lounais|luoteis|pohjois|etelä|itä|länsi|keski)[- ]?(savo|häme|pirkanmaa|pohjanmaa|suomi|satakunta|uusimaa|kainuu)$/;
const ON_MAAKUNTA = f => MAAKUNNAT.has(f) || LAANIT.has(f) || /(\slääni|\slän|\sprovince|\scounty|maakunta|\sregion)$/.test(f) || OSA_ALUE_RE.test(f);

/* --- Läänitunnisteet kaimapitäjien erottamiseen ---
   Samannimiset pitäjät erotetaan läänin lyhenteellä (Pyhäjärvi Ol, Pyhäjärvi Ul, Pyhäjärvi Vpl, Koski Tl, Koski Hl,
   Uusikirkko Tl, Uusikirkko Vpl). Sama tieto voi olla myös omana osanaan (läänin tai maakunnan nimi). Koodit:
   ul Uudenmaan, tl Turun ja Porin, hl Hämeen, vpl Viipurin, ml Mikkelin, kl Kuopion, vl Vaasan, ol Oulun,
   ll Lapin ja kyl Kymen lääni. "Vl" on joskus Viipurin lääni ("Uusikirkko Vl"), joten se sopii myös Vpl-pitäjään. */
const LAANI_LYHENTEET = { ul: ['ul'], tl: ['tl'], tpl: ['tl'], tjpl: ['tl'], hl: ['hl'], vpl: ['vpl'], vipl: ['vpl'], vl: ['vl', 'vpl'],
  ml: ['ml'], kl: ['kl'], kuol: ['kl'], ol: ['ol'], ll: ['ll'], kyl: ['kyl'], kyml: ['kyl'] };
const LAANI_NIMI = { ul: 'Ul', tl: 'Tl', hl: 'Hl', vpl: 'Vpl', ml: 'Ml', kl: 'Kl', vl: 'Vl', ol: 'Ol', ll: 'Ll', kyl: 'Kymen l.' };
const L_ = '\\s+l(?:ääni|\\.)?';                                  // "Oulun lääni", "Oulun l."
const LAANI_ALUEET = [
  [new RegExp(`^(uudenmaan${L_}|nylands? län|uusimaa(?: province| region)?|nyland)$`), ['ul']],
  [new RegExp(`^(turun ja porin${L_}|turun${L_}|åbo(?: och björneborgs?)? län|varsinais-suomi|egentliga finland|finland proper|southwest finland|satakunta|satakunda|turku ja pori|turku and pori(?: province)?)$`), ['tl']],
  [new RegExp(`^(hämeen${L_}|tavastehus län|häme province|kanta-häme|päijät-häme|pirkanmaa(?: region)?|tavastia(?: proper)?|päijänne tavastia|tavastland)$`), ['hl']],
  [new RegExp(`^([vw]iipurin${L_}|viborgs? län|viipuri province|karjala|karelen|karelia|etelä-karjala|south karelia|laatokan karjala|raja-karjala|karjalan kannas|kannas)$`), ['vpl']],
  [new RegExp(`^(mikkelin${L_}|s:t michels? län|mikkeli province|etelä-savo|south savo|southern savonia)$`), ['ml']],
  [new RegExp(`^(kuopion${L_}|kuopio län|kuopio province|pohjois-savo|north savo|northern savonia|pohjois-karjala|north karelia)$`), ['kl']],
  [new RegExp(`^(vaasan${L_}|vasa län|vaasa province|etelä-pohjanmaa|keski-pohjanmaa|south(?:ern)? ostrobothnia|central ostrobothnia)$`), ['vl']],
  [/^(pohjanmaa|österbotten|ostrobothnia)$/, ['vl', 'ol']],                // historiallinen Pohjanmaa: Vaasan ja Oulun lääni
  [new RegExp(`^(oulun${L_}|uleåborgs? län|oulu province|pohjois-pohjanmaa|north(?:ern)? ostrobothnia|kainuu(?: region)?)$`), ['ol']],
  [new RegExp(`^(lapin${L_}|lapland)$`), ['ll']],
  [new RegExp(`^(kymen${L_}|kymenlääni|kymmenegårds? län|kymi province|kymenlaakso(?: region)?)$`), ['kyl', 'vpl', 'ul']],
  [new RegExp(`^etelä[- ]suomen${L_}$`), ['ul', 'hl', 'kyl']],
  [new RegExp(`^länsi[- ]suomen${L_}$`), ['tl', 'hl', 'vl']],
  [new RegExp(`^itä[- ]suomen${L_}$`), ['ml', 'kl']],
];
// Läänien karkeat rajat (lev. min, lev. max, pit. min, pit. max) liitteettömän kaimapitäjän läänin tarkistamiseen
// Viipurin läänissä kaksi suorakaidetta: Kymenlaakso ja Kannas sekä Laatokan Karjala (ei Etelä-Savoa)
const LAANI_LAATIKOT = { ol: [[63.3, 67, 23, 30.5]], ll: [[65.8, 70.2, 20, 30], [68.7, 70.2, 28.4, 32.6]], vl: [[61.8, 64.3, 20.5, 25.6]], kl: [[61.9, 64.2, 26, 31.6]],
  ml: [[60.9, 62.9, 25.8, 29.6]], vpl: [[59.9, 61.35, 26.4, 30.5], [61.3, 62.4, 29.4, 32.5]], hl: [[60.6, 62.3, 22.8, 26.3]], tl: [[59.7, 62.4, 19.8, 23.9]],
  ul: [[59.8, 60.9, 22.8, 27.4]], kyl: [[60.3, 61.4, 26, 28.8]] };
// 0.18: alueiden karkeat rajat aluenimistöä varten (ks. ALUENIMET). Erillään läänien laatikoista, koska arvaaLaani
// päättelee kaimapitäjän läänin siitä, että piste osuu vain yhden läänin laatikkoon.
// pkar Pohjois-Karjala (kkar Keski-Karjala, pikar Pielisen Karjala), ekar Etelä-Karjala, kannas Karjalankannas,
// lkar Laatokan Karjala ja Raja-Karjala; Lapin seutukunnat: tlap Tunturi-Lappi, ilap Itä-Lappi, plap Pohjois-Lappi,
// ketor Kemi-Tornio, torn Tornionlaakso
const ALUE_LAATIKOT = { pkar: [[61.75, 63.95, 28.6, 31.6]], kkar: [[61.8, 62.5, 29.3, 30.9]], pikar: [[62.9, 63.95, 28.5, 31.0]], ekar: [[60.7, 61.75, 27.3, 30.0]],
  kannas: [[59.9, 61.25, 27.9, 30.7]], lkar: [[61.2, 62.5, 29.4, 32.6]],
  tlap: [[67.0, 69.2, 20.4, 25.8]], ilap: [[65.8, 68.3, 26.3, 30.9]], plap: [[67.0, 70.2, 24.9, 29.7]], ketor: [[65.4, 66.4, 23.6, 25.9]], torn: [[66.1, 67.2, 23.4, 25.0]] };
// Lappi kuului Oulun lääniin vuoteen 1938 asti: "Sodankylä, Oulun lääni" ei ole lääniristiriita
const LAANI_LAAJENNUS = { ol: ['ll'] };
const alueenLaatikot = c => LAANI_LAATIKOT[c] || ALUE_LAATIKOT[c] || [];
// Onko piste jonkin läänin tai alueen alueella (karkea suorakaide + marginaali, oletus 30 km).
// laaja = false: vain läänin oma laatikko (kaimapitäjän läänin päättely)
function laaniSisalla(lat, lon, koodit, marginKm = 30, laaja = true) {
  const ml = marginKm / 111.2, mo = marginKm / (111.2 * Math.cos(lat * Math.PI / 180));
  const kaikki = laaja ? koodit.flatMap(c => [c, ...(LAANI_LAAJENNUS[c] || [])]) : koodit;
  return kaikki.some(c => alueenLaatikot(c).some(b => lat >= b[0] - ml && lat <= b[1] + ml && lon >= b[2] - mo && lon <= b[3] + mo));
}
// Leikkaavatko kahden koodijoukon alueet ("Lapin lääni" ja "Tunturi-Lappi" sopivat yhteen, "Lappi" ja "Satakunta" eivät)
function alueetLeikkaavat(a, b) {
  const la = a.flatMap(c => [c, ...(LAANI_LAAJENNUS[c] || [])]).flatMap(alueenLaatikot), lb = b.flatMap(c => [c, ...(LAANI_LAAJENNUS[c] || [])]).flatMap(alueenLaatikot);
  return la.some(x => lb.some(y => x[0] <= y[1] && y[0] <= x[1] && x[2] <= y[3] && y[2] <= x[3]));
}
// Läänien pääkaupungit läänin niminä ("Pyhäjärvi, Oulu, Finland") vain silloin, kun osa on tulkittu alueeksi
const LAANI_KAUPUNGIT = { uusimaa: ['ul'], turku: ['tl'], 'turku ja pori': ['tl'], åbo: ['tl'], häme: ['hl'], hämeenlinna: ['hl'], tavastehus: ['hl'],
  viipuri: ['vpl'], viborg: ['vpl'], mikkeli: ['ml'], 's:t michel': ['ml'], kuopio: ['kl'], vaasa: ['vl'], vasa: ['vl'], oulu: ['ol'], uleåborg: ['ol'],
  kymi: ['kyl', 'vpl', 'ul'], kymmene: ['kyl', 'vpl', 'ul'] };

/* --- Aluenimistö (0.18) ---
   Maakuntien, läänien ja niiden osa-alueiden nimet muunnelmineen. Alueen nimi ei ole pitäjä: "Tunturi-Lappi",
   "Karjalankannas" tai "Karjalan tasavalta" ei saa pilkkoutua pitäjän nimeksi (Lappi Tl Satakunnassa, Karjala Tl
   Mynämäen naapurissa). Alueen koodit kertovat alueen sijainnin (LAANI_LAATIKOT, ALUE_LAATIKOT), jolloin alueelta
   voidaan hakea kylää ja tulkinnan sijainti voidaan tarkistaa.
   tyyppi: 'suomi' = Suomen alue, 'ulko' = Suomen ulkopuolella, 'seka' = Venäjän alue, jossa on myös luovutettuja pitäjiä. */
const ALUENIMET = new Map();
const ALUE_HEIKOT = new Set(['kannas']);                    // myös tavallinen talon tai kylän nimi ("Kannas, Viitasaari")
// Alueen nimen vertailumuoto: pienet kirjaimet, ei kyrillisiä merkkejä, yhdysmerkit ja kauttaviivat välilyönneiksi
function alueAvain(s) {
  return fold(String(s ?? '')).replace(/[\u0400-\u04ff]+/g, ' ').replace(/[()\[\].,;:"'’´`?!]/g, ' ').replace(/\s*[-–—/]\s*/g, ' ').replace(/\s+/g, ' ').trim();
}
(() => {
  const lisaa = (nimi, tyyppi, koodit, maa, nimet) => { const e = { nimi, tyyppi, koodit, maa }; for (const n of [nimi, ...nimet]) ALUENIMET.set(alueAvain(n), e); };
  const S = (nimi, koodit, ...nimet) => lisaa(nimi, 'suomi', koodit, null, nimet);
  // Lappi ja sen osa-alueet (seutukunnat, historialliset Lapinmaat)
  S('Lappi', ['ll'], 'lapland', 'lappland', 'lapinmaa', 'lapin maa', 'lapin maakunta', 'lapin lääni', 'lapinlääni', 'lapin l', 'province of lapland', 'lapland province',
    'lapland region', 'region of lapland', 'lappi region', 'lapin alue', 'suomen lappi', 'finnish lapland', 'lapplands län', 'lappland län', 'laponia', 'lappi lapland', 'lappi lappland');
  S('Tunturi-Lappi', ['tlap'], 'tunturilappi', 'tunturi lapland', 'fell lapland', 'tunturi lapin seutukunta', 'tunturi lappi seutukunta');
  S('Itä-Lappi', ['ilap'], 'itälappi', 'eastern lapland', 'east lapland', 'itä lapin seutukunta', 'itä lappi seutukunta');
  S('Pohjois-Lappi', ['plap'], 'pohjoislappi', 'northern lapland', 'north lapland', 'pohjois lapin seutukunta', 'ylä lappi');
  S('Länsi-Lappi', ['ll'], 'western lapland', 'west lapland');
  S('Etelä-Lappi', ['ll'], 'southern lapland', 'south lapland');
  S('Keski-Lappi', ['ll'], 'central lapland');
  S('Meri-Lappi', ['ll'], 'merilappi', 'sea lapland');
  S('Kemi-Tornio', ['ketor'], 'kemi tornion seutukunta', 'kemi tornio seutukunta', 'kemi tornion seutu');
  S('Tornionlaakso', ['torn'], 'torniolaakso', 'tornionjokilaakso', 'tornedalen', 'torne valley', 'tornionlaakson seutukunta', 'torniolaakson seutukunta');
  S('Peräpohjola', ['ll'], 'perä pohjola', 'peräpohja', 'perä pohja');
  S('Länsipohja', ['ll'], 'länsi pohja');
  S('Kemin Lappi', ['ll'], 'kemin lapinmaa', 'kemi lappmark', 'kemin lappi lapinmaa');
  S('Tornion Lappi', ['ll'], 'tornion lapinmaa', 'torne lappmark', 'torneå lappmark');
  S('Koillismaa', ['ol', 'll'], 'koillis suomi', 'koillismaan seutukunta');
  // Karjala ja sen osa-alueet
  S('Karjala', ['vpl', 'pkar'], 'karelia', 'karelen', 'karelien', 'carelia', 'karjalan maakunta', 'suomen karjala', 'finnish karelia', 'karjala karelia');
  S('Karjalankannas', ['kannas'], 'karjalan kannas', 'kannas', 'karelian isthmus', 'karelska näset', 'karjala karjalankannas', 'karjalankannas karjala');
  S('Laatokan Karjala', ['lkar'], 'laatokankarjala', 'ladoga karelia', 'ladogakarelen', 'laatokan karjala raja karjala');
  S('Raja-Karjala', ['lkar'], 'rajakarjala', 'border karelia', 'gränskarelen');
  S('Luovutettu Karjala', ['vpl', 'lkar'], 'menetetty karjala', 'ceded karelia', 'luovutettu alue');
  S('Pohjois-Karjala', ['pkar'], 'pohjoiskarjala', 'north karelia', 'northern karelia', 'norra karelen', 'nordkarelen', 'pohjois karjalan lääni', 'pohjois karjalan maakunta',
    'pohjois karjala lääni', 'north karelia region', 'joensuun seutukunta');
  S('Keski-Karjala', ['kkar'], 'central karelia', 'keski karjalan seutukunta');
  S('Pielisen Karjala', ['pikar'], 'pielinen karelia', 'pielisen karjalan seutukunta');
  S('Etelä-Karjala', ['vpl', 'ekar'], 'eteläkarjala', 'south karelia', 'southern karelia', 'södra karelen', 'etelä karjalan maakunta', 'south karelia region');
  // Venäjän Karjala: tasavallassa on myös luovutettuja pitäjiä (Sortavala, Suojärvi ...), Itä-Karjala on Suomen ulkopuolella
  lisaa('Karjalan tasavalta', 'seka', ['vpl', 'lkar'], 'Venäjä', ['republic of karelia', 'karelia republic', 'karelian republic', 'karjalan autonominen tasavalta',
    'karjalais suomalainen neuvostotasavalta', 'karjalais suomalainen snt', 'karelo finnish ssr', 'karjalan asnt', 'karelian assr', 'karelian ssr', 'neuvosto karjala',
    'republik karelien', 'respublika kareliya', 'kareliya', 'karelija', 'kareliya republits', 'karjalan kansantasavalta', 'venäjän karjala', 'russian karelia']);
  lisaa('Itä-Karjala', 'ulko', [], 'Venäjä', ['east karelia', 'eastern karelia', 'vienan karjala', 'viena', 'vienanmeren karjala', 'white sea karelia', 'vitahavskarelen',
    'aunuksen karjala', 'itä karjalan sotilashallinto', 'itä karjalan miehityshallinto', 'itä karjalan sotilashallintoalue', 'karjalan maaselkä', 'tverin karjala', 'tver karelia']);
})();
// Sanat, jotka voivat esiintyä alueen nimessä Karjala- tai Lappi-sanan rinnalla ("Pohjoiss Karjala", "Province of Lapland")
const ALUE_MAAREET = new Set(('pohjois pohjoi pohjoiss etelä itä länsi keski koillis kaakkois lounais luoteis ylä ala tunturi meri metsä north northern south southern east eastern west western central ' +
  'norra södra östra västra nord syd fell sea laatokan ladoga raja border vienan viena vienanmeren white vita aunuksen pielisen pielinen luovutettu luovetuttu menetetty ceded neuvosto soviet sovjet ' +
  'suomen finnish venäjän russian tasavalta tasavallan asnt assr ssr snt republic republik respublika republits of the province provinssi region alue alueen lääni läänin län maakunta maakunnan ' +
  'seutukunta seutukunnan kannas kannaksen isthmus näset maaselkä sotilashallinto miehityshallinto autonominen autonomous sosialistinen socialist kansallinen kansantasavalta').split(' '));
const KARJ_SANA = /^(karjala|karjalan|karelia|karelian|karelen|karelens|karelien|kareliya|karelija|carelia)$/, LAPP_SANA = /^(lappi|lapin|lapland|lappland|lapplands|laponia)$/;
// Alueen nimi -> { nimi, tyyppi, koodit, maa } tai null. raaka = merkinnän osa sellaisenaan, siivottu = osa ilman
// sulkeita, numeroita ja tyyppisanoja. Tuntematon muunnelma tunnistetaan, jos siinä on Karjala- tai Lappi-sana ja
// muut sanat ovat alueen määreitä; muu yhdistelmä ("Kodiksami Lappi", "Karjalan esikaupunki") ei ole alueen nimi.
function alueNimi(raaka, siivottu) {
  for (const x of [raaka, siivottu]) { const e = x != null ? ALUENIMET.get(alueAvain(x)) : null; if (e) return e; }
  const w = alueAvain(siivottu != null ? siivottu : raaka).split(' ').filter(Boolean);
  if (w.length < 2 || w.length > 7) return null;
  const karj = w.some(x => KARJ_SANA.test(x)), lapp = !karj && w.some(x => LAPP_SANA.test(x));
  if (!karj && !lapp) return null;
  if (!w.every(x => KARJ_SANA.test(x) || LAPP_SANA.test(x) || ALUE_MAAREET.has(x))) return null;
  const on = re => w.some(x => re.test(x));
  if (lapp) return ALUENIMET.get('lappi');
  if (on(/^(tasavalta|tasavallan|republic|republik|respublika|republits|asnt|assr|ssr|snt|neuvosto|soviet|sovjet|autonominen|autonomous|kansantasavalta|venäjän|russian)$/)) return ALUENIMET.get('karjalan tasavalta');
  if (on(/^(itä|east|eastern|östra|viena|vienan|vienanmeren|aunuksen|white|vita|sotilashallinto|miehityshallinto|maaselkä)$/)) return ALUENIMET.get('itä karjala');
  if (on(/^(pohjois|pohjoi|pohjoiss|north|northern|norra|nord|keski|central|pielisen|pielinen)$/)) return ALUENIMET.get('pohjois karjala');
  if (on(/^(etelä|south|southern|södra|syd)$/)) return ALUENIMET.get('etelä karjala');
  if (on(/^(kannas|kannaksen|isthmus|näset)$/)) return ALUENIMET.get('karjalankannas');
  if (on(/^(luovutettu|luovetuttu|menetetty|ceded)$/)) return ALUENIMET.get('luovutettu karjala');
  if (on(/^(laatokan|ladoga|raja|border)$/)) return ALUENIMET.get('laatokan karjala');
  return ALUENIMET.get('karjala');
}
// Läänin lyhenne tai läänin, maakunnan nimi -> koodit (taulukko) tai null. kaupungit: hyväksytäänkö läänin pääkaupunki
function laaniKoodit(s, kaupungit) {
  const f = fold(String(s).replace(/[()]/g, ' ')).replace(/\s+/g, ' ').trim();
  if (!f) return null;
  const a = f.replace(/[.\s&]/g, '');
  if (a.length <= 5 && LAANI_LYHENTEET[a] && /^[a-zåäö.&\s]+$/.test(f)) return LAANI_LYHENTEET[a];
  { const an = alueNimi(f); if (an) return an.tyyppi === 'suomi' && an.koodit.length ? an.koodit : null; }   // 0.18: aluenimistö
  for (const [re, k] of LAANI_ALUEET) if (re.test(f)) return k;
  if (kaupungit && LAANI_KAUPUNGIT[f]) return Object.assign([...LAANI_KAUPUNGIT[f]], { kaupunki: true });   // heikko: myös pitäjän nimi
  return null;
}
// Merkinnän lopussa oleva läänitunniste: "Pyhäjärvi Ol", "Pyhäjärvi (Ol)", "Koski T&P l.", "Pyhäjärvi Oulun lääni"
function erotaLaani(s) {
  const t = String(s).trim();
  const sulku = /^(.+?)\s*\(([^()]+)\)\s*$/.exec(t);
  if (sulku) { const k = laaniKoodit(sulku[2]); if (k) return { perus: sulku[1].trim(), koodit: k }; }
  const w = t.split(/\s+/);
  for (let n = 1; n <= Math.min(4, w.length - 1); n++) {
    const k = laaniKoodit(w.slice(-n).join(' '));
    if (k) return { perus: w.slice(0, -n).join(' ').replace(/[,;]\s*$/, ''), koodit: k };
  }
  return null;
}

/* --- Suomen ulkopuoliset paikat ---
   Suomen kylät -aineisto kattaa Suomen alueen ennen vuotta 1944, myös luovutetut alueet. Paikka katsotaan Suomen
   ulkopuoliseksi, jos merkinnässä on vieraan maan tai selvästi Suomen ulkopuolisen alueen nimi (Inkeri, Ruotsin
   läänit ja maakunnat, Yhdysvaltain osavaltiot …) tai jos pitäjän paikalla on Inkerin pitäjä tai ulkomainen kaupunki.
   Venäjä on sekatapaus: luovutettu Karjala on nykyään Venäjää, joten Venäjä-merkintäinen paikka hyväksytään Suomen
   paikaksi, kun pitäjä tunnistetaan tarkasti. Ruotsi-merkintäinen paikka hyväksytään, jos merkinnässä on lisäksi Suomen
   lääni tai maakunta (Ruotsin vallan aika, esim. "Pedersöre, Vasa län, Sverige"). */
const ULKOMAAT = new Map();
const ULKOALUEET = new Map();
const ULKOPAIKAT = new Map();
const ULKOPAIKAT_LISA = [
  ['Uppsala', 'Ruotsi', 'uppsala', 'upsala'], ['Västerås', 'Ruotsi', 'västerås', 'westerås'], ['Norrköping', 'Ruotsi', 'norrköping'], ['Linköping', 'Ruotsi', 'linköping'],
  ['Örebro', 'Ruotsi', 'örebro'], ['Gävle', 'Ruotsi', 'gävle', 'gefle'], ['Falun', 'Ruotsi', 'falun', 'kopparberget', 'stora kopparberg'], ['Hudiksvall', 'Ruotsi', 'hudiksvall'],
  ['Sundsvall', 'Ruotsi', 'sundsvall'], ['Härnösand', 'Ruotsi', 'härnösand', 'hernösand'], ['Umeå', 'Ruotsi', 'umeå'], ['Luleå', 'Ruotsi', 'luleå'], ['Piteå', 'Ruotsi', 'piteå'],
  ['Skellefteå', 'Ruotsi', 'skellefteå'], ['Karlskrona', 'Ruotsi', 'karlskrona', 'carlskrona'], ['Malmö', 'Ruotsi', 'malmö'], ['Lund', 'Ruotsi', 'lund'], ['Visby', 'Ruotsi', 'visby', 'wisby'],
  ['Nyköping', 'Ruotsi', 'nyköping'], ['Eskilstuna', 'Ruotsi', 'eskilstuna'], ['Karlstad', 'Ruotsi', 'karlstad', 'carlstad'],
  ['Filipstad', 'Ruotsi', 'filipstad', 'philipstad'], ['Hedemora', 'Ruotsi', 'hedemora'], ['Söderhamn', 'Ruotsi', 'söderhamn'], ['Helsingborg', 'Ruotsi', 'helsingborg', 'hälsingborg'],
  ['Strängnäs', 'Ruotsi', 'strängnäs'], ['Sigtuna', 'Ruotsi', 'sigtuna'], ['Enköping', 'Ruotsi', 'enköping'], ['Arboga', 'Ruotsi', 'arboga'], ['Köping', 'Ruotsi', 'köping'],
  ['Vadstena', 'Ruotsi', 'vadstena'], ['Dalarö', 'Ruotsi', 'dalarö'], ['Njurunda', 'Ruotsi', 'njurunda'], ['Jönköping', 'Ruotsi', 'jönköping'], 
  ['Halmstad', 'Ruotsi', 'halmstad'], ['Kristianstad', 'Ruotsi', 'kristianstad', 'christianstad'], ['Söderköping', 'Ruotsi', 'söderköping'], ['Norrtälje', 'Ruotsi', 'norrtälje'],
  ['Lübeck', 'Saksa', 'lübeck', 'lyypekki'], ['Hampuri', 'Saksa', 'hamburg', 'hampuri'], ['Rostock', 'Saksa', 'rostock'], ['Stralsund', 'Saksa', 'stralsund'], ['Wismar', 'Saksa', 'wismar'],
  ['Greifswald', 'Saksa', 'greifswald'], ['Schwerin', 'Saksa', 'schwerin'], ['Bremen', 'Saksa', 'bremen'], ['Danzig', 'Puola', 'danzig', 'gdańsk', 'gdansk'],
  ['Königsberg', 'Venäjä', 'königsberg', 'kaliningrad'], ['Kööpenhamina', 'Tanska', 'helsingør', 'helsingör'], ['Amsterdam', 'Alankomaat', 'amsterdam']];
(() => {
  const maa = (laji, nimi, ...ss) => ss.forEach(x => ULKOMAAT.set(fold(x), { laji, nimi }));
  maa('venaja', 'Venäjä', 'venäjä', 'russia', 'ryssland', 'russland', 'russie', 'rossija', 'россия', 'russian federation', 'venäjän federaatio', 'neuvostoliitto', 'soviet union', 'ussr', 'sovjetunionen', 'neuvosto-venäjä', 'sowjetunion',
    'ru', 'cccp', 'union of soviet socialist republics', 'soviet russia');
  maa('venaja', 'Venäjän keisarikunta', 'venäjän keisarikunta', 'russian empire', 'kejsardömet ryssland', 'ryska riket', 'ryska kejsardömet', 'russisches kaiserreich', 'empire of russia');
  maa('ruotsi', 'Ruotsi', 'ruotsi', 'sverige', 'sweden', 'schweden', 'suède', 'ruotsin valtakunta', 'swedish empire', 'kingdom of sweden', 'konungariket sverige', 'svea rike', 'sverige rike');
  const muut = [['Norja', 'norja', 'norge', 'norway', 'noreg', 'norwegen'], ['Tanska', 'tanska', 'danmark', 'denmark', 'dänemark'],
    ['Viro', 'viro', 'eesti', 'estonia', 'estland', 'eestimaa', 'virolainen'], ['Latvia', 'latvia', 'latvija', 'lettland', 'liivinmaa', 'livland', 'livonia'],
    ['Liettua', 'liettua', 'lietuva', 'lithuania', 'litauen'], ['Puola', 'puola', 'polska', 'poland', 'polen'], ['Saksa', 'saksa', 'deutschland', 'germany', 'tyskland', 'preussen', 'prussia', 'preussi'],
    ['Yhdysvallat', 'yhdysvallat', 'usa', 'u.s.a.', 'u.s.a', 'us', 'united states', 'united states of america', 'amerikan yhdysvallat', 'förenta staterna', 'amerikka', 'america', 'pohjois-amerikka', 'north america', 'nordamerika'],
    ['Kanada', 'kanada', 'canada'], ['Australia', 'australia', 'australien'], ['Uusi-Seelanti', 'uusi-seelanti', 'new zealand', 'nya zeeland'],
    ['Iso-Britannia', 'iso-britannia', 'englanti', 'england', 'great britain', 'united kingdom', 'uk', 'storbritannien', 'skotlanti', 'scotland', 'skottland', 'wales'], ['Irlanti', 'irlanti', 'ireland', 'irland'],
    ['Ranska', 'ranska', 'france', 'frankrike'], ['Alankomaat', 'alankomaat', 'hollanti', 'netherlands', 'nederland', 'holland', 'nederländerna'], ['Belgia', 'belgia', 'belgium', 'belgien'],
    ['Sveitsi', 'sveitsi', 'switzerland', 'schweiz'], ['Itävalta', 'itävalta', 'austria', 'österreich', 'österrike'], ['Italia', 'italia', 'italy', 'italien'], ['Espanja', 'espanja', 'spain', 'españa', 'spanien'],
    ['Portugali', 'portugali', 'portugal'], ['Kreikka', 'kreikka', 'greece', 'grekland'], ['Unkari', 'unkari', 'hungary', 'ungern'], ['Tšekki', 'tšekki', 'czech republic', 'czechia', 'tjeckien', 'tšekkoslovakia', 'czechoslovakia'],
    ['Ukraina', 'ukraina', 'ukraine'], ['Valko-Venäjä', 'valko-venäjä', 'belarus', 'vitryssland'], ['Islanti', 'islanti', 'iceland', 'island'], ['Argentiina', 'argentiina', 'argentina'],
    ['Brasilia', 'brasilia', 'brazil', 'brasil', 'brasilien'], ['Etelä-Afrikka', 'etelä-afrikka', 'south africa', 'sydafrika'], ['Meksiko', 'meksiko', 'mexico'], ['Chile', 'chile'],
    ['Kiina', 'kiina', 'china', 'kina'], ['Japani', 'japani', 'japan'], ['Intia', 'intia', 'india', 'indien'], ['Israel', 'israel'], ['Turkki', 'turkki', 'turkey', 'turkiet'], ['Egypti', 'egypti', 'egypt', 'egypten']];
  for (const [nimi, ...ss] of muut) maa('muu', nimi, ...ss);
  const alue = (laji, nimi, maaNimi, ...ss) => ss.forEach(x => ULKOALUEET.set(fold(x), { laji, nimi, maa: maaNimi }));
  alue('ulko', 'Inkeri', 'Venäjä', 'inkeri', 'inkerinmaa', 'inkerin maa', 'ingria', 'ingermanland', 'ingermanlandia', 'ingrien', 'ingermanlandija', 'pietarin kuvernementti', 'pietarin lääni', 'st. petersburg governorate', 'saint petersburg governorate', 'sankt petersburg governorate', 'petersburg governorate', 's:t petersburgs guvernement', 'ingermanlands län');
  alue('ulko', 'Itä-Karjala', 'Venäjä', 'itä-karjala', 'east karelia', 'eastern karelia', 'vienan karjala', 'aunuksen karjala', 'aunus', 'olonets', 'olonetsin kuvernementti', 'aunuksen kuvernementti', 'olonets governorate', 'arkangelin kuvernementti', 'arkhangelsk governorate', 'tverin karjala', 'tver karelia', 'siperia', 'siberia', 'sibirien');
  alue('seka', 'Leningradin alue', 'Venäjä', 'leningradin alue', 'leningradin oblast', 'leningrad oblast', 'leningrad region', 'leningradskaja oblast', 'leningradskaya oblast', 'leningrad province');
  alue('seka', 'Karjalan tasavalta', 'Venäjä', 'karjalan tasavalta', 'republic of karelia', 'karelia republic', 'karelian republic', 'karjalan autonominen tasavalta', 'karjalais-suomalainen neuvostotasavalta', 'karelo-finnish ssr', 'murmanskin alue', 'murmansk oblast', 'murmansk region');
  alue('ulko', 'Ruotsi', 'Ruotsi', 'västergötland', 'östergötland', 'småland', 'skåne', 'halland', 'blekinge', 'bohuslän', 'dalsland', 'värmland', 'närke', 'västmanland', 'södermanland', 'uppland', 'gotland', 'öland', 'dalarna', 'dalarne', 'gästrikland', 'hälsingland', 'härjedalen', 'jämtland', 'medelpad', 'ångermanland', 'västerbotten', 'norrbotten', 'svealand', 'götaland', 'norrland', 'västra götaland');
  alue('ulko', 'Norja', 'Norja', 'finnmark', 'finnmarken', 'ruija', 'troms', 'nordland', 'trøndelag', 'akershus', 'østfold', 'hedmark', 'oppland');
  alue('ulko', 'Viro', 'Viro', 'harjumaa', 'virumaa', 'ida-virumaa', 'lääne-virumaa', 'läänemaa', 'saaremaa', 'hiiumaa', 'tartumaa', 'pärnumaa', 'viljandimaa', 'võrumaa', 'raplamaa', 'järvamaa', 'jõgevamaa', 'põlvamaa', 'valgamaa', 'inkerinmaa ja viro');
  alue('ulko', 'Yhdysvallat', 'Yhdysvallat', 'michigan', 'minnesota', 'wisconsin', 'new york', 'massachusetts', 'ohio', 'oregon', 'washington', 'california', 'montana', 'pennsylvania', 'illinois', 'north dakota', 'south dakota', 'wyoming', 'idaho', 'colorado', 'florida', 'texas', 'alaska', 'utah', 'iowa', 'new jersey', 'connecticut', 'maine', 'new hampshire', 'vermont', 'maryland', 'virginia', 'west virginia', 'north carolina', 'south carolina', 'georgia', 'alabama', 'mississippi', 'louisiana', 'arkansas', 'missouri', 'kansas', 'nebraska', 'oklahoma', 'nevada', 'arizona', 'new mexico', 'kentucky', 'tennessee', 'indiana', 'hawaii', 'rhode island', 'delaware');
  alue('ulko', 'Kanada', 'Kanada', 'ontario', 'british columbia', 'quebec', 'québec', 'manitoba', 'saskatchewan', 'alberta', 'nova scotia', 'new brunswick', 'newfoundland');
  // Ruotsin ja Viron läänit myös muodoissa "Skaraborgs län", "Västra Götaland County", "Harju County"
  for (const b of ['stockholm', 'uppsala', 'södermanland', 'östergötland', 'jönköping', 'kronoberg', 'kalmar', 'gotland', 'blekinge', 'skåne', 'halland', 'västra götaland', 'värmland', 'örebro', 'västmanland', 'dalarna', 'kopparberg', 'gävleborg', 'västernorrland', 'jämtland', 'västerbotten', 'norrbotten', 'skaraborg', 'älvsborg', 'göteborg och bohus', 'göteborgs och bohus', 'malmöhus', 'kristianstad', 'nyköping', 'linköping', 'västerås', 'härnösand', 'umeå', 'luleå', 'falun', 'karlstad', 'gävle', 'jönköpings', 'kalmars'])
    for (const suf of [' län', 's län', ' county', ' province', ' lääni']) ULKOALUEET.set(fold(b + suf), { laji: 'ulko', nimi: 'Ruotsi', maa: 'Ruotsi' });
  for (const b of ['harju', 'ida-viru', 'lääne-viru', 'lääne', 'saare', 'hiiu', 'tartu', 'pärnu', 'viljandi', 'võru', 'rapla', 'järva', 'jõgeva', 'põlva', 'valga'])
    ULKOALUEET.set(fold(b + ' county'), { laji: 'ulko', nimi: 'Viro', maa: 'Viro' });
  const paikka = (nimi, alueNimi, ...ss) => ss.forEach(x => ULKOPAIKAT.set(fold(x), { nimi, alue: alueNimi }));
  // Inkerin luterilaiset pitäjät (suomeksi ja venäjäksi). Mukana vain nimet, jotka eivät ole tavallisia suomalaisia kylännimiä.
  for (const [fi, ...ru] of [['Lempaala', 'lembolovo'], ['Toksova', 'toksovo'], ['Keltto', 'koltushi', 'koltuši'], ['Valkeasaari', 'beloostrov'], ['Rääpyvä', 'rjabovo', 'ryabovo'], ['Vuole', 'vartemjagi'],
    ['Hatsina', 'gattšina', 'gatchina', 'gatšina'], ['Skuoritsa', 'skvoritsy'], ['Tuutari', 'duderhof'], ['Markkova', 'markovo'], ['Kupanitsa', 'kupanitsa'], ['Spankkova', 'spankovo'],
    ['Moloskovitsa', 'moloskovitsy'], ['Soikkola', 'soikino'], ['Kaprio', 'koporje', 'koporye'], ['Liissilä', 'lisino'], ['Kolppana', 'kolpany'], ['Venjoki', 'vjandjoki'],
    ['Novasolkka', 'novaja-soikka'], ['Inkere', 'ingerin'], ['Serepetta', 'serepetta'], ['Tyrö', 'tyrö'], ['Ropsu', 'ropša', 'ropsha'], ['Kosemkina', 'kosemkino'], ['Narvusi', 'narvuzi'],
    ['Väärnoja', 'väärnoja'], ['Pietarhovi', 'peterhof', 'petergof'], ['Oranienbaum', 'lomonosov'], ['Jamburg', 'kingisepp'], ['Krasnoje Selo', 'krasnoje selo', 'krasnoye selo']])
    paikka(fi, 'Inkeri', fi, ...ru);
  paikka('Pietari', 'Venäjä', 'pietari', 'st. petersburg', 'st petersburg', 's:t petersburg', 'saint petersburg', 'sankt petersburg', 'sankt-peterburg', 'sankt peterburg', 'petersburg', 'petrograd', 'leningrad', 'pietarin kaupunki');
  paikka('Kronstadt', 'Venäjä', 'kronstadt', 'kronstadtti', 'kronštadt', 'retusaari');
  paikka('Moskova', 'Venäjä', 'moskova', 'moscow', 'moskva', 'moskau');
  paikka('Petroskoi', 'Itä-Karjala', 'petroskoi', 'petrozavodsk', 'petrozavodsk');
  paikka('Arkangeli', 'Venäjä', 'arkangeli', 'arkhangelsk', 'archangelsk', 'arkangelsk');
  paikka('Murmansk', 'Venäjä', 'murmansk', 'muurmanski');
  paikka('Tallinna', 'Viro', 'tallinna', 'tallinn', 'reval', 'räävel');
  paikka('Narva', 'Viro', 'narva');
  paikka('Tartto', 'Viro', 'tartto', 'tartu', 'dorpat');
  paikka('Riika', 'Latvia', 'riika', 'riga');
  paikka('Tukholma', 'Ruotsi', 'tukholma', 'stockholm');
  paikka('Göteborg', 'Ruotsi', 'göteborg', 'gothenburg', 'göteborg');
  paikka('Haaparanta', 'Ruotsi', 'haaparanta', 'haparanda');
  paikka('Oslo', 'Norja', 'oslo', 'kristiania', 'christiania');
  paikka('Kööpenhamina', 'Tanska', 'kööpenhamina', 'copenhagen', 'köpenhamn', 'københavn');
  paikka('Berliini', 'Saksa', 'berliini', 'berlin');
  paikka('Lontoo', 'Iso-Britannia', 'lontoo', 'london');
  paikka('New York', 'Yhdysvallat', 'new york city', 'brooklyn', 'manhattan');
  // 0.17: Ruotsin kaupunkeja ja pitäjiä sekä Itämeren alueen kaupunkeja, jotka esiintyvät suomalaisissa
  // sukupuissa (Genin esivanhempiraportit). Mukana vain nimet, jotka eivät ole suomalaisia kylännimiä (tarkistettu).
  for (const x of ULKOPAIKAT_LISA) paikka(x[0], x[1], ...x.slice(2));
  alue('ulko', 'Saksa', 'Saksa', 'pommern', 'pomerania', 'svenska pommern', 'swedish pomerania', 'ruotsin pommeri', 'pommeri', 'mecklenburg', 'meklenburg', 'holstein', 'schleswig', 'schleswig-holstein', 'brandenburg', 'wagrien', 'westfalen', 'sachsen', 'saxony', 'bayern', 'bavaria');
  alue('ulko', 'Latvia', 'Latvia', 'kurland', 'courland', 'kuurinmaa', 'kurzeme');
  alue('ulko', 'Baltia', 'Baltia', 'baltikum', 'baltia', 'baltic', 'the baltics', 'baltic states');
  alue('ulko', 'Tšekki', 'Tšekki', 'bohemia', 'kingdom of bohemia', 'böhmen');
  alue('ulko', 'Belgia', 'Belgia', 'flanders', 'flandern', 'flandria');
})();
const LAANIT_SV = new Set(['nyland', 'nylands', 'åbo', 'åbo och björneborg', 'åbo och björneborgs', 'tavastehus', 'tavastehus', 'viborg', 'viborgs', 's:t michel', 's:t michels', 'kuopio', 'vasa', 'uleåborg', 'uleåborgs', 'kymmenegård', 'kymmenegårds', 'österbotten', 'savolax', 'karelen', 'tavastland', 'satakunda', 'egentliga finland', 'kexholm', 'kexholms', 'nyslott', 'nyslotts', 'kajaneborg', 'kajaneborgs', 'savolax och kymmenegård', 'savolax och kymmenegårds']);
// Suomen lääni tai maakunta (myös ruotsinkielinen "Vasa län", "Österbotten")
function onSuomenAlue(f) {
  if (ULKOMAAT.has(f) || ULKOALUEET.has(f)) return false;
  if (MAAKUNNAT.has(f) || LAANIT.has(f) || LAANIT_SV.has(f) || /lääni$/.test(f)) return true;
  const b = f.replace(/\s+(län|lääni|province|county)$/, '');
  return b !== f && (LAANIT.has(b) || LAANIT_SV.has(b) || MAAKUNNAT.has(b));
}
// Onko merkinnän osa pelkkä maa tai maakunta (ei pitäjä tai kaupunki)? "Finland", "Savo", "Pohjois-Savo", "Saimaa area"
function onPelkkaAlue(s) {
  const f = fold(String(s).replace(/\(.*?\)/g, ' ').replace(/[?]/g, ' ')).replace(/\s+/g, ' ').trim();
  return !f || MAAT.has(f) || ULKOMAAT.has(f) || ULKOALUEET.has(f) || (MAAKUNNAT.has(f) && !LAANIT.has(f)) ||
    /(\slääni|\slän|\sprovince|\scounty|maakunta|\sregion|\sarea|\salue)$/.test(f) || !!alueNimi(s);
}
// "Sverige (Ruotsi)" -> ['sverige (ruotsi)', 'sverige', 'ruotsi']
function nimenMuodot(s) {
  const f = fold(s).replace(/[.,;]+$/, '').trim(), out = [f];
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(f);
  if (m) out.push(m[1].trim(), m[2].trim());
  return out.filter(Boolean);
}
const TYYPPISANAT = new Set(['torppa', 'torp', 'torpet', 'torppari', 'rusthålli', 'rustholli', 'rusthåll', 'rustholl', 'rusthollari', 'säteri', 'sätesgård', 'kartano', 'gård', 'gården', 'hemman', 'hemmanet', 'talo', 'tila', 'by', 'byn', 'kylä', 'kylässä', 'kylästä', 'mäkitupa', 'backstuga', 'sotilastorppa', 'soldattorp', 'krog', 'kievari', 'såg', 'saha', 'hautausmaa', 'kirkkomaa', 'kyrkogård', 'kirkko', 'kyrka', 'kortteli', 'kvarter', 'rivi', 'paikka', 'paikkanumero', 'hauta', 'lohko', 'osasto', 'nro', 'no', 'nr', 'gatan', 'alas', 'ylös', 'puustelli', 'boställe', 'lampuoti', 'tila', 'lahjoitusmaa', 'kruununtila', 'perintötila']);
const KK_SANAT = /^(kirkonkylä|kirkonk\.?|kk|kyrkoby|kyrkbyn|kirkonkylässä|kirkkokylä)$/;
const ETULIITTEET = /^(iso|vähä|suur|pikku|lill|stor|rinta|mäki|ala|yli|keski|ylä|lilla|stora|övre|öfre|nedre|västra|väster|wester|vester|östra|öster|norra|södra|länsi|itä|pohjois|etelä|uusi|vanha|nya|gamla)[-\s]?(.{3,})$/;

function luo(RAW, SE, VB, KP) {   // 0.17: SE = Ruotsin pitäjät ja kylät, VB = Viabundus, KP = Wikidatan kaupungit (valinnaisia)
  const P = RAW.p, PA = RAW.pa;
  const KEYS = PA.k.slice(), KNAMES = PA.n.map(n => n.replace(/ ([A-ZÅÄÖ][a-zåäö]{0,2}l)\.$/, ' $1')), KIDX = new Map(KEYS.map((k, i) => [k, i]));
  // 0.18: Petsamon kylät ovat kyläaineistossa ilman pitäjätietoa, joten pitäjän avain lisätään tässä (kylät liitetään alempana)
  for (const [k, n] of [['petsamo', 'Petsamo']]) if (!KIDX.has(k)) { KIDX.set(k, KEYS.length); KEYS.push(k); KNAMES.push(n); }
  // 0.18: aineiston pitäjäavainten korjaukset. "Kemijärvi, Kuolajärven Lapin seurakunta" ei ole Lapin pitäjä (Tl), ja
  // "Mynämäki, Karjalan kappeli" on Karjalan (Tl) eikä Karjaan kappeli. (Juurisyy on avainten muodostuksessa, pitajanimet.py.)
  const PAV = PA.v.map((lst, pi) => {
    const s = P[pi] || '';
    if (/Kuolajärven Lapin seurakunta/i.test(s)) return lst.filter(([k]) => KEYS[k] !== 'lappi');
    if (/Karjalan kappeli/i.test(s) && KIDX.has('karjala tl') && KIDX.has('karjaa'))
      return lst.flatMap(([k, role]) => k === KIDX.get('karjaa') ? [[KIDX.get('karjala tl'), role], ...(KIDX.has('karjala') ? [[KIDX.get('karjala'), 2]] : [])] : [[k, role]]);
    return lst;
  });
  const TOWNS = new Map((RAW.kau || []).map(([n, lat, lon]) => [fold(n), { nimi: n, lat, lon }]));
  const AL = new Map(Object.entries(RAW.al || {}));
  // 0.17: puuttuvat pitäjien rinnakkaisnimet (Kuusjärvi nimettiin Outokummuksi 1968, Turtola = Pello)
  const VANHAT_NIMET = new Set();
  for (const [a, b] of [['kuusjärvi', 'outokumpu'], ['kuusjärven pitäjä', 'outokumpu'], ['turtola', 'pello'], ['ruokolax', 'ruokolahti']]) if (!AL.has(a)) { AL.set(a, b); VANHAT_NIMET.add(a); }
  // 0.18: pohjoisen pitäjien rinnakkaisnimiä (Muonionniska nimettiin Muonioksi 1923)
  for (const [a, b] of [['muonionniska', 'muonio'], ['petschenga', 'petsamo'], ['pechenga', 'petsamo'], ['petsjenga', 'petsamo'], ['enare', 'inari'], ['enontekis', 'enontekiö']]) if (!AL.has(a) && !KIDX.has(a)) AL.set(a, b);
  /* ---------------- 0.17: Ruotsin pitäjät ja kylät ----------------
     Suomen ulkopuoliseksi (Ruotsi) tunnistettu paikka sijoitetaan kartalle, jos sen pitäjä tai kaupunki löytyy
     Lantmäteriet-aineistosta (CC0) ja kylä Riksarkivetin TORA-rekisterin vanhimpien karttojen kylistä (CC BY 4.0).
     Haku tehdään vain, kun paikka on jo todettu ruotsalaiseksi: samannimisiä kyliä ja pitäjiä on myös Suomessa. */
  const SE_ALUEET = new Map(), SE_KIRJ = {};
  {
    const a = (nimi, lat, lon, kirj, ...al) => { const o = { nimi, lat, lon }; for (const x of [nimi, ...al]) SE_ALUEET.set(fold(x), o); for (const k of kirj) SE_KIRJ[k] = o; };
    a('Skåne', 55.95, 13.55, ['M', 'L'], 'scania', 'skåne län', 'skåne county', 'skane', 'skane county', 'malmöhus län', 'malmöhus', 'malmöhus county', 'kristianstads län', 'kristianstad county');
    a('Blekinge', 56.25, 15.2, ['K'], 'blekinge län', 'blekinge county');
    a('Halland', 56.85, 12.75, ['N'], 'hallands län', 'halland county');
    a('Småland', 57.2, 14.9, [], 'smaland');
    a('Jönköpings län', 57.55, 14.35, ['F'], 'jönköping county', 'jonkoping county', 'jönköpings lan');
    a('Kronobergs län', 56.8, 14.6, ['G'], 'kronoberg county');
    a('Kalmar län', 57.25, 16.2, ['H'], 'kalmar county');
    a('Öland', 56.75, 16.65, []);
    a('Gotland', 57.5, 18.55, ['I'], 'gotlands län', 'gotland county', 'gotland län');
    a('Östergötland', 58.35, 15.6, ['E'], 'östergötlands län', 'östergötland county', 'ostergotland');
    a('Västergötland', 58.15, 13.3, [], 'västergötaland', 'vastergotland', 'västra götalands län', 'västra götaland county', 'vastra gotaland county', 'västra götaland');
    a('Skaraborgs län', 58.35, 13.75, ['R'], 'skaraborg', 'skaraborg län', 'skaraborg county');
    a('Älvsborgs län', 57.95, 12.55, ['P'], 'älvsborg county');
    a('Bohuslän', 58.4, 11.65, ['O'], 'göteborgs och bohus län', 'göteborg och bohus län', 'gothenburg and bohus county');
    a('Dalsland', 58.85, 12.25, []);
    a('Värmland', 59.85, 13.15, ['S'], 'varmland', 'värmlands län', 'värmland county', 'varmland county');
    a('Närke', 59.2, 15.05, [], 'narke', 'nerike');
    a('Örebro län', 59.45, 15.05, ['T'], 'örebro county', 'orebro county');
    a('Södermanland', 59.1, 16.75, ['D'], 'södermanlands län', 'södermanland county', 'sodermanland', 'sörmland');
    a('Uppland', 59.95, 17.95, [], 'upland');
    a('Stockholms län', 59.45, 18.2, ['AB'], 'stockholm county', 'stockhom county', 'stockholms lan');
    a('Uppsala län', 60.05, 17.55, ['C'], 'uppsala county');
    a('Västmanland', 59.75, 16.15, ['U'], 'västmanlands län', 'västmanland county', 'vastmanland');
    a('Dalarna', 61.0, 14.65, ['W'], 'dalarne', 'dalarnas län', 'dalarna county', 'kopparbergs län', 'stora kopparbergs län');
    a('Gästrikland', 60.6, 16.6, [], 'gastrikland');
    a('Hälsingland', 61.65, 16.4, [], 'halsingland');
    a('Gävleborgs län', 61.3, 16.3, ['X'], 'gävleborg', 'gävleborg county', 'gavleborg county', 'gävleborgs lan');
    a('Härjedalen', 62.25, 13.5, []);
    a('Jämtland', 63.25, 14.3, ['Z'], 'jämtlands län', 'jämtland county', 'jamtland');
    a('Medelpad', 62.45, 16.6, []);
    a('Ångermanland', 63.45, 17.6, [], 'angermanland');
    a('Västernorrlands län', 63.0, 17.3, ['Y'], 'västernorrland county', 'västernorrland');
    a('Västerbotten', 64.55, 20.1, ['AC'], 'västerbottens län', 'västerbotten county', 'vasterbotten');
    a('Norrbotten', 66.2, 22.6, ['BD'], 'norrbottens län', 'norrbotten county');
    a('Lappland', 66.5, 18.0, [], 'lapland', 'lappmarken');
  }
  const SE_OK = !!(SE && SE.p && SE.k);
  const SEP = SE_OK ? SE.p.map(([koodi, nimi, typ, lat, lon, mk], i) => ({ i, koodi, nimi, typ, lat, lon, maakunta: mk >= 0 ? SE.mk[mk] : '' })) : [];
  const SEK = SE_OK ? SE.k.map(([id, nimi, pi, lat, lon, tark, tp, muut]) => ({ id, nimi, pi, lat, lon, tark, toraPitaja: SE.tp[tp], muut: muut ? muut.split('|') : [] })) : [];
  const sePuhdas = s => fold(s).replace(/[.]/g, '').replace(/^s:t\s*/, 'sankt ').replace(/^st\s+/, 'sankt ').replace(/\s+/g, ' ').trim();
  const SE_PN = new Map(), SE_PF = new Map(), SE_KP = new Map(), SE_KN = new Map();
  const seLisaa = (m, k, v) => { if (!k) return; let a = m.get(k); if (!a) m.set(k, a = []); if (!a.includes(v)) a.push(v); };
  for (const p of SEP) {
    const f = sePuhdas(p.nimi);
    seLisaa(SE_PN, f, p.i); seLisaa(SE_PF, fuzzyKey(f), p.i);
    // "Västerås domkyrkoförsamling", "Stora Malms" ym.: myös ilman jälkiosaa
    const lyh = f.replace(/\s+(domkyrkoförsamling|domkyrkoförs|stadsförsamling|landsförsamling|församling|socken)$/, '');
    if (lyh !== f) { seLisaa(SE_PN, lyh, p.i); seLisaa(SE_PF, fuzzyKey(lyh), p.i); }
  }
  for (const k of SEK) for (const n of [k.nimi, ...k.muut]) {
    const f = sePuhdas(n);
    if (k.pi >= 0) { let m = SE_KP.get(k.pi); if (!m) SE_KP.set(k.pi, m = new Map()); seLisaa(m, f, k); seLisaa(m, fuzzyKey(f), k); }
    seLisaa(SE_KN, f, k);
  }
  const seEt = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };
  // Tukholman kaupunkiseurakunnat ja kaupunginosat: sijoitetaan Tukholmaan
  const SE_STHLM = /^(jakob|jakobs|sankt jakob|jakob och johannes|klara|sankta klara|maria|maria magdalena|katarina|ulrika eleonora|kungsholm|kungsholmen|hedvig eleonora|adolf fredrik|johannes|sankt johannes|storkyrko|storkyrkoförsamlingen|nikolai|sankt nikolai|ladugårdslandet|östermalm|södermalm|norrmalm|gamla stan|staden mellan broarna|tyska|tyska församlingen|finska församlingen|skeppsholmen|gustav vasa|oscar|engelbrekt|matteus)$/;
  // Suomenkieliset ja englanninkieliset nimet Ruotsin kaupungeille
  const SE_EKSO = new Map([['tukholma', 'Stockholm'], ['haaparanta', 'Haparanda'], ['kiiruna', 'Kiruna'], ['uumaja', 'Umeå'], ['luulaja', 'Luleå'], ['piitime', 'Piteå'],
    ['kaaresuvanto', 'Karesuando'], ['gothenburg', 'Göteborg'], ['gotenburg', 'Göteborg'], ['goteborg', 'Göteborg'], ['upsala', 'Uppsala'], ['norrkoping', 'Norrköping'], ['vasteras', 'Västerås']]);
  const SE_MAAT = /^(sweden|sverige|ruotsi|schweden|suède|swedish empire|norge|norway|norja|noreg)$/;
  const SE_KYLAPAATE = /\s+(by|byn|gård|gården|gard|garden|säteri|sateri|mellangård|prästgård|prästgårde|bruk|slott|castle|hemman|socken)$/;
  // Pitäjäehdokkaat merkinnän osalle: tarkka nimi, sitten kirjoitusasun normalisointi
  function sePitajaEhd(s) {
    let f = sePuhdas(s);
    const lfs = /\s(lfs|landsförsamling|landsförs|landsforsamling)$/.test(f), sn = /\s(sn|socken|församling|forsamling|förs|fs)$/.test(f);
    f = f.replace(/\s+(lfs|landsförsamling|landsförs|landsforsamling|sn|socken|församling|forsamling|förs|fs|domkyrkoförsamling|domkyrkoförs|domkyrkoförsamlingen|stadsförsamling|municipality|kommun|stad|city)$/, '').trim();
    const v = [f]; if (sn && /s$/.test(f)) v.push(f.slice(0, -1));
    let ids = [...new Set(v.flatMap(x => SE_PN.get(x) || []))], sumea = false;
    if (!ids.length && f.length >= 5) { ids = [...new Set(v.flatMap(x => SE_PF.get(fuzzyKey(x)) || []))]; sumea = ids.length > 0; }
    // "Fågelås" ~ "Södra Fågelås": ilman ilmansuunta- tai kokoetuliitettä, jos tällainen pitäjä on vain yksi
    if (!ids.length && f.length >= 4) { const e = SEP.filter(p => new RegExp('^(norra|södra|västra|östra|stora|lilla|övre|nedre) ' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$').test(sePuhdas(p.nimi))); if (e.length === 1) { ids = [e[0].i]; sumea = true; } }
    // Kaupunki ja samanniminen maaseurakunta (Umeå, Gävle): ilman lfs-merkintää kaupunki, muuten maaseurakunta
    if (ids.some(i => SEP[i].typ === 2) && ids.some(i => SEP[i].typ === 1)) {
      const pois = lfs || sn ? 2 : 1, jaa = 3 - pois;
      ids = ids.filter(i => SEP[i].typ !== pois || !ids.some(j => SEP[j].typ === jaa && seEt(SEP[i].lat, SEP[i].lon, SEP[j].lat, SEP[j].lon) < 30));
    }
    return { ids, sumea };
  }
  const seOmaNimi = (s, pi) => { const f = sePuhdas(s).replace(/\s+(kommun|municipality|stad|city|lfs|landsförsamling|sn|socken|församling|fs)$/, ''); const p = sePuhdas(SEP[pi].nimi); return f === p || (f.length >= 5 && fuzzyKey(f) === fuzzyKey(p)); };
  function seKylaPitajassa(s, pi) {
    const m = SE_KP.get(pi); if (!m) return [];
    const f = sePuhdas(s), f2 = f.replace(SE_KYLAPAATE, '').trim();
    for (const x of [f, f2]) { if (x.length < 2) continue; const h = m.get(x); if (h) return h; }
    for (const x of [f, f2]) { if (x.length < 4) continue; const h = m.get(fuzzyKey(x)); if (h) return h; }
    return [];
  }
  function ruotsiSijainti(paikka) {
    if (!SE_OK || !paikka) return null;
    const raw = [...(paikka.osat || []), paikka.pitaja, paikka.maa].filter(Boolean);
    let alue = null, norja = false;
    const osat = [], alt = [];
    for (let s of raw) {
      s = String(s).replace(/\s*\(([A-Z]{1,2})\)\s*/g, (m, l) => { if (SE_KIRJ[l] && !alue) alue = SE_KIRJ[l]; return ' '; }).replace(/\s+/g, ' ').trim();
      // Muut sulkeet ("(Annan uppgift 1637)") ja lainausmerkeissä oleva vapaa teksti eivät ole paikannimiä; "Gefle (Gävle)": sulkeissa rinnakkaisnimi
      const sulk = (s.match(/\(([^()]{3,40})\)/) || [])[1];
      s = s.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
      if (!s || /^["“]/.test(s) || /^\d[\d\s]*$/.test(s)) continue;
      const f = fold(s);
      if (SE_MAAT.test(f)) { if (/^(norge|norway|norja|noreg)$/.test(f)) norja = true; continue; }
      if (/^[A-Z]{1,2}$/.test(s) && SE_KIRJ[s]) { alue = alue || SE_KIRJ[s]; continue; }
      const a = SE_ALUEET.get(f) || SE_ALUEET.get(f.replace(/\s+(county|län|lan)$/, '')) || SE_ALUEET.get(f.replace(/\s+\(?[a-z]{1,2}\)?$/, ''));
      if (a) { alue = alue || a; continue; }
      osat.push(s); alt.push(sulk && !/\d/.test(sulk) ? sulk.trim() : null);
    }
    // Norjaksi merkitty paikka (Jämtland ja Härjedalen ennen 1645, Bohuslän ennen 1658) haetaan vain, jos merkinnässä on Ruotsin maakunta
    if (norja && !alue) return null;
    if (!osat.length) return null;
    const sthlm = (alue && alue.nimi === 'Stockholms län') || osat.some(s => fold(s) === 'stockholm');
    const C = osat.map((s, i) => {
      let c = sePitajaEhd(s);
      if (!c.ids.length && alt[i]) c = sePitajaEhd(alt[i]);
      if (!c.ids.length || c.sumea) { const e = SE_EKSO.get(sePuhdas(s)) || (ULKOPAIKAT.get(fold(s)) || {}).alue === 'Ruotsi' && ULKOPAIKAT.get(fold(s)).nimi; if (e) c = sePitajaEhd(e); }
      if (!c.ids.length && sthlm && SE_STHLM.test(sePuhdas(s))) c = sePitajaEhd('Stockholm');
      return c;
    });
    const lahin = (ids, lat, lon) => ids.slice().sort((x, y) => seEt(SEP[x].lat, SEP[x].lon, lat, lon) - seEt(SEP[y].lat, SEP[y].lon, lat, lon));
    let valinta = null, perusteet = [];
    for (let a = 0; a < osat.length && !valinta; a++) {
      let ehd = C[a].ids;
      if (!ehd.length) continue;
      if (C[a].sumea && !alue && !osat.slice(a + 1).some((_, k) => C[a + 1 + k].ids.length)) {
        const f = sePuhdas(osat[a]); ehd = ehd.filter(i => lev(f, sePuhdas(SEP[i].nimi), 2) <= 1);
        if (!ehd.length) continue;
      }
      // Osa voi olla kylä myöhemmin mainitussa pitäjässä ("Ekeby, Kumla"): silloin pitäjä on myöhempi osa
      let kylaMyoh = false;
      for (let b = a + 1; b < osat.length && !kylaMyoh; b++) for (const j of C[b].ids) if (!seOmaNimi(osat[a], j) && seKylaPitajassa(osat[a], j).length) { kylaMyoh = true; break; }
      if (kylaMyoh) continue;
      // Myöhemmät osat (kunta, kaupunki) rajaavat samannimiset pitäjät: niiden pitää olla lähellä toisiaan
      const myoh = []; for (let b = a + 1; b < osat.length; b++) if (C[b].ids.length) myoh.push(C[b].ids);
      if (myoh.length) {
        const ok = ehd.filter(i => myoh.some(L => L.some(j => seEt(SEP[i].lat, SEP[i].lon, SEP[j].lat, SEP[j].lon) < 35)));
        if (!ok.length) continue;
        if (ok.length < ehd.length) perusteet.push('samannimisistä valittu muiden merkinnän nimien perusteella');
        ehd = ok;
      }
      if (ehd.length > 1) {
        const vk = ehd.filter(i => osat.slice(0, a).some(s => seKylaPitajassa(s, i).length));
        if (vk.length === 1) { ehd = vk; perusteet.push('samannimisistä valittu se, jossa merkinnän kylä on'); }
      }
      if (alue) {
        const ok = ehd.filter(i => seEt(SEP[i].lat, SEP[i].lon, alue.lat, alue.lon) < 260);
        if (!ok.length) continue;
        if (ok.length > 1) { ehd = [lahin(ok, alue.lat, alue.lon)[0]]; perusteet.push(`samannimisistä valittu lähin alueeseen ${alue.nimi}`); }
        else ehd = ok;
      }
      if (ehd.length > 1 && myoh.length) { const j = myoh[0][0]; ehd = [lahin(ehd, SEP[j].lat, SEP[j].lon)[0]]; }
      if (ehd.length > 1) return { monitulkintainen: true, nimi: osat[a], ehdokkaat: ehd.map(i => SEP[i]) };
      valinta = { p: SEP[ehd[0]], osa: a, sumea: C[a].sumea };
    }
    // Kylä valitun pitäjän sisältä: lähinnä pitäjää olevasta osasta alkaen
    if (valinta) {
      for (let a = valinta.osa - 1; a >= 0; a--) {
        if (seOmaNimi(osat[a], valinta.p.i)) continue;
        const h = seKylaPitajassa(osat[a], valinta.p.i);
        if (!h.length) continue;
        const k = h.slice().sort((x, y) => x.tark - y.tark)[0];
        return { taso: 'kyla', kyla: k, pitaja: valinta.p, nimi: k.nimi, id: k.id, lat: k.lat, lon: k.lon, tark: k.tark, osa: osat[a], pitajaOsa: osat[valinta.osa],
          useita: h.length > 1, sumea: valinta.sumea, perusteet };
      }
      return { taso: 'pitaja', pitaja: valinta.p, nimi: valinta.p.nimi, id: valinta.p.koodi, lat: valinta.p.lat, lon: valinta.p.lon, pitajaOsa: osat[valinta.osa],
        sumea: valinta.sumea, perusteet, kylaOsat: osat.slice(0, valinta.osa) };
    }
    // Ei pitäjää: kylä kelpaa, jos maakunta on merkitty ja maakunnan alueella on vain yksi samanniminen kylä
    if (alue) for (const s of osat) {
      const f = sePuhdas(s), f2 = f.replace(SE_KYLAPAATE, '').trim();
      const h = [...new Set([...(SE_KN.get(f) || []), ...(SE_KN.get(f2) || [])])].filter(k => seEt(k.lat, k.lon, alue.lat, alue.lon) < 150);
      if (h.length === 1) { const k = h[0]; return { taso: 'kyla', kyla: k, pitaja: k.pi >= 0 ? SEP[k.pi] : null, nimi: k.nimi, id: k.id, lat: k.lat, lon: k.lon, tark: k.tark, osa: s,
        eiPitajaa: true, perusteet: [`pitäjää ei ole merkinnässä; alueella ${alue.nimi} on vain yksi tämänniminen kylä`] }; }
    }
    return null;
  }
  const SE_TARK = ['korkea', 'keskitaso', 'matala'];
  function ruotsiSelitys(se) {
    if (se.taso === 'kyla') {
      const pn = se.pitaja ? se.pitaja.nimi : se.kyla.toraPitaja;
      return `Paikka on Ruotsissa: kylä ${se.nimi} (${pn}). Kylän sijainti on Riksarkivetin TORA-rekisteristä (vanhimmat maanmittauskartat 1630–1655), sijainnin tarkkuus ${SE_TARK[se.tark]}, TORA ${se.id}.` +
        (se.useita ? ' Pitäjässä on useampi samanniminen kylä tai tila; valittu tarkimmin paikannettu.' : '') + (se.perusteet.length ? ' ' + se.perusteet.join('; ') + '.' : '');
    }
    return `Paikka on Ruotsissa: ${se.pitaja.typ === 2 ? 'kaupunki' : 'pitäjä'} ${se.nimi}. Tapahtumat on sijoitettu ${se.pitaja.typ === 2 ? 'kaupungin' : 'pitäjän'} alueen keskipisteeseen (Lantmäteriet).` +
      (se.kylaOsat && se.kylaOsat.length ? ` Kylää ${se.kylaOsat.map(s => `"${s}"`).join(', ')} ei löytynyt Riksarkivetin kylistä (ne kattavat noin puolet Ruotsin vanhoista kylistä).` : '') +
      (se.sumea ? ` Nimi "${se.pitajaOsa}" on tulkittu kirjoitusasun perusteella.` : '') + (se.perusteet.length ? ' ' + se.perusteet.join('; ') + '.' : '');
  }
  /* ---------------- 0.17: Viabundus (Pohjois-Euroopan kaupungit ja kylät 1350–1650) ----------------
     Suomen ulkopuoliseksi tunnistettu paikka (Viro, Latvia, Saksa, Tanska, Puola …) sijoitetaan Viabundus-aineiston
     kaupunkiin tai kylään, jos nimi löytyy merkinnän maan alueelta (nykyiset rajat, historialliset naapurit mukana). */
  const VB_OK = !!((VB && VB.n) || (KP && KP.n));
  const VBN = VB && VB.n ? VB.n.map(([id, nimi, ci, lat, lon, liput, alku, loppu, wd, muut], i) => ({ i, id, nimi, maa: VB.mk[ci], lat, lon, kaupunki: !!(liput & 2), alku, loppu, wd, muut: muut ? muut.split('|') : [], lahde: 'viabundus' })) : [];
  // 0.17: Itämeren alueen nykyiset kaupungit, joita Viabundus ei kata (Pietari, Petroskoi, Oslo, Kaunas …), Wikidatasta (CC0)
  if (KP && KP.n) for (const [wd, nimi, maa, lat, lon, asukkaita, muut, laji] of KP.n) VBN.push({ i: VBN.length, id: wd, nimi, maa, lat, lon, kaupunki: laji !== 'inkeri', inkeri: laji === 'inkeri', wd, asukkaita, muut: muut ? muut.split('|') : [], lahde: 'wikidata' });   // 0.17: Inkerin pitäjät
  const VB_IDX = new Map(), VB_FZ = new Map();
  const vbPuhdas = s => fold(s).replace(/ß/g, 'ss').replace(/^(st|sankt|s|saint|sv)\.?\s+/, 'sankt ').replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
  // "Naumburg (Saale)": myös ilman sulkeissa olevaa tarkennetta, jotta samannimiset paikat tunnistetaan monitulkintaisiksi
  for (const n of VBN) for (const x of [n.nimi, ...n.muut]) for (const f of new Set([vbPuhdas(x), vbPuhdas(x.replace(/\s*\(.*?\)\s*/g, ' '))])) { if (f.length < 2) continue; seLisaa(VB_IDX, f, n); if (f.length >= 4) seLisaa(VB_FZ, fuzzyKey(f), n); }
  // Merkinnän maa -> sallitut nykyiset maat (historialliset rajat: Liivinmaa, Preussi, Schleswig, Venäjän keisarikunta …)
  const VB_MAAT = { Viro: ['EE', 'LV'], Latvia: ['LV', 'EE'], Baltia: ['EE', 'LV', 'LT'], Liettua: ['LT', 'PL', 'BY', 'RU'], Puola: ['PL', 'LT', 'BY', 'UA', 'DE'],
    Saksa: ['DE', 'PL', 'RU', 'LT', 'DK'], Tanska: ['DK', 'DE', 'SE'], Norja: ['NO', 'SE'], 'Venäjä': ['RU', 'EE', 'LV', 'LT'], Alankomaat: ['NL', 'BE'],
    Belgia: ['BE', 'NL'], Ruotsi: ['SE'], 'Tšekki': ['CZ'], 'Itävalta': ['AT'], Sveitsi: ['CH'] };
  const VB_MAANIMI = { EE: 'Viro', LV: 'Latvia', LT: 'Liettua', PL: 'Puola', DE: 'Saksa', DK: 'Tanska', SE: 'Ruotsi', NO: 'Norja', RU: 'Venäjä', BY: 'Valko-Venäjä', UA: 'Ukraina',
    NL: 'Alankomaat', BE: 'Belgia', CZ: 'Tšekki', AT: 'Itävalta', CH: 'Sveitsi', FR: 'Ranska', LU: 'Luxemburg' };
  const VB_ALUEET = new Map(), VB_ALUE_PAATE = new Map();
  {
    const a = (lat, lon, ...al) => { for (const x of al) VB_ALUEET.set(fold(x), { nimi: al[0], lat, lon }); };
    a(53.9, 14.2, 'Pommern', 'pomerania', 'pommeri', 'svenska pommern', 'swedish pomerania', 'ruotsin pommeri', 'vorpommern', 'hinterpommern', 'pomorze');
    a(53.7, 12.0, 'Mecklenburg', 'meklenburg', 'mecklenburg-schwerin', 'mecklenburg-vorpommern');
    a(54.1, 10.0, 'Holstein', 'schleswig-holstein'); a(54.6, 9.3, 'Schleswig', 'slesvig', 'sønderjylland');
    a(52.5, 13.3, 'Brandenburg', 'mark brandenburg'); a(51.8, 7.9, 'Westfalen', 'westphalia'); a(51.0, 13.2, 'Sachsen', 'saxony');
    a(52.5, 9.7, 'Provinz Hannover', 'königreich hannover', 'kingdom of hanover', 'niedersachsen', 'lower saxony'); a(53.1, 8.2, 'Herzogtum Oldenburg', 'oldenburger land', 'grand duchy of oldenburg'); a(53.4, 7.3, 'Ostfriesland', 'east frisia', 'friesland');
    a(53.5, 10.6, 'Sachsen-Lauenburg', 'herzogtum lauenburg', 'kreis herzogtum lauenburg'); a(48.9, 11.5, 'Bayern', 'bavaria');
    a(54.5, 21.0, 'Ostpreußen', 'ostpreussen', 'east prussia', 'itä-preussi'); a(53.7, 18.8, 'Westpreußen', 'westpreussen', 'west prussia', 'länsi-preussi');
    a(56.8, 22.3, 'Kurland', 'courland', 'kuurinmaa', 'kurzeme', 'kurzemes'); a(57.3, 25.5, 'Livland', 'livonia', 'liivinmaa', 'vidzeme'); a(56.4, 25.5, 'Zemgale', 'semgallen'); a(56.4, 27.3, 'Latgale', 'lettgallen');
    a(59.3, 24.8, 'Harjumaa', 'harju', 'harrien'); a(59.2, 26.5, 'Virumaa', 'ida-virumaa', 'lääne-virumaa', 'wierland', 'wirland'); a(58.9, 23.8, 'Läänemaa', 'wiek');
    a(58.4, 22.5, 'Saaremaa', 'ösel', 'oesel'); a(58.9, 22.6, 'Hiiumaa', 'dagö'); a(58.4, 26.7, 'Tartumaa', 'dorpat kreis'); a(58.4, 24.5, 'Pärnumaa', 'pernau kreis');
    a(58.3, 25.6, 'Viljandimaa', 'fellin kreis'); a(58.9, 25.6, 'Järvamaa', 'jerwen'); a(59.6, 29.5, 'Inkeri', 'ingermanland', 'ingria', 'inkerinmaa'); a(59.8, 30.6, 'Leningradin alue', 'leningrad oblast', 'leningradskaya oblast', 'ленинградская область', 'leningradin lääni', 'pietarin kuvernementti', 'saint petersburg governorate', 'st. petersburg governorate');
    a(68.0, 33.2, 'Murmanskin alue', 'murmansk oblast', 'мурманская область'); a(63.0, 33.0, 'Karjalan tasavalta', 'republic of karelia', 'karelia', 'karjala', 'vienan karjala', 'aunus', 'olonets', 'республика карелия');
    a(57.5, 29.0, 'Pihkovan alue', 'pskov oblast'); a(58.4, 32.5, 'Novgorodin alue', 'novgorod oblast'); a(63.5, 41.5, 'Arkangelin alue', 'arkhangelsk oblast'); a(59.6, 39.5, 'Vologdan alue', 'vologda oblast'); a(57.0, 34.5, 'Tverin alue', 'tver oblast');
    a(50.6, 9.0, 'Hessen', 'hesse'); a(48.6, 9.0, 'Baden-Württemberg', 'baden', 'württemberg', 'bw'); a(51.5, 7.5, 'Nordrhein-Westfalen', 'north rhine-westphalia', 'nrw');
    a(50.3, 7.4, 'Rheinland', 'rheinland-pfalz', 'rhineland'); a(50.9, 11.0, 'Thüringen', 'thuringia'); a(51.9, 11.7, 'Sachsen-Anhalt', 'saxony-anhalt'); a(52.6, 9.7, 'Niedersachsen', 'nds');
    a(56.3, 9.3, 'Midtjylland', 'central denmark region', 'region midtjylland', 'østjylland'); a(55.4, 9.4, 'Syddanmark', 'region of southern denmark', 'region syddanmark');
    a(55.4, 11.7, 'Region Sjælland', 'region zealand'); a(55.8, 12.4, 'Hovedstaden', 'capital region', 'region hovedstaden', 'capital region of denmark'); a(57.0, 10.0, 'Nordjylland', 'north denmark region', 'region nordjylland');
    a(54.8, 11.4, 'Lolland', 'lolland-falster', 'falster');
    a(58.06, 27.07, 'Põlvamaa'); a(57.8, 27.0, 'Võrumaa'); a(57.9, 26.1, 'Valgamaa'); a(58.75, 26.4, 'Jõgevamaa'); a(58.95, 24.7, 'Raplamaa');
    // Maakunnan nimi ilman -maa-päätettä on myös kaupungin nimi (Võru, Põlva): alueeksi vain päätteen kanssa ("Võru County", "Põlva maakond")
    for (const [n, x] of [['põlva', 'põlvamaa'], ['võru', 'võrumaa'], ['valga', 'valgamaa'], ['jõgeva', 'jõgevamaa'], ['rapla', 'raplamaa'], ['harju', 'harjumaa'], ['tartu', 'tartumaa'], ['pärnu', 'pärnumaa'], ['viljandi', 'viljandimaa'], ['lääne', 'läänemaa'], ['ida-viru', 'virumaa'], ['lääne-viru', 'virumaa'], ['saare', 'saaremaa'], ['hiiu', 'hiiumaa'], ['järva', 'järvamaa']]) VB_ALUE_PAATE.set(n, VB_ALUEET.get(x));
    a(56.2, 9.2, 'Jylland', 'jutland', 'jyllanti'); a(55.5, 11.8, 'Sjælland', 'zealand', 'seeland', 'själland'); a(55.3, 10.4, 'Fyn', 'funen'); a(55.1, 14.9, 'Bornholm');
  }
  const VB_EKSO = new Map([['riika', 'riga'], ['riiga', 'riga'], ['tallinna', 'tallinn'], ['tartto', 'tartu'], ['kööpenhamina', 'københavn'], ['köpenhamn', 'københavn'], ['copenhagen', 'københavn'],
    ['kopenhagen', 'københavn'], ['berliini', 'berlin'], ['lyypekki', 'lübeck'], ['lybeck', 'lübeck'], ['hampuri', 'hamburg'], ['dresde', 'dresden'], ['köningsberg', 'königsberg'], ['käkisalmi', ''], ['danzig', 'gdańsk']]);
  const VB_MAASANAT = /^(estonia|eesti|estland|viro|latvia|latvija|lettland|lithuania|lietuva|litauen|liettua|poland|polska|polen|puola|germany|deutschland|tyskland|saksa|preussen|prussia|preussi|denmark|danmark|dänemark|tanska|norway|norge|norja|russia|russland|ryssland|venäjä|russian empire|venäjän keisarikunta|kejsardömet ryssland|baltikum|baltia|netherlands|nederland|holland|alankomaat|hollanti|belgium|belgia|sweden|sverige|ruotsi|deutsches reich|german empire|holy roman empire|heiliges römisches reich|kingdom of prussia|königreich preußen)$/;
  function viabundusSijainti(paikka, maa, vihje) {
    if (!VB_OK || !paikka || !VB_MAAT[maa]) return null;
    const sallitut = new Set(VB_MAAT[maa]);
    const kelpaa = n => sallitut.has(n.maa) && !(n.maa === 'RU' && maa === 'Saksa' && n.lon > 23);   // Saksa: Venäjältä vain Kaliningradin alue
    const raw = [...(paikka.osat || []), paikka.pitaja, paikka.maa].filter(Boolean);
    let alue = null; const osat = [];
    for (let s of raw) {
      s = String(s).replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
      if (!s || /^["“]/.test(s) || /^\d[\d\s]*$/.test(s)) continue;
      const f = fold(s);
      if (VB_MAASANAT.test(f)) continue;
      const f2 = f.replace(/\s+(county|maakond|kreis|gouvernement|governorate|guberniya|kuvernementti|lääni|province|provinz)$/, '');
      const a = VB_ALUEET.get(f) || (f2 !== f ? VB_ALUEET.get(f2) || VB_ALUE_PAATE.get(f2) : null);
      if (a) { alue = alue || a; continue; }
      // "St. Petersburg - Pietari", "Reval / Tallinn": kumpikin puoli omana nimenään
      if (/\s[-–\/]\s/.test(s)) { osat.push(...s.split(/\s[-–\/]\s/).map(x => x.trim()).filter(Boolean)); continue; }
      osat.push(s);
    }
    if (vihje && !osat.some(s => fold(s) === fold(vihje))) osat.push(vihje);
    if (!osat.length) return null;
    const ehdokkaat = s => {
      let f = vbPuhdas(s); if (VB_EKSO.has(f)) f = vbPuhdas(VB_EKSO.get(f) || '-');
      const f2 = f.replace(/\s+(stadt|stad|city|town|linn|pilsēta|miestas|by|dorf|gut|hof|mõis|muiža|manor|kirchspiel|kihelkond|parish|pagasts)$/, '').trim();
      let h = [...new Set([...(VB_IDX.get(f) || []), ...(f2 !== f ? VB_IDX.get(f2) || [] : [])])].filter(kelpaa), sumea = false;
      // Paikan oma (nykyinen) nimi ratkaisee ennen vanhoja nimimuotoja: "Berlin" on Berlin, ei Barlinek (Berlinichen)
      const oma = new Set(h.filter(n => { const g = vbPuhdas(n.nimi); return [f, f2].some(x => g === x || g.startsWith(x + ' ')); }));   // myös "Frankfurt am Main", "Frankfurt (Oder)"
      if (!h.length && f2.length >= 4) { h = (VB_FZ.get(fuzzyKey(f2)) || []).filter(kelpaa).filter(n => [n.nimi, ...n.muut].some(x => lev(vbPuhdas(x), f2, 2) <= 1)); sumea = h.length > 0; }
      return { h, sumea, oma };
    };
    const C = osat.map(ehdokkaat);
    for (let a = 0; a < osat.length; a++) {
      let h = C[a].h; if (!h.length) continue;
      // Myöhemmin mainittu paikka rajaa: ehdokkaan pitää olla sen lähellä
      const myoh = []; for (let b = a + 1; b < osat.length; b++) if (C[b].h.length) myoh.push(C[b].h);
      if (myoh.length) { const ok = h.filter(n => myoh.some(L => L.some(m => m !== n && seEt(n.lat, n.lon, m.lat, m.lon) < 50))); if (ok.length) h = ok; else if (a < osat.length - 1) continue; }
      let peruste = '';
      // Merkinnän alue (maakunta, osavaltio) rajaa: kaukana oleva samanniminen paikka ei kelpaa ("Freiburg, Baden-Württemberg" ≠ Freiburg (Elbe))
      if (alue) { h = h.filter(n => seEt(n.lat, n.lon, alue.lat, alue.lon) < 250); if (!h.length) continue; }
      // Paikan oma (nykyinen) nimi ratkaisee ennen vanhoja nimimuotoja: "Berlin" on Berlin, ei Barlinek (Berlinichen)
      { const o = h.filter(n => C[a].oma && C[a].oma.has(n)); if (o.length && o.length < h.length) h = o; }
      if (h.length > 1 && alue) { const ok = h.filter(n => seEt(n.lat, n.lon, alue.lat, alue.lon) < 200); if (ok.length) { h = ok.sort((x, y) => seEt(x.lat, x.lon, alue.lat, alue.lon) - seEt(y.lat, y.lon, alue.lat, alue.lon)); h = [h[0]]; peruste = `samannimisistä valittu lähin alueeseen ${alue.nimi}`; } }
      if (h.length > 1 && h.every(n => seEt(n.lat, n.lon, h[0].lat, h[0].lon) < 10)) h = [h.find(n => n.kaupunki) || h[0]];
      if (h.length > 1) { const k = h.filter(n => n.kaupunki); if (k.length === 1) { h = k; peruste = 'samannimisistä valittu kaupunki'; } }
      if (h.length > 1) return { monitulkintainen: true, nimi: osat[a], ehdokkaat: h.slice(0, 6) };
      const n = h[0];
      return { solmu: n, osa: osat[a], sumea: C[a].sumea, peruste };
    }
    return null;
  }
  // Yhteinen muoto Suomen ulkopuoliselle sijainnille (käyttöliittymä näyttää sen samalla tavalla lähteestä riippumatta)
  function ulkoRuotsi(se) {
    const k = se.taso === 'kyla', kaup = !k && se.pitaja.typ === 2;
    return { lahde: 'ruotsi', taso: k ? 'kyla' : 'pitaja', nimi: se.nimi, avain: (k ? 'tora' : 'lm') + se.id, lat: se.lat, lon: se.lon, maa: 'Ruotsi',
      alue: k ? (se.pitaja ? se.pitaja.nimi : se.kyla.toraPitaja) : (se.pitaja.maakunta || ''), kaupunki: kaup,
      tyyppiTeksti: k ? 'kylä tai tila' : kaup ? 'kaupunki' : 'pitäjä', tunniste: k ? 'TORA ' + se.id : '',
      linkki: k ? { url: 'https://sok.riksarkivet.se/topografi/' + se.id, teksti: 'TORA ' + se.id } : null,
      huomio: k ? `Kylän sijainti on Riksarkivetin TORA-rekisteristä (vanhimmat maanmittauskartat 1630–1655, CC BY 4.0). Sijainnin tarkkuus: ${SE_TARK[se.tark]}.`
        : `Tapahtumat on sijoitettu ${kaup ? 'kaupungin' : 'pitäjän'} alueen keskipisteeseen (Lantmäteriet, Geoshapes för socknar i Sverige, CC0). Kylä löytyy vain osalle Ruotsin paikoista: Riksarkivetin kylät kattavat noin puolet Ruotsin vanhoista kylistä.`,
      vienti: k ? 'Ruotsin kylä (Riksarkivet, TORA)' : `Ruotsin ${kaup ? 'kaupunki' : 'pitäjä'} (alueen keskipiste, Lantmäteriet)`,
      tapa: k ? 'Ruotsin kylä (Riksarkivet, TORA)' : `Ruotsin ${kaup ? 'kaupunki' : 'pitäjä'} (Lantmäteriet)`, selitys: ruotsiSelitys(se), ruotsi: se };
  }
  function ulkoViabundus(v) {
    const n = v.solmu, maa = VB_MAANIMI[n.maa] || n.maa, tt = n.inkeri ? 'Inkerin pitäjä' : n.kaupunki ? 'kaupunki' : 'kylä tai asutus', wdl = n.lahde === 'wikidata';
    if (n.inkeri) {
      const likim = n.nimi === 'Soikkola';
      return { lahde: 'wikidata', taso: 'pitaja', nimi: n.nimi, avain: 'wd' + n.id, lat: n.lat, lon: n.lon, maa, alue: 'Inkeri', kaupunki: false, tyyppiTeksti: 'Inkerin pitäjä',
        tunniste: 'Wikidata ' + n.id, linkki: { url: 'https://www.wikidata.org/wiki/' + n.wd, teksti: 'Wikidata' },
        huomio: `Inkerin luterilainen pitäjä. Tapahtumat on sijoitettu ${likim ? 'Soikinan niemimaan keskikohtaan (likimääräinen sijainti)' : 'pitäjän kirkonkylään tai kirkolle'}. Sijainti on Wikidatasta (CC0).${n.muut.length ? ' Muut nimet: ' + n.muut.join(', ') + '.' : ''}`,
        vienti: 'Inkerin pitäjä (kirkonkylä, Wikidata)', tapa: 'Inkerin pitäjä (Wikidata)',
        selitys: `Paikka on Inkerissä (nykyisin Venäjää): ${n.nimi}n pitäjä. Tapahtumat on sijoitettu ${likim ? 'Soikinan niemimaan keskikohtaan, koska kirkonkylän sijaintia ei löytynyt' : 'pitäjän kirkonkylään tai kirkolle'} (Wikidata).` };
    }
    const lahdeT = wdl ? 'Wikidatasta (nykyinen kaupunki, CC0)' : 'Viabundus-aineistosta (1350–1650)';
    return { lahde: n.lahde, taso: 'paikka', nimi: n.nimi, avain: (wdl ? 'wd' : 'vb') + n.id, lat: n.lat, lon: n.lon, maa, alue: '', kaupunki: n.kaupunki, tyyppiTeksti: tt,
      tunniste: wdl ? 'Wikidata ' + n.id : 'Viabundus ' + n.id, linkki: n.wd ? { url: 'https://www.wikidata.org/wiki/' + n.wd, teksti: 'Wikidata' } : null,
      huomio: (wdl ? `Sijainti on Wikidatasta (CC0): nykyinen kaupunki${n.asukkaita ? `, noin ${Math.round(n.asukkaita / 1000) >= 1 ? Math.round(n.asukkaita / 1000).toLocaleString('fi-FI') + ' 000' : n.asukkaita} asukasta` : ''}.`
        : 'Sijainti on Viabundus-aineistosta (Pohjois-Euroopan kaupungit, kylät ja tiet 1350–1650, CC BY 4.0).') + (n.muut.length ? ' Muut nimet: ' + n.muut.slice(0, 8).join(', ') + '.' : ''),
      vienti: `${maa}: ${tt} (${wdl ? 'Wikidata' : 'Viabundus'})`, tapa: `${tt} (${wdl ? 'Wikidata' : 'Viabundus'})`,
      selitys: `Paikka on Suomen ulkopuolella (${maa}): ${tt} ${n.nimi}${fold(n.nimi) !== fold(v.osa) ? ` (merkinnässä "${v.osa}")` : ''}. Sijainti on ${lahdeT}.` +
        (v.sumea ? ` Nimi on tulkittu kirjoitusasun perusteella.` : '') + (v.peruste ? ' ' + v.peruste[0].toUpperCase() + v.peruste.slice(1) + '.' : '') };
  }
  const PARISH_ROWS = KEYS.map(() => []);
  const NAME_F = new Map(), NAME_K = new Map();
  const addIdx = (m, k, r) => { if (!k) return; let a = m.get(k); if (!a) m.set(k, a = []); if (a[a.length - 1] !== r) a.push(r); };

  const ROWS = RAW.r.map((a, i) => {
    const [id, x, y, nimi, nimi2, muu, start, end, vi, rt, rki, rkyla, placeid, wd, yso, beb, her, df, a1560, maara] = a;
    const v = vi.map(k => P[k]);
    const r = { i, id, x, y, nimi, nimi2: nimi2 || nimi, muut: muu ? muu.split(';').map(s => s.trim()).filter(Boolean) : [],
      start, end, v, rt, rkunta: P[rki], rkyla, placeid, wd, yso, beb, her, df, a1560, maara };
    r.status = end === 9999 ? 'ole' : (end === 1944 ? 'luo' : 'lak');
    r.vc = v.map(s => s.replace(/\?+/g, '').replace(/\s+/g, ' ').trim());
    r.vu = v.map(s => s.includes('?'));
    r.vl = r.vc.map(s => s.toLowerCase());
    if (x != null) { const [lat, lon] = Koord.tm35ToWgs(x, y); r.lat = lat; r.lon = lon; }
    const seen = new Set(), vars = [];
    const add = (s, t) => {
      if (!s) return;
      for (const s2 of [s, s.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+\d+$/, '').trim()]) {
        const f = fold(s2); if (!f || seen.has(f)) continue; seen.add(f);
        vars.push({ s: s2, t, f, k: fuzzyKey(s2) });
      }
    };
    add(nimi, 0); add(r.nimi2, 1); r.muut.forEach(m => add(m, 2)); add(rkyla, 3);
    r.vars = vars;
    for (const vv of vars) { addIdx(NAME_F, vv.f, r); addIdx(NAME_K, vv.k, r); }
    // pitäjäavaimet: avain -> { mask (ajankohdat, bitti 11 = rekisterikunta 2013), role }
    r.pk = new Map();
    for (let j = 0; j < 12; j++) {
      const pi = j < 11 ? vi[j] : rki;
      for (const [k, role] of PAV[pi] || []) {
        let e = r.pk.get(k);
        if (!e) { e = { mask: 0, role }; r.pk.set(k, e); PARISH_ROWS[k].push(r); }
        e.mask |= 1 << j; if (role < e.role) e.role = role;
      }
    }
    r.oldParish = r.vc.slice(0, 8).find(s => s) || r.vc.find(s => s) || '';
    return r;
  });
  const BY_ID = new Map(ROWS.map(r => [r.id, r]));
  // Luovutetun alueen 1900-luvulla perustetut kunnat (tyokalut/kunnat_1939.tsv): kunta on kylän pitäjä ajankohtana 1950
  // (bitti 8), eli tapahtumissa noin vuodesta 1925 alkaen. Kylän emäpitäjä säilyy aiemmilla ajankohdilla.
  // Kolmas alkio (tyokalut/maarekisteri_kylat.tsv): 1 = vanha kunta maarekisterin mukaan (ajankohta 1950), 2 = kylällä ei
  // aineistossa pitäjää lainkaan (ajankohdat 1850–1950). Näille ei näytetä 1900-luvun kunnan merkintää.
  for (const [id, k, laji] of RAW.lk || []) {
    const r = BY_ID.get(id); if (!r || k == null || k >= KEYS.length) continue;
    let e = r.pk.get(k);
    if (!e) { e = { mask: 0, role: 0 }; r.pk.set(k, e); PARISH_ROWS[k].push(r); }
    e.mask |= laji === 2 ? (1 << 6 | 1 << 7 | 1 << 8) : 1 << 8; e.role = 0;
    if (!laji) r.kunta1939 = KNAMES[k]; else if (!r.oldParish) r.oldParish = KNAMES[k];
  }
  /* --- 0.18: pohjoisen täydennykset ---
     1) Pitäjättömät kylät: Petsamon sekä Sallan ja Kuusamon vuonna 1940 luovutettujen osien kylät ovat kyläaineistossa
        ilman pitäjää (pitäjä "x"). Ne liitetään pitäjäänsä sijainnin perusteella, kuten luovutetun Karjalan kylät
        taulukossa maarekisteri_kylat.tsv (ajankohdat 1850–1950).
     2) Sama pitäjä vanhalla ja uudella nimellä: Kuolajärvi nimettiin Sallaksi 1936 ja Muonionniska Muonioksi 1923.
        Aineistossa vanhalla nimellä on vain osa kylistä, joten vanhan nimen kylät liitetään uuteen ja vanha nimi
        tunnistetaan uuden rinnakkaisnimeksi. */
  const liitaPitajaan = (r, k, mask, role) => { let e = r.pk.get(k); if (!e) { e = { mask: 0, role }; r.pk.set(k, e); PARISH_ROWS[k].push(r); } e.mask |= mask; if (role < e.role) e.role = role; };
  for (const r of ROWS) {
    if (r.pk.size || r.lat == null) continue;
    // rooli 1 (heikompi): luovutetun alueen kylät eivät siirrä Sallan ja Kuusamon keskipistettä
    for (const [key, b, role] of [['petsamo', [68.7, 70.2, 28.4, 32.6], 0], ['salla', [66.6, 67.5, 28.9, 30.8], 1], ['kuusamo', [65.6, 66.6, 29.4, 30.6], 1]]) {
      if (!KIDX.has(key) || r.lat < b[0] || r.lat > b[1] || r.lon < b[2] || r.lon > b[3]) continue;
      liitaPitajaan(r, KIDX.get(key), 1 << 6 | 1 << 7 | 1 << 8, role);
      r.pitajaPaatelty = KNAMES[KIDX.get(key)]; r.oldParish = r.pitajaPaatelty;
      break;
    }
  }
  const KORVATUT = new Map();                                      // vanha nimi -> uuden nimen avain
  for (const [vanha, uusi] of [['kuolajärvi', 'salla'], ['muonioniska', 'muonio']]) {
    const kv = KIDX.get(vanha), ku = KIDX.get(uusi);
    if (kv == null || ku == null || !PARISH_ROWS[ku].length) continue;
    for (const r of PARISH_ROWS[kv]) { const ev = r.pk.get(kv); liitaPitajaan(r, ku, ev.mask & 0x7ff, ev.role); }
    KORVATUT.set(vanha, ku);
  }

  /* --- Kylien harvuus (0.18) ---
     Etäisyysrajat (lähialueen kylä 15 km, sumea osuma 20 km kirkonkylästä, lähteen koordinaatit 5 ja 10 km) on mitoitettu
     Etelä- ja Keski-Suomen kylätiheyteen, jossa viidenneksi lähin kylä on noin 3 km päässä. Lapissa, Koillismaalla ja
     Kainuussa matka on 15–40 km, ja saman pitäjän kylät voivat olla yli sadan kilometrin päässä toisistaan. Rajat
     kerrotaan siksi harvuuskertoimella: etäisyys viidenneksi lähimpään kylään jaettuna 10 km:llä, vähintään 1 ja
     enintään 5. Kerroin on 1 noin 90 %:lla kylistä, joten tiheästi asutuilla alueilla mikään ei muutu. */
  const HARVUUS_PERUS = 10000, HARVUUS_MAX = 5;
  (function laskeHarvuus() {
    // Ruutuindeksi (5 km): naapureita haetaan laajenevina kehinä, kunnes viisi lähintä on varmasti löydetty
    const C = 5000, G = new Map(), R = ROWS.filter(r => r.x != null), av = (i, j) => i * 100000 + j;
    for (const r of R) { const k = av(Math.floor(r.x / C), Math.floor(r.y / C)); let a = G.get(k); if (!a) G.set(k, a = []); a.push(r); }
    const lisaa = (d, r, i, j) => { const a = G.get(av(i, j)); if (a) for (const o of a) { const dd = Math.hypot(o.x - r.x, o.y - r.y); if (dd > 100) d.push(dd); } };
    for (const r of R) {
      const cx = Math.floor(r.x / C), cy = Math.floor(r.y / C), d = [];
      let valmis = false;
      for (let rad = 0; rad <= 60 && !valmis; rad++) {
        if (rad === 0) lisaa(d, r, cx, cy);
        else {
          for (let i = cx - rad; i <= cx + rad; i++) { lisaa(d, r, i, cy - rad); lisaa(d, r, i, cy + rad); }
          for (let j = cy - rad + 1; j <= cy + rad - 1; j++) { lisaa(d, r, cx - rad, j); lisaa(d, r, cx + rad, j); }
        }
        if (d.length >= 5) { d.sort((x, y) => x - y); valmis = d[4] <= rad * C; }
      }
      d.sort((x, y) => x - y);
      r.nn5 = d.length ? d[Math.min(4, d.length - 1)] : HARVUUS_PERUS * HARVUUS_MAX;
    }
  })();
  // Kylän harvuuskerroin (1–5)
  const harvuusK = r => r && r.nn5 ? Math.min(HARVUUS_MAX, Math.max(1, r.nn5 / HARVUUS_PERUS)) : 1;
  // Pisteen harvuuskerroin lähimmän kylän mukaan
  function harvuusKerroin(lat, lon) { const l = lahimmat(lat, lon, 1); return l.length ? harvuusK(l[0][1]) : 1; }
  // Pitäjän harvuuskerroin: sen kylien kertoimien mediaani
  const pitHarvuusCache = new Map();
  function pitajanHarvuus(p) {
    if (!p) return 1;
    if (!p.rivit || !p.rivit.length) return p.kaupunki ? harvuusKerroin(p.kaupunki.lat, p.kaupunki.lon) : 1;
    const key = p.k + ':' + p.rivit.length;
    if (pitHarvuusCache.has(key)) return pitHarvuusCache.get(key);
    const ks = p.rivit.filter(r => r.x != null).map(harvuusK).sort((a, b) => a - b);
    const v = ks.length ? ks[Math.floor(ks.length / 2)] : 1;
    pitHarvuusCache.set(key, v);
    return v;
  }
  const kmRaja = m => Math.round(m / 1000);

  const KEY_FK = KEYS.map(k => fuzzyKey(k));

  /* --- Karjalan kartat (kuten versiossa 1.1) --- */
  const KK = {
    url: 'https://www.karjalankartat.fi/',
    box: { e1: 4420000, e2: 4660000, n1: 6650000, n2: 7040000 }, rajaKm: 15,
    maps: { pitaja20: ['Pitäjänkartta 1:20 000', 'OpenLayers.Layer.WMS_6', 20000], topo20: ['Topografinen kartta 1:20 000', 'OpenLayers.Layer.WMS_4', 20000], topo100: ['Topografinen kartta 1:100 000', 'OpenLayers.Layer.WMS_2', 50000] },
    keys: r => r.kk.cls === 'luo' ? ['pitaja20', 'topo20', 'topo100'] : ['topo100'],
    link(r, key) { const [, base, scale] = this.maps[key]; const txt = r.nimi + (r.oldParish ? ` (${r.oldParish})` : ''); return `${this.url}?language=fi&E=${Math.round(r.kk.E)}&N=${Math.round(r.kk.N)}&scale=${scale}&base=${base}&text=${encodeURIComponent(txt)}`; }
  };
  (function laskeKarjalanKartat() {
    const B = KK.box, near = [], luo = [];
    for (const r of ROWS) {
      if (r.x == null || r.lat < 59.5 || r.lat > 63.5 || r.lon < 26 || r.lon > 34) { if (r.status === 'luo' && r.x != null) r.kkUlko = true; continue; }
      const { E, N } = Koord.wgsToKKJ(r.lat, r.lon, 4);
      const inside = E >= B.e1 && E <= B.e2 && N >= B.n1 && N <= B.n2;
      if (r.status === 'luo') { luo.push(r); if (inside) r.kk = { E, N, cls: 'luo' }; else r.kkUlko = true; }
      else if (inside) near.push([r, E, N]);
      if (r.x != null) r._kkAll = true;
    }
    const pool = ROWS.filter(o => o._kkAll), lim = (KK.rajaKm * 1000) ** 2;
    for (const [r, E, N] of near) {
      if (r.status === 'lak') {
        const nb = [];
        for (const o of pool) { if (o === r) continue; const d = (o.x - r.x) ** 2 + (o.y - r.y) ** 2; if (nb.length < 5 || d < nb[nb.length - 1][0]) { nb.push([d, o]); nb.sort((a, b) => a[0] - b[0]); if (nb.length > 5) nb.pop(); } }
        if (nb.filter(([, o]) => o.status === 'luo').length >= 3) { r.kk = { E, N, cls: 'luo' }; continue; }
      }
      if (luo.some(o => (o.x - r.x) ** 2 + (o.y - r.y) ** 2 <= lim)) r.kk = { E, N, cls: 'raja' };
    }
    pool.forEach(o => delete o._kkAll);
  })();

  /* --- Pitäjän tunnistus --- */
  const pitajaCache = new Map();
  function genEhdokkaat(w) {
    const out = [];
    const rules = [['joen', 'joki'], ['järven', 'järvi'], ['lahden', 'lahti'], ['niemen', 'niemi'], ['mäen', 'mäki'], ['veden', 'vesi'], ['kosken', 'koski'], ['salmen', 'salmi'], ['saaren', 'saari'], ['lammin', 'lampi'], ['rannan', 'ranta'], ['kankaan', 'kangas'], ['virran', 'virta'], ['kylän', 'kylä'], ['isten', 'inen'], ['nnön', 'ntö'], ['llan', 'lta'], ['rran', 'rta'], ['ngin', 'nki'], ['ksen', 's'], ['tin', 'tti'], ['kin', 'kki'], ['kan', 'kka'], ['kän', 'kkä'], ['tan', 'tta'], ['pin', 'ppi'], ['don', 'to'], ['een', 'e'], ['en', 'i'], ['in', 'i'], ['in', ''], ['n', '']];
    if (w.startsWith('uuden') && w.length > 7) return genEhdokkaat(w.slice(5)).map(x => 'uusi' + x);
    if (!w.endsWith('n')) return [];
    for (const [a, b] of rules) if (w.endsWith(a)) out.push(w.slice(0, -a.length) + b);
    return out;
  }
  // Kaimapitäjät: aineistossa lääniliitteellä erotetut pitäjät ja liitteetön pitäjä, jonka kylät ovat kaikkien kaimojen
  // yhdiste (Pyhäjärvi = Pyhäjärvi Ul + Pyhäjärvi Vpl + Oulun läänin Pyhäjärvi)
  const LIITE_RE = /^(.+?)\s+(ul|tl|hl|vpl)\.?$/;
  const KAIMA = new Map();                                         // perusnimi -> [{ k, koodi }]
  KNAMES.forEach((n, k) => {
    if (!PARISH_ROWS[k] || !PARISH_ROWS[k].length) return;
    const m = LIITE_RE.exec(fold(n)), b = m ? m[1] : fold(n);
    if (!KAIMA.has(b)) KAIMA.set(b, []);
    KAIMA.get(b).push({ k, koodi: m ? m[2] : null });
  });
  // Ryhmässä pitää olla vähintään kaksi eri pitäjää: lääniliitteiset ja liitteettömän kylät, joita liitteisissä ei ole
  for (const [b, v] of KAIMA) {
    const liit = v.filter(x => x.koodi), plain = v.find(x => !x.koodi);
    const pois = new Set(liit.flatMap(x => PARISH_ROWS[x.k]));
    const n = liit.length + (plain && PARISH_ROWS[plain.k].some(r => !pois.has(r)) ? 1 : 0);
    if (n < 2) KAIMA.delete(b);
  }
  const kaimaRyhma = k => { if (k < 0) return null; const m = LIITE_RE.exec(fold(KNAMES[k])); return KAIMA.get(m ? m[1] : fold(KNAMES[k])) || null; };
  // Pitäjän tarkennus läänitunnisteella. Palauttaa saman pitäjän, jos tunniste ei ratkaise mitään.
  function tarkennaLaanilla(p, koodit) {
    if (!p || p.k < 0 || !koodit || !koodit.length) return p;
    const ryhma = kaimaRyhma(p.k); if (!ryhma) return p;
    const osu = ryhma.filter(x => x.koodi && koodit.includes(x.koodi));
    if (osu.length === 1) return Object.assign(avaimesta(osu[0].k, p.tapa), { laani: osu[0].koodi, peruste: 'lääni' });
    if (osu.length > 1) return p;
    // Liitteetön pitäjä ilman lääniliitteisten kaimojen kyliä ("Pyhäjärvi Ol" = Oulun läänin Pyhäjärvi)
    const plain = ryhma.find(x => !x.koodi); if (!plain) return p;
    const pois = new Set(); for (const x of ryhma) if (x.koodi) for (const r of PARISH_ROWS[x.k]) pois.add(r);
    const rivit = PARISH_ROWS[plain.k].filter(r => !pois.has(r));
    if (!rivit.length) return p;
    // Jäljelle jäävien kylien pitää sijaita tunnisteen läänissä ("Pyhäjärvi, Kuopion lääni" ei ole Oulun läänin Pyhäjärvi)
    const koodi = arvaaLaani(rivit);
    if (!koodi || !koodit.includes(koodi)) return p;
    return { k: plain.k, nimi: `${KNAMES[plain.k]} ${LAANI_NIMI[koodi] || ''}`.trim(), tapa: p.tapa, kaupunki: null, rivit, osajoukko: true, laani: koodi, peruste: 'lääni' };
  }
  // Liitteettömän kaimapitäjän lääni kylien keskipisteen perusteella (vain jos yksiselitteinen)
  function arvaaLaani(rivit) {
    const xs = rivit.filter(r => r.lat != null); if (!xs.length) return null;
    const lat = xs.reduce((a, r) => a + r.lat, 0) / xs.length, lon = xs.reduce((a, r) => a + r.lon, 0) / xs.length;
    const osu = Object.keys(LAANI_LAATIKOT).filter(c => laaniSisalla(lat, lon, [c], 0, false));
    return osu.length === 1 ? osu[0] : null;
  }
  // Kaimapitäjien yhdiste: pitäjä, jonka nimellä on useita pitäjiä eri lääneissä ("Pyhäjärvi", "Koski", "Uusikirkko")
  function kaimat(p) {
    if (!p || p.k < 0 || p.osajoukko || p.laani) return null;
    const ryhma = kaimaRyhma(p.k);
    if (!ryhma || ryhma.find(x => x.k === p.k).koodi) return null;
    const muut = ryhma.filter(x => x.koodi).map(x => KNAMES[x.k]);
    const pois = new Set(); for (const x of ryhma) if (x.koodi) for (const r of PARISH_ROWS[x.k]) pois.add(r);
    const jaa = PARISH_ROWS[p.k].filter(r => !pois.has(r));
    if (jaa.length) { const c = arvaaLaani(jaa); muut.push(c ? `${KNAMES[p.k]} ${LAANI_NIMI[c]}` : `${KNAMES[p.k]} (muu lääni)`); }
    return muut.length > 1 ? muut : null;
  }
  // Kylän perusteella tarkennettu kaimapitäjä: "Metsäkylä, Uusikirkko" -> Uusikirkko Vpl
  function kaimaKylasta(p, r) {
    const ryhma = p && !p.osajoukko && !p.laani ? kaimaRyhma(p.k) : null;
    if (!ryhma || ryhma.find(x => x.k === p.k).koodi) return p;
    const osu = ryhma.filter(x => x.koodi && r.pk.has(x.k));
    if (osu.length === 1) return Object.assign(avaimesta(osu[0].k, p.tapa), { laani: osu[0].koodi, peruste: 'kylä' });
    if (!osu.length) {                                           // kylä kuuluu liitteettömään kaimaan ("Pyhäsalmi, Pyhäjärvi")
      const jaa = PARISH_ROWS[p.k].filter(x => !ryhma.some(y => y.koodi && PARISH_ROWS[y.k].includes(x)));
      const c = jaa.includes(r) ? arvaaLaani(jaa) : null;
      if (c) { const t = tarkennaLaanilla(p, [c]); if (t !== p) t.peruste = 'kylä'; return t; }
    }
    return p;
  }
  // Ristikkäiset nimet: pitäjässä Q on kylä nimeltä P ja pitäjässä P kylä nimeltä Q (Nurmijärvi – Valkjärvi).
  // RISTI: "p|q" -> { rivit: kylät nimeltä P pitäjässä Q, vasta: kylät nimeltä Q pitäjässä P }
  const RISTI = new Map(), RISTI_KAUKO = new Map(), RISTI_RAJA = 20000;
  (() => {
    const nimiK = new Map();
    KNAMES.forEach((n, k) => {
      if (!PARISH_ROWS[k] || !PARISH_ROWS[k].length) return;
      const m = LIITE_RE.exec(fold(n)), b = m ? m[1] : fold(n);
      if (!nimiK.has(b)) nimiK.set(b, []); nimiK.get(b).push(k);
    });
    const yksi = new Map();
    for (const r of ROWS) for (const f of new Set(r.vars.map(v => v.f))) {
      const ps = nimiK.get(f); if (!ps) continue;
      for (const q of r.pk.keys()) {
        if (ps.includes(q)) continue;
        for (const p of ps) { const k = p + '|' + q; if (!yksi.has(k)) yksi.set(k, []); yksi.get(k).push(r); }
      }
    }
    for (const [k, rs] of yksi) {
      const [p, q] = k.split('|'), vasta = yksi.get(q + '|' + p);
      if (!vasta) continue;
      RISTI.set(k, { rivit: rs, vasta });
      // Kaukainen pari: kaikki tulkinnat yli 20 km erillään (paljaan nimen selitystä varten)
      const a = rs.filter(r => r.x != null), b = vasta.filter(r => r.x != null);
      if (a.length && b.length && Math.min(...a.flatMap(x => b.map(y => Math.hypot(x.x - y.x, x.y - y.y)))) > RISTI_RAJA) {
        if (!RISTI_KAUKO.has(+p)) RISTI_KAUKO.set(+p, []);
        for (const r of a) RISTI_KAUKO.get(+p).push({ rivi: r, q: +q });
      }
    }
  })();
  /* --- 0.18: alueen nimi, joka on myös pitäjän nimi ---
     Aluenimistön nimi, jolla on aineistossa samanniminen pitäjä: Karjala (Tl, Mynämäen entinen kappeli) ja Lappi (Tl,
     Rauman seutu). Paljas nimi ilman läänin lyhennettä voi tarkoittaa kumpaa tahansa, ja tulkinta ratkaistaan merkinnän
     muiden osien perusteella (ks. alueVaiPitaja). Pitäjän avain -> { avain, alue, k, pitaja: "Lappi Tl" } */
  const KAIMA_ALUE = new Map();
  for (const [key, an] of ALUENIMET) {
    if (an.tyyppi !== 'suomi' || key.includes(' ') || !KIDX.has(key) || !PARISH_ROWS[KIDX.get(key)].length) continue;
    const k = KIDX.get(key), c = arvaaLaani(PARISH_ROWS[k]);
    KAIMA_ALUE.set(k, { avain: key, alue: an, k, pitaja: `${KNAMES[k]}${c && LAANI_NIMI[c] ? ' ' + LAANI_NIMI[c] : ''}` });
  }
  // Aineistokohtainen oletus paljaalle nimelle: avain -> 'pitaja' | 'alue' (ks. asetaAlueOletukset)
  let ALUE_OLETUS = new Map(), ALUE_LASKURI = new Map();
  function avaimesta(k, tapa, town) {
    const kau = town || (k >= 0 ? TOWNS.get(KEYS[k]) : null) || null;
    return { k, nimi: k >= 0 ? KNAMES[k] : town.nimi, tapa, kaupunki: kau || null, rivit: k >= 0 ? PARISH_ROWS[k] : [] };
  }
  function haeAvain(t) {
    if (KORVATUT.has(t)) {   // 0.18: "Kuolajärvi" = Salla; vanhan nimen niminen kylä on vanha kirkonkylä
      const k = KORVATUT.get(t), kk = PARISH_ROWS[k].find(r => r.x != null && r.vars.some(v => v.t <= 1 && v.f === t));
      return Object.assign(avaimesta(k, 'rinnakkaisnimi'), { vanhaNimi: true }, kk ? { kkRivi: kk } : {});
    }
    if (KIDX.has(t)) return avaimesta(KIDX.get(t), 'tarkka');
    if (AL.has(t)) { const a = AL.get(t); if (KIDX.has(a)) return Object.assign(avaimesta(KIDX.get(a), 'rinnakkaisnimi'), VANHAT_NIMET.has(t) ? { vanhaNimi: true } : {}); if (TOWNS.has(a)) return avaimesta(-1, 'rinnakkaisnimi', TOWNS.get(a)); }
    if (TOWNS.has(t)) return avaimesta(-1, 'kaupunki', TOWNS.get(t));
    return null;
  }
  function tunnistaPitaja(txt) {
    const alt = String(txt).split(/\s+[-–]\s+|\s*\/\s*/).filter(Boolean);
    if (alt.length > 1) {   // "Ruotsinpyhtää - Strömfors", "Uusikylä/Orimattila"
      for (const a of alt) { const r = tunnistaPitaja1(a); if (r) return r; }
      return null;
    }
    const r = tunnistaPitaja1(txt);
    // "Borgå-Porvoo", "Turku-Åbo": saman pitäjän nimet kahdella kielellä ilman välilyöntejä
    const h = (!r || r.tapa === 'sumea') && /^[^\s-]{3,}-[^\s-]{3,}$/.test(String(txt).trim()) ? String(txt).trim().split('-').map(tunnistaPitaja1) : null;
    if (h && h[0] && h[1] && h[0].tapa !== 'sumea' && h[1].tapa !== 'sumea' && ((h[0].k >= 0 && h[0].k === h[1].k) || (h[0].kaupunki && h[0].kaupunki === h[1].kaupunki))) return h[0];
    return r;
  }
  // Kaupungin (tai pitäjän) avain -> saman nimisen maalaispitäjän avain ("Viipurin pitäjä", "Porvoon pitäjä")
  let MAALAIS = null;
  function maalaisPitaja(k) {
    if (k == null || k < 0) return null;
    if (!MAALAIS) {
      MAALAIS = new Map();
      for (let q = 0; q < KEYS.length; q++) {
        const mm = /^(.+n) pitäjä$/.exec(KEYS[q]);
        if (!mm || !PARISH_ROWS[q].length) continue;
        for (const c of genEhdokkaat(mm[1])) { const r = haeAvain(c); if (r && r.k >= 0 && r.k !== q) { if (!MAALAIS.has(r.k)) MAALAIS.set(r.k, q); break; } }
      }
    }
    return MAALAIS.has(k) ? MAALAIS.get(k) : null;
  }
  function tunnistaPitaja1(txt) {
    let t = fold(txt).replace(/[?!.:]/g, ' ').replace(/^(st|s:t|sankt)\s/, 's:t ').replace(/\s+/g, ' ').trim();
    if (t.length < 2 || /^\d+$/.test(t)) return null;
    { const m = /^(ol|ul|tl|hl|vpl|ml|kl|vl|ll)\s+(\S.{2,})$/.exec(t); if (m) { const r0 = tunnistaPitaja1(m[2] + ' ' + m[1]); if (r0) return r0; } }   // 0.17
    const lk = 'L|' + fold(txt).trim();
    if (pitajaCache.has(lk)) return pitajaCache.get(lk);
    // Läänitunniste nimen perässä ("Pyhäjärvi Ol", "Koski Hl", "Uusikirkko (Viipurin lääni)")
    const el = haeAvain(t) || haeAvain(fold(txt).replace(/[?!]/g, '').trim()) ? null : erotaLaani(txt);   // "Koski Tl" on jo aineistossa
    if (el && el.perus) {
      const b = tunnistaPitaja1(el.perus);
      if (b && b.k >= 0) { const r = tarkennaLaanilla(b, el.koodit); pitajaCache.set(lk, r); return r; }
    }
    if (pitajaCache.has(t)) return pitajaCache.get(t);
    let res = haeAvain(t) || haeAvain(fold(txt).replace(/[?!]/g, '').trim());
    if (!res) {
      const m = /^(.+?)\s+(mlk|maalaiskunta|maaseurakunta|landskommun|landsförsamling|lk|pitäjä|socken|församling|seurakunta|srk|msrk|kaupunki|kaupunkiseurakunta|stad|kunta|kauppala|köping|kappeli|kapell|kirkonkylä)$/.exec(t);
      const base = m ? m[1] : t;
      if (m) res = haeAvain(base) || (m[2] === 'pitäjä' ? haeAvain(t) : null);
      if (!res) {
        const words = base.split(' '), last = words.pop();
        for (const c of genEhdokkaat(last)) { res = haeAvain([...words, c].join(' ')); if (res) { res.tapa = res.tapa === 'tarkka' ? 'tarkka' : res.tapa; break; } }
      }

      if (!res) {
        // sumea: sama normalisoitu kirjoitusasu tai yhden merkin ero (vähintään 6 merkkiä)
        const fk = fuzzyKey(base);
        if (fk.length >= 4) {
          let best = null, bd = 9, n = 0;
          for (let k = 0; k < KEYS.length; k++) {
            if (!PARISH_ROWS[k].length) continue;
            const d = KEY_FK[k] === fk ? 0 : (fk.length >= 6 && KEY_FK[k][0] === fk[0] ? lev(KEY_FK[k], fk, 1) : 9);
            if (d < bd) { bd = d; best = k; n = 1; } else if (d === bd) n++;
          }
          if (best != null && bd <= 1 && (bd === 0 || n === 1)) { res = avaimesta(best, 'sumea'); res.ero = bd; }   // ero 0: sama nimi normalisoituna (Iso-Kyrö)
        }
      }
    }
    // Maalaiskunta: kaupungin rinnalla oleva maalaispitäjä ("Viipurin mlk" -> Viipurin pitäjä). Kylät haetaan
    // molempien kylistä, koska kylä voi olla aineistossa kaupungin nimellä merkityn pitäjän alla.
    if (res && res.tapa !== 'sumea' && /\s(mlk|maalaiskunta|maaseurakunta|landskommun|landsförsamling|lk|msrk|socken)$/.test(t)) {
      const mk = maalaisPitaja(res.k);
      if (mk != null) res = Object.assign(avaimesta(mk, 'maalaiskunta'), { rivit: [...new Set([...PARISH_ROWS[mk], ...res.rivit])] });
    }
    pitajaCache.set(t, res);
    return res;
  }

  /* --- Kirkonkylä ja pitäjän sijainti --- */
  const kkCache = new Map();
  // Kaupungin ja maalaispitäjän parissa (Porvoo / Porvoon pitäjä) kylä, jonka nimi on toisen pitäjän nimi
  // (Mäntsälä Porvoon pitäjän varhaisena kappelina), on sen pitäjän kirkonkylä eikä maalaispitäjän
  function toisenKirkonkyla(r, k) {
    if (maalaisPitaja(k) == null && ![...MAALAIS.values()].includes(k)) return false;   // maalaisPitaja rakentaa taulun
    const tp = haeAvain(fold(r.nimi));
    return !!(tp && tp.k >= 0 && tp.k !== k && maalaisPitaja(tp.k) !== k && maalaisPitaja(k) !== tp.k);
  }
  function kirkonkyla(k) {
    if (k < 0) return null;
    if (kkCache.has(k)) return kkCache.get(k);
    const key = KEYS[k], rows = PARISH_ROWS[k];
    const lm = LIITE_RE.exec(fold(KNAMES[k])), kb = lm ? lm[1] : key;   // "Koski Hl." -> "koski"
    let best = null, bs = Infinity;
    const bits = n => { let c = 0; while (n) { c += n & 1; n >>= 1; } return c; };
    for (const r of rows) {
      const e = r.pk.get(k);
      let s = 99;
      const m = /^(?:kirkonkylä|kyrkoby) \((.+)\)$/.exec(fold(r.nimi)) || /^(?:kirkonkylä|kyrkoby) \((.+)\)$/.exec(fold(r.nimi2));
      const mp = m ? (m[1] === key || fold(KNAMES[k]) === m[1] ? { k } : tunnistaPitaja(m[1])) : null;
      // "Kirkonkylä (X)": X:n pitää viitata tähän pitäjään (sama avain tai samat ajankohdat, esim. Mikkeli / Mikkelin pitäjä)
      if (mp && (mp.k === k || (r.pk.has(mp.k) && (r.pk.get(mp.k).mask & e.mask & 0x7ff)))) s = 0;
      else if (r.vars.some(v => v.f === key || v.f === kb) && r.vars.some(v => /^(kirkonkylä|kyrkoby)$/.test(v.f))) s = 1;
      else if (r.vars.some(v => v.f === key || v.f === kb)) s = 2;
      else if (r.vars.some(v => /^(kirkonkylä|kyrkoby|kyrkbacka)$/.test(v.f)) && !toisenKirkonkyla(r, k)) s = 3;
      if (s < 99) { s = s * 100 + e.role * 30 + (r.x == null ? 50 : 0) - bits(e.mask); if (s < bs) { bs = s; best = r; } }
    }
    kkCache.set(k, best);
    return best;
  }
  const centroidCache = new Map();
  function keskipiste(k) {
    if (centroidCache.has(k)) return centroidCache.get(k);
    let sx = 0, sy = 0, n = 0;
    for (const r of PARISH_ROWS[k]) { if (r.x == null || r.pk.get(k).role > 0) continue; sx += r.x; sy += r.y; n++; }
    if (!n) for (const r of PARISH_ROWS[k]) { if (r.x == null) continue; sx += r.x; sy += r.y; n++; }
    const res = n ? (() => { const [lat, lon] = Koord.tm35ToWgs(sx / n, sy / n); return { lat, lon, x: sx / n, y: sy / n }; })() : null;
    centroidCache.set(k, res);
    return res;
  }
  // Pitäjätason sijainti: kaupunki -> kirkonkylä -> pitäjän kylien keskipiste
  // Pitäjän kirkonkylä; läänitunnisteella rajatulle kaimapitäjälle vain, jos kirkonkylä kuuluu rajattuun joukkoon
  const kkP = p => { if (p && p.kkRivi) return p.kkRivi; const kk = p && p.k >= 0 ? kirkonkyla(p.k) : null; return kk && (!p.osajoukko || p.rivit.includes(kk)) ? kk : null; };
  function pitajanSijainti(p) {
    if (p.kaupunki) return { lat: p.kaupunki.lat, lon: p.kaupunki.lon, tapa: 'kaupunki', kyla: null };
    const kk = kkP(p);
    if (kk && kk.x != null) return { lat: kk.lat, lon: kk.lon, tapa: 'kirkonkylä', kyla: kk };
    if (p.osajoukko) {
      const xs = p.rivit.filter(r => r.x != null); if (!xs.length) return null;
      const [lat, lon] = Koord.tm35ToWgs(xs.reduce((s, r) => s + r.x, 0) / xs.length, xs.reduce((s, r) => s + r.y, 0) / xs.length);
      return { lat, lon, tapa: 'keskipiste', kyla: null };
    }
    const c = p.k >= 0 ? keskipiste(p.k) : null;
    if (c) return { lat: c.lat, lon: c.lon, tapa: 'keskipiste', kyla: null };
    return null;
  }

  /* --- Paikkamerkinnän osat --- */
  function siivoaOsa(raw) {
    let t = String(raw).replace(/\(.*?\)/g, ' ').replace(/[\[\]{}"“”?!]/g, ' ');
    if (/^\s*\d{5}\s*$/.test(t)) return null;                                           // postinumero
    if (/\d/.test(t) && /(tie|katu|kuja|polku|gatan|vägen|väg|tori|aukio|street|road)\b/i.test(t)) return null;   // katuosoite
    t = t.replace(/(^|\s)([Ss]):(t|ta)(?=\s)/g, '$1$2$3');                               // "S:t Marie" -> "St Marie" (kaksoispiste ei katkaise)
    t = t.replace(/\b(n:o|n:r|nro|no|nr)\.?\s*\d+\w*/gi, ' ').replace(/\b\d+[a-z]?\b/gi, ' ').replace(/[#:;]/g, ' ');
    t = t.replace(/(^|\s)kyrko?\s+by(n|en)?(?=\s|$)/gi, '$1kyrkoby');                    // 0.18: "Kyrko by" = kirkonkylä
    const words = t.split(/\s+/).filter(Boolean);
    let kk = false;
    const keep = [];
    for (const w of words) {
      const f = fold(w).replace(/[.,]$/, '');
      if (KK_SANAT.test(f)) { kk = true; continue; }
      if (TYYPPISANAT.has(f)) continue;
      keep.push(w.replace(/[.,]+$/, ''));
    }
    const s = keep.join(' ').replace(/^[-–\s,.]+|[-–\s,.]+$/g, '').trim();
    if (!s && !kk) return null;
    return { raw: String(raw).trim(), t: s, kk };
  }
  // Osasta kokeiltavat nimimuodot: koko osa, sanat erikseen, ilman etuliitettä (Vähä-Sorsa -> Sorsa)
  function muunnelmat(osa) {
    const out = [], seen = new Set();
    const add = (s, laji) => { const f = fold(s); if (f.length < 3 || seen.has(f) || TYYPPISANAT.has(f)) return; seen.add(f); out.push({ s, f, k: fuzzyKey(s), laji }); };
    add(osa.t, 'koko');
    { const m = /^(.{3,}?)n\s?kylä(ssä|stä|än)?$/.exec(fold(osa.t)); if (m) { add(m[1], 'sana'); for (const g of genetiiviPerusmuodot(m[1])) add(g, 'sana'); } }   // 0.17
    // 0.17: "Oriveden kylä" (kylä omana sananaan, siivouksessa poistettu) -> "orivesi"
    { const f = fold(osa.t), r = fold(osa.raw || ''); if (/(^|\s)kylä(n|ssä|stä)?(\s|$)/.test(r) && /^\S{3,}n$/.test(f)) { const v = f.slice(0, -1); add(v, 'sana'); for (const g of genetiiviPerusmuodot(v)) add(g, 'sana'); } }
    const words = osa.t.split(/[\s]+/).filter(w => w.length >= 3);
    if (words.length > 1) words.forEach(w => add(w, 'sana'));
    for (const w of [osa.t, ...words]) {
      for (const part of w.split('-')) if (part !== w && part.length >= 3) add(part, 'sana');
      const m = ETULIITTEET.exec(fold(w));
      if (m && m[2].length >= 4) add(m[2].replace(/^-/, ''), 'etuliite');
    }
    return out;
  }
  function taso(cv, v) {
    if (cv.f === v.f) return 1;
    if (cv.k && cv.k === v.k) return 2;
    const a = cv.k, b = v.k;
    if (!a || !b) return 0;
    if (a.length >= 4 && b.startsWith(a) && b.length - a.length <= 4) return 3;
    if (b.length >= 5 && a.startsWith(b) && a.length - b.length <= 2) return 3;
    const L = a.length, max = L <= 3 ? 0 : L <= 8 ? 1 : 2;
    if (max && a[0] === b[0] && lev(a, b, max) <= max) return 4;
    return 0;
  }
  const aikaOk = (r, y) => y == null || ((r.start == null || y >= r.start - 60) && (r.end == null || r.end === 9999 || y <= r.end + 60));

  // Etsii osille parhaat kylät annetuista ehdokasriveistä. ensisij = ensisijaisen pitäjän avain.
  function haeKylat(osat, rivit, ensisij, vuosi, maxTaso) {
    const per = nearestPeriod(vuosi ?? 1800);
    const near = (1 << per) | (per > 0 ? 1 << (per - 1) : 0) | (per < 10 ? 1 << (per + 1) : 0) | (1 << 11);
    const best = new Map();
    osat.forEach((osa, oi) => {
      const posP = oi === osat.length - 1 ? 0 : 1;
      const mt = Math.min(maxTaso, osa.maxTaso || 9);
      for (const cv of osa.cv) {
        for (const r of rivit) {
          let bl = 0, bv = null;
          for (const v of r.vars) { const l = taso(cv, v); if (l && (!bl || l < bl || (l === bl && v.t < bv.t))) { bl = l; bv = v; if (l === 1 && v.t === 0) break; } }
          if (!bl || bl > mt) continue;
          const e = ensisij != null ? r.pk.get(ensisij) : null;
          // koko osan osuma on parempi kuin yksittäisen sanan osuma (sana: +150, etuliitteetön: +160)
          let s = bl * 100 + bv.t * 6 + (cv.laji === 'koko' ? 0 : cv.laji === 'sana' ? 150 : 160) + posP;
          if (!aikaOk(r, vuosi)) s += 20;
          if (e) s += ((e.mask & near) ? 0 : 5) + e.role * 4; else s += 10;
          if (r.x == null) s += 3;
          const o = best.get(r);
          if (!o || s < o.pisteet) best.set(r, { rivi: r, taso: bl, pisteet: s, osa: osa.raw, muoto: cv.s, nimimuoto: bv });
        }
      }
    });
    return [...best.values()].sort((a, b) => a.pisteet - b.pisteet);
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // Onko pitäjä a (vasemmalla) pitäjän tai kunnan b osa: valtaosa a:n kylistä on kuulunut b:hen jonakin aikana
  // ("Yrjölä, Messukylä, Tampere"), tai b on kaupunki enintään 30 km päässä a:sta. Ei päde esim. "Massala, Kouvola,
  // Valkeala", jossa Kouvola on Valkealan kylä (nykyinen Kouvola on Valkealaa laajempi).
  function liittyy(a, b) {
    if (a.k >= 0 && b.k >= 0) {
      const rows = PARISH_ROWS[a.k].filter(r => r.pk.get(a.k).role === 0);
      if (rows.length && rows.filter(r => r.pk.has(b.k)).length >= 0.6 * rows.length) return true;
    }
    if (b.kaupunki && a.k >= 0) {
      const c = keskipiste(a.k); if (!c) return false;
      const [E, N] = Koord.wgsToTm35(b.kaupunki.lat, b.kaupunki.lon);
      return Math.hypot(c.x - E, c.y - N) < 30000;
    }
    return false;
  }
  function lahialue(osat, pitaja, vuosi, rajaM) {
    let prow = pitaja.rivit.filter(r => { const e = r.pk.get(pitaja.k); return r.x != null && (!e || e.role === 0); });   // maalaiskunnan rivit voivat olla kaupungin alla
    if (!prow.length) prow = pitaja.rivit.filter(r => r.x != null);   // 0.18: pitäjä, jonka kaikki kylät ovat heikomman avaimen takana ("Karjala")
    if (!prow.length) return [];
    const set = new Set(pitaja.rivit), out = new Map();
    for (const osa of osat) for (const cv of osa.cv) {
      const cand = new Set([...(NAME_F.get(cv.f) || []), ...(NAME_K.get(cv.k) || [])]);
      for (const r of cand) {
        if (set.has(r) || r.x == null) continue;
        let d = Infinity, lahin = null; for (const p of prow) { const dd = dist(r, p); if (dd < d) { d = dd; lahin = p; } }
        // 0.18: harvaan asutulla alueella raja on suurempi. Kerroin on pienempi kylän ja pitäjän lähimmän kylän kertoimista
        // (välimatkan molemmat päät ovat harvaan asuttua seutua), ja laajennettu raja koskee vain koko osan nimeä.
        const raja = rajaM * (cv.laji === 'koko' ? Math.min(harvuusK(r), harvuusK(lahin)) : 1);
        if (d > raja) continue;
        const lvl = r.vars.some(v => v.f === cv.f) ? 1 : 2;
        const s = 500 + lvl * 10 + d / 1000 + (aikaOk(r, vuosi) ? 0 : 20);
        const o = out.get(r);
        if (!o || s < o.pisteet) out.set(r, { rivi: r, taso: 5, pisteet: s, osa: osa.raw, muoto: cv.s, etaisyys: d, raja, nimimuoto: r.vars.find(v => v.f === cv.f || v.k === cv.k) });
      }
    }
    return [...out.values()].sort((a, b) => a.pisteet - b.pisteet);
  }

  /* --- Suomen ulkopuolisuuden tarkistus (ks. ULKOMAAT, ULKOALUEET, ULKOPAIKAT) ---
     T = merkinnän osat, j = pitäjäksi valitun osan indeksi (-1 = ei pitäjää), maa = merkinnän vieras maa.
     Palauttaa { teksti, maa, alue, paikka } tai null, jos paikka voi olla Suomessa. */
  function ulkoTarkistus(paikka, T, j, maa) {
    const tarkkaPit = o => !!(o && o.p && o.p.tapa !== 'sumea');
    const muodot = o => [...nimenMuodot(o.raw), fold(o.t || '')];
    const pit = j >= 0 ? T[j] : null;
    // Ratkaiseva alue (Inkeri, Ruotsin lääni …) tai sekaalue (Leningradin alue). Oikealta vasemmalle, kunnes vastaan
    // tulee tarkasti tunnistettu Suomen pitäjä: sen vasemmalla puolella olevat nimet ovat kyliä tai taloja ("Inkeri, Valkeala").
    let alue = null, seka = null;
    for (let k = T.length - 1; k >= 0; k--) {
      const o = T[k];
      const a = (o.an && o.an.tyyppi !== 'suomi' ? { laji: o.an.tyyppi, nimi: o.an.nimi, maa: o.an.maa, koodit: o.an.koodit } : null) || muodot(o).map(f => ULKOALUEET.get(f)).find(Boolean);   // 0.18: aluenimistö
      if (a) { if (a.laji === 'seka') { seka = seka || Object.assign({ osa: o.raw }, a); continue; } alue = Object.assign({ osa: o.raw }, a); break; }
      if (tarkkaPit(o) && !o.alue) break;
    }
    // Inkerin pitäjä tai ulkomainen kaupunki pitäjän paikalla (oikealta pitäjäksi valittuun osaan asti)
    let up = null, upOsa = null;
    for (let k = T.length - 1; k >= Math.max(j, 0); k--) {
      const o = T[k];
      if (o.alue || o.ulkoAlue) continue;
      if (tarkkaPit(o)) break;
      const x = muodot(o).map(f => ULKOPAIKAT.get(f)).find(Boolean);
      if (x) { up = x; upOsa = o; break; }
    }
    const suomenAlue = T.some(o => muodot(o).some(onSuomenAlue));
    const sumea = pit && pit.p && pit.p.tapa === 'sumea' ? pit.p.nimi : null;
    let teksti = null;
    if (alue) teksti = `merkinnän osa "${alue.osa}" on ${alue.nimi === alue.maa ? `alue maassa ${alue.maa}` : `${alue.nimi} (${alue.maa})`}`;
    else if (maa && maa.laji === 'muu') teksti = `maa on ${maa.nimi}`;
    else if (up) teksti = (up.alue === 'Inkeri' ? `${up.nimi} on Inkerin pitäjä` : `${up.nimi} on Suomen ulkopuolinen kaupunki (${up.alue})`) +
      (upOsa === pit && sumea ? `, ei ${sumea}` : '') + (paikka.suomi ? ', vaikka merkinnässä on maa Suomi' : '');
    else if ((maa && maa.laji === 'venaja') || seka) {
      // 0.18: nimetyn Venäjän alueen (Karjalan tasavalta) pitäjän pitää olla alueella: "Kemi, Karjalan ASNT" ei ole Suomen Kemi
      const sekaUlkona = seka && seka.koodit && seka.koodit.length && tarkkaPit(pit) && (() => { const sj = pitajanSijainti(pit.p); return !!sj && !laaniSisalla(sj.lat, sj.lon, seka.koodit); })();
      if (!tarkkaPit(pit)) teksti = `${maa ? `maa on ${maa.nimi}` : `merkinnän osa "${seka.osa}" on Venäjällä`}, eikä merkinnästä tunnistettu Suomen tai luovutetun alueen pitäjää` + (sumea ? ` (nimi muistuttaa pitäjää ${sumea})` : '') +
        '. Jos paikka on luovutetussa Karjalassa, hae kylä nimellä';
      else if (sekaUlkona) teksti = `merkinnän osa "${seka.osa}" on Venäjällä (${seka.nimi}), eikä pitäjä ${pit.p.nimi} ole sen alueella`;
    } else if (maa && maa.laji === 'ruotsi') {
      if (!(tarkkaPit(pit) && suomenAlue)) teksti = 'maa on Ruotsi' + (tarkkaPit(pit) ? ` (merkinnässä ei ole Suomen lääniä tai maakuntaa, joka osoittaisi Suomen pitäjän ${pit.p.nimi} Ruotsin vallan ajalta)` : '');
    }
    if (!teksti && paikka.lat != null && !tarkkaPit(pit) && !paikka.koordOletus) {
      const l = lahimmat(paikka.lat, paikka.lon, 1);
      if (!l.length || l[0][0] > 40000) teksti = `lähteen koordinaatit ovat ${l.length ? Math.round(l[0][0] / 1000) + ' km:n päässä lähimmästä maakirjakylästä' : 'kyläaineiston alueen ulkopuolella'}`;
    }
    if (!teksti) return null;
    return { teksti, syy: alue ? 'alue' : maa && maa.laji === 'muu' ? 'maa' : up ? 'paikka' : teksti.startsWith('lähteen') ? 'koordinaatit' : 'maa', maa: alue ? alue.maa : maa ? maa.nimi : up ? (up.alue === 'Inkeri' || up.alue === 'Itä-Karjala' ? 'Venäjä' : up.alue) : seka ? seka.maa : null, alue: alue ? alue.nimi : up && up.alue === 'Inkeri' ? 'Inkeri' : seka ? seka.nimi : null, paikka: up ? up.nimi : null };
  }

  // Onko kylä pitäjän kaima (kylän jokin nimi on sama kuin pitäjän nimi)
  const kaima = (r, p) => { const f = fold(p.nimi); return r.vars.some(v => v.f === f); };
  const TAPA_TEKSTI = { 1: 'tarkka nimi', 2: 'vanha kirjoitusasu', 3: 'nimen alkuosa', 4: 'sumea haku', 5: 'lähialue' };
  // Sumean osuman (1–2 kirjaimen ero) suurin sallittu etäisyys pitäjän kirkonkylästä; kauempana osuma jää ehdokkaaksi
  const SUMEA_RAJA = 20000;
  // Kylän etäisyys pitäjän sijainnista (kirkonkylä, kaupunki tai keskipiste) metreinä tai null
  function etaisyysPitajasta(rivi, pitaja) {
    const ps = pitaja ? pitajanSijainti(pitaja) : null;
    if (!ps || rivi.x == null) return null;
    const [E, N] = Koord.wgsToTm35(ps.lat, ps.lon);
    return Math.hypot(rivi.x - E, rivi.y - N);
  }
  const kmT = d => (d / 1000).toFixed(1).replace('.', ',') + ' km';
  // Sumean osuman kuvaus: "2 kirjaimen ero, 56,3 km kirkonkylästä"
  // Sumean osuman kirjainten ero (1–4, suurempi = 5)
  function kirjainEro(v) {
    const nm = x => fold(x).replace(/[äå]/g, 'a').replace(/ö/g, 'o').replace(/w/g, 'v').replace(/é/g, 'e').replace(/ü/g, 'y').replace(/[^a-z]/g, '');
    return lev(nm(v.muoto || v.osa), nm(v.nimimuoto ? v.nimimuoto.s : v.rivi.nimi), 4);
  }
  function sumeaKuvaus(v, pitaja) {
    const n = kirjainEro(v), d = etaisyysPitajasta(v.rivi, pitaja);
    return [n >= 1 && n <= 4 ? `${n} kirjaimen ero` : 'eri kirjoitusasu', d != null ? `${kmT(d)} ${pitaja.kaupunki ? 'kaupungin keskustasta' : 'kirkonkylästä'}` : ''].filter(Boolean).join(', ');
  }
  // Selitys, kun sumeasti tunnistetun pitäjän sijaan valittiin samanniminen kylä
  function sumeaKylaTeksti(sk, r) {
    const t = sk.tuki[0];
    return (t ? ` Osa "${t.osa}" ${t.taso <= 2 ? 'on saman kylän toinen nimimuoto' : 'muistuttaa saman kylän toista nimimuotoa'} ${t.nimimuoto ? t.nimimuoto.s : r.nimi}.` : '') +
      ` Osa "${sk.osa.raw}" muistuttaa myös pitäjän nimeä ${sk.sumea.nimi}, mutta merkinnässä ei ole tarkasti tunnistettua pitäjää, ja ` +
      (sk.peruste === 'koordinaatit' ? `lähteen koordinaatit ovat ${kmT(sk.ek)} päässä kylästä` : sk.peruste === 'nimimuoto' ? 'merkinnässä on myös kylän toinen nimimuoto' : `${r.nimi} on ainoa tämänniminen kylä`) +
      `, joten paikka sijoitettiin kylään. Jos tarkoitettu on pitäjä ${sk.sumea.nimi}, valitse se painikkeella.`;
  }
  /**
   * Tunnistaa paikan. paikka = { osat, pitaja, lat, lon }, vuosi = tapahtumavuosi (tai null).
   * Palauttaa { tila, taso, tapa, kyla, pitaja, sijainti, ehdokkaat, muutOsat, selitys }.
   * tila: 'varma' | 'tarkista' | 'pitaja' | 'ei' | 'ulko' (Suomen ulkopuolella; res.vaihtoehto = tulkinta Suomen paikkana)
   * suomeksi = true: ohitetaan Suomen ulkopuolisuuden tarkistus (käyttäjä on päättänyt, että paikka on Suomessa)
   */
  function tunnista(paikka, vuosi, suomeksi, opt) {
    const ctx = {};
    const res = tunnista1(paikka, vuosi, suomeksi, opt, ctx);
    if (ctx.avp && !res.alueVaiPitaja) alueSelitys(res, ctx.avp);
    return res;
  }
  // 0.18: alueen ja samannimisen pitäjän tulkinnan kirjaus tulokseen. Selitys ja painike Pitäjä … lisätään vain, kun
  // tulkinta jäi oletuksen tai heikon näytön varaan.
  function alueSelitys(res, v) {
    res.alueVaiPitaja = { avain: v.avain, tulkinta: v.tulkinta, peruste: v.peruste, avoin: !!v.avoin };
    if (v.tulkinta === 'alue' && (v.avoin || v.heikko)) {
      if (!res.muuPitaja) res.muuPitaja = v.pitaja;
      res.selitys += v.avoin
        ? ` Nimi "${v.osa}" voi tarkoittaa aluetta (${v.alue}) tai pitäjää ${v.pitaja}. Merkinnässä ei ole kylää, lääniä tai muuta tietoa, joka osoittaisi pitäjään, joten nimi tulkittiin alueeksi. Jos tarkoitettu on pitäjä, valitse Pitäjä ${v.pitaja}.`
        : ` Nimi "${v.osa}" tulkittiin alueeksi (${v.alue}) eikä pitäjäksi ${v.pitaja}, koska "${v.kyla}" on alueella olevan kylän nimi. Jos tarkoitettu on pitäjä, valitse Pitäjä ${v.pitaja}.`;
    } else if (v.tulkinta === 'pitaja' && v.avoin) {
      res.selitys += ` Nimi "${v.osa}" voi tarkoittaa myös aluetta (${v.alue}). Se tulkittiin pitäjäksi ${v.pitaja}, koska aineiston muissa merkinnöissä sama nimi on pitäjä.`;
      // Oletus ei ole varma, jos merkinnässä on alueen kylän nimi tai nimi on aineistossa joskus myös alue
      const lk = ALUE_LASKURI.get(v.avain);
      if (v.alueKyla || (lk && lk.alue > 0)) {
        if (res.tila === 'pitaja' || res.tila === 'varma') res.tila = 'tarkista';
        if (v.alueKyla && v.alueRivit && v.alueRivit.length) {
          res.selitys += ` "${v.alueKyla}" on kuitenkin myös alueella olevan kylän nimi (${v.alueRivit.map(r => `${r.nimi}, ${pitajaNimi(r)}`).slice(0, 3).join('; ')}). Jos tarkoitettu on se, valitse kylä ehdokkaista.`;
          res.ehdokkaat = [...(res.ehdokkaat || []), ...v.alueRivit.filter(r => !(res.ehdokkaat || []).some(e => e.rivi === r)).map(r => ({ rivi: r, taso: 1, pisteet: 0, osa: v.alueKyla }))].slice(0, 8);
        } else res.selitys += ' Aineistossa sama nimi on joskus myös alue, joten tarkista paikka.';
      }
    }
  }
  /* 0.18: aineistokohtainen oletus alueen ja samannimisen pitäjän välillä. Paljas "Lappi" tai "Karjala" ilman muuta
     näyttöä tulkitaan alueeksi. Jos sama nimi on aineiston muissa merkinnöissä selvästi pitäjä (merkinnässä on
     pitäjän kylä, kirkonkylä tai pitäjän lääni) vähintään kaksi kertaa niin usein kuin alue, oletus on pitäjä.
     paikat = aineiston paikkaoliot. Palauttaa true, jos jokin oletus muuttui (tunnistus kannattaa ajaa uudelleen). */
  const KAIMA_RE = KAIMA_ALUE.size ? new RegExp([...KAIMA_ALUE.values()].flatMap(ka => [ka.avain, ka.avain.replace(/([kpt])\1([aeiouyäö])$/, '$1$2') + 'n']).join('|')) : null;
  function asetaAlueOletukset(paikat) {
    const n = new Map();
    if (KAIMA_RE) for (const p of paikat || []) {
      if (!p || !p.teksti || !KAIMA_RE.test(fold(p.teksti))) continue;
      const ctx = {};
      try { tunnista1(p, null, false, { vainAlue: true }, ctx); } catch (e) { continue; }
      const v = ctx.avp;
      if (!v || v.avoin || v.heikko || (v.tulkinta !== 'pitaja' && v.tulkinta !== 'alue')) continue;
      const e = n.get(v.avain) || { pitaja: 0, alue: 0 };
      e[v.tulkinta]++; n.set(v.avain, e);
    }
    const uusi = new Map();
    for (const [a, e] of n) uusi.set(a, e.pitaja > 0 && e.pitaja >= 2 * e.alue ? 'pitaja' : 'alue');
    const muuttui = [...KAIMA_ALUE.values()].some(ka => (uusi.get(ka.avain) || 'alue') !== (ALUE_OLETUS.get(ka.avain) || 'alue'));
    // Myös näytön määrän muutos vaikuttaa oletuksella tulkittuihin merkintöihin (tarkistettavaksi merkitseminen)
    const sekaMuuttui = [...KAIMA_ALUE.values()].some(ka => ((n.get(ka.avain) || {}).alue > 0) !== ((ALUE_LASKURI.get(ka.avain) || {}).alue > 0));
    ALUE_OLETUS = uusi; ALUE_LASKURI = n;
    asetaAlueOletukset.laskuri = Object.fromEntries(n);
    return muuttui || sekaMuuttui;
  }
  function tunnista1(paikka, vuosi, suomeksi, opt, ctx) {
    const res = { tila: 'ei', taso: 6, tapa: '', kyla: null, pitaja: null, sijainti: null, ehdokkaat: [], muutOsat: [], selitys: '' };
    if (!paikka) { res.selitys = 'Ei paikkatietoa.'; return res; }
    // A. osat
    const raw = [...paikka.osat.map(s => ({ s, ex: false })), ...(paikka.pitaja ? [{ s: paikka.pitaja, ex: true }] : [])];
    // Vieras maa erillisessä maakentässä tai merkinnän viimeisenä osana ("Lempaala, Inkeri, Venäjä")
    let maa = null;
    if (paikka.maa) maa = nimenMuodot(paikka.maa).map(f => ULKOMAAT.get(f)).find(Boolean) || null;
    // 0.17: Ruotsin läänikirjain merkinnän lopussa: "Filipstad (S)", "Norrköping, (E)", "Kopparberget, Falun, W"
    {
      // Yksittäinen kirjain kelpaa vain sulkeissa ("(S)"), koska esim. "F" tarkoittaa suomalaisissa merkinnöissä Suomea
      const SVK = /^(\((AB|AC|BD|[CDEFGHIKMNOSTUWXYZ])\)|AB|AC|BD|W|X|Y|Z)$/, SVK2 = /\s+\((AB|AC|BD|[CDEFGHIKMNOSTUWXYZ])\)\s*$/;
      for (let k = raw.length - 1; k >= 0 && !raw[k].ex; k--) {
        if (/^[\s\d-]*$/.test(raw[k].s)) continue;
        if (raw.length > 1 && SVK.test(raw[k].s.trim())) { maa = maa || ULKOMAAT.get('ruotsi'); raw.splice(k, 1); }
        else if (SVK2.test(raw[k].s)) { maa = maa || ULKOMAAT.get('ruotsi'); raw[k] = Object.assign({}, raw[k], { s: raw[k].s.replace(SVK2, '') }); }
        break;
      }
    }
    for (let k = raw.length - 1; k >= 0; k--) {
      if (/^[\s\d-]*$/.test(raw[k].s)) continue;                  // postinumero tms.
      const m = !raw[k].ex && nimenMuodot(raw[k].s).map(f => ULKOMAAT.get(f)).find(Boolean);
      if (m) { maa = maa || m; raw.splice(k, 1); }
      break;
    }
    let T = [];
    const laanit = [], irralliset = [], irrallisetRaw = [], piiloLaanit = [];                          // läänitunnisteet omina osinaan ("Pyhäjärvi, Ol", "Koski, Varsinais-Suomi")
    for (const [xi, x] of raw.entries()) {
      const f = fold(x.s);
      if (MAAT.has(f)) continue;
      const lk = !x.ex && laaniKoodit(x.s, xi > 0);
      if (lk) {
        const ab = fold(x.s).replace(/[.\s&()]/g, '');
        if (ab.length <= 5 && LAANI_LYHENTEET[ab]) { irralliset.push(...lk); irrallisetRaw.push(x.s); continue; }   // pelkkä lyhenne ei ole paikannimi
      }
      const o = siivoaOsa(x.s);
      if (!o) { if (lk) piiloLaanit.push(...lk); continue; }
      o.pos = xi * 100;                                          // alkuperäinen järjestys (käänteisen järjestyksen haku)
      o.ex = x.ex; o.alue = ON_MAAKUNTA(fold(o.t));
      o.ulkoAlue = ULKOALUEET.has(fold(o.t)) || nimenMuodot(x.s).some(g => ULKOALUEET.has(g));
      o.p = o.t && !(opt && opt.ohita && opt.ohita.has(x.s)) ? tunnistaPitaja(o.t) : null;   // ohita: alueristiriidan uusi yritys
      // Erillinen pitäjäkenttä (GEDCOMin CITY) kahdella nimellä: "Porvoo, Borgå", "Bjernå-Perniö", "Teuva - Östermark"
      if (x.ex && (!o.p || o.p.tapa === 'sumea')) {
        for (const pala of x.s.split(/\s*[,;/]\s*|\s*[-–]\s*/)) {
          const q = pala.trim().length >= 3 ? tunnistaPitaja(pala.trim()) : null;
          if (q && q.tapa !== 'sumea') { o.p = q; break; }
        }
      }
      const elS = o.p && /\(/.test(x.s) ? erotaLaani(x.s) : null;  // "Pyhäjärvi (Ol)": sulut poistuvat siivouksessa
      if (elS) o.p = tarkennaLaanilla(o.p, elS.koodit);
      o.laaniKoodit = lk || null;
      o.an = !x.ex ? alueNimi(x.s, o.t) : null;                    // 0.18: aluenimistö
      T.push(o);
    }
    /* 0.18: alueen nimi vai samanniminen pitäjä (Karjala, Lappi)
       Paljas nimi ilman läänin lyhennettä tai pitäjää tarkoittavaa sanaa ratkaistaan merkinnän muista osista:
         nimi    – oikealla on tarkasti tunnistettu pitäjä, joten osa on kylän tai talon nimi ("Karjala, Pielavesi")
         pitäjä  – merkinnän lääni tai maakunta sopii pitäjään ("Lappi, Satakunta"), vasemmalla on pitäjän kylä tai
                   kirkonkylä ("Kodiksami, Lappi") tai pitäjän oma nimi ("Lapin hautausmaa, Lappi")
         alue    – merkinnän lääni tai osa-alue sopii alueeseen ("Tunturi-Lappi, Lappi"), vasemmalla on alueen pitäjä
                   ("Inari, Lappi"), maa on vieras ("Karjala, Venäjä") tai vasemmalla on alueen kylän nimi ("Ivalo, Lappi")
       Myös lähteen koordinaatit ratkaisevat: lähellä pitäjää nimi on pitäjä, alueen sisällä alue.
       Ilman näyttöä käytetään aineistokohtaista oletusta (asetaAlueOletukset), muuten nimi on alue. */
    const tarkka0 = o => !!(o.p && o.p.tapa !== 'sumea');
    const PIT_TARKENNE = /(^|\s)(pitäjä|pitäjän|kunta|kunnan|srk|seurakunta|seurakunnan|kappeli|kappelin|mlk|maalaiskunta|socken|sn|församling|kommun)(\s|$)/;
    const pitajaTarkenne = o => {
      const f = fold(o.raw).replace(/\(.*?\)/g, ' ').replace(/[^a-zåäöæøü\s]/g, ' ').replace(/\s+/g, ' ').trim();
      if (PIT_TARKENNE.test(f)) return true;                       // "Lapin pitäjä", "Karjalan kappeli"
      if (f.split(' ').filter(Boolean).length > fold(o.t).split(' ').filter(Boolean).length) return true;   // "Lapin hautausmaa": tyyppisana poistettu
      const el = erotaLaani(o.raw), sj = el && el.perus ? pitajanSijainti(o.p) : null;   // "Lappi Tl", "Lappi (Tl)"
      return !!(sj && laaniSisalla(sj.lat, sj.lon, el.koodit, 0));
    };
    // Kaima on paljas pitäjän nimi; aluenimistön muu nimi ("Karjalan kannas") on aina alue
    const onAlueKaima = o => !o.ex && !o.kk && !o.avpTehty && tarkka0(o) && o.p.k >= 0 && KAIMA_ALUE.has(o.p.k) && (!o.an || alueAvain(o.t) === KAIMA_ALUE.get(o.p.k).avain) && !pitajaTarkenne(o);
    const vahvatKoodit = pois => [...irralliset, ...T.filter(x => x !== pois && x.laaniKoodit && !x.laaniKoodit.kaupunki && !x.kaimaAuki).flatMap(x => x.laaniKoodit)];
    let avp = null;
    function alueVaiPitaja(o, k) {
      const ka = KAIMA_ALUE.get(o.p.k), P = o.p, R = ka.alue;
      const tulos = (t, peruste, lisa) => Object.assign({ avain: ka.avain, osa: o.raw, tulkinta: t, peruste, pitaja: ka.pitaja, alue: R.nimi }, lisa || {});
      if (T.slice(k + 1).some(x => tarkka0(x) && !x.an && !(x.p.k >= 0 && KAIMA_ALUE.has(x.p.k)))) return tulos('nimi', 'pitäjä oikealla');
      const ps = pitajanSijainti(P), muut = vahvatKoodit(o);
      if (muut.length) {
        const pOk = !!ps && laaniSisalla(ps.lat, ps.lon, muut, 0), rOk = alueetLeikkaavat(muut, R.koodit);
        if (pOk && !rOk) return tulos('pitaja', 'lääni tai maakunta');
        if (rOk && !pOk) return tulos('alue', 'lääni tai maakunta');
      }
      // Lähteen koordinaatit: lähellä pitäjää (30 km) tai alueen sisällä
      if (paikka.lat != null && !paikka.koordOletus) {
        const pLahella = !!ps && seEt(paikka.lat, paikka.lon, ps.lat, ps.lon) <= 30, rSisalla = laaniSisalla(paikka.lat, paikka.lon, R.koodit, 0);
        if (pLahella && !rSisalla) return tulos('pitaja', 'koordinaatit');
        if (rSisalla && !pLahella) return tulos('alue', 'koordinaatit');
      }
      const vas = T.slice(0, k).filter(x => (x.t || x.kk) && !x.an);
      const os = vas.filter(x => x.t && !x.alue).map(x => Object.assign({}, x, { cv: muunnelmat(x) })).filter(x => x.cv.length);
      const alueella = q => { const s = pitajanSijainti(q); return !!s && laaniSisalla(s.lat, s.lon, R.koodit); };
      const pitAlueella = vas.some(x => tarkka0(x) && !(x.p.k >= 0 && x.p.k === P.k) && alueella(x.p));
      const kylaP = vas.some(x => (x.kk && !x.t) || (x.p && x.p.k >= 0 && x.p.k === P.k)) || (os.length > 0 && haeKylat(os, P.rivit, P.k, vuosi, 2).length > 0);
      if (kylaP && !pitAlueella) return tulos('pitaja', 'pitäjän kylä');
      if (pitAlueella) return tulos('alue', 'alueen pitäjä');
      // Vieras maa ("Karjala, Venäjä"). Venäjän keisarikunta ei ole näyttöä: Suomi oli sen suuriruhtinaskunta.
      if (maa && maa.nimi !== 'Venäjän keisarikunta') return tulos('alue', 'maa');
      // Heikko näyttö: alueella on osan niminen kylä tai pitäjän lähialueella on osan niminen kylä ("Tarvainen, Karjala")
      const kylaR = os.find(x => x.cv.some(cv => cv.laji === 'koko' && cv.f.length >= 4 && (NAME_F.get(cv.f) || []).some(r => r.x != null && !r.pk.has(P.k) && laaniSisalla(r.lat, r.lon, R.koodit))));
      const lahiP = os.length > 0 && lahialue(os, P, vuosi, 15000).length > 0;
      // Heikko näyttö ei kumoa aineistokohtaista oletusta (ks. asetaAlueOletukset) eikä vaikuta sen laskentaan
      const ol = ALUE_OLETUS.get(ka.avain);
      if (kylaR && !lahiP && ol !== 'pitaja') return tulos('alue', 'alueen kylä', { heikko: true, kyla: kylaR.raw });
      if (lahiP && !kylaR) return tulos('pitaja', 'pitäjän lähialueen kylä', { heikko: true });
      const aRivit = kylaR ? [...new Set(kylaR.cv.filter(cv => cv.laji === 'koko').flatMap(cv => NAME_F.get(cv.f) || []))].filter(r => r.x != null && !r.pk.has(P.k) && laaniSisalla(r.lat, r.lon, R.koodit)).slice(0, 5) : null;
      return tulos(ol || 'alue', 'oletus', { avoin: true, alueKyla: kylaR ? kylaR.raw : null, alueRivit: aRivit });
    }
    // Käsittelee alueen nimet ja kaimat (myös yhdestä osasta jaetut nimet). Palauttaa true, jos jokin muuttui.
    function sovellaAlueet() {
      let muuttui = false;
      for (const o of T) if (onAlueKaima(o)) o.kaimaAuki = true;
      T.forEach((o, k) => {
        if (o.avpTehty) return;
        if (o.kaimaAuki) {
          const ka = KAIMA_ALUE.get(o.p.k), v = alueVaiPitaja(o, k);
          o.avpTehty = true; o.kaimaAuki = false; muuttui = true;
          if (v.tulkinta === 'alue') { o.p = null; o.alue = true; o.an = ka.alue; o.laaniKoodit = ka.alue.koodit; }
          else { o.an = null; o.laaniKoodit = null; if (v.tulkinta === 'pitaja') o.alue = false; }
          if (v.tulkinta !== 'nimi' && !avp) avp = v;
          return;
        }
        if (!o.an) return;
        o.avpTehty = true; muuttui = true;
        if (tarkka0(o) && o.p.k >= 0 && KAIMA_ALUE.has(o.p.k) && pitajaTarkenne(o)) { o.an = null; o.laaniKoodit = null; return; }   // "Lappi (Tl)" on pitäjä
        // "Kannas, Viitasaari": tavallinen talon tai kylän nimi pitäjän vasemmalla puolella ei ole alue
        if (ALUE_HEIKOT.has(alueAvain(o.t)) && T.slice(k + 1).some(x => tarkka0(x) && !x.an)) { o.an = null; o.laaniKoodit = null; return; }
        o.p = null; o.alue = true;
        o.laaniKoodit = o.an.tyyppi === 'suomi' && o.an.koodit.length ? o.an.koodit : null;
        if (o.an.tyyppi !== 'suomi') o.ulkoAlue = true;
      });
      laanit.length = 0;
      laanit.push(...irralliset, ...piiloLaanit, ...T.flatMap(o => o.laaniKoodit || []));
      return muuttui;
    }
    sovellaAlueet();
    // Läänin tai maakunnan nimi ratkaisee kaimapitäjän. Osaa ei tarkenneta sen omalla nimellä ("Karjala" on myös maakunta).
    if (laanit.length) for (const o of T) {
      if (!o.p) continue;
      const koodit = [...irralliset, ...T.filter(x => x !== o && x.laaniKoodit).flatMap(x => x.laaniKoodit)];
      if (koodit.length) o.p = tarkennaLaanilla(o.p, koodit);
    }
    // B. pitäjä: oikeanpuoleisin tunnistettu pitäjä. Maakunnan tai läänin nimi kelpaa vain, jos vasemmalla ei ole muuta
    // pitäjää. Sumeasti tunnistettu nimi kelpaa vain, jos tarkasti tunnistettua ei ole.
    const tarkka = o => o.p && o.p.tapa !== 'sumea';
    // Sumeasti tunnistettu pitäjä vasemmalla ohittaa läänin nimisen pitäjän ("Pyhtaa, Viipuri") vain, jos se on läänin
    // alueella eikä osa ole läänin nimisen pitäjän kylä ("Mattila, Kymi", "Soinlahti, Kuopio", "Seppola, Mikkeli")
    const vasenPitaja = (o, a, k) => {
      if (!o.p || o.alue) return false;
      if (a.p && samaP(o.p, a.p)) return false;                // "Viipurin msrk, …, Viipuri"
      if (tarkka(o) || !tarkka(a) || !a.laaniKoodit) return true;
      const ps = pitajanSijainti(o.p);
      if (ps && !laaniSisalla(ps.lat, ps.lon, a.laaniKoodit, 0)) return false;
      const os = T.slice(0, k).filter(x => x.t && !x.alue).map(x => Object.assign({}, x, { cv: muunnelmat(x) })).filter(x => x.cv.length);
      if (os.length && a.p.rivit.length && haeKylat(os, a.p.rivit, a.p.k >= 0 ? a.p.k : null, vuosi, 2).length) return false;
      return true;
    };
    // Läänin niminen pitäjä kahdella kielellä ("Viipuri, Viborg", "Kymi, Kymmene") on pitäjä eikä lääni
    const samaP = (a, b) => (a.k >= 0 && a.k === b.k) || (!!a.kaupunki && a.kaupunki === b.kaupunki) || (a.k >= 0 && (maalaisPitaja(a.k) === b.k || maalaisPitaja(b.k) === a.k));   // kaupunki ja sen maalaiskunta
    const pariNimi = k => tarkka(T[k]) && T.some((o, n) => n !== k && tarkka(o) && samaP(o.p, T[k].p) && fold(o.t) !== fold(T[k].t));
    const etsiJ = () => {
      for (const ok of [tarkka, o => !!o.p]) {
        for (let k = T.length - 1; k >= 0; k--) {
          if (!ok(T[k])) continue;
          if (T[k].alue && !pariNimi(k) && T.slice(0, k).some(o => vasenPitaja(o, T[k], k))) continue;
          return k;
        }
      }
      return -1;
    };
    let j = etsiJ();
    // Kaksi nimeä samassa osassa ilman pilkkua ("Teuva Kakkuri", "Strömfors Ruotsinpyhtää"): jaetaan, jos tarkasti
    // tunnistettua pitäjää ei muuten löydy
    if (j < 0 || !tarkka(T[j])) {
      let jaettu = false;
      const T2 = [];
      for (const o of T) {
        if (o.alue || o.laaniKoodit) { T2.push(o); continue; }   // "Kuopion lääni" ei ole pitäjä ja talo
        const ws = o.t.split(/\s+/);
        const ps = ws.map(w => { const p = ws.length > 1 && w.length >= 4 ? tunnistaPitaja(w) : null; return p && p.tapa !== 'sumea' ? p : null; });
        if (!ps.some(Boolean)) { T2.push(o); continue; }
        const muu = siivoaOsa(ws.filter((_, k) => !ps[k]).join(' '));
        if (muu) { Object.assign(muu, { ex: false, alue: false, p: null, pos: o.pos + ps.findIndex(x => !x) }); T2.push(muu); }
        ws.forEach((w, k) => { if (ps[k]) T2.push({ raw: w, t: w, kk: false, ex: false, alue: false, p: ps[k], pos: o.pos + k }); });
        jaettu = true;
      }
      if (jaettu) { T = T2; sovellaAlueet(); j = etsiJ(); }
    }
    if (ctx) ctx.avp = avp;
    if (opt && opt.vainAlue) return res;                           // vain alueen ja pitäjän näyttö (asetaAlueOletukset)
    // Suomen ulkopuolinen paikka?
    if (!suomeksi) {
      const u = ulkoTarkistus(paikka, T, j, maa);
      if (u) {
        Object.assign(res, { tila: 'ulko', taso: 6, tapa: 'Suomen ulkopuolella', ulko: u, muutOsat: T.map(o => o.raw) });
        res.selitys = `Paikka on Suomen ulkopuolella: ${u.teksti}. Kyläaineisto kattaa vain Suomen alueen (myös vuonna 1944 luovutetut alueet), joten paikkaa ei sijoiteta kartalle.`;
        // 0.17: Ruotsin (ja Ruotsin maakunnan sisältävän Norjan) paikka sijoitetaan Ruotsin pitäjiin ja kyliin
        const se = SE_OK && /^(Ruotsi|Norja)$/.test(u.maa || '') ? ruotsiSijainti(paikka) : null;
        // 0.17: muut maat (ja Ruotsin paikka, jota ei löytynyt Ruotsin aineistoista) Viabundus-aineistosta
        const vb = !(se && !se.monitulkintainen) && VB_OK ? viabundusSijainti(paikka, u.maa, u.paikka) : null;
        const ulk = se && !se.monitulkintainen ? ulkoRuotsi(se) : vb && !vb.monitulkintainen ? ulkoViabundus(vb) : null;
        if (ulk) {
          res.ulkomaa = ulk;
          res.sijainti = { lat: ulk.lat, lon: ulk.lon, tyyppi: ulk.taso === 'pitaja' ? 'pitaja' : 'ulkopaikka', ulkomaa: ulk };
          res.tapa = ulk.tapa; res.selitys = ulk.selitys;
        } else if (se && se.monitulkintainen) {
          res.selitys += ` Ruotsissa on useita ${se.nimi}-nimisiä pitäjiä (${se.ehdokkaat.slice(0, 5).map(p => p.maakunta || `${p.lat.toFixed(1)}° N`).join(', ')}), eikä merkinnästä selviä, mikä niistä on kyseessä. Paikan voi sijoittaa kartalle itse.`;
        } else if (vb && vb.monitulkintainen) {
          res.selitys += ` Viabundus-aineistossa on useita ${vb.nimi}-nimisiä paikkoja (${vb.ehdokkaat.map(n => (VB_MAANIMI[n.maa] || n.maa) + (n.kaupunki ? ', kaupunki' : '')).join('; ')}), eikä merkinnästä selviä, mikä niistä on kyseessä.`;
        }
        const v = tunnista(paikka, vuosi, true);
        // Suomen paikaksi tulkinta tarjotaan, jos pitäjä tunnistuu tarkasti tai jos ulkomaisuus perustuu vain nimeen (Lempaala ~ Lempäälä)
        // Pelkkiä lähteen koordinaatteja ei tarjota Suomen paikkana: niille on oma valinta Käytä lähteen koordinaatteja
        const vainKoord = v.sijainti && v.sijainti.tyyppi === 'oma' && !v.kyla && !v.pitaja;
        if (paikka.lat != null && !paikka.koordOletus) res.selitys += ' Jos lähteen koordinaatit ovat oikeat, paikan voi sijoittaa niihin valitsemalla Käytä lähteen koordinaatteja.';
        if (v.sijainti && !vainKoord && (u.syy === 'paikka' || (v.pitaja && v.pitaja.tapa !== 'sumea') || (!v.pitaja && u.syy !== 'koordinaatit'))) {
          res.vaihtoehto = v;
          res.selitys += ` Jos kyse on kuitenkin Suomen paikasta, valitse Tulkitse Suomen paikaksi: ${v.kyla ? `kylä ${v.kyla.nimi} (${pitajaNimi(v.kyla)})` : v.pitaja ? `pitäjä ${v.pitaja.nimi}` : 'lähteen koordinaatit'}.`;
        }
        return res;
      }
    }
    if (j < 0) {
      // 0.17: pelkkä kylännimi ilman pitäjää. Kylä hyväksytään tarkistettavaksi, jos kaikki saman nimiset
      // maakirjakylät ovat enintään 15 km päässä toisistaan (sama kylä usean pitäjän rivinä).
      const yks = T.filter(o => o.t && !o.alue && !o.ulkoAlue && !o.laaniKoodit);
      // 0.18: merkinnän alue (maakunta, lääni tai niiden osa) rajaa kylän haun, kun pitäjää ei ole: "Ivalo, Lappi",
      // "Kauppila, Ivalo, Lappi", "Pitkäranta, Raja-Karjala". Osat käydään oikealta vasemmalle (kylä ennen taloa).
      // Kylä hyväksytään tarkistettavaksi, jos alueella on vain yksi sen niminen kylä (tai samannimiset ovat lähekkäin).
      const aKoodit = [...irralliset, ...T.filter(o => o.laaniKoodit && !o.laaniKoodit.kaupunki).flatMap(o => o.laaniKoodit)];
      const aNimet = [...irrallisetRaw, ...T.filter(o => o.laaniKoodit && !o.laaniKoodit.kaupunki).map(o => o.raw)].join(', ');
      if (aKoodit.length && yks.length && (!maa || maa.laji === 'venaja')) {
        const sis = r => r.x != null && laaniSisalla(r.lat, r.lon, aKoodit, 10);
        let monta = null;
        for (const o of yks.slice(-2).reverse()) {                  // enintään kaksi oikeanpuoleisinta osaa: vasemmalla ovat talot
          const f = fold(o.t), fk = fuzzyKey(o.t);
          if (f.length < 4) continue;
          let h = (NAME_F.get(f) || []).filter(r => sis(r) && r.vars.some(v => v.t <= 1 && v.f === f)), tasoH = 1;
          if (!h.length) { h = (NAME_K.get(fk) || []).filter(r => sis(r) && r.vars.some(v => v.t <= 1 && v.k === fk)); tasoH = 2; }
          if (!h.length) continue;
          const ajan = h.filter(r => aikaOk(r, vuosi)); if (ajan.length) h = ajan;
          if (!h.every(r => Math.hypot(r.x - h[0].x, r.y - h[0].y) <= 15000)) { if (!monta) monta = { o, h, tasoH }; continue; }
          const r = h[0], muut = yks.filter(x => x !== o).map(x => x.raw);
          Object.assign(res, { tila: 'tarkista', taso: 3, tapa: 'kylä alueelta', kyla: r, pitaja: kylanPitaja(r), sijainti: { lat: r.lat, lon: r.lon, tyyppi: 'kyla' },
            ehdokkaat: h.slice(0, 8).map(x => ({ rivi: x, taso: tasoH, pisteet: 0, osa: o.raw })), muutOsat: muut, alueHaku: true });
          res.selitys = `Merkinnässä ei ole pitäjää. Merkinnän alueella (${aNimet}) on yksi maakirjakylä, jonka nimi vastaa osaa "${o.raw}": ${r.nimi} (${pitajaNimi(r)})${tasoH === 2 ? ', vanha kirjoitusasu' : ''}.` +
            (muut.length ? ` Muut osat (talo tms.): ${muut.join(', ')}.` : '') + ' Tarkista.';
          return res;
        }
        if (monta) {
          const pn = [...new Set(monta.h.map(pitajaNimi).filter(Boolean))];
          res.ehdokkaat = monta.h.slice(0, 8).map(x => ({ rivi: x, taso: monta.tasoH, pisteet: 0, osa: monta.o.raw }));
          res.muutOsat = T.map(o => o.raw);
          res.selitys = `Merkinnässä ei ole pitäjää. Merkinnän alueella (${aNimet}) on useita kyliä, joiden nimi vastaa osaa "${monta.o.raw}" (${pn.slice(0, 5).join(', ')}${pn.length > 5 ? ' ym.' : ''}), eikä merkinnästä selviä, mikä niistä on kyseessä. Valitse oikea ehdokkaista.`;
          return res;
        }
      }
      if (yks.length === 1 && !maa && fold(yks[0].t).length >= 4) {
        const h = haeKylaa(yks[0].t, null, 30).filter(e => e.s === 0 && e.rivi.x != null && aikaOk(e.rivi, vuosi) && e.rivi.vars.some(v => v.t <= 1 && v.f === fold(yks[0].t)));
        const kaukana = h.length && aKoodit.length && !laaniSisalla(h[0].rivi.lat, h[0].rivi.lon, aKoodit, 100);
        if (kaukana) {
          res.ehdokkaat = h.slice(0, 8).map(e => ({ rivi: e.rivi, taso: 1, pisteet: 0, osa: yks[0].raw }));
          res.muutOsat = T.map(o => o.raw);
          res.selitys = `Pitäjää tai kuntaa ei tunnistettu. Nimi "${yks[0].raw}" vastaa maakirjakylää ${h[0].rivi.nimi} (${pitajaNimi(h[0].rivi)}), mutta kylä on kaukana merkinnän alueesta (${aNimet}), joten paikkaa ei sijoitettu. Jos kylä on oikea, valitse se ehdokkaista.`;
          return res;
        }
        if (h.length && h.every(e => Math.hypot(e.rivi.x - h[0].rivi.x, e.rivi.y - h[0].rivi.y) <= 15000)) {
          const r = h[0].rivi;
          Object.assign(res, { tila: 'tarkista', taso: 3, tapa: 'pelkkä kylännimi', kyla: r, pitaja: kylanPitaja(r), sijainti: { lat: r.lat, lon: r.lon, tyyppi: 'kyla' },
            ehdokkaat: h.slice(0, 8).map(e => ({ rivi: e.rivi, taso: 1, pisteet: 0, osa: yks[0].raw })), muutOsat: [] });
          res.selitys = `Merkinnässä ei ole pitäjää. Nimi "${yks[0].raw}" vastaa yksiselitteisesti maakirjakylää ${r.nimi} (${pitajaNimi(r)}). Tarkista.` +
            (aKoodit.length && !laaniSisalla(r.lat, r.lon, aKoodit) ? ` Kylä on kuitenkin merkinnän alueen (${aNimet}) ulkopuolella.` : '');
          return res;
        }
      }
      res.muutOsat = T.map(o => o.raw);
      res.selitys = !T.length ? 'Paikkamerkinnässä ei ollut tunnistettavaa nimeä.'
        : T.every(o => o.alue || o.ulkoAlue) ? 'Merkinnässä on vain alueen nimi, joten paikkaa ei sijoiteta kartalle.'
        : 'Pitäjää tai kuntaa ei tunnistettu.' + (aKoodit.length && yks.length ? ` Osaa ${yks.map(o => `"${o.raw}"`).join(', ')} ei löytynyt merkinnän alueen (${aNimet}) maakirjakylistä.` : '');
      // Varakoordinaatteja (esim. Genin CSV) ei käytetä, jos merkinnässä on vain maa tai maakunta: ne osoittavat alueen keskipisteeseen
      if (paikka.lat != null && paikka.koordVara && T.every(o => o.alue || o.ulkoAlue || onPelkkaAlue(o.raw))) {
        res.selitys = (T.length ? 'Merkinnässä on vain maa tai maakunta.' : 'Merkinnässä on vain maa.') + (paikka.koordOletus
          ? ' Lähteen koordinaatit ovat Genin oletussijainti Suomelle (Suomen keskipiste), joten niitä ei käytetä.'
          : ' Lähteen koordinaatteja ei käytetä automaattisesti, koska ne osoittavat yleensä alueen keskipisteeseen. Jos tiedät niiden olevan oikeat, valitse Käytä lähteen koordinaatteja.');
      } else if (paikka.lat != null && paikka.koordVara) {
        // Varakoordinaatit voivat olla epätarkkoja (Genin automaattinen paikannus), joten paikka jää tarkistettavaksi
        res.tila = 'tarkista'; res.sijainti = { lat: paikka.lat, lon: paikka.lon, tyyppi: 'oma' }; res.tapa = 'lähteen koordinaatit';
        res.selitys += ' Paikka on sijoitettu lähteen koordinaatteihin, mutta ne voivat olla epätarkkoja. Tarkista sijainti ja valitse Käytä lähteen koordinaatteja, jos se on oikea.';
      } else if (paikka.lat != null) {
        res.tila = 'oma'; res.sijainti = { lat: paikka.lat, lon: paikka.lon, tyyppi: 'oma' }; res.tapa = 'lähteen koordinaatit';
        res.selitys = 'Paikka on sijoitettu lähteen koordinaatteihin. ' + (T.length ? 'Merkinnästä ei tunnistettu pitäjää tai kuntaa, joten koordinaatteja ei voitu verrata siihen.' : 'Merkinnässä ei ole paikannimeä.');
      }
      return res;
    }
    // Pitäjäketju ("Yrjölä, Messukylä, Tampere"): vasemmalla oleva pitäjä on tarkempi, jos alueet liittyvät toisiinsa.
    // Erillinen pitäjäkenttä (GEDCOMin CITY) on aina pitäjä, eikä ketjua silloin muodosteta.
    let i = j;
    for (let k = j - 1; k >= 0 && !T[j].ex; k--) {
      if (T[k].p && T[k].p.vanhaNimi && !T[i].p.vanhaNimi) break;   // 0.17: "Turtola, Pello" – vanha nimi on tässä kylä
      if (T[k].alue && tarkka(T[k]) && samaP(T[k].p, T[i].p)) { i = k; continue; }   // "Mikkeli, S:t Michel": rinnakkaisnimi
      if (T[k].alue) continue;                                   // "Messukylä, Häme, Tampere"
      if (tarkka(T[k]) && !T[k].kk && liittyy(T[k].p, T[i].p)) { i = k; continue; }
      break;
    }
    const ketju = T.slice(i, j + 1).filter((o, n) => o.p && (!o.alue || i + n === j));
    let prim = T[i].p;
    res.pitaja = prim;
    // Maakunnan nimi pitäjän vasemmalla puolella voi olla myös kylän nimi (esim. Savo): haetaan vain tarkalla nimellä
    const osat = T.slice(0, i).filter(o => o.t || o.kk);
    osat.forEach(o => { if (o.alue) o.maxTaso = 1; });
    osat.forEach(o => { o.cv = o.t ? muunnelmat(o) : []; });
    const rivit = new Set();
    for (const o of ketju) for (const r of o.p.rivit) rivit.add(r);
    // Sumeasti tunnistettu pitäjä vai tarkka kylän nimi ("Munkkala, Munkeby" ~ Munsala): jos pitäjäksi tulkittu osa on
    // jonkin kylän tarkka nimi eikä merkinnän muista osista löydy sumean pitäjän kyliä, kylä valitaan lähteen
    // koordinaattien (enintään 20 km), saman kylän toisen nimimuodon tai sen perusteella, että nimi on vain yhdellä
    // kylällä (tai lähekkäisillä). Tulos jää tarkistettavaksi, ja sumean pitäjän voi valita painikkeella.
    let sumeaKyla = null;
    if (prim.tapa === 'sumea' && prim.ero === 1 && i === j && !T[j].ex && T[j].t) {
      const kc = (NAME_F.get(fold(T[j].t)) || []).filter(r => r.x != null && !(prim.k >= 0 && r.pk.has(prim.k)));
      const osK = osat.filter(o => o.cv.length && !o.alue);
      const tukee = osK.length && haeKylat(osK, prim.rivit, prim.k >= 0 ? prim.k : null, vuosi, 2).length;
      if (kc.length && !tukee) {
        const e = haeKylat([Object.assign({}, T[j], { cv: muunnelmat(T[j]) })], kc, null, vuosi, 1);
        const muut = T.filter((o, n) => n !== j && o.t && !o.alue && !o.ulkoAlue && !o.laaniKoodit).map(o => Object.assign({}, o, { cv: muunnelmat(o) })).filter(o => o.cv.length);
        const tuki = muut.length && e.length ? haeKylat(muut, e.map(x => x.rivi), null, vuosi, 4) : [];   // "Munkeby" ~ Munkby
        let valittu = null, peruste = null, ek = null;
        if (paikka.lat != null && !paikka.koordOletus && e.length) {
          const [E, N] = Koord.wgsToTm35(paikka.lat, paikka.lon);
          const l = e.map(x => ({ x, d: Math.hypot(x.rivi.x - E, x.rivi.y - N) })).sort((a, b) => a.d - b.d)[0];
          if (l.d <= SUMEA_RAJA * harvuusK(l.x.rivi)) { valittu = l.x; peruste = 'koordinaatit'; ek = l.d; }
        }
        if (!valittu && tuki.length) { valittu = e.find(x => x.rivi === tuki[0].rivi); peruste = 'nimimuoto'; }
        if (!valittu && e.length && e.every(x => dist(x.rivi, e[0].rivi) <= SUMEA_RAJA)) { valittu = e[0]; peruste = 'ainoa'; }
        if (e.length) sumeaKyla = { e, valittu, peruste, ek, sumea: prim, osa: T[j], tuki: valittu ? tuki.filter(t => t.rivi === valittu.rivi) : [] };
      }
    }
    if (sumeaKyla && sumeaKyla.valittu) { prim = kylanPitaja(sumeaKyla.valittu.rivi) || prim; res.pitaja = prim; }
    const ehd = sumeaKyla && sumeaKyla.valittu ? sumeaKyla.e : haeKylat(osat.filter(o => o.cv.length), [...rivit], prim.k >= 0 ? prim.k : null, vuosi, 4);
    // kirkonkylä-merkintä ("kk", "Kirkonkylä") ilman muuta nimeä
    const kkOsa = osat.find(o => o.kk && !o.t) || (T[i].kk ? T[i] : null);
    // Kirkonkylä-merkintä on vahvempi tieto kuin talon nimi, joka sattuu olemaan myös kylän nimi ("Anttila, Kirkonkylä, Iitti")
    let valinta = null, kkKilpailija = null;
    const kkRivi = kkOsa ? kkP(prim) : null;
    if (kkRivi) {
      valinta = { rivi: kkRivi, taso: 1, pisteet: 100, osa: kkOsa.raw, muoto: 'kirkonkylä', kirkonkyla: true };
      kkKilpailija = ehd.find(e => e.rivi !== kkRivi && e.taso <= 2) || null;
    } else if (sumeaKyla && sumeaKyla.valittu) valinta = sumeaKyla.valittu;
    else if (ehd.length) valinta = ehd[0];
    // Pitäjän kanssa samanniminen osa ("Maisonvaara, Liperi, Liperi", "Hovi, Valkeala 2, Valkeala") on pitäjän kaimakylä
    // tai kirkonkylä. Muu osa voittaa sen vain tarkalla nimellä tai vanhalla kirjoitusasulla.
    let kaimaOsa = null, ohitettu = null;
    if (osat.length && !kkRivi && (!valinta || valinta.taso > 2) && prim.k >= 0 && !prim.kaupunki) {
      // Sama nimi ("Valkeala 2, Valkeala") tai kylämerkintä ("Liperin kylä, Liperi"); ei kieliparia ("Ruotsinpyhtää, Strömfors")
      const ko = T.slice(i, j).filter(o => o.p && o.p.k === T[j].p.k && !o.alue && o.t && (fold(o.t) === fold(T[j].t) || /(kylä|by)(?![a-zåäö])/i.test(o.raw)));
      if (ko.length) {
        const os = ko.map(o => Object.assign({}, o, { cv: muunnelmat(o) })).filter(o => o.cv.length);
        const e = haeKylat(os, [...rivit], prim.k, vuosi, 2).filter(x => kaima(x.rivi, prim));
        const kk = kkP(prim);
        const v = e.length ? e[0] : kk ? { rivi: kk, taso: 1, pisteet: 100, osa: ko[0].raw, muoto: 'kirkonkylä', kirkonkyla: true } : null;
        if (v) { ohitettu = valinta; valinta = v; kaimaOsa = ko[0]; }
      }
    }
    // Käänteinen järjestys ("Orivesi, Pehula, Maunula"): pitäjä ensin, sitten kylä ja talo. Kylää etsitään pitäjän
    // oikealta puolelta vain, jos vasemmalta ei löytynyt kylää, ja vain tarkalla nimellä tai vanhalla kirjoitusasulla.
    // Maakunnat, vieraat alueet ja muut tarkasti tunnistetut pitäjät ohitetaan. Tulos jää aina tarkistettavaksi.
    let kaanteinen = null, ehdK = [];
    if (!valinta && !T[j].ex) {
      const oik = T.slice(j + 1).filter(o => (o.t || o.kk) && !o.alue && !o.ulkoAlue && !tarkka(o));
      const kkO = oik.find(o => o.kk && !o.t);
      const kkR = kkO ? kkP(prim) : null;
      if (kkR) { valinta = { rivi: kkR, taso: 1, pisteet: 100, osa: kkO.raw, muoto: 'kirkonkylä', kirkonkyla: true }; kaanteinen = { osat: oik }; }
      else if (oik.some(o => o.t)) {
        const os = oik.filter(o => o.t).reverse();               // pitäjää lähin osa viimeiseksi (haeKylat suosii sitä)
        os.forEach(o => { o.cv = muunnelmat(o); });
        // Pitäjän kaima-kylä ohitetaan: "Haapasaari, Aspö" ja "Noormarkku, Norrmark" ovat saman pitäjän nimipareja
        ehdK = haeKylat(os.filter(o => o.cv.length), [...rivit], prim.k >= 0 ? prim.k : null, vuosi, 2).filter(e => !kaima(e.rivi, prim));
        if (ehdK.length) { valinta = ehdK[0]; kaanteinen = { osat: oik }; }
      }
    }
    let lahi = [];
    if (!valinta && osat.some(o => o.cv.length && !o.alue)) {
      lahi = lahialue(osat.filter(o => o.cv.length && !o.alue), prim, vuosi, 15000);
      if (lahi.length) valinta = lahi[0];
    }
    if (!valinta) {
      const kk2 = osat.find(o => o.kk);
      const kk = kk2 ? kkP(prim) : null;
      if (kk) valinta = { rivi: kk, taso: 1, pisteet: 100, osa: kk2.raw, muoto: 'kirkonkylä', kirkonkyla: true };
    }
    let ketjuKyla = null;
    if (!valinta && ketju.length > 1 && !osat.length) {
      // "Kouvola, Valkeala": vasemmanpuoleinen pitäjänimi voi olla oikeanpuoleisen pitäjän kylä
      const last = ketju[ketju.length - 1].p;
      // Saman pitäjän nimi toisella kielellä ("Sipoo, Sibbo", "Mustasaari, Korsholm") ei ole kylä. Sama nimi uudelleen
      // tai kylä- tai kartanomerkintä on pitäjän kaimakylä ("Kontiolahti 8, Kontiolahti", "Myrskylä gård, Myrskylä").
      const lastO = ketju[ketju.length - 1];
      const os = ketju.slice(0, -1).filter(o => !samaP(o.p, last) || fold(o.t) === fold(lastO.t) || /(kylä|by|gård)(?![a-zåäö])/i.test(o.raw))
        .map(o => Object.assign({}, o, { cv: muunnelmat(o) }));
      const e2 = haeKylat(os, last.rivit, last.k >= 0 ? last.k : null, vuosi, 2);
      if (e2.length) { valinta = e2[0]; ketjuKyla = e2; res.pitaja = last; }
    }
    // Toinen pitäjä: jos tunnistetun pitäjän kylistä ei löytynyt mitään, mutta merkinnässä on toinenkin tarkasti
    // tunnistettu pitäjä, jonka kyliin muut osat sopivat ("Orivesi Pajukanta Sakkola" = pitäjä, kylä, talo).
    let vaihto = null;
    if (!valinta && !T[j].ex) {
      let paras = null;
      T.forEach((o, k) => {
        if ((k >= i && k <= j) || !tarkka(o) || o.alue || o.ex || o.p.k < 0 && !o.p.kaupunki) return;
        if (o.p.k >= 0 && prim.k >= 0 && o.p.k === prim.k) return;
        // Toisiinsa liittyvät pitäjät ("Kangasala, Orivesi") kuvaavat samaa aluetta eri aikoina: ei vaihdeta
        if (liittyy(o.p, prim) || liittyy(prim, o.p)) return;
        const muut = T.filter((x, n) => n !== k && x.t && !x.alue && !x.ulkoAlue);
        const jalk = muut.filter(x => x.pos > o.pos).sort((a, b) => a.pos - b.pos), ed = muut.filter(x => x.pos < o.pos).sort((a, b) => b.pos - a.pos);
        const os = [...jalk, ...ed].reverse().map(x => Object.assign({}, x, { cv: muunnelmat(x) })).filter(x => x.cv.length);
        if (!os.length || !o.p.rivit.length) return;
        // Kylä, joka kuuluu myös alkuperäiseen pitäjään, ei ole peruste vaihtaa pitäjää
        const e3 = haeKylat(os, o.p.rivit, o.p.k >= 0 ? o.p.k : null, vuosi, 2).filter(e => !(prim.k >= 0 && e.rivi.pk.has(prim.k)) && !kaima(e.rivi, o.p));
        if (e3.length && (!paras || e3[0].pisteet < paras.ehd[0].pisteet)) paras = { k, p: o.p, ehd: e3, osat: os };
      });
      if (paras) {
        vaihto = { vanha: prim, osat: paras.osat };
        prim = paras.p; res.pitaja = paras.p; valinta = paras.ehd[0]; ehdK = paras.ehd; kaanteinen = { osat: paras.osat };
      }
    }
    // Ristikkäiset nimet ("Nurmijärvi, Valkjärvi"): merkinnän voi lukea kylä, pitäjä tai pitäjä, kylä. Jos tulkinnat ovat
    // yli 20 km erillään, ratkaisee merkinnän lääni tai maakunta, sitten pitäjän perässä oleva talon nimi, muuten
    // tavallinen järjestys. Tulos jää tarkistettavaksi, ja toinen tulkinta tarjotaan valittavaksi.
    let ristiin = null;
    if (valinta && valinta.taso <= 2 && !kaanteinen && !vaihto && !ketjuKyla && !kkRivi && prim.k >= 0) {
      const o = osat.find(x => x.raw === valinta.osa && tarkka(x) && x.p.k >= 0 && !x.alue);
      const pari = o ? RISTI.get(o.p.k + '|' + prim.k) : null;
      if (pari) {
        const os = [Object.assign({}, T[j], { cv: muunnelmat(T[j]) })].filter(x => x.cv.length);
        const e = os.length ? haeKylat(os, pari.vasta, o.p.k, vuosi, 2) : [];
        const v2 = e[0];
        if (v2 && v2.rivi.x != null && valinta.rivi.x != null && dist(v2.rivi, valinta.rivi) > RISTI_RAJA) {
          const oik = T.slice(j + 1).filter(x => x.t && !x.alue && !x.ulkoAlue && !x.laaniKoodit);
          const k1 = laanit.length && laaniSisalla(valinta.rivi.lat, valinta.rivi.lon, laanit, 0);
          const k2 = laanit.length && laaniSisalla(v2.rivi.lat, v2.rivi.lon, laanit, 0);
          let kaanna = false, peruste;
          if (k1 !== k2) { kaanna = k2; peruste = 'alue'; }
          else if (oik.length) { kaanna = true; peruste = 'talo'; }
          else peruste = 'järjestys';
          const tav = { kyla: valinta.rivi, pitaja: prim, osa: o }, kaan = { kyla: v2.rivi, pitaja: o.p, osa: T[j] };
          ristiin = { peruste, valittu: kaanna ? kaan : tav, toinen: kaanna ? tav : kaan, alue: [...irrallisetRaw, ...T.filter(x => x.laaniKoodit).map(x => x.raw)].join(', ') };
          if (kaanna) { prim = o.p; res.pitaja = o.p; valinta = Object.assign({}, v2, { osa: T[j].raw }); }
        }
      }
    }
    // Kaukana kirkonkylästä oleva sumea osuma ("Maisonvaara, Liperi" ~ Martonvaara 56 km) jää ehdokkaaksi
    let kaukoSumea = null;
    if (valinta && valinta.taso === 4) {
      const d = etaisyysPitajasta(valinta.rivi, res.pitaja || prim);
      // 0.18: harvaan asutussa pitäjässä kylät ovat kaukana kirkolta, joten yhden kirjaimen erolle raja on suurempi
      const raja = SUMEA_RAJA * (kirjainEro(valinta) <= 1 ? pitajanHarvuus(res.pitaja || prim) : 1);
      if (d != null && d > raja) {
        kaukoSumea = Object.assign({}, valinta, { raja }); valinta = null;
        // Kaukaisen sumean osuman sijaan lähialueen tarkka nimi ("Koivujärvi, Karttula, Kuopio msrk")
        if (!lahi.length && osat.some(o => o.cv.length && !o.alue)) { lahi = lahialue(osat.filter(o => o.cv.length && !o.alue), prim, vuosi, 15000); if (lahi.length) valinta = lahi[0]; }
      }
    }
    if (valinta) {
      const r = valinta.rivi;
      res.pitaja = kaimaKylasta(res.pitaja, r);                  // "Metsäkylä, Uusikirkko" -> Uusikirkko Vpl
      res.kyla = r; res.taso = valinta.taso;
      res.tapa = valinta.kirkonkyla ? 'kirkonkylä' : TAPA_TEKSTI[valinta.taso];
      const kaikki = [...(ketjuKyla || ehd), ...ehdK, ...lahi];
      const uniq = []; const s = new Set();
      for (const e of kaikki) if (!s.has(e.rivi)) { s.add(e.rivi); uniq.push(e); }
      res.ehdokkaat = uniq.slice(0, 8);
      const toinen = uniq.find(e => e.rivi !== r);
      const epavarma = !ristiin && toinen && toinen.taso === valinta.taso && toinen.pisteet - valinta.pisteet < 10 && valinta.taso <= 2;
      res.tila = valinta.taso <= 2 && !epavarma && !kkKilpailija && !kaanteinen && !ristiin && !sumeaKyla && prim.tapa !== 'sumea' ? 'varma' : 'tarkista';
      if (kkKilpailija || kaimaOsa) { res.ehdokkaat = [valinta, ...res.ehdokkaat.filter(e => e.rivi !== r)].slice(0, 8); }
      if (epavarma) res.tapa = 'useita ehdokkaita';
      else if (kaanteinen) res.tapa += ' (käänteinen järjestys)';
      res.muutOsat = (vaihto ? vaihto.osat.slice().reverse() : kaanteinen ? [...osat, ...kaanteinen.osat] : osat).filter(o => o.raw !== valinta.osa && !o.alue).map(o => o.raw);
      if (kaanteinen) res.kaanteinen = true;
      if (sumeaKyla) {
        const tk = new Set(sumeaKyla.tuki.map(t => t.osa));
        res.muutOsat = T.filter(o => o !== sumeaKyla.osa && o.t && !o.alue && !o.ulkoAlue && !o.laaniKoodit && !tk.has(o.raw)).map(o => o.raw);
        res.muuPitaja = sumeaKyla.sumea.nimi;
      }
      if (ristiin) {
        const v = ristiin.valittu;
        res.muutOsat = T.filter(x => x !== v.osa && x !== ristiin.toinen.osa && x.t && !x.alue && !x.laaniKoodit).map(x => x.raw);   // kylä- ja pitäjäosat pois
        res.toinenTulkinta = { rivi: ristiin.toinen.kyla, pitaja: ristiin.toinen.pitaja.nimi };
        if (!res.ehdokkaat.some(e => e.rivi === ristiin.toinen.kyla)) res.ehdokkaat = [...res.ehdokkaat, { rivi: ristiin.toinen.kyla, taso: 1, pisteet: 0, osa: ristiin.toinen.osa.raw }].slice(0, 8);
      }
      const pit = res.pitaja.nimi;
      res.selitys = `Pitäjä ${pit}${prim.tapa !== 'tarkka' && !sumeaKyla ? ` (${prim.tapa})` : ''}. Kylä ${r.nimi}: ${valinta.kirkonkyla ? (kaimaOsa ? `osa "${kaimaOsa.raw}" → pitäjän kirkonkylä` : 'pitäjän kirkonkylä') : `osa "${valinta.osa}" → ${TAPA_TEKSTI[valinta.taso]}${valinta.taso === 4 ? ` (${sumeaKuvaus(valinta, res.pitaja)})` : ''}${valinta.nimimuoto && valinta.nimimuoto.t ? ` (${['nykyinen nimi', 'vanha kirjoitusasu', 'muu nimimuoto', 'rekisterikylä'][valinta.nimimuoto.t]} ${valinta.nimimuoto.s})` : ''}`}${valinta.etaisyys != null ? `, ${(valinta.etaisyys / 1000).toFixed(1).replace('.', ',')} km pitäjän kylistä` : ''}.` +
        (epavarma ? ` Myös ${toinen.rivi.nimi} sopii yhtä hyvin.` : '') + (kkKilpailija ? ` Merkinnän osa "${kkKilpailija.osa}" on myös kylän ${kkKilpailija.rivi.nimi} nimi.` : '') + (res.muutOsat.length ? ` Muut osat (talo tms.): ${res.muutOsat.join(', ')}.` : '') +
        (vaihto ? ` Merkinnän osia ei löytynyt pitäjän ${vaihto.vanha.nimi} kylistä, mutta osa "${valinta.osa}" on pitäjän ${pit} kylä, joten pitäjäksi tulkittiin ${pit}. Merkintä luettiin järjestyksessä pitäjä, kylä, talo, joten tarkista tulos.`
          : kaanteinen ? ' Kylä löytyi pitäjän jälkeen olevista osista, eli merkintä luettiin järjestyksessä pitäjä, kylä, talo. Tarkista tulos.' : '') +
        (ristiin ? ` Merkinnän voi lukea kahdella tavalla: kylä ${ristiin.valittu.kyla.nimi} pitäjässä ${ristiin.valittu.pitaja.nimi} tai kylä ${ristiin.toinen.kyla.nimi} pitäjässä ${ristiin.toinen.pitaja.nimi} (${kmT(dist(ristiin.valittu.kyla, ristiin.toinen.kyla))} toisistaan). ` +
          (ristiin.peruste === 'alue' ? `Valittiin ${ristiin.valittu.pitaja.nimi}, koska merkinnässä on ${ristiin.alue}.` : ristiin.peruste === 'talo' ? `Valittiin järjestys pitäjä, kylä, talo, koska pitäjän jälkeen on talon nimi.` : 'Valittiin tavallinen järjestys kylä, pitäjä.') +
          ' Toisen tulkinnan voi valita painikkeella.' : '') +
        (kaimaOsa && ohitettu ? ` Osa "${ohitettu.osa}" muistuttaa kylää ${ohitettu.rivi.nimi} (${TAPA_TEKSTI[ohitettu.taso]}${ohitettu.taso === 4 ? ', ' + sumeaKuvaus(ohitettu, res.pitaja) : ''}), mutta pitäjän kanssa samanniminen osa "${kaimaOsa.raw}" tulkittiin kyläksi.` : '') +
        (sumeaKyla ? sumeaKylaTeksti(sumeaKyla, r) : '');
      if (r.x != null) res.sijainti = { lat: r.lat, lon: r.lon, tyyppi: 'kyla' };
      else {
        const ps = pitajanSijainti(res.pitaja);
        if (ps) res.sijainti = { lat: ps.lat, lon: ps.lon, tyyppi: 'pitaja' };
        res.selitys += ' Kylällä ei ole koordinaatteja, joten se näytetään pitäjän kohdalla.';
      }
    } else {
      res.tila = 'pitaja'; res.taso = 6;
      const ps = pitajanSijainti(prim);
      res.tapa = ps ? (ps.tapa === 'kaupunki' ? 'kaupunki' : ps.tapa === 'kirkonkylä' ? 'pitäjä (kirkonkylä)' : 'pitäjä (keskipiste)') : 'pitäjä';
      if (ps) res.sijainti = { lat: ps.lat, lon: ps.lon, tyyppi: 'pitaja' };
      res.muutOsat = osat.filter(o => !o.alue).map(o => o.raw);
      res.ehdokkaat = haeKylat(osat.filter(o => o.cv.length), [...rivit], prim.k >= 0 ? prim.k : null, vuosi, 4).slice(0, 5);
      const sijTeksti = ps ? ` Sijoitettu ${ps.tapa === 'kaupunki' ? 'kaupungin keskustaan' : ps.tapa === 'kirkonkylä' ? `pitäjän kirkonkylään (${ps.kyla.nimi})` : 'pitäjän kylien keskipisteeseen'}.` : ' Pitäjälle ei löytynyt sijaintia.';
      res.selitys = `Pitäjä ${prim.nimi}${prim.tapa !== 'tarkka' ? ` (${prim.tapa})` : ''}. ` + (res.muutOsat.length ? `Osia ${res.muutOsat.map(s => `"${s}"`).join(', ')} ei löytynyt pitäjän maakirjakylistä (talo, torppa tai puuttuva kylä).` : 'Merkinnässä ei ole kylää.') + sijTeksti;
      if (!ps) res.tila = 'ei';
      const rk = prim.k >= 0 && !osat.length && T.filter(x => x.p && !x.alue).every(x => x.p.k === prim.k) ? RISTI_KAUKO.get(prim.k) : null;
      if (rk && ps) {
        const muu = [...new Map(rk.map(x => [x.rivi, x])).values()];
        res.selitys += ` ${prim.nimi} on myös kylän nimi ${muu.map(x => `pitäjässä ${KNAMES[x.q]}`).join(' ja ')}. Jos tarkoitettu on kylä, valitse se ehdokkaista.`;
        res.ehdokkaat = [...res.ehdokkaat, ...muu.map(x => ({ rivi: x.rivi, taso: 1, pisteet: 0, osa: prim.nimi }))].slice(0, 6);
      }
      if (kaukoSumea && ps) {
        res.tila = 'tarkista';
        res.ehdokkaat = [kaukoSumea, ...res.ehdokkaat.filter(e => e.rivi !== kaukoSumea.rivi)].slice(0, 5);
        res.selitys += ` Osa "${kaukoSumea.osa}" muistuttaa kylää ${kaukoSumea.rivi.nimi} (${sumeaKuvaus(kaukoSumea, prim)}), mutta kylä on yli ${kmRaja(kaukoSumea.raja || SUMEA_RAJA)} km päässä, joten paikka sijoitettiin ${ps.tapa === 'kaupunki' ? 'kaupungin keskustaan' : 'kirkonkylään'}. Jos ${kaukoSumea.rivi.nimi} on oikea, valitse se ehdokkaista.`;
      }
      if (sumeaKyla && ps) {
        const kyl = [...new Map(sumeaKyla.e.map(x => [x.rivi, x])).values()];
        res.tila = 'tarkista';
        res.ehdokkaat = [...kyl, ...res.ehdokkaat.filter(x => !kyl.some(y => y.rivi === x.rivi))].slice(0, 8);
        const pn = [...new Set(kyl.map(x => pitajaNimi(x.rivi)))];
        sumeaKyla.teksti = ` "${sumeaKyla.osa.raw}" on myös kylän nimi ${pn.length > 1 ? 'pitäjissä' : 'pitäjässä'} ${pn.slice(0, 4).join(', ')}${pn.length > 4 ? ' ym.' : '.'} Jos tarkoitettu on kylä, valitse se ehdokkaista.`;
      }
      let koordSumea = false;
      if (prim.tapa === 'sumea' && ps && paikka.lat != null && paikka.koordVara && !paikka.koordOletus) {
        // Varakoordinaatit (CSV) kaukana sumeasti tunnistetusta pitäjästä: koordinaatit ovat todennäköisempi sijainti
        const [E, N] = Koord.wgsToTm35(paikka.lat, paikka.lon), [E2, N2] = Koord.wgsToTm35(ps.lat, ps.lon);
        const d = Math.hypot(E - E2, N - N2);
        if (d > SUMEA_RAJA) {
          res.tila = 'tarkista'; res.sijainti = { lat: paikka.lat, lon: paikka.lon, tyyppi: 'oma' }; res.tapa = 'lähteen koordinaatit'; res.muuPitaja = prim.nimi;
          res.selitys = res.selitys.replace(sijTeksti, '') + ` Pitäjän nimi on tunnistettu vain sumeasti, ja lähteen koordinaatit ovat ${kmT(d)} päässä pitäjästä ${prim.nimi}, joten paikka sijoitettiin lähteen koordinaatteihin.` + (sumeaKyla && sumeaKyla.teksti ? sumeaKyla.teksti : '') + ` Jos tarkoitettu on pitäjä ${prim.nimi}, valitse se painikkeella.`;
          koordSumea = true;
        }
      }
      if (sumeaKyla && sumeaKyla.teksti && !koordSumea) res.selitys += ' Pitäjän nimi on tunnistettu vain sumeasti, ja' + sumeaKyla.teksti;
      const km = kaimat(prim);
      if (km && ps) {
        res.tila = 'tarkista'; res.kaimat = km;
        res.selitys += ` ${prim.nimi}-nimisiä pitäjiä on useita (${km.join(', ')}), eikä merkinnästä selviä, mistä on kyse. Jos sijainti on väärä, valitse oikea pitäjä painikkeella tai kylä Hae kylä -toiminnolla.`;
      }
    }
    // Kaimapitäjän valinnan peruste ("Pyhäjärvi Ol", "Koski, Varsinais-Suomi", "Metsäkylä, Uusikirkko")
    if (res.pitaja && res.pitaja.peruste && res.pitaja.k >= 0) {
      const perus = KNAMES[res.pitaja.k].replace(/\s+(Ul|Tl|Hl|Vpl)\.?$/i, '');
      res.selitys += ` ${perus}-nimisiä pitäjiä on useita; ${res.pitaja.nimi} valittiin ${res.pitaja.peruste === 'kylä' && res.kyla ? `kylän ${res.kyla.nimi}` : 'läänin tai maakunnan merkinnän'} perusteella.`;
    }
    // Maakunta- tai lääniristiriita: tulos on selvästi merkinnän maakunnan tai läänin ulkopuolella
    if (!(opt && opt.eiAlue) && laanit.length && res.sijainti && res.pitaja && res.tila !== 'ulko' && !(paikka.lat != null && !paikka.koordVara)) {
      const pitOsat = T.filter(o => o.p && (o.p === res.pitaja || (o.p.k >= 0 && o.p.k === res.pitaja.k) || (o.p.kaupunki && o.p.kaupunki === res.pitaja.kaupunki)));
      if (!pitOsat.length && T[j] && T[j].p) pitOsat.push(T[j]);
      // Vain vahvat aluetiedot: lääni, läänin lyhenne tai maakunta (ei kaupungin nimeä, joka voi olla myös pitäjä)
      const vahva = o => o.laaniKoodit && !o.laaniKoodit.kaupunki;
      const muut = T.filter(o => vahva(o) && !pitOsat.includes(o)), oma = T.filter(o => vahva(o) && pitOsat.includes(o));
      const muutKoodit = [...irralliset, ...muut.flatMap(o => o.laaniKoodit)];
      const koodit = muutKoodit.length ? muutKoodit : oma.flatMap(o => o.laaniKoodit);
      if (koodit.length && !laaniSisalla(res.sijainti.lat, res.sijainti.lon, koodit)) {
        const alue = (muutKoodit.length ? [...irrallisetRaw, ...muut.map(o => o.raw)] : oma.map(o => o.raw)).join(', ');
        const r2 = alueRistiriita(res, paikka, vuosi, suomeksi, pitOsat, koodit, alue, !muutKoodit.length, opt);
        if (r2) return r2;
      }
    }
    // GEDCOMin MAP-koordinaatit (varakoordinaatit eli CSV käsitellään yllä)
    if (paikka.lat != null && !paikka.koordVara) lahteenKoordinaatit(res, paikka);
    return res;
  }

  /* --- Maakunta- tai lääniristiriita ---
     Haetaan merkinnän alueelta sopiva tulkinta: 1) pitäjäksi tulkittu osa on alueen tai talon nimi ("Viipuri, Karjala",
     "Högfors, Mäenpää, Kymi, Viipurin lääni"), 2) suluissa oleva rinnakkaisnimi ("Salo (Saloinen), Pohjois-Pohjanmaa"),
     3) samanniminen kylä alueella ("Valkjärvi, Uusimaa"). Jos mikään ei sovi, paikka jää tarkistettavaksi.
     vainOhitus: alueen nimi on vain pitäjäksi tulkitussa osassa ("Mäkelä, Karjala"), joten kokeillaan vain kohtaa 1. */
  function alueRistiriita(res, paikka, vuosi, suomeksi, pitOsat, koodit, alue, vainOhitus, opt) {
    const vanha = `${res.kyla ? res.kyla.nimi + ', ' : ''}${res.pitaja.nimi}`;
    const hyvaksy = (r2, miten) => {
      if (r2.tila !== 'ulko') r2.tila = 'tarkista';
      r2.alueKorjaus = true;
      r2.selitys = (vainOhitus ? `Osa "${alue}" tulkittiin alueen nimeksi eikä samannimiseksi pitäjäksi. `
        : `Merkinnässä on ${alue}, mutta tulkinta ${vanha} on sen ulkopuolella, joten ${miten}. `) + r2.selitys;
      return r2;
    };
    const sis = r => r.sijainti && laaniSisalla(r.sijainti.lat, r.sijainti.lon, koodit);
    const ohita = new Set([...((opt && opt.ohita) || []), ...pitOsat.map(o => o.raw)]);
    const r1 = tunnista(paikka, vuosi, suomeksi, { ohita, eiAlue: true });
    if (r1.tila === 'ulko' || (r1.tila !== 'ei' && sis(r1))) return hyvaksy(r1, `osaa ${pitOsat.map(o => `"${o.raw}"`).join(', ')} ei tulkittu pitäjäksi`);
    if (vainOhitus) return null;
    if (kaimat(res.pitaja)) return null;                         // samannimiset pitäjät: kaimapitäjien valintapainikkeet riittävät
    for (const o of pitOsat) {
      const m = /\(([^()]+)\)/.exec(o.raw); if (!m) continue;
      const osat2 = paikka.osat.map(x => x === o.raw ? m[1].trim() : x);
      const p2 = teePaikka(osat2, paikka.pitaja, paikka.maa, paikka.lat, paikka.lon);
      const r = p2 ? tunnista(p2, vuosi, suomeksi, { eiAlue: true }) : null;
      if (r && r.tila !== 'ei' && sis(r)) return hyvaksy(r, `valittiin suluissa oleva nimi ${m[1].trim()}`);
    }
    let ehd = [...new Set(pitOsat.flatMap(o => NAME_F.get(fold(o.t)) || []))].filter(r => r.x != null && laaniSisalla(r.lat, r.lon, koodit, 0));
    // Usean samannimisen kylän joukosta ristikkäisen nimiparin kylä ("Valkjärvi, Uusimaa" -> Valkjärvi Nurmijärvellä)
    const rk = res.pitaja.k >= 0 ? (RISTI_KAUKO.get(res.pitaja.k) || []).map(x => x.rivi) : [];
    if (ehd.length > 1 && ehd.filter(r => rk.includes(r)).length === 1) ehd = ehd.filter(r => rk.includes(r));
    if (ehd.length === 1) {
      const r = ehd[0], pit = kylanPitaja(r);
      return hyvaksy({ tila: 'tarkista', taso: 1, tapa: 'samanniminen kylä alueella', kyla: r, pitaja: pit, sijainti: { lat: r.lat, lon: r.lon, tyyppi: 'kyla' },
        ehdokkaat: [{ rivi: r, taso: 1, pisteet: 0, osa: pitOsat[0].raw }], muutOsat: [], selitys: `Kylä ${r.nimi} (${pitajaNimi(r)}).` }, `paikaksi valittiin alueella oleva samanniminen kylä`);
    }
    res.tila = 'tarkista'; res.alueKorjaus = true;
    res.selitys += ehd.length > 1 ? ` Tulos on merkinnän alueen (${alue}) ulkopuolella. Alueella on useita samannimisiä kyliä; valitse oikea ehdokkaista.`
      : ` Tulos on merkinnän alueen (${alue}) ulkopuolella, eikä alueelta löytynyt sopivaa tulkintaa. Tarkista paikka.`;
    if (ehd.length) res.ehdokkaat = [...ehd.slice(0, 5).map(r => ({ rivi: r, taso: 1, pisteet: 0, osa: pitOsat[0].raw })), ...res.ehdokkaat].slice(0, 8);
    return res;
  }

  /* --- Lähteen koordinaatit (GEDCOMin MAP) ---
     Paikka sijoitetaan lähteen koordinaatteihin, jos ne ovat enintään 5 km päässä merkinnästä tunnistetusta kylästä
     tai 10 km päässä pitäjän lähimmästä kylästä. Kylärajan tiukkuus estää, että sukuohjelman kunnan tarkkuudella
     hakemat koordinaatit syrjäyttävät tunnistetun kylän. Muuten paikka jää tunnistettuun sijaintiin tarkistettavaksi, ja käyttäjä
     voi valita Käytä lähteen koordinaatteja. Jos merkinnästä ei tunnistettu mitään, koordinaatteja käytetään sellaisinaan. */
  const KOORD_RAJA_KYLA = 5000, KOORD_RAJA_PITAJA = 10000;
  const kmTeksti = d => (d / 1000).toFixed(1).replace('.', ',') + ' km';
  function koordEro(res, lat, lon) {
    const [E, N] = Koord.wgsToTm35(lat, lon);
    // 0.18: rajat kerrotaan harvuuskertoimella (Lapissa talo voi olla kymmenen kilometrin päässä kylänsä pisteestä)
    if (res.kyla && res.kyla.x != null) return { d: Math.hypot(res.kyla.x - E, res.kyla.y - N), mihin: `kylästä ${res.kyla.nimi}`, raja: KOORD_RAJA_KYLA * harvuusK(res.kyla) };
    if (res.pitaja) {
      let d = Infinity, lahin = null;
      for (const r of res.pitaja.rivit || []) if (r.x != null) { const dd = Math.hypot(r.x - E, r.y - N); if (dd < d) { d = dd; lahin = r; } }
      if (!isFinite(d) && res.sijainti) { const [e2, n2] = Koord.wgsToTm35(res.sijainti.lat, res.sijainti.lon); d = Math.hypot(e2 - E, n2 - N); }
      if (isFinite(d)) return { d, mihin: `pitäjän ${res.pitaja.nimi} lähimmästä kylästä`, raja: KOORD_RAJA_PITAJA * (lahin ? harvuusK(lahin) : 1) };
    }
    return null;
  }
  function lahteenKoordinaatit(res, paikka) {
    const e = koordEro(res, paikka.lat, paikka.lon), tunn = res.selitys;
    res.lahdeKoord = { ero: e ? e.d : null, mihin: e ? e.mihin : null };
    if (!e || e.d <= e.raja) {
      res.tila = 'oma'; res.sijainti = { lat: paikka.lat, lon: paikka.lon, tyyppi: 'oma' }; res.tapa = 'lähteen koordinaatit';
      res.selitys = `Paikka on sijoitettu lähteen koordinaatteihin${e ? `, ${kmTeksti(e.d)} ${e.mihin}` : ''}. Ilman koordinaatteja paikka tunnistettaisiin näin: ${tunn}`;
    } else {
      res.tila = 'tarkista'; res.tapa = 'lähteen koordinaatit ristiriidassa';
      res.selitys = `Lähteen koordinaatit ovat ${kmTeksti(e.d)} päässä ${e.mihin}, joten paikka on sijoitettu merkinnästä tunnistettuun sijaintiin. Jos koordinaatit ovat oikeat, valitse Käytä lähteen koordinaatteja. Tunnistus merkinnästä: ${tunn}`;
    }
  }

  /* --- Kylähaku käyttöliittymää varten (nimellä, pitäjän läheisyys ensin) --- */
  function haeKylaa(q, pitaja, max) {
    const qf = fold(q), qk = fuzzyKey(q);
    if (qf.length < 2) return [];
    const L = qk.length, maxD = L <= 3 ? 0 : L <= 6 ? 1 : 2;
    const c = pitaja && pitaja.k >= 0 ? keskipiste(pitaja.k) : null;
    const out = [];
    for (const r of ROWS) {
      let sc = 99;
      for (const v of r.vars) {
        let s = 99;
        if (v.f === qf) s = 0; else if (v.f.startsWith(qf)) s = 1; else if (v.k === qk) s = 2; else if (L >= 3 && v.k.startsWith(qk)) s = 3;
        else if (maxD && v.k[0] === qk[0] && lev(v.k, qk, maxD) <= maxD) s = 4; else if (qf.length >= 3 && v.f.includes(qf)) s = 5;
        if (s < sc) sc = s;
      }
      if (sc === 99) continue;
      let d = null;
      if (pitaja && pitaja.k >= 0 && r.pk.has(pitaja.k)) d = 0;
      else if (c && r.x != null) d = Math.hypot(r.x - c.x, r.y - c.y);
      out.push({ rivi: r, s: sc, d });
    }
    out.sort((a, b) => (a.s !== 0) - (b.s !== 0) || (a.d == null) - (b.d == null) || (a.d != null && b.d != null && (Math.min(a.d, 60000) - Math.min(b.d, 60000))) || a.s - b.s || coll.compare(a.rivi.nimi, b.rivi.nimi));
    return out.slice(0, max || 50);
  }
  function lahimmat(lat, lon, n) {
    const [E, N] = Koord.wgsToTm35(lat, lon), arr = [];
    for (const o of ROWS) { if (o.x == null) continue; const d = Math.hypot(o.x - E, o.y - N); if (arr.length < n || d < arr[arr.length - 1][0]) { arr.push([d, o]); arr.sort((a, b) => a[0] - b[0]); if (arr.length > n) arr.pop(); } }
    return arr;
  }
  // Kylän pitäjä näytettäväksi: ensisijaisesti 1850 (sukututkimuksen keskeinen aika), sitten lähimmät ajankohdat
  function pitajaNimi(r) {
    if (r.pitajaPaatelty) return r.pitajaPaatelty;                // 0.18: pitäjättömät pohjoisen kylät (Petsamo, Salla, Kuusamo)
    for (const i of [6, 5, 7, 4, 3, 8, 2, 1, 0, 9, 10]) if (r.vc[i]) return r.vc[i].split(',')[0].trim().replace(/ ([A-ZÅÄÖ][a-zåäö]{0,2}l)\.$/, ' $1');
    return '';
  }
  // Kylän pitäjä tunnistustuloksen muodossa (käyttäjän valitsema kylä toisesta pitäjästä).
  // Ensisijaisesti pitäjäNimi-funktion antama pitäjä, muuten kylän ensisijainen pitäjäavain.
  function kylanPitaja(r) {
    const p = tunnistaPitaja(pitajaNimi(r));
    if (p && (p.k < 0 || r.pk.has(p.k))) return p;
    let paras = null;
    for (const [k, e] of r.pk) if (!paras || e.role < paras[1].role || (e.role === paras[1].role && (e.mask >> 6 & 1) > (paras[1].mask >> 6 & 1))) paras = [k, e];
    return paras ? avaimesta(paras[0], 'kylästä') : p;
  }

  return { ROWS, BY_ID, KK, KEYS, KNAMES, TOWNS, asetaAlueOletukset, alueOletukset: () => new Map(ALUE_OLETUS), harvuusKerroin, tunnista, tunnistaPitaja, kirkonkyla, pitajanSijainti, haeKylaa, lahimmat, pitajaNimi, kylanPitaja, keskipiste, PARISH_ROWS, ruotsiSijainti, viabundusSijainti, RUOTSI: SE_OK ? { pitajia: SEP.length, kylia: SEK.length, lahteet: SE.meta.lahteet } : null, VIABUNDUS: VB && VB.n ? { paikkoja: VB.n.length, kaupunkeja: VBN.filter(n => n.kaupunki && n.lahde === 'viabundus').length } : null, KAUPUNGIT: KP && KP.n ? { kaupunkeja: KP.n.filter(r => r[7] !== 'inkeri').length, inkeri: KP.n.filter(r => r[7] === 'inkeri').length } : null };
}

/* ---------------- Vienti (tekstimuodot) ---------------- */
function csvRivi(arr) { return arr.map(v => { v = String(v ?? ''); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }
const dec = (n, d) => n == null ? '' : n.toFixed(d).replace('.', ',');

const SK = { jasennaCsv, lueCsvPvm, lueCsvKoord, lueKoordinaatit, ykjToWgs, onPelkkaAlue, geniMerkinnatTekstista, geniMerkinnatPdf, jasennaGeniRaportti, jasennaGeniPdf, geniHenkilo, sukupuoliNimesta, onkoPdf, HAARAT, HAARAKOODIT, SOSA_HAARA, tiedostonLaji, sukuhaarat, jalkipolvihaarat, MAX_LAPSIHAARAT, Koord, coordFormats, fmtDDM, fmtDMS, fold, fuzzyKey, lev, coll, YEARS, nearestPeriod, TYYPIT, RYHMAT, lueGedPvm, lueTekstiPvm, pvmTeksti, dekoodaa, jasennaGedcom, jasennaGeniTeksti, jasennaTiedosto, laskeElavat, poistaElavat, teePaikka, luo, csvRivi, dec };
if (typeof module !== 'undefined' && module.exports) module.exports = SK; else root.SK = SK;
})(typeof window !== 'undefined' ? window : this);
