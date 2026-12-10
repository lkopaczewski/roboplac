# ev3dev2.motor - silniki, predkosci i pary silnikow (MoveTank, MoveSteering, ...)
import math
import time
import ev3sim_bridge as _b
from ev3dev2 import DeviceNotFound

OUTPUT_A, OUTPUT_B, OUTPUT_C, OUTPUT_D = 'outA', 'outB', 'outC', 'outD'

WAIT_RUNNING_TIMEOUT = 100


def _port(address):
    if address is None:
        raise DeviceNotFound('Podaj port silnika, np. LargeMotor(OUTPUT_B)')
    a = str(address).split(':')[-1]
    return a if a.startswith('out') else 'out' + a


# ---------------------------------------------------------------- jednostki predkosci

class SpeedValue(object):
    def __rmul__(self, other):
        return self.__mul__(other)


class _DummyMotor(object):
    @property
    def max_speed(self):
        return _b.max_speed()

    count_per_rot = property(lambda self: _b.count_per_rot())


class SpeedPercent(SpeedValue):
    def __init__(self, percent, desc=None):
        if percent < -100 or percent > 100:
            raise ValueError('{} is an invalid percentage, must be between -100 and 100 (inclusive)'.format(percent))
        self.percent = percent

    def __str__(self):
        return str(self.percent) + '%'

    def __mul__(self, other):
        return SpeedPercent(self.percent * other)

    def to_native_units(self, motor=None):
        return self.percent / 100.0 * (motor or _DummyMotor()).max_speed


class SpeedNativeUnits(SpeedValue):
    def __init__(self, native_counts, desc=None):
        self.native_counts = native_counts

    def __mul__(self, other):
        return SpeedNativeUnits(self.native_counts * other)

    def to_native_units(self, motor=None):
        return self.native_counts


class SpeedRPS(SpeedValue):
    def __init__(self, rotations_per_second, desc=None):
        self.rotations_per_second = rotations_per_second

    def __mul__(self, other):
        return SpeedRPS(self.rotations_per_second * other)

    def to_native_units(self, motor=None):
        return self.rotations_per_second * (motor or _DummyMotor()).count_per_rot


class SpeedRPM(SpeedValue):
    def __init__(self, rotations_per_minute, desc=None):
        self.rotations_per_minute = rotations_per_minute

    def __mul__(self, other):
        return SpeedRPM(self.rotations_per_minute * other)

    def to_native_units(self, motor=None):
        return self.rotations_per_minute / 60.0 * (motor or _DummyMotor()).count_per_rot


class SpeedDPS(SpeedValue):
    def __init__(self, degrees_per_second, desc=None):
        self.degrees_per_second = degrees_per_second

    def __mul__(self, other):
        return SpeedDPS(self.degrees_per_second * other)

    def to_native_units(self, motor=None):
        return self.degrees_per_second / 360.0 * (motor or _DummyMotor()).count_per_rot


class SpeedDPM(SpeedValue):
    def __init__(self, degrees_per_minute, desc=None):
        self.degrees_per_minute = degrees_per_minute

    def __mul__(self, other):
        return SpeedDPM(self.degrees_per_minute * other)

    def to_native_units(self, motor=None):
        return self.degrees_per_minute / 60.0 / 360.0 * (motor or _DummyMotor()).count_per_rot


def _native(speed, motor):
    """Liczba = procent (jak w ev3dev2), SpeedValue = przeliczenie."""
    if not isinstance(speed, SpeedValue):
        if -100 <= speed <= 100:
            speed = SpeedPercent(speed)
        else:
            raise ValueError('{} is an invalid speed percentage, must be between -100 and 100 (inclusive)'.format(speed))
    v = speed.to_native_units(motor)
    if abs(v) > motor.max_speed + 1e-6:
        raise ValueError('{} is an invalid speed, must be between {} and {}'.format(v, -motor.max_speed, motor.max_speed))
    return v


# ---------------------------------------------------------------- silnik

