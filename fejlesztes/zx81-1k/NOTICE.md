# Forrás- és licencnotice

## Referenciaforrások

A ZX81 1 KB-os indító/DFILE megoldás és a kis méretű programképek
elrendezésének háttere:

- Johan “Dr. Beep” Koelman: *The Ultimate 1K ZX81 Coding Book*, ISBN
  9798320056647. A [pauloscustodio/zx81-1k](https://github.com/pauloscustodio/zx81-1k)
  README-je is erre a könyvre hivatkozik.
- [AdrianPilko/ZX81-1K-Experiments](https://github.com/AdrianPilko/ZX81-1K-Experiments),
  az 1 KB-os kísérletek és assembly-példák forrása.
- [pauloscustodio/zx81-1k](https://github.com/pauloscustodio/zx81-1k),
  referencia csomag. A csomag felső szintű `LICENSE` fájlja a
  **Clarified Artistic License**; a teljes szöveg e könyvtár
  [CLARIFIED-ARTISTIC-LICENSE.txt](CLARIFIED-ARTISTIC-LICENSE.txt) fájljában
  olvasható. Egyes referencia assembly-fájlok saját
  `Copyright (C) Paulo Custodio, 2024` és Artistic License 2.0 fejlécet
  is viselnek; ezek a notice-ok a referencia forrásfájlokban maradnak.

## RETROHUB-módosítás — 2026-12-25

A `block_catcher.asm` ebben a könyvtárban a referencia megoldás
RETROHUB-specifikus átdolgozása: saját `ZX81 BLOKK FOGAS` játéklogika,
paraméterezés, 8 aktív + 16 üres DFILE-sort, sorcím-tábla, build- és
validációs eszközök, valamint emulátoros bizonyítékok készültek.
A módosítást az assembly forrás fejlécében is jelöltük.

A referencia csomag license-e nem ruház át új licencet a RETROHUB egyéb
fájljaira; a jelen notice a forrás megjelölése és a módosítások
követhetősége miatt készült.
