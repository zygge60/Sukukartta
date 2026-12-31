# Sukukartta

**Versio 0.19** (30.12.2026) · vaihe 1, tiedoston lajin tunnistus ja näkymän valinta, jälkipolvinäkymä, sukuhaarat, elossa olevien piilotus valinnalla, Genin raportit (PDF ja teksti), Suomen ulkopuolisten paikkojen tunnistus, Ruotsin pitäjät ja kylät sekä muiden Itämeren maiden kaupungit kartalla, laaja kartta, karttakuvan tallennus, CSV-taulukot, käänteinen järjestys paikkamerkinnöissä, omat koordinaatit, alueen ja samannimisen pitäjän erottelu (Karjala, Lappi), harvaan asuttujen alueiden etäisyysrajat ja tapahtuman omat koordinaatit

Selaimessa toimiva ohjelma, jolla sukututkija voi sijoittaa sukututkimuksensa henkilöt ja elämäntapahtumat kartalle Kansallisarkiston paikkatietoaineiston *Suomen kylät 1540–1940* avulla. Ohjelma lukee GEDCOM-tiedoston sekä Genin esivanhempi- ja jälkipolviraportit PDF- tai tekstitiedostona, etsii jokaisen tapahtuman paikkamerkinnästä pitäjän ja kylän ja hakee niiden yhdistelmän aineiston 14 172 maakirjakylän joukosta. Ruotsin paikat sijoitetaan Ruotsin pitäjiin ja 1600-luvun kartoilla oleviin kyliin, ja muiden Itämeren maiden paikat Pohjois-Euroopan esimodernin liikenteen aineiston (Viabundus) ja Wikidatan kaupunkeihin.

Ohjelma on yksi HTML-tiedosto, jonka sisällä ovat kylä- ja paikka-aineistot, ohjelmakoodi, karttakirjasto ja PDF-kirjasto. Asennuksia tai palvelinta ei tarvita, ja sukutiedot käsitellään vain käyttäjän selaimessa.

## Käyttö

Ohjelman voi käyttää verkossa (GitHub Pages, tiedosto `index.html`) tai omalta koneelta:

1. Lataa `sukukartta.html` (tai `index.html`, sisältö on sama) ja avaa se tuplaklikkaamalla. Ohjelma aukeaa selaimessa (Chrome, Edge tai Firefox).
2. Valitse **Avaa tiedostot…** tai pudota tiedostot ikkunaan.
3. Tarkista ehdotetut paikat **Paikat**-välilehdellä ja katso tulos kartalta.

Sukutiedostot luetaan vain selaimessa: ne eivät lähde koneelta verkkoversiossakaan. Verkosta haetaan vain taustakartat. Tarkempi ohje on ohjelman Ohje-sivulla.

## Muutokset versiossa 0.19

**Tapahtuman omat koordinaatit.** Aiemmin omat koordinaatit saattoi antaa vain paikkamerkinnälle, jolloin ne koskivat kaikkia tapahtumia, joissa on sama paikkateksti. Nyt koordinaatit voi antaa myös yksittäiselle tapahtumalle:

- Henkilöt-välilehdellä jokaisella henkilön tapahtumalla on painike *Anna koordinaatit…*. Syöttöruutuun annetaan koordinaatit (samat muodot kuin paikkamerkinnällä, esim. Google Mapsista kopioitu *61.6114, 24.4476*) ja halutessa selite, tai piste osoitetaan kartalta. Ohjelma näyttää ennen tallennusta tulkinnan, lähimmän maakirjakylän ja etäisyyden nykyisestä sijainnista.
- Saman paikkamerkinnän muut tapahtumat pysyvät paikallaan, joten esimerkiksi saman kylän tapahtumat voi sijoittaa eri taloihin.
- Koordinaatit voi antaa myös tapahtumalle, jolla ei ole lähteessä paikkaa. Aiemmin sellaista tapahtumaa ei saanut kartalle.
- Tapahtuman omat koordinaatit ohittavat paikkamerkinnän tunnistuksen ja Paikat-välilehden valinnat. Ne voi muuttaa tai poistaa samasta painikkeesta.
- Paikat-välilehti kertoo, monellako paikkamerkinnän tapahtumalla on omat koordinaatit. Jos ne on kaikilla, merkintä ei ole enää tarkistettavien joukossa.
- Tallennetuissa CSV- ja GeoJSON-tiedostoissa näiden tapahtumien sijainnin tarkkuus on *tapahtuman omat koordinaatit*.

**Tallennus ja tapahtuman tunnistaminen.** Koordinaatit tallentuvat selaimen muistiin ja paikkasanaston JSON-tiedostoon (uusi osa `tapahtumat`). Ne ovat siis voimassa, kun tiedosto avataan uudelleen, ja ne voi siirtää toiselle koneelle. Tapahtuma tunnistetaan sisällöstään: laji, vuosi, paikkamerkintä sekä henkilön nimi ja elinvuodet (jos vuosia ei ole, myös vanhempien nimet). Sama tapahtuma tunnistetaan siksi myös toisesta tiedostosta, jossa on sama henkilö. Muistiin ja tiedostoon tallennetaan tunnisteesta vain tiiviste sekä tapahtuman laji, paikkamerkintä ja koordinaatit selitteineen; nimiä ja vuosia ei tallenneta. Vanhempi ohjelmaversio lukee uudesta sanastotiedostosta paikkapäätökset ja ohittaa tapahtumien koordinaatit.

Muutos on käyttöliittymässä (`tyokalut/pohja.html`); paikantunnistus (`tyokalut/logiikka.js`) on ennallaan. Uusi selaintesti `testit/selaintesti_tapkoord.py` käy toiminnon läpi omalla keksityllä sukutiedostollaan (41 tarkistusta).

## Muutokset versiossa 0.18

**Alueen nimi vai samanniminen pitäjä.** Karjala ja Lappi ovat sekä alueita että pitäjiä: Karjalan pitäjä (Karjala Tl) on Turun ja Porin läänissä Mynämäen naapurissa ja Lapin pitäjä (Lappi Tl) Satakunnassa Rauman lähellä. Aiemmin merkinnät kuten *Pitkäranta, Karjala*, *Karjalan tasavalta*, *Ivalo, Lappi* tai *Poikkijärvi, Tunturi-Lappi, Lappi* sijoittuivat näihin pitäjiin. Nyt paljas nimi ratkaistaan merkinnän muista osista:

- **pitäjä**, jos nimessä on läänin lyhenne tai sana pitäjä (*Lappi Tl*, *Lapin pitäjä*), jos merkinnässä on pitäjän kylä, kirkonkylä tai pitäjän oma nimi (*Kodiksami, Lappi*, *Lapin hautausmaa, Lappi*), jos merkinnän lääni tai maakunta sopii pitäjään (*Lappi, Satakunta*) tai jos lähteen koordinaatit ovat pitäjän lähellä
- **alue**, jos merkinnässä on alueen pitäjä (*Inari, Lappi*), alueen osa tai lääni (*Tunturi-Lappi, Lappi*, *Viipurin lääni, Karjala*), vieras maa (*Karjala, Venäjä*) tai alueen kylän nimi (*Ivalo, Lappi*)
- **kylä tai talo**, jos nimen oikealla puolella on pitäjä (*Karjala, Pielavesi*, *Kannas, Viitasaari*)
- ilman näyttöä (*Lappi*, *Koivula, Lappi*) nimi on alue, eikä paikkaa sijoiteta samannimiseen pitäjään. Kortin painike *Pitäjä Lappi Tl* tai *Pitäjä Karjala Tl* siirtää paikan pitäjään.

Oletus on aineistokohtainen: jos sama nimi on aineiston muissa merkinnöissä vahvan näytön perusteella pitäjä vähintään kaksi kertaa niin usein kuin alue, myös näytöttömät merkinnät tulkitaan pitäjäksi (Lapin tai Karjalan pitäjän suku). Jos aineistossa on kumpaakin, oletuksella tulkittu paikka jää tarkistettavaksi. Kaimat löydetään aineistosta: sääntö koskee jokaista aluenimistön nimeä, jolla on kyläaineistossa samanniminen pitäjä.

