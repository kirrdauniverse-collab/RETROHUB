# Amiga AI-generálási kör (RHAMIGAGEN) — v9.4.26

A ZX81 → Spectrum → TVC → C16 → C64 felfelé portolás elve szerint az
Amiga (A500) a következő platform. Őszintén: a 21 RETROHUB-műfajból
**9 bizonyított részhalmaz** készült el ebben a lépcsőben, nem mind a 21.

## Mit tud

- Saját kétmenetes **68000 assembler** (`fejlesztes/v9/amigagen.js`):
  move/movea/moveq/lea/pea, ALU (+a/i/q), mulu/muls/divu/divs,
  shiftek, bitműveletek, bra/bsr/bcc/dbra, jmp/jsr/rts/rte,
  movem.l, dc/ds/even/org/equ, címkék kettősponttal és anélkül,
  kifejezések ($hex, %bin, <<, >>, &, |).
- **Bootblock ADF író**: 901120 bájtos lemezkép, `DOS\0` jel, egyes
  komplemens checksum, a bootkód trackdisk TD_READ + exec DoIO
  segítségével a payloadot $30000 chip RAM-ba tölti és elindítja.
  AmigaDOS fájlrendszer nincs a lemezen — bekapcsoláskor indul.
- Közös 68000 motor: copper 320×256 PAL kijelző 2 bitplane-nel,
  40×32 karakterrács saját 8×8 fonttal (ASCII 32–95, ékezet nélkül),
  raszter színsáv, Paula 0. csatorna négyszögjel effektek és
  győzelmi dallam, CIA billentyűzet (QAOP + SPACE + nyilak + ESC +
  RETURN, nyers kódok), joystick port 2 (JOY1DAT + tűz $BFE001),
  cím- és végképernyő, HUD, térkép-segédek, háttérminták,
  beállításképernyő, hardver sprite a címképernyőn.
- Panel az Amiga oldalon: generálás RHAI-n keresztül 3 körös
  javítási körrel, `.adf` letöltés, labirintus sablon gomb,
  DF0-behelyezési kísérlet a beépített magba őszinte visszajelzéssel.
- A modell `amiga-template` JSON-t vagy 68000 `asm` blokkot adhat;
  `engine:"basic"` őszinte hibával elutasítva, ismeretlen műfaj
  (pl. fps) hibát ad a meglévő sablonok listájával.

## A 9 váz

labirintus (pontok, üldöző szellem, kijárat), galaga (űrhajós
lövöldözős), pacman (3 szellem, erő-csillag), snake, breakout,
autos (görgő út), sokoban (doboztolás), platform (gravitáció,
csillagok, zászló), szamologep (billentyűzetes számológép).

Globális opciók minden vázra: `loadingScreen`, `background`
(stars/checker/grid/dots), `settings`, `sprites`. Vázspecifikus
opciók pl. galaga: twoPlayer, bonusLevel, coins, wavePattern sine;
platform: instructions, collectibles, enemies, goal.

## Bizonyíték (2026-12-15)

- `node fejlesztes/v9/teszt-amiga.js`: 9 váz × 6 paraméterezés,
  ADF méret/DOS jel/checksum/gyökérmutató, compileReply utak,
  assembler regressziók — 68 ellenőrzés zöld.
- fs-uae 3.1.66, A500, Kickstart 1.3: mind a 9 váz cím- és
  játékképernyője lefotózva (`screenshots/amiga/contact-*.png`).
- Billentyűzet xdotool-lal: SPACE-indítás, labirintus QAOP mozgás
  pontgyűjtéssel (SCORE 10), számológép gépelés 12+34=46.
- Külső modell: OpenRouter free modell 2. körben érvényes sablont
  adott, az ADF fs-uae-ben fut (`proba-amiga-2026-12-15/`).
  Pollinations egyenleg üres volt, őszintén rögzítve.

## Őszinte korlátok

- Csak 9/21 műfaj; hiányzik többek között fps, thirdperson,
  openttd, settlers, kaland, donkey, dungeon, rpg, vonatos,
  repulos, naptar, szovegszerkeszto. Következő lépcső ezek portolása.
- A vázak paraméterezett motorok, nem szabad kódgenerálás és nem
  megértés; az asm út létezik, de modell által írt szabad asm
  emulátorban nem bizonyított.
- Karaktergrafika 40×32 rács, ékezetek nem jelennek meg.
- Valódi Amiga hardveren nem tesztelt; Paula hang füllel nem
  ellenőrzött; valódi joystickkal nem próbált (a dekódolás a SAE
  forrásból levezetett, billentyűzet bizonyított).
- A RETROHUB beépített SAE magjában böngészős futtatás nem
  bizonyított (headless Chrome WebGL korlát); a panel DF0-kódja
  megvan, élő próba Sanyi gépén hátravan.
