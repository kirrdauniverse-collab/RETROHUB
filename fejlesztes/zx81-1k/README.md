# ZX81 1 KB — blokkgrafikás gépi kódú váz

Állapot: **2026-12-25, emulátorban bizonyított referencia-váz**. Ez a
`ZX81 BLOKK FOGAS` játék egy paraméterezhető, Z80 gépi kódú váz, amely
1 KB ZX81 RAM-körülmények között fut. A következő, 16 KB-os lépés előtt
ez lesz a bázisváz és a bizonyítékok alapja.

## Őszinte hatókör

- A játék kódja gépi kód; BASIC futásidő és BASIC-játékmotor nincs benne.
  Nem a régi 16 KB-os `1 REM` / `2 SLOW` / `3 RAND USR` burkolatot használja.
- Nincs hang, és a ZX81 1 KB-os hardverkorlát miatt a képernyőfájl is
  ugyanabból az 1 KB RAM-ból él.
- Ez **paraméterezett referencia-váz**, nem az AI által szabadon feltalált
  motor, és nem közvetlen AI-kimeneti fájlsablon. A `build.py` csak az
  `EQU` paramétereket és a DFILE szövegsorait írja át, majd Pasmoval
  reprodukálja a referencia `.p`-t. Az AI-generálási és javítókör még nincs
  ehhez a vázhoz bekötve.
- A gép- és stílus-specifikus [AI prompt](AI_PROMPT.md) a prompt-first
  irányt rögzíti: a sablonok belső referenciaanyagok, a modell által
  adaptált forrás a kimenet, a végleges `.p`-t a célgép packagere készíti.
  A meglévő 16 KB-os generátor prompt-first átalakítása külön lépés.
- A bizonyíték ZEsarUX emulátorban készült. Valódi ZX81 hardveren nem
  teszteltünk, ezért nem állítjuk, hogy ott is bizonyított.
- A kanonikus `RETROHUB.html` nem módosult és nem épült újra. A
  [build-hiány](../BUILD_HIANY.md) miatt a kész HTML-t nem írtuk felül.

## Játék és irányítás

A játékos `O` karakter (karakterkód 52), a lefelé hulló blokk `*` karakter
(karakterkód 23). Alapértelmezésben 3 blokk elkapása nyer, 3 hibás blokk
veszít. A blokk oszlopa minden új blokkal `+3` modulo 32 lép; a sebesség
minden elkapás után csökken.

- `5`: balra
- `8`: jobbra
- `6`: indítás, illetve a nyert/vesztett állapotból újraindítás
- `7`: a bemeneti dekódoló ismeri, de a főciklus nem használja mozgásra

A címképernyő blokkgrafikás csíkot is tartalmaz (karakterkód 1). A HUD
mutatja a pontot és az életeket: `P:<pont> L:<életek>`.

## Paraméterek

Az alapértékek a `block_catcher.asm` elején láthatók:

| Paraméter | Alap | Jelentés |
|---|---:|---|
| `TARGET` | 3 | Ennyi elkapás kell a nyeréshez |
| `START_LIVES` | 3 | Ennyi hibát bír el a játék |
| `START_SPEED` | 4 | Kezdeti időzítési sebesség |
| `START_COL` | 15 | Kezdő oszlop, 0–31 |
| `BLOCK_TOP` | 2 | A blokk kezdő sora |
| `PLAYER_ROW` | 6 | A játékos sora |
| `BLOCK_STEP` | 3 | Oszlopléptés modulo 32 |
| `PLAYER_CHAR` | 52 | Játékos karakterkódja (`O`) |
| `BLOCK_CHAR` | 23 | Blokk karakterkódja (`*`) |
| `DELAY` | 65535 | Időzítési késleltetés |
| `DISPLAY_ROWS` | 8 | Fix vázérték; nem felülírható paraméter |

A `build.py --set NAME=VALUE` csak a fenti, felülírható paramétereket
fogadja. A `START_SPEED` legalább `TARGET` kell legyen, különben a
nehézségi csökkenés nullára vihetné a sebességet. A cím legfeljebb 32
ZX81-karakter lehet; a build a 0., 4. és 5. DFILE-sort frissíti.

## Méret és memória — bájtpontosan

A checked-in `block_catcher.p` pontosan **880 bájt**, SHA-256:

```text
ebd849e67e394cb49d8066d2d4ef57b4a559367388bed118d438ec63f9d4c66f
```

A betöltési cím `0x4009`; a ZX81 1 KB-os RAM-tartomány `0x4000–0x43FF`,
a `RAMTOP` kizárólagos végpontja `0x4400`.

