; LABIRINTUS - ZX81 + 16K, pure Z80 machine code.
; Written for Sanyi to prove the RETROHUB AI can generate real
; machine code, not only BASIC. BASIC is just a launcher:
; 1 REM <this code> / 2 SLOW / 3 RAND USR 16514 (autostart).
;
; The maze is generated procedurally on every game with a
; randomized depth-first search (recursive backtracker) over a
; 15x9 cell grid, carved directly into the display file.
; Reach the exit (inverse E) before the countdown ends.
; Keys: 5 left, 6 down, 7 up, 8 right (ZX81 cursor keys),
; R restarts the level. Winning raises the level and shortens
; the time limit.
;
; Keyboard is read through LAST_K (16421), the value the ROM
; display routine scans once per frame in SLOW mode. Direct
; IN A,(254) polling would restart VSYNC and freeze the picture
; in strict emulators (the MUSE81 lesson). Only valid ZX81
; character codes are ever written to the display file.
        cpu z80
DFILESV equ 16396               ; system variable: D_FILE ptr
FRAMES  equ 16436
WALL    equ 136                 ; dense grey chequered block
PLAYER  equ 180                 ; inverse O
EXITC   equ 170                 ; inverse E
CELLSX  equ 15
CELLSY  equ 9
        * = 16514
start   ld sp,0x7ff0
        xor a
        ld (16418),a            ; DF_SZ=0: show all 24 DFILE rows,
                                ; no edit-line lower screen
        ld hl,(DFILESV)         ; repair row terminators in case
        ld b,25                 ; the loader collapsed/expanded
        ld de,33                ; the display file
stterm  ld (hl),118
        add hl,de
        djnz stterm
        di                      ; interrupts belong to the ROM
                                ; display routine; SLOW picture
                                ; generation runs on NMI
        ld hl,65535
        ld (16421),hl           ; LAST_K = no key
        ld hl,(FRAMES)
        ld a,h
        or l
        jr nz,stseed
        ld hl,0xace1
stseed  ld (seed),hl
        ld a,1
        ld (level),a
        call title_screen
        call wait_key           ; seed churns while waiting
        ; time = 63 - 3*level, minimum 24 (level 1 = 60 s)
new_level        ld a,63
        ld b,0
        ld a,(level)
        ld b,a
        ld a,63
tlcalc  sub 3
        djnz tlcalc
        cp 24
        jr nc,tlok
        ld a,24
tlok    ld (timeleft),a
        ld a,50
        ld (tick),a
        xor a
        ld (cooldown),a
        ld hl,0
        ld (moves),hl
        call draw_frame
        call gen_maze
        ld a,2                  ; player start: row 4, col 2
        ld (px),a
        ld a,4
        ld (py),a
        call draw_player
        ld a,20                 ; exit: row 20, col 30
        ld c,30
        ld b,EXITC
        call put_cell
        call update_hud
        ld a,22
        call clear_row
        xor a
        ld (invflag),a
        ld d,22
        ld e,6
        ld hl,s_goal
        call print_str
        ld a,23
        call clear_row
        ld d,23
        ld e,1
        ld hl,s_keys
        call print_str
play_loop       call wait_frame
        ld a,(cooldown)
        or a
        jr z,plkey
        dec a
        ld (cooldown),a
plkey   call poll_key
        jp nc,pltime
        cp 55                   ; R = restart level
        jr z,plrestart
        cp 33                   ; 5 = left
        jr z,plleft
        cp 34                   ; 6 = down
        jr z,pldown
        cp 35                   ; 7 = up
        jr z,plup
        cp 36                   ; 8 = right
        jr z,plright
        jp pltime
plrestart       call wait_release
        jp new_level
plleft  ld a,255
        ld (dx),a
        xor a
        ld (dy),a
        jr plmove
pldown  xor a
        ld (dx),a
        ld a,1
        ld (dy),a
        jr plmove
plup    xor a
        ld (dx),a
        ld a,255
        ld (dy),a
        jr plmove
