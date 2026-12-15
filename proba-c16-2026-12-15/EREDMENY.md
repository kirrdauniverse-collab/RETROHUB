# RETROHUB C16 külső modell próba (2026-12-15)

- Kérés: `prompt.txt` (FPS elhagyott űrállomáson, minden opcióval).
- Külső modell hívás: Pollinations `gen.pollinations.ai`,
  `custom.pollinations` connectoron át (Sanyi kulcsa, az érték nem
  látható), kért modell `openai`, válaszoló modell a szolgáltató
  szerint `gpt-5.4-nano-2026-03-17`, HTTP 200, 5,17 s.
- A modell első körben, javítás nélkül `fps_mc` sablont választott
  minden kért opcióval (wallVariety, aliens, handWeapon,
  weaponSwitch, pickups, goal, loadingScreen, background, settings,
  sprites), plusz kéréstől eltérően versus splitScreen-t is.
  Cím: „NEON ŰRÁLLOMÁS", idő 240, nehézség 5. Nyers válasz:
  `modell-valasz-1.json`, `eredmeny.json`.
- RETROHUB `RHC16.generate()` köre Node-ban fordította:
  `RETROHUB-AI-C16.prg`, 4752 bájt, gépi kód 4738 bájt.
- VICE xplus4 c16pal: beállításképernyő megjelenik
  (`../screenshots/c16/ai-fps-title.png`).
- Őszinte korlát: a modell bizonyított vázat paraméterezett, nem
  szabad 6502 kódot írt. A célszöveg magyarsága hibás, ékezetek a
  gépen nem jelennek meg. A hívás Node-ban, connectoron át történt,
  nem a RETROHUB.html böngészős felületén kulcs nélkül.
- Vezetékek: `generate.js`, `pollinations-bridge.py`.
  A többi .prg a 21 váz VICE-tesztjéhez generált példány.
