/* RHAMIGAGEN teszt: mind a 21 gépi kódú 68000 váz fordul több
   paraméterezéssel és opciókkal, ADF/bootblock szerkezet és
   checksum ellenőrzése, compileReply utak, assembler hibák.
   Futtatás: node fejlesztes/v9/teszt-amiga.js
   Szimulátoros bizonyíték: ami-sim.py (68000+chipset) képernyőképek
   (screenshots/amiga/), cím- és játékképernyő a vázakra,
   billentyű-script mozgással; korábbi fs-uae bizonyítás a 9 vázra. */
'use strict';
const assert = require('assert');
const ami = require('./amigagen.js');

const names = Object.keys(ami.TEMPLATES);
assert.strictEqual(names.length, 21, '21 Amiga váz kell (teljes műfajkészlet)');
let totalMc = 0, checks = 0, builds = 0;
for (const k of names) {
  for (const p of [{},
                   { title: 'TESZT JATEK', difficulty: 5, speed: 9, time: 600, lives: 9 },
                   { difficulty: 1, speed: 1, time: 20, paper: 0, accent: 5, ink: 6, wall: 2 },
                   { options: { loadingScreen: 'space', background: 'stars',
                                settings: true, sprites: true,
                                twoPlayer: true, bonusLevel: true,
                                coins: true, wavePattern: 'sine',
                                collectibles: true, enemies: true,
                                goal: { stars: 2 }, instructions: true,
                                music: true, aliens: 6, weapon: 2,
                                pickups: true, minimap: true,
                                traffic: 4, barrels: 5, monsters: 6,
                                treasure: true, levels: 3, encounters: 3,
                                theme: 'castle', cargo: 5, vehicles: 2,
                                events: true, fuel: 90, bombs: true } },
                   { options: { loadingScreen: { theme: 'castle', text: 'BETOLTES' },
                                background: 'checker' } },
                   { autostart: true }]) {
    const r = ami.TEMPLATES[k].build(p);
    assert.strictEqual(r.adf.length, 901120, k + ' ADF méret (880 KB)');
    assert.strictEqual(String.fromCharCode(r.adf[0], r.adf[1], r.adf[2], r.adf[3]),
      'DOS\0', k + ' bootblock DOS jel');
    assert.strictEqual(ami.bootChecksum(r.adf), 0xFFFFFFFF,
      k + ' bootblock checksum (egyes komplemens)');
    assert.strictEqual((r.adf[8] << 24 | r.adf[9] << 16 | r.adf[10] << 8 | r.adf[11]) >>> 0,
      880, k + ' gyökérblokk mutató');
    assert.ok(r.mcSize > 4000, k + ' gépi kód méret: ' + r.mcSize);
    assert.ok(0x30000 + r.mcSize <= 0x50000, k + ' chip RAM-ba fér (bitplane alatt)');
    assert.strictEqual(r.size, r.adf.length, k + ' méret mező');
    totalMc += r.mcSize; checks++; builds++;
  }
  console.log(k, 'OK');
}
/* compileReply: sablon sima névvel, _mc névvel, engine mc, asm, hibák */
let r = ami.compileReply('```amiga-template\n{"template":"galaga","title":"X","time":90,"options":{"twoPlayer":true,"coins":true}}\n```');
assert.strictEqual(r.template, 'galaga_mc'); checks++;
r = ami.compileReply('{"template":"pacman_mc","difficulty":3}');
assert.strictEqual(r.template, 'pacman_mc'); checks++;
r = ami.compileReply('{"template":"snake","engine":"mc","target":20}');
assert.strictEqual(r.template, 'snake_mc'); checks++;
r = ami.compileReply('{"template":"calculator"}');
assert.strictEqual(r.template, 'szamologep_mc'); checks++;
assert.throws(() => ami.compileReply('{"template":"snake","engine":"basic"}'),
  /csak gépi kód/); checks++;
r = ami.compileReply('{"template":"fps","options":{"aliens":5,"minimap":true}}');
assert.strictEqual(r.template, 'fps_mc'); checks++;
assert.throws(() => ami.compileReply('{"template":"xyz_nincs"}'),
  /Ismeretlen sablon/); checks++;
r = ami.compileReply('```asm\nstart move.w #$7fff,$dff09a\nloop bra loop\n```');
assert.strictEqual(r.kind, 'asm'); checks++;
assert.strictEqual(r.adf.length, 901120); checks++;
/* assembler: Dn,Dn nem ADDX, címke kettőspont nélkül, hibák őszinték */
const enc = ami.assemble('start add.w d1,d5\n sub.w d0,d1\n eor.w d0,d1\n rts', 0x30000);
assert.strictEqual((enc.bytes[0] << 8) | enc.bytes[1], 0xDA41, 'add.w d1,d5 kódolás');
assert.strictEqual((enc.bytes[2] << 8) | enc.bytes[3], 0x9240, 'sub.w d0,d1 kódolás');
checks += 2;
assert.throws(() => ami.assemble(' move.w #1,nincsilyen', 0x30000),
  /ismeretlen címke/); checks++;
assert.throws(() => ami.assemble(' add.w $40000,$40002', 0x30000),
  /egyik operandus Dn/); checks++;
assert.ok(ami.SYS.includes('AMIGA 500 KNOWLEDGE')); checks++;
assert.ok(ami.SYS.includes('$DFF00C') && ami.SYS.includes('bootblock') &&
          ami.SYS.includes('JOY1DAT') && ami.SYS.includes('copper')); checks++;
/* motor: 4 bitplane, copper gradiens/scroll, blitter, Paula zene, sprite */
const src = ami.TEMPLATES.fps_mc.build({}).source;
for (const needle of ['$4200', 'copper_scroll_val', 'blit_bob', 'blit_rect',
                      'music_tick', 'mel_table', 'sprite_set', '$DFF058',
                      'plot_px', 'hline_px', 'rect_px', 'trap_px',
                      'line_px', 'disc_px', 'music_vol', 'saw_data',
                      '$DFF0B6', 'scroll_set']) {
  assert.ok(src.includes(needle), 'motor elem hiányzik: ' + needle); checks++;
}
assert.ok(ami.SYS.includes('21') && ami.SYS.includes('blitter')); checks++;
console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / builds), 'bájt,', checks, 'ellenőrzés. MINDEN TESZT OK');