plright ld a,1
        ld (dx),a
        xor a
        ld (dy),a
plmove  ld a,(cooldown)
        or a
        jr nz,pltime            ; repeat-rate limit while held
        ld a,(px)
        ld b,a
        ld a,(dx)
        add a,b
        ld (tx),a
        ld a,(py)
        ld b,a
        ld a,(dy)
        add a,b
        ld (ty),a
        ld a,(ty)
        ld b,a
        ld a,(tx)
        ld c,a
        ld a,b
        call get_cell           ; A = target cell content
        cp WALL
        jr z,pltime             ; wall: stay put
        ld (targetc),a
        ld a,(py)               ; erase old player cell
        ld b,a
        ld a,(px)
        ld c,a
        ld a,b
        ld b,0
        call put_cell
        ld a,(tx)
        ld (px),a
        ld a,(ty)
        ld (py),a
        call draw_player
        ld hl,(moves)
        inc hl
        ld (moves),hl
        ld a,6
        ld (cooldown),a
        call update_hud
        ld a,(targetc)
        cp EXITC
        jr z,win
pltime  ld a,(tick)
        dec a
        ld (tick),a
        jp nz,play_loop
        ld a,50                 ; 50 frames = 1 second (PAL)
        ld (tick),a
        ld a,(timeleft)
        dec a
        ld (timeleft),a
        call update_hud
        ld a,(timeleft)
        or a
        jr z,lose
        jp play_loop
win     ld a,22
        call clear_row
        ld a,1
        ld (invflag),a
        ld d,22
        ld e,2
        ld hl,s_win
        call print_str
        xor a
        ld (invflag),a
        ld a,(level)
        cp 9
        jr nc,winwait
        inc a
        ld (level),a
winwait call wait_release
        call wait_key
        jp new_level
lose    ld a,22
        call clear_row
        ld a,1
        ld (invflag),a
        ld d,22
        ld e,2
        ld hl,s_lose
        call print_str
        xor a
        ld (invflag),a
        ld a,1
        ld (level),a
        call wait_release
        call wait_key
        jp new_level

; ---------------------------------------------------------------
; Title screen
title_screen    call clear_screen
        ld a,1
        ld (invflag),a
        ld a,0
        call clear_row
        ld d,0
        ld e,0
        ld hl,s_title
        call print_str
        xor a
        ld (invflag),a
        ld d,4
        ld e,4
        ld hl,s_start1
        call print_str
        ld d,6
        ld e,5
        ld hl,s_start2
        call print_str
        ld d,9
        ld e,1
        ld hl,s_keys
        call print_str
        ld d,12
        ld e,6
        ld hl,s_legend
        call print_str
        ld d,16
        ld e,7
        ld hl,s_press
        call print_str
        ld d,20
        ld e,3
        ld hl,s_credit
        call print_str
        ret

draw_frame      call clear_screen
        ld a,1
        ld (invflag),a
        ld d,0
        ld e,0
        ld hl,s_title
        call print_str
        xor a
        ld (invflag),a
        ld d,2
        ld e,5
        ld hl,s_hint
        call print_str
        ret

; HUD row 1: "IDO:45 SZINT:1 LEPESEK:000"
update_hud      xor a
        ld (invflag),a
        ld d,1
        ld e,0
        ld hl,s_hud
        call print_str
        ld a,(timeleft)
        ld d,1
        ld e,4
        call print_2digit
        ld a,(level)
        add a,28
        ld b,a
        ld a,1
        ld c,13
        call put_cell
        ; moves, 3 digits at row 1 col 23
        ld hl,(moves)
        ld b,0                  ; hundreds
uh100   ld de,100
        ld a,h
        or a
        jr nz,uh100sub
        ld a,l
        cp 100
        jr c,uh10init
uh100sub        or a
        sbc hl,de
        inc b
        jr uh100
uh10init        ld a,b
        add a,28
        ld b,a
        push hl
        ld a,1
        ld c,23
        call put_cell
        pop hl
        ld b,0                  ; tens
