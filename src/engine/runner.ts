// Uruchamia program uzytkownika w Pyodide i laczy go z symulacja.
//
// Czas symulacji plynie tylko w sleep() programu (i przy "aktywnym czekaniu"
// - wielokrotnym odczycie enkodera/czujnika bez sleep). Po kazdym kroku
// runner czeka tyle czasu rzeczywistego, ile trzeba (podzielone przez mnoznik
// predkosci), wiec symulacja idzie w tempie programu, jak na kostce EV3.
//
// Program moze miec kilka plikow (moduly) - leza w /ev3sim/user i sa
// importowalne zwyklym `import robot`. Debugger dziala przez sys.settrace:
// zna biezaca linie, zatrzymuje sie na punktach zatrzymania i krokach.

import type { PyodideInterface } from 'pyodide';
import { Simulation } from './physics';
import type { SimSnapshot, SensorType } from './types';
import { SENSOR_SPECS } from './types';

export type Control = 'run' | 'pause' | 'stop';

export interface UserFile { name: string; code: string }

/** 0 - brak, 1 - nastepna linia (wejdz), 2 - przeskocz (bez wchodzenia do funkcji) */
export type StepMode = 0 | 1 | 2;

export interface DebugInfo {
  file: string;
  line: number;
  vars: [string, string][];
}

export interface RunHooks {
  now(): number;                       // czas rzeczywisty [ms]
  wait(ms: number): void;              // blokujace czekanie (przerywane przez pauze/stop)
  control(): Control;
  waitWhilePaused(): void;
  speed(): number;                     // mnoznik; 0 = najszybciej jak sie da
  watchExpressions(): string[];
  onFrame(f: FrameData): void;
  onWatch(values: string[]): void;
  // debugger (opcjonalnie)
  debug?: {
    breakpoints(): Set<string>;        // "plik.py:linia"
    stepMode(): StepMode;
    /** Zatrzymanie na linii: ustawia pauze, informuje UI, czeka na wznowienie/krok/stop. */
    pauseAt(info: DebugInfo): void;
  };
}

export interface FrameData {
  snap: SimSnapshot;
  trail: number[];   // [x0, y0, x1, y1, ...] nowe punkty sladu od ostatniej klatki
  line?: { file: string; line: number };
}

/** Dane przebiegu probkowane co LOG_DT sekund czasu symulacji (do CSV). */
export interface RunLog {
  columns: string[];
  rows: number[][];
}

export interface RunResult {
  status: 'finished' | 'stopped' | 'error';
  error?: string;
  errorLine?: number;
  errorFile?: string;
  motorsStillRunning: boolean;
  snap: SimSnapshot;
  log?: RunLog;
}

export type ApiVersion = 'auto' | 'v1' | 'v2' | 'pybricks';

export const API_LABELS: Record<Exclude<ApiVersion, 'auto'>, string> = {
  v1: 'ev3dev v1 (jessie)',
  v2: 'ev3dev2 (stretch)',
  pybricks: 'EV3 MicroPython (Pybricks)',
};

/** Ktore API uzywa program - po importach (dla trybu Auto i podpowiedzi). */
export function detectApi(files: UserFile[]): Exclude<ApiVersion, 'auto'> | null {
  const code = files.map(f => f.code).join('\n');
  if (/^\s*(from|import)\s+pybricks\b/m.test(code)) return 'pybricks';
  if (/^\s*(from|import)\s+ev3dev2\b/m.test(code)) return 'v2';
  if (/^\s*(from|import)\s+ev3dev\b/m.test(code)) return 'v1';
  return null;
}

export const LOG_DT = 0.05;
export const USER_DIR = '/ev3sim/user/';

