# RETROHUB C64 külső modell próba (2026-12-15)

- Kérés: `prompt.txt` (FPS elhagyott űrállomáson, minden opcióval).
- Külső modell hívás: Pollinations `gen.pollinations.ai`,
  `custom.pollinations` connectoron át (Sanyi kulcsa, az érték nem
  látható), kért modell `openai`, válaszoló modell a szolgáltató
  szerint `gpt-5.4-nano-2026-03-17`, HTTP 200, 5,22 s.
- A modell első körben, javítás nélkül `fps_mc` sablont választott
  minden kért játékopcióval (wallVariety, aliens 4, handWeapon,
  weaponSwitch, pickups, goal kills/pickups/exit), plusz kéréstől
  eltérően versus splitScreen-t is. Cím: „ELHAGYOTT ŰRÁLLOMÁS",
  idő 360, nehézség 4. A kért betöltőképet, csillagos hátteret és
  beállításképernyőt nem kapcsolta be. Nyers válasz:
  `modell-valasz-1.json`, `eredmeny.json`.
- RETROHUB `RHC64.generate()` köre Node-ban fordította:
  `RETROHUB-AI-C64.prg`, 4264 bájt, gépi kód 4250 bájt.
- VICE x64sc PAL: címképernyő megjelenik, hardver sprite-okkal
  (`../screenshots/c64/ai-fps-title.png`).
- Őszinte korlát: a modell bizonyított vázat paraméterezett, nem
  szabad 6502 kódot írt. Ékezetek a gépen nem jelennek meg. A hívás
  Node-ban, connectoron át történt, nem a RETROHUB.html böngészős
  felületén kulcs nélkül.
- Vezetékek: `generate.js`, `pollinations-bridge.py`.
  A többi .prg a 21 váz VICE-tesztjéhez generált példány.
