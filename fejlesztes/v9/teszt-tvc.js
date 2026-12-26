/* RHTVC teszt: mind a 18 gépi kódú váz fordul két paraméterezéssel,
   CAS fejléc és WAV szerkezet ellenőrzése, compileReply utak.
   Futtatás: node fejlesztes/v9/teszt-tvc.js
   Szimulátoros futtatás: teszt-tvc/ CAS fájlok + tvcsim harness. */
'use strict';
const assert = require('assert');
const tvc = require('./tvcgen.js');

const names = Object.keys(tvc.TEMPLATES);
assert.strictEqual(names.length, 22, '22 TVC váz kell (19 játék + 3 app)');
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
    assert.deepStrictEqual(tvc.checkResult(r), [], k + ' statikus eredmény');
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

assert.strictEqual(tvc.TVC_64K_PROFILE.memory, 64);
assert.strictEqual(tvc.TVC_64K_PROFILE.org, 0x1A03);
assert.strictEqual(tvc.TVC_64K_PROFILE.addressLimit, 0x8000);
const tvcDefault = tvc.TEMPLATES.gyujtogetos_mc.build({});
const tvcLarge = tvc.TEMPLATES.gyujtogetos_mc.build({ levels: 5, enemies: 2, stars: 20 });
const tvcNested = tvc.TEMPLATES.gyujtogetos_mc.build({
  options: { levels: 4, enemies: 1, stars: 5 }
});
assert.strictEqual(tvcDefault.memory, 64);
assert.strictEqual(tvcDefault.profile, 'Videoton TVC 64K');
assert.strictEqual(tvcDefault.org, 0x1A03);
assert.ok(tvcDefault.addressEnd <= 0x8000);
assert.ok(tvcDefault.asm.includes('map_level3:'));
assert.ok(!tvcDefault.asm.includes('map_level4:'));
assert.ok(tvcLarge.asm.includes('map_level5:'));
assert.ok(tvcLarge.addressEnd > tvcDefault.addressEnd);
assert.ok(tvcNested.asm.includes('map_level4:'));
assert.ok(!tvcNested.asm.includes('map_level5:'));
assert.ok(tvcNested.asm.includes('gy1_erase'));
assert.ok(!tvcNested.asm.includes('gy2_erase'));
assert.ok(!tvcDefault.asm.includes('jp z,gy_life_lost'), 'falba ütközés nem azonnali életvesztés');
assert.throws(() => tvc.TEMPLATES.gyujtogetos_mc.build({
  fixedStar: true, starX: 1, starY: 1
}), /fixedStar/);

function tvcAssembledMaps(result) {
  const assembled = tvc.assemble(result.asm, result.org);
  const maps = [];
  for (let level = 1; level <= 5; level++) {
    const address = assembled.labels['MAP_LEVEL' + level];
    if (address === undefined) continue;
    maps.push(Array.from(assembled.bytes.slice(address - result.org,
      address - result.org + 32 * 21)));
  }
  return maps;
}

function assertTvcReachableMaps(result, target) {
  const maps = tvcAssembledMaps(result);
  assert.ok(maps.length > 0);
  for (const map of maps) {
    assert.strictEqual(map.length, 32 * 21);
    const starCount = map.filter(value => value === tvc.TILE.star).length;
    assert.strictEqual(starCount, target + 4);
    const seen = new Set(['1,1']), queue = [[1, 1]];
    let reachableStars = 0;
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      if (map[y * 32 + x] === tvc.TILE.star) reachableStars++;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const key = nx + ',' + ny;
        if (nx < 0 || ny < 0 || nx >= 32 || ny >= 21 || seen.has(key) ||
            map[ny * 32 + nx] === tvc.TILE.wall ||
            map[ny * 32 + nx] === tvc.TILE.brick) continue;
        seen.add(key); queue.push([nx, ny]);
      }
    }
    assert.strictEqual(reachableStars, starCount, 'minden TVC csillag elérhető');
    assert.ok(reachableStars >= target, 'a TVC győzelmi cél elérhető');
  }
}

assertTvcReachableMaps(tvcDefault, 3);
assertTvcReachableMaps(tvcLarge, 20);
assertTvcReachableMaps(tvcNested, 5);
const tvcFixed = tvc.TEMPLATES.gyujtogetos_mc.build({
  fixedStar: true, starX: 3, starY: 1, stars: 3
});
assert.strictEqual(tvcAssembledMaps(tvcFixed)[0][1 * 32 + 3], tvc.TILE.star);
assertTvcReachableMaps(tvcFixed, 3);

const tvcSilent = tvc.TEMPLATES.labirintus_mc.build({ sound: false });
const tvcLoud = tvc.TEMPLATES.labirintus_mc.build({ sound: true });
assert.notStrictEqual(tvcSilent.source, tvcLoud.source);
assert.ok(tvcSilent.source.includes('ld a,0\n        ld (SETSND),a'));
assert.ok(tvcSilent.source.includes('ld a,(SETSND)'));
assert.ok(tvcSilent.source.includes('play_melody ld a,(SETSND)'));
const tvcNestedSilent = tvc.TEMPLATES.labirintus_mc.build({ options: { sound: false } });
assert.ok(tvcNestedSilent.source.includes('ld a,0\n        ld (SETSND),a'));

const tvcValidSource = 'ORG $1A03\nstart di\nloop jr loop';
const tvcValid = tvc.asmToCas(tvcValidSource, 'TESZT', { org: '$1A03' });
assert.strictEqual(tvcValid.org, 0x1A03);
assert.strictEqual(tvcValid.addressEnd, tvcValid.org + tvcValid.mcSize);
assert.strictEqual(tvcValid.cas[0], 0x11);
assert.strictEqual(tvcValid.cas[0x84], 0xFF);
assert.deepStrictEqual(tvc.checkResult(tvcValid), []);
const tvcNoOrigin = tvc.asmToCas('start di\nloop jr loop', 'TESZT');
assert.strictEqual(tvcNoOrigin.org, 0x1A03);
assert.strictEqual(tvcNoOrigin.addressEnd, tvcNoOrigin.org + tvcNoOrigin.mcSize);
assert.throws(() => tvc.asmToCas('ORG $1000\nstart di\nloop jr loop'), /only|csak|ORG/i);
assert.throws(() => tvc.asmToCas(tvcValidSource, 'TESZT', { org: 1 }), /csak ORG/);
assert.throws(() => tvc.asmToCas('start di\nORG $1A03\nloop jr loop'), /csak/);
const tvcInconsistent = Object.assign({}, tvcDefault, { addressEnd: tvcDefault.addressEnd + 1 });
assert.ok(tvc.checkResult(tvcInconsistent).some(issue => issue.includes('nem konzisztens')));
const tvcBadCas = new Uint8Array(tvcDefault.cas); tvcBadCas[0] = 0;
assert.ok(tvc.checkResult(Object.assign({}, tvcDefault, { cas: tvcBadCas, bytes: tvcBadCas }))
  .some(issue => issue.includes('CAS')));

console.log('Összesen', names.length, 'váz, átlag gépi kód',
  Math.round(totalMc / (names.length * 3)), 'bájt. MINDEN TESZT OK');
