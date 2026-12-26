# Szabad ROM-helyettesítők

Ez a mappa **csak szabadon terjeszthető, nyílt forrású ROM-helyettesítőket**
tartalmaz. Eredeti, jogvédett gyári ROM (Sinclair/Amstrad, Commodore,
Enterprise, Videoton, Amiga Kickstart) **nincs** benne, és nem is kerülhet
bele. Minden fájl mellett ott a licence, alább pedig a forrása és az
ellenőrzőösszege (`SHA256SUMS`).

Hozzáadva: 2026-12-26, licencellenőrzéssel.

## ZX Spectrum — OpenSE BASIC 3.2.1

- Fájl: `zx-spectrum/opense-basic-3.2.1.rom` (16384 bájt)
- Mire jó: a ZX Spectrum 16K/48K ROM szabad helyettesítője emulátorban
  vagy valódi gépen. Spectrum 128-ban a 48K ROM helyén futtatható, de
  **nem** tartalmazza a 128K menüt, szerkesztőt és a +3DOS-t, tehát nem
  teljes Spectrum 128 ROM-helyettesítő.
- Licenc: GPL-2.0-or-later **vagy** CC-BY-SA-3.0 (kettős licenc);
  copyright: Nine Tiles Networks Ltd (1981), Source Solutions, Inc.
  (2011–2020). Teljes szöveg: `zx-spectrum/LICENSE-opense-basic.txt`
  (a Debian/Ubuntu `opense-basic` csomag copyright fájlja).
- Forrás: Debian/Ubuntu `opense-basic` 1:3.2.1-1 csomag
  (`usr/share/spectrum-roms/opense.rom`), upstream:
  https://zxdesign.itch.io/opense , forráskód:
  https://deb.debian.org/debian/pool/main/o/opense-basic/opense-basic_3.2.1.orig.tar.xz

## Commodore 64 — MEGA65 Open ROMs (generic készlet)

- Fájlok: `c64/basic_generic.rom` (8192), `c64/kernal_generic.rom`
  (8192), `c64/chargen_openroms.rom` (4096)
- Mire jó: a C64 BASIC, KERNAL és karaktergenerátor ROM-jának szabad
  újraimplementálása. A három fájlt együtt, azonos buildből kell
  használni, más ROM-okkal nem keverendő (kivétel a chargen).
  Commodore 128-on legfeljebb a C64 módot fedi le, **nem** C128 natív
  ROM-helyettesítő.
- Licenc: LGPL-3.0-or-later; egyes BASIC részek MIT (Microsoft).
  Copyright: Paul Gardner-Stephen (2019), Roman Standzikowski
  (2019–2021) és közreműködők. Teljes szöveg:
  `c64/LICENSE-open-roms.txt`.
- Forrás: https://github.com/MEGA65/open-roms ,
  commit `ad178dbe4d48cd6a317737a8e0e7e662f7e33d32`, `bin/` mappa
  előre fordított képei, módosítás nélkül.

## Amiga — AROS Kickstart-helyettesítő

- Fájlok: `amiga/aros-amiga-m68k-rom.bin` (524288),
  `amiga/aros-amiga-m68k-ext.bin` (524288) — a kettő együtt kell,
  fő ROM + extended ROM.
- Mire jó: az Amiga Kickstart szabad helyettesítője A500/A1200
  emulációhoz. Kompatibilitása gyengébb az eredeti Kickstartnál,
  egyes programok nem indulnak vele; ez nem hiba, hanem ismert korlát.
- Licenc: AROS Public License 1.1; copyright: The AROS Development
  Team (1995–2015). Teljes szöveg: `amiga/LICENSE-aros.txt`.
- Forrás: Ubuntu `fs-uae` 3.1.66-2build2 csomagba ágyazott AROS ROM
  (`share/fs-uae/aros-amiga-m68k-*.bin`), módosítás nélkül.
  Upstream: https://github.com/aros-development-team/AROS

## Amire nem találtunk szabad helyettesítőt

Az alábbi gépekhez 2026-12-26-án nem találtunk ellenőrzött licencű,
szabadon terjeszthető ROM-helyettesítőt, ezért ezekhez **semmit** nem
tettünk a mappába. Az emulátornak ezeknél a felhasználó saját,
jogtiszta ROM-ját kell kérnie/betöltenie:

- ZX81
- ZX Spectrum 128 (a 128K editor/menü ROM; az OpenSE csak a 48K részt fedi)
- Commodore 16 / Plus/4
- Commodore 128 (natív mód; a C64 módhoz lásd az Open ROMs készletet)
- Videoton TVC
- Enterprise 64/128 (EXOS/BASIC)

## Szabályok

1. Csak olyan ROM kerülhet ide, amelynek licence kifejezetten engedi a
   szabad terjesztést, és a licencszöveg mellékelve van.
2. Minden új fájlhoz forrás (URL + verzió/commit), méret és SHA-256
   ellenőrzőösszeg tartozik ebben a README-ben és a `SHA256SUMS`-ban.
3. Gyári ROM dump, „freeware-ként” keringő, de licenc nélküli kép, vagy
   ismeretlen eredetű fájl nem kerülhet be.
