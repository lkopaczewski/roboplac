# pybricks.robotics - DriveBase (jazda w mm, obroty w stopniach; dodatni kat = w prawo)
import math
import time


class DriveBase(object):
    def __init__(self, left_motor, right_motor, wheel_diameter, axle_track):
        self.left = left_motor
        self.right = right_motor
        self.wheel_diameter = float(wheel_diameter)
        self.axle_track = float(axle_track)
        self._circ = math.pi * self.wheel_diameter
        self._straight_speed = 200.0      # mm/s
        self._straight_acc = 400.0
        self._turn_rate = 100.0           # deg/s
        self._turn_acc = 400.0
        self._base_l = 0
        self._base_r = 0
        self.reset()

    # mm -> stopnie kola
    def _deg(self, mm):
        return mm / self._circ * 360.0

    def _wait(self):
        while _running(self.left) or _running(self.right):
            time.sleep(0.01)

    def settings(self, straight_speed=None, straight_acceleration=None, turn_rate=None, turn_acceleration=None):
        if all(v is None for v in (straight_speed, straight_acceleration, turn_rate, turn_acceleration)):
            return (self._straight_speed, self._straight_acc, self._turn_rate, self._turn_acc)
        if straight_speed is not None:
            self._straight_speed = float(straight_speed)
        if straight_acceleration is not None:
            self._straight_acc = float(straight_acceleration)
        if turn_rate is not None:
            self._turn_rate = float(turn_rate)
        if turn_acceleration is not None:
            self._turn_acc = float(turn_acceleration)

    def straight(self, distance, then=None, wait=True):
        d = self._deg(distance)
        v = self._deg(self._straight_speed)
        self.left.run_angle(v, d, wait=False)
        self.right.run_angle(v, d, wait=False)
        if wait:
            self._wait()

    def turn(self, angle, then=None, wait=True):
        # luk kazdego kola = kat * rozstaw / 2
        d = angle * self.axle_track / self.wheel_diameter
        v = self._turn_rate * self.axle_track / self.wheel_diameter
        self.left.run_angle(v, d, wait=False)
        self.right.run_angle(v, -d, wait=False)
        if wait:
            self._wait()

    def curve(self, radius, angle, then=None, wait=True):
        arc_c = math.radians(abs(angle)) * abs(radius)
        half = self.axle_track / 2.0
        r_l = abs(radius) + half if angle * radius >= 0 else abs(radius) - half
        r_r = abs(radius) - half if angle * radius >= 0 else abs(radius) + half
        k = math.radians(abs(angle))
        dl, dr = self._deg(k * r_l), self._deg(k * r_r)
        v = self._deg(self._straight_speed)
        m = max(abs(dl), abs(dr)) or 1
        sgn = 1 if radius >= 0 else -1
        self.left.run_angle(v * abs(dl) / m, sgn * dl, wait=False)
        self.right.run_angle(v * abs(dr) / m, sgn * dr, wait=False)
        if wait:
            self._wait()

    def drive(self, speed, turn_rate):
        w = math.radians(turn_rate) * self.axle_track / 2.0  # dodatni = w prawo
        self.left.run(self._deg(speed + w))
        self.right.run(self._deg(speed - w))

    def stop(self):
        self.left.stop()
        self.right.stop()

    def brake(self):
        self.left.brake()
        self.right.brake()

    def distance(self):
        l = self.left.angle() - self._base_l
        r = self.right.angle() - self._base_r
        return int(round((l + r) / 2.0 * self._circ / 360.0))

    def angle(self):
        l = self.left.angle() - self._base_l
        r = self.right.angle() - self._base_r
        return int(round((l - r) * self.wheel_diameter / (2.0 * self.axle_track)))

    def state(self):
        vl, vr = self.left.speed(), self.right.speed()
        speed = (vl + vr) / 2.0 * self._circ / 360.0
        rate = (vl - vr) * self.wheel_diameter / (2.0 * self.axle_track)
        return (self.distance(), int(speed), self.angle(), int(rate))

    def reset(self):
        self._base_l = self.left.angle()
        self._base_r = self.right.angle()

    def done(self):
        return not (_running(self.left) or _running(self.right))

    def stalled(self):
        return False


def _running(m):
    import ev3sim_bridge as _b
    return bool(_b.motor_state(m._port))
