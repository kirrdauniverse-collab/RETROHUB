# RETROHUB v9.4 patchek leltára és visszavezetési terv

Állapot: `RETROHUB.html` v9.4.13 (aranyváltozat v9.4.12 + ZX81 tudásbázis
az RHMS rendszerpromptban). A `fejlesztes/v9/` komponensek kb. v9.3.7-ig
tartanak; a v9.4.0–v9.4.12 javítások közvetlenül a kész HTML-be kerültek.
Összesen 63 darab v9.4.x jelölés van a HTML-ben.

## Verziónkénti jelölések a HTML-ben

| Verzió | Jelölés | Fő tartalom |
|---|---|---|
| v9.4.0 | 14 | ikonsor, ZX81 tracker, AI szolgáltatók bővítése, fehér keret |
| v9.4.1 | 3 | ULA vsync lezárás, betöltési sorrend |
| v9.4.2 | 12 | ZX81 billentyűzet fehér gombok, valódi kiosztás, panel-kezelés |
| v9.4.3 | 6 | RAM-tükör visszaállítás, USR watchdog |
| v9.4.4 | 6 | NMI-gépezet, FRAMES-leosztás, szalag autorun |
| v9.4.5 | 1 | NEW LINE alias |
| v9.4.6 | 3 | fotó-billentyűzet koordináták |
| v9.4.7 | 7 | VEZÉRLÉS csoport megszüntetése, CRT-zsugorítás |
| v9.4.8 | 1 | fotó-háttér elhagyása |
| v9.4.9 | 3 | lépcsős billentyűzetsorok |
| v9.4.10 | 1 | billentyűfeliratok rendszere |
| v9.4.11 | 3 | .t64 konténer, TED-szerkesztő, CR kezelés |
| v9.4.12 | 3 | ZX81 RAM-bővítés hűsége, boot kész-jelzés |
| v9.4.13 | 2 | ZX81 tudásbázis az RHMS rendszerpromptban (2026-12-13) |

## Visszavezetési sorrend komponensenként

1. **ai.js** — MEGKEZDVE 2026-12-13: `RHAI.SYS` gépenkénti rendszerpromptok,
   ZX81 tudásbázissal (v9.4.13). Hátra: v9.4.0 szolgáltató-bővítés
   (Google, Mistral, Together, Groq, Gemini, Puter) összevetése a HTML-lel.
2. **engine.js / boot9.js** — v9.4.7 VEZÉRLÉS megszüntetés, CRT-zsugorítás,
   ikonsor (v9.4.0), Hardver oldal (v9.4.2).
3. **cores8.js** — v9.4.11 .t64/TED/CR, ZX81 mag v9.4.1–v9.4.12 javításai
   (ez a legnagyobb falat, a ZX81 mag a HTML-ben önálló blokk).
4. **snap.js / amigasnap.js** — verziójelölés-egyeztetés, tartalmi diff.
5. **add_css.css** — v9.4.2/v9.4.6/v9.4.7/v9.4.8 felületi szabályok.

## Szabály

Amíg a visszavezetés nem kész, a `RETROHUB.html` a kanonikus alap;
új funkció csak oda kerül, verzióemeléssel és jelöléssel, és ugyanaz a
változás bekerül a megfelelő komponensbe is (mint az ai.js esetében).
Újraépítés a komponensekből csak a teljes visszavezetés és a
`fejlesztes/BUILD_HIANY.md`-ben leírt build-helyreállítás után tilos
élesben használni.
