#!/usr/bin/env python3
# ODBIJANIE OD PRZESZKOD (czujnik dotyku)
# Robot jedzie prosto, a po uderzeniu w przeszkode (TouchSensor na in4)
# cofa sie i obraca o losowy kat. Tak dzialaly pierwsze roboty sprzatajace.
#
# Sprobuj: zamiast czekac na uderzenie, uzyj czujnika ultradzwiekowego
# i skrecaj wczesniej. Czas jazdy: 60 s symulacji.
import random
import time
from ev3dev.ev3 import *
from time import sleep

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')
zderzak = TouchSensor('in4')

uderzenia = 0
start = time.time()
while time.time() - start < 60:
    if zderzak.is_pressed:
        uderzenia += 1
        # cofnij
        silnikL.run_direct(duty_cycle_sp=-30)
        silnikP.run_direct(duty_cycle_sp=-30)
        sleep(0.6)
        # obrot w losowa strone
        strona = random.choice([-1, 1])
        silnikL.run_direct(duty_cycle_sp=-25 * strona)
        silnikP.run_direct(duty_cycle_sp=25 * strona)
        sleep(random.uniform(0.4, 1.2))
    else:
        silnikL.run_direct(duty_cycle_sp=40)
        silnikP.run_direct(duty_cycle_sp=40)
    sleep(0.02)

silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
print('Uderzenia:', uderzenia)
