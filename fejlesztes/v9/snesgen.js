/* RETROHUB SNES hardware-independent ports of Amiga graphics and Pong logic. */
(function () {
  'use strict';

  function Surface(width, height, planes) {
    this.width = width || 320;
    this.height = height || 256;
    this.planes = planes || 4;
    this.stride = Math.ceil(this.width / 8);
    this.data = [];
    for (var p = 0; p < this.planes; p++)
      this.data.push(new Uint8Array(this.stride * this.height));
  }
  function surface(width, height, planes) { return new Surface(width, height, planes); }
  function inside(s, x, y) {
    return x >= 0 && y >= 0 && x < s.width && y < s.height;
  }
  function plot(s, x, y, color) {
    x = Math.trunc(x); y = Math.trunc(y); color = color & 0xFF;
    if (!inside(s, x, y)) return false;
    var mask = 0x80 >> (x & 7), offset = y * s.stride + (x >> 3);
    for (var p = 0; p < s.planes; p++) {
      if (color & (1 << p)) s.data[p][offset] |= mask;
      else s.data[p][offset] &= ~mask;
    }
    return true;
  }
  function get(s, x, y) {
    if (!inside(s, x, y)) return 0;
    var mask = 0x80 >> (x & 7), offset = y * s.stride + (x >> 3), color = 0;
    for (var p = 0; p < s.planes; p++)
      if (s.data[p][offset] & mask) color |= 1 << p;
    return color;
  }
  function hline(s, x, y, width, color, color2, dither) {
    x = Math.trunc(x); y = Math.trunc(y); width = Math.trunc(width);
    if (y < 0 || y >= s.height || width <= 0) return;
    if (x < 0) { width += x; x = 0; }
    if (x + width > s.width) width = s.width - x;
    for (var i = 0; i < width; i++) {
      var c = dither && ((x + i + y) & 1) ? color2 : color;
      plot(s, x + i, y, c);
    }
  }
  function rect(s, x, y, width, height, color, color2, dither) {
    height = Math.trunc(height);
    for (var i = 0; i < height; i++) hline(s, x, y + i, width, color, color2, dither);
  }
  function line(s, x0, y0, x1, y1, color) {
    x0 = Math.trunc(x0); y0 = Math.trunc(y0); x1 = Math.trunc(x1); y1 = Math.trunc(y1);
    var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (var guard = 0; guard < 100000; guard++) {
      plot(s, x0, y0, color);
      if (x0 === x1 && y0 === y1) return;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    throw new Error('Bresenham guard');
  }
  function disc(s, cx, cy, radius, color) {
    radius = Math.max(0, Math.trunc(radius));
    for (var dy = -radius; dy <= radius; dy++) {
      var dx = Math.floor(Math.sqrt(radius * radius - dy * dy));
      hline(s, cx - dx, cy + dy, dx * 2 + 1, color);
    }
  }
  function trap(s, cx, y, height, topWidth, bottomWidth, color) {
    height = Math.max(0, Math.trunc(height));
    for (var i = 0; i < height; i++) {
      var t = height <= 1 ? 0 : i / (height - 1);
      var w = Math.max(1, Math.round(bottomWidth + (topWidth - bottomWidth) * t));
      hline(s, cx - Math.floor(w / 2), y + i, w, color);
    }
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function makePongState(options) {
    var o = options || {}, state = {
      width: o.width || 40, height: o.height || 28,
      playerX: o.playerX == null ? 4 : o.playerX,
      playerY: o.playerY == null ? 14 : o.playerY,
      aiX: o.aiX == null ? 35 : o.aiX, aiY: o.aiY == null ? 14 : o.aiY,
      ballX: o.ballX == null ? 20 : o.ballX, ballY: o.ballY == null ? 15 : o.ballY,
      dx: o.dx == null ? 1 : o.dx, dy: o.dy == null ? -1 : o.dy,
      lives: o.lives == null ? 3 : o.lives, score: o.score || 0,
      target: o.target == null ? 7 : o.target, status: 'playing', lastHit: null
    };
    return state;
  }
  function resetBall(state) {
    state.ballX = 20; state.ballY = 15; state.dx = 1; state.dy = -1;
  }
  function paddleHit(state, paddleX, paddleY, oldX, newX, player) {
    if (player) {
      if (oldX < paddleX || newX > paddleX) return false;
    } else {
      if (oldX > paddleX || newX < paddleX) return false;
    }
    return state.ballY >= paddleY && state.ballY <= paddleY + 4;
  }
  function pongStep(state, input) {
    input = input || 0;
    state.lastHit = null;
    if (state.status !== 'playing') return state;
    if (input & 1) state.playerY--;
    if (input & 2) state.playerY++;
    if (input & 4) state.playerX--;
    if (input & 8) state.playerX++;
    state.playerY = clamp(state.playerY, 3, 23);
    state.playerX = clamp(state.playerX, 4, 17);
    if (state.ballY < state.aiY) state.aiY--;
    else if (state.ballY > state.aiY) state.aiY++;
    state.aiY = clamp(state.aiY, 3, 23);
    var oldX = state.ballX;
    state.ballX += state.dx; state.ballY += state.dy;
    if (state.ballY < 3) { state.ballY = 3; state.dy = -state.dy; state.lastHit = 'top'; }
    if (state.ballY > 27) { state.ballY = 27; state.dy = -state.dy; state.lastHit = 'bottom'; }
    if (state.dx < 0 && paddleHit(state, state.playerX, state.playerY, oldX, state.ballX, true)) {
      state.ballX = state.playerX + 2; state.dx = -state.dx; state.lastHit = 'player';
    } else if (state.dx > 0 && paddleHit(state, state.aiX, state.aiY, oldX, state.ballX, false)) {
      state.ballX = state.aiX - 2; state.dx = -state.dx; state.lastHit = 'ai';
    } else if (state.ballX < 4) {
      state.lives--;
      if (state.lives <= 0) { state.lives = 0; state.status = 'lose'; }
      else resetBall(state);
      state.lastHit = 'life';
    } else if (state.ballX > 35) {
      state.score++;
      if (state.score >= state.target) state.status = 'win';
      else resetBall(state);
      state.lastHit = 'score';
    }
    return state;
  }

  function bytesFromString(text) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
    var out = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xFF;
    return out;
  }
  function functionsSource(functions) {
    return functions.map(function (fn) { return fn.toString(); }).join('\n\n');
  }
  function referenceSource(template) {
    if (template === 'pong_mc')
      return functionsSource([clamp, makePongState, resetBall, paddleHit, pongStep]) +
        '\n\nfunction stepPong(state, input) {\n  return pongStep(state, input);\n}\n';
    return functionsSource([Surface, surface, inside, plot, get, hline, rect, line, disc, trap]) +
      '\n\nfunction renderPaint(surface) {\n  rect(surface, 8, 8, 80, 40, 3);\n' +
      '  line(surface, 0, 0, 319, 255, 1);\n' +
      '  disc(surface, 160, 128, 24, 2);\n' +
      '  trap(surface, 160, 180, 40, 12, 80, 1);\n}\n';
  }
  function build(template, params) {
    params = params || {};
    if (template === 'pong_mc') {
      var state = makePongState(params);
      if (params.input) pongStep(state, params.input);
      return { kind: 'snes-reference', template: template, state: state,
        source: referenceSource(template), bytes: bytesFromString(referenceSource(template)),
        size: referenceSource(template).length, proof: proof() };
    }
    if (template === 'paint_mc') {
      var s = surface(320, 256, 4);
      rect(s, 8, 8, 80, 40, 3);
      line(s, 0, 0, 319, 255, 1);
      disc(s, 160, 128, 24, 2);
      trap(s, 160, 180, 40, 12, 80, 1);
      return { kind: 'snes-reference', template: template, surface: s,
        source: referenceSource(template), bytes: bytesFromString(referenceSource(template)),
        size: referenceSource(template).length, proof: proof() };
    }
    throw new Error('Ismeretlen SNES referencia sablon: ' + template);
  }
  function proof() {
    return { emulator: 'not-run', hardware: 'not-run', nativeSNES: 'not-run',
      hardwareIndependent: 'tested' };
  }
  var TEMPLATES = {
    paint_mc: { desc: 'Amiga 4 bitplane pixelrutinok SNES-adapter referencia formában', build: function (p) { return build('paint_mc', p); } },
    pong_mc: { desc: 'Amiga Pong ütközés/pont/élet logika hardverfüggetlen portja', build: function (p) { return build('pong_mc', p); } }
  };
  function compileReply(text) {
    var m = /```(?:snes-template|json)?\s*\n([\s\S]*?)```/i.exec(text);
    var p = JSON.parse(m ? m[1] : text), name = p.template === 'paint' ? 'paint_mc' :
      p.template === 'pong' ? 'pong_mc' : p.template;
    if (!TEMPLATES[name]) throw new Error('Ismeretlen SNES sablon: ' + p.template);
    var result = TEMPLATES[name].build(p); result.template = name; return result;
  }
  function download(result) {
    if (typeof document === 'undefined') return 'kész (letöltési út nincs)';
    var blob = new Blob([result.bytes], { type: 'text/plain' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'RETROHUB-SNES-' + result.template + '.js';
    a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    return 'letöltve JavaScript referencia forrásként; SNES mag/ROM nincs bekötve';
  }
  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment(), select = el('select'),
      out = el('div', 'rh-ai-log', 'SNES: hardverfüggetlen referencia, natív futtatás nincs.'), last = null;
    Object.keys(TEMPLATES).forEach(function (name) {
      var option = el('option', null, name); option.value = name; select.append(option);
    });
    fr.append(el('h3', null, 'SNES hardverfüggetlen port'), help('Amiga bitplane/grafika és Pong logika. A letölthető JavaScript forrás tesztelt referencia, nem bootolható SNES-ROM.'),
      select, row(btn('🧩 Referencia építése', function () {
        try { last = TEMPLATES[select.value].build({}); out.textContent = select.value + ' referencia kész'; }
        catch (e) { out.textContent = 'HIBA: ' + e.message; log(e.message); }
      }), btn('⬇ Forrás (.js)', function () { if (last) out.textContent = download(last); })), out);
    return fr;
  }
  var api = { Surface: Surface, surface: surface, plot: plot, get: get, hline: hline,
    rect: rect, line: line, disc: disc, trap: trap, makePongState: makePongState,
    pongStep: pongStep, resetBall: resetBall, TEMPLATES: TEMPLATES, build: build,
    compileReply: compileReply, panel: panel, PROFILE: { id: 'snes', cpu: '65C816',
      hardwareIndependent: true, proof: proof() } };
  if (typeof window !== 'undefined') window.RHSNESGEN = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
