#!/usr/bin/env python3
# KOLO I OSEMKA
# Rozna moc kol = jazda po luku. Promien luku wynika z napedu roznicowego:
#     r = L/2 * (vP + vL) / (vP - vL)
# Robot robi jedno kolo w lewo i jedno w prawo - powstaje osemka.
#
# Sprobuj: zmien moce i porownaj promien na planszy z obliczonym.
import math
from ev3dev.ev3 import *
from time import sleep

R = 2.8
L = 11.8
OBROTY_100 = 170   # obroty kola przy 100% mocy (zakladka Robot)

silnikL = LargeMotor('outB')
silnikP = LargeMotor('outC')

WOLNY, SZYBKI = 15, 45   # [%]


def predkosc(moc):
    # [cm/s] dla danej mocy
    return moc / 100 * OBROTY_100 / 60 * 2 * math.pi * R


def kolo(lewy, prawy):
    vL, vP = predkosc(lewy), predkosc(prawy)
    omega = (vP - vL) / L                 # [rad/s]
    r = L / 2 * (vP + vL) / (vP - vL)
    czas = 2 * math.pi / abs(omega)       # pelne kolo
    print('promien {:.1f} cm, czas {:.1f} s'.format(abs(r), czas))
    silnikL.run_direct(duty_cycle_sp=lewy)
    silnikP.run_direct(duty_cycle_sp=prawy)
    sleep(czas)


kolo(WOLNY, SZYBKI)    # w lewo
kolo(SZYBKI, WOLNY)    # w prawo
silnikL.stop(stop_action='brake')
silnikP.stop(stop_action='brake')
