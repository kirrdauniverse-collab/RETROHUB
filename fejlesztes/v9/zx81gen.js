/* ================================================================
   RETROHUB v9.4.18 — RHZX81: ZX81 AI-generálási kör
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
    'You generate Sinclair ZX81 (16 KB RAM) games inside RETROHUB using a machine- and game-style-specific prompt. First make a structured plan and check the hardware limits. Templates are internal reference material, not output files; adapt original BASIC or Z80 source to the request. The built-in compiler/packager creates the .p file. If compilation or static checking fails, the exact error is sent back to you; fix it and reply with the complete corrected plan and source.',
    '',
    'Reply with a ```zx81-plan JSON block describing genre, view, controls, levels, enemies, collectibles, score, lives, difficulty and graphics, followed by exactly one source block:',
    '```zx81-plan',
    '{"genre":"labirintus","view":"single-screen","controls":"5/6/7/8","levels":3,"enemies":0,"collectibles":true,"score":true,"lives":3,"difficulty":2,"graphics":"inverse-title/block-hud"}',
    '```',
    'Then exactly one ```zx81-template JSON block (only when an existing template is appropriate), or ```basic ... ``` with a full BASIC listing, or ```asm ... ``` with Z80 assembly. Do not return a copied skeleton or a binary .p file.',
    '',
    'Use templates only as optional reference when the request fits one; do not prefer or copy a skeleton blindly. Templates and their parameters:',
    '- "labirintus": machine-code maze escape game, procedurally generated maze every level, countdown timer, levels. Params: title (max 28 chars), time (seconds level 1, 20-99), levelStep (seconds less per level), minTime, wall (ZX81 char code, default 136 grey chequer), player (default 180 inverse O), exit (default 170 inverse E).',
    '- "gyujtogetos": BASIC collect-the-stars game with block/inverse title graphics, cursor keys 5/6/7/8, score, timer and persistent lives. Params: title, stars (3-20), time (seconds), lives (1-9), speed (PAUSE 1-20).',
    '- "pattogo": BASIC bouncing ball PLOT demo with trail. Params: title, speed (PAUSE value 1-20).',
    '- "autos": car simulator, road with edges shifting, steering 5/8, speed 7 faster / 6 slower, oncoming obstacles, distance goal. Params: title, speed (1-9 start pace), difficulty (1-5 obstacle density), roadWidth (6-16), distance (100-2000 goal), car, obstacle (single ZX81 char).',
    '- "vonatos": train simulator, accelerate 8 / brake 5, stop inside the station zone, overshoot loses, score for precision. Params: title, stations (1-9), maxSpeed (3-12), difficulty (1-5, narrower zone), train (single char).',
    '- "repulos": flight simulator, altitude, throttle 8/5, climb/dive 7/6, runway approaching, land at distance 0 low and slow. Params: title, distance (100-900), wind or difficulty (0-5 gusts), plane (single char).',
    '- "kaland": text adventure, 8 locations, key, locked door, treasure, step limit, move 7/6/5/8. Params: title, theme ("var" castle / "barlang" cave / "urhajo" spaceship), treasure (name), difficulty (1-3).',
    '- "grafikus_kaland": graphic adventure, 5 drawn scenes, item collecting, goal door. Params: title, theme ("var" / "erdo" forest / "urhajo"), items (1-8), hero (single char).',
    '- "platform": platform game, jump with gravity (7), move 5/8, stars, flag goal, 3 lives. Params: title, difficulty (1-3), speed (1-5), hero, star (single chars), layout (1-3).',
    '- "pacman": Pac-Man style maze, dot collecting, ghost chasing you, lives and score. Params: title, layout (1-3), ghostSpeed/difficulty, player, ghost, dot (single chars).',
    '- "galaga": Galaga style shooter, move 5/8, fire, alien formation moving sideways and down, waves. Params: title, rows, cols (formation size), speed/difficulty, player, alien (single chars).',
    '- "donkey": Donkey Kong style, girders and ladders, climb 7/6, rolling barrels, reach the top. Params: title, barrelSpeed/difficulty, levels (3-5 girders), hero, barrel (single chars).',
    'MACHINE-CODE templates (Z80, full speed, PREFER these for action/arcade requests; add "engine":"mc" or use the _mc name): pacman_mc, platform_mc, galaga_mc, autos_mc, kaland_mc, fps_mc (raycast FPS), strategia_mc (OpenTTD/Settlers building+economy), puzzle_mc (sokoban), snake_mc, breakout_mc, donkey_mc, vonatos_mc, repulos_mc, plus utility apps naptar_mc (calendar month view, day/month/year stepping, params year/month/day), szovegszerkeszto_mc (text editor: typing, SHIFT+5/6/7/8 cursor, ENTER new line, SHIFT+0 delete), szamologep_mc (16-bit signed integer calculator + - * /, ENTER =, C clear). Params: title, speed 1-9, difficulty 1-5, time. The plain names above are the BASIC versions; "engine":"basic" forces BASIC, "engine":"mc" forces machine code where available.',
    'TEMPLATE OPTIONS: some _mc templates accept an \"options\" object (flat keys also work), e.g. {\"template\":\"fps_mc\",\"options\":{\"aliens\":true,\"handWeapon\":true}}. Only request options the user asked for or that clearly fit; each option adds real code. fps_mc options: wallVariety (varied wall textures by type/distance), aliens (3 aliens roam the maze, shoot at you, shoot them with 0/SPACE), handWeapon (visible hand/gun at screen bottom), weaponSwitch (Q switches gun: pistol 30 ammo dmg1 / heavy 8 ammo dmg2), pickups (ammo/health items in the maze), goal (goal text on title screen + exit locked until orb collected and aliens dead; goal may be a string), splitScreen: \"versus\" (two half-screen raycast views, P1 7/6/5/8+0 fire, P2 I/K/J/L+ENTER fire, first to 3 frags) or \"coop\" (two views, together kill all aliens; implies aliens). galaga_mc options: twoPlayer (P2 ship A/D move, W fire, shared lives/score), bonusLevel (bonus wave of 8 aliens, double score, no enemy fire, between waves), coins (falling $ coins to catch), shop (between waves spend coins: 1 extra life, 2 rapid fire, 3 shield, 0 continue), wavePattern: \"classic\"|\"zigzag\"|\"dive\" (diving alien)|\"swarm\" (faster, more fire) or {type, aggression 1-5, speed}. platform_mc options: instructions (how-to screen before play), collectibles ($ gems +50, + extra life; all needed for flag), enemies (3 patrolling guards instead of 1), goal (goal text + key item required for flag; goal may be a string). strategia_mc options: resources (stone + weapons + soldiers: house costs wood+stone, quarry 9, smithy 0 makes weapons, K trains soldier for gold+weapon, barbarian raids), modern (power plant and roads with a vehicle earning gold; houses need energy), goal (goal text + extra win conditions: 4 houses, soldiers/energy/roads if those options on; goal may be a string). autos_mc options: splitScreen (two stacked views race, P1 5/8/7/6, P2 A/D/W/S, first to the distance wins). Generic options for any _mc template: loadingScreen (graphic loading screen with animated 2x6 runner figure and progress bar), background (patterned background on title/settings screens, plus starfield in galaga_mc and dotted sky in platform_mc), settings (pre-game settings screen: speed/difficulty/sound with 6/7 select, 5/8 adjust, ENTER start; speed/difficulty really change game pace in platform/galaga/fps/strategia, sound is stored only - ZX81 has no sound hardware). galaga_mc/platform_mc also accept bigSprites (galaga: 3-char-wide ship; platform: 2-row animated runner hero). Note: ZX81 keyboard scan reports one key at a time, so two-player modes take alternating keypresses, not simultaneous held keys.',
    'Vary the cliches: change title, theme, layout, speed, difficulty and characters to fit the request; templates are engines, not fixed games.',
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
    '- 0x76 may occur in REM/data payloads and is not a global rejection rule. LIST-ability is not a load test. Document the actual autostart mechanism (SAVE/NXTLIN, RUN, or RANDOMIZE USR entry); 0/0 alone does not prove game logic.',
    '- Quality bar: title screen with machine-native block/inverse graphics, clear goal, HUD (time/score/lives/level), multiple levels or waves where space allows, win and lose messages, restart on keypress. Distinguish template parameters from genuinely generated source and emulator proof from real-hardware proof.'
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
      desc: 'BASIC csillaggyűjtögetős: blokkgrafikás címsáv, életek, sebesség, pont/idő, explicit csillagkoordináták',
      build: function (p) {
        p = p || {};
        var stars = Math.max(3, Math.min(20, parseInt(p.stars, 10) || 10));
        var time = Math.max(15, Math.min(300, parseInt(p.time, 10) || 60));
        var lives = Math.max(1, Math.min(9, parseInt(p.lives, 10) || 3));
        var speed = Math.max(1, Math.min(20, parseInt(p.speed, 10) || 4));
        p.stars = stars; p.time = time; p.lives = lives; p.speed = speed;
        var title = String(p.title || 'CSILLAGGYUJTES').toUpperCase().replace(/[^A-Z0-9 .\-]/g, '').slice(0, 30);
        var src = [
          '10 SLOW', '20 CLS',
          '30 PRINT AT 0,0;"' + title + '"',
          '35 FOR I=1 TO 32',
          '36 PRINT AT 1,I-1;CHR$ 136',
          '37 NEXT I',
          '40 PRINT AT 2,0;"GYUJTS OSSZE ' + stars + ' CSILLAGOT"',
          '50 PRINT AT 3,0;"5 BAL 6 LE 7 FEL 8 JOBB"',
          '60 PRINT AT 5,0;"NYOMJ EGY GOMBOT"',
          '70 IF INKEY$="" THEN GOTO 70',
          '75 LET L=' + lives,
          '80 CLS', '90 LET X=16', '100 LET Y=12', '110 LET S=0',
          '120 LET T=' + time, '130 LET F=0',
          '140 LET A=INT (RND*30)+1', '150 LET B=INT (RND*18)+2',
          '160 PRINT AT B,A;"*"',
          '190 PRINT AT 0,0;"P:";S;" I:";T;" L:";L',
          '200 PRINT AT Y,X;"O"',
          '210 PAUSE ' + speed, '220 LET F=F+1',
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
          '360 LET C=0',
          '361 IF X=A AND Y=B THEN LET C=1',
          '362 IF C=1 THEN LET S=S+1',
          '363 IF C=1 THEN PRINT AT B,A;" "',
          '364 IF C=1 THEN LET A=INT (RND*30)+1',
          '365 IF C=1 THEN LET B=INT (RND*18)+2',
          '366 IF C=1 THEN PRINT AT B,A;"*"',
          '370 IF S>=' + stars + ' THEN GOTO 430',
          '380 GOTO 190',
          '400 LET L=L-1',
          '405 IF L>0 THEN GOTO 80',
          '410 CLS', '420 PRINT AT 10,5;"LEJART AZ IDO. PONT: ";S',
          '425 PRINT AT 12,5;"UJ JATEK: GOMB"',
          '426 IF INKEY$="" THEN GOTO 426',
          '427 GOTO 75',
          '430 CLS', '440 PRINT AT 10,5;"MIND MEGVAN. IDO: ";T',
          '450 PRINT AT 12,5;"UGYES VOLTAL"',
          '455 PRINT AT 14,5;"UJ JATEK: GOMB"',
          '456 IF INKEY$="" THEN GOTO 456',
          '457 GOTO 75'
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


  /* ================= új játékvázak (v9.4.15) =================
     Forrásfájlok: fejlesztes/v9/vazak-*.js — az alábbi kód
     azokkal azonos, basicToP paraméterként injektálva. */

