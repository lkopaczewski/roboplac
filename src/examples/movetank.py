#!/usr/bin/env python3
# ev3dev2: MoveTank i MoveSteering - jazda po kwadracie i luk.
from ev3dev2.motor import MoveTank, MoveSteering, OUTPUT_B, OUTPUT_C, SpeedPercent
from ev3dev2.sensor.lego import UltrasonicSensor

tank = MoveTank(OUTPUT_B, OUTPUT_C)
us = UltrasonicSensor()

# kwadrat: prosto 2 obroty kol, obrot w miejscu ~90 stopni
for bok in range(4):
    tank.on_for_rotations(SpeedPercent(40), SpeedPercent(40), 2)
    tank.on_for_degrees(SpeedPercent(25), SpeedPercent(-25), 190)
    print('bok', bok + 1, '- przed robotem', us.distance_centimeters, 'cm')

# luk w prawo
steer = MoveSteering(OUTPUT_B, OUTPUT_C)
steer.on_for_seconds(steering=30, speed=SpeedPercent(40), seconds=3)
print('koniec')
