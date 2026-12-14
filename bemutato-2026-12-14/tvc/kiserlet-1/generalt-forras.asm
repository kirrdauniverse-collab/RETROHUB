; RETROHUB RHTVC kozos motor, ORG $1A03
SCORE   equ 0xC000
TIMEV   equ 0xC002
LIVES   equ 0xC004
FRAME   equ 0xC005
KEYS    equ 0xC006
KEYSP   equ 0xC007
PCOL    equ 0xC008
TMP     equ 0xC009
TMP2    equ 0xC00A
PX      equ 0xC010
PY      equ 0xC011
ENX     equ 0xC012
ENY     equ 0xC013
DIR     equ 0xC014
STATE   equ 0xC015
CNT     equ 0xC016
CNT2    equ 0xC017
HP      equ 0xC018
EHP     equ 0xC019
GX      equ 0xC01A
GY      equ 0xC01B
VX      equ 0xC01C
VY      equ 0xC01D
SEED    equ 0xC01E
KEYDIG  equ 0xC020
SETSPD  equ 0xC021
SETDIF  equ 0xC022
SETSND  equ 0xC023
BEEPING equ 0xC024
WAITCNT equ 0xC025
SETDONE equ 0xC026
WFCNT   equ 0xC027
SETSEL  equ 0xC028
MAPBUF  equ 0xC400
SCRATCH equ 0xC800
start   di
        ld (quit_sp),sp
        ld a,0x90
        out (2),a
        ld sp,0xFF00
        xor a
        out (5),a
        out (3),a
        ld a,1
        out (6),a
        ld a,1
        out (0),a
        ld a,0
        out (0x60),a
        ld a,80
        out (0x61),a
        ld a,84
        out (0x62),a
        ld a,85
        out (0x63),a
        ld hl,0xC000
        ld de,0xC001
        ld bc,0x0FFF
        ld (hl),0
        ldir
        ld hl,0x1234
        ld (SEED),hl
        ld a,3
        ld (LIVES),a
        ld hl,180
        ld (TIMEV),hl


        call cls
        ld a,2
        ld (PCOL),a
        ld d,3
        ld e,2
        ld hl,s_title
        call print_at
        ld a,3
        ld (PCOL),a
        ld d,6
        ld e,2
        ld hl,s_desc
        call print_at
        ld d,8
        ld e,2
        ld hl,s_ctrl
        call print_at
        ld d,10
        ld e,2
        ld hl,s_ctrl2
        call print_at
        ld a,1
        ld (PCOL),a
        ld d,14
        ld e,2
        ld hl,s_press
        call print_at
        ld d,16
        ld e,2
        ld hl,s_rh
        call print_at
        ld hl,mel_title
        call play_melody
wait_start call keys_read
        bit 4,a
        jr nz,go_game
        bit 7,a
        jr nz,go_game
        bit 6,a
        jp nz,exit_basic
        call wait_frame
        jr wait_start
go_game call cls

        call hud
        jp game_start

exit_basic xor a
        out (5),a
        ld a,(0x0B13)
        out (6),a
        ld a,(0x0B12)
        out (5),a
        ld a,(0x0B11)
        out (3),a
        ld a,(0x0B4F)
        out (0),a
        ld a,0x70
        out (2),a
        ld sp,(quit_sp)
        ei
        ld hl,0
        ret
win_game ld a,2
        ld (PCOL),a
        ld d,11
        ld e,10
        ld hl,s_win
        call print_at
        ld hl,mel_win
        call play_melody
        jr end_wait
lose_game ld a,1
        ld (PCOL),a
        ld d,11
        ld e,10
        ld hl,s_lose
        call print_at
        ld hl,mel_lose
        call play_melody
end_wait ld a,3
        ld (PCOL),a
        ld d,13
        ld e,6
        ld hl,s_again
        call print_at
ew_loop call keys_read
        bit 5,a
        jp nz,start
        bit 4,a
        jp nz,start
        bit 6,a
        jp nz,exit_basic
        call wait_frame
        jr ew_loop



