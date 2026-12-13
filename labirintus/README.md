# LABIRINTUS — ZX81 gépi kódos játék

Bizonyíték Sanyinak: a RETROHUB AI gépi kódot is tud készíteni,
nem csak BASIC-et. A játék tiszta Z80 assembly; a BASIC csak
indító: `1 REM <gépi kód> / 2 SLOW / 3 RAND USR 16514`, és a
program betöltés után magától indul (NXTLIN).

## Fájlok

- `LABIRINTUS.p` — betölthető program ZX81 + 16 KB RAM-ra
  (3 262 bájt; ebből 2 317 bájt gépi kód és adat a REM sorban)
- `labirintus.asm` — a Z80 forrás
- `build.py` — fordítás crasm-mal és .p csomagolás
  (rendszer-változók a MUSE81 bizonyított mintájával:
  CDFLAG=64, terminált edit-sor, DF_SZ=0 induláskor,
  csak érvényes karakterkódok a D-FILE-ban)
- `test_labirintus.py` — ZEsarUX teszt: címképernyő, mozgás,
  BFS-megoldással kijutás, külön futásban időlejárás
- `test-log.txt`, `screenshots/` — teszt bizonyítékok

## Játék

- Minden játékban új, eljárással generált labirintus
  (randomizált mélységi keresés, 15×9 cella, xorshift16 PRNG)
- Mozgás: **5** bal, **6** le, **7** fel, **8** jobb;
  **R** = szint újraindítása
- Juss ki az inverz **E** kijárathoz, mielőtt lejár az idő
  (1. szint: 60 másodperc; szintenként 3-mal kevesebb,
  minimum 24). A HUD mutatja az időt, szintet és lépésszámot.
- Győzelem után gombnyomásra új szint, vereség után új játék.

## Teszt (ZEsarUX 13.0, ZX81 + 16K)

- Címképernyő, labirintusgenerálás, mozgás: rendben
- Kijutás: 128 lépéses megoldás végigjátszva, 8 másodperc
  maradt, „KIJUTOTTAL. UJ SZINT: GOMB" üzenet
- Időlejárás: visszaszámláló 60-ról 0-ra, „LEJART AZ IDO.
  UJ JATEK: GOMB" üzenet

## Őszinte korlátok

- Csak ZEsarUX-ban tesztelve; VB81-ben és valódi ZX81-en nem.
- Hang nincs (a ZX81-nek alapból nincs hangkeltője).
- A lépésszámláló 999 fölött túlcsordul a kijelzésben.
