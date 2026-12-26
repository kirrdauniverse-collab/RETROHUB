# RETROHUB v9.4.29

**Egyfájlos retro emulátor-platform** — 23 gép, 9 emulátormag, 14 profilgép, egységes menürendszer (RHGEN), gépenkénti virtuális billentyűzet, beépített AI. Minden egyetlen HTML-fájlban, teljesen offline.

A kanonikus alap a `RETROHUB.html` (v9.4.12 aranyváltozatból továbbfejlesztve, jelenleg v9.4.29), részletek: [ARANYVALTOZAT.md](ARANYVALTOZAT.md).

## Gyorsindítás

1. Töltsd le a [`RETROHUB.html`](RETROHUB.html) fájlt (kb. 8,7 MB).
2. Dupla kattintás — megnyílik a böngészőben (Chrome, Edge, Firefox, akár mobilon). Nincs telepítés, szerver, internet: minden ROM és eszköz be van építve.

## Mit tud?

- **23 gép, őszinte állapotjelöléssel**
  - *Maggépek (9):* ZX81, ZX Spectrum 48K, Commodore 64, Commodore 16/+4, HT1080Z, Videoton TVC, Primo B-64, Enterprise 64/128, Amiga 500 (SAE).
  - *Profilgépek (14, fejlesztői központtal, mag nélkül):* C128, VIC-20, ABC 80, Jupiter ACE, Atari 800XL, Atari 2600, Atari 520ST, CPC 464, MSX1, Mega Drive, SNES, SMS, NES, Game Boy.
- **RHGEN menümotor** mind a 23 gépen: VEZÉRLÉS · HARDVER · FEJLESZTÉS · PAINT · HANG · NAPLÓ.
- **Virtuális és fizikai billentyűzet** a maggépekhez, valódi mátrixokból. Asztali gépen alapból rejtett, érintőképernyőn látszik; a választást az `RH_KB` kapcsoló localStorage-ban megőrzi.
- **GÉP PANEL (Studio-port, v9.4.29):** a bal oszlop tetején ⏻ BEKAPCSOLÓ/KIKAPCSOLÁS, állapotsor (Fut · FPS · Kpk · ROM), ▶ INDÍTÁS / ⏸ PAUZA / ⏻ HARD RST / ⌨ BILLENTYŰZET / SEBESSÉG csempék, látható toast-visszajelzés; az aktivitásjelzők (PWR/FDD/Tape/HDD) a TV alatti ikonsávban villannak fájl- és lemezműveletre.
- **Kickstart-választó és TURBO LEMEZ (Studio-port):** KS 1.3 = A500/68000, KS 3.1 = A1200/68020 (futó Amigán automatikus újraindítással); a turbo floppy (`cfg.floppy.speed` 100→0) élben gyorsítja a meghajtót. Mindkét beállítás localStorage-ban megmarad (`rh-amiga-ks`, `rh-amiga-turbo`). A `.hdf` merevlemez továbbra is A1200/KS 3.1 módban csatolódik IDE0-ra.
- **Fájlcsatornák gépenként:** TAP/TZX/SNA/.snapshot (Spectrum), Z81 (ZX81), PRG/P00/T64 (C64), PRG (C16), CAS (TVC), PP/PTP (Primo), CMD/BAS (HT1080Z), ADF/HDF (Amiga).
- **Pillanatkép-mentés** böngészőbe és `.rhsnap` fájlba a maggépeken.
- **RHMS AI:** Pollinations (ingyenes alapértelmezés), OpenAI, OpenRouter, Ollama, LM Studio. Gépenkénti rendszerprompt, a válasz begépelhető az emulált gépbe. Kulcsok csak a böngésző localStorage-ában.
- **AI játékkészítő generálási kör** ZX81-re (12 BASIC + 13 gépi kódú játékváz), ZX Spectrumra (61 BASIC + 22 gépi kódú váz: 19 játék és 3 alkalmazás, színnel és beeper hanggal, 16K/48K profillal) Videoton TVC-re (22 gépi kódú váz: 19 játék és 3 app, 4 színű palettagrafikával és hanggenerátorral, .cas/.wav kimenettel) Commodore 16/Plus/4-re (22 gépi kódú 6502 váz: 19 játék és 3 app, TED 121 színnel és TED hanggal, C16 16K/Plus/4 memóriaprofillal, .prg kimenettel) Commodore 64-re (22 gépi kódú 6502 váz: 19 játék és 3 app, VIC-II színnel, hardver sprite-tal, SID hanggal és joystick támogatással, .prg kimenettel) és Amiga 500-ra (mind a 21 műfaj gépi kódú 68000 játékvázként, 4 bitplane/16 szín, copper gradiens és finom-scroll, blitter BOB, hardver sprite, 4 csatornás Paula zene, billentyűzet+joystick támogatás, bootblock .adf kimenet): a modell sablont (BASIC vagy gépi kód, `engine` választással), BASIC-et vagy gép-specifikus assemblyt ír, beépített fordító készít .p/.tap/.prg/.cas/.wav kimenetet; a C64/TVC strukturált terv, statikus ellenőrzés és korlátos javítási kör után külön jelzi az emulátor és a valódi hardver bizonyítottságát. Részletek: [fejlesztes/ZX81_GENERALAS.md](fejlesztes/ZX81_GENERALAS.md), [fejlesztes/ZX_GENERALAS.md](fejlesztes/ZX_GENERALAS.md), [fejlesztes/GEPI_KOD_VAZAK.md](fejlesztes/GEPI_KOD_VAZAK.md), [fejlesztes/TVC_GENERALAS.md](fejlesztes/TVC_GENERALAS.md), [fejlesztes/C16_GENERALAS.md](fejlesztes/C16_GENERALAS.md), [fejlesztes/C64_GENERALAS.md](fejlesztes/C64_GENERALAS.md), [fejlesztes/AMIGA_GENERALAS.md](fejlesztes/AMIGA_GENERALAS.md).

## Őszinte korlátok

- 14 gép profilgép: menü és fejlesztői központ van, emuláció nincs. A „23 gép” tehát 9 valódi mag és 14 ígéret.
- A begépeléses programbevitel egyes gépeken (Enterprise) részben megbízhatatlan.
- Beágyazott ROM-ok: a repó nyilvánossága szerzői jogi kérdést vet fel, különösen Commodore és Amiga esetében.
- A `fejlesztes/v9/` komponensek kb. v9.3.7 állapotban vannak; a v9.4-es javítások a kész HTML-ben élnek. A build jelenleg nem futtatható a repóból, részletek: [fejlesztes/BUILD_HIANY.md](fejlesztes/BUILD_HIANY.md).

## Újraépítés

Jelenleg **nem működik** a repóból. A `fejlesztes/build_v9.py` külső forrásokra hivatkozik, amik nincsenek a repóban. A hiányzó elemek listája és a helyreállítási terv: [fejlesztes/BUILD_HIANY.md](fejlesztes/BUILD_HIANY.md). Amíg ez nincs kész, a `RETROHUB.html` aranyváltozatot nem szabad újraépítéssel felülírni.

## Verziótörténet

A változáslista a `DOKUMENTACIO_valtozaslista.txt` fájlban (v9.3.5-ig), a betöltési tesztjelentés a `TESZTJELENTES_v9.3.7.txt` fájlban található. Mindkettő elavult a v9.4.12 aranyváltozathoz képest, frissítésük hátra van.
