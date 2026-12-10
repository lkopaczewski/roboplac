# ev3dev2.sensor - porty i klasa bazowa czujnika
import ev3sim_bridge as _b

INPUT_1, INPUT_2, INPUT_3, INPUT_4 = 'in1', 'in2', 'in3', 'in4'


def _port(address):
    if address is None:
        return None
    a = str(address).split(':')[-1]
    return a if a.startswith('in') else 'in' + a


class Sensor(object):
    SYSTEM_CLASS_NAME = 'lego-sensor'
    _type = None
    _name = 'czujnik'
    MODES = ('',)

    def __init__(self, address=None, name_pattern=None, name_exact=False, **kwargs):
        self.address = _b.sensor_find(_port(address), self._type, self._name)
        self.mode = self.MODES[0]

    def _read(self):
        return _b.sensor_read(self.address)

    def value(self, n=0):
        return self._read()

    def __str__(self):
        return '{}({})'.format(type(self).__name__, self.address)

    __repr__ = __str__
