/* ================================================================
   RETROHUB v9.4.26 — RHAMIGAGEN: Commodore Amiga 500 AI-generálási kör
   Felfelé portolás ZX81/Spectrum/TVC/C16/C64 után (Sanyi szabálya):
   a 21 műfajból bizonyított részhalmaz gépi kódú (68000) vázként,
   az Amiga erősségeivel:
   - Copper: képernyő-vezérlés, raszter színsáv, betöltő szivárvány,
     hardver sprite a címképernyőn (sprites opció)
   - Denise: 320x256, 2 bitplane (4 szín), 40x32 karakterrács
     saját 8x8 fonttal, bitplane chip RAM-ban ($50000/$52800)
   - Paula: 1 csatorna négyszögjel effektek + győzelmi dallam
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
  var AMICOL = [0x000, 0x05F, 0xF33, 0xF0F, 0x0C4, 0x0DD, 0xFD0, 0xFFF];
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
    var o = optObj(p, ['loadingScreen', 'background', 'settings', 'sprites']);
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
             settings: optOn(o.settings), sprites: optOn(o.sprites) };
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
  function asmToAdf(source) {
    var r = assemble68k(source, ORG);
    return { adf: makeAdf(r.bytes), size: ADF_SIZE, mcSize: r.size,
             kind: 'asm', bytes: null };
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
  function copperList(P, gfx, loading) {
    var L = [];
    function w(a, b) { L.push('        dc.w ' + hex(a) + ',' + hex(b)); }
    w(0x008E, 0x2C81); w(0x0090, 0x2CC1);   /* DIWSTRT/STOP PAL 320x256 */
    w(0x0092, 0x0038); w(0x0094, 0x00D0);   /* DDFSTRT/STOP */
    w(0x0100, 0x2200);                      /* BPLCON0: 2 sík + COLOR */
    w(0x0102, 0x0000); w(0x0104, 0x0024);   /* BPLCON1/2 */
    w(0x0108, 0x0000); w(0x010A, 0x0000);   /* BPL1MOD/BPL2MOD */
    w(0x00E0, 0x0005); w(0x00E2, 0x0000);   /* BPL1PT $50000 */
    w(0x00E4, 0x0005); w(0x00E6, 0x2800);   /* BPL2PT $52800 */
    L.push('        dc.w $0120,sprite_data>>16');
    L.push('        dc.w $0122,sprite_data&$FFFF');
    for (var s = 1; s < 8; s++) {
      L.push('        dc.w ' + hex(0x0120 + s * 4) + ',null_sprite>>16');
      L.push('        dc.w ' + hex(0x0122 + s * 4) + ',null_sprite&$FFFF');
    }
    w(0x0180, amiCol(P.paper)); w(0x0182, amiCol(P.ink));
    w(0x0184, amiCol(P.accent)); w(0x0186, amiCol(P.wall));
    w(0x01A2, amiCol(P.accent)); w(0x01A4, amiCol(P.ink)); w(0x01A6, amiCol(P.wall));
    if (loading) {
      var cols = [0xF00, 0xF80, 0xFF0, 0x0F0, 0x0FF, 0x00F, 0xF0F, 0xFFF];
      for (var i = 0; i < 8; i++) {
        w(0x2C01 + i * 0x1800, 0xFFFE);     /* WAIT raszter */
        w(0x0180, cols[i]);
      }
      w(0xE001, 0xFFFE); w(0x0180, amiCol(P.paper));
    } else {
      w(0xD801, 0xFFFE);                    /* alsó sáv raszter-szín */
      w(0x0180, (amiCol(P.wall) >> 1) & 0x777);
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
    a('        move.w #' + hex(gfx.sprites ? 0x83E0 : 0x83C0) + ',$DFF096'); /* DMAEN+BPLEN+COPEN+BLTEN(+SPREN) */
    a('        jsr cls');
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
    a('        move.w #5119,d0');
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
    a('        moveq #7,d5');
    a('pc_l:   move.b (a0)+,d6');
    a('        moveq #0,d7');
    a('        btst #0,d3');
    a('        beq pc_a');
    a('        or.b d6,d7');
    a('pc_a:   btst #0,d4');
    a('        beq pc_b');
    a('        move.b d6,d0');
    a('        not.b d0');
    a('        or.b d0,d7');
    a('pc_b:   move.b d7,(a1)');
    a('        moveq #0,d7');
    a('        btst #1,d3');
    a('        beq pc_c');
    a('        or.b d6,d7');
    a('pc_c:   btst #1,d4');
    a('        beq pc_d');
    a('        move.b d6,d0');
    a('        not.b d0');
    a('        or.b d0,d7');
    a('pc_d:   move.b d7,(a2)');
    a('        adda.w #40,a1');
    a('        adda.w #40,a2');
    a('        dbra d5,pc_l');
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
    a('        jsr poll_kbd');
    a('        lea keystate,a0');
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
    a('char_color:'); /* d0 karakter -> d0 fg index */
    a('        cmpi.b #35,d0');
    a('        beq cc_wall');
    a('        cmpi.b #61,d0');
    a('        beq cc_wall');
    a('        cmpi.b #46,d0');
    a('        beq cc_acc');
    a('        cmpi.b #42,d0');
    a('        beq cc_acc');
    a('        cmpi.b #36,d0');
    a('        beq cc_acc');
    a('        moveq #1,d0');
    a('        rts');
    a('cc_wall: moveq #3,d0');
    a('        rts');
    a('cc_acc: moveq #2,d0');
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
    a('sample_data:');
    a('        dc.b ' + Array(16).fill(127).concat(Array(16).fill(129)).join(','));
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
    a('set_sel: dc.w 0');
    a('set_in: dc.w 0');
    a('set_delta: dc.w 0');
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
    return { adf: adf, bytes: adf, size: ADF_SIZE, mcSize: r.size,
             kind: 'template', desc: desc, source: src };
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
    a('au_render:');
    a('        move.w #0,au_i');
    a('au_rl:  move.w au_i,d0');
    a('        lsl.w #1,d0');
    a('        lea au_off,a0');
    a('        move.w (a0,d0.w),au_roff');
    a('        lea au_obs,a0');
    a('        move.w (a0,d0.w),au_robs');
    a('        move.w #0,au_j');
    a('au_cl:  move.b #32,d0');
    a('        moveq #0,d3');
    a('        move.w au_j,d1');
    a('        cmp.w au_roff,d1');
    a('        beq au_edge');
    a('        move.w au_roff,d2');
    a('        addi.w #11,d2');
    a('        cmp.w d2,d1');
    a('        beq au_edge');
    a('        cmp.w au_robs,d1');
    a('        beq au_obst');
    a('        move.w au_roff,d2');
    a('        addi.w #5,d2');
    a('        cmp.w d2,d1');
    a('        bne au_put');
    a('        move.w au_i,d2');
    a('        andi.w #1,d2');
    a('        bne au_put');
    a('        move.b #58,d0');
    a('        moveq #2,d3');
    a('        bra au_put');
    a('au_edge: move.b #35,d0');
    a('        moveq #3,d3');
    a('        bra au_put');
    a('au_obst: move.b #88,d0');
    a('        moveq #2,d3');
    a('au_put: move.w au_j,d1');
    a('        move.w au_i,d2');
    a('        addq.w #2,d2');
    a('        moveq #0,d4');
    a('        jsr put_char');
    a('        addq.w #1,au_j');
    a('        cmpi.w #40,au_j');
    a('        blt au_cl');
    a('        addq.w #1,au_i');
    a('        cmpi.w #27,au_i');
    a('        blt au_rl');
    a('        move.b #94,d0');
    a('        move.w au_cx,d1');
    a('        move.w au_cy,d2');
    a('        moveq #1,d3');
    a('        moveq #0,d4');
    a('        bra put_char');
    a('s_dist: dc.b "TAV ",0');
    a('        even');
    a('au_cx: dc.w 20');
    a('au_cy: dc.w 26');
    a('au_in: dc.w 0');
    a('au_t: dc.w 0');
    a('au_pace: dc.w ' + Math.max(1, pace(P.speed, 9)));
    a('au_dist: dc.w 0');
    a('au_i: dc.w 0');
    a('au_j: dc.w 0');
    a('au_roff: dc.w 14');
    a('au_robs: dc.w -1');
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

  var GLOBAL_OPTS = ['loadingScreen', 'background', 'settings', 'sprites'];
  var TEMPLATES = {
    labirintus_mc: { desc: 'Labirintus szellemmel, pontokkal, kijárattal; globális opciók: loadingScreen, background, settings, sprites (copper + hardver sprite)', options: GLOBAL_OPTS, build: tplLabirintus },
    galaga_mc: { desc: 'Űrhajós lövöldözős idegen flottával; opciók: twoPlayer, bonusLevel, coins, wavePattern (sine); globális opciók: loadingScreen, background, settings, sprites', options: ['twoPlayer','bonusLevel','coins','wavePattern'].concat(GLOBAL_OPTS), build: tplGalaga },
    pacman_mc: { desc: 'Pontgyűjtés labirintusban, 3 szellemmel, erő-csillaggal; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplPacman },
    snake_mc: { desc: 'Kígyó csillaggyűjtéssel, célhosszal (target); globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplSnake },
    breakout_mc: { desc: 'Falbontó ütővel, téglasorokkal; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplBreakout },
    autos_mc: { desc: 'Autós szimulátor görgő úttal, akadályokkal, távcéllal (distance); globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplAutos },
    sokoban_mc: { desc: 'Doboztolás célokkal, lépésszámmal, R újraindítással; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplSokoban },
    platform_mc: { desc: 'Platformjáték gravitációval, csillagokkal, zászlóval; opciók: instructions, collectibles, enemies, goal; globális opciók: loadingScreen, background, settings, sprites', options: ['instructions','collectibles','enemies','goal'].concat(GLOBAL_OPTS), build: tplPlatform },
    szamologep_mc: { desc: 'Hasznos app: számológép összeadás/kivonás/szorzás/osztás műveletekkel, billentyűzettel; globális opciók: loadingScreen, background, settings, sprites', options: GLOBAL_OPTS, build: tplSzamologep }
  };
  function resolveTemplate(p) {
    var name = String(p.template || '');
    var eng = String(p.engine || '').toLowerCase();
    if (eng === 'basic')
      throw new Error('Amigán csak gépi kódú váz van (engine mc), BASIC váz nincs');
    if (TEMPLATES[name]) return name;
    if (TEMPLATES[name + '_mc']) return name + '_mc';
    var alias = { akcio: 'galaga_mc', puzzle: 'sokoban_mc',
      calculator: 'szamologep_mc', auto: 'autos_mc', car: 'autos_mc' };
    if (alias[name]) return alias[name];
    return name;
  }

  var SYS = [
    'You generate Commodore Amiga 500 games and useful apps inside RETROHUB. A built-in compiler turns your reply into a bootable .adf floppy image (bootblock, no AmigaDOS filesystem). If compilation fails, the exact error is sent back to you; fix it and reply with the complete corrected code.',
    '',
    'Reply with EXACTLY ONE fenced block, nothing else:',
    '```amiga-template',
    '{"template":"galaga","title":"...","time":120,"difficulty":3}',
    '```',
    'or ```asm ... ``` with Motorola 68000 assembly (loaded at $30000 chip RAM by the bootblock, interrupts and DMA are still on at entry: disable them yourself, set up your own copper list, never return).',
    '',
    'PREFER a template when the request fits one: templates are proven 68000 machine-code engines with copper display (320x256, 2 bitplanes, 40x32 text grid), Paula sound, keyboard (QAOP+SPACE+arrows) and joystick port 2, only parameters change. All templates are machine code; there is no BASIC engine on Amiga. This is a proven SUBSET of the 21 RETROHUB genres (the rest are not ported to Amiga yet) - if the request fits none, pick the closest template and retheme it with title/colours, or write 68000 asm. Templates:',
    '- "labirintus": maze, QAOP/joystick movement, dots, chasing ghost, exit opens when dots are gone.',
    '- "galaga": space shooter, O/P move, SPACE fire, alien fleet. Options: twoPlayer (P2 keys 4/6, fire 0), bonusLevel (second faster wave), coins (falling coins), wavePattern "sine". Params: rows, cols.',
    '- "pacman": dot maze, 3 chasing ghosts, power star makes ghosts edible.',
    '- "snake": snake, eat stars and grow. Param: target (length goal).',
    '- "breakout": brick breaker, O/P paddle.',
    '- "autos": car simulator, scrolling road, dodge X obstacles. Param: distance (goal).',
    '- "sokoban": box pushing onto goals, R restarts the level, no timer.',
    '- "platform": gravity platformer, Q/SPACE jump, stars, flag goal. Options: instructions, collectibles (coins), enemies (patrolling monsters, stomp them), goal (stars needed).',
    '- "szamologep": USEFUL APP calculator, digits and + - * / keys, RETURN computes, Q clears. Keyboard required.',
    'Common params: title, time (20-600 s), difficulty (1-5), speed (1-9), lives (1-9), colours paper/ink/accent/wall (0-7: black blue red magenta green cyan yellow white).',
    'OPTIONS (real machine-code changes, not decoration): pass inside "options" object or as flat keys; the options object wins if both given. Omit options for the classic behaviour. Example: {"template":"galaga","title":"URFLOTTA","options":{"twoPlayer":true,"coins":true,"wavePattern":"sine"}}',
    '- GLOBAL options for EVERY template: loadingScreen true|"space"|{theme,text} (copper rainbow loading screen); background true|"stars"|"checker"|"grid"|"dots"; settings true (pre-start settings: Q/A select, O/P change speed/difficulty/sound, SPACE starts); sprites true (hardware sprite ship on the title screen, DMACON SPREN).',
    'Vary the cliches: change title, theme, speed, difficulty and colours to fit the request; templates are engines, not fixed games.',
    '',
    'COMMODORE AMIGA 500 KNOWLEDGE (hard-won, obey it):',
    '- 68000 CPU, big-endian, odd addresses crash (address error). Chip RAM $000000-$07FFFF on A500 (512K); DMA data (bitplanes, copper lists, sprites, audio samples) MUST be in chip RAM. Templates load at $30000, bitplanes at $50000/$52800 (320x256, 2 planes, 40 bytes/row).',
    '- Bootblock ADF: 901120 bytes, "DOS\\0" + checksum + root pointer 880, boot code at offset 12 gets ExecBase in A6 and trackdisk IORequest in A1; TD_READ (io_Command=2 at 28(A1), io_Length 36, io_Data 40, io_Offset 44) via exec DoIO -456(A6) loads the payload, then jump to it. No AmigaDOS filesystem on template disks.',
    '- Custom chips $DFF000: DMACON $096 (bit15 set/clear, DMAEN $0200, BPLEN $0100, COPEN $0080, BLTEN $0040, SPREN $0020, audio ch0 $0001), INTENA $09A, COP1LC $080 + COPJMP1 $088 strobe, BPLCON0 $100 ($2200 = 2 planes + COLOR bit9, without COLOR the screen is greyscale), DIWSTRT $08E=$2C81, DIWSTOP $090=$2CC1 (PAL 256 sor; $F4C1 NTSC lenne, levagna az aljat), DDFSTRT $092=$0038, DDFSTOP $094=$00D0 for 320px PAL, BPLxPTH/L $0E0.., COLOR00-31 $180.., VHPOSR $006 high byte = raster line low bits (wait $F0 for vblank). Copper WAIT: dc.w line<<8|1,$FFFE; end dc.w $FFFF,$FFFE.',
    '- Keyboard CIA-A: SDR $BFEC01, ICR $BFED01 (bit3 = serial byte ready, reading clears), CRA $BFEE01 (bit6 SPMODE handshake: set, wait ~100us, clear). Rawkey = ROR.B #1 of NOT(SDR), bit7 = key release. Codes: Q=$10 A=$20 O=$18 P=$19 SPACE=$40 ESC=$45 RETURN=$44 arrows $4C-$4F, digits 1-9=$01-$09, 0=$0A.',
    '- Joystick port 2: JOY1DAT $DFF00C - right = bit1, left = bit9, down = bit0 XOR bit1, up = bit8 XOR bit9; fire = CIA-A PRA $BFE001 bit7 active low. Port 1 fire = bit6.',
    '- Paula audio ch0: AUD0LCH/L $0A0 (chip RAM sample), AUD0LEN $0A4 (words), AUD0PER $0A6 (period = 3546895/(Hz*sampleLength) PAL), AUD0VOL $0A8 (0-64), enable via DMACON $8001, disable $0001.',
    '- Sprites: SPRxPTH/L $120.., data = control words (VSTART<<8|HSTART/2, VSTOP<<8) then 2 words per line, end 0,0; colours COLOR17-19 for sprite 0; SPREN DMA bit must be on.',
    '- Traps: writing DMACON/INTENA without bit15 clears bits (use $7FFF to disable all, $83C0 to enable display DMA); copper list and bitplanes in fast RAM are invisible to DMA; BPLCON0 without bit9 gives no colour; keyboard needs the CRA handshake or it sends nothing more; text is a 40x32 grid of 8x8 glyphs in templates, accents do not render.',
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
  function compileReply(text) {
    var b = extractBlock(text);
    if (b.lang === 'amiga-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); }
      catch (e) { throw new Error('Hibás sablon-JSON: ' + e.message); }
      var name = resolveTemplate(p);
      var t = TEMPLATES[name];
      if (!t) throw new Error('Ismeretlen sablon: ' + p.template +
        ' (van: ' + Object.keys(TEMPLATES).join(', ') + ')');
      var r = t.build(p);
      r.template = name;
      return r;
    }
    return asmToAdf(b.body);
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
          var result = compileReply(reply);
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

  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'Amiga AI játékkészítő'));
    fr.append(help('Modell: 🤖 AI gomb. Sablon/assembly → bootblock .adf (DF0). Hiba esetén max. 3 javítási kör.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: űrhajós lövöldözős két játékossal, autós játék)';
    var out = el('div', 'rh-ai-log', 'Készen áll.');
    var last = null;
    function download(bytes, name) {
      var blob = new Blob([bytes], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    }
    fr.append(ta, row(
      btn('🎮 Játék generálása', function () {
        if (!ta.value.trim()) return;
        out.textContent = 'Generálás…';
        generate(ta.value, { onLog: function (m) {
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
      }),
      btn('🧩 Sablon: labirintus', function () {
        try {
          last = TEMPLATES.labirintus_mc.build({});
          out.textContent = 'Labirintus sablon kész: ' + last.size +
            ' bájt, ' + loadIntoEmulator(last) + '.';
        } catch (e) { out.textContent = 'HIBA: ' + e.message; }
      })
    ), out);
    return fr;
  }

  var api = {
    SYS: SYS, TEMPLATES: TEMPLATES,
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
