
/* ================================================================
   RETROHUB v9 — boot: modulregisztrációk, billentyűzet-szinkron,
   globális AI-párbeszédablak, v9 marker
   ================================================================ */
(function () {
  'use strict';
  const Q = s => document.querySelector(s);
  const RH = window.RH, RHGEN = window.RHGEN, AI = window.RHAI;
  RH.coreOf = {};
  RH.subSel = {};

  /* v9.1: a vezérlősáv és a billentyűzet a stage-be tartozik (görgethető,
     látható területen) — a build a body végére tette, ahol overflow:hidden levágta */
  (function moveIntoStage() {
    const stage = document.querySelector('section.stage');
    const bar = Q('#rh-bar'), kb = Q('#rh-kb');
    if (stage && bar && kb) stage.append(bar, kb);
  })();

  /* ---------- Studio-port: kompakt GÉP PANEL + toast + RH_KB ----------
     Forrás: RETROHUB-Multi-Emulator-Studio v9.3.3-v9.3.6 (boot9.js),
     a jelenlegi RETROHUB ikonsávjához/LED-jeihez igazítva (nem duplikálva). */
  (function machinePanel() {
    const aside = document.querySelector('aside');
    if (!aside || Q('#rh-panel')) return;
    const TOUCH = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;
    if (TOUCH) document.body.classList.add('rh-touch');

    /* toast: látható visszajelzés (a RHGEN.log láthatatlan tömbbe megy) */
    if (!RH.toast) RH.toast = function (msg, ms) {
      let t = Q('#rh-toast');
      if (!t) { t = document.createElement('div'); t.id = 'rh-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
      t.textContent = String(msg); t.classList.add('show');
      clearTimeout(RH.toast._t);
      RH.toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || 2600);
    };

    /* RH_KB: globális billentyűzet-kapcsoló — érintőn alapból látszik,
       asztali gépen rejtett, a választás localStorage-ban megmarad */
    window.RH_KB = {
      off: !TOUCH,
      toggle() { this.off = !this.off; try { localStorage.setItem('rh-kb', this.off ? '1' : '0'); } catch (e) {} this.apply(); RH.toast('Billentyűzet: ' + (this.off ? 'KI' : 'BE')); },
      apply() {
        const mid = window.__zxOn ? 'zxs' : window.__z81On ? 'zx81' : activeMid;
        const zxkb = Q('#zx-kb'), z81kb = Q('#z81-kb'), rhkb = Q('#rh-kb');
        if (!zxkb || !z81kb || !rhkb) return;
        if (!mid) { zxkb.hidden = z81kb.hidden = rhkb.hidden = true; return; }
        zxkb.hidden = mid !== 'zxs' || this.off;
        z81kb.hidden = mid !== 'zx81' || this.off;
        rhkb.hidden = mid === 'zxs' || mid === 'zx81' || this.off;
      }
    };
    try { const s = localStorage.getItem('rh-kb'); if (s !== null) RH_KB.off = s === '1'; } catch (e) {}
    /* a meglévő billentyűzet-gombok is az RH_KB-t kapcsolják (egy igazság) */
    document.addEventListener('click', ev => {
      const b = ev.target && ev.target.closest ? ev.target.closest('#kbtoggle,#z81-kbtoggle,#rh-kbtoggle,#ib-kb') : null;
      if (!b) return;
      ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
      RH_KB.toggle();
    }, true);

    const panel = document.createElement('div'); panel.id = 'rh-panel';
    panel.innerHTML =
      '<div class="rh-panel-h">GÉP PANEL</div>' +
      '<button id="rh-pw" type="button">⏻ BEKAPCSOLÓ</button>' +
      '<div id="rh-statusline">ÁLLAPOT: —</div>' +
      '<div class="rh-swrow"><span>KICKSTART</span><span id="rh-sw-ks">' +
        '<button type="button" data-ks="13">KS 1.3</button><button type="button" data-ks="31">KS 3.1</button></span></div>' +
      '<div class="rh-swrow"><span>TURBO LEMEZ</span><button id="rh-sw-turbo" type="button">KI</button></div>' +
      '<div id="rh-tools"></div>';
    aside.insertBefore(panel, aside.querySelector('#tabs'));
    const tools = panel.querySelector('#rh-tools');
    function cube(id, label) { const b = document.createElement('button'); b.type = 'button'; b.className = 'rh-cube'; b.id = id; b.textContent = label; tools.appendChild(b); return b; }
    const tRun = cube('rh-t-run', '▶ INDÍTÁS');
    const tPause = cube('rh-t-pause', '⏸ PAUZA');
    const tHard = cube('rh-t-hard', '⏻ HARD RST');
    const tKb = cube('rh-t-kb', '⌨ BILLENTYŰZET');
    const tSpeed = cube('rh-t-speed', 'SEBESSÉG 1×');

    /* LED-ek: a meglévő TV-alatti ikonsáv LED-jeit villantjuk */
    const LEDMAP = { df: 'rh-led-fdd', hd: 'rh-led-hdd', mgn: 'rh-led-tape', pwr: 'rh-led-pwr' };
    const flashT = {};
    window.RH_PANEL = {
      flash(k, ms) { const e = document.getElementById(LEDMAP[k] || ''); if (!e) return; e.classList.add('on'); clearTimeout(flashT[k]); flashT[k] = setTimeout(() => e.classList.remove('on'), ms || 650); },
      pw(on) { const b = Q('#rh-pw'); if (b) { b.textContent = on ? '⏻ KIKAPCSOLÁS' : '⏻ BEKAPCSOLÓ'; b.classList.toggle('on', !!on); } const p = document.getElementById('rh-led-pwr'); if (p) p.classList.toggle('on', !!on); }
    };
    document.addEventListener('rh-ami-leds', ev => { const d = ev.detail || {}; if (d.df) RH_PANEL.flash('df', 500); if (d.hd) RH_PANEL.flash('hd', 500); });
    document.addEventListener('rh-core', ev => { const d = ev.detail || {}; RH_PANEL.pw(!!d.on); if (d.on) RH_PANEL.flash(d.id === 'amiga' ? 'df' : 'mgn', 900); });

    Q('#rh-pw').addEventListener('click', () => {
      if (Q('#rh-pw').classList.contains('on')) { const e = Q('#eject'); if (e && !e.disabled) { e.click(); RH_PANEL.pw(false); RH.toast('Gép kikapcsolva.'); } return; }
      const sel = Q('#list .mod.sel'), ld = Q('#load');
      if (sel && ld && !ld.disabled) { ld.click(); RH_PANEL.pw(true); }
      else {
        RH.toast('Előbb válassz gépet a GÉPVÁLASZTÓBÓL!');
        const lst = Q('#list');
        if (lst) { lst.classList.remove('rh-attn'); void lst.offsetWidth; lst.classList.add('rh-attn'); try { lst.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e2) {} }
        RHGEN.log('BEKAPCSOLÓ: előbb válassz gépet a GÉPVÁLASZTÓBÓL.');
      }
    });

    /* Kickstart / TURBO kapcsolók — beállítás localStorage-ban megmarad */
    function amiSync() {
      if (!RH.AMIGA) return;
      const ks = RH.AMIGA.ksSel || '13';
      panel.querySelectorAll('#rh-sw-ks button').forEach(b => b.classList.toggle('on', b.dataset.ks === ks));
      const tb = Q('#rh-sw-turbo');
      if (tb) { tb.textContent = RH.AMIGA.turbo ? 'BE' : 'KI'; tb.classList.toggle('on', !!RH.AMIGA.turbo); }
    }
    panel.querySelectorAll('#rh-sw-ks button').forEach(b => b.addEventListener('click', () => {
      if (!RH.AMIGA || !RH.AMIGA.setKS) return;
      const v = RH.AMIGA.setKS(b.dataset.ks);
      RHGEN.log('Amiga Kickstart: ' + (v === '31' ? 'KS 3.1 (A1200, 68020)' : 'KS 1.3 (A500, 68000)') + (RH.AMIGA._running ? ' — újraindítás…' : ' — a bekapcsoláskor érvényesül'));
      RH.toast('Kickstart: ' + (v === '31' ? 'KS 3.1 — A1200, 68020' : 'KS 1.3 — A500, 68000'));
      amiSync();
    }));
    Q('#rh-sw-turbo').addEventListener('click', () => {
      if (!RH.AMIGA || !RH.AMIGA.setTurbo) return;
      const v = RH.AMIGA.setTurbo(!RH.AMIGA.turbo);
      RHGEN.log('Amiga turbo floppy: ' + (v ? 'BE — a meghajtó nagy sebességre kapcsol' : 'KI — valós sebesség'));
      RH.toast('Turbo lemez: ' + (v ? 'BE' : 'KI'));
      amiSync();
    });
    amiSync();

    function activeMid0() { return window.__zxOn ? 'zxs' : window.__z81On ? 'zx81' : activeMid; }
    function clickIf(sel) { const b = Q(sel); if (b && !b.disabled) { b.click(); return true; } return false; }
    function needMachine() { RH.toast('Előbb válassz gépet a GÉPVÁLASZTÓBÓL és kapcsolj be (BEKAPCSOLÓ)!'); }
    tRun.addEventListener('click', () => { const mid = activeMid0(); if (!mid) return needMachine(); if (mid === 'amiga') return RH.toast('Az Amiga fut — külön indítás nincs.'); if (!clickIf(mid === 'zxs' ? '#btn-start' : mid === 'zx81' ? '#z81-start' : '#rh-start')) RH.toast('A gép már fut.'); });
    tPause.addEventListener('click', () => { const mid = activeMid0(); if (!mid) return needMachine(); if (mid === 'amiga') return RH.toast('Az Amiga fut — pauza nincs.'); if (!clickIf(mid === 'zxs' ? '#btn-pause' : mid === 'zx81' ? '#z81-pause' : '#rh-pause')) RH.toast('A gép már szünetel.'); });
    tHard.addEventListener('click', () => { const mid = activeMid0(); if (!mid) return needMachine(); if (mid === 'zxs') clickIf('#btn-hard'); else if (mid === 'zx81') clickIf('#z81-boot'); else if (mid === 'amiga') { RH.AMIGA.reset(); RHGEN.log('Amiga: hard reset'); } else RH.toast('Ennél a magnál a RESET szolgál újraindításra.'); });
    tKb.addEventListener('click', () => RH_KB.toggle());
    tSpeed.addEventListener('click', () => {
      if (activeMid0() !== 'zxs') return RH.toast('A sebességváltás csak a ZX Spectrum magnál érhető el.');
      const sp = Q('#speed'); if (!sp) return;
      const order = ['1', '2', '4', '8'];
      sp.value = order[(order.indexOf(sp.value) + 1) % order.length];
      sp.dispatchEvent(new Event('change')); RH.toast('Sebesség: ' + sp.value + '×');
    });

    setInterval(() => {
      const mid = activeMid0();
      tKb.classList.toggle('on', !RH_KB.off);
      const kbi = Q('#ib-kb'); if (kbi) kbi.classList.toggle('joy-on', !RH_KB.off);
      const line = Q('#rh-statusline'); if (!line) return;
      let txt = '—';
      if (mid === 'zxs') {
        txt = (Q('#status') || {}).textContent + ' · ' + ((Q('#fps') || {}).textContent || '0') + ' FPS · ' + ((Q('#frames') || {}).textContent || '0') + ' Kpk · ROM ' + ((Q('#rom-st') || {}).textContent || '?');
        tRun.disabled = !Q('#btn-start') || Q('#btn-start').disabled; tPause.disabled = !Q('#btn-pause') || Q('#btn-pause').disabled; tSpeed.disabled = false;
        const sp = Q('#speed'); if (sp) tSpeed.textContent = 'SEBESSÉG ' + sp.value + '×';
      } else if (mid === 'zx81') {
        txt = ((Q('#z81-status') || {}).textContent || '?') + ' · ROM ' + ((Q('#z81-romst') || {}).textContent || '?');
        tRun.disabled = !Q('#z81-start') || Q('#z81-start').disabled; tPause.disabled = !Q('#z81-pause') || Q('#z81-pause').disabled; tSpeed.disabled = true; tSpeed.textContent = 'SEBESSÉG —';
      } else if (mid === 'amiga') {
        txt = (RH.AMIGA && RH.AMIGA._running) ? 'FUT (SAE) · KS ' + (RH.AMIGA.ksSel === '31' ? '3.1 A1200' : '1.3 A500') + (RH.AMIGA.turbo ? ' · TURBO' : '') : 'SAE indul…';
        tRun.disabled = true; tPause.disabled = true; tSpeed.disabled = true; tSpeed.textContent = 'SEBESSÉG —';
      } else if (mid) {
        txt = ((Q('#rh-status') || {}).textContent || 'Fut') + ' · ' + ((Q('#rh-fps') || {}).textContent || '0') + ' FPS';
        tRun.disabled = !Q('#rh-start') || Q('#rh-start').disabled; tPause.disabled = !Q('#rh-pause') || Q('#rh-pause').disabled; tSpeed.disabled = true; tSpeed.textContent = 'SEBESSÉG —';
      } else { tRun.disabled = true; tPause.disabled = true; tSpeed.disabled = true; tSpeed.textContent = 'SEBESSÉG —'; }
      line.textContent = 'ÁLLAPOT: ' + txt;
      RH_PANEL.pw(!!mid);
    }, 300);
  })();

  let activeMid = null;         // 'c64' stb. vagy 'amiga'
  let core = null;

  /* ---------- fejlesztői pane DOM ---------- */
  const db = Q('#dev .db');
  const dp = document.createElement('div');
  dp.className = 'pane'; dp.id = 'rh-devpane'; dp.hidden = true;
  dp.innerHTML = '<div class="chips" id="rh-chips"></div><div id="rh-groupr"></div><div id="rh-content"></div>';
  db.appendChild(dp);

  function chipsFill(mid) {
    const m = (RetroShell.modules || []).find(x => x.id === mid);
    const c = Q('#rh-chips'); c.innerHTML = '';
    if (m) [['CPU', m.cpu], ['RAM', m.ram], ['Felbontás', m.res[0] + '×' + m.res[1]], ['Szöveg', m.txt], ['Színek', String(m.col)], ['Hang', m.snd]]
      .forEach(p => { const s = document.createElement('span'); s.className = 'pchip'; s.textContent = p[0] + ': ' + p[1]; c.append(s); });
  }

  /* ---------- UI-váltás ---------- */
  function setRhUI(on) {
    Q('#term').hidden = on;
    Q('#rh-wrap').hidden = !on;
    Q('#rh-bar').hidden = !on;
    Q('#crt').classList.toggle('gfx', on);
  }

  /* ---------- Amiga külön út (SAE) ---------- */
  function amigaMount() {
    setRhUI(true);
    let cv = Q('#rh-ami-cv');
    if (cv) cv.remove(); /* v9.3.5: mindig friss tároló — a régi SAE canvas ne halmozódjon */
    cv = document.createElement('div'); cv.id = 'rh-ami-cv'; cv.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center'; Q('#rh-wrap').appendChild(cv);
    Q('#rh-canvas').style.display = 'none';
    RH.AMIGA.boot('rh-ami-cv', m => RHGEN.log('Amiga: ' + m));
    RHGEN.setActive('amiga', null);
    chipsFill('amiga');
    try { document.dispatchEvent(new CustomEvent('rh-core', { detail: { id: 'amiga', on: true } })); } catch (e) {}
  }
  function amigaUnmount() {
    RH.AMIGA.stop(); /* v9.3.5: futó start-láncot is leállít (generációs jelző) */
    const cv = Q('#rh-ami-cv'); if (cv) cv.remove(); /* zombi canvas/DOM eltakarítása */
    Q('#rh-canvas').style.display = '';
    setRhUI(false);
    try { document.dispatchEvent(new CustomEvent('rh-core', { detail: { id: 'amiga', on: false } })); } catch (e) {}
  }

  /* ---------- regisztráció ---------- */
  function registerCore(mid) {
    RetroShell.register({
      id: mid,
      mount() {
        if (mid === 'amiga') { amigaMount(); return; }
        setRhUI(true);
        Q('#rh-canvas').style.display = '';
        try {
          core = RH.createCore(mid);
          RH.coreOf[mid] = core;
          core.mount(Q('#rh-canvas'));
          RHGEN.log(RHGEN.CFG[mid].n + ': emulátor-mag elindítva (beágyazott ROM)');
        } catch (e) {
          RHGEN.log('HIBA a mag indításakor: ' + (e && e.message || e));
        }
        RHGEN.setActive(mid, null);
        chipsFill(mid);
        try { document.dispatchEvent(new CustomEvent('rh-core', { detail: { id: mid, on: true } })); } catch (e) {}
      },
      unmount() {
        if (mid === 'amiga') { amigaUnmount(); activeMid = null; return; }
        if (core) { try { core.unmount(); } catch (e) {} }
        delete RH.coreOf[mid];
        core = null;
        activeMid = null;
        RHGEN._active = null;
        setRhUI(false);
        try { document.dispatchEvent(new CustomEvent('rh-core', { detail: { id: mid, on: false } })); } catch (e) {}
      },
      reset() { RH.doReset(mid); },
      open() { RH.fileOpen(mid); },
      snap() { if (window.RH_SNAP && RH_SNAP.saveActive()) return; RHGEN.log((RHGEN.CFG[mid] || {}).saveNote || 'Mentés nem elérhető ennél a magnál.'); },
      devPane: '#rh-devpane', devChips: '#rh-chips',
      devTools: RHGEN.TOOLS,
      devOpen(id) { RHGEN.openTool(mid, id); }
    });
  }
  ['c64', 'c128', 'c16', 'ht', 'tvc', 'primo', 'ent', 'amiga'].forEach(registerCore);

  /* ---------- vezérlés: reset / pause / fájl ---------- */
  RH.doReset = function (mid) {
    if (mid === 'amiga') { RH.AMIGA.reset(); RHGEN.log('Amiga: hard reset'); return; }
    const c = RH.coreOf[mid];
    if (c) { try { c.reset(); RHGEN.log('reset'); } catch (e) { RHGEN.log('reset hiba: ' + e.message); } }
  };
  RH.doPause = function () { RHGEN.log('A futás megállítása/indítása a GÉP PANEL ▶ INDÍTÁS / ⏸ PAUZA csempéivel érhető el.'); };

  const rhFile = document.createElement('input');
  rhFile.type = 'file'; rhFile.style.display = 'none';
  document.body.appendChild(rhFile);
  RH.fileOpen = function (mid) {
    if (mid === 'amiga') rhFile.accept = '.adf,.adz,.adf.gz,.hdf,.vhd,.hd0';
    else if (mid === 'c64') rhFile.accept = '.prg,.p00,.t64';
    else if (mid === 'c128') rhFile.accept = '.prg,.p00,.t64,.d64';
    else if (mid === 'primo') rhFile.accept = '.pp,.ptp';
    else if (mid === 'ht') rhFile.accept = '.cmd,.cas,.bas,.txt';
    else if (mid === 'c16') rhFile.accept = '.prg';
    else rhFile.accept = '';
    rhFile.onchange = async () => {
      const f = rhFile.files[0]; if (!f) return;
      try {
        if (mid === 'amiga') { RHGEN.log(RH.AMIGA.insertDisk(f.name, new Uint8Array(await f.arrayBuffer()))); if (window.RH_PANEL) RH_PANEL.flash(/\.(hdf|vhd|hd0)$/i.test(f.name) ? 'hd' : 'df'); }
        else {
          const u8 = new Uint8Array(await f.arrayBuffer());
          const c2 = RH.coreOf[mid];
          RHGEN.log((RHGEN.CFG[mid] || {}).n + ': ' + (c2 ? c2.loadFile(f.name, u8) : 'mag nincs betöltve'));
          if (window.RH_PANEL) RH_PANEL.flash('mgn');
        }
      } catch (e) { RHGEN.log('fájlhiba: ' + e.message); }
    };
    rhFile.click();
  };

  /* ---------- billentyűzet-szinkron (250 ms) ---------- */
  /* RH_KB kapcsoló kezeli (capture fázisban, fent) — itt nincs külön kezelő */
  setInterval(() => {
    let mid = null;
    if (window.__zxOn) mid = 'zxs';
    else if (window.__z81On) mid = 'zx81';
    else if (activeMid) mid = activeMid;
    const rhkb = Q('#rh-kb'), zxkb = Q('#zx-kb'), z81kb = Q('#z81-kb');
    const off = window.RH_KB ? RH_KB.off : false;
    if (mid === 'zxs') { zxkb.hidden = off; z81kb.hidden = true; rhkb.hidden = true; return; }
    if (mid === 'zx81') { z81kb.hidden = off; zxkb.hidden = true; rhkb.hidden = true; return; }
    if (mid && RHGEN.CFG[mid]) {
      if (rhkb.dataset.mid !== mid) { RHGEN.showKeyboard(mid); rhkb.dataset.mid = mid; }
      rhkb.hidden = off;
      zxkb.hidden = true; z81kb.hidden = true;
      return;
    }
    // nincs aktív gép (vagy profil): minden billentyűzet el
    rhkb.hidden = true; zxkb.hidden = true; z81kb.hidden = true;
    if (!mid && rhkb.dataset.mid) rhkb.dataset.mid = '';
  }, 250);

  /* ---------- aktív gép követése a mountból ---------- */
  const origSetActive = RHGEN.setActive;
  RHGEN.setActive = function (mid, prof) { activeMid = mid; RHGEN._active = mid; origSetActive(mid, prof); };

  /* ---------- C16 koordináták (kalibrációig sor-folytonos) ---------- */
  /* C16 koordináták — a KERNAL $E026 (unshifted) és $E067 (shifted) táblái
     szerint; sh = a SHIFT (1,7) lenyomása is kell a betöltéshez */
  RH.c16Coord = function (ch) {
    if (!RH._c16map) {
      RH._c16map = {
        '\n': { r: 0, c: 1 }, ' ': { r: 7, c: 4 },
        A: { r: 1, c: 2 }, B: { r: 3, c: 4 }, C: { r: 2, c: 4 }, D: { r: 2, c: 2 }, E: { r: 1, c: 6 }, F: { r: 2, c: 5 },
        G: { r: 3, c: 2 }, H: { r: 3, c: 5 }, I: { r: 4, c: 1 }, J: { r: 4, c: 2 }, K: { r: 4, c: 5 }, L: { r: 5, c: 2 },
        M: { r: 4, c: 4 }, N: { r: 4, c: 7 }, O: { r: 4, c: 6 }, P: { r: 5, c: 1 }, Q: { r: 7, c: 6 }, R: { r: 2, c: 1 },
        S: { r: 1, c: 5 }, T: { r: 2, c: 6 }, U: { r: 3, c: 6 }, V: { r: 3, c: 7 }, W: { r: 1, c: 1 }, X: { r: 2, c: 7 },
        Y: { r: 3, c: 1 }, Z: { r: 1, c: 4 },
        1: { r: 7, c: 0 }, 2: { r: 7, c: 3 }, 3: { r: 1, c: 0 }, 4: { r: 1, c: 3 }, 5: { r: 2, c: 0 }, 6: { r: 2, c: 3 },
        7: { r: 3, c: 0 }, 8: { r: 3, c: 3 }, 9: { r: 4, c: 0 }, 0: { r: 4, c: 3 },
        '.': { r: 5, c: 4 }, ',': { r: 5, c: 7 }, '-': { r: 5, c: 6 }, '+': { r: 6, c: 6 }, ':': { r: 5, c: 5 },
        ';': { r: 6, c: 2 }, '=': { r: 6, c: 5 }, '/': { r: 6, c: 7 }, '*': { r: 6, c: 1 }, '@': { r: 0, c: 7 }, '£': { r: 0, c: 2 },
        '!': { r: 7, c: 0, sh: 1 }, '"': { r: 7, c: 3, sh: 1 }, '#': { r: 1, c: 0, sh: 1 }, '$': { r: 1, c: 3, sh: 1 },
        '%': { r: 2, c: 0, sh: 1 }, '&': { r: 2, c: 3, sh: 1 }, "'": { r: 3, c: 0, sh: 1 }, '(': { r: 3, c: 3, sh: 1 },
        ')': { r: 4, c: 0, sh: 1 }, '?': { r: 6, c: 7, sh: 1 }, '<': { r: 5, c: 7, sh: 1 }, '>': { r: 5, c: 4, sh: 1 },
        '[': { r: 5, c: 5, sh: 1 }, ']': { r: 6, c: 2, sh: 1 }, '_': { r: 5, c: 6, sh: 1 }
      };
    }
    if (ch === '\n') return RH._c16map['\n'];
    if (ch === ' ') return RH._c16map[' '];
    return RH._c16map[String(ch).toUpperCase()] || RH._c16map[ch] || null;
  };

  /* ---------- GLOBÁLIS AI-PÁRBESZÉDABLAK (🤖) ----------
     v9.4.23: StoryAlive modellválasztó rutin — szolgáltatónkénti
     maszkolt kulcs (tartós localStorage), élő modellista őszinte
     statikus tartalékkal, kategóriaszűrő, kategóriánkénti teszt.
     v9.4.25: kedvenc modellek (★ gomb, kedvencek előre,
     „csak kedvencek” szűrő, tartós localStorage).
     Az ablak minden fölött nyílik (z-index a CSS-ben). */
  window.RHAIopen = function () {
    let modal = Q('#rh-ai-modal');
    if (modal) { modal.remove(); return; }
    const c = AI.cfgOf(AI.prov);
    let detailed = (c.fb || []).map(id => ({ id: id, cats: AI.classify(id) }));

    const provSel = document.createElement('select'); provSel.style.flex = '1';
    AI.PRESETS.forEach(p => {
      const o = document.createElement('option'); o.value = p.id; o.textContent = p.n;
      if (p.id === AI.prov) o.selected = true; provSel.append(o);
    });
    const urlIn = document.createElement('input'); urlIn.type = 'text'; urlIn.style.width = '100%'; urlIn.value = c.base || ''; urlIn.placeholder = 'API-cím (pl. https://api.openai.com/v1)';
    const keyIn = document.createElement('input'); keyIn.type = 'password'; keyIn.autocomplete = 'off';
    keyIn.style.flex = '1'; keyIn.value = c.key || ''; keyIn.placeholder = 'API-kulcs';
    const keyEye = document.createElement('button'); keyEye.type = 'button'; keyEye.textContent = '👁';
    keyEye.title = 'Kulcs megjelenítése / elrejtése';
    keyEye.onclick = () => { keyIn.type = keyIn.type === 'password' ? 'text' : 'password'; };
    const catSel = document.createElement('select');
    [['', 'Minden kategória'], ['szoveg', 'Szöveg'], ['kod', 'Kód'], ['kep', 'Kép'], ['latas', 'Látás']]
      .forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; catSel.append(o); });
    const searchIn = document.createElement('input'); searchIn.type = 'text';
    searchIn.placeholder = '🔎 modellkereső (névrészlet)'; searchIn.style.flex = '1';
    const modelSel = document.createElement('select'); modelSel.style.flex = '1'; modelSel.size = 6;
    const modelIn = document.createElement('input'); modelIn.type = 'text'; modelIn.value = c.model || '';
    modelIn.placeholder = 'modellnév (kézzel is beírható)'; modelIn.style.flex = '1';
    const favBtn = document.createElement('button'); favBtn.type = 'button';
    favBtn.title = 'Kedvencnek jelölés / jelölés levétele (szolgáltatónként mentve)';
    const favOnly = document.createElement('input'); favOnly.type = 'checkbox';
    const remember = document.createElement('input'); remember.type = 'checkbox'; remember.checked = true;
    const night = document.createElement('input'); night.type = 'checkbox'; night.checked = AI.night;
    const info = document.createElement('div'); info.className = 'help'; info.textContent = 'Aktív: ' + c.n;
    const testOut = document.createElement('div'); testOut.className = 'rh-ai-log'; testOut.textContent = '';

    function starRefresh() {
      const f = AI.isFav(provSel.value, modelIn.value.trim());
      favBtn.textContent = f ? '★ Kedvenc' : '☆ Kedvenc';
    }
    function fillModels() {
      const cat = catSel.value;
      const list = AI.filterModels(detailed, searchIn.value, cat,
        { prov: provSel.value, favOnly: favOnly.checked });
      modelSel.innerHTML = '';
      list.forEach(d => {
        const o = document.createElement('option'); o.value = d.id;
        o.textContent = (AI.isFav(provSel.value, d.id) ? '★ ' : '') + d.id +
          '  [' + d.cats.map(x => AI.CAT_LABEL[x] || x).join(', ') + ']';
        if (d.id === modelIn.value) o.selected = true;
        modelSel.append(o);
      });
      starRefresh();
      return list.length;
    }
    fillModels();
    searchIn.addEventListener('input', () => {
      info.textContent = 'Találat: ' + fillModels() + ' modell';
    });
    catSel.addEventListener('change', () => {
      info.textContent = 'Szűrt modellek: ' + fillModels() + ' db' +
        (catSel.value ? ' (' + AI.CAT_LABEL[catSel.value] + ')' : '');
    });
    favOnly.addEventListener('change', () => {
      const n = fillModels();
      info.textContent = favOnly.checked
        ? 'Csak kedvencek: ' + n + ' modell (' + AI.favsOf(provSel.value).length + ' csillagozott ennél a szolgáltatónál)'
        : 'Minden modell: ' + n + ' db (kedvencek elöl)';
    });
    favBtn.onclick = () => {
      const m = modelIn.value.trim();
      if (!m) { info.textContent = 'Előbb válassz vagy írj be egy modellnevet a csillagozáshoz.'; return; }
      const on = AI.toggleFav(provSel.value, m);
      fillModels();
      info.textContent = (on ? '★ Kedvencnek jelölve: ' : '☆ Kedvenc-jelölés levéve: ') + m +
        ' (' + AI.favsOf(provSel.value).length + ' kedvenc ennél a szolgáltatónál)';
    };
    modelIn.addEventListener('input', starRefresh);
    modelSel.addEventListener('change', () => { modelIn.value = modelSel.value; starRefresh(); });

    function applyProv() {
      const cc = AI.cfgOf(provSel.value);
      urlIn.value = cc.base || ''; keyIn.value = cc.key || ''; modelIn.value = cc.model || '';
      detailed = (cc.fb || []).map(id => ({ id: id, cats: AI.classify(id) }));
      fillModels();
      info.textContent = 'Aktív: ' + cc.n + ' — statikus tartaléklista (' + detailed.length +
        ' modell); az élő listához: ⟳ Modellek';
    }
    provSel.addEventListener('change', applyProv);

    function save() {
      AI.setCfg(provSel.value, { base: urlIn.value.trim(), key: remember.checked ? keyIn.value : '', model: modelIn.value.trim() });
      AI.prov = provSel.value;
      AI.night = night.checked;
      if (AI.persist) AI.persist();
      info.textContent = 'Mentve. Aktív: ' + AI.cfgOf(AI.prov).n + ' / ' + AI.cfgOf(AI.prov).model;
      RHGEN.log('AI-szolgáltató mentve: ' + AI.cfgOf(AI.prov).n);
    }

    const modBtn = document.createElement('button'); modBtn.textContent = '⟳ Modellek (élő lista)';
    modBtn.onclick = async () => {
      save();
      info.textContent = 'Élő modelllista lekérése…';
      const r = await AI.listModels();
      detailed = r.detailed;
      const shown = fillModels();
      if (r.live) {
        info.textContent = 'Élő modelllista: ' + r.models.length + ' modell (' + shown + ' látszik a szűrővel)';
        RHGEN.log('modelllista OK (élő): ' + r.models.length + ' modell');
      } else {
        info.textContent = 'HIBA az élő listánál: ' + r.error + ' — statikus tartaléklista látható (' +
          r.models.length + ' modell), a modellnév kézzel is beírható.';
        RHGEN.log('modelllista hiba: ' + r.error + ' (statikus tartalék)');
      }
    };

    function testButton(cat) {
      const b = document.createElement('button');
      b.textContent = '🧪 ' + AI.TESTS[cat].label;
      b.onclick = async () => {
        save();
        testOut.textContent = AI.TESTS[cat].label + ' fut (' + AI.cfgOf(AI.prov).n +
          ' / ' + modelIn.value + ')…';
        try {
          const r = await AI.testModel(cat);
          testOut.textContent = '✓ ' + r.label + ' OK — ' + r.detail;
          if (r.image) {
            const im = document.createElement('img');
            im.src = r.image; im.alt = 'Képteszt eredménye';
            im.style.cssText = 'max-width:220px;display:block;margin-top:6px';
            testOut.appendChild(im);
          }
        } catch (e) {
          testOut.textContent = '✗ ' + AI.TESTS[cat].label + ' HIBA: ' + e.message;
        }
      };
      return b;
    }

    const box = document.createElement('div'); box.className = 'box';
    box.innerHTML = '<h3>🤖 RETROHUB AI — modellválasztó</h3>';
    const r1 = document.createElement('div'); r1.className = 'row'; r1.append(provSel);
    const r2 = document.createElement('div'); r2.className = 'row'; r2.append(urlIn);
    const r3 = document.createElement('div'); r3.className = 'row'; r3.append(keyIn, keyEye);
    const r4 = document.createElement('div'); r4.className = 'row'; r4.append(catSel, searchIn, modBtn);
    const r4b = document.createElement('div'); r4b.className = 'row'; r4b.append(modelSel);
    const r4c = document.createElement('div'); r4c.className = 'row'; r4c.append(modelIn, favBtn);
    const r5 = document.createElement('div'); r5.className = 'row';
    const lab0 = document.createElement('label'); lab0.append(favOnly, ' ★ csak kedvencek');
    const lab1 = document.createElement('label'); lab1.append(remember, ' kulcs megjegyzése');
    const lab2 = document.createElement('label'); lab2.append(night, ' 🌙 éjszakai mód (tartalék-lánc)');
    r5.append(lab0, lab1, lab2);
    const rT = document.createElement('div'); rT.className = 'btn-row';
    rT.append(testButton('szoveg'), testButton('kod'), testButton('kep'), testButton('latas'));
    const r6 = document.createElement('div'); r6.className = 'btn-row';
    const saveBtn = document.createElement('button'); saveBtn.className = 'primary'; saveBtn.textContent = '💾 Mentés és bezárás';
    saveBtn.onclick = () => { save(); modal.remove(); };
    const closeBtn = document.createElement('button'); closeBtn.textContent = 'Bezárás'; closeBtn.onclick = () => modal.remove();
    r6.append(saveBtn, closeBtn);
    box.append(r1, r2, r3, r4, r4b, r4c, r5, rT, testOut, r6, info,
      (() => { const p = document.createElement('p'); p.className = 'help';
        p.textContent = 'Kulcs: maszkolt, csak ebben a böngészőben (localStorage). ' +
          '★ Kedvenc: szolgáltatónként mentve, a listában elöl. ' +
          'Élő lista hibájánál: hibaüzenet + statikus tartalék, kézi modellnév megy. ' +
          'Ollama: OLLAMA_ORIGINS=* ollama serve; LM Studio: CORS.';
        return p; })());
    modal = document.createElement('div'); modal.id = 'rh-ai-modal';
    modal.appendChild(box);
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
  };
  Q('#rh-aibtn').addEventListener('click', () => RHAIopen());

})();