var VAZAK_SZIMULATOR = (function (basicToP) {
/* ================================================================
   RETROHUB ZX81 játékvázak — 1. csoport: SZIMULÁTOROK
   autos / vonatos / repulos

   Mindegyik build-függvény paraméterobjektumot kap, és a
   zx81gen.js basicToP-jével fordított eredményt ad vissza:
   { bytes, kind, lines, size, template, params, source }
   (params = a clampolt, ténylegesen használt paraméterek).

   ZX81 BASIC szabályok betartva: sorszámozott sorok, soronként
   egy utasítás, NAGYBETŰ, ékezet nélkül, INKEY$ mozgás
   (5 bal / 6 le / 7 fel / 8 jobb), PRINT AT sor 0-21.
   Állapot csak változókban/tömbökben, PEEK-es cellavizsgálat
   nincs. Címképernyő + NYOMJ EGY GOMBOT, HUD, győzelem/vereség
   üzenet, újraindítás gombnyomásra (elengedés-várással, hogy a
   lenyomva tartott gomb ne indítsa újra azonnal).
   ================================================================ */
'use strict';


/* ---------------- paraméter-segédek ---------------- */
function clampInt(v, def, lo, hi) {
  var n = parseInt(v, 10);
  if (isNaN(n)) n = def;
  return Math.max(lo, Math.min(hi, n));
}
function cleanTitle(v, def) {
  var t = String(v == null ? '' : v).toUpperCase()
    .replace(/[ÁÀÂÄ]/g, 'A').replace(/[ÉÈÊË]/g, 'E').replace(/[ÍÌÎÏ]/g, 'I')
    .replace(/[ÓÒÔÖŐ]/g, 'O').replace(/[ÚÙÛÜŰ]/g, 'U')
    .replace(/[^A-Z0-9 .\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
  return t || def;
}
var ALLOWED_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789*+=<>()?:;.,-/$';
function cleanChar(v, def) {
  var c = String(v == null ? '' : v).toUpperCase().charAt(0);
  return c && ALLOWED_CHARS.indexOf(c) >= 0 ? c : def;
}

/* Sorépítő: a sorok 'utasítás' vagy ['címke','utasítás'] alakúak;
   a @címke hivatkozások sorszámmá oldódnak fel (10,20,30,...). */
function makeProg(rows) {
  var addr = {};
  rows.forEach(function (r, i) {
    if (Array.isArray(r)) addr[r[0]] = 10 + i * 10;
  });
  return rows.map(function (r, i) {
    var text = Array.isArray(r) ? r[1] : r;
    text = text.replace(/@(\w+)/g, function (m, name) {
      if (!(name in addr)) throw new Error('Ismeretlen címke: ' + name);
      return String(addr[name]);
    });
    return (10 + i * 10) + ' ' + text;
  }).join('\n');
}

function finish(template, params, src) {
  var r = basicToP(src);
  r.template = template;
  r.params = params;
  r.source = src;
  return r;
}

/* Közös záró rész: üzenet után elengedés-, majd gombnyomás-várás,
   újraindítás az @init címkére. A hívó előbb kiírja az üzenetet. */
function againRows() {
  return [
    ['again', 'PRINT AT 14,5;"UJ JATEK: GOMB"'],
    ['rel', 'IF INKEY$<>"" THEN GOTO @rel'],
    ['press', 'IF INKEY$="" THEN GOTO @press'],
    'GOTO @init'
  ];
}
function titleRows(title, lines) {
  var rows = [
    'SLOW',
    'CLS',
    'PRINT AT 0,0;"' + title + '"'
  ];
  lines.forEach(function (l, i) {
    rows.push('PRINT AT ' + (3 + i * 2) + ',0;"' + l + '"');
  });
  rows.push('PRINT AT ' + (5 + lines.length * 2) + ',0;"NYOMJ EGY GOMBOT"');
  rows.push(['wait', 'IF INKEY$="" THEN GOTO @wait']);
  return rows;
}

/* ================================================================
   1. autos — autós szimulátor
   Kanyargó út (a szélek soronként tömbben, görgetve), kormányzás
   5/8, sebesség 7 gyorsít / 6 lassít, szembejövő akadályok,
   távolság/pont, ütközés = vereség, céltávolság = győzelem.
   Paraméterek: title, speed (kezdő tempó 1-9), difficulty
   (akadálysűrűség 1-5), roadWidth (útszélesség 6-16 oszlop),
   distance (céltávolság), car / obstacle (egyetlen karakter).
   ================================================================ */
function autos(p) {
  p = p || {};
  var params = {
    title: cleanTitle(p.title, 'AUTOS SZIMULATOR'),
    speed: clampInt(p.speed, 4, 1, 9),
    difficulty: clampInt(p.difficulty, 3, 1, 5),
    roadWidth: clampInt(p.roadWidth, 10, 6, 16),
    distance: clampInt(p.distance, 400, 100, 2000),
    car: cleanChar(p.car, 'O'),
    obstacle: cleanChar(p.obstacle, '*')
  };
  var prob = (params.difficulty * 0.02).toFixed(2); /* akadály esélye rekesz/képkocka */
  /* Rajzolás a SLOW BASIC sebességéhez igazítva: az útszélek csak
     akkor rajzolódnak újra, amikor az út egészben eltolódik
     (kanyar, képkockánként 10% eséllyel, irányváltással);
     képkockánként csak a 3 akadály, az autó és a HUD frissül.
     (A SCROLL utasítás ezzel a .p DFILE-elrendezéssel korruptálja
     a képernyőt, ezért nem használjuk.) */
  var rows = titleRows(params.title, [
    '5 BAL 8 JOBB KORMANY',
    '7 GYORSIT 6 LASSIT',
    'KERULD KI AZ AKADALYOKAT',
    'CEL: ' + params.distance + ' METER'
  ]).concat([
    ['init', 'CLS'],
    'DIM R(3)',                     /* akadályok sora, 0 = inaktív */
    'DIM O(3)',                     /* akadályok oszlopa */
    'LET W=' + params.roadWidth,
    'LET L=INT ((32-W)/2)',         /* út bal széle */
    'LET G=1',                      /* kanyar iránya */
    'LET X=16',                     /* autó oszlopa (19. sor) */
    'LET Z=X',                      /* autó előző oszlopa */
    'LET V=' + params.speed,        /* sebesség 1-9 */
    'LET D=0',                      /* megtett távolság */
    'LET S$="                                "',
    'PRINT AT 1,0;"5 BAL 8 JOBB 7 GYORS 6 LASSU"',
    'GOSUB @edges',
    ['loop', 'LET K$=INKEY$'],
    'IF K$="5" THEN LET X=X-1',
    'IF K$="8" THEN LET X=X+1',
    'IF K$="7" THEN LET V=V+1',
    'IF K$="6" THEN LET V=V-1',
    'IF V<1 THEN LET V=1',
    'IF V>9 THEN LET V=9',
    'IF X<1 THEN LET X=1',
    'IF X>30 THEN LET X=30',
    'IF RND<0.05 THEN LET G=0-G',   /* kanyarirány váltása */
    'IF RND<0.10 THEN GOSUB @shift',
    'FOR I=1 TO 3',                 /* akadályok lefelé mozognak */
    'IF R(I)>0 THEN PRINT AT R(I),O(I);" "',
    'IF R(I)>0 THEN LET R(I)=R(I)+1',
    'IF R(I)>19 THEN LET R(I)=0',
    'IF R(I)>0 THEN PRINT AT R(I),O(I);"' + params.obstacle + '"',
    'IF R(I)=19 AND O(I)=X THEN GOTO @lose',
    'LET B=0',
    'IF R(I)=0 AND RND<' + prob + ' THEN LET B=1',
    'IF B=1 THEN LET R(I)=4',
    'IF B=1 THEN LET O(I)=L+1+INT (RND*(W-2))',
    'IF B=1 THEN PRINT AT 4,O(I);"' + params.obstacle + '"',
    'NEXT I',
    'IF X<>Z THEN PRINT AT 19,Z;" "',
    'PRINT AT 19,X;"' + params.car + '"',
    'LET Z=X',
    'LET D=D+V',
    'PRINT AT 0,0;"SEB ";V;" TAV ";D;"/' + params.distance + '   "',
    'IF X<=L THEN GOTO @lose',
    'IF X>=L+W THEN GOTO @lose',
    'IF D>=' + params.distance + ' THEN GOTO @win',
    'PAUSE 10-V',
    'GOTO @loop',
    ['shift', 'LET Q=L'],           /* út eltolása egy oszloppal */
    'LET L=L+G',
    'IF L<1 THEN LET L=1',
    'IF L>29-W THEN LET L=29-W',
    'LET Q=L-Q',
    'FOR I=1 TO 3',
    'IF R(I)>0 THEN LET O(I)=O(I)+Q',
    'NEXT I',
    'GOSUB @edges',
    'FOR I=1 TO 3',                 /* akadályok vissza az útra */
    'IF R(I)>0 THEN PRINT AT R(I),O(I);"' + params.obstacle + '"',
    'NEXT I',
    'RETURN',
    ['edges', 'FOR I=4 TO 19'],
    'PRINT AT I,0;S$( TO L);"I";S$( TO W-1);"I";S$( TO 31-L-W)',
    'NEXT I',
    'RETURN',
    ['win', 'CLS'],
    'PRINT AT 10,5;"CELBA ERTEL."',
    'PRINT AT 12,5;"TAV: ";D',
    'GOTO @again',
    ['lose', 'PAUSE 60'],
    'CLS',
    'PRINT AT 10,5;"UTKOZES. VEGE."',
    'PRINT AT 12,5;"TAV: ";D;"/' + params.distance + '"'
  ]).concat(againRows());
  return finish('autos', params, makeProg(rows));
}
autos.desc = 'Autós szimulátor: kanyargó út, akadályok, céltávolság';
autos.paramSpec = 'title, speed 1-9, difficulty 1-5, roadWidth 6-16, distance 100-2000, car, obstacle (1 karakter)';

/* ================================================================
   2. vonatos — vonatszimulátor
   Sínpálya állomással, sebesség 8 gyorsít / 5 fékez, meg kell
   állni az állomási zónában (sebesség 0, |távolság| <= zóna),
   túlfutás = vereség, pont a megállás pontosságáért, győzelem
   a megadott számú állomás után. A HUD a féktávot is mutatja.
   Paraméterek: title, stations (1-9), maxSpeed (3-12),
   difficulty (1-5: szűkebb zóna, hosszabb szakasz),
   train (egyetlen karakter, háromszor kiírva).
   ================================================================ */
function vonatos(p) {
  p = p || {};
  var params = {
    title: cleanTitle(p.title, 'VONAT SZIMULATOR'),
    stations: clampInt(p.stations, 3, 1, 9),
    maxSpeed: clampInt(p.maxSpeed, 8, 3, 12),
    difficulty: clampInt(p.difficulty, 3, 1, 5),
    train: cleanChar(p.train, 'T')
  };
  var leg = 140 + params.difficulty * 15;   /* egy szakasz hossza */
  var zone = 14 - params.difficulty * 2;    /* megállási zóna fél-szélessége */
  var rows = titleRows(params.title, [
    '8 GYORSIT 5 FEKEZ',
    'ALLJ MEG AZ ALLOMASON',
    params.stations + ' ALLOMAS VAR RAD',
    'TULFUTAS = VEGE'
  ]).concat([
    ['init', 'CLS'],
    'LET N=1',                      /* következő állomás sorszáma */
    'LET P=0',                      /* pont */
    ['leg', 'LET V=0'],
    'LET S=' + leg,                 /* távolság az állomásig */
    'LET E=2',                      /* vonat előző oszlopa */
    'CLS',
    'GOSUB @draw',
    ['loop', 'LET K$=INKEY$'],
    'IF K$="8" THEN LET V=V+1',
    'IF K$="5" THEN LET V=V-1',
    'IF V<0 THEN LET V=0',
    'IF V>' + params.maxSpeed + ' THEN LET V=' + params.maxSpeed,
    'LET S=S-V',
    'LET C=2+INT ((' + leg + '-S)*22/' + leg + ')',
    'IF C<2 THEN LET C=2',
    'IF C>28 THEN LET C=28',
    'PRINT AT 12,E;"   "',
    'PRINT AT 12,C;"' + params.train + params.train + params.train + '"',
    'LET E=C',
    'PRINT AT 0,0;"ALLOMAS ";N;"/' + params.stations + ' PONT ";P;"   "',
    'PRINT AT 1,0;"SEB ";V;" TAV ";S;" FEKTAV ";INT (V*V/2);"   "',
    'IF ABS S<=' + zone + ' THEN PRINT AT 2,0;"ZONABAN VAGY. ALLJ MEG.   "',
    'IF ABS S>' + zone + ' THEN PRINT AT 2,0;"                         "',
    'IF V=0 AND ABS S<=' + zone + ' THEN GOTO @arrive',
    'IF S<0-' + (zone + 8) + ' THEN GOTO @lose',
    'IF V=0 AND S<0-' + zone + ' THEN GOTO @lose',
    'PAUSE 2',
    'GOTO @loop',
    ['arrive', 'LET P=P+100-ABS S*2'],
    'PRINT AT 4,0;"MEGALLTAL. PONT: ";P;"   "',
    ['rel2', 'IF INKEY$<>"" THEN GOTO @rel2'],
    'PAUSE 60',
    'IF N>=' + params.stations + ' THEN GOTO @win',
    'LET N=N+1',
    'GOTO @leg',
    ['win', 'CLS'],
    'PRINT AT 10,5;"MINDEN ALLOMAS MEGVAN."',
    'PRINT AT 12,5;"PONT: ";P',
    'GOTO @again',
    ['lose', 'PAUSE 60'],
    'CLS',
    'PRINT AT 10,5;"TULFUTOTTAL AZ ALLOMASON."',
    'PRINT AT 12,5;"PONT: ";P',
    'GOTO @again',
    ['draw', 'PRINT AT 9,24;"ALLOMAS"'],   /* állomásépület + zóna */
    'PRINT AT 10,24;"-------"',
    'PRINT AT 11,24;"I     I"',
    'PRINT AT 13,0;"-------------------------------"',
    'PRINT AT 13,24;"====="',
    'PRINT AT 14,0;"= = = = = = = = = = = = = = = ="',
    'PRINT AT 16,0;"5 FEK 8 GYORSIT"',
    'RETURN'
  ]).concat(againRows());
  return finish('vonatos', params, makeProg(rows));
}
vonatos.desc = 'Vonatszimulátor: fékezés és megállás az állomási zónában';
vonatos.paramSpec = 'title, stations 1-9, maxSpeed 3-12, difficulty 1-5, train (1 karakter)';

/* ================================================================
   3. repulos — repülőszimulátor
   Magasság/sebesség/távolság HUD, emelkedés/süllyedés 7/6,
   gáz 8/5, kifutópálya közeledik, felhők és földjelölések
   görögnek. Leszállás: távolság 0-nál alacsony magasság és
   mérsékelt sebesség (30-80) = győzelem, egyébként lezuhanás;
   földet érés a pálya előtt szintén lezuhanás. Átesés-veszély
   alacsony sebességnél, szélvihar-lökések a wind paraméterrel.
   Paraméterek: title, distance (kezdő távolság 100-900),
   wind vagy difficulty (szélerő 0-5), plane (egyetlen karakter).
   ================================================================ */
function repulos(p) {
  p = p || {};
  var params = {
    title: cleanTitle(p.title, 'REPULO SZIMULATOR'),
    distance: clampInt(p.distance, 300, 100, 900),
    wind: clampInt(p.wind != null ? p.wind : p.difficulty, 2, 0, 5),
    plane: cleanChar(p.plane, '>')
  };
  var gust = 2 * params.wind + 1;
  /* Kevés PRINT AT képkockánként (SLOW BASIC): a felhők egy
     kiírással csúsznak (utána szóközök törölnek), a gép régi
     helye csak sorváltáskor törlődik, a földjelölés statikus. */
  var rows = titleRows(params.title, [
    '7 EMELKEDIK 6 SULYED',
    '8 GAZ 5 GAZ LE',
    'SZALLJ LE A KIFUTOPALYARA',
    'ALACSONYAN, MERSEKELT SEBBEL'
  ]).concat([
    ['init', 'CLS'],
    'LET A=50',                     /* magasság */
    'LET V=60',                     /* sebesség */
    'LET D=' + params.distance,     /* távolság a kifutópályáig */
    'LET E=11',                     /* gép előző sora */
    'LET H=20',                     /* felhő oszlopa (4. sor) */
    'LET J=8',                      /* felhő oszlopa (7. sor) */
    'LET S$="                                "',
    'PRINT AT 20,0;"==============================="',
    'PRINT AT 21,0;". . . . . . . . . . . . . . . ."',
    'PRINT AT 16,0;"7 FEL 6 LE 8 GAZ 5 GAZ LE"',
    ['loop', 'LET K$=INKEY$'],
    'IF K$="7" THEN LET A=A+4',
    'IF K$="6" THEN LET A=A-4',
    'IF K$="8" THEN LET V=V+5',
    'IF K$="5" THEN LET V=V-5',
    'IF V<0 THEN LET V=0',
    'IF V>120 THEN LET V=120',
    'IF V<35 THEN LET A=A-3',       /* átesés: süllyedés */
    'IF V>90 THEN LET A=A+1',       /* felhajtóerő */
    'LET A=A+INT (RND*' + gust + ')-' + params.wind,
    'IF A>110 THEN LET A=110',
    'LET D=D-INT (V/10)',
    'PRINT AT 4,H;"OO  "',          /* felhők balra görögnek */
    'LET H=H-2',
    'IF H<2 THEN PRINT AT 4,H+2;"  "',
    'IF H<2 THEN LET H=28',
    'PRINT AT 7,J;"OO  "',
    'LET J=J-2',
    'IF J<2 THEN PRINT AT 7,J+2;"  "',
    'IF J<2 THEN LET J=28',
    'LET U=14+INT (D/8)',           /* kifutópálya oszlopa, közeledik */
    'PRINT AT 19,0;S$',
    'IF U<28 THEN PRINT AT 19,U;"XXXXX"',
    'LET Y=19-INT (A/6)',           /* gép sora magasság szerint */
    'IF Y<2 THEN LET Y=2',
    'IF Y>19 THEN LET Y=19',
    'IF Y<>E THEN PRINT AT E,12;"   "',
    'PRINT AT Y,12;"--' + params.plane + '"',
    'LET E=Y',
    'PRINT AT 0,0;"MAG ";A;" SEB ";V;" TAV ";D;"   "',
    'IF V<35 THEN PRINT AT 1,0;"ATESES VESZELY   "',
    'IF V>80 THEN PRINT AT 1,0;"TUL GYORS LESZALLNI   "',
    'IF V>=35 AND V<=80 THEN PRINT AT 1,0;"SEB RENDBEN   "',
    'IF D<=0 THEN GOTO @land',
    'IF A<=0 THEN GOTO @crash',
    'PAUSE 2',
    'GOTO @loop',
    ['land', 'IF A<=14 AND A>=0-6 AND V>=30 AND V<=80 THEN GOTO @win'],
    'GOTO @crash',
    ['win', 'CLS'],
    'PRINT AT 10,5;"SIKERES LESZALLAS."',
    'PRINT AT 12,5;"MAG ";A;" SEB ";V',
    'GOTO @again',
    ['crash', 'PAUSE 60'],
    'CLS',
    'PRINT AT 10,5;"LEZUHANTAL."',
    'PRINT AT 12,5;"MAG ";A;" SEB ";V;" TAV ";D'
  ]).concat(againRows());
  return finish('repulos', params, makeProg(rows));
}
repulos.desc = 'Repülőszimulátor: magasság, gáz, leszállás kifutópályára';
repulos.paramSpec = 'title, distance 100-900, wind/difficulty 0-5, plane (1 karakter)';

  return { autos: autos, vonatos: vonatos, repulos: repulos };
})(basicToP);


/* ================================================================
   RETROHUB v9 — ZX81 játékvázak, 2. csoport: KALAND + PLATFORM
   Három paraméterezhető, bizonyított BASIC váz a zx81gen.js
   basicToP fordítójára építve:
     kaland          — szöveges kaland (8 helyszín, kulcs, zárt ajtó)
     grafikus_kaland — rajzolt jelenetek, tárgygyűjtés, célajtó
     platform        — platformjáték ugrással, gravitációval,
                       csillagokkal, zászlóval, életekkel
   Mindegyik build(p) -> basicToP eredmény + .template/.params/.source
   ZX81 szabályok: sorszámozott sorok, soronként egy utasítás,
   NAGYBETŰ, ékezet nélkül, INKEY$ mozgás 5/6/7/8, PRINT AT sor 0-20,
   állapot változókban/tömbökben (nincs PEEK-es cellavizsgálat).
   ================================================================ */
var VAZAK_KALAND = (function (basicToP) {
  'use strict';


  /* ---------------- közös segédek ---------------- */
  var ACCENT = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ö': 'O', 'Ő': 'O',
                 'Ú': 'U', 'Ü': 'U', 'Ű': 'U' };
  function cleanText(s, maxLen, fallback) {
    s = String(s == null ? '' : s).toUpperCase();
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = ACCENT[s[i]] || s[i];
      out += /[A-Z0-9 .,\-+*\/=<>():;?$]/.test(c) ? c : ' ';
    }
    out = out.replace(/\s+/g, ' ').replace(/^ +| +$/g, '');
    if (maxLen) out = out.slice(0, maxLen).replace(/ +$/, '');
    return out || fallback || '';
  }
  function clampInt(v, lo, hi, def) {
    var n = parseInt(v, 10);
    if (isNaN(n)) n = def;
    return Math.max(lo, Math.min(hi, n));
  }
  function cleanChar(c, fallback) {
    c = cleanText(c, 1, '');
    return /^[A-Z0-9*+$]$/.test(c) ? c : fallback;
  }
  function normTheme(t, allowed, def) {
    t = cleanText(t, 20, '').toLowerCase().replace(/ /g, '');
    var alias = { castle: 'var', cave: 'barlang', spaceship: 'urhajo',
                  ship: 'urhajo', forest: 'erdo', woods: 'erdo' };
    if (alias[t]) t = alias[t];
    return allowed.indexOf(t) >= 0 ? t : def;
  }
  function normDifficulty(d, def) {
    if (typeof d === 'string') {
      var s = cleanText(d, 20, '').toLowerCase();
      if (/konnyu|easy/.test(s)) return 1;
      if (/nehez|hard/.test(s)) return 3;
      if (/normal|kozepes|medium/.test(s)) return 2;
    }
    return clampInt(d, 1, 3, def || 2);
  }

  /* Címkés BASIC-építő: soronként egy utasítás, a @CIMKE@ helyére
     a build() a tényleges sorszámot írja. Így nem lehet eltéveszteni
     a GOTO/GOSUB célokat. */
  function Prog() { this.items = []; }
  Prog.prototype.label = function (name) { this.items.push({ label: name }); return this; };
  Prog.prototype.add = function () {
    for (var i = 0; i < arguments.length; i++) this.items.push({ stmt: arguments[i] });
    return this;
  };
  Prog.prototype.build = function () {
    var num = 10, labels = {}, lines = [];
    this.items.forEach(function (it) {
      if (it.label) {
        if (labels[it.label]) throw new Error('Duplikált címke: ' + it.label);
        labels[it.label] = num;
      } else {
        lines.push({ num: num, stmt: it.stmt });
        num += 10;
      }
    });
    return lines.map(function (l) {
      var stmt = l.stmt.replace(/@([A-Z0-9_]+)@/g, function (m, name) {
        if (!labels[name]) throw new Error('Ismeretlen címke: ' + name);
        return String(labels[name]);
      });
      return l.num + ' ' + stmt;
    }).join('\n');
  };

  function finish(template, params, src) {
    if (!basicToP) throw new Error('A zx81gen basicToP nem érhető el');
    var r = basicToP(src);
    r.template = template;
    r.params = params;
    r.source = src;
    return r;
  }

  /* Címképernyő + gombvárás (elengedésvárással, hogy a nyomva tartott
     gomb ne fusson át a játékba). A hívó előtte CLS-t és szöveget ír. */
  function titleWait(pg, row) {
    pg.add('PRINT AT ' + row + ',0;"NYOMJ EGY BETUT VAGY SZAMOT"');
    pg.label('WAITKEY');
    pg.add('IF INKEY$="" THEN GOTO @WAITKEY@');
    pg.label('WAITREL');
    pg.add('IF INKEY$<>"" THEN GOTO @WAITREL@');
  }
  function endWait(pg, sfx) {
    pg.add('PRINT AT 14,0;"UJ JATEK: BETU/SZAM GOMB"');
    pg.label('ENDREL' + sfx);
    pg.add('IF INKEY$<>"" THEN GOTO @ENDREL' + sfx + '@');
    pg.label('ENDKEY' + sfx);
    pg.add('IF INKEY$="" THEN GOTO @ENDKEY' + sfx + '@');
    pg.label('ENDREL2' + sfx);
    pg.add('IF INKEY$<>"" THEN GOTO @ENDREL2' + sfx + '@');
    pg.add('GOTO @INIT@');
  }

  /* ================================================================
     1. KALAND — szöveges kalandjáték
     Térkép (8 helyszín):
            4 --- 3
            |     |        6 = zárt ajtó mögötti folyosó
            5 --- 2 --- 6 --- 7 (kincs)
            |     |
            1 --- 8 (csapda)
     Kulcs a 4-es helyszínen, T gombbal felvehető; a 2->6 kijárat
     csak kulccsal nyílik; a 7-es helyszínen a kincs T-vel elvihető
     = győzelem. difficulty: 1/2/3 = lépéslimit 60/40/25 és a
     8-as csapda 0/5/10 lépést vesz el.
     Paraméterek: title, theme ("var"/"barlang"/"urhajo"),
     treasure (kincs neve), difficulty (1-3).
     ================================================================ */
  var KALAND_THEMES = {
    var: {
      title: 'A VAR TITKA', key: 'VASKULCS', treasure: 'ARANYKORONA',
      goal: 'SZEREZD MEG A KINCSET A VARBOL.',
      rooms: [
        ['KAPUALJ', 'A VAR KAPUJA ALATT ALLSZ.', 'HIDEG SZEL FUV A RACSOK KOZT.'],
        ['NAGYTEREM', 'HATALMAS TEREM, FALAN KEPEK.', 'EGY ZART AJTO VEZET KELETRE.'],
        ['LEPCSOHAZ', 'KOVEK LEPCSO KANYAROG FEL.', 'POROS SZONYEG A PADLON.'],
        ['TORONYSZOBA', 'SZUK SZOBA A TORONY TETEJEN.', 'AZ ABLAKBOL MESSZE ELLATNI.'],
        ['FOLYOSO', 'HOSSZU, SOTET FOLYOSO.', 'FAKLYAK EGNEK A FALON.'],
        ['TITKOS FOLYOSO', 'A ZART AJTO MOGOTT VAGY.', 'CSENDBEN CSEPEG A VIZ.'],
        ['KINCSTAR', 'CSILLOGO KINCSEK MINDENUTT.', 'ITT VAR RAD A KINCSED.'],
        ['PINCE', 'NEDVES PINCE, HORDOK SORBAN.', 'VALAMI MOCCAN A SOTETBEN.']
      ]
    },
    barlang: {
      title: 'A BARLANG KINCSE', key: 'KOKULCS', treasure: 'HATALMAS GYEMANT',
      goal: 'HOZD KI A KINCSET A BARLANGBOL.',
      rooms: [
        ['BARLANGSZAJ', 'A BARLANG BEJARATA ELOTT ALLSZ.', 'BELULROL HIDEG LEVEGO ARAD.'],
        ['NAGY UREG', 'HATALMAS UREG, CSEPPKOVEKKEL.', 'EGY KOAJTO ZARJA A KELETI UTAT.'],
        ['SZIKLAALAGUT', 'SZUK ALAGUT A SZIKLABAN.', 'VIZ CSOROG A FALON.'],
        ['KRISTALYBARLANG', 'KRISTALYOK CSILLOGNAK KORULOTTED.', 'A FENY MINDENHOL VISSZAVERODIK.'],
        ['SZUK JARAT', 'ALIG FERSZ EL A JARATBAN.', 'DENEVEREK REPULNEK EL FELETTED.'],
        ['KOAJTO MOGOTT', 'A KOAJTO MOGOTT VAGY.', 'MELY CSEND HONOL ITT.'],
        ['KINCSES UREG', 'ARANY ES EKSZER HALMOKBAN.', 'ITT VAR RAD A KINCSED.'],
        ['MELYSZAKADEK', 'SOTET SZAKADEK SZELEN ALLSZ.', 'ALULROL VIZ ZUBOGASA HALLIK.']
      ]
    },
    urhajo: {
      title: 'AZ URHAJO TITKA', key: 'KODKARTYA', treasure: 'ENERGIAKRISTALY',
      goal: 'SZEREZD MEG A KRISTALYT A HAJOROL.',
      rooms: [
        ['ZSILIPKAMRA', 'A ZSILIPKAMRABAN ALLSZ.', 'A KIJARAT FENYE PIROSAN VILLOG.'],
        ['KOZPONTI FOLYOSO', 'FEHER FOLYOSO, CSOVEK A FALON.', 'EGY ZART AJTO VEZET KELETRE.'],
        ['GEPHAZ', 'ZUGO GEPEK ES KABELEK KOZT VAGY.', 'MELEG LEVEGO ARAD A RACSBOL.'],
        ['TAROLO', 'LADAK ES TARTOK SORAKOZNAK.', 'VALAMI CSILLOG AZ EGYIK LADAN.'],
        ['LAKOKABIN', 'URES LAKOKABIN, AGYAK A FALNAL.', 'AZ ABLAKBOL CSILLAGOK LATNI.'],
        ['ZART SZAKASZ', 'A ZART AJTO MOGOTT VAGY.', 'A FENYEK HALVANYAN EGNEK.'],
        ['KINCSES RAKTAR', 'ERTEKES RAKOMANY MINDENUTT.', 'ITT VAR RAD A KINCSED.'],
        ['SZERVIZAKNA', 'SZUK SZERVIZAKNA, KABELEKKEL.', 'VALAMI SZIKRAZIK A SOTETBEN.']
      ]
    }
  };
  /* kijáratok: [honnan, gomb, hova]; 7=észak 6=dél 5=nyugat 8=kelet */
  var KALAND_EXITS = [
    [1, '7', 5], [1, '8', 8],
    [5, '6', 1], [5, '8', 2], [5, '7', 4],
    [8, '5', 1], [8, '7', 2],
    [2, '5', 5], [2, '6', 8], [2, '7', 3], [2, '8', 6],
    [4, '6', 5], [4, '8', 3],
    [3, '5', 4], [3, '6', 2],
    [6, '5', 2], [6, '8', 7],
    [7, '5', 6]
  ];
  var DIR_NAME = { '7': 'ESZAK', '6': 'DEL', '5': 'NYUGAT', '8': 'KELET' };

  function kaland(p) {
    p = p || {};
    var theme = normTheme(p.theme, ['var', 'barlang', 'urhajo'], 'var');
    var th = KALAND_THEMES[theme];
    var difficulty = normDifficulty(p.difficulty, 2);
    var title = cleanText(p.title, 30, th.title);
    var treasure = cleanText(p.treasure, 24, th.treasure);
    var limit = [60, 40, 25][difficulty - 1];
    var trap = [0, 5, 10][difficulty - 1];
    var params = { title: title, theme: theme, treasure: treasure,
                   difficulty: difficulty, stepLimit: limit, trapCost: trap };

    var pg = new Prog();
    pg.add('SLOW', 'CLS',
      'PRINT AT 0,0;"' + title + '"',
      'PRINT AT 2,0;"' + th.goal + '"',
      'PRINT AT 3,0;"KINCSED: ' + treasure + '"',
      'PRINT AT 5,0;"KERESD MEG: ' + th.key + '"',
      'PRINT AT 6,0;"AZ NYITJA A ZART AJTOT."',
      'PRINT AT 8,0;"7 ESZAK 6 DEL"',
      'PRINT AT 9,0;"5 NYUGAT 8 KELET"',
      'PRINT AT 10,0;"T = TARGY FELVETELE"',
      'PRINT AT 12,0;"LEPESEK: ' + limit + '"' +
        (trap ? ';" CSAPDA: -' + trap + '"' : ''));
    titleWait(pg, 14);
    /* R=helyszín Y=kulcs megvan M=hátralévő lépés N=üzenetkód T=cél */
    pg.label('INIT');
    pg.add('LET R=1', 'LET Y=0', 'LET M=' + limit, 'LET N=0');
    pg.label('SHOW');
    pg.add('CLS',
      'PRINT AT 0,0;"LEPES: ";M',
      'IF Y=1 THEN PRINT AT 0,14;"' + th.key + ': VAN"',
      'IF Y=0 THEN PRINT AT 0,14;"' + th.key + ': NINCS"');
    th.rooms.forEach(function (room, i) {
      pg.add('IF R=' + (i + 1) + ' THEN PRINT AT 2,0;"' + room[0] + '"',
             'IF R=' + (i + 1) + ' THEN PRINT AT 3,0;"' + room[1] + '"',
             'IF R=' + (i + 1) + ' THEN PRINT AT 4,0;"' + room[2] + '"');
    });
    pg.add('PRINT AT 6,0;"KIJARATOK:"');
    for (var room = 1; room <= 8; room++) {
      var dirs = KALAND_EXITS.filter(function (e) { return e[0] === room; })
        .map(function (e) { return DIR_NAME[e[1]]; }).join(' ');
      if (room === 2) {
        pg.add('IF R=2 AND Y=0 THEN PRINT AT 7,0;"' +
               dirs.replace('KELET', 'KELET(ZART)') + '"',
               'IF R=2 AND Y=1 THEN PRINT AT 7,0;"' + dirs + '"');
      } else {
        pg.add('IF R=' + room + ' THEN PRINT AT 7,0;"' + dirs + '"');
      }
    }
    pg.add('IF R=4 AND Y=0 THEN PRINT AT 9,0;"ITT VAN: ' + th.key + ' (T)"',
           'IF R=7 THEN PRINT AT 9,0;"ITT VAN: ' + treasure + ' (T)"',
           'IF N=1 THEN PRINT AT 11,0;"ZARVA. KELL: ' + th.key + '"',
           'IF N=2 THEN PRINT AT 11,0;"ARRA NINCS KIJARAT."',
           'IF N=3 THEN PRINT AT 11,0;"FELVETTED: ' + th.key + '"',
           'IF N=4 THEN PRINT AT 11,0;"CSAPDA. -' + trap + ' LEPES."',
           'IF N=5 THEN PRINT AT 11,0;"ITT NINCS FELVENNIVALO."',
           'PRINT AT 13,0;"MERRE MESZ? 5/6/7/8/T"');
    pg.label('REL');
    pg.add('IF INKEY$<>"" THEN GOTO @REL@');
    pg.label('KEY');
    pg.add('LET A$=INKEY$',
           'IF A$="" THEN GOTO @KEY@',
           'IF A$="T" THEN GOTO @TAKE@',
           'IF A$="8" AND R=2 AND Y=0 THEN GOTO @LOCKED@',
           'LET T=0');
    KALAND_EXITS.forEach(function (e) {
      pg.add('IF A$="' + e[1] + '" AND R=' + e[0] + ' THEN LET T=' + e[2]);
    });
    pg.add('IF T=0 THEN GOTO @NOEXIT@',
           'LET R=T', 'LET M=M-1', 'LET N=0');
    if (trap > 0) {
      pg.add('IF R=8 THEN LET M=M-' + trap,
             'IF R=8 THEN LET N=4');
    }
    pg.add('IF M<0 THEN GOTO @LOSE@', 'GOTO @SHOW@');
    pg.label('LOCKED');
    pg.add('LET N=1', 'GOTO @SHOW@');
    pg.label('NOEXIT');
    pg.add('LET N=2', 'GOTO @SHOW@');
    pg.label('TAKE');
    pg.add('IF R=7 THEN GOTO @WIN@',
           'IF R=4 AND Y=0 THEN GOTO @GETKEY@',
           'LET N=5', 'GOTO @SHOW@');
    pg.label('GETKEY');
    pg.add('LET Y=1', 'LET N=3', 'GOTO @SHOW@');
    pg.label('WIN');
    pg.add('CLS',
      'PRINT AT 4,0;"GRATULALOK."',
      'PRINT AT 6,0;"MEGSZEREZTED:"',
      'PRINT AT 7,0;"' + treasure + '"',
      'PRINT AT 9,0;"MARADT LEPES: ";M');
    endWait(pg, 'W');
    pg.label('LOSE');
    pg.add('CLS',
      'PRINT AT 4,0;"ELFOGYTAK A LEPESEK."',
      'PRINT AT 6,0;"A KINCSED OTT MARADT."');
    endWait(pg, 'L');
    return finish('kaland', params, pg.build());
  }
  kaland.desc = 'Szöveges kaland: 8 helyszín, kulcs, zárt ajtó, kincs, lépéslimit. ' +
    'Paraméterek: title, theme (var/barlang/urhajo), treasure, difficulty (1-3)';

  /* ================================================================
     2. GRAFIKUS KALAND — rajzolt jelenetek
     5 helyszín egymás mellett: a hős 5/8-cal sétál, a képernyő
     szélén átlép a szomszéd jelenetbe. Tárgyak ($) felvétele
     rálépéssel; az 5. jelenet célajtaja (E) csak az összes tárgy
     után nyit = győzelem. HUD: tárgyak, helyszín, lépések.
     Paraméterek: title, theme ("var"/"erdo"/"urhajo"),
     items (1-8 gyűjtendő tárgy), hero (hős karaktere).
     ================================================================ */
  function rect(art, r, c, h, w, code) {
    for (var i = 0; i < h; i++) art.push([r + i, c, code, w]);
  }
  function text(art, r, c, s) { art.push([r, c, s]); }

  function grafikusScenes(theme) {
    var S = [];
    var i, art;
    if (theme === 'erdo') {
      var names = ['ERDOSZEL', 'TOLGYERDO', 'PATAKPART', 'TISZTAS', 'ODUS FA'];
      for (i = 0; i < 5; i++) {
        art = [];
        text(art, 4, 26, 'O');                    /* nap/hold */
        text(art, 5, 4 + i * 3, '* *');
        var trees = [2 + i, 12 - i, 20 + (i % 2) * 3];
        trees.forEach(function (c, k) {
          rect(art, 9 + k, c, 3, 5, 136);         /* lomb */
          rect(art, 12 + k, c + 2, 6 - k, 1, 128);/* törzs */
        });
        if (i === 2) { rect(art, 16, 0, 1, 32, 8); text(art, 15, 14, '= = ='); } /* patak */
        if (i === 3) { text(art, 14, 6, '*'); text(art, 15, 22, '*'); text(art, 13, 15, '+'); }
        if (i === 4) { rect(art, 7, 24, 4, 6, 136); rect(art, 11, 26, 7, 2, 128); } /* odús fa */
        S.push({ name: names[i], art: art });
      }
    } else if (theme === 'urhajo') {
      var names2 = ['ZSILIP', 'FOLYOSO', 'GEPHAZ', 'TAROLO', 'VEZERLO'];
      for (i = 0; i < 5; i++) {
        art = [];
        rect(art, 4, 0, 1, 32, 128);              /* mennyezet */
        rect(art, 5, 3 + i * 5, 1, 4, 136);       /* lámpa */
        text(art, 7, 24 - i * 2, 'O O');          /* ablak/csillag */
        rect(art, 10, 2 + i * 2, 8, 3, 136);      /* gép/láda */
        rect(art, 13, 14, 5, 6, 128);             /* konzol */
        text(art, 12, 15, '* * *');
        rect(art, 8, 0, 1, 10 + i * 3, 136);      /* cső */
        S.push({ name: names2[i], art: art });
      }
    } else { /* var */
      var names3 = ['VARUDVAR', 'VARFAL', 'TORONY ALJA', 'KERT', 'KINCSES KAPU'];
      for (i = 0; i < 5; i++) {
        art = [];
        text(art, 4, 27, 'O');
        text(art, 5, 3 + i * 4, '* *');
        rect(art, 8, 2 + i * 3, 10, 5, 128);      /* torony/fal */
        rect(art, 7, 1 + i * 3, 1, 7, 136);       /* bástya */
        text(art, 10, 4 + i * 3, 'O');            /* ablak */
        rect(art, 14, 16, 4, 8, 136);             /* fal/kertfal */
        if (i === 3) { text(art, 12, 20, '*'); text(art, 13, 24, '+'); }
        if (i === 4) { rect(art, 9, 24, 9, 6, 128); rect(art, 8, 23, 1, 8, 136); }
        S.push({ name: names3[i], art: art });
      }
    }
    return S;
  }
  /* tárgyhelyek: [jelenet, oszlop] — sorrendben kerülnek játékba */
  var GRAFIKUS_SPOTS = [[1, 8], [2, 20], [3, 6], [4, 24],
                        [5, 10], [1, 24], [3, 22], [5, 20]];

  function grafikus_kaland(p) {
    p = p || {};
    var theme = normTheme(p.theme, ['var', 'erdo', 'urhajo'], 'var');
    var items = clampInt(p.items, 1, 8, 4);
    var hero = cleanChar(p.hero, 'O');
    var scenes = grafikusScenes(theme);
    var defTitle = { var: 'A VAR KINCSE', erdo: 'AZ ERDO TITKA',
                     urhajo: 'AZ URHAJO KINCSE' }[theme];
    var title = cleanText(p.title, 30, defTitle);
    var params = { title: title, theme: theme, items: items, hero: hero };

    var pg = new Prog();
    pg.add('SLOW', 'DIM D(8)',
      'LET B$=CHR$ 136', 'LET W$=CHR$ 128', 'LET G$=CHR$ 8', 'CLS',
      'PRINT AT 0,0;"' + title + '"',
      'PRINT AT 2,0;"GYUJTS OSSZE ' + items + ' TARGYAT ($)"',
      'PRINT AT 3,0;"AZTAN MENJ A CELAJTOHOZ (E)"',
      'PRINT AT 4,0;"AZ 5. HELYSZINEN."',
      'PRINT AT 6,0;"5 BAL 8 JOBB"',
      'PRINT AT 7,0;"A SZELEN ATLEPSZ A"',
      'PRINT AT 8,0;"KOVETKEZO HELYSZINRE."',
      'PRINT AT 10,0;"TE VAGY: ' + hero + '"');
    titleWait(pg, 12);
    /* S=jelenet X=oszlop C=gyűjtött M=lépés N=üzenetkód D()=felvett */
    pg.label('INIT');
    pg.add('FOR I=1 TO 8', 'LET D(I)=0', 'NEXT I',
           'LET S=1', 'LET X=2', 'LET C=0', 'LET M=0', 'LET N=0');
    pg.label('DRAW');
    pg.add('CLS', 'GOSUB @HUD@');
    for (var s = 1; s <= 5; s++) {
      pg.add('IF S=' + s + ' THEN GOSUB @SCENE' + s + '@');
    }
    pg.add('FOR I=0 TO 31', 'PRINT AT 19,I;CHR$ 136', 'NEXT I',
           'GOSUB @ITEMS@',
           'IF S=5 THEN PRINT AT 17,29;CHR$ 128',
           'IF S=5 THEN PRINT AT 18,29;"E"',
           'PRINT AT 18,X;"' + hero + '"',
           'GOSUB @MSG@');
    pg.label('LOOP');
    pg.add('PAUSE 2', 'LET A$=INKEY$',
           'IF A$="5" THEN GOTO @LEFT@',
           'IF A$="8" THEN GOTO @RIGHT@',
           'GOTO @LOOP@');
    pg.label('LEFT');
    pg.add('PRINT AT 18,X;" "', 'LET X=X-1', 'LET M=M+1',
           'IF X<1 THEN GOTO @PREV@',
           'GOTO @STEP@');
    pg.label('RIGHT');
    pg.add('PRINT AT 18,X;" "', 'LET X=X+1', 'LET M=M+1',
           'IF X>30 THEN GOTO @NEXTSC@',
           'GOTO @STEP@');
    pg.label('PREV');
    pg.add('IF S=1 THEN LET X=1',
           'IF S=1 THEN GOTO @STEP@',
           'LET S=S-1', 'LET X=30', 'LET N=0', 'GOTO @DRAW@');
    pg.label('NEXTSC');
    pg.add('IF S=5 THEN LET X=30',
           'IF S=5 THEN GOTO @STEP@',
           'LET S=S+1', 'LET X=1', 'LET N=0', 'GOTO @DRAW@');
    pg.label('STEP');
    /* tárgyfelvétel rálépéssel */
    for (var k = 0; k < items; k++) {
      pg.add('IF S=' + GRAFIKUS_SPOTS[k][0] + ' AND X=' + GRAFIKUS_SPOTS[k][1] +
             ' AND D(' + (k + 1) + ')=0 THEN GOTO @GET' + (k + 1) + '@');
    }
    pg.add('IF S=5 AND X=29 THEN GOTO @DOOR@',
           'PRINT AT 18,X;"' + hero + '"',
           'GOTO @LOOP@');
    for (var g = 1; g <= items; g++) {
      pg.label('GET' + g);
      pg.add('LET D(' + g + ')=1', 'LET C=C+1', 'LET N=1',
             'PRINT AT 18,X;"' + hero + '"',
             'GOSUB @HUD@', 'GOSUB @MSG@', 'GOTO @LOOP@');
    }
    pg.label('DOOR');
    pg.add('IF C>=' + items + ' THEN GOTO @WIN@',
           'LET N=2', 'LET X=28',
           'PRINT AT 18,29;"E"',
           'PRINT AT 18,X;"' + hero + '"',
           'GOSUB @MSG@', 'GOTO @LOOP@');
    pg.label('WIN');
    pg.add('CLS',
      'PRINT AT 4,0;"GRATULALOK."',
      'PRINT AT 6,0;"MIND A ' + items + ' TARGY MEGVAN,"',
      'PRINT AT 7,0;"ES KIJUTOTTAL."',
      'PRINT AT 9,0;"LEPESEK: ";M');
    endWait(pg, 'W');
    /* ---- szubrutinok ---- */
    pg.label('HUD');
    pg.add('PRINT AT 0,0;"TARGY: ";C;"/' + items + '  HELYSZIN: ";S;"/5   "',
           'RETURN');
    pg.label('MSG');
    pg.add('PRINT AT 20,0;"                               "',
           'IF N=0 THEN PRINT AT 20,0;"5 BAL 8 JOBB"',
           'IF N=1 THEN PRINT AT 20,0;"TARGY MEGVAN. ";C;"/' + items + '"',
           'IF N=2 THEN PRINT AT 20,0;"ZARVA. HIANYZIK TARGY."',
           'RETURN');
    pg.label('ITEMS');
    for (var t = 0; t < items; t++) {
      pg.add('IF S=' + GRAFIKUS_SPOTS[t][0] + ' AND D(' + (t + 1) + ')=0' +
             ' THEN PRINT AT 18,' + GRAFIKUS_SPOTS[t][1] + ';"$"');
    }
    pg.add('RETURN');
    scenes.forEach(function (scene, idx) {
      pg.label('SCENE' + (idx + 1));
      pg.add('PRINT AT 2,0;"' + scene.name + '"');
      scene.art.forEach(function (a) {
        if (typeof a[2] === 'string') {
          pg.add('PRINT AT ' + a[0] + ',' + a[1] + ';"' + a[2] + '"');
        } else {
          var expr = [];
          var bv = { 136: 'B$', 128: 'W$', 8: 'G$' }[a[2]];
          for (var n = 0; n < a[3]; n++) expr.push(bv);
          pg.add('PRINT AT ' + a[0] + ',' + a[1] + ';' + expr.join(';') + ';');
        }
      });
      pg.add('RETURN');
    });
    return finish('grafikus_kaland', params, pg.build());
  }
  grafikus_kaland.desc = 'Grafikus kaland: 5 rajzolt jelenet, tárgygyűjtés, célajtó. ' +
    'Paraméterek: title, theme (var/erdo/urhajo), items (1-8), hero (karakter)';

  /* ================================================================
     3. PLATFORM — platformjáték
     5/8 mozgás (irányt is állít), 7 ugrás a nézési irányba
     gravitációval; levegőben 5/8 irányt vált. Csillagok pontért,
     zászló (F) a legfelső platformon = győzelem, gödörbe esés
     életvesztés (3 élet), utána vereség.
     Paraméterek: title, difficulty (1-3: platformhossz/csillagszám),
     speed (1 lassú - 5 gyors), hero/star (karakter), layout (1-3).
     ================================================================ */
  var PLATFORM_LAYOUTS = [
    { /* 1: lépcsős cikkcakk */
      plats: [[20, 0, 10], [20, 14, 22], [16, 6, 12], [12, 14, 20],
              [8, 6, 12], [5, 16, 24]],
      start: [2, 19], flag: [23, 4],
      stars: [[19, 5], [15, 9], [17, 12], [19, 18], [11, 17],
              [7, 9], [13, 13], [4, 19], [9, 13]]
    },
    { /* 2: tornyok */
      plats: [[20, 0, 8], [20, 12, 20], [20, 24, 31], [16, 10, 15],
              [12, 4, 9], [12, 18, 23], [8, 11, 16], [5, 20, 28]],
      start: [2, 19], flag: [27, 4],
      stars: [[19, 5], [15, 12], [11, 6], [11, 20], [7, 13],
              [4, 23], [19, 16], [19, 27], [9, 18]]
    },
    { /* 3: hosszú ugrások */
      plats: [[20, 0, 7], [20, 16, 23], [17, 9, 13], [13, 16, 21],
              [13, 2, 6], [10, 7, 12], [6, 13, 18]],
      start: [2, 19], flag: [17, 5],
      stars: [[19, 4], [16, 11], [12, 18], [12, 4], [9, 9],
              [5, 15], [19, 19], [14, 14], [7, 12]]
    }
  ];

  function platform(p) {
    p = p || {};
    var difficulty = normDifficulty(p.difficulty, 2);
    var speed = clampInt(p.speed, 1, 5, 3);
    var layoutNo = clampInt(p.layout, 1, 3, 1);
    var hero = cleanChar(p.hero, 'O');
    var star = cleanChar(p.star, '*');
    var title = cleanText(p.title, 30, 'PLATFORM KALAND');
    var lay = PLATFORM_LAYOUTS[layoutNo - 1];
    var starCount = [5, 7, 9][difficulty - 1];
    var pause = 6 - speed;
    /* difficulty: 1 = hosszabb platformok (kisebb rések),
       3 = rövidebb platformok (nagyobb rések) */
    var plats = lay.plats.map(function (pl) {
      var r = pl[0], a = pl[1], b = pl[2];
      if (difficulty === 1) { a = Math.max(0, a - 1); b = Math.min(31, b + 1); }
      if (difficulty === 3 && b - a >= 4) { a += 1; b -= 1; }
      return [r, a, b];
    });
    var stars = lay.stars.slice(0, starCount);
    var params = { title: title, difficulty: difficulty, speed: speed,
                   hero: hero, star: star, layout: layoutNo,
                   starCount: starCount };
    /* leszálláskor a legfelső keresztezett platform számít */
    var platsByRow = plats.slice().sort(function (a, b) { return a[0] - b[0]; });
    var platRows = [];
    plats.forEach(function (pl) {
      if (platRows.indexOf(pl[0]) < 0) platRows.push(pl[0]);
    });

    var pg = new Prog();
    pg.add('SLOW', 'DIM E(' + starCount + ')',
      'LET B$=CHR$ 136', 'LET W$=CHR$ 128', 'CLS',
      'PRINT AT 0,0;"' + title + '"',
      'PRINT AT 2,0;"JUSS EL A ZASZLOHOZ (F)"',
      'PRINT AT 3,0;"GYUJTS CSILLAGOT (' + star + '): ' + starCount + ' DB"',
      'PRINT AT 5,0;"5 BAL 8 JOBB 7 UGRAS"',
      'PRINT AT 6,0;"UGRAS ARRA, AMERRE NEZEL."',
      'PRINT AT 7,0;"LEVEGOBEN 5/8 IRANYT VALT."',
      'PRINT AT 9,0;"TE VAGY: ' + hero + '  ELET: 3"',
      'PRINT AT 10,0;"A GODOR ELETET VESZ EL."');
    titleWait(pg, 12);
    /* X,Y=hős V=függőleges sebesség F=irány G=talajon áll
       P=pont L=élet S=gyűjtött csillag O,Q=előző pozíció
       A platform-/csillagellenőrzés beégetett IF-lánc (nincs
       tömbös FOR a fő ciklusban: az túl lassú ZX81 BASIC-ben). */
    pg.label('INIT');
    pg.add('LET P=0', 'LET L=3', 'LET S=0');
    for (var i = 1; i <= starCount; i++) pg.add('LET E(' + i + ')=0');
    pg.label('RESPAWN');
    pg.add('LET X=' + lay.start[0], 'LET Y=' + lay.start[1],
           'LET V=0', 'LET F=1', 'LET G=1',
           'CLS', 'GOSUB @DRAWALL@', 'GOSUB @HUD@',
           'PRINT AT Y,X;"' + hero + '"');
    pg.label('LOOP');
    pg.add('PAUSE ' + pause, 'LET A$=INKEY$',
           'LET O=Y', 'LET Q=X',
           'IF A$="5" THEN LET F=-1',
           'IF A$="8" THEN LET F=1',
           'IF G=1 AND A$="5" THEN LET X=X-1',
           'IF G=1 AND A$="8" THEN LET X=X+1',
           'IF G=0 THEN LET X=X+F',
           'IF X<0 THEN LET X=0',
           'IF X>31 THEN LET X=31',
           'IF G=1 AND A$="7" THEN GOTO @JUMP@',
           'IF G=1 THEN GOTO @GROUND@',
           'LET V=V+1',
           'IF V>2 THEN LET V=2',
           'GOTO @MOVE@');
    pg.label('JUMP');
    pg.add('LET V=-3', 'LET G=0', 'GOTO @MOVE@');
    pg.label('GROUND');
    /* van-e platform a hős alatt? ha nincs, esni kezd */
    pg.add('LET G=0');
    plats.forEach(function (pl) {
      pg.add('IF Y+1=' + pl[0] + ' AND X>=' + pl[1] + ' AND X<=' + pl[2] +
             ' THEN LET G=1');
    });
    pg.add('IF G=1 THEN GOTO @DRAW@', 'LET V=1');
    pg.label('MOVE');
    pg.add('LET Y=Y+V',
           'IF V<0 THEN GOTO @DRAW@');
    /* leszállás: esés közben platformfelületet keresztez-e */
    platsByRow.forEach(function (pl, idx) {
      pg.add('IF X>=' + pl[1] + ' AND X<=' + pl[2] +
             ' AND O+1<=' + pl[0] + ' AND Y+1>=' + pl[0] +
             ' THEN GOTO @LAND' + idx + '@');
    });
    pg.add('GOTO @DRAW@');
    platsByRow.forEach(function (pl, idx) {
      pg.label('LAND' + idx);
      pg.add('LET Y=' + (pl[0] - 1), 'LET G=1', 'LET V=0', 'GOTO @DRAW@');
    });
    pg.label('DRAW');
    pg.add('IF Y>20 THEN GOTO @FALL@',
           'PRINT AT O,Q;" "');
    /* régi cella visszaállítása csak ha platformsorban volt */
    pg.add('IF ' + platRows.map(function (r) { return 'O=' + r; }).join(' OR ') +
           ' THEN GOSUB @REPAIR@');
    pg.add('PRINT AT Y,X;"' + hero + '"');
    stars.forEach(function (st, idx) {
      pg.add('IF Y=' + st[0] + ' AND X=' + st[1] + ' THEN GOTO @STAR' + idx + '@');
    });
    pg.label('AFTERSTAR');
    pg.add('IF X=' + lay.flag[0] + ' AND Y=' + lay.flag[1] + ' THEN GOTO @WIN@',
           'GOTO @LOOP@');
    stars.forEach(function (st, idx) {
      pg.label('STAR' + idx);
      pg.add('IF E(' + (idx + 1) + ')=1 THEN GOTO @AFTERSTAR@',
             'LET E(' + (idx + 1) + ')=1', 'LET S=S+1', 'LET P=P+10',
             'GOSUB @HUD@', 'GOTO @AFTERSTAR@');
    });
    pg.label('FALL');
    pg.add('LET L=L-1',
           'IF L<=0 THEN GOTO @LOSE@',
           'CLS',
           'PRINT AT 8,0;"LEESTEL. ELET: ";L',
           'PAUSE 60',
           'GOTO @RESPAWN@');
    pg.label('WIN');
    pg.add('LET P=P+L*20', 'CLS',
      'PRINT AT 4,0;"GRATULALOK."',
      'PRINT AT 6,0;"ELERTED A ZASZLOT."',
      'PRINT AT 8,0;"CSILLAG: ";S;"/' + starCount + '"',
      'PRINT AT 9,0;"PONT: ";P');
    endWait(pg, 'W');
    pg.label('LOSE');
    pg.add('CLS',
      'PRINT AT 4,0;"ELFOGYOTT AZ ELETED."',
      'PRINT AT 6,0;"CSILLAG: ";S;"/' + starCount + '"',
      'PRINT AT 7,0;"PONT: ";P');
    endWait(pg, 'L');
    /* ---- szubrutinok ---- */
    pg.label('HUD');
    pg.add('PRINT AT 0,0;"PONT: ";P;" ELET: ";L;" CSILLAG: ";S;"/' + starCount + ' "',
           'PRINT AT 1,0;"5/8 MOZGAS 7 UGRAS F=CEL"',
           'RETURN');
    pg.label('DRAWALL');
    plats.forEach(function (pl) {
      var expr = [];
      for (var n = pl[1]; n <= pl[2]; n++) expr.push('B$');
      pg.add('PRINT AT ' + pl[0] + ',' + pl[1] + ';' + expr.join(';') + ';');
    });
    stars.forEach(function (st, idx) {
      pg.add('IF E(' + (idx + 1) + ')=0 THEN PRINT AT ' + st[0] + ',' + st[1] +
             ';"' + star + '"');
    });
    pg.add('PRINT AT ' + (lay.flag[1] - 1) + ',' + lay.flag[0] + ';"F"',
           'PRINT AT ' + lay.flag[1] + ',' + lay.flag[0] + ';W$',
           'RETURN');
    pg.label('REPAIR');
    plats.forEach(function (pl) {
      pg.add('IF O=' + pl[0] + ' AND Q>=' + pl[1] + ' AND Q<=' + pl[2] +
             ' THEN PRINT AT O,Q;B$');
    });
    pg.add('RETURN');
    return finish('platform', params, pg.build());
  }
  platform.desc = 'Platformjáték: ugrás gravitációval, csillagok, zászló, 3 élet. ' +
    'Paraméterek: title, difficulty (1-3), speed (1-5), hero, star, layout (1-3)';

  var api = { kaland: kaland, grafikus_kaland: grafikus_kaland, platform: platform };
  return api;
})(basicToP);