class Motor(object):
    SYSTEM_CLASS_NAME = 'tacho-motor'
    COMMAND_RUN_FOREVER = 'run-forever'
    COMMAND_RUN_TO_ABS_POS = 'run-to-abs-pos'
    COMMAND_RUN_TO_REL_POS = 'run-to-rel-pos'
    COMMAND_RUN_TIMED = 'run-timed'
    COMMAND_RUN_DIRECT = 'run-direct'
    COMMAND_STOP = 'stop'
    COMMAND_RESET = 'reset'
    STATE_RUNNING = 'running'
    STATE_HOLDING = 'holding'
    STOP_ACTION_COAST = 'coast'
    STOP_ACTION_BRAKE = 'brake'
    STOP_ACTION_HOLD = 'hold'

    def __init__(self, address=None, name_pattern=None, name_exact=False, **kwargs):
        self.address = _port(address)
        self._duty_cycle_sp = 0
        self.speed_sp = 0
        self.position_sp = 0
        self.time_sp = 0
        self.stop_action = 'coast'
        _b.motor_init(self.address)
        for k, v in kwargs.items():
            setattr(self, k, v)

    def __str__(self):
        return '{}({})'.format(type(self).__name__, self.address)

    __repr__ = __str__

    @property
    def max_speed(self):
        return _b.max_speed()

    @property
    def count_per_rot(self):
        return _b.count_per_rot()

    @property
    def position(self):
        return _b.motor_position(self.address)

    @position.setter
    def position(self, value):
        _b.motor_set_position(self.address, int(value))

    @property
    def degrees(self):
        return self.position * 360.0 / self.count_per_rot

    @property
    def rotations(self):
        return float(self.position) / self.count_per_rot

    @property
    def speed(self):
        return _b.motor_speed(self.address)

    @property
    def duty_cycle(self):
        return _b.motor_duty_actual(self.address)

    @property
    def duty_cycle_sp(self):
        return self._duty_cycle_sp

    @duty_cycle_sp.setter
    def duty_cycle_sp(self, value):
        self._duty_cycle_sp = int(value)
        _b.motor_duty(self.address, self._duty_cycle_sp)

    @property
    def state(self):
        s = _b.motor_state(self.address)
        return [s] if s else []

    @property
    def is_running(self):
        return 'running' in self.state

    @property
    def is_holding(self):
        return False

    @property
    def is_stalled(self):
        return self.is_running and _b.colliding()

    def _cmd(self, cmd, kwargs=None):
        for k, v in (kwargs or {}).items():
            setattr(self, k, v)
        _b.motor_command(self.address, cmd, self._duty_cycle_sp, self.speed_sp,
                         self.position_sp, self.time_sp, self.stop_action)

    @property
    def command(self):
        return None

    @command.setter
    def command(self, value):
        self._cmd(value)

    def run_forever(self, **kwargs):
        self._cmd('run-forever', kwargs)

    def run_to_abs_pos(self, **kwargs):
        self._cmd('run-to-abs-pos', kwargs)

    def run_to_rel_pos(self, **kwargs):
        self._cmd('run-to-rel-pos', kwargs)

    def run_timed(self, **kwargs):
        self._cmd('run-timed', kwargs)

    def run_direct(self, **kwargs):
        self._cmd('run-direct', kwargs)

    def stop(self, **kwargs):
        self._cmd('stop', kwargs)

    def reset(self, **kwargs):
        self._cmd('stop')
        _b.motor_set_position(self.address, 0)

    def wait(self, cond, timeout=None):
        start = time.time()
        while not cond(self.state):
            if timeout is not None and (time.time() - start) * 1000 >= timeout:
                return False
            time.sleep(0.01)
        return True

    def wait_until_not_moving(self, timeout=None):
        return self.wait(lambda state: 'running' not in state, timeout)

    def wait_until(self, s, timeout=None):
        return self.wait(lambda state: s in state, timeout)

    def wait_while(self, s, timeout=None):
        return self.wait(lambda state: s not in state, timeout)

    # ------------------------------------------------ API wysokiego poziomu
    def _set_brake(self, brake):
        self.stop_action = 'hold' if brake else 'coast'

    def on(self, speed, brake=True, block=False):
        self.speed_sp = int(round(_native(speed, self)))
        self._set_brake(brake)
        self.run_forever()

    def off(self, brake=True):
        self._set_brake(brake)
        self.stop()

    def on_for_degrees(self, speed, degrees, brake=True, block=True):
        v = _native(speed, self)
        if v < 0:
            degrees = -degrees
        self.speed_sp = int(round(abs(v)))
        self.position_sp = int(round(degrees * self.count_per_rot / 360.0))
        self._set_brake(brake)
        self.run_to_rel_pos()
        if block:
            self.wait_until_not_moving()

    def on_for_rotations(self, speed, rotations, brake=True, block=True):
        self.on_for_degrees(speed, rotations * 360, brake, block)

    def on_to_position(self, speed, position, brake=True, block=True):
        self.speed_sp = int(round(abs(_native(speed, self))))
        self.position_sp = int(position)
        self._set_brake(brake)
        self.run_to_abs_pos()
        if block:
            self.wait_until_not_moving()

    def on_for_seconds(self, speed, seconds, brake=True, block=True):
        self.speed_sp = int(round(_native(speed, self)))
        self.time_sp = int(seconds * 1000)
        self._set_brake(brake)
        self.run_timed()
        if block:
            self.wait_until_not_moving()


