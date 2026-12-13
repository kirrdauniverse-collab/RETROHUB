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

var basicToP = require('./zx81gen.js').basicToP;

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

module.exports = { autos: autos, vonatos: vonatos, repulos: repulos };
