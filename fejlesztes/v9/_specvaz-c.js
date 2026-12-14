  /* ================================================================
     _specvaz-c.js — 20 tovabbi Spectrum BASIC jatekvas (fragmentum)
     A zxspecgen.js modul scope-jaba kerul a SYS ele; a Prog, header,
     params, finish, endScreen, udgData, clampInt, col, cleanText
     segegeket es az UDG neveket (hero,ghost,star,ship,alien,car,
     plane,flag) a modul adja, itt nem definialjuk ujra oket.
     BASIC csapdak betartva: PRINT AT sor 0-21; tomb- es FOR-valtozo
     egybetus; sztringvaltozo egybetus + $; nincs MOD; INKEY$ kisbetu;
     DATA sorok a program vegen, udgData() utan; endScreen utan
     udgData; cimkek sablononkent egyedi elotaggal.
     ================================================================ */

  /* ---------------- kozos gazdasagi szimulator motor ----------------
     cfg: tema, eroforras- es egysegnevek, arak, koltsegek, esemenyek.
     Mechanika: 1 = keszletvasarlas, 2 = bovitese (egyseg +1, max 12),
     3 = minosegfejlesztes (max 9, termelest noveli, neha romlik),
     0/SPACE = kovetkezo kor: termeles = min(keszlet, egyseg*rate
     + minoseg), bevetel veletlen kereslettel, kiadas ber + rezsi,
     veletlen jo/rossz esemeny. Gyozelem: penz >= goal a hatarido
     elott; vereseg: penz < 0 vagy lejar a hatarido.
     Parameterek minden gazdasagi sablonnal: title, difficulty,
     speed, border/paper/ink/accent, goal, days (vagy turns),
     price, wage, rent, rate. */
  function ecoBuild(p0, cfg) {
    var p = params(p0, cfg.defTitle);
    if (p.raw.paper == null) p.paper = cfg.paper;
    if (p.raw.ink == null) p.ink = cfg.ink;
    if (p.raw.accent == null) p.accent = cfg.accent;
    if (p.raw.border == null) p.border = cfg.border;
    var goal = clampInt(p.raw.goal, cfg.goal, 50, 9999);
    var days = clampInt(p.raw.days != null ? p.raw.days : p.raw.turns,
      cfg.days, 5, 60);
    var price = clampInt(p.raw.price, cfg.price, 1, 999);
    var wage = clampInt(p.raw.wage, cfg.wage, 0, 999);
    var rent = clampInt(p.raw.rent, cfg.rent, 0, 999);
    var rate = clampInt(p.raw.rate, cfg.rate, 1, 99);
    var mn0 = Math.max(20, cfg.money - (p.difficulty - 1) * cfg.diffStep);
    var x = cfg.pfx;
    var P = new Prog();
    var codes = header(P, p, cfg.udgs, [
      cfg.help1, cfg.help2,
      'CEL: ' + goal + ' PENZ ' + days + ' ' + cfg.unit + ' ALATT',
      '1/2/3 = AKCIO, 0 = KOVETKEZO ' + cfg.unit
    ]);
    P.add('LET mn=' + mn0 + ': LET rs=' + cfg.stock + ': LET wk=' +
      cfg.workers + ': LET ql=0: LET dy=1');
    P.add('LET m$="' + cfg.startMsg + '"');
    P.label(x + 'drw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "' + p.title + '"');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper + '; "' +
      cfg.unit + ':";dy;"/' + days + ' PENZ:";mn;"   "');
    P.add('PRINT AT 2,0; INK ' + p.ink + '; PAPER ' + p.paper + '; "' +
      cfg.res + ':";rs;" ' + cfg.wlab + ':";wk;" MINOSEG:";ql;"  "');
    P.add('PRINT AT 4,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "' + cfg.scene + '"');
    P.add('FOR i=1 TO 12');
    P.add('PRINT AT 6,1+i*2; INK ' + p.ink + '; PAPER ' + p.paper + '; "."');
    P.add('IF i<=wk THEN PRINT AT 6,1+i*2; INK ' + cfg.iconInk +
      '; PAPER ' + p.paper + '; CHR$ ' + codes[cfg.udgs[0]]);
    P.add('NEXT i');
    P.add('PRINT AT 7,0; PAPER ' + cfg.ground +
      '; "                                "');
    P.add('PRINT AT 9,2; INK ' + p.ink + '; PAPER ' + p.paper + '; "' +
      cfg.res + ' KESZLET:"');
    P.add('LET bw=INT(rs/' + cfg.barScale + '): IF bw>20 THEN LET bw=20');
    P.add('FOR i=1 TO 20');
    P.add('PRINT AT 10,4+i; INK ' + p.ink + '; PAPER ' + p.paper + '; "-"');
    P.add('IF i<=bw THEN PRINT AT 10,4+i; INK ' + p.accent +
      '; PAPER ' + p.paper + '; "#"');
    P.add('NEXT i');
    P.add('PRINT AT 12,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "1 ' + cfg.act1 + ' (' + cfg.cost1 + ')"');
    P.add('PRINT AT 13,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "2 ' + cfg.act2 + ' (' + cfg.cost2 + ')"');
    P.add('PRINT AT 14,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "3 ' + cfg.act3 + ' (' + cfg.cost3 + ')"');
    P.add('PRINT AT 16,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "0 KOVETKEZO ' + cfg.unit + ' (BEVETEL)"');
    P.add('PRINT AT 18,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('PRINT AT 20,1; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "CEL:";' + goal + ';" AR:";' + price + ';" BER:";' + wage +
      ';" REZSI:";' + rent);
    P.label(x + 'wait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {' + x + 'wait}');
    P.add('IF k$="1" THEN GO TO {' + x + 'buy}');
    P.add('IF k$="2" THEN GO TO {' + x + 'exp}');
    P.add('IF k$="3" THEN GO TO {' + x + 'upg}');
    P.add('IF k$="0" OR k$=" " THEN GO TO {' + x + 'turn}');
    P.add('GO TO {' + x + 'wait}');
    P.label(x + 'buy');
    P.add('IF mn<' + cfg.cost1 + ' THEN LET m$="NINCS ELEG PENZ!": ' +
      'BEEP .25,0: GO TO {' + x + 'drw}');
    P.add('LET mn=mn-' + cfg.cost1 + ': LET rs=rs+' + cfg.gain1 +
      ': LET m$="' + cfg.msg1 + '": BEEP .08,19: GO TO {' + x + 'drw}');
    P.label(x + 'exp');
    P.add('IF wk>=12 THEN LET m$="MAXIMUM ELERVE!": BEEP .25,0: ' +
      'GO TO {' + x + 'drw}');
    P.add('IF mn<' + cfg.cost2 + ' THEN LET m$="NINCS ELEG PENZ!": ' +
      'BEEP .25,0: GO TO {' + x + 'drw}');
    P.add('LET mn=mn-' + cfg.cost2 + ': LET wk=wk+1: LET m$="' + cfg.msg2 +
      '": BEEP .1,16: BEEP .15,24: GO TO {' + x + 'drw}');
    P.label(x + 'upg');
    P.add('IF ql>=9 THEN LET m$="MAXIMALIS MINOSEG!": BEEP .25,0: ' +
      'GO TO {' + x + 'drw}');
    P.add('IF mn<' + cfg.cost3 + ' THEN LET m$="NINCS ELEG PENZ!": ' +
      'BEEP .25,0: GO TO {' + x + 'drw}');
    P.add('LET mn=mn-' + cfg.cost3 + ': LET ql=ql+1: LET rs=rs+' +
      cfg.gain3 + ': LET m$="' + cfg.msg3 +
      '": BEEP .1,21: GO TO {' + x + 'drw}');
    P.label(x + 'turn');
    P.add('LET prd=wk*' + rate + '+ql: IF prd>rs THEN LET prd=rs');
    P.add('LET dm=70+INT(RND*61)');
    P.add('LET inc=INT(prd*' + price + '*dm/100)');
    P.add('LET ex=wk*' + wage + '+' + rent);
    P.add('LET mn=mn+inc-ex: LET rs=rs-prd: LET dy=dy+1');
    P.add('LET m$="BEVETEL "+STR$ inc+" KIADAS "+STR$ ex');
    P.add('LET ev=INT(RND*10)');
    P.add('IF ev=0 THEN LET mn=mn+' + cfg.bonus + ': LET m$="' + cfg.good + '"');
    P.add('IF ev=1 THEN LET mn=mn-' + cfg.fine + ': LET m$="' + cfg.bad + '"');
    P.add('IF ql>0 AND RND<.3 THEN LET ql=ql-1');
    P.add('BEEP .08,12: BEEP .08,16: BEEP .15,19');
    P.add('PAUSE ' + (14 - p.speed));
    P.add('PRINT AT 21,1; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PENZ:";mn;" / ' + goal + '   "');
    P.add('IF mn>=' + goal + ' THEN GO TO {win}');
    P.add('IF mn<0 THEN GO TO {lose}');
    P.add('IF dy>' + days + ' THEN GO TO {lose}');
    P.add('GO TO {' + x + 'drw}');
    endScreen(P, cfg.win, cfg.lose);
    udgData(P, cfg.udgs);
    return [p, P];
  }

  /* ---------------- 7. farm szimulator ---------------- */
  function tplFarm(p0) {
    var r = ecoBuild(p0, {
      pfx: 'fa', defTitle: 'FARM SZIMULATOR', unit: 'NAP',
      res: 'VETOMAG', wlab: 'MUNKAS', scene: 'BUZAMEZO ES PAJTA',
      udgs: ['star', 'hero'], paper: 5, ink: 0, accent: 2, border: 4,
      ground: 4, iconInk: 6, money: 300, diffStep: 40, goal: 900,
      days: 20, price: 6, wage: 8, rent: 10, rate: 6, stock: 20,
      workers: 2, cost1: 60, gain1: 25, cost2: 120, cost3: 50, gain3: 5,
      barScale: 3, bonus: 80, fine: 60,
      act1: 'VETOMAG VASARLAS', act2: 'MUNKAS FELVETEL', act3: 'ONTOZES',
      msg1: 'VETOMAG A RAKTARBA KERULT', msg2: 'UJ MUNKAS ALLT MUNKABA',
      msg3: 'ONTOZES KESZ, SZEBB A TERMES',
      good: 'JO IDO! EXTRA TERMES +80', bad: 'JEGVERES! KAR -60',
      startMsg: 'VESSEL, ARASS, GAZDAGODJ!',
      help1: 'VESSEL ES ARASS A FARMON!', help2: 'VETOMAG, MUNKAS, ONTOZES',
      win: 'GAZDAG FARMER LETTEL!', lose: 'CSODBE MENT A FARM'
    });
    return finish('farm', r[0], r[1]);
  }

  /* ---------------- 8. gyar termeles ---------------- */
  function tplGyar(p0) {
    var r = ecoBuild(p0, {
      pfx: 'gy', defTitle: 'GYAR IGAZGATO', unit: 'NAP',
      res: 'ALAPANYAG', wlab: 'GEP', scene: 'GEPSOR ES KEMENYEK',
      udgs: ['car', 'star'], paper: 0, ink: 7, accent: 2, border: 1,
      ground: 1, iconInk: 7, money: 500, diffStep: 60, goal: 1800,
      days: 20, price: 9, wage: 15, rent: 40, rate: 8, stock: 30,
      workers: 3, cost1: 120, gain1: 35, cost2: 250, cost3: 90, gain3: 0,
      barScale: 4, bonus: 150, fine: 120,
      act1: 'ALAPANYAG RENDELES', act2: 'UJ GEP VASARLAS',
      act3: 'KARBANTARTAS',
      msg1: 'ALAPANYAG MEGERKEZETT', msg2: 'UJ GEP BEALLITVA',
      msg3: 'GEPEK KARBANTARTVA',
      good: 'NAGY RENDELES! +150', bad: 'GEPHIBA! JAVITAS -120',
      startMsg: 'INDULJON A TERMELES!',
      help1: 'VEZESD A GYARAT NYERESEGRE!', help2: 'ALAPANYAG, GEP, KARBANTARTAS',
      win: 'SIKERES GYARIGAZGATO!', lose: 'A GYAR CSODBE MENT'
    });
    return finish('gyar', r[0], r[1]);
  }

  /* ---------------- 9. kikoto, hajok, rakomany ---------------- */
  function tplKikoto(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ki', defTitle: 'KIKOTO MESTER', unit: 'NAP',
      res: 'RAKOMANY', wlab: 'DARU', scene: 'HAJOK A KIKOTOBEN',
      udgs: ['ship', 'flag'], paper: 1, ink: 7, accent: 5, border: 1,
      ground: 5, iconInk: 7, money: 600, diffStep: 70, goal: 1600,
      days: 18, price: 14, wage: 20, rent: 50, rate: 7, stock: 25,
      workers: 3, cost1: 150, gain1: 30, cost2: 300, cost3: 100, gain3: 0,
      barScale: 4, bonus: 180, fine: 140,
      act1: 'RAKOMANY FOGADAS', act2: 'UJ DARU EPITES',
      act3: 'REKLAMKAMPANY',
      msg1: 'UJ RAKOMANY A PARTON', msg2: 'UJ DARU MUKODIK',
      msg3: 'TOBB HAJO ERKEZIK MAJD',
      good: 'ORIASHAJO ERKEZETT! +180', bad: 'VIHAR A KIKOTOBEN! -140',
      startMsg: 'RAKODJ, SZALLITS, KERESS!',
      help1: 'IRANYITSD A KIKOTOT!', help2: 'RAKOMANY, DARU, REKLAM',
      win: 'A KIKOTO VIRAGZIK!', lose: 'A KIKOTO ELNEPTELENEDETT'
    });
    return finish('kikoto', r[0], r[1]);
  }

  /* ---------------- 10. legitarsasag, jaratok ---------------- */
  function tplLegitarsasag(p0) {
    var r = ecoBuild(p0, {
      pfx: 'le', defTitle: 'LEGITARSASAG', unit: 'NAP',
      res: 'UZEMANYAG', wlab: 'JARAT', scene: 'REPULOGEPEK A PALYAN',
      udgs: ['plane', 'star'], paper: 5, ink: 0, accent: 1, border: 5,
      ground: 7, iconInk: 2, money: 800, diffStep: 90, goal: 2400,
      days: 18, price: 22, wage: 35, rent: 80, rate: 6, stock: 24,
      workers: 3, cost1: 180, gain1: 28, cost2: 400, cost3: 150, gain3: 0,
      barScale: 3, bonus: 250, fine: 200,
      act1: 'UZEMANYAG TANKOLAS', act2: 'UJ JARAT INDITAS',
      act3: 'REKLAMKAMPANY',
      msg1: 'UZEMANYAG BETANKOLVA', msg2: 'UJ JARAT INDUL',
      msg3: 'TOBB UTAS FOGLAL MAJD',
      good: 'TELT HAZ MINDEN JARATON! +250', bad: 'JARATTORLES! KAR -200',
      startMsg: 'REPULJ NYERESEGRE!',
      help1: 'VEZESD A LEGITARSASAGOT!', help2: 'UZEMANYAG, JARAT, REKLAM',
      win: 'LEGITARSASAGOD A CSUCSON!', lose: 'A CEGET FELSZAMOLTAK'
    });
    return finish('legitarsasag', r[0], r[1]);
  }

  /* ---------------- 11. hotel, vendegek ---------------- */
  function tplHotel(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ho', defTitle: 'HOTEL IGAZGATO', unit: 'NAP',
      res: 'KESZLET', wlab: 'SZOBA', scene: 'VENDEGEK A SZALLODABAN',
      udgs: ['hero', 'star'], paper: 6, ink: 0, accent: 2, border: 6,
      ground: 2, iconInk: 1, money: 500, diffStep: 60, goal: 1600,
      days: 20, price: 15, wage: 18, rent: 45, rate: 5, stock: 20,
      workers: 3, cost1: 90, gain1: 25, cost2: 220, cost3: 110, gain3: 0,
      barScale: 3, bonus: 160, fine: 110,
      act1: 'KESZLET BESZERZES', act2: 'UJ SZOBA NYITAS', act3: 'FELUJITAS',
      msg1: 'KESZLET FELTOLTVE', msg2: 'UJ SZOBA VARJA A VENDEGET',
      msg3: 'FELUJITOTT SZOBAK, SZEBB HOTEL',
      good: 'TURISTABUSZ ERKEZETT! +160', bad: 'CSOTORESES! KAR -110',
      startMsg: 'TOLTSD MEG A SZOBAKAT!',
      help1: 'VEZESD A SZALLODAT!', help2: 'KESZLET, SZOBA, FELUJITAS',
      win: 'OTCSILLAGOS HOTEL!', lose: 'A HOTEL BEZART'
    });
    return finish('hotel', r[0], r[1]);
  }

  /* ---------------- 12. etterem, rendelesek ---------------- */
  function tplEtterem(p0) {
    var r = ecoBuild(p0, {
      pfx: 'et', defTitle: 'ETTEREM FONOK', unit: 'NAP',
      res: 'ALAPANYAG', wlab: 'SZAKACS', scene: 'VENDEGEK AZ ASZTALOKNAL',
      udgs: ['hero', 'star'], paper: 2, ink: 7, accent: 6, border: 2,
      ground: 6, iconInk: 7, money: 350, diffStep: 45, goal: 1200,
      days: 20, price: 10, wage: 12, rent: 30, rate: 7, stock: 20,
      workers: 2, cost1: 70, gain1: 25, cost2: 180, cost3: 60, gain3: 5,
      barScale: 3, bonus: 120, fine: 90,
      act1: 'ALAPANYAG VASARLAS', act2: 'SZAKACS FELVETEL',
      act3: 'MENUFEJLESZTES',
      msg1: 'FRISS ALAPANYAG A KONYHAN', msg2: 'UJ SZAKACS A KONYHAN',
      msg3: 'UJ MENU, FINOMABB ETELEK',
      good: 'ETELKRITIKUS DICSIRET! +120', bad: 'ROMLOTT ALAPANYAG! -90',
      startMsg: 'FOZZ, SZOLGALJ FEL, KERESS!',
      help1: 'VEZESD AZ ETTERMET!', help2: 'ALAPANYAG, SZAKACS, MENU',
      win: 'MICHELIN-CSILLAGOS ETTEREM!', lose: 'AZ ETTEREM BEZART'
    });
    return finish('etterem', r[0], r[1]);
  }

  /* ---------------- 13. banya, asas, erc ---------------- */
  function tplBanya(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ba', defTitle: 'BANYA IGAZGATO', unit: 'NAP',
      res: 'TAMFA', wlab: 'BANYASZ', scene: 'BANYASZOK A TARNAKBAN',
      udgs: ['hero', 'star'], paper: 0, ink: 7, accent: 6, border: 0,
      ground: 1, iconInk: 6, money: 450, diffStep: 55, goal: 1800,
      days: 18, price: 16, wage: 16, rent: 35, rate: 5, stock: 15,
      workers: 3, cost1: 100, gain1: 22, cost2: 200, cost3: 80, gain3: 0,
      barScale: 2, bonus: 200, fine: 150,
      act1: 'TAMFA VASARLAS', act2: 'BANYASZ FELVETEL',
      act3: 'BIZTONSAG JAVITAS',
      msg1: 'TAMFA LESZALLITVA', msg2: 'UJ BANYASZ ALLT MUNKABA',
      msg3: 'BIZTONSAGOSABB TARNAK',
      good: 'GAZDAG ERCELER! +200', bad: 'OMLAS A BANYABAN! -150',
      startMsg: 'ASS, BANYASSZ ERCET!',
      help1: 'VEZESD A BANYAT!', help2: 'TAMFA, BANYASZ, BIZTONSAG',
      win: 'A BANYA ARANYAT ER!', lose: 'A BANYAT BEZARTAK'
    });
    return finish('banya', r[0], r[1]);
  }

  /* ---------------- 14. olajfuras ---------------- */
  function tplOlaj(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ol', defTitle: 'OLAJMAGNAS', unit: 'NAP',
      res: 'FUROFEJ', wlab: 'KUT', scene: 'OLAJKUTAK A SIVATAGBAN',
      udgs: ['car', 'flag'], paper: 0, ink: 7, accent: 2, border: 0,
      ground: 2, iconInk: 7, money: 900, diffStep: 100, goal: 3000,
      days: 16, price: 40, wage: 40, rent: 100, rate: 4, stock: 16,
      workers: 3, cost1: 220, gain1: 20, cost2: 500, cost3: 200, gain3: 0,
      barScale: 2, bonus: 350, fine: 280,
      act1: 'FUROFEJ CSERE', act2: 'UJ KUT FURASA', act3: 'KUTATAS',
      msg1: 'UJ FUROFEJEK ERKEZTEK', msg2: 'UJ KUT FURVA',
      msg3: 'KUTATAS: JOBB LELOHELY',
      good: 'OLAJAR EMELKEDETT! +350', bad: 'KUTTUZ! KAR -280',
      startMsg: 'FURJ, TERMELJ, GAZDAGODJ!',
      help1: 'EPITS OLAJBIRODALMAT!', help2: 'FUROFEJ, KUT, KUTATAS',
      win: 'OLAJMAGNAS LETTEL!', lose: 'AZ OLAJCEG CSODBE MENT'
    });
    return finish('olaj', r[0], r[1]);
  }

  /* ---------------- 15. urkolonia, oxigen/energia ---------------- */
  function tplUrkolonia(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ur', defTitle: 'URKOLONIA', unit: 'NAP',
      res: 'OXIGEN', wlab: 'MODUL', scene: 'MODULOK A MARS FELSZINEN',
      udgs: ['alien', 'ship'], paper: 0, ink: 7, accent: 5, border: 0,
      ground: 1, iconInk: 4, money: 600, diffStep: 70, goal: 2000,
      days: 20, price: 20, wage: 20, rent: 60, rate: 5, stock: 25,
      workers: 3, cost1: 160, gain1: 30, cost2: 320, cost3: 140, gain3: 5,
      barScale: 3, bonus: 220, fine: 180,
      act1: 'OXIGEN RENDELES', act2: 'UJ MODUL EPITES', act3: 'NAPENERGIA',
      msg1: 'OXIGENKESZLET FELTOLTVE', msg2: 'UJ MODUL UZEMEL',
      msg3: 'NAPPANELEK TELEPITVE',
      good: 'ELLATMANYHAJO ERKEZETT! +220', bad: 'METEORIT TALALAT! -180',
      startMsg: 'TARTSD ELETBEN A KOLONIAT!',
      help1: 'VEZESD AZ URKOLONIAT!', help2: 'OXIGEN, MODUL, NAPENERGIA',
      win: 'A KOLONIA VIRAGZIK!', lose: 'A KOLONIAT KIURITETTEK'
    });
    return finish('urkolonia', r[0], r[1]);
  }

  /* ---------------- 16. allatkert, latogatok ---------------- */
  function tplAllatkert(p0) {
    var r = ecoBuild(p0, {
      pfx: 'al', defTitle: 'ALLATKERT', unit: 'NAP',
      res: 'TAKARMANY', wlab: 'GONDOZO', scene: 'ALLATOK A KIFUTOKBAN',
      udgs: ['ghost', 'star'], paper: 4, ink: 7, accent: 6, border: 4,
      ground: 2, iconInk: 6, money: 400, diffStep: 50, goal: 1300,
      days: 20, price: 11, wage: 14, rent: 35, rate: 6, stock: 24,
      workers: 3, cost1: 80, gain1: 28, cost2: 190, cost3: 90, gain3: 5,
      barScale: 3, bonus: 140, fine: 100,
      act1: 'TAKARMANY VASARLAS', act2: 'GONDOZO FELVETEL',
      act3: 'KIFUTO FELUJITAS',
      msg1: 'TAKARMANY A RAKTARBAN', msg2: 'UJ GONDOZO ERKEZETT',
      msg3: 'SZEBB KIFUTOK, BOLDOG ALLATOK',
      good: 'UJ PANDA ERKEZETT! +140', bad: 'ALLAT SZOKOTT MEG! -100',
      startMsg: 'ETESS, GONDOZZ, CSALOGASS!',
      help1: 'VEZESD AZ ALLATKERTET!', help2: 'TAKARMANY, GONDOZO, KIFUTO',
      win: 'HIRES ALLATKERT LETT!', lose: 'AZ ALLATKERT BEZART'
    });
    return finish('allatkert', r[0], r[1]);
  }

  /* ---------------- 17. korhaz, betegek ---------------- */
  function tplKorhaz(p0) {
    var r = ecoBuild(p0, {
      pfx: 'ko', defTitle: 'KORHAZ IGAZGATO', unit: 'NAP',
      res: 'GYOGYSZER', wlab: 'ORVOS', scene: 'BETEGEK A KORTERMEKBEN',
      udgs: ['hero', 'star'], paper: 7, ink: 0, accent: 2, border: 7,
      ground: 5, iconInk: 2, money: 700, diffStep: 80, goal: 1900,
      days: 18, price: 20, wage: 30, rent: 70, rate: 5, stock: 20,
      workers: 3, cost1: 140, gain1: 25, cost2: 300, cost3: 160, gain3: 0,
      barScale: 3, bonus: 200, fine: 160,
      act1: 'GYOGYSZER RENDELES', act2: 'ORVOS FELVETEL', act3: 'UJ MUSZER',
      msg1: 'GYOGYSZER MEGERKEZETT', msg2: 'UJ ORVOS A CSAPATBAN',
      msg3: 'UJ MUSZER BEUZEMELVE',
      good: 'ADOMANY ERKEZETT! +200', bad: 'MUSZER MEGHIBASODOTT! -160',
      startMsg: 'GYOGYITS ES GAZDALKODJ!',
      help1: 'VEZESD A KORHAZAT!', help2: 'GYOGYSZER, ORVOS, MUSZER',
      win: 'MINTAKORHAZ LETT!', lose: 'A KORHAZAT BEZARTAK'
    });
    return finish('korhaz', r[0], r[1]);
  }

  /* ---------------- 18. iskola, diakok ---------------- */
  function tplIskola(p0) {
    var r = ecoBuild(p0, {
      pfx: 'is', defTitle: 'ISKOLAIGAZGATO', unit: 'HET',
      res: 'TANKONYV', wlab: 'TANAR', scene: 'DIAKOK AZ OSZTALYBAN',
      udgs: ['hero', 'flag'], paper: 6, ink: 0, accent: 1, border: 6,
      ground: 4, iconInk: 2, money: 400, diffStep: 50, goal: 1200,
      days: 20, price: 10, wage: 16, rent: 25, rate: 6, stock: 24,
      workers: 3, cost1: 70, gain1: 30, cost2: 180, cost3: 80, gain3: 5,
      barScale: 3, bonus: 130, fine: 90,
      act1: 'TANKONYV VASARLAS', act2: 'TANAR FELVETEL',
      act3: 'ISKOLAI PROGRAM',
      msg1: 'UJ TANKONYVEK ERKEZTEK', msg2: 'UJ TANAR A TESTULETBEN',
      msg3: 'UJ PROGRAM INDULT',
      good: 'PALYAZATOT NYERTEL! +130', bad: 'TETO BEAZOTT! KAR -90',
      startMsg: 'TANITS ES GAZDALKODJ!',
      help1: 'VEZESD AZ ISKOLAT!', help2: 'TANKONYV, TANAR, PROGRAM',
      win: 'MINTAISKOLA LETT!', lose: 'AZ ISKOLAT BEZARTAK'
    });
    return finish('iskola', r[0], r[1]);
  }

  /* ---------------- 19. ujsag kiadas ---------------- */
  function tplUjsag(p0) {
    var r = ecoBuild(p0, {
      pfx: 'uj', defTitle: 'UJSAG KIADO', unit: 'NAP',
      res: 'PAPIR', wlab: 'UJSAGIRO', scene: 'SZERKESZTOSEG MUNKA KOZBEN',
      udgs: ['hero', 'star'], paper: 7, ink: 0, accent: 1, border: 0,
      ground: 6, iconInk: 0, money: 350, diffStep: 45, goal: 1300,
      days: 18, price: 9, wage: 14, rent: 30, rate: 9, stock: 30,
      workers: 2, cost1: 80, gain1: 40, cost2: 170, cost3: 70, gain3: 0,
      barScale: 5, bonus: 150, fine: 110,
      act1: 'PAPIR RENDELES', act2: 'UJSAGIRO FELVETEL',
      act3: 'NYOMDA FEJLESZTES',
      msg1: 'PAPIR A NYOMDABAN', msg2: 'UJ UJSAGIRO A LAPNAL',
      msg3: 'GYORSABB NYOMDA, TOBB LAP',
      good: 'SZENZACIOS CIMLAP! +150', bad: 'SAJTOPER! KAR -110',
      startMsg: 'IRJ, NYOMTASS, ADJ EL!',
      help1: 'VEZESD AZ UJSAGOT!', help2: 'PAPIR, UJSAGIRO, NYOMDA',
      win: 'A LAPOD A LEGOLVASOTTABB!', lose: 'A LAP MEGSZUNT'
    });
    return finish('ujsag', r[0], r[1]);
  }

  /* ---------------- 20. filmstudio, forgatas ---------------- */
  function tplFilmstudio(p0) {
    var r = ecoBuild(p0, {
      pfx: 'fi', defTitle: 'FILMSTUDIO', unit: 'NAP',
      res: 'DISZLET', wlab: 'STAB', scene: 'FORGATAS A STUDIOBAN',
      udgs: ['hero', 'star'], paper: 0, ink: 7, accent: 3, border: 3,
      ground: 1, iconInk: 6, money: 800, diffStep: 90, goal: 2600,
      days: 14, price: 55, wage: 45, rent: 90, rate: 3, stock: 12,
      workers: 3, cost1: 200, gain1: 15, cost2: 450, cost3: 250, gain3: 0,
      barScale: 2, bonus: 400, fine: 300,
      act1: 'DISZLET EPITES', act2: 'SZINESZ SZERZODTES',
      act3: 'SPECIALIS EFFEKT',
      msg1: 'DISZLET ELKESZULT', msg2: 'UJ SZTAR A FILMBEN',
      msg3: 'LATVANYOS EFFEKTKESZ',
      good: 'FILMED SIKER LETT! +400', bad: 'FORGATAS LEALLT! -300',
      startMsg: 'FORGASS SIKERFILMET!',
      help1: 'VEZESD A FILMSTUDIOT!',
      help2: 'DISZLET, SZINESZ, EFFEKT',
      win: 'OSCAR-DIJAS FILM!', lose: 'A STUDIO CSODBE MENT'
    });
    return finish('filmstudio', r[0], r[1]);
  }

  /* ---------------- 21. kviz kerdesekkel, pontokkal ---------------- */
  var KVIZ_POOL = [
    ['MI MAGYARORSZAG FOVAROSA?', 'BUDAPEST', 'BECS', 'PRAGA', 1],
    ['MENNYI 7*8?', '54', '56', '64', 2],
    ['MELYIK BOLYGO A NAPHOZ LEGKOZELEBB?', 'VENUSZ', 'MARS', 'MERKUR', 3],
    ['KI IRTA A JANOS VITEZT?', 'PETOFI SANDOR', 'ARANY JANOS', 'JOKAI MOR', 1],
    ['HANY OLDALA VAN A HATSZOGNEK?', '5', '6', '8', 2],
    ['MELYIK ALLAT A LEGNAGYOBB SZARAZFOLDI?', 'ZSIRAF', 'ELEFANT', 'VIZILO', 2],
    ['MENNYI VIZ FORRASPONTJA?', '90 FOK', '100 FOK', '120 FOK', 2],
    ['MELYIK EVBEN SZALLTAK HOLDRA?', '1965', '1969', '1972', 2],
    ['MI A KEMIAI JELE AZ ARANYNAK?', 'AG', 'FE', 'AU', 3],
    ['HANY PERC EGY ORA?', '60', '90', '100', 1]
  ];
  function tplKviz(p0) {
    var p = params(p0, 'KVIZ');
    var qn = clampInt(p.raw.questions, 8, 3, 10);
    var time = clampInt(p.raw.time, 16 - p.difficulty * 2, 5, 30);
    var lives = clampInt(p.raw.lives, Math.max(1, 4 - p.difficulty), 1, 9);
    var topic = cleanText(p.raw.topic, 'ALTALANOS', 20);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'TEMA: ' + topic,
      '1/2/3 = VALASZ, GYORSABB =',
      'TOBB PONT. IDO: ' + time + ' MP/KERDES'
    ]);
    P.add('DIM q$(10,40): DIM a$(10,20): DIM b$(10,20): DIM c$(10,20)');
    P.add('DIM d(10)');
    P.add('FOR i=1 TO 10: READ q$(i),a$(i),b$(i),c$(i),d(i): NEXT i');
    P.add('LET sc=0: LET lv=' + lives + ': LET st=0: LET qi=1');
    P.label('kvq');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;" ELET:";lv;" KERDES:";qi;"/' + qn + '"');
    P.add('FOR i=1 TO 5: PRINT AT 2,2+i*5; INK 6; PAPER ' + p.paper +
      '; CHR$ ' + codes.star + ': NEXT i');
    P.add('PRINT AT 5,1; INK ' + p.ink + '; PAPER ' + p.paper + '; q$(qi)');
    P.add('PRINT AT 8,4; INK 4; PAPER ' + p.paper + '; "1 ";a$(qi)');
    P.add('PRINT AT 10,4; INK 5; PAPER ' + p.paper + '; "2 ";b$(qi)');
    P.add('PRINT AT 12,4; INK 6; PAPER ' + p.paper + '; "3 ";c$(qi)');
    P.add('LET tk=0: LET lt=' + (time * 10));
    P.label('kvwait');
    P.add('LET k$=INKEY$');
    P.add('IF k$="1" OR k$="2" OR k$="3" THEN GO TO {kvans}');
    P.add('LET tk=tk+1: PAUSE 5');
    P.add('IF tk-10*INT(tk/10)=0 THEN PRINT AT 15,4; INK 2; PAPER ' +
      p.paper + '; "IDO: ";INT((lt-tk)/10);"  "');
    P.add('IF tk>=lt THEN GO TO {kvtime}');
    P.add('GO TO {kvwait}');
    P.label('kvans');
    P.add('LET an=VAL k$');
    P.add('IF an=d(qi) THEN GO TO {kvgood}');
    P.add('LET lv=lv-1: LET st=0');
    P.add('PRINT AT 17,2; INK 2; PAPER ' + p.paper + '; "ROSSZ VALASZ!"');
    P.add('GO SUB {kvshow}: BEEP .4,0: PAUSE 80: GO TO {kvnext}');
    P.label('kvgood');
    P.add('LET bn=INT((lt-tk)/10): LET sc=sc+100+bn: LET st=st+1');
    P.add('IF st>=3 THEN LET sc=sc+50');
    P.add('PRINT AT 17,2; INK 4; PAPER ' + p.paper +
      '; "HELYES! +";100+bn;" PONT"');
    P.add('BEEP .12,19: BEEP .2,24: PAUSE 60: GO TO {kvnext}');
    P.label('kvtime');
    P.add('LET lv=lv-1: LET st=0');
    P.add('PRINT AT 17,2; INK 2; PAPER ' + p.paper + '; "LEJART AZ IDO!"');
    P.add('GO SUB {kvshow}: BEEP .5,3: PAUSE 80');
    P.label('kvnext');
    P.add('LET qi=qi+1');
    P.add('IF lv<=0 THEN PRINT AT 19,2; INK ' + p.accent +
      '; "PONTOD: ";sc: GO TO {lose}');
    P.add('IF qi>' + qn + ' THEN GO TO {kvend}');
    P.add('GO TO {kvq}');
    P.label('kvend');
    P.add('PRINT AT 8,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "VEGSO PONT: ";sc');
    P.add('IF sc>=' + (qn * 70) + ' THEN GO TO {win}');
    P.add('GO TO {lose}');
    P.label('kvshow');
    P.add('IF d(qi)=1 THEN PRINT AT 18,2; INK ' + p.ink + '; PAPER ' +
      p.paper + '; "HELYES: ";a$(qi)');
    P.add('IF d(qi)=2 THEN PRINT AT 18,2; INK ' + p.ink + '; PAPER ' +
      p.paper + '; "HELYES: ";b$(qi)');
    P.add('IF d(qi)=3 THEN PRINT AT 18,2; INK ' + p.ink + '; PAPER ' +
      p.paper + '; "HELYES: ";c$(qi)');
    P.add('RETURN');
    endScreen(P, 'KVIZBAJNOK LETTEL!', 'NEM SIKERULT A KVIZ');
    udgData(P, ['star']);
    KVIZ_POOL.forEach(function (q) {
      P.add('DATA "' + q[0] + '","' + q[1] + '","' + q[2] + '","' +
        q[3] + '",' + q[4]);
    });
    return finish('kviz', p, P);
  }

  /* ---------------- 22. gepeles gyakorlo, leeso betuk ---------------- */
  function tplGepeles(p0) {
    var p = params(p0, 'GEPELES GYAKORLO');
    var goal = clampInt(p.raw.goal, 200, 50, 1000);
    var lives = clampInt(p.raw.lives, 3, 1, 9);
    var letters = String(p.raw.letters || '').toUpperCase()
      .replace(/[^A-Z]/g, '').slice(0, 20);
    if (!letters) {
      letters = ['ASDF', 'ASDFGH', 'ASDFGHJKL', 'QWERTYUIOP',
        'ABCDEFGHIJKLMNOPQRST'][p.difficulty - 1];
    }
    var P = new Prog();
    var codes = header(P, p, ['star', 'hero'], [
      'NYOMD MEG A LEESO BETUT!',
      'BETUK: ' + letters,
      'CEL: ' + goal + ' PONT, ELET: ' + lives
    ]);
    P.add('LET l$="' + letters + '"');
    P.add('LET sc=0: LET lv=' + lives + ': LET ht=0');
    P.add('CLS: FOR i=1 TO 6: PRINT AT 2,1+i*5; INK 6; PAPER ' +
      p.paper + '; CHR$ ' + codes.star + ': NEXT i');
    P.add('PRINT AT 21,0; PAPER 2; INK 7; ' +
      '"=============================="');
    P.add('PRINT AT 20,24; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.label('genew');
    P.add('LET ix=1+INT(RND*LEN l$): LET cd=CODE l$(ix TO ix)');
    P.add('LET px=2+INT(RND*26): LET py=3');
    P.label('geloop');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";sc;"/' + goal + ' ELET:";lv;" TALALAT:";ht;"  "');
    P.add('PRINT AT py,px; INK ' + p.accent + '; PAPER ' + p.paper +
      '; CHR$ cd');
    P.add('LET k$=INKEY$');
    P.add('IF k$<>"" AND (CODE k$=cd OR CODE k$=cd+32) THEN GO TO {gehit}');
    P.add('IF k$<>"" AND CODE k$>=97 AND CODE k$<=122 THEN GO TO {gewrong}');
    P.add('LET ps=12-' + p.speed + '-' + p.difficulty + '-INT(sc/100)');
    P.add('IF ps<1 THEN LET ps=1');
    P.add('PAUSE ps');
    P.add('PRINT AT py,px; PAPER ' + p.paper + '; " "');
    P.add('LET py=py+1');
    P.add('IF py>=21 THEN GO TO {gemiss}');
    P.add('GO TO {geloop}');
    P.label('gehit');
    P.add('LET sc=sc+10: LET ht=ht+1');
    P.add('PRINT AT py,px; INK 4; PAPER ' + p.paper + '; "*"');
    P.add('BEEP .07,cd-40: PAUSE 8');
    P.add('PRINT AT py,px; PAPER ' + p.paper + '; " "');
    P.add('IF sc>=' + goal + ' THEN GO TO {win}');
    P.add('GO TO {genew}');
    P.label('gewrong');
    P.add('IF sc>=5 THEN LET sc=sc-5');
    P.add('BEEP .15,0: PAUSE 10: GO TO {geloop}');
    P.label('gemiss');
    P.add('LET lv=lv-1: BEEP .35,0');
    P.add('PRINT AT 21,px; PAPER 2; INK 7; CHR$ cd');
    P.add('PAUSE 40');
    P.add('PRINT AT 21,0; PAPER 2; INK 7; ' +
      '"=============================="');
    P.add('IF lv<=0 THEN GO TO {lose}');
    P.add('GO TO {genew}');
    endScreen(P, 'GYORS UJJAID VANNAK!', 'A BETUK GYORSABBAK VOLTAK');
    udgData(P, ['star', 'hero']);
    return finish('gepeles', p, P);
  }

  /* ---------------- 23. zene szekvenszer BEEP hangokkal ---------------- */
  function tplZene(p0) {
    var p = params(p0, 'ZENE SZEKVENSZER');
    var steps = clampInt(p.raw.steps, 16, 8, 16);
    var notesGoal = clampInt(p.raw.notes, Math.ceil(steps / 2), 1, steps);
    var time = clampInt(p.raw.time, 240, 30, 600);
    var preset = clampInt(p.raw.preset, 1, 0, 1);
    var melody = [0, -1, 2, -1, 4, -1, 2, -1, 5, -1, 4, -1, 2, -1, 0, -1];
    var init = [];
    var ct0 = 0;
    for (var i = 0; i < steps; i++) {
      init.push(preset ? melody[i] : -1);
      if (init[i] >= 0) ct0++;
    }
    var spc = steps > 12 ? 1 : 2;
    var dur = ((10 - p.speed) / 20).toFixed(2);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'O/P = LEPES, Q/A = HANGMAGASSAG',
      'SPACE = HANG FEL/LE, G = LEJATSZAS',
      'LEGALABB ' + notesGoal + ' HANG KELL A GYOZELEMHEZ'
    ]);
    P.add('DIM n(' + steps + '): DIM s(13)');
    P.add('FOR i=1 TO 13: READ s(i): NEXT i');
    P.add('FOR i=1 TO ' + steps + ': READ n(i): NEXT i');
    P.add('LET cx=1: LET py=4: LET ct=' + ct0 + ': LET tm=' + time);
    P.add('LET m$="SZERKESZD A DALLAMOT!"');
    P.label('zedrw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "HANG:";ct;"/' + notesGoal + ' IDO:";tm;"  "');
    P.add('PRINT AT 1,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "DALLAM-SZERKESZTO"');
    P.add('FOR r=4 TO 16');
    P.add('FOR i=1 TO ' + steps);
    P.add('PRINT AT r,2+i*' + spc + '; INK 1; PAPER ' + p.paper + '; "."');
    P.add('IF i=cx THEN PRINT AT r,2+i*' + spc + '; INK 0; PAPER ' +
      p.accent + '; "."');
    P.add('IF n(i)=16-r THEN PRINT AT r,2+i*' + spc + '; INK 6; PAPER ' +
      p.paper + '; CHR$ ' + codes.star);
    P.add('NEXT i: NEXT r');
    P.add('PRINT AT 16-py,0; INK 2; PAPER ' + p.paper + '; ">"');
    P.add('PRINT AT 18,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "LEPES:";cx;" HANG:";py');
    P.add('PRINT AT 19,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "O/P LEPES Q/A HANG SPACE FEL/LE"');
    P.add('PRINT AT 20,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "G=LEJATSZAS C=TORLES 0=CSEND"');
    P.add('PRINT AT 21,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('LET tk=0');
    P.label('zewait');
    P.add('LET k$=INKEY$');
    P.add('IF k$="o" AND cx>1 THEN LET cx=cx-1: GO TO {zedrw}');
    P.add('IF k$="p" AND cx<' + steps + ' THEN LET cx=cx+1: GO TO {zedrw}');
    P.add('IF k$="q" AND py<12 THEN LET py=py+1: BEEP .1,s(py+1): ' +
      'GO TO {zedrw}');
    P.add('IF k$="a" AND py>0 THEN LET py=py-1: BEEP .1,s(py+1): ' +
      'GO TO {zedrw}');
    P.add('IF k$=" " THEN GO TO {zetog}');
    P.add('IF k$="0" THEN GO TO {zerest}');
    P.add('IF k$="c" THEN GO TO {zeclear}');
    P.add('IF k$="g" THEN GO TO {zeplay}');
    P.add('LET tk=tk+1: PAUSE 5');
    P.add('IF tk>=10 THEN LET tk=0: LET tm=tm-1: PRINT AT 0,16; INK ' +
      p.accent + '; PAPER ' + p.paper + '; "IDO:";tm;"  "');
    P.add('IF tm<=0 THEN GO TO {lose}');
    P.add('GO TO {zewait}');
    P.label('zetog');
    P.add('IF n(cx)=py THEN LET n(cx)=-1: LET ct=ct-1: BEEP .08,0: ' +
      'GO TO {zedrw}');
    P.add('IF n(cx)<0 THEN LET ct=ct+1');
    P.add('LET n(cx)=py: BEEP .15,s(py+1): GO TO {zedrw}');
    P.label('zerest');
    P.add('IF n(cx)>=0 THEN LET ct=ct-1');
    P.add('LET n(cx)=-1: BEEP .08,0: GO TO {zedrw}');
    P.label('zeclear');
    P.add('FOR i=1 TO ' + steps + ': LET n(i)=-1: NEXT i');
    P.add('LET ct=0: LET m$="MINDEN HANG TOROLVE": GO TO {zedrw}');
    P.label('zeplay');
    P.add('FOR i=1 TO ' + steps);
    P.add('PRINT AT 2,2+i*' + spc + '; INK 2; PAPER ' + p.paper + '; "v"');
    P.add('IF n(i)>=0 THEN BEEP ' + dur + ',s(n(i)+1)');
    P.add('IF n(i)<0 THEN PAUSE ' + (16 - p.speed));
    P.add('PRINT AT 2,2+i*' + spc + '; PAPER ' + p.paper + '; " "');
    P.add('NEXT i');
    P.add('IF ct>=' + notesGoal + ' THEN GO TO {win}');
    P.add('LET m$="KEVES HANG: "+STR$ ct+" / ' + notesGoal + '"');
    P.add('GO TO {zedrw}');
    endScreen(P, 'SZEP DALLAMOT SZEREZTEL!', 'LEJART A STUDIOIDO');
    udgData(P, ['star']);
    P.add('DATA 0,2,4,5,7,9,11,12,14,16,17,19,21');
    P.add('DATA ' + init.join(','));
    return finish('zene', p, P);
  }

  /* ---------------- 24. rajzolo kurzorral, szinekkel ---------------- */
  function tplRajz(p0) {
    var p = params(p0, 'RAJZOLO');
    var goal = clampInt(p.raw.goal, 80, 10, 400);
    var moves = clampInt(p.raw.moves, 280 - p.difficulty * 25, 50, 600);
    var P = new Prog();
    var codes = header(P, p, ['star'], [
      'QAOP = MOZGAS, SPACE = TOLL FEL/LE',
      'C = SZIN, B = ECSET, X = TORLES',
      'G = KESZ. RAJZOLJ ' + goal + ' PONTOT!'
    ]);
    P.add('DIM a(19,30)');
    P.add('LET px=16: LET py=11: LET ci=' + p.accent + ': LET br=0');
    P.add('LET bc=143: LET pen=1: LET dr=0: LET mv=' + moves);
    P.add('CLS: PRINT AT 1,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "================================"');
    P.add('PRINT AT 21,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "=============================="');
    P.add('GO SUB {rahud}: GO SUB {radraw}: GO SUB {racur}');
    P.label('rawait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {rawait}');
    P.add('LET nx=px: LET ny=py');
    P.add('IF (k$="o" OR k$="5") AND px>1 THEN LET nx=px-1');
    P.add('IF (k$="p" OR k$="8") AND px<30 THEN LET nx=px+1');
    P.add('IF (k$="q" OR k$="7") AND py>2 THEN LET ny=py-1');
    P.add('IF (k$="a" OR k$="6") AND py<20 THEN LET ny=py+1');
    P.add('IF k$=" " THEN LET pen=1-pen: BEEP .06,18: GO SUB {rahud}: ' +
      'PAUSE 12: GO TO {rawait}');
    P.add('IF k$="c" THEN GO TO {racol}');
    P.add('IF k$="b" THEN GO TO {rabrush}');
    P.add('IF k$="x" THEN GO TO {raclear}');
    P.add('IF k$="g" OR CODE k$=13 THEN GO TO {rafin}');
    P.add('IF nx=px AND ny=py THEN GO TO {rawait}');
    P.add('LET gx=px: LET gy=py: GO SUB {racell}');
    P.add('LET px=nx: LET py=ny: LET mv=mv-1');
    P.add('GO SUB {radraw}: GO SUB {racur}: GO SUB {rahud}');
    P.add('IF mv<=0 THEN GO TO {rafin}');
    P.add('PAUSE ' + (6 - Math.min(5, p.speed)) + ': GO TO {rawait}');
    P.label('racol');
    P.add('LET ci=ci+1: IF ci>7 THEN LET ci=0');
    P.add('IF ci=' + p.paper + ' THEN LET ci=ci+1: IF ci>7 THEN LET ci=0');
    P.add('BEEP .06,12+ci*2: GO SUB {racur}: GO SUB {rahud}');
    P.add('PAUSE 12: GO TO {rawait}');
    P.label('rabrush');
    P.add('LET br=br+1: IF br>2 THEN LET br=0');
    P.add('IF br=0 THEN LET bc=143');
    P.add('IF br=1 THEN LET bc=' + codes.star);
    P.add('IF br=2 THEN LET bc=35');
    P.add('BEEP .06,20: GO SUB {racur}: PAUSE 12: GO TO {rawait}');
    P.label('raclear');
    P.add('FOR r=1 TO 19: FOR c=1 TO 30: LET a(r,c)=0: NEXT c: NEXT r');
    P.add('FOR r=2 TO 20: PRINT AT r,1; PAPER ' + p.paper +
      '; "                              ": NEXT r');
    P.add('LET dr=0: LET mv=mv-10: BEEP .2,0');
    P.add('GO SUB {radraw}: GO SUB {racur}: GO SUB {rahud}');
    P.add('IF mv<=0 THEN GO TO {rafin}');
    P.add('PAUSE 12: GO TO {rawait}');
    P.label('rafin');
    P.add('IF dr>=' + goal + ' THEN GO TO {win}');
    P.add('IF mv<=0 THEN GO TO {lose}');
    P.add('PRINT AT 21,2; INK 2; PAPER ' + p.paper +
      '; "MEG KELL: ";' + goal + '-dr;" PONT   "');
    P.add('BEEP .2,0: PAUSE 60');
    P.add('PRINT AT 21,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "=============================="');
    P.add('GO TO {rawait}');
    P.label('rahud');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PONT:";dr;"/' + goal + ' LEP:";mv;" SZ:";ci;" TOLL:";pen;"  "');
    P.add('RETURN');
    P.label('racur');
    P.add('PRINT AT py,px; INK ci; PAPER ' + p.paper + '; FLASH 1; CHR$ bc');
    P.add('RETURN');
    P.label('radraw');
    P.add('IF pen=0 THEN RETURN');
    P.add('IF a(py-1,px)=0 THEN LET dr=dr+1');
    P.add('LET a(py-1,px)=ci*3+br+1');
    P.add('RETURN');
    P.label('racell');
    P.add('LET v=a(gy-1,gx)');
    P.add('IF v=0 THEN PRINT AT gy,gx; PAPER ' + p.paper + '; " ": RETURN');
    P.add('LET cc=INT((v-1)/3): LET bb=(v-1)-cc*3: LET ch=143');
    P.add('IF bb=1 THEN LET ch=' + codes.star);
    P.add('IF bb=2 THEN LET ch=35');
    P.add('PRINT AT gy,gx; INK cc; PAPER ' + p.paper + '; CHR$ ch');
    P.add('RETURN');
    endScreen(P, 'KESZ A REMEKMU!', 'ELFOGYTAK A LEPESEK');
    udgData(P, ['star']);
    return finish('rajzolo', p, P);
  }

  /* ---------------- 25. kalozkaland, hajo, kincs ---------------- */
  var KALOZ_MAP = [
    '....#.......*........#..........',
    '..*....##..........##.....*.....',
    '......##....#...............#...',
    '.#..........#.....*....##.......',
    '.....*..........##.........*....',
    '..##.......#..........#.........',
    '......*........##.........#..T#.',
    '.#........#.......*....##..###..',
    '....##..........#...............',
    '..*......##..........*....#.....',
    '......#.......##...........##...',
    '.F....#....*.......#.....*......',
    '.....*......#........##.........',
    '..#.......*......#.......*....#.'
  ];
  function tplKaland2(p0) {
    var p = params(p0, 'KALOZKALAND');
    var goldGoal = clampInt(p.raw.gold, 40, 0, 500);
    var food = clampInt(p.raw.food, 70 - p.difficulty * 6, 20, 200);
    var ammo = clampInt(p.raw.ammo, 6, 0, 30);
    var treasure = cleanText(p.raw.treasure, 'KINCSES LADA', 13);
    var P = new Prog();
    var codes = header(P, p, ['ship', 'ghost', 'star', 'flag'], [
      'QAOP = HAJOZAS, SPACE = AGYU',
      'GYUJTS ' + goldGoal + ' ARANYAT (*), KERULD',
      'A SZIKLAT (#) ES A KALOZT!'
    ]);
    P.add('DIM m$(14,32)');
    P.add('FOR r=1 TO 14: READ m$(r): NEXT r');
    P.add('LET px=3: LET py=14: LET gx=28: LET gy=5');
    P.add('LET gd=0: LET fd=' + food + ': LET hp=5: LET am=' + ammo);
    P.add('LET mv=0: LET m$="KERESD A KINCSET: ' + treasure + '"');
    P.add('CLS');
    P.add('FOR r=1 TO 14: PRINT AT r+2,0; INK 5; PAPER 1; m$(r): NEXT r');
    P.label('pzhud');
    P.add('PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "AR:";gd;"/' + goldGoal + ' ELELEM:";fd;" ELET:";hp;" AGYU:";am;"  "');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper + '; m$');
    P.add('PRINT AT 18,1; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "F=KIKOTO (20 ARANY: ELELEM+ELET)"');
    P.add('PRINT AT py,px; INK 6; PAPER 1; CHR$ ' + codes.ship);
    P.add('PRINT AT gy,gx; INK 2; PAPER 1; CHR$ ' + codes.ghost);
    P.add('PRINT AT 9,29; INK 6; PAPER 1; CHR$ ' + codes.star);
    P.label('pzwait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {pzwait}');
    P.add('IF k$=" " THEN GO TO {pzfire}');
    P.add('LET nx=px: LET ny=py');
    P.add('IF k$="o" OR k$="5" THEN LET nx=px-1');
    P.add('IF k$="p" OR k$="8" THEN LET nx=px+1');
    P.add('IF k$="q" OR k$="7" THEN LET ny=py-1');
    P.add('IF k$="a" OR k$="6" THEN LET ny=py+1');
    P.add('IF nx=px AND ny=py THEN GO TO {pzwait}');
    P.add('IF nx<0 OR nx>31 OR ny<3 OR ny>16 THEN GO TO {pzrock}');
    P.add('LET t$=m$(ny-2,nx+1)');
    P.add('IF t$="#" THEN GO TO {pzrock}');
    P.add('IF t$="T" AND gd<' + goldGoal + ' THEN GO TO {pzneed}');
    P.add('PRINT AT py,px; INK 5; PAPER 1; m$(py-2,px+1)');
    P.add('LET px=nx: LET py=ny: LET fd=fd-1: LET mv=mv+1');
    P.add('LET m$="HAJOZUNK..."');
    P.add('IF t$="*" THEN LET gd=gd+20: LET m$(py-2,px+1)="." : ' +
      'LET m$="ARANY! +20": BEEP .12,24');
    P.add('IF t$="F" THEN GO SUB {pzport}');
    P.add('IF t$="T" THEN GO TO {win}');
    P.add('IF fd<=0 THEN GO TO {lose}');
    P.add('GO SUB {pzpirate}');
    P.add('IF hp<=0 THEN GO TO {lose}');
    P.add('IF mv-12*INT(mv/12)=0 THEN GO SUB {pzwind}');
    P.add('IF fd<=0 THEN GO TO {lose}');
    P.add('PAUSE ' + (7 - Math.min(6, p.speed)) + ': GO TO {pzhud}');
    P.label('pzrock');
    P.add('LET m$="SZIKLA! NEM MEHETSZ ARRA"');
    P.add('BEEP .2,0: PAUSE 20: GO TO {pzhud}');
    P.label('pzneed');
    P.add('LET m$="KELL MEG ARANY A KINCSHEZ!"');
    P.add('BEEP .2,3: PAUSE 20: GO TO {pzhud}');
    P.label('pzport');
    P.add('IF gd>=20 AND (fd<40 OR hp<5) THEN LET gd=gd-20: ' +
      'LET fd=fd+30: LET hp=hp+1: LET m$="KIKOTO: ELELEM ES JAVITAS"');
    P.add('IF hp>5 THEN LET hp=5');
    P.add('BEEP .1,16: BEEP .15,21: RETURN');
    P.label('pzfire');
    P.add('IF am<=0 THEN LET m$="NINCS AGYUGOLYO!": BEEP .2,0: ' +
      'PAUSE 20: GO TO {pzhud}');
    P.add('LET am=am-1: LET fd=fd-1');
    P.add('BEEP .3,6: BEEP .3,2');
    P.add('LET ht=0');
    P.add('IF ABS(gx-px)+ABS(gy-py)<=3 THEN LET ht=1: LET gd=gd+30: ' +
      'LET m$="KALOZHAJO ELSULLYESZTVE! +30": GO SUB {pzrespawn}');
    P.add('IF ht=0 THEN LET m$="AGYULOVES MELLEMENT"');
    P.add('IF fd<=0 THEN GO TO {lose}');
    P.add('PAUSE 30: GO TO {pzhud}');
    P.label('pzrespawn');
    P.add('PRINT AT gy,gx; INK 5; PAPER 1; m$(gy-2,gx+1)');
    P.add('LET gx=28: LET gy=5: RETURN');
    P.label('pzpirate');
    P.add('IF mv-' + (7 - p.difficulty) + '*INT(mv/' + (7 - p.difficulty) +
      ')<>0 THEN RETURN');
    P.add('LET ox=gx: LET oy=gy');
    P.add('IF ABS(px-gx)>=ABS(py-gy) AND gx<px THEN LET gx=gx+1');
    P.add('IF ABS(px-gx)>=ABS(py-gy) AND gx>px THEN LET gx=gx-1');
    P.add('IF ABS(px-gx)<ABS(py-gy) AND gy<py THEN LET gy=gy+1');
    P.add('IF ABS(px-gx)<ABS(py-gy) AND gy>py THEN LET gy=gy-1');
    P.add('IF gx<0 OR gx>31 OR gy<3 OR gy>16 THEN LET gx=ox: LET gy=oy: RETURN');
    P.add('LET t$=m$(gy-2,gx+1)');
    P.add('IF t$="#" OR t$="T" OR t$="F" THEN LET gx=ox: LET gy=oy: RETURN');
    P.add('PRINT AT oy,ox; INK 5; PAPER 1; m$(oy-2,ox+1)');
    P.add('IF gx=px AND gy=py THEN LET hp=hp-1: ' +
      'LET m$="KALOZTAMADAS! -1 ELET": BEEP .4,0: GO SUB {pzrespawn}');
    P.add('RETURN');
    P.label('pzwind');
    P.add('LET wd=INT(RND*4): LET nx=px: LET ny=py');
    P.add('IF wd=0 THEN LET nx=px+1');
    P.add('IF wd=1 THEN LET nx=px-1');
    P.add('IF wd=2 THEN LET ny=py+1');
    P.add('IF wd=3 THEN LET ny=py-1');
    P.add('IF nx<0 OR nx>31 OR ny<3 OR ny>16 THEN RETURN');
    P.add('IF m$(ny-2,nx+1)<>"." THEN RETURN');
    P.add('PRINT AT py,px; INK 5; PAPER 1; m$(py-2,px+1)');
    P.add('LET px=nx: LET py=ny: LET m$="SZEL FUVOTT ODABB!"');
    P.add('BEEP .15,9: RETURN');
    endScreen(P, 'MEGVAN A KINCS!', 'A TENGER GYORZOTT');
    udgData(P, ['ship', 'ghost', 'star', 'flag']);
    KALOZ_MAP.forEach(function (row) { P.add('DATA "' + row + '"'); });
    return finish('kaloz', p, P);
  }

  /* ---------------- 26. western parbaj / kocsmai kaland ---------------- */
  function tplWestern(p0) {
    var p = params(p0, 'WESTERN PARBAJ');
    var money = clampInt(p.raw.money, 100, 20, 999);
    var goal = clampInt(p.raw.rounds, 3, 1, 9);
    var bet = clampInt(p.raw.bet, 20, 5, 200);
    var hours = clampInt(p.raw.hours, 26 - p.difficulty * 2, 8, 60);
    var P = new Prog();
    var codes = header(P, p, ['hero', 'ghost', 'star'], [
      'A KOCSMABAN KESZULJ FEL, MAJD',
      'PARBAJOZZ! SPACE = TUZ, DE NE',
      'LOJJ KORAN! GYOZELEM: ' + goal + ' PARBAJ'
    ]);
    P.add('LET mn=' + money + ': LET hp=10: LET am=3: LET fm=0');
    P.add('LET dk=0: LET hr=1: LET m$="UDVOZOL A SALOONBAN!"');
    P.label('wedrw');
    P.add('CLS: PRINT AT 0,0; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "PENZ:";mn;" ELET:";hp;" GOLYO:";am;" HIR:";fm;"/' + goal + '"');
    P.add('PRINT AT 1,0; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "ORA:";hr;"/' + hours + ' ITAL:";dk;"   "');
    P.add('PRINT AT 3,8; INK 2; PAPER ' + p.paper +
      '; "_______________"');
    P.add('PRINT AT 4,8; INK 6; PAPER ' + p.paper + '; "|  S A L O O N  |"');
    P.add('PRINT AT 5,8; INK 2; PAPER ' + p.paper + '; "|_____________|"');
    P.add('PRINT AT 7,12; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.hero);
    P.add('PRINT AT 7,18; INK 3; PAPER ' + p.paper + '; CHR$ ' + codes.ghost);
    P.add('PRINT AT 7,15; INK 6; PAPER ' + p.paper + '; CHR$ ' + codes.star);
    P.add('PRINT AT 9,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "1 ITAL (10): +2 ELET, +1 ITAL"');
    P.add('PRINT AT 11,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "2 POKER (TET ' + bet + '): NYERHETSZ"');
    P.add('PRINT AT 13,2; INK ' + p.ink + '; PAPER ' + p.paper +
      '; "3 GOLYO (15): +3 GOLYO"');
    P.add('PRINT AT 15,2; INK ' + p.accent + '; PAPER ' + p.paper +
      '; "4 PARBAJ AZ UTCAN!"');
    P.add('PRINT AT 18,1; INK ' + p.accent + '; PAPER ' + p.paper + '; m$');
    P.add('IF am=0 AND mn<15 THEN GO TO {lose}');
    P.add('IF hr>' + hours + ' THEN GO TO {lose}');
    P.label('wewait');
    P.add('LET k$=INKEY$: IF k$="" THEN GO TO {wewait}');
    P.add('IF k$="1" THEN GO TO {wedrink}');
    P.add('IF k$="2" THEN GO TO {wepoker}');
    P.add('IF k$="3" THEN GO TO {weammo}');
    P.add('IF k$="4" THEN GO TO {weduel}');
    P.add('GO TO {wewait}');
    P.label('wedrink');
    P.add('IF mn<10 THEN LET m$="NINCS PENZED ITALRA!": BEEP .2,0: ' +
      'GO TO {wedrw}');
    P.add('LET mn=mn-10: LET hp=hp+2: LET dk=dk+1: LET hr=hr+1');
    P.add('IF hp>12 THEN LET hp=12');
    P.add('LET m$="JO ITAL! DE LASSITJA A KEZED"');
    P.add('BEEP .1,14: BEEP .15,18: GO TO {wedrw}');
    P.label('wepoker');
    P.add('IF mn<' + bet + ' THEN LET m$="NINCS PENZED A TETRE!": ' +
      'BEEP .2,0: GO TO {wedrw}');
    P.add('LET hr=hr+1');
    P.add('IF RND<.45 THEN LET mn=mn+' + bet + ': ' +
      'LET m$="NYERTEL A POKERBEN! +' + bet + '": BEEP .12,21: GO TO {wedrw}');
    P.add('LET mn=mn-' + bet + ': LET m$="VESZTETTEL A POKERBEN! -' +
      bet + '": BEEP .3,3: GO TO {wedrw}');
    P.label('weammo');
    P.add('IF mn<15 THEN LET m$="NINCS PENZED GOLYORA!": BEEP .2,0: ' +
      'GO TO {wedrw}');
    P.add('LET mn=mn-15: LET am=am+3: LET hr=hr+1');
    P.add('LET m$="3 GOLYO A TARBAN"');
    P.add('BEEP .08,24: GO TO {wedrw}');
    P.label('weduel');
    P.add('IF am<=0 THEN LET m$="NINCS GOLYOD A PARBAJHOZ!": ' +
      'BEEP .2,0: GO TO {wedrw}');
    P.add('CLS: PAPER 6: CLS');
    P.add('PRINT AT 1,24; INK 2; PAPER 6; CHR$ ' + codes.star);
    P.add('PRINT AT 3,2; INK 0; PAPER 6; "PARBAJ DELBEN..."');
    P.add('FOR r=19 TO 21: PRINT AT r,0; PAPER 4; ' +
      '"                                ": NEXT r');
    P.add('PRINT AT 17,2; INK 4; PAPER 6; "#": PRINT AT 18,2; INK 4; PAPER 6; "#"');
    P.add('PRINT AT 17,28; INK 4; PAPER 6; "#": PRINT AT 18,28; INK 4; PAPER 6; "#"');
    P.add('PRINT AT 18,6; INK 1; PAPER 6; CHR$ ' + codes.hero);
    P.add('PRINT AT 18,25; INK 2; PAPER 6; CHR$ ' + codes.ghost);
    P.add('PRINT AT 5,2; INK 0; PAPER 6; "KESZULJ... NE LOJJ KORAN!"');
    P.add('LET wt=60+INT(RND*110): LET ef=0');
    P.add('FOR i=1 TO wt');
    P.add('IF INKEY$=" " THEN LET ef=1: LET i=999');
    P.add('PAUSE 1: NEXT i');
    P.add('LET am=am-1: LET hr=hr+1');
    P.add('IF ef=1 THEN GO TO {weearly}');
    P.add('PRINT AT 8,12; INK 7; PAPER 2; FLASH 1; " TUZ!!! "');
    P.add('BEEP .15,30');
    P.add('LET rt=0');
    P.label('wereact');
    P.add('IF INKEY$=" " THEN GO TO {weshot}');
    P.add('LET rt=rt+1: PAUSE 1');
    P.add('IF rt>80 THEN LET rt=99: GO TO {weshot}');
    P.add('GO TO {wereact}');
    P.label('weshot');
    P.add('LET th=' + (33 - p.difficulty * 3 - (p.speed - 3)) + '+dk*2');
    P.add('IF th<8 THEN LET th=8');
    P.add('IF dk>0 THEN LET dk=dk-1');
    P.add('IF rt<=th THEN GO TO {wewin}');
    P.add('LET hp=hp-3');
    P.add('PRINT AT 10,2; INK 2; PAPER 6; "AZ ELLENFEL LOTT ELOSZOR!"');
    P.add('PRINT AT 18,6; INK 2; PAPER 6; "X"');
    P.add('BEEP .4,2: PAUSE 120: GO TO {weafter}');
    P.label('wewin');
    P.add('LET fm=fm+1: LET mn=mn+40');
    P.add('PRINT AT 10,2; INK 1; PAPER 6; "GYORSABB VOLTAL! +40 PENZ"');
    P.add('PRINT AT 18,25; INK 2; PAPER 6; "X"');
    P.add('BEEP .12,19: BEEP .12,24: BEEP .3,28: PAUSE 120');
    P.add('GO TO {weafter}');
    P.label('weearly');
    P.add('LET hp=hp-2');
    P.add('IF dk>0 THEN LET dk=dk-1');
    P.add('PRINT AT 8,2; INK 2; PAPER 6; "KORAN LOTTEL! -2 ELET"');
    P.add('BEEP .4,0: PAUSE 120');
    P.label('weafter');
    P.add('PAPER ' + p.paper + ': BORDER ' + p.border);
    P.add('LET m$="VISSZA A KOCSMABA..."');
    P.add('IF fm>=' + goal + ' THEN GO TO {win}');
    P.add('IF hp<=0 THEN GO TO {lose}');
    P.add('IF hr>' + hours + ' THEN GO TO {lose}');
    P.add('GO TO {wedrw}');
    endScreen(P, 'A NYUGAT LEGGYORSABB KEZE!', 'A VAROS ELFELEJTETT');
    udgData(P, ['hero', 'ghost', 'star']);
    return finish('western', p, P);
  }

  /* ================================================================
     Registry sorok (a TEMPLATES objektumba masolandok):
    farm: { desc: 'Farm szimulator: vetes, aratas, munkasok', build: tplFarm },
    gyar: { desc: 'Gyar termeles: alapanyag, gepek, karbantartas', build: tplGyar },
    kikoto: { desc: 'Kikoto: hajok, rakomany, daruk', build: tplKikoto },
    legitarsasag: { desc: 'Legitarsasag: jaratok, uzemanyag, utasok', build: tplLegitarsasag },
    hotel: { desc: 'Szalloda: vendegek, szobak, felujitas', build: tplHotel },
    etterem: { desc: 'Etterem: rendelesek, szakacsok, menu', build: tplEtterem },
    banya: { desc: 'Banya: asas, erc, banyaszok', build: tplBanya },
    olaj: { desc: 'Olajfuras: kutak, furofejek, kutatas', build: tplOlaj },
    urkolonia: { desc: 'Urkolonia: oxigen, energia, modulok', build: tplUrkolonia },
    allatkert: { desc: 'Allatkert: latogatok, takarmany, kifutok', build: tplAllatkert },
    korhaz: { desc: 'Korhaz: betegek, orvosok, gyogyszer', build: tplKorhaz },
    iskola: { desc: 'Iskola: diakok, tanarok, tankonyvek', build: tplIskola },
    ujsag: { desc: 'Ujsag kiadas: papir, ujsagirok, nyomda', build: tplUjsag },
    filmstudio: { desc: 'Filmstudio: forgatas, diszlet, szineszek', build: tplFilmstudio },
    kviz: { desc: 'Kviz kerdesekkel, idovel, pontokkal', build: tplKviz },
    gepeles: { desc: 'Gepeles gyakorlo leeso betukkel', build: tplGepeles },
    zene: { desc: 'Zene szekvenszer BEEP hangokkal', build: tplZene },
    rajzolo: { desc: 'Rajzolo program kurzorral, szinekkel', build: tplRajz },
    kaloz: { desc: 'Kalozkaland: hajo, kincs, agyu, szel', build: tplKaland2 },
    western: { desc: 'Western parbaj es kocsmai kaland', build: tplWestern },

     SYS leiras sorok (a SYS tombbe masolandok):
    - "farm": farm simulator, buy seed, hire workers, irrigate, harvest income per day. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "gyar": factory production simulator, raw material, machines, maintenance. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "kikoto": harbour simulator, ships, cargo, cranes, advertising. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "legitarsasag": airline simulator, flights, fuel, passengers. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "hotel": hotel simulator, guests, rooms, renovation. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "etterem": restaurant simulator, orders, chefs, menu development. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "banya": mine simulator, digging ore, miners, safety. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "olaj": oil drilling simulator, wells, drill heads, exploration. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "urkolonia": space colony simulator, oxygen, energy, modules. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "allatkert": zoo simulator, visitors, feed, enclosures. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "korhaz": hospital simulator, patients, doctors, medicine. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "iskola": school simulator, students, teachers, textbooks. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "ujsag": newspaper publishing simulator, paper, journalists, printing press. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "filmstudio": film studio simulator, shooting, sets, actors, effects. Params: title, difficulty, speed, colours, goal, days, price, wage, rent, rate.
    - "kviz": quiz game, 3-choice questions, per-question timer, score, lives, streak bonus. Params: title, difficulty, speed, colours, questions (3-10), time (5-30 s), lives, topic.
    - "gepeles": typing trainer, falling letters to press before they land, score and lives. Params: title, difficulty, speed, colours, goal, lives, letters (custom A-Z set).
    - "zene": music sequencer, place notes on a grid, BEEP playback, compose enough notes to win. Params: title, difficulty, speed (tempo), colours, steps (8-16), notes, time, preset (0/1).
    - "rajzolo": drawing program, cursor, 8 colours, 3 brushes, pen up/down, clear, point goal. Params: title, difficulty, speed, colours, goal, moves.
    - "kaloz": pirate adventure, sail a sea map, collect gold, cannon vs pirate ship, wind, port, treasure. Params: title, difficulty, speed, colours, gold, food, ammo, treasure (name).
    - "western": western saloon and duel, drink/poker/ammo choices, reaction-time shootout. Params: title, difficulty, speed, colours, money, rounds (duels to win), bet, hours.
     ================================================================ */
