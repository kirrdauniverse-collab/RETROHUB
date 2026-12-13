#!/usr/bin/env python3
"""ZEsarUX test: title, maze generation, movement, solve to win,
then a fresh run left idle until the countdown expires (lose).
Maze is read back from emulator memory (DFILE) and solved with
BFS; keys are sent one step at a time."""
import os
import sys
import time
from collections import deque

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.expanduser('~/workspace/zx81-muse-entry-v2'))
from harness import Emu

PFILE = os.path.join(BASE, 'LABIRINTUS.p')
SHOTS = os.path.join(BASE, 'screenshots')

CHAR = {0: ' ', 14: ':', 15: '?', 21: '+', 22: '-', 26: ',', 27: '.'}
for i in range(10):
    CHAR[28 + i] = str(i)
for i in range(26):
    CHAR[38 + i] = chr(ord('A') + i)


def read_mem(emu, addr, length):
    out = emu.cmd(f'read-memory {addr} {length}')
    hexstr = ''.join(c for c in out.split('command>')[0]
                     if c in '0123456789abcdefABCDEF')
    return [int(hexstr[i:i + 2], 16)
            for i in range(0, len(hexstr) - 1, 2)][:length]


def shot(emu, name):
    # save-screen can catch a half-drawn frame; keep the largest
    # of three captures (a black/partial frame compresses small)
    from PIL import Image
    best = None
    for i in range(3):
        bmp = os.path.join(SHOTS, f'tmp{i}.bmp')
        emu.screenshot(bmp)
        time.sleep(0.35)
        img = Image.open(bmp).convert('RGB')
        score = sum(1 for p in img.getdata() if p[0] > 200)
        if best is None or score > best[0]:
            best = (score, img)
        os.remove(bmp)
    best[1].save(os.path.join(SHOTS, name))


def dfile(emu):
    ptr = read_mem(emu, 16396, 2)
    base = ptr[0] + 256 * ptr[1]
    data = read_mem(emu, base, 793)
    rows = []
    for r in range(24):
        rows.append(data[1 + r * 33:1 + r * 33 + 32])
    return rows


def show(rows):
    for row in rows:
        print('|' + ''.join(
            '#' if c == 136 else
            'O' if c == 180 else
            'E' if c == 170 else
            CHAR.get(c, '?') if c < 128 else
            CHAR.get(c - 128, '?').lower()
            for c in row) + '|')


def press(emu, ch, ms=120, wait=0.45):
    emu.cmd(f'send-keys-ascii {ms} {ord(ch)}')
    time.sleep(wait)


def solve(rows):
    start = exit_ = None
    for r in range(24):
        for c in range(32):
            if rows[r][c] == 180:
                start = (r, c)
            if rows[r][c] == 170:
                exit_ = (r, c)
    assert start and exit_, (start, exit_)
    q = deque([start])
    prev = {start: None}
    while q:
        r, c = q.popleft()
        if (r, c) == exit_:
            break
        for dr, dc, key in ((0, -1, '5'), (1, 0, '6'),
                            (-1, 0, '7'), (0, 1, '8')):
            nr, nc = r + dr, c + dc
            if (nr, nc) not in prev and rows[nr][nc] != 136:
                prev[(nr, nc)] = ((r, c), key)
                q.append((nr, nc))
    assert exit_ in prev, 'no path to exit'
    keys = []
    node = exit_
    while prev[node] is not None:
        node, key = prev[node]
        keys.append(key)
    return ''.join(reversed(keys))


def main():
    os.makedirs(SHOTS, exist_ok=True)
    emu = Emu(PFILE, speed=100)
    try:
        time.sleep(2.5)
        shot(emu, '01-title.png')
        print('=== TITLE ===')
        show(dfile(emu))
        press(emu, ' ', ms=200, wait=1.0)
        rows = dfile(emu)
        print('=== MAZE ===')
        show(rows)
        shot(emu, '02-maze.png')
        keys = solve(rows)
        print(f'solution: {len(keys)} steps: {keys}')
        # first few steps, then movement screenshot
        for k in keys[:6]:
            press(emu, k)
        print('=== AFTER 6 STEPS ===')
        show(dfile(emu))
        shot(emu, '03-movement.png')
        # adaptive: chunked key sending can drop a step, so
        # re-read the player position and re-plan after each chunk
        for attempt in range(60):
            rows_now = dfile(emu)
            msg_now = ''.join(CHAR.get(c - 128, '?') if c >= 128
                              else CHAR.get(c, '?')
                              for c in rows_now[22])
            if 'KIJUTOTTAL' in msg_now:
                break
            assert 'LEJART' not in msg_now, 'timed out while solving'
            plan = solve(rows_now)
            for k in plan[:8]:
                press(emu, k, ms=100, wait=0.17)
        time.sleep(0.5)
        rows = dfile(emu)
        print('=== AFTER SOLUTION ===')
        show(rows)
        shot(emu, '04-win.png')
        hud = ''.join(CHAR.get(c, '?') for c in rows[1])
        msg = ''.join(CHAR.get(c - 128, '?') if c >= 128
                      else CHAR.get(c, '?') for c in rows[22])
        print('HUD:', hud)
        print('MSG:', msg)
        assert 'KIJUTOTTAL' in msg, msg
        print('WIN OK')
    finally:
        emu.close()

    # second run: start, then idle at high speed until time out
    emu = Emu(PFILE, speed=400)
    try:
        time.sleep(1.5)
        press(emu, ' ', ms=200, wait=0.8)
        print('=== TIMEOUT RUN MAZE ===')
        show(dfile(emu))
        for i in range(40):
            time.sleep(1)
            rows = dfile(emu)
            msg = ''.join(CHAR.get(c - 128, '?') if c >= 128
                          else CHAR.get(c, '?') for c in rows[22])
            hud = ''.join(CHAR.get(c, '?') for c in rows[1])
            print(i, hud.strip(), '|', msg.strip())
            if 'LEJART' in msg:
                break
        shot(emu, '05-timeout.png')
        assert 'LEJART' in msg, msg
        print('TIMEOUT OK')
    finally:
        emu.close()


if __name__ == '__main__':
    main()
