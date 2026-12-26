# RETROHUB C64 generálás (v9.4.22)

Commodore 64 AI-generálási kör (`RHC64`), a ZX81 → Spectrum → TVC →
C16 után felfelé portolva, ugyanazzal a műfaj- és opciókészlettel.
Modul: `fejlesztes/v9/c64gen.js` (a `RETROHUB.html`-be ágyazva is,
szinkronban tartandó, mert a build külső útvonalak miatt nem
reprodukálható a repóból).

## Mit tud

- 22 gépi kódú (6502) váz: gyujtogetos, labirintus, platform, galaga,
  pacman, fps, thirdperson, openttd, settlers, kaland, autos, sokoban,
  snake, donkey, breakout, dungeon, rpg, vonatos, repulos + 3 hasznos app
  (naptar, szovegszerkeszto, szamologep). BASIC váz C64-en nincs;
  a közvetlen `compileReply` elutasítja az `engine:"basic"` kérést,
  a strukturált tervben pedig gépi kódra egyszerűsíti és naplózza.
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
- `C64_64K_PROFILE`: 64K RAM, de a kód/adat `$080D–$9FFF` tartományban
  marad a BASIC ROM (`$A000`) miatt; ORG és PRG-cím statikusan ellenőrzött.
- Új `gyujtogetos_mc`: 1–5 pálya, 0–2 ellenfél, 3–20 kötelező csillag,
  pályánként 4 bónuszcsillag; a csillagok flood-filllel elérhetők.
- Strukturált `c64-plan`: terv, sablonjavaslat, statikus ellenőrzés,
  korlátos javítási kör, külön emulátor/hardver proof mezők. A BASIC
  `SYS` verme nem íródik felül (`TXS` tiltva a belépésnél).
- `sound:false` lapos és nested opcióban is kikapcsolja a SID-et.

## Bizonyíték (2026-12-15, akkor 21 váz)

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

## 2026-12-26 statikus és workflow ellenőrzés

- `node fejlesztes/v9/teszt-c64.js`: mind a 22 váz fordult; az új
  gyűjtős pályák mérete, elérhetősége, ORG/PRG konzisztencia, hangkapcsoló
  és BASIC-veremmegőrzés ellenőrizve. Átlag gépi kód 2913 bájt.
- `node fejlesztes/v9/teszt-c64-workflow.js`: tervparseolás, nested
  opciók, javítási körök, proof-státuszok és 22 vázbuild: MINDEN TESZT OK.
- Ezek statikus/Node-ellenőrzések. Új VICE-képernyőkép, végigjátszás
  vagy valódi C64-hardveres bizonyíték ebben a körben nem készült;
  a fenti 2026-12-15-ös VICE-eredmények a korábbi 21 vázas állapotra
  vonatkoznak.

## Őszinte korlátok

- A generált .prg alapértelmezésben a panelből letöltődik; ha a host
  `__rhC64LoadPrg` hookot ad, azt használja. Ez betöltési segédlet, nem
  emulátoros vagy hardveres bizonyíték. A RETROHUB C64 magjába nem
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
