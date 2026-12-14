; NEBULO GUARD: 2P GALAGA - ZX81 gepi kod (RETROHUB mc-zx81)
        cpu z80
DFILESV equ 16396
FRAMES  equ 16436
WALL    equ 136
EPACE equ 14
ESPAWN equ 4
TIME0 equ 60
AROWS equ 3
ACOLS equ 8
ATOTAL equ 24
AHEIGHT equ 6
FMAX equ 10
COSTLIFE equ 5
COSTRAPID equ 8
COSTSHIELD equ 6
        * = 16514
start   ld sp,0x7ff0
        xor a
        ld (16418),a            ; DF_SZ=0: mind a 24 sor latszik
        ld hl,(DFILESV)         ; sorvegek javitasa
        ld b,25
        ld de,33
stterm  ld (hl),118
        add hl,de
        djnz stterm
        di                      ; a ROM kepernyorutinjae a megszakitas
        ld hl,65535
        ld (16421),hl           ; LAST_K = nincs gomb
        ld hl,(FRAMES)
        ld a,h
        or l
        jr nz,stseed
        ld hl,0xace1
stseed  ld (seed),hl
        call loading_screen
        call title_screen
        call wait_key
        call settings_screen
        jp start_game
; galaga: 5/8 mozgas, 0 vagy szokoz tuz
start_game      ld a,3
        ld (lives),a
        ld a,1
        ld (level),a
        ld hl,0
        ld (score),hl
        xor a
        ld (coinsn),a
        xor a
        ld (shield),a
        ld a,2
        ld (bthresh),a
        xor a
        ld (bonusflag),a
new_game        call draw_frame
        ld a,TIME0
        call timer_init
        call update_hud
        ld hl,alive
        ld b,ATOTAL
        ld a,1
gal_init        ld (hl),a
        inc hl
        djnz gal_init
        ld a,ATOTAL
        ld (aliensleft),a
        ld a,2
        ld (formx),a
        ld a,3
        ld (formy),a
        ld a,1
        ld (formdir),a
        xor a
        ld (bactive),a
        ld (eactive),a
        ld (fcool),a
        ld (bcool),a
        ld a,15
        ld (px),a
        ld a,21
        ld (py),a
        ld a,19
        ld (px2),a
        xor a
        ld (cool2),a
        ld (b2active),a
        xor a
        ld (coinact1),a
        ld (coinact2),a
        ld (coincool),a
        xor a
        ld (divact),a
        ld a,120
        ld (divcool),a
        call gal_stars
        call gal_draw_form
        ld a,(bonusflag)
        or a
        jr z,gal_nobonus
        call gal_erase_form
        ld hl,alive+8
        ld b,ATOTAL-8
        xor a
gal_bclr ld (hl),a
        inc hl
        djnz gal_bclr
        ld a,8
        ld (aliensleft),a
        call gal_draw_form
gal_nobonus
        call gal_draw_ship
        call gal_draw_p2
        call gal_coin_hud
gal_loop        call wait_frame
        call timer_step
        jp z,lose_common
        call poll_key
        jp nc,gal_bullet
        cp 33
        jr z,gal_left
        cp 36
        jr z,gal_right
        cp 28
        jr z,gal_fire
        cp 0
        jr z,gal_fire
        cp 38
        jp z,gal_p2left
        cp 41
        jp z,gal_p2right
        cp 60
        jp z,gal_p2fire
        jp gal_bullet
gal_left        ld a,(cool)
        or a
        jp nz,gal_bullet
        ld a,2
        ld (cool),a
        ld a,(px)
        cp 1
        jp z,gal_bullet
        call gal_erase_ship
        ld a,(px)
        dec a
        ld (px),a
        call gal_draw_ship
        jp gal_bullet
gal_right       ld a,(cool)
        or a
        jp nz,gal_bullet
        ld a,2
        ld (cool),a
        ld a,(px)
        cp 30
        jp z,gal_bullet
        call gal_erase_ship
        ld a,(px)
        inc a
        ld (px),a
        call gal_draw_ship
        jp gal_bullet
gal_fire        ld a,(bactive)
        or a
        jp nz,gal_bullet
        ld a,1
        ld (bactive),a
        ld a,(px)
        ld (bx),a
        ld a,20
        ld (by),a
        call gal_draw_bullet
        jp gal_bullet
gal_p2left ld a,(cool2)
        or a
        jp nz,gal_bullet
        ld a,2
        ld (cool2),a
        ld a,(px2)
        or a
        jp z,gal_bullet
        call gal_erase_p2
        ld a,(px2)
        dec a
        ld (px2),a
        call gal_draw_p2
        jp gal_bullet
gal_p2right ld a,(cool2)
        or a
        jp nz,gal_bullet
        ld a,2
        ld (cool2),a
        ld a,(px2)
        cp 31
        jp z,gal_bullet
        call gal_erase_p2
        ld a,(px2)
        inc a
        ld (px2),a
        call gal_draw_p2
        jp gal_bullet
gal_p2fire ld a,(b2active)
        or a
        jp nz,gal_bullet
        ld a,1
        ld (b2active),a
        ld a,(px2)
        ld (b2x),a
        ld a,20
        ld (b2y),a
        call gal_draw_b2