**Alueiden nimistö.** Ohjelma tuntee maakuntien ja läänien lisäksi niiden osa-alueet ja nimimuodot: Tunturi-Lappi, Itä-Lappi, Pohjois-Lappi, Meri-Lappi, Kemi-Tornio, Tornionlaakso, Peräpohjola, Länsipohja, Kemin Lappi, Lapland, Lappland, Karjalankannas, Laatokan Karjala, Raja-Karjala, Luovutettu Karjala, Keski-Karjala, Pielisen Karjala, Karelia, Karelen sekä Venäjän Karjalan nimet (Karjalan tasavalta, Karjalan ASNT, Karelian ASSR, Vienan Karjala, Itä-Karjala). Tuntematon muunnelma (*Pohjoiss Karjala*, *Province of Lapland*) tunnistetaan, jos siinä on Karjala- tai Lappi-sana ja muut sanat ovat alueen määreitä. Alueen nimeä ei tulkita pitäjäksi eikä pilkota pitäjän nimeksi. Alueilla on karkeat rajat, joiden avulla tulkinnan sijainti tarkistetaan.

**Kylä alueelta ilman pitäjää.** Jos merkinnässä on alue mutta ei pitäjää (*Ivalo, Lappi*, *Pitkäranta, Raja-Karjala*, *Sukeva, Ylä-Savo, Pohjois-Savo*), kylää haetaan alueelta merkinnän kahdesta oikeanpuoleisimmasta osasta. Jos alueella on vain yksi sen niminen kylä, paikka sijoitetaan siihen tarkistettavaksi; jos samannimisiä on useita, ne ovat ehdokkaina. Kaukana merkinnän alueesta olevaa ainoaa samannimistä kylää ei enää valita (*Rukajärvi, Karjala* ei siirry Kuusamoon).

**Harvaan asutut alueet.** Etäisyysrajat oli mitoitettu Etelä- ja Keski-Suomen kylätiheyteen. Lapissa, Koillismaalla, Kainuussa ja Suomenselällä saman pitäjän kylät voivat olla kymmenien kilometrien päässä toisistaan, joten oikealla nimellä kyläluettelossa oleva kylä jäi löytymättä. Rajat kerrotaan nyt harvuuskertoimella, joka lasketaan kyläaineistosta: etäisyys viidenneksi lähimpään kylään jaettuna kymmenellä kilometrillä, vähintään 1 ja enintään 5. Kerroin on 1 noin 91 %:lla kylistä (viidenneksi lähin kylä on tavallisesti 3 km päässä), joten tiheästi asutuilla alueilla mikään ei muutu. Kerroin koskee lähialueen kylää (15 km; vain koko nimen osuma, ja kertoimeksi otetaan pienempi kylän ja pitäjän lähimmän kylän kertoimista), sumean osuman etäisyyttä kirkonkylästä (20 km; vain yhden kirjaimen ero), lähteen koordinaattien rajoja (5 ja 10 km) ja omien koordinaattien pitäjän rajoja. Esimerkkejä: *Posio, Kuusamo* → Posion kylä 23 km Kuusamon kylistä, *Kätkäsuvanto, Enontekiö*, *Kinnula, Viitasaari*.

**Pohjoisen pitäjät**
- **Petsamo** sekä Sallan ja Kuusamon vuonna 1940 luovutettujen osien kylät (33 kylää) ovat kyläaineistossa ilman pitäjää. Ne liitetään pitäjäänsä sijainnin perusteella: *Maattivuono, Petsamo*, *Kurtti, Salla*.
- **Kuolajärvi** tunnistetaan Sallan ja **Muonionniska** Muonion vanhaksi nimeksi. Pelkkä *Kuolajärvi* sijoitetaan vanhaan kirkonkylään.
- Lappi kuului Oulun lääniin vuoteen 1938, joten *Sodankylä, Oulun lääni* ei ole lääniristiriita.
- *Kyrko by* tulkitaan kirkonkyläksi.

**Venäjän Karjala.** Karjalan tasavallan ja Itä-Karjalan nimimuodot tunnistetaan Suomen ulkopuolisiksi (*Uhtua, Vienan Karjala*, *Karjalan ASNT, Neuvostoliitto*). Tasavallan luovutetut pitäjät ovat edelleen Suomen paikkoja (*Suojärvi, Karjalan tasavalta*), mutta pitäjän pitää olla tasavallan alueella: *Kemi, Kemin piiri, Karjalan ASNT* ei ole Suomen Kemi.

**Aineiston korjaukset.** Kyläaineiston pitäjämerkintä *Kemijärvi, Kuolajärven Lapin seurakunta* ei enää liitä kylää Lapin pitäjään (Tl), ja *Mynämäki, Karjalan kappeli* on Karjalan (Tl) eikä Karjaan kappeli. Korjaukset tehdään ohjelman käynnistyessä (`tyokalut/logiikka.js`); juurisyy on avainten muodostuksessa (`tyokalut/pitajanimet.py`).

**Vaikutus koeaineistossa.** Laajassa Genistä kootussa koeaineistossa (57 109 erilaista paikkamerkintää, 392 146 tapahtumaa) muutos koski 239 merkintää (506 tapahtumaa). Karjalan tai Lapin pitäjään (Tl) oli sijoittunut 54 merkintää, joista yksikään ei kuulunut sinne: 33 on nyt Suomen ulkopuolella (Venäjän Karjala), 12 jää sijoittamatta ja 9 sijoittuu oikeaan pitäjään tai kylään. Näihin pitäjiin jäävät vain merkinnät, joissa pitäjä on nimetty (*Lappi Tl*, *Karjala Tl*, *Lapin hautausmaa, Lappi*). Kylä löytyi alueelta 33 merkinnälle, lähialueen laajennettu raja toi kylän 56 merkinnälle ja sumean haun laajennettu raja 27 merkinnälle. Petsamoon sijoittui 15, Sallaan 15 ja Muonioon 7 merkintää. Aiheeton tarkistusmerkintä poistui 25 merkinnältä (*Viipuri, Karjala*, *Karjala, Pielavesi*, *Kannas, Viitasaari*). Kyläaineistosta muodostetuissa 41 556 koemerkinnässä (*kylä, pitäjä*) ero oli 39 merkinnässä, kaikki Lapin ja Karjalan kaimoja tai Muonionniskan nimi.

## Muutokset versiossa 0.17

**Suomen ulkopuoliset paikat kartalle.** Aiemmin Suomen ulkopuoliset paikat vain tunnistettiin, mutta niitä ei sijoitettu kartalle. Nyt ne sijoitetaan kolmen avoimen aineiston avulla:

- **Ruotsi:** 2 473 pitäjää (Lantmäteriet, pitäjärajat) ja 11 904 kylää vuosien 1630–1655 geometrisilta kartoilta (Riksarkivet, TORA). Paikka sijoitetaan pitäjään tai kaupunkiin ja, jos merkinnässä on pitäjän kylä, kylään. Kylää haetaan vain pitäjän rajojen sisältä. Tunnistus käyttää merkinnän maakuntaa ja lääniä (myös vanhat läänit ja läänikirjaimet kuten *Filipstad (S)* ja *Kopparberget, Falun, W*), suomenkielisiä nimiä (*Tukholma*), vanhoja kirjoitusasuja (*Gefle*) ja Tukholman kaupunkiseurakuntia. Samannimisistä pitäjistä valitaan se, jonka alueelle merkinnän muut osat ja maakunta sopivat; jos valinta jää epävarmaksi, se kerrotaan sijainnin selitteessä.
- **Muut Itämeren maat:** Viabundus 2.1 (6 734 paikkaa, joista 1 540 kaupunkia, Saksa, Tanska, Viro, Latvia, Liettua, Puola, Venäjä, Norja ym.). Paikka haetaan merkinnän maan ja alueen (Saksan osavaltiot, Tanskan alueet, Viron maakunnat, Venäjän alueet) mukaan. Ensisijainen nimi voittaa rinnakkaisnimen (*Frankfurt am Main* ennen Frankfurt (Oder) -nimistä paikkaa), ja yli 250 km alueesta oleva ehdokas hylätään.
- **Kaupungit, joita Viabundus ei kata:** 220 kaupunkia Wikidatasta (Pietari, Petroskoi, Moskova, Oslo, Kaunas …) ja 28 Inkerin luterilaista pitäjää kirkonkylineen. Inkerin pitäjä näytetään pitäjätasolla.

