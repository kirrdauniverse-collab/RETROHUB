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
    P.add('LET nd=b(idx)');
    P.add('IF nd>0 THEN IF t(nd)=0 THEN LET m$="EHHEZ KELL: "+i$(nd): BEEP .25,2: GO SUB {scene}: GO TO {wait}');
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
     Registry sorok (a TEMPLATES objektumba illesztendő):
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

     SYS leírás sorok (a SYS tömbbe illesztendő):
    '- "fps": first-person maze with column raycasting, O/P turn, Q/A forward/back, stars, exit, countdown. Params: title, time (30-300), difficulty, speed, wall/sky/ground/paper/ink/accent/border (0-7).',
    '- "thirdperson": behind-view adventure, hero at bottom centre, perspective steps, O/P strafe, Q jump, stars, monsters, flag goal. Params: title, distance (30-200), lives (1-5), difficulty, speed, sky/ground, colours.',
    '- "openttd": transport tycoon, 6 towns on a rail loop, trains earn fares, towns grow, B buys a train. Params: title, goal, money, cost, months, speed, colours.',
    '- "settlers": settler builder, QAOP cursor, 1/2/3 build woodcutter/mine/farm, workers wander, wood/stone/food per round (SPACE). Params: title, goal (buildings), rounds, wood, difficulty, colours.',
    '- "rpg": top-down RPG, QAOP move, SPACE attack, monsters chase, HP/XP/level, potions, treasure. Params: title, monsters, hp, difficulty, wall, colours.',
    '- "strategia": turn-based tactics, cursor select/move/attack units, E end turn, enemy AI moves and attacks. Params: title, units (3-6), enemyHp, difficulty, colours.',
    '- "varosepito": city builder grid, 1 house 2 road 3 park X demolish, population, tax income per month (SPACE). Params: title, goal (population), money, months, tax, colours.',
    '- "kereskedo": trader sim, 5 cities, 4 goods with changing prices, buy/sell (O/P, B/N x10), travel 1-5, wealth goal. Params: title, goal, money, days, capacity, travel, colours.',
    '- "foci": penalty shootout, QAOP aim, SPACE shoot, moving/diving keeper, goals counter. Params: title, shots, need, difficulty, speed, colours.',
    '- "verseny": top-down circuit race, Q/A throttle/brake, O/P lane, rival car, oil spots, laps and timer. Params: title, laps (1-9), difficulty, speed, colours.',
    '- "puzzle": sliding number puzzle, QAOP cursor, SPACE slide, move counter and limit. Params: title, size (3-4), moves, difficulty, colours.',
    '- "sakk": chess-like board game, cursor select/move with piece rules, capture the enemy king, simple enemy AI. Params: title, difficulty, colours.',
    '- "kartya": blackjack (21), Q/A bet, SPACE deal/hit, S stand, dealer draws to 17, money goal. Params: title, money, goal, bet, colours.',
    '- "szoveges": graphic text adventure, 7 locations, choices 1-3, items (key/lamp/sword), step limit. Params: title, steps, treasure, difficulty, colours.',
     ================================================================ */
