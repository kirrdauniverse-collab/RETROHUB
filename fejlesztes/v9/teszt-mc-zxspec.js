#!/usr/bin/env node
/* ================================================================
   RETROHUB — mc-zxspec.js gépi kódú Spectrum vázak Node tesztje
   Minden vázat lefordít alapértelmezett és eltérő paraméterekkel,
   kiírja a méreteket, és az alapértelmezett .tap fájlokat
   elmenti a screenshots/mcspec-<nev>.tap helyre (emulátor-teszthez).
   Futtatás: node fejlesztes/v9/teszt-mc-zxspec.js
   ================================================================ */
'use strict';
var fs = require('fs');
var path = require('path');
var spec = require('./zxspecgen.js');
var mc = require('./mc-zxspec.js')({ asmToTap: spec.asmToTap });

var OUTDIR = path.join(__dirname, '..', '..', 'screenshots');

/* eltérő paraméterek vázanként (cím, nehézség, sebesség, színek +
   váz-specifikus értékek) */
var ALT = {
  labirintus_mc: { title: 'TESZT LABIRINTUS', time: 45 },
  platform_mc: { title: 'TESZT PLATFORM', layout: 3, time: 80 },
  galaga_mc: { title: 'TESZT URHAJO', rows: 5, cols: 9 },
  pacman_mc: { title: 'TESZT PONTGYUJTO', time: 120, lives: 5 },
  fps_mc: { title: 'TESZT 3D', time: 60, wall: 3, sky: 6, ground: 2 },
  thirdperson_mc: { title: 'TESZT UTAZAS', distance: 120, lives: 5 },
  openttd_mc: { title: 'TESZT VASUT', goal: 2000, money: 900,
    cost: 400, months: 60 },
  settlers_mc: { title: 'TESZT TELEP', goal: 12, rounds: 40, wood: 40 },
  kaland_mc: { title: 'TESZT KALAND', theme: 'erdo',
    treasure: 'EZUST SERLEG' },
  autos_mc: { title: 'TESZT AUTOS', roadWidth: 8, distance: 900 },
  sokoban_mc: { title: 'TESZT DOBOZ', level: 2, steps: 90 },
  snake_mc: { title: 'TESZT KIGYO', goal: 30 },
  donkey_mc: { title: 'TESZT HORDOS', barrels: 4, lives: 5 },
  breakout_mc: { title: 'TESZT FAL', rows: 6, paddle: 7, lives: 5 },
  dungeon_mc: { title: 'TESZT KAZAMATA', time: 90, hp: 20 },
  rpg_mc: { title: 'TESZT KALANDOR', time: 120, hp: 20 },
  vonatos_mc: { title: 'TESZT VONAT', stations: 5, distance: 110 },
  repulos_mc: { title: 'TESZT REPULOS', distance: 700, wind: 4,
    fuel: 200 }
};
var COMMON_ALT = { difficulty: 5, speed: 8, border: 2, paper: 1,
  ink: 7, accent: 6 };

function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

var names = Object.keys(mc.templates);
var failed = 0;
console.log('RETROHUB mc-zxspec teszt: ' + names.length + ' váz');
console.log('váz                  gépi kód   .tap     eltérő param. gépi kód/.tap');
names.forEach(function (name) {
  try {
    var tpl = mc.templates[name];
    var r = tpl.build({});
    var altParams = Object.assign({}, COMMON_ALT, ALT[name] || {});
    var r2 = tpl.build(altParams);
    check(r.kind === 'asm', 'kind nem asm');
    var expectedOrg = name === 'gyujtogetos_mc' ? 24576 : 32768;
    check(r.org === expectedOrg, 'ORG nem ' + expectedOrg + ': ' + r.org);
    check(r.bytes && r.bytes.length === r.size, 'tap méret eltér');
    check(r.mcSize > 2000, 'gyanúsan kicsi gépi kód: ' + r.mcSize);
    check(r.org + r.mcSize <= 65536, 'gépi kód túlnyúlik');
    check(r.source.indexOf('ORG ' + expectedOrg) === 0, 'forrás nem várt ORG-gal indul');
    check(r2.org === expectedOrg && r2.mcSize > 2000, 'eltérő param. hibás');
    var r16 = tpl.build({ memory: 16 });
    var r48 = tpl.build({ memory: 48 });
    check(r16.org === 24576 && r16.org + r16.mcSize <= 32768, name + ': hibás 16K térkép');
    check(r48.org === 32768 && r48.org + r48.mcSize <= 65536, name + ': hibás 48K térkép');
    check(r2.source !== r.source,
      'eltérő paraméter nem változtatott a forráson');
    var tapPath = path.join(OUTDIR, 'mcspec-' + name + '.tap');
    fs.writeFileSync(tapPath, Buffer.from(r.bytes));
    console.log(
      name.padEnd(20) + String(r.mcSize).padStart(7) + ' B' +
      String(r.size).padStart(8) + ' B' +
      String(r2.mcSize).padStart(14) + ' B /' + r2.size + ' B' +
      '  -> screenshots/mcspec-' + name + '.tap');
  } catch (e) {
    failed++;
    console.log(name.padEnd(20) + 'HIBA: ' + e.message);
  }
});
if (failed) {
  console.log('EREDMÉNY: ' + failed + ' váz HIBÁS');
  process.exit(1);
}
console.log('EREDMÉNY: mind a ' + names.length +
  ' váz lefordult alap- és eltérő paraméterekkel, .tap mentve.');
