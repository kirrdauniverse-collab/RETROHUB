const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const here = __dirname;
const root = path.resolve(here, '../..');
const c128 = require(path.join(here, 'c128gen.js'));

function loadCore() {
  const context = { console: console, Uint8Array: Uint8Array };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  ['_strip_cpu6502.js', '_strip_c64fam.js'].forEach(function (name) {
    vm.runInContext(fs.readFileSync(path.join(here, name), 'utf8'), context, { filename: name });
  });
  vm.runInContext('this.Cpu6502 = Cpu6502; this.C64Family = C64Family;', context);
  vm.runInContext(fs.readFileSync(path.join(here, 'c128core.js'), 'utf8'), context, { filename: 'c128core.js' });
  return context;
}

function testGenerator() {
  const names = Object.keys(c128.TEMPLATES);
  assert.strictEqual(names.length, 45);
  names.forEach(function (name) {
    const result = c128.TEMPLATES[name].build({ title: 'C128 TESZT', levels: 2, enemies: 1, stars: 3, lives: 3, difficulty: 2, time: 120, sound: true });
    const profile = result.mode === 'native-c128' ? c128.C128_128K_PROFILE : c128.C128_C64_PROFILE;
    assert.deepStrictEqual(c128.checkResult(result, profile), [], name);
    if (result.mode === 'native-c128') {
      assert.strictEqual(result.bytes[0], result.org & 255, name + ' load low');
      assert.strictEqual(result.bytes[1], (result.org >> 8) & 255, name + ' load high');
      assert.strictEqual(result.org, 0x8000, name);
      assert.strictEqual(result.nativeC128, true, name);
      assert.strictEqual(result.loader, 'raw-prg', name);
    } else {
      assert.strictEqual(result.nativeC128, false, name);
      assert.strictEqual(result.mode, 'c64-compatible', name);
    }
  });
  const nativePlan = c128.normalizePlan('', { genre: 'labirintus', memory: 128 }, 'test', {});
  assert.strictEqual(nativePlan.plan.mode, 'native-c128');
  assert.strictEqual(nativePlan.plan.levels <= 9, true);
  assert.strictEqual(c128.suggestTemplate(nativePlan.plan), 'labirintus_mc_128');
  const compatPlan = c128.normalizePlan('', { genre: 'labirintus', memory: 64 }, 'test', {});
  assert.strictEqual(compatPlan.plan.mode, 'c64-compatible');
  assert.strictEqual(c128.suggestTemplate(compatPlan.plan), 'labirintus_mc');
  const forcedNative = c128.normalizePlan('', { genre: 'labirintus', memory: 64, mode: 'native-c128' }, 'test', {});
  assert.strictEqual(forcedNative.plan.memory, 128);
  assert.strictEqual(c128.resolveTemplate({ template: 'labirintus_mc', mode: 'c64-compatible', memory: 128 }), 'labirintus_mc');
  const nativeForMismatch = c128.TEMPLATES.labirintus_mc_128.build({ title: 'C128 TESZT' });
  assert.ok(c128.checkResult(nativeForMismatch, c128.C128_C64_PROFILE).some(function (x) { return x.includes('nem egyezik'); }));
  const reply = '```c128-plan\n{"genre":"labirintus","memory":128}\n```\n```c128-template\n{"template":"labirintus_mc_128","title":"C128 TESZT"}\n```';
  const compiled = c128.compileReply(reply, { mode: 'native-c128', memory: 128 });
  assert.strictEqual(compiled.mode, 'native-c128');
  assert.strictEqual(c128.checkResult(compiled, c128.C128_128K_PROFILE).length, 0);
  const bad = c128.assembleNative('        lda #$01\nloop:   jmp loop', {});
  bad.bytes[1] = 0;
  assert.strictEqual(c128.checkResult(bad, c128.C128_128K_PROFILE).length > 0, true);
}