var VAZAK_AKCIO = (function (basicToP) {
/* ================================================================
   RETROHUB v9 — ZX81 játékvázak, 3. csoport: AKCIÓ
   Pac-Man, Galaga és Donkey Kong stílusú, paraméterezhető
   ZX81 BASIC játékvázak. A fordítást a zx81gen.js basicToP
   végzi; ez a modul csak a BASIC forrást állítja össze.

   Használat Node-ban:
     const vazak = require('./vazak-akcio.js');
     const r = vazak.pacman({ layout: 2, difficulty: 4 });
     // r: { bytes, size, lines, kind, template, params, source }

   Közös szabályok minden vázban: címképernyő + NYOMJ EGY
   GOMBOT, HUD, győzelem/vereség képernyő, gombnyomásra
   újraindítás. Mozgás az INKEY$ kurzorbillentyűkkel
   (5 bal, 6 le, 7 fel, 8 jobb). Ütközésvizsgálat mindenhol
   változókból/sztringekből történik, PEEK nélkül.
   ================================================================ */
'use strict';


/* ---------------- közös segédek ---------------- */

function clampInt(v, def, min, max) {
  var n = parseInt(v, 10);
  if (isNaN(n)) n = def;
  return Math.max(min, Math.min(max, n));
}

function cleanTitle(v, def) {
  var t = String(v == null ? '' : v)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9 .\-]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 30);
  return t || def;
}