; ---------- video ----------
cls     ld hl,0x8000
        ld de,0x8001
        ld bc,15359
        ld (hl),0
        ldir
        ret
; vram_addr D=sor E=oszlop -> HL (sor*640+oszlop*2+$8000)
vram_addr push de
        ld h,0
        ld l,d
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld b,h
        ld c,l
        add hl,hl
        add hl,hl
        add hl,bc
        ld b,0
        ld a,e
        add a,a
        ld c,a
        add hl,bc
        ld bc,0x8000
        add hl,bc
        pop de
        ret
; draw_glyph: HL=8 sor bitmap, D=sor E=oszlop, PCOL=szin 1-3
draw_glyph push de
        push bc
        push hl
        call vram_addr
        ex de,hl
        pop hl
        ld b,8
dg_loop ld a,(hl)
        push hl
        push bc
        push af
        rrca
        rrca
        rrca
        rrca
        and 15
        call nibble_byte
        ld (de),a
        inc de
        pop af
        and 15
        call nibble_byte
        ld (de),a
        dec de
        ld hl,64
        add hl,de
        ex de,hl
        pop bc
        pop hl
        inc hl
        djnz dg_loop
        pop bc
        pop de
        ret
nibble_byte push hl
        push bc
        ld c,a
        ld a,(PCOL)
        dec a
        add a,a
        add a,a
        add a,a
        add a,a
        add a,c
        ld h,0
        ld l,a
        ld bc,nibble_tab
        add hl,bc
        ld a,(hl)
        pop bc
        pop hl
        ret
nibble_tab db 0,16,32,48,64,80,96,112,128,144,160,176,192,208,224,240
        db 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15
        db 0,17,34,51,68,85,102,119,136,153,170,187,204,221,238,255
; put_char A=ascii D=sor E=oszlop
put_char push de
        push bc
        push hl
        sub 32
        jr nc,pc1
        xor a
pc1     cp 64
        jr c,pc2
        ld a,63
pc2     ld h,0
        ld l,a
        add hl,hl
        add hl,hl
        add hl,hl
        ld bc,font_data
        add hl,bc
        pop bc
        push bc
        call draw_glyph
        pop hl
        pop bc
        pop de
        ret
; draw_tile A=csempe D=sor E=oszlop
draw_tile
        push de
        push bc
        push hl
        ld (TMP),a
        ld c,a
        ld h,0
        ld l,a
        ld bc,tile_col
        add hl,bc
        ld a,(hl)
        ld (PCOL),a
        ld a,(TMP)
        ld h,0
        ld l,a
        add hl,hl
        add hl,hl
        add hl,hl
        ld bc,tile_data
        add hl,bc
        pop bc
        push bc
        call draw_glyph
        pop hl
        pop bc
        pop de
        ret
; print_at HL=szoveg(0 veg) D=sor E=oszlop
print_at ld a,(hl)
        or a
        ret z
        push hl
        push de
        call put_char
        pop de
        pop hl
        inc hl
        inc e
        ld a,e
        cp 32
        jr c,print_at
        ret
; print_num HL=ertek D=sor E=oszlop (5 szamjegy)
print_num ld bc,10000
        call pn_digit
        ld bc,1000
        call pn_digit
        ld bc,100
        call pn_digit
        ld bc,10
        call pn_digit
        ld a,l
        add a,48
        jp put_char
pn_digit ld a,47
pn_loop inc a
        or a
        sbc hl,bc
        jr nc,pn_loop
        add hl,bc
        push hl
        push de
        call put_char
        pop de
        pop hl
        inc e
        ret
hud     ld a,3
        ld (PCOL),a
        ld d,0
        ld e,0
        ld hl,s_pont
        call print_at
        ld hl,(SCORE)
        ld d,0
        ld e,6
        call print_num
        ld d,0
        ld e,13
        ld hl,s_elet
        call print_at
        ld a,(LIVES)
        add a,48
        ld d,0
        ld e,19
        call put_char
        ld d,0
        ld e,22
        ld hl,s_ido
        call print_at
        ld hl,(TIMEV)
        ld d,0
        ld e,27
        call print_num
        ret
