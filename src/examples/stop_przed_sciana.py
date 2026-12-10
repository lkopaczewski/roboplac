#!/usr/bin/env python3
# STOP PRZED SCIANA
# Robot jedzie prosto i zatrzymuje sie 20 cm przed sciana (czujnik
# ultradzwiekowy na in2). Im blizej sciany, tym wolniej jedzie.
#
# Sprobuj: zmien ODLEGLOSC albo wylacz zwalnianie (moc = MOC_MAX).
from ev3dev.ev3 import *
from time import sleep

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')
oko = UltrasonicSensor('in2')

ODLEGLOSC = 20   # [cm] - gdzie sie zatrzymac
MOC_MAX = 50     # [%]
MOC_MIN = 12     # [%] - ponizej tego robot by stanal

while True:
    d = oko.distance_centimeters
    if d <= ODLEGLOSC:
        break
    # zwalnianie proporcjonalne do odleglosci od celu
    moc = max(MOC_MIN, min(MOC_MAX, (d - ODLEGLOSC) * 1.5))
    silnikL.run_direct(duty_cycle_sp=moc)
    silnikP.run_direct(duty_cycle_sp=moc)
    sleep(0.02)

silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
print('Stoje. Do sciany:', oko.distance_centimeters, 'cm')