gal_bullet      ld a,(cool)
        or a
        jr z,gal_bmove
        dec a
        ld (cool),a
        ld a,(cool2)
        or a
        jr z,gal_bmove
        dec a
        ld (cool2),a
gal_bmove       ld a,(bcool)
        inc a
        ld (bcool),a
        ld b,a
        ld a,(bthresh)
        cp b
        jp nc,gal_form
        xor a
        ld (bcool),a
        ld a,(bactive)
        or a
        jr z,gal_ebullet
        call gal_erase_bullet
        ld a,(by)
        dec a
        ld (by),a
        cp 2
        jr c,gal_boff
        call gal_bullet_hit
        jr c,gal_boff
        call gal_draw_bullet
        jr gal_ebullet
gal_boff        xor a
        ld (bactive),a
        call gal_b2step
gal_ebullet     ld a,(eactive)
        or a
        jr z,gal_espawn
        call gal_erase_ebullet
        ld a,(ey)
        inc a
        ld (ey),a
        cp 22
        jr nc,gal_eoff
        ld a,(ey)
        cp 21
        jr nz,gal_edraw
        ld a,(enx)
        ld b,a
        ld a,(px)
        cp b
        jp z,gal_death
        ld a,(px)
        dec a
        cp b
        jp z,gal_death
        ld a,(px)
        inc a
        cp b
        jp z,gal_death
        ld a,(px2)
        cp b
        jp z,gal_death
        ld a,(px2)
        dec a
        cp b
        jp z,gal_death
        ld a,(px2)
        inc a
        cp b
        jp z,gal_death
gal_edraw       call gal_draw_ebullet
        jr gal_form
gal_eoff        xor a
        ld (eactive),a
        jr gal_form
gal_espawn      ld a,(bonusflag)
        or a
        jp nz,gal_form
        call rnd8
        and 31
        cp ESPAWN
        jp nc,gal_form
        ld a,1
        ld (eactive),a
        call rnd8
        and 7
        cp ACOLS
        jr c,gal_espawn2
        sub ACOLS
gal_espawn2     ld b,a
        add a,a
        add a,b
        ld b,a
        ld a,(formx)
        add a,b
        ld (enx),a
        ld a,(formy)
        add a,AHEIGHT
        ld (ey),a
        call gal_draw_ebullet
        call gal_coin_step
        call gal_diver_step
gal_form        ld a,(fcool)
        or a
        jr z,gal_fstep
        dec a
        ld (fcool),a
        jp gal_loop
gal_fstep       call cfg_epace
        ld b,a
        ld a,(level)
        ld c,a
        ld a,b
        sub c
        jp nc,gal_fpace
        ld a,3
gal_fpace       cp 3
        jp nc,gal_fset
        ld a,3
gal_fset        ld (fcool),a
        ld a,(bonusflag)
        or a
        jr z,gal_fgo
        ld a,(fcool)
        sub 3
        cp 3
        jr nc,gal_fgo2
        ld a,3
gal_fgo2 ld (fcool),a
gal_fgo
        call gal_erase_form
        ld a,(formx)
        ld b,a
        ld a,(formdir)
        add a,b
        ld (formx),a
        cp 1
        jr z,gal_bounce
        ld a,(formx)
        cp FMAX
        jr z,gal_bounce
        jr gal_fdraw
gal_bounce      ld a,(formdir)
        neg
        ld (formdir),a
        ld a,(formy)
        inc a
        ld (formy),a
        add a,AHEIGHT-2
        cp 20
        jp nc,gal_invasion
gal_fdraw       call gal_draw_form
        jp gal_loop
gal_invasion    ld a,1
        ld (lives),a
gal_death       ld a,(shield)
        or a
        jr z,gal_death2
        xor a
        ld (shield),a
        ld (eactive),a
        ld hl,s_shieldmsg
        call show_msg
        call gal_erase_form
        call gal_draw_form
        call gal_draw_ship
        call gal_draw_p2
        jp gal_loop
gal_death2
        ld a,(lives)
        dec a
        ld (lives),a
        call update_hud
        ld a,(lives)
        or a
        jp z,lose_common
        xor a
        ld (eactive),a
        ld (bactive),a
        call gal_erase_ship
        ld hl,s_hit
        call show_msg
        call gal_erase_form
        call gal_draw_form
        ld a,15
        ld (px),a
        call gal_draw_ship
        call gal_draw_p2
        jp gal_loop
; gal_bullet_hit: carry ha idegent talalt (bx,by)
gal_bullet_hit  ld a,(divact)
        or a
        jr z,gbh_aliens
        ld a,(bx)
        ld b,a
        ld a,(divx)
        cp b
        jr nz,gbh_aliens
        ld a,(by)
        ld b,a
        ld a,(divy)
        cp b
        jr nz,gbh_aliens
        xor a
        ld (divact),a
        ld a,(divx)
        ld (tx),a
        ld a,(divy)
        ld (ty),a
        ld b,0
        call draw_at_t
        ld hl,(score)
        ld de,20
        add hl,de
        ld (score),hl
        call update_hud
        scf
        ret
gbh_aliens xor a
        ld (ai),a