Kartan kortissa näkyvät paikan maa, alue, aineisto ja linkki lähteeseen. Suomen paikkojen tunnistus ei muuttunut. Testiaineistossa (Genin raportit, 352 Ruotsin tapahtumaa) Ruotsin tapahtumista 320 sai sijainnin (305 pitäjä tai kaupunki, 15 kylä).

**Muut muutokset**
- **Laaja kartta:** kartan saa koko ikkunan levyiseksi painikkeella yläpalkista tai kartan ohjaimista. Paikan kortti näkyy silloin kartan päällä. Valinta muistetaan selaimessa. Näkymä palaa tavalliseksi, kun henkilö valitaan.
- **Genin raporttien aikamääreet:** *noin ennen vuotta 1618*, *aikaisemmin kuin 2. kesäkuuta 1732*, *päivämäärien 1577 ja 1635 välissä*, aikavälit, vuodettomat päivämäärät ja ruotsinkieliset *Död efter 1692* ja *Levde ännu 1614* luetaan ajaksi. Aiemmin ne jäivät paikan nimeen ja vuosi puuttui.
- **Taivutetut kylännimet:** *Oriveden kylä*, *Lahdenkylässä* → Orivesi, Lahti (genetiivistä perusmuoto).
- **Pelkkä kylännimi ilman pitäjää** hyväksytään tarkistettavaksi, jos kaikki samannimiset maakirjakylät ovat enintään 15 km päässä toisistaan.
- **Läänin lyhenne nimen edessä** (*ul Turku*, *vpl Kirvu*) tunnistetaan.
- **Pitäjien rinnakkaisnimiä:** Kuusjärvi (Outokumpu), Turtola (Pello), Ruokolax.
- **Jälkipolvitiedosto, jossa on myös puolisoiden esivanhemmat,** tunnistetaan jälkipolvitiedostoksi, ja esivanhempien näkymä toimii kenelle tahansa sen henkilölle.

## Ominaisuudet (vaihe 1)

**Tiedostot**
- GEDCOM 5.5, 5.5.1 ja 7.0 (merkistöt UTF-8, UTF-16, ANSI ja ANSEL). Paikka luetaan `PLAC`-kentästä ja Genin käyttämästä `ADDR`-rakenteesta (`ADR1`–`ADR3`, pitäjä `CITY`-kentästä). Paikan koordinaatit (`PLAC` → `MAP` → `LATI`/`LONG`) otetaan käyttöön, kun ne ovat enintään 5 km päässä merkinnästä tunnistetusta kylästä tai 10 km päässä pitäjän lähimmästä kylästä tai kun merkinnästä ei tunnisteta pitäjää. Kauempana olevat koordinaatit jäävät tarkistettaviksi (paikka näytetään tunnistetussa sijainnissa). Suomen ulkopuolisille paikoille koordinaatit voi ottaa käyttöön valinnalla *Käytä lähteen koordinaatteja*. Genin GEDCOM-viennissä koordinaatteja ei ole. Tapahtumat: syntymä, kaste, vihkiminen, kuulutus, asuinpaikka, muutto, kuolema, hautaus ja muut.
- **Genin esivanhempiraportti** (*Ancestors of …*, suomeksi tai englanniksi) PDF- tai tekstitiedostona. Sukupolven numerosta ja rivien järjestyksestä päätellään vanhemmat; isän ja äidin roolit ratkaistaan sukupuolen (patronyymi, etunimi) perusteella.
- **Genin jälkipolviraportti** (*Henkilön … jälkeläisiä*) **PDF-tiedostona**. Puolisorivit (`└ +Puoliso …; m. vihkiminen`) liitetään oikeaan henkilöön rivin sisennyksen avulla. Tekstimuotoisesta jälkipolviraportista sisennys puuttuu, joten lasten jälkeen tuleva toinen puoliso voidaan kohdistaa vain vuosilukujen perusteella. Ohjelma lukee tekstiversionkin ja näyttää nämä päätelmät tiedoston kortissa, mutta jälkipolviraportti kannattaa aina ladata Genistä PDF-muodossa.
- Raportissa toistuva henkilö (sukukato, sama puoliso kahdelle jälkeläiselle) yhdistetään yhdeksi henkilöksi.
- PDF luetaan selaimessa upotetulla pdf.js-kirjastolla; tiedosto ei lähde koneelta.
- **CSV-taulukot**: sarakkeet tunnistetaan otsikkorivin nimistä (erottimena pilkku, puolipiste tai sarkain). Henkilö riviä kohden, esim. YSJ.fi-sovelluksella Genistä haettu luettelo esipolvien synnyinpaikoista (*Sukupolvi, Nimi, Synnyinaika, Synnyinpaikka, Synnyinpaikan koordinaatit, Asuin- tai hautapaikka …*), tai tapahtuma riviä kohden (*Nimi, Tapahtuma, Aika, Paikka*, kuten ohjelman oma CSV-vienti). CSV:ssä ei ole sukulaisuussuhteita. Lähteen koordinaatit ovat varalla: kartalle sijoitetaan kyläaineistosta tunnistettu paikka, ja koordinaatteja käytetään vain, jos paikkaa ei tunnisteta (paikka jää silloin tarkistettavaksi). Pelkän maan tai maakunnan (*Finland*) paikkoja ei sijoiteta kartalle.
- Useita tiedostoja voi avata yhtä aikaa. Kunkin tiedoston voi piilottaa kartalta tai poistaa.
- **Elossa olevat henkilöt näytetään oletuksena, ja valinta piilottaa ne:** tiedosto käsitellään vain käyttäjän omassa selaimessa, joten ohjelma näyttää kaikki tiedostossa olevat henkilöt, myös käyttäjän itsensä ja elossa olevat sukulaiset. Valinta *Piilota elossa olevat henkilöt* (Tiedostot- ja Suodata-välilehdellä) jättää elossa olevat ja heitä koskevat tapahtumat pois kartalta, luetteloista, sukuhaaroista ja tallennettavista tiedostoista; se toimii ilman tiedoston uudelleen avaamista, ja selain muistaa sen. Henkilö arvioidaan eläväksi, jos hänellä ei ole kuolin- tai hautaustietoa ja hän on syntynyt alle 100 vuotta sitten. Puuttuva syntymävuosi arvioidaan vihkimisestä tai sukulaisista; jos sitäkään ei voi päätellä, henkilö arvioidaan varmuuden vuoksi eläväksi. Kuolleet näytetään aina iästä riippumatta. Henkilöt-välilehdellä arvioidut elossa olevat on merkitty sanalla *elossa*. Kun tallennettavassa tiedostossa tai karttakuvassa on elossa olevia koskevia tietoja, ohjelma kertoo niiden määrän ja tarjoaa mahdollisuuden jättää ne pois.

