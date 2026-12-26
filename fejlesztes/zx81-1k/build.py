#!/usr/bin/env python3
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from validate import validate

HERE = Path(__file__).resolve().parent
SOURCE = HERE / 'block_catcher.asm'
ALLOWED = {
    'TARGET', 'START_LIVES', 'START_SPEED', 'START_COL', 'BLOCK_TOP',
    'PLAYER_ROW', 'BLOCK_STEP', 'PLAYER_CHAR', 'BLOCK_CHAR', 'DELAY',
}
SYM = ' "£$:?()><=+-*/;,.'
CHARACTERS = {char: (0 if index == 0 else index + 10) for index, char in enumerate(SYM)}
for digit in range(10):
    CHARACTERS[str(digit)] = 28 + digit
for index in range(26):
    CHARACTERS[chr(65 + index)] = 38 + index


def read_defaults(text):
    values = {}
    for name in ALLOWED:
        match = re.search(r'(?m)^' + name + r'\s+equ\s+(\d+)\s*$', text)
        if not match:
            raise ValueError('missing parameter: ' + name)
        values[name] = int(match.group(1))
    return values


def encode(text):
    result = []
    for char in text.upper():
        if char not in CHARACTERS:
            raise ValueError('unsupported ZX81 character: ' + repr(char))
        result.append(CHARACTERS[char])
    return result


def row_line(values):
    if len(values) > 32:
        raise ValueError('display row is longer than 32 characters')
    values = values + [0] * (32 - len(values))
    return '         db ' + ','.join(str(value) for value in values) + ',118'


def set_row(text, row, values):
    lines = text.splitlines()
    dfile_index = next(index for index, line in enumerate(lines) if line.strip().startswith('dfile'))
    row_index = dfile_index + 1 + row
    lines[row_index] = row_line(values)
    return '\n'.join(lines) + '\n'


def replace_parameter(text, name, value):
    pattern = r'(?m)^' + name + r'\s+equ\s+\d+\s*$'
    replacement = name + ' equ ' + str(value)
    updated, count = re.subn(pattern, replacement, text, count=1)
    if count != 1:
        raise ValueError('parameter not found: ' + name)
    return updated


def check_parameters(values):
    if not 1 <= values['TARGET'] <= 9:
        raise ValueError('TARGET must be 1..9')
    if not 1 <= values['START_LIVES'] <= 9:
        raise ValueError('START_LIVES must be 1..9')
    if not 2 <= values['START_SPEED'] <= 9 or values['START_SPEED'] < values['TARGET']:
        raise ValueError('START_SPEED must be 2..9 and at least TARGET')
    if not 0 <= values['START_COL'] <= 31:
        raise ValueError('START_COL must be 0..31')
    if not 1 <= values['PLAYER_ROW'] <= 7:
        raise ValueError('PLAYER_ROW must be 1..7')
    if not 0 <= values['BLOCK_TOP'] < values['PLAYER_ROW']:
        raise ValueError('BLOCK_TOP must be smaller than PLAYER_ROW')
    if not 1 <= values['BLOCK_STEP'] <= 31:
        raise ValueError('BLOCK_STEP must be 1..31')
    for name in ('PLAYER_CHAR', 'BLOCK_CHAR'):
        value = values[name]
        if value == 118 or not (value <= 63 or 128 <= value <= 191):
            raise ValueError(name + ' is not a ZX81 display character')
    if not 1 <= values['DELAY'] <= 65535:
        raise ValueError('DELAY must be 1..65535')


def build(args):
    pasmo = args.pasmo or os.environ.get('PASMO') or shutil.which('pasmo')
    if not pasmo:
        raise ValueError('Pasmo not found; use --pasmo or set PASMO')
    text = SOURCE.read_text(encoding='utf-8')
    values = read_defaults(text)
    for assignment in args.set:
        if '=' not in assignment:
            raise ValueError('expected NAME=VALUE: ' + assignment)
        name, raw_value = assignment.split('=', 1)
        if name not in ALLOWED:
            raise ValueError('unknown parameter: ' + name)
        try:
            value = int(raw_value, 0)
        except ValueError as error:
            raise ValueError('invalid integer: ' + raw_value) from error
        if not 0 <= value <= 65535:
            raise ValueError('parameter out of range: ' + name)
        values[name] = value
    check_parameters(values)
    for name in sorted(ALLOWED):
        text = replace_parameter(text, name, values[name])

    title = args.title if args.title is not None else 'ZX81 BLOKK FOGAS'
    text = set_row(text, 0, encode(title))
    text = set_row(text, 4, encode(str(values['TARGET']) + ' FOGAS = NYER'))
    text = set_row(text, 5, encode(str(values['START_LIVES']) + ' HIBA = VESZTES'))

    output = Path(args.output).resolve()
    sym = Path(args.sym).resolve() if args.sym else output.with_suffix('.sym')
    output.parent.mkdir(parents=True, exist_ok=True)
    sym.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='retrohumb-zx81-') as temporary:
        assembly = Path(temporary) / 'block_catcher.asm'
        assembly.write_text(text, encoding='utf-8')
        command = [pasmo, str(assembly), str(output), str(sym)]
        completed = subprocess.run(command, capture_output=True, text=True)
        if completed.returncode:
            sys.stderr.write(completed.stdout)
            sys.stderr.write(completed.stderr)
            raise ValueError('Pasmo failed with exit code ' + str(completed.returncode))
    result = validate(output, sym)
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))


def main():
    parser = argparse.ArgumentParser(description='Build and validate the ZX81 1 KB block-catcher template')
    parser.add_argument('--pasmo', help='path to the Pasmo assembler')
    parser.add_argument('--output', required=True, help='output .p path (required)')
    parser.add_argument('--sym', help='symbol file; defaults to OUTPUT with .sym suffix')
    parser.add_argument('--set', action='append', default=[], metavar='NAME=VALUE', help='override an EQU parameter')
    parser.add_argument('--title', help='replace the title row (maximum 32 ZX81 characters)')
    args = parser.parse_args()
    try:
        build(args)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print('ERROR: ' + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