gbh_loop        ld a,(ai)
        ld e,a
        ld d,0
        ld hl,alive
        add hl,de
        ld a,(hl)
        or a
        jr z,gbh_next
        call gal_alien_pos
        ld a,(tx)
        ld b,a
        ld a,(bx)
        cp b
        jr nz,gbh_next
        ld a,(ty)
        ld b,a
        ld a,(by)
        cp b
        jr nz,gbh_next
        ld a,(ai)
        ld e,a
        ld d,0
        ld hl,alive
        add hl,de
        ld (hl),0
        ld b,0
        call draw_at_t
        ld hl,(score)
        ld de,10
        add hl,de
        ld (score),hl
        ld a,(bonusflag)
        or a
        jr z,gbh_nobonus
        ld hl,(score)
        ld de,10
        add hl,de
        ld (score),hl
gbh_nobonus
        call gal_coin_spawn
        ld a,(aliensleft)
        dec a
        ld (aliensleft),a
        call update_hud
        ld a,(aliensleft)
        or a
        jp z,gal_wave_done
        scf
        ret
gbh_next        ld a,(ai)
        inc a
        ld (ai),a
        cp ATOTAL
        jr nz,gbh_loop
        or a
        ret
; gal_alien_pos: ai index -> tx,ty
gal_alien_pos   ld a,(ai)
        ld b,0
gap_div cp ACOLS
        jr c,gap_done
        sub ACOLS
        inc b
        jr gap_div
gap_done        ld c,a
        add a,a
        add a,c
        ld c,a
        ld a,(formx)
        add a,c
        ld (tx),a
        ld a,b
        add a,a
        ld b,a
        ld a,(formy)
        add a,b
        ld (ty),a
        ret
gal_draw_form   ld b,188
        jp gal_form_char
gal_erase_form  ld b,0
gal_form_char   ld a,b
        ld (fchar),a
        xor a
        ld (ai),a
gfc_loop        ld a,(ai)
        ld e,a
        ld d,0
        ld hl,alive
        add hl,de
        ld a,(hl)
        or a
        jr z,gfc_next
        call gal_alien_pos
        ld a,(fchar)
        ld b,a
        call draw_at_t
gfc_next        ld a,(ai)
        inc a
        ld (ai),a
        cp ATOTAL
        jr nz,gfc_loop
        ret
gal_draw_bullet ld a,(bx)
        ld (tx),a
        ld a,(by)
        ld (ty),a
        ld b,21
        jp draw_at_t
gal_erase_bullet ld a,(bx)
        ld (tx),a
        ld a,(by)
        ld (ty),a
        ld b,0
        jp draw_at_t
gal_draw_ebullet ld a,(enx)
        ld (tx),a
        ld a,(ey)
        ld (ty),a
        ld b,155
        jp draw_at_t
gal_erase_ebullet ld a,(enx)
        ld (tx),a
        ld a,(ey)
        ld (ty),a
        ld b,0
        jp draw_at_t
formx   db 2
formy   db 3
formdir db 1
aliensleft db 32
ai      db 0
fchar   db 0
fcool   db 0
bcool   db 0
bx      db 0
by      db 0
bactive db 0
enx     db 0
ey      db 0
eactive db 0
gal_draw_p2 ld a,(px2)
        ld (shipx),a
        ld a,182
        ld (shipc),a
        jp gal_ship3
gal_erase_p2 ld a,(px2)
        ld (shipx),a
        jp gal_ship3_erase
gal_draw_b2 ld a,(b2x)
        ld (tx),a
        ld a,(b2y)
        ld (ty),a
        ld b,21
        jp draw_at_t
gal_erase_b2 ld a,(b2x)
        ld (tx),a
        ld a,(b2y)
        ld (ty),a
        ld b,0
        jp draw_at_t
; P2 lovedek: bx,by cserevel a kozos talalatvizsgalat
gal_b2step ld a,(b2active)
        or a
        ret z
        call gal_erase_b2
        ld a,(b2y)
        dec a
        ld (b2y),a
        cp 2
        jr c,gal_b2off
        ld a,(bx)
        ld (savebx),a
        ld a,(by)
        ld (saveby),a
        ld a,(b2x)
        ld (bx),a
        ld a,(b2y)
        ld (by),a
        call gal_bullet_hit
        push af
        ld a,(savebx)
        ld (bx),a
        ld a,(saveby)
        ld (by),a
        pop af
        jr c,gal_b2off
        call gal_draw_b2
        ret
gal_b2off xor a
        ld (b2active),a
        ret
gal_coin_hud ld d,22
        ld e,0
        ld hl,s_coins
        call print_str
        ld a,(coinsn)
        ld d,22
        ld e,5
        jp print_2digit
; penz spawn az idegen helyere (tx,ty), veletlen/bonus
gal_coin_spawn
        ld a,(bonusflag)
        or a
        jr nz,gcs_go
        call rnd8
        and 1
        ret z
gcs_go  ld a,(coinact1)
        or a
        jr z,gcs_slot1
        ld a,(coinact2)
        or a
        ret nz
        ld a,(tx)
        ld (coinx2),a
        ld a,(ty)
        ld (coiny2),a
        ld a,1
        ld (coinact2),a
        ret