; print_2dig A=0-99 D=sor E=oszlop
print_2dig ld b,47
p2d_loop inc b
        sub 10
        jr nc,p2d_loop
        add a,10
        add a,48
        ld c,a
        ld a,b
        push bc
        push de
        call put_char
        pop de
        pop bc
        inc e
        ld a,c
        jp put_char
; clear_text_row D=sor
clear_text_row ld e,0
        ld hl,s_blank
        jp print_at
; fill_col E=xbajt(0-63) D=ytop B=magassag A=minta
fill_col push bc
        push de
        ld (TMP),a
        ld h,0
        ld l,d
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld d,0
        add hl,de
        ld de,0x8000
        add hl,de
        ld a,(TMP)
fc_loop ld (hl),a
        ld de,64
        add hl,de
        djnz fc_loop
        pop de
        pop bc
        ret
; ---------- ido, veletlen ----------
wait_frame ld hl,6000
wf_loop in a,(0x59)
        and 0x10
        jr z,wf_done
        dec hl
        ld a,h
        or l
        jr nz,wf_loop
wf_done out (7),a
        ret
; tick_time: carry ha lejart az ido (50 kepkocka = 1 mp)
tick_time ld a,(FRAME)
        inc a
        ld (FRAME),a
        cp 50
        jr c,tt_ok
        xor a
        ld (FRAME),a
        ld hl,(TIMEV)
        ld a,h
        or l
        jr z,tt_out
        dec hl
        ld (TIMEV),hl
        ld a,h
        or l
        jr z,tt_out
        call hud
tt_ok   or a
        ret
tt_out  scf
        ret
rand    push hl
        ld hl,(SEED)
        ld a,h
        add a,a
        add a,a
        xor h
        add a,a
        xor l
        ld h,a
        ld a,l
        add a,0x39
        ld l,a
        ld (SEED),hl
        ld a,h
        pop hl
        ret
; ---------- billentyuzet ----------
; keys_read -> A: bit0 Q bit1 A bit2 O bit3 P bit4 SPACE bit5 R bit6 ESC bit7 ENTER
; KEYDIG: lenyomott szamjegy 0-9 vagy 255
keys_read push bc
        push de
        push hl
        ld a,(KEYS)
        ld (KEYSP),a
        ld hl,key_tab
        ld b,8
        ld c,0
kr_loop ld a,(hl)
        inc hl
        out (3),a
        in a,(0x58)
        cpl
        and (hl)
        inc hl
        jr z,kr_next
        ld a,c
        or (hl)
        ld c,a
kr_next inc hl
        djnz kr_loop
        ld a,c
        ld (KEYS),a
        ld hl,dig_tab
        ld b,10
        ld a,255
        ld (KEYDIG),a
kd_loop ld a,(hl)
        inc hl
        out (3),a
        in a,(0x58)
        cpl
        and (hl)
        inc hl
        jr z,kd_next
        ld a,10
        sub b
        ld (KEYDIG),a
kd_next djnz kd_loop
        ld a,(KEYS)
        pop hl
        pop de
        pop bc
        ret
; sor, maszk, bit
key_tab db 2,64,1
        db 4,64,2
        db 3,4,4
        db 3,64,8
        db 7,32,16
        db 2,128,32
        db 7,8,64
        db 5,16,128
; szamjegyek 0-9: sor, maszk
dig_tab db 0,8, 0,64, 0,4, 0,2, 0,128, 0,1, 0,16, 1,128, 1,2, 1,4
; ---------- hang ----------
; beep A=hang(0-15) B=kepkocka
beep
        push bc
        push hl
        push de
        ld e,b
        add a,a
        ld h,0
        ld l,a
        ld bc,note_div
        add hl,bc
        ld a,(hl)
        out (4),a
        inc hl
        ld a,(hl)
        and 15
        or 0x10
        out (5),a
        ld a,1
        or 40
        out (6),a
        ld b,e
