'use strict';

const assert = require('assert');
const tvc = require('./tvcgen.js');

const profile = tvc.TVC_64K_PROFILE;
assert.strictEqual(profile.memory, 64);
assert.strictEqual(profile.org, 0x1A03);
assert.strictEqual(profile.addressLimit, 0x8000);

const normalized = tvc.normalizePlan('csillagokat gyűjtő játék', {
  genre: 'gyujtogetos', memory: 16, levels: 99, enemies: -2, stars: 1,
  engine: 'basic', graphics: 'HAM', titleScreen: false, endScreens: false
}, 'model');
assert.strictEqual(normalized.plan.memory, 64);
assert.strictEqual(normalized.plan.levels, 5);
assert.strictEqual(normalized.plan.enemies, 0);
assert.strictEqual(normalized.plan.stars, 3);
assert.strictEqual(normalized.plan.engine, 'mc');
assert.ok(normalized.notes.some(note => note.includes('64K')));
assert.ok(normalized.notes.some(note => note.includes('BASIC')));
assert.ok(normalized.notes.some(note => note.includes('4 színű')));
assert.ok(normalized.notes.some(note => note.includes('cím- és végképernyőt')));
assert.strictEqual(tvc.suggestTemplate(normalized.plan), 'gyujtogetos_mc');

const inlinePlan = tvc.readPlan('Előtte ```tvc-plan {"genre":"galaga","levels":2} ``` utána');
assert.strictEqual(inlinePlan.genre, 'galaga');
const multilinePlan = tvc.readPlan('```tvc-plan\n{\n  "genre": "gyujtogetos",\n  "levels": 4\n}\n```');
assert.strictEqual(multilinePlan.levels, 4);
assert.strictEqual(tvc.readPlan('nincs terv'), null);
assert.throws(() => tvc.readPlan('```tvc-plan\n{nem json}\n```'), /Hibás tvc-plan JSON/);

const nested = tvc.compileReply('```tvc-template\n' + JSON.stringify({
  template: 'gyujtogetos_mc', options: { levels: 4 }
}) + '\n```', {
  template: 'gyujtogetos_mc', levels: 3, enemies: 2, stars: 3,
  options: { enemies: 1, stars: 5 }
});
assert.strictEqual(nested.template, 'gyujtogetos_mc');
assert.strictEqual(nested.params.options.levels, 4);
assert.strictEqual(nested.params.options.enemies, 1);
assert.strictEqual(nested.params.options.stars, 5);
assert.ok(nested.asm.includes('map_level4:'));
assert.ok(!nested.asm.includes('map_level5:'));
assert.ok(nested.asm.includes('gy1_erase'));
assert.ok(!nested.asm.includes('gy2_erase'));
assert.deepStrictEqual(tvc.checkResult(nested, profile), []);
assert.ok(tvc.checkResult(Object.assign({}, nested, { org: 0x1A02 }), profile)
  .some(issue => issue.includes('ORG')));
assert.ok(tvc.checkResult(Object.assign({}, nested, { addressEnd: nested.addressEnd + 1 }), profile)
  .some(issue => issue.includes('nem konzisztens')));
const wrongProfile = Object.assign({}, profile, { name: 'másik gép', org: 0x1A02 });
assert.ok(tvc.checkResult(nested, wrongProfile).length > 0);

assert.deepStrictEqual(tvc.normalizeProof(true), { emulator: 'passed', hardware: 'not-run' });
assert.deepStrictEqual(tvc.normalizeProof(false), { emulator: 'failed', hardware: 'not-run' });
assert.deepStrictEqual(tvc.normalizeProof({ emulator: 'passed', hardware: 'real' }),
  { emulator: 'passed', hardware: 'real' });
assert.deepStrictEqual(tvc.normalizeProof(null), { emulator: 'not-proven', hardware: 'not-run' });
const report = tvc.makeReport(nested, {
  plan: normalized.plan, source: 'model', notes: ['teszt'], profile: profile
}, []);
assert.strictEqual(report.machine, profile.name);
assert.strictEqual(report.codeOrigin, 'parameterized-template');
assert.strictEqual(report.emulatorProof, 'not-run');
assert.strictEqual(report.hardwareProof, 'not-run');
assert.strictEqual(report.org, 0x1A03);
assert.ok(report.cassetteBytes > 0);
assert.ok(report.wavBytes > 44);