gcs_slot1 ld a,(tx)
        ld (coinx1),a
        ld a,(ty)
        ld (coiny1),a
        ld a,1
        ld (coinact1),a
        ret
gal_coin_step ld a,(coincool)
        or a
        jr z,gcs_step
        dec a
        ld (coincool),a
        ret
gcs_step ld a,6
        ld (coincool),a
        ld a,(coinact1)
        or a
        jr z,gal_coin1done
        ld a,(coinx1)
        ld (tx),a
        ld a,(coiny1)
        ld (ty),a
        ld b,0
        call draw_at_t
        ld a,(coiny1)
        inc a
        ld (coiny1),a
        cp 22
        jr nc,gal_coin1off
        cp 21
        jr nz,gal_coin1draw
        ld a,(coinx1)
        ld b,a
        ld a,(px)
        cp b
        jr z,gal_coin1got
        ld a,(px2)
        cp b
        jr z,gal_coin1got
gal_coin1draw ld a,(coinx1)
        ld (tx),a
        ld a,(coiny1)
        ld (ty),a
        ld b,13
        call draw_at_t
        jr gal_coin1done
gal_coin1got xor a
        ld (coinact1),a
        ld a,(coinsn)
        inc a
        cp 100
        jr c,gal_coin1cap
        ld a,99
gal_coin1cap ld (coinsn),a
        ld hl,(score)
        ld de,5
        add hl,de
        ld (score),hl
        call update_hud
        call gal_coin_hud
        jr gal_coin1done
gal_coin1off xor a
        ld (coinact1),a
gal_coin1done
        ld a,(coinact2)
        or a
        jr z,gal_coin2done
        ld a,(coinx2)
        ld (tx),a
        ld a,(coiny2)
        ld (ty),a
        ld b,0
        call draw_at_t
        ld a,(coiny2)
        inc a
        ld (coiny2),a
        cp 22
        jr nc,gal_coin2off
        cp 21
        jr nz,gal_coin2draw
        ld a,(coinx2)
        ld b,a
        ld a,(px)
        cp b
        jr z,gal_coin2got
        ld a,(px2)
        cp b
        jr z,gal_coin2got
gal_coin2draw ld a,(coinx2)
        ld (tx),a
        ld a,(coiny2)
        ld (ty),a
        ld b,13
        call draw_at_t
        jr gal_coin2done
gal_coin2got xor a
        ld (coinact2),a
        ld a,(coinsn)
        inc a
        cp 100
        jr c,gal_coin2cap
        ld a,99
gal_coin2cap ld (coinsn),a
        ld hl,(score)
        ld de,5
        add hl,de
        ld (score),hl
        call update_hud
        call gal_coin_hud
        jr gal_coin2done
gal_coin2off xor a
        ld (coinact2),a
gal_coin2done
        ret
gal_diver_step ld a,(divact)
        or a
        jr nz,gdv_move
        ld a,(divcool)
        dec a
        ld (divcool),a
        ret nz
        ld a,150
        ld (divcool),a
        call rnd8
        and 7
        cp ACOLS
        jr c,gdv_col
        sub ACOLS
gdv_col ld b,a
        add a,a
        add a,b
        ld b,a
        ld a,(formx)
        add a,b
        ld (divx),a
        ld a,(formy)
        ld (divy),a
        ld a,1
        ld (divact),a
        jr gdv_draw
gdv_move ld a,(divcool)
        dec a
        ld (divcool),a
        ret nz
        ld a,3
        ld (divcool),a
        ld a,(divx)
        ld (tx),a
        ld a,(divy)
        ld (ty),a
        ld b,0
        call draw_at_t
        ld a,(divy)
        inc a
        ld (divy),a
        cp 22
        jr nc,gdv_off
        cp 21
        jr nz,gdv_draw
        ld a,(divx)
        ld b,a
        ld a,(px)
        cp b
        jp z,gal_death
        ld a,(px2)
        cp b
        jp z,gal_death
gdv_draw ld a,(divx)
        ld (tx),a
        ld a,(divy)
        ld (ty),a
        ld b,188
        jp draw_at_t
gdv_off xor a
        ld (divact),a
        ret
; hullam vege: bonus palya es/vagy shop, majd uj hullam
gal_wave_done ld sp,0x7ff0
        ld a,(bonusflag)
        or a
        jr nz,gwd_afterbonus
        ld a,1
        ld (bonusflag),a
        ld hl,s_bonus
        call show_msg
        jp new_game
gwd_afterbonus xor a
        ld (bonusflag),a
        ld a,(level)
        cp 9
        jp nc,gwd_shop
        inc a
        ld (level),a
gwd_shop
        call gal_shop
        jp new_game
gal_shop call clear_screen
        ld a,1
        ld (invflag),a
        ld d,0
        ld e,0
        ld hl,s_title
        call print_str
        xor a
        ld (invflag),a
        ld d,3
        ld e,1
        ld hl,s_shop1
        call print_str
        ld d,5
        ld e,1
        ld hl,s_shop2
        call print_str
        ld d,7
        ld e,1
        ld hl,s_shop3
        call print_str
        ld d,9
        ld e,1
        ld hl,s_shop4
        call print_str
        ld d,11
        ld e,1
        ld hl,s_shop5
        call print_str
        call gal_coin_hud
        call wait_key
        cp 28
        ret z
        cp 0
        ret z
        cp 29
        jr z,gsh_life
        cp 30
        jr z,gsh_rapid
        cp 31
        jr z,gsh_shield
        jp gal_shop
