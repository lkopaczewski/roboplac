#!/usr/bin/env python3
# KWADRAT NA ZYROSKOPIE
# Zamiast liczyc stopnie kol, robot obraca sie, dopoki zyroskop (in4)
# nie pokaze 90 stopni wiecej. Zyroskop EV3 liczy kat zgodnie z ruchem
# wskazowek zegara, wiec obrot w lewo zmniejsza odczyt.
#
# Sprobuj: wlacz w zakladce Robot "Poslizg kol" - kwadrat na zyroskopie
# trzyma katy lepiej niz ten na enkoderach (przyklad "Kwadrat na enkoderach").
from ev3dev.ev3 import *
from time import sleep

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')
gyro = GyroSensor('in4')
gyro.mode = 'GYRO-ANG'

BOK_S = 2.0   # czas jazdy prosto [s]

for bok in range(4):
    silnikL.run_direct(duty_cycle_sp=35)
    silnikP.run_direct(duty_cycle_sp=35)
    sleep(BOK_S)

    cel = gyro.angle - 90           # w lewo = kat maleje
    while gyro.angle > cel:
        # zwolnij tuz przed celem, zeby nie przestrzelic
        moc = 25 if gyro.angle - cel > 20 else 10
        silnikL.run_direct(duty_cycle_sp=-moc)
        silnikP.run_direct(duty_cycle_sp=moc)
        sleep(0.01)
    print('bok', bok + 1, 'zyroskop:', gyro.angle)

silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
