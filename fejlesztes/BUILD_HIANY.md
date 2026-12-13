# Build-hiány jegyzet — RETROHUB újraépítés

Készült 2026-12-13-án. Őszinte állapot: **a `RETROHUB.html` jelenleg nem építhető újra a repóból.**

## Mi a gond

A `fejlesztes/build_v9.py` abszolút külső útvonalakra hivatkozik az eredeti készítő gépéről:

- `SRC` — RETROSHELL forrás HTML (`/home/z/my-project/upload/osszetevok/...`)
- `ZIP` — korábbi RETROHUB.html (`/home/z/my-project/upload/RETROHUB.html`)
- `AMIGA_SAE` — Amiga SAE forrás (`/home/z/my-project/upload/forras/amiga_proj/public/sae`)
- `LIB` — rwsrc könyvtár (`/home/z/my-project/upload/osszetevok/rwsrc/src/lib`)
- `PARTS` — v9 komponensek eredeti helye (`/home/z/my-project/scripts/v9`)
- `OUT` — kimenet (`/home/z/my-project/download/RETROHUB.html`)
- ROM fájlok: AROS ROM és ext, Amiga Kickstart 3.1 és 1.3 ROM

Ezek közül a repóban csak a `fejlesztes/v9/` komponensek vannak meg, és azok is kb. v9.3.7 állapotban. A v9.4.0–v9.4.12 javítások közvetlenül a kész HTML-be kerültek, a komponensekbe nincsenek visszavezetve.

## Helyreállítási terv

1. A v9.4-es patchek visszavezetése a `fejlesztes/v9/` komponensekbe, diff alapján a kész HTML és a komponensekből épített változat között.
2. Külső források (RETROSHELL, SAE, rwsrc) beszerzése vagy kiváltása, repó-relatív útvonalakkal, környezeti változókkal felülírhatóan.
3. ROM-ok kezelése: szerzői jogi okból ne kerüljenek új ROM-ok a repóba; a build kérje őket helyi mappából, egyértelmű hibaüzenettel, ha hiányoznak.
4. Amíg a build nem reprodukálja az aranyváltozatot (SHA-256 egyezés vagy dokumentált eltérés), a kész `RETROHUB.html` nem írható felül újraépítéssel. Lásd: [../ARANYVALTOZAT.md](../ARANYVALTOZAT.md).