gsh_life ld a,COSTLIFE
        call gsh_pay
        jp c,gal_shop
        ld a,(lives)
        cp 9
        jp nc,gal_shop
        inc a
        ld (lives),a
        jp gal_shop
gsh_rapid ld a,COSTRAPID
        call gsh_pay
        jp c,gal_shop
        ld a,1
        ld (bthresh),a
        jp gal_shop
gsh_shield ld a,COSTSHIELD
        call gsh_pay
        jp c,gal_shop
        ld a,1
        ld (shield),a
        jp gal_shop
; gsh_pay: A=ar, carry ha nincs eleg penz
gsh_pay ld b,a
        ld a,(coinsn)
        cp b
        jr c,gsh_no
        ld c,b
        ld a,(coinsn)
        sub c
        ld (coinsn),a
        or a
        ret
gsh_no  ld d,14
        ld e,1
        ld hl,s_nocoin
        call print_str
        scf
        ret
; 3 karakter szeles urhajo: <U>
gal_draw_ship ld a,(px)
        ld (shipx),a
        ld a,186
        ld (shipc),a
        jp gal_ship3
gal_erase_ship ld a,(px)
        ld (shipx),a
        jp gal_ship3_erase
gal_ship3_erase xor a
        ld (shipc),a
gal_ship3 ld a,(shipx)
        dec a
        ld (tx),a
        ld a,21
        ld (ty),a
        ld a,(shipc)
        or a
        jr z,gs3_erase1
        ld b,19
        jr gs3_put1
gs3_erase1 ld b,0
gs3_put1 call draw_at_t
        ld a,(shipx)
        ld (tx),a
        ld a,(shipc)
        ld b,a
        call draw_at_t
        ld a,(shipx)
        inc a
        ld (tx),a
        ld a,(shipc)
        or a
        jr z,gs3_erase3
        ld b,18
        jr gs3_put3
gs3_erase3 ld b,0
gs3_put3 jp draw_at_t
shipx   db 15
shipc   db 186
gal_stars ld a,48
        ld (starcnt),a
gs_loop call rnd8
        and 31
        ld (tx),a
        call rnd8
        and 15
        add a,2
        ld (ty),a
        ld b,27
        call draw_at_t
        ld a,(starcnt)
        dec a
        ld (starcnt),a
        jr nz,gs_loop
        ret
starcnt db 0
px2     db 19
cool2   db 0
b2x     db 0
b2y     db 0
b2active db 0
savebx  db 0
saveby  db 0
coinsn  db 0
shield  db 0
bthresh db 2
bonusflag db 0
coinx1  db 0
coiny1  db 0
coinact1 db 0
coinx2  db 0
coiny2  db 0
coinact2 db 0
coincool db 0
divx    db 0
divy    db 0
divact  db 0
divcool db 120
alive   ds 40
; ---------- cimkepernyo / keret / HUD ----------
title_screen    call clear_screen
        call bg_pattern
        ld a,1
        ld (invflag),a
        ld d,0
        ld e,0
        ld hl,s_title
        call print_str
        xor a
        ld (invflag),a
        ld d,4
        ld e,1
        ld hl,s_goal
        call print_str
        ld d,7
        ld e,1
        ld hl,s_keys
        call print_str
        ld d,11
        ld e,7
        ld hl,s_press
        call print_str
        ld d,20
        ld e,6
        ld hl,s_credit
        call print_str
        ret

draw_frame      call clear_screen
        call update_hud
        ld d,1
        ld e,0
        ld hl,s_goal
        call print_str
        ld d,23
        ld e,0
        ld hl,s_keys
        call print_str
        ret

; HUD sor 0: PONT:000 ELET:3 SZINT:1 IDO:60
update_hud      xor a
        ld (invflag),a
        ld d,0
        ld e,0
        ld hl,s_hud
        call print_str
        ld hl,(score)
        ld d,0
        ld e,5
        call print_3digit
        ld a,(lives)
        add a,28
        ld b,a
        ld a,0
        ld c,14
        call put_cell
        ld a,(level)
        add a,28
        ld b,a
        ld a,0
        ld c,22
        call put_cell
        ld a,(timeleft)
        ld d,0
        ld e,28
        call print_2digit
        ret

; print_2digit: A=0-99, D=sor, E=oszlop
print_2digit    ld b,0
p2loop  cp 10
        jr c,p2done
        sub 10
        inc b
        jr p2loop
p2done  ld c,a
        ld a,b
        add a,28
        ld b,a
        push bc
        push de
        ld a,d
        ld c,e
        call put_cell
        pop de
        pop bc
        ld a,c
        add a,28
        ld b,a
        ld a,d
        ld c,e
        inc c
        call put_cell
        ret

