# RETROHUB TVC AI-generálási kör (v9.4.19)

Felfelé portolás ZX81 → Spectrum → **Videoton TVC 64K** (Sanyi szabálya,
2026-12-14): a Spectrum gépi kódú műfajai TVC-n is megvannak gépi kódban,
a TVC erősségeivel bővítve. BASIC váz TVC-n nincs; a közvetlen
`compileReply` elutasítja az `engine:"basic"` kérést, a strukturált terv
pedig gépi kódra egyszerűsíti és naplózza. Minden váz Z80 gépi kód.

## Mi készült

- `fejlesztes/v9/tvcgen.js` — **RHTVC modul**, beágyazva a
  `RETROHUB.html`-be, panel a TVC gép oldalán (`mid === 'tvc'`).
- **22 gépi kódú váz (19 játék + 3 app)**: gyujtogetos, labirintus,
  platform, galaga, pacman, fps (oszloponkénti sugárvetés), thirdperson,
  openttd, settlers, kaland, autos, sokoban, snake, donkey, breakout,
  dungeon, rpg, vonatos, repulos, naptar, szovegszerkeszto, szamologep.
  Paraméterek: title, time, difficulty, speed, lives, sound, színek
  (paper/wall/accent/ink/border 0-7), műfaj-specifikus extrák.
- **Közös Z80 motor** minden vázban: lapozás ($90: U0/U1 kód, VID
  videó, U3 puffer/verem), 4 színű 256×240 grafika programozható
  palettával (16 szín, nincs attribútumütközés), 32×24 szöveg,
  csempekészlet, címképernyő, HUD (pont/élet/idő), QAOP+SPACE+R+ESC+
  ENTER+szám billentyűmátrix, **hanggenerátor** (port 4/5/6,
  hangmagasság + hangerő, dallamok és hangeffektek — nem beeper),
  50 Hz képkocka-szinkron, térkép-puffer, győzelem/vereség, ESC
  kilépés BASIC-be.
- **Fordító**: a RHZX81 Z80 assemblere újrahasználva (közös motor),
  ORG $1A03, BASIC betöltősor `10 PRINT USR(6659)`, autostart.
  Kimenet **.cas** (emulátor) és **.wav** (valódi gép, magnóbetöltés,
  ROM-időzítésű FSK, szektoronkénti CRC — a MUSE TVC port
  `build.py`-jának portolása).
- **Tudásbázis rendszerprompt**: TVC hardver (lapozás, VRAM-formátum,
  paletta, hanggenerátor képlete, billentyűmátrix, csapdák) +
  sablonlista. Generálási kör: modell → sablon/asm → fordítás →
  hiba esetén visszajelzés, legfeljebb 3 kör. Cserélhető modellek a
  meglévő RHAI rétegen át (Pollinations/OpenRouter online,
  Ollama/LM Studio offline).
- `TVC_64K_PROFILE`: a lapozott 64K nem lineáris kócterület; a kód
  `$1A03–$7FFF` tartományban marad, ORG/CAS/kódvég statikusan ellenőrzött.
- Új `gyujtogetos_mc`: 1–5 pálya, 0–2 Z80-ellenfél, 3–20 kötelező
  csillag, pályánként 4 bónuszcsillag; minden csillag elérhető.
- Strukturált `tvc-plan`, sablonjavaslat, korlátos javítási kör és
  külön emulátor/hardver proof mezők. `sound:false` lapos/nested
  opcióban is kikapcsolja a hanggenerátort.

## Bizonyíték (2026-12-14, akkor 18 váz)

- `node fejlesztes/v9/teszt-tvc.js`: mind a 18 váz fordul három
  paraméterezéssel, CAS fejléc/autostart/méret és WAV szerkezet OK,
  átlagos gépi kód ~2,9 KB/váz.
- Szimulátor: mind a 18 CAS futott a MUSE TVC port saját
  TVC-szimulátorában (`tvcsim`, lapozás + VRAM + billentyűmátrix +
  hangportok), billentyűscripttel (indítás, QAOP, SPACE, számok),
  cím- és játékképernyőképekkel: `screenshots/tvc/*-title.png`,
  `*-game.png`, összesítő `contact-game.png`. Hang minden váznál
  megszólalt a szimulátor hangnaplójában.
- WAV visszafejtve ellenőrizve (a MUSE TVC `verify_wav.py`-jával):
  fejléc- és szektor-CRC rendben, payload bitre egyezik a CAS-szal.
- Külső modell próba (`proba-tvc-ai-2026-12-14/`): a RHTVC
  `generate()` köre Pollinations modellel (HTTP 200, 5,6 s) FPS
  sablont választott űrállomás-címmel, a generált .cas szimulátorban
  elindult, FPS nézet képernyőképpel bizonyítva.

## 2026-12-26 statikus és workflow ellenőrzés

- `node fejlesztes/v9/teszt-tvc.js`: mind a 22 váz fordult három
  paraméterezéssel; CAS/autostart/méret, WAV, ORG, hangkapcsoló és a
  gyűjtős pályák flood-fill elérhetősége ellenőrizve. Átlag gépi kód
  3366 bájt.
- `node fejlesztes/v9/teszt-tvc-workflow.js`: tervparseolás, nested
  opciók, javítási körök, proof-státuszok és 22 vázbuild: MINDEN TESZT OK.
- Ezek statikus/Node-ellenőrzések. Új TVC-szimulátoros képernyőkép,
  végigjátszás vagy valódi TVC-hardveres bizonyíték ebben a körben
  nem készült; a fenti tvcsim/WAV-eredmények a korábbi 18 vázas
  állapotra vonatkoznak.

## Őszinte korlátok

- A modell sablont paraméterez, nem szabad kézzel ír Z80-at (ez a
  RETROHUB tervezett működése); a próba válasza a színeket szövegként
  adta meg, azt a fordító figyelmen kívül hagyta.
- A generált .cas alapértelmezésben letöltődik (.wav valódi géphez is);
  ha a host `__rhTvcLoadCas` hookot ad, azt használja. A TVC mag
  betöltési útjának teljes bekötése és bizonyítása még hátra van.
- Valódi TVC hardveren és teljes emulátorban (ep128emu/freeTVC)
  nem tesztelt; a szimulátor nem emulálja a ROM-ot, a CRTC
  időzítését és a magnóbemenetet. A hang füllel nem ellenőrzött.
- Az FPS sugárvetés durva (32 sugár, 4 szín, nincs textúra), a
  thirdperson és a szimulátor-vázak egyszerűek a Spectrum
  megfelelőikhez képest is.
- A betűkészlet a MUSE TVC port 8×8 fontja: szögletes, ékezet nélkül.
