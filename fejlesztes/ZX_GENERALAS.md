# Spectrum AI-generálási kör (v9.4.17)

A RETROHUB mostantól ZX Spectrumra is tud tőle függetlenül,
cserélhető modellekkel játékot készíteni. A modell a meglévő RHAI
rétegen át érhető el (Pollinations/OpenRouter online, Ollama/LM
Studio offline), a felhasználó 🤖 AI beállítása szerint.

## Hogyan működik

1. FEJLESZTÉS > AI programozó fül, ZX Spectrum gépen: „Spectrum AI
   játékkészítő" panel, kérés magyarul.
2. A modell a RHZXSPEC.SYS tudásbázis-rendszerpromptot kapja
   (képernyő/attribútumok, színek, beeper, BASIC- és gépi kód
   csapdák), és egyetlen blokkban válaszol:
   - `spectrum-template` JSON: bizonyított játékváz paraméterekkel
   - `basic`: teljes BASIC lista
   - `asm`: Z80 assembly (ORG 32768 alap, 24576..60000)
3. Beépített fordítók: BASIC tokenizáló -> autostart .tap;
   Z80 assembler (a RHZX81.assemble újrahasználva) -> gépi kód
   BASIC betöltővel (CLEAR org-1 / LOAD "" CODE org /
   RANDOMIZE USR org) -> .tap.
4. A kész .tap betöltődik a futó Spectrum emulátorba
   (`window.__rhSpecLoadTap`: loadTape + ensureIdle + typeLoad +
   playTape), vagy letöltődik fájlként.
5. Fordítási hibánál a pontos hiba visszamegy a modellnek,
   legfeljebb 3 körben.

Forrás: `fejlesztes/v9/zxspecgen.js`, a RETROHUB.html-be ágyazott
modul azzal bájtra azonos. Teszt: `fejlesztes/v9/teszt-zxspec.py`.

## Sablonok (színes grafika + BEEP hang, paraméterezhető)

- `labirintus`: QAOP mozgás, pontgyűjtés, üldöző szellem,
  visszaszámláló. Paraméterek: title, time, difficulty, speed,
  wall/paper/ink/accent/border.
- `platform`: gravitációs ugrás (Q), csillagok, zászló, 3 élet.
  Paraméterek: title, difficulty, speed, layout (1-3), színek.
- `akcio`: Galaga-stílus, O/P + SPACE, idegen alakzat, bombák.
  Paraméterek: title, rows, cols, difficulty, speed, színek.
- `kaland`: grafikus kaland, 6 helyszín, kulcs, zárt ajtó, kincs.
  Paraméterek: title, theme (var/erdo/urhajo), treasure, difficulty.
- `autos`: autós szimulátor görgő úttal, akadályokkal.
  Paraméterek: title, speed, difficulty, roadWidth, distance, színek.
- `repulos`: repülős szimulátor, műszerek, szél, leszállás.
  Paraméterek: title, distance, wind, difficulty, színek.

## Sablonok v9.4.17: 60 játékváz

Sanyi kérésére a 6 váz 60-ra bővült (hiányzott egy nulla).
Új kiemelt vázak: `fps` első személyű raycasting-jellegű
labirintus, `thirdperson` Tomb Raider szerű hátulnézet,
`openttd` OpenTTD szerű vasútvonal-szimulátor,
`settlers` Settlers szerű telepes/épület/nyersanyag játék.
Továbbiak: RPG, körökre osztott stratégia, városépítő,
kereskedő és 14 gazdasági szimulátor (farmtól filmstúdióig),
akció/puzzle/táblás/sport/kártya/kvíz/gépelés/zene/rajzoló.

Minden váz paraméterezhető (title, difficulty, speed, színek
+ saját paraméterek, lásd a rendszerpromptot), színes
grafikával és BEEP hanggal, címképernyővel, HUD-dal,
win/lose lezárással és újraindítással. Őszinte korlát:
a vázak BASIC-ben íródtak, az FPS oszlop-raycasting és a
third-person perspektíva BASIC-tempóban fut (emelt
emulátorsebességgel bizonyítva), nem gépi kódú színvonal;
a gazdasági szimulátorok közös motorra épülnek témánkénti
erőforrás-/egységnevekkel, árakkal és eseményekkel.

