/* ================================================================
   RETROHUB v9.4.14 — RHZX81: ZX81 AI-generálási kör
   Cél: a RETROHUB tőle függetlenül, cserélhető modellekkel
   (Pollinations/OpenRouter online, Ollama/LM Studio offline,
   a meglévő RHAI rétegen át) legalább LABIRINTUS.p színvonalú
   ZX81 játékot tudjon készíteni.

   Tartalom:
   - ZX81 tudásbázis rendszerprompt (labirintus-tapasztalatokkal)
   - BASIC -> .p fordító (a zx81_p_compiler.py JS portja)
   - Z80 assembler -> gépi kód -> .p (REM-be ágyazva, autostart)
   - Sablonkönyvtár bizonyított játékvázakkal, paraméterezhetően
   - Generálási kör: modell -> kód -> fordítás -> betöltés az
     emulátorba -> hiba esetén visszajelzés, legfeljebb 3 kör

   Rendszer-változók a MUSE81/LABIRINTUS bizonyított mintájával:
   CDFLAG=64, terminált edit-sor, NXTLIN autostart, teljes
   (össze nem omlott) display file, csak érvényes karakterkódok.
   ================================================================ */
(function () {
  'use strict';

  /* ---------------- ZX81 karakterkészlet ---------------- */
  var CHARSET = {};
  (function () {
    var sym = ' "£$:?()><=+-*/;,.';
    for (var i = 0; i < sym.length; i++) CHARSET[sym[i]] = i === 0 ? 0 : i + 10;
    for (var d = 0; d < 10; d++) CHARSET[String(d)] = 28 + d;
    for (var a = 0; a < 26; a++) CHARSET[String.fromCharCode(65 + a)] = 38 + a;
  })();
  function zx81codes(text, inverse) {
    var out = [];
    text = String(text).toUpperCase();
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (!(c in CHARSET)) throw new Error('Nem ZX81 karakter: ' + JSON.stringify(c));
      out.push(CHARSET[c] + (inverse ? 128 : 0));
    }
    return out;
  }

  /* ---------------- BASIC -> .p ---------------- */
  var TOKENS = {
    'RND': 64, 'INKEY$': 65, 'PI': 66,
    'AT': 193, 'TAB': 194, 'CODE': 196, 'VAL': 197, 'LEN': 198,
    'SIN': 199, 'COS': 200, 'TAN': 201, 'ASN': 202, 'ACS': 203,
    'ATN': 204, 'LN': 205, 'EXP': 206, 'INT': 207, 'SQR': 208,
    'SGN': 209, 'ABS': 210, 'PEEK': 211, 'USR': 212, 'STR$': 213,
    'CHR$': 214, 'NOT': 215, '**': 216, 'OR': 217, 'AND': 218, '<=': 219, '>=': 220, '<>': 221, 'THEN': 222,
    'TO': 223, 'STEP': 224, 'LPRINT': 225, 'LLIST': 226, 'STOP': 227,
    'SLOW': 228, 'FAST': 229, 'NEW': 230, 'SCROLL': 231, 'CONT': 232,
    'DIM': 233, 'REM': 234, 'FOR': 235, 'GOTO': 236, 'GOSUB': 237,
    'INPUT': 238, 'LOAD': 239, 'LIST': 240, 'LET': 241, 'PAUSE': 242,
    'NEXT': 243, 'POKE': 244, 'PRINT': 245, 'PLOT': 246, 'RUN': 247,
    'SAVE': 248, 'RAND': 249, 'IF': 250, 'CLS': 251, 'UNPLOT': 252,
    'CLEAR': 253, 'RETURN': 254, 'COPY': 255
  };
  var KEYWORDS = Object.keys(TOKENS).sort(function (a, b) { return b.length - a.length; });

  function fpBytes(value) {
    if (value === 0) return [0, 0, 0, 0, 0];
    var sign = value < 0 ? 0x80 : 0;
    var v = Math.abs(value), e = 0;
    while (v >= 1) { v /= 2; e++; }
    while (v < 0.5) { v *= 2; e--; }
    var mant = Math.round(v * 4294967296);
    if (mant >= 4294967296) { mant = Math.floor(mant / 2); e++; }
    return [e + 128,
      (Math.floor(mant / 16777216) & 0x7F) | sign,
      Math.floor(mant / 65536) & 0xFF,
      Math.floor(mant / 256) & 0xFF,
      mant & 0xFF];
  }

  function tokenizeBasicLine(text) {
    var out = [], i = 0;
    while (i < text.length) {
      var ch = text[i];
      if (ch === '"') {
        var j = text.indexOf('"', i + 1);
        if (j < 0) throw new Error('Lezáratlan sztring: ' + text);
        out.push(CHARSET['"']);
        zx81codes(text.slice(i + 1, j)).forEach(function (b) { out.push(b); });
        out.push(CHARSET['"']);
        i = j + 1;
      } else if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(text[i + 1] || ''))) {
        var k = i;
        while (k < text.length && /[0-9.]/.test(text[k])) k++;
        var num = text.slice(i, k);
        zx81codes(num).forEach(function (b) { out.push(b); });
        out.push(0x7E);
        fpBytes(parseFloat(num)).forEach(function (b) { out.push(b); });
        i = k;
      } else if (/[A-Za-z]/.test(ch)) {
        var matched = null;
        for (var w = 0; w < KEYWORDS.length; w++) {
          var kw = KEYWORDS[w];
          if (text.slice(i, i + kw.length).toUpperCase() === kw) {
            var after = text[i + kw.length] || '';
            if (kw.slice(-1) === '$' || !/[A-Za-z]/.test(after)) { matched = kw; break; }
          }
        }
        if (matched) { out.push(TOKENS[matched]); i += matched.length; }
        else { out.push(CHARSET[ch.toUpperCase()]); i++; }
      } else if (TOKENS[text.slice(i, i + 2)] && /[<>=*]/.test(ch)) {
        out.push(TOKENS[text.slice(i, i + 2)]); i += 2;
      } else if (ch === ' ') { i++; }
      else if (ch in CHARSET) { out.push(CHARSET[ch]); i++; }
      else throw new Error('Nem ZX81 karakter: ' + JSON.stringify(ch) + ' — sor: ' + text);
    }
    out.push(118);
    return out;
  }

  function compileBasic(src) {
    var prog = [], lines = 0, seen = {};
    String(src).split(/\r?\n/).forEach(function (raw) {
      raw = raw.trim();
      if (!raw) return;
      var m = /^(\d+)\s+(.*)$/.exec(raw);
      if (!m) throw new Error('Hiányzó sorszám: ' + raw);
      var num = parseInt(m[1], 10);
      if (num < 1 || num > 9999) throw new Error('Rossz sorszám: ' + num);
      if (seen[num]) throw new Error('Duplikált sorszám: ' + num);
      seen[num] = true; lines++;
      var body = tokenizeBasicLine(m[2]);
      prog.push(num >> 8, num & 0xFF, body.length & 0xFF, body.length >> 8);
      body.forEach(function (b) { prog.push(b); });
    });
    if (!lines) throw new Error('Üres BASIC program');
    return { prog: prog, lines: lines };
  }

  /* Bizonyított .p csomagolás (MUSE81/LABIRINTUS minta). */
  function buildP(prog, dfSz) {
    var progStart = 16509;
    var dFile = progStart + prog.length;
    var display = [118];
    for (var r = 0; r < 24; r++) { for (var c = 0; c < 32; c++) display.push(0); display.push(118); }
    var vars = dFile + display.length;
    var eLine = vars + 1;
    var sys = new Array(116).fill(0);
    function put16(addr, val) { sys[addr - 16393] = val & 0xFF; sys[addr - 16392] = (val >> 8) & 0xFF; }
    put16(16394, 1);            /* E_PPC */
    put16(16396, dFile);        /* D_FILE */
    put16(16398, dFile + 1);    /* DF_CC */
    put16(16400, vars);         /* VARS */
    put16(16404, eLine);        /* E_LINE */
    put16(16406, eLine + 4);    /* CH_ADD */
    put16(16410, eLine + 5);    /* STKBOT */
    put16(16412, eLine + 5);    /* STKEND */
    put16(16415, 16477);        /* MEM */
    sys[16418 - 16393] = dfSz == null ? 2 : dfSz;   /* DF_SZ */
    sys[16421 - 16393] = 255; sys[16422 - 16393] = 255; sys[16423 - 16393] = 255; /* LAST_K */
    sys[16424 - 16393] = 55;    /* MARGIN */
    put16(16425, progStart);    /* NXTLIN autostart */
    put16(16427, dfSz === 2 && prog[1] !== 1 ? 10 : 0); /* OLDPPC */
    put16(16432, 3213);         /* T_ADDR */
    put16(16436, 65535);        /* FRAMES */
    sys[16440 - 16393] = 188;   /* PR_CC */
    sys[16441 - 16393] = 33;    /* S_POSN col */
    sys[16442 - 16393] = 24;    /* S_POSN line */
    sys[16443 - 16393] = 64;    /* CDFLAG: SLOW (192 hibás!) */
    sys[16476 - 16393] = 118;   /* PRBUFF terminator */
    var data = sys.concat(prog, display, [128, 118, 0, 0, 0, 118]);
    if (16393 + data.length > 32768) throw new Error('A program nem fér el 16 KB RAM-ban (' + data.length + ' bájt)');
    return { bytes: new Uint8Array(data), dFile: dFile };
  }

  function basicToP(src) {
    var c = compileBasic(src);
    var p = buildP(c.prog, 2);
    return { bytes: p.bytes, kind: 'basic', lines: c.lines, size: p.bytes.length };
  }

  /* Gépi kód REM sorba ágyazva: 1 REM <kód> / 2 SLOW / 3 RAND USR 16514 */
  function machineCodeToP(mc) {
    var line1 = [0, 1, 0, 0, 234].concat(Array.from(mc), [118]);
    line1[2] = (line1.length - 4) & 0xFF; line1[3] = (line1.length - 4) >> 8;
    var line2 = [0, 2, 2, 0, 228, 118];
    var digits = zx81codes('16514');
    var body3 = [249, 212].concat(digits, [0x7E], fpBytes(16514), [118]);
    var line3 = [0, 3, body3.length & 0xFF, body3.length >> 8].concat(body3);
    var p = buildP(line1.concat(line2, line3), 2);
    return { bytes: p.bytes, kind: 'asm', mcSize: mc.length, size: p.bytes.length };
  }

  /* ---------------- Z80 assembler ---------------- */
  var R8 = { B: 0, C: 1, D: 2, E: 3, H: 4, L: 5, '(HL)': 6, A: 7 };
  var RR = { BC: 0, DE: 1, HL: 2, SP: 3 };
  var RP = { BC: 0, DE: 1, HL: 2, AF: 3 };
  var CC = { NZ: 0, Z: 1, NC: 2, C: 3, PO: 4, PE: 5, P: 6, M: 7 };
  var MNEM = {};
  ('NOP HALT DI EI EXX EX LD INC DEC ADD ADC SUB SBC AND XOR OR CP JP JR CALL RET ' +
   'PUSH POP DJNZ RST OUT IN BIT RES SET SLA SRA SRL RL RR RLC RRC RLCA RRCA RLA RRA ' +
   'SCF CCF CPL NEG DAA IM LDIR LDDR LDI LDD CPIR CPDR RETI RETN ORG DB DEFB DW DEFW DS DEFS EQU END CPU')
    .split(' ').forEach(function (m) { MNEM[m] = true; });

  function stripComment(line) {
    var inQ = null;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (inQ) { if (c === inQ) inQ = null; }
      else if (c === '"' || c === "'") inQ = c;
      else if (c === ';') return line.slice(0, i);
    }
    return line;
  }
  function splitOperands(s) {
    var out = [], cur = '', depth = 0, inQ = null;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (inQ) { cur += c; if (c === inQ) inQ = null; continue; }
      if (c === '"' || c === "'") { inQ = c; cur += c; continue; }
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    if (cur.trim() !== '' || out.length) out.push(cur.trim());
    return out.filter(function (x) { return x !== ''; });
  }

  function assemble(src, orgIn) {
    var org = orgIn == null ? 16514 : orgIn;
    var labels = {}, stmts = [];
    String(src).split(/\r?\n/).forEach(function (raw, ln) {
      var l = stripComment(raw).trim();
      if (!l) return;
      if (/^\*\s*=/.test(l)) { stmts.push({ op: 'ORG', args: [l.replace(/^\*\s*=\s*/, '')], ln: ln + 1 }); return; }
      var m = /^([A-Za-z_][\w]*)(:)?\s*(.*)$/.exec(l);
      if (m && m[2] !== ':' && MNEM[m[1].toUpperCase()]) {
        stmts.push({ op: m[1].toUpperCase(), args: splitOperands(m[3] || ''), ln: ln + 1, text: l });
        return;
      }
      if (m && (m[2] === ':' || (m[3] && MNEM[m[3].split(/\s+/)[0].toUpperCase()]) || !m[3])) {
        var rest = (m[3] || '').trim();
        if (!rest) { stmts.push({ lbl: m[1].toUpperCase(), ln: ln + 1 }); return; }
        var parts = rest.split(/\s+/);
        stmts.push({ lbl: m[1].toUpperCase(), op: parts[0].toUpperCase(),
          args: splitOperands(rest.slice(parts[0].length)), ln: ln + 1, text: l });
        return;
      }
      var p2 = l.split(/\s+/);
      stmts.push({ op: p2[0].toUpperCase(), args: splitOperands(l.slice(p2[0].length)), ln: ln + 1, text: l });
    });

    var pc = org, bytes = [], pass = 1;
    function evalExpr(s) {
      s = String(s).trim();
      if (!s) throw new Error('üres kifejezés');
      /* összeadás/kivonás szintjén bontunk, zárójel nélkül */
      var terms = [], cur = '', sign = 1;
      for (var i = 0; i < s.length; i++) {
        var c = s[i];
        if ((c === '+' || c === '-') && i > 0 && cur.trim() !== '') {
          terms.push([sign, cur]); cur = ''; sign = c === '+' ? 1 : -1;
        } else cur += c;
      }
      terms.push([sign, cur]);
      var total = 0;
      terms.forEach(function (t) {
        var v = evalTerm(t[1].trim());
        total += t[0] * v;
      });
      return total;
    }
    function evalTerm(s) {
      if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
      if (/^\$[0-9a-f]+$/i.test(s)) return parseInt(s.slice(1), 16);
      if (/^%[01]+$/.test(s)) return parseInt(s.slice(1), 2);
      if (/^\d+$/.test(s)) return parseInt(s, 10);
      if (s === '$') return pc;
      if (/^'[^']'$/.test(s)) return zx81codes(s[1])[0];
      var k = s.toUpperCase();
      if (k in labels) return labels[k];
      if (pass === 1) return 0;
      throw new Error('ismeretlen címke/érték: ' + s);
    }
    function out() { for (var i = 0; i < arguments.length; i++) { bytes.push(arguments[i] & 0xFF); pc++; } }
    function out16(v) { out(v & 0xFF, (v >> 8) & 0xFF); }
    function isR8(s) { return s.toUpperCase() in R8; }
    function idxOp(s) { /* (IX+d) / (IY-d) */
      var m = /^\(\s*(IX|IY)\s*([+-]\s*\d+)?\s*\)$/i.exec(s);
      if (!m) return null;
      return { pre: m[1].toUpperCase() === 'IX' ? 0xDD : 0xFD,
        d: m[2] ? evalExpr(m[2].replace(/\s/g, '')) : 0 };
    }

    function enc(op, a) {
      var A0 = (a[0] || '').toUpperCase(), A1 = (a[1] || '').toUpperCase();
      var ix0 = a[0] ? idxOp(a[0]) : null, ix1 = a[1] ? idxOp(a[1]) : null;
      switch (op) {
        case 'CPU': case 'END': return;
        case 'ORG': org = evalExpr(a[0]); pc = org; bytes = []; return;
        case 'EQU': return; /* címke értéke a menet előtt beállítva */
        case 'DB': case 'DEFB':
          a.forEach(function (x) {
            var zm = /^[Zz]"([^"]*)"$/.exec(x), sm = /^"([^"]*)"$/.exec(x);
            if (zm) zx81codes(zm[1]).forEach(function (b) { out(b); });
            else if (sm) { for (var i = 0; i < sm[1].length; i++) out(sm[1].charCodeAt(i)); }
            else out(evalExpr(x));
          }); return;
        case 'DW': case 'DEFW': a.forEach(function (x) { out16(evalExpr(x)); }); return;
        case 'DS': case 'DEFS': { var n = evalExpr(a[0]); for (var i2 = 0; i2 < n; i2++) out(a[1] ? evalExpr(a[1]) : 0); return; }
        case 'NOP': out(0x00); return;
        case 'HALT': out(0x76); return;
        case 'DI': out(0xF3); return;
        case 'EI': out(0xFB); return;
        case 'EXX': out(0xD9); return;
        case 'SCF': out(0x37); return;
        case 'CCF': out(0x3F); return;
        case 'CPL': out(0x2F); return;
        case 'DAA': out(0x27); return;
        case 'RLCA': out(0x07); return;
        case 'RRCA': out(0x0F); return;
        case 'RLA': out(0x17); return;
        case 'RRA': out(0x1F); return;
        case 'NEG': out(0xED, 0x44); return;
        case 'RETI': out(0xED, 0x4D); return;
        case 'RETN': out(0xED, 0x45); return;
        case 'LDIR': out(0xED, 0xB0); return;
        case 'LDDR': out(0xED, 0xB8); return;
        case 'LDI': out(0xED, 0xA0); return;
        case 'LDD': out(0xED, 0xA8); return;
        case 'CPIR': out(0xED, 0xB1); return;
        case 'CPDR': out(0xED, 0xB9); return;
        case 'IM': out(0xED, [0x46, 0x56, 0x5E][evalExpr(a[0])] || 0x46); return;
        case 'EX':
          if (A0 === 'DE' && A1 === 'HL') out(0xEB);
          else if (A0 === 'AF') out(0x08);
          else if (A0 === '(SP)' && A1 === 'HL') out(0xE3);
          else if (A0 === '(SP)' && A1 === 'IX') out(0xDD, 0xE3);
          else if (A0 === '(SP)' && A1 === 'IY') out(0xFD, 0xE3);
          else throw new Error('EX forma nem támogatott');
          return;
        case 'LD': {
          if (ix1 && isR8(A0) && A0 !== '(HL)') { out(ix1.pre, 0x46 + R8[A0] * 8, ix1.d); return; }
          if (ix0 && isR8(A1) && A1 !== '(HL)') { out(ix0.pre, 0x70 + R8[A1], ix0.d); return; }
          if (ix0 && a[1] != null) { out(ix0.pre, 0x36, ix0.d, evalExpr(a[1])); return; }
          if (A0 === 'SP' && (A1 === 'HL' || A1 === 'IX' || A1 === 'IY')) {
            if (A1 !== 'HL') out(A1 === 'IX' ? 0xDD : 0xFD); out(0xF9); return;
          }
          if ((A0 === 'IX' || A0 === 'IY')) {
            var pre = A0 === 'IX' ? 0xDD : 0xFD;
            if (/^\(.*\)$/.test(A1)) { out(pre, 0x2A); out16(evalExpr(a[1].slice(1, -1))); }
            else { out(pre, 0x21); out16(evalExpr(a[1])); }
            return;
          }
          if (/^\(.*\)$/.test(A0) && (A1 === 'IX' || A1 === 'IY')) {
            out(A1 === 'IX' ? 0xDD : 0xFD, 0x22); out16(evalExpr(a[0].slice(1, -1))); return;
          }
          if (A0 === 'A' && A1 === '(BC)') return out(0x0A);
          if (A0 === 'A' && A1 === '(DE)') return out(0x1A);
          if (A0 === 'A' && A1 === 'I') return out(0xED, 0x57);
          if (A0 === 'A' && A1 === 'R') return out(0xED, 0x5F);
          if (A0 === 'I' && A1 === 'A') return out(0xED, 0x47);
          if (A0 === 'R' && A1 === 'A') return out(0xED, 0x4F);
          if (A0 === 'A' && /^\(.*\)$/.test(A1) && A1 !== '(HL)') { out(0x3A); out16(evalExpr(a[1].slice(1, -1))); return; }
          if ((A0 === '(BC)' || A0 === '(DE)') && A1 === 'A') return out(A0 === '(BC)' ? 0x02 : 0x12);
          if (isR8(A0) && isR8(A1)) return out(0x40 + R8[A0] * 8 + R8[A1]);
          if (isR8(A0) && A0 !== '(HL)') return out(0x06 + R8[A0] * 8, evalExpr(a[1]));
          if (A0 === '(HL)') return out(0x36, evalExpr(a[1]));
          if (A0 === 'HL' && /^\(.*\)$/.test(A1)) { out(0x2A); out16(evalExpr(a[1].slice(1, -1))); return; }
          if ((A0 === 'BC' || A0 === 'DE' || A0 === 'SP') && /^\(.*\)$/.test(A1)) {
            out(0xED, { BC: 0x4B, DE: 0x5B, SP: 0x7B }[A0]); out16(evalExpr(a[1].slice(1, -1))); return;
          }
          if (/^\(.*\)$/.test(A0) && A1 === 'A') { out(0x32); out16(evalExpr(a[0].slice(1, -1))); return; }
          if (/^\(.*\)$/.test(A0) && A1 === 'HL') { out(0x22); out16(evalExpr(a[0].slice(1, -1))); return; }
          if (/^\(.*\)$/.test(A0) && (A1 === 'BC' || A1 === 'DE' || A1 === 'SP')) {
            out(0xED, { BC: 0x43, DE: 0x53, SP: 0x73 }[A1]); out16(evalExpr(a[0].slice(1, -1))); return;
          }
          if (A0 in RR) { out(0x01 + RR[A0] * 0x10); out16(evalExpr(a[1])); return; }
          throw new Error('LD forma nem támogatott: ' + a.join(','));
        }
        case 'INC': case 'DEC': {
          var base = op === 'INC' ? 0x04 : 0x05;
          if (ix0) { out(ix0.pre, op === 'INC' ? 0x34 : 0x35, ix0.d); return; }
          if (isR8(A0)) return out(base + R8[A0] * 8);
          if (A0 === 'IX') return out(0xDD, op === 'INC' ? 0x23 : 0x2B);
          if (A0 === 'IY') return out(0xFD, op === 'INC' ? 0x23 : 0x2B);
          if (A0 in RR) return out((op === 'INC' ? 0x03 : 0x0B) + RR[A0] * 0x10);
          throw new Error(op + ' forma nem támogatott');
        }
        case 'ADD': case 'ADC': case 'SUB': case 'SBC': case 'AND': case 'XOR': case 'OR': case 'CP': {
          var AR = { ADD: 0x80, ADC: 0x88, SUB: 0x90, SBC: 0x98, AND: 0xA0, XOR: 0xA8, OR: 0xB0, CP: 0xB8 }[op];
          if (op === 'ADD' && (A0 === 'HL' || A0 === 'IX' || A0 === 'IY')) {
            if (A0 !== 'HL') out(A0 === 'IX' ? 0xDD : 0xFD);
            var rr = A1 === 'IX' || A1 === 'IY' ? 2 : RR[A1];
            if (rr == null) throw new Error('ADD HL,?');
            return out(0x09 + rr * 0x10);
          }
          if ((op === 'ADC' || op === 'SBC') && A0 === 'HL') {
            return out(0xED, (op === 'ADC' ? 0x4A : 0x42) + RR[A1] * 0x10);
          }
          var src = (A0 === 'A' && a[1] != null) ? a[1] : a[0];
          var srcU = src.toUpperCase(), sIx = idxOp(src);
          if (sIx) { out(sIx.pre, AR + 6, sIx.d); return; }
          if (isR8(srcU)) return out(AR + R8[srcU]);
          return out(AR + 0x46, evalExpr(src));
        }
        case 'JP': {
          if (A0 === '(HL)') return out(0xE9);
          if (A0 === '(IX)') return out(0xDD, 0xE9);
          if (A0 === '(IY)') return out(0xFD, 0xE9);
          if (A0 in CC && a[1] != null) { out(0xC2 + CC[A0] * 8); out16(evalExpr(a[1])); return; }
          out(0xC3); out16(evalExpr(a[0])); return;
        }
        case 'JR': case 'DJNZ': {
          var target, opcode;
          if (op === 'DJNZ') { opcode = 0x10; target = evalExpr(a[0]); }
          else if (A0 in CC && CC[A0] < 4 && a[1] != null) { opcode = 0x20 + CC[A0] * 8; target = evalExpr(a[1]); }
          else { opcode = 0x18; target = evalExpr(a[0]); }
          var rel = target - pc - 2;
          if (pass === 2 && (rel < -128 || rel > 127)) throw new Error(op + ' cél túl messze (' + rel + ')');
          out(opcode, rel); return;
        }
        case 'CALL': {
          if (A0 in CC && a[1] != null) { out(0xC4 + CC[A0] * 8); out16(evalExpr(a[1])); return; }
          out(0xCD); out16(evalExpr(a[0])); return;
        }
        case 'RET': if (A0 && A0 in CC) return out(0xC0 + CC[A0] * 8); return out(0xC9);
        case 'RST': return out(0xC7 + (evalExpr(a[0]) & 0x38));
        case 'PUSH': case 'POP': {
          if (A0 === 'IX' || A0 === 'IY') return out(A0 === 'IX' ? 0xDD : 0xFD, op === 'PUSH' ? 0xE5 : 0xE1);
          if (!(A0 in RP)) throw new Error(op + ' forma nem támogatott');
          return out((op === 'PUSH' ? 0xC5 : 0xC1) + RP[A0] * 0x10);
        }
        case 'OUT': {
          if (A0 === '(C)') return out(0xED, 0x41 + R8[A1] * 8);
          return out(0xD3, evalExpr(a[0].replace(/[()]/g, '')));
        }
        case 'IN': {
          if (A1 === '(C)') return out(0xED, 0x40 + R8[A0] * 8);
          return out(0xDB, evalExpr(a[1].replace(/[()]/g, '')));
        }
        case 'BIT': case 'RES': case 'SET': {
          var bit = evalExpr(a[0]) & 7;
          var baseOp = op === 'BIT' ? 0x40 : op === 'RES' ? 0x80 : 0xC0;
          var bIx = a[1] ? idxOp(a[1]) : null;
          if (bIx) { out(bIx.pre, 0xCB, bIx.d, baseOp + bit * 8 + 6); return; }
          if (!isR8(A1)) throw new Error(op + ' forma nem támogatott');
          return out(0xCB, baseOp + bit * 8 + R8[A1]);
        }
        case 'RLC': case 'RRC': case 'RL': case 'RR': case 'SLA': case 'SRA': case 'SRL': {
          var sh = { RLC: 0x00, RRC: 0x08, RL: 0x10, RR: 0x18, SLA: 0x20, SRA: 0x28, SRL: 0x38 }[op];
          if (ix0) { out(ix0.pre, 0xCB, ix0.d, sh + 6); return; }
          if (!isR8(A0)) throw new Error(op + ' forma nem támogatott');
          return out(0xCB, sh + R8[A0]);
        }
        default: throw new Error('ismeretlen utasítás: ' + op);
      }
    }

    /* EQU címkék előre (kifejezésük csak számot/más EQU-t tartalmazhat) */
    stmts.forEach(function (st) {
      if (st.op === 'EQU' && st.lbl) {
        try { labels[st.lbl] = evalExpr(st.args[0]); }
        catch (e) { throw new Error(st.ln + '. sor: EQU hiba — ' + e.message); }
      }
    });
    for (pass = 1; pass <= 2; pass++) {
      pc = org; bytes = [];
      stmts.forEach(function (st) {
        if (st.lbl && st.op !== 'EQU') labels[st.lbl] = pc;
        if (!st.op) return;
        try { enc(st.op, st.args || []); }
        catch (e) {
          if (pass === 2) throw new Error(st.ln + '. sor (' + (st.text || st.op) + '): ' + e.message);
          /* 1. menetben a méret számít; hibás sor mérete bizonytalan,
             de a 2. menet úgyis pontos hibát ad. */
          throw new Error(st.ln + '. sor (' + (st.text || st.op) + '): ' + e.message);
        }
      });
    }
    if (!bytes.length) throw new Error('Üres gépi kód');
    return { bytes: new Uint8Array(bytes), org: org, labels: labels };
  }

  function asmToP(src) {
    var r = assemble(src, 16514);
    if (r.org !== 16514) throw new Error('A gépi kódnak 16514-ről kell indulnia (ORG ' + r.org + ' érkezett)');
    var p = machineCodeToP(r.bytes);
    p.mcSize = r.bytes.length;
    return p;
  }

  /* ---------------- tudásbázis rendszerprompt ---------------- */
  var SYS = [
    'You generate Sinclair ZX81 (16 KB RAM) games inside RETROHUB. A built-in compiler turns your reply into a loadable .p file and loads it into the emulator. If compilation fails, the exact error is sent back to you; fix it and reply with the complete corrected code.',
    '',
    'Reply with EXACTLY ONE fenced block, nothing else:',
    '```zx81-template',
    '{"template":"labirintus","title":"...","time":60,"levelStep":3,"minTime":24}',
    '```',
    'or ```basic ... ``` with a full BASIC listing, or ```asm ... ``` with Z80 assembly.',
    '',
    'PREFER a template when the request fits one: templates are proven game engines, only parameters change. Templates:',
    '- "labirintus": machine-code maze escape game, procedurally generated maze every level, countdown timer, levels. Params: title (max 28 chars), time (seconds level 1, 20-99), levelStep (seconds less per level), minTime, wall (ZX81 char code, default 136 grey chequer), player (default 180 inverse O), exit (default 170 inverse E).',
    '- "gyujtogetos": BASIC collect-the-stars game, cursor keys 5/6/7/8, score and timer. Params: title, stars (3-20), time (seconds).',
    '- "pattogo": BASIC bouncing ball PLOT demo with trail. Params: title, speed (PAUSE value 1-20).',
    '',
    'ZX81 KNOWLEDGE (hard-won, obey it):',
    '- Screen 32x24 monochrome. PRINT AT row,col rows 0-21 only (22-23 scroll the screen). PLOT/UNPLOT 64x44 grid, y=0 at BOTTOM.',
    '- Charset: codes 0-63 normal, 128-191 inverse, 118 = newline. Grey chequer blocks 8 and 136. Only valid character codes may ever be written to the display file; invalid codes freeze strict emulators.',
    '- BASIC: line numbers, one statement per line, UPPERCASE, no accents, only A-Z 0-9 and . , - + * / = < > ( ) ? : ; " $ . Keywords are single-byte tokens; write them as words (PRINT, GOTO, INKEY$). Movement keys: INKEY$ = "5" left, "6" down, "7" up, "8" right. RND, PAUSE n (frames), INT.',
    '- Machine code: assembled at ORG 16514, wrapped in 1 REM / 2 SLOW / 3 RAND USR 16514 automatically. Do NOT write the launcher. Labels, EQU, DB/DW/DS supported; DB Z"TEXT" emits ZX81 character codes; DB "TEXT" emits ASCII (wrong on screen, avoid).',
    '- Display file: pointer at 16396 (D_FILE), full screen = 25 rows of 33 bytes, first byte and every 33rd byte is 118 terminator. Set DF_SZ (16418) to 0 at startup to show all 24 rows, and repair terminators. Never write past column 31: long text overwriting the terminator corrupts the picture.',
    '- Keyboard in machine code: read LAST_K (16421) which the ROM scans each frame in SLOW mode. NEVER poll IN A,(254): it restarts VSYNC and freezes the picture in strict emulators. Compare LAST_K values, then clear it to 65535.',
    '- DI at startup; the ROM display routine owns interrupts. Never EI in user code.',
    '- Timer: FRAMES (16436) counts down from 65535 at 50 Hz in SLOW mode.',
    '- Traps that froze real programs: CDFLAG (16443) must be 64 in the .p file (192 is wrong); DF_SZ=2 with unterminated edit line freezes VB81; table index overflow (index AND 7 over a 6-entry table) loops forever; register clashes between routines (B as row counter) kill keyboard echo; first-match keyword search without scoring picks the wrong topic.',
    '- No sound hardware. 16 KB RAM total; keep machine code + data under ~12 KB.',
    '- Quality bar: title screen, clear goal, HUD (time/score/level), win and lose messages, restart on keypress, inverse/grey-chequer graphics. A bare demo is not acceptable.'
  ].join('\n');

  /* ---------------- sablonkönyvtár ---------------- */
  /* A labirintus sablon forrása a bizonyított labirintus.asm,
     build időben beágyazva a LABIRINTUS_ASM helyére. */
  var LABIRINTUS_ASM = "; LABIRINTUS - ZX81 + 16K, pure Z80 machine code.\n; Written for Sanyi to prove the RETROHUB AI can generate real\n; machine code, not only BASIC. BASIC is just a launcher:\n; 1 REM <this code> / 2 SLOW / 3 RAND USR 16514 (autostart).\n;\n; The maze is generated procedurally on every game with a\n; randomized depth-first search (recursive backtracker) over a\n; 15x9 cell grid, carved directly into the display file.\n; Reach the exit (inverse E) before the countdown ends.\n; Keys: 5 left, 6 down, 7 up, 8 right (ZX81 cursor keys),\n; R restarts the level. Winning raises the level and shortens\n; the time limit.\n;\n; Keyboard is read through LAST_K (16421), the value the ROM\n; display routine scans once per frame in SLOW mode. Direct\n; IN A,(254) polling would restart VSYNC and freeze the picture\n; in strict emulators (the MUSE81 lesson). Only valid ZX81\n; character codes are ever written to the display file.\n        cpu z80\nDFILESV equ 16396               ; system variable: D_FILE ptr\nFRAMES  equ 16436\nWALL    equ 136                 ; dense grey chequered block\nPLAYER  equ 180                 ; inverse O\nEXITC   equ 170                 ; inverse E\nCELLSX  equ 15\nCELLSY  equ 9\n        * = 16514\nstart   ld sp,0x7ff0\n        xor a\n        ld (16418),a            ; DF_SZ=0: show all 24 DFILE rows,\n                                ; no edit-line lower screen\n        ld hl,(DFILESV)         ; repair row terminators in case\n        ld b,25                 ; the loader collapsed/expanded\n        ld de,33                ; the display file\nstterm  ld (hl),118\n        add hl,de\n        djnz stterm\n        di                      ; interrupts belong to the ROM\n                                ; display routine; SLOW picture\n                                ; generation runs on NMI\n        ld hl,65535\n        ld (16421),hl           ; LAST_K = no key\n        ld hl,(FRAMES)\n        ld a,h\n        or l\n        jr nz,stseed\n        ld hl,0xace1\nstseed  ld (seed),hl\n        ld a,1\n        ld (level),a\n        call title_screen\n        call wait_key           ; seed churns while waiting\n        ; time = 63 - 3*level, minimum 24 (level 1 = 60 s)\nnew_level        ld a,63\n        ld b,0\n        ld a,(level)\n        ld b,a\n        ld a,63\ntlcalc  sub 3\n        djnz tlcalc\n        cp 24\n        jr nc,tlok\n        ld a,24\ntlok    ld (timeleft),a\n        ld a,50\n        ld (tick),a\n        xor a\n        ld (cooldown),a\n        ld hl,0\n        ld (moves),hl\n        call draw_frame\n        call gen_maze\n        ld a,2                  ; player start: row 4, col 2\n        ld (px),a\n        ld a,4\n        ld (py),a\n        call draw_player\n        ld a,20                 ; exit: row 20, col 30\n        ld c,30\n        ld b,EXITC\n        call put_cell\n        call update_hud\n        ld a,22\n        call clear_row\n        xor a\n        ld (invflag),a\n        ld d,22\n        ld e,6\n        ld hl,s_goal\n        call print_str\n        ld a,23\n        call clear_row\n        ld d,23\n        ld e,1\n        ld hl,s_keys\n        call print_str\nplay_loop       call wait_frame\n        ld a,(cooldown)\n        or a\n        jr z,plkey\n        dec a\n        ld (cooldown),a\nplkey   call poll_key\n        jp nc,pltime\n        cp 55                   ; R = restart level\n        jr z,plrestart\n        cp 33                   ; 5 = left\n        jr z,plleft\n        cp 34                   ; 6 = down\n        jr z,pldown\n        cp 35                   ; 7 = up\n        jr z,plup\n        cp 36                   ; 8 = right\n        jr z,plright\n        jp pltime\nplrestart       call wait_release\n        jp new_level\nplleft  ld a,255\n        ld (dx),a\n        xor a\n        ld (dy),a\n        jr plmove\npldown  xor a\n        ld (dx),a\n        ld a,1\n        ld (dy),a\n        jr plmove\nplup    xor a\n        ld (dx),a\n        ld a,255\n        ld (dy),a\n        jr plmove\nplright ld a,1\n        ld (dx),a\n        xor a\n        ld (dy),a\nplmove  ld a,(cooldown)\n        or a\n        jr nz,pltime            ; repeat-rate limit while held\n        ld a,(px)\n        ld b,a\n        ld a,(dx)\n        add a,b\n        ld (tx),a\n        ld a,(py)\n        ld b,a\n        ld a,(dy)\n        add a,b\n        ld (ty),a\n        ld a,(ty)\n        ld b,a\n        ld a,(tx)\n        ld c,a\n        ld a,b\n        call get_cell           ; A = target cell content\n        cp WALL\n        jr z,pltime             ; wall: stay put\n        ld (targetc),a\n        ld a,(py)               ; erase old player cell\n        ld b,a\n        ld a,(px)\n        ld c,a\n        ld a,b\n        ld b,0\n        call put_cell\n        ld a,(tx)\n        ld (px),a\n        ld a,(ty)\n        ld (py),a\n        call draw_player\n        ld hl,(moves)\n        inc hl\n        ld (moves),hl\n        ld a,6\n        ld (cooldown),a\n        call update_hud\n        ld a,(targetc)\n        cp EXITC\n        jr z,win\npltime  ld a,(tick)\n        dec a\n        ld (tick),a\n        jp nz,play_loop\n        ld a,50                 ; 50 frames = 1 second (PAL)\n        ld (tick),a\n        ld a,(timeleft)\n        dec a\n        ld (timeleft),a\n        call update_hud\n        ld a,(timeleft)\n        or a\n        jr z,lose\n        jp play_loop\nwin     ld a,22\n        call clear_row\n        ld a,1\n        ld (invflag),a\n        ld d,22\n        ld e,2\n        ld hl,s_win\n        call print_str\n        xor a\n        ld (invflag),a\n        ld a,(level)\n        cp 9\n        jr nc,winwait\n        inc a\n        ld (level),a\nwinwait call wait_release\n        call wait_key\n        jp new_level\nlose    ld a,22\n        call clear_row\n        ld a,1\n        ld (invflag),a\n        ld d,22\n        ld e,2\n        ld hl,s_lose\n        call print_str\n        xor a\n        ld (invflag),a\n        ld a,1\n        ld (level),a\n        call wait_release\n        call wait_key\n        jp new_level\n\n; ---------------------------------------------------------------\n; Title screen\ntitle_screen    call clear_screen\n        ld a,1\n        ld (invflag),a\n        ld a,0\n        call clear_row\n        ld d,0\n        ld e,0\n        ld hl,s_title\n        call print_str\n        xor a\n        ld (invflag),a\n        ld d,4\n        ld e,4\n        ld hl,s_start1\n        call print_str\n        ld d,6\n        ld e,5\n        ld hl,s_start2\n        call print_str\n        ld d,9\n        ld e,1\n        ld hl,s_keys\n        call print_str\n        ld d,12\n        ld e,6\n        ld hl,s_legend\n        call print_str\n        ld d,16\n        ld e,7\n        ld hl,s_press\n        call print_str\n        ld d,20\n        ld e,3\n        ld hl,s_credit\n        call print_str\n        ret\n\ndraw_frame      call clear_screen\n        ld a,1\n        ld (invflag),a\n        ld d,0\n        ld e,0\n        ld hl,s_title\n        call print_str\n        xor a\n        ld (invflag),a\n        ld d,2\n        ld e,5\n        ld hl,s_hint\n        call print_str\n        ret\n\n; HUD row 1: \"IDO:45 SZINT:1 LEPESEK:000\"\nupdate_hud      xor a\n        ld (invflag),a\n        ld d,1\n        ld e,0\n        ld hl,s_hud\n        call print_str\n        ld a,(timeleft)\n        ld d,1\n        ld e,4\n        call print_2digit\n        ld a,(level)\n        add a,28\n        ld b,a\n        ld a,1\n        ld c,13\n        call put_cell\n        ; moves, 3 digits at row 1 col 23\n        ld hl,(moves)\n        ld b,0                  ; hundreds\nuh100   ld de,100\n        ld a,h\n        or a\n        jr nz,uh100sub\n        ld a,l\n        cp 100\n        jr c,uh10init\nuh100sub        or a\n        sbc hl,de\n        inc b\n        jr uh100\nuh10init        ld a,b\n        add a,28\n        ld b,a\n        push hl\n        ld a,1\n        ld c,23\n        call put_cell\n        pop hl\n        ld b,0                  ; tens\nuh10    ld a,l\n        cp 10\n        jr c,uh1\n        sub 10\n        ld l,a\n        inc b\n        jr uh10\nuh1     ld a,b\n        add a,28\n        ld b,a\n        push hl\n        ld a,1\n        ld c,24\n        call put_cell\n        pop hl\n        ld a,l\n        add a,28\n        ld b,a\n        ld a,1\n        ld c,25\n        call put_cell\n        ret\n\n; print_2digit: A = value 0-99, D = row, E = col\nprint_2digit    ld b,0\np2loop  cp 10\n        jr c,p2done\n        sub 10\n        inc b\n        jr p2loop\np2done  ld c,a                  ; ones\n        ld a,b\n        add a,28\n        ld b,a                  ; tens char\n        push bc\n        ld a,d\n        push de\n        ld c,e\n        call put_cell\n        pop de\n        pop bc\n        ld a,c\n        add a,28\n        ld b,a\n        ld a,d\n        inc e\n        ld c,e\n        call put_cell\n        ret\n\ndraw_player     ld a,(py)\n        ld b,a\n        ld a,(px)\n        ld c,a\n        ld a,b\n        ld b,PLAYER\n        call put_cell\n        ret\n\n; ---------------------------------------------------------------\n; Maze generation: randomized DFS over 15x9 cells.\n; Display: maze rows 3..21, cols 1..31; cell (x,y) centre is\n; row 4+2y, col 2+2x. Everything starts as wall, centres and\n; passages are carved to blank.\ngen_maze        ld a,3\ngmfill  push af\n        ld c,WALL\n        call fill_row\n        pop af\n        inc a\n        cp 22\n        jr nz,gmfill\n        ld hl,visited\n        ld b,135\n        xor a\ngmclr   ld (hl),a\n        inc hl\n        djnz gmclr\n        xor a\n        ld (curx),a\n        ld (cury),a\n        ld (stackn),a\n        call mark_cur\n        call carve_cur\ngmloop  call collect_neigh\n        ld a,(neighn)\n        or a\n        jr z,gmpop\n        ; choose random neighbour: rnd mod neighn\n        call rnd8\n        ld c,a\n        ld a,(neighn)\n        ld b,a\n        ld a,c\ngmmod   cp b\n        jr c,gmpick\n        sub b\n        jr gmmod\ngmpick  add a,a                 ; index*2\n        ld e,a\n        ld d,0\n        ld hl,neigh\n        add hl,de\n        ld a,(hl)\n        ld (nx),a\n        inc hl\n        ld a,(hl)\n        ld (ny),a\n        call push_cur\n        call carve_wall\n        ld a,(nx)\n        ld (curx),a\n        ld a,(ny)\n        ld (cury),a\n        call mark_cur\n        call carve_cur\n        jr gmloop\ngmpop   ld a,(stackn)\n        or a\n        ret z                   ; stack empty: maze complete\n        call pop_cur\n        jr gmloop\n\ncollect_neigh   xor a\n        ld (neighn),a\n        ld a,(cury)             ; up\n        or a\n        jr z,cn_down\n        ld a,(curx)\n        ld (nx),a\n        ld a,(cury)\n        dec a\n        ld (ny),a\n        call try_add\ncn_down ld a,(cury)             ; down\n        cp CELLSY-1\n        jr z,cn_left\n        ld a,(curx)\n        ld (nx),a\n        ld a,(cury)\n        inc a\n        ld (ny),a\n        call try_add\ncn_left ld a,(curx)             ; left\n        or a\n        jr z,cn_right\n        dec a\n        ld (nx),a\n        ld a,(cury)\n        ld (ny),a\n        call try_add\ncn_right        ld a,(curx)             ; right\n        cp CELLSX-1\n        ret z\n        inc a\n        ld (nx),a\n        ld a,(cury)\n        ld (ny),a\n        call try_add\n        ret\n\ntry_add call visited_nxny\n        or a\n        ret nz                  ; already visited\n        ld a,(neighn)\n        add a,a\n        ld e,a\n        ld d,0\n        ld hl,neigh\n        add hl,de\n        ld a,(nx)\n        ld (hl),a\n        inc hl\n        ld a,(ny)\n        ld (hl),a\n        ld a,(neighn)\n        inc a\n        ld (neighn),a\n        ret\n\n; visited index = y*15+x\nvisited_nxny    ld a,(ny)\n        ld b,a\n        add a,a\n        add a,a\n        add a,a\n        add a,a                 ; y*16\n        sub b                   ; y*15\n        ld b,a\n        ld a,(nx)\n        add a,b\n        ld e,a\n        ld d,0\n        ld hl,visited\n        add hl,de\n        ld a,(hl)\n        ret\n\nmark_cur        ld a,(curx)\n        ld (nx),a\n        ld a,(cury)\n        ld (ny),a\n        ld a,(ny)\n        ld b,a\n        add a,a\n        add a,a\n        add a,a\n        add a,a\n        sub b\n        ld b,a\n        ld a,(nx)\n        add a,b\n        ld e,a\n        ld d,0\n        ld hl,visited\n        add hl,de\n        ld (hl),1\n        ret\n\ncarve_cur       ld a,(curx)\n        add a,a\n        add a,2\n        ld c,a\n        ld a,(cury)\n        add a,a\n        add a,4\n        ld b,0\n        call put_cell\n        ret\n\n; carve the wall cell between (curx,cury) and (nx,ny)\ncarve_wall      ld a,(curx)\n        add a,a\n        add a,2\n        ld (wallc),a\n        ld a,(cury)\n        add a,a\n        add a,4\n        ld (wallr),a\n        ld a,(nx)\n        ld b,a\n        ld a,(curx)\n        cp b\n        jr z,cwvert\n        jr c,cwright            ; curx < nx: wall to the right\n        ld a,(wallc)\n        dec a\n        ld (wallc),a\n        jr cwdone\ncwright ld a,(wallc)\n        inc a\n        ld (wallc),a\n        jr cwdone\ncwvert  ld a,(ny)\n        ld b,a\n        ld a,(cury)\n        cp b\n        jr c,cwdown             ; cury < ny: wall below\n        ld a,(wallr)\n        dec a\n        ld (wallr),a\n        jr cwdone\ncwdown  ld a,(wallr)\n        inc a\n        ld (wallr),a\ncwdone  ld a,(wallc)\n        ld c,a\n        ld a,(wallr)\n        ld b,0\n        call put_cell\n        ret\n\npush_cur        ld a,(stackn)\n        ld e,a\n        ld d,0\n        sla e\n        rl d\n        ld hl,stackbuf\n        add hl,de\n        ld a,(curx)\n        ld (hl),a\n        inc hl\n        ld a,(cury)\n        ld (hl),a\n        ld a,(stackn)\n        inc a\n        ld (stackn),a\n        ret\n\npop_cur ld a,(stackn)\n        dec a\n        ld (stackn),a\n        ld e,a\n        ld d,0\n        sla e\n        rl d\n        ld hl,stackbuf\n        add hl,de\n        ld a,(hl)\n        ld (curx),a\n        inc hl\n        ld a,(hl)\n        ld (cury),a\n        ret\n\n; xorshift16 PRNG, returns A = high byte\nrnd8    ld hl,(seed)\n        ld d,h                  ; HL ^= HL << 7\n        ld e,l\n        ld b,7\nrndsh1  sla e\n        rl d\n        djnz rndsh1\n        ld a,h\n        xor d\n        ld h,a\n        ld a,l\n        xor e\n        ld l,a\n        ld e,h                  ; HL ^= HL >> 9\n        srl e\n        ld a,l\n        xor e\n        ld l,a\n        ld a,h                  ; HL ^= HL << 8\n        xor l\n        ld h,a\n        ld (seed),hl\n        ld a,h\n        ret\n\n; ---------------------------------------------------------------\n; Display helpers. DFILE: 0x76, then 24 rows of 32 + 0x76.\nrowaddr ld hl,(DFILESV)\n        inc hl\n        or a\n        ret z\n        ld b,a\n        ld de,33\nraloop  add hl,de\n        djnz raloop\n        ret\n\n        ; A=row, C=col -> HL\ncell_addr        push bc\n        call rowaddr\n        pop bc\n        ld b,0\n        add hl,bc\n        ret\n\n        ; A=row, C=col, B=char\nput_cell        push bc\n        call cell_addr\n        pop bc\n        ld (hl),b\n        ret\n\n        ; A=row, C=col -> A=content\nget_cell        call cell_addr\n        ld a,(hl)\n        ret\n\nclear_row       call rowaddr\n        ld b,32\n        xor a\ncrloop  ld (hl),a\n        inc hl\n        djnz crloop\n        ret\n\n        ; A=row, C=char\nfill_row        call rowaddr\n        ld b,32\nfrloop  ld (hl),c\n        inc hl\n        djnz frloop\n        ret\n\nclear_screen    xor a\ncsloop  push af\n        call clear_row\n        pop af\n        inc a\n        cp 24\n        jr nz,csloop\n        ret\n\n; print_str: D=row, E=col, HL=string (255 end), invflag 0/1\nprint_str       ld a,d\n        push de\n        push hl\n        call rowaddr\n        pop de                  ; DE = string\n        pop bc                  ; B=row, C=col\n        ld b,0\n        add hl,bc\npsloop  ld a,(de)\n        cp 255\n        ret z\n        ld b,a\n        ld a,(invflag)\n        or a\n        ld a,b\n        jr z,psstore\n        add a,128\npsstore ld (hl),a\n        inc hl\n        inc de\n        inc c                   ; truncate at column 32: never\n        ld a,c                  ; overwrite the row terminator\n        cp 32\n        ret z\n        jr psloop\n\n; ---------------------------------------------------------------\n; Keyboard via LAST_K (see header). Returns ZX81 char code in\n; A with carry set; carry clear = no (mapped) key.\npoll_key        ld hl,(seed)            ; churn seed while polling\n        inc hl\n        ld (seed),hl\n        ld bc,(16421)           ; C=row mask, B=column/shift\n        ld a,c\n        cp 255\n        jr z,pknone\n        ld hl,keyrows\n        ld e,0\npkrow   ld a,(hl)\n        cp c\n        jr z,pkrowfound\n        inc hl\n        inc e\n        ld a,e\n        cp 8\n        jr nz,pkrow\n        jr pknone\npkrowfound      ld a,e\n        ld (keyrowidx),a\n        ld a,b\n        and 1\n        ld (shiftstate),a\n        ld a,b\n        rrca\n        ld e,a\n        ld d,0\npkbit   ld a,e\n        bit 0,a\n        jr z,pkbitfound\n        srl e\n        inc d\n        ld a,d\n        cp 5\n        jr nz,pkbit\n        jr pknone\npkbitfound      ld a,d\n        ld (keybit),a\n        ld a,(keyrowidx)\n        ld b,a\n        add a,a\n        add a,a\n        add a,b\n        ld b,a\n        ld a,(keybit)\n        add a,b\n        ld e,a\n        ld d,0\n        ld a,(shiftstate)\n        or a\n        jr nz,pkunshift\n        ld hl,keymap_shift\n        jr pkmap\npkunshift       ld hl,keymap\npkmap   add hl,de\n        ld a,(hl)\n        cp 254\n        jr z,pknone\n        scf\n        ret\npknone  or a\n        ret\n\nwait_frame      ld a,(FRAMES)\n        ld b,a\n        ld hl,6000\nwfloop  ld a,(FRAMES)\n        cp b\n        ret nz\n        dec hl\n        ld a,h\n        or l\n        jr nz,wfloop\n        ret\n\nwait_release    ld hl,(16421)\n        ld a,h\n        and l\n        cp 255\n        ret z\n        call wait_frame\n        jr wait_release\n\nwait_key        call poll_key\n        jr c,wkdone\n        call wait_frame\n        jr wait_key\nwkdone  push af\n        call wait_release\n        pop af\n        ret\n\n; ---------------------------------------------------------------\ninvflag db 0\nlevel   db 1\ntimeleft db 60\ntick    db 50\ncooldown db 0\npx      db 2\npy      db 4\ntx      db 0\nty      db 0\ndx      db 0\ndy      db 0\ntargetc db 0\ncurx    db 0\ncury    db 0\nnx      db 0\nny      db 0\nwallr   db 0\nwallc   db 0\nneighn  db 0\nstackn  db 0\nkeyrowidx db 0\nkeybit  db 0\nshiftstate db 1\nmoves   dw 0\nseed    dw 0xace1\nneigh   ds 8\nvisited ds 135\nstackbuf ds 270\n\nkeyrows db 0xfe,0xfd,0xfb,0xf7,0xef,0xdf,0xbf,0x7f\nkeymap  db 254,63,61,40,59\n        db 38,56,41,43,44\n        db 54,60,42,55,57\n        db 29,30,31,32,33\n        db 28,37,36,35,34\n        db 53,52,46,58,62\n        db 118,49,48,47,45\n        db 0,27,50,51,39\nkeymap_shift    db 254,14,12,15,24\n        db 254,254,254,254,254\n        db 254,254,254,254,254\n        db 254,254,254,254,254\n        db 255,254,254,254,254\n        db 11,25,254,254,254\n        db 118,20,21,22,254\n        db 254,26,18,19,23\n\n        include strings.inc\ncode_end db 0\n";

  function labirintusStrings(p) {
    var title = p.title ? (' ' + p.title + ' ').slice(0, 32) : ' LABIRINTUS - RETROHUB AI - Z80 ';
    while (title.length < 32) title += ' ';
    var S = {
      s_title: title,
      s_start1: 'JUSS KI A LABIRINTUSBOL',
      s_start2: 'MIELOTT LEJAR AZ IDO',
      s_keys: '5 BAL 6 LE 7 FEL 8 JOBB R UJRA',
      s_legend: 'O = TE    E = KIJARAT',
      s_press: 'NYOMJ EGY GOMBOT',
      s_credit: 'RETROHUB AI - GEPI KOD',
      s_hint: 'MIELOTT LEJAR AZ IDO.',
      s_hud: 'IDO:' + p.time + ' SZINT:1 LEPESEK:000',
      s_goal: 'JUSS KI AZ E-HEZ.',
      s_win: 'KIJUTOTTAL. UJ SZINT: GOMB',
      s_lose: 'LEJART AZ IDO. UJ JATEK: GOMB'
    };
    return Object.keys(S).map(function (k) {
      var codes = zx81codes(S[k]); codes.push(255);
      var lines = [];
      for (var i = 0; i < codes.length; i += 16) {
        lines.push((i === 0 ? k : '') + ' db ' + codes.slice(i, i + 16).join(','));
      }
      return lines.join('\n');
    }).join('\n');
  }

  var TEMPLATES = {
    labirintus: {
      desc: 'Gépi kódú labirintus, eljárással generált pálya, visszaszámláló, szintek',
      build: function (p) {
        p = p || {};
        p.time = Math.max(20, Math.min(99, parseInt(p.time, 10) || 60));
        p.levelStep = Math.max(0, Math.min(20, parseInt(p.levelStep, 10) || 3));
        p.minTime = Math.max(10, Math.min(p.time, parseInt(p.minTime, 10) || 24));
        if (!LABIRINTUS_ASM) throw new Error('A labirintus sablon forrása nincs beágyazva');
        var src = LABIRINTUS_ASM
          .replace(/^\s*include\s+"?strings\.inc"?\s*$/m, labirintusStrings(p))
          .replace(/ld a,63/g, 'ld a,' + (p.time + p.levelStep))
          .replace(/sub 3\n(\s+)djnz tlcalc/, 'sub ' + p.levelStep + '\n$1djnz tlcalc');
        if (p.wall != null) src = src.replace(/^WALL\s+equ\s+\d+/m, 'WALL equ ' + (parseInt(p.wall, 10) & 255));
        if (p.player != null) src = src.replace(/^PLAYER\s+equ\s+\d+/m, 'PLAYER equ ' + (parseInt(p.player, 10) & 255));
        if (p.exit != null) src = src.replace(/^EXITC\s+equ\s+\d+/m, 'EXITC equ ' + (parseInt(p.exit, 10) & 255));
        var r = asmToP(src);
        r.template = 'labirintus'; r.params = p; r.source = src;
        return r;
      }
    },
    gyujtogetos: {
      desc: 'BASIC csillaggyűjtögetős játék pontszámmal és idővel',
      build: function (p) {
        p = p || {};
        var stars = Math.max(3, Math.min(20, parseInt(p.stars, 10) || 10));
        var time = Math.max(15, Math.min(300, parseInt(p.time, 10) || 60));
        var title = String(p.title || 'CSILLAGGYUJTES').toUpperCase().replace(/[^A-Z0-9 .\-]/g, '').slice(0, 30);
        var src = [
          '10 SLOW', '20 CLS',
          '30 PRINT AT 0,0;"' + title + '"',
          '40 PRINT AT 2,0;"GYUJTS OSSZE ' + stars + ' CSILLAGOT"',
          '50 PRINT AT 3,0;"5 BAL 6 LE 7 FEL 8 JOBB"',
          '60 PRINT AT 5,0;"NYOMJ EGY GOMBOT"',
          '70 IF INKEY$="" THEN GOTO 70',
          '80 CLS', '90 LET X=16', '100 LET Y=12', '110 LET S=0',
          '120 LET T=' + time, '130 LET F=0',
          '140 FOR I=1 TO ' + stars,
          '150 LET A=INT (RND*30)+1', '160 LET B=INT (RND*18)+2',
          '170 PRINT AT B,A;"*"', '180 NEXT I',
          '190 PRINT AT 0,0;"PONT ";S;" IDO ";T;"   "',
          '200 PRINT AT Y,X;"O"',
          '210 PAUSE 4', '220 LET F=F+1',
          '230 IF F>=12 THEN LET T=T-1',
          '240 IF F>=12 THEN LET F=0',
          '250 IF T<=0 THEN GOTO 400',
          '260 LET K$=INKEY$',
          '270 PRINT AT Y,X;" "',
          '280 IF K$="5" THEN LET X=X-1',
          '290 IF K$="8" THEN LET X=X+1',
          '300 IF K$="6" THEN LET Y=Y+1',
          '310 IF K$="7" THEN LET Y=Y-1',
          '320 IF X<0 THEN LET X=0', '330 IF X>31 THEN LET X=31',
          '340 IF Y<1 THEN LET Y=1', '350 IF Y>20 THEN LET Y=20',
          '360 IF PEEK (PEEK 16398+256*PEEK 16399+1+Y*33+X)=42 THEN LET S=S+1',
          '370 IF S>=' + stars + ' THEN GOTO 430',
          '380 GOTO 190',
          '400 CLS', '410 PRINT AT 10,5;"LEJART AZ IDO. PONT: ";S',
          '420 GOTO 460',
          '430 CLS', '440 PRINT AT 10,5;"MIND MEGVAN. IDO: ";T',
          '450 PRINT AT 12,5;"UGYES VOLTAL"',
          '460 PRINT AT 14,5;"UJ JATEK: GOMB"',
          '470 IF INKEY$="" THEN GOTO 470',
          '480 GOTO 80'
        ].join('\n');
        var r = basicToP(src);
        r.template = 'gyujtogetos'; r.params = p; r.source = src;
        return r;
      }
    },
    pattogo: {
      desc: 'BASIC pattogó labda PLOT grafikával',
      build: function (p) {
        p = p || {};
        var speed = Math.max(1, Math.min(20, parseInt(p.speed, 10) || 3));
        var title = String(p.title || 'PATTOGO LABDA').toUpperCase().replace(/[^A-Z0-9 .\-]/g, '').slice(0, 30);
        var src = [
          '10 SLOW', '20 CLS',
          '30 PRINT AT 0,0;"' + title + '"',
          '40 LET X=10', '50 LET Y=20', '60 LET U=1', '70 LET V=1',
          '80 PLOT X,Y', '90 PAUSE ' + speed, '100 UNPLOT X,Y',
          '110 LET X=X+U', '120 LET Y=Y+V',
          '130 IF X<=0 OR X>=63 THEN LET U=-U',
          '140 IF Y<=0 OR Y>=41 THEN LET V=-V',
          '150 GOTO 80'
        ].join('\n');
        var r = basicToP(src);
        r.template = 'pattogo'; r.params = p; r.source = src;
        return r;
      }
    }
  };

  /* ---------------- válasz feldolgozása ---------------- */
  function extractBlock(text) {
    var m = /```(zx81-template|basic|asm|z80|assembly)?\s*\n([\s\S]*?)```/i.exec(text);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = String(text).trim();
    if (/^\{/.test(t)) return { lang: 'zx81-template', body: t };
    if (/^\d+\s+\S/m.test(t)) return { lang: 'basic', body: t };
    if (/\b(ld|jp|jr|call|ret)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('A modell válaszában nincs felismerhető kódblokk (zx81-template / basic / asm kell)');
  }

  function compileReply(text) {
    var b = extractBlock(text);
    if (b.lang === 'zx81-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); }
      catch (e) { throw new Error('Hibás sablon-JSON: ' + e.message); }
      var t = TEMPLATES[p.template];
      if (!t) throw new Error('Ismeretlen sablon: ' + p.template + ' (van: ' + Object.keys(TEMPLATES).join(', ') + ')');
      return t.build(p);
    }
    if (b.lang === 'asm' || b.lang === 'z80' || b.lang === 'assembly') {
      var r = asmToP(b.body); r.source = b.body; return r;
    }
    var rb = basicToP(b.body); rb.source = b.body; return rb;
  }

  function loadIntoEmulator(result, name) {
    name = name || 'RETROHUB-AI.p';
    if (typeof window !== 'undefined' && typeof window.z81LoadP === 'function' && window.__z81On) {
      window.z81LoadP(result.bytes, name);
      return 'emulátorba betöltve';
    }
    if (typeof document !== 'undefined') {
      var blob = new Blob([result.bytes], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return 'letöltve .p fájlként (a ZX81 mag nem futott)';
    }
    return 'kész (betöltési út nincs)';
  }

  /* ---------------- generálási kör ----------------
     chatFn(prompt, system, history) -> Promise<string>
     Alapértelmezés: a meglévő RHAI réteg (Pollinations/OpenRouter/
     Ollama/LM Studio, a felhasználó beállítása szerint). */
  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (!window.RHAI || !window.RHAI.chat) return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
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
          onLog('Fordítás kész: ' + result.kind + (result.template ? ' (' + result.template + ' sablon)' : '') +
            ', .p méret ' + result.size + ' bájt' +
            (result.mcSize ? ', gépi kód ' + result.mcSize + ' bájt' : '') +
            (result.lines ? ', ' + result.lines + ' BASIC sor' : ''));
          result.reply = reply;
          result.roundsUsed = attempt;
          if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
          return result;
        } catch (e) {
          onLog('Fordítási hiba: ' + e.message);
          if (attempt >= rounds) throw new Error('A generálás ' + rounds + ' körben sem sikerült. Utolsó hiba: ' + e.message);
          prompt = 'The RETROHUB compiler rejected your code with this error:\n' + e.message +
            '\nFix it and reply again with EXACTLY ONE fenced block (zx81-template / basic / asm), complete code, nothing else.';
          return step();
        }
      });
    }
    return step();
  }

  /* ---------------- panel a FEJLESZTÉS > AI programozó fülre ---------------- */
  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'ZX81 AI játékkészítő (generálási kör)'));
    fr.append(help('A modell (🤖 AI gombnál állítható: Pollinations/OpenRouter online, Ollama/LM Studio offline) ' +
      'sablont, BASIC-et vagy Z80 assemblyt ír; a beépített fordító .p fájlt készít és betölti az emulátorba. ' +
      'Fordítási hibánál a hiba visszamegy a modellnek javításra, legfeljebb 3 körben.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: készíts labirintus játékot 45 másodperccel, KINCSES LABIRINTUS címmel)';
    var out = el('div', 'rh-ai-log', 'Készen áll.');
    var last = null;
    fr.append(ta, row(
      btn('🎮 Játék generálása', function () {
        if (!ta.value.trim()) return;
        out.textContent = 'Generálás…';
        generate(ta.value, { onLog: function (m) { out.textContent = m; log('ZX81 AI: ' + m); } })
          .then(function (r) {
            last = r;
            out.textContent = 'Kész ' + r.roundsUsed + ' körben: ' + r.size + ' bájtos .p, ' + (r.loaded || '') + '.';
          })
          .catch(function (e) { out.textContent = 'HIBA: ' + e.message; log('ZX81 AI hiba: ' + e.message); });
      }, 'primary'),
      btn('⬇ .p letöltése', function () {
        if (!last) { out.textContent = 'Előbb generálj játékot.'; return; }
        var blob = new Blob([last.bytes], { type: 'application/octet-stream' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'RETROHUB-AI.p'; a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      }),
      btn('🧩 Sablon: labirintus', function () {
        try {
          last = TEMPLATES.labirintus.build({});
          out.textContent = 'Labirintus sablon kész: ' + last.size + ' bájt, ' + loadIntoEmulator(last) + '.';
        } catch (e) { out.textContent = 'HIBA: ' + e.message; }
      })
    ), out);
    return fr;
  }

  var api = {
    SYS: SYS, TEMPLATES: TEMPLATES,
    zx81codes: zx81codes, compileBasic: compileBasic, basicToP: basicToP,
    assemble: assemble, asmToP: asmToP, machineCodeToP: machineCodeToP,
    compileReply: compileReply, generate: generate,
    loadIntoEmulator: loadIntoEmulator, panel: panel
  };
  if (typeof window !== 'undefined') window.RHZX81 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
