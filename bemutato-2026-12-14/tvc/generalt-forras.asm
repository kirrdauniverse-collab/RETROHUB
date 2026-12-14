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
        ld hl,420
        ld (TIMEV),hl
        ld a,5
        ld (SETSPD),a
        ld a,3
        ld (SETDIF),a
        ld a,1
        ld (SETSND),a
        xor a
        ld (SETDONE),a
        ld (SETSEL),a
        call loading_screen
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
        jr nz,go_settings
        bit 7,a
        jr nz,go_settings
        bit 6,a
        jp nz,exit_basic
        call wait_frame
        jr wait_start
go_game call cls
        call draw_background
        call hud
        jp game_start
go_settings call settings_screen
        call apply_settings
        jr go_game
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
loading_screen call cls
        ld d,2
        call load_brick_row
        ld d,20
        call load_brick_row
        ld d,4
        ld e,4
        ld a,43
        call draw_tile
        ld d,4
        ld e,13
        ld a,43
        call draw_tile
        ld d,4
        ld e,22
        ld a,43
        call draw_tile
        ld d,4
        ld e,28
        ld a,43
        call draw_tile
        ld d,13
        ld e,6
        ld a,43
        call draw_tile
        ld d,13
        ld e,25
        ld a,43
        call draw_tile
        ld a,2
        ld (PCOL),a
        ld d,6
        ld e,6
        ld hl,s_title
        call print_at
        ld a,3
        ld (PCOL),a
        ld d,8
        ld e,2
        ld hl,s_desc
        call print_at
        ld d,11
        ld e,5
        ld a,5
        call draw_tile
        ld d,11
        ld e,9
        ld a,18
        call draw_tile
        ld d,11
        ld e,14
        ld a,52
        call draw_tile
        ld d,11
        ld e,15
        ld a,53
        call draw_tile
        ld d,11
        ld e,19
        ld a,21
        call draw_tile
        ld d,11
        ld e,24
        ld a,10
        call draw_tile
        ld a,1
        ld (PCOL),a
        ld d,15
        ld e,11
        ld hl,s_loading
        call print_at
        ld e,6
load_bar push de
        ld d,17
        ld a,21
        call draw_tile
        ld b,3
load_wait push de
        push bc
        call wait_frame
        pop bc
        pop de
        djnz load_wait
        pop de
        inc e
        ld a,e
        cp 26
        jr c,load_bar
        ret
load_brick_row ld e,0
lbr_loop push de
        ld a,12
        call draw_tile
        pop de
        inc e
        ld a,e
        cp 32
        jr c,lbr_loop
        ret
s_loading db "BETOLTES...",0
draw_background ld d,1
dbg_row ld e,0
dbg_col push de
        xor a
        call draw_tile
        pop de
        inc e
        ld a,e
        cp 32
        jr c,dbg_col
        inc d
        ld a,d
        cp 24
        jr c,dbg_row
        ret
settings_screen call cls
        ld a,2
        ld (PCOL),a
        ld d,3
        ld e,2
        ld hl,s_settitle
        call print_at
        call set_draw
set_loop call wait_frame
        call keys_read
        ld a,(KEYSP)
        cpl
        ld b,a
        ld a,(KEYS)
        and b
        ld (TMP),a
        bit 6,a
        jp nz,exit_basic
        bit 4,a
        ret nz
        bit 7,a
        ret nz
        bit 0,a
        jr z,set_k1
        ld a,(SETSEL)
        or a
        jr nz,set_sel1
        ld a,3
set_sel1 dec a
        ld (SETSEL),a
        jp set_redraw
set_k1  ld a,(TMP)
        bit 1,a
        jr z,set_k2
        ld a,(SETSEL)
        inc a
        cp 3
        jr c,set_sel2
        xor a
set_sel2 ld (SETSEL),a
        jp set_redraw
set_k2  ld a,(TMP)
        bit 2,a
        jr z,set_k3
        ld b,255
        jr set_adj
set_k3  ld a,(TMP)
        bit 3,a
        jp z,set_loop
        ld b,1
