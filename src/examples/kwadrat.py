#!/usr/bin/env python3
# KWADRAT NA ENKODERACH
# Robot jedzie po kwadracie 50 x 50 cm. Odleglosc i obrot liczone sa
# z wymiarow robota: ile stopni musi obrocic sie kolo.
#
# Sprobuj: zmien BOK, albo w zakladce Robot wlacz "Poslizg kol"
# i zobacz, jak kwadrat przestaje sie zamykac.
import math
from ev3dev.ev3 import *

R = 2.8      # promien kola [cm]
L = 11.8     # rozstaw kol [cm]
BOK = 50     # [cm]
PREDKOSC = 360  # [stopnie/s] obrotu kola

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')


def jedz(cm):
    stopnie = cm / (2 * math.pi * R) * 360
    silnikL.run_to_rel_pos(position_sp=stopnie, speed_sp=PREDKOSC, stop_action='brake')
    silnikP.run_to_rel_pos(position_sp=stopnie, speed_sp=PREDKOSC, stop_action='brake')
    silnikL.wait_while('running')
    silnikP.wait_while('running')


def obroc(kat):
    # obrot w miejscu: kazde kolo jedzie po luku (kat * L / 2)
    stopnie = kat * L / (2 * R)
    silnikL.run_to_rel_pos(position_sp=-stopnie, speed_sp=PREDKOSC / 2, stop_action='brake')
    silnikP.run_to_rel_pos(position_sp=stopnie, speed_sp=PREDKOSC / 2, stop_action='brake')
    silnikL.wait_while('running')
    silnikP.wait_while('running')


for bok in range(4):
    jedz(BOK)
    obroc(90)   # dodatni kat = w lewo
    print('bok', bok + 1, 'enkodery:', silnikL.position, silnikP.position)
