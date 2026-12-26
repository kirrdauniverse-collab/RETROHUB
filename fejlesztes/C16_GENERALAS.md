# RETROHUB C16 / Plus/4 generálás

Frissítve: 2026-12-25.

Commodore 16 / Plus/4 AI-generálási kör (`RHC16`), a korábbi ZX81 és
Spectrum munka felfelé portolt, közös felületű változata. A modul:
`fejlesztes/v9/c16gen.js`; a kanonikus `RETROHUB.html` megfelelő
szekciója ezzel szinkronban tartandó. A HTML nem építhető újra
reprodukálhatóan a repóból, lásd `BUILD_HIANY.md`.

## Mit tud

- **22 gépi kódú (6502) váz: 19 játék és 3 hasznos app.** A régi
  labirintus, platform, galaga, pacman, fps, thirdperson, openttd,
  settlers, kaland, autos, sokoban, snake, donkey, breakout, dungeon,
  rpg, vonatos, repulos vázak mellett új a `gyujtogetos_mc`; az appok:
  `naptar_mc`, `szovegszerkeszto_mc`, `szamologep_mc`.
- BASIC váz C16/Plus/4-en nincs; az `engine:"basic"` kérés hibával
  elutasítva. A tervnormalizálás ezt kérés esetén gépi kódra
  egyszerűsíti és naplózza.
- TED 40×25 szöveg, képernyő `$0C00`, színmemória `$0800`, 121 szín,
  keret `$FF19`, háttér `$FF15`, TED hang (`$FF0E–$FF12`). Nincs
  hardveres sprite; a nagy címkép text-art.
- Billentyűmátrix: oszlopválasztó `$FD30`, sorolvasás `$FF08`.
  QAOP + SPACE az alap; a meglévő vázak P2 billentyűi megmaradnak.
- A közös motor a BASIC `SYS` hívó veremét megőrzi; a win és lose
  képernyő külön hangeffektet használ.
- Saját kétmenetes 6502 assembler címkékkel, equate-ekkel és hosszú
  branch bővítéssel. A modell `asm` blokkot is adhat.

## Memóriaprofilok és PRG

A felületen egy közös C16/Plus/4 panel van, memóriaválasztóval; külön
alkalmazás vagy emulátorkülönváltozat nincs.

| Profil | Kód kezdete | Biztonságos vége | Gépi kód munkakorlát |
| --- | --- | --- | --- |
| Commodore 16 16 KB | `$100D` | `$4000` (nem érhető el) | 12000 bájt |
| Commodore Plus/4 64 KB | `$100D` | `$8000` (nem érhető el) | 32000 bájt |

A Plus/4 64K **nem lineáris, szabad kócterület**: a ROM/banking miatt
a generált kód a `$100D–$7FFF` alsó RAM-ablakban marad. Nem állítjuk,
hogy a teljes 64 KB összefüggő kódterület.

A kimenet `.prg`: betöltési cím `$1001`, BASIC stub `10 SYS4109`,
gépi kód `$100D`-től. A betöltő csak `$100D` ORG-t fogad el; a
`$100D` szöveges és numerikus `options.org` is ellenőrizhető. A forrás
címének, a gépi kód méretének és a kód végének konzisztensnek kell
lennie.

## Új gyűjtős váz

`gyujtogetos_mc` a Spectrum gyűjtős játéklogikájának C16/Plus/4
profilú, paraméterezett változata:

- C16: egy pálya, nulla vagy egy ellenfél.
- Plus/4: 1–5 pálya, nulla vagy két ellenfél.
- `stars`: 3–20 kötelező csillag pályánként; a győzelmi cél ennyi.
- Plus/4-en további 4 **bónusz** csillag kerülhet a pályára; ezek nem
  növelik a kötelező célt.
- `fixedStar`, `starX`, `starY`: determinisztikus tesztparaméterek.
- Címképernyő, HUD, pontszám, életek, idő, TED hangeffektek, win/lose
  és újraindítás.

A térképgenerátor flood filllel meghatározza a játékos kezdőpontjából
elérhető cellákat. Minden kötelező és bónusz csillag ilyen cellára
kerül; a kezdő- és ellenfélpozíciók nem lehetnek `fixedStar`
koordináták. Ha nincs elég elérhető cella, a fordítás hibával
áll le, nem helyez el elérhetetlen győzelmi feltételt.

## Generálási kör

A modell válasza lehet régi, egy forrásblokkos forma vagy
`c16-plan` JSON + egy `c16-template`/`asm` blokk. A workflow lépései:
igény- és tervnormalizálás, gép/korlát-ellenőrzés, vázjavaslat,
grafikai terv, fordítás, statikus ellenőrzés, legfeljebb 3 javítási
kör, majd jelentés. A sablon, a paraméter és a valóban modell által
írt assembly külön jelölve van (`parameterized-template` /
`model-source`).

A panel jelenleg `.prg`-fájlként letölti az eredményt. A
`window.__rhC16LoadPrg` hook létezik a modulban, de a C16 maghoz
való bekötése ebben a munkában nincs bizonyítva; automatikus
emulátorbetöltést nem állítunk.

## Bizonyíték és tesztek

### 2026-12-25-i aktuális munka

- `node fejlesztes/v9/teszt-c16.js`: mind a 22 váz több
  paraméterezéssel fordul; PRG-stub, méret, memóriahatár, ORG,
  `addressEnd`, hang- és opciókapcsolók ellenőrizve. A teszt
  flood filllel is ellenőrzi, hogy minden generált pályán a kötelező
  cél és a bónuszcsillagok elérhetők.
- `node fejlesztes/v9/teszt-c16-workflow.js`: 44 vázbuild (mindkét
  memóriaprofil, mind a 22 váz), tervnormalizálás, javítókör és
  bizonyíték-státusz teszt.
- Szandboxos CPU-diagnosztika (nem VICE): a kanonikus HTML
  `Cpu6502` osztályával a normál `start` → címképernyő → SPACE
  indításon csillagfelvételt, győzelmet, vesztést, Plus/4
  pályaváltást és végső győzelmet futtatott le; egy minimális
  SYS/RTS diagnosztika a hívó verem megőrzését is igazolta. Ez
  fejlesztési hibaellenőrzés, **nem** teljes emulátoros teszt,
  képernyőképes bizonyíték vagy hardverbizonyíték.

### Korábbi, 2026-12-15-i 21 vázas állapot

A régi jegyzet és a `screenshots/c16/`, `proba-c16-2026-12-15/`
anyagok az akkori 21 vázas állapotra vonatkoznak. A korábbi VICE
`xplus4` `c16pal` képernyőképek és külső modellpróba történeti
bizonyíték; a mostani 22. váz és a memóriaprofil-/javítókör-munka
nem kapott új VICE-képernyőképet.

## Őszinte korlátok

- A jelen körben VICE/`xplus4` nem volt elérhető a szandboxban, ezért
  új VICE-emulátoros bizonyíték nem készült.
- Valódi C16/Plus/4 hardveren, kazettán/lemezén nem tesztelt; a TED
  hang füllel nem ellenőrzött.
- Böngészős panel-futtatás és a C16 mag automatikus betöltése ezen a
  munkán nem bizonyított.
- A korábbi vázak regressziós fordítása fut, de a teljes régi
  játékkörök újra-játszása VICE-ban ezen a munkán nem történt meg.