bp_wait call wait_frame
        djnz bp_wait
        xor a
        out (5),a
        ld a,1
        out (6),a

        pop de
        pop hl
        pop bc
        ret
note_div dw 3349,3392,3431,3468,3503,3537,3568,3598
        dw 3626,3652,3677,3701,3724,3746,3767,3787
; play_melody HL: hang(1-16,255 szunet,0 veg), hossz parok
play_melody ld a,(hl)
        or a
        ret z
        inc hl
        ld b,(hl)
        inc hl
        push hl
        cp 255
        jr z,pm_rest
        dec a
        call beep
        jr pm_next
pm_rest call wait_frame
        djnz pm_rest
pm_next pop hl
        jr play_melody
sfx_pick ld a,12
        ld b,3
        jp beep
sfx_hit ld a,2
        ld b,8
        jp beep
sfx_jump ld a,8
        ld b,4
        jp beep
sfx_shoot ld a,15
        ld b,2
        jp beep
sfx_boom ld a,0
        ld b,14
        jp beep
mel_title db 5,6, 8,6, 10,6, 13,12, 0
mel_win db 5,5, 8,5, 10,5, 13,5, 10,5, 13,14, 0
mel_lose db 8,8, 6,8, 4,8, 2,16, 0
; ---------- terkep ----------
; map_get D=sor E=oszlop -> A
map_get push hl
        push de
        ld h,0
        ld l,d
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld d,0
        add hl,de
        ld de,MAPBUF
        add hl,de
        ld a,(hl)
        pop de
        pop hl
        ret
; map_set D=sor E=oszlop A=ertek
map_set push hl
        push de
        push af
        ld h,0
        ld l,d
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld d,0
        add hl,de
        ld de,MAPBUF
        add hl,de
        pop af
        ld (hl),a
        pop de
        pop hl
        ret
; draw_map: MAPBUF sorok 2-22, oszlop 0-31, ertek=csempe
draw_map ld d,2
dm_row  ld e,0
dm_col  push de
        call map_get
        call draw_tile
        pop de
        inc e
        ld a,e
        cp 32
        jr c,dm_col
        inc d
        ld a,d
        cp 23
        jr c,dm_row
        ret
; add_score HL=noveles
add_score push de
        ex de,hl
        ld hl,(SCORE)
        add hl,de
        ld (SCORE),hl
        pop de
        jp hud
; lose_life: carry ha elfogyott
lose_life ld a,(LIVES)
        dec a
        ld (LIVES),a
        call hud
        ld a,(LIVES)
        or a
        ret nz
        scf
        ret