function testCore() {
  const context = loadCore();
  const machine = new context.C128Family();
  assert.strictEqual(machine.mem.length, 0x20000);
  const romDir = [path.join(root, 'roms/c64'), '/tmp/retrohUB-c128-roms'].find(function (dir) {
    return fs.existsSync(path.join(dir, 'basic_generic.rom')) && fs.existsSync(path.join(dir, 'kernal_generic.rom'));
  });
  if (romDir) {
    machine.loadRoms({
      basic: fs.readFileSync(path.join(romDir, 'basic_generic.rom')),
      kernal: fs.readFileSync(path.join(romDir, 'kernal_generic.rom')),
      char: fs.readFileSync(path.join(romDir, 'chargen_openroms.rom'))
    });
    assert.strictEqual(machine.mode, 'c64-compatible');
    const initialPc = machine.cpu.pc;
    for (let i = 0; i < 20; i++) machine.runFrame();
    assert.notStrictEqual(machine.cpu.pc, initialPc);
    assert.strictEqual(machine.cpu.cycles > 0, true);
  } else {
    console.log('C64 ROM-boot kihagyva: helyi szabad ROM-könyvtár nem érhető el.');
  }

  machine.setMode('native');
  machine.writeMem(0xDF00, 0x09);
  assert.strictEqual(machine.bankFor(0x0000), 1);
  assert.strictEqual(machine.bankFor(0x4000), 1);
  machine.writeMem(0xDF01, 0x12);
  assert.strictEqual(machine.bankFor(0x8000), 2);
  assert.strictEqual(machine.bankFor(0xC000), 2);
  machine.writeMem(0x8000, 0x42);
  assert.strictEqual(machine.mem[machine.physicalAddress(0x8000)], 0x42);
  machine.writeMem(0xDF06, 1);
  assert.strictEqual(machine.fast, true);
  assert.strictEqual(machine.frameCycles, 39312);
  machine.writeMem(0xDF06, 0);
  assert.strictEqual(machine.fast, false);
  assert.strictEqual(machine.frameCycles, 19656);
  machine.writeMem(0xD600, 10);
  machine.writeMem(0xD601, 0x12);
  machine.writeMem(0xD600, 11);
  machine.writeMem(0xD601, 0x34);
  assert.strictEqual(machine.vdcMemoryAddress, 0x0234);

  const code = c128.assembleNative('        lda #$42\n        sta $0200\n        lda #$01\n        sta $DF06\nloop:   jmp loop', {});
  machine.setMode('native');
  for (let i = 0; i < code.mcSize; i++) machine.writeMem(code.org + i, code.bytes[i + 2]);
  machine.cpu.pc = code.org;
  machine.cpu.sp = 0xFD;
  for (let i = 0; i < 100; i++) machine.cpu.step();
  assert.strictEqual(machine.readMem(0x0200), 0x42);
  assert.strictEqual(machine.fast, true);

  const d64 = new Uint8Array(174848);
  function offsets() {
    const result = [0];
    let total = 0;
    for (let track = 1; track <= 35; track++) {
      result[track] = total;
      const sectors = track <= 17 ? 21 : track <= 24 ? 19 : track <= 30 ? 18 : 17;
      total += sectors * 256;
    }
    return result;
  }
  const off = offsets();
  const dir = off[18] + 256;
  d64[dir + 2] = 0x82;
  d64[dir + 3] = 1;
  d64[dir + 4] = 0;
  const name = 'TESZT';
  for (let i = 0; i < name.length; i++) d64[dir + 5 + i] = name.charCodeAt(i);
  const data = off[1];
  d64[data + 2] = 0x01;
  d64[data + 3] = 0x08;
  d64[data + 4] = 0x10;
  const prg = context.RHC128D64.readPrg(d64);
  assert.strictEqual(prg.name.toUpperCase(), 'TESZT');
  assert.strictEqual(prg.data[0], 0x01);
  assert.strictEqual(prg.data[1], 0x08);
  assert.strictEqual(prg.data[2], 0x10);
}

function testFactory() {
  const context = loadCore();
  context.document = { readyState: 'loading', addEventListener: function () {} };
  context.navigator = {};
  context.atob = atob;
  context.setTimeout = function () { return 0; };
  context.clearTimeout = function () {};
  vm.runInContext(fs.readFileSync(path.join(here, '_c64_ktab.js'), 'utf8'), context);
  const romDir = [path.join(root, 'roms/c64'), '/tmp/retrohUB-c128-roms'].find(function (dir) {
    return fs.existsSync(path.join(dir, 'basic_generic.rom')) && fs.existsSync(path.join(dir, 'kernal_generic.rom'));
  });
  function rom(name, size) {
    const file = romDir && path.join(romDir, name);
    return (file && fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(size)).toString('base64');
  }
  context.RH_ROMS = {
    c64basic: rom('basic_generic.rom', 8192),
    c64kernal: rom('kernal_generic.rom', 8192),
    c64char: rom('chargen_openroms.rom', 4096)
  };
  vm.runInContext(fs.readFileSync(path.join(here, 'cores8.js'), 'utf8'), context, { filename: 'cores8.js' });
  const core = context.RH.createCore('c128');
  assert.strictEqual(core.f.mem.length, 0x20000);
  assert.strictEqual(typeof context.__rhC128LoadPrg, 'function');
  const native = c128.TEMPLATES.labirintus_mc_128.build({ title: 'C128 TESZT' });
  const message = context.__rhC128LoadPrg(native.bytes, 'native-c128');
  assert.strictEqual(core.f.mode, 'native');
  assert.strictEqual(core._cpu.pc, native.org);
  assert.strictEqual(message.includes('natív ROM és hardver bizonyítatlan'), true);
  const compat = c128.TEMPLATES.labirintus_mc.build({ title: 'C128 TESZT' });
  context.__rhC128LoadPrg(compat.bytes, 'c64-compatible');
  assert.strictEqual(core.f.mode, 'c64-compatible');
}

async function testGenerate() {
  let calls = 0;
  const reply = '```c128-plan\n{"genre":"labirintus","memory":128}\n```\n```c128-template\n{"template":"labirintus_mc_128","title":"C128 TESZT"}\n```';
  const result = await c128.generate('C128 labirintus', {
    load: false,
    chatFn: function () { calls++; return Promise.resolve(reply); }
  });
  assert.strictEqual(calls, 1);
  assert.strictEqual(result.mode, 'native-c128');
  assert.strictEqual(result.report.proofLevel, 'static');
  assert.strictEqual(result.report.nativeRomProof, 'not-run');

  calls = 0;
  const repaired = await c128.generate('C128 labirintus', {
    load: false,
    rounds: 2,
    chatFn: function () {
      calls++;
      return Promise.resolve(calls === 1 ? 'hibás válasz' : reply);
    }
  });
  assert.strictEqual(calls, 2);
  assert.strictEqual(repaired.mode, 'native-c128');
}

(async function () {
  testGenerator();
  testCore();
  testFactory();
  await testGenerate();
  console.log('C128 generator, mag, MMU, VDC, D64 és korlátozott javítókör tesztek: MINDEN TESZT OK');
})().catch(function (error) {
  console.error(error.stack || error);
  process.exitCode = 1;
});
