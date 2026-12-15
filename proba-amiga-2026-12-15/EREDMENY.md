# Amiga AI-generálási próba — 2026-12-15

Külső modell bizonyítás, Muse-tól független generálás (mint C64-nél).

- Prompt: `prompt.txt` (magyar kérés: űrhajós lövöldözős, két játékos,
  érmék, szinuszos mozgás, bónusz szint, betöltőképernyő, csillagos
  háttér, beállításképernyő, sprite, cím URFLOTTA).
- Első próbálkozás Pollinations connectorral: HTTP 200, de üres
  egyenleg üzenet jött kód helyett (3 kör, mind ugyanaz) — őszintén
  rögzítve, nem a generátor hibája.
- Második próbálkozás OpenRouter connectorral (`openrouter/free`):
  - 1. kör: nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free,
    84,4 s, üres tartalom — a javítási kör hibajelzést küldött vissza.
  - 2. kör: nvidia/nemotron-3.5-super-vl:free, 23,5 s, érvényes
    `amiga-template` JSON (galaga, URFLOTTA, rows 4, cols 8,
    twoPlayer+bonusLevel+coins+sine, loadingScreen space,
    background stars, settings, sprites).
- Eredmény: `RETROHUB-AI-AMIGA.adf` (901120 bájt), gépi kód 8302 bájt.
- Emulátoros ellenőrzés fs-uae A500 + Kickstart 1.3: betöltőképernyő,
  címképernyő, beállításképernyő hardver sprite-tal, játék
  szinuszos idegen-alakzattal, csillagháttérrel
  (`screenshots/amiga/ai-urflotta-*.png`).

A mappában a 9 sablon alapváltozata is ott van (`*.adf`,
csillagos háttér + sprite opcióval), kézzel is kipróbálható
Amiga-emulátorban (DF0). A lemezek bootblock-lemezek AmigaDOS
fájlrendszer nélkül: bekapcsoláskor maguktól indulnak.
