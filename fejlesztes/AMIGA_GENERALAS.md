# Amiga AI-generálási kör (RHAMIGAGEN) — v9.4.28

A ZX81 → Spectrum → TVC → C16 → C64 felfelé portolás elve szerint az
Amiga (A500/A1200) a következő platform. A v9.4.26-os 9 vázas részhalmaz
után a v9.4.28 **mind a 21 RETROHUB-műfajt** tartalmazta gépi kódú
(68000) vázként; a további fejlesztés a készletet **23 vázzal** bővítette
Ponggal és pixel painttel, valamint A500/A1200 AI-profilokat adott.
A motor az Amiga hardverét használja ki, nem csak karakterrácsot rajzol.

## Mit tud a motor

- Saját kétmenetes **68000 assembler** (`fejlesztes/v9/amigagen.js`):
  move/movea/moveq/lea/pea, ALU (+a/i/q), mulu/muls/divu/divs,
  shiftek, bitműveletek, bra/bsr/bcc/dbra, jmp/jsr/rts/rte,
  movem.l, dc/ds/even/org/equ, címkék kettősponttal és anélkül,
  kifejezések ($hex, %bin, <<, >>, &, |).
- **Bootblock ADF író**: 901120 bájtos lemezkép, `DOS\0` jel, egyes
  komplemens checksum, a bootkód trackdisk TD_READ + exec DoIO
  segítségével a payloadot $30000 chip RAM-ba tölti és elindítja.
  AmigaDOS fájlrendszer nincs a lemezen — bekapcsoláskor indul.
- **Denise 4 bitplane, 16 szín** (320×256 PAL, 40×32 karakterrács
  saját 8×8 fonttal, ASCII 32–95, ékezet nélkül; bitplane chip
  RAM-ban $50000–$57800). A karakterek színe tartalom szerint
  változik (fal, platform, csillag, pénz, szörny, fa, víz…).
- **Copper**: raszter-gradiens a háttérszínen teljes magasságban,
  HUD alatti finom-scroll split (BPLCON1, `scroll_set`), alsó
  státuszsáv, betöltő szivárvány (loadingScreen opció).
- **Blitter**: `blit_rect` téglalap-kitöltés mind a 4 síkon és
  `blit_bob` cookie-cut BOB (16 px széles, 4 sík, maszkkal) —
  az FPS perspektíva-falai, a thirdperson útja és a repulos
  repülője blitterrel rajzolódik.
- **Hardver sprite** címképernyőn (sprites opció) és játékban
  (`sprite_set`/`sprite_hide`): FPS célkereszt, tycoon/settlers
  kurzor.
- **Paula 4 csatorna**: effektek a 0. csatornán (sfx_hit/bad/win,
  zaj-effekt), zene az 1–3. csatornán (dallam + basszus + arp,
  `music` opció, alapból be, wait_vbl-ben léptetve).
- CIA billentyűzet (QAOP + SPACE + nyilak + ESC + RETURN, nyers
  kódok; a `key_down` segéd d0-felülírási hibája javítva) és
  joystick port 2 (JOY1DAT + tűz $BFE001), cím- és végképernyő,
  HUD, térkép-segédek, háttérminták, beállításképernyő.
- Panel az Amiga oldalon: generálás RHAI-n keresztül 3 körös
  javítási körrel, `.adf` letöltés, sablonválasztó mind a 23
  vázra, DF0-behelyezési kísérlet a beépített magba őszinte
  visszajelzéssel.
- A modell `amiga-template` JSON-t vagy 68000 `asm` blokkot adhat;
  `engine:"basic"` őszinte hibával elutasítva, ismeretlen műfaj
  hibát ad a meglévő sablonok listájával.

## A 23 váz

Korábbi 9: labirintus, galaga, pacman, snake, breakout, autos,
sokoban, platform, szamologep.

v9.4.28-ben portolt 12 (felfelé, a Spectrum/C64 műfajkészletből):

- **fps**: belső nézetes folyosó, blitter perspektíva, idegenek
  útvonalkereséssel, sprite célkereszt, minimap; opciók aliens,
  weapon (pistol/shotgun/laser), pickups, minimap, goal.
- **thirdperson**: hátulnézetes sávos út, közeledő forgalom,
  copper scroll-lengés; opciók traffic, coins, weapon, distance.
- **donkey**: gerendák, létrák, guruló hordók, ugrás, hercegnő;
  opciók barrels, ladders.