const PRELUDE = `
import sys, os, time, builtins, traceback, types
if '/ev3sim' not in sys.path:
    sys.path.insert(0, '/ev3sim')
_UD = '${USER_DIR}'
if _UD.rstrip('/') not in sys.path:
    sys.path.insert(0, _UD.rstrip('/'))

import ev3sim_bridge as _b

# ------------------------------------------------------------ wersja API na "kostce"
_API_PKGS = {'v1': 'ev3dev', 'v2': 'ev3dev2', 'pybricks': 'pybricks'}
_API_NAMES = {'v1': 'ev3dev v1 (jessie, python-ev3dev)', 'v2': 'ev3dev2 (stretch, python-ev3dev2)',
              'pybricks': 'EV3 MicroPython (Pybricks)'}

class _ApiGate:
    api = 'auto'
    def find_spec(self, name, path=None, target=None):
        if self.api == 'auto':
            return None
        top = name.split('.')[0]
        for k, pkg in _API_PKGS.items():
            if top == pkg and k != self.api:
                raise ModuleNotFoundError(
                    "Biblioteki '%s' nie ma na kostce z: %s. Ten import pasuje do: %s - zmien wersje "
                    "w pasku nad edytorem (albo wybierz Auto)." % (pkg, _API_NAMES[self.api], _API_NAMES[k]), name=name)
        return None

_api_gate = _ApiGate()
sys.meta_path.insert(0, _api_gate)

_b_state = {'globals': {}, 't0': 1_700_000_000.0, 'over_depth': 0}

def _ev3sim_eval_watch(exprs, g=None, l=None):
    if g is None:
        g = _b_state['globals']
    out = []
    for e in exprs:
        try:
            out.append(repr(eval(e, g, l)))
        except Exception as ex:
            out.append('! ' + type(ex).__name__ + ': ' + str(ex))
    _b.watch_results(out)

def _ev3sim_sleep(dt):
    exprs = _b.sleep(float(dt))
    if _b.stopping():
        raise KeyboardInterrupt('Stop')
    if exprs is not None:
        _ev3sim_eval_watch(exprs)

time.sleep = _ev3sim_sleep
time.time = lambda: _b_state['t0'] + _b.sim_time()
time.monotonic = lambda: _b.sim_time()
time.perf_counter = lambda: _b.sim_time()
os.system = lambda cmd: 0

# ------------------------------------------------------------ debugger

_SKIP_TYPES = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type, types.MethodType)

def _short(v):
    try:
        r = repr(v)
    except Exception as ex:
        r = '<' + type(ex).__name__ + '>'
    return r if len(r) <= 120 else r[:117] + '...'

def _dbg_vars(frame):
    out = []
    items = frame.f_locals.items() if frame.f_code.co_name != '<module>' else frame.f_globals.items()
    for k, v in list(items):
        if k.startswith('__') or k.startswith('_ev3sim') or isinstance(v, _SKIP_TYPES):
            continue
        out.append((k, _short(v)))
        d = getattr(v, '__dict__', None)
        if isinstance(d, dict) and not isinstance(v, type):
            for ak, av in list(d.items())[:30]:
                if not ak.startswith('__') and not isinstance(av, _SKIP_TYPES):
                    out.append((k + '.' + ak, _short(av)))
        if len(out) > 150:
            break
    return out

def _depth(frame):
    d = 0
    while frame is not None:
        d += 1
        frame = frame.f_back
    return d

def _dbg_pause(frame, fname):
    _b_state['over_depth'] = _depth(frame)
    exprs = _b.watch_list()
    if exprs:
        _ev3sim_eval_watch(list(exprs), frame.f_globals, frame.f_locals)
    _b.dbg_pause(fname, frame.f_lineno, _dbg_vars(frame))
    if _b.stopping():
        raise KeyboardInterrupt('Stop')

def _ev3sim_trace(frame, event, arg):
    fn = frame.f_code.co_filename
    if not fn.startswith(_UD):
        return None
    if event == 'line':
        name = fn[len(_UD):]
        r = _b.dbg_line(name, frame.f_lineno)
        if r == 2:
            r = 1 if _depth(frame) <= _b_state['over_depth'] else 0
        if r == 1:
            _dbg_pause(frame, name)
    return _ev3sim_trace

# ------------------------------------------------------------ uruchomienie

def _ev3sim_run(main, user_modules, debug, api):
    _api_gate.api = api
    for m in list(sys.modules):
        top = m.split('.')[0]
        if top in ('ev3dev', 'ev3dev2', 'pybricks') or m in user_modules:
            del sys.modules[m]
    path = _UD + main
    g = {'__name__': '__main__', '__file__': path, '__builtins__': builtins}
    _b_state['globals'] = g
    try:
        with open(path) as f:
            code = f.read()
        compiled = compile(code, path, 'exec')
        if debug:
            sys.settrace(_ev3sim_trace)
        try:
            exec(compiled, g)
        finally:
            sys.settrace(None)
        return None
    except KeyboardInterrupt:
        return 'KeyboardInterrupt'
    except SystemExit:
        return None
    except BaseException as ex:
        fname, line = '', 0
        for fr in traceback.extract_tb(ex.__traceback__):
            if fr.filename.startswith(_UD):
                fname, line = fr.filename[len(_UD):], fr.lineno
        if isinstance(ex, SyntaxError) and (ex.filename or '').startswith(_UD):
            fname, line = ex.filename[len(_UD):], ex.lineno or 0
        lines = traceback.format_exception(type(ex), ex, ex.__traceback__)
        # pomijamy ramki z wnetrza symulatora, skracamy sciezki
        lines = [l.replace(_UD, '') for l in lines if '_ev3sim_run' not in l]
        return 'ERROR\\n' + fname + '\\n' + str(line) + '\\n' + ''.join(lines)
`;

