/* ================================================================
   RETROHUB — ZX Spectrum gépi kódú (Z80) játékvázak
   A zxspecgen.js 61 BASIC vázának gépi kódú párjai: ugyanazok a
   műfajok színes attribútum-grafikával és beeper hanggal, de
   BASIC helyett valódi Z80 assemblyből fordítva.

   Használat:
     var mc = require('./mc-zxspec.js')({ asmToTap: RHZXSPEC.asmToTap });
     var r = mc.templates.labirintus_mc.build({ title: '...', time: 60 });
   A build(p) paraméterezett assembly forrást készít, és azt adja
   át a deps.asmToTap(src) függvénynek (48K: ORG 32768; memory:16:
   ORG 24576, BASIC betöltő: CLEAR / LOAD "" CODE / RANDOMIZE USR —
   azt az asmToTap teszi rá).

   Közös motor minden vázban:
   - 8x8 csempék (bitmap 16384, attribútum 22528), ROM betűkészlet
     (15616) szöveghez, számkiírás 8 és 16 bites értékre
   - billentyűzetmátrix olvasása (QAOP + kurzor 5-8, SPACE, R,
     1/2/3, T, B, F, G, S, M, ENTER), élérzékeléssel (E1/E2)
   - beeper OUT (254) bit4, keretszín megőrzésével
   - HALT-alapú 50 Hz-es időzítés, visszaszámláló, HUD
     (PONT/ELET/IDO), címképernyő, győzelem/vereség képernyő,
     R = újraindítás
   - térkép-puffer 48K-ban 45056, 16K-ban 32000 (nem része a .tap-nak)
   ================================================================ */
'use strict';

/* ---------------- paraméter-segédek (zxspecgen mintára) ---------------- */
function clampInt(v, def, min, max) {
  v = parseInt(v, 10);
  if (isNaN(v)) v = def;
  return Math.max(min, Math.min(max, v));
}
function cleanText(v, def, max) {
  var s = String(v == null ? def : v).toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 .,:;!?()+\-*\/]/g, ' ').replace(/\s+/g, ' ').trim();
  return (s || def).slice(0, max || 28);
}
function col(v, def) { return clampInt(v, def, 0, 7); }
function params(p, defTitle) {
  p = p || {};
  return {
    title: cleanText(p.title, defTitle, 28),
    difficulty: clampInt(p.difficulty, 2, 1, 5),
    speed: clampInt(p.speed, 3, 1, 9),
    border: col(p.border, 0), paper: col(p.paper, 0),
    ink: col(p.ink, 7), accent: col(p.accent, 6),
    raw: p
  };
}
/* attribútum bájt: FLASH|BRIGHT|PAPER|INK */
function attr(paper, ink, bright, flash) {
  return (flash ? 128 : 0) + (bright === 0 ? 0 : 64) + paper * 8 + ink;
}
/* sebesség 1..9 -> képkocka-osztó a mozgáshoz (kisebb = gyorsabb) */
function paceDiv(speed, base) {
  return Math.max(1, (base || 9) - speed);
}

/* ---------------- opciórendszer ----------------
   Opciók a build paraméterekben: {"options":{"aliens":true}}
   vagy lapos kulcsként: {"aliens":true}. Az options objektum
   elsőbbséget élvez. Érték lehet true/false, szám vagy szöveg
   (pl. splitScreen:"versus"/"coop", goal:"szöveg",
   wavePattern:"sine"/"zigzag"/"dive"). */
function optVal(p0, name) {
  if (!p0) return undefined;
  if (p0.options && typeof p0.options === 'object' &&
      Object.prototype.hasOwnProperty.call(p0.options, name)) {
    return p0.options[name];
  }
  return p0[name];
}
function optOn(p0, name) {
  var v = optVal(p0, name);
  if (v === true || v === 1) return true;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    var s = v.toLowerCase();
    return s.length > 0 && s !== 'false' && s !== '0' &&
      s !== 'no' && s !== 'off' && s !== 'nem';
  }
  return false;
}
function optStr(p0, name) {
  var v = optVal(p0, name);
  return typeof v === 'string' ? v.toLowerCase() : '';
}
/* cél-szöveg: goal opció szövege, vagy alapértelmezett */
function goalText(p0, def, max) {
  var v = optVal(p0, 'goal');
  if (typeof v === 'string' && v.length > 2 &&
      ['true', 'yes', 'on'].indexOf(v.toLowerCase()) < 0) {
    return cleanText(v, def, max || 28);
  }
  return def;
}
/* 2. játékos billentyűi (SCAN3): K3 bitek 1=Z 2=X 4=W 8=S
   16=C 32=V 64=E 128=D, E3 = friss lenyomás (él) */
function extraKeysAsm() {
  var keys = [[0xFE, 1, 1], [0xFE, 2, 2], [0xFB, 1, 4], [0xFD, 1, 8],
    [0xFE, 3, 16], [0xFE, 4, 32], [0xFB, 2, 64], [0xFD, 2, 128]];
  var s = 'SCAN3: LD A,0\nLD (K3),A\n';
  keys.forEach(function (k, i) {
    s += 'LD B,' + k[0] + '\nLD C,254\nIN A,(C)\nBIT ' + k[1] + ',A\n' +
      'JP NZ,SK3_' + i + '\nLD A,(K3)\nOR ' + k[2] + '\nLD (K3),A\n' +
      'SK3_' + i + ':\n';
  });
  s += 'LD A,(PREV3)\nCPL\nLD B,A\nLD A,(K3)\nAND B\nLD (E3),A\n' +
    'LD A,(K3)\nLD (PREV3),A\nRET\n';
  return s;
}
var EXTRAKEYVARS = 'K3 DB 0\nE3 DB 0\nPREV3 DB 0\n';

/* ---------------- csempekészlet ----------------
   [név, ink, paperOverride|null, 8 sor '#'/'.'] */
var TILEDEF = [
  ['blank', 0, null, ['........','........','........','........','........','........','........','........']],
  ['wall', 1, null, ['########','#......#','#.####.#','#.#..#.#','#.#..#.#','#.####.#','#......#','########']],
  ['dot', 7, null, ['........','........','........','...##...','...##...','........','........','........']],
  ['hero', 6, null, ['..####..','.######.','##.##.##','########','########','.######.','..#..#..','.##..##.']],
  ['ghost', 3, null, ['..####..','.######.','##.##.##','########','########','########','########','#.#..#.#']],
  ['star', 6, null, ['...#....','...#....','#..#..#.','.#####..','..###...','.##.##..','#.....#.','........']],
  ['ship', 6, null, ['...##...','...##...','..####..','..####..','.######.','########','##.##.##','#......#']],
  ['alien', 4, null, ['#......#','.#....#.','..####..','.######.','##.##.##','########','..#..#..','.#.##.#.']],
  ['car', 6, null, ['..####..','.######.','##.##.##','########','########','.######.','##....##','##....##']],
  ['plane', 2, 5, ['....#...','....##..','....###.','########','########','....###.','....##..','....#...']],
  ['flag', 4, null, ['.######.','.######.','.#####..','.####...','.#......','.#......','.#......','.#......']],
  ['box', 6, null, ['########','#......#','#..##..#','#..##..#','#..##..#','#..##..#','#......#','########']],
  ['target', 2, null, ['..####..','.#....#.','#..##..#','#..##..#','#..##..#','#..##..#','.#....#.','..####..']],
  ['boxtgt', 4, null, ['########','##....##','#.#..#.#','#..##..#','#..##..#','#.#..#.#','##....##','########']],
  ['brick', 2, null, ['########','#......#','########','...#....','########','#......#','########','........']],
  ['key', 6, null, ['.####...','#....#..','#....#..','.####...','...#....','...#.#..','...#....','...#.#..']],
  ['treasure', 6, null, ['.######.','########','#..##..#','########','#.####.#','#......#','#......#','########']],
  ['tree', 0, 4, ['...##...','..####..','.######.','########','...##...','...##...','...##...','........']],
  ['mountain', 7, 4, ['........','...##...','..#..#..','..####..','.#....#.','.#.##.#.','########','........']],
  ['water', 5, 1, ['........','.##..##.','##.##.##','........','..##..##','.##.##.#','........','........']],
  ['track', 0, 4, ['...##...','...##...','.######.','...##...','...##...','.######.','...##...','...##...']],
  ['town', 2, 4, ['...##...','..####..','.######.','########','#..##..#','#..##..#','#..##..#','########']],
  ['train', 6, 4, ['.######.','#......#','#.#..#.#','########','.######.','..####..','.##..##.','##....##']],
  ['house', 6, 4, ['...##...','..####..','.######.','########','#.####.#','#.#..#.#','#.#..#.#','########']],
  ['farm', 6, 4, ['#..##..#','#..##..#','.#.##.#.','..####..','...##...','...##...','..####..','.######.']],
  ['monster', 2, null, ['#......#','##....##','.######.','##.##.##','########','.######.','..#..#..','.#....#.']],
  ['potion', 5, null, ['...##...','...##...','..####..','.######.','#......#','#..##..#','#..##..#','.######.']],
  ['trap', 7, null, ['........','........','#..#..#.','#..#..#.','##.##.##','########','........','........']],
  ['ball', 7, null, ['..####..','.######.','########','########','########','########','.######.','..####..']],
  ['paddle', 5, null, ['........','........','########','########','########','........','........','........']],
  ['barrel', 2, null, ['.######.','########','##.##.##','########','########','##.##.##','########','.######.']],
  ['ladder', 6, null, ['#......#','########','#......#','#......#','########','#......#','#......#','########']],
  ['platform', 2, null, ['########','########','#.#..#.#','........','........','........','........','........']],
  ['bullet', 7, null, ['...##...','...##...','...##...','...##...','...##...','...##...','........','........']],
  ['bomb', 2, null, ['...#....','..###...','.#####..','#######.','#######.','.#####..','..###...','........']],
  ['snakehead', 4, null, ['.######.','########','##.##.##','########','########','.######.','..#..#..','........']],
  ['snakebody', 4, null, ['........','.######.','########','########','########','########','.######.','........']],
  ['food', 2, null, ['....#...','...##...','..####..','.######.','########','########','.######.','..####..']],
  ['door', 6, null, ['.######.','.#....#.','.#....#.','.#...##.','.#...##.','.#....#.','.#....#.','.######.']],
  ['exit', 4, null, ['.######.','.#....#.','.#.##.#.','.#.##.#.','.#.##.#.','.#....#.','.#....#.','.######.']],
  ['grass', 0, 4, ['........','.#....#.','........','....#...','........','.#......','......#.','........']],
  ['road', 7, 0, ['........','........','........','...##...','...##...','........','........','........']],
  ['runway', 7, 0, ['........','........','########','........','........','########','........','........']],
  ['cloud', 7, 5, ['........','..####..','.######.','########','........','........','........','........']],
  ['station', 6, 4, ['.######.','#......#','#.#..#.#','########','#..##..#','#..##..#','#..##..#','########']],
  ['signal', 2, 4, ['...##...','..####..','..####..','...##...','...##...','...##...','..####..','........']],
  ['castle', 7, 4, ['#.#..#.#','########','#......#','#..##..#','#..##..#','#......#','#......#','########']],
  ['gem', 5, null, ['..####..','.######.','########','.######.','..####..','...##...','........','........']],
  ['heart', 2, null, ['.##..##.','########','########','########','.######.','..####..','...##...','........']],
  ['mine', 7, 4, ['...##...','..####..','.######.','##.##.##','#......#','#..##..#','#..##..#','########']],
  ['wagon', 5, null, ['.######.','#......#','#.#..#.#','#......#','########','........','.##..##.','##....##']],
  ['loco', 2, null, ['....###.','....#.#.','.#######','########','#.#..#.#','########','.##..##.','##....##']],
  ['run', 6, null, ['..####..','.######.','##.##.##','########','.######.','.#....#.','#......#','##....##']],
  ['shipl', 6, null, ['......##','.....###','....####','...#####','..######','.#######','########','##.#####']],
  ['shipr', 6, null, ['##......','###.....','####....','#####...','######..','#######.','########','#####.##']],
  ['shipbase', 5, null, ['########','########','.######.','..####..','.#....#.','#......#','........','........']]
];
var TILE = {};
TILEDEF.forEach(function (t, i) { TILE[t[0]] = i; });
function tileBytes(art) {
  return art.map(function (row) {
    var v = 0;
    for (var i = 0; i < 8; i++) if (row[i] === '#') v |= (128 >> i);
    return v;
  });
}
function dbLines(bytes, per) {
  var out = [];
  per = per || 16;
  for (var i = 0; i < bytes.length; i += per) {
    out.push('DB ' + bytes.slice(i, i + per).join(','));
  }
  return out.join('\n');
}
function dbStr(s) { return 'DB "' + s.replace(/"/g, ' ') + '",0'; }

/* ---------------- assembly-snippet segédek ---------------- */
function prS(label, row, col, at) {
  return 'LD HL,' + label + '\nLD B,' + row + '\nLD C,' + col +
    '\nLD D,' + at + '\nCALL PRINT\n';
}
function prNum(varName, row, col, at) {
  return 'LD A,(' + varName + ')\nLD B,' + row + '\nLD C,' + col +
    '\nLD D,' + at + '\nCALL PRNUM8\n';
}
function prNum16(varName, row, col, at) {
  return 'LD HL,(' + varName + ')\nLD B,' + row + '\nLD C,' + col +
    '\nLD D,' + at + '\nCALL PRNUM16\n';
}
function cellImm(id, row, col) {
  return 'LD A,' + id + '\nLD B,' + row + '\nLD C,' + col + '\nCALL CELL\n';
}
function cellXY(id, rowVar, colVar) {
  return 'LD A,(' + rowVar + ')\nLD B,A\nLD A,(' + colVar + ')\nLD C,A\n' +
    'LD A,' + id + '\nCALL CELL\n';
}
function fillAttr(row, col, w, h, at) {
  return 'LD A,' + h + '\nLD (RECTH),A\nLD B,' + row + '\nLD C,' + col +
    '\nLD D,' + at + '\nLD E,' + w + '\nCALL FILLATTR\n';
}
function beepS(period, cycles) {
  return 'LD A,' + period + '\nLD B,' + cycles + '\nCALL BEEP\n';
}
function setV(v, val) { return 'LD A,' + val + '\nLD (' + v + '),A\n'; }
function incV(v) { return 'LD A,(' + v + ')\nINC A\nLD (' + v + '),A\n'; }
function decV(v) { return 'LD A,(' + v + ')\nDEC A\nLD (' + v + '),A\n'; }
function addScore(n) { return 'LD A,' + n + '\nCALL ADDSCORE\n'; }
/* mozgás-ütemező: PACE számláló, div képkockánként engedi tovább;
   a settings képernyő sebessége (SETSPEED, 5=semleges) módosítja */
var paceGateId = 0;
function paceGate(div, loopLabel) {
  var n = ++paceGateId;
  return 'LD A,(PACE)\nINC A\nLD (PACE),A\nLD B,A\n' +
    'LD A,' + (div + 5) + '\nLD C,A\nLD A,(SETSPEED)\nLD D,A\n' +
    'LD A,C\nSUB D\nCP 1\nJP NC,PACEOK' + n + '\nLD A,1\n' +
    'PACEOK' + n + ': CP B\nJP Z,PACEDO' + n + '\nJP C,PACEDO' + n +
    '\nJP ' + loopLabel + '\nPACEDO' + n + ': LD A,0\nLD (PACE),A\n';
}
function keyBit(varName, bit, label) {
  return 'LD A,(' + varName + ')\nAND ' + bit + '\nJP NZ,' + label + '\n';
}
/* K1 bitek: 1 bal(O/5) 2 jobb(P/8) 4 fel(Q/7) 8 le(A/6) 16 SPACE
   32 R 64 ENTER 128 M ; K2: 1='1' 2='2' 4='3' 8=T 16=B 32=F 64=G 128=S */

/* ---------------- közös motor: rutinok ---------------- */
function commonRoutines(p) {
  var paperAttr = attr(p.paper, p.paper);
  var titleAttr = attr(p.paper, p.accent);
  var inkAttr = attr(p.paper, p.ink);
  var winAttr = attr(6, 2);
  var loseAttr = attr(2, 7);
  /* billentyűzetmátrix: [sor-maszk, bit, célváltozó, bitérték] */
  var keys = [
    [0xDF, 1, 'K1', 1], [0xF7, 4, 'K1', 1],      /* O, 5 = bal */
    [0xDF, 0, 'K1', 2], [0xEF, 2, 'K1', 2],      /* P, 8 = jobb */
    [0xFB, 0, 'K1', 4], [0xEF, 3, 'K1', 4],      /* Q, 7 = fel */
    [0xFD, 0, 'K1', 8], [0xEF, 4, 'K1', 8],      /* A, 6 = le */
    [0x7F, 0, 'K1', 16],                          /* SPACE */
    [0xFB, 3, 'K1', 32],                          /* R */
    [0xBF, 0, 'K1', 64],                          /* ENTER */
    [0x7F, 2, 'K1', 128],                         /* M */
    [0xF7, 0, 'K2', 1], [0xF7, 1, 'K2', 2], [0xF7, 2, 'K2', 4],
    [0xFB, 4, 'K2', 8],                           /* T */
    [0x7F, 4, 'K2', 16],                          /* B */
    [0xFD, 3, 'K2', 32],                          /* F */
    [0xFD, 4, 'K2', 64],                          /* G */
    [0xFD, 1, 'K2', 128]                          /* S */
  ];
  /* betöltőkép: attribútum-grafika jelenet + folyamatjelző */
  var loadAsm = optOn(p.raw, 'loadingScreen')
    ? 'LOADSCR: LD A,' + p.border + '\nCALL SETBORDER\n' +
      'LD A,' + attr(1, 1) + '\nCALL INITSCR\n' +
      fillAttr(0, 0, 32, 4, attr(1, 1)) +
      fillAttr(4, 0, 32, 4, attr(5, 5)) +
      fillAttr(8, 0, 32, 8, attr(4, 4)) +
      fillAttr(16, 0, 32, 6, attr(4, 4)) +
      fillAttr(18, 0, 32, 2, attr(0, 0)) +
      prS('TITLESTR', 1, 1, attr(1, 6)) +
      cellImm(TILE.star, 3, 4) + cellImm(TILE.star, 2, 12) +
      cellImm(TILE.star, 3, 20) + cellImm(TILE.star, 2, 27) +
      cellImm(TILE.ship, 5, 24) + cellImm(TILE.cloud, 5, 6) +
      cellImm(TILE.cloud, 6, 16) +
      cellImm(TILE.mountain, 12, 3) + cellImm(TILE.mountain, 12, 5) +
      cellImm(TILE.mountain, 12, 22) + cellImm(TILE.mountain, 12, 24) +
      cellImm(TILE.tree, 14, 8) + cellImm(TILE.tree, 14, 19) +
      cellImm(TILE.house, 14, 12) + cellImm(TILE.castle, 13, 27) +
      cellImm(TILE.hero, 17, 15) + cellImm(TILE.car, 18, 20) +
      prS('LOADSTR', 20, 2, attr(0, 7)) +
      setV('LOADP', 0) +
      'LOADLOOP: LD B,22\nLD A,(LOADP)\nADD A,2\nLD C,A\nLD D,' +
      attr(6, 6) + '\nLD A,' + TILE.blank + '\nCALL CELLX\n' +
      'HALT\nHALT\nHALT\nHALT\n' + incV('LOADP') +
      'LD A,(LOADP)\nCP 28\nJP NZ,LOADLOOP\n' +
      beepS(45, 30) + beepS(30, 50) +
      prS('PRESSSTR', 23, 2, attr(0, 6)) +
      'CALL WAITRELEASE\nCALL WAITKEY\nCALL WAITRELEASE\nRET\n'
    : '';
  /* beállítások képernyő: sebesség / nehézség / hang */
  var settingsAsm = optOn(p.raw, 'settings')
    ? 'SETSCR: CALL WAITRELEASE\nCALL SETDRAW\n' +
      'SETLOOP: HALT\nCALL SCAN\n' +
      keyBit('E2', 1, 'SETSEL0') + keyBit('E2', 2, 'SETSEL1') +
      keyBit('E2', 4, 'SETSEL2') +
      keyBit('E1', 4, 'SETINC') + keyBit('E1', 8, 'SETDEC') +
      keyBit('E1', 64, 'SETEXIT') + keyBit('E1', 16, 'SETEXIT') +
      'JP SETLOOP\n' +
      'SETSEL0: ' + setV('SETSEL', 0) + 'CALL SETDRAW\nJP SETLOOP\n' +
      'SETSEL1: ' + setV('SETSEL', 1) + 'CALL SETDRAW\nJP SETLOOP\n' +
      'SETSEL2: ' + setV('SETSEL', 2) + 'CALL SETDRAW\nJP SETLOOP\n' +
      'SETINC: LD A,(SETSEL)\nOR A\nJP Z,SETINC0\nCP 1\n' +
      'JP Z,SETINC1\nLD A,(SETSOUND)\nXOR 1\nLD (SETSOUND),A\n' +
      'JP SETCHG\n' +
      'SETINC0: LD A,(SETSPEED)\nCP 9\nJP Z,SETLOOP\n' +
      incV('SETSPEED') + 'JP SETCHG\n' +
      'SETINC1: LD A,(SETDIFF)\nCP 5\nJP Z,SETLOOP\n' +
      incV('SETDIFF') + 'JP SETCHG\n' +
      'SETDEC: LD A,(SETSEL)\nOR A\nJP Z,SETDEC0\nCP 1\n' +
      'JP Z,SETDEC1\nLD A,(SETSOUND)\nXOR 1\nLD (SETSOUND),A\n' +
      'JP SETCHG\n' +
      'SETDEC0: LD A,(SETSPEED)\nCP 1\nJP Z,SETLOOP\n' +
      decV('SETSPEED') + 'JP SETCHG\n' +
      'SETDEC1: LD A,(SETDIFF)\nCP 1\nJP Z,SETLOOP\n' +
      decV('SETDIFF') +
      'SETCHG: ' + beepS(50, 15) + 'CALL SETDRAW\nJP SETLOOP\n' +
      'SETEXIT: CALL WAITRELEASE\nRET\n' +
      'SETDRAW: LD A,' + paperAttr + '\nCALL INITSCR\n' +
      prS('SETTITLE', 2, 8, titleAttr) +
      prS('SETSPDSTR', 6, 4, inkAttr) +
      prNum('SETSPEED', 6, 20, titleAttr) +
      prS('SETDIFSTR', 8, 4, inkAttr) +
      prNum('SETDIFF', 8, 20, titleAttr) +
      prS('SETSNDSTR', 10, 4, inkAttr) +
      'LD A,(SETSOUND)\nOR A\nJP Z,SETDRAWKI\n' +
      prS('SETBESTR', 10, 20, titleAttr) + 'JP SETDRAWSEL\n' +
      'SETDRAWKI: ' + prS('SETKISTR', 10, 20, titleAttr) +
      'SETDRAWSEL: LD A,(SETSEL)\nOR A\nJP Z,SETSELROW0\n' +
      'CP 1\nJP Z,SETSELROW1\n' +
      prS('SETSNDSTR', 10, 4, titleAttr | 128) + 'JP SETDRAWHELP\n' +
      'SETSELROW0: ' + prS('SETSPDSTR', 6, 4, titleAttr | 128) +
      'JP SETDRAWHELP\n' +
      'SETSELROW1: ' + prS('SETDIFSTR', 8, 4, titleAttr | 128) +
      'SETDRAWHELP: ' + prS('SETHELP1', 14, 2, inkAttr) +
      prS('SETHELP2', 16, 2, titleAttr) + 'RET\n'
    : '';
  var scan = keys.map(function (k, i) {
    return 'LD B,' + k[0] + '\nLD C,254\nIN A,(C)\nBIT ' + k[1] + ',A\n' +
      'JP NZ,SK' + i + '\nLD A,(' + k[2] + ')\nOR ' + k[3] + '\nLD (' +
      k[2] + '),A\nSK' + i + ':\n';
  }).join('');
  return [
    '; ===== közös motor =====',
    'INITSCR: LD (TMPATTR),A',
    'LD HL,16384', 'LD DE,16385', 'LD BC,6143', 'LD (HL),0', 'LDIR',
    'LD A,(TMPATTR)', 'LD HL,22528', 'LD DE,22529', 'LD BC,767',
    'LD (HL),A', 'LDIR', 'RET',
    'SETBORDER: LD (BORD),A', 'OUT (254),A', 'RET',
    /* B=sor C=oszlop -> HL bitmap cím */
    'CELLADDR: LD A,B', 'AND 24', 'ADD A,64', 'LD H,A',
    'LD A,B', 'AND 7', 'ADD A,A', 'ADD A,A', 'ADD A,A', 'ADD A,A',
    'ADD A,A', 'ADD A,C', 'LD L,A', 'RET',
    /* B=sor C=oszlop -> HL attribútum cím (BC megmarad) */
    'ATTRADDR: PUSH BC', 'LD A,B', 'LD L,A', 'LD H,0',
    'ADD HL,HL', 'ADD HL,HL', 'ADD HL,HL', 'ADD HL,HL', 'ADD HL,HL',
    'LD DE,22528', 'ADD HL,DE', 'LD A,C', 'LD E,A', 'LD D,0',
    'ADD HL,DE', 'POP BC', 'RET',
    /* A=karakter B=sor C=oszlop D=attribútum (ROM font 15616) */
    'PRCH: LD (PRCHAR),A', 'LD A,B', 'LD (PRROW),A', 'LD A,C',
    'LD (PRCOL),A', 'LD A,D', 'LD (PRATTR),A',
    'LD A,(PRCHAR)', 'SUB 32', 'LD L,A', 'LD H,0',
    'ADD HL,HL', 'ADD HL,HL', 'ADD HL,HL', 'LD DE,15616', 'ADD HL,DE',
    'EX DE,HL', 'LD A,(PRROW)', 'LD B,A', 'LD A,(PRCOL)', 'LD C,A',
    'CALL CELLADDR', 'LD B,8',
    'PRCHL: LD A,(DE)', 'LD (HL),A', 'INC DE', 'INC H', 'DJNZ PRCHL',
    'LD A,(PRROW)', 'LD B,A', 'LD A,(PRCOL)', 'LD C,A', 'CALL ATTRADDR',
    'LD A,(PRATTR)', 'LD (HL),A', 'RET',
    /* HL=0-végű szöveg B=sor C=oszlop D=attribútum */
    'PRINT: LD (STRP),HL', 'LD A,B', 'LD (TXROW),A', 'LD A,C',
    'LD (TXCOL),A', 'LD A,D', 'LD (TXATTR),A',
    'PRINTL: LD HL,(STRP)', 'LD A,(HL)', 'OR A', 'RET Z',
    'INC HL', 'LD (STRP),HL', 'LD (TMPCHAR),A',
    'LD A,(TXROW)', 'LD B,A', 'LD A,(TXCOL)', 'LD C,A',
    'LD A,(TXATTR)', 'LD D,A', 'LD A,(TMPCHAR)', 'CALL PRCH',
    'LD A,(TXCOL)', 'INC A', 'LD (TXCOL),A', 'JP PRINTL',
    /* A=érték 0..255, 3 számjegy */
    'PRNUM8: LD (NUMVAL),A', 'LD A,B', 'LD (TXROW),A', 'LD A,C',
    'LD (TXCOL),A', 'LD A,D', 'LD (TXATTR),A',
    'LD B,48', 'LD A,(NUMVAL)',
    'P8H: CP 100', 'JP C,P8HD', 'SUB 100', 'INC B', 'JP P8H',
    'P8HD: LD (NUMVAL),A', 'LD A,B', 'LD (NUMBUF8),A',
    'LD B,48', 'LD A,(NUMVAL)',
    'P8T: CP 10', 'JP C,P8TD', 'SUB 10', 'INC B', 'JP P8T',
    'P8TD: ADD A,48', 'LD (NUMBUF8+2),A', 'LD A,B', 'LD (NUMBUF8+1),A',
    'LD HL,NUMBUF8', 'LD A,(TXROW)', 'LD B,A', 'LD A,(TXCOL)', 'LD C,A',
    'LD A,(TXATTR)', 'LD D,A', 'JP PRINT',
    /* HL=érték 0..9999, 4 számjegy */
    'PRNUM16: LD (NUM16),HL', 'LD A,B', 'LD (TXROW),A', 'LD A,C',
    'LD (TXCOL),A', 'LD A,D', 'LD (TXATTR),A',
    'LD B,48',
    'P16A: LD HL,(NUM16)', 'LD DE,1000', 'OR A', 'SBC HL,DE', 'JP C,P16AD',
    'LD (NUM16),HL', 'INC B', 'JP P16A',
    'P16AD: LD A,B', 'LD (NUMBUF16),A', 'LD B,48',
    'P16B: LD HL,(NUM16)', 'LD DE,100', 'OR A', 'SBC HL,DE', 'JP C,P16BD',
    'LD (NUM16),HL', 'INC B', 'JP P16B',
    'P16BD: LD A,B', 'LD (NUMBUF16+1),A', 'LD B,48',
    'P16C: LD HL,(NUM16)', 'LD DE,10', 'OR A', 'SBC HL,DE', 'JP C,P16CD',
    'LD (NUM16),HL', 'INC B', 'JP P16C',
    'P16CD: LD A,B', 'LD (NUMBUF16+2),A',
    'LD A,(NUM16)', 'ADD A,48', 'LD (NUMBUF16+3),A',
    'LD HL,NUMBUF16', 'LD A,(TXROW)', 'LD B,A', 'LD A,(TXCOL)', 'LD C,A',
    'LD A,(TXATTR)', 'LD D,A', 'JP PRINT',
    /* A=csempe B=sor C=oszlop, attribútum a TATTR táblából */
    'CELL: LD (CELLID),A', 'LD A,B', 'LD (CELLROW),A', 'LD A,C',
    'LD (CELLCOL),A', 'LD A,(CELLID)', 'LD L,A', 'LD H,0',
    'LD DE,TATTR', 'ADD HL,DE', 'LD A,(HL)', 'LD (PRATTR),A', 'JP CELLGO',
    /* A=csempe B=sor C=oszlop D=attribútum (felülírás) */
    'CELLX: LD (CELLID),A', 'LD A,B', 'LD (CELLROW),A', 'LD A,C',
    'LD (CELLCOL),A', 'LD A,D', 'LD (PRATTR),A',
    'CELLGO: LD A,(CELLID)', 'LD L,A', 'LD H,0',
    'ADD HL,HL', 'ADD HL,HL', 'ADD HL,HL', 'LD DE,TILES', 'ADD HL,DE',
    'EX DE,HL', 'LD A,(CELLROW)', 'LD B,A', 'LD A,(CELLCOL)', 'LD C,A',
    'CALL CELLADDR', 'LD B,8',
    'CELLL: LD A,(DE)', 'LD (HL),A', 'INC DE', 'INC H', 'DJNZ CELLL',
    'LD A,(CELLROW)', 'LD B,A', 'LD A,(CELLCOL)', 'LD C,A',
    'CALL ATTRADDR', 'LD A,(PRATTR)', 'LD (HL),A', 'RET',
    /* B=sor C=oszlop D=attribútum E=szélesség, RECTH=magasság */
    'FILLATTR: LD A,B', 'LD (FROW),A', 'LD A,C', 'LD (FCOL),A',
    'LD A,D', 'LD (FATTR),A', 'LD A,E', 'LD (FWIDTH),A',
    'FILLAL: LD A,(FROW)', 'LD B,A', 'LD A,(FCOL)', 'LD C,A',
    'CALL ATTRADDR', 'LD A,(FWIDTH)', 'LD B,A', 'LD A,(FATTR)',
    'FILLAR: LD (HL),A', 'INC HL', 'DJNZ FILLAR',
    'LD A,(FROW)', 'INC A', 'LD (FROW),A',
    'LD A,(RECTH)', 'DEC A', 'LD (RECTH),A', 'JP NZ,FILLAL', 'RET',
    /* billentyűzet: K1/K2 állapot, E1/E2 él (friss lenyomás) */
    'SCAN: LD A,0', 'LD (K1),A', 'LD (K2),A',
    scan.trim(),
    'LD A,(PREV1)', 'CPL', 'LD B,A', 'LD A,(K1)', 'AND B', 'LD (E1),A',
    'LD A,(K1)', 'LD (PREV1),A',
    'LD A,(PREV2)', 'CPL', 'LD B,A', 'LD A,(K2)', 'AND B', 'LD (E2),A',
    'LD A,(K2)', 'LD (PREV2),A', 'RET',
    'WAITRELEASE: CALL SCAN', 'LD A,(K1)', 'LD B,A', 'LD A,(K2)',
    'OR B', 'JP NZ,WAITRELEASE', 'RET',
    /* LAST_K (23560) alapján bármely billentyű */
    'WAITKEY: LD A,0', 'LD (23560),A',
    'WAITKL: HALT', 'LD A,(23560)', 'OR A', 'JP Z,WAITKL',
    'LD (LASTKEY),A', 'LD A,0', 'LD (23560),A', 'RET',
    /* A=félperiódus (kicsi=magas), B=ciklusok; beeper bit4 */
    'BEEP: LD (BEEPP),A', 'LD A,B', 'LD (BEEPC),A',
    'LD A,(SETSOUND)', 'OR A', 'RET Z',
    'BEEPL: LD A,(BORD)', 'OR 16', 'OUT (254),A', 'CALL BEEPDEL',
    'LD A,(BORD)', 'OUT (254),A', 'CALL BEEPDEL',
    'LD A,(BEEPC)', 'DEC A', 'LD (BEEPC),A', 'JP NZ,BEEPL', 'RET',
    'BEEPDEL: LD A,(BEEPP)', 'LD D,A',
    'BEEPDD: DEC D', 'JP NZ,BEEPDD', 'RET',
    /* álvéletlen bájt A-ban (SEED*5+1) */
    'RAND: PUSH BC', 'LD A,(SEED)', 'LD B,A', 'ADD A,A', 'ADD A,A',
    'ADD A,B', 'INC A', 'LD (SEED),A', 'POP BC', 'RET',
    /* A=pont, SCORE 255-nél megáll */
    'ADDSCORE: LD B,A', 'LD A,(SCORE)', 'ADD A,B', 'JP NC,ADDSOK',
    'LD A,255', 'ADDSOK: LD (SCORE),A', 'RET',
    /* térkép: BUF puffer, MAPW/MAPH méret, MAPOFF sor-eltolás */
    'COPYBUF: LD DE,BUF', 'LDIR', 'RET',
    'MAPIDX: PUSH BC', 'LD HL,BUF', 'LD A,B', 'OR A', 'JP Z,MAPIDX2',
    'LD B,A', 'LD A,(MAPW)', 'LD E,A', 'LD D,0',
    'MAPIDXL: ADD HL,DE', 'DJNZ MAPIDXL',
    'MAPIDX2: LD A,C', 'LD E,A', 'LD D,0', 'ADD HL,DE', 'POP BC', 'RET',
    'MAPGET: CALL MAPIDX', 'LD A,(HL)', 'RET',
    'MAPSET: LD (MGID),A', 'CALL MAPIDX', 'LD A,(MGID)', 'LD (HL),A', 'RET',
    'DRAWMAP: LD A,0', 'LD (MR),A',
    'DMROW: LD A,0', 'LD (MC),A',
    'DMCOL: LD A,(MR)', 'LD B,A', 'LD A,(MC)', 'LD C,A', 'CALL MAPGET',
    'LD (TMPID),A', 'LD A,(MR)', 'LD B,A', 'LD A,(MAPOFF)', 'ADD A,B',
    'LD B,A', 'LD A,(MC)', 'LD C,A', 'LD A,(TMPID)', 'CALL CELL',
    'LD A,(MC)', 'INC A', 'LD (MC),A', 'LD B,A', 'LD A,(MAPW)', 'CP B',
    'JP NZ,DMCOL',
    'LD A,(MR)', 'INC A', 'LD (MR),A', 'LD B,A', 'LD A,(MAPH)', 'CP B',
    'JP NZ,DMROW', 'RET',
    loadAsm + settingsAsm +
    /* címképernyő: TITLESTR, HELP1..3 */
    'TITLE: LD A,' + p.border, 'CALL SETBORDER',
    ...(optOn(p.raw, 'loadingScreen') ? ['CALL LOADSCR'] : []),
    'LD A,' + paperAttr, 'CALL INITSCR',
    prS('TITLESTR', 2, 1, titleAttr).trim(),
    prS('HELP1', 6, 2, inkAttr).trim(),
    prS('HELP2', 8, 2, inkAttr).trim(),
    prS('HELP3', 10, 2, inkAttr).trim(),
    prS('PRESSSTR', 19, 2, titleAttr).trim(),
    beepS(60, 30).trim(), beepS(45, 30).trim(), beepS(30, 60).trim(),
    'CALL WAITRELEASE', 'CALL WAITKEY', 'CALL WAITRELEASE',
    ...(optOn(p.raw, 'settings') ? ['CALL SETSCR'] : []),
    'LD A,' + paperAttr, 'CALL INITSCR', 'RET',
    /* HUD sor: PONT / ELET / IDO */
    'HUD: ' + prS('PONTSTR', 0, 0, titleAttr).trim(),
    prNum('SCORE', 0, 6, titleAttr).trim(),
    prS('ELETSTR', 0, 11, titleAttr).trim(),
    prNum('LIVES', 0, 17, titleAttr).trim(),
    prS('IDOSTR', 0, 22, titleAttr).trim(),
    prNum('TIME', 0, 27, titleAttr).trim(),
    'RET',
    /* képkocka-számláló: TIME>0 esetén másodpercenként csökkent,
       0-nál vereség */
    'TICK: LD A,(FRAME)', 'INC A', 'LD (FRAME),A',
    'LD B,A', 'LD A,(SETDIFF)', 'LD C,A', 'ADD A,A', 'ADD A,A',
    'ADD A,C', 'LD C,A', 'LD A,59', 'SUB C', 'CP B', 'RET NC',
    'LD A,0', 'LD (FRAME),A', 'LD A,(TIME)', 'OR A', 'RET Z',
    'DEC A', 'LD (TIME),A', 'CALL HUD', 'LD A,(TIME)', 'OR A',
    'JP Z,LOSE', 'RET',
    'WIN: LD A,1', 'JP ENDSCR',
    'LOSE: LD A,0', 'JP ENDSCR',
    'ENDSCR: LD (ENDRES),A', 'LD A,' + paperAttr, 'CALL INITSCR',
    'LD A,(ENDRES)', 'OR A', 'JP Z,ENDLOSE',
    prS('WINSTR', 10, 2, winAttr).trim(),
    beepS(60, 40).trim(), beepS(45, 40).trim(), beepS(30, 40).trim(),
    beepS(20, 90).trim(),
    'JP ENDCOM',
    'ENDLOSE: ' + prS('LOSESTR', 10, 2, loseAttr).trim(),
    beepS(90, 70).trim(), beepS(120, 70).trim(), beepS(160, 140).trim(),
    'ENDCOM: ' + prS('PONTSTR', 13, 10, inkAttr).trim(),
    prNum('SCORE', 13, 16, inkAttr).trim(),
    prS('RSTR', 16, 8, titleAttr).trim(),
    'CALL WAITRELEASE',
    'ENDWAIT: HALT', 'CALL SCAN', 'LD A,(E1)', 'AND 32', 'JP Z,ENDWAIT',
    'JP START'
  ].join('\n') + '\n';
}

/* ---------------- közös motor: adatok + változók ---------------- */
function commonData(p, o) {
  var tileData = [];
  var attrData = [];
  TILEDEF.forEach(function (t) {
    tileData = tileData.concat(tileBytes(t[3]));
    attrData.push(attr(t[2] == null ? p.paper : t[2], t[1]));
  });
  return [
    '; ===== közös adatok =====',
    'TILES:', dbLines(tileData),
    'TATTR:', dbLines(attrData),
    'TITLESTR: ' + dbStr(o.title),
    'HELP1: ' + dbStr(o.help[0] || ''),
    'HELP2: ' + dbStr(o.help[1] || ''),
    'HELP3: ' + dbStr(o.help[2] || ''),
    'WINSTR: ' + dbStr(o.win),
    'LOSESTR: ' + dbStr(o.lose),
    'PRESSSTR: DB "NYOMJ EGY GOMBOT!",0',
    ...(optOn(p.raw, 'loadingScreen')
      ? ['LOADSTR: DB "BETOLTES...",0'] : []),
    ...(optOn(p.raw, 'settings')
      ? ['SETTITLE: DB "BEALLITASOK",0',
         'SETSPDSTR: DB "1 SEBESSEG:",0',
         'SETDIFSTR: DB "2 NEHEZSEG:",0',
         'SETSNDSTR: DB "3 HANG:",0',
         'SETBESTR: DB "BE ",0', 'SETKISTR: DB "KI ",0',
         'SETHELP1: DB "1/2/3 VALASZT, Q/A ALLIT",0',
         'SETHELP2: DB "ENTER = START",0'] : []),
    'PONTSTR: DB "PONT:",0',
    'ELETSTR: DB "ELET:",0',
    'IDOSTR: DB "IDO:",0',
    'RSTR: DB "R = UJ JATEK",0',
    'NUMBUF8: DB "000",0',
    'NUMBUF16: DB "0000",0',
    'SEED DB 165', 'BORD DB 0',
    'K1 DB 0', 'K2 DB 0', 'E1 DB 0', 'E2 DB 0',
    'PREV1 DB 0', 'PREV2 DB 0', 'LASTKEY DB 0',
    'BEEPP DB 0', 'BEEPC DB 0',
    'FRAME DB 0', 'PACE DB 0', 'SCORE DB 0', 'LIVES DB 3', 'TIME DB 0',
    'TMP1 DB 0', 'TMP2 DB 0', 'TMP3 DB 0', 'TMP4 DB 0',
    'TMPATTR DB 0', 'TMPCHAR DB 0',
    'PRCHAR DB 0', 'PRROW DB 0', 'PRCOL DB 0', 'PRATTR DB 0',
    'STRP DW 0', 'TXROW DB 0', 'TXCOL DB 0', 'TXATTR DB 0',
    'NUMVAL DB 0', 'NUM16 DW 0',
    'CELLID DB 0', 'CELLROW DB 0', 'CELLCOL DB 0',
    'FROW DB 0', 'FCOL DB 0', 'FATTR DB 0', 'FWIDTH DB 0', 'RECTH DB 0',
    'MAPW DB 32', 'MAPH DB 19', 'MAPOFF DB 1', 'MR DB 0', 'MC DB 0',
    'SETSPEED DB 5', 'SETDIFF DB 2', 'SETSOUND DB 1', 'SETSEL DB 0',
    'LOADP DB 0',
    'TMPID DB 0', 'MGID DB 0', 'ENDRES DB 0'
  ].join('\n') + '\n';
}

function makeSrc(p, o, gameAsm, gameData, options) {
  options = options || {};
  var memory = parseInt(p.raw && p.raw.memory, 10);
  var defaultOrg = memory === 16 ? 24576 : 32768;
  var org = options.org || p.raw.org || defaultOrg;
  var defaultBuf = org < 32768 ? 32000 : 45056;
  var buf = options.buf || p.raw.buf || defaultBuf;
  return 'ORG ' + org + '\nBUF EQU ' + buf + '\nJP START\n' +
    commonRoutines(p) + gameAsm + '\n' + (gameData || '') + '\n' +
    commonData(p, o);
}
/* START fejléc: megszakítás, véletlen-mag, címképernyő */
function startHead() {
  return 'START: EI\nLD A,R\nLD B,A\nLD A,(SEED)\nADD A,B\nOR 1\n' +
    'LD (SEED),A\nCALL TITLE\n';
}
/* térkép-adat karakterekből csempe-azonosítókká */
function mapDb(rows, charMap) {
  var bytes = [];
  rows.forEach(function (row) {
    if (row.length !== rows[0].length) {
      throw new Error('Térképsor hossza eltér: ' + row);
    }
  });
  rows.forEach(function (row) {
    for (var i = 0; i < row.length; i++) {
      var id = charMap[row[i]];
      if (id == null) throw new Error('Ismeretlen térképkarakter: ' + row[i]);
      bytes.push(id);
    }
  });
  return dbLines(bytes, rows[0].length);
}
function findInMap(rows, ch) {
  for (var r = 0; r < rows.length; r++) {
    var c = rows[r].indexOf(ch);
    if (c >= 0) return [c, r];
  }
  return [1, 1];
}

/* ---------------- rácsjáték-segédek ---------------- */
function cellXYoff(id, rowVar, colVar, off) {
  return 'LD A,(' + rowVar + ')\nADD A,' + off + '\nLD B,A\nLD A,(' +
    colVar + ')\nLD C,A\nLD A,' + id + '\nCALL CELL\n';
}
/* térkép-cella újrarajzolása (entitás törlése) */
function redrawMapCell(rowVar, colVar, off) {
  return 'LD A,(' + rowVar + ')\nLD B,A\nLD A,(' + colVar + ')\nLD C,A\n' +
    'CALL MAPGET\nLD (TMP3),A\nLD A,(' + rowVar + ')\nADD A,' + off +
    '\nLD B,A\nLD A,(' + colVar + ')\nLD C,A\nLD A,(TMP3)\nCALL CELL\n';
}
/* szellem-lépés próbálkozás: GDX/GDY irány, GMOVED jelző.
   A hívó állítja be GX/GY-t és a fal-csempe azonosítót (GWALL). */
function ghostTryAsm() {
  return [
    'GTRY: LD A,(GX)', 'LD B,A', 'LD A,(GDX)', 'ADD A,B', 'LD (NX),A',
    'LD A,(GY)', 'LD B,A', 'LD A,(GDY)', 'ADD A,B', 'LD (NY),A',
    'LD A,(NY)', 'LD B,A', 'LD A,(NX)', 'LD C,A', 'CALL MAPGET',
    'LD B,A', 'LD A,(GWALL)', 'CP B', 'RET Z',
    'LD A,(NX)', 'LD (GX),A', 'LD A,(NY)', 'LD (GY),A',
    'LD A,1', 'LD (GMOVED),A', 'RET'
  ].join('\n') + '\n';
}
/* mohó üldözés: előbb vízszintesen, aztán függőlegesen a cél felé.
   GX/GY szellem, TX/TY cél (változónevek), flee=1 menekülés. */
function ghostChaseAsm(prefix, txVar, tyVar, flee) {
  var L = prefix;
  var horiz = flee
    ? ['LD A,(' + txVar + ')', 'LD B,A', 'LD A,(GX)', 'CP B',
       'JP Z,' + L + 'V', 'JP C,' + L + 'R',
       setV('GDX', 255).trim(), setV('GDY', 0).trim(),
       'CALL GTRY', 'LD A,(GMOVED)', 'OR A', 'JP NZ,' + L + 'DONE',
       'JP ' + L + 'V',
       L + 'R: ' + setV('GDX', 1).trim(), setV('GDY', 0).trim(),
       'CALL GTRY', 'LD A,(GMOVED)', 'OR A', 'JP NZ,' + L + 'DONE']
    : ['LD A,(GX)', 'LD B,A', 'LD A,(' + txVar + ')', 'CP B',
       'JP Z,' + L + 'V', 'JP C,' + L + 'L',
       setV('GDX', 1).trim(), setV('GDY', 0).trim(),
       'CALL GTRY', 'LD A,(GMOVED)', 'OR A', 'JP NZ,' + L + 'DONE',
       'JP ' + L + 'V',
       L + 'L: ' + setV('GDX', 255).trim(), setV('GDY', 0).trim(),
       'CALL GTRY', 'LD A,(GMOVED)', 'OR A', 'JP NZ,' + L + 'DONE'];
  var vert = flee
    ? [L + 'V: LD A,(' + tyVar + ')', 'LD B,A', 'LD A,(GY)', 'CP B',
       'JP Z,' + L + 'DONE', 'JP C,' + L + 'D',
       setV('GDX', 0).trim(), setV('GDY', 255).trim(), 'CALL GTRY',
       'JP ' + L + 'DONE',
       L + 'D: ' + setV('GDX', 0).trim(), setV('GDY', 1).trim(),
       'CALL GTRY']
    : [L + 'V: LD A,(GY)', 'LD B,A', 'LD A,(' + tyVar + ')', 'CP B',
       'JP Z,' + L + 'DONE', 'JP C,' + L + 'U',
       setV('GDX', 0).trim(), setV('GDY', 1).trim(), 'CALL GTRY',
       'JP ' + L + 'DONE',
       L + 'U: ' + setV('GDX', 0).trim(), setV('GDY', 255).trim(),
       'CALL GTRY'];
  return setV('GMOVED', 0) + horiz.join('\n') + '\n' + vert.join('\n') +
    '\n' + L + 'DONE:\n';
}
var GHOSTVARS = 'GX DB 0\nGY DB 0\nGDX DB 0\nGDY DB 0\nGMOVED DB 0\n' +
  'GWALL DB 0\nNX DB 0\nNY DB 0\n';

/* ---------------- 1. labirintus_mc ---------------- */
var MAZE_MC = [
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
function buildLabirintusMc(p0) {
  var p = params(p0, 'LABIRINTUS MC');
  var time = clampInt(p.raw.time, 90, 20, 250);
  var div = paceDiv(p.speed, 8);
  var ghostDiv = Math.max(1, 7 - p.difficulty);
  var ps = findInMap(MAZE_MC, 'P'), gs = findInMap(MAZE_MC, 'G');
  var inkAttr = attr(p.paper, p.ink);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('GTICK', 0) +
    setV('PX', ps[0]) + setV('PY', ps[1]) +
    setV('GX', gs[0]) + setV('GY', gs[1]) +
    setV('GWALL', TILE.wall) + setV('MAPW', 32) + setV('MAPH', 19) +
    setV('MAPOFF', 1) +
    'LD HL,LABMAP\nLD BC,608\nCALL COPYBUF\nCALL DRAWMAP\n' +
    cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    cellXYoff(TILE.ghost, 'GY', 'GX', 1) +
    'CALL HUD\n' + prS('LABHELP', 21, 2, inkAttr) +
    'LABLOOP: HALT\nCALL TICK\nCALL SCAN\n' + paceGate(div, 'LABLOOP') +
    /* játékos mozgás */
    'LD A,(PX)\nLD (NX),A\nLD A,(PY)\nLD (NY),A\n' +
    keyBit('K1', 1, 'LABL') + keyBit('K1', 2, 'LABR') +
    keyBit('K1', 4, 'LABU') + keyBit('K1', 8, 'LABD') +
    'JP LABGHOST\n' +
    'LABL: ' + decV('NX') + 'JP LABMOVE\n' +
    'LABR: ' + incV('NX') + 'JP LABMOVE\n' +
    'LABU: ' + decV('NY') + 'JP LABMOVE\n' +
    'LABD: ' + incV('NY') +
    'LABMOVE: LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\n' +
    'LD (TMP1),A\nCP ' + TILE.wall + '\nJP Z,LABGHOST\n' +
    redrawMapCell('PY', 'PX', 1) +
    'LD A,(NX)\nLD (PX),A\nLD A,(NY)\nLD (PY),A\n' +
    'LD A,(TMP1)\nCP ' + TILE.dot + '\nJP NZ,LABEXIT\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\n' + addScore(1) + beepS(35, 3) + 'CALL HUD\n' +
    'LABEXIT: LD A,(TMP1)\nCP ' + TILE.exit + '\nJP NZ,LABDRAW\n' +
    'LD A,(TIME)\nCALL ADDSCORE\nJP WIN\n' +
    'LABDRAW: ' + cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    'LD A,(PX)\nLD B,A\nLD A,(GX)\nCP B\nJP NZ,LABGHOST\n' +
    'LD A,(PY)\nLD B,A\nLD A,(GY)\nCP B\nJP Z,LOSE\n' +
    /* szellem */
    'LABGHOST: ' + incV('GTICK') +
    'LD A,(GTICK)\nCP ' + ghostDiv + '\nJP C,LABLOOP\n' +
    setV('GTICK', 0) + redrawMapCell('GY', 'GX', 1) +
    ghostChaseAsm('LABG', 'PX', 'PY', false) +
    cellXYoff(TILE.ghost, 'GY', 'GX', 1) +
    'LD A,(PX)\nLD B,A\nLD A,(GX)\nCP B\nJP NZ,LABLOOP\n' +
    'LD A,(PY)\nLD B,A\nLD A,(GY)\nCP B\nJP Z,LOSE\nJP LABLOOP\n' +
    ghostTryAsm();
  var data = 'LABMAP:\n' + mapDb(MAZE_MC, {
    '#': TILE.wall, '.': TILE.dot, 'P': TILE.blank, 'G': TILE.blank,
    'E': TILE.exit, ' ': TILE.blank
  }) + '\nLABHELP: DB "QAOP MOZGAS, JUSS AZ E-HEZ",0\n' +
    'PX DB 0\nPY DB 0\nGTICK DB 0\n' + GHOSTVARS;
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = MOZGAS, GYUJTS PONTOT', 'JUSS EL AZ E KIJARATHOZ!',
      'A SZELLEM ULDOZ. IDO: ' + time + ' MP'],
    win: 'KIJUTOTTAL!', lose: 'ELKAPTAK VAGY LEJART AZ IDO'
  }, game, data);
}

/* ---------------- 2. pacman_mc ---------------- */
function buildPacmanMc(p0) {
  var p = params(p0, 'PONTGYUJTO MC');
  var time = clampInt(p.raw.time, 240, 30, 250);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var div = paceDiv(p.speed, 8);
  var ghostDiv = Math.max(1, 6 - p.difficulty);
  var rows = MAZE_MC.map(function (r) {
    return r.replace(/[PGE]/g, '.');
  });
  [[30, 1], [15, 1], [1, 17], [30, 17]].forEach(function (s) {
    var row = rows[s[1]].split('');
    if (row[s[0]] === '.') row[s[0]] = '*';
    rows[s[1]] = row.join('');
  });
  var pellets = 0;
  rows.forEach(function (r) {
    for (var i = 0; i < r.length; i++) {
      if (r[i] === '.' || r[i] === '*') pellets++;
    }
  });
  var inkAttr = attr(p.paper, p.ink);
  var frightAttr = attr(p.paper, 1);
  /* szellem rajzolás: ijedt állapotban kék */
  function drawGhost(rowVar, colVar) {
    return 'LD A,(FRIGHT)\nOR A\nJP Z,PCDG' + rowVar + '\n' +
      'LD A,(' + rowVar + ')\nADD A,1\nLD B,A\nLD A,(' + colVar +
      ')\nLD C,A\nLD D,' + frightAttr + '\nLD A,' + TILE.ghost +
      '\nCALL CELLX\nJP PCDGE' + rowVar + '\nPCDG' + rowVar + ':\n' +
      cellXYoff(TILE.ghost, rowVar, colVar, 1) + 'PCDGE' + rowVar + ':\n';
  }
  /* egy szellem mozgatása + ütközésvizsgálat */
  function ghostStep(n, sx, sy) {
    var gx = 'G' + n + 'X', gy = 'G' + n + 'Y';
    return 'LD A,(' + gx + ')\nLD (GX),A\nLD A,(' + gy + ')\nLD (GY),A\n' +
      redrawMapCell(gy, gx, 1) +
      'LD A,(FRIGHT)\nOR A\nJP NZ,PCGF' + n + '\n' +
      ghostChaseAsm('PCGC' + n, 'PX', 'PY', false) +
      'JP PCGM' + n + '\nPCGF' + n + ':\n' +
      ghostChaseAsm('PCGF' + n, 'PX', 'PY', true) +
      'PCGM' + n + ': LD A,(GX)\nLD (' + gx + '),A\nLD A,(GY)\nLD (' +
      gy + '),A\n' + drawGhost(gy, gx) +
      'LD A,(PX)\nLD B,A\nLD A,(' + gx + ')\nCP B\nJP NZ,PCOK' + n + '\n' +
      'LD A,(PY)\nLD B,A\nLD A,(' + gy + ')\nCP B\nJP NZ,PCOK' + n + '\n' +
      'LD A,(FRIGHT)\nOR A\nJP Z,PCDEAD\n' +
      addScore(20) + beepS(25, 40) +
      setV(gx, sx) + setV(gy, sy) + drawGhost(gy, gx) + 'CALL HUD\n' +
      'PCOK' + n + ':\n';
  }
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('GTICK', 0) +
    setV('FRIGHT', 0) + setV('DIRX', 1) + setV('DIRY', 0) +
    setV('GWALL', TILE.wall) + setV('MAPW', 32) + setV('MAPH', 19) +
    setV('MAPOFF', 1) +
    'LD HL,' + pellets + '\nLD (LEFT16),HL\n' +
    'LD HL,PCMAP\nLD BC,608\nCALL COPYBUF\n' +
    'PCRESPAWN: ' + setV('PX', 1) + setV('PY', 1) +
    setV('G1X', 7) + setV('G1Y', 17) + setV('G2X', 29) + setV('G2Y', 1) +
    'CALL DRAWMAP\n' + cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    drawGhost('G1Y', 'G1X') + drawGhost('G2Y', 'G2X') +
    'CALL HUD\n' + prS('PCHELP', 21, 2, inkAttr) +
    'PCLOOP: HALT\nCALL TICK\nCALL SCAN\n' +
    'LD A,(FRIGHT)\nOR A\nJP Z,PCNOFR\nDEC A\nLD (FRIGHT),A\nPCNOFR:\n' +
    /* irányváltás azonnal */
    keyBit('K1', 1, 'PCDL') + keyBit('K1', 2, 'PCDR') +
    keyBit('K1', 4, 'PCDU') + keyBit('K1', 8, 'PCDD') +
    'JP PCSTEP\n' +
    'PCDL: ' + setV('DIRX', 255) + setV('DIRY', 0) + 'JP PCSTEP\n' +
    'PCDR: ' + setV('DIRX', 1) + setV('DIRY', 0) + 'JP PCSTEP\n' +
    'PCDU: ' + setV('DIRX', 0) + setV('DIRY', 255) + 'JP PCSTEP\n' +
    'PCDD: ' + setV('DIRX', 0) + setV('DIRY', 1) +
    'PCSTEP: ' + paceGate(div, 'PCLOOP') +
    'LD A,(PX)\nLD B,A\nLD A,(DIRX)\nADD A,B\nLD (NX),A\n' +
    'LD A,(PY)\nLD B,A\nLD A,(DIRY)\nADD A,B\nLD (NY),A\n' +
    'LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\n' +
    'LD (TMP1),A\nCP ' + TILE.wall + '\nJP Z,PCGHOSTS\n' +
    redrawMapCell('PY', 'PX', 1) +
    'LD A,(NX)\nLD (PX),A\nLD A,(NY)\nLD (PY),A\n' +
    'LD A,(TMP1)\nCP ' + TILE.dot + '\nJP Z,PCEAT\n' +
    'CP ' + TILE.star + '\nJP NZ,PCDRAW\n' +
    setV('FRIGHT', 250) + addScore(5) + beepS(30, 30) + 'JP PCEAT2\n' +
    'PCEAT: ' + addScore(1) + beepS(40, 2) +
    'PCEAT2: LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\nLD HL,(LEFT16)\nDEC HL\nLD (LEFT16),HL\n' +
    'LD A,H\nOR L\nJP Z,WIN\nCALL HUD\n' +
    'PCDRAW: ' + cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    /* szellemek */
    'PCGHOSTS: ' + incV('GTICK') +
    'LD A,(GTICK)\nCP ' + ghostDiv + '\nJP C,PCLOOP\n' + setV('GTICK', 0) +
    ghostStep(1, 7, 17) + ghostStep(2, 29, 1) +
    'JP PCLOOP\n' +
    'PCDEAD: ' + decV('LIVES') + beepS(120, 80) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\n' + setV('FRIGHT', 0) +
    'CALL HUD\nJP PCRESPAWN\n' +
    ghostTryAsm();
  var data = 'PCMAP:\n' + mapDb(rows, {
    '#': TILE.wall, '.': TILE.dot, '*': TILE.star, ' ': TILE.blank
  }) + '\nPCHELP: DB "QAOP IRANY, EDD MEG A PONTOKAT",0\n' +
    'PX DB 0\nPY DB 0\nDIRX DB 1\nDIRY DB 0\nG1X DB 0\nG1Y DB 0\n' +
    'G2X DB 0\nG2Y DB 0\nGTICK DB 0\nFRIGHT DB 0\nLEFT16 DW 0\n' +
    GHOSTVARS;
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = IRANYVALTAS', 'EDD MEG AZ OSSZES PONTOT!',
      'CSILLAG=EVES. IDO: ' + time],
    win: 'MINDEN PONT ELFOGYOTT!', lose: 'A SZELLEMEK GYOZTEK'
  }, game, data);
}

/* ---------------- 3. sokoban_mc ---------------- */
var SOKO_LEVELS = [
  [
    '##################',
    '#................#',
    '#.####..####.....#',
    '#.#........#..#..#',
    '#.#.B....B.#.....#',
    '#.#....P...#..T..#',
    '#.####..####.....#',
    '#......B......T..#',
    '#..####....####..#',
    '#................#',
    '#.....T..........#',
    '##################'
  ],
  [
    '##################',
    '#....#......#....#',
    '#.B..#..T...#..B.#',
    '#....#......#....#',
    '#.####.####.####.#',
    '#................#',
    '#..B....P....B...#',
    '#.####.####.####.#',
    '#....#......#....#',
    '#.T..#..T...#..T.#',
    '#....#......#....#',
    '##################'
  ],
  [
    '##################',
    '#..#....##....#..#',
    '#.B#..T.##.T..#B.#',
    '#..#....##....#..#',
    '#....####..####..#',
    '#.B..............#',
    '#......P....B....#',
    '#....####..####..#',
    '#..#....##....#..#',
    '#.B#..T.##.T..#T.#',
    '#..#....##....#..#',
    '##################'
  ]
];
function buildSokobanMc(p0) {
  var p = params(p0, 'DOBOZTOLAS MC');
  var startLevel = clampInt(p.raw.level, 1, 1, 3);
  var steps = Math.max(30,
    clampInt(p.raw.steps, 140, 30, 250) - (p.difficulty - 1) * 15);
  var div = paceDiv(p.speed, 8);
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var starts = SOKO_LEVELS.map(function (lv) { return findInMap(lv, 'P'); });
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('LEVEL', startLevel) + setV('MAPW', 18) + setV('MAPH', 12) +
    setV('MAPOFF', 4) + setV('PACE', 0) +
    'SKLOAD: LD A,(LEVEL)\nDEC A\nADD A,A\nLD E,A\nLD D,0\n' +
    'LD HL,SKLVLTAB\nADD HL,DE\nLD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD BC,216\nCALL COPYBUF\n' +
    'LD A,(LEVEL)\nDEC A\nADD A,A\nLD E,A\nLD D,0\n' +
    'LD HL,SKSTART\nADD HL,DE\nLD A,(HL)\nLD (PX),A\nINC HL\n' +
    'LD A,(HL)\nLD (PY),A\n' +
    setV('STEPS', steps) +
    'SKDRAW: CALL DRAWMAP\n' + cellXYoff(TILE.hero, 'PY', 'PX', 4) +
    prS('PONTSTR', 0, 0, titleAttr) + prNum('SCORE', 0, 6, titleAttr) +
    prS('SKLVLSTR', 0, 11, titleAttr) + prNum('LEVEL', 0, 17, titleAttr) +
    prS('SKSTEPSTR', 0, 22, titleAttr) + prNum('STEPS', 0, 28, titleAttr) +
    prS('SKHELP', 21, 1, inkAttr) +
    'SKLOOP: HALT\nCALL SCAN\n' + paceGate(div, 'SKLOOP') +
    setV('DIRX', 0) + setV('DIRY', 0) +
    keyBit('K1', 1, 'SKL') + keyBit('K1', 2, 'SKR') +
    keyBit('K1', 4, 'SKU') + keyBit('K1', 8, 'SKD') +
    'JP SKLOOP\n' +
    'SKL: ' + setV('DIRX', 255) + 'JP SKMOVE\n' +
    'SKR: ' + setV('DIRX', 1) + 'JP SKMOVE\n' +
    'SKU: ' + setV('DIRY', 255) + 'JP SKMOVE\n' +
    'SKD: ' + setV('DIRY', 1) +
    'SKMOVE: LD A,(PX)\nLD B,A\nLD A,(DIRX)\nADD A,B\nLD (NX),A\n' +
    'LD A,(PY)\nLD B,A\nLD A,(DIRY)\nADD A,B\nLD (NY),A\n' +
    'LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\nLD (TMP1),A\n' +
    'CP ' + TILE.wall + '\nJP Z,SKLOOP\n' +
    'CP ' + TILE.box + '\nJP Z,SKPUSH\n' +
    'CP ' + TILE.boxtgt + '\nJP Z,SKPUSH\n' +
    'JP SKSTEP\n' +
    /* tolás: mögötte üres vagy cél? */
    'SKPUSH: LD A,(NX)\nLD B,A\nLD A,(DIRX)\nADD A,B\nLD (BX),A\n' +
    'LD A,(NY)\nLD B,A\nLD A,(DIRY)\nADD A,B\nLD (BY),A\n' +
    'LD A,(BY)\nLD B,A\nLD A,(BX)\nLD C,A\nCALL MAPGET\nLD (TMP2),A\n' +
    'CP ' + TILE.blank + '\nJP Z,SKPUSHOK\n' +
    'CP ' + TILE.target + '\nJP NZ,SKLOOP\n' +
    'SKPUSHOK: LD A,(BY)\nLD B,A\nLD A,(BX)\nLD C,A\n' +
    'LD A,(TMP2)\nCP ' + TILE.target + '\nJP NZ,SKBOX1\n' +
    'LD A,' + TILE.boxtgt + '\nCALL MAPSET\n' + addScore(10) +
    beepS(30, 25) + 'JP SKBOX2\n' +
    'SKBOX1: LD A,' + TILE.box + '\nCALL MAPSET\n' + beepS(80, 15) +
    'SKBOX2: LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\n' +
    'LD A,(TMP1)\nCP ' + TILE.boxtgt + '\nJP NZ,SKBOX3\n' +
    'LD A,' + TILE.target + '\nCALL MAPSET\nJP SKSTEP\n' +
    'SKBOX3: LD A,' + TILE.blank + '\nCALL MAPSET\n' +
    'SKSTEP: LD A,(NX)\nLD (PX),A\nLD A,(NY)\nLD (PY),A\n' +
    decV('STEPS') +
    /* kész a pálya? nincs célon kívüli doboz */
    'LD HL,BUF\nLD BC,216\n' +
    'SKSCAN: LD A,(HL)\nCP ' + TILE.box + '\nJP Z,SKNOTDONE\n' +
    'INC HL\nDEC BC\nLD A,B\nOR C\nJP NZ,SKSCAN\n' +
    addScore(50) + beepS(45, 30) + beepS(30, 50) +
    incV('LEVEL') + 'LD A,(LEVEL)\nCP 4\nJP Z,WIN\nJP SKLOAD\n' +
    'SKNOTDONE: LD A,(STEPS)\nOR A\nJP Z,LOSE\nJP SKDRAW\n';
  var data = SOKO_LEVELS.map(function (lv, i) {
    return 'SKMAP' + (i + 1) + ':\n' + mapDb(lv, {
      '#': TILE.wall, '.': TILE.blank, 'B': TILE.box, 'T': TILE.target,
      'P': TILE.blank, '*': TILE.boxtgt, ' ': TILE.blank
    });
  }).join('\n') +
    '\nSKLVLTAB: DW SKMAP1,SKMAP2,SKMAP3\n' +
    'SKSTART: DB ' + starts.map(function (s) { return s.join(','); }).join(',') + '\n' +
    'SKLVLSTR: DB "PALYA:",0\nSKSTEPSTR: DB "LEPES:",0\n' +
    'SKHELP: DB "QAOP TOLD A DOBOZT A CELRA",0\n' +
    'PX DB 0\nPY DB 0\nDIRX DB 0\nDIRY DB 0\nNX DB 0\nNY DB 0\n' +
    'BX DB 0\nBY DB 0\nLEVEL DB 1\nSTEPS DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = MOZGAS ES TOLAS', 'TOLD A DOBOZOKAT A CELOKRA!',
      '3 PALYA, LEPESLIMIT: ' + steps],
    win: 'MINDEN PALYA KESZ!', lose: 'ELFOGYTAK A LEPESEK'
  }, game, data);
}

/* ---------------- 4. snake_mc ---------------- */
function buildSnakeMc(p0) {
  var p = params(p0, 'KIGYO MC');
  var goal = clampInt(p.raw.goal, 20, 8, 60);
  var div = Math.max(2, paceDiv(p.speed, 10) - (p.difficulty - 1));
  var inkAttr = attr(p.paper, p.ink);
  /* test: BUF = x-ek, BUF+256 = y-ok */
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('LEN', 5) + setV('DIRX', 1) + setV('DIRY', 0) + setV('PACE', 0) +
    /* pálya keret */
    setV('MC', 0) +
    'SNWALL1: LD A,1\nLD B,A\nLD A,(MC)\nLD C,A\nLD A,' + TILE.wall +
    '\nCALL CELL\nLD A,21\nLD B,A\nLD A,(MC)\nLD C,A\nLD A,' + TILE.wall +
    '\nCALL CELL\n' + incV('MC') +
    'LD A,(MC)\nCP 32\nJP NZ,SNWALL1\n' +
    setV('MR', 1) +
    'SNWALL2: LD A,(MR)\nLD B,A\nLD C,0\nLD A,' + TILE.wall +
    '\nCALL CELL\nLD A,(MR)\nLD B,A\nLD C,31\nLD A,' + TILE.wall +
    '\nCALL CELL\n' + incV('MR') +
    'LD A,(MR)\nCP 22\nJP NZ,SNWALL2\n' +
    /* kezdő test (10..6, 10) */
    'LD HL,BUF\nLD A,10\nLD (HL),A\nINC HL\nLD A,9\nLD (HL),A\nINC HL\n' +
    'LD A,8\nLD (HL),A\nINC HL\nLD A,7\nLD (HL),A\nINC HL\n' +
    'LD A,6\nLD (HL),A\n' +
    'LD HL,BUF+256\nLD B,5\nLD A,10\n' +
    'SNINIT: LD (HL),A\nINC HL\nDJNZ SNINIT\n' +
    'CALL SNDRAW\nCALL SNFOOD\nCALL HUD\n' +
    prS('SNHELP', 22, 2, inkAttr) +
    'SNLOOP: HALT\nCALL SCAN\n' +
    keyBit('K1', 1, 'SNDL') + keyBit('K1', 2, 'SNDR') +
    keyBit('K1', 4, 'SNDU') + keyBit('K1', 8, 'SNDD') +
    'JP SNSTEP\n' +
    'SNDL: LD A,(DIRX)\nCP 1\nJP Z,SNSTEP\n' +
    setV('DIRX', 255) + setV('DIRY', 0) + 'JP SNSTEP\n' +
    'SNDR: LD A,(DIRX)\nCP 255\nJP Z,SNSTEP\n' +
    setV('DIRX', 1) + setV('DIRY', 0) + 'JP SNSTEP\n' +
    'SNDU: LD A,(DIRY)\nCP 1\nJP Z,SNSTEP\n' +
    setV('DIRX', 0) + setV('DIRY', 255) + 'JP SNSTEP\n' +
    'SNDD: LD A,(DIRY)\nCP 255\nJP Z,SNSTEP\n' +
    setV('DIRX', 0) + setV('DIRY', 1) +
    'SNSTEP: ' + paceGate(div, 'SNLOOP') +
    'LD HL,BUF\nLD A,(HL)\nLD B,A\nLD A,(DIRX)\nADD A,B\nLD (NX),A\n' +
    'LD HL,BUF+256\nLD A,(HL)\nLD B,A\nLD A,(DIRY)\nADD A,B\nLD (NY),A\n' +
    /* fal? */
    'LD A,(NX)\nOR A\nJP Z,LOSE\nCP 31\nJP Z,LOSE\n' +
    'LD A,(NY)\nCP 1\nJP Z,LOSE\nCP 21\nJP Z,LOSE\n' +
    /* evés? */
    setV('EAT', 0) +
    'LD A,(NX)\nLD B,A\nLD A,(FOODX)\nCP B\nJP NZ,SNCOLL\n' +
    'LD A,(NY)\nLD B,A\nLD A,(FOODY)\nCP B\nJP NZ,SNCOLL\n' +
    setV('EAT', 1) +
    /* önütközés (farok kivéve, ha nem eszik) */
    'SNCOLL: LD A,(LEN)\nLD (IDX),A\nLD A,(EAT)\nOR A\nJP NZ,SNCOLL2\n' +
    decV('IDX') +
    'SNCOLL2: ' + setV('MC', 0) +
    'SNCOLLL: LD A,(MC)\nLD B,A\nLD A,(IDX)\nCP B\nJP Z,SNMOVE\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(NX)\nCP B\nJP NZ,SNCOLLN\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(NY)\nCP B\nJP Z,LOSE\n' +
    'SNCOLLN: ' + incV('MC') + 'JP SNCOLLL\n' +
    /* farok törlése + test tolása, ha nem eszik */
    'SNMOVE: LD A,(EAT)\nOR A\nJP NZ,SNGROW\n' +
    'LD A,(LEN)\nDEC A\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\nLD C,A\n' +
    'LD A,' + TILE.blank + '\nCALL CELL\n' +
    'JP SNSHIFT\n' +
    'SNGROW: ' + incV('LEN') + addScore(10) + beepS(30, 25) +
    'LD A,(LEN)\nCP ' + goal + '\nJP Z,WIN\nCALL HUD\n' +
    'SNSHIFT: LD A,(LEN)\nDEC A\nLD (IDX),A\n' +
    'SNSHIFTL: LD A,(IDX)\nOR A\nJP Z,SNHEAD\n' +
    'DEC A\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'INC HL\nLD (HL),A\n' +
    'LD A,(IDX)\nDEC A\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD (HL),A\n' +
    decV('IDX') + 'JP SNSHIFTL\n' +
    'SNHEAD: LD HL,BUF\nLD A,(NX)\nLD (HL),A\n' +
    'LD HL,BUF+256\nLD A,(NY)\nLD (HL),A\n' +
    'CALL SNDRAW\n' +
    'LD A,(EAT)\nOR A\nJP Z,SNLOOP\nCALL SNFOOD\nJP SNLOOP\n' +
    /* test rajzolása */
    'SNDRAW: ' + setV('MC', 0) +
    'SNDRAWL: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\nLD C,A\n' +
    'LD A,(MC)\nOR A\nJP NZ,SNDRAWB\nLD A,' + TILE.snakehead +
    '\nCALL CELL\nJP SNDRAWN\nSNDRAWB: LD A,' + TILE.snakebody +
    '\nCALL CELL\nSNDRAWN: ' + incV('MC') +
    'LD A,(MC)\nLD B,A\nLD A,(LEN)\nCP B\nJP NZ,SNDRAWL\nRET\n' +
    /* új étel szabad cellára */
    'SNFOOD: CALL RAND\nAND 31\nOR A\nJP Z,SNFOOD\nCP 31\nJP Z,SNFOOD\n' +
    'LD (FOODX),A\nCALL RAND\nAND 31\nCP 2\nJP C,SNFOOD\nCP 21\n' +
    'JP NC,SNFOOD\nLD (FOODY),A\n' +
    setV('MC', 0) +
    'SNFOODC: LD A,(MC)\nLD B,A\nLD A,(LEN)\nCP B\nJP Z,SNFOODD\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(FOODX)\nCP B\nJP NZ,SNFOODN\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(FOODY)\nCP B\nJP Z,SNFOOD\n' +
    'SNFOODN: ' + incV('MC') + 'JP SNFOODC\n' +
    'SNFOODD: ' + cellXYoff(TILE.food, 'FOODY', 'FOODX', 0) + 'RET\n';
  var data = 'SNHELP: DB "QAOP IRANY, CEL: ' + goal + ' HOSSZ",0\n' +
    'DIRX DB 1\nDIRY DB 0\nLEN DB 5\nNX DB 0\nNY DB 0\n' +
    'FOODX DB 0\nFOODY DB 0\nEAT DB 0\nIDX DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = IRANYVALTAS', 'EDD AZ ALMAT, NOVEDJ!',
      'CEL: ' + goal + ' HOSSZUSAG. FAL = VEGE'],
    win: 'ELERTED A CELHOSSZT!', lose: 'NEKIMENTEL VALAMINEK'
  }, game, data);
}

/* ---------------- platform-segédek ----------------
   PLATDATA: DB x,y,w,...255 ; STARDATA: DB x,y,...255,
   gyűjtött-jelzők a BUF elején. */
function platDrawAsm(tileId) {
  return [
    'PLDRAW: LD HL,PLATDATA', 'LD (PLATP),HL',
    'PLDLOOP: LD HL,(PLATP)', 'LD A,(HL)', 'CP 255', 'RET Z',
    'LD (TMP1),A', 'INC HL', 'LD A,(HL)', 'LD (TMP2),A', 'INC HL',
    'LD A,(HL)', 'LD (TMP3),A', 'INC HL', 'LD (PLATP),HL',
    setV('MC', 0).trim(),
    'PLDCELL: LD A,(MC)', 'LD B,A', 'LD A,(TMP1)', 'ADD A,B', 'LD C,A',
    'LD A,(TMP2)', 'LD B,A', 'LD A,' + tileId, 'CALL CELL',
    incV('MC').trim(),
    'LD A,(MC)', 'LD B,A', 'LD A,(TMP3)', 'CP B', 'JP NZ,PLDCELL',
    'JP PLDLOOP'
  ].join('\n') + '\n';
}
function starDrawAsm(tileId) {
  return [
    'STDRAW: LD HL,STARDATA', 'LD (PLATP),HL', setV('IDX', 0).trim(),
    'STDLOOP: LD HL,(PLATP)', 'LD A,(HL)', 'CP 255', 'RET Z',
    'LD (TMP1),A', 'INC HL', 'LD A,(HL)', 'LD (TMP2),A', 'INC HL',
    'LD (PLATP),HL',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF', 'ADD HL,DE',
    'LD A,(HL)', 'OR A', 'JP NZ,STDNEXT',
    'LD A,(TMP2)', 'LD B,A', 'LD A,(TMP1)', 'LD C,A',
    'LD A,' + tileId, 'CALL CELL',
    'STDNEXT: ' + incV('IDX').trim(), 'JP STDLOOP'
  ].join('\n') + '\n';
}
/* GRND=1, ha PX,PY alatt platform van */
function groundCheckAsm() {
  return [
    'GRCHECK: ' + setV('GRND', 0).trim(),
    'LD HL,PLATDATA', 'LD (PLATP),HL',
    'GRLOOP: LD HL,(PLATP)', 'LD A,(HL)', 'CP 255', 'RET Z',
    'LD (TMP1),A', 'INC HL', 'LD A,(HL)', 'LD (TMP2),A', 'INC HL',
    'LD A,(HL)', 'LD (TMP3),A', 'INC HL', 'LD (PLATP),HL',
    'LD A,(PY)', 'INC A', 'LD B,A', 'LD A,(TMP2)', 'CP B', 'JP NZ,GRLOOP',
    'LD A,(PX)', 'LD B,A', 'LD A,(TMP1)', 'CP B', 'JP C,GRRIGHT',
    'JP Z,GRRIGHT', 'JP GRLOOP',
    'GRRIGHT: LD A,(TMP1)', 'LD B,A', 'LD A,(TMP3)', 'ADD A,B', 'LD B,A',
    'LD A,(PX)', 'CP B', 'JP NC,GRLOOP',
    setV('GRND', 1).trim(), 'RET'
  ].join('\n') + '\n';
}
/* csillag felvétele PX,PY pozícióban; extra = további asm
   felvételkor (pl. számláló növelése) */
function starCheckAsm(points, extra) {
  return [
    'STCHECK: LD HL,STARDATA', 'LD (PLATP),HL', setV('IDX', 0).trim(),
    'STCLOOP: LD HL,(PLATP)', 'LD A,(HL)', 'CP 255', 'RET Z',
    'LD (TMP1),A', 'INC HL', 'LD A,(HL)', 'LD (TMP2),A', 'INC HL',
    'LD (PLATP),HL',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF', 'ADD HL,DE',
    'LD A,(HL)', 'OR A', 'JP NZ,STCNEXT',
    'LD A,(PX)', 'LD B,A', 'LD A,(TMP1)', 'CP B', 'JP NZ,STCNEXT',
    'LD A,(PY)', 'LD B,A', 'LD A,(TMP2)', 'CP B', 'JP NZ,STCNEXT',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF', 'ADD HL,DE',
    'LD A,1', 'LD (HL),A',
    addScore(points).trim(), (extra || '').trim(),
    beepS(28, 30).trim(), 'CALL HUD', 'RET',
    'STCNEXT: ' + incV('IDX').trim(), 'JP STCLOOP'
  ].join('\n') + '\n';
}
var PLATVARS = 'PX DB 0\nPY DB 0\nOPX DB 0\nOPY DB 0\nJT DB 0\n' +
  'GRND DB 0\nPLATP DW 0\nIDX DB 0\n';

/* ---------------- 5. platform_mc ---------------- */
var PLAT_LAYOUTS_MC = [
  [[0,21,13],[19,21,13],[2,18,8],[14,18,8],[24,18,6],[6,15,8],
   [18,15,8],[2,12,8],[14,12,8],[24,12,6],[8,9,8],[20,9,8],[14,6,10]],
  [[0,21,10],[16,21,16],[0,18,10],[16,18,10],[6,15,10],[22,15,8],
   [0,12,10],[16,12,10],[6,9,10],[22,9,8],[12,6,10]],
  [[0,21,8],[14,21,8],[26,21,6],[4,18,6],[14,18,6],[24,18,6],
   [9,15,6],[19,15,6],[4,12,6],[14,12,6],[24,12,6],[9,9,6],
   [19,9,6],[14,6,8]]
];
function buildPlatformMc(p0) {
  var p = params(p0, 'PLATFORM MC');
  var layout = PLAT_LAYOUTS_MC[clampInt(p.raw.layout, 1, 1, 3) - 1];
  var stars = layout.slice(2).map(function (s) {
    return [s[0] + Math.floor(s[2] / 2), s[1] - 1];
  });
  var flag = layout[layout.length - 1];
  var fx = flag[0] + flag[2] - 2, fy = flag[1] - 1;
  var time = clampInt(p.raw.time, 150 - p.difficulty * 15, 30, 250);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var div = paceDiv(p.speed, 8);
  var inkAttr = attr(p.paper, p.ink);
  /* opciók: instructions / collectibles / enemies / goal */
  var oInstr = optOn(p0, 'instructions');
  var oColl = optOn(p0, 'collectibles');
  var oEnemy = optOn(p0, 'enemies');
  var oBg = optOn(p0, 'background');
  var oAnim = optOn(p0, 'animatedSprites') ||
    optOn(p0, 'runAnimation');
  var oGoal = optOn(p0, 'goal');
  var instrText = oInstr
    ? goalText({ goal: optVal(p0, 'instructions') },
        'GYUJTS MINDENT, ZASZLO FENT!', oColl ? 20 : 28)
    : '';
  var goalTxt = goalText(p0,
    oColl ? 'MINDEN TARGY + ZASZLO' : 'MINDEN CSILLAG + ZASZLO', 24);
  /* gyűjthetők: platformonként egy, típus körforgásban
     1=drágakő +25, 2=szív +élet, 3=kulcs +50 */
  var colls = oColl ? layout.slice(2).map(function (s, i) {
    return [s[0] + 1, s[1] - 1, (i % 3) + 1];
  }) : [];
  var collTile = [0, TILE.gem, TILE.heart, TILE.key];
  /* ellenségek: 3 járőröző szörny platformokon */
  var foes = oEnemy ? [3, 6, 9].map(function (i) {
    var s = layout[Math.min(i, layout.length - 2)];
    return [s[0], s[0] + s[2] - 1, s[1] - 1];
  }) : [];
  var bannerAsm = (oInstr ? prS('PLINSTR', 1, 0, inkAttr) : '') +
    (oColl ? 'CALL PLHUD2\n' : '');
  var respawnExtra = (oColl ? 'CALL CLDRAW\n' : '') +
    (oEnemy ? 'CALL ENDRAW\n' : '') +
    (oInstr ? cellImm(TILE.box, 20, 3) : '') + bannerAsm;
  var drawExtra = (oColl ? 'CALL CLDRAW\n' : '') +
    (oEnemy ? 'CALL ENDRAW\n' : '');
  var enemyTickAsm = oEnemy
    ? incV('ETICK') + 'LD A,(ETICK)\nCP 3\nJP C,PLENOK\n' +
      setV('ETICK', 0) + 'CALL ENMOVE\nCALL ENCCHECK\nPLENOK:\n'
    : '';
  var goalCheckAsm = oGoal
    ? 'LD A,(STARGOT)\nCP ' + stars.length + '\nJP NZ,PLGOALNO\n' +
      (oColl ? 'LD A,(COLL)\nCP ' + colls.length +
        '\nJP NZ,PLGOALNO\n' : '') +
      'JP WIN\nPLGOALNO: ' + prS('PLGOALMSG', 22, 2, attr(p.paper, 2)) +
      beepS(140, 30) + 'JP PLDRAW2\n'
    : 'JP WIN\n';
  var collAsm = oColl ? [
    'CLDRAW: LD HL,COLLDATA', 'LD (PLATP),HL', setV('IDX', 0).trim(),
    'CLDLOOP: LD HL,(PLATP)', 'LD A,(HL)', 'CP 255', 'RET Z',
    'LD (TMP1),A', 'INC HL', 'LD A,(HL)', 'LD (TMP2),A', 'INC HL',
    'LD A,(HL)', 'LD (TMP3),A', 'INC HL', 'LD (PLATP),HL',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+32', 'ADD HL,DE',
    'LD A,(HL)', 'OR A', 'JP NZ,CLDNEXT',
    'LD A,(TMP3)', 'LD E,A', 'LD D,0', 'LD HL,CLTILES', 'ADD HL,DE',
    'LD A,(HL)', 'LD (TMP4),A',
    'LD A,(TMP2)', 'LD B,A', 'LD A,(TMP1)', 'LD C,A',
    'LD A,(TMP4)', 'CALL CELL',
    'CLDNEXT: ' + incV('IDX').trim(), 'JP CLDLOOP',
    'CLCHECK: LD HL,COLLDATA', 'LD (PLATP),HL', setV('IDX', 0).trim(),
    'CLCLOOP: LD HL,(PLATP)', 'LD A,(HL)', 'CP 255', 'RET Z',
    'LD (TMP1),A', 'INC HL', 'LD A,(HL)', 'LD (TMP2),A', 'INC HL',
    'LD A,(HL)', 'LD (TMP3),A', 'INC HL', 'LD (PLATP),HL',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+32', 'ADD HL,DE',
    'LD A,(HL)', 'OR A', 'JP NZ,CLCNEXT',
    'LD A,(PX)', 'LD B,A', 'LD A,(TMP1)', 'CP B', 'JP NZ,CLCNEXT',
    'LD A,(PY)', 'LD B,A', 'LD A,(TMP2)', 'CP B', 'JP NZ,CLCNEXT',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+32', 'ADD HL,DE',
    'LD A,1', 'LD (HL),A', incV('COLL').trim(),
    'LD A,(TMP3)', 'CP 2', 'JP Z,CLHEART', 'CP 3', 'JP Z,CLKEY',
    addScore(25).trim(), 'JP CLDONE',
    'CLHEART: LD A,(LIVES)', 'CP 9', 'JP Z,CLDONE',
    incV('LIVES').trim(), 'JP CLDONE',
    'CLKEY: ' + addScore(50).trim(),
    'CLDONE: ' + beepS(22, 40).trim(), 'CALL HUD', 'CALL PLHUD2', 'RET',
    'CLCNEXT: ' + incV('IDX').trim(), 'JP CLCLOOP',
    'PLHUD2: ' + prS('PLCOLLSTR', 1, 21, inkAttr).trim(),
    prNum('COLL', 1, 27, inkAttr).trim(), 'RET'
  ].join('\n') + '\n' : '';
  var enemyAsm = oEnemy ? [
    'ENDRAW: ' + setV('IDX', 0).trim(),
    'ENDLOOP: LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+96',
    'ADD HL,DE', 'LD A,(HL)', 'LD (TMP1),A', 'CP 255', 'JP Z,ENDNEXT',
    'LD A,(IDX)', 'ADD A,A', 'LD B,A', 'ADD A,B', 'ADD A,2',
    'LD E,A', 'LD D,0', 'LD HL,ENEMDATA', 'ADD HL,DE', 'LD A,(HL)',
    'LD B,A', 'LD A,(TMP1)', 'LD C,A', 'LD D,' + attr(p.paper, 3),
    ...(oAnim
      ? ['LD A,(FRAME)', 'AND 8', 'JP Z,ENDTILE1',
         'LD A,' + TILE.ghost, 'JP ENDTILE2',
         'ENDTILE1: LD A,' + TILE.monster, 'ENDTILE2:', 'CALL CELLX']
      : ['LD A,' + TILE.monster, 'CALL CELLX']),
    'ENDNEXT: ' + incV('IDX').trim(),
    'LD A,(IDX)', 'CP ' + foes.length, 'JP NZ,ENDLOOP', 'RET',
    'ENMOVE: ' + setV('IDX', 0).trim(),
    'ENMLOOP: LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+96',
    'ADD HL,DE', 'LD A,(HL)', 'LD (TMP1),A', 'CP 255', 'JP Z,ENMNEXT',
    /* régi hely törlése */
    'LD A,(IDX)', 'ADD A,A', 'LD B,A', 'ADD A,B', 'ADD A,2',
    'LD E,A', 'LD D,0', 'LD HL,ENEMDATA', 'ADD HL,DE', 'LD A,(HL)',
    'LD B,A', 'LD A,(TMP1)', 'LD C,A', 'LD A,' + TILE.blank,
    'CALL CELL',
    /* irány és határok: ENEMDATA x0,x1,y */
    'LD A,(IDX)', 'ADD A,A', 'LD B,A', 'ADD A,B', 'LD E,A', 'LD D,0',
    'LD HL,ENEMDATA', 'ADD HL,DE', 'LD A,(HL)', 'LD (TMP2),A',
    'INC HL', 'LD A,(HL)', 'LD (TMP3),A',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+112', 'ADD HL,DE',
    'LD A,(HL)', 'LD (TMP4),A',
    'LD A,(TMP1)', 'LD B,A', 'LD A,(TMP4)', 'ADD A,B', 'LD (TMP1),A',
    'LD A,(TMP2)', 'LD B,A', 'LD A,(TMP1)', 'CP B', 'JP NC,ENMHI',
    'LD A,(TMP2)', 'LD (TMP1),A', setV('TMP4', 1).trim(), 'JP ENMSTORE',
    'ENMHI: LD A,(TMP3)', 'LD B,A', 'LD A,(TMP1)', 'CP B',
    'JP C,ENMSTORE', 'JP Z,ENMSTORE',
    'LD A,(TMP3)', 'LD (TMP1),A', setV('TMP4', 255).trim(),
    'ENMSTORE: LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+96',
    'ADD HL,DE', 'LD A,(TMP1)', 'LD (HL),A',
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+112', 'ADD HL,DE',
    'LD A,(TMP4)', 'LD (HL),A',
    'ENMNEXT: ' + incV('IDX').trim(),
    'LD A,(IDX)', 'CP ' + foes.length, 'JP NZ,ENMLOOP',
    'CALL STDRAW', (oColl ? 'CALL CLDRAW' : 'NOP'), 'CALL ENDRAW',
    'RET',
    /* ütközés: rátaposás öl, egyébként életvesztés */
    'ENCCHECK: ' + setV('IDX', 0).trim(),
    'ENCL: LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+96',
    'ADD HL,DE', 'LD A,(HL)', 'LD (TMP1),A', 'CP 255', 'JP Z,ENCNEXT',
    'LD A,(PX)', 'LD B,A', 'LD A,(TMP1)', 'CP B', 'JP NZ,ENCNEXT',
    'LD A,(IDX)', 'ADD A,A', 'LD B,A', 'ADD A,B', 'ADD A,2',
    'LD E,A', 'LD D,0', 'LD HL,ENEMDATA', 'ADD HL,DE', 'LD A,(HL)',
    'LD B,A', 'LD A,(PY)', 'CP B', 'JP NZ,ENCNEXT',
    'LD A,(OPY)', 'LD B,A', 'LD A,(PY)', 'CP B', 'JP NC,ENCHURT',
    /* felülről érkezett: taposás */
    'LD A,(IDX)', 'LD E,A', 'LD D,0', 'LD HL,BUF+96', 'ADD HL,DE',
    'LD A,255', 'LD (HL),A', addScore(20).trim(),
    beepS(30, 40).trim(), setV('JT', 2).trim(), 'CALL HUD', 'RET',
    'ENCHURT: POP BC', decV('LIVES').trim(), beepS(120, 80).trim(),
    'LD A,(LIVES)', 'OR A', 'JP Z,LOSE', 'JP PLRESPAWN',
    'ENCNEXT: ' + incV('IDX').trim(),
    'LD A,(IDX)', 'CP ' + foes.length, 'JP NZ,ENCL', 'RET'
  ].join('\n') + '\n' : '';
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('JT', 0) +
    setV('STARGOT', 0) + setV('COLL', 0) + setV('ETICK', 0) +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,63\nLD A,0\nLD (HL),A\nLDIR\n' +
    (oEnemy ? foes.map(function (f, i) {
      return 'LD HL,BUF+' + (96 + i) + '\nLD A,' +
        Math.min(f[0] + 2, f[1]) + '\nLD (HL),A\n' +
        'LD HL,BUF+' + (112 + i) + '\nLD A,1\nLD (HL),A\n';
    }).join('') : '') +
    'PLRESPAWN: ' + setV('PX', 1) + setV('PY', 20) + setV('JT', 0) +
    setV('OPY', 20) +
    'LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    (oBg ? 'CALL PLBG\n' : '') +
    'CALL PLDRAW\nCALL STDRAW\n' + respawnExtra +
    cellImm(TILE.flag, fy, fx) +
    'CALL PLHERO\n' +
    'CALL HUD\n' + prS('PLHELP', 22, 2, inkAttr) +
    'PLLOOP: HALT\nCALL TICK\nCALL SCAN\n' + paceGate(div, 'PLLOOP') +
    enemyTickAsm +
    'LD A,(PX)\nLD (OPX),A\nLD A,(PY)\nLD (OPY),A\n' +
    keyBit('K1', 1, 'PLL') + keyBit('K1', 2, 'PLR') + 'JP PLVERT\n' +
    'PLL: LD A,(PX)\nOR A\nJP Z,PLVERT\n' + decV('PX') + 'JP PLVERT\n' +
    'PLR: LD A,(PX)\nCP 31\nJP Z,PLVERT\n' + incV('PX') +
    'PLVERT: CALL GRCHECK\n' +
    'LD A,(JT)\nOR A\nJP NZ,PLJUMP\n' +
    keyBit('K1', 4, 'PLJSTART') +
    'LD A,(GRND)\nOR A\nJP NZ,PLCHECK\n' + incV('PY') + 'JP PLCHECK\n' +
    'PLJSTART: LD A,(GRND)\nOR A\nJP Z,PLCHECK\n' +
    setV('JT', 3) + beepS(50, 20) +
    'PLJUMP: ' + decV('PY') + decV('JT') +
    'PLCHECK: LD A,(PY)\nCP 21\nJP C,PLOK\n' +
    decV('LIVES') + beepS(120, 80) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nJP PLRESPAWN\n' +
    'PLOK: CALL STCHECK\n' + (oColl ? 'CALL CLCHECK\n' : '') +
    (oEnemy ? 'CALL ENCCHECK\n' : '') +
    'LD A,(PX)\nCP ' + fx + '\nJP NZ,PLDRAW2\n' +
    'LD A,(PY)\nCP ' + fy + '\nJP NZ,PLDRAW2\n' + goalCheckAsm +
    'PLDRAW2: LD A,(OPY)\nLD B,A\nLD A,(OPX)\nLD C,A\nLD A,' +
    TILE.blank + '\nCALL CELL\nCALL STDRAW\n' + drawExtra +
    (oInstr ? cellImm(TILE.box, 20, 3) : '') +
    cellImm(TILE.flag, fy, fx) +
    'CALL PLHERO\nJP PLLOOP\n' +
    platDrawAsm(TILE.platform) + starDrawAsm(TILE.star) +
    groundCheckAsm() + starCheckAsm(10, incV('STARGOT')) +
    collAsm + enemyAsm +
    /* hős rajzolása, futó animációval */
    'PLHERO: LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\n' +
    (oAnim
      ? 'LD A,(K1)\nAND 3\nJP Z,PLHEROSTILL\n' +
        'LD A,(FRAME)\nAND 4\nJP Z,PLHEROSTILL\n' +
        'LD A,' + TILE.run + '\nCALL CELL\nRET\n' +
        'PLHEROSTILL: LD A,' + TILE.hero + '\nCALL CELL\nRET\n'
      : 'LD A,' + TILE.hero + '\nCALL CELL\nRET\n') +
    (oBg
      ? 'PLBG: LD HL,PLBGDATA\nLD (BGP),HL\n' +
        'PLBGL: LD HL,(BGP)\nLD A,(HL)\nCP 255\nRET Z\n' +
        'LD (TMP1),A\nINC HL\nLD A,(HL)\nLD (TMP2),A\nINC HL\n' +
        'LD (BGP),HL\nLD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\n' +
        'LD D,' + attr(p.paper, 5, 0) + '\nLD A,' +
        (optStr(p0, 'background') === 'mountains'
          ? TILE.mountain : TILE.star) +
        '\nCALL CELLX\nJP PLBGL\n'
      : '');
  var data = 'PLATDATA: DB ' +
    layout.map(function (s) { return s.join(','); }).join(',') + ',255\n' +
    'STARDATA: DB ' +
    stars.map(function (s) { return s.join(','); }).join(',') + ',255\n' +
    (oColl ? 'COLLDATA: DB ' +
      colls.map(function (s) { return s.join(','); }).join(',') +
      ',255\nCLTILES: DB 0,' + collTile.slice(1).join(',') + '\n' +
      'PLCOLLSTR: DB "GYUJT:",0\n' : '') +
    (oEnemy ? 'ENEMDATA: DB ' +
      foes.map(function (f) { return f.join(','); }).join(',') + '\n' : '') +
    (oInstr ? 'PLINSTR: DB "' + instrText + '",0\n' : '') +
    (oGoal ? 'PLGOALMSG: DB "CEL NEM KESZ! ' +
      goalTxt.slice(0, 14) + '",0\n' : '') +
    (oBg ? 'PLBGDATA: DB ' + (function () {
      var a = [];
      for (var i = 0; i < 36; i++) {
        a.push((i * 9 + 2) % 32, 2 + (i * 7) % 18);
      }
      return a.join(',');
    })() + ',255\n' : '') +
    'PLHELP: DB "O/P MOZGAS, Q UGRAS, ZASZLO!",0\n' + PLATVARS +
    'BGP DW 0\n' +
    'STARGOT DB 0\nCOLL DB 0\nETICK DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = MOZGAS, Q = UGRAS',
      oInstr ? instrText
        : (oEnemy ? 'SZORNYEK JAROROZNEK, TAPOSD LE!'
          : 'GYUJTS CSILLAGOT, ERD EL'),
      oGoal ? 'CEL: ' + goalTxt.slice(0, 23)
        : 'A ZASZLOT A TETEJEN! IDO: ' + time],
    win: 'ELERTED A ZASZLOT!', lose: 'LEESTEL VAGY LEJART AZ IDO'
  }, game, data);
}

/* ---------------- 6. donkey_mc ---------------- */
function buildDonkeyMc(p0) {
  var p = params(p0, 'HORDOS MC');
  var layout = [[0,21,32],[7,17,25],[0,13,25],[7,9,25],[0,5,25]];
  var ladders = [[28,16,20],[3,12,16],[28,8,12],[3,4,8]];
  var lanes = [[4,6,24,1],[8,7,24,255],[12,7,24,1],[16,7,24,255],
    [20,7,31,1]];
  var nb = clampInt(p.raw.barrels, p.difficulty + 1, 1, 4);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var time = clampInt(p.raw.time, 180 - p.difficulty * 15, 30, 250);
  var div = paceDiv(p.speed, 8);
  var barrelDiv = Math.max(2, 8 - p.difficulty);
  var inkAttr = attr(p.paper, p.ink);
  /* hordók: BUF=x, BUF+16=sáv, BUF+32=irány */
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('JT', 0) +
    setV('BTICK', 0) +
    /* hordók kezdőhelye: sávonként eltolva */
    setV('IDX', 0) +
    'DKBINIT: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(IDX)\nLD (HL),A\n' +
    'LD A,(IDX)\nADD A,A\nADD A,A\nADD A,8\nLD B,A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,B\nLD (HL),A\n' +
    incV('IDX') + 'LD A,(IDX)\nCP ' + nb + '\nJP NZ,DKBINIT\n' +
    'DKRESPAWN: ' + setV('PX', 1) + setV('PY', 20) + setV('JT', 0) +
    'LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\nCALL DKSTATIC\n' +
    'CALL DKBARRELS\n' + cellXYoff(TILE.hero, 'PY', 'PX', 0) +
    'CALL HUD\n' + prS('DKHELP', 22, 1, inkAttr) +
    'DKLOOP: HALT\nCALL TICK\nCALL SCAN\n' +
    /* hordók üteme */
    incV('BTICK') + 'LD A,(BTICK)\nCP ' + barrelDiv + '\nJP C,DKHERO\n' +
    setV('BTICK', 0) + 'CALL DKBMOVE\n' +
    'DKHERO: ' + paceGate(div, 'DKLOOP') +
    'LD A,(PX)\nLD (OPX),A\nLD A,(PY)\nLD (OPY),A\n' +
    keyBit('K1', 1, 'DKL') + keyBit('K1', 2, 'DKR') + 'JP DKVERT\n' +
    'DKL: LD A,(PX)\nOR A\nJP Z,DKVERT\n' + decV('PX') + 'JP DKVERT\n' +
    'DKR: LD A,(PX)\nCP 31\nJP Z,DKVERT\n' + incV('PX') +
    'DKVERT: CALL LADCHECK\n' +
    keyBit('K1', 4, 'DKUP') + keyBit('K1', 8, 'DKDOWN') +
    'JP DKGRAV\n' +
    'DKUP: LD A,(LAD)\nOR A\nJP Z,DKGRAV\n' +
    'LD A,(PY)\nLD B,A\nLD A,(LADTOP)\nCP B\nJP Z,DKGRAV\n' +
    decV('PY') + setV('JT', 0) + 'JP DKCHECK\n' +
    'DKDOWN: LD A,(LAD)\nOR A\nJP Z,DKGRAV\n' +
    'LD A,(PY)\nLD B,A\nLD A,(LADBOT)\nCP B\nJP Z,DKGRAV\n' +
    incV('PY') + setV('JT', 0) + 'JP DKCHECK\n' +
    'DKGRAV: CALL GRCHECK\nLD A,(JT)\nOR A\nJP NZ,DKJUMP\n' +
    keyBit('E1', 16, 'DKJSTART') +
    'LD A,(GRND)\nOR A\nJP NZ,DKCHECK\n' +
    /* létrán állva nem esik */
    'LD A,(LAD)\nOR A\nJP NZ,DKCHECK\n' + incV('PY') + 'JP DKCHECK\n' +
    'DKJSTART: LD A,(GRND)\nOR A\nJP Z,DKCHECK\n' +
    setV('JT', 2) + beepS(50, 20) +
    'DKJUMP: ' + decV('PY') + decV('JT') +
    'DKCHECK: LD A,(PX)\nCP 1\nJP NZ,DKDRAW\n' +
    'LD A,(PY)\nCP 4\nJP Z,WIN\n' +
    'DKDRAW: LD A,(OPY)\nLD B,A\nLD A,(OPX)\nLD C,A\nLD A,' +
    TILE.blank + '\nCALL CELL\nCALL DKSTATIC\nCALL DKBARRELS\n' +
    cellXYoff(TILE.hero, 'PY', 'PX', 0) +
    'CALL DKCOLL\nJP DKLOOP\n' +
    /* statikus pálya: platformok, létrák, zászló */
    'DKSTATIC: CALL PLDRAW\n' +
    'LD HL,LADDATA\nLD (PLATP),HL\n' +
    'DKLADL: LD HL,(PLATP)\nLD A,(HL)\nCP 255\nRET Z\n' +
    'LD (TMP1),A\nINC HL\nLD A,(HL)\nLD (TMP2),A\nINC HL\n' +
    'LD A,(HL)\nLD (TMP3),A\nINC HL\nLD (PLATP),HL\n' +
    'LD A,(TMP2)\nINC A\nLD (MR),A\n' +
    'DKLADC: LD A,(MR)\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,' +
    TILE.ladder + '\nCALL CELL\n' + incV('MR') +
    'LD A,(MR)\nLD B,A\nLD A,(TMP3)\nCP B\nJP NC,DKLADC\nJP DKLADL\n' +
    /* zászló a DKSTATIC után külön rajzolva a hívóknál nem kell:
       itt a létraciklus RET-je miatt külön rutin */
    'DKFLAG: ' + cellImm(TILE.flag, 4, 1) + 'RET\n' +
    /* létra-ellenőrzés: LAD, LADTOP, LADBOT */
    'LADCHECK: ' + setV('LAD', 0) +
    'LD HL,LADDATA\nLD (PLATP),HL\n' +
    'LADLOOP: LD HL,(PLATP)\nLD A,(HL)\nCP 255\nRET Z\n' +
    'LD (TMP1),A\nINC HL\nLD A,(HL)\nLD (TMP2),A\nINC HL\n' +
    'LD A,(HL)\nLD (TMP3),A\nINC HL\nLD (PLATP),HL\n' +
    'LD A,(PX)\nLD B,A\nLD A,(TMP1)\nCP B\nJP NZ,LADLOOP\n' +
    'LD A,(PY)\nLD B,A\nLD A,(TMP2)\nCP B\nJP Z,LADOK\nJP NC,LADLOOP\n' +
    'LADOK: LD A,(PY)\nLD B,A\nLD A,(TMP3)\nCP B\nJP C,LADLOOP\n' +
    setV('LAD', 1) +
    'LD A,(TMP2)\nLD (LADTOP),A\nLD A,(TMP3)\nLD (LADBOT),A\nRET\n' +
    /* hordó sávadata: LANEDATA DB y,x0,x1,irany ; sáv IDX-ben,
       eredmény TMP1=y TMP2=x0 TMP3=x1 TMP4=irány */
    'DKLANE: LD A,(IDX)\nADD A,A\nADD A,A\nLD E,A\nLD D,0\n' +
    'LD HL,LANEDATA\nADD HL,DE\nLD A,(HL)\nLD (TMP1),A\nINC HL\n' +
    'LD A,(HL)\nLD (TMP2),A\nINC HL\nLD A,(HL)\nLD (TMP3),A\nINC HL\n' +
    'LD A,(HL)\nLD (TMP4),A\nRET\n' +
    /* hordók rajzolása */
    'DKBARRELS: ' + setV('MC', 0) +
    'DKBRL: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(HL)\nLD (IDX),A\nCALL DKLANE\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\nLD C,A\n' +
    'LD A,(TMP1)\nLD B,A\nLD A,' + TILE.barrel + '\nCALL CELL\n' +
    incV('MC') + 'LD A,(MC)\nCP ' + nb + '\nJP NZ,DKBRL\n' +
    'CALL DKFLAG\nRET\n' +
    /* hordók mozgatása */
    'DKBMOVE: ' + setV('MC', 0) +
    'DKBML: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(HL)\nLD (IDX),A\nCALL DKLANE\n' +
    /* régi hely törlése */
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\nLD C,A\n' +
    'LD A,(TMP1)\nLD B,A\nLD A,' + TILE.blank + '\nCALL CELL\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(TMP4)\nADD A,B\nLD (HL),A\nLD (TMP1),A\n' +
    /* sáv vége? */
    'LD A,(TMP4)\nCP 1\nJP NZ,DKBMLEFT\n' +
    'LD A,(TMP1)\nLD B,A\nLD A,(TMP3)\nCP B\nJP NC,DKBMNEXT\nJP DKBMFALL\n' +
    'DKBMLEFT: LD A,(TMP1)\nLD B,A\nLD A,(TMP2)\nCP B\nJP C,DKBMNEXT\n' +
    'JP Z,DKBMNEXT\n' +
    'DKBMFALL: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(HL)\nINC A\nCP 5\nJP NZ,DKBMSET\nLD A,0\n' +
    'DKBMSET: LD (HL),A\nLD (IDX),A\nCALL DKLANE\n' +
    /* új sáv kezdő x-e az irány szerint */
    'LD A,(TMP4)\nCP 1\nJP NZ,DKBMX1\nLD A,(TMP2)\nJP DKBMX2\n' +
    'DKBMX1: LD A,(TMP3)\n' +
    'DKBMX2: LD B,A\nLD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,B\nLD (HL),A\n' +
    'DKBMNEXT: ' + incV('MC') +
    'LD A,(MC)\nCP ' + nb + '\nJP NZ,DKBML\n' +
    'CALL DKSTATIC\nCALL DKBARRELS\n' +
    cellXYoff(TILE.hero, 'PY', 'PX', 0) +
    'CALL DKCOLL\nRET\n' +
    /* hordó-ütközés */
    'DKCOLL: ' + setV('MC', 0) +
    'DKCOLLL: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(HL)\nLD (IDX),A\nCALL DKLANE\n' +
    'LD A,(PY)\nLD B,A\nLD A,(TMP1)\nCP B\nJP NZ,DKCOLLN\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(PX)\nCP B\nJP Z,DKDEAD\n' +
    'DKCOLLN: ' + incV('MC') +
    'LD A,(MC)\nCP ' + nb + '\nJP NZ,DKCOLLL\nRET\n' +
    'DKDEAD: ' + decV('LIVES') + beepS(120, 80) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nJP DKRESPAWN\n' +
    platDrawAsm(TILE.platform) + groundCheckAsm();
  var data = 'PLATDATA: DB ' +
    layout.map(function (s) { return s.join(','); }).join(',') + ',255\n' +
    'LADDATA: DB ' +
    ladders.map(function (s) { return s.join(','); }).join(',') + ',255\n' +
    'LANEDATA: DB ' +
    lanes.map(function (s) { return s.join(','); }).join(',') + '\n' +
    'DKHELP: DB "O/P MOZGAS Q/A LETRA SPACE UGR",0\n' +
    PLATVARS + 'LAD DB 0\nLADTOP DB 0\nLADBOT DB 0\nBTICK DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = MOZGAS, Q/A = LETRA', 'SPACE = UGRAS A HORDO FELETT',
      'ERD EL A ZASZLOT FENT!'],
    win: 'FELERTEL A TETEJERE!', lose: 'A HORDOK GYOZTEK'
  }, game, data);
}

/* ---------------- 7. galaga_mc ---------------- */
/* ---------------- 7b. galaga_mc opciós változat ----------------
   twoPlayer / bonusLevel / coins / shop /
   wavePattern ("sine"|"zigzag"|"dive"). P1 O/P+SPACE,
   P2 Z/X+C. Shop hullámok között: 1 élet, 2 gyors tűz,
   3 pajzs, SPACE tovább. */
function buildGalagaMcOpt(p0) {
  var p = params(p0, 'URHAJO CSATA MC');
  var rows = clampInt(p.raw.rows, 3, 2, 5);
  var cols = clampInt(p.raw.cols, 7, 4, 9);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var div = paceDiv(p.speed, 6);
  var alienDiv = Math.max(10, 34 - p.difficulty * 4 - p.speed);
  var bombRate = 60 + p.difficulty * 30;
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var oTwo = optOn(p0, 'twoPlayer');
  var oBonus = optOn(p0, 'bonusLevel');
  var oCoins = optOn(p0, 'coins');
  var oShop = optOn(p0, 'shop');
  var oBg = optOn(p0, 'background');
  var oBig = optOn(p0, 'bigSprites');
  var oSet = optOn(p0, 'settings');
  var wpStr = optStr(p0, 'wavePattern');
  var wpNum = parseInt(optVal(p0, 'wavePattern'), 10);
  var wp = !optOn(p0, 'wavePattern') ? 0
    : wpStr === 'zigzag' || wpNum === 2 ? 2
    : wpStr === 'dive' || wpNum === 3 ? 3 : 1;
  var totalWaves = (oShop ? 3 : 1) + (oBonus ? 1 : 0);
  var adivTab = [], bratTab = [];
  for (var w = 1; w <= totalWaves; w++) {
    var bonusW = oBonus && w === totalWaves;
    adivTab.push(Math.max(7, alienDiv - (w - 1) * 3 - (bonusW ? 4 : 0)));
    bratTab.push(Math.min(230, bombRate + (w - 1) * 25 + (bonusW ? 40 : 0)));
  }
  function oneShip(xVar, at) {
    if (!oBig) {
      return 'LD B,21\nLD A,(' + xVar + ')\nLD C,A\nLD D,' + at +
        '\nLD A,' + TILE.ship + '\nCALL CELLX\n';
    }
    return 'LD B,20\nLD A,(' + xVar + ')\nLD C,A\nLD D,' + at +
      '\nLD A,' + TILE.shipl + '\nCALL CELLX\n' +
      'LD B,20\nLD A,(' + xVar + ')\nINC A\nLD C,A\nLD D,' + at +
      '\nLD A,' + TILE.shipr + '\nCALL CELLX\n' +
      'LD B,21\nLD A,(' + xVar + ')\nLD C,A\nLD D,' + at +
      '\nLD A,' + TILE.shipbase + '\nCALL CELLX\n' +
      'LD B,21\nLD A,(' + xVar + ')\nINC A\nLD C,A\nLD D,' + at +
      '\nLD A,' + TILE.shipbase + '\nCALL CELLX\n';
  }
  function shipErase(xVar) {
    var r = 'LD B,21\nLD A,(' + xVar + ')\nLD C,A\nLD A,' +
      TILE.blank + '\nCALL CELL\n';
    if (oBig) {
      r += 'LD B,20\nLD A,(' + xVar + ')\nLD C,A\nLD A,' +
        TILE.blank + '\nCALL CELL\n' +
        'LD B,20\nLD A,(' + xVar + ')\nINC A\nLD C,A\nLD A,' +
        TILE.blank + '\nCALL CELL\n' +
        'LD B,21\nLD A,(' + xVar + ')\nINC A\nLD C,A\nLD A,' +
        TILE.blank + '\nCALL CELL\n';
    }
    return r;
  }
  function shipDraw() {
    return oneShip('PX', attr(p.paper, 6)) +
      (oTwo ? oneShip('QX', attr(p.paper, 5)) : '');
  }
  function bulletAsm(L, bx, by, bf) {
    return L + ': LD A,(' + bf + ')\nOR A\nRET Z\n' +
      'LD A,(' + by + ')\nLD B,A\nLD A,(' + bx + ')\nLD C,A\nLD A,' +
      TILE.blank + '\nCALL CELL\n' + decV(by) +
      'LD A,(' + by + ')\nCP 1\nJP NC,' + L + 'HIT\n' +
      setV(bf, 0) + 'RET\n' +
      L + 'HIT: LD A,(' + bx + ')\nLD (HBX),A\nLD A,(' + by +
      ')\nLD (HBY),A\nCALL GALHIT\nLD A,(HITF)\nOR A\nJP Z,' + L +
      'DRAW\n' + setV(bf, 0) + 'RET\n' +
      L + 'DRAW: ' + cellXYoff(TILE.bullet, by, bx, 0) + 'RET\n';
  }
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', 0) +
    setV('PACE', 0) + setV('ATICK', 0) + setV('PX', 10) +
    setV('OPX', 10) + setV('QX', 21) + setV('OQX', 21) +
    setV('WAVE', 1) + setV('COINS', 0) + setV('FASTF', 0) +
    setV('SHIELD', 0) + setV('WAVEF', 0) + setV('PHASE', 0) +
    setV('AOX', 0) + setV('AOY', 0) + setV('DVF', 0) +
    setV('DTICK', 0) + setV('ZTICK', 0) +
    'CALL GALWAVESET\nCALL GALSCREEN\n' +
    'GALLOOP: HALT\nCALL SCAN\n' + (oTwo ? 'CALL SCAN3\n' : '') +
    /* idegenek üteme */
    incV('ATICK') + 'LD A,(ATICK)\nLD B,A\nLD A,(ADIV)\nCP B\n' +
    'JP NC,GALSHIP\n' + setV('ATICK', 0) +
    setV('ERASE', 1) + 'CALL GALDRAW\n' +
    'LD A,(AX)\nLD B,A\nLD A,(ADIR)\nADD A,B\nLD (AX),A\n' +
    'LD A,(AX)\nCP ' + (wp === 1 ? 3 : 1) + '\nJP C,GALBOUNCE\n' +
    'CP ' + (31 - (cols - 1) * 3 - (wp === 1 ? 2 : 0)) +
    '\nJP C,GALMOVED\n' +
    'GALBOUNCE: LD A,(ADIR)\nXOR 254\nLD (ADIR),A\n' +
    'LD A,(AX)\nLD B,A\nLD A,(ADIR)\nADD A,A\nADD A,B\nLD (AX),A\n' +
    incV('AY') + beepS(90, 10) +
    'LD A,(AY)\nLD B,A\nLD A,(ROWS)\nDEC A\nADD A,A\nADD A,2\n' +
    'ADD A,B\nCP 20\nJP NC,LOSE\n' +
    'GALMOVED:\n' +
    (wp === 1
      ? incV('PHASE') + 'LD A,(PHASE)\nAND 7\nLD (PHASE),A\n' +
        'LD E,A\nLD D,0\nLD HL,GALSINE\nADD HL,DE\nLD A,(HL)\n' +
        'LD (AOX),A\n'
      : wp === 2
        ? incV('PHASE') + 'LD A,(PHASE)\nAND 3\nLD (PHASE),A\n' +
          'LD E,A\nLD D,0\nLD HL,GALZIG\nADD HL,DE\nLD A,(HL)\n' +
          'LD (AOY),A\n' + incV('ZTICK') +
          'LD A,(ZTICK)\nCP 6\nJP C,GALZIG2\n' + setV('ZTICK', 0) +
          'LD A,(ADIR)\nXOR 254\nLD (ADIR),A\nGALZIG2:\n'
        : wp === 3
          ? 'LD A,(DVF)\nOR A\nJP NZ,GALDIVE2\nCALL RAND\nCP 90\n' +
            'JP NC,GALDIVE2\nCALL RAND\nAND 15\nCP ' + cols +
            '\nJP NC,GALDIVE2\nLD B,A\nADD A,A\nADD A,B\nLD B,A\n' +
            'LD A,(AX)\nADD A,B\nLD (DVX),A\n' +
            'LD A,(ROWS)\nDEC A\nADD A,A\nADD A,3\nLD B,A\n' +
            'LD A,(AY)\nADD A,B\nLD (DVY),A\n' + setV('DVF', 1) +
            beepS(50, 20) + 'GALDIVE2:\n'
          : '') +
    setV('ERASE', 0) + 'CALL GALDRAW\n' +
    /* bomba indítása */
    'LD A,(OF)\nOR A\nJP NZ,GALSHIP\nCALL RAND\nLD B,A\n' +
    'LD A,(BRATE)\nCP B\nJP C,GALSHIP\nJP Z,GALSHIP\n' +
    'CALL RAND\nAND 15\nCP ' + cols + '\nJP NC,GALSHIP\n' +
    'LD B,A\nADD A,A\nADD A,B\nLD B,A\nLD A,(AX)\nADD A,B\n' +
    'LD C,A\nLD A,(AOX)\nADD A,C\nLD (OX),A\n' +
    'LD A,(ROWS)\nDEC A\nADD A,A\nADD A,3\nLD B,A\nLD A,(AY)\n' +
    'ADD A,B\nLD C,A\nLD A,(AOY)\nADD A,C\nLD (OY),A\n' +
    setV('OF', 1) +
    'GALSHIP: ' + paceGate(div, 'GALLOOP') +
    'LD A,(PX)\nLD (OPX),A\n' +
    keyBit('K1', 1, 'GALL') + keyBit('K1', 2, 'GALR') + 'JP GALFIRE\n' +
    'GALL: LD A,(PX)\nOR A\nJP Z,GALFIRE\n' + decV('PX') +
    'JP GALFIRE\n' +
    'GALR: LD A,(PX)\nCP ' + (oBig ? 30 : 31) +
    '\nJP Z,GALFIRE\n' + incV('PX') +
    'GALFIRE: ' + shipErase('OPX') + shipDraw() +
    keyBit('K1', 16, 'GALSHOT') + 'JP GALP2\n' +
    'GALSHOT: LD A,(BF)\nOR A\nJP NZ,GALP2\n' +
    setV('BF', 1) + 'LD A,(PX)\nLD (BX),A\n' + setV('BY', 20) +
    beepS(25, 12) +
    'GALP2:\n' +
    (oTwo
      ? 'LD A,(QX)\nLD (OQX),A\n' +
        keyBit('K3', 1, 'GAL2L') + keyBit('K3', 2, 'GAL2R') +
        'JP GAL2FIRE\n' +
        'GAL2L: LD A,(QX)\nOR A\nJP Z,GAL2FIRE\n' + decV('QX') +
        'JP GAL2FIRE\n' +
        'GAL2R: LD A,(QX)\nCP ' + (oBig ? 30 : 31) +
    '\nJP Z,GAL2FIRE\n' + incV('QX') +
        'GAL2FIRE: ' + shipErase('OQX') + shipDraw() +
        keyBit('K3', 16, 'GAL2SHOT') + 'JP GALBULLETS\n' +
        'GAL2SHOT: LD A,(QBF)\nOR A\nJP NZ,GALBULLETS\n' +
        setV('QBF', 1) + 'LD A,(QX)\nLD (QBX),A\n' +
        setV('QBY', 20) + beepS(30, 12)
      : '') +
    'GALBULLETS: CALL GALBULLET1\n' +
    (oTwo ? 'CALL GALBULLET2\n' : '') +
    'LD A,(FASTF)\nOR A\nJP Z,GALBOMB\nCALL GALBULLET1\n' +
    (oTwo ? 'CALL GALBULLET2\n' : '') +
    'GALBOMB: LD A,(WAVEF)\nOR A\nJP NZ,GALNEXT\n' +
    /* bomba */
    'LD A,(OF)\nOR A\nJP Z,GALCOIN\n' +
    'LD A,(OY)\nLD B,A\nLD A,(OX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\n' + incV('OY') +
    'LD A,(OY)\nCP 21\nJP NZ,GALBDRAW\n' +
    'LD A,(OX)\nLD B,A\nLD A,(PX)\nCP B\nJP Z,GALBHITSHIP\n' +
    (oBig ? 'LD A,(PX)\nINC A\nCP B\nJP Z,GALBHITSHIP\n' : '') +
    (oTwo ? 'LD A,(OX)\nLD B,A\nLD A,(QX)\nCP B\nJP Z,GALBHITSHIP\n' +
      (oBig ? 'LD A,(QX)\nINC A\nCP B\nJP Z,GALBHITSHIP\n' : '') : '') +
    setV('OF', 0) + 'JP GALCOIN\n' +
    'GALBHITSHIP: ' + setV('OF', 0) + 'CALL GALHURTSHIP\n' +
    'JP GALCOIN\n' +
    'GALBDRAW: LD A,(OY)\nCP 22\nJP NC,GALBOUT\n' +
    cellXYoff(TILE.bomb, 'OY', 'OX', 0) + 'JP GALCOIN\n' +
    'GALBOUT: ' + setV('OF', 0) +
    /* pénzérme */
    'GALCOIN:\n' +
    (oCoins
      ? 'LD A,(COINF)\nOR A\nJP Z,GALDIVER\n' +
        'LD A,(COINY)\nLD B,A\nLD A,(COINX)\nLD C,A\nLD A,' +
        TILE.blank + '\nCALL CELL\n' + incV('COINY') +
        'LD A,(COINY)\nCP 21\nJP NZ,GALCOINDRAW\n' +
        'LD A,(COINX)\nLD B,A\nLD A,(PX)\nCP B\nJP Z,GALCOINGET\n' +
        (oTwo
          ? 'LD A,(COINX)\nLD B,A\nLD A,(QX)\nCP B\nJP Z,GALCOINGET\n'
          : '') +
        setV('COINF', 0) + 'JP GALDIVER\n' +
        'GALCOINGET: ' + setV('COINF', 0) +
        'LD A,(COINS)\nADD A,5\nLD (COINS),A\n' + addScore(5) +
        beepS(20, 30) + 'CALL HUD\nCALL GALHUD2\nJP GALDIVER\n' +
        'GALCOINDRAW: ' + cellXYoff(TILE.gem, 'COINY', 'COINX', 0)
      : '') +
    /* zuhanó idegen */
    'GALDIVER:\n' +
    (wp === 3
      ? 'LD A,(DVF)\nOR A\nJP Z,GALLOOP\n' +
        'LD A,(DVY)\nLD B,A\nLD A,(DVX)\nLD C,A\nLD A,' + TILE.blank +
        '\nCALL CELL\n' + incV('DVY') +
        'LD A,(DVY)\nCP 21\nJP NZ,GALDVDRAW\n' +
        'LD A,(DVX)\nLD B,A\nLD A,(PX)\nCP B\nJP Z,GALDVHIT\n' +
        (oTwo
          ? 'LD A,(DVX)\nLD B,A\nLD A,(QX)\nCP B\nJP Z,GALDVHIT\n'
          : '') +
        setV('DVF', 0) + 'JP GALLOOP\n' +
        'GALDVHIT: ' + setV('DVF', 0) + 'CALL GALHURTSHIP\n' +
        'JP GALLOOP\n' +
        'GALDVDRAW: LD A,(DVY)\nLD B,A\nLD A,(DVX)\nLD C,A\nLD D,' +
        attr(p.paper, 2) + '\nLD A,' + TILE.alien + '\nCALL CELLX\n'
      : '') +
    'JP GALLOOP\n' +
    /* következő hullám / shop / győzelem */
    'GALNEXT: LD A,(WAVE)\nCP ' + totalWaves + '\nJP NC,WIN\n' +
    (oCoins || oShop
      ? 'LD A,(COINS)\nADD A,10\nLD (COINS),A\n' : '') +
    (oShop ? 'CALL GALSHOP\n' : '') +
    incV('WAVE') + setV('WAVEF', 0) +
    'CALL GALWAVESET\n' +
    (oBonus
      ? 'LD A,(BONUSF)\nOR A\nJP Z,GALNEXT2\n' +
        'LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
        prS('GALBONUSSTR', 10, 8, titleAttr) + beepS(30, 60) +
        'CALL WAITRELEASE\nCALL WAITKEY\nGALNEXT2:\n'
      : '') +
    'CALL GALSCREEN\nJP GALLOOP\n' +
    /* hullám beállítása */
    'GALWAVESET: LD A,(WAVE)\nDEC A\nLD E,A\nLD D,0\n' +
    'LD HL,GALADIV\nADD HL,DE\nLD A,(HL)\nLD (ADIV),A\n' +
    'LD A,(WAVE)\nDEC A\nLD E,A\nLD D,0\nLD HL,GALBRATE\n' +
    'ADD HL,DE\nLD A,(HL)\nLD (BRATE),A\n' +
    (oSet
      ? 'LD A,(SETDIFF)\nSUB 2\nADD A,A\nLD B,A\nLD A,(ADIV)\n' +
        'SUB B\nCP 6\nJP NC,GALSETD1\nLD A,6\n' +
        'GALSETD1: LD (ADIV),A\n' +
        'LD A,(SETDIFF)\nSUB 2\nLD B,A\nADD A,A\nADD A,A\n' +
        'ADD A,A\nADD A,B\nADD A,B\nADD A,B\nADD A,B\nADD A,B\n' +
        'ADD A,B\nLD B,A\nLD A,(BRATE)\nADD A,B\nLD (BRATE),A\n'
      : '') +
    setV('BONUSF', 0) + setV('ROWS', rows) +
    (oBonus
      ? 'LD A,(WAVE)\nCP ' + totalWaves + '\nJP NZ,GALWS2\n' +
        setV('BONUSF', 1) +
        setV('ROWS', Math.min(5, rows + 1)) + 'GALWS2:\n'
      : '') +
    setV('PX', 10) + setV('QX', 21) + setV('AX', 4) +
    setV('AY', 0) + setV('ADIR', 1) + setV('AOX', 0) +
    setV('AOY', 0) + setV('BF', 0) + setV('QBF', 0) +
    setV('OF', 0) + setV('COINF', 0) + setV('DVF', 0) +
    setV('ATICK', 0) +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,63\nLD A,1\nLD (HL),A\nLDIR\n' +
    /* LEFT = ROWS*cols */
    setV('LEFT', 0) + 'LD A,(ROWS)\nLD (TMP1),A\n' +
    'GALWSL: LD A,(LEFT)\nADD A,' + cols + '\nLD (LEFT),A\n' +
    decV('TMP1') + 'LD A,(TMP1)\nOR A\nJP NZ,GALWSL\nRET\n' +
    'GALSCREEN: LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    (oBg ? 'CALL GALBG\n' : '') +
    setV('ERASE', 0) + 'CALL GALDRAW\n' + shipDraw() +
    'CALL HUD\nCALL GALHUD2\n' + prS('GALHELP', 22, 1, inkAttr) +
    'RET\n' +
    'GALHUD2: ' + prS('GALWAVESTR', 1, 0, titleAttr) +
    prNum('WAVE', 1, 6, titleAttr) +
    ((oCoins || oShop)
      ? prS('GALPENZSTR', 1, 11, titleAttr) +
        prNum('COINS', 1, 16, titleAttr) : '') +
    (oShop
      ? prS('GALSHOPSTR', 1, 21, titleAttr) : '') +
    'RET\n' +
    /* hajó sérülése: pajzs vagy élet */
    'GALHURTSHIP: LD A,(SHIELD)\nOR A\nJP Z,GALHURT2\n' +
    setV('SHIELD', 0) + beepS(45, 50) + 'CALL GALHUD2\nRET\n' +
    'GALHURT2: ' + decV('LIVES') + beepS(140, 90) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nCALL HUD\nRET\n' +
    bulletAsm('GALBULLET1', 'BX', 'BY', 'BF') +
    (oTwo ? bulletAsm('GALBULLET2', 'QBX', 'QBY', 'QBF') : '') +
    /* találatvizsgálat HBX,HBY -> HITF */
    'GALHIT: ' + setV('HITF', 0) +
    (wp === 3
      ? 'LD A,(DVF)\nOR A\nJP Z,GALHFORM\n' +
        'LD A,(HBX)\nLD B,A\nLD A,(DVX)\nCP B\nJP NZ,GALHFORM\n' +
        'LD A,(HBY)\nLD B,A\nLD A,(DVY)\nCP B\nJP NZ,GALHFORM\n' +
        setV('DVF', 0) + setV('HITF', 1) + addScore(20) +
        beepS(20, 40) +
        'LD A,(HBY)\nLD B,A\nLD A,(HBX)\nLD C,A\nLD A,' + TILE.blank +
        '\nCALL CELL\nCALL HUD\nRET\nGALHFORM:\n'
      : '') +
    setV('MR', 0) + setV('IDX', 0) +
    'GALHROW: ' + setV('MC', 0) +
    'GALHCOL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP Z,GALHNEXT\n' +
    'LD A,(MR)\nADD A,A\nLD B,A\nLD A,(AY)\nADD A,B\nADD A,2\n' +
    'LD C,A\nLD A,(AOY)\nADD A,C\nLD B,A\nLD A,(HBY)\nCP B\n' +
    'JP NZ,GALHNEXT\n' +
    'LD A,(MC)\nLD C,A\nADD A,A\nADD A,C\nLD C,A\nLD A,(AX)\n' +
    'ADD A,C\nLD C,A\nLD A,(AOX)\nADD A,C\nLD B,A\nLD A,(HBX)\n' +
    'CP B\nJP Z,GALHHIT2\n' +
    (oBig ? 'LD A,B\nINC A\nLD B,A\nLD A,(HBX)\nCP B\n' +
      'JP NZ,GALHNEXT\n' : 'JP GALHNEXT\n') +
    'GALHHIT2:\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,0\nLD (HL),A\n' + setV('HITF', 1) +
    'LD A,(BONUSF)\nOR A\nJP Z,GALHSCORE\n' + addScore(20) +
    'JP GALHSCORE2\nGALHSCORE: ' + addScore(10) + 'GALHSCORE2:\n' +
    beepS(20, 35) +
    (oShop && !oCoins
      ? 'LD A,(COINS)\nADD A,2\nLD (COINS),A\n' : '') +
    (oCoins
      ? 'LD A,(COINF)\nOR A\nJP NZ,GALHNOCOIN\nCALL RAND\nCP 150\n' +
        'JP NC,GALHNOCOIN\nLD A,(HBX)\nLD (COINX),A\n' +
        'LD A,(HBY)\nLD (COINY),A\n' + setV('COINF', 1) +
        'GALHNOCOIN:\n'
      : '') +
    'LD A,(HBY)\nLD B,A\nLD A,(HBX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\nCALL HUD\nCALL GALHUD2\n' + decV('LEFT') +
    'LD A,(LEFT)\nOR A\nRET NZ\n' + setV('WAVEF', 1) + 'RET\n' +
    'GALHNEXT: ' + incV('IDX') + incV('MC') +
    'LD A,(MC)\nCP ' + cols + '\nJP NZ,GALHCOL\n' +
    incV('MR') + 'LD A,(MR)\nLD B,A\nLD A,(ROWS)\nCP B\n' +
    'JP NZ,GALHROW\nRET\n' +
    (oBg
      ? 'GALBG: LD HL,GALBGDATA\nLD (BGP),HL\n' +
        'GALBGL: LD HL,(BGP)\nLD A,(HL)\nCP 255\nRET Z\n' +
        'LD (TMP1),A\nINC HL\nLD A,(HL)\nLD (TMP2),A\nINC HL\n' +
        'LD (BGP),HL\nLD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\n' +
        'LD D,' + attr(p.paper, 7, 0) + '\nLD A,' + TILE.dot +
        '\nCALL CELLX\nJP GALBGL\n'
      : '') +
    /* idegenek rajzolása/törlése */
    'GALDRAW: ' + setV('MR', 0) + setV('IDX', 0) +
    'GALDROW: ' + setV('MC', 0) +
    'GALDCOL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP Z,GALDNEXT\n' +
    'LD A,(MR)\nADD A,A\nLD B,A\nLD A,(AY)\nADD A,B\nADD A,2\n' +
    'LD C,A\nLD A,(AOY)\nADD A,C\nLD B,A\n' +
    'LD A,(MC)\nLD C,A\nADD A,A\nADD A,C\nLD C,A\nLD A,(AX)\n' +
    'ADD A,C\nLD C,A\nLD A,(AOX)\nADD A,C\nLD C,A\n' +
    'LD A,(ERASE)\nOR A\nJP NZ,GALDERASE\nLD A,' + TILE.alien +
    '\nCALL CELL\n' +
    (oBig
      ? 'LD A,(MR)\nADD A,A\nLD B,A\nLD A,(AY)\nADD A,B\nADD A,2\n' +
        'LD C,A\nLD A,(AOY)\nADD A,C\nLD B,A\n' +
        'LD A,(MC)\nLD C,A\nADD A,A\nADD A,C\nINC A\nLD C,A\n' +
        'LD A,(AX)\nADD A,C\nLD C,A\nLD A,(AOX)\nADD A,C\nLD C,A\n' +
        'LD A,' + TILE.monster + '\nCALL CELL\n'
      : '') +
    'JP GALDNEXT\nGALDERASE: LD A,' + TILE.blank +
    '\nCALL CELL\n' +
    (oBig
      ? 'LD A,(MR)\nADD A,A\nLD B,A\nLD A,(AY)\nADD A,B\nADD A,2\n' +
        'LD C,A\nLD A,(AOY)\nADD A,C\nLD B,A\n' +
        'LD A,(MC)\nLD C,A\nADD A,A\nADD A,C\nINC A\nLD C,A\n' +
        'LD A,(AX)\nADD A,C\nLD C,A\nLD A,(AOX)\nADD A,C\nLD C,A\n' +
        'LD A,' + TILE.blank + '\nCALL CELL\n'
      : '') +
    'GALDNEXT: ' + incV('IDX') + incV('MC') +
    'LD A,(MC)\nCP ' + cols + '\nJP NZ,GALDCOL\n' +
    incV('MR') + 'LD A,(MR)\nLD B,A\nLD A,(ROWS)\nCP B\n' +
    'JP NZ,GALDROW\nRET\n' +
    /* shop hullámok között */
    (oShop
      ? 'GALSHOP: LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
        prS('GALSHOPTITLE', 2, 8, titleAttr) +
        prS('GALPENZSTR', 4, 8, inkAttr) +
        prNum('COINS', 4, 13, inkAttr) +
        prS('GALSHOP1', 7, 4, inkAttr) +
        prS('GALSHOP2', 9, 4, inkAttr) +
        prS('GALSHOP3', 11, 4, inkAttr) +
        prS('GALSHOP4', 14, 4, titleAttr) +
        'CALL WAITRELEASE\n' +
        'GALSHOPL: HALT\nCALL SCAN\n' +
        keyBit('E2', 1, 'GALBUY1') + keyBit('E2', 2, 'GALBUY2') +
        keyBit('E2', 4, 'GALBUY3') + keyBit('E1', 16, 'GALSHOPX') +
        keyBit('E1', 64, 'GALSHOPX') + 'JP GALSHOPL\n' +
        'GALBUY1: LD A,(COINS)\nCP 10\nJP C,GALSHOPL\nSUB 10\n' +
        'LD (COINS),A\n' + incV('LIVES') + beepS(30, 40) +
        'JP GALSHOP\n' +
        'GALBUY2: LD A,(FASTF)\nOR A\nJP NZ,GALSHOPL\n' +
        'LD A,(COINS)\nCP 15\nJP C,GALSHOPL\nSUB 15\n' +
        'LD (COINS),A\n' + setV('FASTF', 1) + beepS(30, 40) +
        'JP GALSHOP\n' +
        'GALBUY3: LD A,(SHIELD)\nOR A\nJP NZ,GALSHOPL\n' +
        'LD A,(COINS)\nCP 12\nJP C,GALSHOPL\nSUB 12\n' +
        'LD (COINS),A\n' + setV('SHIELD', 1) + beepS(30, 40) +
        'JP GALSHOP\n' +
        'GALSHOPX: CALL WAITRELEASE\nRET\n'
      : '') +
    (oTwo ? extraKeysAsm() : '');
  var bgStars = [];
  for (var bi = 0; bi < 42; bi++) {
    bgStars.push((bi * 7 + 3) % 32, 2 + (bi * 5) % 18);
  }
  var data = 'GALADIV: DB ' + adivTab.join(',') + '\n' +
    (oBg ? 'GALBGDATA: DB ' + bgStars.join(',') + ',255\n' : '') +
    'GALBRATE: DB ' + bratTab.join(',') + '\n' +
    (wp === 1 ? 'GALSINE: DB 0,1,2,1,0,255,254,255\n' : '') +
    (wp === 2 ? 'GALZIG: DB 0,1,0,255\n' : '') +
    'GALHELP: DB "' + (oTwo ? 'P1 O/P+SPACE P2 Z/X+C'
      : 'O/P = MOZGAS, SPACE = TUZ') + '",0\n' +
    'GALWAVESTR: DB "HULLAM:",0\n' +
    ((oCoins || oShop) ? 'GALPENZSTR: DB "PENZ:",0\n' : '') +
    (oShop ? 'GALSHOPSTR: DB "SHOP KOZT",0\n' +
      'GALSHOPTITLE: DB "== SHOP ==",0\n' +
      'GALSHOP1: DB "1 = +1 ELET      (10)",0\n' +
      'GALSHOP2: DB "2 = GYORS TUZ    (15)",0\n' +
      'GALSHOP3: DB "3 = PAJZS        (12)",0\n' +
      'GALSHOP4: DB "SPACE = KOVETKEZO HULLAM",0\n' : '') +
    (oBonus ? 'GALBONUSSTR: DB "BONUSZ PALYA!",0\n' : '') +
    'PX DB 0\nOPX DB 0\nQX DB 0\nOQX DB 0\nAX DB 0\nAY DB 0\n' +
    'ADIR DB 1\nBX DB 0\nBY DB 0\nBF DB 0\nQBX DB 0\nQBY DB 0\n' +
    'QBF DB 0\nOX DB 0\nOY DB 0\nOF DB 0\nATICK DB 0\nERASE DB 0\n' +
    'LEFT DB 0\nIDX DB 0\nTMPZERO DB 0\nROWS DB 3\nWAVE DB 1\n' +
    'WAVEF DB 0\nBONUSF DB 0\nADIV DB 20\nBRATE DB 100\n' +
    'COINS DB 0\nCOINF DB 0\nCOINX DB 0\nCOINY DB 0\n' +
    'FASTF DB 0\nSHIELD DB 0\nPHASE DB 0\nAOX DB 0\nAOY DB 0\n' +
    'ZTICK DB 0\nDVF DB 0\nDVX DB 0\nDVY DB 0\nDTICK DB 0\n' +
    'HBX DB 0\nHBY DB 0\nHITF DB 0\nBGP DW 0\n' +
    (oTwo ? EXTRAKEYVARS : '');
  return makeSrc(p, {
    title: p.title,
    help: [oTwo ? 'P1 O/P+SPACE, P2 Z/X+C'
        : 'O/P = MOZGAS, SPACE = TUZ',
      oShop ? 'SHOP A HULLAMOK KOZOTT (1/2/3)'
        : oCoins ? 'KAPD EL A LEHULLO PENZT!'
        : 'LODD LE AZ IDEGENEKET!',
      totalWaves > 1 ? totalWaves + ' HULLAM' +
        (oBonus ? ', UTOLSO BONUSZ!' : '')
        : 'VIGYAZZ A BOMBARA!'],
    win: 'MINDEN HULLAM KESZ!', lose: 'AZ IDEGENEK GYOZTEK'
  }, game, data);
}

function buildGalagaMc(p0) {
  if (optOn(p0, 'twoPlayer') || optOn(p0, 'bonusLevel') ||
      optOn(p0, 'coins') || optOn(p0, 'shop') ||
      optOn(p0, 'wavePattern') || optOn(p0, 'background') ||
      optOn(p0, 'bigSprites') || optOn(p0, 'settings')) {
    return buildGalagaMcOpt(p0);
  }
  var p = params(p0, 'URHAJO CSATA MC');
  var rows = clampInt(p.raw.rows, 3, 2, 5);
  var cols = clampInt(p.raw.cols, 7, 4, 9);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var div = paceDiv(p.speed, 6);
  var alienDiv = Math.max(10, 34 - p.difficulty * 4 - p.speed);
  var bombRate = 60 + p.difficulty * 30;
  var inkAttr = attr(p.paper, p.ink);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', 0) +
    setV('PACE', 0) + setV('ATICK', 0) +
    setV('PX', 15) + setV('OPX', 15) + setV('AX', 4) + setV('AY', 0) +
    setV('ADIR', 1) + setV('BF', 0) + setV('OF', 0) +
    setV('LEFT', rows * cols) +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,63\nLD A,1\nLD (HL),A\nLDIR\n' +
    setV('ERASE', 0) + 'CALL GALDRAW\n' +
    cellImm(TILE.ship, 21, 15) + 'CALL HUD\n' +
    prS('GALHELP', 22, 2, inkAttr) +
    'GALLOOP: HALT\nCALL SCAN\n' +
    /* idegenek üteme */
    incV('ATICK') + 'LD A,(ATICK)\nCP ' + alienDiv + '\nJP C,GALSHIP\n' +
    setV('ATICK', 0) +
    setV('ERASE', 1) + 'CALL GALDRAW\n' +
    'LD A,(AX)\nLD B,A\nLD A,(ADIR)\nADD A,B\nLD (AX),A\n' +
    'LD A,(AX)\nCP 1\nJP C,GALBOUNCE\n' +
    'CP ' + (31 - (cols - 1) * 3) + '\nJP C,GALMOVED\n' +
    'GALBOUNCE: LD A,(ADIR)\nXOR 254\nLD (ADIR),A\n' +
    'LD A,(AX)\nLD B,A\nLD A,(ADIR)\nADD A,A\nADD A,B\nLD (AX),A\n' +
    incV('AY') + beepS(90, 10) +
    'LD A,(AY)\nADD A,' + (2 + (rows - 1) * 2) + '\nCP 20\nJP NC,LOSE\n' +
    'GALMOVED: ' + setV('ERASE', 0) + 'CALL GALDRAW\n' +
    /* bomba indítása */
    'LD A,(OF)\nOR A\nJP NZ,GALSHIP\nCALL RAND\nCP ' + bombRate +
    '\nJP NC,GALSHIP\n' +
    'CALL RAND\nAND 15\nCP ' + cols + '\nJP NC,GALSHIP\n' +
    'LD B,A\nADD A,A\nADD A,B\nLD B,A\nLD A,(AX)\nADD A,B\nLD (OX),A\n' +
    'LD A,(AY)\nADD A,' + (3 + (rows - 1) * 2) + '\nLD (OY),A\n' +
    setV('OF', 1) +
    'GALSHIP: ' + paceGate(div, 'GALLOOP') +
    'LD A,(PX)\nLD (OPX),A\n' +
    keyBit('K1', 1, 'GALL') + keyBit('K1', 2, 'GALR') + 'JP GALFIRE\n' +
    'GALL: LD A,(PX)\nOR A\nJP Z,GALFIRE\n' + decV('PX') + 'JP GALFIRE\n' +
    'GALR: LD A,(PX)\nCP 31\nJP Z,GALFIRE\n' + incV('PX') +
    'GALFIRE: LD A,(OPX)\nLD C,A\nLD B,21\nLD A,' + TILE.blank +
    '\nCALL CELL\n' + cellXYoff(TILE.ship, 'TMPZERO', 'PX', 21) +
    keyBit('K1', 16, 'GALSHOT') + 'JP GALBULLET\n' +
    'GALSHOT: LD A,(BF)\nOR A\nJP NZ,GALBULLET\n' +
    setV('BF', 1) + 'LD A,(PX)\nLD (BX),A\n' + setV('BY', 20) +
    beepS(25, 15) +
    /* lövedék */
    'GALBULLET: LD A,(BF)\nOR A\nJP Z,GALBOMB\n' +
    'LD A,(BY)\nLD B,A\nLD A,(BX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\n' + decV('BY') +
    'LD A,(BY)\nCP 1\nJP NC,GALBHIT\n' + setV('BF', 0) + 'JP GALBOMB\n' +
    'GALBHIT: CALL GALHIT\nLD A,(BF)\nOR A\nJP Z,GALBOMB\n' +
    cellXYoff(TILE.bullet, 'BY', 'BX', 0) +
    /* bomba */
    'GALBOMB: LD A,(OF)\nOR A\nJP Z,GALLOOP\n' +
    'LD A,(OY)\nLD B,A\nLD A,(OX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\n' + incV('OY') +
    'LD A,(OY)\nCP 21\nJP NZ,GALBDRAW\n' +
    'LD A,(OX)\nLD B,A\nLD A,(PX)\nCP B\nJP NZ,GALBOUT\n' +
    decV('LIVES') + beepS(140, 90) + setV('OF', 0) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nCALL HUD\nJP GALLOOP\n' +
    'GALBOUT: ' + setV('OF', 0) + 'JP GALLOOP\n' +
    'GALBDRAW: LD A,(OY)\nCP 22\nJP NC,GALBOUT\n' +
    cellXYoff(TILE.bomb, 'OY', 'OX', 0) + 'JP GALLOOP\n' +
    /* idegenek rajzolása/törlése (ERASE) */
    'GALDRAW: ' + setV('MR', 0) + setV('IDX', 0) +
    'GALDROW: ' + setV('MC', 0) +
    'GALDCOL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP Z,GALDNEXT\n' +
    'LD A,(MR)\nADD A,A\nLD B,A\nLD A,(AY)\nADD A,B\nADD A,2\nLD B,A\n' +
    'LD A,(MC)\nLD C,A\nADD A,A\nADD A,C\nLD C,A\nLD A,(AX)\nADD A,C\nLD C,A\n' +
    'LD A,(ERASE)\nOR A\nJP NZ,GALDERASE\nLD A,' + TILE.alien +
    '\nCALL CELL\nJP GALDNEXT\nGALDERASE: LD A,' + TILE.blank +
    '\nCALL CELL\n' +
    'GALDNEXT: ' + incV('IDX') + incV('MC') +
    'LD A,(MC)\nCP ' + cols + '\nJP NZ,GALDCOL\n' +
    incV('MR') + 'LD A,(MR)\nCP ' + rows + '\nJP NZ,GALDROW\nRET\n' +
    /* lövedék találat */
    'GALHIT: ' + setV('MR', 0) + setV('IDX', 0) +
    'GALHROW: ' + setV('MC', 0) +
    'GALHCOL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP Z,GALHNEXT\n' +
    'LD A,(MR)\nADD A,A\nLD B,A\nLD A,(AY)\nADD A,B\nADD A,2\n' +
    'LD B,A\nLD A,(BY)\nCP B\nJP NZ,GALHNEXT\n' +
    'LD A,(MC)\nLD C,A\nADD A,A\nADD A,C\nLD C,A\nLD A,(AX)\nADD A,C\n' +
    'LD B,A\nLD A,(BX)\nCP B\nJP NZ,GALHNEXT\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,0\nLD (HL),A\n' +
    setV('BF', 0) + addScore(10) + beepS(20, 35) +
    'LD A,(BY)\nLD B,A\nLD A,(BX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\nCALL HUD\n' + decV('LEFT') +
    'LD A,(LEFT)\nOR A\nJP Z,WIN\nRET\n' +
    'GALHNEXT: ' + incV('IDX') + incV('MC') +
    'LD A,(MC)\nCP ' + cols + '\nJP NZ,GALHCOL\n' +
    incV('MR') + 'LD A,(MR)\nCP ' + rows + '\nJP NZ,GALHROW\nRET\n';
  var data = 'GALHELP: DB "O/P = MOZGAS, SPACE = TUZ",0\n' +
    'PX DB 0\nOPX DB 0\nAX DB 0\nAY DB 0\nADIR DB 1\nBX DB 0\nBY DB 0\n' +
    'BF DB 0\nOX DB 0\nOY DB 0\nOF DB 0\nATICK DB 0\nERASE DB 0\n' +
    'LEFT DB 0\nIDX DB 0\nTMPZERO DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = MOZGAS, SPACE = TUZ', 'LODD LE AZ IDEGENEKET!',
      'VIGYAZZ A BOMBARA!'],
    win: 'MINDEN IDEGEN LELONE!', lose: 'AZ IDEGENEK GYOZTEK'
  }, game, data);
}

/* ---------------- 8. breakout_mc ---------------- */
function buildBreakoutMc(p0) {
  var p = params(p0, 'FALBONTO MC');
  var rows = clampInt(p.raw.rows, 4, 2, 6);
  var pw = clampInt(p.raw.paddle, 5, 3, 8);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var ballDiv = Math.max(2, 8 - p.speed - Math.floor(p.difficulty / 2));
  var inkAttr = attr(p.paper, p.ink);
  var brickAttrs = [2, 6, 4, 5, 3, 7].map(function (ink) {
    return attr(p.paper, ink);
  });
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', 0) +
    setV('PACE', 0) + setV('BTICK', 0) + setV('PX', 13) +
    setV('OPX', 13) + setV('LAUNCH', 0) + setV('LEFT', rows * 14) +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,127\nLD A,1\nLD (HL),A\nLDIR\n' +
    /* keret: felső sor + oldalfalak */
    setV('MC', 0) +
    'BRWALL1: LD B,1\nLD A,(MC)\nLD C,A\nLD A,' + TILE.wall +
    '\nCALL CELL\n' + incV('MC') +
    'LD A,(MC)\nCP 32\nJP NZ,BRWALL1\n' +
    setV('MR', 1) +
    'BRWALL2: LD A,(MR)\nLD B,A\nLD C,0\nLD A,' + TILE.wall +
    '\nCALL CELL\nLD A,(MR)\nLD B,A\nLD C,31\nLD A,' + TILE.wall +
    '\nCALL CELL\n' + incV('MR') +
    'LD A,(MR)\nCP 22\nJP NZ,BRWALL2\n' +
    'CALL BRBRICKS\nCALL BRPADDLE\nCALL HUD\n' +
    prS('BRHELP', 22, 2, inkAttr) +
    'BRRESPAWN: ' + setV('LAUNCH', 0) +
    'LD A,(PX)\nADD A,' + Math.floor(pw / 2) + '\nLD (BX),A\n' +
    setV('BY', 20) + setV('BDX', 1) + setV('BDY', 255) +
    cellXYoff(TILE.ball, 'BY', 'BX', 0) +
    'BRLOOP: HALT\nCALL SCAN\n' +
    /* ütő mozgás minden 2. képkockában */
    incV('PACE') + 'LD A,(PACE)\nCP 2\nJP C,BRBALLT\n' +
    setV('PACE', 0) +
    'LD A,(PX)\nLD (OPX),A\n' +
    keyBit('K1', 1, 'BRL') + keyBit('K1', 2, 'BRR') + 'JP BRPDRAW\n' +
    'BRL: LD A,(PX)\nCP 1\nJP Z,BRPDRAW\n' + decV('PX') + 'JP BRPDRAW\n' +
    'BRR: LD A,(PX)\nCP ' + (31 - pw) + '\nJP Z,BRPDRAW\n' + incV('PX') +
    'BRPDRAW: CALL BRPADDLE\n' +
    'LD A,(LAUNCH)\nOR A\nJP NZ,BRLAUNCH\n' +
    /* labda az ütőn */
    'LD A,(BY)\nLD B,A\nLD A,(BX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\n' +
    'LD A,(PX)\nADD A,' + Math.floor(pw / 2) + '\nLD (BX),A\n' +
    setV('BY', 20) + cellXYoff(TILE.ball, 'BY', 'BX', 0) +
    'BRLAUNCH: ' + keyBit('E1', 16, 'BRGO') + 'JP BRBALLT\n' +
    'BRGO: ' + setV('LAUNCH', 1) + beepS(40, 20) +
    /* labda ütem */
    'BRBALLT: LD A,(LAUNCH)\nOR A\nJP Z,BRLOOP\n' +
    incV('BTICK') + 'LD A,(BTICK)\nCP ' + ballDiv + '\nJP C,BRLOOP\n' +
    setV('BTICK', 0) +
    'LD A,(BY)\nLD B,A\nLD A,(BX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL CELL\n' +
    'LD A,(BX)\nLD B,A\nLD A,(BDX)\nADD A,B\nLD (BX),A\n' +
    'LD A,(BY)\nLD B,A\nLD A,(BDY)\nADD A,B\nLD (BY),A\n' +
    /* falak */
    'LD A,(BX)\nCP 1\nJP NZ,BRW2\n' + setV('BDX', 1) + beepS(60, 12) +
    'BRW2: LD A,(BX)\nCP 30\nJP NZ,BRW3\n' + setV('BDX', 255) +
    beepS(60, 12) +
    'BRW3: LD A,(BY)\nCP 2\nJP NZ,BRBRICK\n' + setV('BDY', 1) +
    beepS(60, 12) +
    /* tégla találat */
    'BRBRICK: LD A,(BY)\nCP 3\nJP C,BRPADDLEH\n' +
    'CP ' + (3 + rows) + '\nJP NC,BRPADDLEH\n' +
    'LD A,(BX)\nCP 2\nJP C,BRPADDLEH\nCP 30\nJP NC,BRPADDLEH\n' +
    'LD A,(BY)\nSUB 3\nLD (MR),A\n' +
    'LD A,(BX)\nSUB 2\nSRL A\nLD (MC),A\n' +
    /* idx = MR*14+MC */
    'LD A,(MR)\nADD A,A\nLD B,A\nADD A,A\nADD A,B\nADD A,A\nLD B,A\n' +
    'LD A,(MC)\nADD A,B\nLD (IDX),A\n' +
    'LD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\nOR A\n' +
    'JP Z,BRPADDLEH\n' +
    'LD A,0\nLD (HL),A\n' +
    /* tégla törlése (2 cella) */
    'LD A,(MC)\nADD A,A\nADD A,2\nLD C,A\nLD A,(MR)\nADD A,3\nLD B,A\n' +
    'LD A,' + TILE.blank + '\nCALL CELL\n' +
    'LD A,(MC)\nADD A,A\nADD A,3\nLD C,A\nLD A,(MR)\nADD A,3\nLD B,A\n' +
    'LD A,' + TILE.blank + '\nCALL CELL\n' +
    addScore(10) + beepS(35, 20) + 'CALL HUD\n' +
    'LD A,(BDY)\nXOR 254\nLD (BDY),A\n' +
    decV('LEFT') + 'LD A,(LEFT)\nOR A\nJP Z,WIN\n' +
    /* ütő találat / kiesés */
    'BRPADDLEH: LD A,(BY)\nCP 22\nJP NC,BRMISS\nCP 21\nJP NZ,BRDRAW\n' +
    'LD A,(PX)\nLD B,A\nLD A,(BX)\nCP B\nJP C,BRMISS\n' +
    'LD A,(PX)\nADD A,' + pw + '\nLD B,A\nLD A,(BX)\nCP B\nJP NC,BRMISS\n' +
    setV('BDY', 255) + setV('BY', 20) + beepS(50, 15) +
    /* irány az ütő közepéhez képest */
    'LD A,(PX)\nADD A,' + Math.floor(pw / 2) + '\nLD B,A\n' +
    'LD A,(BX)\nCP B\nJP C,BRPLEFT\nJP Z,BRDRAW\n' +
    setV('BDX', 1) + 'JP BRDRAW\nBRPLEFT: ' + setV('BDX', 255) +
    'BRDRAW: ' + cellXYoff(TILE.ball, 'BY', 'BX', 0) + 'JP BRLOOP\n' +
    'BRMISS: LD A,(BY)\nCP 22\nJP C,BRDRAW\n' +
    decV('LIVES') + beepS(140, 90) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nCALL HUD\nJP BRRESPAWN\n' +
    /* téglák rajzolása */
    'BRBRICKS: ' + setV('MR', 0) + setV('IDX', 0) +
    'BRBROW: ' + setV('MC', 0) +
    'BRBCOL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP Z,BRBNEXT\n' +
    'LD A,(MR)\nLD E,A\nLD D,0\nLD HL,BRATTR\nADD HL,DE\nLD A,(HL)\n' +
    'LD (TMP4),A\n' +
    'LD A,(MC)\nADD A,A\nADD A,2\nLD C,A\nLD A,(MR)\nADD A,3\nLD B,A\n' +
    'LD A,(TMP4)\nLD D,A\nLD A,' + TILE.brick + '\nCALL CELLX\n' +
    'LD A,(MC)\nADD A,A\nADD A,3\nLD C,A\nLD A,(MR)\nADD A,3\nLD B,A\n' +
    'LD A,(TMP4)\nLD D,A\nLD A,' + TILE.brick + '\nCALL CELLX\n' +
    'BRBNEXT: ' + incV('IDX') + incV('MC') +
    'LD A,(MC)\nCP 14\nJP NZ,BRBCOL\n' +
    incV('MR') + 'LD A,(MR)\nCP ' + rows + '\nJP NZ,BRBROW\nRET\n' +
    /* ütő rajzolása (régi törlésével) */
    'BRPADDLE: ' + setV('MC', 0) +
    'BRPERASE: LD A,(MC)\nLD B,A\nLD A,(OPX)\nADD A,B\nLD C,A\nLD B,21\n' +
    'LD A,' + TILE.blank + '\nCALL CELL\n' + incV('MC') +
    'LD A,(MC)\nCP ' + pw + '\nJP NZ,BRPERASE\n' +
    setV('MC', 0) +
    'BRPDRAWL: LD A,(MC)\nLD B,A\nLD A,(PX)\nADD A,B\nLD C,A\nLD B,21\n' +
    'LD A,' + TILE.paddle + '\nCALL CELL\n' + incV('MC') +
    'LD A,(MC)\nCP ' + pw + '\nJP NZ,BRPDRAWL\nRET\n';
  var data = 'BRATTR: DB ' + brickAttrs.join(',') + '\n' +
    'BRHELP: DB "O/P = UTO, SPACE = INDITAS",0\n' +
    'PX DB 0\nOPX DB 0\nBX DB 0\nBY DB 0\nBDX DB 1\nBDY DB 255\n' +
    'LAUNCH DB 0\nBTICK DB 0\nLEFT DB 0\nIDX DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = UTO, SPACE = INDITAS', 'BONTSD LE AZ OSSZES TEGLAT!',
      'NE EJTSD LE A LABDAT!'],
    win: 'MINDEN TEGLA LEBONTVA!', lose: 'ELFOGYTAK AZ ELETEK'
  }, game, data);
}

/* ---------------- 9. fps_mc ---------------- */
var FPS_MAP_MC = [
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
/* ---------------- 9b. fps_mc opciós változat ----------------
   wallVariety / aliens / handWeapon / weaponSwitch / pickups /
   goal / splitScreen ("versus" | "coop"). Két félképernyős
   raycast nézet, P1: O/P fordulás Q/A mozgás SPACE tűz,
   P2: Z/X fordulás W/S mozgás C tűz. */
function buildFpsMcOpt(p0) {
  var p = params(p0, 'LABIRINTUS 3D MC');
  var time = clampInt(p.raw.time, 120 - p.difficulty * 10, 30, 250);
  var wall = col(p.raw.wall, 1);
  var sky = col(p.raw.sky, 5);
  var gnd = col(p.raw.ground, 4);
  var oWall = optOn(p0, 'wallVariety');
  var oHand = optOn(p0, 'handWeapon');
  var oWeap = optOn(p0, 'weaponSwitch');
  var oPick = optOn(p0, 'pickups');
  var oGoal = optOn(p0, 'goal');
  var oBg = optOn(p0, 'background');
  var splitStr = optStr(p0, 'splitScreen');
  var oSplit = optOn(p0, 'splitScreen');
  var coop = oSplit && splitStr === 'coop';
  var versus = oSplit && !coop;
  var oAlien = optOn(p0, 'aliens') || coop;
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var goalTxt = goalText(p0, versus ? '3 TALALAT A MASIKON'
    : coop ? 'IRTSD KI AZ IDEGENEKET'
    : oAlien ? 'IDEGENEK + KIJARAT'
    : oPick ? '3 TARGY + KIJARAT' : '4 CSILLAG + KIJARAT', 26);
  /* térkép bájtok: fal 200..202 (változat), csempe-id egyébként */
  var starsAt = { '6,1': 1, '10,3': 1, '3,5': 1, '12,5': 1, '7,7': 1, '5,9': 1 };
  var picksAt = oPick ? { '2,1': TILE.box, '14,3': TILE.heart,
    '1,7': TILE.gem, '12,9': TILE.box, '3,9': TILE.heart,
    '14,7': TILE.gem } : {};
  var mapBytes = [];
  FPS_MAP_MC.forEach(function (row, y) {
    for (var x = 0; x < 16; x++) {
      var ch = row[x], key = x + ',' + y, v = TILE.blank;
      if (ch === '#') v = oWall ? 200 + ((x + y) % 3) : TILE.wall;
      else if (ch === 'E') v = TILE.exit;
      else if (picksAt[key]) v = picksAt[key];
      else if (starsAt[key]) v = TILE.star;
      mapBytes.push(v);
    }
  });
  var aliens = oAlien ? [[4, 1], [12, 1], [8, 5], [10, 9]] : [];
  var dirs = [[0,-1,1,0],[1,0,0,1],[0,1,-1,0],[-1,0,0,-1]];
  var steps = [];
  dirs.forEach(function (d) {
    for (var c = 0; c < 16; c++) {
      var o = c - 7;
      steps.push((d[0] * 256 + d[2] * o * 32) & 65535);
      steps.push((d[1] * 256 + d[3] * o * 32) & 65535);
    }
  });
  var heights = [16,13,10,8,7,6,5,4,4,3,3,2,2];
  var tops = heights.map(function (h) { return 2 + Math.floor((16 - h) / 2); });
  var hp0 = (oAlien || oSplit) ? 5 : (oPick ? 3 : 1);
  function absTo(a, b, dest, lab) {
    return 'LD A,(' + a + ')\nLD B,A\nLD A,(' + b + ')\nSUB B\n' +
      'JP NC,' + lab + '\nXOR 255\nINC A\n' + lab + ': LD (' + dest + '),A\n';
  }
  function msgAsm(label) {
    return 'LD HL,' + label + '\nLD (MSGP),HL\n';
  }
  function handCell(tile, row, off, at) {
    return 'LD A,(HC0)\nADD A,' + (off & 255) + '\nLD C,A\nLD B,' + row +
      '\nLD D,' + at + '\nLD A,' + tile + '\nCALL CELLX\n';
  }
  /* kéz/fegyver rajzolása a nézet alján, VWEP szerint */
  var handAsm = oHand
    ? 'LD A,(VOFF)\nLD B,A\nLD A,(VCOLS)\nADD A,B\nLD (HC0),A\n' +
      'LD A,(VMUZ)\nOR A\nJP Z,FPHNOMUZ\n' +
      handCell(TILE.star, 13, 0, attr(6, 2)) +
      'FPHNOMUZ: LD A,(VWEP)\nCP 1\nJP Z,FPHW2\nCP 2\nJP Z,FPHW3\n' +
      handCell(TILE.bullet, 14, 0, attr(0, 7)) +
      handCell(TILE.box, 15, 0, attr(0, 6)) +
      handCell(TILE.box, 16, 0, attr(0, 6)) +
      handCell(TILE.heart, 16, 255, attr(0, 2)) +
      handCell(TILE.heart, 17, 0, attr(0, 2)) +
      handCell(TILE.heart, 17, 255, attr(0, 2)) +
      'JP FPHEND\nFPHW2:\n' +
      handCell(TILE.bullet, 14, 255, attr(0, 7)) +
      handCell(TILE.bullet, 14, 1, attr(0, 7)) +
      handCell(TILE.brick, 15, 255, attr(0, 2)) +
      handCell(TILE.brick, 15, 0, attr(0, 2)) +
      handCell(TILE.brick, 15, 1, attr(0, 2)) +
      handCell(TILE.heart, 16, 255, attr(0, 2)) +
      handCell(TILE.heart, 16, 1, attr(0, 2)) +
      handCell(TILE.heart, 17, 255, attr(0, 2)) +
      handCell(TILE.heart, 17, 1, attr(0, 2)) +
      'JP FPHEND\nFPHW3:\n' +
      handCell(TILE.gem, 14, 0, attr(0, 5)) +
      handCell(TILE.gem, 15, 0, attr(0, 5)) +
      handCell(TILE.box, 16, 0, attr(0, 5)) +
      handCell(TILE.heart, 16, 255, attr(0, 2)) +
      handCell(TILE.heart, 17, 0, attr(0, 2)) +
      handCell(TILE.heart, 17, 255, attr(0, 2)) +
      'FPHEND:\n'
    : '';
  /* sprite blokk a nézet közepén: SDIST/STILE/SATTR bemenet */
  var spriteAsm = [
    'FPSPRITE: LD A,(SDIST)', 'LD E,A', 'LD D,0', 'LD HL,FPSSIZE',
    'ADD HL,DE', 'LD A,(HL)', 'LD (SSZ),A',
    'SRL A', 'LD (SHALF),A',
    'LD A,(VOFF)', 'LD B,A', 'LD A,(VCOLS)', 'ADD A,B',
    'LD B,A', 'LD A,(SHALF)', 'LD C,A', 'LD A,B', 'SUB C',
    'LD (SC0),A',
    'LD A,10', 'LD B,A', 'LD A,(SHALF)', 'LD C,A', 'LD A,B', 'SUB C',
    'LD (SR0),A', setV('SR', 0).trim(),
    'FPSPR: ' + setV('SC', 0).trim(),
    'FPSPC: LD A,(SR0)', 'LD B,A', 'LD A,(SR)', 'ADD A,B', 'LD B,A',
    'LD A,(SC0)', 'LD C,A', 'LD A,(SC)', 'ADD A,C', 'LD C,A',
    'LD A,(SATTR)', 'LD D,A', 'LD A,(STILE)', 'CALL CELLX',
    incV('SC').trim(), 'LD A,(SC)', 'LD B,A', 'LD A,(SSZ)', 'CP B',
    'JP NZ,FPSPC', incV('SR').trim(),
    'LD A,(SR)', 'LD B,A', 'LD A,(SSZ)', 'CP B', 'JP NZ,FPSPR', 'RET'
  ].join('\n') + '\n';
  /* előre néző tárgy/csillag ikon + idegen + ellenfél sprite */
  var viewObjectsAsm =
    /* tárgy/csillag az egyenesben */
    'LD A,(VX)\nLD (LX),A\nLD A,(VY)\nLD (LY),A\n' + setV('LCNT', 0) +
    'FPOBJL: ' + incV('LCNT') + 'LD A,(LCNT)\nCP 7\nJP NC,FPOBJD\n' +
    'LD A,(VDIR)\nADD A,A\nLD E,A\nLD D,0\nLD HL,FPSVEC\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD A,(LX)\nADD A,B\nLD (LX),A\nINC HL\n' +
    'LD A,(HL)\nLD B,A\nLD A,(LY)\nADD A,B\nLD (LY),A\n' +
    'LD A,(LY)\nLD B,A\nLD A,(LX)\nLD C,A\nCALL MAPGET\nLD (TMP3),A\n' +
    'CP 200\nJP NC,FPOBJD\nCP ' + TILE.wall + '\nJP Z,FPOBJD\n' +
    'CP ' + TILE.star + '\nJP Z,FPOBJDRAW\n' +
    (oPick
      ? 'CP ' + TILE.box + '\nJP Z,FPOBJDRAW\nCP ' + TILE.heart +
        '\nJP Z,FPOBJDRAW\nCP ' + TILE.gem + '\nJP Z,FPOBJDRAW\n'
      : '') +
    'JP FPOBJL\n' +
    'FPOBJDRAW: LD A,(LCNT)\nCP 3\nJP NC,FPOBJD2\nLD A,3\n' +
    'FPOBJD2: LD (SDIST),A\nLD A,(TMP3)\nLD (STILE),A\n' +
    'LD A,' + attr(0, 6) + '\nLD (SATTR),A\nCALL FPSPRITE\nFPOBJD:\n' +
    /* idegenek */
    (oAlien
      ? setV('BESTD', 7) + setV('IDX', 0) +
        'FPALL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+288\nADD HL,DE\n' +
        'LD A,(HL)\nOR A\nJP Z,FPALN\nLD (TMP4),A\n' +
        'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
        'LD A,(HL)\nLD (AX2),A\n' +
        'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\nADD HL,DE\n' +
        'LD A,(HL)\nLD (AY2),A\nCALL FPREL\n' +
        'LD A,(FWD)\nCP 1\nJP C,FPALN\nCP 7\nJP NC,FPALN\n' +
        'LD A,(LAT)\nOR A\nJP NZ,FPALN\nCALL FPLOS\n' +
        'LD A,(LOSF)\nOR A\nJP Z,FPALN\n' +
        'LD A,(FWD)\nLD B,A\nLD A,(BESTD)\nCP B\nJP C,FPALN\nJP Z,FPALN\n' +
        'LD A,(FWD)\nLD (BESTD),A\nLD A,(TMP4)\nLD (BESTHP),A\n' +
        'FPALN: ' + incV('IDX') + 'LD A,(IDX)\nCP ' + aliens.length +
        '\nJP NZ,FPALL\n' +
        'LD A,(BESTD)\nCP 7\nJP NC,FPALD\nLD (SDIST),A\n' +
        setV('STILE', TILE.alien) +
        'LD A,(BESTHP)\nCP 2\nJP C,FPALRED\n' +
        'LD A,' + attr(0, 4) + '\nJP FPALATTR\n' +
        'FPALRED: LD A,' + attr(0, 2) + '\n' +
        'FPALATTR: LD (SATTR),A\nCALL FPSPRITE\nFPALD:\n'
      : '') +
    /* ellenfél (split) */
    (oSplit
      ? 'LD A,(VOON)\nOR A\nJP Z,FPOPD\n' +
        'LD A,(VOX)\nLD (AX2),A\nLD A,(VOY)\nLD (AY2),A\nCALL FPREL\n' +
        'LD A,(FWD)\nCP 1\nJP C,FPOPD\nCP 7\nJP NC,FPOPD\n' +
        'LD A,(LAT)\nOR A\nJP NZ,FPOPD\nCALL FPLOS\n' +
        'LD A,(LOSF)\nOR A\nJP Z,FPOPD\n' +
        'LD A,(FWD)\nLD (SDIST),A\n' + setV('STILE', TILE.hero) +
        'LD A,(VTINT)\nOR A\nJP NZ,FPOPC1\n' +
        'LD A,' + attr(0, 3) + '\nJP FPOPC2\n' +
        'FPOPC1: LD A,' + attr(0, 6) + '\n' +
        'FPOPC2: LD (SATTR),A\nCALL FPSPRITE\nFPOPD:\n'
      : '');
  /* relatív helyzet: AX2,AY2 cél, VX,VY,VDIR néző -> FWD,LAT */
  var relAsm = [
    'FPREL: LD A,(AX2)', 'LD B,A', 'LD A,(VX)', 'SUB B', 'LD (RDX),A',
    'LD A,(AY2)', 'LD B,A', 'LD A,(VY)', 'SUB B', 'LD (RDY),A',
    /* RDX = VX-AX2, RDY = VY-AY2 (előjeles) */
    'LD A,(VDIR)', 'OR A', 'JP Z,FPRELN', 'CP 1', 'JP Z,FPRELE',
    'CP 2', 'JP Z,FPRELS',
    /* nyugat: fwd=VX-AX, lat=VY-AY */
    'LD A,(RDX)', 'LD (FWD),A', 'LD A,(RDY)', 'LD (LAT),A', 'RET',
    'FPRELN: LD A,(RDY)', 'LD (FWD),A',
    'LD A,(RDX)', 'XOR 255', 'INC A', 'LD (LAT),A', 'RET',
    'FPRELE: LD A,(RDX)', 'XOR 255', 'INC A', 'LD (FWD),A',
    'LD A,(RDY)', 'XOR 255', 'INC A', 'LD (LAT),A', 'RET',
    'FPRELS: LD A,(RDY)', 'XOR 255', 'INC A', 'LD (FWD),A',
    'LD A,(RDX)', 'LD (LAT),A', 'RET',
    /* LOS: fal van-e a néző és a FWD távolságú cél között */
    'FPLOS: ' + setV('LOSF', 1).trim(),
    'LD A,(VX)', 'LD (LX),A', 'LD A,(VY)', 'LD (LY),A',
    setV('LCNT', 1).trim(),
    'FPLOSL: LD A,(LCNT)', 'LD B,A', 'LD A,(FWD)', 'CP B',
    'JP Z,FPLOSD', 'JP C,FPLOSD',
    'LD A,(VDIR)', 'ADD A,A', 'LD E,A', 'LD D,0', 'LD HL,FPSVEC',
    'ADD HL,DE', 'LD A,(HL)', 'LD B,A', 'LD A,(LX)', 'ADD A,B',
    'LD (LX),A', 'INC HL', 'LD A,(HL)', 'LD B,A', 'LD A,(LY)',
    'ADD A,B', 'LD (LY),A',
    'LD A,(LY)', 'LD B,A', 'LD A,(LX)', 'LD C,A', 'CALL MAPGET',
    'CP 200', 'JP NC,FPLOSB', 'CP ' + TILE.wall, 'JP Z,FPLOSB',
    incV('LCNT').trim(), 'JP FPLOSL',
    'FPLOSB: ' + setV('LOSF', 0).trim(),
    'FPLOSD: RET'
  ].join('\n') + '\n';
  /* nézet egy félképernyőre */
  var viewAsm =
    'FPSVIEW: LD A,(VCOLS)\nADD A,A\nLD (VWID),A\n' +
    'LD A,8\nLD (RECTH),A\nLD B,2\nLD A,(VOFF)\nLD C,A\nLD D,' +
    attr(sky, sky) + '\nLD A,(VWID)\nLD E,A\nCALL FILLATTR\n' +
    'LD A,8\nLD (RECTH),A\nLD B,10\nLD A,(VOFF)\nLD C,A\nLD D,' +
    attr(gnd, gnd) + '\nLD A,(VWID)\nLD E,A\nCALL FILLATTR\n' +
    (oBg
      ? (oSplit ? [[3, 2], [4, 9], [3, 13]] : [[3, 2], [4, 9],
          [3, 17], [4, 25], [5, 13]]).map(function (st) {
          return 'LD B,' + st[0] + '\nLD A,(VOFF)\nADD A,' + st[1] +
            '\nLD C,A\nLD D,' + attr(sky, 7) + '\nLD A,' +
            TILE.star + '\nCALL CELLX\n';
        }).join('')
      : '') +
    setV('COLI', 0) + setV('RAYI', 0) +
    'FPSCOL: LD A,(VDIR)\nADD A,A\nADD A,A\nADD A,A\nADD A,A\n' +
    'LD B,A\nLD A,(RAYI)\nADD A,B\nADD A,A\nADD A,A\nLD E,A\nLD D,0\n' +
    'LD HL,FPSSTEPS\nADD HL,DE\n' +
    'LD A,(HL)\nLD (STEPX),A\nINC HL\nLD A,(HL)\nLD (STEPX+1),A\n' +
    'INC HL\nLD A,(HL)\nLD (STEPY),A\nINC HL\nLD A,(HL)\nLD (STEPY+1),A\n' +
    'LD A,128\nLD (RAYX),A\nLD A,(VX)\nLD (RAYX+1),A\n' +
    'LD A,128\nLD (RAYY),A\nLD A,(VY)\nLD (RAYY+1),A\n' +
    setV('DIST', 13) + setV('EXITF', 0) + setV('WALLT', 0) +
    setV('SSTEP', 1) +
    'FPSRAY: LD HL,(RAYX)\nLD DE,(STEPX)\nADD HL,DE\nLD (RAYX),HL\n' +
    'LD HL,(RAYY)\nLD DE,(STEPY)\nADD HL,DE\nLD (RAYY),HL\n' +
    'LD A,(RAYX+1)\nLD (RCELLX),A\nCP 16\nJP NC,FPSHITW\n' +
    'LD A,(RAYY+1)\nLD (RCELLY),A\nCP 12\nJP NC,FPSHITW\n' +
    'LD A,(RCELLY)\nLD B,A\nLD A,(RCELLX)\nLD C,A\nCALL MAPGET\n' +
    'LD (TMP3),A\nCP 200\nJP NC,FPSHITV\n' +
    'CP ' + TILE.wall + '\nJP Z,FPSHITW\n' +
    'CP ' + TILE.exit + '\nJP Z,FPSHITE\n' +
    incV('SSTEP') + 'LD A,(SSTEP)\nCP 13\nJP NZ,FPSRAY\nJP FPSDRAW\n' +
    'FPSHITV: LD A,(TMP3)\nSUB 200\nLD (WALLT),A\n' +
    'FPSHITW: LD A,(SSTEP)\nLD (DIST),A\nJP FPSDRAW\n' +
    'FPSHITE: LD A,(SSTEP)\nLD (DIST),A\n' + setV('EXITF', 1) +
    'FPSDRAW: LD A,(DIST)\nDEC A\nLD E,A\nLD D,0\nLD HL,FPSH\nADD HL,DE\n' +
    'LD A,(HL)\nLD (WHT),A\nLD (RECTH),A\n' +
    'LD A,(DIST)\nDEC A\nLD E,A\nLD D,0\nLD HL,FPSTOP\nADD HL,DE\n' +
    'LD A,(HL)\nLD (WTOP),A\n' +
    /* oszlop színe */
    (oWall
      ? 'LD A,(WALLT)\nLD E,A\nLD D,0\nLD HL,WALLCOL\nADD HL,DE\n' +
        'LD A,(HL)\nLD (TMP2),A\nLD A,(DIST)\nCP 6\nJP C,FPWCOLR\n' +
        'LD A,(WALLT)\nLD E,A\nLD D,0\nLD HL,WALLCOLD\nADD HL,DE\n' +
        'LD A,(HL)\nLD (TMP2),A\nFPWCOLR:\n'
      : 'LD A,' + attr(7, 7, 0) + '\nLD (TMP2),A\n' +
        'LD A,(DIST)\nCP 6\nJP NC,FPSCOLR\n' +
        'LD A,' + attr(wall, wall) + '\nLD (TMP2),A\n' +
        'LD A,(DIST)\nCP 3\nJP NC,FPSCOLR\n' +
        'LD A,' + attr(2, 2) + '\nLD (TMP2),A\nFPSCOLR:\n') +
    'LD A,(EXITF)\nOR A\nJP Z,FPSFILL\n' +
    'LD A,' + attr(4, 4) + '\nLD (TMP2),A\n' +
    'FPSFILL:\n' +
    (oWall
      ? /* textúrás oszlop csempékből */
        'LD A,(WTOP)\nLD (WROW),A\n' +
        'FPWTEX: LD A,(COLI)\nADD A,A\nLD C,A\nLD A,(VOFF)\nADD A,C\n' +
        'LD C,A\nLD A,(WROW)\nLD B,A\nLD A,(TMP2)\nLD D,A\n' +
        'LD A,(EXITF)\nOR A\nJP NZ,FPWTEXD\n' +
        'LD A,(WALLT)\nLD E,A\nLD D,0\nLD HL,WALLTILE\nADD HL,DE\n' +
        'LD A,(HL)\nJP FPWTEX2\nFPWTEXD: LD A,' + TILE.door + '\n' +
        'FPWTEX2: LD (TMP4),A\nLD A,(TMP2)\nLD D,A\nLD A,(TMP4)\n' +
        'CALL CELLX\n' +
        'LD A,(COLI)\nADD A,A\nINC A\nLD C,A\nLD A,(VOFF)\nADD A,C\n' +
        'LD C,A\nLD A,(WROW)\nLD B,A\nLD A,(TMP2)\nLD D,A\n' +
        'LD A,(TMP4)\nCALL CELLX\n' +
        incV('WROW') + 'LD A,(WTOP)\nLD B,A\nLD A,(WHT)\nADD A,B\n' +
        'LD B,A\nLD A,(WROW)\nCP B\nJP NZ,FPWTEX\n'
      : 'LD A,(WTOP)\nLD B,A\nLD A,(COLI)\nADD A,A\nLD C,A\n' +
        'LD A,(VOFF)\nADD A,C\nLD C,A\nLD A,(TMP2)\nLD D,A\nLD E,2\n' +
        'CALL FILLATTR\n') +
    'LD A,(RAYI)\nLD B,A\nLD A,(VSTEP)\nADD A,B\nLD (RAYI),A\n' +
    incV('COLI') + 'LD A,(COLI)\nLD B,A\nLD A,(VCOLS)\nCP B\n' +
    'JP NZ,FPSCOL\n' +
    viewObjectsAsm + handAsm + 'RET\n';
  /* HUD2: fegyver/lőszer/cél + üzenet */
  function weapHud(x, weap, ammo, col) {
    if (!oWeap) return '';
    return prS('FPSWEPSTR', 1, col, titleAttr) +
      'LD A,(' + weap + ')\nADD A,A\nLD E,A\nLD D,0\nLD HL,FPSWEPN\n' +
      'ADD HL,DE\nLD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\nLD B,1\n' +
      'LD C,' + (col + 5) + '\nLD D,' + titleAttr + '\nCALL PRINT\n';
  }
  var hud2Asm = 'FPSHUD2:\n' +
    (oWeap
      ? weapHud(0, 'WEAP', null, 0) +
        'LD A,(WEAP)\nLD E,A\nLD D,0\nLD HL,AMMO1\nADD HL,DE\n' +
        'LD A,(HL)\nLD (TMP4),A\n' + prNum('TMP4', 1, 13, titleAttr)
      : oAlien
        ? prS('FPSALSTR', 1, 0, titleAttr) +
          prNum('ALLEFT', 1, 7, titleAttr)
        : oPick
          ? prS('FPSTGSTR', 1, 0, titleAttr) +
            prNum('COLL', 1, 6, titleAttr)
          : '') +
    (oSplit
      ? prS('FPSP2STR', 1, 16, attr(p.paper, 3)) +
        prNum('QHP', 1, 23, attr(p.paper, 3)) +
        (versus ? prNum('QKILL', 1, 28, attr(p.paper, 3))
          : prNum('QSCORE', 1, 28, attr(p.paper, 3)))
      : '') +
    (versus && !oWeap ? prS('FPSKILLSTR', 1, 0, titleAttr) +
      prNum('KILLS', 1, 8, titleAttr) : '') +
    'LD HL,(MSGP)\nLD B,18\nLD C,1\nLD D,' + titleAttr +
    '\nCALL PRINT\nRET\n';
  /* mindkét nézet + HUD */
  var drawAllAsm =
    'FPSDRAWALL: LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    setV('VX', 0) + 'LD A,(PX)\nLD (VX),A\nLD A,(PY)\nLD (VY),A\n' +
    'LD A,(DIR)\nLD (VDIR),A\n' + setV('VOFF', 0) +
    setV('VCOLS', oSplit ? 8 : 16) + setV('VSTEP', oSplit ? 2 : 1) +
    'LD A,(WEAP)\nLD (VWEP),A\nLD A,(MUZ1)\nLD (VMUZ),A\n' +
    setV('VTINT', 0) +
    (oSplit ? setV('VOON', 1) + 'LD A,(QX)\nLD (VOX),A\n' +
      'LD A,(QY)\nLD (VOY),A\n' : setV('VOON', 0)) +
    'CALL FPSVIEW\n' +
    (oSplit
      ? 'LD A,(QX)\nLD (VX),A\nLD A,(QY)\nLD (VY),A\n' +
        'LD A,(QDIR)\nLD (VDIR),A\n' + setV('VOFF', 16) +
        'LD A,(QWEAP)\nLD (VWEP),A\nLD A,(MUZ2)\nLD (VMUZ),A\n' +
        setV('VTINT', 1) + setV('VOON', 1) +
        'LD A,(PX)\nLD (VOX),A\nLD A,(PY)\nLD (VOY),A\n' +
        'CALL FPSVIEW\n'
      : '') +
    'CALL HUD\nCALL FPSHUD2\n' +
    (oSplit
      ? prS('FPSP1HELP', 19, 0, inkAttr) +
        prS('FPSP2HELP', 19, 16, attr(p.paper, 3)) +
        prS('FPSMODE', 20, 2, titleAttr)
      : 'LD A,(DIR)\nADD A,A\nLD E,A\nLD D,0\nLD HL,FPSDIRTAB\n' +
        'ADD HL,DE\nLD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
        'LD B,19\nLD C,2\nLD D,' + titleAttr + '\nCALL PRINT\n' +
        prS('FPSHELP', 20, 2, inkAttr)) +
    'RET\n';
  /* játékos bevitel (generált, játékosonként) */
  function playerAsm(cfg) {
    var L = cfg.pre;
    var scoreAdd = function (n) {
      return cfg.score === 'SCORE' ? addScore(n)
        : 'LD A,(' + cfg.score + ')\nADD A,' + n + '\nLD (' +
          cfg.score + '),A\n';
    };
    var s = L + 'INPUT:\n' +
      keyBit(cfg.edge, cfg.kLeft, L + 'LEFT') +
      keyBit(cfg.edge, cfg.kRight, L + 'RIGHT') +
      keyBit(cfg.edge, cfg.kFwd, L + 'FWD') +
      keyBit(cfg.edge, cfg.kBack, L + 'BACK') +
      keyBit(cfg.edge, cfg.kFire, L + 'FIRE') +
      (oWeap && cfg.cycle
        ? keyBit(cfg.cycle[0], cfg.cycle[1], L + 'CYCLE') : '') +
      (oWeap && cfg.select
        ? keyBit('E2', 1, L + 'SEL0') + keyBit('E2', 2, L + 'SEL1') +
          keyBit('E2', 4, L + 'SEL2') : '') +
      'RET\n' +
      L + 'LEFT: LD A,(' + cfg.dir + ')\nADD A,3\nAND 3\nLD (' +
      cfg.dir + '),A\n' + setV('ACTF', 1) + beepS(60, 10) + 'RET\n' +
      L + 'RIGHT: LD A,(' + cfg.dir + ')\nINC A\nAND 3\nLD (' +
      cfg.dir + '),A\n' + setV('ACTF', 1) + beepS(60, 10) + 'RET\n' +
      (oWeap && cfg.cycle
        ? L + 'CYCLE: LD A,(' + cfg.weap + ')\nINC A\nCP 3\n' +
          'JP NZ,' + L + 'CY2\nLD A,0\n' + L + 'CY2: LD (' +
          cfg.weap + '),A\n' + setV('ACTF', 1) + beepS(45, 15) +
          msgAsm('FPSMSGWEP') + 'RET\n' : '') +
      (oWeap && cfg.select
        ? [0, 1, 2].map(function (i) {
            return L + 'SEL' + i + ': ' + setV(cfg.weap, i) +
              setV('ACTF', 1) + beepS(45, 15) + msgAsm('FPSMSGWEP') +
              'RET\n';
          }).join('') : '') +
      L + 'FWD: ' + setV('MV', 1) + 'JP ' + L + 'MOVE\n' +
      L + 'BACK: ' + setV('MV', 255) +
      L + 'MOVE: LD A,(' + cfg.dir + ')\nADD A,A\nLD E,A\nLD D,0\n' +
      'LD HL,FPSVEC\nADD HL,DE\nLD A,(HL)\nLD (TMP1),A\nINC HL\n' +
      'LD A,(HL)\nLD (TMP2),A\nLD A,(MV)\nCP 1\nJP Z,' + L + 'MVOK\n' +
      'LD A,(TMP1)\nXOR 255\nINC A\nLD (TMP1),A\n' +
      'LD A,(TMP2)\nXOR 255\nINC A\nLD (TMP2),A\n' +
      L + 'MVOK: LD A,(' + cfg.x + ')\nLD B,A\nLD A,(TMP1)\nADD A,B\n' +
      'LD (NX),A\nLD A,(' + cfg.y + ')\nLD B,A\nLD A,(TMP2)\nADD A,B\n' +
      'LD (NY),A\nLD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\n' +
      'LD (TMP3),A\nCP 200\nJP NC,' + L + 'BLOCK\n' +
      'CP ' + TILE.wall + '\nJP NZ,' + L + 'ALCHK\n' +
      L + 'BLOCK: ' + beepS(140, 25) + 'RET\n' +
      L + 'ALCHK:\n' +
      (oAlien
        ? setV('IDX', 0) +
          L + 'ALCL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+288\n' +
          'ADD HL,DE\nLD A,(HL)\nOR A\nJP Z,' + L + 'ALCN\n' +
          'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
          'LD A,(HL)\nLD B,A\nLD A,(NX)\nCP B\nJP NZ,' + L + 'ALCN\n' +
          'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\nADD HL,DE\n' +
          'LD A,(HL)\nLD B,A\nLD A,(NY)\nCP B\nJP Z,' + L + 'BLOCK\n' +
          L + 'ALCN: ' + incV('IDX') + 'LD A,(IDX)\nCP ' +
          aliens.length + '\nJP NZ,' + L + 'ALCL\n'
        : '') +
      (oSplit
        ? 'LD A,(NX)\nLD B,A\nLD A,(' + cfg.oppX + ')\nCP B\n' +
          'JP NZ,' + L + 'GO\nLD A,(NY)\nLD B,A\nLD A,(' + cfg.oppY +
          ')\nCP B\nJP Z,' + L + 'BLOCK\n'
        : '') +
      L + 'GO: LD A,(NX)\nLD (' + cfg.x + '),A\nLD A,(NY)\nLD (' +
      cfg.y + '),A\n' + setV('ACTF', 1) +
      'LD A,(TMP3)\nCP ' + TILE.star + '\nJP NZ,' + L + 'PICK\n' +
      'LD A,(' + cfg.y + ')\nLD B,A\nLD A,(' + cfg.x + ')\nLD C,A\n' +
      'LD A,' + TILE.blank + '\nCALL MAPSET\n' + incV('STARGOT') +
      scoreAdd(10) + beepS(28, 25) + msgAsm('FPSMSGSTAR') +
      'JP ' + L + 'EXIT\n' +
      L + 'PICK:\n' +
      (oPick
        ? 'LD A,(TMP3)\nCP ' + TILE.box + '\nJP Z,' + L + 'PAMMO\n' +
          'CP ' + TILE.heart + '\nJP Z,' + L + 'PHEAL\n' +
          'CP ' + TILE.gem + '\nJP Z,' + L + 'PGEM\n' +
          'JP ' + L + 'EXIT\n' +
          L + 'PAMMO: LD HL,' + cfg.ammo + '\nLD B,3\n' +
          L + 'PAMMOL: LD A,(HL)\nADD A,6\nCP 31\nJP C,' + L +
          'PAMMO2\nLD A,30\n' + L + 'PAMMO2: LD (HL),A\nINC HL\n' +
          'DJNZ ' + L + 'PAMMOL\n' + scoreAdd(5) +
          msgAsm('FPSMSGAMMO') + 'JP ' + L + 'PCLEAR\n' +
          L + 'PHEAL: LD A,(' + cfg.hp + ')\nADD A,2\nCP 8\nJP C,' +
          L + 'PHEAL2\nLD A,7\n' + L + 'PHEAL2: LD (' + cfg.hp +
          '),A\n' + msgAsm('FPSMSGHEAL') + 'JP ' + L + 'PCLEAR\n' +
          L + 'PGEM: ' + scoreAdd(25) + msgAsm('FPSMSGGEM') +
          L + 'PCLEAR: LD A,(' + cfg.y + ')\nLD B,A\nLD A,(' + cfg.x +
          ')\nLD C,A\nLD A,' + TILE.blank + '\nCALL MAPSET\n' +
          incV('COLL') + beepS(24, 35) + 'JP ' + L + 'EXIT\n'
        : '') +
      L + 'EXIT: LD A,(TMP3)\nCP ' + TILE.exit + '\nJP NZ,' + L +
      'STEP\n' +
      (versus
        ? incV(cfg.kills) + scoreAdd(50) + beepS(30, 50) +
          msgAsm('FPSMSGEXIT') +
          setV(cfg.x, cfg.start[0]) + setV(cfg.y, cfg.start[1]) +
          setV(cfg.dir, cfg.start[2]) +
          'LD A,(' + cfg.kills + ')\nCP 3\nJP NC,FPSMATCHEND' +
          cfg.winner + '\nRET\n'
        : coop
          ? 'LD A,(ALLEFT)\nOR A\nJP Z,WIN\n' +
            msgAsm('FPSMSGNO') + beepS(140, 30) + 'RET\n'
          : oGoal
            ? (oAlien ? 'LD A,(ALLEFT)\nOR A\nJP NZ,' + L + 'NO\n' : '') +
              (oPick ? 'LD A,(COLL)\nCP 3\nJP C,' + L + 'NO\n' : '') +
              (!oAlien && !oPick
                ? 'LD A,(STARGOT)\nCP 4\nJP C,' + L + 'NO\n' : '') +
              'LD A,(TIME)\nCALL ADDSCORE\nJP WIN\n' +
              L + 'NO: ' + msgAsm('FPSMSGNO') + beepS(140, 30) +
              'RET\n'
            : 'LD A,(TIME)\nCALL ADDSCORE\nJP WIN\n') +
      L + 'STEP: ' + beepS(80, 6) + 'RET\n' +
      /* tűz: hitscan előre */
      L + 'FIRE: ' + setV('ACTF', 1) +
      (oWeap
        ? 'LD A,(' + cfg.weap + ')\nLD E,A\nLD D,0\nLD HL,' +
          cfg.ammo + '\nADD HL,DE\nLD A,(HL)\nOR A\nJP NZ,' + L +
          'FAMMO\n' + beepS(160, 20) + msgAsm('FPSMSGNOAMMO') +
          'RET\n' + L + 'FAMMO: DEC A\nLD (HL),A\n' +
          'LD A,(' + cfg.weap + ')\nLD E,A\nLD D,0\nLD HL,FPSDmg\n' +
          'ADD HL,DE\nLD A,(HL)\nLD (FDmg),A\n' +
          'LD A,(' + cfg.weap + ')\nLD E,A\nLD D,0\nLD HL,FPSRNG\n' +
          'ADD HL,DE\nLD A,(HL)\nLD (FRNG),A\n'
        : setV('FDmg', 1) + setV('FRNG', 8)) +
      setV(cfg.muz, 1) + 'CALL FPSDRAWALL\n' + beepS(18, 25) +
      setV(cfg.muz, 0) +
      'LD A,(' + cfg.x + ')\nLD (LX),A\nLD A,(' + cfg.y +
      ')\nLD (LY),A\n' + setV('LCNT', 0) +
      L + 'FL: ' + incV('LCNT') + 'LD A,(LCNT)\nLD B,A\n' +
      'LD A,(FRNG)\nCP B\nJP C,' + L + 'FDONE\n' +
      'LD A,(' + cfg.dir + ')\nADD A,A\nLD E,A\nLD D,0\n' +
      'LD HL,FPSVEC\nADD HL,DE\nLD A,(HL)\nLD B,A\nLD A,(LX)\n' +
      'ADD A,B\nLD (LX),A\nINC HL\nLD A,(HL)\nLD B,A\nLD A,(LY)\n' +
      'ADD A,B\nLD (LY),A\nLD A,(LY)\nLD B,A\nLD A,(LX)\nLD C,A\n' +
      'CALL MAPGET\nLD (TMP3),A\nCP 200\nJP NC,' + L + 'FWALL\n' +
      'CP ' + TILE.wall + '\nJP Z,' + L + 'FWALL\n' +
      (versus
        ? 'LD A,(LX)\nLD B,A\nLD A,(' + cfg.oppX + ')\nCP B\n' +
          'JP NZ,' + L + 'FAL\nLD A,(LY)\nLD B,A\nLD A,(' +
          cfg.oppY + ')\nCP B\nJP NZ,' + L + 'FAL\n' +
          'LD A,(' + cfg.oppHp + ')\nLD B,A\nLD A,(FDmg)\nLD C,A\n' +
          'LD A,B\nSUB C\nLD (' + cfg.oppHp + '),A\n' +
          scoreAdd(15) + beepS(25, 40) + msgAsm('FPSMSGHIT') +
          'LD A,(' + cfg.oppHp + ')\nOR A\nJP Z,' + L + 'FKILL\n' +
          'CP 128\nJP NC,' + L + 'FKILL\nRET\n' +
          L + 'FKILL: ' + incV(cfg.kills) + scoreAdd(50) +
          setV(cfg.oppHp, 5) + setV(cfg.oppX, cfg.oppStart[0]) +
          setV(cfg.oppY, cfg.oppStart[1]) +
          setV(cfg.oppDir, cfg.oppStart[2]) +
          msgAsm('FPSMSGKILL') + beepS(30, 60) +
          'LD A,(' + cfg.kills + ')\nCP 3\nJP NC,FPSMATCHEND' +
          cfg.winner + '\nRET\n'
        : '') +
      L + 'FAL:\n' +
      (oAlien
        ? setV('IDX', 0) +
          L + 'FALL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+288\n' +
          'ADD HL,DE\nLD A,(HL)\nOR A\nJP Z,' + L + 'FALN\n' +
          'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
          'LD A,(HL)\nLD B,A\nLD A,(LX)\nCP B\nJP NZ,' + L + 'FALN\n' +
          'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\nADD HL,DE\n' +
          'LD A,(HL)\nLD B,A\nLD A,(LY)\nCP B\nJP NZ,' + L + 'FALN\n' +
          'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+288\nADD HL,DE\n' +
          'LD A,(HL)\nLD B,A\nLD A,(FDmg)\nLD C,A\nLD A,B\nSUB C\n' +
          'LD (HL),A\nOR A\nJP Z,' + L + 'FDEAD\nCP 128\nJP NC,' +
          L + 'FDEAD\n' + scoreAdd(10) + beepS(25, 35) +
          msgAsm('FPSMSGHIT') + 'RET\n' +
          L + 'FDEAD: LD A,0\nLD (HL),A\n' + decV('ALLEFT') +
          scoreAdd(30) + beepS(20, 60) + msgAsm('FPSMSGKILL') +
          (coop ? 'LD A,(ALLEFT)\nOR A\nJP Z,WIN\n' : '') + 'RET\n' +
          L + 'FALN: ' + incV('IDX') + 'LD A,(IDX)\nCP ' +
          aliens.length + '\nJP NZ,' + L + 'FALL\n'
        : '') +
      'LD A,(TMP3)\nCP ' + TILE.star + '\nJP NZ,' + L + 'FL\n' +
      'LD A,(LY)\nLD B,A\nLD A,(LX)\nLD C,A\nLD A,' + TILE.blank +
      '\nCALL MAPSET\n' + incV('STARGOT') + scoreAdd(10) +
      beepS(28, 25) + msgAsm('FPSMSGSTAR') + 'RET\n' +
      L + 'FWALL: ' + msgAsm('FPSMSGWALL') + beepS(90, 15) + 'RET\n' +
      L + 'FDONE: ' + msgAsm('FPSMSGMISS') + 'RET\n';
    return s;
  }
  var p1Asm = playerAsm({
    pre: 'FP1', x: 'PX', y: 'PY', dir: 'DIR', hp: 'LIVES',
    weap: 'WEAP', ammo: 'AMMO1', muz: 'MUZ1', score: 'SCORE',
    kills: 'KILLS', start: [1, 1, 1], winner: '1',
    oppX: 'QX', oppY: 'QY', oppDir: 'QDIR', oppHp: 'QHP',
    oppStart: [12, 7, 3], edge: 'E1', kLeft: 1, kRight: 2,
    kFwd: 4, kBack: 8, kFire: 16, cycle: ['E2', 32], select: true
  });
  var p2Asm = oSplit ? playerAsm({
    pre: 'FP2', x: 'QX', y: 'QY', dir: 'QDIR', hp: 'QHP',
    weap: 'QWEAP', ammo: 'QAMMO1', muz: 'MUZ2', score: 'QSCORE',
    kills: 'QKILL', start: [12, 7, 3], winner: '2',
    oppX: 'PX', oppY: 'PY', oppDir: 'DIR', oppHp: 'LIVES',
    oppStart: [1, 1, 1], edge: 'E3', kLeft: 1, kRight: 2,
    kFwd: 4, kBack: 8, kFire: 16, cycle: ['E3', 32], select: false
  }) : '';
  /* idegenek mozgása + lövése */
  var alienAsm = oAlien
    ? 'FPALMOVE: ' + setV('IDX', 0) +
      'FPAML: LD A,(IDX)\nLD (AIDX),A\nLD E,A\nLD D,0\n' +
      'LD HL,BUF+288\nADD HL,DE\nLD A,(HL)\nOR A\nJP Z,FPAMN\n' +
      'LD A,(AIDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
      'LD A,(HL)\nLD (AX2),A\nLD A,(AIDX)\nLD E,A\nLD D,0\n' +
      'LD HL,BUF+272\nADD HL,DE\nLD A,(HL)\nLD (AY2),A\n' +
      /* cél: legközelebbi játékos */
      absTo('PX', 'AX2', 'TMP1', 'FPABS1') +
      absTo('PY', 'AY2', 'TMP2', 'FPABS2') +
      'LD A,(TMP1)\nLD B,A\nLD A,(TMP2)\nADD A,B\nLD (MD1),A\n' +
      'LD A,(PX)\nLD (ATX),A\nLD A,(PY)\nLD (ATY),A\n' +
      (oSplit
        ? absTo('QX', 'AX2', 'TMP1', 'FPABS3') +
          absTo('QY', 'AY2', 'TMP2', 'FPABS4') +
          'LD A,(TMP1)\nLD B,A\nLD A,(TMP2)\nADD A,B\nLD B,A\n' +
          'LD A,(MD1)\nCP B\nJP C,FPAMGO\nJP Z,FPAMGO\n' +
          'LD A,(QX)\nLD (ATX),A\nLD A,(QY)\nLD (ATY),A\n'
        : '') +
      'FPAMGO: LD A,(AX2)\nLD (ANX),A\nLD A,(AY2)\nLD (ANY),A\n' +
      'LD A,(ATX)\nLD B,A\nLD A,(AX2)\nCP B\nJP Z,FPAMY\n' +
      'JP C,FPAMXR\n' + decV('ANX') + 'JP FPAMTRY\n' +
      'FPAMXR: ' + incV('ANX') + 'JP FPAMTRY\n' +
      'FPAMY: LD A,(ATY)\nLD B,A\nLD A,(AY2)\nCP B\nJP Z,FPAMN\n' +
      'JP C,FPAMYD\n' + decV('ANY') + 'JP FPAMTRY\n' +
      'FPAMYD: ' + incV('ANY') +
      'FPAMTRY: CALL FPALCELL\nLD A,(AOPEN)\nOR A\nJP NZ,FPAMSET\n' +
      /* vízszintes nem ment: függőleges próba */
      'LD A,(AX2)\nLD (ANX),A\nLD A,(AY2)\nLD (ANY),A\n' +
      'LD A,(ATY)\nLD B,A\nLD A,(AY2)\nCP B\nJP Z,FPAMN\n' +
      'JP C,FPAMYD2\n' + decV('ANY') + 'JP FPAMTRY2\n' +
      'FPAMYD2: ' + incV('ANY') +
      'FPAMTRY2: CALL FPALCELL\nLD A,(AOPEN)\nOR A\nJP Z,FPAMN\n' +
      'FPAMSET: LD A,(AIDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\n' +
      'ADD HL,DE\nLD A,(ANX)\nLD (HL),A\nLD A,(AIDX)\nLD E,A\n' +
      'LD D,0\nLD HL,BUF+272\nADD HL,DE\nLD A,(ANY)\nLD (HL),A\n' +
      'FPAMN: LD A,(AIDX)\nINC A\nLD (IDX),A\nCP ' + aliens.length +
      '\nJP NZ,FPAML\nRET\n' +
      /* ANX,ANY szabad-e idegennek */
      'FPALCELL: ' + setV('AOPEN', 0) +
      'LD A,(ANY)\nLD B,A\nLD A,(ANX)\nLD C,A\nCALL MAPGET\n' +
      'CP ' + TILE.blank + '\nRET NZ\n' +
      'LD A,(ANX)\nLD B,A\nLD A,(PX)\nCP B\nJP NZ,FPAC2\n' +
      'LD A,(ANY)\nLD B,A\nLD A,(PY)\nCP B\nRET Z\n' +
      'FPAC2:\n' +
      (oSplit
        ? 'LD A,(ANX)\nLD B,A\nLD A,(QX)\nCP B\nJP NZ,FPAC3\n' +
          'LD A,(ANY)\nLD B,A\nLD A,(QY)\nCP B\nRET Z\nFPAC3:\n'
        : '') +
      setV('JDX', 0) +
      'FPACL: LD A,(JDX)\nLD B,A\nLD A,(AIDX)\nCP B\nJP Z,FPACN\n' +
      'LD A,(JDX)\nLD E,A\nLD D,0\nLD HL,BUF+288\nADD HL,DE\n' +
      'LD A,(HL)\nOR A\nJP Z,FPACN\n' +
      'LD A,(JDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
      'LD A,(HL)\nLD B,A\nLD A,(ANX)\nCP B\nJP NZ,FPACN\n' +
      'LD A,(JDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\nADD HL,DE\n' +
      'LD A,(HL)\nLD B,A\nLD A,(ANY)\nCP B\nRET Z\n' +
      'FPACN: ' + incV('JDX') + 'LD A,(JDX)\nCP ' + aliens.length +
      '\nJP NZ,FPACL\n' + setV('AOPEN', 1) + 'RET\n' +
      /* idegen lövés játékosokra */
      'FPALSHOT: ' + setV('IDX', 0) +
      'FPASL: LD A,(IDX)\nLD (AIDX),A\nLD E,A\nLD D,0\n' +
      'LD HL,BUF+288\nADD HL,DE\nLD A,(HL)\nOR A\nJP Z,FPASN\n' +
      'LD A,(AIDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
      'LD A,(HL)\nLD (AX2),A\nLD A,(AIDX)\nLD E,A\nLD D,0\n' +
      'LD HL,BUF+272\nADD HL,DE\nLD A,(HL)\nLD (AY2),A\n' +
      alienShotAt('PX', 'PY', 'LIVES', 'FPAS1', [1, 1, 1], 'DIR',
        versus ? 'QKILL' : null, versus ? '2' : null) +
      (oSplit
        ? alienShotAt('QX', 'QY', 'QHP', 'FPAS2', [12, 7, 3], 'QDIR',
            versus ? 'KILLS' : null, versus ? '1' : null)
        : '') +
      'FPASN: LD A,(AIDX)\nINC A\nLD (IDX),A\nCP ' + aliens.length +
      '\nJP NZ,FPASL\nRET\n'
    : '';
  function alienShotAt(tx, ty, hp, L, start, dirVar, killVar, winner) {
    return 'LD A,(' + tx + ')\nLD (ATX),A\nLD A,(' + ty +
      ')\nLD (ATY),A\n' +
      absTo(tx, 'AX2', 'TMP1', L + 'A1') +
      absTo(ty, 'AY2', 'TMP2', L + 'A2') +
      'LD A,(TMP1)\nOR A\nJP Z,' + L + 'V\n' +
      'LD A,(TMP2)\nOR A\nJP NZ,' + L + 'DONE\n' +
      'LD A,(TMP1)\nLD (FWD),A\nJP ' + L + 'CHK\n' +
      L + 'V: LD A,(TMP2)\nLD (FWD),A\n' +
      L + 'CHK: LD A,(FWD)\nCP 1\nJP C,' + L + 'DONE\nCP 6\n' +
      'JP NC,' + L + 'DONE\n' +
      /* LOS az idegentől a játékos felé */
      'LD A,(AX2)\nLD (LX),A\nLD A,(AY2)\nLD (LY),A\n' +
      setV('LCNT', 1) +
      L + 'LOSL: LD A,(LCNT)\nLD B,A\nLD A,(FWD)\nCP B\n' +
      'JP NC,' + L + 'FIRE\n' +
      'LD A,(ATX)\nLD B,A\nLD A,(LX)\nCP B\nJP Z,' + L + 'LOY\n' +
      'JP C,' + L + 'LOXR\n' + decV('LX') + 'JP ' + L + 'LOCHK\n' +
      L + 'LOXR: ' + incV('LX') + 'JP ' + L + 'LOCHK\n' +
      L + 'LOY: LD A,(ATY)\nLD B,A\nLD A,(LY)\nCP B\nJP C,' + L +
      'LOYD\n' + decV('LY') + 'JP ' + L + 'LOCHK\n' +
      L + 'LOYD: ' + incV('LY') +
      L + 'LOCHK: LD A,(LY)\nLD B,A\nLD A,(LX)\nLD C,A\nCALL MAPGET\n' +
      'CP 200\nJP NC,' + L + 'DONE\nCP ' + TILE.wall + '\nJP Z,' +
      L + 'DONE\n' + incV('LCNT') + 'JP ' + L + 'LOSL\n' +
      L + 'FIRE: CALL RAND\nCP 165\nJP NC,' + L + 'MISS\n' +
      decV(hp) + beepS(35, 45) + msgAsm('FPSMSGSHOT') +
      setV('ACTF', 1) +
      'LD A,(' + hp + ')\nOR A\nJP NZ,' + L + 'DONE\n' +
      (oSplit
        ? setV(hp, 5) + setV(tx, start[0]) + setV(ty, start[1]) +
          setV(dirVar, start[2]) + msgAsm('FPSMSGDOWN') +
          (killVar
            ? incV(killVar) + 'LD A,(' + killVar + ')\nCP 3\n' +
              'JP NC,FPSMATCHEND' + winner + '\n'
            : '') +
          'JP ' + L + 'DONE\n'
        : 'JP LOSE\n') +
      L + 'MISS: ' + beepS(70, 20) + msgAsm('FPSMSGMISS2') +
      L + 'DONE:\n';
  }
  var matchAsm = versus
    ? [1, 2].map(function (n) {
        return 'FPSMATCHEND' + n + ': LD A,' + attr(p.paper, p.paper) +
          '\nCALL INITSCR\n' + prS('FPSWINSTR', 10, 6, titleAttr) +
          'LD A,' + (48 + n) + '\nLD B,10\nLD C,14\nLD D,' +
          titleAttr + '\nCALL PRCH\n' +
          prS('PRESSSTR', 14, 6, inkAttr) +
          'CALL WAITRELEASE\nCALL WAITKEY\nJP WIN\n';
      }).join('')
    : '';
  var game = startHead() +
    setV('SCORE', 0) + setV('QSCORE', 0) + setV('LIVES', hp0) +
    setV('QHP', 5) + setV('TIME', time) + setV('FRAME', 0) +
    setV('PX', 1) + setV('PY', 1) + setV('DIR', 1) +
    setV('QX', 12) + setV('QY', 7) + setV('QDIR', 3) +
    setV('WEAP', 0) + setV('QWEAP', 0) + setV('MUZ1', 0) +
    setV('MUZ2', 0) + setV('KILLS', 0) + setV('QKILL', 0) +
    setV('STARGOT', 0) + setV('COLL', 0) +
    setV('ALLEFT', aliens.length) + setV('ALMT', 0) +
    setV('ALST', 0) + setV('ACTF', 0) +
    setV('MAPW', 16) + setV('MAPH', 12) + setV('MAPOFF', 0) +
    'LD HL,FPSMSG0\nLD (MSGP),HL\n' +
    'LD A,12\nLD (AMMO1),A\nLD A,4\nLD (AMMO2),A\nLD A,8\n' +
    'LD (AMMO3),A\nLD A,12\nLD (QAMMO1),A\nLD A,4\nLD (QAMMO2),A\n' +
    'LD A,8\nLD (QAMMO3),A\n' +
    'LD HL,FPSMAP\nLD BC,192\nCALL COPYBUF\n' +
    aliens.map(function (a, i) {
      return 'LD HL,BUF+' + (256 + i) + '\nLD A,' + a[0] +
        '\nLD (HL),A\nLD HL,BUF+' + (272 + i) + '\nLD A,' + a[1] +
        '\nLD (HL),A\nLD HL,BUF+' + (288 + i) + '\nLD A,2\nLD (HL),A\n';
    }).join('') +
    'CALL FPSDRAWALL\n' +
    'FPSLOOP: HALT\nCALL TICK\nCALL SCAN\n' +
    (oSplit ? 'CALL SCAN3\n' : '') + setV('ACTF', 0) +
    (oAlien
      ? incV('ALMT') + 'LD A,(ALMT)\nCP 130\nJP C,FPALMT2\n' +
        setV('ALMT', 0) + 'CALL FPALMOVE\n' + setV('ACTF', 1) +
        'FPALMT2: ' + incV('ALST') +
        'LD A,(ALST)\nCP 140\nJP C,FPALST2\n' + setV('ALST', 0) +
        'CALL FPALSHOT\nFPALST2:\n'
      : '') +
    'CALL FP1INPUT\n' + (oSplit ? 'CALL FP2INPUT\n' : '') +
    'LD A,(ACTF)\nOR A\nJP Z,FPSLOOP\nCALL FPSDRAWALL\nJP FPSLOOP\n' +
    drawAllAsm + viewAsm + spriteAsm + relAsm + hud2Asm +
    p1Asm + p2Asm + alienAsm + matchAsm +
    (oSplit ? extraKeysAsm() : '');
  var data = 'FPSMAP:\n' + dbLines(mapBytes, 16) + '\n' +
    'FPSSTEPS: DW ' + steps.join(',') + '\n' +
    'FPSH: DB ' + heights.join(',') + '\n' +
    'FPSTOP: DB ' + tops.join(',') + '\n' +
    'FPSVEC: DB 0,255,1,0,0,1,255,0\n' +
    'FPSSIZE: DB 0,6,5,4,3,2,2\n' +
    (oWall
      ? 'WALLCOL: DB ' + [attr(wall, 7), attr(2, 6), attr(3, 7),
          attr(4, 6)].join(',') + '\n' +
        'WALLCOLD: DB ' + [attr(0, 1), attr(0, 2), attr(0, 3),
          attr(0, 4)].join(',') + '\n' +
        'WALLTILE: DB ' + [TILE.wall, TILE.brick, TILE.box,
          TILE.castle].join(',') + '\n'
      : '') +
    'FPSDIRTAB: DW FPSDN,FPSDE,FPSDS,FPSDW\n' +
    'FPSDN: DB "IRANY: ESZAK  ",0\nFPSDE: DB "IRANY: KELET  ",0\n' +
    'FPSDS: DB "IRANY: DEL    ",0\nFPSDW: DB "IRANY: NYUGAT ",0\n' +
    'FPSHELP: DB "O/P FORDUL Q/A MOZG SPACE TUZ",0\n' +
    (oSplit
      ? 'FPSP1HELP: DB "P1 QAOP+SPACE",0\n' +
        'FPSP2HELP: DB "P2 Z/X/W/S+C",0\n' +
        'FPSMODE: DB "' + (coop ? 'COOP: ' : 'VERSUS: ') +
        goalTxt.slice(0, 20) + '",0\n' +
        'FPSP2STR: DB "P2 ELET",0\n' +
        (versus ? 'FPSKILLSTR: DB "TALALAT:",0\n' +
          'FPSWINSTR: DB "JATEKOS   GYOZOTT!",0\n' : '')
      : '') +
    (oWeap
      ? 'FPSWEPSTR: DB "FEGY:",0\n' +
        'FPSWEPN: DW FPSWN1,FPSWN2,FPSWN3\n' +
        'FPSWN1: DB "PISZTOLY ",0\nFPSWN2: DB "SORETES  ",0\n' +
        'FPSWN3: DB "LEZER    ",0\n' +
        'FPSDmg: DB 1,3,2\nFPSRNG: DB 6,4,10\n'
      : 'FPSDmg: DB 1,3,2\nFPSRNG: DB 6,4,10\n') +
    (oAlien ? 'FPSALSTR: DB "IDEGEN:",0\n' : '') +
    (oPick && !oWeap ? 'FPSTGSTR: DB "TARGY:",0\n' : '') +
    'FPSMSG0: DB "CEL: ' + goalTxt.slice(0, 24) + '   ",0\n' +
    'FPSMSGSTAR: DB "CSILLAG +10               ",0\n' +
    'FPSMSGAMMO: DB "LOSZER +6 MINDEN FEGYVERRE",0\n' +
    'FPSMSGHEAL: DB "ELET +2                   ",0\n' +
    'FPSMSGGEM: DB "DRAGAKO +25               ",0\n' +
    'FPSMSGNO: DB "CEL NEM KESZ MEG!         ",0\n' +
    'FPSMSGEXIT: DB "KIJARAT! +1 PONT          ",0\n' +
    'FPSMSGWEP: DB "FEGYVER VALTVA            ",0\n' +
    'FPSMSGNOAMMO: DB "NINCS LOSZER!             ",0\n' +
    'FPSMSGHIT: DB "TALALAT!                  ",0\n' +
    'FPSMSGKILL: DB "LELOTTED!                 ",0\n' +
    'FPSMSGWALL: DB "FALBA LOTTEL              ",0\n' +
    'FPSMSGMISS: DB "NEM TALALT                ",0\n' +
    'FPSMSGSHOT: DB "AZ IDEGEN ELTALALT!       ",0\n' +
    'FPSMSGMISS2: DB "AZ IDEGEN MELLÉ LOTT      ",0\n'.replace('É', 'E') +
    'FPSMSGDOWN: DB "JATEKOS LEESVE, UJRAINDUL ",0\n' +
    'PX DB 0\nPY DB 0\nDIR DB 1\nQX DB 0\nQY DB 0\nQDIR DB 3\n' +
    'QHP DB 5\nQSCORE DB 0\nKILLS DB 0\nQKILL DB 0\n' +
    'WEAP DB 0\nQWEAP DB 0\nAMMO1 DB 0\nAMMO2 DB 0\nAMMO3 DB 0\n' +
    'QAMMO1 DB 0\nQAMMO2 DB 0\nQAMMO3 DB 0\nMUZ1 DB 0\nMUZ2 DB 0\n' +
    'MV DB 1\nNX DB 0\nNY DB 0\nACTF DB 0\nMSGP DW 0\n' +
    'STARGOT DB 0\nCOLL DB 0\nALLEFT DB 0\nALMT DB 0\nALST DB 0\n' +
    'VX DB 0\nVY DB 0\nVDIR DB 0\nVOFF DB 0\nVCOLS DB 16\n' +
    'VSTEP DB 1\nVWEP DB 0\nVMUZ DB 0\nVTINT DB 0\nVOON DB 0\n' +
    'VOX DB 0\nVOY DB 0\nVWID DB 32\nCOLI DB 0\nRAYI DB 0\n' +
    'DIST DB 0\nEXITF DB 0\nWALLT DB 0\nSSTEP DB 0\n' +
    'RCELLX DB 0\nRCELLY DB 0\nRAYX DW 0\nRAYY DW 0\n' +
    'STEPX DW 0\nSTEPY DW 0\nWTOP DB 0\nWHT DB 0\nWROW DB 0\n' +
    'HC0 DB 0\nSDIST DB 0\nSTILE DB 0\nSATTR DB 0\nSSZ DB 0\n' +
    'SHALF DB 0\nSC0 DB 0\nSR0 DB 0\nSR DB 0\nSC DB 0\n' +
    'AX2 DB 0\nAY2 DB 0\nRDX DB 0\nRDY DB 0\nFWD DB 0\nLAT DB 0\n' +
    'LX DB 0\nLY DB 0\nLCNT DB 0\nLOSF DB 0\nBESTD DB 7\nBESTHP DB 0\n' +
    'IDX DB 0\nJDX DB 0\nAIDX DB 0\nATX DB 0\nATY DB 0\n' +
    'ANX DB 0\nANY DB 0\nAOPEN DB 0\nMD1 DB 0\nFDmg DB 1\nFRNG DB 8\n' +
    (oSplit ? EXTRAKEYVARS : '');
  return makeSrc(p, {
    title: p.title,
    help: [oSplit
        ? 'P1 QAOP+SPACE  P2 Z/X/W/S+C'
        : 'O/P FORDUL, Q/A MOZG, SPACE TUZ',
      oWeap ? '1/2/3 VAGY F = FEGYVERVALTAS'
        : oAlien ? 'LODD LE AZ IDEGENEKET!'
        : 'KERESD A KIJARATOT, CSILLAG +10',
      'CEL: ' + goalTxt.slice(0, 23)],
    win: versus ? 'MEGVAN A GYOZTES!' : coop ? 'AZ IDEGENEK ELPUSZTULTAK!'
      : 'KIJUTOTTAL A LABIRINTUSBOL!',
    lose: 'LEJART AZ IDO VAGY ELBUKTAL'
  }, game, data);
}

function buildFpsMc(p0) {
  if (optOn(p0, 'wallVariety') || optOn(p0, 'aliens') ||
      optOn(p0, 'handWeapon') || optOn(p0, 'weaponSwitch') ||
      optOn(p0, 'pickups') || optOn(p0, 'goal') ||
      optOn(p0, 'splitScreen') || optOn(p0, 'background')) {
    return buildFpsMcOpt(p0);
  }
  var p = params(p0, 'LABIRINTUS 3D MC');
  var time = clampInt(p.raw.time, 120 - p.difficulty * 10, 30, 250);
  var wall = col(p.raw.wall, 1);
  var sky = col(p.raw.sky, 5);
  var gnd = col(p.raw.ground, 4);
  var rows = FPS_MAP_MC.slice();
  [[6,1],[10,3],[3,5],[12,5],[7,7],[5,9]].forEach(function (s) {
    var row = rows[s[1]].split('');
    if (row[s[0]] === '.') row[s[0]] = '*';
    rows[s[1]] = row.join('');
  });
  /* sugár-lépések: irányonként 16 oszlop, 8.8 fixpont */
  var dirs = [[0,-1,1,0],[1,0,0,1],[0,1,-1,0],[-1,0,0,-1]];
  var steps = [];
  dirs.forEach(function (d) {
    for (var c = 0; c < 16; c++) {
      var o = c - 7;
      steps.push((d[0] * 256 + d[2] * o * 32) & 65535);
      steps.push((d[1] * 256 + d[3] * o * 32) & 65535);
    }
  });
  var heights = [16,13,10,8,7,6,5,4,4,3,3,2,2];
  var tops = heights.map(function (h) { return 2 + Math.floor((16 - h) / 2); });
  var inkAttr = attr(p.paper, p.ink);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PX', 1) + setV('PY', 1) + setV('DIR', 1) +
    setV('MAPW', 16) + setV('MAPH', 12) + setV('MAPOFF', 0) +
    'LD HL,FPSMAP\nLD BC,192\nCALL COPYBUF\n' +
    'LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    'CALL FPSVIEW\nCALL HUD\n' +
    prS('FPSHELP', 20, 2, inkAttr) +
    'FPSLOOP: HALT\nCALL TICK\nCALL SCAN\n' +
    keyBit('E1', 1, 'FPSLEFT') + keyBit('E1', 2, 'FPSRIGHT') +
    keyBit('E1', 4, 'FPSFWD') + keyBit('E1', 8, 'FPSBACK') +
    'JP FPSLOOP\n' +
    'FPSLEFT: LD A,(DIR)\nADD A,3\nAND 3\nLD (DIR),A\n' +
    beepS(60, 15) + 'CALL FPSVIEW\nJP FPSLOOP\n' +
    'FPSRIGHT: LD A,(DIR)\nINC A\nAND 3\nLD (DIR),A\n' +
    beepS(60, 15) + 'CALL FPSVIEW\nJP FPSLOOP\n' +
    'FPSFWD: ' + setV('MV', 1) + 'JP FPSMOVE\n' +
    'FPSBACK: ' + setV('MV', 255) +
    'FPSMOVE: LD A,(DIR)\nADD A,A\nLD E,A\nLD D,0\nLD HL,FPSVEC\n' +
    'ADD HL,DE\nLD A,(HL)\nLD (TMP1),A\nINC HL\nLD A,(HL)\nLD (TMP2),A\n' +
    'LD A,(MV)\nCP 1\nJP Z,FPSMVOK\n' +
    'LD A,(TMP1)\nXOR 255\nINC A\nLD (TMP1),A\n' +
    'LD A,(TMP2)\nXOR 255\nINC A\nLD (TMP2),A\n' +
    'FPSMVOK: LD A,(PX)\nLD B,A\nLD A,(TMP1)\nADD A,B\nLD (NX),A\n' +
    'LD A,(PY)\nLD B,A\nLD A,(TMP2)\nADD A,B\nLD (NY),A\n' +
    'LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\nLD (TMP3),A\n' +
    'CP ' + TILE.wall + '\nJP NZ,FPSGO\n' + beepS(140, 30) +
    'JP FPSLOOP\n' +
    'FPSGO: LD A,(NX)\nLD (PX),A\nLD A,(NY)\nLD (PY),A\n' +
    'LD A,(TMP3)\nCP ' + TILE.star + '\nJP NZ,FPSEXIT\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\n' + addScore(10) + beepS(28, 30) + 'CALL HUD\n' +
    'FPSEXIT: LD A,(TMP3)\nCP ' + TILE.exit + '\nJP NZ,FPSSTEP\n' +
    'LD A,(TIME)\nCALL ADDSCORE\nJP WIN\n' +
    'FPSSTEP: ' + beepS(80, 8) + 'CALL FPSVIEW\nJP FPSLOOP\n' +
    /* nézet: ég/föld attribútum-sávok + oszloponkénti sugárvetés */
    'FPSVIEW: ' + fillAttr(2, 0, 32, 8, attr(sky, sky)) +
    fillAttr(10, 0, 32, 8, attr(gnd, gnd)) +
    setV('COLI', 0) +
    'FPSCOL: LD A,(DIR)\nADD A,A\nADD A,A\nADD A,A\nADD A,A\n' +
    'LD B,A\nLD A,(COLI)\nADD A,B\nADD A,A\nADD A,A\nLD E,A\nLD D,0\n' +
    'LD HL,FPSSTEPS\nADD HL,DE\n' +
    'LD A,(HL)\nLD (STEPX),A\nINC HL\nLD A,(HL)\nLD (STEPX+1),A\n' +
    'INC HL\nLD A,(HL)\nLD (STEPY),A\nINC HL\nLD A,(HL)\nLD (STEPY+1),A\n' +
    'LD A,128\nLD (RAYX),A\nLD A,(PX)\nLD (RAYX+1),A\n' +
    'LD A,128\nLD (RAYY),A\nLD A,(PY)\nLD (RAYY+1),A\n' +
    setV('DIST', 13) + setV('EXITF', 0) + setV('SSTEP', 1) +
    'FPSRAY: LD HL,(RAYX)\nLD DE,(STEPX)\nADD HL,DE\nLD (RAYX),HL\n' +
    'LD HL,(RAYY)\nLD DE,(STEPY)\nADD HL,DE\nLD (RAYY),HL\n' +
    'LD A,(RAYX+1)\nLD (CELLX),A\nCP 16\nJP NC,FPSHITW\n' +
    'LD A,(RAYY+1)\nLD (CELLY),A\nCP 12\nJP NC,FPSHITW\n' +
    'LD A,(CELLY)\nLD B,A\nLD A,(CELLX)\nLD C,A\nCALL MAPGET\n' +
    'CP ' + TILE.wall + '\nJP Z,FPSHITW\n' +
    'CP ' + TILE.exit + '\nJP Z,FPSHITE\n' +
    incV('SSTEP') + 'LD A,(SSTEP)\nCP 13\nJP NZ,FPSRAY\nJP FPSDRAW\n' +
    'FPSHITW: LD A,(SSTEP)\nLD (DIST),A\nJP FPSDRAW\n' +
    'FPSHITE: LD A,(SSTEP)\nLD (DIST),A\n' + setV('EXITF', 1) +
    'FPSDRAW: LD A,(DIST)\nDEC A\nLD E,A\nLD D,0\nLD HL,FPSH\nADD HL,DE\n' +
    'LD A,(HL)\nLD (RECTH),A\n' +
    'LD A,(DIST)\nDEC A\nLD E,A\nLD D,0\nLD HL,FPSTOP\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP1),A\n' +
    /* oszlop színe távolság szerint */
    'LD A,' + attr(7, 7, 0) + '\nLD (TMP2),A\n' +
    'LD A,(DIST)\nCP 6\nJP NC,FPSCOLR\n' +
    'LD A,' + attr(wall, wall) + '\nLD (TMP2),A\n' +
    'LD A,(DIST)\nCP 3\nJP NC,FPSCOLR\n' +
    'LD A,' + attr(2, 2) + '\nLD (TMP2),A\n' +
    'FPSCOLR: LD A,(EXITF)\nOR A\nJP Z,FPSFILL\n' +
    'LD A,' + attr(4, 4) + '\nLD (TMP2),A\n' +
    'FPSFILL: LD A,(TMP1)\nLD B,A\nLD A,(COLI)\nADD A,A\nLD C,A\n' +
    'LD A,(TMP2)\nLD D,A\nLD E,2\nCALL FILLATTR\n' +
    incV('COLI') + 'LD A,(COLI)\nCP 16\nJP NZ,FPSCOL\n' +
    /* iránytű */
    'LD A,(DIR)\nADD A,A\nLD E,A\nLD D,0\nLD HL,FPSDIRTAB\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD B,19\nLD C,2\nLD D,' + attr(p.paper, p.accent) + '\nCALL PRINT\n' +
    'RET\n';
  var data = 'FPSMAP:\n' + mapDb(rows, {
    '#': TILE.wall, '.': TILE.blank, '*': TILE.star, 'E': TILE.exit,
    ' ': TILE.blank
  }) + '\nFPSSTEPS: DW ' + steps.join(',') + '\n' +
    'FPSH: DB ' + heights.join(',') + '\n' +
    'FPSTOP: DB ' + tops.join(',') + '\n' +
    'FPSVEC: DB 0,255,1,0,0,1,255,0\n' +
    'FPSDIRTAB: DW FPSDN,FPSDE,FPSDS,FPSDW\n' +
    'FPSDN: DB "IRANY: ESZAK  ",0\nFPSDE: DB "IRANY: KELET  ",0\n' +
    'FPSDS: DB "IRANY: DEL    ",0\nFPSDW: DB "IRANY: NYUGAT ",0\n' +
    'FPSHELP: DB "O/P FORDUL  Q ELORE  A HATRA",0\n' +
    'PX DB 0\nPY DB 0\nDIR DB 1\nMV DB 1\nNX DB 0\nNY DB 0\n' +
    'COLI DB 0\nDIST DB 0\nEXITF DB 0\nSSTEP DB 0\n' +
    'CELLX DB 0\nCELLY DB 0\nRAYX DW 0\nRAYY DW 0\n' +
    'STEPX DW 0\nSTEPY DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = FORDULAS, Q = ELORE', 'A = HATRA. KERESD A KIJARATOT',
      'CSILLAG = +10 PONT. IDO: ' + time],
    win: 'KIJUTOTTAL A LABIRINTUSBOL!', lose: 'LEJART AZ IDO'
  }, game, data);
}

/* ---------------- 10. thirdperson_mc ---------------- */
function buildThirdMc(p0) {
  var p = params(p0, 'KINCSES UTAZAS MC');
  var dist = clampInt(p.raw.distance, 60, 30, 200);
  var lives = clampInt(p.raw.lives, 3, 1, 5);
  var sky = col(p.raw.sky, 5);
  var gnd = col(p.raw.ground, 4);
  var nob = Math.min(60, Math.floor(dist / 4));
  var monsterRate = 50 + p.difficulty * 25;
  var div = paceDiv(p.speed, 9);
  var inkAttr = attr(p.paper, p.ink);
  var objCol = [];
  var spacing = [0, 4, 3, 3, 2, 2, 1];
  for (var rd = 0; rd < 7; rd++) {
    for (var ln = 0; ln < 5; ln++) {
      objCol.push(15 + (ln - 2) * spacing[rd]);
    }
  }
  var roadStrips = '';
  for (var r = 5; r <= 19; r++) {
    var w = Math.round(6 + (r - 5) * 18 / 14);
    var c0 = 16 - Math.floor(w / 2);
    roadStrips += fillAttr(r, c0, w, 1,
      attr(r % 2 ? 0 : 1, r % 2 ? 0 : 1));
  }
  /* objektumok: BUF=sáv, BUF+64=z, BUF+128=típus, BUF+192=kész */
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) +
    setV('TIME', dist + 60 - p.difficulty * 5) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('PZ', 0) +
    setV('LANE', 2) + setV('JPH', 0) + setV('JT', 0) +
    'LD HL,BUF+192\nLD DE,BUF+193\nLD BC,63\nLD A,0\nLD (HL),A\nLDIR\n' +
    setV('IDX', 0) +
    'TPINIT: CALL RAND\nTPMOD5: CP 5\nJP C,TPMOD5D\nSUB 5\nJP TPMOD5\n' +
    'TPMOD5D: LD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,B\nLD (HL),A\n' +
    'LD A,(IDX)\nADD A,A\nADD A,A\nADD A,4\nLD B,A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+64\nADD HL,DE\nLD A,B\nLD (HL),A\n' +
    'CALL RAND\nCP ' + monsterRate + '\nJP C,TPMON\nLD A,1\nJP TPTYPE\n' +
    'TPMON: LD A,2\n' +
    'TPTYPE: LD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+128\n' +
    'ADD HL,DE\nLD A,B\nLD (HL),A\n' +
    incV('IDX') + 'LD A,(IDX)\nCP ' + nob + '\nJP NZ,TPINIT\n' +
    'CALL TPVIEW\n' +
    'TPLOOP: HALT\nCALL TICK\nCALL SCAN\n' +
    keyBit('E1', 1, 'TPLEFT') + keyBit('E1', 2, 'TPRIGHT') +
    keyBit('E1', 4, 'TPJUMP') + 'JP TPSTEP\n' +
    'TPLEFT: LD A,(LANE)\nOR A\nJP Z,TPSTEP\n' + decV('LANE') +
    beepS(70, 8) + 'CALL TPVIEW\nJP TPSTEP\n' +
    'TPRIGHT: LD A,(LANE)\nCP 4\nJP Z,TPSTEP\n' + incV('LANE') +
    beepS(70, 8) + 'CALL TPVIEW\nJP TPSTEP\n' +
    'TPJUMP: LD A,(JPH)\nOR A\nJP NZ,TPSTEP\n' +
    setV('JPH', 2) + setV('JT', 2) + beepS(45, 25) +
    'CALL TPVIEW\n' +
    'TPSTEP: ' + paceGate(div, 'TPLOOP') +
    incV('PZ') +
    'LD A,(JT)\nOR A\nJP Z,TPCOLL\n' + decV('JT') +
    'LD A,(JT)\nOR A\nJP NZ,TPCOLL\n' + setV('JPH', 0) +
    /* ütközés az ezen a z-n lévő objektummal */
    'TPCOLL: ' + setV('IDX', 0) +
    'TPCOLLL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+192\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP NZ,TPCOLLN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+64\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(PZ)\nCP B\nJP NZ,TPCOLLN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(LANE)\nCP B\nJP NZ,TPCOLLN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+192\nADD HL,DE\n' +
    'LD A,1\nLD (HL),A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+128\nADD HL,DE\nLD A,(HL)\n' +
    'CP 1\nJP NZ,TPHITMON\n' +
    addScore(10) + beepS(28, 30) + 'JP TPCOLLN\n' +
    'TPHITMON: LD A,(JPH)\nOR A\nJP Z,TPHURT\n' +
    addScore(5) + beepS(35, 20) + 'JP TPCOLLN\n' +
    'TPHURT: ' + decV('LIVES') + beepS(130, 80) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\n' +
    'TPCOLLN: ' + incV('IDX') +
    'LD A,(IDX)\nCP ' + nob + '\nJP NZ,TPCOLLL\n' +
    'LD A,(PZ)\nCP ' + dist + '\nJP C,TPDRAW\n' +
    'LD A,(TIME)\nCALL ADDSCORE\nJP WIN\n' +
    'TPDRAW: CALL TPVIEW\nJP TPLOOP\n' +
    /* nézet */
    'TPVIEW: LD A,' + attr(sky, sky) + '\nCALL INITSCR\n' +
    fillAttr(5, 0, 32, 16, attr(gnd, gnd)) + roadStrips +
    /* zászló */
    'LD A,' + dist + '\nLD B,A\nLD A,(PZ)\nLD C,A\nLD A,B\nSUB C\n' +
    'LD (RD),A\nOR A\nJP Z,TPOBJS\nCP 7\nJP NC,TPOBJS\n' +
    'LD A,(RD)\nADD A,A\nLD B,A\nLD A,17\nSUB B\nLD B,A\nLD C,15\n' +
    'LD D,' + attr(gnd, 4) + '\nLD A,' + TILE.flag + '\nCALL CELLX\n' +
    /* objektumok */
    'TPOBJS: ' + setV('IDX', 0) +
    'TPOBJL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+192\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP NZ,TPOBJN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+64\nADD HL,DE\nLD A,(HL)\n' +
    'LD B,A\nLD A,(PZ)\nLD C,A\nLD A,B\nSUB C\nLD (RD),A\n' +
    'OR A\nJP Z,TPOBJN\nCP 7\nJP NC,TPOBJN\n' +
    /* oszlop táblából: RD*5+sáv */
    'LD A,(RD)\nLD B,A\nADD A,A\nADD A,A\nADD A,B\nLD B,A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'ADD A,B\nLD E,A\nLD D,0\nLD HL,TPOBJCOL\nADD HL,DE\nLD A,(HL)\n' +
    'LD (TMP1),A\n' +
    'LD A,(RD)\nADD A,A\nLD B,A\nLD A,17\nSUB B\nLD B,A\n' +
    'LD A,(TMP1)\nLD C,A\nLD D,' + attr(gnd, 6) + '\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+128\nADD HL,DE\nLD A,(HL)\n' +
    'CP 1\nJP NZ,TPOBJM\nLD A,' + TILE.star + '\nJP TPOBJD\n' +
    'TPOBJM: LD A,' + TILE.monster + '\n' +
    'TPOBJD: CALL CELLX\n' +
    'TPOBJN: ' + incV('IDX') +
    'LD A,(IDX)\nCP ' + nob + '\nJP NZ,TPOBJL\n' +
    /* hős */
    'LD A,(LANE)\nLD E,A\nLD D,0\nLD HL,TPCOL\nADD HL,DE\nLD A,(HL)\n' +
    'LD (TMP1),A\n' +
    'LD B,19\nLD A,(TMP1)\nLD C,A\nLD D,' + attr(0, 7) + '\nLD A,' +
    TILE.platform + '\nCALL CELLX\n' +
    'LD A,18\nLD B,A\nLD A,(JPH)\nLD C,A\nLD A,B\nSUB C\nLD B,A\n' +
    'LD A,(TMP1)\nLD C,A\nLD D,' + attr(0, 6) + '\nLD A,' + TILE.hero +
    '\nCALL CELLX\n' +
    'CALL HUD\n' + prS('TPHELP', 21, 2, inkAttr) + 'RET\n';
  var data = 'TPOBJCOL: DB ' + objCol.join(',') + '\n' +
    'TPCOL: DB 7,11,15,19,23\n' +
    'TPHELP: DB "O/P OLDALAZAS   Q UGRAS",0\n' +
    'PZ DB 0\nLANE DB 2\nJPH DB 0\nJT DB 0\nIDX DB 0\nRD DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = OLDALAZAS, Q = UGRAS', 'GYUJTS CSILLAGOT, UGORD AT',
      'A SZORNYET! CEL: ' + dist + ' METER'],
    win: 'ELERTED A ZASZLOT!', lose: 'ELFOGYOTT AZ ELETED VAGY AZ IDO'
  }, game, data);
}

/* ---------------- 11. autos_mc ---------------- */
/* ---------------- autos_mc osztott képernyő ----------------
   splitScreen "versus"|"coop": bal fél P1 (O/P kormány,
   Q/A gáz/fék), jobb fél P2 (Z/X kormány, W/S gáz/fék).
   Versus: aki előbb célba ér / nem töri össze, nyer.
   Coop: mindkettőnek célba kell érnie, baleset = vége. */
function buildAutosMcSplit(p0) {
  var p = params(p0, 'AUTOS MC');
  var width = clampInt(p.raw.roadWidth, 8, 6, 10);
  var w2 = Math.floor(width / 2);
  var dist = clampInt(p.raw.distance, 500, 100, 2000);
  var rate = 40 + p.difficulty * 25;
  var coop = optStr(p0, 'splitScreen') === 'coop';
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  function drawHalf(L, hoff, buf, car, of, ox, oy) {
    return L + 'DRAW: ' + setV('IDX', 0) +
      L + 'DROW: LD A,(IDX)\nADD A,3\nLD B,A\nLD C,' + hoff +
      '\nLD D,' + attr(4, 4) + '\nLD E,16\nLD A,1\nLD (RECTH),A\n' +
      'CALL FILLATTR\n' +
      'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+' + buf +
      '\nADD HL,DE\nLD A,(HL)\nLD (TMP2),A\n' +
      'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nSUB ' + w2 +
      '\nADD A,' + hoff + '\nLD C,A\nLD D,' + attr(0, 0) +
      '\nLD E,' + width + '\nLD A,1\nLD (RECTH),A\nCALL FILLATTR\n' +
      'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nSUB ' + w2 +
      '\nADD A,' + hoff + '\nLD C,A\nLD D,' + attr(7, 7) +
      '\nLD A,' + TILE.blank + '\nCALL CELLX\n' +
      'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nADD A,' + (w2 - 1) +
      '\nADD A,' + hoff + '\nLD C,A\nLD D,' + attr(7, 7) +
      '\nLD A,' + TILE.blank + '\nCALL CELLX\n' +
      'LD A,(IDX)\nAND 1\nJP NZ,' + L + 'DNEXT\n' +
      'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nADD A,' + hoff +
      '\nLD C,A\nLD A,' + TILE.road + '\nCALL CELL\n' +
      L + 'DNEXT: ' + incV('IDX') +
      'LD A,(IDX)\nCP 17\nJP NZ,' + L + 'DROW\n' +
      'LD A,(' + of + ')\nOR A\nJP Z,' + L + 'DCAR\n' +
      'LD A,(' + oy + ')\nLD B,A\nLD A,(' + ox + ')\nADD A,' + hoff +
      '\nLD C,A\nLD A,' + TILE.bomb + '\nCALL CELL\n' +
      L + 'DCAR: LD B,19\nLD A,(' + car + ')\nADD A,' + hoff +
      '\nLD C,A\nLD A,' + TILE.car + '\nCALL CELL\nRET\n';
  }
  function scrollHalf(cfg) {
    var L = cfg.pre;
    return L + 'SCROLL: LD A,(' + cfg.fin + ')\nOR A\nRET NZ\n' +
      'LD A,(' + cfg.sp + ')\nLD B,A\nLD A,11\nSUB B\nLD (TMP1),A\n' +
      incV(cfg.pace) + 'LD A,(' + cfg.pace + ')\nLD B,A\n' +
      'LD A,(TMP1)\nCP B\nJP Z,' + L + 'GO\nJP C,' + L + 'GO\nRET\n' +
      L + 'GO: ' + setV(cfg.pace, 0) +
      setV('IDX', 16) +
      L + 'SHIFT: LD A,(IDX)\nDEC A\nLD E,A\nLD D,0\nLD HL,BUF+' +
      cfg.buf + '\nADD HL,DE\nLD A,(HL)\nINC HL\nLD (HL),A\n' +
      decV('IDX') + 'LD A,(IDX)\nOR A\nJP NZ,' + L + 'SHIFT\n' +
      'CALL RAND\nAND 7\nCP 2\nJP NC,' + L + 'KEEP\nOR A\nJP Z,' +
      L + 'CURVEL\nLD HL,BUF+' + cfg.buf + '\nLD A,(HL)\nINC A\n' +
      'LD (HL),A\nJP ' + L + 'KEEP\n' +
      L + 'CURVEL: LD HL,BUF+' + cfg.buf + '\nLD A,(HL)\nDEC A\n' +
      'LD (HL),A\n' +
      L + 'KEEP: LD HL,BUF+' + cfg.buf + '\nLD A,(HL)\nCP ' +
      (w2 + 1) + '\nJP NC,' + L + 'CLAMP2\nLD A,' + (w2 + 1) +
      '\nLD (HL),A\n' +
      L + 'CLAMP2: LD HL,BUF+' + cfg.buf + '\nLD A,(HL)\nCP ' +
      (16 - w2) + '\nJP C,' + L + 'OBS\nLD A,' + (15 - w2) +
      '\nLD (HL),A\n' +
      L + 'OBS: LD A,(' + cfg.of + ')\nOR A\nJP Z,' + L + 'SPAWN\n' +
      incV(cfg.oy) + 'LD A,(' + cfg.oy + ')\nCP 20\nJP C,' + L +
      'DIST\n' + setV(cfg.of, 0) + 'JP ' + L + 'DIST\n' +
      L + 'SPAWN: CALL RAND\nCP ' + rate + '\nJP NC,' + L + 'DIST\n' +
      'CALL RAND\n' + L + 'MOD: CP ' + (width - 2) + '\nJP C,' + L +
      'MODD\nSUB ' + (width - 2) + '\nJP ' + L + 'MOD\n' +
      L + 'MODD: LD B,A\nLD HL,BUF+' + cfg.buf + '\nLD A,(HL)\nSUB ' +
      (w2 - 1) + '\nADD A,B\nLD (' + cfg.ox + '),A\n' +
      setV(cfg.oy, 3) + setV(cfg.of, 1) +
      L + 'DIST: LD HL,(' + cfg.dist + ')\nLD A,(' + cfg.sp +
      ')\nLD E,A\nLD D,0\nADD HL,DE\nLD (' + cfg.dist + '),HL\n' +
      setV('ACTF', 1) +
      /* ütközés út szélével */
      'LD HL,BUF+' + (cfg.buf + 16) + '\nLD A,(HL)\nLD B,A\n' +
      'LD A,(' + cfg.car + ')\nSUB B\nJP NC,' + L + 'ABS\n' +
      'XOR 255\nINC A\n' + L + 'ABS: CP ' + w2 + '\nJP NC,' +
      (coop ? 'LOSE' : 'AUMATCHEND' + cfg.other) + '\n' +
      'LD A,(' + cfg.of + ')\nOR A\nJP Z,' + L + 'CEL\n' +
      'LD A,(' + cfg.oy + ')\nCP 19\nJP NZ,' + L + 'CEL\n' +
      'LD A,(' + cfg.ox + ')\nLD B,A\nLD A,(' + cfg.car +
      ')\nSUB B\nJP NC,' + L + 'ABS2\nXOR 255\nINC A\n' +
      L + 'ABS2: CP 2\nJP C,' +
      (coop ? 'LOSE' : 'AUMATCHEND' + cfg.other) + '\n' +
      L + 'CEL: LD HL,(' + cfg.dist + ')\nLD DE,(GOAL16)\nOR A\n' +
      'SBC HL,DE\nRET C\n' +
      (coop
        ? setV(cfg.fin, 1) + beepS(30, 50) +
          'LD A,(FIN1)\nLD B,A\nLD A,(FIN2)\nAND B\nOR A\n' +
          'JP NZ,WIN\nRET\n'
        : 'JP AUMATCHEND' + cfg.me + '\n');
  }
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('PX', 8) + setV('QX', 8) + setV('SP', p.speed) +
    setV('QSP', p.speed) + setV('PACE', 0) + setV('QPACE', 0) +
    setV('OF', 0) + setV('QOF', 0) + setV('STICK', 0) +
    setV('FIN1', 0) + setV('FIN2', 0) + setV('ACTF', 1) +
    'LD HL,0\nLD (DIST16),HL\nLD (QDIST16),HL\nLD HL,' + dist +
    '\nLD (GOAL16),HL\n' +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,16\nLD A,8\nLD (HL),A\nLDIR\n' +
    'LD HL,BUF+32\nLD DE,BUF+33\nLD BC,16\nLD A,8\nLD (HL),A\nLDIR\n' +
    'CALL AUDRAWALL\n' + prS('AUHELP', 21, 1, inkAttr) +
    'AULOOP: HALT\nCALL SCAN\nCALL SCAN3\n' + setV('ACTF', 0) +
    keyBit('E1', 4, 'AUACC') + keyBit('E1', 8, 'AUBRAKE') +
    keyBit('E3', 4, 'AU2ACC') + keyBit('E3', 8, 'AU2BRAKE') +
    'JP AUSTEER\n' +
    'AUACC: LD A,(SP)\nCP 9\nJP Z,AUSTEER\n' + incV('SP') +
    setV('ACTF', 1) + 'JP AUSTEER\n' +
    'AUBRAKE: LD A,(SP)\nCP 1\nJP Z,AUSTEER\n' + decV('SP') +
    setV('ACTF', 1) + 'JP AUSTEER\n' +
    'AU2ACC: LD A,(QSP)\nCP 9\nJP Z,AUSTEER\n' + incV('QSP') +
    setV('ACTF', 1) + 'JP AUSTEER\n' +
    'AU2BRAKE: LD A,(QSP)\nCP 1\nJP Z,AUSTEER\n' + decV('QSP') +
    setV('ACTF', 1) +
    'AUSTEER: ' + incV('STICK') +
    'LD A,(STICK)\nCP 4\nJP C,AUSCROLLS\n' + setV('STICK', 0) +
    keyBit('K1', 1, 'AUL') + keyBit('K1', 2, 'AUR') + 'JP AU2STEER\n' +
    'AUL: LD A,(PX)\nCP 1\nJP Z,AU2STEER\n' + decV('PX') +
    setV('ACTF', 1) + 'JP AU2STEER\n' +
    'AUR: LD A,(PX)\nCP 14\nJP Z,AU2STEER\n' + incV('PX') +
    setV('ACTF', 1) +
    'AU2STEER: ' + keyBit('K3', 1, 'AU2L') + keyBit('K3', 2, 'AU2R') +
    'JP AUSCROLLS\n' +
    'AU2L: LD A,(QX)\nCP 1\nJP Z,AUSCROLLS\n' + decV('QX') +
    setV('ACTF', 1) + 'JP AUSCROLLS\n' +
    'AU2R: LD A,(QX)\nCP 14\nJP Z,AUSCROLLS\n' + incV('QX') +
    setV('ACTF', 1) +
    'AUSCROLLS: CALL AU1SCROLL\nCALL AU2SCROLL\n' +
    'LD A,(ACTF)\nOR A\nJP Z,AULOOP\nCALL AUDRAWALL\nJP AULOOP\n' +
    'AUDRAWALL: CALL AU1DRAW\nCALL AU2DRAW\n' +
    prS('AUP1STR', 0, 0, titleAttr) + prNum('SP', 0, 7, titleAttr) +
    prNum16('DIST16', 0, 11, titleAttr) +
    prS('AUP2STR', 0, 16, attr(p.paper, 3)) +
    prNum('QSP', 0, 23, attr(p.paper, 3)) +
    prNum16('QDIST16', 0, 27, attr(p.paper, 3)) +
    prS('AUMODE', 1, 2, inkAttr) + 'RET\n' +
    drawHalf('AU1', 0, 0, 'PX', 'OF', 'OX', 'OY') +
    drawHalf('AU2', 16, 32, 'QX', 'QOF', 'QOX', 'QOY') +
    scrollHalf({ pre: 'AU1', buf: 0, car: 'PX', sp: 'SP',
      pace: 'PACE', of: 'OF', ox: 'OX', oy: 'OY', dist: 'DIST16',
      fin: 'FIN1', me: 1, other: 2 }) +
    scrollHalf({ pre: 'AU2', buf: 32, car: 'QX', sp: 'QSP',
      pace: 'QPACE', of: 'QOF', ox: 'QOX', oy: 'QOY',
      dist: 'QDIST16', fin: 'FIN2', me: 2, other: 1 }) +
    (!coop ? [1, 2].map(function (n) {
      return 'AUMATCHEND' + n + ': LD A,' + attr(p.paper, p.paper) +
        '\nCALL INITSCR\n' + prS('AUWINSTR', 10, 6, titleAttr) +
        'LD A,' + (48 + n) + '\nLD B,10\nLD C,14\nLD D,' +
        titleAttr + '\nCALL PRCH\n' +
        prS('PRESSSTR', 14, 6, inkAttr) +
        'CALL WAITRELEASE\nCALL WAITKEY\nJP WIN\n';
    }).join('') : '') +
    extraKeysAsm();
  var data = 'AUP1STR: DB "P1 SEB:",0\nAUP2STR: DB "P2 SEB:",0\n' +
    'AUMODE: DB "' + (coop ? 'COOP: MINDKETTO CELBA!'
      : 'VERSUS: ELOBB CELBA = NYER') + '",0\n' +
    'AUHELP: DB "P1 O/P+Q/A   P2 Z/X+W/S",0\n' +
    (!coop ? 'AUWINSTR: DB "JATEKOS   GYOZOTT!",0\n' : '') +
    'PX DB 8\nQX DB 8\nSP DB 3\nQSP DB 3\nOX DB 0\nOY DB 0\nOF DB 0\n' +
    'QOX DB 0\nQOY DB 0\nQOF DB 0\nPACE DB 0\nQPACE DB 0\n' +
    'STICK DB 0\nFIN1 DB 0\nFIN2 DB 0\nACTF DB 0\nIDX DB 0\n' +
    'DIST16 DW 0\nQDIST16 DW 0\nGOAL16 DW 0\n' + EXTRAKEYVARS;
  return makeSrc(p, {
    title: p.title,
    help: ['P1: O/P KORMANY, Q/A GAZ/FEK',
      'P2: Z/X KORMANY, W/S GAZ/FEK',
      (coop ? 'COOP: MINDKETTO CELBA (' : 'VERSUS: ELOBB CELBA (') +
        dist + 'M)'],
    win: coop ? 'MINDKETTEN CELBA ERTETEK!' : 'MEGVAN A GYOZTES!',
    lose: 'BALESET! VEGE AZ UTNAK'
  }, game, data);
}

function buildAutosMc(p0) {
  if (optOn(p0, 'splitScreen')) return buildAutosMcSplit(p0);
  var p = params(p0, 'AUTOS MC');
  var width = clampInt(p.raw.roadWidth, 10, 6, 16);
  var w2 = Math.floor(width / 2);
  var dist = clampInt(p.raw.distance, 500, 100, 2000);
  var rate = 40 + p.difficulty * 25;
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('PX', 16) + setV('OPX', 16) + setV('SP', p.speed) + setV('PACE', 0) +
    setV('OF', 0) + setV('BTICK', 0) +
    'LD HL,0\nLD (DIST16),HL\nLD HL,' + dist + '\nLD (GOAL16),HL\n' +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,16\nLD A,16\nLD (HL),A\nLDIR\n' +
    'CALL AUDRAW\nCALL AUHUD\n' + prS('AUHELP', 21, 1, inkAttr) +
    'AULOOP: HALT\nCALL SCAN\n' +
    keyBit('E1', 4, 'AUACC') + keyBit('E1', 8, 'AUBRAKE') +
    incV('STICK') + 'LD A,(STICK)\nCP 4\nJP C,AUTICK\n' +
    setV('STICK', 0) +
    keyBit('K1', 1, 'AUL') + keyBit('K1', 2, 'AUR') +
    'JP AUTICK\n' +
    'AUL: LD A,(PX)\nCP 1\nJP Z,AUTICK\nLD A,(PX)\nLD (OPX),A\n' + decV('PX') +
    'CALL AUCAR\nJP AUTICK\n' +
    'AUR: LD A,(PX)\nCP 30\nJP Z,AUTICK\nLD A,(PX)\nLD (OPX),A\n' + incV('PX') +
    'CALL AUCAR\nJP AUTICK\n' +
    'AUACC: LD A,(SP)\nCP 9\nJP Z,AUTICK\n' + incV('SP') +
    'CALL AUHUD\nJP AUTICK\n' +
    'AUBRAKE: LD A,(SP)\nCP 1\nJP Z,AUTICK\n' + decV('SP') +
    'CALL AUHUD\n' +
    /* görgetés üteme a sebességtől függ */
    'AUTICK: LD A,(SP)\nLD B,A\nLD A,11\nSUB B\nLD (TMP1),A\n' +
    incV('PACE') +
    'LD A,(PACE)\nLD B,A\nLD A,(TMP1)\nCP B\nJP Z,AUSCROLL\n' +
    'JP C,AUSCROLL\nJP AULOOP\n' +
    'AUSCROLL: ' + setV('PACE', 0) +
    /* központok tolása lefelé */
    setV('IDX', 16) +
    'AUSHIFT: LD A,(IDX)\nDEC A\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD (HL),A\n' + decV('IDX') +
    'LD A,(IDX)\nOR A\nJP NZ,AUSHIFT\n' +
    'CALL RAND\nAND 7\nCP 2\nJP NC,AUKEEP\nOR A\nJP Z,AUCURVEL\n' +
    'LD HL,BUF\nLD A,(HL)\nINC A\nLD (HL),A\nJP AUKEEP\n' +
    'AUCURVEL: LD HL,BUF\nLD A,(HL)\nDEC A\nLD (HL),A\n' +
    'AUKEEP: LD HL,BUF\nLD A,(HL)\nCP 12\nJP NC,AUCLAMP2\n' +
    'LD A,12\nLD (HL),A\n' +
    'AUCLAMP2: LD HL,BUF\nLD A,(HL)\nCP 21\nJP C,AUOBS\n' +
    'LD A,20\nLD (HL),A\n' +
    /* akadály */
    'AUOBS: LD A,(OF)\nOR A\nJP Z,AUSPAWN\n' + incV('OY') +
    'LD A,(OY)\nCP 20\nJP C,AUDIST\n' + setV('OF', 0) + addScore(5) +
    'JP AUDIST\n' +
    'AUSPAWN: CALL RAND\nCP ' + rate + '\nJP NC,AUDIST\n' +
    'CALL RAND\nAUMOD: CP ' + (width - 2) + '\nJP C,AUMODD\n' +
    'SUB ' + (width - 2) + '\nJP AUMOD\n' +
    'AUMODD: LD B,A\nLD HL,BUF\nLD A,(HL)\nSUB ' + (w2 - 1) +
    '\nADD A,B\nLD (OX),A\n' + setV('OY', 3) + setV('OF', 1) +
    /* távolság */
    'AUDIST: LD HL,(DIST16)\nLD A,(SP)\nLD E,A\nLD D,0\nADD HL,DE\n' +
    'LD (DIST16),HL\n' +
    'LD A,(SP)\nCALL ADDSCORE\n' +
    /* motorhang */
    incV('BTICK') + 'LD A,(BTICK)\nCP 4\nJP C,AUDRAW2\n' +
    setV('BTICK', 0) +
    'LD A,(SP)\nADD A,A\nLD B,A\nADD A,A\nADD A,B\nLD B,A\n' +
    'LD A,90\nSUB B\nLD B,2\nCALL BEEP\n' +
    'AUDRAW2: CALL AUDRAW\nCALL AUHUD\n' +
    /* ütközés: út széle */
    'LD HL,BUF+16\nLD A,(HL)\nLD B,A\nLD A,(PX)\nSUB B\nJP NC,AUABS\n' +
    'XOR 255\nINC A\nAUABS: CP ' + w2 + '\nJP NC,LOSE\n' +
    'LD A,(OF)\nOR A\nJP Z,AUCEL\n' +
    'LD A,(OY)\nCP 19\nJP NZ,AUCEL\n' +
    'LD A,(OX)\nLD B,A\nLD A,(PX)\nSUB B\nJP NC,AUABS2\n' +
    'XOR 255\nINC A\nAUABS2: CP 2\nJP C,LOSE\n' +
    'AUCEL: LD HL,(DIST16)\nLD DE,(GOAL16)\nOR A\nSBC HL,DE\n' +
    'JP NC,WIN\nJP AULOOP\n' +
    /* út rajzolása */
    'AUDRAW: ' + setV('IDX', 0) +
    'AUDROW: LD A,(IDX)\nADD A,3\nLD B,A\nLD C,0\nLD D,' + attr(4, 4) +
    '\nLD E,32\nLD A,1\nLD (RECTH),A\nCALL FILLATTR\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD (TMP2),A\n' +
    'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nSUB ' + w2 + '\nLD C,A\n' +
    'LD D,' + attr(0, 0) + '\nLD E,' + width + '\nLD A,1\nLD (RECTH),A\n' +
    'CALL FILLATTR\n' +
    /* szegély + felezővonal */
    'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nSUB ' + w2 + '\nLD C,A\n' +
    'LD D,' + attr(7, 7) + '\nLD A,' + TILE.blank + '\nCALL CELLX\n' +
    'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nADD A,' + (w2 - 1) +
    '\nLD C,A\nLD D,' + attr(7, 7) + '\nLD A,' + TILE.blank +
    '\nCALL CELLX\n' +
    'LD A,(IDX)\nAND 1\nJP NZ,AUDNEXT\n' +
    'LD A,(IDX)\nADD A,3\nLD B,A\nLD A,(TMP2)\nLD C,A\nLD A,' +
    TILE.road + '\nCALL CELL\n' +
    'AUDNEXT: ' + incV('IDX') +
    'LD A,(IDX)\nCP 17\nJP NZ,AUDROW\n' +
    'LD A,(OF)\nOR A\nJP Z,AUCAR\n' +
    cellXYoff(TILE.bomb, 'OY', 'OX', 0) +
    'AUCAR: LD B,19\nLD A,(OPX)\nLD C,A\nLD A,' + TILE.blank + '\nCALL CELL\n' +
    cellXYoff(TILE.car, 'TMPZERO', 'PX', 19) +
    'LD A,(PX)\nLD (OPX),A\nRET\n' +
    'AUHUD: ' + prS('AUSEBSTR', 0, 0, titleAttr) +
    prNum('SP', 0, 5, titleAttr) +
    prS('AUTAVSTR', 0, 10, titleAttr) +
    prNum16('DIST16', 0, 15, titleAttr) +
    prS('PONTSTR', 0, 21, titleAttr) +
    prNum('SCORE', 0, 27, titleAttr) + 'RET\n';
  var data = 'AUSEBSTR: DB "SEB:",0\nAUTAVSTR: DB "TAV:",0\n' +
    'AUHELP: DB "O/P KORMANY Q/A GAZ CEL:' + dist + 'M",0\n' +
    'PX DB 16\nOPX DB 16\nSP DB 3\nOX DB 0\nOY DB 0\nOF DB 0\nBTICK DB 0\n' +
    'IDX DB 0\nSTICK DB 0\nTMPZERO DB 0\nDIST16 DW 0\nGOAL16 DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = KORMANY, Q/A = GAZ/FEK', 'MARADJ AZ UTON, KERULD KI',
      'AZ AKADALYOKAT! CEL: ' + dist + ' M'],
    win: 'CELBA ERTEL!', lose: 'BALESET! VEGE AZ UTNAK'
  }, game, data);
}

/* ---------------- 12. repulos_mc ---------------- */
function buildRepulosMc(p0) {
  var p = params(p0, 'REPULOS MC');
  var dist = clampInt(p.raw.distance, 300, 100, 900);
  var wind = clampInt(p.raw.wind, p.difficulty - 1, 0, 5);
  var fuel = clampInt(p.raw.fuel, 130 - p.difficulty * 12, 40, 250);
  var inkAttr = attr(p.paper, p.ink);
  var hudAttr = attr(5, 0);
  var windAsm = '';
  if (wind > 0) {
    windAsm = 'CALL RAND\nRPMOD: CP ' + (2 * wind + 1) +
      '\nJP C,RPMODD\nSUB ' + (2 * wind + 1) + '\nJP RPMOD\n' +
      'RPMODD: SUB ' + wind + '\nLD B,A\nLD A,(ALT)\nADD A,B\nLD (ALT),A\n';
  }
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('PACE', 0) + setV('ALT', 50) + setV('SPD', 60) +
    setV('THR', 5) + setV('FUEL', fuel) + setV('DIST0', 0) +
    setV('FTICK', 0) +
    'LD HL,' + dist + '\nLD (DIST16),HL\n' +
    setV('IDX', 0) +
    'RPINIT: LD A,(IDX)\nADD A,A\nADD A,A\nADD A,A\nLD B,A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,B\nLD (HL),A\n' +
    incV('IDX') + 'LD A,(IDX)\nCP 6\nJP NZ,RPINIT\n' +
    'CALL RPDRAW\n' + prS('RPHELP', 22, 1, inkAttr) +
    'RPLOOP: HALT\nCALL SCAN\n' + paceGate(6, 'RPLOOP') +
    keyBit('E1', 2, 'RPTHR') + keyBit('E1', 1, 'RPTHD') +
    'JP RPALT\n' +
    'RPTHR: LD A,(THR)\nCP 9\nJP Z,RPALT\n' + incV('THR') + 'JP RPALT\n' +
    'RPTHD: LD A,(THR)\nOR A\nJP Z,RPALT\n' + decV('THR') +
    'RPALT: ' + keyBit('K1', 4, 'RPUP') + keyBit('K1', 8, 'RPDOWN') +
    'JP RPPHYS\n' +
    'RPUP: LD A,(ALT)\nADD A,3\nLD (ALT),A\nJP RPPHYS\n' +
    'RPDOWN: LD A,(ALT)\nSUB 3\nLD (ALT),A\n' +
    'RPPHYS: LD A,(THR)\nADD A,A\nLD B,A\nLD A,(SPD)\nADD A,B\nSUB 8\n' +
    'LD (SPD),A\nCP 20\nJP NC,RPSPD2\n' +
    setV('SPD', 20) + 'LD A,(ALT)\nSUB 4\nLD (ALT),A\n' +
    'RPSPD2: LD A,(SPD)\nCP 121\nJP C,RPALT2\n' + setV('SPD', 120) +
    'RPALT2: ' + decV('ALT') + windAsm +
    'LD A,(ALT)\nCP 101\nJP C,RPDIST\nCP 128\nJP NC,RPDIST\n' +
    setV('ALT', 100) +
    'RPDIST: LD A,(SPD)\nSRL A\nSRL A\nSRL A\nLD E,A\nLD D,0\n' +
    'LD HL,(DIST16)\nOR A\nSBC HL,DE\nJP NC,RPDISTOK\n' +
    'LD HL,0\n' + setV('DIST0', 1) +
    'RPDISTOK: LD (DIST16),HL\n' +
    incV('FTICK') + 'LD A,(FTICK)\nCP 2\nJP C,RPCLOUD\n' +
    setV('FTICK', 0) + decV('FUEL') +
    'LD A,(FUEL)\nOR A\nJP Z,LOSE\n' +
    /* felhők görgetése */
    'RPCLOUD: ' + setV('IDX', 0) +
    'RPCLOUDL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nSUB 2\nCP 32\nJP C,RPCLOUDS\nLD A,30\n' +
    'RPCLOUDS: LD (HL),A\n' + incV('IDX') +
    'LD A,(IDX)\nCP 6\nJP NZ,RPCLOUDL\n' +
    'CALL RPDRAW\n' +
    'LD A,(ALT)\nCP 15\nJP NC,RPCHECK\n' + beepS(30, 15) +
    'RPCHECK: LD A,(ALT)\nOR A\nJP Z,RPLAND\nCP 128\nJP NC,RPLAND\n' +
    'LD A,(DIST0)\nOR A\nJP Z,RPLOOP\n' +
    /* kifutó fölött vagyunk */
    'RPLAND: LD A,(DIST0)\nOR A\nJP Z,LOSE\n' +
    'LD A,(ALT)\nCP 128\nJP NC,RPWINCHK\nCP 13\nJP NC,LOSE\n' +
    'RPWINCHK: LD A,(SPD)\nCP 71\nJP NC,LOSE\nJP WIN\n' +
    /* jelenet */
    'RPDRAW: LD A,' + attr(5, 5) + '\nCALL INITSCR\n' +
    fillAttr(19, 0, 32, 3, attr(4, 4)) +
    /* kifutó a cél közelében */
    'LD HL,(DIST16)\nLD DE,60\nOR A\nSBC HL,DE\nJP NC,RPCLOUDD\n' +
    fillAttr(19, 18, 14, 1, attr(0, 0)) +
    prS('RPRUNSTR', 18, 20, attr(5, 0)) +
    'RPCLOUDD: ' + setV('IDX', 0) +
    'RPCDD: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,RPCLOUDY\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\n' +
    'ADD HL,DE\nLD A,(HL)\nLD C,A\nLD A,' + TILE.cloud + '\nCALL CELL\n' +
    incV('IDX') + 'LD A,(IDX)\nCP 6\nJP NZ,RPCDD\n' +
    /* repülő sor: 18 - ALT/6 */
    'LD A,(ALT)\nCP 128\nJP C,RPROW\nLD A,0\n' +
    'RPROW: ' + setV('TMP1', 0) +
    'RPROWL: CP 6\nJP C,RPROWD\nSUB 6\n' + incV('TMP1') + 'JP RPROWL\n' +
    'RPROWD: LD A,18\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,B\nSUB C\n' +
    'CP 2\nJP NC,RPROWOK\nLD A,2\n' +
    'RPROWOK: LD B,A\nLD C,8\nLD D,' + attr(5, 2) + '\nLD A,' +
    TILE.plane + '\nCALL CELLX\n' +
    /* HUD */
    prS('RPMAGSTR', 0, 0, hudAttr) + prNum('ALT', 0, 5, hudAttr) +
    prS('RPSEBSTR', 0, 10, hudAttr) + prNum('SPD', 0, 15, hudAttr) +
    prS('RPTAVSTR', 0, 20, hudAttr) + prNum16('DIST16', 0, 25, hudAttr) +
    prS('RPUZEMSTR', 1, 0, hudAttr) + prNum('FUEL', 1, 6, hudAttr) +
    prS('RPGAZSTR', 1, 12, hudAttr) + prNum('THR', 1, 17, hudAttr) +
    prS('RPHELP', 22, 1, inkAttr) + 'RET\n';
  var data = 'RPCLOUDY: DB 3,5,2,6,4,7\n' +
    'RPMAGSTR: DB "MAG:",0\nRPSEBSTR: DB "SEB:",0\n' +
    'RPTAVSTR: DB "TAV:",0\nRPUZEMSTR: DB "UZEM:",0\n' +
    'RPGAZSTR: DB "GAZ:",0\nRPRUNSTR: DB "KIFUTO",0\n' +
    'RPHELP: DB "Q/A EMELKEDES P/O GAZ",0\n' +
    'ALT DB 50\nSPD DB 60\nTHR DB 5\nFUEL DB 0\nFTICK DB 0\n' +
    'DIST0 DB 0\nIDX DB 0\nDIST16 DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['Q/A = EMELKEDES/SULLYEDES', 'P/O = GAZ FEL/LE',
      'SZALLJ LE LASSAN, ALACSONYAN!'],
    win: 'SIMA LESZALLAS!', lose: 'LEZUHANTAL VAGY ELFOGYOTT AZ UZEM'
  }, game, data);
}

/* ---------------- 13. vonatos_mc ---------------- */
/* ---------------- vonatos_mc osztott képernyő ----------------
   splitScreen "versus"|"coop": felső fél P1 (Q/A gáz,
   SPACE fék), alsó fél P2 (W/S gáz, C fék). */
function buildVonatosMcSplit(p0) {
  var p = params(p0, 'VONATOS MC');
  var stations = clampInt(p.raw.stations, 3, 2, 6);
  var dist = clampInt(p.raw.distance, 90, 60, 120);
  var time = clampInt(p.raw.time, 240 - p.difficulty * 20, 60, 250);
  var coop = optStr(p0, 'splitScreen') === 'coop';
  var inkAttr = attr(p.paper, p.ink);
  var hudAttr = attr(5, 0);
  var titleAttr = attr(p.paper, p.accent);
  function drawHalf(L, roff, spd, thr, dst, stn, off, label) {
    return L + 'DRAW: ' +
      'LD A,6\nLD (RECTH),A\nLD B,' + (roff + 1) + '\nLD C,0\nLD D,' +
      attr(5, 5) + '\nLD E,32\nCALL FILLATTR\n' +
      'LD A,4\nLD (RECTH),A\nLD B,' + (roff + 7) + '\nLD C,0\nLD D,' +
      attr(4, 4) + '\nLD E,32\nCALL FILLATTR\n' +
      'LD A,1\nLD (RECTH),A\nLD B,' + (roff + 10) + '\nLD C,0\nLD D,' +
      attr(0, 0) + '\nLD E,32\nCALL FILLATTR\n' +
      /* fák */
      setV('IDX', 0) +
      L + 'TREE: LD A,(IDX)\nADD A,A\nADD A,A\nADD A,A\nLD B,A\n' +
      'LD A,(IDX)\nSUB B\nXOR 255\nINC A\nLD B,A\n' +
      'LD A,(' + off + ')\nLD C,A\nLD A,B\nSUB C\nAND 31\nLD C,A\n' +
      'LD B,' + (roff + 6) + '\nLD A,' + TILE.tree + '\nCALL CELL\n' +
      incV('IDX') + 'LD A,(IDX)\nCP 5\nJP NZ,' + L + 'TREE\n' +
      /* talpfák */
      setV('IDX', 0) +
      L + 'TIE: LD A,(IDX)\nADD A,A\nADD A,A\nLD B,A\n' +
      'LD A,(' + off + ')\nAND 3\nLD C,A\nLD A,B\nSUB C\nCP 32\n' +
      'JP NC,' + L + 'TIEN\nLD C,A\nLD B,' + (roff + 10) +
      '\nLD A,' + TILE.track + '\nCALL CELL\n' +
      L + 'TIEN: ' + incV('IDX') + 'LD A,(IDX)\nCP 9\nJP NZ,' +
      L + 'TIE\n' +
      /* állomás */
      'LD A,(' + dst + ')\nCP 21\nJP NC,' + L + 'TRAIN\n' +
      'ADD A,8\nLD (TMP1),A\n' +
      'LD B,' + (roff + 8) + '\nLD A,(TMP1)\nLD C,A\nLD A,' +
      TILE.station + '\nCALL CELL\n' +
      'LD B,' + (roff + 7) + '\nLD A,(TMP1)\nLD C,A\nLD A,' +
      TILE.signal + '\nCALL CELL\n' +
      L + 'TRAIN: ' + cellImm(TILE.wagon, roff + 9, 5) +
      cellImm(TILE.wagon, roff + 9, 6) +
      cellImm(TILE.loco, roff + 9, 7) +
      'LD A,(' + spd + ')\nOR A\nJP Z,' + L + 'HUD\n' +
      cellImm(TILE.cloud, roff + 8, 7) +
      L + 'HUD: ' + prS(label, roff, 0, hudAttr) +
      prS('VNSEBSTR', roff, 3, hudAttr) +
      prNum(spd, roff, 8, hudAttr) +
      prS('VNTAVSTR', roff, 12, hudAttr) +
      'LD A,(' + dst + ')\nCP 128\nJP C,' + L + 'DPOS\n' +
      'LD A,45\nLD B,' + roff + '\nLD C,17\nLD D,' + hudAttr +
      '\nCALL PRCH\nLD A,(' + dst + ')\nXOR 255\nINC A\n' +
      'LD B,' + roff + '\nLD C,18\nLD D,' + hudAttr +
      '\nCALL PRNUM8\nJP ' + L + 'HUD2\n' +
      L + 'DPOS: ' + prNum(dst, roff, 17, hudAttr) +
      L + 'HUD2: ' + prS('VNSTN2STR', roff, 21, hudAttr) +
      prNum(stn, roff, 28, hudAttr) + 'RET\n';
  }
  function stepHalf(cfg) {
    var L = cfg.pre;
    return L + 'STEP: LD A,(' + cfg.fin + ')\nOR A\nRET NZ\n' +
      'LD A,(' + cfg.spd + ')\nLD B,A\nLD A,(' + cfg.thr +
      ')\nCP B\nJP Z,' + L + 'MOVE\nJP C,' + L + 'SLOW\n' +
      incV(cfg.spd) + 'JP ' + L + 'MOVE\n' +
      L + 'SLOW: ' + decV(cfg.spd) +
      L + 'MOVE: LD A,(' + cfg.dst + ')\nLD B,A\nLD A,(' + cfg.spd +
      ')\nLD C,A\nLD A,B\nSUB C\nLD (' + cfg.dst + '),A\n' +
      'LD A,(' + cfg.off + ')\nLD B,A\nLD A,(' + cfg.spd +
      ')\nADD A,B\nLD (' + cfg.off + '),A\n' +
      'LD A,(' + cfg.dst + ')\nCP 128\nJP C,' + L + 'STOP\n' +
      'LD A,(' + cfg.spd + ')\nCP 8\nJP NC,' +
      (coop ? 'LOSE' : 'VNMATCHEND' + cfg.other) + '\n' +
      'LD A,(' + cfg.dst + ')\nCP 236\nJP C,' +
      (coop ? 'LOSE' : 'VNMATCHEND' + cfg.other) + '\n' +
      L + 'STOP: LD A,(' + cfg.spd + ')\nOR A\nRET NZ\n' +
      'LD A,(' + cfg.dst + ')\nCP 6\nJP C,' + L + 'ARRIVE\n' +
      'CP 251\nJP NC,' + L + 'ARRIVE\nRET\n' +
      L + 'ARRIVE: ' + addScore(50) + beepS(45, 30) +
      incV(cfg.stn) + 'LD A,(' + cfg.stn + ')\nCP ' + stations +
      '\nJP NZ,' + L + 'NEXT\n' +
      (coop
        ? setV(cfg.fin, 1) +
          'LD A,(FIN1)\nLD B,A\nLD A,(FIN2)\nAND B\nOR A\n' +
          'JP NZ,WIN\nRET\n'
        : 'JP VNMATCHEND' + cfg.me + '\n') +
      L + 'NEXT: ' + setV(cfg.dst, dist) + setV(cfg.thr, 0) +
      'RET\n';
  }
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) +
    setV('SPD', 0) + setV('THR', 0) + setV('DIST', dist) +
    setV('STN', 0) + setV('OFF', 0) +
    setV('QSPD', 0) + setV('QTHR', 0) + setV('QDIST', dist) +
    setV('QSTN', 0) + setV('QOFF', 0) +
    setV('FIN1', 0) + setV('FIN2', 0) +
    'LD A,' + attr(5, 5) + '\nCALL INITSCR\nCALL VNDRAWALL\n' +
    'VNLOOP: HALT\nCALL SCAN\nCALL SCAN3\n' +
    incV('FRAME') + 'LD A,(FRAME)\nCP 50\nJP C,VNTICK2\n' +
    setV('FRAME', 0) + decV('TIME') +
    'LD A,(TIME)\nOR A\nJP Z,LOSE\nVNTICK2:\n' +
    keyBit('E1', 4, 'VNTHR') + keyBit('E1', 8, 'VNTHD') +
    keyBit('K1', 16, 'VNBRAKE') + 'JP VN2IN\n' +
    'VNTHR: LD A,(THR)\nCP 9\nJP Z,VN2IN\n' + incV('THR') +
    beepS(60, 10) + 'JP VN2IN\n' +
    'VNTHD: LD A,(THR)\nOR A\nJP Z,VN2IN\n' + decV('THR') +
    'JP VN2IN\n' +
    'VNBRAKE: ' + setV('THR', 0) +
    'LD A,(SPD)\nOR A\nJP Z,VN2IN\n' + decV('SPD') + beepS(100, 12) +
    'VN2IN: ' + keyBit('E3', 4, 'VN2THR') +
    keyBit('E3', 8, 'VN2THD') + keyBit('K3', 16, 'VN2BRAKE') +
    'JP VNPHYS\n' +
    'VN2THR: LD A,(QTHR)\nCP 9\nJP Z,VNPHYS\n' + incV('QTHR') +
    beepS(65, 10) + 'JP VNPHYS\n' +
    'VN2THD: LD A,(QTHR)\nOR A\nJP Z,VNPHYS\n' + decV('QTHR') +
    'JP VNPHYS\n' +
    'VN2BRAKE: ' + setV('QTHR', 0) +
    'LD A,(QSPD)\nOR A\nJP Z,VNPHYS\n' + decV('QSPD') +
    beepS(105, 12) +
    'VNPHYS: ' + paceGate(5, 'VNLOOP') +
    'CALL VN1STEP\nCALL VN2STEP\nCALL VNDRAWALL\n' +
    'JP VNLOOP\n' +
    'VNDRAWALL: CALL VN1DRAW\nCALL VN2DRAW\n' +
    'LD A,1\nLD (RECTH),A\nLD B,11\nLD C,0\nLD D,' + attr(0, 0) +
    '\nLD E,32\nCALL FILLATTR\n' +
    prS('VNMODE', 11, 4, titleAttr) +
    prS('IDOSTR', 11, 24, titleAttr) + prNum('TIME', 11, 28, titleAttr) +
    'RET\n' +
    drawHalf('VN1', 0, 'SPD', 'THR', 'DIST', 'STN', 'OFF', 'VNP1STR') +
    drawHalf('VN2', 12, 'QSPD', 'QTHR', 'QDIST', 'QSTN', 'QOFF',
      'VNP2STR') +
    stepHalf({ pre: 'VN1', spd: 'SPD', thr: 'THR', dst: 'DIST',
      stn: 'STN', off: 'OFF', fin: 'FIN1', me: 1, other: 2 }) +
    stepHalf({ pre: 'VN2', spd: 'QSPD', thr: 'QTHR', dst: 'QDIST',
      stn: 'QSTN', off: 'QOFF', fin: 'FIN2', me: 2, other: 1 }) +
    (!coop ? [1, 2].map(function (n) {
      return 'VNMATCHEND' + n + ': LD A,' + attr(p.paper, p.paper) +
        '\nCALL INITSCR\n' + prS('VNWINSTR', 10, 6, titleAttr) +
        'LD A,' + (48 + n) + '\nLD B,10\nLD C,14\nLD D,' +
        titleAttr + '\nCALL PRCH\n' +
        prS('PRESSSTR', 14, 6, inkAttr) +
        'CALL WAITRELEASE\nCALL WAITKEY\nJP WIN\n';
    }).join('') : '') +
    extraKeysAsm();
  var data = 'VNP1STR: DB "P1",0\nVNP2STR: DB "P2",0\n' +
    'VNSEBSTR: DB "SEB:",0\nVNTAVSTR: DB "TAV:",0\n' +
    'VNSTN2STR: DB "ALL:",0\n' +
    'VNMODE: DB "' + (coop ? 'COOP' : 'VERSUS') +
    ' P1 Q/A P2 W/S",0\n' +
    (!coop ? 'VNWINSTR: DB "JATEKOS   GYOZOTT!",0\n' : '') +
    'SPD DB 0\nTHR DB 0\nDIST DB 0\nSTN DB 0\nOFF DB 0\n' +
    'QSPD DB 0\nQTHR DB 0\nQDIST DB 0\nQSTN DB 0\nQOFF DB 0\n' +
    'FIN1 DB 0\nFIN2 DB 0\nIDX DB 0\n' + EXTRAKEYVARS;
  return makeSrc(p, {
    title: p.title,
    help: ['P1 FELUL: Q/A GAZ, SPACE FEK',
      'P2 ALUL: W/S GAZ, C FEK',
      (coop ? 'COOP: ' : 'VERSUS: ') + stations +
        ' ALLOMAS, ALLJ MEG PONTOSAN!'],
    win: coop ? 'MINDKET VONAT CELBA ERT!' : 'MEGVAN A GYOZTES!',
    lose: 'KISIKLAS VAGY LEJART AZ IDO'
  }, game, data);
}

function buildVonatosMc(p0) {
  if (optOn(p0, 'splitScreen')) return buildVonatosMcSplit(p0);
  var p = params(p0, 'VONATOS MC');
  var stations = clampInt(p.raw.stations, 3, 2, 6);
  var dist = clampInt(p.raw.distance, 90, 60, 120);
  var time = clampInt(p.raw.time, 240 - p.difficulty * 20, 60, 250);
  var inkAttr = attr(p.paper, p.ink);
  var hudAttr = attr(5, 0);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('SPD', 0) +
    setV('THR', 0) + setV('DIST', dist) + setV('STN', 0) +
    setV('OFF', 0) +
    'CALL VNDRAW\n' + prS('VNHELP', 22, 1, inkAttr) +
    'VNLOOP: HALT\nCALL TICK\nCALL SCAN\n' + paceGate(5, 'VNLOOP') +
    keyBit('E1', 4, 'VNTHR') + keyBit('E1', 8, 'VNTHD') +
    keyBit('K1', 16, 'VNBRAKE') + 'JP VNPHYS\n' +
    'VNTHR: LD A,(THR)\nCP 9\nJP Z,VNPHYS\n' + incV('THR') +
    beepS(60, 10) + 'JP VNPHYS\n' +
    'VNTHD: LD A,(THR)\nOR A\nJP Z,VNPHYS\n' + decV('THR') +
    'JP VNPHYS\n' +
    'VNBRAKE: ' + setV('THR', 0) +
    'LD A,(SPD)\nOR A\nJP Z,VNPHYS\n' + decV('SPD') + beepS(100, 15) +
    'VNPHYS: LD A,(SPD)\nLD B,A\nLD A,(THR)\nCP B\nJP Z,VNMOVE\n' +
    'JP C,VNSLOW\n' + incV('SPD') + 'JP VNMOVE\n' +
    'VNSLOW: ' + decV('SPD') +
    'VNMOVE: LD A,(DIST)\nLD B,A\nLD A,(SPD)\nLD C,A\nLD A,B\nSUB C\n' +
    'LD (DIST),A\n' +
    'LD A,(OFF)\nLD B,A\nLD A,(SPD)\nADD A,B\nLD (OFF),A\n' +
    'CALL VNDRAW\n' +
    /* kisiklás: állomáson túl gyorsan */
    'LD A,(DIST)\nCP 128\nJP C,VNSTOP\n' +
    'LD A,(SPD)\nCP 8\nJP NC,LOSE\n' +
    'LD A,(DIST)\nCP 236\nJP C,LOSE\n' +
    /* megállás az állomáson */
    'VNSTOP: LD A,(SPD)\nOR A\nJP NZ,VNLOOP\n' +
    'LD A,(DIST)\nCP 6\nJP C,VNARRIVE\nCP 251\nJP NC,VNARRIVE\n' +
    'JP VNLOOP\n' +
    'VNARRIVE: ' + addScore(50) + beepS(45, 30) + beepS(30, 50) +
    incV('STN') + 'LD A,(STN)\nCP ' + stations + '\nJP Z,WIN\n' +
    setV('DIST', dist) + setV('THR', 0) + 'CALL VNDRAW\nJP VNLOOP\n' +
    /* jelenet */
    'VNDRAW: LD A,' + attr(5, 5) + '\nCALL INITSCR\n' +
    fillAttr(16, 0, 32, 6, attr(4, 4)) +
    fillAttr(20, 0, 32, 1, attr(0, 0)) +
    /* fák */
    setV('IDX', 0) +
    'VNTREE: LD A,(IDX)\nADD A,A\nADD A,A\nADD A,A\nLD B,A\n' +
    'LD A,(IDX)\nSUB B\nXOR 255\nINC A\nLD B,A\n' +
    /* IDX*7 = IDX*8-IDX, fenti számítás B-ben; x=(IDX*7-OFF)&31 */
    'LD A,(OFF)\nLD C,A\nLD A,B\nSUB C\nAND 31\nLD C,A\nLD B,15\n' +
    'LD A,' + TILE.tree + '\nCALL CELL\n' +
    incV('IDX') + 'LD A,(IDX)\nCP 5\nJP NZ,VNTREE\n' +
    /* talpfák */
    setV('IDX', 0) +
    'VNTIE: LD A,(IDX)\nADD A,A\nADD A,A\nLD B,A\nLD A,(OFF)\nAND 3\n' +
    'LD C,A\nLD A,B\nSUB C\nCP 32\nJP NC,VNTIEN\nLD C,A\nLD B,20\n' +
    'LD A,' + TILE.track + '\nCALL CELL\n' +
    'VNTIEN: ' + incV('IDX') +
    'LD A,(IDX)\nCP 9\nJP NZ,VNTIE\n' +
    /* állomás, ha közel van */
    'LD A,(DIST)\nCP 21\nJP NC,VNTRAIN\n' +
    'ADD A,8\nLD (TMP1),A\n' +
    'LD B,17\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.station + '\nCALL CELL\n' +
    'LD B,16\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.signal + '\nCALL CELL\n' +
    prS('VNSTNSTR', 14, 20, hudAttr) +
    /* vonat */
    'VNTRAIN: ' + cellImm(TILE.wagon, 19, 5) +
    cellImm(TILE.wagon, 19, 6) + cellImm(TILE.loco, 19, 7) +
    'LD A,(SPD)\nOR A\nJP Z,VNHUD\n' + cellImm(TILE.cloud, 18, 7) +
    'VNHUD: ' + prS('VNSEBSTR', 0, 0, hudAttr) +
    prNum('SPD', 0, 5, hudAttr) +
    prS('VNTAVSTR', 0, 10, hudAttr) +
    /* előjeles távolság */
    'LD A,(DIST)\nCP 128\nJP C,VNDPOS\n' +
    'LD A,45\nLD B,0\nLD C,15\nLD D,' + hudAttr + '\nCALL PRCH\n' +
    'LD A,(DIST)\nXOR 255\nINC A\nLD B,0\nLD C,16\nLD D,' + hudAttr +
    '\nCALL PRNUM8\nJP VNHUD2\n' +
    'VNDPOS: ' + prNum('DIST', 0, 15, hudAttr) +
    'VNHUD2: ' + prS('VNSTN2STR', 0, 20, hudAttr) +
    prNum('STN', 0, 27, hudAttr) +
    prS('IDOSTR', 1, 0, hudAttr) + prNum('TIME', 1, 5, hudAttr) +
    prS('PONTSTR', 1, 10, hudAttr) + prNum('SCORE', 1, 16, hudAttr) +
    prS('VNGAZSTR', 1, 21, hudAttr) + prNum('THR', 1, 26, hudAttr) +
    prS('VNHELP', 22, 1, inkAttr) + 'RET\n';
  var data = 'VNSEBSTR: DB "SEB:",0\nVNTAVSTR: DB "TAV:",0\n' +
    'VNSTNSTR: DB "ALLOMAS",0\nVNSTN2STR: DB "ALLOMAS:",0\n' +
    'VNGAZSTR: DB "GAZ:",0\n' +
    'VNHELP: DB "Q/A GAZ SPACE FEK, ALLJ MEG!",0\n' +
    'SPD DB 0\nTHR DB 0\nDIST DB 0\nSTN DB 0\nOFF DB 0\nIDX DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['Q/A = GAZ, SPACE = FEK', 'ALLJ MEG AZ ALLOMASON!',
      stations + ' ALLOMAS, OVATOSAN!'],
    win: 'MINDEN ALLOMAS KESZ!', lose: 'KISIKLOTTAL VAGY LEJART AZ IDO'
  }, game, data);
}

/* ---------------- 14. openttd_mc ---------------- */
function buildOpenttdMc(p0) {
  var p = params(p0, 'VASUT MAGNAT MC');
  var goal = clampInt(p.raw.goal, 1000, 300, 5000);
  var money = clampInt(p.raw.money, 300, 50, 2000);
  var cost = clampInt(p.raw.cost, 250, 50, 1000);
  var months = clampInt(p.raw.months, 36, 6, 120);
  var towns = [[3,4],[14,3],[27,5],[24,15],[10,17],[3,12]];
  var sizes = [40,55,70,50,45,35];
  var names = ['ALFA','BETA','GAMMA','DELTA','OMEGA','ZETA'];
  var div = paceDiv(p.speed, 12);
  /* sínpálya cellái (Manhattan-útvonal városról városra) */
  var track = [];
  var seen = {};
  for (var i = 0; i < 6; i++) {
    var a = towns[i], b = towns[(i + 1) % 6];
    var x = a[0], y = a[1];
    while (x !== b[0]) {
      if (!seen[x + ',' + y]) { seen[x + ',' + y] = 1; track.push(x, y); }
      x += Math.sign(b[0] - x);
    }
    while (y !== b[1]) {
      if (!seen[x + ',' + y]) { seen[x + ',' + y] = 1; track.push(x, y); }
      y += Math.sign(b[1] - y);
    }
  }
  /* vonatok: BUF=x, BUF+16=y, BUF+32=célváros, BUF+64=városméret */
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('PACE', 0) + setV('NV', 1) + setV('MONTH', 1) +
    setV('MTICK', 0) + setV('PASS', 0) +
    'LD HL,' + money + '\nLD (MONEY16),HL\n' +
    'LD HL,' + goal + '\nLD (GOAL16),HL\n' +
    /* városméretek másolása */
    'LD HL,TOWNSIZE\nLD DE,BUF+64\nLD BC,6\nLDIR\n' +
    /* első vonat */
    'LD HL,BUF\nLD A,' + towns[0][0] + '\nLD (HL),A\n' +
    'LD HL,BUF+16\nLD A,' + towns[0][1] + '\nLD (HL),A\n' +
    'LD HL,BUF+32\nLD A,1\nLD (HL),A\n' +
    'CALL OTSTATIC\nCALL OTHUD\nCALL OTTRAINS\n' +
    prS('OTHELP', 22, 1, attr(4, 0)) +
    'OTLOOP: HALT\nCALL SCAN\n' +
    keyBit('E2', 16, 'OTBUY') + 'JP OTTICK\n' +
    'OTBUY: LD A,(NV)\nCP 3\nJP Z,OTNOBUY\n' +
    'LD HL,(MONEY16)\nLD DE,' + cost + '\nOR A\nSBC HL,DE\n' +
    'JP C,OTNOBUY\nLD (MONEY16),HL\n' +
    /* új vonat a NV indexre */
    'LD A,(NV)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,' + towns[0][0] + '\nLD (HL),A\n' +
    'LD A,(NV)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,' + towns[0][1] + '\nLD (HL),A\n' +
    'LD A,(NV)\nLD E,A\nLD D,0\nLD HL,BUF+32\nADD HL,DE\n' +
    'LD A,1\nLD (HL),A\n' +
    incV('NV') + beepS(40, 25) + beepS(28, 35) +
    'CALL OTHUD\nCALL OTTRAINS\nJP OTTICK\n' +
    'OTNOBUY: ' + beepS(140, 30) +
    /* hónap ütem */
    'OTTICK: ' + incV('MTICK') +
    'LD A,(MTICK)\nCP 120\nJP C,OTMOVE\n' + setV('MTICK', 0) +
    incV('MONTH') +
    'LD A,(NV)\nADD A,A\nADD A,A\nADD A,A\n' +
    'LD E,A\nLD D,0\nLD HL,(MONEY16)\nOR A\nSBC HL,DE\nJP C,LOSE\n' +
    'LD (MONEY16),HL\nCALL OTHUD\n' +
    'LD A,(MONTH)\nCP ' + (months + 1) + '\nJP Z,LOSE\n' +
    /* vonatok mozgatása */
    'OTMOVE: ' + paceGate(div, 'OTLOOP') +
    setV('IDX', 0) +
    'OTMOVEL: CALL OTMOVE1\n' + incV('IDX') +
    'LD A,(IDX)\nLD B,A\nLD A,(NV)\nCP B\nJP NZ,OTMOVEL\nJP OTLOOP\n' +
    /* egy vonat (IDX) */
    'OTMOVE1: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP1),A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP2),A\n' +
    'CALL OTUNDER\n' +
    /* célváros koordinátái TMP3/TMP4 */
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+32\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TGT),A\nLD E,A\nLD D,0\nLD HL,TOWNX\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP3),A\n' +
    'LD A,(TGT)\nLD E,A\nLD D,0\nLD HL,TOWNY\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP4),A\n' +
    'LD A,(TMP1)\nLD B,A\nLD A,(TMP3)\nCP B\nJP Z,OTMOVEY\n' +
    'JP C,OTLEFT\n' + incV('TMP1') + 'JP OTSTORE\n' +
    'OTLEFT: ' + decV('TMP1') + 'JP OTSTORE\n' +
    'OTMOVEY: LD A,(TMP2)\nLD B,A\nLD A,(TMP4)\nCP B\nJP Z,OTARRIVE\n' +
    'JP C,OTUP\n' + incV('TMP2') + 'JP OTSTORE\n' +
    'OTUP: ' + decV('TMP2') +
    'OTSTORE: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\n' +
    'LD A,(TMP1)\nLD (HL),A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(TMP2)\nLD (HL),A\n' +
    'LD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.train +
    '\nCALL CELL\n' +
    /* megérkezett? */
    'LD A,(TMP1)\nLD B,A\nLD A,(TMP3)\nCP B\nRET NZ\n' +
    'LD A,(TMP2)\nLD B,A\nLD A,(TMP4)\nCP B\nRET NZ\n' +
    'OTARRIVE: CALL OTSERVE\nRET\n' +
    /* állomási bevétel */
    'OTSERVE: LD A,(TGT)\nLD E,A\nLD D,0\nLD HL,BUF+64\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP1),A\n' +
    'CALL RAND\nAND 15\nCP 10\nJP C,OTSERVE2\nSUB 10\n' +
    'OTSERVE2: LD (FARE),A\nLD A,(TMP1)\n' + setV('TMP2', 0) +
    'OTSERVEM: CP 5\nJP C,OTSERVED\nSUB 5\n' + incV('TMP2') +
    'JP OTSERVEM\n' +
    'OTSERVED: LD A,(TMP2)\nLD B,A\nLD A,(FARE)\nADD A,B\nADD A,10\n' +
    'LD (FARE),A\n' +
    'LD E,A\nLD D,0\nLD HL,(MONEY16)\nADD HL,DE\nLD (MONEY16),HL\n' +
    /* utasok */
    'LD A,(TMP1)\n' + setV('TMP2', 0) +
    'OTPASS: CP 5\nJP C,OTPASSD\nSUB 5\n' + incV('TMP2') + 'JP OTPASS\n' +
    'OTPASSD: CALL RAND\nAND 15\nCP 10\nJP C,OTPASS2\nSUB 10\n' +
    'OTPASS2: LD B,A\nLD A,(TMP2)\nADD A,B\nLD B,A\nLD A,(PASS)\n' +
    'ADD A,B\nJP NC,OTPASS3\nLD A,255\nOTPASS3: LD (PASS),A\n' +
    /* város nő */
    'CALL RAND\nAND 15\nADD A,5\nLD B,A\nLD A,(TMP1)\nADD A,B\n' +
    'CP 201\nJP C,OTGROW\nLD A,200\n' +
    'OTGROW: LD B,A\nLD A,(TGT)\nLD E,A\nLD D,0\nLD HL,BUF+64\n' +
    'ADD HL,DE\nLD A,B\nLD (HL),A\n' +
    /* következő cél */
    'LD A,(TGT)\nINC A\nCP 6\nJP NZ,OTNEXT\nLD A,0\n' +
    'OTNEXT: LD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+32\n' +
    'ADD HL,DE\nLD A,B\nLD (HL),A\n' +
    /* üzenet + HUD + győzelem */
    prS('OTMSGSTR', 21, 1, attr(0, 6)) +
    'LD A,(TGT)\nADD A,A\nLD E,A\nLD D,0\nLD HL,TOWNNAMES\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\nLD B,21\nLD C,11\nLD D,' +
    attr(0, 6) + '\nCALL PRINT\n' +
    'LD A,43\nLD B,21\nLD C,17\nLD D,' + attr(0, 6) + '\nCALL PRCH\n' +
    prNum('FARE', 21, 18, attr(0, 6)) +
    beepS(40, 20) + 'CALL OTHUD\n' +
    'LD HL,(MONEY16)\nLD DE,(GOAL16)\nOR A\nSBC HL,DE\nJP NC,WIN\nRET\n' +
    /* alatta lévő cella újrarajzolása (TMP1=x TMP2=y) */
    'OTUNDER: ' + setV('MC', 0) +
    'OTUNDERL: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,TOWNX\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD A,(TMP1)\nCP B\nJP NZ,OTUNDERN\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,TOWNY\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD A,(TMP2)\nCP B\nJP NZ,OTUNDERN\n' +
    'LD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.station +
    '\nCALL CELL\nRET\n' +
    'OTUNDERN: ' + incV('MC') +
    'LD A,(MC)\nCP 6\nJP NZ,OTUNDERL\n' +
    'LD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.track +
    '\nCALL CELL\nRET\n' +
    /* statikus térkép */
    'OTSTATIC: LD A,' + attr(4, 4) + '\nCALL INITSCR\n' +
    'LD HL,TRACKDATA\nLD (TRKP),HL\n' +
    'OTTRACKL: LD HL,(TRKP)\nLD A,(HL)\nCP 255\nJP Z,OTTOWNS\n' +
    'LD (TMP1),A\nINC HL\nLD A,(HL)\nLD (TMP2),A\nINC HL\nLD (TRKP),HL\n' +
    'LD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.track +
    '\nCALL CELL\nJP OTTRACKL\n' +
    'OTTOWNS: ' + setV('MC', 0) +
    'OTTOWNL: LD A,(MC)\nLD E,A\nLD D,0\nLD HL,TOWNY\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP2),A\n' +
    'LD A,(MC)\nLD E,A\nLD D,0\nLD HL,TOWNX\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP1),A\n' +
    'LD A,(TMP2)\nLD B,A\nLD A,(TMP1)\nLD C,A\nLD A,' + TILE.station +
    '\nCALL CELL\n' +
    'LD A,(MC)\nADD A,A\nLD E,A\nLD D,0\nLD HL,TOWNNAMES\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD A,(TMP2)\nDEC A\nLD B,A\nLD A,(TMP1)\nSUB 2\nLD C,A\nLD D,' +
    attr(4, 0) + '\nCALL PRINT\n' +
    incV('MC') + 'LD A,(MC)\nCP 6\nJP NZ,OTTOWNL\nRET\n' +
    'OTTRAINS: ' + setV('IDX', 0) +
    'OTTRAINL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+16\nADD HL,DE\n' +
    'LD A,(HL)\nLD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF\n' +
    'ADD HL,DE\nLD A,(HL)\nLD C,A\nLD A,' + TILE.train + '\nCALL CELL\n' +
    incV('IDX') + 'LD A,(IDX)\nLD B,A\nLD A,(NV)\nCP B\n' +
    'JP NZ,OTTRAINL\nRET\n' +
    'OTHUD: ' + prS('OTPENZSTR', 0, 0, attr(0, 6)) +
    prNum16('MONEY16', 0, 6, attr(0, 6)) +
    prS('OTCELSTR', 0, 12, attr(0, 6)) +
    prNum16('GOAL16', 0, 17, attr(0, 6)) +
    prS('OTUTASSTR', 0, 23, attr(0, 6)) +
    prNum('PASS', 0, 29, attr(0, 6)) +
    prS('OTVONATSTR', 1, 0, attr(0, 7)) +
    prNum('NV', 1, 7, attr(0, 7)) +
    prS('OTHOSTR', 1, 12, attr(0, 7)) +
    prNum('MONTH', 1, 16, attr(0, 7)) +
    prS('OTBUYSTR', 1, 21, attr(0, 7)) + 'RET\n';
  var data = 'TRACKDATA: ' + dbLines(track.concat([255])) + '\n' +
    'TOWNX: DB ' + towns.map(function (t) { return t[0]; }).join(',') + '\n' +
    'TOWNY: DB ' + towns.map(function (t) { return t[1]; }).join(',') + '\n' +
    'TOWNSIZE: DB ' + sizes.join(',') + '\n' +
    'TOWNNAMES: DW ' + names.map(function (n) { return 'TN' + n; }).join(',') + '\n' +
    names.map(function (n) { return 'TN' + n + ': DB "' + n + '",0'; }).join('\n') + '\n' +
    'OTPENZSTR: DB "PENZ:",0\nOTCELSTR: DB "CEL:",0\n' +
    'OTUTASSTR: DB "UTAS:",0\nOTVONATSTR: DB "VONAT:",0\n' +
    'OTHOSTR: DB "HO:",0\nOTBUYSTR: DB "B=UJ:' + cost + '",0\n' +
    'OTMSGSTR: DB "ALLOMAS:  ",0\n' +
    'OTHELP: DB "B=UJ VONAT, CEL ' + goal + ' PENZ",0\n' +
    'NV DB 1\nMONTH DB 1\nMTICK DB 0\nPASS DB 0\nIDX DB 0\nTGT DB 0\n' +
    'FARE DB 0\nTRKP DW 0\nMONEY16 DW 0\nGOAL16 DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['A VONAT VAROSOK KOZT JAR.', 'B = UJ VONAT VASARLASA (' + cost + ')',
      'CEL: ' + goal + ' PENZ ' + months + ' HO ALATT'],
    win: 'VASUT MAGNAT LETTEL!', lose: 'ELFOGYOTT A PENZ VAGY AZ IDO'
  }, game, data);
}

/* ---------------- 15. settlers_mc ---------------- */
function buildSettlersMc(p0) {
  var p = params(p0, 'TELEPESEK MC');
  var goal = clampInt(p.raw.goal, 8, 3, 30);
  var rounds = clampInt(p.raw.rounds, 25, 5, 99);
  var wood = clampInt(p.raw.wood, 20, 0, 99);
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  /* opciók: resources / modern / goal */
  var oRes = optOn(p0, 'resources');
  var oMod = optOn(p0, 'modern');
  var oGoal = optOn(p0, 'goal');
  var goalTxt = goalText(p0,
    goal + ' EPULET' + (oRes ? ' + 2 KATONA' : '') +
    (oMod ? ' + 2 HAZ + 3 UT' : (!oRes ? ' + 10 ETEL' : '')), 28);
  var extraKeys = '';
  if (oRes || oMod) extraKeys += keyBit('E2', 32, 'SEBUILDH');
  if (oRes) extraKeys += keyBit('E2', 8, 'SEBUILDS') +
    keyBit('E2', 16, 'SETRAIN');
  if (oMod) extraKeys += keyBit('E2', 128, 'SEBUILDP') +
    keyBit('E2', 64, 'SEBUILDR');
  var buildEntries =
    (oRes || oMod
      ? 'SEBUILDH: ' + setV('BTYPE', TILE.town) + setV('CW', 8) +
        setV('CS', 5) + setV('BRES', 1) + 'JP SEBUILD\n' : '') +
    (oRes
      ? 'SEBUILDS: ' + setV('BTYPE', TILE.castle) + setV('CW', 6) +
        setV('CS', 6) + setV('BRES', 2) + 'JP SEBUILD\n' : '') +
    (oMod
      ? 'SEBUILDP: ' + setV('BTYPE', TILE.station) + setV('CW', 6) +
        setV('CS', 8) + setV('BRES', 3) + 'JP SEBUILD\n' +
        'SEBUILDR: ' + setV('BTYPE', TILE.road) + setV('CW', 0) +
        setV('CS', 1) + setV('BRES', 4) + 'JP SEBUILD\n' : '');
  var energyCheck = oMod
    ? 'LD A,(BRES)\nCP 1\nJP NZ,SEBCOST\n' +
      'LD A,(NPOWER)\nLD B,A\nADD A,A\nADD A,B\nLD B,A\n' +
      'LD A,(NHOUSE)\nCP B\nJP C,SEBCOST\n' +
      'LD HL,SEMSG7\nLD (MSGP),HL\n' + beepS(140, 30) +
      'CALL SEHUD\nJP SELOOP\n'
    : '';
  var afterBuild =
    'LD A,(BRES)\nCP 4\nJP Z,SEBROAD\n' +
    incV('NB') +
    'LD A,(NB)\nADD A,A\nADD A,4\nLD (POPN),A\n' +
    'LD A,(BRES)\nCP 1\nJP NZ,SEBC2\n' + incV('NHOUSE') + 'JP SEBDONE\n' +
    'SEBC2: CP 2\nJP NZ,SEBC3\n' + incV('NSMITH') + 'JP SEBDONE\n' +
    'SEBC3: CP 3\nJP NZ,SEBDONE\n' + incV('NPOWER') + 'JP SEBDONE\n' +
    'SEBROAD: ' + incV('NROAD') +
    'LD A,(VF)\nOR A\nJP NZ,SEBDONE\n' + setV('VF', 1) +
    'LD A,(CX)\nLD (VX),A\nLD A,(CY)\nLD (VY),A\n' +
    'SEBDONE:\n';
  var winChkAsm = 'SEWINCHK: LD A,(NB)\nCP ' + goal + '\nRET C\n' +
    (oGoal && oRes ? 'LD A,(SOLDIER)\nCP 2\nRET C\n' : '') +
    (oGoal && oMod
      ? 'LD A,(NHOUSE)\nCP 2\nRET C\nLD A,(NROAD)\nCP 3\nRET C\n' : '') +
    (oGoal && !oRes && !oMod ? 'LD A,(FOOD)\nCP 10\nRET C\n' : '') +
    'JP WIN\n';
  var trainAsm = oRes
    ? 'SETRAIN: LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nCALL MAPGET\n' +
      'CP ' + TILE.grass + '\nJP NZ,SETRFAIL\n' +
      'LD A,(MONEY)\nCP 10\nJP C,SETRFAIL\n' +
      'LD A,(WEAPON)\nOR A\nJP Z,SETRFAIL\n' +
      'LD A,(MONEY)\nSUB 10\nLD (MONEY),A\n' + decV('WEAPON') +
      incV('SOLDIER') +
      'LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nLD A,' + TILE.hero +
      '\nCALL MAPSET\n' + addScore(10) + beepS(40, 30) +
      'LD HL,SEMSG9\nLD (MSGP),HL\n' +
      'CALL SECURSOR\nCALL SEHUD\nCALL SEWINCHK\nJP SELOOP\n' +
      'SETRFAIL: LD HL,SEMSG8\nLD (MSGP),HL\n' + beepS(140, 30) +
      'CALL SEHUD\nJP SELOOP\n'
    : '';
  var vehicleAsm = oMod
    ? 'SEVDRAW: LD A,(VF)\nOR A\nRET Z\n' +
      'LD A,(VY)\nADD A,3\nLD B,A\nLD A,(VX)\nLD C,A\nLD D,' +
      attr(0, 6) + '\nLD A,' + TILE.car + '\nCALL CELLX\nRET\n' +
      'SEVMOVE: LD A,(VF)\nOR A\nRET Z\n' +
      redrawMapCell('VY', 'VX', 3) +
      [[1, 0], [0, 1], [255, 0], [0, 255]].map(function (d, i) {
        return 'LD A,(VX)\nADD A,' + d[0] + '\nLD (VNX),A\nCP 20\n' +
          'JP NC,SEVN' + i + '\nLD A,(VY)\nADD A,' + d[1] +
          '\nLD (VNY),A\nCP 12\nJP NC,SEVN' + i + '\n' +
          'LD B,A\nLD A,(VNX)\nLD C,A\nCALL MAPGET\nCP ' +
          TILE.road + '\nJP NZ,SEVN' + i + '\n' +
          'LD A,(VNX)\nLD (VX),A\nLD A,(VNY)\nLD (VY),A\n' +
          addScore(1) + (oRes
            ? 'LD A,1\nLD HL,MONEY\nCALL ADDRES\n' : '') +
          'JP SEVDONE\nSEVN' + i + ':\n';
      }).join('') +
      'SEVDONE: CALL SEVDRAW\nCALL SECURSOR\nRET\n'
    : '';
  var hud2Asm = (oRes || oMod)
    ? 'SEHUD2: ' +
      (oRes
        ? prS('SEPENZSTR', 2, 0, titleAttr) +
          prNum('MONEY', 2, 5, titleAttr) +
          prS('SEFEGYSTR', 2, 10, titleAttr) +
          prNum('WEAPON', 2, 15, titleAttr) +
          prS('SEKATSTR', 2, 20, titleAttr) +
          prNum('SOLDIER', 2, 27, titleAttr)
        : '') +
      (oMod
        ? prS('SEENSTR', 15, 0, titleAttr) +
          prNum('NHOUSE', 15, 8, titleAttr) +
          'LD A,47\nLD B,15\nLD C,11\nLD D,' + titleAttr +
          '\nCALL PRCH\n' +
          'LD A,(NPOWER)\nLD B,A\nADD A,A\nADD A,B\nLD (TMP4),A\n' +
          prNum('TMP4', 15, 12, titleAttr) +
          prS('SEUTSTR', 15, 17, titleAttr) +
          prNum('NROAD', 15, 20, titleAttr)
        : '') +
      'RET\n'
    : '';
  var roundExtra =
    (oRes
      ? 'LD A,(NHOUSE)\nLD B,A\nADD A,A\nADD A,B\nLD (TMP3),A\n' +
        'LD A,(NE)\nADD A,A\nLD B,A\nLD A,(TMP3)\nADD A,B\n' +
        'LD HL,MONEY\nCALL ADDRES\n' +
        'LD A,(NSMITH)\nLD HL,WEAPON\nCALL ADDRES\n'
      : '') +
    (oMod
      ? 'LD A,(NPOWER)\nOR A\nJP Z,SEUPKEEPD\nLD B,A\n' +
        'LD A,(MONEY)\nCP B\nJP C,SEUPKEEPF\nSUB B\nLD (MONEY),A\n' +
        'JP SEUPKEEPD\nSEUPKEEPF:\n' +
        (oRes ? decV('MORALE') : 'NOP\n') +
        'SEUPKEEPD:\n'
      : '');
  /* rács: csempe-azonosítók a BUF-ban; munkások BUF+256/+272 */
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('PACE', 0) + setV('WOOD', wood) + setV('STONE', 10) +
    setV('FOOD', 16 - p.difficulty * 2) + setV('NB', 0) +
    setV('POPN', 4) + setV('MORALE', 4 - Math.floor(p.difficulty / 2)) +
    setV('ROUND', 1) + setV('CX', 9) + setV('CY', 5) +
    setV('OCX', 9) + setV('OCY', 5) + setV('WTICK', 0) +
    setV('MONEY', (oRes || oMod) ? 20 : 0) +
    setV('WEAPON', oRes ? 1 : 0) + setV('SOLDIER', 0) +
    setV('NHOUSE', 0) + setV('NSMITH', 0) + setV('NPOWER', 0) +
    setV('NROAD', 0) + setV('BRES', 0) + setV('VF', 0) +
    setV('VTICK', 0) +
    setV('MAPW', 20) + setV('MAPH', 12) + setV('MAPOFF', 3) +
    'LD HL,SEMSG1\nLD (MSGP),HL\n' +
    /* terep */
    'LD HL,BUF\nLD BC,240\n' +
    'SETERRAIN: CALL RAND\nCP 30\nJP C,SETREE\nCP 45\nJP C,SEMOUNT\n' +
    'LD A,' + TILE.grass + '\nJP SESTORE\n' +
    'SETREE: LD A,' + TILE.tree + '\nJP SESTORE\n' +
    'SEMOUNT: LD A,' + TILE.mountain + '\n' +
    'SESTORE: LD (HL),A\nINC HL\nDEC BC\nLD A,B\nOR C\nJP NZ,SETERRAIN\n' +
    /* középpont szabad */
    'LD B,5\nLD C,9\nLD A,' + TILE.grass + '\nCALL MAPSET\n' +
    'LD B,5\nLD C,10\nLD A,' + TILE.grass + '\nCALL MAPSET\n' +
    'LD B,6\nLD C,9\nLD A,' + TILE.grass + '\nCALL MAPSET\n' +
    /* munkások */
    setV('IDX', 0) +
    'SEWINIT: CALL RAND\nSEMOD20: CP 20\nJP C,SEMOD20D\nSUB 20\n' +
    'JP SEMOD20\nSEMOD20D: LD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\n' +
    'LD HL,BUF+256\nADD HL,DE\nLD A,B\nLD (HL),A\n' +
    'CALL RAND\nSEMOD12: CP 12\nJP C,SEMOD12D\nSUB 12\nJP SEMOD12\n' +
    'SEMOD12D: LD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\n' +
    'ADD HL,DE\nLD A,B\nLD (HL),A\n' +
    incV('IDX') + 'LD A,(IDX)\nCP 4\nJP NZ,SEWINIT\n' +
    'CALL DRAWMAP\nCALL SEWORKERS\nCALL SECURSOR\nCALL SEHUD\n' +
    prS('SELEG1', 4, 21, inkAttr) + prS('SELEG2', 6, 21, inkAttr) +
    prS('SELEG3', 8, 21, inkAttr) + prS('SELEG4', 10, 21, inkAttr) +
    (oRes ? prS('SELEG5', 12, 21, inkAttr) : '') +
    (oMod ? prS('SELEG6', oRes ? 14 : 12, 21, inkAttr) : '') +
    ((oRes && !oMod) ? prS('SELEG7', 14, 21, inkAttr) : '') +
    prS('SEHELP', 16, 1, inkAttr) +
    'SELOOP: HALT\nCALL SCAN\n' +
    /* munkások vándorlása */
    incV('WTICK') + 'LD A,(WTICK)\nCP 40\nJP C,SEKEYS\n' +
    setV('WTICK', 0) + 'CALL SEWMOVE\n' +
    (oMod ? incV('VTICK') + 'LD A,(VTICK)\nCP 30\nJP C,SEKEYS\n' +
      setV('VTICK', 0) + 'CALL SEVMOVE\n' : '') +
    'SEKEYS: ' + keyBit('E2', 1, 'SEBUILD1') +
    keyBit('E2', 2, 'SEBUILD2') + keyBit('E2', 4, 'SEBUILD3') +
    extraKeys +
    keyBit('E1', 16, 'SEROUND') +
    paceGate(4, 'SELOOP') +
    'LD A,(CX)\nLD (OCX),A\nLD A,(CY)\nLD (OCY),A\n' +
    keyBit('K1', 1, 'SEL') + keyBit('K1', 2, 'SER') +
    keyBit('K1', 4, 'SEU') + keyBit('K1', 8, 'SED') +
    'JP SELOOP\n' +
    'SEL: LD A,(CX)\nOR A\nJP Z,SELOOP\n' + decV('CX') + 'JP SECUR\n' +
    'SER: LD A,(CX)\nCP 19\nJP Z,SELOOP\n' + incV('CX') + 'JP SECUR\n' +
    'SEU: LD A,(CY)\nOR A\nJP Z,SELOOP\n' + decV('CY') + 'JP SECUR\n' +
    'SED: LD A,(CY)\nCP 11\nJP Z,SELOOP\n' + incV('CY') +
    'SECUR: ' + redrawMapCell('OCY', 'OCX', 3) +
    'CALL SEWORKERS\nCALL SECURSOR\n' + beepS(70, 5) + 'JP SELOOP\n' +
    /* építés */
    'SEBUILD1: ' + setV('BTYPE', TILE.house) + setV('CW', 5) +
    setV('CS', 3) + setV('BRES', 0) + 'JP SEBUILD\n' +
    'SEBUILD2: ' + setV('BTYPE', TILE.mine) + setV('CW', 5) +
    setV('CS', 3) + setV('BRES', 0) + 'JP SEBUILD\n' +
    'SEBUILD3: ' + setV('BTYPE', TILE.farm) + setV('CW', 4) +
    setV('CS', 0) + setV('BRES', 0) + 'JP SEBUILD\n' + buildEntries +
    'SEBUILD: LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nCALL MAPGET\n' +
    'CP ' + TILE.grass + '\nJP Z,SEBENERGY\n' +
    'LD HL,SEMSG2\nLD (MSGP),HL\n' + beepS(140, 30) +
    'CALL SEHUD\nJP SELOOP\n' +
    'SEBENERGY:\n' + energyCheck +
    'SEBCOST: LD A,(CW)\nLD B,A\nLD A,(WOOD)\nCP B\nJP C,SEBFAIL\n' +
    'LD A,(CS)\nLD B,A\nLD A,(STONE)\nCP B\nJP C,SEBFAIL\n' +
    'LD A,(CW)\nLD B,A\nLD A,(WOOD)\nSUB B\nLD (WOOD),A\n' +
    'LD A,(CS)\nLD B,A\nLD A,(STONE)\nSUB B\nLD (STONE),A\n' +
    'LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nLD A,(BTYPE)\nCALL MAPSET\n' +
    afterBuild +
    'LD HL,SEMSG3\nLD (MSGP),HL\n' +
    beepS(50, 25) + beepS(35, 35) +
    'CALL SECURSOR\n' + (oMod ? 'CALL SEVDRAW\n' : '') +
    'CALL SEHUD\nCALL SEWINCHK\nJP SELOOP\n' + trainAsm +
    'SEBFAIL: LD HL,SEMSG4\nLD (MSGP),HL\n' + beepS(140, 30) +
    'CALL SEHUD\nJP SELOOP\n' +
    /* új kör: termelés + fogyasztás */
    'SEROUND: ' + setV('NF', 0) + setV('NK', 0) + setV('NE', 0) +
    'LD HL,BUF\nLD BC,240\n' +
    'SECOUNT: LD A,(HL)\nCP ' + TILE.house + '\nJP NZ,SECOUNT2\n' +
    incV('NF') + 'JP SECOUNTN\n' +
    'SECOUNT2: CP ' + TILE.mine + '\nJP NZ,SECOUNT3\n' +
    incV('NK') + 'JP SECOUNTN\n' +
    'SECOUNT3: CP ' + TILE.farm + '\nJP NZ,SECOUNTN\n' + incV('NE') +
    'SECOUNTN: INC HL\nDEC BC\nLD A,B\nOR C\nJP NZ,SECOUNT\n' +
    'LD A,(NF)\nADD A,A\nADD A,A\nLD HL,WOOD\nCALL ADDRES\n' +
    'LD A,(NK)\nLD B,A\nADD A,A\nADD A,B\nLD HL,STONE\nCALL ADDRES\n' +
    'LD A,(NE)\nLD B,A\nADD A,A\nADD A,A\nADD A,B\nLD HL,FOOD\n' +
    'CALL ADDRES\n' + roundExtra +
    /* fogyasztás: 2 + POP/3 */
    'LD A,(POPN)\n' + setV('TMP1', 0) +
    'SECONS: CP 3\nJP C,SECONSD\nSUB 3\n' + incV('TMP1') + 'JP SECONS\n' +
    'SECONSD: LD A,(TMP1)\nADD A,2\nLD (TMP1),A\n' +
    'LD A,(FOOD)\nLD B,A\nLD A,(TMP1)\nCP B\nJP Z,SEFOODOK\nJP C,SEFOODOK\n' +
    setV('FOOD', 0) + decV('MORALE') +
    'LD HL,SEMSG5\nLD (MSGP),HL\nJP SEROUND2\n' +
    'SEFOODOK: LD A,(TMP1)\nLD B,A\nLD A,(FOOD)\nSUB B\nLD (FOOD),A\n' +
    'LD HL,SEMSG6\nLD (MSGP),HL\n' +
    'SEROUND2: ' + incV('ROUND') + beepS(60, 25) +
    'CALL SEWMOVE\nCALL SEHUD\n' +
    'LD A,(MORALE)\nOR A\nJP Z,LOSE\n' +
    'CALL SEWINCHK\n' +
    'LD A,(ROUND)\nCP ' + (rounds + 1) + '\nJP Z,LOSE\nJP SELOOP\n' +
    winChkAsm + vehicleAsm +
    /* erőforrás hozzáadása 250-es plafonnal: HL=var A=mennyiség */
    'ADDRES: LD B,A\nLD A,(HL)\nADD A,B\nJP NC,ADDRESOK\nLD A,250\n' +
    'ADDRESOK: LD (HL),A\nRET\n' +
    /* kurzor villogó attribútummal */
    'SECURSOR: LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nCALL MAPGET\n' +
    'LD (TMP1),A\nLD E,A\nLD D,0\nLD HL,TATTR\nADD HL,DE\nLD A,(HL)\n' +
    'OR 128\nLD D,A\nLD A,(CY)\nADD A,3\nLD B,A\nLD A,(CX)\nLD C,A\n' +
    'LD A,(TMP1)\nCALL CELLX\nRET\n' +
    'SEWORKERS: ' + setV('IDX', 0) +
    'SEWORKL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\nADD HL,DE\n' +
    'LD A,(HL)\nADD A,3\nLD B,A\nLD A,(IDX)\nLD E,A\nLD D,0\n' +
    'LD HL,BUF+256\nADD HL,DE\nLD A,(HL)\nLD C,A\nLD D,' +
    attr(4, 6) + '\nLD A,' + TILE.hero + '\nCALL CELLX\n' +
    incV('IDX') + 'LD A,(IDX)\nCP 4\nJP NZ,SEWORKL\nRET\n' +
    'SEWMOVE: ' + setV('IDX', 0) +
    'SEWMOVEL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+272\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP2),A\nLD A,(IDX)\nLD E,A\nLD D,0\n' +
    'LD HL,BUF+256\nADD HL,DE\nLD A,(HL)\nLD (TMP1),A\n' +
    redrawMapCell('TMP2', 'TMP1', 3) +
    'CALL RAND\nAND 3\nCP 3\nJP Z,SEWMY\nDEC A\nLD B,A\n' +
    'LD A,(TMP1)\nADD A,B\nCP 20\nJP C,SEWMX\nLD A,(TMP1)\n' +
    'SEWMX: LD (TMP1),A\n' +
    'SEWMY: CALL RAND\nAND 3\nCP 3\nJP Z,SEWMSTORE\nDEC A\nLD B,A\n' +
    'LD A,(TMP2)\nADD A,B\nCP 12\nJP C,SEWMY2\nLD A,(TMP2)\n' +
    'SEWMY2: LD (TMP2),A\n' +
    'SEWMSTORE: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+256\nADD HL,DE\n' +
    'LD A,(TMP1)\nLD (HL),A\nLD A,(IDX)\nLD E,A\nLD D,0\n' +
    'LD HL,BUF+272\nADD HL,DE\nLD A,(TMP2)\nLD (HL),A\n' +
    incV('IDX') + 'LD A,(IDX)\nCP 4\nJP NZ,SEWMOVEL\n' +
    'CALL SEWORKERS\n' + (oMod ? 'CALL SEVDRAW\n' : '') +
    'CALL SECURSOR\nRET\n' +
    'SEHUD: ' + prS('SEFASTR', 0, 0, titleAttr) +
    prNum('WOOD', 0, 3, titleAttr) +
    prS('SEKOSTR', 0, 8, titleAttr) + prNum('STONE', 0, 11, titleAttr) +
    prS('SEETELSTR', 0, 15, titleAttr) + prNum('FOOD', 0, 20, titleAttr) +
    prS('SELAKOSTR', 0, 24, titleAttr) + prNum('POPN', 0, 28, titleAttr) +
    prS('SEEPULETSTR', 1, 0, titleAttr) + prNum('NB', 1, 7, titleAttr) +
    prS('SEKORSTR', 1, 12, titleAttr) + prNum('ROUND', 1, 16, titleAttr) +
    prS('SEKEDVSTR', 1, 21, titleAttr) + prNum('MORALE', 1, 26, titleAttr) +
    'LD HL,(MSGP)\nLD B,18\nLD C,1\nLD D,' + titleAttr +
    '\nCALL PRINT\n' + ((oRes || oMod) ? 'CALL SEHUD2\n' : '') +
    'RET\n' + hud2Asm;
  var data = 'SEFASTR: DB "FA:",0\nSEKOSTR: DB "KO:",0\n' +
    'SEETELSTR: DB "ETEL:",0\nSELAKOSTR: DB "LAKO",0\n' +
    'SEEPULETSTR: DB "EPULET:",0\nSEKORSTR: DB "KOR:",0\n' +
    'SEKEDVSTR: DB "KEDV:",0\n' +
    'SELEG1: DB "1 FAVAGO",0\nSELEG2: DB "2 BANYA",0\n' +
    'SELEG3: DB "3 FARM",0\nSELEG4: DB "CEL:' + goal + '",0\n' +
    (oRes ? 'SELEG5: DB "F HAZ B KAT",0\n' : '') +
    (oMod && !oRes ? 'SELEG6: DB "F HAZ S ERO",0\n' : '') +
    (oMod && oRes ? 'SELEG6: DB "G UT S ERO",0\n' +
      'SELEG7: DB "T KOVACS",0\n' : '') +
    (oRes && !oMod ? 'SELEG7: DB "T KOVACS",0\n' : '') +
    'SEHELP: DB "' + ((oRes || oMod)
      ? 'QAOP 1/2/3 F' + (oRes ? '/T/B' : '') +
        (oMod ? '/S/G' : '') + ' SPACE KOR'
      : 'QAOP KURZOR, 1/2/3 EPIT, SPACE') + '",0\n' +
    'SEMSG1: DB "EPITS EPULETEKET!     ",0\n' +
    'SEMSG2: DB "NEM EPITHETSZ IDE!    ",0\n' +
    'SEMSG3: DB "EPULET KESZ!          ",0\n' +
    'SEMSG4: DB "NINCS ELEG NYERSANYAG!",0\n' +
    'SEMSG5: DB "EHEZES! KEDV CSOKKEN  ",0\n' +
    'SEMSG6: DB "UJ KOR: TERMELES KESZ ",0\n' +
    (oMod ? 'SEMSG7: DB "NINCS ENERGIA! EROMU KELL",0\n' : '') +
    (oRes ? 'SEMSG8: DB "KELL 10 PENZ + 1 FEGYVER!",0\n' +
      'SEMSG9: DB "KATONA KIKÉPZVE!        ",0\n'.replace('É','E') : '') +
    (oRes ? 'SEPENZSTR: DB "PENZ:",0\nSEFEGYSTR: DB "FEGY:",0\n' +
      'SEKATSTR: DB "KATONA:",0\n' : '') +
    (oMod ? 'SEENSTR: DB "ENERGIA:",0\nSEUTSTR: DB "UT:",0\n' : '') +
    'CX DB 9\nCY DB 5\nOCX DB 9\nOCY DB 5\nWOOD DB 0\nSTONE DB 0\n' +
    'FOOD DB 0\nPOPN DB 4\nMORALE DB 3\nNB DB 0\nROUND DB 1\n' +
    'BTYPE DB 0\nCW DB 0\nCS DB 0\nNF DB 0\nNK DB 0\nNE DB 0\n' +
    'WTICK DB 0\nIDX DB 0\nMSGP DW 0\n' +
    'MONEY DB 0\nWEAPON DB 0\nSOLDIER DB 0\nNHOUSE DB 0\n' +
    'NSMITH DB 0\nNPOWER DB 0\nNROAD DB 0\nBRES DB 0\n' +
    'VF DB 0\nVTICK DB 0\nVX DB 0\nVY DB 0\nVNX DB 0\nVNY DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = KURZOR, 1/2/3 = EPIT',
      (oRes || oMod)
        ? ('F=HAZ(8FA+5KO)' + (oRes ? ' T=KOVACS B=KATONA' : '') +
           (oMod ? ' S=EROMU G=UT' : '')).slice(0, 28)
        : '1 FAVAGO 2 BANYA 3 FARM',
      oGoal ? 'CEL: ' + goalTxt
        : 'SPACE = UJ KOR. CEL: ' + goal + ' EPULET'],
    win: 'VIRAGZO TELEPULES!', lose: 'A TELEPESEK ELMENTEK'
  }, game, data);
}

/* ---------------- 16. kaland_mc ---------------- */
var KALAND_THEMES_MC = {
  var: {
    rooms: ['VARUDVAR','TORONY','PINCE','KONYVTAR','TITKOS SZOBA','KINCSTAR'],
    desc: ['KOVES UDVAR, KUT A KOZEPEN.','MAGAS TORONY, SZEL FUJ.',
      'SOTET PINCE, HORDOK MINDENUTT.','REGI KONYVEK ES POR.',
      'POROS SZOBA, ZAROLT AJTO KELETRE.','ARANY ES EKSZEREK CSILLOGNAK!'],
    sky: 1, ground: 4, scene: ['house','castle','mine','house','door','treasure']
  },
  erdo: {
    rooms: ['ERDOSZEL','FAHAZ','BARLANG','TO PARTJA','ROMOK','TISZTAS'],
    desc: ['FUVES ERDOSZEL, MADARAK.','FAHAZ A LOMBOK KOZOTT.',
      'NEDVES BARLANG, CSEPEG A VIZ.','CSENDES TO, BEKA KURUTTYOL.',
      'REGI ROMOK, ZAROLT AJTO KELETRE.','NAPFENYES TISZTAS, KINCSES LADA!'],
    sky: 5, ground: 4, scene: ['tree','house','mountain','water','castle','treasure']
  },
  urhajo: {
    rooms: ['DOKK','VEZERLO','RAKTAR','LABOR','ZASILIP','KINCSES KABIN'],
    desc: ['URHAJO DOKK, CSILLAGOK KINT.','VEZERLO, KEPEK VILLOGNAK.',
      'RAKTAR, LADAK SORAKOZNAK.','LABOR, FURCSA MUSZEREK.',
      'ZASILIP, ZAROLT AJTO KELETRE.','IDEGEN KINCSEK RAGYOGNAK!'],
    sky: 0, ground: 1, scene: ['ship','station','box','potion','door','treasure']
  }
};
function buildKalandMc(p0) {
  var p = params(p0, 'KALAND MC');
  var themeName = KALAND_THEMES_MC[p.raw.theme] ? p.raw.theme : 'var';
  var th = KALAND_THEMES_MC[themeName];
  var treasure = cleanText(p.raw.treasure, 'ARANY KORONA', 20);
  var steps = 60 - p.difficulty * 8;
  /* kijáratok N,S,E,W; 255 = nincs */
  var exits = [
    [255,2,1,255],[255,3,255,0],[0,255,3,255],
    [1,255,4,2],[255,255,5,3],[255,255,255,4]
  ];
  var items = [0,0,1,3,0,2];
  var inkAttr = attr(p.paper, p.ink);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('RM', 0) + setV('KEYF', 0) + setV('STEPS', steps) +
    'LD HL,KAITEMS\nLD DE,BUF\nLD BC,6\nLDIR\n' +
    'KADRAW: CALL KAVIEW\n' +
    'KALOOP: HALT\nCALL SCAN\n' +
    keyBit('E2', 8, 'KATAKE') +
    keyBit('E1', 4, 'KANORTH') + keyBit('E1', 8, 'KASOUTH') +
    keyBit('E1', 2, 'KAEAST') + keyBit('E1', 1, 'KAWEST') +
    'JP KALOOP\n' +
    'KANORTH: ' + setV('DIRI', 0) + 'JP KAMOVE\n' +
    'KASOUTH: ' + setV('DIRI', 1) + 'JP KAMOVE\n' +
    'KAEAST: ' + setV('DIRI', 2) + 'JP KAMOVE\n' +
    'KAWEST: ' + setV('DIRI', 3) +
    'KAMOVE: ' + decV('STEPS') +
    'LD A,(STEPS)\nOR A\nJP Z,LOSE\n' +
    'LD A,(RM)\nADD A,A\nADD A,A\nLD B,A\nLD A,(DIRI)\nADD A,B\n' +
    'LD E,A\nLD D,0\nLD HL,KAEXITS\nADD HL,DE\nLD A,(HL)\nLD (TMP1),A\n' +
    'CP 255\nJP NZ,KAMOVE2\n' +
    prS('KANOEXIT', 20, 2, attr(p.paper, 2)) + beepS(140, 30) +
    'JP KALOOP\n' +
    'KAMOVE2: LD A,(RM)\nCP 4\nJP NZ,KAMOVE3\n' +
    'LD A,(DIRI)\nCP 2\nJP NZ,KAMOVE3\n' +
    'LD A,(KEYF)\nOR A\nJP NZ,KAMOVE3\n' +
    prS('KALOCKED', 20, 2, attr(p.paper, 2)) + beepS(140, 40) +
    'JP KALOOP\n' +
    'KAMOVE3: LD A,(TMP1)\nLD (RM),A\n' + beepS(60, 15) +
    'JP KADRAW\n' +
    'KATAKE: ' + decV('STEPS') +
    'LD A,(STEPS)\nOR A\nJP Z,LOSE\n' +
    'LD A,(RM)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'LD (TMP1),A\nOR A\nJP NZ,KATAKE2\n' + beepS(140, 30) + 'JP KALOOP\n' +
    'KATAKE2: LD A,0\nLD (HL),A\n' +
    'LD A,(TMP1)\nCP 2\nJP Z,WIN\n' +
    'CP 1\nJP NZ,KAPOTION\n' + setV('KEYF', 1) + addScore(10) +
    beepS(30, 35) + 'JP KADRAW\n' +
    'KAPOTION: LD A,(STEPS)\nADD A,10\nCP 251\nJP C,KAPOTION2\n' +
    'LD A,250\nKAPOTION2: LD (STEPS),A\n' + beepS(35, 30) +
    'JP KADRAW\n' +
    /* szoba nézet */
    'KAVIEW: LD A,' + attr(th.sky, th.sky) + '\nCALL INITSCR\n' +
    fillAttr(10, 0, 32, 3, attr(th.ground, th.ground)) +
    /* díszlet csempék */
    setV('MC', 0) +
    'KASCENE: LD A,(RM)\nLD E,A\nLD D,0\nLD HL,KASCENET\nADD HL,DE\n' +
    'LD A,(HL)\nLD (TMP1),A\n' +
    'LD A,(MC)\nADD A,A\nLD B,A\nADD A,A\nADD A,B\nADD A,3\nLD C,A\n' +
    'LD B,8\nLD A,(TMP1)\nCALL CELL\n' +
    incV('MC') + 'LD A,(MC)\nCP 5\nJP NZ,KASCENE\n' +
    cellImm(TILE.hero, 8, 14) +
    /* tárgy */
    'LD A,(RM)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'OR A\nJP Z,KATEXT\nCP 1\nJP NZ,KAITEM2\nLD A,' + TILE.key +
    '\nJP KAITEMD\nKAITEM2: CP 2\nJP NZ,KAITEM3\nLD A,' +
    TILE.treasure + '\nJP KAITEMD\nKAITEM3: LD A,' + TILE.potion + '\n' +
    'KAITEMD: LD B,8\nLD C,18\nCALL CELL\n' +
    'KATEXT: LD A,(RM)\nADD A,A\nLD E,A\nLD D,0\nLD HL,KAROOMS\n' +
    'ADD HL,DE\nLD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD B,1\nLD C,2\nLD D,' + (attr(th.sky, 7) | 128) + '\nCALL PRINT\n' +
    'LD A,(RM)\nADD A,A\nLD E,A\nLD D,0\nLD HL,KADESCS\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD B,14\nLD C,1\nLD D,' + inkAttr + '\nCALL PRINT\n' +
    prS('KASTEPSTR', 16, 1, inkAttr) + prNum('STEPS', 16, 8, inkAttr) +
    prS('KAKEYSTR', 16, 14, inkAttr) + prNum('KEYF', 16, 20, inkAttr) +
    prS('KAEXITSTR', 17, 1, inkAttr) +
    /* kijáratok felsorolása */
    setV('MC', 0) + setV('TMP2', 10) +
    'KAEXITL: LD A,(RM)\nADD A,A\nADD A,A\nLD B,A\nLD A,(MC)\n' +
    'ADD A,B\nLD E,A\nLD D,0\nLD HL,KAEXITS\nADD HL,DE\nLD A,(HL)\n' +
    'CP 255\nJP Z,KAEXITN\n' +
    'LD A,(MC)\nADD A,A\nLD E,A\nLD D,0\nLD HL,KADIRS\nADD HL,DE\n' +
    'LD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD B,17\nLD A,(TMP2)\nLD C,A\nLD D,' + inkAttr + '\nCALL PRINT\n' +
    'LD A,(TMP2)\nADD A,8\nLD (TMP2),A\n' +
    'KAEXITN: ' + incV('MC') +
    'LD A,(MC)\nCP 4\nJP NZ,KAEXITL\n' +
    prS('KAHELP', 19, 1, inkAttr) +
    /* tárgyüzenet */
    'LD A,(RM)\nLD E,A\nLD D,0\nLD HL,BUF\nADD HL,DE\nLD A,(HL)\n' +
    'OR A\nRET Z\nCP 1\nJP NZ,KAMSG2\n' +
    prS('KAMSGKEY', 18, 1, attr(p.paper, 6)) + 'RET\n' +
    'KAMSG2: CP 2\nJP NZ,KAMSG3\n' +
    prS('KAMSGTR', 18, 1, attr(p.paper, 6)) + 'RET\n' +
    'KAMSG3: ' + prS('KAMSGPOT', 18, 1, attr(p.paper, 6)) + 'RET\n';
  var data = 'KAEXITS: DB ' +
    exits.map(function (e) { return e.join(','); }).join(',') + '\n' +
    'KAITEMS: DB ' + items.join(',') + '\n' +
    'KASCENET: DB ' + th.scene.map(function (s) { return TILE[s]; }).join(',') + '\n' +
    'KAROOMS: DW ' + th.rooms.map(function (r, i) { return 'KAR' + i; }).join(',') + '\n' +
    th.rooms.map(function (r, i) { return 'KAR' + i + ': DB "' + r + '",0'; }).join('\n') + '\n' +
    'KADESCS: DW ' + th.desc.map(function (d, i) { return 'KAD' + i; }).join(',') + '\n' +
    th.desc.map(function (d, i) { return 'KAD' + i + ': DB "' + d + '",0'; }).join('\n') + '\n' +
    'KADIRS: DW KADN,KADS,KADE,KADW\n' +
    'KADN: DB "Q-ESZAK ",0\nKADS: DB "A-DEL   ",0\n' +
    'KADE: DB "P-KELET ",0\nKADW: DB "O-NYUGAT",0\n' +
    'KASTEPSTR: DB "LEPES:",0\nKAKEYSTR: DB "KULCS:",0\n' +
    'KAEXITSTR: DB "KIJARAT:",0\n' +
    'KAHELP: DB "QAOP = MOZGAS, T = FELVESZ",0\n' +
    'KANOEXIT: DB "NINCS KIJARAT ARRA!",0\n' +
    'KALOCKED: DB "ZAROLVA! KELL A KULCS.",0\n' +
    'KAMSGKEY: DB "ITT EGY KULCS! (T)",0\n' +
    'KAMSGTR: DB "ITT A KINC: ' + treasure + '! (T)",0\n' +
    'KAMSGPOT: DB "ITT EGY VARAZSITAL (+10 LEPES)",0\n' +
    'RM DB 0\nKEYF DB 0\nSTEPS DB 0\nDIRI DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = ESZAK/DEL/NYUGAT/KELET', 'T = FELVESZ, KERESD A KULCSOT,',
      'NYISD KI A KINCSTART!'],
    win: 'MEGVAN A KINC: ' + treasure, lose: 'ELFOGYTAK A LEPESEK'
  }, game, data);
}

/* ---------------- szörny-segédek (kazamata/RPG) ----------------
   Szörnyek: BUF+1024 = x-ek, BUF+1040 = y-ok, 255 = halott.
   Térkép a BUF-ban, sor-eltolás 1, cél PX,PY, élet LIVES-ben. */
function absDiffAsm(varA, varB, tmp) {
  return 'LD A,(' + varA + ')\nLD B,A\nLD A,(' + varB + ')\nSUB B\n' +
    'JP NC,ABS' + tmp + '\nXOR 255\nINC A\nABS' + tmp + ': LD (' +
    tmp + '),A\n';
}
function monsterMoveAsm(damage) {
  return 'MONMOVE: ' + setV('IDX', 0) +
    'MONL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1024\nADD HL,DE\n' +
    'LD A,(HL)\nLD (GX),A\nCP 255\nJP Z,MONN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1040\nADD HL,DE\n' +
    'LD A,(HL)\nLD (GY),A\n' +
    redrawMapCell('GY', 'GX', 1) +
    ghostChaseAsm('MONC', 'PX', 'PY', false) +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1024\nADD HL,DE\n' +
    'LD A,(GX)\nLD (HL),A\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1040\nADD HL,DE\n' +
    'LD A,(GY)\nLD (HL),A\n' +
    cellXYoff(TILE.monster, 'GY', 'GX', 1) +
    'LD A,(PX)\nLD B,A\nLD A,(GX)\nCP B\nJP NZ,MONN\n' +
    'LD A,(PY)\nLD B,A\nLD A,(GY)\nCP B\nJP NZ,MONN\n' +
    'LD A,(LIVES)\nSUB ' + damage + '\nLD (LIVES),A\n' +
    beepS(130, 60) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nCP 128\nJP NC,LOSE\n' +
    'CALL HUD\n' + cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    'MONN: ' + incV('IDX') +
    'LD A,(IDX)\nCP 3\nJP NZ,MONL\nRET\n';
}
function monsterAttackAsm(rewardAsm) {
  return 'MONATTACK: ' + setV('IDX', 0) +
    'MONAL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1024\nADD HL,DE\n' +
    'LD A,(HL)\nLD (GX),A\nCP 255\nJP Z,MONAN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1040\nADD HL,DE\n' +
    'LD A,(HL)\nLD (GY),A\n' +
    absDiffAsm('GX', 'PX', 'TMP1') + absDiffAsm('GY', 'PY', 'TMP2') +
    'LD A,(TMP1)\nLD B,A\nLD A,(TMP2)\nADD A,B\nCP 1\nJP NZ,MONAN\n' +
    redrawMapCell('GY', 'GX', 1) +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1024\nADD HL,DE\n' +
    'LD A,255\nLD (HL),A\n' +
    rewardAsm + 'RET\n' +
    'MONAN: ' + incV('IDX') +
    'LD A,(IDX)\nCP 3\nJP NZ,MONAL\n' + beepS(90, 12) + 'RET\n';
}
function monsterInitAsm(starts) {
  var s = '';
  starts.forEach(function (pos, i) {
    s += 'LD HL,BUF+' + (1024 + i) + '\nLD A,' + pos[0] + '\nLD (HL),A\n' +
      'LD HL,BUF+' + (1040 + i) + '\nLD A,' + pos[1] + '\nLD (HL),A\n';
  });
  return s;
}
function monsterDrawAsm() {
  return setV('IDX', 0) +
    'MONDRAWL: LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1024\nADD HL,DE\n' +
    'LD A,(HL)\nLD (GX),A\nCP 255\nJP Z,MONDRAWN\n' +
    'LD A,(IDX)\nLD E,A\nLD D,0\nLD HL,BUF+1040\nADD HL,DE\n' +
    'LD A,(HL)\nLD (GY),A\n' +
    cellXYoff(TILE.monster, 'GY', 'GX', 1) +
    'MONDRAWN: ' + incV('IDX') +
    'LD A,(IDX)\nCP 3\nJP NZ,MONDRAWL\n';
}

/* ---------------- 17. dungeon_mc ---------------- */
function buildDungeonMc(p0) {
  var p = params(p0, 'KAZAMATA MC');
  var time = clampInt(p.raw.time, 200 - p.difficulty * 15, 40, 250);
  var hp = clampInt(p.raw.hp, 14 - p.difficulty, 5, 25);
  var div = paceDiv(p.speed, 8);
  var monsterDiv = Math.max(2, 7 - p.difficulty);
  var rows = MAZE_MC.map(function (r) { return r.split(''); });
  rows[1][1] = '.';
  var placed = 0;
  [[30,1],[1,15],[30,15],[15,9]].forEach(function (s) {
    if (rows[s[1]][s[0]] === '.') { rows[s[1]][s[0]] = 'T'; placed++; }
  });
  [[15,1],[1,9]].forEach(function (s) {
    if (rows[s[1]][s[0]] === '.') rows[s[1]][s[0]] = 'P';
  });
  [[10,5],[20,11],[5,13]].forEach(function (s) {
    if (rows[s[1]][s[0]] === '.') rows[s[1]][s[0]] = '^';
  });
  rows = rows.map(function (r) { return r.join(''); });
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', hp) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('GTICK', 0) +
    setV('PX', 1) + setV('PY', 1) + setV('GOT', 0) +
    setV('GWALL', TILE.wall) + setV('MAPW', 32) + setV('MAPH', 19) +
    setV('MAPOFF', 1) +
    'LD HL,DUMAP\nLD BC,608\nCALL COPYBUF\n' +
    monsterInitAsm([[7,17],[29,1],[15,5]]) +
    'CALL DRAWMAP\n' + monsterDrawAsm() +
    cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    'CALL HUD\nCALL DUHUD2\n' + prS('DUHELP', 22, 1, inkAttr) +
    'DULOOP: HALT\nCALL TICK\nCALL SCAN\n' +
    keyBit('E1', 16, 'DUATTACK') + 'JP DUSTEP\n' +
    'DUATTACK: CALL MONATTACK\nCALL HUD\nJP DUSTEP\n' +
    'DUSTEP: ' + paceGate(div, 'DULOOP') +
    'LD A,(PX)\nLD (NX),A\nLD A,(PY)\nLD (NY),A\n' +
    keyBit('K1', 1, 'DUL') + keyBit('K1', 2, 'DUR') +
    keyBit('K1', 4, 'DUU') + keyBit('K1', 8, 'DUD') +
    'JP DUMONSTERS\n' +
    'DUL: ' + decV('NX') + 'JP DUMOVE\n' +
    'DUR: ' + incV('NX') + 'JP DUMOVE\n' +
    'DUU: ' + decV('NY') + 'JP DUMOVE\n' +
    'DUD: ' + incV('NY') +
    'DUMOVE: LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\n' +
    'LD (TMP1),A\nCP ' + TILE.wall + '\nJP Z,DUMONSTERS\n' +
    redrawMapCell('PY', 'PX', 1) +
    'LD A,(NX)\nLD (PX),A\nLD A,(NY)\nLD (PY),A\n' +
    'LD A,(TMP1)\nCP ' + TILE.dot + '\nJP NZ,DUTREAS\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\n' + addScore(1) + 'JP DUDRAW\n' +
    'DUTREAS: CP ' + TILE.treasure + '\nJP NZ,DUPOTION\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\n' + incV('GOT') + addScore(25) + beepS(28, 40) +
    'CALL HUD\nCALL DUHUD2\nJP DUDRAW\n' +
    'DUPOTION: CP ' + TILE.potion + '\nJP NZ,DUTRAP\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\n' +
    'LD A,(LIVES)\nADD A,4\nCP 16\nJP C,DUPOTION2\nLD A,15\n' +
    'DUPOTION2: LD (LIVES),A\n' + beepS(35, 35) + 'CALL HUD\nJP DUDRAW\n' +
    'DUTRAP: CP ' + TILE.trap + '\nJP NZ,DUEXIT\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.blank +
    '\nCALL MAPSET\n' +
    'LD A,(LIVES)\nSUB 2\nLD (LIVES),A\n' + beepS(140, 50) +
    'LD A,(LIVES)\nOR A\nJP Z,LOSE\nCP 128\nJP NC,LOSE\n' +
    'CALL HUD\nJP DUDRAW\n' +
    'DUEXIT: CP ' + TILE.exit + '\nJP NZ,DUDRAW\n' +
    'LD A,(GOT)\nCP ' + placed + '\nJP Z,WIN\n' +
    prS('DULOCKED', 20, 2, attr(p.paper, 2)) + beepS(140, 35) +
    'DUDRAW: ' + cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    'DUMONSTERS: ' + incV('GTICK') +
    'LD A,(GTICK)\nCP ' + monsterDiv + '\nJP C,DULOOP\n' +
    setV('GTICK', 0) + 'CALL MONMOVE\nJP DULOOP\n' +
    'DUHUD2: ' + prS('DUKINCSTR', 21, 1, titleAttr) +
    prNum('GOT', 21, 7, titleAttr) +
    prS('DUOFSTR', 21, 11, titleAttr) + 'RET\n' +
    monsterMoveAsm(2) +
    monsterAttackAsm(addScore(20) + beepS(25, 40)) +
    ghostTryAsm();
  var data = 'DUMAP:\n' + mapDb(rows, {
    '#': TILE.wall, '.': TILE.dot, 'P': TILE.potion, 'G': TILE.blank,
    'E': TILE.exit, 'T': TILE.treasure, '^': TILE.trap, ' ': TILE.blank
  }) + '\nDUKINCSTR: DB "KINC:",0\nDUOFSTR: DB "/' + placed + '",0\n' +
    'DULOCKED: DB "KELL AZ OSSZES KINC!",0\n' +
    'DUHELP: DB "QAOP MOZGAS SPACE TAMADAS",0\n' +
    'PX DB 0\nPY DB 0\nGTICK DB 0\nGOT DB 0\nIDX DB 0\n' + GHOSTVARS;
  /* a P betű a térképen italt jelent, a hős kezdőhelye (1,1) */
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = MOZGAS, SPACE = TAMADAS', 'GYUJTS ' + placed +
      ' KINCSET, AZTAN KI!',
      'ITAL GYOGYIT, CSAPDA SEBEZ'],
    win: 'KINCSEKEL EGYUTT KIJUTOTTAL!', lose: 'A KAZAMATA GYOZOTT'
  }, game, data);
}

/* ---------------- 18. rpg_mc ---------------- */
function buildRpgMc(p0) {
  var p = params(p0, 'KALANDOR MC');
  var time = clampInt(p.raw.time, 240, 60, 250);
  var hp = clampInt(p.raw.hp, 16 - p.difficulty, 6, 25);
  var div = paceDiv(p.speed, 8);
  var monsterDiv = Math.max(3, 9 - p.difficulty);
  var rows = MAZE_MC.map(function (row, y) {
    return row.split('').map(function (ch, x) {
      if (ch === '#') {
        if ((x + y) % 5 === 0) return '~';
        return (x + y) % 3 === 0 ? '^' : 'T';
      }
      return '.';
    });
  });
  rows[1][1] = '.';
  rows[17][29] = 'C';
  rows[9][15] = 'V';
  [[30,1],[1,15],[30,15]].forEach(function (s) {
    if (rows[s[1]][s[0]] === '.') rows[s[1]][s[0]] = 'G';
  });
  rows = rows.map(function (r) { return r.join(''); });
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', hp) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('GTICK', 0) +
    setV('PX', 1) + setV('PY', 1) + setV('GOLD', 0) + setV('XP', 0) +
    setV('LEVEL', 1) +
    setV('GWALL', TILE.tree) + setV('MAPW', 32) + setV('MAPH', 19) +
    setV('MAPOFF', 1) +
    'LD HL,RPMAP\nLD BC,608\nCALL COPYBUF\n' +
    monsterInitAsm([[7,17],[29,1],[15,5]]) +
    'CALL DRAWMAP\n' + monsterDrawAsm() +
    cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    'CALL HUD\nCALL RPHUD2\n' + prS('RPHELP', 22, 1, inkAttr) +
    'RPLOOP2: HALT\nCALL TICK\nCALL SCAN\n' +
    keyBit('E1', 16, 'RPATTACK') + keyBit('E2', 8, 'RPHEAL') +
    'JP RPSTEP\n' +
    'RPATTACK: CALL MONATTACK\nCALL HUD\nCALL RPHUD2\nJP RPSTEP\n' +
    /* gyógyítás a faluban */
    'RPHEAL: LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nCALL MAPGET\n' +
    'CP ' + TILE.town + '\nJP NZ,RPSTEP\n' +
    'LD A,(GOLD)\nCP 10\nJP C,RPSTEP\nSUB 10\nLD (GOLD),A\n' +
    setV('LIVES', hp) + beepS(35, 40) +
    'CALL HUD\nCALL RPHUD2\nJP RPSTEP\n' +
    'RPSTEP: ' + paceGate(div, 'RPLOOP2') +
    'LD A,(PX)\nLD (NX),A\nLD A,(PY)\nLD (NY),A\n' +
    keyBit('K1', 1, 'RPL') + keyBit('K1', 2, 'RPR') +
    keyBit('K1', 4, 'RPU') + keyBit('K1', 8, 'RPD') +
    'JP RPMONSTERS\n' +
    'RPL: ' + decV('NX') + 'JP RPMOVE\n' +
    'RPR: ' + incV('NX') + 'JP RPMOVE\n' +
    'RPU: ' + decV('NY') + 'JP RPMOVE\n' +
    'RPD: ' + incV('NY') +
    'RPMOVE: LD A,(NY)\nLD B,A\nLD A,(NX)\nLD C,A\nCALL MAPGET\n' +
    'LD (TMP1),A\nCP ' + TILE.tree + '\nJP Z,RPMONSTERS\n' +
    'CP ' + TILE.mountain + '\nJP Z,RPMONSTERS\n' +
    'CP ' + TILE.water + '\nJP Z,RPMONSTERS\n' +
    redrawMapCell('PY', 'PX', 1) +
    'LD A,(NX)\nLD (PX),A\nLD A,(NY)\nLD (PY),A\n' +
    'LD A,(TMP1)\nCP ' + TILE.gem + '\nJP NZ,RPCASTLE\n' +
    'LD A,(PY)\nLD B,A\nLD A,(PX)\nLD C,A\nLD A,' + TILE.grass +
    '\nCALL MAPSET\n' +
    'LD A,(GOLD)\nADD A,20\nJP NC,RPGOLDOK\nLD A,255\n' +
    'RPGOLDOK: LD (GOLD),A\n' +
    'LD A,(XP)\nADD A,5\nLD (XP),A\nCALL RPLEVEL\n' +
    addScore(15) + beepS(28, 35) + 'CALL HUD\nCALL RPHUD2\nJP RPDRAW\n' +
    'RPCASTLE: CP ' + TILE.castle + '\nJP NZ,RPDRAW\n' +
    'LD A,(XP)\nCP 30\nJP NC,WIN\n' +
    prS('RPNEEDXP', 20, 2, attr(p.paper, 2)) + beepS(140, 35) +
    'RPDRAW: ' + cellXYoff(TILE.hero, 'PY', 'PX', 1) +
    'RPMONSTERS: ' + incV('GTICK') +
    'LD A,(GTICK)\nCP ' + monsterDiv + '\nJP C,RPLOOP2\n' +
    setV('GTICK', 0) + 'CALL MONMOVE\nJP RPLOOP2\n' +
    'RPLEVEL: LD A,(XP)\n' + setV('LEVEL', 1) +
    'RPLEVELL: CP 10\nRET C\nSUB 10\n' + incV('LEVEL') + 'JP RPLEVELL\n' +
    'RPHUD2: ' + prS('RPAVSTR', 21, 1, titleAttr) +
    prNum('GOLD', 21, 8, titleAttr) +
    prS('RPXPSTR', 21, 13, titleAttr) + prNum('XP', 21, 16, titleAttr) +
    prS('RPSZINTSTR', 21, 21, titleAttr) +
    prNum('LEVEL', 21, 27, titleAttr) + 'RET\n' +
    monsterMoveAsm(2) +
    monsterAttackAsm(
      addScore(20) +
      'LD A,(XP)\nADD A,10\nLD (XP),A\nCALL RPLEVEL\n' +
      'LD A,(GOLD)\nADD A,15\nJP NC,RPGOLD2\nLD A,255\n' +
      'RPGOLD2: LD (GOLD),A\n' + beepS(25, 40)) +
    ghostTryAsm();
  var data = 'RPMAP:\n' + mapDb(rows, {
    '.': TILE.grass, 'T': TILE.tree, '^': TILE.mountain, '~': TILE.water,
    'C': TILE.castle, 'V': TILE.town, 'G': TILE.gem, ' ': TILE.grass
  }) + '\nRPAVSTR: DB "ARANY:",0\nRPXPSTR: DB "XP:",0\n' +
    'RPSZINTSTR: DB "SZINT:",0\n' +
    'RPNEEDXP: DB "KELL 30 XP A VARHOZ!",0\n' +
    'RPHELP: DB "QAOP MOZGAS SPACE HARC T GYOGY",0\n' +
    'PX DB 0\nPY DB 0\nGTICK DB 0\nGOLD DB 0\nXP DB 0\nLEVEL DB 1\n' +
    'IDX DB 0\n' + GHOSTVARS;
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = MOZGAS, SPACE = HARC', 'GYUJTS XP-T ES ARANYAT,',
      '30 XP UTAN IRANY A VAR!'],
    win: 'A VAR HOSKENT FOGADOTT!', lose: 'A SZORNYEK GYOZTEK'
  }, game, data);
}

/* ---------------- 19. naptar_mc (hasznos program) ----------------
   Naptár 2000-2035: QAOP napválasztás, F/G hónap, T/B év. */
function buildNaptarMc(p0) {
  var p = params(p0, 'NAPTAR MC');
  var year = clampInt(p.raw.year, 2026, 2000, 2035);
  var month = clampInt(p.raw.month, 12, 1, 12);
  var day = clampInt(p.raw.day, 14, 1, 31);
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var yearWd = [], yearLeap = [];
  for (var y = 2000; y <= 2035; y++) {
    yearWd.push((new Date(Date.UTC(y, 0, 1)).getUTCDay() + 6) % 7);
    yearLeap.push((y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 1 : 0);
  }
  var months = ['JANUAR', 'FEBRUAR', 'MARCIUS', 'APRILIS', 'MAJUS',
    'JUNIUS', 'JULIUS', 'AUGUSZTUS', 'SZEPTEMBER', 'OKTOBER',
    'NOVEMBER', 'DECEMBER'];
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('YOFF', year - 2000) + setV('MONTH', month) +
    setV('SELDAY', day) +
    'CALL NADRAW\n' +
    'NALOOP: HALT\nCALL SCAN\n' +
    keyBit('E1', 1, 'NALEFT') + keyBit('E1', 2, 'NARIGHT') +
    keyBit('E1', 4, 'NAUP') + keyBit('E1', 8, 'NADOWN') +
    keyBit('E2', 32, 'NAMONDEC') + keyBit('E2', 64, 'NAMONINC') +
    keyBit('E2', 8, 'NAYEARDEC') + keyBit('E2', 16, 'NAYEARINC') +
    'JP NALOOP\n' +
    'NALEFT: LD A,(SELDAY)\nCP 1\nJP Z,NALOOP\n' + decV('SELDAY') +
    'JP NACHG\n' +
    'NARIGHT: CALL NADAYS\nLD A,(SELDAY)\nLD B,A\nLD A,(DAYS)\n' +
    'CP B\nJP Z,NALOOP\n' + incV('SELDAY') + 'JP NACHG\n' +
    'NAUP: LD A,(SELDAY)\nCP 8\nJP C,NALOOP\nSUB 7\nLD (SELDAY),A\n' +
    'JP NACHG\n' +
    'NADOWN: CALL NADAYS\nLD A,(SELDAY)\nADD A,7\nLD B,A\n' +
    'LD A,(DAYS)\nCP B\nJP C,NALOOP\nLD A,B\nLD (SELDAY),A\n' +
    'JP NACHG\n' +
    'NAMONDEC: LD A,(MONTH)\nCP 1\nJP NZ,NAMONDEC2\n' +
    'LD A,(YOFF)\nOR A\nJP Z,NALOOP\n' + decV('YOFF') +
    setV('MONTH', 12) + 'JP NACHG\n' +
    'NAMONDEC2: ' + decV('MONTH') + 'JP NACHG\n' +
    'NAMONINC: LD A,(MONTH)\nCP 12\nJP NZ,NAMONINC2\n' +
    'LD A,(YOFF)\nCP 35\nJP Z,NALOOP\n' + incV('YOFF') +
    setV('MONTH', 1) + 'JP NACHG\n' +
    'NAMONINC2: ' + incV('MONTH') + 'JP NACHG\n' +
    'NAYEARDEC: LD A,(YOFF)\nOR A\nJP Z,NALOOP\n' + decV('YOFF') +
    'JP NACHG\n' +
    'NAYEARINC: LD A,(YOFF)\nCP 35\nJP Z,NALOOP\n' + incV('YOFF') +
    'NACHG: CALL NADAYS\nLD A,(SELDAY)\nLD B,A\nLD A,(DAYS)\n' +
    'CP B\nJP NC,NACHG2\nLD (SELDAY),A\nNACHG2: ' + beepS(55, 12) +
    'CALL NADRAW\nJP NALOOP\n' +
    /* napok száma a hónapban -> DAYS */
    'NADAYS: LD A,(MONTH)\nDEC A\nLD E,A\nLD D,0\nLD HL,NAMONDAYS\n' +
    'ADD HL,DE\nLD A,(HL)\nLD (DAYS),A\n' +
    'LD A,(MONTH)\nCP 2\nRET NZ\n' +
    'LD A,(YOFF)\nLD E,A\nLD D,0\nLD HL,NAYEARLEAP\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nRET Z\n' + setV('DAYS', 29) + 'RET\n' +
    'NADRAW: LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    /* hónap neve + év */
    'LD A,(MONTH)\nDEC A\nADD A,A\nLD E,A\nLD D,0\nLD HL,NAMONNAMES\n' +
    'ADD HL,DE\nLD A,(HL)\nINC HL\nLD H,(HL)\nLD L,A\n' +
    'LD B,1\nLD C,2\nLD D,' + titleAttr + '\nCALL PRINT\n' +
    prS('NAYEARSTR', 1, 18, titleAttr) +
    'LD A,(YOFF)\nLD B,1\nLD C,20\nLD D,' + titleAttr +
    '\nCALL NAPR2B\n' +
    prS('NAWDSTR', 4, 2, inkAttr) +
    fillAttr(5, 0, 32, 1, attr(p.paper, p.accent)) +
    /* első nap hétköznapja */
    'CALL NADAYS\n' +
    'LD A,(YOFF)\nLD E,A\nLD D,0\nLD HL,NAYEARWD\nADD HL,DE\n' +
    'LD A,(HL)\nLD (FIRSTWD),A\n' +
    'LD A,(MONTH)\nDEC A\nLD E,A\nLD D,0\nLD HL,NAMONOFF\n' +
    'ADD HL,DE\nLD A,(HL)\nLD B,A\nLD A,(FIRSTWD)\nADD A,B\n' +
    'LD (FIRSTWD),A\n' +
    'LD A,(MONTH)\nCP 3\nJP C,NAWD2\n' +
    'LD A,(YOFF)\nLD E,A\nLD D,0\nLD HL,NAYEARLEAP\nADD HL,DE\n' +
    'LD A,(HL)\nOR A\nJP Z,NAWD2\n' + incV('FIRSTWD') +
    'NAWD2: LD A,(FIRSTWD)\n' +
    'NAWDMOD: CP 7\nJP C,NAWDDONE\nSUB 7\nJP NAWDMOD\n' +
    'NAWDDONE: LD (FIRSTWD),A\n' +
    /* rács */
    setV('DAYI', 1) + setV('GROW', 7) +
    'LD A,(FIRSTWD)\nADD A,A\nADD A,A\nADD A,2\nLD (GCOL),A\n' +
    'NAGRID: LD A,(DAYI)\nLD B,0\nLD A,(SELDAY)\nLD C,A\n' +
    'LD A,(DAYI)\nCP C\nJP NZ,NAGRID2\nLD B,1\n' +
    'NAGRID2: LD A,B\nLD (TMP4),A\n' +
    'LD A,(DAYI)\nLD B,A\nLD A,(GROW)\nLD (TMP2),A\n' +
    'LD A,B\nLD B,0\nLD A,(TMP2)\nLD B,A\nLD A,(GCOL)\nLD C,A\n' +
    'LD A,(TMP4)\nOR A\nJP Z,NAGRID3\nLD D,' + (titleAttr | 128) +
    '\nJP NAGRID4\nNAGRID3: LD D,' + inkAttr + '\n' +
    'NAGRID4: LD A,(DAYI)\nCALL NAPR2B\n' +
    'LD A,(GCOL)\nADD A,4\nLD (GCOL),A\nCP 30\nJP C,NAGRID5\n' +
    setV('GCOL', 2) + incV('GROW') +
    'NAGRID5: ' + incV('DAYI') +
    'LD A,(DAYI)\nLD B,A\nLD A,(DAYS)\nCP B\nJP NC,NAGRID\n' +
    /* kiválasztott dátum + segítség */
    prS('NASELSTR', 18, 2, titleAttr) +
    prS('NAYEARSTR', 18, 16, titleAttr) +
    'LD A,(YOFF)\nLD B,18\nLD C,18\nLD D,' + titleAttr +
    '\nCALL NAPR2B\n' +
    'LD A,46\nLD B,18\nLD C,20\nLD D,' + titleAttr + '\nCALL PRCH\n' +
    'LD A,(MONTH)\nLD B,18\nLD C,21\nLD D,' + titleAttr +
    '\nCALL NAPR2B\n' +
    'LD A,46\nLD B,18\nLD C,23\nLD D,' + titleAttr + '\nCALL PRCH\n' +
    'LD A,(SELDAY)\nLD B,18\nLD C,24\nLD D,' + titleAttr +
    '\nCALL NAPR2B\n' +
    prS('NAHELP1', 20, 2, inkAttr) +
    prS('NAHELP2', 21, 2, inkAttr) + 'RET\n' +
    /* NAPR2B: A=érték(0-99) B=sor C=oszlop D=attr, két számjegy */
    'NAPR2B: LD (TMP1),A\nLD A,B\nLD (PRROW2),A\nLD A,C\n' +
    'LD (PRCOL2),A\nLD A,D\nLD (PRATTR2),A\nLD B,48\nLD A,(TMP1)\n' +
    'NAPR2BL: CP 10\nJP C,NAPR2BD\nSUB 10\nINC B\nJP NAPR2BL\n' +
    'NAPR2BD: LD (TMP1),A\nLD A,B\nLD (TMP2),A\n' +
    'LD A,(PRROW2)\nLD B,A\nLD A,(PRCOL2)\nLD C,A\n' +
    'LD A,(PRATTR2)\nLD D,A\nLD A,(TMP2)\nCALL PRCH\n' +
    'LD A,(TMP1)\nADD A,48\nLD (TMP2),A\n' +
    'LD A,(PRROW2)\nLD B,A\nLD A,(PRCOL2)\nINC A\nLD C,A\n' +
    'LD A,(PRATTR2)\nLD D,A\nLD A,(TMP2)\nCALL PRCH\nRET\n';
  var data = 'NAMONNAMES: DW ' +
    months.map(function (m, i) { return 'NAMON' + i; }).join(',') + '\n' +
    months.map(function (m, i) {
      return 'NAMON' + i + ': DB "' + m + '",0';
    }).join('\n') + '\n' +
    'NAMONDAYS: DB 31,28,31,30,31,30,31,31,30,31,30,31\n' +
    'NAMONOFF: DB 0,3,3,6,1,4,6,2,5,0,3,5\n' +
    'NAYEARWD: DB ' + yearWd.join(',') + '\n' +
    'NAYEARLEAP: DB ' + yearLeap.join(',') + '\n' +
    'NAYEARSTR: DB "20",0\n' +
    'NAWDSTR: DB "H   K   SZE CS  P   SZO V",0\n' +
    'NASELSTR: DB "KIVALASZTVA:",0\n' +
    'NAHELP1: DB "QAOP = NAP, F/G = HONAP",0\n' +
    'NAHELP2: DB "T/B = EV (2000-2035)",0\n' +
    'YOFF DB 0\nMONTH DB 1\nSELDAY DB 1\nDAYS DB 31\nFIRSTWD DB 0\n' +
    'DAYI DB 1\nGROW DB 7\nGCOL DB 2\n' +
    'PRROW2 DB 0\nPRCOL2 DB 0\nPRATTR2 DB 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = NAPVALASZTAS', 'F/G = HONAP, T/B = EV',
      '2000-2035, SZOKOEVEKKEL'],
    win: 'KESZ', lose: 'VEGE'
  }, game, data);
}

/* ---------------- 20. szovegszerkeszto_mc ----------------
   Egyoldalas szövegszerkesztő: gépelés, ENTER, DELETE,
   kurzornyilak, karakterszámláló. 32x20 karakter. */
function buildSzovegMc(p0) {
  var p = params(p0, 'SZOVEGSZERKESZTO MC');
  var initText = cleanText(p.raw.text, 'IRJ IDE VALAMIT!', 200);
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('CX', Math.min(initText.length, 31)) + setV('CY', 0) +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,639\nLD A,32\nLD (HL),A\nLDIR\n' +
    'LD HL,EDINIT\nLD DE,BUF\n' +
    'EDINITL: LD A,(HL)\nOR A\nJP Z,EDINITD\nLD (DE),A\nINC HL\n' +
    'INC DE\nJP EDINITL\nEDINITD: ' +
    'LD A,0\nLD (23560),A\nCALL EDDRAW\n' +
    'EDLOOP: HALT\nLD A,(23560)\nOR A\nJP Z,EDLOOP\n' +
    'LD (KEY),A\nLD A,0\nLD (23560),A\n' +
    'LD A,(KEY)\nCP 13\nJP Z,EDENTER\nCP 12\nJP Z,EDDEL\n' +
    'CP 8\nJP Z,EDLEFT\nCP 9\nJP Z,EDRIGHT\nCP 10\nJP Z,EDDOWN\n' +
    'CP 11\nJP Z,EDUP\nCP 32\nJP C,EDLOOP\nCP 127\nJP NC,EDLOOP\n' +
    /* karakter beírása */
    'CALL EDADDR\nLD A,(KEY)\nLD (HL),A\n' + beepS(70, 4) +
    'LD A,(CX)\nINC A\nLD (CX),A\nCP 32\nJP C,EDREDRAW\n' +
    setV('CX', 0) + 'LD A,(CY)\nCP 19\nJP Z,EDREDRAW\n' +
    incV('CY') + 'JP EDREDRAW\n' +
    'EDENTER: ' + setV('CX', 0) +
    'LD A,(CY)\nCP 19\nJP Z,EDREDRAW\n' + incV('CY') +
    'JP EDREDRAW\n' +
    'EDDEL: LD A,(CX)\nOR A\nJP NZ,EDDEL2\n' +
    'LD A,(CY)\nOR A\nJP Z,EDLOOP\n' + decV('CY') + setV('CX', 31) +
    'JP EDDEL3\nEDDEL2: ' + decV('CX') +
    'EDDEL3: CALL EDADDR\nLD A,32\nLD (HL),A\n' + beepS(90, 6) +
    'JP EDREDRAW\n' +
    'EDLEFT: LD A,(CX)\nOR A\nJP Z,EDLOOP\n' + decV('CX') +
    'JP EDREDRAW\n' +
    'EDRIGHT: LD A,(CX)\nCP 31\nJP Z,EDLOOP\n' + incV('CX') +
    'JP EDREDRAW\n' +
    'EDDOWN: LD A,(CY)\nCP 19\nJP Z,EDLOOP\n' + incV('CY') +
    'JP EDREDRAW\n' +
    'EDUP: LD A,(CY)\nOR A\nJP Z,EDLOOP\n' + decV('CY') +
    'EDREDRAW: CALL EDDRAW\nJP EDLOOP\n' +
    /* kurzor címe HL-ben: BUF + CY*32 + CX */
    'EDADDR: LD A,(CY)\nLD L,A\nLD H,0\nADD HL,HL\nADD HL,HL\n' +
    'ADD HL,HL\nADD HL,HL\nADD HL,HL\nLD A,(CX)\nLD E,A\nLD D,0\n' +
    'ADD HL,DE\nLD DE,BUF\nADD HL,DE\nRET\n' +
    'EDDRAW: LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    prS('EDTITLE', 0, 0, titleAttr) +
    prS('EDCNTSTR', 0, 18, titleAttr) +
    'CALL EDCOUNT\n' + prNum16('CNT16', 0, 27, titleAttr) +
    fillAttr(1, 0, 32, 1, attr(p.paper, p.accent)) +
    setV('MR', 0) +
    'EDROW: ' + setV('MC', 0) +
    'EDCOL: LD A,(MR)\nLD (CY2),A\nLD A,(MC)\nLD (CX2),A\n' +
    /* cím: BUF+MR*32+MC */
    'LD A,(MR)\nLD L,A\nLD H,0\nADD HL,HL\nADD HL,HL\nADD HL,HL\n' +
    'ADD HL,HL\nADD HL,HL\nLD A,(MC)\nLD E,A\nLD D,0\nADD HL,DE\n' +
    'LD DE,BUF\nADD HL,DE\nLD A,(HL)\nLD (TMP1),A\n' +
    'LD A,(MR)\nADD A,2\nLD B,A\nLD A,(MC)\nLD C,A\nLD D,' + inkAttr +
    '\nLD A,(TMP1)\nCALL PRCH\n' +
    incV('MC') + 'LD A,(MC)\nCP 32\nJP NZ,EDCOL\n' +
    incV('MR') + 'LD A,(MR)\nCP 20\nJP NZ,EDROW\n' +
    /* kurzor villogó attribútummal */
    'LD A,(CY)\nADD A,2\nLD B,A\nLD A,(CX)\nLD C,A\nCALL ATTRADDR\n' +
    'LD A,(HL)\nOR 128\nLD (HL),A\n' +
    prS('EDHELP', 22, 1, inkAttr) + 'RET\n' +
    'EDCOUNT: LD HL,0\nLD (CNT16),HL\nLD HL,BUF\nLD BC,640\n' +
    'EDCNTL: LD A,(HL)\nCP 32\nJP Z,EDCNTN\n' +
    'PUSH HL\nPUSH BC\nLD HL,(CNT16)\nINC HL\nLD (CNT16),HL\n' +
    'POP BC\nPOP HL\n' +
    'EDCNTN: INC HL\nDEC BC\nLD A,B\nOR C\nJP NZ,EDCNTL\nRET\n';
  var data = 'EDINIT: DB "' + initText + '",0\n' +
    'EDTITLE: DB "SZOVEGSZERKESZTO",0\n' +
    'EDCNTSTR: DB "KARAKTER:",0\n' +
    'EDHELP: DB "GEPELJ! ENTER, DELETE, NYILAK",0\n' +
    'CX DB 0\nCY DB 0\nCX2 DB 0\nCY2 DB 0\nKEY DB 0\nCNT16 DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['GEPELJ A BILLENTYUZETEN', 'ENTER = UJ SOR, DELETE = TOROL',
      'KURZORNYILAK = MOZGAS'],
    win: 'KESZ', lose: 'VEGE'
  }, game, data);
}

/* ---------------- 21. szamologep_mc ----------------
   Számológép: számjegyek, + - * /, = vagy ENTER, C törlés.
   Előjeles, -9999..9999. */
function buildSzamoloMc(p0) {
  var p = params(p0, 'SZAMOLOGEP MC');
  var inkAttr = attr(p.paper, p.ink);
  var titleAttr = attr(p.paper, p.accent);
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('OP', 0) + setV('ENTF', 0) + setV('ERRF', 0) +
    'LD HL,0\nLD (ACC16),HL\nLD (CUR16),HL\n' +
    'LD A,0\nLD (23560),A\nCALL CADRAW\n' +
    'CALOOP: HALT\nLD A,(23560)\nOR A\nJP Z,CALOOP\n' +
    'LD (KEY),A\nLD A,0\nLD (23560),A\n' +
    'LD A,(KEY)\nCP 48\nJP C,CAOPCHK\nCP 58\nJP NC,CAOPCHK\n' +
    /* számjegy */
    'SUB 48\nLD (DIG),A\n' +
    'LD A,(ENTF)\nOR A\nJP NZ,CADIG2\n' +
    'LD HL,0\nLD (CUR16),HL\n' + setV('ENTF', 1) + setV('ERRF', 0) +
    'CADIG2: LD HL,(CUR16)\nLD DE,1000\nOR A\nSBC HL,DE\n' +
    'JP NC,CALOOP\n' +
    'LD HL,(CUR16)\nLD DE,(CUR16)\nADD HL,HL\nADD HL,HL\n' +
    'ADD HL,DE\nADD HL,HL\nLD A,(DIG)\nLD E,A\nLD D,0\nADD HL,DE\n' +
    'LD (CUR16),HL\n' + beepS(65, 6) + 'CALL CADRAW\nJP CALOOP\n' +
    'CAOPCHK: LD A,(KEY)\nCP 43\nJP Z,CAOP1\nCP 45\nJP Z,CAOP2\n' +
    'CP 42\nJP Z,CAOP3\nCP 47\nJP Z,CAOP4\nCP 61\nJP Z,CAEQ\n' +
    'CP 13\nJP Z,CAEQ\nCP 99\nJP Z,CACLEAR\nCP 67\nJP Z,CACLEAR\n' +
    'CP 12\nJP Z,CABACK\nJP CALOOP\n' +
    'CAOP1: ' + setV('NEWOP', 1) + 'JP CAOPSET\n' +
    'CAOP2: ' + setV('NEWOP', 2) + 'JP CAOPSET\n' +
    'CAOP3: ' + setV('NEWOP', 3) + 'JP CAOPSET\n' +
    'CAOP4: ' + setV('NEWOP', 4) +
    'CAOPSET: LD A,(ENTF)\nOR A\nJP Z,CAOPSET2\nCALL CAAPPLY\n' +
    'CAOPSET2: LD A,(NEWOP)\nLD (OP),A\n' + setV('ENTF', 0) +
    beepS(50, 10) + 'CALL CADRAW\nJP CALOOP\n' +
    'CAEQ: LD A,(ENTF)\nOR A\nJP Z,CAEQ2\nCALL CAAPPLY\n' +
    'CAEQ2: ' + setV('OP', 0) + setV('ENTF', 0) + beepS(35, 25) +
    'CALL CADRAW\nJP CALOOP\n' +
    'CACLEAR: LD HL,0\nLD (ACC16),HL\nLD (CUR16),HL\n' +
    setV('OP', 0) + setV('ENTF', 0) + setV('ERRF', 0) +
    beepS(90, 15) + 'CALL CADRAW\nJP CALOOP\n' +
    'CABACK: LD HL,(CUR16)\nLD (TMP16),HL\nLD HL,0\nLD (CUR16),HL\n' +
    'CABACKL: LD HL,(TMP16)\nLD DE,10\nOR A\nSBC HL,DE\nJP C,CABACKD\n' +
    'LD (TMP16),HL\nLD HL,(CUR16)\nINC HL\nLD (CUR16),HL\n' +
    'JP CABACKL\nCABACKD: CALL CADRAW\nJP CALOOP\n' +
    /* művelet alkalmazása: ACC = ACC OP CUR */
    'CAAPPLY: LD A,(OP)\nOR A\nJP NZ,CAAP1\n' +
    'LD HL,(CUR16)\nLD (ACC16),HL\nRET\n' +
    'CAAP1: CP 1\nJP NZ,CAAP2\nLD HL,(ACC16)\nLD DE,(CUR16)\n' +
    'ADD HL,DE\nLD (ACC16),HL\nJP CACLAMP\n' +
    'CAAP2: CP 2\nJP NZ,CAAP3\nLD HL,(ACC16)\nLD DE,(CUR16)\n' +
    'OR A\nSBC HL,DE\nLD (ACC16),HL\nJP CACLAMP\n' +
    'CAAP3: CP 3\nJP NZ,CAAP4\nCALL CAMUL\nJP CACLAMP\n' +
    'CAAP4: CALL CADIV\n' +
    'CACLAMP: LD HL,(ACC16)\nLD A,H\nAND 128\nJP NZ,CACLAMPN\n' +
    'LD HL,(ACC16)\nLD DE,10000\nOR A\nSBC HL,DE\nJP C,CACLAMPD\n' +
    'LD HL,9999\nLD (ACC16),HL\nRET\n' +
    'CACLAMPN: LD HL,(ACC16)\nCALL CANEGHL\nLD DE,10000\nOR A\n' +
    'SBC HL,DE\nJP C,CACLAMPD\nLD HL,9999\nCALL CANEGHL\n' +
    'LD (ACC16),HL\nRET\nCACLAMPD: RET\n' +
    'CANEGHL: LD A,H\nCPL\nLD H,A\nLD A,L\nCPL\nLD L,A\nINC HL\nRET\n' +
    /* előjel + abszolút értékek: SIGNF, ABSACC, ABSCUR */
    'CAABS: ' + setV('SIGNF', 0) +
    'LD HL,(ACC16)\nLD A,H\nAND 128\nJP Z,CAABS2\n' +
    'LD A,(SIGNF)\nXOR 1\nLD (SIGNF),A\nLD HL,(ACC16)\n' +
    'CALL CANEGHL\nLD (ABSACC),HL\nJP CAABS3\n' +
    'CAABS2: LD HL,(ACC16)\nLD (ABSACC),HL\n' +
    'CAABS3: LD HL,(CUR16)\nLD A,H\nAND 128\nJP Z,CAABS4\n' +
    'LD A,(SIGNF)\nXOR 1\nLD (SIGNF),A\nLD HL,(CUR16)\n' +
    'CALL CANEGHL\nLD (ABSCUR),HL\nRET\n' +
    'CAABS4: LD HL,(CUR16)\nLD (ABSCUR),HL\nRET\n' +
    'CAMUL: CALL CAABS\nLD HL,0\nLD (RES16),HL\n' +
    'CAMULL: LD HL,(ABSCUR)\nLD A,H\nOR L\nJP Z,CAMULD\n' +
    'DEC HL\nLD (ABSCUR),HL\nLD HL,(RES16)\nLD DE,(ABSACC)\n' +
    'ADD HL,DE\nLD (RES16),HL\n' +
    'LD DE,10000\nOR A\nSBC HL,DE\nJP NC,CAMULD\nJP CAMULL\n' +
    'CAMULD: LD HL,(RES16)\nLD A,(SIGNF)\nOR A\nJP Z,CAMULS\n' +
    'CALL CANEGHL\nCAMULS: LD (ACC16),HL\nRET\n' +
    'CADIV: CALL CAABS\nLD HL,(ABSCUR)\nLD A,H\nOR L\nJP NZ,CADIV2\n' +
    setV('ERRF', 1) + 'LD HL,0\nLD (ACC16),HL\nRET\n' +
    'CADIV2: LD HL,0\nLD (RES16),HL\nLD HL,(ABSACC)\n' +
    'LD (TMP16),HL\n' +
    'CADIVL: LD HL,(TMP16)\nLD DE,(ABSCUR)\nOR A\nSBC HL,DE\n' +
    'JP C,CADIVD\nLD (TMP16),HL\nLD HL,(RES16)\nINC HL\n' +
    'LD (RES16),HL\nJP CADIVL\n' +
    'CADIVD: LD HL,(RES16)\nLD A,(SIGNF)\nOR A\nJP Z,CADIVS\n' +
    'CALL CANEGHL\nCADIVS: LD (ACC16),HL\nRET\n' +
    'CADRAW: LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    prS('CATITLE', 1, 8, titleAttr) +
    fillAttr(3, 4, 24, 6, attr(0, 0)) +
    fillAttr(4, 5, 22, 4, attr(7, 0)) +
    'LD A,(ERRF)\nOR A\nJP Z,CADRAW2\n' +
    prS('CAERRSTR', 5, 10, attr(7, 2)) + 'JP CADRAW3\n' +
    'CADRAW2: LD A,(ENTF)\nOR A\nJP Z,CADRAWACC\n' +
    'LD HL,(CUR16)\nLD (DISP16),HL\nJP CADRAWNUM\n' +
    'CADRAWACC: LD HL,(ACC16)\nLD (DISP16),HL\n' +
    'CADRAWNUM: LD HL,(DISP16)\nLD A,H\nAND 128\nJP Z,CADRAWPOS\n' +
    'LD A,45\nLD B,5\nLD C,19\nLD D,' + attr(7, 0) +
    '\nCALL PRCH\nLD HL,(DISP16)\nCALL CANEGHL\nLD (DISP16),HL\n' +
    'CADRAWPOS: ' + prNum16('DISP16', 5, 20, attr(7, 0)) +
    'LD A,(OP)\nOR A\nJP Z,CADRAW3\nDEC A\nLD E,A\nLD D,0\n' +
    'LD HL,CAOPS\nADD HL,DE\nLD A,(HL)\nLD B,5\nLD C,8\nLD D,' +
    attr(7, 2) + '\nCALL PRCH\n' +
    'CADRAW3: ' + prS('CAHELP1', 11, 2, inkAttr) +
    prS('CAHELP2', 13, 2, inkAttr) +
    prS('CAHELP3', 15, 2, inkAttr) +
    prS('CAHELP4', 17, 2, inkAttr) + 'RET\n';
  var data = 'CAOPS: DB "+-*/"\n' +
    'CATITLE: DB "SZAMOLOGEP",0\n' +
    'CAERRSTR: DB "HIBA: /0",0\n' +
    'CAHELP1: DB "SZAMJEGYEK: 0-9",0\n' +
    'CAHELP2: DB "MUVELET: + - * /",0\n' +
    'CAHELP3: DB "= VAGY ENTER: EREDMENY",0\n' +
    'CAHELP4: DB "C = TORLES, DELETE = VISSZA",0\n' +
    'OP DB 0\nNEWOP DB 0\nENTF DB 0\nERRF DB 0\nKEY DB 0\nDIG DB 0\n' +
    'SIGNF DB 0\nACC16 DW 0\nCUR16 DW 0\nRES16 DW 0\nTMP16 DW 0\n' +
    'ABSACC DW 0\nABSCUR DW 0\nDISP16 DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['SZAMJEGYEK ES + - * /', '= VAGY ENTER: EREDMENY',
      'C = TORLES'],
    win: 'KESZ', lose: 'VEGE'
  }, game, data);
}

  function buildGyujtoMc(p0) {
    var p = params(p0, 'CSILLAG MC');
    var stars = clampInt(p.raw.stars, 3, 3, 20);
    var time = clampInt(p.raw.time, 60, 15, 250);
    var lives = clampInt(p.raw.lives, 3, 1, 9);
    var div = paceDiv(p.speed, 8);
    var fixed = optOn(p0, 'fixedStar');
    var memory48 = parseInt(p.raw.memory, 10) === 48;
    var starX = clampInt(p.raw.starX, 18, 0, 31);
    var starY = clampInt(p.raw.starY, 12, 1, 21);
    var inkAttr = attr(p.paper, p.ink);
    var paperAttr = attr(p.paper, p.paper);
    var starSetup = (fixed ? setV('CAX', starX) + setV('CAY', starY) : 'CALL COLNEWSTAR\n') + 'CALL COLSTAR\n';
    var game = startHead() +
      setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', time) +
      setV('FRAME', 0) + setV('PACE', 0) +
      'COLSTART: LD A,' + paperAttr + '\nCALL INITSCR\n' +
      setV('CPX', 16) + setV('CPY', 12) + setV('SCORE', 0) +
      setV('TIME', time) + setV('FRAME', 0) + setV('PACE', 0) +
      setV('COLARM', 0) + starSetup + 'CALL COLHERO\nCALL HUD\n' +
      prS('COLHELP', 22, 2, inkAttr) +
      'COLLOOP: HALT\nCALL CTICK\nCALL SCAN\n' + paceGate(div, 'COLLOOP') +
      'LD A,(CPX)\nLD (CNX),A\nLD A,(CPY)\nLD (CNY),A\n' +
      keyBit('K1', 1, 'COLL') + keyBit('K1', 2, 'COLR') +
      keyBit('K1', 4, 'COLU') + keyBit('K1', 8, 'COLD') +
      'JP COLCHECK\n' +
      'COLL: ' + decV('CNX') + 'JP COLCHECK\n' +
      'COLR: ' + incV('CNX') + 'JP COLCHECK\n' +
      'COLU: ' + decV('CNY') + 'JP COLCHECK\n' +
      'COLD: ' + incV('CNY') +
      'COLCHECK: LD A,(CNX)\nCP 32\nJP C,COLXOK\n' + setV('CNX', 31) +
      'COLXOK: LD A,(CNY)\nCP 1\nJP NC,COLYHI\n' + setV('CNY', 1) +
      'COLYHI: LD A,(CNY)\nCP 22\nJP C,COLYOK\n' + setV('CNY', 21) +
      'COLYOK: LD A,(CPX)\nLD B,A\nLD A,(CAX)\nCP B\nJP NZ,COLARMED\n' +
      'LD A,(CPY)\nLD B,A\nLD A,(CAY)\nCP B\nJP NZ,COLARMED\n' +
      'JP COLCAND\n' +
      'COLARMED: LD A,1\nLD (COLARM),A\n' +
      'COLCAND: LD A,(CNX)\nLD B,A\nLD A,(CAX)\nCP B\nJP NZ,COLMOVE\n' +
      'LD A,(CNY)\nLD B,A\nLD A,(CAY)\nCP B\nJP NZ,COLMOVE\n' +
      'LD A,(COLARM)\nOR A\nJP Z,COLMOVE\n' +
      'LD A,0\nLD (COLARM),A\n' +
      'LD A,1\nCALL ADDSCORE\n' + beepS(25, 20) + 'CALL HUD\n' +
      'LD A,(SCORE)\nCP ' + stars + '\nJP C,COLMOVE\nJP WIN\n' +
      'LD A,(CAY)\nLD B,A\nLD A,(CAX)\nLD C,A\nLD A,' + TILE.blank +
      '\nCALL CELL\n' + starSetup +
      'COLMOVE: LD A,(CPY)\nLD B,A\nLD A,(CPX)\nLD C,A\nLD A,' + TILE.blank +
      '\nCALL CELL\nLD A,(CNX)\nLD (CPX),A\nLD A,(CNY)\nLD (CPY),A\n' +
      'CALL COLHERO\nJP COLLOOP\n' +
      'CTICK: ' + incV('FRAME') + 'LD A,(FRAME)\nCP 50\nRET C\n' + setV('FRAME', 0) +
      'LD A,(TIME)\nOR A\nRET Z\n' + decV('TIME') + 'CALL HUD\n' +
      'LD A,(TIME)\nOR A\nJP Z,COLLIFE\nRET\n' +
      'COLLIFE: ' + decV('LIVES') +
      'LD A,(LIVES)\nOR A\nJP Z,LOSE\nJP COLSTART\n' +
      'COLNEWSTAR: CALL RAND\nAND 31\nCP 1\nJP C,COLNEWSTAR\n' +
      'CP 31\nJP NC,COLNEWSTAR\nLD (CAX),A\nCALL RAND\nAND 31\n' +
      'CP 2\nJP C,COLNEWSTAR\nCP 20\nJP NC,COLNEWSTAR\nLD (CAY),A\nRET\n' +
      'COLSTAR: ' + cellXYoff(TILE.star, 'CAY', 'CAX', 0) + 'RET\n' +
      'COLHERO: ' + cellXYoff(TILE.hero, 'CPY', 'CPX', 0) + 'RET\n';
    var data = 'COLHELP: DB "OQ MOZGAS, GYUJTS CSILLAGOT",0\n' +
      'CAX DB 0\nCAY DB 0\nCNX DB 0\nCNY DB 0\nCPX DB 0\nCPY DB 0\nCOLARM DB 0\n';
    return makeSrc(p, {
      title: p.title,
      help: ['OQ VAGY 5678 = MOZGAS', 'GYUJTS ' + stars + ' CSILLAGOT',
        'IDO: ' + time + ' MP'],
      win: 'MIND MEGVAN!', lose: 'LEJART AZ IDO'
    }, game, data, { org: memory48 ? 32768 : 24576, buf: memory48 ? 45056 : 32000 });
  }

/* ---------------- export ---------------- */
function createMc(deps) {
  if (!deps || typeof deps.asmToTap !== 'function') {
    throw new Error('mc-zxspec: deps.asmToTap függvény kell ' +
      '(pl. RHZXSPEC.asmToTap a zxspecgen.js-ből)');
  }
  function wrap(name, desc, builder) {
    return {
      desc: desc,
      build: function (p) {
        var src = builder(p || {});
        var r = deps.asmToTap(src);
        r.template = name;
        r.params = p || {};
        r.source = src;
        return r;
      }
    };
  }
  return {
    templates: {
      gyujtogetos_mc: wrap('gyujtogetos_mc',
        'ZX81-váz felfelé portolva: Z80 csillaggyűjtés, 16K-s ORG 24576/BUF 32000 vagy 48K-s ORG 32768/BUF 45056, életek és beeper; opciók: fixedStar, starX, starY',
        buildGyujtoMc),
      labirintus_mc: wrap('labirintus_mc',
        'Gépi kódú labirintus szellemmel, visszaszámlálóval',
        buildLabirintusMc),
      platform_mc: wrap('platform_mc',
        'Gépi kódú platformjáték gravitációval, csillagokkal; opciók: instructions, collectibles, enemies, goal, background, animatedSprites, loadingScreen, settings',
        buildPlatformMc),
      galaga_mc: wrap('galaga_mc',
        'Gépi kódú Galaga-stílusú űrhajós lövöldözős; opciók: twoPlayer, bonusLevel, coins, shop, wavePattern (sine/zigzag/dive), background, bigSprites, loadingScreen, settings',
        buildGalagaMc),
      pacman_mc: wrap('pacman_mc',
        'Gépi kódú pontgyűjtés labirintusban, szellemekkel',
        buildPacmanMc),
      fps_mc: wrap('fps_mc',
        'Gépi kódú első személyű labirintus sugárvetéssel; opciók: wallVariety, aliens, handWeapon, weaponSwitch, pickups, goal, splitScreen (versus/coop), background, loadingScreen, settings',
        buildFpsMc),
      thirdperson_mc: wrap('thirdperson_mc',
        'Gépi kódú hátulnézetes kaland perspektív úttal',
        buildThirdMc),
      openttd_mc: wrap('openttd_mc',
        'Gépi kódú vasútvonal-építő városokkal, vonatokkal',
        buildOpenttdMc),
      settlers_mc: wrap('settlers_mc',
        'Gépi kódú telepes-építő nyersanyag-termeléssel; opciók: resources (ház/katona), modern (energia/út/jármű), goal',
        buildSettlersMc),
      kaland_mc: wrap('kaland_mc',
        'Gépi kódú grafikus kaland kulccsal, kincstárral',
        buildKalandMc),
      autos_mc: wrap('autos_mc',
        'Gépi kódú autós szimulátor görgő úttal; opció: splitScreen (versus/coop, két játékos)',
        buildAutosMc),
      sokoban_mc: wrap('sokoban_mc',
        'Gépi kódú doboztolás 3 pályával, lépéslimittel',
        buildSokobanMc),
      snake_mc: wrap('snake_mc',
        'Gépi kódú kígyó növekvő testtel',
        buildSnakeMc),
      donkey_mc: wrap('donkey_mc',
        'Gépi kódú hordós ugrálós létrákkal',
        buildDonkeyMc),
      breakout_mc: wrap('breakout_mc',
        'Gépi kódú falbontó ütővel, téglasorokkal',
        buildBreakoutMc),
      dungeon_mc: wrap('dungeon_mc',
        'Gépi kódú kazamata kincsekkel, szörnyekkel',
        buildDungeonMc),
      rpg_mc: wrap('rpg_mc',
        'Gépi kódú felülnézetes RPG XP-vel, arannyal',
        buildRpgMc),
      vonatos_mc: wrap('vonatos_mc',
        'Gépi kódú vonat szimulátor állomásokkal; opció: splitScreen (versus/coop, két játékos)',
        buildVonatosMc),
      repulos_mc: wrap('repulos_mc',
        'Gépi kódú repülős szimulátor leszállással',
        buildRepulosMc),
      naptar_mc: wrap('naptar_mc',
        'Gépi kódú naptár program 2000-2035, napválasztással',
        buildNaptarMc),
      szovegszerkeszto_mc: wrap('szovegszerkeszto_mc',
        'Gépi kódú szövegszerkesztő 32x20, karakterszámlálóval',
        buildSzovegMc),
      szamologep_mc: wrap('szamologep_mc',
        'Gépi kódú számológép + - * /, előjeles eredménnyel',
        buildSzamoloMc)
    }
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = createMc;
}

/* RETROHUB integráció: böngészőben regisztrálás a RHZXSPEC-be */
if (typeof window !== 'undefined') {
  window.RHZXSPECMC = createMc;
  if (window.RHZXSPEC && window.RHZXSPEC.registerTemplates) {
    window.RHZXSPEC.registerTemplates(createMc({
      asmToTap: window.RHZXSPEC.asmToTap
    }).templates);
  }
}
