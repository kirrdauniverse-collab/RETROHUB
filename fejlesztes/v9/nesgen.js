/* RETROHUB NES generator: C64-inspired 6502 skeletons with original iNES/CHR data. */
(function () {
  'use strict';

  var base = typeof module !== 'undefined' && module.exports ? require('./c64gen.js') : window.RHC64;
  var ORG = 0x8000;
  var PRG_SIZE = 0x8000;
  var CHR_SIZE = 0x2000;

  function clampInt(v, def, min, max) {
    v = parseInt(v, 10);
    if (isNaN(v)) v = def;
    return Math.max(min, Math.min(max, v));
  }
  function cleanText(v, def, max) {
    var s = String(v == null ? def : v).toUpperCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Z0-9 .,:;!?()+\-*\/]/g, ' ').replace(/\s+/g, ' ').trim();
    return (s || def).slice(0, max || 32);
  }
  function hex(v, n) {
    var s = (v >>> 0).toString(16).toUpperCase();
    while (s.length < (n || 4)) s = '0' + s;
    return '$' + s;
  }
  function assemble(src, org) { return base.assemble(src, org == null ? ORG : org); }

  var FONT = {
    'A':['.###.','#...#','#...#','#####','#...#','#...#','#...#'],
    'B':['####.','#...#','#...#','####.','#...#','#...#','####.'],
    'C':['.###.','#...#','#....','#....','#....','#...#','.###.'],
    'D':['####.','#...#','#...#','#...#','#...#','#...#','####.'],
    'E':['#####','#....','#....','####.','#....','#....','#####'],
    'F':['#####','#....','#....','####.','#....','#....','#....'],
    'G':['.###.','#...#','#....','#.###','#...#','#...#','.###.'],
    'H':['#...#','#...#','#...#','#####','#...#','#...#','#...#'],
    'I':['.###.','..#..','..#..','..#..','..#..','..#..','.###.'],
    'J':['..###','...#.','...#.','...#.','#..#.','#..#.','.##..'],
    'K':['#...#','#..#.','#.#..','##...','#.#..','#..#.','#...#'],
    'L':['#....','#....','#....','#....','#....','#....','#####'],
    'M':['#...#','##.##','#.#.#','#.#.#','#...#','#...#','#...#'],
    'N':['#...#','##..#','#.#.#','#..##','#...#','#...#','#...#'],
    'O':['.###.','#...#','#...#','#...#','#...#','#...#','.###.'],
    'P':['####.','#...#','#...#','####.','#....','#....','#....'],
    'Q':['.###.','#...#','#...#','#...#','#.#.#','#..#.','.##.#'],
    'R':['####.','#...#','#...#','####.','#.#..','#..#.','#...#'],
    'S':['.####','#....','#....','.###.','....#','....#','####.'],
    'T':['#####','..#..','..#..','..#..','..#..','..#..','..#..'],
    'U':['#...#','#...#','#...#','#...#','#...#','#...#','.###.'],
    'V':['#...#','#...#','#...#','#...#','#...#','.#.#.','..#..'],
    'W':['#...#','#...#','#...#','#.#.#','#.#.#','##.##','#...#'],
    'X':['#...#','.#.#.','..#..','..#..','..#..','.#.#.','#...#'],
    'Y':['#...#','.#.#.','..#..','..#..','..#..','..#..','..#..'],
    'Z':['#####','....#','...#.','..#..','.#...','#....','#####'],
    '0':['.###.','#...#','#..##','#.#.#','##..#','#...#','.###.'],
    '1':['..#..','.##..','..#..','..#..','..#..','..#..','.###.'],
    '2':['.###.','#...#','....#','...#.','..#..','.#...','#####'],
    '3':['####.','....#','....#','.###.','....#','....#','####.'],
    '4':['...#.','..##.','.#.#.','#..#.','#####','...#.','...#.'],
    '5':['#####','#....','####.','....#','....#','#...#','.###.'],
    '6':['..##.','.#...','#....','####.','#...#','#...#','.###.'],
    '7':['#####','....#','...#.','..#..','.#...','.#...','.#...'],
    '8':['.###.','#...#','#...#','.###.','#...#','#...#','.###.'],
    '9':['.###.','#...#','#...#','.####','....#','...#.','.##..'],
    '-':['.....','.....','.....','#####','.....','.....','.....'],
    ':':['.....','.##..','.##..','.....','.##..','.##..','.....'],
    '.':['.....','.....','.....','.....','.....','.##..','.##..'],
    '!':['..#..','..#..','..#..','..#..','..#..','.....','..#..'],
    '?':['.###.','#...#','....#','...#.','..#..','.....','..#..'],
    '/':['....#','...#.','...#.','..#..','.#...','.#...','#....'],
    '+':['.....','..#..','..#..','#####','..#..','..#..','.....'],
    '=':['.....','.....','#####','.....','#####','.....','.....']
  };

  function tileBytes(color, rows) {
    var lo = [], hi = [];
    for (var y = 0; y < 8; y++) {
      var bits = rows ? (rows[y] || 0) : (color ? 0xFF : 0), l = 0, h = 0;
      for (var x = 0; x < 8; x++) {
        if (bits & (0x80 >> x)) {
          if (color & 1) l |= 0x80 >> x;
          if (color & 2) h |= 0x80 >> x;
        }
      }
      lo.push(l); hi.push(h);
    }
    return lo.concat(hi);
  }
  function glyphRows(ch) {
    var g = FONT[ch] || FONT['?'], rows = [0];
    for (var y = 0; y < 7; y++) {
      var bits = 0;
      for (var x = 0; x < 5; x++) if (g[y][x] === '#') bits |= 0x40 >> x;
      rows.push(bits);
    }
    rows.push(0);
    return rows;
  }
  function makeChr() {
    var chr = new Uint8Array(CHR_SIZE), tiles = [];
    function put(index, data) { tiles[index] = data; }
    put(0, tileBytes(0));
    put(1, tileBytes(1));
    put(2, tileBytes(2, [0,0,0,0x18,0x18,0,0,0]));
    put(3, tileBytes(3, [0x18,0x3C,0x7E,0xFF,0x7E,0x3C,0x18,0]));
    put(4, tileBytes(3, [0x18,0x3C,0x7E,0x5A,0x7E,0x3C,0x18,0]));
    put(5, tileBytes(2, [0,0x18,0x3C,0x3C,0x18,0,0,0]));
    put(6, tileBytes(1, [0,0,0xFF,0xFF,0xFF,0xFF,0,0]));
    put(7, tileBytes(1)); put(8, tileBytes(2)); put(9, tileBytes(3));
    for (var c = 32; c <= 90; c++) {
      var ch = String.fromCharCode(c);
      put(16 + c - 32, tileBytes(1, glyphRows(ch)));
    }
    tiles.forEach(function (data, index) {
      if (data) chr.set(data, index * 16);
    });
    return chr;
  }
  function textTile(ch) {
    var code = ch.toUpperCase().charCodeAt(0);
    return code >= 32 && code <= 90 ? 16 + code - 32 : 0;
  }
  function textLines(text, x, y) {
    var out = [], clean = cleanText(text, '', 64);
    for (var i = 0; i < clean.length; i++) {
      out.push('        lda #' + (x + i), '        sta tx',
        '        lda #' + y, '        sta ty',
        '        lda #' + textTile(clean[i]), '        sta tile_value',
        '        jsr put_tile');
    }
    return out.join('\n');
  }
  function putTile(x, y, tile) {
    return ['        lda #' + x, '        sta tx',
      '        lda #' + y, '        sta ty',
      '        lda #' + tile, '        sta tile_value',
      '        jsr put_tile'].join('\n');
  }
  function db(label, values, per) {
    var lines = [], size = per || 16;
    for (var i = 0; i < values.length; i += size)
      lines.push('        db ' + values.slice(i, i + size).join(','));
    return (label ? label + ':\n' : '') + lines.join('\n');
  }
  function rowTable(baseAddress, count, stride) {
    var lo = [], hi = [];
    for (var i = 0; i < count; i++) {
      var a = baseAddress + i * stride;
      lo.push(a & 0xFF); hi.push((a >> 8) & 0xFF);
    }
    return { lo: lo, hi: hi };
  }

  var ZP = [
    ['ptr', '$10'], ['tx', '$12'], ['ty', '$13'], ['tile_value', '$14'],
    ['input_bits', '$15'], ['map_x', '$16'], ['map_y', '$17'],
    ['map_ptr', '$18'], ['map_value', '$1A'], ['player_x', '$1B'],
    ['player_y', '$1C'], ['old_x', '$1D'], ['old_y', '$1E'],
    ['player_drawn', '$1F'], ['score', '$20'], ['game_state', '$21'],
    ['screen_ptr', '$22'], ['paint_x', '$24'], ['paint_y', '$25'],
    ['paint_oldx', '$26'], ['paint_oldy', '$27'], ['paint_color', '$28'],
    ['paint_steps', '$29'], ['paint_dx', '$2A'], ['paint_dy', '$2B'],
    ['paint_signx', '$2C'], ['paint_signy', '$2D'],
    ['try_x', '$2E'], ['try_y', '$2F']
  ];
  function zpDefinitions() { return ZP.map(function (z) { return z[0] + ' = ' + z[1]; }).join('\n'); }

  function engineAsm() {
    var screen = rowTable(0x2000, 30, 32), palette = [];
    var colors = [0x0F, 0x30, 0x16, 0x27];
    for (var i = 0; i < 32; i++) palette.push(colors[i & 3]);
    return [
      zpDefinitions(),
      'reset:',
      '        sei', '        cld', '        ldx #$ff', '        txs',
      '        jsr ppu_init', '        jsr game_init',
      'game_loop:',
      '        jsr wait_vbl', '        jsr read_input',
      '        lda game_state', '        bne game_end',
      '        jsr game_step', '        jmp game_loop',
      'game_end:',
      '        jsr read_input', '        lda input_bits', '        and #$10',
      '        beq game_end', '        jmp reset',
      'nmi_handler: rti', 'irq_handler: rti',
      'ppu_init:',
      '        lda #0', '        sta $2000',
      '        lda #$06', '        sta $2001',
      '        jsr clear_screen',
      '        lda #$3f', '        sta $2006', '        lda #0', '        sta $2006',
      '        ldx #32',
      'palette_loop:',
      '        lda palette_data,x', '        sta $2007', '        dex', '        bne palette_loop',
      '        rts',
      'clear_screen:',
      '        lda #$20', '        sta $2006', '        lda #0', '        sta $2006',
      '        ldy #30',
      'clear_row:',
      '        ldx #32',
      'clear_col:',
      '        lda #0', '        sta $2007', '        dex', '        bne clear_col',
      '        dey', '        bne clear_row', '        rts',
      'wait_vbl:',
      '        lda $2002', '        bpl wait_vbl',
      'wait_vbl_clear:',
      '        lda $2002', '        bmi wait_vbl_clear', '        rts',
      'read_input:',
      '        lda #1', '        sta $4016', '        lda #0', '        sta $4016',
      '        lda #0', '        sta input_bits', '        ldx #8',
      'read_loop:',
      '        lda $4016', '        lsr a', '        rol input_bits',
      '        dex', '        bne read_loop', '        rts',
      'put_tile:',
      '        jsr screen_addr',
      '        lda screen_ptr+1', '        sta $2006',
      '        lda screen_ptr', '        sta $2006',
      '        lda tile_value', '        sta $2007', '        rts',
      'screen_addr:',
      '        ldx ty',
      '        lda screen_row_lo,x', '        sta screen_ptr',
      '        lda screen_row_hi,x', '        sta screen_ptr+1',
      '        lda tx', '        clc', '        adc screen_ptr', '        sta screen_ptr',
      '        bcc screen_addr_ok', '        inc screen_ptr+1',
      'screen_addr_ok: rts',
      'screen_row_lo:\n' + db('', screen.lo, 16),
      'screen_row_hi:\n' + db('', screen.hi, 16),
      'palette_data:\n' + db('', palette, 16)
    ].join('\n');
  }

  function mapRows() {
    return [
      '################',
      '# .............#',
      '#..####..####..#',
      '#..#........#..#',
      '#..#..####..#..#',
      '#.....#..#.....#',
      '###..#..#..#####',
      '#....#..#......#',
      '#..###..###..#.#',
      '#..#........#..#',
      '#..#..####..#..#',
      '#..#........#..#',
      '#..####..####..#',
      '#.............E#',
      '################'
    ];
  }
  function mapInfo() {
    var rows = mapRows(), values = [], dots = 0;
    if (rows.length !== 15 || rows.some(function (r) { return r.length !== 16; }))
      throw new Error('NES labirintus térkép mérete hibás');
    rows.forEach(function (row, y) {
      for (var x = 0; x < 16; x++) {
        var ch = row[x], tile = ch === '#' ? 1 : ch === '.' ? 2 : ch === 'E' ? 3 : 0;
        if (ch === '.') dots++;
        values.push(tile);
      }
    });
    return { rows: rows, values: values, dots: dots };
  }
  function mapDataAsm(info) { return db('map_data', info.values, 16); }
  function mapRowsAsm(info) {
    var rows = rowTable(0x0200, 16, 16);
    return 'map_row_lo:\n' + db('', rows.lo, 16) +
      '\nmap_row_hi:\n' + db('', rows.hi, 16);
  }
  function copyMapAsm(info) {
    var out = ['copy_map:'];
    info.values.forEach(function (_, i) {
      out.push('        lda map_data+' + i, '        sta ' + hex(0x0200 + i));
    });
    out.push('        rts');
    return out.join('\n');
  }
  function drawMapAsm(info, p) {
    var out = ['draw_static:'], title = cleanText(p && p.title, 'LABIRINTUS', 16);
    out.push(textLines('RETROHUB NES', 10, 1));
    out.push(textLines(title, 12, 3));
    info.values.forEach(function (tile, i) {
      var x = i % 16 + 8, y = Math.floor(i / 16) + 7;
      out.push(putTile(x, y, tile));
    });
    out.push(textLines('IRANY: NES VEZERLO', 5, 24));
    out.push(textLines('PONT GYUJTES ES KIJARAT', 3, 26));
    out.push('        rts');
    return out.join('\n');
  }
  function mazeHelpers(info, p) {
    return [
      'game_init:',
      '        lda #0', '        sta score', '        sta game_state', '        sta player_drawn',
      '        lda #1', '        sta player_x', '        sta player_y',
      '        sta old_x', '        sta old_y',
      '        jsr copy_map', '        jsr draw_static', '        jsr draw_player', '        rts',
      'map_addr:',
      '        ldx map_y',
      '        lda map_row_lo,x', '        sta map_ptr',
      '        lda map_row_hi,x', '        sta map_ptr+1',
      '        lda map_x', '        clc', '        adc map_ptr', '        sta map_ptr',
      '        bcc map_addr_ok', '        inc map_ptr+1',
      'map_addr_ok: rts',
      'map_get:',
      '        jsr map_addr', '        ldy #0', '        lda (map_ptr),y', '        rts',
      'map_set:',
      '        jsr map_addr', '        ldy #0', '        lda map_value', '        sta (map_ptr),y', '        rts',
      'draw_player:',
      '        lda player_drawn', '        beq dp_new',
      '        lda old_x', '        sta map_x', '        lda old_y', '        sta map_y',
      '        jsr map_get', '        sta tile_value',
      '        lda old_x', '        clc', '        adc #8', '        sta tx',
      '        lda old_y', '        clc', '        adc #7', '        sta ty',
      '        jsr put_tile',
      'dp_new:',
      '        lda player_x', '        sta old_x', '        lda player_y', '        sta old_y',
      '        lda #1', '        sta player_drawn',
      '        lda player_x', '        clc', '        adc #8', '        sta tx',
      '        lda player_y', '        clc', '        adc #7', '        sta ty',
      '        lda #4', '        sta tile_value', '        jsr put_tile', '        rts',
      'game_step:',
      '        lda player_x', '        sta try_x', '        lda player_y', '        sta try_y',
      '        lda input_bits', '        and #$08', '        beq gs_down',
      '        dec try_y', '        jmp gs_try',
      'gs_down:',
      '        lda input_bits', '        and #$04', '        beq gs_left',
      '        inc try_y', '        jmp gs_try',
      'gs_left:',
      '        lda input_bits', '        and #$02', '        beq gs_right',
      '        dec try_x', '        jmp gs_try',
      'gs_right:',
      '        lda input_bits', '        and #$01', '        beq gs_done',
      '        inc try_x',
      'gs_try:',
      '        jsr try_move',
      'gs_done: rts',
      'try_move:',
      '        lda try_x', '        bmi tm_reject', '        cmp #16', '        bcs tm_reject',
      '        lda try_y', '        bmi tm_reject', '        cmp #15', '        bcs tm_reject',
      '        lda try_x', '        sta map_x', '        lda try_y', '        sta map_y',
      '        jsr map_get', '        cmp #1', '        beq tm_reject',
      '        cmp #3', '        beq tm_exit', '        cmp #2', '        bne tm_ok',
      '        lda #0', '        sta map_value', '        jsr map_set', '        inc score',
      '        jmp tm_ok',
      'tm_exit:',
      '        lda score', '        cmp #' + info.dots, '        bne tm_reject',
      '        lda try_x', '        sta player_x', '        lda try_y', '        sta player_y',
      '        jsr draw_player', '        lda #1', '        sta game_state', '        jsr draw_win', '        rts',
      'tm_ok:',
      '        lda try_x', '        sta player_x', '        lda try_y', '        sta player_y',
      '        jsr draw_player', '        rts',
      'tm_reject: rts',
      'draw_win:',
      textLines('PAlya KESZ', 12, 1),
      textLines('START = ÚJRA', 10, 26),
      '        rts'
    ].join('\n');
  }

  function paintHelpers(p) {
    var title = cleanText(p && p.title, 'TILE PAINT', 12);
    return [
      'game_init:',
      '        lda #0', '        sta game_state',
      '        lda #16', '        sta paint_x', '        sta paint_oldx',
      '        lda #15', '        sta paint_y', '        sta paint_oldy',
      '        lda #1', '        sta paint_color',
      '        lda #$1e', '        sta $2001',
      '        jsr clear_screen',
      textLines('RETROHUB NES', 10, 1),
      textLines(title, 12, 3),
      textLines('NYILAK: KURZOR', 7, 24),
      textLines('A: PONT B: VONAL', 5, 26),
      textLines('SELECT: SZIN START: VEGE', 2, 28),
      '        jsr paint_cursor', '        rts',
      'paint_cursor:',
      '        lda #0', '        sta $2003',
      '        lda paint_y', '        asl a', '        asl a', '        asl a', '        sta $2004',
      '        lda #4', '        sta $2004', '        lda #0', '        sta $2004',
      '        lda paint_x', '        asl a', '        asl a', '        asl a', '        sta $2004',
      '        rts',
      'paint_move:',
      '        lda input_bits', '        and #$08', '        beq pm_down',
      '        lda paint_y', '        beq pm_done', '        dec paint_y', '        jmp pm_done',
      'pm_down:',
      '        lda input_bits', '        and #$04', '        beq pm_left',
      '        lda paint_y', '        cmp #29', '        beq pm_done', '        inc paint_y', '        jmp pm_done',
      'pm_left:',
      '        lda input_bits', '        and #$02', '        beq pm_right',
      '        lda paint_x', '        beq pm_done', '        dec paint_x', '        jmp pm_done',
      'pm_right:',
      '        lda input_bits', '        and #$01', '        beq pm_done',
      '        lda paint_x', '        cmp #31', '        beq pm_done', '        inc paint_x',
      'pm_done: rts',
      'paint_line:',
      '        sec', '        lda paint_x', '        sbc paint_oldx', '        sta paint_dx',
      '        bpl pl_dx_ok',
      '        eor #$ff', '        clc', '        adc #1', '        sta paint_dx',
      '        lda #$ff', '        sta paint_signx', '        jmp pl_dy',
      'pl_dx_ok:',
      '        lda paint_dx', '        bne pl_dx_positive',
      '        lda #0', '        sta paint_signx', '        jmp pl_dy',
      'pl_dx_positive:',
      '        lda #1', '        sta paint_signx',
      'pl_dy:',
      '        sec', '        lda paint_y', '        sbc paint_oldy', '        sta paint_dy',
      '        bpl pl_dy_ok',
      '        eor #$ff', '        clc', '        adc #1', '        sta paint_dy',
      '        lda #$ff', '        sta paint_signy', '        jmp pl_max',
      'pl_dy_ok:',
      '        lda paint_dy', '        bne pl_dy_positive',
      '        lda #0', '        sta paint_signy', '        jmp pl_max',
      'pl_dy_positive:',
      '        lda #1', '        sta paint_signy',
      'pl_max:',
      '        lda paint_dx', '        cmp paint_dy', '        bcs pl_use_dx',
      '        lda paint_dy', '        sta paint_steps', '        jmp pl_loop_start',
      'pl_use_dx:',
      '        lda paint_dx', '        sta paint_steps',
      'pl_loop_start:',
      '        lda paint_steps', '        bne pl_loop',
      '        jmp pl_finish',
      'pl_loop:',
      '        lda paint_oldx', '        sta tx', '        lda paint_oldy', '        sta ty',
      '        lda paint_color', '        clc', '        adc #6', '        sta tile_value',
      '        jsr put_tile',
      '        lda paint_oldx', '        clc', '        adc paint_signx', '        sta paint_oldx',
      '        lda paint_oldy', '        clc', '        adc paint_signy', '        sta paint_oldy',
      '        dec paint_steps', '        bne pl_loop',
      'pl_finish:',
      '        lda paint_x', '        sta tx', '        lda paint_y', '        sta ty',
      '        lda paint_color', '        clc', '        adc #6', '        sta tile_value',
      '        jsr put_tile',
      '        lda paint_x', '        sta paint_oldx', '        lda paint_y', '        sta paint_oldy',
      '        rts',
      'game_step:',
      '        jsr paint_move',
      '        lda input_bits', '        and #$20', '        beq ps_no_color',
      '        lda paint_color', '        clc', '        adc #1', '        cmp #4', '        bne ps_color_ok',
      '        lda #1',
      'ps_color_ok:',
      '        sta paint_color',
      'ps_no_color:',
      '        lda input_bits', '        and #$80', '        beq ps_no_point',
      '        lda paint_x', '        sta tx', '        lda paint_y', '        sta ty',
      '        lda paint_color', '        clc', '        adc #6', '        sta tile_value',
      '        jsr put_tile',
      '        lda paint_x', '        sta paint_oldx', '        lda paint_y', '        sta paint_oldy',
      'ps_no_point:',
      '        lda input_bits', '        and #$40', '        beq ps_no_line',
      '        jsr paint_line',
      'ps_no_line:',
      '        lda input_bits', '        and #$10', '        beq ps_cursor',
      '        lda #2', '        sta game_state',
      'ps_cursor:',
      '        jsr paint_cursor', '        rts'
    ].join('\n');
  }

  function buildTemplate(name, p) {
    p = p || {};
    var info = name === 'labirintus_mc' ? mapInfo() : null;
    var body = name === 'labirintus_mc' ? mazeHelpers(info, p) : paintHelpers(p);
    var source = engineAsm() + '\n' + body + '\n' +
      (info ? mapDataAsm(info) + '\n' + mapRowsAsm(info) + '\n' + copyMapAsm(info) + '\n' + drawMapAsm(info, p) : '');
    var assembled = assemble(source, ORG);
    if (assembled.end > 0xFFEA) throw new Error('NES kód túl nagy a vektorokhoz: ' + hex(assembled.end));
    return { source: source, assembled: assembled, info: info };
  }
  function makeINes(assembled, options) {
    options = options || {};
    var prg = new Uint8Array(PRG_SIZE), symbols = assembled.symbols || {};
    prg.set(assembled.bytes, 0);
    function vector(offset, name, fallback) {
      var value = symbols[name] == null ? fallback : symbols[name];
      prg[offset] = value & 0xFF; prg[offset + 1] = (value >> 8) & 0xFF;
    }
    vector(0x7FFA, 'nmi_handler', ORG);
    vector(0x7FFC, 'reset', ORG);
    vector(0x7FFE, 'irq_handler', ORG);
    var header = [0x4E,0x45,0x53,0x1A,2,1,0,0,0,0,0,0,0,0,0,0];
    var chr = makeChr(), rom = new Uint8Array(16 + PRG_SIZE + CHR_SIZE);
    rom.set(header, 0); rom.set(prg, 16); rom.set(chr, 16 + PRG_SIZE);
    return { bytes: rom, rom: rom, nes: rom, prg: prg, chr: chr, size: rom.length,
      mcSize: assembled.bytes.length, kind: 'nes', source: options.source || null,
      symbols: symbols, template: options.template || null,
      proof: { emulator: 'not-run', hardware: 'not-run', nativeConsole: 'not-run' } };
  }
  function build(name, p) {
    var built = buildTemplate(name, p);
    var result = makeINes(built.assembled, { source: built.source, template: name });
    result.asm = built.source;
    result.info = built.info;
    return result;
  }
  function asmToNes(source) {
    var assembled = assemble(source, ORG);
    if (assembled.end > 0xFFEA) throw new Error('Assembly túl nagy a vektorokhoz');
    var result = makeINes(assembled, { source: source });
    result.asm = source;
    return result;
  }

  var TEMPLATES = {
    labirintus_mc: { desc: 'C64-ötletű NES labirintus: pontok, falak, kijárat, tile-grafika és vezérlő', build: function (p) { return build('labirintus_mc', p); } },
    paint_mc: { desc: 'NES tile paint: kurzor sprite, 3 szín, pont és vonal rajzolás', build: function (p) { return build('paint_mc', p); } }
  };
  function resolveTemplate(p) {
    var name = String(p.template || ''), alias = { maze: 'labirintus_mc', labirintus: 'labirintus_mc', paint: 'paint_mc' };
    if (TEMPLATES[name]) return name;
    if (TEMPLATES[name + '_mc']) return name + '_mc';
    return alias[name] || name;
  }
  function extractBlock(text) {
    var m = /```(nes-template|asm|6502|assembly)?\s*\n([\s\S]*?)```/i.exec(text);
    if (m) return { lang: (m[1] || '').toLowerCase(), body: m[2].trim() };
    var t = String(text).trim();
    if (/^\{/.test(t)) return { lang: 'nes-template', body: t };
    if (/\b(lda|sta|jmp|jsr|rts)\b/i.test(t)) return { lang: 'asm', body: t };
    throw new Error('Nincs felismerhető NES kódblokk');
  }
  function compileReply(text) {
    var b = extractBlock(text);
    if (b.lang === 'nes-template' || /^\{/.test(b.body)) {
      var p = JSON.parse(b.body), name = resolveTemplate(p), template = TEMPLATES[name];
      if (!template) throw new Error('Ismeretlen NES sablon: ' + p.template);
      var result = template.build(p); result.template = name; return result;
    }
    return asmToNes(b.body);
  }
  function download(bytes, name) {
    if (typeof document === 'undefined') return 'kész (letöltési út nincs)';
    var blob = new Blob([bytes], { type: 'application/octet-stream' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    return 'letöltve .nes fájlként; NES mag nincs bekötve';
  }
  var SYS = 'You port small RETROHUB game skeletons to the Nintendo NES. Reply with exactly one fenced nes-template JSON block or one complete 6502 asm block. Use original iNES/CHR data, NES PPU/controller registers, and do not claim emulator or hardware proof.';
  function generate(request, opts) {
    opts = opts || {};
    var rounds = Math.max(1, Math.min(5, opts.rounds || 3)), attempt = 0, history = [], prompt = request;
    var chatFn = opts.chatFn || function (prompt, system, history) {
      if (typeof window === 'undefined' || !window.RHAI || !window.RHAI.chat)
        return Promise.reject(new Error('Nincs AI szolgáltató'));
      return window.RHAI.chat(prompt, system, history || []);
    };
    function step() {
      attempt++;
      return chatFn(prompt, SYS, history).then(function (reply) {
        history.push({ role: 'user', content: prompt }, { role: 'assistant', content: reply });
        try {
          var result = compileReply(reply); result.roundsUsed = attempt;
          if (opts.load !== false) result.loaded = download(result.bytes, opts.name || 'RETROHUB-AI.nes');
          return result;
        } catch (e) {
          if (attempt >= rounds) throw new Error('A generálás ' + rounds + ' körben sem sikerült: ' + e.message);
          prompt = 'Fix the NES compiler error: ' + e.message + ' Reply with one complete nes-template or asm block.';
          return step();
        }
      });
    }
    return step();
  }
  function panel(el, row, btn, help, log) {
    var fr = document.createDocumentFragment(), ta = el('textarea'), out = el('div', 'rh-ai-log', 'NES profil: mag nincs; .nes letöltés.');
    var select = el('select'), last = null;
    ta.rows = 3; ta.placeholder = 'Kérés: NES labirintus vagy tile paint';
    Object.keys(TEMPLATES).forEach(function (name) {
      var option = el('option', null, name); option.value = name; select.append(option);
    });
    function downloadLast() { if (last) download(last.bytes, 'RETROHUB-AI.nes'); }
    fr.append(el('h3', null, 'NES AI port'), help('C64-ötletű 6502 vázak, saját iNES/CHR kimenet. Nincs NES emulátor vagy ROM bizonyíték.'), ta, select,
      row(btn('🎮 Generálás', function () {
        if (!ta.value.trim()) return;
        generate(ta.value, { onLog: log }).then(function (r) { last = r; out.textContent = 'Kész: ' + r.size + ' bájt .nes'; })
          .catch(function (e) { out.textContent = 'HIBA: ' + e.message; log(e.message); });
      }), btn('⬇ .nes', downloadLast), btn('🧩 Sablon', function () {
        try { last = TEMPLATES[select.value].build({}); out.textContent = select.value + ': ' + last.size + ' bájt'; }
        catch (e) { out.textContent = 'HIBA: ' + e.message; }
      })), out);
    return fr;
  }

  var api = { ORG: ORG, PRG_SIZE: PRG_SIZE, CHR_SIZE: CHR_SIZE, SYS: SYS, TEMPLATES: TEMPLATES,
    assemble: assemble, makeChr: makeChr, makeINes: makeINes, asmToNes: asmToNes,
    compileReply: compileReply, generate: generate, resolveTemplate: resolveTemplate,
    panel: panel, PROFILE: { id: 'nes', cpu: '2A03/6502 subset', format: 'iNES',
      proof: { emulator: 'not-run', hardware: 'not-run', nativeConsole: 'not-run' } } };
  if (typeof window !== 'undefined') window.RHNESGEN = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