quit_sp dw 0
s_title db "TELEPES SZTRATEGIA - VIDEOTO",0
s_desc  db "GEPELES, KURZOR, TORLES, 20 ",0
s_ctrl  db "GEPELJ, NYILAK MOZGAS",0
s_ctrl2 db "BACKSPACE TORLES, ESC KILEP",0
s_press db "SPACE = INDITAS  ESC = KILEPES",0
s_rh    db "RETROHUB TVC AI JATEK",0
s_win   db "GYOZELEM!",0
s_lose  db "VEGE A JATEKNAK",0
s_again db "R = UJRA  ESC = KILEPES",0
s_pont  db "PONT:",0
s_elet  db "ELET:",0
s_ido   db "IDO:",0
s_blank db "                                ",0
font_data
        db 0,0,0,0,0,0,0,0,16,16,16,16,16,0,16,0
        db 40,40,0,0,0,0,0,0,20,20,126,40,124,40,120,0
        db 16,56,48,56,28,28,56,16,112,80,116,16,44,28,12,0
        db 56,32,48,48,124,108,60,0,16,16,0,0,0,0,0,0
        db 16,16,16,16,16,16,8,0,16,24,24,24,24,16,48,0
        db 16,60,60,16,0,0,0,0,0,0,16,16,124,16,16,0
        db 0,0,0,0,0,24,16,16,0,0,0,0,56,0,0,0
        db 0,0,0,0,0,24,24,0,4,8,8,16,16,32,32,0
        db 56,44,44,124,44,44,56,0,56,24,24,24,24,24,60,0
        db 56,12,12,8,16,32,124,0,56,12,12,24,12,12,120,0
        db 24,24,40,40,124,8,8,0,60,32,32,56,12,12,56,0
        db 28,32,32,120,44,44,56,0,124,12,8,24,24,16,48,0
        db 56,44,44,56,44,44,56,0,56,108,108,60,12,12,56,0
        db 0,0,24,24,0,24,24,0,0,0,24,24,0,24,16,16
        db 0,0,4,56,96,56,4,0,0,0,0,124,0,124,0,0
        db 0,0,96,56,12,56,96,0,56,44,12,24,16,0,16,0
        db 0,56,36,92,84,84,92,32,24,56,56,40,60,100,100,0
        db 120,108,108,120,108,100,124,0,24,52,32,32,32,52,24,0
        db 56,44,44,36,44,44,56,0,60,32,32,60,32,32,60,0
        db 60,32,32,60,32,32,32,0,24,52,32,96,44,52,28,0
        db 44,44,44,60,44,44,44,0,60,16,16,16,16,16,60,0
        db 60,12,12,12,12,8,56,0,108,104,120,120,104,108,100,0
        db 32,32,32,32,32,32,60,0,108,108,124,124,124,100,100,0
        db 100,116,116,124,124,108,108,0,56,44,100,100,100,44,56,0
        db 56,44,44,56,32,32,32,0,56,44,100,100,100,44,56,12
        db 120,108,108,120,104,108,100,0,56,36,32,56,12,12,56,0
        db 124,16,16,16,16,16,16,0,100,100,100,100,100,44,56,0
        db 100,108,44,40,56,56,24,0,68,68,84,124,124,44,44,0
        db 100,44,56,24,56,44,100,0,100,44,56,24,16,16,16,0
        db 60,12,24,24,48,32,124,0,16,16,16,16,16,16,24,0
        db 32,32,16,16,8,8,4,0,24,24,24,24,24,24,56,0
        db 24,44,0,0,0,0,0,0,0,0,0,0,0,0,0,0
tile_data
        db 0,0,0,0,0,0,0,0,255,129,189,165,165,189,129,255
        db 0,0,0,24,24,0,0,0,60,126,219,255,255,126,36,102
        db 60,126,219,255,255,255,255,165,16,16,146,124,56,108,130,0
        db 24,24,60,60,126,255,219,129,129,66,60,126,219,255,36,90
        db 60,126,219,255,255,126,195,195,8,12,14,255,255,14,12,8
        db 126,126,124,120,64,64,64,64,255,129,153,153,153,153,129,255
        db 255,129,255,16,255,129,255,0,120,132,132,120,16,20,16,20
        db 126,255,153,255,189,129,129,255,24,60,126,255,24,24,24,0
        db 24,60,126,255,153,153,153,255,126,129,255,255,126,255,66,165
        db 102,255,255,255,126,60,24,0,60,126,255,255,255,255,126,60
        db 153,255,219,255,90,255,165,129,60,66,153,153,153,153,66,60
        db 126,129,141,141,129,129,129,255,129,255,129,255,129,255,129,255
        db 126,255,129,255,129,255,129,126,0,204,51,0,204,51,0,0
        db 129,66,36,24,24,36,66,129,36,60,126,255,165,165,255,255
        db 24,60,36,60,126,255,165,36,24,24,60,126,255,255,126,60
        db 0,153,90,60,60,90,153,0,255,129,153,153,153,129,129,255
        db 8,8,60,126,255,255,165,255,24,153,126,255,255,126,153,24
        db 8,24,60,126,255,255,126,60,255,129,153,165,165,153,129,255
        db 24,24,0,24,24,0,24,24,24,24,60,60,60,24,60,0
        db 36,36,60,60,60,24,60,0,8,8,28,8,8,24,48,0
        db 64,76,94,255,165,165,255,255,0,60,126,255,219,255,126,0
        db 60,126,219,255,61,36,102,128,0,64,0,0,0,0,0,0
        db 0,0,0,0,2,0,0,0,204,204,51,51,204,204,51,51
        db 128,128,128,255,128,128,128,128,0,102,102,0,0,102,102,0
        db 60,126,60,24,124,40,68,130,60,126,60,24,56,16,48,76
        db 66,129,60,126,219,255,90,36,153,255,219,255,255,90,129,66
        db 1,3,7,15,27,63,127,223,128,192,224,240,216,252,254,251
