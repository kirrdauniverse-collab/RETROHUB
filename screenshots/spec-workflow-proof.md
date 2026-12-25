# ZX Spectrum 16K gyujtogetos — emulátoros proof

Dátum: 2026-12-25. Emulátor: ZEsarUX 14.0-RC, Zorro edition,
14 December 2026, build `1798219414`, `--machine 16k`.
Ez kizárólag emulátoros bizonyíték; valódi Spectrum hardveren
nem készült teszt.

## Gépi kódú váz (`gyujtogetos_mc`)

Győzelmi fájl: `spec-workflow-gyujtogetos-mc-win.tap`
- paraméterek: `title=TESZT`, `stars=3`, `time=250`, `lives=2`,
  `speed=9`, `fixedStar=true`, `starX=18`, `starY=12`
- `.tap`: 2991 bájt; gépi kód: 2880 bájt; BASIC loader: 61 bájt
- `ORG 24576`, kód vége: 27456 (`< 32768`), `BUF 32000`
- SHA-256: `ef3585dc9b1af56a3b3d5251fd232702fe78f0c1fa40073636b643ea147f2f0b`
- bizonyított lépések: címképernyő, indítás, `P` mozgás,
  `SCORE 0 → 1 → 2 → 3` három külön átlépéssel, `MIND MEGVAN!`
  és `R = UJ JATEK` képernyő. Egy helyben állva nem jár ismételt pont.
- képek: `spec-workflow-gyujtogetos-mc-{title,start,score-01,score-02,win}.png`

Vesztési/újraindítási fájl: `spec-workflow-gyujtogetos-mc-lose.tap`
- paraméterek: `time=15`, `lives=2`, `speed=1`, távoli rögzített csillag
- `.tap`: 2990 bájt; gépi kód: 2879 bájt; `ORG 24576`, kód vége: 27455
- SHA-256: `c8ddb75d6d21fe4bc38db93579d40f4bd74eb98ab82d4017901f041140854609`
- bizonyított lépések: `TIME` csökken, élet `2 → 1` friss `TIME=15`
  állapottal, második időjárás után `LEJART AZ IDO`, majd R után
  `LIVES=2`, `SCORE=0`, futó időzítő.
- képek: `spec-workflow-gyujtogetos-mc-{lose-title,lose-start,life-lost,lose,restart}.png`

## BASIC váz (`gyujtogetos`)

Győzelmi fájl: `spec-workflow-gyujtogetos-basic-win.tap`
- `.tap`: 2461 bájt; BASIC program: 2436 bájt, 62 sor
- SHA-256: `72fd5a2e74cf8c80eb825839ca16cb6629687251d1fc56ac973889c13e612daa`
- bizonyított lépések: címképernyő, `8/5` irányítás, `P:0 → 1 → 2 → 3`,
  `MIND MEGVAN!`; a forrás `OQ`, `oq` és `5678` bemenetet is elfogad.
- képek: `spec-workflow-gyujtogetos-basic-{title,start,score-01,score-02,win}.png`

Vesztési/újraindítási fájl: `spec-workflow-gyujtogetos-basic-lose.tap`
- `.tap`: 2460 bájt; BASIC program: 2435 bájt, 62 sor
- SHA-256: `8c6593ea91ddde63e56b31d0d08ff415e7774c9c90ece35951d8c6d55513c2cc`
- bizonyított lépések: időjárás, élet `2 → 1`, végső
  `LEJART AZ IDO`, R után `P:0 I:15 L:2`.
- képek: `spec-workflow-gyujtogetos-basic-{lose-title,lose-start,life-lost,lose,restart}.png`

A BASIC OCR néha a HUD számjegyeit duplikálja (például `L:22`);
a döntő állapotokat a teljes képernyőszöveg és a visszaálló
`I:15 L:1` / `P:0 I:15 L:2` kombinációja igazolja.

## Még nem bizonyított

- valódi ZX Spectrum 16K hardver;
- hang füllel vagy felvétellel ellenőrzése (a BEEP kód jelen van);
- böngészős RETROHUB panel futása (csak Node-szintaxis és modul-ellenőrzés).

A bizonyító fájlok a jelenlegi forrásból újragenerálva bájtpontosan
azonosak a lejátszott TAP-okkal. A sablon paraméterezett reference
engine; nem állítjuk, hogy a modell szabadon találta fel a motort.
