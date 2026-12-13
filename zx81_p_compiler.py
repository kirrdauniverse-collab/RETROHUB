#!/usr/bin/env python3
"""ZX81 BASIC -> .p fordito (RETROHUB AI-generálási kör, 1. lépés).

Használat:
  python3 zx81_p_compiler.py program.bas kimenet.p
  python3 zx81_p_compiler.py --demo kimenet.p

A .p fájl rendszer-változói a MUSE81 V2 bizonyított mintáját követik
(CDFLAG=64, terminált edit-sor, NXTLIN autostart), hogy szigorú
emulátorban (VB81/EightyOne) is induljon.
"""
import math
import struct
import sys

CHARSET = {}
for i, c in enumerate(' "£$:?()><=+-*/;,.'):
    CHARSET[c] = i if i == 0 else i + 10
for i in range(10):
    CHARSET[str(i)] = 28 + i
for i in range(26):
    CHARSET[chr(65 + i)] = 38 + i

TOKENS = {
    'RND': 64, 'INKEY$': 65, 'PI': 66,
    'AT': 193, 'TAB': 194, 'CODE': 196, 'VAL': 197, 'LEN': 198,
    'SIN': 199, 'COS': 200, 'TAN': 201, 'ASN': 202, 'ACS': 203,
    'ATN': 204, 'LN': 205, 'EXP': 206, 'INT': 207, 'SQR': 208,
    'SGN': 209, 'ABS': 210, 'PEEK': 211, 'USR': 212, 'STR$': 213,
    'CHR$': 214, 'NOT': 215, 'OR': 217, 'AND': 218, 'THEN': 222,
    'TO': 223, 'STEP': 224, 'LPRINT': 225, 'LLIST': 226, 'STOP': 227,
    'SLOW': 228, 'FAST': 229, 'NEW': 230, 'SCROLL': 231, 'CONT': 232,
    'DIM': 233, 'REM': 234, 'FOR': 235, 'GOTO': 236, 'GOSUB': 237,
    'INPUT': 238, 'LOAD': 239, 'LIST': 240, 'LET': 241, 'PAUSE': 242,
    'NEXT': 243, 'POKE': 244, 'PRINT': 245, 'PLOT': 246, 'RUN': 247,
    'SAVE': 248, 'RAND': 249, 'IF': 250, 'CLS': 251, 'UNPLOT': 252,
    'CLEAR': 253, 'RETURN': 254, 'COPY': 255,
}
KEYWORDS = sorted(TOKENS, key=len, reverse=True)


def fp_bytes(value):
    """Sinclair 5 bájtos számformátum."""
    if value == 0:
        return bytes(5)
    sign = 0x80 if value < 0 else 0
    m, e = math.frexp(abs(value))          # value = m * 2^e, 0.5<=m<1
    mant = int(round(m * (1 << 32)))
    if mant >= (1 << 32):
        mant >>= 1
        e += 1
    b = bytearray(struct.pack('>I', mant))
    b[0] = (b[0] & 0x7F) | sign
    return bytes([e + 128]) + bytes(b)


def tokenize(text):
    out = bytearray()
    i = 0
    while i < len(text):
        ch = text[i]
        if ch == '"':
            j = text.index('"', i + 1)
            out.append(CHARSET['"'])
            for c in text[i + 1:j].upper():
                if c not in CHARSET:
                    raise ValueError(f'Nem ZX81 karakter sztringben: {c!r}')
                out.append(CHARSET[c])
            out.append(CHARSET['"'])
            i = j + 1
        elif ch.isdigit() or (ch == '.' and i + 1 < len(text) and text[i + 1].isdigit()):
            j = i
            while j < len(text) and (text[j].isdigit() or text[j] == '.'):
                j += 1
            num = text[i:j]
            for c in num:
                out.append(CHARSET[c])
            out.append(0x7E)
            out += fp_bytes(float(num))
            i = j
        elif ch.isalpha():
            matched = None
            for kw in KEYWORDS:
                if text[i:i + len(kw)].upper() == kw:
                    after = text[i + len(kw):i + len(kw) + 1]
                    if kw.endswith('$') or not after.isalpha():
                        matched = kw
                        break
            if matched:
                out.append(TOKENS[matched])
                i += len(matched)
            else:
                out.append(CHARSET[ch.upper()])
                i += 1
        elif ch == ' ':
            i += 1
        elif ch in CHARSET:
            out.append(CHARSET[ch])
            i += 1
        else:
            raise ValueError(f'Nem ZX81 karakter: {ch!r}')
    out.append(118)
    return bytes(out)


