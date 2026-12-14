#!/usr/bin/env node
/* mc-zx81.js teszt: minden gépi kódú váz fordul alap- és eltérő
   paraméterekkel is; .p fájlok a screenshots/mc81-<nev>.p helyre.
   Futtatás: node fejlesztes/v9/teszt-mc-zx81.js */
'use strict';
var fs = require('fs');
var path = require('path');

var zx81 = require('./zx81gen.js');
var mc = require('./mc-zx81.js')({ asmToP: zx81.asmToP, zx81codes: zx81.zx81codes });

var outDir = path.join(__dirname, '..', '..', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

var variants = [
  {},
  { title: 'Teszt Árvíz 2', speed: 9, difficulty: 5, time: 30,
    rows: 2, cols: 4, roadWidth: 16, distance: 900, stations: 9,
    maxSpeed: 12, theme: 'urhajo', target: 60 },
  { title: 'Lassu konnyu', speed: 1, difficulty: 1, time: 99,
    rows: 5, cols: 8, roadWidth: 6, distance: 100, stations: 1,
    maxSpeed: 3, theme: 'barlang', target: 12 }
];

var failed = 0;
console.log('vaz            gepi-kod   .p    valtozatok');
Object.keys(mc.templates).forEach(function (name) {
  var t = mc.templates[name];
  try {
    var sizes = variants.map(function (p) {
      var r = t.build(JSON.parse(JSON.stringify(p)));
      if (r.kind !== 'asm') throw new Error('kind != asm: ' + r.kind);
      if (r.template !== name) throw new Error('template != ' + name);
      if (!r.bytes || r.bytes.length !== r.size) throw new Error('bytes/size elteres');
      if (r.mcSize > 12000) throw new Error('gepi kod tul nagy: ' + r.mcSize);
      return r;
    });
    var file = path.join(outDir, 'mc81-' + name + '.p');
    fs.writeFileSync(file, Buffer.from(sizes[0].bytes));
    console.log(name.padEnd(15) +
      String(sizes[0].mcSize).padStart(6) +
      String(sizes[0].size).padStart(7) +
      '   ' + sizes.map(function (r) { return r.mcSize; }).join('/') +
      '  -> screenshots/mc81-' + name + '.p');
  } catch (e) {
    failed++;
    console.log(name.padEnd(15) + 'HIBA: ' + e.message);
  }
});
console.log(failed ? ('HIBAS VAZAK: ' + failed) : 'MINDEN VAZ FORDUL');
process.exit(failed ? 1 : 0);
