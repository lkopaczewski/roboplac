# pybricks.ev3devices - silniki i czujniki EV3 (API EV3 MicroPython 2.0)
import time
import ev3sim_bridge as _b
from pybricks.parameters import Direction, Stop, Color, _port


def _stop_action(then):
    if then is None:
        return 'hold'
    return getattr(then, 'value', str(then))


class Control(object):
    """motor.control - ustawienia regulatora (w symulatorze tylko zapamietane)."""

    def __init__(self):
        self.scale = 1
        self._limits = (800, 1600, 100)

    def limits(self, speed=None, acceleration=None, actuation=None):
        if speed is None and acceleration is None and actuation is None:
            return self._limits
        self._limits = (speed or self._limits[0], acceleration or self._limits[1], actuation or self._limits[2])

    def pid(self, *a, **k):
        return (0, 0, 0, 0, 0, 0)

    def target_tolerances(self, *a, **k):
        return (10, 10)

    def stall_tolerances(self, *a, **k):
        return (20, 200)

    def done(self):
        return True

    def stalled(self):
        return False


class Motor(object):
    def __init__(self, port, positive_direction=Direction.CLOCKWISE, gears=None):
        self._port = _port(port, 'out')
        self._dir = -1 if positive_direction == Direction.COUNTERCLOCKWISE else 1
        _b.motor_init(self._port)
        self.control = Control()
        self._duty = 0

    def _cpr(self):
        return _b.count_per_rot()

    def _cmd(self, cmd, duty=0, speed=0, pos=0, time_ms=0, stop='coast'):
        _b.motor_command(self._port, cmd, int(duty), int(round(speed)), int(round(pos)), int(time_ms), stop)

    def _wait(self):
        while _b.motor_state(self._port):
            time.sleep(0.01)

    # odczyty
    def angle(self):
        return int(self._dir * _b.motor_position(self._port) * 360 / self._cpr())

    def speed(self):
        return self._dir * _b.motor_speed(self._port)

    def reset_angle(self, angle=None):
        a = 0 if angle is None else angle
        _b.motor_set_position(self._port, int(self._dir * a * self._cpr() / 360))

    # zatrzymanie
    def stop(self):
        self._cmd('stop', stop='coast')

    def brake(self):
        self._cmd('stop', stop='brake')

    def hold(self):
        self._cmd('stop', stop='hold')

    # ruch
    def run(self, speed):
        self._cmd('run-forever', speed=self._dir * speed)

    def run_time(self, speed, time_ms, then=Stop.HOLD, wait=True):
        self._cmd('run-timed', speed=self._dir * speed, time_ms=time_ms, stop=_stop_action(then))
        if wait:
            self._wait()

    def run_angle(self, speed, rotation_angle, then=Stop.HOLD, wait=True):
        sign = -1 if (speed < 0) != (rotation_angle < 0) else 1
        ticks = sign * abs(rotation_angle) * self._cpr() / 360
        self._cmd('run-to-rel-pos', speed=abs(speed), pos=self._dir * ticks, stop=_stop_action(then))
        if wait:
            self._wait()

    def run_target(self, speed, target_angle, then=Stop.HOLD, wait=True):
        ticks = target_angle * self._cpr() / 360
        self._cmd('run-to-abs-pos', speed=abs(speed), pos=self._dir * ticks, stop=_stop_action(then))
        if wait:
            self._wait()

    def track_target(self, target_angle):
        self.run_target(_b.max_speed(), target_angle, Stop.HOLD, False)

    def run_until_stalled(self, speed, then=Stop.COAST, duty_limit=None):
        self.run(speed)
        t0 = time.time()
        while True:
            time.sleep(0.01)
            if time.time() - t0 > 0.1 and _b.colliding():
                break
        self._cmd('stop', stop=_stop_action(then))
        return self.angle()

    def dc(self, duty):
        self._cmd('run-direct', duty=self._dir * max(-100, min(100, duty)))


class _Sensor(object):
    _type = None
    _name = 'czujnik'

    def __init__(self, port):
        self._port = _b.sensor_find(_port(port, 'in'), self._type, self._name)

    def _read(self):
        return _b.sensor_read(self._port)


class TouchSensor(_Sensor):
    _type = 'touch'
    _name = 'dotyku (TouchSensor)'

    def pressed(self):
        return bool(self._read())


class ColorSensor(_Sensor):
    _type = 'color'
    _name = 'koloru (ColorSensor)'

    _CODES = (None, Color.BLACK, Color.BLUE, Color.GREEN, Color.YELLOW, Color.RED, Color.WHITE, Color.BROWN)
    _RGB = ((0, 0, 0), (8, 8, 8), (12, 24, 63), (16, 55, 24), (90, 78, 16), (78, 16, 16), (98, 98, 98), (47, 31, 16))

    def color(self):
        return self._CODES[_b.sensor_color(self._port)]

    def ambient(self):
        return 20

    def reflection(self):
        return int(self._read())

    def rgb(self):
        return self._RGB[_b.sensor_color(self._port)]


class InfraredSensor(_Sensor):
    _type = 'ir'
    _name = 'podczerwieni (InfraredSensor)'

    def distance(self):
        return int(self._read())

    def beacon(self, channel):
        return (None, None)

    def buttons(self, channel):
        return []

    def keypad(self):
        return []


class UltrasonicSensor(_Sensor):
    _type = 'us'
    _name = 'ultradzwiekowego (UltrasonicSensor)'

    def distance(self, silent=False):
        return int(round(float(self._read()) * 10))  # mm

    def presence(self):
        return False


class GyroSensor(_Sensor):
    _type = 'gyro'
    _name = 'zyroskopu (GyroSensor)'

    def __init__(self, port, positive_direction=Direction.CLOCKWISE):
        _Sensor.__init__(self, port)
        self._dir = -1 if positive_direction == Direction.COUNTERCLOCKWISE else 1
        self._offset = 0

    def angle(self):
        return self._dir * int(self._read()) - self._offset

    def speed(self):
        return self._dir * _b.gyro_rate()

    def reset_angle(self, angle):
        self._offset = self._dir * int(self._read()) - angle
