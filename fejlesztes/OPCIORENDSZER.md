# RETROHUB opciórendszer (v9.4.20)

Sanyi kérésére, visszamenőleg ZX81 → Spectrum → TVC → C16/Plus/4 → C64. Opciók
`{"options":{...}}` formában vagy lapos kulccsal; minden opciónak valódi
gépi kód hatása van, opció nélkül az alapjáték fut.

## Műfaji opciók
- **FPS** (mindhárom gép): `wallVariety`, `aliens` (fegyveres idegenek),
  `handWeapon` (látható kéz/fegyver), `weaponSwitch` (fegyverváltás
  lőszerrel/sebzéssel), `pickups` (tárgyak), `goal` (cél szöveg + feltétel),
  `splitScreen:"versus"|"coop"` (osztott képernyő, két raycast nézet).
- **Galaga**: `twoPlayer`, `bonusLevel`, `coins` (lehulló pénz), `shop`
  (fejlesztés), `wavePattern` (hullámhangolás: sine/zigzag/dive/swarm).
- **Platform**: `instructions`, `collectibles`, `enemies`, `goal`.
- **Settlers/stratégia**: `resources` (ház = fa+kő, katona = pénz+fegyver,
  kovács/műhely fegyvert termel), `modern` (energia lakóházakhoz, út
  járműveknek), `goal`.
- **Szimulátor split**: Spectrum autos+vonatos, TVC autos+vonatos+repulos,
  ZX81 autos. Spectrum repulos split nem fért bele.

## Grafika / beállítás / appok
- `loadingScreen` betöltőkép (ZX81-en 2×6 karakteres animált futó alakkal),
  `background` háttérminta, `bigSprites`/`sprites`/`animatedSprites`
  finomított sprite-ok (nagy űrhajó, futó alak), `settings` beállítás
  képernyő (sebesség/nehézség/hang).
- Új hasznos appok mindhárom gépen: `naptar_mc`, `szovegszerkeszto_mc`,
  `szamologep_mc`.
- C16/Plus/4: a meglévő gépi kódú opciók mellett `memory` (16/64),
  `sound`, valamint a `gyujtogetos_mc` `stars`, `levels`, `enemies`,
  `fixedStar`, `starX`, `starY` paraméterei.
- C64 és TVC: a Plus/4 gyűjtős váza hardver-specifikus Z80/6502
  megvalósítással; `levels` 1–5, `enemies` 0–2, `stars` 3–20,
  `fixedStar`/`starX`/`starY` determinisztikus teszthez. A TVC-n
  `sound:false` a hanggenerátort is kikapcsolja.
- Vázszámok: ZX81 14 gépi kód, Spectrum 22 gépi kód, TVC 22
  (19 játék + 3 app), C16/Plus/4 22 (19 játék + 3 app), C64 22
  (19 játék + 3 app).

## Őszinte korlátok
- ZX81: LAST_K miatt két játékos nem tud egyszerre gombot tartani
  (váltakozó nyomások); hanghardver nincs, a settings hangkapcsolója
  csak kijelződik; 2×6 alak játékon belül nem fér el, betöltőképen fut.
- Spectrum: FPS sprite csak nézési egyenesben rajzolódik; repulos split
  nincs; editor egyoldalas, naptár 2000–2035.
- TVC: P2 számbillentyűs, egyszerre egy érvényes; háttérminta
  újrarajzoló nézetekben felülíródik; valódi hardveren nem tesztelt.
- Modell továbbra is bizonyított vázat paraméterez opciókkal, nem szabad
  kézzel ír új motort.

Bizonyíték: `screenshots/opcio81-*`, `opciospec-*`, `opciotvc-*`
(képek + .p/.tap/.cas/.wav), ZEsarUX (ZX81/Spectrum) és tvcsim (TVC).
Ezek korábbi, kisebb vázkészletes bizonyítékok; a C64/TVC 22 vázas
bővítés új statikus/workflow-ellenőrzése nem emulátoros bizonyíték.