- **repulos**: oldalnézetes repülős, blitter BOB repülő, görgetett
  terep finom scrollal, bombázás; opciók enemies, fuel, bombs,
  distance.
- **dungeon**: kazamata, üldöző szörnyek, kard, kulcs + zárt ajtó,
  kincs, ital, szintek; opciók monsters, treasure, levels.
- **rpg**: világ térkép városokkal, véletlen harc menüvel, XP,
  szintlépés; opciók goal, encounters.
- **kaland**: szöveges kaland 6 helyszínnel, választások, tárgyak,
  troll, kincs; opciók theme, rooms.
- **vonatos**: vonat sínpályán, váltók, állomási rakomány;
  opciók cargo, speed.
- **openttd**: közlekedési tycoon építéssel és vonat-bevétellel;
  opciók goal, vehicles.
- **settlers**: település-építő erőforrás-láncokkal és
  eseményekkel; opciók goal, resources, events.
- **naptar**: naptár app szökőévvel, napjelöléssel; year, month.
- **szovegszerkeszto**: szövegszerkesztő gépeléssel, kurzorral,
  számlálókkal; opció text.
- **pong**: két ütő, AI ellenfél, pontszám, életek, időzítő és
  célpontszám; Q/A függőleges, O/P vízszintes mozgás, ESC kilépés.
- **paint**: hardver-sprite kurzor, 9 szín, SPACE pont és RETURN
  vonal rajzolása, Q/A/O/P mozgás, ESC kilépés.

Globális opciók minden vázra: `loadingScreen`, `background`
(stars/checker/grid/dots), `settings`, `sprites`, `music`.

## Bizonyíték (2026-12-15)

- `node fejlesztes/v9/teszt-amiga.js`: 21 váz × 6 paraméterezés,
  ADF méret/DOS jel/checksum/gyökérmutató, compileReply utak,
  assembler regressziók, motor-elemek (4 bitplane, copper scroll,
  blitter, Paula zene, sprite) — 152 ellenőrzés zöld.
- Regresszió: modellválasztó 71, C64 21 váz, C16 21 váz, TVC
  21 váz, Spectrum MC 21 váz, ZX81 MC — mind zöld.
- Szimulátor (`fejlesztes/v9/ami-sim.py`, saját 68000 + chipset
  szimulátor: copper/bitplane/sprite/blitter/Paula-regiszterek,
  CIA billentyűzet, joystick): mind a 21 váz cím- és
  játékképernyője billentyű-scripttel
  (`screenshots/amiga-v927/contact-*.png`), mozgás/pontgyűjtés,
  BOB repülő, zene periodus-írások mind a 4 Paula-csatornán.
  A v9.4.26-os 9 váz fs-uae A500 + Kickstart 1.3 bizonyítása
  (`screenshots/amiga/`) továbbra is érvényes a bootblockra.
- Külső modell: OpenRouter free modell 2. körben érvényes
  dungeon sablont adott (SOTET VAR, monsters 6, levels 5, zene,
  sprite, betöltő, beállítás), az ADF szimulátorban fut
  (`proba-amiga-v927/`, `screenshots/amiga-v927/ai-sotet-var.png`).
  Az első kör válasza kódblokk nélküli volt, a javítási kör
  hibajelzése után javított — ez a generálási kör bizonyítéka.

## Őszinte korlátok

- A vázak paraméterezett motorok, nem szabad kódgenerálás és nem
  megértés; az asm út létezik, de modell által írt szabad asm
  emulátorban nem bizonyított.
- A szöveges vázak karaktergrafikája 40×32 rács, ékezetek nem
  jelennek meg; az FPS/thirdperson/autos/settlers váz v9.4.28 óta
  pixel primitívekkel rajzol (lásd lent), de továbbra sem
  textúrázott valódi 3D.
- A finom scroll az egész játékteret tolja (nincs külön
  réteg-scroll/dual playfield); a repulos/thirdperson jelenet
  újrarajzolása valós gépen 50 fps-re nincs mérve.
- Valódi Amiga hardveren a v9.4.28 nem tesztelt; Paula hang
  füllel nem ellenőrzött; valódi joystickkal nem próbált (a
  dekódolás a SAE forrásból levezetett, billentyűzet bizonyított).
- A RETROHUB beépített SAE magjában böngészős futtatás nem
  bizonyított (headless Chrome WebGL korlát); a panel DF0-kódja
  megvan, élő próba Sanyi gépén hátravan.
