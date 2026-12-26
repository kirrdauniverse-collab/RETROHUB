# ZX81 AI-generálási kör (v9.4.14)

A RETROHUB mostantól tőle függetlenül, cserélhető modellekkel tud
ZX81 játékot készíteni. A modell a meglévő RHAI rétegen át érhető el
(Pollinations/OpenRouter online, Ollama/LM Studio offline), a
felhasználó 🤖 AI beállítása szerint.

## Hogyan működik

1. FEJLESZTÉS > AI programozó fül, ZX81 gépen: „ZX81 AI játékkészítő"
   panel, kérés magyarul.
2. A modell a RHZX81.SYS tudásbázis-rendszerpromptot kapja
   (karakterkészlet, DFILE, LAST_K, CDFLAG/DF_SZ csapdák, minőségi
   elvárások), és egyetlen blokkban válaszol:
   - `zx81-template` JSON: bizonyított játékváz paraméterekkel
   - `basic`: teljes BASIC lista
   - `asm`: Z80 assembly ORG 16514-ről
3. Beépített fordítók: BASIC -> .p, Z80 assembler -> gépi kód
   REM-be ágyazva (1 REM / 2 SLOW / 3 RAND USR 16514), bizonyított
   rendszer-változó mintával (CDFLAG=64, terminált edit-sor,
   NXTLIN autostart, teljes display file).
4. A kész .p betöltődik a futó ZX81 emulátorba (z81LoadP), vagy
   letöltődik fájlként.
5. Fordítási hibánál a pontos hiba visszamegy a modellnek,
   legfeljebb 3 körben.

## Sablonok

- `labirintus`: a bizonyított LABIRINTUS.p gépi kódú motorja,
  eljárással generált pálya, visszaszámláló, szintek.
  Paraméterek: title, time, levelStep, minTime, wall, player, exit.
- `gyujtogetos`: BASIC csillaggyűjtögetős, blokkgrafikás címsávval,
  pontozással, idővel és életekkel. Paraméterek: `title`, `stars`
  (3–20), `time` (15–300), `lives` (1–9), `speed` (PAUSE 1–20).
  Egy aktív csillag van; az `A`/`B` koordináták és a `C` jelző
  explicit játéállapot, nem a display file bizonytalan `PEEK`-je.
- `pattogo`: BASIC PLOT pattogó labda.

## Bizonyíték (2026-12-13)

- A JS assembler a labirintus sablonból **bájtra azonos** .p-t
  készít az eredeti LABIRINTUS.p-vel (3262 bájt, gépi kód 2317).
- A BASIC fordító a demóra bájtra azonos a Python fordítóval.
- Szimulált modellválasszal a javítókör bizonyítva: hibás assembly
  -> hibaüzenet vissza -> sablon-JSON -> kész .p 2 körben.
- A generált „KINCSES LABIRINTUS" (45 mp) ZEsarUX-ban fut:
  screenshots/zx81gen-01-title.png, zx81gen-02-maze.png.
- Gyűjtögetős sablon ZEsarUX-ban fut, idő számol:
  screenshots/zx81gen-04-gyujtogetos-jatek.png.
- Pollinations valódi hívás ezen a gépen nem sikerült: az IP
  ingyenes kerete kimerült (402 FREE_LIMIT, éjfél UTC-kor reset).
  Sanyi gépén, saját IP-ről vagy kulccsal ez nem korlát.
- RETROHUB.html böngészőben nem futott ebben a körben (nincs
  headless böngésző a gépen); mind a 20 scriptblokk
  `node --check` szintaxisa rendben, a beágyazott modul bájtra
  azonos a fejlesztes/v9/zx81gen.js forrással.

## Korlátok

- Szabad assemblynél a modell minősége dönt; a javítókör a
  fordítási hibákat javítja, a logikai hibákat nem.
- A sablonok száma 3; új platform (Spectrum) ugyanezzel a
  módszerrel következik, Sanyi sorrendje szerint.
- VB81/valódi gépen az új .p-k nem teszteltek, csak ZEsarUX-ban;
  a rendszer-változó minta a VB81-ben bizonyított MUSE81-é.

## v9.4.15 — 9 új játékváz (2026-12-13)

Sanyi kérése: nagy rakás váz, változtatható klisékkel. A 3 régi
(labirintus, gyujtogetos, pattogo) mellé 9 új paraméterezhető
BASIC váz került a RHZX81 modulba, összesen 12 sablon. Források:
fejlesztes/v9/vazak-szimulator.js, vazak-kaland.js, vazak-akcio.js
(a zx81gen.js-be ágyazott kód ezekkel azonos, basicToP injektálva).
A rendszerprompt (RHZX81.SYS) minden vázat és paramétereit leírja,
és kifejezetten kéri a modellt a klisék változtatására (cím, téma,
pálya, sebesség, nehézség, karakterek).

- Szimulátorok: autos (kormány, sebesség, akadályok, céltávolság),
  vonatos (fékezés, megállás állomási zónában), repulos (magasság,
  gáz, leszállás).
- Kaland: kaland (szöveges, 8 helyszín, kulcs, zárt ajtó, témák:
  var/barlang/urhajo), grafikus_kaland (5 rajzolt jelenet,
  tárgygyűjtés), platform (ugrás gravitációval, csillagok, zászló).
