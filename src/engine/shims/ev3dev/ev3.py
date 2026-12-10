# Zastepczy modul ev3dev.ev3 - program napisany na EV3 dziala bez zmian,
# a silniki i czujniki sa podlaczone do symulatora (przez modul ev3sim_bridge).
import ev3sim_bridge as _b

__all__ = [
    'Motor', 'LargeMotor', 'MediumMotor',
    'Sensor', 'InfraredSensor', 'UltrasonicSensor', 'ColorSensor', 'GyroSensor', 'TouchSensor',
    'Sound', 'Leds', 'Button', 'Screen', 'Display', 'PowerSupply',
    'OUTPUT_A', 'OUTPUT_B', 'OUTPUT_C', 'OUTPUT_D',
    'INPUT_1', 'INPUT_2', 'INPUT_3', 'INPUT_4',
    'DeviceNotFound',
]

OUTPUT_A, OUTPUT_B, OUTPUT_C, OUTPUT_D = 'outA', 'outB', 'outC', 'outD'
INPUT_1, INPUT_2, INPUT_3, INPUT_4 = 'in1', 'in2', 'in3', 'in4'


class DeviceNotFound(Exception):
    pass


def _port(address, prefix):
    if address is None:
        return None
    a = str(address).split(':')[-1]
    if not a.startswith(prefix):
        a = prefix + a
    return a


# ------------------------------------------------------------------ silniki

class Motor(object):
    COMMAND_RUN_FOREVER = 'run-forever'
    COMMAND_RUN_TO_ABS_POS = 'run-to-abs-pos'
    COMMAND_RUN_TO_REL_POS = 'run-to-rel-pos'
    COMMAND_RUN_TIMED = 'run-timed'
    COMMAND_RUN_DIRECT = 'run-direct'
    COMMAND_STOP = 'stop'
    COMMAND_RESET = 'reset'
    STOP_ACTION_COAST = 'coast'
    STOP_ACTION_BRAKE = 'brake'
    STOP_ACTION_HOLD = 'hold'
    STATE_RUNNING = 'running'

    def __init__(self, address=None, **kwargs):
        if address is None:
            raise DeviceNotFound('Podaj port silnika, np. LargeMotor(\'outB\')')
        self.address = _port(address, 'out')
        self._duty_cycle_sp = 0
        self.speed_sp = 0
        self.position_sp = 0
        self.time_sp = 0
        self.stop_action = 'coast'
        _b.motor_init(self.address)
        self._apply(kwargs)

    def _apply(self, kwargs):
        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def connected(self):
        return True

    @property
    def count_per_rot(self):
        return _b.count_per_rot()

    @property
    def max_speed(self):
        return _b.max_speed()

    @property
    def position(self):
        return _b.motor_position(self.address)

    @position.setter
    def position(self, value):
        _b.motor_set_position(self.address, int(value))

    @property
    def duty_cycle_sp(self):
        return self._duty_cycle_sp

    @duty_cycle_sp.setter
    def duty_cycle_sp(self, value):
        self._duty_cycle_sp = int(value)
        # w trybie run-direct zmiana dziala od razu (jak na EV3)
        _b.motor_duty(self.address, self._duty_cycle_sp)

    @property
    def duty_cycle(self):
        return _b.motor_duty_actual(self.address)

    @property
    def speed(self):
        return _b.motor_speed(self.address)

    @property
    def state(self):
        s = _b.motor_state(self.address)
        return [s] if s else []

    @property
    def is_running(self):
        return 'running' in self.state

    def _run(self, cmd, kwargs):
        self._apply(kwargs)
        _b.motor_command(self.address, cmd, self._duty_cycle_sp, self.speed_sp,
                         self.position_sp, self.time_sp, self.stop_action)

    def run_forever(self, **kwargs):
        self._run('run-forever', kwargs)

    def run_direct(self, **kwargs):
        self._run('run-direct', kwargs)

    def run_to_abs_pos(self, **kwargs):
        self._run('run-to-abs-pos', kwargs)

    def run_to_rel_pos(self, **kwargs):
        self._run('run-to-rel-pos', kwargs)

    def run_timed(self, **kwargs):
        self._run('run-timed', kwargs)

    def stop(self, **kwargs):
        self._run('stop', kwargs)

    def reset(self, **kwargs):
        self._run('stop', {})
        _b.motor_set_position(self.address, 0)
        self._apply(kwargs)

    @property
    def command(self):
        return None

    @command.setter
    def command(self, value):
        self._run(value, {})

    def wait(self, cond, timeout=None):
        import time
        start = time.time()
        while not cond(self.state):
            if timeout is not None and (time.time() - start) * 1000 >= timeout:
                return False
            time.sleep(0.01)
        return True

    def wait_until(self, s, timeout=None):
        return self.wait(lambda state: s in state, timeout)

    def wait_while(self, s, timeout=None):
        return self.wait(lambda state: s not in state, timeout)

    def wait_until_not_moving(self, timeout=None):
        return self.wait_while('running', timeout)

    def __repr__(self):
        return '{}({!r})'.format(type(self).__name__, self.address)


