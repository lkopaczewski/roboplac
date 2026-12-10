// Kamera i rysowanie planszy na canvasie. Uklad swiata: cm, os y w gore.
import type { Pose, RobotConfig, SensorTelemetry, Vec, World, WorldObject } from '../engine/types';
import { COLORS, SENSOR_SPECS } from '../engine/types';
import { DEG, bounds, rectPoints, transform } from '../engine/geometry';
import { ROBOT_BODY, isSolid, worldShapes } from '../engine/world';

export class Camera {
  scale = 2;      // px na cm
  cx = 100;       // punkt swiata w srodku widoku
  cy = 100;
  w = 1;          // rozmiar widoku w px CSS
  h = 1;

  toScreen(x: number, y: number): Vec {
    return { x: this.w / 2 + (x - this.cx) * this.scale, y: this.h / 2 - (y - this.cy) * this.scale };
  }

  toWorld(sx: number, sy: number): Vec {
    return { x: this.cx + (sx - this.w / 2) / this.scale, y: this.cy - (sy - this.h / 2) / this.scale };
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const before = this.toWorld(sx, sy);
    this.scale = Math.max(0.15, Math.min(40, this.scale * factor));
    const after = this.toWorld(sx, sy);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
  }

  fit(b: { x0: number; y0: number; x1: number; y1: number }, pad = 60) {
    const bw = Math.max(b.x1 - b.x0, 40), bh = Math.max(b.y1 - b.y0, 40);
    this.scale = Math.max(0.15, Math.min(40, Math.min((this.w - pad * 2) / bw, (this.h - pad * 2) / bh)));
    this.cx = (b.x0 + b.x1) / 2;
    this.cy = (b.y0 + b.y1) / 2;
  }
}

/** Kolory z CSS (jasny/ciemny motyw). */
function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    floor: v('--floor'), gridMinor: v('--grid-minor'), gridMajor: v('--grid-major'), axis: v('--axis'),
    tape: v('--tape'), tapeWhite: v('--tape-white'), obstacle: v('--obstacle'), obstacleEdge: v('--obstacle-edge'),
    accent: v('--accent'), accentSoft: v('--accent-soft'), danger: v('--danger'),
    robotBody: v('--robot-body'), robotEdge: v('--robot-edge'), wheel: v('--robot-wheel'),
    trail: v('--trail'), label: v('--text'), muted: v('--text-muted'), handle: v('--surface'),
    ok: v('--ok'),
  };
}
export type Theme = ReturnType<typeof themeColors>;
let theme: Theme | null = null;
export function refreshTheme() { theme = themeColors(); }

export interface RenderInput {
  world: World;
  robot: RobotConfig;
  pose: { x: number; y: number; theta: number };   // aktualna pozycja robota [cm, rad]
  sensors: SensorTelemetry[];
  trail: Float32Array;
  trailLen: number;
  selected: WorldObject | 'robot' | null;
  hovered: WorldObject | 'robot' | null;
  ghost: WorldObject | null;
  running: boolean;
  colliding: boolean;
  start: Pose;
  showStartGhost: boolean;
}

export const HANDLE = 9;       // rozmiar uchwytu [px]
export const ROT_OFFSET = 28;  // odleglosc uchwytu obrotu [px]

/** Lokalne granice obiektu (prostokat w jego ukladzie). */
export function localBox(o: WorldObject) {
  if ((o.kind === 'polygon' || o.kind === 'floorPolygon') && o.points?.length) {
    return bounds(o.points);
  }
  return { x0: -o.w / 2, y0: -o.h / 2, x1: o.w / 2, y1: o.h / 2 };
}

export function canResize(o: WorldObject) {
  return o.kind !== 'polygon' && o.kind !== 'floorPolygon';
}

/** Uchwyty zaznaczenia w ukladzie swiata. */
export function handlesFor(o: WorldObject, cam: Camera) {
  const b = localBox(o);
  const a = o.rot * DEG;
  const out: { sx: number; sy: number; p: Vec }[] = [];
  if (canResize(o)) {
    for (const sx of [-1, 0, 1]) for (const sy of [-1, 0, 1]) {
      if (sx === 0 && sy === 0) continue;
      if (o.kind === 'line' && sy !== 0) continue; // tasma: tylko dlugosc
      const lx = sx < 0 ? b.x0 : sx > 0 ? b.x1 : (b.x0 + b.x1) / 2;
      const ly = sy < 0 ? b.y0 : sy > 0 ? b.y1 : (b.y0 + b.y1) / 2;
      out.push({ sx, sy, p: transform([{ x: lx, y: ly }], o.x, o.y, a)[0] });
    }
  }
  const top = transform([{ x: (b.x0 + b.x1) / 2, y: b.y1 + ROT_OFFSET / cam.scale }], o.x, o.y, a)[0];
  return { resize: out, rotate: top };
}