**Paikantunnistus**
- Paikkamerkinnästä poistetaan maa, lääni, maakunta, numerot ja tilaa kuvaavat sanat (torppa, rusthålli, by, kylä…). *kk* ja *Kirkonkylä* tulkitaan pitäjän kirkonkyläksi.
- Pitäjäksi kelpaavat aineiston kaikki pitäjät, kappelit ja kunnat kaikilta ajankohdilta 1550–2023, ruotsinkieliset rinnakkaisnimet (`tyokalut/pitajat_alias.tsv`) ja kaupungit (`tyokalut/kaupungit.tsv`). Luovutetun alueen kunnat, jotka perustettiin 1900-luvulla ja puuttuvat siksi kyläaineistosta (Harlu, Kanneljärvi, Lahdenpohja, Lavansaari, Lumivaara, Metsäpirtti, Seiskari, Terijoki, Vahviala, Vuoksela, Vuoksenranta ja Äyräpää), tunnistetaan omasta taulukosta `tyokalut/kunnat_1939.tsv`, joka on koottu kuntien maarekistereistä: *Noisniemi, Vuoksela* → Noisniemen kylä, pitäjä Vuoksela. Muille luovutetun Karjalan kylille maarekisterin kirjoitusasu ja kuntatieto tulevat taulukosta `tyokalut/maarekisteri_kylat.tsv`: *Kuusenkanto, Rautu* → Kuusenkanta, *Tulemajoki, Salmi* → Tulema (kyläaineistossa kylällä ei ole pitäjää). Pitäjäketju (esim. *Yrjölä, Messukylä, Tampere*) ja ilman pilkkua kirjoitettu pitäjä (*Teuva Kakkuri*) tunnistetaan.
- Kylä haetaan pitäjän kylistä viidellä tasolla: tarkka nimi, vanha kirjoitusasu (normalisointi kuten Suomen kylät -haussa), nimen alkuosa, 1–2 kirjaimen ero ja sama nimi naapuripitäjässä enintään 15 km päässä. Talon ja kylän järjestyksellä ei ole väliä.
- **Pitäjän kaimakylä:** pitäjän nimi kylänä (*Hovi, Valkeala 2, Valkeala*, *Maisonvaara, Liperin kylä, Liperi*) luetaan pitäjän samannimiseksi kyläksi tai kirkonkyläksi; muu osa voittaa vain tarkalla nimellä tai vanhalla kirjoitusasulla. Pelkkää toistoa (*Orivesi, Orivesi*) tai kieliparia (*Ruotsinpyhtää, Strömfors*) ei tulkita kyläksi.
- **Sumean haun raja:** 1–2 kirjaimen eroon perustuva kylä, joka on yli 20 km päässä pitäjän kirkonkylästä, jää ehdokkaaksi, ja paikka sijoitetaan kirkonkylään tarkistettavaksi (*Maisonvaara, Liperi* ei siirry Martonvaaraan 56 km päähän). Perustelu kertoo sumean osuman kirjainten eron ja etäisyyden. Testitiedostoissa muutokset koskivat 11:tä merkintää.
- **Ristikkäiset nimet:** aineistossa on 27 pitäjäparia, joissa kummankin pitäjän alueella on toisen pitäjän niminen kylä; viidessä tulkinnat ovat 55–468 km erillään (Karkku – Salmi, Nurmijärvi – Valkjärvi, Laitila, Loppi ja Nummi – Salo). Merkinnän lukutavan ratkaisee lääni, läänin lyhenne tai maakunta, sitten pitäjän perässä oleva talon nimi (järjestys pitäjä, kylä, talo), muuten tavallinen järjestys. Paikka jää tarkistettavaksi, ja kortissa on painike *Toinen tulkinta*. Pelkän pitäjän nimen selitys mainitsee samannimisen kylän.
- **Maalaiskunnat:** *mlk, maalaiskunta, maaseurakunta, msrk, landskommun, lk* ja *socken* tulkitaan kaupungin rinnalla olevaksi maalaispitäjäksi, jos sellainen on kyläaineistossa (Helsingin, Porvoon, Viipurin, Kuopion, Mikkelin, Oulun, Sortavalan ja Uudenkaarlepyyn pitäjä): *Viipurin mlk* → Viipurin pitäjä eikä Viipurin kaupunki. Testitiedostoissa muutos koski 145 merkintää 12 922:sta; kylä pysyi kaikissa samana, ja pelkät maalaiskuntamerkinnät siirtyivät kaupungin keskustasta maalaispitäjään.
- **Sumeasti tunnistettu pitäjä vai kylä:** jos pitäjäksi on tulkittu vain kirjaimen verran pitäjän nimestä eroava osa, joka on kuitenkin jonkin kylän tarkka nimi, kylä voittaa, kun lähteen koordinaatit ovat enintään 20 km päässä, merkinnässä on saman kylän toinen nimimuoto tai nimi on vain yhdellä kylällä (*Munkkala, Munkeby* → Munkkala Porvoossa, ei Munsala). Muuten samannimiset kylät ovat ehdokkaina, ja CSV-tiedoston yli 20 km päässä olevat koordinaatit voittavat sumean pitäjän. Tulos jää tarkistettavaksi, ja kortissa on painike *Pitäjä …*.
- **Kaksikieliset merkinnät:** läänin nimiset pitäjät kahdella kielellä (*Viipuri, Viborg*, *Kymi, Kymmene*, *Mikkeli, S:t Michel*) ovat pitäjiä, S:t-nimet tunnistetaan (*S:t Marie* = Maaria), *msrk* on maaseurakunta, GEDCOMin pitäjäkentässä (CITY) voi olla kaksi nimeä (*Porvoo, Borgå*, *Borgå-Porvoo*, *Turku-Åbo*), ja pelkkä pitäjän nimi kahdella kielellä (*Sipoo, Sibbo*) sijoitetaan kirkonkylään eikä samannimiseen kylään. Läänin nimistä pitäjää ei ohiteta, jos vasemmalla oleva sumeasti tunnistettu pitäjä on läänin ulkopuolella tai muut osat ovat sen kyliä (*Simola, Laajakoski, Kymi* → Laajakoski, ei Sippola). Koeaineistossa (1 966 kylää, joilla on suomen- ja ruotsinkielinen nimi) nelijäsenisistä merkinnöistä (*kylä, by, pitäjä, socken*) yksikään ei enää päätynyt väärään pitäjään. Testitiedostoissa (7 443 erilaista merkintää) muutos koski 60 merkintää; esimerkiksi *Munkkala, Munkeby* + pitäjäkenttä *Porvoo, Borgå* oli aiemmin tulkittu Munsalaksi.
- **Maakunta- tai lääniristiriita:** jos tulkinta on yli 30 km merkinnän maakunnan tai läänin ulkopuolella, ohjelma kokeilee, onko pitäjäksi tulkittu osa alueen tai talon nimi (*Viipuri, Karjala*, *Högfors, Mäenpää, Kymi, Viipurin lääni*), suluissa olevaa rinnakkaisnimeä (*Salo (Saloinen), Pohjois-Pohjanmaa*) ja alueen samannimistä kylää (*Valkjärvi, Uusimaa*). Testitiedostoissa korjautui 10 merkintää.
- **Alueen nimi vai samanniminen pitäjä** (Karjala, Lappi): paljas nimi ratkaistaan merkinnän muista osista ja aineistokohtaisesta oletuksesta; ilman näyttöä nimi on alue, eikä paikkaa sijoiteta samannimiseen pitäjään (ks. *Muutokset versiossa 0.18*).
- **Alueiden nimistö ja kylä alueelta:** maakuntien ja läänien osa-alueet ja nimimuodot (Tunturi-Lappi, Karjalankannas, Laatokan Karjala, Karjalan tasavalta …) tunnistetaan alueiksi. Jos merkinnässä on alue mutta ei pitäjää, kylää haetaan alueelta (*Ivalo, Lappi*).
- **Harvaan asutut alueet:** etäisyysrajat kerrotaan kyläaineistosta lasketulla harvuuskertoimella (1–5), joten Lapin, Koillismaan, Kainuun ja Suomenselän pitkät välimatkat eivät estä oikeannimisen kylän löytymistä.
- **Samannimiset pitäjät** (Pyhäjärvi Ol/Ul/Vpl, Koski Tl/Hl, Uusikirkko Tl/Vpl) erotetaan läänin lyhenteellä nimen perässä tai omana osanaan (Ul, Tl, Hl, Vpl, Ml, Kl, Vl, Ol, Ll, Kyl; myös *O.l.* ja *(Ol)*) tai läänin tai maakunnan nimellä (*Pyhäjärvi, Oulun lääni*, *Koski, Varsinais-Suomi*). *Vl* sopii myös Viipurin lääniin (*Uusikirkko Vl*). Ilman lääniä kylä ratkaisee pitäjän (*Metsäkylä, Uusikirkko* → Uusikirkko Vpl). Jos kumpaakaan ei ole, paikka merkitään tarkistettavaksi. Testitiedostoissa muutos koski 14:ää merkintää; esimerkiksi *Kuujärvi, Uusikirkko Vl* oli aiemmin tulkittu Kyyjärveksi.
- **Käänteinen järjestys** (*pitäjä, kylä, talo*): jos pitäjää edeltävistä osista ei löydy kylää, kylää haetaan pitäjän jälkeen olevista osista (*Orivesi, Pehula, Maunula* → Pehula). Jos merkinnässä on kaksi pitäjän nimeä eikä oikeanpuoleisimman pitäjän kylistä löydy mitään, kokeillaan toista pitäjää (*Orivesi Pajukanta Sakkola* → Oriveden Pajukanta). Käänteisessä järjestyksessä hyväksytään vain tarkka nimi tai vanha kirjoitusasu, pitäjän kaimakylä ohitetaan (*Haapasaari, Aspö*), toisiinsa liittyviä pitäjiä (*Kangasala, Orivesi*) ei vaihdeta, ja tulos merkitään aina tarkistettavaksi. Testitiedostoissa (6 346 erilaista merkintää) muutos koski 47 merkintää, jotka olivat aiemmin vain pitäjän tasolla.
- Ehdokkaat pisteytetään tason, kylän olemassaoloajan ja tapahtumavuotta lähimmän pitäjätiedon perusteella. Jos kaksi kylää sopii yhtä hyvin, paikka merkitään tarkistettavaksi.
- Pitäjätason tapahtumat sijoitetaan pitäjän kirkonkylään tai kaupungin keskustaan.
- **Suomen ulkopuoliset paikat** tunnistetaan ennen pitäjän hyväksymistä, jotta esimerkiksi Inkerin *Lempaala* ei sekoitu Hämeen Lempääläksi. Paikka merkitään Suomen ulkopuoliseksi, jos merkinnässä on vieras maa tai Suomen ulkopuolinen alue (Inkeri, Itä-Karjala, Ruotsin läänit ja maakunnat, Yhdysvaltain osavaltiot …), jos pitäjän paikalla on Inkerin pitäjä tai ulkomainen kaupunki (Pietari, Tallinna, Tukholma …) tai jos lähteen koordinaatit ovat yli 40 km päässä lähimmästä maakirjakylästä. Venäjä-merkintäinen paikka hyväksytään, jos pitäjä tunnistetaan tarkasti (luovutettu Karjala, myös nykyiset nimet kuten *Vyborg* ja *Priozersk*). Ruotsi-merkintäinen paikka hyväksytään, jos merkinnässä on Suomen lääni tai maakunta (Ruotsin vallan aika). Suomen ulkopuolinen paikka sijoitetaan Ruotsin pitäjiin ja kyliin, Viabunduksen paikkoihin tai Wikidatan kaupunkeihin (ks. *Muutokset versiossa 0.17*); jos paikkaa ei löydy, sitä ei sijoiteta kartalle. Käyttäjä voi valita *Tulkitse Suomen paikaksi* tai, jos lähteessä on koordinaatit, *Käytä lähteen koordinaatteja*.