var CHAR_OK = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.*+<>=$?:;,-/()';
function cleanChar(v, def) {
  var s = String(v == null ? '' : v).toUpperCase();
  return (s.length && CHAR_OK.indexOf(s[0]) >= 0) ? s[0] : def;
}

/* BASIC sorépítő címkékkel: add('LOOP', 'PAUSE 2'), a
   {LOOP} hivatkozások sorszámra cserélődnek. Soronként egy
   utasítás, 10-esével számozva. */
function Prog() { this.items = []; }
Prog.prototype.add = function (a, b) {
  if (b === undefined) this.items.push({ s: a });
  else this.items.push({ label: a, s: b });
  return this;
};
Prog.prototype.build = function () {
  var nums = {}, n = 10;
  this.items.forEach(function (it) {
    it.n = n;
    if (it.label) nums[it.label] = n;
    n += 10;
  });
  return this.items.map(function (it) {
    var s = it.s.replace(/\{([A-Z0-9]+)\}/g, function (m, k) {
      if (!(k in nums)) throw new Error('Ismeretlen címke: ' + k);
      return nums[k];
    });
    return it.n + ' ' + s;
  }).join('\n');
};

function titleScreen(P, title, lines) {
  P.add('SLOW');
  P.add('CLS');
  var col = Math.max(0, Math.floor((32 - title.length) / 2));
  P.add('PRINT AT 2,' + col + ';"' + title + '"');
  lines.forEach(function (ln, i) {
    var c = Math.max(0, Math.floor((32 - ln.length) / 2));
    P.add('PRINT AT ' + (5 + i * 2) + ',' + c + ';"' + ln + '"');
  });
  /* A szóköz ZX81-en a BREAK billentyű: BASIC programból
     kilép, ezért figyelmeztetni kell rá. */
  P.add('PRINT AT 14,5;"(SZOKOZ GOMB = BREAK)"');
  P.add('PRINT AT 16,7;"NYOMJ EGY GOMBOT"');
  P.add('GOSUB {WAITKEY}');
}

