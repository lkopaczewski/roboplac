# Zastepczy pakiet ev3dev2 (python-ev3dev2, ev3dev "stretch") dla symulatora.


class DeviceNotFound(Exception):
    pass


class DeviceNotDefined(Exception):
    pass


class ThreadNotRunning(Exception):
    pass


def get_current_platform():
    return 'ev3'


def is_micropython():
    return False