uh10    ld a,l
        cp 10
        jr c,uh1
        sub 10
        ld l,a
        inc b
        jr uh10
uh1     ld a,b
        add a,28
        ld b,a
        push hl
        ld a,1
        ld c,24
        call put_cell
        pop hl
        ld a,l
        add a,28
        ld b,a
        ld a,1
        ld c,25
        call put_cell
        ret

; print_2digit: A = value 0-99, D = row, E = col
print_2digit    ld b,0
p2loop  cp 10
        jr c,p2done
        sub 10
        inc b
        jr p2loop
p2done  ld c,a                  ; ones
        ld a,b
        add a,28
        ld b,a                  ; tens char
        push bc
        ld a,d
        push de
        ld c,e
        call put_cell
        pop de
        pop bc
        ld a,c
        add a,28
        ld b,a
        ld a,d
        inc e
        ld c,e
        call put_cell
        ret

draw_player     ld a,(py)
        ld b,a
        ld a,(px)
        ld c,a
        ld a,b
        ld b,PLAYER
        call put_cell
        ret

; ---------------------------------------------------------------
; Maze generation: randomized DFS over 15x9 cells.
; Display: maze rows 3..21, cols 1..31; cell (x,y) centre is
; row 4+2y, col 2+2x. Everything starts as wall, centres and
; passages are carved to blank.
gen_maze        ld a,3
gmfill  push af
        ld c,WALL
        call fill_row
        pop af
        inc a
        cp 22
        jr nz,gmfill
        ld hl,visited
        ld b,135
        xor a
gmclr   ld (hl),a
        inc hl
        djnz gmclr
        xor a
        ld (curx),a
        ld (cury),a
        ld (stackn),a
        call mark_cur
        call carve_cur
gmloop  call collect_neigh
        ld a,(neighn)
        or a
        jr z,gmpop
        ; choose random neighbour: rnd mod neighn
        call rnd8
        ld c,a
        ld a,(neighn)
        ld b,a
        ld a,c
gmmod   cp b
        jr c,gmpick
        sub b
        jr gmmod
gmpick  add a,a                 ; index*2
        ld e,a
        ld d,0
        ld hl,neigh
        add hl,de
        ld a,(hl)
        ld (nx),a
        inc hl
        ld a,(hl)
        ld (ny),a
        call push_cur
        call carve_wall
        ld a,(nx)
        ld (curx),a
        ld a,(ny)
        ld (cury),a
        call mark_cur
        call carve_cur
        jr gmloop
gmpop   ld a,(stackn)
        or a
        ret z                   ; stack empty: maze complete
        call pop_cur
        jr gmloop

collect_neigh   xor a
        ld (neighn),a
        ld a,(cury)             ; up
        or a
        jr z,cn_down
        ld a,(curx)
        ld (nx),a
        ld a,(cury)
        dec a
        ld (ny),a
        call try_add
cn_down ld a,(cury)             ; down
        cp CELLSY-1
        jr z,cn_left
        ld a,(curx)
        ld (nx),a
        ld a,(cury)
        inc a
        ld (ny),a
        call try_add
cn_left ld a,(curx)             ; left
        or a
        jr z,cn_right
        dec a
        ld (nx),a
        ld a,(cury)
        ld (ny),a
        call try_add
cn_right        ld a,(curx)             ; right
        cp CELLSX-1
        ret z
        inc a
        ld (nx),a
        ld a,(cury)
        ld (ny),a
        call try_add
        ret

try_add call visited_nxny
        or a
        ret nz                  ; already visited
        ld a,(neighn)
        add a,a
        ld e,a
        ld d,0
        ld hl,neigh
        add hl,de
        ld a,(nx)
        ld (hl),a
        inc hl
        ld a,(ny)
        ld (hl),a
        ld a,(neighn)
        inc a
        ld (neighn),a
        ret

; visited index = y*15+x
visited_nxny    ld a,(ny)
        ld b,a
        add a,a
        add a,a
        add a,a
        add a,a                 ; y*16
        sub b                   ; y*15
        ld b,a
        ld a,(nx)
        add a,b
        ld e,a
        ld d,0
        ld hl,visited
        add hl,de
        ld a,(hl)
        ret

