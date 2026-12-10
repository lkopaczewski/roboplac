#!/usr/bin/env pybricks-micropython
# Pybricks: DriveBase - jazda w milimetrach, obroty w stopniach (dodatni = w prawo).
from pybricks.hubs import EV3Brick
from pybricks.ev3devices import Motor, UltrasonicSensor
from pybricks.parameters import Port
from pybricks.robotics import DriveBase
from pybricks.tools import wait

ev3 = EV3Brick()
lewy = Motor(Port.B)
prawy = Motor(Port.C)
oko = UltrasonicSensor(Port.S2)

# kola 56 mm, rozstaw 118 mm (jak R = 2,8 cm i L = 11,8 cm)
robot = DriveBase(lewy, prawy, wheel_diameter=56, axle_track=118)

for bok in range(4):
    robot.straight(400)
    robot.turn(-90)          # w lewo
    print('bok', bok + 1, 'dystans', robot.distance(), 'mm, kat', robot.angle(), 'st.')

# jazda, dopoki nic nie ma blizej niz 30 cm
robot.drive(150, 0)
while oko.distance() > 300:
    wait(20)
robot.stop()
ev3.speaker.say('Koniec')
