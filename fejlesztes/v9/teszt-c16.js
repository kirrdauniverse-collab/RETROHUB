/* RHC16 teszt: mind a 22 gépi kódú váz fordul több paraméterezéssel
   és opciókkal, PRG szerkezet ellenőrzése, compileReply utak.
   Futtatás: node fejlesztes/v9/teszt-c16.js
   Emulátoros bizonyíték: VICE xplus4 c16pal képernyőképek
   (screenshots/c16/), cím- és játékképernyő a korábbi 21 vázra. */
'use strict';
const assert = require('assert');
const c16 = require('./c16gen.js');

const names = Object.keys(c16.TEMPLATES);
assert.strictEqual(names.length, 22, '22 C16 váz kell (19 játék + 3 app)');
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
const c16Default = c16.TEMPLATES.gyujtogetos_mc.build({});
const plus4Default = c16.TEMPLATES.gyujtogetos_mc.build({ memory: 64 });
const plus4Large = c16.TEMPLATES.gyujtogetos_mc.build({
  memory: 64, levels: 5, enemies: 2, stars: 20
});
assert.strictEqual(c16Default.memory, 16);
assert.strictEqual(c16Default.profile, 'Commodore 16 16 KB');
const engineStart = /start:\n[\s\S]*?title_screen:/.exec(c16Default.asm)[0];
assert.ok(!/\btxs\b/.test(engineStart), 'a BASIC SYS veremét nem szabad felülírni');
assert.ok(c16Default.asm.includes('end_lose_sound:'));
assert.ok(c16Default.addressEnd <= 0x4000);
assert.ok(c16Default.asm.includes('map_level1:'));
assert.ok(!c16Default.asm.includes('map_level2:'));
assert.strictEqual(plus4Default.memory, 64);
assert.strictEqual(plus4Default.profile, 'Commodore Plus/4 64 KB');
assert.ok(plus4Default.addressEnd <= 0x8000);
assert.ok(plus4Default.asm.includes('map_level3:'));
assert.ok(plus4Default.asm.includes('g_step:'));
assert.ok(plus4Default.asm.includes('h_step:'));
assert.ok(plus4Large.asm.includes('map_level5:'));
assert.ok(plus4Large.addressEnd > plus4Default.addressEnd);
const nestedProfile = c16.TEMPLATES.gyujtogetos_mc.build({
  options: { memory: 64, levels: 4, enemies: 1, stars: 5 }
});
assert.strictEqual(nestedProfile.memory, 64);
assert.ok(nestedProfile.asm.includes('map_level4:'));
assert.ok(!nestedProfile.asm.includes('map_level5:'));
assert.ok(!nestedProfile.asm.includes('h_step:'));
const silent = c16.TEMPLATES.labirintus_mc.build({ sound: false });
assert.ok(silent.asm.includes('sound_on: db 0'));
assert.ok(silent.asm.includes('lda #0\n        sta sound_on'));
const loud = c16.TEMPLATES.labirintus_mc.build({ sound: true });
assert.ok(loud.asm.includes('sound_on: db 1'));
const falseOption = c16.TEMPLATES.galaga_mc.build({ options: { twoPlayer: false } });
const trueOption = c16.TEMPLATES.galaga_mc.build({ options: { twoPlayer: true } });
assert.notStrictEqual(falseOption.size, trueOption.size);
for (const [result, profile] of [
  [c16Default, c16.C16_16K_PROFILE],
  [plus4Default, c16.CPLUS4_64K_PROFILE],
  [plus4Large, c16.CPLUS4_64K_PROFILE]
]) {
  assert.deepStrictEqual(c16.checkResult(result, profile), []);
}
const wrongProfile = c16.checkResult(plus4Default, c16.C16_16K_PROFILE);
assert.ok(wrongProfile.some(issue => issue.includes('memóriaprofilja')));
assert.throws(() => c16.TEMPLATES.gyujtogetos_mc.build({
  fixedStar: true, starX: 1, starY: 1
}), /fixedStar/);

function assembledMaps(result) {
  const assembled = c16.assemble(result.asm, result.org);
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
    assert.strictEqual(starCount, target + (result.memory === 64 ? 4 : 0));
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

assertReachableMaps(c16Default, 3);
assertReachableMaps(plus4Default, 3);
assertReachableMaps(plus4Large, 20);
assertReachableMaps(nestedProfile, 5);
const fixedResult = c16.TEMPLATES.gyujtogetos_mc.build({
  fixedStar: true, starX: 3, starY: 1, stars: 3
});
assert.strictEqual(assembledMaps(fixedResult)[0][1 * 32 + 3], 42);
assertReachableMaps(fixedResult, 3);

const validOriginSource = 'ORG $100D\nstart sei\nloop jmp loop';
const validOrigin = c16.asmToPrg(validOriginSource, { org: '$100D' });
assert.strictEqual(validOrigin.org, 0x100D);
assert.strictEqual(validOrigin.addressEnd, validOrigin.org + validOrigin.mcSize);
assert.strictEqual(validOrigin.prg.length, validOrigin.mcSize + 14);
assert.deepStrictEqual(Array.from(validOrigin.prg.slice(14)),
  Array.from(c16.assemble(validOriginSource, 0x100D).bytes));
const noOrigin = c16.asmToPrg('start sei\nloop jmp loop', {});
assert.strictEqual(noOrigin.org, 0x100D);
assert.strictEqual(noOrigin.addressEnd, noOrigin.org + noOrigin.mcSize);
assert.throws(() => c16.asmToPrg('ORG 1\nstart sei\nloop jmp loop', {}), /nem \$100D/);
assert.throws(() => c16.asmToPrg(validOriginSource, { org: 1 }), /csak ORG \$100D/);
assert.throws(() => c16.asmToPrg('start sei\nORG $100D\nloop jmp loop', {}), /nem \$100D/);

console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / (names.length * 5)), 'bájt. MINDEN TESZT OK');