/* Gombnyomásra várás: előbb elengedés, aztán lenyomás,
   végül újra elengedés, hogy a tartott gomb ne vigyen
   mozgást a játékba. */
function waitKeySub(P) {
  P.add('WAITKEY', 'IF INKEY$<>"" THEN GOTO {WAITKEY}');
  P.add('WK2', 'IF INKEY$="" THEN GOTO {WK2}');
  P.add('WK3', 'IF INKEY$<>"" THEN GOTO {WK3}');
  P.add('RETURN');
}

function endScreens(P, winText, loseText) {
  P.add('WIN', 'CLS');
  P.add('PRINT AT 8,4;"' + winText + ' PONT: ";SC');
  P.add('PRINT AT 11,4;"UJ JATEK: GOMB"');
  P.add('GOSUB {WAITKEY}');
  P.add('GOTO {INIT}');
  P.add('LOSE', 'CLS');
  P.add('PRINT AT 8,4;"' + loseText + ' PONT: ";SC');
  P.add('PRINT AT 11,4;"UJ JATEK: GOMB"');
  P.add('GOSUB {WAITKEY}');
  P.add('GOTO {INIT}');
}

function finish(name, params, P) {
  var src = P.build();
  var r = basicToP(src);
  r.template = name;
  r.params = params;
  r.source = src;
  return r;
}

/* ================================================================
   1. PACMAN — labirintus, pontgyűjtés, üldöző szellem
   Paraméterek:
     title       cím (alap: PONTGYUJTO)
     layout      pályaváltozat 1-3 (alap: 1)
     ghostSpeed  szellem sebessége 1-5, alias: difficulty (alap: 3)
     player      játékos karakter (alap: C)
     ghost       szellem karakter (alap: M)
     dot         pont karakter (alap: .)
   A pálya 17x32-es sztringben él (M$), a fal CHR$ 136
   szürke blokk. A cella vizsgálata M$(I TO I) szeleteléssel
   történik. A szellem mohó Manhattan-üldözést használ
   véletlen zajjal, így nem ragad be végleg egy fal mögé,
   de néha kerülőutat tesz. A játékos iránya megmarad,
   amíg falba nem ütközik.
   ================================================================ */

