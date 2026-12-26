/* ================================================================
   RETROHUB v9.4.22 — RHC64: Commodore 64 AI-generálási kör
   Felfelé portolás ZX81/Spectrum/TVC/C16 után (Sanyi szabálya):
   ugyanazok a műfajok gépi kódú vázként, a C64 erősségeivel:
   - VIC-II: 40x25 szöveg, képernyő $0400, színmemória $D800,
     keret $D020, háttér $D021, 8 hardver sprite ($D000-$D02E,
     mutatók $07F8-tól, adat $3000-től) — cím-/végképernyőn
     két nagyított sprite (űrhajó + idegen) látszik
   - SID hang ($D400-$D418): fűrészfog effektek + győzelmi dallam
   - CIA1 billentyűmátrix ($DC00/$DC01) QAOP+SPACE, plusz
     joystick port 2 (fel/le/bal/jobb/tűz = Q/A/O/P/SPACE)
   - 6510 CPU (6502), 64K RAM, kód $080D-től ($A000 alatt marad),
     BASIC stub: 10 SYS2061. Kimenet: .prg.
   Saját 6502 assembler (a modell asm válasza is fordítható).
   A vázak teste a C16-os körből portolva (közös motor-szerződés),
   a hardverréteg (VIC/SID/CIA/sprite) C64-specifikus.
   ================================================================ */
