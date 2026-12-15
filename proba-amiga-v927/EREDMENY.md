# Amiga AI-generálási próba v9.4.27 — 2026-12-15

Külső modell bizonyítás, Muse-tól független generálás, új műfajjal.

- Prompt: `prompt.txt` (magyar kérés: kazamata sok szörnnyel,
  kinccsel, kulccsal és zárt ajtóval, több szinttel,
  betöltőképernyővel, csillagos háttérrel, beállításképernyővel,
  sprite-tal és zenével, cím SOTET VAR).
- OpenRouter connector (`openrouter/free`), RHAMIGAGEN.generate
  3 körös javítási körrel (`generate.js`):
  - 1. kör: nvidia/nemotron-3.5-lightning:free, HTTP 200, 30 s,
    kódblokk nélküli válasz — a fordító őszinte hibát adott vissza.
  - 2. kör: nvidia/nemotron-3.5-super-vl:free, HTTP 200, 11,4 s,
    érvényes `amiga-template` JSON (dungeon, SOTET VAR, time 300,
    difficulty 3, loadingScreen, background stars, settings,
    sprites, music, monsters 6, treasure, levels 5).
- Eredmény: `RETROHUB-AI-AMIGA-V927.adf` (901120 bájt), gépi kód
  12500 bájt.
- Szimulátoros ellenőrzés (`fejlesztes/v9/ami-sim.py`, 68000 +
  chipset): betöltő/cím/beállítás után a kazamata fut, szörnyek,
  kulcs, kincs, zárt ajtó, lépcső látszik
  (`../screenshots/amiga-v927/ai-sotet-var.png`), zene
  periodus-írások mind a 4 Paula-csatornán.

A mappában mind a 21 váz alapváltozata is ott van (`*.adf`,
autostart + csillagos háttér + sprite opcióval, és `*-title.adf`
címképernyővel), kézzel is kipróbálható Amiga-emulátorban (DF0).
A lemezek bootblock-lemezek AmigaDOS fájlrendszer nélkül:
bekapcsoláskor maguktól indulnak.
