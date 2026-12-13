# assets/ jegyzet — árva irány

Készült 2026-12-13-án.

## Tartalom

- `zx81_full.jpg`, `zx81_keys.jpg`, `zx81_keys4.jpg` — ZX81 billentyűzetfotók
- `zx81_keys4_crop.b64` — vágott billentyűzetkép base64-ben
- `manual_geo.json` — billentyűzet-koordináták

## Állapot

A `RETROHUB.html` v9.4.12 nem hivatkozik ezekre a fájlokra. Ez egy megkezdett irány volt: valódi ZX81 billentyűzetkép használata a virtuális billentyűzethez, kattintható billentyűkkel a koordináták alapján.

## Javaslat

Beépítés, nem archiválás: a ZX81 az egyik maggép, és a valódi billentyűzetkép sokat adna a hitelességhez. A base64 vágat mérete miatt a kép beágyazása növelné az egyfájlos HTML-t, ezt mérlegelni kell. Ha a beépítés nem történik meg a következő fejlesztési körben, archiválni kell a mappát, hogy ne lógjon árván a repóban.
