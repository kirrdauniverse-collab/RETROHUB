#!/usr/bin/env node
/* RETROHUB bemutató generálás (2026-12-14), 3 platform.
   A játékot NEM Muse írja/igazítja: csak az alábbi kérést (promptot)
   adja, a külső modell (Pollinations, custom.pollinations connector)
   válaszol a RETROHUB rendszerpromptjára, és a RETROHUB saját
   generate() köre + fordítója készíti a játékfájlt.
   Használat: node generate.js zx81|spectrum|tvc [prompt-fájl]
   Az opcionális prompt-fájl az egyetlen megengedett, dokumentált
   újrapróbálkozáshoz való (promptfinomítás); ilyenkor az előző
   kísérlet fájljait a hívó menti el kísérlet-1 néven. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const V9 = path.join(ROOT, 'fejlesztes', 'v9');

const PROMPTS = {
  zx81:
    'Készíts bemutatóra szánt, gazdag gépi kódú (machine code, engine mc) ' +
    'Galaga-szerű űrhajós lövöldözős játékot Sinclair ZX81 16K-ra, ami ' +
    'megmutatja, mire képes a gép. Legyen benne minden, ami belefér: ' +
    'két játékos egyszerre két űrhajóval, bónusz hullám, hulló érmék ' +
    'gyűjtése, hullámok közötti bolt, ahol érméből élet, gyors tűz és ' +
    'pajzs vehető, lecsapó (diving) idegeneket is tartalmazó ' +
    'hullámminta, grafikus betöltőkép haladásjelzővel, csillagos ' +
    'háttér, nagy sprite-ok, és játék előtti beállításképernyő ' +
    'sebességgel, nehézséggel és hanggal. A cím legyen látványos, ' +
    'űrháborús hangulatú, a nehézség közepesnél kicsit nehezebb. ' +
    'Kapcsold be az összes felsorolt funkciót, ne hagyd ki egyiket sem!',
  spectrum:
    'Készíts bemutatóra szánt, gazdag gépi kódú (machine code, engine mc) ' +
    'első személyű FPS játékot ZX Spectrum 48K-ra, egy elhagyott ' +
    'űrállomás folyosóin, ami megmutatja, mire képes a gép. Legyen ' +
    'benne minden, ami belefér: sugárvetett labirintus változatos ' +
    'faltextúrákkal, fegyveres idegenek, akik rám lőnek és akiket ' +
    'lelőhetek, látható kéz és fegyver a képernyő alján, ' +
    'fegyverváltás több fegyver között eltérő lőszerrel és sebzéssel, ' +
    'felvehető lőszer, élet és pont a labirintusban, konkrét ' +
    'küldetéscél a címképernyőn kijárattal, grafikus betöltőkép ' +
    'haladásjelzővel, csillagos ég háttér, és játék előtti ' +
    'beállításképernyő sebességgel, nehézséggel és hanggal. Sötét, ' +
    'feszült hangulat, de jól olvasható színek; a cím tükrözze az ' +
    'űrállomást, a nehézség közepesnél kicsit nehezebb, az idő ne ' +
    'legyen túl bő. Kapcsold be az összes felsorolt funkciót, ne ' +
    'hagyd ki egyiket sem!',
  tvc:
    'Készíts bemutatóra szánt, gazdag gépi kódú telepes- és ' +
    'városépítő stratégiai játékot Videoton TVC 64K-ra, ami ' +
    'megmutatja, mire képes a gép. Legyen benne minden, ami belefér: ' +
    'erőforrás-rendszer fával, kővel, fegyvergyártással és ' +
    'katonákkal, barbár támadásokkal, modern kor erőművel és ' +
    'energiával, úttal és rajta közlekedő járművel, konkrét ' +
    'győzelmi cél a címképernyőn, grafikus betöltőkép ' +
    'haladásjelzővel, mintás háttér, játék előtti ' +
    'beállításképernyő sebességgel, nehézséggel és hanggal, és ' +
    'animált sprite-ok. A cím legyen látványos, telepes hangulatú, ' +
    'a nehézség közepes. Kapcsold be az összes felsorolt funkciót, ' +
    'ne hagyd ki egyiket sem!'
};

const platform = process.argv[2];
if (!PROMPTS[platform]) {
  console.error('Használat: node generate.js zx81|spectrum|tvc [prompt-fájl]');
  process.exit(2);
}
const outDir = path.join(__dirname, platform);
fs.mkdirSync(outDir, { recursive: true });
const REQUEST = process.argv[3]
  ? fs.readFileSync(process.argv[3], 'utf8').trim()
  : PROMPTS[platform];
fs.writeFileSync(path.join(outDir, 'prompt.txt'), REQUEST + '\n');

let gen, gameFiles;
if (platform === 'zx81') {
  const zx81 = require(path.join(V9, 'zx81gen.js'));
  const mc = require(path.join(V9, 'mc-zx81.js'))(
    { asmToP: zx81.asmToP, zx81codes: zx81.zx81codes });
  console.log('ZX81 sablonok regisztrálva:', zx81.registerTemplates(mc.templates));
  gen = zx81;
  gameFiles = r => [{ name: 'RETROHUB-BEMUTATO-ZX81.p', bytes: r.bytes }];
} else if (platform === 'spectrum') {
  const spec = require(path.join(V9, 'zxspecgen.js'));
  const mc = require(path.join(V9, 'mc-zxspec.js'))({ asmToTap: spec.asmToTap });
  console.log('Spectrum sablonok regisztrálva:', spec.registerTemplates(mc.templates));
  gen = spec;
  gameFiles = r => [{ name: 'RETROHUB-BEMUTATO-SPECTRUM.tap', bytes: r.bytes }];
} else {
  gen = require(path.join(V9, 'tvcgen.js'));
  console.log('TVC sablonok:', Object.keys(gen.TEMPLATES).length);
  gameFiles = r => [
    { name: 'RETROHUB-BEMUTATO-TVC.cas', bytes: r.cas },
    { name: 'RETROHUB-BEMUTATO-TVC.wav', bytes: r.wav }
  ];
}

const calls = [];
function chatFn(prompt, system, history) {
  const input = JSON.stringify({ system, prompt, history, model: 'openai' });
  const out = execFileSync('python3',
    [path.join(__dirname, 'pollinations-bridge.py')],
    { input, encoding: 'utf8', timeout: 200000, maxBuffer: 4 * 1024 * 1024 });
  const r = JSON.parse(out.trim().split('\n').pop());
  calls.push({ status: r.status, time: r.time, model: r.model, usage: r.usage,
               promptChars: prompt.length, systemChars: system.length,
               historyTurns: (history || []).length });
  console.log('Modellhívás:', JSON.stringify(
    { status: r.status, time: r.time, model: r.model }));
  if (!r.content) {
    throw new Error('Pollinations hiba, HTTP ' + r.status + ': ' +
      (r.error || 'üres válasz'));
  }
  fs.writeFileSync(path.join(outDir, 'modell-valasz-' + calls.length + '.txt'),
    r.content);
  console.log('--- modell nyers válasza ---');
  console.log(r.content);
  console.log('--- válasz vége ---');
  return Promise.resolve(r.content);
}

(async () => {
  console.log('Platform:', platform);
  console.log('Kérés a RETROHUB-nak:', REQUEST);
  const t0 = Date.now();
  const result = await gen.generate(REQUEST, {
    chatFn, rounds: 3, load: false,
    onLog: m => console.log('[RETROHUB]', m)
  });
  const files = gameFiles(result).map(f => {
    const p = path.join(outDir, f.name);
    fs.writeFileSync(p, Buffer.from(f.bytes));
    return { name: f.name, size: f.bytes.length };
  });
  if (result.source) {
    fs.writeFileSync(path.join(outDir, 'generalt-forras.asm'), result.source);
  }
  const report = {
    platform,
    request: REQUEST,
    provider: 'Pollinations (gen.pollinations.ai, custom.pollinations connector)',
    modelRequested: 'openai',
    calls,
    roundsUsed: result.roundsUsed,
    totalSeconds: Math.round((Date.now() - t0) / 100) / 10,
    kind: result.kind,
    template: result.template || null,
    title: result.title || null,
    params: result.params || null,
    files,
    size: result.size,
    mcSize: result.mcSize || null,
    org: result.org || null,
    lines: result.lines || null,
    reply: result.reply
  };
  fs.writeFileSync(path.join(outDir, 'jelentes.json'),
    JSON.stringify(report, null, 2));
  console.log('EREDMÉNY:', JSON.stringify({ ...report, reply: undefined,
    calls: calls.map(c => ({ status: c.status, time: c.time, model: c.model })) },
    null, 2));
})().catch(e => {
  console.error('HIBA:', e.message);
  fs.writeFileSync(path.join(outDir, 'jelentes.json'),
    JSON.stringify({ platform, request: REQUEST, calls, error: e.message },
      null, 2));
  process.exit(1);
});