export class Runner {
  private sim!: Simulation;
  private hooks!: RunHooks;
  private anchorReal = 0;
  private anchorSim = 0;
  private lastSpeed = -1;
  private lastFrame = -1e9;
  private lastWatch = -1e9;
  private trail: number[] = [];
  private lastTrailT = -1;
  private accessCount = 0;
  private initialized = false;
  private curLine: { file: string; line: number } | undefined;
  private log: RunLog = { columns: [], rows: [] };
  private lastLogT = -1;
  private nextLogT = 0;
  private logPorts: { left: string; right: string; sensors: string[] } = { left: '', right: '', sensors: [] };

  /** shims: sciezka wzgledna (np. "ev3dev2/motor.py") -> zrodlo modulu zastepczego */
  constructor(private py: PyodideInterface, private shims: Record<string, string>) {}

  private init() {
    if (this.initialized) return;
    const self = this;
    const bridge = {
      sleep: (dt: number) => self.sleep(dt),
      sim_time: () => self.sim.t,
      stopping: () => self.hooks.control() === 'stop',
      watch_results: (vals: any) => {
        const arr: string[] = vals.toJs ? vals.toJs() : vals;
        if (vals.destroy) vals.destroy();
        self.hooks.onWatch(arr);
      },
      watch_list: () => self.hooks.watchExpressions(),
      dbg_line: (file: string, line: number) => self.dbgLine(file, line),
      dbg_pause: (file: string, line: number, vars: any) => {
        const v: [string, string][] = vars.toJs ? vars.toJs() : vars;
        if (vars.destroy) vars.destroy();
        self.curLine = { file, line };
        self.emitFrame(true);
        self.hooks.debug?.pauseAt({ file, line, vars: v });
        self.resetAnchor();
      },
      count_per_rot: () => self.sim.robot.ticksPerRev,
      max_speed: () => Math.round(self.sim.robot.maxRpm * 6),
      motor_init: (port: string) => { self.sim.motor(port); },
      motor_position: (port: string) => { self.touch(); return self.sim.position(port); },
      motor_set_position: (port: string, v: number) => {
        self.sim.motor(port).revs = v / self.sim.robot.ticksPerRev;
      },
      motor_duty: (port: string, v: number) => { self.sim.motor(port).dutyCycleSp = v; },
      motor_duty_actual: (port: string) => {
        const m = self.sim.motor(port);
        return Math.round((m.omega / self.sim.maxOmega) * 100);
      },
      motor_speed: (port: string) => {
        self.touch();
        return Math.round((self.sim.motor(port).omega * 180) / Math.PI);
      },
      motor_state: (port: string) => (self.sim.motor(port).mode === 'stop' ? '' : 'running'),
      motor_command: (port: string, cmd: string, duty: number, speed: number, posSp: number,
                      timeSp: number, stopAction: string) => {
        const m = self.sim.motor(port);
        m.dutyCycleSp = duty ?? 0;
        m.speedSp = speed ?? 0;
        m.stopAction = stopAction ?? 'coast';
        const tpr = self.sim.robot.ticksPerRev;
        switch (cmd) {
          case 'run-direct': m.mode = 'direct'; break;
          case 'run-forever': m.mode = 'speed'; break;
          case 'run-timed': m.mode = 'timed'; m.timeLeft = (timeSp ?? 0) / 1000; break;
          case 'run-to-abs-pos': m.mode = 'toPos'; m.positionSp = posSp ?? 0; break;
          case 'run-to-rel-pos':
            m.mode = 'toPos';
            m.positionSp = Math.trunc(m.revs * tpr) + (posSp ?? 0);
            break;
          case 'stop':
            m.mode = 'stop';
            if (self.sim.robot.motorTau === 0 || m.stopAction !== 'coast') m.omega = 0;
            break;
          case 'reset': m.mode = 'stop'; m.omega = 0; m.revs = 0; break;
          default: throw new Error(`Nieznana komenda silnika: ${cmd}`);
        }
      },
      sensor_find: (port: string | undefined, type: SensorType, name: string) => {
        const sensors = self.sim.robot.sensors;
        const s = port ? sensors.find(x => x.port === port) : sensors.find(x => x.type === type);
        if (!s || s.type !== type) {
          const where = port ? `na porcie ${port}` : '';
          throw new Error(
            `Brak czujnika ${name} ${where}. Dodaj go w zakladce "Robot" ` +
            `(teraz: ${sensors.map(x => `${x.port}=${SENSOR_SPECS[x.type].label}`).join(', ') || 'brak czujnikow'}).`);
        }
        return s.port;
      },
      sensor_read: (port: string) => { self.touch(); return self.sim.readSensor(port)?.value ?? 0; },
      colliding: () => self.sim.colliding,
      sensor_color: (port: string) => { self.touch(); return self.sim.colorCode(port); },
      gyro_rate: () => -Math.round((self.sim.w * 180) / Math.PI),
    };
    this.py.registerJsModule('ev3sim_bridge', bridge);
    this.py.FS.mkdirTree(USER_DIR);
    for (const [path, src] of Object.entries(this.shims)) {
      const full = '/ev3sim/' + path;
      this.py.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
      this.py.FS.writeFile(full, src);
    }
    this.py.runPython(PRELUDE);
    this.initialized = true;
  }

