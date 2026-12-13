#!/usr/bin/env python3
"""ZEsarUX bizonyítás a vazak-szimulator.js három vázához:
alapértelmezett és eltérő paraméterezés mérete/sorai Node-ból,
majd mindhárom játék futtatása emulátorban (címképernyő -> gomb ->
játék közbeni állapot), DFILE-ellenőrzés és képernyőkép."""
import os
import subprocess
import sys
import time

BASE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.expanduser('~/workspace/retrohub-review/screenshots')
sys.path.insert(0, os.path.expanduser('~/workspace/zx81-muse-entry-v2'))
import harness
harness.PORT = 10131  # ne utkozzon masik ugynok emulatoraval (alap: 10099)
from harness import Emu

CHAR = {0: ' ', 11: '"', 13: '$', 14: ':', 15: '?', 16: '(', 17: ')',
        18: '>', 19: '<', 20: '=', 21: '+', 22: '-', 23: '*', 24: '/',
        25: ';', 26: ',', 27: '.'}
for i in range(10):
    CHAR[28 + i] = str(i)
for i in range(26):
    CHAR[38 + i] = chr(ord('A') + i)


def generate():
    js = r'''
const fs = require("fs");
const v = require(process.argv[1] + "/vazak-szimulator.js");
const cases = {
  autos: [{}, {title:"ÉJSZAKAI FUTAM!", speed:7, difficulty:5,
               roadWidth:7, distance:900, car:"A", obstacle:"X"}],
  vonatos: [{}, {title:"GYORS VONAT", stations:6, maxSpeed:12,
                 difficulty:5, train:"="}],
  repulos: [{}, {title:"VIHAROS LESZÁLLÁS", distance:700, wind:5, plane:"+"}]
};
for (const [k, [a, b]] of Object.entries(cases)) {
  [a, b].forEach((p, i) => {
    const r = v[k](p);
    console.log(k, i ? "alt" : "alap", r.size + " bajt", r.lines + " sor",
                JSON.stringify(r.params));
    if (!i) fs.writeFileSync("/tmp/vazak-" + k + ".p", r.bytes);
  });
}'''
    out = subprocess.run(['node', '-e', js, BASE], capture_output=True,
                         text=True, check=True)
    print(out.stdout)


def read_mem(emu, addr, length):
    out = emu.cmd(f'read-memory {addr} {length}')
    hexstr = ''.join(c for c in out.split('command>')[0]
                     if c in '0123456789abcdefABCDEF')
    return [int(hexstr[i:i + 2], 16)
            for i in range(0, len(hexstr) - 1, 2)][:length]


def dfile_text(emu):
    ptr = read_mem(emu, 16396, 2)
    data = read_mem(emu, ptr[0] + 256 * ptr[1], 793)
    rows = []
    for r in range(24):
        row = data[1 + r * 33:1 + r * 33 + 32]
        rows.append(''.join(CHAR.get(c - 128, '?') if c >= 128
                            else CHAR.get(c, '?') for c in row))
    return rows


def shot(emu, name):
    from PIL import Image
    best = None
    for i in range(3):
        bmp = f'/tmp/vazak-shot{i}.bmp'
        emu.screenshot(bmp)
        time.sleep(0.35)
        img = Image.open(bmp).convert('RGB')
        score = sum(1 for p in img.getdata() if p[0] > 200)
        if best is None or score > best[0]:
            best = (score, img)
        os.remove(bmp)
    path = os.path.join(SHOTS, name)
    best[1].save(path)
    print('kepernyokep:', path)


def press(emu, ch, ms=150, wait=0.5):
    emu.cmd(f'send-keys-ascii {ms} {ord(ch)}')
    time.sleep(wait)


def check(name, rows, needles):
    text = '\n'.join(rows)
    print(f'=== {name} DFILE ===')
    for row in rows:
        if row.strip():
            print('|' + row + '|')
    for n in needles:
        assert n in text, f'{name}: hianyzik: {n!r}'
    for bad in ('UTKOZES', 'TULFUTOTTAL', 'LEZUHANTAL'):
        assert bad not in text, f'{name}: varatlan vege: {bad}'
    print(name, 'OK')


def run(name, play, needles, speed=300):
    # 300% : a BASIC SLOW modban kepkockankent ~1 mp, igy latszik a mozgas
    emu = Emu(f'/tmp/vazak-{name}.p', speed=speed)
    try:
        time.sleep(2.0)
        rows = dfile_text(emu)
        assert 'NYOMJ EGY GOMBOT' in '\n'.join(rows), rows
        print(name, 'cimkepernyo OK')
        # nem szokoz: a ZEsarUX ASCII-szokoz SHIFT+SPACE = BREAK ZX81-en
        press(emu, 'A', ms=200, wait=0.8)
        play(emu)
        rows = dfile_text(emu)
        shot(emu, f'vazak-{name}.png')
        check(name, rows, needles)
    finally:
        emu.close()


def play_autos(emu):
    time.sleep(2.0)
    press(emu, '5', wait=0.7)
    press(emu, '8', wait=0.7)
    press(emu, '7', wait=1.0)


def play_vonatos(emu):
    press(emu, '8', ms=2500, wait=0.6)   # gyorsitas tartott gombbal
    press(emu, '5', ms=300, wait=0.6)    # kis fekezes


def play_repulos(emu):
    time.sleep(1.0)
    press(emu, '7', wait=0.6)
    press(emu, '7', wait=0.6)
    press(emu, '8', wait=1.0)


if __name__ == '__main__':
    generate()
    run('autos', play_autos, ['SEB', 'TAV', 'I', 'O'])
    run('vonatos', play_vonatos, ['ALLOMAS', 'SEB', 'TAV', 'FEKTAV', 'TTT'])
    run('repulos', play_repulos, ['MAG', 'SEB', 'TAV', '-->', '===='])
    print('MINDHAROM VAZ OK')