mark_cur        ld a,(curx)
        ld (nx),a
        ld a,(cury)
        ld (ny),a
        ld a,(ny)
        ld b,a
        add a,a
        add a,a
        add a,a
        add a,a
        sub b
        ld b,a
        ld a,(nx)
        add a,b
        ld e,a
        ld d,0
        ld hl,visited
        add hl,de
        ld (hl),1
        ret

carve_cur       ld a,(curx)
        add a,a
        add a,2
        ld c,a
        ld a,(cury)
        add a,a
        add a,4
        ld b,0
        call put_cell
        ret

; carve the wall cell between (curx,cury) and (nx,ny)
carve_wall      ld a,(curx)
        add a,a
        add a,2
        ld (wallc),a
        ld a,(cury)
        add a,a
        add a,4
        ld (wallr),a
        ld a,(nx)
        ld b,a
        ld a,(curx)
        cp b
        jr z,cwvert
        jr c,cwright            ; curx < nx: wall to the right
        ld a,(wallc)
        dec a
        ld (wallc),a
        jr cwdone
cwright ld a,(wallc)
        inc a
        ld (wallc),a
        jr cwdone
cwvert  ld a,(ny)
        ld b,a
        ld a,(cury)
        cp b
        jr c,cwdown             ; cury < ny: wall below
        ld a,(wallr)
        dec a
        ld (wallr),a
        jr cwdone
cwdown  ld a,(wallr)
        inc a
        ld (wallr),a
cwdone  ld a,(wallc)
        ld c,a
        ld a,(wallr)
        ld b,0
        call put_cell
        ret

push_cur        ld a,(stackn)
        ld e,a
        ld d,0
        sla e
        rl d
        ld hl,stackbuf
        add hl,de
        ld a,(curx)
        ld (hl),a
        inc hl
        ld a,(cury)
        ld (hl),a
        ld a,(stackn)
        inc a
        ld (stackn),a
        ret

pop_cur ld a,(stackn)
        dec a
        ld (stackn),a
        ld e,a
        ld d,0
        sla e
        rl d
        ld hl,stackbuf
        add hl,de
        ld a,(hl)
        ld (curx),a
        inc hl
        ld a,(hl)
        ld (cury),a
        ret

; xorshift16 PRNG, returns A = high byte
rnd8    ld hl,(seed)
        ld d,h                  ; HL ^= HL << 7
        ld e,l
        ld b,7
rndsh1  sla e
        rl d
        djnz rndsh1
        ld a,h
        xor d
        ld h,a
        ld a,l
        xor e
        ld l,a
        ld e,h                  ; HL ^= HL >> 9
        srl e
        ld a,l
        xor e
        ld l,a
        ld a,h                  ; HL ^= HL << 8
        xor l
        ld h,a
        ld (seed),hl
        ld a,h
        ret

; ---------------------------------------------------------------
; Display helpers. DFILE: 0x76, then 24 rows of 32 + 0x76.
rowaddr ld hl,(DFILESV)
        inc hl
        or a
        ret z
        ld b,a
        ld de,33
raloop  add hl,de
        djnz raloop
        ret

        ; A=row, C=col -> HL
cell_addr        push bc
        call rowaddr
        pop bc
        ld b,0
        add hl,bc
        ret

        ; A=row, C=col, B=char
put_cell        push bc
        call cell_addr
        pop bc
        ld (hl),b
        ret

        ; A=row, C=col -> A=content
get_cell        call cell_addr
        ld a,(hl)
        ret

clear_row       call rowaddr
        ld b,32
        xor a
crloop  ld (hl),a
        inc hl
        djnz crloop
        ret

        ; A=row, C=char
fill_row        call rowaddr
        ld b,32
frloop  ld (hl),c
        inc hl
        djnz frloop
        ret

clear_screen    xor a
csloop  push af
        call clear_row
        pop af
        inc a
        cp 24
        jr nz,csloop
        ret