  /** Wolane przez sys.settrace przy kazdej linii kodu uzytkownika. */
  private dbgLine(file: string, line: number): number {
    this.curLine = { file, line };
    const d = this.hooks.debug;
    if (!d) return 0;
    const ctl = this.hooks.control();
    if (ctl === 'stop') return 0;
    if (ctl === 'pause') return 1;
    if (d.breakpoints().has(`${file}:${line}`)) return 1;
    return d.stepMode();
  }

  /** Aktywne czekanie: petla czytajaca enkoder bez sleep() tez przesuwa czas. */
  private touch() {
    if (++this.accessCount > 200) {
      this.accessCount = 0;
      this.advance(0.002);
    }
  }

  private sleep(dt: number): string[] | undefined {
    this.accessCount = 0;
    if (!(dt > 0)) dt = 0.001;
    // dlugie sleep dzielimy, zeby widok sie odswiezal i pauza/stop dzialaly
    while (dt > 1e-9) {
      const h = Math.min(dt, 0.02);
      this.advance(h);
      dt -= h;
      if (this.hooks.control() === 'stop') break;
    }
    const exprs = this.hooks.watchExpressions();
    const now = this.hooks.now();
    if (exprs.length && now - this.lastWatch > 100) {
      this.lastWatch = now;
      return exprs;
    }
    return undefined;
  }

  private resetAnchor() {
    this.anchorReal = this.hooks.now();
    this.anchorSim = this.sim.t;
  }

  private advance(dt: number) {
    const ctl = this.hooks.control();
    if (ctl === 'stop') return;
    if (ctl === 'pause') {
      this.emitFrame(true);
      this.hooks.waitWhilePaused();
      this.resetAnchor();
      if (this.hooks.control() === 'stop') return;
    }

    this.sim.step(dt);

    if (this.sim.t - this.lastTrailT >= 0.05) {
      this.trail.push(this.sim.x, this.sim.y);
      this.lastTrailT = this.sim.t;
    }
    if (this.sim.t >= this.nextLogT - 1e-9) {
      this.record();
      while (this.nextLogT <= this.sim.t + 1e-9) this.nextLogT += LOG_DT;
    }

    const speed = this.hooks.speed();
    if (speed !== this.lastSpeed) {
      this.lastSpeed = speed;
      this.resetAnchor();
    }
    if (speed > 0) {
      const target = this.anchorReal + ((this.sim.t - this.anchorSim) * 1000) / speed;
      const delay = target - this.hooks.now();
      if (delay > 0) this.hooks.wait(delay);
      else if (delay < -250) this.resetAnchor(); // komputer nie nadaza - nie nadrabiamy
    }
    this.emitFrame(false);
  }

