/* RHC64 teszt: mind a 22 gépi kódú váz fordul több paraméterezéssel
   és opciókkal, PRG szerkezet ellenőrzése, compileReply utak.
   Futtatás: node fejlesztes/v9/teszt-c64.js
   Emulátoros bizonyíték: VICE x64sc PAL képernyőképek
   (screenshots/c64/), cím- és játékképernyő mind a 21 vázra. */
'use strict';
const assert = require('assert');
const c64 = require('./c64gen.js');

const names = Object.keys(c64.TEMPLATES);
assert.strictEqual(names.length, 22, '22 C64 váz kell (19 játék + 3 app)');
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

const c64Default = c64.TEMPLATES.gyujtogetos_mc.build({});
const c64Large = c64.TEMPLATES.gyujtogetos_mc.build({ levels: 5, enemies: 2, stars: 20 });
const c64Nested = c64.TEMPLATES.gyujtogetos_mc.build({
  options: { levels: 4, enemies: 1, stars: 5 }
});
assert.strictEqual(c64Default.memory, 64);
assert.strictEqual(c64Default.profile, 'Commodore 64 64 KB');
assert.strictEqual(c64Default.org, 0x080D);
assert.ok(c64Default.addressEnd <= 0xA000);
assert.ok(c64Default.asm.includes('map_level3:'));
assert.ok(!c64Default.asm.includes('map_level4:'));
assert.ok(c64Large.asm.includes('map_level5:'));
assert.ok(c64Large.addressEnd > c64Default.addressEnd);
assert.ok(c64Nested.asm.includes('map_level4:'));
assert.ok(!c64Nested.asm.includes('map_level5:'));
assert.ok(!c64Nested.asm.includes('h_step:'));
assert.deepStrictEqual(c64.checkResult(c64Default, c64.C64_64K_PROFILE), []);
const inconsistent = Object.assign({}, c64Default, { addressEnd: c64Default.addressEnd + 1 });
assert.ok(c64.checkResult(inconsistent, c64.C64_64K_PROFILE)
  .some(issue => issue.includes('nem konzisztens')));
const silent = c64.TEMPLATES.labirintus_mc.build({ sound: false });
assert.ok(silent.asm.includes('sound_on: db 0'));
assert.ok(silent.asm.includes('lda #0\n        sta sound_on'));
const loud = c64.TEMPLATES.labirintus_mc.build({ sound: true });
assert.ok(loud.asm.includes('sound_on: db 1'));
const falseOption = c64.TEMPLATES.galaga_mc.build({ options: { twoPlayer: false } });
const trueOption = c64.TEMPLATES.galaga_mc.build({ options: { twoPlayer: true } });
assert.notStrictEqual(falseOption.size, trueOption.size);
assert.throws(() => c64.TEMPLATES.gyujtogetos_mc.build({
  fixedStar: true, starX: 1, starY: 1
}), /fixedStar/);

function assembledMaps(result) {
  const assembled = c64.assemble(result.asm, result.org);
  const maps = [];
  for (let level = 1; level <= 5; level++) {
    const address = assembled.symbols['map_level' + level];
    if (address === undefined) continue;
    maps.push(Array.from(assembled.bytes.slice(address - result.org,
      address - result.org + 32 * 20)));
  }
  return maps;
}

function assertReachableMaps(result, target) {
  const maps = assembledMaps(result);
  assert.ok(maps.length > 0);
  for (const map of maps) {
    assert.strictEqual(map.length, 32 * 20);
    const starCount = map.filter(value => value === 42).length;
    assert.strictEqual(starCount, target + 4);
    const seen = new Set(['1,1']), queue = [[1, 1]];
    let reachableStars = 0;
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      if (map[y * 32 + x] === 42) reachableStars++;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const key = nx + ',' + ny;
        if (nx < 0 || ny < 0 || nx >= 32 || ny >= 20 || seen.has(key) ||
            map[ny * 32 + nx] === 160) continue;
        seen.add(key); queue.push([nx, ny]);
      }
    }
    assert.strictEqual(reachableStars, starCount, 'minden csillag elérhető');
    assert.ok(reachableStars >= target, 'a győzelmi cél elérhető');
  }
}

assertReachableMaps(c64Default, 3);
assertReachableMaps(c64Large, 20);
assertReachableMaps(c64Nested, 5);
const fixedResult = c64.TEMPLATES.gyujtogetos_mc.build({
  fixedStar: true, starX: 3, starY: 1, stars: 3
});
assert.strictEqual(assembledMaps(fixedResult)[0][1 * 32 + 3], 42);
assertReachableMaps(fixedResult, 3);

const validOriginSource = 'ORG $080D\nstart sei\nloop jmp loop';
const validOrigin = c64.asmToPrg(validOriginSource, { org: '$080D' });
assert.strictEqual(validOrigin.org, 0x080D);
assert.strictEqual(validOrigin.addressEnd, validOrigin.org + validOrigin.mcSize);
assert.strictEqual(validOrigin.prg.length, validOrigin.mcSize + 14);
assert.deepStrictEqual(Array.from(validOrigin.prg.slice(14)),
  Array.from(c64.assemble(validOriginSource, 0x080D).bytes));
const noOrigin = c64.asmToPrg('start sei\nloop jmp loop', {});
assert.strictEqual(noOrigin.org, 0x080D);
assert.strictEqual(noOrigin.addressEnd, noOrigin.org + noOrigin.mcSize);
assert.throws(() => c64.asmToPrg('ORG 1\nstart sei\nloop jmp loop', {}), /nem \$080D/);
assert.throws(() => c64.asmToPrg(validOriginSource, { org: 1 }), /csak ORG \$080D/);
assert.throws(() => c64.asmToPrg('start sei\nORG $080D\nloop jmp loop', {}), /nem \$080D/);
const engineStart = /start:\n[\s\S]*?title_screen:/.exec(c64Default.asm)[0];
assert.ok(!/\btxs\b/.test(engineStart), 'a BASIC SYS veremét nem szabad felülírni');
assert.ok(c64Default.asm.includes('end_lose_sound:'));

console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / (names.length * 5)), 'bájt. MINDEN TESZT OK');
