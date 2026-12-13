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
(function () {
  'use strict';

  var basicToP = null;
  if (typeof require === 'function') {
    try { basicToP = require('./zx81gen.js').basicToP; } catch (e) { /* böngészős beágyazás */ }
  }
  if (!basicToP && typeof window !== 'undefined' && window.RHZX81) {
    basicToP = window.RHZX81.basicToP;
  }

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
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.RHVazakKaland = api;
})();