def compile_basic(src):
    prog = bytearray()
    for raw in src.splitlines():
        raw = raw.strip()
        if not raw:
            continue
        num, _, rest = raw.partition(' ')
        body = tokenize(rest)
        prog += struct.pack('>H', int(num)) + struct.pack('<H', len(body)) + body
    return bytes(prog)


def build_p(prog):
    prog_start = 16509
    d_file = prog_start + len(prog)
    display = bytes([118]) + (bytes(32) + bytes([118])) * 24
    vars_addr = d_file + len(display)
    e_line = vars_addr + 1
    sysvars = bytearray(116)

    def put16(addr, val):
        sysvars[addr - 16393:addr - 16393 + 2] = struct.pack('<H', val)

    put16(16394, 1)               # E_PPC
    put16(16396, d_file)           # D_FILE
    put16(16398, d_file + 1)       # DF_CC
    put16(16400, vars_addr)        # VARS
    put16(16404, e_line)           # E_LINE
    put16(16406, e_line + 4)       # CH_ADD
    put16(16410, e_line + 5)       # STKBOT
    put16(16412, e_line + 5)       # STKEND
    put16(16415, 16477)            # MEM
    sysvars[16418 - 16393] = 2     # DF_SZ
    sysvars[16421 - 16393:16421 - 16393 + 3] = bytes([255, 255, 255])
    sysvars[16424 - 16393] = 55    # MARGIN
    put16(16425, prog_start)       # NXTLIN autostart
    put16(16427, 10)               # OLDPPC
    put16(16432, 3213)             # T_ADDR
    put16(16436, 65535)            # FRAMES
    sysvars[16440 - 16393] = 188   # PR_CC
    sysvars[16441 - 16393] = 33    # S_POSN col
    sysvars[16442 - 16393] = 24    # S_POSN line
    sysvars[16443 - 16393] = 64    # CDFLAG SLOW
    sysvars[16476 - 16393] = 118   # PRBUFF terminator
    return bytes(sysvars) + prog + display + bytes([128, 118, 0, 0, 0, 118])


DEMO = """\
10 SLOW
20 PRINT AT 0,0;"RETROHUB ZX81 DEMO"
30 PRINT AT 1,0;"AI GENERALT PROGRAM .P FAJLBAN"
40 LET X=16
50 LET Y=12
60 LET S=0
70 PRINT AT Y,X;"X"
75 PAUSE 5
76 PRINT AT Y,X;" "
80 LET K$=INKEY$
90 IF K$="5" THEN LET X=X-1
100 IF K$="8" THEN LET X=X+1
110 IF K$="6" THEN LET Y=Y+1
120 IF K$="7" THEN LET Y=Y-1
130 IF X<0 THEN LET X=0
140 IF X>31 THEN LET X=31
150 IF Y<2 THEN LET Y=2
160 IF Y>20 THEN LET Y=20
170 LET S=S+1
180 PRINT AT 21,0;"SCORE ";S;"  5/6/7/8 MOZGAS"
190 GOTO 70
"""


def main():
    if sys.argv[1] == '--demo':
        src, out_path = DEMO, sys.argv[2]
    else:
        src = open(sys.argv[1]).read()
        out_path = sys.argv[2]
    data = build_p(compile_basic(src))
    open(out_path, 'wb').write(data)
    print(f'{out_path}: {len(data)} bájt, {len(src.splitlines())} BASIC sor')


if __name__ == '__main__':
    main()
