#!/usr/bin/env node
/* RETROHUB C16 külső modell próba (2026-12-15).
   A játékot NEM Muse írja: csak a kérést adja, a külső modell
   (Pollinations, custom.pollinations connector) válaszol az RHC16
   rendszerpromptjára, a RETROHUB generate() köre fordít .prg-t. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const c16 = require('../fejlesztes/v9/c16gen.js');

const PROMPT =
  'Készíts gépi kódú első személyű FPS játékot Commodore 16-ra, ' +
  'egy elhagyott űrállomáson. Legyen benne: változatos falak, ' +
  'fegyveres idegenek akik rám lőnek, látható kéz és fegyver, ' +
  'fegyverváltás, felvehető tárgyak, konkrét küldetéscél, ' +
  'betöltőkép, csillagos háttér és beállításképernyő. ' +
  'Kapcsold be az összes felsorolt funkciót!';

let calls = 0;
function chatFn(prompt, system, history) {
  calls++;
  const out = execFileSync('python3',
    [path.join(__dirname, 'pollinations-bridge.py')],
    { input: JSON.stringify({ system, prompt, history, model: 'openai' }),
      encoding: 'utf8', timeout: 200000 });
  const res = JSON.parse(out);
  fs.writeFileSync(path.join(__dirname, 'modell-valasz-' + calls + '.json'),
    JSON.stringify({ status: res.status, time: res.time,
      model: res.model, usage: res.usage,
      content: res.content, error: res.error }, null, 2));
  if (!res.content)
    throw new Error('Pollinations hiba: HTTP ' + res.status + ' ' +
      String(res.error || '').slice(0, 300));
  console.log('hívás', calls, 'HTTP', res.status, res.time + 's',
    'modell:', res.model);
  return Promise.resolve(res.content);
}

fs.writeFileSync(path.join(__dirname, 'prompt.txt'), PROMPT + '\n');
c16.generate(PROMPT, { chatFn, load: false,
    onLog: m => console.log(m) })
  .then(r => {
    fs.writeFileSync(path.join(__dirname, 'RETROHUB-AI-C16.prg'), r.prg);
    fs.writeFileSync(path.join(__dirname, 'eredmeny.json'),
      JSON.stringify({ template: r.template, kind: r.kind,
        size: r.size, mcSize: r.mcSize, roundsUsed: r.roundsUsed,
        reply: r.reply }, null, 2));
    console.log('KÉSZ', r.template, r.size, 'bájt, körök:', r.roundsUsed);
  })
  .catch(e => { console.error('HIBA', e.message); process.exit(1); });