tile_col db 3,1,3,2,1,2,2,2,2,3,1,2,1,2,2,1,2,1,2,3,1,2,1,2,2,1,2,3,3,1,2,1,1,2,2,1,3,3,1,2,1,3,1,3,3,1,1,2,2,2,2,1,2,2
EDX     equ 0xC030
EDY     equ 0xC031
EDPREV  equ 0xC032
EDHOLD  equ 0xC033
EDBLINK equ 0xC034
EDTEXT  equ 0xC400
game_start
        ld hl,ed_init
        ld de,EDTEXT
        ld bc,600
        ldir
        ld a,0
        ld (EDX),a
        ld a,2
        ld (EDY),a
        xor a
        ld (EDPREV),a
        ld (EDHOLD),a
        ld (EDBLINK),a
        call ed_draw_all
ed_loop call wait_frame
        call ed_scan
        ld b,a
        ld a,(EDPREV)
        cp b
        jr z,ed_held
        ld a,b
        ld (EDPREV),a
        xor a
        ld (EDHOLD),a
        ld a,b
        or a
        jr z,ed_blink
        call ed_handle
        jr ed_blink
ed_held ld a,b
        or a
        jr z,ed_blink
        ld a,(EDHOLD)
        inc a
        ld (EDHOLD),a
        cp 25
        jr c,ed_blink
        ld a,20
        ld (EDHOLD),a
        ld a,b
        call ed_handle
ed_blink ld a,(EDBLINK)
        inc a
        ld (EDBLINK),a
        and 15
        jr nz,ed_loop
        call ed_cursor_draw
        jp ed_loop
ed_scan ld hl,ed_keys
ed_sc_loop ld a,(hl)
        cp 255
        jr z,ed_sc_none
        out (3),a
        inc hl
        in a,(0x58)
        cpl
        and (hl)
        inc hl
        jr z,ed_sc_next
        ld a,(hl)
        ret
ed_sc_next inc hl
        jr ed_sc_loop
ed_sc_none xor a
        ret
ed_addr ld a,(EDY)
        ld h,0
        ld l,a
        add hl,hl
        ld d,h
        ld e,l
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        or a
        sbc hl,de
        ld a,(EDX)
        ld e,a
        ld d,0
        add hl,de
        ld de,EDTEXT
        add hl,de
        ret
ed_pos  ld a,(EDY)
        add a,2
        ld d,a
        ld a,(EDX)
        inc a
        ld e,a
        ret
ed_restore call ed_addr
        ld a,(hl)
        push af
        call ed_pos
        pop af
        ld b,a
        ld a,3
        ld (PCOL),a
        ld a,b
        jp put_char
ed_cursor_draw ld a,(EDBLINK)
        and 16
        jr z,ed_restore
        call ed_pos
        ld a,26
        jp draw_tile
ed_handle cp 27
        jp z,exit_basic
        push af
        call ed_restore
        pop af
        cp 8
        jp z,ed_back
        cp 13
        jp z,ed_enter
        cp 1
        jp z,ed_left
        cp 2
        jp z,ed_right
        cp 3
        jp z,ed_up
        cp 4
        jp z,ed_down
        cp 32
        jp c,ed_done
        push af
        call ed_addr
        pop af
        ld (hl),a
        push af
        call ed_pos
        pop af
        ld b,a
        ld a,3
        ld (PCOL),a
        ld a,b
        call put_char
        ld a,(EDX)
        inc a
        cp 30
        jp c,ed_setx
        ld a,(EDY)
        cp 19
        jp nc,ed_done
        inc a
        ld (EDY),a
        xor a