var PAC_LAYOUTS = [
  /* 1: blokksorok folyosókkal */
  [
    '################################',
    '#..............G...............#',
    '#.####.#####.######.#####.####.#',
    '#..............................#',
    '#.#####.#####.#######.####.###.#',
    '#....##..........##..........#.#',
    '#.####.######.#####.#####.####.#',
    '#..............................#',
    '#.######.####.#####.####.#####.#',
    '#..........##......##........#.#',
    '#.#####.#####.#####.#####.####.#',
    '#..............................#',
    '#.#####.#####.#######.####.###.#',
    '#..##..........##..........##..#',
    '#.####.######.#####.#####.####.#',
    '#..............P...............#',
    '################################'
  ],
  /* 2: függőleges falak kamrákkal */
  [
    '################################',
    '#....#......#......#......#....#',
    '#....#......#.G....#......#....#',
    '#....#......#......#......#....#',
    '#..............................#',
    '#......#......#......#......#..#',
    '#......#......#......#......#..#',
    '#......#......#......#......#..#',
    '#..............................#',
    '#....#......#......#......#....#',
    '#....#......#......#......#....#',
    '#....#......#......#......#....#',
    '#..............................#',
    '#......#......#......#......#..#',
    '#......#......#......#......#..#',
    '#..............P...............#',
    '################################'
  ],
  /* 3: oszlopos, nyitott pálya */
  [
    '################################',
    '#..............G...............#',
    '#..##....##....##....##....##..#',
    '#..##....##....##....##....##..#',
    '#..............................#',
    '#.....##....##....##....##.....#',
    '#.....##....##....##....##.....#',
    '#..............................#',
    '#..##....##....##....##....##..#',
    '#..##....##....##....##....##..#',
    '#..............................#',
    '#.....##....##....##....##.....#',
    '#.....##....##....##....##.....#',
    '#..............................#',
    '#..##....##....##....##....##..#',
    '#..............P...............#',
    '################################'
  ]
];

/* Pálya ellenőrzése: méret, egy P és egy G, minden pont
   elérhető a játékos startjából (BFS). */
function checkPacLayout(rows) {
  var H = rows.length, W = 32, P = null, G = null, dots = 0;
  rows.forEach(function (row, y) {
    if (row.length !== W) throw new Error('Pacman pályasor hossza nem 32: ' + row);
    for (var x = 0; x < W; x++) {
      var c = row[x];
      if (c === 'P') { if (P) throw new Error('Több P a pályán'); P = [x, y]; }
      if (c === 'G') { if (G) throw new Error('Több G a pályán'); G = [x, y]; }
      if (c === '.') dots++;
    }
  });
  if (!P || !G) throw new Error('Hiányzik a P vagy G start a pályáról');
  var seen = {}, q = [P];
  seen[P[1] * W + P[0]] = true;
  while (q.length) {
    var cur = q.shift();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var nx = cur[0] + d[0], ny = cur[1] + d[1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
      if (rows[ny][nx] === '#' || seen[ny * W + nx]) return;
      seen[ny * W + nx] = true;
      q.push([nx, ny]);
    });
  }
  var lost = 0;
  rows.forEach(function (row, y) {
    for (var x = 0; x < W; x++) {
      if (row[x] === '.' && !seen[y * W + x]) lost++;
    }
  });
  if (lost) throw new Error('Pacman pályán ' + lost + ' pont elérhetetlen');
  return { player: P, ghost: G, dots: dots };
}

/* Egy pályasor szegmensei: falfutam a T$ falsztring
   szelete, a többi literál (P/G helyén szóköz, pont a
   paraméter szerint). Szegmensenként külön LET kell:
   egyetlen hosszú összefűzés köztes sztringjei ZX81-en
   elfogyasztják a memóriát (4-es hiba). */
function pacRowSegs(row, dot) {
  var segs = [], i = 0;
  while (i < row.length) {
    if (row[i] === '#') {
      var j = i;
      while (j < row.length && row[j] === '#') j++;
      segs.push('T$(1 TO ' + (j - i) + ')');
      i = j;
    } else {
      var lit = '';
      while (i < row.length && row[i] !== '#') {
        var c = row[i];
        lit += (c === '.') ? dot : ' ';
        i++;
      }
      segs.push('"' + lit + '"');
    }
  }
  return segs;
}

function pacman(p) {
  p = p || {};
  var title = cleanTitle(p.title, 'PONTGYUJTO');
  var layout = clampInt(p.layout, 1, 1, 3);
  var speed = clampInt(p.ghostSpeed != null ? p.ghostSpeed : p.difficulty, 3, 1, 5);
  var dot = cleanChar(p.dot, '.');
  var player = cleanChar(p.player, 'C');
  var ghost = cleanChar(p.ghost, 'M');
  if (player === dot) player = 'C';
  if (ghost === dot || ghost === player) ghost = (player === 'M') ? 'G' : 'M';
  var rows = PAC_LAYOUTS[layout - 1];
  var info = checkPacLayout(rows);
  var px = info.player[0], py = info.player[1] + 2;
  var gx = info.ghost[0], gy = info.ghost[1] + 2;
  var ghostEvery = 6 - speed; /* szellemlépés ennyi körönként */

  var P = new Prog();
  titleScreen(P, title, [
    'GYUJTS OSSZE MINDEN PONTOT',
    'KERULD EL A SZELLEMET',
    player + ' = TE   ' + ghost + ' = SZELLEM   ' + dot + ' = PONT',
    '5 BAL 6 LE 7 FEL 8 JOBB'
  ]);
  P.add('INIT', 'LET SC=0');
  P.add('LET LV=3');
  P.add('DIM A(4)');
  P.add('DIM B(4)');
  P.add('LET A(1)=-1'); P.add('LET B(1)=0');
  P.add('LET A(2)=1');  P.add('LET B(2)=0');
  P.add('LET A(3)=0');  P.add('LET B(3)=-1');
  P.add('LET A(4)=0');  P.add('LET B(4)=1');
  P.add('GOSUB {BUILD}');
  P.add('GOSUB {RESETPOS}');
  P.add('PRINT AT 1,0;"5 BAL 6 LE 7 FEL 8 JOBB"');
  P.add('PRINT AT 20,0;"GYUJTS OSSZE MINDEN PONTOT"');
  P.add('GOSUB {HUD}');
  /* fő ciklus */
  P.add('LOOP', 'PAUSE 2');
  P.add('LET K$=INKEY$');
  P.add('IF K$="5" THEN LET WX=-1');
  P.add('IF K$="5" THEN LET WY=0');
  P.add('IF K$="8" THEN LET WX=1');
  P.add('IF K$="8" THEN LET WY=0');
  P.add('IF K$="7" THEN LET WX=0');
  P.add('IF K$="7" THEN LET WY=-1');
  P.add('IF K$="6" THEN LET WX=0');
  P.add('IF K$="6" THEN LET WY=1');
  P.add('LET UX=WX');
  P.add('LET UY=WY');
  P.add('GOSUB {TRYMOVE}');
  P.add('IF MV=1 THEN GOTO {MOVED}');
  P.add('LET UX=DX');
  P.add('LET UY=DY');
  P.add('GOSUB {TRYMOVE}');
  P.add('MOVED', 'IF PX=GX AND PY=GY THEN GOTO {CAUGHT}');
  P.add('IF RM=0 THEN GOTO {WIN}');
  P.add('LET TC=TC+1');
  P.add('IF TC<' + ghostEvery + ' THEN GOTO {LOOP}');
  P.add('LET TC=0');
  P.add('GOSUB {GHOSTMOVE}');
  P.add('IF PX=GX AND PY=GY THEN GOTO {CAUGHT}');
  P.add('GOTO {LOOP}');
  /* elkapás */
  P.add('CAUGHT', 'LET LV=LV-1');
  P.add('GOSUB {HUD}');
  P.add('IF LV<=0 THEN GOTO {LOSE}');
  P.add('PRINT AT 20,0;"ELKAPTAK. MARADT ELET: ";LV;"   "');
  P.add('PAUSE 60');
  P.add('PRINT AT PY,PX;" "');
  P.add('LET J=(GY-2)*32+GX+1');
  P.add('PRINT AT GY,GX;M$(J TO J)');
  P.add('GOSUB {RESETPOS}');
  P.add('PRINT AT 20,0;"KERULD EL A SZELLEMET     "');
  P.add('GOTO {LOOP}');
  endScreens(P, 'GYOZELEM.', 'VEGE.');
  /* alprogramok */
  P.add('RESETPOS', 'LET PX=' + px);
  P.add('LET PY=' + py);
  P.add('LET GX=' + gx);
  P.add('LET GY=' + gy);
  P.add('LET DX=1');
  P.add('LET DY=0');
  P.add('LET WX=1');
  P.add('LET WY=0');
  P.add('LET TC=0');
  P.add('PRINT AT PY,PX;"' + player + '"');
  P.add('PRINT AT GY,GX;"' + ghost + '"');
  P.add('RETURN');
  P.add('TRYMOVE', 'LET MV=0');
  P.add('LET NX=PX+UX');
  P.add('LET NY=PY+UY');
  P.add('LET I=(NY-2)*32+NX+1');
  P.add('IF M$(I TO I)=W$ THEN RETURN');
  P.add('PRINT AT PY,PX;" "');
  P.add('LET PX=NX');
  P.add('LET PY=NY');
  P.add('LET DX=UX');
  P.add('LET DY=UY');
  P.add('IF M$(I TO I)="' + dot + '" THEN GOSUB {EAT}');
  P.add('PRINT AT PY,PX;"' + player + '"');
  P.add('LET MV=1');
  P.add('RETURN');
  P.add('EAT', 'LET M$(I TO I)=" "');
  P.add('LET SC=SC+10');
  P.add('LET RM=RM-1');
  P.add('GOSUB {HUD}');
  P.add('RETURN');
  P.add('GHOSTMOVE', 'LET BD=999');
  P.add('FOR I=1 TO 4');
  P.add('LET NX=GX+A(I)');
  P.add('LET NY=GY+B(I)');
  P.add('LET J=(NY-2)*32+NX+1');
  P.add('IF M$(J TO J)=W$ THEN GOTO {GNEXT}');
  P.add('LET D=ABS (PX-NX)+ABS (PY-NY)+2*RND');
  P.add('IF D<BD THEN LET BX=NX');
  P.add('IF D<BD THEN LET BY=NY');
  P.add('IF D<BD THEN LET BD=D');
  P.add('GNEXT', 'NEXT I');
  P.add('IF BD=999 THEN RETURN');
  P.add('LET J=(GY-2)*32+GX+1');
  P.add('PRINT AT GY,GX;M$(J TO J)');
  P.add('LET GX=BX');
  P.add('LET GY=BY');
  P.add('PRINT AT GY,GX;"' + ghost + '"');
  P.add('RETURN');
  P.add('BUILD', 'LET W$=CHR$ 136');
  P.add('LET T$=W$');
  P.add('FOR I=1 TO 5');
  P.add('LET T$=T$+T$');
  P.add('NEXT I');
  P.add('LET M$=""');
  rows.forEach(function (row) {
    var segs = pacRowSegs(row, dot);
    for (var i = 0; i < segs.length; i += 3) {
      P.add('LET M$=M$+' + segs.slice(i, i + 3).join('+'));
    }
  });
  P.add('LET RM=' + info.dots);
  P.add('CLS');
  P.add('FOR R=0 TO 16');
  P.add('PRINT AT R+2,0;M$((R*32+1) TO (R*32+32))');
  P.add('NEXT R');
  P.add('RETURN');
  P.add('HUD', 'PRINT AT 0,0;"PONT ";SC;" ELET ";LV;" HATRA ";RM;"   "');
  P.add('RETURN');
  waitKeySub(P);

  return finish('pacman', {
    title: title, layout: layout, ghostSpeed: speed,
    player: player, ghost: ghost, dot: dot, dots: info.dots
  }, P);
}
pacman.desc = 'Pac-Man stílusú pontgyűjtés üldöző szellemmel, 3 pálya';

/* ================================================================
   2. GALAGA — lövöldözős idegen alakzattal
   Paraméterek:
     title       cím (alap: IDEGEN TAMADAS)
     rows        alakzat sorai 2-5 (alap: 3)
     cols        alakzat oszlopai 4-10 (alap: 6)
     speed       alakzat sebessége 1-5, alias: difficulty (alap: 3)
     player      játékos karakter (alap: A)
     alien       idegen karakter (alap: W)
   Az alakzat oldalra mozog, szélén irányt vált és egy
   sorral lejjebb jön; ha leér, vereség. Egy lövedék van
   egyszerre (7 vagy 0 gomb; a szóköz ZX81 BASIC-ben
   BREAK, kilépne a programból), az idegenek bombáznak.
   Három hullám teljesítése győzelem, hullámonként gyorsul.
   Találat az idegen oszlopában vagy mellette érvényes.
   ================================================================ */

