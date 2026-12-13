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
- `gyujtogetos`: BASIC csillaggyűjtögetős, pont + idő.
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
