/* ================================================================
   RETROHUB v9.4.16 — RHZXSPEC: ZX Spectrum AI-generálási kör
   Cél: a RETROHUB tőle függetlenül, cserélhető modellekkel
   (Pollinations/OpenRouter online, Ollama/LM Studio offline,
   a meglévő RHAI rétegen át) Spectrum játékot készítsen:
   BASIC egyszerűbb dolgokra, Z80 gépi kód összetettebbre,
   színes grafikával és beeper hanggal.

   Tartalom:
   - Spectrum tudásbázis rendszerprompt
   - BASIC -> .tap fordító (tokenizáló, autostart)
   - Z80 assembler (RHZX81.assemble újrahasználva) -> gépi kód
     -> .tap BASIC betöltővel (CLEAR / LOAD "" CODE / USR)
   - Paraméterezhető játékvázak színes grafikával + BEEP hanggal
   - Generálási kör: modell -> kód -> fordítás -> betöltés az
     emulátorba -> hiba esetén visszajelzés, legfeljebb 3 kör
   ================================================================ */
(function () {
  'use strict';

  /* ---------------- segédek ---------------- */
  function clampInt(v, def, min, max) {
    v = parseInt(v, 10);
    if (isNaN(v)) v = def;
    return Math.max(min, Math.min(max, v));
  }
  function cleanTitle(v, def) {
    var s = String(v == null ? def : v).toUpperCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9 .,:;!?()+\-*\/]/g, ' ').replace(/\s+/g, ' ').trim();
    return (s || def).slice(0, 30);
  }
  function cleanText(v, def, max) {
    var s = String(v == null ? def : v).toUpperCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9 .,:;!?()+\-*\/]/g, ' ').replace(/\s+/g, ' ').trim();
    return (s || def).slice(0, max || 28);
  }
  function col(v, def) { return clampInt(v, def, 0, 7); }

  /* ---------------- Spectrum BASIC tokenizáló ---------------- */
  var TOKENS = {
    'RND': 0xA5, 'INKEY$': 0xA6, 'PI': 0xA7, 'FN': 0xA8, 'POINT': 0xA9,
    'SCREEN$': 0xAA, 'ATTR': 0xAB, 'AT': 0xAC, 'TAB': 0xAD, 'VAL$': 0xAE,
    'CODE': 0xAF, 'VAL': 0xB0, 'LEN': 0xB1, 'SIN': 0xB2, 'COS': 0xB3,
    'TAN': 0xB4, 'ASN': 0xB5, 'ACS': 0xB6, 'ATN': 0xB7, 'LN': 0xB8,
    'EXP': 0xB9, 'INT': 0xBA, 'SQR': 0xBB, 'SGN': 0xBC, 'ABS': 0xBD,
    'PEEK': 0xBE, 'IN': 0xBF, 'USR': 0xC0, 'STR$': 0xC1, 'CHR$': 0xC2,
    'NOT': 0xC3, 'BIN': 0xC4, 'OR': 0xC5, 'AND': 0xC6, '<=': 0xC7,
    '>=': 0xC8, '<>': 0xC9, 'LINE': 0xCA, 'THEN': 0xCB, 'TO': 0xCC,
    'STEP': 0xCD, 'DEF FN': 0xCE, 'CAT': 0xCF, 'FORMAT': 0xD0,
    'MOVE': 0xD1, 'ERASE': 0xD2, 'OPEN #': 0xD3, 'CLOSE #': 0xD4,
    'MERGE': 0xD5, 'VERIFY': 0xD6, 'BEEP': 0xD7, 'CIRCLE': 0xD8,
    'INK': 0xD9, 'PAPER': 0xDA, 'FLASH': 0xDB, 'BRIGHT': 0xDC,
    'INVERSE': 0xDD, 'OVER': 0xDE, 'OUT': 0xDF, 'LPRINT': 0xE0,
    'LLIST': 0xE1, 'STOP': 0xE2, 'READ': 0xE3, 'DATA': 0xE4,
    'RESTORE': 0xE5, 'NEW': 0xE6, 'BORDER': 0xE7, 'CONTINUE': 0xE8,
    'DIM': 0xE9, 'REM': 0xEA, 'FOR': 0xEB, 'GO TO': 0xEC, 'GO SUB': 0xED,
    'INPUT': 0xEE, 'LOAD': 0xEF, 'LIST': 0xF0, 'LET': 0xF1, 'PAUSE': 0xF2,
    'NEXT': 0xF3, 'POKE': 0xF4, 'PRINT': 0xF5, 'PLOT': 0xF6, 'RUN': 0xF7,
    'SAVE': 0xF8, 'RANDOMIZE': 0xF9, 'IF': 0xFA, 'CLS': 0xFB, 'DRAW': 0xFC,
    'CLEAR': 0xFD, 'RETURN': 0xFE, 'COPY': 0xFF,
    'GOTO': 0xEC, 'GOSUB': 0xED
  };
  var KEYWORDS = Object.keys(TOKENS).sort(function (a, b) { return b.length - a.length; });

  function numBytes(str) {
    var v = parseFloat(str);
    if (!isFinite(v)) throw new Error('Hibás szám: ' + str);
    if (Number.isInteger(v) && v >= 0 && v <= 65535) {
      return [0x0E, 0, 0, v & 255, (v >> 8) & 255, 0];
    }
    var e = Math.floor(Math.log2(Math.abs(v))) + 1;
    var m = Math.abs(v) / Math.pow(2, e);
    if (m >= 1) { m /= 2; e++; }
    if (m < 0.5) { m *= 2; e--; }
    var mant = Math.round(m * 4294967296);
    if (mant >= 4294967296) { mant = 2147483648; e++; }
    if (e + 128 > 255 || e + 128 < 1) throw new Error('Szám a tartományon kívül: ' + str);
    return [0x0E, e + 128, ((mant >>> 24) & 0x7F) | (v < 0 ? 0x80 : 0),
      (mant >>> 16) & 255, (mant >>> 8) & 255, mant & 255];
  }

  function tokenizeLine(body) {
    var out = [], i = 0, n = body.length;
    if (/^\s*REM\b/i.test(body)) {
      out.push(0xEA);
      var rest = body.replace(/^\s*REM\s?/i, '');
      for (var k = 0; k < rest.length; k++) {
        var cc = rest.charCodeAt(k);
        out.push(cc >= 32 && cc < 127 ? cc : 0x3F);
      }
      out.push(0x0D);
      return out;
    }
    while (i < n) {
      var ch = body[i];
      if (ch === '"') {
        out.push(0x22); i++;
        while (i < n) {
          if (body[i] === '"') {
            if (body[i + 1] === '"') { out.push(0x22, 0x22); i += 2; continue; }
            break;
          }
          var c0 = body.charCodeAt(i);
          out.push(c0 >= 32 && c0 < 127 ? c0 : 0x3F);
          i++;
        }
        if (i >= n) throw new Error('Lezáratlan idézőjel: ' + body);
        out.push(0x22); i++;
        continue;
      }
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(body[i + 1] || ''))) {
        var j = i;
        while (j < n && /[0-9.]/.test(body[j])) j++;
        if ((body[j] === 'E' || body[j] === 'e') &&
            /[0-9+-]/.test(body[j + 1] || '')) {
          j++;
          if (body[j] === '+' || body[j] === '-') j++;
          while (j < n && /[0-9]/.test(body[j])) j++;
        }
        var num = body.slice(i, j);
        for (var d = 0; d < num.length; d++) out.push(num.charCodeAt(d));
        out = out.concat(numBytes(num));
        i = j;
        continue;
      }
      if (/[A-Za-z]/.test(ch)) {
        var rest2 = body.slice(i).toUpperCase();
        var hit = null;
        for (var w = 0; w < KEYWORDS.length; w++) {
          var kw = KEYWORDS[w];
          var pat = kw.replace(/ /g, ' ?');
          var re = new RegExp('^' + pat.replace(/[$#]/g, '\\$&'));
          var m = re.exec(rest2);
          if (!m) continue;
          var after = rest2[m[0].length] || '';
          if (/[A-Z0-9]/.test(after) && !/[$#]$/.test(kw)) continue;
          hit = { len: m[0].length, tok: TOKENS[kw] };
          break;
        }
        if (hit) { out.push(hit.tok); i += hit.len; continue; }
        var v = i;
        while (v < n && /[A-Za-z0-9]/.test(body[v])) v++;
        var name = body.slice(i, v).toUpperCase();
        for (var q = 0; q < name.length; q++) out.push(name.charCodeAt(q));
        i = v;
        if (body[i] === '$') { out.push(0x24); i++; }
        continue;
      }
      var two = body.slice(i, i + 2);
      if (TOKENS[two] && (two === '<=' || two === '>=' || two === '<>')) {
        out.push(TOKENS[two]); i += 2; continue;
      }
      var code = body.charCodeAt(i);
      out.push(code >= 32 && code < 127 ? code : 0x3F);
      i++;
    }
    out.push(0x0D);
    return out;
  }

  function compileBasic(src) {
    var lines = [];
    String(src).split(/\r?\n/).forEach(function (raw) {
      var t = raw.trim();
      if (!t) return;
      var m = /^(\d+)\s*(.*)$/.exec(t);
      if (!m) throw new Error('Hibás BASIC sor (nincs sorszám): ' + t);
      var no = parseInt(m[1], 10);
      if (no < 1 || no > 9999) throw new Error('Sorszám 1..9999 közé essen: ' + t);
      if (!m[2]) throw new Error('Üres BASIC sor: ' + t);
      lines.push({ no: no, body: m[2] });
    });
    if (!lines.length) throw new Error('Üres BASIC program');
    lines.sort(function (a, b) { return a.no - b.no; });
    for (var i = 1; i < lines.length; i++) {
      if (lines[i].no === lines[i - 1].no) {
        throw new Error('Dupla sorszám: ' + lines[i].no);
      }
    }
    var out = [];
    lines.forEach(function (L) {
      var body;
      try { body = tokenizeLine(L.body); }
      catch (e) { throw new Error(L.no + '. sor: ' + e.message); }
      out.push((L.no >> 8) & 255, L.no & 255,
        body.length & 255, (body.length >> 8) & 255);
      out = out.concat(body);
    });
    return { bytes: new Uint8Array(out), lines: lines.length,
      firstLine: lines[0].no };
  }

  /* ---------------- .tap építő ---------------- */
  function tapBlock(flag, bytes) {
    var d = [flag].concat(Array.prototype.slice.call(bytes));
    var c = 0;
    d.forEach(function (b) { c ^= b; });
    d.push(c);
    return [d.length & 255, (d.length >> 8) & 255].concat(d);
  }
  function tapHeader(type, name, length, p1, p2) {
    var nm = (String(name || 'RETROHUB') + '          ').slice(0, 10);
    var hdr = [type];
    for (var i = 0; i < 10; i++) hdr.push(nm.charCodeAt(i) & 255);
    hdr.push(length & 255, (length >> 8) & 255,
      p1 & 255, (p1 >> 8) & 255, p2 & 255, (p2 >> 8) & 255);
    return tapBlock(0x00, hdr);
  }
  function basicToTap(src, name) {
    var prog = compileBasic(src);
    var tap = tapHeader(0, name || 'RETROHUB', prog.bytes.length,
        prog.firstLine, prog.bytes.length)
      .concat(tapBlock(0xFF, prog.bytes));
    return { kind: 'basic', bytes: new Uint8Array(tap), size: tap.length,
      lines: prog.lines, source: src };
  }

  function getAssembler() {
    if (typeof window !== 'undefined' && window.RHZX81 &&
        window.RHZX81.assemble) return window.RHZX81.assemble;
    if (typeof require !== 'undefined') {
      try { return require('./zx81gen.js').assemble; } catch (e) {}
    }
    throw new Error('Z80 assembler nem érhető el (RHZX81 modul hiányzik)');
  }

  function asmToTap(src, name) {
    var assemble = getAssembler();
    var r = assemble(src, 32768);
    var org = r.org;
    if (org < 24576 || org > 60000) {
      throw new Error('Gépi kód ORG 24576..60000 közé essen (érkezett: ' + org + ')');
    }
    if (org + r.bytes.length > 65536) {
      throw new Error('Gépi kód túlnyúlik a 64K címtéren');
    }
    var loader = '10 CLEAR ' + (org - 1) + '\n' +
      '20 LOAD "" CODE ' + org + '\n' +
      '30 RANDOMIZE USR ' + org + '\n';
    var prog = compileBasic(loader);
    var tap = tapHeader(0, name || 'RETROHUB', prog.bytes.length, 10,
        prog.bytes.length)
      .concat(tapBlock(0xFF, prog.bytes))
      .concat(tapHeader(3, name || 'RETROHUB', r.bytes.length, org, 32768))
      .concat(tapBlock(0xFF, r.bytes));
    return { kind: 'asm', bytes: new Uint8Array(tap), size: tap.length,
      mcSize: r.bytes.length, org: org, source: src };
  }

  /* ---------------- BASIC programépítő vázakhoz ---------------- */
  function Prog() { this.items = []; this.labels = {}; this.no = 10; }
  Prog.prototype.label = function (name) { this.labels[name] = this.no; };
  Prog.prototype.add = function (stmt) {
    this.items.push({ no: this.no, s: stmt });
    this.no += 10;
    if (this.no > 9990) throw new Error('Túl hosszú BASIC program');
  };
  Prog.prototype.build = function () {
    var labels = this.labels;
    return this.items.map(function (it) {
      var s = it.s.replace(/\{([A-Za-z0-9]+)\}/g, function (m, k) {
        if (!(k in labels)) throw new Error('Ismeretlen címke: ' + k);
        return labels[k];
      });
      return it.no + ' ' + s;
    }).join('\n');
  };

  var UDG = {
    hero: [60, 126, 219, 255, 255, 219, 102, 60],
    ghost: [60, 126, 219, 255, 255, 255, 219, 153],
    star: [16, 84, 56, 254, 56, 84, 16, 0],
    ship: [24, 24, 60, 60, 126, 255, 219, 153],
    alien: [129, 66, 126, 219, 255, 126, 66, 129],
    car: [60, 66, 126, 255, 255, 126, 66, 153],
    plane: [0, 24, 24, 126, 255, 24, 60, 0],
    flag: [126, 126, 126, 60, 24, 24, 24, 24]
  };

  /* Közös indítás: színek, UDG-k (a..), címképernyő.
     udgs: nevek listája, CHR$ 144-től. Visszaadja a kód-térképet. */
  function header(P, p, udgs, helpLines) {
    var codes = {};
    P.label('init');
    P.add('BORDER ' + p.border + ': PAPER ' + p.paper + ': INK ' + p.ink +
      ': BRIGHT 1: CLS');
    P.add('RESTORE {udgdata}');
    udgs.forEach(function (name, i) {
      codes[name] = 144 + i;
      P.add('FOR i=0 TO 7: READ b: POKE USR "' +
        String.fromCharCode(97 + i) + '"+i,b: NEXT i');
    });
    P.label('title');
    P.add('CLS: PRINT AT 2,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; FLASH 1; "' + p.title + '"');
    helpLines.forEach(function (ln, i) {
      P.add('PRINT AT ' + (6 + i * 2) + ',2; INK ' + p.ink + '; "' + ln + '"');
    });
    P.add('PRINT AT 19,2; INK ' + p.accent + '; "NYOMJ EGY GOMBOT!"');
    P.add('BEEP .15,12: BEEP .15,16: BEEP .3,19');
    P.add('PAUSE 0');
    P.add('CLS');
    return codes;
  }
  function udgData(P, udgs) {
    P.label('udgdata');
    udgs.forEach(function (name) {
      P.add('DATA ' + UDG[name].join(','));
    });
  }
  function endScreen(P, winText, loseText) {
    P.label('win');
    P.add('PRINT AT 10,4; INK 2; PAPER 6; FLASH 1; "' + winText + '"');
    P.add('BEEP .2,12: BEEP .2,16: BEEP .2,19: BEEP .5,24');
    P.add('GO TO {again}');
    P.label('lose');
    P.add('PRINT AT 10,4; INK 7; PAPER 2; FLASH 1; "' + loseText + '"');
    P.add('BEEP .4,7: BEEP .4,3: BEEP .8,0');
    P.label('again');
    P.add('PRINT AT 14,4; INK ' + 7 + '; PAPER 0; "R = UJ JATEK"');
    P.label('againwait');
    P.add('LET k$=INKEY$: IF k$="r" OR k$="R" THEN GO TO {init}');
    P.add('GO TO {againwait}');
  }
  function params(p, defTitle) {
    p = p || {};
    return {
      title: cleanTitle(p.title, defTitle),
      difficulty: clampInt(p.difficulty, 2, 1, 5),
      speed: clampInt(p.speed, 3, 1, 9),
      border: col(p.border, 0), paper: col(p.paper, 0),
      ink: col(p.ink, 7), accent: col(p.accent, 6),
      raw: p
    };
  }
  function finish(name, p, P) {
    var src = P.build();
    var r = basicToTap(src, name.toUpperCase().slice(0, 10));
    r.template = name; r.params = p; r.source = src;
    return r;
  }

  /* ---------------- 1. labirintus ---------------- */
  var MAZE = [
    '################################',
    '#P....#......#.........#.......#',
    '#.##..#..##..#..#####..#..###..#',
    '#..#.....#......#...#.....#.#..#',
    '##.#.#####.####.#.#.#.#####.#..#',
    '#....#...#....#.#.#.#.....#....#',
    '#.####.#.####.#.#.#.#####.####.#',
    '#......#....#...#...#.....#..#.#',
    '#.#########.#####.#######.#.##.#',
    '#.#.......#.....#.......#.#....#',
    '#.#.#####.#####.#######.#.####.#',
    '#...#...#.....#.......#...#....#',
    '#.###.#.#####.#######.#####.#..#',
    '#.....#.....#.......#.....#.#.##',
    '#.#########.#.#####.#.###.#.#..#',
    '#.........#...#...#...#...#....#',
    '#.#######.#####.#.###.#####.##.#',
    '#......G......#.....#......E...#',
    '################################'
  ];
  function tplLabirintus(p0) {
    var p = params(p0, 'LABIRINTUS');
    var time = clampInt(p.raw.time, 90, 20, 300);
    var wall = col(p.raw.wall, 1);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'ghost'], [
      'QAOP = MOZGAS, GYUJTS PONTOT',
      'JUSS EL AZ E KIJARATHOZ!',
      'A SZELLEM ULDOZ. IDO: ' + time + ' MP'
    ]);
    P.add('DIM m$(19,32)');
    P.add('FOR r=1 TO 19: READ m$(r): NEXT r');
    P.add('LET px=1: LET py=2: LET gx=7: LET gy=18: LET sc=0');
    P.add('LET tm=' + time + ': LET tk=0: LET gt=0');
    P.add('FOR r=1 TO 19: PRINT AT r,0; INK ' + wall + '; PAPER ' +
      p.paper + '; m$(r): NEXT r');
    P.label('hud');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;"  IDO:";tm;"   "');
    P.add('PRINT AT py,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.add('PRINT AT gy,gx; INK 3; PAPER ' + p.paper + '; CHR$ ' + codes.ghost);
    P.label('loop');
    P.add('LET k$=INKEY$: LET nx=px: LET ny=py');
    P.add('IF k$="o" OR k$="5" THEN LET nx=px-1');
    P.add('IF k$="p" OR k$="8" THEN LET nx=px+1');
    P.add('IF k$="q" OR k$="7" THEN LET ny=py-1');
    P.add('IF k$="a" OR k$="6" THEN LET ny=py+1');
    P.add('IF m$(ny,nx+1)="#" THEN LET nx=px: LET ny=py');
    P.add('IF nx<>px OR ny<>py THEN PRINT AT py,px; PAPER ' + p.paper + '; " "');
    P.add('LET px=nx: LET py=ny');
    P.add('IF m$(py,px+1)="." THEN LET sc=sc+10: LET m$(py,px+1)=" ": BEEP .03,24');
    P.add('IF m$(py,px+1)="E" THEN LET sc=sc+tm*5: GO TO {win}');
    P.add('PRINT AT py,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.add('LET gt=gt+1: IF gt<' + (7 - p.difficulty) + ' THEN GO TO {timer}');
    P.add('LET gt=0: LET ox=gx: LET oy=gy');
    P.add('IF gx<px AND m$(gy,gx+2)<>"#" THEN LET gx=gx+1: GO TO {gmove}');
    P.add('IF gx>px AND m$(gy,gx)<>"#" THEN LET gx=gx-1: GO TO {gmove}');
    P.add('IF gy<py AND m$(gy+1,gx+1)<>"#" THEN LET gy=gy+1: GO TO {gmove}');
    P.add('IF gy>py AND m$(gy-1,gx+1)<>"#" THEN LET gy=gy-1');
    P.label('gmove');
    P.add('PRINT AT oy,ox; INK ' + wall + '; PAPER ' + p.paper + '; m$(oy,ox+1)');
    P.add('PRINT AT gy,gx; INK 3; PAPER ' + p.paper + '; CHR$ ' + codes.ghost);
    P.add('IF gx=px AND gy=py THEN GO TO {lose}');
    P.label('timer');
    P.add('LET tk=tk+1: IF tk>=12 THEN LET tk=0: LET tm=tm-1: GO SUB {hudsub}');
    P.add('IF tm<=0 THEN GO TO {lose}');
    P.add('PAUSE ' + (6 - Math.min(5, p.speed)));
    P.add('GO TO {loop}');
    P.label('hudsub');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;"  IDO:";tm;"   ": RETURN');
    endScreen(P, 'KIJUTOTTAL! PONT VEGE', 'ELKAPTAK VAGY LEJART AZ IDO');
    udgData(P, ['hero', 'ghost']);
    MAZE.forEach(function (row) { P.add('DATA "' + row + '"'); });
    return finish('labirintus', p, P);
  }

  /* ---------------- 2. platform ---------------- */
  var PLAT_LAYOUTS = [
    [[0, 21, 32], [2, 18, 8], [14, 18, 8], [24, 18, 6], [6, 15, 8],
     [18, 15, 8], [2, 12, 8], [14, 12, 8], [24, 12, 6], [8, 9, 8],
     [20, 9, 8], [14, 6, 10]],
    [[0, 21, 32], [0, 18, 10], [16, 18, 10], [6, 15, 10], [22, 15, 8],
     [0, 12, 10], [16, 12, 10], [6, 9, 10], [22, 9, 8], [12, 6, 10]],
    [[0, 21, 32], [4, 18, 6], [14, 18, 6], [24, 18, 6], [9, 15, 6],
     [19, 15, 6], [4, 12, 6], [14, 12, 6], [24, 12, 6], [9, 9, 6],
     [19, 9, 6], [14, 6, 8]]
  ];
  function tplPlatform(p0) {
    var p = params(p0, 'PLATFORM');
    var layout = PLAT_LAYOUTS[clampInt(p.raw.layout, 1, 1, 3) - 1];
    var stars = layout.slice(1).map(function (s) {
      return [s[0] + Math.floor(s[2] / 2), s[1] - 1];
    });
    var flag = layout[layout.length - 1];
    var fx = flag[0] + flag[2] - 2, fy = flag[1] - 1;
    var P = new Prog();
    var codes = header(P, p, ['hero', 'star', 'flag'], [
      'O/P = MOZGAS, Q = UGRAS',
      'GYUJTS CSILLAGOT, ERD EL',
      'A ZASZLOT A TETEJEN!'
    ]);
    P.add('DIM a(' + layout.length + '): DIM b(' + layout.length +
      '): DIM c(' + layout.length + ')');
    P.add('FOR i=1 TO ' + layout.length +
      ': READ a(i),b(i),c(i): NEXT i');
    P.add('DIM d(' + stars.length + '): DIM e(' + stars.length +
      '): DIM f(' + stars.length + ')');
    P.add('FOR i=1 TO ' + stars.length + ': READ d(i),e(i): NEXT i');
    P.add('LET px=1: LET py=20: LET ox=1: LET oy=20: LET vy=0: LET sc=0: LET lv=3');
    P.label('draw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; "PONT:";sc;" ELET:";lv');
    P.add('FOR i=1 TO ' + layout.length + ': FOR j=0 TO c(i)-1: ' +
      'PRINT AT b(i),a(i)+j; INK 2; PAPER ' + p.paper + '; "=": NEXT j: NEXT i');
    P.add('FOR i=1 TO ' + stars.length + ': IF f(i)=0 THEN PRINT AT e(i),d(i); INK 6; CHR$ ' + codes.star);
    P.add('NEXT i');
    P.add('PRINT AT ' + fy + ',' + fx + '; INK 4; CHR$ ' + codes.flag);
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-1');
    P.add('IF (k$="p" OR k$="8") AND px<31 THEN LET px=px+1');
    P.add('GO SUB {ground}');
    P.add('IF (k$="q" OR k$="7") AND gr=1 THEN LET vy=-2: BEEP .08,18');
    P.add('IF vy<0 THEN LET py=py+vy: LET vy=vy+1: GO TO {check}');
    P.add('GO SUB {ground}');
    P.add('IF gr=0 THEN LET py=py+1');
    P.label('check');
    P.add('IF py>20 THEN LET lv=lv-1: BEEP .3,0: IF lv<=0 THEN GO TO {lose}');
    P.add('IF py>20 THEN LET px=1: LET py=20: LET vy=0: GO TO {draw}');
    P.add('FOR i=1 TO ' + stars.length + ': IF f(i)=0 AND d(i)=px AND e(i)=py THEN LET f(i)=1: LET sc=sc+50: BEEP .1,24');
    P.add('NEXT i');
    P.add('IF px=' + fx + ' AND py=' + fy + ' THEN GO TO {win}');
    P.add('PRINT AT oy,ox; PAPER ' + p.paper + '; " ": PRINT AT py,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero + ': LET ox=px: LET oy=py');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; "PONT:";sc;" ELET:";lv;"  "');
    P.add('PAUSE ' + (8 - Math.min(7, p.speed)));
    P.add('GO TO {loop}');
    P.label('ground');
    P.add('LET gr=0: FOR z=1 TO ' + layout.length +
      ': IF py+1=b(z) AND px>=a(z) AND px<a(z)+c(z) THEN LET gr=1');
    P.add('NEXT z: RETURN');
    endScreen(P, 'ELERTED A ZASZLOT!', 'LEESTEL. VEGE A JATEKNAK');
    udgData(P, ['hero', 'star', 'flag']);
    layout.forEach(function (s) { P.add('DATA ' + s.join(',')); });
    stars.forEach(function (s) { P.add('DATA ' + s.join(',')); });
    return finish('platform', p, P);
  }

  /* ---------------- 3. akcio (Galaga-stilus) ---------------- */
  function tplAkcio(p0) {
    var p = params(p0, 'URHAJO CSATA');
    var rows = clampInt(p.raw.rows, 3, 2, 5);
    var cols = clampInt(p.raw.cols, 7, 4, 9);
    var P = new Prog();
    var codes = header(P, p, ['ship', 'alien'], [
      'O/P = MOZGAS, SPACE = TUZ',
      'LODD LE AZ IDEGENEKET!',
      'VIGYAZZ A BOMBARA!'
    ]);
    P.add('DIM a(' + rows + ',' + cols + ')');
    P.add('LET px=15: LET sc=0: LET lv=3: LET ax=4: LET ad=1: LET ay=0');
    P.add('LET bx=0: LET by=0: LET bf=0: LET ox=0: LET oy=0: LET of=0: LET tk=0');
    P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO ' + cols + ': LET a(r,c)=1: NEXT c: NEXT r');
    P.label('drawaliens');
    P.add('FOR r=1 TO ' + rows + ': PRINT AT 1+r*2+ay,0; PAPER ' + p.paper +
      '; "                                ": NEXT r');
    P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO ' + cols +
      ': IF a(r,c)=1 THEN PRINT AT 1+r*2+ay,ax+(c-1)*3; INK 4; PAPER ' +
      p.paper + '; CHR$ ' + codes.alien);
    P.add('NEXT c: NEXT r');
    P.label('loop');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; "PONT:";sc;" ELET:";lv;"  "');
    P.add('PRINT AT 21,px; PAPER ' + p.paper + '; " "');
    P.add('LET k$=INKEY$');
    P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-1');
    P.add('IF (k$="p" OR k$="8") AND px<31 THEN LET px=px+1');
    P.add('IF k$=" " AND bf=0 THEN LET bf=1: LET bx=px: LET by=20: BEEP .05,30');
    P.add('PRINT AT 21,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.ship);
    P.add('IF bf=1 THEN PRINT AT by,bx; PAPER ' + p.paper + '; " ": LET by=by-1');
    P.add('IF bf=1 AND by<2 THEN LET bf=0');
    P.add('IF bf=1 THEN GO SUB {hit}');
    P.add('IF bf=1 THEN PRINT AT by,bx; INK 7; PAPER ' + p.paper + '; "!"');
    P.add('IF of=1 THEN PRINT AT oy,ox; PAPER ' + p.paper + '; " ": LET oy=oy+1');
    P.add('IF of=1 AND oy=21 AND ox=px THEN LET lv=lv-1: LET of=0: BEEP .4,0: IF lv<=0 THEN GO TO {lose}');
    P.add('IF of=1 AND oy>21 THEN LET of=0');
    P.add('IF of=1 THEN PRINT AT oy,ox; INK 2; PAPER ' + p.paper + '; "*"');
    P.add('LET tk=tk+1: IF tk<' + (10 - p.speed) + ' THEN GO TO {pause}');
    P.add('LET tk=0: LET ax=ax+ad');
    P.add('IF ax<1 OR ax+' + ((cols - 1) * 3) + '>30 THEN LET ad=-ad: LET ax=ax+ad*2: LET ay=ay+1');
    P.add('IF 1+' + rows + '*2+ay>=20 THEN GO TO {lose}');
    P.add('IF of=0 AND RND<' + (0.2 + p.difficulty * 0.12).toFixed(2) +
      ' THEN LET of=1: LET ox=ax+INT(RND*' + cols + ')*3: LET oy=2+' + rows + '*2+ay');
    P.add('GO TO {drawaliens}');
    P.label('pause');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('hit');
    P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO ' + cols +
      ': IF a(r,c)=1 AND by=1+r*2+ay AND bx=ax+(c-1)*3 THEN LET a(r,c)=0: LET bf=0: LET sc=sc+100: BEEP .12,36: PRINT AT by,bx; PAPER ' + p.paper + '; " "');
    P.add('NEXT c: NEXT r');
    P.add('LET left=0: FOR r=1 TO ' + rows + ': FOR c=1 TO ' + cols +
      ': LET left=left+a(r,c): NEXT c: NEXT r');
    P.add('IF left=0 THEN GO TO {win}');
    P.add('RETURN');
    endScreen(P, 'MINDEN IDEGEN LELONE!', 'AZ IDEGENEK GYOZTEK');
    udgData(P, ['ship', 'alien']);
    return finish('akcio', p, P);
  }

  /* ---------------- 4. kaland ---------------- */
  var KALAND_THEMES = {
    var: {
      rooms: ['VARUDVAR', 'TORONY', 'PINCE', 'KONYVTAR', 'TITKOS SZOBA', 'KINCSTAR'],
      desc: ['KOVES UDVAR, KUT A KOZEPEN.', 'MAGAS TORONY, SZEL FUJ.',
        'SOTET PINCE, HORDOK MINDENUTT.', 'REGI KONYVEK ES POR.',
        'POROS SZOBA, ZAROLT AJTO KELETRE.', 'ARANY ES EKSZEREK CSILLOGNAK!'],
      sky: 1, ground: 4, art: 7
    },
    erdo: {
      rooms: ['ERDOSZEL', 'FAHAZ', 'BARLANG', 'TO PARTJA', 'ROMOK', 'TISZTAS'],
      desc: ['FUVES ERDOSZEL, MADARAK.', 'FAHAZ A LOMBOK KOZOTT.',
        'NEDVES BARLANG, CSEPEG A VIZ.', 'CSENDES TO, BEKA KURUTTYOL.',
        'REGI ROMOK, ZAROLT AJTO KELETRE.', 'NAPFENYES TISZTAS, KINCSES LADA!'],
      sky: 5, ground: 4, art: 2
    },
    urhajo: {
      rooms: ['DOKK', 'VEZERLO', 'RAKTAR', 'LABOR', 'ZASILIP', 'KINCSES KABIN'],
      desc: ['URHAJO DOKK, CSILLAGOK KINT.', 'VEZERLO, KEPEK VILLOGNAK.',
        'RAKTAR, LADAK SORAKOZNAK.', 'LABOR, FURCSA MUSZEREK.',
        'ZASILIP, ZAROLT AJTO KELETRE.', 'IDEgen KINCSEK RAGYOGNAK!'.toUpperCase()],
      sky: 0, ground: 1, art: 6
    }
  };
  function tplKaland(p0) {
    var p = params(p0, 'KALAND');
    var themeName = KALAND_THEMES[p.raw.theme] ? p.raw.theme : 'var';
    var th = KALAND_THEMES[themeName];
    var treasure = cleanText(p.raw.treasure, 'ARANY KORONA', 20);
    var steps = 60 - p.difficulty * 8;
    /* kijaratok: N,S,E,W ; 5->6 kelet zarolva kulcs nelkul */
    var exits = [
      [0, 3, 2, 0], [0, 4, 0, 1], [1, 0, 4, 0],
      [2, 0, 5, 3], [0, 0, 6, 4], [0, 0, 0, 5]
    ];
    var items = [0, 0, 1, 3, 0, 2]; /* 1 kulcs, 2 kincs, 3 ital */
    var P = new Prog();
    header(P, p, ['hero'], [
      '7/6/5/8 = ESZAK/DEL/NYUGAT/KELET',
      'T = FELVESZ, KERESD A KULCSOT,',
      'NYISD KI A KINCSTART!'
    ]);
    P.add('DIM r$(6,24): DIM d$(6,40): DIM e(6,4): DIM t(6)');
    P.add('FOR i=1 TO 6: READ r$(i),d$(i): NEXT i');
    P.add('FOR i=1 TO 6: FOR j=1 TO 4: READ e(i,j): NEXT j: NEXT i');
    P.add('FOR i=1 TO 6: READ t(i): NEXT i');
    P.add('LET rm=1: LET key=0: LET tre=0: LET st=' + steps);
    P.label('room');
    P.add('CLS: BORDER ' + th.sky + ': PAPER ' + th.sky + ': CLS');
    P.add('PRINT AT 1,2; INK 7; PAPER ' + th.sky + '; FLASH 1; r$(rm)');
    for (var ar = 0; ar < 6; ar++) {
      var blocks = [];
      for (var ab = 0; ab < 4 + ar * 2; ab++) blocks.push('CHR$ 143');
      P.add('PRINT AT ' + (4 + ar) + ',' + (8 - ar) + '; INK ' + th.art +
        '; PAPER ' + th.sky + '; ' + blocks.join(';'));
    }
    P.add('PRINT AT 9,13; INK 0; PAPER ' + th.art + '; CHR$ 143;CHR$ 143');
    P.add('FOR r=10 TO 12: PRINT AT r,0; PAPER ' + th.ground +
      '; "                                ": NEXT r');
    P.add('PRINT AT 8,14; INK 6; PAPER ' + th.sky + '; CHR$ 144');
    P.add('PAPER 0: PRINT AT 14,1; INK 7; d$(rm)');
    P.add('PRINT AT 16,1; INK 6; "LEPES:";st;" KULCS:";key');
    P.add('PRINT AT 17,1; INK 5; "KIJARAT:";');
    P.add('IF e(rm,1)>0 THEN PRINT " 7-ESZAK";');
    P.add('IF e(rm,2)>0 THEN PRINT " 6-DEL";');
    P.add('IF e(rm,3)>0 THEN PRINT " 8-KELET";');
    P.add('IF e(rm,4)>0 THEN PRINT " 5-NYUGAT";');
    P.add('PRINT AT 19,1; INK 4; "T=FELVESZ"');
    P.add('IF t(rm)=1 THEN PRINT AT 18,1; INK 6; "ITT EGY KULCS!"');
    P.add('IF t(rm)=2 THEN PRINT AT 18,1; INK 6; "ITT A Kincs: ' + treasure + '!"'.toUpperCase());
    P.add('IF t(rm)=3 THEN PRINT AT 18,1; INK 6; "ITT EGY VARAZSITAL (+10 LEPES)"');
    P.label('wait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {wait}');
    P.add('LET st=st-1: IF st<=0 THEN GO TO {lose}');
    P.add('IF k$="t" OR k$="T" THEN GO TO {take}');
    P.add('LET dir=0');
    P.add('IF k$="7" THEN LET dir=1');
    P.add('IF k$="6" THEN LET dir=2');
    P.add('IF k$="8" THEN LET dir=3');
    P.add('IF k$="5" THEN LET dir=4');
    P.add('IF dir=0 OR e(rm,dir)=0 THEN BEEP .2,0: GO TO {room}');
    P.add('IF rm=5 AND dir=3 AND key=0 THEN PRINT AT 20,1; INK 2; "ZAROLVA! KELL A KULCS.": BEEP .3,0: PAUSE 60: GO TO {room}');
    P.add('LET rm=e(rm,dir): BEEP .08,12: GO TO {room}');
    P.label('take');
    P.add('IF t(rm)=1 THEN LET key=1: LET t(rm)=0: BEEP .15,24');
    P.add('IF t(rm)=3 THEN LET st=st+10: LET t(rm)=0: BEEP .15,19');
    P.add('IF t(rm)=2 THEN LET tre=1: LET t(rm)=0: GO TO {win}');
    P.add('GO TO {room}');
    endScreen(P, 'MEGVAN A Kincs: ' + treasure, 'ELFOGYTAK A LEPESEK');
    udgData(P, ['hero']);
    th.rooms.forEach(function (r, i) {
      P.add('DATA "' + r + '","' + th.desc[i] + '"');
    });
    exits.forEach(function (e) { P.add('DATA ' + e.join(',')); });
    P.add('DATA ' + items.join(','));
    return finish('kaland', p, P);
  }

  /* ---------------- 5. autos szimulator ---------------- */
  function tplAutos(p0) {
    var p = params(p0, 'AUTOS SZIMULATOR');
    var width = clampInt(p.raw.roadWidth, 10, 6, 16);
    var dist = clampInt(p.raw.distance, 500, 100, 2000);
    var P = new Prog();
    var codes = header(P, p, ['car'], [
      'O/P = KORMANY, Q/A = GAZ/FEK',
      'MARADJ AZ UTON, KERULD KI',
      'AZ AKADALYOKAT! CEL: ' + dist + ' M'
    ]);
    P.add('DIM a(17)');
    P.add('LET cx=16: LET px=16: LET sp=' + p.speed + ': LET di=0: LET sc=0');
    P.add('LET ox=0: LET oy=0: LET of=0');
    P.add('FOR r=1 TO 17: LET a(r)=16: NEXT r');
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET px=px-1');
    P.add('IF (k$="p" OR k$="8") AND px<30 THEN LET px=px+1');
    P.add('IF (k$="q" OR k$="7") AND sp<9 THEN LET sp=sp+1');
    P.add('IF (k$="a" OR k$="6") AND sp>1 THEN LET sp=sp-1');
    P.add('FOR r=17 TO 2 STEP -1: LET a(r)=a(r-1): NEXT r');
    P.add('LET cx=cx+INT(RND*3)-1');
    P.add('IF cx<8 THEN LET cx=8');
    P.add('IF cx>24 THEN LET cx=24');
    P.add('LET a(1)=cx');
    P.add('FOR r=1 TO 17: PRINT AT r+2,0; PAPER 4; "                                ": ' +
      'PRINT AT r+2,a(r)-' + Math.floor(width / 2) + '; PAPER 0; INK 7; "' +
      ' '.repeat(width) + '": ' +
      'PRINT AT r+2,a(r)-' + Math.floor(width / 2) + '; INK 7; PAPER 0; "|": ' +
      'PRINT AT r+2,a(r)+' + (Math.ceil(width / 2) - 1) + '; INK 7; PAPER 0; "|": NEXT r');
    P.add('IF of=0 AND RND<' + (0.15 + p.difficulty * 0.1).toFixed(2) +
      ' THEN LET of=1: LET oy=3: LET ox=a(1)+INT(RND*' + (width - 2) + ')-' +
      (Math.floor(width / 2) - 1));
    P.add('IF of=1 THEN PRINT AT oy,ox; INK 2; PAPER 0; "#": LET oy=oy+1');
    P.add('IF of=1 AND oy>20 THEN LET of=0: LET sc=sc+20');
    P.add('PRINT AT 19,px; INK 6; PAPER 0; CHR$ ' + codes.car);
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "SEB:";sp;" TAV:";di;"/' + dist + ' PONT:";sc;"  "');
    P.add('IF ABS(px-a(17))>=' + Math.floor(width / 2) + ' THEN GO TO {lose}');
    P.add('IF of=1 AND oy=20 AND ABS(ox-px)<=1 THEN GO TO {lose}');
    P.add('LET di=di+sp: LET sc=sc+sp');
    P.add('IF di>=' + dist + ' THEN GO TO {win}');
    P.add('BEEP .02,sp*2');
    P.add('PAUSE ' + (7 - Math.min(6, p.speed)));
    P.add('GO TO {loop}');
    endScreen(P, 'CELBA ERTEL!', 'BALESET! VEGE AZ UTNAK');
    udgData(P, ['car']);
    return finish('autos', p, P);
  }

  /* ---------------- 6. repulos szimulator ---------------- */
  function tplRepulos(p0) {
    var p = params(p0, 'REPULOS SZIMULATOR');
    var dist = clampInt(p.raw.distance, 300, 100, 900);
    var wind = clampInt(p.raw.wind, p.difficulty - 1, 0, 5);
    var P = new Prog();
    var codes = header(P, p, ['plane'], [
      'Q/A = EMELKEDES/SULLYEDES',
      'P/O = GAZ FEL/LE',
      'SZALLJ LE LASSAN, ALACSONYAN!'
    ]);
    P.add('LET al=50: LET sp=60: LET di=' + dist + ': LET fu=100: LET th=5: LET py=10');
    P.add('PAPER 5: CLS');
    P.add('FOR r=19 TO 21: PRINT AT r,0; PAPER 4; "                                ": NEXT r');
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF k$="q" OR k$="7" THEN LET al=al+3');
    P.add('IF k$="a" OR k$="6" THEN LET al=al-3');
    P.add('IF (k$="p" OR k$="8") AND th<9 THEN LET th=th+1');
    P.add('IF (k$="o" OR k$="5") AND th>0 THEN LET th=th-1');
    P.add('LET sp=sp+th*2-8');
    P.add('IF sp<20 THEN LET sp=20: LET al=al-4');
    P.add('IF sp>120 THEN LET sp=120');
    P.add('LET al=al-1+INT(RND*' + (wind * 2 + 1) + ')-' + wind);
    P.add('IF al>100 THEN LET al=100');
    P.add('LET di=di-INT(sp/10): LET fu=fu-1');
    P.add('PRINT AT 0,0; INK 0; PAPER 5; "MAG:";al;" SEB:";sp;" TAV:";di;" UZEM:";fu;"  "');
    P.add('PRINT AT py,8; PAPER 5; " "');
    P.add('FOR r=2 TO 7: PRINT AT r,0; PAPER 5; "                                ": NEXT r');
    P.add('FOR i=1 TO 6: PRINT AT 2+i,(di*2+i*7-29*INT((di*2+i*7)/29)); INK 7; PAPER 5; "~~ ": NEXT i');
    P.add('IF di<60 THEN PRINT AT 19,18; PAPER 0; INK 7; "====KIFUTO===="');
    P.add('LET py=18-INT(al/6): IF py<2 THEN LET py=2');
    P.add('PRINT AT py,8; INK 2; PAPER 5; CHR$ ' + codes.plane);
    P.add('IF al<15 THEN BEEP .1,24');
    P.add('IF fu<=0 THEN GO TO {lose}');
    P.add('IF al<=0 AND di>10 THEN GO TO {lose}');
    P.add('IF di<=0 AND al<=12 AND sp<=70 THEN GO TO {win}');
    P.add('IF di<=0 THEN GO TO {lose}');
    P.add('PAUSE 8: GO TO {loop}');
    endScreen(P, 'SIMA LESZALLAS!', 'LEZUHANTAL VAGY ELFOGYOTT AZ UZEM');
    udgData(P, ['plane']);
    return finish('repulos', p, P);
  }

  /* ---------------- tudásbázis rendszerprompt ---------------- */
  var SYS = [
    'You generate ZX Spectrum 48K games inside RETROHUB. A built-in compiler turns your reply into a loadable .tap file and loads it into the emulator. If compilation fails, the exact error is sent back to you; fix it and reply with the complete corrected code.',
    '',
    'Reply with EXACTLY ONE fenced block, nothing else:',
    '```spectrum-template',
    '{"template":"labirintus","title":"...","time":90,"difficulty":2}',
    '```',
    'or ```basic ... ``` with a full BASIC listing, or ```asm ... ``` with Z80 assembly.',
    '',
    'PREFER a template when the request fits one: templates are proven colour game engines with beeper sound, only parameters change. Templates:',
    '- "labirintus": colour maze, QAOP movement, dots, chasing ghost, countdown. Params: title, time (20-300 s), difficulty (1-5 ghost speed), speed, wall/paper/ink/accent/border (0-7).',
    '- "platform": platform game, gravity jump (Q), stars, flag goal, 3 lives. Params: title, difficulty, speed, layout (1-3), colours.',
    '- "akcio": Galaga-style shooter, O/P move, SPACE fire, alien formation, bombs, lives. Params: title, rows (2-5), cols (4-9), difficulty, speed, colours.',
    '- "kaland": graphic adventure, 6 rooms, key, locked door, treasure, step limit. Params: title, theme ("var" castle / "erdo" forest / "urhajo" spaceship), treasure (name), difficulty.',
    '- "autos": car simulator, scrolling road, steering, throttle/brake, obstacles, distance goal. Params: title, speed, difficulty, roadWidth (6-16), distance (100-2000), colours.',
    '- "repulos": flight simulator, altitude/speed/fuel gauges, wind gusts, runway landing. Params: title, distance (100-900), wind (0-5), difficulty, colours.',
    'Vary the cliches: change title, theme, layout, speed, difficulty and colours to fit the request; templates are engines, not fixed games.',
    '',
    'ZX SPECTRUM 48K KNOWLEDGE (hard-won, obey it):',
    '- Screen 32x24 characters, 256x192 pixels. PRINT AT row,col rows 0-21 only (22-23 are the lower screen and scroll). PLOT x,y / DRAW dx,dy / CIRCLE x,y,r use pixel coords, y=0 at BOTTOM, x 0-255, y 0-175.',
    '- Colours 0-7: 0 black, 1 blue, 2 red, 3 magenta, 4 green, 5 cyan, 6 yellow, 7 white. BORDER n, PAPER n, INK n, BRIGHT 0/1, FLASH 0/1, INVERSE 0/1, OVER 0/1. Colour is per 8x8 attribute cell: one INK + one PAPER per cell (attribute clash). Set PAPER before CLS or the screen keeps the old colour.',
    '- Sound: BEEP duration,pitch (seconds, semitones from middle C, -60..69). BEEP blocks execution; keep effects short (.03-.3 s). 48K has only the beeper, no AY.',
    '- BASIC: line numbers, statements separated by :, keywords as words (PRINT, GO TO, GO SUB, INKEY$, CHR$, ATTR, SCREEN$). No accents in text, uppercase strings. Movement: INKEY$ "q" up, "a" down, "o" left, "p" right, " " fire; cursor keys "5"-"8" also work. PAUSE n waits n frames (50/s); PAUSE 0 waits for a key.',
    '- UDG: POKE USR "a"+i,byte for i=0..7 defines CHR$ 144; "b"=145 ... "u"=164. Block graphics CHR$ 128-143. ATTR(row,col) returns the attribute byte; SCREEN$(row,col) returns the character there (blank for UDG/graphics).',
    '- Strings: DIM m$(rows,32) makes a string array; m$(r) is a row, m$(r,c) one character, assignment to m$(r,c) works. DATA/READ/RESTORE for maps; RESTORE line before re-reading after restart or READ runs past the data.',
    '- Traps: PRINT AT row 22+ scrolls; long PRINT lines wrap and may scroll; array names are a SINGLE letter only (DIM a(10), DIM m$(10,32)); two-letter array names are a syntax error; variable names must not collide with keywords; FOR loop variables are single letters only (FOR ii is nonsense in BASIC); division by zero and array index out of range stop the program with an error report; RND is 0..1, use INT(RND*n). There is no MOD operator: use a-b*INT(a/b).',
    '- Machine code: assembled at ORG 32768 by default (24576..60000 allowed), wrapped in a BASIC loader (CLEAR org-1 / LOAD "" CODE org / RANDOMIZE USR org) automatically. Do NOT write the loader. Screen bitmap at 16384 (6144 bytes, interleaved thirds), attributes at 22528 (768 bytes, row*32+col). Keyboard: IN A,(254) with row select in high byte, bits active low; or read LAST_K system variable 23560. Beeper: OUT (254),A bit 4 toggles the speaker, bit 0-2 border colour. IM 1 interrupt at 50 Hz; HALT waits for frame. Return with RET to BASIC or loop forever, but never crash into ROM.',
    '- Quality bar: title screen with instructions, HUD (score/lives/time), win AND lose endings, restart key, colour used deliberately, BEEP effects for actions, no placeholder text.'
  ].join('\n');

  var TEMPLATES = {
    labirintus: { desc: 'Színes labirintus szellemmel, visszaszámlálóval', build: tplLabirintus },
    platform: { desc: 'Platformjáték gravitációval, csillagokkal, zászlóval', build: tplPlatform },
    akcio: { desc: 'Galaga-stílusú űrhajós lövöldözős', build: tplAkcio },
    kaland: { desc: 'Grafikus kaland kulccsal, kincstárral', build: tplKaland },
    autos: { desc: 'Autós szimulátor görgő úttal, akadályokkal', build: tplAutos },
    repulos: { desc: 'Repülős szimulátor leszállással', build: tplRepulos }
  };

  /* ---------------- válasz feldolgozása ---------------- */
  function extractBlock(text) {
    var m = /```(spectrum-template|basic|asm|z80|assembly)?\s*\n([\s\S]*?)```/i.exec(text);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = String(text).trim();
    if (/^\{/.test(t)) return { lang: 'spectrum-template', body: t };
    if (/^\d+\s+\S/m.test(t)) return { lang: 'basic', body: t };
    if (/\b(ld|jp|jr|call|ret)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('A modell válaszában nincs felismerhető kódblokk (spectrum-template / basic / asm kell)');
  }

  function compileReply(text) {
    var b = extractBlock(text);
    if (b.lang === 'spectrum-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); }
      catch (e) { throw new Error('Hibás sablon-JSON: ' + e.message); }
      var t = TEMPLATES[p.template];
      if (!t) throw new Error('Ismeretlen sablon: ' + p.template +
        ' (van: ' + Object.keys(TEMPLATES).join(', ') + ')');
      return t.build(p);
    }
    if (b.lang === 'asm' || b.lang === 'z80' || b.lang === 'assembly') {
      return asmToTap(b.body);
    }
    return basicToTap(b.body);
  }

  function loadIntoEmulator(result, name) {
    name = name || 'RETROHUB-AI.tap';
    if (typeof window !== 'undefined' && window.__zxOn &&
        typeof window.__rhSpecLoadTap === 'function') {
      window.__rhSpecLoadTap(result.bytes);
      return 'emulátorba betöltve';
    }
    if (typeof document !== 'undefined') {
      var blob = new Blob([result.bytes], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return 'letöltve .tap fájlként (a Spectrum mag nem futott)';
    }
    return 'kész (betöltési út nincs)';
  }

  /* ---------------- generálási kör ---------------- */
  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (!window.RHAI || !window.RHAI.chat) {
        return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
      }
      return window.RHAI.chat(prompt, system, history || []);
    };
    var onLog = opts.onLog || function () {};
    var history = [];
    var prompt = request;
    var attempt = 0;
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
            ', .tap méret ' + result.size + ' bájt' +
            (result.mcSize ? ', gépi kód ' + result.mcSize + ' bájt' : '') +
            (result.lines ? ', ' + result.lines + ' BASIC sor' : ''));
          result.reply = reply;
          result.roundsUsed = attempt;
          if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
          return result;
        } catch (e) {
          onLog('Fordítási hiba: ' + e.message);
          if (attempt >= rounds) {
            throw new Error('A generálás ' + rounds +
              ' körben sem sikerült. Utolsó hiba: ' + e.message);
          }
          prompt = 'The RETROHUB compiler rejected your code with this error:\n' +
            e.message + '\nFix it and reply again with EXACTLY ONE fenced ' +
            'block (spectrum-template / basic / asm), complete code, nothing else.';
          return step();
        }
      });
    }
    return step();
  }

  /* ---------------- panel ---------------- */
  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'Spectrum AI játékkészítő (generálási kör)'));
    fr.append(help('A modell (🤖 AI gombnál állítható: Pollinations/OpenRouter online, ' +
      'Ollama/LM Studio offline) sablont, BASIC-et vagy Z80 assemblyt ír; a beépített ' +
      'fordító .tap fájlt készít és betölti az emulátorba. Fordítási hibánál a hiba ' +
      'visszamegy a modellnek javításra, legfeljebb 3 körben.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: készíts platformjátékot nehéz pályával, vagy autós szimulátort 800 méterrel, vagy labirintust 60 másodperccel)';
    var out = el('div', 'rh-ai-log', 'Készen áll.');
    var last = null;
    fr.append(ta, row(
      btn('🎮 Játék generálása', function () {
        if (!ta.value.trim()) return;
        out.textContent = 'Generálás…';
        generate(ta.value, { onLog: function (m) {
            out.textContent = m; log('Spectrum AI: ' + m);
          } })
          .then(function (r) {
            last = r;
            out.textContent = 'Kész ' + r.roundsUsed + ' körben: ' +
              r.size + ' bájtos .tap, ' + (r.loaded || '') + '.';
          })
          .catch(function (e) {
            out.textContent = 'HIBA: ' + e.message;
            log('Spectrum AI hiba: ' + e.message);
          });
      }, 'primary'),
      btn('⬇ .tap letöltése', function () {
        if (!last) { out.textContent = 'Előbb generálj játékot.'; return; }
        var blob = new Blob([last.bytes], { type: 'application/octet-stream' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'RETROHUB-AI.tap'; a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      }),
      btn('🧩 Sablon: labirintus', function () {
        try {
          last = TEMPLATES.labirintus.build({});
          out.textContent = 'Labirintus sablon kész: ' + last.size +
            ' bájt, ' + loadIntoEmulator(last) + '.';
        } catch (e) { out.textContent = 'HIBA: ' + e.message; }
      })
    ), out);
    return fr;
  }

  var api = {
    SYS: SYS, TEMPLATES: TEMPLATES,
    tokenizeLine: tokenizeLine, compileBasic: compileBasic,
    basicToTap: basicToTap, asmToTap: asmToTap,
    compileReply: compileReply, generate: generate,
    loadIntoEmulator: loadIntoEmulator, panel: panel
  };
  if (typeof window !== 'undefined') window.RHZXSPEC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
