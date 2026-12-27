#!/usr/bin/env python3
"""RETROHUB Amiga váz-szimulátor: 68000 részhalmaz + custom chipek
(copper/bitplane/sprite/blitter/Paula-regiszterek, CIA billentyűzet,
joystick port 2) képernyőkép-bizonyításhoz, fs-uae nélkül.
Nem teljes Amiga-emulátor: a RHAMIGAGEN vázak utasításkészletét és
hardverhasználatát fedi le. Használat:
  ami-sim.py jatek.adf kep.png --frames 200 --keys 20:SPACE:5,40:P:30
A keys: keret:billentyu:idotartam (keret = wait_vbl hívások száma).
"""
import argparse, struct, sys

KEYS = {'SPACE':0x40,'ESC':0x45,'RETURN':0x44,'ENTER':0x43,'BS':0x41,
        'UP':0x4C,'DOWN':0x4D,'RIGHT':0x4E,'LEFT':0x4F,'TAB':0x42,'DEL':0x46}
for i,c in enumerate('1234567890'): KEYS[c]=0x01+i
for i,c in enumerate('QWERTYUIOP'): KEYS[c]=0x10+i
for i,c in enumerate('ASDFGHJKL'): KEYS[c]=0x20+i
for i,c in enumerate('ZXCVBNM'): KEYS[c]=0x31+i
KEYS['-']=0x0B; KEYS['=']=0x0C

def sgn(v,bits): return v-(1<<bits) if v>>(bits-1) else v