function galaga(p) {
  p = p || {};
  var title = cleanTitle(p.title, 'IDEGEN TAMADAS');
  var rows = clampInt(p.rows, 3, 2, 5);
  var cols = clampInt(p.cols, 6, 4, 10);
  var speed = clampInt(p.speed != null ? p.speed : p.difficulty, 3, 1, 5);
  var player = cleanChar(p.player, 'A');
  var alien = cleanChar(p.alien, 'W');
  if (alien === player) alien = (player === 'W') ? 'M' : 'W';
  var oxMax = 30 - 3 * (cols - 1);
  var oxStart = Math.max(1, Math.floor((32 - 3 * (cols - 1) - 1) / 2));
  var formEvery = 8 - speed; /* alakzatlépés ennyi körönként */
  var waves = 3;

  var P = new Prog();
  titleScreen(P, title, [
    'LODD LE AZ IDEGENEKET',
    'NE ENGEDD LEERNI OKET',
    player + ' = TE   ' + alien + ' = IDEGEN',
    '5 BAL 8 JOBB 7 LOVES'
  ]);
  P.add('INIT', 'LET SC=0');
  P.add('LET LV=3');
  P.add('LET WV=1');
  P.add('LET AS=' + formEvery);
  P.add('WAVE', 'CLS');
  P.add('DIM A(' + rows + ',' + cols + ')');
  P.add('FOR I=1 TO ' + rows);
  P.add('FOR J=1 TO ' + cols);
  P.add('LET A(I,J)=1');
  P.add('NEXT J');
  P.add('NEXT I');
  P.add('LET RM=' + (rows * cols));
  P.add('LET OX=' + oxStart);
  P.add('LET OY=2');
  P.add('LET AD=1');
  P.add('LET PX=15');
  P.add('LET OP=15');
  P.add('LET BA=0');
  P.add('LET BX=0');
  P.add('LET BY=1');
  P.add('LET MA=0');
  P.add('LET TC=0');
  P.add('LET MT=0');
  P.add('LET BC=0');
  P.add('GOSUB {HUD}');
  P.add('PRINT AT 1,0;"HULLAM ";WV;" - KESZULJ"');
  P.add('LET F$="' + alien + '"');
  P.add('GOSUB {DRAWF}');
  P.add('PRINT AT 20,PX;"' + player + '"');
  P.add('PAUSE 40');
  P.add('PRINT AT 1,0;"                    "');
  /* fő ciklus */
  P.add('LOOP', 'PAUSE 2');
  P.add('LET K$=INKEY$');
  P.add('IF K$="5" THEN LET PX=PX-1');
  P.add('IF K$="8" THEN LET PX=PX+1');
  P.add('IF PX<1 THEN LET PX=1');
  P.add('IF PX>30 THEN LET PX=30');
  /* Lövés 7 vagy 0: a szóköz ZX81 BASIC-ben BREAK, kilépne. */
  P.add('IF K$="7" AND BA=0 THEN GOSUB {FIRE}');
  P.add('IF K$="0" AND BA=0 THEN GOSUB {FIRE}');
  P.add('GOSUB {BULLET}');
  P.add('IF RM=0 THEN GOTO {WAVEDONE}');
  P.add('LET TC=TC+1');
  P.add('IF TC<AS THEN GOTO {BOMBSTEP}');
  P.add('LET TC=0');
  P.add('GOSUB {MOVEF}');
  P.add('IF LF=1 THEN GOTO {LOSE}');
  P.add('BOMBSTEP', 'GOSUB {BOMB}');
  P.add('IF HF=1 THEN GOTO {HITPLAYER}');
  P.add('PRINT AT 20,OP;" "');
  P.add('PRINT AT 20,PX;"' + player + '"');
  P.add('LET OP=PX');
  P.add('GOTO {LOOP}');
  /* hullám kész / találat érte a játékost */
  P.add('WAVEDONE', 'IF WV>=' + waves + ' THEN GOTO {WIN}');
  P.add('LET WV=WV+1');
  P.add('LET AS=AS-1');
  P.add('IF AS<2 THEN LET AS=2');
  P.add('PRINT AT 21,0;"HULLAM TELJESITVE. PONT: ";SC;"  "');
  P.add('PAUSE 60');
  P.add('GOTO {WAVE}');
  P.add('HITPLAYER', 'LET LV=LV-1');
  P.add('GOSUB {HUD}');
  P.add('IF LV<=0 THEN GOTO {LOSE}');
  P.add('PRINT AT 21,0;"TALALAT. MARADT ELET: ";LV;"   "');
  P.add('PAUSE 60');
  P.add('PRINT AT BY,BX;" "');
  P.add('LET BA=0');
  P.add('LET PX=15');
  P.add('PRINT AT 21,0;"                              "');
  P.add('GOTO {LOOP}');
  endScreens(P, 'GYOZELEM.', 'VEGE.');
  /* alprogramok */
  P.add('FIRE', 'LET BA=1');
  P.add('LET BX=PX');
  P.add('LET BY=19');
  P.add('PRINT AT BY,BX;":"');
  P.add('RETURN');
  /* Lövedék: 2 sort lép körönként, találat az idegen
     oszlopában vagy közvetlenül mellette is érvényes. */
  P.add('BULLET', 'FOR Q=1 TO 2');
  P.add('IF BA=1 THEN GOSUB {BSTEP}');
  P.add('NEXT Q');
  P.add('RETURN');
  P.add('BSTEP', 'PRINT AT BY,BX;" "');
  P.add('LET BY=BY-1');
  P.add('IF BY<1 THEN LET BA=0');
  P.add('IF BY<1 THEN RETURN');
  P.add('LET TX=BX');
  P.add('GOSUB {HCHECK}');
  P.add('IF KH=0 THEN LET TX=BX-1');
  P.add('IF KH=0 THEN GOSUB {HCHECK}');
  P.add('IF KH=0 THEN GOTO {BDRAW}');
  P.add('LET A(RW,CW)=0');
  P.add('LET RM=RM-1');
  P.add('LET SC=SC+10');
  P.add('LET BA=0');
  P.add('PRINT AT BY,OX+3*(CW-1);" "');
  P.add('GOSUB {HUD}');
  P.add('RETURN');
  P.add('BDRAW', 'PRINT AT BY,BX;":"');
  P.add('RETURN');
  P.add('HCHECK', 'LET KH=0');
  P.add('IF BY<OY THEN RETURN');
  P.add('LET RW=INT ((BY-OY)/2)+1');
  P.add('IF RW>' + rows + ' THEN RETURN');
  P.add('IF BY<>OY+2*(RW-1) THEN RETURN');
  P.add('IF TX<OX THEN RETURN');
  P.add('LET CW=INT ((TX-OX)/3)+1');
  P.add('IF CW>' + cols + ' THEN RETURN');
  P.add('IF TX<>OX+3*(CW-1) THEN RETURN');
  P.add('IF A(RW,CW)=1 THEN LET KH=1');
  P.add('RETURN');
  P.add('MOVEF', 'LET LF=0');
  P.add('LET F$=" "');
  P.add('GOSUB {DRAWF}');
  P.add('LET OX=OX+AD');
  P.add('IF OX>=1 AND OX<=' + oxMax + ' THEN GOTO {MDRAW}');
  P.add('LET OX=OX-AD');
  P.add('LET AD=-AD');
  P.add('LET OY=OY+1');
  P.add('MDRAW', 'LET F$="' + alien + '"');
  P.add('GOSUB {DRAWF}');
  P.add('IF OY+' + (2 * (rows - 1)) + '>=19 THEN LET LF=1');
  P.add('RETURN');
  /* Soronként egy sztringben rajzolunk: sokkal gyorsabb,
     mint cellánként PRINT AT. F$ az idegen vagy szóköz. */
  P.add('DRAWF', 'LET Y=OY');
  P.add('FOR I=1 TO ' + rows);
  P.add('LET S$=""');
  P.add('FOR J=1 TO ' + cols);
  P.add('IF A(I,J)=1 THEN LET S$=S$+F$+"  "');
  P.add('IF A(I,J)=0 THEN LET S$=S$+"   "');
  P.add('NEXT J');
  P.add('PRINT AT Y,OX;S$');
  P.add('LET Y=Y+2');
  P.add('NEXT I');
  P.add('RETURN');
  P.add('BOMB', 'LET HF=0');
  P.add('IF MA=1 THEN GOTO {BMOVE}');
  P.add('LET MT=MT+1');
  P.add('IF MT<25 THEN RETURN');
  P.add('LET RW=INT (RND*' + rows + ')+1');
  P.add('LET CW=INT (RND*' + cols + ')+1');
  P.add('IF A(RW,CW)=0 THEN LET MT=20');
  P.add('IF A(RW,CW)=0 THEN RETURN');
  P.add('LET MX=OX+3*(CW-1)');
  P.add('LET MY=OY+2*(RW-1)+1');
  P.add('LET MA=1');
  P.add('LET MT=0');
  P.add('LET BC=0');
  P.add('PRINT AT MY,MX;"*"');
  P.add('RETURN');
  P.add('BMOVE', 'LET BC=BC+1');
  P.add('IF BC<2 THEN RETURN');
  P.add('LET BC=0');
  P.add('PRINT AT MY,MX;" "');
  P.add('LET MY=MY+1');
  P.add('IF MY>20 THEN LET MA=0');
  P.add('IF MY>20 THEN RETURN');
  P.add('IF MY=20 AND MX=PX THEN LET HF=1');
  P.add('IF HF=1 THEN LET MA=0');
  P.add('IF HF=1 THEN RETURN');
  P.add('PRINT AT MY,MX;"*"');
  P.add('RETURN');
  P.add('HUD', 'PRINT AT 0,0;"PONT ";SC;" ELET ";LV;" HULLAM ";WV;"   "');
  P.add('RETURN');
  waitKeySub(P);

  return finish('galaga', {
    title: title, rows: rows, cols: cols, speed: speed,
    player: player, alien: alien, waves: waves
  }, P);
}
galaga.desc = 'Galaga stílusú lövöldözés mozgó idegen alakzattal, 3 hullám';

/* ================================================================
   3. DONKEY — gerendák, létrák, guruló hordók
   Paraméterek:
     title        cím (alap: HORDOHEGY)
     barrelSpeed  hordó sebessége 1-5, alias: difficulty (alap: 3)
     levels       gerendák száma 3-5 (alap: 4)
     hero         hős karakter (alap: M)
     barrel       hordó karakter (alap: O)
   A hordók a felső gerendáról indulnak, végiggurulnak,
   a végén leesnek a következő gerendára és irányt
   váltanak. Ugrás nincs: létrával és időzítéssel kell
   kitérni. A hercegnő P, a majom D a felső szinten.
   ================================================================ */

