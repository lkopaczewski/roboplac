# ev3dev2.sensor.lego - czujniki EV3
import time
import ev3sim_bridge as _b
from ev3dev2.sensor import Sensor


class TouchSensor(Sensor):
    _type = 'touch'
    _name = 'dotyku (TouchSensor)'
    MODES = ('TOUCH',)

    @property
    def is_pressed(self):
        return bool(self._read())

    @property
    def is_released(self):
        return not self.is_pressed

    def _wait(self, want, timeout_ms=None, sleep_ms=10):
        start = time.time()
        while self.is_pressed != want:
            if timeout_ms is not None and (time.time() - start) * 1000 >= timeout_ms:
                return False
            time.sleep(sleep_ms / 1000.0)
        return True

    def wait_for_pressed(self, timeout_ms=None, sleep_ms=10):
        return self._wait(True, timeout_ms, sleep_ms)

    def wait_for_released(self, timeout_ms=None, sleep_ms=10):
        return self._wait(False, timeout_ms, sleep_ms)

    def wait_for_bump(self, timeout_ms=None, sleep_ms=10):
        return self.wait_for_pressed(timeout_ms, sleep_ms) and self.wait_for_released(timeout_ms, sleep_ms)


class ColorSensor(Sensor):
    _type = 'color'
    _name = 'koloru (ColorSensor)'
    MODES = ('COL-REFLECT', 'COL-AMBIENT', 'COL-COLOR', 'REF-RAW', 'RGB-RAW')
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

    _RGB = ((0, 0, 0), (20, 20, 20), (30, 60, 160), (40, 140, 60), (230, 200, 40),
            (200, 40, 40), (250, 250, 250), (120, 80, 40))

    @property
    def rgb(self):
        return self._RGB[self.color]

    @property
    def raw(self):
        return self.rgb


class UltrasonicSensor(Sensor):
    _type = 'us'
    _name = 'ultradzwiekowego (UltrasonicSensor)'
    MODES = ('US-DIST-CM', 'US-DIST-IN', 'US-LISTEN', 'US-SI-CM', 'US-SI-IN')

    @property
    def distance_centimeters(self):
        return float(self._read())

    distance_centimeters_continuous = distance_centimeters
    distance_centimeters_ping = distance_centimeters

    @property
    def distance_inches(self):
        return round(float(self._read()) / 2.54, 1)

    distance_inches_continuous = distance_inches
    distance_inches_ping = distance_inches

    @property
    def other_sensor_present(self):
        return False


class GyroSensor(Sensor):
    _type = 'gyro'
    _name = 'zyroskopu (GyroSensor)'
    MODES = ('GYRO-ANG', 'GYRO-RATE', 'GYRO-FAS', 'GYRO-G&A', 'GYRO-CAL')

    def __init__(self, address=None, **kwargs):
        Sensor.__init__(self, address, **kwargs)
        self._offset = 0

    @property
    def angle(self):
        return int(self._read()) - self._offset

    @property
    def rate(self):
        return _b.gyro_rate()

    @property
    def angle_and_rate(self):
        return self.angle, self.rate

    def reset(self):
        self._offset = int(self._read())

    def calibrate(self):
        self.reset()

    def wait_until_angle_changed_by(self, delta, direction_sensitive=False):
        start = self.angle
        while True:
            d = self.angle - start
            if (d >= delta if direction_sensitive and delta > 0 else
                    d <= delta if direction_sensitive else abs(d) >= abs(delta)):
                return
            time.sleep(0.01)


class InfraredSensor(Sensor):
    _type = 'ir'
    _name = 'podczerwieni (InfraredSensor)'
    MODES = ('IR-PROX', 'IR-SEEK', 'IR-REMOTE', 'IR-REM-A', 'IR-CAL')

    @property
    def proximity(self):
        return int(self._read())

    def distance(self, channel=1):
        return None  # tryb beacon - brak pilota w symulatorze

    def heading(self, channel=1):
        return None

    def heading_and_distance(self, channel=1):
        return None, None

    def top_left(self, channel=1):
        return False

    def process(self):
        pass