| Szegmens | Cím/tartomány | Méret |
|---|---|---:|
| Indítóbájtok | `0x4009–0x403B` | 51 bájt |
| Játékkód | `0x403C–0x4226` | 491 bájt |
| Adatok, sorcím-tábla, szövegek | `0x4227–0x425E` | 56 bájt |
| Display file | `0x425F–0x4377` | 281 bájt |
| Változójelző | `0x4378` | 1 bájt |
| Kép vége (`last`) | `0x4379` | — |
| Verem teteje | `0x43F0` | 119 bájt szabad hely `last` után |
| `RAMTOP` | `0x4400` | 135 bájt szabad hely `last` után |

A display file 8 aktív sort és 16 explicit üres sort tartalmaz; egy sor
32 karakter plusz 1 sorvégjel, tehát a sorközt 33 bájt. A validátor
ellenőrzi a DFILE-fejlécet, a sorvégjeleket, a 8 sorcím-tábla bejegyzést,
a szegmensméretek összegét, valamint hogy a kép ne érjen a veremhez vagy a
`RAMTOP`-hoz. A `0x76` nem globális tiltás: REM-/adatpayloadban
előfordulhat; a DFILE sorvégjelei külön ellenőrzöttek. A LIST-elhetőség és
a betöltés/autostart külön ellenőrzendő.

## Fordítás és statikus tesztek

A repó gyökeréből:

```bash
PASMO=/path/to/pasmo python3 fejlesztes/zx81-1k/build.py \
  --output /tmp/block_catcher.p --sym /tmp/block_catcher.sym
cmp /tmp/block_catcher.p fejlesztes/zx81-1k/block_catcher.p

PASMO=/path/to/pasmo python3 fejlesztes/zx81-1k/test_static.py
python3 fejlesztes/zx81-1k/validate.py \
  fejlesztes/zx81-1k/block_catcher.p \
  fejlesztes/zx81-1k/block_catcher.sym
```

A default build bájtra azonos a checked-in `.p` és `.sym` fájlokkal.
A paraméteres példa:

```bash
PASMO=/path/to/pasmo python3 fejlesztes/zx81-1k/build.py \
  --set TARGET=2 --set START_LIVES=2 --set START_SPEED=3 \
  --set BLOCK_STEP=5 --title TESZT \
  --output /tmp/zx81-build-variant.p --sym /tmp/zx81-build-variant.sym
```

Ha Pasmo nincs telepítve, a checked-in kép validátora továbbra is fut;
a két fordítást igénylő teszt egyértelműen `skipped` állapotot ad.
A meglévő regressziós teszt is lefutott:

```bash
node fejlesztes/v9/teszt-mc-zx81.js
```

Eredménye: `MINDEN VAZ FORDUL`; a futás nem módosított repófájlt.

## Emulátoros bizonyíték

A proof ZEsarUX `14.0-RC - Zorro edition. 14 December 2026`, build
`1798188371`, `--machine ZX81 --zx8081mem 1` beállítással futott. A
betöltési formátum `.p`, a proof `--fastautoload`-gal töltötte be. A
végigjátszás ZRCP-n keresztül billentyűeseményeket és memóriát olvasott;
a képernyőképek a ZEsarUX `save-screen` parancsából származnak.

- [Címképernyő](evidence/title.png)
- [Kezdő játékállapot](evidence/game.png)
- [Bal perem: a játékos a 0. oszlopban](evidence/boundary.png)
- [Nyert állapot: `P:3 L:3`, `NYERTEL. GOMB`](evidence/win.png)
- [Vesztett állapot: `P:0 L:0`, `VEGE. GOMB`](evidence/lose.png)
- [Újraindítás nyerés után: `P:0 L:3`](evidence/restart.png)
- [Újraindítás vesztés után: `P:0 L:3`](evidence/restart-after-lose.png)

A `.scr` fájlok a nyers, 6912 bájt hosszú ZEsarUX-képernyőmentések; a
PNG-k 2×-os, 512×384 konverziók. A részletes rövid naplók az
[evidence/README.md](evidence/README.md) fájlban vannak.

A bizonyított állapotok:

- nyerés: `score=3 lives=3 player=21 block=21 y=6`, majd újraindítás:
  `score=0 lives=3 player=15`;
- vesztés: `score=0 lives=0`, majd újraindítás: `score=0 lives=3`;
- bal szél: `player_x=0`, a 6. sor 0. cellája `52` (`O`), tehát a
  peremnél nem tűnik el a játékos;
- paraméteres változat: a cím `TESZT`, a szövegek `2 FOGAS = NYER` és
  `2 HIBA = VESZTES`, induláskor `P:0 L:2`.

A proof futások emulátorsebessége: nyerés 100, vesztés 200, peremteszt
50. Ezek emulátoros eredmények, nem valódi hardveres bizonyítékok.
