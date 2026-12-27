'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const nes = require('./nesgen.js');

const context = {};
vm.createContext(context);
vm.runInContext(fs.readFileSync(__dirname + '/_strip_cpu6502.js', 'utf8') +
  '\nthis.Cpu6502 = Cpu6502;', context);
const Cpu6502 = context.Cpu6502;
const names = Object.keys(nes.TEMPLATES);
assert.deepStrictEqual(names, ['labirintus_mc', 'paint_mc']);

function makeBus(rom, controller) {
  const mem = new Uint8Array(65536);
  const ppu = { writes: [], oam: [], regWrites: [], addr: 0, high: 0, hasHigh: false,
    statusReads: 0, controller: controller || [], controllerIndex: 0, oamAddr: 0 };
  return { mem, ppu,
    read(address) {
      const a = address & 0xFFFF;
      if (a >= 0x8000) return rom[16 + a - 0x8000] || 0;
      if (a < 0x2000) return mem[a & 0x7FF];
      if (a === 0x2002) return (ppu.statusReads++ & 1) ? 0 : 0x80;
      if (a === 0x4016) return ppu.controllerIndex < ppu.controller.length ?
        ppu.controller[ppu.controllerIndex++] : 0;
      return mem[a] || 0;
    },
    write(address, value) {
      const a = address & 0xFFFF, v = value & 0xFF;
      if (a >= 0x8000) return;
      if (a < 0x2000) { mem[a & 0x7FF] = v; return; }
      if (a === 0x2006) {
        if (!ppu.hasHigh) { ppu.high = v; ppu.hasHigh = true; }
        else { ppu.addr = ((ppu.high << 8) | v) & 0x3FFF; ppu.hasHigh = false; }
        return;
      }
      if (a === 0x2007) {
        ppu.writes.push([ppu.addr, v]); ppu.addr = (ppu.addr + 1) & 0x3FFF; return;
      }
      if (a === 0x2003) { ppu.oamAddr = v; return; }
      if (a === 0x2004) {
        ppu.oam.push([ppu.oamAddr, v]); ppu.oamAddr = (ppu.oamAddr + 1) & 0xFF; return;
      }
      if (a === 0x4016) { ppu.controllerIndex = 0; return; }
      if (a >= 0x2000 && a <= 0x2001) ppu.regWrites.push([a, v]);
      mem[a] = v;
    }
  };
}
function setup(name, built) {
  const r = built || nes.TEMPLATES[name].build({});
  const bus = makeBus(r.bytes), cpu = new Cpu6502(bus);
  return { r, bus, cpu, sym: r.symbols };
}
function call(s, label, returnLabel) {
  const target = s.sym[returnLabel], stackReturn = target - 1;
  s.bus.write(0x100, stackReturn & 0xFF);
  s.bus.write(0x101, (stackReturn >> 8) & 0xFF);
  s.cpu.sp = 0xFF; s.cpu.pc = s.sym[label];
  for (let i = 0; i < 250000; i++) {
    s.cpu.step();
    if (s.cpu.pc === target) return;
  }
  throw new Error('Nincs visszatérés: ' + label + ', PC=' + s.cpu.pc.toString(16));
}
function runUntil(s, label, limit) {
  const target = s.sym[label];
  for (let i = 0; i < (limit || 500000); i++) {
    s.cpu.step();
    if (s.cpu.pc === target) return;
  }
  throw new Error('Nem érte el: ' + label + ', PC=' + s.cpu.pc.toString(16));
}
function read(s, name) { return s.bus.read(s.sym[name]); }
function write(s, name, value) { s.bus.write(s.sym[name], value & 0xFF); }

for (const name of names) {
  for (const params of [{}, { title: 'TESZT CÍM' }]) {
    const r = nes.TEMPLATES[name].build(params);
    assert.strictEqual(r.size, 40976, name + ' ROM méret');
    assert.strictEqual(r.bytes.length, 40976);
    assert.strictEqual(Buffer.from(r.bytes.slice(0, 4)).toString('latin1'), 'NES\x1A');
    assert.strictEqual(r.bytes[4], 2, name + ' PRG blokkok');
    assert.strictEqual(r.bytes[5], 1, name + ' CHR blokkok');
    assert.strictEqual(r.prg.length, 32768);
    assert.strictEqual(r.chr.length, 8192);
    assert.strictEqual(r.bytes[16 + 0x7FFC] | (r.bytes[16 + 0x7FFD] << 8), 0x8000);
    assert.ok(r.mcSize > 1000 && r.mcSize < 0x7FEA);
    assert.strictEqual(r.proof.emulator, 'not-run');
    assert.strictEqual(r.proof.hardware, 'not-run');
  }
  console.log(name, 'ROM OK');
}
let compiled = nes.compileReply('```nes-template\n{"template":"maze","title":"X"}\n```');
assert.strictEqual(compiled.template, 'labirintus_mc');
compiled = nes.compileReply('{"template":"paint"}');
assert.strictEqual(compiled.template, 'paint_mc');
compiled = nes.compileReply('```asm\nreset: sei\nloop: jmp loop\n```');
assert.strictEqual(compiled.kind, 'nes');
assert.throws(() => nes.compileReply('{"template":"nincs"}'), /Ismeretlen NES sablon/);
assert.ok(nes.SYS.includes('iNES') && nes.SYS.includes('PPU'));