set_adj ld a,(SETSEL)
        or a
        jr z,set_adj_spd
        cp 1
        jr z,set_adj_dif
        ld a,(SETSND)
        xor 1
        ld (SETSND),a
        jp set_redraw
set_adj_spd ld a,(SETSPD)
        add a,b
        cp 1
        jr c,set_redraw
        cp 10
        jr nc,set_redraw
        ld (SETSPD),a
        jp set_redraw
set_adj_dif ld a,(SETDIF)
        add a,b
        cp 1
        jr c,set_redraw
        cp 6
        jr nc,set_redraw
        ld (SETDIF),a
set_redraw call set_draw
        call sfx_pick
        jp set_loop
set_draw ld a,3
        ld (PCOL),a
        ld d,6
        ld e,2
        ld hl,s_setspd
        call print_at
        ld a,(SETSPD)
        add a,48
        ld d,6
        ld e,16
        call put_char
        ld d,8
        ld e,2
        ld hl,s_setdif
        call print_at
        ld a,(SETDIF)
        add a,48
        ld d,8
        ld e,16
        call put_char
        ld d,10
        ld e,2
        ld hl,s_setsnd
        call print_at
        ld a,(SETSND)
        or a
        ld hl,s_setoff
        jr z,set_snd1
        ld hl,s_seton
set_snd1 ld d,10
        ld e,16
        call print_at
        ld a,1
        ld (PCOL),a
        ld d,14
        ld e,2
        ld hl,s_sethelp
        call print_at
        ld d,15
        ld e,2
        ld hl,s_sethelp2
        call print_at
; valaszto jelolo
        ld b,3
        ld d,6
set_mk  push bc
        push de
        ld e,0
        ld a,32
        call put_char
        pop de
        pop bc
        inc d
        inc d
        djnz set_mk
        ld a,2
        ld (PCOL),a
        ld a,(SETSEL)
        add a,a
        add a,6
        ld d,a
        ld e,0
        ld a,62
        jp put_char
; apply_settings: nehezseg -> elet/ido, sebesseg elesites
apply_settings ld a,1
        ld (SETDONE),a
        ld a,(LIVES)
        ld b,a
        ld a,3
        ld hl,SETDIF
        sub (hl)
        add a,b
        cp 128
        jr nc,app_l1
        or a
        jr z,app_l1
        cp 10
        jr c,app_l2
        ld a,9
        jr app_l2
app_l1  ld a,1
app_l2  ld (LIVES),a
        ld a,(SETDIF)
        cp 3
        ret z
        jr c,app_time_add
        sub 3
        ld b,a
        ld hl,(TIMEV)
app_tsub ld de,30
        or a
        sbc hl,de
        jr nc,app_tsub2
        ld hl,30
        jr app_tdone
app_tsub2 djnz app_tsub
        jr app_tdone
app_time_add ld a,3
        ld hl,SETDIF
        sub (hl)
        ld b,a
        ld hl,(TIMEV)
app_tadd ld de,30
        add hl,de
        djnz app_tadd
        ld de,601
        or a
        sbc hl,de
        jr c,app_tdone2
        ld hl,600
        jr app_tdone
app_tdone2 add hl,de
app_tdone ld (TIMEV),hl
        ret
s_settitle db "BEALLITASOK",0
s_setspd db "SEBESSEG:",0
s_setdif db "NEHEZSEG:",0
s_setsnd db "HANG:",0
s_seton db "BE ",0
s_setoff db "KI ",0
s_sethelp db "Q/A VALASZT  O/P ALLIT",0
s_sethelp2 db "SPACE = INDITAS  ESC = KILEP",0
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
        or a
        jr nz,dt_nbg
        ld a,45
dt_nbg
        cp 3
        jr nz,dt_nh
        ld a,(FRAME)
        and 4
        ld a,48
        jr z,dt_nh
        ld a,49
dt_nh
        cp 7
        jr nz,dt_na
        ld a,(FRAME)
        and 8
        ld a,7
        jr z,dt_na
        ld a,50
dt_na
        cp 20
        jr nz,dt_nm
        ld a,(FRAME)
        and 8
        ld a,20
        jr z,dt_nm
        ld a,51
