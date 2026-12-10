# ev3dev2.button - przyciski kostki (w symulatorze nigdy nie wcisniete)
import time


class Button(object):
    on_up = on_down = on_left = on_right = on_enter = on_backspace = on_change = None

    def __init__(self):
        pass

    @property
    def buttons_pressed(self):
        return []

    def any(self):
        return False

    def check_buttons(self, buttons=None):
        return False

    def process(self, new_state=None):
        pass

    up = down = left = right = enter = backspace = False

    def wait_for_bump(self, buttons, timeout_ms=None):
        print('[symulator] wait_for_bump: brak przyciskow kostki - pomijam')
        return False

    wait_for_pressed = wait_for_released = wait_for_bump