; print_3digit: HL=0-999, D=sor, E=oszlop
print_3digit    push de
        ld b,0
p3h     ld a,h
        or a
        jr nz,p3sub
        ld a,l
        cp 100
        jr c,p3hd
p3sub   ld de,100
        or a
        sbc hl,de
        inc b
        jr p3h
p3hd    ld a,b
        add a,28
        ld b,a
        pop de
        push hl
        push de
        ld a,d
        ld c,e
        call put_cell
        pop de
        pop hl
        ld a,l
        ld d,d
        inc e
        call print_2digit
        ret

; show_msg: HL=szoveg, inverz a 22. sorban, gombvaras
show_msg        push hl
        ld a,22
        call clear_row
        ld a,1
        ld (invflag),a
        pop hl
        ld d,22
        ld e,1
        call print_str
        xor a
        ld (invflag),a
        call wait_release
        call wait_key
        ld a,22
        call clear_row
        ret

win_common      ld sp,0x7ff0
        ld a,(level)
        cp 9
        jp nc,wcshow
        inc a
        ld (level),a
wcshow  ld hl,s_win
        call show_msg
        jp new_game

lose_common     ld sp,0x7ff0
        ld hl,s_lose
        call show_msg
        jp start_game

; ---------- idozito ----------
; timer_init: A=masodperc
timer_init      ld (timeleft),a
        ld a,50
        ld (tick),a
        ret
; timer_step: kepkockankent hivni; Z=lejart
timer_step      ld a,(tick)
        dec a
        ld (tick),a
        ret nz
        ld a,50
        ld (tick),a
        ld a,(timeleft)
        dec a
        ld (timeleft),a
        call update_hud
        ld a,(timeleft)
        or a
        ret

; ---------- veletlen (xorshift16), A=felso bajt ----------
rnd8    ld hl,(seed)
        ld d,h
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
        ld e,h
        srl e
        ld a,l
        xor e
        ld l,a
        ld a,h
        xor l
        ld h,a
        ld (seed),hl
        ld a,h
        ret

; ---------- kepernyo rutinok ----------
; rowaddr: A=sor -> HL=cim (A megmarad)
rowaddr ld hl,(DFILESV)
        inc hl
        or a
        ret z
        ld b,a
        ld de,33
raloop  add hl,de
        djnz raloop
        ret
; cell_addr: A=sor, C=oszlop -> HL
cell_addr       push bc
        call rowaddr
        pop bc
        ld b,0
        add hl,bc
        ret
; put_cell: A=sor, C=oszlop, B=karakter
put_cell        push bc
        call cell_addr
        pop bc
        ld (hl),b
        ret
; get_cell: A=sor, C=oszlop -> A=tartalom
get_cell        call cell_addr
        ld a,(hl)
        ret
; clear_row: A=sor (A=0 lesz)
clear_row       call rowaddr
        ld b,32
        xor a
crloop  ld (hl),a
        inc hl
        djnz crloop
        ret
; fill_row: A=sor, C=karakter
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
; print_str: D=sor, E=oszlop, HL=szoveg (255 vege), invflag
print_str       ld a,d
        push de
        push hl
        call rowaddr
        pop de
        pop bc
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
        inc c
        ld a,c
        cp 32
        ret z
        jr psloop
; draw_at: B=karakter a px,py helyre
draw_at ld a,b
        ld (tmpc),a
        ld a,(px)
        ld c,a
        ld a,(tmpc)
        ld b,a
        ld a,(py)
        jp put_cell
; draw_at_t: B=karakter a tx,ty helyre
draw_at_t       ld a,b
        ld (tmpc),a
        ld a,(tx)
        ld c,a
        ld a,(tmpc)
        ld b,a
        ld a,(ty)
        jp put_cell
; cell_t: A = tx,ty tartalma
cell_t  ld a,(tx)
        ld c,a
        ld a,(ty)
        jp get_cell

; ---------- billentyu LAST_K-bol (soha IN A,(254)) ----------
; poll_key: A=ZX81 kod + carry, vagy carry nelkul nincs gomb
poll_key        ld hl,(seed)
        inc hl
        ld (seed),hl
        ld bc,(16421)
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

; poll_buffer/take_key: gombnyomas nem veszik el cooldown alatt
poll_buffer     call poll_key
        ret nc
        ld (keybuf),a
        ret
take_key        ld a,(keybuf)
        cp 255
        jr z,tk_none
        push af
        ld a,255
        ld (keybuf),a
        pop af
        scf
        ret
tk_none or a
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

; ---------- kozos valtozok ----------
invflag db 0
lives   db 3
level   db 1
timeleft db 60
tick    db 50
cool    db 0
px      db 0
py      db 0
tx      db 0
ty      db 0
dx      db 0
dy      db 0
tmpc    db 0
under   db 0
keyrowidx db 0
keybit  db 0
shiftstate db 1
keybuf  db 255
score   dw 0
seed    dw 0xace1
buf     ds 640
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
        db 254,254,254,254,200
        db 255,254,203,202,201
        db 11,25,254,254,254
        db 118,20,21,22,254
        db 254,26,18,19,23

; hatterminta: ritka pontok a szoveg mogott
bg_pattern ld a,2
        ld (bg_r),a
