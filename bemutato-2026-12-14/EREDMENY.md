# RETROHUB bemutató játékok — 2026-12-14

Három platform, három eltérő műfaj, mindegyik a RETROHUB saját
generálási körével készült Node-ban (`generate()` + `chatFn`), valódi
külső modellel: Pollinations (`gen.pollinations.ai`,
`custom.pollinations` connector, kért modell `openai`, válaszoló
modell a szolgáltató szerint minden hívásnál
`gpt-5.4-nano-2026-03-17`). Muse csak a promptokat írta és a
vezetékeket kötötte be (`generate.js`, `pollinations-bridge.py`);
játékot nem írt és nem igazított kézzel. A modell sablont és
opciókat választott, a RETROHUB fordítója készítette a játékfájlt.
Ez sablonparaméterezés, nem szabad kódírás — a motorok a korábban
elkészült, bizonyított vázak.

Képernyőképek: ZEsarUX 13.0 (ZX81 16K / Spectrum 48K,
`zesarux-kepek.py`), tvcsim (`tvc-kepek.py`). Mindhárom játéknál
betöltőkép, címképernyő, beállításképernyő és játékmenet készült.

## ZX81 — NEBULO GUARD: 2P GALAGA

- Prompt lényege: gazdag gépi kódú Galaga két játékossal, bónusz
  hullámmal, hulló érmékkel, hullámok közti bolttal, lecsapó
  hullámmintával, betöltőképpel, csillagos háttérrel, nagy
  sprite-okkal és beállításképernyővel (`zx81/prompt.txt`).
- Modell: 1 kör, HTTP 200, 5,33 s. Választás: `galaga_mc`,
  options: twoPlayer, bonusLevel, coins, shop,
  wavePattern:"dive", loadingScreen, background, settings,
  bigSprites — minden kért funkció bekapcsolva
  (`zx81/modell-valasz-1.txt`).
- Fájl: `zx81/RETROHUB-BEMUTATO-ZX81.p` 5786 bájt (gépi kód
  4841 bájt). Képek: `zx81/kepernyo-1..4-*.png`; a játékképen két
  nagy hajó, idegenalakzat, hulló érme, PONT:010.
- Őszinte korlátok: a modell a difficulty:4 / speed:6 értékeket az
  options belsejébe tette, ezeket a fordító nem vette át (a
  beállításképernyő alapértéke sebesség 5, nehézség 2); a
  ghostSpeed paraméter Galagánál értelmetlen. A lecsapó idegen
  gyorsan eltalálta az egyik hajót (ELET:2 a képen), a PENZ sor
  a találatüzenet után nem látszik a játékképen. ZX81-en a két
  játékos billentyűi a hardver miatt csak felváltva olvashatók,
  egyszerre nyomva nem.

## Spectrum — NEON-VOID: Űrállomás FPS

- Prompt lényege: gépi kódú első személyű FPS elhagyott
  űrállomáson, változatos falakkal, lövő idegenekkel, látható
  fegyverrel, fegyverváltással, felvehető tárgyakkal,
  küldetéscéllal, betöltőképpel, csillagos háttérrel és
  beállításképernyővel (`spectrum/prompt.txt`).
- Modell: 1 kör, HTTP 200, 5,62 s. Választás: `fps_mc`, time:90,
  difficulty:4, speed:3, options: loadingScreen, settings,
  background, wallVariety, aliens, handWeapon, weaponSwitch:3,
  pickups, goal:"Kijutás az elhagyott űrállomás folyosóiról!" —
  minden kért funkció bekapcsolva (`spectrum/modell-valasz-1.txt`).
- Fájl: `spectrum/RETROHUB-BEMUTATO-SPECTRUM.tap` 8421 bájt
  (gépi kód 8310 bájt, ORG 32768). Képek:
  `spectrum/kepernyo-1..4-*.png`; a játékképen sugárvetett
  színes falak, csillagos ég, kézi fegyver, FEGY:SORETES
  (fegyverváltás után), LELOTTED!, PONT:035.
- Őszinte korlátok: a sötét hangulat ellenére zöld border (4),
  piros padló és élénk falak születtek; a cél szövegét a
  címképernyő levágja („CEL: KIJUTAS AZ ELHAGYOTT UR"); a
  beállításképernyő alapértéke sebesség 5 / nehézség 2, nem a
  modell speed:3 / difficulty:4 értéke. A weaponSwitch:3
  számként érkezett, a fordító kapcsolóként értette.

## TVC — ARCHEL CITY-BUILDERS

- Prompt lényege (1. kísérlet): gazdag telepes/városépítő
  stratégia erőforrásokkal, modern korral, győzelmi céllal,
  betöltőképpel, háttérrel, beállításképernyővel, animált
  sprite-okkal. A modell ezt elrontotta: `szovegszerkeszto`
  sablont választott üres options-szal (4,78 s) — a nyers válasz
  és a fájlok megőrizve: `tvc/kiserlet-1/`.
- Egyetlen megengedett újrapróbálkozás, finomított prompttal
  (`tvc/prompt-kiserlet2.txt`: „Settlers-típusú telepes építő
  JÁTÉK, nem szövegszerkesztő… az options ne legyen üres!”):
  1 kör, HTTP 200, 4,74 s. Választás: `settlers`, time:420,
  difficulty:3, options: resources, modern,
  goal:{text:"ELKÉSZÜL A VÁROS!", buildings:8, soldiers:6,
  money:200, energy:50}, instructions, loadingScreen,
  background:"checker", settings, sprites
  (`tvc/modell-valasz-1.txt`).
- Fájlok: `tvc/RETROHUB-BEMUTATO-TVC.cas` 5303 bájt (gépi kód
  5139 bájt), `tvc/RETROHUB-BEMUTATO-TVC.wav` 1 349 042 bájt
  valódi géphez. Képek: `tvc/kepernyo-1..4-*.png`; a játékképen
  sakktábla-háttér, fák/sziklák, épületek, FA/KO/FEGY/KAT/E
  erőforrás-sor (E:05 az erőmű után), célsor alul.
- Őszinte korlátok: az első kísérlet teljes mellényúlás volt,
  csak a finomított prompt hozta a kért műfajt. Az instructions
  opció settlersnél nem értelmezett, a colours objektum az
  options belsejében nem érvényesült (alap paletta látszik).
  A címképernyő irányítássora levágódik („7 ERO”), a
  betöltőkép egyik hajóikonja nem látszik, a cél (8 épület,
  6 katona, 200 pénz, 50 energia) a 420 másodperces keretben
  igen ambiciózus.

## Közös korlátok

- A modell egyik platformon sem írt szabad kódot: a RETROHUB
  rendszerpromptja sablonválasztást preferál, és mindhárom
  válasz sablon-JSON volt. A „bemutató” tehát a RETROHUB
  opciórendszerét és fordítóját mutatja, nem a modell
  kódíró képességét.
- A hívások Node-ban, connectoros kulccsal bekötött chatFn-nel
  történtek, nem a RETROHUB.html böngészős felületén és nem
  kulcs nélküli Pollinations preset-úton; az a bizonyítás
  továbbra is hátravan.
- Valódi hardveren egyik sem tesztelt (ZEsarUX/tvcsim
  bizonyíték van), hangot nem hallgattunk (emulátor némítva,
  tvcsim hang nélkül).
- A bonusLevel/shop (ZX81), a pickups/goal teljesítése
  (Spectrum) és a barbár támadás/győzelem (TVC) végigjátszva
  nem bizonyított, csak a bekapcsolt opció és a játékmenet
  kezdete látszik a képeken.
