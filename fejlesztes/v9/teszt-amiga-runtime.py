#!/usr/bin/env python3
"""Deterministic ami-sim checks for the Pong and pixel-paint skeletons."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SIM_PATH = ROOT / 'fejlesztes' / 'v9' / 'ami-sim.py'
NODE_PROBE = r"""
const fs = require('fs');
const ami = require('./fejlesztes/v9/amigagen.js');
const name = process.env.AMI_TEMPLATE;
const params = { model: 'a500', title: 'TESZT', autostart: true, speed: 9, target: 3 };
const result = ami.TEMPLATES[name].build(params);
const assembled = ami.assemble(result.source, ami.ORG);
fs.writeFileSync(process.env.AMI_OUT + '.adf', Buffer.from(result.adf));
fs.writeFileSync(process.env.AMI_OUT + '-symbols.json', JSON.stringify(assembled.symbols));
"""

spec = importlib.util.spec_from_file_location('retrohud_ami_sim', str(SIM_PATH))
sim_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sim_module)


def generate(template, directory):
    output = Path(directory) / template
    env = os.environ.copy()
    env['AMI_TEMPLATE'] = template
    env['AMI_OUT'] = str(output)
    subprocess.run(
        ['node', '-e', NODE_PROBE], cwd=ROOT, env=env, check=True,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    return output.with_suffix('.adf').read_bytes(), json.loads(
        Path(str(output) + '-symbols.json').read_text())


def word(sim, symbols, name):
    return sim.rd(symbols[name], 2)


def long_word(sim, symbols, name):
    return sim.rd(symbols[name], 4)


def set_word(sim, symbols, name, value):
    sim.wr(symbols[name], 2, value & 0xFFFF)


def call(sim, symbols, label, return_label):
    sim.a[7] = 0x40000
    sim.wr(0x40000, 4, symbols[return_label])
    sim.pc = symbols[label]
    start = sim.instr
    for _ in range(200000):
        sim.step()
        if sim.pc == symbols[return_label] and sim.instr > start + 1:
            return
    raise AssertionError('no return from ' + label)


def pong_sim(adf):
    sim = sim_module.Sim(adf, [])
    for name in ('sound_on', 'music_on', 'timer_on'):
        set_word(sim, PONG_SYMBOLS, name, 0)
    return sim


def pong_scenario(adf, bx, by, dx, dy, px=4, py=14, ax=35, ay=14,
                  lives=3, score=0):
    sim = pong_sim(adf)
    for name, value in (
            ('pg_bx', bx), ('pg_by', by), ('pg_dx', dx), ('pg_dy', dy),
            ('pg_px', px), ('pg_py', py), ('pg_ax', ax), ('pg_ay', ay),
            ('lives', lives)):
        set_word(sim, PONG_SYMBOLS, name, value)
    sim.wr(PONG_SYMBOLS['score'], 4, score)
    call(sim, PONG_SYMBOLS, 'pg_ball_step', 'pg_loop')
    return sim


def input_bits(adf, symbols, pressed):
    sim = sim_module.Sim(adf, [])
    sim.keyq = []
    sim.joy = 0
    for index in range(128):
        sim.mem[symbols['keystate'] + index] = 0
    for code in pressed:
        sim.mem[symbols['keystate'] + code] = 1
    call(sim, symbols, 'read_input', 'read_input2')
    return sim.d[0] & 0xFFFF


def pixel(sim, x, y, plane):
    address = 0x50000 + plane * 0x2800 + y * 40 + (x >> 3)
    return (sim.mem[address] >> (7 - (x & 7))) & 1


def paint_sim(adf):
    sim = sim_module.Sim(adf, [])
    for plane in range(4):
        start = 0x50000 + plane * 0x2800
        sim.mem[start:start + 0x2800] = bytes(0x2800)
    for name in ('sound_on', 'music_on'):
        set_word(sim, PAINT_SYMBOLS, name, 0)
    return sim


with tempfile.TemporaryDirectory(prefix='retrohud-amiga-runtime-') as directory:
    pong_adf, PONG_SYMBOLS = generate('pong_mc', directory)
    paint_adf, PAINT_SYMBOLS = generate('paint_mc', directory)

    sim = pong_scenario(pong_adf, 5, 15, -1, 0)
    assert word(sim, PONG_SYMBOLS, 'pg_bx') == 6
    assert word(sim, PONG_SYMBOLS, 'pg_dx') == 1
    assert word(sim, PONG_SYMBOLS, 'lives') == 3

    sim = pong_scenario(pong_adf, 7, 15, -1, 0, px=6)
    assert word(sim, PONG_SYMBOLS, 'pg_bx') == 8
    assert word(sim, PONG_SYMBOLS, 'pg_dx') == 1

    sim = pong_scenario(pong_adf, 34, 15, 1, 0)
    assert word(sim, PONG_SYMBOLS, 'pg_bx') == 33
    assert word(sim, PONG_SYMBOLS, 'pg_dx') == 0xFFFF

    sim = pong_scenario(pong_adf, 35, 15, 1, 0, ay=3)
    assert long_word(sim, PONG_SYMBOLS, 'score') == 1
    assert word(sim, PONG_SYMBOLS, 'pg_bx') == 20

    sim = pong_scenario(pong_adf, 35, 15, 1, 0, ay=3, score=2)
    assert sim.d[0] & 0xFFFF == 1
    assert long_word(sim, PONG_SYMBOLS, 'score') == 3

    sim = pong_scenario(pong_adf, 4, 15, -1, 0, px=17, py=3)
    assert word(sim, PONG_SYMBOLS, 'lives') == 2
    assert word(sim, PONG_SYMBOLS, 'pg_bx') == 20

    sim = pong_scenario(pong_adf, 4, 15, -1, 0, px=17, py=3, lives=1)
    assert sim.d[0] & 0xFFFF == 2
    assert word(sim, PONG_SYMBOLS, 'lives') == 0

    sim = pong_scenario(pong_adf, 5, 13, -1, 0)
    assert word(sim, PONG_SYMBOLS, 'pg_dx') == 0xFFFF
    assert word(sim, PONG_SYMBOLS, 'lives') == 3

    codes = sim_module.KEYS
    assert input_bits(pong_adf, PONG_SYMBOLS, [codes['Q'], codes['P']]) == 9
    assert input_bits(pong_adf, PONG_SYMBOLS, [codes['SPACE']]) == 16
    assert input_bits(pong_adf, PONG_SYMBOLS, [codes['ESC']]) == 32
    assert input_bits(pong_adf, PONG_SYMBOLS, [codes['RETURN']]) == 64

    sim = paint_sim(paint_adf)
    set_word(sim, PAINT_SYMBOLS, 'pt_x', 100)
    set_word(sim, PAINT_SYMBOLS, 'pt_y', 100)
    set_word(sim, PAINT_SYMBOLS, 'pt_col', 3)
    call(sim, PAINT_SYMBOLS, 'pt_plot', 'pt_loop')
    assert [pixel(sim, 100, 100, plane) for plane in range(4)] == [1, 1, 0, 0]
    assert pixel(sim, 101, 100, 0) == 0
    assert word(sim, PAINT_SYMBOLS, 'pt_oldx') == 100
    assert word(sim, PAINT_SYMBOLS, 'pt_oldy') == 100

    sim = paint_sim(paint_adf)
    for name, value in (('pt_oldx', 100), ('pt_oldy', 100),
                        ('pt_x', 110), ('pt_y', 100), ('pt_col', 3)):
        set_word(sim, PAINT_SYMBOLS, name, value)
    call(sim, PAINT_SYMBOLS, 'pt_line_draw', 'pt_loop')
    for x in range(100, 111):
        assert [pixel(sim, x, 100, plane) for plane in range(4)] == [1, 1, 0, 0]
    assert pixel(sim, 99, 100, 0) == 0
    assert pixel(sim, 111, 100, 0) == 0
    assert word(sim, PAINT_SYMBOLS, 'pt_oldx') == 110
    assert word(sim, PAINT_SYMBOLS, 'pt_oldy') == 100

    sim = paint_sim(paint_adf)
    set_word(sim, PAINT_SYMBOLS, 'pt_x', -4)
    set_word(sim, PAINT_SYMBOLS, 'pt_y', 300)
    call(sim, PAINT_SYMBOLS, 'pt_clamp_coords', 'pt_loop')
    assert word(sim, PAINT_SYMBOLS, 'pt_x') == 0
    assert word(sim, PAINT_SYMBOLS, 'pt_y') == 255

    sim = paint_sim(paint_adf)
    sim.mem[PAINT_SYMBOLS['keystate'] + codes['3']] = 1
    call(sim, PAINT_SYMBOLS, 'pt_pick_color', 'pt_loop')
    assert word(sim, PAINT_SYMBOLS, 'pt_col') == 3

def run_continuous(adf, keys, frames, observe):
    script = [(frame, sim_module.KEYS[key], duration)
              for frame, key, duration in keys]
    sim = sim_module.Sim(adf, script)
    last_check = 0
    sim.apply_keys()
    while sim.frames < frames and sim.instr < 60000000:
        sim.step()
        if sim.instr - last_check >= 4000:
            last_check = sim.instr
            sim.frames += 1
            sim.apply_keys()
            observe(sim)
    return sim


pong_observed = {'max_px': 4, 'vertical': False, 'ball': False, 'ai': False}


def observe_pong(sim):
    px = word(sim, PONG_SYMBOLS, 'pg_px')
    py = word(sim, PONG_SYMBOLS, 'pg_py')
    bx = word(sim, PONG_SYMBOLS, 'pg_bx')
    by = word(sim, PONG_SYMBOLS, 'pg_by')
    ay = word(sim, PONG_SYMBOLS, 'pg_ay')
    pong_observed['max_px'] = max(pong_observed['max_px'], px)
    pong_observed['vertical'] = pong_observed['vertical'] or py != 14
    pong_observed['ball'] = pong_observed['ball'] or (bx, by) != (20, 15)
    pong_observed['ai'] = pong_observed['ai'] or ay != 14


run_continuous(pong_adf, [(35, 'Q', 8), (55, 'A', 8),
                          (75, 'O', 8), (95, 'P', 8)], 160, observe_pong)
assert pong_observed['max_px'] >= 6
assert pong_observed['vertical']
assert pong_observed['ball']
assert pong_observed['ai']


def color_at(sim, x, y):
    return sum(pixel(sim, x, y, plane) << plane for plane in range(4))


paint_observed = {'max_x': 160, 'colors': set(), 'point': False,
                  'line': False, 'escape': False}


def observe_paint(sim):
    x = word(sim, PAINT_SYMBOLS, 'pt_x')
    old_x = word(sim, PAINT_SYMBOLS, 'pt_oldx')
    old_y = word(sim, PAINT_SYMBOLS, 'pt_oldy')
    color = word(sim, PAINT_SYMBOLS, 'pt_col')
    paint_observed['max_x'] = max(paint_observed['max_x'], x)
    paint_observed['colors'].add(color)
    if old_y == 128 and old_x >= 256 and color_at(sim, old_x, old_y) == 3:
        paint_observed['point'] = True
    if old_y == 128 and old_x >= 300 and color_at(sim, old_x, old_y) == 3:
        paint_observed['line'] = True
    paint_observed['escape'] = paint_observed['escape'] or bool(
        word(sim, PAINT_SYMBOLS, 'pt_in') & 32)


run_continuous(paint_adf, [(35, 'Q', 8), (55, 'P', 8), (75, '3', 5),
                           (85, 'SPACE', 5), (100, 'P', 8),
                           (115, 'RETURN', 5), (135, 'ESC', 5)],
               160, observe_paint)
assert paint_observed['max_x'] >= 256
assert 3 in paint_observed['colors']
assert paint_observed['point']
assert paint_observed['line']
assert paint_observed['escape']

print('AMIGA RUNTIME OK: Pong collisions/scoring/lives/input/main-loop; '
      'paint pixels/lines/clamp/color/main-loop')