; print_str: D=row, E=col, HL=string (255 end), invflag 0/1
print_str       ld a,d
        push de
        push hl
        call rowaddr
        pop de                  ; DE = string
        pop bc                  ; B=row, C=col
        ld b,0
        add hl,bc
psloop  ld a,(de)
        cp 255
        ret z
        ld b,a
        ld a,(invflag)
        or a
        ld a,b
        jr z,psstore
        add a,128
psstore ld (hl),a
        inc hl
        inc de
        inc c                   ; truncate at column 32: never
        ld a,c                  ; overwrite the row terminator
        cp 32
        ret z
        jr psloop

; ---------------------------------------------------------------
; Keyboard via LAST_K (see header). Returns ZX81 char code in
; A with carry set; carry clear = no (mapped) key.
poll_key        ld hl,(seed)            ; churn seed while polling
        inc hl
        ld (seed),hl
        ld bc,(16421)           ; C=row mask, B=column/shift
        ld a,c
        cp 255
        jr z,pknone
        ld hl,keyrows
        ld e,0
pkrow   ld a,(hl)
        cp c
        jr z,pkrowfound
        inc hl
        inc e
        ld a,e
        cp 8
        jr nz,pkrow
        jr pknone
pkrowfound      ld a,e
        ld (keyrowidx),a
        ld a,b
        and 1
        ld (shiftstate),a
        ld a,b
        rrca
        ld e,a
        ld d,0
pkbit   ld a,e
        bit 0,a
        jr z,pkbitfound
        srl e
        inc d
        ld a,d
        cp 5
        jr nz,pkbit
        jr pknone
pkbitfound      ld a,d
        ld (keybit),a
        ld a,(keyrowidx)
        ld b,a
        add a,a
        add a,a
        add a,b
        ld b,a
        ld a,(keybit)
        add a,b
        ld e,a
        ld d,0
        ld a,(shiftstate)
        or a
        jr nz,pkunshift
        ld hl,keymap_shift
        jr pkmap
pkunshift       ld hl,keymap
pkmap   add hl,de
        ld a,(hl)
        cp 254
        jr z,pknone
        scf
        ret
pknone  or a
        ret

wait_frame      ld a,(FRAMES)
        ld b,a
        ld hl,6000
wfloop  ld a,(FRAMES)
        cp b
        ret nz
        dec hl
        ld a,h
        or l
        jr nz,wfloop
        ret

wait_release    ld hl,(16421)
        ld a,h
        and l
        cp 255
        ret z
        call wait_frame
        jr wait_release

wait_key        call poll_key
        jr c,wkdone
        call wait_frame
        jr wait_key
wkdone  push af
        call wait_release
        pop af
        ret

; ---------------------------------------------------------------
invflag db 0
level   db 1
timeleft db 60
tick    db 50
cooldown db 0
px      db 2
py      db 4
tx      db 0
ty      db 0
dx      db 0
dy      db 0
targetc db 0
curx    db 0
cury    db 0
nx      db 0
ny      db 0
wallr   db 0
wallc   db 0
neighn  db 0
stackn  db 0
keyrowidx db 0
keybit  db 0
shiftstate db 1
moves   dw 0
seed    dw 0xace1
neigh   ds 8
visited ds 135
stackbuf ds 270

keyrows db 0xfe,0xfd,0xfb,0xf7,0xef,0xdf,0xbf,0x7f
keymap  db 254,63,61,40,59
        db 38,56,41,43,44
        db 54,60,42,55,57
        db 29,30,31,32,33
        db 28,37,36,35,34
        db 53,52,46,58,62
        db 118,49,48,47,45
        db 0,27,50,51,39
keymap_shift    db 254,14,12,15,24
        db 254,254,254,254,254
        db 254,254,254,254,254
        db 254,254,254,254,254
        db 255,254,254,254,254
        db 11,25,254,254,254
        db 118,20,21,22,254
        db 254,26,18,19,23

        include strings.inc
code_end db 0
