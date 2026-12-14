#!/usr/bin/env python3
"""ZEsarUX bizonyitas a zxspecgen.js Spectrum vazaihoz + asm/basic taphoz."""
import os, socket, subprocess, time, sys
BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(BASE, '..', '..'))
Z = os.path.expanduser('~/workspace/tools/zesarux/ZEsarUX-13.0/zesarux')
PORT = 10137

class Emu:
    def __init__(self, tap):
        env = dict(os.environ)
        env['LD_LIBRARY_PATH'] = os.path.expanduser('~/workspace/zx81-muse-entry/tools')
        self.proc = subprocess.Popen(
            [Z, '--noconfigfile', '--machine', '48k', '--vo', 'null',
             '--ao', 'null', '--enable-remoteprotocol',
             '--remoteprotocol-port', str(PORT), '--fastautoload',
             '--emulatorspeed', '200', tap],
            env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            cwd=os.path.dirname(Z))
        self.sock = None
        for _ in range(60):
            try:
                self.sock = socket.create_connection(('127.0.0.1', PORT), 2)
                break
            except OSError:
                time.sleep(.2)
        self._read()
    def _read(self, timeout=5):
        self.sock.settimeout(timeout); data = b''
        try:
            while not data.rstrip().endswith(b'command>'):
                c = self.sock.recv(65536)
                if not c: break
                data += c
        except socket.timeout:
            pass
        return data.decode('latin-1', 'replace')
    def cmd(self, c, timeout=5):
        self.sock.sendall((c + '\n').encode()); return self._read(timeout)
    def key(self, ch, wait=1.2):
        self.cmd(f'send-keys-ascii 100 {ord(ch)}'); time.sleep(wait)
    def snap(self, name):
        outdir = os.path.join(ROOT, 'screenshots')
        bmp = os.path.join(outdir, name + '.bmp')
        for _ in range(8):
            self.cmd(f'save-screen {bmp}'); time.sleep(.4)
            self.cmd(f'save-screen {bmp}')
            if os.path.exists(bmp) and os.path.getsize(bmp) > 1000:
                from PIL import Image
                Image.open(bmp).convert('RGB').save(
                    os.path.join(outdir, name + '.png'))
                os.remove(bmp); return True
            time.sleep(.6)
        return False
    def ocr(self, label):
        o = self.cmd('get-ocr')
        print(f'=== {label} ===')
        print('\n'.join(l for l in o.splitlines() if l.strip())[:1200], flush=True)
        return o
    def close(self):
        try: self.cmd('exit-emulator', 2)
        except Exception: pass
        try: self.proc.wait(timeout=5)
        except Exception: self.proc.kill()

def run(name, keys):
    tap = os.path.join(ROOT, 'screenshots', f'spec-{name}.tap')
    emu = Emu(tap)
    try:
        time.sleep(7)
        emu.ocr(name + ' TITLE'); emu.snap(f'spec-{name}-title')
        emu.key(' ', 2.5)
        for k in keys:
            emu.key(k, 1.0)
        time.sleep(1.5)
        emu.ocr(name + ' GAME'); emu.snap(f'spec-{name}-game')
    finally:
        emu.close()
    time.sleep(1)

if __name__ == '__main__':
    jobs = [
        ('labirintus', 'ppppaaaa'),
        ('platform', 'ppppqppp'),
        ('akcio', 'pp oo  '),
        ('kaland', '88t55'),
        ('autos', 'ppooqq'),
        ('repulos', 'qqppaa'),
        ('asm', ''),
    ]
    only = sys.argv[1:] or None
    for name, keys in jobs:
        if only and name not in only: continue
        run(name, keys)
    print('KESZ')
