#!/usr/bin/env python3
"""RETROHUB AI-generálási kör prototípus: promptból ZX81 BASIC program.

Az AI szerepét itt sablonparaméterek töltik be; a generálás, ellenőrzés és
kiírás ugyanaz a kör, amit az AI-generált forrás is végigjárna.
"""
import sys

def generate(title: str, hero: str) -> str:
    title = title.upper()[:28]
    hero = hero.upper()[:1] or "X"
    lines = [
        f'10 PRINT AT 0,0;"{title}"',
        '20 LET X=16',
        '30 LET Y=12',
        '40 LET S=0',
        f'50 PRINT AT Y,X;"{hero}"',
        '60 LET K$=INKEY$',
        '70 IF K$="5" THEN LET X=X-1',
        '80 IF K$="8" THEN LET X=X+1',
        '90 IF K$="6" THEN LET Y=Y+1',
        '100 IF K$="7" THEN LET Y=Y-1',
        '110 IF X<0 THEN LET X=0',
        '120 IF X>31 THEN LET X=31',
        '130 IF Y<1 THEN LET Y=1',
        '140 IF Y>23 THEN LET Y=23',
        '150 LET S=S+1',
        '160 PRINT AT 23,0;"SCORE ";S',
        '170 GOTO 50',
    ]
    return "\n".join(lines)

def check(src: str) -> list:
    problems = []
    for line in src.splitlines():
        if len(line) > 64:
            problems.append(f"Túl hosszú sor: {line[:40]}")
        for ch in line:
            if ord(ch) > 127:
                problems.append(f"Nem ZX81 karakter: {ch!r}")
    return problems

if __name__ == "__main__":
    title = sys.argv[1] if len(sys.argv) > 1 else "RETROHUB DEMO"
    hero = sys.argv[2] if len(sys.argv) > 2 else "X"
    src = generate(title, hero)
    problems = check(src)
    print(src)
    print("---")
    print("Ellenőrzés:", problems or "rendben, 17 sor, ZX81 karakterkészlet OK")
