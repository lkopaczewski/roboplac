# ev3dev2.led - atrapa diod
class Leds(object):
    def set_color(self, group, color, pct=1):
        pass

    def set(self, group, **kwargs):
        pass

    def all_off(self):
        pass

    def reset(self):
        pass

    def animate_stop(self):
        pass

    def __getattr__(self, name):
        return lambda *a, **k: None
