#!/usr/bin/env python3
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from build import encode
from validate import read_labels, validate

EXPECTED_SIZE = 880
EXPECTED_SHA256 = 'ebd849e67e394cb49d8066d2d4ef57b4a559367388bed118d438ec63f9d4c66f'


class StaticTemplateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pasmo = os.environ.get('PASMO') or shutil.which('pasmo')

    def run_build(self, output, sym, *arguments):
        environment = os.environ.copy()
        environment['PASMO'] = self.pasmo
        environment['PYTHONDONTWRITEBYTECODE'] = '1'
        completed = subprocess.run(
            [sys.executable, str(HERE / 'build.py'), '--output', str(output), '--sym', str(sym), *arguments],
            capture_output=True,
            text=True,
            env=environment,
        )
        self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)

    def require_pasmo(self):
        if not self.pasmo:
            self.skipTest('Pasmo is not installed; set PASMO or pass --pasmo to build.py')

    def test_checked_in_image(self):
        result = validate(HERE / 'block_catcher.p', HERE / 'block_catcher.sym')
        self.assertTrue(result['ok'])
        self.assertEqual(result['bytes'], EXPECTED_SIZE)
        self.assertEqual(result['sha256'], EXPECTED_SHA256)
        self.assertEqual(result['memory']['ramtop_free_bytes'], 135)
        self.assertEqual(result['memory']['stack_free_bytes'], 119)

    def test_0x76_in_non_display_data_is_allowed(self):
        image = bytearray((HERE / 'block_catcher.p').read_bytes())
        labels = read_labels(HERE / 'block_catcher.sym')
        image[labels['dfile'] - 0x4009 - 1] = 0x76
        with tempfile.TemporaryDirectory(prefix='retrohumb-zx81-test-') as temporary:
            path = Path(temporary) / 'with-0x76.p'
            path.write_bytes(image)
            result = validate(path, HERE / 'block_catcher.sym')
        self.assertTrue(result['ok'])

    def test_default_rebuild_is_byte_identical(self):
        self.require_pasmo()
        with tempfile.TemporaryDirectory(prefix='retrohumb-zx81-test-') as temporary:
            output = Path(temporary) / 'default.p'
            sym = Path(temporary) / 'default.sym'
            self.run_build(output, sym)
            self.assertEqual(output.read_bytes(), (HERE / 'block_catcher.p').read_bytes())
            self.assertEqual(sym.read_bytes(), (HERE / 'block_catcher.sym').read_bytes())

    def test_parameterized_rebuild(self):
        self.require_pasmo()
        with tempfile.TemporaryDirectory(prefix='retrohumb-zx81-test-') as temporary:
            output = Path(temporary) / 'variant.p'
            sym = Path(temporary) / 'variant.sym'
            self.run_build(
                output,
                sym,
                '--set', 'TARGET=2',
                '--set', 'START_LIVES=2',
                '--set', 'START_SPEED=3',
                '--set', 'BLOCK_STEP=5',
                '--title', 'TESZT',
            )
            result = validate(output, sym)
            self.assertTrue(result['ok'])
            self.assertEqual(result['bytes'], EXPECTED_SIZE)
            self.assertNotEqual(output.read_bytes(), (HERE / 'block_catcher.p').read_bytes())
            labels = read_labels(sym)
            image = output.read_bytes()
            dfile = labels['dfile'] - 0x4009
            rows = [image[dfile + 1 + row * 33:dfile + 1 + row * 33 + 32] for row in range(8)]
            title = encode('TESZT')
            target = encode('2 FOGAS = NYER')
            lives = encode('2 HIBA = VESZTES')
            self.assertEqual(rows[0][:len(title)], bytes(title))
            self.assertEqual(rows[4][:len(target)], bytes(target))
            self.assertEqual(rows[5][:len(lives)], bytes(lives))


if __name__ == '__main__':
    unittest.main(verbosity=2)
