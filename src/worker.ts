/// <reference lib="webworker" />
// Web Worker: Pyodide + fizyka. Program uzytkownika dziala tu synchronicznie,
// wiec sterowanie (pauza, stop, predkosc, podglad zmiennych) idzie przez
// SharedArrayBuffer, a nie przez wiadomosci.

import type { PyodideInterface } from 'pyodide';
import { Simulation } from './engine/physics';
import { Runner, type Control, type FrameData } from './engine/runner';
import type { RobotConfig, World } from './engine/types';
// moduly zastepcze ev3dev / ev3dev2 / pybricks (pliki .py jako tekst)
const SHIMS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('./engine/shims/**/*.py', { query: '?raw', import: 'default', eager: true }))
    .map(([path, src]) => [path.replace('./engine/shims/', ''), src as string]),
);
import { CTRL, decodeWatch, type ToWorker, type FromWorker } from './protocol';

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);

let py: PyodideInterface | null = null;
let runner: Runner | null = null;
let ctrl: Int32Array;          // [CTRL.STATE], [CTRL.NOTIFY], [CTRL.WATCH_VER], [CTRL.WATCH_LEN]
let speedArr: Float64Array;
let watchBuf: Uint8Array;
let bpBuf: Uint8Array;
let interrupt: Uint8Array | null = null;
let hasShared = false;
let fallbackSpeed = 1;

let stdoutBuf: string[] = [];
function flushStdout() {
  if (stdoutBuf.length) {
    post({ type: 'stdout', text: stdoutBuf.join('\n') + '\n' });
    stdoutBuf = [];
  }
}

let watchVer = -1;
let watchCache: string[] = [];
let bpVer = -1;
let bpCache = new Set<string>();

async function init(msg: Extract<ToWorker, { type: 'init' }>) {
  try {
    post({ type: 'status', text: 'Ladowanie Pythona…' });
    const mod = await import(/* @vite-ignore */ msg.pyodideUrl + 'pyodide.mjs');
    py = await mod.loadPyodide({ indexURL: msg.pyodideUrl }) as PyodideInterface;
    py.setStdout({ batched: s => { stdoutBuf.push(s); if (stdoutBuf.length > 50) flushStdout(); } });
    py.setStderr({ batched: s => { stdoutBuf.push(s); flushStdout(); } });
    if (msg.shared) {
      hasShared = true;
      ctrl = new Int32Array(msg.shared.ctrl);
      speedArr = new Float64Array(msg.shared.speed);
      watchBuf = new Uint8Array(msg.shared.watch);
      bpBuf = new Uint8Array(msg.shared.breakpoints);
      interrupt = new Uint8Array(msg.shared.interrupt);
      py.setInterruptBuffer(interrupt);
    }
    runner = new Runner(py, SHIMS);
    // rozgrzewka: import modulu ev3dev, zeby pierwszy start byl szybki
    post({ type: 'ready', version: py.version });
  } catch (e) {
    post({ type: 'fatal', text: String(e) });
  }
}

function control(): Control {
  if (!hasShared) return 'run';
  const s = Atomics.load(ctrl, CTRL.STATE);
  return s === 1 ? 'pause' : s === 2 ? 'stop' : 'run';
}

function wait(ms: number) {
  if (hasShared) {
    const v = Atomics.load(ctrl, CTRL.NOTIFY);
    Atomics.wait(ctrl, CTRL.NOTIFY, v, ms);
  } else {
    const end = performance.now() + ms;
    while (performance.now() < end) { /* aktywne czekanie (brak SharedArrayBuffer) */ }
  }
}

function run(msg: Extract<ToWorker, { type: 'run' }>) {
  if (!py || !runner) return;
  if (interrupt) interrupt[0] = 0;
  fallbackSpeed = msg.speed;
  const sim = new Simulation(msg.world as World, msg.robot as RobotConfig);
  watchVer = -1;
  bpVer = -1;
  // najpierw licznik powiadomien, potem warunek - bez gubienia wybudzenia
  const paused = () => {
    if (!hasShared) return;
    for (;;) {
      const v = Atomics.load(ctrl, CTRL.NOTIFY);
      if (control() !== 'pause') return;
      Atomics.wait(ctrl, CTRL.NOTIFY, v, 1000);
    }
  };
  const res = runner.run(msg.files, msg.main, sim, {
    now: () => performance.now(),
    wait,
    control,
    waitWhilePaused: paused,
    speed: () => (hasShared ? speedArr[0] : fallbackSpeed),
    watchExpressions: () => {
      if (!hasShared) return msg.watch;
      const ver = Atomics.load(ctrl, CTRL.WATCH_VER);
      if (ver !== watchVer) {
        watchVer = ver;
        watchCache = decodeWatch(watchBuf, Atomics.load(ctrl, CTRL.WATCH_LEN));
      }
      return watchCache;
    },
    onFrame: (f: FrameData) => {
      flushStdout();
      post({ type: 'frame', snap: f.snap, trail: f.trail, line: f.line });
    },
    onWatch: values => post({ type: 'watch', values }),
    // debugger tylko z SharedArrayBuffer (zatrzymanie wymaga blokujacego czekania)
    debug: hasShared ? {
      breakpoints: () => {
        const ver = Atomics.load(ctrl, CTRL.BP_VER);
        if (ver !== bpVer) {
          bpVer = ver;
          bpCache = new Set(decodeWatch(bpBuf, Atomics.load(ctrl, CTRL.BP_LEN)));
        }
        return bpCache;
      },
      stepMode: () => Atomics.load(ctrl, CTRL.STEP) as 0 | 1 | 2,
      pauseAt: info => {
        Atomics.store(ctrl, CTRL.STEP, 0);
        Atomics.store(ctrl, CTRL.STATE, 1);
        flushStdout();
        post({ type: 'debug', info });
        paused();
      },
    } : undefined,
  }, msg.api);
  flushStdout();
  post({ type: 'done', result: res });
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type === 'init') init(msg);
  else if (msg.type === 'run') run(msg);
};
