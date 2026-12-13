/* ================================================================
   RETROHUB v9 — RHMS AI (globális AI-szolgáltató réteg)
   Előre beállított szolgáltatók, kulcskezelés (localStorage),
   modelllista-lekérés és chat OpenAI-kompatibilis végpontokkal.
   ================================================================ */
(function () {
  'use strict';
  const LS = 'rh-ai-v1';

  const PRESETS = [
    { id: 'pollinations', n: 'Pollinations (ingyenes, kulcs nélküli)', base: 'https://text.pollinations.ai/openai', model: 'openai', mdl: 'https://text.pollinations.ai/models' },
    { id: 'openai', n: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    { id: 'openrouter', n: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
    { id: 'ollama', n: 'Ollama (helyi)', base: 'http://localhost:11434/v1', model: 'llama3.2' },
    { id: 'lmstudio', n: 'LM Studio (helyi)', base: 'http://localhost:1234/v1', model: 'local-model' },
    { id: 'egyeni', n: 'Egyéni (OpenAI-kompatibilis)', base: '', model: '' }
  ];

  /* v9.4.13: gépenkénti rendszerpromptok — a RETROHUB.html SYS táblájának
     visszavezetése; a ZX81 bejegyzés a zx81-tudasbazis.json tartalma. */
  const SYS = {
    zx81: 'You write Sinclair ZX81 BASIC programs for a 16 KB machine. Reply ONLY with the listing, line numbers included, one statement per line, UPPERCASE, no accents (A-Z, 0-9 and . , - + * / = < > ( ) ? : ; " $ only). Screen 32x24 monochrome, PRINT AT row,col with rows 0-21 only (rows 22-23 scroll), PLOT/UNPLOT on a 64x44 grid with y=0 at the BOTTOM, block graphics and inverse characters for shading, no sound. Available: PRINT, LET, IF..THEN (no ELSE), FOR..NEXT, GOTO, GOSUB/RETURN, INPUT, PAUSE, CLS, RND, INT, PEEK, POKE, INKEY$, CHR$, CODE, LEN, STR$, VAL, DIM. String variables are single letter plus $. Movement keys 5/6/7/8 with INKEY$; erase the hero before redrawing. Keep lines short and the program small enough for 16 KB with the display file. Traps: invalid character codes in the display file freeze strict emulators; CDFLAG must stay 64 (SLOW) in saved .p files; keyboard must be read via LAST_K/INKEY$, never by polling IN A,(254) which restarts VSYNC; table indexes must be range-checked or the print loop runs forever.',
    c64: 'You write Commodore 64 BASIC V2 programs. Reply ONLY with the BASIC listing, line numbers included, no explanation.',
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
    prov: 'pollinations',
    night: true,
    _cfg: {}
  };

  /* ---------- tárolás ---------- */
  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(LS) || '{}');
      if (j.prov) RHAI.prov = j.prov;
      if (typeof j.night === 'boolean') RHAI.night = j.night;
      RHAI._cfg = j.cfg || {};
    } catch (e) { RHAI._cfg = {}; }
  }
  function persist() {
    try {
      localStorage.setItem(LS, JSON.stringify({ prov: RHAI.prov, night: RHAI.night, cfg: RHAI._cfg }));
    } catch (e) {}
  }
  load();

  RHAI.cfgOf = function (id) {
    const p = PRESETS.find(x => x.id === id) || PRESETS[0];
    const o = RHAI._cfg[id] || {};
    return {
      id: p.id, n: p.n,
      base: o.base || p.base || '',
      key: o.key || '',
      model: o.model || p.model || ''
    };
  };
  RHAI.setCfg = function (id, cfg) {
    RHAI._cfg[id] = Object.assign(RHAI._cfg[id] || {}, cfg);
    persist();
  };
  RHAI.resetCfg = function () { RHAI._cfg = {}; persist(); };

  /* ---------- segédek ---------- */
  function headers(c) {
    const h = { 'Content-Type': 'application/json' };
    if (c.key) h['Authorization'] = 'Bearer ' + c.key;
    return h;
  }

  /* ---------- modelllista (sosem blokkol) ---------- */
  RHAI.listModels = async function () {
    const c = RHAI.cfgOf(RHAI.prov);
    const urls = [];
    if (c.id === 'pollinations') urls.push(c.mdl || 'https://text.pollinations.ai/models');
    if (c.base) urls.push(c.base.replace(/\/$/, '') + '/models');
    let lastErr = null;
    for (const u of urls) {
      try {
        const mlc = new AbortController(); const mlt = setTimeout(() => mlc.abort(), 15000);
        let r; try { r = await fetch(u, { headers: c.key ? { 'Authorization': 'Bearer ' + c.key } : {}, signal: mlc.signal }); } finally { clearTimeout(mlt); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        let models = [];
        if (Array.isArray(j)) {
          models = j.map(m => (typeof m === 'string' ? m : (m.name || m.id || m.model))).filter(Boolean);
        } else if (j && Array.isArray(j.data)) {
          models = j.data.map(m => (typeof m === 'string' ? m : (m.id || m.name))).filter(Boolean);
        } else if (j && Array.isArray(j.models)) {
          models = j.models.map(m => (typeof m === 'string' ? m : (m.name || m.id))).filter(Boolean);
        }
        if (!models.length) throw new Error('üres modelllista');
        return { models: models, src: u.indexOf('pollinations.ai/models') >= 0 ? 'pollinations' : 'API' };
      } catch (e) { lastErr = e; }
    }
    throw new Error(lastErr ? lastErr.message : 'nem elérhető modelllista');
  };

  /* ---------- chat (egyetlen válasz szöveg) ---------- */
  RHAI.chat = async function (prompt, system, history, ms) {
    const tryChain = RHAI.night
      ? [RHAI.prov, 'pollinations'].filter((v, i, a) => a.indexOf(v) === i)
      : [RHAI.prov];
    let lastErr = null;
    for (const pid of tryChain) {
      const c = RHAI.cfgOf(pid);
      if (!c.base) continue;
      try {
        const msgs = [];
        if (system) msgs.push({ role: 'system', content: system });
        (history || []).forEach(h => msgs.push(h));
        msgs.push({ role: 'user', content: prompt });
        const chc = new AbortController(); const cht = setTimeout(() => chc.abort(), ms || 120000);
        let r; try {
          r = await fetch(c.base.replace(/\/$/, '') + '/chat/completions', {
            method: 'POST',
            headers: headers(c),
            signal: chc.signal,
            body: JSON.stringify({ model: c.model || 'openai', messages: msgs, temperature: 0.6 })
          });
        } finally { clearTimeout(cht); }
        if (!r.ok) {
          const t = await r.text().catch(() => '');
          throw new Error('HTTP ' + r.status + (t ? ': ' + t.slice(0, 120) : ''));
        }
        const j = await r.json();
        const txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!txt) throw new Error('üres válasz');
        return txt;
      } catch (e) { lastErr = (e && e.name === 'AbortError') ? new Error('Időtúllépés / megszakítva') : e; }
    }
    throw new Error(lastErr ? lastErr.message : 'nincs beállított szolgáltató');
  };

  window.RHAI = RHAI;
})();
