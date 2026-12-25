#!/usr/bin/env node
'use strict';
const assert = require('assert');
const zx81 = require('./zx81gen.js');

function templateReply(template, params, plan) {
  return '```zx81-plan\n' + JSON.stringify(plan || { genre: 'labirintus' }) + '\n```\n' +
    '```zx81-template\n' + JSON.stringify(Object.assign({ template: template }, params || {})) + '\n```';
}

async function main() {
  const normal = zx81.TEMPLATES.gyujtogetos.build({});
  assert.strictEqual(normal.params.lives, 3);
  assert.strictEqual(normal.params.speed, 4);
  assert.ok(normal.source.includes('CHR$ 136'));
  assert.ok(normal.source.includes('400 LET L=L-1'));
  assert.ok(normal.source.includes('361 IF X=A AND Y=B THEN LET C=1'));
  assert.ok(!normal.source.includes('PEEK (PEEK 16398'));
  assert.ok(!normal.source.includes('=42 THEN LET S=S+1'));
  assert.deepStrictEqual(zx81.checkResult(normal), []);

  const variant = zx81.TEMPLATES.gyujtogetos.build({ stars: 3, time: 15, lives: 2, speed: 20, title: 'TESZT' });
  assert.strictEqual(variant.params.lives, 2);
  assert.strictEqual(variant.params.speed, 20);
  assert.ok(variant.source.includes('75 LET L=2'));
  assert.ok(variant.source.includes('210 PAUSE 20'));
  assert.strictEqual(variant.bytes.length, variant.size);
  assert.deepStrictEqual(zx81.checkResult(variant), []);

  const normalized = zx81.normalizePlan('teszt', {
    genre: 'labirintus', levels: 99, lives: 0, sound: true, title: 'X'.repeat(40)
  }, 'option');
  assert.strictEqual(normalized.plan.sound, false);
  assert.strictEqual(normalized.plan.levels, 9);
  assert.strictEqual(normalized.plan.lives, 1);
  assert.strictEqual(normalized.plan.title.length, 32);
  assert.ok(normalized.notes.length >= 3);
  assert.throws(() => zx81.readPlan('```zx81-plan\n{bad}\n```'), /zx81-plan/);

  const duplicate = zx81.checkResult({
    bytes: new Uint8Array([1]), size: 1, kind: 'basic',
    source: '10 PRINT AT 0,0;"A"\n10 PRINT AT 1,0;"B"'
  });
  assert.ok(duplicate.some(issue => issue.includes('Ismételt BASIC sorszám')));

  const logs = [];
  let system = '';
  const planned = await zx81.generate('labirintust kérek', {
    chatFn: async (prompt, sys) => {
      system = sys;
      return templateReply('labirintus', { time: 60 }, { genre: 'labirintus', levels: 3, sound: true });
    },
    load: false,
    onLog: message => logs.push(message)
  });
  assert.strictEqual(planned.template, 'labirintus');
  assert.strictEqual(planned.codeOrigin, 'parameterized-template');
  assert.strictEqual(planned.planSource, 'model');
  assert.strictEqual(planned.plan.sound, false);
  assert.strictEqual(planned.proof.emulator, 'not-run');
  assert.strictEqual(planned.report.sizeBytes, planned.size);
  assert.ok(system.includes('zx81-plan'));
  assert.ok(system.includes('0x76'));
  for (const marker of ['Terv:', 'Gép/korlátok:', 'Vázválasztás:', 'Grafikai terv:', 'Statikus ellenőrzés:']) {
    assert.ok(logs.some(message => message.includes(marker)), marker);
  }

  const basicReply = '```zx81-plan\n{"genre":"gyujtogetos"}\n```\n' +
    '```basic\n10 PRINT AT 0,0;"HELLO"\n20 IF INKEY$="" THEN GOTO 20\n```';
  const basic = await zx81.generate('egyszerű BASIC', { chatFn: async () => basicReply, load: false });
  assert.strictEqual(basic.kind, 'basic');
  assert.strictEqual(basic.codeOrigin, 'model-source');
  assert.strictEqual(basic.template, undefined);

  let compileAttempts = 0;
  const repaired = await zx81.generate('csillagokat gyűjts', {
    chatFn: async () => {
      compileAttempts++;
      return compileAttempts === 1 ? '```asm\nORG 1\nld a,1\n```' : templateReply('gyujtogetos', { stars: 3, time: 15 });
    },
    load: false
  });
  assert.strictEqual(repaired.roundsUsed, 2);
  assert.strictEqual(repaired.template, 'gyujtogetos');

  let emulatorAttempts = 0;
  const emulatorLogs = [];
  const emulatorRepaired = await zx81.generate('csillagokat gyűjts', {
    chatFn: async () => templateReply('gyujtogetos', { stars: 3, time: 15, lives: 2, speed: 20 }),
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

  const legacy = await zx81.generate('labirintus', {
    chatFn: async () => '{"template":"labirintus"}',
    load: false
  });
  assert.strictEqual(legacy.planSource, 'heuristic');
  assert.strictEqual(legacy.template, 'labirintus');

  console.log('ZX81 workflow, template és javítókör tesztek: MINDEN TESZT OK');
}

main().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