const mazeBuilt = nes.TEMPLATES.labirintus_mc.build({});
const paintBuilt = nes.TEMPLATES.paint_mc.build({});
const rows = mazeBuilt.info.rows, queue = [[1, 1]], seen = new Set(['1,1']);
let reachableDots = 0, reachableExit = false;
while (queue.length) {
  const [x, y] = queue.shift();
  if (rows[y][x] === '.') reachableDots++;
  if (rows[y][x] === 'E') reachableExit = true;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
    if (nx >= 0 && ny >= 0 && nx < 16 && ny < 15 && rows[ny][nx] !== '#' && !seen.has(key)) {
      seen.add(key); queue.push([nx, ny]);
    }
  }
}
assert.strictEqual(reachableDots, mazeBuilt.info.dots);
assert.strictEqual(reachableExit, true);
for (const [name, built] of [['labirintus_mc', mazeBuilt], ['paint_mc', paintBuilt]]) {
  const s = setup(name, built);
  runUntil(s, 'game_loop');
  assert.ok(s.bus.ppu.writes.length > 1000, name + ' PPU initializálás');
  console.log(name, 'CPU reset/fő ciklus OK', s.bus.ppu.writes.length, 'PPU írás');
}

function mazeAt(x, y, score) {
  const s = setup('labirintus_mc', mazeBuilt);
  call(s, 'copy_map', 'game_loop');
  write(s, 'player_x', x); write(s, 'player_y', y); write(s, 'score', score);
  write(s, 'game_state', 0); write(s, 'player_drawn', 0);
  return s;
}
let s = mazeAt(1, 1, 0);
write(s, 'input_bits', 1); call(s, 'game_step', 'game_loop');
assert.strictEqual(read(s, 'player_x'), 2);
assert.strictEqual(read(s, 'player_y'), 1);
assert.strictEqual(read(s, 'score'), 1);
assert.strictEqual(s.bus.read(0x0200 + 16 + 2), 0);
s = mazeAt(2, 1, 1);
write(s, 'input_bits', 8); call(s, 'game_step', 'game_loop');
assert.strictEqual(read(s, 'player_x'), 2);
assert.strictEqual(read(s, 'player_y'), 1);
s = mazeAt(13, 13, 0);
write(s, 'input_bits', 1); call(s, 'game_step', 'game_loop');
assert.strictEqual(read(s, 'player_x'), 13);
assert.strictEqual(read(s, 'game_state'), 0);
s = mazeAt(13, 13, mazeBuilt.info.dots);
write(s, 'input_bits', 1); call(s, 'game_step', 'game_loop');
assert.strictEqual(read(s, 'player_x'), 14);
assert.strictEqual(read(s, 'game_state'), 1);
console.log('NES labirintus mozgás/pont/kijárat OK');

s = setup('labirintus_mc', mazeBuilt);
for (const [sequence, expected] of [
  [[0,0,0,0,1,0,0,0], 8], [[0,0,0,0,0,0,0,1], 1],
  [[1,0,0,0,0,0,0,0], 128], [[0,0,0,1,0,0,0,0], 16]
]) {
  s.bus.ppu.controller = sequence; s.bus.ppu.controllerIndex = 0;
  call(s, 'read_input', 'game_loop');
  assert.strictEqual(read(s, 'input_bits'), expected);
}
console.log('NES vezérlő bitek OK');

s = setup('paint_mc', paintBuilt);
write(s, 'paint_oldx', 2); write(s, 'paint_oldy', 3);
write(s, 'paint_x', 5); write(s, 'paint_y', 3); write(s, 'paint_color', 2);
call(s, 'paint_line', 'game_loop');
assert.deepStrictEqual(s.bus.ppu.writes.slice(-4), [
  [0x2062, 8], [0x2063, 8], [0x2064, 8], [0x2065, 8]
]);
s = setup('paint_mc', paintBuilt);
write(s, 'paint_oldx', 5); write(s, 'paint_oldy', 5);
write(s, 'paint_x', 2); write(s, 'paint_y', 3); write(s, 'paint_color', 1);
call(s, 'paint_line', 'game_loop');
assert.strictEqual(s.bus.ppu.writes.length, 4);
assert.deepStrictEqual(s.bus.ppu.writes[0], [0x20A5, 7]);
assert.deepStrictEqual(s.bus.ppu.writes[3], [0x2062, 7]);
assert.strictEqual(read(s, 'paint_oldx'), 2);
assert.strictEqual(read(s, 'paint_oldy'), 3);
s = setup('paint_mc', paintBuilt);
write(s, 'paint_x', 7); write(s, 'paint_y', 8); write(s, 'paint_color', 3);
write(s, 'input_bits', 128); call(s, 'game_step', 'game_loop');
assert.ok(s.bus.ppu.writes.some(w => w[0] === 0x2107 && w[1] === 9));
assert.strictEqual(read(s, 'paint_oldx'), 7);
assert.strictEqual(read(s, 'paint_oldy'), 8);
s = setup('paint_mc', paintBuilt);
write(s, 'input_bits', 16); call(s, 'game_step', 'game_loop');
assert.strictEqual(read(s, 'game_state'), 2);
console.log('NES paint pont/vonal/szín/kilépés OK');

async function testGenerate() {
  let calls = 0;
  const result = await nes.generate('maze', { load: false, rounds: 2,
    chatFn: function () {
      calls++;
      return Promise.resolve(calls === 1 ? 'hiba' : '```nes-template\n{"template":"maze"}\n```');
    } });
  assert.strictEqual(calls, 2);
  assert.strictEqual(result.roundsUsed, 2);
  assert.strictEqual(result.template, 'labirintus_mc');
  let failed = 0;
  await assert.rejects(nes.generate('hiba', { load: false, rounds: 1,
    chatFn: function () { failed++; return Promise.resolve('hiba'); } }), /1 körben/);
  assert.strictEqual(failed, 1);
}
testGenerate().then(function () {
  console.log('NES generátor, ROM, CPU és javítókör tesztek: MINDEN TESZT OK');
}).catch(function (e) { console.error(e); process.exitCode = 1; });
