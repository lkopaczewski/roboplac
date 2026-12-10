// Watek glowny <-> worker symulacji.
import type { ApiVersion, DebugInfo, RunResult, UserFile } from '../engine/runner';
import type { RobotConfig, SimSnapshot, World } from '../engine/types';
import { CTRL, CTRL_BYTES, WATCH_BYTES, encodeWatch, type FromWorker, type SharedBuffers } from '../protocol';

export type SimPhase = 'loading' | 'ready' | 'running' | 'paused' | 'stopping' | 'error';

export interface SimEvents {
  onPhase(p: SimPhase, text?: string): void;
  onFrame(snap: SimSnapshot, trail: number[], line?: { file: string; line: number }): void;
  onDebug(info: DebugInfo): void;
  onStdout(text: string): void;
  onWatch(values: string[]): void;
  onDone(r: RunResult): void;
}

export class SimClient {
  phase: SimPhase = 'loading';
  readonly shared: boolean = typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated;
  private worker!: Worker;
  private buffers: SharedBuffers | null = null;
  private ctrl?: Int32Array;
  private speedArr?: Float64Array;
  private watchBuf?: Uint8Array;
  private bpBuf?: Uint8Array;
  private interrupt?: Uint8Array;
  private stopTimer = 0;
  private speed = 1;

  constructor(private ev: SimEvents) {
    if (this.shared) {
      this.buffers = {
        ctrl: new SharedArrayBuffer(CTRL_BYTES),
        speed: new SharedArrayBuffer(8),
        watch: new SharedArrayBuffer(WATCH_BYTES),
        breakpoints: new SharedArrayBuffer(WATCH_BYTES),
        interrupt: new SharedArrayBuffer(1),
      };
      this.ctrl = new Int32Array(this.buffers.ctrl);
      this.speedArr = new Float64Array(this.buffers.speed);
      this.watchBuf = new Uint8Array(this.buffers.watch);
      this.bpBuf = new Uint8Array(this.buffers.breakpoints);
      this.interrupt = new Uint8Array(this.buffers.interrupt);
    }
    // po zakonczeniu konstruktora - zeby obslugi zdarzen widzialy juz obiekt
    queueMicrotask(() => this.spawn());
  }

  private setPhase(p: SimPhase, text?: string) {
    this.phase = p;
    this.ev.onPhase(p, text);
  }

  private spawn() {
    this.setPhase('loading', 'Ładowanie Pythona…');
    this.worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.onMessage(e.data);
    this.worker.onerror = e => this.setPhase('error', e.message || 'Błąd workera');
    const pyodideUrl = new URL('pyodide/', document.baseURI).href;
    this.worker.postMessage({ type: 'init', pyodideUrl, shared: this.buffers });
  }

  private onMessage(m: FromWorker) {
    switch (m.type) {
      case 'status': this.ev.onPhase(this.phase, m.text); break;
      case 'ready': this.setPhase('ready', `Python ${m.version}`); break;
      case 'fatal': this.setPhase('error', m.text); break;
      case 'stdout': this.ev.onStdout(m.text); break;
      case 'frame': this.ev.onFrame(m.snap, m.trail, m.line); break;
      case 'debug':
        this.setPhase('paused');
        this.ev.onDebug(m.info);
        break;
      case 'watch': this.ev.onWatch(m.values); break;
      case 'done':
        clearTimeout(this.stopTimer);
        this.setPhase('ready');
        this.ev.onDone(m.result);
        break;
    }
  }

  private setState(s: 0 | 1 | 2) {
    if (!this.ctrl) return;
    Atomics.store(this.ctrl, CTRL.STATE, s);
    Atomics.add(this.ctrl, CTRL.NOTIFY, 1);
    Atomics.notify(this.ctrl, CTRL.NOTIFY);
  }

  get canDebug() { return this.shared; }

  run(files: UserFile[], main: string, world: World, robot: RobotConfig, watch: string[], breakpoints: string[],
      api: ApiVersion, stepFirst = false) {
    if (this.phase !== 'ready') return;
    // stepFirst: zatrzymanie na pierwszej linii programu
    if (this.ctrl) Atomics.store(this.ctrl, CTRL.STEP, stepFirst ? 1 : 0);
    this.setState(0);
    if (this.interrupt) this.interrupt[0] = 0;
    this.setSpeed(this.speed);
    this.setWatch(watch);
    this.setBreakpoints(breakpoints);
    this.setPhase('running');
    this.worker.postMessage({ type: 'run', files, main, world, robot, speed: this.speed, watch, breakpoints, api });
  }

  pause() {
    if (this.phase !== 'running' || !this.shared) return;
    this.setState(1);
    this.setPhase('paused');
  }

  resume() {
    if (this.phase !== 'paused') return;
    if (this.ctrl) Atomics.store(this.ctrl, CTRL.STEP, 0);
    this.setState(0);
    this.setPhase('running');
  }

  /** Krok debuggera: 1 - nastepna linia (wejdz do funkcji), 2 - przeskocz. */
  step(mode: 1 | 2) {
    if (this.phase !== 'paused' || !this.ctrl) return;
    Atomics.store(this.ctrl, CTRL.STEP, mode);
    this.setState(0);
    this.setPhase('running');
  }

  setBreakpoints(list: string[]) {
    if (!this.ctrl || !this.bpBuf) return;
    const n = encodeWatch(this.bpBuf, list);
    Atomics.store(this.ctrl, CTRL.BP_LEN, n);
    Atomics.add(this.ctrl, CTRL.BP_VER, 1);
  }

  /** Stop jak Ctrl+C na kostce: KeyboardInterrupt w programie. */
  stop() {
    if (this.phase !== 'running' && this.phase !== 'paused') return;
    if (!this.shared) {
      this.hardRestart();
      return;
    }
    this.setPhase('stopping');
    this.setState(2);
    if (this.interrupt) this.interrupt[0] = 2; // SIGINT dla petli bez sleep()
    // program przechwycil KeyboardInterrupt i dziala dalej -> twardy restart
    this.stopTimer = window.setTimeout(() => this.hardRestart(), 2000);
  }

  private hardRestart() {
    this.worker.terminate();
    this.ev.onStdout('\n[symulator] Program nie zareagował na Stop - restart Pythona.\n');
    this.ev.onDone({
      status: 'stopped', motorsStillRunning: false,
      snap: undefined as unknown as SimSnapshot,
    });
    this.spawn();
  }

  setSpeed(s: number) {
    this.speed = s;
    if (this.speedArr) this.speedArr[0] = s;
    if (this.ctrl) {
      Atomics.add(this.ctrl, CTRL.NOTIFY, 1);
      Atomics.notify(this.ctrl, CTRL.NOTIFY);
    }
  }

  setWatch(exprs: string[]) {
    if (!this.ctrl || !this.watchBuf) return;
    const n = encodeWatch(this.watchBuf, exprs);
    Atomics.store(this.ctrl, CTRL.WATCH_LEN, n);
    Atomics.add(this.ctrl, CTRL.WATCH_VER, 1);
  }
}
