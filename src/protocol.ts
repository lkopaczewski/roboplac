// Wiadomosci miedzy watkiem glownym a workerem symulacji.
import type { ApiVersion, DebugInfo, RunResult, UserFile } from './engine/runner';
import type { RobotConfig, SimSnapshot, World } from './engine/types';

export const CTRL = { STATE: 0, NOTIFY: 1, WATCH_VER: 2, WATCH_LEN: 3, STEP: 4, BP_VER: 5, BP_LEN: 6 } as const;
export const CTRL_BYTES = 32;
export const WATCH_BYTES = 8192;

export interface SharedBuffers {
  ctrl: SharedArrayBuffer;
  speed: SharedArrayBuffer;
  watch: SharedArrayBuffer;
  breakpoints: SharedArrayBuffer;
  interrupt: SharedArrayBuffer;
}

export type ToWorker =
  | { type: 'init'; pyodideUrl: string; shared: SharedBuffers | null }
  | {
    type: 'run'; files: UserFile[]; main: string; world: World; robot: RobotConfig;
    speed: number; watch: string[]; breakpoints: string[]; api: ApiVersion;
  };

export type FromWorker =
  | { type: 'status'; text: string }
  | { type: 'ready'; version: string }
  | { type: 'fatal'; text: string }
  | { type: 'stdout'; text: string }
  | { type: 'frame'; snap: SimSnapshot; trail: number[]; line?: { file: string; line: number } }
  | { type: 'debug'; info: DebugInfo }
  | { type: 'watch'; values: string[] }
  | { type: 'done'; result: RunResult };

export function encodeWatch(buf: Uint8Array, exprs: string[]): number {
  const bytes = new TextEncoder().encode(exprs.join('\n'));
  const n = Math.min(bytes.length, buf.length);
  buf.set(bytes.subarray(0, n));
  return n;
}

export function decodeWatch(buf: Uint8Array, len: number): string[] {
  // TextDecoder nie przyjmuje widoku na SharedArrayBuffer - kopiujemy
  const copy = buf.slice(0, len);
  return new TextDecoder().decode(copy).split('\n').map(s => s.trim()).filter(Boolean);
}