dt_nm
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
wait_frame ld a,(SETDONE)
        or a
        jr z,wf_sync
        ld a,(BEEPING)
        or a
        jr nz,wf_sync
        ld a,(SETSPD)
        cp 5
        jr z,wf_sync
        jr c,wf_slow
        ld hl,WAITCNT
        inc (hl)
        ld a,(SETSPD)
        cp 8
        ld a,(WAITCNT)
        jr c,wf_fast2
        and 3
        ret nz
        jr wf_sync
wf_fast2 and 1
        ret nz
        jr wf_sync
wf_slow ld a,5
        ld hl,SETSPD
        sub (hl)
        ld (WFCNT),a
        call wf_sync
wf_slow2 ld a,(WFCNT)
        or a
        ret z
        dec a
        ld (WFCNT),a
        call wf_sync
        jr wf_slow2
wf_sync ld hl,6000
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
        push af
        ld a,(SETSND)
        or a
        jr nz,bp_on
        pop af
        ret
bp_on   ld a,1
        ld (BEEPING),a
        pop af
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
        xor a
        ld (BEEPING),a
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
s_title db "ARCHEL CITY-BUILDERS",0
s_desc  db "ELKESZUL A VAROS!",0
s_ctrl  db "Q/A/O/P MOZGAS, 1/2/3 EPITES",0
s_ctrl2 db "4 KATONA 5 MUHELY 6 UT 7 ERO",0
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
WOOD    equ 0xC030
STONE   equ 0xC031
WEAPONS equ 0xC032
SOLDIERS equ 0xC033
ENERGY  equ 0xC034
ROADS   equ 0xC035
PLANTS  equ 0xC036
FORGES  equ 0xC037
BLD     equ 0xC038
PREVDIG equ 0xC039
game_start
        ld hl,map_data
        ld de,MAPBUF+64
        ld bc,672
        ldir
        call draw_map
        ld a,16
        ld (PX),a
        ld a,12
        ld (PY),a
        xor a
        ld (CNT),a
        ld (SOLDIERS),a
        ld (ENERGY),a
        ld (ROADS),a
        ld (PLANTS),a
        ld (FORGES),a
        ld a,6
        ld (WOOD),a
        ld a,4
        ld (STONE),a
        ld a,1
        ld (WEAPONS),a
        ld a,255
        ld (PREVDIG),a
        ld hl,100
        ld (SCORE),hl
        call hud
        call set_status
        call draw_player
set_loop call wait_frame
        call keys_read
        bit 6,a
        jp nz,exit_basic
        call tick_time
        jp c,lose_game
        ld a,(KEYS)
        bit 4,a
        jr z,set_keys
        ld a,(KEYSP)
        bit 4,a
        jr nz,set_keys
        call set_harvest
set_keys
        ld a,(KEYDIG)
        ld b,a
        ld a,(PREVDIG)
        cp b
        jp z,set_move
        ld a,b
        ld (PREVDIG),a
        cp 1
        jr z,set_build
        cp 2
        jr z,set_build
        cp 3
        jr z,set_build
        cp 4
        jr z,set_build
        cp 5
        jr z,set_build
        cp 6
        jr z,set_build
        cp 7
        jr z,set_build
        jp set_move
set_build ld (TMP),a
        ld (BLD),a
        ld a,(KEYSP)
        or a
        jp nz,set_move
        call set_pay
        jp nc,set_move
        ld a,(PY)
        ld d,a
        ld a,(PX)
        ld e,a
        ld a,(TMP)
        cp 1
        ld a,16
        jr z,set_put
        ld a,(TMP)
        cp 2
        ld a,27
        jr z,set_put
        ld a,(TMP)
        cp 3
        ld a,34
        jr z,set_put
        ld a,(TMP)
        cp 4
        ld a,42
        jr z,set_put
        ld a,(TMP)
        cp 5
        ld a,40
        jr z,set_put
        ld a,(TMP)
        cp 6
        ld a,36
        jr z,set_put
        ld a,40
