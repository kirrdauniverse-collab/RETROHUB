/* RHC64 teszt: mind a 21 gépi kódú váz fordul több paraméterezéssel
   és opciókkal, PRG szerkezet ellenőrzése, compileReply utak.
   Futtatás: node fejlesztes/v9/teszt-c64.js
   Emulátoros bizonyíték: VICE x64sc PAL képernyőképek
   (screenshots/c64/), cím- és játékképernyő mind a 21 vázra. */
'use strict';
const assert = require('assert');
const c64 = require('./c64gen.js');

const names = Object.keys(c64.TEMPLATES);
assert.strictEqual(names.length, 21, '21 C64 váz kell (18 játék + 3 app)');
let totalMc = 0;
for (const k of names) {
  for (const p of [{},
                   { title: 'TESZT JATEK', difficulty: 5, speed: 9, time: 600, lives: 9 },
                   { difficulty: 1, speed: 1, time: 20, wall: 2, accent: 5, ink: 6 },
                   { options: { loadingScreen: 'space', background: 'stars',
                                settings: true, sprites: true, aliens: 4,
                                handWeapon: true, weaponSwitch: true,
                                pickups: true, wallVariety: true,
                                twoPlayer: true, bonusLevel: 2, coins: true,
                                shop: true, wavePattern: 'dive',
                                instructions: true, collectibles: 5,
                                enemies: 3, resources: true, modern: true,
                                splitScreen: 'coop' } },
                   { options: { splitScreen: 'versus' } }]) {
    const r = c64.TEMPLATES[k].build(p);
    assert.strictEqual(r.prg[0] | (r.prg[1] << 8), 0x0801, k + ' PRG betöltési cím');
    /* BASIC stub: 10 SYS2061 */
    assert.strictEqual(r.prg[6], 0x9E, k + ' SYS token');
    assert.strictEqual(Buffer.from(r.prg.slice(7, 11)).toString('latin1'),
      '2061', k + ' SYS2061 stub');
    assert.ok(r.mcSize > 1000, k + ' gépi kód méret');
    assert.ok(0x080D + r.mcSize <= 0xA000, k + ' C64 RAM-ba fér ($A000 alatt)');
    /* kód nem érhet bele a sprite-adatba ($3000) és a RAM-karakterkészletbe ($3800) */
    assert.ok(0x080D + r.mcSize < 0x3000, k + ' kód a sprite/charset terület alatt marad');
    for (const frag of ['charset_init:', 'glyph_160:', 'irq_handler:', 'title_anim:', 'beep_wave'])
      assert.ok(r.asm.includes(frag), k + ' hardverkihasználás: ' + frag);
    assert.strictEqual(r.size, r.prg.length, k + ' PRG méret');
    totalMc += r.mcSize;
  }
  console.log(k, 'OK');
}
/* compileReply: sablon sima névvel, _mc névvel, engine mc, asm, hibák */
let r = c64.compileReply('```c64-template\n{"template":"fps","title":"X","time":90}\n```');
assert.strictEqual(r.template, 'fps_mc');
r = c64.compileReply('{"template":"pacman_mc","difficulty":3}');
assert.strictEqual(r.template, 'pacman_mc');
r = c64.compileReply('{"template":"snake","engine":"mc"}');
assert.strictEqual(r.template, 'snake_mc');
r = c64.compileReply('{"template":"calendar","options":{"year":2026,"month":12,"day":15}}');
assert.strictEqual(r.template, 'naptar_mc');
assert.throws(() => c64.compileReply('{"template":"snake","engine":"basic"}'), /csak gépi kód/);
assert.throws(() => c64.compileReply('{"template":"nincsilyen"}'), /Ismeretlen sablon/);
r = c64.compileReply('```asm\nstart sei\n lda #$32\n sta $d020\nloop jmp loop\n```');
assert.strictEqual(r.kind, 'asm');
assert.ok(c64.SYS.includes('COMMODORE 64 KNOWLEDGE'));
assert.ok(c64.SYS.includes('$DC00') && c64.SYS.includes('SYS2061') && c64.SYS.includes('$D400') && c64.SYS.includes('sprite'));
assert.ok(c64.SYS.includes('RAM charset') && c64.SYS.includes('Raster IRQ') && c64.SYS.includes('port 1'));
console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / (names.length * 5)), 'bájt. MINDEN TESZT OK');
