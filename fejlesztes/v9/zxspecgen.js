/* ================================================================
   RETROHUB v9.4.18 — RHZXSPEC: ZX Spectrum AI-generálási kör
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
      lines: prog.lines, programBytes: prog.bytes.length, source: src };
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
    var addressLimit = org < 32768 ? 32768 : 65536;
    if (org + r.bytes.length > addressLimit) {
      throw new Error('Gépi kód túlnyúlik a ' + addressLimit + ' címen túli tartományon');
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
      mcSize: r.bytes.length, org: org, addressEnd: org + r.bytes.length,
      loaderBytes: prog.bytes.length, source: src };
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
    helpLines.forEach(function (lg, i) {
      P.add('PRINT AT ' + (6 + i * 2) + ',2; INK ' + p.ink + '; "' + lg + '"');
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

  /* ================================================================
     Játékvázak A csoport (14 sablon) — a SYS elé illesztendő.
     A modul scope-jának segédeit használja: Prog, header, params,
     finish, endScreen, udgData, clampInt, col, cleanText.
     ================================================================ */

  /* ---------------- A1. fps: első személyű labirintus ---------------- */
  var FPS_MAP = [
    '################',
    '#....#.........#',
    '#.##.#.#####.#.#',
    '#.#....#...#.#.#',
    '#.#.####.#.#.#.#',
    '#...#....#.#...#',
    '#####.####.###.#',
    '#.....#......#.#',
    '#.###.######.#.#',
    '#...#......#.#E#',
    '#.#.########.#.#',
    '################'
  ];
  function tplFps(p0) {
    var p = params(p0, 'LABIRINTUS 3D');
    var time = clampInt(p.raw.time, 120 - p.difficulty * 10, 30, 300);
    var wall = col(p.raw.wall, 1);
    var sky = col(p.raw.sky, 5);
    var gnd = col(p.raw.ground, 4);
    var P = new Prog();
    header(P, p, ['hero', 'star'], [
      'O/P = FORDULAS, Q = ELORE',
      'A = HATRA. KERESD A KIJARATOT',
      'CSILLAG = +10 PONT. IDO: ' + time
    ]);
    /* csillagok a térképen */
    var map = FPS_MAP.slice();
    [[6, 1], [10, 3], [3, 5], [12, 5], [7, 7], [5, 9]].forEach(function (s) {
      var row = map[s[1]].split('');
      row[s[0]] = '*';
      map[s[1]] = row.join('');
    });
    P.add('DIM m$(12,16)');
    P.add('FOR r=1 TO 12: READ m$(r): NEXT r');
    P.add('LET px=1: LET py=1: LET dr=1: LET sc=0');
    P.add('LET tm=' + time + ': LET tk=0');
    P.label('view');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;" IDO:";tm;"    "');
    P.add('FOR r=2 TO 9: PRINT AT r,0; PAPER ' + sky +
      '; "                                ": NEXT r');
    P.add('FOR r=10 TO 17: PRINT AT r,0; PAPER ' + gnd +
      '; "                                ": NEXT r');
    P.add('LET fx=0: LET fy=0: LET rx=0: LET ry=0');
    P.add('IF dr=0 THEN LET fy=-1: LET rx=1');
    P.add('IF dr=1 THEN LET fx=1: LET ry=1');
    P.add('IF dr=2 THEN LET fy=1: LET rx=-1');
    P.add('IF dr=3 THEN LET fx=-1: LET ry=-1');
    /* oszloponkénti sugárvetés: 16 oszlop, 2 karakter széles */
    P.add('FOR c=0 TO 15');
    P.add('LET dd=13: LET gd=0');
    P.add('FOR s=1 TO 12');
    P.add('LET wx=px+fx*s+rx*INT((c-7)*s/8)');
    P.add('LET wy=py+fy*s+ry*INT((c-7)*s/8)');
    P.add('IF wx>=0 AND wx<16 AND wy>=0 AND wy<12 THEN IF m$(wy+1,wx+1)="#" AND dd=13 THEN LET dd=s');
    P.add('IF wx>=0 AND wx<16 AND wy>=0 AND wy<12 THEN IF m$(wy+1,wx+1)="E" AND dd=13 THEN LET gd=1: LET dd=s');
    P.add('NEXT s');
    P.add('LET hh=INT(24/(dd+1)): IF hh<1 THEN LET hh=1');
    P.add('LET tp=10-INT(hh/2): LET bt=tp+hh-1');
    P.add('LET ic=7: IF dd<=5 THEN LET ic=' + wall);
    P.add('IF dd<=2 THEN LET ic=2');
    P.add('IF gd=1 THEN LET ic=4');
    P.add('FOR r=tp TO bt: PRINT AT r,c*2; INK ic; PAPER ic; CHR$ 143;CHR$ 143: NEXT r');
    P.add('NEXT c');
    P.add('PRINT AT 19,2; INK ' + p.accent + '; PAPER ' + p.paper + '; "IRANY: ";');
    P.add('IF dr=0 THEN PRINT "ESZAK  "');
    P.add('IF dr=1 THEN PRINT "KELET  "');
    P.add('IF dr=2 THEN PRINT "DEL    "');
    P.add('IF dr=3 THEN PRINT "NYUGAT "');
    P.add('PRINT AT 20,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "O/P FORDUL  Q ELORE  A HATRA"');
    P.add('PAUSE 3');
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF k$="o" OR k$="O" THEN LET dr=dr+3: BEEP .03,12: GO TO {turned}');
    P.add('IF k$="p" OR k$="P" THEN LET dr=dr+1: BEEP .03,12: GO TO {turned}');
    P.add('LET mv=0');
    P.add('IF k$="q" OR k$="Q" THEN LET mv=1');
    P.add('IF k$="a" OR k$="A" THEN LET mv=-1');
    P.add('IF mv=0 THEN GO TO {tick}');
    P.add('LET nx=px+fx*mv: LET ny=py+fy*mv');
    P.add('IF m$(ny+1,nx+1)="#" THEN BEEP .1,0: GO TO {loop}');
    P.add('LET px=nx: LET py=ny');
    P.add('IF m$(py+1,px+1)="*" THEN LET sc=sc+10: LET m$(py+1,px+1)=" ": BEEP .08,24');
    P.add('IF m$(py+1,px+1)="E" THEN LET sc=sc+tm*2: GO TO {win}');
    P.add('BEEP .02,18: GO TO {view}');
    P.label('turned');
    P.add('LET dr=dr-4*INT(dr/4): GO TO {view}');
    P.label('tick');
    P.add('LET tk=tk+1: IF tk<25 THEN GO TO {pause}');
    P.add('LET tk=0: LET tm=tm-1');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;" IDO:";tm;"    "');
    P.add('IF tm<=0 THEN GO TO {lose}');
    P.label('pause');
    P.add('PAUSE 2: GO TO {loop}');
    endScreen(P, 'KIJUTOTTAL A LABIRINTUSBOL!', 'LEJART AZ IDO');
    udgData(P, ['hero', 'star']);
    map.forEach(function (row) { P.add('DATA "' + row + '"'); });
    return finish('fps', p, P);
  }

  /* ---------------- A2. thirdperson: hátulnézetes kaland ---------------- */
  function tplThird(p0) {
    var p = params(p0, 'KINCSES UTAZAS');
    var dist = clampInt(p.raw.distance, 60, 30, 200);
    var lives = clampInt(p.raw.lives, 3, 1, 5);
    var sky = col(p.raw.sky, 5);
    var gnd = col(p.raw.ground, 4);
    var nob = Math.floor(dist / 4);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'star', 'flag', 'ghost'], [
      'O/P = OLDALAZAS, Q = UGRAS',
      'GYUJTS CSILLAGOT, UGORD AT',
      'A SZORNYET! CEL: ' + dist + ' METER'
    ]);
    P.add('DIM a(' + nob + '): DIM b(' + nob + '): DIM c(' + nob +
      '): DIM d(' + nob + ')');
    P.add('FOR i=1 TO ' + nob);
    P.add('LET a(i)=INT(RND*5)-2: LET b(i)=i*4+2: LET c(i)=1');
    P.add('IF RND<' + (0.25 + p.difficulty * 0.06).toFixed(2) +
      ' THEN LET c(i)=2');
    P.add('NEXT i');
    P.add('LET pz=0: LET la=0: LET jp=0: LET jt=0: LET sc=0');
    P.add('LET lv=' + lives + ': LET tm=' + (dist + 50 - p.difficulty * 5) +
      ': LET tk=0');
    P.label('draw');
    P.add('FOR r=1 TO 5: PRINT AT r,0; PAPER ' + sky +
      '; "                                ": NEXT r');
    P.add('FOR r=6 TO 20: PRINT AT r,0; PAPER ' + gnd +
      '; "                                ": NEXT r');
    /* perspektív lépcső-platformok a horizont felé */
    P.add('FOR k=6 TO 1 STEP -1');
    P.add('LET rw=18-k*2: LET lf=16-(7-k)*2: LET wd=(7-k)*4');
    P.add('FOR j=0 TO wd-1: PRINT AT rw,lf+j; PAPER 7-k; INK 7-k; " ": NEXT j');
    P.add('NEXT k');
    P.add('FOR i=1 TO ' + nob);
    P.add('LET rd=b(i)-pz');
    P.add('IF d(i)=0 AND rd>=1 AND rd<=6 THEN GO SUB {objdraw}');
    P.add('NEXT i');
    P.add('LET rd=' + dist + '-pz');
    P.add('IF rd>=1 AND rd<=6 THEN PRINT AT 17-rd*2,15; INK 4; PAPER ' +
      gnd + '; CHR$ ' + codes.flag);
    P.add('PRINT AT 19,15+la*4; INK 0; PAPER ' + gnd + '; "="');
    P.add('PRINT AT 18-jp,15+la*4; INK 6; PAPER ' + gnd +
      '; CHR$ ' + codes.hero);
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;" ELET:";lv;" TAV:";pz;"/' + dist + '   "');
    P.add('PRINT AT 21,2; INK 7; PAPER 0; "O/P OLDALAZAS   Q UGRAS"');
    P.add('PAUSE 2');
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF (k$="o" OR k$="O") AND la>-2 THEN LET la=la-1: BEEP .02,16: GO TO {draw}');
    P.add('IF (k$="p" OR k$="P") AND la<2 THEN LET la=la+1: BEEP .02,16: GO TO {draw}');
    P.add('IF (k$="q" OR k$="Q") AND jp=0 THEN LET jp=2: LET jt=2: BEEP .08,21: GO TO {draw}');
    P.label('tick');
    P.add('LET tk=tk+1: IF tk<' + Math.max(2, 11 - p.speed) +
      ' THEN GO TO {pause}');
    P.add('LET tk=0: LET pz=pz+1: LET tm=tm-1');
    P.add('FOR i=1 TO ' + nob);
    P.add('IF d(i)=0 AND b(i)=pz AND a(i)=la THEN GO SUB {hitobj}');
    P.add('NEXT i');
    P.add('IF lv<=0 THEN GO TO {lose}');
    P.add('IF pz>=' + dist + ' THEN LET sc=sc+tm*2: GO TO {win}');
    P.add('IF tm<=0 THEN GO TO {lose}');
    P.add('IF jt>0 THEN LET jt=jt-1');
    P.add('IF jt=0 THEN LET jp=0');
    P.add('GO TO {draw}');
    P.label('pause');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('objdraw');
    P.add('LET sp=INT((9-rd)/2): LET cx=15+a(i)*sp: LET rw=17-rd*2');
    P.add('IF c(i)=1 THEN PRINT AT rw,cx; INK 6; PAPER ' + gnd +
      '; CHR$ ' + codes.star + ': RETURN');
    P.add('PRINT AT rw,cx; INK 2; PAPER ' + gnd + '; CHR$ ' +
      codes.ghost + ': RETURN');
    P.label('hitobj');
    P.add('LET d(i)=1');
    P.add('IF c(i)=1 THEN LET sc=sc+50: BEEP .1,24: RETURN');
    P.add('IF jp>0 THEN LET sc=sc+20: BEEP .08,18: RETURN');
    P.add('LET lv=lv-1: BEEP .3,0: RETURN');
    endScreen(P, 'ELERTED A ZASZLOT!', 'ELFOGYOTT AZ ELETED VAGY AZ IDO');
    udgData(P, ['hero', 'star', 'flag', 'ghost']);
    return finish('thirdperson', p, P);
  }

  /* ---------------- A3. openttd: vasútvonal-építő ---------------- */
  function tplOpenttd(p0) {
    var p = params(p0, 'VASUT MAGNAT');
    var goal = clampInt(p.raw.goal, 1000, 300, 5000);
    var money = clampInt(p.raw.money, 300, 50, 2000);
    var cost = clampInt(p.raw.cost, 250, 50, 1000);
    var months = clampInt(p.raw.months, 36, 6, 120);
    var towns = [[3, 4], [14, 3], [27, 5], [24, 15], [10, 17], [3, 12]];
    var sizes = [40, 55, 70, 50, 45, 35];
    var names = ['ALFA', 'BETA', 'GAMMA', 'DELTA', 'OMEGA', 'ZETA'];
    var P = new Prog();
    var codes = header(P, p, ['flag', 'car'], [
      'A VONAT VAROSOK KOZT JAR.',
      'B = UJ VONAT VASARLASA (' + cost + ')',
      'CEL: ' + goal + ' PENZ ' + months + ' HO ALATT'
    ]);
    P.add('DIM a(6): DIM b(6): DIM g(6): DIM n$(6,5)');
    P.add('DIM d(3): DIM e(3): DIM f(3)');
    P.add('FOR i=1 TO 6: READ a(i),b(i),g(i),n$(i): NEXT i');
    P.add('LET mn=' + money + ': LET ps=0: LET tn=1: LET tk=0: LET nv=1');
    P.add('LET d(1)=a(1): LET e(1)=b(1): LET f(1)=2');
    P.add('PAPER 4: CLS');
    /* sínpálya a városok között (Manhattan-útvonal) */
    P.add('FOR i=1 TO 6');
    P.add('LET j=i+1: IF j>6 THEN LET j=1');
    P.add('LET sx=SGN(a(j)-a(i)): IF sx=0 THEN LET sx=1');
    P.add('FOR x=a(i) TO a(j) STEP sx: PRINT AT b(i),x; INK 0; PAPER 4; ".": NEXT x');
    P.add('LET sy=SGN(b(j)-b(i)): IF sy=0 THEN LET sy=1');
    P.add('FOR y=b(i) TO b(j) STEP sy: PRINT AT y,a(j); INK 0; PAPER 4; ".": NEXT y');
    P.add('NEXT i');
    P.add('FOR i=1 TO 6');
    P.add('PRINT AT b(i)-1,a(i)-2; INK 0; PAPER 4; n$(i)');
    P.add('PRINT AT b(i),a(i); INK 2; PAPER 4; CHR$ ' + codes.flag);
    P.add('NEXT i');
    P.add('GO SUB {hud}');
    P.add('PRINT AT e(1),d(1); INK 6; PAPER 4; CHR$ ' + codes.car);
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF (k$="b" OR k$="B") AND mn>=' + cost + ' AND nv<3 THEN GO SUB {buy}');
    P.add('IF k$="b" OR k$="B" THEN IF mn<' + cost + ' OR nv>=3 THEN BEEP .2,0');
    P.add('FOR v=1 TO nv: GO SUB {moveveh}: NEXT v');
    P.add('IF mn>=' + goal + ' THEN GO TO {win}');
    P.add('LET tk=tk+1: IF tk<30 THEN GO TO {pause}');
    P.add('LET tk=0: LET tn=tn+1: LET mn=mn-nv*5: GO SUB {hud}');
    P.add('IF tn>' + months + ' OR mn<0 THEN GO TO {lose}');
    P.label('pause');
    P.add('PAUSE ' + Math.max(1, 8 - p.speed) + ': GO TO {loop}');
    P.label('buy');
    P.add('LET mn=mn-' + cost + ': LET nv=nv+1');
    P.add('LET d(nv)=a(1): LET e(nv)=b(1): LET f(nv)=2');
    P.add('BEEP .12,19: BEEP .12,24: GO SUB {hud}: RETURN');
    P.label('moveveh');
    P.add('LET ox=d(v): LET oy=e(v): LET s$=".": LET ic=0');
    P.add('FOR i=1 TO 6');
    P.add('IF a(i)=ox AND b(i)=oy THEN LET s$=CHR$ ' + codes.flag +
      ': LET ic=2');
    P.add('NEXT i');
    P.add('PRINT AT oy,ox; INK ic; PAPER 4; s$');
    P.add('LET tx=a(f(v)): LET ty=b(f(v))');
    P.add('IF d(v)<>tx THEN LET d(v)=d(v)+SGN(tx-d(v)): GO TO {vehdraw}');
    P.add('IF e(v)<>ty THEN LET e(v)=e(v)+SGN(ty-e(v))');
    P.label('vehdraw');
    P.add('PRINT AT e(v),d(v); INK 6; PAPER 4; CHR$ ' + codes.car);
    P.add('IF d(v)=tx AND e(v)=ty THEN GO SUB {serve}');
    P.add('RETURN');
    P.label('serve');
    P.add('LET tg=f(v)');
    P.add('LET fr=g(tg)+INT(RND*g(tg))+10');
    P.add('LET ps=ps+INT(g(tg)/5)+INT(RND*10)');
    P.add('LET mn=mn+fr: LET g(tg)=g(tg)+5+INT(RND*15)');
    P.add('LET f(v)=tg+1: IF f(v)>6 THEN LET f(v)=1');
    P.add('PRINT AT 21,2; INK 7; PAPER 0; "ALLOMAS: ";n$(tg);" +";fr;"   "');
    P.add('BEEP .08,19: GO SUB {hud}: RETURN');
    P.label('hud');
    P.add('PRINT AT 0,0; INK 6; PAPER 0; "PENZ:";mn;" CEL:' + goal +
      ' UTAS:";ps;"   "');
    P.add('PRINT AT 1,0; INK 7; PAPER 0; "VONAT:";nv;" HO:";tn;"/' +
      months + ' B=UJ:";' + cost + ';"   "');
    P.add('RETURN');
    endScreen(P, 'VASUT MAGNAT LETTEL!', 'ELFOGYOTT A PENZ VAGY AZ IDO');
    udgData(P, ['flag', 'car']);
    towns.forEach(function (t, i) {
      P.add('DATA ' + t[0] + ',' + t[1] + ',' + sizes[i] + ',"' + names[i] + '"');
    });
    return finish('openttd', p, P);
  }

  /* ---------------- A4. settlers: telepes-építő ---------------- */
  function tplSettlers(p0) {
    var p = params(p0, 'TELEPESEK');
    var goal = clampInt(p.raw.goal, 8, 3, 30);
    var rounds = clampInt(p.raw.rounds, 25, 5, 99);
    var wood = clampInt(p.raw.wood, 20, 0, 99);
    var P = new Prog();
    var codes = header(P, p, ['hero'], [
      'QAOP = KURZOR, 1/2/3 = EPIT',
      '1 FAVAGO 2 BANYA 3 FARM',
      'SPACE = UJ KOR. CEL: ' + goal + ' EPULET'
    ]);
    P.add('DIM a(12,20): DIM d(4): DIM e(4)');
    P.add('FOR r=1 TO 12');
    P.add('FOR c=1 TO 20');
    P.add('LET a(r,c)=0');
    P.add('IF RND<.12 THEN LET a(r,c)=4');
    P.add('IF RND<.06 THEN LET a(r,c)=5');
    P.add('NEXT c');
    P.add('NEXT r');
    P.add('LET a(6,10)=0: LET a(6,11)=0: LET a(7,10)=0');
    P.add('FOR w=1 TO 4: LET d(w)=INT(RND*20): LET e(w)=INT(RND*12): NEXT w');
    P.add('LET wd=' + wood + ': LET st=10: LET fd=10: LET nb=0');
    P.add('LET pop=4: LET mr=3: LET tn=1: LET cx=9: LET cy=5');
    P.add('LET wn=0: LET ls=0: LET tk=0: LET m$="EPITS EPULETEKET!"');
    P.add('PAPER 4: CLS');
    P.add('FOR y=0 TO 11');
    P.add('FOR x=0 TO 19: LET gx=x: LET gy=y: GO SUB {cell}: NEXT x');
    P.add('NEXT y');
    P.add('GO SUB {workers}: GO SUB {hud}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET ox=cx: LET oy=cy');
    P.add('IF (k$="o" OR k$="O") AND cx>0 THEN LET cx=cx-1');
    P.add('IF (k$="p" OR k$="P") AND cx<19 THEN LET cx=cx+1');
    P.add('IF (k$="q" OR k$="Q") AND cy>0 THEN LET cy=cy-1');
    P.add('IF (k$="a" OR k$="A") AND cy<11 THEN LET cy=cy+1');
    P.add('IF cx<>ox OR cy<>oy THEN GO SUB {curdraw}');
    P.add('LET bt=0');
    P.add('IF k$="1" THEN LET bt=1');
    P.add('IF k$="2" THEN LET bt=2');
    P.add('IF k$="3" THEN LET bt=3');
    P.add('IF bt>0 THEN GO SUB {build}');
    P.add('IF k$=" " THEN GO SUB {round}');
    P.add('IF wn=1 THEN GO TO {win}');
    P.add('IF ls=1 THEN GO TO {lose}');
    P.add('LET tk=tk+1: IF tk>=15 THEN LET tk=0: GO SUB {workmove}');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('curdraw');
    P.add('LET gx=ox: LET gy=oy: GO SUB {cell}');
    P.add('LET gx=cx: LET gy=cy: GO SUB {cell}: BEEP .02,20: RETURN');
    P.label('build');
    P.add('IF a(cy+1,cx+1)<>0 THEN LET m$="NEM EPITHETSZ IDE!": BEEP .2,0: GO SUB {hud}: RETURN');
    P.add('LET cw=5: LET cs=3: IF bt=3 THEN LET cw=4: LET cs=0');
    P.add('IF wd<cw OR st<cs THEN LET m$="NINCS ELEG NYERSANYAG!": BEEP .2,0: GO SUB {hud}: RETURN');
    P.add('LET wd=wd-cw: LET st=st-cs: LET a(cy+1,cx+1)=bt');
    P.add('LET nb=nb+1: LET pop=4+nb*2: LET m$="EPULET KESZ!"');
    P.add('BEEP .1,16: BEEP .15,21');
    P.add('LET gx=cx: LET gy=cy: GO SUB {cell}: GO SUB {hud}');
    P.add('IF nb>=' + goal + ' THEN LET wn=1');
    P.add('RETURN');
    P.label('round');
    P.add('LET nf=0: LET nk=0: LET ne=0');
    P.add('FOR r=1 TO 12');
    P.add('FOR c=1 TO 20');
    P.add('IF a(r,c)=1 THEN LET nf=nf+1');
    P.add('IF a(r,c)=2 THEN LET nk=nk+1');
    P.add('IF a(r,c)=3 THEN LET ne=ne+1');
    P.add('NEXT c');
    P.add('NEXT r');
    P.add('LET wd=wd+nf*4: LET st=st+nk*3: LET fd=fd+ne*5');
    P.add('LET fd=fd-(2+INT(pop/3)): LET m$="UJ KOR: TERMELES KESZ"');
    P.add('IF fd<0 THEN LET fd=0: LET mr=mr-1: LET m$="EHEZES! KEDV CSOKKEN"');
    P.add('LET tn=tn+1: GO SUB {workmove}: BEEP .1,12: GO SUB {hud}');
    P.add('IF mr<=0 THEN LET ls=1');
    P.add('IF tn>' + rounds + ' AND nb<' + goal + ' THEN LET ls=1');
    P.add('RETURN');
    P.label('workmove');
    P.add('FOR w=1 TO 4');
    P.add('LET gx=d(w): LET gy=e(w): GO SUB {cell}');
    P.add('LET d(w)=d(w)+INT(RND*3)-1: LET e(w)=e(w)+INT(RND*3)-1');
    P.add('IF d(w)<0 THEN LET d(w)=0');
    P.add('IF d(w)>19 THEN LET d(w)=19');
    P.add('IF e(w)<0 THEN LET e(w)=0');
    P.add('IF e(w)>11 THEN LET e(w)=11');
    P.add('NEXT w');
    P.add('GO SUB {workers}: RETURN');
    P.label('workers');
    P.add('FOR w=1 TO 4: PRINT AT e(w)+3,d(w)+6; INK 6; PAPER 4; CHR$ ' +
      codes.hero + ': NEXT w');
    P.add('RETURN');
    P.label('cell');
    P.add('LET v=a(gy+1,gx+1): LET s$=".": LET ic=0');
    P.add('IF v=1 THEN LET s$="F": LET ic=6');
    P.add('IF v=2 THEN LET s$="K": LET ic=7');
    P.add('IF v=3 THEN LET s$="E": LET ic=2');
    P.add('IF v=4 THEN LET s$="*": LET ic=0');
    P.add('IF v=5 THEN LET s$="#": LET ic=7');
    P.add('LET fl=0: IF gx=cx AND gy=cy THEN LET fl=1');
    P.add('PRINT AT gy+3,gx+6; INK ic; PAPER 4; FLASH fl; s$: RETURN');
    P.label('hud');
    P.add('PRINT AT 0,0; INK 6; PAPER 0; "FA:";wd;" KO:";st;" ETEL:";fd;" LAKO:";pop;"   "');
    P.add('PRINT AT 1,0; INK 7; PAPER 0; "EPULET:";nb;"/' + goal +
      ' KOR:";tn;"/' + rounds + ' KEDV:";mr;"   "');
    P.add('PRINT AT 16,2; INK 7; PAPER 0; "1=FAVAGO 2=BANYA 3=FARM"');
    P.add('PRINT AT 17,2; INK 7; PAPER 0; "SPACE=UJ KOR  QAOP=KURZOR"');
    P.add('PRINT AT 18,2; INK 6; PAPER 0; m$;"        "');
    P.add('RETURN');
    endScreen(P, 'VIRAGZO TELEPULES!', 'A TELEPESEK ELMENTEK');
    udgData(P, ['hero']);
    return finish('settlers', p, P);
  }

  /* ---------------- A5. rpg: felülnézetes szerepjáték ---------------- */
  function tplRpg(p0) {
    var p = params(p0, 'KINCSES BARLANG');
    var nm = clampInt(p.raw.monsters, 3 + p.difficulty, 1, 12);
    var hp0 = clampInt(p.raw.hp, 20, 5, 99);
    var wall = col(p.raw.wall, 1);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'ghost', 'star'], [
      'QAOP = MOZGAS, SPACE = TAMADAS',
      'HARCOLJ, GYUJTS ARANYAT,',
      'ERD EL A CSILLAG KINCSET!'
    ]);
    P.add('DIM a(14,24): DIM d(' + nm + '): DIM e(' + nm + '): DIM f(' + nm + ')');
    P.add('FOR r=1 TO 14');
    P.add('FOR c=1 TO 24');
    P.add('LET a(r,c)=0');
    P.add('IF r=1 OR r=14 OR c=1 OR c=24 THEN LET a(r,c)=1');
    P.add('IF r>1 AND r<14 AND c>1 AND c<24 AND RND<.12 THEN LET a(r,c)=1');
    P.add('NEXT c');
    P.add('NEXT r');
    /* járható folyosó a kincshez */
    P.add('FOR c=1 TO 24: LET a(2,c)=0: NEXT c');
    P.add('FOR r=1 TO 14: LET a(r,23)=0: NEXT r');
    P.add('LET a(6,6)=2: LET a(9,13)=2: LET a(5,19)=2');
    P.add('FOR i=1 TO ' + nm);
    P.add('LET d(i)=5+INT(RND*18): LET e(i)=2+INT(RND*11)');
    P.add('LET f(i)=' + (6 + p.difficulty * 2) + ': LET a(e(i)+1,d(i)+1)=0');
    P.add('NEXT i');
    P.add('LET px=1: LET py=1: LET fx=1: LET fy=0');
    P.add('LET hp=' + hp0 + ': LET hm=' + hp0 + ': LET ak=3');
    P.add('LET xp=0: LET lv=1: LET gd=0: LET tk=0');
    P.add('LET m$="KERESD A KINCSET KELETEN!"');
    P.add('CLS');
    P.add('FOR y=0 TO 13');
    P.add('FOR x=0 TO 23: LET gx=x: LET gy=y: GO SUB {cell}: NEXT x');
    P.add('NEXT y');
    P.add('GO SUB {hud}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET nx=px: LET ny=py');
    P.add('IF k$="o" OR k$="O" THEN LET nx=px-1: LET fx=-1: LET fy=0');
    P.add('IF k$="p" OR k$="P" THEN LET nx=px+1: LET fx=1: LET fy=0');
    P.add('IF k$="q" OR k$="Q" THEN LET ny=py-1: LET fx=0: LET fy=-1');
    P.add('IF k$="a" OR k$="A" THEN LET ny=py+1: LET fx=0: LET fy=1');
    P.add('IF k$=" " THEN GO SUB {attack}');
    P.add('IF nx<>px OR ny<>py THEN GO SUB {move}');
    P.add('IF px=22 AND py=12 THEN LET gd=gd+100: GO TO {win}');
    P.add('LET tk=tk+1: IF tk<' + Math.max(2, 9 - p.difficulty) +
      ' THEN GO TO {pause}');
    P.add('LET tk=0');
    P.add('FOR i=1 TO ' + nm);
    P.add('IF f(i)>0 THEN GO SUB {monmove}');
    P.add('NEXT i');
    P.add('IF hp<=0 THEN GO TO {lose}');
    P.label('pause');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('move');
    P.add('IF a(ny+1,nx+1)=1 THEN BEEP .08,0: RETURN');
    P.add('LET ox=px: LET oy=py: LET px=nx: LET py=ny');
    P.add('LET gx=ox: LET gy=oy: GO SUB {cell}');
    P.add('LET gx=px: LET gy=py: GO SUB {cell}: BEEP .02,18');
    P.add('IF a(py+1,px+1)=2 THEN LET a(py+1,px+1)=0: LET hp=hp+8: LET m$="VARAZSITAL! +8 HP": BEEP .12,24');
    P.add('IF hp>hm THEN LET hp=hm');
    P.add('GO SUB {hud}: RETURN');
    P.label('attack');
    P.add('LET tx=px+fx: LET ty=py+fy: BEEP .05,28');
    P.add('FOR i=1 TO ' + nm);
    P.add('IF f(i)>0 AND d(i)=tx AND e(i)=ty THEN GO SUB {hitmon}');
    P.add('NEXT i');
    P.add('RETURN');
    P.label('hitmon');
    P.add('LET dm=ak+INT(RND*4): LET f(i)=f(i)-dm');
    P.add('LET m$="TALALAT! SEBZES A SZORNYEN"');
    P.add('BEEP .1,8');
    P.add('IF f(i)<=0 THEN LET xp=xp+10: LET gd=gd+15: LET m$="SZORNY LEGYOZVE! +15 ARANY": BEEP .12,19: BEEP .2,24');
    P.add('LET gx=d(i): LET gy=e(i): GO SUB {cell}');
    P.add('IF xp>=lv*30 THEN LET lv=lv+1: LET ak=ak+1: LET hp=hm: LET m$="SZINTLEPES! EROSEBB LETTEL"');
    P.add('GO SUB {hud}: RETURN');
    P.label('monmove');
    P.add('IF ABS(d(i)-px)+ABS(e(i)-py)=1 THEN LET hp=hp-(1+INT(RND*' +
      (2 + p.difficulty) + ')): LET m$="A SZORNY TAMAD!": BEEP .15,4: GO SUB {hud}: RETURN');
    P.add('LET ox=d(i): LET oy=e(i): LET nx=ox+SGN(px-ox): LET ny=oy');
    P.add('IF px=ox OR RND<.5 THEN LET nx=ox: LET ny=oy+SGN(py-oy)');
    P.add('LET bl=0');
    P.add('IF a(ny+1,nx+1)=1 THEN LET bl=1');
    P.add('IF nx=px AND ny=py THEN LET bl=1');
    P.add('FOR z=1 TO ' + nm);
    P.add('IF z<>i AND f(z)>0 AND d(z)=nx AND e(z)=ny THEN LET bl=1');
    P.add('NEXT z');
    P.add('IF bl=0 THEN LET d(i)=nx: LET e(i)=ny: LET gx=ox: LET gy=oy: GO SUB {cell}: LET gx=d(i): LET gy=e(i): GO SUB {cell}');
    P.add('RETURN');
    P.label('cell');
    P.add('LET v=a(gy+1,gx+1): LET s$=".": LET ic=4');
    P.add('IF v=1 THEN LET s$=CHR$ 143: LET ic=' + wall);
    P.add('IF v=2 THEN LET s$="!": LET ic=3');
    P.add('IF gx=22 AND gy=12 THEN LET s$=CHR$ ' + codes.star + ': LET ic=6');
    P.add('FOR z=1 TO ' + nm);
    P.add('IF f(z)>0 AND d(z)=gx AND e(z)=gy THEN LET s$=CHR$ ' +
      codes.ghost + ': LET ic=2');
    P.add('NEXT z');
    P.add('IF gx=px AND gy=py THEN LET s$=CHR$ ' + codes.hero + ': LET ic=6');
    P.add('PRINT AT gy+3,gx+4; INK ic; PAPER ' + p.paper + '; s$: RETURN');
    P.label('hud');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "HP:";hp;"/";hm;" SZINT:";lv;" XP:";xp;"   "');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "ARANY:";gd;" TAMADAS:";ak;"   "');
    P.add('PRINT AT 18,2; INK 7; PAPER 0; "QAOP MOZGAS  SPACE TAMADAS"');
    P.add('PRINT AT 20,2; INK 6; PAPER 0; m$;"        "');
    P.add('RETURN');
    endScreen(P, 'MEGVAN A Kincs ES AZ ARANY!'.toUpperCase(), 'A SZORNYEK LEGYOZTEK');
    udgData(P, ['hero', 'ghost', 'star']);
    return finish('rpg', p, P);
  }

  /* ---------------- A6. strategia: körökre osztott csata ---------------- */
  function tplStrategia(p0) {
    var p = params(p0, 'CSATAMEZO');
    var nu = clampInt(p.raw.units, 4, 3, 6);
    var ehp = clampInt(p.raw.enemyHp, 8 + p.difficulty * 2, 4, 40);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'ghost'], [
      'QAOP = KURZOR, SPACE = VALASZT',
      'MOZGAS 3 MEZO, TAMADAS SZOMSZED',
      'E = KOR VEGE. GYOZD LE OKET!'
    ]);
    P.add('DIM a(' + nu + '): DIM b(' + nu + '): DIM c(' + nu +
      '): DIM h(' + nu + ')');
    P.add('DIM d(' + nu + '): DIM e(' + nu + '): DIM f(' + nu +
      '): DIM g(10,16)');
    P.add('FOR r=1 TO 10');
    P.add('FOR q=1 TO 16');
    P.add('LET g(r,q)=0: IF RND<.1 THEN LET g(r,q)=1');
    P.add('NEXT q');
    P.add('NEXT r');
    for (var i = 0; i < nu; i++) {
      var yy = Math.round(i * 8 / (nu - 1)) + 1;
      P.add('LET a(' + (i + 1) + ')=1: LET b(' + (i + 1) + ')=' + yy +
        ': LET c(' + (i + 1) + ')=12: LET g(' + (yy + 1) + ',2)=0');
      P.add('LET d(' + (i + 1) + ')=14: LET e(' + (i + 1) + ')=' + yy +
        ': LET f(' + (i + 1) + ')=' + ehp + ': LET g(' + (yy + 1) + ',15)=0');
    }
    P.add('LET cx=1: LET cy=1: LET sel=0: LET tn=1');
    P.add('LET wn=0: LET ls=0: LET et=0: LET m$="VALASSZ EGYSEGET!"');
    P.add('CLS: GO SUB {board}: GO SUB {info}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET ox=cx: LET oy=cy');
    P.add('IF (k$="o" OR k$="O") AND cx>0 THEN LET cx=cx-1');
    P.add('IF (k$="p" OR k$="P") AND cx<15 THEN LET cx=cx+1');
    P.add('IF (k$="q" OR k$="Q") AND cy>0 THEN LET cy=cy-1');
    P.add('IF (k$="a" OR k$="A") AND cy<9 THEN LET cy=cy+1');
    P.add('IF cx<>ox OR cy<>oy THEN LET gx=ox: LET gy=oy: GO SUB {cell}: LET gx=cx: LET gy=cy: GO SUB {cell}: BEEP .02,20');
    P.add('IF k$=" " THEN GO SUB {act}');
    P.add('IF k$="e" OR k$="E" THEN LET et=1');
    P.add('IF wn=1 THEN GO TO {win}');
    P.add('IF et=1 THEN LET et=0: GO SUB {eneturn}');
    P.add('IF ls=1 THEN GO TO {lose}');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('act');
    P.add('IF sel>0 THEN GO TO {act2}');
    P.add('FOR z=1 TO ' + nu);
    P.add('IF sel=0 AND c(z)>0 AND a(z)=cx AND b(z)=cy AND h(z)=0 THEN LET sel=z');
    P.add('NEXT z');
    P.add('IF sel>0 THEN LET m$="EGYSEG KIVALASZTVA": BEEP .06,21: LET gx=cx: LET gy=cy: GO SUB {cell}: GO SUB {info}: RETURN');
    P.add('LET m$="NINCS MOZGATHATO EGYSEG": BEEP .2,0: GO SUB {info}: RETURN');
    P.label('act2');
    P.add('LET ei=0');
    P.add('FOR z=1 TO ' + nu);
    P.add('IF f(z)>0 AND d(z)=cx AND e(z)=cy THEN LET ei=z');
    P.add('NEXT z');
    P.add('IF ei=0 THEN GO TO {actmove}');
    P.add('IF ABS(a(sel)-cx)+ABS(b(sel)-cy)>1 THEN LET m$="TUL MESSZE A TAMADASHOZ": BEEP .2,0: GO SUB {info}: RETURN');
    P.add('LET dm=3+INT(RND*4): LET f(ei)=f(ei)-dm: LET h(sel)=1: LET sel=0');
    P.add('LET m$="TAMADAS! AZ ELLENSEG SERULT": BEEP .12,8');
    P.add('LET lf=0: FOR z=1 TO ' + nu + ': LET lf=lf+(f(z)>0): NEXT z');
    P.add('IF lf=0 THEN LET wn=1');
    P.add('GO SUB {board}: GO SUB {info}: GO SUB {allacted}: RETURN');
    P.label('actmove');
    P.add('LET bl=0');
    P.add('IF g(cy+1,cx+1)=1 THEN LET bl=1');
    P.add('FOR z=1 TO ' + nu);
    P.add('IF c(z)>0 AND a(z)=cx AND b(z)=cy THEN LET bl=1');
    P.add('IF f(z)>0 AND d(z)=cx AND e(z)=cy THEN LET bl=1');
    P.add('NEXT z');
    P.add('IF ABS(a(sel)-cx)+ABS(b(sel)-cy)>3 OR ABS(a(sel)-cx)+ABS(b(sel)-cy)=0 THEN LET bl=1');
    P.add('IF bl=1 THEN LET m$="ODA NEM LEPHETSZ": BEEP .2,0: GO SUB {info}: RETURN');
    P.add('LET a(sel)=cx: LET b(sel)=cy: LET h(sel)=1: LET sel=0');
    P.add('LET m$="EGYSEG MOZGOTT": BEEP .06,16');
    P.add('GO SUB {board}: GO SUB {info}: GO SUB {allacted}: RETURN');
    P.label('allacted');
    P.add('LET ac=1');
    P.add('FOR z=1 TO ' + nu);
    P.add('IF c(z)>0 AND h(z)=0 THEN LET ac=0');
    P.add('NEXT z');
    P.add('IF ac=1 THEN LET et=1');
    P.add('RETURN');
    P.label('eneturn');
    P.add('LET m$="ELLENSEG LEP...": GO SUB {info}');
    P.add('FOR z=1 TO ' + nu);
    P.add('IF f(z)>0 THEN GO SUB {enemove}');
    P.add('NEXT z');
    P.add('FOR z=1 TO ' + nu + ': LET h(z)=0: NEXT z');
    P.add('LET tn=tn+1: LET sel=0');
    P.add('LET lf=0: FOR z=1 TO ' + nu + ': LET lf=lf+(c(z)>0): NEXT z');
    P.add('IF lf=0 THEN LET ls=1');
    P.add('LET m$="A TE KOROD": GO SUB {board}: GO SUB {info}: RETURN');
    P.label('enemove');
    P.add('LET ti=0: LET bd=99');
    P.add('FOR w=1 TO ' + nu);
    P.add('IF c(w)>0 THEN LET dd=ABS(a(w)-d(z))+ABS(b(w)-e(z)): IF dd<bd THEN LET bd=dd: LET ti=w');
    P.add('NEXT w');
    P.add('IF ti=0 THEN RETURN');
    P.add('FOR s=1 TO 2');
    P.add('IF ABS(a(ti)-d(z))+ABS(b(ti)-e(z))>1 THEN GO SUB {enestep}');
    P.add('NEXT s');
    P.add('IF ABS(a(ti)-d(z))+ABS(b(ti)-e(z))=1 THEN LET dm=2+INT(RND*' +
      (2 + p.difficulty) + '): LET c(ti)=c(ti)-dm: BEEP .15,4');
    P.add('GO SUB {board}: PAUSE 25: RETURN');
    P.label('enestep');
    P.add('LET nx=d(z)+SGN(a(ti)-d(z)): LET ny=e(z)');
    P.add('IF a(ti)=d(z) THEN LET nx=d(z): LET ny=e(z)+SGN(b(ti)-e(z))');
    P.add('LET bl=0');
    P.add('IF g(ny+1,nx+1)=1 THEN LET bl=1');
    P.add('FOR w=1 TO ' + nu);
    P.add('IF c(w)>0 AND a(w)=nx AND b(w)=ny THEN LET bl=1');
    P.add('IF w<>z AND f(w)>0 AND d(w)=nx AND e(w)=ny THEN LET bl=1');
    P.add('NEXT w');
    P.add('IF bl=0 THEN LET d(z)=nx: LET e(z)=ny');
    P.add('RETURN');
    P.label('board');
    P.add('FOR y=0 TO 9');
    P.add('FOR x=0 TO 15: LET gx=x: LET gy=y: GO SUB {cell}: NEXT x');
    P.add('NEXT y');
    P.add('RETURN');
    P.label('cell');
    P.add('LET pc=1: IF (gx+gy)-2*INT((gx+gy)/2)=0 THEN LET pc=5');
    P.add('LET s$=".": LET ic=7: LET iv=0');
    P.add('IF g(gy+1,gx+1)=1 THEN LET s$="#": LET ic=0');
    P.add('FOR q=1 TO ' + nu);
    P.add('IF c(q)>0 AND a(q)=gx AND b(q)=gy THEN LET s$=CHR$ ' +
      codes.hero + ': LET ic=6: IF h(q)=1 THEN LET ic=4');
    P.add('IF q=sel AND a(q)=gx AND b(q)=gy THEN LET iv=1');
    P.add('IF f(q)>0 AND d(q)=gx AND e(q)=gy THEN LET s$=CHR$ ' +
      codes.ghost + ': LET ic=2');
    P.add('NEXT q');
    P.add('LET fl=0: IF gx=cx AND gy=cy THEN LET fl=1');
    P.add('PRINT AT gy+3,gx*2; PAPER pc; INK ic; FLASH fl; INVERSE iv; s$;" ": RETURN');
    P.label('info');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "KOR:";tn;" VALASZT:";sel;" E=KOR VEGE   "');
    P.add('PRINT AT 14,2; INK 7; PAPER 0; "QAOP KURZOR SPACE VALASZT/LEP"');
    P.add('PRINT AT 16,2; INK 6; PAPER 0; m$;"        "');
    P.add('RETURN');
    endScreen(P, 'GYOZELEM A CSATAMEZON!', 'MINDEN EGYSEGED ELESETT');
    udgData(P, ['hero', 'ghost']);
    return finish('strategia', p, P);
  }

  /* ---------------- A7. varosepito: városépítő ---------------- */
  function tplVaros(p0) {
    var p = params(p0, 'VAROSEpITO'.toUpperCase());
    var goal = clampInt(p.raw.goal, 200, 50, 2000);
    var money = clampInt(p.raw.money, 300, 50, 2000);
    var months = clampInt(p.raw.months, 24, 6, 99);
    var tax = clampInt(p.raw.tax, 2, 1, 9);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'QAOP = KURZOR, 1/2/3 = EPIT',
      '1 HAZ 2 UT 3 PARK, X = BONT',
      'SPACE = UJ HO. CEL: ' + goal + ' LAKO'
    ]);
    P.add('DIM a(12,20)');
    P.add('LET mn=' + money + ': LET pop=0: LET inc=0: LET tn=1');
    P.add('LET cx=9: LET cy=5: LET wn=0: LET ls=0');
    P.add('LET m$="EPITS HAZAKAT UT MENTEN!"');
    P.add('PAPER 4: CLS');
    P.add('FOR y=0 TO 11');
    P.add('FOR x=0 TO 19: LET gx=x: LET gy=y: GO SUB {cell}: NEXT x');
    P.add('NEXT y');
    P.add('GO SUB {calc}: GO SUB {hud}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET ox=cx: LET oy=cy');
    P.add('IF (k$="o" OR k$="O") AND cx>0 THEN LET cx=cx-1');
    P.add('IF (k$="p" OR k$="P") AND cx<19 THEN LET cx=cx+1');
    P.add('IF (k$="q" OR k$="Q") AND cy>0 THEN LET cy=cy-1');
    P.add('IF (k$="a" OR k$="A") AND cy<11 THEN LET cy=cy+1');
    P.add('IF cx<>ox OR cy<>oy THEN LET gx=ox: LET gy=oy: GO SUB {cell}: LET gx=cx: LET gy=cy: GO SUB {cell}: BEEP .02,20');
    P.add('LET bt=0');
    P.add('IF k$="1" THEN LET bt=1');
    P.add('IF k$="2" THEN LET bt=2');
    P.add('IF k$="3" THEN LET bt=3');
    P.add('IF k$="x" OR k$="X" THEN LET bt=9');
    P.add('IF bt>0 THEN GO SUB {build}');
    P.add('IF k$=" " THEN GO SUB {month}');
    P.add('IF wn=1 THEN GO TO {win}');
    P.add('IF ls=1 THEN GO TO {lose}');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('build');
    P.add('IF bt=9 AND a(cy+1,cx+1)<>0 THEN LET a(cy+1,cx+1)=0: LET mn=mn+5: LET m$="BONTVA, +5 PENZ": BEEP .08,10: GO TO {built}');
    P.add('IF bt=9 THEN LET m$="ITT NINCS MIT BONTANI": BEEP .2,0: GO SUB {hud}: RETURN');
    P.add('IF a(cy+1,cx+1)<>0 THEN LET m$="A MEZO FOGLALT!": BEEP .2,0: GO SUB {hud}: RETURN');
    P.add('LET cs=50: IF bt=2 THEN LET cs=10');
    P.add('IF bt=3 THEN LET cs=30');
    P.add('IF mn<cs THEN LET m$="NINCS ELEG PENZ!": BEEP .2,0: GO SUB {hud}: RETURN');
    P.add('LET mn=mn-cs: LET a(cy+1,cx+1)=bt: LET m$="EPITKEZES KESZ!"');
    P.add('BEEP .1,16: BEEP .15,21');
    P.label('built');
    P.add('LET gx=cx: LET gy=cy: GO SUB {cell}');
    P.add('GO SUB {calc}: GO SUB {hud}');
    P.add('IF pop>=' + goal + ' THEN LET wn=1');
    P.add('RETURN');
    P.label('month');
    P.add('GO SUB {calc}: LET mn=mn+inc: LET tn=tn+1');
    P.add('LET m$="UJ HONAP, ADOBEVETEL KESZ"');
    P.add('LET ev=RND');
    P.add('IF ev<.12 THEN LET mn=mn+60: LET m$="ALLAMI TAMOGATAS +60"');
    P.add('IF ev>.9 THEN LET mn=mn-40: LET m$="JAVITASOK -40 PENZ"');
    P.add('BEEP .1,12: GO SUB {calc}: GO SUB {hud}');
    P.add('IF pop>=' + goal + ' THEN LET wn=1');
    P.add('IF mn<0 OR tn>' + months + ' THEN LET ls=1');
    P.add('RETURN');
    P.label('calc');
    P.add('LET pop=0: LET up=0');
    P.add('FOR r=1 TO 12');
    P.add('FOR c=1 TO 20');
    P.add('IF a(r,c)=2 THEN LET up=up+1');
    P.add('IF a(r,c)=3 THEN LET up=up+2');
    P.add('IF a(r,c)=1 THEN GO SUB {housepop}');
    P.add('NEXT c');
    P.add('NEXT r');
    P.add('LET inc=INT(pop*' + tax + '/10)-up: RETURN');
    P.label('housepop');
    P.add('LET ad=0');
    P.add('IF c>1 THEN IF a(r,c-1)=2 OR a(r,c-1)=3 THEN LET ad=1');
    P.add('IF c<20 THEN IF a(r,c+1)=2 OR a(r,c+1)=3 THEN LET ad=1');
    P.add('IF r>1 THEN IF a(r-1,c)=2 OR a(r-1,c)=3 THEN LET ad=1');
    P.add('IF r<12 THEN IF a(r+1,c)=2 OR a(r+1,c)=3 THEN LET ad=1');
    P.add('LET pop=pop+6+ad*8: RETURN');
    P.label('cell');
    P.add('LET v=a(gy+1,gx+1): LET s$=".": LET ic=0');
    P.add('IF v=1 THEN LET s$="H": LET ic=6');
    P.add('IF v=2 THEN LET s$="=": LET ic=7');
    P.add('IF v=3 THEN LET s$=CHR$ ' + codes.star + ': LET ic=2');
    P.add('LET fl=0: IF gx=cx AND gy=cy THEN LET fl=1');
    P.add('PRINT AT gy+3,gx+6; INK ic; PAPER 4; FLASH fl; s$: RETURN');
    P.label('hud');
    P.add('PRINT AT 0,0; INK 6; PAPER 0; "PENZ:";mn;" LAKO:";pop;"/' +
      goal + '   "');
    P.add('PRINT AT 1,0; INK 7; PAPER 0; "HO:";tn;"/' + months +
      ' BEVETEL:";inc;" ADO:' + tax + '   "');
    P.add('PRINT AT 16,2; INK 7; PAPER 0; "1=HAZ50 2=UT10 3=PARK30 X=BONT"');
    P.add('PRINT AT 17,2; INK 7; PAPER 0; "SPACE=UJ HO  QAOP=KURZOR"');
    P.add('PRINT AT 18,2; INK 6; PAPER 0; m$;"        "');
    P.add('RETURN');
    endScreen(P, 'NAGYVAROS LETT BELOLE!', 'CSODBE MENT A VAROS');
    udgData(P, ['star']);
    return finish('varosepito', p, P);
  }

  /* ---------------- A8. kereskedo: kereskedő szimulátor ---------------- */
  function tplKereskedo(p0) {
    var p = params(p0, 'KERESKEDO');
    var goal = clampInt(p.raw.goal, 1500, 300, 9999);
    var money = clampInt(p.raw.money, 500, 50, 5000);
    var days = clampInt(p.raw.days, 30, 5, 99);
    var cap = clampInt(p.raw.capacity, 20, 5, 99);
    var trv = clampInt(p.raw.travel, 20, 0, 200);
    var P = new Prog();
    header(P, p, ['star'], [
      'Q/A = ARU, O = VESZ, P = ELAD',
      'B/N = VESZ/ELAD 10 DARABOT',
      '1-5 = UTAZAS. CEL: ' + goal + ' VAGYON'
    ]);
    P.add('DIM a(5,4): DIM b(4): DIM q(4)');
    P.add('DIM c$(5,8): DIM d$(4,8)');
    P.add('FOR i=1 TO 4: READ b(i),d$(i): NEXT i');
    P.add('FOR i=1 TO 5: READ c$(i): NEXT i');
    P.add('LET mn=' + money + ': LET ct=1: LET sel=1: LET day=1');
    P.add('LET m$="OLCSON VESZ, DRAGAN ADJ EL!"');
    P.add('GO SUB {reroll}: GO SUB {calc}: GO SUB {draw}');
    P.label('loop');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {loop}');
    P.add('IF (k$="q" OR k$="Q") AND sel>1 THEN LET sel=sel-1: BEEP .02,18');
    P.add('IF (k$="a" OR k$="A") AND sel<4 THEN LET sel=sel+1: BEEP .02,18');
    P.add('LET am=0');
    P.add('IF k$="o" OR k$="O" THEN LET am=1: GO SUB {buy}');
    P.add('IF k$="b" OR k$="B" THEN LET am=10: GO SUB {buy}');
    P.add('IF k$="p" OR k$="P" THEN LET am=1: GO SUB {sell}');
    P.add('IF k$="n" OR k$="N" THEN LET am=10: GO SUB {sell}');
    P.add('IF k$>="1" AND k$<="5" THEN LET ds=VAL(k$): GO SUB {travel}');
    P.add('IF k$=" " THEN LET day=day+1: GO SUB {reroll}: LET m$="UJ NAP, ARAK VALTOZTAK": BEEP .08,12');
    P.add('GO SUB {calc}');
    P.add('IF wlth>=' + goal + ' THEN GO TO {win}');
    P.add('IF day>' + days + ' THEN GO TO {lose}');
    P.add('GO SUB {draw}: GO TO {loop}');
    P.label('buy');
    P.add('LET dn=0');
    P.add('FOR i=1 TO am');
    P.add('IF mn>=a(ct,sel) AND tot<' + cap +
      ' THEN LET mn=mn-a(ct,sel): LET q(sel)=q(sel)+1: LET tot=tot+1: LET dn=dn+1');
    P.add('NEXT i');
    P.add('IF dn>0 THEN LET m$="VETTEL ARUT": BEEP .08,21: RETURN');
    P.add('LET m$="NINCS PENZ VAGY HELY!": BEEP .2,0: RETURN');
    P.label('sell');
    P.add('LET dn=0');
    P.add('FOR i=1 TO am');
    P.add('IF q(sel)>0 THEN LET mn=mn+a(ct,sel): LET q(sel)=q(sel)-1: LET dn=dn+1');
    P.add('NEXT i');
    P.add('IF dn>0 THEN LET m$="ELADTAL ARUT": BEEP .08,24: RETURN');
    P.add('LET m$="NINCS ILYEN ARUD!": BEEP .2,0: RETURN');
    P.label('travel');
    P.add('IF ds=ct THEN LET m$="MAR ITT VAGY!": BEEP .2,0: RETURN');
    P.add('IF mn<' + trv + ' THEN LET m$="NINCS PENZ UTAZASRA!": BEEP .2,0: RETURN');
    P.add('LET mn=mn-' + trv + ': LET ct=ds: LET day=day+1');
    P.add('GO SUB {reroll}: LET m$="MEGERKEZTEL AZ UJ VAROSBA"');
    P.add('IF RND<.1 AND mn>20 THEN LET mn=mn-20: LET m$="UTON MEGLOPTAK! -20"');
    P.add('BEEP .1,14: BEEP .15,19: RETURN');
    P.label('reroll');
    P.add('FOR i=1 TO 5');
    P.add('FOR j=1 TO 4');
    P.add('LET a(i,j)=INT(b(j)*(.6+RND*.9))+1');
    P.add('NEXT j');
    P.add('NEXT i');
    P.add('RETURN');
    P.label('calc');
    P.add('LET tot=0: LET wlth=mn');
    P.add('FOR j=1 TO 4: LET tot=tot+q(j): LET wlth=wlth+q(j)*a(ct,j): NEXT j');
    P.add('RETURN');
    P.label('draw');
    P.add('PAPER ' + p.paper + ': CLS');
    P.add('PRINT AT 1,2; INK ' + p.accent + '; FLASH 1; c$(ct)');
    P.add('PRINT AT 3,2; INK ' + p.ink + '; "PENZ:";mn;" CEL:' + goal +
      ' NAP:";day;"/' + days + '"');
    P.add('PRINT AT 4,2; INK ' + p.ink + '; "RAKOMANY:";tot;"/' + cap +
      ' VAGYON:";wlth');
    P.add('PRINT AT 6,2; INK ' + p.accent + '; "ARU        AR    DB"');
    P.add('FOR j=1 TO 4');
    P.add('LET ic=' + p.ink + ': LET fl=0');
    P.add('IF j=sel THEN LET ic=6: LET fl=1');
    P.add('PRINT AT 6+j,2; INK ic; FLASH fl; d$(j);" ";a(ct,j);"   ";q(j);"  "');
    P.add('NEXT j');
    P.add('PRINT AT 12,2; INK ' + p.accent + '; "UTAZAS (' + trv + ' PENZ):"');
    P.add('FOR i=1 TO 5');
    P.add('PRINT AT 12+i,2; INK ' + p.ink + '; i;". ";c$(i);');
    P.add('IF i=ct THEN PRINT " <--"');
    P.add('NEXT i');
    P.add('PRINT AT 19,2; INK 7; PAPER 0; "Q/A VALASZT O=VESZ P=ELAD"');
    P.add('PRINT AT 20,2; INK 7; PAPER 0; "B/N X10  1-5 UTAZAS  SPACE=NAP"');
    P.add('PRINT AT 21,2; INK 6; PAPER 0; m$');
    P.add('RETURN');
    endScreen(P, 'GAZDAG KERESKEDO LETTEL!', 'LEJART AZ IDO, NEM ERTED EL');
    udgData(P, ['star']);
    P.add('DATA 10,"BUZA",15,"FA",40,"VAS",120,"ARANY"');
    P.add('DATA "BUDAPEST","DEBRECEN","SZEGED","MISKOLC","PECS"');
    return finish('kereskedo', p, P);
  }

  /* ---------------- A9. foci: büntetőrúgás ---------------- */
  function tplFoci(p0) {
    var p = params(p0, 'BUNTETO RUGAS');
    var shots = clampInt(p.raw.shots, 10, 3, 30);
    var need = clampInt(p.raw.need, 6, 1, shots);
    var kth = Math.max(1, 8 - p.speed - p.difficulty);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'ghost'], [
      'QAOP = CELZAS, SPACE = LOVES',
      'A KAPUS MOZOG, CSAPD BE!',
      need + ' GOL KELL ' + shots + ' LOVESBOL'
    ]);
    P.add('LET gl=0: LET sh=' + shots + ': LET ax=15: LET ay=6');
    P.add('LET kx=15: LET kd=1: LET tk=0: LET wn=0: LET ls=0');
    P.add('LET m$="CELOZZ ES LOJJ!"');
    P.add('GO SUB {scene}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET ox=ax: LET oy=ay');
    P.add('IF (k$="o" OR k$="O") AND ax>5 THEN LET ax=ax-1');
    P.add('IF (k$="p" OR k$="P") AND ax<26 THEN LET ax=ax+1');
    P.add('IF (k$="q" OR k$="Q") AND ay>3 THEN LET ay=ay-1');
    P.add('IF (k$="a" OR k$="A") AND ay<9 THEN LET ay=ay+1');
    P.add('IF ax<>ox OR ay<>oy THEN PRINT AT oy,ox; PAPER 4; " ": GO SUB {frame}: PRINT AT ay,ax; INK 6; PAPER 4; FLASH 1; "+": BEEP .02,20');
    P.add('IF k$=" " THEN GO SUB {shoot}');
    P.add('IF wn=1 THEN GO TO {win}');
    P.add('IF ls=1 THEN GO TO {lose}');
    P.add('LET tk=tk+1: IF tk<' + kth + ' THEN GO TO {pause}');
    P.add('LET tk=0: PRINT AT 8,kx; INK 5; PAPER 4; "."');
    P.add('LET kx=kx+kd');
    P.add('IF kx>=23 THEN LET kx=23: LET kd=-1');
    P.add('IF kx<=8 THEN LET kx=8: LET kd=1');
    P.add('PRINT AT 8,kx; INK 2; PAPER 4; CHR$ ' + codes.ghost);
    P.add('PRINT AT ay,ax; INK 6; PAPER 4; FLASH 1; "+"');
    P.label('pause');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('shoot');
    P.add('LET sh=sh-1');
    P.add('LET dv=INT(RND*16)+8');
    P.add('IF RND<' + (0.1 + p.difficulty * 0.1).toFixed(2) + ' THEN LET dv=ax');
    P.add('IF dv<8 THEN LET dv=8');
    P.add('IF dv>23 THEN LET dv=23');
    P.add('LET ox=15: LET oy=19');
    P.add('FOR r=19 TO ay STEP -1');
    P.add('PRINT AT oy,ox; PAPER 4; " "');
    P.add('LET bx=15+INT((ax-15)*(19-r)/(19-ay))');
    P.add('PRINT AT r,bx; INK 7; PAPER 4; "o"');
    P.add('PRINT AT 8,kx; INK 5; PAPER 4; "."');
    P.add('LET kx=kx+SGN(dv-kx)');
    P.add('PRINT AT 8,kx; INK 2; PAPER 4; CHR$ ' + codes.ghost);
    P.add('LET ox=bx: LET oy=r: BEEP .02,20+r: PAUSE 2');
    P.add('NEXT r');
    P.add('LET gol=0: LET m$="KIMARADT!"');
    P.add('IF ax>=7 AND ax<=24 AND ay>=4 AND ay<=8 THEN LET gol=1');
    P.add('IF gol=1 AND ABS(kx-ax)<=1 AND ay>=6 THEN LET gol=0: LET m$="A KAPUS VEDTE!"');
    P.add('IF ax=6 OR ax=25 OR ay=3 THEN LET m$="KAPUFA!"');
    P.add('IF gol=1 THEN LET gl=gl+1: LET m$="GOOOL!!!"');
    P.add('PRINT AT 11,10; INK 6; PAPER 0; FLASH 1; m$;"   "');
    P.add('IF gol=1 THEN BEEP .15,16: BEEP .15,21: BEEP .3,24');
    P.add('IF gol=0 THEN BEEP .3,4');
    P.add('PAUSE 70');
    P.add('IF gl>=' + need + ' THEN LET wn=1: RETURN');
    P.add('IF sh<=0 THEN LET ls=1: RETURN');
    P.add('LET ax=15: LET ay=6: LET kx=15: GO SUB {scene}: RETURN');
    P.label('scene');
    P.add('PAPER 4: CLS');
    P.add('FOR i=1 TO 40: PRINT AT INT(RND*2),INT(RND*32); INK INT(RND*7)+1; PAPER 4; "*": NEXT i');
    P.add('GO SUB {frame}');
    P.add('FOR r=4 TO 8');
    P.add('FOR c=7 TO 24: PRINT AT r,c; INK 5; PAPER 4; ".": NEXT c');
    P.add('NEXT r');
    P.add('PRINT AT 8,kx; INK 2; PAPER 4; CHR$ ' + codes.ghost);
    P.add('PRINT AT ay,ax; INK 6; PAPER 4; FLASH 1; "+"');
    P.add('PRINT AT 19,15; INK 7; PAPER 4; "o"');
    P.add('PRINT AT 20,15; INK 6; PAPER 4; CHR$ ' + codes.hero);
    P.add('PRINT AT 21,0; INK 6; PAPER 0; "GOL:";gl;"/' + need +
      ' LOVES:";sh;" SPACE=LO   "');
    P.add('RETURN');
    P.label('frame');
    P.add('PRINT AT 3,6; INK 7; PAPER 4; "--------------------"');
    P.add('FOR r=4 TO 8: PRINT AT r,6; INK 7; PAPER 4; "|": PRINT AT r,25; INK 7; PAPER 4; "|": NEXT r');
    P.add('RETURN');
    endScreen(P, 'GOLKIRALY LETTEL!', 'NEM JOTT OSSZE A GOLARANY');
    udgData(P, ['hero', 'ghost']);
    return finish('foci', p, P);
  }

  /* ---------------- A10. verseny: felülnézetes autóverseny ---------------- */
  function tplVerseny(p0) {
    var p = params(p0, 'KORVERSENY');
    var laps = clampInt(p.raw.laps, 3, 1, 9);
    var P = new Prog();
    var codes = header(P, p, ['car', 'flag'], [
      'Q/A = GAZ/FEK, O/P = SAV',
      'KERULD KI AZ OLAJFOLTOT (*),',
      'GYOZD LE AZ ELLENFELET! ' + laps + ' KOR'
    ]);
    P.add('DIM a(6): DIM b(6)');
    P.add('FOR i=1 TO 6: LET a(i)=8+i*10+INT(RND*5): LET b(i)=INT(RND*3)-1: NEXT i');
    P.add('LET ps=0: LET os=3: LET lp=1: LET ol=1: LET sp=2: LET la=0');
    P.add('LET cr=0: LET tm=0: LET pl=2');
    P.add('LET opx=5: LET opy=4: LET oox=8: LET ooy=4');
    P.add('LET m$="RAJT! Q=GAZ A=FEK"');
    P.add('PAPER 4: CLS');
    P.add('FOR u=0 TO 67');
    P.add('FOR w=-1 TO 1: LET ts=u: LET tl=w: GO SUB {pos}: PRINT AT cy,cx; PAPER 0; INK 7; ".": NEXT w');
    P.add('NEXT u');
    P.add('FOR w=-1 TO 1: PRINT AT 4+w,5; PAPER 7; INK 0; "=": NEXT w');
    P.add('PRINT AT 10,12; INK 0; PAPER 4; "RETROHUB GP"');
    P.add('GO SUB {cars}: GO SUB {hud}');
    P.label('loop');
    P.add('LET k$=INKEY$');
    P.add('IF (k$="q" OR k$="Q") AND sp<4 THEN LET sp=sp+1: BEEP .03,20');
    P.add('IF (k$="a" OR k$="A") AND sp>1 THEN LET sp=sp-1: BEEP .03,10');
    P.add('IF (k$="o" OR k$="O") AND la>-1 THEN LET la=la-1');
    P.add('IF (k$="p" OR k$="P") AND la<1 THEN LET la=la+1');
    P.add('FOR s=1 TO sp');
    P.add('LET ps=ps+1');
    P.add('IF ps>=68 THEN LET ps=ps-68: LET lp=lp+1: LET m$="UJ KOR!": BEEP .12,24');
    P.add('FOR i=1 TO 6');
    P.add('IF a(i)=ps AND b(i)=la THEN LET cr=cr+1: LET sp=1: LET m$="OLAJFOLT! MEGCSUSZTAL": BEEP .25,2');
    P.add('NEXT i');
    P.add('NEXT s');
    P.add('LET ow=2');
    P.add('IF RND<' + (0.2 + p.difficulty * 0.12).toFixed(2) + ' THEN LET ow=3');
    P.add('FOR s=1 TO ow');
    P.add('LET os=os+1');
    P.add('IF os>=68 THEN LET os=os-68: LET ol=ol+1');
    P.add('NEXT s');
    P.add('LET tm=tm+1');
    P.add('LET pp=(lp-1)*68+ps: LET op=(ol-1)*68+os');
    P.add('LET pl=2: IF pp>=op THEN LET pl=1');
    P.add('GO SUB {cars}: GO SUB {hud}');
    P.add('IF lp>' + laps + ' THEN GO TO {win}');
    P.add('IF ol>' + laps + ' OR cr>=3 THEN GO TO {lose}');
    P.add('BEEP .02,10+sp*3');
    P.add('PAUSE ' + Math.max(1, 7 - p.speed) + ': GO TO {loop}');
    P.label('cars');
    P.add('PRINT AT opy,opx; PAPER 0; INK 7; "."');
    P.add('PRINT AT ooy,oox; PAPER 0; INK 7; "."');
    P.add('FOR i=1 TO 6');
    P.add('LET ts=a(i): LET tl=b(i): GO SUB {pos}');
    P.add('PRINT AT cy,cx; PAPER 0; INK 2; "*"');
    P.add('NEXT i');
    P.add('LET ts=os: LET tl=0: GO SUB {pos}');
    P.add('PRINT AT cy,cx; PAPER 0; INK 2; CHR$ ' + codes.car);
    P.add('LET oox=cx: LET ooy=cy');
    P.add('LET ts=ps: LET tl=la: GO SUB {pos}');
    P.add('PRINT AT cy,cx; PAPER 0; INK 6; CHR$ ' + codes.car);
    P.add('LET opx=cx: LET opy=cy: RETURN');
    P.label('pos');
    P.add('IF ts<22 THEN LET cx=5+ts: LET cy=4+tl: RETURN');
    P.add('IF ts<35 THEN LET cx=26-tl: LET cy=5+(ts-22): RETURN');
    P.add('IF ts<56 THEN LET cx=25-(ts-35): LET cy=17-tl: RETURN');
    P.add('LET cx=5+tl: LET cy=16-(ts-56): RETURN');
    P.label('hud');
    P.add('PRINT AT 0,0; INK 6; PAPER 0; "KOR:";lp;"/' + laps +
      ' SEB:";sp;" HELY:";pl;"   "');
    P.add('PRINT AT 1,0; INK 7; PAPER 0; "IDO:";tm;" TORES:";cr;" O/P SAV   "');
    P.add('PRINT AT 20,2; INK 6; PAPER 0; m$;"        "');
    P.add('RETURN');
    endScreen(P, 'GYOZTEL A VERSENYEN!', 'AZ ELLENFEL VAGY A TORES GYOZOTT');
    udgData(P, ['car', 'flag']);
    return finish('verseny', p, P);
  }

  /* ---------------- A11. puzzle: tologatós kirakó ---------------- */
  function tplPuzzle(p0) {
    var p = params(p0, 'TOLOGATOS PUZZLE');
    var n = clampInt(p.raw.size, 4, 3, 4);
    var limit = clampInt(p.raw.moves, 200, 20, 999);
    var shuf = 40 + p.difficulty * 30;
    var P = new Prog();
    header(P, p, ['star'], [
      'QAOP = KURZOR, SPACE = TOL',
      'RAKD SORBA A SZAMOKAT!',
      'MERET: ' + n + 'X' + n + ', MAX ' + limit + ' LEPES'
    ]);
    P.add('DIM a(4,4)');
    P.add('FOR y=0 TO ' + (n - 1));
    P.add('FOR x=0 TO ' + (n - 1) + ': LET a(y+1,x+1)=y*' + n + '+x+1: NEXT x');
    P.add('NEXT y');
    P.add('LET a(' + n + ',' + n + ')=0: LET bx=' + (n - 1) +
      ': LET by=' + (n - 1));
    /* keverés érvényes lépésekkel: mindig kirakható marad */
    P.add('FOR i=1 TO ' + shuf);
    P.add('LET dd=INT(RND*4): LET nx=bx: LET ny=by');
    P.add('IF dd=0 THEN LET nx=bx+1');
    P.add('IF dd=1 THEN LET nx=bx-1');
    P.add('IF dd=2 THEN LET ny=by+1');
    P.add('IF dd=3 THEN LET ny=by-1');
    P.add('IF nx>=0 AND nx<' + n + ' AND ny>=0 AND ny<' + n +
      ' THEN LET a(by+1,bx+1)=a(ny+1,nx+1): LET a(ny+1,nx+1)=0: LET bx=nx: LET by=ny');
    P.add('NEXT i');
    P.add('LET cx=0: LET cy=0: LET mv=0: LET wn=0');
    P.add('CLS: GO SUB {board}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET ox=cx: LET oy=cy');
    P.add('IF (k$="o" OR k$="O") AND cx>0 THEN LET cx=cx-1');
    P.add('IF (k$="p" OR k$="P") AND cx<' + (n - 1) + ' THEN LET cx=cx+1');
    P.add('IF (k$="q" OR k$="Q") AND cy>0 THEN LET cy=cy-1');
    P.add('IF (k$="a" OR k$="A") AND cy<' + (n - 1) + ' THEN LET cy=cy+1');
    P.add('IF cx<>ox OR cy<>oy THEN LET gx=ox: LET gy=oy: GO SUB {tile}: LET gx=cx: LET gy=cy: GO SUB {tile}: BEEP .02,20');
    P.add('IF k$=" " THEN GO SUB {slide}');
    P.add('IF wn=1 THEN GO TO {win}');
    P.add('IF mv>=' + limit + ' THEN GO TO {lose}');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('slide');
    P.add('IF ABS(cx-bx)+ABS(cy-by)<>1 THEN BEEP .2,0: RETURN');
    P.add('LET a(by+1,bx+1)=a(cy+1,cx+1): LET a(cy+1,cx+1)=0');
    P.add('LET bx=cx: LET by=cy: LET mv=mv+1: BEEP .06,18');
    P.add('GO SUB {check}: GO SUB {board}: RETURN');
    P.label('check');
    P.add('LET wn=1');
    P.add('FOR y=0 TO ' + (n - 1));
    P.add('FOR x=0 TO ' + (n - 1));
    P.add('LET ev=y*' + n + '+x+1');
    P.add('IF x=' + (n - 1) + ' AND y=' + (n - 1) + ' THEN LET ev=0');
    P.add('IF a(y+1,x+1)<>ev THEN LET wn=0');
    P.add('NEXT x');
    P.add('NEXT y');
    P.add('RETURN');
    P.label('board');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "LEPES:";mv;"/' + limit + '   "');
    P.add('FOR y=0 TO ' + (n - 1));
    P.add('FOR x=0 TO ' + (n - 1) + ': LET gx=x: LET gy=y: GO SUB {tile}: NEXT x');
    P.add('NEXT y');
    P.add('PRINT AT 19,2; INK 7; PAPER 0; "QAOP KURZOR  SPACE TOL"');
    P.add('RETURN');
    P.label('tile');
    P.add('LET v=a(gy+1,gx+1): LET rw=4+gy*3: LET cl=8+gx*4');
    P.add('LET fl=0: IF gx=cx AND gy=cy THEN LET fl=1');
    P.add('IF v=0 THEN PRINT AT rw,cl; PAPER 0; FLASH fl; "    ": PRINT AT rw+1,cl; PAPER 0; FLASH fl; "    ": PRINT AT rw+2,cl; PAPER 0; FLASH fl; "    ": RETURN');
    P.add('LET pc=INT((v-1)/' + n + ')+1');
    P.add('PRINT AT rw,cl; PAPER pc; FLASH fl; "    "');
    P.add('PRINT AT rw+1,cl; PAPER pc; FLASH fl; "    "');
    P.add('PRINT AT rw+1,cl+1; PAPER pc; INK 7; FLASH fl; v');
    P.add('PRINT AT rw+2,cl; PAPER pc; FLASH fl; "    ": RETURN');
    endScreen(P, 'KIRAKTAD A PUZZLET!', 'ELFOGYTAK A LEPESEK');
    udgData(P, ['star']);
    return finish('puzzle', p, P);
  }

  /* ---------------- A12. sakk: sakk jellegű táblajáték ---------------- */
  function tplSakk(p0) {
    var p = params(p0, 'SAKK');
    var eth = 90 - p.difficulty * 10;
    var P = new Prog();
    header(P, p, ['flag'], [
      'QAOP = KURZOR, SPACE = VALASZT',
      'G GYALOG B BASTYA H HUSZAR',
      'F FUTO V VEZER K KIRALY. UTSD LE!'
    ]);
    P.add('DIM a(8,8): DIM b(8): DIM c(6)');
    P.add('FOR x=1 TO 8: READ b(x): NEXT x');
    P.add('FOR x=1 TO 6: READ c(x): NEXT x');
    P.add('FOR y=1 TO 8');
    P.add('FOR x=1 TO 8: LET a(y,x)=0: NEXT x');
    P.add('NEXT y');
    P.add('FOR x=1 TO 8');
    P.add('LET a(1,x)=-b(x): LET a(2,x)=-1');
    P.add('LET a(7,x)=1: LET a(8,x)=b(x)');
    P.add('NEXT x');
    P.add('LET cx=4: LET cy=6: LET selx=-1: LET sely=-1: LET mv=1');
    P.add('LET wn=0: LET ls=0: LET m$="VALASSZ BABUT (SPACE)!"');
    P.add('CLS: GO SUB {board}');
    P.label('loop');
    P.add('LET k$=INKEY$: LET ox=cx: LET oy=cy');
    P.add('IF (k$="o" OR k$="O") AND cx>0 THEN LET cx=cx-1');
    P.add('IF (k$="p" OR k$="P") AND cx<7 THEN LET cx=cx+1');
    P.add('IF (k$="q" OR k$="Q") AND cy>0 THEN LET cy=cy-1');
    P.add('IF (k$="a" OR k$="A") AND cy<7 THEN LET cy=cy+1');
    P.add('IF cx<>ox OR cy<>oy THEN LET gx=ox: LET gy=oy: GO SUB {cell}: LET gx=cx: LET gy=cy: GO SUB {cell}: BEEP .02,20');
    P.add('IF k$=" " THEN GO SUB {act}');
    P.add('IF wn=1 THEN GO TO {win}');
    P.add('IF ls=1 THEN GO TO {lose}');
    P.add('PAUSE 2: GO TO {loop}');
    P.label('act');
    P.add('IF selx>=0 THEN GO TO {act2}');
    P.add('IF a(cy+1,cx+1)>0 THEN LET selx=cx: LET sely=cy: LET m$="BABU KIVALASZTVA, LEPJ!": BEEP .06,21: LET gx=cx: LET gy=cy: GO SUB {cell}: GO SUB {msgprint}: RETURN');
    P.add('LET m$="SAJAT BABUT VALASSZ!": BEEP .2,0: GO SUB {msgprint}: RETURN');
    P.label('act2');
    P.add('IF cx=selx AND cy=sely THEN LET selx=-1: LET m$="VALASZTAS TOROLVE": GO SUB {board}: RETURN');
    P.add('LET fx=selx: LET fy=sely: LET tx=cx: LET ty=cy: GO SUB {legal}');
    P.add('IF ok=0 THEN LET m$="SZABALYTALAN LEPES!": BEEP .2,0: GO SUB {msgprint}: RETURN');
    P.add('LET cp=tg');
    P.add('LET a(ty+1,tx+1)=a(fy+1,fx+1): LET a(fy+1,fx+1)=0');
    P.add('IF ABS(a(ty+1,tx+1))=1 AND (ty=0 OR ty=7) THEN LET a(ty+1,tx+1)=5*SGN(a(ty+1,tx+1))');
    P.add('LET selx=-1: BEEP .08,16');
    P.add('IF cp=-6 THEN LET wn=1: GO SUB {board}: RETURN');
    P.add('GO SUB {eneturn}: LET mv=mv+1: GO SUB {board}: RETURN');
    P.label('eneturn');
    P.add('LET dn=0');
    P.add('FOR t=1 TO 80');
    P.add('IF dn=0 THEN GO SUB {enetry}');
    P.add('NEXT t');
    P.add('IF dn=0 THEN LET m$="ELLENSEG PASSZOL": RETURN');
    P.add('LET a(ety+1,etx+1)=a(efy+1,efx+1): LET a(efy+1,efx+1)=0');
    P.add('IF ABS(a(ety+1,etx+1))=1 AND (ety=0 OR ety=7) THEN LET a(ety+1,etx+1)=5*SGN(a(ety+1,etx+1))');
    P.add('LET m$="ELLENSEG LEPETT": BEEP .1,8');
    P.add('IF ec=6 THEN LET ls=1');
    P.add('RETURN');
    P.label('enetry');
    P.add('LET fx=INT(RND*8): LET fy=INT(RND*8)');
    P.add('LET tx=INT(RND*8): LET ty=INT(RND*8)');
    P.add('IF a(fy+1,fx+1)>=0 THEN RETURN');
    P.add('GO SUB {legal}');
    P.add('IF ok=0 THEN RETURN');
    P.add('IF tg>0 OR t>' + eth +
      ' THEN LET dn=1: LET efx=fx: LET efy=fy: LET etx=tx: LET ety=ty: LET ec=tg');
    P.add('RETURN');
    P.label('legal');
    P.add('LET ok=0: LET pc=a(fy+1,fx+1)');
    P.add('IF pc=0 THEN RETURN');
    P.add('IF tx<0 OR tx>7 OR ty<0 OR ty>7 THEN RETURN');
    P.add('LET tg=a(ty+1,tx+1): LET dx=tx-fx: LET dy=ty-fy');
    P.add('IF tg<>0 AND SGN(tg)=SGN(pc) THEN RETURN');
    P.add('IF dx=0 AND dy=0 THEN RETURN');
    P.add('LET av=ABS(pc)');
    P.add('IF av=3 AND ((ABS(dx)=1 AND ABS(dy)=2) OR (ABS(dx)=2 AND ABS(dy)=1)) THEN LET ok=1: RETURN');
    P.add('IF av=3 THEN RETURN');
    P.add('IF av=6 AND ABS(dx)<=1 AND ABS(dy)<=1 THEN LET ok=1: RETURN');
    P.add('IF av=6 THEN RETURN');
    P.add('IF av=1 THEN GO TO {pawn}');
    P.add('LET st=0');
    P.add('IF av=2 AND (dx=0 OR dy=0) THEN LET st=1');
    P.add('IF av=4 AND ABS(dx)=ABS(dy) THEN LET st=1');
    P.add('IF av=5 AND (dx=0 OR dy=0 OR ABS(dx)=ABS(dy)) THEN LET st=1');
    P.add('IF st=0 THEN RETURN');
    P.add('LET lg=ABS(dx): IF ABS(dy)>lg THEN LET lg=ABS(dy)');
    P.add('IF lg<=1 THEN LET ok=1: RETURN');
    P.add('LET sx=SGN(dx): LET sy=SGN(dy): LET bl=0');
    P.add('FOR i=1 TO lg-1');
    P.add('IF a(fy+sy*i+1,fx+sx*i+1)<>0 THEN LET bl=1');
    P.add('NEXT i');
    P.add('IF bl=0 THEN LET ok=1');
    P.add('RETURN');
    P.label('pawn');
    P.add('LET dr=-SGN(pc)');
    P.add('IF tg=0 AND dx=0 AND dy=dr THEN LET ok=1: RETURN');
    P.add('IF tg=0 AND dx=0 AND dy=2*dr AND ((pc>0 AND fy=6) OR (pc<0 AND fy=1)) THEN LET ok=1: RETURN');
    P.add('IF tg<>0 AND ABS(dx)=1 AND dy=dr THEN LET ok=1');
    P.add('RETURN');
    P.label('board');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "SAKK  KOR:";mv;"   "');
    P.add('FOR x=0 TO 7: PRINT AT 2,x*3+5; INK ' + p.accent +
      '; PAPER ' + p.paper + '; CHR$ (65+x): NEXT x');
    P.add('FOR y=0 TO 7');
    P.add('PRINT AT y*2+3,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; 8-y');
    P.add('FOR x=0 TO 7: LET gx=x: LET gy=y: GO SUB {cell}: NEXT x');
    P.add('NEXT y');
    P.add('PRINT AT 20,2; INK 7; PAPER 0; "QAOP KURZOR SPACE VALASZT/LEP"');
    P.add('GO SUB {msgprint}: RETURN');
    P.label('cell');
    P.add('LET v=a(gy+1,gx+1)');
    P.add('LET pc=7: IF (gx+gy)-2*INT((gx+gy)/2)=1 THEN LET pc=1');
    P.add('LET ic=6: IF v<0 THEN LET ic=2');
    P.add('LET s$=" "');
    P.add('IF v<>0 THEN LET s$=CHR$ (c(ABS(v))+(v<0)*32)');
    P.add('LET fl=0: IF gx=cx AND gy=cy THEN LET fl=1');
    P.add('LET iv=0: IF gx=selx AND gy=sely THEN LET iv=1');
    P.add('PRINT AT gy*2+3,gx*3+4; PAPER pc; INK ic; FLASH fl; INVERSE iv; " ";s$;" "');
    P.add('PRINT AT gy*2+4,gx*3+4; PAPER pc; FLASH fl; INVERSE iv; "   ": RETURN');
    P.label('msgprint');
    P.add('PRINT AT 19,2; INK 6; PAPER 0; m$;"        ": RETURN');
    endScreen(P, 'SAKK-MATT! GYOZTEL!', 'LEUTOTTEK A KIRALYODAT');
    udgData(P, ['flag']);
    P.add('DATA 2,3,4,5,6,4,3,2');
    P.add('DATA 71,66,72,70,86,75');
    return finish('sakk', p, P);
  }

  /* ---------------- A13. kartya: huszonegy ---------------- */
  function tplKartya(p0) {
    var p = params(p0, 'HUSZONEGY');
    var money = clampInt(p.raw.money, 200, 50, 5000);
    var goal = clampInt(p.raw.goal, 500, 100, 9999);
    var bet0 = clampInt(p.raw.bet, 20, 10, 500);
    var P = new Prog();
    header(P, p, ['star'], [
      'Q/A = TET, SPACE = OSZTAS/LAPOT',
      'S = MEGALL. AZ OSZTO 17-IG HUZ.',
      'CEL: ' + goal + ' PENZ'
    ]);
    P.add('DIM a(6): DIM b(6): DIM c(6): DIM d(6)');
    P.add('LET mn=' + money + ': LET bet=' + bet0);
    P.label('betphase');
    P.add('LET nc=0: LET dc=0: LET ps=0: LET ds=0: LET hd=1');
    P.add('LET m$="ALLITSD BE A TETET!"');
    P.add('LET t$="Q/A TET   SPACE OSZTAS"');
    P.add('GO SUB {table}');
    P.label('betloop');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {betloop}');
    P.add('IF (k$="q" OR k$="Q") AND bet+10<=mn THEN LET bet=bet+10: BEEP .04,18: GO SUB {table}');
    P.add('IF (k$="a" OR k$="A") AND bet>10 THEN LET bet=bet-10: BEEP .04,12: GO SUB {table}');
    P.add('IF k$<>" " THEN GO TO {betloop}');
    P.add('GO SUB {drawp}: GO SUB {drawd}: GO SUB {drawp}: GO SUB {drawd}');
    P.add('LET m$="SPACE=LAPOT  S=MEGALL"');
    P.add('LET t$="SPACE LAPOT   S MEGALL"');
    P.add('GO SUB {table}: BEEP .08,16');
    P.add('IF ps=21 THEN GO TO {stand}');
    P.label('playloop');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {playloop}');
    P.add('IF k$="s" OR k$="S" THEN GO TO {stand}');
    P.add('IF k$<>" " THEN GO TO {playloop}');
    P.add('GO SUB {drawp}: GO SUB {table}: BEEP .06,20');
    P.add('IF ps>21 THEN GO TO {bust}');
    P.add('GO TO {playloop}');
    P.label('stand');
    P.add('LET hd=0: GO SUB {table}: PAUSE 40');
    P.label('ddraw');
    P.add('IF ds>=17 THEN GO TO {settle}');
    P.add('GO SUB {drawd}: GO SUB {table}: BEEP .06,14: PAUSE 40');
    P.add('GO TO {ddraw}');
    P.label('settle');
    P.add('IF ps=21 AND nc=2 AND ds<>21 THEN LET mn=mn+bet+INT(bet/2): LET m$="BLACKJACK!": BEEP .15,21: BEEP .25,26: GO TO {after}');
    P.add('IF ds>21 OR ps>ds THEN LET mn=mn+bet: LET m$="NYERTEL!": BEEP .15,19: BEEP .25,24: GO TO {after}');
    P.add('IF ps<ds THEN LET mn=mn-bet: LET m$="VESZTETTEL": BEEP .3,4: GO TO {after}');
    P.add('LET m$="DONTETLEN"');
    P.label('after');
    P.add('GO SUB {table}: PAUSE 80');
    P.add('IF mn>=' + goal + ' THEN GO TO {win}');
    P.add('IF mn<10 THEN GO TO {lose}');
    P.add('IF bet>mn THEN LET bet=INT(mn/10)*10');
    P.add('GO TO {betphase}');
    P.label('bust');
    P.add('LET hd=0: LET mn=mn-bet: LET m$="BESOKALLTAL! VESZTETTEL"');
    P.add('BEEP .35,2: GO TO {after}');
    P.label('drawp');
    P.add('LET nc=nc+1: LET v=INT(RND*10)+1');
    P.add('IF RND<.25 THEN LET v=10');
    P.add('IF v=1 AND ps<=10 THEN LET v=11');
    P.add('LET a(nc)=v: LET c(nc)=INT(RND*4)');
    P.add('GO SUB {sums}: GO SUB {acefix}: RETURN');
    P.label('drawd');
    P.add('LET dc=dc+1: LET v=INT(RND*10)+1');
    P.add('IF RND<.25 THEN LET v=10');
    P.add('IF v=1 AND ds<=10 THEN LET v=11');
    P.add('LET b(dc)=v: LET d(dc)=INT(RND*4)');
    P.add('GO SUB {sums}: GO SUB {acefix2}: RETURN');
    P.label('sums');
    P.add('LET ps=0');
    P.add('FOR i=1 TO 6');
    P.add('IF i<=nc THEN LET ps=ps+a(i)');
    P.add('NEXT i');
    P.add('LET ds=0');
    P.add('FOR i=1 TO 6');
    P.add('IF i<=dc THEN LET ds=ds+b(i)');
    P.add('NEXT i');
    P.add('RETURN');
    P.label('acefix');
    P.add('FOR i=1 TO 6');
    P.add('IF i<=nc AND ps>21 AND a(i)=11 THEN LET a(i)=1: LET ps=ps-10');
    P.add('NEXT i');
    P.add('RETURN');
    P.label('acefix2');
    P.add('FOR i=1 TO 6');
    P.add('IF i<=dc AND ds>21 AND b(i)=11 THEN LET b(i)=1: LET ds=ds-10');
    P.add('NEXT i');
    P.add('RETURN');
    P.label('table');
    P.add('PAPER 4: CLS');
    P.add('PRINT AT 0,0; INK 6; PAPER 0; "PENZ:";mn;" CEL:' + goal +
      ' TET:";bet;"   "');
    P.add('PRINT AT 2,2; INK 7; PAPER 4; "OSZTO: ";');
    P.add('IF hd=0 THEN PRINT ds');
    P.add('IF hd=1 THEN PRINT "?"');
    P.add('FOR i=1 TO 6');
    P.add('LET cx=2+(i-1)*5: LET cy=3: LET cv=b(i): LET cs=d(i)');
    P.add('IF hd=1 AND i=1 THEN LET cv=0');
    P.add('IF i<=dc THEN GO SUB {card}');
    P.add('NEXT i');
    P.add('PRINT AT 9,2; INK 7; PAPER 4; "TE: ";ps');
    P.add('FOR i=1 TO 6');
    P.add('LET cx=2+(i-1)*5: LET cy=10: LET cv=a(i): LET cs=c(i)');
    P.add('IF i<=nc THEN GO SUB {card}');
    P.add('NEXT i');
    P.add('PRINT AT 16,2; INK 6; PAPER 0; FLASH 1; m$');
    P.add('PRINT AT 19,2; INK 7; PAPER 0; t$');
    P.add('RETURN');
    P.label('card');
    P.add('LET ic=0: IF cs<2 THEN LET ic=2');
    P.add('LET s$="*": IF cs=1 THEN LET s$="#"');
    P.add('IF cs=2 THEN LET s$="@"');
    P.add('IF cs=3 THEN LET s$="%"');
    P.add('LET v$=STR$ cv');
    P.add('IF cv=11 THEN LET v$="A"');
    P.add('IF cv=0 THEN LET v$="?": LET s$="?": LET ic=1');
    P.add('IF LEN v$=1 THEN LET v$=v$+" "');
    P.add('PRINT AT cy,cx; PAPER 7; INK ic; "    "');
    P.add('PRINT AT cy+1,cx; PAPER 7; INK ic; " ";v$;" "');
    P.add('PRINT AT cy+2,cx; PAPER 7; INK ic; " ";s$;"  "');
    P.add('PRINT AT cy+3,cx; PAPER 7; INK ic; "    ": RETURN');
    endScreen(P, 'ELERTED A CELT, GAZDAG VAGY!', 'ELFOGYOTT A PENZED');
    udgData(P, ['star']);
    return finish('kartya', p, P);
  }

  /* ---------------- A14. szoveges: grafikus szöveges kaland ---------------- */
  function tplSzoveges(p0) {
    var p = params(p0, 'KINCSES KALAND');
    var steps = clampInt(p.raw.steps, 30 - p.difficulty * 3, 10, 99);
    var treasure = cleanText(p.raw.treasure, 'ARANY KORONA', 14);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'star', 'flag', 'ghost'], [
      '1/2/3 = VALASZTAS',
      'GYUJTS TARGYAKAT, TALALD MEG',
      'A KINCSET: ' + treasure
    ]);
    P.add('DIM r$(7,20): DIM d$(7,30): DIM f$(7,30)');
    P.add('DIM c$(21,26): DIM a(21): DIM b(21): DIM g(21)');
    P.add('DIM h(7): DIM j(7): DIM i$(3,6): DIM t(3)');
    P.add('FOR i=1 TO 7: READ r$(i),d$(i),f$(i): NEXT i');
    P.add('FOR i=1 TO 21: READ c$(i): NEXT i');
    P.add('FOR i=1 TO 21: READ a(i),b(i),g(i): NEXT i');
    P.add('FOR i=1 TO 7: READ h(i),j(i): NEXT i');
    P.add('FOR i=1 TO 3: READ i$(i): NEXT i');
    P.add('LET rm=1: LET st=' + steps + ': LET m$=""');
    P.add('GO SUB {scene}');
    P.label('wait');
    P.add('LET k$=INKEY$');
    P.add('IF k$<"1" OR k$>"3" THEN GO TO {wait}');
    P.add('LET ch=VAL(k$): LET idx=(rm-1)*3+ch: LET st=st-1');
    P.add('IF b(idx)>0 AND t(b(idx))=0 THEN LET m$="EHHEZ KELL: "+i$(b(idx)): BEEP .25,2: GO SUB {scene}: GO TO {wait}');
    P.add('LET m$=""');
    P.add('IF g(idx)>0 THEN LET t(g(idx))=1: LET m$="MEGSZEREZTED: "+i$(g(idx)): BEEP .12,21: BEEP .18,26');
    P.add('LET tg=a(idx)');
    P.add('IF tg=99 THEN GO TO {win}');
    P.add('IF tg=98 THEN GO TO {lose}');
    P.add('LET rm=tg: BEEP .07,14');
    P.add('IF st<=0 THEN GO TO {lose}');
    P.add('GO SUB {scene}: GO TO {wait}');
    P.label('scene');
    P.add('PAPER h(rm): CLS');
    P.add('PRINT AT 1,2; INK 7; PAPER h(rm); FLASH 1; r$(rm)');
    P.add('FOR r=5 TO 7: PRINT AT r,13; INK 6; PAPER h(rm); CHR$ j(rm);CHR$ j(rm);CHR$ j(rm): NEXT r');
    P.add('PRINT AT 8,15; INK 7; PAPER h(rm); CHR$ ' + codes.hero);
    P.add('FOR r=9 TO 11: PRINT AT r,0; PAPER 4; "                                ": NEXT r');
    P.add('PRINT AT 13,1; INK 7; PAPER 0; d$(rm)');
    P.add('PRINT AT 14,1; INK 7; PAPER 0; f$(rm)');
    P.add('FOR i=1 TO 3');
    P.add('LET idx=(rm-1)*3+i');
    P.add('PRINT AT 15+i,2; INK 6; PAPER 0; i;". ";c$(idx)');
    P.add('NEXT i');
    P.add('PRINT AT 19,2; INK 5; PAPER 0; "TARGYAK: ";');
    P.add('FOR i=1 TO 3');
    P.add('IF t(i)=1 THEN PRINT i$(i);" "');
    P.add('NEXT i');
    P.add('PRINT AT 20,2; INK 7; PAPER 0; "LEPES:";st');
    P.add('PRINT AT 21,2; INK 6; PAPER 0; m$');
    P.add('RETURN');
    endScreen(P, 'MEGVAN A ' + treasure + '!', 'ELFOGYTAK A LEPESEK');
    udgData(P, ['hero', 'star', 'flag', 'ghost']);
    var scenes = [
      ['FALU', 'CSENDES FALU A HEGYEK LABANAL.', 'HAROM UT VEZET TOVABB.'],
      ['ERDO', 'SOTET ERDO, FURCSA HANGOK.', 'VALAMI MOZOG A BOKROKBAN.'],
      ['TISZTAS', 'NAPFENYES TISZTAS, REGI KUT.', 'A KUT MELLETT LAMPA FEKSZIK.'],
      ['KOVACS MUHELYE', 'TUZ ES VAS SZAGA MINDENUTT.', 'FENYES KARTOK A FALON.'],
      ['KOCSMA', 'ZSIVAJOS KOCSMA, SOK VENDEG.', 'A KOCSMAROSNAK KULCSA VAN.'],
      ['BARLANG', 'SOTET BARLANG, KINCSES LADA.', 'EGY MEDVE ORZI A LADAT!'],
      ['TORONY', 'MAGAS TORONY, SZEL FUJ.', 'FENT CSILLOG A Kincs.'.toUpperCase()]
    ];
    scenes.forEach(function (s) {
      P.add('DATA "' + s[0] + '","' + s[1] + '","' + s[2] + '"');
    });
    var choices = [
      'ERDO FELE INDULSZ', 'KOVACS MUHELYE', 'KOCSMABA MESZ',
      'BARLANGBA MESZ', 'TISZTASRA MESZ', 'VISSZA A FALUBA',
      'FELVESZED A LAMPAT', 'ERDOBE MESZ', 'TORONYBA MESZ',
      'KARDOT VESZEL', 'VISSZA A FALUBA', 'ERDOBE MESZ',
      'KULCSOT KERSZ', 'VISSZA A FALUBA', 'ERDOBE MESZ',
      'MEDVEVEL HARCOLSZ', 'LADAT NYITSZ', 'KIMESZ A BARLANGBOL',
      'KINCSET VESZED', 'LEJOSZ A TORONYBOL', 'KIUGRASZ AZ ABLAKON'
    ];
    for (var i = 0; i < 21; i += 3) {
      P.add('DATA "' + choices[i] + '","' + choices[i + 1] + '","' +
        choices[i + 2] + '"');
    }
    /* cél, szükséges tárgy, kapott tárgy (1 kulcs, 2 lámpa, 3 kard) */
    var graph = [
      [2, 0, 0, 4, 0, 0, 5, 0, 0],
      [6, 2, 0, 3, 0, 0, 1, 0, 0],
      [3, 0, 2, 2, 0, 0, 7, 1, 0],
      [4, 0, 3, 1, 0, 0, 2, 0, 0],
      [5, 0, 1, 1, 0, 0, 2, 0, 0],
      [99, 3, 0, 99, 1, 0, 2, 0, 0],
      [99, 0, 0, 3, 0, 0, 98, 0, 0]
    ];
    graph.forEach(function (row) { P.add('DATA ' + row.join(',')); });
    /* ég színe, szimbólum UDG-kód (144 hero, 145 star, 146 flag, 147 ghost) */
    P.add('DATA 5,145,1,147,5,145,0,146,3,145,0,147,5,146');
    P.add('DATA "KULCS","LAMPA","KARD"');
    return finish('szoveges', p, P);
  }

/* ================================================================
   RETROHUB RHZXSPEC — további ZX Spectrum BASIC játékvázak (B csomag)
   Ez a fragmentum a zxspecgen.js modul scope-jába kerül, a SYS elé:
   használja a Prog/header/params/finish/endScreen/udgData/clampInt/
   col/cleanText segédeket és az UDG neveket (hero, ghost, star,
   ship, alien, car, plane, flag), azokat nem definiálja újra.
   BASIC csapdák betartva: PRINT AT sor 0-21; tömb- és FOR-változó
   egybetűs; nincs MOD (a-b*INT(a/b)); DIM m$(sor,32), m$(r,c) egy
   karakter; INKEY$ kisbetű; rövid BEEP; DATA a program végén,
   udgData() után; endScreen után udgData; címkék {nev} formában,
   sablononként egyedi előtaggal; osztás nullával nincs; tömbindex
   előtt határellenőrzés (külön sorban, mert az AND mindkét oldalt
   kiértékeli).
   ================================================================ */

/* ---- közös belső segédek (csak ehhez a fragmentumhoz) ---- */
function spHud(P, p, txt) {
  P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper + '; ' + txt);
}
function spPause(p, base) { return Math.max(1, base - p.speed); }
function spDataRows(P, rows) {
  rows.forEach(function (row) { P.add('DATA "' + row + '"'); });
}
/* Rácsos térkép generálása JS-ben: border '#', belső fal-szakaszok,
   minden más cella fill karakter. segs: [x,y,hossz,irany] ahol
   irany 'h' vízszintes, 'v' függőleges. Koordináták 0-alapúak. */
function spGrid(w, h, fill, segs) {
  var g = [], r, c, i;
  for (r = 0; r < h; r++) {
    var row = [];
    for (c = 0; c < w; c++) {
      row.push((r === 0 || c === 0 || r === h - 1 || c === w - 1) ? '#' : fill);
    }
    g.push(row);
  }
  (segs || []).forEach(function (s) {
    for (i = 0; i < s[2]; i++) {
      var x = s[3] === 'h' ? s[0] + i : s[0];
      var y = s[3] === 'h' ? s[1] : s[1] + i;
      if (x > 0 && x < w - 1 && y > 0 && y < h - 1) g[y][x] = '#';
    }
  });
  return g;
}
function spGridRows(g) {
  return g.map(function (row) { return row.join(''); });
}
function spCountChar(g, ch) {
  var n = 0;
  g.forEach(function (row) {
    row.forEach(function (c) { if (c === ch) n++; });
  });
  return n;
}

/* ---------------- B1. snake (kígyó) ---------------- */
function tplSnake(p0) {
  var p = params(p0, 'KIGYO');
  var target = clampInt(p.raw.target, 10, 3, 40);
  var startLen = clampInt(p.raw.startLen, 4, 3, 10);
  var foodCol = col(p.raw.food, 2);
  var P = new Prog();
  var codes = header(P, p, ['hero', 'star'], [
    'QAOP = IRANY, EDD MEG A CSILLAGOKAT',
    'CEL: ' + target + ' CSILLAG. FAL ES SAJAT',
    'TEST HALALOS!'
  ]);
  P.add('DIM a(220): DIM b(220)');
  P.add('LET lg=' + startLen + ': LET dx=1: LET dy=0: LET sc=0: LET et=0');
  P.add('FOR i=1 TO lg: LET a(i)=17-i: LET b(i)=11: NEXT i');
  P.add('PRINT AT 1,0; INK 4; PAPER ' + p.paper + '; "###############################"');
  P.add('PRINT AT 21,0; INK 4; PAPER ' + p.paper + '; "###############################"');
  P.add('FOR r=2 TO 20: PRINT AT r,0; INK 4; "#": PRINT AT r,31; INK 4; "#": NEXT r');
  P.add('FOR i=2 TO lg: PRINT AT b(i),a(i); INK 4; PAPER ' + p.paper + '; "o": NEXT i');
  P.add('PRINT AT b(1),a(1); INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
  P.label('snfood');
  P.add('LET fx=1+INT(RND*30): LET fy=2+INT(RND*19): LET bad=0');
  P.add('FOR i=1 TO lg: IF a(i)=fx AND b(i)=fy THEN LET bad=1');
  P.add('NEXT i: IF bad=1 THEN GO TO {snfood}');
  P.add('PRINT AT fy,fx; INK ' + foodCol + '; PAPER ' + p.paper + '; CHR$ ' + codes.star);
  P.label('snloop');
  spHud(P, p, '"PONT:";sc;" CSILLAG:";et;"/' + target + ' HOSSZ:";lg;"  "');
  P.add('LET k$=INKEY$');
  P.add('IF (k$="o" OR k$="5") AND dx<>1 THEN LET dx=-1: LET dy=0');
  P.add('IF (k$="p" OR k$="8") AND dx<>-1 THEN LET dx=1: LET dy=0');
  P.add('IF (k$="q" OR k$="7") AND dy<>1 THEN LET dy=-1: LET dx=0');
  P.add('IF (k$="a" OR k$="6") AND dy<>-1 THEN LET dy=1: LET dx=0');
  P.add('LET nx=a(1)+dx: LET ny=b(1)+dy');
  P.add('IF nx<1 OR nx>30 OR ny<2 OR ny>20 THEN GO TO {lose}');
  P.add('LET eat=0: IF nx=fx AND ny=fy THEN LET eat=1');
  P.add('LET lim=lg: IF eat=1 THEN LET lim=lg+1');
  P.add('FOR i=2 TO lim-1: IF a(i)=nx AND b(i)=ny THEN GO TO {lose}');
  P.add('NEXT i');
  P.add('IF eat=0 THEN PRINT AT b(lg),a(lg); PAPER ' + p.paper + '; " "');
  P.add('IF eat=1 AND lg<210 THEN LET lg=lg+1');
  P.add('FOR i=lg TO 2 STEP -1: LET a(i)=a(i-1): LET b(i)=b(i-1): NEXT i');
  P.add('PRINT AT b(2),a(2); INK 4; PAPER ' + p.paper + '; "o"');
  P.add('LET a(1)=nx: LET b(1)=ny');
  P.add('PRINT AT ny,nx; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
  P.add('IF eat=1 THEN LET et=et+1: LET sc=sc+10+lg: BEEP .06,24: BEEP .06,30');
  P.add('IF et>=' + target + ' THEN GO TO {win}');
  P.add('IF eat=1 THEN GO TO {snfood}');
  P.add('PAUSE ' + Math.max(1, spPause(p, 9) - p.difficulty));
  P.add('GO TO {snloop}');
  endScreen(P, 'JOLLAKOTT A KIGYO!', 'FALBA VAGY MAGADBA UTKOZTEL');
  udgData(P, ['hero', 'star']);
  return finish('snake', p, P);
}

/* ---------------- B2. breakout (falbontó) ---------------- */
function tplBreakout(p0) {
  var p = params(p0, 'FALBONTO');
  var rows = clampInt(p.raw.rows, 4, 2, 6);
  var lives = clampInt(p.raw.lives, 3, 1, 9);
  var wd = clampInt(p.raw.width, 9 - p.difficulty, 4, 10);
  var P = new Prog();
  var codes = header(P, p, ['star'], [
    'O/P = UTO MOZGATASA',
    'BONTSD LE AZ OSSZES TEGLAT!',
    'NE ENGEDD LEESNI A LABDAT!'
  ]);
  P.add('DIM a(' + rows + ',10)');
  P.add('LET px=13: LET sc=0: LET lv=' + lives + ': LET left=' + (rows * 10));
  P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO 10: LET a(r,c)=1: NEXT c: NEXT r');
  P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO 10: PRINT AT 2+r,1+(c-1)*3; INK ' +
    '1+r; PAPER ' + p.paper + '; "===": NEXT c: NEXT r');
  P.label('brserve');
  P.add('LET bx=15: LET by=18: LET dx=1: LET dy=-1');
  P.add('PRINT AT 20,0; PAPER ' + p.paper + '; "                               "');
  P.label('brloop');
  spHud(P, p, '"PONT:";sc;" ELET:";lv;" TEGla:";left;"   "'.toUpperCase());
  P.add('PRINT AT 20,0; PAPER ' + p.paper + '; "                               "');
  P.add('LET k$=INKEY$');
  P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-2');
  P.add('IF (k$="p" OR k$="8") AND px<' + (32 - wd) + ' THEN LET px=px+2');
  P.add('IF px<0 THEN LET px=0');
  P.add('IF px>' + (32 - wd) + ' THEN LET px=' + (32 - wd));
  P.add('PRINT AT 20,px; INK 6; PAPER ' + p.paper + '; "' + '='.repeat(wd) + '"');
  P.add('PRINT AT by,bx; PAPER ' + p.paper + '; " "');
  P.add('LET bx=bx+dx: LET by=by+dy');
  P.add('IF bx<=0 THEN LET bx=0: LET dx=1: BEEP .02,18');
  P.add('IF bx>=31 THEN LET bx=31: LET dx=-1: BEEP .02,18');
  P.add('IF by<=2 THEN LET by=2: LET dy=1: BEEP .02,21');
  P.add('IF by=20 AND bx>=px AND bx<px+' + wd + ' THEN LET dy=-1: LET by=19: BEEP .05,12: LET dx=SGN(bx-px-' +
    Math.floor(wd / 2) + '): IF dx=0 THEN LET dx=1');
  P.add('IF by>=21 THEN LET lv=lv-1: BEEP .4,0: IF lv<=0 THEN GO TO {lose}');
  P.add('IF by>=21 THEN GO TO {brserve}');
  P.add('LET rr=by-2: LET cc=INT((bx-1)/3)+1');
  P.add('IF rr>=1 AND rr<=' + rows + ' AND cc>=1 AND cc<=10 AND bx>=1 THEN GO SUB {brhit}');
  P.add('PRINT AT by,bx; INK 7; PAPER ' + p.paper + '; CHR$ ' + codes.star);
  P.add('PAUSE ' + spPause(p, 7));
  P.add('GO TO {brloop}');
  P.label('brhit');
  P.add('IF a(rr,cc)=0 THEN RETURN');
  P.add('LET a(rr,cc)=0: LET left=left-1: LET sc=sc+10*rr: LET dy=-dy');
  P.add('PRINT AT by,1+(cc-1)*3; PAPER ' + p.paper + '; "   ": BEEP .07,24+rr*2');
  P.add('IF left<=0 THEN GO TO {win}');
  P.add('RETURN');
  endScreen(P, 'LEBONTOTTAD A FALAT!', 'LEESETT A LABDA. VEGE');
  udgData(P, ['star']);
  return finish('breakout', p, P);
}

/* ---------------- B3. tetris (hulló blokkok) ---------------- */
function tplTetris(p0) {
  var p = params(p0, 'TETRIS');
  var target = clampInt(p.raw.lines, 5, 1, 30);
  var fall = Math.max(2, 11 - p.speed - p.difficulty);
  var P = new Prog();
  var codes = header(P, p, ['alien'], [
    'O/P = MOZGAS, Q = FORGATAS',
    'A/SPACE = GYORS EJTes'.toUpperCase(),
    'CEL: ' + target + ' TELI SOR!'
  ]);
  P.add('DIM a(19,10): DIM d(7,8): DIM e(4): DIM f(4): DIM g(4): DIM h(4)');
  P.add('RESTORE {tedata}');
  P.add('FOR i=1 TO 7: FOR j=1 TO 8: READ d(i,j): NEXT j: NEXT i');
  P.add('LET sc=0: LET lg=0');
  P.add('FOR r=2 TO 20: PRINT AT r,9; INK 5; "|": PRINT AT r,20; INK 5; "|": NEXT r');
  P.add('PRINT AT 21,9; INK 5; "------------"');
  P.add('PRINT AT 4,22; INK ' + p.accent + '; "O/P MOZG"');
  P.add('PRINT AT 6,22; INK ' + p.accent + '; "Q FORGAT"');
  P.add('PRINT AT 8,22; INK ' + p.accent + '; "A EJT"');
  P.label('tespawn');
  P.add('LET pc=1+INT(RND*7): LET px=4: LET py=1: LET ft=0');
  P.add('FOR i=1 TO 4: LET e(i)=d(pc,2*i-1): LET f(i)=d(pc,2*i): NEXT i');
  P.add('LET tx=px: LET ty=py: GO SUB {tetest}');
  P.add('IF ok=0 THEN GO TO {lose}');
  P.add('LET cc=' + codes.alien + ': GO SUB {tedraw}');
  P.label('teloop');
  spHud(P, p, '"PONT:";sc;" SOR:";lg;"/' + target + '   "');
  P.add('LET k$=INKEY$: LET mv=0: LET tx=px: LET ty=py');
  P.add('IF k$="o" OR k$="5" THEN LET tx=px-1: LET mv=1');
  P.add('IF k$="p" OR k$="8" THEN LET tx=px+1: LET mv=1');
  P.add('IF mv=1 THEN GO SUB {tetest}');
  P.add('IF mv=1 AND ok=1 THEN LET cc=32: GO SUB {tedraw}: LET px=tx: LET cc=' +
    codes.alien + ': GO SUB {tedraw}: BEEP .02,16');
  P.add('IF k$="q" OR k$="7" THEN GO SUB {terot}');
  P.add('LET ft=ft+1');
  P.add('IF k$="a" OR k$="6" OR k$=" " THEN LET ft=' + fall);
  P.add('IF ft<' + fall + ' THEN PAUSE 2: GO TO {teloop}');
  P.add('LET ft=0: LET tx=px: LET ty=py+1: GO SUB {tetest}');
  P.add('IF ok=1 THEN LET cc=32: GO SUB {tedraw}: LET py=py+1: LET cc=' +
    codes.alien + ': GO SUB {tedraw}: GO TO {teloop}');
  /* lerakás */
  P.add('FOR i=1 TO 4: LET cy=py+f(i): LET cx=px+e(i)');
  P.add('IF cy>=1 AND cy<=19 AND cx>=1 AND cx<=10 THEN LET a(cy,cx)=1');
  P.add('NEXT i');
  P.add('LET sc=sc+10: BEEP .08,10');
  P.add('GO SUB {teclear}');
  P.add('IF lg>=' + target + ' THEN GO TO {win}');
  P.add('GO TO {tespawn}');
  P.label('tetest');
  P.add('LET ok=1');
  P.add('FOR i=1 TO 4: LET cx=tx+e(i): LET cy=ty+f(i)');
  P.add('IF cx<1 OR cx>10 OR cy>19 THEN LET ok=0');
  P.add('IF ok=1 AND cy>=1 THEN IF a(cy,cx)=1 THEN LET ok=0');
  P.add('NEXT i: RETURN');
  P.label('tedraw');
  P.add('FOR i=1 TO 4: LET cx=px+e(i): LET cy=py+f(i)');
  P.add('IF cy>=1 AND cy<=19 AND cx>=1 AND cx<=10 THEN PRINT AT cy+1,cx+9; INK 6; PAPER ' +
    p.paper + '; CHR$ cc');
  P.add('NEXT i: RETURN');
  P.label('terot');
  P.add('FOR i=1 TO 4: LET g(i)=e(i): LET h(i)=f(i): NEXT i');
  P.add('LET cc=32: GO SUB {tedraw}');
  P.add('FOR i=1 TO 4: LET e(i)=-h(i): LET f(i)=g(i): NEXT i');
  P.add('LET tx=px: LET ty=py: GO SUB {tetest}');
  P.add('IF ok=0 THEN FOR i=1 TO 4: LET e(i)=g(i): LET f(i)=h(i): NEXT i');
  P.add('IF ok=1 THEN BEEP .03,20');
  P.add('LET cc=' + codes.alien + ': GO SUB {tedraw}: RETURN');
  P.label('teclear');
  P.add('LET rr=19');
  P.label('tecloop');
  P.add('IF rr<1 THEN GO SUB {tewell}: RETURN');
  P.add('LET full=1: FOR c=1 TO 10: IF a(rr,c)=0 THEN LET full=0');
  P.add('NEXT c');
  P.add('IF full=0 THEN LET rr=rr-1: GO TO {tecloop}');
  P.add('LET lg=lg+1: LET sc=sc+100: BEEP .15,28: BEEP .15,33');
  P.add('FOR r=rr TO 2 STEP -1: FOR c=1 TO 10: LET a(r,c)=a(r-1,c): NEXT c: NEXT r');
  P.add('FOR c=1 TO 10: LET a(1,c)=0: NEXT c');
  P.add('GO TO {tecloop}');
  P.label('tewell');
  P.add('FOR r=1 TO 19: LET s$=""');
  P.add('FOR c=1 TO 10: IF a(r,c)=1 THEN LET s$=s$+"#"');
  P.add('IF a(r,c)=0 THEN LET s$=s$+" "');
  P.add('NEXT c: PRINT AT r+1,10; INK 4; PAPER ' + p.paper + '; s$: NEXT r');
  P.add('RETURN');
  endScreen(P, 'MEGVAN A CEL SORSZAM!', 'BETELT A KUT. VEGE');
  udgData(P, ['alien']);
  P.label('tedata');
  [[0,0,1,0,2,0,3,0],[0,0,1,0,0,1,1,1],[0,0,1,0,2,0,1,1],
   [1,0,2,0,0,1,1,1],[0,0,1,0,1,1,2,1],[0,0,0,1,1,1,2,1],
   [2,0,0,1,1,1,2,1]].forEach(function (s) {
    P.add('DATA ' + s.join(','));
  });
  return finish('tetris', p, P);
}

/* ---------------- B4. pacman (pontgyűjtés szellemekkel) ---------------- */
function tplPacman(p0) {
  var p = params(p0, 'PACMAN');
  var ghosts = clampInt(p.raw.ghosts, 2 + Math.floor(p.difficulty / 2), 1, 4);
  var lives = clampInt(p.raw.lives, 3, 1, 9);
  var g = spGrid(32, 17, '.', [
    [7, 2, 5, 'v'], [7, 10, 5, 'v'], [15, 4, 4, 'v'], [15, 11, 4, 'v'],
    [23, 2, 5, 'v'], [23, 10, 5, 'v'], [3, 8, 6, 'h'], [22, 8, 6, 'h'],
    [11, 8, 10, 'h']
  ]);
  g[1][1] = ' '; g[1][30] = '*'; g[15][1] = '*'; g[15][30] = '*';
  g[8][15] = ' '; g[8][16] = ' ';
  var dots = spCountChar(g, '.') + spCountChar(g, '*');
  var P = new Prog();
  var codes = header(P, p, ['hero', 'ghost', 'star'], [
    'QAOP = MOZGAS, EDD MEG A PONTOKAT',
    'CSILLAG = ERo, SZELLEMET ESHETSZ'.toUpperCase(),
    ghosts + ' SZELLEM ULDOZ!'
  ]);
  P.add('DIM m$(17,32): DIM a(4): DIM b(4)');
  P.add('RESTORE {padata}');
  P.add('FOR r=1 TO 17: READ m$(r): NEXT r');
  P.add('LET sc=0: LET lv=' + lives + ': LET dt=' + dots + ': LET pw=0: LET gt=0');
  P.add('FOR r=1 TO 17: PRINT AT r+1,0; INK 1; PAPER ' + p.paper + '; m$(r): NEXT r');
  P.label('pareset');
  P.add('LET px=1: LET py=3');
  P.add('LET a(1)=15: LET b(1)=10: LET a(2)=16: LET b(2)=10: LET a(3)=15: LET b(3)=9: LET a(4)=16: LET b(4)=11');
  P.label('paloop');
  spHud(P, p, '"PONT:";sc;" ELET:";lv;" PONT MARADT:";dt;"  "');
  P.add('PRINT AT py,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
  P.add('FOR i=1 TO ' + ghosts + ': PRINT AT b(i),a(i); INK ' +
    '(pw>0)*5+(pw=0)*3' + '; PAPER ' + p.paper + '; CHR$ ' + codes.ghost + ': NEXT i');
  P.add('LET k$=INKEY$: LET nx=px: LET ny=py');
  P.add('IF k$="o" OR k$="5" THEN LET nx=px-1');
  P.add('IF k$="p" OR k$="8" THEN LET nx=px+1');
  P.add('IF k$="q" OR k$="7" THEN LET ny=py-1');
  P.add('IF k$="a" OR k$="6" THEN LET ny=py+1');
  P.add('IF nx>=0 AND nx<=31 AND ny>=2 AND ny<=18 THEN IF m$(ny-1,nx+1)="#" THEN LET nx=px: LET ny=py');
  P.add('IF nx<>px OR ny<>py THEN PRINT AT py,px; PAPER ' + p.paper + '; " "');
  P.add('LET px=nx: LET py=ny');
  P.add('IF m$(py-1,px+1)="." THEN LET m$(py-1,px+1)=" ": LET dt=dt-1: LET sc=sc+10: BEEP .02,26');
  P.add('IF m$(py-1,px+1)="*" THEN LET m$(py-1,px+1)=" ": LET dt=dt-1: LET sc=sc+50: LET pw=90: BEEP .12,31');
  P.add('IF dt<=0 THEN GO TO {win}');
  P.add('IF pw>0 THEN LET pw=pw-1');
  P.add('GO SUB {pacoll}');
  P.add('LET gt=gt+1: IF gt<' + Math.max(1, 6 - p.difficulty) + ' THEN GO TO {papause}');
  P.add('LET gt=0');
  P.add('FOR i=1 TO ' + ghosts + ': GO SUB {paghost}: NEXT i');
  P.add('GO SUB {pacoll}');
  P.label('papause');
  P.add('PAUSE ' + spPause(p, 6) + ': GO TO {paloop}');
  P.label('paghost');
  P.add('PRINT AT b(i),a(i); INK 1; PAPER ' + p.paper + '; m$(b(i)-1,a(i)+1)');
  P.add('LET sx=SGN(px-a(i)): LET sy=SGN(py-b(i))');
  P.add('IF pw>0 THEN LET sx=-sx: LET sy=-sy');
  P.add('IF RND<.35 THEN LET sx=INT(RND*3)-1: LET sy=0');
  P.add('LET nx=a(i)+sx: LET ny=b(i)');
  P.add('IF sx<>0 AND m$(ny-1,nx+1)<>"#" THEN LET a(i)=nx: RETURN');
  P.add('LET nx=a(i): LET ny=b(i)+sy');
  P.add('IF sy<>0 AND ny>=2 AND ny<=18 THEN IF m$(ny-1,nx+1)<>"#" THEN LET b(i)=ny');
  P.add('RETURN');
  P.label('pacoll');
  P.add('FOR i=1 TO ' + ghosts);
  P.add('IF a(i)=px AND b(i)=py AND pw>0 THEN LET sc=sc+200: LET a(i)=15: LET b(i)=10: BEEP .2,36');
  P.add('IF a(i)=px AND b(i)=py AND pw=0 THEN LET lv=lv-1: BEEP .4,0: IF lv<=0 THEN GO TO {lose}');
  P.add('IF a(i)=px AND b(i)=py AND pw=0 THEN PRINT AT py,px; PAPER ' + p.paper +
    '; " ": GO TO {pareset}');
  P.add('NEXT i: RETURN');
  endScreen(P, 'MINDEN PONT MEGVAN!', 'ELKAPTAK A SZELLEMEK');
  udgData(P, ['hero', 'ghost', 'star']);
  P.label('padata');
  spDataRows(P, spGridRows(g));
  return finish('pacman', p, P);
}

/* ---------------- B5. frogger (béka átkelés) ---------------- */
function tplFrogger(p0) {
  var p = params(p0, 'BEKA ATKELES');
  var lives = clampInt(p.raw.lives, 3, 1, 9);
  var homes = clampInt(p.raw.homes, 4, 2, 4);
  var time = clampInt(p.raw.time, 90, 30, 300);
  /* sávok: 1-6 folyó (y=3..8), 7-12 út (y=10..15) */
  var dirs = [1, -1, 1, -1, 1, -1, -1, 1, -1, 1, -1, 1];
  var slow = [2, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 2];
  var P = new Prog();
  var codes = header(P, p, ['hero', 'car', 'flag'], [
    'QAOP = BEKA MOZGATASA',
    'RONKON AT A FOLYON, AUTOT KERULJ!',
    homes + ' BEKAT JUTTASS HAZA!'
  ]);
  P.add('DIM a(12,3): DIM d(12): DIM e(12): DIM h(4)');
  P.add('RESTORE {frdata}');
  P.add('FOR i=1 TO 12: READ d(i),e(i): NEXT i');
  P.add('FOR i=1 TO 12: FOR j=1 TO 3: LET a(i,j)=(j-1)*11+INT(RND*5): NEXT j: NEXT i');
  P.add('LET sc=0: LET lv=' + lives + ': LET hm=0: LET tm=' + time + ': LET tk=0');
  P.label('frreset');
  P.add('LET px=15: LET py=16');
  P.label('frloop');
  spHud(P, p, '"PONT:";sc;" ELET:";lv;" HAZA:";hm;"/' + homes + ' IDO:";tm;"  "');
  P.add('PRINT AT 2,0; PAPER 4; "                               "');
  P.add('FOR i=1 TO ' + homes + ': PRINT AT 2,2+(i-1)*8; INK 6; PAPER 4; CHR$ ' +
    codes.flag + ': NEXT i');
  P.add('FOR i=1 TO 4: IF h(i)=1 THEN PRINT AT 2,2+(i-1)*8; INK 2; PAPER 4; CHR$ ' +
    codes.hero);
  P.add('NEXT i');
  P.add('IF ' + homes + '<4 THEN PRINT AT 2,26; PAPER 4; "     "');
  P.add('FOR r=3 TO 8: PRINT AT r,0; PAPER 1; "                               ": NEXT r');
  P.add('PRINT AT 9,0; PAPER 4; "                               "');
  P.add('FOR r=10 TO 15: PRINT AT r,0; PAPER 0; INK 7; " - - - - - - - - - - - - - - -": NEXT r');
  P.add('PRINT AT 16,0; PAPER 4; "                               "');
  P.add('FOR i=1 TO 12: LET ly=i+2: IF i>6 THEN LET ly=i+3');
  P.add('FOR j=1 TO 3: IF i<=6 AND a(i,j)>=0 AND a(i,j)<=28 THEN PRINT AT ly,a(i,j); INK 6; PAPER 1; "===="');
  P.add('IF i>6 AND a(i,j)>=0 AND a(i,j)<=30 THEN PRINT AT ly,a(i,j); INK 2; PAPER 0; CHR$ ' + codes.car + ';CHR$ ' + codes.car);
  P.add('NEXT j: NEXT i');
  P.add('PRINT AT py,px; INK 4; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
  P.add('LET k$=INKEY$');
  P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<31 THEN LET px=px+1');
  P.add('IF (k$="q" OR k$="7") AND py>2 THEN LET py=py-1: LET sc=sc+5');
  P.add('IF (k$="a" OR k$="6") AND py<16 THEN LET py=py+1');
  P.add('LET tk=tk+1');
  P.add('IF tk-10*INT(tk/10)=0 THEN LET tm=tm-1');
  P.add('IF tm<=0 THEN GO TO {lose}');
  /* sávobjektumok mozgatása */
  P.add('FOR i=1 TO 12: LET mv=1');
  P.add('IF e(i)=2 AND tk-2*INT(tk/2)=1 THEN LET mv=0');
  P.add('FOR j=1 TO 3: IF mv=1 THEN LET a(i,j)=a(i,j)+d(i)');
  P.add('IF a(i,j)>28 THEN LET a(i,j)=0');
  P.add('IF a(i,j)<0 THEN LET a(i,j)=28');
  P.add('NEXT j: NEXT i');
  /* célba érés */
  P.add('IF py=2 THEN GO SUB {frhome}');
  /* folyó: rönkön kell állni, sodor */
  P.add('IF py>=3 AND py<=8 THEN GO SUB {frriver}');
  /* út: autó üt */
  P.add('IF py>=10 AND py<=15 THEN GO SUB {frroad}');
  P.add('IF px<0 OR px>31 THEN GO SUB {frdie}');
  P.add('PAUSE ' + Math.max(1, spPause(p, 8) - p.difficulty));
  P.add('GO TO {frloop}');
  P.label('frhome');
  P.add('LET slot=0');
  P.add('FOR i=1 TO ' + homes + ': IF ABS(px-(2+(i-1)*8))<=1 AND h(i)=0 THEN LET slot=i');
  P.add('NEXT i');
  P.add('IF slot=0 THEN GO SUB {frdie}: RETURN');
  P.add('LET h(slot)=1: LET hm=hm+1: LET sc=sc+200+tm: BEEP .15,24: BEEP .2,31');
  P.add('IF hm>=' + homes + ' THEN GO TO {win}');
  P.add('LET px=15: LET py=16: RETURN');
  P.label('frriver');
  P.add('LET i=py-2: LET on=0');
  P.add('FOR j=1 TO 3: IF px>=a(i,j) AND px<=a(i,j)+3 THEN LET on=1');
  P.add('NEXT j');
  P.add('IF on=0 THEN GO SUB {frdie}: RETURN');
  P.add('LET mv=1: IF e(i)=2 AND tk-2*INT(tk/2)=1 THEN LET mv=0');
  P.add('IF mv=1 THEN LET px=px+d(i)');
  P.add('RETURN');
  P.label('frroad');
  P.add('LET i=py-3');
  P.add('FOR j=1 TO 3: IF px>=a(i,j) AND px<=a(i,j)+1 THEN LET j=3: GO SUB {frdie}');
  P.add('NEXT j: RETURN');
  P.label('frdie');
  P.add('LET lv=lv-1: BEEP .4,0: BEEP .4,3');
  P.add('IF lv<=0 THEN GO TO {lose}');
  P.add('LET px=15: LET py=16: RETURN');
  endScreen(P, 'MINDEN BEKA HAZAERT!', 'A BEKAKNAK VEGE');
  udgData(P, ['hero', 'car', 'flag']);
  P.label('frdata');
  dirs.forEach(function (d, i) { P.add('DATA ' + d + ',' + slow[i]); });
  return finish('frogger', p, P);
}

/* ---------------- B6. urlovo (függőleges űrlövöldözős) ---------------- */
function tplShooter(p0) {
  var p = params(p0, 'URLOVO');
  var kills = clampInt(p.raw.kills, 16, 4, 60);
  var lives = clampInt(p.raw.lives, 3, 1, 9);
  var P = new Prog();
  var codes = header(P, p, ['ship', 'alien', 'star'], [
    'O/P = MOZGAS, SPACE = TUZ',
    'LOJ LE ' + kills + ' IDEGENT!',
    'KERULD A BOMBAAKAT ES AZ IDEGENEKET!'
  ]);
  P.add('DIM a(8): DIM b(8): DIM c(8): DIM s(16): DIM t(16)');
  P.add('LET px=15: LET sc=0: LET lv=' + lives + ': LET kl=0: LET tk=0');
  P.add('LET bx=0: LET by=0: LET bf=0: LET ex=0: LET ey=0: LET ef=0');
  P.add('FOR i=1 TO 16: LET s(i)=INT(RND*32): LET t(i)=1+INT(RND*20): NEXT i');
  P.label('urloop');
  spHud(P, p, '"PONT:";sc;" ELET:";lv;" LOVES:";kl;"/' + kills + '  "');
  P.add('FOR i=1 TO 16: PRINT AT t(i),s(i); PAPER ' + p.paper + '; " ": LET t(i)=t(i)+1');
  P.add('IF t(i)>20 THEN LET t(i)=1: LET s(i)=INT(RND*32)');
  P.add('PRINT AT t(i),s(i); INK 7; PAPER ' + p.paper + '; ".": NEXT i');
  P.add('PRINT AT 21,px; PAPER ' + p.paper + '; " "');
  P.add('LET k$=INKEY$');
  P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<31 THEN LET px=px+1');
  P.add('IF k$=" " AND bf=0 THEN LET bf=1: LET bx=px: LET by=20: BEEP .05,32');
  P.add('PRINT AT 21,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.ship);
  P.add('IF bf=1 THEN PRINT AT by,bx; PAPER ' + p.paper + '; " ": LET by=by-2');
  P.add('IF bf=1 AND by<1 THEN LET bf=0');
  P.add('IF bf=1 THEN GO SUB {urhit}');
  P.add('IF bf=1 THEN PRINT AT by,bx; INK 6; PAPER ' + p.paper + '; "!"');
  P.add('IF ef=1 THEN PRINT AT ey,ex; PAPER ' + p.paper + '; " ": LET ey=ey+1');
  P.add('IF ef=1 AND ey=21 AND ex=px THEN LET ef=0: GO SUB {urdie}');
  P.add('IF ef=1 AND ey>21 THEN LET ef=0');
  P.add('IF ef=1 THEN PRINT AT ey,ex; INK 2; PAPER ' + p.paper + '; "*"');
  P.add('LET tk=tk+1');
  P.add('IF tk-6*INT(tk/6)=0 AND RND<.8 THEN GO SUB {urspawn}');
  P.add('IF tk-' + Math.max(2, 7 - p.difficulty) + '*INT(tk/' +
    Math.max(2, 7 - p.difficulty) + ')=0 THEN GO SUB {urmove}');
  P.add('FOR i=1 TO 8: IF c(i)=1 THEN PRINT AT b(i),a(i); INK 4; PAPER ' +
    p.paper + '; CHR$ ' + codes.alien);
  P.add('NEXT i');
  P.add('PAUSE ' + spPause(p, 6));
  P.add('GO TO {urloop}');
  P.label('urspawn');
  P.add('FOR i=1 TO 8: IF c(i)=0 THEN LET c(i)=1: LET a(i)=INT(RND*32): LET b(i)=1: LET i=8');
  P.add('NEXT i: RETURN');
  P.label('urmove');
  P.add('FOR i=1 TO 8: IF c(i)=1 THEN PRINT AT b(i),a(i); PAPER ' + p.paper + '; " "');
  P.add('IF c(i)=1 THEN LET b(i)=b(i)+1: LET a(i)=a(i)+INT(RND*3)-1');
  P.add('IF c(i)=1 AND a(i)<0 THEN LET a(i)=0');
  P.add('IF c(i)=1 AND a(i)>31 THEN LET a(i)=31');
  P.add('IF c(i)=1 AND b(i)>=21 THEN LET c(i)=0: GO SUB {urdie}');
  P.add('IF c(i)=1 AND ef=0 AND RND<' + (0.08 + p.difficulty * 0.05).toFixed(2) +
    ' THEN LET ef=1: LET ex=a(i): LET ey=b(i)+1');
  P.add('NEXT i: RETURN');
  P.label('urhit');
  P.add('FOR i=1 TO 8');
  P.add('IF c(i)=1 AND a(i)=bx AND ABS(b(i)-by)<=1 THEN LET c(i)=0: LET bf=0: LET kl=kl+1: LET sc=sc+100: PRINT AT b(i),a(i); PAPER ' + p.paper + '; " ": BEEP .12,36');
  P.add('NEXT i');
  P.add('IF kl>=' + kills + ' THEN GO TO {win}');
  P.add('RETURN');
  P.label('urdie');
  P.add('LET lv=lv-1: BEEP .4,0');
  P.add('IF lv<=0 THEN GO TO {lose}');
  P.add('RETURN');
  endScreen(P, 'MEGTISZTITOTTAD AZ URT!', 'AZ IDEGENEK ATJUTOTTAK');
  udgData(P, ['ship', 'alien', 'star']);
  return finish('urlovo', p, P);
}

/* ---------------- B7. tank (tankcsata) ---------------- */
function tplTank(p0) {
  var p = params(p0, 'TANKCSATA');
  var tanks = clampInt(p.raw.tanks, 3, 1, 4);
  var ehp = clampInt(p.raw.enemyHp, 1 + Math.floor(p.difficulty / 2), 1, 5);
  var hp0 = clampInt(p.raw.hp, 10, 3, 30);
  var g = spGrid(32, 17, ' ', [
    [6, 3, 5, 'h'], [20, 3, 5, 'h'], [6, 12, 5, 'h'], [20, 12, 5, 'h'],
    [15, 6, 5, 'v'], [4, 7, 3, 'v'], [27, 7, 3, 'v']
  ]);
  var P = new Prog();
  var codes = header(P, p, ['car', 'alien'], [
    'QAOP = MOZGAS, SPACE = TUZ',
    'LODD KI A ' + tanks + ' ELLENSEGES TANKOT!',
    'A FAL VED A LOVEDek ELLEN'.toUpperCase()
  ]);
  P.add('DIM m$(17,32): DIM a(4): DIM b(4): DIM c(4)');
  P.add('RESTORE {tndata}');
  P.add('FOR r=1 TO 17: READ m$(r): NEXT r');
  P.add('LET px=2: LET py=10: LET dx=1: LET dy=0: LET hp=' + hp0 + ': LET kl=0: LET tk=0');
  P.add('LET bx=0: LET by=0: LET bf=0: LET ex=0: LET ey=0: LET ef=0: LET edx=0: LET edy=0');
  P.add('FOR i=1 TO ' + tanks + ': LET a(i)=26+i: LET b(i)=3+i*3: LET c(i)=' + ehp + ': NEXT i');
  P.add('FOR r=1 TO 17: PRINT AT r+1,0; INK 2; PAPER ' + p.paper + '; m$(r): NEXT r');
  P.label('tnloop');
  spHud(P, p, '"HP:";hp;" KILOVE:";kl;"/' + tanks + '   "');
  P.add('PRINT AT py,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.car);
  P.add('FOR i=1 TO ' + tanks + ': IF c(i)>0 THEN PRINT AT b(i),a(i); INK 2; PAPER ' +
    p.paper + '; CHR$ ' + codes.alien);
  P.add('NEXT i');
  P.add('LET k$=INKEY$: LET nx=px: LET ny=py');
  P.add('IF k$="o" OR k$="5" THEN LET nx=px-1: LET dx=-1: LET dy=0');
  P.add('IF k$="p" OR k$="8" THEN LET nx=px+1: LET dx=1: LET dy=0');
  P.add('IF k$="q" OR k$="7" THEN LET ny=py-1: LET dy=-1: LET dx=0');
  P.add('IF k$="a" OR k$="6" THEN LET ny=py+1: LET dy=1: LET dx=0');
  P.add('IF nx>=0 AND nx<=31 AND ny>=2 AND ny<=18 THEN IF m$(ny-1,nx+1)="#" THEN LET nx=px: LET ny=py');
  P.add('IF nx<>px OR ny<>py THEN PRINT AT py,px; PAPER ' + p.paper + '; " "');
  P.add('LET px=nx: LET py=ny');
  P.add('IF k$=" " AND bf=0 THEN LET bf=1: LET bx=px+dx: LET by=py+dy: LET bdx=dx: LET bdy=dy: BEEP .06,20');
  P.add('IF bf=1 THEN GO SUB {tnbullet}');
  P.add('IF ef=1 THEN GO SUB {tnebullet}');
  P.add('LET tk=tk+1');
  P.add('IF tk<' + Math.max(2, 8 - p.difficulty) + ' THEN GO TO {tnpause}');
  P.add('LET tk=0: GO SUB {tnenemy}');
  P.label('tnpause');
  P.add('PAUSE ' + spPause(p, 6) + ': GO TO {tnloop}');
  P.label('tnbullet');
  P.add('IF bx<0 OR bx>31 OR by<2 OR by>18 THEN LET bf=0: RETURN');
  P.add('PRINT AT by,bx; PAPER ' + p.paper + '; " "');
  P.add('IF m$(by-1,bx+1)="#" THEN LET bf=0: BEEP .05,8: RETURN');
  P.add('FOR i=1 TO ' + tanks);
  P.add('IF c(i)>0 AND a(i)=bx AND b(i)=by THEN LET c(i)=c(i)-1: LET bf=0: BEEP .15,30');
  P.add('IF c(i)=0 AND a(i)=bx AND b(i)=by AND bf=0 THEN LET kl=kl+1: LET a(i)=-9: PRINT AT by,bx; PAPER ' + p.paper + '; " "');
  P.add('NEXT i');
  P.add('IF kl>=' + tanks + ' THEN GO TO {win}');
  P.add('IF bf=0 THEN RETURN');
  P.add('PRINT AT by,bx; INK 6; PAPER ' + p.paper + '; "*"');
  P.add('LET bx=bx+bdx: LET by=by+bdy: RETURN');
  P.label('tnebullet');
  P.add('IF ex<0 OR ex>31 OR ey<2 OR ey>18 THEN LET ef=0: RETURN');
  P.add('PRINT AT ey,ex; PAPER ' + p.paper + '; " "');
  P.add('IF m$(ey-1,ex+1)="#" THEN LET ef=0: RETURN');
  P.add('IF ex=px AND ey=py THEN LET ef=0: LET hp=hp-2: BEEP .3,4: IF hp<=0 THEN GO TO {lose}');
  P.add('IF ef=0 THEN RETURN');
  P.add('PRINT AT ey,ex; INK 2; PAPER ' + p.paper + '; "*"');
  P.add('LET ex=ex+edx: LET ey=ey+edy: RETURN');
  P.label('tnenemy');
  P.add('FOR i=1 TO ' + tanks + ': IF c(i)<=0 THEN GO TO {tnnext}');
  P.add('PRINT AT b(i),a(i); PAPER ' + p.paper + '; " "');
  P.add('LET sx=SGN(px-a(i)): LET sy=SGN(py-b(i))');
  P.add('IF RND<.4 THEN LET sx=INT(RND*3)-1: LET sy=0');
  P.add('LET nx=a(i)+sx: LET ny=b(i)');
  P.add('IF sx<>0 AND m$(ny-1,nx+1)<>"#" THEN LET a(i)=nx: GO TO {tnfire}');
  P.add('LET nx=a(i): LET ny=b(i)+sy');
  P.add('IF sy<>0 AND ny>=2 AND ny<=18 THEN IF m$(ny-1,nx+1)<>"#" THEN LET b(i)=ny');
  P.label('tnfire');
  P.add('IF ef=0 AND (a(i)=px OR b(i)=py) AND RND<.7 THEN LET ef=1: LET ex=a(i)+SGN(px-a(i)): LET ey=b(i)+SGN(py-b(i)): LET edx=SGN(px-a(i)): LET edy=SGN(py-b(i)): BEEP .05,14');
  P.add('IF ABS(a(i)-px)+ABS(b(i)-py)<=1 THEN LET hp=hp-1: BEEP .2,2: IF hp<=0 THEN GO TO {lose}');
  P.label('tnnext');
  P.add('NEXT i: RETURN');
  endScreen(P, 'MINDEN TANK KILOVE!', 'A TANKOD MEGSEMMISULT');
  udgData(P, ['car', 'alien']);
  P.label('tndata');
  spDataRows(P, spGridRows(g));
  return finish('tank', p, P);
}

/* ---------------- B8. tengeralattjaro ---------------- */
function tplTengeralattjaro(p0) {
  var p = params(p0, 'TENGERALATTJARO');
  var ships = clampInt(p.raw.ships, 3, 1, 10);
  var oxy = clampInt(p.raw.oxygen, 120, 40, 400);
  var P = new Prog();
  var codes = header(P, p, ['ship', 'alien'], [
    'QAOP = MOZGAS, SPACE = TORPEDO FEL',
    'SULLYESZD EL A ' + ships + ' HAJOT!',
    'LEVEGo A FELSZINEN, VIGYAZZ A BOMBARA'.toUpperCase()
  ]);
  P.add('DIM a(6): DIM b(6)');
  P.add('LET px=15: LET py=14: LET hp=10: LET ox=' + oxy + ': LET sk=0: LET tk=0');
  P.add('LET sx=4: LET sd=1: LET tx=0: LET ty=0: LET tf=0');
  P.add('LET cx=0: LET cy=0: LET cf=0');
  P.add('FOR i=1 TO 6: LET a(i)=3+INT(RND*26): LET b(i)=8+INT(RND*11): NEXT i');
  P.label('tgloop');
  spHud(P, p, '"HP:";hp;" LEVEGO:";ox;" HAJO:";sk;"/' + ships + ' MELYS:";(py-4)*10;"  "');
  P.add('PRINT AT 2,0; PAPER 5; INK 7; "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~"');
  P.add('PRINT AT 3,0; PAPER 5; "                               "');
  P.add('FOR r=4 TO 20: PRINT AT r,0; PAPER 1; "                               ": NEXT r');
  P.add('PRINT AT 21,0; PAPER 6; "                               "');
  P.add('PRINT AT 3,sx; INK 2; PAPER 5; "<==Hajo==>"'.toUpperCase());
  P.add('FOR i=1 TO 6: PRINT AT b(i),a(i); INK 2; PAPER 1; CHR$ ' + codes.alien + ': NEXT i');
  P.add('PRINT AT py,px; INK 6; PAPER 1; CHR$ ' + codes.ship);
  P.add('LET k$=INKEY$');
  P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<31 THEN LET px=px+1');
  P.add('IF (k$="q" OR k$="7") AND py>5 THEN LET py=py-1');
  P.add('IF (k$="a" OR k$="6") AND py<20 THEN LET py=py+1');
  P.add('IF k$=" " AND tf=0 THEN LET tf=1: LET tx=px: LET ty=py-1: BEEP .08,28');
  P.add('IF tf=1 THEN LET ty=ty-1');
  P.add('IF tf=1 AND ty<=3 THEN LET tf=0: GO SUB {tgship}');
  P.add('IF tf=1 THEN PRINT AT ty,tx; INK 7; PAPER 1; "!"');
  P.add('LET tk=tk+1');
  P.add('IF tk-3*INT(tk/3)=0 THEN LET sx=sx+sd');
  P.add('IF sx>21 THEN LET sd=-1');
  P.add('IF sx<0 THEN LET sd=1: LET sx=0');
  P.add('IF cf=0 AND RND<' + (0.05 + p.difficulty * 0.04).toFixed(2) +
    ' THEN LET cf=1: LET cx=sx+5: LET cy=4');
  P.add('IF cf=1 THEN LET cy=cy+1: PRINT AT cy,cx; INK 2; PAPER 1; "*"');
  P.add('IF cf=1 AND cy=py AND ABS(cx-px)<=1 THEN LET cf=0: LET hp=hp-3: BEEP .4,2');
  P.add('IF cf=1 AND cy>=20 THEN LET cf=0: BEEP .2,6');
  P.add('FOR i=1 TO 6: IF a(i)=px AND b(i)=py THEN LET hp=hp-2: LET a(i)=3+INT(RND*26): LET b(i)=8+INT(RND*11): BEEP .3,4');
  P.add('NEXT i');
  P.add('IF py<=6 THEN LET ox=ox+3: IF ox>' + oxy + ' THEN LET ox=' + oxy);
  P.add('IF py>6 THEN LET ox=ox-1');
  P.add('IF hp<=0 OR ox<=0 THEN GO TO {lose}');
  P.add('PAUSE ' + spPause(p, 7) + ': GO TO {tgloop}');
  P.label('tgship');
  P.add('IF tx>=sx AND tx<=sx+10 THEN LET sk=sk+1: BEEP .3,12: BEEP .4,6: LET sx=INT(RND*10): LET sd=1');
  P.add('IF sk>=' + ships + ' THEN GO TO {win}');
  P.add('RETURN');
  endScreen(P, 'MINDEN HAJO ELSULLYEDT!', 'A TENGERALATTJARO ODALETT');
  udgData(P, ['ship', 'alien']);
  return finish('tengeralattjaro', p, P);
}

/* ---------------- B9. vonatos (vonat szimulátor) ---------------- */
function tplVonat(p0) {
  var p = params(p0, 'VONAT SZIMULATOR');
  var stations = clampInt(p.raw.stations, 4, 2, 8);
  var leg = clampInt(p.raw.distance, 300, 120, 900);
  var time = clampInt(p.raw.time, 240, 80, 600);
  var names = ['ALFA', 'BETA', 'GAMMA', 'DELTA', 'ZETA', 'ETA', 'THETA', 'OMEGA'];
  var P = new Prog();
  var codes = header(P, p, ['car', 'flag'], [
    'Q = GAZ FEL, A = FEK',
    'ALLJ MEG PONTOSAN AZ ALLOMASON!',
    stations + ' ALLOMAS, IDORE ERJ ODA!'
  ]);
  P.add('DIM d(' + stations + '): DIM n$(' + stations + ',6)');
  P.add('RESTORE {vndata}');
  P.add('FOR i=1 TO ' + stations + ': READ d(i),n$(i): NEXT i');
  P.add('LET st=1: LET di=d(1): LET sp=0: LET th=0: LET tm=' + time +
    ': LET ps=0: LET sc=0: LET tk=0');
  P.label('vnloop');
  spHud(P, p, '"SEB:";sp*5;" KM/H GAZ:";th;" IDO:";tm;"  "');
  P.add('PRINT AT 1,0; INK ' + p.accent + '; PAPER ' + p.paper +
    '; "KOVETKEZO: ";n$(st);" TAV:";di;" M   "');
  P.add('PRINT AT 2,0; INK 7; PAPER ' + p.paper + '; "UTAS:";ps;" PONT:";sc;" ALLOMAS:";st;"/' + stations + '  "');
  P.add('FOR r=4 TO 13: PRINT AT r,0; PAPER 5; "                               ": NEXT r');
  P.add('FOR i=1 TO 5: LET tx=(i*7+di-32*INT((i*7+di)/32)): PRINT AT 12,tx; INK 4; PAPER 5; CHR$ 143: PRINT AT 13,tx; INK 2; PAPER 5; "|": NEXT i');
  P.add('FOR r=14 TO 17: PRINT AT r,0; PAPER 4; "                               ": NEXT r');
  P.add('PRINT AT 18,0; INK 7; PAPER 0; "==============================="');
  P.add('PRINT AT 19,0; INK 6; PAPER 0; "+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-"');
  P.add('IF di<28 THEN GO SUB {vnstation}');
  P.add('PRINT AT 16,2; INK 2; PAPER 4; CHR$ ' + codes.car + ';"[====][====][====]"');
  P.add('PRINT AT 17,2; INK 0; PAPER 4; "o-o-o-o-o-o-o-o-o-o"');
  P.add('LET k$=INKEY$');
  P.add('IF (k$="q" OR k$="7") AND th<5 THEN LET th=th+1: BEEP .04,16+th*2');
  P.add('IF (k$="a" OR k$="6") AND th>-3 THEN LET th=th-1: BEEP .04,10');
  P.add('IF sp<th*2 THEN LET sp=sp+1');
  P.add('IF sp>th*2 THEN LET sp=sp-1');
  P.add('IF th<0 AND sp>0 THEN LET sp=sp+th');
  P.add('IF sp<0 THEN LET sp=0');
  P.add('IF sp>12 THEN LET sp=12');
  P.add('LET di=di-sp');
  P.add('LET tk=tk+1: IF tk-8*INT(tk/8)=0 THEN LET tm=tm-1');
  P.add('IF tm<=0 THEN GO TO {lose}');
  P.add('IF di<-18 THEN GO TO {lose}');
  P.add('IF sp=0 AND ABS(di)<=6 THEN GO SUB {vnarrive}');
  P.add('IF sp>0 THEN BEEP .02,8+sp');
  P.add('PAUSE ' + spPause(p, 8) + ': GO TO {vnloop}');
  P.label('vnstation');
  P.add('LET sx=14+INT(di/2)');
  P.add('IF sx<0 THEN LET sx=0');
  P.add('IF sx>22 THEN LET sx=22');
  P.add('PRINT AT 11,sx; INK 2; PAPER 5; CHR$ ' + codes.flag + ';" ";n$(st)');
  P.add('PRINT AT 12,sx; INK 0; PAPER 7; "[ALLOMAS]"');
  P.add('PRINT AT 13,sx; INK 0; PAPER 7; "| | | | |"');
  P.add('PRINT AT 17,sx; INK 7; PAPER 0; "======="');
  P.add('RETURN');
  P.label('vnarrive');
  P.add('LET ps=ps+10+INT(RND*30): LET sc=sc+100-ABS(di)*10+tm');
  P.add('BEEP .2,19: BEEP .2,24: BEEP .4,28');
  P.add('PRINT AT 8,6; INK 2; PAPER 6; FLASH 1; "MEGERKEZTEL: ";n$(st)');
  P.add('PAUSE 80');
  P.add('LET st=st+1');
  P.add('IF st>' + stations + ' THEN GO TO {win}');
  P.add('LET di=d(st): LET th=0: RETURN');
  endScreen(P, 'MINDEN ALLOMAS KESZ, MENETREND OK!', 'LEKESTED VAGY TULFUTOTTAL');
  udgData(P, ['car', 'flag']);
  P.label('vndata');
  for (var vi = 0; vi < stations; vi++) {
    P.add('DATA ' + (leg + vi * 40) + ',"' + names[vi] + '"');
  }
  return finish('vonatos', p, P);
}

/* ---------------- B10. repuloharc (repülős harci) ---------------- */
function tplRepuloharc(p0) {
  var p = params(p0, 'REPULOHARC');
  var kills = clampInt(p.raw.kills, 8, 3, 40);
  var hp0 = clampInt(p.raw.hp, 10, 3, 30);
  var P = new Prog();
  var codes = header(P, p, ['plane', 'alien'], [
    'QAOP = REPULo MOZGATASA'.toUpperCase(),
    'SPACE = TUZ. LOJ LE ' + kills + ' ELLENFELET!',
    'KERULD A LOVEDekEKET ES AZ UTKOZEST'.toUpperCase()
  ]);
  P.add('DIM a(4): DIM b(4): DIM c(4): DIM s(12): DIM t(12)');
  P.add('LET px=4: LET py=11: LET hp=' + hp0 + ': LET kl=0: LET sc=0: LET tk=0');
  P.add('LET bx=0: LET by=0: LET bf=0: LET ex=0: LET ey=0: LET ef=0');
  P.add('FOR i=1 TO 12: LET s(i)=INT(RND*32): LET t(i)=2+INT(RND*18): NEXT i');
  P.label('rploop');
  spHud(P, p, '"HP:";hp;" LOVES:";kl;"/' + kills + ' PONT:";sc;"  "');
  P.add('FOR i=1 TO 12: PRINT AT t(i),s(i); PAPER 5; " ": LET s(i)=s(i)-1');
  P.add('IF s(i)<0 THEN LET s(i)=31: LET t(i)=2+INT(RND*18)');
  P.add('PRINT AT t(i),s(i); INK 7; PAPER 5; "~": NEXT i');
  P.add('FOR r=20 TO 21: PRINT AT r,0; PAPER 4; "                               ": NEXT r');
  P.add('PRINT AT py,px; PAPER 5; " "');
  P.add('LET k$=INKEY$');
  P.add('IF (k$="o" OR k$="5") AND px>0 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<20 THEN LET px=px+1');
  P.add('IF (k$="q" OR k$="7") AND py>2 THEN LET py=py-1');
  P.add('IF (k$="a" OR k$="6") AND py<19 THEN LET py=py+1');
  P.add('IF k$=" " AND bf=0 THEN LET bf=1: LET bx=px+1: LET by=py: BEEP .05,30');
  P.add('PRINT AT py,px; INK 2; PAPER 5; CHR$ ' + codes.plane);
  P.add('IF bf=1 THEN PRINT AT by,bx; PAPER 5; " ": LET bx=bx+2');
  P.add('IF bf=1 AND bx>31 THEN LET bf=0');
  P.add('IF bf=1 THEN GO SUB {rphit}');
  P.add('IF bf=1 THEN PRINT AT by,bx; INK 6; PAPER 5; "-"');
  P.add('IF ef=1 THEN PRINT AT ey,ex; PAPER 5; " ": LET ex=ex-2');
  P.add('IF ef=1 AND ex<0 THEN LET ef=0');
  P.add('IF ef=1 AND ABS(ex-px)<=1 AND ey=py THEN LET ef=0: LET hp=hp-2: BEEP .3,4');
  P.add('IF ef=1 THEN PRINT AT ey,ex; INK 2; PAPER 5; "-"');
  P.add('LET tk=tk+1');
  P.add('IF tk-9*INT(tk/9)=0 THEN GO SUB {rpspawn}');
  P.add('IF tk-' + Math.max(2, 6 - p.difficulty) + '*INT(tk/' +
    Math.max(2, 6 - p.difficulty) + ')=0 THEN GO SUB {rpmove}');
  P.add('FOR i=1 TO 4: IF c(i)=1 THEN PRINT AT b(i),a(i); INK 0; PAPER 5; CHR$ ' + codes.alien);
  P.add('NEXT i');
  P.add('IF hp<=0 THEN GO TO {lose}');
  P.add('PAUSE ' + spPause(p, 6) + ': GO TO {rploop}');
  P.label('rpspawn');
  P.add('FOR i=1 TO 4: IF c(i)=0 THEN LET c(i)=1: LET a(i)=31: LET b(i)=2+INT(RND*18): LET i=4');
  P.add('NEXT i: RETURN');
  P.label('rpmove');
  P.add('FOR i=1 TO 4: IF c(i)=1 THEN PRINT AT b(i),a(i); PAPER 5; " "');
  P.add('IF c(i)=1 THEN LET a(i)=a(i)-1: LET b(i)=b(i)+SGN(py-b(i))*(RND<.4)');
  P.add('IF c(i)=1 AND b(i)<2 THEN LET b(i)=2');
  P.add('IF c(i)=1 AND b(i)>19 THEN LET b(i)=19');
  P.add('IF c(i)=1 AND a(i)<0 THEN LET c(i)=0');
  P.add('IF c(i)=1 AND a(i)=px AND b(i)=py THEN LET c(i)=0: LET hp=hp-3: BEEP .4,2');
  P.add('IF c(i)=1 AND ef=0 AND RND<' + (0.06 + p.difficulty * 0.05).toFixed(2) +
    ' THEN LET ef=1: LET ex=a(i)-1: LET ey=b(i)');
  P.add('NEXT i: RETURN');
  P.label('rphit');
  P.add('FOR i=1 TO 4');
  P.add('IF c(i)=1 AND ABS(a(i)-bx)<=1 AND b(i)=by THEN LET c(i)=0: LET bf=0: LET kl=kl+1: LET sc=sc+150: PRINT AT b(i),a(i); PAPER 5; " ": BEEP .15,34');
  P.add('NEXT i');
  P.add('IF kl>=' + kills + ' THEN GO TO {win}');
  P.add('RETURN');
  endScreen(P, 'TE VAGY AZ EG URA!', 'LELOTTEK. VEGE A HARCNAK');
  udgData(P, ['plane', 'alien']);
  return finish('repuloharc', p, P);
}

/* ---------------- B11. dungeon (kazamata) ---------------- */
function tplDungeon(p0) {
  var p = params(p0, 'KAZAMATA');
  var treasures = clampInt(p.raw.treasures, 5, 2, 10);
  var monsters = clampInt(p.raw.monsters, 2 + Math.floor(p.difficulty / 2), 1, 4);
  var hp0 = clampInt(p.raw.hp, 12, 5, 40);
  var g = spGrid(32, 17, ' ', [
    [8, 2, 6, 'v'], [8, 10, 5, 'v'], [16, 4, 4, 'v'], [16, 11, 4, 'v'],
    [24, 2, 6, 'v'], [24, 10, 5, 'v'], [3, 8, 4, 'h'], [25, 8, 4, 'h']
  ]);
  var spots = [[3, 2], [12, 3], [20, 2], [29, 4], [5, 13], [13, 14],
    [21, 13], [29, 14], [12, 8], [20, 8]];
  for (var ti = 0; ti < treasures; ti++) g[spots[ti][1]][spots[ti][0]] = '*';
  [[6, 6], [14, 12], [22, 6], [28, 11], [10, 14]].forEach(function (s) {
    if (g[s[1]][s[0]] === ' ') g[s[1]][s[0]] = '^';
  });
  [[4, 14], [28, 2]].forEach(function (s) {
    if (g[s[1]][s[0]] === ' ') g[s[1]][s[0]] = '+';
  });
  g[8][30] = 'E';
  var P = new Prog();
  var codes = header(P, p, ['hero', 'ghost', 'star', 'flag'], [
    'QAOP = MOZGAS, SPACE = TAMADAS',
    'GYUJTS ' + treasures + ' KINCSET, AZTAN KI A ZASZLON!',
    'CSAPDA ^, ITAL +, SZORNY ULDOZ'
  ]);
  P.add('DIM m$(17,32): DIM a(4): DIM b(4): DIM c(4)');
  P.add('RESTORE {dudata}');
  P.add('FOR r=1 TO 17: READ m$(r): NEXT r');
  P.add('LET px=1: LET py=3: LET hp=' + hp0 + ': LET tr=0: LET tk=0: LET cd=0');
  P.add('FOR i=1 TO ' + monsters + ': LET a(i)=13+i*3: LET b(i)=10: LET c(i)=2: NEXT i');
  P.add('FOR r=1 TO 17: PRINT AT r+1,0; INK 3; PAPER ' + p.paper + '; m$(r): NEXT r');
  P.label('duloop');
  spHud(P, p, '"HP:";hp;" Kincs:";tr;"/' + treasures + '   "'.toUpperCase());
  P.add('PRINT AT 19,0; INK ' + p.accent + '; PAPER ' + p.paper +
    '; "SPACE=TAMADAS MELLETTE LEVO SZORNYRE"');
  P.add('PRINT AT py,px; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
  P.add('FOR i=1 TO ' + monsters + ': IF c(i)>0 THEN PRINT AT b(i),a(i); INK 2; PAPER ' +
    p.paper + '; CHR$ ' + codes.ghost);
  P.add('NEXT i');
  P.add('LET k$=INKEY$: LET nx=px: LET ny=py');
  P.add('IF k$="o" OR k$="5" THEN LET nx=px-1');
  P.add('IF k$="p" OR k$="8" THEN LET nx=px+1');
  P.add('IF k$="q" OR k$="7" THEN LET ny=py-1');
  P.add('IF k$="a" OR k$="6" THEN LET ny=py+1');
  P.add('IF nx>=0 AND nx<=31 AND ny>=2 AND ny<=18 THEN IF m$(ny-1,nx+1)="#" THEN LET nx=px: LET ny=py');
  P.add('IF nx<>px OR ny<>py THEN PRINT AT py,px; INK 3; PAPER ' + p.paper + '; m$(py-1,px+1)');
  P.add('LET px=nx: LET py=ny');
  P.add('IF m$(py-1,px+1)="*" THEN LET m$(py-1,px+1)=" ": LET tr=tr+1: BEEP .12,28: BEEP .12,33');
  P.add('IF m$(py-1,px+1)="^" THEN LET m$(py-1,px+1)=" ": LET hp=hp-3: BEEP .3,2');
  P.add('IF m$(py-1,px+1)="+" THEN LET m$(py-1,px+1)=" ": LET hp=hp+5: BEEP .15,24');
  P.add('IF m$(py-1,px+1)="E" AND tr>=' + treasures + ' THEN GO TO {win}');
  P.add('IF m$(py-1,px+1)="E" AND tr<' + treasures + ' THEN PRINT AT 20,0; INK 2; "MEG KELL Kincs!"'.toUpperCase());
  P.add('IF k$=" " THEN GO SUB {duattack}');
  P.add('IF cd>0 THEN LET cd=cd-1');
  P.add('LET tk=tk+1');
  P.add('IF tk<' + Math.max(2, 7 - p.difficulty) + ' THEN GO TO {dupause}');
  P.add('LET tk=0: GO SUB {dumonster}');
  P.label('dupause');
  P.add('IF hp<=0 THEN GO TO {lose}');
  P.add('PAUSE ' + spPause(p, 6) + ': GO TO {duloop}');
  P.label('duattack');
  P.add('BEEP .06,18');
  P.add('FOR i=1 TO ' + monsters);
  P.add('IF c(i)>0 AND ABS(a(i)-px)+ABS(b(i)-py)<=1 THEN LET c(i)=c(i)-1: BEEP .12,30');
  P.add('IF c(i)<=0 AND ABS(a(i)-px)+ABS(b(i)-py)<=1 THEN PRINT AT b(i),a(i); PAPER ' +
    p.paper + '; " ": LET a(i)=-9');
  P.add('NEXT i: RETURN');
  P.label('dumonster');
  P.add('FOR i=1 TO ' + monsters + ': IF c(i)<=0 THEN GO TO {dunext}');
  P.add('PRINT AT b(i),a(i); INK 3; PAPER ' + p.paper + '; m$(b(i)-1,a(i)+1)');
  P.add('LET sx=SGN(px-a(i)): LET sy=SGN(py-b(i))');
  P.add('LET nx=a(i)+sx: LET ny=b(i)');
  P.add('IF sx<>0 AND m$(ny-1,nx+1)<>"#" THEN LET a(i)=nx: GO TO {duhit}');
  P.add('LET nx=a(i): LET ny=b(i)+sy');
  P.add('IF sy<>0 AND ny>=2 AND ny<=18 THEN IF m$(ny-1,nx+1)<>"#" THEN LET b(i)=ny');
  P.label('duhit');
  P.add('IF ABS(a(i)-px)+ABS(b(i)-py)<=1 AND cd=0 THEN LET hp=hp-2: LET cd=8: BEEP .25,4');
  P.label('dunext');
  P.add('NEXT i: RETURN');
  endScreen(P, 'KINCSEKKEL KIJUTOTTAL!', 'A KAZAMATA GYozott'.toUpperCase());
  udgData(P, ['hero', 'ghost', 'star', 'flag']);
  P.label('dudata');
  spDataRows(P, spGridRows(g));
  return finish('dungeon', p, P);
}

/* ---------------- B12. sokoban (doboztolás) ---------------- */
var SP_SOKO_LEVELS = [
  ['############',
   '#          #',
   '#  $    .  #',
   '#    P     #',
   '#  $    .  #',
   '#          #',
   '#  $    .  #',
   '#          #',
   '############',
   '            '],
  ['############',
   '#     #    #',
   '# $   #  . #',
   '#     #    #',
   '#  P       #',
   '#     #    #',
   '# $   #  . #',
   '# $   #  . #',
   '############',
   '            '],
  ['############',
   '#          #',
   '#  ##  ##  #',
   '#  $    $  #',
   '#     P    #',
   '#  $    $  #',
   '#  ##  ##  #',
   '# .  ..  . #',
   '############',
   '            ']
];
function tplSokoban(p0) {
  var p = params(p0, 'DOBOZTOLAS');
  var level = clampInt(p.raw.level, 1, 1, 3);
  var limit = clampInt(p.raw.moves, 220 - p.difficulty * 25, 60, 600);
  var rows = SP_SOKO_LEVELS[level - 1];
  var boxes = 0;
  rows.forEach(function (r) {
    boxes += (r.match(/\$/g) || []).length;
  });
  var P = new Prog();
  var codes = header(P, p, ['hero', 'star'], [
    'QAOP = MOZGAS/TOLAS, U = UJRA',
    'TOLD A DOBOZOKAT A CSILLAGOKRA!',
    'PALYA ' + level + ', MAX ' + limit + ' LEPES'
  ]);
  P.add('DIM m$(10,12)');
  P.label('skreset');
  P.add('RESTORE {skdata}');
  P.add('FOR r=1 TO 10: READ m$(r): NEXT r');
  P.add('LET mv=0: LET ps=0');
  P.add('FOR r=1 TO 10: FOR c=1 TO 12: IF m$(r,c)="P" THEN LET px=c: LET py=r');
  P.add('NEXT c: NEXT r');
  P.label('skdraw');
  spHud(P, p, '"LEPES:";mv;"/' + limit + ' TOLAS:";ps;" PALYA:' + level + '  "');
  P.add('FOR r=1 TO 10: FOR c=1 TO 12: LET t$=m$(r,c): LET ic=7');
  P.add('IF t$="#" THEN LET ic=1');
  P.add('IF t$="$" THEN LET ic=6');
  P.add('IF t$="." THEN LET ic=4');
  P.add('IF t$="*" THEN LET ic=2');
  P.add('IF t$="P" OR t$="+" THEN PRINT AT r+3,c+9; INK 6; PAPER ' + p.paper +
    '; CHR$ ' + codes.hero + ': GO TO {skcell}');
  P.add('IF t$="." THEN PRINT AT r+3,c+9; INK 4; PAPER ' + p.paper +
    '; CHR$ ' + codes.star + ': GO TO {skcell}');
  P.add('PRINT AT r+3,c+9; INK ic; PAPER ' + p.paper + '; t$');
  P.label('skcell');
  P.add('NEXT c: NEXT r');
  P.add('PRINT AT 20,2; INK ' + p.accent + '; "QAOP MOZGAS  U=UJRAKEZDES"');
  P.label('skwait');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {skwait}');
  P.add('IF k$="u" OR k$="U" THEN GO TO {skreset}');
  P.add('LET dx=0: LET dy=0');
  P.add('IF k$="o" OR k$="5" THEN LET dx=-1');
  P.add('IF k$="p" OR k$="8" THEN LET dx=1');
  P.add('IF k$="q" OR k$="7" THEN LET dy=-1');
  P.add('IF k$="a" OR k$="6" THEN LET dy=1');
  P.add('IF dx=0 AND dy=0 THEN GO TO {skwait}');
  P.add('LET nx=px+dx: LET ny=py+dy');
  P.add('IF nx<1 OR nx>12 OR ny<1 OR ny>10 THEN GO TO {skwait}');
  P.add('LET t$=m$(ny,nx)');
  P.add('IF t$="#" THEN BEEP .08,6: GO TO {skwait}');
  P.add('IF t$="$" OR t$="*" THEN GO SUB {skpush}');
  P.add('IF t$="$" OR t$="*" THEN IF ok=0 THEN BEEP .08,6: GO TO {skwait}');
  P.add('LET u$=m$(py,px)');
  P.add('IF u$="+" THEN LET m$(py,px)="."');
  P.add('IF u$="P" THEN LET m$(py,px)=" "');
  P.add('IF m$(ny,nx)="." THEN LET m$(ny,nx)="+"');
  P.add('IF m$(ny,nx)=" " THEN LET m$(ny,nx)="P"');
  P.add('LET px=nx: LET py=ny: LET mv=mv+1: BEEP .03,18');
  P.add('LET done=0: FOR r=1 TO 10: FOR c=1 TO 12: IF m$(r,c)="*" THEN LET done=done+1');
  P.add('NEXT c: NEXT r');
  P.add('IF done>=' + boxes + ' THEN GO TO {win}');
  P.add('IF mv>=' + limit + ' THEN GO TO {lose}');
  P.add('GO TO {skdraw}');
  P.label('skpush');
  P.add('LET ok=0: LET bx=nx+dx: LET by=ny+dy');
  P.add('IF bx<1 OR bx>12 OR by<1 OR by>10 THEN RETURN');
  P.add('LET v$=m$(by,bx)');
  P.add('IF v$<>" " AND v$<>"." THEN RETURN');
  P.add('IF v$="." THEN LET m$(by,bx)="*"');
  P.add('IF v$=" " THEN LET m$(by,bx)="$"');
  P.add('IF t$="*" THEN LET m$(ny,nx)="."');
  P.add('IF t$="$" THEN LET m$(ny,nx)=" "');
  P.add('LET ps=ps+1: LET ok=1: BEEP .06,12: RETURN');
  endScreen(P, 'MINDEN DOBOZ A HELYEN!', 'ELFOGYTAK A LEPESEK');
  udgData(P, ['hero', 'star']);
  P.label('skdata');
  spDataRows(P, rows);
  return finish('sokoban', p, P);
}

/* ---------------- B13. aknakereso ---------------- */
function tplAknakereso(p0) {
  var p = params(p0, 'AKNAKERESO');
  var w = clampInt(p.raw.width, 12, 6, 16);
  var h = clampInt(p.raw.height, 10, 6, 13);
  var mines = clampInt(p.raw.mines, 8 + p.difficulty * 4, 3,
    Math.floor(w * h / 3));
  var ox = Math.floor((32 - w * 2) / 2);
  var P = new Prog();
  var codes = header(P, p, ['flag', 'alien'], [
    'QAOP = KURZOR, SPACE = FELFEDEZ',
    'M = ZASZLO. ELSO KATTINTAS BIZTONSAGOS',
    mines + ' AKNA REJTOZIK!'
  ]);
  P.add('DIM a(' + h + ',' + w + '): DIM b(' + h + ',' + w + '): DIM c(' +
    h + ',' + w + '): DIM d(' + h + ',' + w + ')');
  P.add('DIM e(400): DIM f(400)');
  P.add('LET px=1: LET py=1: LET st=0: LET rv=0: LET fl=0: LET mv=0');
  P.label('akdraw');
  spHud(P, p, '"AKNA:' + mines + ' ZASZLO:";fl;" LEPES:";mv;"  "');
  P.add('FOR r=1 TO ' + h + ': FOR c=1 TO ' + w + ': GO SUB {akcell}: NEXT c: NEXT r');
  P.label('akwait');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {akwait}');
  P.add('LET oo=py: LET oc=px');
  P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<' + w + ' THEN LET px=px+1');
  P.add('IF (k$="q" OR k$="7") AND py>1 THEN LET py=py-1');
  P.add('IF (k$="a" OR k$="6") AND py<' + h + ' THEN LET py=py+1');
  P.add('IF px<>oc OR py<>oo THEN LET r=oo: LET c=oc: GO SUB {akcell}: LET r=py: LET c=px: GO SUB {akcell}: BEEP .02,20: GO TO {akwait}');
  P.add('IF k$="m" OR k$="M" THEN GO SUB {akflag}: GO TO {akdraw}');
  P.add('IF k$=" " OR k$="f" THEN GO SUB {akreveal}: GO TO {akdraw}');
  P.add('GO TO {akwait}');
  P.label('akcell');
  P.add('LET sx=' + ox + '+(c-1)*2: LET sy=r+3: LET fl2=0');
  P.add('IF r=py AND c=px THEN LET fl2=1');
  P.add('IF b(r,c)=1 AND a(r,c)=1 THEN PRINT AT sy,sx; INK 2; PAPER 6; FLASH fl2; CHR$ ' +
    codes.alien + ';" ": RETURN');
  P.add('LET ic=1: IF d(r,c)>0 THEN LET ic=1+(d(r,c)-1)-7*INT((d(r,c)-1)/7)');
  P.add('IF b(r,c)=1 AND d(r,c)>0 THEN PRINT AT sy,sx; INK ic; PAPER ' +
    p.paper + '; FLASH fl2; d(r,c);" ": RETURN');
  P.add('IF b(r,c)=1 THEN PRINT AT sy,sx; PAPER ' + p.paper + '; FLASH fl2; ". ": RETURN');
  P.add('IF c(r,c)=1 THEN PRINT AT sy,sx; INK 2; PAPER ' + p.paper +
    '; FLASH fl2; CHR$ ' + codes.flag + ';" ": RETURN');
  P.add('PRINT AT sy,sx; INK 5; PAPER 1; FLASH fl2; CHR$ 143;" ": RETURN');
  P.label('akflag');
  P.add('IF b(py,px)=1 THEN RETURN');
  P.add('IF c(py,px)=0 THEN LET c(py,px)=1: LET fl=fl+1: BEEP .06,24: RETURN');
  P.add('LET c(py,px)=0: LET fl=fl-1: BEEP .06,16: RETURN');
  P.label('akreveal');
  P.add('IF c(py,px)=1 OR b(py,px)=1 THEN RETURN');
  P.add('IF st=0 THEN GO SUB {akplant}');
  P.add('LET mv=mv+1');
  P.add('IF a(py,px)=1 THEN LET b(py,px)=1: BEEP .5,0: GO TO {akboom}');
  P.add('LET sp=1: LET e(1)=py: LET f(1)=px');
  P.label('akflood');
  P.add('IF sp<=0 THEN GO TO {akcheck}');
  P.add('LET r=e(sp): LET c=f(sp): LET sp=sp-1');
  P.add('IF b(r,c)=1 OR c(r,c)=1 THEN GO TO {akflood}');
  P.add('LET b(r,c)=1: LET rv=rv+1');
  P.add('IF d(r,c)>0 THEN GO TO {akflood}');
  P.add('FOR i=-1 TO 1: FOR j=-1 TO 1: LET nr=r+i: LET nc=c+j');
  P.add('IF nr>=1 AND nr<=' + h + ' AND nc>=1 AND nc<=' + w + ' AND sp<390 THEN IF b(nr,nc)=0 THEN LET sp=sp+1: LET e(sp)=nr: LET f(sp)=nc');
  P.add('NEXT j: NEXT i');
  P.add('GO TO {akflood}');
  P.label('akcheck');
  P.add('BEEP .06,26');
  P.add('IF rv>=' + (w * h - mines) + ' THEN GO TO {win}');
  P.add('RETURN');
  P.label('akboom');
  P.add('FOR r=1 TO ' + h + ': FOR c=1 TO ' + w + ': IF a(r,c)=1 THEN LET b(r,c)=1');
  P.add('NEXT c: NEXT r');
  P.add('FOR r=1 TO ' + h + ': FOR c=1 TO ' + w + ': GO SUB {akcell}: NEXT c: NEXT r');
  P.add('PAUSE 120: GO TO {lose}');
  P.label('akplant');
  P.add('LET st=1: LET placed=0');
  P.label('akplantloop');
  P.add('IF placed>=' + mines + ' THEN GO TO {akcount}');
  P.add('LET r=1+INT(RND*' + h + '): LET c=1+INT(RND*' + w + ')');
  P.add('IF a(r,c)=1 THEN GO TO {akplantloop}');
  P.add('IF ABS(r-py)<=1 AND ABS(c-px)<=1 THEN GO TO {akplantloop}');
  P.add('LET a(r,c)=1: LET placed=placed+1: GO TO {akplantloop}');
  P.label('akcount');
  P.add('FOR r=1 TO ' + h + ': FOR c=1 TO ' + w + ': LET n=0');
  P.add('FOR i=-1 TO 1: FOR j=-1 TO 1: LET nr=r+i: LET nc=c+j');
  P.add('IF nr>=1 AND nr<=' + h + ' AND nc>=1 AND nc<=' + w + ' THEN IF a(nr,nc)=1 THEN LET n=n+1');
  P.add('NEXT j: NEXT i');
  P.add('LET d(r,c)=n: NEXT c: NEXT r');
  P.add('RETURN');
  endScreen(P, 'MINDEN AKNAT ELKERULTEL!', 'BUMM! AKNARA LEPtel'.toUpperCase());
  udgData(P, ['flag', 'alien']);
  return finish('aknakereso', p, P);
}

/* ---------------- B14. memory (memóriajáték) ---------------- */
function tplMemory(p0) {
  var p = params(p0, 'MEMORIAJATEK');
  var pairs = 6 + 2 * Math.round((clampInt(p.raw.pairs, 8, 6, 12) - 6) / 2);
  var cols = pairs <= 6 ? 4 : (pairs <= 8 ? 4 : (pairs <= 10 ? 5 : 6));
  var rows = Math.ceil((pairs * 2) / cols);
  var limit = clampInt(p.raw.moves, pairs * (9 - p.difficulty), pairs, 300);
  var sym = 'ABCDEFGHIJKL';
  var P = new Prog();
  var codes = header(P, p, ['star'], [
    'QAOP = KURZOR, SPACE = FORDIT',
    'TALALD MEG A ' + pairs + ' PART!',
    'MAX ' + limit + ' PROBALKOZAS'
  ]);
  P.add('DIM a(' + rows + ',' + cols + '): DIM b(' + rows + ',' + cols +
    '): DIM d(' + (pairs * 2) + ')');
  P.add('FOR i=1 TO ' + pairs + ': LET d(2*i-1)=i: LET d(2*i)=i: NEXT i');
  P.add('FOR i=' + (pairs * 2) + ' TO 2 STEP -1: LET j=1+INT(RND*i): LET tmp=d(i): LET d(i)=d(j): LET d(j)=tmp: NEXT i');
  P.add('LET n=0: FOR r=1 TO ' + rows + ': FOR c=1 TO ' + cols +
    ': LET n=n+1: LET a(r,c)=d(n): NEXT c: NEXT r');
  P.add('LET px=1: LET py=1: LET fx=0: LET fy=0: LET fd=0: LET mv=0');
  P.label('mmdraw');
  spHud(P, p, '"PAR:";fd;"/' + pairs + ' PROBA:";mv;"/' + limit + '  "');
  P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO ' + cols + ': GO SUB {mmcell}: NEXT c: NEXT r');
  P.label('mmwait');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {mmwait}');
  P.add('LET oo=py: LET oc=px');
  P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<' + cols + ' THEN LET px=px+1');
  P.add('IF (k$="q" OR k$="7") AND py>1 THEN LET py=py-1');
  P.add('IF (k$="a" OR k$="6") AND py<' + rows + ' THEN LET py=py+1');
  P.add('IF px<>oc OR py<>oo THEN LET r=oo: LET c=oc: GO SUB {mmcell}: LET r=py: LET c=px: GO SUB {mmcell}: BEEP .02,20: GO TO {mmwait}');
  P.add('IF k$=" " THEN GO SUB {mmflip}: GO TO {mmdraw}');
  P.add('GO TO {mmwait}');
  P.label('mmcell');
  P.add('LET sx=3+(c-1)*4: LET sy=3+(r-1)*3: LET fl2=0');
  P.add('IF r=py AND c=px THEN LET fl2=1');
  P.add('IF b(r,c)=2 THEN PRINT AT sy,sx; INK 4; PAPER ' + p.paper +
    '; FLASH fl2; "[";CHR$ (64+a(r,c));"]": RETURN');
  P.add('IF b(r,c)=1 THEN PRINT AT sy,sx; INK 6; PAPER ' + p.paper +
    '; FLASH fl2; "[";CHR$ (64+a(r,c));"]": RETURN');
  P.add('PRINT AT sy,sx; INK 5; PAPER 1; FLASH fl2; "[";CHR$ ' + codes.star + ';"]": RETURN');
  P.label('mmflip');
  P.add('IF b(py,px)<>0 THEN RETURN');
  P.add('LET b(py,px)=1: BEEP .06,24');
  P.add('LET r=py: LET c=px: GO SUB {mmcell}');
  P.add('IF fx=0 THEN LET fx=px: LET fy=py: RETURN');
  P.add('LET mv=mv+1');
  P.add('LET match=0: IF a(fy,fx)=a(py,px) THEN LET match=1');
  P.add('IF match=1 THEN LET b(fy,fx)=2: LET b(py,px)=2: LET fd=fd+1: LET fx=0: BEEP .12,28: BEEP .15,33');
  P.add('IF match=0 THEN PAUSE 60: LET b(fy,fx)=0: LET b(py,px)=0: LET fx=0: BEEP .15,8');
  P.add('IF fd>=' + pairs + ' THEN GO TO {win}');
  P.add('IF mv>=' + limit + ' THEN GO TO {lose}');
  P.add('RETURN');
  endScreen(P, 'MINDEN PAR MEGVAN!', 'ELFOGYTAK A PROBALKOZASOK');
  udgData(P, ['star']);
  return finish('memory', p, P);
}

/* ---------------- B15. negyes (négy a sorban) ---------------- */
function tplConnect(p0) {
  var p = params(p0, 'NEGY A SORBAN');
  var first = clampInt(p.raw.first, 1, 1, 2);
  var P = new Prog();
  var codes = header(P, p, ['star'], [
    'O/P = OSZLOP, SPACE/Q = DOBAS',
    'TE VAGY AZ O, A GEP AZ X.',
    'GYUJTSD OSSZE A NEGYET SORBAN!'
  ]);
  P.add('DIM a(6,7)');
  P.add('LET cc=4: LET mv=0');
  P.add('IF ' + first + '=2 THEN GO SUB {nfcpu}');
  P.label('nfdraw');
  spHud(P, p, '"LEPES:";mv;"  O=TE  X=GEP   "');
  P.add('PRINT AT 2,0; PAPER ' + p.paper + '; "                               "');
  P.add('PRINT AT 2,4+(cc-1)*3; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.star);
  P.add('FOR r=1 TO 6: FOR c=1 TO 7: LET t$=".": LET ic=5');
  P.add('IF a(r,c)=1 THEN LET t$="O": LET ic=6');
  P.add('IF a(r,c)=2 THEN LET t$="X": LET ic=2');
  P.add('PRINT AT 3+r*2,4+(c-1)*3; INK ic; PAPER 1; t$');
  P.add('NEXT c: NEXT r');
  P.add('PRINT AT 17,4; INK 5; "---------------------"');
  P.add('PRINT AT 19,2; INK ' + p.accent + '; "O/P OSZLOP  SPACE DOBAS"');
  P.label('nfwait');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {nfwait}');
  P.add('IF (k$="o" OR k$="5") AND cc>1 THEN LET cc=cc-1: BEEP .03,18: GO TO {nfdraw}');
  P.add('IF (k$="p" OR k$="8") AND cc<7 THEN LET cc=cc+1: BEEP .03,18: GO TO {nfdraw}');
  P.add('IF k$<>" " AND k$<>"q" AND k$<>"a" THEN GO TO {nfwait}');
  P.add('GO SUB {nfdrop}');
  P.add('IF rr=0 THEN BEEP .15,6: GO TO {nfwait}');
  P.add('LET a(rr,cc)=1: LET mv=mv+1: BEEP .08,24');
  P.add('LET cx=cc: LET cy=rr: LET pl=1: GO SUB {nfcheck}');
  P.add('IF wn=1 THEN GO TO {win}');
  P.add('IF mv>=21 THEN GO TO {lose}');
  P.add('GO SUB {nfcpu}');
  P.add('GO TO {nfdraw}');
  P.label('nfdrop');
  P.add('LET rr=0: FOR z=6 TO 1 STEP -1: IF a(z,cc)=0 AND rr=0 THEN LET rr=z');
  P.add('NEXT z: RETURN');
  P.label('nfcheck');
  P.add('LET wn=0');
  P.add('FOR d=1 TO 4: LET dx=1: LET dy=0');
  P.add('IF d=2 THEN LET dx=0: LET dy=1');
  P.add('IF d=3 THEN LET dx=1: LET dy=1');
  P.add('IF d=4 THEN LET dx=1: LET dy=-1');
  P.add('LET ct=1');
  P.add('FOR s=1 TO 3: LET nx=cx+dx*s: LET ny=cy+dy*s: LET ok=0');
  P.add('IF nx>=1 AND nx<=7 AND ny>=1 AND ny<=6 THEN IF a(ny,nx)=pl THEN LET ok=1');
  P.add('IF ok=1 THEN LET ct=ct+1');
  P.add('IF ok=0 THEN LET s=3');
  P.add('NEXT s');
  P.add('FOR s=1 TO 3: LET nx=cx-dx*s: LET ny=cy-dy*s: LET ok=0');
  P.add('IF nx>=1 AND nx<=7 AND ny>=1 AND ny<=6 THEN IF a(ny,nx)=pl THEN LET ok=1');
  P.add('IF ok=1 THEN LET ct=ct+1');
  P.add('IF ok=0 THEN LET s=3');
  P.add('NEXT s');
  P.add('IF ct>=4 THEN LET wn=1');
  P.add('NEXT d: RETURN');
  P.label('nfcpu');
  P.add('LET pick=0');
  /* 1) nyerő lépés, 2) blokkolás (nehézségtől függően), 3) közép/véletlen */
  P.add('FOR y=2 TO 1 STEP -1: IF pick=0 THEN GO SUB {nfscan}');
  P.add('NEXT y');
  P.add('IF pick=0 AND ' + p.difficulty + '>=3 THEN LET cc=4: GO SUB {nfdrop}: IF rr>0 THEN LET pick=4');
  P.label('nfrand');
  P.add('IF pick=0 THEN LET cc=1+INT(RND*7): GO SUB {nfdrop}: IF rr=0 THEN GO TO {nfrand}');
  P.add('IF pick=0 THEN LET pick=cc');
  P.add('LET cc=pick: GO SUB {nfdrop}');
  P.add('IF rr=0 THEN RETURN');
  P.add('LET a(rr,cc)=2: BEEP .08,14');
  P.add('LET cx=cc: LET cy=rr: LET pl=2: GO SUB {nfcheck}');
  P.add('IF wn=1 THEN GO TO {lose}');
  P.add('RETURN');
  P.label('nfscan');
  P.add('IF y=1 AND RND<' + (0.55 - p.difficulty * 0.1).toFixed(2) + ' THEN RETURN');
  P.add('FOR c=1 TO 7: IF pick=0 THEN LET cc=c: GO SUB {nfdrop}');
  P.add('IF pick=0 AND rr>0 THEN LET a(rr,cc)=y: LET cx=cc: LET cy=rr: LET pl=y: GO SUB {nfcheck}: LET a(rr,cc)=0: IF wn=1 THEN LET pick=c');
  P.add('NEXT c: RETURN');
  endScreen(P, 'NEGY SORBAN! GYOZTEL!', 'A GEP GYozott VAGY DONTETLEN'.toUpperCase());
  udgData(P, ['star']);
  return finish('negyes', p, P);
}

/* ---------------- B16. reversi (korongfordítás) ---------------- */
function tplReversi(p0) {
  var p = params(p0, 'REVERSI');
  var P = new Prog();
  var codes = header(P, p, ['star'], [
    'QAOP = KURZOR, SPACE = LERAK',
    'TE VAGY AZ O. FORDITSD MEG A GEP',
    'KORONGAIT KET OLDALROL KOZREFOGVA!'
  ]);
  P.add('DIM a(8,8): DIM d(8): DIM e(8)');
  P.add('RESTORE {rvdata}');
  P.add('FOR i=1 TO 8: READ d(i),e(i): NEXT i');
  P.add('LET a(4,4)=2: LET a(5,5)=2: LET a(4,5)=1: LET a(5,4)=1');
  P.add('LET px=3: LET py=4');
  P.label('rvdraw');
  P.add('LET pc=0: LET qc=0');
  P.add('FOR r=1 TO 8: FOR c=1 TO 8: IF a(r,c)=1 THEN LET pc=pc+1');
  P.add('IF a(r,c)=2 THEN LET qc=qc+1');
  P.add('NEXT c: NEXT r');
  spHud(P, p, '"TE(O):";pc;" GEP(X):";qc;"    "');
  P.add('FOR r=1 TO 8: FOR c=1 TO 8: LET t$=".": LET ic=4');
  P.add('IF a(r,c)=1 THEN LET t$="O": LET ic=6');
  P.add('IF a(r,c)=2 THEN LET t$="X": LET ic=2');
  P.add('LET fl2=0: IF r=py AND c=px THEN LET fl2=1');
  P.add('PRINT AT 2+r*2,7+(c-1)*2; INK ic; PAPER 4; FLASH fl2; t$');
  P.add('NEXT c: NEXT r');
  P.add('PRINT AT 20,2; INK ' + p.accent + '; "QAOP KURZOR  SPACE LERAK"');
  P.label('rvwait');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {rvwait}');
  P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET px=px-1: BEEP .02,18: GO TO {rvdraw}');
  P.add('IF (k$="p" OR k$="8") AND px<8 THEN LET px=px+1: BEEP .02,18: GO TO {rvdraw}');
  P.add('IF (k$="q" OR k$="7") AND py>1 THEN LET py=py-1: BEEP .02,18: GO TO {rvdraw}');
  P.add('IF (k$="a" OR k$="6") AND py<8 THEN LET py=py+1: BEEP .02,18: GO TO {rvdraw}');
  P.add('IF k$<>" " THEN GO TO {rvwait}');
  P.add('IF a(py,px)<>0 THEN BEEP .12,6: GO TO {rvwait}');
  P.add('LET cx=px: LET cy=py: LET pl=1: LET ap=0: GO SUB {rvflip}');
  P.add('IF tf=0 THEN BEEP .12,6: PRINT AT 21,2; INK 2; "ITT NEM FORDIT SEMMIT!": GO TO {rvwait}');
  P.add('LET a(py,px)=1: LET ap=1: GO SUB {rvflip}: BEEP .1,26');
  P.add('GO SUB {rvend}');
  P.add('GO SUB {rvcpu}');
  P.add('GO SUB {rvend}');
  P.add('LET pl=1: GO SUB {rvany}');
  P.label('rvpass');
  P.add('IF any=1 THEN GO TO {rvdraw}');
  P.add('PRINT AT 21,2; INK 6; "NINCS LEPES, GEP UJRA": PAUSE 70');
  P.add('GO SUB {rvcpu}: GO SUB {rvend}');
  P.add('LET pl=1: GO SUB {rvany}: GO TO {rvpass}');
  P.label('rvflip');
  P.add('LET tf=0: LET op=3-pl');
  P.add('FOR z=1 TO 8: LET dx=d(z): LET dy=e(z): LET ct=0: LET nx=cx: LET ny=cy');
  P.label('rvstep');
  P.add('LET nx=nx+dx: LET ny=ny+dy');
  P.add('IF nx<1 OR nx>8 OR ny<1 OR ny>8 THEN GO TO {rvdirend}');
  P.add('IF a(ny,nx)=op THEN LET ct=ct+1: GO TO {rvstep}');
  P.add('IF a(ny,nx)=pl AND ct>0 THEN LET tf=tf+ct: IF ap=1 THEN GO SUB {rvapply}');
  P.label('rvdirend');
  P.add('NEXT z: RETURN');
  P.label('rvapply');
  P.add('LET nx=cx: LET ny=cy');
  P.add('FOR s=1 TO ct: LET nx=nx+dx: LET ny=ny+dy: LET a(ny,nx)=pl: NEXT s');
  P.add('RETURN');
  P.label('rvany');
  P.add('LET any=0: LET ap=0');
  P.add('FOR i=1 TO 8: FOR j=1 TO 8: IF a(i,j)=0 THEN LET cx=j: LET cy=i: GO SUB {rvflip}: IF tf>0 THEN LET any=1');
  P.add('NEXT j: NEXT i: RETURN');
  P.label('rvcpu');
  P.add('LET pl=2: GO SUB {rvany}');
  P.add('IF any=0 THEN RETURN');
  P.add('LET bx=0: LET by=0: LET bs=-1');
  P.add('FOR i=1 TO 8: FOR j=1 TO 8: IF a(i,j)=0 THEN LET cx=j: LET cy=i: LET pl=2: LET ap=0: GO SUB {rvflip}: GO SUB {rvscore}');
  P.add('NEXT j: NEXT i');
  P.add('IF bx=0 THEN RETURN');
  P.add('LET a(by,bx)=2: LET cx=bx: LET cy=by: LET pl=2: LET ap=1: GO SUB {rvflip}');
  P.add('BEEP .1,14: RETURN');
  P.label('rvscore');
  P.add('IF tf=0 THEN RETURN');
  P.add('LET sc2=tf');
  P.add('IF (j=1 OR j=8) AND (i=1 OR i=8) THEN LET sc2=sc2+20');
  P.add('IF ' + p.difficulty + '<=2 THEN LET sc2=sc2+INT(RND*6)');
  P.add('IF sc2>bs THEN LET bs=sc2: LET bx=j: LET by=i');
  P.add('RETURN');
  P.label('rvend');
  P.add('LET pc=0: LET qc=0: LET em=0');
  P.add('FOR r=1 TO 8: FOR c=1 TO 8: IF a(r,c)=1 THEN LET pc=pc+1');
  P.add('IF a(r,c)=2 THEN LET qc=qc+1');
  P.add('IF a(r,c)=0 THEN LET em=em+1');
  P.add('NEXT c: NEXT r');
  P.add('IF em>0 THEN LET pl=1: GO SUB {rvany}: LET a1=any: LET pl=2: GO SUB {rvany}: IF a1=1 OR any=1 THEN RETURN');
  P.add('IF pc>qc THEN GO TO {win}');
  P.add('GO TO {lose}');
  endScreen(P, 'TOBB KORONGOD VAN, GYOZTEL!', 'A GEPNEK TOBB KORONGJA VAN');
  udgData(P, ['star']);
  P.label('rvdata');
  [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]].forEach(function (d) {
    P.add('DATA ' + d[0] + ',' + d[1]);
  });
  return finish('reversi', p, P);
}

/* ---------------- B17. dama (dámajáték) ---------------- */
function tplCheckers(p0) {
  var p = params(p0, 'DAMAJATEK');
  var rows = clampInt(p.raw.rows, 3, 2, 3);
  var tries = 120 + p.difficulty * 80;
  var P = new Prog();
  var codes = header(P, p, ['hero'], [
    'QAOP = KURZOR, SPACE = KIJELOL/LEP',
    'TE VAGY AZ o (ALUL), GEP AZ x.',
    'ATLOSAN LEPJ, UGORD AT AZ ELLENFELET!'
  ]);
  P.add('DIM a(8,8)');
  P.add('FOR r=1 TO ' + rows + ': FOR c=1 TO 8: IF (r+c)-2*INT((r+c)/2)=1 THEN LET a(r,c)=2');
  P.add('NEXT c: NEXT r');
  P.add('FOR r=' + (9 - rows) + ' TO 8: FOR c=1 TO 8: IF (r+c)-2*INT((r+c)/2)=1 THEN LET a(r,c)=1');
  P.add('NEXT c: NEXT r');
  P.add('LET px=4: LET py=6: LET sl=0: LET sx=0: LET sy=0: LET cap=0');
  P.label('dmdraw');
  P.add('LET pc=0: LET qc=0');
  P.add('FOR r=1 TO 8: FOR c=1 TO 8: IF a(r,c)=1 OR a(r,c)=3 THEN LET pc=pc+1');
  P.add('IF a(r,c)=2 OR a(r,c)=4 THEN LET qc=qc+1');
  P.add('NEXT c: NEXT r');
  spHud(P, p, '"TE(o):";pc;" GEP(x):";qc;" UTES:";cap;"  "');
  P.add('FOR r=1 TO 8: FOR c=1 TO 8: LET pp=7');
  P.add('IF (r+c)-2*INT((r+c)/2)=1 THEN LET pp=0');
  P.add('LET t$=" ": LET ic=7');
  P.add('IF a(r,c)=1 THEN LET t$="o": LET ic=6');
  P.add('IF a(r,c)=3 THEN LET t$="O": LET ic=6');
  P.add('IF a(r,c)=2 THEN LET t$="x": LET ic=2');
  P.add('IF a(r,c)=4 THEN LET t$="X": LET ic=2');
  P.add('LET fl2=0: IF r=py AND c=px THEN LET fl2=1');
  P.add('LET inv=0: IF sl=1 AND r=sy AND c=sx THEN LET inv=1');
  P.add('PRINT AT 2+r*2,7+(c-1)*2; INK ic; PAPER pp; FLASH fl2; INVERSE inv; t$');
  P.add('NEXT c: NEXT r');
  P.add('PRINT AT 20,2; INK ' + p.accent + '; "QAOP KURZOR  SPACE KIJELOL/LEP"');
  P.label('dmwait');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {dmwait}');
  P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET px=px-1: BEEP .02,18: GO TO {dmdraw}');
  P.add('IF (k$="p" OR k$="8") AND px<8 THEN LET px=px+1: BEEP .02,18: GO TO {dmdraw}');
  P.add('IF (k$="q" OR k$="7") AND py>1 THEN LET py=py-1: BEEP .02,18: GO TO {dmdraw}');
  P.add('IF (k$="a" OR k$="6") AND py<8 THEN LET py=py+1: BEEP .02,18: GO TO {dmdraw}');
  P.add('IF k$<>" " THEN GO TO {dmwait}');
  P.add('IF sl=0 THEN IF a(py,px)=1 OR a(py,px)=3 THEN LET sl=1: LET sx=px: LET sy=py: BEEP .06,24: GO TO {dmdraw}');
  P.add('IF sl=0 THEN BEEP .12,6: GO TO {dmwait}');
  P.add('IF px=sx AND py=sy THEN LET sl=0: GO TO {dmdraw}');
  P.add('LET pl=1: LET tx=px: LET ty=py: GO SUB {dmlegal}');
  P.add('IF ok=0 THEN BEEP .12,6: GO TO {dmwait}');
  P.add('GO SUB {dmapply}');
  P.add('LET sl=0: BEEP .08,26');
  P.add('GO SUB {dmcount}');
  P.add('IF qc<=0 THEN GO TO {win}');
  P.add('GO SUB {dmcpu}');
  P.add('GO SUB {dmcount}');
  P.add('IF pc<=0 THEN GO TO {lose}');
  P.add('GO TO {dmdraw}');
  P.label('dmlegal');
  /* bemenet: pl, sx, sy, tx, ty ; kimenet: ok, mx, my (ütött mező, 0 ha nincs) */
  P.add('LET ok=0: LET mx=0: LET my=0');
  P.add('IF tx<1 OR tx>8 OR ty<1 OR ty>8 THEN RETURN');
  P.add('IF a(ty,tx)<>0 THEN RETURN');
  P.add('LET pc2=a(sy,sx)');
  P.add('IF pl=1 AND pc2<>1 AND pc2<>3 THEN RETURN');
  P.add('IF pl=2 AND pc2<>2 AND pc2<>4 THEN RETURN');
  P.add('LET dx=tx-sx: LET dy=ty-sy');
  P.add('IF ABS(dx)<>ABS(dy) THEN RETURN');
  P.add('IF ABS(dx)<1 OR ABS(dx)>2 THEN RETURN');
  P.add('IF pc2=1 AND dy>0 THEN RETURN');
  P.add('IF pc2=2 AND dy<0 THEN RETURN');
  P.add('IF ABS(dx)=1 THEN LET ok=1: RETURN');
  P.add('LET mx=sx+SGN(dx): LET my=sy+SGN(dy): LET mid=a(my,mx)');
  P.add('IF pl=1 AND (mid=2 OR mid=4) THEN LET ok=1');
  P.add('IF pl=2 AND (mid=1 OR mid=3) THEN LET ok=1');
  P.add('IF ok=0 THEN LET mx=0: LET my=0');
  P.add('RETURN');
  P.label('dmapply');
  P.add('LET a(ty,tx)=a(sy,sx): LET a(sy,sx)=0');
  P.add('IF mx>0 THEN LET a(my,mx)=0: IF pl=1 THEN LET cap=cap+1');
  P.add('IF pl=1 AND ty=1 AND a(ty,tx)=1 THEN LET a(ty,tx)=3: BEEP .2,31');
  P.add('IF pl=2 AND ty=8 AND a(ty,tx)=2 THEN LET a(ty,tx)=4');
  P.add('RETURN');
  P.label('dmcount');
  P.add('LET pc=0: LET qc=0');
  P.add('FOR r=1 TO 8: FOR c=1 TO 8: IF a(r,c)=1 OR a(r,c)=3 THEN LET pc=pc+1');
  P.add('IF a(r,c)=2 OR a(r,c)=4 THEN LET qc=qc+1');
  P.add('NEXT c: NEXT r: RETURN');
  P.label('dmcpu');
  P.add('LET pl=2: LET fd=0');
  P.add('FOR w=2 TO 1 STEP -1');
  P.add('FOR t=1 TO ' + tries + ': IF fd=0 THEN GO SUB {dmtry}');
  P.add('NEXT t: NEXT w');
  P.add('IF fd=0 THEN GO TO {win}');
  P.add('RETURN');
  P.label('dmtry');
  P.add('LET sx=1+INT(RND*8): LET sy=1+INT(RND*8)');
  P.add('LET tx=sx+w*(2*INT(RND*2)-1): LET ty=sy+w*(2*INT(RND*2)-1)');
  P.add('GO SUB {dmlegal}');
  P.add('IF ok=1 THEN GO SUB {dmapply}: LET fd=1: LET t=' + tries + ': BEEP .08,14');
  P.add('RETURN');
  endScreen(P, 'LEUTOTTED AZ OSSZES BABUT!', 'A GEP LEUTOTTE A BABUIDAT');
  udgData(P, ['hero']);
  return finish('dama', p, P);
}

/* ---------------- B18. golf ---------------- */
function tplGolf(p0) {
  var p = params(p0, 'GOLF');
  var holes = clampInt(p.raw.holes, 3, 1, 9);
  var par = clampInt(p.raw.par, 3, 2, 6);
  var windMax = clampInt(p.raw.wind, p.difficulty - 1, 0, 5);
  var allow = Math.max(0, 4 - p.difficulty);
  var P = new Prog();
  var codes = header(P, p, ['flag'], [
    'Q/A = SZOG, O/P = ERO, SPACE = UTES',
    holes + ' LYUK, PAR ' + par + '. SZEL IS FUHAT!',
    'CEL: PAR+' + allow + ' UTESEN BELUL'
  ]);
  P.add('LET hole=1: LET tot=0');
  P.label('gfhole');
  P.add('LET hx=23+INT(RND*6): LET sx2=12+INT(RND*8)');
  P.add('LET bx=2: LET by=18: LET st=0: LET ag=45: LET pw=12');
  P.add('LET wind=INT(RND*' + (windMax * 2 + 1) + ')-' + windMax);
  P.label('gfcourse');
  spHud(P, p, '"LYUK:";hole;"/' + holes + ' UTES:";st;" OSSZ:";tot;" PAR:' + par + '"');
  P.add('PRINT AT 1,0; INK ' + p.accent + '; PAPER ' + p.paper + '; "SZEL:";wind;" SZOG:";ag;" ERO:";pw;"   "');
  P.add('FOR r=3 TO 18: PRINT AT r,0; PAPER 5; "                               ": NEXT r');
  P.add('FOR r=19 TO 21: PRINT AT r,0; PAPER 4; "                               ": NEXT r');
  P.add('PRINT AT 18,sx2; INK 6; PAPER 4; "~~~~"');
  P.add('PRINT AT 17,hx; INK 2; PAPER 5; CHR$ ' + codes.flag);
  P.add('PRINT AT 18,hx; INK 0; PAPER 4; "U"');
  P.add('PRINT AT 15,6; INK 4; PAPER 5; CHR$ 143;CHR$ 143;CHR$ 143');
  P.add('PRINT AT 16,7; INK 2; PAPER 5; "|"');
  P.add('PRINT AT 17,7; INK 2; PAPER 5; "|"');
  P.add('PRINT AT INT(by),INT(bx); INK 7; PAPER 5; "O"');
  P.label('gfaim');
  P.add('LET k$=INKEY$: IF k$="" THEN GO TO {gfaim}');
  P.add('IF (k$="q" OR k$="7") AND ag<80 THEN LET ag=ag+5: BEEP .03,20: GO TO {gfcourse}');
  P.add('IF (k$="a" OR k$="6") AND ag>10 THEN LET ag=ag-5: BEEP .03,16: GO TO {gfcourse}');
  P.add('IF (k$="p" OR k$="8") AND pw<20 THEN LET pw=pw+1: BEEP .03,22: GO TO {gfcourse}');
  P.add('IF (k$="o" OR k$="5") AND pw>3 THEN LET pw=pw-1: BEEP .03,14: GO TO {gfcourse}');
  P.add('IF k$<>" " THEN GO TO {gfaim}');
  P.add('LET st=st+1: BEEP .1,10');
  P.add('LET vx=pw*COS(ag*PI/180)/7: LET vy=-pw*SIN(ag*PI/180)/7');
  P.label('gffly');
  P.add('PRINT AT INT(by),INT(bx); PAPER 5; " "');
  P.add('LET bx=bx+vx+wind/60: LET by=by+vy: LET vy=vy+.16');
  P.add('IF bx<0 THEN LET bx=0: LET vx=ABS(vx)*.5');
  P.add('IF bx>30 THEN LET bx=30: LET vx=-ABS(vx)*.5');
  P.add('IF by<3 THEN LET by=3: LET vy=ABS(vy)');
  P.add('IF by>=18 THEN LET by=18: LET vy=-vy*.42: LET vx=vx*.68');
  P.add('IF by>=18 AND ABS(vy)<.3 THEN LET vy=0: LET vx=vx*.82');
  P.add('IF bx>=sx2 AND bx<=sx2+3 AND by>=18 THEN LET vx=vx*.6');
  P.add('PRINT AT INT(by),INT(bx); INK 7; PAPER 5; "O"');
  P.add('IF ABS(bx-hx)<.8 AND by>=17.4 AND ABS(vx)<1.1 THEN GO TO {gfin}');
  P.add('IF by>=18 AND ABS(vx)<.09 AND vy=0 THEN GO TO {gfstop}');
  P.add('PAUSE ' + spPause(p, 5) + ': GO TO {gffly}');
  P.label('gfstop');
  P.add('IF st>=' + (par + 5) + ' THEN GO TO {lose}');
  P.add('GO TO {gfcourse}');
  P.label('gfin');
  P.add('LET tot=tot+st: BEEP .15,24: BEEP .15,28: BEEP .3,33');
  P.add('PRINT AT 8,8; INK 2; PAPER 6; FLASH 1; "LYUKBAN! UTES:";st');
  P.add('PAUSE 90');
  P.add('LET hole=hole+1');
  P.add('IF hole<=' + holes + ' THEN GO TO {gfhole}');
  P.add('IF tot<=' + (holes * par + allow) + ' THEN GO TO {win}');
  P.add('GO TO {lose}');
  endScreen(P, 'PAR ALATT VAGY KORUL, SZEP VOLT!', 'TUL SOK UTES. VEGE A KORNEK');
  udgData(P, ['flag']);
  return finish('golf', p, P);
}

/* ---------------- B19. tenisz ---------------- */
function tplTenisz(p0) {
  var p = params(p0, 'TENISZ');
  var points = clampInt(p.raw.points, 7, 3, 21);
  var ph = clampInt(p.raw.paddle, 6 - Math.floor(p.difficulty / 2), 3, 8);
  var P = new Prog();
  var codes = header(P, p, ['star'], [
    'Q/A = UTO FEL/LE',
    'ELSOKENT ' + points + ' PONTOT SZEREZZ!',
    'A GEP UTOJE IS UGYes'.toUpperCase()
  ]);
  P.add('LET py=10: LET cy=10: LET ps=0: LET cs=0: LET hits=0: LET tk=0');
  P.label('tsserve');
  P.add('LET bx=16: LET by=11: LET dx=1: LET dy=1');
  P.add('IF RND<.5 THEN LET dy=-1');
  P.add('IF (ps+cs)-2*INT((ps+cs)/2)=1 THEN LET dx=-1');
  P.label('tsloop');
  spHud(P, p, '"TE:";ps;" GEP:";cs;" CEL:' + points + '   "');
  P.add('FOR r=2 TO 20: PRINT AT r,0; PAPER 4; " ": PRINT AT r,31; PAPER 4; " ": NEXT r');
  P.add('FOR r=2 TO 20 STEP 2: PRINT AT r,15; INK 7; PAPER 4; "|": NEXT r');
  P.add('PRINT AT 1,0; PAPER 4; "                               "');
  P.add('PRINT AT 21,0; PAPER 4; "                               "');
  P.add('FOR r=2 TO 20: PRINT AT r,2; PAPER 4; " ": PRINT AT r,29; PAPER 4; " ": NEXT r');
  P.add('FOR i=0 TO ' + (ph - 1) + ': PRINT AT py+i,2; INK 6; PAPER 4; "#": PRINT AT cy+i,29; INK 2; PAPER 4; "#": NEXT i');
  P.add('PRINT AT by,bx; PAPER 4; " "');
  P.add('LET k$=INKEY$');
  P.add('IF (k$="q" OR k$="7") AND py>2 THEN LET py=py-1');
  P.add('IF (k$="a" OR k$="6") AND py<' + (21 - ph) + ' THEN LET py=py+1');
  P.add('LET tk=tk+1');
  P.add('IF tk-' + Math.max(1, 4 - Math.floor(p.difficulty / 2)) + '*INT(tk/' +
    Math.max(1, 4 - Math.floor(p.difficulty / 2)) + ')=0 THEN GO SUB {tscpu}');
  P.add('LET bx=bx+dx: LET by=by+dy');
  P.add('IF by<=2 THEN LET by=2: LET dy=1: BEEP .03,18');
  P.add('IF by>=20 THEN LET by=20: LET dy=-1: BEEP .03,18');
  P.add('IF bx=3 AND dx=-1 AND by>=py AND by<py+' + ph + ' THEN LET dx=1: LET hits=hits+1: BEEP .06,24: LET dy=SGN(by-py-' + Math.floor(ph / 2) + '): IF dy=0 THEN LET dy=1');
  P.add('IF bx=28 AND dx=1 AND by>=cy AND by<cy+' + ph + ' THEN LET dx=-1: LET hits=hits+1: BEEP .06,16: LET dy=SGN(by-cy-' + Math.floor(ph / 2) + '): IF dy=0 THEN LET dy=-1');
  P.add('IF bx<1 THEN LET cs=cs+1: BEEP .3,6: GO SUB {tsscore}');
  P.add('IF bx>30 THEN LET ps=ps+1: BEEP .15,28: GO SUB {tsscore}');
  P.add('IF bx<1 OR bx>30 THEN GO TO {tsserve}');
  P.add('PRINT AT by,bx; INK 7; PAPER 4; CHR$ ' + codes.star);
  P.add('LET pz=' + spPause(p, 7) + '-INT(hits/6): IF pz<1 THEN LET pz=1');
  P.add('PAUSE pz: GO TO {tsloop}');
  P.label('tscpu');
  P.add('IF by<cy+1 AND cy>2 AND RND<' + (0.45 + p.difficulty * 0.11).toFixed(2) + ' THEN LET cy=cy-1');
  P.add('IF by>cy+' + (ph - 2) + ' AND cy<' + (21 - ph) + ' AND RND<' +
    (0.45 + p.difficulty * 0.11).toFixed(2) + ' THEN LET cy=cy+1');
  P.add('RETURN');
  P.label('tsscore');
  P.add('PRINT AT 10,10; INK 2; PAPER 6; FLASH 1; "TE:";ps;" GEP:";cs');
  P.add('PAUSE 70: CLS');
  P.add('IF ps>=' + points + ' THEN GO TO {win}');
  P.add('IF cs>=' + points + ' THEN GO TO {lose}');
  P.add('RETURN');
  endScreen(P, 'MEGNYERTED A MECCSET!', 'A GEP NYERTE A MECCSET');
  udgData(P, ['star']);
  return finish('tenisz', p, P);
}

/* ---------------- B20. boksz ---------------- */
function tplBoksz(p0) {
  var p = params(p0, 'BOKSZ');
  var hp0 = clampInt(p.raw.hp, 30, 10, 80);
  var ehp = clampInt(p.raw.enemyHp, 24 + p.difficulty * 4, 10, 90);
  var time = clampInt(p.raw.time, 90, 30, 300);
  var P = new Prog();
  var codes = header(P, p, ['hero', 'alien'], [
    'O/P = MOZGAS, SPACE = UTES',
    'Q = VEDES, A = ALACSONY UTES',
    'UTSD KI AZ ELLENFELET IDON BELUL!'
  ]);
  P.add('LET px=8: LET ox=22: LET hp=' + hp0 + ': LET eh=' + ehp +
    ': LET st=20: LET tm=' + time + ': LET tk=0');
  P.add('LET cd=0: LET ecd=30: LET tele=0: LET blk=0: LET sc=0');
  P.label('bxloop');
  spHud(P, p, '"HP:";hp;" ELLEN:";eh;" IDO:";tm;"  "');
  P.add('PRINT AT 1,0; INK ' + p.accent + '; PAPER ' + p.paper + '; "ERO:";st;" PONT:";sc;"   "');
  P.add('FOR r=4 TO 17: PRINT AT r,0; PAPER 5; "                               ": NEXT r');
  P.add('PRINT AT 6,1; INK 2; PAPER 5; "------------------------------"');
  P.add('PRINT AT 9,1; INK 7; PAPER 5; "------------------------------"');
  P.add('PRINT AT 12,1; INK 2; PAPER 5; "------------------------------"');
  P.add('FOR r=18 TO 20: PRINT AT r,0; PAPER 7; "                               ": NEXT r');
  P.add('GO SUB {bxdraw}');
  P.add('LET k$=INKEY$: LET blk=0');
  P.add('IF (k$="o" OR k$="5") AND px>2 THEN LET px=px-1');
  P.add('IF (k$="p" OR k$="8") AND px<ox-2 THEN LET px=px+1');
  P.add('IF k$="q" OR k$="7" THEN LET blk=1');
  P.add('IF cd>0 THEN LET cd=cd-1');
  P.add('IF k$=" " AND cd=0 THEN LET dmg=3+INT(RND*5): GO SUB {bxpunch}');
  P.add('IF (k$="a" OR k$="6") AND cd=0 THEN LET dmg=2+INT(RND*3): GO SUB {bxpunch}');
  P.add('IF st<20 THEN LET st=st+1');
  P.add('GO SUB {bxenemy}');
  P.add('LET tk=tk+1: IF tk-10*INT(tk/10)=0 THEN LET tm=tm-1');
  P.add('IF eh<=0 THEN GO TO {win}');
  P.add('IF hp<=0 THEN GO TO {lose}');
  P.add('IF tm<=0 AND hp>eh THEN GO TO {win}');
  P.add('IF tm<=0 THEN GO TO {lose}');
  P.add('PAUSE ' + spPause(p, 6) + ': GO TO {bxloop}');
  P.label('bxdraw');
  P.add('PRINT AT 13,px; INK 6; PAPER 5; CHR$ ' + codes.hero);
  P.add('PRINT AT 14,px-1; INK 6; PAPER 5; "/|\\"');
  P.add('PRINT AT 15,px-1; INK 1; PAPER 5; "/ \\"');
  P.add('LET fl2=0: IF tele>0 THEN LET fl2=1');
  P.add('PRINT AT 13,ox; INK 2; PAPER 5; FLASH fl2; CHR$ ' + codes.alien);
  P.add('PRINT AT 14,ox-1; INK 2; PAPER 5; "/|\\"');
  P.add('PRINT AT 15,ox-1; INK 0; PAPER 5; "/ \\"');
  P.add('PRINT AT 2,1; INK 4; PAPER ' + p.paper + '; "TE              "');
  P.add('FOR i=1 TO 12: IF i<=INT(hp/' + Math.max(1, Math.ceil(hp0 / 12)) +
    ') THEN PRINT AT 2,4+i; INK 4; CHR$ 143');
  P.add('NEXT i');
  P.add('PRINT AT 3,1; INK 2; PAPER ' + p.paper + '; "ELL             "');
  P.add('FOR i=1 TO 12: IF i<=INT(eh/' + Math.max(1, Math.ceil(ehp / 12)) +
    ') THEN PRINT AT 3,4+i; INK 2; CHR$ 143');
  P.add('NEXT i');
  P.add('RETURN');
  P.label('bxpunch');
  P.add('LET cd=6');
  P.add('PRINT AT 13,px+1; INK 6; PAPER 5; "==>"');
  P.add('BEEP .05,22');
  P.add('IF ox-px>5 THEN PRINT AT 11,px; INK 7; PAPER 5; "MELLE!": RETURN');
  P.add('IF st<4 THEN LET dmg=1');
  P.add('LET st=st-4: IF st<0 THEN LET st=0');
  P.add('LET eh=eh-dmg: LET sc=sc+dmg*10: BEEP .12,12');
  P.add('PRINT AT 11,ox-2; INK 2; PAPER 6; FLASH 1; "-";dmg');
  P.add('IF ox<28 THEN LET ox=ox+1');
  P.add('RETURN');
  P.label('bxenemy');
  P.add('LET was=tele: IF tele>0 THEN LET tele=tele-1');
  P.add('IF was>0 AND tele=0 THEN GO SUB {bxstrike}: RETURN');
  P.add('IF tele>0 THEN RETURN');
  P.add('IF ecd>0 THEN LET ecd=ecd-1: RETURN');
  P.add('IF ox-px>5 THEN LET ox=ox-1: RETURN');
  P.add('IF RND<.25 AND ox<28 THEN LET ox=ox+1: LET ecd=8: RETURN');
  P.add('LET tele=' + Math.max(2, 7 - p.difficulty) + ': BEEP .08,30: RETURN');
  P.label('bxstrike');
  P.add('LET ecd=' + Math.max(8, 26 - p.difficulty * 3) + '+INT(RND*12)');
  P.add('PRINT AT 13,ox-3; INK 2; PAPER 5; "<=="');
  P.add('IF ox-px>5 THEN RETURN');
  P.add('LET dmg=2+INT(RND*' + (2 + p.difficulty) + ')');
  P.add('IF blk=1 THEN LET dmg=INT(dmg/3): BEEP .08,18');
  P.add('LET hp=hp-dmg: BEEP .15,6');
  P.add('PRINT AT 11,px-1; INK 2; PAPER 6; FLASH 1; "-";dmg');
  P.add('IF px>3 THEN LET px=px-1');
  P.add('RETURN');
  endScreen(P, 'KIUTES! TE VAGY A BAJNOK!', 'KIUTOTTEK VAGY PONTOZASSAL VESZTETTEL');
  udgData(P, ['hero', 'alien']);
  return finish('boksz', p, P);
}

  /* ================================================================
     _specvaz-c.js — 20 tovabbi Spectrum BASIC jatekvas (fragmentum)
     A zxspecgen.js modul scope-jaba kerul a SYS ele; a Prog, header,
     params, finish, endScreen, udgData, clampInt, col, cleanText
     segegeket es az UDG neveket (hero,ghost,star,ship,alien,car,
     plane,flag) a modul adja, itt nem definialjuk ujra oket.
     BASIC csapdak betartva: PRINT AT sor 0-21; tomb- es FOR-valtozo
     egybetus; sztringvaltozo egybetus + $; nincs MOD; INKEY$ kisbetu;
     DATA sorok a program vegen, udgData() utan; endScreen utan
     udgData; cimkek sablononkent egyedi elotaggal.
     ================================================================ */

  /* ---------------- kozos gazdasagi szimulator motor ----------------
     cfg: tema, eroforras- es egysegnevek, arak, koltsegek, esemenyek.
     Mechanika: 1 = keszletvasarlas, 2 = bovitese (egyseg +1, max 12),
     3 = minosegfejlesztes (max 9, termelest noveli, neha romlik),
     0/SPACE = kovetkezo kor: termeles = min(keszlet, egyseg*rate
     + minoseg), bevetel veletlen kereslettel, kiadas ber + rezsi,
     veletlen jo/rossz esemeny. Gyozelem: penz >= goal a hatarido
     elott; vereseg: penz < 0 vagy lejar a hatarido.
     Parameterek minden gazdasagi sablonnal: title, difficulty,
     speed, border/paper/ink/accent, goal, days (vagy turns),
     price, wage, rent, rate. */
  function ecoBuild(p0, cfg) {
    var p = params(p0, cfg.defTitle);
    if (p.raw.paper == null) p.paper = cfg.paper;
    if (p.raw.ink == null) p.ink = cfg.ink;
    if (p.raw.accent == null) p.accent = cfg.accent;
    if (p.raw.border == null) p.border = cfg.border;
    var goal = clampInt(p.raw.goal, cfg.goal, 50, 9999);
    var days = clampInt(p.raw.days != null ? p.raw.days : p.raw.turns,
      cfg.days, 5, 60);
    var price = clampInt(p.raw.price, cfg.price, 1, 999);
    var wage = clampInt(p.raw.wage, cfg.wage, 0, 999);
    var rent = clampInt(p.raw.rent, cfg.rent, 0, 999);
    var rate = clampInt(p.raw.rate, cfg.rate, 1, 99);
    var mn0 = Math.max(20, cfg.money - (p.difficulty - 1) * cfg.diffStep);
    var x = cfg.pfx;
    var P = new Prog();
    var codes = header(P, p, cfg.udgs, [
      cfg.help1, cfg.help2,
      'CEL: ' + goal + ' PENZ ' + days + ' ' + cfg.unit + ' ALATT',
      '1/2/3 = AKCIO, 0 = KOVETKEZO ' + cfg.unit
    ]);
    P.add('LET mn=' + mn0 + ': LET rs=' + cfg.stock + ': LET wk=' +
      cfg.workers + ': LET ql=0: LET dy=1');
    P.add('LET m$="' + cfg.startMsg + '"');
    P.label(x + 'drw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "' + p.title + '"');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper + '; "' +
      cfg.unit + ':";dy;"/' + days + ' PENZ:";mn;"   "');
    P.add('PRINT AT 2,0; INK ' + p.ink + '; PAPER ' + p.paper + '; "' +
      cfg.res + ':";rs;" ' + cfg.wlab + ':";wk;" MINOSEG:";ql;"  "');
    P.add('PRINT AT 4,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "' + cfg.scene + '"');
    P.add('FOR i=1 TO 12');
    P.add('PRINT AT 6,1+i*2; INK ' + p.ink + '; PAPER ' + p.paper + '; "."');
    P.add('IF i<=wk THEN PRINT AT 6,1+i*2; INK ' + cfg.iconInk +
      '; PAPER ' + p.paper + '; CHR$ ' + codes[cfg.udgs[0]]);
    P.add('NEXT i');
    P.add('PRINT AT 7,0; PAPER ' + cfg.ground +
      '; "                                "');
    P.add('PRINT AT 9,2; INK ' + p.ink + '; PAPER ' + p.paper + '; "' +
      cfg.res + ' KESZLET:"');
    P.add('LET bw=INT(rs/' + cfg.barScale + '): IF bw>20 THEN LET bw=20');
    P.add('FOR i=1 TO 20');
    P.add('PRINT AT 10,4+i; INK ' + p.ink + '; PAPER ' + p.paper + '; "-"');
    P.add('IF i<=bw THEN PRINT AT 10,4+i; INK ' + p.accent +
      '; PAPER ' + p.paper + '; "#"');
    P.add('NEXT i');
    P.add('PRINT AT 12,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "1 ' + cfg.act1 + ' (' + cfg.cost1 + ')"');
    P.add('PRINT AT 13,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "2 ' + cfg.act2 + ' (' + cfg.cost2 + ')"');
    P.add('PRINT AT 14,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "3 ' + cfg.act3 + ' (' + cfg.cost3 + ')"');
    P.add('PRINT AT 16,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "0 KOVETKEZO ' + cfg.unit + ' (BEVETEL)"');
    P.add('PRINT AT 18,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('PRINT AT 20,1; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "CEL:";' + goal + ';" AR:";' + price + ';" BER:";' + wage +
      ';" REZSI:";' + rent);
    P.label(x + 'wait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {' + x + 'wait}');
    P.add('IF k$="1" THEN GO TO {' + x + 'buy}');
    P.add('IF k$="2" THEN GO TO {' + x + 'exp}');
    P.add('IF k$="3" THEN GO TO {' + x + 'upg}');
    P.add('IF k$="0" OR k$=" " THEN GO TO {' + x + 'turn}');
    P.add('GO TO {' + x + 'wait}');
    P.label(x + 'buy');
    P.add('IF mn<' + cfg.cost1 + ' THEN LET m$="NINCS ELEG PENZ!": ' +
      'BEEP .25,0: GO TO {' + x + 'drw}');
    P.add('LET mn=mn-' + cfg.cost1 + ': LET rs=rs+' + cfg.gain1 +
      ': LET m$="' + cfg.msg1 + '": BEEP .08,19: GO TO {' + x + 'drw}');
    P.label(x + 'exp');
    P.add('IF wk>=12 THEN LET m$="MAXIMUM ELERVE!": BEEP .25,0: ' +
      'GO TO {' + x + 'drw}');
    P.add('IF mn<' + cfg.cost2 + ' THEN LET m$="NINCS ELEG PENZ!": ' +
      'BEEP .25,0: GO TO {' + x + 'drw}');
    P.add('LET mn=mn-' + cfg.cost2 + ': LET wk=wk+1: LET m$="' + cfg.msg2 +
      '": BEEP .1,16: BEEP .15,24: GO TO {' + x + 'drw}');
    P.label(x + 'upg');
    P.add('IF ql>=9 THEN LET m$="MAXIMALIS MINOSEG!": BEEP .25,0: ' +
      'GO TO {' + x + 'drw}');
    P.add('IF mn<' + cfg.cost3 + ' THEN LET m$="NINCS ELEG PENZ!": ' +
      'BEEP .25,0: GO TO {' + x + 'drw}');
    P.add('LET mn=mn-' + cfg.cost3 + ': LET ql=ql+1: LET rs=rs+' +
      cfg.gain3 + ': LET m$="' + cfg.msg3 +
      '": BEEP .1,21: GO TO {' + x + 'drw}');
    P.label(x + 'turn');
    P.add('LET prd=wk*' + rate + '+ql: IF prd>rs THEN LET prd=rs');
    P.add('LET dm=70+INT(RND*61)');
    P.add('LET inc=INT(prd*' + price + '*dm/100)');
    P.add('LET ex=wk*' + wage + '+' + rent);
    P.add('LET mn=mn+inc-ex: LET rs=rs-prd: LET dy=dy+1');
    P.add('LET m$="BEVETEL "+STR$ inc+" KIADAS "+STR$ ex');
    P.add('LET ev=INT(RND*10)');
    P.add('IF ev=0 THEN LET mn=mn+' + cfg.bonus + ': LET m$="' + cfg.good + '"');
    P.add('IF ev=1 THEN LET mn=mn-' + cfg.fine + ': LET m$="' + cfg.bad + '"');
    P.add('IF ql>0 AND RND<.3 THEN LET ql=ql-1');
    P.add('BEEP .08,12: BEEP .08,16: BEEP .15,19');
    P.add('PAUSE ' + (14 - p.speed));
    P.add('PRINT AT 21,1; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PENZ:";mn;" / ' + goal + '   "');
    P.add('IF mn>=' + goal + ' THEN GO TO {win}');
    P.add('IF mn<0 THEN GO TO {lose}');
    P.add('IF dy>' + days + ' THEN GO TO {lose}');
    P.add('GO TO {' + x + 'drw}');
    endScreen(P, cfg.win, cfg.lose);
    udgData(P, cfg.udgs);
    return [p, P];
  }

  /* ---------------- 7. farm szimulator ---------------- */
  function tplFarm(p0) {
    var r = ecoBuild(p0, {
      pfx: 'fa', defTitle: 'FARM SZIMULATOR', unit: 'NAP',
      res: 'VETOMAG', wlab: 'MUNKAS', scene: 'BUZAMEZO ES PAJTA',
      udgs: ['star', 'hero'], paper: 5, ink: 0, accent: 2, border: 4,
      ground: 4, iconInk: 6, money: 300, diffStep: 40, goal: 900,
      days: 20, price: 6, wage: 8, rent: 10, rate: 6, stock: 20,
      workers: 2, cost1: 60, gain1: 25, cost2: 120, cost3: 50, gain3: 5,
      barScale: 3, bonus: 80, fine: 60,
      act1: 'VETOMAG VASARLAS', act2: 'MUNKAS FELVETEL', act3: 'ONTOZES',
      msg1: 'VETOMAG A RAKTARBA KERULT', msg2: 'UJ MUNKAS ALLT MUNKABA',
      msg3: 'ONTOZES KESZ, SZEBB A TERMES',
      good: 'JO IDO! EXTRA TERMES +80', bad: 'JEGVERES! KAR -60',
      startMsg: 'VESSEL, ARASS, GAZDAGODJ!',
      help1: 'VESSEL ES ARASS A FARMON!', help2: 'VETOMAG, MUNKAS, ONTOZES',
      win: 'GAZDAG FARMER LETTEL!', lose: 'CSODBE MENT A FARM'
    });
    return finish('farm', r[0], r[1]);
  }

  /* ---------------- 8. gyar termeles ---------------- */
  function tplGyar(p0) {
    var r = ecoBuild(p0, {
      pfx: 'gy', defTitle: 'GYAR IGAZGATO', unit: 'NAP',
      res: 'ALAPANYAG', wlab: 'GEP', scene: 'GEPSOR ES KEMENYEK',
      udgs: ['car', 'star'], paper: 0, ink: 7, accent: 2, border: 1,
      ground: 1, iconInk: 7, money: 500, diffStep: 60, goal: 1800,
      days: 20, price: 9, wage: 15, rent: 40, rate: 8, stock: 30,
      workers: 3, cost1: 120, gain1: 35, cost2: 250, cost3: 90, gain3: 0,
      barScale: 4, bonus: 150, fine: 120,
      act1: 'ALAPANYAG RENDELES', act2: 'UJ GEP VASARLAS',
      act3: 'KARBANTARTAS',
      msg1: 'ALAPANYAG MEGERKEZETT', msg2: 'UJ GEP BEALLITVA',
      msg3: 'GEPEK KARBANTARTVA',
      good: 'NAGY RENDELES! +150', bad: 'GEPHIBA! JAVITAS -120',
      startMsg: 'INDULJON A TERMELES!',
      help1: 'VEZESD A GYARAT NYERESEGRE!', help2: 'ALAPANYAG, GEP, KARBANTARTAS',
      win: 'SIKERES GYARIGAZGATO!', lose: 'A GYAR CSODBE MENT'
    });
    return finish('gyar', r[0], r[1]);
  }

  /* ---------------- 9. kikoto, hajok, rakomany ---------------- */
  function tplKikoto(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ki', defTitle: 'KIKOTO MESTER', unit: 'NAP',
      res: 'RAKOMANY', wlab: 'DARU', scene: 'HAJOK A KIKOTOBEN',
      udgs: ['ship', 'flag'], paper: 1, ink: 7, accent: 5, border: 1,
      ground: 5, iconInk: 7, money: 600, diffStep: 70, goal: 1600,
      days: 18, price: 14, wage: 20, rent: 50, rate: 7, stock: 25,
      workers: 3, cost1: 150, gain1: 30, cost2: 300, cost3: 100, gain3: 0,
      barScale: 4, bonus: 180, fine: 140,
      act1: 'RAKOMANY FOGADAS', act2: 'UJ DARU EPITES',
      act3: 'REKLAMKAMPANY',
      msg1: 'UJ RAKOMANY A PARTON', msg2: 'UJ DARU MUKODIK',
      msg3: 'TOBB HAJO ERKEZIK MAJD',
      good: 'ORIASHAJO ERKEZETT! +180', bad: 'VIHAR A KIKOTOBEN! -140',
      startMsg: 'RAKODJ, SZALLITS, KERESS!',
      help1: 'IRANYITSD A KIKOTOT!', help2: 'RAKOMANY, DARU, REKLAM',
      win: 'A KIKOTO VIRAGZIK!', lose: 'A KIKOTO ELNEPTELENEDETT'
    });
    return finish('kikoto', r[0], r[1]);
  }

  /* ---------------- 10. legitarsasag, jaratok ---------------- */
  function tplLegitarsasag(p0) {
    var r = ecoBuild(p0, {
      pfx: 'le', defTitle: 'LEGITARSASAG', unit: 'NAP',
      res: 'UZEMANYAG', wlab: 'JARAT', scene: 'REPULOGEPEK A PALYAN',
      udgs: ['plane', 'star'], paper: 5, ink: 0, accent: 1, border: 5,
      ground: 7, iconInk: 2, money: 800, diffStep: 90, goal: 2400,
      days: 18, price: 22, wage: 35, rent: 80, rate: 6, stock: 24,
      workers: 3, cost1: 180, gain1: 28, cost2: 400, cost3: 150, gain3: 0,
      barScale: 3, bonus: 250, fine: 200,
      act1: 'UZEMANYAG TANKOLAS', act2: 'UJ JARAT INDITAS',
      act3: 'REKLAMKAMPANY',
      msg1: 'UZEMANYAG BETANKOLVA', msg2: 'UJ JARAT INDUL',
      msg3: 'TOBB UTAS FOGLAL MAJD',
      good: 'TELT HAZ MINDEN JARATON! +250', bad: 'JARATTORLES! KAR -200',
      startMsg: 'REPULJ NYERESEGRE!',
      help1: 'VEZESD A LEGITARSASAGOT!', help2: 'UZEMANYAG, JARAT, REKLAM',
      win: 'LEGITARSASAGOD A CSUCSON!', lose: 'A CEGET FELSZAMOLTAK'
    });
    return finish('legitarsasag', r[0], r[1]);
  }

  /* ---------------- 11. hotel, vendegek ---------------- */
  function tplHotel(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ho', defTitle: 'HOTEL IGAZGATO', unit: 'NAP',
      res: 'KESZLET', wlab: 'SZOBA', scene: 'VENDEGEK A SZALLODABAN',
      udgs: ['hero', 'star'], paper: 6, ink: 0, accent: 2, border: 6,
      ground: 2, iconInk: 1, money: 500, diffStep: 60, goal: 1600,
      days: 20, price: 15, wage: 18, rent: 45, rate: 5, stock: 20,
      workers: 3, cost1: 90, gain1: 25, cost2: 220, cost3: 110, gain3: 0,
      barScale: 3, bonus: 160, fine: 110,
      act1: 'KESZLET BESZERZES', act2: 'UJ SZOBA NYITAS', act3: 'FELUJITAS',
      msg1: 'KESZLET FELTOLTVE', msg2: 'UJ SZOBA VARJA A VENDEGET',
      msg3: 'FELUJITOTT SZOBAK, SZEBB HOTEL',
      good: 'TURISTABUSZ ERKEZETT! +160', bad: 'CSOTORESES! KAR -110',
      startMsg: 'TOLTSD MEG A SZOBAKAT!',
      help1: 'VEZESD A SZALLODAT!', help2: 'KESZLET, SZOBA, FELUJITAS',
      win: 'OTCSILLAGOS HOTEL!', lose: 'A HOTEL BEZART'
    });
    return finish('hotel', r[0], r[1]);
  }

  /* ---------------- 12. etterem, rendelesek ---------------- */
  function tplEtterem(p0) {
    var r = ecoBuild(p0, {
      pfx: 'et', defTitle: 'ETTEREM FONOK', unit: 'NAP',
      res: 'ALAPANYAG', wlab: 'SZAKACS', scene: 'VENDEGEK AZ ASZTALOKNAL',
      udgs: ['hero', 'star'], paper: 2, ink: 7, accent: 6, border: 2,
      ground: 6, iconInk: 7, money: 350, diffStep: 45, goal: 1200,
      days: 20, price: 10, wage: 12, rent: 30, rate: 7, stock: 20,
      workers: 2, cost1: 70, gain1: 25, cost2: 180, cost3: 60, gain3: 5,
      barScale: 3, bonus: 120, fine: 90,
      act1: 'ALAPANYAG VASARLAS', act2: 'SZAKACS FELVETEL',
      act3: 'MENUFEJLESZTES',
      msg1: 'FRISS ALAPANYAG A KONYHAN', msg2: 'UJ SZAKACS A KONYHAN',
      msg3: 'UJ MENU, FINOMABB ETELEK',
      good: 'ETELKRITIKUS DICSIRET! +120', bad: 'ROMLOTT ALAPANYAG! -90',
      startMsg: 'FOZZ, SZOLGALJ FEL, KERESS!',
      help1: 'VEZESD AZ ETTERMET!', help2: 'ALAPANYAG, SZAKACS, MENU',
      win: 'MICHELIN-CSILLAGOS ETTEREM!', lose: 'AZ ETTEREM BEZART'
    });
    return finish('etterem', r[0], r[1]);
  }

  /* ---------------- 13. banya, asas, erc ---------------- */
  function tplBanya(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ba', defTitle: 'BANYA IGAZGATO', unit: 'NAP',
      res: 'TAMFA', wlab: 'BANYASZ', scene: 'BANYASZOK A TARNAKBAN',
      udgs: ['hero', 'star'], paper: 0, ink: 7, accent: 6, border: 0,
      ground: 1, iconInk: 6, money: 450, diffStep: 55, goal: 1800,
      days: 18, price: 16, wage: 16, rent: 35, rate: 5, stock: 15,
      workers: 3, cost1: 100, gain1: 22, cost2: 200, cost3: 80, gain3: 0,
      barScale: 2, bonus: 200, fine: 150,
      act1: 'TAMFA VASARLAS', act2: 'BANYASZ FELVETEL',
      act3: 'BIZTONSAG JAVITAS',
      msg1: 'TAMFA LESZALLITVA', msg2: 'UJ BANYASZ ALLT MUNKABA',
      msg3: 'BIZTONSAGOSABB TARNAK',
      good: 'GAZDAG ERCELER! +200', bad: 'OMLAS A BANYABAN! -150',
      startMsg: 'ASS, BANYASSZ ERCET!',
      help1: 'VEZESD A BANYAT!', help2: 'TAMFA, BANYASZ, BIZTONSAG',
      win: 'A BANYA ARANYAT ER!', lose: 'A BANYAT BEZARTAK'
    });
    return finish('banya', r[0], r[1]);
  }

  /* ---------------- 14. olajfuras ---------------- */
  function tplOlaj(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ol', defTitle: 'OLAJMAGNAS', unit: 'NAP',
      res: 'FUROFEJ', wlab: 'KUT', scene: 'OLAJKUTAK A SIVATAGBAN',
      udgs: ['car', 'flag'], paper: 0, ink: 7, accent: 2, border: 0,
      ground: 2, iconInk: 7, money: 900, diffStep: 100, goal: 3000,
      days: 16, price: 40, wage: 40, rent: 100, rate: 4, stock: 16,
      workers: 3, cost1: 220, gain1: 20, cost2: 500, cost3: 200, gain3: 0,
      barScale: 2, bonus: 350, fine: 280,
      act1: 'FUROFEJ CSERE', act2: 'UJ KUT FURASA', act3: 'KUTATAS',
      msg1: 'UJ FUROFEJEK ERKEZTEK', msg2: 'UJ KUT FURVA',
      msg3: 'KUTATAS: JOBB LELOHELY',
      good: 'OLAJAR EMELKEDETT! +350', bad: 'KUTTUZ! KAR -280',
      startMsg: 'FURJ, TERMELJ, GAZDAGODJ!',
      help1: 'EPITS OLAJBIRODALMAT!', help2: 'FUROFEJ, KUT, KUTATAS',
      win: 'OLAJMAGNAS LETTEL!', lose: 'AZ OLAJCEG CSODBE MENT'
    });
    return finish('olaj', r[0], r[1]);
  }

  /* ---------------- 15. urkolonia, oxigen/energia ---------------- */
  function tplUrkolonia(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ur', defTitle: 'URKOLONIA', unit: 'NAP',
      res: 'OXIGEN', wlab: 'MODUL', scene: 'MODULOK A MARS FELSZINEN',
      udgs: ['alien', 'ship'], paper: 0, ink: 7, accent: 5, border: 0,
      ground: 1, iconInk: 4, money: 600, diffStep: 70, goal: 2000,
      days: 20, price: 20, wage: 20, rent: 60, rate: 5, stock: 25,
      workers: 3, cost1: 160, gain1: 30, cost2: 320, cost3: 140, gain3: 5,
      barScale: 3, bonus: 220, fine: 180,
      act1: 'OXIGEN RENDELES', act2: 'UJ MODUL EPITES', act3: 'NAPENERGIA',
      msg1: 'OXIGENKESZLET FELTOLTVE', msg2: 'UJ MODUL UZEMEL',
      msg3: 'NAPPANELEK TELEPITVE',
      good: 'ELLATMANYHAJO ERKEZETT! +220', bad: 'METEORIT TALALAT! -180',
      startMsg: 'TARTSD ELETBEN A KOLONIAT!',
      help1: 'VEZESD AZ URKOLONIAT!', help2: 'OXIGEN, MODUL, NAPENERGIA',
      win: 'A KOLONIA VIRAGZIK!', lose: 'A KOLONIAT KIURITETTEK'
    });
    return finish('urkolonia', r[0], r[1]);
  }

  /* ---------------- 16. allatkert, latogatok ---------------- */
  function tplAllatkert(p0) {
    var r = ecoBuild(p0, {
      pfx: 'al', defTitle: 'ALLATKERT', unit: 'NAP',
      res: 'TAKARMANY', wlab: 'GONDOZO', scene: 'ALLATOK A KIFUTOKBAN',
      udgs: ['ghost', 'star'], paper: 4, ink: 7, accent: 6, border: 4,
      ground: 2, iconInk: 6, money: 400, diffStep: 50, goal: 1300,
      days: 20, price: 11, wage: 14, rent: 35, rate: 6, stock: 24,
      workers: 3, cost1: 80, gain1: 28, cost2: 190, cost3: 90, gain3: 5,
      barScale: 3, bonus: 140, fine: 100,
      act1: 'TAKARMANY VASARLAS', act2: 'GONDOZO FELVETEL',
      act3: 'KIFUTO FELUJITAS',
      msg1: 'TAKARMANY A RAKTARBAN', msg2: 'UJ GONDOZO ERKEZETT',
      msg3: 'SZEBB KIFUTOK, BOLDOG ALLATOK',
      good: 'UJ PANDA ERKEZETT! +140', bad: 'ALLAT SZOKOTT MEG! -100',
      startMsg: 'ETESS, GONDOZZ, CSALOGASS!',
      help1: 'VEZESD AZ ALLATKERTET!', help2: 'TAKARMANY, GONDOZO, KIFUTO',
      win: 'HIRES ALLATKERT LETT!', lose: 'AZ ALLATKERT BEZART'
    });
    return finish('allatkert', r[0], r[1]);
  }

  /* ---------------- 17. korhaz, betegek ---------------- */
  function tplKorhaz(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ko', defTitle: 'KORHAZ IGAZGATO', unit: 'NAP',
      res: 'GYOGYSZER', wlab: 'ORVOS', scene: 'BETEGEK A KORTERMEKBEN',
      udgs: ['hero', 'star'], paper: 7, ink: 0, accent: 2, border: 7,
      ground: 5, iconInk: 2, money: 700, diffStep: 80, goal: 1900,
      days: 18, price: 20, wage: 30, rent: 70, rate: 5, stock: 20,
      workers: 3, cost1: 140, gain1: 25, cost2: 300, cost3: 160, gain3: 0,
      barScale: 3, bonus: 200, fine: 160,
      act1: 'GYOGYSZER RENDELES', act2: 'ORVOS FELVETEL', act3: 'UJ MUSZER',
      msg1: 'GYOGYSZER MEGERKEZETT', msg2: 'UJ ORVOS A CSAPATBAN',
      msg3: 'UJ MUSZER BEUZEMELVE',
      good: 'ADOMANY ERKEZETT! +200', bad: 'MUSZER MEGHIBASODOTT! -160',
      startMsg: 'GYOGYITS ES GAZDALKODJ!',
      help1: 'VEZESD A KORHAZAT!', help2: 'GYOGYSZER, ORVOS, MUSZER',
      win: 'MINTAKORHAZ LETT!', lose: 'A KORHAZAT BEZARTAK'
    });
    return finish('korhaz', r[0], r[1]);
  }

  /* ---------------- 18. iskola, diakok ---------------- */
  function tplIskola(p0) {
    var r = ecoBuild(p0, {
      pfx: 'is', defTitle: 'ISKOLAIGAZGATO', unit: 'HET',
      res: 'TANKONYV', wlab: 'TANAR', scene: 'DIAKOK AZ OSZTALYBAN',
      udgs: ['hero', 'flag'], paper: 6, ink: 0, accent: 1, border: 6,
      ground: 4, iconInk: 2, money: 400, diffStep: 50, goal: 1200,
      days: 20, price: 10, wage: 16, rent: 25, rate: 6, stock: 24,
      workers: 3, cost1: 70, gain1: 30, cost2: 180, cost3: 80, gain3: 5,
      barScale: 3, bonus: 130, fine: 90,
      act1: 'TANKONYV VASARLAS', act2: 'TANAR FELVETEL',
      act3: 'ISKOLAI PROGRAM',
      msg1: 'UJ TANKONYVEK ERKEZTEK', msg2: 'UJ TANAR A TESTULETBEN',
      msg3: 'UJ PROGRAM INDULT',
      good: 'PALYAZATOT NYERTEL! +130', bad: 'TETO BEAZOTT! KAR -90',
      startMsg: 'TANITS ES GAZDALKODJ!',
      help1: 'VEZESD AZ ISKOLAT!', help2: 'TANKONYV, TANAR, PROGRAM',
      win: 'MINTAISKOLA LETT!', lose: 'AZ ISKOLAT BEZARTAK'
    });
    return finish('iskola', r[0], r[1]);
  }

  /* ---------------- 19. ujsag kiadas ---------------- */
  function tplUjsag(p0) {
    var r = ecoBuild(p0, {
      pfx: 'uj', defTitle: 'UJSAG KIADO', unit: 'NAP',
      res: 'PAPIR', wlab: 'UJSAGIRO', scene: 'SZERKESZTOSEG MUNKA KOZBEN',
      udgs: ['hero', 'star'], paper: 7, ink: 0, accent: 1, border: 0,
      ground: 6, iconInk: 0, money: 350, diffStep: 45, goal: 1300,
      days: 18, price: 9, wage: 14, rent: 30, rate: 9, stock: 30,
      workers: 2, cost1: 80, gain1: 40, cost2: 170, cost3: 70, gain3: 0,
      barScale: 5, bonus: 150, fine: 110,
      act1: 'PAPIR RENDELES', act2: 'UJSAGIRO FELVETEL',
      act3: 'NYOMDA FEJLESZTES',
      msg1: 'PAPIR A NYOMDABAN', msg2: 'UJ UJSAGIRO A LAPNAL',
      msg3: 'GYORSABB NYOMDA, TOBB LAP',
      good: 'SZENZACIOS CIMLAP! +150', bad: 'SAJTOPER! KAR -110',
      startMsg: 'IRJ, NYOMTASS, ADJ EL!',
      help1: 'VEZESD AZ UJSAGOT!', help2: 'PAPIR, UJSAGIRO, NYOMDA',
      win: 'A LAPOD A LEGOLVASOTTABB!', lose: 'A LAP MEGSZUNT'
    });
    return finish('ujsag', r[0], r[1]);
  }

  /* ---------------- 20. filmstudio, forgatas ---------------- */
  function tplFilmstudio(p0) {
    var r = ecoBuild(p0, {
      pfx: 'fi', defTitle: 'FILMSTUDIO', unit: 'NAP',
      res: 'DISZLET', wlab: 'STAB', scene: 'FORGATAS A STUDIOBAN',
      udgs: ['hero', 'star'], paper: 0, ink: 7, accent: 3, border: 3,
      ground: 1, iconInk: 6, money: 800, diffStep: 90, goal: 2600,
      days: 14, price: 55, wage: 45, rent: 90, rate: 3, stock: 12,
      workers: 3, cost1: 200, gain1: 15, cost2: 450, cost3: 250, gain3: 0,
      barScale: 2, bonus: 400, fine: 300,
      act1: 'DISZLET EPITES', act2: 'SZINESZ SZERZODTES',
      act3: 'SPECIALIS EFFEKT',
      msg1: 'DISZLET ELKESZULT', msg2: 'UJ SZTAR A FILMBEN',
      msg3: 'LATVANYOS EFFEKTKESZ',
      good: 'FILMED SIKER LETT! +400', bad: 'FORGATAS LEALLT! -300',
      startMsg: 'FORGASS SIKERFILMET!',
      help1: 'VEZESD A FILMSTUDIOT!',
      help2: 'DISZLET, SZINESZ, EFFEKT',
      win: 'OSCAR-DIJAS FILM!', lose: 'A STUDIO CSODBE MENT'
    });
    return finish('filmstudio', r[0], r[1]);
  }

  /* ---------------- 21. kviz kerdesekkel, pontokkal ---------------- */
  var KVIZ_POOL = [
    ['MI MAGYARORSZAG FOVAROSA?', 'BUDAPEST', 'BECS', 'PRAGA', 1],
    ['MENNYI 7*8?', '54', '56', '64', 2],
    ['MELYIK BOLYGO A NAPHOZ LEGKOZELEBB?', 'VENUSZ', 'MARS', 'MERKUR', 3],
    ['KI IRTA A JANOS VITEZT?', 'PETOFI SANDOR', 'ARANY JANOS', 'JOKAI MOR', 1],
    ['HANY OLDALA VAN A HATSZOGNEK?', '5', '6', '8', 2],
    ['MELYIK ALLAT A LEGNAGYOBB SZARAZFOLDI?', 'ZSIRAF', 'ELEFANT', 'VIZILO', 2],
    ['MENNYI VIZ FORRASPONTJA?', '90 FOK', '100 FOK', '120 FOK', 2],
    ['MELYIK EVBEN SZALLTAK HOLDRA?', '1965', '1969', '1972', 2],
    ['MI A KEMIAI JELE AZ ARANYNAK?', 'AG', 'FE', 'AU', 3],
    ['HANY PERC EGY ORA?', '60', '90', '100', 1]
  ];
  function tplKviz(p0) {
    var p = params(p0, 'KVIZ');
    var qn = clampInt(p.raw.questions, 8, 3, 10);
    var time = clampInt(p.raw.time, 16 - p.difficulty * 2, 5, 30);
    var lives = clampInt(p.raw.lives, Math.max(1, 4 - p.difficulty), 1, 9);
    var topic = cleanText(p.raw.topic, 'ALTALANOS', 20);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'TEMA: ' + topic,
      '1/2/3 = VALASZ, GYORSABB =',
      'TOBB PONT. IDO: ' + time + ' MP/KERDES'
    ]);
    P.add('DIM q$(10,40): DIM a$(10,20): DIM b$(10,20): DIM c$(10,20)');
    P.add('DIM d(10)');
    P.add('FOR i=1 TO 10: READ q$(i),a$(i),b$(i),c$(i),d(i): NEXT i');
    P.add('LET sc=0: LET lv=' + lives + ': LET st=0: LET qi=1');
    P.label('kvq');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;" ELET:";lv;" KERDES:";qi;"/' + qn + '"');
    P.add('FOR i=1 TO 5: PRINT AT 2,2+i*5; INK 6; PAPER ' + p.paper +
      '; CHR$ ' + codes.star + ': NEXT i');
    P.add('PRINT AT 5,1; INK ' + p.ink + '; PAPER ' + p.paper + '; q$(qi)');
    P.add('PRINT AT 8,4; INK 4; PAPER ' + p.paper + '; "1 ";a$(qi)');
    P.add('PRINT AT 10,4; INK 5; PAPER ' + p.paper + '; "2 ";b$(qi)');
    P.add('PRINT AT 12,4; INK 6; PAPER ' + p.paper + '; "3 ";c$(qi)');
    P.add('LET tk=0: LET lt=' + (time * 10));
    P.label('kvwait');
    P.add('LET k$=INKEY$');
    P.add('IF k$="1" OR k$="2" OR k$="3" THEN GO TO {kvans}');
    P.add('LET tk=tk+1: PAUSE 5');
    P.add('IF tk-10*INT(tk/10)=0 THEN PRINT AT 15,4; INK 2; PAPER ' +
      p.paper + '; "IDO: ";INT((lt-tk)/10);"  "');
    P.add('IF tk>=lt THEN GO TO {kvtime}');
    P.add('GO TO {kvwait}');
    P.label('kvans');
    P.add('LET an=VAL k$');
    P.add('IF an=d(qi) THEN GO TO {kvgood}');
    P.add('LET lv=lv-1: LET st=0');
    P.add('PRINT AT 17,2; INK 2; PAPER ' + p.paper + '; "ROSSZ VALASZ!"');
    P.add('GO SUB {kvshow}: BEEP .4,0: PAUSE 80: GO TO {kvnext}');
    P.label('kvgood');
    P.add('LET bn=INT((lt-tk)/10): LET sc=sc+100+bn: LET st=st+1');
    P.add('IF st>=3 THEN LET sc=sc+50');
    P.add('PRINT AT 17,2; INK 4; PAPER ' + p.paper +
      '; "HELYES! +";100+bn;" PONT"');
    P.add('BEEP .12,19: BEEP .2,24: PAUSE 60: GO TO {kvnext}');
    P.label('kvtime');
    P.add('LET lv=lv-1: LET st=0');
    P.add('PRINT AT 17,2; INK 2; PAPER ' + p.paper + '; "LEJART AZ IDO!"');
    P.add('GO SUB {kvshow}: BEEP .5,3: PAUSE 80');
    P.label('kvnext');
    P.add('LET qi=qi+1');
    P.add('IF lv<=0 THEN PRINT AT 19,2; INK ' + p.accent +
      '; "PONTOD: ";sc: GO TO {lose}');
    P.add('IF qi>' + qn + ' THEN GO TO {kvend}');
    P.add('GO TO {kvq}');
    P.label('kvend');
    P.add('PRINT AT 8,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "VEGSO PONT: ";sc');
    P.add('IF sc>=' + (qn * 70) + ' THEN GO TO {win}');
    P.add('GO TO {lose}');
    P.label('kvshow');
    P.add('IF d(qi)=1 THEN PRINT AT 18,2; INK ' + p.ink + '; PAPER ' +
      p.paper + '; "HELYES: ";a$(qi)');
    P.add('IF d(qi)=2 THEN PRINT AT 18,2; INK ' + p.ink + '; PAPER ' +
      p.paper + '; "HELYES: ";b$(qi)');
    P.add('IF d(qi)=3 THEN PRINT AT 18,2; INK ' + p.ink + '; PAPER ' +
      p.paper + '; "HELYES: ";c$(qi)');
    P.add('RETURN');
    endScreen(P, 'KVIZBAJNOK LETTEL!', 'NEM SIKERULT A KVIZ');
    udgData(P, ['star']);
    KVIZ_POOL.forEach(function (q) {
      P.add('DATA "' + q[0] + '","' + q[1] + '","' + q[2] + '","' +
        q[3] + '",' + q[4]);
    });
    return finish('kviz', p, P);
  }

  /* ---------------- 22. gepeles gyakorlo, leeso betuk ---------------- */
  function tplGepeles(p0) {
    var p = params(p0, 'GEPELES GYAKORLO');
    var goal = clampInt(p.raw.goal, 200, 50, 1000);
    var lives = clampInt(p.raw.lives, 3, 1, 9);
    var letters = String(p.raw.letters || '').toUpperCase()
      .replace(/[^A-Z]/g, '').slice(0, 20);
    if (!letters) {
      letters = ['ASDF', 'ASDFGH', 'ASDFGHJKL', 'QWERTYUIOP',
        'ABCDEFGHIJKLMNOPQRST'][p.difficulty - 1];
    }
    var P = new Prog();
    var codes = header(P, p, ['star', 'hero'], [
      'NYOMD MEG A LEESO BETUT!',
      'BETUK: ' + letters,
      'CEL: ' + goal + ' PONT, ELET: ' + lives
    ]);
    P.add('LET l$="' + letters + '"');
    P.add('LET sc=0: LET lv=' + lives + ': LET ht=0');
    P.add('CLS: FOR i=1 TO 6: PRINT AT 2,1+i*5; INK 6; PAPER ' +
      p.paper + '; CHR$ ' + codes.star + ': NEXT i');
    P.add('PRINT AT 21,0; PAPER 2; INK 7; ' +
      '"=============================="');
    P.add('PRINT AT 20,24; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.label('genew');
    P.add('LET ix=1+INT(RND*LEN l$): LET cd=CODE l$(ix TO ix)');
    P.add('LET px=2+INT(RND*26): LET py=3');
    P.label('geloop');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;"/' + goal + ' ELET:";lv;" TALALAT:";ht;"  "');
    P.add('PRINT AT py,px; INK ' + p.accent + '; PAPER ' + p.paper +
      '; CHR$ cd');
    P.add('LET k$=INKEY$');
    P.add('IF k$<>"" AND (CODE k$=cd OR CODE k$=cd+32) THEN GO TO {gehit}');
    P.add('IF k$<>"" AND CODE k$>=97 AND CODE k$<=122 THEN GO TO {gewrong}');
    P.add('LET ps=12-' + p.speed + '-' + p.difficulty + '-INT(sc/100)');
    P.add('IF ps<1 THEN LET ps=1');
    P.add('PAUSE ps');
    P.add('PRINT AT py,px; PAPER ' + p.paper + '; " "');
    P.add('LET py=py+1');
    P.add('IF py>=21 THEN GO TO {gemiss}');
    P.add('GO TO {geloop}');
    P.label('gehit');
    P.add('LET sc=sc+10: LET ht=ht+1');
    P.add('PRINT AT py,px; INK 4; PAPER ' + p.paper + '; "*"');
    P.add('BEEP .07,cd-40: PAUSE 8');
    P.add('PRINT AT py,px; PAPER ' + p.paper + '; " "');
    P.add('IF sc>=' + goal + ' THEN GO TO {win}');
    P.add('GO TO {genew}');
    P.label('gewrong');
    P.add('IF sc>=5 THEN LET sc=sc-5');
    P.add('BEEP .15,0: PAUSE 10: GO TO {geloop}');
    P.label('gemiss');
    P.add('LET lv=lv-1: BEEP .35,0');
    P.add('PRINT AT 21,px; PAPER 2; INK 7; CHR$ cd');
    P.add('PAUSE 40');
    P.add('PRINT AT 21,0; PAPER 2; INK 7; ' +
      '"=============================="');
    P.add('IF lv<=0 THEN GO TO {lose}');
    P.add('GO TO {genew}');
    endScreen(P, 'GYORS UJJAID VANNAK!', 'A BETUK GYORSABBAK VOLTAK');
    udgData(P, ['star', 'hero']);
    return finish('gepeles', p, P);
  }

  /* ---------------- 23. zene szekvenszer BEEP hangokkal ---------------- */
  function tplZene(p0) {
    var p = params(p0, 'ZENE SZEKVENSZER');
    var steps = clampInt(p.raw.steps, 16, 8, 16);
    var notesGoal = clampInt(p.raw.notes, Math.ceil(steps / 2), 1, steps);
    var time = clampInt(p.raw.time, 240, 30, 600);
    var preset = clampInt(p.raw.preset, 1, 0, 1);
    var melody = [0, -1, 2, -1, 4, -1, 2, -1, 5, -1, 4, -1, 2, -1, 0, -1];
    var init = [];
    var ct0 = 0;
    for (var i = 0; i < steps; i++) {
      init.push(preset ? melody[i] : -1);
      if (init[i] >= 0) ct0++;
    }
    var spc = steps > 12 ? 1 : 2;
    var dur = ((10 - p.speed) / 20).toFixed(2);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'O/P = LEPES, Q/A = HANGMAGASSAG',
      'SPACE = HANG FEL/LE, G = LEJATSZAS',
      'LEGALABB ' + notesGoal + ' HANG KELL A GYOZELEMHEZ'
    ]);
    P.add('DIM n(' + steps + '): DIM s(13)');
    P.add('FOR i=1 TO 13: READ s(i): NEXT i');
    P.add('FOR i=1 TO ' + steps + ': READ n(i): NEXT i');
    P.add('LET cx=1: LET py=4: LET ct=' + ct0 + ': LET tm=' + time);
    P.add('LET m$="SZERKESZD A DALLAMOT!"');
    P.label('zedrw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "HANG:";ct;"/' + notesGoal + ' IDO:";tm;"  "');
    P.add('PRINT AT 1,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "DALLAM-SZERKESZTO"');
    P.add('FOR r=4 TO 16');
    P.add('FOR i=1 TO ' + steps);
    P.add('PRINT AT r,2+i*' + spc + '; INK 1; PAPER ' + p.paper + '; "."');
    P.add('IF i=cx THEN PRINT AT r,2+i*' + spc + '; INK 0; PAPER ' +
      p.accent + '; "."');
    P.add('IF n(i)=16-r THEN PRINT AT r,2+i*' + spc + '; INK 6; PAPER ' +
      p.paper + '; CHR$ ' + codes.star);
    P.add('NEXT i: NEXT r');
    P.add('PRINT AT 16-py,0; INK 2; PAPER ' + p.paper + '; ">"');
    P.add('PRINT AT 18,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "LEPES:";cx;" HANG:";py');
    P.add('PRINT AT 19,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "O/P LEPES Q/A HANG SPACE FEL/LE"');
    P.add('PRINT AT 20,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "G=LEJATSZAS C=TORLES 0=CSEND"');
    P.add('PRINT AT 21,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('LET tk=0');
    P.label('zewait');
    P.add('LET k$=INKEY$');
    P.add('IF k$="o" AND cx>1 THEN LET cx=cx-1: GO TO {zedrw}');
    P.add('IF k$="p" AND cx<' + steps + ' THEN LET cx=cx+1: GO TO {zedrw}');
    P.add('IF k$="q" AND py<12 THEN LET py=py+1: BEEP .1,s(py+1): ' +
      'GO TO {zedrw}');
    P.add('IF k$="a" AND py>0 THEN LET py=py-1: BEEP .1,s(py+1): ' +
      'GO TO {zedrw}');
    P.add('IF k$=" " THEN GO TO {zetog}');
    P.add('IF k$="0" THEN GO TO {zerest}');
    P.add('IF k$="c" THEN GO TO {zeclear}');
    P.add('IF k$="g" THEN GO TO {zeplay}');
    P.add('LET tk=tk+1: PAUSE 5');
    P.add('IF tk>=10 THEN LET tk=0: LET tm=tm-1: PRINT AT 0,16; INK ' +
      p.accent + '; PAPER ' + p.paper + '; "IDO:";tm;"  "');
    P.add('IF tm<=0 THEN GO TO {lose}');
    P.add('GO TO {zewait}');
    P.label('zetog');
    P.add('IF n(cx)=py THEN LET n(cx)=-1: LET ct=ct-1: BEEP .08,0: ' +
      'GO TO {zedrw}');
    P.add('IF n(cx)<0 THEN LET ct=ct+1');
    P.add('LET n(cx)=py: BEEP .15,s(py+1): GO TO {zedrw}');
    P.label('zerest');
    P.add('IF n(cx)>=0 THEN LET ct=ct-1');
    P.add('LET n(cx)=-1: BEEP .08,0: GO TO {zedrw}');
    P.label('zeclear');
    P.add('FOR i=1 TO ' + steps + ': LET n(i)=-1: NEXT i');
    P.add('LET ct=0: LET m$="MINDEN HANG TOROLVE": GO TO {zedrw}');
    P.label('zeplay');
    P.add('FOR i=1 TO ' + steps);
    P.add('PRINT AT 2,2+i*' + spc + '; INK 2; PAPER ' + p.paper + '; "v"');
    P.add('IF n(i)>=0 THEN BEEP ' + dur + ',s(n(i)+1)');
    P.add('IF n(i)<0 THEN PAUSE ' + (16 - p.speed));
    P.add('PRINT AT 2,2+i*' + spc + '; PAPER ' + p.paper + '; " "');
    P.add('NEXT i');
    P.add('IF ct>=' + notesGoal + ' THEN GO TO {win}');
    P.add('LET m$="KEVES HANG: "+STR$ ct+" / ' + notesGoal + '"');
    P.add('GO TO {zedrw}');
    endScreen(P, 'SZEP DALLAMOT SZEREZTEL!', 'LEJART A STUDIOIDO');
    udgData(P, ['star']);
    P.add('DATA 0,2,4,5,7,9,11,12,14,16,17,19,21');
    P.add('DATA ' + init.join(','));
    return finish('zene', p, P);
  }

  /* AY-3-8912 zene szekvenszer OUT utasitasokkal (128K modban AY mindig be) */
  function tplAyzene(p0) {
    var p = params(p0, 'AY ZENE');
    var steps = clampInt(p.raw.steps, 16, 8, 32);
    var notesGoal = clampInt(p.raw.notes, Math.ceil(steps / 2), 1, steps);
    var time = clampInt(p.raw.time, 240, 30, 600);
    var preset = clampInt(p.raw.preset, 1, 0, 1);
    var pitchPairs = [
      [119,3],[112,3],[106,3],[100,3],[96,3],[90,3],[85,3],[80,3],
      [76,3],[72,3],[68,3],[64,3],[55,2]
    ];
    var melody = [0, -1, 2, -1, 4, -1, 2, -1, 5, -1, 4, -1, 2, -1, 0, -1];
    var init = [];
    var ct0 = 0;
    for (var i = 0; i < steps; i++) {
      init.push(preset ? melody[i % melody.length] : -1);
      if (init[i] >= 0) ct0++;
    }
    var spc = steps > 16 ? 1 : 2;
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'O/P = LEPES, Q/A = HANGMAGASSAG',
      'SPACE = HANG FEL/LE, G = AY LEJATSZAS',
      'LEGALABB ' + notesGoal + ' HANG KELL A GYOZELEMHEZ',
      'AY CHIP: 128K modban mindig be, 48K-n AY interface kell'
    ]);
    P.add('OUT 49152,7: OUT 49153,56');
    P.add('OUT 49152,8: OUT 49153,15');
    P.add('DIM n(' + steps + ')');
    P.add('RESTORE {aymelody}');
    P.add('FOR i=1 TO ' + steps + ': READ n(i): NEXT i');
    P.add('LET cx=1: LET py=4: LET ct=' + ct0 + ': LET tm=' + time);
    P.add('LET m$="AY DALLAM-SZERKESZTO"');
    P.label('ayzedrw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "AY HANG:";ct;"/' + notesGoal + ' IDO:";tm;"  "');
    P.add('PRINT AT 1,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "AY-3-8912 DALLAM-SZERKESZTO"');
    P.add('FOR r=4 TO 16');
    P.add('FOR i=1 TO ' + steps);
    P.add('PRINT AT r,2+i*' + spc + '; INK 1; PAPER ' + p.paper + '; "."');
    P.add('IF i=cx THEN PRINT AT r,2+i*' + spc + '; INK 0; PAPER ' +
      p.accent + '; "."');
    P.add('IF n(i)=16-r THEN PRINT AT r,2+i*' + spc + '; INK 6; PAPER ' +
      p.paper + '; CHR$ ' + codes.star);
    P.add('NEXT i: NEXT r');
    P.add('PRINT AT 16-py,0; INK 2; PAPER ' + p.paper + '; ">"');
    P.add('PRINT AT 18,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "LEPES:";cx;" HANG:";py');
    P.add('PRINT AT 19,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "O/P LEPES Q/A HANG SPACE FEL/LE"');
    P.add('PRINT AT 20,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "G=AY LEJATSZAS C=TORLES 0=CSEND"');
    P.add('PRINT AT 21,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('LET tk=0');
    P.label('aywait');
    P.add('LET k$=INKEY$');
    P.add('IF k$="o" AND cx>1 THEN LET cx=cx-1: GO TO {ayzedrw}');
    P.add('IF k$="p" AND cx<' + steps + ' THEN LET cx=cx+1: GO TO {ayzedrw}');
    P.add('IF k$="q" AND py<12 THEN LET py=py+1: GO TO {ayzedrw}');
    P.add('IF k$="a" AND py>0 THEN LET py=py-1: GO TO {ayzedrw}');
    P.add('IF k$=" " THEN GO TO {ayzedtog}');
    P.add('IF k$="0" THEN GO TO {ayzedrest}');
    P.add('IF k$="c" THEN GO TO {ayzedclear}');
    P.add('IF k$="g" THEN GO TO {ayzedplay}');
    P.add('LET tk=tk+1: PAUSE 5');
    P.add('IF tk>=10 THEN LET tk=0: LET tm=tm-1: PRINT AT 0,16; INK ' +
      p.accent + '; PAPER ' + p.paper + '; "IDO:";tm;"  "');
    P.add('IF tm<=0 THEN GO TO {lose}');
    P.add('GO TO {aywait}');
    P.label('ayzedtog');
    P.add('IF n(cx)=py THEN LET n(cx)=-1: LET ct=ct-1: GO TO {ayzedrw}');
    P.add('IF n(cx)<0 THEN LET ct=ct+1');
    P.add('LET n(cx)=py: GO TO {ayzedrw}');
    P.label('ayzedrest');
    P.add('IF n(cx)>=0 THEN LET ct=ct-1');
    P.add('LET n(cx)=-1: GO TO {ayzedrw}');
    P.label('ayzedclear');
    P.add('FOR i=1 TO ' + steps + ': LET n(i)=-1: NEXT i');
    P.add('LET ct=0: GO TO {ayzedrw}');
    P.label('ayzedplay');
    P.add('CLS: PRINT AT 10,4; INK 6; PAPER 0; "AY LEJATSZAS..."');
    P.add('FOR i=1 TO ' + steps);
    P.add('LET f=n(i)');
    P.add('IF f<0 THEN PAUSE 10: GO TO {ayzednext}');
    P.add('RESTORE {aypitch}');
    P.add('FOR j=0 TO f: READ lo,hi: NEXT j');
    P.add('OUT 49152,0: OUT 49153,lo');
    P.add('OUT 49152,1: OUT 49153,hi');
    P.add('PAUSE 10');
    P.label('ayzednext');
    P.add('NEXT i');
    P.add('OUT 49152,8: OUT 49153,0');
    P.add('GO TO {ayzedrw}');
    P.label('aypitch');
    var pitchData = [];
    pitchPairs.forEach(function (pp) { pitchData.push(pp[0], pp[1]); });
    P.add('DATA ' + pitchData.join(','));
    endScreen(P, 'SZEP AY DALLAMOT SZEREZTEL!', 'LEJART AZ IDO');
    udgData(P, ['star']);
    P.label('aymelody');
    P.add('DATA ' + init.join(','));
    return finish('ayzene', p, P);
  }

  /* 128K lapozott memoria demo: OUT 32765 lapozás, POKE/PEEK 49152+ */
  function tplLapozas(p0) {
    var p = params(p0, 'LAPOZAS DEMO');
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'EZ A DEMO A 128K LAPOZOTT MEMORIAT MUTATJA BE',
      'LAP 0 ES LAP 1 KOZOTT VALTUNK',
      'NYOMJ GOMBOT A DEMO INDITASAHOZ'
    ]);
    P.add('OUT 32765,0');
    P.add('POKE 49152,42');
    P.add('OUT 32765,1');
    P.add('POKE 49152,99');
    P.add('OUT 32765,0');
    P.add('LET a=PEEK 49152');
    P.add('OUT 32765,1');
    P.add('LET b=PEEK 49152');
    P.add('OUT 32765,5');
    P.add('CLS');
    P.add('PRINT AT 4,2; INK 6; PAPER 0; \"LAPOZAS DEMO EREDMENYE\"');
    P.add('PRINT AT 6,2; INK ' + p.ink + '; PAPER ' + p.paper + '; \"LAP 0 ERTEK: \"; a');
    P.add('PRINT AT 8,2; INK ' + p.ink + '; PAPER ' + p.paper + '; \"LAP 1 ERTEK: \"; b');
    P.add('IF a=42 AND b=99 THEN GO TO {win}');
    P.add('GO TO {lose}');
    endScreen(P, 'LAPOZAS MUKODIK!', 'HIBA TORTENT');
    udgData(P, ['star']);
    return finish('lapozas', p, P);
  }

  /* AY-3-8912 hangeffekt generator: lezer, robbanas, ugras, pickup */
  function tplAyeffekt(p0) {
    var p = params(p0, 'AY EFFEKT');
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      '1=LEZER 2=ROBBANAS 3=UGRAS 4=PICKUP',
      'Q = KILITAS AZ EFFEKT TESZTBOL',
      'AY CHIP HASZNALATA 128K MODBAN'
    ]);
    P.add('OUT 49152,8: OUT 49153,15');
    P.label('efewait');
    P.add('LET k$=INKEY$');
    P.add('IF k$="1" THEN GO TO {efelaser}');
    P.add('IF k$="2" THEN GO TO {efeboom}');
    P.add('IF k$="3" THEN GO TO {efejump}');
    P.add('IF k$="4" THEN GO TO {efepickup}');
    P.add('IF k$="q" OR k$="Q" THEN GO TO {win}');
    P.add('GO TO {efewait}');
    P.label('efelaser');
    P.add('OUT 49152,7: OUT 49153,62');
    P.add('FOR f=800 TO 100 STEP -20');
    P.add('LET lo=f-256*INT(f/256): LET hi=INT(f/256)');
    P.add('OUT 49152,0: OUT 49153,lo');
    P.add('OUT 49152,1: OUT 49153,hi');
    P.add('PAUSE 2: NEXT f');
    P.add('OUT 49152,8: OUT 49153,0: GO TO {efewait}');
    P.label('efeboom');
    P.add('OUT 49152,7: OUT 49153,55');
    P.add('OUT 49152,6: OUT 49153,31');
    P.add('FOR f=200 TO 50 STEP -10');
    P.add('LET lo=f-256*INT(f/256): LET hi=INT(f/256)');
    P.add('OUT 49152,0: OUT 49153,lo');
    P.add('OUT 49152,1: OUT 49153,hi');
    P.add('PAUSE 3: NEXT f');
    P.add('OUT 49152,8: OUT 49153,0: GO TO {efewait}');
    P.label('efejump');
    P.add('OUT 49152,7: OUT 49153,62');
    P.add('FOR f=100 TO 800 STEP 20');
    P.add('LET lo=f-256*INT(f/256): LET hi=INT(f/256)');
    P.add('OUT 49152,0: OUT 49153,lo');
    P.add('OUT 49152,1: OUT 49153,hi');
    P.add('PAUSE 2: NEXT f');
    P.add('OUT 49152,8: OUT 49153,0: GO TO {efewait}');
    P.label('efepickup');
    P.add('OUT 49152,7: OUT 49153,62');
    P.add('FOR f=400 TO 800 STEP 40');
    P.add('LET lo=f-256*INT(f/256): LET hi=INT(f/256)');
    P.add('OUT 49152,0: OUT 49153,lo');
    P.add('OUT 49152,1: OUT 49153,hi');
    P.add('PAUSE 2: NEXT f');
    P.add('OUT 49152,8: OUT 49153,0: GO TO {efewait}');
    endScreen(P, 'EFFEKT TESZT KESZ!', 'KILEPTEL');
    udgData(P, ['star']);
    return finish('ayeffekt', p, P);
  }

  /* ---------------- 24. rajzolo kurzorral, szinekkel ---------------- */
  function tplRajz(p0) {
    var p = params(p0, 'RAJZOLO');
    var goal = clampInt(p.raw.goal, 80, 10, 400);
    var moves = clampInt(p.raw.moves, 280 - p.difficulty * 25, 50, 600);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'QAOP = MOZGAS, SPACE = TOLL FEL/LE',
      'C = SZIN, B = ECSET, X = TORLES',
      'G = KESZ. RAJZOLJ ' + goal + ' PONTOT!'
    ]);
    P.add('DIM a(19,30)');
    P.add('LET px=16: LET py=11: LET ci=' + p.accent + ': LET br=0');
    P.add('LET bc=143: LET pen=1: LET dr=0: LET mv=' + moves);
    P.add('CLS: PRINT AT 1,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "================================"');
    P.add('PRINT AT 21,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "=============================="');
    P.add('GO SUB {rahud}: GO SUB {radraw}: GO SUB {racur}');
    P.label('rawait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {rawait}');
    P.add('LET nx=px: LET ny=py');
    P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET nx=px-1');
    P.add('IF (k$="p" OR k$="8") AND px<30 THEN LET nx=px+1');
    P.add('IF (k$="q" OR k$="7") AND py>2 THEN LET ny=py-1');
    P.add('IF (k$="a" OR k$="6") AND py<20 THEN LET ny=py+1');
    P.add('IF k$=" " THEN LET pen=1-pen: BEEP .06,18: GO SUB {rahud}: ' +
      'PAUSE 12: GO TO {rawait}');
    P.add('IF k$="c" THEN GO TO {racol}');
    P.add('IF k$="b" THEN GO TO {rabrush}');
    P.add('IF k$="x" THEN GO TO {raclear}');
    P.add('IF k$="g" OR CODE k$=13 THEN GO TO {rafin}');
    P.add('IF nx=px AND ny=py THEN GO TO {rawait}');
    P.add('LET gx=px: LET gy=py: GO SUB {racell}');
    P.add('LET px=nx: LET py=ny: LET mv=mv-1');
    P.add('GO SUB {radraw}: GO SUB {racur}: GO SUB {rahud}');
    P.add('IF mv<=0 THEN GO TO {rafin}');
    P.add('PAUSE ' + (6 - Math.min(5, p.speed)) + ': GO TO {rawait}');
    P.label('racol');
    P.add('LET ci=ci+1: IF ci>7 THEN LET ci=0');
    P.add('IF ci=' + p.paper + ' THEN LET ci=ci+1: IF ci>7 THEN LET ci=0');
    P.add('BEEP .06,12+ci*2: GO SUB {racur}: GO SUB {rahud}');
    P.add('PAUSE 12: GO TO {rawait}');
    P.label('rabrush');
    P.add('LET br=br+1: IF br>2 THEN LET br=0');
    P.add('IF br=0 THEN LET bc=143');
    P.add('IF br=1 THEN LET bc=' + codes.star);
    P.add('IF br=2 THEN LET bc=35');
    P.add('BEEP .06,20: GO SUB {racur}: PAUSE 12: GO TO {rawait}');
    P.label('raclear');
    P.add('FOR r=1 TO 19: FOR c=1 TO 30: LET a(r,c)=0: NEXT c: NEXT r');
    P.add('FOR r=2 TO 20: PRINT AT r,1; PAPER ' + p.paper +
      '; "                              ": NEXT r');
    P.add('LET dr=0: LET mv=mv-10: BEEP .2,0');
    P.add('GO SUB {radraw}: GO SUB {racur}: GO SUB {rahud}');
    P.add('IF mv<=0 THEN GO TO {rafin}');
    P.add('PAUSE 12: GO TO {rawait}');
    P.label('rafin');
    P.add('IF dr>=' + goal + ' THEN GO TO {win}');
    P.add('IF mv<=0 THEN GO TO {lose}');
    P.add('PRINT AT 21,2; INK 2; PAPER ' + p.paper +
      '; "MEG KELL: ";' + goal + '-dr;" PONT   "');
    P.add('BEEP .2,0: PAUSE 60');
    P.add('PRINT AT 21,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "=============================="');
    P.add('GO TO {rawait}');
    P.label('rahud');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";dr;"/' + goal + ' LEP:";mv;" SZ:";ci;" TOLL:";pen;"  "');
    P.add('RETURN');
    P.label('racur');
    P.add('PRINT AT py,px; INK ci; PAPER ' + p.paper + '; FLASH 1; CHR$ bc');
    P.add('RETURN');
    P.label('radraw');
    P.add('IF pen=0 THEN RETURN');
    P.add('IF a(py-1,px)=0 THEN LET dr=dr+1');
    P.add('LET a(py-1,px)=ci*3+br+1');
    P.add('RETURN');
    P.label('racell');
    P.add('LET v=a(gy-1,gx)');
    P.add('IF v=0 THEN PRINT AT gy,gx; PAPER ' + p.paper + '; " ": RETURN');
    P.add('LET cc=INT((v-1)/3): LET bb=(v-1)-cc*3: LET ch=143');
    P.add('IF bb=1 THEN LET ch=' + codes.star);
    P.add('IF bb=2 THEN LET ch=35');
    P.add('PRINT AT gy,gx; INK cc; PAPER ' + p.paper + '; CHR$ ch');
    P.add('RETURN');
    endScreen(P, 'KESZ A REMEKMU!', 'ELFOGYTAK A LEPESEK');
    udgData(P, ['star']);
    return finish('rajzolo', p, P);
  }

  /* ---------------- 25. kalozkaland, hajo, kincs ---------------- */
  var KALOZ_MAP = [
    '....#.......*........#..........',
    '..*....##..........##.....*.....',
    '......##....#...............#...',
    '.#..........#.....*....##.......',
    '.....*..........##.........*....',
    '..##.......#..........#.........',
    '......*........##.........#..T#.',
    '.#........#.......*....##..###..',
    '....##..........#...............',
    '..*......##..........*....#.....',
    '......#.......##...........##...',
    '.F....#....*.......#.....*......',
    '.....*......#........##.........',
    '..#.......*......#.......*....#.'
  ];
  function tplKaland2(p0) {
    var p = params(p0, 'KALOZKALAND');
    var goldGoal = clampInt(p.raw.gold, 40, 0, 500);
    var food = clampInt(p.raw.food, 70 - p.difficulty * 6, 20, 200);
    var ammo = clampInt(p.raw.ammo, 6, 0, 30);
    var treasure = cleanText(p.raw.treasure, 'KINCSES LADA', 13);
    var P = new Prog();
    var codes = header(P, p, ['ship', 'ghost', 'star', 'flag'], [
      'QAOP = HAJOZAS, SPACE = AGYU',
      'GYUJTS ' + goldGoal + ' ARANYAT (*), KERULD',
      'A SZIKLAT (#) ES A KALOZT!'
    ]);
    P.add('DIM m$(14,32)');
    P.add('FOR r=1 TO 14: READ m$(r): NEXT r');
    P.add('LET px=3: LET py=14: LET gx=28: LET gy=5');
    P.add('LET gd=0: LET fd=' + food + ': LET hp=5: LET am=' + ammo);
    P.add('LET mv=0: LET m$="KERESD A KINCSET: ' + treasure + '"');
    P.add('CLS');
    P.add('FOR r=1 TO 14: PRINT AT r+2,0; INK 5; PAPER 1; m$(r): NEXT r');
    P.label('pzhud');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "AR:";gd;"/' + goldGoal + ' ELELEM:";fd;" ELET:";hp;" AGYU:";am;"  "');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper + '; m$');
    P.add('PRINT AT 18,1; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "F=KIKOTO (20 ARANY: ELELEM+ELET)"');
    P.add('PRINT AT py,px; INK 6; PAPER 1; CHR$ ' + codes.ship);
    P.add('PRINT AT gy,gx; INK 2; PAPER 1; CHR$ ' + codes.ghost);
    P.add('PRINT AT 9,29; INK 6; PAPER 1; CHR$ ' + codes.star);
    P.label('pzwait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {pzwait}');
    P.add('IF k$=" " THEN GO TO {pzfire}');
    P.add('LET nx=px: LET ny=py');
    P.add('IF k$="o" OR k$="5" THEN LET nx=px-1');
    P.add('IF k$="p" OR k$="8" THEN LET nx=px+1');
    P.add('IF k$="q" OR k$="7" THEN LET ny=py-1');
    P.add('IF k$="a" OR k$="6" THEN LET ny=py+1');
    P.add('IF nx=px AND ny=py THEN GO TO {pzwait}');
    P.add('IF nx<0 OR nx>31 OR ny<3 OR ny>16 THEN GO TO {pzrock}');
    P.add('LET t$=m$(ny-2,nx+1)');
    P.add('IF t$="#" THEN GO TO {pzrock}');
    P.add('IF t$="T" AND gd<' + goldGoal + ' THEN GO TO {pzneed}');
    P.add('PRINT AT py,px; INK 5; PAPER 1; m$(py-2,px+1)');
    P.add('LET px=nx: LET py=ny: LET fd=fd-1: LET mv=mv+1');
    P.add('LET m$="HAJOZUNK..."');
    P.add('IF t$="*" THEN LET gd=gd+20: LET m$(py-2,px+1)="." : ' +
      'LET m$="ARANY! +20": BEEP .12,24');
    P.add('IF t$="F" THEN GO SUB {pzport}');
    P.add('IF t$="T" THEN GO TO {win}');
    P.add('IF fd<=0 THEN GO TO {lose}');
    P.add('GO SUB {pzpirate}');
    P.add('IF hp<=0 THEN GO TO {lose}');
    P.add('IF mv-12*INT(mv/12)=0 THEN GO SUB {pzwind}');
    P.add('IF fd<=0 THEN GO TO {lose}');
    P.add('PAUSE ' + (7 - Math.min(6, p.speed)) + ': GO TO {pzhud}');
    P.label('pzrock');
    P.add('LET m$="SZIKLA! NEM MEHETSZ ARRA"');
    P.add('BEEP .2,0: PAUSE 20: GO TO {pzhud}');
    P.label('pzneed');
    P.add('LET m$="KELL MEG ARANY A KINCSHEZ!"');
    P.add('BEEP .2,3: PAUSE 20: GO TO {pzhud}');
    P.label('pzport');
    P.add('IF gd>=20 AND (fd<40 OR hp<5) THEN LET gd=gd-20: ' +
      'LET fd=fd+30: LET hp=hp+1: LET m$="KIKOTO: ELELEM ES JAVITAS"');
    P.add('IF hp>5 THEN LET hp=5');
    P.add('BEEP .1,16: BEEP .15,21: RETURN');
    P.label('pzfire');
    P.add('IF am<=0 THEN LET m$="NINCS AGYUGOLYO!": BEEP .2,0: ' +
      'PAUSE 20: GO TO {pzhud}');
    P.add('LET am=am-1: LET fd=fd-1');
    P.add('BEEP .3,6: BEEP .3,2');
    P.add('LET ht=0');
    P.add('IF ABS(gx-px)+ABS(gy-py)<=3 THEN LET ht=1: LET gd=gd+30: ' +
      'LET m$="KALOZHAJO ELSULLYESZTVE! +30": GO SUB {pzrespawn}');
    P.add('IF ht=0 THEN LET m$="AGYULOVES MELLEMENT"');
    P.add('IF fd<=0 THEN GO TO {lose}');
    P.add('PAUSE 30: GO TO {pzhud}');
    P.label('pzrespawn');
    P.add('PRINT AT gy,gx; INK 5; PAPER 1; m$(gy-2,gx+1)');
    P.add('LET gx=28: LET gy=5: RETURN');
    P.label('pzpirate');
    P.add('IF mv-' + (7 - p.difficulty) + '*INT(mv/' + (7 - p.difficulty) +
      ')<>0 THEN RETURN');
    P.add('LET ox=gx: LET oy=gy');
    P.add('IF ABS(px-gx)>=ABS(py-gy) AND gx<px THEN LET gx=gx+1');
    P.add('IF ABS(px-gx)>=ABS(py-gy) AND gx>px THEN LET gx=gx-1');
    P.add('IF ABS(px-gx)<ABS(py-gy) AND gy<py THEN LET gy=gy+1');
    P.add('IF ABS(px-gx)<ABS(py-gy) AND gy>py THEN LET gy=gy-1');
    P.add('IF gx<0 OR gx>31 OR gy<3 OR gy>16 THEN LET gx=ox: LET gy=oy: RETURN');
    P.add('LET t$=m$(gy-2,gx+1)');
    P.add('IF t$="#" OR t$="T" OR t$="F" THEN LET gx=ox: LET gy=oy: RETURN');
    P.add('PRINT AT oy,ox; INK 5; PAPER 1; m$(oy-2,ox+1)');
    P.add('IF gx=px AND gy=py THEN LET hp=hp-1: ' +
      'LET m$="KALOZTAMADAS! -1 ELET": BEEP .4,0: GO SUB {pzrespawn}');
    P.add('RETURN');
    P.label('pzwind');
    P.add('LET wd=INT(RND*4): LET nx=px: LET ny=py');
    P.add('IF wd=0 THEN LET nx=px+1');
    P.add('IF wd=1 THEN LET nx=px-1');
    P.add('IF wd=2 THEN LET ny=py+1');
    P.add('IF wd=3 THEN LET ny=py-1');
    P.add('IF nx<0 OR nx>31 OR ny<3 OR ny>16 THEN RETURN');
    P.add('IF m$(ny-2,nx+1)<>"." THEN RETURN');
    P.add('PRINT AT py,px; INK 5; PAPER 1; m$(py-2,px+1)');
    P.add('LET px=nx: LET py=ny: LET m$="SZEL FUVOTT ODABB!"');
    P.add('BEEP .15,9: RETURN');
    endScreen(P, 'MEGVAN A KINCS!', 'A TENGER GYORZOTT');
    udgData(P, ['ship', 'ghost', 'star', 'flag']);
    KALOZ_MAP.forEach(function (row) { P.add('DATA "' + row + '"'); });
    return finish('kaloz', p, P);
  }

  /* ---------------- 26. western parbaj / kocsmai kaland ---------------- */
  function tplWestern(p0) {
    var p = params(p0, 'WESTERN PARBAJ');
    var money = clampInt(p.raw.money, 100, 20, 999);
    var goal = clampInt(p.raw.rounds, 3, 1, 9);
    var bet = clampInt(p.raw.bet, 20, 5, 200);
    var hours = clampInt(p.raw.hours, 26 - p.difficulty * 2, 8, 60);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'ghost', 'star'], [
      'A KOCSMABAN KESZULJ FEL, MAJD',
      'PARBAJOZZ! SPACE = TUZ, DE NE',
      'LOJJ KORAN! GYOZELEM: ' + goal + ' PARBAJ'
    ]);
    P.add('LET mn=' + money + ': LET hp=10: LET am=3: LET fm=0');
    P.add('LET dk=0: LET hr=1: LET m$="UDVOZOL A SALOONBAN!"');
    P.label('wedrw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PENZ:";mn;" ELET:";hp;" GOLYO:";am;" HIR:";fm;"/' + goal + '"');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "ORA:";hr;"/' + hours + ' ITAL:";dk;"   "');
    P.add('PRINT AT 3,8; INK 2; PAPER ' + p.paper +
      '; "_______________"');
    P.add('PRINT AT 4,8; INK 6; PAPER ' + p.paper + '; "|  S A L O O N  |"');
    P.add('PRINT AT 5,8; INK 2; PAPER ' + p.paper + '; "|_____________|"');
    P.add('PRINT AT 7,12; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.add('PRINT AT 7,18; INK 3; PAPER ' + p.paper + '; CHR$ ' + codes.ghost);
    P.add('PRINT AT 7,15; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.star);
    P.add('PRINT AT 9,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "1 ITAL (10): +2 ELET, +1 ITAL"');
    P.add('PRINT AT 11,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "2 POKER (TET ' + bet + '): NYERHETSZ"');
    P.add('PRINT AT 13,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "3 GOLYO (15): +3 GOLYO"');
    P.add('PRINT AT 15,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "4 PARBAJ AZ UTCAN!"');
    P.add('PRINT AT 18,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('IF am=0 AND mn<15 THEN GO TO {lose}');
    P.add('IF hr>' + hours + ' THEN GO TO {lose}');
    P.label('wewait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {wewait}');
    P.add('IF k$="1" THEN GO TO {wedrink}');
    P.add('IF k$="2" THEN GO TO {wepoker}');
    P.add('IF k$="3" THEN GO TO {weammo}');
    P.add('IF k$="4" THEN GO TO {weduel}');
    P.add('GO TO {wewait}');
    P.label('wedrink');
    P.add('IF mn<10 THEN LET m$="NINCS PENZED ITALRA!": BEEP .2,0: ' +
      'GO TO {wedrw}');
    P.add('LET mn=mn-10: LET hp=hp+2: LET dk=dk+1: LET hr=hr+1');
    P.add('IF hp>12 THEN LET hp=12');
    P.add('LET m$="JO ITAL! DE LASSITJA A KEZED"');
    P.add('BEEP .1,14: BEEP .15,18: GO TO {wedrw}');
    P.label('wepoker');
    P.add('IF mn<' + bet + ' THEN LET m$="NINCS PENZED A TETRE!": ' +
      'BEEP .2,0: GO TO {wedrw}');
    P.add('LET hr=hr+1');
    P.add('IF RND<.45 THEN LET mn=mn+' + bet + ': ' +
      'LET m$="NYERTEL A POKERBEN! +' + bet + '": BEEP .12,21: GO TO {wedrw}');
    P.add('LET mn=mn-' + bet + ': LET m$="VESZTETTEL A POKERBEN! -' +
      bet + '": BEEP .3,3: GO TO {wedrw}');
    P.label('weammo');
    P.add('IF mn<15 THEN LET m$="NINCS PENZED GOLYORA!": BEEP .2,0: ' +
      'GO TO {wedrw}');
    P.add('LET mn=mn-15: LET am=am+3: LET hr=hr+1');
    P.add('LET m$="3 GOLYO A TARBAN"');
    P.add('BEEP .08,24: GO TO {wedrw}');
    P.label('weduel');
    P.add('IF am<=0 THEN LET m$="NINCS GOLYOD A PARBAJHOZ!": ' +
      'BEEP .2,0: GO TO {wedrw}');
    P.add('CLS: PAPER 6: CLS');
    P.add('PRINT AT 1,24; INK 2; PAPER 6; CHR$ ' + codes.star);
    P.add('PRINT AT 3,2; INK 0; PAPER 6; "PARBAJ DELBEN..."');
    P.add('FOR r=19 TO 21: PRINT AT r,0; PAPER 4; ' +
      '"                                ": NEXT r');
    P.add('PRINT AT 17,2; INK 4; PAPER 6; "#": PRINT AT 18,2; INK 4; PAPER 6; "#"');
    P.add('PRINT AT 17,28; INK 4; PAPER 6; "#": PRINT AT 18,28; INK 4; PAPER 6; "#"');
    P.add('PRINT AT 18,6; INK 1; PAPER 6; CHR$ ' + codes.hero);
    P.add('PRINT AT 18,25; INK 2; PAPER 6; CHR$ ' + codes.ghost);
    P.add('PRINT AT 5,2; INK 0; PAPER 6; "KESZULJ... NE LOJJ KORAN!"');
    P.add('LET wt=60+INT(RND*110): LET ef=0');
    P.add('FOR i=1 TO wt');
    P.add('IF INKEY$=" " THEN LET ef=1: LET i=999');
    P.add('PAUSE 1: NEXT i');
    P.add('LET am=am-1: LET hr=hr+1');
    P.add('IF ef=1 THEN GO TO {weearly}');
    P.add('PRINT AT 8,12; INK 7; PAPER 2; FLASH 1; " TUZ!!! "');
    P.add('BEEP .15,30');
    P.add('LET rt=0');
    P.label('wereact');
    P.add('IF INKEY$=" " THEN GO TO {weshot}');
    P.add('LET rt=rt+1: PAUSE 1');
    P.add('IF rt>80 THEN LET rt=99: GO TO {weshot}');
    P.add('GO TO {wereact}');
    P.label('weshot');
    P.add('LET th=' + (33 - p.difficulty * 3 - (p.speed - 3)) + '+dk*2');
    P.add('IF th<8 THEN LET th=8');
    P.add('IF dk>0 THEN LET dk=dk-1');
    P.add('IF rt<=th THEN GO TO {wewin}');
    P.add('LET hp=hp-3');
    P.add('PRINT AT 10,2; INK 2; PAPER 6; "AZ ELLENFEL LOTT ELOSZOR!"');
    P.add('PRINT AT 18,6; INK 2; PAPER 6; "X"');
    P.add('BEEP .4,2: PAUSE 120: GO TO {weafter}');
    P.label('wewin');
    P.add('LET fm=fm+1: LET mn=mn+40');
    P.add('PRINT AT 10,2; INK 1; PAPER 6; "GYORSABB VOLTAL! +40 PENZ"');
    P.add('PRINT AT 18,25; INK 2; PAPER 6; "X"');
    P.add('BEEP .12,19: BEEP .12,24: BEEP .3,28: PAUSE 120');
    P.add('GO TO {weafter}');
    P.label('weearly');
    P.add('LET hp=hp-2');
    P.add('IF dk>0 THEN LET dk=dk-1');
    P.add('PRINT AT 8,2; INK 2; PAPER 6; "KORAN LOTTEL! -2 ELET"');
    P.add('BEEP .4,0: PAUSE 120');
    P.label('weafter');
    P.add('PAPER ' + p.paper + ': BORDER ' + p.border);
    P.add('LET m$="VISSZA A KOCSMABA..."');
    P.add('IF fm>=' + goal + ' THEN GO TO {win}');
    P.add('IF hp<=0 THEN GO TO {lose}');
    P.add('IF hr>' + hours + ' THEN GO TO {lose}');
    P.add('GO TO {wedrw}');
    endScreen(P, 'A NYUGAT LEGGYORSABB KEZE!', 'A VAROS ELFELEJTETT');
    udgData(P, ['hero', 'ghost', 'star']);
    return finish('western', p, P);
  }

  function tplGyujtogetos(p0) {
    var p = params(p0, 'CSILLAGGYUJTES');
    var stars = clampInt(p.raw.stars, 3, 3, 20);
    var time = clampInt(p.raw.time, 60, 15, 300);
    var lives = clampInt(p.raw.lives, 3, 1, 9);
    var speed = clampInt(p.raw.speed, 3, 1, 9);
    var fixed = p.raw.fixedStar === true || p.raw.fixedStar === 1 || p.raw.fixedStar === 'true';
    var starX = clampInt(p.raw.starX, 18, 0, 31);
    var starY = clampInt(p.raw.starY, 12, 1, 21);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'star'], [
      'GYUJTS OSSZE ' + stars + ' CSILLAGOT',
      'OQ VAGY 5678 = MOZGAS',
      'SZINES GRAFIKA ES BEEP'
    ]);
    P.add('LET l=' + lives);
    P.label('newlife');
    P.add('CLS');
    P.add('LET x=16: LET y=12: LET s=0: LET t=' + time + ': LET f=0: LET d=0');
    if (fixed) P.add('LET a=' + starX + ': LET b=' + starY);
    else P.add('LET a=INT(RND*30)+1: LET b=INT(RND*18)+2');
    P.add('PRINT AT b,a; INK ' + p.accent + '; PAPER ' + p.paper + '; CHR$ ' + codes.star);
    P.label('loop');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper + '; "P:";s;" I:";t;" L:";l');
    P.add('PRINT AT y,x; INK ' + p.ink + '; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.add('PAUSE ' + speed);
    P.add('LET f=f+1');
    P.add('IF f>=12 THEN LET t=t-1');
    P.add('IF f>=12 THEN LET f=0');
    P.add('IF t<=0 THEN GO TO {timeout}');
    P.add('LET ox=x: LET oy=y');
    P.add('LET k$=INKEY$');
    P.add('PRINT AT y,x; INK ' + p.ink + '; PAPER ' + p.paper + '; " "');
    P.add('IF k$="o" OR k$="O" OR k$="5" THEN LET x=x-1');
    P.add('IF k$="p" OR k$="P" OR k$="8" THEN LET x=x+1');
    P.add('IF k$="q" OR k$="Q" OR k$="7" THEN LET y=y-1');
    P.add('IF k$="a" OR k$="A" OR k$="6" THEN LET y=y+1');
    P.add('IF x<0 THEN LET x=0');
    P.add('IF x>31 THEN LET x=31');
    P.add('IF y<1 THEN LET y=1');
    P.add('IF y>21 THEN LET y=21');
    P.add('LET c=0');
    P.add('IF ox<>a OR oy<>b THEN LET d=1');
    P.add('IF x=a AND y=b AND d=1 THEN LET c=1');
    P.add('IF c=1 THEN LET d=0');
    P.add('IF c=1 THEN LET s=s+1');
    P.add('IF c=1 THEN PRINT AT b,a; INK ' + p.accent + '; PAPER ' + p.paper + '; " "');
    if (fixed) P.add('IF c=1 THEN LET a=' + starX + ': LET b=' + starY);
    else {
      P.add('IF c=1 THEN LET a=INT(RND*30)+1');
      P.add('IF c=1 THEN LET b=INT(RND*18)+2');
    }
    P.add('IF c=1 THEN PRINT AT b,a; INK ' + p.accent + '; PAPER ' + p.paper + '; CHR$ ' + codes.star);
    P.add('IF s>=' + stars + ' THEN GO TO {winpre}');
    P.add('GO TO {loop}');
    P.label('timeout');
    P.add('LET l=l-1');
    P.add('IF l>0 THEN GO TO {newlife}');
    P.add('GO TO {losepre}');
    P.label('winpre');
    P.add('CLS');
    P.add('GO TO {win}');
    P.label('losepre');
    P.add('CLS');
    P.add('GO TO {lose}');
    endScreen(P, 'MIND MEGVAN!', 'LEJART AZ IDO');
    udgData(P, ['hero', 'star']);
    return finish('gyujtogetos', p, P);
  }

  /* ---------------- tudásbázis rendszerprompt ---------------- */
  var SYS = [
    'You generate ZX Spectrum 16K and 48K games inside RETROHUB. A built-in compiler turns your reply into a loadable .tap file and loads it into the emulator. If compilation fails, the exact error is sent back to you; fix it and reply with the complete corrected code.',
    '',
    'For the structured workflow reply with an optional ```spectrum-plan JSON block followed by EXACTLY ONE source fenced block. Legacy single source blocks are also accepted. The plan describes genre, view, controls, levels, enemies, collectibles, score, lives, difficulty, sound, title, graphics, titleScreen and endScreens; set memory to 16 or 48.',
    '```spectrum-template',
    '{"template":"labirintus","title":"...","time":90,"difficulty":2}',
    '```',
    'Plan example: ```spectrum-plan {"genre":"gyujtogetos","engine":"mc","memory":16,"levels":1,"lives":3} ``` then a source block.',
    'or ```basic ... ``` with a full BASIC listing, or ```asm ... ``` with Z80 assembly.',
    '',
    'PREFER a template when the request fits one: templates are proven colour game engines with beeper sound, only parameters change. Templates:',
    '- "gyujtogetos": ZX81-váz felfelé portolva, színes csillaggyűjtés, HUD, életek, idő, BEEP, win/lose és R újraindítás. Params: title, stars (3-20), time (15-300), lives (1-9), speed (1-9), colours. fixedStar/starX/starY csak determinisztikus teszthez.',
    '- "gyujtogetos_mc": ugyanaz kompakt Z80 gépi kóddal; memory:16 esetén ORG 24576/BUF 32000, memory:48 esetén ORG 32768/BUF 45056.',
    '- "labirintus": colour maze, QAOP movement, dots, chasing ghost, countdown. Params: title, time (20-300 s), difficulty (1-5 ghost speed), speed, wall/paper/ink/accent/border (0-7).',
    '- "platform": platform game, gravity jump (Q), stars, flag goal, 3 lives. Params: title, difficulty, speed, layout (1-3), colours.',
    '- "akcio": Galaga-style shooter, O/P move, SPACE fire, alien formation, bombs, lives. Params: title, rows (2-5), cols (4-9), difficulty, speed, colours.',
    '- "kaland": graphic adventure, 6 rooms, key, locked door, treasure, step limit. Params: title, theme ("var" castle / "erdo" forest / "urhajo" spaceship), treasure (name), difficulty.',
    '- "autos": car simulator, scrolling road, steering, throttle/brake, obstacles, distance goal. Params: title, speed, difficulty, roadWidth (6-16), distance (100-2000), colours.',
    '- "repulos": flight simulator, altitude/speed/fuel gauges, wind gusts, runway landing. Params: title, distance (100-900), wind (0-5), difficulty, colours.',
    "- \"fps\": first-person maze with column raycasting, O/P turn, Q/A forward/back, stars, exit, countdown. Params: title, time (30-300), difficulty, speed, wall/sky/ground/paper/ink/accent/border (0-7).",
    "- \"thirdperson\": behind-view adventure, hero at bottom centre, perspective steps, O/P strafe, Q jump, stars, monsters, flag goal. Params: title, distance (30-200), lives (1-5), difficulty, speed, sky/ground, colours.",
    "- \"openttd\": transport tycoon, 6 towns on a rail loop, trains earn fares, towns grow, B buys a train. Params: title, goal, money, cost, months, speed, colours.",
    "- \"settlers\": settler builder, QAOP cursor, 1/2/3 build woodcutter/mine/farm, workers wander, wood/stone/food per round (SPACE). Params: title, goal (buildings), rounds, wood, difficulty, colours.",
    "- \"rpg\": top-down RPG, QAOP move, SPACE attack, monsters chase, HP/XP/level, potions, treasure. Params: title, monsters, hp, difficulty, wall, colours.",
    "- \"strategia\": turn-based tactics, cursor select/move/attack units, E end turn, enemy AI moves and attacks. Params: title, units (3-6), enemyHp, difficulty, colours.",
    "- \"varosepito\": city builder grid, 1 house 2 road 3 park X demolish, population, tax income per month (SPACE). Params: title, goal (population), money, months, tax, colours.",
    "- \"kereskedo\": trader sim, 5 cities, 4 goods with changing prices, buy/sell (O/P, B/N x10), travel 1-5, wealth goal. Params: title, goal, money, days, capacity, travel, colours.",
    "- \"foci\": penalty shootout, QAOP aim, SPACE shoot, moving/diving keeper, goals counter. Params: title, shots, need, difficulty, speed, colours.",
    "- \"verseny\": top-down circuit race, Q/A throttle/brake, O/P lane, rival car, oil spots, laps and timer. Params: title, laps (1-9), difficulty, speed, colours.",
    "- \"puzzle\": sliding number puzzle, QAOP cursor, SPACE slide, move counter and limit. Params: title, size (3-4), moves, difficulty, colours.",
    "- \"sakk\": chess-like board game, cursor select/move with piece rules, capture the enemy king, simple enemy AI. Params: title, difficulty, colours.",
    "- \"kartya\": blackjack (21), Q/A bet, SPACE deal/hit, S stand, dealer draws to 17, money goal. Params: title, money, goal, bet, colours.",
    "- \"szoveges\": graphic text adventure, 7 locations, choices 1-3, items (key/lamp/sword), step limit. Params: title, steps, treasure, difficulty, colours.",
    "- \"snake\": Snake game, QAOP steering, eat stars and grow, walls and own body are deadly. Params: title, target (3-40 stars), startLen (3-10), difficulty, speed, food/paper/ink/accent/border (0-7).",
    "- \"breakout\": Breakout brick breaker, O/P paddle, bouncing ball, lives. Params: title, rows (2-6 brick rows), lives (1-9), width (4-10 paddle), difficulty, speed, colours.",
    "- \"tetris\": Falling tetrominoes, O/P move, Q rotate, A/space drop, clear lines. Params: title, lines (1-30 target), difficulty, speed, colours.",
    "- \"pacman\": Dot-eating maze, QAOP, chasing ghosts, power stars let you eat ghosts, lives. Params: title, ghosts (1-4), lives (1-9), difficulty, speed, colours.",
    "- \"frogger\": Frog crossing: ride logs on the river, dodge cars on the road, fill home slots. Params: title, lives (1-9), homes (2-4), time (30-300), difficulty, speed, colours.",
    "- \"urlovo\": Vertical space shooter, O/P move, SPACE fire, descending aliens drop bombs, starfield. Params: title, kills (4-60), lives (1-9), difficulty, speed, colours.",
    "- \"tank\": Tank battle in a walled arena, QAOP move, SPACE fire in facing direction, enemy tanks shoot back. Params: title, tanks (1-4), enemyHp (1-5), hp (3-30), difficulty, speed, colours.",
    "- \"tengeralattjaro\": Submarine: QAOP depth/position, SPACE torpedo up at surface ships, mines, depth charges, oxygen refills near surface. Params: title, ships (1-10), oxygen (40-400), difficulty, speed, colours.",
    "- \"vonatos\": Train simulator: Q throttle, A brake, stop precisely at each station before time runs out. Params: title, stations (2-8), distance (120-900 per leg), time (80-600), difficulty, speed, colours.",
    "- \"repuloharc\": Horizontal air combat: QAOP fly, SPACE fire right, enemy planes shoot back, HP. Params: title, kills (3-40), hp (3-30), difficulty, speed, colours.",
    "- \"dungeon\": Dungeon crawl: QAOP move, SPACE attack adjacent monsters, collect treasures, traps and potions, exit flag. Params: title, treasures (2-10), monsters (1-4), hp (5-40), difficulty, speed, colours.",
    "- \"sokoban\": Sokoban box pushing, QAOP, U restart, 3 levels, move limit. Params: title, level (1-3), moves (60-600), difficulty, colours.",
    "- \"aknakereso\": Minesweeper: QAOP cursor, SPACE reveal (first click safe, flood fill), M flag. Params: title, width (6-16), height (6-13), mines, difficulty, colours.",
    "- \"memory\": Memory pairs card game: QAOP cursor, SPACE flip, attempt limit. Params: title, pairs (6/8/10/12), moves, difficulty, colours.",
    "- \"negyes\": Connect Four vs computer (win/block AI), O/P choose column, SPACE drop. Params: title, first (1 player / 2 computer), difficulty, colours.",
    "- \"reversi\": Reversi vs computer with corner strategy, QAOP cursor, SPACE place and flip discs. Params: title, difficulty, colours.",
    "- \"dama\": Checkers vs computer: QAOP cursor, SPACE select/move, captures and kings. Params: title, rows (2-3 piece rows), difficulty, colours.",
    "- \"golf\": Golf: Q/A angle, O/P power, SPACE hit, wind, sand, multiple holes vs par. Params: title, holes (1-9), par (2-6), wind (0-5), difficulty, speed, colours.",
    "- \"tenisz\": Tennis/pong vs computer paddle, Q/A move, first to target points, ball speeds up. Params: title, points (3-21), paddle (3-8 height), difficulty, speed, colours.",
    "- \"boksz\": Boxing vs opponent: O/P move, SPACE punch, A low punch, Q block, HP/stamina/timer, telegraphed enemy punches. Params: title, hp (10-80), enemyHp (10-90), time (30-300), difficulty, speed, colours.",
    "- \"farm\": farm simulator, buy seed, hire workers, irrigate, harvest income per day. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"gyar\": factory production simulator, raw material, machines, maintenance. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"kikoto\": harbour simulator, ships, cargo, cranes, advertising. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"legitarsasag\": airline simulator, flights, fuel, passengers. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"hotel\": hotel simulator, guests, rooms, renovation. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"etterem\": restaurant simulator, orders, chefs, menu development. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"banya\": mine simulator, digging ore, miners, safety. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"olaj\": oil drilling simulator, wells, drill heads, exploration. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"urkolonia\": space colony simulator, oxygen, energy, modules. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"allatkert\": zoo simulator, visitors, feed, enclosures. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"korhaz\": hospital simulator, patients, doctors, medicine. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"iskola\": school simulator, students, teachers, textbooks. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"ujsag\": newspaper publishing simulator, paper, journalists, printing press. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"filmstudio\": film studio simulator, shooting, sets, actors, effects. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.",
    "- \"kviz\": quiz game, 3-choice questions, per-question timer, score, lives, streak bonus. Params: title, difficulty, speed, colours, questions (3-10), time (5-30 s), lives, topic.",
    "- \"gepeles\": typing trainer, falling letters to press before they land, score and lives. Params: title, difficulty, speed, colours, goal, lives, letters (custom A-Z set).",
    "- \"zene\": music sequencer, place notes on a grid, BEEP playback, compose enough notes to win. Params: title, difficulty, speed (tempo), colours, steps (8-16), notes, time, preset (0/1).",
    "- \"rajzolo\": drawing program, cursor, 8 colours, 3 brushes, pen up/down, clear, point goal. Params: title, difficulty, speed, colours, goal, moves.",
    "- \"kaloz\": pirate adventure, sail a sea map, collect gold, cannon vs pirate ship, wind, port, treasure. Params: title, difficulty, speed, colours, gold, food, ammo, treasure (name).",
    "- \"western\": western saloon and duel, drink/poker/ammo choices, reaction-time shootout. Params: title, difficulty, speed, colours, money, rounds (duels to win), bet, hours.",
    'MACHINE-CODE templates (Z80, full speed, colour + beeper, PREFER these for action/arcade/3D/strategy requests; add "engine":"mc" or use the _mc name): gyujtogetos_mc, labirintus_mc, platform_mc, galaga_mc, pacman_mc, fps_mc (raycast), thirdperson_mc, openttd_mc, settlers_mc, kaland_mc, autos_mc, sokoban_mc, snake_mc, donkey_mc, breakout_mc, dungeon_mc, rpg_mc, vonatos_mc, repulos_mc, plus useful machine-code apps: naptar_mc (calendar 2000-2035, params year/month/day, QAOP day, F/G month, T/B year), szovegszerkeszto_mc (32x20 text editor, param text, typing/ENTER/DELETE/arrows), szamologep_mc (calculator + - * /, signed -9999..9999). Params: title, speed, difficulty, time, colours. Plain names are the BASIC versions; "engine":"basic" forces BASIC, "engine":"mc" forces machine code where available.',
    'MACHINE-CODE OPTIONS: some _mc templates accept an "options" object (flat keys also work), e.g. {"template":"fps_mc","options":{"aliens":true,"splitScreen":"versus"}}. Every option changes the generated machine code. fps_mc: wallVariety (textured/coloured wall types), aliens (armed aliens in the view, they shoot, SPACE shoots back), handWeapon (visible hand/weapon), weaponSwitch (1/2/3 or F, different ammo/damage), pickups (ammo/health/points), goal (goal text on title + win condition; string value = custom text), splitScreen "versus" (two half-screen raycast views, P1 QAOP+SPACE vs P2 Z/X/W/S+C, first to 3 hits) or "coop" (together against aliens). galaga_mc: twoPlayer (P2 Z/X+C), bonusLevel (extra harder final wave), coins (falling money), shop (between waves: 1 life / 2 fast fire / 3 shield), wavePattern "sine"|"zigzag"|"dive". platform_mc: instructions (text or true), collectibles (gems/hearts/keys), enemies (patrolling monsters, stomp them), goal. settlers_mc: resources (F house costs wood+stone, T blacksmith makes weapons, B soldier costs money+weapon), modern (S power plant, houses need energy, G road with a vehicle driving on it), goal. autos_mc and vonatos_mc: splitScreen "versus"|"coop" (two players, autos P1 O/P+Q/A vs P2 Z/X+W/S; vonatos P1 Q/A+SPACE vs P2 W/S+C). repulos_mc has no split screen. GRAPHICS/SETTINGS options for _mc templates: loadingScreen (attribute-graphics loading picture with progress bar before the title), settings (pre-game settings screen: speed/difficulty/sound, 1/2/3 select, Q/A adjust, ENTER start; sound toggles beeper, speed changes game pace, difficulty changes countdown/galaga pace), background (galaga_mc starfield, platform_mc star/mountain backdrop, fps_mc stars in the sky; value true or "mountains"), bigSprites (galaga_mc 2x2 ship and wider aliens), animatedSprites (platform_mc running hero and animated enemies). Combine options freely when the request asks for them; omit options for the plain game.',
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
    '- Machine code: use ORG 32768 and BUF 45056 for 48K; use ORG 24576 and BUF 32000 for 16K, with the code ending below 32768. The BASIC loader (CLEAR org-1 / LOAD "" CODE org / RANDOMIZE USR org) is generated automatically. Do NOT write the loader. Screen bitmap at 16384 (6144 bytes, interleaved thirds), attributes at 22528 (768 bytes, row*32+col). Keyboard: IN A,(254) with row select in high byte, bits active low; or read LAST_K system variable 23560. Beeper: OUT (254),A bit 4 toggles the speaker, bit 0-2 border colour. IM 1 interrupt at 50 Hz; HALT waits for frame. Return with RET to BASIC or loop forever, but never crash into ROM.',
    '- Honesty: templates are parameterized reference engines, not output program files. Distinguish fixed template data, parameters and genuinely generated BASIC/assembly; emulator proof and real-hardware proof are separate.',
    '- Quality bar: title screen with instructions, HUD (score/lives/time), win AND lose endings, restart key, colour used deliberately, BEEP effects for actions, no placeholder text.'
  ].join('\n');

  var TEMPLATES = {
    gyujtogetos: { desc: 'ZX81-váz felfelé portolva: színes csillaggyűjtés, életek és beeper', build: tplGyujtogetos },
    labirintus: { desc: 'Színes labirintus szellemmel, visszaszámlálóval', build: tplLabirintus },
    platform: { desc: 'Platformjáték gravitációval, csillagokkal, zászlóval', build: tplPlatform },
    akcio: { desc: 'Galaga-stílusú űrhajós lövöldözős', build: tplAkcio },
    kaland: { desc: 'Grafikus kaland kulccsal, kincstárral', build: tplKaland },
    autos: { desc: 'Autós szimulátor görgő úttal, akadályokkal', build: tplAutos },
    repulos: { desc: 'Repülős szimulátor leszállással', build: tplRepulos },
    fps: { desc: 'Első személyű labirintus sugárvetéssel', build: tplFps },
    thirdperson: { desc: 'Hátulnézetes kaland perspektív platformokkal', build: tplThird },
    openttd: { desc: 'Vasútvonal-építő városokkal, vonatokkal', build: tplOpenttd },
    settlers: { desc: 'Telepes-építő nyersanyag-termeléssel', build: tplSettlers },
    rpg: { desc: 'Felülnézetes RPG szörnyekkel, kinccsel', build: tplRpg },
    strategia: { desc: 'Körökre osztott egységcsata', build: tplStrategia },
    varosepito: { desc: 'Városépítő házakkal, utakkal, adóval', build: tplVaros },
    kereskedo: { desc: 'Kereskedő szimulátor változó árakkal', build: tplKereskedo },
    foci: { desc: 'Büntetőrúgás mozgó kapussal', build: tplFoci },
    verseny: { desc: 'Felülnézetes körverseny ellenféllel', build: tplVerseny },
    puzzle: { desc: 'Tologatós számkirakó', build: tplPuzzle },
    sakk: { desc: 'Sakk jellegű táblajáték egyszerű ellenféllel', build: tplSakk },
    kartya: { desc: 'Huszonegy kártyajáték téttel', build: tplKartya },
    szoveges: { desc: 'Grafikus szöveges kaland tárgyakkal', build: tplSzoveges },
    snake: { desc: 'Kígyó csillaggyűjtéssel, növekvő testtel', build: tplSnake },
    breakout: { desc: 'Falbontó ütővel, téglasorokkal, életekkel', build: tplBreakout },
    tetris: { desc: 'Hulló tetrominók forgatással, soreltüntetéssel', build: tplTetris },
    pacman: { desc: 'Pontgyűjtés labirintusban, üldöző szellemekkel, erőcsillaggal', build: tplPacman },
    frogger: { desc: 'Béka átkelés: rönkök a folyón, autók az úton', build: tplFrogger },
    urlovo: { desc: 'Függőleges űrlövöldözős hulló idegenekkel, bombákkal', build: tplShooter },
    tank: { desc: 'Tankcsata falakkal, ellenséges tankokkal, HP-val', build: tplTank },
    tengeralattjaro: { desc: 'Tengeralattjáró mélységgel, torpedóval, levegővel, aknákkal', build: tplTengeralattjaro },
    vonatos: { desc: 'Vonat szimulátor állomásokkal, fékezéssel, menetrenddel', build: tplVonat },
    repuloharc: { desc: 'Repülős harci játék vízszintes tűzzel, HP-val', build: tplRepuloharc },
    dungeon: { desc: 'Kazamata kincsekkel, csapdákkal, italokkal, szörnyekkel', build: tplDungeon },
    sokoban: { desc: 'Doboztolás 3 pályával, lépéslimittel', build: tplSokoban },
    aknakereso: { desc: 'Aknakereső kurzorral, zászlóval, biztonságos első kattintással', build: tplAknakereso },
    memory: { desc: 'Memóriajáték kártyapárokkal, próbálkozáslimittel', build: tplMemory },
    negyes: { desc: 'Négy a sorban gép ellen, blokkoló AI-val', build: tplConnect },
    reversi: { desc: 'Reversi korongfordítás gép ellen, sarokstratégiával', build: tplReversi },
    dama: { desc: 'Dámajáték gép ellen, ütéssel, dámává válással', build: tplCheckers },
    golf: { desc: 'Golf szög/erő állítással, széllel, több lyukkal', build: tplGolf },
    tenisz: { desc: 'Tenisz ütőkkel, pontszámítással, gyorsuló labdával', build: tplTenisz },
    boksz: { desc: 'Boksz ellenféllel, HP-val, védekezéssel, időlimittel', build: tplBoksz },
    farm: { desc: 'Farm szimulator: vetes, aratas, munkasok', build: tplFarm },
    gyar: { desc: 'Gyar termeles: alapanyag, gepek, karbantartas', build: tplGyar },
    kikoto: { desc: 'Kikoto: hajok, rakomany, daruk', build: tplKikoto },
    legitarsasag: { desc: 'Legitarsasag: jaratok, uzemanyag, utasok', build: tplLegitarsasag },
    hotel: { desc: 'Szalloda: vendegek, szobak, felujitas', build: tplHotel },
    etterem: { desc: 'Etterem: rendelesek, szakacsok, menu', build: tplEtterem },
    banya: { desc: 'Banya: asas, erc, banyaszok', build: tplBanya },
    olaj: { desc: 'Olajfuras: kutak, furofejek, kutatas', build: tplOlaj },
    urkolonia: { desc: 'Urkolonia: oxigen, energia, modulok', build: tplUrkolonia },
    allatkert: { desc: 'Allatkert: latogatok, takarmany, kifutok', build: tplAllatkert },
    korhaz: { desc: 'Korhaz: betegek, orvosok, gyogyszer', build: tplKorhaz },
    iskola: { desc: 'Iskola: diakok, tanarok, tankonyvek', build: tplIskola },
    ujsag: { desc: 'Ujsag kiadas: papir, ujsagirok, nyomda', build: tplUjsag },
    filmstudio: { desc: 'Filmstudio: forgatas, diszlet, szineszek', build: tplFilmstudio },
    kviz: { desc: 'Kviz kerdesekkel, idovel, pontokkal', build: tplKviz },
    gepeles: { desc: 'Gepeles gyakorlo leeso betukkel', build: tplGepeles },
    zene: { desc: 'Zene szekvenszer BEEP hangokkal', build: tplZene },
    ayzene: { desc: 'AY-3-8912 zene szekvenszer OUT utasitasokkal (128K mod)', build: tplAyzene },
    lapozas: { desc: '128K lapozott memoria demo: OUT 32765, POKE/PEEK 49152+', build: tplLapozas },
    ayeffekt: { desc: 'AY-3-8912 hangeffekt generator: lezer, robbanas, ugras, pickup', build: tplAyeffekt },
    rajzolo: { desc: 'Rajzolo program kurzorral, szinekkel', build: tplRajz },
    kaloz: { desc: 'Kalozkaland: hajo, kincs, agyu, szel', build: tplKaland2 },
    western: { desc: 'Western parbaj es kocsmai kaland', build: tplWestern }
  };

  /* Gépi kódú vázak regisztrálása (mc-zxspec.js) + engine választás. */
  function registerTemplates(obj) {
    Object.keys(obj || {}).forEach(function (k) { TEMPLATES[k] = obj[k]; });
    return Object.keys(TEMPLATES).length;
  }
  function resolveTemplate(p) {
    var name = String(p.template || '');
    var eng = String(p.engine || '').toLowerCase();
    var alias = { akcio: 'galaga', puzzle: 'sokoban', strategia: 'openttd' };
    if (eng === 'mc' || eng === 'machine' || eng === 'gepikod' || eng === 'asm') {
      if (/_mc$/.test(name)) return name;
      if (TEMPLATES[name + '_mc']) return name + '_mc';
      if (alias[name] && TEMPLATES[alias[name] + '_mc']) return alias[name] + '_mc';
    }
    if (eng === 'basic' && /_mc$/.test(name) && TEMPLATES[name.slice(0, -3)])
      return name.slice(0, -3);
    return name;
  }

  /* ---------------- válasz feldolgozása ---------------- */
  function extractBlock(text) {
    var cleaned = String(text || '').replace(/```spectrum-plan\s*\n[\s\S]*?```/ig, '');
    var m = /```(spectrum-template|basic|asm|z80|assembly)?\s*\n([\s\S]*?)```/i.exec(cleaned);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = cleaned.trim();
    if (/^\{/.test(t)) return { lang: 'spectrum-template', body: t };
    if (/^\d+\s+\S/m.test(t)) return { lang: 'basic', body: t };
    if (/\b(ld|jp|jr|call|ret)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('A modell válaszában nincs felismerhető kódblokk (spectrum-template / basic / asm kell)');
  }

  function compileReply(text, defaults) {
    var b = extractBlock(text);
    if (b.lang === 'spectrum-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); }
      catch (e) { throw new Error('Hibás sablon-JSON: ' + e.message); }
      var merged = {};
      Object.keys(defaults || {}).forEach(function (k) { merged[k] = defaults[k]; });
      Object.keys(p).forEach(function (k) { merged[k] = p[k]; });
      p = merged;
      var t = TEMPLATES[resolveTemplate(p)];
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

  /* ---------------- Spectrum hardverprofilok és strukturált terv ---------------- */
  var SPECTRUM_16K_PROFILE = {
    name: 'ZX Spectrum 16 KB', memory: 16, memoryBytes: 16384,
    imageLimit: 16000, basicLimit: 12000, machineCodeLimit: 8192,
    orgMin: 24576, orgMax: 32767, addressLimit: 32768,
    columns: 32, rows: 24, sound: true
  };
  var SPECTRUM_48K_PROFILE = {
    name: 'ZX Spectrum 48 KB', memory: 48, memoryBytes: 49152,
    imageLimit: 48000, basicLimit: 40000, machineCodeLimit: 40960,
    orgMin: 24576, orgMax: 60000, addressLimit: 65536,
    columns: 32, rows: 24, sound: true
  };
  var SPECTRUM_128K_PROFILE = {
    name: 'ZX Spectrum 128 KB', memory: 128, memoryBytes: 131072,
    imageLimit: 128000, basicLimit: 96000, machineCodeLimit: 98304,
    orgMin: 32768, orgMax: 98303, addressLimit: 65536,
    columns: 32, rows: 24, sound: true, ay: true, paging: true
  };

  function spectrumProfile(memory) {
    var m = parseInt(memory, 10);
    if (m === 16) return SPECTRUM_16K_PROFILE;
    if (m === 128) return SPECTRUM_128K_PROFILE;
    return SPECTRUM_48K_PROFILE;
  }
  function spectrumPlanInteger(value, min, max, fallback, notes, name) {
    var number = parseInt(value, 10);
    if (isNaN(number)) {
      if (value != null) notes.push(name + ' érvénytelen, alapérték használva.');
      return fallback;
    }
    if (number < min || number > max) notes.push(name + ' ' + min + '–' + max + ' közé korlátozva.');
    return Math.max(min, Math.min(max, number));
  }
  function spectrumPlanText(value, fallback, max, notes) {
    var text = value == null ? fallback : String(value).toUpperCase();
    if (text.length > max) {
      notes.push('A cím ' + max + ' karakterre rövidítve.');
      text = text.slice(0, max);
    }
    return text || fallback;
  }
  function spectrumGuessGenre(request) {
    var text = String(request || '');
    if (/csillag|gyujt|collect/i.test(text)) return 'gyujtogetos';
    if (/labirintus|maze|pacman/i.test(text)) return 'labirintus';
    if (/galaga|urhajos| shooter|lovold/i.test(text)) return 'galaga';
    if (/platform|ugras|jump/i.test(text)) return 'platform';
    if (/autos|verseny|race/i.test(text)) return 'autos';
    if (/kaland|adventure/i.test(text)) return 'kaland';
    if (/snake|kigyo/i.test(text)) return 'snake';
    return 'labirintus';
  }
  function spectrumNormalizePlan(request, supplied, source, options) {
    options = options || {};
    var raw = supplied && typeof supplied === 'object' ? supplied : {};
    var notes = [];
    var memory = parseInt(raw.memory != null ? raw.memory : options.memory, 10);
    if (!memory) {
      var reqText = String(request || '');
      if (/128\s*k(?:b)?/i.test(reqText)) memory = 128;
      else if (/16\s*k(?:b)?/i.test(reqText)) memory = 16;
      else memory = 48;
    }
    if (memory !== 16 && memory !== 48 && memory !== 128) {
      notes.push('A memória ' + memory + ' érték érvénytelen; 48K használva.');
      memory = 48;
    }
    var profile = spectrumProfile(memory);
    var genre = String(raw.genre || spectrumGuessGenre(request)).toLowerCase();
    var maxLevels = profile.memory === 16 ? 3 : (profile.memory === 128 ? 15 : 9);
    var maxEnemies = profile.memory === 16 ? 4 : (profile.memory === 128 ? 15 : 9);
    var maxTime = profile.memory === 16 ? 250 : (profile.memory === 128 ? 600 : 300);
    var engine = String(raw.engine || 'basic').toLowerCase();
    if (['basic', 'mc', 'machine', 'gepikod', 'asm'].indexOf(engine) < 0) {
      notes.push('Ismeretlen engine: ' + engine + '; BASIC használva.');
      engine = 'basic';
    }
    var plan = {
      memory: profile.memory,
      genre: genre,
      view: String(raw.view || 'single-screen'),
      controls: String(raw.controls || 'QAOP/5678'),
      levels: spectrumPlanInteger(raw.levels, 1, maxLevels,
        genre === 'labirintus' ? 3 : 1, notes, 'Pályaszám'),
      enemies: spectrumPlanInteger(raw.enemies, 0, maxEnemies,
        /galaga|platform|autos|pacman|kaland/.test(genre) ? 1 : 0, notes, 'Ellenfelek'),
      collectibles: raw.collectibles !== false,
      score: raw.score !== false,
      lives: spectrumPlanInteger(raw.lives, 1, 9, 3, notes, 'Életek'),
      difficulty: spectrumPlanInteger(raw.difficulty, 1, 5, 2, notes, 'Nehézség'),
      time: spectrumPlanInteger(raw.time, 15, maxTime, 60, notes, 'Idő'),
      sound: raw.sound !== false,
      title: spectrumPlanText(raw.title, 'RETROHUB SPECTRUM', 30, notes),
      graphics: String(raw.graphics || (profile.memory === 16 ?
        'attribute-graphics/compact-16k' : (profile.memory === 128 ?
        'attribute-graphics/full-128k-ay' : 'attribute-graphics/full-48k'))),
      titleScreen: raw.titleScreen !== false,
      endScreens: raw.endScreens !== false,
      engine: engine
    };
    if (/\bHAM\b|\bAGA\b/i.test(plan.graphics)) {
      notes.push('A Spectrum nem HAM/AGA grafikus; attribute-graphics terv használva.');
      plan.graphics = 'attribute-graphics/' + (profile.memory === 16 ? 'compact-16k' : (profile.memory === 128 ? 'full-128k-ay' : 'full-48k'));
    }
    if (profile.memory === 16 && engine !== 'basic') {
      notes.push('16K gépi kód: ORG 24576 és BUF 32000, a kód vége 32768 előtt.');
    } else if (profile.memory === 128 && engine !== 'basic') {
      notes.push('128K gépi kód: ORG 32768, lapozott memória (0xC000) és AY hang (0xC000/0xC001 port) használható.');
    }
    return { plan: plan, notes: notes, source: source || 'heuristic', profile: profile };
  }
  function spectrumReadPlan(text) {
    var match = /```spectrum-plan\s*\n([\s\S]*?)```/i.exec(String(text || ''));
    if (!match) return null;
    var plan;
    try { plan = JSON.parse(match[1]); }
    catch (e) { throw new Error('Hibás spectrum-plan JSON: ' + e.message); }
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
      throw new Error('A spectrum-plan JSON objektum legyen.');
    }
    return plan;
  }
  function spectrumSuggestTemplate(plan) {
    var basic = {
      labirintus: 'labirintus', gyujtogetos: 'gyujtogetos', platform: 'platform',
      galaga: 'akcio', akcio: 'akcio', autos: 'autos', kaland: 'kaland',
      snake: 'snake', pacman: 'pacman', fps: 'fps', thirdperson: 'thirdperson'
    };
    var machine = {
      labirintus: 'labirintus_mc', gyujtogetos: 'gyujtogetos_mc', platform: 'platform_mc',
      galaga: 'galaga_mc', akcio: 'galaga_mc', autos: 'autos_mc', kaland: 'kaland_mc',
      snake: 'snake_mc', pacman: 'pacman_mc', fps: 'fps_mc', thirdperson: 'thirdperson_mc'
    };
    var genre = plan && plan.genre ? plan.genre : 'labirintus';
    var engine = plan && plan.engine ? String(plan.engine).toLowerCase() : 'basic';
    if (engine !== 'basic') return machine[genre] || 'labirintus_mc';
    return basic[genre] || 'labirintus';
  }
  function spectrumCheckBasic(source) {
    var issues = [], seen = {};
    String(source || '').split(/\r?\n/).forEach(function (raw, index) {
      if (!raw.trim()) return;
      var match = /^(\d+)\s+/.exec(raw.trim());
      if (!match) issues.push('Hiányzó BASIC sorszám az ' + (index + 1) + '. sorban.');
      else {
        var number = parseInt(match[1], 10);
        if (seen[number]) issues.push('Ismételt BASIC sorszám: ' + number);
        seen[number] = true;
      }
      if (/[^\x00-\x7F£]/.test(raw)) issues.push('Nem Spectrum-kompatibilis karakter az ' + (index + 1) + '. sorban.');
    });
    return issues;
  }
  function spectrumCheckResult(result, profile) {
    profile = profile || SPECTRUM_48K_PROFILE;
    var issues = [];
    if (!result || !result.bytes || result.bytes.length !== result.size) {
      issues.push('A kimenet mérete és bájt tömbje nem egyezik.');
      return issues;
    }
    if (result.size > profile.imageLimit) issues.push('A .tap kép nagyobb a ' + profile.name + ' korlátnál.');
    if (result.kind === 'basic') {
      if (result.programBytes > profile.basicLimit) issues.push('A BASIC program túllépi a ' + profile.basicLimit + ' bájtos munkakorlátot.');
      issues = issues.concat(spectrumCheckBasic(result.source));
    }
    if (result.kind === 'asm') {
      if (result.mcSize > profile.machineCodeLimit) issues.push('A gépi kód túllépi a ' + profile.machineCodeLimit + ' bájtos munkakorlátot.');
      var match = /\bORG\s+(\d+)/i.exec(result.source || '');
      var org = match ? parseInt(match[1], 10) : result.org;
      if (!org) issues.push('A gépi kód forrása nem tartalmaz ORG címet.');
      else {
        if (org < profile.orgMin || org > profile.orgMax) issues.push('A ORG ' + org + ' kívül esik a ' + profile.name + ' tartományán.');
        if (result.mcSize != null && org + result.mcSize > profile.addressLimit) issues.push('A gépi kód vége túllépi a ' + profile.addressLimit + ' címet.');
        if (profile.memory === 16 && org >= 32768) issues.push('16K módban ORG 32768 nem használható; ORG 24576 szükséges.');
        if (profile.memory === 16 && /\bBUF\s+EQU\s+45056\b/i.test(result.source || '')) issues.push('16K módban BUF 45056 nem elérhető; BUF 32000 szükséges.');
      }
    }
    return issues;
  }
  function spectrumMakeReport(result, planInfo, issues) {
    var profile = planInfo.profile || SPECTRUM_48K_PROFILE;
    return {
      machine: profile.name,
      memory: profile.memory,
      sizeBytes: result.size,
      machineCodeBytes: result.mcSize == null ? null : result.mcSize,
      basicProgramBytes: result.programBytes == null ? null : result.programBytes,
      basicLines: result.lines == null ? null : result.lines,
      org: result.org == null ? null : result.org,
      addressEnd: result.addressEnd == null ? null : result.addressEnd,
      template: result.template || null,
      parameters: result.params || null,
      codeOrigin: result.template ? 'parameterized-template' : 'model-source',
      plan: planInfo.plan,
      planSource: planInfo.source,
      simplifications: planInfo.notes,
      staticErrors: issues,
      emulatorProof: result.proof && result.proof.emulator ? result.proof.emulator : 'not-run',
      hardwareProof: result.proof && result.proof.hardware ? result.proof.hardware : 'not-run'
    };
  }
  function spectrumNormalizeProof(proof) {
    if (proof && typeof proof === 'object') {
      return { emulator: proof.emulator || 'reported', hardware: proof.hardware || 'not-run' };
    }
    if (proof === true) return { emulator: 'passed', hardware: 'not-run' };
    if (proof === false) return { emulator: 'failed', hardware: 'not-run' };
    return { emulator: proof ? String(proof) : 'not-proven', hardware: 'not-run' };
  }

  /* ---------------- generálási kör ----------------
     chatFn(prompt, system, history) -> Promise<string>
     A terv és a forrás külön blokkban érkezhet; a betöltés önmagában nem proof. */
  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var systemPrompt = opts.systemPrompt || SYS;
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (typeof window === 'undefined' || !window.RHAI || !window.RHAI.chat) {
        return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
      }
      return window.RHAI.chat(prompt, system, history || []);
    };
    var onLog = opts.onLog || function () {};
    var history = [];
    var prompt = request;
    var attempt = 0;

    function repair(e) {
      onLog('Javítási kör: ' + e.message);
      if (attempt >= rounds) throw new Error('A generálás ' + rounds + ' körben sem sikerült. Utolsó hiba: ' + e.message);
      prompt = 'The RETROHUB generation or emulator test rejected your reply with this error:\n' + e.message +
        '\nFix it and reply with a ```spectrum-plan JSON block and exactly one ```spectrum-template / ```basic / ```asm source block.';
      return step();
    }
    function complete(result, planInfo, issues) {
      result.plan = planInfo.plan;
      result.planSource = planInfo.source;
      result.codeOrigin = result.template ? 'parameterized-template' : 'model-source';
      result.proof = { emulator: 'not-run', hardware: 'not-run' };
      result.report = spectrumMakeReport(result, planInfo, issues);
      if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
      if (typeof opts.emulatorTest === 'function') {
        return Promise.resolve().then(function () { return opts.emulatorTest(result); }).then(function (proof) {
          if (proof === false || (proof && proof.emulator === 'failed')) throw new Error('Emulátoros teszt sikertelen.');
          result.proof = spectrumNormalizeProof(proof);
          result.report = spectrumMakeReport(result, planInfo, issues);
          onLog('Jelentés: ' + result.size + ' bájt; emulátor: ' + result.proof.emulator +
            '; valódi hardver: ' + result.proof.hardware);
          return result;
        }).catch(function (e) { return repair(e); });
      }
      return result;
    }
    function step() {
      attempt++;
      onLog('Kör ' + attempt + '/' + rounds + ': kérés a modellhez…');
      return chatFn(prompt, systemPrompt, history).then(function (reply) {
        history.push({ role: 'user', content: prompt });
        history.push({ role: 'assistant', content: reply });
        try {
          var modelPlan = spectrumReadPlan(reply);
          var suppliedPlan = modelPlan || opts.plan;
          var planInfo = spectrumNormalizePlan(request, suppliedPlan,
            modelPlan ? 'model' : opts.plan ? 'option' : 'heuristic', { memory: opts.memory });
          var profile = planInfo.profile;
          var suggested = spectrumSuggestTemplate(planInfo.plan);
          if (/_mc$/.test(suggested) && !TEMPLATES[suggested]) {
            planInfo.notes.push('A gépi kódú váz nincs regisztrálva; BASIC javaslat használva.');
            suggested = spectrumSuggestTemplate({ genre: planInfo.plan.genre, engine: 'basic' });
          }
          onLog('Terv: ' + planInfo.plan.genre + ', ' + planInfo.plan.view +
            ', pályák=' + planInfo.plan.levels + ', életek=' + planInfo.plan.lives);
          onLog('Gép/korlátok: ' + profile.name +
            (planInfo.notes.length ? '; ' + planInfo.notes.join(' ') : '; nincs egyszerűsítés'));
          onLog('Vázválasztás: ' + suggested + ' (javaslat; a modell forrása dönt)');
          onLog('Grafikai terv: ' + planInfo.plan.graphics);
          var result = compileReply(reply, { template: suggested, memory: profile.memory });
          onLog('Fordítás kész: ' + result.kind +
            (result.template ? ' (' + result.template + ' sablon)' : '') +
            ', .tap méret ' + result.size + ' bájt' +
            (result.mcSize ? ', gépi kód ' + result.mcSize + ' bájt' : '') +
            (result.lines ? ', ' + result.lines + ' BASIC sor' : ''));
          var issues = spectrumCheckResult(result, profile);
          if (issues.length) throw new Error(issues.join(' '));
          onLog('Statikus ellenőrzés: rendben; méret=' + result.size + ' bájt');
          result.reply = reply;
          result.roundsUsed = attempt;
          return complete(result, planInfo, issues);
        } catch (e) {
          return repair(e);
        }
      });
    }
    return step();
  }

  /* ---------------- panel ---------------- */
  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'Spectrum AI játékkészítő'));
    fr.append(help('Modell: 🤖 AI gomb. Strukturált terv + sablon/BASIC/assembly → .tap. A betöltés nem proof; a jelentés külön mutatja az emulátor és a valódi hardver státuszát. Max. 3 javítási kör.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: platformjáték nehéz pályával, labirintus 60 másodperccel)';
    var memory = el('select'); memory.title = 'Célgép memóriája';
    [[48, '48K (kompatibilis)'], [16, '16K (kompakt)']].forEach(function (item) {
      var option = document.createElement('option'); option.value = String(item[0]);
      option.textContent = item[1]; memory.appendChild(option);
    });
    memory.value = '48';
    var out = el('div', 'rh-ai-log', 'Készen áll.');
    var last = null;
    fr.append(ta, memory, row(
      btn('🎮 Játék generálása', function () {
        if (!ta.value.trim()) return;
        out.textContent = 'Generálás…';
        generate(ta.value, { memory: memory.value, onLog: function (m) {
            out.textContent = m; log('Spectrum AI: ' + m);
          } })
          .then(function (r) {
            last = r;
            out.textContent = 'Kész ' + r.roundsUsed + ' körben: ' +
              r.size + ' bájtos .tap; emulátor: ' + (r.proof ? r.proof.emulator : 'not-run') +
              '; hardver: ' + (r.proof ? r.proof.hardware : 'not-run') +
              (r.loaded ? '; ' + r.loaded : '') + '.';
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
          last = TEMPLATES.labirintus.build({ memory: memory.value });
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
    SPECTRUM_16K_PROFILE: SPECTRUM_16K_PROFILE, SPECTRUM_48K_PROFILE: SPECTRUM_48K_PROFILE,
    SPECTRUM_128K_PROFILE: SPECTRUM_128K_PROFILE,
    normalizePlan: spectrumNormalizePlan, readPlan: spectrumReadPlan,
    suggestTemplate: spectrumSuggestTemplate, checkResult: spectrumCheckResult,
    makeReport: spectrumMakeReport, normalizeProof: spectrumNormalizeProof,
    registerTemplates: registerTemplates, resolveTemplate: resolveTemplate,
    loadIntoEmulator: loadIntoEmulator, panel: panel
  };
  if (typeof window !== 'undefined') window.RHZXSPEC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