set_put call map_set
        call draw_tile
        call sfx_jump
        call hud
        call set_status
        ld a,(BLD)
        cp 4
        jr nz,set_not_soldier
        ld a,(SOLDIERS)
        inc a
        ld (SOLDIERS),a
        jp set_count
set_not_soldier cp 5
        jr nz,set_modcount
        ld a,(FORGES)
        inc a
        ld (FORGES),a
set_modcount ld a,(BLD)
        cp 6
        jr nz,set_not_road
        ld a,(ROADS)
        inc a
        ld (ROADS),a
        jp set_count
set_not_road cp 7
        jr nz,set_count
        ld a,(PLANTS)
        inc a
        ld (PLANTS),a
        ld a,(ENERGY)
        add a,5
        ld (ENERGY),a
set_count ld a,(BLD)
        cp 6
        jr z,set_goalchk
        ld a,(CNT)
        inc a
        ld (CNT),a
set_goalchk call set_goal_check
        call set_status
        call draw_player
set_move ld a,(FRAME)
        and 3
        jp nz,set_loop
        call move_try
        jr nc,set_earn
        ld a,(GY)
        ld d,a
        ld a,(GX)
        ld e,a
        call map_get
        call erase_player
        ld a,(GX)
        ld (PX),a
        ld a,(GY)
        ld (PY),a
        call draw_player
set_earn ld a,(FRAME)
        or a
        jp nz,set_loop
        ld a,(CNT)
        or a
        jp z,set_loop
        ld b,a
        ld a,0
set_e2  add a,6
        djnz set_e2
; ut melletti epulet es energia: jovedelem-bonusz / hiany
        ld b,a
        ld a,(ROADS)
        add a,a
        add a,b
        ld b,a
        ld a,(ENERGY)
        ld c,a
        ld a,(CNT)
        cp c
        jr c,set_eok
        jr z,set_eok
        ld a,b
        rrca
        and 127
        ld b,a
set_eok ld a,b
        ld h,0
        ld l,a
        call add_score
        call sfx_pick
; muhely fegyvert termel, varos neha fegyvert ad
        ld a,(FORGES)
        or a
        jr z,set_noforge
        ld b,a
        ld a,(WEAPONS)
set_fw  inc a
        djnz set_fw
        ld (WEAPONS),a
set_noforge call rand
        and 3
        jr nz,set_noweap
        ld a,(WEAPONS)
        inc a
        ld (WEAPONS),a
set_noweap
        call set_status
        call set_goal_check
        jp set_loop
; set_pay: TMP=epulet, carry = kifizetve
set_pay ld a,(TMP)
        cp 1
        jp z,sp_house
        cp 2
        jp z,sp_town
        cp 3
        jp z,sp_farm
        cp 4
        jp z,sp_soldier
        cp 5
        jp z,sp_forge
        cp 6
        jp z,sp_road
        jp sp_plant
sp_house ld a,(WOOD)
        cp 2
        jp c,sp_no
        ld a,(STONE)
        cp 1
        jp c,sp_no
        ld a,(WOOD)
        sub 2
        ld (WOOD),a
        ld a,(STONE)
        dec a
        ld (STONE),a
        scf
        ret
sp_town ld a,(WOOD)
        cp 4
        jp c,sp_no
        ld a,(STONE)
        cp 3
        jp c,sp_no
        ld a,(WOOD)
        sub 4
        ld (WOOD),a
        ld a,(STONE)
        sub 3
        ld (STONE),a
        scf
        ret
sp_farm ld a,(WOOD)
        cp 2
        jp c,sp_no
        ld a,(WOOD)
        sub 2
        ld (WOOD),a
        scf
        ret
sp_soldier ld a,(WEAPONS)
        cp 1
        jp c,sp_no
        ld hl,(SCORE)
        ld de,50
        or a
        sbc hl,de
        jp c,sp_no
        ld (SCORE),hl
        ld a,(WEAPONS)
        dec a
        ld (WEAPONS),a
        call hud
        scf
        ret
sp_forge ld a,(WOOD)
        cp 3
        jp c,sp_no
        ld a,(STONE)
        cp 2
        jp c,sp_no
        ld a,(WOOD)
        sub 3
        ld (WOOD),a
        ld a,(STONE)
        sub 2
        ld (STONE),a
        scf
        ret
