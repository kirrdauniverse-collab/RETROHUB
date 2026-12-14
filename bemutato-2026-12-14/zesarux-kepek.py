#!/usr/bin/env python3
"""Képernyőképek a bemutató játékokról ZEsarUX-szal (ZX81/Spectrum).
Minta: proba-spectrum-ai-2026-12-14/zesarux-teszt.py és
~/workspace/zx81-muse-entry/harness.py.
Használat: zesarux-kepek.py zx81|spectrum [--probe]
--probe: csak OCR-idővonal billentyű nélkül (képernyőváltások ideje)."""
import os, socket, subprocess, sys, time

BASE = os.path.dirname(os.path.abspath(__file__))
Z = os.path.expanduser('~/workspace/tools/zesarux/ZEsarUX-13.0/zesarux')
PLATFORM = sys.argv[1]
PROBE = '--probe' in sys.argv
PORT = 10151 if PLATFORM == 'zx81' else 10152
OUT = os.path.join(BASE, PLATFORM)
GAME = os.path.join(OUT, 'RETROHUB-BEMUTATO-ZX81.p' if PLATFORM == 'zx81'
                    else 'RETROHUB-BEMUTATO-SPECTRUM.tap')

class Emu:
    def __init__(self):
        env = dict(os.environ)
        env['LD_LIBRARY_PATH'] = os.path.expanduser(
            '~/workspace/zx81-muse-entry/tools')
        machine = ['--machine', 'ZX81', '--zx8081mem', '16'] \
            if PLATFORM == 'zx81' else ['--machine', '48k']
        self.proc = subprocess.Popen(
            [Z, '--noconfigfile'] + machine +
            ['--vo', 'null', '--ao', 'null', '--enable-remoteprotocol',
             '--remoteprotocol-port', str(PORT), '--fastautoload',
             '--emulatorspeed', '100', GAME],
            env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            cwd=os.path.dirname(Z))
        self.sock = None
        for _ in range(60):
            try:
                self.sock = socket.create_connection(('127.0.0.1', PORT), 2)
                break
            except OSError:
                time.sleep(.2)
        if not self.sock:
            raise RuntimeError('ZEsarUX remote protocol nem elérhető')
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
        self.cmd(f'send-keys-ascii 120 {ord(ch)}'); time.sleep(wait)
    def snap(self, name):
        from PIL import Image
        bmp = os.path.join(OUT, name + '.bmp')
        for _ in range(8):
            self.cmd(f'save-screen {bmp}'); time.sleep(.4)
            self.cmd(f'save-screen {bmp}')
            if os.path.exists(bmp) and os.path.getsize(bmp) > 1000:
                Image.open(bmp).convert('RGB').save(
                    os.path.join(OUT, name + '.png'))
                os.remove(bmp); print('snap', name, 'OK'); return True
            time.sleep(.6)
        print('snap', name, 'SIKERTELEN'); return False
    def ocr(self, label):
        o = self.cmd('get-ocr')
        txt = '\n'.join(l.rstrip() for l in o.splitlines() if l.strip())
        print(f'=== {label} ===\n{txt[:1600]}', flush=True)
        return txt
    def close(self):
        try: self.cmd('exit-emulator', 2)
        except Exception: pass
        try: self.proc.wait(timeout=5)
        except Exception: self.proc.kill()

emu = Emu()
try:
    if PROBE:
        for i in range(12):
            time.sleep(1.0)
            emu.ocr(f'{PLATFORM} t={i+1}s')
    elif PLATFORM == 'zx81':
        time.sleep(0.6); emu.ocr('ZX81 loading?')
        emu.snap('kepernyo-1-betoltes')
        time.sleep(3.0); emu.ocr('ZX81 cim?')
        emu.snap('kepernyo-2-cim')
        emu.key(' ', 1.5); emu.ocr('ZX81 SPACE utan (beallitas)')
        emu.snap('kepernyo-3-beallitas')
        emu.key('\n', 1.5); emu.ocr('ZX81 ENTER utan (jatek)')
        # P1 mozgás + tűz (5/8/0), P2 A/D/W
        for k in '80dw':
            emu.key(k, 0.45)
        emu.ocr('ZX81 jatek')
        emu.snap('kepernyo-4-jatek')
    else:
        time.sleep(1.2); emu.ocr('Spectrum loading?')
        emu.snap('kepernyo-1-betoltes')
        time.sleep(3.0); emu.ocr('Spectrum betoltes vege?')
        emu.key(' ', 1.5); emu.ocr('Spectrum SPACE utan (cim)')
        emu.snap('kepernyo-2-cim')
        emu.key(' ', 1.5); emu.ocr('Spectrum SPACE utan (beallitas)')
        emu.snap('kepernyo-3-beallitas')
        emu.key('\n', 1.5); emu.ocr('Spectrum ENTER utan (jatek)')
        # fegyverváltás 2, előre Q, fordulás P/O, tűz SPACE
        for k in '2qqppqqoo':
            emu.key(k, 0.7)
        emu.key(' ', 1.0)
        emu.ocr('Spectrum jatek')
        emu.snap('kepernyo-4-jatek')
finally:
    emu.close()
print('KESZ', PLATFORM)
