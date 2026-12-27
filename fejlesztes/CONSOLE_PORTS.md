# Konzolportok — NES és SNES

A konzolprofilok (`nes`, `snes`, `gb`, `sms`, `megadrive`) a RETROHUB-ban
továbbra is **profilgépek**: nincs beépített konzol-emulátormag és nincs
hozzájuk engedélyezett gyári ROM. Ez a dokumentum csak a rendelkezésre álló
forrásból készíthető, hardverfüggetlen vagy mock-CPU-val tesztelt részt írja le.

## Nintendo NES

Forrás: `fejlesztes/v9/nesgen.js`.

- A C64 `c64gen.js` 6502-assemblerét újrahasználja; a VIC-II/SID/CIA hardverréteget
  nem másolja át vakon, hanem NES PPU- és vezérlőregisztereket használ.
- Két sablon:
  - `labirintus_mc`: C64-ötletű labirintus, falak, pontgyűjtés, zárt és nyitott
    kijárat, játékos-mozgás és győzelmi állapot.
  - `paint_mc`: NES tile paint, sprite-kurzor, 3 elérhető tile-szín, pont- és
    vonalrajzolás. Ez tile-alapú NES-változat, nem az Amiga valódi pixelpaintja.
- Kimenet: saját, generált CHR-képet tartalmazó **iNES ROM**, 40 976 bájt:
  16 bájt fejléc + 32 768 bájt PRG + 8192 bájt CHR. A kód `$8000`-on kezdődik,
  a reset/NMI/IRQ vektorokat a fordító állítja be. Nincs gyári ROM másolva.
- A panel `.nes` letöltést ad; a NES mag továbbra nincs bekötve.

Bizonyíték: `node fejlesztes/v9/teszt-nes.js`.

- ROM-fejléc, méretek, vektorok, CHR és sablon-fordítás.
- A repo `_strip_cpu6502.js` CPU-emulátora mock PPU-val futtatja a resetet és a
  fő ciklust mindkét vázon.
- Közvetlen tesztek: mozgás, falütközés, pontgyűjtés, zárt/nyitott kijárat,
  vezérlőbitek, paint pont/vonal/szín/kilépés, korlátozott AI-javítókör.

Ez **nem** valós NES-emulátoros, képernyőkép-, teljes játék-végigjátszás vagy
valódi hardveres bizonyíték.

## Super Nintendo

Forrás: `fejlesztes/v9/snesgen.js`.

Az Amiga/A1200 `amigagen.js` hardverfüggetlen rutinelveit JavaScript-referencia formában
portoltam, nem állítom, hogy 68000-kódot vagy natív SNES-ROM-ot készítettem.
A `main` ágon nincs Amiga-generátor, ezért nincs közvetlen kódbeli A1200-függőség:

- 4 bitplane-os `Surface`, 320×256-os referenciafelület;
- `plot`, `hline`, `rect`, `line` (Bresenham), `disc` és `trap` rutinok;
- bitmaszkos, clippelt pixelírás és színbit-plane-kezelés;
- `makePongState` / `pongStep`: ütőmozgás, AI, ütközés, pont, élet, győzelem
  és vereség hardverfüggetlen állapotgépe.
- A panel JavaScript forrás (`.js`) letöltését adja SNES-adapter referencia néven.
  **Nem készít `.sfc` ROM-ot és nem igényel/állít natív 65C816 futtatást.**

Bizonyíték: `node fejlesztes/v9/teszt-snes.js`.

- Bitplane-pixel, vonal, téglalap, korong és trapéz írások;
- Pong játékos/AI ütközés, pont, győzelem, életvesztés és bemenet;
- referencia-sablonok és őszinte `proof` mezők.

Ez hardverfüggetlen, tesztelt referencia. Natív SNES/65C816, PPU, SPC700,
emulátoros vagy hardveres bizonyíték nincs.

## HTML és többi konzol

- `RETROHUB.html` célzottan tartalmazza a `nesgen.js` és `snesgen.js` forrást,
  valamint az NES/SNES AI-panel hívásokat.
- A `boot9.js` core-regisztrációs listája változatlan; egyik konzol sem kap
  hamis `real`/mag státuszt.
- `gb`, `sms` és `megadrive` nem kapott portot, mert hozzájuk sincs helyi
  emulator/forrás/ROM bemenet.
- HTML-ellenőrzés: `node fejlesztes/v9/teszt-console-html.js`.

## Bizonyítási szintek

| Szint | NES | SNES |
| --- | --- | --- |
| Statikus fordítás/ROM- vagy forrásellenőrzés | igen | igen |
| Mock CPU / hardverfüggetlen rutin teszt | igen | igen |
| Valós konzol-emulátor és képernyőkép | nem | nem |
| Teljes játék-végigjátszás | nem | nem |
| Natív konzol hardver | nem | nem |
