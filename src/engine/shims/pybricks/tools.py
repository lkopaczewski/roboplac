# pybricks.tools - wait, StopWatch, DataLog
import time


def wait(time_ms):
    time.sleep(time_ms / 1000.0)


class StopWatch(object):
    def __init__(self):
        self._start = time.time()
        self._paused_at = None
        self._paused_total = 0.0

    def time(self):
        now = self._paused_at if self._paused_at is not None else time.time()
        return int((now - self._start - self._paused_total) * 1000)

    def pause(self):
        if self._paused_at is None:
            self._paused_at = time.time()

    def resume(self):
        if self._paused_at is not None:
            self._paused_total += time.time() - self._paused_at
            self._paused_at = None

    def reset(self):
        self._start = time.time()
        self._paused_total = 0.0
        if self._paused_at is not None:
            self._paused_at = self._start


class DataLog(object):
    """Na kostce zapisuje CSV. W symulatorze trzyma wiersze w pamieci
    (print(data) wypisze je do konsoli); dane przebiegu sa tez w eksporcie CSV."""

    def __init__(self, *headers, name='log', timestamp=True, extension='csv', append=False):
        self.headers = headers
        self.rows = []

    def log(self, *values):
        self.rows.append(values)

    def __repr__(self):
        lines = [', '.join(str(h) for h in self.headers)] if self.headers else []
        lines += [', '.join(str(v) for v in r) for r in self.rows]
        return '\n'.join(lines)