**Tarkistus ja paikkasanasto**
- Paikat-välilehdellä jokainen erilainen paikkamerkintä on kerran perusteluineen ja ehdokkaineen.
- Paikan voi hyväksyä, valita ehdokkaista, hakea nimellä koko Suomesta, valita kartalta, jättää pitäjätasolle tai pois kartalta tai tulkita Suomen ulkopuoliseksi merkityn paikan Suomen paikaksi. Kun valittu kylä on toisessa pitäjässä, myös pitäjä vaihtuu.
- **Omat koordinaatit:** paikan voi sijoittaa tarkkaan pisteeseen (talo, Suomen ulkopuolinen paikka) antamalla koordinaatit tai osoittamalla pisteen kartalta. Kelpaavat muodot: WGS84 desimaaliasteina tai asteina, minuutteina ja sekunteina, ETRS-TM35FIN (N ja E) ja YKJ (P ja I). Ohjelma näyttää tulkinnan ja lähimmän maakirjakylän ennen tallennusta. Pisteelle voi antaa selitteen, joka näkyy kartan merkin nimenä ja tallennetuissa tiedostoissa. Pitäjäksi tulee tunnistettu pitäjä, jos piste on sen kylien lähellä (15 km), muuten lähimmän kylän pitäjä (enintään 5 km).
- **Tapahtuman omat koordinaatit:** Henkilöt-välilehdellä yksittäiselle tapahtumalle voi antaa omat koordinaatit tai osoittaa pisteen kartalta, myös tapahtumalle, jolla ei ole lähteessä paikkaa. Ne koskevat vain kyseistä tapahtumaa ja ohittavat paikkamerkinnän tunnistuksen ja valinnat.
- Päätökset tallentuvat paikkasanastoon selaimen muistiin ja ovat voimassa myöhemmin avattavissa tiedostoissa. Sanaston voi tallentaa JSON-tiedostoon ja lukea toisella koneella. Samassa tiedostossa ovat tapahtumien omat koordinaatit.

**Kartta**
- Tapahtumat näkyvät paikkakohtaisina merkkeinä. Värit kertovat tapahtumien lajit, rengas pitäjätason paikan ja oranssi täplä tarkistamattomat ehdotukset. Lähennettäessä kaikki maakirjakylät näkyvät harmaina pisteinä.
- Paikan kortissa ovat paikan tapahtumat sekä kylän tiedot kuten Suomen kylät -haussa: nimimuodot, pitäjät eri aikoina, linkit (mm. Vanhat kartat, Karjalan kartat, pitäjänkartta Astiassa) ja koordinaatit.
- Taustakartat: Esrin maasto-, katu- ja ilmakuvakartta, OpenTopoMap ja Senaatin kartaston aikainen venäläinen topografikartta.
- Henkilön valinta näyttää hänen tapahtumansa ja elämänpolkunsa kartalla.
- **Tiedoston laji ja näkymä:** ohjelma tunnistaa, onko tiedosto esipolvi- vai jälkipolvitiedosto vai laajempi aineisto (kaikki sukulaiset, metsä). Genin raporteissa laji ja juuri näkyvät raportista; GEDCOMissa juuri on tiedoston ensimmäinen henkilö, ja tiedosto on esi- tai jälkipolvitiedosto, jos vähintään 90 % muista henkilöistä on hänen esivanhempiaan tai jälkeläisiään puolisoineen. Suodata-välilehdellä valitaan tiedostokohtaisesti näkymä *Kaikki henkilöt*, *Henkilön esivanhemmat* tai *Henkilön jälkipolvet*; henkilö valitaan nimihaulla tai Henkilöt-välilehden painikkeilla (myös pariskunta lasten näkökulmasta), ja selain muistaa valinnan tiedoston nimen perusteella. Esipolvitiedosto avautuu suoraan juuren esivanhempinäkymään ja jälkipolvitiedosto kantaisän tai -äidin jälkipolvinäkymään.
- **Jälkipolvinäkymä:** valittu henkilö, hänen jälkeläisensä ja (valinnalla) heidän puolisonsa. Jokainen juuren lapsi jälkeläisineen on oma värillinen haaransa (enintään kymmenen väriä, loput haarassa *Muut lapset*); jos juurella on vain yksi lapsi, jako tehdään ensimmäisessä haarautuvassa polvessa. Henkilön tiedoissa ja tallennettavissa tiedostoissa näkyvät sukupolvi ja polveutumisnumero (esim. 1.3.2).
- **Sukuhaarat:** esivanhempinäkymässä esivanhemmat voi jakaa vanhempien (isän ja äidin puoli) tai isovanhempien mukaan (neljä haaraa) ja värittää kartan merkit haaran mukaan. Kartalla voi näyttää vain valitun haaran tapahtumat, ja näkymän ulkopuoliset henkilöt saa näkyviin harmaina. Jos valittu henkilö tai hänen vanhempansa ovat elossa ja piilotettuja, kartalla näytetään esivanhemmista ne, jotka eivät ole elossa; sukuhaarat ja Sosa-numerot lasketaan edelleen valitusta henkilöstä. Henkilön tiedoissa näkyvät sukuhaara ja Sosa-numero, ja ne tallentuvat myös CSV- ja GeoJSON-tiedostoihin.
- Suodatus tapahtumalajin, ajan, paikan tarkkuuden ja lähdetiedoston mukaan.