class Sim:
    def __init__(self, adf, keyscript):
        self.mem = bytearray(0x100000)
        self.mem[0x30000:0x30000+len(adf)-1024] = adf[1024:]
        self.d=[0]*8; self.a=[0]*8; self.a[7]=0x4F000
        self.pc=0x30000; self.N=self.Z=self.V=self.C=False
        self.frames=0; self.raster=0; self.instr=0
        self.keyscript=keyscript  # list (frame, code, dur)
        self.keyq=[]; self.keystate=set(); self.joy=0
        self.cop1lc=0; self.dmacon=0; self.audlog=[]
        self.blt={}; self.done=False
    # ---- memória / custom regiszterek ----
    def rd(self,addr,size):
        addr&=0xFFFFFF
        if addr>=0xDFF000 and addr<0xE00000:
            return self.custom_rd(addr&0x1FE,size)
        if addr==0xBFEC01:  # CIA SDR
            if self.keyq:
                raw=self.keyq[0]
                rol=((raw<<1)|(raw>>7))&0xFF
                return (~rol)&0xFF
            return 0xFF
        if addr==0xBFED01:  # CIA ICR
            return 0x08 if self.keyq else 0x00
        if addr==0xBFE001:  # fire port2 aktív alacsony
            return 0x7F if (self.joy&16) else 0xFF
        v=0
        for i in range(size): v=(v<<8)|self.mem[(addr+i)&0xFFFFF]
        return v
    def wr(self,addr,size,val):
        addr&=0xFFFFFF
        if addr>=0xDFF000 and addr<0xE00000:
            self.custom_wr(addr&0x1FE,size,val); return
        if addr==0xBFEE01:  # CRA handshake: SPMODE be->ki = következő
            old=self.mem[addr&0xFFFFF]
            self.mem[addr&0xFFFFF]=val&0xFF
            if (old&0x40) and not (val&0x40) and self.keyq:
                self.keyq.pop(0)
            return
        for i in range(size):
            self.mem[(addr+i)&0xFFFFF]=(val>>(8*(size-1-i)))&0xFF
    def custom_rd(self,reg,size):
        if reg==0x006:  # VHPOSR: raszter sor alsó bájt
            self.raster=(self.raster+1)%312
            return self.raster&0xFF
        if reg==0x004: return (self.raster>>8)&1
        if reg==0x002: return 0  # DMACONR: blitter nem foglalt
        if reg==0x00C:  # JOY1DAT
            v=0
            if self.joy&8: v|=2
            if self.joy&4: v|=0x200
            if self.joy&2: v|=1 if not(self.joy&8) else 0
            if self.joy&1: v|=0x100 if not(self.joy&4) else 0
            # le/fel xor kódolás: bit0=le xor jobb, bit8=fel xor bal
            v=0
            right=1 if self.joy&8 else 0; left=1 if self.joy&4 else 0
            down=1 if self.joy&2 else 0; up=1 if self.joy&1 else 0
            v=(right<<1)|(left<<9)|((down^right))|((up^left)<<8)
            return v
        return 0
    def custom_wr(self,reg,size,val):
        if size==4:  # hosszú írás két regiszterbe
            self.custom_wr(reg,2,(val>>16)&0xFFFF)
            self.custom_wr(reg+2,2,val&0xFFFF); return
        val&=0xFFFF
        if reg==0x080: self.cop1lc=(self.cop1lc&0xFFFF)|(val<<16)
        elif reg==0x082: self.cop1lc=(self.cop1lc&0xFFFF0000)|val
        elif reg==0x096:
            if val&0x8000: self.dmacon|=val&0x7FFF
            else: self.dmacon&=~(val&0x7FFF)
        elif 0x040<=reg<=0x066:
            self.blt[reg]=val
            if reg==0x058: self.blit(val)
        elif 0x0A0<=reg<=0x0D8:
            self.audlog.append((self.frames,reg,val))
    def blit(self,size):
        h=size>>6 or 1024; w=size&63 or 64
        con0=self.blt.get(0x040,0); con1=self.blt.get(0x042,0)
        ash=con0>>12; bsh=con1>>12; lf=con0&0xFF
        def ptr(hi): return ((self.blt.get(hi,0)<<16)|self.blt.get(hi+2,0))&0xFFFFF
        pa,pb,pc,pd=ptr(0x050),ptr(0x04C),ptr(0x048),ptr(0x054)
        ma,mb,mc,md=(self.blt.get(r,0) for r in (0x064,0x062,0x060,0x066))
        ma,mb,mc,md=[x-65536 if x>32767 else x for x in (ma,mb,mc,md)]
        fwm=self.blt.get(0x044,0xFFFF); lwm=self.blt.get(0x046,0xFFFF)
        usea,useb,usec,used=(con0>>11)&1,(con0>>10)&1,(con0>>9)&1,(con0>>8)&1
        for y in range(h):
            av=bv=cv=0
            for x in range(w):
                if usea:
                    av=((av<<16)|self.rd(pa,2)) if x else self.rd(pa,2)
                    aword=(av>>ash)&0xFFFF if ash else av&0xFFFF
                    # következő szó előretöltése a shift miatt
                    nxt=self.rd(pa+2,2)
                    aword=(((av<<16)|nxt)>>ash)&0xFFFF if ash else av&0xFFFF
                    if x==0: aword&=fwm
                    if x==w-1: aword&=lwm
                    pa+=2
                else: aword=0xFFFF
                if useb:
                    bv=self.rd(pb,2); nxt=self.rd(pb+2,2)
                    bword=(((bv<<16)|nxt)>>bsh)&0xFFFF if bsh else bv
                    pb+=2
                else: bword=0xFFFF
                cword=self.rd(pc,2) if usec else 0
                if usec: pc+=2
                out=0
                for bit in range(16):
                    idx=(((aword>>bit)&1)<<2)|(((bword>>bit)&1)<<1)|((cword>>bit)&1)
                    if (lf>>idx)&1: out|=1<<bit
                if used: self.wr(pd,2,out); pd+=2
            pa+=ma; pb+=mb; pc+=mc; pd+=md
    # ---- CPU ----
    def fetch(self):
        v=self.rd(self.pc,2); self.pc+=2; return v
    def flags(self,val,size,vc=None):
        mask=(1<<(size*8))-1; val&=mask
        self.N=bool(val>>(size*8-1)); self.Z=(val==0)
        if vc is not None: self.V,self.C=vc
        return val
    def ea_addr(self,mode,reg,size):
        """(kind, addr/reg) ; kind: d,a,m,imm"""
        if mode==0: return ('d',reg)
        if mode==1: return ('a',reg)
        if mode==2: return ('m',self.a[reg])
        if mode==3:
            addr=self.a[reg]; self.a[reg]+=size if not(reg==7 and size==1) else 2
            return ('m',addr)
        if mode==4:
            self.a[reg]-=size if not(reg==7 and size==1) else 2
            return ('m',self.a[reg])
        if mode==5:
            disp=sgn(self.fetch(),16); return ('m',(self.a[reg]+disp)&0xFFFFFF)
        if mode==6:
            ext=self.fetch(); disp=sgn(ext&0xFF,8)
            xn=(ext>>12)&15
            xv=self.d[xn] if xn<8 else self.a[xn-8]
            if not(ext&0x800): xv=sgn(xv&0xFFFF,16)
            return ('m',(self.a[reg]+disp+xv)&0xFFFFFF)
        if mode==7 and reg==0: return ('m',sgn(self.fetch(),16)&0xFFFFFF)
        if mode==7 and reg==1:
            hi=self.fetch(); lo=self.fetch(); return ('m',(hi<<16)|lo)
        if mode==7 and reg==4:
            if size==4:
                hi=self.fetch(); lo=self.fetch(); return ('imm',(hi<<16)|lo)
            v=self.fetch(); return ('imm',v&0xFF if size==1 else v)
        raise Exception(f'rossz EA mode={mode} reg={reg} pc={self.pc:#x}')
    def ea_read(self,ea,size):
        kind,v=ea
        if kind=='d': return self.d[v]&((1<<(size*8))-1)
        if kind=='a': return self.a[v]&((1<<(size*8))-1)
        if kind=='imm': return v
        return self.rd(v,size)
    def ea_write(self,ea,size,val):
        kind,v=ea; mask=(1<<(size*8))-1
        if kind=='d': self.d[v]=(self.d[v]&~mask)|(val&mask)
        elif kind=='a':
            self.a[v]=sgn(val&mask,size*8)&0xFFFFFFFF if size<4 else val&0xFFFFFFFF
        elif kind=='m': self.wr(v,size,val&mask)
        else: raise Exception('imm cél')
    def cond(self,c):
        return [True,False,not self.C and not self.Z,self.C or self.Z,
                not self.C,self.C,not self.Z,self.Z,
                not self.V,self.V,not self.N,self.N,
                self.N==self.V,self.N!=self.V,
                not self.Z and self.N==self.V,
                self.Z or self.N!=self.V][c]
    def alu_flags(self,op,a,b,size):
        bits=size*8; mask=(1<<bits)-1; a&=mask; b&=mask
        if op=='add':
            r=a+b; v=bool((~(a^b))&(a^r)&(1<<(bits-1))); c=r>mask
        elif op in ('sub','cmp'):
            r=a-b; v=bool(((a^b))&(a^r)&(1<<(bits-1))); c=a<b
        else:
            r={'and':a&b,'or':a|b,'eor':a^b}[op]; v=c=False
        self.flags(r,size,(v,c)); return r&mask
    def step(self):
        self.instr+=1
        op=self.fetch(); pc0=self.pc-2
        # frame számlálás: wait_vbl belépés érzékelése raster olvasással
        hi=op>>12
        if hi in (1,2,3):  # MOVE
            size={1:1,3:2,2:4}[hi]
            src=self.ea_addr((op>>3)&7,op&7,size)
            dst=self.ea_addr((op>>6)&7,(op>>9)&7,size)
            val=self.ea_read(src,size)
            self.ea_write(dst,size,val)
            if dst[0]!='a': self.flags(val,size,(False,False))
            return
        if hi==0:
            if op&0xF100==0x0100 or op&0xF000==0x0000 and (op>>8)&15 in (0,2,4,6,0xA,0xC) and not(op&0x0100):
                pass
            if (op&0xFF00) in (0x0000,0x0200,0x0400,0x0600,0x0A00,0x0C00):
                size=[1,2,4][(op>>6)&3]
                if ((op>>6)&3)==3: raise Exception('imm size3')
                imm=self.ea_addr(7,4,size); dst=self.ea_addr((op>>3)&7,op&7,size)
                a=self.ea_read(dst,size); b=self.ea_read(imm,size)
                mn={0:'or',2:'and',4:'sub',6:'add',0xA:'eor',0xC:'cmp'}[(op>>8)&15]
                if mn=='cmp': self.alu_flags('cmp',a,b,size)
                elif mn in ('add','sub'): self.ea_write(dst,size,self.alu_flags(mn,a,b,size))
                else: self.ea_write(dst,size,self.alu_flags(mn,a,b,size))
                return
            if op&0xF100 in (0x0100,0x0000):  # bit ops / movep(nincs)
                if op&0x0100:
                    dn=(op>>9)&7; typ=(op>>6)&3
                    dst=self.ea_addr((op>>3)&7,op&7,1)
                    bit=self.d[dn]&31
                else:
                    typ=(op>>6)&3; bit=self.fetch()&31
                    dst=self.ea_addr((op>>3)&7,op&7,1)
                size=4 if dst[0]=='d' else 1
                if dst[0]=='d': bit&=31
                else: bit&=7
                val=self.ea_read(dst,size)
                self.Z=not(val>>bit&1)
                if typ==1: self.ea_write(dst,size,val^(1<<bit))
                elif typ==2: self.ea_write(dst,size,val&~(1<<bit))
                elif typ==3: self.ea_write(dst,size,val|(1<<bit))
                return
            raise Exception(f'ismeretlen 0x op {op:#06x} pc={pc0:#x}')
        if hi==4:
            if op in (0x4E71,): return
            if op==0x4E75: self.pc=self.rd(self.a[7],4); self.a[7]+=4; return
            if op&0xFFC0==0x4E80 or op&0xFFC0==0x4EC0:
                dst=self.ea_addr((op>>3)&7,op&7,4)
                addr=dst[1] if dst[0]=='m' else self.ea_read(dst,4)
                if op&0xFFC0==0x4E80:
                    self.a[7]-=4; self.wr(self.a[7],4,self.pc)
                self.pc=addr; return
            if op&0xF1C0==0x41C0:  # LEA
                src=self.ea_addr((op>>3)&7,op&7,4)
                self.a[(op>>9)&7]=src[1]&0xFFFFFFFF; return
            if op&0xFFC0==0x4840:  # PEA / SWAP megkülönböztetés
                if (op&0x38)==0:  # swap Dn
                    dn=op&7; v=self.d[dn]
                    self.d[dn]=((v&0xFFFF)<<16)|(v>>16)
                    self.flags(self.d[dn],4,(False,False)); return
                src=self.ea_addr((op>>3)&7,op&7,4)
                self.a[7]-=4; self.wr(self.a[7],4,src[1]); return
            if op&0xFFF8==0x4880 or op&0xFFF8==0x48C0:  # EXT
                dn=op&7
                if op&0x40: self.d[dn]=sgn(self.d[dn]&0xFFFF,16)&0xFFFFFFFF
                else: self.d[dn]=(self.d[dn]&0xFFFF0000)|(sgn(self.d[dn]&0xFF,8)&0xFFFF)
                self.flags(self.d[dn],4 if op&0x40 else 2,(False,False)); return
            if op&0xFB80==0x4880:  # MOVEM
                size=4 if op&0x40 else 2; direction=(op>>10)&1
                mask=self.fetch(); dst=self.ea_addr((op>>3)&7,op&7,size)
                regs=list(range(16))
                if dst[0]=='m' and ((op>>3)&7)==4: regs=regs[::-1]
                addr=dst[1]+(size if ((op>>3)&7)==4 else 0)
                if direction==0:  # reg -> mem
                    if ((op>>3)&7)==4:
                        for bit in range(16):
                            if mask>>bit&1:
                                i=15-bit
                                addr-=size
                                v=self.d[i] if i<8 else self.a[i-8]
                                self.wr(addr,size,v)
                        self.a[(op&7)]=addr
                    else:
                        for i in regs:
                            if mask>>i&1:
                                v=self.d[i] if i<8 else self.a[i-8]
                                self.wr(addr,size,v); addr+=size
                else:
                    for i in regs:
                        if mask>>i&1:
                            v=self.rd(addr,size); addr+=size
                            if size==2: v=sgn(v,16)&0xFFFFFFFF
                            if i<8: self.d[i]=v
                            else: self.a[i-8]=v
                    if ((op>>3)&7)==3: self.a[op&7]=addr
                return
            if op&0xFF00 in (0x4200,0x4400,0x4600,0x4A00) or \
               (op>>8)==0x42 or (op>>8)==0x44 or (op>>8)==0x46 or (op>>8)==0x4A:
                size=[1,2,4][(op>>6)&3]
                dst=self.ea_addr((op>>3)&7,op&7,size)
                val=self.ea_read(dst,size); mn=op>>8
                if mn==0x42: self.ea_write(dst,size,0); self.flags(0,size,(False,False))
                elif mn==0x44:
                    r=self.alu_flags('sub',0,val,size); self.ea_write(dst,size,r)
                elif mn==0x46:
                    r=(~val)&((1<<(size*8))-1); self.ea_write(dst,size,r)
                    self.flags(r,size,(False,False))
                else: self.flags(val,size,(False,False))
                return
            raise Exception(f'ismeretlen 4x op {op:#06x} pc={pc0:#x}')
        if hi==5:
            if op&0xF0F8==0x50C8:  # DBcc
                disp=sgn(self.fetch(),16); dn=op&7
                if not self.cond((op>>8)&15):
                    v=(self.d[dn]&0xFFFF)-1
                    self.d[dn]=(self.d[dn]&0xFFFF0000)|(v&0xFFFF)
                    if v!=-1: self.pc=(self.pc-2)+disp
                return
            # ADDQ/SUBQ
            size=[1,2,4][(op>>6)&3]; val=((op>>9)&7) or 8
            dst=self.ea_addr((op>>3)&7,op&7,size)
            a=self.ea_read(dst,size)
            if dst[0]=='a':
                self.a[dst[1]]=(a-val if op&0x100 else a+val)&0xFFFFFFFF
            else:
                r=self.alu_flags('sub' if op&0x100 else 'add',a,val,size)
                self.ea_write(dst,size,r)
            return
        if hi==6:  # Bcc/BSR/BRA
            disp=op&0xFF
            if disp==0: disp=sgn(self.fetch(),16); base=self.pc-2
            else: disp=sgn(disp,8); base=self.pc
            c=(op>>8)&15
            if c==1:
                self.a[7]-=4; self.wr(self.a[7],4,self.pc); self.pc=base+disp
            elif self.cond(c): self.pc=base+disp
            return
        if hi==7:  # MOVEQ
            self.d[(op>>9)&7]=sgn(op&0xFF,8)&0xFFFFFFFF
            self.flags(self.d[(op>>9)&7],4,(False,False)); return
        if hi in (8,9,0xB,0xC,0xD):  # OR/SUB/CMP/EOR/AND/ADD, DIV/MUL
            if op&0xF0C0==0x80C0 or op&0xF0C0==0x81C0 or \
               op&0xF0C0==0xC0C0 or op&0xF0C0==0xC1C0:
                src=self.ea_addr((op>>3)&7,op&7,2); dn=(op>>9)&7
                a=self.d[dn]; b=self.ea_read(src,2)
                if hi==8:  # DIVU/DIVS
                    if b==0: self.V=True; return
                    if op&0x100:
                        q=int(sgn(a,32)/sgn(b,16)); r=sgn(a,32)-q*sgn(b,16)
                    else:
                        q=a//b; r=a%b
                    if q>0xFFFF or q<-32768: self.V=True; return
                    self.d[dn]=((r&0xFFFF)<<16)|(q&0xFFFF)
                    self.flags(q&0xFFFF,2,(False,False))
                else:
                    if op&0x100: r=sgn(a&0xFFFF,16)*sgn(b,16)
                    else: r=(a&0xFFFF)*b
                    self.d[dn]=r&0xFFFFFFFF; self.flags(r,4,(False,False))
                return
            size=[1,2,4,4][(op>>6)&3]; dn=(op>>9)&7
            mn={8:'or',9:'sub',0xB:'cmp',0xC:'and',0xD:'add'}[hi]
            if op&0x100 and hi==0xB: mn='eor'
            # ADDA/SUBA/CMPA
            if (op>>6)&3==3 or ((op>>6)&7) in (3,7):
                size=4 if op&0x100 else 2
                src=self.ea_addr((op>>3)&7,op&7,size)
                b=self.ea_read(src,size)
                if size==2: b=sgn(b,16)&0xFFFFFFFF
                if mn=='cmp': self.alu_flags('cmp',self.a[dn],b,4)
                elif mn=='add': self.a[dn]=(self.a[dn]+b)&0xFFFFFFFF
                elif mn=='sub': self.a[dn]=(self.a[dn]-b)&0xFFFFFFFF
                else: raise Exception(f'An op {op:#x}')
                return
            if op&0x100:  # Dn op ea -> ea (EOR is)
                dst=self.ea_addr((op>>3)&7,op&7,size)
                a=self.ea_read(dst,size); b=self.d[dn]&((1<<(size*8))-1)
                r=self.alu_flags(mn,a,b,size); self.ea_write(dst,size,r)
            else:  # ea op Dn -> Dn
                src=self.ea_addr((op>>3)&7,op&7,size)
                b=self.ea_read(src,size); a=self.d[dn]&((1<<(size*8))-1)
                if mn=='cmp': self.alu_flags('cmp',a,b,size)
                else:
                    r=self.alu_flags(mn,a,b,size)
                    mask=(1<<(size*8))-1
                    self.d[dn]=(self.d[dn]&~mask)|(r&mask)
            return
        if hi==0xE:  # shiftek
            if op&0x00C0==0x00C0:  # memória shift
                dst=self.ea_addr((op>>3)&7,op&7,2)
                val=self.ea_read(dst,2); typ=(op>>9)&3; left=(op>>8)&1
                r=self.shift(val,1,typ,left,2); self.ea_write(dst,2,r); return
            size=[1,2,4][(op>>6)&3]; typ=(op>>3)&3; left=(op>>8)&1; dn=op&7
            cnt=self.d[(op>>9)&7]&63 if op&0x20 else (((op>>9)&7) or 8)
            mask=(1<<(size*8))-1
            r=self.shift(self.d[dn]&mask,cnt,typ,left,size)
            self.d[dn]=(self.d[dn]&~mask)|(r&mask); return
        raise Exception(f'ismeretlen op {op:#06x} pc={pc0:#x}')
    def shift(self,val,cnt,typ,left,size):
        bits=size*8; mask=(1<<bits)-1; carry=False
        for _ in range(cnt):
            if typ==1:  # LS
                if left: carry=bool(val>>(bits-1)); val=(val<<1)&mask
                else: carry=bool(val&1); val>>=1
            elif typ==0:  # AS
                if left: carry=bool(val>>(bits-1)); val=(val<<1)&mask
                else:
                    carry=bool(val&1); val=(val>>1)|(val&(1<<(bits-1)))
            elif typ==3:  # RO
                if left:
                    carry=bool(val>>(bits-1)); val=((val<<1)|carry)&mask
                else:
                    carry=bool(val&1); val=(val>>1)|(carry<<(bits-1))
            else: raise Exception('ROX nincs')
        self.flags(val,size,(False,carry)); return val
    def apply_keys(self):
        for frame,code,dur in self.keyscript:
            if frame==self.frames:
                self.keyq.append(code); self.keystate.add(code)
            if frame+dur==self.frames:
                self.keyq.append(code|0x80); self.keystate.discard(code)
    def run(self,max_frames,max_instr=60_000_000):
        # frame = wait_vbl visszatérés; raster F0 átlépéssel számolunk:
        # egyszerűsítés: minden 4000 utasítás egy keret eseményellenőrzés
        last_check=0
        self.apply_keys()
        while self.frames<max_frames and self.instr<max_instr:
            # wait_vbl érzékelés: PC a wv ciklusban? helyette időalap
            self.step()
            if self.instr-last_check>=4000:
                last_check=self.instr; self.frames+=1; self.apply_keys()
        return self.frames
    def render(self,scale=2):
        from PIL import Image
        # copper lista feldolgozása soronként
        pal=[0]*32; scroll=[0]*256; linepal=[]
        regs={}
        pc=self.cop1lc&0xFFFFF; curpal=[0]*32; curscroll=0
        events=[]  # (line, reg, val)
        for _ in range(2000):
            w1=self.rd(pc,2); w2=self.rd(pc+2,2); pc+=4
            if w1==0xFFFF and w2==0xFFFE: break
            if w1&1:  # WAIT (elso szo bit0=1)
                line=(w1>>8)&0xFF
                events.append(('wait',line,0))
            else:
                events.append(('move',w1,w2))
        # sorok: display 0x2C..0x12C; WAIT VP érték körbefordul
        state={'pal':[0]*32,'scroll':0,'bpl':[0x50000+i*0x2800 for i in range(4)],
               'spr':[0]*8,'con0':0x4200}
        rows=[]
        ei=0
        # kezdeti MOVE-ok az első WAIT-ig
        def apply(ev):
            _,reg,val=ev
            if 0x180<=reg<0x1C0: state['pal'][(reg-0x180)//2]=val
            elif reg==0x102: state['scroll']=val&15
            elif reg==0x100: state['con0']=val
            elif 0x0E0<=reg<0x0F0:
                i=(reg-0x0E0)//4
                if reg%4==0: state['bpl'][i]=(state['bpl'][i]&0xFFFF)|(val<<16)
                else: state['bpl'][i]=(state['bpl'][i]&0xFFFF0000)|val
            elif 0x120<=reg<0x140:
                i=(reg-0x120)//4
                if reg%4==0: state['spr'][i]=(state['spr'][i]&0xFFFF)|(val<<16)
                else: state['spr'][i]=(state['spr'][i]&0xFFFF0000)|val
        while ei<len(events) and events[ei][0]=='move':
            apply(events[ei]); ei+=1
        for y in range(256):
            vp=(0x2C+y)&0xFF
            while ei<len(events):
                ev=events[ei]
                if ev[0]=='wait' and ev[1]==vp:
                    ei+=1
                    while ei<len(events) and events[ei][0]=='move':
                        apply(events[ei]); ei+=1
                else: break
            rows.append((list(state['pal']),state['scroll'],
                         list(state['bpl']),list(state['spr']),state['con0']))
        img=Image.new('RGB',(320,256))
        px=img.load()
        def rgb444(v):
            return (((v>>8)&15)*17,((v>>4)&15)*17,(v&15)*17)
        nplanes=(rows[0][4]>>12)&7 if rows else 4
        for y in range(256):
            pal,scroll,bpl,spr,con0=rows[y]
            nplanes=(con0>>12)&7
            for x in range(320):
                sx=x-scroll
                idx=0
                if 0<=sx<320:
                    for pl in range(nplanes):
                        byte=self.mem[(bpl[pl]+y*40+(sx>>3))&0xFFFFF]
                        if byte>>(7-(sx&7))&1: idx|=1<<pl
                px[x,y]=rgb444(pal[idx])
        # sprite 0
        spr=rows[128][3][0]&0xFFFFF if rows else 0
        if spr:
            w0=self.rd(spr,2); w1=self.rd(spr+2,2)
            vstart=w0>>8; vstop=w1>>8
            hstart=((w0&0xFF)<<1)|(w1&1)
            sy=vstart-44; sx=hstart-128; pal=rows[min(max(sy,0),255)][0]
            if vstart and vstop>vstart:
                for r in range(vstop-vstart):
                    if not(0<=sy+r<256): continue
                    a=self.rd(spr+4+r*4,2); b=self.rd(spr+6+r*4,2)
                    for i in range(16):
                        idx=(((b>>(15-i))&1)<<1)|((a>>(15-i))&1)
                        if idx and 0<=sx+i<320:
                            px[sx+i,sy+r]=rgb444(pal[16+idx])
        return img.resize((320*scale,256*scale),Image.NEAREST)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('adf'); ap.add_argument('png')
    ap.add_argument('--frames',type=int,default=200)
    ap.add_argument('--keys',default='')
    ap.add_argument('--scale',type=int,default=2)
    args=ap.parse_args()
    script=[]
    if args.keys:
        for part in args.keys.split(','):
            f,k,d=part.split(':')
            script.append((int(f),KEYS[k.upper()],int(d)))
    adf=open(args.adf,'rb').read()
    sim=Sim(adf,script)
    frames=sim.run(args.frames)
    sim.render(args.scale).save(args.png)
    aud={}
    for _,reg,val in sim.audlog: aud[reg]=val
    print(f'keretek={frames} utasitas={sim.instr} pc={sim.pc:#x} '
          f'dmacon={sim.dmacon:#06x} aud_reg_iras={len(sim.audlog)} '
          f'aud={ {hex(k):v for k,v in sorted(aud.items())} }')
if __name__=='__main__':
    main()
