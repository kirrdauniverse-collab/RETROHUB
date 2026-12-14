/* ================================================================
   RETROHUB — ZX Spectrum gépi kódú (Z80) játékvázak
   A zxspecgen.js 60 BASIC vázának gépi kódú párjai: ugyanazok a
   műfajok színes attribútum-grafikával és beeper hanggal, de
   BASIC helyett valódi Z80 assemblyből fordítva.

   Használat:
     var mc = require('./mc-zxspec.js')({ asmToTap: RHZXSPEC.asmToTap });
     var r = mc.templates.labirintus_mc.build({ title: '...', time: 60 });
   A build(p) paraméterezett assembly forrást készít, és azt adja
   át a deps.asmToTap(src) függvénynek (ORG 32768, BASIC betöltő:
   CLEAR / LOAD "" CODE / RANDOMIZE USR — azt az asmToTap teszi rá).

   Közös motor minden vázban:
   - 8x8 csempék (bitmap 16384, attribútum 22528), ROM betűkészlet
     (15616) szöveghez, számkiírás 8 és 16 bites értékre
   - billentyűzetmátrix olvasása (QAOP + kurzor 5-8, SPACE, R,
     1/2/3, T, B, F, G, S, M, ENTER), élérzékeléssel (E1/E2)
   - beeper OUT (254) bit4, keretszín megőrzésével
   - HALT-alapú 50 Hz-es időzítés, visszaszámláló, HUD
     (PONT/ELET/IDO), címképernyő, győzelem/vereség képernyő,
     R = újraindítás
   - térkép-puffer a 45056-os címen (nem része a .tap-nak)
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
  ['loco', 2, null, ['....###.','....#.#.','.#######','########','#.#..#.#','########','.##..##.','##....##']]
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
/* mozgás-ütemező: PACE számláló, div képkockánként engedi tovább */
function paceGate(div, loopLabel) {
  return 'LD A,(PACE)\nINC A\nLD (PACE),A\nCP ' + div + '\nJP C,' + loopLabel +
    '\nLD A,0\nLD (PACE),A\n';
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
    /* címképernyő: TITLESTR, HELP1..3 */
    'TITLE: LD A,' + p.border, 'CALL SETBORDER',
    'LD A,' + paperAttr, 'CALL INITSCR',
    prS('TITLESTR', 2, 1, titleAttr).trim(),
    prS('HELP1', 6, 2, inkAttr).trim(),
    prS('HELP2', 8, 2, inkAttr).trim(),
    prS('HELP3', 10, 2, inkAttr).trim(),
    prS('PRESSSTR', 19, 2, titleAttr).trim(),
    beepS(60, 30).trim(), beepS(45, 30).trim(), beepS(30, 60).trim(),
    'CALL WAITRELEASE', 'CALL WAITKEY', 'CALL WAITRELEASE',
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
    'TICK: LD A,(FRAME)', 'INC A', 'LD (FRAME),A', 'CP 50', 'RET C',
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
    'TMPID DB 0', 'MGID DB 0', 'ENDRES DB 0'
  ].join('\n') + '\n';
}