export function robotRotateHandle(start: Pose, cam: Camera): Vec {
  const r = 11 + ROT_OFFSET / cam.scale;
  return { x: start.x + r * Math.cos(start.theta * DEG), y: start.y + r * Math.sin(start.theta * DEG) };
}

export function niceStep(scale: number): number {
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
  return steps.find(s => s * scale >= 14) ?? 1000;
}

export function render(ctx: CanvasRenderingContext2D, cam: Camera, inp: RenderInput) {
  if (!theme) refreshTheme();
  const t = theme!;
  const { w, h } = cam;
  ctx.fillStyle = t.floor;
  ctx.fillRect(0, 0, w, h);

  drawGrid(ctx, cam, t);

  const path = (pts: Vec[]) => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const s = cam.toScreen(p.x, p.y);
      if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
    });
    ctx.closePath();
  };

  // podloga, potem przeszkody
  const objs = [...inp.world.objects.filter(o => !isSolid(o)), ...inp.world.objects.filter(isSolid)];
  if (inp.ghost) objs.push(inp.ghost);
  for (const o of objs) {
    const ghost = o === inp.ghost;
    ctx.globalAlpha = ghost ? 0.55 : 1;
    for (const poly of worldShapes(o)) {
      if (poly.length < 3) continue;
      path(poly);
      if (isSolid(o)) {
        ctx.fillStyle = o.color ? COLORS[o.color].hex : t.obstacle;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = o.color ? 'rgba(0,0,0,0.35)' : t.obstacleEdge;
        ctx.stroke();
      } else {
        ctx.fillStyle = floorFill(o, t);
        ctx.fill();
        if (o.color === 'white') {
          ctx.lineWidth = 1;
          ctx.strokeStyle = t.gridMajor;
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    if (o.label) drawLabel(ctx, cam, t, o);
  }

  // hover
  if (inp.hovered && inp.hovered !== inp.selected && inp.hovered !== 'robot') {
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = t.accent;
    path(boxPoly(inp.hovered, 4 / cam.scale));
    ctx.stroke();
  }

  // slad
  if (inp.trailLen >= 4) {
    ctx.beginPath();
    for (let i = 0; i < inp.trailLen; i += 2) {
      const s = cam.toScreen(inp.trail[i], inp.trail[i + 1]);
      if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
    }
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = t.trail;
    ctx.stroke();
  }

  // duch pozycji startowej w trakcie jazdy
  if (inp.showStartGhost) {
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = t.muted;
    path(transform(ROBOT_BODY, inp.start.x, inp.start.y, inp.start.theta * DEG));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawSensors(ctx, cam, t, inp);
  drawRobot(ctx, cam, t, inp);

  // zaznaczenie
  if (inp.selected && inp.selected !== 'robot' && !inp.running) {
    const o = inp.selected;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = t.accent;
    path(boxPoly(o, 3 / cam.scale));
    ctx.stroke();
    ctx.setLineDash([]);
    const hs = handlesFor(o, cam);
    const b = localBox(o);
    const topMid = cam.toScreen(...xy(transform([{ x: (b.x0 + b.x1) / 2, y: b.y1 }], o.x, o.y, o.rot * DEG)[0]));
    const rot = cam.toScreen(hs.rotate.x, hs.rotate.y);
    ctx.beginPath();
    ctx.moveTo(topMid.x, topMid.y);
    ctx.lineTo(rot.x, rot.y);
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawRotHandle(ctx, t, rot);
    for (const hd of hs.resize) {
      const s = cam.toScreen(hd.p.x, hd.p.y);
      ctx.fillStyle = t.handle;
      ctx.strokeStyle = t.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(s.x - HANDLE / 2, s.y - HANDLE / 2, HANDLE, HANDLE, 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (inp.selected === 'robot' && !inp.running) {
    const c = cam.toScreen(inp.start.x, inp.start.y);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 13 * cam.scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const rh = robotRotateHandle(inp.start, cam);
    const rs = cam.toScreen(rh.x, rh.y);
    const edge = cam.toScreen(inp.start.x + 13 * Math.cos(inp.start.theta * DEG), inp.start.y + 13 * Math.sin(inp.start.theta * DEG));
    ctx.beginPath();
    ctx.moveTo(edge.x, edge.y);
    ctx.lineTo(rs.x, rs.y);
    ctx.strokeStyle = t.accent;
    ctx.stroke();
    drawRotHandle(ctx, t, rs);
  }
}

const xy = (p: Vec): [number, number] => [p.x, p.y];

/** Kolor tasmy. Czarna i biala zamieniaja jasnosc w ciemnym motywie (ciemna podloga). */
export function floorFill(o: WorldObject, t: Theme): string {
  if (!o.color || o.color === 'black') return t.tape;
  if (o.color === 'white') return t.tapeWhite;
  return COLORS[o.color].hex;
}

function drawRotHandle(ctx: CanvasRenderingContext2D, t: Theme, s: Vec) {
  ctx.beginPath();
  ctx.arc(s.x, s.y, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = t.accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(s.x, s.y, 3.2, -Math.PI * 0.9, Math.PI * 0.4);
  ctx.strokeStyle = t.handle;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

/** Obrys zaznaczenia (prostokat lokalny powiekszony o pad). */
export function boxPoly(o: WorldObject, pad: number): Vec[] {
  const b = localBox(o);
  const pts = [
    { x: b.x0 - pad, y: b.y0 - pad }, { x: b.x1 + pad, y: b.y0 - pad },
    { x: b.x1 + pad, y: b.y1 + pad }, { x: b.x0 - pad, y: b.y1 + pad },
  ];
  return transform(pts, o.x, o.y, o.rot * DEG);
}

function drawGrid(ctx: CanvasRenderingContext2D, cam: Camera, t: Theme) {
  const minor = niceStep(cam.scale);
  const major = minor * 5;
  const tl = cam.toWorld(0, 0), br = cam.toWorld(cam.w, cam.h);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.moveTo(Math.round(x0) + 0.5, Math.round(y0) + 0.5);
    ctx.lineTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5);
  };
  for (const [step, color] of [[minor, t.gridMinor], [major, t.gridMajor]] as const) {
    ctx.beginPath();
    for (let x = Math.ceil(tl.x / step) * step; x <= br.x; x += step) {
      const s = cam.toScreen(x, 0);
      line(s.x, 0, s.x, cam.h);
    }
    for (let y = Math.ceil(br.y / step) * step; y <= tl.y; y += step) {
      const s = cam.toScreen(0, y);
      line(0, s.y, cam.w, s.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // osie
  const o = cam.toScreen(0, 0);
  ctx.beginPath();
  line(o.x, 0, o.x, cam.h);
  line(0, o.y, cam.w, o.y);
  ctx.strokeStyle = t.axis;
  ctx.lineWidth = 1;
  ctx.stroke();
  // podpisy osi co "major"
  ctx.fillStyle = t.muted;
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const ly = Math.min(Math.max(o.y + 4, 4), cam.h - 14);
  for (let x = Math.ceil(tl.x / major) * major; x <= br.x; x += major) {
    if (x === 0) continue;
    ctx.fillText(String(x), cam.toScreen(x, 0).x, ly);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const lx = Math.min(Math.max(o.x + 4, 4), cam.w - 30);
  for (let y = Math.ceil(br.y / major) * major; y <= tl.y; y += major) {
    if (y === 0) continue;
    ctx.fillText(String(y), lx, cam.toScreen(0, y).y);
  }
}

function drawLabel(ctx: CanvasRenderingContext2D, cam: Camera, t: Theme, o: WorldObject) {
  const b = localBox(o);
  let p: Vec = { x: o.x, y: o.y };
  if (o.kind === 'cross') p = { x: o.x, y: o.y - Math.max(b.y1 - b.y0, b.x1 - b.x0) / 2 - 3 };
  const s = cam.toScreen(p.x, p.y);
  const size = Math.max(10, Math.min(15, cam.scale * 4.5));
  ctx.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = o.kind === 'cross' ? 'top' : 'middle';
  ctx.fillStyle = t.label;
  ctx.globalAlpha = 0.8;
  ctx.fillText(o.label!, s.x, s.y + (o.kind === 'cross' ? 2 : 0));
  ctx.globalAlpha = 1;
}

function drawSensors(ctx: CanvasRenderingContext2D, cam: Camera, t: Theme, inp: RenderInput) {
  const { x, y, theta } = inp.pose;
  for (const s of inp.robot.sensors) {
    const spec = SENSOR_SPECS[s.type];
    if (!spec.range) continue;
    const reading = inp.sensors.find(r => r.port === s.port);
    const d = reading?.distance ?? spec.range;
    const hit = !!reading?.hit;
    const sp = transform([{ x: s.x, y: s.y }], x, y, theta)[0];
    const a = theta + s.angle * DEG;
    const half = (spec.cone * DEG) / 2;
    const o = cam.toScreen(sp.x, sp.y);
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const aa = a - half + (2 * half * i) / n;
      const q = cam.toScreen(sp.x + d * Math.cos(aa), sp.y + d * Math.sin(aa));
      ctx.lineTo(q.x, q.y);
    }
    ctx.closePath();
    ctx.fillStyle = hit ? t.danger : t.accent;
    ctx.globalAlpha = hit ? 0.22 : 0.08;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (hit) {
      const q = cam.toScreen(sp.x + d * Math.cos(a), sp.y + d * Math.sin(a));
      ctx.beginPath();
      ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = t.danger;
      ctx.fill();
    }
  }
}

function drawRobot(ctx: CanvasRenderingContext2D, cam: Camera, t: Theme, inp: RenderInput) {
  const { x, y, theta } = inp.pose;
  const poly = (pts: Vec[], fill: string, stroke?: string, lw = 1) => {
    const wp = transform(pts, x, y, theta);
    ctx.beginPath();
    wp.forEach((p, i) => {
      const s = cam.toScreen(p.x, p.y);
      if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };
  // cien
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  poly(ROBOT_BODY, t.robotBody);
  ctx.restore();
  poly(ROBOT_BODY, t.robotBody, inp.colliding ? t.danger : t.robotEdge, inp.colliding ? 2.5 : 1);
  // kola
  const R = inp.robot.wheelRadius, half = inp.robot.wheelBase / 2;
  poly(rectPoints(2 * R, 2, 0, half), t.wheel);
  poly(rectPoints(2 * R, 2, 0, -half), t.wheel);
  // kostka EV3 + ekran
  poly(rectPoints(11, 7, -0.5, 0), '#d4d7dc', '#9aa1ab', 0.8);
  poly(rectPoints(3.5, 3.6, 1.75, 0), '#5d6b5d');
  // czujniki
  for (const s of inp.robot.sensors) {
    if (!SENSOR_SPECS[s.type].range && s.type !== 'color') continue;
    const pts = transform(rectPoints(2.2, 3.2), s.x, s.y, s.angle * DEG);
    poly(pts, s.type === 'us' ? '#2b3440' : s.type === 'color' ? '#7a2b2b' : '#3a3a46');
  }
  // strzalka kierunku
  poly([{ x: 7.5, y: 0 }, { x: 4.5, y: 2 }, { x: 4.5, y: -2 }], t.accent);
}

/** Obiekt pod punktem swiata (od gory). */
export function hitObject(world: World, p: Vec, cam: Camera): WorldObject | null {
  const order = [...world.objects.filter(o => !isSolid(o)), ...world.objects.filter(isSolid)].reverse();
  const pad = 4 / cam.scale;
  for (const o of order) {
    const l = toLocal(o, p);
    const b = localBox(o);
    if (l.x >= b.x0 - pad && l.x <= b.x1 + pad && l.y >= b.y0 - pad && l.y <= b.y1 + pad) return o;
  }
  return null;
}

/** Punkt swiata w ukladzie lokalnym obiektu. */
export function toLocal(o: { x: number; y: number; rot: number }, p: Vec): Vec {
  const a = -o.rot * DEG, dx = p.x - o.x, dy = p.y - o.y;
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}

export function worldBounds(world: World): { x0: number; y0: number; x1: number; y1: number } {
  const pts: Vec[] = [
    { x: world.start.x - 15, y: world.start.y - 15 }, { x: world.start.x + 15, y: world.start.y + 15 },
  ];
  for (const o of world.objects) for (const poly of worldShapes(o)) pts.push(...poly);
  return bounds(pts);
}
