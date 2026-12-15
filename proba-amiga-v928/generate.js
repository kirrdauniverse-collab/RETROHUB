/* Külső modell bizonyítás v9.4.28: RHAMIGAGEN.generate OpenRouter
   connectoron át, autós műfajjal. Futtatás:
   node proba-amiga-v928/generate.js */
'use strict';
const fs = require('fs');
const { execFileSync } = require('child_process');
const ami = require('../fejlesztes/v9/amigagen.js');
const PROMPT = 'Készíts Amiga 500 hátulnézetes autós játékot sok ' +
  'forgalommal, érmékkel, lövéssel és zenével. A címe legyen ' +
  'SZAGULDAS 928.';
fs.writeFileSync(__dirname + '/prompt.txt', PROMPT + '\n');
let round = 0;
function chatFn(prompt, system, history) {
  round++;
  const out = execFileSync('python3',
    [__dirname + '/../proba-amiga-2026-12-15/openrouter-bridge.py'], {
      input: JSON.stringify({ system, prompt, history,
                              model: 'openrouter/free' }),
      encoding: 'utf8', timeout: 200000
    });
  const r = JSON.parse(out);
  fs.writeFileSync(__dirname + '/modell-valasz-' + round + '.json',
    JSON.stringify(r, null, 2));
  console.log('kör', round, 'HTTP', r.status, r.time + 's',
              'modell:', r.model);
  if (r.error) throw new Error('OpenRouter hiba: ' + r.error);
  return Promise.resolve(r.content);
}
ami.generate(PROMPT, { chatFn, load: false, rounds: 3,
    onLog: m => console.log(m) })
  .then(r => {
    fs.writeFileSync(__dirname + '/RETROHUB-AI-AMIGA-V928.adf', r.adf);
    fs.writeFileSync(__dirname + '/eredmeny.json', JSON.stringify({
      template: r.template, kind: r.kind, size: r.size,
      mcSize: r.mcSize, roundsUsed: r.roundsUsed
    }, null, 2));
    console.log('KÉSZ', r.template, r.size, 'bájt ADF, gépi kód',
                r.mcSize);
  })
  .catch(e => { console.error('HIBA:', e.message); process.exit(1); });
