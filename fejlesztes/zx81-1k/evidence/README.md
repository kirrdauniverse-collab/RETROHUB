# ZX81 1 KB proof anyagok

A proof kép a `/tmp/game1k-balanced.p` volt, amely bájtra azonos a
`../block_catcher.p` checked-in referenciafájllal. Ez nem AI-kimeneti
fájlsablon; a prompt-first szerepet a `../AI_PROMPT.md` írja le. Mindkettő
SHA-256:

```text
ebd849e67e394cb49d8066d2d4ef57b4a559367388bed118d438ec63f9d4c66f
```

Az emulátor: ZEsarUX `14.0-RC - Zorro edition. 14 December 2026`, build
`1798188371`, `--machine ZX81 --zx8081mem 1`. Minden eredmény
emulátoros; valódi hardveres teszt nem történt.

## Képernyőmentések

| Állapot | Nyers `.scr` | PNG |
|---|---|---|
| Cím | [title.scr](title.scr) | [title.png](title.png) |
| Kezdő játék | [game.scr](game.scr) | [game.png](game.png) |
| Bal perem | [boundary.scr](boundary.scr) | [boundary.png](boundary.png) |
| Nyerés | [win.scr](win.scr) | [win.png](win.png) |
| Vesztés | [lose.scr](lose.scr) | [lose.png](lose.png) |
| Újraindítás nyerés után | [restart.scr](restart.scr) | [restart.png](restart.png) |
| Újraindítás vesztés után | [restart-after-lose.scr](restart-after-lose.scr) | [restart-after-lose.png](restart-after-lose.png) |

A `.scr` fájlok 6912 bájt hosszúak. A PNG-k 2×-os, 512×384 konverziók;
a konverzió a ZX81 bitmap/attribute felépítését használja.

## Naplók

- [win.log](win.log): három elkapás, nyerés, újraindítás.
- [lose.log](lose.log): három hiba, vesztés, újraindítás.
- [boundary.log](boundary.log): bal perem és a játékos kirajzolása.
- [variant.log](variant.log): paraméteres build és emulátoros indítás.
- [build.log](build.log): default build, byte-összehasonlítás és validátor.

A proof harnessek ideiglenes ZEsarUX ZRCP-szkriptek voltak; a repóban
a `../test_static.py` és `../validate.py` a reprodukálható statikus
ellenőrzés. A képernyőképek nem valódi hardveres fotók.
