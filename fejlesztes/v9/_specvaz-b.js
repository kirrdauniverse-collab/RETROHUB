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
   Registry sorok (a TEMPLATES objektumba illesztendők):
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

   SYS leírás sorok (a SYS tömbbe illesztendők):
   - "snake": Snake game, QAOP steering, eat stars and grow, walls and own body are deadly. Params: title, target (3-40 stars), startLen (3-10), difficulty, speed, food/paper/ink/accent/border (0-7).
   - "breakout": Breakout brick breaker, O/P paddle, bouncing ball, lives. Params: title, rows (2-6 brick rows), lives (1-9), width (4-10 paddle), difficulty, speed, colours.
   - "tetris": Falling tetrominoes, O/P move, Q rotate, A/space drop, clear lines. Params: title, lines (1-30 target), difficulty, speed, colours.
   - "pacman": Dot-eating maze, QAOP, chasing ghosts, power stars let you eat ghosts, lives. Params: title, ghosts (1-4), lives (1-9), difficulty, speed, colours.
   - "frogger": Frog crossing: ride logs on the river, dodge cars on the road, fill home slots. Params: title, lives (1-9), homes (2-4), time (30-300), difficulty, speed, colours.
   - "urlovo": Vertical space shooter, O/P move, SPACE fire, descending aliens drop bombs, starfield. Params: title, kills (4-60), lives (1-9), difficulty, speed, colours.
   - "tank": Tank battle in a walled arena, QAOP move, SPACE fire in facing direction, enemy tanks shoot back. Params: title, tanks (1-4), enemyHp (1-5), hp (3-30), difficulty, speed, colours.
   - "tengeralattjaro": Submarine: QAOP depth/position, SPACE torpedo up at surface ships, mines, depth charges, oxygen refills near surface. Params: title, ships (1-10), oxygen (40-400), difficulty, speed, colours.
   - "vonatos": Train simulator: Q throttle, A brake, stop precisely at each station before time runs out. Params: title, stations (2-8), distance (120-900 per leg), time (80-600), difficulty, speed, colours.
   - "repuloharc": Horizontal air combat: QAOP fly, SPACE fire right, enemy planes shoot back, HP. Params: title, kills (3-40), hp (3-30), difficulty, speed, colours.
   - "dungeon": Dungeon crawl: QAOP move, SPACE attack adjacent monsters, collect treasures, traps and potions, exit flag. Params: title, treasures (2-10), monsters (1-4), hp (5-40), difficulty, speed, colours.
   - "sokoban": Sokoban box pushing, QAOP, U restart, 3 levels, move limit. Params: title, level (1-3), moves (60-600), difficulty, colours.
   - "aknakereso": Minesweeper: QAOP cursor, SPACE reveal (first click safe, flood fill), M flag. Params: title, width (6-16), height (6-13), mines, difficulty, colours.
   - "memory": Memory pairs card game: QAOP cursor, SPACE flip, attempt limit. Params: title, pairs (6/8/10/12), moves, difficulty, colours.
   - "negyes": Connect Four vs computer (win/block AI), O/P choose column, SPACE drop. Params: title, first (1 player / 2 computer), difficulty, colours.
   - "reversi": Reversi vs computer with corner strategy, QAOP cursor, SPACE place and flip discs. Params: title, difficulty, colours.
   - "dama": Checkers vs computer: QAOP cursor, SPACE select/move, captures and kings. Params: title, rows (2-3 piece rows), difficulty, colours.
   - "golf": Golf: Q/A angle, O/P power, SPACE hit, wind, sand, multiple holes vs par. Params: title, holes (1-9), par (2-6), wind (0-5), difficulty, speed, colours.
   - "tenisz": Tennis/pong vs computer paddle, Q/A move, first to target points, ball speeds up. Params: title, points (3-21), paddle (3-8 height), difficulty, speed, colours.
   - "boksz": Boxing vs opponent: O/P move, SPACE punch, A low punch, Q block, HP/stamina/timer, telegraphed enemy punches. Params: title, hp (10-80), enemyHp (10-90), time (30-300), difficulty, speed, colours.
   ================================================================ */
