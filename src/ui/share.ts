// Link do udostepnienia: pliki programu + plansza + robot, skompresowane
// (deflate-raw) w czesci # adresu - nic nie trafia na serwer.
import type { ApiVersion, UserFile } from '../engine/runner';
import type { RobotConfig, World } from '../engine/types';

export interface SharePayload {
  v: 1;
  files: UserFile[];
  main: string;
  world: World;
  robot: RobotConfig;
  watch: string[];
  api?: ApiVersion;
}

const PREFIX = '#p=';

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export async function makeShareUrl(p: SharePayload): Promise<string> {
  // bez id obiektow (nadawane od nowa przy wczytaniu) - krotszy link
  const world = { ...p.world, objects: p.world.objects.map(({ id: _id, ...o }) => o) };
  const json = JSON.stringify({ ...p, world });
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'));
  const url = new URL(location.href);
  url.hash = PREFIX.slice(1) + toBase64Url(packed);
  return url.toString();
}

export async function readShareFromHash(): Promise<SharePayload | null> {
  if (!location.hash.startsWith(PREFIX)) return null;
  const raw = await pipe(fromBase64Url(location.hash.slice(PREFIX.length)), new DecompressionStream('deflate-raw'));
  const p = JSON.parse(new TextDecoder().decode(raw));
  if (p?.v !== 1 || !Array.isArray(p.files) || !p.world || !p.robot) throw new Error('Nieprawidłowy link');
  let n = 0;
  p.world.objects = p.world.objects.map((o: object) => ({ id: `s${Date.now().toString(36)}${n++}`, ...o }));
  return p as SharePayload;
}

export function clearHash() {
  history.replaceState(null, '', location.pathname + location.search);
}
