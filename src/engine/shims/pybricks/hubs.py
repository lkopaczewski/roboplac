# pybricks.hubs - kostka EV3 (glosnik, ekran, swiatlo, przyciski - atrapy)


class _Speaker(object):
    def beep(self, frequency=500, duration=100):
        print('[dzwiek] beep')

    def play_notes(self, notes, tempo=120):
        print('[dzwiek] nuty')

    def play_file(self, file):
        print('[dzwiek] {}'.format(file))

    def say(self, text):
        print('[dzwiek] mowi: {}'.format(text))

    def set_speech_options(self, *a, **k):
        pass

    def set_volume(self, volume, which='_all_'):
        pass


class _Screen(object):
    width = 178
    height = 128

    def clear(self):
        pass

    def print(self, *args, sep=' ', end='\n'):
        print('[ekran] ' + sep.join(str(a) for a in args))

    def draw_text(self, x, y, text, text_color=None, background_color=None):
        print('[ekran] {}'.format(text))

    def __getattr__(self, name):
        return lambda *a, **k: None


class _Light(object):
    def on(self, color):
        pass

    def off(self):
        pass


class _Buttons(object):
    def pressed(self):
        return []


class _Battery(object):
    def voltage(self):
        return 8000

    def current(self):
        return 200


class EV3Brick(object):
    def __init__(self):
        self.speaker = _Speaker()
        self.screen = _Screen()
        self.light = _Light()
        self.buttons = _Buttons()
        self.battery = _Battery()
