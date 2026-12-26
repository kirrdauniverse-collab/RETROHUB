const assert = require('assert');
const fs = require('fs');
const path = require('path');

const here = __dirname;
const html = fs.readFileSync(path.resolve(here, '../../RETROHUB.html'), 'utf8');

function embeddedScript(marker) {
  const at = html.indexOf(marker);
  assert.notStrictEqual(at, -1, 'HTML marker missing: ' + marker);
  const start = html.lastIndexOf('<script>', at);
  const end = html.indexOf('</script>', at);
  assert.notStrictEqual(start, -1);
  assert.notStrictEqual(end, -1);
  return html.slice(start + '<script>'.length, end);
}

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notStrictEqual(start, -1, startMarker);
  assert.notStrictEqual(end, -1, endMarker);
  return source.slice(start, end).trim();
}

for (const [file, marker] of [
  ['c128core.js', 'class C128Family'],
  ['c128gen.js', 'root.RHC128 = factory']
]) {
  const source = fs.readFileSync(path.join(here, file), 'utf8');
  const embedded = embeddedScript(marker);
  assert.strictEqual(embedded.trim(), source.trim(), file + ' source/HTML mismatch');
  new Function(embedded);
}

const coresSource = fs.readFileSync(path.join(here, 'cores8.js'), 'utf8');
const c64Start = '  function makeC64(profileKey) {';
const c64End = '\n  /* ================= C16 / Plus/4 ================= */';
assert.strictEqual(
  between(coresSource, c64Start, c64End),
  between(html, c64Start, c64End),
  'C64/C128 factory source/HTML mismatch'
);
new Function(between(html, c64Start, c64End));

const spectrumStart = '/* ================================================================\n   RETROHUB v9.4.18 — RHZXSPEC';
const spectrumEnd = '/* ================================================================\n   RETROHUB — ZX Spectrum gépi kódú';
const spectrumAt = html.indexOf(spectrumStart);
const spectrumEndAt = html.indexOf(spectrumEnd, spectrumAt);
assert.notStrictEqual(spectrumAt, -1);
assert.notStrictEqual(spectrumEndAt, -1);
const spectrumEmbedded = html.slice(spectrumAt, spectrumEndAt);
assert.strictEqual(spectrumEmbedded.trim(), fs.readFileSync(path.join(here, 'zxspecgen.js'), 'utf8').trim(), 'Spectrum source/HTML mismatch');
new Function(spectrumEmbedded);

for (const file of ['boot9.js', 'ai.js']) {
  const source = fs.readFileSync(path.join(here, file), 'utf8');
  assert.ok(html.includes(source.trim()), file + ' complete source is not embedded');
}

[
  "case 'c128': return makeC64('c128');",
  "['c64', 'c128', 'c16', 'ht', 'tvc', 'primo', 'ent', 'amiga'].forEach(registerCore);",
  "else if (mid === 'c128') rhFile.accept = '.prg,.p00,.t64,.d64';",
  "if (mid === 'c128' && window.RHC128) fr.append(window.RHC128.panel(el, row, btn, help, log));",
  "window.__rhC128LoadPrg = function (bytes, mode)",
  "id:'c128',real:1,n:'Commodore 128'",
  "st:'C64-MÓD + KÍSÉRLETI NATÍV MAG; natív ROM/hardver nincs bizonyítva'"
].forEach(function (snippet) {
  assert.ok(html.includes(snippet), 'Missing HTML integration snippet: ' + snippet);
});

assert.strictEqual(html.split('window.C128Family = C128Family').length - 1, 1);
assert.strictEqual(html.split('root.RHC128 = factory').length - 1, 1);
assert.strictEqual(html.split('RH.createCore = function').length - 1, 1);
console.log('C128 HTML szinkron és script-szintaktika tesztek: MINDEN TESZT OK');