  private startLog() {
    const r = this.sim.robot;
    this.logPorts = { left: r.leftPort, right: r.rightPort, sensors: r.sensors.map(s => s.port) };
    const unit = (t: string) => (t === 'us' ? 'cm' : t === 'gyro' ? 'deg' : t === 'ir' ? 'proximity' : t === 'color' ? 'pct' : '');
    this.log = {
      columns: [
        't_s', 'x_cm', 'y_cm', 'phi_rad', 'v_cm_s', 'omega_rad_s',
        `moc_L_${r.leftPort}_pct`, `moc_P_${r.rightPort}_pct`,
        `enc_L_${r.leftPort}`, `enc_P_${r.rightPort}`,
        ...r.sensors.map(s => `${s.port}_${s.type}_${unit(s.type)}`),
        'kolizja',
      ],
      rows: [],
    };
    this.lastLogT = -1;
    this.record();
    this.nextLogT = LOG_DT;
  }

  private record() {
    const s = this.sim;
    this.lastLogT = s.t;
    const L = s.motor(this.logPorts.left), P = s.motor(this.logPorts.right);
    const pct = (w: number) => (w / s.maxOmega) * 100;
    const snapV = ((L.omega + P.omega) * s.robot.wheelRadius) / 2;
    const snapW = ((P.omega - L.omega) * s.robot.wheelRadius) / s.robot.wheelBase;
    this.log.rows.push([
      s.t, s.x, s.y, s.theta, s.colliding ? 0 : snapV, s.colliding ? 0 : snapW,
      pct(L.omega), pct(P.omega), s.position(this.logPorts.left), s.position(this.logPorts.right),
      ...this.logPorts.sensors.map(p => s.readSensor(p)?.value ?? 0),
      s.colliding ? 1 : 0,
    ]);
  }

  private emitFrame(force: boolean) {
    const now = this.hooks.now();
    if (!force && now - this.lastFrame < 16) return;
    this.lastFrame = now;
    this.hooks.onFrame({ snap: this.sim.snapshot(), trail: this.trail, line: this.curLine });
    this.trail = [];
  }

  run(files: UserFile[], main: string, sim: Simulation, hooks: RunHooks, api: ApiVersion = 'auto'): RunResult {
    this.sim = sim;
    this.hooks = hooks;
    this.lastSpeed = -1;
    this.lastFrame = -1e9;
    this.lastWatch = -1e9;
    this.trail = [sim.x, sim.y];
    this.lastTrailT = 0;
    this.accessCount = 0;
    this.curLine = undefined;
    this.init();
    this.startLog();
    this.resetAnchor();

    // pliki uzytkownika: czyscimy stare i zapisujemy aktualne
    for (const f of this.py.FS.readdir(USER_DIR) as string[]) {
      if (f !== '.' && f !== '..') this.py.FS.unlink(USER_DIR + f);
    }
    for (const f of files) this.py.FS.writeFile(USER_DIR + f.name, f.code);
    const modules = files.map(f => f.name.replace(/\.py$/, ''));

    const runFn = this.py.globals.get('_ev3sim_run');
    const pyModules = this.py.toPy(modules);
    let ret: string | undefined;
    try {
      ret = runFn(main, pyModules, !!hooks.debug, api);
    } finally {
      runFn.destroy();
      pyModules.destroy();
    }
    this.curLine = undefined;
    if (this.sim.t - this.lastLogT > 1e-9) this.record();
    this.emitFrame(true);

    // koncowe wartosci podgladanych zmiennych (przy "max" przebieg trwa ulamek sekundy)
    const exprs = hooks.watchExpressions();
    if (exprs.length) {
      const evalWatch = this.py.globals.get('_ev3sim_eval_watch');
      try { evalWatch(exprs); } catch { /* ignorujemy */ } finally { evalWatch.destroy(); }
    }

    const snap = sim.snapshot();
    const log = this.log;
    const motorsStillRunning = [sim.motor(sim.robot.leftPort), sim.motor(sim.robot.rightPort)]
      .some(m => m.mode !== 'stop' && Math.abs(m.omega) > 1e-6);

    if (ret === 'KeyboardInterrupt' || hooks.control() === 'stop') {
      return { status: 'stopped', motorsStillRunning, snap, log };
    }
    if (ret && ret.startsWith('ERROR\n')) {
      const [, file, line, ...rest] = ret.split('\n');
      return {
        status: 'error', error: rest.join('\n'), errorFile: file || undefined,
        errorLine: Number(line) || undefined, motorsStillRunning, snap, log,
      };
    }
    return { status: 'finished', motorsStillRunning, snap, log };
  }
}
