'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const root = __dirname + '/../..';
const html = fs.readFileSync(root + '/RETROHUB.html', 'utf8');

function embeddedScript(marker) {
  const at = html.indexOf(marker);
  assert.ok(at >= 0, 'HTML marker hiányzik: ' + marker);
  const script = html.lastIndexOf('<script>', at);
  assert.ok(script >= 0, 'script nyitó hiányzik: ' + marker);
  const start = html.indexOf('>', script) + 1;
  const end = html.indexOf('</script>', at);
  assert.ok(end > start, 'script záró hiányzik: ' + marker);
  return html.slice(start, end);
}

const amigaSource = fs.readFileSync(__dirname + '/amigagen.js', 'utf8');
const engineSource = fs.readFileSync(__dirname + '/engine.js', 'utf8');
const amigaEmbedded = embeddedScript('RETROHUB v9.4.29 — RHAMIGAGEN');
const engineEmbedded = embeddedScript('RETROHUB v9 — RHGEN központi menümotor');
assert.strictEqual(amigaEmbedded.trim(), amigaSource.trim(), 'Amiga forrás/HTML egyezés');
assert.strictEqual(engineEmbedded.trim(), engineSource.trim(), 'engine forrás/HTML egyezés');
new vm.Script(amigaEmbedded, { filename: 'RETROHUB.html#amigagen' });
new vm.Script(engineEmbedded, { filename: 'RETROHUB.html#engine' });
for (const needle of ['pong_mc', 'paint_mc', 'AMIGA_1200_PROFILE',
                      'nativeAGA', 'KS 1.3=A500', 'KS 3.1=A1200',
                      "RH.AMIGA.ksSel === '31'"]) {
  assert.ok(html.includes(needle), 'HTML hiány: ' + needle);
}
console.log('Amiga HTML szinkron és script-szintaktika tesztek: MINDEN TESZT OK');
