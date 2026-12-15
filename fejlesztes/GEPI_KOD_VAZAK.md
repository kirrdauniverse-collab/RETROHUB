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
5. Hardver-kihasználtsági ellenőrzőlista minden platformnál
   (Sanyi szabálya, 2026-12-15): a nagyobb gépnek láthatóan
   többet kell mutatnia a kisebbtől, nem csak ugyanazt erősebb
   hardveren. Portoláskor végig kell nézni: egyedi grafika
   (UDG/karakterkészlet vagy bitmap), sprite-ok, görgetés,
   raszter/megszakítás, hangcsatornák és effektek, joystick
   portok, színpaletta. Ami a gépen létezik, azt a közös motor
   használja ki minden vázra, vagy a dokumentáció őszintén
   leírja, miért marad ki. Visszamenőleg is ellenőrizendő:
   lásd [COMMODORE_KIHASZNALTSAG.md](COMMODORE_KIHASZNALTSAG.md).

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

## Spectrum: 60 BASIC + 18 gépi kódú (összesen 78 váz)

Gépi kód (mc-zxspec.js, ORG 32768, .tap, szín+beeper):
labirintus_mc, platform_mc, galaga_mc, pacman_mc, fps_mc
(oszloponkénti raycast), thirdperson_mc, openttd_mc,
settlers_mc, kaland_mc, autos_mc, sokoban_mc, snake_mc,
donkey_mc, breakout_mc, dungeon_mc, rpg_mc, vonatos_mc,
repulos_mc. A donkey/dungeon/rpg gépi kódú váz felfelé
portolás ZX81-ről/műfajbővítés, BASIC párjuk nincs.
Csak BASIC maradt a többi 42 váz (gazdasági szimulátorok,
táblás/kártya/kvíz/sport stb.), ahol a tempó kevésbé kritikus.
Bizonyíték: 8 váz ZEsarUX Spectrum 48K-ban cím- és
játékképernyővel (`screenshots/mcspec-<nev>-game.png`),
mind a 18 Node-ban két paraméterezéssel fordult.
Teszt: `fejlesztes/v9/teszt-mc-zxspec.js`.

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
  a 21 scriptblokk szintaxisa rendben, a regisztráció
  Node-ban böngésző-szimulációval bizonyított (25/78 váz).

## TVC: 18 gépi kódú váz (v9.4.19, felfelé portolás Spectrumból)

Gépi kód (tvcgen.js, ORG $1A03, .cas + .wav, 4 színű paletta +
hanggenerátor): labirintus_mc, platform_mc, galaga_mc, pacman_mc,
fps_mc (sugárvetés), thirdperson_mc, openttd_mc, settlers_mc,
kaland_mc, autos_mc, sokoban_mc, snake_mc, donkey_mc, breakout_mc,
dungeon_mc, rpg_mc, vonatos_mc, repulos_mc. BASIC váz TVC-n nincs.
Bizonyíték: mind a 18 váz TVC-szimulátorban futott cím- és
játékképernyővel (`screenshots/tvc/`), WAV CRC-ellenőrzéssel,
külső modell próbával (`proba-tvc-ai-2026-12-14/`).
Részletek: [TVC_GENERALAS.md](TVC_GENERALAS.md).
