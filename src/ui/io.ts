// Import/eksport: plansza JSON, swiaty XML z pysimiam, pliki .py.
import type { Vec, World, WorldObject } from '../engine/types';
import { newId } from '../engine/world';

export function download(name: string, text: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function pickFile(accept: string): Promise<{ name: string; text: string } | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : null);
    };
    input.click();
  });
}

export function pickFiles(accept: string): Promise<{ name: string; text: string }[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      resolve(await Promise.all(files.map(async f => ({ name: f.name, text: await f.text() }))));
    };
    input.click();
  });
}

export function exportWorld(w: World): string {
  return JSON.stringify({ format: 'ev3sim-world', version: 1, ...w }, null, 2);
}

/** Plansza z pliku: JSON z tego symulatora albo XML z pysimiam (metry -> cm). */
export function parseWorldFile(name: string, text: string): World {
  const t = text.trim();
  if (t.startsWith('{')) {
    const j = JSON.parse(t);
    if (!Array.isArray(j.objects) || !j.start) throw new Error('To nie jest plik planszy.');
    return { name: j.name ?? name, start: j.start, objects: j.objects.map((o: WorldObject) => ({ ...o, id: o.id ?? newId() })) };
  }
  if (t.startsWith('<')) return parsePysimiamXml(name, t);
  throw new Error('Nieznany format - oczekiwano .json albo .xml z pysimiam.');
}

function parsePysimiamXml(name: string, text: string): World {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Błędny plik XML.');
  const num = (el: Element | null, a: string) => parseFloat(el?.getAttribute(a) ?? '0');
  const pose = (el: Element) => {
    const p = el.querySelector(':scope > pose');
    return { x: num(p, 'x') * 100, y: num(p, 'y') * 100, theta: num(p, 'theta') };
  };
  const world: World = { name: name.replace(/\.xml$/i, ''), start: { x: 0, y: 0, theta: 0 }, objects: [] };
  const robot = doc.querySelector('robot');
  if (robot) {
    const p = pose(robot);
    world.start = { x: p.x, y: p.y, theta: (p.theta * 180) / Math.PI };
  }
  const add = (el: Element, kind: 'polygon' | 'floorPolygon') => {
    const p = pose(el);
    const points: Vec[] = [...el.querySelectorAll('geometry > point')].map(pt => ({ x: num(pt, 'x') * 100, y: num(pt, 'y') * 100 }));
    if (points.length < 3) return;
    world.objects.push({ id: newId(), kind, x: p.x, y: p.y, rot: (p.theta * 180) / Math.PI, w: 0, h: 0, points });
  };
  doc.querySelectorAll('obstacle').forEach(el => add(el, 'polygon'));
  doc.querySelectorAll('marker').forEach(el => add(el, 'floorPolygon'));
  return world;
}