**Tallennus**
- **Karttakuva (PNG):** kartan näkyvä alue taustakarttoineen ja tapahtumamerkkeineen (myös sukuhaaravärit ja korostetun henkilön elämänpolku). Kuvan alareunassa ovat tapahtumien määrä, voimassa olevat rajaukset, värien selitys, mittakaava ja lähdetiedot. Kartta levitetään tallennuksen ajaksi koko ikkunan levyiseksi. Jos karttapalvelu ei salli kuvan kopiointia, kuva tallennetaan ilman taustakarttaa.
- Kartalla näkyvät tapahtumat CSV- (Excel) ja GeoJSON-muodossa (QGIS), kaikki tapahtumat CSV-muodossa (myös suodatetut ja sijoittamattomat, sarake *näkyy kartalla*), paikkaluettelo tunnistuksineen CSV-muodossa sekä paikkasanasto JSON-muodossa.
- Tapahtumatiedostoissa ovat henkilön nimi, tunniste (GEDCOMin tunnus, Genin GEDCOMissa profiilin numero; Genin raportissa tiedoston juokseva numero) ja elinvuodet, tapahtuma, paikka lähteessä, kylä, pitäjä, koordinaatit (WGS84 ja ETRS-TM35FIN), sijainnin tarkkuus (*kylä*, *pitäjä* ja sijoitustapa, *lähteen koordinaatit*, *omat koordinaatit* tai *tapahtuman omat koordinaatit*) ja sijainnin selite. Ohjelman CSV-tiedoston voi avata uudelleen; henkilöt yhdistetään tunnisteen perusteella.

## Kansion sisältö

| Tiedosto | Sisältö |
|---|---|
| `sukukartta.html` | Ohjelma. Aineisto, ohjelmakoodi ja karttakirjasto ovat tiedoston sisällä. |
| `index.html` | Sama ohjelma GitHub Pagesia varten |
| `aineisto/` | Kansallisarkiston kyläaineisto *Suomen kylät 1540–1940* (CSV), josta ohjelma rakennetaan, ja sen lähdetiedot |
| `aineisto/ruotsi.json` | Ruotsin pitäjät ja kaupungit (Lantmäteriet) ja kylät (Riksarkivet, TORA) tiivistettyinä; tehty skriptillä `tyokalut/ruotsi_aineisto.py` |
| `aineisto/viabundus.json` | Viabundus 2.1:n paikat (Pohjois-Eurooppa 1350–1650) ilman Suomea ja Ahvenanmaata, nykyisine maakoodeineen; tehty skriptillä `tyokalut/viabundus_aineisto.py` |
| `aineisto/kaupungit.json` | Itämeren alueen kaupungit, joita Viabundus ei kata, ja Inkerin pitäjät (Wikidata) |
| `aineisto/Viipurin_laanin_maarekisterit_kylat.tsv`, `…_niteet.tsv` | Viipurin läänin luovutettujen kuntien rekisterikylät maarekisterien sisällysluetteloista luettuina (148 nidettä, 46 kuntaa, 1 174 kylää) ja yhdistettyinä kyläaineistoon. Taulukoiden `tyokalut/kunnat_1939.tsv` ja `tyokalut/maarekisteri_kylat.tsv` lähdeaineisto; ohjelma ei lue näitä tiedostoja. |
| `tyokalut/build.py` | Rakennusskripti, joka tekee ohjelman kyläaineistosta ja pohjasta |
| `tyokalut/ruotsi_aineisto.py` | Tekee tiedoston `aineisto/ruotsi.json` Lantmäteriet'n pitäjärajoista (GeoJSON) ja TORAn kylistä (CSV). Vaatii shapely-kirjaston. |
| `tyokalut/viabundus_aineisto.py` | Tekee tiedoston `aineisto/viabundus.json` Viabunduksen CSV-tiedostoista (nodes.csv, alternativenames.csv). Vaatii reverse_geocoder-kirjaston. |
| `tyokalut/pitajanimet.py` | Kyläaineiston pitäjämerkintöjen pilkkominen hakuavaimiksi (kappelit, genetiivit) |
| `tyokalut/logiikka.js` | Jäsentimet, elossa olevien arviointi ja paikantunnistus (toimii myös Node.js:ssä) |
| `tyokalut/pohja.html` | Käyttöliittymä |
| `tyokalut/pitajat_alias.tsv` | Pitäjien ja kaupunkien rinnakkaisnimet (täydennettävissä) |
| `tyokalut/kaupungit.tsv` | Kaupunkien keskipisteet |
| `tyokalut/kunnat_1939.tsv` | Luovutetun alueen 1900-luvulla perustetut kunnat ja niiden kylät kyläaineiston tunnisteina (täydennettävissä) |
| `tyokalut/maarekisteri_kylat.tsv` | Luovutetun Karjalan muiden kylien kirjoitusasut ja kuntatiedot maarekisterin mukaan (täydennettävissä) |
| `tyokalut/pitajankartasto_astia.tsv` | Pitäjänkartaston karttaluettelo (sama kuin Suomen kylät -haussa) |
| `tyokalut/lib/` | Leaflet 1.9.4 -karttakirjasto ja sen lisenssi |
| `tyokalut/lib/pdfjs/` | pdf.js 6.5.438 (Mozilla) PDF-tiedostojen lukemiseen ja sen lisenssi |
| `testit/` | Testit ja vertailutyökalut. Selaintestit (Playwright): `aja_kaikki.py` (ajaa kaikki), `selaintesti.py`, `selaintesti2.py`, `selaintesti3.py`, `selaintesti_pdf.py`, `selaintesti_csv.py`, `selaintesti_koord.py`, `selaintesti_tapkoord.py`, `selaintesti_kuva.py`, `selaintesti_ulko.py` ja yhteinen `apu.py`. Node.js: `testaa.js` (tunnistuksen yhteenveto), `vertaa_tunnistus.js` (kahden logiikkaversion vertailu), `vertaa.js` (kahden tiedoston sukulaisuussuhteiden vertailu), `uskottavuus.js` (luetun aineiston uskottavuustarkistus), `pdf_node.js` (PDF:n luku Node.js:llä) ja `testaa_alueet.js` (alueiden ja samannimisten pitäjien tunnistuksen testi, lukee aineiston valmiista ohjelmasta). Kansiossa ei ole aineistoa. |
| `poimi_paikat.py` | Poimii SQLite-tietokannasta pelkät paikkamerkinnät (ei henkilötietoja) tunnistuksen testaamista varten |
| `LICENSE` | Ohjelman lisenssi (MIT) |

## Ohjelman rakentaminen

Kyläaineisto luetaan tiedostosta `aineisto/Suomen_kylat_v1.csv`. Aja projektikansiossa:

```
python tyokalut/build.py
```

tai anna CSV-tiedoston polku: `python tyokalut/build.py polku/Suomen_kylat_v2.csv`. Skripti vaatii vain Pythonin (3.8 tai uudempi) vakiokirjaston ja kirjoittaa tiedostot `sukukartta.html` ja `index.html`. Käyttöliittymää muutetaan tiedostossa `tyokalut/pohja.html` ja tunnistusta tiedostossa `tyokalut/logiikka.js`.

Jos kansio `tyokalut/lib/pdfjs` puuttuu, ohjelma rakennetaan ilman PDF-tukea.

Suomen ulkopuolisten paikkojen aineistot luetaan valmiista tiedostoista `aineisto/ruotsi.json`, `aineisto/viabundus.json` ja `aineisto/kaupungit.json`. Jos jokin niistä puuttuu, ohjelma rakennetaan ilman sitä. Ruotsin ja Viabunduksen aineiston voi tehdä uudelleen lähdetiedostoista (lataa ne Zenodosta, ks. `aineisto/README.md`):

```
python tyokalut/ruotsi_aineisto.py socken-lantmateriet.geojson Basic_settlement_unit_v1.0.csv aineisto/ruotsi.json
python tyokalut/viabundus_aineisto.py nodes.csv alternativenames.csv aineisto/viabundus.json
```

Skriptit tarvitsevat kirjastot shapely ja reverse_geocoder (`pip install shapely reverse_geocoder`).

## Testaus

