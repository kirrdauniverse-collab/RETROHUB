# RETROHUB AI programgenerálási kör — terv

Cél: Sanyi leírja az elképzelést, az AI programot ír az adott gépre, lefordítja,
emulátorban teszteli, képernyőképet mutat, és a kész fájl letölthető.
Nem kocka-kör szint, hanem a gép lehetőségein belül pazar kinézet és játékélmény.

## A kör lépései

1. **Tudásbázis gépenként** (JSON): memóriatérkép, grafikai módok, karakterkészlet,
   hangchip, billentyűzet, BASIC dialektus, fájlformátum, korlátok, bevált trükkök.
   Az AI rendszerpromptja ebből épül, nem emlékezetből.
2. **Generálás**: az AI BASIC vagy assembly forrást ad, sablonból indulva
   (játékváz, menü, pontszám, hang), nem üres lapról.
3. **Fordítás fájlformátumra**: ZX81 .p, Spectrum TAP, C64/C16 PRG, TVC CAS,
   Primo PTP, HT1080Z CMD, Amiga ADF. A fordító a RETROHUB-ba építve, JS-ben.
4. **Betöltés fájlcsatornán**, nem begépeléssel: a begépelés a szűk keresztmetszet
   és megbízhatatlan, a fájlcsatorna viszont minden maggépen működik a
   v9.3.7 tesztjelentés szerint.
5. **Automatikus teszt**: az emulátor futtatja a programot, képernyőkép készül,
   az AI visszakapja a képet és a konzolhibákat, javít, újrafordít. Ez a kör
   addig fut, amíg a program láthatóan működik, vagy Sanyi megállítja.
6. **Átadás**: kész fájl letöltése, forrás megőrzése, pillanatkép mentése.

## Melyik géppel kezdjünk

**ZX81-gyel.** Indokok: a MUSE81 tapasztalat friss és bizonyított (DFILE trükkök,
rendszer-változók, szigorú emulátorok), a .p formátum egyszerű, a tudásbázis
első változata elkészült (zx81-tudasbazis.json). Második a Spectrum (TAP, színek,
beeper), harmadik a C64 (PRG, SID, sprite-ok).

## Első prototípus

`zx81_prototipus.py`: promptból (játéktípus, cím) ZX81 BASIC programot generál
sablonból, ellenőrzi a sorhosszt és a karakterkészletet, és kiírja a listát.
Ez a generálási kör magja AI nélkül bizonyítva; az AI a sablon paramétereit és
a logikát tölti ki, a fordító és tesztelő változatlan marad.