function donkey(p) {
  p = p || {};
  var title = cleanTitle(p.title, 'HORDOHEGY');
  var speed = clampInt(p.barrelSpeed != null ? p.barrelSpeed : p.difficulty, 3, 1, 5);
  var levels = clampInt(p.levels, 4, 3, 5);
  var hero = cleanChar(p.hero, 'M');
  var barrel = cleanChar(p.barrel, 'O');
  if ('PDH='.indexOf(hero) >= 0) hero = 'M';
  if ('PDH='.indexOf(barrel) >= 0 || barrel === hero) barrel = (hero === 'O') ? 'Q' : 'O';
  var spacing = { 3: 7, 4: 5, 5: 4 }[levels];
  var topRow = 20 - spacing * (levels - 1);      /* felső gerenda sora */
  var standTop = topRow - 1;                     /* állósor a csúcson */
  /* létraoszlop szintenként váltakozik: páros szintről 27, páratlanról 4 */
  var arrival = ((levels - 2) % 2 === 0) ? 27 : 4;
  var princess = (arrival === 4) ? 28 : 3;
  var ape = (princess === 28) ? 2 : 29;
  var spawnDir = (princess === 28) ? 1 : -1;
  var spawnX = ape + 3 * spawnDir;
  var barrelEvery = 6 - speed; /* hordólépés ennyi körönként */
  var girder = '=============================='; /* 30 db = */

  var P = new Prog();
  titleScreen(P, title, [
    'JUSS FEL A HERCEGNOHEZ (P)',
    'KERULD EL A HORDOKAT',
    hero + ' = TE   ' + barrel + ' = HORDO   D = MAJOM',
    '5 BAL 8 JOBB 7 FEL 6 LE'
  ]);
  P.add('INIT', 'LET SC=0');
  P.add('LET LV=3');
  P.add('LET HM=0');
  P.add('DIM B(3)');
  P.add('DIM C(3)');
  P.add('DIM D(3)');
  P.add('DIM E(3)');
  P.add('DIM F(3)');
  P.add('DIM G(3)');
  P.add('LET SP=' + spacing);
  P.add('LET PC=' + princess);
  P.add('LET PR=' + standTop);
  P.add('LET AC=' + ape);
  P.add('GOSUB {SCENE}');
  P.add('GOSUB {RESET}');
  /* fő ciklus */
  P.add('LOOP', 'PAUSE 2');
  P.add('LET K$=INKEY$');
  P.add('GOSUB {HEROMOVE}');
  P.add('IF HL=' + (levels - 1) + ' AND HX=PC THEN GOTO {WINBONUS}');
  P.add('GOSUB {CHECKHIT}');
  P.add('IF HIT=1 THEN GOTO {CAUGHT}');
  P.add('LET TC=TC+1');
  P.add('IF TC<' + barrelEvery + ' THEN GOTO {LOOP}');
  P.add('LET TC=0');
  P.add('GOSUB {BARRELS}');
  P.add('GOSUB {CHECKHIT}');
  P.add('IF HIT=1 THEN GOTO {CAUGHT}');
  P.add('GOTO {LOOP}');
  P.add('WINBONUS', 'LET SC=SC+100');
  P.add('GOTO {WIN}');
  P.add('CAUGHT', 'LET LV=LV-1');
  P.add('GOSUB {HUD}');
  P.add('IF LV<=0 THEN GOTO {LOSE}');
  P.add('PRINT AT 21,0;"HORDO TALALT. ELET: ";LV;"   "');
  P.add('PAUSE 60');
  P.add('GOSUB {SCENE}');
  P.add('GOSUB {RESET}');
  P.add('GOTO {LOOP}');
  endScreens(P, 'FELJUTOTTAL.', 'VEGE.');
  /* alprogramok */
  P.add('RESET', 'LET HX=2');
  P.add('LET HY=19');
  P.add('LET HL=0');
  P.add('LET CL=0');
  P.add('LET CD=1');
  P.add('LET TC=0');
  P.add('FOR J=1 TO 3');
  P.add('LET F(J)=0');
  P.add('LET G(J)=J*12');
  P.add('NEXT J');
  P.add('GOSUB {HUD}');
  P.add('PRINT AT HY,HX;"' + hero + '"');
  P.add('PRINT AT 21,0;"JUSS FEL A P-HEZ     "');
  P.add('RETURN');
  P.add('SCENE', 'CLS');
  P.add('FOR I=0 TO ' + (levels - 1));
  P.add('PRINT AT 20-SP*I,1;"' + girder + '"');
  P.add('NEXT I');
  P.add('FOR I=0 TO ' + (levels - 2));
  P.add('LET W=27-23*(I-2*INT (I/2))');
  P.add('FOR Y=20-SP*(I+1)+1 TO 20-SP*I-1');
  P.add('PRINT AT Y,W;"H"');
  P.add('NEXT Y');
  P.add('NEXT I');
  P.add('PRINT AT PR,PC;"P"');
  P.add('PRINT AT PR,AC;"D"');
  P.add('RETURN');
  /* cella visszaállítása törléskor: gerenda/létra/P/D/szóköz */
  P.add('RESTORE', 'LET R$=" "');
  P.add('FOR Q=0 TO ' + (levels - 1));
  P.add('IF RY=20-SP*Q THEN LET R$="="');
  P.add('NEXT Q');
  P.add('FOR Q=0 TO ' + (levels - 2));
  P.add('LET W=27-23*(Q-2*INT (Q/2))');
  P.add('IF RX=W AND RY>20-SP*(Q+1) AND RY<20-SP*Q THEN LET R$="H"');
  P.add('NEXT Q');
  P.add('IF RY=PR AND RX=PC THEN LET R$="P"');
  P.add('IF RY=PR AND RX=AC THEN LET R$="D"');
  P.add('PRINT AT RY,RX;R$');
  P.add('RETURN');
  P.add('HEROMOVE', 'IF K$<>"5" AND K$<>"6" AND K$<>"7" AND K$<>"8" THEN RETURN');
  P.add('LET RX=HX');
  P.add('LET RY=HY');
  P.add('GOSUB {RESTORE}');
  P.add('IF CL=1 THEN GOTO {CLIMB}');
  P.add('IF K$="5" THEN LET HX=HX-1');
  P.add('IF K$="8" THEN LET HX=HX+1');
  P.add('IF HX<1 THEN LET HX=1');
  P.add('IF HX>30 THEN LET HX=30');
  P.add('IF K$="7" THEN GOSUB {TRYUP}');
  P.add('IF K$="6" THEN GOSUB {TRYDOWN}');
  P.add('GOTO {HDRAW}');
  P.add('CLIMB', 'IF K$="7" THEN LET HY=HY-1');
  P.add('IF K$="6" THEN LET HY=HY+1');
  P.add('IF CD=1 AND HY<=19-SP*(HL+1) THEN LET HL=HL+1');
  P.add('IF CD=1 AND HY=19-SP*HL THEN LET CL=0');
  P.add('IF CD=-1 AND HY>=19-SP*(HL-1) THEN LET HL=HL-1');
  P.add('IF CD=-1 AND HY=19-SP*HL THEN LET CL=0');
  P.add('IF HL>HM THEN LET SC=SC+10');
  P.add('IF HL>HM THEN LET HM=HL');
  P.add('GOSUB {HUD}');
  P.add('HDRAW', 'PRINT AT HY,HX;"' + hero + '"');
  P.add('RETURN');
  P.add('TRYUP', 'IF HL>=' + (levels - 1) + ' THEN RETURN');
  P.add('LET W=27-23*(HL-2*INT (HL/2))');
  P.add('IF HX<>W THEN RETURN');
  P.add('LET CL=1');
  P.add('LET CD=1');
  P.add('LET HY=HY-1');
  P.add('RETURN');
  P.add('TRYDOWN', 'IF HL<=0 THEN RETURN');
  P.add('LET W=27-23*((HL-1)-2*INT ((HL-1)/2))');
  P.add('IF HX<>W THEN RETURN');
  P.add('LET CL=1');
  P.add('LET CD=-1');
  P.add('LET HY=HY+1');
  P.add('RETURN');
  P.add('BARRELS', 'FOR J=1 TO 3');
  P.add('GOSUB {BARREL1}');
  P.add('NEXT J');
  P.add('RETURN');
  P.add('BARREL1', 'IF F(J)=0 THEN GOTO {BWAIT}');
  P.add('LET RX=B(J)');
  P.add('LET RY=C(J)');
  P.add('GOSUB {RESTORE}');
  P.add('IF F(J)=2 THEN GOTO {BFALL}');
  P.add('LET B(J)=B(J)+D(J)');
  P.add('IF B(J)>=1 AND B(J)<=30 THEN GOTO {BDRAW}');
  P.add('IF B(J)<1 THEN LET B(J)=1');
  P.add('IF B(J)>30 THEN LET B(J)=30');
  P.add('IF E(J)<=0 THEN GOTO {BOUT}');
  P.add('LET E(J)=E(J)-1');
  P.add('LET D(J)=-D(J)');
  P.add('LET F(J)=2');
  P.add('GOTO {BDRAW}');
  P.add('BOUT', 'LET F(J)=0');
  P.add('LET G(J)=20');
  P.add('RETURN');
  P.add('BFALL', 'LET C(J)=C(J)+1');
  P.add('IF C(J)>=19-SP*E(J) THEN LET C(J)=19-SP*E(J)');
  P.add('IF C(J)=19-SP*E(J) THEN LET F(J)=1');
  P.add('BDRAW', 'PRINT AT C(J),B(J);"' + barrel + '"');
  P.add('RETURN');
  P.add('BWAIT', 'LET G(J)=G(J)-1');
  P.add('IF G(J)>0 THEN RETURN');
  P.add('LET F(J)=1');
  P.add('LET E(J)=' + (levels - 1));
  P.add('LET B(J)=' + spawnX);
  P.add('LET C(J)=PR');
  P.add('LET D(J)=' + spawnDir);
  P.add('PRINT AT C(J),B(J);"' + barrel + '"');
  P.add('RETURN');
  P.add('CHECKHIT', 'LET HIT=0');
  P.add('FOR J=1 TO 3');
  P.add('IF F(J)>0 AND B(J)=HX AND C(J)=HY THEN LET HIT=1');
  P.add('NEXT J');
  P.add('RETURN');
  P.add('HUD', 'PRINT AT 0,0;"PONT ";SC;" ELET ";LV;" SZINT ";HL+1;"   "');
  P.add('RETURN');
  waitKeySub(P);

  return finish('donkey', {
    title: title, barrelSpeed: speed, levels: levels,
    hero: hero, barrel: barrel
  }, P);
}
donkey.desc = 'Donkey Kong stílusú mászás guruló hordókkal, 3-5 gerenda';

  return {
  pacman: pacman,
  galaga: galaga,
  donkey: donkey
};
})(basicToP);


  [VAZAK_SZIMULATOR, VAZAK_KALAND, VAZAK_AKCIO].forEach(function (g) {
    Object.keys(g).forEach(function (k) {
      TEMPLATES[k] = { desc: g[k].desc || k, build: g[k] };
    });
  });

  /* Gépi kódú vázak regisztrálása (mc-zx81.js) + engine választás:
     {"template":"pacman","engine":"mc"} -> pacman_mc,
     {"template":"pacman_mc","engine":"basic"} -> pacman. */
  function registerTemplates(obj) {
    Object.keys(obj || {}).forEach(function (k) { TEMPLATES[k] = obj[k]; });
    return Object.keys(TEMPLATES).length;
  }
  function resolveTemplate(p) {
    var name = String(p.template || '');
    var eng = String(p.engine || '').toLowerCase();
    if ((eng === 'mc' || eng === 'machine' || eng === 'gepikod' || eng === 'asm') &&
        !/_mc$/.test(name) && TEMPLATES[name + '_mc']) return name + '_mc';
    if (eng === 'basic' && /_mc$/.test(name) && TEMPLATES[name.slice(0, -3)])
      return name.slice(0, -3);
    return name;
  }

  /* ---------------- válasz feldolgozása ---------------- */
  function extractBlock(text) {
    var source = String(text || '').replace(/```zx81-plan\s*\n[\s\S]*?```/ig, '');
    var m = /```(zx81-template|basic|asm|z80|assembly)?\s*\n([\s\S]*?)```/i.exec(source);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = source.trim();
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
      var name = resolveTemplate(p);
      var t = TEMPLATES[name];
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

  var ZX81_16K_PROFILE = {
    name: 'ZX81 16 KB', imageLimit: 16375, machineCodeLimit: 12000,
    columns: 32, rows: 24, sound: false
  };

  function zx81PlanInteger(value, min, max, fallback, notes, name) {
    var number = parseInt(value, 10);
    if (isNaN(number)) {
      if (value != null) notes.push(name + ' érvénytelen, alapérték használva.');
      return fallback;
    }
    if (number < min || number > max) notes.push(name + ' ' + min + '–' + max + ' közé korlátozva.');
    return Math.max(min, Math.min(max, number));
  }

  function zx81PlanText(value, fallback, max, notes) {
    var text = value == null ? fallback : String(value).toUpperCase();
    if (text.length > max) {
      notes.push('A cím ' + max + ' karakterre rövidítve.');
      text = text.slice(0, max);
    }
    return text || fallback;
  }

  function zx81GuessGenre(request) {
    var text = String(request || '');
    if (/labirintus|maze/i.test(text)) return 'labirintus';
    if (/csillag|gyujt|collect/i.test(text)) return 'gyujtogetos';
    if (/pattogo|bounce/i.test(text)) return 'pattogo';
    if (/pacman/i.test(text)) return 'pacman';
    if (/platform|ugras|jump/i.test(text)) return 'platform';
    if (/galaga|lovold|shooter/i.test(text)) return 'galaga';
    if (/autos|verseny|race/i.test(text)) return 'autos';
    if (/kaland|adventure/i.test(text)) return 'kaland';
    return 'labirintus';
  }

  function zx81NormalizePlan(request, supplied, source) {
    var raw = supplied && typeof supplied === 'object' ? supplied : {};
    var notes = [];
    var genre = String(raw.genre || zx81GuessGenre(request)).toLowerCase();
    var defaultLevels = genre === 'labirintus' ? 3 : 1;
    var defaultEnemies = /galaga|platform|autos|pacman|kaland/.test(genre) ? 1 : 0;
    var plan = {
      genre: genre,
      view: String(raw.view || 'single-screen'),
      controls: String(raw.controls || '5/6/7/8'),
      levels: zx81PlanInteger(raw.levels, 1, 9, defaultLevels, notes, 'Pályaszám'),
      enemies: zx81PlanInteger(raw.enemies, 0, 9, defaultEnemies, notes, 'Ellenfelek'),
      collectibles: raw.collectibles !== false,
      score: raw.score !== false,
      lives: zx81PlanInteger(raw.lives, 1, 9, 3, notes, 'Életek'),
      difficulty: zx81PlanInteger(raw.difficulty, 1, 5, 2, notes, 'Nehézség'),
      sound: false,
      title: zx81PlanText(raw.title, 'RETROHUB ZX81', 32, notes),
      graphics: String(raw.graphics || 'inverse-title/block-hud'),
      titleScreen: raw.titleScreen !== false,
      endScreens: raw.endScreens !== false
    };
    if (raw.sound) notes.push('ZX81-en nincs hang: a kért hang elhagyva.');
    return { plan: plan, notes: notes, source: source || 'heuristic' };
  }

  function zx81ReadPlan(text) {
    var match = /```zx81-plan\s*\n([\s\S]*?)```/i.exec(String(text || ''));
    if (!match) return null;
    var plan;
    try { plan = JSON.parse(match[1]); }
    catch (e) { throw new Error('Hibás zx81-plan JSON: ' + e.message); }
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
      throw new Error('A zx81-plan JSON objektum legyen.');
    }
    return plan;
  }

  function zx81SuggestTemplate(plan) {
    var names = {
      labirintus: 'labirintus', gyujtogetos: 'gyujtogetos', pattogo: 'pattogo',
      platform: 'platform', galaga: 'galaga', autos: 'autos', kaland: 'kaland', pacman: 'pacman'
    };
    return names[plan.genre] || 'labirintus';
  }

  function zx81CheckBasic(source) {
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
      if (/[^\x00-\x7F£]/.test(raw)) issues.push('Nem ZX81-kompatibilis karakter az ' + (index + 1) + '. sorban.');
    });
    return issues;
  }

  function zx81CheckResult(result) {
    var issues = [];
    if (!result || !result.bytes || result.bytes.length !== result.size) {
      issues.push('A kimenet mérete és bájt tömbje nem egyezik.');
      return issues;
    }
    if (result.size > ZX81_16K_PROFILE.imageLimit) issues.push('A .p kép nagyobb a 16 KB-os korlátnál.');
    if (result.mcSize > ZX81_16K_PROFILE.machineCodeLimit) issues.push('A gépi kód meghaladja a 12000 bájtos munkakorlátot.');
    if (result.kind === 'basic') issues = issues.concat(zx81CheckBasic(result.source));
    if (result.kind === 'asm' && !/(?:\bORG\s+16514\b|\*\s*=\s*16514)/i.test(result.source || '')) {
      issues.push('A gépi kód forrása nem ORG 16514 belépési címet használ.');
    }
    return issues;
  }

  function zx81MakeReport(result, planInfo, issues) {
    return {
      machine: ZX81_16K_PROFILE.name,
      sizeBytes: result.size,
      machineCodeBytes: result.mcSize == null ? null : result.mcSize,
      basicLines: result.lines == null ? null : result.lines,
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

  function zx81NormalizeProof(proof) {
    if (proof && typeof proof === 'object') {
      return { emulator: proof.emulator || 'reported', hardware: proof.hardware || 'not-run' };
    }
    if (proof === true) return { emulator: 'passed', hardware: 'not-run' };
    if (proof === false) return { emulator: 'failed', hardware: 'not-run' };
    return { emulator: proof ? String(proof) : 'not-proven', hardware: 'not-run' };
  }

  /* ---------------- generálási kör ----------------
     chatFn(prompt, system, history) -> Promise<string>
     Alapértelmezés: a meglévő RHAI réteg (Pollinations/OpenRouter/
     Ollama/LM Studio, a felhasználó beállítása szerint). */
  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var systemPrompt = opts.systemPrompt || SYS;
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (!window.RHAI || !window.RHAI.chat) return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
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
        '\nFix it and reply with a ```zx81-plan JSON block and exactly one ```zx81-template / ```basic / ```asm source block.';
      return step();
    }

    function complete(result, planInfo, issues) {
      result.plan = planInfo.plan;
      result.planSource = planInfo.source;
      result.codeOrigin = result.template ? 'parameterized-template' : 'model-source';
      result.proof = { emulator: 'not-run', hardware: 'not-run' };
      result.report = zx81MakeReport(result, planInfo, issues);
      if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
      if (typeof opts.emulatorTest === 'function') {
        return Promise.resolve().then(function () { return opts.emulatorTest(result); }).then(function (proof) {
          if (proof === false || (proof && proof.emulator === 'failed')) throw new Error('Emulátoros teszt sikertelen.');
          result.proof = zx81NormalizeProof(proof);
          result.report = zx81MakeReport(result, planInfo, issues);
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
          var modelPlan = zx81ReadPlan(reply);
          var suppliedPlan = modelPlan || opts.plan;
          var planInfo = zx81NormalizePlan(request, suppliedPlan,
            modelPlan ? 'model' : opts.plan ? 'option' : 'heuristic');
          onLog('Terv: ' + planInfo.plan.genre + ', ' + planInfo.plan.view +
            ', pályák=' + planInfo.plan.levels + ', életek=' + planInfo.plan.lives);
          onLog('Gép/korlátok: ' + ZX81_16K_PROFILE.name +
            (planInfo.notes.length ? '; ' + planInfo.notes.join(' ') : '; nincs egyszerűsítés'));
          onLog('Vázválasztás: ' + zx81SuggestTemplate(planInfo.plan) +
            ' (javaslat; a modell forrása dönt)');
          onLog('Grafikai terv: ' + planInfo.plan.graphics);
          var result = compileReply(reply);
          onLog('Fordítás kész: ' + result.kind + (result.template ? ' (' + result.template + ' sablon)' : '') +
            ', .p méret ' + result.size + ' bájt' +
            (result.mcSize ? ', gépi kód ' + result.mcSize + ' bájt' : '') +
            (result.lines ? ', ' + result.lines + ' BASIC sor' : ''));
          var issues = zx81CheckResult(result);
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

  /* ---------------- panel a FEJLESZTÉS > AI programozó fülre ---------------- */
  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'ZX81 AI játékkészítő'));
    fr.append(help('Modell: 🤖 AI gomb. Strukturált terv + sablon/BASIC/assembly; a csomagoló készíti a .p fájlt. A betöltés nem azonos az emulátoros teszttel; a jelentés külön jelzi a proof státuszt. Legfeljebb 3 javítási kör.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: Pac-Man nehéz szellemmel, labirintus 45 másodperccel)';
    var out = el('div', 'rh-ai-log', 'Készen áll.');
    var last = null;
    fr.append(ta, row(
      btn('🎮 Játék generálása', function () {
        if (!ta.value.trim()) return;
        out.textContent = 'Generálás…';
        generate(ta.value, { onLog: function (m) { out.textContent = m; log('ZX81 AI: ' + m); } })
          .then(function (r) {
            last = r;
            out.textContent = 'Kész ' + r.roundsUsed + ' körben: ' + r.size + ' bájtos .p; emulátor: ' +
              (r.proof ? r.proof.emulator : 'not-run') + '; hardver: ' + (r.proof ? r.proof.hardware : 'not-run') +
              (r.loaded ? '; ' + r.loaded : '') + '.';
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
    ZX81_16K_PROFILE: ZX81_16K_PROFILE,
    normalizePlan: zx81NormalizePlan, readPlan: zx81ReadPlan, checkResult: zx81CheckResult,
    registerTemplates: registerTemplates, resolveTemplate: resolveTemplate,
    loadIntoEmulator: loadIntoEmulator, panel: panel
  };
  if (typeof window !== 'undefined') window.RHZX81 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
