#!/usr/bin/env python3
import hashlib
import json
import re
import sys
from pathlib import Path

BASE = 0x4009
RAMTOP = 0x4400
ROWS = 8
COLS = 32
ROW_TERMINATOR = 118
VARS_MARKER = 128


class ValidationError(Exception):
    pass


def read_labels(path):
    labels = {}
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        match = re.match(r'^([A-Za-z_][A-Za-z0-9_]*)\s+EQU\s+([0-9A-Fa-f]+)H\s*$', line)
        if match:
            labels[match.group(1)] = int(match.group(2), 16)
    return labels


def require(labels, name):
    if name not in labels:
        raise ValidationError('missing symbol: ' + name)
    return labels[name]


def validate(p_path, sym_path):
    p_path = Path(p_path)
    sym_path = Path(sym_path)
    image = p_path.read_bytes()
    labels = read_labels(sym_path)
    for name in ('gamecode', 'code_end', 'row_table', 'dfile', 'vars', 'last', 'stack_top'):
        require(labels, name)

    gamecode = labels['gamecode']
    code_end = labels['code_end']
    row_table = labels['row_table']
    dfile = labels['dfile']
    vars_address = labels['vars']
    last = labels['last']
    stack_top = labels['stack_top']

    if gamecode < BASE or code_end < gamecode or dfile < code_end:
        raise ValidationError('invalid code/data ordering')
    if row_table + 16 > dfile:
        raise ValidationError('row table overlaps the display file')
    if vars_address != dfile + 281:
        raise ValidationError('display file must be 281 bytes')
    if last != vars_address + 1:
        raise ValidationError('last must be vars+1')
    if last != BASE + len(image):
        raise ValidationError('image length and last address disagree')
    if stack_top > RAMTOP or last > stack_top:
        raise ValidationError('image overlaps the stack or RAMTOP')

    dfile_offset = dfile - BASE
    vars_offset = vars_address - BASE
    display = image[dfile_offset:vars_offset]
    if len(display) != 281 or display[0] != ROW_TERMINATOR:
        raise ValidationError('invalid display file header')
    position = 1
    for row in range(ROWS):
        characters = display[position:position + COLS]
        position += COLS
        if len(characters) != COLS or display[position] != ROW_TERMINATOR:
            raise ValidationError('invalid row or row terminator: ' + str(row))
        position += 1
        for value in characters:
            if value == ROW_TERMINATOR or not (value <= 63 or 128 <= value <= 191):
                raise ValidationError('invalid ZX81 character in row ' + str(row))
    if display[position:] != bytes([ROW_TERMINATOR]) * 16:
        raise ValidationError('invalid empty display rows')
    if image[vars_offset] != VARS_MARKER:
        raise ValidationError('invalid vars marker')

    before_dfile = image[:dfile_offset]
    newline_positions = [BASE + index for index, value in enumerate(before_dfile) if value == 0x76]
    if newline_positions:
        raise ValidationError('0x76 in code/data at ' + ','.join(hex(x) for x in newline_positions))

    for row in range(ROWS):
        offset = row_table - BASE + row * 2
        actual = int.from_bytes(image[offset:offset + 2], 'little')
        expected = dfile + 1 + row * 33
        if actual != expected:
            raise ValidationError('row table entry ' + str(row) + ' is incorrect')

    prefix_size = gamecode - BASE
    game_code_size = code_end - gamecode
    data_size = dfile - code_end
    display_size = vars_address - dfile
    vars_size = last - vars_address
    segment_total = prefix_size + game_code_size + data_size + display_size + vars_size
    if segment_total != len(image):
        raise ValidationError('segment sizes do not add up')

    return {
        'ok': True,
        'file': str(p_path),
        'bytes': len(image),
        'sha256': hashlib.sha256(image).hexdigest(),
        'load_address': hex(BASE),
        'segments': {
            'startup_bytes': prefix_size,
            'game_code_bytes': game_code_size,
            'data_bytes': data_size,
            'display_file_bytes': display_size,
            'vars_bytes': vars_size,
        },
        'memory': {
            'gamecode': hex(gamecode),
            'code_end': hex(code_end),
            'dfile': hex(dfile),
            'vars': hex(vars_address),
            'last': hex(last),
            'stack_top': hex(stack_top),
            'ramtop': hex(RAMTOP),
            'stack_free_bytes': stack_top - last,
            'ramtop_free_bytes': RAMTOP - last,
        },
        'display': {
            'active_rows': ROWS,
            'columns': COLS,
            'empty_rows': 16,
            'row_stride': 33,
        },
    }


def main():
    if len(sys.argv) != 3:
        print('usage: validate.py PROGRAM.p SYMBOLS.sym', file=sys.stderr)
        return 2
    try:
        result = validate(sys.argv[1], sys.argv[2])
    except (OSError, ValidationError, ValueError) as error:
        print('ERROR: ' + str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())
