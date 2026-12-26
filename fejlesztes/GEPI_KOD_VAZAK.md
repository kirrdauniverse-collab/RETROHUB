# Gépi kódú játékvázak (v9.4.18)

Sanyi szabálya (2026-12-14): a BASIC vázak megmaradnak, de
minden fő műfajhoz gépi kódú változat is kell, visszamenőleg
ZX81-re és Spectrumra is, és a jövőben a magasabb platformokra
is így. A kisebb gépekre elkészült vázakat mindig át kell hozni
a nagyobbakra: felfelé építkezünk, a régebbi forrás
újrahasználásával (közös motor, paraméterek, műfajlogika),
a nagyobb gép képességeivel bővítve (szín, hang, nagyobb pálya).

## Felfelé portolási szabály

1. Új platform generátora a kisebb gép vázkészletéből indul:
   minden ottani műfaj legalább gépi kódú vázként megjelenik.
2. A közös rutinok (címképernyő, HUD, billentyű, időzítő,
   win/lose, véletlen) forrásból portolódnak, nem nulláról íródnak.
3. BASIC váz csak kiegészítés lehet, nem helyettesíti a gépi kódot
   akció/arcade/3D/stratégia műfajban.
4. A modell választhat: `{"template":"pacman","engine":"mc"}`
   gépi kódot, `"engine":"basic"` BASIC-et ad; a `_mc` utótag
   közvetlenül is kérhető. A rendszerprompt a gépi kódot
   részesíti előnyben akciókérésnél.

## ZX81: 12 BASIC + 13 új gépi kódú (összesen 25 váz)

Gépi kód (mc-zx81.js, ORG 16514, .p): pacman_mc, platform_mc,
galaga_mc, autos_mc, kaland_mc, fps_mc (karakteres raycast),
strategia_mc (OpenTTD/Settlers építés+gazdaság), puzzle_mc
(sokoban), snake_mc, breakout_mc, donkey_mc, vonatos_mc,
repulos_mc. A labirintus már korábban is gépi kód volt, így
14 gépi kódú és 11 BASIC váz van.
Csak BASIC maradt: gyujtogetos, pattogo, grafikus_kaland
(a kaland_mc grafikus, tehát műfajban lefedett), és a fenti
műfajok BASIC párjai.
Bizonyíték: mind a 13 új váz ZEsarUX ZX81 16K-ban futott,
képernyőképek `screenshots/mc81-<nev>-game.png`, .p fájlok
ugyanott. Teszt: `fejlesztes/v9/teszt-mc-zx81.js`.

## Spectrum: 61 BASIC + 22 gépi kódú (összesen 83 váz)

Gépi kód (mc-zxspec.js, .tap, szín+beeper): `gyujtogetos_mc`,
labirintus_mc, platform_mc, galaga_mc, pacman_mc, fps_mc
(oszloponkénti raycast), thirdperson_mc, openttd_mc,
settlers_mc, kaland_mc, autos_mc, sokoban_mc, snake_mc,
donkey_mc, breakout_mc, dungeon_mc, rpg_mc, vonatos_mc,
repulos_mc, valamint `naptar_mc`, `szovegszerkeszto_mc` és
`szamologep_mc` hasznos alkalmazások. A 22 váz 19 játékot és
3 alkalmazást fed le. `memory:16` esetén ORG 24576/BUF 32000,
48K-ban ORG 32768/BUF 45056; mindkét térkép lefordítható.
A `gyujtogetos_mc` a ZX81 csillaggyűjtő váz felfelé portolt
változata, életekkel, idővel, BEEP-pel és win/lose/R körrel.
Bizonyíték: a régi 48K képek mellett a új 16K győzelmi,
vesztési és újraindítási képek `screenshots/spec-workflow-*`.
Mind a 22 váz Node-ban két paraméterezéssel és mindkét
memóriatérképpel fordult. Tesztek:
`fejlesztes/v9/teszt-mc-zxspec.js` és
`fejlesztes/v9/teszt-zxspec-workflow.js`.

## Commodore 16 / Plus/4: 22 gépi kódú váz

A közös `c16gen.js` modul 19 játékot és 3 hasznos appot tartalmaz;
BASIC váz nincs. A C16 16K profil `$100D–$3FFF`, a Plus/4 profil a
ROM/banking miatt a biztonságos `$100D–$7FFF` alsó RAM-ablakot használja;
nem állítjuk a teljes 64K lineáris kócterületét. A PRG betöltési címe
`$1001`, a BASIC stub `10 SYS4109`.