function makeSrc(p, o, gameAsm, gameData) {
  return 'ORG 32768\nBUF EQU 45056\nJP START\n' +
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
/* csillag felvétele PX,PY pozícióban */
function starCheckAsm(points) {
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
    addScore(points).trim(), beepS(28, 30).trim(), 'CALL HUD', 'RET',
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
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', lives) + setV('TIME', time) +
    setV('FRAME', 0) + setV('PACE', 0) + setV('JT', 0) +
    'LD HL,BUF\nLD DE,BUF+1\nLD BC,63\nLD A,0\nLD (HL),A\nLDIR\n' +
    'PLRESPAWN: ' + setV('PX', 1) + setV('PY', 20) + setV('JT', 0) +
    'LD A,' + attr(p.paper, p.paper) + '\nCALL INITSCR\n' +
    'CALL PLDRAW\nCALL STDRAW\n' +
    cellImm(TILE.flag, fy, fx) +
    cellXYoff(TILE.hero, 'PY', 'PX', 0) +
    'CALL HUD\n' + prS('PLHELP', 22, 2, inkAttr) +
    'PLLOOP: HALT\nCALL TICK\nCALL SCAN\n' + paceGate(div, 'PLLOOP') +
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
    'PLOK: CALL STCHECK\n' +
    'LD A,(PX)\nCP ' + fx + '\nJP NZ,PLDRAW2\n' +
    'LD A,(PY)\nCP ' + fy + '\nJP Z,WIN\n' +
    'PLDRAW2: LD A,(OPY)\nLD B,A\nLD A,(OPX)\nLD C,A\nLD A,' +
    TILE.blank + '\nCALL CELL\nCALL STDRAW\n' +
    cellImm(TILE.flag, fy, fx) +
    cellXYoff(TILE.hero, 'PY', 'PX', 0) +
    'JP PLLOOP\n' +
    platDrawAsm(TILE.platform) + starDrawAsm(TILE.star) +
    groundCheckAsm() + starCheckAsm(10);
  var data = 'PLATDATA: DB ' +
    layout.map(function (s) { return s.join(','); }).join(',') + ',255\n' +
    'STARDATA: DB ' +
    stars.map(function (s) { return s.join(','); }).join(',') + ',255\n' +
    'PLHELP: DB "O/P MOZGAS, Q UGRAS, ZASZLO!",0\n' + PLATVARS;
  return makeSrc(p, {
    title: p.title,
    help: ['O/P = MOZGAS, Q = UGRAS', 'GYUJTS CSILLAGOT, ERD EL',
      'A ZASZLOT A TETEJEN! IDO: ' + time],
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
function buildGalagaMc(p0) {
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
function buildFpsMc(p0) {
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
function buildAutosMc(p0) {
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
function buildVonatosMc(p0) {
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
  /* rács: csempe-azonosítók a BUF-ban; munkások BUF+256/+272 */
  var game = startHead() +
    setV('SCORE', 0) + setV('LIVES', 1) + setV('TIME', 0) +
    setV('PACE', 0) + setV('WOOD', wood) + setV('STONE', 10) +
    setV('FOOD', 16 - p.difficulty * 2) + setV('NB', 0) +
    setV('POPN', 4) + setV('MORALE', 4 - Math.floor(p.difficulty / 2)) +
    setV('ROUND', 1) + setV('CX', 9) + setV('CY', 5) +
    setV('OCX', 9) + setV('OCY', 5) + setV('WTICK', 0) +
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
    prS('SEHELP', 16, 1, inkAttr) +
    'SELOOP: HALT\nCALL SCAN\n' +
    /* munkások vándorlása */
    incV('WTICK') + 'LD A,(WTICK)\nCP 40\nJP C,SEKEYS\n' +
    setV('WTICK', 0) + 'CALL SEWMOVE\n' +
    'SEKEYS: ' + keyBit('E2', 1, 'SEBUILD1') +
    keyBit('E2', 2, 'SEBUILD2') + keyBit('E2', 4, 'SEBUILD3') +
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
    setV('CS', 3) + 'JP SEBUILD\n' +
    'SEBUILD2: ' + setV('BTYPE', TILE.mine) + setV('CW', 5) +
    setV('CS', 3) + 'JP SEBUILD\n' +
    'SEBUILD3: ' + setV('BTYPE', TILE.farm) + setV('CW', 4) +
    setV('CS', 0) +
    'SEBUILD: LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nCALL MAPGET\n' +
    'CP ' + TILE.grass + '\nJP Z,SEBCOST\n' +
    'LD HL,SEMSG2\nLD (MSGP),HL\n' + beepS(140, 30) +
    'CALL SEHUD\nJP SELOOP\n' +
    'SEBCOST: LD A,(CW)\nLD B,A\nLD A,(WOOD)\nCP B\nJP C,SEBFAIL\n' +
    'LD A,(CS)\nLD B,A\nLD A,(STONE)\nCP B\nJP C,SEBFAIL\n' +
    'LD A,(CW)\nLD B,A\nLD A,(WOOD)\nSUB B\nLD (WOOD),A\n' +
    'LD A,(CS)\nLD B,A\nLD A,(STONE)\nSUB B\nLD (STONE),A\n' +
    'LD A,(CY)\nLD B,A\nLD A,(CX)\nLD C,A\nLD A,(BTYPE)\nCALL MAPSET\n' +
    incV('NB') +
    'LD A,(NB)\nADD A,A\nADD A,4\nLD (POPN),A\n' +
    'LD HL,SEMSG3\nLD (MSGP),HL\n' +
    beepS(50, 25) + beepS(35, 35) +
    'CALL SECURSOR\nCALL SEHUD\n' +
    'LD A,(NB)\nCP ' + goal + '\nJP Z,WIN\nJP SELOOP\n' +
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
    'CALL ADDRES\n' +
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
    'LD A,(ROUND)\nCP ' + (rounds + 1) + '\nJP Z,LOSE\nJP SELOOP\n' +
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
    'CALL SEWORKERS\nCALL SECURSOR\nRET\n' +
    'SEHUD: ' + prS('SEFASTR', 0, 0, titleAttr) +
    prNum('WOOD', 0, 3, titleAttr) +
    prS('SEKOSTR', 0, 8, titleAttr) + prNum('STONE', 0, 11, titleAttr) +
    prS('SEETELSTR', 0, 15, titleAttr) + prNum('FOOD', 0, 20, titleAttr) +
    prS('SELAKOSTR', 0, 24, titleAttr) + prNum('POPN', 0, 28, titleAttr) +
    prS('SEEPULETSTR', 1, 0, titleAttr) + prNum('NB', 1, 7, titleAttr) +
    prS('SEKORSTR', 1, 12, titleAttr) + prNum('ROUND', 1, 16, titleAttr) +
    prS('SEKEDVSTR', 1, 21, titleAttr) + prNum('MORALE', 1, 26, titleAttr) +
    'LD HL,(MSGP)\nLD B,18\nLD C,1\nLD D,' + titleAttr +
    '\nCALL PRINT\nRET\n';
  var data = 'SEFASTR: DB "FA:",0\nSEKOSTR: DB "KO:",0\n' +
    'SEETELSTR: DB "ETEL:",0\nSELAKOSTR: DB "LAKO",0\n' +
    'SEEPULETSTR: DB "EPULET:",0\nSEKORSTR: DB "KOR:",0\n' +
    'SEKEDVSTR: DB "KEDV:",0\n' +
    'SELEG1: DB "1 FAVAGO",0\nSELEG2: DB "2 BANYA",0\n' +
    'SELEG3: DB "3 FARM",0\nSELEG4: DB "CEL:' + goal + '",0\n' +
    'SEHELP: DB "QAOP KURZOR, 1/2/3 EPIT, SPACE",0\n' +
    'SEMSG1: DB "EPITS EPULETEKET!     ",0\n' +
    'SEMSG2: DB "NEM EPITHETSZ IDE!    ",0\n' +
    'SEMSG3: DB "EPULET KESZ!          ",0\n' +
    'SEMSG4: DB "NINCS ELEG NYERSANYAG!",0\n' +
    'SEMSG5: DB "EHEZES! KEDV CSOKKEN  ",0\n' +
    'SEMSG6: DB "UJ KOR: TERMELES KESZ ",0\n' +
    'CX DB 9\nCY DB 5\nOCX DB 9\nOCY DB 5\nWOOD DB 0\nSTONE DB 0\n' +
    'FOOD DB 0\nPOPN DB 4\nMORALE DB 3\nNB DB 0\nROUND DB 1\n' +
    'BTYPE DB 0\nCW DB 0\nCS DB 0\nNF DB 0\nNK DB 0\nNE DB 0\n' +
    'WTICK DB 0\nIDX DB 0\nMSGP DW 0\n';
  return makeSrc(p, {
    title: p.title,
    help: ['QAOP = KURZOR, 1/2/3 = EPIT', '1 FAVAGO 2 BANYA 3 FARM',
      'SPACE = UJ KOR. CEL: ' + goal + ' EPULET'],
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
      labirintus_mc: wrap('labirintus_mc',
        'Gépi kódú labirintus szellemmel, visszaszámlálóval',
        buildLabirintusMc),
      platform_mc: wrap('platform_mc',
        'Gépi kódú platformjáték gravitációval, csillagokkal',
        buildPlatformMc),
      galaga_mc: wrap('galaga_mc',
        'Gépi kódú Galaga-stílusú űrhajós lövöldözős',
        buildGalagaMc),
      pacman_mc: wrap('pacman_mc',
        'Gépi kódú pontgyűjtés labirintusban, szellemekkel',
        buildPacmanMc),
      fps_mc: wrap('fps_mc',
        'Gépi kódú első személyű labirintus sugárvetéssel',
        buildFpsMc),
      thirdperson_mc: wrap('thirdperson_mc',
        'Gépi kódú hátulnézetes kaland perspektív úttal',
        buildThirdMc),
      openttd_mc: wrap('openttd_mc',
        'Gépi kódú vasútvonal-építő városokkal, vonatokkal',
        buildOpenttdMc),
      settlers_mc: wrap('settlers_mc',
        'Gépi kódú telepes-építő nyersanyag-termeléssel',
        buildSettlersMc),
      kaland_mc: wrap('kaland_mc',
        'Gépi kódú grafikus kaland kulccsal, kincstárral',
        buildKalandMc),
      autos_mc: wrap('autos_mc',
        'Gépi kódú autós szimulátor görgő úttal',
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
        'Gépi kódú vonat szimulátor állomásokkal',
        buildVonatosMc),
      repulos_mc: wrap('repulos_mc',
        'Gépi kódú repülős szimulátor leszállással',
        buildRepulosMc)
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