bg_row  xor a
        ld (bg_c),a
bg_col  ld a,(bg_r)
        ld b,a
        ld a,(bg_c)
        add a,b
        and 3
        jr nz,bg_next
        ld a,(bg_c)
        ld c,a
        ld a,(bg_r)
        ld b,27
        call put_cell
bg_next ld a,(bg_c)
        inc a
        ld (bg_c),a
        cp 32
        jr nz,bg_col
        ld a,(bg_r)
        inc a
        ld (bg_r),a
        cp 20
        jr nz,bg_row
        ret
bg_r    db 0
bg_c    db 0
; betoltokep: keret, cim, 2x6 futo alak, progress bar
loading_screen call clear_screen
        call bg_pattern
        ld a,1
        ld c,136
        call fill_row
        ld a,22
        ld c,136
        call fill_row
        ld a,1
        ld (invflag),a
        ld d,3
        ld e,0
        ld hl,s_title
        call print_str
        xor a
        ld (invflag),a
        ld d,5
        ld e,10
        ld hl,s_loading
        call print_str
        ld a,2
        ld (ldg_x),a
        xor a
        ld (ldg_frame),a
ldg_loop call ldg_draw_runner
        ld a,(ldg_x)
        ld c,a
        ld a,20
        ld b,128
        call put_cell
        ld a,(ldg_x)
        inc a
        ld c,a
        ld a,20
        ld b,128
        call put_cell
        ld b,6
ldg_wait push bc
        call wait_frame
        pop bc
        djnz ldg_wait
        call ldg_erase_runner
        ld a,(ldg_frame)
        xor 1
        ld (ldg_frame),a
        ld a,(ldg_x)
        add a,2
        ld (ldg_x),a
        cp 28
        jr c,ldg_loop
        ret
ldg_draw_runner ld a,128
        jr ldg_runner
ldg_erase_runner xor a
        ld (ldg_erase),a
        jr ldg_runner2
ldg_runner ld (ldg_erase),a
ldg_runner2 xor a
        ld (ldg_row),a
ldg_rloop ld a,(ldg_frame)
        add a,a
        add a,a
        add a,a
        add a,a
        ld b,a
        ld a,(ldg_row)
        add a,a
        add a,b
        ld e,a
        ld d,0
        ld hl,runnerdata
        add hl,de
        ld a,(hl)
        ld (ldg_ch1),a
        inc hl
        ld a,(hl)
        ld (ldg_ch2),a
        ld a,(ldg_erase)
        or a
        jr nz,ldg_put
        xor a
        ld (ldg_ch1),a
        ld (ldg_ch2),a
ldg_put ld a,(ldg_x)
        ld c,a
        ld a,(ldg_row)
        add a,9
        ld b,a
        ld a,(ldg_ch1)
        ld b,a
        ld a,(ldg_row)
        add a,9
        call put_cell
        ld a,(ldg_x)
        inc a
        ld c,a
        ld a,(ldg_ch2)
        ld b,a
        ld a,(ldg_row)
        add a,9
        call put_cell
        ld a,(ldg_row)
        inc a
        ld (ldg_row),a
        cp 6
        jr nz,ldg_rloop
        ret
ldg_x   db 2
ldg_frame db 0
ldg_row db 0
ldg_ch1 db 0
ldg_ch2 db 0
ldg_erase db 0
; beallitasok: sebesseg/nehezseg/hang inditas elott
settings_screen xor a
        ld (cfg_sel),a
cfg_draw call clear_screen
        call bg_pattern
        ld a,1
        ld (invflag),a
        ld d,0
        ld e,0
        ld hl,s_title
        call print_str
        xor a
        ld (invflag),a
        ld d,3
        ld e,1
        ld hl,s_cfg_title
        call print_str
        ld d,6
        ld e,3
        ld hl,s_cfg_speed
        call print_str
        ld a,(cfg_speed)
        add a,28
        ld b,a
        ld a,6
        ld c,14
        call put_cell
        ld d,8
        ld e,3
        ld hl,s_cfg_diff
        call print_str
        ld a,(cfg_diff)
        add a,28
        ld b,a
        ld a,8
        ld c,14
        call put_cell
        ld d,10
        ld e,3
        ld hl,s_cfg_sound
        call print_str
        ld d,10
        ld e,14
        ld a,(cfg_sound)
        or a
        jr z,cfg_sndoff
        ld hl,s_cfg_on
        jr cfg_sndprint
cfg_sndoff ld hl,s_cfg_off
cfg_sndprint call print_str
        ld a,(cfg_sel)
        add a,a
        add a,6
        ld c,1
        ld b,18
        call put_cell
        ld d,13
        ld e,1
        ld hl,s_cfg_keys
        call print_str
        ld d,15
        ld e,1
        ld hl,s_cfg_note
        call print_str
        call wait_key
        cp 118
        ret z
        cp 0
        ret z
        cp 34
        jr z,cfg_down
        cp 35
        jr z,cfg_up
        cp 33
        jr z,cfg_dec
        cp 36
        jr z,cfg_inc
        jp cfg_draw
cfg_down ld a,(cfg_sel)
        inc a
        cp 3
        jr c,cfg_selset
        xor a