Az új `gyujtogetos_mc` a Spectrum gyűjtős logikájának portolt
paraméterezett változata: C16-on egy pálya és legfeljebb egy ellenfél,
Plus/4-en 1–5 pálya és legfeljebb két ellenfél. A kötelező csillagok
flood filllel ellenőrzötten elérhetők; a Plus/4 extra 4 csillag bónusz.
Részletek és a bizonyítékok korlátai:
[C16_GENERALAS.md](C16_GENERALAS.md).

## Sebesség BASIC vs gépi kód

- Gépi kód: képkocka-szinkron főciklus (ZX81 wait_frame /
  Spectrum HALT), 50 Hz-es időzítés, mozgás ütemezett
  cooldownnal, a teljes képernyő- és logikafrissítés egy
  képkockán belül kész.
- BASIC: interpreter soronként, PRINT AT frissítésekkel és
  PAUSE ütemezéssel; a vázak játszhatók, de a frissítés
  nagyságrenddel lassabb, a mozgás darabosabb.
- Méret példák: ZX81 pacman BASIC 6433 bájt/191 sor,
  gépi kód 3922 bájt (2977 mc); platform 6564/203 vs
  3432 (2487 mc). Spectrum fps BASIC 4099/87 vs 3722
  (3611 mc); settlers 4827/105 vs 4114 (4003 mc).
  A gépi kódú .p/.tap tehát jellemzően kisebb vagy hasonló,
  miközben teljes sebességű.

## Korlátok

- Karaktercellás grafika (ZX81 karakterkód, Spectrum 8x8
  csempe+attribútum), nem pixelpontos sprite.
- Ellenfél-AI mohó lépésválasztás, nem útvonalkeresés.
- Valódi hardveren nem tesztelt; Spectrumon 10 váz csak
  Node-fordítással ellenőrzött, 8 emulátorban is.
- A RETROHUB.html böngészőben ebben a körben nem futott;
  a beágyazott modulok bájtra azonosak a forrásokkal, mind
  a 22 scriptblokk szintaxisa rendben, a regisztráció
  Node-ban böngésző-szimulációval bizonyított (25/78 váz).

## Commodore 64: 22 gépi kódú váz (19 játék + 3 app)

A `c64gen.js` modul a Plus/4 64K vázait VIC-II/SID hardverréteggel
portolja: `gyujtogetos_mc` 1–5 pályával, 0–2 ellenféllel és elérhető
csillagokkal; a kód `$080D–$9FFF` tartományban marad a BASIC ROM miatt.
Strukturált `c64-plan`, statikus ORG/PRG-ellenőrzés és külön proof
mezők tartoznak hozzá. A 2026-12-15-ös VICE-bizonyíték a korábbi
21 vázas állapotra vonatkozik; az új 22 vázas kör statikus/Node-teszt.
Részletek: [C64_GENERALAS.md](C64_GENERALAS.md).

## TVC: 22 gépi kódú váz (19 játék + 3 app; 2026-12-26 bővítés)

Gépi kód (tvcgen.js, ORG $1A03, .cas + .wav, 4 színű paletta +
hanggenerátor): gyujtogetos_mc, labirintus_mc, platform_mc, galaga_mc,
pacman_mc, fps_mc (sugárvetés), thirdperson_mc, openttd_mc, settlers_mc,
kaland_mc, autos_mc, sokoban_mc, snake_mc, donkey_mc, breakout_mc,
dungeon_mc, rpg_mc, vonatos_mc, repulos_mc, naptar_mc,
szovegszerkeszto_mc, szamologep_mc. BASIC váz TVC-n nincs.
A `gyujtogetos_mc` Z80-ban 1–5 pályát, 0–2 ellenfelet és flood-filllel
elérhető csillagokat ad; `tvc-plan` és külön proof mezők is vannak.
A korábbi bizonyíték: mind a 18 váz TVC-szimulátorban futott
cím- és játékképernyővel (`screenshots/tvc/`), WAV CRC-ellenőrzéssel,
külső modell próbával (`proba-tvc-ai-2026-12-14/`). Az új 22 vázas
kör statikus/workflow-teszt, nem új emulátoros bizonyíték.
Részletek: [TVC_GENERALAS.md](TVC_GENERALAS.md).