- Akció: pacman (labirintus, pontok, üldöző szellem, 3 pálya),
  galaga (lövöldözős, mozgó alakzat, hullámok), donkey (gerendák,
  létrák, guruló hordók).

Bizonyíték: minden váz alap- és eltérő paraméterezéssel is .p-re
fordult (2,8–9,6 KB), ZEsarUX-ban futott, képernyőképek:
screenshots/vazak-*.png (9 db, játék közbeni állapot), DFILE-
ellenőrzéssel. Integráció után autos/platform/pacman az egyesített
modulból újra emulátorban ellenőrizve. Mind a 20 scriptblokk
node --check szintaxisa rendben; a beágyazott modul bájtra azonos
a fejlesztes/v9/zx81gen.js forrással.

Korlátok: a vázak ZX81 BASIC-ben íródtak, SLOW módban lassabbak a
gépi kódú labirintusnál (képkockánként kevés PRINT AT-re szorítva,
játszható tempó); az autos útja nem soronként kanyarog, hanem
egészben tolódik; vonatos/repulos győzelem-útja kódszinten
ellenőrzött, emulátorban a vereség-utak és több győzelem bizonyított.
VB81/valódi gépen nem tesztelt. A RETROHUB.html böngészőben ebben
a körben sem futott (nincs headless böngésző).

## v9.4.29 — prompt-first generálás és bizonyított gyűjtögetős kör
(2026-12-25)

A `zx81gen.js` most optional `zx81-plan` JSON blokkot is elfogad.
A terv normalizálása, a ZX81 16 KB korlátellenőrzés és az
egyszerűsítési jegyzetek, a vázjavaslat, a grafikai terv, a statikus
ellenőrzés, a kódszármazás és az őszinte jelentés külön lépések.
A modell választhat `zx81-template`, `basic` vagy `asm` blokkot;
a sablon referens/promptanyag, nem kimeneti `.p` fájl. A javítókör
alapértelmezésben 3, legfeljebb 5 kör. A betöltés önmagában nem
bizonyíték: a proof állapot alapértelmezésben `not-run/not-run`.

A `0x76` nem globális tiltott bájt. REM/Data sorban szerepelhet;
nem kell listázható programként megjeleníteni. Betöltés után a
SAVE/NXTLIN autostart, illetve a `0/0` jelzés utáni `RUN` vagy
`RANDOMIZE USR xxxxx` a megfelelő indítási mód.

### Gyűjtögetős váz

A `gyujtogetos` blokkgrafikás/inverz címsávot, pontozást, időt,
életeket és beállítható sebességet ad. A korábbi display-file
`PEEK` ütközésellenőrzés helyett egy aktív csillag `A`/`B`
koordinátái és a `C` jelző határozzák meg a gyűjtést; így a
képernyőfájl átrendeződése nem változtatja meg a játékszabályt.

### Emulátoros bizonyíték (nem valódi hardver)

ZEsarUX 14.0-RC, Zorro edition, 14 December 2026, build
`1798219414`, `--machine ZX81 --zx8081mem 16` beállítással.
A ZRCP `send-keys-ascii` billentyűzet és a BASIC változók
olvasása szerinti végigjátszás:

- `screenshots/zx81-workflow-gyujtogetos-play.p`: 2331 bájt,
  59 BASIC sor, SHA-256
  `b4732538680318b20063ac202dc1fefe1e61bcb1bcd4a88284a93504861e174e`.
  A játék `S=0 -> 1 -> 2 -> 3` állapotokat ért el; a győzelem
  képernyője: `MIND MEGVAN. IDO: 278`, `UGYES VOLTAL`.
  Képek: `zx81-workflow-gyujtogetos-title.png`,
  `zx81-workflow-gyujtogetos-game.png`,
  `zx81-workflow-gyujtogetos-win.png`.
- `screenshots/zx81-workflow-gyujtogetos-lose.p`: 2330 bájt,
  59 BASIC sor, SHA-256
  `5e123e9d4d9664c9076bf19b219d1b5dfd2dfe5ba84a2f6835d4205f1431cf8b`.
  `time=15`, `lives=2`, `speed=1`: az első időlejárat után
  `L=1` és új `T=15`; a második után `LEJART AZ IDO. PONT: 0`.
  Újraindítás után `L=2`, `S=0`, futó idő és játék képernyő.
  Képek: `zx81-workflow-gyujtogetos-life-lost.png`,
  `zx81-workflow-gyujtogetos-lose.png`,
  `zx81-workflow-gyujtogetos-restart.png`.

A fenti eredmények kizárólag ZEsarUX-emulátorban bizonyítottak.
Valódi ZX81 hardveren, VB81-ben és böngészős RETROHUB-futásban
ez a kör nem bizonyított. A HTML ellenőrzése: 22 scriptblokk
`node --check` szintaxisa rendben; a beágyazott modul megegyezik
a `fejlesztes/v9/zx81gen.js` forrással, és a workflow tesztek
lefutottak. A korábbi sablonok regressziós fordítása:
`MINDEN VAZ FORDUL`; a `pattogo` regressziós futtatásban a
`REGRESSZIO` cím látható, `ERR_NR=FF`, és az `X`/`Y` labdapozíció
változott.
