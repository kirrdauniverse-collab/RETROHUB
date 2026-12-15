/* RHC16 teszt: mind a 21 gépi kódú váz fordul több paraméterezéssel
   és opciókkal, PRG szerkezet ellenőrzése, compileReply utak.
   Futtatás: node fejlesztes/v9/teszt-c16.js
   Emulátoros bizonyíték: VICE xplus4 c16pal képernyőképek
   (screenshots/c16/), cím- és játékképernyő mind a 21 vázra. */
'use strict';
const assert = require('assert');
const c16 = require('./c16gen.js');

const names = Object.keys(c16.TEMPLATES);
assert.strictEqual(names.length, 21, '21 C16 váz kell (18 játék + 3 app)');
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
    const r = c16.TEMPLATES[k].build(p);
    assert.strictEqual(r.prg[0] | (r.prg[1] << 8), 0x1001, k + ' PRG betöltési cím');
    /* BASIC stub: 10 SYS4109 */
    assert.strictEqual(r.prg[6], 0x9E, k + ' SYS token');
    assert.strictEqual(Buffer.from(r.prg.slice(7, 11)).toString('latin1'),
      '4109', k + ' SYS4109 stub');
    assert.ok(r.mcSize > 1000, k + ' gépi kód méret');
    assert.ok(0x100D + r.mcSize <= 0x4000, k + ' C16 16K RAM-ba fér');
    /* kód nem érhet bele a RAM-karakterkészletbe ($3800) */
    assert.ok(0x100D + r.mcSize < 0x3800, k + ' kód a charset terület alatt marad');
    for (const frag of ['charset_init:', 'glyph_160:', 'title_anim:', 'beep_ctrl', 'sta $fd30'])
      assert.ok(r.asm.includes(frag), k + ' hardverkihasználás: ' + frag);
    assert.strictEqual(r.size, r.prg.length, k + ' PRG méret');
    totalMc += r.mcSize;
  }
  console.log(k, 'OK');
}
/* compileReply: sablon sima névvel, _mc névvel, engine mc, asm, hibák */
let r = c16.compileReply('```c16-template\n{"template":"fps","title":"X","time":90}\n```');
assert.strictEqual(r.template, 'fps_mc');
r = c16.compileReply('{"template":"pacman_mc","difficulty":3}');
assert.strictEqual(r.template, 'pacman_mc');
r = c16.compileReply('{"template":"snake","engine":"mc"}');
assert.strictEqual(r.template, 'snake_mc');
r = c16.compileReply('{"template":"calendar","options":{"year":2026,"month":12,"day":15}}');
assert.strictEqual(r.template, 'naptar_mc');
assert.throws(() => c16.compileReply('{"template":"snake","engine":"basic"}'), /csak gépi kód/);
assert.throws(() => c16.compileReply('{"template":"nincsilyen"}'), /Ismeretlen sablon/);
r = c16.compileReply('```asm\nstart sei\n lda #$32\n sta $ff19\nloop jmp loop\n```');
assert.strictEqual(r.kind, 'asm');
assert.ok(c16.SYS.includes('COMMODORE 16 / PLUS/4 KNOWLEDGE'));
assert.ok(c16.SYS.includes('$FD30') && c16.SYS.includes('SYS4109'));
assert.ok(c16.SYS.includes('RAM $3800') && c16.SYS.includes('Joystick port 2'));
console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / (names.length * 5)), 'bájt. MINDEN TESZT OK');