function templateReply(template, extra) {
  const params = Object.assign({ template: template }, extra || {});
  return '```tvc-plan\n' + JSON.stringify({
    genre: template === 'gyujtogetos_mc' ? 'gyujtogetos' : 'labirintus',
    levels: template === 'gyujtogetos_mc' ? 4 : 1,
    enemies: template === 'gyujtogetos_mc' ? 1 : 0,
    stars: template === 'gyujtogetos_mc' ? 5 : 3
  }) + '\n```\n```tvc-template\n' + JSON.stringify(params) + '\n```';
}

async function main() {
  let chatCalls = 0;
  const repaired = await tvc.generate('TVC csillaggyűjtő', {
    rounds: 2,
    load: false,
    chatFn: function () {
      chatCalls++;
      return Promise.resolve(chatCalls === 1 ? '```tvc-plan\n{nem json}\n```' :
        templateReply('gyujtogetos_mc'));
    },
    emulatorTest: function () {
      return Promise.resolve({ emulator: 'passed', hardware: 'not-run' });
    }
  });
  assert.strictEqual(chatCalls, 2);
  assert.strictEqual(repaired.roundsUsed, 2);
  assert.strictEqual(repaired.template, 'gyujtogetos_mc');
  assert.strictEqual(repaired.params.levels, 4);
  assert.strictEqual(repaired.params.enemies, 1);
  assert.strictEqual(repaired.params.stars, 5);
  assert.deepStrictEqual(repaired.proof, { emulator: 'passed', hardware: 'not-run' });
  assert.strictEqual(repaired.report.emulatorProof, 'passed');
  assert.strictEqual(repaired.report.hardwareProof, 'not-run');

  let failedCalls = 0;
  await assert.rejects(tvc.generate('hibás válasz', {
    rounds: 2,
    load: false,
    chatFn: function () {
      failedCalls++;
      return Promise.resolve('```tvc-plan\n{nem json}\n```');
    }
  }), /2 körben sem sikerült/);
  assert.strictEqual(failedCalls, 2);

  let emulatorCalls = 0;
  let emulatorChatCalls = 0;
  const emulatorRepaired = await tvc.generate('TVC labirintus', {
    rounds: 2,
    load: false,
    chatFn: function () {
      emulatorChatCalls++;
      return Promise.resolve(templateReply('labirintus_mc'));
    },
    emulatorTest: function () {
      emulatorCalls++;
      return Promise.resolve(emulatorCalls === 1 ? false : { emulator: 'passed' });
    }
  });
  assert.strictEqual(emulatorCalls, 2);
  assert.strictEqual(emulatorChatCalls, 2);
  assert.strictEqual(emulatorRepaired.roundsUsed, 2);
  assert.deepStrictEqual(emulatorRepaired.proof, { emulator: 'passed', hardware: 'not-run' });

  const previousWindow = global.window;
  let loadedBytes = null;
  global.window = { __rhTvcLoadCas: function (bytes) { loadedBytes = bytes; } };
  try {
    assert.strictEqual(tvc.loadIntoEmulator(nested, 'teszt.cas'), 'emulátorba betöltve');
    assert.strictEqual(loadedBytes, nested.cas);
  } finally {
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }

  const names = Object.keys(tvc.TEMPLATES);
  assert.strictEqual(names.length, 22);
  for (const name of names) {
    const defaults = {
      template: name, memory: 64, sound: true, title: 'RETROHUB TESZT',
      lives: 3, difficulty: 2, time: 120
    };
    if (name === 'gyujtogetos_mc') {
      defaults.levels = 3; defaults.enemies = 2; defaults.stars = 3;
    }
    const built = tvc.compileReply('```tvc-template\n' + JSON.stringify({ template: name }) + '\n```', defaults);
    assert.strictEqual(built.template, name, name);
    assert.ok(built.bytes.length === built.size, name);
    assert.ok(built.cas.length === built.size, name);
    assert.strictEqual(built.org, 0x1A03, name);
    assert.ok(built.addressEnd <= profile.addressLimit, name);
    assert.deepStrictEqual(tvc.checkResult(built, profile), [], name);
  }

  console.log('TVC workflow, profil, javítókör és proof tesztek: MINDEN TESZT OK (' + names.length + ' vázbuild)');
}

main().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
