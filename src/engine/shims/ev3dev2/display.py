# ev3dev2.display - atrapa ekranu kostki
class Display(object):
    def __init__(self, desc='Display'):
        pass

    def clear(self):
        pass

    def update(self):
        pass

    def text_pixels(self, text, *args, **kwargs):
        print('[ekran] {}'.format(text))

    def text_grid(self, text, *args, **kwargs):
        print('[ekran] {}'.format(text))

    def __getattr__(self, name):
        return lambda *a, **k: None
