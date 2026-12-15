/* Külső modell bizonyítás: RHAMIGAGEN.generate OpenRouter connectoron át (Pollinations egyenleg üres volt).
   Futtatás: node proba-amiga-2026-12-15/generate.js */
'use strict';
const fs = require('fs');
const { execFileSync } = require('child_process');
const ami = require('../fejlesztes/v9/amigagen.js');
const PROMPT = 'Készíts Amiga 500 űrhajós lövöldözős játékot két játékossal, ' +
  'érmegyűjtéssel, szinuszos idegen-mozgással, bónusz szinttel, ' +
  'betöltőképernyővel, csillagos háttérrel, beállításképernyővel és sprite-tal. ' +
  'A címe legyen URFLOTTA.';
fs.writeFileSync(__dirname + '/prompt.txt', PROMPT + '\n');
let round = 0;
function chatFn(prompt, system, history) {
  round++;
  const out = execFileSync('python3', [__dirname + '/openrouter-bridge.py'], {
    input: JSON.stringify({ system, prompt, history, model: 'openrouter/free' }),
    encoding: 'utf8', timeout: 200000
  });
  const r = JSON.parse(out);
  fs.writeFileSync(__dirname + '/modell-valasz-' + round + '.json',
    JSON.stringify(r, null, 2));
  console.log('kör', round, 'HTTP', r.status, r.time + 's', 'modell:', r.model);
  if (r.error) throw new Error('Pollinations hiba: ' + r.error);
  return Promise.resolve(r.content);
}
ami.generate(PROMPT, { chatFn, load: false, rounds: 3,
    onLog: m => console.log(m) })
  .then(r => {
    fs.writeFileSync(__dirname + '/RETROHUB-AI-AMIGA.adf', r.adf);
    fs.writeFileSync(__dirname + '/eredmeny.json', JSON.stringify({
      template: r.template, kind: r.kind, size: r.size, mcSize: r.mcSize,
      roundsUsed: r.roundsUsed
    }, null, 2));
    console.log('KÉSZ', r.template, r.size, 'bájt ADF, gépi kód', r.mcSize);
  })
  .catch(e => { console.error('HIBA:', e.message); process.exit(1); });