class LargeMotor(Motor):
    pass


class MediumMotor(Motor):
    pass


# ---------------------------------------------------------------- pary silnikow

class MotorSet(object):
    def __init__(self, motor_specs, desc=None):
        self.motors = {}
        for port, cls in motor_specs.items():
            self.motors[port] = cls(port)

    def off(self, motors=None, brake=True):
        for m in (motors or self.motors.values()):
            m.off(brake=brake)

    stop = off

    def wait_until_not_moving(self, timeout=None):
        for m in self.motors.values():
            m.wait_until_not_moving(timeout)

    @property
    def is_running(self):
        return any(m.is_running for m in self.motors.values())


class MoveTank(MotorSet):
    def __init__(self, left_motor_port, right_motor_port, desc=None, motor_class=LargeMotor):
        MotorSet.__init__(self, {left_motor_port: motor_class, right_motor_port: motor_class}, desc)
        self.left_motor = self.motors[left_motor_port]
        self.right_motor = self.motors[right_motor_port]
        self.max_speed = self.left_motor.max_speed
        self.gyro = None

    def _unpack(self, left_speed, right_speed):
        return _native(left_speed, self.left_motor), _native(right_speed, self.right_motor)

    def _block(self, block):
        if block:
            self.left_motor.wait_until_not_moving()
            self.right_motor.wait_until_not_moving()

    def on_for_degrees(self, left_speed, right_speed, degrees, brake=True, block=True):
        l, r = self._unpack(left_speed, right_speed)
        if degrees == 0 or (l == 0 and r == 0):
            ld, rd = degrees, degrees
        elif abs(l) > abs(r):
            ld, rd = degrees, abs(r / l) * degrees
        else:
            ld, rd = abs(l / r) * degrees, degrees
        for m, v, d in ((self.left_motor, l, ld), (self.right_motor, r, rd)):
            m.speed_sp = int(round(abs(v)))
            m.position_sp = int(round((d if v >= 0 else -d) * m.count_per_rot / 360.0))
            m._set_brake(brake)
        self.left_motor.run_to_rel_pos()
        self.right_motor.run_to_rel_pos()
        self._block(block)

    def on_for_rotations(self, left_speed, right_speed, rotations, brake=True, block=True):
        self.on_for_degrees(left_speed, right_speed, rotations * 360, brake, block)

    def on_for_seconds(self, left_speed, right_speed, seconds, brake=True, block=True):
        l, r = self._unpack(left_speed, right_speed)
        for m, v in ((self.left_motor, l), (self.right_motor, r)):
            m.speed_sp = int(round(v))
            m.time_sp = int(seconds * 1000)
            m._set_brake(brake)
        self.left_motor.run_timed()
        self.right_motor.run_timed()
        self._block(block)

    def on(self, left_speed, right_speed):
        l, r = self._unpack(left_speed, right_speed)
        self.left_motor.speed_sp = int(round(l))
        self.right_motor.speed_sp = int(round(r))
        self.left_motor.run_forever()
        self.right_motor.run_forever()


