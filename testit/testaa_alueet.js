#!/usr/bin/env node
/* ======================================================================
   Sukukartta – alueiden ja samannimisten pitäjien tunnistuksen testi (0.18)

   Tarkistaa, että alueen nimi (Karjala, Lappi, Tunturi-Lappi, Karjalankannas …) ei sekoitu samannimiseen
   pitäjään (Karjala Tl, Lappi Tl), että kylä löytyy alueelta ilman pitäjää ja että harvaan asuttujen alueiden
   etäisyysrajat ja pohjoisen pitäjien täydennykset toimivat.

   Käyttö projektikansiossa:
       node testit/testaa_alueet.js [polku/sukukartta.html] [polku/logiikka.js]

   Aineisto luetaan valmiista ohjelmasta (sukukartta.html), joten erillistä testiaineistoa ei tarvita.
   Merkinnät ovat yleisiä paikannimiä (pitäjiä, kyliä ja alueita), eikä testissä ole henkilötietoja tai osoitteita. Jokainen tarkistus tulostaa
   rivin OK tai VIRHE, ja paluuarvo on 1, jos jokin tarkistus epäonnistui.
   ====================================================================== */
'use strict';
const fs = require('fs'), path = require('path');
const juuri = path.join(__dirname, '..');
const htmlPolku = path.resolve(process.argv[2] || path.join(juuri, 'sukukartta.html'));
const logiikkaPolku = path.resolve(process.argv[3] || path.join(juuri, 'tyokalut', 'logiikka.js'));
const html = fs.readFileSync(htmlPolku, 'utf8');
const lohko = id => {
  const m = new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`).exec(html);
  if (!m) return null;
  const d = JSON.parse(m[1].replace(/<\\\//g, '</'));
  return d;
};
const SK = require(logiikkaPolku);
const A = SK.luo(lohko('data'), lohko('data-ruotsi'), lohko('data-viabundus'), lohko('data-kaupungit'));

const paikka = (teksti, o = {}) => {
  const p = SK.teePaikka(String(teksti).split(',').map(s => s.trim()).filter(Boolean), o.city || null, o.maa || null, o.lat ?? null, o.lon ?? null);
  if (o.csv) p.koordVara = true;
  return p;
};
let virheita = 0, n = 0;
// odotus: { tila, pit, kyla, painike, lat, lon } – vain annetut kentät tarkistetaan. kyla: null = ei kylää.
function tarkista(teksti, odotus, o = {}) {
  n++;
  const r = A.tunnista(paikka(teksti, o), o.vuosi ?? 1850);
  const saatu = { tila: r.tila, pit: r.pitaja ? r.pitaja.nimi : null, kyla: r.kyla ? r.kyla.nimi : null, painike: r.muuPitaja || null,
    lat: r.sijainti ? r.sijainti.lat : null, lon: r.sijainti ? r.sijainti.lon : null };
  const erot = [];
  for (const [k, v] of Object.entries(odotus)) {
    if (k === 'lat' || k === 'lon') { if (saatu[k] == null || Math.abs(saatu[k] - v) > 0.15) erot.push(`${k}: odotettu ${v}, saatu ${saatu[k] == null ? '-' : saatu[k].toFixed(2)}`); }
    else if (Array.isArray(v) ? !v.includes(saatu[k]) : saatu[k] !== v) erot.push(`${k}: odotettu ${JSON.stringify(v)}, saatu ${JSON.stringify(saatu[k])}`);
  }
  const lisa = (o.city ? ` [pitäjäkenttä ${o.city}]` : '') + (o.lat != null ? ` @${o.lat},${o.lon}` : '');
  if (erot.length) { virheita++; console.log(`VIRHE  ${teksti}${lisa}\n         ${erot.join('; ')}\n         ${r.selitys}`); }
  else console.log(`OK     ${teksti}${lisa}  →  ${saatu.tila}${saatu.pit ? ', ' + saatu.pit : ''}${saatu.kyla ? ', kylä ' + saatu.kyla : ''}`);
}
const otsikko = t => console.log(`\n--- ${t} ---`);
A.asetaAlueOletukset([]);

otsikko('Lappi alueena');
tarkista('Inari, Lappi', { tila: 'pitaja', pit: 'Inari' });
tarkista('Ivalo, Inari, Lappi, Finland', { tila: 'varma', pit: 'Inari', kyla: 'Ivalo' });
tarkista('Kittilä, Tunturi-Lappi, Lapland, Finland', { tila: 'pitaja', pit: 'Kittilä' });
tarkista('Kemijärvi, Itä-Lappi, Lapland, Finland', { tila: 'pitaja', pit: 'Kemijärvi' });
tarkista('Kemi, Lapin lääni, Finland', { tila: 'pitaja', pit: 'Kemi' });
tarkista('Ivalo, Lappi', { tila: 'tarkista', kyla: 'Ivalo', painike: 'Lappi Tl' });
tarkista('Kauppila, Ivalo, Lappi, Suomi', { tila: 'tarkista', kyla: 'Ivalo' });
tarkista('Sattanen, Lappi', { tila: 'tarkista', kyla: 'Sattanen' });
tarkista('Maksniemi, Kemi-Tornio, Lappi, Suomi', { tila: 'tarkista', kyla: 'Maksniemi' });
tarkista('Sirkka, Tunturi-Lappi', { tila: 'tarkista', kyla: 'Sirkka' });
tarkista('Saariselkä, Pohjois-Lappi, Lapland, Finland', { tila: 'tarkista', kyla: 'Saariselkä' });
tarkista('Poikkijärvi, Tunturi-Lappi, Lappi, Finland', { tila: 'ei', pit: null });
tarkista('Lappi', { tila: 'ei', pit: null, painike: 'Lappi Tl' });
tarkista('Lappi, Finland', { tila: 'ei', pit: null, painike: 'Lappi Tl' });
tarkista('Koivula, Lappi, Finland', { tila: 'ei', pit: null, painike: 'Lappi Tl' });
tarkista('Tunturi-Lappi', { tila: 'ei', pit: null, painike: null });
tarkista('Kemin Lappi', { tila: 'ei', pit: null });
tarkista('Paavola, Lappland, Finland', { tila: 'tarkista', pit: 'Paavola' });
tarkista('Sodankylä, Oulun lääni', { tila: 'pitaja', pit: 'Sodankylä' });
tarkista('Sodankylä, Österbotten', { tila: 'pitaja', pit: 'Sodankylä' });

otsikko('Lappi pitäjänä (Lappi Tl, Satakunta)');
tarkista('Lappi Tl', { tila: 'pitaja', pit: 'Lappi', lat: 61.10, lon: 21.84 });
tarkista('Lappi (Tl)', { tila: 'pitaja', pit: 'Lappi' });
tarkista('Lapin pitäjä', { tila: 'pitaja', pit: 'Lappi' });
tarkista('Lappi, Satakunta', { tila: 'pitaja', pit: 'Lappi' });
tarkista('Lappi, Turun ja Porin lääni', { tila: 'pitaja', pit: 'Lappi' });
tarkista('Kodiksami, Lappi', { tila: 'varma', pit: 'Lappi', kyla: 'Kodiksami' });
tarkista('Kodiksami Lappi', { tila: 'varma', pit: 'Lappi', kyla: 'Kodiksami' });
tarkista('Kaukola, Lappi', { tila: 'varma', pit: 'Lappi', kyla: 'Kaukola' });
tarkista('Kirkonkylä, Lappi', { tila: 'varma', pit: 'Lappi' });
tarkista('Lapin hautausmaa, Lappi, Finland', { tila: 'pitaja', pit: 'Lappi' });
tarkista('Kiukainen, Lappi tl, Finland', { pit: 'Lappi' });
tarkista('Kodiksami', { tila: 'varma', pit: 'Lappi', kyla: 'Kodiksami' }, { city: 'Lappi' });
tarkista('Vainio', { tila: 'pitaja', pit: 'Lappi' }, { city: 'Lappi' });
tarkista('Lappi', { pit: 'Lappi' }, { lat: 61.11, lon: 21.80, csv: true });
tarkista('Lappi', { tila: 'ei', pit: null }, { lat: 67.9, lon: 26.0, csv: true });
tarkista('Lappi, Rauma', { tila: 'varma', pit: 'Rauma', kyla: 'Lappi' });

otsikko('Karjala alueena');
tarkista('Kirvu, Karjala', { tila: 'pitaja', pit: 'Kirvu' });
tarkista('Viipuri, Karjala, Finland', { tila: 'pitaja', pit: 'Viipuri' });
tarkista('Ilomantsi, Karjala', { tila: 'pitaja', pit: 'Ilomantsi' });
tarkista('Sumpula, Rautu, Karjala, Finland', { tila: 'varma', pit: 'Rautu', kyla: 'Sumpula' });
tarkista('Sortavala, gorod Sortavala, Karjala, Russia', { tila: 'pitaja', pit: 'Sortavala' });
tarkista('Karjala', { tila: 'ei', pit: null, painike: 'Karjala Tl' });
tarkista('Karjala, Finland', { tila: 'ei', pit: null, painike: 'Karjala Tl' });
tarkista('Karjalan kannas', { tila: 'ei', pit: null, painike: null });
tarkista('Luovutettu Karjala', { tila: 'ei', pit: null, painike: null });
tarkista('Muolaa, Karjalan kannas, Finland', { tila: 'pitaja', pit: 'Muolaa' });
tarkista('Suistamo, Luovutettu Karjala, Finland', { tila: 'pitaja', pit: 'Suistamo' });
tarkista('Sortavala, Wiipurin lääni, Laatokan Karjala, Finland', { pit: ['Sortavala', 'Sortavalan pitäjä'] });
tarkista('Tohmajärvi, Keski-Karjala, Pohjois-Karjala, Finland', { tila: 'pitaja', pit: 'Tohmajärvi' });
tarkista('Pitkäranta, Raja-Karjala, Finland', { tila: 'tarkista', kyla: 'Pitkäranta' });
tarkista('Pitkäränta, Karjala, Finland', { tila: 'tarkista', kyla: 'Pitkäranta' });
tarkista('Haapasalmi, Keski-Karjala, Pohjois-Karjala, Finland', { tila: 'tarkista', kyla: 'Haapasalmi' });
tarkista('Kiestinki, Karjala, Suomi', { tila: 'ei', pit: null });
tarkista('Rukajärvi, Karjala, Finland', { tila: 'ei', pit: null });
tarkista('Karjala, Pielavesi, Finland', { tila: 'varma', pit: 'Pielavesi', kyla: 'Karjala' });
tarkista('Karjala, Pieksämäki, Finland', { pit: 'Pieksämäki', kyla: 'Karjalankylä' });
tarkista('Kannas, Viitasaari, Finland', { tila: 'pitaja', pit: 'Viitasaari' });

otsikko('Venäjän Karjala');
tarkista('Uhtua, Ухта, Vienan Karjala, Russia', { tila: 'ulko' });
tarkista('Karjalan ASNT, Neuvostoliitto', { tila: 'ulko' });
tarkista('Karjalan tasavalta, Russia', { tila: 'ulko' });
tarkista('Karhumäki, Karjala, Russia', { tila: 'ulko' });
tarkista('Kemi, Kemin piiri, Karjalan ASNT, Soviet Union', { tila: 'ulko' });
tarkista('Suojärvi, Karjalan tasavalta, Venäjä', { tila: 'pitaja', pit: 'Suojärvi' });
tarkista('Itä-Karjala', { tila: 'ulko' });

otsikko('Karjala pitäjänä (Karjala Tl, Mynämäen naapurissa)');
tarkista('Karjala Tl', { tila: 'pitaja', pit: 'Karjala Tl', lat: 60.83, lon: 22.02 });
tarkista('Karjala, Varsinais-Suomi', { tila: 'pitaja', pit: 'Karjala' });
tarkista('Karjala, Turun ja Porin lääni', { tila: 'pitaja', pit: 'Karjala' });
tarkista('Suutila, Karjala', { tila: 'varma', pit: 'Karjala', kyla: 'Suutila' });
tarkista('Kirkonkylä, Karjala', { tila: 'varma', pit: 'Karjala', kyla: 'Karjalankylä' });
tarkista('Tarvainen, Karjala', { tila: 'tarkista', pit: 'Karjala', kyla: 'Tarvainen' });
tarkista('Karjala, Mynämäki', { pit: 'Mynämäki', kyla: 'Karjalankylä' });
tarkista('Karjala', { pit: 'Karjala' }, { lat: 60.84, lon: 22.0, csv: true });

otsikko('Harvaan asutut alueet ja pohjoisen pitäjät');
tarkista('Posio, Kuusamo, Finland', { tila: 'tarkista', pit: 'Kuusamo', kyla: 'Posio' });
tarkista('Kätkäsuvanto, Enontekiö, Finland', { tila: 'tarkista', kyla: 'Kätkäsuvanto' });
tarkista('Kinnula, Viitasaari, Finland', { tila: 'tarkista', pit: 'Viitasaari', kyla: 'Kinnula' });
tarkista('Hiitelä, Artjärvi', { tila: 'tarkista', kyla: 'Hiitelä' });                       // tiheästi asuttu alue: raja 15 km kuten ennen
tarkista('Maisonvaara, Liperi', { tila: 'tarkista', pit: 'Liperi', kyla: null });           // kaukainen kahden kirjaimen sumea osuma jää ehdokkaaksi
tarkista('Yläluosto, Rautavaara, Finland', { tila: 'tarkista', pit: 'Rautavaara', kyla: 'Yläluosta' });
tarkista('Maattivuono, Petsamo, Lapin Lääni, Lappi, Finland', { tila: 'varma', pit: 'Petsamo', kyla: 'Maattivuono' });
tarkista('Petsamo, Finland', { tila: 'pitaja', pit: 'Petsamo', lat: 69.54, lon: 31.16 });
tarkista('Pechenga, Pechengsky District, Murmansk Oblast, Russia', { tila: 'pitaja', pit: 'Petsamo' });
tarkista('Kurtti, Salla, Finland', { tila: 'varma', pit: 'Salla', kyla: 'Kurtti' });
tarkista('Saija, Kuolajärvi, Finland', { tila: 'varma', pit: 'Salla', kyla: 'Saija' });
tarkista('Kuolajärvi, Finland', { tila: 'pitaja', pit: 'Salla', lat: 66.93, lon: 29.60 });
tarkista('Salla, Finland', { tila: 'pitaja', pit: 'Salla', lat: 66.81, lon: 28.67 });
tarkista('Ylimuonio, Muonioniska, Finland', { tila: 'varma', pit: 'Muonio', kyla: 'Yli-Muonio' });
tarkista('Muonionniska, Finland', { tila: 'pitaja', pit: 'Muonio', lat: 67.96, lon: 23.68 });
tarkista('Kyrko by, Muonio, Finland', { pit: 'Muonio', kyla: 'Muonio' });

otsikko('Aineistokohtainen oletus: aineistossa Lappi on pitäjä');
{
  const suku = ['Lappi', 'Kodiksami, Lappi', 'Mäentaka, Lappi', 'Kulju, Lappi', 'Vainio, Lappi'];
  A.asetaAlueOletukset(suku.map(s => paikka(s)));
  tarkista('Lappi', { tila: 'pitaja', pit: 'Lappi' });
  tarkista('Koivula, Lappi', { tila: 'pitaja', pit: 'Lappi' });
  tarkista('Vainio, Lappi', { tila: 'tarkista', pit: 'Lappi' });                             // Vainio on myös Lapin maakunnan kylä: tarkistettava
  tarkista('Inari, Lappi', { tila: 'pitaja', pit: 'Inari' });                               // vahva näyttö voittaa oletuksen
  A.asetaAlueOletukset(['Lappi', 'Inari, Lappi', 'Sodankylä, Lappi', 'Kodiksami, Lappi'].map(s => paikka(s)));
  tarkista('Lappi', { tila: 'ei', pit: null, painike: 'Lappi Tl' });                         // alue on yleisempi: oletus on alue
  A.asetaAlueOletukset([]);
}

console.log(`\n${n} tarkistusta, ${virheita} virhettä.`);
process.exit(virheita ? 1 : 0);