ed_setx ld (EDX),a
        jp ed_done
ed_back ld a,(EDX)
        or a
        jr nz,ed_back1
        ld a,(EDY)
        or a
        jp z,ed_done
        dec a
        ld (EDY),a
        ld a,29
        ld (EDX),a
        jr ed_erase
ed_back1 dec a
        ld (EDX),a
ed_erase call ed_addr
        ld (hl),32
        call ed_restore
        jp ed_done
ed_enter ld a,(EDY)
        cp 19
        jp nc,ed_done
        inc a
        ld (EDY),a
        xor a
        ld (EDX),a
        jp ed_done
ed_left ld a,(EDX)
        or a
        jp z,ed_done
        dec a
        ld (EDX),a
        jp ed_done
ed_right ld a,(EDX)
        cp 29
        jp nc,ed_done
        inc a
        ld (EDX),a
        jp ed_done
ed_up  ld a,(EDY)
        or a
        jp z,ed_done
        dec a
        ld (EDY),a
        jp ed_done
ed_down ld a,(EDY)
        cp 19
        jp nc,ed_done
        inc a
        ld (EDY),a
ed_done ld a,16
        ld (EDBLINK),a
        call ed_cursor_draw
        jp ed_status
ed_draw_all call cls
        ld a,2
        ld (PCOL),a
        ld d,0
        ld e,1
        ld hl,s_title
        call print_at
        ld a,3
        ld (PCOL),a
        ld d,1
        ld e,1
        ld hl,s_edhelp
        call print_at
        ld hl,EDTEXT
        ld d,2
ed_dt_row ld e,1
        ld b,30
ed_dt_col ld a,(hl)
        push hl
        push bc
        push de
        call put_char
        pop de
        pop bc
        pop hl
        inc hl
        inc e
        djnz ed_dt_col
        inc d
        ld a,d
        cp 22
        jr c,ed_dt_row
        ld d,23
        ld e,1
        ld hl,s_edhelp2
        call print_at
        jp ed_status
ed_status ld hl,EDTEXT
        ld bc,600
        ld de,0
ed_st_loop ld a,(hl)
        cp 32
        jr z,ed_st_next
        inc de
ed_st_next inc hl
        dec bc
        ld a,b
        or c
        jr nz,ed_st_loop
        ex de,hl
        ld a,3
        ld (PCOL),a
        ld d,23
        ld e,22
        jp print_num
s_edhelp db "GEPELJ - NYILAK: MOZGAS",0
s_edhelp2 db "ESC KILEP  KARAKTER:",0
ed_keys db 0,64,49,0,4,50,0,2,51,0,128,52,0,1,53,0,16,54,1,128,55,1,2,56,1,4,57,0,8,48,7,64,45,5,1,8,2,64,81,2,4,87,2,2,69,2,128,82,2,1,84,2,16,90,3,128,85,3,2,73,3,4,79,3,64,80,5,16,13,4,64,65,4,4,83,4,2,68,4,128,70,4,1,71,4,16,72,5,128,74,5,2,75,5,4,76,2,8,59,6,64,89,6,4,88,6,2,67,6,128,86,6,1,66,6,16,78,7,128,77,7,2,44,7,4,46,1,16,42,4,32,60,7,32,32,7,8,27,8,64,1,8,32,2,8,2,3,8,4,4,255
ed_init
        db 83,90,73,65,33,32,69,90,32,65,32,84,86,67,32,83,90,69,82,75
        db 69,83,90,84,79,46,32,32,32,32,71,69,80,69,76,74,32,86,65,76
        db 65,77,73,84,44,32,75,85,82,90,79,82,32,86,73,76,76,79,71,46
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
        db 32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32,32
