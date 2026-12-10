# pybricks.media.ev3dev - pliki dzwiekow i obrazow (atrapy nazw)


class _Names(object):
    def __getattr__(self, name):
        return name


SoundFile = _Names()
ImageFile = _Names()


class Font(object):
    DEFAULT = None

    def __init__(self, *a, **k):
        pass


class Image(object):
    def __init__(self, *a, **k):
        pass

    def __getattr__(self, name):
        return lambda *a, **k: None
