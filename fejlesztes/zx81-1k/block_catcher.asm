; RETROHUB modification, 2026-12-25: 1 KB block-catcher template with
; eight active rows, sixteen empty rows, parameters and proof files.
; See NOTICE.md for reference authors and licenses.
TARGET equ 3
START_LIVES equ 3
START_SPEED equ 4
START_COL equ 15
BLOCK_TOP equ 2
PLAYER_ROW equ 6
BLOCK_STEP equ 3
PLAYER_CHAR equ 52
BLOCK_CHAR equ 23
DELAY equ 65535
DISPLAY_ROWS equ 8

   org $4009






basic    ld h,dfile/256
         jr init1
         db 236
         db 212, 28
         db 126,143,0,18

eline    dw last
chadd    dw last-1
         db 0,0,0,0,0,0
berg     db 0
mem      db 0,0

init1    ld l, dfile mod 256
         jr init2

lastk    db 255,255,255
margin   db 55

nxtlin   dw basic

flagx    equ init2+2
init2    ld (basic+3),hl
         ld l, vars mod 256
         db 0
         db 0
         ld h, vars/256

frames   db $37
         db $e9

         xor a
         ex af, af'
         jp gamecode

cdflag   db 64




gamecode
         xor a
         ld sp,stack_top
wait_start
         call get_key
         or a
         jr z,wait_start
         call wait_release
         jp start_game

start_game
         xor a
         ld (score),a
         ld (tick),a
         ld a,START_LIVES
         ld (lives),a
         ld a,START_SPEED
         ld (speed),a
         ld a,START_COL
         ld (player_x),a
         ld a,START_COL
         ld (block_x),a
         ld a,BLOCK_TOP
         ld (block_y),a
         call clear_screen
         call draw_hud
         call draw_player
         call draw_block
main_loop
         call get_key
         or a
         jr z,check_timer
         cp 1
         jr z,move_left
         cp 4
         jr z,move_right
         jr check_timer
move_left
         ld a,(player_x)
         or a
         jr z,wait_key_release
         call erase_player
         ld a,(player_x)
         dec a
         ld (player_x),a
         call draw_player
         jr wait_key_release
move_right
         ld a,(player_x)
         cp 31
         jr z,wait_key_release
         call erase_player
         ld a,(player_x)
         inc a
         ld (player_x),a
         call draw_player
wait_key_release
         call get_key
         or a
         jr nz,wait_key_release
check_timer
         call delay
         ld a,(tick)
         inc a
         ld (tick),a
         ld b,a
         ld a,(speed)
         cp b
         jr nz,main_loop
         xor a
         ld (tick),a
         call fall_block
         jr main_loop


row_addr
         push de
         ld l,a
         ld h,0
         add hl,hl
         ld de,row_table
         add hl,de
         ld e,(hl)
         inc hl
         ld d,(hl)
         ex de,hl
         pop de
         ret


set_cell
         push bc
         call row_addr
         pop bc
         ld d,b
         ld b,0
         add hl,bc
         ld (hl),d
         ret


print
         ld d,c
         push hl
         call row_addr
         ld b,0
         ld c,d
         add hl,bc
         ex de,hl
         pop hl
print_loop
         ld a,(hl)
         cp 255
         ret z
         ld (de),a
         inc hl
         inc de
         jr print_loop

clear_screen
         xor a
         ld d,a
cs_row
         ld a,d
         call row_addr
         ld b,32
         xor a
cs_loop
         ld (hl),a
         inc hl
         djnz cs_loop
         ld a,d
         inc a
         ld d,a
         cp DISPLAY_ROWS
         jr nz,cs_row
         ret


player_cell
         ld a,(player_x)
         ld c,a
         ld a,PLAYER_ROW
         call set_cell
         ret
draw_player
         ld b,PLAYER_CHAR
         call player_cell
         ret
erase_player
         ld b,0
         call player_cell
         ret


block_cell
         ld a,(block_y)
         push af
         ld a,(block_x)
         ld c,a
         pop af
         call set_cell
         ret
draw_block
         ld b,BLOCK_CHAR
         call block_cell
         ret
erase_block
         ld b,0
         call block_cell
         ret


draw_hud
         ld a,0
         ld c,0
         ld hl,hud_text
         call print
         ld a,(score)
         add a,28
         ld b,a
         ld a,0
         ld c,2
         call set_cell
         ld a,(lives)
         add a,28
         ld b,a
         ld a,0
         ld c,6
         call set_cell
         ret


fall_block
         call erase_block
         ld a,(block_y)
         inc a
         ld (block_y),a
         cp PLAYER_ROW
         jr z,resolve_block
         call draw_block
         ret
resolve_block
         ld a,(block_x)
         ld b,a
         ld a,(player_x)
         cp b
         jr z,caught
         ld a,(lives)
         dec a
         ld (lives),a
         call draw_hud
         ld a,(lives)
         or a
         jr z,lose
         jr reset_block
caught
         ld a,(score)
         inc a
         ld (score),a
         call draw_hud
         ld a,(score)
         cp TARGET
         jr z,win
         ld a,(speed)
         dec a
         ld (speed),a
reset_block
         ld a,BLOCK_TOP
         ld (block_y),a
         ld a,(block_x)
         add a,BLOCK_STEP
         and 31
         ld (block_x),a
         call draw_block
         ret

win
         ld a,7
         ld c,0
         ld hl,win_text
         call print
         jr end_wait
lose
         ld a,7
         ld c,0
         ld hl,lose_text
         call print
end_wait
         call wait_release
end_key
         call get_key
         or a
         jr z,end_key
         call wait_release
         jp start_game


get_key
         ld bc,(16421)
         ld a,c
         cp 0xF7
         jr z,gk_row5
         cp 0xEF
         jr z,gk_rowEF
         xor a
         ret
gk_row5
         ld a,b
         and 32
         jr nz,gk_none
         ld a,1
         ret
gk_rowEF
         ld a,b
         and 32
         jr z,gk_down
         ld a,b
         and 16
         jr z,gk_up
         ld a,b
         and 8
         jr z,gk_right
gk_none
         xor a
         ret
gk_down
         ld a,2
         ret
gk_up
         ld a,3
         ret
gk_right
         ld a,4
         ret

wait_release
         call get_key
         or a
         jr nz,wait_release
         ret


delay
         ld bc,DELAY
delay_loop
         dec bc
         ld a,b
         or c
         jr nz,delay_loop
         ret

code_end equ $
row_table
         dw dfile+1,dfile+34,dfile+67,dfile+100
         dw dfile+133,dfile+166,dfile+199,dfile+232

player_x db START_COL
block_x  db START_COL
block_y  db BLOCK_TOP
score    db 0
lives    db START_LIVES
tick     db 0
speed    db START_SPEED

hud_text          db 53,14,28,0,49,14,31,255
win_text          db 51,62,42,55,57,42,49,27,0,44,52,50,39,255
lose_text          db 59,42,44,42,27,0,44,52,50,39,255
dfile    db 118
         db 63,61,36,29,0,39,49,52,48,48,0,43,52,44,38,56,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,118
         db 43,52,44,41,0,49,42,0,38,0,39,49,52,48,48,52,57,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 33,0,39,38,49,0,36,0,47,52,39,39,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 31,0,43,52,44,38,56,0,20,0,51,62,42,55,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 31,0,45,46,39,38,0,20,0,59,42,56,63,57,42,56,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 51,62,52,50,47,0,42,44,62,0,44,52,50,39,52,57,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,118
         db 118,118,118,118,118,118,118,118,118,118,118,118,118,118,118,118
vars     db 128
last     equ $
stack_top equ 0x43F0
end
