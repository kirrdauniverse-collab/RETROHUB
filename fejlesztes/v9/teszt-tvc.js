/* RHTVC teszt: mind a 18 gépi kódú váz fordul két paraméterezéssel,
   CAS fejléc és WAV szerkezet ellenőrzése, compileReply utak.
   Futtatás: node fejlesztes/v9/teszt-tvc.js
   Szimulátoros futtatás: teszt-tvc/ CAS fájlok + tvcsim harness. */
'use strict';
const assert = require('assert');
const tvc = require('./tvcgen.js');

const names = Object.keys(tvc.TEMPLATES);
assert.strictEqual(names.length, 21, '21 TVC váz kell (18 játék + 3 app)');
let totalMc = 0;
for (const k of names) {
  for (const p of [{}, { title: 'TESZT JATEK', difficulty: 5, speed: 9, time: 600, lives: 9 },
                   { difficulty: 1, speed: 1, time: 20, wall: 2, accent: 5, ink: 6 }]) {
    const r = tvc.TEMPLATES[k].build(p);
    assert.strictEqual(r.cas[0], 0x11, k + ' CAS fejléc');
    assert.strictEqual(r.cas[0x81], 1, k + ' programfájl');
    const size = r.cas[0x82] | (r.cas[0x83] << 8);
    assert.strictEqual(0x90 + size, r.cas.length, k + ' CAS méret');
    assert.strictEqual(r.cas[0x84], 0xFF, k + ' autostart');
    assert.strictEqual(r.cas[0x90], 0x0F, k + ' BASIC betöltősor');
    assert.ok(r.mcSize > 2000 && r.mcSize < 0x8000 - 0x1A03, k + ' gépi kód méret');
    assert.strictEqual(String.fromCharCode(...r.wav.slice(0, 4)), 'RIFF', k + ' WAV');
    totalMc += r.mcSize;
  }
  console.log(k, 'OK');
}
/* compileReply: sablon sima névvel, _mc névvel, engine mc, asm, hibák */
let r = tvc.compileReply('```tvc-template\n{"template":"fps","title":"X","time":90}\n```');
assert.strictEqual(r.template, 'fps_mc');
r = tvc.compileReply('{"template":"pacman_mc","difficulty":3}');
assert.strictEqual(r.template, 'pacman_mc');
r = tvc.compileReply('{"template":"snake","engine":"mc"}');
assert.strictEqual(r.template, 'snake_mc');
assert.throws(() => tvc.compileReply('{"template":"snake","engine":"basic"}'), /csak gépi kód/);
assert.throws(() => tvc.compileReply('{"template":"nincsilyen"}'), /Ismeretlen sablon/);
r = tvc.compileReply('```asm\nstart di\n ld a,0x90\n out (2),a\nloop jr loop\n```');
assert.strictEqual(r.kind, 'asm');
assert.ok(tvc.SYS.includes('VIDEOTON TVC 64K KNOWLEDGE'));
console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / (names.length * 3)), 'bájt. MINDEN TESZT OK');
