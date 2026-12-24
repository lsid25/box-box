; Box Box: a tiny racing game for the CHIP-8.
; It has no idea it is ever paused, moved, killed or sent to a phone.
;
; V3 autopilot target y   V4 car y        V5,V6 rival A x,y   V7 overtakes
; V8 speed                V9,VA rival B   VB autopilot on     VC telemetry index
; VD best                 VE kerb phase   V0-V2 scratch
start:
  LD VD,0
  LD VC,0
reset:
  CLS
  LD VB,1
  LD V3,17
  LD V4,17
  LD V5,62
  LD V6,9
  LD V7,0
  LD V8,2
  LD V9,31
  LD VA,25
  LD VE,2
  CALL kerbs
  LD VE,0
  CALL score
  CALL best
  CALL auto
  CALL rivals
  CALL car
main:
  LD V0,DT
  SE V0,0
  JP main
  LD V0,2
  LD DT,V0
  CALL rivals        ; XOR drawing: draw again to erase
  CALL car
  CALL kerbs
  LD V0,1
  XOR VE,V0
  CALL input
  SUB V5,V8          ; rival A moves left
  SE VF,1
  CALL passA
  SUB V9,V8          ; rival B moves left
  SE VF,1
  CALL passB
  CALL rivals
  CALL car
  SE VF,0            ; any overlapping pixel is a crash
  JP crash
  LD V0,V4           ; telemetry: log steering position
  LD I,tele
  ADD I,VC
  LD [I],V0
  ADD VC,1
  LD V0,127
  AND VC,V0
  JP main

passA:
  ADD V5,62
  CALL lane
  LD V6,V0
  JP overtake
passB:
  ADD V9,62
  CALL lane
  LD VA,V0
overtake:
  CALL score
  SE V7,255
  ADD V7,1
  CALL score
  SNE V7,15
  LD V8,3
  SNE V7,44          ; hammer time
  LD V8,4
  RET
lane:                ; random lane: y = 9, 17 or 25
  RND V0,3
  SNE V0,3
  LD V0,1
  ADD V0,V0
  ADD V0,V0
  ADD V0,V0
  ADD V0,9
  RET

input:
  LD V0,5
  SKNP V0
  JP up
  LD V0,8
  SKNP V0
  JP down
  SNE VB,0
  RET
  LD V0,V5           ; autopilot: find the nearest rival
  SUB V0,V9
  LD V1,V6
  LD V2,VA
  SNE VF,0
  JP near
  LD V1,VA
  LD V2,V6
near:
  SE V3,V1           ; already out of its lane?
  JP steer
  SNE V1,17
  JP middle
  LD V3,17
  JP steer
middle:              ; leave the middle on the side the next one is not
  LD V3,9
  SNE V2,9
  LD V3,25
steer:
  SNE V4,V3
  RET
  LD V0,V4
  SUB V0,V3
  SE VF,0
  JP goup
  ADD V4,2
  RET
goup:
  ADD V4,254
  RET
up:
  CALL manual
  SE V4,9
  ADD V4,254
  RET
down:
  CALL manual
  SE V4,25
  ADD V4,2
  RET
manual:
  SNE VB,0
  RET
  LD VB,0
  JP auto

crash:
  LD V0,12
  LD ST,V0
  LD V2,18
blink:
  LD V0,DT
  SE V0,0
  JP blink
  LD V0,4
  LD DT,V0
  CALL car
  ADD V2,255
  SE V2,0
  JP blink
  LD V0,V7
  SUB V0,VD
  SE VF,0
  LD VD,V7
  JP reset

car:
  LD I,carspr
  LD V0,6
  DRW V0,V4,5
  RET
rivals:
  LD I,rivspr
  DRW V5,V6,5
  DRW V9,VA,5
  RET
kerbs:
  LD I,dash
  ADD I,VE
  LD V0,0
  LD V1,7
  LD V2,31
kerb:
  DRW V0,V1,1
  DRW V0,V2,1
  ADD V0,8
  SE V0,64
  JP kerb
  RET
auto:
  LD I,autospr
  LD V0,24
  LD V1,0
  DRW V0,V1,5
  LD I,autospr2
  LD V0,32
  DRW V0,V1,5
  RET
score:
  LD I,bcd
  LD B,V7
  LD V0,[I]
  LD F,V0
  LD V0,1
  LD V1,0
  DRW V0,V1,5
  LD I,bcd1
  LD V0,[I]
  LD F,V0
  LD V0,6
  DRW V0,V1,5
  LD I,bcd2
  LD V0,[I]
  LD F,V0
  LD V0,11
  DRW V0,V1,5
  RET
best:
  LD I,bcd
  LD B,VD
  LD V0,[I]
  LD F,V0
  LD V0,49
  LD V1,0
  DRW V0,V1,5
  LD I,bcd1
  LD V0,[I]
  LD F,V0
  LD V0,54
  DRW V0,V1,5
  LD I,bcd2
  LD V0,[I]
  LD F,V0
  LD V0,59
  DRW V0,V1,5
  RET

carspr:   DB CC 7D FF 7D CC
rivspr:   DB 66 BC E7 BC 66
dash:     DB 33 CC F0
autospr:  DB EA AA EA AA AE
autospr2: DB EE 4A 4A 4A 4E
bcd:      DB 00
bcd1:     DB 00
bcd2:     DB 00
ORG 400
tele:     DB 00
