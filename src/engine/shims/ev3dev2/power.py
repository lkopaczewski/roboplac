# ev3dev2.power - zasilanie (stale wartosci)
class PowerSupply(object):
    def __init__(self, address=None, name_pattern=None, name_exact=False, **kwargs):
        pass

    measured_current = 200000
    measured_voltage = 8000000
    measured_amps = 0.2
    measured_volts = 8.0
    max_voltage = 9000000
    min_voltage = 6000000
    technology = 'li-ion'
    type = 'Battery'