- OpenTTD vonatai csak vízszintesen követik a sínt; settlersben
  az út-kapcsoltság építéskor dől el; naptár jelölései egy évre
  élnek; szerkesztőben nincs mentés.

## v9.4.28 — pixel primitívek, részletes autós/FPS/Settlers

Sanyi kritikája alapján (az autós játék kockás volt, az Amigát
jobban ki kell használni, felfelé fejlesztés): a motor új pixel
primitíveket kapott 68000 gépi kódban — `plot_px`, bájt-maszkos
`hline_px`, `rect_px`, sakktábla `dither`, Bresenham `line_px`,
`trap_px`/`trap_dith` trapéz és háromszög, `disc_px` korong.
A copper-gradiens 8 soros sávokkal simább, a paletta gazdagabb,
a Paula zene 64 lépéses, pulzus/fűrész hullámokkal és
hangerő-burkológörbével szól mind a 4 csatornán.

- **thirdperson**: OutRun-szerű jelenet — színátmenetes ég,
  nap, felhők, hósapkás hegyek parallaxis-szal, mozgó fűsávok,
  sima élű út piros-fehér rumble szegéllyel és méreteződő
  sávjelzőkkel, út menti fenyők/táblák, részletes forgalmi autók
  és hős autó (spoiler, lámpák, rendszámtábla, kipufogó).
- **autos**: textúrázott aszfalt, padka, fák/bokrok, bóják/
  barikád/olajfolt, részletes felülnézetes autó, műszerfal-sáv.
- **fps**: textúrázott sci-fi folyosó (gerendák, lámpasor,
  csempepadló, panel/tégla oldalfalak dither árnyékolással,
  ajtós hátsó fal), részletes idegen (szarvak, karmok, fogak,
  seb), három részletes fegyver nézetmodell torkolattűzzel,
  HUD sávok, keretes radar, rajzolt célkereszt.
- **settlers**: rajzolt 8×8 csempék betűk helyett (háromféle fa,
  hósapkás hegy, hullámos folyó, homokút, ház kéménnyel,
  favágó rönkökkel, kőbánya daruval, farm terménysorokkal).

Bizonyítás: `teszt-amiga.js` 160 ellenőrzés zöld, mind a 21 váz
cím- és játékképernyője `screenshots/amiga-v928/` alatt
(ami-sim szimulátor), ADF-ek `proba-amiga-v928/` alatt. Külső
modell: OpenRouter free modell első körben érvényes thirdperson
sablont adott (SZAGULDAS 928, traffic 8, laser, distance 4000),
az ADF szimulátorban fut. Őszinte korlát: a pixelrajzolás CPU
költsége nagy, valódi A500-on az autós/FPS vázak 50 fps-e nem
bizonyított (inkább 5–10 fps reális), az FPS gépi kódja a
kifejtett panelek miatt 81 692 bájt, a Settlers térkép
kirajzolása induláskor lassú; valódi hardver és SAE böngészős
próba továbbra is hátravan.

## A500/A1200, Pong és pixel paint — aktuális bizonyíték

- `node fejlesztes/v9/teszt-amiga.js`: 23 váz × 6 paraméterezés,
  ADF/bootblock ellenőrzés, A500/A1200 metaadatok, `compileReply`
  és korlátozott `generate` javítókör; mind a 23 váz mindkét
  AI-profillal — 419 ellenőrzés zöld.
- `python3 fejlesztes/v9/teszt-amiga-runtime.py`: determinisztikus
  `ami-sim` tesztek a Pong ütőütközéseire, pontszámra, életekre és
  billentyű-bitekre; a paint pont/vonal bitplane-írásaira, szín- és
  koordináta-kezelésre. A folyamatos billentyűvezérelt próba a fő
  ciklusban is ellenőrzi a mozgást, rajzolást és ESC-visszatérést.
  Ez szimulátoros bizonyíték, nem teljes játék-végigjátszás és nem
  valódi hardver.
- `node fejlesztes/v9/teszt-amiga-html.js`: a forrás és a beágyazott
  Amiga/engine script pontos egyezése, valamint JavaScript-szintaktika.
- Az A500/A1200 választó az AI-kimenet profilját jelöli. A tényleges
  SAE modellt a meglévő Kickstart 1.3/3.1 kapcsoló választja
  (A500/68000, illetve A1200/68020). A sablonok 68000-kompatibilis
  kódot használnak; natív AGA/68020, FS-UAE/UAE, böngészős SAE,
  képernyőkép és valódi Amiga hardveres bizonyíték a két új vázra
  nem készült.