Repositoriossa ei ole testiaineistoa. Oikeita sukututkimustiedostoja ei julkaista tietosuojan vuoksi, eikä keksitty aineisto kata niitä tilanteita, joita oikeissa tiedostoissa tulee vastaan. Testit ajetaan siksi omilla tiedostoilla: GEDCOM-viennillä, Genin esivanhempi- ja jälkipolviraporteilla (PDF ja teksti) ja CSV-taulukoilla, tai itse tehdyillä koetiedostoilla. Mitä monipuolisempi aineisto, sitä useampi vaihe ajetaan.

Testit valitsevat kohteensa (paikan, henkilön, kylän) avatusta aineistosta eivätkä oleta tiettyjä nimiä. Jokainen tarkistus tulostaa rivin `OK` tai `VIRHE`. Jos aineistossa ei ole vaiheeseen sopivaa kohdetta, vaihe ohitetaan ja siitä tulostuu `OHITETTU`. Paluuarvo on 1, jos jokin tarkistus epäonnistui.

**Selaintestit** avaavat valmiin `sukukartta.html`-tiedoston selaimessa ja käyttävät ohjelmaa kuten käyttäjä. Ne tarvitsevat Pythonin Playwright-kirjaston (`pip install playwright`) ja Chromen tai Playwrightin oman Chromiumin (`playwright install chromium`). Aja ne projektikansiossa sen jälkeen, kun ohjelma on rakennettu:

```
python testit/aja_kaikki.py omat/suku.ged omat/esivanhemmat.pdf omat/esivanhemmat.txt omat/taulukko.csv --esi omat/esivanhemmat.pdf --jalki omat/jalkipolvet.pdf
```

| Testi | Mitä tarkistaa | Tiedostot |
|---|---|---|
| `selaintesti.py` | Yleinen läpikäynti: ehdotuksen hyväksyminen, kylähaku, henkilön tiedot, merkin kortti, aikasuodatus, tallennukset (CSV, GeoJSON, paikkaluettelo, sanasto) | mitkä tahansa |
| `selaintesti2.py` | Kylän valinta kartalta, Vain pitäjä, Ei kartalle, Palauta, tiedoston piilotus ja poisto, sanaston pysyvyys | mitkä tahansa; poistoon vähintään kaksi |
| `selaintesti3.py` | Tiedoston lajin tunnistus, näkymät ja sukuhaarat | esipolvitiedosto ja halutessa jälkipolvitiedosto |
| `selaintesti_pdf.py` | Genin raporttien luku; PDF- ja tekstiversion vertailu | Genin raportit, mieluiten sama raportti PDF:nä ja tekstinä |
| `selaintesti_csv.py` | CSV:n luku, Käytä lähteen koordinaatteja, oman viennin avaaminen uudelleen, Kylä- ja Pitäjä-sarakkeet | yksi CSV-taulukko |
| `selaintesti_koord.py` | Kylä toisesta pitäjästä, omat koordinaatit neljässä muodossa, piste kartalta, sijaintitiedot tallennetuissa tiedostoissa | mikä tahansa yksi tiedosto |
| `selaintesti_tapkoord.py` | Tapahtuman omat koordinaatit: anto, muutos ja poisto, paikaton tapahtuma, piste kartalta, pysyvyys uudelleen avattaessa ja sanastotiedostossa; testin oma keksitty sukutiedosto. Ajetaan erikseen: `python testit/selaintesti_tapkoord.py` | ei tarvita |
| `selaintesti_kuva.py` | Karttakuvan tallennus (PNG); kuvat pitää katsoa itse | mikä tahansa; `--ilman-verkkoa`, jos karttapalveluihin ei ole yhteyttä |
| `selaintesti_ulko.py` | Suomen ulkopuolisten paikkojen tunnistus testin omalla keksityllä raportilla | ei tarvita |

Kuvakaappaukset ja tallennetut tiedostot menevät väliaikaiskansion alikansioon `sk_kuvat` tai ympäristömuuttujan `KUVAT` osoittamaan kansioon. Muuttuja `CHROME` voi osoittaa käytettävään selaimeen. Testit eivät näe taustakarttojen sisältöä, joten karttojen ulkoasu on tarkistettava itse.

**Node.js-työkalut** käyttävät samaa `tyokalut/logiikka.js`-tiedostoa kuin ohjelma. `python tyokalut/build.py --testidata` kirjoittaa niitä varten kyläaineiston tiedostoon `testit/aineisto.json`.

- `node testit/testaa.js tiedosto.ged raportti.pdf taulukko.csv --paikat tulos.tsv` tulostaa tunnistuksen yhteenvedon ja kirjoittaa paikkakohtaiset tulokset. Työkalu ei arvioi, onko tunnistus oikein: käy tulostiedosto läpi itse.
- `node testit/vertaa_tunnistus.js vanha/logiikka.js tiedostot… [--tsv muutokset.tsv]` listaa paikkamerkinnät, joiden tunnistus muuttuu, kun `tyokalut/logiikka.js` korvaa vanhan version. Tämä on tärkein tarkistus aina, kun tunnistusta muutetaan: ota edellinen versio talteen (esim. `git show HEAD:tyokalut/logiikka.js > vanha_logiikka.js`) ja katso, että muutokset ovat tarkoitettuja.
- `node testit/vertaa.js A B [--tarkat]` vertaa kahden tiedoston henkilöitä, vanhempi–lapsi- ja puolisosuhteita sekä syntymä- ja kuolinaikoja ja -paikkoja (esim. GEDCOM-vienti ja saman suvun Genin raportti tai raportin PDF- ja tekstiversio).
- `node testit/uskottavuus.js tiedosto…` etsii luetusta aineistosta epäuskottavia kohtia (kahdesti syntyneet, roolien ja sukupolvien ristiriidat, epätodennäköiset iät).

- `node testit/testaa_alueet.js` tarkistaa alueiden ja samannimisten pitäjien tunnistuksen (Karjala, Lappi, osa-alueet, kylä alueelta, harvaan asutut alueet, Petsamo, Kuolajärvi, Muonionniska). Testi lukee aineiston valmiista `sukukartta.html`-tiedostosta, ja sen merkinnät ovat kyläaineiston paikannimiä, joten omia tiedostoja ei tarvita.
- `python3 poimi_paikat.py kanta.db` poimii SQLite-tietokannasta (esim. Genistä koottu sukutietokanta) pelkät erilaiset paikkamerkinnät, niiden lukumäärät ja vuosivälit tiedostoon `kanta_paikat.tsv`. Tiedostossa ei ole henkilötietoja, joten sillä voi testata tunnistusta laajalla aineistolla.

PDF-tiedostojen lukemiseen Node.js:ssä tarvitaan `npm install pdfjs-dist` tai ympäristömuuttuja `PDFJS_DIST`, joka osoittaa pdfjs-dist-pakettiin. Selaimessa PDF luetaan ohjelmaan upotetulla kirjastolla.

## Tunnistuksen tarkkuus

Testitiedostoilla (Genin GEDCOM, 250 henkilöä, 693 tapahtumaa; sama suku Genin esivanhempiraporttina, 227 henkilöä; Genin jälkipolviraportti 6 sukupolvesta, 185 henkilöä, kylään sijoittui 96 % kylätason merkinnöistä):

| | GEDCOM | Esivanhempiraportti |
|---|---:|---:|
| Kylätason merkinnöistä kylään sijoittui | 88 % | 87 % |
| Kaikista tapahtumista: kylä varma (tarkka nimi tai vanha kirjoitusasu) | 40 % | 58 % |
| tarkistettava ehdotus | 8 % | 11 % |
| vain pitäjä tiedossa tai kylää ei löytynyt | 41 % | 25 % |
| ei paikkatietoa | 11 % | 6 % |

Kylään sijoittumatta jääneet merkinnät ovat enimmäkseen taloja tai torppia (esim. Teuvalta aineistossa on vain 7 kylää). Keinotekoisella 6 000 paikan aineistolla, jossa oikea kylä tiedettiin, 96 % tunnistuksista oli oikein; väärin tunnistetuista 92 % oli merkitty tarkistettaviksi, ja varmoiksi merkityistä väärin oli 0,2 %. 30 000 henkilön GEDCOM-tiedosto käsitellään selaimessa noin neljässä sekunnissa.