sp_road ld hl,5
        jp sp_money
sp_plant ld hl,80
        jp sp_money
sp_money ex de,hl
        ld hl,(SCORE)
        or a
        sbc hl,de
        jp c,sp_no
        ld (SCORE),hl
        call hud
        scf
        ret
sp_no   call sfx_hit
        or a
        ret
set_harvest ld a,(PY)
        ld d,a
        ld a,(PX)
        ld e,a
        call map_get
        cp 15
        jr z,sh_wood
        cp 41
        jr z,sh_stone
        ret
sh_wood ld a,(PY)
        ld d,a
        ld a,(PX)
        ld e,a
        ld a,0
        call map_set
        call draw_tile
        ld a,(WOOD)
        add a,3
        ld (WOOD),a
        call sfx_pick
        jp set_status
sh_stone ld a,(PY)
        ld d,a
        ld a,(PX)
        ld e,a
        ld a,0
        call map_set
        call draw_tile
        ld a,(STONE)
        add a,3
        ld (STONE),a
        call sfx_pick
        jp set_status
set_goal_check
        ld a,(CNT)
        cp 8
        ret c
        ld a,(SOLDIERS)
        cp 6
        ret c
        ld a,(ENERGY)
        cp 50
        ret c
        ld hl,(SCORE)
        ld de,200
        or a
        sbc hl,de
        ret c
        jp win_game
set_status ld d,1
        call clear_text_row
        ld d,23
        call clear_text_row
        ld a,3
        ld (PCOL),a
        ld d,1
        ld e,0
        ld hl,s_res
        call print_at
        ld a,(WOOD)
        ld d,1
        ld e,3
        call print_2dig
        ld a,(STONE)
        ld d,1
        ld e,9
        call print_2dig
        ld a,(WEAPONS)
        ld d,1
        ld e,18
        call print_2dig
        ld a,(SOLDIERS)
        ld d,1
        ld e,25
        call print_2dig
        ld a,(ENERGY)
        ld d,1
        ld e,30
        call print_2dig
        ld a,2
        ld (PCOL),a
        ld d,23
        ld e,0
        ld hl,s_setgoal
        jp print_at
s_res   db "FA:00 KO:00 FEGYV:00 KAT:00 E:00",0
s_setgoal db "ELKESZUL A VAROS! SPACE=ARATAS",0
move_try ld a,(PX)
        ld (GX),a
        ld a,(PY)
        ld (GY),a
        ld a,(KEYS)
        bit 0,a
        jr z,mt1
        ld a,(GY)
        dec a
        ld (GY),a
        jr mt_chk
mt1     bit 1,a
        jr z,mt2
        ld a,(GY)
        inc a
        ld (GY),a
        jr mt_chk
mt2     bit 2,a
        jr z,mt3
        ld a,(GX)
        dec a
        ld (GX),a
        jr mt_chk
mt3     bit 3,a
        jr z,mt_no
        ld a,(GX)
        inc a
        ld (GX),a
mt_chk  ld a,(GY)
        ld d,a
        ld a,(GX)
        ld e,a
        call map_get
        cp 1
        jr z,mt_no
        cp 12
        jr z,mt_no
        scf
        ret
mt_no   or a
        ret
; draw_player / erase_player (PX,PY)
draw_player ld a,(PY)
        ld d,a
        ld a,(PX)
        ld e,a
        ld a,3
        jp draw_tile
erase_player ld a,(PY)
        ld d,a
        ld a,(PX)
        ld e,a
        call map_get
        jp draw_tile
map_data
        db 15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,15,0,0,0,0,0,0,0,0,0,41,0,0,0,0,0,0,0,0,0,0,15,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,41,0,0,0,0,0,0,0,0,0,0,0,0,0,0,41,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,15,0,0,0,0,15,0,0,0,0,0,15,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,41,0,0,0,0,0,0,0,0,0,0,0,0,0,0,41,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,15,0,0,0,0,0,0,0,0,0,41,0,0,0,0,0,0,0,0,0,0,15,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15
        db 15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15
