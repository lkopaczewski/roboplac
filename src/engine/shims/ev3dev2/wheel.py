# ev3dev2.wheel - kola LEGO (srednica i szerokosc w mm)
import math


class Wheel(object):
    def __init__(self, diameter_mm, width_mm):
        self.diameter_mm = float(diameter_mm)
        self.width_mm = float(width_mm)
        self.circumference_mm = math.pi * self.diameter_mm

    @property
    def radius_mm(self):
        return self.diameter_mm / 2


class EV3Tire(Wheel):
    def __init__(self):
        Wheel.__init__(self, 43.2, 21)


class EV3EducationSetRim(Wheel):
    def __init__(self):
        Wheel.__init__(self, 43, 26)


class EV3EducationSetTire(Wheel):
    def __init__(self):
        Wheel.__init__(self, 56, 28)
