// Test silnika: prawdziwy Pyodide + niezmienione programy z EV3.
import { loadPyodide } from 'pyodide';
import { readFileSync } from 'node:fs';
import { Simulation } from '../src/engine/physics';
import { Runner, type RunHooks, type DebugInfo } from '../src/engine/runner';
import { TEMPLATES, defaultRobot, templateTrack, templateArena } from '../src/engine/world';
import { EXAMPLES } from '../src/examples/catalog';
import type { RobotConfig } from '../src/engine/types';

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
// moduly zastepcze jak w workerze (import.meta.glob)
const SHIM_DIR = 'src/engine/shims';
const shims: Record<string, string> = {};
(function walk(dir: string) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith('.py')) shims[relative(SHIM_DIR, p)] = readFileSync(p, 'utf8');
  }
})(SHIM_DIR);
let failed = 0;
function check(name: string, ok: boolean, info = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${info}`);
  if (!ok) failed++;
}

const py = await loadPyodide();
let out = '';
py.setStdout({ batched: s => { out += s + '\n'; } });
py.setStderr({ batched: s => { out += s + '\n'; } });
const runner = new Runner(py, shims);
// Twoje rozwiazania zad2/zad3 nie sa czescia web/ - test uzywa ich z katalogu
// nadrzednego (pysimiam/), jesli tam sa; inaczej te testy sa pomijane.
const USER = (f: string) => (existsSync(`../${f}`) ? readFileSync(`../${f}`, 'utf8') : null);
const ZAD2 = USER('zad2.py');
const ZAD3 = USER('zad3.py');
const skip = (what: string) => console.log(`--   pominieto: ${what} (brak pliku w ../)`);
const one = (code: string) => [{ name: 'main.py', code }];

function hooks(sim: Simulation, stopAt = Infinity, watch: string[] = [], onWatch = (_: string[]) => {}): RunHooks {
  return {
    now: () => performance.now(),
    wait: () => {},
    control: () => (sim.t >= stopAt ? 'stop' : 'run'),
    waitWhilePaused: () => {},
    speed: () => 0,
    watchExpressions: () => watch,
    onFrame: () => {},
    onWatch,
  };
}

// ---- zad2: jazda po punktach
if (!ZAD2) skip('zad2.py');
else {
  out = '';
  const sim = new Simulation(templateTrack(), defaultRobot());
  let lastWatch: string[] = [];
  const t0 = performance.now();
  const res = runner.run(one(ZAD2), 'main.py', sim,
    hooks(sim, Infinity, ['round(robot.x, 1)', 'round(robot.phi, 3)'], v => { lastWatch = v; }));
  const s = res.snap;
  console.log(out.trim());
  console.log(`zad2: t=${s.t.toFixed(2)}s, (${s.x.toFixed(2)}, ${s.y.toFixed(2)}), theta=${s.theta.toFixed(3)}, droga=${s.pathLength.toFixed(1)} cm, liczone ${(performance.now() - t0).toFixed(0)} ms`);
  check('zad2 konczy sie bez bledu', res.status === 'finished', res.error ?? '');
  check('zad2 dojezdza do mety (125, 200) +- 5 cm', Math.hypot(s.x - 125, s.y - 200) < 5);
  check('zad2 orientacja na mecie ~ pi/2', Math.abs(s.theta - Math.PI / 2) < 0.1);
  check('zad2 silniki zatrzymane', !res.motorsStillRunning);
  check('zad2 bez kolizji', s.collisions === 0);
  check('zad2 print() dziala', out.includes('X:') && out.includes('Phi:'));
  check('watch: zmienne programu sa czytane', lastWatch.length === 2 && !lastWatch[0].startsWith('!'), JSON.stringify(lastWatch));
}

// ---- zad3: omijanie przeszkod, zatrzymane po 120 s
if (!ZAD3) skip('zad3.py');
else {
  out = '';
  const sim = new Simulation(templateArena(), defaultRobot());
  const res = runner.run(one(ZAD3), 'main.py', sim, hooks(sim, 120));
  const s = res.snap;
  console.log(`zad3: t=${s.t.toFixed(1)}s, droga=${s.pathLength.toFixed(0)} cm, kolizje=${s.collisions}, status=${res.status}`);
  check('zad3 zatrzymany przyciskiem Stop', res.status === 'stopped', res.error ?? '');
  check('zad3 jezdzi (droga > 300 cm)', s.pathLength > 300);
  check('zad3 czujniki IR/US czytane', s.sensors.length === 3);
  check('zad3 finally: robot.stop() po Stop', !res.motorsStillRunning);
  console.log(`  kolizje: ${s.collisions}`);
}

// ---- bledy: brak czujnika i blad w kodzie -> numer linii
{
  const robot = defaultRobot();
  robot.sensors = [];
  const sim = new Simulation(templateTrack(), robot);
  const res = runner.run(one("from ev3dev.ev3 import *\nx = 1\ns = UltrasonicSensor('in2')\n"), 'main.py', sim, hooks(sim));
  check('brak czujnika -> czytelny blad w linii 3', res.status === 'error' && res.errorLine === 3 && /Brak czujnika/.test(res.error ?? ''), `linia=${res.errorLine} ${res.status} ${(res.error ?? '').split('\n').slice(-3).join(' / ')}`);
  const sim2 = new Simulation(templateTrack(), defaultRobot());
  const res2 = runner.run(one("a = 1\nb = a +\n"), 'main.py', sim2, hooks(sim2));
  check('blad skladni -> linia 2', res2.status === 'error' && res2.errorLine === 2, `linia=${res2.errorLine}`);
}

// ---- inne API silnika: run_to_rel_pos + wait_while, run_timed
{
  const sim = new Simulation(templateTrack(), defaultRobot());
  const code = `
from ev3dev.ev3 import *
l = LargeMotor('outB'); r = LargeMotor('outC')
l.run_to_rel_pos(position_sp=720, speed_sp=360)
r.run_to_rel_pos(position_sp=720, speed_sp=360)
l.wait_while('running'); r.wait_while('running')
print('pos', l.position, r.position)
l.run_timed(time_sp=1000, speed_sp=-180); r.run_timed(time_sp=1000, speed_sp=-180)
l.wait_while('running')
`;
  out = '';
  const res = runner.run(one(code), 'main.py', sim, hooks(sim));
  const dist = 2 * 2 * Math.PI * 2.8 - 0.5 * 2 * Math.PI * 2.8;
  check('run_to_rel_pos: dokladnie 720 stopni', out.includes('pos 720 720'), out.trim());
  check('run_timed + wait_while', res.status === 'finished' && Math.abs(res.snap.x - dist) < 0.5, `x=${res.snap.x.toFixed(2)} oczek. ${dist.toFixed(2)}`);
}

// ---- kolizja ze sciana
{
  const w = templateTrack();
  w.objects.push({ id: 'w', kind: 'rect', x: 60, y: 0, rot: 0, w: 10, h: 100 });
  const sim = new Simulation(w, defaultRobot());
  const res = runner.run(one("from ev3dev.ev3 import *\nfrom time import sleep\nm=LargeMotor('outB');n=LargeMotor('outC')\nm.run_direct(duty_cycle_sp=50);n.run_direct(duty_cycle_sp=50)\nsleep(5)\n"), 'main.py', sim, hooks(sim));
  check('kolizja: robot zatrzymuje sie na scianie', res.snap.collisions === 1 && res.snap.x < 55 - 10.5 + 1, `x=${res.snap.x.toFixed(2)}`);
}

// ---- moduly: robot.py importowany z main.py, blad w module -> plik i linia
{
  const robotPy = `import math
from ev3dev.ev3 import *
from time import sleep

class Robot:
    def __init__(self):
        self.l = LargeMotor('outB')
        self.p = LargeMotor('outC')

    def jedz(self, moc, t):
        self.l.run_direct(duty_cycle_sp=moc)
        self.p.run_direct(duty_cycle_sp=moc)
        sleep(t)
        self.l.stop(); self.p.stop()

    def zepsuj(self):
        return 1 / 0
`;
  const mainPy = `import robot
r = robot.Robot()
r.jedz(40, 2)
print('ok', round(r.l.position))
`;
  const sim = new Simulation(templateTrack(), defaultRobot());
  out = '';
  const res = runner.run([{ name: 'main.py', code: mainPy }, { name: 'robot.py', code: robotPy }], 'main.py', sim, hooks(sim));
  check('moduly: import robot z drugiego pliku', res.status === 'finished' && out.includes('ok '), out.trim() + (res.error ?? ''));
  // zmiana modulu miedzy przebiegami musi byc widoczna (brak starego cache w sys.modules)
  const sim2 = new Simulation(templateTrack(), defaultRobot());
  const res2 = runner.run([{ name: 'main.py', code: 'import robot\nrobot.Robot().zepsuj()\n' }, { name: 'robot.py', code: robotPy }], 'main.py', sim2, hooks(sim2));
  check('moduly: blad w robot.py -> plik i linia', res2.status === 'error' && res2.errorFile === 'robot.py' && res2.errorLine === 17,
    `${res2.errorFile}:${res2.errorLine}`);
  check('moduly: traceback bez sciezek wewnetrznych', !(res2.error ?? '').includes('/ev3sim/user'));
}

// ---- debugger: punkt zatrzymania, zmienne, krok
{
  const code = `a = 1
b = 2
def f(x):
    y = x * 10
    return y
c = f(a + b)
d = c + 1
`;
  const pauses: DebugInfo[] = [];
  let step: 0 | 1 | 2 = 0;
  const plan: (0 | 1 | 2)[] = [2, 2, 1, 0]; // po 1. pauzie: przeskocz, przeskocz, wejdz, wznow
  const sim = new Simulation(templateTrack(), defaultRobot());
  const h = hooks(sim);
  h.debug = {
    breakpoints: () => new Set(['main.py:2']),
    stepMode: () => step,
    pauseAt: (info: DebugInfo) => { pauses.push(info); step = plan.shift() ?? 0; },
  };
  const res = runner.run(one(code), 'main.py', sim, h);
  const lines = pauses.map(p => p.line);
  check('debugger: zatrzymanie na punkcie (linia 2)', lines[0] === 2, JSON.stringify(lines));
  check('debugger: przeskocz omija wnetrze funkcji', lines[1] === 3 && lines[2] === 6, JSON.stringify(lines));
  check('debugger: wejdz wchodzi do funkcji', lines[3] === 4, JSON.stringify(lines));
  const vars = Object.fromEntries(pauses[3]?.vars ?? []);
  check('debugger: zmienne lokalne w funkcji', vars.x === '3', JSON.stringify(pauses[3]?.vars));
  check('debugger: program konczy sie po wznowieniu', res.status === 'finished');
}

// ---- dane przebiegu do CSV
{
  const sim = new Simulation(templateTrack(), defaultRobot());
  const res = runner.run(one(readFileSync('src/examples/kolo_osemka.py', 'utf8')), 'main.py', sim, hooks(sim));
  const log = res.log!;
  const last = log.rows[log.rows.length - 1];
  check('log: kolumny i probki co 0.05 s', log.columns[0] === 't_s' && Math.abs(log.rows.length - res.snap.t / 0.05) <= 2,
    `${log.rows.length} wierszy, ${log.columns.length} kolumn`);
  check('log: ostatnia probka = koniec przebiegu', Math.abs(last[0] - res.snap.t) < 1e-6 && Math.abs(last[1] - res.snap.x) < 1e-6);
}

// ---- przyklady ev3dev2 i Pybricks: przebieg do konca w trybie auto i w swojej wersji
for (const [id, api, expect] of [['movetank', 'v2', 'koniec'], ['drivebase', 'pybricks', 'bok 4']] as const) {
  for (const mode of ['auto', api] as const) {
    const ex = EXAMPLES.find(e => e.id === id)!;
    const sim = new Simulation(TEMPLATES.find(t => t.id === ex.world)!.make(), defaultRobot());
    out = '';
    const res = runner.run(one(readFileSync(`src/examples/${ex.file}`, 'utf8')), 'main.py', sim, hooks(sim, 120), mode);
    check(`${ex.file} (${mode}): konczy sie bez bledu`, res.status === 'finished' && out.includes(expect) && res.snap.collisions === 0,
      `${res.status} ${res.error ?? ''} ${out.trim().split('\n').pop()}`);
  }
}

// ---- ev3dev2: dokladnosc MoveTank.on_for_degrees i MoveSteering
{
  const sim = new Simulation(templateTrack(), defaultRobot());
  out = '';
  const res = runner.run(one(`from ev3dev2.motor import *
t = MoveTank(OUTPUT_B, OUTPUT_C)
t.on_for_degrees(SpeedPercent(50), SpeedPercent(25), 360)
print('enc', t.left_motor.position, t.right_motor.position)
l = LargeMotor(OUTPUT_B)
l.on_for_rotations(SpeedRPM(60), -1)
print('l', l.position)
try:
    t.on(150, 0)
except ValueError as e:
    print('ValueError ok')
s = MoveSteering(OUTPUT_B, OUTPUT_C)
print('steer', [round(x.to_native_units(l)) for x in s.get_speed_steering(-50, 40)])
`), 'main.py', sim, hooks(sim), 'v2');
  check('ev3dev2: on_for_degrees - szybszy kolo 360, wolniejszy 180', out.includes('enc 360 180'), out.trim().split('\n')[0] + (res.error ?? ''));
  check('ev3dev2: on_for_rotations z ujemnymi obrotami', out.includes('l 0'), out);
  check('ev3dev2: predkosc > 100% -> ValueError', out.includes('ValueError ok'));
  check('ev3dev2: get_speed_steering(-50) - lewy stoi', out.includes('steer [0, 408]'), out.split('\n').find(l => l.startsWith('steer')));
}

// ---- Pybricks: DriveBase straight/turn, gyro, kierunek obrotu
{
  const robot = defaultRobot();
  robot.sensors.push({ port: 'in4', type: 'gyro', x: 0, y: 0, angle: 0 });
  const sim = new Simulation(templateTrack(), robot);
  out = '';
  const res = runner.run(one(`from pybricks.ev3devices import Motor, GyroSensor
from pybricks.parameters import Port, Direction
from pybricks.robotics import DriveBase
db = DriveBase(Motor(Port.B), Motor(Port.C), wheel_diameter=56, axle_track=118)
g = GyroSensor(Port.S4)
db.straight(500)
print('dist', db.distance())
db.turn(90)
print('angle', db.angle(), 'gyro', g.angle())
g.reset_angle(0)
print('gyro0', g.angle())
`), 'main.py', sim, hooks(sim), 'pybricks');
  const s = res.snap;
  check('pybricks: straight(500) = 50 cm do przodu', Math.abs(s.x - 50) < 0.5 && out.includes('dist 50'), `x=${s.x.toFixed(2)} ${res.error ?? ''}`);
  check('pybricks: turn(90) = w prawo (zgodnie z zegarem)', Math.abs(s.theta + Math.PI / 2) < 0.03, `theta=${(s.theta * 180 / Math.PI).toFixed(1)} deg`);
  check('pybricks: angle() i zyroskop ~ 90', /angle (89|90) gyro (89|90)/.test(out), out.trim().split('\n')[1]);
  check('pybricks: reset_angle', out.includes('gyro0 0'));
}

// ---- bramka wersji: import innej biblioteki niz wybrana
{
  const sim = new Simulation(templateTrack(), defaultRobot());
  const res = runner.run(one('from ev3dev2.motor import LargeMotor\n'), 'main.py', sim, hooks(sim), 'v1');
  check('wersja v1 + import ev3dev2 -> czytelny blad', res.status === 'error' && /nie ma na kostce z: ev3dev v1/.test(res.error ?? '') && res.errorLine === 1,
    (res.error ?? '').split('\n').slice(-2).join(' '));
  const sim2 = new Simulation(templateTrack(), defaultRobot());
  const res2 = runner.run(one('import ev3dev2.motor\nfrom pybricks.tools import wait\nfrom ev3dev.ev3 import LargeMotor\nprint("ok")\n'), 'main.py', sim2, hooks(sim2), 'auto');
  check('auto: wszystkie biblioteki dostepne', res2.status === 'finished', res2.error ?? '');
  // po trybie auto (moduly w cache) wybor v1 nadal blokuje ev3dev2
  const sim3 = new Simulation(templateTrack(), defaultRobot());
  const res3 = runner.run(one('import ev3dev2.motor\n'), 'main.py', sim3, hooks(sim3), 'v1');
  check('bramka dziala mimo cache z poprzedniego przebiegu', res3.status === 'error');
}

// ---- proste przyklady z katalogu: plansza + czujniki jak w aplikacji
function runExample(id: string, stopAt = Infinity) {
  const ex = EXAMPLES.find(e => e.id === id)!;
  const world = ex.world ? TEMPLATES.find(t => t.id === ex.world)!.make() : templateTrack();
  const robot: RobotConfig = defaultRobot();
  for (const sc of ex.sensors ?? []) robot.sensors = [...robot.sensors.filter(x => x.port !== sc.port), sc];
  const sim = new Simulation(world, robot);
  out = '';
  const res = runner.run(one(readFileSync(`src/examples/${ex.file}`, 'utf8')), 'main.py', sim, hooks(sim, stopAt), ex.api);
  return { res, s: res.snap, out };
}
{
  const { res, s, out: o } = runExample('stop');
  check('przyklad stop: 20 cm przed sciana (czujnik na x+10, sciana od x=155)', res.status === 'finished' && Math.abs(155 - (s.x + 10) - 20) < 2 && s.collisions === 0,
    `x=${s.x.toFixed(1)} ${o.trim()} ${res.error ?? ''}`);
}
{
  const { res, s } = runExample('kwadrat');
  check('przyklad kwadrat: wraca na start', res.status === 'finished' && Math.hypot(s.x, s.y) < 3 && Math.abs(s.theta) < 0.05,
    `(${s.x.toFixed(1)}, ${s.y.toFixed(1)}) theta=${s.theta.toFixed(3)} ${res.error ?? ''}`);
}
{
  const { res, s, out: o } = runExample('kolo');
  check('przyklad kolo/osemka: wraca na start', res.status === 'finished' && Math.hypot(s.x, s.y) < 5,
    `(${s.x.toFixed(1)}, ${s.y.toFixed(1)}) ${o.trim().replace(/\n/g, ' | ')} ${res.error ?? ''}`);
}
{
  const { res, s } = runExample('linia');
  // odleglosc czujnika (x+9) od srodka tasmy na owalu
  const off = (x: number, y: number) => {
    if (x < 0) return Math.abs(Math.hypot(x, y - 50) - 50);
    if (x > 200) return Math.abs(Math.hypot(x - 200, y - 50) - 50);
    return Math.min(Math.abs(y), Math.abs(y - 100));
  };
  let worst = 0;
  for (const r of res.log!.rows) worst = Math.max(worst, off(r[1] + 9 * Math.cos(r[3]), r[2] + 9 * Math.sin(r[3])));
  check('przyklad linia: caly czas na linii, > 1 okrazenie', res.status === 'finished' && worst < 5 && s.pathLength > 700,
    `max odchylenie ${worst.toFixed(1)} cm, droga ${s.pathLength.toFixed(0)} cm ${res.error ?? ''}`);
}
{
  const { res, s, out: o } = runExample('odbijanie');
  check('przyklad odbijanie: uderza i sie odbija', res.status === 'finished' && s.collisions >= 2 && s.pathLength > 300,
    `kolizje ${s.collisions}, droga ${s.pathLength.toFixed(0)}, ${o.trim()} ${res.error ?? ''}`);
}
{
  const { res, s, out: o } = runExample('zyroskop');
  check('przyklad zyroskop: kwadrat sie zamyka, kat ~0', res.status === 'finished' && Math.hypot(s.x, s.y) < 10 && Math.abs(s.theta) < 0.1,
    `(${s.x.toFixed(1)}, ${s.y.toFixed(1)}) theta=${(s.theta * 180 / Math.PI).toFixed(1)}° ${o.trim().split('\n').pop()} ${res.error ?? ''}`);
}
{
  const { res, s } = runExample('sciana');
  check('przyklad sciana: objazd pokoju bez kolizji', res.status === 'finished' && s.collisions === 0 && s.pathLength > 800,
    `droga ${s.pathLength.toFixed(0)} cm, kolizje ${s.collisions} ${res.error ?? ''}`);
}
// ---- kolory tasm: czujnik koloru w trzech API
{
  const w = templateTrack();
  w.objects.push({ id: 'r', kind: 'line', x: 9, y: 0, rot: 90, w: 10, h: 6, color: 'red' });
  w.objects.push({ id: 'b', kind: 'cross', x: 40, y: 0, rot: 0, w: 24, h: 24, color: 'blue' });
  const robot = defaultRobot();
  robot.sensors.push({ port: 'in4', type: 'color', x: 9, y: 0, angle: 0 });
  const code = (api: string) => api === 'v1'
    ? "from ev3dev.ev3 import *\nc = ColorSensor('in4')\nprint('A', c.color, c.color_name, c.reflected_light_intensity)\n"
    : api === 'v2'
      ? "from ev3dev2.sensor.lego import ColorSensor\nc = ColorSensor()\nprint('A', c.color, c.color_name, c.reflected_light_intensity, c.rgb)\n"
      : "from pybricks.ev3devices import ColorSensor\nfrom pybricks.parameters import Port\nc = ColorSensor(Port.S4)\nprint('A', c.color(), c.reflection())\n";
  for (const api of ['v1', 'v2', 'pybricks']) {
    const sim = new Simulation(structuredClone(w), robot);
    out = '';
    const res = runner.run(one(code(api)), 'main.py', sim, hooks(sim), api as 'v1');
    const ok = api === 'pybricks' ? out.includes('A Color.RED 44') : out.includes('A 5 Red 44');
    check(`kolory: czerwona tasma pod czujnikiem (${api})`, res.status === 'finished' && ok, out.trim() + (res.error ?? ''));
  }
  // niebieski krzyzyk: czujnik na srodku X
  const r2 = structuredClone(robot);
  const w2 = structuredClone(w);
  w2.start = { x: 31, y: 0, theta: 0 };
  const sim = new Simulation(w2, r2);
  check('kolory: srodek niebieskiego X -> kod 2', sim.colorCode('in4') === 2, String(sim.colorCode('in4')));
}

check('katalog: kazdy przyklad ma plik', EXAMPLES.every(e => { try { readFileSync(`src/examples/${e.file}`); return true; } catch { return false; } }));
check('katalog: kazda plansza istnieje', EXAMPLES.every(e => !e.world || TEMPLATES.some(t => t.id === e.world)));

console.log(failed ? `\n${failed} test(y) nie przeszly` : '\nWszystkie testy OK');
process.exit(failed ? 1 : 0);
