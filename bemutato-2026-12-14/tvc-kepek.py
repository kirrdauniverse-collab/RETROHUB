#!/usr/bin/env python3
"""Képernyőképek a TVC bemutató játékról tvcsimmel.
Billentyűmátrix (tvcgen.js key_tab/dig_tab):
Q=2,64 A=4,64 O=3,4 P=3,64 SPACE=7,32 ENTER=5,16
1=0,64 2=0,4 3=0,2 4=0,128 5=0,1 6=0,16 7=1,128"""
import os, subprocess

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, 'tvc')
TVCSIM = os.path.expanduser('~/workspace/tvc-muse-entry/harness/tvcsim')
KEYS = {'Q': (2, 64), 'A': (4, 64), 'O': (3, 4), 'P': (3, 64),
        ' ': (7, 32), '\n': (5, 16), '1': (0, 64), '2': (0, 4),
        '3': (0, 2), '4': (0, 128), '5': (0, 1), '6': (0, 16),
        '7': (1, 128)}

lines = []
def shot(frame, name):
    lines.append(f'shot {frame} {name}.ppm')
def key(frame, ch, hold=6):
    row, mask = KEYS[ch]
    lines.append(f'key {frame} {row} {mask}')
    lines.append(f'key {frame + hold} {row} 0')
    return frame + hold + 14  # következő szabad képkocka

shot(30, 'kepernyo-1-betoltes')      # betöltőkép haladásjelzővel
shot(100, 'kepernyo-2-cim')          # címképernyő cél + irányítás
f = key(120, ' ')                    # SPACE: cím -> beállítások
shot(f + 30, 'kepernyo-3-beallitas')
f = key(f + 50, ' ')                 # SPACE: beállítások -> játék
# játék: kurzormozgás és építés (1 ház, 3 farm, 6 út, 7 erőmű, 5 műhely)
for ch in 'PP1PP3AA6PP7AA5':
    f = key(f + 10, ch)
shot(f + 60, 'kepernyo-4-jatek')
frames = f + 90

script = os.path.join(OUT, 'tvcsim-script.txt')
with open(script, 'w') as fh:
    fh.write('\n'.join(lines) + '\n')
print('script:', script, 'frames:', frames)
out = subprocess.run([TVCSIM, 'RETROHUB-BEMUTATO-TVC.cas',
                      'tvcsim-script.txt', str(frames)],
                     cwd=OUT, capture_output=True, text=True)
print(out.stdout, out.stderr)
if out.returncode:
    raise SystemExit(out.returncode)
from PIL import Image
for name in ['kepernyo-1-betoltes', 'kepernyo-2-cim',
             'kepernyo-3-beallitas', 'kepernyo-4-jatek']:
    ppm = os.path.join(OUT, name + '.ppm')
    Image.open(ppm).save(os.path.join(OUT, name + '.png'))
    os.remove(ppm)
    print('snap', name, 'OK')
