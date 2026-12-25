#!/usr/bin/env node
'use strict';
const assert = require('assert');
const c16 = require('./c16gen.js');

function templateReply(template, params, plan) {
  const source = Object.assign({}, params || {});
  if (template) source.template = template;
  return '```c16-plan\n' + JSON.stringify(plan || { genre: 'labirintus' }) + '\n```\n' +
    '```c16-template\n' + JSON.stringify(source) + '\n```';
}

async function main() {
  const normalized = c16.normalizePlan('teszt', {
    memory: 64, genre: 'gyujtogetos', levels: 99, enemies: 99,
    lives: 0, time: 999, sound: false, title: 'X'.repeat(40), graphics: 'HAM'
  }, 'option');
  assert.strictEqual(normalized.plan.memory, 64);
  assert.strictEqual(normalized.plan.levels, 5);
  assert.strictEqual(normalized.plan.enemies, 2);
  assert.strictEqual(normalized.plan.lives, 1);
  assert.strictEqual(normalized.plan.time, 600);
  assert.strictEqual(normalized.plan.sound, false);
  assert.strictEqual(normalized.plan.title.length, 34);
  assert.ok(!/HAM/.test(normalized.plan.graphics));
  assert.ok(normalized.notes.length >= 5);
  assert.strictEqual(c16.normalizePlan('teszt', {}).plan.memory, 16);
  assert.strictEqual(c16.normalizePlan('teszt', { sound: 'false' }).plan.sound, false);
  assert.strictEqual(c16.normalizePlan('Plus/4 64K', {}).plan.memory, 64);
  const simplified = c16.normalizePlan('teszt', {
    memory: 16, levels: 4, engine: 'basic', graphics: 'hardware sprite'
  }, 'option');
  assert.strictEqual(simplified.plan.levels, 1);
  assert.strictEqual(simplified.plan.engine, 'mc');
  assert.ok(simplified.notes.some(note => note.includes('BASIC')));
  assert.ok(simplified.notes.some(note => note.includes('sprite')));
  assert.throws(() => c16.readPlan('```c16-plan\n{bad}\n```'), /c16-plan/);
  assert.throws(() => c16.readPlan('```c16-plan\n[]\n```'), /objektum/);
  assert.deepStrictEqual(c16.readPlan('```c16-plan {"genre":"gyujtogetos","memory":64} ```'),
    { genre: 'gyujtogetos', memory: 64 });
  const inlinePlan = c16.compileReply('```c16-plan {"genre":"gyujtogetos","memory":64} ```\n' +
    '```c16-template\n{"template":"gyujtogetos_mc","memory":64}\n```');
  assert.strictEqual(inlinePlan.template, 'gyujtogetos_mc');
  assert.strictEqual(inlinePlan.memory, 64);

  const mc16 = c16.TEMPLATES.gyujtogetos_mc.build({ memory: 16 });
  const mc64 = c16.TEMPLATES.gyujtogetos_mc.build({ memory: 64 });
  assert.strictEqual(mc16.org, 0x100D);
  assert.ok(mc16.addressEnd <= 0x4000);
  assert.strictEqual(mc64.org, 0x100D);
  assert.ok(mc64.addressEnd <= 0x8000);
  assert.deepStrictEqual(c16.checkResult(mc16, c16.C16_16K_PROFILE), []);
  assert.deepStrictEqual(c16.checkResult(mc64, c16.CPLUS4_64K_PROFILE), []);
  const bad16 = c16.checkResult(mc64, c16.C16_16K_PROFILE);
  assert.ok(bad16.some(issue => issue.includes('memóriaprofilja')));
  assert.ok(bad16.some(issue => issue.includes('profilja')));
  const inconsistent = Object.assign({}, mc16, { addressEnd: mc16.addressEnd + 1 });
  assert.ok(c16.checkResult(inconsistent, c16.C16_16K_PROFILE)
    .some(issue => issue.includes('nem konzisztens')));

  const logs = [];
  let system = '';
  const planned = await c16.generate('csillaggyűjtés Plus/4 64K-ban', {
    memory: 64,
    chatFn: async (prompt, sys) => {
      system = sys;
      return templateReply(null, {
        title: 'TESZT', time: 60, lives: 2,
        fixedStar: true, starX: 3, starY: 1
      }, { genre: 'gyujtogetos', engine: 'mc', memory: 64, levels: 5, enemies: 1, stars: 7 });
    },
    load: false,
    onLog: message => logs.push(message)
  });
  assert.strictEqual(planned.template, 'gyujtogetos_mc');
  assert.strictEqual(planned.memory, 64);
  assert.strictEqual(planned.org, 0x100D);
  assert.strictEqual(planned.codeOrigin, 'parameterized-template');
  assert.strictEqual(planned.planSource, 'model');
  assert.strictEqual(planned.params.levels, 5);
  assert.strictEqual(planned.params.enemies, 1);
  assert.strictEqual(planned.params.stars, 7);
  assert.ok(planned.asm.includes('map_level5:'));
  assert.ok(!planned.asm.includes('h_step:'));
  assert.deepStrictEqual(planned.proof, { emulator: 'not-run', hardware: 'not-run' });
  assert.strictEqual(planned.report.machine, 'Commodore Plus/4 64 KB');
  assert.strictEqual(planned.report.sizeBytes, planned.size);
  assert.strictEqual(planned.report.profileNote, c16.CPLUS4_64K_PROFILE.note);
  assert.ok(system.includes('c16-plan'));
  for (const marker of ['Terv:', 'Gép/korlátok:', 'Vázválasztás:', 'Grafikai terv:', 'Statikus ellenőrzés:']) {
    assert.ok(logs.some(message => message.includes(marker)), marker);
  }

  const legacy = await c16.generate('labirintus', {
    chatFn: async () => '{"template":"labirintus"}',
    load: false
  });
  assert.strictEqual(legacy.planSource, 'heuristic');
  assert.strictEqual(legacy.template, 'labirintus_mc');
  assert.strictEqual(legacy.report.machine, 'Commodore 16 16 KB');
  assert.strictEqual(legacy.codeOrigin, 'parameterized-template');

  let compileAttempts = 0;
  const repaired = await c16.generate('csillagokat gyűjts Plus/4', {
    memory: 64,
    chatFn: async () => {
      compileAttempts++;
      return compileAttempts === 1 ? '```asm\nstart sei\n lda #$32\n sta $ff19\nloop jmp missing_label\n```' :
        templateReply('gyujtogetos_mc', { stars: 3, time: 20 }, {
          genre: 'gyujtogetos', engine: 'mc', memory: 64
        });
    },
    load: false
  });
  assert.strictEqual(repaired.roundsUsed, 2);
  assert.strictEqual(repaired.template, 'gyujtogetos_mc');

  let emulatorAttempts = 0;
  const emulatorLogs = [];
  const emulatorRepaired = await c16.generate('csillagokat gyűjts Plus/4', {
    memory: 64,
    chatFn: async () => templateReply('gyujtogetos_mc', {
      stars: 3, time: 20, lives: 2
    }, { genre: 'gyujtogetos', engine: 'mc', memory: 64 }),
    load: false,
    onLog: message => emulatorLogs.push(message),
    emulatorTest: async () => {
      emulatorAttempts++;
      if (emulatorAttempts === 1) throw new Error('screen mismatch');
      return true;
    }
  });
  assert.strictEqual(emulatorRepaired.roundsUsed, 2);
  assert.strictEqual(emulatorAttempts, 2);
  assert.strictEqual(emulatorRepaired.proof.emulator, 'passed');
  assert.strictEqual(emulatorRepaired.proof.hardware, 'not-run');
  assert.strictEqual(emulatorRepaired.report.emulatorProof, 'passed');
  assert.ok(emulatorLogs.some(message => message.includes('Javítási kör')));

  let builds = 0;
  for (const [memory, profile] of [
    [16, c16.C16_16K_PROFILE], [64, c16.CPLUS4_64K_PROFILE]
  ]) {
    for (const name of Object.keys(c16.TEMPLATES)) {
      const result = c16.TEMPLATES[name].build({ memory });
      assert.deepStrictEqual(c16.checkResult(result, profile), [], name + ' memory=' + memory);
      builds++;
    }
  }
  assert.strictEqual(builds, 44);
  assert.strictEqual(Object.keys(c16.TEMPLATES).length, 22);
  console.log('C16/Plus/4 workflow, profil és javítókör tesztek: MINDEN TESZT OK (' + builds + ' vázbuild)');
}

main().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
