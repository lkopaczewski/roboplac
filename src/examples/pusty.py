#!/usr/bin/env python3
from ev3dev.ev3 import *
from time import sleep

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')

# Jazda prosto przez 2 sekundy
silnikL.run_direct(duty_cycle_sp=30)
silnikP.run_direct(duty_cycle_sp=30)
sleep(2)

# Obrot w miejscu
silnikL.run_direct(duty_cycle_sp=-20)
silnikP.run_direct(duty_cycle_sp=20)
sleep(1)

silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
print('Pozycja enkoderow:', silnikL.position, silnikP.position)