class MoveSteering(MoveTank):
    def get_speed_steering(self, steering, speed):
        if steering > 100 or steering < -100:
            raise ValueError('{} is an invalid steering, must be between -100 and 100 (inclusive)'.format(steering))
        speed = _native(speed, self.left_motor)
        left_speed = speed
        right_speed = speed
        speed_factor = (50 - abs(float(steering))) / 50
        if steering >= 0:
            right_speed *= speed_factor
        else:
            left_speed *= speed_factor
        return SpeedNativeUnits(left_speed), SpeedNativeUnits(right_speed)

    def on_for_rotations(self, steering, speed, rotations, brake=True, block=True):
        l, r = self.get_speed_steering(steering, speed)
        MoveTank.on_for_rotations(self, l, r, rotations, brake, block)

    def on_for_degrees(self, steering, speed, degrees, brake=True, block=True):
        l, r = self.get_speed_steering(steering, speed)
        MoveTank.on_for_degrees(self, l, r, degrees, brake, block)

    def on_for_seconds(self, steering, speed, seconds, brake=True, block=True):
        l, r = self.get_speed_steering(steering, speed)
        MoveTank.on_for_seconds(self, l, r, seconds, brake, block)

    def on(self, steering, speed):
        l, r = self.get_speed_steering(steering, speed)
        MoveTank.on(self, l, r)


class MoveDifferential(MoveTank):
    """Jazda na odleglosc i obroty o kat - wymiary z klasy kola i rozstawu [mm]."""

    def __init__(self, left_motor_port, right_motor_port, wheel_class, wheel_distance_mm,
                 desc=None, motor_class=LargeMotor):
        MoveTank.__init__(self, left_motor_port, right_motor_port, desc, motor_class)
        self.wheel = wheel_class()
        self.wheel_distance_mm = wheel_distance_mm
        self.circumference_mm = self.wheel.circumference_mm
        self.min_circle_radius_mm = self.wheel_distance_mm / 2

    def on_for_distance(self, speed, distance_mm, brake=True, block=True):
        rotations = distance_mm / self.wheel.circumference_mm
        MoveTank.on_for_rotations(self, speed, speed, rotations, brake, block)

    def _turn(self, speed, degrees, brake, block, right):
        arc = math.pi * self.wheel_distance_mm * abs(degrees) / 360.0
        rotations = arc / self.wheel.circumference_mm
        sign = 1 if right else -1
        if degrees < 0:
            sign = -sign
        v = _native(speed, self.left_motor)
        MoveTank.on_for_rotations(self, SpeedNativeUnits(sign * abs(v)), SpeedNativeUnits(-sign * abs(v)),
                                  rotations, brake, block)

    def turn_right(self, speed, degrees, brake=True, block=True, error_margin=2, use_gyro=False):
        self._turn(speed, degrees, brake, block, True)

    def turn_left(self, speed, degrees, brake=True, block=True, error_margin=2, use_gyro=False):
        self._turn(speed, degrees, brake, block, False)

    def turn_degrees(self, speed, degrees, brake=True, block=True, error_margin=2, use_gyro=False):
        # dodatni kat = w lewo (przeciwnie do zegara), jak w ev3dev2
        if degrees >= 0:
            self.turn_left(speed, degrees, brake, block)
        else:
            self.turn_right(speed, -degrees, brake, block)

    def on_arc_right(self, speed, radius_mm, distance_mm, brake=True, block=True):
        self._arc(speed, radius_mm, distance_mm, brake, block, True)

    def on_arc_left(self, speed, radius_mm, distance_mm, brake=True, block=True):
        self._arc(speed, radius_mm, distance_mm, brake, block, False)

    def _arc(self, speed, radius_mm, distance_mm, brake, block, right):
        half = self.wheel_distance_mm / 2.0
        outer = (radius_mm + half) / radius_mm
        inner = (radius_mm - half) / radius_mm
        v = _native(speed, self.left_motor)
        rot = distance_mm / self.wheel.circumference_mm
        l, r = (outer, inner) if right else (inner, outer)
        MoveTank.on_for_rotations(self, SpeedNativeUnits(v * l / max(l, r)), SpeedNativeUnits(v * r / max(l, r)),
                                  rot * max(l, r), brake, block)
