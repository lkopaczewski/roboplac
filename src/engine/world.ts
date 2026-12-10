import type { RobotConfig, Vec, World, WorldObject, ObjectKind } from './types';
import { DEG, ellipsePoints, rectPoints, rotate, transform } from './geometry';

export const SOLID_KINDS: ObjectKind[] = ['rect', 'circle', 'polygon'];
export const isSolid = (o: WorldObject) => SOLID_KINDS.includes(o.kind);

const LINE_T = 2; // grubosc tasmy w boksach i krzyzykach [cm]

/** Wielokaty obiektu w ukladzie lokalnym (przed obrotem i przesunieciem). */
export function localShapes(o: WorldObject): Vec[][] {
  switch (o.kind) {
    case 'rect':
    case 'line':
      return [rectPoints(o.w, o.h)];
    case 'circle':
      return [ellipsePoints(o.w, o.h)];
    case 'polygon':
    case 'floorPolygon':
      return [o.points ?? []];
    case 'cross': {
      const len = Math.hypot(o.w, o.h), a = Math.atan2(o.h, o.w);
      const bar = rectPoints(len, LINE_T * 0.8);
      return [bar.map(p => rotate(p, a)), bar.map(p => rotate(p, -a))];
    }
    case 'bracket': {
      const t = LINE_T, hw = o.w / 2, hh = o.h / 2;
      return [
        rectPoints(t, o.h, -hw + t / 2, 0),
        rectPoints(o.w, t, 0, hh - t / 2),
        rectPoints(o.w, t, 0, -hh + t / 2),
      ];
    }
  }
}

/** Wielokaty obiektu w ukladzie swiata. */
export function worldShapes(o: WorldObject): Vec[][] {
  return localShapes(o).map(s => transform(s, o.x, o.y, o.rot * DEG));
}

let idCounter = 0;
export function newId(): string {
  idCounter++;
  return `o${Date.now().toString(36)}${idCounter}`;
}

/** Domyslne wymiary nowych obiektow z palety. */
export function makeObject(kind: ObjectKind, x: number, y: number): WorldObject {
  const base = { id: newId(), kind, x, y, rot: 0 };
  switch (kind) {
    case 'rect': return { ...base, w: 30, h: 30 };
    case 'circle': return { ...base, w: 20, h: 20 };
    case 'line': return { ...base, w: 100, h: 2 };
    case 'cross': return { ...base, w: 24, h: 24, label: '' };
    case 'bracket': return { ...base, w: 30, h: 30, label: '' };
    case 'polygon':
    case 'floorPolygon':
      return { ...base, w: 30, h: 30, points: [{ x: -15, y: -15 }, { x: 15, y: -15 }, { x: 0, y: 15 }] };
  }
}

/** Robot EV3 (R = 2.8, L = 11.8, N = 360). */
export function defaultRobot(): RobotConfig {
  return {
    wheelRadius: 2.8,
    wheelBase: 11.8,
    ticksPerRev: 360,
    maxRpm: 170,
    motorTau: 0,
    slip: 0,
    leftPort: 'outB',
    rightPort: 'outC',
    sensors: [
      { port: 'in1', type: 'ir', x: 8, y: 6, angle: 60 },
      { port: 'in2', type: 'us', x: 10, y: 0, angle: 0 },
      { port: 'in3', type: 'ir', x: 8, y: -6, angle: -60 },
    ],
  };
}

/** Obrys robota EV3 [cm] (z robots/ev3bot.py) - os kol w (0, 0). */
export const ROBOT_BODY: Vec[] = [
  [-7.0, -4.5], [-3.0, -4.5], [-3.0, -7.0], [3.0, -7.0], [3.0, -4.5], [6.0, -4.5],
  [6.0, -7.5], [9.0, -7.5], [10.5, -2.0], [10.5, 2.0], [9.0, 7.5], [6.0, 7.5],
  [6.0, 4.5], [3.0, 4.5], [3.0, 7.0], [-3.0, 7.0], [-3.0, 4.5], [-7.0, 4.5],
].map(([x, y]) => ({ x, y }));

// --------------------------------------------------------------- szablony

/** Prostokat podany jak w XML pysimiam: naroznik + obrot wokol naroznika. */
function rectFromCorner(kind: ObjectKind, x: number, y: number, w: number, h: number, thetaRad = 0): WorldObject {
  const c = rotate({ x: w / 2, y: h / 2 }, thetaRad);
  return { id: newId(), kind, x: x + c.x, y: y + c.y, rot: thetaRad / DEG, w, h };
}

export function templateTrack(): World {
  return {
    name: 'Tor - napęd różnicowy',
    start: { x: 0, y: 0, theta: 0 },
    objects: [
      { id: newId(), kind: 'bracket', x: 0, y: 0, rot: 0, w: 30, h: 30, label: 'Start' },
      { id: newId(), kind: 'cross', x: 200, y: 0, rot: 0, w: 24, h: 24, label: 'Punkt 1' },
      { id: newId(), kind: 'cross', x: 125, y: 100, rot: 0, w: 24, h: 24, label: 'Punkt 2' },
      { id: newId(), kind: 'bracket', x: 125, y: 200, rot: -90, w: 30, h: 30, label: 'Meta' },
    ],
  };
}

