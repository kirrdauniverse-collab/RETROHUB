#!/usr/bin/env node
'use strict';
const assert = require('assert');
const spec = require('./zxspecgen.js');
const mc = require('./mc-zxspec.js')({ asmToTap: spec.asmToTap });
spec.registerTemplates(mc.templates);

function templateReply(template, params, plan) {
  const source = Object.assign({}, params || {});
  if (template) source.template = template;
  return '```spectrum-plan\n' + JSON.stringify(plan || { genre: 'labirintus' }) + '\n```\n' +
    '```spectrum-template\n' + JSON.stringify(source) + '\n```';
}

async function main() {
  const normal = spec.TEMPLATES.gyujtogetos.build({});
  assert.strictEqual(normal.params.speed, 3);
  assert.ok(normal.source.includes('LET l=3'));
  assert.ok(normal.source.includes('IF ox<>a OR oy<>b THEN LET d=1'));
  assert.ok(normal.source.includes('IF k$="p" OR k$="P" OR k$="8"'));
  assert.ok(!normal.source.includes('IF x=a AND y=b THEN LET c=1'));
  assert.deepStrictEqual(spec.checkResult(normal, spec.SPECTRUM_16K_PROFILE), []);

  const variant = spec.TEMPLATES.gyujtogetos.build({
    title: 'TESZT', stars: 3, time: 15, lives: 2, speed: 1,
    fixedStar: true, starX: 18, starY: 12
  });
  assert.ok(variant.source.includes('LET l=2'));
  assert.strictEqual(variant.bytes.length, variant.size);
  assert.ok(variant.source.includes('LET a=18: LET b=12'));
  assert.deepStrictEqual(spec.checkResult(variant, spec.SPECTRUM_16K_PROFILE), []);

  const normalized = spec.normalizePlan('teszt', {
    memory: 16, genre: 'labirintus', levels: 99, lives: 0, time: 999,
    sound: false, title: 'X'.repeat(40), graphics: 'HAM'
  }, 'option');
  assert.strictEqual(normalized.plan.memory, 16);
  assert.strictEqual(normalized.plan.levels, 3);
  assert.strictEqual(normalized.plan.lives, 1);
  assert.strictEqual(normalized.plan.time, 250);
  assert.strictEqual(normalized.plan.sound, false);
  assert.strictEqual(normalized.plan.title.length, 30);
  assert.ok(!/HAM/.test(normalized.plan.graphics));
  assert.ok(normalized.notes.length >= 4);
  assert.strictEqual(spec.normalizePlan('teszt', {}).plan.memory, 48);
  assert.throws(() => spec.readPlan('```spectrum-plan\n{bad}\n```'), /spectrum-plan/);

  const duplicate = spec.checkResult({
    bytes: new Uint8Array([1]), size: 1, kind: 'basic',
    source: '10 PRINT AT 0,0;"A"\n10 PRINT AT 1,0;"B"'
  }, spec.SPECTRUM_16K_PROFILE);
  assert.ok(duplicate.some(issue => issue.includes('Ismételt BASIC sorszám')));

  const mc16 = mc.templates.gyujtogetos_mc.build({ memory: 16 });
  const mc48 = mc.templates.gyujtogetos_mc.build({ memory: 48 });
  assert.strictEqual(mc16.org, 24576);
  assert.ok(mc16.addressEnd <= 32768);
  assert.ok(mc16.source.includes('BUF EQU 32000'));
  assert.strictEqual(mc48.org, 32768);
  assert.ok(mc48.source.includes('BUF EQU 45056'));
  assert.deepStrictEqual(spec.checkResult(mc16, spec.SPECTRUM_16K_PROFILE), []);
  assert.deepStrictEqual(spec.checkResult(mc48, spec.SPECTRUM_48K_PROFILE), []);
  const bad16 = spec.checkResult(Object.assign({}, mc48), spec.SPECTRUM_16K_PROFILE);
  assert.ok(bad16.some(issue => issue.includes('ORG 32768')));
  assert.ok(bad16.some(issue => issue.includes('BUF 45056')));

  const logs = [];
  let system = '';
  const planned = await spec.generate('csillaggyűjtés 16K-ban', {
    memory: 16,
    chatFn: async (prompt, sys) => {
      system = sys;
      return templateReply(null, {
        title: 'TESZT', stars: 3, time: 60, lives: 2,
        fixedStar: true, starX: 18, starY: 12
      }, { genre: 'gyujtogetos', engine: 'mc', memory: 16 });
    },
    load: false,
    onLog: message => logs.push(message)
  });
  assert.strictEqual(planned.template, 'gyujtogetos_mc');
  assert.strictEqual(planned.org, 24576);
  assert.strictEqual(planned.codeOrigin, 'parameterized-template');
  assert.strictEqual(planned.planSource, 'model');
  assert.deepStrictEqual(planned.proof, { emulator: 'not-run', hardware: 'not-run' });
  assert.strictEqual(planned.report.machine, 'ZX Spectrum 16 KB');
  assert.strictEqual(planned.report.sizeBytes, planned.size);
  assert.ok(system.includes('spectrum-plan'));
  assert.ok(system.includes('ORG 24576'));
  for (const marker of ['Terv:', 'Gép/korlátok:', 'Vázválasztás:', 'Grafikai terv:', 'Statikus ellenőrzés:']) {
    assert.ok(logs.some(message => message.includes(marker)), marker);
  }

  const basicReply = '```spectrum-plan\n{"genre":"gyujtogetos","memory":16}\n```\n' +
    '```basic\n10 PRINT AT 0,0;"HELLO"\n20 IF INKEY$="" THEN GOTO 20\n```';
  const basic = await spec.generate('egyszerű BASIC', { chatFn: async () => basicReply, load: false });
  assert.strictEqual(basic.kind, 'basic');
  assert.strictEqual(basic.codeOrigin, 'model-source');
  assert.strictEqual(basic.template, undefined);
  assert.deepStrictEqual(basic.proof, { emulator: 'not-run', hardware: 'not-run' });

  let compileAttempts = 0;
  const repaired = await spec.generate('csillagokat gyűjts 16K', {
    memory: 16,
    chatFn: async () => {
      compileAttempts++;
      return compileAttempts === 1 ? '```asm\nORG 1\nld a,1\n```' :
        templateReply('gyujtogetos_mc', { stars: 3, time: 15 }, { genre: 'gyujtogetos', engine: 'mc', memory: 16 });
    },
    load: false
  });
  assert.strictEqual(repaired.roundsUsed, 2);
  assert.strictEqual(repaired.template, 'gyujtogetos_mc');

  let emulatorAttempts = 0;
  const emulatorLogs = [];
  const emulatorRepaired = await spec.generate('csillagokat gyűjts 16K', {
    memory: 16,
    chatFn: async () => templateReply('gyujtogetos_mc', {
      stars: 3, time: 15, lives: 2, speed: 1
    }, { genre: 'gyujtogetos', engine: 'mc', memory: 16 }),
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

  const legacy = await spec.generate('labirintus', {
    chatFn: async () => '{"template":"labirintus"}',
    load: false
  });
  assert.strictEqual(legacy.planSource, 'heuristic');
  assert.strictEqual(legacy.template, 'labirintus');
  assert.strictEqual(legacy.report.machine, 'ZX Spectrum 48 KB');
  assert.strictEqual(Object.keys(mc.templates).length, 22);
  assert.strictEqual(Object.keys(spec.TEMPLATES).filter(name => !/_mc$/.test(name)).length, 63);

  let builds = 0;
  for (const memory of [16, 48]) {
    const profile = memory === 16 ? spec.SPECTRUM_16K_PROFILE : spec.SPECTRUM_48K_PROFILE;
    for (const name of Object.keys(spec.TEMPLATES)) {
      const result = spec.TEMPLATES[name].build({ memory });
      assert.deepStrictEqual(spec.checkResult(result, profile), [], name + ' memory=' + memory);
      builds++;
    }
  }
  assert.strictEqual(builds, 85 * 2);

  console.log('Spectrum workflow, 16K/48K, template és javítókör tesztek: MINDEN TESZT OK (' + builds + ' vázbuild)');
}

main().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
