# RETROHUB v9.4.22

**Egyfájlos retro emulátor-platform** — 23 gép, 9 emulátormag, 14 profilgép, egységes menürendszer (RHGEN), gépenkénti virtuális billentyűzet, beépített AI. Minden egyetlen HTML-fájlban, teljesen offline.

A kanonikus alap a `RETROHUB.html` (v9.4.12 aranyváltozatból továbbfejlesztve, jelenleg v9.4.22), részletek: [ARANYVALTOZAT.md](ARANYVALTOZAT.md).

## Gyorsindítás

1. Töltsd le a [`RETROHUB.html`](RETROHUB.html) fájlt (7 901 784 bájt  kb. 7.9 MB).
2. Dupla kattintás — megnyílik a böngészőben (Chrome, Edge, Firefox, akár mobilon). Nincs telepítés, szerver, internet: minden ROM és eszköz be van építve.

## Mit tud?

- **23 gép, őszinte állapotjelöléssel**
  - *Maggépek (9):* ZX81, ZX Spectrum 48K, Commodore 64, Commodore 16/+4, HT1080Z, Videoton TVC, Primo B-64, Enterprise 64/128, Amiga 500 (SAE).
  - *Profilgépek (14, fejlesztői központtal, mag nélkül):* C128, VIC-20, ABC 80, Jupiter ACE, Atari 800XL, Atari 2600, Atari 520ST, CPC 464, MSX1, Mega Drive, SNES, SMS, NES, Game Boy.
- **RHGEN menümotor** mind a 23 gépen: VEZÉRLÉS · HARDVER · FEJLESZTÉS · PAINT · HANG · NAPLÓ.
- **Virtuális és fizikai billentyűzet** a maggépekhez, valódi mátrixokból.
- **Fájlcsatornák gépenként:** TAP/TZX/SNA/.snapshot (Spectrum), Z81 (ZX81), PRG/P00/T64 (C64), PRG (C16), CAS (TVC), PP/PTP (Primo), CMD/BAS (HT1080Z), ADF (Amiga).
- **Pillanatkép-mentés** böngészőbe és `.rhsnap` fájlba a maggépeken.
- **RHMS AI:** Pollinations (ingyenes alapértelmezés), OpenAI, OpenRouter, Ollama, LM Studio. Gépenkénti rendszerprompt, a válasz begépelhető az emulált gépbe. Kulcsok csak a böngésző localStorage-ában.
- **AI játékkészítő generálási kör** ZX81-re (12 BASIC + 13 gépi kódú játékváz), ZX Spectrumra (60 BASIC + 18 gépi kódú játékváz színnel és beeper hanggal) Videoton TVC-re (21 gépi kódú játékváz 4 színű palettagrafikával és hanggenerátorral, .cas/.wav kimenettel) Commodore 16/Plus/4-re (21 gépi kódú 6502 játékváz TED 121 színnel és TED hanggal, .prg kimenettel) és Commodore 64-re (21 gépi kódú 6502 játékváz VIC-II színnel, hardver sprite-tal, SID hanggal és joystick támogatással, .prg kimenettel): a modell sablont (BASIC vagy gépi kód, `engine` választással), BASIC-et vagy Z80 assemblyt ír, beépített fordító készít .p/.tap fájlt és betölti az emulátorba, fordítási hibánál 3 körös javítás. Részletek: [fejlesztes/ZX81_GENERALAS.md](fejlesztes/ZX81_GENERALAS.md), [fejlesztes/ZX_GENERALAS.md](fejlesztes/ZX_GENERALAS.md), [fejlesztes/GEPI_KOD_VAZAK.md](fejlesztes/GEPI_KOD_VAZAK.md), [fejlesztes/TVC_GENERALAS.md](fejlesztes/TVC_GENERALAS.md), [fejlesztes/C16_GENERALAS.md](fejlesztes/C16_GENERALAS.md), [fejlesztes/C64_GENERALAS.md](fejlesztes/C64_GENERALAS.md).

- **Konzolportok:** NES-nél két 6502/iNES váz (C64-ötletű labirintus és tile paint), SNES-nél pedig az Amiga hardverfüggetlen bitplane/grafika és Pong rutinjainak tesztelt JavaScript-referenciája érhető el az AI-panelben. Mindkettő profilgép marad: nincs konzolmag, natív ROM vagy hardveres bizonyíték. Részletek: [fejlesztes/CONSOLE_PORTS.md](fejlesztes/CONSOLE_PORTS.md).

## Őszinte korlátok

- 14 gép profilgép: menü és fejlesztői központ van, emuláció nincs. A „23 gép” tehát 9 valódi mag és 14 ígéret.
- A begépeléses programbevitel egyes gépeken (Enterprise) részben megbízhatatlan.
- Beágyazott ROM-ok: a repó nyilvánossága szerzői jogi kérdést vet fel, különösen Commodore és Amiga esetében.
- A `fejlesztes/v9/` komponensek kb. v9.3.7 állapotban vannak; a v9.4-es javítások a kész HTML-ben élnek. A build jelenleg nem futtatható a repóból, részletek: [fejlesztes/BUILD_HIANY.md](fejlesztes/BUILD_HIANY.md).

## Újraépítés

Jelenleg **nem működik** a repóból. A `fejlesztes/build_v9.py` külső forrásokra hivatkozik, amik nincsenek a repóban. A hiányzó elemek listája és a helyreállítási terv: [fejlesztes/BUILD_HIANY.md](fejlesztes/BUILD_HIANY.md). Amíg ez nincs kész, a `RETROHUB.html` aranyváltozatot nem szabad újraépítéssel felülírni.

## Verziótörténet

A változáslista a `DOKUMENTACIO_valtozaslista.txt` fájlban (v9.3.5-ig), a betöltési tesztjelentés a `TESZTJELENTES_v9.3.7.txt` fájlban található. Mindkettő elavult a v9.4.12 aranyváltozathoz képest, frissítésük hátra van.
