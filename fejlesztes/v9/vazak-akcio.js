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

var basicToP = require('./zx81gen.js').basicToP;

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

module.exports = {
  pacman: pacman,
  galaga: galaga,
  donkey: donkey
};
