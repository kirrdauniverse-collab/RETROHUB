# RETROHUB C16 generálás (v9.4.21)

Commodore 16 / Plus/4 AI-generálási kör (`RHC16`), a ZX81 → Spectrum →
TVC után felfelé portolva, ugyanazzal a műfaj- és opciókészlettel.
Modul: `fejlesztes/v9/c16gen.js` (a `RETROHUB.html`-be ágyazva is,
szinkronban tartandó, mert a build külső útvonalak miatt nem
reprodukálható a repóból).

## Mit tud

- 21 gépi kódú (6502) váz: labirintus, platform, galaga, pacman, fps,
  thirdperson, openttd, settlers, kaland, autos, sokoban, snake,
  donkey, breakout, dungeon, rpg, vonatos, repulos + 3 hasznos app
  (naptar, szovegszerkeszto, szamologep). BASIC váz C16-on nincs,
  az `engine:"basic"` kérés hibával elutasítva.
- Kimenet `.prg`, BASIC stub `10 SYS4109`, kód $100D-től, C16 16K
  RAM-ba ($3FFF-ig) fér, Plus/4-en is fut.
- TED 40×25 szöveg, képernyő $0C00, színmemória $0800, 121 szín,
  keret $FF19, háttér $FF15, TED hang (2 négyszög + zaj,
  $FF0E–$FF12). Nincs sprite.
- Billentyűmátrix: oszlopválasztó $FD30, sorolvasás $FF08.
  QAOP + SPACE az alap, P2 számbillentyűkkel.
- Saját kétmenetes 6502 assembler címkékkel, equate-ekkel,
  hosszú branch bővítéssel (fordított feltétel + JMP), így a modell
  szabad assemblyt is adhat (`asm` blokk).
- Opciórendszer a TVC-vel azonos: fps (wallVariety, aliens,
  handWeapon, weaponSwitch, pickups, goal, splitScreen versus/coop),
  galaga (twoPlayer, bonusLevel, coins, shop, wavePattern), platform
  (instructions, collectibles, enemies, goal), settlers (resources,
  modern, goal), autos/vonatos/repulos splitScreen, globálisan
  loadingScreen, background, settings, sprites. Részletek:
  [OPCIORENDSZER.md](OPCIORENDSZER.md).
- Generálási kör 3 fordulóval: fordítási hiba visszamegy a modellnek.
  Panel a C16 oldal AI részében, .prg letöltéssel.

## Bizonyíték (2026-12-15)

- `node fejlesztes/v9/teszt-c16.js`: mind a 21 váz fordul 5
  paraméterezéssel (alap, szélső értékek, teljes opciókészlet,
  splitScreen versus/coop), PRG szerkezet és 16K korlát ellenőrizve,
  átlag gépi kód 2408 bájt.
- VICE `xplus4` c16pal emulátor (ROM a RETROHUB beágyazott
  készletéből, tesztre, nem került repóba): mind a 21 váz
  címképernyője és játékképernyője képernyőképpel bizonyítva
  (`screenshots/c16/contact-game.png`, `contact-play.png`).
  A játékképernyők autostart-változattal készültek (címképernyő
  SPACE-várakozása átugorva), a SPACE-indítást külön, xdotool
  billentyűlenyomással igazoltuk VICE-ban (labirintus elindult).
- Külső modell: `proba-c16-2026-12-15/` — Pollinations
  (`custom.pollinations` connector, kért modell `openai`, válaszoló
  `gpt-5.4-nano-2026-03-17`), HTTP 200, 5,17 s, első körben
  `fps_mc` sablon minden kért opcióval, 4752 bájtos .prg,
  beállításképernyő VICE-ban képernyőképpel
  (`screenshots/c16/ai-fps-title.png`). A modell bizonyított vázat
  paraméterezett, nem szabad 6502 kódot írt; kéréstől eltérően
  versus osztott képernyőt is bekapcsolt, a célszöveg magyarsága
  hibás, ékezetek a gépen nem jelennek meg.

## Őszinte korlátok

- A generált .prg a panelből letöltődik, a RETROHUB C16 magjába nem
  töltődik be automatikusan (kézzel betölthető).
- Böngészős kulcs nélküli generálás Sanyi gépén még nem bizonyított;
  a külső modell bizonyítás Node-ban, connectoron át történt.
- Valódi C16/Plus/4 hardveren, kazettán és lemezen nem tesztelt;
  TED hang füllel nem ellenőrzött.
- FPS sugárvetés cellalépéses, idegen csak középen jelenik meg;
  autos split nézet közös úton két autóval, nem két külön render.
- A RETROHUB saját C16 magjában a futtatás külön nem bizonyított,
  csak VICE-ban.

## Kihasználtsági kör (2026-12-15)

Visszamenőleges ellenőrzés és javítás, részletek:
[COMMODORE_KIHASZNALTSAG.md](COMMODORE_KIHASZNALTSAG.md).
Újdonságok minden vázban: egyedi csempegrafikák RAM-karakterkészletben
($3800, 256 karakteres mód), TED-villogás az indítósoron,
keretszín-ciklus, kéthangú TED hang zajjal, joystick mindkét porton
(port 2 az 1., port 1 a 2. játékosé), ritkább csillagháttér,
idegengrafika, `autostart` paraméter. Bizonyíték: tesztek zöldek
(átlag 3028 bájt), VICE xplus4 c16pal képernyőképek
`screenshots/commodore-kihasznaltsag/`. Korlát: raszter-megszakítás
és Plus/4 64K kihasználás továbbra sincs, a kód C16-kompatibilis.