## Tunnetut rajoitukset

- Kyläaineistossa ovat maakirjakylät, eivät talot eivätkä torpat. Talo sijoittuu kylänsä kohdalle tai, jos kylää ei ole merkinnässä, pitäjän kirkonkylään. Talon voi liittää kylään paikkasanastossa tai sijoittaa omiin koordinaatteihinsa.
- Luovutetun alueen 1900-luvun kuntien kylätaulukossa on 112 kylää kahdessatoista kunnassa. Harlun Airinniemeä ei ole kyläaineistossa, ja Metsäpirtin Paloniemi on siellä ilman koordinaatteja. Useimmat Harlun rekisterikylät ovat kyläaineistossa Sortavalan maalaiskunnan kyliä, ja kylän piste voi olla Harlun kunnan ulkopuolella. Petsamon sekä Sallan ja Kuusamon luovutettujen osien kylät liitetään pitäjäänsä sijainnin perusteella (0.18), ei maarekisterin mukaan.
- Maarekisterin kirjoitusasu tai kuntatieto on lisätty 85 muulle luovutetun Karjalan kylälle. Mukana ovat vain kylät, jotka yhdistyvät kyläaineistoon yksiselitteisesti; samannimisten kylien joukosta valintaa ei ole tehty. Kolmeatoista rekisterikylää ei löydy kyläaineistosta (mm. Mantsila ja Työnpää Salmissa, Ulmanlahti Suistamolla, Vaaksaus Suojärvellä). Terijoen niteissä ei ole sisällysluetteloa, joten Terijoen neljä kylää ovat Digihakemiston nidekuvausten mukaiset.
- Kansallisarkiston mukaan aineiston versio 1 on keskeneräinen. 768 kylältä puuttuvat koordinaatit; niiden tapahtumat näytetään pitäjän kohdalla.
- **Alueet ja kaimat:** alueiden rajat ovat karkeita suorakaiteita, joten rajaseudulla alueelta haettu kylä tai alueen tarkistus voi osua naapurialueelle (tulos on aina tarkistettava). Paljas *Lappi* tai *Karjala* ilman muuta tietoa jää sijoittamatta, ellei aineisto osoita nimeä pitäjäksi; samoin toistettu nimi (*Lappi, Lappi*), koska toisto poistetaan ennen tunnistusta. Alueelta haettu kylä voi olla väärä, jos merkinnän osa on talon nimi, joka sattuu olemaan alueen ainoan samannimisen kylän nimi (*Vainio, Lappi* → Vainio Kemissä).
- **Harvuuskerroin** laajentaa hakua myös Suomenselällä ja Pohjois-Savon ja Pohjois-Karjalan harvaan asutuilla seuduilla (*Kinnula, Viitasaari*, *Sulkavanjärvi, Kiuruvesi*). Laajennetulla rajalla löydetty kylä on aina tarkistettava.
- PDF-tiedostoista luetaan Genin esivanhempi- ja jälkipolviraportit. Muiden ohjelmien PDF-raportteja ja HisKi-hakujen tuloksia ei vielä tueta.
- Genin raporteissa on vain syntymä, kuolema ja (jälkipolviraportissa) vihkiminen. Kasteet, hautaukset ja kaikki paikan osat saa vain GEDCOM-viennistä. Jälkipolviraportista kannattaa käyttää PDF-versiota.
- Sama henkilö eri tiedostoissa näkyy kahtena henkilönä (tiedostoja ei yhdistetä).
- **Tapahtuman omat koordinaatit** on sidottu tapahtuman sisältöön. Jos tapahtuman vuosi tai paikkamerkintä taikka henkilön nimi tai elinvuodet muuttuvat lähteessä, koordinaatit eivät enää löydä tapahtumaa, ja ne pitää antaa uudelleen. Jos tiedostossa on kaksi sisällöltään samaa tapahtumaa (samannimiset henkilöt ilman vuosia ja vanhempia), ne erotetaan järjestyksen perusteella, ja järjestys voi muuttua, kun tiedosto viedään lähdeohjelmasta uudelleen.
- **Suomen ulkopuoliset paikat:** Ruotsin kylät ovat 1630–1655 karttojen kyliä, ja kartat kattavat lähinnä Etelä- ja Keski-Ruotsin. Pohjois-Ruotsin ja Norjan paikat sijoittuvat yleensä vain pitäjään tai kaupunkiin. Muissa maissa paikka löytyy, jos se on Viabunduksessa (kaupungit, kylät ja tullipaikat 1350–1650) tai Wikidatan kaupunkien joukossa. Inkerin pitäjistä puuttuvat Venjoki, Inkere ja Väärnoja; Soikkolan sijainti on likimääräinen.
- **Tietosuoja:** älä vie repositorioon omia sukutiedostojasi (`.ged`, `.txt`, `.pdf`). Tiedosto `.gitignore` estää niiden lisäämisen gitillä, mutta ei GitHubin selainlatauksessa.

## Lähteet ja lisenssit

- **Ohjelma:** © 2026 Jari Aro. MIT-lisenssi (`LICENSE`). Lisenssi koskee ohjelmakoodia; aineistoilla ja kirjastoilla on omat lisenssinsä alla.
- **Kyläaineisto:** Kansallisarkisto, *Suomen kylät 1540–1940*, versio 1 (20.12.2023). CC BY 4.0. https://doi.org/10.5281/zenodo.10408884 (`aineisto/`, mukana myös valmiissa ohjelmassa)
- **Paikannimet:** Maanmittauslaitoksen nimistöaineisto 2023_01, CC BY 4.0 (osana kyläaineistoa).
- **Ruotsin pitäjät:** Lantmäteriet, *Geoshapes för socknar i Sverige*, v1.2. CC0 1.0. https://doi.org/10.5281/zenodo.15021532
- **Ruotsin kylät:** Riksarkivet (Karsvall, O. ym.), *Nationalutgåva av de äldre geometriska kartorna 1630–1655*, Basic_settlement_unit v1.0 (TORA). CC BY 4.0. https://doi.org/10.5281/zenodo.15121019
- **Muiden maiden paikat:** Holterman, B. ym., *Viabundus. Map of premodern European transport and mobility*, versio 2.1. CC BY 4.0. https://zenodo.org/records/25012263
- **Kaupungit ja Inkerin pitäjät:** Wikidata, haettu 19.12.2026. CC0 1.0.
- **Pitäjänkartaston luettelo:** Kansallisarkiston Astia-palvelu (haettu 26.11.2026).
- **Luovutetun Karjalan kylien kunnat ja kirjoitusasut** (`tyokalut/kunnat_1939.tsv`, `tyokalut/maarekisteri_kylat.tsv`): Kansallisarkisto, Viipurin läänin maanmittauskonttorin maanmittausarkisto, *Maarekisterit* (148 nidettä; https://digihakemisto.net/aineisto/773557464). Rekisterikylät on luettu niteiden sisällysluetteloista rekisterin kuvista 10.12.2026 ja koottu taulukoihin `aineisto/Viipurin_laanin_maarekisterit_*.tsv`; Terijoen kylät ovat Digihakemiston nidekuvausten mukaiset. Kylät on yhdistetty kyläaineistoon nimen ja sijainnin perusteella.
- **Taustakartat:** Esri, OpenTopoMap (CC BY-SA), © OpenStreetMapin tekijät (ODbL); venäläiset topografiset kartat © Maanmittauslaitos, jakelu CSC Paituli (CC BY 4.0).
- **Linkit:** Vanhat kartat (vanhatkartat.fi), Karjalan kartat (Maanmittauslaitos); kartat eivät sisälly ohjelmaan.
- **Karttakirjasto:** Leaflet 1.9.4, BSD 2-Clause -lisenssi (`tyokalut/lib/LEAFLET_LICENSE.txt`).
- **PDF-kirjasto:** pdf.js 6.5.438 (Mozilla), Apache License 2.0 (`tyokalut/lib/pdfjs/LICENSE.txt`).

## Tekijä

Jari Aro  
jari.t.aro (at) gmail.com
