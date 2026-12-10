#!/usr/bin/env python3
# JAZDA PO LINII (regulator P)
# Czujnik koloru (in4) patrzy w podloge. Robot jedzie po lewej krawedzi
# tasmy: na bialym widzi ~62%, na czarnym ~6%, na krawedzi ~34%.
# Blad = odczyt - 34, skret proporcjonalny do bledu.
#
# Sprobuj: zmien KP (za male - wypada na lukach, za duze - wezykuje)
# albo PREDKOSC. Czas jazdy: 60 s symulacji.
import time
from ev3dev.ev3 import *
from time import sleep

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')
kolor = ColorSensor('in4')
kolor.mode = 'COL-REFLECT'

CEL = 34        # odczyt na krawedzi linii
KP = 0.8
PREDKOSC = 25   # [%]

start = time.time()
while time.time() - start < 60:
    blad = kolor.reflected_light_intensity - CEL
    # za jasno (blad > 0) = zjechal w lewo z linii -> skret w prawo
    skret = KP * blad
    silnikL.run_direct(duty_cycle_sp=int(PREDKOSC + skret))
    silnikP.run_direct(duty_cycle_sp=int(PREDKOSC - skret))
    sleep(0.02)

silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
