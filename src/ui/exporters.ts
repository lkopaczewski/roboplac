// Eksport: dane przebiegu (CSV) i obraz planszy ze sladem (PNG).
import type { RunLog } from '../engine/runner';
import type { RobotConfig, World } from '../engine/types';
import { Camera, niceStep, refreshTheme, render, worldBounds } from './view';

/** CSV. excel = ';' + przecinek dziesietny (polski Excel/LibreOffice), inaczej ',' + kropka. */
export function logToCsv(log: RunLog, excel: boolean): string {
  const sep = excel ? ';' : ',';
  const num = (v: number, i: number) => {
    // enkodery i flagi calkowite, reszta z rozsadna precyzja
    const s = Number.isInteger(v) ? String(v) : v.toFixed(i === 0 ? 3 : 4);
    return excel ? s.replace('.', ',') : s;
  };
  const lines = [log.columns.join(sep), ...log.rows.map(r => r.map(num).join(sep))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export interface PngInfo {
  title: string;
  lines: string[];
}

/** Rysuje plansze ze sladem w jasnym motywie (do druku) i zwraca PNG. */
export function boardPng(world: World, robot: RobotConfig, trail: Float32Array, trailLen: number,
                         pose: { x: number; y: number; theta: number } | null, info: PngInfo): Promise<Blob> {
  const W = 1600, H = 1200, HEADER = 92, scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  // jasny motyw na czas rysowania (CSS: :root[data-theme="light"])
  const root = document.documentElement;
  const prev = root.dataset.theme;
  root.dataset.theme = 'light';
  refreshTheme();
  const cam = new Camera();
  try {
    cam.w = W;
    cam.h = H - HEADER;
    const b = worldBounds(world);
    for (let i = 0; i < trailLen; i += 2) {
      b.x0 = Math.min(b.x0, trail[i]); b.x1 = Math.max(b.x1, trail[i]);
      b.y0 = Math.min(b.y0, trail[i + 1]); b.y1 = Math.max(b.y1, trail[i + 1]);
    }
    cam.fit(b, 70);
    ctx.save();
    ctx.translate(0, HEADER);
    render(ctx, cam, {
      world, robot,
      pose: pose ?? { x: world.start.x, y: world.start.y, theta: (world.start.theta * Math.PI) / 180 },
      sensors: [], trail, trailLen, selected: null, hovered: null, ghost: null,
      running: true, colliding: false, start: world.start, showStartGhost: !!pose,
    });
    ctx.restore();

    // naglowek
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, HEADER);
    ctx.fillStyle = '#e2e5ea';
    ctx.fillRect(0, HEADER - 1, W, 1);
    ctx.fillStyle = '#1b2230';
    ctx.font = '700 26px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(info.title, 28, 18);
    ctx.font = '16px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#4a5363';
    ctx.fillText(info.lines.join('   ·   '), 28, 56);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#8a93a3';
    ctx.font = '13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`siatka: 1 kratka = ${niceStep(cam.scale)} cm, osie w cm`, W - 28, 22);
  } finally {
    if (prev === undefined) delete root.dataset.theme; else root.dataset.theme = prev;
    refreshTheme();
  }
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('PNG'))), 'image/png'));
}

export function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