(function () {
  'use strict';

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
  /* 0-7 szín -> VIC-II szín (fekete,kék,piros,bíbor,zöld,cián,sárga,fehér) */
  var VICCOL = [0, 6, 2, 4, 5, 3, 7, 1];
  function vicCol(c) { return VICCOL[c & 7]; }

  var C64_64K_PROFILE = {
    name: 'Commodore 64 64 KB', memory: 64, memoryBytes: 65536,
    addressLimit: 0xA000, imageLimit: 40000, machineCodeLimit: 38000,
    org: 0x080D,
    note: 'A C64 64K RAM-ja nem szabad lineáris kócterület: a kód és az adatok a BASIC ROM ($A000) alatt maradnak.'
  };

  function params(p, defTitle) {
    p = p || {};
    return {
      title: cleanText(p.title, defTitle, 34),
      difficulty: clampInt(p.difficulty, 2, 1, 5),
      speed: clampInt(p.speed, 5, 1, 9),
      time: clampInt(p.time, 120, 20, 600),
      lives: clampInt(p.lives, 3, 1, 9),
      border: col(p.border, 1), paper: col(p.paper, 0),
      ink: col(p.ink, 7), accent: col(p.accent, 6),
      wall: col(p.wall, 4), sky: col(p.sky, 1), ground: col(p.ground, 4),
      memory: C64_64K_PROFILE.memory,
      sound: p.sound === undefined && (!p.options || p.options.sound === undefined) ?
        true : optOn(p.options && p.options.sound !== undefined ? p.options.sound : p.sound),
      raw: p
    };
  }
  function pace(speed, base) { return Math.max(1, (base || 10) - speed); }

  /* ---------------- opciórendszer (mint TVC-n) ---------------- */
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
    if (typeof v === 'boolean') return v;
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
  function goalParse(v) {
    var g = { text: '', exit: null };
    if (v === undefined || v === null || v === false) return null;
    if (typeof v === 'string') { g.text = v; return g; }
    if (typeof v === 'number') { g.value = v; return g; }
    if (typeof v === 'object') {
      g.text = String(v.text || v.label || v.goalText || '');
      ['kills','pickups','score','stars','coins','buildings','soldiers',
       'money','energy','frags'].forEach(function (k) {
        if (v[k] != null) g[k] = clampInt(v[k], 0, 0, 9999);
      });
      if (v.exit != null) g.exit = !!v.exit;
      return g;
    }
    return g;
  }
  function splitParse(v) {
    if (!optOn(v)) return null;
    var s = typeof v === 'string' ? v.toLowerCase() :
      (v && typeof v === 'object' ? String(v.mode || '').toLowerCase() : '');
    return /coop|co-op|egyutt/.test(s) ? 'coop' : 'versus';
  }
  function gfxOpts(p) {
    var o = optObj(p, ['loadingScreen','background','settings','sprites']);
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
      if (['stars','checker','grid','dots'].indexOf(bg) < 0) bg = 'stars';
    }
    return { loading: load, background: bg,
             settings: optOn(o.settings), sprites: optOn(o.sprites) };
  }

  /* ---------------- 6502 assembler ---------------- */
  var OPC = {
    LDA:{imm:0xA9,zp:0xA5,zpx:0xB5,abs:0xAD,absx:0xBD,absy:0xB9,indx:0xA1,indy:0xB1},
    LDX:{imm:0xA2,zp:0xA6,zpy:0xB6,abs:0xAE,absy:0xBE},
    LDY:{imm:0xA0,zp:0xA4,zpx:0xB4,abs:0xAC,absx:0xBC},
    STA:{zp:0x85,zpx:0x95,abs:0x8D,absx:0x9D,absy:0x99,indx:0x81,indy:0x91},
    STX:{zp:0x86,zpy:0x96,abs:0x8E},
    STY:{zp:0x84,zpx:0x94,abs:0x8C},
    AND:{imm:0x29,zp:0x25,zpx:0x35,abs:0x2D,absx:0x3D,absy:0x39,indx:0x21,indy:0x31},
    ORA:{imm:0x09,zp:0x05,zpx:0x15,abs:0x0D,absx:0x1D,absy:0x19,indx:0x01,indy:0x11},
    EOR:{imm:0x49,zp:0x45,zpx:0x55,abs:0x4D,absx:0x5D,absy:0x59,indx:0x41,indy:0x51},
    ADC:{imm:0x69,zp:0x65,zpx:0x75,abs:0x6D,absx:0x7D,absy:0x79,indx:0x61,indy:0x71},
    SBC:{imm:0xE9,zp:0xE5,zpx:0xF5,abs:0xED,absx:0xFD,absy:0xF9,indx:0xE1,indy:0xF1},
    CMP:{imm:0xC9,zp:0xC5,zpx:0xD5,abs:0xCD,absx:0xDD,absy:0xD9,indx:0xC1,indy:0xD1},
    CPX:{imm:0xE0,zp:0xE4,abs:0xEC},
    CPY:{imm:0xC0,zp:0xC4,abs:0xCC},
    INC:{zp:0xE6,zpx:0xF6,abs:0xEE,absx:0xFE},
    DEC:{zp:0xC6,zpx:0xD6,abs:0xCE,absx:0xDE},
    ASL:{acc:0x0A,zp:0x06,zpx:0x16,abs:0x0E,absx:0x1E},
    LSR:{acc:0x4A,zp:0x46,zpx:0x56,abs:0x4E,absx:0x5E},
    ROL:{acc:0x2A,zp:0x26,zpx:0x36,abs:0x2E,absx:0x3E},
    ROR:{acc:0x6A,zp:0x66,zpx:0x76,abs:0x6E,absx:0x7E},
    BIT:{zp:0x24,abs:0x2C},
    JMP:{abs:0x4C,ind:0x6C},
    JSR:{abs:0x20},
    BCC:{rel:0x90},BCS:{rel:0xB0},BEQ:{rel:0xF0},BNE:{rel:0xD0},
    BMI:{rel:0x30},BPL:{rel:0x10},BVC:{rel:0x50},BVS:{rel:0x70},
    TAX:{imp:0xAA},TAY:{imp:0xA8},TXA:{imp:0x8A},TYA:{imp:0x98},
    TSX:{imp:0xBA},TXS:{imp:0x9A},PHA:{imp:0x48},PLA:{imp:0x68},
    PHP:{imp:0x08},PLP:{imp:0x28},INX:{imp:0xE8},INY:{imp:0xC8},
    DEX:{imp:0xCA},DEY:{imp:0x88},CLC:{imp:0x18},SEC:{imp:0x38},
    CLI:{imp:0x58},SEI:{imp:0x78},CLD:{imp:0xD8},SED:{imp:0xF8},
    CLV:{imp:0xB8},NOP:{imp:0xEA},RTS:{imp:0x60},RTI:{imp:0x40},
    BRK:{imp:0x00}
  };
  function assemble(src, org) {
    org = org == null ? 0x080D : org;
    var sym = {}, zpSym = {};
    var lines = String(src).split(/\n/);
    function evalExpr(e, pc) {
      e = String(e).trim();
      var lo = false, hi = false;
      if (e[0] === '<') { lo = true; e = e.slice(1); }
      if (e[0] === '>') { hi = true; e = e.slice(1); }
      var parts = e.split(/(?=[+-])/), val = 0, known = true;
      parts.forEach(function (part) {
        part = part.trim(); if (!part) return;
        var sign = 1;
        if (part[0] === '+') part = part.slice(1);
        else if (part[0] === '-') { sign = -1; part = part.slice(1); }
        var n;
        if (/^\$[0-9a-fA-F]+$/.test(part)) n = parseInt(part.slice(1), 16);
        else if (/^%[01]+$/.test(part)) n = parseInt(part.slice(1), 2);
        else if (/^\d+$/.test(part)) n = parseInt(part, 10);
        else if (part === '*') n = pc;
        else if (sym[part] !== undefined) n = sym[part];
        else { known = false; n = 0; }
        val += sign * n;
      });
      if (lo) val &= 0xFF;
      if (hi) val = (val >> 8) & 0xFF;
      return { val: val & 0xFFFF, known: known };
    }
    function parseOperand(op) {
      op = (op || '').trim();
      if (!op) return { mode: 'imp' };
      if (op === 'a' || op === 'A') return { mode: 'acc' };
      if (op[0] === '#') return { mode: 'imm', expr: op.slice(1) };
      var m;
      if ((m = /^\(\s*(.+?)\s*,\s*[xX]\s*\)$/.exec(op)))
        return { mode: 'indx', expr: m[1] };
      if ((m = /^\(\s*(.+?)\s*\)\s*,\s*[yY]$/.exec(op)))
        return { mode: 'indy', expr: m[1] };
      if ((m = /^\(\s*(.+?)\s*\)$/.exec(op)))
        return { mode: 'ind', expr: m[1] };
      if ((m = /^(.+?)\s*,\s*[xX]$/.exec(op)))
        return { mode: 'x', expr: m[1] };
      if ((m = /^(.+?)\s*,\s*[yY]$/.exec(op)))
        return { mode: 'y', expr: m[1] };
      return { mode: 'plain', expr: op };
    }
    function instrSize(mn, operand, pc) {
      var tab = OPC[mn];
      if (!tab) throw new Error('Ismeretlen 6502 utasítás: ' + mn);
      if (tab.rel !== undefined) return 5; /* hosszú branch: fordított feltétel + JMP */
      var o = parseOperand(operand);
      if (o.mode === 'imp' || o.mode === 'acc') return 1;
      if (o.mode === 'imm' || o.mode === 'indx' || o.mode === 'indy') return 2;
      if (o.mode === 'ind') return 3;
      var ev = evalExpr(o.expr, pc);
      var isZp = zpSym[o.expr.trim()] || (ev.known && ev.val < 0x100 &&
        /^[<$%\d]/.test(o.expr.trim()));
      if (o.mode === 'plain') return (isZp && tab.zp !== undefined) ? 2 : 3;
      if (o.mode === 'x')
        return (isZp && tab.zpx !== undefined) ? 2 : 3;
      if (o.mode === 'y') {
        if (mn === 'LDX' || mn === 'STX')
          return (isZp && tab.zpy !== undefined) ? 2 : 3;
        return (isZp && tab.zpy !== undefined && tab.absy === undefined) ? 2 :
          (tab.absy !== undefined ? 3 : 2);
      }
      return 3;
    }
    function dataItems(rest) {
      var items = [], cur = '', inStr = false;
      for (var i = 0; i < rest.length; i++) {
        var ch = rest[i];
        if (ch === '"') inStr = !inStr;
        if (ch === ',' && !inStr) { items.push(cur); cur = ''; }
        else cur += ch;
      }
      if (cur.trim()) items.push(cur);
      return items.map(function (s) { return s.trim(); });
    }
    /* pass 1: címkék */
    var pc = org;
    var origins = [], originValid = true;
    var parsed = [];
    lines.forEach(function (raw, ln) {
      var line = raw.replace(/;.*$/, '').trim();
      if (!line) return;
      var m;
      if ((m = /^([A-Za-z_][\w]*)\s*=\s*(.+)$/.exec(line))) {
        var v = evalExpr(m[2], pc).val;
        sym[m[1]] = v; if (v < 0x100) zpSym[m[1]] = true;
        return;
      }
      if ((m = /^\*?\s*=\s*(.+)$/.exec(line)) || (m = /^(?:\.org|org)\s+(.+)$/i.exec(line))) {
        if (parsed.length || origins.length || pc !== org) originValid = false;
        pc = evalExpr(m[1], pc).val;
        origins.push(pc);
        return;
      }
      if ((m = /^([A-Za-z_][\w]*):\s*(.*)$/.exec(line))) {
        if (sym[m[1]] !== undefined)
          throw new Error('Dupla címke: ' + m[1] + ' (sor ' + (ln + 1) + ')');
        sym[m[1]] = pc; line = m[2].trim();
        if (!line) return;
      }
      var sp = line.search(/\s/);
      var first = (sp < 0 ? line : line.slice(0, sp)).toUpperCase();
      if (!OPC[first] && !/^(DB|DW|DS|\.BYTE|\.WORD|\.RES)$/.test(first) &&
          sp >= 0) {
        /* címke kettőspont nélkül: "start sei" */
        var restFirst = line.slice(sp + 1).trim();
        var sp2 = restFirst.search(/\s/);
        var second = (sp2 < 0 ? restFirst :
          restFirst.slice(0, sp2)).toUpperCase();
        if (OPC[second] || /^(DB|DW|DS)$/.test(second)) {
          var lab = line.slice(0, sp);
          if (sym[lab] !== undefined)
            throw new Error('Dupla címke: ' + lab + ' (sor ' + (ln + 1) + ')');
          sym[lab] = pc; line = restFirst;
          sp = line.search(/\s/);
        }
      }
      var mn = (sp < 0 ? line : line.slice(0, sp)).toUpperCase();
      var rest = sp < 0 ? '' : line.slice(sp + 1).trim();
      if (mn === 'DB' || mn === '.BYTE' || mn === 'BYTE') {
        var items = dataItems(rest), sz = 0;
        items.forEach(function (it) {
          sz += /^".*"$/.test(it) ? it.length - 2 : 1;
        });
        parsed.push({ pc: pc, kind: 'db', items: items, ln: ln });
        pc += sz; return;
      }
      if (mn === 'DW' || mn === '.WORD' || mn === 'WORD') {
        var wi = dataItems(rest);
        parsed.push({ pc: pc, kind: 'dw', items: wi, ln: ln });
        pc += wi.length * 2; return;
      }
      if (mn === 'DS' || mn === '.RES') {
        var n = evalExpr(rest, pc).val;
        parsed.push({ pc: pc, kind: 'ds', n: n, ln: ln });
        pc += n; return;
      }
      var size;
      try { size = instrSize(mn, rest, pc); }
      catch (e) { throw new Error(e.message + ' (sor ' + (ln + 1) + ': ' + raw.trim() + ')'); }
      parsed.push({ pc: pc, kind: 'ins', mn: mn, operand: rest, size: size, ln: ln });
      pc += size;
    });
    /* pass 2: kódgenerálás */
    var out = [];
    function emitAt(addr, bytes) {
      var off = addr - org;
      bytes.forEach(function (b, i) { out[off + i] = b & 0xFF; });
    }
    parsed.forEach(function (it) {
      if (it.kind === 'db') {
        var bs = [];
        it.items.forEach(function (x) {
          if (/^".*"$/.test(x)) {
            for (var i = 1; i < x.length - 1; i++)
              bs.push(screenCode(x[i]));
          } else bs.push(evalExpr(x, it.pc).val & 0xFF);
        });
        emitAt(it.pc, bs); return;
      }
      if (it.kind === 'dw') {
        var ws = [];
        it.items.forEach(function (x) {
          var v = evalExpr(x, it.pc).val;
          ws.push(v & 0xFF, (v >> 8) & 0xFF);
        });
        emitAt(it.pc, ws); return;
      }
      if (it.kind === 'ds') {
        emitAt(it.pc, new Array(it.n).fill(0)); return;
      }
      var tab = OPC[it.mn], o = parseOperand(it.operand);
      if (tab.rel !== undefined) {
        var target = evalExpr(o.expr, it.pc);
        if (!target.known)
          throw new Error('Ismeretlen címke: ' + o.expr + ' (sor ' + (it.ln + 1) + ')');
        var inv = { BCC:0xB0, BCS:0x90, BEQ:0xD0, BNE:0xF0,
                    BMI:0x10, BPL:0x30, BVC:0x70, BVS:0x50 }[it.mn];
        emitAt(it.pc, [inv, 3, 0x4C, target.val & 0xFF,
                       (target.val >> 8) & 0xFF]); return;
      }
      if (o.mode === 'imp') { emitAt(it.pc, [tab.imp]); return; }
      if (o.mode === 'acc') { emitAt(it.pc, [tab.acc]); return; }
      var ev = evalExpr(o.expr, it.pc);
      if (!ev.known && o.mode !== 'imm')
        throw new Error('Ismeretlen címke: ' + o.expr + ' (sor ' + (it.ln + 1) + ')');
      if (o.mode === 'imm') { emitAt(it.pc, [tab.imm, ev.val & 0xFF]); return; }
      if (o.mode === 'indx') { emitAt(it.pc, [tab.indx, ev.val & 0xFF]); return; }
      if (o.mode === 'indy') { emitAt(it.pc, [tab.indy, ev.val & 0xFF]); return; }
      if (o.mode === 'ind') {
        emitAt(it.pc, [tab.ind, ev.val & 0xFF, (ev.val >> 8) & 0xFF]); return;
      }
      if (it.size === 2) {
        var mode = o.mode === 'plain' ? 'zp' : (o.mode === 'x' ? 'zpx' : 'zpy');
        emitAt(it.pc, [tab[mode], ev.val & 0xFF]); return;
      }
      var amode = o.mode === 'plain' ? 'abs' : (o.mode === 'x' ? 'absx' : 'absy');
      if (tab[amode] === undefined)
        throw new Error('Nincs ilyen címzés: ' + it.mn + ' ' + it.operand +
          ' (sor ' + (it.ln + 1) + ')');
      emitAt(it.pc, [tab[amode], ev.val & 0xFF, (ev.val >> 8) & 0xFF]);
    });
    var bytes = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) bytes[i] = out[i] || 0;
    return { bytes: bytes, org: org, end: org + bytes.length, symbols: sym,
      origins: origins, originValid: originValid };
  }
  /* PETSCII képernyőkód */
  function screenCode(ch) {
    var c = ch.toUpperCase().charCodeAt(0);
    if (c >= 65 && c <= 90) return c - 64;
    if (c >= 48 && c <= 57) return c;
    var map = { ' ':32,'!':33,'"':34,'#':35,'$':36,'%':37,'&':38,"'":39,
      '(':40,')':41,'*':42,'+':43,',':44,'-':45,'.':46,'/':47,':':58,
      ';':59,'<':60,'=':61,'>':62,'?':63,'@':0 };
    return map[ch] !== undefined ? map[ch] : 32;
  }
  function makePrg(code) {
    /* 10 SYS2061 stub $0801-en, kód $080D-től */
    var stub = [0x01,0x08, 0x0B,0x08,0x0A,0x00,0x9E,
      0x32,0x30,0x36,0x31, 0x00,0x00,0x00];
    var prg = new Uint8Array(stub.length + code.length);
    prg.set(stub, 0); prg.set(code, stub.length);
    return prg;
  }
  function asmToPrg(src, options) {
    options = options || {};
    var profile = C64_64K_PROFILE, org = profile.org;
    var requestedOrg = options.org;
    if (typeof requestedOrg === 'string' && /^\$[0-9a-f]+$/i.test(requestedOrg))
      requestedOrg = parseInt(requestedOrg.slice(1), 16);
    if (options.org != null && Number(requestedOrg) !== org)
      throw new Error('A C64 PRG betöltője csak ORG $080D-t fogad el');
    var r = assemble(src, org);
    if (!r.originValid || r.origins.some(function (value) { return value !== org; }))
      throw new Error('A PRG forrása nem $080D-ről indulhat; a betöltő címe nem cserélhető');
    if (r.end > profile.addressLimit)
      throw new Error('A kód nem fér a ' + profile.name + ' memóriájába (vége $' +
        r.end.toString(16) + ' > $' + profile.addressLimit.toString(16) + ')');
    if (r.bytes.length > profile.machineCodeLimit)
      throw new Error('A gépi kód túllépi a ' + profile.machineCodeLimit + ' bájtos munkakorlátot');
    var prg = makePrg(r.bytes);
    return { kind: 'asm', bytes: prg, prg: prg, size: prg.length,
             mcSize: r.bytes.length, org: r.org, addressEnd: r.end,
             source: src, params: options, memory: profile.memory,
             profile: profile.name };
  }

  /* ---------------- billentyűmátrix (CIA1) ----------------
     $DC00 oszlopválasztó (egy bit alacsony), $DC01 sorolvasás.
     [választó, maszk] — lenyomva: bit = 0. ESC = RUN/STOP.
     UP/DOWN és LEFT/RIGHT a CRSR billentyűk (SHIFT nélkül
     le/jobbra; a motorban QAOP az elsődleges irányítás). */
  var KEYS = {
    Q:[0x7F,0x40], A:[0xFD,0x04], O:[0xEF,0x40], P:[0xDF,0x02],
    W:[0xFD,0x02], S:[0xFD,0x20], D:[0xFB,0x04],
    SPACE:[0x7F,0x10], RETURN:[0xFE,0x02], ESC:[0x7F,0x80],
    '1':[0x7F,0x01],'2':[0x7F,0x08],'3':[0xFD,0x01],'4':[0xFD,0x08],
    '5':[0xFB,0x01],'6':[0xFB,0x08],'7':[0xF7,0x01],'8':[0xF7,0x08],
    '9':[0xEF,0x01],'0':[0xEF,0x08],
    UP:[0xFE,0x80], DOWN:[0xFE,0x80], LEFT:[0xFE,0x04], RIGHT:[0xFE,0x04],
    M:[0xEF,0x10], Z:[0xFD,0x10], X:[0xFB,0x80], C:[0xFB,0x10],
    B:[0xF7,0x10], N:[0xEF,0x80], H:[0xF7,0x20], J:[0xEF,0x04],
    K:[0xEF,0x20], L:[0xDF,0x04], E:[0xFD,0x40], R:[0xFB,0x02],
    T:[0xFB,0x40], Y:[0xF7,0x02], U:[0xF7,0x40], I:[0xEF,0x02],
    F:[0xFB,0x20], G:[0xF7,0x04], V:[0xF7,0x80]
  };
  /* joystick port 2 ($DC00 bitek, aktív alacsony) = Q/A/O/P/SPACE */
  var JOY = { Q:0x01, A:0x02, O:0x04, P:0x08, SPACE:0x10 };
  var uid = 0;
  function ifKey(key, label) {
    var k = KEYS[key];
    var joy = JOY[key] ?
      ['        lda #$ff', '        sta $dc00', '        lda $dc00',
       '        and #$' + JOY[key].toString(16), '        beq ' + label] : [];
    return joy.concat(['        lda #$' + k[0].toString(16),
            '        ldx #$' + k[1].toString(16),
            '        jsr key_test',
            '        bcs ' + label]).join('\n');
  }
  function ifNotKey(key, label) {
    var k = KEYS[key];
    return ['        lda #$' + k[0].toString(16),
            '        ldx #$' + k[1].toString(16),
            '        jsr key_test',
            '        bcc ' + label].join('\n');
  }
  function asmStr(s) { return '"' + String(s).replace(/"/g, '') + '"'; }
  function dbLines(bytes, per) {
    var out = [];
    for (var i = 0; i < bytes.length; i += per || 16)
      out.push('        db ' + bytes.slice(i, i + (per || 16)).join(','));
    return out.join('\n');
  }

  /* ---------------- közös motor (6502) ----------------
     Szerződés: a váz game_start címkét ad, win_game / lose_game
     címkére ugrik; score/lives/time_sec változókat használhatja. */
  function engineAsm(P, desc, controls, G) {
    var paceV = pace(P.speed, 11);
    var lines = [];
    function L() { for (var i = 0; i < arguments.length; i++) lines.push(arguments[i]); }
    L('; RETROHUB RHC64 kozos motor, ORG $080D (10 SYS2061)',
      'ptr = $02', 'ptr2 = $04', 'tmp = $06', 'tmp2 = $07',
      'tmp3 = $08', 'cnt = $09', 'cnt2 = $0A', 'seed = $0B',
      'tx = $0C', 'ty = $0D', 'tcol = $0E', 'tchar = $0F',
      'start:',
      '        sei', '        cld',
      '        lda #$' + vicCol(P.border).toString(16),
      '        sta $d020',
      '        lda #$' + vicCol(P.paper).toString(16),
      '        sta $d021',
      '        lda #$1b', '        sta $d011',
      '        lda #$08', '        sta $d016',
      '        lda #$15', '        sta $d018',
      '        lda #$ff', '        sta $dc02',
      '        lda #$00', '        sta $dc03', '        sta $d015',
      '        jsr sid_init',
      '        lda #$a5', '        sta seed',
      '        lda #' + P.lives, '        sta lives',
      '        lda #' + paceV, '        sta pace_v',
      '        lda #' + P.difficulty, '        sta diff_v',
      '        lda #' + (P.sound ? 1 : 0), '        sta sound_on');
    if (G.loading) L('        jsr loading_screen');
    if (G.settings) L('        jsr settings_screen');
    L('title_screen:',
      '        jsr cls_bg',
      '        jsr sprite_show',
      '        lda #2', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #<s_title', '        sta ptr',
      '        lda #>s_title', '        sta ptr+1',
      '        jsr print_center',
      '        lda #5', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_desc', '        sta ptr',
      '        lda #>s_desc', '        sta ptr+1',
      '        jsr print_center');
    controls.forEach(function (c, i) {
      L('        lda #' + (9 + i * 2), '        sta ty',
        '        lda #<s_ctrl' + i, '        sta ptr',
        '        lda #>s_ctrl' + i, '        sta ptr+1',
        '        jsr print_center');
    });
    L('        lda #19', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #<s_start', '        sta ptr',
      '        lda #>s_start', '        sta ptr+1',
      '        jsr print_center',
      '        lda #22', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_rh', '        sta ptr',
      '        lda #>s_rh', '        sta ptr+1',
      '        jsr print_center',
      '        jsr draw_big_sprite',
      'title_wait:',
      '        jsr wait_frame',
      ifKey('ESC', 'exit_basic'),
      ifKey('SPACE', 'title_go'),
      '        jmp title_wait',
      'title_go:',
      '        jsr sprite_hide',
      '        lda #0', '        sta score', '        sta score_hi',
      '        lda #' + P.lives, '        sta lives',
      '        lda #<' + P.time, '        sta time_sec',
      '        lda #>' + P.time, '        sta time_hi',
      '        lda #50', '        sta frame_cnt',
      '        jmp game_start',
      'win_game:',
      '        lda #1', '        sta won', '        jmp end_screen',
      'lose_game:',
      '        lda #0', '        sta won',
      'end_screen:',
      '        lda won', '        beq end_lose_sound',
      '        jsr beep_win', '        jmp end_sound_done',
      'end_lose_sound:',
      '        jsr beep_bad',
      'end_sound_done:',
      '        jsr cls_bg',
      '        jsr sprite_show',
      '        lda #8', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda won', '        beq end_lose',
      '        lda #<s_win', '        sta ptr',
      '        lda #>s_win', '        sta ptr+1',
      '        jmp end_print',
      'end_lose:',
      '        lda #<s_lose', '        sta ptr',
      '        lda #>s_lose', '        sta ptr+1',
      'end_print:',
      '        jsr print_center',
      '        lda #12', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_score', '        sta ptr',
      '        lda #>s_score', '        sta ptr+1',
      '        jsr print_center',
      '        lda #18', '        sta tx',
      '        lda #14', '        sta ty',
      '        lda score', '        jsr print_num',
      '        lda #19', '        sta ty',
      '        lda #<s_again', '        sta ptr',
      '        lda #>s_again', '        sta ptr+1',
      '        jsr print_center',
      'end_wait:',
      '        jsr wait_frame',
      ifKey('ESC', 'exit_basic'),
      ifKey('SPACE', 'title_screen'),
      '        jmp end_wait',
      'exit_basic:',
      '        jsr sprite_hide',
      '        jsr sid_off',
      '        lda #$ff', '        sta $dc00',
      '        cli',
      '        rts',
      /* ---- képernyő ---- */
      'cls:',
      '        ldx #0',
      'cls_l1:',
      '        lda #32',
      '        sta $0400,x', '        sta $0500,x',
      '        sta $0600,x', '        sta $0700,x',
      '        lda tcol',
      '        sta $d800,x', '        sta $d900,x',
      '        sta $da00,x', '        sta $db00,x',
      '        inx', '        bne cls_l1',
      '        rts',
      'cls_bg:',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        jsr cls');
    if (G.background) {
      var bgChar = { stars: 46, checker: 102, grid: 43, dots: 46 }[G.background];
      var step = G.background === 'checker' ? 2 : 3;
      L('        ldy #0',
        'bg_row:',
        '        sty ty', '        ldx #0',
        'bg_col:',
        '        stx tx',
        '        txa', '        clc', '        adc ty',
        '        and #' + (step === 2 ? 1 : 3),
        '        bne bg_skip',
        '        lda #' + bgChar, '        sta tchar',
        '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
        '        jsr put_char',
        '        ldx tx', '        ldy ty',
        'bg_skip:',
        '        inx', '        cpx #40', '        bne bg_col',
        '        iny', '        cpy #25', '        bne bg_row');
    }
    L('        rts',
      /* sorcím: ty -> ptr2 (képernyő $0400), szín = ptr2+$D400 */
      'row_addr:',
      '        ldx ty',
      '        lda row_lo,x', '        sta ptr2',
      '        lda row_hi,x', '        sta ptr2+1',
      '        rts',
      'put_char:',
      '        txa', '        pha', '        tya', '        pha',
      '        jsr row_addr',
      '        ldy tx',
        '        lda tchar', '        sta (ptr2),y',
      '        lda ptr2+1', '        clc', '        adc #$d4', '        sta ptr2+1',
      '        lda tcol', '        sta (ptr2),y',
      '        pla', '        tay', '        pla', '        tax',
      '        rts',
      'get_char:',
      '        stx tmp3', '        sty tmp2',
      '        jsr row_addr',
      '        ldy tx',
      '        lda (ptr2),y',
      '        ldx tmp3', '        ldy tmp2',
      '        rts',
      /* print: ptr szöveg, tx/ty/tcol */
      'print_str:',
      '        jsr row_addr',
      '        ldy tx', '        ldx #0',
      'pr_l1:',
      '        lda (ptr),y', /* placeholder, javítva lent */
      '        rts');
    /* print_str helyes változata felülírja az előzőt címkeütközés nélkül:
       ezért a fenti csonkot kivesszük a sorokból */
    lines.splice(lines.length - 7, 7);
    L('print_str:',
      '        jsr row_addr',
      '        ldx #0',
      'pr_l1:',
      '        txa', '        tay',
      '        lda (ptr),y',
      '        beq pr_done',
      '        sta tmp',
      '        txa', '        clc', '        adc tx', '        tay',
      '        lda tmp', '        sta (ptr2),y',
        '        lda ptr2+1', '        pha',
      '        clc', '        adc #$d4', '        sta ptr2+1',
      '        lda tcol', '        sta (ptr2),y',
      '        pla', '        sta ptr2+1',
      '        inx', '        cpx #40', '        bne pr_l1',
      'pr_done:',
      '        rts',
      'print_center:',
      '        ldy #0',
      'pc_len:',
      '        lda (ptr),y', '        beq pc_go',
      '        iny', '        bne pc_len',
      'pc_go:',
      '        tya', '        lsr a', '        sta tmp',
      '        lda #20', '        sec', '        sbc tmp', '        sta tx',
      '        jmp print_str',
      /* szám kiírása: A = 0..255, tx/ty/tcol, 3 jegy */
      'print_num:',
      '        sta tmp', '        ldx #0',
      'pn_h:',
      '        lda tmp', '        cmp #100', '        bcc pn_h_done',
      '        sec', '        sbc #100', '        sta tmp', '        inx',
      '        jmp pn_h',
      'pn_h_done:',
      '        txa', '        clc', '        adc #48', '        sta tchar',
      '        jsr put_char', '        inc tx',
      '        ldx #0',
      'pn_t:',
      '        lda tmp', '        cmp #10', '        bcc pn_t_done',
      '        sec', '        sbc #10', '        sta tmp', '        inx',
      '        jmp pn_t',
      'pn_t_done:',
      '        txa', '        clc', '        adc #48', '        sta tchar',
      '        jsr put_char', '        inc tx',
      '        lda tmp', '        clc', '        adc #48', '        sta tchar',
      '        jsr put_char',
      '        rts',
      /* HUD: pont / élet / idő a 0. sorban */
      'draw_hud:',
      '        lda #0', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #1', '        sta tx',
      '        lda #<s_hud_score', '        sta ptr',
      '        lda #>s_hud_score', '        sta ptr+1',
      '        jsr print_str',
      '        lda #7', '        sta tx',
      '        lda score', '        jsr print_num',
      '        lda #14', '        sta tx',
      '        lda #<s_hud_lives', '        sta ptr',
      '        lda #>s_hud_lives', '        sta ptr+1',
      '        jsr print_str',
      '        lda #20', '        sta tx',
      '        lda lives', '        jsr print_num',
      '        lda #27', '        sta tx',
      '        lda #<s_hud_time', '        sta ptr',
      '        lda #>s_hud_time', '        sta ptr+1',
      '        jsr print_str',
      '        lda #32', '        sta tx',
      '        lda time_sec', '        jsr print_num',
      '        rts',
      /* időzítő: képkockánként hívandó; C=1 ha lejárt */
      'tick_time:',
      '        dec frame_cnt', '        bne tick_ok',
      '        lda #50', '        sta frame_cnt',
      '        lda time_sec', '        bne tick_dec',
      '        lda time_hi', '        beq tick_out',
      '        dec time_hi', '        lda #255', '        sta time_sec',
      '        jmp tick_ok',
      'tick_dec:',
      '        dec time_sec',
      '        lda time_sec', '        ora time_hi', '        beq tick_out',
      'tick_ok:',
      '        clc', '        rts',
      'tick_out:',
      '        sec', '        rts',
      /* billentyű: A=választó X=maszk -> C=1 lenyomva (CIA1) */
      'key_test:',
      '        sta $dc00',
      '        stx tmp3',
      '        lda $dc01',
      '        and tmp3',
      '        beq key_yes',
      '        clc', '        rts',
      'key_yes:',
      '        sec', '        rts',
      /* képkocka-szinkron raszterrel */
      'wait_frame:',
      'wf_l1:',
      '        lda $d012', '        cmp #240', '        bne wf_l1',
      'wf_l2:',
      '        lda $d012', '        cmp #240', '        beq wf_l2',
      '        rts',
      'delay:',
      '        ldx #0',
      'dl_l1:',
      '        dex', '        bne dl_l1',
      '        rts',
      /* véletlen: A = 0..255 */
      'rnd:',
      '        lda seed',
      '        asl a', '        bcc rnd_ok',
      '        eor #$1d',
      'rnd_ok:',
      '        sta seed',
      '        rts',
      /* SID hang: A = frekvencia felső bájt, X = időtartam */
      'beep:',
      '        sta tmp2',
      '        lda sound_on', '        beq beep_done',
      '        lda tmp2', '        sta $d401',
      '        lda #0', '        sta $d400',
      '        lda #$21', '        sta $d404',
      '        stx cnt2',
      'beep_wait:',
      '        jsr delay', '        dec cnt2', '        bne beep_wait',
      '        lda #$20', '        sta $d404',
      'beep_done:',
      '        rts',
      'beep_hit:',
      '        lda #$c0', '        ldx #6', '        jmp beep',
      'beep_bad:',
      '        lda #$40', '        ldx #10', '        jmp beep',
      'beep_win:',
      '        lda #$80', '        ldx #8', '        jsr beep',
      '        lda #$a0', '        ldx #8', '        jsr beep',
      '        lda #$c8', '        ldx #12', '        jmp beep',
      /* nagy sprite a címképernyőn (sprites opció) */
      'draw_big_sprite:');
    if (G.sprites) {
      var art = ['  /\\  ', ' /  \\ ', '/_||_\\', '  ||  '];
      art.forEach(function (row, i) {
        L('        lda #' + (14 + i), '        sta ty',
          '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
          '        lda #<s_sprite' + i, '        sta ptr',
          '        lda #>s_sprite' + i, '        sta ptr+1',
          '        jsr print_center');
      });
    }
    L('        rts');
    if (G.loading) {
      var themeArt = {
        space: ['*  .  *   .  *', '   /\\    *', '  /  \\  .', ' /_||_\\   *', '   \\/'],
        race: ['  ____', ' /|_||_\\__', '(   _    _)', '  `-(_)--(_)'],
        castle: [' |[]|  |[]|', ' |  |__|  |', ' |   __   |', ' |  |  |  |', ' |__|  |__|'],
        generic: ['  .----.', ' /  RH  \\', '|  C64   |', ' \\      /', "  '----'"]
      };
      var art2 = themeArt[G.loading.theme] || themeArt.generic;
      L('loading_screen:',
        '        jsr cls_bg',
        '        lda #3', '        sta ty',
        '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
        '        lda #<s_title', '        sta ptr',
        '        lda #>s_title', '        sta ptr+1',
        '        jsr print_center');
      art2.forEach(function (row, i) {
        L('        lda #' + (7 + i), '        sta ty',
          '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
          '        lda #<s_load' + i, '        sta ptr',
          '        lda #>s_load' + i, '        sta ptr+1',
          '        jsr print_center');
      });
      if (G.loading.text)
        L('        lda #14', '        sta ty',
          '        lda #<s_loadtext', '        sta ptr',
          '        lda #>s_loadtext', '        sta ptr+1',
          '        jsr print_center');
      L('        lda #18', '        sta ty',
        '        lda #<s_loading', '        sta ptr',
        '        lda #>s_loading', '        sta ptr+1',
        '        jsr print_center',
        '        ldx #0',
        'load_bar:',
        '        stx cnt',
        '        txa', '        clc', '        adc #10', '        sta tx',
        '        lda #20', '        sta ty',
        '        lda #160', '        sta tchar',
        '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
        '        jsr put_char',
        '        ldx #8',
        'load_wait:',
        '        jsr wait_frame', '        dex', '        bne load_wait',
        '        ldx cnt', '        inx', '        cpx #20', '        bne load_bar',
        '        rts');
      G._loadArt = art2;
    }
    if (G.settings) {
      L('settings_screen:',
        '        lda #0', '        sta set_sel',
        'set_draw:',
        '        jsr cls_bg',
        '        lda #3', '        sta ty',
        '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
        '        lda #<s_settings', '        sta ptr',
        '        lda #>s_settings', '        sta ptr+1',
        '        jsr print_center',
        '        lda #8', '        sta ty', '        lda #10', '        sta tx',
        '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
        '        lda #<s_set_speed', '        sta ptr',
        '        lda #>s_set_speed', '        sta ptr+1',
        '        jsr print_str',
        '        lda #24', '        sta tx', '        lda #8', '        sta ty',
        '        lda #11', '        sec', '        sbc pace_v', '        jsr print_num',
        '        lda #11', '        sta ty', '        lda #10', '        sta tx',
        '        lda #<s_set_diff', '        sta ptr',
        '        lda #>s_set_diff', '        sta ptr+1',
        '        jsr print_str',
        '        lda #24', '        sta tx', '        lda #11', '        sta ty',
        '        lda diff_v', '        jsr print_num',
        '        lda #14', '        sta ty', '        lda #10', '        sta tx',
        '        lda #<s_set_sound', '        sta ptr',
        '        lda #>s_set_sound', '        sta ptr+1',
        '        jsr print_str',
        '        lda #24', '        sta tx', '        lda #14', '        sta ty',
        '        lda sound_on', '        jsr print_num',
        '        lda set_sel', '        asl a', '        asl a',
        '        clc', '        adc #8', '        sta ty',
        '        lda #7', '        sta tx',
        '        lda #62', '        sta tchar',
        '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
        '        jsr put_char',
        '        lda #20', '        sta ty',
        '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
        '        lda #<s_set_help', '        sta ptr',
        '        lda #>s_set_help', '        sta ptr+1',
        '        jsr print_center',
        'set_wait:',
        '        jsr wait_frame',
        ifKey('SPACE', 'set_done'),
        ifKey('Q', 'set_up'),
        ifKey('A', 'set_down'),
        ifKey('O', 'set_dec'),
        ifKey('P', 'set_inc'),
        '        jmp set_wait',
        'set_up:',
        '        lda set_sel', '        beq set_wait',
        '        dec set_sel', '        jmp set_draw',
        'set_down:',
        '        lda set_sel', '        cmp #2', '        bcs set_wait',
        '        inc set_sel', '        jmp set_draw',
        'set_inc:',
        '        lda set_sel', '        beq set_inc_speed',
        '        cmp #1', '        beq set_inc_diff',
        '        lda #1', '        sta sound_on', '        jmp set_draw',
        'set_inc_speed:',
        '        lda pace_v', '        cmp #2', '        bcc set_draw',
        '        dec pace_v', '        jmp set_draw',
        'set_inc_diff:',
        '        lda diff_v', '        cmp #5', '        bcs set_draw',
        '        inc diff_v', '        jmp set_draw',
        'set_dec:',
        '        lda set_sel', '        beq set_dec_speed',
        '        cmp #1', '        beq set_dec_diff',
        '        lda #0', '        sta sound_on', '        jmp set_draw',
        'set_dec_speed:',
        '        lda pace_v', '        cmp #10', '        bcs set_draw',
        '        inc pace_v', '        jmp set_draw',
        'set_dec_diff:',
        '        lda diff_v', '        cmp #1', '        bcc set_draw',
        '        dec diff_v', '        jmp set_draw',
        'set_done:',
        '        lda #' + (P.lives + 2), '        sec', '        sbc diff_v',
        '        sta lives',
        '        rts');
    }
    /* adatok */
    var rowLo = [], rowHi = [];
    for (var r = 0; r < 25; r++) {
      var a = 0x0400 + r * 40;
      rowLo.push(a & 0xFF); rowHi.push(a >> 8);
    }
    L('row_lo:', dbLines(rowLo), 'row_hi:', dbLines(rowHi),
      's_title: db ' + asmStr(P.title) + ',0',
      's_desc: db ' + asmStr(cleanText(desc, '', 38)) + ',0');
    controls.forEach(function (c, i) {
      L('s_ctrl' + i + ': db ' + asmStr(cleanText(c, '', 38)) + ',0');
    });
    L('s_start: db "SPACE/TUZ = INDITAS  RUN/STOP = KILEP",0',
      's_rh: db "RETROHUB C64 GEPI KOD + SID + SPRITE",0',
      's_win: db "NYERTEL! GRATULALOK",0',
      's_lose: db "VEGE A JATEKNAK",0',
      's_score: db "PONTSZAM:",0',
      's_again: db "SPACE = UJRA   RUN/STOP = KILEPES",0',
      's_hud_score: db "PONT",0',
      's_hud_lives: db "ELET",0',
      's_hud_time: db "IDO",0');
    if (G.sprites)
      ['  /\\  ', ' /  \\ ', '/_||_\\', '  ||  '].forEach(function (row, i) {
        L('s_sprite' + i + ': db ' + asmStr(row) + ',0');
      });
    if (G.loading) {
      (G._loadArt || []).forEach(function (row, i) {
        L('s_load' + i + ': db ' + asmStr(row) + ',0');
      });
      if (G.loading.text)
        L('s_loadtext: db ' + asmStr(G.loading.text) + ',0');
      L('s_loading: db "BETOLTES...",0');
    }
    if (G.settings)
      L('s_settings: db "BEALLITASOK",0',
        's_set_speed: db "SEBESSEG",0',
        's_set_diff: db "NEHEZSEG",0',
        's_set_sound: db "HANG",0',
        's_set_help: db "Q/A VALASZT  O/P ALLIT  SPACE INDIT",0',
        'set_sel: db 0');
    L('score: db 0', 'score_hi: db 0', 'lives: db 3',
      'time_sec: db 120', 'time_hi: db 0', 'frame_cnt: db 50',
      'pace_v: db 6', 'diff_v: db 2', 'sound_on: db ' + (P.sound ? 1 : 0), 'won: db 0');
    /* ---- SID + hardver sprite (C64 erősségek) ---- */
    L('sid_init:',
      '        ldx #24', '        lda #0',
      'sid_clr:', '        sta $d400,x', '        dex', '        bpl sid_clr',
      '        lda #$0f', '        sta $d418',
      '        lda #$00', '        sta $d405',
      '        lda #$f0', '        sta $d406',
      '        rts',
      'sid_off:',
      '        lda #0', '        sta $d404', '        sta $d418',
      '        rts',
      /* két nagyított sprite a cím-/végképernyőn: hajó + idegen.
         Adat $3000/$3040 (blokkok $C0/$C1), mutatók $07F8/$07F9.
         A cls felülírja a mutatókat, ezért minden show újraírja. */
      'sprite_show:',
      '        ldx #0',
      'spr_copy:',
      '        lda spr_data,x', '        sta $3000,x',
      '        inx', '        cpx #128', '        bne spr_copy',
      '        lda #$c0', '        sta $07f8',
      '        lda #$c1', '        sta $07f9',
      '        lda #48', '        sta $d000',
      '        lda #150', '        sta $d001',
      '        lda #16', '        sta $d002',
      '        lda #150', '        sta $d003',
      '        lda #$02', '        sta $d010',
      '        lda #$03', '        sta $d015', '        sta $d017', '        sta $d01d',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta $d027',
      '        lda #$' + vicCol(P.wall).toString(16), '        sta $d028',
      '        rts',
      'sprite_hide:',
      '        lda #0', '        sta $d015',
      '        rts',
      'spr_data:',
      dbLines([0, 24, 0, 0, 60, 0, 0, 60, 0, 0, 126, 0, 0, 90, 0, 0,
        255, 0, 0, 255, 0, 1, 255, 128, 35, 255, 196, 55, 255, 236, 31, 255,
        248, 15, 255, 240, 7, 255, 224, 3, 255, 192, 1, 189, 128, 1, 24, 128,
        0, 24, 0, 0, 36, 0, 0, 66, 0, 0, 129, 0, 1, 0, 128, 0,
        6, 0, 96, 3, 0, 192, 1, 129, 128, 0, 255, 0, 3, 255, 192, 7,
        255, 224, 14, 126, 112, 30, 126, 120, 31, 255, 248, 63, 255, 252, 55, 255,
        236, 54, 126, 108, 6, 0, 96, 15, 0, 240, 25, 129, 152, 16, 195, 8,
        48, 126, 12, 32, 60, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    return lines.join('\n');
  }

  function buildGame(P, desc, controls, body, extra, G) {
    G = G || gfxOpts(P.raw);
    var profile = C64_64K_PROFILE;
    var src = engineAsm(P, desc, controls, G) + '\n' + body +
      (extra ? '\n' + extra : '');
    var r = assemble(src, profile.org);
    if (r.end > profile.addressLimit)
      throw new Error('A váz nem fér a ' + profile.name + ' memóriájába (vége $' +
        r.end.toString(16) + ')');
    if (r.bytes.length > profile.machineCodeLimit)
      throw new Error('A váz gépi kódja túllépi a ' + profile.machineCodeLimit + ' bájtos korlátot');
    var prg = makePrg(r.bytes);
    return { kind: 'template', bytes: prg, prg: prg, size: prg.length,
             mcSize: r.bytes.length, asm: src, org: r.org, addressEnd: r.end,
             memory: profile.memory, profile: profile.name };
  }

  /* ---------------- rácsos játékok közös részei ---------------- */
  var TILECH = { '#':160, '.':46, ' ':32, 'E':5, 'K':11, 'D':4, 'T':20,
    'M':13, '$':36, '+':43, 'H':8, 'B':2, 'G':7, '*':42, '=':61,
    'S':19, 'F':6, 'W':23, 'R':18, 'O':15, 'A':1, 'C':3, 'P':16,
    'X':24, 'Y':25, 'Z':26, 'L':12, 'N':14, 'U':21, 'V':22, 'I':9,
    'J':10, 'Q':17, '0':48,'1':49,'2':50,'3':51,'4':52,'5':53,
    '6':54,'7':55,'8':56,'9':57, '-':45, '/':47, '|':93, '_':100,
    '^':30, '(':40, ')':41, '<':60, '>':62, '!':33, '?':63, '@':0 };
  function mazeRows(seed, w, h) {
    w = w || 32; h = h || 20;
    var rnd = seed || 12345;
    function next() { rnd = (rnd * 1103515245 + 12345) & 0x7FFFFFFF; return rnd >> 8; }
    var rows = [];
    for (var y = 0; y < h; y++) {
      var row = [];
      for (var x = 0; x < w; x++) {
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) row.push('#');
        else if (x % 2 === 0 && y % 2 === 0) row.push('#');
        else if ((x % 2 === 0 || y % 2 === 0) && next() % 100 < 38) row.push('#');
        else row.push('.');
      }
      rows.push(row);
    }
    rows[1][1] = ' '; rows[1][2] = '.'; rows[2][1] = '.';
    rows[h - 2][w - 2] = 'E'; rows[h - 2][w - 3] = '.';
    rows[1][w - 2] = '.'; rows[h - 2][1] = '.';
    return rows;
  }
  function mapDb(rows) {
    return rows.map(function (r) {
      return '        db ' + r.map(function (c) {
        return TILECH[c] !== undefined ? TILECH[c] : 32;
      }).join(',');
    }).join('\n');
  }
  /* térkép rajzolása: map_data 32x20, eltolás x=4,y=3 */
  function drawMapAsm(P, pointer, indirect) {
    pointer = pointer || 'map_data';
    var pointerAsm = indirect ? [
      '        lda ' + pointer, '        sta ptr',
      '        lda ' + pointer + '+1', '        sta ptr+1'
    ] : [
      '        lda #<' + pointer, '        sta ptr',
      '        lda #>' + pointer, '        sta ptr+1'
    ];
    return [
      'draw_map:',
      pointerAsm[0], pointerAsm[1], pointerAsm[2], pointerAsm[3],
      '        ldy #0',
      'dm_row:',
      '        sty cnt2', '        ldx #0',
      'dm_col:',
      '        stx cnt',
      '        txa', '        clc', '        adc #4', '        sta tx',
      '        lda cnt2', '        clc', '        adc #3', '        sta ty',
      '        ldy #0', '        lda (ptr),y', '        sta tchar',
      '        cmp #160', '        beq dm_wall',
      '        cmp #46', '        beq dm_dot',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jmp dm_put',
      'dm_wall:',
      '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
      '        jmp dm_put',
      'dm_dot:',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      'dm_put:',
      '        jsr put_char',
      '        inc ptr', '        bne dm_nocarry', '        inc ptr+1',
      'dm_nocarry:',
      '        ldx cnt', '        inx', '        cpx #32', '        bne dm_col',
      '        ldy cnt2', '        iny', '        cpy #20', '        bne dm_row',
      '        rts'
    ].join('\n');
  }
  /* játékos mozgása QAOP: px,py (térkép-koordináta), step_char, moved.
     block = tiltott karakterkódok listája (fal mindig tiltott). */
  function playerMoveAsm(block, prefix) {
    var p = prefix || 'pm';
    var lines = [
      p + '_move:',
      '        lda #0', '        sta moved',
      '        lda px', '        sta nx',
      '        lda py', '        sta ny',
      ifKey('Q', p + '_up'),
      ifKey('A', p + '_down'),
      ifKey('O', p + '_left'),
      ifKey('P', p + '_right'),
      '        rts',
      p + '_up:', '        dec ny', '        jmp ' + p + '_try',
      p + '_down:', '        inc ny', '        jmp ' + p + '_try',
      p + '_left:', '        dec nx', '        jmp ' + p + '_try',
      p + '_right:', '        inc nx',
      p + '_try:',
      '        lda nx', '        clc', '        adc #4', '        sta tx',
      '        lda ny', '        clc', '        adc #3', '        sta ty',
      '        jsr get_char', '        sta step_char',
      '        cmp #160', '        beq ' + p + '_no'
    ];
    (block || []).forEach(function (b) {
      lines.push('        cmp #' + b, '        beq ' + p + '_no');
    });
    lines.push(
      '        lda px', '        clc', '        adc #4', '        sta tx',
      '        lda py', '        clc', '        adc #3', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda nx', '        sta px',
      '        lda ny', '        sta py',
      '        lda #1', '        sta moved',
      p + '_no:',
      '        rts',
      'draw_player:',
      '        lda px', '        clc', '        adc #4', '        sta tx',
      '        lda py', '        clc', '        adc #3', '        sta ty',
      '        lda #0', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jmp put_char');
    return lines.join('\n');
  }
  /* szellem üldözés: gx,gy, under (alatta lévő karakter) */
  function ghostAsm(prefix, period, charCode, colorByte) {
    var p = prefix;
    return [
      p + '_step:',
      '        dec ' + p + '_cnt', '        bne ' + p + '_done',
      '        lda #' + period, '        sta ' + p + '_cnt',
      '        lda ' + p + 'x', '        sta nx',
      '        lda ' + p + 'y', '        sta ny',
      '        lda px', '        cmp ' + p + 'x',
      '        beq ' + p + '_vert',
      '        bcc ' + p + '_left',
      '        inc nx', '        jmp ' + p + '_try',
      p + '_left:', '        dec nx', '        jmp ' + p + '_try',
      p + '_vert:',
      '        lda py', '        cmp ' + p + 'y',
      '        beq ' + p + '_done',
      '        bcc ' + p + '_up',
      '        inc ny', '        jmp ' + p + '_try',
      p + '_up:', '        dec ny',
      p + '_try:',
      '        lda nx', '        clc', '        adc #4', '        sta tx',
      '        lda ny', '        clc', '        adc #3', '        sta ty',
      '        jsr get_char',
      '        cmp #160', '        beq ' + p + '_vert2',
      '        sta ' + p + '_newunder',
      '        lda ' + p + 'x', '        clc', '        adc #4', '        sta tx',
      '        lda ' + p + 'y', '        clc', '        adc #3', '        sta ty',
      '        lda ' + p + '_under', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda nx', '        sta ' + p + 'x',
      '        lda ny', '        sta ' + p + 'y',
      '        lda ' + p + '_newunder', '        sta ' + p + '_under',
      '        jmp ' + p + '_draw',
      p + '_vert2:',
      '        lda py', '        cmp ' + p + 'y', '        beq ' + p + '_done',
      '        lda ' + p + 'x', '        sta nx',
      '        lda ' + p + 'y', '        sta ny',
      '        bcc ' + p + '_up2',
      '        inc ny', '        jmp ' + p + '_try2',
      p + '_up2:', '        dec ny',
      p + '_try2:',
      '        lda nx', '        clc', '        adc #4', '        sta tx',
      '        lda ny', '        clc', '        adc #3', '        sta ty',
      '        jsr get_char',
      '        cmp #160', '        beq ' + p + '_done',
      '        sta ' + p + '_newunder',
      '        lda ' + p + 'x', '        clc', '        adc #4', '        sta tx',
      '        lda ' + p + 'y', '        clc', '        adc #3', '        sta ty',
      '        lda ' + p + '_under', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda nx', '        sta ' + p + 'x',
      '        lda ny', '        sta ' + p + 'y',
      '        lda ' + p + '_newunder', '        sta ' + p + '_under',
      p + '_draw:',
      '        lda ' + p + 'x', '        clc', '        adc #4', '        sta tx',
      '        lda ' + p + 'y', '        clc', '        adc #3', '        sta ty',
      '        lda #' + charCode, '        sta tchar',
      '        lda #$' + colorByte.toString(16), '        sta tcol',
      '        jsr put_char',
      p + '_done:',
      '        rts',
      p + 'x: db 30', p + 'y: db 1',
      p + '_under: db 46', p + '_newunder: db 46',
      p + '_cnt: db ' + period
    ].join('\n');
  }
  var GRID_VARS = ['px: db 1','py: db 1','nx: db 1','ny: db 1',
    'moved: db 0','step_char: db 32','need: db 0','have_key: db 0',
    'pace_cnt: db 1'].join('\n');

  function tplLabirintus(p) {
    var P = params(p, 'LABIRINTUS');
    var rows = mazeRows(1000 + P.difficulty * 777);
    var need = 0;
    rows.forEach(function (r) { r.forEach(function (c) { if (c === '.') need++; }); });
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_map', '        jsr draw_hud',
      '        lda #1', '        sta px', '        sta py',
      '        lda #30', '        sta gx', '        lda #1', '        sta gy',
      '        lda #46', '        sta g_under',
      '        lda #' + Math.min(255, need), '        sta need',
      '        jsr draw_player',
      'lab_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne lab_ghost',
      '        lda pace_v', '        sta pace_cnt',
      '        jsr pm_move',
      '        lda moved', '        beq lab_ghost',
      '        lda step_char', '        cmp #46', '        bne lab_exit',
      '        inc score', '        dec need',
      '        jsr beep_hit',
      'lab_exit:',
      '        lda step_char', '        cmp #5', '        bne lab_draw',
      '        lda need', '        beq win_game',
      'lab_draw:',
      '        jsr draw_player', '        jsr draw_hud',
      'lab_ghost:',
      '        jsr g_step',
      '        lda gx', '        cmp px', '        bne lab_loop',
      '        lda gy', '        cmp py', '        bne lab_loop',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        lda #1', '        sta px', '        sta py',
      '        lda #30', '        sta gx', '        lda #1', '        sta gy',
      '        jsr draw_map', '        jsr draw_player', '        jsr draw_hud',
      '        jmp lab_loop',
      drawMapAsm(P), playerMoveAsm([], 'pm'),
      ghostAsm('g', Math.max(6, 16 - P.difficulty * 2), 7, 0x32),
      GRID_VARS,
      'map_data:', mapDb(rows)
    ].join('\n');
    return buildGame(P, 'Gyujtsd a pontokat es erj a kijarathoz!',
      ['Q/A/O/P = MOZGAS', 'RUN/STOP = KILEPES'], body);
  }

  function tplPacman(p) {
    var P = params(p, 'PONTGYUJTO');
    var rows = mazeRows(4242 + P.difficulty * 131);
    [[2,2],[29,2],[2,17],[29,17]].forEach(function (q) {
      if (rows[q[1]][q[0]] !== '#') rows[q[1]][q[0]] = '*';
    });
    var need = 0;
    rows.forEach(function (r) { r.forEach(function (c) {
      if (c === '.' || c === '*') need++; }); });
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_map', '        jsr draw_hud',
      '        lda #1', '        sta px', '        sta py',
      '        lda #30', '        sta gx', '        lda #18', '        sta gy',
      '        lda #1', '        sta hx', '        lda #18', '        sta hy',
      '        lda #46', '        sta g_under', '        sta h_under',
      '        lda #' + Math.min(255, need), '        sta need',
      '        lda #0', '        sta power',
      '        jsr draw_player',
      'pac_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        lda power', '        beq pac_nopow', '        dec power',
      'pac_nopow:',
      '        dec pace_cnt', '        bne pac_ghosts',
      '        lda pace_v', '        sta pace_cnt',
      '        jsr pm_move',
      '        lda moved', '        beq pac_ghosts',
      '        lda step_char', '        cmp #46', '        beq pac_dot',
      '        cmp #42', '        beq pac_star',
      '        jmp pac_draw',
      'pac_dot:',
      '        inc score', '        dec need', '        jsr beep_hit',
      '        jmp pac_check',
      'pac_star:',
      '        lda score', '        clc', '        adc #5', '        sta score',
      '        dec need', '        lda #250', '        sta power',
      '        jsr beep_win',
      'pac_check:',
      '        lda need', '        beq win_game',
      'pac_draw:',
      '        jsr draw_player', '        jsr draw_hud',
      'pac_ghosts:',
      '        jsr g_step', '        jsr h_step',
      '        lda gx', '        cmp px', '        bne pac_hcheck',
      '        lda gy', '        cmp py', '        beq pac_caught',
      'pac_hcheck:',
      '        lda hx', '        cmp px', '        bne pac_loop',
      '        lda hy', '        cmp py', '        bne pac_loop',
      'pac_caught:',
      '        lda power', '        bne pac_eat',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        lda #1', '        sta px', '        sta py',
      '        jsr draw_map', '        jsr draw_player', '        jsr draw_hud',
      '        jmp pac_loop',
      'pac_eat:',
      '        lda score', '        clc', '        adc #10', '        sta score',
      '        lda #30', '        sta gx', '        lda #18', '        sta gy',
      '        lda #1', '        sta hx', '        lda #18', '        sta hy',
      '        jsr beep_win', '        jsr draw_hud',
      '        jmp pac_loop',
      drawMapAsm(P), playerMoveAsm([], 'pm'),
      ghostAsm('g', Math.max(7, 17 - P.difficulty * 2), 7, 0x32),
      ghostAsm('h', Math.max(9, 20 - P.difficulty * 2), 8, 0x33),
      GRID_VARS, 'power: db 0',
      'map_data:', mapDb(rows)
    ].join('\n');
    return buildGame(P, 'Edd meg a pontokat, keruld a szellemeket!',
      ['Q/A/O/P = MOZGAS', 'CSILLAG = ERO', 'RUN/STOP = KILEPES'], body);
  }

  function gridQuest(p, defTitle, desc, opts) {
    var P = params(p, defTitle);
    var rows = mazeRows(opts.seed + P.difficulty * 97);
    opts.place.forEach(function (q) {
      if (rows[q[1]][q[0]] === '#') rows[q[1]][q[0]] = ' ';
      rows[q[1]][q[0]] = q[2];
    });
    var treasures = opts.place.filter(function (q) { return q[2] === 'T'; }).length;
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_map', '        jsr draw_hud',
      '        lda #1', '        sta px', '        sta py',
      '        lda #30', '        sta gx', '        lda #18', '        sta gy',
      '        lda #46', '        sta g_under',
      '        lda #0', '        sta have_key', '        sta got',
      '        lda #' + treasures, '        sta need',
      '        jsr draw_player',
      'q_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne q_ghost',
      '        lda pace_v', '        sta pace_cnt',
      '        jsr pm_move',
      '        lda moved', '        beq q_ghost',
      '        lda step_char',
      '        cmp #11', '        beq q_key',
      '        cmp #20', '        beq q_treasure',
      '        cmp #36', '        beq q_coin',
      '        cmp #43', '        beq q_potion',
      '        cmp #24', '        beq q_trap',
      '        cmp #5', '        beq q_exit',
      '        jmp q_draw',
      'q_key:',
      '        lda #1', '        sta have_key', '        jsr beep_win',
      '        jmp q_draw',
      'q_treasure:',
      '        inc got',
      '        lda score', '        clc', '        adc #10', '        sta score',
      '        jsr beep_hit', '        jmp q_draw',
      'q_coin:',
      '        lda score', '        clc', '        adc #3', '        sta score',
      '        jsr beep_hit', '        jmp q_draw',
      'q_potion:',
      '        inc lives', '        jsr beep_win', '        jmp q_draw',
      'q_trap:',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        jmp q_draw',
      'q_exit:',
      '        lda got', '        cmp need', '        bcc q_draw',
      '        lda have_key', '        beq q_draw',
      '        jmp win_game',
      'q_draw:',
      '        jsr draw_player', '        jsr draw_hud',
      'q_ghost:',
      opts.monster ? '        jsr g_step' : '        nop',
      opts.monster ? [
        '        lda gx', '        cmp px', '        bne q_loop',
        '        lda gy', '        cmp py', '        bne q_loop',
        '        dec lives', '        jsr beep_bad',
        '        lda lives', '        beq lose_game',
        '        lda #1', '        sta px', '        sta py',
        '        jsr draw_map', '        jsr draw_player', '        jsr draw_hud'
      ].join('\n') : '        nop',
      '        jmp q_loop',
      drawMapAsm(P),
      /* ajtó (D=4) csak kulccsal nyílik: mozgás előtt ellenőrzés */
      playerMoveAsm([], 'pm').replace('pm_try:',
        ['pm_try:',
         '        lda nx', '        clc', '        adc #4', '        sta tx',
         '        lda ny', '        clc', '        adc #3', '        sta ty',
         '        jsr get_char', '        cmp #4', '        bne pm_try2',
         '        lda have_key', '        beq pm_no',
         'pm_try2:'].join('\n')),
      opts.monster ? ghostAsm('g', Math.max(8, 18 - P.difficulty * 2),
        opts.monsterChar || 13, 0x32) : '',
      GRID_VARS, 'got: db 0',
      'map_data:', mapDb(rows)
    ].join('\n');
    return buildGame(P, desc,
      ['Q/A/O/P = MOZGAS', 'K = KULCS  T = KINCS', 'RUN/STOP = KILEPES'], body);
  }
  function tplKaland(p) {
    return gridQuest(p, 'KALAND', 'Szerezd meg a kulcsot es a kincset!', {
      seed: 777, monster: true,
      place: [[15,2,'K'],[16,10,'D'],[28,18,'T'],[3,18,'$'],[28,2,'$']]
    });
  }
  function tplDungeon(p) {
    return gridQuest(p, 'KAZAMATA', 'Kincsek, csapdak es egy szorny!', {
      seed: 31337, monster: true,
      place: [[28,3,'T'],[3,19,'T'],[28,19,'T'],[16,11,'T'],[8,7,'T'],
              [12,5,'X'],[22,15,'X'],[6,13,'X'],[20,5,'+'],[10,17,'+'],
              [15,2,'K']]
    });
  }
  function tplRpg(p) {
    return gridQuest(p, 'HOS LEGENDAJA', 'Kincsek es szornyek varnak rad!', {
      seed: 999, monster: true, monsterChar: 13,
      place: [[28,18,'T'],[4,18,'T'],[15,2,'K'],[20,10,'+'],[8,15,'$']]
    });
  }

  function tplSokoban(p) {
    var P = params(p, 'DOBOZTOLAS');
    var rows = [];
    for (var y = 0; y < 20; y++) {
      var row = [];
      for (var x = 0; x < 32; x++)
        row.push(x === 0 || y === 0 || x === 31 || y === 19 ||
          (x === 10 && y > 3 && y < 10) || (x === 21 && y > 9 && y < 16)
          ? '#' : ' ');
      rows.push(row);
    }
    var boxes = [[8,5],[14,8],[20,12],[10,15]];
    var goals = [[28,3],[28,16],[3,16],[3,3]];
    boxes.forEach(function (b) { rows[b[1]][b[0]] = 'B'; });
    goals.forEach(function (g) { rows[g[1]][g[0]] = 'E'; });
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_map', '        jsr draw_hud',
      '        lda #16', '        sta px', '        lda #10', '        sta py',
      '        lda #0', '        sta on_goal',
      '        jsr draw_player',
      'sok_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      ifKey('R', 'game_start'),
      '        dec pace_cnt', '        bne sok_loop',
      '        lda pace_v', '        sta pace_cnt',
      '        lda #0', '        sta dx', '        sta dy',
      ifKey('Q', 'sok_up'),
      ifKey('A', 'sok_down'),
      ifKey('O', 'sok_left'),
      ifKey('P', 'sok_right'),
      '        jmp sok_loop',
      'sok_up:', '        lda #$ff', '        sta dy', '        jmp sok_try',
      'sok_down:', '        lda #1', '        sta dy', '        jmp sok_try',
      'sok_left:', '        lda #$ff', '        sta dx', '        jmp sok_try',
      'sok_right:', '        lda #1', '        sta dx',
      'sok_try:',
      '        lda px', '        clc', '        adc dx', '        sta nx',
      '        lda py', '        clc', '        adc dy', '        sta ny',
      '        lda nx', '        clc', '        adc #4', '        sta tx',
      '        lda ny', '        clc', '        adc #3', '        sta ty',
      '        jsr get_char', '        sta step_char',
      '        cmp #160', '        beq sok_loop',
      '        cmp #2', '        beq sok_push',
      '        jmp sok_move',
      'sok_push:',
      '        lda nx', '        clc', '        adc dx', '        sta bx',
      '        lda ny', '        clc', '        adc dy', '        sta by',
      '        lda bx', '        clc', '        adc #4', '        sta tx',
      '        lda by', '        clc', '        adc #3', '        sta ty',
      '        jsr get_char',
      '        cmp #160', '        beq sok_loop',
      '        cmp #2', '        beq sok_loop',
      '        sta beyond',
      '        lda bx', '        clc', '        adc #4', '        sta tx',
      '        lda by', '        clc', '        adc #3', '        sta ty',
      '        lda #2', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        jsr beep_hit',
      'sok_move:',
      '        lda px', '        clc', '        adc #4', '        sta tx',
      '        lda py', '        clc', '        adc #3', '        sta ty',
      '        lda under_p', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda step_char', '        cmp #2', '        bne sok_under',
      '        lda #32', '        sta under_p', '        jmp sok_set',
      'sok_under:',
      '        lda step_char', '        sta under_p',
      'sok_set:',
      '        lda nx', '        sta px',
      '        lda ny', '        sta py',
      '        inc score',
      '        jsr draw_player', '        jsr draw_hud',
      /* győzelem: mind a 4 célon doboz? célpozíciók ellenőrzése */
      '        lda #0', '        sta on_goal',
      goals.map(function (g) {
        return ['        lda #' + (g[0] + 4), '        sta tx',
          '        lda #' + (g[1] + 3), '        sta ty',
          '        jsr get_char', '        cmp #2', '        bne sok_next' + g[0] + '_' + g[1],
          '        inc on_goal',
          'sok_next' + g[0] + '_' + g[1] + ':'].join('\n');
      }).join('\n'),
      '        lda on_goal', '        cmp #4', '        bcs win_game',
      '        jmp sok_loop',
      drawMapAsm(P), playerMoveAsm([], 'pm'),
      GRID_VARS,
      'dx: db 0','dy: db 0','bx: db 0','by: db 0','beyond: db 32',
      'under_p: db 32','on_goal: db 0',
      'map_data:', mapDb(rows)
    ].join('\n');
    return buildGame(P, 'Told a dobozokat a celokra!',
      ['Q/A/O/P = MOZGAS/TOLAS', 'R = UJRA  RUN/STOP = KILEPES'], body);
  }

  /* ---------------- akció vázak ---------------- */
  function tplSnake(p) {
    var P = params(p, 'KIGYO');
    var target = clampInt(P.raw.target, 10, 3, 60);
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        jsr draw_border',
      '        lda #20', '        sta px', '        lda #12', '        sta py',
      '        lda #1', '        sta dx', '        lda #0', '        sta dy',
      '        lda #3', '        sta slen', '        sta grow',
      '        lda #0', '        sta eaten',
      '        ldx #0',
      'sn_init:',
      '        lda #20', '        sta body_x,x',
      '        lda #12', '        sta body_y,x',
      '        inx', '        cpx #64', '        bne sn_init',
      '        jsr place_food',
      'sn_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      ifKey('Q', 'sn_up'),
      ifKey('A', 'sn_down'),
      ifKey('O', 'sn_left'),
      ifKey('P', 'sn_right'),
      '        jmp sn_tick',
      'sn_up:', '        lda dy', '        cmp #1', '        beq sn_tick',
      '        lda #0', '        sta dx', '        lda #$ff', '        sta dy',
      '        jmp sn_tick',
      'sn_down:', '        lda dy', '        cmp #$ff', '        beq sn_tick',
      '        lda #0', '        sta dx', '        lda #1', '        sta dy',
      '        jmp sn_tick',
      'sn_left:', '        lda dx', '        cmp #1', '        beq sn_tick',
      '        lda #$ff', '        sta dx', '        lda #0', '        sta dy',
      '        jmp sn_tick',
      'sn_right:', '        lda dx', '        cmp #$ff', '        beq sn_tick',
      '        lda #1', '        sta dx', '        lda #0', '        sta dy',
      'sn_tick:',
      '        dec pace_cnt', '        bne sn_loop',
      '        lda pace_v', '        sta pace_cnt',
      /* farok törlése ha nem nő */
      '        lda grow', '        bne sn_grow',
      '        ldx slen', '        dex',
      '        lda body_x,x', '        sta tx',
      '        lda body_y,x', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        jmp sn_shift',
      'sn_grow:',
      '        dec grow',
      '        lda slen', '        cmp #63', '        bcs sn_shift',
      '        inc slen',
      'sn_shift:',
      '        ldx slen', '        dex',
      'sn_shift_l:',
      '        cpx #0', '        beq sn_head',
      '        dex',
      '        lda body_x,x', '        inx', '        sta body_x,x', '        dex',
      '        lda body_y,x', '        inx', '        sta body_y,x', '        dex',
      '        jmp sn_shift_l',
      'sn_head:',
      '        lda px', '        clc', '        adc dx', '        sta px',
      '        lda py', '        clc', '        adc dy', '        sta py',
      '        lda px', '        cmp #1', '        bcc sn_die',
      '        cmp #39', '        bcs sn_die',
      '        lda py', '        cmp #2', '        bcc sn_die',
      '        cmp #24', '        bcs sn_die',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        jsr get_char',
      '        cmp #42', '        beq sn_food',
      '        cmp #19', '        beq sn_die',
      '        jmp sn_draw',
      'sn_food:',
      '        inc eaten', '        inc score', '        inc grow', '        inc grow',
      '        jsr beep_hit', '        jsr place_food', '        jsr draw_hud',
      '        lda eaten', '        cmp #' + target, '        bcs win_game',
      '        jmp sn_draw',
      'sn_die:',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        jmp game_start',
      'sn_draw:',
      '        lda px', '        sta body_x', '        sta tx',
      '        lda py', '        sta body_y', '        sta ty',
      '        lda #19', '        sta tchar',
      '        lda #$35', '        sta tcol',
      '        jsr put_char',
      '        jmp sn_loop',
      'place_food:',
      '        jsr rnd', '        and #31', '        clc', '        adc #4', '        sta tx',
      '        jsr rnd', '        and #15', '        clc', '        adc #4', '        sta ty',
      '        jsr get_char', '        cmp #32', '        bne place_food',
      '        lda #42', '        sta tchar',
      '        lda #$32', '        sta tcol',
      '        jmp put_char',
      'draw_border:',
      '        ldx #0',
      'db_top:',
      '        stx tx', '        lda #1', '        sta ty',
      '        lda #160', '        sta tchar',
      '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
      '        jsr put_char',
      '        ldx tx', '        lda #24', '        sta ty',
      '        jsr put_char',
      '        ldx tx', '        inx', '        cpx #40', '        bne db_top',
      '        ldy #1',
      'db_side:',
      '        sty ty', '        lda #0', '        sta tx',
      '        lda #160', '        sta tchar',
      '        jsr put_char',
      '        lda #39', '        sta tx',
      '        jsr put_char',
      '        ldy ty', '        iny', '        cpy #25', '        bne db_side',
      '        rts',
      GRID_VARS,
      'dx: db 1','dy: db 0','slen: db 3','grow: db 0','eaten: db 0',
      'body_x: ds 64','body_y: ds 64'
    ].join('\n');
    return buildGame(P, 'Edd meg a csillagokat, nojj nagyra!',
      ['Q/A/O/P = IRANY', 'RUN/STOP = KILEPES'], body);
  }

  function tplBreakout(p) {
    var P = params(p, 'FALBONTO');
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        ldy #3',
      'br_rows:',
      '        sty ty', '        ldx #2',
      'br_cols:',
      '        stx tx',
      '        lda #160', '        sta tchar',
      '        tya', '        clc', '        adc #$30', '        sta tcol',
      '        jsr put_char',
      '        ldx tx', '        inx', '        inx', '        cpx #38', '        bcc br_cols',
      '        ldy ty', '        iny', '        cpy #9', '        bne br_rows',
      '        lda #108', '        sta bricks',
      '        lda #18', '        sta px',
      '        lda #20', '        sta bx', '        lda #20', '        sta by',
      '        lda #1', '        sta dx', '        lda #$ff', '        sta dy',
      '        jsr draw_paddle',
      'br_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne br_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      ifKey('O', 'br_left'),
      ifKey('P', 'br_right'),
      '        jmp br_ball',
      'br_left:',
      '        lda px', '        cmp #1', '        bcc br_ball',
      '        dec px', '        dec px', '        jsr draw_paddle',
      '        jmp br_ball',
      'br_right:',
      '        lda px', '        cmp #34', '        bcs br_ball',
      '        inc px', '        inc px', '        jsr draw_paddle',
      'br_ball:',
      '        lda bx', '        sta tx', '        lda by', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda bx', '        clc', '        adc dx', '        sta bx',
      '        lda by', '        clc', '        adc dy', '        sta by',
      '        lda bx', '        cmp #1', '        bcc br_flipx',
      '        cmp #39', '        bcs br_flipx',
      '        jmp br_y',
      'br_flipx:',
      '        lda dx', '        eor #$ff', '        clc', '        adc #1', '        sta dx',
      '        lda bx', '        clc', '        adc dx', '        sta bx',
      'br_y:',
      '        lda by', '        cmp #2', '        bcc br_flipy',
      '        cmp #23', '        beq br_paddle_check',
      '        cmp #24', '        bcs br_miss',
      '        jmp br_brick',
      'br_flipy:',
      '        lda #1', '        sta dy', '        lda #2', '        sta by',
      '        jmp br_brick',
      'br_paddle_check:',
      '        lda bx', '        cmp px', '        bcc br_miss',
      '        lda px', '        clc', '        adc #6', '        sta tmp',
      '        lda bx', '        cmp tmp', '        bcs br_miss',
      '        lda #$ff', '        sta dy', '        lda #22', '        sta by',
      '        jsr beep_hit',
      '        jmp br_draw',
      'br_miss:',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        lda #20', '        sta bx', '        lda #20', '        sta by',
      '        lda #$ff', '        sta dy',
      '        jsr draw_hud', '        jmp br_draw',
      'br_brick:',
      '        lda bx', '        sta tx', '        lda by', '        sta ty',
      '        jsr get_char',
      '        cmp #160', '        bne br_draw',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        inc score', '        dec bricks',
      '        jsr beep_hit', '        jsr draw_hud',
      '        lda dy', '        eor #$ff', '        clc', '        adc #1', '        sta dy',
      '        lda bricks', '        beq win_game',
      'br_draw:',
      '        lda bx', '        sta tx', '        lda by', '        sta ty',
      '        lda #15', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jsr put_char',
      '        jmp br_loop',
      'draw_paddle:',
      '        ldx #0',
      'dp_clear:',
      '        stx tx', '        lda #23', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        ldx tx', '        inx', '        cpx #40', '        bne dp_clear',
      '        ldx #0',
      'dp_draw:',
      '        txa', '        clc', '        adc px', '        sta tx',
      '        lda #23', '        sta ty',
      '        lda #160', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        inx', '        cpx #6', '        bne dp_draw',
      '        rts',
      GRID_VARS,
      'bx: db 20','by: db 20','dx: db 1','dy: db 255','bricks: db 108'
    ].join('\n');
    return buildGame(P, 'Bontsd le a falat a labdaval!',
      ['O/P = UTO MOZGATASA', 'RUN/STOP = KILEPES'], body);
  }

  function tplPlatform(p) {
    var P = params(p, 'PLATFORM');
    var o = optObj(p, ['instructions','collectibles','enemies','goal']);
    var G = gfxOpts(p);
    var goal = goalParse(o.goal);
    var starsNeed = goal && (goal.stars || goal.value) ?
      clampInt(goal.stars || goal.value, 6, 1, 20) : 6;
    var coinsOn = optOn(o.collectibles);
    var coinCount = coinsOn ? optNum(o.collectibles, 5, 1, 10) : 0;
    var enemiesOn = optOn(o.enemies);
    var enemyCount = enemiesOn ? optNum(o.enemies, 3, 1, 6) : 0;
    var instr = optOn(o.instructions) ?
      cleanText(typeof o.instructions === 'string' ? o.instructions :
        'GYUJTS CSILLAGOT, ERJ A ZASZLOHOZ', '', 38) : '';
    var plats = [[2,21,36],[4,17,8],[14,14,8],[24,17,7],[8,10,7],[19,7,7],[4,4,6],[28,4,8]];
    var stars = [[6,16],[17,13],[27,16],[11,9],[22,6],[6,3],[31,3],[20,20]];
    var coins = [[9,16],[20,13],[5,9],[25,6],[32,16],[15,20],[30,3],[7,3],[18,6],[26,20]];
    var lines = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud'
    ];
    plats.forEach(function (pl) {
      lines.push(
        '        ldx #0',
        'pl_' + pl[0] + '_' + pl[1] + ':',
        '        txa', '        clc', '        adc #' + pl[0], '        sta tx',
        '        lda #' + pl[1], '        sta ty',
        '        lda #160', '        sta tchar',
        '        lda #$' + vicCol(P.ground).toString(16), '        sta tcol',
        '        jsr put_char',
        '        inx', '        cpx #' + pl[2],
        '        bne pl_' + pl[0] + '_' + pl[1]);
    });
    stars.slice(0, Math.max(starsNeed, 6)).forEach(function (s) {
      lines.push('        lda #' + s[0], '        sta tx',
        '        lda #' + s[1], '        sta ty',
        '        lda #42', '        sta tchar',
        '        lda #$07', '        sta tcol', '        jsr put_char');
    });
    coins.slice(0, coinCount).forEach(function (s) {
      lines.push('        lda #' + s[0], '        sta tx',
        '        lda #' + s[1], '        sta ty',
        '        lda #36', '        sta tchar',
        '        lda #$37', '        sta tcol', '        jsr put_char');
    });
    lines.push(
      '        lda #36', '        sta tx', '        lda #3', '        sta ty',
      '        lda #6', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        lda #36', '        sta tx', '        lda #2', '        sta ty',
      '        lda #16', '        sta tchar', '        jsr put_char');
    if (instr)
      lines.push('        lda #1', '        sta ty',
        '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
        '        lda #<s_instr', '        sta ptr',
        '        lda #>s_instr', '        sta ptr+1',
        '        jsr print_center');
    lines.push(
      '        lda #3', '        sta px', '        lda #20', '        sta py',
      '        lda #0', '        sta vy', '        sta stars_got', '        sta coins_got',
      '        jsr draw_hero',
      'pf_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne pf_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      '        lda #0', '        sta dx',
      ifKey('O', 'pf_left'),
      ifKey('P', 'pf_right'),
      '        jmp pf_vert',
      'pf_left:', '        lda #$ff', '        sta dx', '        jmp pf_vert',
      'pf_right:', '        lda #1', '        sta dx',
      'pf_vert:',
      /* talaj ellenőrzés */
      '        lda px', '        sta tx',
      '        lda py', '        clc', '        adc #1', '        sta ty',
      '        jsr get_char', '        sta ground_ch',
      ifKey('Q', 'pf_jump'),
      '        jmp pf_gravity',
      'pf_jump:',
      '        lda ground_ch', '        cmp #160', '        bne pf_gravity',
      '        lda #$fd', '        sta vy', '        jsr beep_hit',
      'pf_gravity:',
      '        lda vy', '        cmp #3', '        bcs pf_move',
      '        inc vy',
      'pf_move:',
      /* régi hely törlése */
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda under_p', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda px', '        clc', '        adc dx', '        sta px',
      '        lda px', '        cmp #1', '        bcc pf_clamp_l',
      '        cmp #39', '        bcc pf_y',
      '        lda #38', '        sta px', '        jmp pf_y',
      'pf_clamp_l:', '        lda #1', '        sta px',
      'pf_y:',
      '        lda py', '        clc', '        adc vy', '        sta ny',
      '        lda vy', '        bmi pf_up',
      /* esés: platformra érkezés */
      '        lda px', '        sta tx', '        lda ny', '        sta ty',
      '        jsr get_char', '        cmp #160', '        beq pf_land',
      '        lda ny', '        sta py',
      '        lda py', '        cmp #24', '        bcc pf_pick',
      '        lda #20', '        sta py', '        lda #0', '        sta vy',
      '        jmp pf_pick',
      'pf_land:',
      '        lda #0', '        sta vy',
      '        jmp pf_pick',
      'pf_up:',
      '        lda ny', '        cmp #2', '        bcs pf_up_ok',
      '        lda #2', '        sta ny', '        lda #0', '        sta vy',
      'pf_up_ok:',
      '        lda px', '        sta tx', '        lda ny', '        sta ty',
      '        jsr get_char', '        cmp #160', '        beq pf_bump',
      '        lda ny', '        sta py',
      '        jmp pf_pick',
      'pf_bump:',
      '        lda #1', '        sta vy',
      'pf_pick:',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        jsr get_char', '        sta under_p',
      '        cmp #42', '        beq pf_star',
      '        cmp #36', '        beq pf_coin',
      '        cmp #6', '        beq pf_flag',
      '        jmp pf_enemies',
      'pf_star:',
      '        inc stars_got', '        inc score',
      '        lda #32', '        sta under_p',
      '        jsr beep_hit', '        jsr draw_hud',
      '        jmp pf_enemies',
      'pf_coin:',
      '        inc coins_got',
      '        lda score', '        clc', '        adc #3', '        sta score',
      '        lda #32', '        sta under_p',
      '        jsr beep_hit', '        jsr draw_hud',
      '        jmp pf_enemies',
      'pf_flag:',
      '        lda stars_got', '        cmp #' + starsNeed, '        bcs win_game',
      '        jmp pf_enemies',
      'pf_enemies:');
    if (enemiesOn) {
      for (var ei = 0; ei < enemyCount; ei++) {
        var ex = [10, 24, 16, 30, 6, 20][ei], ey = [20, 20, 13, 16, 16, 6][ei];
        lines.push(
          '        dec e' + ei + '_cnt', '        bne pf_e' + ei + '_check',
          '        lda #12', '        sta e' + ei + '_cnt',
          '        lda e' + ei + 'x', '        sta tx',
          '        lda #' + ey, '        sta ty',
          '        lda #32', '        sta tchar',
          '        lda #$71', '        sta tcol',
          '        jsr put_char',
          '        lda e' + ei + 'x', '        clc', '        adc e' + ei + 'd',
          '        sta e' + ei + 'x',
          '        cmp #' + (ex - 4), '        bcc pf_e' + ei + '_flip',
          '        cmp #' + (ex + 5), '        bcc pf_e' + ei + '_draw',
          'pf_e' + ei + '_flip:',
          '        lda e' + ei + 'd', '        eor #$ff', '        clc', '        adc #1',
          '        sta e' + ei + 'd',
          'pf_e' + ei + '_draw:',
          '        lda e' + ei + 'x', '        sta tx',
          '        lda #' + ey, '        sta ty',
          '        lda #13', '        sta tchar',
          '        lda #$32', '        sta tcol',
          '        jsr put_char',
          'pf_e' + ei + '_check:',
          '        lda px', '        cmp e' + ei + 'x', '        bne pf_e' + ei + '_done',
          '        lda py', '        cmp #' + ey, '        bne pf_e' + ei + '_done',
          '        lda vy', '        cmp #1', '        bcs pf_e' + ei + '_stomp',
          '        dec lives', '        jsr beep_bad',
          '        lda lives', '        beq lose_game',
          '        lda #3', '        sta px', '        lda #20', '        sta py',
          '        jsr draw_hud',
          '        jmp pf_e' + ei + '_done',
          'pf_e' + ei + '_stomp:',
          '        lda score', '        clc', '        adc #5', '        sta score',
          '        lda #$fc', '        sta vy',
          '        lda #2', '        sta e' + ei + 'x',
          '        jsr beep_win', '        jsr draw_hud',
          'pf_e' + ei + '_done:');
      }
    }
    lines.push(
      '        jsr draw_hero',
      '        jmp pf_loop',
      'draw_hero:',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      G.sprites ?
        ['        lda frame_cnt', '        and #8', '        beq dh_a',
         '        lda #8', '        sta tchar', '        jmp dh_put',
         'dh_a:', '        lda #1', '        sta tchar', 'dh_put:'].join('\n') :
        '        lda #1\n        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jmp put_char',
      GRID_VARS,
      'dx: db 0','vy: db 0','ground_ch: db 32','under_p: db 32',
      'stars_got: db 0','coins_got: db 0');
    if (instr) lines.push('s_instr: db ' + asmStr(instr) + ',0');
    if (enemiesOn)
      for (var ej = 0; ej < enemyCount; ej++)
        lines.push('e' + ej + 'x: db ' + [10,24,16,30,6,20][ej],
          'e' + ej + 'd: db 1', 'e' + ej + '_cnt: db 12');
    return buildGame(P, 'Ugralj, gyujts csillagot, erj a zaszlohoz!',
      ['O/P = MOZGAS  Q = UGRAS', 'RUN/STOP = KILEPES'], lines.join('\n'), null, G);
  }

  function tplDonkey(p) {
    var P = params(p, 'HORDOS');
    var body = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud'
    ];
    [[2,21,36],[4,16,30],[6,11,30],[4,6,30]].forEach(function (pl, i) {
      body.push('        ldx #0',
        'dk_pl' + i + ':',
        '        txa', '        clc', '        adc #' + pl[0], '        sta tx',
        '        lda #' + pl[1], '        sta ty',
        '        lda #160', '        sta tchar',
        '        lda #$' + vicCol(P.ground).toString(16), '        sta tcol',
        '        jsr put_char',
        '        inx', '        cpx #' + pl[2], '        bne dk_pl' + i);
    });
    [[32,17],[8,12],[32,7]].forEach(function (ld, i) {
      for (var k = 0; k < 5; k++)
        body.push('        lda #' + ld[0], '        sta tx',
          '        lda #' + (ld[1] + k), '        sta ty',
          '        lda #8', '        sta tchar',
          '        lda #$37', '        sta tcol', '        jsr put_char');
    });
    body.push(
      '        lda #6', '        sta tx', '        lda #5', '        sta ty',
      '        lda #6', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        lda #3', '        sta px', '        lda #20', '        sta py',
      '        lda #34', '        sta bx', '        lda #5', '        sta by',
      '        lda #$ff', '        sta bd',
      '        jsr draw_hero2',
      'dk_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne dk_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda under_p', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      ifKey('O', 'dk_left'),
      ifKey('P', 'dk_right'),
      ifKey('Q', 'dk_up'),
      ifKey('A', 'dk_down'),
      '        jmp dk_barrel',
      'dk_left:', '        dec px', '        jmp dk_clamp',
      'dk_right:', '        inc px', '        jmp dk_clamp',
      'dk_up:',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        jsr get_char', '        cmp #8', '        bne dk_barrel',
      '        dec py', '        jmp dk_clamp',
      'dk_down:',
      '        lda px', '        sta tx',
      '        lda py', '        clc', '        adc #1', '        sta ty',
      '        jsr get_char', '        cmp #8', '        bne dk_barrel',
      '        inc py', '        jmp dk_clamp',
      'dk_clamp:',
      '        lda px', '        cmp #1', '        bcs dk_c2',
      '        lda #1', '        sta px',
      'dk_c2:',
      '        lda px', '        cmp #39', '        bcc dk_c3',
      '        lda #38', '        sta px',
      'dk_c3:',
      '        lda py', '        cmp #2', '        bcs dk_c4',
      '        lda #2', '        sta py',
      'dk_c4:',
      '        lda py', '        cmp #21', '        bcc dk_barrel',
      '        lda #20', '        sta py',
      'dk_barrel:',
      '        lda bx', '        sta tx', '        lda by', '        sta ty',
      '        lda b_under', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda bx', '        clc', '        adc bd', '        sta bx',
      '        lda bx', '        cmp #3', '        bcc dk_bfall',
      '        cmp #37', '        bcs dk_bfall',
      '        jmp dk_bdraw',
      'dk_bfall:',
      '        lda bd', '        eor #$ff', '        clc', '        adc #1', '        sta bd',
      '        lda by', '        clc', '        adc #5', '        sta by',
      '        cmp #21', '        bcc dk_bdraw',
      '        lda #34', '        sta bx', '        lda #5', '        sta by',
      '        lda #$ff', '        sta bd',
      '        inc score', '        jsr draw_hud',
      'dk_bdraw:',
      '        lda bx', '        sta tx', '        lda by', '        sta ty',
      '        jsr get_char', '        sta b_under',
      '        lda #15', '        sta tchar',
      '        lda #$39', '        sta tcol',
      '        jsr put_char',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        jsr get_char', '        sta under_p',
      '        cmp #6', '        beq win_game',
      '        jsr draw_hero2',
      '        lda bx', '        cmp px', '        bne dk_loop',
      '        lda by', '        cmp py', '        bne dk_loop',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        lda #3', '        sta px', '        lda #20', '        sta py',
      '        jsr draw_hud',
      '        jmp dk_loop',
      'draw_hero2:',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda #1', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jmp put_char',
      GRID_VARS,
      'bx: db 34','by: db 5','bd: db 255','under_p: db 32','b_under: db 32'
    );
    return buildGame(P, 'Masz fel a letrakon, keruld a hordot!',
      ['O/P = MOZGAS  Q/A = LETRA', 'RUN/STOP = KILEPES'], body.join('\n'));
  }

  function tplGalaga(p) {
    var P = params(p, 'URFLOTTA');
    var o = optObj(p, ['twoPlayer','bonusLevel','coins','shop','wavePattern']);
    var G = gfxOpts(p);
    var twoP = optOn(o.twoPlayer);
    var bonus = optOn(o.bonusLevel) ? optNum(o.bonusLevel, 1, 1, 3) : 0;
    var coinsOn = optOn(o.coins);
    var shopOn = optOn(o.shop);
    var wave = typeof o.wavePattern === 'string' ?
      o.wavePattern.toLowerCase() : '';
    if (['sine','zigzag','dive','swarm'].indexOf(wave) < 0) wave = '';
    var rowsN = clampInt(P.raw.rows, 3, 1, 5);
    var colsN = clampInt(P.raw.cols, 8, 4, 10);
    var total = rowsN * colsN;
    var L = [
      'game_start:',
      '        lda #0', '        sta wave_no', '        sta coins_v',
      '        sta rapid', '        sta shield',
      'gal_wave:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #' + total, '        sta aliens_left',
      '        lda #6', '        sta fleet_x', '        lda #3', '        sta fleet_y',
      '        lda #1', '        sta fleet_d',
      '        lda #20', '        sta px',
      twoP ? '        lda #12\n        sta p2x' : '        nop',
      '        lda #0', '        sta bullet_on', '        sta abullet_on',
      '        sta coin_on',
      '        jsr draw_fleet', '        jsr draw_ship',
      twoP ? '        jsr draw_ship2' : '        nop',
      'gal_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      shopOn ? ifKey('RETURN', 'gal_shop') : '        nop',
      '        dec pace_cnt', '        bne gal_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      ifKey('O', 'gal_left'),
      ifKey('P', 'gal_right'),
      '        jmp gal_fire',
      'gal_left:',
      '        lda px', '        cmp #2', '        bcc gal_fire',
      '        dec px', '        jsr draw_ship', '        jmp gal_fire',
      'gal_right:',
      '        lda px', '        cmp #37', '        bcs gal_fire',
      '        inc px', '        jsr draw_ship',
      'gal_fire:',
      ifKey('SPACE', 'gal_shoot'),
      '        jmp gal_p2',
      'gal_shoot:',
      '        lda bullet_on', '        bne gal_p2',
      '        lda px', '        sta bullet_x',
      '        lda #21', '        sta bullet_y',
      '        lda #1', '        sta bullet_on',
      '        jsr beep_hit',
      'gal_p2:'
    ];
    if (twoP) L.push(
      ifKey('4', 'gal_p2_left'),
      ifKey('6', 'gal_p2_right'),
      '        jmp gal_bullet',
      'gal_p2_left:',
      '        lda p2x', '        cmp #2', '        bcc gal_bullet',
      '        dec p2x', '        jsr draw_ship2', '        jmp gal_bullet',
      'gal_p2_right:',
      '        lda p2x', '        cmp #37', '        bcs gal_bullet',
      '        inc p2x', '        jsr draw_ship2');
    L.push(
      'gal_bullet:',
      '        lda bullet_on', '        beq gal_abullet',
      '        lda bullet_x', '        sta tx',
      '        lda bullet_y', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        dec bullet_y',
      '        lda bullet_y', '        cmp #2', '        bcc gal_bullet_off',
      '        lda bullet_x', '        sta tx',
      '        lda bullet_y', '        sta ty',
      '        jsr get_char',
      '        cmp #24', '        beq gal_kill',
      '        lda #93', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jsr put_char',
      '        jmp gal_abullet',
      'gal_bullet_off:',
      '        lda #0', '        sta bullet_on',
      '        jmp gal_abullet',
      'gal_kill:',
      '        lda #0', '        sta bullet_on',
      '        lda bullet_x', '        sta tx',
      '        lda bullet_y', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        dec aliens_left',
      '        lda wave_no', '        bne gal_kill_bonus',
      '        inc score', '        inc score',
      '        jmp gal_kill_coin',
      'gal_kill_bonus:',
      '        lda score', '        clc', '        adc #4', '        sta score',
      'gal_kill_coin:',
      coinsOn ? [
        '        lda bullet_x', '        sta coin_x',
        '        lda bullet_y', '        sta coin_y',
        '        lda #1', '        sta coin_on'
      ].join('\n') : '        nop',
      '        jsr beep_win', '        jsr draw_hud',
      '        lda aliens_left', '        bne gal_abullet',
      bonus ? [
        '        lda wave_no', '        cmp #' + bonus, '        bcs win_game',
        '        inc wave_no',
        '        jmp gal_wave'
      ].join('\n') : '        jmp win_game',
      'gal_abullet:',
      '        lda abullet_on', '        bne gal_ab_move',
      '        jsr rnd', '        and #15', '        cmp #3', '        bcs gal_coin',
      '        lda fleet_x', '        clc', '        adc #8', '        sta abullet_x',
      '        lda fleet_y', '        clc', '        adc #' + (rowsN * 2), '        sta abullet_y',
      '        lda #1', '        sta abullet_on',
      '        jmp gal_coin',
      'gal_ab_move:',
      '        lda abullet_x', '        sta tx',
      '        lda abullet_y', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        inc abullet_y',
      '        lda abullet_y', '        cmp #23', '        bcs gal_ab_off',
      '        cmp #22', '        bne gal_ab_draw',
      '        lda abullet_x', '        cmp px', '        beq gal_hit',
      twoP ? '        cmp p2x\n        beq gal_hit' : '        nop',
      'gal_ab_draw:',
      '        lda abullet_x', '        sta tx',
      '        lda abullet_y', '        sta ty',
      '        lda #46', '        sta tchar',
      '        lda #$32', '        sta tcol',
      '        jsr put_char',
      '        jmp gal_coin',
      'gal_ab_off:',
      '        lda #0', '        sta abullet_on',
      '        jmp gal_coin',
      'gal_hit:',
      '        lda #0', '        sta abullet_on',
      '        lda shield', '        beq gal_hit_real',
      '        lda #0', '        sta shield',
      '        jsr beep_hit', '        jmp gal_coin',
      'gal_hit_real:',
      '        dec lives', '        jsr beep_bad', '        jsr draw_hud',
      '        lda lives', '        beq lose_game',
      'gal_coin:');
    if (coinsOn) L.push(
      '        lda coin_on', '        beq gal_fleet',
      '        lda coin_x', '        sta tx',
      '        lda coin_y', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        inc coin_y',
      '        lda coin_y', '        cmp #23', '        bcs gal_coin_off',
      '        cmp #22', '        bne gal_coin_draw',
      '        lda coin_x', '        cmp px', '        bne gal_coin_draw',
      '        inc coins_v',
      '        lda score', '        clc', '        adc #5', '        sta score',
      '        jsr beep_win', '        jsr draw_hud',
      '        jmp gal_coin_off',
      'gal_coin_draw:',
      '        lda coin_x', '        sta tx',
      '        lda coin_y', '        sta ty',
      '        lda #36', '        sta tchar',
      '        lda #$37', '        sta tcol',
      '        jsr put_char',
      '        jmp gal_fleet',
      'gal_coin_off:',
      '        lda #0', '        sta coin_on');
    L.push(
      'gal_fleet:',
      '        dec fleet_cnt', '        bne gal_loop_jmp',
      '        lda #' + Math.max(8, 22 - P.difficulty * 3), '        sta fleet_cnt',
      '        jsr erase_fleet');
    if (wave === 'sine' || wave === 'zigzag') L.push(
      '        lda fleet_y', '        eor #1', '        sta fleet_y');
    if (wave === 'dive' || wave === 'swarm') L.push(
      '        inc fleet_y',
      '        lda fleet_y', '        cmp #14', '        bcc gal_fleet_x',
      '        lda #3', '        sta fleet_y');
    L.push(
      'gal_fleet_x:',
      '        lda fleet_x', '        clc', '        adc fleet_d', '        sta fleet_x',
      '        cmp #2', '        bcc gal_fleet_flip',
      '        cmp #' + (38 - colsN * 3), '        bcc gal_fleet_draw',
      'gal_fleet_flip:',
      '        lda fleet_d', '        eor #$ff', '        clc', '        adc #1',
      '        sta fleet_d',
      '        inc fleet_y',
      '        lda fleet_y', '        cmp #16', '        bcs lose_game',
      'gal_fleet_draw:',
      '        jsr draw_fleet',
      'gal_loop_jmp:',
      '        jmp gal_loop');
    if (shopOn) L.push(
      'gal_shop:',
      '        jsr cls_bg',
      '        lda #5', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #<s_shop', '        sta ptr',
      '        lda #>s_shop', '        sta ptr+1',
      '        jsr print_center',
      '        lda #9', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_shop1', '        sta ptr',
      '        lda #>s_shop1', '        sta ptr+1',
      '        jsr print_center',
      '        lda #12', '        sta ty',
      '        lda #<s_shop2', '        sta ptr',
      '        lda #>s_shop2', '        sta ptr+1',
      '        jsr print_center',
      '        lda #15', '        sta ty',
      '        lda #<s_shop3', '        sta ptr',
      '        lda #>s_shop3', '        sta ptr+1',
      '        jsr print_center',
      '        lda #19', '        sta ty',
      '        lda #<s_shop_back', '        sta ptr',
      '        lda #>s_shop_back', '        sta ptr+1',
      '        jsr print_center',
      'shop_wait:',
      '        jsr wait_frame',
      ifKey('SPACE', 'gal_wave_resume'),
      ifKey('1', 'shop_life'),
      ifKey('2', 'shop_rapid'),
      ifKey('3', 'shop_shield'),
      '        jmp shop_wait',
      'shop_life:',
      '        jsr shop_pay', '        bcc shop_wait',
      '        inc lives', '        jmp gal_wave_resume',
      'shop_rapid:',
      '        jsr shop_pay', '        bcc shop_wait',
      '        lda #1', '        sta rapid', '        jmp gal_wave_resume',
      'shop_shield:',
      '        jsr shop_pay', '        bcc shop_wait',
      '        lda #1', '        sta shield',
      'gal_wave_resume:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        jsr draw_fleet', '        jsr draw_ship',
      twoP ? '        jsr draw_ship2' : '        nop',
      '        jmp gal_loop',
      'shop_pay:',
      coinsOn ? [
        '        lda coins_v', '        cmp #3', '        bcc shop_no',
        '        sec', '        sbc #3', '        sta coins_v',
        '        sec', '        rts',
        'shop_no:', '        clc', '        rts'
      ].join('\n') : [
        '        lda score', '        cmp #10', '        bcc shop_no',
        '        sec', '        sbc #10', '        sta score',
        '        sec', '        rts',
        'shop_no:', '        clc', '        rts'
      ].join('\n'));
    L.push(
      'draw_fleet:',
      '        ldy #0',
      'df_row:',
      '        sty cnt2', '        ldx #0',
      'df_col:',
      '        stx cnt',
      '        txa', '        asl a', '        clc', '        adc cnt',
      '        clc', '        adc fleet_x', '        sta tx',
      '        lda cnt2', '        asl a', '        clc', '        adc fleet_y',
      '        sta ty',
      '        jsr get_char', '        cmp #32', '        bne df_skip',
      '        lda #24', '        sta tchar',
      '        lda cnt2', '        clc', '        adc #$32', '        sta tcol',
      '        jsr put_char',
      'df_skip:',
      '        ldx cnt', '        inx', '        cpx #' + colsN, '        bne df_col',
      '        ldy cnt2', '        iny', '        cpy #' + rowsN, '        bne df_row',
      '        rts',
      'erase_fleet:',
      '        ldy #0',
      'ef_row:',
      '        sty cnt2', '        ldx #0',
      'ef_col:',
      '        stx cnt',
      '        txa', '        asl a', '        clc', '        adc cnt',
      '        clc', '        adc fleet_x', '        sta tx',
      '        lda cnt2', '        asl a', '        clc', '        adc fleet_y',
      '        sta ty',
      '        jsr get_char', '        cmp #24', '        bne ef_skip',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      'ef_skip:',
      '        ldx cnt', '        inx', '        cpx #' + colsN, '        bne ef_col',
      '        ldy cnt2', '        iny', '        cpy #' + rowsN, '        bne ef_row',
      '        rts',
      'draw_ship:',
      '        ldx #0',
      'ds_clear:',
      '        stx tx', '        lda #22', '        sta ty',
      '        jsr get_char', '        cmp #1', '        bne ds_skip',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      'ds_skip:',
      '        ldx tx', '        inx', '        cpx #40', '        bne ds_clear',
      G.sprites ? [
        '        lda px', '        sec', '        sbc #1', '        sta tx',
        '        lda #22', '        sta ty',
        '        lda #60', '        sta tchar',
        '        lda #$33', '        sta tcol', '        jsr put_char',
        '        lda px', '        clc', '        adc #1', '        sta tx',
        '        lda #62', '        sta tchar', '        jsr put_char'
      ].join('\n') : '        nop',
      '        lda px', '        sta tx', '        lda #22', '        sta ty',
      '        lda #1', '        sta tchar',
      '        lda #$33', '        sta tcol',
      '        jmp put_char');
    if (twoP) L.push(
      'draw_ship2:',
      '        lda p2x', '        sta tx', '        lda #22', '        sta ty',
      '        lda #2', '        sta tchar',
      '        lda #$35', '        sta tcol',
      '        jmp put_char');
    L.push(
      GRID_VARS,
      'p2x: db 12','fleet_x: db 6','fleet_y: db 3','fleet_d: db 1',
      'fleet_cnt: db 20','aliens_left: db 24','wave_no: db 0',
      'bullet_on: db 0','bullet_x: db 0','bullet_y: db 0',
      'abullet_on: db 0','abullet_x: db 0','abullet_y: db 0',
      'coin_on: db 0','coin_x: db 0','coin_y: db 0','coins_v: db 0',
      'rapid: db 0','shield: db 0');
    if (shopOn) L.push(
      's_shop: db "BOLT",0',
      's_shop1: db "1 = EXTRA ELET",0',
      's_shop2: db "2 = GYORS TUZ",0',
      's_shop3: db "3 = PAJZS",0',
      's_shop_back: db "SPACE = VISSZA",0');
    return buildGame(P, 'Lodd le az idegen flottat!',
      ['O/P = MOZGAS  SPACE = TUZ',
       twoP ? 'P2: 4/6 = MOZGAS' : 'RUN/STOP = KILEPES',
       shopOn ? 'RETURN = BOLT' : 'RUN/STOP = KILEPES'],
      L.join('\n'), null, G);
  }

  function tplAutos(p) {
    var P = params(p, 'AUTOS');
    var o = optObj(p, ['splitScreen']);
    var split = splitParse(o.splitScreen);
    var dist = clampInt(P.raw.distance, 60, 20, 250);
    var L = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #0', '        sta scroll', '        sta dist_v',
      '        sta dist2', '        sta speed_v', '        sta speed2',
      '        lda #20', '        sta px',
      '        lda #10', '        sta p2x',
      '        lda #30', '        sta p2view_x',
      'auto_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne auto_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      ifKey('Q', 'auto_gas'),
      ifKey('A', 'auto_brake'),
      '        jmp auto_steer',
      'auto_gas:',
      '        lda speed_v', '        cmp #9', '        bcs auto_steer',
      '        inc speed_v', '        jmp auto_steer',
      'auto_brake:',
      '        lda speed_v', '        beq auto_steer',
      '        dec speed_v',
      'auto_steer:',
      ifKey('O', 'auto_left'),
      ifKey('P', 'auto_right'),
      '        jmp auto_p2',
      'auto_left:', '        dec px', '        jmp auto_p2',
      'auto_right:', '        inc px',
      'auto_p2:'
    ];
    if (split) L.push(
      ifKey('8', 'auto_p2_gas'),
      ifKey('5', 'auto_p2_brake'),
      ifKey('4', 'auto_p2_left'),
      ifKey('6', 'auto_p2_right'),
      '        jmp auto_move',
      'auto_p2_gas:',
      '        lda speed2', '        cmp #9', '        bcs auto_move',
      '        inc speed2', '        jmp auto_move',
      'auto_p2_brake:',
      '        lda speed2', '        beq auto_move',
      '        dec speed2', '        jmp auto_move',
      'auto_p2_left:', '        dec p2x', '        jmp auto_move',
      'auto_p2_right:', '        inc p2x');
    L.push(
      'auto_move:',
      '        lda scroll', '        clc', '        adc speed_v', '        sta scroll',
      '        lda speed_v', '        cmp #5', '        bcc auto_dist2',
      '        inc dist_v',
      'auto_dist2:');
    if (split) L.push(
      '        lda speed2', '        cmp #5', '        bcc auto_draw',
      '        inc dist2');
    L.push(
      'auto_draw:',
      '        jsr draw_road',
      '        lda dist_v', '        sta score',
      '        jsr draw_hud',
      /* ütközés: autó út szélén kívül? */
      '        lda px', '        cmp #8', '        bcc auto_crash',
      '        cmp #32', '        bcs auto_crash',
      '        jmp auto_goal',
      'auto_crash:',
      '        lda speed_v', '        cmp #7', '        bcc auto_slow',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      'auto_slow:',
      '        lda #2', '        sta speed_v',
      '        lda #20', '        sta px',
      'auto_goal:',
      split === 'versus' ? [
        '        lda dist_v', '        cmp #' + dist, '        bcs win_game',
        '        lda dist2', '        cmp #' + dist, '        bcs lose_game'
      ].join('\n') : split === 'coop' ? [
        '        lda dist_v', '        cmp #' + dist, '        bcc auto_loop_jmp',
        '        lda dist2', '        cmp #' + dist, '        bcs win_game'
      ].join('\n') : [
        '        lda dist_v', '        cmp #' + dist, '        bcs win_game'
      ].join('\n'),
      'auto_loop_jmp:',
      '        jmp auto_loop',
      /* út rajzolása: görgő szegélyek + autó(k) */
      'draw_road:',
      '        ldy #3',
      'dr_row:',
      '        sty cnt2',
      '        tya', '        clc', '        adc scroll', '        and #15',
      '        tax', '        lda curve_tab,x', '        sta tmp',
      '        ldx #0',
      'dr_col:',
      '        stx cnt',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        txa', '        sec', '        sbc tmp', '        sta tmp2',
      '        cmp #8', '        beq dr_edge',
      '        cmp #31', '        beq dr_edge',
      '        cmp #19', '        beq dr_line',
      '        jmp dr_put',
      'dr_edge:',
      '        lda #160', '        sta tchar',
      '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
      '        jmp dr_put',
      'dr_line:',
      '        lda cnt2', '        clc', '        adc scroll', '        and #2',
      '        beq dr_put',
      '        lda #93', '        sta tchar',
      '        lda #$07', '        sta tcol',
      'dr_put:',
      '        lda cnt', '        sta tx',
      '        lda cnt2', '        sta ty',
      '        jsr put_char',
      '        ldx cnt', '        inx', '        cpx #40', '        bne dr_col',
      '        ldy cnt2', '        iny', '        cpy #24', '        bne dr_row',
      split ? [
        '        ldy #3',
        'dr_div:',
        '        sty ty', '        lda #20', '        sta tx',
        '        lda #93', '        sta tchar',
        '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
        '        jsr put_char',
        '        ldy ty', '        iny', '        cpy #24', '        bne dr_div',
        '        lda p2x', '        clc', '        adc #20', '        sta tx',
        '        lda #22', '        sta ty',
        '        lda #2', '        sta tchar',
        '        lda #$35', '        sta tcol',
        '        jsr put_char'
      ].join('\n') : '        nop',
      '        lda px', '        sta tx', '        lda #22', '        sta ty',
      '        lda #1', '        sta tchar',
      '        lda #$32', '        sta tcol',
      '        jmp put_char',
      'curve_tab: db 0,0,1,1,2,2,2,1,1,0,0,255,255,254,254,255',
      GRID_VARS,
      'scroll: db 0','dist_v: db 0','dist2: db 0',
      'speed_v: db 0','speed2: db 0','p2x: db 10','p2view_x: db 30'
    );
    return buildGame(P, 'Vezess a celig, maradj az uton!',
      ['Q = GAZ  A = FEK  O/P = KORMANY',
       split ? 'P2: 8/5 GAZ/FEK 4/6 KORMANY' : 'RUN/STOP = KILEPES'],
      L.join('\n'));
  }

  function tplVonatos(p) {
    var P = params(p, 'VONATOS');
    var o = optObj(p, ['splitScreen']);
    var split = splitParse(o.splitScreen);
    var stations = clampInt(P.raw.stations, 4, 2, 8);
    var L = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #0', '        sta speed_v', '        sta speed2',
      '        sta station_no', '        sta station2',
      '        lda #5', '        sta px', '        sta p2x',
      '        jsr draw_track',
      'train_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne train_loop',
      '        lda pace_v', '        sta pace_cnt',
      ifKey('Q', 'train_gas'),
      ifKey('A', 'train_brake'),
      '        jmp train_p2',
      'train_gas:',
      '        lda speed_v', '        cmp #9', '        bcs train_p2',
      '        inc speed_v', '        jmp train_p2',
      'train_brake:',
      '        lda speed_v', '        beq train_p2',
      '        dec speed_v',
      'train_p2:'
    ];
    if (split) L.push(
      ifKey('8', 'train_p2_gas'),
      ifKey('5', 'train_p2_brake'),
      '        jmp train_move',
      'train_p2_gas:',
      '        lda speed2', '        cmp #9', '        bcs train_move',
      '        inc speed2', '        jmp train_move',
      'train_p2_brake:',
      '        lda speed2', '        beq train_move',
      '        dec speed2');
    L.push(
      'train_move:',
      '        lda speed_v', '        beq train_check',
      '        lda px', '        clc', '        adc #1', '        sta px',
      '        lda speed_v', '        cmp #6', '        bcc train_check',
      '        inc px',
      'train_check:',
      '        lda px', '        cmp #34', '        bcc train_p2move',
      '        lda speed_v', '        cmp #3', '        bcs train_overshoot',
      '        inc station_no', '        inc score', '        inc score',
      '        jsr beep_win',
      '        lda #5', '        sta px', '        lda #0', '        sta speed_v',
      '        jsr draw_track', '        jsr draw_hud',
      '        lda station_no', '        cmp #' + stations,
      split === 'coop' ? '        bcc train_p2move' : '        bcs win_game',
      '        jmp train_p2move',
      'train_overshoot:',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        lda #5', '        sta px', '        lda #0', '        sta speed_v',
      '        jsr draw_track', '        jsr draw_hud',
      'train_p2move:');
    if (split) L.push(
      '        lda speed2', '        beq train_draw',
      '        inc p2x',
      '        lda speed2', '        cmp #6', '        bcc train_p2check',
      '        inc p2x',
      'train_p2check:',
      '        lda p2x', '        cmp #34', '        bcc train_draw',
      '        lda speed2', '        cmp #3', '        bcs train_p2over',
      '        inc station2',
      '        lda #5', '        sta p2x', '        lda #0', '        sta speed2',
      split === 'versus' ?
        '        lda station2\n        cmp #' + stations + '\n        bcs lose_game' :
        ['        lda station_no', '        cmp #' + stations, '        bcc train_draw',
         '        lda station2', '        cmp #' + stations, '        bcs win_game'].join('\n'),
      '        jmp train_draw',
      'train_p2over:',
      '        lda #5', '        sta p2x', '        lda #0', '        sta speed2',
      '        jsr beep_bad');
    L.push(
      'train_draw:',
      '        jsr draw_train',
      '        jmp train_loop',
      'draw_track:',
      '        ldx #0',
      'dt_l1:',
      '        stx tx',
      '        lda #14', '        sta ty',
      '        lda #61', '        sta tchar',
      '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
      '        jsr put_char',
      split ? [
        '        ldx tx', '        stx tx', '        lda #19', '        sta ty',
        '        jsr put_char'
      ].join('\n') : '        nop',
      '        ldx tx', '        inx', '        cpx #40', '        bne dt_l1',
      '        lda #34', '        sta tx', '        lda #12', '        sta ty',
      '        lda #19', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        lda #34', '        sta tx', '        lda #13', '        sta ty',
      '        lda #1', '        sta tchar', '        jsr put_char',
      '        lda #5', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_station', '        sta ptr',
      '        lda #>s_station', '        sta ptr+1',
      '        jsr print_center',
      '        rts',
      'draw_train:',
      '        ldx #0',
      'dtr_clear:',
      '        stx tx', '        lda #13', '        sta ty',
      '        jsr get_char', '        cmp #20', '        bne dtr_skip',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      'dtr_skip:',
      '        ldx tx', '        inx', '        cpx #40', '        bne dtr_clear',
      '        lda px', '        sta tx', '        lda #13', '        sta ty',
      '        lda #20', '        sta tchar',
      '        lda #$32', '        sta tcol',
      '        jsr put_char',
      '        lda px', '        sec', '        sbc #1', '        sta tx',
      '        lda #13', '        sta ty',
      '        lda #20', '        sta tchar',
      '        lda #$33', '        sta tcol',
      '        jsr put_char',
      split ? [
        '        lda p2x', '        sta tx', '        lda #18', '        sta ty',
        '        lda #20', '        sta tchar',
        '        lda #$35', '        sta tcol',
        '        jsr put_char'
      ].join('\n') : '        nop',
      '        lda #8', '        sta ty', '        lda #10', '        sta tx',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_speed', '        sta ptr',
      '        lda #>s_speed', '        sta ptr+1',
      '        jsr print_str',
      '        lda #17', '        sta tx', '        lda #8', '        sta ty',
      '        lda speed_v', '        jsr print_num',
      '        rts',
      's_station: db "ALLOMAS A JOBB OLDALON - ALLJ MEG LASSAN!",0',
      's_speed: db "SEBESSEG",0',
      GRID_VARS,
      'speed_v: db 0','speed2: db 0','station_no: db 0','station2: db 0',
      'p2x: db 5'
    );
    return buildGame(P, 'Allj meg finoman minden allomason!',
      ['Q = GYORSIT  A = FEKEZ',
       split ? 'P2: 8 = GYORSIT 5 = FEKEZ' : 'RUN/STOP = KILEPES'],
      L.join('\n'));
  }

  function tplRepulos(p) {
    var P = params(p, 'REPULOS');
    var o = optObj(p, ['splitScreen']);
    var split = splitParse(o.splitScreen);
    var dist = clampInt(P.raw.distance, 80, 30, 250);
    var L = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #10', '        sta alt', '        sta alt2',
      '        lda #5', '        sta speed_v', '        sta speed2',
      '        lda #' + dist, '        sta dist_v', '        sta dist2',
      '        jsr draw_sky',
      'fly_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne fly_loop',
      '        lda pace_v', '        sta pace_cnt',
      ifKey('Q', 'fly_up'),
      ifKey('A', 'fly_down'),
      ifKey('P', 'fly_fast'),
      ifKey('O', 'fly_slow'),
      '        jmp fly_p2',
      'fly_up:',
      '        lda alt', '        cmp #20', '        bcs fly_p2',
      '        inc alt', '        jmp fly_p2',
      'fly_down:',
      '        lda alt', '        beq fly_p2',
      '        dec alt', '        jmp fly_p2',
      'fly_fast:',
      '        lda speed_v', '        cmp #9', '        bcs fly_p2',
      '        inc speed_v', '        jmp fly_p2',
      'fly_slow:',
      '        lda speed_v', '        beq fly_p2',
      '        dec speed_v',
      'fly_p2:'
    ];
    if (split) L.push(
      ifKey('8', 'fly_p2_up'),
      ifKey('5', 'fly_p2_down'),
      ifKey('6', 'fly_p2_fast'),
      ifKey('4', 'fly_p2_slow'),
      '        jmp fly_move',
      'fly_p2_up:',
      '        lda alt2', '        cmp #20', '        bcs fly_move',
      '        inc alt2', '        jmp fly_move',
      'fly_p2_down:',
      '        lda alt2', '        beq fly_move',
      '        dec alt2', '        jmp fly_move',
      'fly_p2_fast:',
      '        lda speed2', '        cmp #9', '        bcs fly_move',
      '        inc speed2', '        jmp fly_move',
      'fly_p2_slow:',
      '        lda speed2', '        beq fly_move',
      '        dec speed2');
    L.push(
      'fly_move:',
      '        lda dist_v', '        beq fly_land_check',
      '        lda speed_v', '        cmp #4', '        bcc fly_stall',
      '        dec dist_v',
      '        lda speed_v', '        cmp #7', '        bcc fly_p2move',
      '        lda dist_v', '        beq fly_p2move',
      '        dec dist_v',
      '        jmp fly_p2move',
      'fly_stall:',
      '        lda alt', '        beq fly_p2move',
      '        dec alt',
      'fly_p2move:');
    if (split) L.push(
      '        lda dist2', '        beq fly_land_check',
      '        lda speed2', '        cmp #4', '        bcc fly_p2stall',
      '        dec dist2',
      '        jmp fly_land_check',
      'fly_p2stall:',
      '        lda alt2', '        beq fly_land_check',
      '        dec alt2');
    L.push(
      'fly_land_check:',
      '        lda dist_v', '        bne fly_draw',
      '        lda alt', '        cmp #3', '        bcs fly_crash',
      '        lda speed_v', '        cmp #7', '        bcs fly_crash',
      split === 'coop' ? [
        '        lda dist2', '        bne fly_draw',
        '        lda alt2', '        cmp #3', '        bcs fly_crash',
        '        jmp win_game'
      ].join('\n') : '        jmp win_game',
      'fly_crash:',
      '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game',
      '        lda #10', '        sta alt',
      '        lda #5', '        sta speed_v',
      '        lda #' + dist, '        sta dist_v',
      '        jsr draw_hud',
      'fly_draw:',
      split === 'versus' ? [
        '        lda dist2', '        bne fly_draw2',
        '        lda alt2', '        cmp #3', '        bcc lose_game'
      ].join('\n') : '        nop',
      'fly_draw2:',
      '        jsr draw_sky',
      '        lda dist_v', '        sta score',
      '        jsr draw_hud',
      '        jmp fly_loop',
      'draw_sky:',
      '        ldy #3',
      'dsk_row:',
      '        sty cnt2', '        ldx #0',
      'dsk_col:',
      '        stx cnt', '        stx tx',
      '        lda cnt2', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        lda cnt2', '        cmp #21', '        bcc dsk_put',
      '        lda #160', '        sta tchar',
      '        lda #$' + vicCol(P.ground).toString(16), '        sta tcol',
      'dsk_put:',
      '        jsr put_char',
      '        ldx cnt', '        inx', '        cpx #40', '        bne dsk_col',
      '        ldy cnt2', '        iny', '        cpy #24', '        bne dsk_row',
      /* kifutópálya közeledve */
      '        lda dist_v', '        cmp #20', '        bcs dsk_plane',
      '        ldx #10',
      'dsk_rwy:',
      '        stx tx', '        lda #21', '        sta ty',
      '        lda #61', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jsr put_char',
      '        ldx tx', '        inx', '        cpx #34', '        bne dsk_rwy',
      'dsk_plane:',
      '        lda #12', '        sta tx',
      '        lda #20', '        sec', '        sbc alt', '        sta ty',
      '        lda #1', '        sta tchar',
      '        lda #$32', '        sta tcol',
      '        jsr put_char',
      split ? [
        '        lda #28', '        sta tx',
        '        lda #20', '        sec', '        sbc alt2', '        sta ty',
        '        lda #2', '        sta tchar',
        '        lda #$35', '        sta tcol',
        '        jsr put_char'
      ].join('\n') : '        nop',
      '        lda #2', '        sta ty', '        lda #2', '        sta tx',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_alt', '        sta ptr',
      '        lda #>s_alt', '        sta ptr+1',
      '        jsr print_str',
      '        lda #11', '        sta tx', '        lda #2', '        sta ty',
      '        lda alt', '        jsr print_num',
      '        lda #18', '        sta tx', '        lda #2', '        sta ty',
      '        lda #<s_spd', '        sta ptr',
      '        lda #>s_spd', '        sta ptr+1',
      '        jsr print_str',
      '        lda #27', '        sta tx', '        lda #2', '        sta ty',
      '        lda speed_v', '        jsr print_num',
      '        rts',
      's_alt: db "MAGASSAG",0',
      's_spd: db "SEBESSEG",0',
      GRID_VARS,
      'alt: db 10','alt2: db 10','speed_v: db 5','speed2: db 5',
      'dist_v: db 80','dist2: db 80'
    );
    return buildGame(P, 'Szallj le lassan a kifutopalya!',
      ['Q/A = EMELKEDES/SULYEDES',
       'O/P = LASSABB/GYORSABB',
       split ? 'P2: 8/5/4/6' : 'RUN/STOP = KILEPES'],
      L.join('\n'));
  }

  function tplThird(p) {
    var P = params(p, 'KALANDUT');
    var dist = clampInt(P.raw.distance, 50, 20, 200);
    var L = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #20', '        sta px',
      '        lda #0', '        sta scroll', '        sta dist_v',
      '        jsr draw_persp',
      'tp_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne tp_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      ifKey('O', 'tp_left'),
      ifKey('P', 'tp_right'),
      '        jmp tp_move',
      'tp_left:', '        dec px', '        dec px', '        jmp tp_move',
      'tp_right:', '        inc px', '        inc px',
      'tp_move:',
      '        lda px', '        cmp #6', '        bcs tp_c2',
      '        lda #6', '        sta px',
      'tp_c2:',
      '        lda px', '        cmp #34', '        bcc tp_go',
      '        lda #34', '        sta px',
      'tp_go:',
      '        inc scroll', '        inc dist_v',
      '        lda dist_v', '        sta score',
      '        jsr draw_persp', '        jsr draw_hud',
      '        lda dist_v', '        cmp #' + dist, '        bcs win_game',
      '        jmp tp_loop',
      'draw_persp:',
      '        ldy #4',
      'dp_row:',
      '        sty cnt2',
      /* út szélessége: sor-4, bal szél = 20-szélesség/2 + görbe */
      '        tya', '        sec', '        sbc #4', '        sta tmp',
      '        lda scroll', '        clc', '        adc cnt2', '        and #15',
      '        tax', '        lda curve_tab,x', '        sta tmp2',
      '        ldx #0',
      'dp_col:',
      '        stx cnt', '        stx tx',
      '        lda cnt2', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        txa', '        sec', '        sbc #20', '        sta tmp3',
      '        bpl dp_abs',
      '        lda #20', '        sec', '        sbc cnt', '        sta tmp3',
      'dp_abs:',
      '        lda tmp3', '        cmp tmp', '        bcc dp_road',
      '        beq dp_edge',
      '        lda cnt', '        clc', '        adc scroll', '        and #7',
      '        bne dp_put',
      '        lda #20', '        sta tchar',
      '        lda #$35', '        sta tcol',
      '        jmp dp_put',
      'dp_edge:',
      '        lda #160', '        sta tchar',
      '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
      '        jmp dp_put',
      'dp_road:',
      '        lda cnt', '        cmp #20', '        bne dp_put',
      '        lda cnt2', '        clc', '        adc scroll', '        and #2',
      '        beq dp_put',
      '        lda #93', '        sta tchar',
      '        lda #$07', '        sta tcol',
      'dp_put:',
      '        jsr put_char',
      '        ldx cnt', '        inx', '        cpx #40', '        bne dp_col',
      '        ldy cnt2', '        iny', '        cpy #24', '        bne dp_row',
      '        lda px', '        sta tx', '        lda #22', '        sta ty',
      '        lda #1', '        sta tchar',
      '        lda #$32', '        sta tcol',
      '        jsr put_char',
      '        lda px', '        sta tx', '        lda #21', '        sta ty',
      '        lda #8', '        sta tchar',
      '        jsr put_char',
      '        rts',
      'curve_tab: db 0,0,1,1,2,2,2,1,1,0,0,255,255,254,254,255',
      GRID_VARS,
      'scroll: db 0','dist_v: db 0'
    ];
    return buildGame(P, 'Fuss a tavoli cel fele!',
      ['O/P = MOZGAS', 'RUN/STOP = KILEPES'], L.join('\n'));
  }

  /* ---------------- FPS sugárvetéssel ----------------
     Térkép 16x16, játékos cella + irány (0-15). Oszloponként sugár:
     iránytábla fixpontos lépésekkel, távolság -> fal magasság. */
  function tplFps(p) {
    var P = params(p, 'URALLOMAS');
    var o = optObj(p, ['wallVariety','aliens','handWeapon','weaponSwitch',
      'pickups','goal','splitScreen']);
    var G = gfxOpts(p);
    var split = splitParse(o.splitScreen);
    var aliensOn = optOn(o.aliens) || split === 'coop';
    var alienCount = aliensOn ? optNum(o.aliens, 4, 1, 8) : 0;
    var handOn = optOn(o.handWeapon) || optOn(o.weaponSwitch);
    var switchOn = optOn(o.weaponSwitch);
    var pickupsOn = optOn(o.pickups);
    var wallVar = optOn(o.wallVariety);
    var goal = goalParse(o.goal);
    var killGoal = goal && (goal.kills || goal.frags) ?
      clampInt(goal.kills || goal.frags, 3, 1, 50) :
      (split === 'versus' ? 3 : alienCount);
    var map = [
      '################',
      '#......#.......#',
      '#..##..#..##...#',
      '#..##.....#....#',
      '#......#..#..#.#',
      '#.####.#.....#.#',
      '#....#..####...#',
      '#.##....#......#',
      '#.#..##.#..##..#',
      '#.#.....#....#.#',
      '#.#####..##....#',
      '#.....#.....##.#',
      '#..#..#..#.....#',
      '#..#.....#..#..#',
      '#......#......E#',
      '################'
    ];
    var mapBytes = [];
    map.forEach(function (row) {
      for (var i = 0; i < 16; i++)
        mapBytes.push(row[i] === '#' ? 1 : (row[i] === 'E' ? 2 : 0));
    });
    var alienPos = [[13,2],[2,13],[13,13],[7,7],[10,4],[4,10],[12,9],[6,12]];
    var pickupPos = [[3,3],[12,6],[5,11],[14,11],[8,13]];
    var L = [
      'game_start:',
      '        lda #2', '        sta px', '        sta py',
      '        lda #0', '        sta dir_v',
      '        lda #13', '        sta p2x', '        lda #13', '        sta p2y',
      '        lda #8', '        sta dir2',
      '        lda #100', '        sta hp', '        sta hp2',
      '        lda #0', '        sta kills', '        sta kills2',
      '        sta pickups_got', '        sta weapon', '        sta muzzle',
      '        lda #30', '        sta ammo',
      '        lda #' + alienCount, '        sta aliens_left',
      '        jsr fps_draw_all',
      'fps_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne fps_loop',
      '        lda pace_v', '        lsr a', '        sta pace_cnt',
      '        lda #0', '        sta moved',
      ifKey('O', 'fps_turn_l'),
      ifKey('P', 'fps_turn_r'),
      ifKey('Q', 'fps_fwd'),
      ifKey('A', 'fps_back'),
      '        jmp fps_fire_check',
      'fps_turn_l:',
      '        lda dir_v', '        sec', '        sbc #1', '        and #15',
      '        sta dir_v', '        lda #1', '        sta moved',
      '        jmp fps_fire_check',
      'fps_turn_r:',
      '        lda dir_v', '        clc', '        adc #1', '        and #15',
      '        sta dir_v', '        lda #1', '        sta moved',
      '        jmp fps_fire_check',
      'fps_fwd:',
      '        lda #1', '        sta step_dir', '        jsr fps_step',
      '        jmp fps_fire_check',
      'fps_back:',
      '        lda #$ff', '        sta step_dir', '        jsr fps_step',
      'fps_fire_check:'
    ];
    if (switchOn) L.push(
      ifKey('1', 'fps_w1'),
      ifKey('2', 'fps_w2'),
      ifKey('3', 'fps_w3'),
      '        jmp fps_shoot_check',
      'fps_w1:', '        lda #0', '        sta weapon', '        jmp fps_shoot_check',
      'fps_w2:', '        lda #1', '        sta weapon', '        jmp fps_shoot_check',
      'fps_w3:', '        lda #2', '        sta weapon');
    L.push(
      'fps_shoot_check:',
      ifKey('SPACE', 'fps_shoot'),
      '        jmp fps_p2',
      'fps_shoot:',
      '        jsr fps_fire',
      'fps_p2:');
    if (split) L.push(
      ifKey('4', 'fps_p2_tl'),
      ifKey('6', 'fps_p2_tr'),
      ifKey('8', 'fps_p2_fwd'),
      ifKey('5', 'fps_p2_back'),
      ifKey('0', 'fps_p2_shoot'),
      '        jmp fps_aliens',
      'fps_p2_tl:',
      '        lda dir2', '        sec', '        sbc #1', '        and #15',
      '        sta dir2', '        lda #1', '        sta moved',
      '        jmp fps_aliens',
      'fps_p2_tr:',
      '        lda dir2', '        clc', '        adc #1', '        and #15',
      '        sta dir2', '        lda #1', '        sta moved',
      '        jmp fps_aliens',
      'fps_p2_fwd:',
      '        lda px', '        pha', '        lda py', '        pha',
      '        lda dir_v', '        pha',
      '        lda p2x', '        sta px', '        lda p2y', '        sta py',
      '        lda dir2', '        sta dir_v',
      '        lda #1', '        sta step_dir', '        jsr fps_step',
      '        lda px', '        sta p2x', '        lda py', '        sta p2y',
      '        pla', '        sta dir_v', '        pla', '        sta py',
      '        pla', '        sta px',
      '        jmp fps_aliens',
      'fps_p2_back:',
      '        lda px', '        pha', '        lda py', '        pha',
      '        lda dir_v', '        pha',
      '        lda p2x', '        sta px', '        lda p2y', '        sta py',
      '        lda dir2', '        sta dir_v',
      '        lda #$ff', '        sta step_dir', '        jsr fps_step',
      '        lda px', '        sta p2x', '        lda py', '        sta p2y',
      '        pla', '        sta dir_v', '        pla', '        sta py',
      '        pla', '        sta px',
      '        jmp fps_aliens',
      'fps_p2_shoot:',
      '        jsr fps_fire2');
    L.push(
      'fps_aliens:');
    if (aliensOn) L.push(
      '        dec alien_cnt', '        bne fps_redraw',
      '        lda #25', '        sta alien_cnt',
      '        jsr alien_step',
      '        lda hp', '        beq lose_game');
    L.push(
      'fps_redraw:',
      '        lda moved', '        beq fps_loop_jmp',
      '        jsr fps_draw_all',
      'fps_loop_jmp:',
      '        jmp fps_loop',
      /* lépés irányba (dir_v 0-15, fő irányok) */
      'fps_step:',
      '        lda dir_v', '        lsr a', '        lsr a', '        and #3',
      '        sta tmp',
      '        lda px', '        sta nx', '        lda py', '        sta ny',
      '        lda tmp', '        beq fps_step_e',
      '        cmp #1', '        beq fps_step_s',
      '        cmp #2', '        beq fps_step_w',
      '        lda step_dir', '        bmi fps_step_s2',
      '        dec ny', '        jmp fps_step_try',
      'fps_step_s2:', '        inc ny', '        jmp fps_step_try',
      'fps_step_e:',
      '        lda step_dir', '        bmi fps_step_w2',
      '        inc nx', '        jmp fps_step_try',
      'fps_step_w2:', '        dec nx', '        jmp fps_step_try',
      'fps_step_s:',
      '        lda step_dir', '        bmi fps_step_n2',
      '        inc ny', '        jmp fps_step_try',
      'fps_step_n2:', '        dec ny', '        jmp fps_step_try',
      'fps_step_w:',
      '        lda step_dir', '        bmi fps_step_e2',
      '        dec nx', '        jmp fps_step_try',
      'fps_step_e2:', '        inc nx',
      'fps_step_try:',
      '        lda nx', '        sta cell_x', '        lda ny', '        sta cell_y',
      '        jsr map_cell',
      '        cmp #1', '        beq fps_step_no',
      '        lda nx', '        sta px', '        lda ny', '        sta py',
      '        lda #1', '        sta moved',
      '        lda cell_v', '        cmp #2', '        bne fps_pickup_check',
      /* kijárat */
      goal && goal.exit === false ? '        nop' :
        (aliensOn && killGoal > 0 ?
          ['        lda kills', '        cmp #' + killGoal, '        bcs win_game'].join('\n') :
          '        jmp win_game'),
      'fps_pickup_check:');
    if (pickupsOn) {
      pickupPos.forEach(function (q, i) {
        L.push(
          '        lda pickup_taken', '        and #' + (1 << i),
          '        bne fps_pk' + i + '_skip',
          '        lda px', '        cmp #' + q[0], '        bne fps_pk' + i + '_skip',
          '        lda py', '        cmp #' + q[1], '        bne fps_pk' + i + '_skip',
          '        lda pickup_taken', '        ora #' + (1 << i),
          '        sta pickup_taken', '        inc pickups_got',
          i % 2 === 0 ?
            '        lda hp\n        clc\n        adc #25\n        sta hp' :
            '        lda ammo\n        clc\n        adc #10\n        sta ammo',
          '        jsr beep_win',
          'fps_pk' + i + '_skip:');
      });
    }
    L.push(
      'fps_step_no:',
      '        rts',
      /* térkép cella: cell_x,cell_y -> A és cell_v */
      'map_cell:',
      '        lda cell_y', '        asl a', '        asl a',
      '        asl a', '        asl a',
      '        clc', '        adc cell_x', '        tax',
      '        lda map_data,x', '        sta cell_v',
      '        rts',
      /* lövés: előrefelé sugár, idegen találat */
      'fps_fire:',
      switchOn ? [
        '        lda ammo', '        beq fps_fire_no',
        '        dec ammo'
      ].join('\n') : '        nop',
      '        lda #1', '        sta muzzle',
      '        jsr beep_bad',
      '        jsr fps_ray_alien',
      '        bcc fps_fire_done',
      aliensOn ? '        jsr alien_kill' : '        nop',
      '        inc kills',
      '        lda score', '        clc', '        adc #10', '        sta score',
      '        lda kills', '        cmp #' + Math.max(1, killGoal),
      aliensOn ? '        bcs win_game' : '        nop',
      'fps_fire_done:',
      '        lda #1', '        sta moved',
      'fps_fire_no:',
      '        rts');
    if (split) L.push(
      'fps_fire2:',
      '        jsr beep_bad',
      '        lda p2x', '        cmp px', '        bne fps_fire2_no',
      '        lda p2y', '        cmp py', '        bne fps_fire2_no',
      '        jmp fps_fire2_no',
      'fps_fire2_no:',
      /* versus: P1 találat sor/oszlop egyezésnél */
      '        lda px', '        cmp p2x', '        beq fps_fire2_hit',
      '        lda py', '        cmp p2y', '        bne fps_fire2_done',
      'fps_fire2_hit:',
      '        lda hp2', '        sec', '        sbc #34', '        sta hp2',
      '        bcs fps_fire2_done',
      '        inc kills2',
      '        lda #100', '        sta hp2',
      '        lda #13', '        sta p2x', '        sta p2y',
      '        lda kills2', '        cmp #' + Math.max(1, killGoal),
      split === 'versus' ? '        bcs lose_game' : '        nop',
      'fps_fire2_done:',
      '        lda #1', '        sta moved',
      '        rts');
    /* sugár idegenre: fő irányban 6 celláig */
    L.push(
      'fps_ray_alien:',
      '        lda px', '        sta cell_x', '        lda py', '        sta cell_y',
      '        ldx #6',
      'fra_loop:',
      '        stx cnt',
      '        lda dir_v', '        lsr a', '        lsr a', '        and #3',
      '        beq fra_e', '        cmp #1', '        beq fra_s',
      '        cmp #2', '        beq fra_w',
      '        dec cell_y', '        jmp fra_check',
      'fra_e:', '        inc cell_x', '        jmp fra_check',
      'fra_s:', '        inc cell_y', '        jmp fra_check',
      'fra_w:', '        dec cell_x',
      'fra_check:',
      '        jsr map_cell', '        cmp #1', '        beq fra_no',
      aliensOn ? [
        '        jsr alien_at', '        bcs fra_yes'
      ].join('\n') : '        nop',
      '        ldx cnt', '        dex', '        bne fra_loop',
      'fra_no:',
      '        clc', '        rts',
      'fra_yes:',
      '        sec', '        rts');
    if (aliensOn) {
      L.push(
        'alien_at:',
        '        ldx #0',
        'aa_loop:',
        '        lda alien_hp,x', '        beq aa_next',
        '        lda alien_x,x', '        cmp cell_x', '        bne aa_next',
        '        lda alien_y,x', '        cmp cell_y', '        bne aa_next',
        '        stx alien_idx',
        '        sec', '        rts',
        'aa_next:',
        '        inx', '        cpx #' + alienCount, '        bne aa_loop',
        '        clc', '        rts',
        'alien_kill:',
        '        ldx alien_idx',
        '        lda alien_hp,x',
        '        sec', '        sbc ' + (switchOn ? 'weapon_dmg' : '#1'),
        '        sta alien_hp,x',
        '        bcs ak_done',
        '        lda #0', '        sta alien_hp,x',
        '        dec aliens_left',
        'ak_done:',
        '        rts',
        'alien_step:',
        '        ldx #0',
        'as_loop:',
        '        stx cnt',
        '        lda alien_hp,x', '        beq as_next',
        /* közeledés játékoshoz */
        '        lda alien_x,x', '        cmp px', '        beq as_vert',
        '        bcc as_right',
        '        dec alien_x,x', '        jmp as_shoot',
        'as_right:', '        inc alien_x,x', '        jmp as_shoot',
        'as_vert:',
        '        lda alien_y,x', '        cmp py', '        beq as_hit',
        '        bcc as_down',
        '        dec alien_y,x', '        jmp as_shoot',
        'as_down:', '        inc alien_y,x',
        'as_shoot:',
        '        lda alien_x,x', '        cmp px', '        beq as_maybe',
        '        lda alien_y,x', '        cmp py', '        bne as_next',
        'as_maybe:',
        '        jsr rnd', '        and #3', '        bne as_next',
        'as_hit:',
        '        lda hp', '        sec', '        sbc #7', '        sta hp',
        '        bcs as_next',
        '        lda #0', '        sta hp',
        'as_next:',
        '        ldx cnt', '        inx', '        cpx #' + alienCount,
        '        bne as_loop',
        '        rts');
    }
    /* nézet rajzolása */
    L.push(
      'fps_draw_all:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #0', '        sta view_x',
      split ? '        lda #20\n        sta view_w' : '        lda #40\n        sta view_w',
      '        lda px', '        sta view_px', '        lda py', '        sta view_py',
      '        lda dir_v', '        sta view_dir',
      '        jsr fps_view');
    if (split) L.push(
      '        lda #20', '        sta view_x',
      '        lda #20', '        sta view_w',
      '        lda p2x', '        sta view_px', '        lda p2y', '        sta view_py',
      '        lda dir2', '        sta view_dir',
      '        jsr fps_view',
      '        ldy #2',
      'fps_div:',
      '        sty ty', '        lda #20', '        sta tx',
      '        lda #93', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        ldy ty', '        iny', '        cpy #24', '        bne fps_div');
    if (handOn) L.push(
      '        lda #19', '        sta tx', '        lda #22', '        sta ty',
      '        lda #93', '        sta tchar',
      '        lda #$39', '        sta tcol',
      '        jsr put_char',
      '        lda #20', '        sta tx', '        lda #22', '        sta ty',
      '        jsr put_char',
      '        lda #19', '        sta tx', '        lda #21', '        sta ty',
      '        lda muzzle', '        beq fps_no_muzzle',
      '        lda #42', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jsr put_char',
      '        lda #0', '        sta muzzle',
      'fps_no_muzzle:');
    L.push(
      '        lda #1', '        sta ty', '        lda #2', '        sta tx',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_hp', '        sta ptr',
      '        lda #>s_hp', '        sta ptr+1',
      '        jsr print_str',
      '        lda #5', '        sta tx', '        lda #1', '        sta ty',
      '        lda hp', '        jsr print_num',
      switchOn ? [
        '        lda #12', '        sta tx', '        lda #1', '        sta ty',
        '        lda #<s_ammo', '        sta ptr',
        '        lda #>s_ammo', '        sta ptr+1',
        '        jsr print_str',
        '        lda #17', '        sta tx', '        lda #1', '        sta ty',
        '        lda ammo', '        jsr print_num'
      ].join('\n') : '        nop',
      '        rts',
      /* egy nézet: view_x, view_w, view_px/py/dir */
      'fps_view:',
      '        lda #0', '        sta col_i',
      'fv_col:',
      '        lda view_dir', '        clc', '        adc col_i',
      '        sec', '        sbc #8', '        and #15', '        sta ray_dir',
      '        lda view_px', '        sta cell_x',
      '        lda view_py', '        sta cell_y',
      '        lda #0', '        sta ray_dist',
      'fv_step:',
      '        inc ray_dist',
      '        lda ray_dist', '        cmp #12', '        bcs fv_draw',
      '        ldx ray_dir',
      '        lda dir_dx,x', '        clc', '        adc cell_x', '        sta cell_x',
      '        lda dir_dy,x', '        clc', '        adc cell_y', '        sta cell_y',
      '        lda cell_x', '        cmp #16', '        bcs fv_draw',
      '        lda cell_y', '        cmp #16', '        bcs fv_draw',
      '        jsr map_cell',
      '        cmp #1', '        bne fv_step',
      'fv_draw:',
      '        lda ray_dist', '        cmp #10', '        bcc fv_h',
      '        lda #10', '        sta ray_dist',
      'fv_h:',
      '        ldx ray_dist', '        lda height_tab,x', '        sta wall_h',
      '        lda #12', '        sec', '        sbc wall_h', '        sta wall_top',
      '        ldy #2',
      'fv_row:',
      '        sty cnt2',
      '        lda view_x', '        clc', '        adc col_i', '        sta tx',
      '        lda cnt2', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        lda cnt2', '        cmp wall_top', '        bcc fv_sky',
      '        lda wall_top', '        clc', '        adc wall_h',
      '        adc wall_h', '        sta tmp',
      '        lda cnt2', '        cmp tmp', '        bcs fv_floor',
      /* fal */
      wallVar ? [
        '        lda cell_x', '        clc', '        adc cell_y', '        and #3',
        '        clc', '        adc #$30', '        sta tcol',
        '        lda cnt2', '        and #1', '        beq fv_wall_ch',
        '        lda #102', '        sta tchar', '        jmp fv_put',
        'fv_wall_ch:', '        lda #160', '        sta tchar', '        jmp fv_put'
      ].join('\n') : [
        '        lda #160', '        sta tchar',
        '        lda ray_dist', '        cmp #4', '        bcc fv_wall_near',
        '        lda #$' + vicCol(P.wall).toString(16), '        sta tcol',
        '        jmp fv_put',
        'fv_wall_near:',
        '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
        '        jmp fv_put'
      ].join('\n'),
      'fv_sky:',
      '        lda cnt', '        and #7', '        bne fv_put',
      '        lda #46', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jmp fv_put',
      'fv_floor:',
      '        lda #46', '        sta tchar',
      '        lda #$' + vicCol(P.ground).toString(16), '        sta tcol',
      'fv_put:',
      '        jsr put_char',
      '        ldy cnt2', '        iny', '        cpy #24', '        bne fv_row',
      '        inc col_i',
      '        lda col_i', '        cmp view_w', '        bne fv_col',
      /* idegenek a nézetben: fő irányban látszó idegen középre */
      aliensOn ? [
        '        lda view_px', '        sta cell_x',
        '        lda view_py', '        sta cell_y',
        '        ldx #6',
        'fv_alien_loop:',
        '        stx cnt',
        '        lda view_dir', '        lsr a', '        lsr a', '        and #3',
        '        beq fv_a_e', '        cmp #1', '        beq fv_a_s',
        '        cmp #2', '        beq fv_a_w',
        '        dec cell_y', '        jmp fv_a_check',
        'fv_a_e:', '        inc cell_x', '        jmp fv_a_check',
        'fv_a_s:', '        inc cell_y', '        jmp fv_a_check',
        'fv_a_w:', '        dec cell_x',
        'fv_a_check:',
        '        jsr map_cell', '        cmp #1', '        beq fv_alien_done',
        '        jsr alien_at', '        bcc fv_alien_next',
        '        lda view_x', '        clc', '        adc #10', '        sta tx',
        '        lda split_flag', '        beq fv_a_tx',
        '        lda view_x', '        clc', '        adc #10', '        sta tx',
        'fv_a_tx:',
        '        lda #11', '        sta ty',
        '        lda #24', '        sta tchar',
        '        lda #$32', '        sta tcol',
        '        jsr put_char',
        '        lda tx', '        clc', '        adc #1', '        sta tx',
        '        jsr put_char',
        '        lda tx', '        sec', '        sbc #1', '        sta tx',
        '        lda #12', '        sta ty',
        '        jsr put_char',
        '        jmp fv_alien_done',
        'fv_alien_next:',
        '        ldx cnt', '        dex', '        bne fv_alien_loop',
        'fv_alien_done:'
      ].join('\n') : '        nop',
      '        rts',
      'dir_dx: db 1,1,1,1,0,255,255,255,255,255,255,255,0,1,1,1',
      'dir_dy: db 0,0,1,1,1,1,1,0,0,0,255,255,255,255,255,0',
      'height_tab: db 10,9,7,6,5,4,3,3,2,2,1,1,1',
      's_hp: db "HP",0',
      's_ammo: db "LOSZER",0',
      GRID_VARS,
      'dir_v: db 0','dir2: db 8','p2x: db 13','p2y: db 13',
      'hp: db 100','hp2: db 100','kills: db 0','kills2: db 0',
      'pickups_got: db 0','pickup_taken: db 0',
      'weapon: db 0','weapon_dmg: db 1','ammo: db 30','muzzle: db 0',
      'aliens_left: db 0','alien_cnt: db 25','alien_idx: db 0',
      'step_dir: db 1','cell_x: db 0','cell_y: db 0','cell_v: db 0',
      'view_x: db 0','view_w: db 40','view_px: db 2','view_py: db 2',
      'view_dir: db 0','col_i: db 0','ray_dir: db 0','ray_dist: db 0',
      'wall_h: db 0','wall_top: db 0',
      'split_flag: db ' + (split ? 1 : 0));
    if (aliensOn) {
      L.push('alien_x: db ' + alienPos.slice(0, alienCount).map(function (q) { return q[0]; }).join(','),
        'alien_y: db ' + alienPos.slice(0, alienCount).map(function (q) { return q[1]; }).join(','),
        'alien_hp: db ' + alienPos.slice(0, alienCount).map(function () { return 2; }).join(','));
    }
    L.push('map_data:', dbLines(mapBytes, 16));
    var controls = ['O/P = FORDULAS  Q/A = LEPES', 'SPACE = TUS'];
    if (switchOn) controls.push('1/2/3 = FEGYVERVALTAS');
    if (split) controls.push('P2: 4/6/8/5 MOZGAS 0 = TUS');
    controls.push('RUN/STOP = KILEPES');
    return buildGame(P, cleanText(goal && goal.text ? goal.text :
      'Talald meg a kijaratot!', '', 38), controls, L.join('\n'), null, G);
  }

  function builderGame(p, defTitle, desc, kind) {
    var P = params(p, defTitle);
    var o = optObj(p, ['resources','modern','goal']);
    var G = gfxOpts(p);
    var goal = goalParse(o.goal);
    var resOn = kind === 'settlers' && optOn(o.resources);
    var modernOn = kind === 'settlers' && optOn(o.modern);
    var goalBuildings = goal && (goal.buildings || goal.value) ?
      clampInt(goal.buildings || goal.value, 8, 1, 60) :
      clampInt(P.raw.goal, 8, 1, 60);
    var L = [
      'game_start:',
      '        jsr cls_bg', '        jsr draw_hud',
      '        lda #100', '        sta money',
      '        lda #20', '        sta wood', '        sta stone',
      '        lda #0', '        sta weapons', '        sta soldiers',
      '        sta buildings', '        sta energy', '        sta trains',
      '        lda #20', '        sta px', '        lda #12', '        sta py',
      '        jsr draw_land', '        jsr draw_cursor', '        jsr draw_stats',
      'bld_loop:',
      '        jsr wait_frame',
      '        jsr tick_time', '        bcs lose_game',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne bld_loop',
      '        lda pace_v', '        sta pace_cnt',
      ifKey('Q', 'bld_up'),
      ifKey('A', 'bld_down'),
      ifKey('O', 'bld_left'),
      ifKey('P', 'bld_right'),
      ifKey('1', 'bld_house'),
      ifKey('2', 'bld_town'),
      ifKey('3', 'bld_farm'),
      kind === 'openttd' ? ifKey('4', 'bld_train') : '        nop',
      resOn ? ifKey('SPACE', 'bld_harvest') : '        nop',
      resOn ? ifKey('4', 'bld_soldier') : '        nop',
      resOn ? ifKey('5', 'bld_forge') : '        nop',
      modernOn ? ifKey('6', 'bld_road') : '        nop',
      modernOn ? ifKey('7', 'bld_power') : '        nop',
      '        jmp bld_income',
      'bld_up:', '        dec py', '        jmp bld_clamp',
      'bld_down:', '        inc py', '        jmp bld_clamp',
      'bld_left:', '        dec px', '        jmp bld_clamp',
      'bld_right:', '        inc px',
      'bld_clamp:',
      '        lda px', '        cmp #2', '        bcs bld_c2',
      '        lda #2', '        sta px',
      'bld_c2:',
      '        lda px', '        cmp #38', '        bcc bld_c3',
      '        lda #38', '        sta px',
      'bld_c3:',
      '        lda py', '        cmp #4', '        bcs bld_c4',
      '        lda #4', '        sta py',
      'bld_c4:',
      '        lda py', '        cmp #23', '        bcc bld_redraw',
      '        lda #23', '        sta py',
      'bld_redraw:',
      '        jsr draw_land', '        jsr draw_cursor',
      '        jmp bld_income',
      'bld_house:',
      '        lda #8', '        sta tchar', '        lda #10', '        sta cost',
      '        jmp bld_build',
      'bld_town:',
      '        lda #20', '        sta tchar', '        lda #25', '        sta cost',
      '        jmp bld_build',
      'bld_farm:',
      '        lda #6', '        sta tchar', '        lda #15', '        sta cost',
      '        jmp bld_build',
      kind === 'openttd' ? [
        'bld_train:',
        '        lda money', '        cmp #30', '        bcc bld_income',
        '        sec', '        sbc #30', '        sta money',
        '        inc trains', '        jsr beep_win',
        '        jsr draw_stats', '        jmp bld_income'
      ].join('\n') : '        nop',
      resOn ? [
        'bld_harvest:',
        '        lda px', '        sta tx', '        lda py', '        sta ty',
        '        jsr get_char',
        '        cmp #20', '        beq bld_wood',
        '        cmp #15', '        beq bld_stone',
        '        jmp bld_income',
        'bld_wood:',
        '        lda wood', '        clc', '        adc #5', '        sta wood',
        '        jmp bld_harvest_done',
        'bld_stone:',
        '        lda stone', '        clc', '        adc #5', '        sta stone',
        'bld_harvest_done:',
        '        lda px', '        sta tx', '        lda py', '        sta ty',
        '        lda #46', '        sta tchar',
        '        lda #$35', '        sta tcol',
        '        jsr put_char',
        '        jsr beep_hit', '        jsr draw_stats',
        '        jmp bld_income',
        'bld_soldier:',
        '        lda money', '        cmp #10', '        bcc bld_income',
        '        lda weapons', '        beq bld_income',
        '        lda money', '        sec', '        sbc #10', '        sta money',
        '        dec weapons', '        inc soldiers',
        '        jsr beep_win', '        jsr draw_stats',
        '        jmp bld_income',
        'bld_forge:',
        '        lda #23', '        sta tchar', '        lda #20', '        sta cost',
        '        jmp bld_build'
      ].join('\n') : '        nop',
      modernOn ? [
        'bld_road:',
        '        lda #61', '        sta tchar', '        lda #5', '        sta cost',
        '        jmp bld_build',
        'bld_power:',
        '        lda #5', '        sta tchar', '        lda #40', '        sta cost',
        '        jmp bld_build'
      ].join('\n') : '        nop',
      'bld_build:',
      '        lda money', '        cmp cost', '        bcc bld_income',
      resOn ? [
        '        lda wood', '        cmp #5', '        bcc bld_income',
        '        lda stone', '        cmp #5', '        bcc bld_income',
        '        lda wood', '        sec', '        sbc #5', '        sta wood',
        '        lda stone', '        sec', '        sbc #5', '        sta stone'
      ].join('\n') : '        nop',
      '        lda money', '        sec', '        sbc cost', '        sta money',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        inc buildings',
      modernOn ? [
        '        lda tchar', '        cmp #5', '        bne bld_not_power',
        '        lda energy', '        clc', '        adc #10', '        sta energy',
        'bld_not_power:'
      ].join('\n') : '        nop',
      resOn ? [
        '        lda tchar', '        cmp #23', '        bne bld_not_forge',
        '        lda weapons', '        clc', '        adc #5', '        sta weapons',
        'bld_not_forge:'
      ].join('\n') : '        nop',
      '        jsr beep_win', '        jsr draw_stats',
      '        lda buildings', '        cmp #' + goalBuildings,
      '        bcs win_game',
      'bld_income:',
      '        dec income_cnt', '        bne bld_loop_jmp',
      '        lda #50', '        sta income_cnt',
      '        lda buildings', '        sta tmp',
      kind === 'openttd' ? [
        '        lda trains', '        asl a', '        clc', '        adc tmp',
        '        sta tmp'
      ].join('\n') : '        nop',
      modernOn ? [
        '        lda buildings', '        cmp energy', '        bcc bld_income_full',
        '        lda tmp', '        lsr a', '        sta tmp',
        'bld_income_full:'
      ].join('\n') : '        nop',
      '        lda money', '        clc', '        adc tmp', '        sta money',
      '        bcc bld_income_done',
      '        lda #255', '        sta money',
      'bld_income_done:',
      '        lda money', '        sta score',
      '        jsr draw_hud', '        jsr draw_stats',
      'bld_loop_jmp:',
      '        jmp bld_loop',
      'draw_land:',
      '        ldy #4',
      'dl_row:',
      '        sty cnt2', '        ldx #0',
      'dl_col:',
      '        stx cnt', '        stx tx',
      '        lda cnt2', '        sta ty',
      '        jsr get_char',
      '        cmp #32', '        beq dl_grass',
      '        cmp #46', '        beq dl_next',
      '        jmp dl_next',
      'dl_grass:',
      '        lda cnt', '        clc', '        adc cnt2', '        and #7',
      '        bne dl_dot',
      '        lda #20', '        sta tchar',
      '        lda #$35', '        sta tcol',
      '        jmp dl_put',
      'dl_dot:',
      '        lda #46', '        sta tchar',
      '        lda #$35', '        sta tcol',
      'dl_put:',
      '        jsr put_char',
      'dl_next:',
      '        ldx cnt', '        inx', '        cpx #40', '        bne dl_col',
      '        ldy cnt2', '        iny', '        cpy #24', '        bne dl_row',
      '        rts',
      'draw_cursor:',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda #43', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jmp put_char',
      'draw_stats:',
      '        lda #2', '        sta ty', '        lda #2', '        sta tx',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_money', '        sta ptr',
      '        lda #>s_money', '        sta ptr+1',
      '        jsr print_str',
      '        lda #8', '        sta tx', '        lda #2', '        sta ty',
      '        lda money', '        jsr print_num',
      '        lda #14', '        sta tx', '        lda #2', '        sta ty',
      '        lda #<s_bld', '        sta ptr',
      '        lda #>s_bld', '        sta ptr+1',
      '        jsr print_str',
      '        lda #21', '        sta tx', '        lda #2', '        sta ty',
      '        lda buildings', '        jsr print_num',
      resOn ? [
        '        lda #26', '        sta tx', '        lda #2', '        sta ty',
        '        lda #<s_wood', '        sta ptr',
        '        lda #>s_wood', '        sta ptr+1',
        '        jsr print_str',
        '        lda #31', '        sta tx', '        lda #2', '        sta ty',
        '        lda wood', '        jsr print_num'
      ].join('\n') : '        nop',
      '        rts',
      's_money: db "PENZ",0',
      's_bld: db "EPULET",0',
      's_wood: db "FA",0',
      GRID_VARS,
      'money: db 100','wood: db 20','stone: db 20','weapons: db 0',
      'soldiers: db 0','buildings: db 0','energy: db 0','trains: db 0',
      'cost: db 0','income_cnt: db 50'
    ];
    var controls = ['QAOP = KURZOR',
      kind === 'openttd' ? '1/2/3 EPIT  4 = VONAT' : '1 = HAZ 2 = VAROS 3 = FARM'];
    if (resOn) controls.push('SPACE = GYIJTES 4 KATONA 5 KOVACS');
    if (modernOn) controls.push('6 = UT 7 = ERomu');
    controls.push('RUN/STOP = KILEPES');
    return buildGame(P, desc, controls, L.join('\n'), null, G);
  }
  function tplOpenttd(p) {
    return builderGame(p, 'VASUTMAGNAS',
      'Epits varosokat es vegyel vonatokat!', 'openttd');
  }
  function tplSettlers(p) {
    return builderGame(p, 'TELEPESEK',
      'Epits hazakat, farmokat, varosokat!', 'settlers');
  }

  /* ---------------- hasznos appok ---------------- */
  function tplNaptar(p) {
    var P = params(p, 'NAPTAR');
    var o = optObj(p, ['year','month','day']);
    var year = clampInt(o.year != null ? o.year : P.raw.year, 2026, 1900, 2100);
    var month = clampInt(o.month != null ? o.month : P.raw.month, 12, 1, 12);
    var day = clampInt(o.day != null ? o.day : P.raw.day, 15, 1, 31);
    var months = ['JANUAR','FEBRUAR','MARCIUS','APRILIS','MAJUS','JUNIUS',
      'JULIUS','AUGUSZTUS','SZEPTEMBER','OKTOBER','NOVEMBER','DECEMBER'];
    var L = [
      'game_start:',
      '        lda #<' + year, '        sta year_lo',
      '        lda #>' + year, '        sta year_hi',
      '        lda #' + month, '        sta month_v',
      '        lda #' + day, '        sta day_v',
      '        jsr draw_cal',
      'cal_loop:',
      '        jsr wait_frame',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne cal_loop',
      '        lda #8', '        sta pace_cnt',
      ifKey('O', 'cal_prev_m'),
      ifKey('P', 'cal_next_m'),
      ifKey('Q', 'cal_prev_y'),
      ifKey('A', 'cal_next_y'),
      '        jmp cal_loop',
      'cal_prev_m:',
      '        dec month_v', '        bne cal_redraw',
      '        lda #12', '        sta month_v',
      '        lda year_lo', '        bne cal_pm_dec',
      '        dec year_hi',
      'cal_pm_dec:', '        dec year_lo',
      '        jmp cal_redraw',
      'cal_next_m:',
      '        inc month_v', '        lda month_v', '        cmp #13',
      '        bcc cal_redraw',
      '        lda #1', '        sta month_v',
      '        inc year_lo', '        bne cal_redraw', '        inc year_hi',
      '        jmp cal_redraw',
      'cal_prev_y:',
      '        lda year_lo', '        bne cal_py_dec', '        dec year_hi',
      'cal_py_dec:', '        dec year_lo', '        jmp cal_redraw',
      'cal_next_y:',
      '        inc year_lo', '        bne cal_redraw', '        inc year_hi',
      'cal_redraw:',
      '        jsr draw_cal',
      '        jmp cal_loop',
      'draw_cal:',
      '        jsr cls_bg',
      '        lda #2', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda month_v', '        sec', '        sbc #1', '        asl a',
      '        tax', '        lda month_ptrs,x', '        sta ptr',
      '        lda month_ptrs+1,x', '        sta ptr+1',
      '        jsr print_center',
      '        lda #4', '        sta ty', '        lda #17', '        sta tx',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda year_lo', '        sta tmp', '        lda year_hi', '        sta tmp2',
      '        jsr print_year',
      '        lda #6', '        sta ty', '        lda #4', '        sta tx',
      '        lda #<s_week', '        sta ptr',
      '        lda #>s_week', '        sta ptr+1',
      '        jsr print_str',
      /* hónap napjainak száma */
      '        ldx month_v', '        dex', '        lda month_days,x',
      '        sta mdays',
      '        lda month_v', '        cmp #2', '        bne cal_first',
      '        lda year_lo', '        and #3', '        bne cal_first',
      '        lda #29', '        sta mdays',
      'cal_first:',
      /* első nap hétköznapja közelítés: (év + hónap) mod 7 */
      '        lda year_lo', '        clc', '        adc month_v',
      'cal_mod:',
      '        cmp #7', '        bcc cal_mod_done',
      '        sec', '        sbc #7', '        jmp cal_mod',
      'cal_mod_done:',
      '        sta first_dow',
      '        lda #1', '        sta cur_day',
      'cal_day_loop:',
      '        lda cur_day', '        clc', '        adc first_dow',
      '        sec', '        sbc #1', '        sta tmp',
      '        ldx #0',
      'cal_div7:',
      '        lda tmp', '        cmp #7', '        bcc cal_div_done',
      '        sec', '        sbc #7', '        sta tmp', '        inx',
      '        jmp cal_div7',
      'cal_div_done:',
      '        txa', '        asl a', '        clc', '        adc #8',
      '        sta ty',
      '        lda tmp', '        asl a', '        asl a',
      '        clc', '        adc #4', '        sta tx',
      '        lda cur_day', '        cmp day_v', '        beq cal_highlight',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        jmp cal_print_day',
      'cal_highlight:',
      '        lda #$32', '        sta tcol',
      'cal_print_day:',
      '        lda cur_day', '        jsr print_num',
      '        inc cur_day',
      '        lda cur_day', '        cmp mdays', '        bcc cal_day_loop',
      '        beq cal_day_loop',
      '        lda #22', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda #<s_cal_help', '        sta ptr',
      '        lda #>s_cal_help', '        sta ptr+1',
      '        jsr print_center',
      '        rts',
      'print_year:',
      '        lda tmp2', '        cmp #7', '        bcc py_19',
      '        lda #50', '        sta tchar', '        jsr put_char',
      '        inc tx', '        lda #48', '        sta tchar', '        jsr put_char',
      '        inc tx',
      '        lda tmp', '        sec', '        sbc #208', '        sta tmp',
      '        jmp py_rest',
      'py_19:',
      '        lda #49', '        sta tchar', '        jsr put_char',
      '        inc tx', '        lda #57', '        sta tchar', '        jsr put_char',
      '        inc tx',
      '        lda tmp', '        sec', '        sbc #108', '        sta tmp',
      'py_rest:',
      '        ldx #0',
      'py_tens:',
      '        lda tmp', '        cmp #10', '        bcc py_ones',
      '        sec', '        sbc #10', '        sta tmp', '        inx',
      '        jmp py_tens',
      'py_ones:',
      '        txa', '        clc', '        adc #48', '        sta tchar',
      '        jsr put_char', '        inc tx',
      '        lda tmp', '        clc', '        adc #48', '        sta tchar',
      '        jsr put_char',
      '        rts',
      's_week: db "H   K   SZE CS  P   SZO V",0',
      's_cal_help: db "O/P = HONAP  Q/A = EV  RUN/STOP = KILEPES",0',
      'month_days: db 31,28,31,30,31,30,31,31,30,31,30,31',
      'month_ptrs: dw ' + months.map(function (_, i) { return 's_mon' + i; }).join(','),
      months.map(function (m, i) {
        return 's_mon' + i + ': db ' + asmStr(m) + ',0';
      }).join('\n'),
      GRID_VARS,
      'year_lo: db 0','year_hi: db 0','month_v: db 12','day_v: db 15',
      'mdays: db 31','first_dow: db 0','cur_day: db 1'
    ];
    return buildGame(P, 'Naptar honapnezettel',
      ['O/P = HONAP  Q/A = EV', 'RUN/STOP = KILEPES'], L.join('\n'));
  }

  function tplSzerkeszto(p) {
    var P = params(p, 'SZOVEGSZERKESZTO');
    var o = optObj(p, ['text']);
    var initText = typeof o.text === 'string' ? o.text :
      (typeof P.raw.text === 'string' ? P.raw.text : '');
    var initLines = initText.split(/\n/).slice(0, 18).map(function (s) {
      return cleanText(s, '', 36);
    });
    /* billentyű -> karakter tábla (választó,maszk,képernyőkód) */
    var keyChars = [];
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('').forEach(function (ch) {
      if (KEYS[ch]) keyChars.push([KEYS[ch][0], KEYS[ch][1], screenCode(ch)]);
    });
    keyChars.push([0x7F, 0x10, 32]); /* space */
    var L = [
      'game_start:',
      '        jsr cls_bg',
      '        lda #0', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #<s_ed_title', '        sta ptr',
      '        lda #>s_ed_title', '        sta ptr+1',
      '        jsr print_center',
      '        lda #1', '        sta px', '        lda #3', '        sta py',
      '        lda #0', '        sta char_count', '        sta blink',
      '        jsr draw_count'
    ];
    initLines.forEach(function (s, i) {
      if (!s) return;
      L.push('        lda #' + (3 + i), '        sta ty',
        '        lda #1', '        sta tx',
        '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
        '        lda #<s_init' + i, '        sta ptr',
        '        lda #>s_init' + i, '        sta ptr+1',
        '        jsr print_str');
    });
    if (initLines.length)
      L.push('        lda #' + Math.min(20, 3 + initLines.length),
        '        sta py');
    L.push(
      'ed_loop:',
      '        jsr wait_frame',
      ifKey('ESC', 'exit_basic'),
      '        inc blink',
      '        lda blink', '        and #31', '        bne ed_keys',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        jsr get_char', '        eor #128', '        sta tchar',
      '        lda #$07', '        sta tcol',
      '        jsr put_char',
      'ed_keys:',
      '        dec pace_cnt', '        bne ed_loop',
      '        lda #6', '        sta pace_cnt',
      ifKey('RETURN', 'ed_enter'),
      ifKey('LEFT', 'ed_left'),
      ifKey('RIGHT', 'ed_right'),
      ifKey('UP', 'ed_up'),
      ifKey('DOWN', 'ed_down'),
      /* törlés: DEL billentyű választó FE maszk 01 */
      '        lda #$fe', '        ldx #$01', '        jsr key_test',
      '        bcs ed_back',
      /* karaktertábla végigpásztázása */
      '        ldx #0',
      'ed_scan:',
      '        stx cnt',
      '        lda key_tab,x', '        sta tmp2',
      '        lda key_tab+1,x', '        tax',
      '        lda tmp2', '        jsr key_test',
      '        bcc ed_scan_next',
      '        ldx cnt',
      '        lda key_tab+2,x', '        sta tchar',
      '        jmp ed_type',
      'ed_scan_next:',
      '        ldx cnt', '        inx', '        inx', '        inx',
      '        cpx #' + (keyChars.length * 3), '        bne ed_scan',
      '        jmp ed_loop',
      'ed_type:',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        jsr put_char',
      '        inc char_count',
      '        inc px',
      '        lda px', '        cmp #39', '        bcc ed_typed',
      '        lda #1', '        sta px', '        inc py',
      'ed_typed:',
      '        jsr beep_hit', '        jsr draw_count',
      '        jmp ed_loop',
      'ed_enter:',
      '        lda #1', '        sta px', '        inc py',
      '        lda py', '        cmp #23', '        bcc ed_loop_jmp',
      '        lda #23', '        sta py',
      '        jmp ed_loop',
      'ed_left:',
      '        lda px', '        cmp #1', '        beq ed_loop_jmp',
      '        dec px', '        jmp ed_loop',
      'ed_right:',
      '        lda px', '        cmp #38', '        bcs ed_loop_jmp',
      '        inc px', '        jmp ed_loop',
      'ed_up:',
      '        lda py', '        cmp #3', '        beq ed_loop_jmp',
      '        dec py', '        jmp ed_loop',
      'ed_down:',
      '        lda py', '        cmp #23', '        bcs ed_loop_jmp',
      '        inc py', '        jmp ed_loop',
      'ed_back:',
      '        lda px', '        cmp #1', '        beq ed_loop_jmp',
      '        dec px',
      '        lda px', '        sta tx', '        lda py', '        sta ty',
      '        lda #32', '        sta tchar',
      '        lda #$71', '        sta tcol',
      '        jsr put_char',
      '        lda char_count', '        beq ed_loop_jmp',
      '        dec char_count', '        jsr draw_count',
      'ed_loop_jmp:',
      '        jmp ed_loop',
      'draw_count:',
      '        lda #24', '        sta ty', '        lda #2', '        sta tx',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #<s_chars', '        sta ptr',
      '        lda #>s_chars', '        sta ptr+1',
      '        jsr print_str',
      '        lda #14', '        sta tx', '        lda #24', '        sta ty',
      '        lda char_count', '        jsr print_num',
      '        rts',
      's_ed_title: db "SZOVEGSZERKESZTO - RUN/STOP KILEP",0',
      's_chars: db "KARAKTEREK:",0',
      initLines.map(function (s, i) {
        return s ? 's_init' + i + ': db ' + asmStr(s) + ',0' : '';
      }).filter(Boolean).join('\n'),
      'key_tab:',
      dbLines(keyChars.reduce(function (a, k) { return a.concat(k); }, []), 15),
      GRID_VARS,
      'char_count: db 0','blink: db 0'
    );
    return buildGame(P, 'Szovegszerkeszto gepelessel',
      ['GEPELJ A BILLENTYUZETEN', 'RETURN = UJ SOR  RUN/STOP = KILEPES'],
      L.join('\n'));
  }

  function tplSzamologep(p) {
    var P = params(p, 'SZAMOLOGEP');
    var L = [
      'game_start:',
      '        lda #0', '        sta num_a', '        sta num_b',
      '        sta oper', '        sta entering_b',
      '        jsr draw_calc',
      'calc_loop:',
      '        jsr wait_frame',
      ifKey('ESC', 'exit_basic'),
      '        dec pace_cnt', '        bne calc_loop',
      '        lda #8', '        sta pace_cnt',
      ifKey('Q', 'calc_clear'),
      ifKey('SPACE', 'calc_oper'),
      ifKey('RETURN', 'calc_equals')
    ];
    '0123456789'.split('').forEach(function (d) {
      L.push(ifKey(d, 'calc_digit_' + d));
    });
    L.push('        jmp calc_loop');
    '0123456789'.split('').forEach(function (d) {
      L.push('calc_digit_' + d + ':',
        '        lda #' + d, '        sta digit_v',
        '        jmp calc_add_digit');
    });
    L.push(
      'calc_add_digit:',
      '        lda entering_b', '        bne calc_add_b',
      '        lda num_a', '        cmp #25', '        bcs calc_loop_jmp',
      '        asl a', '        sta tmp',
      '        asl a', '        asl a', '        clc', '        adc tmp',
      '        clc', '        adc digit_v', '        sta num_a',
      '        jmp calc_redraw',
      'calc_add_b:',
      '        lda num_b', '        cmp #25', '        bcs calc_loop_jmp',
      '        asl a', '        sta tmp',
      '        asl a', '        asl a', '        clc', '        adc tmp',
      '        clc', '        adc digit_v', '        sta num_b',
      '        jmp calc_redraw',
      'calc_clear:',
      '        lda #0', '        sta num_a', '        sta num_b',
      '        sta entering_b', '        sta result', '        sta remainder',
      '        jmp calc_redraw',
      'calc_oper:',
      '        inc oper', '        lda oper', '        and #3', '        sta oper',
      '        lda #1', '        sta entering_b',
      '        jmp calc_redraw',
      'calc_equals:',
      '        lda oper', '        beq calc_add',
      '        cmp #1', '        beq calc_sub',
      '        cmp #2', '        beq calc_mul',
      '        jmp calc_div',
      'calc_add:',
      '        lda num_a', '        clc', '        adc num_b', '        sta result',
      '        lda #0', '        sta remainder',
      '        jmp calc_redraw',
      'calc_sub:',
      '        lda num_a', '        sec', '        sbc num_b', '        sta result',
      '        lda #0', '        sta remainder',
      '        jmp calc_redraw',
      'calc_mul:',
      '        lda #0', '        sta result',
      '        ldx num_b',
      'calc_mul_loop:',
      '        cpx #0', '        beq calc_mul_done',
      '        lda result', '        clc', '        adc num_a', '        sta result',
      '        dex', '        jmp calc_mul_loop',
      'calc_mul_done:',
      '        lda #0', '        sta remainder',
      '        jmp calc_redraw',
      'calc_div:',
      '        lda num_b', '        beq calc_error',
      '        lda num_a', '        sta remainder',
      '        lda #0', '        sta result',
      'calc_div_loop:',
      '        lda remainder', '        cmp num_b', '        bcc calc_redraw',
      '        sec', '        sbc num_b', '        sta remainder',
      '        inc result',
      '        jmp calc_div_loop',
      'calc_error:',
      '        jsr beep_bad',
      '        lda #255', '        sta result',
      'calc_redraw:',
      '        jsr draw_calc',
      'calc_loop_jmp:',
      '        jmp calc_loop',
      'draw_calc:',
      '        jsr cls_bg',
      '        lda #3', '        sta ty',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        lda #<s_calc_title', '        sta ptr',
      '        lda #>s_calc_title', '        sta ptr+1',
      '        jsr print_center',
      '        lda #8', '        sta ty', '        lda #10', '        sta tx',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda num_a', '        jsr print_num',
      '        lda #15', '        sta tx', '        lda #8', '        sta ty',
      '        ldx oper', '        lda oper_tab,x', '        sta tchar',
      '        lda #$' + vicCol(P.accent).toString(16), '        sta tcol',
      '        jsr put_char',
      '        lda #18', '        sta tx', '        lda #8', '        sta ty',
      '        lda #$' + vicCol(P.ink).toString(16), '        sta tcol',
      '        lda num_b', '        jsr print_num',
      '        lda #23', '        sta tx', '        lda #8', '        sta ty',
      '        lda #61', '        sta tchar',
      '        jsr put_char',
      '        lda #26', '        sta tx', '        lda #8', '        sta ty',
      '        lda result', '        jsr print_num',
      '        lda #12', '        sta ty', '        lda #10', '        sta tx',
      '        lda #<s_rem', '        sta ptr',
      '        lda #>s_rem', '        sta ptr+1',
      '        jsr print_str',
      '        lda #20', '        sta tx', '        lda #12', '        sta ty',
      '        lda remainder', '        jsr print_num',
      '        lda #18', '        sta ty',
      '        lda #<s_calc_help', '        sta ptr',
      '        lda #>s_calc_help', '        sta ptr+1',
      '        jsr print_center',
      '        lda #20', '        sta ty',
      '        lda #<s_calc_help2', '        sta ptr',
      '        lda #>s_calc_help2', '        sta ptr+1',
      '        jsr print_center',
      '        rts',
      'oper_tab: db 43,45,42,47',
      's_calc_title: db "SZAMOLOGEP",0',
      's_rem: db "MARADK:",0',
      's_calc_help: db "SZAMOK: BEVITEL  SPACE: MUVELET",0',
      's_calc_help2: db "RETURN: SZAMITAS  Q: TORLES",0',
      GRID_VARS,
      'num_a: db 0','num_b: db 0','oper: db 0','entering_b: db 0',
      'result: db 0','remainder: db 0','digit_v: db 0'
    );
    return buildGame(P, 'Szamologep negy muvelettel',
      ['SZAMOK + SPACE MUVELET', 'RETURN = SZAMITAS, RUN/STOP = KILEP'],
      L.join('\n'));
  }

  function reachableMapCells(rows) {
    var seen = {}, queue = [[1, 1]], cells = [];
    seen['1,1'] = true;
    for (var head = 0; head < queue.length; head++) {
      var q = queue[head], x = q[0], y = q[1];
      if (y < 0 || y >= rows.length || x < 0 || x >= rows[y].length ||
          rows[y][x] === '#') continue;
      cells.push([x, y]);
      [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].forEach(function (next) {
        var key = next[0] + ',' + next[1];
        if (!seen[key]) { seen[key] = true; queue.push(next); }
      });
    }
    return cells;
  }

  function gyujtoMaps(P) {
    var o = optObj(P.raw, ['levels', 'enemies', 'stars', 'fixedStar', 'starX', 'starY']);
    var levels = clampInt(o.levels, 3, 1, 5);
    var stars = clampInt(o.stars, 3, 3, 20);
    var bonusStars = 4;
    var enemies = clampInt(o.enemies, 2, 0, 2);
    var fixed = optOn(o.fixedStar);
    var starX = clampInt(o.starX, 3, 1, 30);
    var starY = clampInt(o.starY, 1, 1, 18);
    var fixedKey = starX + ',' + starY;
    if (fixed && ((starX === 1 && starY === 1) || (starX === 2 && starY === 1) ||
        (starX === 1 && starY === 2) || (starX === 30 && starY === 1) ||
        (starX === 30 && starY === 18) || (starX === 29 && starY === 18) ||
        (starX === 30 && starY === 17)))
      throw new Error('A fixedStar cellája a kezdő- vagy ellenfélpozíció; válassz másik cellát');
    var maps = [];
    for (var level = 0; level < levels; level++) {
      var baseSeed = 7300 + level * 997 + P.difficulty * 31;
      var rows = null, needed = stars + bonusStars - (fixed ? 1 : 0);
      for (var attempt = 0; attempt < 64 && !rows; attempt++) {
        var trial = mazeRows(baseSeed + attempt * 7919);
        var reserved = {};
        [[1,1],[2,1],[1,2],[30,1],[30,18],[29,18],[30,17]].forEach(function (q) {
          reserved[q[0] + ',' + q[1]] = true;
          trial[q[1]][q[0]] = ' ';
        });
        var reachable = reachableMapCells(trial), reachableKeys = {};
        reachable.forEach(function (q) { reachableKeys[q[0] + ',' + q[1]] = true; });
        if (fixed && (!reachableKeys[fixedKey] ||
            (trial[starY][starX] !== '.' && trial[starY][starX] !== ' '))) continue;
        var trialCandidates = reachable.filter(function (q) {
          var key = q[0] + ',' + q[1], cell = trial[q[1]][q[0]];
          return (cell === '.' || cell === ' ') && !reserved[key] && key !== fixedKey;
        });
        if (trialCandidates.length < needed) continue;
        var shuffleSeed = baseSeed + attempt * 7919;
        for (var i = trialCandidates.length - 1; i > 0; i--) {
          shuffleSeed = (shuffleSeed * 1103515245 + 12345) & 0x7FFFFFFF;
          var j = shuffleSeed % (i + 1), tmp = trialCandidates[i];
          trialCandidates[i] = trialCandidates[j]; trialCandidates[j] = tmp;
        }
        if (fixed) trial[starY][starX] = '*';
        for (var n = 0; n < needed; n++) {
          var q = trialCandidates[n]; trial[q[1]][q[0]] = '*';
        }
        rows = trial;
      }
      if (!rows)
        throw new Error('A csillaggyűjtő pályához nincs elég elérhető szabad cella; csökkentsd a stars/levels értéket');
      maps.push(rows);
    }
    return { maps: maps, levels: levels, stars: stars, bonusStars: bonusStars, enemies: enemies };
  }

  function tplGyujtogetos(p) {
    var P = params(p, 'CSILLAGGYUJTES');
    var info = gyujtoMaps(P);
    var levels = info.levels, target = info.stars, enemies = info.enemies;
    var L = [];
    function add() { for (var i = 0; i < arguments.length; i++) L.push(arguments[i]); }
    add('game_start:', '        lda #1', '        sta level', 'level_select:',
      '        lda level');
    for (var i = 1; i <= levels; i++) add('        cmp #' + i, '        beq gy_level' + i);
    add('        jmp gy_level1');
    for (var j = 1; j <= levels; j++) {
      add('gy_level' + j + ':', '        lda #<map_level' + j,
        '        sta map_ptr', '        lda #>map_level' + j,
        '        sta map_ptr+1', '        jmp gy_level_common');
    }
    add('gy_level_common:', '        jsr cls_bg', '        lda #0', '        sta collected',
      '        lda #' + (P.time & 255), '        sta time_sec',
      '        lda #' + ((P.time >> 8) & 255), '        sta time_hi',
      '        lda #50', '        sta frame_cnt',
      '        lda #1', '        sta px', '        sta py',
      '        jsr draw_map', '        jsr draw_hud', '        jsr draw_player');
    if (enemies > 0) {
      add('        lda #30', '        sta gx', '        lda #1', '        sta gy',
        '        lda #46', '        sta g_under', '        jsr g_draw');
    }
    if (enemies > 1) {
      add('        lda #30', '        sta hx', '        lda #18', '        sta hy',
        '        lda #46', '        sta h_under', '        jsr h_draw');
    }
    add('gy_loop:', '        jsr wait_frame', '        jsr tick_time',
      '        bcs gy_timeout', '        dec pace_cnt', '        bne gy_ghosts',
      '        lda pace_v', '        sta pace_cnt', '        jsr pm_move',
      '        lda moved', '        beq gy_ghosts', '        lda step_char',
      '        cmp #42', '        bne gy_draw', '        inc collected',
      '        inc score', '        jsr beep_hit', '        jsr draw_hud',
      '        lda collected', '        cmp #' + target, '        bcc gy_draw',
      '        jmp gy_next_level', 'gy_draw:', '        jsr draw_player',
      '        jsr draw_hud', 'gy_ghosts:');
    if (enemies > 0) {
      add('        jsr g_step', '        lda gx', '        cmp px',
        '        bne gy_ghost_h', '        lda gy', '        cmp py',
        '        beq gy_life_lost', 'gy_ghost_h:');
    }
    if (enemies > 1) {
      add('        jsr h_step', '        lda hx', '        cmp px',
        '        bne gy_ghosts_done', '        lda hy', '        cmp py',
        '        beq gy_life_lost');
    }
    add('gy_ghosts_done:', '        jmp gy_loop', 'gy_next_level:',
      '        lda level', '        cmp #' + levels, '        beq win_game',
      '        inc level', '        jmp level_select', 'gy_timeout:',
      'gy_life_lost:', '        dec lives', '        jsr beep_bad',
      '        lda lives', '        beq lose_game', '        jmp level_select',
      drawMapAsm(P, 'map_ptr', true), playerMoveAsm([], 'pm'));
    if (enemies > 0) add(ghostAsm('g', Math.max(8, 18 - P.difficulty * 2), 7, 0x32));
    if (enemies > 1) add(ghostAsm('h', Math.max(10, 22 - P.difficulty * 2), 8, 0x34));
    add(GRID_VARS, 'level: db 1', 'collected: db 0', 'map_ptr: dw map_level1');
    info.maps.forEach(function (rows, index) {
      add('map_level' + (index + 1) + ':', mapDb(rows));
    });
    return buildGame(P, c64Description(P, info),
      ['Q/A/O/P = MOZGAS', 'GYUJTS ' + target + ' CSILLAGOT/Palya',
       'ESC = KILEPES'], L.join('\n'));
  }
  function c64Description(P, info) {
    return info.levels + ' palya, ' + info.enemies + ' ellenfel, VIC-II 16 szin, SID + hardver sprite';
  }

  var TEMPLATES = {
    gyujtogetos_mc: { desc: 'C64 64K többpályás csillaggyűjtés VIC-II színnel, SID hanggal és hardver sprite-okkal; opciók: stars, levels, enemies, fixedStar, starX, starY, globális grafikai opciók', options: ['stars','levels','enemies','fixedStar','starX','starY','loadingScreen','background','settings','sprites'], build: tplGyujtogetos },
    labirintus_mc: { desc: 'Labirintus szellemmel, pontokkal, kijárattal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplLabirintus },
    platform_mc: { desc: 'Platformjáték gravitációval, csillagokkal; opciók: instructions, collectibles, enemies, goal; globális opciók: loadingScreen, background, settings, sprites', options: ['instructions','collectibles','enemies','goal','loadingScreen','background','settings','sprites'], build: tplPlatform },
    galaga_mc: { desc: 'Űrhajós lövöldözős idegen flottával; opciók: twoPlayer, bonusLevel, coins, shop, wavePattern; globális opciók: loadingScreen, background, settings, sprites', options: ['twoPlayer','bonusLevel','coins','shop','wavePattern','loadingScreen','background','settings','sprites'], build: tplGalaga },
    pacman_mc: { desc: 'Pontgyűjtés labirintusban, szellemekkel; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplPacman },
    fps_mc: { desc: 'Első személyű labirintus sugárvetéssel; opciók: wallVariety, aliens, handWeapon, weaponSwitch, pickups, goal, splitScreen (versus/coop osztott képernyő); globális opciók: loadingScreen, background, settings, sprites', options: ['wallVariety','aliens','handWeapon','weaponSwitch','pickups','goal','splitScreen','loadingScreen','background','settings','sprites'], build: tplFps },
    thirdperson_mc: { desc: 'Hátulnézetes kaland perspektív úttal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplThird },
    openttd_mc: { desc: 'Vasútvonal-építő városokkal, vonatokkal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplOpenttd },
    settlers_mc: { desc: 'Telepes-építő házakkal, farmokkal; opciók: resources (fa/kő/fegyver/katona), modern (út/energia), goal; globális opciók: loadingScreen, background, settings, sprites', options: ['resources','modern','goal','loadingScreen','background','settings','sprites'], build: tplSettlers },
    kaland_mc: { desc: 'Grafikus kaland kulccsal, kinccsel; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplKaland },
    autos_mc: { desc: 'Autós szimulátor görgő úttal; opció: splitScreen (versus/coop két játékos); globális opciók: loadingScreen, background, settings, sprites', options: ['splitScreen','loadingScreen','background','settings','sprites'], build: tplAutos },
    sokoban_mc: { desc: 'Doboztolás célokkal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplSokoban },
    snake_mc: { desc: 'Kígyó gyümölcsgyűjtéssel; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplSnake },
    donkey_mc: { desc: 'Hordós ugrálós létrákkal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplDonkey },
    breakout_mc: { desc: 'Falbontó ütővel, téglasorokkal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplBreakout },
    dungeon_mc: { desc: 'Kazamata kincsekkel, csapdákkal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplDungeon },
    rpg_mc: { desc: 'Felülnézetes RPG szörnyekkel, kinccsel; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplRpg },
    vonatos_mc: { desc: 'Vonat szimulátor állomásokkal; opció: splitScreen (versus/coop két játékos); globális opciók: loadingScreen, background, settings, sprites', options: ['splitScreen','loadingScreen','background','settings','sprites'], build: tplVonatos },
    repulos_mc: { desc: 'Repülős szimulátor leszállással; opció: splitScreen (versus/coop két játékos); globális opciók: loadingScreen, background, settings, sprites', options: ['splitScreen','loadingScreen','background','settings','sprites'], build: tplRepulos },
    naptar_mc: { desc: 'Hasznos app: naptár hónapnézettel, O/P hónap- és Q/A év-léptetéssel, kiemelt nappal; opciók: year, month, day; globális opciók: loadingScreen, background, settings, sprites', options: ['year','month','day','loadingScreen','background','settings','sprites'], build: tplNaptar },
    szovegszerkeszto_mc: { desc: 'Hasznos app: szövegszerkesztő gépeléssel, villogó kurzorral, nyilakkal, törléssel, karakterszámmal; opció: text; globális opciók: loadingScreen, background, settings, sprites', options: ['text','loadingScreen','background','settings','sprites'], build: tplSzerkeszto },
    szamologep_mc: { desc: 'Hasznos app: számológép összeadás/kivonás/szorzás/osztás műveletekkel, maradékkal; globális opciók: loadingScreen, background, settings, sprites', options: ['loadingScreen','background','settings','sprites'], build: tplSzamologep }
  };
  function resolveTemplate(p) {
    var name = String(p.template || '');
    var eng = String(p.engine || '').toLowerCase();
    if (eng === 'basic')
      throw new Error('C64-en csak gépi kódú váz van (engine mc), BASIC váz nincs');
    if (TEMPLATES[name]) return name;
    if (TEMPLATES[name + '_mc']) return name + '_mc';
    var alias = { akcio: 'galaga_mc', puzzle: 'sokoban_mc',
      strategia: 'openttd_mc', calendar: 'naptar_mc',
      editor: 'szovegszerkeszto_mc', calculator: 'szamologep_mc' };
    if (alias[name]) return alias[name];
    return name;
  }

  var SYS = [
    'You generate Commodore 64 games and useful apps inside RETROHUB. A built-in compiler turns your reply into a loadable .prg file. If compilation fails, the exact error is sent back to you; fix it and reply with the complete corrected code.',
    '',
    'For the structured workflow reply with an optional ```c64-plan JSON block followed by EXACTLY ONE source fenced block. Legacy single source blocks are also accepted. The plan describes genre, view, controls, levels, enemies, collectibles, score, lives, difficulty, time, sound, title, graphics, titleScreen and endScreens; C64 always uses the 64K profile.',
    '```c64-template',
    '{"template":"fps","title":"...","time":120,"difficulty":3}',
    '```',
    'Plan example: ```c64-plan {"genre":"gyujtogetos","engine":"mc","levels":3,"enemies":2} ``` then a source block.',
    'or ```asm ... ``` with 6502 assembly (ORG $080D, BASIC stub 10 SYS2061 added automatically).',
    '',
    'PREFER a template when the request fits one: templates are parameterized 6502 machine-code reference engines with VIC-II colour text graphics, hardware sprites on title/end screens, SID sound and joystick port 2 support. Distinguish fixed template data, parameters and genuinely generated assembly; report emulator and real-hardware proof separately. All templates are machine code; there is no BASIC engine on C64. Templates:',
    '- "gyujtogetos": multi-level star collection with HUD, score, lives, timer, SID effects, title/end screens and restart. Options stars (3-20), levels (1-5), enemies (0-2), fixedStar/starX/starY for deterministic tests; four bonus stars per level.',
    '- "labirintus": maze, QAOP movement, dots, chasing ghost, exit, countdown.',
    '- "platform": gravity platformer, Q jump, stars, flag goal. Options: instructions, collectibles, enemies, goal.',
    '- "galaga": space shooter, O/P move, SPACE fire, alien fleet. Options: twoPlayer, bonusLevel, coins, shop, wavePattern.',
    '- "pacman": dot maze, chasing ghosts, power stars.',
    '- "fps": first-person raycast maze, O/P turn, Q/A step, find the exit. Options: wallVariety, aliens, handWeapon, weaponSwitch, pickups, goal, splitScreen versus/coop.',
    '- "thirdperson": behind-view perspective road adventure.',
    '- "openttd": transport tycoon, buy trains (key 4), earn fares, money goal.',
    '- "settlers": builder, QAOP cursor, 1/2/3 build house/town/farm. Options: resources, modern, goal.',
    '- "kaland": graphic adventure, key, locked door, treasure, monster.',
    '- "autos": car simulator, Q throttle, A brake, O/P steering, distance goal. Option: splitScreen versus/coop.',
    '- "sokoban": box pushing onto goals.',
    '- "snake": snake, eat stars and grow.',
    '- "donkey": barrel platformer with ladders, reach the flag.',
    '- "breakout": brick breaker, O/P paddle.',
    '- "dungeon": dungeon crawl, treasures, traps, potions, monster, exit.',
    '- "rpg": top-down RPG, monsters, treasures, key and exit.',
    '- "vonatos": train simulator, stop gently at stations. Option: splitScreen versus/coop.',
    '- "repulos": flight simulator, land slowly on the runway. Option: splitScreen versus/coop.',
    '- "naptar": USEFUL APP calendar, month view with highlighted day, O/P month, Q/A year. Params/options: year (1900-2100), month, day.',
    '- "szovegszerkeszto": USEFUL APP text editor, type letters/digits, blinking cursor, arrows, delete, character counter. Option: text (initial text, \\n line breaks). No save.',
    '- "szamologep": USEFUL APP calculator, digits, SPACE cycles + - * /, RETURN computes, Q clears, remainder shown.',
    'Common params: title, time (20-600 s), difficulty (1-5), speed (1-9), lives (1-9), colours paper/wall/accent/ink/border (0-7: black blue red magenta green cyan yellow white). Extra params: galaga rows/cols, snake target, autos/repulos distance, vonatos stations, openttd/settlers goal, thirdperson distance.',
    'OPTIONS (real machine-code changes, not decoration): pass inside "options" object or as flat keys; the options object wins if both given. Omit options for the classic behaviour. Example: {"template":"fps","title":"URALLOMAS","options":{"aliens":true,"handWeapon":true,"splitScreen":"coop"}}',
    '- fps options: wallVariety (wall colour/pattern by cell and row); aliens bool|count (aliens approach and shoot, SPACE shoots back, HP shown); handWeapon (visible gun, muzzle flash); weaponSwitch (keys 1/2/3, ammo shown; implies handWeapon); pickups (health/ammo in the maze); goal string or {text,kills,pickups,exit}; splitScreen "versus"|"coop" (two half-screen raycast views, P1 QAOP+SPACE, P2 8/5 step, 4/6 turn, 0 fire).',
    '- galaga options: twoPlayer (second ship, P2 keys 4/6 move, shared score/lives); bonusLevel bool|1-3 (extra faster wave(s), double points); coins (killed aliens drop falling coins); shop (RETURN opens shop: 1 extra life, 2 rapid fire, 3 shield; paid with coins if coins on, else score); wavePattern "sine"|"zigzag"|"dive"|"swarm".',
    '- platform options: instructions bool|string; collectibles bool|count (coins besides stars); enemies bool|count (patrolling monsters, stomp from above); goal string|number (stars needed)|{text,stars,coins,score} checked at the flag.',
    '- settlers options: resources (wood/stone/weapon counters, SPACE harvests tree/rock, key 4 soldier, key 5 forge); modern (key 6 road, key 7 power plant adds energy, buildings over energy halve income); goal number (buildings)|string|{text,buildings,soldiers,money,energy}.',
    '- GLOBAL options for EVERY template: loadingScreen true|"space"|"race"|"castle"|"generic"|{theme,text}; background true|"stars"|"checker"|"grid"|"dots"; settings true (pre-start settings: Q/A select, O/P change speed/difficulty/sound, SPACE starts); sprites true (big title art and text-art effects; the title/end hardware sprites are separate); sound false disables SID initially.',
    '- autos/vonatos/repulos options: splitScreen "versus"|"coop" (two-player split view, P1 QAOP/QA, P2 digit keys 8/5/4/6).',
    'Vary the cliches: change title, theme, speed, difficulty and colours to fit the request; templates are engines, not fixed games.',
    '',
    'COMMODORE 64 KNOWLEDGE (hard-won, obey it):',
    '- 6510 CPU (6502 instruction set), 64K RAM. BASIC stub 10 SYS2061 at $0801, code ORG $080D, keep code+data below $A000 (BASIC ROM). Do NOT write the loader. Zero page $02-$0F is used by the template engine; free zero page from $10.',
    '- VIC-II video: 40x25 text, screen RAM $0400, colour RAM $D800 (low nibble only), border $D020, background $D021, control $D011=$1B, $D016=$08, $D018=$15. Colours 0-15 (0 black,1 white,2 red,3 cyan,4 purple,5 green,6 blue,7 yellow). Screen codes: A=1..Z=26, digits 48-57, space 32, solid block 160, @ = 0.',
    '- Hardware sprites: 8 sprites, positions $D000-$D00F, X-MSB $D010, enable $D015, Y-expand $D017, X-expand $D01D, colours $D027-$D02E, data pointers at screen+1016 ($07F8-$07FF), each pattern 64 bytes (24x21, 3 bytes/row), pointer value = address/64 within the 16K VIC bank. Templates already show two expanded sprites (ship+alien, data at $3000) on title/end screens and hide them in game.',
    '- SID sound $D400-$D418: voice1 freq $D400/$D401, pulse width $D402/$D403, control $D404 (bit0 gate, $10 triangle, $20 sawtooth, $40 pulse, $80 noise), attack/decay $D405, sustain/release $D406, volume/filter $D418 (low nibble volume, $0F max). Gate off by clearing bit0, do not zero the waveform bits mid-note.',
    '- Keyboard CIA1: write column selector (one bit low) to $DC00, read rows $DC01, pressed key bit = 0. Q: sel $7F mask $40; A: $FD/$04; O: $EF/$40; P: $DF/$02; SPACE: $7F/$10; RETURN: $FE/$02; RUN/STOP: $7F/$80; digits 1:$7F/$01 2:$7F/$08 3:$FD/$01 4:$FD/$08 5:$FB/$01 6:$FB/$08 7:$F7/$01 8:$F7/$08 9:$EF/$01 0:$EF/$08. Set $DC02=$FF (PA output), $DC03=$00 (PB input) at start.',
    '- Joystick port 2: write $FF to $DC00, read $DC00, active low bits: up $01, down $02, left $04, right $08, fire $10. Templates map it to Q/A/O/P/SPACE. Joystick port 1 shares $DC01 with keyboard rows and disturbs key scanning; prefer port 2.',
    '- Raster line low byte $D012 for frame sync (poll ~240, PAL). SEI at start; do NOT use TXS at entry because BASIC SYS needs its caller stack; exit with sprites off, SID off, CLI, RTS back to BASIC.',
    '- Traps: colour RAM is $D800 not $0800 (that is C16); screen is $0400 not $0C00; BASIC starts $0801 not $1001; cls writing 1024 bytes overwrites sprite pointers at $07F8, rewrite them after every clear; code at $A000+ executes BASIC ROM, not your RAM; $01 processor port banking is best left alone.',
    '- Honesty: templates are parameterized reference engines, not output program files. Distinguish fixed template data, parameters and genuinely generated assembly. Emulator proof and real-hardware proof are separate; loading is not proof.',
    '- Quality bar: title screen with instructions, HUD (score/lives/time), win AND lose endings, restart key, VIC colours used deliberately, SID effects for actions, no placeholder text.'
  ].join('\n');

  function extractBlock(text) {
    var source = String(text || '').replace(/```c64-plan\s*[\s\S]*?```/ig, '');
    var m = /```(c64-template|asm|6502|assembly)?\s*\n([\s\S]*?)```/i.exec(source);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = source.trim();
    if (/^\{/.test(t)) return { lang: 'c64-template', body: t };
    if (/\b(lda|sta|jmp|jsr|rts)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('A modell válaszában nincs felismerhető kódblokk (c64-template / asm kell)');
  }
  function compileReply(text, defaults) {
    var b = extractBlock(text);
    if (b.lang === 'c64-template' || /^\{/.test(b.body)) {
      var p;
      try { p = JSON.parse(b.body); }
      catch (e) { throw new Error('Hibás sablon-JSON: ' + e.message); }
      var merged = {};
      Object.keys(defaults || {}).forEach(function (k) { merged[k] = defaults[k]; });
      Object.keys(p).forEach(function (k) { merged[k] = p[k]; });
      if (p.options && defaults && defaults.options) {
        merged.options = Object.assign({}, defaults.options, p.options);
      }
      p = merged;
      var name = resolveTemplate(p);
      var t = TEMPLATES[name];
      if (!t) throw new Error('Ismeretlen sablon: ' + p.template +
        ' (van: ' + Object.keys(TEMPLATES).join(', ') + ')');
      var r = t.build(p);
      r.template = name;
      r.params = p;
      r.source = r.asm || '';
      return r;
    }
    return asmToPrg(b.body, defaults || {});
  }

  function c64PlanInteger(value, min, max, fallback, notes, name) {
    var number = parseInt(value, 10);
    if (isNaN(number)) {
      if (value != null) notes.push(name + ' érvénytelen, alapérték használva.');
      return fallback;
    }
    if (number < min || number > max) notes.push(name + ' ' + min + '–' + max + ' közé korlátozva.');
    return Math.max(min, Math.min(max, number));
  }
  function c64PlanText(value, fallback, max, notes) {
    var text = value == null ? fallback : String(value).toUpperCase();
    if (text.length > max) {
      notes.push('A cím ' + max + ' karakterre rövidítve.');
      text = text.slice(0, max);
    }
    return text || fallback;
  }
  function c64GuessGenre(request) {
    var text = String(request || '');
    if (/csillag|gyujt|collect/i.test(text)) return 'gyujtogetos';
    if (/labirintus|maze|pacman/i.test(text)) return 'labirintus';
    if (/galaga|urhajos|shooter|lovold/i.test(text)) return 'galaga';
    if (/platform|ugras|jump/i.test(text)) return 'platform';
    if (/autos|verseny|race/i.test(text)) return 'autos';
    if (/kaland|adventure/i.test(text)) return 'kaland';
    if (/snake|kigyo/i.test(text)) return 'snake';
    return 'labirintus';
  }
  function c64NormalizePlan(request, supplied, source, options) {
    var raw = supplied && typeof supplied === 'object' ? supplied : {};
    var notes = [];
    if (raw.memory != null && parseInt(raw.memory, 10) !== 64)
      notes.push('A C64 csak 64K profilt támogat; 64K használva.');
    var profile = C64_64K_PROFILE;
    var genre = String(raw.genre || c64GuessGenre(request)).toLowerCase();
    var engine = String(raw.engine || 'mc').toLowerCase();
    if (engine === 'basic') {
      notes.push('A C64 generátor csak gépi kódot támogat; BASIC kérés gépi kódra egyszerűsítve.');
      engine = 'mc';
    }
    if (['mc', 'machine', 'gepikod', 'asm'].indexOf(engine) < 0) {
      notes.push('Ismeretlen engine: ' + engine + '; gépi kód használva.');
      engine = 'mc';
    }
    var graphics = String(raw.graphics || 'VIC-II karaktergrafika/hardver sprite/SID');
    if (/\bHAM\b|\bAGA\b|\bTED\b/i.test(graphics)) {
      notes.push('A C64 VIC-II-t és SID-et használ; a kért grafika cserélve.');
      graphics = 'VIC-II karaktergrafika/hardver sprite/SID';
    }
    var plan = {
      memory: 64,
      genre: genre,
      view: String(raw.view || 'single-screen'),
      controls: String(raw.controls || 'QAOP'),
      levels: c64PlanInteger(raw.levels, 1, 5,
        genre === 'gyujtogetos' ? 3 : 1, notes, 'Pályaszám'),
      enemies: c64PlanInteger(raw.enemies, 0, 2,
        genre === 'gyujtogetos' ? 2 : 0, notes, 'Ellenfelek'),
      collectibles: raw.collectibles !== false,
      stars: c64PlanInteger(raw.stars, 3, 20, 3, notes, 'Csillagok'),
      score: raw.score !== false,
      lives: c64PlanInteger(raw.lives, 1, 9, 3, notes, 'Életek'),
      difficulty: c64PlanInteger(raw.difficulty, 1, 5, 2, notes, 'Nehézség'),
      time: c64PlanInteger(raw.time, 20, 600, 120, notes, 'Idő'),
      sound: optOn(raw.sound === undefined ? true : raw.sound),
      title: c64PlanText(raw.title, 'RETROHUB C64', 34, notes),
      graphics: graphics,
      titleScreen: raw.titleScreen !== false,
      endScreens: raw.endScreens !== false,
      engine: engine
    };
    if (!plan.titleScreen || !plan.endScreens)
      notes.push('A közös motor cím- és végképernyőt mindig készít.');
    return { plan: plan, notes: notes, source: source || 'heuristic', profile: profile };
  }
  function c64ReadPlan(text) {
    var match = /```c64-plan\s*([\s\S]*?)```/i.exec(String(text || ''));
    if (!match) return null;
    var plan;
    try { plan = JSON.parse(match[1].trim()); }
    catch (e) { throw new Error('Hibás c64-plan JSON: ' + e.message); }
    if (!plan || typeof plan !== 'object' || Array.isArray(plan))
      throw new Error('A c64-plan JSON objektum legyen.');
    return plan;
  }
  function c64SuggestTemplate(plan) {
    var machine = {
      labirintus: 'labirintus_mc', gyujtogetos: 'gyujtogetos_mc',
      platform: 'platform_mc', galaga: 'galaga_mc', akcio: 'galaga_mc',
      autos: 'autos_mc', kaland: 'kaland_mc', snake: 'snake_mc',
      pacman: 'pacman_mc', fps: 'fps_mc', thirdperson: 'thirdperson_mc',
      openttd: 'openttd_mc', strategia: 'openttd_mc', settlers: 'settlers_mc',
      varosepito: 'settlers_mc', szoveges: 'kaland_mc', dungeon: 'dungeon_mc',
      rpg: 'rpg_mc', sokoban: 'sokoban_mc', puzzle: 'sokoban_mc',
      donkey: 'donkey_mc', breakout: 'breakout_mc', vonatos: 'vonatos_mc',
      repulos: 'repulos_mc', repuloharc: 'repulos_mc', naptar: 'naptar_mc',
      calendar: 'naptar_mc', szovegszerkeszto: 'szovegszerkeszto_mc',
      editor: 'szovegszerkeszto_mc', szamologep: 'szamologep_mc',
      calculator: 'szamologep_mc'
    };
    return machine[plan && plan.genre] || 'labirintus_mc';
  }
  function c64CheckResult(result, profile) {
    profile = profile || C64_64K_PROFILE;
    var issues = [];
    if (!result || !result.bytes || result.bytes.length !== result.size) {
      issues.push('A kimenet mérete és bájt tömbje nem egyezik.');
      return issues;
    }
    if (result.size > profile.imageLimit)
      issues.push('A .prg kép nagyobb a ' + profile.name + ' korlátnál.');
    if (result.mcSize > profile.machineCodeLimit)
      issues.push('A gépi kód túllépi a ' + profile.machineCodeLimit + ' bájtos munkakorlátot.');
    if (result.org !== profile.org)
      issues.push('A ORG ' + result.org + ' nem a ' + profile.name + ' betöltőjéhez tartozó $080D cím.');
    if (result.addressEnd != null && result.addressEnd > profile.addressLimit)
      issues.push('A gépi kód vége túllépi a ' + profile.name + ' határát.');
    if (result.org != null && result.mcSize != null && result.addressEnd != null &&
        result.addressEnd !== result.org + result.mcSize)
      issues.push('A ORG, a gépi kód mérete és a kód vége nem konzisztens.');
    if (result.bytes.length >= 2 &&
        (result.bytes[0] | (result.bytes[1] << 8)) !== 0x0801)
      issues.push('A PRG betöltési címe nem $0801.');
    if (result.memory != null && result.memory !== profile.memory)
      issues.push('Az eredmény memóriaprofilja eltér a tervtől.');
    if (result.profile && result.profile !== profile.name)
      issues.push('Az eredmény profilja eltér a tervtől.');
    return issues;
  }
  function c64MakeReport(result, planInfo, issues) {
    var profile = planInfo.profile || C64_64K_PROFILE;
    return {
      machine: profile.name,
      memory: profile.memory,
      sizeBytes: result.size,
      machineCodeBytes: result.mcSize == null ? null : result.mcSize,
      org: result.org == null ? null : result.org,
      addressEnd: result.addressEnd == null ? null : result.addressEnd,
      template: result.template || null,
      parameters: result.params || null,
      codeOrigin: result.template ? 'parameterized-template' : 'model-source',
      plan: planInfo.plan,
      planSource: planInfo.source,
      simplifications: planInfo.notes,
      profileNote: profile.note || null,
      staticErrors: issues,
      emulatorProof: result.proof && result.proof.emulator ? result.proof.emulator : 'not-run',
      hardwareProof: result.proof && result.proof.hardware ? result.proof.hardware : 'not-run'
    };
  }
  function c64NormalizeProof(proof) {
    if (proof && typeof proof === 'object') {
      return { emulator: proof.emulator || 'reported', hardware: proof.hardware || 'not-run' };
    }
    if (proof === true) return { emulator: 'passed', hardware: 'not-run' };
    if (proof === false) return { emulator: 'failed', hardware: 'not-run' };
    return { emulator: proof ? String(proof) : 'not-proven', hardware: 'not-run' };
  }

  function loadIntoEmulator(result, name) {
    if (typeof window !== 'undefined' && typeof window.__rhC64LoadPrg === 'function') {
      window.__rhC64LoadPrg(result.bytes);
      return 'emulátorba betöltve';
    }
    if (typeof document !== 'undefined') {
      var blob = new Blob([result.bytes], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name || 'RETROHUB-AI.prg'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      return 'letöltve .prg fájlként (C64 magba kézzel tölthető)';
    }
    return 'kész (betöltési út nincs)';
  }

  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3));
    var systemPrompt = opts.systemPrompt || SYS;
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (typeof window === 'undefined' || !window.RHAI || !window.RHAI.chat)
        return Promise.reject(new Error('Nincs AI szolgáltató (RHAI)'));
      return window.RHAI.chat(prompt, system, history || []);
    };
    var onLog = opts.onLog || function () {};
    var history = [], prompt = request, attempt = 0;
    function repair(e) {
      onLog('Javítási kör: ' + e.message);
      if (attempt >= rounds)
        throw new Error('A generálás ' + rounds +
          ' körben sem sikerült. Utolsó hiba: ' + e.message);
      prompt = 'The RETROHUB generation or emulator test rejected your reply with this error:\n' +
        e.message + '\nFix it and reply with a ```c64-plan JSON block and exactly one ' +
        '```c64-template / ```asm source block.';
      return step();
    }
    function complete(result, planInfo, issues) {
      result.plan = planInfo.plan;
      result.planSource = planInfo.source;
      result.codeOrigin = result.template ? 'parameterized-template' : 'model-source';
      result.proof = { emulator: 'not-run', hardware: 'not-run' };
      result.report = c64MakeReport(result, planInfo, issues);
      if (opts.load !== false) result.loaded = loadIntoEmulator(result, opts.name);
      if (typeof opts.emulatorTest === 'function') {
        return Promise.resolve().then(function () { return opts.emulatorTest(result); })
          .then(function (proof) {
            if (proof === false || (proof && proof.emulator === 'failed'))
              throw new Error('Emulátoros teszt sikertelen.');
            result.proof = c64NormalizeProof(proof);
            result.report = c64MakeReport(result, planInfo, issues);
            onLog('Jelentés: ' + result.size + ' bájt; emulátor: ' +
              result.proof.emulator + '; valódi hardver: ' + result.proof.hardware);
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
          var modelPlan = c64ReadPlan(reply);
          var suppliedPlan = modelPlan || opts.plan;
          var planInfo = c64NormalizePlan(request, suppliedPlan,
            modelPlan ? 'model' : opts.plan ? 'option' : 'heuristic', { memory: opts.memory });
          var profile = planInfo.profile;
          var suggested = c64SuggestTemplate(planInfo.plan);
          if (!TEMPLATES[suggested]) {
            planInfo.notes.push('A javasolt váz nincs regisztrálva; labirintus váz használva.');
            suggested = 'labirintus_mc';
          }
          onLog('Terv: ' + planInfo.plan.genre + ', ' + planInfo.plan.view +
            ', pályák=' + planInfo.plan.levels + ', életek=' + planInfo.plan.lives);
          onLog('Gép/korlátok: ' + profile.name +
            (planInfo.notes.length ? '; ' + planInfo.notes.join(' ') : '; nincs egyszerűsítés'));
          onLog('Vázválasztás: ' + suggested + ' (javaslat; a modell forrása dönt)');
          onLog('Grafikai terv: ' + planInfo.plan.graphics);
          var defaults = {
            template: suggested, memory: profile.memory, sound: planInfo.plan.sound,
            title: planInfo.plan.title, lives: planInfo.plan.lives,
            difficulty: planInfo.plan.difficulty, time: planInfo.plan.time
          };
          if (suggested === 'gyujtogetos_mc') {
            defaults.levels = planInfo.plan.levels;
            defaults.enemies = planInfo.plan.enemies;
            defaults.stars = planInfo.plan.stars;
          }
          var result = compileReply(reply, defaults);
          onLog('Fordítás kész: ' + result.kind +
            (result.template ? ' (' + result.template + ' sablon)' : '') +
            ', .prg méret ' + result.size + ' bájt, gépi kód ' + result.mcSize + ' bájt');
          var issues = c64CheckResult(result, profile);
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

  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment();
    fr.append(el('h3', null, 'C64 AI játékkészítő'));
    fr.append(help('Modell: 🤖 AI gomb. Terv + 6502 sablon/assembly → .prg. C64 64K, kód $080D–$A000 alatt. A jelentés külön mutatja az emulátor és a valódi hardver státuszát. Max. 3 javítási kör.'));
    var ta = el('textarea'); ta.rows = 3;
    ta.placeholder = 'Kérés (pl.: C64 többpályás csillaggyűjtés SID-del)';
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
            out.textContent = m; log('C64 AI: ' + m);
          } })
          .then(function (r) {
            last = r;
            out.textContent = 'Kész ' + r.roundsUsed + ' körben: ' +
              r.size + ' bájtos .prg; emulátor: ' + (r.proof ? r.proof.emulator : 'not-run') +
              '; hardver: ' + (r.proof ? r.proof.hardware : 'not-run') +
              (r.loaded ? '; ' + r.loaded : '') + '.';
          })
          .catch(function (e) {
            out.textContent = 'HIBA: ' + e.message;
            log('C64 AI hiba: ' + e.message);
          });
      }, 'primary'),
      btn('⬇ .prg letöltése', function () {
        if (!last) { out.textContent = 'Előbb generálj játékot.'; return; }
        download(last.prg, 'RETROHUB-AI.prg');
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
    SYS: SYS, TEMPLATES: TEMPLATES, KEYS: KEYS,
    C64_64K_PROFILE: C64_64K_PROFILE,
    assemble: assemble, asmToPrg: asmToPrg, makePrg: makePrg,
    compileReply: compileReply, generate: generate,
    normalizePlan: c64NormalizePlan, readPlan: c64ReadPlan,
    suggestTemplate: c64SuggestTemplate, checkResult: c64CheckResult,
    makeReport: c64MakeReport, normalizeProof: c64NormalizeProof,
    resolveTemplate: resolveTemplate,
    loadIntoEmulator: loadIntoEmulator, panel: panel
  };
  if (typeof window !== 'undefined') window.RHC64 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
