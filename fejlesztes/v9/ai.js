/* ================================================================
   RETROHUB v9.4.23 — RHMS AI (globális AI-szolgáltató réteg)
   StoryAlive modellválasztó rutin átvétele (külön projekt, lényeg):
   szolgáltatónkénti maszkolt kulcs, tartós localStorage-tárolás,
   élő modellista statikus tartalékkal, modellbesorolás
   (szöveg/kód/kép/látás), kategóriánkénti teszt angol képrompttal,
   őszinte hiba — néma fallback és szöveges „siker” kép helyett tilos.
   Pollinations: kulccsal gen.pollinations.ai/v1 az elsődleges;
   a régi text.pollinations.ai (Classic) csak kulcs nélkül, ismert
   aliasnál tartalék. Google képi (banana) modellek
   generateContent+IMAGE úton, csak imagen-* megy :predict-re.
   Puter kép: csupasz modellnév txt2img-nek.
   Kulcs soha nem kerül a repóba: csak a böngésző localStorage-ába.
   v9.4.25: kedvenc modellek (★) szolgáltatónként, tartós
   localStorage, kedvencek előre sorolva + „csak kedvencek” szűrő.
   ================================================================ */
(function () {
  'use strict';
  const LS = 'rh-ai-v1';

  /* kind: openai = OpenAI-kompatibilis /chat/completions + /models
           google = generativelanguage generateContent
           puter  = Puter.js SDK (bejelentkezés, kulcs nélkül)
     fb: statikus tartalék modellista (élő lekérés hibájánál, őszintén jelezve) */
  const PRESETS = [
    { id: 'pollinations', n: 'Pollinations (gen; kulcs nélkül Classic tartalék)', kind: 'openai',
      base: 'https://gen.pollinations.ai/v1', model: 'openai',
      fb: ['openai', 'openai-fast', 'mistral', 'llama', 'deepseek', 'qwen-coder', 'flux', 'turbo'] },
    { id: 'openrouter', n: 'OpenRouter', kind: 'openai',
      base: 'https://openrouter.ai/api/v1', model: 'google/gemma-4-26b-a4b-it:free',
      fb: ['google/gemma-4-26b-a4b-it:free', 'openai/gpt-4o-mini', 'openai/gpt-4o', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-flash', 'deepseek/deepseek-chat', 'meta-llama/llama-3.3-70b-instruct'] },
    { id: 'google', n: 'Google Gemini', kind: 'google',
      base: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash',
      fb: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.5-flash-image', 'imagen-4.0-generate-001'] },
    { id: 'mistral', n: 'Mistral', kind: 'openai',
      base: 'https://api.mistral.ai/v1', model: 'mistral-small-latest',
      fb: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest', 'codestral-latest', 'pixtral-12b-2409'] },
    { id: 'deepseek', n: 'DeepSeek', kind: 'openai',
      base: 'https://api.deepseek.com', model: 'deepseek-chat',
      fb: ['deepseek-chat', 'deepseek-reasoner'] },
    { id: 'kimi', n: 'Kimi (Moonshot)', kind: 'openai',
      base: 'https://api.moonshot.ai/v1', model: 'moonshot-v1-8k',
      fb: ['moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-k2-0711-preview'] },
    { id: 'glm', n: 'GLM (Z.AI)', kind: 'openai',
      base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash',
      fb: ['glm-4-flash', 'glm-4-plus', 'glm-4v-flash', 'cogview-3-flash'] },
    { id: 'together', n: 'Together', kind: 'openai',
      base: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      fb: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-Coder-32B-Instruct', 'black-forest-labs/FLUX.1-schnell'] },
    { id: 'openai', n: 'OpenAI', kind: 'openai',
      base: 'https://api.openai.com/v1', model: 'gpt-4o-mini',
      fb: ['gpt-4o-mini', 'gpt-4o', 'gpt-image-1'] },
    { id: 'puter', n: 'Puter (bejelentkezéssel, kulcs nélkül)', kind: 'puter',
      base: '', model: 'gpt-4o-mini',
      fb: ['gpt-4o-mini', 'claude-sonnet-4', 'gemini-2.5-flash', 'flux'] },
    { id: 'ollama', n: 'Ollama (helyi)', kind: 'openai',
      base: 'http://localhost:11434/v1', model: 'llama3.2',
      fb: ['llama3.2', 'qwen2.5-coder', 'llava'] },
    { id: 'lmstudio', n: 'LM Studio (helyi)', kind: 'openai',
      base: 'http://localhost:1234/v1', model: 'local-model',
      fb: ['local-model'] },
    { id: 'egyeni', n: 'Egyéni (OpenAI-kompatibilis)', kind: 'openai', base: '', model: '', fb: [] }
  ];

  /* Classic (text.pollinations.ai) csak ezeket az aliasokat ismeri;
     ismeretlen modellnévvel kulcs nélkül is a gen végpontra megyünk,
     hogy a hiba őszinte legyen, ne csendes alias-400. */
  const CLASSIC_ALIASES = ['openai', 'openai-fast', 'mistral', 'llama', 'deepseek', 'qwen-coder', 'openai-large', 'unity'];
  const CLASSIC_BASE = 'https://text.pollinations.ai';

  /* v9.4.13: gépenkénti rendszerpromptok — a RETROHUB.html SYS táblájának
     visszavezetése; a ZX81 bejegyzés a zx81-tudasbazis.json tartalma. */
  const SYS = {
    zx81: 'You write Sinclair ZX81 BASIC programs for a 16 KB machine. Reply ONLY with the listing, line numbers included, one statement per line, UPPERCASE, no accents (A-Z, 0-9 and . , - + * / = < > ( ) ? : ; " $ only). Screen 32x24 monochrome, PRINT AT row,col with rows 0-21 only (rows 22-23 scroll), PLOT/UNPLOT on a 64x44 grid with y=0 at the BOTTOM, block graphics and inverse characters for shading, no sound. Available: PRINT, LET, IF..THEN (no ELSE), FOR..NEXT, GOTO, GOSUB/RETURN, INPUT, PAUSE, CLS, RND, INT, PEEK, POKE, INKEY$, CHR$, CODE, LEN, STR$, VAL, DIM. String variables are single letter plus $. Movement keys 5/6/7/8 with INKEY$; erase the hero before redrawing. Keep lines short and the program small enough for 16 KB with the display file. Traps: invalid character codes in the display file freeze strict emulators; CDFLAG must stay 64 (SLOW) in saved .p files; keyboard must be read via LAST_K/INKEY$, never by polling IN A,(254) which restarts VSYNC; table indexes must be range-checked or the print loop runs forever.',
    c64: 'You write Commodore 64 BASIC V2 programs. Reply ONLY with the BASIC listing, line numbers included, no explanation.',
    c128: 'You write Commodore 128 programs. Use the C128 AI panel for machine-code templates. C64-compatible mode is not native C128 proof; native ROM and hardware tests are not run.',
    c16: 'You write Commodore 16 / Plus/4 BASIC 3.5 programs. Reply ONLY with the listing, line numbers included.',
    ht: 'You write TRS-80 Level II BASIC programs for a 64x16 text screen. Reply ONLY with the listing, line numbers included.',
    tvc: 'You write Videoton TVC BASIC programs. Reply ONLY with the listing, line numbers included.',
    primo: 'You write Primo BASIC programs. Reply ONLY with the listing, line numbers included.',
    ent: 'You write Enterprise BASIC programs. Reply ONLY with the listing, line numbers included.',
    amiga: 'You write short AmigaBASIC programs. Reply ONLY with the listing, line numbers included.'
  };

  const RHAI = {
    PRESETS: PRESETS,
    SYS: SYS,
    CLASSIC_ALIASES: CLASSIC_ALIASES,
    prov: 'pollinations',
    night: true,
    _cfg: {},
    _favs: {}
  };

  /* ---------- tárolás (tartós, csak localStorage) ---------- */
  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(LS) || '{}');
      if (j.prov) RHAI.prov = j.prov;
      if (typeof j.night === 'boolean') RHAI.night = j.night;
      RHAI._cfg = j.cfg || {};
      RHAI._favs = (j.favs && typeof j.favs === 'object') ? j.favs : {};
    } catch (e) { RHAI._cfg = {}; RHAI._favs = {}; }
  }
  function persist() {
    try {
      localStorage.setItem(LS, JSON.stringify({ prov: RHAI.prov, night: RHAI.night, cfg: RHAI._cfg, favs: RHAI._favs }));
    } catch (e) {}
  }
  load();

  RHAI.cfgOf = function (id) {
    const p = PRESETS.find(x => x.id === id) || PRESETS[0];
    const o = RHAI._cfg[id] || {};
    let base = o.base || p.base || '';
    /* migráció: a v9.4.22-ig mentett régi Pollinations Classic cím
       nem ragadhat be — kulccsal a gen végpont az elsődleges. */
    if (p.id === 'pollinations' && /text\.pollinations\.ai/.test(base)) base = p.base;
    return {
      id: p.id, n: p.n, kind: p.kind || 'openai', fb: p.fb || [],
      base: base,
      key: o.key || '',
      model: o.model || p.model || ''
    };
  };
  RHAI.setCfg = function (id, cfg) {
    RHAI._cfg[id] = Object.assign(RHAI._cfg[id] || {}, cfg);
    persist();
  };
  RHAI.resetCfg = function () { RHAI._cfg = {}; persist(); };
  RHAI.persist = persist;

  /* ---------- modellbesorolás ---------- */
  /* Visszaadja a kategóriák listáját: szoveg, kod, kep, latas,
     hang, beagyazas, egyeb. Egy modell több kategóriában is lehet
     (pl. gemini-2.5-flash: szoveg+latas; qwen-coder: szoveg+kod). */
  RHAI.classify = function (id, meta) {
    const s = String(id || '').toLowerCase();
    const cats = [];
    const arch = meta && meta.architecture;
    const inMod = (arch && arch.input_modalities) || (meta && meta.input_modalities) || [];
    const outMod = (arch && arch.output_modalities) || (meta && meta.output_modalities) || [];
    if (/embed/.test(s)) cats.push('beagyazas');
    if (/whisper|tts|speech|audio|voice|music|lyria/.test(s)) cats.push('hang');
    if (/imagen|image|flux|dall-?e|sdxl|stable-?diffusion|seedream|cogview|banana|txt2img|kontext/.test(s) || /^(flux|turbo)$/.test(s) &&
        !/vision|image-to-text|img2txt/.test(s)) cats.push('kep');
    if (/vision|-vl\b|vl-|llava|pixtral|gpt-4o|gpt-4\.1|gpt-5|gemini|claude|glm-4v|qwen.*vl|internvl|minicpm-v/.test(s) &&
        cats.indexOf('kep') < 0) cats.push('latas');
    if (/coder|codestral|code-|-code\b|starcoder|deepseek-coder/.test(s)) cats.push('kod');
    if (inMod.indexOf('image') >= 0 && cats.indexOf('latas') < 0 && cats.indexOf('kep') < 0) cats.push('latas');
    if (outMod.indexOf('image') >= 0 && cats.indexOf('kep') < 0) cats.push('kep');
    if (!cats.length || cats.indexOf('kod') >= 0 || cats.indexOf('latas') >= 0) {
      if (cats.indexOf('szoveg') < 0 && cats.indexOf('kep') < 0 &&
          cats.indexOf('beagyazas') < 0 && cats.indexOf('hang') < 0) cats.unshift('szoveg');
    }
    return cats.length ? cats : ['egyeb'];
  };
  RHAI.CAT_LABEL = { szoveg: 'Szöveg', kod: 'Kód', kep: 'Kép', latas: 'Látás',
                     hang: 'Hang', beagyazas: 'Beágyazás', egyeb: 'Egyéb' };

  /* ---------- kedvenc modellek (v9.4.25) ----------
     Szolgáltatónként tárolva ugyanabban a localStorage-csomagban
     (favs: {szolgáltatóId: [modellId, …]}), így a kedvenc nem
     keveredik össze másik szolgáltató azonos nevű modelljével,
     és kulcs törlése/reset sem viszi el. */
  RHAI.favsOf = function (provId) {
    const a = RHAI._favs[provId || RHAI.prov];
    return Array.isArray(a) ? a.slice() : [];
  };
  RHAI.isFav = function (provId, model) {
    return !!model && RHAI.favsOf(provId).indexOf(model) >= 0;
  };
  /* csillagozás ki/be; visszaadja az új állapotot (true = kedvenc).
     Üres modellnév nem csillagozható. */
  RHAI.toggleFav = function (provId, model) {
    const m = String(model || '').trim();
    if (!m) return false;
    const pid = provId || RHAI.prov;
    const a = Array.isArray(RHAI._favs[pid]) ? RHAI._favs[pid] : (RHAI._favs[pid] = []);
    const i = a.indexOf(m);
    if (i >= 0) { a.splice(i, 1); persist(); return false; }
    a.push(m); persist(); return true;
  };

  /* modellkereső: névrészlet + kategória szerinti szűrés (v9.4.23+).
     v9.4.25: opts = {prov, favOnly} — a kedvencek stabilan előre
     sorolódnak (azonos csoporton belül az eredeti sorrend marad),
     favOnly esetén csak a kedvencek látszanak. Régi 3-argumentumos
     hívás változatlanul működik (kedvenc-információ nélkül). */
  RHAI.filterModels = function (detailed, query, cat, opts) {
    const q = String(query || '').trim().toLowerCase();
    const favOnly = !!(opts && opts.favOnly);
    const favs = opts ? RHAI.favsOf(opts.prov) : [];
    const isF = d => favs.indexOf(d.id) >= 0 || d.fav === true;
    const list = (detailed || []).filter(d =>
      (!cat || d.cats.indexOf(cat) >= 0) &&
      (!q || d.id.toLowerCase().indexOf(q) >= 0) &&
      (!favOnly || isF(d)));
    if (!opts) return list;
    return list.filter(isF).concat(list.filter(d => !isF(d)));
  };

  /* ---------- végpontválasztás (tesztelhető, tiszta függvény) ---------- */
  RHAI.endpointFor = function (c, purpose) {
    const base = String(c.base || '').replace(/\/$/, '');
    if (c.kind === 'google') {
      if (purpose === 'models') return base + '/v1beta/models?pageSize=200';
      if (purpose === 'image') {
        return /^imagen-/i.test(c.model)
          ? base + '/v1beta/models/' + encodeURIComponent(c.model) + ':predict'
          : base + '/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent';
      }
      return base + '/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent';
    }
    if (c.id === 'pollinations') {
      const classic = !c.key && CLASSIC_ALIASES.indexOf(c.model) >= 0;
      if (purpose === 'models') {
        return c.key ? 'https://gen.pollinations.ai/v1/models'
                     : CLASSIC_BASE + '/models';
      }
      if (purpose === 'image') return 'https://gen.pollinations.ai/v1/images/generations';
      return classic ? CLASSIC_BASE + '/openai'
                     : 'https://gen.pollinations.ai/v1/chat/completions';
    }
    if (purpose === 'models') return base + '/models';
    if (purpose === 'image') return base + '/images/generations';
    return base + '/chat/completions';
  };

  function headers(c) {
    const h = { 'Content-Type': 'application/json' };
    if (c.key) {
      if (c.kind === 'google') h['x-goog-api-key'] = c.key;
      else h['Authorization'] = 'Bearer ' + c.key;
    }
    return h;
  }
  async function fetchT(url, opts, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms || 30000);
    try { return await fetch(url, Object.assign({}, opts, { signal: ctl.signal })); }
    finally { clearTimeout(t); }
  }
  async function errOf(r) {
    const t = await r.text().catch(() => '');
    let msg = '';
    try { const j = JSON.parse(t); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) {}
    return new Error('HTTP ' + r.status + (msg ? ': ' + String(msg).slice(0, 160) : ''));
  }

  /* ---------- élő modellista, őszinte statikus tartalékkal ---------- */
  /* Siker: {models, detailed, src:'élő API', live:true}
     Hiba:  {models: statikus, detailed, src:'statikus tartalék',
             live:false, error:'HTTP 429 …'} — sosem dob, sosem hallgat. */
  RHAI.listModels = async function (provId) {
    const c = RHAI.cfgOf(provId || RHAI.prov);
    const detailed = ids => ids.map(m => (typeof m === 'string'
      ? { id: m, cats: RHAI.classify(m) }
      : { id: m.id, cats: RHAI.classify(m.id, m.meta) }));
    try {
      if (c.kind === 'puter') throw new Error('Puter: nincs kulcsos modellista-végpont (bejelentkezéses SDK)');
      if (!c.base && c.id !== 'pollinations') throw new Error('nincs megadva API-cím');
      const r = await fetchT(RHAI.endpointFor(c, 'models'),
        { headers: headers(c) }, 20000);
      if (!r.ok) throw await errOf(r);
      const j = await r.json();
      let raw = [];
      if (Array.isArray(j)) raw = j;
      else if (j && Array.isArray(j.data)) raw = j.data;
      else if (j && Array.isArray(j.models)) raw = j.models;
      let items = raw.map(m => {
        if (typeof m === 'string') return { id: m };
        let id = m.id || m.name || m.model || '';
        if (c.kind === 'google') id = String(id).replace(/^models\//, '');
        return { id: id, meta: m };
      }).filter(m => m.id);
      if (c.kind === 'google') {
        items = items.filter(m => {
          const mm = (m.meta && m.meta.supportedGenerationMethods) || [];
          return !mm.length || mm.indexOf('generateContent') >= 0 || mm.indexOf('predict') >= 0;
        });
      }
      if (!items.length) throw new Error('üres modelllista');
      const det = detailed(items);
      return { models: det.map(d => d.id), detailed: det, src: 'élő API', live: true };
    } catch (e) {
      const msg = (e && e.name === 'AbortError') ? 'Időtúllépés' : (e && e.message || String(e));
      const det = detailed(c.fb || []);
      return { models: det.map(d => d.id), detailed: det,
               src: 'statikus tartalék', live: false, error: msg };
    }
  };

  /* ---------- chat egyetlen szolgáltatóval (nincs néma váltás) ---------- */
  async function chatDirect(c, prompt, system, history, ms, imageB64) {
    if (c.kind === 'puter') {
      if (typeof window === 'undefined' || !window.puter || !window.puter.ai) {
        throw new Error('Puter SDK nincs betöltve — a Puter csak bejelentkezéses böngésző-SDK-val megy');
      }
      const msgs = [];
      if (system) msgs.push({ role: 'system', content: system });
      (history || []).forEach(h => msgs.push(h));
      msgs.push({ role: 'user', content: prompt });
      const r = await window.puter.ai.chat(msgs, c.model ? { model: c.model } : undefined);
      const txt = typeof r === 'string' ? r
        : (r && r.message && typeof r.message.content === 'string' ? r.message.content : '');
      if (!txt) throw new Error('üres válasz (Puter)');
      return txt;
    }
    if (!c.base && c.id !== 'pollinations') throw new Error('nincs beállított szolgáltató-cím');
    let body;
    if (c.kind === 'google') {
      const parts = [{ text: prompt }];
      if (imageB64) parts.push({ inline_data: { mime_type: 'image/png', data: imageB64 } });
      body = {
        contents: (history || []).map(h => ({
          role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.content }]
        })).concat([{ role: 'user', parts: parts }])
      };
      if (system) body.system_instruction = { parts: [{ text: system }] };
    } else {
      const msgs = [];
      if (system) msgs.push({ role: 'system', content: system });
      (history || []).forEach(h => msgs.push(h));
      if (imageB64) {
        msgs.push({ role: 'user', content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,' + imageB64 } }
        ] });
      } else msgs.push({ role: 'user', content: prompt });
      body = { model: c.model || 'openai', messages: msgs, temperature: 0.6 };
    }
    const r = await fetchT(RHAI.endpointFor(c, 'chat'), {
      method: 'POST', headers: headers(c), body: JSON.stringify(body)
    }, ms || 120000);
    if (!r.ok) throw await errOf(r);
    const j = await r.json();
    let txt = '';
    if (c.kind === 'google') {
      txt = ((j.candidates && j.candidates[0] && j.candidates[0].content &&
              j.candidates[0].content.parts) || [])
        .map(x => x.text || '').join('');
    } else {
      txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (Array.isArray(txt)) txt = txt.map(x => x.text || '').join('');
    }
    if (!txt) throw new Error('üres válasz');
    /* Pollinations gen egyenleghiánynál HTTP 200-zal, szövegben üzen —
       ez nem válasz, hanem hiba (élő teszt 2026-12-15). */
    if (c.id === 'pollinations' &&
        /needs about \$|insufficient (balance|credits)|not enough balance/i.test(txt)) {
      throw new Error('Pollinations egyenleghiány: ' + String(txt).trim().slice(0, 120));
    }
    return txt;
  }
  RHAI.chatDirect = function (prompt, system, history, ms) {
    return chatDirect(RHAI.cfgOf(RHAI.prov), prompt, system, history, ms);
  };

  /* chat: éjszakai módban a meglévő tartalék-lánc (aktív → Pollinations)
     megmarad a generáláshoz, de a modellteszt sosem használja. */
  RHAI.chat = async function (prompt, system, history, ms) {
    const chain = RHAI.night
      ? [RHAI.prov, 'pollinations'].filter((v, i, a) => a.indexOf(v) === i)
      : [RHAI.prov];
    let lastErr = null;
    for (const pid of chain) {
      try { return await chatDirect(RHAI.cfgOf(pid), prompt, system, history, ms); }
      catch (e) { lastErr = (e && e.name === 'AbortError') ? new Error('Időtúllépés / megszakítva') : e; }
    }
    throw new Error(lastErr ? lastErr.message : 'nincs beállított szolgáltató');
  };

  /* ---------- képgenerálás: csak valódi kép számít sikernek ---------- */
  RHAI.generateImage = async function (promptEn, provId) {
    const c = RHAI.cfgOf(provId || RHAI.prov);
    if (c.kind === 'puter') {
      if (typeof window === 'undefined' || !window.puter || !window.puter.ai ||
          !window.puter.ai.txt2img) throw new Error('Puter SDK nincs betöltve');
      /* csupasz modellnév, előtag nélkül (StoryAlive-tapasztalat) */
      const bare = String(c.model || '').split('/').pop();
      const img = await window.puter.ai.txt2img(promptEn, bare ? { model: bare } : undefined);
      const src = img && (img.src || img.url);
      if (!src) throw new Error('Puter: nem érkezett kép (szöveges válasz nem siker)');
      return { url: src, model: bare };
    }
    if (['pollinations', 'openai', 'together', 'glm'].indexOf(c.id) < 0 && c.kind !== 'google') {
      throw new Error(c.n + ': nincs ismert képgeneráló útvonal ehhez a szolgáltatóhoz');
    }
    let body;
    if (c.kind === 'google') {
      body = /^imagen-/i.test(c.model)
        ? { instances: [{ prompt: promptEn }], parameters: { sampleCount: 1 } }
        : { contents: [{ role: 'user', parts: [{ text: promptEn }] }],
            generationConfig: { responseModalities: ['IMAGE'] } };
    } else {
      body = { model: c.model, prompt: promptEn, n: 1 };
    }
    const r = await fetchT(RHAI.endpointFor(c, 'image'), {
      method: 'POST', headers: headers(c), body: JSON.stringify(body)
    }, 180000);
    if (!r.ok) throw await errOf(r);
    const j = await r.json();
    if (c.kind === 'google') {
      if (/^imagen-/i.test(c.model)) {
        const b64 = j.predictions && j.predictions[0] && j.predictions[0].bytesBase64Encoded;
        if (!b64) throw new Error('Google Imagen: nem érkezett képadat');
        return { url: 'data:image/png;base64,' + b64, model: c.model };
      }
      const parts = (j.candidates && j.candidates[0] && j.candidates[0].content &&
                     j.candidates[0].content.parts) || [];
      const im = parts.find(p => p.inlineData && p.inlineData.data) ||
                 parts.find(p => p.inline_data && p.inline_data.data);
      if (!im) throw new Error('Google: szöveges válasz érkezett kép helyett — ez nem siker');
      const d = im.inlineData || im.inline_data;
      return { url: 'data:' + (d.mimeType || d.mime_type || 'image/png') + ';base64,' + d.data,
               model: c.model };
    }
    const d0 = j.data && j.data[0];
    if (d0 && d0.b64_json) return { url: 'data:image/png;base64,' + d0.b64_json, model: c.model };
    if (d0 && d0.url) return { url: d0.url, model: c.model };
    throw new Error(c.n + ': nem érkezett képadat (szöveges válasz nem siker)');
  };

  /* ---------- kategóriánkénti modellteszt ---------- */
  /* Tesztpromptok: képnél angolul, a címke magyarul (StoryAlive-rutin).
     Mindig az aktív szolgáltató+modell, tartalék-lánc nélkül. */
  const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  RHAI.TESTS = {
    szoveg: { label: 'Szövegteszt', prompt: 'Reply with the single word: OK' },
    kod: { label: 'Kódteszt', prompt: 'Write a one-line BASIC statement that prints HELLO. Reply with code only.' },
    kep: { label: 'Képteszt', prompt: 'A small red retro home computer on a wooden desk, pixel art, plain background' },
    latas: { label: 'Látásteszt', prompt: 'What is in this image? Answer in one short sentence.' }
  };
  RHAI.testModel = async function (cat) {
    const c = RHAI.cfgOf(RHAI.prov);
    const t = RHAI.TESTS[cat];
    if (!t) throw new Error('ismeretlen tesztkategória: ' + cat);
    if (cat === 'kep') {
      const r = await RHAI.generateImage(t.prompt);
      return { ok: true, cat: cat, label: t.label, model: c.model,
               detail: 'valódi kép érkezett (' + r.url.slice(0, 30) + '…)', image: r.url };
    }
    const txt = await chatDirect(c, t.prompt,
      'You are a test endpoint. Be brief.', [], 60000,
      cat === 'latas' ? TINY_PNG : null);
    return { ok: true, cat: cat, label: t.label, model: c.model,
             detail: String(txt).trim().slice(0, 120) };
  };

  if (typeof window !== 'undefined') window.RHAI = RHAI;
  if (typeof module !== 'undefined' && module.exports) module.exports = RHAI;
})();