- `labirintus`: Színes labirintus szellemmel, visszaszámlálóval
- `platform`: Platformjáték gravitációval, csillagokkal, zászlóval
- `akcio`: Galaga-stílusú űrhajós lövöldözős
- `kaland`: Grafikus kaland kulccsal, kincstárral
- `autos`: Autós szimulátor görgő úttal, akadályokkal
- `repulos`: Repülős szimulátor leszállással
- `fps`: Első személyű labirintus sugárvetéssel
- `thirdperson`: Hátulnézetes kaland perspektív platformokkal
- `openttd`: Vasútvonal-építő városokkal, vonatokkal
- `settlers`: Telepes-építő nyersanyag-termeléssel
- `rpg`: Felülnézetes RPG szörnyekkel, kinccsel
- `strategia`: Körökre osztott egységcsata
- `varosepito`: Városépítő házakkal, utakkal, adóval
- `kereskedo`: Kereskedő szimulátor változó árakkal
- `foci`: Büntetőrúgás mozgó kapussal
- `verseny`: Felülnézetes körverseny ellenféllel
- `puzzle`: Tologatós számkirakó
- `sakk`: Sakk jellegű táblajáték egyszerű ellenféllel
- `kartya`: Huszonegy kártyajáték téttel
- `szoveges`: Grafikus szöveges kaland tárgyakkal
- `snake`: Kígyó csillaggyűjtéssel, növekvő testtel
- `breakout`: Falbontó ütővel, téglasorokkal, életekkel
- `tetris`: Hulló tetrominók forgatással, soreltüntetéssel
- `pacman`: Pontgyűjtés labirintusban, üldöző szellemekkel, erőcsillaggal
- `frogger`: Béka átkelés: rönkök a folyón, autók az úton
- `urlovo`: Függőleges űrlövöldözős hulló idegenekkel, bombákkal
- `tank`: Tankcsata falakkal, ellenséges tankokkal, HP-val
- `tengeralattjaro`: Tengeralattjáró mélységgel, torpedóval, levegővel, aknákkal
- `vonatos`: Vonat szimulátor állomásokkal, fékezéssel, menetrenddel
- `repuloharc`: Repülős harci játék vízszintes tűzzel, HP-val
- `dungeon`: Kazamata kincsekkel, csapdákkal, italokkal, szörnyekkel
- `sokoban`: Doboztolás 3 pályával, lépéslimittel
- `aknakereso`: Aknakereső kurzorral, zászlóval, biztonságos első kattintással
- `memory`: Memóriajáték kártyapárokkal, próbálkozáslimittel
- `negyes`: Négy a sorban gép ellen, blokkoló AI-val
- `reversi`: Reversi korongfordítás gép ellen, sarokstratégiával
- `dama`: Dámajáték gép ellen, ütéssel, dámává válással
- `golf`: Golf szög/erő állítással, széllel, több lyukkal
- `tenisz`: Tenisz ütőkkel, pontszámítással, gyorsuló labdával
- `boksz`: Boksz ellenféllel, HP-val, védekezéssel, időlimittel
- `farm`: Farm szimulator: vetes, aratas, munkasok
- `gyar`: Gyar termeles: alapanyag, gepek, karbantartas
- `kikoto`: Kikoto: hajok, rakomany, daruk
- `legitarsasag`: Legitarsasag: jaratok, uzemanyag, utasok
- `hotel`: Szalloda: vendegek, szobak, felujitas
- `etterem`: Etterem: rendelesek, szakacsok, menu
- `banya`: Banya: asas, erc, banyaszok
- `olaj`: Olajfuras: kutak, furofejek, kutatas
- `urkolonia`: Urkolonia: oxigen, energia, modulok
- `allatkert`: Allatkert: latogatok, takarmany, kifutok
- `korhaz`: Korhaz: betegek, orvosok, gyogyszer
- `iskola`: Iskola: diakok, tanarok, tankonyvek
- `ujsag`: Ujsag kiadas: papir, ujsagirok, nyomda
- `filmstudio`: Filmstudio: forgatas, diszlet, szineszek
- `kviz`: Kviz kerdesekkel, idovel, pontokkal
- `gepeles`: Gepeles gyakorlo leeso betukkel
- `zene`: Zene szekvenszer BEEP hangokkal
- `rajzolo`: Rajzolo program kurzorral, szinekkel
- `kaloz`: Kalozkaland: hajo, kincs, agyu, szel
- `western`: Western parbaj es kocsmai kaland

## Bizonyíték (2026-12-14, ZEsarUX 13.0, Spectrum 48K)

Minden váz alap- és eltérő paraméterezéssel is fordult .tap-ra,
és emulátorban futott cím- és játék közbeni képernyőképpel
(`screenshots/spec-*-title.png`, `spec-*-game.png`, .tap fájlok
ugyanott):

| váz | .tap méret | BASIC sor |
|---|---|---|
| labirintus | 3666 B | 74 |
| platform | 3533 B | 76 |
| akcio | 3363 B | 56 |
| kaland | 4616 B | 75 |
| autos | 2576 B | 47 |
| repulos | 2535 B | 47 |

- Gépi kód út: assembly (border-villogtató ciklus ORG 32768)
  -> 118 bájtos .tap BASIC betöltővel, emulátorban betöltött.
- Szimulált modellel a javítókör bizonyítva: hibás ORG ->
  hibaüzenet vissza -> sablon-JSON -> kész .tap 2 körben.
- Mind a 21 scriptblokk JS szintaxisa rendben (`node --check`).

Útközben bizonyított Spectrum-csapdák, amiket a vázak és a
rendszerprompt kezelnek: tömbnév és FOR-változó csak egybetűs
lehet (kétbetűs = „C Nonsense in BASIC"), nincs MOD operátor,
PRINT AT 22-23 görget, attribútum-ütközés cellánként.

## Őszinte korlátok

- A vázak BASIC-ben íródtak: játszhatók, de nem gépi kódú
  tempójúak; a tesztek emelt emulátorsebességgel futottak.
- Valódi külső modellhívás ebben a körben nem történt (a ZX81
  körben a Pollinations IP-keret kimerült); a javítókör
  szimulált válasszal bizonyított. Sanyi gépén saját IP-ről /
  kulccsal érdemes először kipróbálni.
- A RETROHUB.html böngészőben nem futott ebben a körben;
  szintaxis- és modulazonosság-ellenőrzés történt, a panel és a
  betöltő-hook kódszinten kötött be.
- Valódi Spectrum hardveren nem tesztelt.
- Hang füllel nem ellenőrzött, csak BEEP utasítások a kódban.
