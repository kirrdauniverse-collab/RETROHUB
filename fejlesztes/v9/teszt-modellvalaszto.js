/* v9.4.23 modellválasztó rutin regressziós teszt (Node, mock fetch).
   Futtatás: node fejlesztes/v9/teszt-modellvalaszto.js
   Kulcsérték itt sincs: csak álkulcs-sztringek a mockhoz. */
'use strict';
const assert = require('assert');

/* localStorage mock a modul betöltése előtt */
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
let fetchImpl = null;
global.fetch = (url, opts) => fetchImpl(url, opts);
const AI = require('./ai.js');

let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

(async () => {
  /* --- szolgáltatók --- */
  const ids = AI.PRESETS.map(p => p.id);
  ['pollinations', 'openrouter', 'google', 'mistral', 'deepseek', 'kimi',
   'glm', 'together', 'ollama', 'lmstudio', 'egyeni'].forEach(id =>
    ok(ids.indexOf(id) >= 0, 'hiányzó szolgáltató: ' + id));

  /* --- végpontválasztás: Pollinations --- */
  let c = AI.cfgOf('pollinations');
  eq(AI.endpointFor(Object.assign({}, c, { key: 'x', model: 'openai' }), 'chat'),
     'https://gen.pollinations.ai/v1/chat/completions', 'kulccsal gen chat');
  eq(AI.endpointFor(Object.assign({}, c, { key: 'x' }), 'models'),
     'https://gen.pollinations.ai/v1/models', 'kulccsal gen models');
  eq(AI.endpointFor(Object.assign({}, c, { key: '', model: 'openai' }), 'chat'),
     'https://text.pollinations.ai/openai', 'kulcs nélkül ismert alias: Classic');
  eq(AI.endpointFor(Object.assign({}, c, { key: '', model: 'valami-uj-modell' }), 'chat'),
     'https://gen.pollinations.ai/v1/chat/completions', 'kulcs nélkül ismeretlen modell: gen (őszinte hiba)');
  eq(AI.endpointFor(Object.assign({}, c, { key: '' }), 'models'),
     'https://text.pollinations.ai/models', 'kulcs nélkül Classic lista');

  /* --- végpontválasztás: Google kép --- */
  c = AI.cfgOf('google');
  ok(AI.endpointFor(Object.assign({}, c, { model: 'gemini-2.5-flash-image' }), 'image')
       .endsWith(':generateContent'), 'banana: generateContent');
  ok(AI.endpointFor(Object.assign({}, c, { model: 'imagen-4.0-generate-001' }), 'image')
       .endsWith(':predict'), 'imagen-*: :predict');

  /* --- migráció: régi Classic cím nem ragad be --- */
  AI.setCfg('pollinations', { base: 'https://text.pollinations.ai/openai', key: '', model: 'openai' });
  eq(AI.cfgOf('pollinations').base, 'https://gen.pollinations.ai/v1', 'régi Classic cím migrálva');
  AI.resetCfg();

  /* --- besorolás --- */
  ok(AI.classify('flux').indexOf('kep') >= 0, 'flux = kép');
  ok(AI.classify('gemini-2.5-flash-image').indexOf('kep') >= 0, 'banana = kép');
  ok(AI.classify('imagen-4.0-generate-001').indexOf('kep') >= 0, 'imagen = kép');
  ok(AI.classify('qwen2.5-coder-32b').indexOf('kod') >= 0, 'coder = kód');
  ok(AI.classify('codestral-latest').indexOf('kod') >= 0, 'codestral = kód');
  ok(AI.classify('pixtral-12b').indexOf('latas') >= 0, 'pixtral = látás');
  ok(AI.classify('gemini-2.5-flash').indexOf('latas') >= 0, 'gemini = látás+szöveg');
  eq(AI.classify('meta-llama/Llama-3.3-70B-Instruct-Turbo').join(','), 'szoveg',
     'Turbo végződésű szövegmodell nem kép');
  ok(AI.classify('text-embedding-3-small').indexOf('beagyazas') >= 0, 'embedding');
  ok(AI.classify('valami', { architecture: { input_modalities: ['text', 'image'] } })
       .indexOf('latas') >= 0, 'meta input_modalities = látás');

  /* --- élő modellista siker --- */
  AI.prov = 'openrouter';
  AI.setCfg('openrouter', { key: 'alkulcs', model: 'openai/gpt-4o-mini' });
  fetchImpl = async url => {
    ok(url === 'https://openrouter.ai/api/v1/models', 'openrouter models URL');
    return { ok: true, json: async () => ({ data: [
      { id: 'openai/gpt-4o-mini' }, { id: 'qwen/qwen2.5-coder-32b' }] }) };
  };
  let r = await AI.listModels();
  eq(r.live, true, 'élő lista jelölve');
  eq(r.models.length, 2, 'élő lista darabszám');
  ok(r.detailed[1].cats.indexOf('kod') >= 0, 'élő lista besorolva');

  /* --- őszinte tartalék: 429 -> statikus + hibaüzenet, nem dob --- */
  fetchImpl = async () => ({ ok: false, status: 429,
    text: async () => JSON.stringify({ error: { message: 'rate limited' } }) });
  r = await AI.listModels();
  eq(r.live, false, '429: nem élő');
  eq(r.src, 'statikus tartalék', '429: statikus tartalék jelölve');
  ok(/429/.test(r.error), '429: őszinte hibaüzenet: ' + r.error);
  ok(r.models.length >= 3, '429: tartaléklista nem üres');

  /* --- chat: kulccsal gen végpont, Authorization fejléc --- */
  AI.prov = 'pollinations';
  AI.setCfg('pollinations', { key: 'alkulcs', model: 'openai' });
  let seen = null;
  fetchImpl = async (url, opts) => {
    seen = { url, auth: opts.headers.Authorization };
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'OK' } }] }) };
  };
  eq(await AI.chatDirect('Say OK'), 'OK', 'chatDirect válasz');
  eq(seen.url, 'https://gen.pollinations.ai/v1/chat/completions', 'chat gen URL');
  eq(seen.auth, 'Bearer alkulcs', 'Authorization fejléc');

  /* --- teszt: szövegteszt nem vált szolgáltatót hibánál --- */
  fetchImpl = async () => ({ ok: false, status: 500,
    text: async () => JSON.stringify({ error: { message: 'boom' } }) });
  await assert.rejects(() => AI.testModel('szoveg'), /HTTP 500/); n++;

  /* --- kép: szöveges válasz nem siker (Google) --- */
  AI.prov = 'google';
  AI.setCfg('google', { key: 'alkulcs', model: 'gemini-2.5-flash-image' });
  fetchImpl = async () => ({ ok: true, json: async () => ({
    candidates: [{ content: { parts: [{ text: 'here is your image' }] } }] }) });
  await assert.rejects(() => AI.testModel('kep'), /nem siker/); n++;

  /* --- kép: valódi képadat siker, angol prompt megy ki --- */
  let sentBody = null;
  fetchImpl = async (url, opts) => {
    sentBody = JSON.parse(opts.body);
    return { ok: true, json: async () => ({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] } }] }) };
  };
  r = await AI.testModel('kep');
  eq(r.ok, true, 'képteszt valódi képpel OK');
  eq(r.label, 'Képteszt', 'magyar címke');
  ok(/retro home computer/.test(sentBody.contents[0].parts[0].text), 'angol képrompt');
  eq(sentBody.generationConfig.responseModalities[0], 'IMAGE', 'IMAGE modalitás kérve');

  /* --- kép: ismeretlen útvonal őszinte hiba --- */
  AI.prov = 'mistral';
  await assert.rejects(() => AI.testModel('kep'), /nincs ismert képgeneráló/); n++;

  /* --- Pollinations egyenleg-üzenet HTTP 200-ban = hiba --- */
  AI.prov = 'pollinations';
  AI.setCfg('pollinations', { key: 'alkulcs', model: 'openai' });
  fetchImpl = async () => ({ ok: true, json: async () => ({
    choices: [{ message: { content: 'This request needs about $0.01 available.' } }] }) });
  await assert.rejects(() => AI.chatDirect('hi'), /egyenleghiány/); n++;

  /* --- tartós tárolás: kulcs localStorage-ban, szolgáltatónként --- */
  AI.setCfg('mistral', { key: 'alkulcs2', model: 'mistral-small-latest' });
  const saved = JSON.parse(store['rh-ai-v1']);
  eq(saved.cfg.mistral.key, 'alkulcs2', 'kulcs tartósan mentve (localStorage)');
  eq(AI.cfgOf('mistral').key, 'alkulcs2', 'kulcs visszaolvasva');

  /* --- modellkereső szűrés --- */
  const det = [{ id: 'openai/gpt-4o-mini', cats: ['szoveg', 'latas'] },
               { id: 'qwen/qwen2.5-coder', cats: ['szoveg', 'kod'] },
               { id: 'flux', cats: ['kep'] }];
  eq(AI.filterModels(det, 'QWEN', '').length, 1, 'kereső névrészlet, kisbetű-érzéketlen');
  eq(AI.filterModels(det, '', 'kod').length, 1, 'kereső kategória');
  eq(AI.filterModels(det, 'gpt', 'kep').length, 0, 'kereső kombinált szűrő');
  eq(AI.filterModels(det, '', '').length, 3, 'kereső üres szűrő = minden');

  console.log('MODELLVALASZTO TESZT OK — ' + n + ' ellenőrzés');
})().catch(e => { console.error('TESZT HIBA:', e.message); process.exit(1); });
