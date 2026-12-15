# RETROHUB C64 generálás (v9.4.22)

Commodore 64 AI-generálási kör (`RHC64`), a ZX81 → Spectrum → TVC →
C16 után felfelé portolva, ugyanazzal a műfaj- és opciókészlettel.
Modul: `fejlesztes/v9/c64gen.js` (a `RETROHUB.html`-be ágyazva is,
szinkronban tartandó, mert a build külső útvonalak miatt nem
reprodukálható a repóból).

## Mit tud

- 21 gépi kódú (6502) váz: labirintus, platform, galaga, pacman, fps,
  thirdperson, openttd, settlers, kaland, autos, sokoban, snake,
  donkey, breakout, dungeon, rpg, vonatos, repulos + 3 hasznos app
  (naptar, szovegszerkeszto, szamologep). BASIC váz C64-en nincs,
  az `engine:"basic"` kérés hibával elutasítva.
- Kimenet `.prg`, BASIC stub `10 SYS2061`, kód $080D-től, $A000
  alatt marad (BASIC ROM alá nem megy).
- VIC-II 40×25 szöveg, képernyő $0400, színmemória $D800, keret
  $D020, háttér $D021. **Hardver sprite**: cím- és végképernyőn két
  nagyított sprite (űrhajó + idegen, adat $3000/$3040, mutatók
  $07F8/$07F9), játék közben elrejtve. A cls felülírja a
  mutatókat, ezért minden megjelenítés újraírja őket.
- **SID hang** ($D400–$D418): fűrészfog effektek (találat, hiba),
  háromhangos győzelmi dallam, hangerő $0F, kilépéskor némítás.
- Billentyűmátrix CIA1: oszlopválasztó $DC00, sorolvasás $DC01.
  QAOP + SPACE az alap, P2 számbillentyűkkel, kilépés RUN/STOP.
  **Joystick port 2** is működik: fel/le/bal/jobb/tűz =
  Q/A/O/P/SPACE.
- Saját kétmenetes 6502 assembler címkékkel, equate-ekkel,
  hosszú branch bővítéssel, így a modell szabad assemblyt is
  adhat (`asm` blokk).
- Opciórendszer a TVC/C16-tal azonos: fps (wallVariety, aliens,
  handWeapon, weaponSwitch, pickups, goal, splitScreen versus/coop),
  galaga (twoPlayer, bonusLevel, coins, shop, wavePattern), platform
  (instructions, collectibles, enemies, goal), settlers (resources,
  modern, goal), autos/vonatos/repulos splitScreen, globálisan
  loadingScreen, background, settings, sprites. Részletek:
  [OPCIORENDSZER.md](OPCIORENDSZER.md).
- Generálási kör 3 fordulóval: fordítási hiba visszamegy a modellnek.
  Panel a C64 oldal AI részében, .prg letöltéssel.

## Bizonyíték (2026-12-15)

- `node fejlesztes/v9/teszt-c64.js`: mind a 21 váz fordul 5
  paraméterezéssel (alap, szélső értékek, teljes opciókészlet,
  splitScreen versus/coop), PRG szerkezet és $A000 korlát
  ellenőrizve, átlag gépi kód 2801 bájt.
- VICE `x64sc` PAL emulátor (ROM a RETROHUB beágyazott
  készletéből, tesztre, nem került repóba): mind a 21 váz
  címképernyője és játékképernyője képernyőképpel bizonyítva
  (`screenshots/c64/contact-game.png`, `contact-play.png`).
  A játékképernyők autostart-változattal készültek (címképernyő
  SPACE-várakozása átugorva), a SPACE-indítást külön, xdotool
  billentyűlenyomással igazoltuk VICE-ban (labirintus elindult,
  `screenshots/c64/space-start.png`) — a CIA1 mátrix jó.
- Külső modell: `proba-c64-2026-12-15/` — Pollinations
  (`custom.pollinations` connector, kért modell `openai`, válaszoló
  `gpt-5.4-nano-2026-03-17`), HTTP 200, 5,22 s, első körben
  `fps_mc` sablon minden kért játékopcióval (wallVariety, aliens 4,
  handWeapon, weaponSwitch, pickups, goal, plusz kéréstől
  eltérően versus splitScreen), 4264 bájtos .prg, címképernyő
  VICE-ban képernyőképpel (`screenshots/c64/ai-fps-title.png`).
  A modell bizonyított vázat paraméterezett, nem szabad 6502 kódot
  írt; a kért betöltőképet/hátteret/beállításképernyőt nem kapcsolta
  be, ékezetek a gépen nem jelennek meg.

## Őszinte korlátok

- A generált .prg a panelből letöltődik, a RETROHUB C64 magjába nem
  töltődik be automatikusan (kézzel betölthető).
- Böngészős kulcs nélküli generálás Sanyi gépén még nem bizonyított;
  a külső modell bizonyítás Node-ban, connectoron át történt.
- Valódi C64 hardveren, kazettán és lemezen nem tesztelt; SID hang
  füllel nem ellenőrzött, joystick port 2 kódja megvan, de valódi
  joystickkal nem próbáltuk.
- A hardver sprite-ok a cím-/végképernyőn látszanak, játék közben a
  vázak karaktergrafikát használnak (sprite-os játékosmozgás nincs).
- FPS sugárvetés cellalépéses, idegen csak középen jelenik meg;
  autos split nézet közös úton két autóval, nem két külön render.
- A RETROHUB saját C64 magjában a futtatás külön nem bizonyított,
  csak VICE-ban.

## Kihasználtsági kör (2026-12-15)

Visszamenőleges ellenőrzés és javítás, részletek:
[COMMODORE_KIHASZNALTSAG.md](COMMODORE_KIHASZNALTSAG.md).
Újdonságok minden vázban: egyedi csempegrafikák RAM-karakterkészletben
($3800, $D018=$1E), raszter-megszakításos keretosztás a HUD sávjánál,
animált hardver sprite-ok a címképernyőn, háromhangú SID szűrővel és
ADSR-rel, joystick port 1 a 2. játékosnak, ritkább csillagháttér,
idegengrafika, VIC-II paletta a TED színbájtok helyett, `autostart`
paraméter. Bizonyíték: tesztek zöldek (átlag 3411 bájt), VICE
x64sc PAL képernyőképek `screenshots/commodore-kihasznaltsag/`.
Korlát: játék közbeni sprite-mozgás, multicolor/bitmap és finom
görgetés továbbra sincs.
