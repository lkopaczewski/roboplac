#!/usr/bin/env python3
# JAZDA WZDLUZ SCIANY (prawa reka na scianie)
# Prawy czujnik podczerwieni (in3) trzyma stala odleglosc od sciany,
# a ultradzwiekowy (in2) wykrywa sciane z przodu - wtedy obrot w lewo.
# Tak mozna przejechac caly pokoj albo wyjsc z labiryntu.
#
# Sprobuj: zmien CEL (odleglosc od sciany) i KP. Czas jazdy: 90 s.
import time
from ev3dev.ev3 import *
from time import sleep

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')
przod = UltrasonicSensor('in2')
prawy = InfraredSensor('in3')
prawy.mode = 'IR-PROX'

CEL = 26        # proximity prawego czujnika (~18 cm po skosie)
KP = 1.2
PREDKOSC = 30   # [%]

start = time.time()
while time.time() - start < 90:
    if przod.distance_centimeters < 22:
        # sciana z przodu: obrot w lewo w miejscu
        silnikL.run_direct(duty_cycle_sp=-20)
        silnikP.run_direct(duty_cycle_sp=20)
    else:
        blad = prawy.proximity - CEL          # > 0: za daleko od sciany
        skret = max(-20, min(20, KP * blad))  # skret w prawo, do sciany
        silnikL.run_direct(duty_cycle_sp=int(PREDKOSC + skret))
        silnikP.run_direct(duty_cycle_sp=int(PREDKOSC - skret))
    sleep(0.02)

silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
