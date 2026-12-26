(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./c64gen.js'));
  else root.RHC128 = factory(root.RHC64);
}(typeof self !== 'undefined' ? self : this, function (base) {
  'use strict';
  if (!base) throw new Error('RHC128 requires RHC64');

  var C128_C64_PROFILE = Object.assign({}, base.C64_64K_PROFILE, {
    name: 'Commodore 128 C64-kompatibilis mód',
    note: 'A C64 PRG és VIC-II/SID kód C128 C64 módban futtatható; ez nem natív C128 bizonyíték.'
  });
  var C128_128K_PROFILE = {
    name: 'Commodore 128 128 KB kísérleti natív mód', memory: 128, memoryBytes: 131072,
    addressLimit: 0xC000, imageLimit: 0x4002, machineCodeLimit: 0x4000,
    org: 0x8000, loadAddress: 0x8000,
    note: 'Kísérleti natív assembly raw PRG-ként $8000-ra; MMU/VDC/2 MHz kód, natív ROM és hardver nélkül nem bizonyított.'
  };

  function rawPrg(code, org) {
    var prg = new Uint8Array(code.length + 2);
    prg[0] = org & 0xFF; prg[1] = (org >> 8) & 0xFF;
    prg.set(code, 2);
    return prg;
  }

  function assembleNative(src, options) {
    options = options || {};
    var org = options.org == null ? C128_128K_PROFILE.org : Number(options.org);
    if (typeof options.org === 'string' && /^\$[0-9a-f]+$/i.test(options.org)) org = parseInt(options.org.slice(1), 16);
    if (org !== C128_128K_PROFILE.org) throw new Error('A kísérleti C128 raw PRG csak ORG $8000-t fogad el');
    var r = base.assemble(src, org);
    if (r.end > C128_128K_PROFILE.addressLimit)
      throw new Error('A C128 kísérleti kód nem fér $8000–$BFFF tartományba.');
    if (r.bytes.length > C128_128K_PROFILE.machineCodeLimit)
      throw new Error('A C128 kísérleti gépi kód túllépi a 16 KB-os korlátot.');
    var prg = rawPrg(r.bytes, org);
    return { kind: 'asm', bytes: prg, prg: prg, size: prg.length,
      mcSize: r.bytes.length, asm: src, source: src, org: r.org, addressEnd: r.end,
      memory: 128, profile: C128_128K_PROFILE.name, mode: 'native-c128',
      nativeC128: true, loader: 'raw-prg',
      proof: { emulator: 'not-run', hardware: 'not-run', nativeRom: 'not-run' } };
  }

  function markCompat(result, name, params) {
    result.machine = 'Commodore 128';
    result.mode = 'c64-compatible';
    result.nativeC128 = false;
    result.baseTemplate = name || null;
    result.logicalMemory = 128;
    result.profile = C128_C64_PROFILE.name;
    result.proof = { emulator: 'not-run', hardware: 'not-run', nativeRom: 'not-run' };
    result.params = params || result.params || {};
    return result;
  }

  function nativeFromTemplate(name, params) {
    var original = base.TEMPLATES[name].build(params);
    var init = [
      '        jmp c128_entry',
      original.asm,
      'c128_entry:',
      '        sei',
      '        lda #$00',
      '        sta $df00',
      '        sta $df01',
      '        lda #$01',
      '        sta $df02',
      '        lda #$01',
      '        sta $df06',
      '        jmp start'
    ].join('\n');
    var result = assembleNative(init, {});
    result.kind = 'template';
    result.template = name + '_128';
    result.baseTemplate = name;
    result.params = params || {};
    result.baseSize = original.size;
    return result;
  }

  function vdcTextAssembly(params) {
    var title = String(params && params.title || 'C128 VDC TESZT').toUpperCase().replace(/[^A-Z0-9 .,:;!?()+\-*\/]/g, ' ').slice(0, 60);
    return [
      '        jmp start',
      'ptr = $02',
      'start:',
      '        sei',
      '        lda #$00',
      '        sta $df00',
      '        sta $df01',
      '        lda #$01',
      '        sta $df02',
      '        lda #$01',
      '        sta $df06',
      '        jsr vdc_init',
      '        lda #<vdc_text',
      '        sta ptr',
      '        lda #>vdc_text',
      '        sta ptr+1',
      '        jsr vdc_print',
      'vdc_wait:',
      '        jmp vdc_wait',
      'vdc_init:',
      '        lda #$7f',
      '        sta $d600',
      '        lda #$50',
      '        sta $d601',
      '        lda #$4f',
      '        sta $d600',
      '        lda #$27',
      '        sta $d601',
      '        lda #$06',
      '        sta $d600',
      '        lda #$18',
      '        sta $d601',
      '        rts',
      'vdc_print:',
      '        ldy #0',
      'vdc_loop:',
      '        lda (ptr),y',
      '        beq vdc_done',
      '        sta $d601',
      '        iny',
      '        bne vdc_loop',
      'vdc_done:',
      '        rts',
      'vdc_text: db "' + title + '",0'
    ].join('\n');
  }

  var compatTemplates = {}, nativeTemplates = {};
  Object.keys(base.TEMPLATES).forEach(function (name) {
    compatTemplates[name] = {
      desc: 'C128 C64-kompatibilis mód: ' + base.TEMPLATES[name].desc,
      options: base.TEMPLATES[name].options,
      build: function (p) { return markCompat(base.TEMPLATES[name].build(p), name, p); }
    };
    nativeTemplates[name + '_128'] = {
      desc: 'Kísérleti natív C128 MMU/2 MHz változat: ' + base.TEMPLATES[name].desc,
      options: base.TEMPLATES[name].options,
      build: function (p) { return nativeFromTemplate(name, p); }
    };
  });
  nativeTemplates.vdc_text_mc = {
    desc: 'Kísérleti natív C128 VDC 80 oszlopos szöveges váz; VDC és natív ROM bizonyítatlan',
    options: ['title'],
    build: function (p) {
      var result = assembleNative(vdcTextAssembly(p), {});
      result.kind = 'template'; result.template = 'vdc_text_mc'; result.params = p || {};
      return result;
    }
  };
  var TEMPLATES = Object.assign({}, compatTemplates, nativeTemplates);

  function resolveTemplate(p) {
    p = p || {};
    var name = String(p.template || '');
    var mode = String(p.mode || '').toLowerCase();
    var native = mode ? (mode === 'native' || mode === 'native-c128' || mode === 'c128') : parseInt(p.memory, 10) === 128;
    if (TEMPLATES[name]) return name;
    if (native && TEMPLATES[name + '_128']) return name + '_128';
    if (!native && TEMPLATES[name + '_mc']) return name + '_mc';
    if (native && TEMPLATES[name + '_mc_128']) return name + '_mc_128';
    var alias = { akcio: 'galaga', puzzle: 'sokoban', strategia: 'openttd', calendar: 'naptar', editor: 'szovegszerkeszto', calculator: 'szamologep' };
    if (alias[name]) return resolveTemplate(Object.assign({}, p, { template: alias[name] }));
    return name;
  }

  var SYS = [
    'You generate Commodore 128 games and useful apps inside RETROHUB. Use a ```c128-plan JSON block and exactly one ```c128-template or ```asm block.',
    'The default compatibility mode runs C64 machine-code PRG files in C128 C64 mode; it is not native C128 proof.',
    'Native experimental mode uses raw PRG files loaded at $8000, MMU registers $DF00-$DF0F, VDC ports $D600/$D601 and optional 2 MHz mode at $DF06. Native ROM and hardware proof are not run.',
    'Templates: ' + Object.keys(TEMPLATES).join(', '),
    'For native mode request {"mode":"native-c128","template":"labirintus_mc"}; the resolver selects the corresponding _128 experimental template. For compatibility request {"mode":"c64-compatible","template":"labirintus_mc"}.',
    'Do not claim emulator, native ROM, real hardware, sound, VDC or gameplay proof unless a separate test supplies it.'
  ].join('\n');

  function extractBlock(text) {
    var source = String(text || '').replace(/```c128-plan\s*[\s\S]*?```/ig, '').replace(/```c64-plan\s*[\s\S]*?```/ig, '');
    var m = /```(c128-template|c64-template|asm|6502|assembly)?\s*\n([\s\S]*?)```/i.exec(source);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = source.trim();
    if (/^\{/.test(t)) return { lang: 'c128-template', body: t };
    if (/\b(lda|sta|jmp|jsr|rts)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('A C128 válaszban nincs felismerhető kódblokk.');
  }

  function compileReply(text, defaults) {
    var b = extractBlock(text), defaults = defaults || {};
    if (b.lang === 'c128-template' || b.lang === 'c64-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); } catch (e) { throw new Error('Hibás C128 sablon-JSON: ' + e.message); }
      var merged = Object.assign({}, defaults, p);
      if (p.options && defaults.options) merged.options = Object.assign({}, defaults.options, p.options);
      var name = resolveTemplate(merged), t = TEMPLATES[name];
      if (!t) throw new Error('Ismeretlen C128 sablon: ' + merged.template + ' (van: ' + Object.keys(TEMPLATES).join(', ') + ')');
      var result = t.build(merged);
      result.template = name; result.params = merged; result.source = result.asm || '';
      return result;
    }
    return asmToPrg(b.body, defaults);
  }

  function asmToPrg(src, options) {
    options = options || {};
    var native = options.mode ? (options.mode === 'native-c128' || options.mode === 'native' || options.nativeC128 === true) : (options.nativeC128 === true || parseInt(options.memory, 10) === 128);
    if (native) return assembleNative(src, options);
    return markCompat(base.asmToPrg(src, options), null, options);
  }

  function planInt(value, min, max, fallback, notes, name) {
    var n = parseInt(value, 10);
    if (isNaN(n)) { if (value != null) notes.push(name + ' érvénytelen, alapérték használva.'); return fallback; }
    if (n < min || n > max) notes.push(name + ' ' + min + '–' + max + ' közé korlátozva.');
    return Math.max(min, Math.min(max, n));
  }

  function normalizePlan(request, supplied, source, options) {
    options = options || {};
    var raw = supplied && typeof supplied === 'object' ? supplied : {};
    var notes = [];
    var memory = parseInt(raw.memory != null ? raw.memory : options.memory, 10);
    if (!memory) memory = 128;
    if (memory !== 64 && memory !== 128) { notes.push('A C128 memória 64 vagy 128 KB lehet; 128 KB használva.'); memory = 128; }
    var mode = String(raw.mode || options.mode || (memory === 128 ? 'native-c128' : 'c64-compatible')).toLowerCase();
    if (mode === 'c64' || mode === 'compat' || mode === 'c64-compatible') mode = 'c64-compatible';
    else if (mode === 'native' || mode === 'c128') mode = 'native-c128';
    if (mode !== 'native-c128' && mode !== 'c64-compatible') { notes.push('Ismeretlen C128 mód; C64-kompatibilis mód használva.'); mode = 'c64-compatible'; }
    if (mode === 'c64-compatible' && memory === 128) { memory = 64; notes.push('C64-kompatibilis módban a kód memóriaprofilja 64 KB; a C128 logikai memóriája 128 KB marad.'); }
    if (mode === 'native-c128' && memory !== 128) { memory = 128; notes.push('Natív C128 módban a memóriaprofil 128 KB.'); }
    var profile = mode === 'native-c128' ? C128_128K_PROFILE : C128_C64_PROFILE;
    var genre = String(raw.genre || 'labirintus').toLowerCase();
    var engine = String(raw.engine || 'mc').toLowerCase();
    if (engine === 'basic') { notes.push('A C128 generátor gépi kódú vázakat ad; BASIC kérés gépi kódra egyszerűsítve.'); engine = 'mc'; }
    var maxLevels = mode === 'native-c128' ? 9 : 5;
    var maxEnemies = mode === 'native-c128' ? 4 : 2;
    var plan = {
      memory: memory, mode: mode, nativeC128: mode === 'native-c128', genre: genre,
      view: String(raw.view || 'single-screen'), controls: String(raw.controls || 'QAOP'),
      levels: planInt(raw.levels, 1, maxLevels, genre === 'gyujtogetos' ? 3 : 1, notes, 'Pályaszám'),
      enemies: planInt(raw.enemies, 0, maxEnemies, genre === 'gyujtogetos' ? 1 : 0, notes, 'Ellenfelek'),
      stars: planInt(raw.stars, 3, mode === 'native-c128' ? 40 : 20, 3, notes, 'Csillagok'),
      lives: planInt(raw.lives, 1, 9, 3, notes, 'Életek'),
      difficulty: planInt(raw.difficulty, 1, 5, 2, notes, 'Nehézség'),
      time: planInt(raw.time, 20, 600, 120, notes, 'Idő'),
      sound: raw.sound !== false, title: String(raw.title || 'RETROHUB C128').toUpperCase().slice(0, 34),
      graphics: String(raw.graphics || (mode === 'native-c128' ? 'VIC-II + VDC + MMU + 2 MHz' : 'VIC-II karaktergrafika/SID')),
      titleScreen: raw.titleScreen !== false, endScreens: raw.endScreens !== false, engine: engine
    };
    if (mode === 'native-c128') notes.push('Natív C128 mód kísérleti: statikus fordítás és headless magteszt lehet bizonyíték, natív ROM/hardver nem.');
    return { plan: plan, notes: notes, source: source || 'heuristic', profile: profile };
  }

  function readPlan(text) {
    var m = /```c128-plan\s*([\s\S]*?)```/i.exec(String(text || '')) || /```c64-plan\s*([\s\S]*?)```/i.exec(String(text || ''));
    if (!m) return null;
    var plan;
    try { plan = JSON.parse(m[1].trim()); } catch (e) { throw new Error('Hibás C128 terv JSON: ' + e.message); }
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('A C128 terv JSON objektum legyen.');
    return plan;
  }

  function suggestTemplate(plan) {
    var genre = plan && plan.genre;
    var map = { labirintus: 'labirintus_mc', gyujtogetos: 'gyujtogetos_mc', platform: 'platform_mc', galaga: 'galaga_mc', akcio: 'galaga_mc', autos: 'autos_mc', kaland: 'kaland_mc', snake: 'snake_mc', pacman: 'pacman_mc', fps: 'fps_mc', thirdperson: 'thirdperson_mc', openttd: 'openttd_mc', strategia: 'openttd_mc', settlers: 'settlers_mc', dungeon: 'dungeon_mc', rpg: 'rpg_mc', sokoban: 'sokoban_mc', puzzle: 'sokoban_mc', donkey: 'donkey_mc', breakout: 'breakout_mc', vonatos: 'vonatos_mc', repulos: 'repulos_mc', naptar: 'naptar_mc', calendar: 'naptar_mc', szoveges: 'vdc_text_mc', szovegszerkeszto: 'szovegszerkeszto_mc', editor: 'szovegszerkeszto_mc', szamologep: 'szamologep_mc', calculator: 'szamologep_mc' };
    var name = map[genre] || 'labirintus_mc';
    if (plan && plan.mode === 'native-c128' && name !== 'vdc_text_mc') name += '_128';
    return name;
  }

  function checkResult(result, profile) {
    var issues = [];
    if (!result || !result.bytes || result.bytes.length !== result.size) return ['A C128 kimenet mérete és bájt tömbje nem egyezik.'];
    var resultNative = result.mode === 'native-c128' || result.nativeC128 === true;
    var requestedNative = profile === C128_128K_PROFILE;
    if (resultNative !== requestedNative) issues.push('A kért és a kimenet C128 módja nem egyezik.');
    var native = resultNative || requestedNative;
    if (native) {
      if (result.mode !== 'native-c128' || result.nativeC128 !== true) issues.push('A natív C128 eredmény módjelzése hiányzik.');
      if (result.org !== C128_128K_PROFILE.org) issues.push('A natív C128 raw PRG ORG értéke nem $8000.');
      if (result.bytes[0] !== (result.org & 0xFF) || result.bytes[1] !== ((result.org >> 8) & 0xFF)) issues.push('A raw PRG betöltési címe nem egyezik a ORG-vel.');
      if (result.addressEnd !== result.org + result.mcSize) issues.push('A C128 ORG, kódméret és kódvég nem konzisztens.');
      if (result.addressEnd > C128_128K_PROFILE.addressLimit) issues.push('A C128 kód túllépi a $BFFF határt.');
      if (result.loader !== 'raw-prg') issues.push('A natív C128 kimenet raw PRG betöltőt igényel.');
    } else {
      var original = Object.assign({}, result, { profile: base.C64_64K_PROFILE.name, memory: 64 });
      issues = base.checkResult(original, base.C64_64K_PROFILE);
      if (result.mode !== 'c64-compatible' || result.nativeC128 !== false) issues.push('A C64-kompatibilis C128 eredmény módjelzése hiányzik.');
    }
    return issues;
  }

  function makeReport(result, planInfo, issues) {
    var profile = planInfo.profile || (result.mode === 'native-c128' ? C128_128K_PROFILE : C128_C64_PROFILE);
    return {
      machine: 'Commodore 128', memory: result.memory, logicalMemory: result.logicalMemory || 128,
      mode: result.mode, nativeC128: result.nativeC128 === true,
      sizeBytes: result.size, machineCodeBytes: result.mcSize, org: result.org, addressEnd: result.addressEnd,
      template: result.template || null, baseTemplate: result.baseTemplate || null,
      codeOrigin: result.template ? 'parameterized-template' : 'model-source',
      plan: planInfo.plan, planSource: planInfo.source, simplifications: planInfo.notes,
      profileNote: profile.note || null, staticErrors: issues,
      proofLevel: 'static', emulatorProof: result.proof && result.proof.emulator || 'not-run',
      hardwareProof: result.proof && result.proof.hardware || 'not-run',
      nativeRomProof: result.proof && result.proof.nativeRom || 'not-run'
    };
  }

  function normalizeProof(proof) {
    var p = base.normalizeProof(proof);
    p.nativeRom = proof && typeof proof === 'object' && proof.nativeRom ? proof.nativeRom : 'not-run';
    return p;
  }

  function loadIntoEmulator(result, name) {
    if (typeof window !== 'undefined' && typeof window.__rhC128LoadPrg === 'function') {
      return window.__rhC128LoadPrg(result.bytes, result.mode) || ('C128 magba betöltve (' + result.mode + ')');
    }
    if (result.mode === 'c64-compatible' && typeof window !== 'undefined' && typeof window.__rhC64LoadPrg === 'function') {
      window.__rhC64LoadPrg(result.bytes); return 'C128 C64-kompatibilis módba betöltve; nem natív bizonyíték';
    }
    if (typeof document !== 'undefined') {
      var blob = new Blob([result.bytes], { type: 'application/octet-stream' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = name || 'RETROHUB-C128.prg'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return 'letöltve .prg fájlként (' + result.mode + ')';
    }
    return 'kész (' + result.mode + '; betöltési út nincs)';
  }

  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var history = [], attempt = 0;
    var chatFn = opts.chatFn || function (prompt, system, hist) {
      if (typeof window === 'undefined' || !window.RHAI || !window.RHAI.chat) return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
      return window.RHAI.chat(prompt, system || SYS, hist || []);
    };
    var onLog = opts.onLog || function () {};
    function repair(e) {
      if (attempt >= rounds) throw new Error('A C128 generálás ' + rounds + ' körben sem sikerült. Utolsó hiba: ' + e.message);
      onLog('Javítási kör: ' + e.message);
      return step('The C128 generation or static/emulator test rejected your reply with this error: ' + e.message + '. Fix it and reply with a ```c128-plan JSON block and exactly one ```c128-template or ```asm block.');
    }
    function complete(result, planInfo, issues) {
      result.plan = planInfo.plan; result.planSource = planInfo.source; result.roundsUsed = attempt;
      result.proof = { emulator: 'not-run', hardware: 'not-run', nativeRom: 'not-run' };
      result.report = makeReport(result, planInfo, issues);
      if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
      if (typeof opts.emulatorTest === 'function') {
        return Promise.resolve().then(function () { return opts.emulatorTest(result); }).then(function (proof) {
          result.proof = normalizeProof(proof); result.report = makeReport(result, planInfo, issues);
          return result;
        }, function (e) { return repair(e); });
      }
      return result;
    }
    function step(prompt) {
      attempt++;
      onLog('C128 kör ' + attempt + '/' + rounds);
      return Promise.resolve().then(function () {
        return chatFn(prompt || request, opts.systemPrompt || SYS, history);
      }).then(function (reply) {
        history.push({ role: 'user', content: prompt || request }); history.push({ role: 'assistant', content: reply });
        try {
          var modelPlan = readPlan(reply), supplied = modelPlan || opts.plan;
          var planInfo = normalizePlan(request, supplied, modelPlan ? 'model' : opts.plan ? 'option' : 'heuristic', { memory: opts.memory, mode: opts.mode });
          var suggested = suggestTemplate(planInfo.plan);
          if (!TEMPLATES[suggested]) { planInfo.notes.push('A javasolt C128 váz hiányzik; labirintus használva.'); suggested = planInfo.plan.mode === 'native-c128' ? 'labirintus_mc_128' : 'labirintus_mc'; }
          var defaults = { template: suggested, memory: planInfo.plan.memory, mode: planInfo.plan.mode,
            sound: planInfo.plan.sound, title: planInfo.plan.title, lives: planInfo.plan.lives,
            difficulty: planInfo.plan.difficulty, time: planInfo.plan.time,
            levels: planInfo.plan.levels, enemies: planInfo.plan.enemies, stars: planInfo.plan.stars };
          var result = compileReply(reply, defaults), issues = checkResult(result, planInfo.profile);
          if (issues.length) throw new Error(issues.join(' '));
          result.reply = reply;
          return complete(result, planInfo, issues);
        } catch (e) { return repair(e); }
      }, function (e) { return repair(e); });
    }
    return step();
  }

  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'C128 AI játékkészítő'));
    fr.append(help('C64-kompatibilis és kísérleti natív C128 mód. A natív ROM, VDC, emulátor és hardver proof külön, alapértelmezetten not-run.'));
    var ta = el('textarea'); ta.rows = 3; ta.placeholder = 'Kérés (pl.: C128 128K labirintus MMU-val)';
    var mode = el('select');
    [['native-c128', 'Kísérleti natív C128'], ['c64-compatible', 'C64-kompatibilis mód']].forEach(function (x) {
      var o = el('option', null, x[1]); o.value = x[0]; mode.append(o);
    });
    var out = el('div', 'rh-ai-log', 'Készen áll.'), last = null;
    var generateButton = btn('🎮 C128 játék generálása', function () {
      if (!ta.value.trim()) return;
      out.textContent = 'Generálás…';
      generate(ta.value, { mode: mode.value, onLog: function (m) { out.textContent = m; log('C128 AI: ' + m); } })
        .then(function (r) { last = r; out.textContent = 'Kész: ' + r.size + ' bájt, ' + r.mode + ', proof: ' + (r.proof ? r.proof.emulator : 'not-run') + '.'; })
        .catch(function (e) { out.textContent = 'HIBA: ' + e.message; log('C128 AI hiba: ' + e.message); });
    }, 'primary');
    var downloadButton = btn('⬇ .prg letöltése', function () {
      if (!last) { out.textContent = 'Előbb generálj játékot.'; return; }
      var blob = new Blob([last.prg], { type: 'application/octet-stream' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'RETROHUB-C128.prg'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    });
    fr.append(ta, mode, row(generateButton, downloadButton), out);
    return fr;
  }

  var api = {
    SYS: SYS, TEMPLATES: TEMPLATES, compatTemplates: compatTemplates, nativeTemplates: nativeTemplates,
    C128_128K_PROFILE: C128_128K_PROFILE, C128_C64_PROFILE: C128_C64_PROFILE,
    assemble: base.assemble, assembleNative: assembleNative, asmToPrg: asmToPrg, rawPrg: rawPrg,
    compileReply: compileReply, generate: generate, normalizePlan: normalizePlan, readPlan: readPlan,
    suggestTemplate: suggestTemplate, checkResult: checkResult, makeReport: makeReport,
    normalizeProof: normalizeProof, resolveTemplate: resolveTemplate,
    loadIntoEmulator: loadIntoEmulator, panel: panel
  };
  if (typeof window !== 'undefined') window.RHC128 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
}));
