/* RETROHUB TVC önálló generálás próba: RHTVC.generate() külső modellel. */
'use strict';
const fs = require('fs'); const path = require('path');
const { execFileSync } = require('child_process');
const tvc = require(path.join(__dirname, '..', 'fejlesztes/v9/tvcgen.js'));
console.log('TVC sablonok:', Object.keys(tvc.TEMPLATES).length);
const REQUEST = 'Készíts FPS labirintus játékot Videoton TVC 64K-ra gépi kódban, elhagyott űrállomás hangulattal, sötét színekkel, közepesnél nehezebb nehézséggel és szűk időkerettel. A cím tükrözze az űrállomást.';
const calls = [];
function chatFn(prompt, system, history) {
  const input = JSON.stringify({ system, prompt, history, model: 'openai' });
  const out = execFileSync('python3',
    [path.join(__dirname, '..', 'proba-spectrum-ai-2026-12-14', 'pollinations-bridge.py')],
    { input, encoding: 'utf8', timeout: 200000, maxBuffer: 4 * 1024 * 1024 });
  const r = JSON.parse(out.trim().split('\n').pop());
  calls.push({ status: r.status, time: r.time, model: r.model, usage: r.usage });
  console.log('Modellhívás:', JSON.stringify(calls[calls.length - 1]));
  if (!r.content) throw new Error('Pollinations hiba HTTP ' + r.status);
  fs.writeFileSync(path.join(__dirname, 'modell-valasz-' + calls.length + '.txt'), r.content);
  console.log(r.content);
  return Promise.resolve(r.content);
}
(async () => {
  const result = await tvc.generate(REQUEST, { chatFn, rounds: 3, load: false,
    onLog: m => console.log('[RETROHUB]', m) });
  fs.writeFileSync(path.join(__dirname, 'RETROHUB-AI-TVC.cas'), Buffer.from(result.cas));
  fs.writeFileSync(path.join(__dirname, 'RETROHUB-AI-TVC.wav'), Buffer.from(result.wav));
  if (result.source) fs.writeFileSync(path.join(__dirname, 'generalt-forras.asm'), result.source);
  fs.writeFileSync(path.join(__dirname, 'proba-jelentes.json'), JSON.stringify({
    request: REQUEST, calls, template: result.template, title: result.title,
    casSize: result.size, mcSize: result.mcSize, roundsUsed: result.roundsUsed
  }, null, 2));
  console.log('Kész:', result.template, result.title, result.size, result.mcSize);
})().catch(e => { console.error('HIBA', e.message); process.exit(1); });
