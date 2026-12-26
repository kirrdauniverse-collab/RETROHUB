# 128K gépek állapota

## Kiindulás

- Repo: `kirrdauniverse-collab/RETROHUB`.
- Ág: `vibe/three-128-machines-99c1a9`, kiinduló commit: `cb6612b` (PR #3 head).
- A `main`, a PR #1–#3 ágai és a panelág nem lett módosítva. Merge nem történt.

## ZX Spectrum 128

- Forrás: `fejlesztes/v9/zxspecgen.js`; a kanonikus `RETROHUB.html` ebbe a modulba célzottan szinkronizálva van.
- `SPECTRUM_128K_PROFILE`: 128 KB, `imageLimit=128000`, `basicLimit=96000`, `machineCodeLimit=98304`, `orgMin=32768`, `orgMax=98303`, `ay=true`, `paging=true`.
- Új BASIC-vázák (128K paraméterrel, TAP bájt):

| Váz | TAP bájt |
|---|---:|
| `ayzene` | 3821 |
| `lapozas` | 1593 |
| `ayeffekt` | 2623 |
- A meglévő 22 gépi kódú Spectrum-váz is lefordult; a 172 workflow-build és a 22 MC-build teszt zöld.
- Bizonyítási korlát: statikus/Node ellenőrzés; nincs új natív 128K ROM-os, ZEsarUX-es képernyőképes vagy hardveres bizonyítás.

## Commodore 128

- Új `C128Family`: 131072 bájt RAM, kísérleti MMU, VDC-regiszterváz, 2 MHz kapcsoló, C64-kompatibilis mód, explicit natív ROM-szegmensek és első-PRG D64-olvasás.
- A generátor 45 sablonja: 22 C64-kompatibilis, 22 kísérleti natív port és 1 VDC-szöveges váz. A natív portok nem bizonyított natív C128 játékok.
- A táblázat a `title=C128 TESZT`, `levels=2`, `enemies=1`, `stars=3`, `lives=3`, `difficulty=2`, `time=120` paraméterekkel készült. A C64-kompatibilis PRG-k BASIC-stubja `$0801`-ről tölt, a kód ORG-je `$080D`; a natív raw PRG-k `$8000`-ról tölt.

| Váz | Mód | Gépi kód bájt | PRG bájt | ORG | Kódvég |
|---|---|---:|---:|---:|---:|
| `gyujtogetos_mc` | c64-compatible | 3784 | 3798 | $80D | $16D5 |
| `labirintus_mc` | c64-compatible | 3055 | 3069 | $80D | $13FC |
| `platform_mc` | c64-compatible | 2687 | 2701 | $80D | $128C |
| `galaga_mc` | c64-compatible | 2464 | 2478 | $80D | $11AD |
| `pacman_mc` | c64-compatible | 3498 | 3512 | $80D | $15B7 |
| `fps_mc` | c64-compatible | 2923 | 2937 | $80D | $1378 |
| `thirdperson_mc` | c64-compatible | 1955 | 1969 | $80D | $FB0 |
| `openttd_mc` | c64-compatible | 2337 | 2351 | $80D | $112E |
| `settlers_mc` | c64-compatible | 2292 | 2306 | $80D | $1101 |
| `kaland_mc` | c64-compatible | 3220 | 3234 | $80D | $14A1 |
| `autos_mc` | c64-compatible | 2060 | 2074 | $80D | $1019 |
| `sokoban_mc` | c64-compatible | 3107 | 3121 | $80D | $1430 |
| `snake_mc` | c64-compatible | 2355 | 2369 | $80D | $1140 |
| `donkey_mc` | c64-compatible | 2560 | 2574 | $80D | $120D |
| `breakout_mc` | c64-compatible | 2130 | 2144 | $80D | $105F |
| `dungeon_mc` | c64-compatible | 3216 | 3230 | $80D | $149D |
| `rpg_mc` | c64-compatible | 3216 | 3230 | $80D | $149D |
| `vonatos_mc` | c64-compatible | 2105 | 2119 | $80D | $1046 |
| `repulos_mc` | c64-compatible | 2197 | 2211 | $80D | $10A2 |
| `naptar_mc` | c64-compatible | 2376 | 2390 | $80D | $1155 |
| `szovegszerkeszto_mc` | c64-compatible | 2199 | 2213 | $80D | $10A4 |
| `szamologep_mc` | c64-compatible | 2415 | 2429 | $80D | $117C |
| `gyujtogetos_mc_128` | native-c128 | 3809 | 3811 | $8000 | $8EE1 |
| `labirintus_mc_128` | native-c128 | 3080 | 3082 | $8000 | $8C08 |
| `platform_mc_128` | native-c128 | 2712 | 2714 | $8000 | $8A98 |
| `galaga_mc_128` | native-c128 | 2489 | 2491 | $8000 | $89B9 |
| `pacman_mc_128` | native-c128 | 3523 | 3525 | $8000 | $8DC3 |
| `fps_mc_128` | native-c128 | 2948 | 2950 | $8000 | $8B84 |
| `thirdperson_mc_128` | native-c128 | 1980 | 1982 | $8000 | $87BC |
| `openttd_mc_128` | native-c128 | 2362 | 2364 | $8000 | $893A |
| `settlers_mc_128` | native-c128 | 2317 | 2319 | $8000 | $890D |
| `kaland_mc_128` | native-c128 | 3245 | 3247 | $8000 | $8CAD |
| `autos_mc_128` | native-c128 | 2085 | 2087 | $8000 | $8825 |
| `sokoban_mc_128` | native-c128 | 3132 | 3134 | $8000 | $8C3C |
| `snake_mc_128` | native-c128 | 2380 | 2382 | $8000 | $894C |
| `donkey_mc_128` | native-c128 | 2585 | 2587 | $8000 | $8A19 |
| `breakout_mc_128` | native-c128 | 2155 | 2157 | $8000 | $886B |
| `dungeon_mc_128` | native-c128 | 3241 | 3243 | $8000 | $8CA9 |
| `rpg_mc_128` | native-c128 | 3241 | 3243 | $8000 | $8CA9 |
| `vonatos_mc_128` | native-c128 | 2130 | 2132 | $8000 | $8852 |
| `repulos_mc_128` | native-c128 | 2222 | 2224 | $8000 | $88AE |
| `naptar_mc_128` | native-c128 | 2401 | 2403 | $8000 | $8961 |
| `szovegszerkeszto_mc_128` | native-c128 | 2224 | 2226 | $8000 | $88B0 |
| `szamologep_mc_128` | native-c128 | 2440 | 2442 | $8000 | $8988 |
| `vdc_text_mc` | native-c128 | 101 | 103 | $8000 | $8065 |

## Enterprise 128

- Nem készült el és nem is tekinthető késznek.
- Konkrét akadályok: az `EnterpriseMachine` osztály csak a kanonikus HTML-ben található, külön forrásmodul nincs; a meglévő modell 64 KB RAM + 64 KB VRAM; a repó `roms/README.md` szerint szabad Enterprise EXOS/BASIC helyettesítő nem található.
- A TVC Z80-vázák hardverspecifikus TVC-portokat és memóriatérképet használnak, ezért azokat változtatás nélkül nem portoltam Enterprise-ra.
- Következő konkrét lépés: Enterprise EXOS/BASIC ROM vagy jóváhagyott kísérleti memória-térkép beszerzése, utána Nick/DAVE-specifikus generátor és headless teszt.

## Ellenőrzések

- `node fejlesztes/v9/teszt-c128.js` — OK.
- `node fejlesztes/v9/teszt-c128-html.js` — OK.
- `node fejlesztes/v9/teszt-zxspec-workflow.js` — 172 build OK.
- `node fejlesztes/v9/teszt-mc-zxspec.js` — 22 váz OK.
- C64, C16, TVC, ZX81 workflow/MC és studio-panel regressziós tesztek — OK.
- `gh pr checks 4` — nincs regisztrált check; zöld CI nem állítható.

## Bizonyítási határok

- A C128 bizonyíték statikus/Node/headless: MMU, VDC-regiszterek, D64-olvasás, raw PRG CPU-smoke és factory/hook.
- Nincs VICE/`x128`, natív C128 ROM, teljes VDC-emuláció, képernyőkép, végigjátszás vagy valódi hardveres bizonyítás.
- A C64 ROM headless futás CPU/ROM-végrehajtást mutat, nem teljes BASIC READY bootot.
- A kanonikus HTML teljes újraépítése nem történt meg; a `fejlesztes/BUILD_HIANY.md` hiányzó külső build-inputjait nem pótoltam.
