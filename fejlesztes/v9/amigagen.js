/* ================================================================
   RETROHUB v9.4.29 — RHAMIGAGEN: Commodore Amiga 500/1200 AI-generálási kör
   Felfelé portolás ZX81/Spectrum/TVC/C16/C64 után (Sanyi szabálya):
   a 23 gépi kódú (68000) váz és az A500/A1200 AI-profilok,
   az Amiga erősségeivel:
   - A kimenet 68000-kompatibilis; a natív AGA/68020 futtatás nincs bizonyítva
   - Copper: képernyő-vezérlés, 8 sávos raszter-gradiens, HUD alatti
     finom-scroll split (BPLCON1), betöltő szivárvány, hardver
     sprite címképernyőn és játékban (sprite_set)
   - Denise: 320x256, 4 bitplane (16 szín), 40x32 karakterrács
     saját 8x8 fonttal, bitplane chip RAM-ban ($50000..$57800)
   - Blitter: téglalap-kitöltés és cookie-cut BOB (16 px széles,
     4 sík) — repulos/fps/donkey vázak használják
   - Pixel primitívek (v9.4.28): plot/hline (bájt-maszkos)/
     rect/dither/line (Bresenham)/trapéz/korong — az autós, FPS
     és Settlers váz részletes, nem kockás rajzolásához; finomabb
     copper-gradiens (8 soros sávok) és gazdagabb paletta
   - Paula: 4 csatorna — effektek (0), zene dallam+basszus+arp
     (1-3, music opció, alapból be, 64 lépés, pulzus/fűrész
     hullám, hangerő-burkológörbe), győzelmi dallam
   - CIA-A billentyűzet (nyers kódok, QAOP+SPACE+nyilak) és
     joystick port 2 (JOY1DAT + tűz $BFE001 bit7)
   - Kimenet: bootblock .adf (880 KB, DOS\0, trackdisk betöltés
     $30000 chip RAM-ba) — AmigaDOS fájlrendszer nélkül, KS 1.3
     bootképernyőről indul, a RETROHUB SAE magjába DF0-ként
     helyezhető.
   Saját kétmenetes 68000 assembler (a modell asm válasza is
   fordítható, ORG $30000). A vázak paraméterezett motorok,
   nem szabad kód-generálás — őszintén jelölve a promptban is.
   ================================================================ */
(function () {
  'use strict';

  var ORG = 0x30000;          /* payload betöltési cím (chip RAM) */
  var MAX_PAYLOAD = 0x18000;  /* 96 KB, $30000-$47FFF, bitplane $50000 alatt */
  var ADF_SIZE = 901120;      /* 80 sáv * 2 oldal * 11 szektor * 512 */
  var AMIGA_500_PROFILE = {
    id: 'a500', name: 'Commodore Amiga 500', cpu: '68000', chipset: 'OCS/ECS',
    memoryBytes: 524288, chipRAM: 524288, aga: false, templateCPU: '68000'
  };
  var AMIGA_1200_PROFILE = {
    id: 'a1200', name: 'Commodore Amiga 1200', cpu: '68020', chipset: 'AGA',
    memoryBytes: 2097152, chipRAM: 2097152, aga: true, templateCPU: '68000-compatible'
  };
  function normalizeModel(model) {
    var value = String(model && model.id || model || 'a500').toLowerCase();
    return value === 'a1200' || value === 'amiga1200' || value === '1200' ?
      AMIGA_1200_PROFILE : AMIGA_500_PROFILE;
  }
  function modelFromParams(p) {
    return p && (p.model || p.machine || (p.options && p.options.model));
  }
  function withModel(result, model) {
    var profile = normalizeModel(model);
    result.model = profile.id;
    result.profile = profile.name;
    result.cpu = profile.cpu;
    result.chipset = profile.chipset;
    result.compatibleModels = ['a500', 'a1200'];
    result.proof = { emulator: 'not-run', hardware: 'not-run', nativeAGA: 'not-run' };
    return result;
  }

  function clampInt(v, def, min, max) {
    v = parseInt(v, 10);
    if (isNaN(v)) v = def;
    return Math.max(min, Math.min(max, v));
  }
  function cleanText(v, def, max) {
    var s = String(v == null ? def : v).toUpperCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Z0-9 .,:;!?()+\-*\/]/g, ' ').replace(/\s+/g, ' ').trim();
    return (s || def).slice(0, max || 32);
  }
  function col(v, def) { return clampInt(v, def, 0, 7); }
  /* 0-7 szín -> Amiga RGB444 (fekete,kék,piros,bíbor,zöld,cián,sárga,fehér) */
  var AMICOL = [0x000, 0x26C, 0xF33, 0xF0F, 0x2A4, 0x0CC, 0xFD0, 0xFFF];
  function amiCol(c) { return AMICOL[c & 7]; }
  function hex(v, n) {
    var s = (v >>> 0).toString(16).toUpperCase();
    while (s.length < (n || 4)) s = '0' + s;
    return '$' + s;
  }

  function params(p, defTitle) {
    p = p || {};
    return {
      title: cleanText(p.title, defTitle, 34),
      difficulty: clampInt(p.difficulty, 2, 1, 5),
      speed: clampInt(p.speed, 5, 1, 9),
      time: clampInt(p.time, 120, 20, 600),
      lives: clampInt(p.lives, 3, 1, 9),
      paper: col(p.paper, 1), ink: col(p.ink, 7),
      accent: col(p.accent, 6), wall: col(p.wall, 4),
      autostart: !!p.autostart, /* teszt/bemutató: címképernyő átugrása */
      raw: p
    };
  }
  /* sebesség 1-9 -> lépésenkénti képkocka (nagyobb = gyorsabb) */
  function pace(speed, base) { return Math.max(1, (base || 10) - speed); }

  /* ---------------- opciórendszer (mint C64-en) ---------------- */
  function optObj(p, keys) {
    var o = {};
    keys.forEach(function (k) { if (p && p[k] !== undefined) o[k] = p[k]; });
    if (p && p.options && typeof p.options === 'object')
      keys.forEach(function (k) {
        if (p.options[k] !== undefined) o[k] = p.options[k];
      });
    return o;
  }
  function optOn(v) {
    if (v === undefined || v === null) return false;
    if (typeof v === 'string')
      return !/^(0|false|no|off|nem|)$/i.test(v.trim());
    if (typeof v === 'number') return v !== 0;
    return true;
  }
  function optNum(v, def, min, max) {
    if (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v)))
      return clampInt(v, def, min, max);
    if (v && typeof v === 'object') {
      var n = v.count != null ? v.count : (v.value != null ? v.value : v.n);
      if (n != null) return clampInt(n, def, min, max);
    }
    return def;
  }
  function gfxOpts(p) {
    var o = optObj(p, ['loadingScreen', 'background', 'settings', 'sprites', 'music']);
    var load = null;
    if (optOn(o.loadingScreen)) {
      load = { theme: 'generic', text: '' };
      if (typeof o.loadingScreen === 'string' &&
          !/^(1|true|yes|on|igen)$/i.test(o.loadingScreen))
        load.theme = o.loadingScreen.toLowerCase();
      if (o.loadingScreen && typeof o.loadingScreen === 'object') {
        load.theme = String(o.loadingScreen.theme || 'generic').toLowerCase();
        load.text = cleanText(o.loadingScreen.text, '', 34);
      }
    }
    var bg = null;
    if (optOn(o.background)) {
      bg = typeof o.background === 'string' &&
        !/^(1|true|yes|on|igen)$/i.test(o.background) ?
        o.background.toLowerCase() : 'stars';
      if (['stars', 'checker', 'grid', 'dots'].indexOf(bg) < 0) bg = 'stars';
    }
    return { loading: load, background: bg,
             settings: optOn(o.settings), sprites: optOn(o.sprites),
             music: o.music === undefined ? true : optOn(o.music) };
  }

  /* ---------------- 8x8 font (5x7 glifák, ASCII 32-95) ---------------- */
  var GLYPH = {
    ' ': ['.....','.....','.....','.....','.....','.....','.....'],
    '!': ['..#..','..#..','..#..','..#..','..#..','.....','..#..'],
    '"': ['.#.#.','.#.#.','.....','.....','.....','.....','.....'],
    '#': ['.#.#.','.#.#.','#####','.#.#.','#####','.#.#.','.#.#.'],
    '$': ['..#..','.####','#.#..','.###.','..#.#','####.','..#..'],
    '%': ['##..#','##.#.','...#.','..#..','.#...','.#.##','#..##'],
    "'": ['..#..','..#..','.#...','.....','.....','.....','.....'],
    '(': ['...#.','..#..','.#...','.#...','.#...','..#..','...#.'],
    ')': ['.#...','..#..','...#.','...#.','...#.','..#..','.#...'],
    '*': ['..#..','#.#.#','.###.','#####','.###.','#.#.#','..#..'],
    '+': ['.....','..#..','..#..','#####','..#..','..#..','.....'],
    ',': ['.....','.....','.....','.....','.##..','.##..','.#...'],
    '-': ['.....','.....','.....','#####','.....','.....','.....'],
    '.': ['.....','.....','.....','.....','.....','.##..','.##..'],
    '/': ['....#','...#.','...#.','..#..','.#...','.#...','#....'],
    '0': ['.###.','#..##','#.#.#','##..#','#...#','#...#','.###.'],
    '1': ['..#..','.##..','..#..','..#..','..#..','..#..','#####'],
    '2': ['.###.','#...#','....#','...#.','..#..','.#...','#####'],
    '3': ['#####','...#.','..#..','...#.','....#','#...#','.###.'],
    '4': ['...#.','..##.','.#.#.','#..#.','#####','...#.','...#.'],
    '5': ['#####','#....','####.','....#','....#','#...#','.###.'],
    '6': ['..#..','.#...','#....','####.','#...#','#...#','.###.'],
    '7': ['#####','....#','...#.','..#..','.#...','.#...','.#...'],
    '8': ['.###.','#...#','#...#','.###.','#...#','#...#','.###.'],
    '9': ['.###.','#...#','#...#','.####','....#','...#.','..#..'],
    ':': ['.....','.....','.##..','.##..','.....','.##..','.##..'],
    ';': ['.....','.....','.##..','.##..','.....','.##..','.#...'],
    '<': ['...#.','..#..','.#...','#....','.#...','..#..','...#.'],
    '=': ['.....','.....','#####','.....','#####','.....','.....'],
    '>': ['.#...','..#..','...#.','....#','...#.','..#..','.#...'],
    '?': ['.###.','#...#','....#','...#.','..#..','.....','..#..'],
    '@': ['.###.','#...#','#.###','#.#.#','#.###','#....','.###.'],
    'A': ['.###.','#...#','#...#','#####','#...#','#...#','#...#'],
    'B': ['####.','#...#','#...#','####.','#...#','#...#','####.'],
    'C': ['.###.','#...#','#....','#....','#....','#...#','.###.'],
    'D': ['####.','#...#','#...#','#...#','#...#','#...#','####.'],
    'E': ['#####','#....','#....','####.','#....','#....','#####'],
    'F': ['#####','#....','#....','####.','#....','#....','#....'],
    'G': ['.###.','#...#','#....','#.###','#...#','#...#','.###.'],
    'H': ['#...#','#...#','#...#','#####','#...#','#...#','#...#'],
    'I': ['.###.','..#..','..#..','..#..','..#..','..#..','.###.'],
    'J': ['..###','...#.','...#.','...#.','...#.','#..#.','.##..'],
    'K': ['#...#','#..#.','#.#..','##...','#.#..','#..#.','#...#'],
    'L': ['#....','#....','#....','#....','#....','#....','#####'],
    'M': ['#...#','##.##','#.#.#','#.#.#','#...#','#...#','#...#'],
    'N': ['#...#','##..#','#.#.#','#..##','#...#','#...#','#...#'],
    'O': ['.###.','#...#','#...#','#...#','#...#','#...#','.###.'],
    'P': ['####.','#...#','#...#','####.','#....','#....','#....'],
    'Q': ['.###.','#...#','#...#','#...#','#.#.#','#..#.','.##.#'],
    'R': ['####.','#...#','#...#','####.','#.#..','#..#.','#...#'],
    'S': ['.####','#....','#....','.###.','....#','....#','####.'],
    'T': ['#####','..#..','..#..','..#..','..#..','..#..','..#..'],
    'U': ['#...#','#...#','#...#','#...#','#...#','#...#','.###.'],
    'V': ['#...#','#...#','#...#','#...#','#...#','.#.#.','..#..'],
    'W': ['#...#','#...#','#...#','#.#.#','#.#.#','##.##','#...#'],
    'X': ['#...#','.#.#.','..#..','..#..','..#..','.#.#.','#...#'],
    'Y': ['#...#','#...#','.#.#.','..#..','..#..','..#..','..#..'],
    'Z': ['#####','....#','...#.','..#..','.#...','#....','#####'],
    '[': ['.###.','.#...','.#...','.#...','.#...','.#...','.###.'],
    ']': ['.###.','...#.','...#.','...#.','...#.','...#.','.###.'],
    '^': ['..#..','.#.#.','#...#','.....','.....','.....','.....'],
    '_': ['.....','.....','.....','.....','.....','.....','#####'],
    '&': ['.##..','#..#.','#.#..','.#...','#.#.#','#..#.','.###.'],
    '|': ['..#..','..#..','..#..','..#..','..#..','..#..','..#..']
  };
  function fontBytes() {
    var out = [];
    for (var c = 32; c < 96; c++) {
      var g = GLYPH[String.fromCharCode(c)] || GLYPH['?'];
      out.push(0);
      for (var r = 0; r < 7; r++) {
        var b = 0;
        for (var i = 0; i < 5; i++) if (g[r][i] === '#') b |= (0x10 >> i);
        out.push((b << 2) & 0xFF);
      }
    }
    return out;
  }

  /* ---------------- 68000 assembler (kétmenetes) ----------------
     Támogatott: move/movea/moveq/lea/pea/clr/tst/not/neg/ext/swap,
     add/sub/and/or/eor/cmp (+a/i/q alakok), mulu/muls/divu/divs,
     lsl/lsr/asl/asr/rol/ror, btst/bset/bclr/bchg, bra/bsr/bcc/dbra,
     jmp/jsr/rts/rte/nop/stop, movem.l, dc/ds/even/org/equ.
     Címzés: Dn An (An) (An)+ -(An) d(An) d(An,Xn.w/l) abs.w/l #imm.
     Elágazás mindig szavas eltolással (méret determinisztikus). */
  function asmError(msg, line) {
    throw new Error('68000 assembler hiba' + (line ? ' (' + line + ')' : '') + ': ' + msg);
  }
  function stripComment(s) {
    var q = null;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === ';') return s.slice(0, i);
    }
    return s;
  }
  function splitOps(s) {
    var out = [], depth = 0, q = null, cur = '';
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; cur += c; continue; }
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    if (cur.trim() !== '' || out.length) out.push(cur.trim());
    return out;
  }
  /* kifejezés: szám ($hex %bin dec), 'c', címke, *, + - * / << >> & | ^ ( ) */
  function evalExpr(expr, syms, pc, pass, line) {
    var s = String(expr).trim(), pos = 0;
    function peek() { return s[pos]; }
    function eat(ch) { if (s[pos] === ch) { pos++; return true; } return false; }
    function parseOr() {
      var v = parseAnd();
      while (true) {
        if (eat('|')) v = v | parseAnd();
        else if (eat('^')) v = v ^ parseAnd();
        else return v;
      }
    }
    function parseAnd() {
      var v = parseShift();
      while (eat('&')) v = v & parseShift();
      return v;
    }
    function parseShift() {
      var v = parseAdd();
      while (true) {
        if (s.substr(pos, 2) === '<<') { pos += 2; v = v << parseAdd(); }
        else if (s.substr(pos, 2) === '>>') { pos += 2; v = v >> parseAdd(); }
        else return v;
      }
    }
    function parseAdd() {
      var v = parseMul();
      while (true) {
        if (eat('+')) v = v + parseMul();
        else if (eat('-')) v = v - parseMul();
        else return v;
      }
    }
    function parseMul() {
      var v = parseUnary();
      while (true) {
        if (eat('*')) v = v * parseUnary();
        else if (eat('/')) v = Math.trunc(v / parseUnary());
        else return v;
      }
    }
    function parseUnary() {
      if (eat('-')) return -parseUnary();
      if (eat('+')) return parseUnary();
      if (eat('~')) return ~parseUnary();
      return parseAtom();
    }
    function parseAtom() {
      while (s[pos] === ' ') pos++;
      var rest = s.slice(pos), m;
      if (eat('(')) { var v = parseOr(); if (!eat(')')) asmError('hiányzó ) : ' + expr, line); return v; }
      if ((m = /^\$([0-9a-fA-F]+)/.exec(rest))) { pos += m[0].length; return parseInt(m[1], 16); }
      if ((m = /^%([01]+)/.exec(rest))) { pos += m[0].length; return parseInt(m[1], 2); }
      if ((m = /^'([^'])'/.exec(rest))) { pos += m[0].length; return m[1].charCodeAt(0); }
      if ((m = /^[0-9]+/.exec(rest))) { pos += m[0].length; return parseInt(m[0], 10); }
      if (eat('*')) return pc;
      if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
        pos += m[0].length;
        if (m[0] in syms) return syms[m[0]];
        if (pass === 1) return ORG; /* méret nem függ tőle */
        asmError('ismeretlen címke: ' + m[0], line);
      }
      asmError('rossz kifejezés: ' + expr, line);
    }
    var v = parseOr();
    while (s[pos] === ' ') pos++;
    if (pos < s.length) asmError('rossz kifejezés vége: ' + expr, line);
    return v | 0;
  }

  function parseEA(op, size) {
    op = String(op).trim();
    var low = op.toLowerCase(), m;
    if ((m = /^d([0-7])$/.exec(low))) return { mode: 0, reg: +m[1], ext: [], kind: 'dn' };
    if ((m = /^a([0-7])$/.exec(low))) return { mode: 1, reg: +m[1], ext: [], kind: 'an' };
    if (low === 'sp') return { mode: 1, reg: 7, ext: [], kind: 'an' };
    if (low === 'sr') return { mode: 7, reg: 4, ext: [], kind: 'sr' };
    if (low === 'ccr') return { mode: 7, reg: 4, ext: [], kind: 'ccr' };
    if ((m = /^\(a([0-7])\)\+$/.exec(low))) return { mode: 3, reg: +m[1], ext: [], kind: 'mem' };
    if ((m = /^-\(a([0-7])\)$/.exec(low))) return { mode: 4, reg: +m[1], ext: [], kind: 'mem' };
    if ((m = /^\(a([0-7])\)$/.exec(low))) return { mode: 2, reg: +m[1], ext: [], kind: 'mem' };
    if (low === '(sp)+' ) return { mode: 3, reg: 7, ext: [], kind: 'mem' };
    if (low === '-(sp)') return { mode: 4, reg: 7, ext: [], kind: 'mem' };
    if (low === '(sp)') return { mode: 2, reg: 7, ext: [], kind: 'mem' };
    if (op[0] === '#') return { mode: 7, reg: 4, ext: [{ imm: op.slice(1), size: size }], kind: 'imm' };
    /* d(An) vagy d(An,Xn.sz) */
    if ((m = /^(.*)\((a[0-7]|sp)(?:,([da][0-7]|sp)(?:\.(w|l))?)?\)$/i.exec(op))) {
      var an = m[2].toLowerCase() === 'sp' ? 7 : +m[2][1];
      var disp = m[1].trim() === '' ? '0' : m[1].trim();
      if (!m[3]) return { mode: 5, reg: an, ext: [{ word: disp }], kind: 'mem' };
      var xn = m[3].toLowerCase();
      var xreg = xn === 'sp' ? 15 : (xn[0] === 'a' ? 8 + (+xn[1]) : +xn[1]);
      return { mode: 6, reg: an, kind: 'mem',
               ext: [{ index: xreg, isLong: (m[4] || 'w').toLowerCase() === 'l', disp: disp }] };
    }
    /* abszolút: expr, expr.w, expr.l */
    var force = null;
    if ((m = /^(.*)\.(w|l)$/i.exec(op)) && !/^[da][0-7]$/i.test(m[1])) {
      force = m[2].toLowerCase(); op = m[1];
    }
    if (force === 'w') return { mode: 7, reg: 0, ext: [{ word: op }], kind: 'mem' };
    return { mode: 7, reg: 1, ext: [{ long: op }], kind: 'mem' };
  }
  function eaField(ea) { return (ea.mode << 3) | ea.reg; }
  function eaSize(ea, size) {
    var n = 0;
    ea.ext.forEach(function (e) {
      if (e.imm !== undefined) n += (size === 'l' ? 4 : 2);
      else if (e.long !== undefined) n += 4;
      else n += 2;
    });
    return n;
  }
  function emitEA(words, ea, size, syms, pc, pass, line) {
    ea.ext.forEach(function (e) {
      if (e.imm !== undefined) {
        var v = evalExpr(e.imm, syms, pc, pass, line);
        if (size === 'l') { words.push((v >>> 16) & 0xFFFF, v & 0xFFFF); }
        else words.push(v & 0xFFFF);
      } else if (e.long !== undefined) {
        var v2 = evalExpr(e.long, syms, pc, pass, line);
        words.push((v2 >>> 16) & 0xFFFF, v2 & 0xFFFF);
      } else if (e.index !== undefined) {
        var d = evalExpr(e.disp, syms, pc, pass, line);
        if (pass === 2 && (d < -128 || d > 127)) asmError('indexelt eltolás kívül esik: ' + d, line);
        words.push(((e.index & 15) << 12) | (e.isLong ? 0x800 : 0) | (d & 0xFF));
      } else {
        words.push(evalExpr(e.word, syms, pc, pass, line) & 0xFFFF);
      }
    });
  }

  var COND = { t: 0, f: 1, hi: 2, ls: 3, cc: 4, hs: 4, cs: 5, lo: 5,
               ne: 6, eq: 7, vc: 8, vs: 9, pl: 10, mi: 11, ge: 12,
               lt: 13, gt: 14, le: 15, ra: 1 };
  var SIZE3 = { b: 0, w: 1, l: 2 };

  function encodeInstr(mn, size, ops, syms, pc, pass, line) {
    /* visszaad: {words:[...]} vagy {size:n} 1. menetben is szavakkal
       (címkék helyett ORG), így a méret mindig words.length*2 */
    var words = [];
    function ea(op, sz) { return parseEA(op, sz || size); }
    function pushEA(e, sz) { emitEA(words, e, sz || size, syms, pc, pass, line); }
    var a, b, v;
    if (mn === 'nop') { words.push(0x4E71); return words; }
    if (mn === 'rts') { words.push(0x4E75); return words; }
    if (mn === 'rte') { words.push(0x4E73); return words; }
    if (mn === 'reset') { words.push(0x4E70); return words; }
    if (mn === 'stop') {
      words.push(0x4E72, evalExpr(ops[0].replace(/^#/, ''), syms, pc, pass, line) & 0xFFFF);
      return words;
    }
    if (mn === 'bra' || mn === 'bsr' || (mn[0] === 'b' && COND[mn.slice(1)] !== undefined && ops.length === 1)) {
      var cond = mn === 'bra' ? 0 : mn === 'bsr' ? 1 : COND[mn.slice(1)];
      var target = evalExpr(ops[0], syms, pc, pass, line);
      var disp = target - (pc + 2);
      if (pass === 2 && (disp < -32768 || disp > 32767)) asmError('elágazás túl messze: ' + ops[0], line);
      words.push(0x6000 | (cond << 8), disp & 0xFFFF);
      return words;
    }
    if (/^db/.test(mn)) {
      var c2 = mn === 'dbra' || mn === 'dbf' ? 1 : COND[mn.slice(2)];
      if (c2 === undefined) asmError('ismeretlen utasítás: ' + mn, line);
      a = ea(ops[0]);
      var t2 = evalExpr(ops[1], syms, pc, pass, line);
      words.push(0x50C8 | (c2 << 8) | a.reg, (t2 - (pc + 2)) & 0xFFFF);
      return words;
    }
    if (mn === 'moveq') {
      b = ea(ops[1]);
      v = evalExpr(ops[0].replace(/^#/, ''), syms, pc, pass, line);
      if (pass === 2 && (v < -128 || v > 255)) asmError('moveq érték kívül esik: ' + v, line);
      words.push(0x7000 | (b.reg << 9) | (v & 0xFF));
      return words;
    }
    if (mn === 'move' || mn === 'movea') {
      a = ea(ops[0]); b = ea(ops[1]);
      if (b.kind === 'sr' || b.kind === 'ccr') {
        words.push(b.kind === 'sr' ? 0x46C0 | eaField(a) : 0x44C0 | eaField(a));
        pushEA(a, 'w'); return words;
      }
      if (a.kind === 'sr' || a.kind === 'ccr') {
        words.push(a.kind === 'sr' ? 0x40C0 | eaField(b) : 0x42C0 | eaField(b));
        pushEA(b, 'w'); return words;
      }
      var ms = size === 'b' ? 1 : size === 'w' ? 3 : 2;
      words.push((ms << 12) | (b.reg << 9) | (b.mode << 6) | eaField(a));
      pushEA(a); pushEA(b);
      return words;
    }
    if (mn === 'lea') {
      a = ea(ops[0]); b = ea(ops[1]);
      words.push(0x41C0 | (b.reg << 9) | eaField(a)); pushEA(a); return words;
    }
    if (mn === 'pea') {
      a = ea(ops[0]); words.push(0x4840 | eaField(a)); pushEA(a); return words;
    }
    if (mn === 'jmp' || mn === 'jsr') {
      a = ea(ops[0]);
      words.push((mn === 'jmp' ? 0x4EC0 : 0x4E80) | eaField(a)); pushEA(a); return words;
    }
    if (mn === 'clr' || mn === 'tst' || mn === 'not' || mn === 'neg') {
      a = ea(ops[0]);
      var base = { clr: 0x4200, neg: 0x4400, not: 0x4600, tst: 0x4A00 }[mn];
      words.push(base | (SIZE3[size] << 6) | eaField(a)); pushEA(a); return words;
    }
    if (mn === 'swap' || mn === 'ext') {
      a = ea(ops[0]);
      words.push(mn === 'swap' ? 0x4840 | a.reg
        : (size === 'l' ? 0x48C0 : 0x4880) | a.reg);
      return words;
    }
    if (mn === 'movem') {
      var listOp = null, memOp = null, dir = 0;
      if (/^[da][0-7](-[da][0-7])?(\/[da][0-7](-[da][0-7])?)*$/i.test(ops[0])) {
        listOp = ops[0]; memOp = ops[1]; dir = 0;
      } else { memOp = ops[0]; listOp = ops[1]; dir = 1; }
      a = ea(memOp);
      var mask = 0;
      listOp.split('/').forEach(function (part) {
        var mm = /^([da])([0-7])(?:-([da])([0-7]))?$/i.exec(part.trim());
        if (!mm) asmError('rossz movem regiszterlista: ' + part, line);
        var from = (mm[1].toLowerCase() === 'a' ? 8 : 0) + (+mm[2]);
        var to = mm[3] ? (mm[3].toLowerCase() === 'a' ? 8 : 0) + (+mm[4]) : from;
        for (var r = from; r <= to; r++) mask |= (1 << r);
      });
      if (a.mode === 4) { /* -(An): fordított bitrend */
        var rev = 0;
        for (var i = 0; i < 16; i++) if (mask & (1 << i)) rev |= (1 << (15 - i));
        mask = rev;
      }
      words.push(0x4880 | (dir << 10) | ((size === 'l' ? 1 : 0) << 6) | eaField(a), mask);
      pushEA(a); return words;
    }
    if (mn === 'addq' || mn === 'subq') {
      v = evalExpr(ops[0].replace(/^#/, ''), syms, pc, pass, line);
      if (pass === 2 && (v < 1 || v > 8)) asmError('addq/subq érték 1-8: ' + v, line);
      b = ea(ops[1]);
      words.push(0x5000 | ((v & 7) << 9) | (mn === 'subq' ? 0x100 : 0) |
                 (SIZE3[size] << 6) | eaField(b));
      pushEA(b); return words;
    }
    var IMMOP = { ori: 0x0000, andi: 0x0200, subi: 0x0400, addi: 0x0600,
                  eori: 0x0A00, cmpi: 0x0C00 };
    if (IMMOP[mn] !== undefined) {
      b = ea(ops[1]);
      words.push(IMMOP[mn] | (SIZE3[size] << 6) | eaField(b));
      pushEA(ea(ops[0])); pushEA(b); return words;
    }
    var ALU = { or: 0x8000, sub: 0x9000, cmp: 0xB000, eor: 0xB000,
                and: 0xC000, add: 0xD000 };
    if (ALU[mn] !== undefined) {
      a = ea(ops[0]); b = ea(ops[1]);
      if (mn === 'eor') { /* eor Dn,ea (ea=Dn is ervenyes) */
        if (a.kind !== 'dn') asmError('eor alak: eor Dn,ea', line);
        words.push(ALU[mn] | (a.reg << 9) | 0x100 | (SIZE3[size] << 6) | eaField(b));
        pushEA(b);
      } else if (b.kind === 'dn') { /* ea op Dn -> Dn (Dn,Dn is ez, kulonben ADDX lenne) */
        words.push(ALU[mn] | (b.reg << 9) | (SIZE3[size] << 6) | eaField(a));
        pushEA(a);
      } else if (a.kind === 'dn') { /* Dn op ea -> ea (memoria cel) */
        if (mn === 'cmp') asmError('cmp alak: cmp ea,Dn', line);
        words.push(ALU[mn] | (a.reg << 9) | 0x100 | (SIZE3[size] << 6) | eaField(b));
        pushEA(b);
      } else asmError(mn + ': egyik operandus Dn kell legyen', line);
      return words;
    }
    if (mn === 'adda' || mn === 'suba' || mn === 'cmpa') {
      a = ea(ops[0]); b = ea(ops[1]);
      var opb = mn === 'adda' ? 0xD000 : mn === 'suba' ? 0x9000 : 0xB000;
      words.push(opb | (b.reg << 9) | (size === 'l' ? 0x1C0 : 0xC0) | eaField(a));
      pushEA(a); return words;
    }
    if (mn === 'mulu' || mn === 'muls' || mn === 'divu' || mn === 'divs') {
      a = ea(ops[0], 'w'); b = ea(ops[1]);
      var mb = mn === 'mulu' ? 0xC0C0 : mn === 'muls' ? 0xC1C0 :
               mn === 'divu' ? 0x80C0 : 0x81C0;
      words.push(mb | (b.reg << 9) | eaField(a)); pushEA(a, 'w'); return words;
    }
    var SHIFT = { as: 0, ls: 1, rox: 2, ro: 3 };
    if (/^(as|ls|ro)[lr]$/.test(mn)) {
      var type = SHIFT[mn.slice(0, 2)], dirn = mn[2] === 'l' ? 1 : 0;
      if (ops.length === 1) { /* memória, szavas */
        a = ea(ops[0], 'w');
        words.push(0xE0C0 | (dirn << 8) | (type << 9) | eaField(a));
        pushEA(a, 'w'); return words;
      }
      b = ea(ops[1]);
      if (ops[0][0] === '#') {
        v = evalExpr(ops[0].slice(1), syms, pc, pass, line);
        words.push(0xE000 | ((v & 7) << 9) | (dirn << 8) | (type << 3) |
                   (SIZE3[size] << 6) | b.reg);
      } else {
        a = ea(ops[0]);
        words.push(0xE020 | (a.reg << 9) | (dirn << 8) | (type << 3) |
                   (SIZE3[size] << 6) | b.reg);
      }
      return words;
    }
    var BITOP = { btst: 0, bchg: 1, bclr: 2, bset: 3 };
    if (BITOP[mn] !== undefined) {
      b = ea(ops[1]);
      if (ops[0][0] === '#') {
        words.push(0x0800 | (BITOP[mn] << 6) | eaField(b),
                   evalExpr(ops[0].slice(1), syms, pc, pass, line) & 0xFFFF);
      } else {
        a = ea(ops[0]);
        words.push(0x0100 | (a.reg << 9) | (BITOP[mn] << 6) | eaField(b));
      }
      pushEA(b); return words;
    }
    asmError('ismeretlen utasítás: ' + mn, line);
  }

  function assemble68k(source, org) {
    org = org == null ? ORG : org;
    var lines = String(source).split('\n');
    var syms = {};
    var items = [];
    lines.forEach(function (raw, idx) {
      var lineNo = idx + 1;
      var s = stripComment(raw).replace(/\t/g, ' ').trim();
      if (!s) return;
      var m;
      if ((m = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(s))) {
        items.push({ label: m[1], line: lineNo });
        s = m[2].trim();
        if (!s) return;
      } else if ((m = /^([A-Za-z_][A-Za-z0-9_]*)\s+(equ|=)\s+(.+)$/i.exec(s))) {
        items.push({ equ: m[1], expr: m[3], line: lineNo });
        return;
      } else if ((m = /^([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/.exec(s)) &&
                 !/^(dc|ds|org|even|end|move|movea|moveq|lea|pea|bra|bsr|b[a-z]{2}|jmp|jsr|rts|rte|nop|clr|tst|not|neg|add|adda|addi|addq|sub|suba|subi|subq|and|andi|or|ori|eor|eori|cmp|cmpa|cmpi|mulu|muls|divu|divs|lsl|lsr|asl|asr|rol|ror|btst|bset|bclr|bchg|dbra|db[a-z]{2}|movem|swap|ext|stop|reset)(\.|\s|$)/i.test(s)) {
        /* címke kettőspont nélkül, ha utána utasítás áll */
        if (/^(dc|ds|move|movea|moveq|lea|pea|bra|bsr|b[a-z]{2}|jmp|jsr|rts|rte|nop|clr|tst|not|neg|add|adda|addi|addq|sub|suba|subi|subq|and|andi|or|ori|eor|eori|cmp|cmpa|cmpi|mulu|muls|divu|divs|lsl|lsr|asl|asr|rol|ror|btst|bset|bclr|bchg|dbra|db[a-z]{2}|movem|swap|ext|stop|reset)(\.|\s|$)/i.test(m[2])) {
          items.push({ label: m[1], line: lineNo });
          s = m[2].trim();
        }
      }
      items.push({ text: s, line: lineNo });
    });

    function runPass(pass, emit) {
      var pc = org;
      var bytes = emit ? [] : null;
      function put(b) { if (emit) bytes.push(b & 0xFF); pc++; }
      function putWord(w) { put((w >> 8) & 0xFF); put(w & 0xFF); }
      items.forEach(function (it) {
        if (it.label) {
          if (pass === 1) {
            if (it.label in syms) asmError('dupla címke: ' + it.label, it.line);
            syms[it.label] = pc;
          }
          return;
        }
        if (it.equ) {
          if (pass === 1) syms[it.equ] = evalExpr(it.expr, syms, pc, 1, it.line);
          return;
        }
        var s = it.text, m;
        if ((m = /^org\s+(.+)$/i.exec(s))) {
          var np = evalExpr(m[1], syms, pc, pass, it.line);
          if (np < pc) asmError('org visszafelé nem mehet', it.line);
          while (pc < np) put(0);
          return;
        }
        if (/^even$/i.test(s)) { if (pc & 1) put(0); return; }
        if (/^end\b/i.test(s)) return;
        if ((m = /^dc\.(b|w|l)\s+(.+)$/i.exec(s))) {
          var sz = m[1].toLowerCase(), ops = splitOps(m[2]);
          ops.forEach(function (op) {
            if (sz === 'b' && /^".*"$/.test(op)) {
              var str = op.slice(1, -1);
              for (var i = 0; i < str.length; i++) put(str.charCodeAt(i));
            } else {
              var v = evalExpr(op, syms, pc, pass, it.line);
              if (sz === 'b') put(v);
              else if (sz === 'w') { if (pc & 1) asmError('dc.w páratlan címen', it.line); putWord(v); }
              else { if (pc & 1) asmError('dc.l páratlan címen', it.line); putWord((v >>> 16) & 0xFFFF); putWord(v); }
            }
          });
          return;
        }
        if ((m = /^ds\.(b|w|l)\s+(.+)$/i.exec(s))) {
          var n = evalExpr(m[2], syms, pc, pass, it.line);
          var unit = m[1].toLowerCase() === 'b' ? 1 : m[1].toLowerCase() === 'w' ? 2 : 4;
          for (var i = 0; i < n * unit; i++) put(0);
          return;
        }
        if ((m = /^([a-z]+)(?:\.([bwl]))?(?:\s+(.+))?$/i.exec(s))) {
          var mn = m[1].toLowerCase();
          var size = (m[2] || (mn === 'movea' || mn === 'lea' || mn === 'jmp' || mn === 'jsr' ? 'l' : 'w')).toLowerCase();
          if (mn === 'move' && m[2] === undefined) size = 'w';
          var ops = m[3] ? splitOps(m[3]) : [];
          if (pc & 1) asmError('utasítás páratlan címen', it.line);
          var words = encodeInstr(mn, size, ops, syms, pc, pass, it.line + ': ' + s);
          words.forEach(putWord);
          return;
        }
        asmError('nem értelmezhető sor: ' + s, it.line);
      });
      return { bytes: bytes, end: pc };
    }
    runPass(1, false);
    var r = runPass(2, true);
    return { bytes: new Uint8Array(r.bytes), org: org, size: r.bytes.length,
             symbols: syms };
  }

  /* ---------------- bootblock ADF ---------------- */
  function bootChecksum(adf) {
    var sum = 0;
    for (var i = 0; i < 1024; i += 4) {
      var v = ((adf[i] << 24) | (adf[i + 1] << 16) | (adf[i + 2] << 8) | adf[i + 3]) >>> 0;
      sum += v;
      if (sum > 0xFFFFFFFF) sum -= 0xFFFFFFFF; /* veg-atvitel: wrap + 1 */
    }
    return sum >>> 0;
  }
  function makeAdf(payload) {
    if (payload.length > MAX_PAYLOAD)
      throw new Error('Amiga payload túl nagy: ' + payload.length + ' bájt (max ' + MAX_PAYLOAD + ')');
    var sectors = Math.ceil(payload.length / 512);
    var bootSrc = [
      'start:  move.l a1,a5',
      '        move.w #2,28(a5)',              /* TD_READ */
      '        move.l #' + (sectors * 512) + ',36(a5)',
      '        move.l #' + hex(ORG, 6) + ',40(a5)',
      '        move.l #1024,44(a5)',           /* offset: 2. szektor */
      '        move.l a5,a1',
      '        jsr -456(a6)',                  /* exec DoIO */
      '        move.w #9,28(a5)',              /* TD_MOTOR ki */
      '        clr.l 36(a5)',
      '        move.l a5,a1',
      '        jsr -456(a6)',
      '        jmp ' + hex(ORG, 6)
    ].join('\n');
    var boot = assemble68k(bootSrc, 0);
    var adf = new Uint8Array(ADF_SIZE);
    adf[0] = 0x44; adf[1] = 0x4F; adf[2] = 0x53; adf[3] = 0x00; /* DOS\0 */
    adf[11] = 0x70; adf[10] = 0x03; /* gyökérblokk mutató: 880 = $370 */
    adf.set(boot.bytes, 12);
    adf.set(payload, 1024);
    var sum = bootChecksum(adf);
    var chk = (~sum) >>> 0; /* egyes komplemens: osszeg utana $FFFFFFFF */
    adf[4] = (chk >>> 24) & 0xFF; adf[5] = (chk >>> 16) & 0xFF;
    adf[6] = (chk >>> 8) & 0xFF; adf[7] = chk & 0xFF;
    return adf;
  }
  function asmToAdf(source, model) {
    var r = assemble68k(source, ORG);
    return withModel({ adf: makeAdf(r.bytes), size: ADF_SIZE, mcSize: r.size,
             kind: 'asm', bytes: null }, model);
  }

  /* ---------------- közös 68000 motor ----------------
     Regiszter-szerződés: a motor rutinjai d0-d7/a0-a2-t felülírhatják,
     a3-a6 megmarad. A vázak állapotot memóriaváltozókban tartanak.
     Bemenet bitek: 1 fel, 2 le, 4 bal, 8 jobb, 16 tűz, 32 ESC, 64 RETURN.
     Színindexek: 0 papír, 1 tinta, 2 kiemelés, 3 fal. */
  function spriteWords() {
    /* 16x16 űrhajó, 2 sík; vezérlőszavak: VSTART=$5A,HSTART/2=$50,
       VSTOP=$6A (címképernyő közepén, sprites opció) */
    var rows = [
      '.......##.......', '.......##.......', '......####......',
      '......####......', '.....######.....', '.....#....#.....',
      '....##....##....', '....##....##....', '...###....###...',
      '..####....####..', '..##.######.##..', '.##############.',
      '.##..######..##.', '##....####....##', '#......##......#',
      '.......##.......'
    ];
    var out = [0x5A50, 0x6A00];
    rows.forEach(function (r) {
      var a = 0, b = 0;
      for (var i = 0; i < 16; i++) if (r[i] === '#') { a |= (0x8000 >> i); if (i % 2 === 0) b |= (0x8000 >> i); }
      out.push(a, b);
    });
    out.push(0, 0);
    return out;
  }
  function shade(rgb, num, den) {
    function ch(v) { return Math.round(v * num / den); }
    return (ch((rgb >> 8) & 15) << 8) | (ch((rgb >> 4) & 15) << 4) |
           ch(rgb & 15);
  }
  function copperList(P, gfx, loading) {
    var L = [];
    function w(a, b) { L.push('        dc.w ' + hex(a) + ',' + hex(b)); }
    w(0x008E, 0x2C81); w(0x0090, 0x2CC1);   /* DIWSTRT/STOP PAL 320x256 */
    w(0x0092, 0x0038); w(0x0094, 0x00D0);   /* DDFSTRT/STOP */
    w(0x0100, 0x4200);                      /* BPLCON0: 4 sik + COLOR */
    w(0x0102, 0x0000); w(0x0104, 0x0024);   /* BPLCON1/2 (scroll split felulirja) */
    w(0x0108, 0x0000); w(0x010A, 0x0000);   /* BPL1MOD/BPL2MOD */
    for (var pl = 0; pl < 4; pl++) {        /* BPL1-4PT $50000+pl*$2800 */
      var addr = 0x50000 + pl * 0x2800;
      w(0x00E0 + pl * 4, addr >> 16); w(0x00E2 + pl * 4, addr & 0xFFFF);
    }
    L.push('        dc.w $0120,sprite_data>>16');
    L.push('        dc.w $0122,sprite_data&$FFFF');
    for (var s2 = 1; s2 < 8; s2++) {
      L.push('        dc.w ' + hex(0x0120 + s2 * 4) + ',null_sprite>>16');
      L.push('        dc.w ' + hex(0x0122 + s2 * 4) + ',null_sprite&$FFFF');
    }
    /* 16 szinu paletta: 0 paper 1 ink 2 accent 3 wall, 4-15 fix */
    var pal = [amiCol(P.paper), amiCol(P.ink), amiCol(P.accent),
      amiCol(P.wall), 0xE33, 0x2A4, 0x26C, 0xFD0, 0xF80, 0xC3C,
      0x3CC, 0xF9C, 0x8D3, 0x963, 0xFFF, 0x334];
    pal.forEach(function (c, i) { w(0x0180 + i * 2, c); });
    w(0x01A2, amiCol(P.accent)); w(0x01A4, amiCol(P.ink)); w(0x01A6, amiCol(P.wall));
    if (loading) {
      var cols = [0xF00, 0xF80, 0xFF0, 0x0F0, 0x0FF, 0x00F, 0xF0F, 0xFFF];
      for (var i = 0; i < 8; i++) {
        w(0x2C01 + i * 0x1800, 0xFFFE);     /* WAIT raszter */
        w(0x0180, cols[i]);
      }
      w(0xE001, 0xFFFE); w(0x0180, amiCol(P.paper));
    } else {
      /* HUD (2 sor) alatt finom scroll; erteket scroll_set irja */
      w(0x3C01, 0xFFFE);
      L.push('        dc.w $0102');
      L.push('copper_scroll_val: dc.w $0000');
      /* hatter-gradiens a paper szinbol, 8 soronkent (copper):
         sotet fent -> vilagos lent, sima eg/hatter atmenet */
      for (var g = 0; g < 26; g++) {
        var vp = 0x44 + g * 8;
        if (vp > 0xFF) {
          if (g === 24) { w(0xFF01, 0xFFFE); }
          vp = vp - 0x100;
        }
        w((vp << 8) | 1, 0xFFFE);
        w(0x0180, shade(amiCol(P.paper), 3 + g, 34));
      }
      w(0x1C01, 0xFFFE);                    /* also status-sav (y=240) */
      w(0x0102, 0x0000);                    /* scroll ki */
      w(0x0180, shade(amiCol(P.wall), 1, 3));
    }
    w(0xFFFF, 0xFFFE);
    return L;
  }

  function engineAsm(P, gfx, instructions) {
    var L = [];
    function a(s) { L.push(s); }
    a('; RETROHUB RHAMIGAGEN kozos motor, ORG $30000 (bootblock ADF)');
    a('        org ' + hex(ORG, 6));
    a('start:  move.w #$7FFF,$DFF09A');      /* INTENA: minden megszakitas ki */
    a('        move.w #$7FFF,$DFF096');      /* DMACON: DMA ki */
    a('        lea copper_main,a0');
    a('        move.l a0,$DFF080');          /* COP1LC */
    a('        move.w #$0000,$DFF088');      /* COPJMP1 strobe */
    a('        move.w #$83E0,$DFF096'); /* DMAEN+BPLEN+COPEN+BLTEN+SPREN */
    a('        jsr cls');
    a('        jsr music_init');
    a('        jsr loading_screen');
    a('main_loop:');
    a('        clr.l score');
    a('        move.w #' + P.lives + ',lives');
    a('        move.w #' + P.time + ',time_left');
    a('        move.w #' + P.speed + ',speed_var');
    a('        move.w #' + P.difficulty + ',diff_var');
    a('        move.w #1,timer_on');
    a('        move.w #0,end_win');
    a('        jsr title_screen');
    a('        jsr sprite_hide');
    a('        moveq #0,d0');
    a('        jsr scroll_set');
    a('        jsr poll_kbd');       /* kezdeti billentyuzet-bajt uritese */
    a('        jsr clear_keys');
    a('        jsr game_start');
    a('        cmpi.w #2,d0');
    a('        beq main_loop');
    a('        move.w d0,end_win');
    a('        jsr end_screen');
    a('        bra main_loop');

    /* --- kepernyo --- */
    a('cls:    lea $50000,a0');
    a('        move.w #10239,d0');   /* 4 sik x 10240 bajt */
    a('cls_l:  clr.l (a0)+');
    a('        dbra d0,cls_l');
    a('        rts');
    a('put_char:'); /* d0 karakter d1 x d2 y d3 fg d4 bg */
    a('        lea font_data,a0');
    a('        subi.w #32,d0');
    a('        andi.w #$3F,d0');
    a('        lsl.w #3,d0');
    a('        adda.w d0,a0');
    a('        move.w d2,d5');
    a('        mulu #320,d5');
    a('        add.w d1,d5');
    a('        lea $50000,a1');
    a('        adda.w d5,a1');
    a('        lea $52800,a2');
    a('        adda.w d5,a2');
    a('        move.w #0,pc_row');
    a('pc_l:   move.b (a0)+,d6');
    for (var pli = 0; pli < 4; pli++) {
      var pa = pli === 0 ? 'a1' : pli === 1 ? 'a2' : 'a3';
      if (pli === 2) {
        a('        lea $55000,a3');
        a('        move.w d2,d5');
        a('        mulu #320,d5');
        a('        add.w d1,d5');
        a('        move.w pc_row,d7');
        a('        mulu #40,d7');
        a('        add.w d7,d5');
        a('        adda.w d5,a3');
      }
      if (pli === 3) {
        a('        lea $57800,a3');
        a('        move.w d2,d5');
        a('        mulu #320,d5');
        a('        add.w d1,d5');
        a('        move.w pc_row,d7');
        a('        mulu #40,d7');
        a('        add.w d7,d5');
        a('        adda.w d5,a3');
      }
      /* a3 minden sorban ujraszamolva: egyszerubb es biztos */
      a('        moveq #0,d7');
      a('        btst #' + pli + ',d3');
      a('        beq pc_s' + pli);
      a('        or.b d6,d7');
      a('pc_s' + pli + ': btst #' + pli + ',d4');
      a('        beq pc_t' + pli);
      a('        move.b d6,d0');
      a('        not.b d0');
      a('        or.b d0,d7');
      a('pc_t' + pli + ': move.b d7,(' + pa + ')');
      if (pli < 2) a('        adda.w #40,' + pa);
    }
    a('        addq.w #1,pc_row');
    a('        move.w pc_row,d5');
    a('        cmpi.w #8,d5');
    a('        blt pc_l');
    a('        rts');
    a('print_str:'); /* a0 szoveg, tx/ty/tfg/tbg valtozok */
    a('ps_l:   move.b (a0)+,d0');
    a('        beq ps_done');
    a('        cmpi.b #10,d0');
    a('        beq ps_nl');
    a('        move.l a0,-(sp)');
    a('        move.w tx,d1');
    a('        move.w ty,d2');
    a('        move.w tfg,d3');
    a('        move.w tbg,d4');
    a('        jsr put_char');
    a('        move.l (sp)+,a0');
    a('        addq.w #1,tx');
    a('        bra ps_l');
    a('ps_nl:  move.w #0,tx');
    a('        addq.w #1,ty');
    a('        bra ps_l');
    a('ps_done: rts');
    a('print_at:'); /* a0 szoveg d1 x d2 y d3 fg */
    a('        move.w d1,tx');
    a('        move.w d2,ty');
    a('        move.w d3,tfg');
    a('        move.w #0,tbg');
    a('        bra print_str');
    a('print_center:'); /* a0 szoveg d2 y d3 fg */
    a('        move.w d2,ty');
    a('        move.w d3,tfg');
    a('        move.w #0,tbg');
    a('        move.l a0,a1');
    a('        moveq #0,d0');
    a('pce_l:  tst.b (a1)+');
    a('        beq pce_d');
    a('        addq.w #1,d0');
    a('        bra pce_l');
    a('pce_d:  move.w #40,d1');
    a('        sub.w d0,d1');
    a('        lsr.w #1,d1');
    a('        move.w d1,tx');
    a('        bra print_str');
    a('print_num:'); /* d0 ertek, tx/ty/tfg helyen */
    a('        lea num_buf+8,a1');
    a('        clr.b (a1)');
    a('        tst.l d0');
    a('        bne pn_l');
    a('        move.b #48,-(a1)');
    a('        bra pn_p');
    a('pn_l:   tst.l d0');
    a('        beq pn_p');
    a('        move.l d0,d1');
    a('        divu #10,d1');
    a('        move.w d1,d2');
    a('        swap d1');
    a('        addi.w #48,d1');
    a('        move.b d1,-(a1)');
    a('        andi.l #$FFFF,d2');
    a('        move.l d2,d0');
    a('        bra pn_l');
    a('pn_p:   move.l a1,a0');
    a('        bra print_str');
    a('hud_draw:');
    a('        lea s_score,a0');
    a('        moveq #1,d1');
    a('        moveq #0,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.l score,d0');
    a('        jsr print_num');
    a('        lea s_lives,a0');
    a('        move.w #16,d1');
    a('        moveq #0,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w lives,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        tst.w timer_on');
    a('        beq hud_d');
    a('        lea s_time,a0');
    a('        move.w #28,d1');
    a('        moveq #0,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w time_left,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('hud_d:  rts');
    a('draw_border:'); /* d0 x d1 y d2 w d3 h, # fal szinnel */
    a('        move.w d0,bx');
    a('        move.w d1,by');
    a('        move.w d2,bw');
    a('        move.w d3,bh');
    a('        move.w bx,db_i');
    a('db_top: move.b #35,d0');
    a('        move.w db_i,d1');
    a('        move.w by,d2');
    a('        moveq #3,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,db_i');
    a('        move.w bx,d0');
    a('        add.w bw,d0');
    a('        cmp.w db_i,d0');
    a('        bgt db_top');
    a('        move.w bx,db_i');
    a('db_bot: move.b #35,d0');
    a('        move.w db_i,d1');
    a('        move.w by,d2');
    a('        add.w bh,d2');
    a('        subq.w #1,d2');
    a('        moveq #3,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,db_i');
    a('        move.w bx,d0');
    a('        add.w bw,d0');
    a('        cmp.w db_i,d0');
    a('        bgt db_bot');
    a('        move.w by,db_i');
    a('db_side: move.b #35,d0');
    a('        move.w bx,d1');
    a('        move.w db_i,d2');
    a('        moveq #3,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        move.b #35,d0');
    a('        move.w bx,d1');
    a('        add.w bw,d1');
    a('        subq.w #1,d1');
    a('        move.w db_i,d2');
    a('        moveq #3,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,db_i');
    a('        move.w by,d0');
    a('        add.w bh,d0');
    a('        cmp.w db_i,d0');
    a('        bgt db_side');
    a('        rts');
    a('bg_draw:'); /* bg_mode: 0 nincs 1 stars 2 checker 3 grid 4 dots */
    a('        tst.w bg_mode');
    a('        beq bg_done');
    a('        move.w #2,bg_y');
    a('bg_yl:  move.w #0,bg_x');
    a('bg_xl:  move.w bg_x,d0');
    a('        move.w bg_y,d1');
    a('        cmpi.w #1,bg_mode');
    a('        beq bg_star');
    a('        cmpi.w #2,bg_mode');
    a('        beq bg_chk');
    a('        cmpi.w #3,bg_mode');
    a('        beq bg_grid');
    a('        andi.w #3,d0');
    a('        bne bg_next');
    a('        andi.w #3,d1');
    a('        bne bg_next');
    a('        move.b #46,d0');
    a('        bra bg_put');
    a('bg_star: move.w bg_x,d0');
    a('        mulu #7,d0');
    a('        move.w bg_y,d1');
    a('        mulu #13,d1');
    a('        add.w d1,d0');
    a('        andi.w #31,d0');
    a('        bne bg_next');
    a('        move.b #42,d0');
    a('        bra bg_put');
    a('bg_chk: move.w bg_x,d0');
    a('        add.w bg_y,d0');
    a('        andi.w #1,d0');
    a('        beq bg_next');
    a('        move.b #46,d0');
    a('        bra bg_put');
    a('bg_grid: move.w bg_x,d0');
    a('        andi.w #7,d0');
    a('        beq bg_gv');
    a('        move.w bg_y,d0');
    a('        andi.w #7,d0');
    a('        bne bg_next');
    a('        move.b #45,d0');
    a('        bra bg_put');
    a('bg_gv:  move.b #58,d0');
    a('bg_put: move.w bg_x,d1');
    a('        move.w bg_y,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('bg_next: addq.w #1,bg_x');
    a('        cmpi.w #40,bg_x');
    a('        blt bg_xl');
    a('        addq.w #1,bg_y');
    a('        cmpi.w #31,bg_y');
    a('        blt bg_yl');
    a('bg_done: rts');

    /* --- idozites / veletlen --- */
    a('wait_vbl:');
    a('wv_l:   move.b $DFF006,d0');
    a('        cmpi.b #$F0,d0');
    a('        bne wv_l');
    a('wv_l2:  move.b $DFF006,d0');
    a('        cmpi.b #$F0,d0');
    a('        beq wv_l2');
    a('        jsr music_tick');
    a('        rts');
    a('delay_frames:'); /* d0 kepkocka (wait_vbl d0-t felulirja!) */
    a('        move.w d0,df_cnt');
    a('df_l:   tst.w df_cnt');
    a('        beq df_d');
    a('        jsr wait_vbl');
    a('        subq.w #1,df_cnt');
    a('        bra df_l');
    a('df_d:   rts');
    a('tick_timer:'); /* minden kepkockaban hivni; d0=1 ha lejart az ido */
    a('        moveq #0,d0');
    a('        tst.w timer_on');
    a('        beq tt_d');
    a('        addq.w #1,frame_cnt');
    a('        cmpi.w #50,frame_cnt');
    a('        blt tt_d');
    a('        move.w #0,frame_cnt');
    a('        tst.w time_left');
    a('        beq tt_exp');
    a('        subq.w #1,time_left');
    a('        tst.w time_left');
    a('        bne tt_d');
    a('tt_exp: moveq #1,d0');
    a('tt_d:   rts');
    a('random:'); /* d0 max -> d0 [0,max) xorshift16 */
    a('        move.w d0,d2');
    a('        move.w seed,d1');
    a('        bne rnd_a');
    a('        move.w $DFF006,d1');
    a('        or.w #$ACE1,d1');
    a('rnd_a:  move.w d1,d0');
    a('        lsl.w #7,d0');
    a('        eor.w d0,d1');
    a('        move.w d1,d0');
    a('        lsr.w #9,d0');
    a('        eor.w d0,d1');
    a('        move.w d1,d0');
    a('        lsl.w #8,d0');
    a('        eor.w d0,d1');
    a('        move.w d1,seed');
    a('        andi.l #$FFFF,d1');
    a('        divu d2,d1');
    a('        swap d1');
    a('        move.w d1,d0');
    a('        andi.l #$FFFF,d0');
    a('        rts');

    /* --- hang (Paula 0. csatorna) --- */
    a('beep:'); /* d0 Hz, d1 kepkocka */
    a('        tst.w sound_on');
    a('        beq bp_d');
    a('        move.w d1,bp_frames');
    a('        andi.l #$FFFF,d0');
    a('        lsl.l #5,d0');
    a('        move.l #3546895,d2');
    a('        divu d0,d2');
    a('        lea sample_data,a0');
    a('        move.l a0,$DFF0A0');
    a('        move.w #16,$DFF0A4');
    a('        move.w d2,$DFF0A6');
    a('        move.w #48,$DFF0A8');
    a('        move.w #$8001,$DFF096');
    a('        move.w bp_frames,d0');
    a('        jsr delay_frames');
    a('        move.w #$0001,$DFF096');
    a('bp_d:   rts');
    a('sfx_hit: move.w #880,d0');
    a('        moveq #2,d1');
    a('        bra beep');
    a('sfx_bad: move.w #160,d0');
    a('        moveq #8,d1');
    a('        bra beep');
    a('sfx_win: move.w #523,d0');
    a('        moveq #6,d1');
    a('        jsr beep');
    a('        move.w #659,d0');
    a('        moveq #6,d1');
    a('        jsr beep');
    a('        move.w #784,d0');
    a('        moveq #6,d1');
    a('        jsr beep');
    a('        move.w #1046,d0');
    a('        moveq #14,d1');
    a('        bra beep');

    /* --- Paula zene: 1 dallam, 2 basszus, 3 arp (0 = effekt) --- */
    a('music_init:');
    a('        tst.w music_on');
    a('        beq mi_d');
    a('        lea sample_data,a0');
    a('        move.l a0,$DFF0B0');   /* AUD1 ptr */
    a('        move.w #16,$DFF0B4');
    a('        move.w #32,$DFF0B8');
    a('        lea saw_data,a0');
    a('        move.l a0,$DFF0C0');   /* AUD2 basszus */
    a('        move.w #16,$DFF0C4');
    a('        move.w #44,$DFF0C8');
    a('        lea sample_data,a0');
    a('        move.l a0,$DFF0D0');   /* AUD3 arp */
    a('        move.w #16,$DFF0D4');
    a('        move.w #18,$DFF0D8');
    a('        move.w #$800E,$DFF096'); /* AUD1-3 DMA be */
    a('mi_d:   rts');
    a('music_tick:');
    a('        movem.l d0-d3/a0,-(sp)');
    a('        tst.w music_on');
    a('        beq mt_d');
    a('        tst.w sound_on');
    a('        beq mt_d');
    a('        addq.w #1,music_cnt');
    a('        cmpi.w #8,music_cnt');
    a('        blt mt_env');
    a('        bra mt_step');
    a('mt_env:'); /* burkológörbe: hangerő lecsengés lépések között */
    a('        move.w music_vol,d0');
    a('        cmpi.w #10,d0');
    a('        ble mt_d');
    a('        subq.w #3,d0');
    a('        move.w d0,music_vol');
    a('        move.w d0,$DFF0B8');
    a('        move.w d0,d1');
    a('        addi.w #12,d1');
    a('        move.w d1,$DFF0C8');
    a('        move.w d0,d1');
    a('        lsr.w #1,d1');
    a('        move.w d1,$DFF0D8');
    a('        bra mt_d');
    a('mt_step:');
    a('        move.w #0,music_cnt');
    a('        move.w music_step,d0');
    a('        addq.w #1,d0');
    a('        andi.w #63,d0');
    a('        move.w d0,music_step');
    a('        move.w #34,music_vol');
    a('        lsl.w #1,d0');
    a('        lea mel_table,a0');
    a('        move.w (a0,d0.w),d1');
    a('        beq mt_mel0');
    a('        move.w d1,$DFF0B6');   /* AUD1 period */
    a('        move.w #32,$DFF0B8');
    a('        bra mt_bass');
    a('mt_mel0: move.w #0,$DFF0B8');
    a('mt_bass: lea bass_table,a0');
    a('        move.w (a0,d0.w),d1');
    a('        beq mt_bas0');
    a('        move.w d1,$DFF0C6');
    a('        move.w #44,$DFF0C8');
    a('        bra mt_arp');
    a('mt_bas0: move.w #0,$DFF0C8');
    a('mt_arp: lea arp_table,a0');
    a('        move.w (a0,d0.w),d1');
    a('        beq mt_arp0');
    a('        move.w d1,$DFF0D6');
    a('        move.w #18,$DFF0D8');
    a('        bra mt_d');
    a('mt_arp0: move.w #0,$DFF0D8');
    a('mt_d:   movem.l (sp)+,d0-d3/a0');
    a('        rts');
    a('sfx_noise:'); /* Paula zaj-effekt a 0. csatornan */
    a('        tst.w sound_on');
    a('        beq sn_d');
    a('        lea noise_data,a0');
    a('        move.l a0,$DFF0A0');
    a('        move.w #16,$DFF0A4');
    a('        move.w #200,$DFF0A6');
    a('        move.w #56,$DFF0A8');
    a('        move.w #$8001,$DFF096');
    a('        moveq #6,d0');
    a('        jsr delay_frames');
    a('        move.w #$0001,$DFF096');
    a('sn_d:   rts');

    /* --- hardver sprite + copper scroll --- */
    a('sprite_hide: clr.l sprite_data');
    a('        rts');
    a('sprite_set:'); /* d0 x pixel, d1 y pixel (16x16 sprite) */
    a('        move.w d1,d2');
    a('        addi.w #44,d2');       /* VSTART = y + $2C */
    a('        lsl.w #8,d2');
    a('        move.w d0,d3');
    a('        addi.w #128,d3');      /* HSTART = x + 128 */
    a('        move.w d3,d4');
    a('        lsr.w #1,d4');
    a('        or.w d4,d2');
    a('        move.w d2,sprite_data');
    a('        move.w d1,d2');
    a('        addi.w #60,d2');       /* VSTOP = VSTART+16 */
    a('        lsl.w #8,d2');
    a('        andi.w #1,d3');
    a('        or.w d3,d2');
    a('        move.w d2,sprite_data+2');
    a('        rts');
    a('scroll_set:'); /* d0 0-15 finom scroll a HUD alatt (copper) */
    a('        andi.w #15,d0');
    a('        move.w d0,d1');
    a('        lsl.w #4,d1');
    a('        or.w d0,d1');
    a('        move.w d1,copper_scroll_val');
    a('        rts');

    /* --- blitter --- */
    a('blit_wait:');
    a('        tst.b $DFF002');       /* DMACONR dummy olvasas */
    a('bw_l:   btst #14,$DFF002');    /* BBUSY */
    a('        bne bw_l');
    a('        rts');
    a('blit_rect:'); /* bl_x bajt-oszlop, bl_y, bl_w szavak, bl_h, bl_col */
    a('        move.w #0,bl_pl');
    a('br_l:   jsr blit_wait');
    a('        move.w bl_col,d0');
    a('        move.w bl_pl,d1');
    a('        btst d1,d0');
    a('        beq br_zero');
    a('        move.w #$01FF,$DFF040'); /* BLTCON0: D, LF=FF */
    a('        bra br_set');
    a('br_zero: move.w #$0100,$DFF040'); /* LF=00 torles */
    a('br_set: move.w #0,$DFF042');     /* BLTCON1 */
    a('        move.l #$50000,d0');
    a('        move.w bl_pl,d1');
    a('        mulu #$2800,d1');
    a('        add.l d1,d0');
    a('        move.w bl_y,d1');
    a('        mulu #40,d1');
    a('        add.l d1,d0');
    a('        move.w bl_x,d1');
    a('        andi.l #$FFFF,d1');
    a('        add.l d1,d0');
    a('        move.l d0,$DFF054');   /* BLTDPTH */
    a('        move.w #40,d0');
    a('        move.w bl_w,d1');
    a('        lsl.w #1,d1');
    a('        sub.w d1,d0');
    a('        move.w d0,$DFF066');   /* BLTDMOD */
    a('        move.w bl_h,d0');
    a('        lsl.w #6,d0');
    a('        or.w bl_w,d0');
    a('        move.w d0,$DFF058');   /* BLTSIZE: indul */
    a('        addq.w #1,bl_pl');
    a('        cmpi.w #4,bl_pl');
    a('        blt br_l');
    a('        jsr blit_wait');
    a('        rts');
    a('blit_bob:'); /* bob_x paros bajt-oszlop, bob_y/h, bob_src/mask */
    a('        move.w #0,bl_pl');
    a('bb_l:   jsr blit_wait');
    a('        move.w #$0FCA,$DFF040'); /* A+B+C+D, LF=CA cookie-cut */
    a('        move.w #0,$DFF042');
    a('        move.w #$FFFF,$DFF044'); /* BLTAFWM */
    a('        move.w #$FFFF,$DFF046'); /* BLTALWM */
    a('        move.l bob_mask,$DFF050'); /* BLTAPTH */
    a('        move.w #0,$DFF064');   /* BLTAMOD */
    a('        move.l bob_src,d0');
    a('        move.w bl_pl,d1');
    a('        lsl.w #1,d1');
    a('        andi.l #$FFFF,d1');
    a('        add.l d1,d0');
    a('        move.l d0,$DFF04C');   /* BLTBPTH */
    a('        move.w #6,$DFF062');   /* BLTBMOD */
    a('        move.l #$50000,d0');
    a('        move.w bl_pl,d1');
    a('        mulu #$2800,d1');
    a('        add.l d1,d0');
    a('        move.w bob_y,d1');
    a('        mulu #40,d1');
    a('        add.l d1,d0');
    a('        move.w bob_x,d1');
    a('        andi.l #$FFFF,d1');
    a('        add.l d1,d0');
    a('        move.l d0,$DFF048');   /* BLTCPTH */
    a('        move.l d0,$DFF054');   /* BLTDPTH */
    a('        move.w #38,$DFF060');  /* BLTCMOD */
    a('        move.w #38,$DFF066');  /* BLTDMOD */
    a('        move.w bob_h,d0');
    a('        lsl.w #6,d0');
    a('        ori.w #1,d0');
    a('        move.w d0,$DFF058');
    a('        addq.w #1,bl_pl');
    a('        cmpi.w #4,bl_pl');
    a('        blt bb_l');
    a('        jsr blit_wait');
    a('        rts');


    /* --- pixel primitívek (v9.4.28): plot/hline/rect/dither/line/
       trapéz/háromszög/korong — a karakterrács és a szó-igazított
       blitter-téglalapok kockássága ellen. A hline bájt-szinten
       maszkol (első/utolsó bájt részmaszk), így a trapéz-út,
       hegy, autó és idegen sima éllel rajzolható. --- */
    a('plot_px:'); /* d0 x, d1 y, d2 szín (0-15) */
    a('        tst.w d0');
    a('        bmi pp_d');
    a('        cmpi.w #320,d0');
    a('        bge pp_d');
    a('        tst.w d1');
    a('        bmi pp_d');
    a('        cmpi.w #256,d1');
    a('        bge pp_d');
    a('        move.w d0,pp_x');
    a('        move.w d1,pp_y');
    a('        move.w d2,pp_col');
    a('        move.w d0,d3');
    a('        andi.w #7,d3');
    a('        moveq #7,d4');
    a('        sub.w d3,d4');
    a('        moveq #1,d5');
    a('        lsl.w d4,d5');
    a('        move.w d5,pp_mask');
    a('        move.w pp_y,d3');
    a('        mulu #40,d3');
    a('        move.w pp_x,d4');
    a('        lsr.w #3,d4');
    a('        add.w d4,d3');
    a('        move.w d3,pp_off');
    a('        move.w #0,pp_pl');
    a('pp_l:   lea $50000,a0');
    a('        move.w pp_pl,d3');
    a('        mulu #$2800,d3');
    a('        adda.w d3,a0');
    a('        move.w pp_off,d3');
    a('        adda.w d3,a0');
    a('        move.w pp_col,d3');
    a('        move.w pp_pl,d4');
    a('        btst d4,d3');
    a('        beq pp_clr');
    a('        move.w pp_mask,d3');
    a('        or.b d3,(a0)');
    a('        bra pp_n');
    a('pp_clr: move.w pp_mask,d3');
    a('        not.b d3');
    a('        and.b d3,(a0)');
    a('pp_n:   addq.w #1,pp_pl');
    a('        cmpi.w #4,pp_pl');
    a('        blt pp_l');
    a('pp_d:   rts');
    a('hline_px:'); /* px_x/px_y/px_w/px_col, px_mode 0=tömör 1=dither(px_col2) */
    a('        tst.w px_w');
    a('        ble hl_d');
    a('        tst.w px_y');
    a('        bmi hl_d');
    a('        cmpi.w #256,px_y');
    a('        bge hl_d');
    a('        tst.w px_x');
    a('        bge hl_c1');
    a('        move.w px_x,d0');
    a('        add.w d0,px_w');
    a('        move.w #0,px_x');
    a('        tst.w px_w');
    a('        ble hl_d');
    a('hl_c1:  move.w px_x,d0');
    a('        add.w px_w,d0');
    a('        cmpi.w #320,d0');
    a('        ble hl_c2');
    a('        move.w #320,d0');
    a('        sub.w px_x,d0');
    a('        move.w d0,px_w');
    a('hl_c2:  move.w px_x,d0');
    a('        lsr.w #3,d0');
    a('        move.w d0,hl_bx');
    a('        move.w px_x,d0');
    a('        add.w px_w,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,hl_ex');
    a('        lsr.w #3,d0');
    a('        sub.w hl_bx,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,hl_cnt');
    a('        move.w px_x,d0');
    a('        andi.w #7,d0');
    a('        move.w #$FF,d1');
    a('        lsr.w d0,d1');
    a('        move.w d1,hl_fm');
    a('        move.w hl_ex,d0');
    a('        andi.w #7,d0');
    a('        moveq #7,d1');
    a('        sub.w d0,d1');
    a('        move.w #$FF,d0');
    a('        lsl.w d1,d0');
    a('        move.w d0,hl_lm');
    a('        move.w #0,pp_pl');
    a('hl_pl:  lea $50000,a0');
    a('        move.w pp_pl,d3');
    a('        mulu #$2800,d3');
    a('        adda.w d3,a0');
    a('        move.w px_y,d3');
    a('        mulu #40,d3');
    a('        add.w hl_bx,d3');
    a('        adda.w d3,a0');
    /* dither minta induló fázisa globális sakktábla szerint */
    a('        move.w #$AA,hl_pat');
    a('        move.w hl_bx,d0');
    a('        add.w px_y,d0');
    a('        andi.w #1,d0');
    a('        beq hl_pat1');
    a('        move.w #$55,hl_pat');
    a('hl_pat1: move.w #0,hl_i');
    a('hl_bl:  move.w #$FF,hl_mask');
    a('        tst.w hl_i');
    a('        bne hl_m1');
    a('        move.w hl_fm,d0');
    a('        and.w d0,hl_mask');
    a('hl_m1:  move.w hl_i,d0');
    a('        addq.w #1,d0');
    a('        cmp.w hl_cnt,d0');
    a('        bne hl_m2');
    a('        move.w hl_lm,d0');
    a('        and.w d0,hl_mask');
    a('hl_m2:  tst.w px_mode');
    a('        bne hl_dith');
    a('        move.w px_col,d3');
    a('        move.w pp_pl,d4');
    a('        btst d4,d3');
    a('        beq hl_zero');
    a('        move.w hl_mask,d3');
    a('        or.b d3,(a0)');
    a('        bra hl_next');
    a('hl_zero: move.w hl_mask,d3');
    a('        not.b d3');
    a('        and.b d3,(a0)');
    a('        bra hl_next');
    a('hl_dith: moveq #0,d5');
    a('        move.w px_col,d3');
    a('        move.w pp_pl,d4');
    a('        btst d4,d3');
    a('        beq hl_dt1');
    a('        move.w hl_pat,d5');
    a('hl_dt1: move.w px_col2,d3');
    a('        btst d4,d3');
    a('        beq hl_dt2');
    a('        move.w hl_pat,d3');
    a('        not.b d3');
    a('        andi.w #$FF,d3');
    a('        or.w d3,d5');
    a('hl_dt2: move.w hl_mask,d3');
    a('        not.b d3');
    a('        and.b d3,(a0)');
    a('        move.w hl_mask,d3');
    a('        and.w d3,d5');
    a('        or.b d5,(a0)');
    a('hl_next: lea 1(a0),a0');
    a('        move.w hl_pat,d0');
    a('        eori.w #$FF,d0');
    a('        move.w d0,hl_pat');
    a('        addq.w #1,hl_i');
    a('        move.w hl_i,d0');
    a('        cmp.w hl_cnt,d0');
    a('        blt hl_bl');
    a('        addq.w #1,pp_pl');
    a('        cmpi.w #4,pp_pl');
    a('        blt hl_pl');
    a('hl_d:   rts');
    a('rect_px:'); /* px_x/px_y/px_w/px_h/px_col (px_mode dither is) */
    a('        move.w px_y,rp_y0');
    a('        move.w px_h,rp_h0');
    a('        move.w #0,rp_i');
    a('rp_l:   move.w rp_i,d0');
    a('        cmp.w rp_h0,d0');
    a('        bge rp_d');
    a('        move.w rp_y0,d0');
    a('        add.w rp_i,d0');
    a('        move.w d0,px_y');
    a('        jsr hline_px');
    a('        addq.w #1,rp_i');
    a('        bra rp_l');
    a('rp_d:   move.w rp_y0,px_y');
    a('        rts');
    a('trap_px:'); /* tr_cx középpont, tr_y, tr_h, tr_wt felső, tr_wb alsó szélesség, tr_col; px_mode ditherhez px_col2 */
    a('        move.w #0,px_mode');
    a('        bra trap_go');
    a('trap_dith: move.w #1,px_mode');
    a('trap_go: move.w #0,tr_i');
    a('tr_l:   move.w tr_i,d0');
    a('        cmp.w tr_h,d0');
    a('        bge tr_d');
    a('        move.w tr_wb,d0');
    a('        sub.w tr_wt,d0');
    a('        muls tr_i,d0');
    a('        move.w tr_h,d1');
    a('        subq.w #1,d1');
    a('        tst.w d1');
    a('        bgt tr_div');
    a('        moveq #1,d1');
    a('tr_div: divs d1,d0');
    a('        add.w tr_wt,d0');
    a('        tst.w d0');
    a('        bgt tr_w1');
    a('        moveq #1,d0');
    a('tr_w1:  move.w d0,px_w');
    a('        lsr.w #1,d0');
    a('        move.w tr_cx,d1');
    a('        sub.w d0,d1');
    a('        move.w d1,px_x');
    a('        move.w tr_y,d0');
    a('        add.w tr_i,d0');
    a('        move.w d0,px_y');
    a('        move.w tr_col,px_col');
    a('        jsr hline_px');
    a('        addq.w #1,tr_i');
    a('        bra tr_l');
    a('tr_d:   move.w #0,px_mode');
    a('        rts');
    a('line_px:'); /* ln_x0/ln_y0 -> ln_x1/ln_y1, ln_col (Bresenham) */
    a('        move.w ln_x1,d0');
    a('        sub.w ln_x0,d0');
    a('        move.w d0,ln_dx');
    a('        move.w #1,ln_sx');
    a('        tst.w d0');
    a('        bge ln_a1');
    a('        neg.w ln_dx');
    a('        move.w #-1,ln_sx');
    a('ln_a1:  move.w ln_y1,d0');
    a('        sub.w ln_y0,d0');
    a('        move.w d0,ln_dy');
    a('        move.w #1,ln_sy');
    a('        tst.w d0');
    a('        bge ln_a2');
    a('        neg.w ln_dy');
    a('        move.w #-1,ln_sy');
    a('ln_a2:  move.w ln_x0,ln_x');
    a('        move.w ln_y0,ln_y');
    a('        move.w ln_dx,d0');
    a('        sub.w ln_dy,d0');
    a('        move.w d0,ln_err');
    a('ln_l:   move.w ln_x,d0');
    a('        move.w ln_y,d1');
    a('        move.w ln_col,d2');
    a('        jsr plot_px');
    a('        move.w ln_x,d0');
    a('        cmp.w ln_x1,d0');
    a('        bne ln_step');
    a('        move.w ln_y,d0');
    a('        cmp.w ln_y1,d0');
    a('        beq ln_d');
    a('ln_step: move.w ln_err,d0');
    a('        lsl.w #1,d0');
    a('        move.w d0,ln_e2');
    a('        move.w ln_dy,d1');
    a('        neg.w d1');
    a('        cmp.w d1,d0');
    a('        ble ln_s1');
    a('        move.w ln_dy,d0');
    a('        sub.w d0,ln_err');
    a('        move.w ln_sx,d0');
    a('        add.w d0,ln_x');
    a('ln_s1:  move.w ln_e2,d0');
    a('        cmp.w ln_dx,d0');
    a('        bge ln_l');
    a('        move.w ln_dx,d0');
    a('        add.w d0,ln_err');
    a('        move.w ln_sy,d0');
    a('        add.w d0,ln_y');
    a('        bra ln_l');
    a('ln_d:   rts');
    a('disc_px:'); /* px_x/px_y középpont, px_w sugár, px_col */
    a('        move.w px_x,dc_cx');
    a('        move.w px_y,dc_cy');
    a('        move.w px_w,dc_r');
    a('        move.w px_col,dc_col');
    a('        move.w dc_r,d0');
    a('        neg.w d0');
    a('        move.w d0,dc_dy');
    a('dc_l:   move.w dc_dy,d0');
    a('        cmp.w dc_r,d0');
    a('        bgt dc_d');
    a('        move.w dc_r,d0');
    a('        muls dc_r,d0');
    a('        move.w dc_dy,d1');
    a('        muls dc_dy,d1');
    a('        sub.w d1,d0');
    a('        move.w d0,dc_rem');
    a('        move.w #0,dc_hw');
    a('dc_sq:  move.w dc_hw,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,d1');
    a('        muls d0,d1');
    a('        cmp.w dc_rem,d1');
    a('        bgt dc_row');
    a('        move.w d0,dc_hw');
    a('        bra dc_sq');
    a('dc_row: move.w dc_cx,d0');
    a('        sub.w dc_hw,d0');
    a('        move.w d0,px_x');
    a('        move.w dc_cy,d0');
    a('        add.w dc_dy,d0');
    a('        move.w d0,px_y');
    a('        move.w dc_hw,d0');
    a('        lsl.w #1,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,px_w');
    a('        move.w dc_col,px_col');
    a('        move.w #0,px_mode');
    a('        jsr hline_px');
    a('        addq.w #1,dc_dy');
    a('        bra dc_l');
    a('dc_d:   rts');

    /* --- bemenet --- */
    a('poll_kbd:');
    a('        moveq #7,d7');
    a('pk_l:   move.b $BFED01,d0');       /* CIA-A ICR olvasas torol */
    a('        btst #3,d0');
    a('        beq pk_done');
    a('        move.b $BFEC01,d0');       /* SDR */
    a('        not.b d0');
    a('        ror.b #1,d0');             /* nyers kod, bit7 = felengedes */
    a('        move.b d0,last_key+1');
    a('        move.b d0,d1');
    a('        andi.w #$7F,d1');
    a('        lea keystate,a0');
    a('        btst #7,d0');
    a('        bne pk_up');
    a('        move.b #1,(a0,d1.w)');
    a('        bra pk_hs');
    a('pk_up:  clr.b (a0,d1.w)');
    a('pk_hs:  move.b $BFEE01,d1');       /* CRA SPMODE = kimenet (handshake) */
    a('        or.b #$40,d1');
    a('        move.b d1,$BFEE01');
    a('        move.w #300,d1');
    a('pk_dly: dbra d1,pk_dly');
    a('        move.b $BFEE01,d1');
    a('        and.b #$BF,d1');
    a('        move.b d1,$BFEE01');
    a('        dbra d7,pk_l');
    a('pk_done: rts');
    a('clear_keys:');
    a('        lea keystate,a0');
    a('        move.w #127,d0');
    a('ck_l:   clr.b (a0)+');
    a('        dbra d0,ck_l');
    a('        rts');
    a('key_down:'); /* d0 nyers kod -> d0 1/0 */
    a('        move.w d0,kd_code'); /* poll_kbd d0-t felulirja */
    a('        jsr poll_kbd');
    a('        lea keystate,a0');
    a('        move.w kd_code,d0');
    a('        andi.w #$7F,d0');
    a('        tst.b (a0,d0.w)');
    a('        beq kd_no');
    a('        moveq #1,d0');
    a('        rts');
    a('kd_no:  moveq #0,d0');
    a('        rts');
    a('read_input:'); /* -> d0 bitek (joystick port2 + QAOP/nyilak) */
    a('        jsr poll_kbd');
    a('        moveq #0,d6');
    a('        move.w $DFF00C,d0');       /* JOY1DAT */
    a('        btst #1,d0');
    a('        beq ri_a');
    a('        or.w #8,d6');              /* jobb = bit1 */
    a('ri_a:   btst #9,d0');
    a('        beq ri_b');
    a('        or.w #4,d6');              /* bal = bit9 */
    a('ri_b:   move.w d0,d2');
    a('        lsr.w #1,d2');
    a('        eor.w d0,d2');
    a('        btst #0,d2');
    a('        beq ri_c');
    a('        or.w #2,d6');              /* le = bit0 xor bit1 */
    a('ri_c:   btst #8,d2');
    a('        beq ri_d');
    a('        or.w #1,d6');              /* fel = bit8 xor bit9 */
    a('ri_d:   btst #7,$BFE001');
    a('        bne ri_e');
    a('        or.w #16,d6');             /* tuz port2 aktiv alacsony */
    a('ri_e:   lea keystate,a0');
    a('        tst.b $10(a0)');           /* Q */
    a('        beq ri_f');
    a('        or.w #1,d6');
    a('ri_f:   tst.b $4C(a0)');           /* fel nyil */
    a('        beq ri_g');
    a('        or.w #1,d6');
    a('ri_g:   tst.b $20(a0)');           /* A */
    a('        beq ri_h');
    a('        or.w #2,d6');
    a('ri_h:   tst.b $4D(a0)');           /* le nyil */
    a('        beq ri_i');
    a('        or.w #2,d6');
    a('ri_i:   tst.b $18(a0)');           /* O */
    a('        beq ri_j');
    a('        or.w #4,d6');
    a('ri_j:   tst.b $4F(a0)');           /* bal nyil */
    a('        beq ri_k');
    a('        or.w #4,d6');
    a('ri_k:   tst.b $19(a0)');           /* P */
    a('        beq ri_l');
    a('        or.w #8,d6');
    a('ri_l:   tst.b $4E(a0)');           /* jobb nyil */
    a('        beq ri_m');
    a('        or.w #8,d6');
    a('ri_m:   tst.b $40(a0)');           /* SPACE */
    a('        beq ri_n');
    a('        or.w #16,d6');
    a('ri_n:   tst.b $45(a0)');           /* ESC */
    a('        beq ri_o');
    a('        or.w #32,d6');
    a('ri_o:   tst.b $44(a0)');           /* RETURN */
    a('        beq ri_p');
    a('        or.w #64,d6');
    a('ri_p:   move.w d6,d0');
    a('        rts');
    a('read_input2:'); /* 2. jatekos: 8/5/4/6 + 0 tuz */
    a('        jsr poll_kbd');
    a('        moveq #0,d6');
    a('        lea keystate,a0');
    a('        tst.b $08(a0)');
    a('        beq r2_a');
    a('        or.w #1,d6');
    a('r2_a:   tst.b $05(a0)');
    a('        beq r2_b');
    a('        or.w #2,d6');
    a('r2_b:   tst.b $04(a0)');
    a('        beq r2_c');
    a('        or.w #4,d6');
    a('r2_c:   tst.b $06(a0)');
    a('        beq r2_d');
    a('        or.w #8,d6');
    a('r2_d:   tst.b $0A(a0)');
    a('        beq r2_e');
    a('        or.w #16,d6');
    a('r2_e:   move.w d6,d0');
    a('        rts');
    a('wait_fire:'); /* elengedes, majd tuz/space */
    a('wf_rel: jsr read_input');
    a('        andi.w #16,d0');
    a('        bne wf_rel');
    a('wf_prs: jsr wait_vbl');
    a('        jsr read_input');
    a('        andi.w #16,d0');
    a('        beq wf_prs');
    a('        rts');

    /* --- terkep (mapbuf 40x32) --- */
    a('map_load:'); /* a0 forras sorok, d0 szelesseg d1 magassag d2 ox d3 oy */
    a('        move.w d0,map_w');
    a('        move.w d1,map_h');
    a('        move.w d2,map_ox');
    a('        move.w d3,map_oy');
    a('        lea mapbuf,a1');
    a('        move.w #1279,d0');
    a('ml_clr: move.b #32,(a1)+');
    a('        dbra d0,ml_clr');
    a('        move.w #0,ml_y');
    a('ml_yl:  move.w #0,ml_x');
    a('ml_xl:  move.b (a0)+,d0');
    a('        move.w map_oy,d1');
    a('        add.w ml_y,d1');
    a('        mulu #40,d1');
    a('        add.w map_ox,d1');
    a('        add.w ml_x,d1');
    a('        lea mapbuf,a1');
    a('        move.b d0,(a1,d1.w)');
    a('        addq.w #1,ml_x');
    a('        move.w ml_x,d0');
    a('        cmp.w map_w,d0');
    a('        blt ml_xl');
    a('        addq.w #1,ml_y');
    a('        move.w ml_y,d0');
    a('        cmp.w map_h,d0');
    a('        blt ml_yl');
    a('        rts');
    a('char_color:'); /* d0 karakter -> d0 fg index (16 szin) */
    a('        cmpi.b #35,d0');   /* # fal */
    a('        beq cc_wall');
    a('        cmpi.b #61,d0');   /* = platform */
    a('        beq cc_orange');
    a('        cmpi.b #46,d0');   /* . pont */
    a('        beq cc_acc');
    a('        cmpi.b #42,d0');   /* * csillag */
    a('        beq cc_yellow');
    a('        cmpi.b #36,d0');   /* $ penz/doboz */
    a('        beq cc_yellow');
    a('        cmpi.b #64,d0');   /* @ jatekos */
    a('        beq cc_white');
    a('        cmpi.b #77,d0');   /* M szorny */
    a('        beq cc_red');
    a('        cmpi.b #71,d0');   /* G szellem */
    a('        beq cc_pink');
    a('        cmpi.b #84,d0');   /* T fa */
    a('        beq cc_green');
    a('        cmpi.b #126,d0');  /* ~ viz */
    a('        beq cc_cyan');
    a('        cmpi.b #94,d0');   /* ^ hegy/teto */
    a('        beq cc_brown');
    a('        moveq #1,d0');
    a('        rts');
    a('cc_wall: moveq #3,d0');
    a('        rts');
    a('cc_acc: moveq #2,d0');
    a('        rts');
    a('cc_orange: moveq #8,d0');
    a('        rts');
    a('cc_yellow: moveq #7,d0');
    a('        rts');
    a('cc_white: moveq #14,d0');
    a('        rts');
    a('cc_red: moveq #4,d0');
    a('        rts');
    a('cc_pink: moveq #11,d0');
    a('        rts');
    a('cc_green: moveq #5,d0');
    a('        rts');
    a('cc_cyan: moveq #10,d0');
    a('        rts');
    a('cc_brown: moveq #13,d0');
    a('        rts');
    a('cell_draw:'); /* d0 x d1 y (abszolut) a mapbuf alapjan */
    a('        move.w d0,cd_x');
    a('        move.w d1,cd_y');
    a('        mulu #40,d1');
    a('        add.w d0,d1');
    a('        lea mapbuf,a0');
    a('        move.b (a0,d1.w),d0');
    a('        move.w d0,cd_ch');
    a('        jsr char_color');
    a('        move.w d0,d3');
    a('        move.w cd_ch,d0');
    a('        move.w cd_x,d1');
    a('        move.w cd_y,d2');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('map_draw:');
    a('        move.w #0,ml_y');
    a('md_yl:  move.w #0,ml_x');
    a('md_xl:  move.w map_ox,d0');
    a('        add.w ml_x,d0');
    a('        move.w map_oy,d1');
    a('        add.w ml_y,d1');
    a('        jsr cell_draw');
    a('        addq.w #1,ml_x');
    a('        move.w ml_x,d0');
    a('        cmp.w map_w,d0');
    a('        blt md_xl');
    a('        addq.w #1,ml_y');
    a('        move.w ml_y,d0');
    a('        cmp.w map_h,d0');
    a('        blt md_yl');
    a('        rts');
    a('map_get:'); /* d0 x d1 y -> d0 karakter */
    a('        mulu #40,d1');
    a('        add.w d0,d1');
    a('        lea mapbuf,a0');
    a('        move.b (a0,d1.w),d0');
    a('        andi.w #$FF,d0');
    a('        rts');
    a('map_set:'); /* d0 x d1 y d2 karakter, ujrarajzol */
    a('        move.w d0,cd_x');
    a('        move.w d1,cd_y');
    a('        mulu #40,d1');
    a('        add.w d0,d1');
    a('        lea mapbuf,a0');
    a('        move.b d2,(a0,d1.w)');
    a('        move.w cd_x,d0');
    a('        move.w cd_y,d1');
    a('        bra cell_draw');

    /* --- kepernyok --- */
    if (gfx.loading) {
      a('loading_screen:');
      a('        lea copper_load,a0');
      a('        move.l a0,$DFF080');
      a('        move.w #$0000,$DFF088');
      a('        jsr cls');
      a('        lea s_loading,a0');
      a('        move.w #14,d2');
      a('        moveq #1,d3');
      a('        jsr print_center');
      if (gfx.loading.text) {
        a('        lea s_loadtext,a0');
        a('        move.w #16,d2');
        a('        moveq #2,d3');
        a('        jsr print_center');
      }
      a('        move.w #100,d0');
      a('        jsr delay_frames');
      a('        lea copper_main,a0');
      a('        move.l a0,$DFF080');
      a('        move.w #$0000,$DFF088');
      a('        rts');
    } else {
      a('loading_screen: rts');
    }
    a('title_screen:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        moveq #1,d0');
    a('        moveq #2,d1');
    a('        move.w #38,d2');
    a('        move.w #28,d3');
    a('        jsr draw_border');
    a('        lea title_str,a0');
    a('        moveq #5,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        lea s_subtitle,a0');
    a('        moveq #7,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    instructions.forEach(function (line, i) {
      a('        lea instr_' + i + ',a0');
      a('        move.w #' + (11 + i * 2) + ',d2');
      a('        moveq #1,d3');
      a('        jsr print_center');
    });
    a('        lea s_controls,a0');
    a('        move.w #24,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        lea s_start,a0');
    a('        move.w #26,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        tst.w autostart_flag');
    a('        beq ts_wait');
    a('        move.w #10,d0');
    a('        jsr delay_frames');
    a('        rts');
    a('ts_wait: jsr wait_fire');
    if (gfx.settings) a('        jsr settings_screen');
    a('        rts');
    if (gfx.settings) {
      a('settings_screen:');
      a('        move.w #0,set_sel');
      a('set_draw: jsr cls');
      a('        lea s_settings,a0');
      a('        moveq #4,d2');
      a('        moveq #1,d3');
      a('        jsr print_center');
      a('        lea s_set_speed,a0');
      a('        move.w #8,d1');
      a('        move.w #9,d2');
      a('        moveq #1,d3');
      a('        jsr print_at');
      a('        move.w speed_var,d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
      a('        lea s_set_diff,a0');
      a('        move.w #8,d1');
      a('        move.w #11,d2');
      a('        moveq #1,d3');
      a('        jsr print_at');
      a('        move.w diff_var,d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
      a('        lea s_set_sound,a0');
      a('        move.w #8,d1');
      a('        move.w #13,d2');
      a('        moveq #1,d3');
      a('        jsr print_at');
      a('        move.w sound_on,d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
      a('        lea s_set_help,a0');
      a('        move.w #17,d2');
      a('        moveq #2,d3');
      a('        jsr print_center');
      a('        move.b #62,d0');           /* > jelzo */
      a('        moveq #6,d1');
      a('        move.w set_sel,d2');
      a('        lsl.w #1,d2');
      a('        addi.w #9,d2');
      a('        moveq #2,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('set_wait: jsr wait_vbl');
      a('        jsr read_input');
      a('        move.w d0,set_in');
      a('        andi.w #16,d0');
      a('        bne set_done');
      a('        move.w set_in,d0');
      a('        andi.w #1,d0');
      a('        beq set_dn');
      a('        tst.w set_sel');
      a('        beq set_rl');
      a('        subq.w #1,set_sel');
      a('        bra set_rl');
      a('set_dn: move.w set_in,d0');
      a('        andi.w #2,d0');
      a('        beq set_lf');
      a('        cmpi.w #2,set_sel');
      a('        bge set_rl');
      a('        addq.w #1,set_sel');
      a('        bra set_rl');
      a('set_lf: move.w set_in,d0');
      a('        andi.w #4,d0');
      a('        beq set_rt');
      a('        move.w #-1,set_delta');
      a('        jsr set_apply');
      a('        bra set_rl');
      a('set_rt: move.w set_in,d0');
      a('        andi.w #8,d0');
      a('        beq set_wait');
      a('        move.w #1,set_delta');
      a('        jsr set_apply');
      a('set_rl: move.w #8,d0');
      a('        jsr delay_frames');
      a('        bra set_draw');
      a('set_done: rts');
      a('set_apply:');
      a('        cmpi.w #0,set_sel');
      a('        beq sa_speed');
      a('        cmpi.w #1,set_sel');
      a('        beq sa_diff');
      a('        eori.w #1,sound_on');
      a('        rts');
      a('sa_speed: move.w speed_var,d0');
      a('        add.w set_delta,d0');
      a('        cmpi.w #1,d0');
      a('        blt sa_d');
      a('        cmpi.w #9,d0');
      a('        bgt sa_d');
      a('        move.w d0,speed_var');
      a('        rts');
      a('sa_diff: move.w diff_var,d0');
      a('        add.w set_delta,d0');
      a('        cmpi.w #1,d0');
      a('        blt sa_d');
      a('        cmpi.w #5,d0');
      a('        bgt sa_d');
      a('        move.w d0,diff_var');
      a('sa_d:   rts');
    }
    a('end_screen:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        moveq #1,d0');
    a('        moveq #2,d1');
    a('        move.w #38,d2');
    a('        move.w #28,d3');
    a('        jsr draw_border');
    a('        tst.w end_win');
    a('        beq es_lose');
    a('        lea s_win,a0');
    a('        bra es_t');
    a('es_lose: lea s_lose,a0');
    a('es_t:   move.w #10,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        lea s_score,a0');
    a('        move.w #14,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        move.w #18,tx');
    a('        move.w #16,ty');
    a('        move.w #1,tfg');
    a('        move.w #0,tbg');
    a('        move.l score,d0');
    a('        jsr print_num');
    a('        lea s_start,a0');
    a('        move.w #22,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        tst.w end_win');
    a('        beq es_bad');
    a('        jsr sfx_win');
    a('        bra es_wait');
    a('es_bad: jsr sfx_bad');
    a('es_wait: tst.w autostart_flag');
    a('        beq es_wf');
    a('        move.w #50,d0');
    a('        jsr delay_frames');
    a('        rts');
    a('es_wf:  jsr wait_fire');
    a('        rts');
    return L;
  }

  function engineData(P, gfx, instructions) {
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) {
      a(label + ': dc.b "' + String(s).replace(/"/g, '') + '",0');
    }
    a('        even');
    str('title_str', P.title);
    str('s_subtitle', 'RETROHUB AMIGA 500');
    instructions.forEach(function (line, i) { str('instr_' + i, line); });
    str('s_controls', 'JOYSTICK / QAOP + SPACE, ESC = VEGE');
    str('s_start', 'FIRE / SPACE = START');
    str('s_score', 'SCORE ');
    str('s_lives', 'LIVES ');
    str('s_time', 'TIME ');
    str('s_loading', 'LOADING...');
    if (gfx.loading && gfx.loading.text) str('s_loadtext', gfx.loading.text);
    str('s_settings', 'BEALLITASOK');
    str('s_set_speed', 'SEBESSEG: ');
    str('s_set_diff', 'NEHEZSEG: ');
    str('s_set_sound', 'HANG (0/1): ');
    str('s_set_help', 'Q/A VALASZT, O/P ALLIT, SPACE START');
    str('s_win', 'GYOZTEL!');
    str('s_lose', 'VEGE A JATEKNAK');
    a('        even');
    a('copper_main:');
    copperList(P, gfx, false).forEach(function (l) { a(l); });
    if (gfx.loading) {
      a('copper_load:');
      copperList(P, gfx, true).forEach(function (l) { a(l); });
    }
    a('        even');
    a('sprite_data:');
    var sw = spriteWords();
    for (var i = 0; i < sw.length; i += 8)
      a('        dc.w ' + sw.slice(i, i + 8).map(function (v) { return hex(v); }).join(','));
    a('null_sprite: dc.w 0,0');
    a('sample_data:'); /* 25% pulzus hullám (dallam/arp) */
    a('        dc.b ' + Array(8).fill(110).concat(Array(24).fill(146)).join(','));
    a('saw_data:'); /* fűrész hullám (basszus) */
    a('        dc.b ' + Array.from({length:32},function(_,i){return (i*8)%256;}).join(','));
    a('tri_data:');
    a('        dc.b 0,16,32,48,64,80,96,112,127,112,96,80,64,48,32,16');
    a('        dc.b 0,240,224,208,192,176,160,144,129,144,160,176,192,208,224,240');
    a('noise_data:');
    a('        dc.b 90,200,30,170,240,60,130,20,210,110,50,190,80,230,40,150');
    a('        dc.b 170,30,220,90,140,250,70,180,20,200,120,60,240,100,160,40');
    /* Paula periodus = 3546895 / (Hz*32), 32 bajtos minta */
    function per(hz) { return hz ? Math.round(3546895 / (hz * 32)) : 0; }
    var MEL = [
               440, 0, 523, 659, 880, 0, 784, 659,
               587, 0, 523, 587, 659, 0, 0, 0,
               440, 0, 523, 659, 880, 0, 1046, 880,
               784, 659, 587, 523, 587, 0, 0, 0,
               698, 0, 880, 698, 659, 0, 587, 659,
               523, 0, 587, 659, 440, 0, 0, 0,
               523, 587, 659, 784, 880, 0, 784, 659,
               587, 523, 440, 392, 440, 0, 0, 0];
    var BASS = [
               110, 0, 220, 0, 87, 0, 174, 0,
               98, 0, 196, 0, 110, 0, 220, 0,
               110, 0, 220, 0, 87, 0, 174, 0,
               98, 0, 196, 0, 110, 0, 220, 0,
               87, 0, 174, 0, 98, 0, 196, 0,
               110, 0, 220, 0, 82, 0, 164, 0,
               98, 0, 196, 0, 110, 0, 220, 0,
               87, 0, 174, 0, 110, 0, 220, 0];
    var ARP = [
               880, 1046, 1318, 1046, 698, 880, 1046, 880,
               784, 988, 1175, 988, 880, 1046, 1318, 1046,
               880, 1046, 1318, 1046, 698, 880, 1046, 880,
               784, 988, 1175, 988, 880, 1046, 1318, 1046,
               880, 1046, 1318, 1046, 698, 880, 1046, 880,
               784, 988, 1175, 988, 880, 1046, 1318, 1046,
               880, 1046, 1318, 1046, 698, 880, 1046, 880,
               784, 988, 1175, 988, 880, 1046, 1318, 1046];
    a('        even');
    a('mel_table: dc.w ' + MEL.map(per).join(','));
    a('bass_table: dc.w ' + BASS.map(per).join(','));
    a('arp_table: dc.w ' + ARP.map(per).join(','));
    a('        even');
    a('font_data:');
    var fb = fontBytes();
    for (var j = 0; j < fb.length; j += 16)
      a('        dc.b ' + fb.slice(j, j + 16).join(','));
    a('        even');
    /* valtozok */
    a('score:  dc.l 0');
    a('lives:  dc.w 3');
    a('time_left: dc.w 120');
    a('speed_var: dc.w 5');
    a('diff_var: dc.w 2');
    a('sound_on: dc.w 1');
    a('music_on: dc.w ' + (gfx.music ? 1 : 0) + '');
    a('music_step: dc.w 0');
    a('music_cnt: dc.w 0');
    a('music_vol: dc.w 34');
    a('bl_x: dc.w 0');
    a('bl_y: dc.w 0');
    a('bl_w: dc.w 1');
    a('bl_h: dc.w 1');
    a('bl_col: dc.w 0');
    a('bl_pl: dc.w 0');
    a('bob_x: dc.w 0');
    a('bob_y: dc.w 0');
    a('bob_h: dc.w 16');
    a('        even');
    a('bob_src: dc.l 0');
    a('bob_mask: dc.l 0');
    a('timer_on: dc.w 1');
    a('end_win: dc.w 0');
    a('autostart_flag: dc.w ' + (P.autostart ? 1 : 0));
    a('bg_mode: dc.w ' + (gfx.background === 'stars' ? 1 :
      gfx.background === 'checker' ? 2 : gfx.background === 'grid' ? 3 :
      gfx.background === 'dots' ? 4 : 0));
    a('tx: dc.w 0');
    a('ty: dc.w 0');
    a('tfg: dc.w 1');
    a('tbg: dc.w 0');
    a('frame_cnt: dc.w 0');
    a('seed: dc.w $ACE1');
    a('bp_frames: dc.w 0');
    a('df_cnt: dc.w 0');
    a('last_key: dc.w 0');
    a('kd_code: dc.w 0');
    a('bx: dc.w 0');
    a('by: dc.w 0');
    a('bw: dc.w 0');
    a('bh: dc.w 0');
    a('db_i: dc.w 0');
    a('bg_x: dc.w 0');
    a('bg_y: dc.w 0');
    a('map_w: dc.w 0');
    a('map_h: dc.w 0');
    a('map_ox: dc.w 0');
    a('map_oy: dc.w 0');
    a('ml_x: dc.w 0');
    a('ml_y: dc.w 0');
    a('cd_x: dc.w 0');
    a('cd_y: dc.w 0');
    a('cd_ch: dc.w 0');
    a('pc_row: dc.w 0');
    a('set_sel: dc.w 0');
    a('set_in: dc.w 0');
    a('set_delta: dc.w 0');
    ['pp_x','pp_y','pp_col','pp_mask','pp_off','pp_pl',
     'px_x','px_y','px_w','px_h','px_col','px_col2','px_mode',
     'hl_bx','hl_ex','hl_cnt','hl_fm','hl_lm','hl_pat','hl_i','hl_mask',
     'rp_y0','rp_h0','rp_i',
     'tr_cx','tr_y','tr_h','tr_wt','tr_wb','tr_col','tr_i',
     'ln_x0','ln_y0','ln_x1','ln_y1','ln_col','ln_dx','ln_dy',
     'ln_sx','ln_sy','ln_x','ln_y','ln_err','ln_e2',
     'dc_cx','dc_cy','dc_r','dc_col','dc_dy','dc_rem','dc_hw']
      .forEach(function (v) { a(v + ': dc.w 0'); });
    a('num_buf: ds.b 12');
    a('keystate: ds.b 128');
    a('mapbuf: ds.b 1280');
    return L;
  }

  function buildGame(P, desc, instructions, gameAsm) {
    var gfx = gfxOpts(P.raw);
    var src = engineAsm(P, gfx, instructions)
      .concat(gameAsm)
      .concat(engineData(P, gfx, instructions))
      .join('\n');
    var r = assemble68k(src, ORG);
    var adf = makeAdf(r.bytes);
    return withModel({ adf: adf, bytes: adf, size: ADF_SIZE, mcSize: r.size,
             kind: 'template', desc: desc, source: src }, modelFromParams(P.raw));
  }

  /* ---------------- vázak ---------------- */
  var MAZE_MAP = [
    '################################',
    '#@....#........#.......#......E#',
    '#.##..#..####..#..###..#..##...#',
    '#..#.....#.....#....#.....#....#',
    '#..#.#####..####....#.#####.#..#',
    '#....#..........##....#.....#..#',
    '#.####..######..#.....#.###.#..#',
    '#....#..#....#..#.#####...#.#..#',
    '####.#..#.##.#..#.....#...#.#..#',
    '#....#....#..#..#####.#.###.#..#',
    '#.######..#.....#...#.#.....#..#',
    '#......#..#####.#.#.#.#####.#..#',
    '#.####.#......#.#...#.....#.#..#',
    '#....#.#.####.#.#####.###.#.#..#',
    '#..#...#....#.....#.....#...#..#',
    '#..#.#####.######.#.###.#####..#',
    '#....G........*.......G........#',
    '################################'
  ];
  function mapAsm(label, rows) {
    var w = rows[0].length;
    rows.forEach(function (r) {
      if (r.length !== w) throw new Error('térképsor hossza eltér: "' + r + '"');
    });
    return [label + ':'].concat(rows.map(function (r) {
      return '        dc.b "' + r + '"';
    }));
  }
  function findChars(rows, ch) {
    var out = [];
    rows.forEach(function (r, y) {
      for (var x = 0; x < r.length; x++) if (r[x] === ch) out.push([x, y]);
    });
    return out;
  }

  function mazeGame(p, pacman) {
    var P = params(p, pacman ? 'PACMAN' : 'LABIRINTUS');
    var rows = MAZE_MAP.map(function (r) { return r; });
    var player = findChars(rows, '@')[0];
    var ghosts = findChars(rows, 'G');
    var exit = findChars(rows, 'E')[0];
    if (pacman) {
      ghosts.push([16, 9]);
      rows = rows.map(function (r) { return r.replace('E', '.'); });
    } else {
      ghosts = ghosts.slice(0, 1 + (P.difficulty >= 4 ? 1 : 0));
    }
    var dots = 0;
    rows = rows.map(function (r) {
      return r.split('').map(function (c) {
        if (c === '@' || c === 'G') return '.';
        return c;
      }).join('');
    });
    rows.forEach(function (r) {
      for (var i = 0; i < r.length; i++) if (r[i] === '.') dots++;
    });
    var ox = 4, oy = 4;
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea maze_map,a0');
    a('        move.w #32,d0');
    a('        move.w #18,d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + dots + ',mz_dots');
    a('        move.w #0,mz_power');
    a('        move.w #0,mz_tick');
    a('        jsr mz_respawn');
    a('mz_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne mz_lose');
    a('        jsr hud_draw');
    a('        jsr read_input');
    a('        move.w d0,mz_in');
    a('        andi.w #32,d0');
    a('        bne mz_quit');
    a('        tst.w mz_power');
    a('        beq mz_np');
    a('        subq.w #1,mz_power');
    a('mz_np:  addq.w #1,mz_tick');
    a('        move.w mz_tick,d0');
    a('        cmp.w mz_pace,d0');
    a('        blt mz_loop');
    a('        move.w #0,mz_tick');
    /* jatekos mozgas */
    a('        move.w mz_px,mz_nx');
    a('        move.w mz_py,mz_ny');
    a('        move.w mz_in,d0');
    a('        andi.w #1,d0');
    a('        beq mz_m1');
    a('        subq.w #1,mz_ny');
    a('mz_m1:  move.w mz_in,d0');
    a('        andi.w #2,d0');
    a('        beq mz_m2');
    a('        addq.w #1,mz_ny');
    a('mz_m2:  move.w mz_in,d0');
    a('        andi.w #4,d0');
    a('        beq mz_m3');
    a('        subq.w #1,mz_nx');
    a('mz_m3:  move.w mz_in,d0');
    a('        andi.w #8,d0');
    a('        beq mz_m4');
    a('        addq.w #1,mz_nx');
    a('mz_m4:  move.w mz_nx,d0');
    a('        cmp.w mz_px,d0');
    a('        bne mz_try');
    a('        move.w mz_ny,d0');
    a('        cmp.w mz_py,d0');
    a('        beq mz_ghosts');
    a('mz_try: move.w mz_nx,d0');
    a('        move.w mz_ny,d1');
    a('        jsr map_get');
    a('        cmpi.b #35,d0');
    a('        beq mz_ghosts');
    if (!pacman) {
      a('        cmpi.b #69,d0');          /* E kijarat */
      a('        bne mz_go');
      a('        tst.w mz_dots');
      a('        beq mz_win');
      a('        bra mz_ghosts');
    }
    a('mz_go:  move.w mz_px,d0');
    a('        move.w mz_py,d1');
    a('        jsr cell_draw');
    a('        move.w mz_nx,mz_px');
    a('        move.w mz_ny,mz_py');
    a('        move.w mz_px,d0');
    a('        move.w mz_py,d1');
    a('        jsr map_get');
    a('        cmpi.b #46,d0');
    a('        bne mz_star');
    a('        addi.l #10,score');
    a('        subq.w #1,mz_dots');
    a('        move.w mz_px,d0');
    a('        move.w mz_py,d1');
    a('        move.b #32,d2');
    a('        jsr map_set');
    a('        jsr sfx_hit');
    if (pacman) {
      a('        tst.w mz_dots');
      a('        beq mz_win');
    } else {
      a('        tst.w mz_dots');
      a('        bne mz_star');
      a('        jsr sfx_win');
    }
    a('mz_star: move.w mz_px,d0');
    a('        move.w mz_py,d1');
    a('        jsr map_get');
    a('        cmpi.b #42,d0');
    a('        bne mz_drawp');
    a('        addi.l #50,score');
    if (pacman) a('        move.w #300,mz_power');
    a('        move.w mz_px,d0');
    a('        move.w mz_py,d1');
    a('        move.b #32,d2');
    a('        jsr map_set');
    a('        jsr sfx_hit');
    a('mz_drawp: move.b #64,d0');
    a('        move.w mz_px,d1');
    a('        move.w mz_py,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    /* szellemek */
    a('mz_ghosts: move.w #0,mz_gi');
    a('mz_gl:  jsr mz_ghost_step');
    a('        jsr mz_collide');
    a('        tst.w d0');
    a('        bne mz_dead');
    a('        addq.w #1,mz_gi');
    a('        move.w mz_gi,d0');
    a('        cmpi.w #' + ghosts.length + ',d0');
    a('        blt mz_gl');
    a('        bra mz_loop');
    a('mz_dead: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq mz_lose');
    a('        jsr mz_respawn');
    a('        bra mz_loop');
    a('mz_win: moveq #1,d0');
    a('        rts');
    a('mz_lose: moveq #0,d0');
    a('        rts');
    a('mz_quit: moveq #2,d0');
    a('        rts');
    a('mz_respawn:');
    a('        move.w #' + (ox + player[0]) + ',mz_px');
    a('        move.w #' + (oy + player[1]) + ',mz_py');
    ghosts.forEach(function (g, i) {
      a('        move.w #' + (ox + g[0]) + ',mz_gx+' + (i * 2));
      a('        move.w #' + (oy + g[1]) + ',mz_gy+' + (i * 2));
      a('        move.w #' + (ox + g[0]) + ',mz_ghx+' + (i * 2));
      a('        move.w #' + (oy + g[1]) + ',mz_ghy+' + (i * 2));
    });
    a('        jsr map_draw');
    a('        move.b #64,d0');
    a('        move.w mz_px,d1');
    a('        move.w mz_py,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        move.w #0,mz_gi');
    a('mz_rg:  jsr mz_draw_ghost');
    a('        addq.w #1,mz_gi');
    a('        move.w mz_gi,d0');
    a('        cmpi.w #' + ghosts.length + ',d0');
    a('        blt mz_rg');
    a('        rts');
    a('mz_draw_ghost:');
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_gx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea mz_gy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.b #71,d0');
    a('        tst.w mz_power');
    a('        beq mz_dg1');
    a('        moveq #3,d3');
    a('        bra mz_dg2');
    a('mz_dg1: moveq #2,d3');
    a('mz_dg2: moveq #0,d4');
    a('        bra put_char');
    a('mz_collide:'); /* d0=1 ha mz_gi szellem elkapta */
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_gx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w mz_px,d1');
    a('        bne mz_cno');
    a('        lea mz_gy,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w mz_py,d1');
    a('        bne mz_cno');
    a('        tst.w mz_power');
    a('        beq mz_cyes');
    a('        addi.l #200,score');
    a('        jsr sfx_hit');
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_ghx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea mz_gx,a0');
    a('        move.w d1,(a0,d0.w)');
    a('        lea mz_ghy,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea mz_gy,a0');
    a('        move.w d1,(a0,d0.w)');
    a('        jsr mz_draw_ghost');
    a('mz_cno: moveq #0,d0');
    a('        rts');
    a('mz_cyes: moveq #1,d0');
    a('        rts');
    /* szellem lepes: uldozes (ero modban menekules), neha veletlen */
    a('mz_ghost_step:');
    a('        move.w #4,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        beq mz_grand');
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_gx,a0');
    a('        move.w mz_px,d1');
    a('        sub.w (a0,d0.w),d1');      /* dx */
    a('        lea mz_gy,a0');
    a('        move.w mz_py,d2');
    a('        sub.w (a0,d0.w),d2');      /* dy */
    a('        tst.w mz_power');
    a('        beq mz_gchase');
    a('        neg.w d1');
    a('        neg.w d2');
    a('mz_gchase: move.w d1,mz_dx');
    a('        move.w d2,mz_dy');
    a('        move.w d1,d3');
    a('        tst.w d3');
    a('        bpl mz_ga1');
    a('        neg.w d3');
    a('mz_ga1: move.w d2,d4');
    a('        tst.w d4');
    a('        bpl mz_ga2');
    a('        neg.w d4');
    a('mz_ga2: cmp.w d4,d3');
    a('        blt mz_gvert');
    a('        jsr mz_gtry_h');
    a('        tst.w d0');
    a('        bne mz_gdone');
    a('        jsr mz_gtry_v');
    a('        bra mz_gdone');
    a('mz_gvert: jsr mz_gtry_v');
    a('        tst.w d0');
    a('        bne mz_gdone');
    a('        jsr mz_gtry_h');
    a('        bra mz_gdone');
    a('mz_grand: move.w #4,d0');
    a('        jsr random');
    a('        move.w d0,mz_rdir');
    a('        move.w #0,mz_dx');
    a('        move.w #0,mz_dy');
    a('        cmpi.w #0,d0');
    a('        bne mz_gr1');
    a('        move.w #-1,mz_dy');
    a('mz_gr1: cmpi.w #1,d0');
    a('        bne mz_gr2');
    a('        move.w #1,mz_dy');
    a('mz_gr2: cmpi.w #2,d0');
    a('        bne mz_gr3');
    a('        move.w #-1,mz_dx');
    a('mz_gr3: cmpi.w #3,d0');
    a('        bne mz_gr4');
    a('        move.w #1,mz_dx');
    a('mz_gr4: jsr mz_gmove');
    a('mz_gdone: rts');
    a('mz_gtry_h:');
    a('        tst.w mz_dx');
    a('        beq mz_gno');
    a('        move.w mz_dy,mz_sdy');
    a('        move.w #0,mz_dy');
    a('        jsr mz_gmove');
    a('        move.w mz_sdy,mz_dy');
    a('        rts');
    a('mz_gtry_v:');
    a('        tst.w mz_dy');
    a('        beq mz_gno');
    a('        move.w mz_dx,mz_sdx');
    a('        move.w #0,mz_dx');
    a('        jsr mz_gmove');
    a('        move.w mz_sdx,mz_dx');
    a('        rts');
    a('mz_gno: moveq #0,d0');
    a('        rts');
    a('mz_gmove:'); /* mz_dx/mz_dy iranyba lep, d0=1 siker */
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_gx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea mz_gy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.w d1,mz_nx');
    a('        move.w d2,mz_ny');
    a('        tst.w mz_dx');
    a('        beq mz_gm1');
    a('        bpl mz_gmr');
    a('        subq.w #1,mz_nx');
    a('        bra mz_gm1');
    a('mz_gmr: addq.w #1,mz_nx');
    a('mz_gm1: tst.w mz_dy');
    a('        beq mz_gm2');
    a('        bpl mz_gmd');
    a('        subq.w #1,mz_ny');
    a('        bra mz_gm2');
    a('mz_gmd: addq.w #1,mz_ny');
    a('mz_gm2: move.w mz_nx,d0');
    a('        move.w mz_ny,d1');
    a('        jsr map_get');
    a('        cmpi.b #35,d0');
    a('        beq mz_gno');
    if (!pacman) {
      a('        cmpi.b #69,d0');
      a('        beq mz_gno');
    }
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_gx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea mz_gy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.w d1,d0');
    a('        move.w d2,d1');
    a('        jsr cell_draw');
    a('        move.w mz_gi,d0');
    a('        lsl.w #1,d0');
    a('        lea mz_gx,a0');
    a('        move.w mz_nx,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea mz_gy,a0');
    a('        move.w mz_ny,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        jsr mz_draw_ghost');
    a('        moveq #1,d0');
    a('        rts');
    mapAsm('maze_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('mz_px: dc.w 0');
    a('mz_py: dc.w 0');
    a('mz_nx: dc.w 0');
    a('mz_ny: dc.w 0');
    a('mz_in: dc.w 0');
    a('mz_tick: dc.w 0');
    a('mz_pace: dc.w ' + Math.max(2, pace(P.speed, 11)));
    a('mz_dots: dc.w 0');
    a('mz_power: dc.w 0');
    a('mz_gi: dc.w 0');
    a('mz_dx: dc.w 0');
    a('mz_dy: dc.w 0');
    a('mz_sdx: dc.w 0');
    a('mz_sdy: dc.w 0');
    a('mz_rdir: dc.w 0');
    a('mz_gx: ds.w 4');
    a('mz_gy: ds.w 4');
    a('mz_ghx: ds.w 4');
    a('mz_ghy: ds.w 4');
    return buildGame(P, pacman ? 'Pacman szellemekkel' : 'Labirintus szellemmel',
      pacman ? ['GYUJTSD OSSZE A PONTOKAT!', 'CSILLAG = ERO, SZELLEM EHETO']
             : ['GYUJTSD A PONTOKAT, AZTAN KI!', 'KERULD EL A SZELLEMET!'],
      L);
  }
  function tplLabirintus(p) { return mazeGame(p, false); }
  function tplPacman(p) { return mazeGame(p, true); }

  function tplGalaga(p) {
    var P = params(p, 'GALAGA');
    var o = optObj(p, ['twoPlayer', 'bonusLevel', 'coins', 'wavePattern']);
    var twoP = optOn(o.twoPlayer), bonus = optOn(o.bonusLevel);
    var coins = optOn(o.coins);
    var wave = typeof o.wavePattern === 'string' ? o.wavePattern.toLowerCase() : '';
    var rowsN = clampInt(p && p.rows, 3, 1, 4);
    var colsN = clampInt(p && p.cols, 6, 3, 8);
    var total = rowsN * colsN;
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        move.w #1,ga_wave');
    a('        jsr ga_setup');
    a('ga_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne ga_lose');
    a('        jsr hud_draw');
    a('        jsr read_input');
    a('        move.w d0,ga_in');
    a('        andi.w #32,d0');
    a('        bne ga_quit');
    /* hajó mozgás */
    a('        move.w ga_in,d0');
    a('        andi.w #4,d0');
    a('        beq ga_r1');
    a('        cmpi.w #2,ga_sx');
    a('        ble ga_r1');
    a('        jsr ga_erase_ship');
    a('        subq.w #1,ga_sx');
    a('ga_r1:  move.w ga_in,d0');
    a('        andi.w #8,d0');
    a('        beq ga_r2');
    a('        cmpi.w #37,ga_sx');
    a('        bge ga_r2');
    a('        jsr ga_erase_ship');
    a('        addq.w #1,ga_sx');
    a('ga_r2:  jsr ga_draw_ship');
    a('        move.w ga_in,d0');
    a('        andi.w #16,d0');
    a('        beq ga_bul');
    a('        tst.w ga_bact');
    a('        bne ga_bul');
    a('        move.w #1,ga_bact');
    a('        move.w ga_sx,ga_bx');
    a('        move.w #27,ga_by');
    a('        jsr sfx_hit');
    if (twoP) {
      a('        jsr read_input2');
      a('        move.w d0,ga_in2');
      a('        andi.w #4,d0');
      a('        beq ga_p2r');
      a('        cmpi.w #2,ga_s2x');
      a('        ble ga_p2r');
      a('        move.b #32,d0');
      a('        move.w ga_s2x,d1');
      a('        move.w #28,d2');
      a('        moveq #1,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('        subq.w #1,ga_s2x');
      a('ga_p2r: move.w ga_in2,d0');
      a('        andi.w #8,d0');
      a('        beq ga_p2d');
      a('        cmpi.w #37,ga_s2x');
      a('        bge ga_p2d');
      a('        move.b #32,d0');
      a('        move.w ga_s2x,d1');
      a('        move.w #28,d2');
      a('        moveq #1,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('        addq.w #1,ga_s2x');
      a('ga_p2d: move.b #94,d0');
      a('        move.w ga_s2x,d1');
      a('        move.w #28,d2');
      a('        moveq #2,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('        move.w ga_in2,d0');
      a('        andi.w #16,d0');
      a('        beq ga_bul');
      a('        tst.w ga_b2act');
      a('        bne ga_bul');
      a('        move.w #1,ga_b2act');
      a('        move.w ga_s2x,ga_b2x');
      a('        move.w #27,ga_b2y');
    }
    /* lövedékek */
    a('ga_bul: addq.w #1,ga_tick');
    a('        move.w ga_tick,d0');
    a('        andi.w #1,d0');
    a('        bne ga_aliens');
    a('        tst.w ga_bact');
    a('        beq ga_b2');
    a('        jsr ga_erase_bullet');
    a('        subq.w #1,ga_by');
    a('        cmpi.w #2,ga_by');
    a('        blt ga_boff');
    a('        move.w ga_bx,ga_hx');
    a('        move.w ga_by,ga_hy');
    a('        jsr ga_hit_alien');
    a('        tst.w d0');
    a('        bne ga_boff');
    a('        move.b #58,d0');
    a('        move.w ga_bx,d1');
    a('        move.w ga_by,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        bra ga_b2');
    a('ga_boff: move.w #0,ga_bact');
    a('ga_b2:  tst.w ga_b2act');
    a('        beq ga_aliens');
    a('        move.b #32,d0');
    a('        move.w ga_b2x,d1');
    a('        move.w ga_b2y,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        subq.w #1,ga_b2y');
    a('        cmpi.w #2,ga_b2y');
    a('        blt ga_b2off');
    a('        move.w ga_b2x,ga_hx');
    a('        move.w ga_b2y,ga_hy');
    a('        jsr ga_hit_alien');
    a('        tst.w d0');
    a('        bne ga_b2off');
    a('        move.b #58,d0');
    a('        move.w ga_b2x,d1');
    a('        move.w ga_b2y,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        bra ga_aliens');
    a('ga_b2off: move.w #0,ga_b2act');
    /* idegenek mozgása */
    a('ga_aliens: addq.w #1,ga_atick');
    a('        addq.w #1,ga_atick2');
    a('        move.w ga_atick,d0');
    a('        cmp.w ga_apace,d0');
    a('        blt ga_coin');
    a('        move.w #0,ga_atick');
    a('        move.w ga_adir,d0');
    a('        add.w d0,ga_ax');
    a('        cmpi.w #2,ga_ax');
    a('        bge ga_a1');
    a('        move.w #2,ga_ax');
    a('        move.w #1,ga_adir');
    a('        addq.w #1,ga_ay');
    a('ga_a1:  move.w ga_ax,d0');
    a('        addi.w #' + ((colsN - 1) * 4) + ',d0');
    a('        cmpi.w #37,d0');
    a('        ble ga_a2');
    a('        move.w #1,ga_adir');
    a('        neg.w ga_adir');
    a('        addq.w #1,ga_ay');
    a('ga_a2:  jsr ga_draw_aliens');
    a('        move.w ga_ay,d0');
    a('        addi.w #' + rowsN + ',d0');
    a('        cmpi.w #27,d0');
    a('        blt ga_afire');
    a('        jsr ga_hit_ship');       /* leszálltak: életvesztés */
    a('        tst.w d0');
    a('        bne ga_lose');
    a('        jsr ga_setup');
    a('        bra ga_loop');
    a('ga_afire: tst.w ga_eact');
    a('        bne ga_coin');
    a('        move.w #30,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        bne ga_coin');
    a('        move.w #' + colsN + ',d0');
    a('        jsr random');
    a('        lsl.w #2,d0');
    a('        add.w ga_ax,d0');
    a('        move.w d0,ga_ex');
    a('        move.w ga_ay,ga_ey');
    a('        addi.w #' + rowsN + ',ga_ey');
    a('        move.w #1,ga_eact');
    a('ga_coin: tst.w ga_eact');
    a('        beq ga_coin2');
    a('        move.w ga_tick,d0');
    a('        andi.w #1,d0');
    a('        bne ga_coin2');
    a('        move.b #32,d0');
    a('        move.w ga_ex,d1');
    a('        move.w ga_ey,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,ga_ey');
    a('        cmpi.w #29,ga_ey');
    a('        bgt ga_eoff');
    a('        cmpi.w #28,ga_ey');
    a('        bne ga_edraw');
    a('        move.w ga_ex,d0');
    a('        cmp.w ga_sx,d0');
    a('        beq ga_eshot');
    if (twoP) {
      a('        cmp.w ga_s2x,d0');
      a('        beq ga_eshot');
    }
    a('ga_edraw: move.b #42,d0');
    a('        move.w ga_ex,d1');
    a('        move.w ga_ey,d2');
    a('        moveq #3,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        bra ga_coin2');
    a('ga_eoff: move.w #0,ga_eact');
    a('        bra ga_coin2');
    a('ga_eshot: move.w #0,ga_eact');
    a('        jsr ga_hit_ship');
    a('        tst.w d0');
    a('        bne ga_lose');
    a('ga_coin2:');
    if (coins) {
      a('        tst.w ga_cact');
      a('        beq ga_wincheck');
      a('        move.w ga_tick,d0');
      a('        andi.w #3,d0');
      a('        bne ga_wincheck');
      a('        move.b #32,d0');
      a('        move.w ga_cx,d1');
      a('        move.w ga_cy,d2');
      a('        moveq #1,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('        addq.w #1,ga_cy');
      a('        cmpi.w #29,ga_cy');
      a('        bgt ga_coff');
      a('        cmpi.w #28,ga_cy');
      a('        bne ga_cdraw');
      a('        move.w ga_cx,d0');
      a('        cmp.w ga_sx,d0');
      a('        bne ga_cdraw');
      a('        addi.l #25,score');
      a('        jsr sfx_hit');
      a('ga_coff: move.w #0,ga_cact');
      a('        bra ga_wincheck');
      a('ga_cdraw: move.b #36,d0');
      a('        move.w ga_cx,d1');
      a('        move.w ga_cy,d2');
      a('        moveq #2,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
    }
    a('ga_wincheck: tst.w ga_left');
    a('        bne ga_loop');
    if (bonus) {
      a('        cmpi.w #1,ga_wave');
      a('        bne ga_win');
      a('        move.w #2,ga_wave');
      a('        addi.l #100,score');
      a('        jsr sfx_win');
      a('        jsr ga_setup');
      a('        bra ga_loop');
    }
    a('ga_win: moveq #1,d0');
    a('        rts');
    a('ga_lose: moveq #0,d0');
    a('        rts');
    a('ga_quit: moveq #2,d0');
    a('        rts');
    a('ga_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        move.w #20,ga_sx');
    a('        move.w #14,ga_s2x');
    a('        move.w #6,ga_ax');
    a('        move.w #4,ga_ay');
    a('        move.w #1,ga_adir');
    a('        move.w #' + total + ',ga_left');
    a('        move.w #$FFFF,ga_alive');
    if (total > 16) a('        move.w #$FFFF,ga_alive2');
    a('        move.w #0,ga_bact');
    a('        move.w #0,ga_b2act');
    a('        move.w #0,ga_eact');
    a('        move.w #0,ga_cact');
    a('        move.w #0,ga_tick');
    a('        move.w #0,ga_atick');
    a('        move.w ga_wave,d0');
    a('        lsl.w #2,d0');
    a('        move.w #' + Math.max(6, 26 - P.speed * 2) + ',ga_apace');
    a('        sub.w d0,ga_apace');
    a('        jsr ga_draw_aliens');
    a('        jsr ga_draw_ship');
    a('        rts');
    a('ga_erase_ship:');
    a('        move.b #32,d0');
    a('        move.w ga_sx,d1');
    a('        move.w #28,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('ga_draw_ship:');
    a('        move.b #94,d0');
    a('        move.w ga_sx,d1');
    a('        move.w #28,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('ga_erase_bullet:');
    a('        move.b #32,d0');
    a('        move.w ga_bx,d1');
    a('        move.w ga_by,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('ga_hit_ship:'); /* d0=1 ha elfogyott az elet */
    a('        subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq ga_hs1');
    a('        moveq #0,d0');
    a('        rts');
    a('ga_hs1: moveq #1,d0');
    a('        rts');
    a('ga_draw_aliens:');
    a('        move.w #2,ga_dy');
    a('ga_dyl: move.w #2,ga_dx');
    a('ga_dxl: move.b #32,d0');
    a('        move.w ga_dx,d1');
    a('        move.w ga_dy,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,ga_dx');
    a('        cmpi.w #38,ga_dx');
    a('        blt ga_dxl');
    a('        addq.w #1,ga_dy');
    a('        cmpi.w #26,ga_dy');
    a('        blt ga_dyl');
    a('        move.w #0,ga_row');
    a('ga_rl:  move.w #0,ga_col');
    a('ga_cl:  jsr ga_alien_alive');
    a('        tst.w d0');
    a('        beq ga_cnext');
    a('        jsr ga_alien_pos');
    a('        move.b #87,d0');
    a('        move.w ga_px2,d1');
    a('        move.w ga_py2,d2');
    a('        move.w ga_row,d3');
    a('        andi.w #1,d3');
    a('        addq.w #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('ga_cnext: addq.w #1,ga_col');
    a('        move.w ga_col,d0');
    a('        cmpi.w #' + colsN + ',d0');
    a('        blt ga_cl');
    a('        addq.w #1,ga_row');
    a('        move.w ga_row,d0');
    a('        cmpi.w #' + rowsN + ',d0');
    a('        blt ga_rl');
    a('        rts');
    a('ga_alien_pos:'); /* ga_row/ga_col -> ga_px2/ga_py2 */
    a('        move.w ga_col,d0');
    a('        lsl.w #2,d0');
    a('        add.w ga_ax,d0');
    if (wave === 'sine' || wave === 'zigzag') {
      a('        move.w ga_atick2,d1');
      a('        add.w ga_row,d1');
      a('        andi.w #7,d1');
      a('        lea ga_sin,a0');
      a('        move.b (a0,d1.w),d1');
      a('        ext.w d1');
      a('        add.w d1,d0');
    }
    a('        move.w d0,ga_px2');
    a('        move.w ga_ay,d0');
    a('        add.w ga_row,d0');
    a('        move.w d0,ga_py2');
    a('        rts');
    a('ga_alien_alive:'); /* ga_row/ga_col -> d0 */
    a('        move.w ga_row,d0');
    a('        mulu #' + colsN + ',d0');
    a('        add.w ga_col,d0');
    a('        cmpi.w #16,d0');
    a('        bge ga_aa2');
    a('        lea ga_alive,a0');
    a('        bra ga_aa3');
    a('ga_aa2: subi.w #16,d0');
    a('        lea ga_alive2,a0');
    a('ga_aa3: move.w (a0),d1');
    a('        btst d0,d1');
    a('        beq ga_aano');
    a('        moveq #1,d0');
    a('        rts');
    a('ga_aano: moveq #0,d0');
    a('        rts');
    a('ga_hit_alien:'); /* ga_hx/ga_hy -> d0=1 talalat */
    a('        move.w #0,ga_row');
    a('ga_hrl: move.w #0,ga_col');
    a('ga_hcl: jsr ga_alien_alive');
    a('        tst.w d0');
    a('        beq ga_hnext');
    a('        jsr ga_alien_pos');
    a('        move.w ga_px2,d0');
    a('        cmp.w ga_hx,d0');
    a('        bne ga_hnext');
    a('        move.w ga_py2,d0');
    a('        cmp.w ga_hy,d0');
    a('        bne ga_hnext');
    a('        move.w ga_row,d0');
    a('        mulu #' + colsN + ',d0');
    a('        add.w ga_col,d0');
    a('        cmpi.w #16,d0');
    a('        bge ga_hk2');
    a('        lea ga_alive,a0');
    a('        bra ga_hk3');
    a('ga_hk2: subi.w #16,d0');
    a('        lea ga_alive2,a0');
    a('ga_hk3: move.w (a0),d1');
    a('        bclr d0,d1');
    a('        move.w d1,(a0)');
    a('        subq.w #1,ga_left');
    a('        addi.l #20,score');
    a('        jsr sfx_hit');
    a('        move.b #32,d0');
    a('        move.w ga_hx,d1');
    a('        move.w ga_hy,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    if (coins) {
      a('        tst.w ga_cact');
      a('        bne ga_hdone');
      a('        move.w ga_hx,ga_cx');
      a('        move.w ga_hy,ga_cy');
      a('        move.w #1,ga_cact');
    }
    a('ga_hdone: moveq #1,d0');
    a('        rts');
    a('ga_hnext: addq.w #1,ga_col');
    a('        move.w ga_col,d0');
    a('        cmpi.w #' + colsN + ',d0');
    a('        blt ga_hcl');
    a('        addq.w #1,ga_row');
    a('        move.w ga_row,d0');
    a('        cmpi.w #' + rowsN + ',d0');
    a('        blt ga_hrl');
    a('        moveq #0,d0');
    a('        rts');
    a('ga_sin: dc.b 0,1,2,1,0,255,254,255');
    a('        even');
    ['ga_sx','ga_s2x','ga_bx','ga_by','ga_bact','ga_b2x','ga_b2y','ga_b2act',
     'ga_ax','ga_ay','ga_adir','ga_left','ga_alive','ga_alive2','ga_ex','ga_ey',
     'ga_eact','ga_cx','ga_cy','ga_cact','ga_tick','ga_atick','ga_atick2',
     'ga_apace','ga_in','ga_in2','ga_wave','ga_row','ga_col','ga_px2','ga_py2',
     'ga_hx','ga_hy','ga_dx','ga_dy'].forEach(function (v) {
      a(v + ': dc.w 0');
    });
    return buildGame(P, 'Urhajos lovoldozos idegen flottaval',
      ['LODD LE AZ IDEGEN FLOTTAT!', 'O/P MOZGAS, SPACE TUZ'],
      L);
  }

  function tplSnake(p) {
    var P = params(p, 'KIGYO');
    var target = clampInt(p && p.target, 10 + P.difficulty * 2, 5, 60);
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        jsr sn_setup');
    a('sn_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne sn_lose');
    a('        jsr hud_draw');
    a('        jsr read_input');
    a('        move.w d0,sn_in');
    a('        andi.w #32,d0');
    a('        bne sn_quit');
    a('        move.w sn_in,d0');
    a('        andi.w #1,d0');
    a('        beq sn_d1');
    a('        cmpi.w #1,sn_dy');
    a('        beq sn_d1');
    a('        move.w #0,sn_ndx');
    a('        move.w #-1,sn_ndy');
    a('sn_d1:  move.w sn_in,d0');
    a('        andi.w #2,d0');
    a('        beq sn_d2');
    a('        cmpi.w #-1,sn_dy');
    a('        beq sn_d2');
    a('        move.w #0,sn_ndx');
    a('        move.w #1,sn_ndy');
    a('sn_d2:  move.w sn_in,d0');
    a('        andi.w #4,d0');
    a('        beq sn_d3');
    a('        cmpi.w #1,sn_dx');
    a('        beq sn_d3');
    a('        move.w #-1,sn_ndx');
    a('        move.w #0,sn_ndy');
    a('sn_d3:  move.w sn_in,d0');
    a('        andi.w #8,d0');
    a('        beq sn_tick');
    a('        cmpi.w #-1,sn_dx');
    a('        beq sn_tick');
    a('        move.w #1,sn_ndx');
    a('        move.w #0,sn_ndy');
    a('sn_tick: addq.w #1,sn_t');
    a('        move.w sn_t,d0');
    a('        cmp.w sn_pace,d0');
    a('        blt sn_loop');
    a('        move.w #0,sn_t');
    a('        move.w sn_ndx,sn_dx');
    a('        move.w sn_ndy,sn_dy');
    a('        lea sn_sx,a0');
    a('        move.w (a0),d0');
    a('        add.w sn_dx,d0');
    a('        move.w d0,sn_hx');
    a('        lea sn_sy,a0');
    a('        move.w (a0),d0');
    a('        add.w sn_dy,d0');
    a('        move.w d0,sn_hy');
    a('        cmpi.w #3,sn_hx');
    a('        blt sn_dead');
    a('        cmpi.w #36,sn_hx');
    a('        bgt sn_dead');
    a('        cmpi.w #3,sn_hy');
    a('        blt sn_dead');
    a('        cmpi.w #28,sn_hy');
    a('        bgt sn_dead');
    /* onmagaba utkozik? */
    a('        move.w #1,sn_i');
    a('sn_self: move.w sn_i,d0');
    a('        cmp.w sn_len,d0');
    a('        bge sn_move');
    a('        lsl.w #1,d0');
    a('        lea sn_sx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w sn_hx,d1');
    a('        bne sn_snext');
    a('        lea sn_sy,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w sn_hy,d1');
    a('        beq sn_dead');
    a('sn_snext: addq.w #1,sn_i');
    a('        bra sn_self');
    a('sn_move: move.w sn_hx,d0');
    a('        cmp.w sn_fx,d0');
    a('        bne sn_noeat');
    a('        move.w sn_hy,d0');
    a('        cmp.w sn_fy,d0');
    a('        bne sn_noeat');
    a('        addi.l #10,score');
    a('        addq.w #1,sn_len');
    a('        jsr sfx_hit');
    a('        cmpi.w #' + target + ',sn_len');
    a('        bge sn_win');
    a('        jsr sn_food');
    a('        bra sn_shift');
    a('sn_noeat: move.w sn_len,d0');
    a('        subq.w #1,d0');
    a('        lsl.w #1,d0');
    a('        lea sn_sx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea sn_sy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.b #32,d0');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('sn_shift: move.w sn_len,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,sn_i');
    a('sn_shl: tst.w sn_i');
    a('        beq sn_head');
    a('        move.w sn_i,d0');
    a('        lsl.w #1,d0');
    a('        lea sn_sx,a0');
    a('        move.w -2(a0,d0.w),d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea sn_sy,a0');
    a('        move.w -2(a0,d0.w),d1');
    a('        move.w d1,(a0,d0.w)');
    a('        subq.w #1,sn_i');
    a('        bra sn_shl');
    a('sn_head: lea sn_sx,a0');
    a('        move.w sn_hx,(a0)');
    a('        lea sn_sy,a0');
    a('        move.w sn_hy,(a0)');
    a('        jsr sn_draw');
    a('        bra sn_loop');
    a('sn_dead: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq sn_lose');
    a('        jsr sn_setup');
    a('        bra sn_loop');
    a('sn_win: moveq #1,d0');
    a('        rts');
    a('sn_lose: moveq #0,d0');
    a('        rts');
    a('sn_quit: moveq #2,d0');
    a('        rts');
    a('sn_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        moveq #2,d0');
    a('        moveq #2,d1');
    a('        move.w #36,d2');
    a('        move.w #28,d3');
    a('        jsr draw_border');
    a('        move.w #5,sn_len');
    a('        move.w #1,sn_dx');
    a('        move.w #0,sn_dy');
    a('        move.w #1,sn_ndx');
    a('        move.w #0,sn_ndy');
    a('        move.w #0,sn_t');
    a('        move.w #0,sn_i');
    a('sn_init: move.w #20,d0');
    a('        sub.w sn_i,d0');
    a('        move.w sn_i,d1');
    a('        lsl.w #1,d1');
    a('        lea sn_sx,a0');
    a('        move.w d0,(a0,d1.w)');
    a('        lea sn_sy,a0');
    a('        move.w #15,(a0,d1.w)');
    a('        addq.w #1,sn_i');
    a('        cmpi.w #5,sn_i');
    a('        blt sn_init');
    a('        jsr sn_food');
    a('        jsr sn_draw');
    a('        rts');
    a('sn_food:');
    a('        move.w #30,d0');
    a('        jsr random');
    a('        addi.w #4,d0');
    a('        move.w d0,sn_fx');
    a('        move.w #22,d0');
    a('        jsr random');
    a('        addi.w #4,d0');
    a('        move.w d0,sn_fy');
    a('        move.b #42,d0');
    a('        move.w sn_fx,d1');
    a('        move.w sn_fy,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('sn_draw:');
    a('        move.w #0,sn_i');
    a('sn_drl: move.w sn_i,d0');
    a('        cmp.w sn_len,d0');
    a('        bge sn_drd');
    a('        lsl.w #1,d0');
    a('        lea sn_sx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea sn_sy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        tst.w sn_i');
    a('        bne sn_body');
    a('        move.b #64,d0');
    a('        moveq #1,d3');
    a('        bra sn_put');
    a('sn_body: move.b #79,d0');
    a('        moveq #2,d3');
    a('sn_put: moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,sn_i');
    a('        bra sn_drl');
    a('sn_drd: rts');
    a('sn_len: dc.w 5');
    a('sn_dx: dc.w 1');
    a('sn_dy: dc.w 0');
    a('sn_ndx: dc.w 1');
    a('sn_ndy: dc.w 0');
    a('sn_in: dc.w 0');
    a('sn_t: dc.w 0');
    a('sn_pace: dc.w ' + Math.max(2, pace(P.speed, 12)));
    a('sn_hx: dc.w 0');
    a('sn_hy: dc.w 0');
    a('sn_fx: dc.w 0');
    a('sn_fy: dc.w 0');
    a('sn_i: dc.w 0');
    a('sn_sx: ds.w 128');
    a('sn_sy: ds.w 128');
    return buildGame(P, 'Kigyo csillaggyujtessel',
      ['EDD MEG A CSILLAGOKAT, NOJJ!', 'QAOP / NYILAK / JOYSTICK'],
      L);
  }

  function tplBreakout(p) {
    var P = params(p, 'FALBONTO');
    var brickRows = [];
    var patterns = ['================', '== == == == == =', '================',
                    '= == == == == =='];
    var bricks = 0;
    patterns.forEach(function (r) {
      var row = '    ';
      for (var i = 0; i < 16; i++) row += r[i] + ' ';
      row += '    ';
      brickRows.push(row);
      for (var j = 0; j < r.length; j++) if (r[j] === '=') bricks++;
    });
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        move.w #' + bricks + ',br_left');
    a('        jsr br_setup');
    a('br_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne br_lose');
    a('        jsr hud_draw');
    a('        jsr read_input');
    a('        move.w d0,br_in');
    a('        andi.w #32,d0');
    a('        bne br_quit');
    a('        move.w br_in,d0');
    a('        andi.w #4,d0');
    a('        beq br_r1');
    a('        cmpi.w #2,br_px');
    a('        ble br_r1');
    a('        jsr br_erase_paddle');
    a('        subq.w #1,br_px');
    a('br_r1:  move.w br_in,d0');
    a('        andi.w #8,d0');
    a('        beq br_r2');
    a('        cmpi.w #33,br_px');
    a('        bge br_r2');
    a('        jsr br_erase_paddle');
    a('        addq.w #1,br_px');
    a('br_r2:  jsr br_draw_paddle');
    a('        addq.w #1,br_t');
    a('        move.w br_t,d0');
    a('        cmp.w br_pace,d0');
    a('        blt br_loop');
    a('        move.w #0,br_t');
    a('        move.b #32,d0');
    a('        move.w br_bx,d1');
    a('        move.w br_by,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        move.w br_dx,d0');
    a('        add.w d0,br_bx');
    a('        move.w br_dy,d0');
    a('        add.w d0,br_by');
    a('        cmpi.w #2,br_bx');
    a('        bge br_w1');
    a('        move.w #2,br_bx');
    a('        neg.w br_dx');
    a('br_w1:  cmpi.w #37,br_bx');
    a('        ble br_w2');
    a('        move.w #37,br_bx');
    a('        neg.w br_dx');
    a('br_w2:  cmpi.w #2,br_by');
    a('        bge br_w3');
    a('        move.w #2,br_by');
    a('        neg.w br_dy');
    a('br_w3:  cmpi.w #28,br_by');
    a('        bne br_brick');
    a('        move.w br_bx,d0');
    a('        cmp.w br_px,d0');
    a('        blt br_brick');
    a('        move.w br_px,d1');
    a('        addi.w #4,d1');
    a('        cmp.w d1,d0');
    a('        bgt br_brick');
    a('        move.w #-1,br_dy');
    a('        jsr sfx_hit');
    a('br_brick: move.w br_bx,d0');
    a('        move.w br_by,d1');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');
    a('        bne br_drawball');
    a('        move.w br_bx,d0');
    a('        move.w br_by,d1');
    a('        move.b #32,d2');
    a('        jsr map_set');
    a('        subq.w #1,br_left');
    a('        addi.l #10,score');
    a('        neg.w br_dy');
    a('        jsr sfx_hit');
    a('        tst.w br_left');
    a('        beq br_win');
    a('br_drawball: cmpi.w #30,br_by');
    a('        bge br_dead');
    a('        move.b #79,d0');
    a('        move.w br_bx,d1');
    a('        move.w br_by,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        bra br_loop');
    a('br_dead: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq br_lose');
    a('        jsr br_ball_reset');
    a('        bra br_loop');
    a('br_win: moveq #1,d0');
    a('        rts');
    a('br_lose: moveq #0,d0');
    a('        rts');
    a('br_quit: moveq #2,d0');
    a('        rts');
    a('br_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea br_map,a0');
    a('        move.w #36,d0');
    a('        move.w #4,d1');
    a('        move.w #2,d2');
    a('        move.w #4,d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #18,br_px');
    a('        jsr br_draw_paddle');
    a('        jsr br_ball_reset');
    a('        rts');
    a('br_ball_reset:');
    a('        move.w #20,br_bx');
    a('        move.w #20,br_by');
    a('        move.w #1,br_dx');
    a('        move.w #-1,br_dy');
    a('        move.w #0,br_t');
    a('        rts');
    a('br_erase_paddle:');
    a('        move.w #0,br_i');
    a('br_epl: move.b #32,d0');
    a('        move.w br_px,d1');
    a('        add.w br_i,d1');
    a('        move.w #28,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,br_i');
    a('        cmpi.w #5,br_i');
    a('        blt br_epl');
    a('        rts');
    a('br_draw_paddle:');
    a('        move.w #0,br_i');
    a('br_dpl: move.b #61,d0');
    a('        move.w br_px,d1');
    a('        add.w br_i,d1');
    a('        move.w #28,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,br_i');
    a('        cmpi.w #5,br_i');
    a('        blt br_dpl');
    a('        rts');
    mapAsm('br_map', brickRows).forEach(function (l) { a(l); });
    a('        even');
    a('br_px: dc.w 18');
    a('br_bx: dc.w 20');
    a('br_by: dc.w 20');
    a('br_dx: dc.w 1');
    a('br_dy: dc.w -1');
    a('br_in: dc.w 0');
    a('br_t: dc.w 0');
    a('br_pace: dc.w ' + Math.max(1, pace(P.speed, 8)));
    a('br_left: dc.w 0');
    a('br_i: dc.w 0');
    return buildGame(P, 'Falbonto utovel, tegla-sorokkal',
      ['BONTSD LE A FALAT!', 'O/P MOZGATJA AZ UTOT'],
      L);
  }

  function tplAutos(p) {
    var P = params(p, 'AUTOS');
    var goal = clampInt(p && p.distance, 300, 50, 5000);
    var L = [];
    function a(s) { L.push(s); }
    /* --- v9.4.28 render-segedek: pixel primitiv hivasok --- */
    function setv(v, val) { a('        move.w #' + val + ',' + v); }
    function mov(dst, src) {
      if (typeof src === 'number') a('        move.w #' + src + ',' + dst);
      else a('        move.w ' + src + ',' + dst);
    }
    function movAdd(dst, src, delta) {
      if (!delta) { mov(dst, src); return; }
      mov('d0', src);
      a('        ' + (delta > 0 ? 'addi' : 'subi') + '.w #' +
        Math.abs(delta) + ',d0');
      a('        move.w d0,' + dst);
    }
    function movMulDiv(dst, src, m, d) {
      mov('d0', src);
      a('        mulu #' + m + ',d0');
      if (d > 1) a('        divu #' + d + ',d0');
      a('        move.w d0,' + dst);
    }
    function rectC(x, y, w, h, c) {
      a('        move.w #' + x + ',bl_x');
      a('        move.w #' + y + ',bl_y');
      a('        move.w #' + w + ',bl_w');
      a('        move.w #' + h + ',bl_h');
      a('        move.w #' + c + ',bl_col');
      a('        jsr blit_rect');
    }
    a('game_start:');
    a('        jsr au_setup');
    a('au_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne au_lose');
    a('        jsr hud_draw');
    a('        lea s_dist,a0');
    a('        move.w #1,d1');
    a('        move.w #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w au_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        jsr read_input');
    a('        move.w d0,au_in');
    a('        andi.w #32,d0');
    a('        bne au_quit');
    a('        move.w au_in,d0');
    a('        andi.w #4,d0');
    a('        beq au_r1');
    a('        subq.w #1,au_cx');
    a('au_r1:  move.w au_in,d0');
    a('        andi.w #8,d0');
    a('        beq au_r2');
    a('        addq.w #1,au_cx');
    a('au_r2:  move.w au_in,d0');
    a('        andi.w #1,d0');
    a('        beq au_r3');
    a('        cmpi.w #20,au_cy');
    a('        ble au_r3');
    a('        subq.w #1,au_cy');
    a('au_r3:  move.w au_in,d0');
    a('        andi.w #2,d0');
    a('        beq au_tick');
    a('        cmpi.w #28,au_cy');
    a('        bge au_tick');
    a('        addq.w #1,au_cy');
    a('au_tick: addq.w #1,au_t');
    a('        move.w au_t,d0');
    a('        cmp.w au_pace,d0');
    a('        blt au_draw');
    a('        move.w #0,au_t');
    a('        addq.w #1,au_dist');
    a('        addi.l #1,score');
    a('        cmpi.w #' + goal + ',au_dist');
    a('        bge au_win');
    /* görgetés: sorok lefelé, új felső sor */
    a('        move.w #26,au_i');
    a('au_shl: move.w au_i,d0');
    a('        lsl.w #1,d0');
    a('        lea au_off,a0');
    a('        move.w -2(a0,d0.w),d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea au_obs,a0');
    a('        move.w -2(a0,d0.w),d1');
    a('        move.w d1,(a0,d0.w)');
    a('        subq.w #1,au_i');
    a('        tst.w au_i');
    a('        bgt au_shl');
    a('        move.w #3,d0');
    a('        jsr random');
    a('        subq.w #1,d0');
    a('        add.w au_off,d0');
    a('        cmpi.w #8,d0');
    a('        bge au_o1');
    a('        move.w #8,d0');
    a('au_o1:  cmpi.w #20,d0');
    a('        ble au_o2');
    a('        move.w #20,d0');
    a('au_o2:  move.w d0,au_off');
    a('        move.w #-1,au_obs');
    a('        move.w #6,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        bne au_draw');
    a('        move.w #10,d0');
    a('        jsr random');
    a('        addi.w #1,d0');
    a('        add.w au_off,d0');
    a('        move.w d0,au_obs');
    a('au_draw: jsr au_render');
    /* ütközés: autó sora = au_cy, sorindex au_cy-2 */
    a('        move.w au_cy,d0');
    a('        subq.w #2,d0');
    a('        lsl.w #1,d0');
    a('        lea au_off,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w au_cx,d2');
    a('        cmp.w d1,d2');
    a('        ble au_crash');
    a('        addi.w #11,d1');
    a('        cmp.w d1,d2');
    a('        bge au_crash');
    a('        lea au_obs,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w au_cx,d1');
    a('        beq au_crash');
    a('        bra au_loop');
    a('au_crash: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq au_lose');
    a('        jsr au_setup');
    a('        bra au_loop');
    a('au_win: moveq #1,d0');
    a('        rts');
    a('au_lose: moveq #0,d0');
    a('        rts');
    a('au_quit: moveq #2,d0');
    a('        rts');
    a('au_setup:');
    a('        move.w #0,au_cxcur');
    a('        move.w #0,au_cycur');
    a('        jsr cls');
    a('        move.w #0,au_dist');
    a('        move.w #20,au_cx');
    a('        move.w #26,au_cy');
    a('        move.w #0,au_t');
    a('        move.w #0,au_i');
    a('au_init: move.w au_i,d0');
    a('        lsl.w #1,d0');
    a('        lea au_off,a0');
    a('        move.w #14,(a0,d0.w)');
    a('        lea au_obs,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('        addq.w #1,au_i');
    a('        cmpi.w #27,au_i');
    a('        blt au_init');
    a('        jsr au_render');
    a('        rts');
    /* ---------- rajzolas (v9.4.28: felulnezetes, pixel reszletek) ----------
       Ut/fu savok blitterrel, aszfalt-textura pontokkal, fak/bokrok
       korongokkal, auto trapéz/rect darabokbol. A vilag au_t alapjan
       pixel-finoman gorog (au_soff), az auto is siman mozog. */
    function vAdd(dst, src, src2) {
      mov('d0', src);
      if (typeof src2 === 'number') {
        if (src2) a('        ' + (src2 > 0 ? 'addi' : 'subi') + '.w #' +
          Math.abs(src2) + ',d0');
      } else a('        add.w ' + src2 + ',d0');
      mov(dst, 'd0');
    }
    function vSub(dst, src, src2) {
      mov('d0', src);
      if (typeof src2 === 'number') {
        if (src2) a('        ' + (src2 > 0 ? 'subi' : 'addi') + '.w #' +
          Math.abs(src2) + ',d0');
      } else a('        sub.w ' + src2 + ',d0');
      mov(dst, 'd0');
    }
    a('au_render:');
    /* gorgetesi eltolas 0..7 px */
    a('        move.w au_t,d0');
    a('        lsl.w #3,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu au_pace,d0');
    a('        andi.w #$FF,d0');
    a('        move.w d0,au_soff');
    a('        move.w #0,au_i');
    a('au_rl: move.w au_i,d0');
    a('        lsl.w #1,d0');
    a('        lea au_off,a0');
    a('        move.w (a0,d0.w),au_roff');
    a('        move.w au_i,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #16,d0');
    a('        add.w au_soff,d0');
    a('        move.w d0,au_ry');
    vSub('au_world', 'au_dist', 'au_i');
    a('        move.w au_i,d0');
    a('        sub.w au_dist,d0');
    a('        andi.w #1,d0');
    a('        move.w d0,au_phase');
    a('        jsr au_rowbands');
    a('        tst.w au_i');
    a('        bne au_q1');
    movAdd('au_ry', 'au_ry', -8);      /* felso kiterjesztes */
    a('        jsr au_rowbands');
    movAdd('au_ry', 'au_ry', 8);
    a('au_q1: cmpi.w #26,au_i');
    a('        bne au_q2');
    movAdd('au_ry', 'au_ry', 8);       /* also kiterjesztes */
    a('        jsr au_rowbands');
    movAdd('au_ry', 'au_ry', -8);
    /* kozepvonali csik minden masodik vilag-sorban */
    a('au_q2: move.w au_world,d0');
    a('        andi.w #1,d0');
    a('        bne au_q3');
    a('        move.w au_roff,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #46,d0');
    a('        move.w d0,au_gx');
    movAdd('au_gy', 'au_ry', 1);
    setv('au_gw', 4); setv('au_gh', 6); setv('au_gc', 7);
    a('        jsr au_rect');
    /* aszfalt-textura: determinisztikus pontok */
    a('au_q3: move.w au_world,d0');
    a('        mulu #37,d0');
    a('        addi.w #13,d0');
    a('        andi.w #63,d0');
    a('        move.w d0,au_hash');
    a('        move.w au_roff,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #12,d0');
    a('        add.w au_hash,d0');
    a('        move.w d0,au_gx');
    a('        move.w au_hash,d0');
    a('        lsr.w #3,d0');
    a('        andi.w #7,d0');
    a('        add.w au_ry,d0');
    a('        move.w d0,au_gy');
    setv('au_gc', 6);
    a('        jsr au_plot');
    /* fu-textura / virag az ut szelen */
    a('        move.w au_world,d0');
    a('        mulu #29,d0');
    a('        addi.w #3,d0');
    a('        andi.w #31,d0');
    a('        move.w d0,au_hash');
    a('        move.w au_world,d0');
    a('        andi.w #1,d0');
    a('        bne au_q4');
    movAdd('au_gx', 'au_hash', 8);
    a('        bra au_q5');
    a('au_q4:');
    movAdd('au_gx', 'au_hash', 272);
    a('au_q5: move.w au_hash,d0');
    a('        lsr.w #2,d0');
    a('        andi.w #7,d0');
    a('        add.w au_ry,d0');
    a('        move.w d0,au_gy');
    setv('au_gc', 12);
    a('        tst.w au_hash');
    a('        bne au_q6');
    setv('au_gc', 11);                 /* virag */
    a('au_q6: jsr au_plot');
    a('        addq.w #1,au_i');
    a('        cmpi.w #27,au_i');
    a('        blt au_rl');
    /* masodik menet: fak, bokrok, akadalyok */
    a('        move.w #0,au_i');
    a('au_ol: move.w au_i,d0');
    a('        lsl.w #1,d0');
    a('        lea au_off,a0');
    a('        move.w (a0,d0.w),au_roff');
    a('        lea au_obs,a0');
    a('        move.w (a0,d0.w),au_robs');
    a('        move.w au_i,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #20,d0');
    a('        add.w au_soff,d0');
    a('        move.w d0,au_ocy');
    vSub('au_world', 'au_dist', 'au_i');
    a('        move.w au_world,d0');
    a('        andi.w #31,d0');
    a('        move.w d0,au_hash');
    a('        tst.w au_hash');
    a('        bne au_w1');
    setv('au_ocx', 30);
    a('        jsr au_tree');
    a('        bra au_w5');
    a('au_w1: cmpi.w #16,au_hash');
    a('        bne au_w2');
    setv('au_ocx', 290);
    a('        jsr au_tree');
    a('        bra au_w5');
    a('au_w2: cmpi.w #8,au_hash');
    a('        bne au_w3');
    setv('au_ocx', 54);
    a('        jsr au_bush');
    a('        bra au_w5');
    a('au_w3: cmpi.w #24,au_hash');
    a('        bne au_w5');
    setv('au_ocx', 266);
    a('        jsr au_bush');
    a('au_w5: tst.w au_robs');
    a('        bmi au_w6');
    a('        jsr au_obst');
    a('au_w6: addq.w #1,au_i');
    a('        cmpi.w #27,au_i');
    a('        blt au_ol');
    /* also muszerfal: haladasjelzo */
    rectC(0, 240, 20, 16, 15);
    rectC(0, 240, 20, 3, 4);
    setv('au_gx', 16); setv('au_gy', 247);
    setv('au_gw', 288); setv('au_gh', 5); setv('au_gc', 6);
    a('        jsr au_rect');
    movMulDiv('au_tmp', 'au_dist', 288, goal);
    a('        cmpi.w #288,au_tmp');
    a('        ble au_p1');
    setv('au_tmp', 288);
    a('au_p1: tst.w au_tmp');
    a('        beq au_p2');
    setv('au_gx', 16); setv('au_gy', 247);
    mov('au_gw', 'au_tmp'); setv('au_gh', 5); setv('au_gc', 12);
    a('        jsr au_blit');
    a('au_p2: jsr au_car');
    /* HUD ujrarajzolas (a gorgo sav felulirhatta) */
    rectC(0, 8, 20, 8, 0);
    a('        lea s_dist,a0');
    a('        move.w #1,d1');
    a('        move.w #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w au_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        rts');
    /* egy utsáv: fu oldalak, padka, szelvonal, aszfalt (blitter) */
    a('au_rowbands:');
    function bandPiece(cellDelta, dy, gw, h, c) {
      if (cellDelta === null) setv('au_gx', 0);
      else {
        a('        move.w au_roff,d0');
        if (cellDelta) a('        ' + (cellDelta > 0 ? 'addi' : 'subi') +
          '.w #' + Math.abs(cellDelta) + ',d0');
        a('        lsl.w #3,d0');
        a('        move.w d0,au_gx');
      }
      movAdd('au_gy', 'au_ry', dy);
      if (gw === 'grassL') {
        a('        move.w au_roff,d0');
        a('        addq.w #2,d0');
        a('        lsl.w #3,d0');
        a('        move.w d0,au_gw');
      } else if (gw === 'grassR') {
        a('        move.w #320,d0');
        a('        sub.w au_gx,d0');
        a('        move.w d0,au_gw');
      } else setv('au_gw', gw);
      setv('au_gh', h);
      if (typeof c === 'number') setv('au_gc', c); else mov('au_gc', c);
      a('        jsr au_blit');
    }
    bandPiece(null, 0, 'grassL', 8, 5);        /* bal fu */
    bandPiece(11, 0, 'grassR', 8, 5);         /* jobb fu */
    a('        tst.w au_phase');
    a('        beq au_rb1');
    bandPiece(null, 5, 'grassL', 3, 12);       /* vilagos fucsik */
    bandPiece(11, 5, 'grassR', 3, 12);
    a('au_rb1:');
    setv('au_tmp', 4);                         /* padka piros */
    a('        tst.w au_phase');
    a('        beq au_rb2');
    setv('au_tmp', 14);                        /* padka feher */
    a('au_rb2:');
    bandPiece(-1, 0, 16, 8, 'au_tmp');         /* bal padka */
    bandPiece(11, 0, 16, 8, 'au_tmp');         /* jobb padka */
    bandPiece(0, 0, 16, 8, 14);                /* bal szelvonal */
    bandPiece(10, 0, 16, 8, 14);               /* jobb szelvonal */
    bandPiece(1, 0, 80, 8, 15);                /* aszfalt */
    a('        rts');
    /* --- altalanos darab-rajzolok au_g* valtozokbol --- */
    a('au_rect: move.w au_gx,px_x');
    a('        move.w au_gy,px_y');
    a('        move.w au_gw,px_w');
    a('        move.w au_gh,px_h');
    a('        move.w au_gc,px_col');
    a('        move.w #0,px_mode');
    a('        bra rect_px');
    a('au_drect: move.w au_gx,px_x');
    a('        move.w au_gy,px_y');
    a('        move.w au_gw,px_w');
    a('        move.w au_gh,px_h');
    a('        move.w au_gc,px_col');
    a('        move.w au_gc2,px_col2');
    a('        move.w #1,px_mode');
    a('        jsr rect_px');
    a('        move.w #0,px_mode');
    a('        rts');
    a('au_trap: move.w au_gx,tr_cx');
    a('        move.w au_gy,tr_y');
    a('        move.w au_gh,tr_h');
    a('        move.w au_gw,tr_wt');
    a('        move.w au_gw2,tr_wb');
    a('        move.w au_gc,tr_col');
    a('        bra trap_px');
    a('au_disc: move.w au_gx,px_x');
    a('        move.w au_gy,px_y');
    a('        move.w au_gw,px_w');
    a('        move.w au_gc,px_col');
    a('        bra disc_px');
    a('au_line: move.w au_gx,ln_x0');
    a('        move.w au_gy,ln_y0');
    a('        move.w au_gx2,ln_x1');
    a('        move.w au_gy2,ln_y1');
    a('        move.w au_gc,ln_col');
    a('        bra line_px');
    a('au_plot: move.w au_gx,d0');
    a('        move.w au_gy,d1');
    a('        move.w au_gc,d2');
    a('        bra plot_px');
    a('au_blit: tst.w au_gx');
    a('        bge au_bq1');
    a('        move.w #0,au_gx');
    a('au_bq1: tst.w au_gy');
    a('        bge au_bq2');
    a('        move.w #0,au_gy');
    a('au_bq2: cmpi.w #1,au_gw');
    a('        bge au_bq3');
    a('        move.w #1,au_gw');
    a('au_bq3: cmpi.w #1,au_gh');
    a('        bge au_bq4');
    a('        move.w #1,au_gh');
    a('au_bq4: move.w au_gx,d0');
    a('        lsr.w #3,d0');
    a('        cmpi.w #39,d0');
    a('        ble au_bq5');
    a('        move.w #39,d0');
    a('au_bq5: move.w d0,bl_x');
    a('        move.w au_gy,bl_y');
    a('        move.w au_gw,d0');
    a('        addi.w #15,d0');
    a('        lsr.w #4,d0');
    a('        move.w d0,bl_w');
    a('        move.w bl_x,d0');
    a('        add.w bl_w,d0');
    a('        cmpi.w #40,d0');
    a('        ble au_bq6');
    a('        move.w #40,d0');
    a('        sub.w bl_x,d0');
    a('        move.w d0,bl_w');
    a('au_bq6: move.w au_gh,bl_h');
    a('        move.w au_gc,bl_col');
    a('        bra blit_rect');
    /* fa felulnezetbol: arnyek + lombkorona korongok + torzs */
    a('au_tree:');
    function discRel(dx, dy, r, c) {
      movAdd('au_gx', 'au_ocx', dx);
      movAdd('au_gy', 'au_ocy', dy);
      setv('au_gw', r); setv('au_gc', c);
      a('        jsr au_disc');
    }
    discRel(4, 4, 10, 0);
    discRel(0, 0, 10, 5);
    discRel(-3, -3, 6, 12);
    discRel(0, 0, 2, 13);
    function plotRel(dx, dy, c) {
      movAdd('au_gx', 'au_ocx', dx);
      movAdd('au_gy', 'au_ocy', dy);
      setv('au_gc', c);
      a('        jsr au_plot');
    }
    plotRel(-6, 2, 4);
    plotRel(5, -5, 4);
    plotRel(2, 7, 4);
    a('        rts');
    a('au_bush:');
    discRel(3, 3, 5, 0);
    discRel(0, 0, 5, 12);
    plotRel(3, 1, 11);
    plotRel(-4, 3, 11);
    a('        rts');
    /* akadaly: bojya / barikad / olajfolt (au_robs cella) */
    a('au_obst: move.w au_robs,d0');
    a('        lsl.w #3,d0');
    a('        addq.w #4,d0');
    a('        move.w d0,au_ocx');
    movAdd('au_ocy', 'au_ry', 8);      /* talp az utsáv aljan */
    a('        move.w au_world,d0');
    a('        andi.w #3,d0');
    a('        cmpi.w #2,d0');
    a('        beq au_obbar');
    a('        cmpi.w #3,d0');
    a('        beq au_oboil');
    /* forgalmi bojya */
    movAdd('au_gx', 'au_ocx', -8);
    movAdd('au_gy', 'au_ocy', -3);
    setv('au_gw', 16); setv('au_gh', 3); setv('au_gc', 0);
    a('        jsr au_rect');          /* arnyek/talp */
    movAdd('au_gx', 'au_ocx', -8);
    movAdd('au_gy', 'au_ocy', -3);
    setv('au_gw', 16); setv('au_gh', 3); setv('au_gc', 4);
    a('        jsr au_rect');
    mov('au_gx', 'au_ocx');
    movAdd('au_gy', 'au_ocy', -15);
    setv('au_gw', 2); setv('au_gh', 13); setv('au_gw2', 14);
    setv('au_gc', 8);
    a('        jsr au_trap');          /* kup */
    movAdd('au_gx', 'au_ocx', -4);
    movAdd('au_gy', 'au_ocy', -9);
    setv('au_gw', 8); setv('au_gh', 3); setv('au_gc', 14);
    a('        jsr au_rect');          /* feher csik */
    mov('au_gx', 'au_ocx');
    movAdd('au_gy', 'au_ocy', -15);
    setv('au_gw', 2); setv('au_gc', 7);
    a('        jsr au_disc');          /* csucs */
    a('        rts');
    /* barikad csikos tablaval */
    a('au_obbar:');
    movAdd('au_gx', 'au_ocx', -11);
    movAdd('au_gy', 'au_ocy', -8);
    setv('au_gw', 3); setv('au_gh', 8); setv('au_gc', 15);
    a('        jsr au_rect');
    movAdd('au_gx', 'au_ocx', 8);
    movAdd('au_gy', 'au_ocy', -8);
    setv('au_gw', 3); setv('au_gh', 8); setv('au_gc', 15);
    a('        jsr au_rect');
    movAdd('au_gx', 'au_ocx', -13);
    movAdd('au_gy', 'au_ocy', -17);
    setv('au_gw', 26); setv('au_gh', 10); setv('au_gc', 14);
    a('        jsr au_rect');          /* tabla */
    for (var bi2 = 0; bi2 < 3; bi2++) {
      movAdd('au_gx', 'au_ocx', -11 + bi2 * 8);
      movAdd('au_gy', 'au_ocy', -9);
      movAdd('au_gx2', 'au_ocx', -7 + bi2 * 8);
      movAdd('au_gy2', 'au_ocy', -15);
      setv('au_gc', 4);
      a('        jsr au_line');        /* piros csik */
    }
    mov('au_gx', 'au_ocx');
    movAdd('au_gy', 'au_ocy', -20);
    setv('au_gw', 3); setv('au_gc', 8);
    a('        move.w au_t,d0');
    a('        andi.w #2,d0');
    a('        beq au_obb1');
    setv('au_gc', 4);
    a('au_obb1: jsr au_disc');         /* villogo lampa */
    a('        rts');
    /* olajfolt csillanassal */
    a('au_oboil:');
    mov('au_gx', 'au_ocx');
    movAdd('au_gy', 'au_ocy', -4);
    setv('au_gw', 8); setv('au_gc', 0);
    a('        jsr au_disc');
    movAdd('au_gx', 'au_ocx', -2);
    movAdd('au_gy', 'au_ocy', -6);
    setv('au_gw', 5); setv('au_gc', 6);
    a('        jsr au_disc');
    movAdd('au_gx', 'au_ocx', -5);
    movAdd('au_gy', 'au_ocy', -7);
    movAdd('au_gx2', 'au_ocx', 3);
    movAdd('au_gy2', 'au_ocy', -3);
    setv('au_gc', 10);
    a('        jsr au_line');
    a('        rts');
    /* jatekos auto felulnezetbol, reszletesen, sima mozgas */
    a('au_car:');
    a('        move.w au_cx,d0');
    a('        lsl.w #3,d0');
    a('        addq.w #4,d0');
    a('        move.w d0,au_tmp');    /* cel x */
    a('        tst.w au_cxcur');
    a('        bne au_csm1');
    a('        move.w au_tmp,au_cxcur');
    a('au_csm1: move.w au_cxcur,d0');
    a('        cmp.w au_tmp,d0');
    a('        beq au_csm4');
    a('        blt au_csm2');
    a('        subi.w #4,au_cxcur');
    a('        move.w au_cxcur,d0');
    a('        cmp.w au_tmp,d0');
    a('        bge au_csm4');
    a('        move.w au_tmp,au_cxcur');
    a('        bra au_csm4');
    a('au_csm2: addi.w #4,au_cxcur');
    a('        move.w au_cxcur,d0');
    a('        cmp.w au_tmp,d0');
    a('        ble au_csm4');
    a('        move.w au_tmp,au_cxcur');
    a('au_csm4: move.w au_cy,d0');
    a('        lsl.w #3,d0');
    a('        addq.w #4,d0');
    a('        move.w d0,au_tmp');    /* cel y */
    a('        tst.w au_cycur');
    a('        bne au_csm5');
    a('        move.w au_tmp,au_cycur');
    a('au_csm5: move.w au_cycur,d0');
    a('        cmp.w au_tmp,d0');
    a('        beq au_csm8');
    a('        blt au_csm6');
    a('        subi.w #4,au_cycur');
    a('        move.w au_cycur,d0');
    a('        cmp.w au_tmp,d0');
    a('        bge au_csm8');
    a('        move.w au_tmp,au_cycur');
    a('        bra au_csm8');
    a('au_csm6: addi.w #4,au_cycur');
    a('        move.w au_cycur,d0');
    a('        cmp.w au_tmp,d0');
    a('        ble au_csm8');
    a('        move.w au_tmp,au_cycur');
    a('au_csm8: move.w au_cxcur,au_ocx');
    a('        move.w au_cycur,au_ocy');
    a('        move.w #0,au_tmp');    /* kormany-doles */
    a('        move.w au_in,d0');
    a('        andi.w #4,d0');
    a('        beq au_ct1');
    a('        move.w #-2,au_tmp');
    a('au_ct1: move.w au_in,d0');
    a('        andi.w #8,d0');
    a('        beq au_ct2');
    a('        move.w #2,au_tmp');
    a('au_ct2:');
    function carRect(dx, dy, w, h, c, tilt) {
      if (tilt) {
        mov('d0', 'au_ocx');
        a('        add.w au_tmp,d0');
        if (dx) a('        ' + (dx > 0 ? 'addi' : 'subi') + '.w #' +
          Math.abs(dx) + ',d0');
        mov('au_gx', 'd0');
      } else movAdd('au_gx', 'au_ocx', dx);
      movAdd('au_gy', 'au_ocy', dy);
      setv('au_gw', w); setv('au_gh', h); setv('au_gc', c);
      a('        jsr au_rect');
    }
    function carTrap(dx, dy, h, wt, wb, c) {
      movAdd('au_gx', 'au_ocx', dx);
      movAdd('au_gy', 'au_ocy', dy);
      setv('au_gh', h); setv('au_gw', wt); setv('au_gw2', wb);
      setv('au_gc', c);
      a('        jsr au_trap');
    }
    /* arnyek */
    movAdd('au_gx', 'au_ocx', -9);
    movAdd('au_gy', 'au_ocy', -15);
    setv('au_gw', 24); setv('au_gh', 34);
    setv('au_gc', 0);
    a('        jsr au_blit');
    /* kerekek */
    carRect(-14, -13, 5, 9, 15);
    carRect(9, -13, 5, 9, 15);
    carRect(-14, 8, 5, 9, 15);
    carRect(9, 8, 5, 9, 15);
    /* karosszeria: orr-trapéz, torzs, hat-trapéz */
    carTrap(0, -18, 8, 12, 24, 4);
    carRect(-12, -11, 24, 26, 4);
    carTrap(0, 14, 6, 24, 16, 4);
    carRect(8, -11, 4, 26, 8);        /* oldalso feny */
    carRect(-3, -17, 6, 35, 14);      /* verseny csik */
    /* szelvedo, teto, hatso ablak (kormany-dolessel) */
    carRect(-9, -9, 18, 7, 10, true);
    carRect(-9, -2, 18, 12, 4, true);
    carRect(-3, -2, 6, 12, 14, true);
    carRect(-8, 10, 16, 5, 10, true);
    carRect(-14, -8, 4, 3, 15, true); /* tukrok */
    carRect(10, -8, 4, 3, 15, true);
    /* spoiler + lampak + kipufogo */
    carRect(-13, 16, 26, 4, 15);
    carRect(-10, -17, 5, 3, 7);
    carRect(5, -17, 5, 3, 7);
    carRect(-10, 18, 5, 2, 11);
    carRect(5, 18, 5, 2, 11);
    carRect(6, 19, 4, 2, 14);
    a('        rts');
    a('s_dist: dc.b "TAV ",0');
    a('        even');
    a('au_pace: dc.w ' + Math.max(1, pace(P.speed, 9)));
    ['cx','cy','in','t','dist','i','j','roff','robs','soff','ry','world',
     'hash','gx','gy','gw','gh','gc','gc2','gw2','gx2','gy2','cxcur',
     'cycur','ocx','ocy','phase','tmp','tmp2']
      .forEach(function (v) { a('au_' + v + ': dc.w 0'); });
    a('au_off: ds.w 27');
    a('au_obs: ds.w 27');
    return buildGame(P, 'Autos szimulator gorgo uttal',
      ['VEZESS ' + goal + ' TAVOLSAGOT!', 'KERULD AZ X AKADALYOKAT'],
      L);
  }

  var SOKO_MAP = [
    '####################',
    '#......#...........#',
    '#.####.#.####.####.#',
    '#.#..#...#..#.#..#.#',
    '#.#.####.#..#.#.##.#',
    '#...#....#..#......#',
    '#.###.######.####..#',
    '#...#......#....#..#',
    '#.#####.##.#.##.#..#',
    '#.....#....#....#..#',
    '#.###.#.#########..#',
    '#...#.#............#',
    '#.@.$...$....$.....#',
    '####################'
  ];
  function tplSokoban(p) {
    var P = params(p, 'SOKOBAN');
    var rows = SOKO_MAP.map(function (r) { return r; });
    var player = findChars(rows, '@')[0];
    var goals = [[2, 1], [3, 1], [4, 1]];
    rows = rows.map(function (r) { return r.replace('@', ' '); });
    goals.forEach(function (g) {
      var r = rows[g[1]].split('');
      r[g[0]] = '.';
      rows[g[1]] = r.join('');
    });
    var ox = 10, oy = 8;
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        jsr so_setup');
    a('so_loop: jsr wait_vbl');
    a('        jsr hud_draw');
    a('        lea s_moves,a0');
    a('        move.w #28,d1');
    a('        move.w #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w so_moves,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        jsr read_input');
    a('        move.w d0,so_in');
    a('        andi.w #32,d0');
    a('        bne so_quit');
    a('        move.w #$13,d0');          /* R ujra */
    a('        jsr key_down');
    a('        tst.w d0');
    a('        beq so_move');
    a('        jsr so_setup');
    a('        move.w #10,d0');
    a('        jsr delay_frames');
    a('        bra so_loop');
    a('so_move: move.w #0,so_dx');
    a('        move.w #0,so_dy');
    a('        move.w so_in,d0');
    a('        andi.w #1,d0');
    a('        beq so_m1');
    a('        move.w #-1,so_dy');
    a('so_m1:  move.w so_in,d0');
    a('        andi.w #2,d0');
    a('        beq so_m2');
    a('        move.w #1,so_dy');
    a('so_m2:  move.w so_in,d0');
    a('        andi.w #4,d0');
    a('        beq so_m3');
    a('        move.w #-1,so_dx');
    a('so_m3:  move.w so_in,d0');
    a('        andi.w #8,d0');
    a('        beq so_m4');
    a('        move.w #1,so_dx');
    a('so_m4:  tst.w so_dx');
    a('        bne so_try');
    a('        tst.w so_dy');
    a('        beq so_loop');
    a('so_try: move.w so_px,d0');
    a('        add.w so_dx,d0');
    a('        move.w d0,so_nx');
    a('        move.w so_py,d0');
    a('        add.w so_dy,d0');
    a('        move.w d0,so_ny');
    a('        move.w so_nx,d0');
    a('        move.w so_ny,d1');
    a('        jsr map_get');
    a('        cmpi.b #35,d0');
    a('        beq so_block');
    a('        cmpi.b #36,d0');
    a('        bne so_go');
    /* doboz tolas */
    a('        move.w so_nx,d0');
    a('        add.w so_dx,d0');
    a('        move.w d0,so_bx');
    a('        move.w so_ny,d0');
    a('        add.w so_dy,d0');
    a('        move.w d0,so_by');
    a('        move.w so_bx,d0');
    a('        move.w so_by,d1');
    a('        jsr map_get');
    a('        cmpi.b #35,d0');
    a('        beq so_block');
    a('        cmpi.b #36,d0');
    a('        beq so_block');
    a('        move.w so_bx,d0');
    a('        move.w so_by,d1');
    a('        move.b #36,d2');
    a('        jsr map_set');
    a('        move.w so_nx,d0');
    a('        move.w so_ny,d1');
    a('        jsr so_floor_char');
    a('        move.b d0,d2');
    a('        move.w so_nx,d0');
    a('        move.w so_ny,d1');
    a('        jsr map_set');
    a('        addi.l #5,score');
    a('        jsr sfx_hit');
    a('so_go:  move.w so_px,d0');
    a('        move.w so_py,d1');
    a('        jsr cell_draw');
    a('        move.w so_nx,so_px');
    a('        move.w so_ny,so_py');
    a('        addq.w #1,so_moves');
    a('        move.b #64,d0');
    a('        move.w so_px,d1');
    a('        move.w so_py,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        jsr so_check_win');
    a('        tst.w d0');
    a('        bne so_win');
    a('        move.w #6,d0');
    a('        jsr delay_frames');
    a('        bra so_loop');
    a('so_block: move.w #6,d0');
    a('        jsr delay_frames');
    a('        bra so_loop');
    a('so_win: moveq #1,d0');
    a('        rts');
    a('so_quit: moveq #2,d0');
    a('        rts');
    a('so_floor_char:'); /* so_nx/so_ny cel-e? -> d0 . vagy szokoz */
    goals.forEach(function (g, i) {
      a('        cmpi.w #' + (ox + g[0]) + ',so_nx');
      a('        bne so_fc' + i);
      a('        cmpi.w #' + (oy + g[1]) + ',so_ny');
      a('        beq so_fgoal');
      a('so_fc' + i + ':');
    });
    a('        move.b #32,d0');
    a('        rts');
    a('so_fgoal: move.b #46,d0');
    a('        rts');
    a('so_check_win:');
    goals.forEach(function (g, i) {
      a('        move.w #' + (ox + g[0]) + ',d0');
      a('        move.w #' + (oy + g[1]) + ',d1');
      a('        jsr map_get');
      a('        cmpi.b #36,d0');
      a('        bne so_cwno');
    });
    a('        moveq #1,d0');
    a('        rts');
    a('so_cwno: moveq #0,d0');
    a('        rts');
    a('so_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea so_map,a0');
    a('        move.w #20,d0');
    a('        move.w #14,d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + (ox + player[0]) + ',so_px');
    a('        move.w #' + (oy + player[1]) + ',so_py');
    a('        move.w #0,so_moves');
    a('        move.b #64,d0');
    a('        move.w so_px,d1');
    a('        move.w so_py,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('s_moves: dc.b "LEPES ",0');
    a('        even');
    mapAsm('so_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('so_px: dc.w 0');
    a('so_py: dc.w 0');
    a('so_nx: dc.w 0');
    a('so_ny: dc.w 0');
    a('so_bx: dc.w 0');
    a('so_by: dc.w 0');
    a('so_dx: dc.w 0');
    a('so_dy: dc.w 0');
    a('so_in: dc.w 0');
    a('so_moves: dc.w 0');
    return buildGame(P, 'Doboztolas celokkal',
      ['TOLD A $ DOBOZOKAT A . CELOKRA!', 'R = PALYA UJRA'],
      L);
  }

  var PLAT_MAP = [
    '                                    ',
    '                                    ',
    '          *                         ',
    '        ======        O             ',
    '                      ======   *    ',
    '   *                                ',
    '  ======          ======            ',
    '                                    ',
    '              *          O          ',
    '            ======      ======      ',
    '                                    ',
    '     O                              ',
    '   ======        M        *         ',
    '                 ======    ======   ',
    '                                    ',
    '                        O           ',
    '          ======      ======        ',
    '                                    ',
    '  @            M                F   ',
    '===================================='
  ];
  function tplPlatform(p) {
    var P = params(p, 'PLATFORM');
    var o = optObj(p, ['instructions', 'collectibles', 'enemies', 'goal']);
    var collect = optOn(o.collectibles);
    var enemies = optOn(o.enemies);
    var goalStars = 0;
    if (o.goal !== undefined) {
      goalStars = typeof o.goal === 'number' ? o.goal :
        (o.goal && typeof o.goal === 'object' ? (o.goal.stars || 0) : 0);
    }
    var rows = PLAT_MAP.map(function (r) {
      var s = r;
      if (!collect) s = s.replace(/O/g, ' ');
      if (!enemies) s = s.replace(/M/g, ' ');
      return s;
    });
    var player = findChars(rows, '@')[0];
    var foes = findChars(rows, 'M');
    var stars = findChars(rows, '*').length;
    rows = rows.map(function (r) { return r.replace('@', ' ').replace(/M/g, ' '); });
    var ox = 2, oy = 6;
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        jsr pl_setup');
    a('pl_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne pl_lose');
    a('        jsr hud_draw');
    a('        jsr read_input');
    a('        move.w d0,pl_in');
    a('        andi.w #32,d0');
    a('        bne pl_quit');
    a('        addq.w #1,pl_t');
    a('        move.w pl_t,d0');
    a('        cmp.w pl_pace,d0');
    a('        blt pl_loop');
    a('        move.w #0,pl_t');
    /* vizszintes */
    a('        move.w pl_in,d0');
    a('        andi.w #4,d0');
    a('        beq pl_r1');
    a('        move.w pl_px,d0');
    a('        subq.w #1,d0');
    a('        move.w pl_py,d1');
    a('        jsr pl_solid');
    a('        tst.w d0');
    a('        bne pl_r1');
    a('        jsr pl_erase');
    a('        subq.w #1,pl_px');
    a('pl_r1:  move.w pl_in,d0');
    a('        andi.w #8,d0');
    a('        beq pl_jump');
    a('        move.w pl_px,d0');
    a('        addq.w #1,d0');
    a('        move.w pl_py,d1');
    a('        jsr pl_solid');
    a('        tst.w d0');
    a('        bne pl_jump');
    a('        jsr pl_erase');
    a('        addq.w #1,pl_px');
    /* ugras / gravitacio */
    a('pl_jump: jsr pl_on_ground');
    a('        move.w d0,pl_ground');
    a('        move.w pl_in,d0');
    a('        andi.w #17,d0');           /* fel vagy tuz */
    a('        beq pl_grav');
    a('        tst.w pl_ground');
    a('        beq pl_grav');
    a('        move.w #-3,pl_vy');
    a('        jsr sfx_hit');
    a('pl_grav: tst.w pl_ground');
    a('        beq pl_fall');
    a('        tst.w pl_vy');
    a('        bmi pl_fall');
    a('        move.w #0,pl_vy');
    a('        bra pl_vert');
    a('pl_fall: cmpi.w #2,pl_vy');
    a('        bge pl_vert');
    a('        addq.w #1,pl_vy');
    a('pl_vert: tst.w pl_vy');
    a('        beq pl_items');
    a('        move.w pl_vy,pl_steps');
    a('        tst.w pl_steps');
    a('        bpl pl_vloop');
    a('        neg.w pl_steps');
    a('pl_vloop: tst.w pl_steps');
    a('        beq pl_items');
    a('        move.w pl_py,d1');
    a('        tst.w pl_vy');
    a('        bmi pl_vup');
    a('        addq.w #1,d1');
    a('        bra pl_vchk');
    a('pl_vup: subq.w #1,d1');
    a('pl_vchk: move.w pl_px,d0');
    a('        move.w d1,pl_ny');
    a('        jsr pl_solid');
    a('        tst.w d0');
    a('        bne pl_vstop');
    a('        jsr pl_erase');
    a('        move.w pl_ny,pl_py');
    a('        subq.w #1,pl_steps');
    a('        bra pl_vloop');
    a('pl_vstop: move.w #0,pl_vy');
    /* targyak / cel */
    a('pl_items: move.w pl_px,d0');
    a('        move.w pl_py,d1');
    a('        jsr map_get');
    a('        cmpi.b #42,d0');
    a('        bne pl_coin');
    a('        addi.l #25,score');
    a('        addq.w #1,pl_stars');
    a('        jsr pl_clear_cell');
    a('        jsr sfx_hit');
    a('pl_coin: move.w pl_px,d0');
    a('        move.w pl_py,d1');
    a('        jsr map_get');
    a('        cmpi.b #79,d0');
    a('        bne pl_flag');
    a('        addi.l #10,score');
    a('        jsr pl_clear_cell');
    a('        jsr sfx_hit');
    a('pl_flag: move.w pl_px,d0');
    a('        move.w pl_py,d1');
    a('        jsr map_get');
    a('        cmpi.b #70,d0');
    a('        bne pl_foes');
    if (goalStars > 0) {
      a('        cmpi.w #' + goalStars + ',pl_stars');
      a('        blt pl_foes');
    }
    a('        bra pl_win');
    /* ellensegek */
    a('pl_foes:');
    if (enemies && foes.length) {
      a('        move.w #0,pl_fi');
      a('pl_fl:  jsr pl_foe_step');
      a('        tst.w d0');
      a('        bne pl_dead');
      a('        addq.w #1,pl_fi');
      a('        move.w pl_fi,d0');
      a('        cmpi.w #' + foes.length + ',d0');
      a('        blt pl_fl');
    }
    a('        jsr pl_draw');
    a('        cmpi.w #28,pl_py');
    a('        bgt pl_dead');
    a('        bra pl_loop');
    a('pl_dead: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq pl_lose');
    a('        jsr pl_setup');
    a('        bra pl_loop');
    a('pl_win: moveq #1,d0');
    a('        rts');
    a('pl_lose: moveq #0,d0');
    a('        rts');
    a('pl_quit: moveq #2,d0');
    a('        rts');
    a('pl_solid:'); /* d0 x d1 y -> d0 1 ha = vagy # vagy palyan kivul */
    a('        cmpi.w #2,d0');
    a('        blt pl_syes');
    a('        cmpi.w #37,d0');
    a('        bgt pl_syes');
    a('        cmpi.w #6,d1');
    a('        blt pl_sno');
    a('        cmpi.w #25,d1');
    a('        bgt pl_sno');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');
    a('        beq pl_syes');
    a('        cmpi.b #35,d0');
    a('        beq pl_syes');
    a('pl_sno: moveq #0,d0');
    a('        rts');
    a('pl_syes: moveq #1,d0');
    a('        rts');
    a('pl_on_ground:');
    a('        move.w pl_px,d0');
    a('        move.w pl_py,d1');
    a('        addq.w #1,d1');
    a('        bra pl_solid');
    a('pl_clear_cell:');
    a('        move.w pl_px,d0');
    a('        move.w pl_py,d1');
    a('        move.b #32,d2');
    a('        bra map_set');
    a('pl_erase:');
    a('        move.w pl_px,d0');
    a('        move.w pl_py,d1');
    a('        bra cell_draw');
    a('pl_draw:');
    a('        move.b #64,d0');
    a('        move.w pl_px,d1');
    a('        move.w pl_py,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    if (enemies && foes.length) {
      a('pl_foe_step:'); /* d0=1 ha megolt */
      a('        move.w pl_fi,d0');
      a('        lsl.w #1,d0');
      a('        lea pl_fx,a0');
      a('        move.w (a0,d0.w),d1');
      a('        cmpi.w #-1,d1');
      a('        beq pl_fno');
      a('        lea pl_fy,a0');
      a('        move.w (a0,d0.w),d2');
      a('        move.w d1,pl_fox');
      a('        move.w d2,pl_foy');
      a('        move.b #32,d0');
      a('        moveq #1,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('        move.w pl_fi,d0');
      a('        lsl.w #1,d0');
      a('        lea pl_fd,a0');
      a('        move.w (a0,d0.w),d1');
      a('        add.w d1,pl_fox');
      a('        move.w pl_fox,d0');
      a('        move.w pl_foy,d1');
    a('        addq.w #1,d1');
      a('        jsr pl_solid');
      a('        tst.w d0');
      a('        beq pl_fturn');
      a('        move.w pl_fox,d0');
      a('        move.w pl_foy,d1');
      a('        jsr pl_solid');
      a('        tst.w d0');
      a('        beq pl_fmove');
      a('pl_fturn: move.w pl_fi,d0');
      a('        lsl.w #1,d0');
      a('        lea pl_fd,a0');
      a('        move.w (a0,d0.w),d1');
      a('        neg.w d1');
      a('        move.w d1,(a0,d0.w)');
      a('        add.w d1,pl_fox');
      a('        add.w d1,pl_fox');
      a('pl_fmove: move.w pl_fi,d0');
      a('        lsl.w #1,d0');
      a('        lea pl_fx,a0');
      a('        move.w pl_fox,d1');
      a('        move.w d1,(a0,d0.w)');
      a('        move.b #77,d0');
      a('        move.w pl_fox,d1');
      a('        move.w pl_foy,d2');
      a('        moveq #2,d3');
      a('        moveq #0,d4');
      a('        jsr put_char');
      a('        move.w pl_fox,d0');
      a('        cmp.w pl_px,d0');
      a('        bne pl_fno');
      a('        move.w pl_foy,d0');
      a('        cmp.w pl_py,d0');
      a('        bne pl_fno');
      a('        tst.w pl_vy');
      a('        bpl pl_fkill');
      a('        move.w pl_fi,d0');
      a('        lsl.w #1,d0');
      a('        lea pl_fx,a0');
      a('        move.w #-1,(a0,d0.w)');
      a('        addi.l #50,score');
      a('        move.w #-2,pl_vy');
      a('        jsr sfx_hit');
      a('pl_fno: moveq #0,d0');
      a('        rts');
      a('pl_fkill: moveq #1,d0');
      a('        rts');
    }
    a('pl_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea pl_map,a0');
    a('        move.w #36,d0');
    a('        move.w #20,d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + (ox + player[0]) + ',pl_px');
    a('        move.w #' + (oy + player[1]) + ',pl_py');
    a('        move.w #0,pl_vy');
    a('        move.w #0,pl_t');
    a('        move.w #0,pl_stars');
    foes.forEach(function (f, i) {
      a('        move.w #' + (ox + f[0]) + ',pl_fx+' + (i * 2));
      a('        move.w #' + (oy + f[1]) + ',pl_fy+' + (i * 2));
      a('        move.w #1,pl_fd+' + (i * 2));
    });
    a('        jsr pl_draw');
    a('        rts');
    mapAsm('pl_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('pl_px: dc.w 0');
    a('pl_py: dc.w 0');
    a('pl_ny: dc.w 0');
    a('pl_vy: dc.w 0');
    a('pl_in: dc.w 0');
    a('pl_t: dc.w 0');
    a('pl_pace: dc.w ' + Math.max(1, pace(P.speed, 7)));
    a('pl_ground: dc.w 0');
    a('pl_steps: dc.w 0');
    a('pl_stars: dc.w 0');
    a('pl_fi: dc.w 0');
    a('pl_fox: dc.w 0');
    a('pl_foy: dc.w 0');
    a('pl_fx: ds.w 4');
    a('pl_fy: ds.w 4');
    a('pl_fd: ds.w 4');
    var instr = ['UGORJ A PLATFORMOKON AZ F ZASZLOHOZ!',
                 'O/P MOZGAS, Q/SPACE UGRAS'];
    if (optOn(o.instructions))
      instr.push(typeof o.instructions === 'string' &&
        !/^(1|true|yes|on|igen)$/i.test(o.instructions)
        ? cleanText(o.instructions, 'GYUJTSD A CSILLAGOKAT', 34)
        : 'GYUJTSD A CSILLAGOKAT IS!');
    return buildGame(P, 'Platformjatek gravitacioval, csillagokkal',
      instr, L);
  }

  function tplSzamologep(p) {
    var P = params(p, 'SZAMOLOGEP');
    var L = [];
    function a(s) { L.push(s); }
    /* nyers billentyukod -> karakter tabla */
    var keys = [];
    '1234567890'.split('').forEach(function (c, i) { keys.push([0x01 + i, c]); });
    keys.push([0x0B, '-'], [0x0C, '='], [0x5E, '+'], [0x4A, '-'],
              [0x5D, '*'], [0x5C, '/'], [0x44, '='], [0x43, '='],
              [0x41, 'C'], [0x10, 'Q'], [0x45, 'X']);
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        jsr ca_setup');
    a('ca_loop: jsr wait_vbl');
    a('        jsr ca_read_key');
    a('        tst.w d0');
    a('        beq ca_loop');
    a('        move.w d0,ca_ch');
    a('        cmpi.b #88,d0');           /* X = ESC */
    a('        beq ca_quit');
    a('        cmpi.b #81,d0');           /* Q torles */
    a('        beq ca_clear');
    a('        cmpi.b #67,d0');           /* C torles */
    a('        beq ca_clear');
    a('        cmpi.b #48,d0');
    a('        blt ca_oper');
    a('        cmpi.b #57,d0');
    a('        bgt ca_oper');
    /* szamjegy */
    a('        tst.w ca_entering');
    a('        bne ca_digit');
    a('        move.l #0,ca_b');
    a('        move.w #1,ca_entering');
    a('ca_digit: move.l ca_b,d0');
    a('        cmpi.l #9999,d0');
    a('        bgt ca_draw');
    a('        mulu #10,d0');
    a('        move.w ca_ch,d1');
    a('        subi.w #48,d1');
    a('        andi.l #$FFFF,d1');
    a('        add.l d1,d0');
    a('        move.l d0,ca_b');
    a('        bra ca_draw');
    a('ca_oper: cmpi.b #61,d0');         /* = szamitas */
    a('        beq ca_calc');
    a('        move.w ca_ch,ca_op');
    a('        tst.w ca_entering');
    a('        beq ca_draw');
    a('        move.l ca_b,ca_a');
    a('        move.w #0,ca_entering');
    a('        bra ca_draw');
    a('ca_calc: tst.w ca_op');
    a('        beq ca_draw');
    a('        jsr ca_compute');
    a('        move.l ca_a,ca_b');
    a('        move.w #0,ca_op');
    a('        move.w #0,ca_entering');
    a('        jsr sfx_hit');
    a('        bra ca_draw');
    a('ca_clear: move.l #0,ca_a');
    a('        move.l #0,ca_b');
    a('        move.w #0,ca_op');
    a('        move.w #1,ca_entering');
    a('ca_draw: jsr ca_render');
    a('        bra ca_loop');
    a('ca_quit: moveq #2,d0');
    a('        rts');
    a('ca_compute:');
    a('        cmpi.w #43,ca_op');
    a('        beq ca_add');
    a('        cmpi.w #45,ca_op');
    a('        beq ca_sub');
    a('        cmpi.w #42,ca_op');
    a('        beq ca_mul');
    a('        cmpi.w #47,ca_op');
    a('        beq ca_div');
    a('        rts');
    a('ca_add: move.l ca_b,d0');
    a('        add.l d0,ca_a');
    a('        rts');
    a('ca_sub: move.l ca_b,d0');
    a('        sub.l d0,ca_a');
    a('        rts');
    a('ca_mul: move.l ca_a,d0');
    a('        move.l ca_b,d1');
    a('        move.w d1,d2');
    a('        mulu d2,d0');
    a('        move.l d0,ca_a');
    a('        rts');
    a('ca_div: tst.l ca_b');
    a('        beq ca_div0');
    a('        move.l ca_a,d0');
    a('        move.l ca_b,d1');
    a('        divu d1,d0');
    a('        andi.l #$FFFF,d0');
    a('        move.l d0,ca_a');
    a('        rts');
    a('ca_div0: move.l #0,ca_a');
    a('        jsr sfx_bad');
    a('        rts');
    a('ca_render:');
    a('        lea s_blank,a0');
    a('        move.w #10,d1');
    a('        move.w #12,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        move.w #10,tx');
    a('        move.w #12,ty');
    a('        move.w #1,tfg');
    a('        move.w #0,tbg');
    a('        tst.w ca_op');
    a('        beq ca_rb');
    a('        move.l ca_a,d0');
    a('        jsr ca_print_signed');
    a('        move.b ca_op,d0');
    a('        move.w tx,d1');
    a('        move.w #12,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,tx');
    a('ca_rb:  move.l ca_b,d0');
    a('        jsr ca_print_signed');
    a('        rts');
    a('ca_print_signed:');
    a('        tst.l d0');
    a('        bpl ca_ps');
    a('        move.l d0,-(sp)');
    a('        move.b #45,d0');
    a('        move.w tx,d1');
    a('        move.w ty,d2');
    a('        move.w tfg,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,tx');
    a('        move.l (sp)+,d0');
    a('        neg.l d0');
    a('ca_ps:  bra print_num');
    a('ca_read_key:'); /* -> d0 karakter vagy 0 (lenyomas-el) */
    a('        jsr poll_kbd');
    a('        lea ca_keys,a0');
    a('        move.w #0,ca_ki');
    a('ca_kl:  move.b (a0)+,d1');
    a('        beq ca_kdone');
    a('        move.b (a0)+,d2');
    a('        andi.w #$7F,d1');
    a('        lea keystate,a1');
    a('        tst.b (a1,d1.w)');
    a('        beq ca_kup');
    a('        lea ca_prev,a1');
    a('        tst.b (a1,d1.w)');
    a('        bne ca_knext');
    a('        move.b #1,(a1,d1.w)');
    a('        cmpi.b #61,d2');
    a('        bne ca_kret');
    a('        lea keystate,a1');
    a('        tst.b $60(a1)');
    a('        bne ca_kplus');
    a('        tst.b $61(a1)');
    a('        beq ca_kret');
    a('ca_kplus: move.b #43,d2');
    a('ca_kret: move.w d2,d0');
    a('        andi.w #$FF,d0');
    a('        rts');
    a('ca_kup: lea ca_prev,a1');
    a('        clr.b (a1,d1.w)');
    a('ca_knext: bra ca_kl');
    a('ca_kdone: moveq #0,d0');
    a('        rts');
    a('ca_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        moveq #1,d0');
    a('        moveq #2,d1');
    a('        move.w #38,d2');
    a('        move.w #28,d3');
    a('        jsr draw_border');
    a('        lea s_calc,a0');
    a('        moveq #5,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        lea s_calc_help,a0');
    a('        move.w #18,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        lea s_calc_help2,a0');
    a('        move.w #20,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        move.l #0,ca_a');
    a('        move.l #0,ca_b');
    a('        move.w #0,ca_op');
    a('        move.w #1,ca_entering');
    a('        jsr ca_render');
    a('        rts');
    a('s_calc: dc.b "SZAMOLOGEP",0');
    a('s_calc_help: dc.b "SZAMOK, + - * / MUVELETEK",0');
    a('s_calc_help2: dc.b "RETURN = SZAMITAS, Q = TORLES",0');
    a('s_blank: dc.b "                    ",0');
    a('ca_keys:');
    keys.forEach(function (k) {
      a('        dc.b ' + k[0] + ',' + k[1].charCodeAt(0));
    });
    a('        dc.b 0,0');
    a('        even');
    a('ca_a: dc.l 0');
    a('ca_b: dc.l 0');
    a('ca_op: dc.w 0');
    a('ca_entering: dc.w 1');
    a('ca_ch: dc.w 0');
    a('ca_ki: dc.w 0');
    a('ca_prev: ds.b 128');
    return buildGame(P, 'Hasznos app: szamologep negy muvelettel (billentyuzet)',
      ['SZAMOK + MUVELETEK, RETURN =', 'Q = TORLES, ESC = VEGE'],
      L);
  }

  /* ================================================================
     Amiga vazak A: fps / thirdperson / donkey / repulos
     (a GLOBAL_OPTS ele illesztendo; csak motor-segedek + prefixelt
     cimkek: fp_ tp_ dk_ re_)
     ================================================================ */

  function tplFps(p) {
    var P = params(p, 'IDEGEN VADASZ');
    var o = optObj(p, ['aliens', 'weapon', 'pickups', 'minimap', 'goal']);
    var aliens = optNum(o.aliens, 3 + P.difficulty, 1, 8);
    var pickups = o.pickups === undefined ? true : optOn(o.pickups);
    var minimap = o.minimap === undefined ? true : optOn(o.minimap);
    /* fegyver: pistol (sebzes1, hatotav5), shotgun (2, 3, szoras),
       laser (3, 6); szamkent 1/2/3 is elfogadott */
    var wname = cleanText(o.weapon, 'PISTOL', 12);
    var wmode = 0;
    if (typeof o.weapon === 'number') wmode = clampInt(o.weapon, 1, 1, 3) - 1;
    else if (/LASER|LEZER/.test(wname)) wmode = 2;
    else if (/SHOT|SORET/.test(wname)) wmode = 1;
    var dmg = [1, 2, 3][wmode];
    var range = [5, 3, 6][wmode];
    var wtxt = ['PISZTOLY', 'SORETES', 'LEZER'][wmode];
    /* cel: szam = ennyi idegen legyozese; "exit" = kijarat;
       alapertelmezes: minden idegen */
    var goalExit = typeof o.goal === 'string' && /EXIT|KIJARAT/.test(cleanText(o.goal, '', 12));
    var goalKills = goalExit ? aliens : optNum(o.goal, aliens, 1, 8);
    var rows = [
      '################',
      '#@....#....M...#',
      '#.##..#..##.#..#',
      '#..#..M...#..#.#',
      '#.####.#####.#.#',
      '#....#....M#.#M#',
      '#.##.#####.#.#.#',
      '#..#....M#...#.#',
      '#.######.#####.#',
      '#.M....#...M.#.#',
      '#..A...#..+M.#E#',
      '################'
    ];
    var player = findChars(rows, '@')[0];
    var spots = findChars(rows, 'M');
    rows = rows.map(function (r) {
      var s = r.replace('@', '.').replace(/M/g, '.');
      if (!pickups) s = s.replace('A', '.').replace('+', '.');
      return s;
    });
    var movePace = pace(P.speed, 9);       /* lepes/fordulas keretben */
    var alienPace = pace(P.speed, 15);     /* idegen-lepes keretben */
    var L = [];
    function a(s) { L.push(s); }
    function rectC(x, y, w, h, c) {
      a('        move.w #' + x + ',bl_x');
      a('        move.w #' + y + ',bl_y');
      a('        move.w #' + w + ',bl_w');
      a('        move.w #' + h + ',bl_h');
      a('        move.w #' + c + ',bl_col');
      a('        jsr blit_rect');
    }
    function txt(label, x, y, c) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + x + ',d1');
      a('        move.w #' + y + ',d2');
      a('        moveq #' + c + ',d3');
      a('        jsr print_at');
    }
    /* --- pixel segedek (v9.4.28): konstans vagy valtozo operandus --- */
    var uid = 0;
    function op(v) { return typeof v === 'number' ? '#' + v : v; }
    function mov(dst, src) { a('        move.w ' + op(src) + ',' + dst); }
    function rectPx(x, y, w, h, c, mode, c2) {
      mov('fp_frx', x); mov('fp_fry', y); mov('fp_frw', w); mov('fp_frh', h);
      mov('fp_frcol', c);
      if (mode) { mov('fp_frcol2', c2); mov('fp_frmode', 1); } else mov('fp_frmode', 0);
      a('        jsr fp_frect');
    }
    function hlinePx(x, y, w, c, mode, c2) {
      mov('fp_frx', x); mov('fp_fry', y); mov('fp_frw', w); mov('fp_frh', 1);
      mov('fp_frcol', c);
      if (mode) { mov('fp_frcol2', c2); mov('fp_frmode', 1); } else mov('fp_frmode', 0);
      a('        jsr fp_frect');
    }
    function linePx(x0, y0, x1, y1, c) {
      mov('ln_x0', x0); mov('ln_y0', y0); mov('ln_x1', x1); mov('ln_y1', y1);
      mov('ln_col', c);
      a('        jsr line_px');
    }
    function trapPx(cx, y, h, wt, wb, c, mode, c2) {
      mov('tr_cx', cx); mov('tr_y', y); mov('tr_h', h);
      mov('tr_wt', wt); mov('tr_wb', wb); mov('tr_col', c);
      if (mode) { mov('px_col2', c2); a('        jsr fp_ftrapd'); }
      else a('        jsr fp_ftrap');
    }
    function discPx(cx, cy, r, c) {
      mov('fp_frx', cx); mov('fp_fry', cy); mov('fp_frw', r); mov('fp_frcol', c);
      a('        jsr fp_fdisc');
    }
    function plotPx(x, y, c) {
      a('        move.w ' + op(x) + ',d0');
      a('        move.w ' + op(y) + ',d1');
      a('        move.w ' + op(c) + ',d2');
      a('        jsr plot_px');
    }
    function vlinePx(x, y, h, c) {
      mov('fp_vlx', x); mov('fp_vly', y); mov('fp_vlh', h); mov('fp_vlcol', c);
      a('        jsr fp_vline');
    }
    /* blitter teglalap pixelben (x 8-ra, w 16-ra igazitott konstans) */
    function blitPx(x, y, w, h, c) {
      mov('bl_x', x / 8); mov('bl_y', y); mov('bl_w', w / 16);
      mov('bl_h', h); mov('bl_col', c);
      a('        jsr blit_rect');
    }
    /* enyhe lejto vonal lepcsos hline-okkal (olcsobb, mint plotonkent) */
    function steppedLine(x0, y0, x1, y1, c, seg) {
      seg = seg || 4;
      if (x0 > x1) { var tx = x0; x0 = x1; x1 = tx; var ty = y0; y0 = y1; y1 = ty; }
      for (var s = 0; s < seg; s++) {
        var xs = Math.round(x0 + (x1 - x0) * s / seg);
        var xe = Math.round(x0 + (x1 - x0) * (s + 1) / seg);
        var ys = Math.round(y0 + (y1 - y0) * (s + 0.5) / seg);
        hlinePx(xs, ys, Math.max(1, xe - xs + 1), c);
      }
    }
    function setV(dst, src, add) {
      a('        move.w ' + op(src) + ',d0');
      if (add > 0) a('        addi.w #' + add + ',d0');
      if (add < 0) a('        subi.w #' + (-add) + ',d0');
      a('        move.w d0,' + dst);
    }
    /* dst = base + (src*num>>shift) + add, sub=true eseten kivonva */
    function fracV(dst, src, num, shift, base, add, sub) {
      a('        move.w ' + src + ',d0');
      if (num !== 1) a('        muls #' + num + ',d0');
      if (shift) a('        asr.w #' + shift + ',d0');
      if (sub) a('        neg.w d0');
      if (base) a('        add.w ' + base + ',d0');
      if (add > 0) a('        addi.w #' + add + ',d0');
      if (add < 0) a('        subi.w #' + (-add) + ',d0');
      a('        move.w d0,' + dst);
    }
    /* dst = center - width/2 */
    function centerX(dst, center, widthVar) {
      a('        move.w ' + center + ',d0');
      a('        move.w ' + widthVar + ',d1');
      a('        lsr.w #1,d1');
      a('        sub.w d1,d0');
      a('        move.w d0,' + dst);
    }
    /* haromszog fel panel: dir 0 = bal elhez, 1 = jobb elhez igazitva */
    function triPx(xEdge, y, h, w0, w1, c, dir, mode, c2) {
      mov('fp_tx0', xEdge); mov('fp_ty0', y); mov('fp_th', h);
      mov('fp_tw0', w0); mov('fp_tw1', w1); mov('fp_tcol', c);
      mov('fp_tdir', dir); mov('fp_tmode', mode ? 1 : 0);
      if (mode) mov('fp_tcol2', c2);
      a('        jsr fp_tri');
    }
    /* folyoso-keretek pixelben: x,y,w,h (kozeppont 160,128) */
    var FR = [[0, 16, 320, 224], [32, 40, 256, 176], [64, 64, 192, 128],
              [96, 80, 128, 96], [112, 92, 96, 72], [128, 100, 64, 56]];
    a('game_start:');
    a('        move.w #1,timer_on');
    a('        jsr fp_setup');
    a('fp_loop: jsr wait_vbl');
    a('        addq.w #1,fp_frmcnt');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne fp_lose');
    a('        jsr read_input');
    a('        move.w d0,fp_in');
    a('        andi.w #32,d0');
    a('        bne fp_quit');
    a('        tst.w fp_cool');
    a('        beq fp_act');
    a('        subq.w #1,fp_cool');
    a('fp_act: tst.w fp_flash');
    a('        beq fp_hurtdec');
    a('        subq.w #1,fp_flash');
    a('        move.w #1,fp_dirty');
    a('fp_hurtdec: tst.w fp_hurt');
    a('        beq fp_input');
    a('        subq.w #1,fp_hurt');
    a('        move.w #1,fp_dirty');
    a('fp_input: tst.w fp_cool');
    a('        bne fp_atick');
    /* balra fordulas (elre: bit4) */
    a('        move.w fp_in,d0');
    a('        andi.w #4,d0');
    a('        beq fp_i1');
    a('        move.w fp_dir,d0');
    a('        addq.w #3,d0');
    a('        andi.w #3,d0');
    a('        move.w d0,fp_dir');
    a('        move.w #' + movePace + ',fp_cool');
    a('        move.w #1,fp_dirty');
    a('        bra fp_atick');
    a('fp_i1:  move.w fp_in,d0');
    a('        andi.w #8,d0');
    a('        beq fp_i2');
    a('        move.w fp_dir,d0');
    a('        addq.w #1,d0');
    a('        andi.w #3,d0');
    a('        move.w d0,fp_dir');
    a('        move.w #' + movePace + ',fp_cool');
    a('        move.w #1,fp_dirty');
    a('        bra fp_atick');
    a('fp_i2:  move.w fp_in,d0');
    a('        andi.w #1,d0');
    a('        beq fp_i3');
    a('        jsr fp_dirvec');
    a('        move.w fp_px,d0');
    a('        add.w fp_vx,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        add.w fp_vy,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_step');
    a('        bra fp_atick');
    a('fp_i3:  move.w fp_in,d0');
    a('        andi.w #2,d0');
    a('        beq fp_i4');
    a('        jsr fp_dirvec');
    a('        move.w fp_px,d0');
    a('        sub.w fp_vx,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        sub.w fp_vy,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_step');
    a('        bra fp_atick');
    a('fp_i4:  move.w fp_in,d0');
    a('        andi.w #16,d0');
    a('        beq fp_atick');
    a('        jsr fp_fire');
    a('fp_atick: addq.w #1,fp_at');
    a('        cmpi.w #' + alienPace + ',fp_at');
    a('        blt fp_drawchk');
    a('        move.w #0,fp_at');
    a('        jsr fp_aliens_move');
    a('        tst.w d0');               /* 1 = jatekos meghalt */
    a('        bne fp_death');
    a('        move.w #1,fp_dirty');
    a('fp_drawchk: tst.w fp_dirty');
    a('        beq fp_status');
    a('        move.w #0,fp_dirty');
    a('        jsr fp_draw');
    a('        jsr fp_hud');
    a('        bra fp_loop');
    a('fp_status: move.w fp_frmcnt,d0');
    a('        andi.w #15,d0');
    a('        bne fp_loop');
    a('        jsr fp_hud');
    a('        bra fp_loop');
    a('fp_death: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq fp_lose');
    a('        move.w #100,fp_hp');
    a('        move.w #' + player[0] + ',fp_px');
    a('        move.w #' + player[1] + ',fp_py');
    a('        move.w #1,fp_dir');
    a('        addi.w #6,fp_ammo');
    a('        move.w #1,fp_dirty');
    a('        bra fp_loop');
    a('fp_win: addi.l #500,score');
    a('        jsr sprite_hide');
    a('        moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #1,d0');
    a('        rts');
    a('fp_lose: jsr sprite_hide');
    a('        moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #0,d0');
    a('        rts');
    a('fp_quit: jsr sprite_hide');
    a('        moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #2,d0');
    a('        rts');
    /* iranyvektor fp_vx/fp_vy, jobbra vektor fp_rx/fp_ry */
    a('fp_dirvec: move.w fp_dir,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_dirx,a0');
    a('        move.w (a0,d0.w),fp_vx');
    a('        lea fp_diry,a0');
    a('        move.w (a0,d0.w),fp_vy');
    a('        move.w fp_vy,d0');
    a('        neg.w d0');
    a('        move.w d0,fp_rx');
    a('        move.w fp_vx,fp_ry');
    a('        rts');
    /* fp_tx/fp_ty terkepcella -> d0 karakter */
    a('fp_get: move.w fp_tx,d0');
    a('        addi.w #24,d0');
    a('        move.w fp_ty,d1');
    a('        addi.w #20,d1');
    a('        bra map_get');
    /* lepes fp_tx/fp_ty cellara (fal, targy, kijarat) */
    a('fp_step: jsr fp_get');
    a('        cmpi.b #35,d0');
    a('        beq fp_blocked');
    a('        move.w #' + movePace + ',fp_cool');
    a('        move.w fp_tx,fp_px');
    a('        move.w fp_ty,fp_py');
    a('        move.w #1,fp_dirty');
    a('        jsr fp_get');
    a('        cmpi.b #65,d0');          /* A = loszer */
    a('        beq fp_ammo_pk');
    a('        cmpi.b #43,d0');          /* + = gyogyitas */
    a('        beq fp_heal_pk');
    a('        cmpi.b #69,d0');          /* E = kijarat */
    a('        beq fp_exit');
    a('        rts');
    a('fp_blocked: move.w #220,d0');
    a('        moveq #2,d1');
    a('        jsr beep');
    a('        move.w #' + movePace + ',fp_cool');
    a('        rts');
    a('fp_ammo_pk: addi.w #8,fp_ammo');
    a('        addi.l #25,score');
    a('        jsr fp_clearcell');
    a('        jsr sfx_hit');
    a('        rts');
    a('fp_heal_pk: addi.w #40,fp_hp');
    a('        cmpi.w #100,fp_hp');
    a('        ble fp_heal2');
    a('        move.w #100,fp_hp');
    a('fp_heal2: addi.l #25,score');
    a('        jsr fp_clearcell');
    a('        jsr sfx_hit');
    a('        rts');
    a('fp_clearcell: move.w fp_px,d0');
    a('        addi.w #24,d0');
    a('        move.w fp_py,d1');
    a('        addi.w #20,d1');
    a('        move.b #46,d2');
    a('        bra map_set');
    a('fp_exit:');
    if (goalExit) {
      a('        bra fp_win_ret');
    } else {
      a('        move.w fp_kills,d0');
      a('        cmpi.w #' + goalKills + ',d0');
      a('        bge fp_exitwin');
      a('        lea fp_s_need,a0');
      a('        moveq #1,d1');
      a('        move.w #29,d2');
      a('        moveq #7,d3');
      a('        jsr print_at');
      a('        rts');
      a('fp_exitwin: bra fp_win_ret');
    }
    /* a gyozelem a fo hurokbol lep ki: fp_step hivasi lanc felbontasa */
    a('fp_win_ret: addq.l #4,sp');      /* fp_step visszateresi cim eldobasa */
    a('        bra fp_win');
    /* loves: legkozelebbi idegen a celvonalban */
    a('fp_fire: move.w #3,fp_cool');
    a('        tst.w fp_ammo');
    a('        bne fp_fire2');
    a('        move.w #140,d0');
    a('        moveq #3,d1');
    a('        jsr beep');
    a('        lea fp_s_noammo,a0');
    a('        moveq #1,d1');
    a('        move.w #29,d2');
    a('        moveq #4,d3');
    a('        bra print_at');
    a('fp_fire2: subq.w #1,fp_ammo');
    a('        move.w #4,fp_flash');
    a('        move.w #1,fp_dirty');
    a('        jsr sfx_noise');
    a('        jsr fp_walldist');
    a('        move.w #99,fp_best');
    a('        move.w #-1,fp_besti');
    a('        move.w #0,fp_i');
    a('fp_fl:  move.w fp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ahp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq fp_fnext');
    a('        jsr fp_rel');             /* fp_fwd / fp_side */
    a('        tst.w fp_fwd');
    a('        ble fp_fnext');
    a('        cmpi.w #' + range + ',fp_fwd');
    a('        bgt fp_fnext');
    a('        move.w fp_fwd,d0');
    a('        cmp.w fp_dist,d0');       /* fal mogott van? */
    a('        bge fp_fnext');
    a('        tst.w fp_side');
    a('        beq fp_fhit');
    if (wmode === 1) {
      a('        cmpi.w #2,fp_fwd');     /* soretes szoras kozelre */
      a('        bgt fp_fnext');
      a('        cmpi.w #1,fp_side');
      a('        bgt fp_fnext');
      a('        cmpi.w #-1,fp_side');
      a('        blt fp_fnext');
    } else {
      a('        bra fp_fnext');
    }
    a('fp_fhit: move.w fp_fwd,d0');
    a('        cmp.w fp_best,d0');
    a('        bge fp_fnext');
    a('        move.w d0,fp_best');
    a('        move.w fp_i,fp_besti');
    a('fp_fnext: addq.w #1,fp_i');
    a('        cmpi.w #' + aliens + ',fp_i');
    a('        blt fp_fl');
    a('        tst.w fp_besti');
    a('        bmi fp_fmiss');
    a('        move.w fp_besti,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ahp,a0');
    a('        move.w (a0,d0.w),d1');
    a('        subi.w #' + dmg + ',d1');
    a('        move.w d1,(a0,d0.w)');
    a('        tst.w d1');
    a('        bgt fp_fhurt');
    a('        addq.w #1,fp_kills');
    a('        addi.l #100,score');
    a('        jsr sfx_win');
    if (!goalExit) {
      a('        cmpi.w #' + goalKills + ',fp_kills');
      a('        blt fp_fdone');
      a('        addq.l #4,sp');          /* fp_fire visszateres eldobasa */
      a('        bra fp_win');
    }
    a('        bra fp_fdone');
    a('fp_fhurt: addi.l #20,score');
    a('        jsr sfx_hit');
    a('fp_fdone: rts');
    a('fp_fmiss: move.w #900,d0');
    a('        moveq #1,d1');
    a('        bra beep');
    /* fp_i idegen relativ helyzete: fp_fwd elore, fp_side oldalra */
    a('fp_rel: move.w fp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ax,a0');
    a('        move.w (a0,d0.w),d1');
    a('        sub.w fp_px,d1');         /* relx */
    a('        lea fp_ay,a0');
    a('        move.w (a0,d0.w),d2');
    a('        sub.w fp_py,d2');         /* rely */
    a('        cmpi.w #0,fp_dir');
    a('        beq fp_rel0');
    a('        cmpi.w #1,fp_dir');
    a('        beq fp_rel1');
    a('        cmpi.w #2,fp_dir');
    a('        beq fp_rel2');
    a('        move.w d1,d0');           /* nyugat */
    a('        neg.w d0');
    a('        move.w d0,fp_fwd');
    a('        move.w d2,d0');
    a('        neg.w d0');
    a('        move.w d0,fp_side');
    a('        rts');
    a('fp_rel0: move.w d2,d0');          /* eszak */
    a('        neg.w d0');
    a('        move.w d0,fp_fwd');
    a('        move.w d1,fp_side');
    a('        rts');
    a('fp_rel1: move.w d1,fp_fwd');      /* kelet */
    a('        move.w d2,fp_side');
    a('        rts');
    a('fp_rel2: move.w d2,fp_fwd');      /* del */
    a('        move.w d1,d0');
    a('        neg.w d0');
    a('        move.w d0,fp_side');
    a('        rts');
    /* fal tavolsaga elore: fp_dist (1 = szomszed fal) */
    a('fp_walldist: jsr fp_dirvec');
    a('        move.w #1,fp_dist');
    a('fp_wdl: move.w fp_px,d0');
    a('        move.w fp_vx,d1');
    a('        muls fp_dist,d1');
    a('        add.w d1,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        move.w fp_vy,d1');
    a('        muls fp_dist,d1');
    a('        add.w d1,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_get');
    a('        cmpi.b #35,d0');
    a('        beq fp_wdd');
    a('        addq.w #1,fp_dist');
    a('        cmpi.w #8,fp_dist');
    a('        blt fp_wdl');
    a('fp_wdd: rts');
    /* idegenek mozgasa/tamadasa; d0=1 ha a jatekos meghalt */
    a('fp_aliens_move: move.w #0,fp_i');
    a('fp_aml: move.w fp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ahp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq fp_amnext');
    a('        lea fp_ax,a0');
    a('        move.w (a0,d0.w),fp_cx');
    a('        lea fp_ay,a0');
    a('        move.w (a0,d0.w),fp_cy');
    a('        move.w fp_px,d0');
    a('        sub.w fp_cx,d0');
    a('        move.w d0,fp_dx2');
    a('        move.w fp_py,d0');
    a('        sub.w fp_cy,d0');
    a('        move.w d0,fp_dy2');
    a('        move.w fp_dx2,d0');       /* manhattan */
    a('        tst.w d0');
    a('        bge fp_am1');
    a('        neg.w d0');
    a('fp_am1: move.w fp_dy2,d1');
    a('        tst.w d1');
    a('        bge fp_am2');
    a('        neg.w d1');
    a('fp_am2: add.w d1,d0');
    a('        cmpi.w #1,d0');
    a('        bgt fp_amstep');
    /* szomszed: tamadas */
    a('        subi.w #' + (4 + P.difficulty * 3) + ',fp_hp');
    a('        move.w #6,fp_hurt');
    a('        move.w #180,d0');
    a('        moveq #3,d1');
    a('        jsr beep');
    a('        tst.w fp_hp');
    a('        bgt fp_amnext');
    a('        moveq #1,d0');
    a('        rts');
    a('fp_amstep: move.w #4,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        beq fp_amrand');
    /* mohó lepes: nagyobb tengely eloszor */
    a('        move.w fp_dx2,d0');
    a('        tst.w d0');
    a('        bge fp_am3');
    a('        neg.w d0');
    a('fp_am3: move.w fp_dy2,d1');
    a('        tst.w d1');
    a('        bge fp_am4');
    a('        neg.w d1');
    a('fp_am4: cmp.w d1,d0');
    a('        blt fp_amy');
    a('        jsr fp_amx');
    a('        tst.w d0');
    a('        bne fp_amnext');
    a('        jsr fp_amy2');
    a('        bra fp_amnext');
    a('fp_amy: jsr fp_amy2');
    a('        tst.w d0');
    a('        bne fp_amnext');
    a('        jsr fp_amx');
    a('        bra fp_amnext');
    a('fp_amrand: move.w #4,d0');
    a('        jsr random');
    a('        move.w d0,fp_rdir');
    a('        lsl.w #1,d0');
    a('        lea fp_dirx,a0');
    a('        move.w (a0,d0.w),fp_mx');
    a('        move.w fp_rdir,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_diry,a0');
    a('        move.w (a0,d0.w),fp_my');
    a('        jsr fp_amtry');
    a('fp_amnext: addq.w #1,fp_i');
    a('        cmpi.w #' + aliens + ',fp_i');
    a('        blt fp_aml');
    a('        moveq #0,d0');
    a('        rts');
    a('fp_amx: move.w #0,fp_my');
    a('        move.w #1,fp_mx');
    a('        tst.w fp_dx2');
    a('        bge fp_amtry');
    a('        move.w #-1,fp_mx');
    a('        bra fp_amtry');
    a('fp_amy2: move.w #0,fp_mx');
    a('        move.w #1,fp_my');
    a('        tst.w fp_dy2');
    a('        bge fp_amtry');
    a('        move.w #-1,fp_my');
    a('        bra fp_amtry');
    /* lepes fp_mx/fp_my iranyba; d0=1 siker */
    a('fp_amtry: move.w fp_cx,d0');
    a('        add.w fp_mx,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_cy,d0');
    a('        add.w fp_my,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_get');
    a('        cmpi.b #35,d0');
    a('        beq fp_amno');
    a('        cmpi.b #69,d0');
    a('        beq fp_amno');
    a('        move.w fp_tx,d0');
    a('        cmp.w fp_px,d0');
    a('        bne fp_amfree');
    a('        move.w fp_ty,d0');
    a('        cmp.w fp_py,d0');
    a('        beq fp_amno');
    a('fp_amfree: move.w #0,fp_j');
    a('fp_amfl: move.w fp_j,d0');
    a('        cmp.w fp_i,d0');
    a('        beq fp_amfnext');
    a('        lsl.w #1,d0');
    a('        lea fp_ahp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq fp_amfnext');
    a('        lea fp_ax,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w fp_tx,d1');
    a('        bne fp_amfnext');
    a('        lea fp_ay,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w fp_ty,d1');
    a('        beq fp_amno');
    a('fp_amfnext: addq.w #1,fp_j');
    a('        cmpi.w #' + aliens + ',fp_j');
    a('        blt fp_amfl');
    a('        move.w fp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ax,a0');
    a('        move.w fp_tx,(a0,d0.w)');
    a('        lea fp_ay,a0');
    a('        move.w fp_ty,(a0,d0.w)');
    a('        moveq #1,d0');
    a('        rts');
    a('fp_amno: moveq #0,d0');
    a('        rts');
    /* ---------- rajzolas (v9.4.28: texturazott folyoso) ---------- */
    function drawCeiling() {
      blitPx(0, 16, 320, 112, 15);
      /* hossziranyu gerendak a vanising point fele */
      steppedLine(24, 16, 132, 100, 6, 3);
      steppedLine(296, 16, 188, 100, 6, 3);
      steppedLine(88, 16, 148, 100, 10, 3);
      steppedLine(232, 16, 172, 100, 10, 3);
      vlinePx(159, 16, 84, 6);
      vlinePx(161, 16, 84, 6);
      /* keresztgerendak a kereteknel */
      for (var i = 1; i < 6; i++) {
        blitPx(FR[i][0], FR[i][1] - 1, FR[i][2], 2, 6);
        if (i <= 2) blitPx(FR[i][0], FR[i][1] + 1, FR[i][2], 1, 10);
      }
      /* lampasor: haz + feny + mag, melyseggel zsugorodva (blitter) */
      var lampW = [144, 112, 96, 64, 48];
      for (var j = 0; j < 5; j++) {
        var sy = FR[j][1], sh = FR[j + 1][1] - FR[j][1];
        var hh = Math.max(4, sh - 10), hy = sy + 5, hw = lampW[j];
        blitPx(160 - hw / 2, hy, hw, hh, 6);
        if (hh > 5) blitPx(160 - (hw - 32) / 2, hy + 2, hw - 32, hh - 4, 7);
        if (hh > 8) blitPx(160 - (hw - 64) / 2, hy + 4, hw - 64, hh - 8, 14);
        if (j === 0) rectPx(160 - hw / 2 + 8, hy + hh, hw - 16, 2, 7, 1, 15);
      }
      /* szellozoracsok ketoldalt elol */
      [44, 244].forEach(function (vx) {
        hlinePx(vx, 22, 32, 6); hlinePx(vx, 26, 32, 10);
        hlinePx(vx, 30, 32, 6);
      });
      /* kabel a lampatol a falhoz */
      steppedLine(72, 24, 8, 34, 10, 3);
      steppedLine(248, 24, 312, 34, 10, 3);
    }
    function drawFloor() {
      blitPx(0, 128, 320, 112, 13);
      var walkW = [192, 160, 128, 96, 64];
      var sideW = [96, 80, 64, 48, 32];
      for (var i = 0; i < 5; i++) {
        var yTop = FR[i + 1][1] + FR[i + 1][3];
        var yBot = FR[i][1] + FR[i][3];
        var sh = yBot - yTop;
        /* oldalso csempek valtakozva */
        if (i % 2 === 0 && i > 0) {
          blitPx(0, yTop, sideW[i], sh, 8);
          blitPx(320 - sideW[i], yTop, sideW[i], sh, 8);
        }
        /* kozponti jarda savonkent (lepcsos perspektiva) */
        blitPx(160 - walkW[i] / 2, yTop, walkW[i], sh, 15);
        /* veszelyjelzes a jarda szelein */
        if (i % 2 === 0) {
          blitPx(160 - walkW[i] / 2 - 16, yBot - Math.min(8, sh), 16, Math.min(8, sh), 7);
          blitPx(160 + walkW[i] / 2, yBot - Math.min(8, sh), 16, Math.min(8, sh), 7);
        }
      }
      /* csempe fugak: kereszt es hosszirany */
      for (var j = 1; j < 6; j++) {
        blitPx(FR[j][0], FR[j][1] + FR[j][3] - 1, FR[j][2], 2, 15);
        if (j <= 2) blitPx(FR[j][0], FR[j][1] + FR[j][3] + 1, FR[j][2], 1, 8);
      }
      vlinePx(159, 156, 84, 6);
      vlinePx(161, 156, 84, 6);
      steppedLine(24, 240, 132, 156, 15, 3);
      steppedLine(296, 240, 188, 156, 15, 3);
      steppedLine(88, 240, 148, 156, 8, 3);
      steppedLine(232, 240, 172, 156, 8, 3);
      /* padlofenyek es lampafeny tukrozodes */
      rectPx(54, 212, 4, 3, 10); rectPx(262, 212, 4, 3, 10);
      rectPx(86, 188, 4, 3, 10); rectPx(230, 188, 4, 3, 10);
      rectPx(120, 218, 80, 4, 7, 1, 13);
      /* lefolyo racs elol kozepen */
      rectPx(144, 228, 32, 7, 15);
      [148, 156, 164, 172].forEach(function (gx) { rectPx(gx, 228, 2, 7, 10); });
    }
    function drawPanel(i, side) {
      var f = FR[i], n = FR[i + 1];
      var x0 = side ? 320 - n[0] : f[0];
      var x1 = side ? 320 - f[0] : n[0];
      var w = x1 - x0;
      var yTO = f[1], yTI = n[1], yBI = n[1] + n[3], yBO = f[1] + f[3];
      var ih = n[3];
      var openVar = side ? 'fp_ropen' : 'fp_lopen';
      var base = side ? 15 : 6;
      var hi = side ? 6 : 10;
      var seam = side ? 6 : 15;
      var accent = side ? 8 : 10;
      var id = uid++;
      a('        tst.w ' + openVar);
      a('        bne fp_popen' + id);
      /* --- tomor oldalfal: paneltextura --- */
      blitPx(x0, yTI, w, ih, base);
      var bandH = Math.max(4, ih >> 3);
      blitPx(x0, yTI, w, Math.max(3, ih >> 4), hi);
      blitPx(x0, yBI - bandH, w, bandH, side ? 13 : 15);
      triPx(side ? x1 : x0, yTO, yTI - yTO, 1, w, base, side);
      triPx(side ? x1 : x0, yBI, yBO - yBI, w, 1, side ? 13 : 15, side);
      if (i <= 1) {
        rectPx(x0, yTI + Math.max(3, ih >> 4), w, 3, base, 1, hi);
        rectPx(x0, yBI - bandH - 3, w, 3, base, 1, 15);
      }
      /* vizszintes fugak perspektiva lejtoessel */
      [0.33, 0.66].forEach(function (fr) {
        var yO = Math.round(f[1] + fr * f[3]);
        var yI = Math.round(n[1] + fr * n[3]);
        if (side) steppedLine(x0, yI, x1, yO, seam, 2);
        else steppedLine(x0, yO, x1, yI, seam, 2);
        if (i === 0) {
          if (side) steppedLine(x0, yI + 1, x1, yO + 1, hi, 2);
          else steppedLine(x0, yO + 1, x1, yI + 1, hi, 2);
        }
      });
      /* fuggoleges fuga kozepen + belso el keret */
      if (i <= 2) {
        var xm = Math.round((x0 + x1) / 2);
        vlinePx(xm, Math.round((yTO + yTI) / 2),
          Math.round((yBO + yBI) / 2) - Math.round((yTO + yTI) / 2), seam);
      }
      vlinePx(side ? x0 + 1 : x1 - 2, yTI, ih, accent);
      /* cso a fal tetejen */
      if (i <= 2) {
        if (side) steppedLine(x0, yTI + 7, x1, yTO + 7, 10, 2);
        else steppedLine(x0, yTO + 7, x1, yTI + 7, 10, 2);
      }
      /* szellozo betet */
      if (i <= 3) {
        var vx = x0 + (w >= 32 ? 6 : 3), vw = w - (w >= 32 ? 12 : 6);
        var vy = Math.round(yTI + ih * 0.34), vh = Math.round(ih * 0.16);
        hlinePx(vx, vy, vw, seam); hlinePx(vx, vy + vh, vw, seam);
        for (var s = 1; s <= 2; s++)
          hlinePx(vx + 2, vy + Math.round(vh * s / 3), vw - 4, side ? 10 : 15);
      }
      /* fali lampa minden masodik melysegben */
      if (i % 2 === 0) {
        var cxm = Math.round((x0 + x1) / 2), ly = Math.round(yTI + ih * 0.15);
        discPx(cxm, ly, i < 2 ? 4 : 3, 8);
        plotPx(cxm, ly, 7);
        plotPx(cxm - 1, ly - 1, 14);
        hlinePx(cxm - 4, ly - (i < 2 ? 7 : 5), 9, 15);
      }
      /* veszelycsik es szegecsek alul / belso elen */
      for (var k = 0; k < 3; k++)
        rectPx(x0 + 3 + Math.round(k * w / 3), yBI - 8 - k * 2, 6, 3, 7);
      for (var r = 1; r <= 4; r++)
        plotPx(side ? x0 + 4 : x1 - 5, Math.round(yTI + ih * r / 5), 14);
      a('        bra fp_pdone' + id);
      /* --- nyilas: sotet melyseg belso alaguttal --- */
      a('fp_popen' + id + ':');
      blitPx(x0, yTI, w, ih, 15);
      triPx(side ? x1 : x0, yTO, yTI - yTO, 1, w, 15, side);
      triPx(side ? x1 : x0, yBI, yBO - yBI, w, 1, 13, side);
      var inset = w >= 32 ? 8 : 4;
      var ix = x0 + inset, iw = w - 2 * inset;
      var iy = Math.round(yTI + ih * 0.12), ihh = Math.round(ih * 0.76);
      if (iw >= 16) blitPx(ix, iy, iw, ihh, 6);
      else rectPx(ix, iy, iw, ihh, 6);
      rectPx(ix + Math.round(iw / 4), iy + Math.round(ihh * 0.16),
        Math.max(2, Math.round(iw / 2)), Math.round(ihh * 0.62), 15);
      rectPx(ix + Math.round(iw / 4), iy + Math.round(ihh * 0.16),
        Math.max(2, Math.round(iw / 2)), 4, 15, 1, 6);
      /* tavoli feny es padlosav a nyilasban */
      discPx(Math.round((x0 + x1) / 2), iy + Math.round(ihh * 0.34),
        i < 2 ? 6 : 4, 10);
      discPx(Math.round((x0 + x1) / 2), iy + Math.round(ihh * 0.34),
        i < 2 ? 3 : 2, 14);
      rectPx(ix, iy + ihh - 6, iw, 6, 13);
      rectPx(ix, iy + ihh - 10, iw, 4, 7, 1, 15);
      /* befelé vezeto elek */
      steppedLine(x0, yTI, ix, iy, 10, 2);
      steppedLine(x1, yTI, ix + iw, iy, 10, 2);
      steppedLine(x0, yBI, ix, iy + ihh, 8, 2);
      steppedLine(x1, yBI, ix + iw, iy + ihh, 8, 2);
      vlinePx(x0 + 1, yTI, ih, 8);
      vlinePx(x1 - 2, yTI, ih, 8);
      hlinePx(x0, yTI, w, 8);
      rectPx(Math.round((x0 + x1) / 2) - 4, yTI + 4, 8, 3, 7);
      a('fp_pdone' + id + ':');
    }
    function drawBackwall(d) {
      var f = FR[d], x = f[0], y = f[1], w = f[2], h = f[3];
      var id = uid++;
      if (d === 5) {
        /* tavoli sotet alagutvege, ha a fal meg messzebb van */
        a('        cmpi.w #6,fp_dist');
        a('        blt fp_bwnorm' + id);
        blitPx(x, y, w, h, 15);
        rectPx(x + 10, y + 8, w - 20, h - 16, 6, 1, 15);
        discPx(160, y + Math.round(h * 0.42), 5, 10);
        discPx(160, y + Math.round(h * 0.42), 2, 14);
        hlinePx(x, y, w, 10); hlinePx(x, y + h - 1, w, 8);
        vlinePx(x, y, h, 10); vlinePx(x + w - 1, y, h, 10);
        a('        bra fp_bwdone' + id);
        a('fp_bwnorm' + id + ':');
      }
      blitPx(x, y, w, h, d >= 4 ? 15 : 6);
      var topH = Math.max(4, h >> 3), botH = Math.max(4, Math.round(h / 10));
      blitPx(x, y, w, topH, 15);
      blitPx(x, y + h - botH, w, botH, 13);
      if (d <= 3) rectPx(x, y + topH, w, 4, 6, 1, 15);
      /* panelracs */
      vlinePx(x + Math.round(w / 8), y + topH, h - topH - botH, 15);
      vlinePx(x + Math.round(7 * w / 8), y + topH, h - topH - botH, 15);
      blitPx(x, y + Math.round(h / 4), w, 2, 15);
      blitPx(x, y + Math.round(3 * h / 4), w, 2, 15);
      /* csovek a szeleken */
      vlinePx(x + 3, y, h, 10);
      vlinePx(x + w - 4, y, h, 10);
      /* szellozok az ajto ket oldalan */
      if (d <= 4) {
        [x + Math.round(w / 16), x + w - Math.round(w / 16) - Math.round(w / 8)]
          .forEach(function (vx) {
            var vw = Math.round(w / 8), vy = y + Math.round(h * 0.32);
            var vh = Math.round(h * 0.26);
            rectPx(vx, vy, vw, vh, 15);
            for (var s = 1; s <= 4; s++)
              hlinePx(vx + 2, vy + Math.round(vh * s / 5), vw - 4, 10);
            hlinePx(vx, vy, vw, 8);
          });
      }
      /* ajto kozepen */
      var dw = w / 2, dh = Math.round(h * 0.75);
      var dx = 160 - dw / 2, dy = y + h - dh;
      rectPx(dx - 3, dy - 4, dw + 6, 4, 8);
      vlinePx(dx - 3, dy - 4, dh + 4, 8);
      vlinePx(dx + dw + 2, dy - 4, dh + 4, 8);
      a('        tst.w fp_exitflag');
      a('        bne fp_bwexit' + id);
      blitPx(dx, dy, dw, dh, 15);
      a('        bra fp_bwdoor' + id);
      a('fp_bwexit' + id + ':');
      blitPx(dx, dy, dw, dh, 5);
      a('fp_bwdoor' + id + ':');
      /* ajtolapok, ablakres, kilincsek */
      vlinePx(160, dy, dh, 14);
      vlinePx(dx + Math.round(dw / 4), dy, dh, 6);
      vlinePx(dx + Math.round(3 * dw / 4), dy, dh, 6);
      blitPx(dx, dy + Math.round(dh / 3), dw, 2, 6);
      blitPx(dx, dy + Math.round(2 * dh / 3), dw, 2, 6);
      rectPx(160 - Math.round(dw / 4), dy + Math.round(dh * 0.12),
        Math.round(dw / 2), Math.max(3, Math.round(dh / 14)), 10);
      rectPx(160 - Math.round(dw / 6), dy + Math.round(dh * 0.12) + 1,
        Math.round(dw / 3), Math.max(1, Math.round(dh / 14) - 2), 14);
      discPx(160 - Math.max(4, Math.round(dw / 10)), dy + Math.round(dh * 0.52),
        Math.max(2, Math.round(dw / 28)), 7);
      discPx(160 + Math.max(4, Math.round(dw / 10)), dy + Math.round(dh * 0.52),
        Math.max(2, Math.round(dw / 28)), 7);
      for (var k = 0; k < 6; k += 2)
        rectPx(dx + 4 + Math.round(k * dw / 6), dy + dh - 8,
          Math.max(3, Math.round(dw / 12)), 5, 7);
      plotPx(dx + 3, dy + 3, 14); plotPx(dx + dw - 4, dy + 3, 14);
      plotPx(dx + 3, dy + dh - 4, 14); plotPx(dx + dw - 4, dy + dh - 4, 14);
      /* jelzolampa / tabla az ajto folott */
      a('        tst.w fp_exitflag');
      a('        bne fp_bwsign' + id);
      rectPx(160 - Math.round(dw / 4), y + topH + 4, Math.round(dw / 2),
        Math.max(4, Math.round(h / 16)), 8);
      a('        bra fp_bwsign2' + id);
      a('fp_bwsign' + id + ':');
      rectPx(160 - Math.round(dw / 4), y + topH + 4, Math.round(dw / 2),
        Math.max(4, Math.round(h / 16)), 5);
      txt('fp_s_exit', 17, Math.round(y / 8) + 2, 14);
      a('fp_bwsign2' + id + ':');
      discPx(160, y + topH + 4 + Math.round(h / 32), Math.max(2, Math.round(h / 40)), 4);
      /* vezerlopanel jobb oldalt */
      if (d <= 3) {
        var px2 = x + w - Math.round(w / 8) - Math.round(w / 16);
        var py2 = y + Math.round(h * 0.64), pw2 = Math.round(w / 8);
        var ph2 = Math.round(h * 0.2);
        rectPx(px2, py2, pw2, ph2, 15);
        hlinePx(px2, py2, pw2, 10);
        discPx(px2 + Math.round(pw2 / 4), py2 + Math.round(ph2 / 3), 2, 4);
        discPx(px2 + Math.round(pw2 / 2), py2 + Math.round(ph2 / 3), 2, 5);
        discPx(px2 + Math.round(3 * pw2 / 4), py2 + Math.round(ph2 / 3), 2, 7);
        for (var b = 0; b < 4; b++)
          plotPx(px2 + 4 + b * Math.round(pw2 / 5), py2 + Math.round(2 * ph2 / 3), 14);
      }
      if (d === 5) a('fp_bwdone' + id + ':');
    }
    /* idegen pont segedek: x = acx +- awd*num>>shift, y = atop + aht*num>>shift */
    function alienPt(xVar, yVar, xNum, xShift, xSub, yNum, yShift) {
      fracV(xVar, 'fp_awd', xNum, xShift, 'fp_acx', 0, xSub);
      fracV(yVar, 'fp_aht', yNum, yShift, 'fp_atop', 0, false);
    }
    function alienLine(x1n, x1s, x1sub, y1n, y1s, x2n, x2s, x2sub, y2n, y2s, c, thick) {
      var offs = thick ? [-2, 0, 2] : [0];
      offs.forEach(function (off) {
        alienPt('fp_gx', 'fp_gy', x1n, x1s, x1sub, y1n, y1s);
        if (off) setV('fp_gy', 'fp_gy', off);
        alienPt('fp_gx2', 'fp_gy2', x2n, x2s, x2sub, y2n, y2s);
        if (off) setV('fp_gy2', 'fp_gy2', off);
        linePx('fp_gx', 'fp_gy', 'fp_gx2', 'fp_gy2', c);
      });
    }
    function drawAlienBody() {
      /* arnyek a padlon */
      fracV('fp_gw', 'fp_awd', 5, 2, null, 0, false);
      fracV('fp_gh', 'fp_aht', 1, 4, null, 4, false);
      setV('fp_gy', 'fp_afeet', -4);
      trapPx('fp_acx', 'fp_gy', 'fp_gh', 'fp_awd', 'fp_gw', 15, 1, 13);
      /* farok balra */
      alienLine(1, 1, true, 10, 4, 7, 3, true, 12, 4, 3, false);
      alienLine(7, 3, true, 12, 4, 3, 2, true, 15, 4, 3, false);
      alienLine(7, 3, true, 12, 4, 3, 2, true, 14, 4, 12, false);
      /* labak */
      [-1, 1].forEach(function (sgn) {
        fracV('fp_gx', 'fp_awd', 1, 2, 'fp_acx', 0, sgn < 0);
        fracV('fp_gy', 'fp_aht', 11, 4, 'fp_atop', 0, false);
        fracV('fp_gh', 'fp_aht', 5, 4, null, 0, false);
        fracV('fp_gw', 'fp_awd', 1, 2, null, 0, false);
        fracV('fp_gw2', 'fp_awd', 1, 3, null, 2, false);
        trapPx('fp_gx', 'fp_gy', 'fp_gh', 'fp_gw', 'fp_gw2', 5);
        /* karmok */
        for (var k = -1; k <= 1; k++) {
          fracV('fp_gx2', 'fp_awd', 1, 2, 'fp_acx', k * 3, sgn < 0);
          setV('fp_gy', 'fp_afeet', -2);
          setV('fp_gy2', 'fp_afeet', 2);
          fracV('fp_gx', 'fp_awd', 1, 2, 'fp_acx', 0, sgn < 0);
          linePx('fp_gx', 'fp_gy', 'fp_gx2', 'fp_gy2', 14);
        }
      });
      /* karok karmokkal (test mogott indulnak) */
      [-1, 1].forEach(function (sgn) {
        var sub = sgn < 0;
        alienLine(3, 3, sub, 6, 4, 3, 2, sub, 9, 4, 5, true);
        alienLine(3, 2, sub, 9, 4, 5, 3, sub, 12, 4, 5, true);
        alienLine(3, 2, sub, 9, 4, 5, 3, sub, 11, 4, 12, false);
        for (var k = -1; k <= 1; k++) {
          alienPt('fp_gx', 'fp_gy', 5, 3, sub, 12, 4);
          alienPt('fp_gx2', 'fp_gy2', 5, 3, sub, 14, 4);
          setV('fp_gx2', 'fp_gx2', sgn * k * 4);
          linePx('fp_gx', 'fp_gy', 'fp_gx2', 'fp_gy2', 14);
        }
      });
      /* test trapezzal, feny es arnyek savokkal */
      fracV('fp_gy', 'fp_aht', 1, 2, 'fp_atop', 0, false);
      setV('fp_gy', 'fp_gy', 0);
      fracV('fp_gy', 'fp_aht', 7, 5, 'fp_atop', 0, false);
      fracV('fp_gh', 'fp_aht', 17, 5, null, 0, false);
      fracV('fp_gw', 'fp_awd', 5, 3, null, 0, false);
      fracV('fp_gw2', 'fp_awd', 15, 4, null, 0, false);
      trapPx('fp_acx', 'fp_gy', 'fp_gh', 'fp_gw', 'fp_gw2', 5);
      alienLine(1, 3, true, 8, 4, 3, 3, true, 12, 4, 12, true);
      alienLine(1, 2, false, 8, 4, 7, 4, false, 12, 4, 15, true);
      /* has */
      fracV('fp_gy', 'fp_aht', 3, 3, 'fp_atop', 0, false);
      fracV('fp_gh', 'fp_aht', 5, 4, null, 0, false);
      fracV('fp_gw', 'fp_awd', 1, 3, null, 0, false);
      fracV('fp_gw2', 'fp_awd', 1, 1, null, 0, false);
      trapPx('fp_acx', 'fp_gy', 'fp_gh', 'fp_gw', 'fp_gw2', 12, 1, 5);
      /* has szelvenyek es bordak */
      [10, 12, 14].forEach(function (yn) {
        fracV('fp_gy', 'fp_aht', yn, 4, 'fp_atop', 0, false);
        fracV('fp_gw', 'fp_awd', yn, 5, null, 0, false);
        centerX('fp_gx', 'fp_acx', 'fp_gw');
        hlinePx('fp_gx', 'fp_gy', 'fp_gw', 3);
      });
      alienLine(0, 0, false, 8, 4, 3, 3, true, 10, 4, 3, false);
      alienLine(0, 0, false, 8, 4, 3, 3, false, 10, 4, 3, false);
      /* test korvonal */
      alienLine(5, 4, true, 7, 5, 15, 5, true, 12, 4, 15, false);
      alienLine(5, 4, false, 7, 5, 15, 5, false, 12, 4, 15, false);
      /* hat tuskeek */
      [-1, 0, 1].forEach(function (k) {
        fracV('fp_gx', 'fp_awd', Math.abs(k), 2, 'fp_acx', 0, k < 0);
        fracV('fp_gy', 'fp_aht', 3, 4, 'fp_atop', 0, false);
        fracV('fp_gh', 'fp_aht', 1, 3, null, 0, false);
        fracV('fp_gw', 'fp_awd', 1, 3, null, 2, false);
        trapPx('fp_gx', 'fp_gy', 'fp_gh', 1, 'fp_gw', 12);
      });
      /* fej: koponya + allkapocs */
      fracV('fp_gh', 'fp_aht', 1, 2, null, 0, false);
      fracV('fp_gw', 'fp_awd', 1, 1, null, 0, false);
      fracV('fp_gw2', 'fp_awd', 11, 4, null, 0, false);
      trapPx('fp_acx', 'fp_atop', 'fp_gh', 'fp_gw', 'fp_gw2', 12);
      alienLine(1, 3, true, 1, 4, 1, 2, true, 3, 4, 5, true);
      fracV('fp_gy', 'fp_aht', 3, 4, 'fp_atop', 0, false);
      fracV('fp_gh', 'fp_aht', 1, 3, null, 0, false);
      fracV('fp_gw', 'fp_awd', 11, 4, null, 0, false);
      fracV('fp_gw2', 'fp_awd', 1, 1, null, 0, false);
      trapPx('fp_acx', 'fp_gy', 'fp_gh', 'fp_gw', 'fp_gw2', 5);
      /* fej tuske es szarvak */
      fracV('fp_gy', 'fp_aht', 1, 4, 'fp_atop', 0, true);
      fracV('fp_gh', 'fp_aht', 1, 3, null, 2, false);
      fracV('fp_gw', 'fp_awd', 1, 3, null, 2, false);
      trapPx('fp_acx', 'fp_gy', 'fp_gh', 1, 'fp_gw', 14);
      alienLine(1, 2, true, 2, 4, 3, 2, true, 0, 4, 14, false);
      alienLine(1, 2, false, 2, 4, 3, 2, false, 0, 4, 14, false);
      /* szemoldok, izzo szemek */
      alienLine(1, 3, true, 2, 4, 0, 0, false, 3, 4, 15, false);
      alienLine(1, 3, false, 2, 4, 0, 0, false, 3, 4, 15, false);
      [-1, 1].forEach(function (sgn) {
        alienPt('fp_gx', 'fp_gy', 1, 3, sgn < 0, 3, 4);
        fracV('fp_gr', 'fp_awd', 1, 4, null, 2, false);
        discPx('fp_gx', 'fp_gy', 'fp_gr', 8);
        fracV('fp_gr', 'fp_awd', 1, 4, null, 0, false);
        discPx('fp_gx', 'fp_gy', 'fp_gr', 4);
        plotPx('fp_gx', 'fp_gy', 7);
        setV('fp_gx', 'fp_gx', -1);
        setV('fp_gy', 'fp_gy', -1);
        plotPx('fp_gx', 'fp_gy', 14);
      });
      /* orrlyukak, szaj, fogak */
      alienPt('fp_gx', 'fp_gy', 1, 4, true, 7, 5);
      plotPx('fp_gx', 'fp_gy', 15);
      alienPt('fp_gx', 'fp_gy', 1, 4, false, 7, 5);
      plotPx('fp_gx', 'fp_gy', 15);
      fracV('fp_gy', 'fp_aht', 4, 4, 'fp_atop', 0, false);
      fracV('fp_gw', 'fp_awd', 1, 1, null, 0, false);
      centerX('fp_gx', 'fp_acx', 'fp_gw');
      fracV('fp_gh', 'fp_aht', 1, 4, null, 0, false);
      rectPx('fp_gx', 'fp_gy', 'fp_gw', 'fp_gh', 15);
      a('        cmpi.w #5,fp_fwd');
      a('        bge fp_alien_wound');
      for (var k = -2; k <= 2; k++) {
        fracV('fp_gx', 'fp_awd', Math.abs(k), 3, 'fp_acx', 0, k < 0);
        fracV('fp_gy', 'fp_aht', 4, 4, 'fp_atop', 0, false);
        setV('fp_gx2', 'fp_gx', k);
        fracV('fp_gy2', 'fp_aht', 5, 4, 'fp_atop', 0, false);
        linePx('fp_gx', 'fp_gy', 'fp_gx2', 'fp_gy2', 14);
        if (k < 2) {
          fracV('fp_gx', 'fp_awd', Math.abs(2 * k + 1), 4, 'fp_acx', 0, k < 0);
          fracV('fp_gy', 'fp_aht', 5, 4, 'fp_atop', 0, false);
          setV('fp_gx2', 'fp_gx', 0);
          fracV('fp_gy2', 'fp_aht', 9, 5, 'fp_atop', 0, false);
          linePx('fp_gx', 'fp_gy', 'fp_gx2', 'fp_gy2', 14);
        }
      }
      /* seb, ha mar csak 1 eletereje van */
      a('fp_alien_wound: cmpi.w #1,fp_ahpc');
      a('        bgt fp_alien_done');
      alienLine(1, 4, true, 8, 4, 1, 4, false, 11, 4, 4, false);
      alienLine(1, 4, false, 8, 4, 1, 3, true, 11, 4, 4, false);
      discPx('fp_acx', 'fp_gy', 3, 4);
      a('fp_alien_done:');
    }
    function drawPickupBody() {
      /* arnyek */
      fracV('fp_gw', 'fp_pwd', 5, 2, null, 0, false);
      setV('fp_gy', 'fp_pfeet', -3);
      trapPx(160, 'fp_gy', 6, 'fp_pwd', 'fp_gw', 15, 1, 13);
      a('        cmpi.w #43,fp_ch');
      a('        beq fp_pk_heal');
      /* --- loszerdoboz --- */
      fracV('fp_gx', 'fp_pwd', 1, 1, null, 0, false);
      a('        move.w #160,d0');
      a('        sub.w fp_gx,d0');
      a('        move.w d0,fp_gx');
      fracV('fp_gy', 'fp_pht', 1, 2, 'fp_ptop', 0, false);
      fracV('fp_gh', 'fp_pht', 3, 2, null, 0, false);
      rectPx('fp_gx', 'fp_gy', 'fp_pwd', 'fp_gh', 13);
      fracV('fp_gw', 'fp_pwd', 3, 2, null, 0, false);
      fracV('fp_gh', 'fp_pht', 1, 2, null, 0, false);
      trapPx(160, 'fp_ptop', 'fp_gh', 'fp_gw', 'fp_pwd', 8);
      /* elolap, csik, fogantyu */
      fracV('fp_gx', 'fp_pwd', 3, 3, null, 0, false);
      a('        move.w #160,d0');
      a('        sub.w fp_gx,d0');
      a('        move.w d0,fp_gx');
      fracV('fp_gy', 'fp_pht', 5, 3, 'fp_ptop', 0, false);
      fracV('fp_gw', 'fp_pwd', 3, 2, null, 0, false);
      fracV('fp_gh', 'fp_pht', 1, 2, null, 0, false);
      rectPx('fp_gx', 'fp_gy', 'fp_gw', 'fp_gh', 15);
      fracV('fp_gy', 'fp_pht', 1, 1, 'fp_ptop', 0, false);
      hlinePx('fp_gx', 'fp_gy', 'fp_gw', 7);
      /* toltenyek a dobozban */
      [-1, 0, 1].forEach(function (k) {
        fracV('fp_gx', 'fp_pwd', Math.abs(k), 2, null, 160, k < 0);
        setV('fp_gx', 'fp_gx', -2);
        fracV('fp_gy', 'fp_pht', 1, 2, 'fp_ptop', 0, false);
        fracV('fp_gh', 'fp_pht', 1, 2, null, 0, false);
        rectPx('fp_gx', 'fp_gy', 4, 'fp_gh', 7);
        setV('fp_gx', 'fp_gx', 2);
        fracV('fp_gy2', 'fp_pht', 1, 2, 'fp_ptop', 0, false);
        fracV('fp_gy', 'fp_pht', 1, 3, 'fp_ptop', 0, false);
        linePx('fp_gx', 'fp_gy', 'fp_gx', 'fp_gy2', 8);
      });
      a('        bra fp_pk_done');
      /* --- gyogycsomag --- */
      a('fp_pk_heal:');
      fracV('fp_gw', 'fp_pwd', 5, 2, null, 0, false);
      setV('fp_gy', 'fp_ptop', -2);
      fracV('fp_gh', 'fp_pht', 1, 1, null, 4, false);
      trapPx(160, 'fp_gy', 'fp_gh', 'fp_pwd', 'fp_gw', 5, 1, 13);
      fracV('fp_gx', 'fp_pwd', 1, 1, null, 0, false);
      a('        move.w #160,d0');
      a('        sub.w fp_gx,d0');
      a('        move.w d0,fp_gx');
      fracV('fp_gy', 'fp_pht', 1, 2, 'fp_ptop', 0, false);
      fracV('fp_gh', 'fp_pht', 3, 2, null, 0, false);
      rectPx('fp_gx', 'fp_gy', 'fp_pwd', 'fp_gh', 14);
      fracV('fp_gw', 'fp_pwd', 3, 2, null, 0, false);
      fracV('fp_gh', 'fp_pht', 1, 2, null, 0, false);
      trapPx(160, 'fp_ptop', 'fp_gh', 'fp_gw', 'fp_pwd', 11);
      /* piros kereszt */
      fracV('fp_gw', 'fp_pwd', 1, 3, null, 2, false);
      centerX('fp_gx', 'fp_pcx', 'fp_gw');
      fracV('fp_gy', 'fp_pht', 3, 3, 'fp_ptop', 0, false);
      fracV('fp_gh', 'fp_pht', 1, 1, null, 0, false);
      rectPx('fp_gx', 'fp_gy', 'fp_gw', 'fp_gh', 4);
      fracV('fp_gw', 'fp_pwd', 1, 1, null, 0, false);
      centerX('fp_gx', 'fp_pcx', 'fp_gw');
      fracV('fp_gy', 'fp_pht', 9, 4, 'fp_ptop', 0, false);
      fracV('fp_gh', 'fp_pht', 1, 3, null, 2, false);
      rectPx('fp_gx', 'fp_gy', 'fp_gw', 'fp_gh', 4);
      plotPx(150, 'fp_ptop', 14);
      a('fp_pk_done:');
    }
    function drawWeapon(off) {
      var y = function (v) { return v + off; };
      /* karok / ujjak alul ketoldalt */
      trapPx(108, y(222), 18, 34, 56, 6);
      trapPx(212, y(222), 18, 34, 56, 6);
      trapPx(134, y(226), 14, 18, 26, 11);
      trapPx(186, y(226), 14, 18, 26, 11);
      hlinePx(124, y(230), 20, 8);
      hlinePx(176, y(230), 20, 8);
      if (wmode === 1) {
        /* soretes: dupla cso, pumpa markolat */
        rectPx(144, y(168), 14, 36, 6);
        rectPx(162, y(168), 14, 36, 6);
        rectPx(146, y(162), 10, 8, 15);
        rectPx(164, y(162), 10, 8, 15);
        rectPx(148, y(164), 6, 4, 10);
        rectPx(166, y(164), 6, 4, 10);
        vlinePx(160, y(168), 36, 10);
        trapPx(160, y(198), 20, 44, 34, 13);
        [202, 207, 212].forEach(function (ry) {
          hlinePx(140, y(ry), 40, 15);
        });
        trapPx(160, y(218), 22, 34, 46, 15);
        rectPx(190, y(206), 9, 18, 4);
        rectPx(190, y(206), 9, 6, 7);
        rectPx(158, y(152), 4, 10, 15);
        plotPx(160, y(150), 7);
      } else if (wmode === 2) {
        /* lezer: karcsu test, izzo mag, tekercsek, szarnyak */
        trapPx(160, y(182), 42, 16, 36, 15);
        trapPx(160, y(182), 42, 8, 18, 10);
        rectPx(156, y(166), 8, 20, 6);
        discPx(160, y(164), 6, 10);
        discPx(160, y(164), 3, 14);
        [190, 198, 206].forEach(function (ry) {
          hlinePx(146, y(ry), 28, 10);
          hlinePx(146, y(ry) + 2, 28, 6);
        });
        triPx(144, y(192), 22, 1, 16, 6, 1);
        triPx(176, y(192), 22, 1, 16, 6, 0);
        trapPx(160, y(224), 16, 32, 42, 6);
        rectPx(158, y(154), 4, 8, 15);
        plotPx(160, y(152), 10);
      } else {
        /* pisztoly: szan, cso, iranyzek, markolat */
        rectPx(152, y(160), 16, 26, 6);
        rectPx(155, y(154), 10, 8, 15);
        rectPx(157, y(156), 6, 4, 10);
        vlinePx(152, y(160), 26, 10);
        vlinePx(167, y(160), 26, 10);
        rectPx(158, y(144), 4, 12, 15);
        plotPx(160, y(142), 7);
        rectPx(138, y(184), 44, 14, 6);
        hlinePx(138, y(184), 44, 10);
        hlinePx(138, y(197), 44, 8);
        [142, 146, 150, 170, 174, 178].forEach(function (sx) {
          vlinePx(sx, y(186), 10, 15);
        });
        rectPx(142, y(176), 6, 9, 15);
        rectPx(172, y(176), 6, 9, 15);
        trapPx(160, y(198), 18, 36, 28, 15);
        vlinePx(160, y(200), 12, 10);
        steppedLine(148, y(214), 160, y(226), 15, 2);
        steppedLine(172, y(214), 160, y(226), 15, 2);
        trapPx(160, y(224), 16, 40, 50, 13);
        [228, 233].forEach(function (ry) { hlinePx(142, y(ry), 36, 15); });
      }
      /* ujjak a markolaton */
      [144, 153, 162, 171].forEach(function (fx) {
        rectPx(fx, y(232), 7, 8, 11);
        hlinePx(fx, y(232), 7, 8);
      });
    }
    function drawMuzzleFlash() {
      var my = wmode === 2 ? 164 : (wmode === 1 ? 166 : 158);
      my += 5;
      discPx(160, my, 17, 8);
      var rays = [[0, -36], [24, -26], [36, 0], [24, 22], [0, 30],
                  [-24, 22], [-36, 0], [-24, -26]];
      rays.forEach(function (r, idx) {
        linePx(160, my, 160 + r[0], my + r[1], idx % 2 ? 8 : 7);
        linePx(161, my, 161 + r[0], my + r[1], 14);
      });
      discPx(160, my, 12, 7);
      discPx(160, my, 6, 14);
    }
    function drawMinimap() {
      /* radar panel jobb fent, 4px/cella */
      blitPx(248, 16, 64, 62, 15);
      blitPx(248, 16, 64, 1, 10); blitPx(248, 77, 64, 1, 10);
      vlinePx(248, 16, 62, 10); vlinePx(311, 16, 62, 10);
      rectPx(248, 16, 8, 3, 8); rectPx(304, 16, 8, 3, 8);
      rectPx(248, 75, 8, 3, 8); rectPx(304, 75, 8, 3, 8);
      txt('fp_s_map', 34, 2, 10);
      var mx0 = 248, my0 = 28;
      for (var ry = 0; ry < rows.length; ry++) {
        for (var rx = 0; rx < rows[ry].length; rx++) {
          var ch = rows[ry][rx];
          var cx = mx0 + rx * 4 + 1, cy = my0 + ry * 4 + 1;
          if (ch === '#') {
            plotPx(cx, cy, 10); plotPx(cx + 1, cy + 1, 6);
          } else if (ch === 'E') {
            rectPx(cx, cy, 2, 2, 5);
          } else if (ch === 'A' || ch === '+') {
            /* csak ha meg nem vette fel */
            var id = uid++;
            mov('fp_tx', rx); mov('fp_ty', ry);
            a('        jsr fp_get');
            a('        cmpi.b #' + ch.charCodeAt(0) + ',d0');
            a('        bne fp_mm_skip' + id);
            rectPx(cx, cy, 2, 2, ch === 'A' ? 7 : 11);
            a('fp_mm_skip' + id + ':');
          }
        }
      }
      /* idegenek piros pontkent */
      a('        move.w #0,fp_i');
      a('fp_mm_al: move.w fp_i,d0');
      a('        lsl.w #1,d0');
      a('        lea fp_ahp,a0');
      a('        tst.w (a0,d0.w)');
      a('        beq fp_mm_anext');
      a('        lea fp_ax,a0');
      a('        move.w fp_i,d1');
      a('        lsl.w #1,d1');
      a('        move.w (a0,d1.w),d0');
      a('        lsl.w #2,d0');
      a('        addi.w #250,d0');
      a('        move.w d0,fp_gx');
      a('        lea fp_ay,a0');
      a('        move.w fp_i,d1');
      a('        lsl.w #1,d1');
      a('        move.w (a0,d1.w),d0');
      a('        lsl.w #2,d0');
      a('        addi.w #30,d0');
      a('        move.w d0,fp_gy');
      discPx('fp_gx', 'fp_gy', 2, 4);
      a('fp_mm_anext: addq.w #1,fp_i');
      a('        cmpi.w #' + aliens + ',fp_i');
      a('        blt fp_mm_al');
      /* jatekos feher pont + iranyjel */
      a('        move.w fp_px,d0');
      a('        lsl.w #2,d0');
      a('        addi.w #250,d0');
      a('        move.w d0,fp_gx');
      a('        move.w fp_py,d0');
      a('        lsl.w #2,d0');
      a('        addi.w #30,d0');
      a('        move.w d0,fp_gy');
      a('        jsr fp_dirvec');
      a('        move.w fp_gx,d0');
      a('        move.w fp_vx,d1');
      a('        lsl.w #2,d1');
      a('        add.w d1,d0');
      a('        move.w d0,fp_gx2');
      a('        move.w fp_gy,d0');
      a('        move.w fp_vy,d1');
      a('        lsl.w #2,d1');
      a('        add.w d1,d0');
      a('        move.w d0,fp_gy2');
      linePx('fp_gx', 'fp_gy', 'fp_gx2', 'fp_gy2', 7);
      discPx('fp_gx', 'fp_gy', 2, 14);
    }
    a('fp_draw: jsr fp_walldist');
    /* kijarat elottunk? */
    a('        move.w #0,fp_exitflag');
    a('        jsr fp_dirvec');
    a('        move.w fp_px,d0');
    a('        add.w fp_vx,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        add.w fp_vy,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_get');
    a('        cmpi.b #69,d0');
    a('        bne fp_dr_ceil');
    a('        move.w #1,fp_exitflag');
    a('fp_dr_ceil:');
    drawCeiling();
    drawFloor();
    /* hatsó fal a tavolsag szerint */
    for (var bd = 0; bd < 5; bd++) {
      a('        cmpi.w #' + (bd + 1) + ',fp_dist');
      a('        ble fp_bw_' + bd);
    }
    a('        bra fp_bw_5');
    for (var bd2 = 0; bd2 < 6; bd2++) {
      a('fp_bw_' + bd2 + ':');
      drawBackwall(bd2);
      a('        bra fp_bw_done');
    }
    a('fp_bw_done:');
    /* oldalfal panelek elolrol hatra */
    for (var pi = 0; pi < 5; pi++) {
      a('        cmpi.w #' + pi + ',fp_dist');
      a('        ble fp_panels_done');
      mov('fp_i', pi);
      a('        jsr fp_sidewall');
      drawPanel(pi, 0);
      drawPanel(pi, 1);
    }
    a('fp_panels_done:');
    /* felveheto targy elottunk latszik */
    a('        move.w #1,fp_i');
    a('fp_pdl: move.w fp_i,d0');
    a('        cmp.w fp_dist,d0');
    a('        bge fp_aliendraw');
    a('        cmpi.w #5,fp_i');
    a('        bgt fp_aliendraw');
    a('        jsr fp_dirvec');
    a('        move.w fp_px,d0');
    a('        move.w fp_vx,d1');
    a('        muls fp_i,d1');
    a('        add.w d1,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        move.w fp_vy,d1');
    a('        muls fp_i,d1');
    a('        add.w d1,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_get');
    a('        cmpi.b #65,d0');
    a('        beq fp_pd1');
    a('        cmpi.b #43,d0');
    a('        bne fp_pdnext');
    a('fp_pd1: move.w d0,fp_ch');
    a('        jsr fp_pickup_draw');
    a('fp_pdnext: addq.w #1,fp_i');
    a('        bra fp_pdl');
    /* idegenek tavolrol kozelre */
    a('fp_aliendraw: move.w #5,fp_f');
    a('fp_adl: move.w #0,fp_i');
    a('fp_adl2: move.w fp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ahp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq fp_adnext');
    a('        jsr fp_rel');
    a('        move.w fp_fwd,d0');
    a('        cmp.w fp_f,d0');
    a('        bne fp_adnext');
    a('        cmp.w fp_dist,d0');
    a('        bge fp_adnext');
    a('        cmpi.w #1,fp_side');
    a('        bgt fp_adnext');
    a('        cmpi.w #-1,fp_side');
    a('        blt fp_adnext');
    a('        jsr fp_alien_draw');
    a('fp_adnext: addq.w #1,fp_i');
    a('        cmpi.w #' + aliens + ',fp_i');
    a('        blt fp_adl2');
    a('        subq.w #1,fp_f');
    a('        tst.w fp_f');
    a('        bgt fp_adl');
    /* fegyver nezetmodell + torkolattuz (visszarugas) */
    a('        tst.w fp_flash');
    a('        beq fp_noflash');
    drawWeapon(5);
    drawMuzzleFlash();
    a('        bra fp_hurtframe');
    a('fp_noflash:');
    drawWeapon(0);
    /* serules: piros keret */
    a('fp_hurtframe: tst.w fp_hurt');
    a('        beq fp_cross');
    blitPx(0, 16, 320, 5, 4);
    blitPx(0, 235, 320, 5, 4);
    rectPx(0, 21, 320, 3, 4, 1, 15);
    vlinePx(1, 16, 224, 4);
    vlinePx(318, 16, 224, 4);
    rectPx(0, 16, 18, 5, 7);
    rectPx(302, 16, 18, 5, 7);
    /* celkereszt sprite kozepen */
    a('fp_cross: jsr sprite_hide');
    hlinePx(144, 127, 12, 10); hlinePx(164, 127, 12, 10);
    vlinePx(159, 112, 11, 10); vlinePx(159, 133, 11, 10);
    plotPx(159, 127, 7); plotPx(160, 127, 7);
    plotPx(159, 126, 7); plotPx(159, 128, 7);
    if (minimap) drawMinimap();
    a('        rts');
    /* gyors sor-kitolto (fp_fr*): az engine hline_px soronkenti
       overheadje teljes kepernyos texturanal tul nagy, ezert a
       teglalap/trapez/haromszog/korong sorai itt, szoros ciklusban
       irjak a bitplane-eket, elmaszkkal es sakktabla ditherrel */
    a('fp_frow: tst.w fp_frw');
    a('        ble fp_fr_d');
    a('        tst.w fp_frcy');
    a('        bmi fp_fr_d');
    a('        cmpi.w #256,fp_frcy');
    a('        bge fp_fr_d');
    a('        tst.w fp_frx');
    a('        bge fp_fr_c1');
    a('        move.w fp_frx,d0');
    a('        add.w d0,fp_frw');
    a('        move.w #0,fp_frx');
    a('        tst.w fp_frw');
    a('        ble fp_fr_d');
    a('fp_fr_c1: move.w fp_frx,d0');
    a('        add.w fp_frw,d0');
    a('        cmpi.w #320,d0');
    a('        ble fp_fr_c2');
    a('        move.w #320,d0');
    a('        sub.w fp_frx,d0');
    a('        move.w d0,fp_frw');
    a('fp_fr_c2: move.w fp_frx,d0');
    a('        lsr.w #3,d0');
    a('        move.w d0,fp_frbx');
    a('        move.w fp_frx,d0');
    a('        add.w fp_frw,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,fp_frex');
    a('        lsr.w #3,d0');
    a('        sub.w fp_frbx,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,fp_frcnt');
    a('        move.w fp_frx,d0');
    a('        andi.w #7,d0');
    a('        move.w #$FF,d1');
    a('        lsr.w d0,d1');
    a('        move.w d1,fp_frfm');
    a('        move.w fp_frex,d0');
    a('        andi.w #7,d0');
    a('        moveq #7,d1');
    a('        sub.w d0,d1');
    a('        move.w #$FF,d0');
    a('        lsl.w d1,d0');
    a('        andi.w #$FF,d0');
    a('        move.w d0,fp_frlm');
    a('        move.w fp_frcy,d0');
    a('        mulu #40,d0');
    a('        add.w fp_frbx,d0');
    a('        move.w d0,fp_froff');
    a('        move.w #$AA,fp_frdpat');
    a('        move.w fp_frcy,d0');
    a('        andi.w #1,d0');
    a('        beq fp_fr_p0');
    a('        move.w #$55,fp_frdpat');
    a('fp_fr_p0: move.w #0,fp_frpl');
    a('fp_fr_pl: moveq #0,d5');
    a('        tst.w fp_frmode');
    a('        bne fp_fr_dith');
    a('        move.w fp_frcol,d3');
    a('        move.w fp_frpl,d4');
    a('        btst d4,d3');
    a('        beq fp_fr_pat');
    a('        move.w #$FF,d5');
    a('        bra fp_fr_pat');
    a('fp_fr_dith: move.w fp_frcol,d3');
    a('        move.w fp_frpl,d4');
    a('        btst d4,d3');
    a('        beq fp_fr_dt1');
    a('        move.w fp_frdpat,d5');
    a('fp_fr_dt1: move.w fp_frcol2,d3');
    a('        btst d4,d3');
    a('        beq fp_fr_pat');
    a('        move.w fp_frdpat,d3');
    a('        not.b d3');
    a('        andi.w #$FF,d3');
    a('        or.w d3,d5');
    a('fp_fr_pat: move.w d5,fp_frpat');
    a('        lea $50000,a0');
    a('        move.w fp_frpl,d0');
    a('        mulu #$2800,d0');
    a('        adda.w d0,a0');
    a('        adda.w fp_froff,a0');
    a('        cmpi.w #1,fp_frcnt');
    a('        bne fp_fr_first');
    a('        move.w fp_frfm,d0');
    a('        and.w fp_frlm,d0');
    a('        move.w d0,fp_frmask');
    a('        jsr fp_fr_merge');
    a('        bra fp_fr_next');
    a('fp_fr_first: move.w fp_frfm,fp_frmask');
    a('        jsr fp_fr_merge');
    a('        lea 1(a0),a0');
    a('        move.w fp_frcnt,d2');
    a('        subi.w #3,d2');
    a('        bmi fp_fr_last');
    a('fp_fr_in: move.b fp_frpat+1,(a0)+');
    a('        dbra d2,fp_fr_in');
    a('fp_fr_last: move.w fp_frlm,fp_frmask');
    a('        jsr fp_fr_merge');
    a('fp_fr_next: addq.w #1,fp_frpl');
    a('        cmpi.w #4,fp_frpl');
    a('        blt fp_fr_pl');
    a('fp_fr_d: rts');
    a('fp_fr_merge: move.b (a0),d3');
    a('        move.b fp_frmask+1,d4');
    a('        not.b d4');
    a('        and.b d4,d3');
    a('        move.b fp_frpat+1,d4');
    a('        and.b fp_frmask+1,d4');
    a('        or.b d4,d3');
    a('        move.b d3,(a0)');
    a('        rts');
    a('fp_frect: move.w fp_frx,fp_frx0');
    a('        move.w fp_frw,fp_frw0');
    a('        move.w fp_fry,fp_frcy');
    a('        move.w #0,fp_frrow');
    a('fp_frect_l: move.w fp_frrow,d0');
    a('        cmp.w fp_frh,d0');
    a('        bge fp_frect_d');
    a('        move.w fp_frx0,fp_frx');
    a('        move.w fp_frw0,fp_frw');
    a('        jsr fp_frow');
    a('        addq.w #1,fp_frcy');
    a('        addq.w #1,fp_frrow');
    a('        bra fp_frect_l');
    a('fp_frect_d: rts');
    a('fp_ftrap: move.w #0,fp_frmode');
    a('        bra fp_ftrap_go');
    a('fp_ftrapd: move.w #1,fp_frmode');
    a('fp_ftrap_go: move.w #0,tr_i');
    a('fp_ftrap_l: move.w tr_i,d0');
    a('        cmp.w tr_h,d0');
    a('        bge fp_ftrap_d');
    a('        move.w tr_wb,d0');
    a('        sub.w tr_wt,d0');
    a('        muls tr_i,d0');
    a('        move.w tr_h,d1');
    a('        subq.w #1,d1');
    a('        tst.w d1');
    a('        bgt fp_ftrap_div');
    a('        moveq #1,d1');
    a('fp_ftrap_div: divs d1,d0');
    a('        add.w tr_wt,d0');
    a('        tst.w d0');
    a('        bgt fp_ftrap_w');
    a('        moveq #1,d0');
    a('fp_ftrap_w: move.w d0,fp_frw');
    a('        lsr.w #1,d0');
    a('        move.w tr_cx,d1');
    a('        sub.w d0,d1');
    a('        move.w d1,fp_frx');
    a('        move.w tr_y,d0');
    a('        add.w tr_i,d0');
    a('        move.w d0,fp_frcy');
    a('        move.w tr_col,fp_frcol');
    a('        move.w px_col2,fp_frcol2');
    a('        jsr fp_frow');
    a('        addq.w #1,tr_i');
    a('        bra fp_ftrap_l');
    a('fp_ftrap_d: rts');
    a('fp_fdisc: move.w fp_frx,fp_frcx');
    a('        move.w fp_fry,fp_frcy0');
    a('        move.w fp_frw,fp_frr');
    a('        move.w fp_frr,d0');
    a('        neg.w d0');
    a('        move.w d0,fp_frdy');
    a('fp_fdisc_l: move.w fp_frdy,d0');
    a('        cmp.w fp_frr,d0');
    a('        bgt fp_fdisc_d');
    a('        move.w fp_frr,d0');
    a('        muls fp_frr,d0');
    a('        move.w fp_frdy,d1');
    a('        muls fp_frdy,d1');
    a('        sub.w d1,d0');
    a('        move.w d0,fp_frrem');
    a('        move.w #0,fp_frhw');
    a('fp_fdisc_sq: move.w fp_frhw,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,d1');
    a('        muls d0,d1');
    a('        cmp.w fp_frrem,d1');
    a('        bgt fp_fdisc_row');
    a('        move.w d0,fp_frhw');
    a('        bra fp_fdisc_sq');
    a('fp_fdisc_row: move.w fp_frcx,d0');
    a('        sub.w fp_frhw,d0');
    a('        move.w d0,fp_frx');
    a('        move.w fp_frcy0,d0');
    a('        add.w fp_frdy,d0');
    a('        move.w d0,fp_frcy');
    a('        move.w fp_frhw,d0');
    a('        lsl.w #1,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,fp_frw');
    a('        move.w #0,fp_frmode');
    a('        jsr fp_frow');
    a('        addq.w #1,fp_frdy');
    a('        bra fp_fdisc_l');
    a('fp_fdisc_d: rts');
    /* haromszog fel panel soronkent hline-nal (fp_t* valtozok) */
    a('fp_tri: move.w #0,fp_ti');
    a('fp_tri_l: move.w fp_ti,d0');
    a('        cmp.w fp_th,d0');
    a('        bge fp_tri_d');
    a('        move.w fp_tw1,d0');
    a('        sub.w fp_tw0,d0');
    a('        muls fp_ti,d0');
    a('        move.w fp_th,d1');
    a('        subq.w #1,d1');
    a('        tst.w d1');
    a('        bgt fp_tri_div');
    a('        moveq #1,d1');
    a('fp_tri_div: divs d1,d0');
    a('        add.w fp_tw0,d0');
    a('        tst.w d0');
    a('        bgt fp_tri_w');
    a('        moveq #1,d0');
    a('fp_tri_w: move.w d0,fp_frw');
    a('        tst.w fp_tdir');
    a('        bne fp_tri_r');
    a('        move.w fp_tx0,fp_frx');
    a('        bra fp_tri_y');
    a('fp_tri_r: move.w fp_tx0,d0');
    a('        sub.w fp_frw,d0');
    a('        move.w d0,fp_frx');
    a('fp_tri_y: move.w fp_ty0,d0');
    a('        add.w fp_ti,d0');
    a('        move.w d0,fp_frcy');
    a('        move.w fp_tcol,fp_frcol');
    a('        move.w fp_tcol2,fp_frcol2');
    a('        move.w fp_tmode,fp_frmode');
    a('        jsr fp_frow');
    a('        addq.w #1,fp_ti');
    a('        bra fp_tri_l');
    a('fp_tri_d: move.w #0,fp_frmode');
    a('        rts');
    /* gyors fuggoleges vonal kozvetlen bitplane irassal */
    a('fp_vline: tst.w fp_vlh');
    a('        ble fp_vl_d');
    a('        tst.w fp_vlx');
    a('        bmi fp_vl_d');
    a('        cmpi.w #320,fp_vlx');
    a('        bge fp_vl_d');
    a('        move.w fp_vlx,d0');
    a('        andi.w #7,d0');
    a('        moveq #7,d1');
    a('        sub.w d0,d1');
    a('        moveq #1,d0');
    a('        lsl.w d1,d0');
    a('        move.w d0,fp_vlmask');
    a('        move.w fp_vly,d0');
    a('        mulu #40,d0');
    a('        move.w fp_vlx,d1');
    a('        lsr.w #3,d1');
    a('        add.w d1,d0');
    a('        move.w d0,fp_vloff');
    a('        move.w #0,fp_vlpl');
    a('fp_vl_pl: lea $50000,a0');
    a('        move.w fp_vlpl,d0');
    a('        mulu #$2800,d0');
    a('        adda.w d0,a0');
    a('        adda.w fp_vloff,a0');
    a('        move.w fp_vlcol,d0');
    a('        move.w fp_vlpl,d1');
    a('        btst d1,d0');
    a('        beq fp_vl_clr');
    a('        move.w fp_vlh,d2');
    a('        subq.w #1,d2');
    a('fp_vl_set: move.w fp_vlmask,d3');
    a('        or.b d3,(a0)');
    a('        lea 40(a0),a0');
    a('        dbra d2,fp_vl_set');
    a('        bra fp_vl_next');
    a('fp_vl_clr: move.w fp_vlh,d2');
    a('        subq.w #1,d2');
    a('fp_vl_cl: move.w fp_vlmask,d3');
    a('        not.b d3');
    a('        and.b d3,(a0)');
    a('        lea 40(a0),a0');
    a('        dbra d2,fp_vl_cl');
    a('fp_vl_next: addq.w #1,fp_vlpl');
    a('        cmpi.w #4,fp_vlpl');
    a('        blt fp_vl_pl');
    a('fp_vl_d: rts');
    a('fp_frametab: move.w fp_i,d0');
    a('        lsl.w #3,d0');
    a('        lea fp_frames,a0');
    a('        move.w (a0,d0.w),fp_fx');
    a('        move.w 2(a0,d0.w),fp_fy');
    a('        move.w 4(a0,d0.w),fp_fw');
    a('        move.w 6(a0,d0.w),fp_fh');
    a('        rts');
    /* oldalso nyilasok az fp_i melysegben */
    a('fp_sidewall: jsr fp_dirvec');
    a('        move.w fp_i,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,fp_dep');
    a('        move.w fp_px,d0');
    a('        move.w fp_vx,d1');
    a('        muls fp_dep,d1');
    a('        add.w d1,d0');
    a('        sub.w fp_rx,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        move.w fp_vy,d1');
    a('        muls fp_dep,d1');
    a('        add.w d1,d0');
    a('        sub.w fp_ry,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_get');
    a('        move.w #0,fp_lopen');
    a('        cmpi.b #35,d0');
    a('        beq fp_sw1');
    a('        move.w #1,fp_lopen');
    a('fp_sw1: move.w fp_px,d0');
    a('        move.w fp_vx,d1');
    a('        muls fp_dep,d1');
    a('        add.w d1,d0');
    a('        add.w fp_rx,d0');
    a('        move.w d0,fp_tx');
    a('        move.w fp_py,d0');
    a('        move.w fp_vy,d1');
    a('        muls fp_dep,d1');
    a('        add.w d1,d0');
    a('        add.w fp_ry,d0');
    a('        move.w d0,fp_ty');
    a('        jsr fp_get');
    a('        move.w #0,fp_ropen');
    a('        cmpi.b #35,d0');
    a('        beq fp_sw2');
    a('        move.w #1,fp_ropen');
    a('fp_sw2: rts');
    /* egy idegen kirajzolasa fp_fwd/fp_side szerint */
    a('fp_alien_draw:');
    var alienGeo = [[92, 148, 232, 104], [70, 116, 208, 88],
                    [52, 88, 188, 72], [38, 64, 172, 56], [26, 46, 160, 42]];
    alienGeo.forEach(function (g, gi) {
      a('        cmpi.w #' + (gi + 1) + ',fp_fwd');
      a('        bne fp_ag_' + gi);
      mov('fp_awd', g[0]); mov('fp_aht', g[1]);
      mov('fp_afeet', g[2]); mov('fp_ao2', g[3]);
      a('        bra fp_ag_done');
      a('fp_ag_' + gi + ':');
    });
    a('fp_ag_done: move.w fp_ao2,d0');
    a('        muls fp_side,d0');
    a('        addi.w #160,d0');
    a('        move.w d0,fp_acx');
    a('        move.w fp_afeet,d0');
    a('        sub.w fp_aht,d0');
    a('        move.w d0,fp_atop');
    a('        move.w fp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea fp_ahp,a0');
    a('        move.w (a0,d0.w),fp_ahpc');
    drawAlienBody();
    a('        rts');
    /* felveheto targy kirajzolasa fp_i/fp_ch szerint */
    a('fp_pickup_draw:');
    var pkGeo = [[64, 48, 236], [50, 38, 212], [38, 30, 190],
                 [28, 22, 174], [20, 16, 162]];
    pkGeo.forEach(function (g, gi) {
      a('        cmpi.w #' + (gi + 1) + ',fp_i');
      a('        bne fp_pg_' + gi);
      mov('fp_pwd', g[0]); mov('fp_pht', g[1]); mov('fp_pfeet', g[2]);
      a('        bra fp_pg_done');
      a('fp_pg_' + gi + ':');
    });
    a('fp_pg_done: move.w #160,fp_pcx');
    a('        move.w fp_pfeet,d0');
    a('        sub.w fp_pht,d0');
    a('        move.w d0,fp_ptop');
    drawPickupBody();
    a('        rts');
    /* HUD + allapotsor savokkal */
    a('fp_hud:');
    rectC(0, 0, 20, 16, 0);
    a('        jsr hud_draw');
    blitPx(0, 240, 320, 16, 15);
    blitPx(0, 240, 320, 1, 10);
    txt('fp_s_hp', 1, 30, 2);
    rectPx(67, 241, 58, 8, 10);
    rectPx(68, 242, 56, 6, 6);
    a('        move.w fp_hp,d0');
    a('        mulu #56,d0');
    a('        divu #100,d0');
    a('        move.w d0,fp_barw');
    a('        cmpi.w #56,fp_barw');
    a('        ble fp_hud_hp1');
    a('        move.w #56,fp_barw');
    a('fp_hud_hp1: move.w #5,fp_barcol');
    a('        cmpi.w #50,fp_hp');
    a('        bgt fp_hud_hp2');
    a('        move.w #7,fp_barcol');
    a('        cmpi.w #25,fp_hp');
    a('        bgt fp_hud_hp2');
    a('        move.w #4,fp_barcol');
    a('fp_hud_hp2:');
    rectPx(68, 242, 'fp_barw', 6, 'fp_barcol');
    [82, 96, 110].forEach(function (tx2) { vlinePx(tx2, 242, 6, 15); });
    a('        move.w #16,tx');
    a('        move.w #30,ty');
    a('        move.w #14,tfg');
    a('        move.w fp_hp,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    txt('fp_s_ammo', 20, 30, 2);
    rectPx(211, 241, 42, 8, 10);
    rectPx(212, 242, 40, 6, 6);
    a('        move.w fp_ammo,d0');
    a('        lsl.w #1,d0');
    a('        move.w d0,fp_barw');
    a('        cmpi.w #40,fp_barw');
    a('        ble fp_hud_am1');
    a('        move.w #40,fp_barw');
    a('fp_hud_am1:');
    rectPx(212, 242, 'fp_barw', 6, 7);
    [222, 232, 242].forEach(function (tx2) { vlinePx(tx2, 242, 6, 15); });
    a('        move.w #32,tx');
    a('        move.w #30,ty');
    a('        move.w #14,tfg');
    a('        move.w fp_ammo,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    if (goalExit) {
      txt('fp_s_goalexit', 1, 31, 7);
    } else {
      txt('fp_s_kills', 1, 31, 7);
      a('        move.w fp_kills,d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
      a('        lea fp_s_slash,a0');
      a('        move.w tx,d1');
      a('        move.w #31,d2');
      a('        moveq #7,d3');
      a('        jsr print_at');
      a('        move.w #' + goalKills + ',d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    txt('fp_s_wname', 19, 31, 10);
    txt('fp_s_dir', 34, 31, 7);
    /* irany betu: E/K/D/Ny helyett E,K,D,N */
    a('        move.w fp_dir,d0');
    a('        lea fp_dirch,a0');
    a('        move.b (a0,d0.w),d0');
    a('        move.w #37,d1');
    a('        move.w #31,d2');
    a('        moveq #14,d3');
    a('        moveq #15,d4');
    a('        jsr put_char');
    a('        rts');
    a('fp_setup: jsr cls');
    a('        lea fp_map,a0');
    a('        move.w #16,d0');
    a('        move.w #12,d1');
    a('        move.w #24,d2');
    a('        move.w #20,d3');
    a('        jsr map_load');
    a('        move.w #' + player[0] + ',fp_px');
    a('        move.w #' + player[1] + ',fp_py');
    a('        move.w #1,fp_dir');
    a('        move.w #100,fp_hp');
    a('        move.w #' + (18 + aliens * 4) + ',fp_ammo');
    a('        move.w #0,fp_kills');
    a('        move.w #0,fp_cool');
    a('        move.w #0,fp_at');
    a('        move.w #0,fp_flash');
    a('        move.w #0,fp_hurt');
    a('        move.w #1,fp_dirty');
    for (var i = 0; i < aliens; i++) {
      var sp = spots[i % spots.length];
      a('        move.w #' + sp[0] + ',fp_ax+' + (i * 2));
      a('        move.w #' + sp[1] + ',fp_ay+' + (i * 2));
      a('        move.w #' + (1 + Math.floor(P.difficulty / 2)) + ',fp_ahp+' + (i * 2));
    }
    a('        rts');
    a('fp_s_hp: dc.b "ELETERO ",0');
    a('fp_s_ammo: dc.b "LOSZER ",0');
    a('fp_s_kills: dc.b "IDEGEN: ",0');
    a('fp_s_goalexit: dc.b "CEL: KIJARAT (E)",0');
    a('fp_s_slash: dc.b "/",0');
    a('fp_s_noammo: dc.b "NINCS LOSZER!",0');
    a('fp_s_need: dc.b "OLJ MEG TOBB IDEGENT!",0');
    a('fp_s_exit: dc.b "KIJARAT",0');
    a('fp_s_map: dc.b "RADAR",0');
    a('fp_s_wname: dc.b "' + wtxt + '",0');
    a('fp_s_dir: dc.b "IR:",0');
    a('fp_dirch: dc.b "EKDN",0');
    a('        even');
    mapAsm('fp_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('fp_dirx: dc.w 0,1,0,-1');
    a('fp_diry: dc.w -1,0,1,0');
    /* keretek: x(bajt),y,w(szo),h */
    a('fp_frames: dc.w 0,16,20,224');
    a('        dc.w 4,40,16,176');
    a('        dc.w 8,64,12,128');
    a('        dc.w 12,80,8,96');
    a('        dc.w 14,92,6,72');
    a('        dc.w 16,100,4,56');
    a('fp_asize: dc.w 6,4,3,2,1');      /* idegen szelesseg tavolsag szerint */
    a('fp_ahgt: dc.w 110,84,64,48,34');
    a('fp_aoff: dc.w 14,12,10,8,6');
    ['px','py','dir','hp','ammo','kills','cool','at','flash','hurt','dirty',
     'in','tx','ty','vx','vy','rx','ry','dist','i','j','f','fwd','side',
     'best','besti','frmcnt','cx','cy','dx2','dy2','mx','my','rdir','dep','lopen',
     'ropen','fx','nfx','pw','mmx','mmy','mmch','fy','fw','fh','col','ch','aw','ah','ax2','ay2',
     'exitflag','tx0','ty0','th','tw0','tw1','tcol','tcol2','tmode','tdir','ti',
     'vlx','vly','vlh','vlcol','vlmask','vloff','vlpl',
     'acx','atop','awd','aht','afeet','ao2','ahpc',
     'pcx','ptop','pwd','pht','pfeet',
     'gx','gy','gw','gh','gx2','gy2','gw2','gr','barw','barcol',
     'frx','fry','frw','frh','frcol','frcol2','frmode','frcy','frx0','frw0',
     'frrow','frbx','frex','frcnt','frfm','frlm','froff','frdpat','frpl',
     'frpat','frmask','frcx','frcy0','frr','frdy','frhw','frrem']
      .forEach(function (v) { a('fp_' + v + ': dc.w 0'); });
    a('fp_ax: ds.w 8');
    a('fp_ay: ds.w 8');
    a('fp_ahp: ds.w 8');
    return buildGame(P, 'Belso nezetes folyoso-labirintus idegenekkel',
      ['Q ELRE, A HATRA, O/P FORDULAS',
       'SPACE = LOVES (' + wtxt + '), ESC = VEGE',
       goalExit ? 'CEL: ERD EL A KIJARATOT!' :
         'CEL: ' + goalKills + ' IDEGEN LEGYOZESE!'],
      L);
  }

  function tplThirdperson(p) {
    var P = params(p, 'SZAGULDAS');
    var o = optObj(p, ['traffic', 'coins', 'weapon', 'distance']);
    var traffic = optNum(o.traffic, 3 + P.difficulty, 1, 10);
    var coins = o.coins === undefined ? true : optOn(o.coins);
    /* fegyver: alapbol loheto ellenseg; "laser" autot is szetlo;
       false = nincs loves, csak kerulgetes */
    var wmode = 1;
    if (o.weapon !== undefined && !optOn(o.weapon)) wmode = 0;
    else if (/LASER|LEZER/.test(cleanText(o.weapon, '', 12))) wmode = 2;
    var goal = optNum(o.distance, clampInt(p && p.distance, 1000, 100, 9000), 100, 9000);
    var spawnBase = Math.max(16, 66 - traffic * 5);
    var L = [];
    function a(s) { L.push(s); }
    function rectC(x, y, w, h, c) {
      a('        move.w #' + x + ',bl_x');
      a('        move.w #' + y + ',bl_y');
      a('        move.w #' + w + ',bl_w');
      a('        move.w #' + h + ',bl_h');
      a('        move.w #' + c + ',bl_col');
      a('        jsr blit_rect');
    }
    function txt(label, x, y, c) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + x + ',d1');
      a('        move.w #' + y + ',d2');
      a('        moveq #' + c + ',d3');
      a('        jsr print_at');
    }
    /* --- v9.4.28 render-segedek: pixel primitiv hivasok --- */
    function setv(v, val) { a('        move.w #' + val + ',' + v); }
    function mov(dst, src) {
      if (typeof src === 'number') a('        move.w #' + src + ',' + dst);
      else a('        move.w ' + src + ',' + dst);
    }
    function movAdd(dst, src, delta) {
      if (!delta) { mov(dst, src); return; }
      mov('d0', src);
      a('        ' + (delta > 0 ? 'addi' : 'subi') + '.w #' +
        Math.abs(delta) + ',d0');
      a('        move.w d0,' + dst);
    }
    function movShr(dst, src, k) {
      mov('d0', src);
      a('        lsr.w #' + k + ',d0');
      a('        move.w d0,' + dst);
    }
    function movMulDiv(dst, src, m, d) {
      mov('d0', src);
      a('        mulu #' + m + ',d0');
      if (d > 1) a('        divu #' + d + ',d0');
      a('        move.w d0,' + dst);
    }
    /* tp_gx = centerVar - widthVar/2 + delta */
    function centerGx(centerVar, widthVar, delta) {
      movShr('d0', widthVar, 1);
      mov('d1', centerVar);
      a('        sub.w d0,d1');
      if (delta) a('        ' + (delta > 0 ? 'addi' : 'subi') + '.w #' +
        Math.abs(delta) + ',d1');
      a('        move.w d1,tp_gx');
    }
    function rectPx(x, y, w, h, c) {
      setv('px_x', x); setv('px_y', y); setv('px_w', w);
      setv('px_h', h); setv('px_col', c); setv('px_mode', 0);
      a('        jsr rect_px');
    }
    function ditherRect(x, y, w, h, c, c2) {
      setv('px_x', x); setv('px_y', y); setv('px_w', w);
      setv('px_h', h); setv('px_col', c); setv('px_col2', c2);
      setv('px_mode', 1);
      a('        jsr rect_px');
      setv('px_mode', 0);
    }
    function linePx(x0, y0, x1, y1, c) {
      setv('ln_x0', x0); setv('ln_y0', y0);
      setv('ln_x1', x1); setv('ln_y1', y1); setv('ln_col', c);
      a('        jsr line_px');
    }
    /* utsavok: 22 x 8px, fel-szelesseg szavakban (blitter) */
    var bandAw = [], bandRw = [], bandGw = [];
    for (var bi = 0; bi < 22; bi++) {
      var bhw = Math.round(10 + 140 * bi / 22);
      var baw = Math.max(1, Math.round(bhw / 8));
      bandAw.push(baw);
      bandRw.push(baw + 1);
      bandGw.push(Math.ceil((20 - (baw + 1)) / 2));
    }
    a('game_start:');
    a('        move.w #1,timer_on');
    a('        jsr tp_setup');
    a('tp_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne tp_lose');
    a('        jsr read_input');
    a('        move.w d0,tp_in');
    a('        andi.w #32,d0');
    a('        bne tp_quit');
    a('        addq.w #1,tp_frame');
    /* savvaltas */
    a('        tst.w tp_cool');
    a('        beq tp_lane');
    a('        subq.w #1,tp_cool');
    a('        bra tp_firechk');
    a('tp_lane: move.w tp_in,d0');
    a('        andi.w #4,d0');
    a('        beq tp_lane1');
    a('        tst.w tp_lane_v');
    a('        beq tp_firechk');
    a('        subq.w #1,tp_lane_v');
    a('        move.w #7,tp_cool');
    a('        bra tp_firechk');
    a('tp_lane1: move.w tp_in,d0');
    a('        andi.w #8,d0');
    a('        beq tp_firechk');
    a('        cmpi.w #4,tp_lane_v');
    a('        bge tp_firechk');
    a('        addq.w #1,tp_lane_v');
    a('        move.w #7,tp_cool');
    /* loves */
    a('tp_firechk: tst.w tp_fcool');
    a('        beq tp_fire2');
    a('        subq.w #1,tp_fcool');
    a('        bra tp_tick');
    if (wmode > 0) {
      a('tp_fire2: move.w tp_in,d0');
      a('        andi.w #16,d0');
      a('        beq tp_tick');
      a('        move.w #0,tp_i');
      a('tp_fsl: move.w tp_i,d0');
      a('        lsl.w #1,d0');
      a('        lea tp_bdist,a0');
      a('        tst.w (a0,d0.w)');
      a('        bge tp_fsnext');
      a('        move.w #88,(a0,d0.w)');
      a('        lea tp_blane,a0');
      a('        move.w tp_lane_v,(a0,d0.w)');
      a('        move.w #10,tp_fcool');
      a('        move.w #1400,d0');
      a('        moveq #1,d1');
      a('        jsr beep');
      a('        bra tp_tick');
      a('tp_fsnext: addq.w #1,tp_i');
      a('        cmpi.w #3,tp_i');
      a('        blt tp_fsl');
      a('        bra tp_tick');
    } else {
      a('tp_fire2: bra tp_tick');
    }
    /* vilag-lepes minden 2. keretben */
    a('tp_tick: move.w tp_frame,d0');
    a('        andi.w #1,d0');
    a('        bne tp_draw');
    a('        move.w tp_speed,d0');
    a('        addq.w #2,d0');
    a('        add.w d0,tp_dist');
    a('        addi.l #1,score');
    a('        cmpi.w #' + goal + ',tp_dist');
    a('        bge tp_win');
    /* sebesseg novekszik a tavval */
    a('        move.w tp_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #250,d0');
    a('        andi.w #$FF,d0');
    a('        addq.w #1,d0');
    a('        cmpi.w #5,d0');
    a('        ble tp_sp1');
    a('        moveq #5,d0');
    a('tp_sp1: move.w d0,tp_speed');
    /* kanyar: finom scroll oldaliranyu lenges */
    a('        addq.w #1,tp_curvet');
    a('        cmpi.w #140,tp_curvet');
    a('        blt tp_objs');
    a('        move.w #0,tp_curvet');
    a('        move.w #3,d0');
    a('        jsr random');
    a('        subq.w #1,d0');
    a('        add.w d0,tp_curve');
    a('        cmpi.w #-4,tp_curve');
    a('        bge tp_cv1');
    a('        move.w #-4,tp_curve');
    a('tp_cv1: cmpi.w #4,tp_curve');
    a('        ble tp_objs');
    a('        move.w #4,tp_curve');
    /* objektumok kozelednek */
    a('tp_objs: move.w #0,tp_i');
    a('tp_ol:  move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq tp_onext');
    a('        lea tp_odist,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w tp_speed,d2');
    a('        lsr.w #1,d2');
    a('        addq.w #1,d2');
    a('        add.w d2,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        cmpi.w #104,d1');
    a('        blt tp_onext');
    a('        lea tp_otype,a0');        /* elhaladt mellettunk */
    a('        move.w #0,(a0,d0.w)');
    a('tp_onext: addq.w #1,tp_i');
    a('        cmpi.w #8,tp_i');
    a('        blt tp_ol');
    /* lovedekek */
    a('        move.w #0,tp_i');
    a('tp_bl:  move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_bdist,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi tp_bnext');
    a('        move.w (a0,d0.w),d1');
    a('        subi.w #5,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        tst.w d1');
    a('        bge tp_bhit');
    a('        move.w #-1,(a0,d0.w)');
    a('        bra tp_bnext');
    a('tp_bhit: jsr tp_bullet_hit');
    a('tp_bnext: addq.w #1,tp_i');
    a('        cmpi.w #3,tp_i');
    a('        blt tp_bl');
    /* uj objektum */
    a('        subq.w #1,tp_spawn');
    a('        bgt tp_coll');
    a('        move.w #' + spawnBase + ',tp_spawn');
    a('        move.w tp_speed,d0');
    a('        lsl.w #1,d0');
    a('        sub.w d0,tp_spawn');
    a('        cmpi.w #12,tp_spawn');
    a('        bge tp_spawn2');
    a('        move.w #12,tp_spawn');
    a('tp_spawn2: jsr tp_spawn_obj');
    /* utkozes a hos savjaban, kozel */
    a('tp_coll: tst.w tp_invuln');
    a('        beq tp_coll2');
    a('        subq.w #1,tp_invuln');
    a('tp_coll2: move.w #0,tp_i');
    a('tp_cl:  move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        move.w (a0,d0.w),tp_ct');
    a('        tst.w tp_ct');
    a('        beq tp_cnext');
    a('        lea tp_odist,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmpi.w #90,d1');
    a('        blt tp_cnext');
    a('        cmpi.w #102,d1');
    a('        bgt tp_cnext');
    a('        lea tp_olane,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w tp_lane_v,d1');
    a('        bne tp_cnext');
    a('        cmpi.w #2,tp_ct');        /* erme */
    a('        beq tp_coin');
    a('        tst.w tp_invuln');
    a('        bne tp_cnext');
    a('        lea tp_otype,a0');
    a('        move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        move.w #0,(a0,d0.w)');
    a('        bra tp_crash');
    a('tp_coin: lea tp_otype,a0');
    a('        move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        move.w #0,(a0,d0.w)');
    a('        addi.l #50,score');
    a('        jsr sfx_hit');
    a('tp_cnext: addq.w #1,tp_i');
    a('        cmpi.w #8,tp_i');
    a('        blt tp_cl');
    a('tp_draw: jsr tp_render');
    a('        bra tp_loop');
    a('tp_crash: subq.w #1,lives');
    a('        jsr sfx_noise');
    a('        tst.w lives');
    a('        beq tp_lose');
    a('        move.w #90,tp_invuln');
    a('        move.w #1,tp_speed');
    /* kozeli objektumok torlese */
    a('        move.w #0,tp_i');
    a('tp_crl: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_odist,a0');
    a('        cmpi.w #60,(a0,d0.w)');
    a('        blt tp_crnext');
    a('        lea tp_otype,a0');
    a('        move.w #0,(a0,d0.w)');
    a('tp_crnext: addq.w #1,tp_i');
    a('        cmpi.w #8,tp_i');
    a('        blt tp_crl');
    a('        bra tp_draw');
    a('tp_win: addi.l #500,score');
    a('        moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #1,d0');
    a('        rts');
    a('tp_lose: moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #0,d0');
    a('        rts');
    a('tp_quit: moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #2,d0');
    a('        rts');
    /* lovedek talalat: tp_i lovedek */
    a('tp_bullet_hit: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_bdist,a0');
    a('        move.w (a0,d0.w),tp_bd');
    a('        lea tp_blane,a0');
    a('        move.w (a0,d0.w),tp_bl2');
    a('        move.w #0,tp_j');
    a('tp_bhl: move.w tp_j,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        move.w (a0,d0.w),tp_ct');
    a('        tst.w tp_ct');
    a('        beq tp_bhnext');
    a('        cmpi.w #2,tp_ct');        /* ermet nem lojuk */
    a('        beq tp_bhnext');
    a('        lea tp_olane,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w tp_bl2,d1');
    a('        bne tp_bhnext');
    a('        lea tp_odist,a0');
    a('        move.w (a0,d0.w),d1');
    a('        sub.w tp_bd,d1');
    a('        tst.w d1');
    a('        bge tp_bh1');
    a('        neg.w d1');
    a('tp_bh1: cmpi.w #7,d1');
    a('        bgt tp_bhnext');
    /* talalat */
    a('        move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_bdist,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('        cmpi.w #3,tp_ct');        /* ellenseg: loheto */
    a('        beq tp_bhkill');
    if (wmode === 2) {
      a('        bra tp_bhkill');        /* lezer autot/akadalyt is visz */
    } else {
      a('        move.w #300,d0');
      a('        moveq #1,d1');
      a('        bra beep');
    }
    a('tp_bhkill: move.w tp_j,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        addi.l #100,score');
    a('        bra sfx_hit');
    a('tp_bhnext: addq.w #1,tp_j');
    a('        cmpi.w #8,tp_j');
    a('        blt tp_bhl');
    a('        rts');
    /* uj objektum a horizonton */
    a('tp_spawn_obj: move.w #0,tp_i');
    a('tp_sol: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq tp_sofree');
    a('        addq.w #1,tp_i');
    a('        cmpi.w #8,tp_i');
    a('        blt tp_sol');
    a('        rts');
    a('tp_sofree: move.w #5,d0');
    a('        jsr random');
    a('        move.w d0,tp_slane');
    /* ne legyen ket objektum egy savban a horizontnal */
    a('        move.w #0,tp_j');
    a('tp_sochk: move.w tp_j,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq tp_sochk2');
    a('        lea tp_odist,a0');
    a('        cmpi.w #18,(a0,d0.w)');
    a('        bge tp_sochk2');
    a('        lea tp_olane,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w tp_slane,d1');
    a('        beq tp_soretry');
    a('tp_sochk2: addq.w #1,tp_j');
    a('        cmpi.w #8,tp_j');
    a('        blt tp_sochk');
    a('        bra tp_sotype');
    a('tp_soretry: move.w tp_slane,d0');
    a('        addq.w #1,d0');
    a('        cmpi.w #5,d0');
    a('        blt tp_sor2');
    a('        moveq #0,d0');
    a('tp_sor2: move.w d0,tp_slane');
    a('        bra tp_sotype');
    a('tp_sotype: move.w #100,d0');
    a('        jsr random');
    a('        move.w #1,tp_ct');        /* 1 auto */
    if (coins) {
      a('        cmpi.w #25,d0');
      a('        bge tp_sot2');
      a('        move.w #2,tp_ct');      /* 2 erme */
      a('        bra tp_soput');
      a('tp_sot2:');
    }
    if (wmode > 0) {
      a('        cmpi.w #55,d0');
      a('        bge tp_sot3');
      a('        move.w #3,tp_ct');      /* 3 ellenseg */
      a('        bra tp_soput');
      a('tp_sot3: cmpi.w #75,d0');
      a('        bge tp_soput');
      a('        move.w #4,tp_ct');      /* 4 akadaly */
    }
    a('tp_soput: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        move.w tp_ct,(a0,d0.w)');
    a('        lea tp_olane,a0');
    a('        move.w tp_slane,(a0,d0.w)');
    a('        lea tp_odist,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        rts');
    /* ---------- rajzolas (v9.4.28: pszeudo-3D, pixel reszletek) ----------
       Nagy feluletek (eg, fu, utsavok, karosszeria) blitterrel,
       elek es reszletek pixel primitivvel (trap/disc/line/rect/dither).
       Az egbolt+hegyek+nap+felhok statikus reteg: csak kanyarvaltasnal
       rajzoljuk ujra (parallaxis), igy kepkockankent nem kerul CPU-ba. */
    function vAdd(dst, src, src2) {
      mov('d0', src);
      if (typeof src2 === 'number') {
        if (src2) a('        ' + (src2 > 0 ? 'addi' : 'subi') + '.w #' +
          Math.abs(src2) + ',d0');
      } else a('        add.w ' + src2 + ',d0');
      mov(dst, 'd0');
    }
    function vSub(dst, src, src2) {
      mov('d0', src);
      if (typeof src2 === 'number') {
        if (src2) a('        ' + (src2 > 0 ? 'subi' : 'addi') + '.w #' +
          Math.abs(src2) + ',d0');
      } else a('        sub.w ' + src2 + ',d0');
      mov(dst, 'd0');
    }
    /* dst = baseVar +/- fracVar*num/den */
    function rel(dst, base, frac, num, den, sign) {
      movMulDiv('tp_tmp', frac, num, den);
      mov('d0', base);
      a('        ' + (sign < 0 ? 'sub' : 'add') + '.w tp_tmp,d0');
      mov(dst, 'd0');
    }
    /* dst = baseVar + varDelta + constDelta */
    function relVar(dst, base, varDelta, constDelta) {
      mov('d0', base);
      if (varDelta) a('        add.w ' + varDelta + ',d0');
      if (constDelta) a('        ' + (constDelta > 0 ? 'addi' : 'subi') +
        '.w #' + Math.abs(constDelta) + ',d0');
      mov(dst, 'd0');
    }
    a('tp_render:');
    a('        tst.w tp_sky_dirty');
    a('        bne tp_skydo');
    a('        move.w tp_curve,d0');
    a('        cmp.w tp_sky_curve,d0');
    a('        beq tp_road');
    a('tp_skydo: jsr tp_sky_draw');
    a('        move.w #0,tp_sky_dirty');
    a('        move.w tp_curve,tp_sky_curve');
    /* fu + rumble + aszfalt savonkent (8px), fazis a tavval mozog */
    a('tp_road: move.w #0,tp_band');
    a('tp_bandl: move.w tp_dist,d0');
    a('        lsr.w #2,d0');
    a('        move.w tp_band,d1');
    a('        sub.w d0,d1');
    a('        andi.w #1,d1');
    a('        move.w d1,tp_phase');
    a('        move.w tp_band,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_band_gw,a0');
    a('        move.w (a0,d0.w),tp_hw');
    a('        move.w #0,bl_x');
    a('        move.w tp_band,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #64,d0');
    a('        move.w d0,bl_y');
    a('        move.w tp_hw,bl_w');
    a('        move.w #8,bl_h');
    a('        move.w #5,bl_col');       /* fu sotet */
    a('        jsr blit_rect');
    a('        move.w #40,d0');
    a('        sub.w tp_hw,d0');
    a('        sub.w tp_hw,d0');
    a('        move.w d0,bl_x');
    a('        move.w tp_band,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #64,d0');
    a('        move.w d0,bl_y');
    a('        move.w tp_hw,bl_w');
    a('        move.w #8,bl_h');
    a('        move.w #5,bl_col');
    a('        jsr blit_rect');
    a('        tst.w tp_phase');
    a('        beq tp_gr1');
    a('        move.w #0,bl_x');         /* vekony vilagos fucsik */
    a('        move.w tp_band,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #69,d0');
    a('        move.w d0,bl_y');
    a('        move.w tp_hw,bl_w');
    a('        move.w #3,bl_h');
    a('        move.w #12,bl_col');
    a('        jsr blit_rect');
    a('        move.w #40,d0');
    a('        sub.w tp_hw,d0');
    a('        sub.w tp_hw,d0');
    a('        move.w d0,bl_x');
    a('        move.w tp_band,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #69,d0');
    a('        move.w d0,bl_y');
    a('        move.w tp_hw,bl_w');
    a('        move.w #3,bl_h');
    a('        move.w #12,bl_col');
    a('        jsr blit_rect');
    a('tp_gr1:');
    a('        move.w tp_band,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_band_rw,a0');
    a('        move.w (a0,d0.w),tp_hw');
    a('        move.w #20,d0');
    a('        sub.w tp_hw,d0');
    a('        move.w d0,bl_x');
    a('        move.w tp_band,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #64,d0');
    a('        move.w d0,bl_y');
    a('        move.w tp_hw,bl_w');
    a('        move.w #8,bl_h');
    a('        move.w #4,bl_col');       /* rumble piros */
    a('        tst.w tp_phase');
    a('        beq tp_rm1');
    a('        move.w #14,bl_col');      /* rumble feher */
    a('tp_rm1: jsr blit_rect');
    a('        move.w tp_band,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_band_aw,a0');
    a('        move.w (a0,d0.w),tp_hw');
    a('        move.w #20,d0');
    a('        sub.w tp_hw,d0');
    a('        move.w d0,bl_x');
    a('        move.w tp_band,d0');
    a('        lsl.w #3,d0');
    a('        addi.w #64,d0');
    a('        move.w d0,bl_y');
    a('        move.w tp_hw,bl_w');
    a('        move.w #8,bl_h');
    a('        move.w #15,bl_col');      /* aszfalt */
    a('        jsr blit_rect');
    a('        addq.w #1,tp_band');
    a('        cmpi.w #22,tp_band');
    a('        blt tp_bandl');
    /* sima elek: feher szelvonal + piros kulso vonal (line_px) */
    linePx(152, 64, 16, 239, 14);
    linePx(168, 64, 304, 239, 14);
    /* ket savjelzo szaggatott vonal, meretezodve */
    a('        move.w #0,tp_dash');
    a('tp_dashl: move.w tp_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #26,d0');
    a('        swap d0');
    a('        move.w d0,tp_dd');
    a('        move.w tp_dash,d0');
    a('        mulu #26,d0');
    a('        add.w d0,tp_dd');
    a('        cmpi.w #102,tp_dd');
    a('        bgt tp_dashn');
    a('        jsr tp_yof');
    movShr('d0', 'tp_dd', 1);
    a('        addq.w #4,d0');
    mov('tp_lw', 'd0');
    a('        move.w d0,d1');
    a('        lsr.w #1,d1');
    a('        add.w d1,d0');
    a('        move.w d0,tp_ox');       /* eltolas a kozepponttol */
    movMulDiv('tp_oh', 'tp_dd', 1, 10);
    movAdd('tp_oh', 'tp_oh', 3);       /* csik magassag */
    movMulDiv('tp_ow', 'tp_dd', 1, 20);
    movAdd('tp_ow', 'tp_ow', 1);       /* csik szelesseg */
    vSub('tp_gx', 160, 'tp_ox');
    mov('tp_gy', 'tp_y');
    mov('tp_gw', 'tp_ow'); mov('tp_gh', 'tp_oh'); setv('tp_gc', 14);
    a('        jsr tp_rect');
    vAdd('tp_gx', 160, 'tp_ox');
    vSub('tp_gx', 'tp_gx', 'tp_ow');
    mov('tp_gy', 'tp_y');
    mov('tp_gw', 'tp_ow'); mov('tp_gh', 'tp_oh'); setv('tp_gc', 14);
    a('        jsr tp_rect');
    a('tp_dashn: addq.w #1,tp_dash');
    a('        cmpi.w #5,tp_dash');
    a('        blt tp_dashl');
    /* ut menti fak/tabla tavolrol kozelre */
    a('        move.w #0,tp_pass');
    a('tp_tpassl: move.w #0,tp_i');
    a('tp_treel: move.w tp_i,d0');
    a('        mulu #26,d0');
    a('        add.w tp_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #104,d0');
    a('        swap d0');
    a('        move.w d0,tp_dd');
    a('        andi.l #$FFFF,d0');
    a('        divu #26,d0');
    a('        andi.w #$FF,d0');
    a('        cmp.w tp_pass,d0');
    a('        bne tp_treen');
    a('        jsr tp_tree_draw');
    a('tp_treen: addq.w #1,tp_i');
    a('        cmpi.w #4,tp_i');
    a('        blt tp_treel');
    a('        addq.w #1,tp_pass');
    a('        cmpi.w #4,tp_pass');
    a('        blt tp_tpassl');
    /* objektumok tavolrol kozelre (4 sav) */
    a('        move.w #0,tp_pass');
    a('tp_passl: move.w #0,tp_i');
    a('tp_objl: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq tp_objnext');
    a('        lea tp_odist,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lsr.w #5,d1');
    a('        cmp.w tp_pass,d1');
    a('        bne tp_objnext');
    a('        jsr tp_obj_draw');
    a('tp_objnext: addq.w #1,tp_i');
    a('        cmpi.w #8,tp_i');
    a('        blt tp_objl');
    a('        addq.w #1,tp_pass');
    a('        cmpi.w #4,tp_pass');
    a('        blt tp_passl');
    /* lovedekek: izzo korong + csik */
    a('        move.w #0,tp_i');
    a('tp_bdl: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_bdist,a0');
    a('        move.w (a0,d0.w),tp_dd');
    a('        tst.w tp_dd');
    a('        bmi tp_bdnext');
    a('        lea tp_blane,a0');
    a('        move.w (a0,d0.w),tp_dl');
    a('        jsr tp_xof');
    a('        jsr tp_yof');
    mov('tp_gx', 'tp_cx'); mov('tp_gy', 'tp_y');
    setv('tp_gw', 3); setv('tp_gc', 7);
    a('        jsr tp_disc');
    mov('tp_gx', 'tp_cx'); movAdd('tp_gy', 'tp_y', 3);
    mov('tp_gx2', 'tp_cx'); movAdd('tp_gy2', 'tp_y', 11);
    setv('tp_gc', 8);
    a('        jsr tp_line');
    mov('tp_gx', 'tp_cx'); mov('tp_gy', 'tp_y');
    setv('tp_gw', 1); setv('tp_gc', 14);
    a('        jsr tp_disc');
    a('tp_bdnext: addq.w #1,tp_i');
    a('        cmpi.w #3,tp_i');
    a('        blt tp_bdl');
    /* hos hatulrol (serthetetlenseg alatt villog) */
    a('        tst.w tp_invuln');
    a('        beq tp_hero');
    a('        move.w tp_frame,d0');
    a('        andi.w #4,d0');
    a('        bne tp_hud');
    a('tp_hero: jsr tp_hero_draw');
    /* kanyar-scroll + HUD */
    a('tp_hud: move.w tp_curve,d0');
    a('        addq.w #4,d0');
    a('        jsr scroll_set');
    a('        move.w tp_frame,d0');
    a('        andi.w #7,d0');
    a('        bne tp_huddone');
    rectC(0, 0, 20, 16, 0);
    a('        jsr hud_draw');
    rectC(0, 240, 20, 16, 0);
    txt('tp_s_dist', 1, 30, 2);
    a('        move.w tp_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea tp_s_slash,a0');
    a('        move.w tx,d1');
    a('        move.w #30,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w #' + goal + ',d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    txt('tp_s_speed', 22, 30, 2);
    a('        move.w tp_speed,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    txt('tp_s_hint', 1, 31, 1);
    a('tp_huddone: rts');
    /* --- egbolt reteg: gradiens savok, nap, felhok, hegyek --- */
    a('tp_sky_draw:');
    rectC(0, 16, 20, 14, 6);           /* melykek */
    ditherRect(0, 30, 320, 2, 6, 10);  /* atmenet */
    rectC(0, 32, 20, 18, 10);          /* cian */
    rectC(0, 50, 20, 14, 11);          /* rozsaszin horizont-feny */
    /* nap: koncentrikus korongok, enyhe parallaxis */
    mov('d0', 240);
    a('        sub.w tp_curve,d0');
    mov('tp_gx', 'd0');
    setv('tp_gy', 34); setv('tp_gw', 14); setv('tp_gc', 11);
    a('        jsr tp_disc');
    setv('tp_gw', 11); setv('tp_gc', 8);
    a('        jsr tp_disc');
    setv('tp_gw', 8); setv('tp_gc', 7);
    a('        jsr tp_disc');
    movAdd('tp_gx', 'tp_gx', -4);
    setv('tp_gy', 31); setv('tp_gw', 3); setv('tp_gc', 14);
    a('        jsr tp_disc');
    function cloud(baseX, y) {
      mov('d0', baseX);
      a('        move.w tp_curve,d1');
      a('        lsl.w #1,d1');
      a('        sub.w d1,d0');
      mov('tp_tx', 'd0');
      setv('tp_ty', y);
      a('        jsr tp_cloud');
    }
    cloud(62, 30);
    cloud(152, 23);
    cloud(40, 54);
    function mtn(cx, h, w, col, par, snow, dith) {
      mov('d0', cx);
      a('        move.w tp_curve,d1');
      a('        muls #' + par + ',d1');
      a('        sub.w d1,d0');
      mov('tp_tx', 'd0');
      setv('tp_ts', h); setv('tp_cw', w); setv('tp_ocol', col);
      setv('tp_ww', snow); setv('tp_lh', dith);
      a('        jsr tp_mtn');
    }
    /* tavoli hegyvonulat kek haromszogekkel, hosapkaval */
    mtn(28, 26, 124, 6, 3, 1, 0);
    mtn(112, 34, 150, 6, 3, 1, 0);
    mtn(198, 28, 136, 6, 3, 1, 0);
    mtn(284, 36, 158, 6, 3, 1, 0);
    /* kozeli dombok ditherelt sotetzolddel */
    mtn(160, 13, 170, 5, 6, 0, 1);
    mtn(66, 18, 176, 5, 6, 0, 1);
    mtn(238, 20, 196, 5, 6, 0, 1);
    a('        rts');
    a('tp_cloud:');
    function discRel(dx, dy, r, c) {
      movAdd('tp_gx', 'tp_tx', dx);
      movAdd('tp_gy', 'tp_ty', dy);
      setv('tp_gw', r); setv('tp_gc', c);
      a('        jsr tp_disc');
    }
    discRel(0, 4, 7, 11);              /* rozsaszin arnyek */
    discRel(-11, 5, 5, 11);
    discRel(11, 5, 6, 11);
    discRel(0, 0, 7, 14);              /* feher gomoly */
    discRel(-11, 1, 5, 14);
    discRel(11, 1, 6, 14);
    discRel(2, -4, 5, 14);
    a('        rts');
    /* hegy: tp_tx csucs-x, tp_ts magassag, tp_cw alap, tp_ocol szin,
       tp_ww hosapka, tp_lh dither */
    a('tp_mtn: move.w tp_tx,tp_gx');
    mov('d0', 64);
    a('        sub.w tp_ts,d0');
    mov('tp_gy', 'd0');
    mov('tp_gh', 'tp_ts');
    setv('tp_gw', 2);
    mov('tp_gw2', 'tp_cw');
    mov('tp_gc', 'tp_ocol');
    a('        tst.w tp_lh');
    a('        bne tp_mtnd');
    a('        jsr tp_trap');
    a('        bra tp_mtns');
    a('tp_mtnd:');
    setv('tp_gc2', 15);
    a('        jsr tp_dtrap');
    a('        rts');
    a('tp_mtns: tst.w tp_ww');
    a('        beq tp_mtnr');
    mov('tp_gx', 'tp_tx');
    mov('d0', 64);
    a('        sub.w tp_ts,d0');
    mov('tp_gy', 'd0');
    movMulDiv('tp_gh', 'tp_ts', 1, 5);
    setv('tp_gw', 2);
    movMulDiv('tp_gw2', 'tp_cw', 1, 5);
    setv('tp_gc', 14);
    a('        jsr tp_trap');
    a('tp_mtnr: rts');
    /* --- altalanos darab-rajzolok tp_g* valtozokbol --- */
    a('tp_rect: move.w tp_gx,px_x');
    a('        move.w tp_gy,px_y');
    a('        move.w tp_gw,px_w');
    a('        move.w tp_gh,px_h');
    a('        move.w tp_gc,px_col');
    a('        move.w #0,px_mode');
    a('        bra rect_px');
    a('tp_drect: move.w tp_gx,px_x');
    a('        move.w tp_gy,px_y');
    a('        move.w tp_gw,px_w');
    a('        move.w tp_gh,px_h');
    a('        move.w tp_gc,px_col');
    a('        move.w tp_gc2,px_col2');
    a('        move.w #1,px_mode');
    a('        jsr rect_px');
    a('        move.w #0,px_mode');
    a('        rts');
    a('tp_trap: move.w tp_gx,tr_cx');
    a('        move.w tp_gy,tr_y');
    a('        move.w tp_gh,tr_h');
    a('        move.w tp_gw,tr_wt');
    a('        move.w tp_gw2,tr_wb');
    a('        move.w tp_gc,tr_col');
    a('        bra trap_px');
    a('tp_dtrap: move.w tp_gx,tr_cx');
    a('        move.w tp_gy,tr_y');
    a('        move.w tp_gh,tr_h');
    a('        move.w tp_gw,tr_wt');
    a('        move.w tp_gw2,tr_wb');
    a('        move.w tp_gc,tr_col');
    a('        move.w tp_gc2,px_col2');
    a('        bra trap_dith');
    a('tp_disc: move.w tp_gx,px_x');
    a('        move.w tp_gy,px_y');
    a('        move.w tp_gw,px_w');
    a('        move.w tp_gc,px_col');
    a('        bra disc_px');
    a('tp_line: move.w tp_gx,ln_x0');
    a('        move.w tp_gy,ln_y0');
    a('        move.w tp_gx2,ln_x1');
    a('        move.w tp_gy2,ln_y1');
    a('        move.w tp_gc,ln_col');
    a('        bra line_px');
    /* blitter teglalap pixel koordinatakbol (vagas a kepernyore) */
    a('tp_blit: tst.w tp_gx');
    a('        bge tp_bq1');
    a('        move.w #0,tp_gx');
    a('tp_bq1: tst.w tp_gy');
    a('        bge tp_bq2');
    a('        move.w #0,tp_gy');
    a('tp_bq2: cmpi.w #1,tp_gw');
    a('        bge tp_bq3');
    a('        move.w #1,tp_gw');
    a('tp_bq3: cmpi.w #1,tp_gh');
    a('        bge tp_bq4');
    a('        move.w #1,tp_gh');
    a('tp_bq4: move.w tp_gx,d0');
    a('        lsr.w #3,d0');
    a('        cmpi.w #39,d0');
    a('        ble tp_bq5');
    a('        move.w #39,d0');
    a('tp_bq5: move.w d0,bl_x');
    a('        move.w tp_gy,bl_y');
    a('        move.w tp_gw,d0');
    a('        addi.w #15,d0');
    a('        lsr.w #4,d0');
    a('        move.w d0,bl_w');
    a('        move.w bl_x,d0');
    a('        add.w bl_w,d0');
    a('        cmpi.w #40,d0');
    a('        ble tp_bq6');
    a('        move.w #40,d0');
    a('        sub.w bl_x,d0');
    a('        move.w d0,bl_w');
    a('tp_bq6: move.w tp_gh,bl_h');
    a('        move.w tp_gc,bl_col');
    a('        bra blit_rect');
    /* tp_dd tavolsag -> tp_y pixel sor (64..233) */
    a('tp_yof: move.w tp_dd,d0');
    a('        mulu #13,d0');
    a('        divu #8,d0');
    a('        addi.w #64,d0');
    a('        move.w d0,tp_y');
    a('        rts');
    /* tp_dl sav + tp_dd -> tp_cx pixel kozeppont */
    a('tp_xof: move.w tp_dd,d0');
    a('        lsr.w #1,d0');
    a('        addq.w #4,d0');
    a('        move.w d0,tp_lw');
    a('        move.w tp_dl,d1');
    a('        subq.w #2,d1');
    a('        muls d0,d1');
    a('        addi.w #160,d1');
    a('        move.w d1,tp_cx');
    a('        rts');
    /* tp_dd -> tp_hw ut fel-szelesseg pixelben */
    a('tp_hwdd: move.w tp_dd,d0');
    a('        mulu #13,d0');
    a('        divu #10,d0');
    a('        addi.w #10,d0');
    a('        move.w d0,tp_hw');
    a('        rts');
    /* ut menti fa vagy tabla: tp_i sorszam, tp_dd tavolsag */
    a('tp_tree_draw: jsr tp_yof');
    mov('tp_ty', 'tp_y');
    movMulDiv('tp_ts', 'tp_dd', 1, 14);
    movAdd('tp_ts', 'tp_ts', 2);       /* meret 2..13 */
    a('        jsr tp_hwdd');
    movMulDiv('tp_tmp', 'tp_dd', 1, 10);
    vAdd('tp_ox', 'tp_hw', 10);
    vAdd('tp_ox', 'tp_ox', 'tp_tmp');
    a('        move.w tp_i,d0');
    a('        andi.w #1,d0');
    a('        bne tp_tright');
    vSub('tp_tx', 160, 'tp_ox');
    a('        bra tp_tkind');
    a('tp_tright:');
    vAdd('tp_tx', 160, 'tp_ox');
    a('tp_tkind: cmpi.w #3,tp_i');
    a('        beq tp_sign');
    /* fenyo: torzs + ket haromszog lombkorona + feny */
    a('        move.w tp_ts,d0');
    a('        mulu #3,d0');
    a('        move.w tp_ty,d1');
    a('        sub.w d0,d1');
    a('        cmpi.w #64,d1');
    a('        blt tp_tret');        /* meg a horizont mogott */
    movMulDiv('tp_gw', 'tp_ts', 1, 3);
    a('        cmpi.w #2,tp_gw');
    a('        bge tp_tr1');
    setv('tp_gw', 2);
    a('tp_tr1:');
    centerGx('tp_tx', 'tp_gw', 0);
    vSub('tp_gy', 'tp_ty', 'tp_ts');
    mov('tp_gh', 'tp_ts');
    setv('tp_gc', 13);
    a('        jsr tp_rect');        /* torzs */
    mov('tp_gx', 'tp_tx');
    movMulDiv('tp_tmp', 'tp_ts', 2, 1);
    vSub('tp_gy', 'tp_ty', 'tp_tmp');
    mov('tp_gh', 'tp_tmp');
    setv('tp_gw', 2);
    mov('tp_gw2', 'tp_tmp');
    setv('tp_gc', 5);
    a('        jsr tp_trap');        /* also lomb */
    mov('tp_gx', 'tp_tx');
    movMulDiv('tp_tmp', 'tp_ts', 3, 1);
    vSub('tp_gy', 'tp_ty', 'tp_tmp');
    movMulDiv('tp_gh', 'tp_ts', 2, 1);
    setv('tp_gw', 2);
    movMulDiv('tp_gw2', 'tp_ts', 3, 2);
    setv('tp_gc', 12);
    a('        jsr tp_trap');        /* felso lomb */
    a('tp_tret: rts');
    /* tabla: oszlop + kek tabla feher belsovel + piros nyil */
    a('tp_sign: move.w tp_ts,d0');
    a('        lsl.w #1,d0');
    a('        move.w tp_ty,d1');
    a('        sub.w d0,d1');
    a('        cmpi.w #64,d1');
    a('        blt tp_tret');
    movAdd('tp_gx', 'tp_tx', -1);
    movMulDiv('tp_tmp', 'tp_ts', 2, 1);
    vSub('tp_gy', 'tp_ty', 'tp_tmp');
    setv('tp_gw', 3);
    mov('tp_gh', 'tp_tmp');
    setv('tp_gc', 14);
    a('        jsr tp_rect');        /* oszlop */
    vSub('tp_gx', 'tp_tx', 'tp_ts');
    movMulDiv('tp_tmp', 'tp_ts', 2, 1);
    vSub('tp_gy', 'tp_ty', 'tp_tmp');
    mov('tp_gw', 'tp_tmp');
    mov('tp_gh', 'tp_ts');
    setv('tp_gc', 6);
    a('        jsr tp_rect');        /* tabla */
    a('        cmpi.w #6,tp_ts');
    a('        blt tp_tret');
    movAdd('tp_gx', 'tp_gx', 2);
    movAdd('tp_gy', 'tp_gy', 2);
    movAdd('tp_gw', 'tp_gw', -4);
    movAdd('tp_gh', 'tp_gh', -4);
    setv('tp_gc', 14);
    a('        jsr tp_rect');        /* belso */
    movMulDiv('tp_tmp', 'tp_ts', 1, 2);
    vAdd('tp_gx', 'tp_tx', 'tp_tmp');
    movMulDiv('tp_tmp', 'tp_ts', 2, 1);
    vSub('tp_gy', 'tp_ty', 'tp_tmp');
    movAdd('tp_gy', 'tp_gy', 3);
    movMulDiv('tp_tmp', 'tp_ts', 1, 2);
    vSub('tp_gx2', 'tp_tx', 'tp_tmp');
    movMulDiv('tp_tmp', 'tp_ts', 3, 2);
    vSub('tp_gy2', 'tp_ty', 'tp_tmp');
    setv('tp_gc', 4);
    a('        jsr tp_line');        /* nyil felso szara */
    mov('tp_gx', 'tp_gx2');
    mov('tp_gy', 'tp_gy2');
    movMulDiv('tp_tmp', 'tp_ts', 1, 2);
    vAdd('tp_gx2', 'tp_tx', 'tp_tmp');
    movMulDiv('tp_tmp', 'tp_ts', 1, 1);
    vSub('tp_gy2', 'tp_ty', 'tp_tmp');
    movAdd('tp_gy2', 'tp_gy2', -3);
    setv('tp_gc', 4);
    a('        jsr tp_line');        /* nyil also szara */
    a('        rts');
    /* egy objektum: tp_i */
    a('tp_obj_draw: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_odist,a0');
    a('        move.w (a0,d0.w),tp_dd');
    a('        lea tp_olane,a0');
    a('        move.w (a0,d0.w),tp_dl');
    a('        lea tp_otype,a0');
    a('        move.w (a0,d0.w),tp_ct');
    a('        cmpi.w #6,tp_dd');
    a('        blt tp_odret');       /* meg a horizonton */
    a('        jsr tp_xof');
    a('        jsr tp_yof');
    a('        move.w tp_cx,d0');
    a('        addq.w #4,d0');
    a('        andi.w #$FFF8,d0');
    a('        move.w d0,tp_ocx');   /* bajt-racsra igazitott kozep */
    movMulDiv('tp_ow', 'tp_dd', 36, 100);
    movAdd('tp_ow', 'tp_ow', 8);       /* szelesseg 8..45 */
    movMulDiv('tp_oh', 'tp_ow', 3, 5); /* magassag */
    a('        cmpi.w #2,tp_ct');
    a('        beq tp_odcoin');
    a('        cmpi.w #4,tp_ct');
    a('        beq tp_odbar');
    /* auto / ellenseg */
    a('        move.w tp_i,d0');
    a('        andi.w #3,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_carcol,a0');
    a('        move.w (a0,d0.w),tp_ocol');
    a('        cmpi.w #3,tp_ct');
    a('        bne tp_odc1');
    setv('tp_ocol', 9);                /* ellenseg bibor */
    a('tp_odc1:');
    centerGx('tp_ocx', 'tp_ow', -4);
    movAdd('tp_gy', 'tp_y', -3);
    movAdd('tp_gw', 'tp_ow', 8);
    setv('tp_gh', 4); setv('tp_gc', 0);
    a('        jsr tp_blit');        /* arnyek */
    movMulDiv('tp_ww', 'tp_ow', 1, 8);
    a('        cmpi.w #2,tp_ww');
    a('        bge tp_odw1');
    setv('tp_ww', 2);
    a('tp_odw1:');
    movMulDiv('tp_lh', 'tp_oh', 1, 3);
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, -1);
    vSub('tp_gy', 'tp_y', 'tp_lh');
    mov('tp_gw', 'tp_ww'); mov('tp_gh', 'tp_lh'); setv('tp_gc', 15);
    a('        jsr tp_rect');        /* bal kerek */
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, 1);
    vSub('tp_gx', 'tp_gx', 'tp_ww');
    vSub('tp_gy', 'tp_y', 'tp_lh');
    mov('tp_gw', 'tp_ww'); mov('tp_gh', 'tp_lh'); setv('tp_gc', 15);
    a('        jsr tp_rect');        /* jobb kerek */
    centerGx('tp_ocx', 'tp_ow', 0);
    rel('tp_gy', 'tp_y', 'tp_oh', 2, 3, -1);
    mov('tp_gw', 'tp_ow');
    movMulDiv('tp_gh', 'tp_oh', 2, 3);
    movAdd('tp_gh', 'tp_gh', 1);
    mov('tp_gc', 'tp_ocol');
    a('        jsr tp_blit');        /* karosszeria */
    movMulDiv('tp_cw', 'tp_ow', 3, 5);
    centerGx('tp_ocx', 'tp_cw', 0);
    vSub('tp_gy', 'tp_y', 'tp_oh');
    mov('tp_gw', 'tp_cw');
    movMulDiv('tp_gh', 'tp_oh', 1, 3);
    movAdd('tp_gh', 'tp_gh', 2);
    setv('tp_gc', 10);
    a('        jsr tp_blit');        /* kabin/uveg */
    centerGx('tp_ocx', 'tp_cw', 2);
    vSub('tp_gy', 'tp_y', 'tp_oh');
    movAdd('tp_gw', 'tp_cw', -4);
    movMulDiv('tp_lh', 'tp_oh', 1, 8);
    a('        cmpi.w #2,tp_lh');
    a('        bge tp_odr1');
    setv('tp_lh', 2);
    a('tp_odr1:');
    mov('tp_gh', 'tp_lh');
    mov('tp_gc', 'tp_ocol');
    a('        jsr tp_rect');        /* teto */
    /* hatso lampak + rendszam + lokharito */
    movMulDiv('tp_ww', 'tp_ow', 1, 5);
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, -1);
    movAdd('tp_gx', 'tp_gx', 2);
    rel('tp_gy', 'tp_y', 'tp_oh', 1, 3, -1);
    mov('tp_gw', 'tp_ww'); mov('tp_gh', 'tp_lh'); setv('tp_gc', 4);
    a('        jsr tp_rect');
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, 1);
    vSub('tp_gx', 'tp_gx', 'tp_ww');
    movAdd('tp_gx', 'tp_gx', -2);
    rel('tp_gy', 'tp_y', 'tp_oh', 1, 3, -1);
    mov('tp_gw', 'tp_ww'); mov('tp_gh', 'tp_lh'); setv('tp_gc', 4);
    a('        jsr tp_rect');
    a('        cmpi.w #26,tp_ow');
    a('        ble tp_odb1');
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 8, -1);
    rel('tp_gy', 'tp_y', 'tp_oh', 1, 4, -1);
    movMulDiv('tp_gw', 'tp_ow', 1, 4);
    movAdd('tp_gh', 'tp_lh', 1);
    setv('tp_gc', 14);
    a('        jsr tp_rect');        /* rendszamtabla */
    rel('tp_gx', 'tp_ocx', 'tp_cw', 1, 4, -1);
    vSub('tp_gy', 'tp_y', 'tp_oh');
    movAdd('tp_gy', 'tp_gy', 3);
    mov('tp_gx2', 'tp_ocx');
    rel('tp_gy2', 'tp_y', 'tp_oh', 1, 4, -1);
    setv('tp_gc', 14);
    a('        jsr tp_line');        /* uveg csillanas */
    a('tp_odb1:');
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, -1);
    movAdd('tp_gx', 'tp_gx', 2);
    movAdd('tp_gy', 'tp_y', -4);
    movAdd('tp_gw', 'tp_ow', -4);
    setv('tp_gh', 3); setv('tp_gc', 15);
    a('        jsr tp_blit');        /* lokharito */
    a('        cmpi.w #3,tp_ct');
    a('        bne tp_odret');
    /* ellenseg: spoiler + villogo fenyhid */
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, -1);
    movAdd('tp_gx', 'tp_gx', -2);
    vSub('tp_gy', 'tp_y', 'tp_oh');
    movAdd('tp_gy', 'tp_gy', -3);
    movAdd('tp_gw', 'tp_ow', 4);
    setv('tp_gh', 3); setv('tp_gc', 15);
    a('        jsr tp_rect');
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 4, -1);
    vSub('tp_gy', 'tp_y', 'tp_oh');
    movAdd('tp_gy', 'tp_gy', -7);
    movMulDiv('tp_gw', 'tp_ow', 1, 2);
    setv('tp_gh', 3);
    setv('tp_gc', 4);
    a('        move.w tp_frame,d0');
    a('        andi.w #8,d0');
    a('        beq tp_ode1');
    setv('tp_gc', 14);
    a('tp_ode1: jsr tp_rect');
    a('tp_odret: rts');
    /* erme: arany korong csillanassal */
    a('tp_odcoin:');
    movMulDiv('tp_ts', 'tp_dd', 1, 12);
    movAdd('tp_ts', 'tp_ts', 3);       /* sugar 3..11 */
    rel('tp_tmp2', 'tp_y', 'tp_oh', 1, 2, -1);
    vSub('tp_gx', 'tp_ocx', 'tp_ts');
    movAdd('tp_gy', 'tp_y', -2);
    movMulDiv('tp_gw', 'tp_ts', 2, 1);
    setv('tp_gh', 3); setv('tp_gc', 0);
    a('        jsr tp_rect');        /* arnyek */
    mov('tp_gx', 'tp_ocx'); mov('tp_gy', 'tp_tmp2');
    mov('tp_gw', 'tp_ts'); setv('tp_gc', 7);
    a('        jsr tp_disc');
    a('        cmpi.w #4,tp_ts');
    a('        ble tp_odc2');
    mov('tp_gx', 'tp_ocx'); mov('tp_gy', 'tp_tmp2');
    movAdd('tp_gw', 'tp_ts', -2); setv('tp_gc', 8);
    a('        jsr tp_disc');        /* belso kor */
    a('tp_odc2:');
    movMulDiv('tp_tmp', 'tp_ts', 1, 3);
    vSub('tp_gx', 'tp_ocx', 'tp_tmp');
    movMulDiv('tp_tmp', 'tp_ts', 1, 2);
    vSub('tp_gy', 'tp_tmp2', 'tp_tmp');
    setv('tp_gw', 2);
    mov('tp_gh', 'tp_ts');
    setv('tp_gc', 14);
    a('        jsr tp_rect');        /* csillanas */
    a('        rts');
    /* akadaly: csikos barikad villogo lampaval */
    a('tp_odbar:');
    centerGx('tp_ocx', 'tp_ow', -4);
    movAdd('tp_gy', 'tp_y', -3);
    movAdd('tp_gw', 'tp_ow', 8);
    setv('tp_gh', 4); setv('tp_gc', 0);
    a('        jsr tp_blit');        /* arnyek */
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, -1);
    movAdd('tp_gx', 'tp_gx', 2);
    rel('tp_gy', 'tp_y', 'tp_oh', 1, 2, -1);
    setv('tp_gw', 3);
    movMulDiv('tp_gh', 'tp_oh', 1, 2);
    setv('tp_gc', 15);
    a('        jsr tp_rect');        /* bal lab */
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, 1);
    movAdd('tp_gx', 'tp_gx', -5);
    rel('tp_gy', 'tp_y', 'tp_oh', 1, 2, -1);
    setv('tp_gw', 3);
    movMulDiv('tp_gh', 'tp_oh', 1, 2);
    setv('tp_gc', 15);
    a('        jsr tp_rect');        /* jobb lab */
    centerGx('tp_ocx', 'tp_ow', 0);
    vSub('tp_gy', 'tp_y', 'tp_oh');
    mov('tp_gw', 'tp_ow');
    movMulDiv('tp_gh', 'tp_oh', 1, 2);
    setv('tp_gc', 14);
    a('        jsr tp_blit');        /* tabla */
    /* piros atlos csikok */
    a('        move.w #0,tp_j');
    a('tp_odbl:');
    rel('tp_gx', 'tp_ocx', 'tp_ow', 1, 2, -1);
    movMulDiv('tp_tmp', 'tp_ow', 1, 3);
    a('        move.w tp_j,d0');
    a('        mulu tp_tmp,d0');
    a('        add.w d0,tp_gx');
    rel('tp_gy', 'tp_y', 'tp_oh', 1, 2, -1);
    movAdd('tp_gy', 'tp_gy', -2);
    mov('tp_gx2', 'tp_gx');
    movMulDiv('tp_tmp', 'tp_ow', 1, 6);
    vAdd('tp_gx2', 'tp_gx2', 'tp_tmp');
    vSub('tp_gy2', 'tp_y', 'tp_oh');
    movAdd('tp_gy2', 'tp_gy2', 2);
    setv('tp_gc', 4);
    a('        jsr tp_line');
    a('        addq.w #1,tp_j');
    a('        cmpi.w #3,tp_j');
    a('        blt tp_odbl');
    mov('tp_gx', 'tp_ocx');
    vSub('tp_gy', 'tp_y', 'tp_oh');
    movAdd('tp_gy', 'tp_gy', -3);
    movMulDiv('tp_gw', 'tp_ow', 1, 10);
    a('        cmpi.w #2,tp_gw');
    a('        bge tp_odb2');
    setv('tp_gw', 2);
    a('tp_odb2:');
    setv('tp_gc', 8);
    a('        move.w tp_frame,d0');
    a('        andi.w #8,d0');
    a('        beq tp_odb3');
    setv('tp_gc', 4);
    a('tp_odb3: jsr tp_disc');         /* villogo lampa */
    a('        rts');
    /* hos auto hatulrol, reszletesen */
    a('tp_hero_draw:');
    a('        move.w tp_lane_v,d0');
    a('        subq.w #2,d0');
    a('        muls #56,d0');
    a('        addi.w #160,d0');
    a('        move.w d0,tp_hx');    /* cel kozeppont */
    a('        tst.w tp_hx_cur');
    a('        bne tp_hsm1');
    a('        move.w tp_hx,tp_hx_cur');
    a('tp_hsm1: move.w #0,tp_ox');     /* dolesszog */
    a('        move.w tp_hx_cur,d0');
    a('        cmp.w tp_hx,d0');
    a('        beq tp_hsm4');
    a('        blt tp_hsm2');
    a('        subi.w #6,tp_hx_cur');
    a('        move.w #-3,tp_ox');
    a('        move.w tp_hx_cur,d0');
    a('        cmp.w tp_hx,d0');
    a('        bge tp_hsm4');
    a('        move.w tp_hx,tp_hx_cur');
    a('        bra tp_hsm4');
    a('tp_hsm2: addi.w #6,tp_hx_cur');
    a('        move.w #3,tp_ox');
    a('        move.w tp_hx_cur,d0');
    a('        cmp.w tp_hx,d0');
    a('        ble tp_hsm4');
    a('        move.w tp_hx,tp_hx_cur');
    a('tp_hsm4: move.w tp_hx_cur,d0');
    a('        addq.w #4,d0');
    a('        andi.w #$FFF8,d0');
    a('        move.w d0,tp_ocx');
    a('        move.w tp_frame,d0');
    a('        lsr.w #2,d0');
    a('        andi.w #1,d0');
    a('        move.w d0,tp_tmp');   /* motor-rezges 0/1 px */
    function heroPiece(sub, dx, y, w, h, c, tilt) {
      if (tilt) relVar('tp_gx', 'tp_ocx', 'tp_ox', dx);
      else movAdd('tp_gx', 'tp_ocx', dx);
      movAdd('tp_gy', 'tp_tmp', y);
      setv('tp_gw', w); setv('tp_gh', h); setv('tp_gc', c);
      a('        jsr ' + sub);
    }
    heroPiece('tp_blit', -34, 234, 68, 6, 0);       /* arnyek */
    heroPiece('tp_blit', -36, 220, 16, 18, 15);     /* bal kerek */
    heroPiece('tp_blit', 20, 220, 16, 18, 15);      /* jobb kerek */
    heroPiece('tp_blit', -32, 222, 64, 16, 4);      /* karosszeria also */
    heroPiece('tp_blit', -24, 214, 48, 10, 4);      /* karosszeria felso */
    heroPiece('tp_rect', -3, 222, 6, 14, 14);       /* verseny csik */
    heroPiece('tp_blit', -24, 198, 48, 18, 10, true); /* kabin/uveg */
    heroPiece('tp_blit', -16, 194, 32, 6, 4, true);   /* teto */
    heroPiece('tp_blit', -24, 212, 48, 4, 4, true);   /* kalaptarto */
    /* uveg csillanas */
    relVar('tp_gx', 'tp_ocx', 'tp_ox', -14);
    movAdd('tp_gy', 'tp_tmp', 201);
    relVar('tp_gx2', 'tp_ocx', 'tp_ox', -2);
    movAdd('tp_gy2', 'tp_tmp', 212);
    setv('tp_gc', 14);
    a('        jsr tp_line');
    heroPiece('tp_rect', -20, 206, 5, 10, 15, true);  /* spoiler tarto */
    heroPiece('tp_rect', 15, 206, 5, 10, 15, true);
    heroPiece('tp_blit', -32, 200, 64, 5, 15, true);  /* spoiler szarny */
    heroPiece('tp_rect', -34, 198, 4, 9, 15, true);   /* veglap */
    heroPiece('tp_rect', 30, 198, 4, 9, 15, true);
    heroPiece('tp_blit', -28, 226, 16, 6, 8);         /* bal lampa */
    heroPiece('tp_blit', 12, 226, 16, 6, 8);          /* jobb lampa */
    heroPiece('tp_rect', -28, 226, 5, 6, 11);
    heroPiece('tp_rect', 23, 226, 5, 6, 11);
    heroPiece('tp_blit', -8, 228, 16, 8, 14);         /* rendszam */
    heroPiece('tp_rect', -6, 231, 12, 2, 15);
    heroPiece('tp_blit', -24, 234, 48, 5, 15);        /* lokharito */
    /* kipufogok */
    movAdd('tp_gx', 'tp_ocx', -20);
    movAdd('tp_gy', 'tp_tmp', 236);
    setv('tp_gw', 3); setv('tp_gc', 14);
    a('        jsr tp_disc');
    movAdd('tp_gx', 'tp_ocx', 20);
    movAdd('tp_gy', 'tp_tmp', 236);
    setv('tp_gw', 3); setv('tp_gc', 14);
    a('        jsr tp_disc');
    movAdd('tp_gx', 'tp_ocx', -20);
    movAdd('tp_gy', 'tp_tmp', 236);
    setv('tp_gw', 1); setv('tp_gc', 15);
    a('        jsr tp_disc');
    movAdd('tp_gx', 'tp_ocx', 20);
    movAdd('tp_gy', 'tp_tmp', 236);
    setv('tp_gw', 1); setv('tp_gc', 15);
    a('        jsr tp_disc');
    /* vall-korvonal */
    movAdd('tp_gx', 'tp_ocx', -32);
    movAdd('tp_gy', 'tp_tmp', 222);
    movAdd('tp_gx2', 'tp_ocx', -24);
    movAdd('tp_gy2', 'tp_tmp', 214);
    setv('tp_gc', 15);
    a('        jsr tp_line');
    movAdd('tp_gx', 'tp_ocx', 31);
    movAdd('tp_gy', 'tp_tmp', 222);
    movAdd('tp_gx2', 'tp_ocx', 23);
    movAdd('tp_gy2', 'tp_tmp', 214);
    setv('tp_gc', 15);
    a('        jsr tp_line');
    a('        rts');
    a('tp_setup: move.w #2,tp_lane_v');
    a('        move.w #1,tp_sky_dirty');
    a('        move.w #999,tp_sky_curve');
    a('        move.w #0,tp_hx_cur');
    a('        move.w #0,tp_dist');
    a('        move.w #1,tp_speed');
    a('        move.w #0,tp_frame');
    a('        move.w #0,tp_cool');
    a('        move.w #0,tp_fcool');
    a('        move.w #0,tp_invuln');
    a('        move.w #0,tp_curve');
    a('        move.w #0,tp_curvet');
    a('        move.w #30,tp_spawn');
    a('        move.w #0,tp_i');
    a('tp_sul: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_otype,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        addq.w #1,tp_i');
    a('        cmpi.w #8,tp_i');
    a('        blt tp_sul');
    a('        move.w #0,tp_i');
    a('tp_sul2: move.w tp_i,d0');
    a('        lsl.w #1,d0');
    a('        lea tp_bdist,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('        addq.w #1,tp_i');
    a('        cmpi.w #3,tp_i');
    a('        blt tp_sul2');
    a('        rts');
    a('tp_s_dist: dc.b "TAV ",0');
    a('tp_s_speed: dc.b "SEBESSEG ",0');
    a('tp_s_slash: dc.b "/",0');
    a('tp_s_hint: dc.b "O/P SAVVALTAS, SPACE LOVES",0');
    a('tp_s_mount: dc.b "^^^  ^^^^^  ^^^",0');
    a('        even');
    a('tp_band_aw: dc.w ' + bandAw.join(','));
    a('tp_band_rw: dc.w ' + bandRw.join(','));
    a('tp_band_gw: dc.w ' + bandGw.join(','));
    a('tp_carcol: dc.w 6,8,12,11');
    ['lane_v','dist','speed','frame','cool','fcool','invuln','curve',
     'curvet','spawn','in','i','j','band','hw','pass','dd','dl','cx','y',
     'ct','bd','bl2','slane','hx','ow','oh','ox','sky_dirty','sky_curve',
     'hx_cur','phase','gx','gy','gw','gh','gc','gc2','gw2','gx2','gy2',
     'tx','ty','ts','lw','ocx','ocol','dash','tmp','tmp2','cw','ww','lh']
      .forEach(function (v) { a('tp_' + v + ': dc.w 0'); });
    a('tp_olane: ds.w 8');
    a('tp_odist: ds.w 8');
    a('tp_otype: ds.w 8');
    a('tp_blane: ds.w 3');
    a('tp_bdist: ds.w 3');
    return buildGame(P, 'Hatunezetes savos szaguldas forgalommal',
      ['O/P = SAVVALTAS, SPACE = LOVES',
       'KERULD KI AZ AUTOKAT, GYUTSD AZ ERMEKET!',
       'CEL: ' + goal + ' METER'],
      L);
  }

  function tplDonkey(p) {
    var P = params(p, 'HORDOK');
    var o = optObj(p, ['barrels', 'ladders']);
    var maxBarrels = optNum(o.barrels, 2 + P.difficulty, 1, 8);
    var extraLadders = optOn(o.ladders);
    /* palya JS-ben epitve: 36x26, ox=2 oy=3 a kepernyon */
    var W = 36, H = 26, OX = 2, OY = 3;
    var grid = [];
    for (var gy = 0; gy < H; gy++) grid.push(new Array(W).fill(' '));
    function set(x, y, ch) { grid[y][x] = ch; }
    function girder(y, x1, x2) { for (var x = x1; x <= x2; x++) set(x, y, '='); }
    function ladder(x, yTop, yBot) { for (var y = yTop; y <= yBot; y++) set(x, y, 'H'); }
    girder(2, 2, 30);            /* felso szint: hercegno + majom */
    girder(6, 4, 33);
    girder(10, 2, 33);
    girder(14, 2, 33);
    girder(18, 2, 33);
    girder(22, 4, 34);
    girder(25, 0, 35);           /* foldszint */
    ladder(28, 2, 5);            /* 6-os szintrol a tetejere */
    ladder(8, 6, 9);
    ladder(30, 10, 13);
    ladder(6, 14, 17);
    ladder(32, 18, 21);
    ladder(10, 22, 24);
    if (extraLadders) {
      ladder(18, 6, 9);
      ladder(16, 14, 17);
      ladder(20, 22, 24);
      ladder(24, 18, 21);
    }
    var rows = grid.map(function (r) { return r.join(''); });
    var startX = OX + 4, startY = OY + 24;
    var prinX = OX + 3, prinY = OY + 1;
    var apeX = OX + 5, apeY = OY + 1;
    var spawnX = OX + 8, spawnY = OY + 1;
    var playerPace = pace(P.speed, 9);
    var barrelPace = pace(P.speed, 11);
    var spawnEvery = Math.max(40, 110 - P.difficulty * 12 - P.speed * 4);
    var L = [];
    function a(s) { L.push(s); }
    function rectC(x, y, w, h, c) {
      a('        move.w #' + x + ',bl_x');
      a('        move.w #' + y + ',bl_y');
      a('        move.w #' + w + ',bl_w');
      a('        move.w #' + h + ',bl_h');
      a('        move.w #' + c + ',bl_col');
      a('        jsr blit_rect');
    }
    function txt(label, x, y, c) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + x + ',d1');
      a('        move.w #' + y + ',d2');
      a('        moveq #' + c + ',d3');
      a('        jsr print_at');
    }
    a('game_start:');
    a('        move.w #1,timer_on');
    a('        jsr dk_setup');
    a('dk_loop: jsr wait_vbl');
    a('        addq.w #1,dk_frmcnt');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne dk_timeout');
    a('        jsr read_input');
    a('        move.w d0,dk_in');
    a('        andi.w #32,d0');
    a('        bne dk_quit');
    a('        addq.w #1,dk_pt');
    a('        cmpi.w #' + playerPace + ',dk_pt');
    a('        blt dk_bt');
    a('        move.w #0,dk_pt');
    a('        jsr dk_player');
    a('        tst.w d0');               /* 1 = hercegno elerve */
    a('        bne dk_win');
    a('dk_bt:  addq.w #1,dk_bt_v');
    a('        cmpi.w #' + barrelPace + ',dk_bt_v');
    a('        blt dk_hud');
    a('        move.w #0,dk_bt_v');
    a('        jsr dk_barrels');
    a('        tst.w d0');               /* 1 = utkozes */
    a('        bne dk_death');
    a('dk_hud: move.w dk_frmcnt,d0');
    a('        andi.w #7,d0');
    a('        bne dk_loop');
    rectC(0, 0, 20, 16, 0);
    a('        jsr hud_draw');
    txt('dk_s_goal', 1, 1, 11);
    txt('dk_s_hint', 1, 30, 1);
    a('        bra dk_loop');
    a('dk_timeout: subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq dk_lose');
    a('        move.w #' + P.time + ',time_left');
    a('        bra dk_respawn');
    a('dk_death: subq.w #1,lives');
    a('        jsr sfx_noise');
    a('        tst.w lives');
    a('        beq dk_lose');
    a('dk_respawn: jsr dk_setup');
    a('        move.w #30,d0');
    a('        jsr delay_frames');
    a('        bra dk_loop');
    a('dk_win: move.w time_left,d0');
    a('        andi.l #$FFFF,d0');
    a('        mulu #5,d0');
    a('        add.l d0,score');
    a('        addi.l #500,score');
    a('        jsr sfx_win');
    a('        moveq #1,d0');
    a('        rts');
    a('dk_lose: moveq #0,d0');
    a('        rts');
    a('dk_quit: moveq #2,d0');
    a('        rts');
    /* jatekos-lepes; d0=1 gyozelem */
    a('dk_player: move.w dk_px,d0');
    a('        move.w dk_py,d1');
    a('        jsr cell_draw');          /* regi hely torlese */
    a('        jsr dk_specials');
    /* allunk-e? alattunk = vagy H */
    a('        move.w dk_px,d0');
    a('        move.w dk_py,d1');
    a('        addq.w #1,d1');
    a('        jsr map_get');
    a('        move.w d0,dk_below');
    a('        move.w dk_px,d0');
    a('        move.w dk_py,d1');
    a('        jsr map_get');
    a('        move.w d0,dk_here');
    a('        move.w #0,dk_stand');
    a('        cmpi.w #61,dk_below');
    a('        beq dk_stand1');
    a('        cmpi.w #72,dk_below');
    a('        bne dk_jumpchk');
    a('dk_stand1: move.w #1,dk_stand');
    /* ugras folyamatban */
    a('dk_jumpchk: tst.w dk_jump');
    a('        beq dk_climbchk');
    a('        subq.w #1,dk_jump');
    a('        move.w dk_px,d0');
    a('        move.w dk_py,d1');
    a('        subq.w #1,d1');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');
    a('        beq dk_hmove');
    a('        subq.w #1,dk_py');
    a('        bra dk_hmove');
    /* letrazas */
    a('dk_climbchk: move.w dk_in,d0');
    a('        andi.w #1,d0');
    a('        beq dk_downchk');
    a('        cmpi.w #72,dk_here');
    a('        beq dk_climbup');
    a('        move.w dk_px,d0');
    a('        move.w dk_py,d1');
    a('        subq.w #1,d1');
    a('        jsr map_get');
    a('        cmpi.b #72,d0');
    a('        bne dk_downchk');
    a('dk_climbup: subq.w #1,dk_py');
    a('        bra dk_finish');
    a('dk_downchk: move.w dk_in,d0');
    a('        andi.w #2,d0');
    a('        beq dk_grav');
    a('        cmpi.w #72,dk_below');
    a('        beq dk_climbdn');
    a('        cmpi.w #72,dk_here');
    a('        bne dk_grav');
    a('        tst.w dk_stand');
    a('        bne dk_grav');
    a('dk_climbdn: addq.w #1,dk_py');
    a('        bra dk_finish');
    /* gravitacio */
    a('dk_grav: tst.w dk_stand');
    a('        bne dk_jumpstart');
    a('        cmpi.w #72,dk_here');
    a('        beq dk_hmove');           /* letran nem esunk */
    a('        addq.w #1,dk_py');
    a('        bra dk_hmove');
    /* ugras inditasa */
    a('dk_jumpstart: move.w dk_in,d0');
    a('        andi.w #16,d0');
    a('        beq dk_hmove');
    a('        move.w dk_prev,d0');
    a('        andi.w #16,d0');
    a('        bne dk_hmove');
    a('        move.w #3,dk_jump');
    a('        subq.w #1,dk_py');
    a('        move.w #700,d0');
    a('        moveq #2,d1');
    a('        jsr beep');
    /* vizszintes mozgas */
    a('dk_hmove: move.w dk_in,d0');
    a('        andi.w #4,d0');
    a('        beq dk_hm1');
    a('        cmpi.w #' + (OX + 0) + ',dk_px');
    a('        ble dk_finish');
    a('        subq.w #1,dk_px');
    a('        bra dk_finish');
    a('dk_hm1: move.w dk_in,d0');
    a('        andi.w #8,d0');
    a('        beq dk_finish');
    a('        cmpi.w #' + (OX + W - 1) + ',dk_px');
    a('        bge dk_finish');
    a('        addq.w #1,dk_px');
    a('dk_finish: move.w dk_in,dk_prev');
    /* hercegno? */
    a('        cmpi.w #' + prinX + ',dk_px');
    a('        bne dk_drawp');
    a('        cmpi.w #' + prinY + ',dk_py');
    a('        bne dk_drawp');
    a('        moveq #1,d0');
    a('        rts');
    a('dk_drawp: move.b #64,d0');
    a('        move.w dk_px,d1');
    a('        move.w dk_py,d2');
    a('        moveq #14,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        moveq #0,d0');
    a('        rts');
    a('dk_specials: move.b #80,d0');    /* P hercegno */
    a('        move.w #' + prinX + ',d1');
    a('        move.w #' + prinY + ',d2');
    a('        moveq #11,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        move.b #65,d0');          /* A majom */
    a('        move.w #' + apeX + ',d1');
    a('        move.w #' + apeY + ',d2');
    a('        moveq #13,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    /* hordok; d0=1 utkozes */
    a('dk_barrels: subq.w #1,dk_spawn');
    a('        bgt dk_bmove');
    a('        move.w #' + spawnEvery + ',dk_spawn');
    a('        jsr dk_spawn_barrel');
    a('dk_bmove: move.w #0,dk_i');
    a('dk_bl:  move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bdir,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dk_bnext');
    a('        lea dk_bx,a0');
    a('        move.w (a0,d0.w),dk_cx');
    a('        lea dk_by,a0');
    a('        move.w (a0,d0.w),dk_cy');
    a('        move.w dk_cx,d0');
    a('        move.w dk_cy,d1');
    a('        jsr cell_draw');
    a('        jsr dk_specials');
    a('        jsr dk_barrel_step');
    a('        tst.w d0');               /* 2 = eltunt */
    a('        cmpi.w #2,d0');
    a('        beq dk_bnext');
    /* utkozes / atugras */
    a('        move.w dk_cx,d0');
    a('        cmp.w dk_px,d0');
    a('        bne dk_bdraw');
    a('        move.w dk_cy,d0');
    a('        cmp.w dk_py,d0');
    a('        beq dk_bhit');
    a('        move.w dk_py,d0');
    a('        addq.w #1,d0');
    a('        cmp.w dk_cy,d0');
    a('        bne dk_bdraw');
    a('        move.w dk_i,d0');         /* atugrottuk: pont */
    a('        lsl.w #1,d0');
    a('        lea dk_bsc,a0');
    a('        tst.w (a0,d0.w)');
    a('        bne dk_bdraw');
    a('        move.w #1,(a0,d0.w)');
    a('        addi.l #100,score');
    a('        jsr sfx_hit');
    a('        bra dk_bdraw');
    a('dk_bhit: moveq #1,d0');
    a('        rts');
    a('dk_bdraw: move.b #79,d0');       /* O hordo */
    a('        move.w dk_cx,d1');
    a('        move.w dk_cy,d2');
    a('        moveq #8,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('dk_bnext: addq.w #1,dk_i');
    a('        cmpi.w #8,dk_i');
    a('        blt dk_bl');
    a('        moveq #0,d0');
    a('        rts');
    /* egy hordo lepese (dk_i, dk_cx/dk_cy); d0=2 ha eltunt */
    a('dk_barrel_step: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bfall,a0');
    a('        tst.w (a0,d0.w)');
    a('        bne dk_bsfall');
    /* gurulas */
    a('        lea dk_bdir,a0');
    a('        move.w (a0,d0.w),d1');
    a('        add.w d1,dk_cx');
    a('        cmpi.w #' + (OX + W) + ',dk_cx');
    a('        bge dk_bsgone');
    a('        cmpi.w #' + (OX - 1) + ',dk_cx');
    a('        ble dk_bsgone');
    a('        move.w dk_cx,d0');
    a('        move.w dk_cy,d1');
    a('        addq.w #1,d1');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');
    a('        beq dk_bsstore');
    a('        cmpi.b #72,d0');
    a('        beq dk_bsladder');
    /* vege a gerendanak: esik */
    a('        move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bfall,a0');
    a('        move.w #1,(a0,d0.w)');
    a('        addq.w #1,dk_cy');
    a('        bra dk_bsstore');
    a('dk_bsladder: move.w #4,d0');     /* neha legurul a letran */
    a('        jsr random');
    a('        tst.w d0');
    a('        bne dk_bsstore');
    a('        move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bfall,a0');
    a('        move.w #1,(a0,d0.w)');
    a('        addq.w #1,dk_cy');
    a('        bra dk_bsstore');
    /* eses */
    a('dk_bsfall: addq.w #1,dk_cy');
    a('        move.w dk_cx,d0');
    a('        move.w dk_cy,d1');
    a('        addq.w #1,d1');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');
    a('        beq dk_bsland');
    a('        cmpi.b #72,d0');
    a('        bne dk_bsstore');
    a('dk_bsland: move.w dk_i,d0');     /* foldet ert: iranyt valt */
    a('        lsl.w #1,d0');
    a('        lea dk_bfall,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        lea dk_bdir,a0');
    a('        move.w (a0,d0.w),d1');
    a('        neg.w d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea dk_bsc,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        bra dk_bsstore');
    a('dk_bsgone: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bdir,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        addi.l #10,score');
    a('        moveq #2,d0');
    a('        rts');
    a('dk_bsstore: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bx,a0');
    a('        move.w dk_cx,(a0,d0.w)');
    a('        lea dk_by,a0');
    a('        move.w dk_cy,(a0,d0.w)');
    a('        moveq #0,d0');
    a('        rts');
    a('dk_spawn_barrel: move.w #0,dk_i');
    a('        move.w #0,dk_cnt');
    a('dk_sbl: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bdir,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dk_sbnext');
    a('        addq.w #1,dk_cnt');
    a('dk_sbnext: addq.w #1,dk_i');
    a('        cmpi.w #8,dk_i');
    a('        blt dk_sbl');
    a('        cmpi.w #' + maxBarrels + ',dk_cnt');
    a('        bge dk_sbdone');
    a('        move.w #0,dk_i');
    a('dk_sbl2: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bdir,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dk_sbfree');
    a('        addq.w #1,dk_i');
    a('        cmpi.w #8,dk_i');
    a('        blt dk_sbl2');
    a('        rts');
    a('dk_sbfree: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bx,a0');
    a('        move.w #' + spawnX + ',(a0,d0.w)');
    a('        lea dk_by,a0');
    a('        move.w #' + spawnY + ',(a0,d0.w)');
    a('        lea dk_bdir,a0');
    a('        move.w #1,(a0,d0.w)');
    a('        lea dk_bfall,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        lea dk_bsc,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        move.w #160,d0');
    a('        moveq #2,d1');
    a('        jsr beep');
    a('dk_sbdone: rts');
    a('dk_setup: jsr cls');
    a('        jsr bg_draw');
    a('        lea dk_map,a0');
    a('        move.w #' + W + ',d0');
    a('        move.w #' + H + ',d1');
    a('        move.w #' + OX + ',d2');
    a('        move.w #' + OY + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + startX + ',dk_px');
    a('        move.w #' + startY + ',dk_py');
    a('        move.w #0,dk_jump');
    a('        move.w #0,dk_prev');
    a('        move.w #0,dk_pt');
    a('        move.w #0,dk_bt_v');
    a('        move.w #20,dk_spawn');
    a('        move.w #0,dk_i');
    a('dk_sul: move.w dk_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dk_bdir,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        addq.w #1,dk_i');
    a('        cmpi.w #8,dk_i');
    a('        blt dk_sul');
    a('        jsr dk_specials');
    a('        move.b #64,d0');
    a('        move.w dk_px,d1');
    a('        move.w dk_py,d2');
    a('        moveq #14,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('dk_s_goal: dc.b "CEL: A HERCEGNO (P) A TETON!",0');
    a('dk_s_hint: dc.b "Q/A LETRA, O/P MOZGAS, SPACE UGRAS",0');
    a('        even');
    mapAsm('dk_map', rows).forEach(function (l) { a(l); });
    a('        even');
    ['px','py','jump','frmcnt','prev','pt','bt_v','spawn','in','i','cx','cy',
     'below','here','stand','cnt']
      .forEach(function (v) { a('dk_' + v + ': dc.w 0'); });
    a('dk_bx: ds.w 8');
    a('dk_by: ds.w 8');
    a('dk_bdir: ds.w 8');
    a('dk_bfall: ds.w 8');
    a('dk_bsc: ds.w 8');
    return buildGame(P, 'Platformok letrakkal, gurulo hordokkal',
      ['JUSS FEL A HERCEGNOHEZ A TETORE!',
       'Q/A LETRAZAS, O/P MOZGAS',
       'SPACE = UGRAS A HORDOK FOLOTT'],
      L);
  }

  function tplRepulos(p) {
    var P = params(p, 'REPULOS');
    var o = optObj(p, ['enemies', 'fuel', 'bombs', 'distance']);
    var maxEnemies = optNum(o.enemies, 2 + P.difficulty, 1, 6);
    var fuelOn = o.fuel === undefined ? true :
      (typeof o.fuel === 'number' || typeof o.fuel === 'string' && /^\d+$/.test(o.fuel) ?
        true : optOn(o.fuel));
    var fuelStart = optNum(o.fuel, 100, 20, 300);
    var bombsOn = o.bombs === undefined ? true :
      (typeof o.bombs === 'number' ? true : optOn(o.bombs));
    var bombsStart = optNum(o.bombs, 10, 0, 99);
    var goal = optNum(o.distance, clampInt(p && p.distance, 1500, 200, 9000), 200, 9000);
    var spawnEvery = Math.max(26, 84 - maxEnemies * 8 - P.difficulty * 4);
    /* 16x16 repulo BOB: D sotet, W feher, R piros, C cian, Y sarga */
    var art = [
      '................',
      '..RR............',
      '.RRRR...........',
      '.RWWWR.....D....',
      '..DWWCCDDDDDDD..',
      '.DWWWWWWWWWWWWWD',
      'DWWRRWWWWWWWWWD.',
      '.DWWWWWWWWWWWD..',
      '..DDWWWWDDDD....',
      '.....DRRRD......',
      '....DRRRRD......',
      '...DRRRRD.......',
      '..DRRRD.........',
      '.DRRD...........',
      '..DDD...........',
      '................'
    ];
    var cmap = { D: 15, W: 14, R: 4, C: 10, Y: 7 };
    var bobData = [], bobMask = [];
    art.forEach(function (row) {
      var r = (row + '................').slice(0, 16);
      var planes = [0, 0, 0, 0], mask = 0;
      for (var x = 0; x < 16; x++) {
        var c = cmap[r[x]] || 0;
        if (c) {
          mask |= (0x8000 >> x);
          for (var pl = 0; pl < 4; pl++)
            if (c & (1 << pl)) planes[pl] |= (0x8000 >> x);
        }
      }
      bobMask.push(mask);
      planes.forEach(function (w) { bobData.push(w); });
    });
    function hexw(v) { return '$' + ('0000' + v.toString(16).toUpperCase()).slice(-4); }
    var L = [];
    function a(s) { L.push(s); }
    function rectC(x, y, w, h, c) {
      a('        move.w #' + x + ',bl_x');
      a('        move.w #' + y + ',bl_y');
      a('        move.w #' + w + ',bl_w');
      a('        move.w #' + h + ',bl_h');
      a('        move.w #' + c + ',bl_col');
      a('        jsr blit_rect');
    }
    function txt(label, x, y, c) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + x + ',d1');
      a('        move.w #' + y + ',d2');
      a('        moveq #' + c + ',d3');
      a('        jsr print_at');
    }
    a('game_start:');
    a('        move.w #0,timer_on');     /* uzemanyag az ido */
    a('        jsr re_setup');
    a('re_loop: jsr wait_vbl');
    a('        jsr read_input');
    a('        move.w d0,re_in');
    a('        andi.w #32,d0');
    a('        bne re_quit');
    a('        addq.w #1,re_frame');
    /* repulo mozgasa */
    a('        move.w re_in,d0');
    a('        andi.w #1,d0');
    a('        beq re_mv1');
    a('        cmpi.w #20,re_py');
    a('        ble re_mv1');
    a('        subq.w #3,re_py');
    a('re_mv1: move.w re_in,d0');
    a('        andi.w #2,d0');
    a('        beq re_mv2');
    a('        cmpi.w #196,re_py');
    a('        bge re_mv2');
    a('        addq.w #3,re_py');
    a('re_mv2: move.w re_in,d0');
    a('        andi.w #4,d0');
    a('        beq re_mv3');
    a('        cmpi.w #2,re_px');
    a('        ble re_mv3');
    a('        subq.w #2,re_px');
    a('re_mv3: move.w re_in,d0');
    a('        andi.w #8,d0');
    a('        beq re_firechk');
    a('        cmpi.w #18,re_px');
    a('        bge re_firechk');
    a('        addq.w #2,re_px');
    /* loves */
    a('re_firechk: tst.w re_fcool');
    a('        beq re_fire2');
    a('        subq.w #1,re_fcool');
    a('        bra re_bombchk');
    a('re_fire2: move.w re_in,d0');
    a('        andi.w #16,d0');
    a('        beq re_bombchk');
    a('        move.w #0,re_i');
    a('re_fsl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_bx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bge re_fsnext');
    a('        move.w re_px,d1');
    a('        addq.w #2,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea re_by,a0');
    a('        move.w re_py,d1');
    a('        lsr.w #3,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        move.w #9,re_fcool');
    a('        move.w #1500,d0');
    a('        moveq #1,d1');
    a('        jsr beep');
    a('        bra re_bombchk');
    a('re_fsnext: addq.w #1,re_i');
    a('        cmpi.w #4,re_i');
    a('        blt re_fsl');
    /* bombazas RETURN-nel (elre) */
    a('re_bombchk: move.w re_in,d0');
    a('        andi.w #64,d0');
    a('        beq re_tick');
    a('        move.w re_prev,d0');
    a('        andi.w #64,d0');
    a('        bne re_tick');
    if (bombsOn) {
      a('        tst.w re_bombs');
      a('        beq re_tick');
      a('        move.w #0,re_i');
      a('re_msl: move.w re_i,d0');
      a('        lsl.w #1,d0');
      a('        lea re_mx,a0');
      a('        tst.w (a0,d0.w)');
      a('        bge re_msnext');
      a('        move.w re_px,d1');
      a('        addq.w #1,d1');
      a('        move.w d1,(a0,d0.w)');
      a('        lea re_my,a0');
      a('        move.w re_py,d1');
      a('        lsr.w #3,d1');
      a('        addq.w #2,d1');
      a('        move.w d1,(a0,d0.w)');
      a('        subq.w #1,re_bombs');
      a('        move.w #400,d0');
      a('        moveq #2,d1');
      a('        jsr beep');
      a('        bra re_tick');
      a('re_msnext: addq.w #1,re_i');
      a('        cmpi.w #2,re_i');
      a('        blt re_msl');
    }
    /* vilag-lepes minden 2. keretben */
    a('re_tick:');
    a('        move.w re_in,re_prev');
    a('        move.w re_frame,d0');
    a('        andi.w #1,d0');
    a('        bne re_draw');
    a('        addq.w #2,re_scroll');
    a('        addq.w #3,re_dist');
    a('        addi.l #1,score');
    a('        cmpi.w #' + goal + ',re_dist');
    a('        bge re_win');
    if (fuelOn) {
      a('        addq.w #1,re_fuelt');
      a('        cmpi.w #25,re_fuelt');
      a('        blt re_enemies');
      a('        move.w #0,re_fuelt');
      a('        subq.w #1,re_fuel');
      a('        cmpi.w #20,re_fuel');
      a('        bne re_fuelchk');
      a('        move.w #220,d0');       /* alacsony uzemanyag jelzes */
      a('        moveq #4,d1');
      a('        jsr beep');
      a('re_fuelchk: tst.w re_fuel');
      a('        bgt re_enemies');
      a('        bra re_crash');         /* kifogyott */
    }
    /* ellensegek */
    a('re_enemies: subq.w #1,re_spawn');
    a('        bgt re_emove');
    a('        move.w #' + spawnEvery + ',re_spawn');
    a('        jsr re_spawn_enemy');
    a('re_emove: move.w #0,re_i');
    a('re_eml: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq re_emnext');
    a('        lea re_ex,a0');
    a('        subq.w #1,(a0,d0.w)');
    a('        cmpi.w #0,(a0,d0.w)');
    a('        bge re_em1');
    a('        lea re_etype,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        bra re_emnext');
    a('re_em1: move.w #6,d0');           /* hullamzo mozgas + loves */
    a('        jsr random');
    a('        tst.w d0');
    a('        bne re_em2');
    a('        move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_ey,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w re_frame,d2');
    a('        andi.w #16,d2');
    a('        beq re_emup');
    a('        addq.w #1,d1');
    a('        bra re_emset');
    a('re_emup: subq.w #1,d1');
    a('re_emset: cmpi.w #3,d1');
    a('        bge re_emset2');
    a('        moveq #3,d1');
    a('re_emset2: cmpi.w #26,d1');
    a('        ble re_emset3');
    a('        move.w #26,d1');
    a('re_emset3: move.w d1,(a0,d0.w)');
    a('re_em2: move.w #90,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        bne re_emnext');
    a('        jsr re_enemy_shoot');
    a('re_emnext: addq.w #1,re_i');
    a('        cmpi.w #6,re_i');
    a('        blt re_eml');
    /* sajat lovedekek */
    a('        move.w #0,re_i');
    a('re_bml: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_bx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi re_bmnext');
    a('        addq.w #2,(a0,d0.w)');
    a('        cmpi.w #40,(a0,d0.w)');
    a('        blt re_bmhit');
    a('        move.w #-1,(a0,d0.w)');
    a('        bra re_bmnext');
    a('re_bmhit: jsr re_bullet_hit');
    a('re_bmnext: addq.w #1,re_i');
    a('        cmpi.w #4,re_i');
    a('        blt re_bml');
    /* ellenseg lovedekek */
    a('        move.w #0,re_i');
    a('re_ebl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_ebx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi re_ebnext');
    a('        subq.w #2,(a0,d0.w)');
    a('        tst.w (a0,d0.w)');
    a('        bge re_ebhit');
    a('        move.w #-1,(a0,d0.w)');
    a('        bra re_ebnext');
    a('re_ebhit: jsr re_ebullet_hit');
    a('        tst.w d0');
    a('        bne re_crash');
    a('re_ebnext: addq.w #1,re_i');
    a('        cmpi.w #4,re_i');
    a('        blt re_ebl');
    /* bombak */
    a('        move.w #0,re_i');
    a('re_mml: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_mx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi re_mmnext');
    a('        addq.w #1,(a0,d0.w)');
    a('        lea re_my,a0');
    a('        addq.w #1,(a0,d0.w)');
    a('        cmpi.w #29,(a0,d0.w)');
    a('        blt re_mmnext');
    a('        jsr re_bomb_boom');
    a('re_mmnext: addq.w #1,re_i');
    a('        cmpi.w #2,re_i');
    a('        blt re_mml');
    /* foldi celok + uzemanyag-csomag mozgas */
    a('        move.w #0,re_i');
    a('re_tgl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_tx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi re_tgnext');
    a('        subq.w #1,(a0,d0.w)');
    a('re_tgnext: addq.w #1,re_i');
    a('        cmpi.w #3,re_i');
    a('        blt re_tgl');
    a('        subq.w #1,re_tspawn');
    a('        bgt re_fuelmove');
    a('        move.w #220,re_tspawn');
    a('        jsr re_spawn_target');
    a('re_fuelmove: tst.w re_fx');
    a('        bmi re_fuelspawn');
    a('        subq.w #1,re_fx');
    a('        tst.w re_fx');
    a('        bge re_coll');
    a('        move.w #-1,re_fx');
    a('        bra re_coll');
    a('re_fuelspawn: subq.w #1,re_fspawn');
    a('        bgt re_coll');
    a('        move.w #400,re_fspawn');
    if (fuelOn) {
      a('        move.w #38,re_fx');
      a('        move.w #16,d0');
      a('        jsr random');
      a('        addq.w #5,d0');
      a('        move.w d0,re_fy');
    }
    /* utkozes ellenseggel / uzemanyag felvetele */
    a('re_coll: tst.w re_invuln');
    a('        beq re_coll2');
    a('        subq.w #1,re_invuln');
    a('re_coll2: move.w re_py,d0');
    a('        lsr.w #3,d0');
    a('        move.w d0,re_prow');
    a('        tst.w re_fx');
    a('        bmi re_coll3');
    a('        move.w re_fx,d0');
    a('        cmp.w re_px,d0');
    a('        blt re_coll3');
    a('        move.w re_px,d0');
    a('        addq.w #2,d0');
    a('        cmp.w re_fx,d0');
    a('        blt re_coll3');
    a('        move.w re_fy,d0');
    a('        cmp.w re_prow,d0');
    a('        blt re_coll3');
    a('        move.w re_prow,d0');
    a('        addq.w #2,d0');
    a('        cmp.w re_fy,d0');
    a('        blt re_coll3');
    a('        move.w #-1,re_fx');       /* uzemanyag felveve */
    a('        addi.w #40,re_fuel');
    a('        addi.l #50,score');
    a('        jsr sfx_hit');
    a('re_coll3: tst.w re_invuln');
    a('        bne re_draw');
    a('        move.w #0,re_i');
    a('re_cl:  move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq re_cnext');
    a('        lea re_ex,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w re_px,d1');
    a('        blt re_cnext');
    a('        move.w re_px,d1');
    a('        addq.w #2,d1');
    a('        lea re_ex,a0');
    a('        move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        cmp.w (a0,d0.w),d1');
    a('        blt re_cnext');
    a('        lea re_ey,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w re_prow,d1');
    a('        blt re_cnext');
    a('        move.w re_prow,d1');
    a('        addq.w #2,d1');
    a('        lea re_ey,a0');
    a('        cmp.w (a0,d0.w),d1');
    a('        blt re_cnext');
    a('        bra re_crash');
    a('re_cnext: addq.w #1,re_i');
    a('        cmpi.w #6,re_i');
    a('        blt re_cl');
    a('re_draw: jsr re_render');
    a('        bra re_loop');
    a('re_crash: subq.w #1,lives');
    a('        jsr sfx_noise');
    a('        tst.w lives');
    a('        beq re_lose');
    a('        move.w #100,re_py');
    a('        move.w #6,re_px');
    a('        move.w #80,re_invuln');
    if (fuelOn) {
      a('        cmpi.w #40,re_fuel');
      a('        bge re_crash2');
      a('        move.w #40,re_fuel');
      a('re_crash2:');
    }
    a('        bra re_draw');
    a('re_win: addi.l #500,score');
    a('        moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #1,d0');
    a('        rts');
    a('re_lose: moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #0,d0');
    a('        rts');
    a('re_quit: moveq #0,d0');
    a('        jsr scroll_set');
    a('        moveq #2,d0');
    a('        rts');
    /* lovedek talalat (re_i) */
    a('re_bullet_hit: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_bx,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        lea re_by,a0');
    a('        move.w (a0,d0.w),re_cy');
    a('        move.w #0,re_j');
    a('re_bhl: move.w re_j,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq re_bhnext');
    a('        lea re_ey,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w re_cy,d1');
    a('        bne re_bhnext');
    a('        lea re_ex,a0');
    a('        move.w (a0,d0.w),d1');
    a('        sub.w re_cx,d1');
    a('        tst.w d1');
    a('        bge re_bh1');
    a('        neg.w d1');
    a('re_bh1: cmpi.w #2,d1');
    a('        bgt re_bhnext');
    a('        move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_bx,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('        move.w re_j,d0');
    a('        lsl.w #1,d0');
    a('        lea re_ehp,a0');
    a('        subq.w #1,(a0,d0.w)');
    a('        tst.w (a0,d0.w)');
    a('        bgt re_bhhurt');
    a('        lea re_etype,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        addi.l #100,score');
    a('        bra sfx_hit');
    a('re_bhhurt: addi.l #20,score');
    a('        bra sfx_hit');
    a('re_bhnext: addq.w #1,re_j');
    a('        cmpi.w #6,re_j');
    a('        blt re_bhl');
    a('        rts');
    /* ellenseg lovedeke talalt? d0=1 igen */
    a('re_ebullet_hit: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_ebx,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        lea re_eby,a0');
    a('        move.w (a0,d0.w),re_cy');
    a('        tst.w re_invuln');
    a('        bne re_ebno');
    a('        move.w re_cx,d0');
    a('        cmp.w re_px,d0');
    a('        blt re_ebno');
    a('        move.w re_px,d0');
    a('        addq.w #2,d0');
    a('        cmp.w re_cx,d0');
    a('        blt re_ebno');
    a('        move.w re_py,d0');
    a('        lsr.w #3,d0');
    a('        cmp.w re_cy,d0');
    a('        bgt re_ebno');
    a('        addq.w #2,d0');
    a('        cmp.w re_cy,d0');
    a('        blt re_ebno');
    a('        moveq #1,d0');
    a('        rts');
    a('re_ebno: moveq #0,d0');
    a('        rts');
    a('re_enemy_shoot: move.w #0,re_j');
    a('re_esl: move.w re_j,d0');
    a('        lsl.w #1,d0');
    a('        lea re_ebx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bge re_esnext');
    a('        move.w re_i,d1');
    a('        lsl.w #1,d1');
    a('        lea re_ex,a0');
    a('        move.w (a0,d1.w),d2');
    a('        subq.w #1,d2');
    a('        lea re_ebx,a0');
    a('        move.w d2,(a0,d0.w)');
    a('        lea re_ey,a0');
    a('        move.w (a0,d1.w),d2');
    a('        lea re_eby,a0');
    a('        move.w d2,(a0,d0.w)');
    a('        rts');
    a('re_esnext: addq.w #1,re_j');
    a('        cmpi.w #4,re_j');
    a('        blt re_esl');
    a('        rts');
    /* bomba foldet ert (re_i) */
    a('re_bomb_boom: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_mx,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        move.w #-1,(a0,d0.w)');
    a('        jsr sfx_noise');
    a('        move.w #0,re_j');
    a('re_bbl: move.w re_j,d0');
    a('        lsl.w #1,d0');
    a('        lea re_tx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi re_bbnext');
    a('        move.w (a0,d0.w),d1');
    a('        sub.w re_cx,d1');
    a('        tst.w d1');
    a('        bge re_bb1');
    a('        neg.w d1');
    a('re_bb1: cmpi.w #2,d1');
    a('        bgt re_bbnext');
    a('        move.w #-1,(a0,d0.w)');
    a('        addi.l #200,score');
    a('        bra sfx_win');
    a('re_bbnext: addq.w #1,re_j');
    a('        cmpi.w #3,re_j');
    a('        blt re_bbl');
    a('        rts');
    a('re_spawn_enemy: move.w #0,re_i');
    a('        move.w #0,re_cnt');
    a('re_sel: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq re_senext');
    a('        addq.w #1,re_cnt');
    a('re_senext: addq.w #1,re_i');
    a('        cmpi.w #6,re_i');
    a('        blt re_sel');
    a('        cmpi.w #' + maxEnemies + ',re_cnt');
    a('        bge re_sedone');
    a('        move.w #0,re_i');
    a('re_sel2: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq re_sefree');
    a('        addq.w #1,re_i');
    a('        cmpi.w #6,re_i');
    a('        blt re_sel2');
    a('        rts');
    a('re_sefree: lea re_ex,a0');
    a('        move.w #39,(a0,d0.w)');
    a('        move.w #20,d0');
    a('        jsr random');
    a('        addq.w #4,d0');
    a('        move.w re_i,d1');
    a('        lsl.w #1,d1');
    a('        lea re_ey,a0');
    a('        move.w d0,(a0,d1.w)');
    a('        move.w #4,d0');
    a('        jsr random');
    a('        move.w re_i,d1');
    a('        lsl.w #1,d1');
    a('        lea re_etype,a0');
    a('        move.w #1,(a0,d1.w)');
    a('        lea re_ehp,a0');
    a('        move.w #1,(a0,d1.w)');
    a('        tst.w d0');
    a('        bne re_sedone');
    a('        lea re_etype,a0');        /* bombazo: 2 eletero */
    a('        move.w #2,(a0,d1.w)');
    a('        lea re_ehp,a0');
    a('        move.w #2,(a0,d1.w)');
    a('re_sedone: rts');
    a('re_spawn_target: move.w #0,re_i');
    a('re_stl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_tx,a0');
    a('        tst.w (a0,d0.w)');
    a('        bmi re_stfree');
    a('        addq.w #1,re_i');
    a('        cmpi.w #3,re_i');
    a('        blt re_stl');
    a('        rts');
    a('re_stfree: move.w #38,(a0,d0.w)');
    a('        rts');
    /* ---------- rajzolas ---------- */
    a('re_render:');
    rectC(0, 16, 20, 184, 6);            /* eg */
    rectC(0, 200, 20, 32, 10);           /* tenger/terep alap */
    /* dombok gorgetve */
    a('        move.w #0,re_seg');
    a('re_hilll: move.w re_scroll,d0');
    a('        lsr.w #4,d0');
    a('        add.w re_seg,d0');
    a('        andi.w #15,d0');
    a('        lsl.w #1,d0');
    a('        lea re_hills,a0');
    a('        move.w (a0,d0.w),re_hh');
    a('        move.w re_seg,d0');
    a('        lsl.w #2,d0');
    a('        move.w d0,bl_x');
    a('        move.w #240,d0');
    a('        sub.w re_hh,d0');
    a('        move.w d0,bl_y');
    a('        move.w #2,bl_w');
    a('        move.w re_hh,bl_h');
    a('        move.w #5,bl_col');
    a('        jsr blit_rect');
    a('        addq.w #1,re_seg');
    a('        cmpi.w #10,re_seg');
    a('        blt re_hilll');
    rectC(0, 232, 20, 8, 13);            /* foldcsik */
    /* felhok */
    a('        move.w #0,re_i');
    a('re_cloudl: move.w re_i,d0');
    a('        mulu #9,d0');
    a('        move.w re_scroll,d1');
    a('        lsr.w #5,d1');
    a('        sub.w d1,d0');
    a('        andi.w #31,d0');
    a('        move.w d0,re_cx');
    a('        move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        addq.w #3,d0');
    a('        move.w d0,re_cy');
    a('        move.b #126,d0');
    a('        move.w re_cx,d1');
    a('        move.w re_cy,d2');
    a('        moveq #14,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    a('        move.b #126,d0');
    a('        move.w re_cx,d1');
    a('        addq.w #1,d1');
    a('        move.w re_cy,d2');
    a('        moveq #14,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    a('        addq.w #1,re_i');
    a('        cmpi.w #5,re_i');
    a('        blt re_cloudl');
    /* foldi celok */
    a('        move.w #0,re_i');
    a('re_tdl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_tx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        tst.w d1');
    a('        bmi re_tdnext');
    a('        move.b #84,d0');
    a('        move.w #29,d2');
    a('        moveq #4,d3');
    a('        moveq #13,d4');
    a('        jsr put_char');
    a('re_tdnext: addq.w #1,re_i');
    a('        cmpi.w #3,re_i');
    a('        blt re_tdl');
    /* uzemanyag-csomag */
    a('        tst.w re_fx');
    a('        bmi re_edraw');
    a('        move.b #70,d0');
    a('        move.w re_fx,d1');
    a('        move.w re_fy,d2');
    a('        moveq #7,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    /* ellensegek */
    a('re_edraw: move.w #0,re_i');
    a('re_edl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        move.w (a0,d0.w),re_ct');
    a('        tst.w re_ct');
    a('        beq re_ednext');
    a('        lea re_ex,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        lea re_ey,a0');
    a('        move.w (a0,d0.w),re_cy');
    a('        move.b #60,d0');          /* < ellenseg repulo */
    a('        cmpi.w #2,re_ct');
    a('        bne re_ed1');
    a('        move.b #66,d0');          /* B bombazo */
    a('re_ed1: move.w re_cx,d1');
    a('        move.w re_cy,d2');
    a('        moveq #4,d3');
    a('        cmpi.w #2,re_ct');
    a('        bne re_ed2');
    a('        moveq #9,d3');
    a('re_ed2: moveq #6,d4');
    a('        jsr put_char');
    a('        move.b #45,d0');          /* szarny */
    a('        move.w re_cx,d1');
    a('        addq.w #1,d1');
    a('        move.w re_cy,d2');
    a('        moveq #4,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    a('re_ednext: addq.w #1,re_i');
    a('        cmpi.w #6,re_i');
    a('        blt re_edl');
    /* lovedekek, bombak */
    a('        move.w #0,re_i');
    a('re_bdl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_bx,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        tst.w re_cx');
    a('        bmi re_bdnext');
    a('        lea re_by,a0');
    a('        move.w (a0,d0.w),re_cy');
    a('        move.b #45,d0');
    a('        move.w re_cx,d1');
    a('        move.w re_cy,d2');
    a('        moveq #7,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    a('re_bdnext: addq.w #1,re_i');
    a('        cmpi.w #4,re_i');
    a('        blt re_bdl');
    a('        move.w #0,re_i');
    a('re_ebdl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_ebx,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        tst.w re_cx');
    a('        bmi re_ebdnext');
    a('        lea re_eby,a0');
    a('        move.w (a0,d0.w),re_cy');
    a('        move.b #42,d0');
    a('        move.w re_cx,d1');
    a('        move.w re_cy,d2');
    a('        moveq #4,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    a('re_ebdnext: addq.w #1,re_i');
    a('        cmpi.w #4,re_i');
    a('        blt re_ebdl');
    a('        move.w #0,re_i');
    a('re_mdl: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_mx,a0');
    a('        move.w (a0,d0.w),re_cx');
    a('        tst.w re_cx');
    a('        bmi re_mdnext');
    a('        lea re_my,a0');
    a('        move.w (a0,d0.w),re_cy');
    a('        move.b #79,d0');
    a('        move.w re_cx,d1');
    a('        move.w re_cy,d2');
    a('        moveq #8,d3');
    a('        moveq #6,d4');
    a('        jsr put_char');
    a('re_mdnext: addq.w #1,re_i');
    a('        cmpi.w #2,re_i');
    a('        blt re_mdl');
    /* sajat repulo BOB-bal (villog sebzes utan) */
    a('        tst.w re_invuln');
    a('        beq re_plane');
    a('        move.w re_frame,d0');
    a('        andi.w #4,d0');
    a('        bne re_hud');
    a('re_plane: move.w re_px,bob_x');
    a('        move.w re_py,bob_y');
    a('        move.w #16,bob_h');
    a('        lea re_plane_data,a0');
    a('        move.l a0,bob_src');
    a('        lea re_plane_mask,a0');
    a('        move.l a0,bob_mask');
    a('        jsr blit_bob');
    /* finom scroll + HUD */
    a('re_hud: move.w re_scroll,d0');
    a('        andi.w #15,d0');
    a('        jsr scroll_set');
    a('        move.w re_frame,d0');
    a('        andi.w #7,d0');
    a('        bne re_huddone');
    rectC(0, 0, 20, 16, 0);
    a('        jsr hud_draw');
    rectC(0, 240, 20, 16, 0);
    if (fuelOn) {
      txt('re_s_fuel', 1, 30, 2);
      a('        move.w re_fuel,d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    if (bombsOn) {
      txt('re_s_bombs', 16, 30, 2);
      a('        move.w re_bombs,d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    txt('re_s_dist', 26, 30, 2);
    a('        move.w re_dist,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    txt('re_s_hint', 1, 31, 1);
    a('re_huddone: rts');
    a('re_setup: move.w #6,re_px');
    a('        move.w #100,re_py');
    a('        move.w #' + fuelStart + ',re_fuel');
    a('        move.w #' + bombsStart + ',re_bombs');
    a('        move.w #0,re_dist');
    a('        move.w #0,re_frame');
    a('        move.w #0,re_scroll');
    a('        move.w #0,re_fcool');
    a('        move.w #0,re_invuln');
    a('        move.w #0,re_prev');
    a('        move.w #0,re_fuelt');
    a('        move.w #40,re_spawn');
    a('        move.w #120,re_tspawn');
    a('        move.w #200,re_fspawn');
    a('        move.w #-1,re_fx');
    a('        move.w #0,re_i');
    a('re_sul: move.w re_i,d0');
    a('        lsl.w #1,d0');
    a('        lea re_etype,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        lea re_bx,a0');
    a('        cmpi.w #4,re_i');
    a('        bge re_su1');
    a('        move.w #-1,(a0,d0.w)');
    a('        lea re_ebx,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('re_su1: cmpi.w #3,re_i');
    a('        bge re_su2');
    a('        lea re_tx,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('re_su2: cmpi.w #2,re_i');
    a('        bge re_su3');
    a('        lea re_mx,a0');
    a('        move.w #-1,(a0,d0.w)');
    a('re_su3: addq.w #1,re_i');
    a('        cmpi.w #6,re_i');
    a('        blt re_sul');
    a('        rts');
    a('re_s_fuel: dc.b "UZEMANYAG ",0');
    a('re_s_bombs: dc.b "BOMBA ",0');
    a('re_s_dist: dc.b "TAV ",0');
    a('re_s_hint: dc.b "QAOP MOZGAS, SPACE LO, RETURN BOMBA",0');
    a('re_s_cloud: dc.b "~~",0');
    a('        even');
    a('re_hills: dc.w 12,20,28,36,28,20,12,8,16,24,32,24,16,10,18,26');
    a('        even');
    a('re_plane_data:');
    for (var bi = 0; bi < bobData.length; bi += 8)
      a('        dc.w ' + bobData.slice(bi, bi + 8).map(hexw).join(','));
    a('        even');
    a('re_plane_mask:');
    for (var mi = 0; mi < bobMask.length; mi += 8)
      a('        dc.w ' + bobMask.slice(mi, mi + 8).map(hexw).join(','));
    ['px','py','fuel','bombs','dist','frame','scroll','fcool','invuln',
     'prev','fuelt','spawn','tspawn','fspawn','fx','fy','in','i',
     'j','cx','cy','ct','cnt','seg','hh','prow']
      .forEach(function (v) { a('re_' + v + ': dc.w 0'); });
    a('re_ex: ds.w 6');
    a('re_ey: ds.w 6');
    a('re_etype: ds.w 6');
    a('re_ehp: ds.w 6');
    a('re_bx: ds.w 4');
    a('re_by: ds.w 4');
    a('re_ebx: ds.w 4');
    a('re_eby: ds.w 4');
    a('re_mx: ds.w 2');
    a('re_my: ds.w 2');
    a('re_tx: ds.w 3');
    return buildGame(P, 'Oldalnezeti repulos terepgorgetessel',
      ['QAOP = MOZGAS, SPACE = LOVES',
       'RETURN = BOMBA A FOLDI CELOKRA',
       'CEL: ' + goal + ' METER, FIGYELD AZ UZEMANYAGOT!'],
      L);
  }

  function tplDungeon(p) {
    var P = params(p, 'KAZAMATA');
    var o = optObj(p, ['monsters', 'treasure', 'levels']);
    var monBase = optNum(o.monsters, 2 + P.difficulty, 1, 6);
    var treCount = optNum(o.treasure, 3, 1, 6);
    var goalLevel = optNum(o.levels, 3, 2, 9);
    /* 36x24 terkep: szobak, zart ajto (D) mogott a lepcso (>) */
    var W = 36, H = 24, ox = 2, oy = 3;
    var g = [], x, y;
    for (y = 0; y < H; y++) { g.push([]); for (x = 0; x < W; x++) g[y].push(' '); }
    function set(cx, cy, c) { g[cy][cx] = c; }
    function hwall(x1, x2, cy, gaps) {
      for (var i = x1; i <= x2; i++) if (!gaps || gaps.indexOf(i) < 0) set(i, cy, '#');
    }
    function vwall(cx, y1, y2, gaps) {
      for (var i = y1; i <= y2; i++) if (!gaps || gaps.indexOf(i) < 0) set(cx, i, '#');
    }
    hwall(0, W - 1, 0); hwall(0, W - 1, H - 1);
    vwall(0, 0, H - 1); vwall(W - 1, 0, H - 1);
    vwall(12, 1, 11, [6]);            /* felso szobak */
    vwall(24, 1, 11, [3]);
    hwall(1, 34, 12, [6, 29]);        /* kozepso folyoso-fal */
    vwall(18, 13, 22, [17]);          /* also szobak */
    vwall(24, 13, 22, [15]);          /* kincskamra fala */
    hwall(25, 34, 18); set(29, 18, 'D'); /* zart ajto a lepcsohoz */
    [[5,4],[6,4],[16,7],[17,7],[29,7],[30,7],[8,16],[9,16],[13,20],[14,20],[27,14],[28,14]]
      .forEach(function (b) { set(b[0], b[1], '#'); });
    set(2, 2, '@'); set(20, 2, 'K'); set(33, 21, '>');
    set(10, 10, '+'); set(27, 9, '+');
    var trePos = [[32,2],[3,10],[20,8],[5,21],[21,15],[32,21]];
    trePos.forEach(function (t) { set(t[0], t[1], '$'); });
    var monPos = [[16,3],[30,5],[9,8],[6,15],[15,21],[30,16]];
    monPos.forEach(function (m) { set(m[0], m[1], 'M'); });
    var rows = g.map(function (r) { return r.join(''); });
    var player = findChars(rows, '@')[0];
    var monsters = findChars(rows, 'M');
    var treasures = findChars(rows, '$');
    rows = rows.map(function (r) { return r.replace('@', ' ').replace(/M/g, ' '); });
    treasures.forEach(function (t, i) {
      if (i >= treCount) {
        var r = rows[t[1]].split(''); r[t[0]] = ' '; rows[t[1]] = r.join('');
      }
    });
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    a('game_start:');
    a('        move.w #1,dg_level');
    a('        move.w #10,dg_hp');
    a('        move.w #0,dg_over');
    a('        jsr dg_setup');
    a('dg_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne dg_lose');
    a('        jsr hud_draw');
    a('        tst.w dg_st_dirty');
    a('        beq dg_st_skip');
    a('        move.w #0,dg_st_dirty');
    a('        jsr dg_status');
    a('dg_st_skip:');
    a('        jsr read_input');
    a('        move.w d0,dg_in');
    a('        andi.w #32,d0');
    a('        bne dg_quit');
    a('        tst.w dg_inv');
    a('        beq dg_ni');
    a('        subq.w #1,dg_inv');
    a('dg_ni:  tst.w dg_cool');
    a('        beq dg_nc');
    a('        subq.w #1,dg_cool');
    a('dg_nc:  move.w dg_in,d0');
    a('        andi.w #16,d0');
    a('        beq dg_move_tick');
    a('        tst.w dg_cool');
    a('        bne dg_move_tick');
    a('        jsr dg_attack');
    a('        move.w #10,dg_cool');
    a('dg_move_tick:');
    a('        addq.w #1,dg_t');
    a('        move.w dg_t,d0');
    a('        cmp.w dg_pace,d0');
    a('        blt dg_mon_tick');
    a('        move.w #0,dg_t');
    a('        jsr dg_player_step');
    a('        cmpi.w #1,dg_over');
    a('        beq dg_win');
    a('        cmpi.w #2,dg_over');
    a('        beq dg_lose');
    a('dg_mon_tick:');
    a('        addq.w #1,dg_mt');
    a('        move.w dg_mt,d0');
    a('        cmp.w dg_mpace,d0');
    a('        blt dg_loop');
    a('        move.w #0,dg_mt');
    a('        move.w #0,dg_i');
    a('dg_ml:  move.w dg_i,d0');
    a('        cmp.w dg_mn,d0');
    a('        bge dg_loop');
    a('        jsr dg_mon_step');
    a('        jsr dg_contact');
    a('        cmpi.w #2,dg_over');
    a('        beq dg_lose');
    a('        addq.w #1,dg_i');
    a('        bra dg_ml');
    a('dg_win: moveq #1,d0');
    a('        rts');
    a('dg_lose: moveq #0,d0');
    a('        rts');
    a('dg_quit: moveq #2,d0');
    a('        rts');
    /* --- jatekos lepes --- */
    a('dg_player_step:');
    a('        move.w #0,dg_dx');
    a('        move.w #0,dg_dy');
    a('        move.w dg_in,d0');
    a('        andi.w #1,d0');
    a('        beq dg_p1');
    a('        move.w #-1,dg_dy');
    a('        bra dg_pdir');
    a('dg_p1:  move.w dg_in,d0');
    a('        andi.w #2,d0');
    a('        beq dg_p2');
    a('        move.w #1,dg_dy');
    a('        bra dg_pdir');
    a('dg_p2:  move.w dg_in,d0');
    a('        andi.w #4,d0');
    a('        beq dg_p3');
    a('        move.w #-1,dg_dx');
    a('        bra dg_pdir');
    a('dg_p3:  move.w dg_in,d0');
    a('        andi.w #8,d0');
    a('        beq dg_pdone');
    a('        move.w #1,dg_dx');
    a('dg_pdir: move.w dg_dx,dg_fx');
    a('        move.w dg_dy,dg_fy');
    a('        move.w dg_px,d0');
    a('        add.w dg_dx,d0');
    a('        move.w d0,dg_nx');
    a('        move.w dg_py,d0');
    a('        add.w dg_dy,d0');
    a('        move.w d0,dg_ny');
    a('        move.w dg_nx,d0');
    a('        move.w dg_ny,d1');
    a('        jsr map_get');
    a('        move.w d0,dg_ch');
    a('        cmpi.b #35,d0');           /* # fal */
    a('        beq dg_pdone');
    a('        cmpi.b #68,d0');           /* D zart ajto */
    a('        bne dg_pgo');
    a('        tst.w dg_key');
    a('        bne dg_open');
    a('        move.w #3,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_bad');
    a('        rts');
    a('dg_open: move.w #0,dg_key');
    a('        move.w #1,dg_st_dirty');
    a('        move.w dg_nx,d0');
    a('        move.w dg_ny,d1');
    a('        move.b #32,d2');
    a('        jsr map_set');
    a('        addi.l #25,score');
    a('        move.w #4,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_hit');
    a('        rts');
    a('dg_pgo: move.w dg_px,d0');
    a('        move.w dg_py,d1');
    a('        jsr cell_draw');
    a('        move.w dg_nx,dg_px');
    a('        move.w dg_ny,dg_py');
    a('        jsr dg_draw_player');
    a('        cmpi.w #75,dg_ch');        /* K kulcs */
    a('        bne dg_pk1');
    a('        move.w #1,dg_key');
    a('        move.w #1,dg_st_dirty');
    a('        jsr dg_clear_here');
    a('        move.w #2,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_hit');
    a('        bra dg_pcontact');
    a('dg_pk1: cmpi.w #36,dg_ch');        /* $ kincs */
    a('        bne dg_pk2');
    a('        addi.l #100,score');
    a('        addq.w #1,dg_got');
    a('        move.w #1,dg_st_dirty');
    a('        jsr dg_clear_here');
    a('        move.w #5,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_hit');
    a('        bra dg_pcontact');
    a('dg_pk2: cmpi.w #43,dg_ch');        /* + ital */
    a('        bne dg_pk3');
    a('        move.w dg_hp,d0');
    a('        addq.w #4,d0');
    a('        cmpi.w #10,d0');
    a('        ble dg_ph1');
    a('        move.w #10,d0');
    a('dg_ph1: move.w d0,dg_hp');
    a('        move.w #1,dg_st_dirty');
    a('        addi.l #10,score');
    a('        jsr dg_clear_here');
    a('        move.w #6,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_hit');
    a('        bra dg_pcontact');
    a('dg_pk3: cmpi.w #62,dg_ch');        /* > lepcso */
    a('        bne dg_pcontact');
    a('        addq.w #1,dg_level');
    a('        addi.l #100,score');
    a('        move.w dg_level,d0');
    a('        cmpi.w #' + goalLevel + ',d0');
    a('        blt dg_next');
    a('        addi.l #200,score');
    a('        move.w #1,dg_over');
    a('        rts');
    a('dg_next: move.w dg_hp,d0');
    a('        addq.w #2,d0');
    a('        cmpi.w #10,d0');
    a('        ble dg_ph2');
    a('        move.w #10,d0');
    a('dg_ph2: move.w d0,dg_hp');
    a('        jsr dg_setup');
    a('        move.w #7,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_win');
    a('        rts');
    a('dg_pcontact:');
    a('        move.w #0,dg_i');
    a('dg_pcl: move.w dg_i,d0');
    a('        cmp.w dg_mn,d0');
    a('        bge dg_pdone');
    a('        jsr dg_contact');
    a('        addq.w #1,dg_i');
    a('        bra dg_pcl');
    a('dg_pdone: rts');
    a('dg_clear_here:');
    a('        move.w dg_px,d0');
    a('        move.w dg_py,d1');
    a('        move.b #32,d2');
    a('        jsr map_set');
    a('        bra dg_draw_player');
    a('dg_draw_player:');
    a('        move.b #64,d0');
    a('        move.w dg_px,d1');
    a('        move.w dg_py,d2');
    a('        moveq #14,d3');
    a('        tst.w dg_inv');
    a('        beq dg_dp1');
    a('        moveq #2,d3');
    a('dg_dp1: moveq #0,d4');
    a('        bra put_char');
    /* --- kard: tuz, nezes iranyaba, aztan szomszedok --- */
    a('dg_attack:');
    a('        move.w dg_px,d0');
    a('        add.w dg_fx,d0');
    a('        move.w d0,dg_tx');
    a('        move.w dg_py,d0');
    a('        add.w dg_fy,d0');
    a('        move.w d0,dg_ty');
    a('        jsr dg_slash');
    a('        jsr dg_hit_at');
    a('        tst.w d0');
    a('        bne dg_adone');
    a('        move.w dg_px,dg_tx');
    a('        move.w dg_py,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,dg_ty');
    a('        jsr dg_hit_at');
    a('        tst.w d0');
    a('        bne dg_adone');
    a('        move.w dg_py,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,dg_ty');
    a('        jsr dg_hit_at');
    a('        tst.w d0');
    a('        bne dg_adone');
    a('        move.w dg_py,dg_ty');
    a('        move.w dg_px,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,dg_tx');
    a('        jsr dg_hit_at');
    a('        tst.w d0');
    a('        bne dg_adone');
    a('        move.w dg_px,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,dg_tx');
    a('        jsr dg_hit_at');
    a('        tst.w d0');
    a('        bne dg_adone');
    a('        move.w #1,dg_msg');
    a('        jsr dg_msg_draw');
    a('        move.w #300,d0');
    a('        moveq #2,d1');
    a('        jsr beep');
    a('dg_adone: rts');
    a('dg_slash:');
    a('        move.b #47,d0');           /* / */
    a('        move.w dg_tx,d1');
    a('        move.w dg_ty,d2');
    a('        moveq #7,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        move.w #3,d0');
    a('        jsr delay_frames');
    a('        move.w dg_tx,d0');
    a('        move.w dg_ty,d1');
    a('        jsr cell_draw');
    a('        jsr dg_draw_mons');
    a('        bra dg_draw_player');
    a('dg_hit_at:');                      /* dg_tx/dg_ty -> d0 1 talalat */
    a('        move.w #0,dg_i');
    a('dg_hl:  move.w dg_i,d0');
    a('        cmp.w dg_mn,d0');
    a('        bge dg_hno');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mhp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dg_hnext');
    a('        lea dg_mx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w dg_tx,d1');
    a('        bne dg_hnext');
    a('        lea dg_my,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w dg_ty,d1');
    a('        bne dg_hnext');
    a('        lea dg_mhp,a0');
    a('        move.w (a0,d0.w),d1');
    a('        subq.w #1,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        tst.w d1');
    a('        bne dg_hhurt');
    a('        addi.l #50,score');
    a('        move.w dg_tx,d0');
    a('        move.w dg_ty,d1');
    a('        jsr cell_draw');
    a('        move.w #8,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_hit');
    a('        moveq #1,d0');
    a('        rts');
    a('dg_hhurt: move.w #9,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_noise');
    a('        moveq #1,d0');
    a('        rts');
    a('dg_hnext: addq.w #1,dg_i');
    a('        bra dg_hl');
    a('dg_hno: moveq #0,d0');
    a('        rts');
    /* --- szornyek --- */
    a('dg_draw_mons:');
    a('        move.w #0,dg_i');
    a('dg_dml: move.w dg_i,d0');
    a('        cmp.w dg_mn,d0');
    a('        bge dg_dmd');
    a('        jsr dg_draw_mon');
    a('        addq.w #1,dg_i');
    a('        bra dg_dml');
    a('dg_dmd: rts');
    a('dg_draw_mon:');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mhp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dg_dmd2');
    a('        lea dg_mx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea dg_my,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.b #77,d0');           /* M */
    a('        moveq #4,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('dg_dmd2: rts');
    a('dg_contact:');                     /* dg_i szorny a jatekoson? */
    a('        tst.w dg_inv');
    a('        bne dg_cdone');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mhp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dg_cdone');
    a('        lea dg_mx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w dg_px,d1');
    a('        bne dg_cdone');
    a('        lea dg_my,a0');
    a('        move.w (a0,d0.w),d1');
    a('        cmp.w dg_py,d1');
    a('        bne dg_cdone');
    a('        move.w dg_hp,d0');
    a('        subq.w #2,d0');
    a('        move.w d0,dg_hp');
    a('        move.w #50,dg_inv');
    a('        move.w #1,dg_st_dirty');
    a('        move.w #10,dg_msg');
    a('        jsr dg_msg_draw');
    a('        jsr sfx_bad');
    a('        tst.w dg_hp');
    a('        bgt dg_cdone');
    a('        subq.w #1,lives');
    a('        tst.w lives');
    a('        bne dg_cresp');
    a('        move.w #2,dg_over');
    a('        rts');
    a('dg_cresp: move.w #10,dg_hp');
    a('        jsr dg_setup');
    a('        move.w #11,dg_msg');
    a('        jsr dg_msg_draw');
    a('dg_cdone: rts');
    a('dg_mon_step:');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mhp,a0');
    a('        tst.w (a0,d0.w)');
    a('        beq dg_mdone');
    a('        move.w #5,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        beq dg_mrand');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mx,a0');
    a('        move.w dg_px,d1');
    a('        sub.w (a0,d0.w),d1');
    a('        lea dg_my,a0');
    a('        move.w dg_py,d2');
    a('        sub.w (a0,d0.w),d2');
    a('        move.w d1,dg_mdx');
    a('        move.w d2,dg_mdy');
    a('        move.w d1,d3');
    a('        tst.w d3');
    a('        bpl dg_ma1');
    a('        neg.w d3');
    a('dg_ma1: move.w d2,d4');
    a('        tst.w d4');
    a('        bpl dg_ma2');
    a('        neg.w d4');
    a('dg_ma2: cmp.w d4,d3');
    a('        blt dg_mvert');
    a('        jsr dg_mtry_h');
    a('        tst.w d0');
    a('        bne dg_mdone');
    a('        jsr dg_mtry_v');
    a('        bra dg_mdone');
    a('dg_mvert: jsr dg_mtry_v');
    a('        tst.w d0');
    a('        bne dg_mdone');
    a('        jsr dg_mtry_h');
    a('        bra dg_mdone');
    a('dg_mrand: move.w #4,d0');
    a('        jsr random');
    a('        move.w #0,dg_mdx');
    a('        move.w #0,dg_mdy');
    a('        cmpi.w #0,d0');
    a('        bne dg_mr1');
    a('        move.w #-1,dg_mdy');
    a('dg_mr1: cmpi.w #1,d0');
    a('        bne dg_mr2');
    a('        move.w #1,dg_mdy');
    a('dg_mr2: cmpi.w #2,d0');
    a('        bne dg_mr3');
    a('        move.w #-1,dg_mdx');
    a('dg_mr3: cmpi.w #3,d0');
    a('        bne dg_mr4');
    a('        move.w #1,dg_mdx');
    a('dg_mr4: jsr dg_mmove');
    a('dg_mdone: rts');
    a('dg_mtry_h:');
    a('        tst.w dg_mdx');
    a('        beq dg_mno');
    a('        move.w dg_mdy,dg_sdy');
    a('        move.w #0,dg_mdy');
    a('        jsr dg_mmove');
    a('        move.w dg_sdy,dg_mdy');
    a('        rts');
    a('dg_mtry_v:');
    a('        tst.w dg_mdy');
    a('        beq dg_mno');
    a('        move.w dg_mdx,dg_sdx');
    a('        move.w #0,dg_mdx');
    a('        jsr dg_mmove');
    a('        move.w dg_sdx,dg_mdx');
    a('        rts');
    a('dg_mno: moveq #0,d0');
    a('        rts');
    a('dg_mmove:');                       /* dg_mdx/dg_mdy elo-jel irany */
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea dg_my,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.w d1,dg_nx');
    a('        move.w d2,dg_ny');
    a('        tst.w dg_mdx');
    a('        beq dg_mm1');
    a('        bpl dg_mmr');
    a('        subq.w #1,dg_nx');
    a('        bra dg_mm1');
    a('dg_mmr: addq.w #1,dg_nx');
    a('dg_mm1: tst.w dg_mdy');
    a('        beq dg_mm2');
    a('        bpl dg_mmd');
    a('        subq.w #1,dg_ny');
    a('        bra dg_mm2');
    a('dg_mmd: addq.w #1,dg_ny');
    a('dg_mm2: move.w dg_nx,d0');
    a('        move.w dg_ny,d1');
    a('        jsr map_get');
    a('        cmpi.b #35,d0');           /* fal, ajto, targy: nem lep ra */
    a('        beq dg_mno');
    a('        cmpi.b #68,d0');
    a('        beq dg_mno');
    a('        cmpi.b #62,d0');
    a('        beq dg_mno');
    a('        cmpi.b #75,d0');
    a('        beq dg_mno');
    a('        cmpi.b #36,d0');
    a('        beq dg_mno');
    a('        cmpi.b #43,d0');
    a('        beq dg_mno');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea dg_my,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.w d1,d0');
    a('        move.w d2,d1');
    a('        jsr cell_draw');
    a('        move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mx,a0');
    a('        move.w dg_nx,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea dg_my,a0');
    a('        move.w dg_ny,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        jsr dg_draw_mon');
    a('        jsr dg_draw_player');
    a('        moveq #1,d0');
    a('        rts');
    /* --- allapot sor / uzenet --- */
    a('dg_status:');
    a('        lea dg_sblank,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        lea dg_shp,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #5,d3');
    a('        jsr print_at');
    a('        move.w dg_hp,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea dg_slvl,a0');
    a('        move.w #9,d1');
    a('        moveq #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w dg_level,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea dg_sgoal,a0');
    a('        move.w #19,d1');
    a('        moveq #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        lea dg_skey,a0');
    a('        move.w #27,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        tst.w dg_key');
    a('        beq dg_sk0');
    a('        lea dg_syes,a0');
    a('        bra dg_sk1');
    a('dg_sk0: lea dg_sno,a0');
    a('dg_sk1: move.w #34,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        lea dg_stre,a0');
    a('        moveq #1,d1');
    a('        move.w #28,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        move.w dg_got,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        rts');
    a('dg_msg_draw:');
    a('        lea dg_sblank,a0');
    a('        moveq #1,d1');
    a('        move.w #29,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        cmpi.w #1,dg_msg');
    a('        bne dg_md2');
    a('        lea dg_m1,a0');
    a('        bra dg_mdp');
    a('dg_md2: cmpi.w #2,dg_msg');
    a('        bne dg_md3');
    a('        lea dg_m2,a0');
    a('        bra dg_mdp');
    a('dg_md3: cmpi.w #3,dg_msg');
    a('        bne dg_md4');
    a('        lea dg_m3,a0');
    a('        bra dg_mdp');
    a('dg_md4: cmpi.w #4,dg_msg');
    a('        bne dg_md5');
    a('        lea dg_m4,a0');
    a('        bra dg_mdp');
    a('dg_md5: cmpi.w #5,dg_msg');
    a('        bne dg_md6');
    a('        lea dg_m5,a0');
    a('        bra dg_mdp');
    a('dg_md6: cmpi.w #6,dg_msg');
    a('        bne dg_md7');
    a('        lea dg_m6,a0');
    a('        bra dg_mdp');
    a('dg_md7: cmpi.w #7,dg_msg');
    a('        bne dg_md8');
    a('        lea dg_m7,a0');
    a('        bra dg_mdp');
    a('dg_md8: cmpi.w #8,dg_msg');
    a('        bne dg_md9');
    a('        lea dg_m8,a0');
    a('        bra dg_mdp');
    a('dg_md9: cmpi.w #9,dg_msg');
    a('        bne dg_md10');
    a('        lea dg_m9,a0');
    a('        bra dg_mdp');
    a('dg_md10: cmpi.w #10,dg_msg');
    a('        bne dg_md11');
    a('        lea dg_m10,a0');
    a('        bra dg_mdp');
    a('dg_md11: lea dg_m11,a0');
    a('dg_mdp: move.w #29,d2');
    a('        moveq #2,d3');
    a('        bra print_center');
    /* --- szint beallitas --- */
    a('dg_setup:');
    a('        move.w #1,dg_st_dirty');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea dg_map,a0');
    a('        move.w #' + W + ',d0');
    a('        move.w #' + H + ',d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + (ox + player[0]) + ',dg_px');
    a('        move.w #' + (oy + player[1]) + ',dg_py');
    a('        move.w #1,dg_fx');
    a('        move.w #0,dg_fy');
    a('        move.w #0,dg_key');
    a('        move.w #0,dg_got');
    a('        move.w #0,dg_inv');
    a('        move.w #0,dg_cool');
    a('        move.w #0,dg_t');
    a('        move.w #0,dg_mt');
    a('        move.w #0,dg_msg');
    a('        move.w #' + monBase + ',d0');
    a('        add.w dg_level,d0');
    a('        subq.w #1,d0');
    a('        cmpi.w #6,d0');
    a('        ble dg_mn1');
    a('        move.w #6,d0');
    a('dg_mn1: move.w d0,dg_mn');
    a('        move.w #0,dg_i');
    a('dg_sul: move.w dg_i,d0');
    a('        cmpi.w #6,d0');
    a('        bge dg_sud');
    a('        lsl.w #1,d0');
    a('        lea dg_sx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea dg_mx,a0');
    a('        move.w d1,(a0,d0.w)');
    a('        lea dg_sy,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea dg_my,a0');
    a('        move.w d1,(a0,d0.w)');
    a('        move.w #0,d1');
    a('        move.w dg_i,d0');
    a('        cmp.w dg_mn,d0');
    a('        bge dg_suh');
    a('        move.w #1,d1');
    a('        cmpi.w #3,dg_level');
    a('        blt dg_suh');
    a('        move.w #2,d1');
    a('dg_suh: move.w dg_i,d0');
    a('        lsl.w #1,d0');
    a('        lea dg_mhp,a0');
    a('        move.w d1,(a0,d0.w)');
    a('        addq.w #1,dg_i');
    a('        bra dg_sul');
    a('dg_sud: jsr dg_draw_mons');
    a('        jsr dg_draw_player');
    a('        lea dg_help,a0');
    a('        move.w #30,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        move.w #12,dg_msg');
    a('        lea dg_m12,a0');
    a('        move.w #29,d2');
    a('        moveq #2,d3');
    a('        bra print_center');
    str('dg_sblank', '                                      ');
    str('dg_shp', 'HP ');
    str('dg_slvl', 'SZINT ');
    str('dg_sgoal', '/ ' + goalLevel);
    str('dg_skey', 'KULCS:');
    str('dg_syes', 'IGEN');
    str('dg_sno', 'NEM');
    str('dg_stre', 'KINCS ');
    str('dg_help', 'QAOP/NYIL MOZGAS, SPACE = KARD');
    str('dg_m1', 'A KARD A LEVEGOT HASITJA.');
    str('dg_m2', 'MEGVAN A KULCS! NYISD A D AJTOT.');
    str('dg_m3', 'ZART AJTO! ELOBB KULCS KELL.');
    str('dg_m4', 'AZ AJTO KINYILT.');
    str('dg_m5', 'KINCS! +100 PONT.');
    str('dg_m6', 'ITAL: +4 ELETERO.');
    str('dg_m7', 'UJ SZINT! A SZORNYEK VISSZATERTEK.');
    str('dg_m8', 'LEGYOZTED A SZORNYET! +50');
    str('dg_m9', 'MEGSEBEZTED! MEG EGY CSAPAS KELL.');
    str('dg_m10', 'A SZORNY MEGHARAPOTT! -2 HP');
    str('dg_m11', 'ELVESZTETTEL EGY ELETET!');
    str('dg_m12', 'KULCS K, AJTO D, KINCS $, LEPCSO >');
    a('        even');
    mapAsm('dg_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('dg_sx: dc.w ' + monsters.map(function (m) { return ox + m[0]; }).join(','));
    a('dg_sy: dc.w ' + monsters.map(function (m) { return oy + m[1]; }).join(','));
    a('dg_px: dc.w 0');
    a('dg_py: dc.w 0');
    a('dg_nx: dc.w 0');
    a('dg_ny: dc.w 0');
    a('dg_dx: dc.w 0');
    a('dg_dy: dc.w 0');
    a('dg_fx: dc.w 1');
    a('dg_fy: dc.w 0');
    a('dg_tx: dc.w 0');
    a('dg_ty: dc.w 0');
    a('dg_in: dc.w 0');
    a('dg_ch: dc.w 0');
    a('dg_hp: dc.w 10');
    a('dg_level: dc.w 1');
    a('dg_key: dc.w 0');
    a('dg_got: dc.w 0');
    a('dg_inv: dc.w 0');
    a('dg_cool: dc.w 0');
    a('dg_t: dc.w 0');
    a('dg_mt: dc.w 0');
    a('dg_i: dc.w 0');
    a('dg_mn: dc.w 0');
    a('dg_msg: dc.w 0');
    a('dg_over: dc.w 0');
    a('dg_st_dirty: dc.w 1');
    a('dg_mdx: dc.w 0');
    a('dg_mdy: dc.w 0');
    a('dg_sdx: dc.w 0');
    a('dg_sdy: dc.w 0');
    a('dg_pace: dc.w ' + Math.max(2, pace(P.speed, 10)));
    a('dg_mpace: dc.w ' + Math.max(7, 18 - P.speed - P.difficulty));
    a('dg_mx: ds.w 6');
    a('dg_my: ds.w 6');
    a('dg_mhp: ds.w 6');
    return buildGame(P, 'Kazamata szornyekkel, kulccsal, zart ajtoval, kinccsel es szintenkent ujraindulo szornyekkel',
      ['KULCS, AJTO, KINCS, LEPCSO >', 'ERD EL A ' + goalLevel + '. SZINTET!',
       'SPACE = KARDCSAPAS'],
      L);
  }

  function tplRpg(p) {
    var P = params(p, 'KALANDOR');
    var o = optObj(p, ['goal', 'monsters', 'encounters']);
    var goalLvl = 5;
    if (o.goal !== undefined) {
      goalLvl = optNum(o.goal, 5, 2, 10);
      if (o.goal && typeof o.goal === 'object' && o.goal.level != null)
        goalLvl = clampInt(o.goal.level, 5, 2, 10);
    }
    var encRate = optNum(o.encounters,
      optNum(o.monsters, 8 + P.difficulty * 2, 0, 40), 0, 40);
    /* 36x24 vilag: T erdo, ~ viz, ^ hegy, = ut, H varos, * szentely */
    var W = 36, H = 24, ox = 2, oy = 3;
    var g = [], x, y;
    for (y = 0; y < H; y++) { g.push([]); for (x = 0; x < W; x++) g[y].push(' '); }
    function set(cx, cy, c) { g[cy][cx] = c; }
    function blob(cx, cy, c, cells) {
      cells.forEach(function (d) { set(cx + d[0], cy + d[1], c); });
    }
    for (x = 0; x < W; x++) { set(x, 0, '^'); set(x, H - 1, '^'); }
    for (y = 0; y < H; y++) { set(0, y, '^'); set(W - 1, y, '^'); }
    /* folyó és tó */
    for (y = 1; y < 15; y++) set(24 + (y > 7 ? 1 : 0), y, '~');
    blob(27, 16, '~', [[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2]]);
    set(24, 10, '='); set(25, 10, '=');   /* híd */
    /* erdők */
    blob(4, 3, 'T', [[0,0],[1,0],[2,0],[0,1],[2,1],[1,2],[3,1],[3,2],[0,3],[2,3]]);
    blob(14, 2, 'T', [[0,0],[1,0],[3,0],[0,1],[2,1],[1,2],[4,1],[4,2],[2,3]]);
    blob(6, 15, 'T', [[0,0],[2,0],[1,1],[3,1],[0,2],[2,2],[4,2],[1,3],[3,3]]);
    blob(28, 3, 'T', [[0,0],[2,0],[1,1],[3,1],[0,2],[2,2],[4,2]]);
    blob(16, 17, 'T', [[0,0],[1,0],[3,0],[0,1],[2,1],[4,1],[1,2],[3,2]]);
    /* hegyek */
    blob(10, 8, '^', [[0,0],[1,0],[0,1],[2,1]]);
    blob(20, 13, '^', [[0,0],[1,0],[1,1]]);
    blob(31, 20, '^', [[0,0],[1,0],[0,1]]);
    /* utak a városok között */
    for (x = 3; x <= 31; x++) if (g[10][x] === ' ' || g[10][x] === 'T') set(x, 10, '=');
    for (y = 5; y <= 19; y++) if (g[y][8] === ' ' || g[y][8] === 'T') set(8, y, '=');
    for (y = 10; y <= 20; y++) if (g[y][19] === ' ' || g[y][19] === 'T') set(19, y, '=');
    for (x = 8; x <= 19; x++) if (g[19][x] === ' ' || g[19][x] === 'T') set(x, 19, '=');
    set(3, 10, 'H'); set(31, 10, 'H'); set(19, 20, 'H');   /* városok */
    set(8, 5, '@');
    set(12, 4, '*'); set(30, 14, '*'); set(4, 20, '*');    /* szentélyek */
    set(15, 6, '.'); set(21, 4, '.'); set(5, 12, '.'); set(13, 14, '.');
    set(28, 8, '.'); set(11, 21, '.'); set(22, 18, '.');
    var rows = g.map(function (r) { return r.join(''); });
    var player = findChars(rows, '@')[0];
    rows = rows.map(function (r) { return r.replace('@', '='); });
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    a('game_start:');
    a('        move.w #1,rp_lvl');
    a('        move.w #20,rp_maxhp');
    a('        move.w #20,rp_hp');
    a('        move.w #0,rp_xp');
    a('        move.w #20,rp_gold');
    a('        move.w #2,rp_pot');
    a('        move.w #0,rp_over');
    a('        jsr rp_setup');
    a('        move.w #1,rp_msg');
    a('        jsr rp_msg_draw');
    a('rp_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne rp_lose');
    a('        jsr hud_draw');
    a('        tst.w rp_st_dirty');
    a('        beq rp_st_skip');
    a('        move.w #0,rp_st_dirty');
    a('        jsr rp_status');
    a('rp_st_skip:');
    a('        jsr read_input');
    a('        move.w d0,rp_in');
    a('        andi.w #32,d0');
    a('        bne rp_quit');
    a('        addq.w #1,rp_t');
    a('        move.w rp_t,d0');
    a('        cmp.w rp_pace,d0');
    a('        blt rp_loop');
    a('        move.w #0,rp_t');
    a('        jsr rp_step');
    a('        cmpi.w #1,rp_over');
    a('        beq rp_win');
    a('        cmpi.w #2,rp_over');
    a('        beq rp_lose');
    a('        cmpi.w #3,rp_over');
    a('        beq rp_quit');
    a('        bra rp_loop');
    a('rp_win: moveq #1,d0');
    a('        rts');
    a('rp_lose: moveq #0,d0');
    a('        rts');
    a('rp_quit: moveq #2,d0');
    a('        rts');
    /* --- vilag lepes --- */
    a('rp_step:');
    a('        move.w #0,rp_dx');
    a('        move.w #0,rp_dy');
    a('        move.w rp_in,d0');
    a('        andi.w #1,d0');
    a('        beq rp_s1');
    a('        move.w #-1,rp_dy');
    a('        bra rp_sdir');
    a('rp_s1:  move.w rp_in,d0');
    a('        andi.w #2,d0');
    a('        beq rp_s2');
    a('        move.w #1,rp_dy');
    a('        bra rp_sdir');
    a('rp_s2:  move.w rp_in,d0');
    a('        andi.w #4,d0');
    a('        beq rp_s3');
    a('        move.w #-1,rp_dx');
    a('        bra rp_sdir');
    a('rp_s3:  move.w rp_in,d0');
    a('        andi.w #8,d0');
    a('        beq rp_sdone');
    a('        move.w #1,rp_dx');
    a('rp_sdir: move.w rp_px,d0');
    a('        add.w rp_dx,d0');
    a('        move.w d0,rp_nx');
    a('        move.w rp_py,d0');
    a('        add.w rp_dy,d0');
    a('        move.w d0,rp_ny');
    a('        move.w rp_nx,d0');
    a('        move.w rp_ny,d1');
    a('        jsr map_get');
    a('        move.w d0,rp_ch');
    a('        cmpi.b #126,d0');          /* ~ viz */
    a('        beq rp_sdone');
    a('        cmpi.b #94,d0');           /* ^ hegy */
    a('        beq rp_sdone');
    a('        move.w rp_px,d0');
    a('        move.w rp_py,d1');
    a('        jsr cell_draw');
    a('        move.w rp_nx,rp_px');
    a('        move.w rp_ny,rp_py');
    a('        jsr rp_draw_player');
    a('        cmpi.w #72,rp_ch');        /* H varos */
    a('        beq rp_town');
    a('        cmpi.w #42,rp_ch');        /* * szentely */
    a('        beq rp_shrine');
    a('        cmpi.w #61,rp_ch');        /* = ut: nincs harc */
    a('        beq rp_sdone');
    a('        move.w #100,d0');
    a('        jsr random');
    a('        move.w #' + encRate + ',rp_rate');
    a('        cmpi.w #84,rp_ch');        /* T erdo: dupla esely */
    a('        bne rp_enc1');
    a('        move.w rp_rate,d1');
    a('        add.w d1,rp_rate');
    a('rp_enc1: cmp.w rp_rate,d0');
    a('        bge rp_sdone');
    a('        jsr rp_battle');
    a('        cmpi.w #0,rp_over');
    a('        bne rp_sdone');
    a('        jsr rp_redraw_world');
    a('rp_sdone: rts');
    a('rp_town:');
    a('        move.w #1,rp_st_dirty');
    a('        move.w rp_hp,d0');
    a('        cmp.w rp_maxhp,d0');
    a('        bge rp_town2');
    a('        cmpi.w #10,rp_gold');
    a('        blt rp_town_half');
    a('        move.w rp_gold,d0');
    a('        sub.w #10,d0');
    a('        move.w d0,rp_gold');
    a('        move.w rp_maxhp,rp_hp');
    a('        bra rp_town2');
    a('rp_town_half:');
    a('        move.w rp_hp,d0');
    a('        addq.w #5,d0');
    a('        cmp.w rp_maxhp,d0');
    a('        ble rp_th1');
    a('        move.w rp_maxhp,d0');
    a('rp_th1: move.w d0,rp_hp');
    a('rp_town2: cmpi.w #15,rp_gold');
    a('        blt rp_town_msg');
    a('        cmpi.w #5,rp_pot');
    a('        bge rp_town_msg');
    a('        move.w rp_gold,d0');
    a('        sub.w #15,d0');
    a('        move.w d0,rp_gold');
    a('        addq.w #1,rp_pot');
    a('rp_town_msg:');
    a('        move.w #2,rp_msg');
    a('        jsr rp_msg_draw');
    a('        jsr sfx_hit');
    a('        rts');
    a('rp_shrine:');
    a('        move.w #1,rp_st_dirty');
    a('        move.w rp_px,d0');
    a('        move.w rp_py,d1');
    a('        move.b #32,d2');
    a('        jsr map_set');
    a('        jsr rp_draw_player');
    a('        move.w rp_xp,d0');
    a('        add.w #15,d0');
    a('        move.w d0,rp_xp');
    a('        move.w rp_gold,d0');
    a('        add.w #20,d0');
    a('        move.w d0,rp_gold');
    a('        addi.l #50,score');
    a('        move.w #3,rp_msg');
    a('        jsr rp_msg_draw');
    a('        jsr sfx_win');
    a('        jsr rp_level_check');
    a('        rts');
    a('rp_draw_player:');
    a('        move.b #64,d0');
    a('        move.w rp_px,d1');
    a('        move.w rp_py,d2');
    a('        moveq #14,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('rp_redraw_world:');
    a('        move.w #1,rp_st_dirty');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        jsr map_draw');
    a('        jsr rp_draw_player');
    a('        lea rp_help,a0');
    a('        move.w #30,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        bra rp_msg_draw');
    /* --- szintlepes --- */
    a('rp_level_check:');
    a('        move.w rp_lvl,d0');
    a('        mulu #20,d0');
    a('        cmp.w rp_xp,d0');          /* d0=kuszob, ha xp<kuszob vege */
    a('        bgt rp_lcdone');
    a('        addq.w #1,rp_lvl');
    a('        move.w rp_maxhp,d0');
    a('        addq.w #5,d0');
    a('        move.w d0,rp_maxhp');
    a('        move.w d0,rp_hp');
    a('        addi.l #100,score');
    a('        move.w #4,rp_msg');
    a('        jsr rp_msg_draw');
    a('        jsr sfx_win');
    a('        move.w rp_lvl,d0');
    a('        cmpi.w #' + goalLvl + ',d0');
    a('        blt rp_level_check');
    a('        move.w #1,rp_over');
    a('rp_lcdone: rts');
    /* --- harc --- */
    a('rp_battle:');
    a('        move.w #3,d0');
    a('        jsr random');
    a('        add.w rp_lvl,d0');
    a('        subq.w #1,d0');
    a('        cmpi.w #1,d0');
    a('        bge rp_b1');
    a('        move.w #1,d0');
    a('rp_b1:  move.w d0,rp_elvl');
    a('        mulu #6,d0');
    a('        add.w #8,d0');
    a('        move.w d0,rp_ehp');
    a('        move.w d0,rp_emax');
    a('        move.w #5,d0');
    a('        jsr random');
    a('        move.w d0,rp_etype');
    a('        move.w #0,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_noise');
    a('rp_bwait_rel:');                   /* tuz elengedese */
    a('        jsr wait_vbl');
    a('        jsr read_input');
    a('        andi.w #16,d0');
    a('        bne rp_bwait_rel');
    a('rp_bloop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne rp_btimeout');
    a('        jsr read_input');
    a('        move.w d0,rp_in');
    a('        andi.w #32,d0');
    a('        bne rp_bquit');
    a('        move.w rp_in,d0');
    a('        andi.w #16,d0');
    a('        bne rp_battack');
    a('        lea keystate,a0');       /* 1 = tamadas (key_down hibas, lasd kaland) */
    a('        tst.b $01(a0)');
    a('        bne rp_battack');
    a('        move.w rp_in,d0');
    a('        andi.w #2,d0');            /* le = menekules */
    a('        bne rp_bflee');
    a('        lea keystate,a0');       /* 2 = menekules */
    a('        tst.b $02(a0)');
    a('        bne rp_bflee');
    a('        move.w rp_in,d0');
    a('        andi.w #1,d0');            /* fel = ital */
    a('        bne rp_bpotion');
    a('        lea keystate,a0');       /* 3 = ital */
    a('        tst.b $03(a0)');
    a('        bne rp_bpotion');
    a('        bra rp_bloop');
    a('rp_btimeout: move.w #2,rp_over');
    a('        rts');
    a('rp_bquit: move.w #3,rp_over');
    a('        rts');
    a('rp_battack:');
    a('        move.w #5,d0');
    a('        jsr random');
    a('        add.w #3,d0');
    a('        move.w rp_lvl,d1');
    a('        add.w d1,d1');
    a('        add.w d1,d0');
    a('        move.w d0,rp_dmg');
    a('        move.w #10,d0');
    a('        jsr random');
    a('        tst.w d0');
    a('        bne rp_ba1');
    a('        move.w rp_dmg,d0');
    a('        add.w d0,rp_dmg');         /* kritikus: dupla */
    a('        move.w #3,rp_bmsg');
    a('        bra rp_ba2');
    a('rp_ba1: move.w #1,rp_bmsg');
    a('rp_ba2: move.w rp_ehp,d0');
    a('        sub.w rp_dmg,d0');
    a('        move.w d0,rp_ehp');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_hit');
    a('        tst.w rp_ehp');
    a('        bgt rp_benemy');
    a('        bra rp_bwin');
    a('rp_bpotion:');
    a('        tst.w rp_pot');
    a('        bne rp_bp1');
    a('        move.w #6,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_bad');
    a('        bra rp_bwait_rel');
    a('rp_bp1: subq.w #1,rp_pot');
    a('        move.w rp_hp,d0');
    a('        add.w #12,d0');
    a('        cmp.w rp_maxhp,d0');
    a('        ble rp_bp2');
    a('        move.w rp_maxhp,d0');
    a('rp_bp2: move.w d0,rp_hp');
    a('        move.w #5,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_hit');
    a('        bra rp_benemy');
    a('rp_bflee:');
    a('        move.w #100,d0');
    a('        jsr random');
    a('        cmpi.w #60,d0');
    a('        bge rp_bf1');
    a('        move.w #4,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_hit');
    a('        move.w #20,d0');
    a('        jsr delay_frames');
    a('        rts');
    a('rp_bf1: move.w #7,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_bad');
    a('        bra rp_benemy');
    a('rp_benemy:');
    a('        move.w #15,d0');
    a('        jsr delay_frames');
    a('        move.w #4,d0');
    a('        jsr random');
    a('        add.w #2,d0');
    a('        add.w rp_elvl,d0');
    a('        sub.w rp_lvl,d0');
    a('        cmpi.w #1,d0');
    a('        bge rp_be1');
    a('        move.w #1,d0');
    a('rp_be1: move.w rp_hp,d1');
    a('        sub.w d0,d1');
    a('        move.w d1,rp_hp');
    a('        move.w #2,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_bad');
    a('        tst.w rp_hp');
    a('        bgt rp_bwait_rel');
    a('        subq.w #1,lives');
    a('        tst.w lives');
    a('        bne rp_bresp');
    a('        move.w #2,rp_over');
    a('        rts');
    a('rp_bresp: move.w rp_maxhp,rp_hp');
    a('        move.w rp_gold,d0');
    a('        lsr.w #1,d0');
    a('        move.w d0,rp_gold');
    a('        move.w #' + (ox + 3) + ',rp_px');
    a('        move.w #' + (oy + 10) + ',rp_py');
    a('        move.w #5,rp_msg');
    a('        rts');
    a('rp_bwin:');
    a('        move.w rp_elvl,d0');
    a('        mulu #4,d0');
    a('        add.w #8,d0');
    a('        add.w rp_xp,d0');
    a('        move.w d0,rp_xp');
    a('        move.w #10,d0');
    a('        jsr random');
    a('        add.w #5,d0');
    a('        add.w rp_elvl,d0');
    a('        add.w rp_gold,d0');
    a('        move.w d0,rp_gold');
    a('        addi.l #30,score');
    a('        move.w #8,rp_bmsg');
    a('        jsr rp_battle_draw');
    a('        jsr sfx_win');
    a('        move.w #30,d0');
    a('        jsr delay_frames');
    a('        move.w #6,rp_msg');
    a('        jsr rp_level_check');
    a('        rts');
    a('rp_battle_draw:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        jsr hud_draw');
    a('        jsr rp_status');
    a('        lea rp_btitle,a0');
    a('        moveq #3,d2');
    a('        moveq #4,d3');
    a('        jsr print_center');
    a('        cmpi.w #0,rp_etype');
    a('        bne rp_bd1');
    a('        lea rp_e0,a0');
    a('        bra rp_bdn');
    a('rp_bd1: cmpi.w #1,rp_etype');
    a('        bne rp_bd2');
    a('        lea rp_e1,a0');
    a('        bra rp_bdn');
    a('rp_bd2: cmpi.w #2,rp_etype');
    a('        bne rp_bd3');
    a('        lea rp_e2,a0');
    a('        bra rp_bdn');
    a('rp_bd3: cmpi.w #3,rp_etype');
    a('        bne rp_bd4');
    a('        lea rp_e3,a0');
    a('        bra rp_bdn');
    a('rp_bd4: lea rp_e4,a0');
    a('rp_bdn: moveq #5,d2');
    a('        moveq #7,d3');
    a('        jsr print_center');
    a('        lea rp_bart1,a0');
    a('        moveq #7,d2');
    a('        moveq #4,d3');
    a('        jsr print_center');
    a('        lea rp_bart2,a0');
    a('        moveq #8,d2');
    a('        moveq #4,d3');
    a('        jsr print_center');
    a('        lea rp_bart3,a0');
    a('        moveq #9,d2');
    a('        moveq #4,d3');
    a('        jsr print_center');
    a('        lea rp_bart4,a0');
    a('        moveq #10,d2');
    a('        moveq #4,d3');
    a('        jsr print_center');
    a('        lea rp_behp,a0');
    a('        move.w #8,d1');
    a('        move.w #12,d2');
    a('        moveq #4,d3');
    a('        jsr print_at');
    a('        tst.w rp_ehp');
    a('        bpl rp_bd5');
    a('        move.w #0,rp_ehp');
    a('rp_bd5: move.w rp_ehp,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_bslash,a0');
    a('        move.w #23,d1');
    a('        move.w #12,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        move.w rp_emax,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_bmenu1,a0');
    a('        move.w #15,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        lea rp_bmenu2,a0');
    a('        move.w #17,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        lea rp_bmenu3,a0');
    a('        move.w #19,d2');
    a('        moveq #1,d3');
    a('        jsr print_center');
    a('        cmpi.w #1,rp_bmsg');
    a('        bne rp_bm2');
    a('        lea rp_bm1s,a0');
    a('        bra rp_bmp');
    a('rp_bm2: cmpi.w #2,rp_bmsg');
    a('        bne rp_bm3');
    a('        lea rp_bm2s,a0');
    a('        bra rp_bmp');
    a('rp_bm3: cmpi.w #3,rp_bmsg');
    a('        bne rp_bm4');
    a('        lea rp_bm3s,a0');
    a('        bra rp_bmp');
    a('rp_bm4: cmpi.w #4,rp_bmsg');
    a('        bne rp_bm5');
    a('        lea rp_bm4s,a0');
    a('        bra rp_bmp');
    a('rp_bm5: cmpi.w #5,rp_bmsg');
    a('        bne rp_bm6');
    a('        lea rp_bm5s,a0');
    a('        bra rp_bmp');
    a('rp_bm6: cmpi.w #6,rp_bmsg');
    a('        bne rp_bm7');
    a('        lea rp_bm6s,a0');
    a('        bra rp_bmp');
    a('rp_bm7: cmpi.w #7,rp_bmsg');
    a('        bne rp_bm8');
    a('        lea rp_bm7s,a0');
    a('        bra rp_bmp');
    a('rp_bm8: cmpi.w #8,rp_bmsg');
    a('        bne rp_bmd');
    a('        lea rp_bm8s,a0');
    a('rp_bmp: move.w #22,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('rp_bmd: rts');
    /* --- allapot / uzenet / setup --- */
    a('rp_status:');
    a('        lea rp_sblank,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        lea rp_shp,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #5,d3');
    a('        jsr print_at');
    a('        move.w rp_hp,d0');
    a('        bpl rp_st1');
    a('        moveq #0,d0');
    a('rp_st1: andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_slvl,a0');
    a('        move.w #10,d1');
    a('        moveq #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        move.w rp_lvl,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_sxp,a0');
    a('        move.w #18,d1');
    a('        moveq #1,d2');
    a('        moveq #10,d3');
    a('        jsr print_at');
    a('        move.w rp_xp,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_sgold,a0');
    a('        move.w #26,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        move.w rp_gold,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_spot,a0');
    a('        moveq #1,d1');
    a('        move.w #28,d2');
    a('        moveq #5,d3');
    a('        jsr print_at');
    a('        move.w rp_pot,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea rp_sgoal,a0');
    a('        move.w #14,d1');
    a('        move.w #28,d2');
    a('        moveq #2,d3');
    a('        bra print_at');
    a('rp_msg_draw:');
    a('        lea rp_sblank,a0');
    a('        moveq #1,d1');
    a('        move.w #29,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        cmpi.w #1,rp_msg');
    a('        bne rp_md2');
    a('        lea rp_m1,a0');
    a('        bra rp_mdp');
    a('rp_md2: cmpi.w #2,rp_msg');
    a('        bne rp_md3');
    a('        lea rp_m2,a0');
    a('        bra rp_mdp');
    a('rp_md3: cmpi.w #3,rp_msg');
    a('        bne rp_md4');
    a('        lea rp_m3,a0');
    a('        bra rp_mdp');
    a('rp_md4: cmpi.w #4,rp_msg');
    a('        bne rp_md5');
    a('        lea rp_m4,a0');
    a('        bra rp_mdp');
    a('rp_md5: cmpi.w #5,rp_msg');
    a('        bne rp_md6');
    a('        lea rp_m5,a0');
    a('        bra rp_mdp');
    a('rp_md6: lea rp_m6,a0');
    a('rp_mdp: move.w #29,d2');
    a('        moveq #2,d3');
    a('        bra print_center');
    a('rp_setup:');
    a('        move.w #1,rp_st_dirty');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea rp_map,a0');
    a('        move.w #' + W + ',d0');
    a('        move.w #' + H + ',d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + (ox + player[0]) + ',rp_px');
    a('        move.w #' + (oy + player[1]) + ',rp_py');
    a('        move.w #0,rp_t');
    a('        jsr rp_draw_player');
    a('        lea rp_help,a0');
    a('        move.w #30,d2');
    a('        moveq #1,d3');
    a('        bra print_center');
    str('rp_sblank', '                                      ');
    str('rp_shp', 'HP ');
    str('rp_slvl', 'SZINT ');
    str('rp_sxp', 'XP ');
    str('rp_sgold', 'ARANY ');
    str('rp_spot', 'ITAL ');
    str('rp_sgoal', 'CEL: ' + goalLvl + '. SZINT');
    str('rp_help', 'H VAROS, T ERDO=HARC, = UT BIZTOS');
    str('rp_m1', 'JARJ BE AZ ERDOT, GYUJTS XP-T!');
    str('rp_m2', 'VAROS: GYOGYITAS ES ITAL VASARLAS.');
    str('rp_m3', 'SZENTELY: +15 XP, +20 ARANY!');
    str('rp_m4', 'SZINTLEPES! HP TELJES, +5 MAX HP.');
    str('rp_m5', 'FELGYOGYULTAL. ARANYAD FELEZVE.');
    str('rp_m6', 'GYOZELEM! XP ES ARANY A ZSAKMANY.');
    str('rp_btitle', '--- HARC ---');
    str('rp_e0', 'VAD PATKANY');
    str('rp_e1', 'GOBLIN');
    str('rp_e2', 'ORK HARCOS');
    str('rp_e3', 'ERDEI TROLL');
    str('rp_e4', 'FIATAL SARKANY');
    str('rp_bart1', '  .-^-.  ');
    str('rp_bart2', ' ( o o ) ');
    str('rp_bart3', '  > V <  ');
    str('rp_bart4', '  |___|  ');
    str('rp_behp', 'ELLENSEG HP ');
    str('rp_bslash', '/ ');
    str('rp_bmenu1', '1 / SPACE = TAMADAS');
    str('rp_bmenu2', '2 / LE = MENEKULES');
    str('rp_bmenu3', '3 / FEL = ITAL (+12 HP)');
    str('rp_bm1s', 'TALALT! SEBZESED LEVONVA.');
    str('rp_bm2s', 'AZ ELLENSEG VISSZAUTOTT!');
    str('rp_bm3s', 'KRITIKUS TALALAT! DUPLA SEBZES!');
    str('rp_bm4s', 'SIKERULT ELMENEKULNI.');
    str('rp_bm5s', 'ITALT ITTAL: +12 HP.');
    str('rp_bm6s', 'NINCS ITALOD!');
    str('rp_bm7s', 'NEM SIKERULT A MENEKULES!');
    str('rp_bm8s', 'LEGYOZTED! XP ES ARANY JAR.');
    a('        even');
    mapAsm('rp_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('rp_px: dc.w 0');
    a('rp_py: dc.w 0');
    a('rp_nx: dc.w 0');
    a('rp_ny: dc.w 0');
    a('rp_dx: dc.w 0');
    a('rp_dy: dc.w 0');
    a('rp_in: dc.w 0');
    a('rp_ch: dc.w 0');
    a('rp_t: dc.w 0');
    a('rp_hp: dc.w 20');
    a('rp_maxhp: dc.w 20');
    a('rp_xp: dc.w 0');
    a('rp_lvl: dc.w 1');
    a('rp_gold: dc.w 20');
    a('rp_pot: dc.w 2');
    a('rp_rate: dc.w 0');
    a('rp_elvl: dc.w 1');
    a('rp_ehp: dc.w 10');
    a('rp_emax: dc.w 10');
    a('rp_etype: dc.w 0');
    a('rp_dmg: dc.w 0');
    a('rp_bmsg: dc.w 0');
    a('rp_msg: dc.w 0');
    a('rp_over: dc.w 0');
    a('rp_st_dirty: dc.w 1');
    a('rp_pace: dc.w ' + Math.max(2, pace(P.speed, 10)));
    return buildGame(P, 'Felulnezetes RPG vilag varosokkal, erddovel, veletlen harccal es szintlepessel',
      ['ERD EL A ' + goalLvl + '. SZINTET!', 'ERDO = HARC, VAROS H = GYOGYITAS',
       'HARC: SPACE TAMAD, LE MENEKUL'],
      L);
  }

  function tplKaland(p) {
    var P = params(p, 'A KINCSES VAR');
    var o = optObj(p, ['theme', 'rooms']);
    var theme = 'var';
    if (typeof o.theme === 'string') theme = o.theme.toLowerCase();
    if (theme === 'space') theme = 'urhajo';
    if (theme !== 'urhajo' && theme !== 'erdo') theme = 'var';
    var roomCount = optNum(o.rooms, 6, 4, 6);
    var startRoom = 6 - roomCount;    /* rovidebb jatek: kesobbi szoba, targyak megvannak */
    /* tema-szotar: ugyanaz a logika, mas nevek */
    var T = {
      var: { lamp: 'LAMPA', key: 'KULCS', sword: 'KARD', foe: 'TROLL',
             treasure: 'ARANYKINCS',
             rooms: ['A VAR KAPUJA', 'A KONYVTAR', 'A SOTET PINCE',
                     'A TROLL HIDJA', 'A ZART AJTO', 'A KINCSTEREM'],
             desc: [['Egy oreg var kapujaban allsz.', 'A falakon moha, a levegoben por.', 'Valahol melyen aranykinccsel varnak.'],
                    ['Konyvek mindenutt. Egy asztalon', 'olajlampa eg, mellette terkep.', 'A pince sotet, feny nelkul veszelyes.'],
                    ['Hideg, nyirkos pince. A sarokban', 'egy lada: benne kulcs es egy kard.', 'A sotetben valami mocorog...'],
                    ['Keskeny hid egy szakadek folott.', 'A hid kozepen egy troll all!', 'Atjutni csak rajta keresztul lehet.'],
                    ['Vastag tolgyfa ajto, vaslakattal.', 'A kulcslyuk nagy es rozsdas.', 'Mogotte csillog valami.'],
                    ['A kincsterem! Arany, dragakovek,', 'egy regi korona a halom tetejen.', 'Megcsinaltad, kalandor!']] },
      urhajo: { lamp: 'FENYFORRAS', key: 'KODKARTYA', sword: 'LEZERKARD', foe: 'ORROBOT',
             treasure: 'KRISTALY',
             rooms: ['A ZSILIPKAPU', 'A VEZERLO', 'A SOTET RAKTAR',
                     'AZ ORROBOT FOLYOSOJA', 'A ZART ZSILIP', 'A KRISTALYKAMRA'],
             desc: [['Egy elhagyott urhajo zsilipjeben', 'allsz. A fenyek villognak.', 'Valahol egy ritka kristaly var.'],
                    ['Kepernyok mindenutt. Egy pulton', 'fenyforras es hajonaplo hever.', 'A raktar sotet, feny nelkul veszelyes.'],
                    ['Hideg, sotet raktar. Egy ladaban', 'kodkartya es lezerkard lapul.', 'A sotetben valami mocorog...'],
                    ['Keskeny folyoso. A kozepen egy', 'orrobo all, szeme vorosen vilagit!', 'Atjutni csak rajta keresztul lehet.'],
                    ['Pancelozott zsilipajto, kodzarral.', 'A kartyaolvaso meg mukodik.', 'Mogotte csillog valami.'],
                    ['A kristalykamra! A kristaly', 'kek fennyel pulzal a talapzaton.', 'Megcsinaltad, urutazo!']] },
      erdo: { lamp: 'FENYOAG FAKLYA', key: 'REZKULCS', sword: 'VADASZKES', foe: 'MEDVE',
             treasure: 'KINCSES LADA',
             rooms: ['AZ ERDO SZELEN', 'A VADASZKUNYHO', 'A SOTET BARLANG',
                     'A MEDVE HIDJA', 'A ZART RACSKAPU', 'A KINCSES TISZTAS'],
             desc: [['Az erdo szelen allsz, regi', 'terkeppel a kezedben.', 'Valahol melyen egy lada var.'],
                    ['Kunyho: asztalon faklya, a falon', 'vadasznaplo. A barlang sotet,', 'feny nelkul veszelyes.'],
                    ['Hideg, sotet barlang. Egy ko', 'alatt rezkulcs es vadaszkes van.', 'A sotetben valami mocorog...'],
                    ['Patak folott keskeny fahid.', 'A hid kozepen egy medve all!', 'Atjutni csak rajta keresztul lehet.'],
                    ['Vasracs kapu, nagy lakattal.', 'A kulcslyuk rozsdas, de ep.', 'Mogotte csillog valami.'],
                    ['A tisztason ott a kincses lada!', 'Arany es dragakovek csillognak.', 'Megcsinaltad, vandor!']] }
    }[theme];
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        move.w #' + startRoom + ',ka_room');
    a('        move.w #0,ka_lamp');
    a('        move.w #0,ka_key');
    a('        move.w #0,ka_sword');
    a('        move.w #0,ka_foe_dead');
    a('        move.w #0,ka_door_open');
    a('        move.w #0,ka_msg');
    a('        move.w #0,ka_over');
    if (startRoom > 1) a('        move.w #1,ka_lamp');
    if (startRoom > 2) {
      a('        move.w #1,ka_key');
      a('        move.w #1,ka_sword');
    }
    if (startRoom > 3) a('        move.w #1,ka_foe_dead');
    if (startRoom > 4) a('        move.w #1,ka_door_open');
    a('ka_loop: jsr ka_draw');
    a('        cmpi.w #1,ka_over');
    a('        beq ka_win');
    a('        cmpi.w #2,ka_over');
    a('        beq ka_lose');
    a('ka_wait_rel:');                   /* szamgomb elengedese */
    a('        jsr wait_vbl');
    a('        jsr ka_any_num');
    a('        tst.w d0');
    a('        bne ka_wait_rel');
    a('ka_wait: jsr wait_vbl');
    a('        jsr read_input');       /* poll_kbd is lefut */
    a('        andi.w #32,d0');
    a('        bne ka_quit');
    /* MEGJEGYZES: a motor key_down-ja hibas (poll_kbd felulirja d0-t,
       igy mindig a keystate[0]-t nezi), ezert a szamologep mintajara
       kozvetlenul a keystate tablat olvassuk. */
    a('        lea keystate,a0');
    a('        tst.b $01(a0)');           /* 1 */
    a('        bne ka_c1');
    a('        tst.b $02(a0)');           /* 2 */
    a('        bne ka_c2');
    a('        tst.b $03(a0)');           /* 3 */
    a('        bne ka_c3');
    a('        tst.b $04(a0)');           /* 4 */
    a('        bne ka_c4');
    a('        bra ka_wait');
    a('ka_c1:  move.w #1,ka_choice');
    a('        bra ka_act');
    a('ka_c2:  move.w #2,ka_choice');
    a('        bra ka_act');
    a('ka_c3:  move.w #3,ka_choice');
    a('        bra ka_act');
    a('ka_c4:  move.w #4,ka_choice');
    a('ka_act: move.w #0,ka_msg');
    a('        cmpi.w #0,ka_room');
    a('        beq ka_room0');
    a('        cmpi.w #1,ka_room');
    a('        beq ka_room1');
    a('        cmpi.w #2,ka_room');
    a('        beq ka_room2');
    a('        cmpi.w #3,ka_room');
    a('        beq ka_room3');
    a('        cmpi.w #4,ka_room');
    a('        beq ka_room4');
    a('        bra ka_room5');
    a('ka_win: moveq #1,d0');
    a('        rts');
    a('ka_lose: moveq #0,d0');
    a('        rts');
    a('ka_quit: moveq #2,d0');
    a('        rts');
    a('ka_any_num:');
    a('        jsr read_input');
    a('        lea keystate,a0');
    a('        tst.b $01(a0)');
    a('        bne ka_an1');
    a('        tst.b $02(a0)');
    a('        bne ka_an1');
    a('        tst.b $03(a0)');
    a('        bne ka_an1');
    a('        tst.b $04(a0)');
    a('        bne ka_an1');
    a('        moveq #0,d0');
    a('        rts');
    a('ka_an1: moveq #1,d0');
    a('        rts');
    /* --- 0. szoba: kapu --- */
    a('ka_room0:');
    a('        cmpi.w #1,ka_choice');
    a('        bne ka_r0b');
    a('        move.w #1,ka_room');
    a('        move.w #1,ka_msg');
    a('        bra ka_done');
    a('ka_r0b: cmpi.w #2,ka_choice');
    a('        bne ka_r0c');
    a('        move.w #2,ka_msg');
    a('        addi.l #5,score');
    a('        bra ka_done');
    a('ka_r0c: cmpi.w #3,ka_choice');
    a('        bne ka_invalid');
    a('        move.w #3,ka_msg');
    a('        bra ka_done');
    /* --- 1. szoba: konyvtar, lampa --- */
    a('ka_room1:');
    a('        cmpi.w #1,ka_choice');
    a('        bne ka_r1b');
    a('        tst.w ka_lamp');
    a('        bne ka_r1have');
    a('        move.w #1,ka_lamp');
    a('        addi.l #25,score');
    a('        move.w #4,ka_msg');
    a('        jsr sfx_hit');
    a('        bra ka_done');
    a('ka_r1have: move.w #5,ka_msg');
    a('        bra ka_done');
    a('ka_r1b: cmpi.w #2,ka_choice');
    a('        bne ka_r1c');
    a('        move.w #2,ka_room');
    a('        tst.w ka_lamp');
    a('        bne ka_r1dark_ok');
    a('        move.w #6,ka_msg');
    a('        bra ka_done');
    a('ka_r1dark_ok: move.w #7,ka_msg');
    a('        bra ka_done');
    a('ka_r1c: cmpi.w #3,ka_choice');
    a('        bne ka_r1d');
    a('        move.w #8,ka_msg');
    a('        addi.l #10,score');
    a('        bra ka_done');
    a('ka_r1d: cmpi.w #4,ka_choice');
    a('        bne ka_invalid');
    a('        move.w #0,ka_room');
    a('        move.w #9,ka_msg');
    a('        bra ka_done');
    /* --- 2. szoba: pince, kulcs + kard --- */
    a('ka_room2:');
    a('        cmpi.w #1,ka_choice');
    a('        bne ka_r2b');
    a('        tst.w ka_lamp');
    a('        beq ka_r2dark');
    a('        tst.w ka_key');
    a('        bne ka_r2have');
    a('        move.w #1,ka_key');
    a('        move.w #1,ka_sword');
    a('        addi.l #50,score');
    a('        move.w #10,ka_msg');
    a('        jsr sfx_hit');
    a('        bra ka_done');
    a('ka_r2have: move.w #11,ka_msg');
    a('        bra ka_done');
    a('ka_r2dark: move.w #12,ka_msg');
    a('        jsr sfx_bad');
    a('        subq.w #1,lives');
    a('        tst.w lives');
    a('        bne ka_done');
    a('        move.w #2,ka_over');
    a('        bra ka_done');
    a('ka_r2b: cmpi.w #2,ka_choice');
    a('        bne ka_r2c');
    a('        move.w #3,ka_room');
    a('        move.w #13,ka_msg');
    a('        bra ka_done');
    a('ka_r2c: cmpi.w #3,ka_choice');
    a('        bne ka_invalid');
    a('        move.w #1,ka_room');
    a('        move.w #9,ka_msg');
    a('        bra ka_done');
    /* --- 3. szoba: troll --- */
    a('ka_room3:');
    a('        cmpi.w #1,ka_choice');
    a('        bne ka_r3b');
    a('        tst.w ka_foe_dead');
    a('        bne ka_r3free');
    a('        tst.w ka_sword');
    a('        beq ka_r3hurt');
    a('        move.w #1,ka_foe_dead');
    a('        addi.l #100,score');
    a('        move.w #14,ka_msg');
    a('        jsr sfx_noise');
    a('        bra ka_done');
    a('ka_r3hurt: move.w #15,ka_msg');
    a('        jsr sfx_bad');
    a('        subq.w #1,lives');
    a('        tst.w lives');
    a('        bne ka_done');
    a('        move.w #2,ka_over');
    a('        bra ka_done');
    a('ka_r3free: move.w #16,ka_msg');
    a('        bra ka_done');
    a('ka_r3b: cmpi.w #2,ka_choice');
    a('        bne ka_r3c');
    a('        tst.w ka_foe_dead');
    a('        bne ka_r3go');
    a('        move.w #17,ka_msg');
    a('        jsr sfx_bad');
    a('        bra ka_done');
    a('ka_r3go: move.w #4,ka_room');
    a('        move.w #18,ka_msg');
    a('        bra ka_done');
    a('ka_r3c: cmpi.w #3,ka_choice');
    a('        bne ka_r3d');
    a('        move.w #19,d0');
    a('        jsr random');
    a('        cmpi.w #8,d0');
    a('        bge ka_r3sneak_fail');
    a('        move.w #4,ka_room');
    a('        move.w #20,ka_msg');
    a('        addi.l #30,score');
    a('        bra ka_done');
    a('ka_r3sneak_fail: move.w #21,ka_msg');
    a('        jsr sfx_bad');
    a('        bra ka_done');
    a('ka_r3d: cmpi.w #4,ka_choice');
    a('        bne ka_invalid');
    a('        move.w #2,ka_room');
    a('        move.w #9,ka_msg');
    a('        bra ka_done');
    /* --- 4. szoba: zart ajto --- */
    a('ka_room4:');
    a('        cmpi.w #1,ka_choice');
    a('        bne ka_r4b');
    a('        tst.w ka_door_open');
    a('        bne ka_r4have');
    a('        tst.w ka_key');
    a('        beq ka_r4locked');
    a('        move.w #1,ka_door_open');
    a('        addi.l #50,score');
    a('        move.w #22,ka_msg');
    a('        jsr sfx_hit');
    a('        bra ka_done');
    a('ka_r4locked: move.w #23,ka_msg');
    a('        jsr sfx_bad');
    a('        bra ka_done');
    a('ka_r4have: move.w #24,ka_msg');
    a('        bra ka_done');
    a('ka_r4b: cmpi.w #2,ka_choice');
    a('        bne ka_r4c');
    a('        tst.w ka_door_open');
    a('        bne ka_r4go');
    a('        move.w #23,ka_msg');
    a('        jsr sfx_bad');
    a('        bra ka_done');
    a('ka_r4go: move.w #5,ka_room');
    a('        move.w #25,ka_msg');
    a('        bra ka_done');
    a('ka_r4c: cmpi.w #3,ka_choice');
    a('        bne ka_invalid');
    a('        move.w #3,ka_room');
    a('        move.w #9,ka_msg');
    a('        bra ka_done');
    /* --- 5. szoba: kincs --- */
    a('ka_room5:');
    a('        cmpi.w #1,ka_choice');
    a('        bne ka_r5b');
    a('        addi.l #500,score');
    a('        move.w #26,ka_msg');
    a('        move.w #1,ka_over');
    a('        bra ka_done');
    a('ka_r5b: cmpi.w #2,ka_choice');
    a('        bne ka_invalid');
    a('        move.w #4,ka_room');
    a('        move.w #9,ka_msg');
    a('        bra ka_done');
    a('ka_invalid: move.w #27,ka_msg');
    a('        jsr sfx_bad');
    a('ka_done: move.w #2,d0');
    a('        jsr delay_frames');
    a('        bra ka_loop');
    /* --- kepernyo --- */
    a('ka_draw:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        jsr hud_draw');
    a('        lea ka_sinv,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        tst.w ka_lamp');
    a('        beq ka_di1');
    a('        lea ka_ilamp,a0');
    a('        move.w #9,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('ka_di1: tst.w ka_key');
    a('        beq ka_di2');
    a('        lea ka_ikey,a0');
    a('        move.w #20,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('ka_di2: tst.w ka_sword');
    a('        beq ka_di3');
    a('        lea ka_isword,a0');
    a('        move.w #30,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('ka_di3: tst.w ka_lamp');
    a('        bne ka_di4');
    a('        tst.w ka_key');
    a('        bne ka_di4');
    a('        tst.w ka_sword');
    a('        bne ka_di4');
    a('        lea ka_iempty,a0');
    a('        move.w #9,d1');
    a('        moveq #1,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('ka_di4:');
    /* szoba cime + leiras: elagazas szobankent */
    for (var ri = 0; ri < 6; ri++) {
      a('        cmpi.w #' + ri + ',ka_room');
      a('        bne ka_dr' + ri);
      a('        lea ka_rt' + ri + ',a0');
      a('        moveq #4,d2');
      a('        moveq #2,d3');
      a('        jsr print_center');
      for (var di = 0; di < 3; di++) {
        a('        lea ka_rd' + ri + '_' + di + ',a0');
        a('        move.w #' + (6 + di * 2) + ',d2');
        a('        moveq #1,d3');
        a('        jsr print_center');
      }
      a('        bra ka_choices');
      a('ka_dr' + ri + ':');
    }
    a('ka_choices:');
    for (var ci = 0; ci < 6; ci++) {
      a('        cmpi.w #' + ci + ',ka_room');
      a('        bne ka_dc' + ci);
      for (var chi = 0; chi < 4; chi++) {
        a('        lea ka_ch' + ci + '_' + chi + ',a0');
        a('        move.w #6,d1');
        a('        move.w #' + (14 + chi * 2) + ',d2');
        a('        moveq #5,d3');
        a('        jsr print_at');
      }
      a('        bra ka_msgdraw');
      a('ka_dc' + ci + ':');
    }
    a('ka_msgdraw:');
    a('        tst.w ka_msg');
    a('        beq ka_ddone');
    for (var mi = 1; mi <= 27; mi++) {
      a('        cmpi.w #' + mi + ',ka_msg');
      a('        bne ka_dm' + mi);
      a('        lea ka_msg' + mi + ',a0');
      a('        bra ka_dmp');
      a('ka_dm' + mi + ':');
    }
    a('        bra ka_ddone');
    a('ka_dmp: move.w #24,d2');
    a('        moveq #7,d3');
    a('        jsr print_center');
    a('ka_ddone:');
    a('        lea ka_help,a0');
    a('        move.w #27,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        lea ka_sroom,a0');
    a('        moveq #1,d1');
    a('        move.w #29,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        move.w ka_room,d0');
    a('        addq.w #1,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea ka_sroom2,a0');
    a('        move.w #12,d1');
    a('        move.w #29,d2');
    a('        moveq #1,d3');
    a('        bra print_at');
    /* --- szovegek --- */
    str('ka_sinv', 'LELTAR:');
    str('ka_ilamp', T.lamp);
    str('ka_ikey', T.key);
    str('ka_isword', T.sword);
    str('ka_iempty', '(URES)');
    str('ka_help', 'VALASSZ: 1-4 BILLENTYU, ESC = VEGE');
    str('ka_sroom', 'HELYSZIN ');
    str('ka_sroom2', '/ 6');
    T.rooms.forEach(function (r, i) { str('ka_rt' + i, (i + 1) + '. ' + r); });
    T.desc.forEach(function (lines, i) {
      lines.forEach(function (line, j) { str('ka_rd' + i + '_' + j, line.toUpperCase()); });
    });
    var choices = [
      ['1. BELEPES A KOVETKEZO HELYRE', '2. KORULNEZES', '3. A TERKEP TANULMANYOZASA', ''],
      ['1. A ' + T.lamp + ' FELVETELE', '2. LE A SOTET HELYRE', '3. A NAPLO OLVASASA', '4. VISSZA A KAPUHOZ'],
      ['1. A LADA KUTATASA', '2. TOVABB A ' + T.foe + ' FELE', '3. VISSZA A KONYVTARBA', ''],
      ['1. HARC A ' + T.foe + ' ELLEN', '2. AT A HIDON / FOLYOSON', '3. ATLOPAKODAS (KOCKAZAT)', '4. VISSZA A PINCERE'],
      ['1. AZ AJTO KINYITASA', '2. BE A KINCSES HELYRE', '3. VISSZA', ''],
      ['1. A ' + T.treasure + ' ELVETELE', '2. VISSZA AZ AJTOHOZ', '', '']
    ];
    choices.forEach(function (lines, i) {
      lines.forEach(function (line, j) { str('ka_ch' + i + '_' + j, line); });
    });
    var msgs = ['',
      'BELEPTEL. A LEVEGO HUVOS ES POROS.',
      'NYOMOK A PORBAN: VALAKI JART ITT.',
      'A TERKEP A KINCSES HELYET JELOLI.',
      'FELVETTED: ' + T.lamp + '. MOST LATNI FOGSZ.',
      'A ' + T.lamp + ' MAR NALAD VAN.',
      'SOTET VAN! ' + T.lamp + ' NELKUL VESZELYES.',
      'A FENY MEGTORTI A SOTETET.',
      'A NAPLO: A ' + T.foe + ' FEL A ' + T.sword + 'TOL.',
      'VISSZAMENTEL.',
      'MEGVAN: ' + T.key + ' ES ' + T.sword + '!',
      'A LADA MAR URES.',
      'SOTETBEN MEGSEBEZTED MAGAD! -1 ELET',
      'A TAVOLBAN MORGAS HALLATSZIK...',
      'LEGYOZTED A ' + T.foe + 'T! SZABAD AZ UT.',
      'FEGYVER NELKUL MEGSEBZETT! -1 ELET',
      'A ' + T.foe + ' MAR NEM ALL UTADBAN.',
      'A ' + T.foe + ' ELALLJA AZ UTAT!',
      'MEGKERULTED! UGYESES VOLTAL.',
      'AZ AJTOHOZ ERTEL. ZARVA VAN.',
      'ATLOPAKODTAL A ' + T.foe + ' MELLETT!',
      'ESZREVETT! VISSZAFUTOTTAL.',
      'A ZAR KATTAN: AZ AJTO KINYILT!',
      'ZARVA VAN. ' + T.key + ' KELL HOZZA.',
      'AZ AJTO MAR NYITVA VAN.',
      'OTT A ' + T.treasure + '!',
      'TIED A ' + T.treasure + '! GYOZTEL!',
      'EZ A VALASZTAS ITT NEM MUKODIK.'];
    msgs.forEach(function (m, i) { if (i > 0) str('ka_msg' + i, m); });
    a('        even');
    a('ka_room: dc.w 0');
    a('ka_choice: dc.w 0');
    a('ka_lamp: dc.w 0');
    a('ka_key: dc.w 0');
    a('ka_sword: dc.w 0');
    a('ka_foe_dead: dc.w 0');
    a('ka_door_open: dc.w 0');
    a('ka_msg: dc.w 0');
    a('ka_over: dc.w 0');
    return buildGame(P, 'Szoveges kaland 6 helyszinnel, targyakkal, ' +
      T.foe.toLowerCase() + ' akadallyal es kinccsel',
      ['VALASSZ 1-4 BILLENTYUVEL!', 'TARGYAK: ' + T.lamp + ', ' + T.key,
       T.sword + ' A ' + T.foe + ' ELLEN'],
      L);
  }

  function tplVonatos(p) {
    var P = params(p, 'VONATOS');
    var o = optObj(p, ['cargo', 'speed']);
    var cargoGoal = optNum(o.cargo, 6, 1, 30);
    var startSpeed = clampInt(o.speed !== undefined ? o.speed : P.speed, 5, 1, 9);
    /* 36x24 palya: kulso kor + ag (valtokkal), H allomasok */
    var W = 36, H = 24, ox = 2, oy = 3;
    var g = [], x, y;
    for (y = 0; y < H; y++) { g.push([]); for (x = 0; x < W; x++) g[y].push(' '); }
    function set(cx, cy, c) { g[cy][cx] = c; }
    /* taj: fak, folyo, mezok (nem sin) */
    [[2,2],[3,2],[8,1],[13,2],[29,1],[33,3],[2,20],[6,21],[12,20],
     [22,21],[33,20],[10,8],[11,8],[26,16],[8,15],[27,7]].forEach(function (t) {
      set(t[0], t[1], 'T');
    });
    for (y = 6; y <= 17; y++) set(13, y, '~');
    set(13, 12, '=');                 /* hid a folyo folott (agon) */
    [[5,7],[20,6],[30,14],[6,17],[16,15],[24,20]].forEach(function (t) {
      set(t[0], t[1], '.');
    });
    /* kulso kor: x 4..31, y 4..19 */
    for (x = 4; x <= 31; x++) { set(x, 4, '='); set(x, 19, '='); }
    for (y = 4; y <= 19; y++) { set(4, y, '|'); set(31, y, '|'); }
    set(4, 4, '+'); set(31, 4, '+'); set(4, 19, '+'); set(31, 19, '+');
    /* ag: lefele x=18, aztan jobbra y=12 a kulso korre */
    for (y = 4; y <= 12; y++) set(18, y, '|');
    for (x = 18; x <= 31; x++) set(x, 12, '=');
    set(18, 4, '+');                  /* valto 1 */
    set(18, 12, '+');                 /* ag kanyar */
    set(31, 12, '+');                 /* valto 2 */
    /* allomasok: A(4,12) es D(18,8) rakodik, B(26,4) C(18,19) E(24,12) lerak */
    var loadSt = [[4, 12], [18, 8]];
    var unloadSt = [[26, 4], [18, 19], [24, 12]];
    loadSt.concat(unloadSt).forEach(function (s) { set(s[0], s[1], 'H'); });
    set(8, 4, '@');
    var rows = g.map(function (r) { return r.join(''); });
    var player = findChars(rows, '@')[0];
    rows = rows.map(function (r) { return r.replace('@', '='); });
    /* valtok: + cellak 2-nel tobb sin-szomszeddal */
    function isTrack(c) { return c === '=' || c === '|' || c === '+' || c === 'H'; }
    var junctions = [];
    findChars(rows, '+').forEach(function (j) {
      var n = 0;
      [[1,0],[-1,0],[0,1],[0,-1]].forEach(function (d) {
        var nx = j[0] + d[0], ny = j[1] + d[1];
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && isTrack(rows[ny][nx])) n++;
      });
      if (n > 2) junctions.push(j);
    });
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    a('game_start:');
    a('        move.w #' + (ox + player[0]) + ',vo_px');
    a('        move.w #' + (oy + player[1]) + ',vo_py');
    a('        move.w #1,vo_dx');
    a('        move.w #0,vo_dy');
    a('        move.w #0,vo_cargo');
    a('        move.w #0,vo_done_n');
    a('        move.w #0,vo_sw');
    a('        move.w #' + startSpeed + ',vo_spd');
    a('        move.w #0,vo_prev_fire');
    a('        move.w #0,vo_over');
    a('        move.w #0,vo_t');
    /* vagon-tortenet: a mozdony mogotti 3 cella */
    for (var wi = 0; wi < 3; wi++) {
      a('        move.w #' + (ox + player[0] - 1 - wi) + ',vo_hx+' + (wi * 2));
      a('        move.w #' + (oy + player[1]) + ',vo_hy+' + (wi * 2));
    }
    a('        jsr vo_setup');
    a('        move.w #1,vo_msg');
    a('        jsr vo_msg_draw');
    a('vo_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne vo_lose');
    a('        jsr hud_draw');
    a('        tst.w vo_st_dirty');
    a('        beq vo_st_skip');
    a('        move.w #0,vo_st_dirty');
    a('        jsr vo_status');
    a('vo_st_skip:');
    a('        jsr read_input');
    a('        move.w d0,vo_in');
    a('        andi.w #32,d0');
    a('        bne vo_quit');
    /* valto: tuz elere */
    a('        move.w vo_in,d0');
    a('        andi.w #80,d0');           /* tuz vagy RETURN */
    a('        beq vo_nofire');
    a('        tst.w vo_prev_fire');
    a('        bne vo_spdchk');
    a('        move.w #1,vo_prev_fire');
    a('        eori.w #1,vo_sw');
    a('        move.w #1,vo_st_dirty');
    a('        jsr vo_draw_junctions');
    a('        move.w #2,vo_msg');
    a('        jsr vo_msg_draw');
    a('        move.w #660,d0');
    a('        moveq #2,d1');
    a('        jsr beep');
    a('        bra vo_spdchk');
    a('vo_nofire: move.w #0,vo_prev_fire');
    /* sebesseg: fel/le */
    a('vo_spdchk:');
    a('        move.w vo_in,d0');
    a('        andi.w #1,d0');
    a('        beq vo_sp1');
    a('        cmpi.w #9,vo_spd');
    a('        bge vo_sp1');
    a('        addq.w #1,vo_spd');
    a('        move.w #1,vo_st_dirty');
    a('        move.w #10,d0');
    a('        jsr delay_frames');
    a('vo_sp1: move.w vo_in,d0');
    a('        andi.w #2,d0');
    a('        beq vo_tick');
    a('        cmpi.w #1,vo_spd');
    a('        ble vo_tick');
    a('        subq.w #1,vo_spd');
    a('        move.w #1,vo_st_dirty');
    a('        move.w #10,d0');
    a('        jsr delay_frames');
    a('vo_tick: addq.w #1,vo_t');
    a('        move.w #10,d0');
    a('        sub.w vo_spd,d0');         /* pace = 10 - sebesseg */
    a('        cmp.w vo_t,d0');
    a('        bgt vo_loop');
    a('        move.w #0,vo_t');
    a('        jsr vo_step');
    a('        cmpi.w #1,vo_over');
    a('        beq vo_win');
    a('        cmpi.w #2,vo_over');
    a('        beq vo_lose');
    a('        bra vo_loop');
    a('vo_win: moveq #1,d0');
    a('        rts');
    a('vo_lose: moveq #0,d0');
    a('        rts');
    a('vo_quit: moveq #2,d0');
    a('        rts');
    /* --- sin kovetes --- */
    a('vo_is_track:');                   /* d0 karakter -> d0 1/0 */
    a('        cmpi.b #61,d0');           /* = */
    a('        beq vo_it1');
    a('        cmpi.b #124,d0');          /* | */
    a('        beq vo_it1');
    a('        cmpi.b #43,d0');           /* + */
    a('        beq vo_it1');
    a('        cmpi.b #72,d0');           /* H */
    a('        beq vo_it1');
    a('        moveq #0,d0');
    a('        rts');
    a('vo_it1: moveq #1,d0');
    a('        rts');
    a('vo_check_dir:');                  /* vo_cdx/vo_cdy iranyban sin? -> d0 */
    a('        move.w vo_px,d0');
    a('        add.w vo_cdx,d0');
    a('        move.w d0,vo_cx');
    a('        move.w vo_py,d0');
    a('        add.w vo_cdy,d0');
    a('        move.w d0,vo_cy');
    a('        move.w vo_cx,d0');
    a('        move.w vo_cy,d1');
    a('        jsr map_get');
    a('        bra vo_is_track');
    a('vo_step:');
    /* egyenes jelolt */
    a('        move.w vo_dx,vo_cdx');
    a('        move.w vo_dy,vo_cdy');
    a('        jsr vo_check_dir');
    a('        move.w d0,vo_cs');
    /* bal kanyar: (dy,-dx) */
    a('        move.w vo_dy,vo_cdx');
    a('        move.w vo_dx,d0');
    a('        neg.w d0');
    a('        move.w d0,vo_cdy');
    a('        jsr vo_check_dir');
    a('        move.w d0,vo_cl');
    /* jobb kanyar: (-dy,dx) */
    a('        move.w vo_dy,d0');
    a('        neg.w d0');
    a('        move.w d0,vo_cdx');
    a('        move.w vo_dx,vo_cdy');
    a('        jsr vo_check_dir');
    a('        move.w d0,vo_cr');
    /* dontes */
    a('        tst.w vo_cs');
    a('        beq vo_turn_only');
    a('        tst.w vo_cl');
    a('        bne vo_junction');
    a('        tst.w vo_cr');
    a('        bne vo_junction');
    a('        bra vo_go_straight');
    a('vo_junction:');
    a('        tst.w vo_sw');
    a('        beq vo_go_straight');
    a('        tst.w vo_cl');
    a('        bne vo_go_left');
    a('        bra vo_go_right');
    a('vo_turn_only:');
    a('        tst.w vo_cl');
    a('        bne vo_go_left');
    a('        tst.w vo_cr');
    a('        bne vo_go_right');
    a('        move.w #2,vo_over');       /* kisiklott (nem fordulhat elo) */
    a('        move.w #3,vo_msg');
    a('        jsr vo_msg_draw');
    a('        jsr sfx_noise');
    a('        rts');
    a('vo_go_left:');
    a('        move.w vo_dy,vo_ndx');
    a('        move.w vo_dx,d0');
    a('        neg.w d0');
    a('        move.w d0,vo_ndy');
    a('        bra vo_move');
    a('vo_go_right:');
    a('        move.w vo_dy,d0');
    a('        neg.w d0');
    a('        move.w d0,vo_ndx');
    a('        move.w vo_dx,vo_ndy');
    a('        bra vo_move');
    a('vo_go_straight:');
    a('        move.w vo_dx,vo_ndx');
    a('        move.w vo_dy,vo_ndy');
    a('vo_move:');
    /* regi vonat torlese */
    a('        move.w vo_px,d0');
    a('        move.w vo_py,d1');
    a('        jsr cell_draw');
    a('        move.w #0,vo_i');
    a('vo_erl: move.w vo_i,d0');
    a('        cmpi.w #3,d0');
    a('        bge vo_erd');
    a('        lsl.w #1,d0');
    a('        lea vo_hx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea vo_hy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.w d1,d0');
    a('        move.w d2,d1');
    a('        jsr cell_draw');
    a('        addq.w #1,vo_i');
    a('        bra vo_erl');
    a('vo_erd:');
    /* tortenet lepes: hx[2]=hx[1], hx[1]=hx[0], hx[0]=regi fej */
    a('        move.w vo_hx+2,vo_hx+4');
    a('        move.w vo_hy+2,vo_hy+4');
    a('        move.w vo_hx,vo_hx+2');
    a('        move.w vo_hy,vo_hy+2');
    a('        move.w vo_px,vo_hx');
    a('        move.w vo_py,vo_hy');
    a('        move.w vo_ndx,vo_dx');
    a('        move.w vo_ndy,vo_dy');
    a('        move.w vo_px,d0');
    a('        add.w vo_dx,d0');
    a('        move.w d0,vo_px');
    a('        move.w vo_py,d0');
    a('        add.w vo_dy,d0');
    a('        move.w d0,vo_py');
    a('        jsr vo_draw_junctions');
    a('        jsr vo_draw_train');
    /* allomas? */
    a('        move.w vo_px,d0');
    a('        move.w vo_py,d1');
    a('        jsr map_get');
    a('        cmpi.b #72,d0');
    a('        bne vo_sdone');
    loadSt.forEach(function (s, i) {
      a('        cmpi.w #' + (ox + s[0]) + ',vo_px');
      a('        bne vo_ld' + i);
      a('        cmpi.w #' + (oy + s[1]) + ',vo_py');
      a('        beq vo_load');
      a('vo_ld' + i + ':');
    });
    unloadSt.forEach(function (s, i) {
      a('        cmpi.w #' + (ox + s[0]) + ',vo_px');
      a('        bne vo_ul' + i);
      a('        cmpi.w #' + (oy + s[1]) + ',vo_py');
      a('        beq vo_unload');
      a('vo_ul' + i + ':');
    });
    a('vo_sdone: rts');
    a('vo_load:');
    a('        move.w #1,vo_st_dirty');
    a('        cmpi.w #3,vo_cargo');
    a('        bge vo_full');
    a('        addq.w #1,vo_cargo');
    a('        addi.l #10,score');
    a('        move.w #4,vo_msg');
    a('        bra vo_stop');
    a('vo_full: move.w #5,vo_msg');
    a('        bra vo_stop');
    a('vo_unload:');
    a('        move.w #1,vo_st_dirty');
    a('        tst.w vo_cargo');
    a('        beq vo_empty');
    a('        move.w vo_cargo,d0');
    a('        add.w vo_done_n,d0');
    a('        move.w d0,vo_done_n');
    a('        move.w #0,vo_cargo');
    a('        addi.l #50,score');
    a('        move.w #6,vo_msg');
    a('        jsr vo_stop');
    a('        move.w vo_done_n,d0');
    a('        cmpi.w #' + cargoGoal + ',d0');
    a('        blt vo_sdone2');
    a('        addi.l #200,score');
    a('        move.w #1,vo_over');
    a('vo_sdone2: rts');
    a('vo_empty: move.w #7,vo_msg');
    a('vo_stop: jsr vo_msg_draw');
    a('        jsr vo_draw_train');
    a('        move.w #523,d0');
    a('        moveq #4,d1');
    a('        jsr beep');
    a('        move.w #30,d0');
    a('        jsr delay_frames');
    a('        rts');
    /* --- rajzolas --- */
    a('vo_draw_train:');
    a('        move.w #0,vo_i');
    a('vo_dtl: move.w vo_i,d0');
    a('        cmpi.w #3,d0');
    a('        bge vo_dthead');
    a('        lsl.w #1,d0');
    a('        lea vo_hx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea vo_hy,a0');
    a('        move.w (a0,d0.w),d2');
    a('        move.b #79,d0');           /* O vagon */
    a('        tst.w vo_i');
    a('        bne vo_dt1');
    a('        tst.w vo_cargo');
    a('        beq vo_dt1');
    a('        move.b #36,d0');           /* $ = rakott vagon */
    a('vo_dt1: moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,vo_i');
    a('        bra vo_dtl');
    a('vo_dthead:');
    a('        move.b #64,d0');
    a('        move.w vo_px,d1');
    a('        move.w vo_py,d2');
    a('        moveq #14,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('vo_draw_junctions:');
    junctions.forEach(function (j, i) {
      a('        cmpi.w #' + (ox + j[0]) + ',vo_px');
      a('        bne vo_dj' + i);
      a('        cmpi.w #' + (oy + j[1]) + ',vo_py');
      a('        beq vo_djskip' + i);
      a('vo_dj' + i + ':');
      a('        move.b #43,d0');
      a('        move.w #' + (ox + j[0]) + ',d1');
      a('        move.w #' + (oy + j[1]) + ',d2');
      a('        moveq #5,d3');
      a('        tst.w vo_sw');
      a('        beq vo_djc' + i);
      a('        moveq #4,d3');
      a('vo_djc' + i + ': moveq #0,d4');
      a('        jsr put_char');
      a('vo_djskip' + i + ':');
    });
    a('        rts');
    a('vo_status:');
    a('        lea vo_sblank,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        lea vo_scargo,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        move.w vo_cargo,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea vo_scap,a0');
    a('        move.w #11,d1');
    a('        moveq #1,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        lea vo_sdeliv,a0');
    a('        move.w #13,d1');
    a('        moveq #1,d2');
    a('        moveq #5,d3');
    a('        jsr print_at');
    a('        move.w vo_done_n,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea vo_ssw,a0');
    a('        move.w #27,d1');
    a('        moveq #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        tst.w vo_sw');
    a('        beq vo_ss0');
    a('        lea vo_ssw1,a0');
    a('        bra vo_ss1');
    a('vo_ss0: lea vo_ssw0,a0');
    a('vo_ss1: move.w #33,d1');
    a('        moveq #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        lea vo_sspd,a0');
    a('        moveq #1,d1');
    a('        move.w #28,d2');
    a('        moveq #10,d3');
    a('        jsr print_at');
    a('        move.w vo_spd,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        lea vo_sgoal,a0');
    a('        move.w #14,d1');
    a('        move.w #28,d2');
    a('        moveq #2,d3');
    a('        bra print_at');
    a('vo_msg_draw:');
    a('        lea vo_sblank,a0');
    a('        moveq #1,d1');
    a('        move.w #29,d2');
    a('        moveq #1,d3');
    a('        jsr print_at');
    a('        cmpi.w #1,vo_msg');
    a('        bne vo_md2');
    a('        lea vo_m1,a0');
    a('        bra vo_mdp');
    a('vo_md2: cmpi.w #2,vo_msg');
    a('        bne vo_md3');
    a('        lea vo_m2,a0');
    a('        bra vo_mdp');
    a('vo_md3: cmpi.w #3,vo_msg');
    a('        bne vo_md4');
    a('        lea vo_m3,a0');
    a('        bra vo_mdp');
    a('vo_md4: cmpi.w #4,vo_msg');
    a('        bne vo_md5');
    a('        lea vo_m4,a0');
    a('        bra vo_mdp');
    a('vo_md5: cmpi.w #5,vo_msg');
    a('        bne vo_md6');
    a('        lea vo_m5,a0');
    a('        bra vo_mdp');
    a('vo_md6: cmpi.w #6,vo_msg');
    a('        bne vo_md7');
    a('        lea vo_m6,a0');
    a('        bra vo_mdp');
    a('vo_md7: lea vo_m7,a0');
    a('vo_mdp: move.w #29,d2');
    a('        moveq #2,d3');
    a('        bra print_center');
    a('vo_setup:');
    a('        move.w #1,vo_st_dirty');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        lea vo_map,a0');
    a('        move.w #' + W + ',d0');
    a('        move.w #' + H + ',d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        jsr vo_draw_junctions');
    a('        jsr vo_draw_train');
    a('        lea vo_help,a0');
    a('        move.w #30,d2');
    a('        moveq #1,d3');
    a('        bra print_center');
    str('vo_sblank', '                                      ');
    str('vo_scargo', 'RAKOMANY ');
    str('vo_sdeliv', 'LESZALLITVA ');
    str('vo_ssw', 'VALTO:');
    str('vo_scap', '/3');
    str('vo_ssw0', 'EGYEN');
    str('vo_ssw1', 'KANYAR');
    str('vo_sspd', 'SEBESSEG ');
    str('vo_sgoal', 'CEL: ' + cargoGoal + ' RAKOMANY');
    str('vo_help', 'SPACE = VALTO, FEL/LE = SEBESSEG');
    str('vo_m1', 'H ALLOMAS: RAKODJ FEL, SZALLITS LE!');
    str('vo_m2', 'VALTO ATALLITVA.');
    str('vo_m3', 'KISIKLOTT A VONAT!');
    str('vo_m4', 'FELRAKODTAL EGY RAKOMANYT.');
    str('vo_m5', 'TELE A VONAT (3 RAKOMANY).');
    str('vo_m6', 'LERAKODTAL! UJABB PONT.');
    str('vo_m7', 'URESEN ERKEZTEL AZ ALLOMASRA.');
    a('        even');
    mapAsm('vo_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('vo_px: dc.w 0');
    a('vo_py: dc.w 0');
    a('vo_dx: dc.w 1');
    a('vo_dy: dc.w 0');
    a('vo_ndx: dc.w 0');
    a('vo_ndy: dc.w 0');
    a('vo_cdx: dc.w 0');
    a('vo_cdy: dc.w 0');
    a('vo_cx: dc.w 0');
    a('vo_cy: dc.w 0');
    a('vo_cs: dc.w 0');
    a('vo_cl: dc.w 0');
    a('vo_cr: dc.w 0');
    a('vo_in: dc.w 0');
    a('vo_t: dc.w 0');
    a('vo_i: dc.w 0');
    a('vo_cargo: dc.w 0');
    a('vo_done_n: dc.w 0');
    a('vo_sw: dc.w 0');
    a('vo_spd: dc.w 5');
    a('vo_prev_fire: dc.w 0');
    a('vo_msg: dc.w 0');
    a('vo_over: dc.w 0');
    a('vo_st_dirty: dc.w 1');
    a('vo_hx: ds.w 3');
    a('vo_hy: ds.w 3');
    return buildGame(P, 'Vonat sinpalyan valtokkal, allomasi rakodassal es rakomany-cellel',
      ['SZALLITS LE ' + cargoGoal + ' RAKOMANYT!', 'SPACE = VALTO A + ELAGAZASNAL',
       'FEL/LE = SEBESSEG'],
      L);
  }

  /* ================================================================
     Amiga vázak C csoport: openttd / settlers / naptar /
     szovegszerkeszto. Beillesztendő az amigagen.js-be a
     GLOBAL_OPTS elé; csak az ott elérhető segédeket használja
     (params, clampInt, cleanText, optObj, optOn, optNum, pace,
     mapAsm, findChars, buildGame) és a közös motor címkéit.
     ASM címke-prefixek: ot_ / se_ / na_ / ed_.
     ================================================================ */

  /* ---------------- OpenTTD-szerű közlekedési tycoon ----------------
     Rács-térkép sprite-kurzorral, építés számbillentyűkkel
     (1 út, 2 sín, 3 állomás, 4 ház, 5 gyár, 6 új vonat, 0 bontás).
     A vonatok a sínen közlekednek az állomások között: az egyiken
     rakományt vesznek fel, a másikon pénzért leadják. A házak és
     gyárak adót is fizetnek, a vonatok fenntartása levonódik.
     Opciók: goal = elérendő pénzösszeg (szám vagy {money:n}),
             vehicles = induló vonatok száma (1-4).
     score = pénz, lives = vonatok száma, timer_on = 1. */
  function tplOpenttd(p) {
    var P = params(p, 'OPENTTD');
    var o = optObj(p, ['goal', 'vehicles']);
    var goal = 1500;
    if (o.goal && typeof o.goal === 'object' && o.goal.money != null)
      goal = clampInt(o.goal.money, 1500, 300, 9999);
    else goal = optNum(o.goal, 1500, 300, 9999);
    var vehicles = optNum(o.vehicles, 1, 1, 4);
    var ox = 2, oy = 3, mw = 36, mh = 22, railY = 10;
    /* térkép: ' ' üres, T fa, ~ víz, ^ hegy, + út, = sín,
       S állomás, H ház, F gyár */
    var grid = [];
    var x, y;
    for (y = 0; y < mh; y++) {
      var row = [];
      for (x = 0; x < mw; x++) {
        var c = ' ';
        if ((x * 7 + y * 13) % 17 === 0) c = 'T';
        if ((x * 5 + y * 11) % 23 === 0) c = '^';
        if (x === 26 && y !== railY) c = '~';       /* folyó */
        if (x === 27 && y > 14) c = '~';
        row.push(c);
      }
      grid.push(row);
    }
    for (x = 4; x <= 31; x++) grid[railY][x] = '=';
    grid[railY][4] = 'S'; grid[railY][31] = 'S';
    [[3, 8], [4, 8], [5, 8], [3, 9], [5, 9]].forEach(function (h) {
      grid[h[1]][h[0]] = 'H';
    });
    [[30, 8], [32, 8], [31, 9]].forEach(function (f) {
      grid[f[1]][f[0]] = 'F';
    });
    for (x = 3; x <= 32; x++) if (grid[12][x] === ' ') grid[12][x] = '+';
    for (y = 9; y <= 12; y++) {
      if (grid[y][4] === ' ') grid[y][4] = '+';
      if (grid[y][31] === ' ') grid[y][31] = '+';
    }
    var rows = grid.map(function (r) { return r.join(''); });
    var houses0 = findChars(rows, 'H').length;
    var factories0 = findChars(rows, 'F').length;
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    function pat(label, px, py, col) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + px + ',d1');
      a('        move.w #' + py + ',d2');
      a('        moveq #' + col + ',d3');
      a('        jsr print_at');
    }
    function pstr(label) {
      a('        lea ' + label + ',a0');
      a('        jsr print_str');
    }
    function pnumW(v) {
      a('        move.w ' + v + ',d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    function setMsg(label, hasNum) {
      a('        lea ' + label + ',a0');
      a('        move.l a0,ot_msgptr');
      a('        move.w #' + (hasNum ? 1 : 0) + ',ot_msgnum_on');
      a('        move.w #1,ot_dirty');
    }
    function clearRow(py) {
      a('        move.w #0,bl_x');
      a('        move.w #' + (py * 8) + ',bl_y');
      a('        move.w #20,bl_w');
      a('        move.w #8,bl_h');
      a('        move.w #0,bl_col');
      a('        jsr blit_rect');
    }
    var buildKeys = [
      [1, 0x01, '+', 10, 'ot_m_road'],
      [2, 0x02, '=', 20, 'ot_m_rail'],
      [3, 0x03, 'S', 150, 'ot_m_station'],
      [4, 0x04, 'H', 80, 'ot_m_house'],
      [5, 0x05, 'F', 200, 'ot_m_factory'],
      [0, 0x0A, ' ', 5, 'ot_m_demolish']
    ];
    a('game_start:');
    a('        move.w #1,timer_on');
    a('        move.l #600,score');          /* induló pénz */
    a('        move.w #' + vehicles + ',lives');
    a('        jsr ot_setup');
    a('ot_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne ot_lose');
    /* HUD csak változáskor vagy fél másodpercenként (idő) */
    a('        addq.w #1,ot_hud_t');
    a('        tst.w ot_dirty');
    a('        bne ot_redraw');
    a('        cmpi.w #25,ot_hud_t');
    a('        blt ot_nodirty');
    a('ot_redraw: move.w #0,ot_hud_t');
    a('        move.w #0,ot_dirty');
    clearRow(0);
    a('        jsr hud_draw');
    a('        jsr ot_status');
    a('ot_nodirty: jsr read_input');
    a('        move.w d0,ot_in');
    a('        andi.w #32,d0');
    a('        bne ot_quit');
    /* kurzor mozgás ütemezve */
    a('        tst.w ot_cd');
    a('        beq ot_move');
    a('        subq.w #1,ot_cd');
    a('        bra ot_buildkeys');
    a('ot_move: move.w ot_cx,ot_nx');
    a('        move.w ot_cy,ot_ny');
    a('        move.w ot_in,d0');
    a('        andi.w #1,d0');
    a('        beq ot_mv1');
    a('        subq.w #1,ot_ny');
    a('ot_mv1: move.w ot_in,d0');
    a('        andi.w #2,d0');
    a('        beq ot_mv2');
    a('        addq.w #1,ot_ny');
    a('ot_mv2: move.w ot_in,d0');
    a('        andi.w #4,d0');
    a('        beq ot_mv3');
    a('        subq.w #1,ot_nx');
    a('ot_mv3: move.w ot_in,d0');
    a('        andi.w #8,d0');
    a('        beq ot_mv4');
    a('        addq.w #1,ot_nx');
    a('ot_mv4: move.w ot_nx,d0');
    a('        cmpi.w #' + ox + ',d0');
    a('        bge ot_mv5');
    a('        move.w #' + ox + ',ot_nx');
    a('ot_mv5: move.w ot_nx,d0');
    a('        cmpi.w #' + (ox + mw - 1) + ',d0');
    a('        ble ot_mv6');
    a('        move.w #' + (ox + mw - 1) + ',ot_nx');
    a('ot_mv6: move.w ot_ny,d0');
    a('        cmpi.w #' + oy + ',d0');
    a('        bge ot_mv7');
    a('        move.w #' + oy + ',ot_ny');
    a('ot_mv7: move.w ot_ny,d0');
    a('        cmpi.w #' + (oy + mh - 1) + ',d0');
    a('        ble ot_mv8');
    a('        move.w #' + (oy + mh - 1) + ',ot_ny');
    a('ot_mv8: move.w ot_nx,d0');
    a('        cmp.w ot_cx,d0');
    a('        bne ot_mvdone');
    a('        move.w ot_ny,d0');
    a('        cmp.w ot_cy,d0');
    a('        beq ot_buildkeys');
    a('ot_mvdone: move.w ot_nx,ot_cx');
    a('        move.w ot_ny,ot_cy');
    a('        move.w ot_pace,ot_cd');
    a('        jsr ot_cursor');
    /* építő billentyűk */
    a('ot_buildkeys: jsr ot_scan_build');
    /* vonatok ütemezve */
    a('        addq.w #1,ot_tt');
    a('        move.w ot_tt,d0');
    a('        cmp.w ot_tpace,d0');
    a('        blt ot_tax');
    a('        move.w #0,ot_tt');
    a('        jsr ot_trains');
    /* adó / fenntartás 250 képkockánként */
    a('ot_tax: addq.w #1,ot_tax_t');
    a('        cmpi.w #250,ot_tax_t');
    a('        blt ot_check');
    a('        move.w #0,ot_tax_t');
    a('        move.w ot_houses,d0');
    a('        mulu #2,d0');
    a('        move.w ot_factories,d1');
    a('        mulu #5,d1');
    a('        add.w d1,d0');
    a('        move.w ot_vehicles,d1');
    a('        mulu #8,d1');
    a('        sub.w d1,d0');
    a('        move.w d0,ot_income');
    a('        ext.l d0');
    a('        add.l d0,score');
    a('        tst.w ot_income');
    a('        blt ot_taxneg');
    a('        move.w ot_income,ot_msgnum');
    setMsg('ot_m_tax', true);
    a('        bra ot_check');
    a('ot_taxneg: move.w ot_income,d0');
    a('        neg.w d0');
    a('        move.w d0,ot_msgnum');
    setMsg('ot_m_upkeep', true);
    a('ot_check: move.l score,d0');
    a('        cmpi.l #' + goal + ',d0');
    a('        bge ot_win');
    a('        tst.l score');
    a('        blt ot_lose');
    a('        bra ot_loop');
    a('ot_win: jsr sprite_hide');
    a('        moveq #1,d0');
    a('        rts');
    a('ot_lose: jsr sprite_hide');
    a('        moveq #0,d0');
    a('        rts');
    a('ot_quit: jsr sprite_hide');
    a('        moveq #2,d0');
    a('        rts');
    /* --- kurzor sprite a cella közepére --- */
    a('ot_cursor: move.w ot_cx,d0');
    a('        lsl.w #3,d0');
    a('        subi.w #4,d0');
    a('        move.w ot_cy,d1');
    a('        lsl.w #3,d1');
    a('        subi.w #4,d1');
    a('        bra sprite_set');
    /* --- építő billentyűk vizsgálata --- */
    /* megjegyzés: a motor key_down-ja poll_kbd után d0-t olvas,
       de poll_kbd felülírja d0-t, ezért itt (mint a számológépben)
       poll_kbd + keystate közvetlenül szerepel */
    a('ot_scan_build: jsr poll_kbd');
    a('        lea keystate,a0');
    buildKeys.forEach(function (k) {
      a('        tst.b $' + k[1].toString(16).toUpperCase() + '(a0)');
      a('        bne ot_bk' + k[0]);
    });
    a('        tst.b $06(a0)');               /* 6 = új vonat */
    a('        bne ot_buytrain');
    a('        move.w #-1,ot_pbkey');
    a('        rts');
    buildKeys.forEach(function (k) {
      a('ot_bk' + k[0] + ': move.w #' + k[0] + ',ot_bkey');
      a('        move.w #' + k[2].charCodeAt(0) + ',ot_bch');
      a('        move.w #' + k[3] + ',ot_cost');
      a('        lea ' + k[4] + ',a0');
      a('        move.l a0,ot_bmsg');
      a('        bra ot_build');
    });
    /* építés közös része; lenyomva tartva + kurzort mozgatva
       húzható az út/sín, egy helyben nem ismétlődik */
    a('ot_build: move.w ot_bkey,d0');
    a('        cmp.w ot_pbkey,d0');
    a('        bne ot_bgo');
    a('        move.w ot_cx,d0');
    a('        cmp.w ot_pbx,d0');
    a('        bne ot_bgo');
    a('        move.w ot_cy,d0');
    a('        cmp.w ot_pby,d0');
    a('        beq ot_bret');
    a('ot_bgo: move.w ot_bkey,ot_pbkey');
    a('        move.w ot_cx,ot_pbx');
    a('        move.w ot_cy,ot_pby');
    a('        move.w ot_cx,d0');
    a('        move.w ot_cy,d1');
    a('        jsr map_get');
    a('        move.w d0,ot_cell');
    a('        tst.w ot_bkey');
    a('        beq ot_demolish');
    a('        move.w ot_cell,d0');
    a('        cmp.w ot_bch,d0');
    a('        beq ot_bret');                  /* már ilyen van ott */
    a('        cmpi.w #126,ot_cell');         /* ~ víz */
    a('        beq ot_bbadplace');
    a('        cmpi.w #94,ot_cell');          /* ^ hegy */
    a('        beq ot_bbadplace');
    a('        cmpi.w #32,ot_cell');          /* üres: mehet */
    a('        beq ot_bpay');
    a('        cmpi.w #84,ot_cell');          /* T fa: irtható */
    a('        beq ot_bpay');
    /* foglalt cella: csak út<->sín csere és állomás sínre/útra */
    a('        cmpi.w #3,ot_bkey');
    a('        beq ot_bstation');
    a('        cmpi.w #2,ot_bkey');
    a('        beq ot_bswap');
    a('        cmpi.w #1,ot_bkey');
    a('        beq ot_bswap');
    a('        bra ot_boccupied');
    a('ot_bstation: cmpi.w #61,ot_cell');     /* = sín */
    a('        beq ot_bpay');
    a('        cmpi.w #43,ot_cell');          /* + út */
    a('        beq ot_bpay');
    a('        bra ot_boccupied');
    a('ot_bswap: cmpi.w #61,ot_cell');
    a('        beq ot_bpay');
    a('        cmpi.w #43,ot_cell');
    a('        beq ot_bpay');
    a('        bra ot_boccupied');
    a('ot_bpay: move.l score,d0');
    a('        move.w ot_cost,d1');
    a('        andi.l #$FFFF,d1');
    a('        cmp.l d1,d0');
    a('        blt ot_bnomoney');
    a('        sub.l d1,score');
    a('        cmpi.w #4,ot_bkey');
    a('        bne ot_bp1');
    a('        addq.w #1,ot_houses');
    a('ot_bp1: cmpi.w #5,ot_bkey');
    a('        bne ot_bp2');
    a('        addq.w #1,ot_factories');
    a('ot_bp2: cmpi.w #3,ot_bkey');
    a('        bne ot_bp3');
    a('        addq.w #1,ot_stations');
    a('ot_bp3: move.w ot_cx,d0');
    a('        move.w ot_cy,d1');
    a('        move.w ot_bch,d2');
    a('        jsr map_set');
    a('        jsr sfx_hit');
    a('        move.l ot_bmsg,ot_msgptr');
    a('        move.w #0,ot_msgnum_on');
    a('        move.w #1,ot_dirty');
    a('ot_bret: rts');
    a('ot_bbadplace: jsr sfx_bad');
    setMsg('ot_m_badplace', false);
    a('        rts');
    a('ot_boccupied: jsr sfx_bad');
    setMsg('ot_m_occupied', false);
    a('        rts');
    a('ot_bnomoney: jsr sfx_bad');
    setMsg('ot_m_nomoney', false);
    a('        rts');
    a('ot_demolish: cmpi.w #32,ot_cell');
    a('        beq ot_bret');
    a('        cmpi.w #126,ot_cell');
    a('        beq ot_bret');
    a('        cmpi.w #94,ot_cell');
    a('        beq ot_bret');
    a('        cmpi.w #84,ot_cell');
    a('        beq ot_bret');
    a('        move.l score,d0');
    a('        move.w ot_cost,d1');
    a('        andi.l #$FFFF,d1');
    a('        cmp.l d1,d0');
    a('        blt ot_bnomoney');
    a('        sub.l d1,score');
    a('        cmpi.w #72,ot_cell');          /* H */
    a('        bne ot_dm1');
    a('        subq.w #1,ot_houses');
    a('ot_dm1: cmpi.w #70,ot_cell');           /* F */
    a('        bne ot_dm2');
    a('        subq.w #1,ot_factories');
    a('ot_dm2: cmpi.w #83,ot_cell');           /* S */
    a('        bne ot_dm3');
    a('        subq.w #1,ot_stations');
    a('ot_dm3: move.w ot_cx,d0');
    a('        move.w ot_cy,d1');
    a('        move.w #32,d2');
    a('        jsr map_set');
    a('        jsr sfx_noise');
    a('        move.l ot_bmsg,ot_msgptr');
    a('        move.w #0,ot_msgnum_on');
    a('        move.w #1,ot_dirty');
    a('        rts');
    /* új vonat vásárlása az A állomásnál */
    a('ot_buytrain: cmpi.w #4,ot_vehicles');
    a('        bge ot_btmax');
    a('        move.w ot_cx,d0');              /* egy helyben tartva ne ismételjen */
    a('        cmp.w ot_pbx,d0');
    a('        bne ot_btgo');
    a('        cmpi.w #6,ot_pbkey');
    a('        beq ot_bret');
    a('ot_btgo: move.w #6,ot_pbkey');
    a('        move.w ot_cx,ot_pbx');
    a('        move.w ot_cy,ot_pby');
    a('        move.l score,d0');
    a('        cmpi.l #300,d0');
    a('        blt ot_bnomoney');
    a('        subi.l #300,score');
    a('        move.w ot_vehicles,d0');
    a('        lsl.w #1,d0');
    a('        move.w d0,ot_idx');
    a('        lea ot_tx,a0');
    a('        move.w #' + (ox + 4) + ',d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea ot_ty,a0');
    a('        move.w #' + (oy + railY) + ',d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea ot_tdir,a0');
    a('        move.w #1,(a0,d0.w)');
    a('        lea ot_tcargo,a0');
    a('        move.w #0,(a0,d0.w)');
    a('        addq.w #1,ot_vehicles');
    a('        move.w ot_vehicles,lives');
    a('        jsr sfx_win');
    setMsg('ot_m_newtrain', false);
    a('        rts');
    a('ot_btmax: jsr sfx_bad');
    setMsg('ot_m_maxtrain', false);
    a('        rts');
    /* --- vonatok: törlés, mozgás, rajzolás --- */
    a('ot_trains: move.w #0,ot_i');
    a('ot_tr_erase: move.w ot_i,d0');
    a('        cmp.w ot_vehicles,d0');
    a('        bge ot_tr_moveall');
    a('        lsl.w #1,d0');
    a('        move.w d0,ot_idx');
    a('        lea ot_tx,a0');
    a('        move.w (a0,d0.w),d0');
    a('        lea ot_ty,a0');
    a('        move.w ot_idx,d1');
    a('        move.w (a0,d1.w),d1');
    a('        jsr cell_draw');
    a('        addq.w #1,ot_i');
    a('        bra ot_tr_erase');
    a('ot_tr_moveall: move.w #0,ot_i');
    a('ot_tr_loop: move.w ot_i,d0');
    a('        cmp.w ot_vehicles,d0');
    a('        bge ot_tr_drawall');
    a('        lsl.w #1,d0');
    a('        move.w d0,ot_idx');
    a('        lea ot_tx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w d1,ot_vx');
    a('        lea ot_ty,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w d1,ot_vy');
    a('        lea ot_tdir,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w d1,ot_vdir');
    a('        lea ot_tcargo,a0');
    a('        move.w (a0,d0.w),d1');
    a('        move.w d1,ot_vcargo');
    a('        jsr ot_train_step');
    a('        move.w ot_idx,d0');
    a('        lea ot_tx,a0');
    a('        move.w ot_vx,(a0,d0.w)');
    a('        lea ot_ty,a0');
    a('        move.w ot_vy,(a0,d0.w)');
    a('        lea ot_tdir,a0');
    a('        move.w ot_vdir,(a0,d0.w)');
    a('        lea ot_tcargo,a0');
    a('        move.w ot_vcargo,(a0,d0.w)');
    a('        addq.w #1,ot_i');
    a('        bra ot_tr_loop');
    a('ot_tr_drawall: move.w #0,ot_i');
    a('ot_tr_draw: move.w ot_i,d0');
    a('        cmp.w ot_vehicles,d0');
    a('        bge ot_tr_done');
    a('        lsl.w #1,d0');
    a('        move.w d0,ot_idx');
    a('        lea ot_tx,a0');
    a('        move.w (a0,d0.w),d1');
    a('        lea ot_ty,a0');
    a('        move.w ot_idx,d2');
    a('        move.w (a0,d2.w),d2');
    a('        move.b #64,d0');                /* @ vonat */
    a('        moveq #14,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,ot_i');
    a('        bra ot_tr_draw');
    a('ot_tr_done: rts');
    /* egy vonat lépése: ot_vx/ot_vy/ot_vdir/ot_vcargo */
    a('ot_train_step: move.w ot_vx,d0');
    a('        add.w ot_vdir,d0');
    a('        move.w d0,ot_vnx');
    a('        move.w ot_vy,d1');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');               /* = sín */
    a('        beq ot_ts_go');
    a('        cmpi.b #83,d0');               /* S állomás */
    a('        beq ot_ts_go');
    /* zsákutca / felszedett sín: fordulj meg */
    a('        move.w ot_vdir,d0');
    a('        neg.w d0');
    a('        move.w d0,ot_vdir');
    a('        move.w ot_vx,d0');
    a('        add.w ot_vdir,d0');
    a('        move.w d0,ot_vnx');
    a('        move.w ot_vy,d1');
    a('        jsr map_get');
    a('        cmpi.b #61,d0');
    a('        beq ot_ts_go');
    a('        cmpi.b #83,d0');
    a('        beq ot_ts_go');
    a('        rts');                          /* mindkét irány zárva: áll */
    a('ot_ts_go: move.w ot_vnx,ot_vx');
    a('        move.w ot_vx,d0');
    a('        move.w ot_vy,d1');
    a('        jsr map_get');
    a('        cmpi.b #83,d0');
    a('        bne ot_ts_ret');
    /* állomás: leadás vagy rakodás, majd irányváltás */
    a('        tst.w ot_vcargo');
    a('        beq ot_ts_load');
    a('        move.w ot_houses,d0');
    a('        mulu #4,d0');
    a('        move.w ot_factories,d1');
    a('        mulu #8,d1');
    a('        add.w d1,d0');
    a('        addi.w #25,d0');
    a('        move.w d0,ot_msgnum');
    a('        andi.l #$FFFF,d0');
    a('        add.l d0,score');
    a('        move.w #0,ot_vcargo');
    a('        jsr sfx_hit');
    setMsg('ot_m_delivery', true);
    a('        bra ot_ts_turn');
    a('ot_ts_load: move.w #1,ot_vcargo');
    setMsg('ot_m_loading', false);
    a('ot_ts_turn: move.w ot_vdir,d0');
    a('        neg.w d0');
    a('        move.w d0,ot_vdir');
    a('ot_ts_ret: rts');
    /* --- státuszsorok --- */
    a('ot_status:');
    clearRow(1);
    pat('ot_s_goal', 1, 1, 2);
    a('        move.w #' + goal + ',d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    pstr('ot_s_houses'); pnumW('ot_houses');
    pstr('ot_s_factories'); pnumW('ot_factories');
    pstr('ot_s_stations'); pnumW('ot_stations');
    clearRow(25);
    a('        move.l ot_msgptr,a0');
    a('        move.w #1,d1');
    a('        move.w #25,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        tst.w ot_msgnum_on');
    a('        beq ot_st_done');
    pnumW('ot_msgnum');
    a('ot_st_done: rts');
    /* --- beállítás --- */
    a('ot_setup: jsr cls');
    a('        jsr bg_draw');
    a('        lea ot_map,a0');
    a('        move.w #' + mw + ',d0');
    a('        move.w #' + mh + ',d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr map_draw');
    a('        move.w #' + (ox + 10) + ',ot_cx');
    a('        move.w #' + (oy + 5) + ',ot_cy');
    a('        move.w #0,ot_cd');
    a('        move.w #0,ot_tt');
    a('        move.w #0,ot_tax_t');
    a('        move.w #-1,ot_pbkey');
    a('        move.w #' + houses0 + ',ot_houses');
    a('        move.w #' + factories0 + ',ot_factories');
    a('        move.w #2,ot_stations');
    a('        move.w #' + vehicles + ',ot_vehicles');
    a('        lea ot_m_start,a0');
    a('        move.l a0,ot_msgptr');
    a('        move.w #0,ot_msgnum_on');
    a('        move.w #1,ot_dirty');
    /* vonatok induló helye a kész sínen */
    a('        move.w #0,ot_i');
    a('ot_su_loop: move.w ot_i,d0');
    a('        cmp.w ot_vehicles,d0');
    a('        bge ot_su_help');
    a('        move.w d0,ot_idx');
    a('        lsl.w #1,d0');
    a('        move.w d0,ot_idx2');
    a('        move.w ot_i,d1');
    a('        mulu #7,d1');
    a('        addi.w #' + (ox + 8) + ',d1');
    a('        lea ot_tx,a0');
    a('        move.w ot_idx2,d0');
    a('        move.w d1,(a0,d0.w)');
    a('        lea ot_ty,a0');
    a('        move.w #' + (oy + railY) + ',d1');
    a('        move.w d1,(a0,d0.w)');
    a('        lea ot_tdir,a0');
    a('        move.w ot_i,d1');
    a('        andi.w #1,d1');
    a('        beq ot_su_dir');
    a('        move.w #-1,(a0,d0.w)');
    a('        bra ot_su_cargo');
    a('ot_su_dir: move.w #1,(a0,d0.w)');
    a('ot_su_cargo: lea ot_tcargo,a0');
    a('        move.w ot_i,d1');
    a('        andi.w #1,d1');
    a('        move.w d1,(a0,d0.w)');
    a('        addq.w #1,ot_i');
    a('        bra ot_su_loop');
    a('ot_su_help:');
    pat('ot_help1', 1, 27, 2);
    pat('ot_help2', 1, 28, 2);
    pat('ot_help3', 1, 29, 2);
    a('        jsr ot_trains');               /* vonatok első rajzolása */
    a('        jsr ot_status');
    a('        move.w #0,ot_dirty');
    a('        bra ot_cursor');
    str('ot_s_goal', 'CEL ');
    str('ot_s_houses', '  HAZ ');
    str('ot_s_factories', '  GYAR ');
    str('ot_s_stations', '  ALLOMAS ');
    str('ot_help1', '1 UT 10  2 SIN 20  3 ALLOMAS 150');
    str('ot_help2', '4 HAZ 80 5 GYAR 200 6 VONAT 300 0 BONT');
    str('ot_help3', 'QAOP/NYILAK KURZOR, ESC VEGE');
    str('ot_m_start', 'EPITS ES SZALLITS A CELIG!');
    str('ot_m_road', 'UT KESZ');
    str('ot_m_rail', 'SIN KESZ');
    str('ot_m_station', 'ALLOMAS KESZ');
    str('ot_m_house', 'HAZ KESZ');
    str('ot_m_factory', 'GYAR KESZ');
    str('ot_m_demolish', 'LEBONTVA');
    str('ot_m_badplace', 'IDE NEM EPITHETSZ');
    str('ot_m_occupied', 'FOGLALT, ELOSZOR BONTS');
    str('ot_m_nomoney', 'NINCS ELEG PENZ');
    str('ot_m_delivery', 'SZALLITAS +');
    str('ot_m_loading', 'RAKODAS AZ ALLOMASON');
    str('ot_m_tax', 'ADO +');
    str('ot_m_upkeep', 'FENNTARTAS -');
    str('ot_m_newtrain', 'UJ VONAT INDUL');
    str('ot_m_maxtrain', 'MAXIMUM 4 VONAT');
    a('        even');
    mapAsm('ot_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('ot_cx: dc.w 0');
    a('ot_cy: dc.w 0');
    a('ot_nx: dc.w 0');
    a('ot_ny: dc.w 0');
    a('ot_in: dc.w 0');
    a('ot_cd: dc.w 0');
    a('ot_tt: dc.w 0');
    a('ot_tax_t: dc.w 0');
    a('ot_income: dc.w 0');
    a('ot_houses: dc.w 0');
    a('ot_factories: dc.w 0');
    a('ot_stations: dc.w 0');
    a('ot_vehicles: dc.w 1');
    a('ot_bkey: dc.w 0');
    a('ot_bch: dc.w 0');
    a('ot_cost: dc.w 0');
    a('ot_cell: dc.w 0');
    a('ot_pbkey: dc.w -1');
    a('ot_pbx: dc.w 0');
    a('ot_pby: dc.w 0');
    a('ot_i: dc.w 0');
    a('ot_idx: dc.w 0');
    a('ot_idx2: dc.w 0');
    a('ot_vx: dc.w 0');
    a('ot_vy: dc.w 0');
    a('ot_vnx: dc.w 0');
    a('ot_vdir: dc.w 1');
    a('ot_vcargo: dc.w 0');
    a('ot_dirty: dc.w 1');
    a('ot_hud_t: dc.w 25');
    a('ot_msgnum: dc.w 0');
    a('ot_msgnum_on: dc.w 0');
    a('ot_pace: dc.w ' + Math.max(2, pace(P.speed, 10)));
    a('ot_tpace: dc.w ' + Math.max(2, pace(P.speed, 13)));
    a('        even');
    a('ot_msgptr: dc.l ot_m_start');
    a('ot_bmsg: dc.l ot_m_start');
    a('ot_tx: dc.w 0,0,0,0');
    a('ot_ty: dc.w 0,0,0,0');
    a('ot_tdir: dc.w 1,1,1,1');
    a('ot_tcargo: dc.w 0,0,0,0');
    return buildGame(P, 'Kozlekedesi tycoon vonatokkal, epitessel, cel osszeggel',
      ['EPITS UTAT, SINT, ALLOMAST, HAZAT, GYARAT',
       'A VONAT ALLOMASOK KOZOTT SZALLIT PENZERT',
       'ERD EL A CEL OSSZEGET IDOBEN!'],
      L);
  }

  /* ---------------- Settlers-szerű település-építő ----------------
     Rács-térkép sprite-kurzorral, építés számbillentyűkkel
     (1 ház, 2 favágó, 3 kőbánya, 4 farm, 5 út, 0 bontás).
     Erőforrások: fa, kő, étel, népesség. A termelő épületek
     ütemezve termelnek; erdő/hegy/víz mellett többet, út nélkül
     csak lassan. A népesség ételt fogyaszt, élelem és férőhely
     esetén nő. Opciók: goal = cél népesség (szám vagy {pop:n}),
     resources = induló készlet (szám, vagy true=bő, false=szűk),
     events = véletlen események (alapból be).
     score = népesség, lives = házak száma, timer_on = 0. */
  function tplSettlers(p) {
    var P = params(p, 'SETTLERS');
    var o = optObj(p, ['goal', 'resources', 'events']);
    var goal = 50;
    if (o.goal && typeof o.goal === 'object' &&
        (o.goal.pop != null || o.goal.population != null))
      goal = clampInt(o.goal.pop != null ? o.goal.pop : o.goal.population,
                      50, 15, 200);
    else goal = optNum(o.goal, 50, 15, 200);
    var startRes = 60;
    if (o.resources === true) startRes = 120;
    else if (o.resources === false) startRes = 30;
    else startRes = optNum(o.resources, 60, 10, 300);
    var events = o.events === undefined ? true : optOn(o.events);
    var ox = 2, oy = 3, mw = 36, mh = 22;
    /* térkép: ' ' rét, . virágos rét, T erdő, ^ hegy, ~ víz,
       H ház, V favágó, K kőbánya, F farm, + út */
    var grid = [];
    var x, y;
    for (y = 0; y < mh; y++) {
      var row = [];
      for (x = 0; x < mw; x++) {
        var c = ' ';
        if ((x * 3 + y * 7) % 13 === 0) c = '.';
        if (x < 9 && (x * 5 + y * 3) % 4 !== 0) c = 'T';   /* erdő balra */
        if (y < 4 && (x + y * 2) % 3 === 0) c = 'T';
        if (x >= 29 && (x * 2 + y * 5) % 4 !== 0) c = '^'; /* hegy jobbra */
        if (x === 24 && y > 5) c = '~';                    /* folyó */
        if (x === 25 && y > 15) c = '~';
        row.push(c);
      }
      grid.push(row);
    }
    /* induló falu: házak, favágó az erdő szélén, farm, utak */
    [[11, 9], [13, 9], [11, 11]].forEach(function (h) {
      grid[h[1]][h[0]] = 'H';
    });
    grid[9][9] = 'V';
    grid[11][14] = 'F';
    for (y = 8; y <= 13; y++) if (grid[y][12] === ' ' ||
        grid[y][12] === '.' || grid[y][12] === 'T') grid[y][12] = '+';
    for (x = 9; x <= 15; x++) if (grid[10][x] === ' ' ||
        grid[10][x] === '.' || grid[10][x] === 'T') grid[10][x] = '+';
    grid[9][12] = '+'; grid[11][12] = '+';
    var rows = grid.map(function (r) { return r.join(''); });
    /* induló termelési ütemek a kész épületekre (mint az ASM-ben) */
    function adjCount(gx, gy, ch) {
      var n = 0;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var nx = gx + d[0], ny = gy + d[1];
        if (nx >= 0 && nx < mw && ny >= 0 && ny < mh &&
            grid[ny][nx] === ch) n++;
      });
      return n;
    }
    function rateOf(gx, gy, ch) {
      var base = ch === 'F' ? 3 : 2;
      var bonus = adjCount(gx, gy, ch === 'V' ? 'T' :
                           ch === 'K' ? '^' : '~');
      if (adjCount(gx, gy, '+') === 0) return 1;
      return base + bonus;
    }
    var woodRate0 = rateOf(9, 9, 'V');
    var foodRate0 = rateOf(14, 11, 'F');
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    function pat(label, px, py, col) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + px + ',d1');
      a('        move.w #' + py + ',d2');
      a('        moveq #' + col + ',d3');
      a('        jsr print_at');
    }
    function pstr(label) {
      a('        lea ' + label + ',a0');
      a('        jsr print_str');
    }
    function pnumW(v) {
      a('        move.w ' + v + ',d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    function setMsg(label) {
      a('        lea ' + label + ',a0');
      a('        move.l a0,se_msgptr');
      a('        move.w #1,se_dirty');
    }
    function clearRow(py) {
      a('        move.w #0,bl_x');
      a('        move.w #' + (py * 8) + ',bl_y');
      a('        move.w #20,bl_w');
      a('        move.w #8,bl_h');
      a('        move.w #0,bl_col');
      a('        jsr blit_rect');
    }
    /* --- csempe-rajzoló segédek (v9.4.28): a koordináták a cella
       bal felső sarkához (se_px/se_py) képest értendők, 8x8 pixel.
       Színek a fix palettarészből (4-15), hogy a paper/ink/accent/
       wall paraméterezés ne írja át a tájat: 4 piros, 5 zöld,
       6 kék, 7 sárga, 8 narancs, 9 bíbor, 10 cián, 11 rózsaszín,
       12 lime, 13 barna, 14 fehér, 15 pala. --- */
    function tXY(dx, dy) {
      a('        move.w se_px,d0');
      if (dx) a('        addi.w #' + dx + ',d0');
      a('        move.w d0,px_x');
      a('        move.w se_py,d0');
      if (dy) a('        addi.w #' + dy + ',d0');
      a('        move.w d0,px_y');
    }
    function tRect(dx, dy, w, h, col, col2) {
      tXY(dx, dy);
      a('        move.w #' + w + ',px_w');
      a('        move.w #' + h + ',px_h');
      a('        move.w #' + col + ',px_col');
      if (col2 !== undefined) {
        a('        move.w #' + col2 + ',px_col2');
        a('        move.w #1,px_mode');
      } else a('        move.w #0,px_mode');
      a('        jsr rect_px');
      if (col2 !== undefined) a('        move.w #0,px_mode');
    }
    function tHline(dx, dy, w, col, col2) {
      tXY(dx, dy);
      a('        move.w #' + w + ',px_w');
      a('        move.w #' + col + ',px_col');
      if (col2 !== undefined) {
        a('        move.w #' + col2 + ',px_col2');
        a('        move.w #1,px_mode');
      } else a('        move.w #0,px_mode');
      a('        jsr hline_px');
      if (col2 !== undefined) a('        move.w #0,px_mode');
    }
    function tPlot(dx, dy, col) {
      a('        move.w se_px,d0');
      if (dx) a('        addi.w #' + dx + ',d0');
      a('        move.w se_py,d1');
      if (dy) a('        addi.w #' + dy + ',d1');
      if (typeof col === 'string') a('        move.w ' + col + ',d2');
      else a('        move.w #' + col + ',d2');
      a('        jsr plot_px');
    }
    function tTrap(cx, dy, h, wt, wb, col, col2) {
      a('        move.w se_px,d0');
      if (cx) a('        addi.w #' + cx + ',d0');
      a('        move.w d0,tr_cx');
      a('        move.w se_py,d0');
      if (dy) a('        addi.w #' + dy + ',d0');
      a('        move.w d0,tr_y');
      a('        move.w #' + h + ',tr_h');
      a('        move.w #' + wt + ',tr_wt');
      a('        move.w #' + wb + ',tr_wb');
      a('        move.w #' + col + ',tr_col');
      if (col2 !== undefined) {
        a('        move.w #' + col2 + ',px_col2');
        a('        jsr trap_dith');
      } else a('        jsr trap_px');
    }
    function tLine(x0, y0, x1, y1, col) {
      a('        move.w se_px,d0');
      if (x0) a('        addi.w #' + x0 + ',d0');
      a('        move.w d0,ln_x0');
      a('        move.w se_py,d0');
      if (y0) a('        addi.w #' + y0 + ',d0');
      a('        move.w d0,ln_y0');
      a('        move.w se_px,d0');
      if (x1) a('        addi.w #' + x1 + ',d0');
      a('        move.w d0,ln_x1');
      a('        move.w se_py,d0');
      if (y1) a('        addi.w #' + y1 + ',d0');
      a('        move.w d0,ln_y1');
      a('        move.w #' + col + ',ln_col');
      a('        jsr line_px');
    }
    function tDisc(cx, cy, r, col) {
      tXY(cx, cy);
      a('        move.w #' + r + ',px_w');
      a('        move.w #' + col + ',px_col');
      a('        jsr disc_px');
    }
    var buildKeys = [
      [1, 0x01, 'H', 10, 5, 'se_m_house'],
      [2, 0x02, 'V', 8, 0, 'se_m_woodcutter'],
      [3, 0x03, 'K', 10, 5, 'se_m_quarry'],
      [4, 0x04, 'F', 8, 2, 'se_m_farm'],
      [5, 0x05, '+', 2, 0, 'se_m_road'],
      [0, 0x0A, ' ', 0, 0, 'se_m_demolish']
    ];
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        jsr se_setup');
    a('se_loop: jsr wait_vbl');
    /* HUD csak változáskor (építés / termelési ciklus) */
    a('        tst.w se_dirty');
    a('        beq se_nodirty');
    a('        move.w #0,se_dirty');
    clearRow(0);
    a('        jsr hud_draw');
    a('        jsr se_status');
    a('se_nodirty: jsr read_input');
    a('        move.w d0,se_in');
    a('        andi.w #32,d0');
    a('        bne se_quit');
    a('        tst.w se_cd');
    a('        beq se_move');
    a('        subq.w #1,se_cd');
    a('        bra se_buildkeys');
    a('se_move: move.w se_cx,se_nx');
    a('        move.w se_cy,se_ny');
    a('        move.w se_in,d0');
    a('        andi.w #1,d0');
    a('        beq se_mv1');
    a('        subq.w #1,se_ny');
    a('se_mv1: move.w se_in,d0');
    a('        andi.w #2,d0');
    a('        beq se_mv2');
    a('        addq.w #1,se_ny');
    a('se_mv2: move.w se_in,d0');
    a('        andi.w #4,d0');
    a('        beq se_mv3');
    a('        subq.w #1,se_nx');
    a('se_mv3: move.w se_in,d0');
    a('        andi.w #8,d0');
    a('        beq se_mv4');
    a('        addq.w #1,se_nx');
    a('se_mv4: move.w se_nx,d0');
    a('        cmpi.w #' + ox + ',d0');
    a('        bge se_mv5');
    a('        move.w #' + ox + ',se_nx');
    a('se_mv5: move.w se_nx,d0');
    a('        cmpi.w #' + (ox + mw - 1) + ',d0');
    a('        ble se_mv6');
    a('        move.w #' + (ox + mw - 1) + ',se_nx');
    a('se_mv6: move.w se_ny,d0');
    a('        cmpi.w #' + oy + ',d0');
    a('        bge se_mv7');
    a('        move.w #' + oy + ',se_ny');
    a('se_mv7: move.w se_ny,d0');
    a('        cmpi.w #' + (oy + mh - 1) + ',d0');
    a('        ble se_mv8');
    a('        move.w #' + (oy + mh - 1) + ',se_ny');
    a('se_mv8: move.w se_nx,d0');
    a('        cmp.w se_cx,d0');
    a('        bne se_mvdone');
    a('        move.w se_ny,d0');
    a('        cmp.w se_cy,d0');
    a('        beq se_buildkeys');
    a('se_mvdone: move.w se_nx,se_cx');
    a('        move.w se_ny,se_cy');
    a('        move.w se_pace,se_cd');
    a('        jsr se_cursor');
    a('se_buildkeys: jsr se_scan_build');
    /* termelési ciklus 100 képkockánként = 1 nap */
    a('        addq.w #1,se_cycle_t');
    a('        cmpi.w #100,se_cycle_t');
    a('        blt se_check');
    a('        move.w #0,se_cycle_t');
    a('        jsr se_cycle');
    a('se_check: move.w se_pop,d0');
    a('        cmpi.w #' + goal + ',d0');
    a('        bge se_win');
    a('        tst.w se_pop');
    a('        ble se_lose');
    a('        bra se_loop');
    a('se_win: jsr sprite_hide');
    a('        moveq #1,d0');
    a('        rts');
    a('se_lose: jsr sprite_hide');
    a('        moveq #0,d0');
    a('        rts');
    a('se_quit: jsr sprite_hide');
    a('        moveq #2,d0');
    a('        rts');
    a('se_cursor: move.w se_cx,d0');
    a('        lsl.w #3,d0');
    a('        subi.w #4,d0');
    a('        move.w se_cy,d1');
    a('        lsl.w #3,d1');
    a('        subi.w #4,d1');
    a('        bra sprite_set');
    /* --- rajzolt csempék (v9.4.28): a karakteres map_draw helyett
       minden cella 8x8 pixeles, primitívekből rajzolt csempe.
       A rét alapját az egész térképre egy blitter-téglalap adja,
       a csempék erre rajzolnak; egy cella újrarajzolásakor
       (építés/bontás) se_base=1 előbb a fűalapot is felteszi,
       így a régi kép teljesen felülíródik. A változat (se_var)
       a cella pozíciójából jön, nem véletlenből, ezért az
       újrarajzolt cella ugyanúgy néz ki, mint induláskor. --- */
    a('se_draw_map: move.w #0,se_base');
    a('        move.w #' + ox + ',bl_x');
    a('        move.w #' + (oy * 8) + ',bl_y');
    a('        move.w #' + (mw / 2) + ',bl_w');
    a('        move.w #' + (mh * 8) + ',bl_h');
    a('        move.w #5,bl_col');
    a('        jsr blit_rect');
    a('        move.w #0,se_my');
    a('se_dm_yl: move.w #0,se_mx');
    a('se_dm_xl: move.w se_mx,d0');
    a('        addi.w #' + ox + ',d0');
    a('        move.w d0,se_tx');
    a('        move.w se_my,d0');
    a('        addi.w #' + oy + ',d0');
    a('        move.w d0,se_ty');
    a('        jsr se_tile');
    a('        addq.w #1,se_mx');
    a('        cmpi.w #' + mw + ',se_mx');
    a('        blt se_dm_xl');
    a('        addq.w #1,se_my');
    a('        cmpi.w #' + mh + ',se_my');
    a('        blt se_dm_yl');
    a('        rts');
    a('se_tile_cursor: move.w se_cx,se_tx');
    a('        move.w se_cy,se_ty');
    a('        move.w #1,se_base');
    a('        jsr se_tile');
    a('        move.w #0,se_base');
    a('        rts');
    a('se_tile: move.w se_tx,d0');
    a('        move.w se_ty,d1');
    a('        jsr map_get');
    a('        move.w d0,se_tch');
    a('        move.w se_tx,d0');
    a('        lsl.w #3,d0');
    a('        move.w d0,se_px');
    a('        move.w se_ty,d0');
    a('        lsl.w #3,d0');
    a('        move.w d0,se_py');
    a('        move.w se_tx,d0');
    a('        add.w se_tx,d0');
    a('        add.w se_tx,d0');
    a('        move.w se_ty,d1');
    a('        lsl.w #2,d1');
    a('        add.w se_ty,d1');
    a('        add.w d0,d1');
    a('        andi.w #3,d1');
    a('        move.w d1,se_var');
    a('        tst.w se_base');
    a('        beq se_t_nobase');
    tRect(0, 0, 8, 8, 5);
    a('se_t_nobase: cmpi.w #84,se_tch');       /* T erdő */
    a('        beq se_t_forest');
    a('        cmpi.w #94,se_tch');           /* ^ hegy */
    a('        beq se_t_mountain');
    a('        cmpi.w #46,se_tch');           /* . virágos rét */
    a('        beq se_t_flower');
    a('        cmpi.w #126,se_tch');          /* ~ folyó */
    a('        beq se_t_river');
    a('        cmpi.w #43,se_tch');           /* + út */
    a('        beq se_t_road');
    a('        cmpi.w #72,se_tch');           /* H ház */
    a('        beq se_t_house');
    a('        cmpi.w #86,se_tch');           /* V favágó */
    a('        beq se_t_woodcutter');
    a('        cmpi.w #75,se_tch');           /* K kőbánya */
    a('        beq se_t_quarry');
    a('        cmpi.w #70,se_tch');           /* F farm */
    a('        beq se_t_farm');
    /* rét: lime fűcsomók, pozíció szerinti változatban */
    a('se_t_meadow: cmpi.w #1,se_var');
    a('        beq se_t_meadow1');
    a('        cmpi.w #2,se_var');
    a('        beq se_t_meadow2');
    a('        cmpi.w #3,se_var');
    a('        beq se_t_meadow3');
    tHline(1, 6, 2, 12); tPlot(1, 5, 12);
    a('        rts');
    a('se_t_meadow1:');
    tHline(5, 3, 2, 12); tPlot(6, 2, 12);
    a('        rts');
    a('se_t_meadow2:');
    tHline(2, 4, 2, 12); tPlot(3, 3, 12);
    a('        rts');
    a('se_t_meadow3:');
    tHline(5, 6, 2, 12); tPlot(5, 5, 12); tPlot(1, 1, 12);
    a('        rts');
    /* virágos rét: két plusz alakú virág, színe változatonként forog */
    a('se_t_flower: cmpi.w #1,se_var');
    a('        beq se_t_flc1');
    a('        cmpi.w #2,se_var');
    a('        beq se_t_flc2');
    a('        cmpi.w #3,se_var');
    a('        beq se_t_flc3');
    a('        move.w #11,se_fcol');
    a('        move.w #7,se_fcol2');
    a('        bra se_t_flgo');
    a('se_t_flc1: move.w #7,se_fcol');
    a('        move.w #11,se_fcol2');
    a('        bra se_t_flgo');
    a('se_t_flc2: move.w #14,se_fcol');
    a('        move.w #9,se_fcol2');
    a('        bra se_t_flgo');
    a('se_t_flc3: move.w #9,se_fcol');
    a('        move.w #14,se_fcol2');
    a('se_t_flgo:');
    tHline(0, 7, 2, 12); tPlot(7, 6, 12);
    tHline(1, 3, 3, 'se_fcol'); tPlot(2, 2, 'se_fcol');
    tPlot(2, 3, 14); tPlot(2, 4, 12);
    tHline(5, 5, 3, 'se_fcol2'); tPlot(6, 4, 'se_fcol2');
    tPlot(6, 5, 7); tPlot(6, 6, 12);
    tPlot(4, 1, 'se_fcol2');
    a('        rts');
    /* erdő: törzs + réteges lombkorona; sötét lomb, fenyő és
       világos gyümölcsfa változat váltakozik */
    a('se_t_forest: cmpi.w #1,se_var');
    a('        beq se_t_pine');
    a('        cmpi.w #3,se_var');
    a('        beq se_t_fruittree');
    tRect(3, 6, 2, 2, 13);
    tDisc(4, 3, 3, 15);
    tDisc(4, 3, 2, 5);
    tHline(2, 2, 2, 12);
    a('        rts');
    a('se_t_pine:');
    tRect(3, 6, 2, 2, 13);
    tTrap(4, 0, 7, 1, 7, 15);
    tHline(3, 2, 2, 5); tHline(2, 4, 3, 5); tPlot(4, 0, 12);
    a('        rts');
    a('se_t_fruittree:');
    tRect(3, 6, 2, 2, 13);
    tTrap(4, 1, 5, 3, 8, 12);
    tTrap(5, 3, 3, 2, 4, 5);
    tHline(1, 5, 6, 15);
    tPlot(2, 3, 7); tPlot(5, 4, 7); tPlot(3, 2, 4);
    a('        rts');
    /* hegy: ditherelt szikla, árnyékos jobb oldal, hósapka;
       minden második csúcs alacsonyabb */
    a('se_t_mountain: move.w se_var,d0');
    a('        andi.w #1,d0');
    a('        bne se_t_lowpeak');
    tTrap(4, 0, 8, 1, 8, 15, 6);
    tTrap(5, 3, 5, 1, 4, 15);
    tTrap(4, 0, 2, 1, 3, 14);
    tPlot(2, 6, 14);
    a('        rts');
    a('se_t_lowpeak:');
    tTrap(4, 2, 6, 2, 8, 15, 6);
    tTrap(5, 4, 4, 1, 4, 15);
    tTrap(4, 2, 2, 2, 3, 14);
    a('        rts');
    /* folyó: kék sáv fűparttal, cián hullámvonalak, fehér hab */
    a('se_t_river:');
    tRect(1, 0, 6, 8, 6);
    a('        move.w se_var,d0');
    a('        andi.w #1,d0');
    a('        bne se_t_river1');
    tHline(2, 2, 3, 10); tHline(3, 5, 3, 10);
    tPlot(5, 1, 14); tPlot(2, 6, 14);
    a('        bra se_t_riverdone');
    a('se_t_river1:');
    tHline(3, 1, 3, 10); tHline(2, 4, 3, 10);
    tPlot(2, 3, 14); tPlot(5, 6, 14);
    a('se_t_riverdone:');
    tPlot(0, 3, 13); tPlot(7, 6, 13);
    a('        rts');
    /* út: homokszínű, ditherelt ösvény-kereszt kövekkel */
    a('se_t_road:');
    tRect(3, 0, 2, 8, 7, 14);
    tRect(0, 3, 8, 2, 7, 14);
    a('        move.w se_var,d0');
    a('        andi.w #1,d0');
    a('        bne se_t_road1');
    tPlot(3, 1, 13); tPlot(1, 3, 13); tPlot(6, 4, 13); tPlot(4, 6, 13);
    a('        bra se_t_roaddone');
    a('se_t_road1:');
    tPlot(4, 0, 13); tPlot(5, 3, 13); tPlot(3, 4, 13); tPlot(3, 7, 13);
    a('se_t_roaddone:');
    tPlot(0, 0, 12); tPlot(7, 7, 12);
    a('        rts');
    /* ház: fehér fal, piros tető narancs fénnyel, kémény füsttel,
       barna ajtó, világító ablakok */
    a('se_t_house:');
    tHline(1, 7, 6, 15, 5);
    tRect(1, 4, 6, 3, 14);
    tTrap(4, 0, 4, 2, 8, 4);
    tTrap(5, 1, 3, 1, 4, 8);
    tHline(3, 0, 2, 8);
    tRect(6, 0, 1, 2, 13); tPlot(7, 0, 14);
    tHline(1, 4, 6, 13);
    tRect(3, 5, 2, 2, 13); tPlot(4, 6, 7);
    tRect(1, 5, 1, 2, 7); tRect(6, 5, 1, 2, 7);
    a('        rts');
    /* favágó: rönkház zöld nádtetővel, rönkrakás és tuskó baltával */
    a('se_t_woodcutter:');
    tHline(1, 7, 6, 15, 5);
    tRect(1, 4, 6, 3, 13);
    tHline(1, 5, 6, 15); tHline(1, 6, 6, 8);
    tTrap(4, 1, 3, 2, 8, 8);
    tHline(3, 1, 2, 13);
    tRect(3, 5, 2, 2, 15); tPlot(5, 5, 7);
    tPlot(0, 6, 8); tPlot(0, 5, 14);
    tPlot(7, 6, 13); tLine(7, 4, 7, 5, 14); tPlot(6, 4, 14);
    a('        rts');
    /* kőbánya: daru függő kőtömbbel, kőtömbök, sziklás talaj */
    a('se_t_quarry:');
    tRect(0, 6, 8, 2, 15); tPlot(1, 7, 14); tPlot(6, 6, 14);
    tRect(4, 4, 3, 2, 14); tHline(4, 5, 3, 15); tPlot(5, 4, 15);
    tRect(0, 5, 2, 1, 15); tPlot(1, 5, 14);
    tRect(7, 0, 1, 6, 13);
    tHline(2, 0, 6, 13);
    tLine(7, 2, 4, 0, 13);
    tPlot(2, 1, 14); tPlot(2, 2, 14);
    tRect(1, 3, 3, 2, 14); tHline(1, 4, 3, 15); tPlot(2, 3, 15);
    a('        rts');
    /* farm: barna szántóföld lime terménysorokkal, búzapöttyökkel,
       egyik változaton madárijesztővel */
    a('se_t_farm:');
    tRect(0, 0, 8, 8, 13);
    tHline(0, 0, 8, 12); tHline(0, 2, 8, 12);
    tHline(0, 4, 8, 12); tHline(0, 6, 8, 12);
    a('        tst.w se_var');
    a('        beq se_t_scarecrow');
    tPlot(1, 0, 7); tPlot(6, 2, 7); tPlot(2, 4, 7); tPlot(5, 6, 7);
    tPlot(4, 1, 7); tPlot(3, 5, 7);
    a('        rts');
    a('se_t_scarecrow:');
    tPlot(1, 0, 7); tPlot(6, 2, 7); tPlot(2, 6, 7);
    tPlot(4, 2, 7);
    tHline(3, 3, 3, 8);
    tPlot(4, 4, 15); tPlot(4, 5, 15);
    a('        rts');
    /* --- termelés, fogyasztás, népesség, események --- */
    a('se_cycle: addq.w #1,se_day');
    a('        move.w se_wood_rate,d0');
    a('        add.w d0,se_wood');
    a('        move.w se_stone_rate,d0');
    a('        add.w d0,se_stone');
    a('        move.w se_food_rate,d0');
    a('        add.w d0,se_food');
    /* készlet-plafon 999 */
    ['se_wood', 'se_stone', 'se_food'].forEach(function (v, i) {
      a('        cmpi.w #999,' + v);
      a('        ble se_cap' + i);
      a('        move.w #999,' + v);
      a('se_cap' + i + ':');
    });
    /* ételfogyasztás: népesség/8, legalább 1 */
    a('        move.w se_pop,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #8,d0');
    a('        andi.l #$FFFF,d0');
    a('        tst.w d0');
    a('        bne se_eat');
    a('        moveq #1,d0');
    a('se_eat: sub.w d0,se_food');
    a('        tst.w se_food');
    a('        bge se_grow');
    a('        move.w #0,se_food');
    a('        subq.w #2,se_pop');            /* éhínség */
    a('        jsr sfx_bad');
    setMsg('se_m_hunger');
    a('        bra se_ev');
    a('se_grow: move.w se_pop,d0');
    a('        cmp.w se_cap,d0');
    a('        blt se_grow2');
    a('        beq se_ev');
    a('        subq.w #1,se_pop');            /* túlzsúfolt: elvándorlás */
    a('        bra se_ev');
    a('se_grow2: cmpi.w #10,se_food');
    a('        ble se_ev');
    a('        addq.w #1,se_pop');
    a('        cmpi.w #50,se_food');
    a('        ble se_ev');
    a('        addq.w #1,se_pop');            /* bőség: gyorsabb növekedés */
    a('se_ev:');
    if (events) {
      a('        addq.w #1,se_ev_t');
      a('        cmpi.w #8,se_ev_t');
      a('        blt se_cy_done');
      a('        move.w #0,se_ev_t');
      a('        moveq #4,d0');
      a('        jsr random');
      a('        cmpi.w #0,d0');
      a('        beq se_ev_fire');
      a('        cmpi.w #1,d0');
      a('        beq se_ev_harvest');
      a('        cmpi.w #2,d0');
      a('        beq se_ev_immig');
      a('        subi.w #15,se_food');         /* farkasok */
      a('        tst.w se_food');
      a('        bge se_ev_wolf');
      a('        move.w #0,se_food');
      a('se_ev_wolf: jsr sfx_noise');
      setMsg('se_m_wolves');
      a('        bra se_cy_done');
      a('se_ev_fire: subi.w #15,se_wood');
      a('        tst.w se_wood');
      a('        bge se_ev_fire2');
      a('        move.w #0,se_wood');
      a('se_ev_fire2: jsr sfx_noise');
      setMsg('se_m_fire');
      a('        bra se_cy_done');
      a('se_ev_harvest: addi.w #30,se_food');
      a('        jsr sfx_hit');
      setMsg('se_m_harvest');
      a('        bra se_cy_done');
      a('se_ev_immig: move.w se_pop,d0');
      a('        cmp.w se_cap,d0');
      a('        bge se_cy_done');
      a('        addq.w #3,se_pop');
      a('        jsr sfx_hit');
      setMsg('se_m_immig');
    }
    a('se_cy_done: move.w se_pop,d0');
    a('        andi.l #$FFFF,d0');
    a('        move.l d0,score');
    a('        move.w se_houses,lives');
    a('        move.w #1,se_dirty');
    a('        rts');
    /* --- szomszédság: se_ax/se_ay körül se_ach darabszáma
       -> se_acnt, út darabszáma -> se_aroad --- */
    a('se_adj: move.w #0,se_acnt');
    a('        move.w #0,se_aroad');
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d, i) {
      a('        move.w se_ax,d0');
      if (d[0] === 1) a('        addq.w #1,d0');
      if (d[0] === -1) a('        subq.w #1,d0');
      a('        move.w se_ay,d1');
      if (d[1] === 1) a('        addq.w #1,d1');
      if (d[1] === -1) a('        subq.w #1,d1');
      a('        jsr map_get');
      a('        cmp.w se_ach,d0');
      a('        bne se_adj' + i + 'r');
      a('        addq.w #1,se_acnt');
      a('se_adj' + i + 'r: cmpi.w #43,d0');   /* + út */
      a('        bne se_adj' + i + 'n');
      a('        addq.w #1,se_aroad');
      a('se_adj' + i + 'n:');
    });
    a('        rts');
    /* termelési ütem egy épületre: se_bch típus, kurzor helye
       -> se_rate (út nélkül 1, különben alap + szomszéd-bónusz) */
    a('se_calc_rate: move.w se_cx,se_ax');
    a('        move.w se_cy,se_ay');
    a('        cmpi.w #86,se_bch');           /* V favágó: erdő */
    a('        beq se_cr_tree');
    a('        cmpi.w #75,se_bch');           /* K kőbánya: hegy */
    a('        beq se_cr_hill');
    a('        move.w #126,se_ach');          /* F farm: víz */
    a('        move.w #3,se_rate');
    a('        bra se_cr_adj');
    a('se_cr_tree: move.w #84,se_ach');
    a('        move.w #2,se_rate');
    a('        bra se_cr_adj');
    a('se_cr_hill: move.w #94,se_ach');
    a('        move.w #2,se_rate');
    a('se_cr_adj: jsr se_adj');
    a('        tst.w se_aroad');
    a('        bne se_cr_bonus');
    a('        move.w #1,se_rate');
    a('        rts');
    a('se_cr_bonus: move.w se_acnt,d0');
    a('        add.w d0,se_rate');
    a('        rts');
    /* --- építő billentyűk --- */
    a('se_scan_build: jsr poll_kbd');       /* key_down helyett, lásd ot_ */
    a('        lea keystate,a0');
    buildKeys.forEach(function (k) {
      a('        tst.b $' + k[1].toString(16).toUpperCase() + '(a0)');
      a('        bne se_bk' + k[0]);
    });
    a('        move.w #-1,se_pbkey');
    a('        rts');
    buildKeys.forEach(function (k) {
      a('se_bk' + k[0] + ': move.w #' + k[0] + ',se_bkey');
      a('        move.w #' + k[2].charCodeAt(0) + ',se_bch');
      a('        move.w #' + k[3] + ',se_costw');
      a('        move.w #' + k[4] + ',se_costs');
      a('        lea ' + k[5] + ',a0');
      a('        move.l a0,se_bmsg');
      a('        bra se_build');
    });
    a('se_build: move.w se_bkey,d0');
    a('        cmp.w se_pbkey,d0');
    a('        bne se_bgo');
    a('        move.w se_cx,d0');
    a('        cmp.w se_pbx,d0');
    a('        bne se_bgo');
    a('        move.w se_cy,d0');
    a('        cmp.w se_pby,d0');
    a('        beq se_bret');
    a('se_bgo: move.w se_bkey,se_pbkey');
    a('        move.w se_cx,se_pbx');
    a('        move.w se_cy,se_pby');
    a('        move.w se_cx,d0');
    a('        move.w se_cy,d1');
    a('        jsr map_get');
    a('        move.w d0,se_cell');
    a('        tst.w se_bkey');
    a('        beq se_demolish');
    a('        move.w se_cell,d0');
    a('        cmp.w se_bch,d0');
    a('        beq se_bret');
    a('        cmpi.w #126,se_cell');         /* vízre nem */
    a('        beq se_bbadplace');
    a('        cmpi.w #94,se_cell');          /* hegyre nem */
    a('        beq se_bbadplace');
    a('        cmpi.w #32,se_cell');
    a('        beq se_bplace');
    a('        cmpi.w #46,se_cell');          /* . rét */
    a('        beq se_bplace');
    a('        cmpi.w #84,se_cell');          /* T erdő: favágó/út irthat */
    a('        bne se_boccupied');
    a('        cmpi.w #2,se_bkey');
    a('        beq se_bplace');
    a('        cmpi.w #5,se_bkey');
    a('        beq se_bplace');
    a('        bra se_bbadplace');
    a('se_bplace: cmpi.w #3,se_bkey');        /* kőbánya csak hegy mellé */
    a('        bne se_bpay');
    a('        move.w se_cx,se_ax');
    a('        move.w se_cy,se_ay');
    a('        move.w #94,se_ach');
    a('        jsr se_adj');
    a('        tst.w se_acnt');
    a('        beq se_bnohill');
    a('se_bpay: move.w se_wood,d0');
    a('        cmp.w se_costw,d0');
    a('        blt se_bnomat');
    a('        move.w se_stone,d0');
    a('        cmp.w se_costs,d0');
    a('        blt se_bnomat');
    a('        move.w se_costw,d0');
    a('        sub.w d0,se_wood');
    a('        move.w se_costs,d0');
    a('        sub.w d0,se_stone');
    /* hatások típus szerint */
    a('        cmpi.w #1,se_bkey');
    a('        bne se_bp1');
    a('        addq.w #1,se_houses');
    a('        addi.w #5,se_cap');
    a('        bra se_bset');
    a('se_bp1: cmpi.w #5,se_bkey');
    a('        bne se_bp2');
    a('        addq.w #1,se_roads');
    a('        bra se_bset');
    a('se_bp2: jsr se_calc_rate');
    a('        move.w se_rate,d0');
    a('        cmpi.w #2,se_bkey');
    a('        bne se_bp3');
    a('        add.w d0,se_wood_rate');
    a('        bra se_bset');
    a('se_bp3: cmpi.w #3,se_bkey');
    a('        bne se_bp4');
    a('        add.w d0,se_stone_rate');
    a('        bra se_bset');
    a('se_bp4: add.w d0,se_food_rate');
    a('se_bset: move.w se_cx,d0');
    a('        move.w se_cy,d1');
    a('        move.w se_bch,d2');
    a('        jsr map_set');
    a('        jsr se_tile_cursor');
    a('        jsr sfx_hit');
    a('        move.l se_bmsg,se_msgptr');
    a('        cmpi.w #2,se_bkey');           /* termelő út nélkül? */
    a('        blt se_bdone');
    a('        cmpi.w #4,se_bkey');
    a('        bgt se_bdone');
    a('        tst.w se_aroad');
    a('        bne se_bdone');
    setMsg('se_m_noroad');
    a('se_bdone: move.w #1,se_dirty');
    a('se_bret: rts');
    a('se_bbadplace: jsr sfx_bad');
    setMsg('se_m_badplace');
    a('        rts');
    a('se_boccupied: jsr sfx_bad');
    setMsg('se_m_occupied');
    a('        rts');
    a('se_bnomat: jsr sfx_bad');
    setMsg('se_m_nomat');
    a('        rts');
    a('se_bnohill: jsr sfx_bad');
    setMsg('se_m_nohill');
    a('        rts');
    a('se_demolish: cmpi.w #72,se_cell');     /* H */
    a('        beq se_dm_house');
    a('        cmpi.w #43,se_cell');          /* + út */
    a('        beq se_dm_road');
    a('        cmpi.w #86,se_cell');          /* V */
    a('        beq se_dm_prod');
    a('        cmpi.w #75,se_cell');          /* K */
    a('        beq se_dm_prod');
    a('        cmpi.w #70,se_cell');          /* F */
    a('        beq se_dm_prod');
    a('        rts');                          /* természetet nem bontunk */
    a('se_dm_house: subq.w #1,se_houses');
    a('        subi.w #5,se_cap');
    a('        bra se_dm_set');
    a('se_dm_road: subq.w #1,se_roads');
    a('        bra se_dm_set');
    a('se_dm_prod: move.w se_cell,se_bch');   /* ütem visszaszámolása */
    a('        jsr se_calc_rate');
    a('        move.w se_rate,d0');
    a('        cmpi.w #86,se_cell');
    a('        bne se_dm_p1');
    a('        sub.w d0,se_wood_rate');
    a('        bra se_dm_set');
    a('se_dm_p1: cmpi.w #75,se_cell');
    a('        bne se_dm_p2');
    a('        sub.w d0,se_stone_rate');
    a('        bra se_dm_set');
    a('se_dm_p2: sub.w d0,se_food_rate');
    a('se_dm_set: addi.w #3,se_wood');        /* némi anyag visszajár */
    a('        move.w se_cx,d0');
    a('        move.w se_cy,d1');
    a('        move.w #32,d2');
    a('        jsr map_set');
    a('        jsr se_tile_cursor');
    a('        jsr sfx_noise');
    a('        move.l se_bmsg,se_msgptr');
    a('        move.w #1,se_dirty');
    a('        rts');
    /* --- státuszsorok --- */
    a('se_status:');
    clearRow(1);
    pat('se_s_wood', 1, 1, 5); pnumW('se_wood');
    pstr('se_s_stone'); pnumW('se_stone');
    pstr('se_s_food'); pnumW('se_food');
    pstr('se_s_pop'); pnumW('se_pop');
    pstr('se_s_slash'); pnumW('se_cap');
    clearRow(25);
    pat('se_s_day', 1, 25, 2); pnumW('se_day');
    pstr('se_s_goal');
    a('        move.w #' + goal + ',d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    pstr('se_s_rates'); pnumW('se_wood_rate');
    pstr('se_s_slash'); pnumW('se_stone_rate');
    pstr('se_s_slash'); pnumW('se_food_rate');
    clearRow(26);
    a('        move.l se_msgptr,a0');
    a('        move.w #1,d1');
    a('        move.w #26,d2');
    a('        moveq #7,d3');
    a('        jsr print_at');
    a('        rts');
    /* --- beállítás --- */
    a('se_setup: jsr cls');
    a('        jsr bg_draw');
    a('        lea se_map,a0');
    a('        move.w #' + mw + ',d0');
    a('        move.w #' + mh + ',d1');
    a('        move.w #' + ox + ',d2');
    a('        move.w #' + oy + ',d3');
    a('        jsr map_load');
    a('        jsr se_draw_map');
    a('        move.w #' + (ox + 12) + ',se_cx');
    a('        move.w #' + (oy + 10) + ',se_cy');
    a('        move.w #0,se_cd');
    a('        move.w #0,se_cycle_t');
    a('        move.w #0,se_ev_t');
    a('        move.w #1,se_day');
    a('        move.w #-1,se_pbkey');
    a('        move.w #' + startRes + ',se_wood');
    a('        move.w #' + Math.floor(startRes / 2) + ',se_stone');
    a('        move.w #' + startRes + ',se_food');
    a('        move.w #10,se_pop');
    a('        move.w #15,se_cap');           /* 3 ház x 5 */
    a('        move.w #3,se_houses');
    a('        move.w #' + woodRate0 + ',se_wood_rate');
    a('        move.w #0,se_stone_rate');
    a('        move.w #' + foodRate0 + ',se_food_rate');
    a('        move.w #10,se_roads');
    a('        move.l #10,score');
    a('        move.w #3,lives');
    a('        lea se_m_start,a0');
    a('        move.l a0,se_msgptr');
    a('        move.w #1,se_dirty');
    pat('se_help1', 1, 27, 2);
    pat('se_help2', 1, 28, 2);
    pat('se_help3', 1, 29, 2);
    a('        jsr se_status');
    a('        bra se_cursor');
    str('se_s_wood', 'FA ');
    str('se_s_stone', '  KO ');
    str('se_s_food', '  ETEL ');
    str('se_s_pop', '  NEP ');
    str('se_s_slash', '/');
    str('se_s_day', 'NAP ');
    str('se_s_goal', '  CEL NEP ');
    str('se_s_rates', '  TERM ');
    str('se_help1', '1 HAZ 10FA5KO 2 FAVAGO 8FA 3 KOBANYA');
    str('se_help2', '4 FARM 8FA2KO 5 UT 2FA 0 BONTAS');
    str('se_help3', 'KOBANYA HEGY MELLE, UT MELLE EPITS!');
    str('se_m_start', 'EPITSD A TELEPULEST A CELIG!');
    str('se_m_house', 'HAZ KESZ, +5 FERO');
    str('se_m_woodcutter', 'FAVAGO KESZ');
    str('se_m_quarry', 'KOBANYA KESZ');
    str('se_m_farm', 'FARM KESZ');
    str('se_m_road', 'UT KESZ');
    str('se_m_demolish', 'LEBONTVA, +3 FA');
    str('se_m_badplace', 'IDE NEM EPITHETSZ');
    str('se_m_occupied', 'FOGLALT, ELOSZOR BONTS');
    str('se_m_nomat', 'KEVES AZ ANYAG');
    str('se_m_nohill', 'KOBANYA CSAK HEGY MELLE');
    str('se_m_noroad', 'NINCS UT MELLETTE: LASSU!');
    str('se_m_hunger', 'EHSEG! A NEP FOGY');
    str('se_m_fire', 'ESEMENY: TUZ, -15 FA');
    str('se_m_harvest', 'ESEMENY: JO TERMES, +30 ETEL');
    str('se_m_immig', 'ESEMENY: UJ TELEPESEK +3');
    str('se_m_wolves', 'ESEMENY: FARKASOK, -15 ETEL');
    a('        even');
    mapAsm('se_map', rows).forEach(function (l) { a(l); });
    a('        even');
    a('se_cx: dc.w 0');
    a('se_cy: dc.w 0');
    a('se_nx: dc.w 0');
    a('se_ny: dc.w 0');
    a('se_in: dc.w 0');
    a('se_cd: dc.w 0');
    a('se_cycle_t: dc.w 0');
    a('se_ev_t: dc.w 0');
    a('se_day: dc.w 1');
    a('se_wood: dc.w 0');
    a('se_stone: dc.w 0');
    a('se_food: dc.w 0');
    a('se_pop: dc.w 10');
    a('se_cap: dc.w 15');
    a('se_houses: dc.w 3');
    a('se_roads: dc.w 0');
    a('se_wood_rate: dc.w 0');
    a('se_stone_rate: dc.w 0');
    a('se_food_rate: dc.w 0');
    a('se_bkey: dc.w 0');
    a('se_bch: dc.w 0');
    a('se_costw: dc.w 0');
    a('se_costs: dc.w 0');
    a('se_cell: dc.w 0');
    a('se_pbkey: dc.w -1');
    a('se_pbx: dc.w 0');
    a('se_pby: dc.w 0');
    a('se_ax: dc.w 0');
    a('se_ay: dc.w 0');
    a('se_ach: dc.w 0');
    a('se_acnt: dc.w 0');
    a('se_aroad: dc.w 0');
    a('se_rate: dc.w 0');
    a('se_tx: dc.w 0');
    a('se_ty: dc.w 0');
    a('se_px: dc.w 0');
    a('se_py: dc.w 0');
    a('se_tch: dc.w 0');
    a('se_var: dc.w 0');
    a('se_base: dc.w 0');
    a('se_mx: dc.w 0');
    a('se_my: dc.w 0');
    a('se_fcol: dc.w 11');
    a('se_fcol2: dc.w 7');
    a('se_dirty: dc.w 1');
    a('se_pace: dc.w ' + Math.max(2, pace(P.speed, 10)));
    a('        even');
    a('se_msgptr: dc.l se_m_start');
    a('se_bmsg: dc.l se_m_start');
    return buildGame(P, 'Telepules-epito eroforrasokkal, cel nepesseggel',
      ['EPITS HAZAT, FAVAGOT, KOBANYAT, FARMOT',
       'UT MELLE EPITS, ETESD A NEPET',
       'ERD EL A CEL NEPESSEGET!'],
      L);
  }

  /* ---------------- Naptár app ----------------
     Hónap-rács hétfőtől, szökőév-számítással (4/100/400 szabály),
     Sakamoto-képlettel számolt első hétköznappal. O/P hónap,
     Q/A év váltás, nyilakkal nap-kurzor, SPACE jelölés (a jelölések
     az adott éven belül hónaponként megmaradnak, évváltáskor
     törlődnek), ESC kilépés. Paraméterek: year, month (p-ben vagy
     options-ben). score = jelölések száma az aktuális hónapban,
     lives = hónap, timer_on = 0. */
  function tplNaptar(p) {
    var P = params(p, 'NAPTAR');
    var o = optObj(p, ['year', 'month']);
    var year = clampInt(o.year, 2026, 1600, 9999);
    var month = clampInt(o.month, 12, 1, 12);
    var monthNames = ['JANUAR', 'FEBRUAR', 'MARCIUS', 'APRILIS', 'MAJUS',
      'JUNIUS', 'JULIUS', 'AUGUSZTUS', 'SZEPTEMBER', 'OKTOBER',
      'NOVEMBER', 'DECEMBER'];
    var dayNames = ['HETFO', 'KEDD', 'SZERDA', 'CSUTORTOK', 'PENTEK',
      'SZOMBAT', 'VASARNAP'];
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    function pat(label, px, py, col) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + px + ',d1');
      a('        move.w #' + py + ',d2');
      a('        moveq #' + col + ',d3');
      a('        jsr print_at');
    }
    function pstr(label) {
      a('        lea ' + label + ',a0');
      a('        jsr print_str');
    }
    function pnumW(v) {
      a('        move.w ' + v + ',d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    function clearRowIn(py) {
      a('        move.w #2,bl_x');
      a('        move.w #' + (py * 8) + ',bl_y');
      a('        move.w #18,bl_w');
      a('        move.w #8,bl_h');
      a('        move.w #0,bl_col');
      a('        jsr blit_rect');
    }
    /* nyers kódok: O P Q A nyilak SPACE RETURN ESC */
    var scanKeys = [0x18, 0x19, 0x10, 0x20, 0x4C, 0x4D, 0x4F, 0x4E,
                    0x40, 0x44, 0x45];
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        jsr sprite_hide');
    a('        move.w #' + year + ',na_year');
    a('        move.w #' + month + ',na_month');
    a('        move.w #1,na_cursor');
    a('        jsr na_clear_marks');
    a('        jsr na_clear_prev');
    a('        jsr na_draw_all');
    a('na_loop: jsr wait_vbl');
    a('        jsr na_scan_key');
    a('        tst.w d0');
    a('        beq na_loop');
    a('        cmpi.w #$45,d0');              /* ESC */
    a('        beq na_quit');
    a('        cmpi.w #$18,d0');              /* O: előző hónap */
    a('        beq na_prev_month');
    a('        cmpi.w #$19,d0');              /* P: következő hónap */
    a('        beq na_next_month');
    a('        cmpi.w #$10,d0');              /* Q: előző év */
    a('        beq na_prev_year');
    a('        cmpi.w #$20,d0');              /* A: következő év */
    a('        beq na_next_year');
    a('        cmpi.w #$4F,d0');              /* bal nyíl */
    a('        beq na_cur_left');
    a('        cmpi.w #$4E,d0');              /* jobb nyíl */
    a('        beq na_cur_right');
    a('        cmpi.w #$4C,d0');              /* fel nyíl */
    a('        beq na_cur_up');
    a('        cmpi.w #$4D,d0');              /* le nyíl */
    a('        beq na_cur_down');
    a('        cmpi.w #$40,d0');              /* SPACE jelölés */
    a('        beq na_toggle');
    a('        cmpi.w #$44,d0');              /* RETURN is jelöl */
    a('        beq na_toggle');
    a('        bra na_loop');
    a('na_quit: moveq #2,d0');
    a('        rts');
    a('na_prev_month: cmpi.w #1,na_month');
    a('        bgt na_pm1');
    a('        move.w #12,na_month');
    a('        bra na_prev_year');
    a('na_pm1: subq.w #1,na_month');
    a('        bra na_changed');
    a('na_next_month: cmpi.w #12,na_month');
    a('        blt na_nm1');
    a('        move.w #1,na_month');
    a('        bra na_next_year');
    a('na_nm1: addq.w #1,na_month');
    a('        bra na_changed');
    a('na_prev_year: cmpi.w #1600,na_year');
    a('        ble na_limit');
    a('        subq.w #1,na_year');
    a('        jsr na_clear_marks');
    a('        bra na_changed');
    a('na_next_year: cmpi.w #9999,na_year');
    a('        bge na_limit');
    a('        addq.w #1,na_year');
    a('        jsr na_clear_marks');
    a('        bra na_changed');
    a('na_limit: jsr sfx_bad');
    a('        bra na_loop');
    a('na_changed: jsr na_calc');
    a('        move.w na_cursor,d0');
    a('        cmp.w na_days,d0');
    a('        ble na_ch1');
    a('        move.w na_days,na_cursor');
    a('na_ch1: jsr sfx_hit');
    a('        jsr na_draw_all');
    a('        bra na_loop');
    a('na_cur_left: cmpi.w #1,na_cursor');
    a('        ble na_loop');
    a('        subq.w #1,na_cursor');
    a('        bra na_cur_draw');
    a('na_cur_right: move.w na_cursor,d0');
    a('        cmp.w na_days,d0');
    a('        bge na_loop');
    a('        addq.w #1,na_cursor');
    a('        bra na_cur_draw');
    a('na_cur_up: cmpi.w #7,na_cursor');
    a('        ble na_loop');
    a('        subi.w #7,na_cursor');
    a('        bra na_cur_draw');
    a('na_cur_down: move.w na_cursor,d0');
    a('        addi.w #7,d0');
    a('        cmp.w na_days,d0');
    a('        bgt na_loop');
    a('        addi.w #7,na_cursor');
    a('na_cur_draw: jsr na_draw_grid');
    a('        jsr na_draw_info');
    a('        bra na_loop');
    a('na_toggle: move.w na_cursor,na_day');
    a('        jsr na_mark_index');
    a('        lea na_marks,a0');
    a('        move.w na_midx,d1');
    a('        tst.b (a0,d1.w)');
    a('        bne na_tg_off');
    a('        move.b #1,(a0,d1.w)');
    a('        jsr sfx_hit');
    a('        bra na_tg_done');
    a('na_tg_off: clr.b (a0,d1.w)');
    a('        jsr sfx_noise');
    a('na_tg_done: jsr na_draw_grid');
    a('        jsr na_draw_info');
    a('        bra na_loop');
    /* jelölés-index: (hónap-1)*31 + nap-1, na_day alapján */
    a('na_mark_index: move.w na_month,d0');
    a('        subq.w #1,d0');
    a('        mulu #31,d0');
    a('        add.w na_day,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,na_midx');
    a('        rts');
    a('na_clear_marks: lea na_marks,a0');
    a('        move.w #371,d0');
    a('na_cm_loop: clr.b (a0)+');
    a('        dbra d0,na_cm_loop');
    a('        rts');
    a('na_clear_prev: lea na_prev,a0');
    a('        move.w #127,d0');
    a('na_cp_loop: clr.b (a0)+');
    a('        dbra d0,na_cp_loop');
    a('        rts');
    /* --- hónap hossza + első nap hétköznapja (hétfő=0) --- */
    a('na_calc: lea na_dim,a0');
    a('        move.w na_month,d0');
    a('        subq.w #1,d0');
    a('        move.b (a0,d0.w),d1');
    a('        andi.w #$FF,d1');
    a('        move.w d1,na_days');
    a('        cmpi.w #2,na_month');
    a('        bne na_first');
    /* szökőév: %400==0 igen, %100==0 nem, %4==0 igen */
    a('        move.w na_year,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #400,d0');
    a('        swap d0');
    a('        tst.w d0');
    a('        beq na_leap');
    a('        move.w na_year,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #100,d0');
    a('        swap d0');
    a('        tst.w d0');
    a('        beq na_first');
    a('        move.w na_year,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #4,d0');
    a('        swap d0');
    a('        tst.w d0');
    a('        bne na_first');
    a('na_leap: move.w #29,na_days');
    /* Sakamoto: y -= (m<3); dow=(y+y/4-y/100+y/400+t[m-1]+1)%7,
       0=vasárnap; hétfő=0 alakra (dow+6)%7 */
    a('na_first: move.w na_year,na_y2');
    a('        cmpi.w #3,na_month');
    a('        bge na_f1');
    a('        subq.w #1,na_y2');
    a('na_f1: move.w na_y2,na_sum');
    a('        move.w na_y2,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #4,d0');
    a('        andi.l #$FFFF,d0');
    a('        add.w d0,na_sum');
    a('        move.w na_y2,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #100,d0');
    a('        andi.l #$FFFF,d0');
    a('        sub.w d0,na_sum');
    a('        move.w na_y2,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #400,d0');
    a('        andi.l #$FFFF,d0');
    a('        add.w d0,na_sum');
    a('        lea na_t,a0');
    a('        move.w na_month,d0');
    a('        subq.w #1,d0');
    a('        move.b (a0,d0.w),d1');
    a('        andi.w #$FF,d1');
    a('        add.w d1,na_sum');
    a('        addq.w #1,na_sum');
    a('        move.w na_sum,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #7,d0');
    a('        swap d0');
    a('        addq.w #6,d0');
    a('        cmpi.w #7,d0');
    a('        blt na_f2');
    a('        subi.w #7,d0');
    a('na_f2: move.w d0,na_first_dow');
    a('        rts');
    /* --- billentyű-olvasás él-érzékeléssel (előző állapot) --- */
    a('na_scan_key: jsr poll_kbd');         /* key_down helyett, lásd ot_ */
    a('        move.w #0,na_ki');
    a('na_sk_loop: lea na_keys,a0');
    a('        move.w na_ki,d0');
    a('        move.b (a0,d0.w),d1');
    a('        andi.w #$FF,d1');
    a('        beq na_sk_done');
    a('        move.w d1,na_code');
    a('        lea keystate,a0');
    a('        tst.b (a0,d1.w)');
    a('        beq na_sk_up');
    a('        lea na_prev,a0');
    a('        move.w na_code,d1');
    a('        tst.b (a0,d1.w)');
    a('        bne na_sk_next');
    a('        move.b #1,(a0,d1.w)');
    a('        move.w na_code,d0');
    a('        rts');
    a('na_sk_up: lea na_prev,a0');
    a('        move.w na_code,d1');
    a('        clr.b (a0,d1.w)');
    a('na_sk_next: addq.w #1,na_ki');
    a('        bra na_sk_loop');
    a('na_sk_done: moveq #0,d0');
    a('        rts');
    /* --- rajzolás --- */
    a('na_draw_all: jsr na_calc');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        moveq #1,d0');
    a('        moveq #2,d1');
    a('        move.w #38,d2');
    a('        move.w #28,d3');
    a('        jsr draw_border');
    /* hónapnév középen, év alatta */
    a('        lea na_months,a0');
    a('        move.w na_month,d0');
    a('        subq.w #1,d0');
    a('        lsl.w #2,d0');
    a('        move.l (a0,d0.w),a0');
    a('        move.w #3,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        move.w #18,tx');
    a('        move.w #4,ty');
    a('        move.w #1,tfg');
    a('        move.w #0,tbg');
    pnumW('na_year');
    /* hétköznap-fejléc hétfőtől */
    ['HET', 'KED', 'SZE', 'CSU', 'PEN', 'SZO', 'VAS'].forEach(
      function (d, i) {
        pat('na_wd' + i, 5 + i * 5, 6, i >= 5 ? 4 : 2);
      });
    a('        jsr na_draw_grid');
    a('        jsr na_draw_info');
    pat('na_help1', 3, 24, 2);
    pat('na_help2', 3, 25, 2);
    pat('na_help3', 3, 26, 2);
    a('        move.w na_month,lives');
    a('        rts');
    a('na_draw_grid:');
    for (var r = 0; r < 6; r++) clearRowIn(8 + r * 2);
    a('        move.w #1,na_day');
    a('na_dg_loop: move.w na_day,d0');
    a('        cmp.w na_days,d0');
    a('        bgt na_dg_done');
    a('        move.w na_first_dow,d0');
    a('        add.w na_day,d0');
    a('        subq.w #1,d0');
    a('        move.w d0,na_pos');
    a('        andi.l #$FFFF,d0');
    a('        divu #7,d0');
    a('        move.w d0,na_row');
    a('        swap d0');
    a('        move.w d0,na_col');
    a('        move.w na_col,d0');
    a('        mulu #5,d0');
    a('        addi.w #5,d0');
    a('        move.w d0,na_x');
    a('        move.w na_row,d0');
    a('        lsl.w #1,d0');
    a('        addi.w #8,d0');
    a('        move.w d0,na_y');
    /* szín: jelölt zöld, hétvége piros, egyéb tinta; kurzor háttere */
    a('        move.w #1,na_fg');
    a('        cmpi.w #5,na_col');
    a('        blt na_dg_c1');
    a('        move.w #4,na_fg');
    a('na_dg_c1: jsr na_mark_index');
    a('        lea na_marks,a0');
    a('        move.w na_midx,d1');
    a('        move.b (a0,d1.w),d0');
    a('        andi.w #$FF,d0');
    a('        move.w d0,na_marked');
    a('        beq na_dg_c2');
    a('        move.w #5,na_fg');
    a('na_dg_c2: move.w #0,tbg');
    a('        move.w na_day,d0');
    a('        cmp.w na_cursor,d0');
    a('        bne na_dg_c3');
    a('        move.w #2,tbg');
    a('na_dg_c3: move.w na_x,tx');
    a('        cmpi.w #10,na_day');
    a('        bge na_dg_c4');
    a('        addq.w #1,tx');                /* jobbra igazítás */
    a('na_dg_c4: move.w na_y,ty');
    a('        move.w na_fg,tfg');
    pnumW('na_day');
    a('        tst.w na_marked');
    a('        beq na_dg_next');
    a('        move.b #42,d0');               /* * jelölés */
    a('        move.w na_x,d1');
    a('        addq.w #2,d1');
    a('        move.w na_y,d2');
    a('        moveq #4,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('na_dg_next: addq.w #1,na_day');
    a('        bra na_dg_loop');
    a('na_dg_done: move.w #0,tbg');
    a('        rts');
    a('na_draw_info:');
    clearRowIn(21);
    pat('na_s_selected', 3, 21, 2);
    pnumW('na_cursor');
    pstr('na_s_dot');
    /* kurzor hétköznapja */
    a('        move.w na_first_dow,d0');
    a('        add.w na_cursor,d0');
    a('        subq.w #1,d0');
    a('        andi.l #$FFFF,d0');
    a('        divu #7,d0');
    a('        swap d0');
    a('        lsl.w #2,d0');
    a('        lea na_daynames,a0');
    a('        move.l (a0,d0.w),a0');
    a('        jsr print_str');
    /* jelölések száma ebben a hónapban */
    a('        move.w #0,na_mcount');
    a('        move.w #1,na_day');
    a('na_di_loop: move.w na_day,d0');
    a('        cmp.w na_days,d0');
    a('        bgt na_di_done');
    a('        jsr na_mark_index');
    a('        lea na_marks,a0');
    a('        move.w na_midx,d1');
    a('        tst.b (a0,d1.w)');
    a('        beq na_di_next');
    a('        addq.w #1,na_mcount');
    a('na_di_next: addq.w #1,na_day');
    a('        bra na_di_loop');
    a('na_di_done:');
    clearRowIn(22);
    pat('na_s_marks', 3, 22, 2);
    pnumW('na_mcount');
    pstr('na_s_days');
    pnumW('na_days');
    a('        move.w na_mcount,d0');
    a('        andi.l #$FFFF,d0');
    a('        move.l d0,score');
    a('        move.w na_month,lives');
    a('        rts');
    str('na_s_selected', 'KIVALASZTVA: ');
    str('na_s_dot', '. ');
    str('na_s_marks', 'JELOLES: ');
    str('na_s_days', '  NAPOK: ');
    str('na_help1', 'O/P HONAP   Q/A EV');
    str('na_help2', 'NYILAK: NAP-KURZOR');
    str('na_help3', 'SPACE JELOLES   ESC VEGE');
    ['HET', 'KED', 'SZE', 'CSU', 'PEN', 'SZO', 'VAS'].forEach(
      function (d, i) { str('na_wd' + i, d); });
    monthNames.forEach(function (m, i) { str('na_m' + (i + 1), m); });
    dayNames.forEach(function (d, i) { str('na_dn' + i, d); });
    a('        even');
    a('na_months: dc.l ' + monthNames.map(function (m, i) {
      return 'na_m' + (i + 1);
    }).join(','));
    a('na_daynames: dc.l ' + dayNames.map(function (d, i) {
      return 'na_dn' + i;
    }).join(','));
    a('na_dim: dc.b 31,28,31,30,31,30,31,31,30,31,30,31');
    a('na_t: dc.b 0,3,2,5,0,3,5,1,4,6,2,4');
    a('na_keys: dc.b ' + scanKeys.join(',') + ',0');
    a('        even');
    a('na_year: dc.w 2026');
    a('na_month: dc.w 12');
    a('na_cursor: dc.w 1');
    a('na_days: dc.w 31');
    a('na_first_dow: dc.w 0');
    a('na_y2: dc.w 0');
    a('na_sum: dc.w 0');
    a('na_day: dc.w 1');
    a('na_pos: dc.w 0');
    a('na_row: dc.w 0');
    a('na_col: dc.w 0');
    a('na_x: dc.w 0');
    a('na_y: dc.w 0');
    a('na_fg: dc.w 1');
    a('na_marked: dc.w 0');
    a('na_midx: dc.w 0');
    a('na_mcount: dc.w 0');
    a('na_ki: dc.w 0');
    a('na_code: dc.w 0');
    a('na_marks: ds.b 372');
    a('na_prev: ds.b 128');
    return buildGame(P, 'Naptar app honap-raccsal, jelolessel',
      ['O/P HONAP, Q/A EV VALTAS',
       'NYILAKKAL NAP-KURZOR, SPACE JELOLES',
       'ESC = VEGE'],
      L);
  }

  /* ---------------- Szövegszerkesztő app ----------------
     Gépelés betűkkel/számokkal/space-szel: a vázban lévő tábla
     fordítja a nyers billentyűkódot karakterré, él-érzékeléssel
     (előző állapot tárolva, lenyomva tartva nem ismétlődik).
     36x24 rács, felülírásos mód, villogó karakter-kurzor
     (háttérszín), BS törlés, RETURN új sor, nyilak mozgás,
     karakter- és szószámláló, ESC kilépés.
     Opció: text = induló szöveg (ékezet nélkül, nagybetűsítve).
     score = karakterszám, lives = szószám, timer_on = 0. */
  function tplSzovegszerkeszto(p) {
    var P = params(p, 'SZOVEGSZERKESZTO');
    var o = optObj(p, ['text']);
    var initText = o.text != null ? cleanText(o.text, '', 200) : '';
    var cols = 36, rowsN = 24;
    /* nyers kód -> karakter; speciális: 8=BS 10=RETURN 27=ESC
       1=fel 2=le 3=bal 4=jobb (nyilak) */
    var keys = [];
    '1234567890'.split('').forEach(function (c, i) {
      keys.push([0x01 + i, c.charCodeAt(0)]);
    });
    'QWERTYUIOP'.split('').forEach(function (c, i) {
      keys.push([0x10 + i, c.charCodeAt(0)]);
    });
    'ASDFGHJKL'.split('').forEach(function (c, i) {
      keys.push([0x20 + i, c.charCodeAt(0)]);
    });
    'ZXCVBNM'.split('').forEach(function (c, i) {
      keys.push([0x31 + i, c.charCodeAt(0)]);
    });
    keys.push([0x38, 44]);   /* , */
    keys.push([0x39, 46]);   /* . */
    keys.push([0x3A, 47]);   /* / */
    keys.push([0x0B, 45]);   /* - */
    keys.push([0x0C, 61]);   /* = */
    keys.push([0x40, 32]);   /* SPACE */
    keys.push([0x41, 8]);    /* BS */
    keys.push([0x44, 10]);   /* RETURN */
    keys.push([0x43, 10]);   /* ENTER */
    keys.push([0x45, 27]);   /* ESC */
    keys.push([0x4C, 1]);    /* fel nyíl */
    keys.push([0x4D, 2]);    /* le nyíl */
    keys.push([0x4F, 3]);    /* bal nyíl */
    keys.push([0x4E, 4]);    /* jobb nyíl */
    var L = [];
    function a(s) { L.push(s); }
    function str(label, s) { a(label + ': dc.b "' + s + '",0'); }
    function pat(label, px, py, col) {
      a('        lea ' + label + ',a0');
      a('        move.w #' + px + ',d1');
      a('        move.w #' + py + ',d2');
      a('        moveq #' + col + ',d3');
      a('        jsr print_at');
    }
    function pstr(label) {
      a('        lea ' + label + ',a0');
      a('        jsr print_str');
    }
    function pnumW(v) {
      a('        move.w ' + v + ',d0');
      a('        andi.l #$FFFF,d0');
      a('        jsr print_num');
    }
    function clearRow(py) {
      a('        move.w #0,bl_x');
      a('        move.w #' + (py * 8) + ',bl_y');
      a('        move.w #20,bl_w');
      a('        move.w #8,bl_h');
      a('        move.w #0,bl_col');
      a('        jsr blit_rect');
    }
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        jsr sprite_hide');
    a('        jsr ed_setup');
    a('ed_loop: jsr wait_vbl');
    /* kurzor villogtatása */
    a('        addq.w #1,ed_blink_t');
    a('        cmpi.w #25,ed_blink_t');
    a('        blt ed_keyloop');
    a('        move.w #0,ed_blink_t');
    a('        move.w ed_blink,d0');
    a('        eori.w #1,d0');
    a('        move.w d0,ed_blink');
    a('        jsr ed_draw_cursor');
    a('ed_keyloop: jsr ed_scan_key');
    a('        tst.w d0');
    a('        beq ed_loop');
    a('        move.w d0,ed_ch');
    a('        cmpi.w #27,d0');               /* ESC */
    a('        beq ed_quit');
    a('        cmpi.w #8,d0');                /* BS */
    a('        beq ed_backspace');
    a('        cmpi.w #10,d0');               /* RETURN */
    a('        beq ed_newline');
    a('        cmpi.w #1,d0');
    a('        beq ed_up');
    a('        cmpi.w #2,d0');
    a('        beq ed_down');
    a('        cmpi.w #3,d0');
    a('        beq ed_left');
    a('        cmpi.w #4,d0');
    a('        beq ed_right');
    /* nyomtatható karakter beírása (felülírás) */
    a('        move.w ed_cx,ed_dx');
    a('        move.w ed_cy,ed_dy');
    a('        jsr ed_index');
    a('        lea ed_buf,a0');
    a('        move.w ed_idx,d1');
    a('        move.w ed_ch,d0');
    a('        move.b d0,(a0,d1.w)');
    a('        move.w #0,ed_dbg');
    a('        jsr ed_draw_cell');
    a('        jsr ed_advance');
    a('        jsr ed_after_move');
    a('        bra ed_loop');
    a('ed_quit: moveq #2,d0');
    a('        rts');
    a('ed_backspace: tst.w ed_cx');
    a('        bne ed_bs1');
    a('        tst.w ed_cy');
    a('        beq ed_bs_bad');
    a('        jsr ed_erase_cursor');
    a('        subq.w #1,ed_cy');
    a('        move.w #' + (cols - 1) + ',ed_cx');
    a('        bra ed_bs_del');
    a('ed_bs1: jsr ed_erase_cursor');
    a('        subq.w #1,ed_cx');
    a('ed_bs_del: move.w ed_cx,ed_dx');
    a('        move.w ed_cy,ed_dy');
    a('        jsr ed_index');
    a('        lea ed_buf,a0');
    a('        move.w ed_idx,d1');
    a('        move.b #32,(a0,d1.w)');
    a('        jsr ed_after_move');
    a('        bra ed_loop');
    a('ed_bs_bad: jsr sfx_bad');
    a('        bra ed_loop');
    a('ed_newline: jsr ed_erase_cursor');
    a('        move.w #0,ed_cx');
    a('        cmpi.w #' + (rowsN - 1) + ',ed_cy');
    a('        bge ed_nl_done');
    a('        addq.w #1,ed_cy');
    a('ed_nl_done: jsr ed_after_move');
    a('        bra ed_loop');
    a('ed_up: tst.w ed_cy');
    a('        beq ed_loop');
    a('        jsr ed_erase_cursor');
    a('        subq.w #1,ed_cy');
    a('        bra ed_mv_done');
    a('ed_down: cmpi.w #' + (rowsN - 1) + ',ed_cy');
    a('        bge ed_loop');
    a('        jsr ed_erase_cursor');
    a('        addq.w #1,ed_cy');
    a('        bra ed_mv_done');
    a('ed_left: tst.w ed_cx');
    a('        beq ed_loop');
    a('        jsr ed_erase_cursor');
    a('        subq.w #1,ed_cx');
    a('        bra ed_mv_done');
    a('ed_right: cmpi.w #' + (cols - 1) + ',ed_cx');
    a('        bge ed_loop');
    a('        jsr ed_erase_cursor');
    a('        addq.w #1,ed_cx');
    a('ed_mv_done: jsr ed_after_move');
    a('        bra ed_loop');
    /* kurzor előreléptetése gépelés után, sorvégen átfordulás */
    a('ed_advance: addq.w #1,ed_cx');
    a('        cmpi.w #' + cols + ',ed_cx');
    a('        blt ed_adv_done');
    a('        move.w #0,ed_cx');
    a('        cmpi.w #' + (rowsN - 1) + ',ed_cy');
    a('        bge ed_adv_done');
    a('        addq.w #1,ed_cy');
    a('ed_adv_done: rts');
    a('ed_after_move: move.w #1,ed_blink');
    a('        move.w #0,ed_blink_t');
    a('        jsr ed_draw_cursor');
    a('        bra ed_status');
    /* index: ed_dx/ed_dy -> ed_idx = dy*36+dx */
    a('ed_index: move.w ed_dy,d0');
    a('        mulu #' + cols + ',d0');
    a('        add.w ed_dx,d0');
    a('        move.w d0,ed_idx');
    a('        rts');
    /* cella rajzolása: ed_dx/ed_dy, háttér ed_dbg */
    a('ed_draw_cell: jsr ed_index');
    a('        lea ed_buf,a0');
    a('        move.w ed_idx,d1');
    a('        move.b (a0,d1.w),d0');
    a('        andi.w #$FF,d0');
    a('        move.w ed_dx,d1');
    a('        addq.w #2,d1');
    a('        move.w ed_dy,d2');
    a('        addq.w #3,d2');
    a('        moveq #1,d3');
    a('        move.w ed_dbg,d4');
    a('        bra put_char');
    a('ed_draw_cursor: move.w ed_cx,ed_dx');
    a('        move.w ed_cy,ed_dy');
    a('        move.w #0,ed_dbg');
    a('        tst.w ed_blink');
    a('        beq ed_dc_go');
    a('        move.w #2,ed_dbg');
    a('ed_dc_go: bra ed_draw_cell');
    a('ed_erase_cursor: move.w ed_cx,ed_dx');
    a('        move.w ed_cy,ed_dy');
    a('        move.w #0,ed_dbg');
    a('        bra ed_draw_cell');
    /* --- billentyű-olvasás él-érzékeléssel --- */
    a('ed_scan_key: jsr poll_kbd');         /* key_down helyett, lásd ot_ */
    a('        move.w #0,ed_ki');
    a('ed_sk_loop: lea ed_keys,a0');
    a('        move.w ed_ki,d0');
    a('        lsl.w #1,d0');
    a('        move.b (a0,d0.w),d1');
    a('        andi.w #$FF,d1');
    a('        beq ed_sk_done');
    a('        move.w d1,ed_code');
    a('        addq.w #1,d0');
    a('        move.b (a0,d0.w),d1');
    a('        andi.w #$FF,d1');
    a('        move.w d1,ed_kch');
    a('        lea keystate,a0');
    a('        move.w ed_code,d1');
    a('        tst.b (a0,d1.w)');
    a('        beq ed_sk_up');
    a('        lea ed_prev,a0');
    a('        move.w ed_code,d1');
    a('        tst.b (a0,d1.w)');
    a('        bne ed_sk_next');
    a('        move.b #1,(a0,d1.w)');
    a('        move.w ed_kch,d0');
    a('        rts');
    a('ed_sk_up: lea ed_prev,a0');
    a('        move.w ed_code,d1');
    a('        clr.b (a0,d1.w)');
    a('ed_sk_next: addq.w #1,ed_ki');
    a('        bra ed_sk_loop');
    a('ed_sk_done: moveq #0,d0');
    a('        rts');
    /* --- számlálók + státuszsor --- */
    a('ed_status: move.w #0,ed_chars');
    a('        move.w #0,ed_words');
    a('        move.w #1,ed_inspace');
    a('        lea ed_buf,a0');
    a('        move.w #0,ed_i');
    a('ed_st_loop: cmpi.w #' + (cols * rowsN) + ',ed_i');
    a('        bge ed_st_draw');
    a('        move.w ed_i,d1');
    a('        move.b (a0,d1.w),d0');
    a('        andi.w #$FF,d0');
    a('        cmpi.w #32,d0');
    a('        beq ed_st_space');
    a('        addq.w #1,ed_chars');
    a('        tst.w ed_inspace');
    a('        beq ed_st_next');
    a('        addq.w #1,ed_words');          /* szó kezdődik */
    a('        move.w #0,ed_inspace');
    a('        bra ed_st_next');
    a('ed_st_space: move.w #1,ed_inspace');
    a('ed_st_next: addq.w #1,ed_i');
    a('        bra ed_st_loop');
    a('ed_st_draw:');
    clearRow(1);
    pat('ed_s_chars', 1, 1, 2); pnumW('ed_chars');
    pstr('ed_s_words'); pnumW('ed_words');
    pstr('ed_s_row');
    a('        move.w ed_cy,d0');
    a('        addq.w #1,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    pstr('ed_s_col');
    a('        move.w ed_cx,d0');
    a('        addq.w #1,d0');
    a('        andi.l #$FFFF,d0');
    a('        jsr print_num');
    a('        move.w ed_chars,d0');
    a('        andi.l #$FFFF,d0');
    a('        move.l d0,score');
    a('        move.w ed_words,lives');
    a('        rts');
    /* --- beállítás --- */
    a('ed_setup: jsr cls');
    a('        jsr bg_draw');
    a('        lea ed_s_title,a0');
    a('        move.w #0,d2');
    a('        moveq #2,d3');
    a('        jsr print_center');
    a('        moveq #1,d0');
    a('        moveq #2,d1');
    a('        move.w #38,d2');
    a('        move.w #26,d3');
    a('        jsr draw_border');
    pat('ed_help1', 1, 28, 2);
    pat('ed_help2', 1, 29, 2);
    /* puffer ürítése szóközökkel */
    a('        lea ed_buf,a0');
    a('        move.w #' + (cols * rowsN - 1) + ',d0');
    a('ed_su_clr: move.b #32,(a0)+');
    a('        dbra d0,ed_su_clr');
    a('        lea ed_prev,a0');
    a('        move.w #127,d0');
    a('ed_su_prev: clr.b (a0)+');
    a('        dbra d0,ed_su_prev');
    a('        move.w #0,ed_cx');
    a('        move.w #0,ed_cy');
    a('        move.w #1,ed_blink');
    a('        move.w #0,ed_blink_t');
    /* induló szöveg bemásolása */
    a('        lea ed_init,a0');
    a('        move.l a0,ed_src');
    a('ed_su_copy: move.l ed_src,a0');
    a('        move.b (a0)+,d0');
    a('        beq ed_su_draw');
    a('        move.l a0,ed_src');
    a('        andi.w #$FF,d0');
    a('        move.w d0,ed_ch');
    a('        move.w ed_cx,ed_dx');
    a('        move.w ed_cy,ed_dy');
    a('        jsr ed_index');
    a('        lea ed_buf,a0');
    a('        move.w ed_idx,d1');
    a('        move.w ed_ch,d0');
    a('        move.b d0,(a0,d1.w)');
    a('        jsr ed_advance');
    a('        cmpi.w #' + (rowsN - 1) + ',ed_cy');
    a('        blt ed_su_copy');
    a('        cmpi.w #' + (cols - 1) + ',ed_cx');
    a('        blt ed_su_copy');
    /* teljes szöveg kirajzolása cellánként */
    a('ed_su_draw: move.w #0,ed_dy');
    a('ed_su_y: cmpi.w #' + rowsN + ',ed_dy');
    a('        bge ed_su_done');
    a('        move.w #0,ed_dx');
    a('ed_su_x: cmpi.w #' + cols + ',ed_dx');
    a('        bge ed_su_ynext');
    a('        jsr ed_index');
    a('        lea ed_buf,a0');
    a('        move.w ed_idx,d1');
    a('        cmpi.b #32,(a0,d1.w)');
    a('        beq ed_su_skip');              /* üres cella: háttér marad */
    a('        move.w #0,ed_dbg');
    a('        jsr ed_draw_cell');
    a('ed_su_skip:');
    a('        addq.w #1,ed_dx');
    a('        bra ed_su_x');
    a('ed_su_ynext: addq.w #1,ed_dy');
    a('        bra ed_su_y');
    a('ed_su_done: jsr ed_draw_cursor');
    a('        bra ed_status');
    str('ed_s_title', P.title);
    str('ed_s_chars', 'KARAKTER ');
    str('ed_s_words', '  SZO ');
    str('ed_s_row', '  SOR ');
    str('ed_s_col', '  OSZLOP ');
    str('ed_help1', 'BETUK, SZAMOK, SPACE, BS, RETURN=UJSOR');
    str('ed_help2', 'NYILAK MOZGAS, ESC VEGE, FELULIRAS MOD');
    str('ed_init', initText);
    a('ed_keys:');
    keys.forEach(function (k) {
      a('        dc.b ' + k[0] + ',' + k[1]);
    });
    a('        dc.b 0,0');
    a('        even');
    a('ed_cx: dc.w 0');
    a('ed_cy: dc.w 0');
    a('ed_dx: dc.w 0');
    a('ed_dy: dc.w 0');
    a('ed_dbg: dc.w 0');
    a('ed_idx: dc.w 0');
    a('ed_ch: dc.w 0');
    a('ed_blink: dc.w 1');
    a('ed_blink_t: dc.w 0');
    a('ed_ki: dc.w 0');
    a('ed_code: dc.w 0');
    a('ed_kch: dc.w 0');
    a('ed_chars: dc.w 0');
    a('ed_words: dc.w 0');
    a('ed_inspace: dc.w 1');
    a('ed_i: dc.w 0');
    a('        even');
    a('ed_src: dc.l 0');
    a('ed_buf: ds.b ' + (cols * rowsN));
    a('ed_prev: ds.b 128');
    return buildGame(P, 'Szovegszerkeszto app karakter/szo szamlaloval',
      ['GEPELJ BETUKET ES SZAMOKAT',
       'BS TOROL, RETURN UJ SOR, NYILAK MOZGAS',
       'ESC = VEGE'],
      L);
  }

  function tplPong(p) {
    var P = params(p, 'PONG');
    var target = clampInt(p && p.target, 7, 3, 15);
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        jsr pg_setup');
    a('pg_loop: jsr wait_vbl');
    a('        jsr tick_timer');
    a('        tst.w d0');
    a('        bne pg_lose');
    a('        jsr hud_draw');
    a('        jsr read_input');
    a('        move.w d0,pg_in');
    a('        andi.w #32,d0');
    a('        bne pg_quit');
    a('        move.w pg_in,d0');
    a('        andi.w #15,d0');
    a('        beq pg_pclamp');
    a('        jsr pg_erase_player');
    a('        move.w pg_in,d0');
    a('        andi.w #1,d0');
    a('        beq pg_pno_up');
    a('        subq.w #1,pg_py');
    a('pg_pno_up: move.w pg_in,d0');
    a('        andi.w #2,d0');
    a('        beq pg_pno_down');
    a('        addq.w #1,pg_py');
    a('pg_pno_down: move.w pg_in,d0');
    a('        andi.w #4,d0');
    a('        beq pg_pno_left');
    a('        subq.w #1,pg_px');
    a('pg_pno_left: move.w pg_in,d0');
    a('        andi.w #8,d0');
    a('        beq pg_pclamp');
    a('        addq.w #1,pg_px');
    a('pg_pclamp: cmpi.w #3,pg_py');
    a('        bge pg_pok');
    a('        move.w #3,pg_py');
    a('pg_pok: cmpi.w #23,pg_py');
    a('        ble pg_xclamp');
    a('        move.w #23,pg_py');
    a('pg_xclamp: cmpi.w #4,pg_px');
    a('        bge pg_pdraw');
    a('        move.w #4,pg_px');
    a('pg_pdraw: cmpi.w #17,pg_px');
    a('        ble pg_pdraw_go');
    a('        move.w #17,pg_px');
    a('pg_pdraw_go: jsr pg_draw_player');
    a('        jsr pg_ai');
    a('        addq.w #1,pg_t');
    a('        move.w pg_t,d0');
    a('        cmp.w pg_pace,d0');
    a('        blt pg_loop');
    a('        move.w #0,pg_t');
    a('        jsr pg_ball_step');
    a('        tst.w d0');
    a('        beq pg_loop');
    a('        cmpi.w #1,d0');
    a('        beq pg_win');
    a('        cmpi.w #2,d0');
    a('        beq pg_lose');
    a('        bra pg_loop');
    a('pg_win: moveq #1,d0');
    a('        rts');
    a('pg_lose: moveq #0,d0');
    a('        rts');
    a('pg_quit: moveq #2,d0');
    a('        rts');
    a('pg_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        moveq #3,d0');
    a('        moveq #2,d1');
    a('        move.w #34,d2');
    a('        move.w #26,d3');
    a('        jsr draw_border');
    a('        move.w #0,pg_i');
    a('pg_center: move.b #124,d0');
    a('        move.w #20,d1');
    a('        move.w pg_i,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #2,pg_i');
    a('        cmpi.w #26,pg_i');
    a('        blt pg_center');
    a('        move.w #4,pg_px');
    a('        move.w #14,pg_py');
    a('        jsr pg_draw_player');
    a('        move.w #35,pg_ax');
    a('        move.w #14,pg_ay');
    a('        jsr pg_draw_ai');
    a('        jsr pg_ball_reset');
    a('        jsr pg_draw_ball');
    a('        rts');
    a('pg_erase_player:');
    a('        move.w #0,pg_i');
    a('pg_ep_l: move.b #32,d0');
    a('        move.w pg_px,d1');
    a('        move.w pg_py,d2');
    a('        add.w pg_i,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,pg_i');
    a('        cmpi.w #5,pg_i');
    a('        blt pg_ep_l');
    a('        rts');
    a('pg_draw_player:');
    a('        move.w #0,pg_i');
    a('pg_dp_l: move.b #61,d0');
    a('        move.w pg_px,d1');
    a('        move.w pg_py,d2');
    a('        add.w pg_i,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,pg_i');
    a('        cmpi.w #5,pg_i');
    a('        blt pg_dp_l');
    a('        rts');
    a('pg_erase_ai:');
    a('        move.w #0,pg_i');
    a('pg_ea_l: move.b #32,d0');
    a('        move.w pg_ax,d1');
    a('        move.w pg_ay,d2');
    a('        add.w pg_i,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,pg_i');
    a('        cmpi.w #5,pg_i');
    a('        blt pg_ea_l');
    a('        rts');
    a('pg_draw_ai:');
    a('        move.w #0,pg_i');
    a('pg_da_l: move.b #35,d0');
    a('        move.w pg_ax,d1');
    a('        move.w pg_ay,d2');
    a('        add.w pg_i,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,pg_i');
    a('        cmpi.w #5,pg_i');
    a('        blt pg_da_l');
    a('        rts');
    a('pg_ai: move.w pg_by,d0');
    a('        cmp.w pg_ay,d0');
    a('        beq pg_ai_done');
    a('        blt pg_ai_up');
    a('        jsr pg_erase_ai');
    a('        addq.w #1,pg_ay');
    a('        bra pg_ai_clamp');
    a('pg_ai_up: jsr pg_erase_ai');
    a('        subq.w #1,pg_ay');
    a('pg_ai_clamp: cmpi.w #3,pg_ay');
    a('        bge pg_ai_ok');
    a('        move.w #3,pg_ay');
    a('pg_ai_ok: cmpi.w #23,pg_ay');
    a('        ble pg_ai_draw');
    a('        move.w #23,pg_ay');
    a('pg_ai_draw: jsr pg_draw_ai');
    a('pg_ai_done: rts');
    a('pg_ball_reset:');
    a('        move.w #20,pg_bx');
    a('        move.w #15,pg_by');
    a('        move.w #1,pg_dx');
    a('        move.w #-1,pg_dy');
    a('        move.w #0,pg_t');
    a('        rts');
    a('pg_draw_ball:');
    a('        move.b #79,d0');
    a('        move.w pg_bx,d1');
    a('        move.w pg_by,d2');
    a('        moveq #2,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        rts');
    a('pg_erase_ball:');
    a('        move.b #32,d0');
    a('        move.w pg_bx,d1');
    a('        move.w pg_by,d2');
    a('        moveq #0,d3');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        rts');
    a('pg_ball_step:');
    a('        jsr pg_erase_ball');
    a('        move.w pg_bx,pg_oldbx');
    a('        move.w pg_dx,d0');
    a('        add.w d0,pg_bx');
    a('        move.w pg_dy,d0');
    a('        add.w d0,pg_by');
    a('        cmpi.w #3,pg_by');
    a('        bge pg_top_ok');
    a('        move.w #3,pg_by');
    a('        neg.w pg_dy');
    a('        jsr sfx_hit');
    a('pg_top_ok: cmpi.w #27,pg_by');
    a('        ble pg_player_collision');
    a('        move.w #27,pg_by');
    a('        neg.w pg_dy');
    a('        jsr sfx_hit');
    a('pg_player_collision:');
    a('        tst.w pg_dx');
    a('        bge pg_ai_collision');
    a('        move.w pg_oldbx,d0');
    a('        cmp.w pg_px,d0');
    a('        blt pg_side');
    a('        move.w pg_bx,d0');
    a('        cmp.w pg_px,d0');
    a('        bgt pg_side');
    a('        move.w pg_by,d0');
    a('        cmp.w pg_py,d0');
    a('        blt pg_side');
    a('        move.w pg_py,d0');
    a('        addq.w #4,d0');
    a('        cmp.w pg_by,d0');
    a('        blt pg_side');
    a('        move.w pg_px,d0');
    a('        addq.w #2,d0');
    a('        move.w d0,pg_bx');
    a('        neg.w pg_dx');
    a('        jsr sfx_hit');
    a('        bra pg_draw');
    a('pg_ai_collision:');
    a('        tst.w pg_dx');
    a('        ble pg_side');
    a('        move.w pg_oldbx,d0');
    a('        cmp.w pg_ax,d0');
    a('        bgt pg_side');
    a('        move.w pg_bx,d0');
    a('        cmp.w pg_ax,d0');
    a('        blt pg_side');
    a('        move.w pg_by,d0');
    a('        cmp.w pg_ay,d0');
    a('        blt pg_side');
    a('        move.w pg_ay,d0');
    a('        addq.w #4,d0');
    a('        cmp.w pg_by,d0');
    a('        blt pg_side');
    a('        move.w pg_ax,d0');
    a('        subq.w #2,d0');
    a('        move.w d0,pg_bx');
    a('        neg.w pg_dx');
    a('        jsr sfx_hit');
    a('        bra pg_draw');
    a('pg_side: cmpi.w #4,pg_bx');
    a('        bge pg_right_test');
    a('        subq.w #1,lives');
    a('        jsr sfx_bad');
    a('        tst.w lives');
    a('        beq pg_out_lose');
    a('        jsr pg_ball_reset');
    a('        bra pg_draw');
    a('pg_right_test: cmpi.w #35,pg_bx');
    a('        ble pg_draw');
    a('        move.l score,d0');
    a('        addq.l #1,d0');
    a('        move.l d0,score');
    a('        cmpi.l #' + target + ',d0');
    a('        bge pg_out_win');
    a('        jsr pg_ball_reset');
    a('pg_draw: jsr pg_draw_ball');
    a('        moveq #0,d0');
    a('        rts');
    a('pg_out_win: moveq #1,d0');
    a('        rts');
    a('pg_out_lose: moveq #2,d0');
    a('        rts');
    a('        even');
    a('pg_px: dc.w 4');
    a('pg_py: dc.w 14');
    a('pg_ax: dc.w 35');
    a('pg_ay: dc.w 14');
    a('pg_bx: dc.w 20');
    a('pg_oldbx: dc.w 20');
    a('pg_by: dc.w 15');
    a('pg_dx: dc.w 1');
    a('pg_dy: dc.w -1');
    a('pg_in: dc.w 0');
    a('pg_t: dc.w 0');
    a('pg_pace: dc.w ' + Math.max(1, pace(P.speed, 8)));
    a('pg_i: dc.w 0');
    return buildGame(P, 'Pong ket utovel es AI ellenfel', ['Q/A FEL-LE, O/P BAL-JOBB', 'ESC = VEGE'], L);
  }

  function tplPaint(p) {
    var P = params(p, 'PIXEL PAINT');
    var L = [];
    function a(s) { L.push(s); }
    a('game_start:');
    a('        move.w #0,timer_on');
    a('        jsr pt_setup');
    a('pt_loop: jsr wait_vbl');
    a('        jsr pt_pick_color');
    a('        jsr read_input');
    a('        move.w d0,pt_in');
    a('        andi.w #32,d0');
    a('        bne pt_quit');
    a('        addq.w #1,pt_t');
    a('        move.w pt_t,d0');
    a('        cmp.w pt_pace,d0');
    a('        blt pt_actions');
    a('        move.w #0,pt_t');
    a('        move.w pt_in,d0');
    a('        andi.w #1,d0');
    a('        beq pt_down');
    a('        subq.w #4,pt_y');
    a('        bra pt_clamp');
    a('pt_down: move.w pt_in,d0');
    a('        andi.w #2,d0');
    a('        beq pt_left');
    a('        addq.w #4,pt_y');
    a('        bra pt_clamp');
    a('pt_left: move.w pt_in,d0');
    a('        andi.w #4,d0');
    a('        beq pt_right');
    a('        subq.w #4,pt_x');
    a('        bra pt_clamp');
    a('pt_right: move.w pt_in,d0');
    a('        andi.w #8,d0');
    a('        beq pt_clamp');
    a('        addq.w #4,pt_x');
    a('pt_clamp: jsr pt_clamp_coords');
    a('pt_actions: move.w pt_in,d0');
    a('        andi.w #16,d0');
    a('        beq pt_line');
    a('        jsr pt_plot');
    a('        bra pt_cursor');
    a('pt_line: move.w pt_in,d0');
    a('        andi.w #64,d0');
    a('        beq pt_cursor');
    a('        jsr pt_line_draw');
    a('pt_cursor: jsr pt_draw_cursor');
    a('        bra pt_loop');
    a('pt_quit: jsr sprite_hide');
    a('        moveq #2,d0');
    a('        rts');
    a('pt_pick_color:');
    a('        move.w #0,pt_i');
    a('pt_pick_loop: move.w pt_i,d0');
    a('        addq.w #1,d0');
    a('        jsr key_down');
    a('        tst.w d0');
    a('        beq pt_pick_next');
    a('        move.w pt_i,d0');
    a('        addq.w #1,d0');
    a('        move.w d0,pt_col');
    a('pt_pick_next: addq.w #1,pt_i');
    a('        cmpi.w #9,pt_i');
    a('        blt pt_pick_loop');
    a('        rts');
    a('pt_clamp_coords:');
    a('        move.w pt_x,d0');
    a('        tst.w d0');
    a('        bge pt_x_ok');
    a('        moveq #0,d0');
    a('        move.w d0,pt_x');
    a('pt_x_ok: cmpi.w #319,pt_x');
    a('        ble pt_y_check');
    a('        move.w #319,pt_x');
    a('pt_y_check: move.w pt_y,d0');
    a('        tst.w d0');
    a('        bge pt_y_ok');
    a('        moveq #0,d0');
    a('        move.w d0,pt_y');
    a('pt_y_ok: cmpi.w #255,pt_y');
    a('        ble pt_done');
    a('        move.w #255,pt_y');
    a('pt_done: rts');
    a('pt_plot:');
    a('        move.w pt_x,d0');
    a('        move.w pt_y,d1');
    a('        move.w pt_col,d2');
    a('        jsr plot_px');
    a('        move.w pt_x,pt_oldx');
    a('        move.w pt_y,pt_oldy');
    a('        rts');
    a('pt_line_draw:');
    a('        move.w pt_oldx,ln_x0');
    a('        move.w pt_oldy,ln_y0');
    a('        move.w pt_x,ln_x1');
    a('        move.w pt_y,ln_y1');
    a('        move.w pt_col,ln_col');
    a('        jsr line_px');
    a('        move.w pt_x,pt_oldx');
    a('        move.w pt_y,pt_oldy');
    a('        rts');
    a('pt_draw_cursor:');
    a('        move.w pt_x,d0');
    a('        move.w pt_y,d1');
    a('        jsr sprite_set');
    a('        rts');
    a('pt_setup:');
    a('        jsr cls');
    a('        jsr bg_draw');
    a('        move.w #160,pt_x');
    a('        move.w #128,pt_y');
    a('        move.w pt_x,pt_oldx');
    a('        move.w pt_y,pt_oldy');
    a('        move.w #1,pt_col');
    a('        move.w #0,pt_t');
    a('        lea s_paint_help,a0');
    a('        moveq #1,d1');
    a('        moveq #0,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        lea s_paint_help2,a0');
    a('        moveq #1,d1');
    a('        moveq #1,d2');
    a('        moveq #2,d3');
    a('        jsr print_at');
    a('        jsr pt_draw_cursor');
    a('        rts');
    a('s_paint_help: dc.b "Q/A/O/P MOZGAS, 1-9 SZIN",0');
    a('s_paint_help2: dc.b "SPACE PONT, RETURN VONAL, ESC VEGE",0');
    a('        even');
    a('pt_x: dc.w 160');
    a('pt_y: dc.w 128');
    a('pt_oldx: dc.w 160');
    a('pt_oldy: dc.w 128');
    a('pt_col: dc.w 1');
    a('pt_in: dc.w 0');
    a('pt_t: dc.w 0');
    a('pt_pace: dc.w ' + Math.max(1, pace(P.speed, 4)));
    a('pt_i: dc.w 0');
    return buildGame(P, 'Pixel paint hardver-sprite kurzorral, pont es vonal rajzolassal', ['MOZGAS: Q/A/O/P VAGY NYILAK', '1-9 SZIN, SPACE PONT, RETURN VONAL'], L);
  }

  var GLOBAL_OPTS = ['loadingScreen', 'background', 'settings', 'sprites', 'music'];
  var TEMPLATES = {
    labirintus_mc: { desc: 'Labirintus szellemmel, pontokkal, kijárattal; globális opciók: loadingScreen, background, settings, sprites (copper + hardver sprite)', options: GLOBAL_OPTS, build: tplLabirintus },
    galaga_mc: { desc: 'Űrhajós lövöldözős idegen flottával; opciók: twoPlayer, bonusLevel, coins, wavePattern (sine); globális opciók: loadingScreen, background, settings, sprites', options: ['twoPlayer','bonusLevel','coins','wavePattern'].concat(GLOBAL_OPTS), build: tplGalaga },
    pacman_mc: { desc: 'Pontgyűjtés labirintusban, 3 szellemmel, erő-csillaggal; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplPacman },
    snake_mc: { desc: 'Kígyó csillaggyűjtéssel, célhosszal (target); globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplSnake },
    breakout_mc: { desc: 'Falbontó ütővel, téglasorokkal; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplBreakout },
    autos_mc: { desc: 'Autós szimulátor görgő úttal, akadályokkal, távcéllal (distance); globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplAutos },
    sokoban_mc: { desc: 'Doboztolás célokkal, lépésszámmal, R újraindítással; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplSokoban },
    platform_mc: { desc: 'Platformjáték gravitációval, csillagokkal, zászlóval; opciók: instructions, collectibles, enemies, goal; globális opciók: loadingScreen, background, settings, sprites', options: ['instructions','collectibles','enemies','goal'].concat(GLOBAL_OPTS), build: tplPlatform },
    szamologep_mc: { desc: 'Hasznos app: számológép összeadás/kivonás/szorzás/osztás műveletekkel, billentyűzettel; globális opciók: loadingScreen, background, settings, sprites, music', options: GLOBAL_OPTS, build: tplSzamologep },
    pong_mc: { desc: 'Pong két ütővel, AI ellenféllel és pontszámlálással; opció: target', options: ['target'].concat(GLOBAL_OPTS), build: tplPong },
    paint_mc: { desc: 'Pixel paint hardver-sprite kurzorral, 9 színnel, pont- és vonalrajzolással', options: GLOBAL_OPTS, build: tplPaint },
    fps_mc: { desc: 'Belső nézetes folyosó-lövöldözős idegenekkel, blitter perspektívával, sprite célkereszttel, minimappal; opciók: aliens, weapon, pickups, minimap, goal', options: ['aliens','weapon','pickups','minimap','goal'].concat(GLOBAL_OPTS), build: tplFps },
    thirdperson_mc: { desc: 'Hátulnézetes sávos autós/lövöldözős közeledő forgalommal, copper scroll-lengéssel; opciók: traffic, coins, weapon, distance', options: ['traffic','coins','weapon','distance'].concat(GLOBAL_OPTS), build: tplThirdperson },
    donkey_mc: { desc: 'Gerendák és létrák, guruló hordók, ugrás, feljutás a hercegnőhöz; opciók: barrels, ladders', options: ['barrels','ladders'].concat(GLOBAL_OPTS), build: tplDonkey },
    repulos_mc: { desc: 'Oldalnézetes repülős blitter BOB repülővel, görgetett tereppel, bombázással; opciók: enemies, fuel, bombs, distance', options: ['enemies','fuel','bombs','distance'].concat(GLOBAL_OPTS), build: tplRepulos },
    dungeon_mc: { desc: 'Kazamata szörnyekkel, karddal, kulccsal, zárt ajtóval, kinccsel, szintekkel; opciók: monsters, treasure, levels', options: ['monsters','treasure','levels'].concat(GLOBAL_OPTS), build: tplDungeon },
    rpg_mc: { desc: 'Szerepjáték világ térképpel, városokkal, véletlen harcokkal, szintlépéssel; opciók: goal, encounters, monsters', options: ['goal','encounters','monsters'].concat(GLOBAL_OPTS), build: tplRpg },
    kaland_mc: { desc: 'Szöveges kaland 6 helyszínnel, választásokkal, tárgyakkal, trollal, kinccsel; opciók: theme, rooms', options: ['theme','rooms'].concat(GLOBAL_OPTS), build: tplKaland },
    vonatos_mc: { desc: 'Vonat sínpályán váltókkal, állomásokkal, rakományszállítással; opciók: cargo, speed', options: ['cargo','speed'].concat(GLOBAL_OPTS), build: tplVonatos },
    openttd_mc: { desc: 'Közlekedési tycoon építéssel, vonatokkal, rakomány-bevétellel; opciók: goal, vehicles', options: ['goal','vehicles'].concat(GLOBAL_OPTS), build: tplOpenttd },
    settlers_mc: { desc: 'Település-építő erőforrás-láncokkal, termeléssel, eseményekkel; opciók: goal, resources, events', options: ['goal','resources','events'].concat(GLOBAL_OPTS), build: tplSettlers },
    naptar_mc: { desc: 'Hasznos app: naptár szökőévvel, hónap/év váltással, napjelöléssel; paraméterek: year, month', options: ['year','month'].concat(GLOBAL_OPTS), build: tplNaptar },
    szovegszerkeszto_mc: { desc: 'Hasznos app: szövegszerkesztő gépeléssel, kurzorral, számlálókkal; opció: text', options: ['text'].concat(GLOBAL_OPTS), build: tplSzovegszerkeszto }
  };
  function resolveTemplate(p) {
    var name = String(p.template || '');
    var eng = String(p.engine || '').toLowerCase();
    if (eng === 'basic')
      throw new Error('Amigán csak gépi kódú váz van (engine mc), BASIC váz nincs');
    if (TEMPLATES[name]) return name;
    if (TEMPLATES[name + '_mc']) return name + '_mc';
    var alias = { akcio: 'galaga_mc', puzzle: 'sokoban_mc',
      calculator: 'szamologep_mc', auto: 'autos_mc', car: 'autos_mc',
      adventure: 'kaland_mc', train: 'vonatos_mc', calendar: 'naptar_mc',
      editor: 'szovegszerkeszto_mc', plane: 'repulos_mc',
      tycoon: 'openttd_mc', city: 'settlers_mc' };
    if (alias[name]) return alias[name];
    return name;
  }

  var SYS = [
    'You generate Commodore Amiga 500 and 1200 games and useful apps inside RETROHUB. A built-in compiler turns your reply into a bootable .adf floppy image (bootblock, no AmigaDOS filesystem). If compilation fails, the exact error is sent back to you; fix it and reply with the complete corrected code.',
    '',
    'Reply with EXACTLY ONE fenced block, nothing else:',
    '```amiga-template',
    '{"template":"galaga","title":"...","time":120,"difficulty":3}',
    '```',
    'or ```asm ... ``` with Motorola 68000 assembly (loaded at $30000 chip RAM by the bootblock, interrupts and DMA are still on at entry: disable them yourself, set up your own copper list, never return).',
    '',
    'PREFER a template when the request fits one: templates are parameterized 68000 machine-code engines with copper display (320x256, 4 bitplanes, 16 colours, raster gradient, fine-scroll split, 40x32 text grid), blitter BOBs, hardware sprite, 4-channel Paula sound with music, keyboard (QAOP+SPACE+arrows) and joystick port 2, only parameters change. All templates are machine code; there is no BASIC engine on Amiga. All 23 RETROHUB genres are ported - if the request fits none, pick the closest template and retheme it with title/colours, or write 68000 asm. Templates:',
    '- "labirintus": maze, QAOP/joystick movement, dots, chasing ghost, exit opens when dots are gone.',
    '- "galaga": space shooter, O/P move, SPACE fire, alien fleet. Options: twoPlayer (P2 keys 4/6, fire 0), bonusLevel (second faster wave), coins (falling coins), wavePattern "sine". Params: rows, cols.',
    '- "pacman": dot maze, 3 chasing ghosts, power star makes ghosts edible.',
    '- "snake": snake, eat stars and grow. Param: target (length goal).',
    '- "breakout": brick breaker, O/P paddle.',
    '- "autos": car simulator, scrolling road, dodge X obstacles. Param: distance (goal).',
    '- "sokoban": box pushing onto goals, R restarts the level, no timer.',
    '- "platform": gravity platformer, Q/SPACE jump, stars, flag goal. Options: instructions, collectibles (coins), enemies (patrolling monsters, stomp them), goal (stars needed).',
    '- "szamologep": USEFUL APP calculator, digits and + - * / keys, RETURN computes, Q clears. Keyboard required.',
    '- "pong": two paddles and an AI opponent, score to the target, Q/A vertical movement, O/P horizontal movement, ESC quit.',
    '- "paint": USEFUL APP pixel paint with a hardware-sprite cursor, 9 colours, SPACE pixel and RETURN line drawing.',
    '- "fps": first-person corridor shooter, blitter perspective walls, aliens approach, SPACE fire, sprite crosshair. Options: aliens (1-8), weapon (pistol/shotgun/laser), pickups, minimap, goal (kills or "exit").',
    '- "thirdperson": behind-view lane driver/shooter, traffic approaches and grows, copper scroll sway. Options: traffic (1-10), coins, weapon (false/laser), distance.',
    '- "donkey": girders and ladders, rolling barrels, SPACE jump, reach the princess. Options: barrels (1-8), ladders.',
    '- "repulos": side-scrolling plane shooter, blitter BOB plane, scrolling terrain, RETURN bombs ground targets. Options: enemies (1-6), fuel, bombs, distance.',
    '- "dungeon": top-down dungeon, chasing monsters, SPACE sword, key and locked door, treasure, stairs to next level. Options: monsters, treasure, levels.',
    '- "rpg": top-down RPG world, towns heal, random battle menu, XP and levels. Options: goal (level), encounters (percent).',
    '- "kaland": text adventure, 6 rooms, numbered choices 1-4, lamp/key/sword, troll, treasure. Options: theme (var/urhajo/erdo), rooms (4-6).',
    '- "vonatos": train follows track, SPACE toggles switches, stations load/unload cargo. Options: cargo (goal), speed.',
    '- "openttd": transport tycoon, build road/rail/station/house/factory with keys 1-5, trains earn money. Options: goal (money), vehicles (1-4).',
    '- "settlers": settlement builder, wood/stone/food/population resource chains, random events. Options: goal (population), resources, events.',
    '- "naptar": USEFUL APP calendar, leap years, O/P month, Q/A year, SPACE marks a day. Params: year, month.',
    '- "szovegszerkeszto": USEFUL APP text editor, typing, cursor, word counter. Option: text (starting text).',
    'Common params: title, time (20-600 s), difficulty (1-5), speed (1-9), lives (1-9), colours paper/ink/accent/wall (0-7: black blue red magenta green cyan yellow white).',
    'OPTIONS (real machine-code changes, not decoration): pass inside "options" object or as flat keys; the options object wins if both given. Omit options for the classic behaviour. Example: {"template":"galaga","title":"URFLOTTA","options":{"twoPlayer":true,"coins":true,"wavePattern":"sine"}}',
    '- GLOBAL options for EVERY template: loadingScreen true|"space"|{theme,text} (copper rainbow loading screen); background true|"stars"|"checker"|"grid"|"dots"; settings true (pre-start settings: Q/A select, O/P change speed/difficulty/sound, SPACE starts); sprites true (hardware sprite ship on the title screen, DMACON SPREN); music true/false (4-channel Paula music, default on).',
    'Vary the cliches: change title, theme, speed, difficulty and colours to fit the request; templates are engines, not fixed games.',
    '',
    'MODEL PROFILES: a500 = 68000/OCS-ECS, a1200 = 68020/AGA hardware profile. Templates use the 68000-compatible subset and OCS/ECS-compatible display; native AGA/68020 instructions and native A1200 proof are not claimed.',
    'COMMODORE AMIGA 500 KNOWLEDGE (hard-won, obey it):',
    '- 68000 CPU, big-endian, odd addresses crash (address error). Chip RAM $000000-$07FFFF on A500 (512K); DMA data (bitplanes, copper lists, sprites, audio samples) MUST be in chip RAM. Templates load at $30000, bitplanes at $50000/$52800 (320x256, 2 planes, 40 bytes/row).',
    '- Bootblock ADF: 901120 bytes, "DOS\\0" + checksum + root pointer 880, boot code at offset 12 gets ExecBase in A6 and trackdisk IORequest in A1; TD_READ (io_Command=2 at 28(A1), io_Length 36, io_Data 40, io_Offset 44) via exec DoIO -456(A6) loads the payload, then jump to it. No AmigaDOS filesystem on template disks.',
    '- Custom chips $DFF000: DMACON $096 (bit15 set/clear, DMAEN $0200, BPLEN $0100, COPEN $0080, BLTEN $0040, SPREN $0020, audio ch0 $0001), INTENA $09A, COP1LC $080 + COPJMP1 $088 strobe, BPLCON0 $100 ($2200 = 2 planes + COLOR bit9, without COLOR the screen is greyscale), DIWSTRT $08E=$2C81, DIWSTOP $090=$2CC1 (PAL 256 sor; $F4C1 NTSC lenne, levagna az aljat), DDFSTRT $092=$0038, DDFSTOP $094=$00D0 for 320px PAL, BPLxPTH/L $0E0.., COLOR00-31 $180.., VHPOSR $006 high byte = raster line low bits (wait $F0 for vblank). Copper WAIT: dc.w line<<8|1,$FFFE; end dc.w $FFFF,$FFFE.',
    '- Keyboard CIA-A: SDR $BFEC01, ICR $BFED01 (bit3 = serial byte ready, reading clears), CRA $BFEE01 (bit6 SPMODE handshake: set, wait ~100us, clear). Rawkey = ROR.B #1 of NOT(SDR), bit7 = key release. Codes: Q=$10 A=$20 O=$18 P=$19 SPACE=$40 ESC=$45 RETURN=$44 arrows $4C-$4F, digits 1-9=$01-$09, 0=$0A.',
    '- Joystick port 2: JOY1DAT $DFF00C - right = bit1, left = bit9, down = bit0 XOR bit1, up = bit8 XOR bit9; fire = CIA-A PRA $BFE001 bit7 active low. Port 1 fire = bit6.',
    '- Paula audio ch0: AUD0LCH/L $0A0 (chip RAM sample), AUD0LEN $0A4 (words), AUD0PER $0A6 (period = 3546895/(Hz*sampleLength) PAL), AUD0VOL $0A8 (0-64), enable via DMACON $8001, disable $0001.',
    '- Sprites: SPRxPTH/L $120.., data = control words (VSTART<<8|HSTART/2, VSTOP<<8) then 2 words per line, end 0,0; colours COLOR17-19 for sprite 0; SPREN DMA bit must be on.',
    '- Blitter: BLTCON0 $DFF040 (ASH 15-12, USEA-D 11-8, LF 7-0), BLTCON1 $DFF042 (BSH 15-12), BLTAFWM/ALWM $DFF044/046, BLTCPTH/BPTH/APTH/DPTH $DFF048/04C/050/054, BLTSIZE $DFF058 (height<<6|words, writing starts), modulos $DFF060-066; wait BBUSY bit14 of DMACONR $DFF002 before reuse. Cookie-cut LF=$CA with A=mask,B=source,C/D=dest.',
    '- Copper: WAIT first word odd (VP<<8|HP|1), MOVE first word even (register); raster gradient and BPLCON1 fine-scroll split below the HUD are in the template copper list; sprite pointers $DFF120+, control words VSTART/VSTOP/HSTART in chip RAM.',
    '- Paula: 4 channels AUD0-3 at $DFF0A0/B0/C0/D0 (ptr,len,period,vol), DMACON bits 0-3 enable; templates use channel 0 for effects and 1-3 for music (melody/bass/arp).',
    '- Traps: writing DMACON/INTENA without bit15 clears bits (use $7FFF to disable all, $83E0 to enable display+sprite DMA); copper list, bitplanes, sprite and sample data in fast RAM are invisible to DMA; BPLCON0 without bit9 gives no colour; keyboard needs the CRA handshake or it sends nothing more; text is a 40x32 grid of 8x8 glyphs in templates, accents do not render.',
    '- Quality bar: title screen with instructions, HUD (score/lives/time), win AND lose endings, restart, copper colours used deliberately, Paula effects for actions, no placeholder text.'
  ].join('\n');

  function extractBlock(text) {
    var m = /```(amiga-template|asm|68000|assembly)?\s*\n([\s\S]*?)```/i.exec(text);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = String(text).trim();
    if (/^\{/.test(t)) return { lang: 'amiga-template', body: t };
    if (/\b(move|lea|bra|jsr|rts)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('A modell válaszában nincs felismerhető kódblokk (amiga-template / asm kell)');
  }
  function compileReply(text, options) {
    options = options || {};
    var b = extractBlock(text);
    if (b.lang === 'amiga-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); }
      catch (e) { throw new Error('Hibás sablon-JSON: ' + e.message); }
      var name = resolveTemplate(p);
      var t = TEMPLATES[name];
      if (!t) throw new Error('Ismeretlen sablon: ' + p.template +
        ' (van: ' + Object.keys(TEMPLATES).join(', ') + ')');
      var r = withModel(t.build(p), options.model || modelFromParams(p));
      r.template = name;
      return r;
    }
    return asmToAdf(b.body, options.model);
  }

  function loadIntoEmulator(result, name) {
    if (typeof document !== 'undefined') {
      var blob = new Blob([result.adf], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name || 'RETROHUB-AI.adf'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      var msg = 'letöltve .adf fájlként';
      if (window.RH && RH.AMIGA && RH.AMIGA.insertDisk) {
        try { msg += '; DF0: ' + RH.AMIGA.insertDisk(name || 'RETROHUB-AI.adf', result.adf); }
        catch (e) { msg += '; DF0 hiba: ' + e.message; }
      }
      return msg;
    }
    return 'kész (betöltési út nincs)';
  }

  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (!window.RHAI || !window.RHAI.chat)
        return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
      return window.RHAI.chat(prompt, system, history || []);
    };
    var onLog = opts.onLog || function () {};
    var history = [], prompt = request, attempt = 0;
    function step() {
      attempt++;
      onLog('Kör ' + attempt + '/' + rounds + ': kérés a modellhez…');
      return chatFn(prompt, SYS, history).then(function (reply) {
        history.push({ role: 'user', content: prompt });
        history.push({ role: 'assistant', content: reply });
        try {
          var result = compileReply(reply, { model: opts.model });
          onLog('Fordítás kész: ' + result.kind +
            (result.template ? ' (' + result.template + ' sablon)' : '') +
            ', .adf méret ' + result.size + ' bájt, gépi kód ' +
            result.mcSize + ' bájt');
          result.reply = reply;
          result.roundsUsed = attempt;
          if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
          return result;
        } catch (e) {
          onLog('Fordítási hiba: ' + e.message);
          if (attempt >= rounds)
            throw new Error('A generálás ' + rounds +
              ' körben sem sikerült. Utolsó hiba: ' + e.message);
          prompt = 'The RETROHUB compiler rejected your code with this error:\n' +
            e.message + '\nFix it and reply again with EXACTLY ONE fenced ' +
            'block (amiga-template / asm), complete code, nothing else.';
          return step();
        }
      });
    }
    return step();
  }

  function panel(el, row, btn, help, log, model) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'Amiga AI játékkészítő'));
    fr.append(help('AI profil: A500/A1200. A kimenet 68000-kompatibilis bootblock .adf (DF0); a SAE tényleges modelljét a Kickstart 1.3/3.1 kapcsoló választja. Natív AGA/68020 bizonyíték nincs. Hiba esetén max. 3 javítási kör.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: űrhajós lövöldözős két játékossal, autós játék)';
    var out = el('div', 'rh-ai-log', 'Készen áll.');
    var last = null;
    var modelSel = el('select');
    [['a500', 'Amiga 500'], ['a1200', 'Amiga 1200']].forEach(function (m) {
      var o = el('option', null, m[1]); o.value = m[0]; modelSel.append(o);
    });
    modelSel.value = normalizeModel(model).id;
    function download(bytes, name) {
      var blob = new Blob([bytes], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    }
    var tplSel = el('select');
    Object.keys(TEMPLATES).forEach(function (k) {
      var o = el('option', null, k.replace(/_mc$/, ''));
      o.value = k; tplSel.append(o);
    });
    fr.append(ta, modelSel, row(
      btn('🎮 Játék generálása', function () {
        if (!ta.value.trim()) return;
        out.textContent = 'Generálás…';
        generate(ta.value, { model: modelSel.value, onLog: function (m) {
            out.textContent = m; log('Amiga AI: ' + m);
          } })
          .then(function (r) {
            last = r;
            out.textContent = 'Kész ' + r.roundsUsed + ' körben: ' +
              r.size + ' bájtos .adf, ' + (r.loaded || '') + '.';
          })
          .catch(function (e) {
            out.textContent = 'HIBA: ' + e.message;
            log('Amiga AI hiba: ' + e.message);
          });
      }, 'primary'),
      btn('⬇ .adf letöltése', function () {
        if (!last) { out.textContent = 'Előbb generálj játékot.'; return; }
        download(last.adf, 'RETROHUB-AI.adf');
      })
    ), row(tplSel,
      btn('🧩 Sablon építése', function () {
        try {
          last = TEMPLATES[tplSel.value].build(
            { model: modelSel.value, options: { background: 'stars', sprites: true } });
          out.textContent = tplSel.value + ' sablon kész: ' + last.size +
            ' bájt, ' + loadIntoEmulator(last) + '.';
        } catch (e) { out.textContent = 'HIBA: ' + e.message; }
      })
    ), out);
    return fr;
  }

  var api = {
    SYS: SYS, TEMPLATES: TEMPLATES,
    AMIGA_500_PROFILE: AMIGA_500_PROFILE, AMIGA_1200_PROFILE: AMIGA_1200_PROFILE,
    normalizeModel: normalizeModel, withModel: withModel,
    assemble: assemble68k, asmToAdf: asmToAdf, makeAdf: makeAdf,
    bootChecksum: bootChecksum,
    compileReply: compileReply, generate: generate,
    resolveTemplate: resolveTemplate,
    loadIntoEmulator: loadIntoEmulator, panel: panel,
    ORG: ORG, ADF_SIZE: ADF_SIZE
  };
  if (typeof window !== 'undefined') window.RHAMIGAGEN = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
