# pybricks.parameters - porty, kierunki, kolory, przyciski


class _Enum(object):
    def __init__(self, name, value):
        self.name = name
        self.value = value

    def __repr__(self):
        return self.name

    __str__ = __repr__

    def __eq__(self, other):
        return isinstance(other, _Enum) and other.name == self.name

    def __hash__(self):
        return hash(self.name)


class Port(object):
    A = _Enum('Port.A', 'outA')
    B = _Enum('Port.B', 'outB')
    C = _Enum('Port.C', 'outC')
    D = _Enum('Port.D', 'outD')
    S1 = _Enum('Port.S1', 'in1')
    S2 = _Enum('Port.S2', 'in2')
    S3 = _Enum('Port.S3', 'in3')
    S4 = _Enum('Port.S4', 'in4')


class Direction(object):
    CLOCKWISE = _Enum('Direction.CLOCKWISE', 1)
    COUNTERCLOCKWISE = _Enum('Direction.COUNTERCLOCKWISE', -1)


class Stop(object):
    COAST = _Enum('Stop.COAST', 'coast')
    BRAKE = _Enum('Stop.BRAKE', 'brake')
    HOLD = _Enum('Stop.HOLD', 'hold')


class Color(object):
    BLACK = _Enum('Color.BLACK', 1)
    BLUE = _Enum('Color.BLUE', 2)
    GREEN = _Enum('Color.GREEN', 3)
    YELLOW = _Enum('Color.YELLOW', 4)
    RED = _Enum('Color.RED', 5)
    WHITE = _Enum('Color.WHITE', 6)
    BROWN = _Enum('Color.BROWN', 7)
    ORANGE = _Enum('Color.ORANGE', 8)
    PURPLE = _Enum('Color.PURPLE', 9)


class Button(object):
    LEFT = _Enum('Button.LEFT', 'left')
    RIGHT = _Enum('Button.RIGHT', 'right')
    UP = _Enum('Button.UP', 'up')
    DOWN = _Enum('Button.DOWN', 'down')
    CENTER = _Enum('Button.CENTER', 'enter')
    BEACON = _Enum('Button.BEACON', 'beacon')
    LEFT_UP = _Enum('Button.LEFT_UP', 'left_up')
    LEFT_DOWN = _Enum('Button.LEFT_DOWN', 'left_down')
    RIGHT_UP = _Enum('Button.RIGHT_UP', 'right_up')
    RIGHT_DOWN = _Enum('Button.RIGHT_DOWN', 'right_down')


def _port(p, prefix):
    if isinstance(p, _Enum):
        v = p.value
    else:
        v = str(p)
    if not str(v).startswith(prefix):
        raise ValueError('Zly port {} - uzyj Port.{}'.format(p, 'A..D' if prefix == 'out' else 'S1..S4'))
    return v
