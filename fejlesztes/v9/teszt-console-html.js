'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const root = __dirname + '/../..';
const html = fs.readFileSync(root + '/RETROHUB.html', 'utf8');
const boot = fs.readFileSync(__dirname + '/boot9.js', 'utf8');

function embedded(marker) {
  const at = html.indexOf(marker);
  assert.ok(at >= 0, 'HTML marker hiányzik: ' + marker);
  const start = html.lastIndexOf('<script>', at);
  const a = html.indexOf('>', start) + 1, b = html.indexOf('</script>', at);
  assert.ok(start >= 0 && b > a, 'script határok: ' + marker);
  return html.slice(a, b);
}
for (const [marker, file] of [
  ['RETROHUB NES generator', 'nesgen.js'],
  ['RETROHUB SNES hardware-independent', 'snesgen.js']
]) {
  const source = fs.readFileSync(__dirname + '/' + file, 'utf8');
  const script = embedded(marker);
  assert.strictEqual(script.trim(), source.trim(), file + ' forrás/HTML egyezés');
  new vm.Script(script, { filename: 'RETROHUB.html#' + file });
}
const engine = embedded('RETROHUB v9 — RHGEN központi menümotor');
const engineSource = fs.readFileSync(__dirname + '/engine.js', 'utf8');
new vm.Script(engine, { filename: 'RETROHUB.html#engine' });
for (const needle of [
  "nes: { n: 'Nintendo NES (AI iNES-port)'",
  "snes: { n: 'Super Nintendo (hardverfüggetlen referencia)'",
  "if (mid === 'nes' && window.RHNESGEN)",
  "if (mid === 'snes' && window.RHSNESGEN)"
]) {
  assert.ok(html.includes(needle), 'HTML hiány: ' + needle);
  assert.ok(engineSource.includes(needle), 'engine forrás hiány: ' + needle);
}
for (const needle of ['PROFIL (mag nincs; AI iNES-port)',
                      'PROFIL (mag nincs; hardverfüggetlen referencia)'])
  assert.ok(html.includes(needle), 'HTML hiány: ' + needle);
assert.ok(boot.includes("['c64', 'c16', 'ht', 'tvc', 'primo', 'ent', 'amiga'].forEach(registerCore);"),
  'A konzolprofilok nem kaphatnak hamis core-regisztrációt');
console.log('Konzol HTML szinkron, panel és script-szintaktika tesztek: MINDEN TESZT OK');
