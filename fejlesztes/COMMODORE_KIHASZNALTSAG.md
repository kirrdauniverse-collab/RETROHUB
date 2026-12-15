# Commodore gépek kihasználtsága — visszamenőleges ellenőrzés (2026-12-15)

Sanyi kérése: „ellenőrizd visszamenőleg a commodore gépek
kihasználtságát is! És a jövőben mindenkép felfelé fejlessz!"
Az ellenőrzés a RETROHUB-ban szereplő Commodore gépekre terjedt ki:
Commodore 64, Commodore 16 / Plus/4 és Commodore Amiga 500.
VIC-20 és PET nincs a RETROHUB gépei között (sem emulátormag, sem
generátor), ezért azoknál nincs mit ellenőrizni — ha Sanyi kéri,
külön körben kerülhetnek be, a felfelé fejlesztés szabályával.

## Összehasonlítás a Spectrummal

A Spectrum a mérce: 60 BASIC + 21 gépi kódú váz, gazdag
opciórendszer, UDG jellegű karaktergrafika, beeper hang.
A C64 és a C16/Plus/4 21–21 gépi kódú vázzal és ugyanazzal az
opciórendszerrel indult, de a hardverkihasználásuk elmaradt attól,
amit a gépek tudnak, és a képernyőképeken is látszott: sima
karaktergrafika, sűrű pöttyös háttér, a C64 FPS fala egyszínű
sárga folt volt. Sanyi észrevétele jogos volt: erősebb gépre
portolva nem nőtt a színvonal.

## Talált hiányok

### Commodore 64 (VIC-II + SID + CIA)

- Hardver sprite csak a cím- és végképernyőn volt, játék közben
  nem; a címképernyőn mozdulatlanul állt.
- Nem volt egyedi karakterkészlet: minden fal tömör blokk, minden
  pont sima pont, az idegenek „X" betűk voltak.
- Nem volt raszter-megszakítás vagy keretosztás.
- A SID egy hangon, egy hullámformával csipogott; szűrő, ADSR és
  a másik két hang kihasználatlan volt.
- Csak a 2-es joystick port működött, a 2. játékos billentyűzetre
  volt ítélve.
- A C16-portból TED színbájtok maradtak a kódban (pl. `$71`, `$35`),
  amikből a VIC-II csak az alsó félbájtot használja — működött, de
  nem volt szándékos paletta.
- A csillagos háttér sűrű, átlós pöttyözés volt.

### Commodore 16 / Plus/4 (TED)

- Egyáltalán nem volt joystick-támogatás, pedig mindkét port
  létezik a gépen.
- Nem volt egyedi karakterkészlet, TED-villogás vagy
  keretszín-ciklus; a 121 színből csak 8 árnyalat szerepelt.
- A TED hang egy csatornán szólt, a második hang és a zaj
  kihasználatlan volt.
- A Plus/4 64K RAM-ja kihasználatlan (a kód a C16 16K-jába fér,
  ez tudatos, hogy mindkét gépen fusson).

### Commodore Amiga 500

Az Amiga külön körben fejlődik (v9.4.26: 9 gépi kódú 68000 váz,
copper, Paula, joystick); Sanyi kérése alapján ott is a gép
tudásának kihasználása a cél, a hiányzó műfajok felfelé
portolásával. Ez a jelentés az Amigát nem módosította.

## Javítás ebben a körben

Mindkét motor közös szintjén, így mind a 21+21 vázra hat:

- **Egyedi csempegrafikák (UDG)** RAM-karakterkészletben ($3800):
  a ROM készlet másolata felülírva a szimbólumkódokon — 160
  téglafal, 46 pont, 42 csillag, 36 érme, 43 pickup, 61 sín, 93
  létra, 100 talaj, 30 fa, 102 árnyékolás, 35 kerítés, 64 idegen.
  A betűk és számok változatlanok. C64-en $D018=$1E, kilépéskor
  visszaáll; C16-on 256 karakteres mód ($FF07=$88, $FF12 bit2=0,
  $FF13=$38), kilépéskor ROM készlet vissza.
- **C64 raszter-megszakítás**: keretszín-osztás a HUD sávjánál
  (40. és 66. sor), a játékkódot nem zavarja.
- **C64 animált címképernyő**: a két hardver sprite egymással
  szemben úszik.
- **C16 címképernyő**: TED-villogás az indítósoron és
  keretszín-ciklus a TED színeiből.
- **Hang**: C64-en háromhangú SID (dallam + oktávkíséret + zaj
  hibánál), szűrő és ADSR mindhárom hangra, hullámforma
  eseményenként (háromszög találat, zaj hiba, pulzus győzelem).
  C16-on kéthangú TED kísérettel és zajcsatornával hibánál.
- **Joystick**: C64-en port 2 az 1. játékosé, port 1 a 2.
  játékosé (8/5/4/6/0 helyett). C16/Plus/4-en mostantól mindkét
  port működik ($FD30/$FF08 választóval).
- **Háttér**: a csillagos háttér ritkább, szórt (x xor y minta) és
  halványabb színű; az idegenek saját grafikát kaptak „X" helyett.
- **C64 paletta**: a TED színbájtok VIC-II palettára cserélve.
- `autostart` paraméter mindkét motorban (teszt/bemutató:
  címképernyő átugrása), mint az Amiga-körben.

## Bizonyíték

- `node fejlesztes/v9/teszt-c64.js` és `teszt-c16.js`: mind a 21+21
  váz fordul 5 paraméterezéssel, új regressziós ellenőrzésekkel
  (charset/IRQ/animáció/hang rutinok jelenléte, a kód nem érhet
  bele a sprite-adatba és a karakterkészletbe). Átlag gépi kód:
  C64 3411 bájt, C16 3028 bájt.
- VICE emulátor (x64sc PAL és xplus4 c16pal, ROM a RETROHUB
  beágyazott készletéből, tesztre): labirintus, galaga, fps és
  platform cím- és játékképernyője mindkét gépen,
  `screenshots/commodore-kihasznaltsag/` (c64-contact.png,
  c16-contact.png). A téglafal, az idegengrafika, a ritkább
  csillagháttér és a C64 sárga HUD-keretsávja a képeken látszik.
- A forrás és a RETROHUB.html beágyazott másolata szinkronban van.

## Őszinte korlátok

- Játék közbeni hardver sprite mozgás C64-en továbbra sincs: a
  vázak karaktergrafikával mozognak, a sprite-ok a cím-/végképernyőn
  animáltak. Ez a következő lépcső lehet.
- Nincs multicolor vagy bitmap mód, nincs finom görgetés
  (smooth scroll), nincs sprite-ütközés-érzékelés.
- A C16-on nincs raszter-megszakítás; a Plus/4 64K RAM és a
  beépített programok kihasználatlanok, a kód C16-kompatibilis.
- A joystick kódja megvan és a mátrixolvasás dokumentált mintát
  követ, de valódi joystickkal és valódi hardveren nem teszteltük;
  a hangot füllel nem ellenőriztük.
- A generált .prg továbbra is letöltődik, a RETROHUB magjába nem
  töltődik be automatikusan.

## Szabály a jövőre

A felfelé fejlesztés szabálya kiegészült a
[GEPI_KOD_VAZAK.md](GEPI_KOD_VAZAK.md) fájlban: minden új
platformnál kötelező hardver-kihasználtsági ellenőrzőlista
(grafika, sprite, görgetés, megszakítás, hangcsatornák, joystick),
és a nagyobb gépnek láthatóan többet kell mutatnia a kisebbtől,
nem csak ugyanazt erősebb hardveren.
