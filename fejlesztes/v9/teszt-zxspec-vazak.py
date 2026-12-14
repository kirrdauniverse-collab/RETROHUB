#!/usr/bin/env python3
"""Minden Spectrum vaz emulátor bizonyítéka: cím + játék képernyőkép, OCR hibaellenőrzés."""
import importlib.util, os, sys, time
BASE=os.path.dirname(os.path.abspath(__file__))
spec=importlib.util.spec_from_file_location('tz', os.path.join(BASE,'teszt-zxspec.py'))
tz=importlib.util.module_from_spec(spec); spec.loader.exec_module(tz)
tz.PORT=int(sys.argv[1]) if len(sys.argv)>1 else 10137
names=sys.argv[2:]
ERR=['Nonsense','Out of range','Variable not found','Subscript','Division by zero','Invalid','BREAK','Out of memory','Integer out of range','Number too big','Statement lost','Missing','Parameter error','Tape loading error','FOR without NEXT','NEXT without FOR','RETURN without GO SUB','Out of DATA','Invalid colour','Invalid argument']
bad=[]
for name in names:
    tap=os.path.join(tz.ROOT,'screenshots',f'spec-{name}.tap')
    emu=tz.Emu(tap)
    try:
        time.sleep(6)
        o1=emu.ocr(name+' TITLE'); emu.snap(f'spec-{name}-title')
        emu.key(' ',2.0)
        for k in 'ppqqaa  11op':
            emu.key(k,0.7)
        time.sleep(1.2)
        o2=emu.ocr(name+' GAME'); emu.snap(f'spec-{name}-game')
        hits=[e for e in ERR if e.lower() in (o1+o2).lower()]
        print(name,'HIBA' if hits else 'OK',hits,flush=True)
        if hits: bad.append((name,hits))
    except Exception as e:
        print(name,'EXC',e,flush=True); bad.append((name,str(e)))
    finally:
        emu.close()
    time.sleep(0.5)
print('ROSSZ:',bad)