export function templateArena(): World {
  const r = (x: number, y: number, w: number, h: number, t = 0) =>
    rectFromCorner('rect', x * 100, y * 100, w * 100, h * 100, t);
  return {
    name: 'Arena z przeszkodami',
    start: { x: -120, y: -120, theta: 45 },
    objects: [
      r(-1.6, -1.6, 3.2, 0.1), r(-1.6, 1.5, 3.2, 0.1), r(-1.6, -1.5, 0.1, 3.0), r(1.5, -1.5, 0.1, 3.0),
      r(-0.6, -0.9, 0.3, 0.3), r(0.4, -1.0, 0.25, 0.25, 0.7854), r(-1.0, 0.2, 0.6, 0.1),
      r(0.0, -0.1, 0.3, 0.3, 0.5), r(0.8, 0.3, 0.1, 0.8), r(-0.3, 0.8, 0.4, 0.2), r(0.9, -0.5, 0.3, 0.15, -0.4),
      {
        id: newId(), kind: 'polygon', x: -100, y: 90, rot: 0, w: 35, h: 30,
        points: [{ x: 0, y: 0 }, { x: 35, y: 0 }, { x: 15, y: 30 }],
      },
    ],
  };
}

/** Sciana na wprost robota (stop przed przeszkoda). */
export function templateWall(): World {
  return {
    name: 'Ściana na wprost',
    start: { x: 0, y: 0, theta: 0 },
    objects: [
      { id: newId(), kind: 'bracket', x: 0, y: 0, rot: 0, w: 30, h: 30, label: 'Start' },
      { id: newId(), kind: 'rect', x: 160, y: 0, rot: 0, w: 10, h: 120 },
      { id: newId(), kind: 'line', x: 135, y: 0, rot: 90, w: 60, h: 1 },
      { id: newId(), kind: 'cross', x: 135, y: -40, rot: 0, w: 10, h: 10, label: '20 cm od ściany' },
    ],
  };
}

/** Owalna trasa z tasmy (2 proste po 200 cm, polokregi r = 50 cm). */
export function templateLine(): World {
  const objects: WorldObject[] = [];
  const T = 3; // szerokosc tasmy [cm]
  const seg = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0) + 1.2; // lekka zakladka - bez szczelin
    objects.push({
      id: newId(), kind: 'line', x: (x0 + x1) / 2, y: (y0 + y1) / 2,
      rot: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI, w: len, h: T,
    });
  };
  seg(-10, 0, 200, 0);
  seg(200, 100, 0, 100);
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    const n = 18;
    for (let i = 0; i < n; i++) {
      const t0 = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180, t1 = ((a0 + ((a1 - a0) * (i + 1)) / n) * Math.PI) / 180;
      seg(cx + 50 * Math.cos(t0), cy + 50 * Math.sin(t0), cx + 50 * Math.cos(t1), cy + 50 * Math.sin(t1));
    }
  };
  arc(200, 50, -90, 90);
  arc(0, 50, 90, 270);
  objects.push({ id: newId(), kind: 'cross', x: 100, y: 50, rot: 0, w: 12, h: 12, label: 'Trasa 2 × 200 cm + łuki r = 50 cm' });
  return { name: 'Trasa z linią', start: { x: 0, y: 1.5, theta: 0 }, objects };
}

/** Pokoj do jazdy wzdluz sciany (z wystepem na dolnej scianie). */
export function templateRoom(): World {
  const wall = (x0: number, y0: number, x1: number, y1: number) => ({
    id: newId(), kind: 'rect' as const, x: (x0 + x1) / 2, y: (y0 + y1) / 2, rot: 0, w: x1 - x0, h: y1 - y0,
  });
  return {
    name: 'Pokój - jazda wzdłuż ściany',
    start: { x: 0, y: -28, theta: 0 },
    objects: [
      wall(-70, -60, 270, -50), wall(-70, 150, 270, 160), wall(-70, -50, -60, 150), wall(260, -50, 270, 150),
      wall(110, -50, 150, -30),
      { id: newId(), kind: 'circle', x: 100, y: 60, rot: 0, w: 30, h: 30 },
    ],
  };
}

export function templateEmpty(): World {
  return { name: 'Pusta plansza', start: { x: 0, y: 0, theta: 0 }, objects: [] };
}

export const TEMPLATES: { id: string; name: string; make: () => World }[] = [
  { id: 'track', name: 'Tor - napęd różnicowy', make: templateTrack },
  { id: 'arena', name: 'Arena z przeszkodami', make: templateArena },
  { id: 'wall', name: 'Ściana na wprost', make: templateWall },
  { id: 'line', name: 'Trasa z linią', make: templateLine },
  { id: 'room', name: 'Pokój - jazda wzdłuż ściany', make: templateRoom },
  { id: 'empty', name: 'Pusta plansza', make: templateEmpty },
];