class LargeMotor(Motor):
    pass


class MediumMotor(Motor):
    pass


# ---------------------------------------------------------------- czujniki

class Sensor(object):
    _type = None
    _name = 'czujnik'

    def __init__(self, address=None, **kwargs):
        self.address = _b.sensor_find(_port(address, 'in'), self._type, self._name)
        self.mode = kwargs.get('mode', getattr(self, 'MODES', [''])[0])

    @property
    def connected(self):
        return True

    def _read(self):
        return _b.sensor_read(self.address)

    def value(self, n=0):
        return self._read()


class InfraredSensor(Sensor):
    _type = 'ir'
    _name = 'podczerwieni (InfraredSensor)'
    MODES = ['IR-PROX', 'IR-SEEK', 'IR-REMOTE']

    @property
    def proximity(self):
        return int(self._read())


class UltrasonicSensor(Sensor):
    _type = 'us'
    _name = 'ultradzwiekowego (UltrasonicSensor)'
    MODES = ['US-DIST-CM', 'US-DIST-IN', 'US-LISTEN']

    @property
    def distance_centimeters(self):
        return float(self._read())

    @property
    def distance_inches(self):
        return round(float(self._read()) / 2.54, 1)

    @property
    def other_sensor_present(self):
        return False

    def value(self, n=0):
        # tryb US-DIST-CM zwraca milimetry/10 jako liczbe calkowita w mm*10
        return int(float(self._read()) * 10)


class ColorSensor(Sensor):
    _type = 'color'
    _name = 'koloru (ColorSensor)'
    MODES = ['COL-REFLECT', 'COL-AMBIENT', 'COL-COLOR']
    COLOR_NOCOLOR, COLOR_BLACK, COLOR_BLUE, COLOR_GREEN, COLOR_YELLOW, COLOR_RED, COLOR_WHITE, COLOR_BROWN = range(8)
    COLORS = ('NoColor', 'Black', 'Blue', 'Green', 'Yellow', 'Red', 'White', 'Brown')

    @property
    def reflected_light_intensity(self):
        return int(self._read())

    @property
    def ambient_light_intensity(self):
        return 20

    @property
    def color(self):
        return _b.sensor_color(self.address)

    @property
    def color_name(self):
        return self.COLORS[self.color]

    def value(self, n=0):
        if self.mode == 'COL-COLOR':
            return self.color
        return self.reflected_light_intensity


class GyroSensor(Sensor):
    _type = 'gyro'
    _name = 'zyroskopu (GyroSensor)'
    MODES = ['GYRO-ANG', 'GYRO-RATE', 'GYRO-G&A']

    @property
    def angle(self):
        return int(self._read())

    @property
    def rate(self):
        return _b.gyro_rate()


class TouchSensor(Sensor):
    _type = 'touch'
    _name = 'dotyku (TouchSensor)'
    MODES = ['TOUCH']

    @property
    def is_pressed(self):
        return bool(self._read())


# ------------------------------------------------- reszta kostki (atrapy)

class Sound(object):
    @staticmethod
    def beep(*a, **k):
        print('[dzwiek] beep')

    @staticmethod
    def tone(*a, **k):
        print('[dzwiek] tone')

    @staticmethod
    def speak(text, *a, **k):
        print('[dzwiek] mowi: {}'.format(text))

    @staticmethod
    def play(*a, **k):
        print('[dzwiek] play')


class Leds(object):
    LEFT = RIGHT = None
    BLACK, RED, GREEN, AMBER, ORANGE, YELLOW = 'black', 'red', 'green', 'amber', 'orange', 'yellow'

    @staticmethod
    def set_color(*a, **k):
        pass

    @staticmethod
    def all_off():
        pass

    @staticmethod
    def set(*a, **k):
        pass


class Button(object):
    def __init__(self):
        self.on_change = None

    def any(self):
        return False

    def process(self):
        pass

    up = down = left = right = enter = backspace = False


class Screen(object):
    def __init__(self, *a, **k):
        pass

    def clear(self):
        pass

    def update(self):
        pass

    def draw(self):
        return self

    def __getattr__(self, name):
        return lambda *a, **k: None


Display = Screen


class PowerSupply(object):
    measured_volts = 8.0
    measured_amps = 0.2
    max_voltage = 9.0
    min_voltage = 6.0