cfg_selset ld (cfg_sel),a
        jp cfg_draw
cfg_up  ld a,(cfg_sel)
        or a
        jr nz,cfg_up2
        ld a,3
cfg_up2 dec a
        ld (cfg_sel),a
        jp cfg_draw
cfg_inc ld a,1
        jr cfg_adj
cfg_dec ld a,255
cfg_adj ld (cfg_delta),a
        ld a,(cfg_sel)
        or a
        jr z,cfg_adj_speed
        cp 1
        jr z,cfg_adj_diff
        ld a,(cfg_sound)
        xor 1
        ld (cfg_sound),a
        jp cfg_draw
cfg_adj_speed ld hl,cfg_speed
        ld b,9
        jr cfg_adj_go
cfg_adj_diff ld hl,cfg_diff
        ld b,5
cfg_adj_go ld c,b
        ld a,(hl)
        ld b,a
        ld a,(cfg_delta)
        add a,b
        cp 1
        jr nc,cfg_adj_hi
        ld a,1
cfg_adj_hi cp c
        jr z,cfg_adj_set
        jr c,cfg_adj_set
        ld a,c
cfg_adj_set ld (hl),a
        jp cfg_draw
; cfg_pace: A = kepkocka/lepes a sebessegbol
cfg_pace ld a,(cfg_speed)
        ld b,a
        ld a,12
        sub b
        cp 2
        ret nc
        ld a,2
        ret
; cfg_epace: A = ellenfel utem a nehezsegbol
cfg_epace ld a,(cfg_diff)
        add a,a
        ld b,a
        ld a,16
        sub b
        cp 3
        ret nc
        ld a,3
        ret
cfg_speed db 5
cfg_diff db 2
cfg_sound db 1
cfg_sel db 0
cfg_delta db 0
s_press db 51,62,52,50,47,0,42,44,62,0,44,52,50,39,52,57
 db 255
s_credit db 55,42,57,55,52,45,58,39,0,22,0,44,42,53,46,0
 db 48,52,41,255
s_hud db 53,52,51,57,14,28,28,28,0,42,49,42,57,14,31,0
 db 56,63,46,51,57,14,29,0,46,41,52,14,34,28,255
s_loading db 39,42,57,52,49,57,42,56,27,27,27,255
runnerdata db 0,180,136,136,8,136,0,128,128,0,128,0,0,180,136,136
 db 136,8,128,0,0,128,0,128
s_cfg_title db 39,42,38,49,49,46,57,38,56,52,48,255
s_cfg_speed db 56,42,39,42,56,56,42,44,14,255
s_cfg_diff db 51,42,45,42,63,56,42,44,14,255
s_cfg_sound db 45,38,51,44,14,255
s_cfg_on db 39,42,255
s_cfg_off db 48,46,255
s_cfg_keys db 34,24,35,0,59,38,49,38,56,63,57,0,33,24,36,0
 db 38,49,49,46,57,0,42,51,57,42,55,0,52,48,255
s_cfg_note db 63,61,36,29,14,0,45,38,51,44,45,38,55,41,59,42
 db 55,0,51,46,51,40,56,27,255
s_title db 0,51,42,39,58,49,52,0,44,58,38,55,41,14,0,30
 db 53,0,44,38,49,38,44,38,0,0,0,0,0,0,0,0
 db 255
s_goal db 49,52,41,41,0,49,42,0,38,63,0,46,41,42,44,42
 db 51,42,48,42,57,0,48,42,57,57,42,51,255
s_keys db 53,29,0,33,24,36,24,28,0,53,30,0,38,24,41,24
 db 60,255
s_win db 45,58,49,49,38,50,0,48,42,56,63,27,0,58,47,0
 db 56,63,46,51,57,14,0,44,52,50,39,255
s_lose db 38,63,0,46,41,42,44,42,51,42,48,0,44,62,52,55
 db 63,57,42,48,27,0,44,52,50,39,255
s_hit db 57,38,49,38,49,38,57,27,0,44,52,50,39,255
s_coins db 53,42,51,63,14,28,28,255
s_bonus db 39,52,51,58,56,63,0,53,38,49,62,38,27,0,44,52
 db 50,39,255
s_shop1 db 56,45,52,53,0,22,0,59,38,49,38,56,56,63,0,56
 db 63,38,50,50,38,49,255
s_shop2 db 29,0,42,49,42,57,0,21,29,0,14,0,33,0,53,42
 db 51,63,255
s_shop3 db 30,0,44,62,52,55,56,0,57,58,63,0,14,0,36,0
 db 53,42,51,63,255
s_shop4 db 31,0,53,38,47,63,56,0,14,0,34,0,53,42,51,63
 db 255
s_shop5 db 28,0,57,52,59,38,39,39,0,38,0,48,52,59,42,57
 db 48,42,63,52,0,45,58,49,49,38,50,55,38,255
s_nocoin db 51,46,51,40,56,0,42,49,42,44,0,53,42,51,63,42
 db 41,27,255
s_shieldmsg db 38,0,53,38,47,63,56,0,50,42,44,59,42,41,42,57
 db 57,27,0,44,52,50,39,255
code_end db 0
