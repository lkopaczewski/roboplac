// Fizyka robota z napedem roznicowym: silniki EV3, enkodery, czujniki, kolizje.
// Kinematyka jak w pysimiam (QuickBot.move): dokladny ruch po luku.

import type {
  ColorId, MotorTelemetry, RobotConfig, SensorConfig, SensorTelemetry, SimSnapshot, Vec, World,
} from './types';
import { COLORS, FLOOR_REFLECT, SENSOR_SPECS } from './types';
import { DEG, bounds, pointInPolygon, polygonsIntersect, rayPolygon, transform } from './geometry';
import { ROBOT_BODY, isSolid, worldShapes } from './world';

export type MotorMode = 'stop' | 'direct' | 'speed' | 'toPos' | 'timed';

export interface MotorState {
  port: string;
  mode: MotorMode;
  dutyCycleSp: number;   // [%]
  speedSp: number;       // [deg/s]
  positionSp: number;    // [ticks] cel dla toPos (bezwzgledny)
  timeLeft: number;      // [s] dla timed
  stopAction: string;
  omega: number;         // rzeczywista predkosc kola [rad/s]
  revs: number;          // obroty kola (enkoder) - float
}

type Solid = { poly: Vec[]; b: ReturnType<typeof bounds> };

const SUBSTEP = 0.005;

/** Punkty probkowania plamki czujnika koloru (srodek + 2 okregi). */
const COLOR_SPOT: Vec[] = [{ x: 0, y: 0 }];
for (const [r, n] of [[0.5, 6], [1, 12]] as const) {
  for (let i = 0; i < n; i++) COLOR_SPOT.push({ x: r * Math.cos((2 * Math.PI * i) / n), y: r * Math.sin((2 * Math.PI * i) / n) });
}

function gauss(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export class Simulation {
  t = 0;
  x: number;
  y: number;
  theta: number;
  thetaUnwrapped: number;
  v = 0;
  w = 0;
  colliding = false;
  collisions = 0;
  pathLength = 0;
  motors = new Map<string, MotorState>();

  private solids: Solid[] = [];
  private floors: { poly: Vec[]; color: ColorId }[] = [];
  private sensorCache = new Map<string, SensorTelemetry>();

  constructor(public world: World, public robot: RobotConfig) {
    this.x = world.start.x;
    this.y = world.start.y;
    this.theta = world.start.theta * DEG;
    this.thetaUnwrapped = this.theta;
    for (const o of world.objects) {
      for (const poly of worldShapes(o)) {
        if (poly.length < 3) continue;
        if (isSolid(o)) this.solids.push({ poly, b: bounds(poly) });
        else this.floors.push({ poly, color: o.color ?? 'black' });
      }
    }
    this.motor(robot.leftPort);
    this.motor(robot.rightPort);
  }

  get maxOmega() {
    return (this.robot.maxRpm * 2 * Math.PI) / 60;
  }

  /** Stan silnika na porcie (tworzy, jesli trzeba - np. silnik bez kola na outA). */
  motor(port: string): MotorState {
    let m = this.motors.get(port);
    if (!m) {
      m = {
        port, mode: 'stop', dutyCycleSp: 0, speedSp: 0, positionSp: 0, timeLeft: 0,
        stopAction: 'coast', omega: 0, revs: 0,
      };
      this.motors.set(port, m);
    }
    return m;
  }

  position(port: string): number {
    return Math.trunc(this.motor(port).revs * this.robot.ticksPerRev);
  }

  bodyPolygon(x = this.x, y = this.y, th = this.theta): Vec[] {
    return transform(ROBOT_BODY, x, y, th);
  }

  private hitsSolid(poly: Vec[]): boolean {
    const b = bounds(poly);
    for (const s of this.solids) {
      if (b.x1 < s.b.x0 || b.x0 > s.b.x1 || b.y1 < s.b.y0 || b.y0 > s.b.y1) continue;
      if (polygonsIntersect(poly, s.poly)) return true;
    }
    return false;
  }

  private targetOmega(m: MotorState, dt: number): number {
    const max = this.maxOmega;
    const clamp = (v: number) => Math.max(-max, Math.min(max, v));
    switch (m.mode) {
      case 'direct':
        return (Math.max(-100, Math.min(100, m.dutyCycleSp)) / 100) * max;
      case 'speed':
        return clamp(m.speedSp * DEG);
      case 'timed':
        m.timeLeft -= dt;
        if (m.timeLeft <= 0) { m.mode = 'stop'; return 0; }
        return clamp(m.speedSp * DEG);
      case 'toPos': {
        const remainingTicks = m.positionSp - m.revs * this.robot.ticksPerRev;
        const remainingRad = (remainingTicks / this.robot.ticksPerRev) * 2 * Math.PI;
        const speed = Math.abs(clamp(m.speedSp * DEG));
        if (Math.abs(remainingRad) <= speed * dt || speed === 0) {
          m.mode = 'stop';
          return remainingRad / dt; // dojezdza dokladnie do celu w tym kroku
        }
        return Math.sign(remainingRad) * speed;
      }
      default:
        return 0;
    }
  }

  private substep(dt: number) {
    const R = this.robot.wheelRadius, L = this.robot.wheelBase;
    const tau = this.robot.motorTau;
    for (const m of this.motors.values()) {
      const wasToPos = m.mode === 'toPos';
      const target = this.targetOmega(m, dt);
      if (tau > 0 && !wasToPos) m.omega += (target - m.omega) * (1 - Math.exp(-dt / tau));
      else m.omega = target;
      m.revs += (m.omega * dt) / (2 * Math.PI);
      // dojazd do pozycji: dokladnie w cel, bez bledu zaokraglenia
      if (wasToPos && m.mode === 'stop') m.revs = m.positionSp / this.robot.ticksPerRev;
    }

    const left = this.motor(this.robot.leftPort), right = this.motor(this.robot.rightPort);
    const slip = this.robot.slip / 100;
    const vl = left.omega * R * (slip ? 1 + gauss() * slip : 1);
    const vr = right.omega * R * (slip ? 1 + gauss() * slip : 1);
    const v = (vl + vr) / 2, w = (vr - vl) / L;
    this.v = (left.omega + right.omega) * R / 2;
    this.w = (right.omega - left.omega) * R / L;

    let { x, y, theta } = this;
    if (Math.abs(w) < 1e-9) {
      x += v * Math.cos(theta) * dt;
      y += v * Math.sin(theta) * dt;
    } else {
      const dth = w * dt;
      x += ((2 * v) / w) * Math.cos(theta + dth / 2) * Math.sin(dth / 2);
      y += ((2 * v) / w) * Math.sin(theta + dth / 2) * Math.sin(dth / 2);
      theta += dth;
    }

    const blocked = this.hitsSolid(this.bodyPolygon(x, y, theta));
    if (blocked) {
      if (!this.colliding) this.collisions++;
      this.colliding = true;
      this.v = 0;
      this.w = 0;
    } else {
      this.colliding = false;
      this.pathLength += Math.hypot(x - this.x, y - this.y);
      this.thetaUnwrapped += theta - this.theta;
      this.x = x;
      this.y = y;
      this.theta = Math.atan2(Math.sin(theta), Math.cos(theta));
    }
    this.t += dt;
  }

  step(dt: number) {
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(SUBSTEP, left);
      this.substep(h);
      left -= h;
    }
    this.sensorCache.clear();
  }

  // ------------------------------------------------------------- czujniki

  sensorConfig(port: string): SensorConfig | undefined {
    return this.robot.sensors.find(s => s.port === port);
  }

  private sensorPose(s: SensorConfig) {
    const c = Math.cos(this.theta), sn = Math.sin(this.theta);
    return {
      x: this.x + s.x * c - s.y * sn,
      y: this.y + s.x * sn + s.y * c,
      a: this.theta + s.angle * DEG,
    };
  }

  private rangeDistance(s: SensorConfig): number | null {
    const spec = SENSOR_SPECS[s.type];
    const p = this.sensorPose(s);
    const n = 7;
    let best: number | null = null;
    for (let i = 0; i < n; i++) {
      const a = p.a + (i / (n - 1) - 0.5) * spec.cone * DEG;
      const d = { x: Math.cos(a), y: Math.sin(a) };
      for (const sol of this.solids) {
        const t = rayPolygon(p, d, sol.poly);
        if (t !== null && t <= spec.range && (best === null || t < best)) best = t;
      }
    }
    return best;
  }

  readSensor(port: string): SensorTelemetry | null {
    const cached = this.sensorCache.get(port);
    if (cached) return cached;
    const s = this.sensorConfig(port);
    if (!s) return null;
    let r: SensorTelemetry;
    switch (s.type) {
      case 'ir': {
        const d = this.rangeDistance(s);
        const dist = d ?? SENSOR_SPECS.ir.range;
        r = { port, type: 'ir', value: Math.min(100, Math.round(dist / 0.7)), unit: '%', distance: dist, hit: d !== null };
        break;
      }
      case 'us': {
        const d = this.rangeDistance(s);
        const dist = d ?? SENSOR_SPECS.us.range;
        r = { port, type: 'us', value: Math.round(Math.min(255, dist) * 10) / 10, unit: 'cm', distance: dist, hit: d !== null };
        break;
      }
      case 'color': {
        // plamka swiatla ~2 cm: odczyt plynnie spada, gdy czujnik wjezdza na tasme
        // kazdy punkt plamki: kolor najwyzszej warstwy pod nim albo biala podloga
        const p = this.sensorPose(s);
        let sum = 0;
        const votes = new Map<number, number>();
        for (const q of COLOR_SPOT) {
          const pt = { x: p.x + q.x, y: p.y + q.y };
          let c: ColorId | null = null;
          for (let i = this.floors.length - 1; i >= 0; i--) {
            if (pointInPolygon(pt, this.floors[i].poly)) { c = this.floors[i].color; break; }
          }
          sum += c ? COLORS[c].reflect : FLOOR_REFLECT;
          const code = c ? COLORS[c].code : 6;
          votes.set(code, (votes.get(code) ?? 0) + 1);
        }
        const colorCode = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
        r = { port, type: 'color', value: Math.round(sum / COLOR_SPOT.length), unit: '%', colorCode };
        break;
      }
      case 'gyro':
        r = { port, type: 'gyro', value: -Math.round(this.thetaUnwrapped / DEG), unit: '°' };
        break;
      case 'touch':
        r = { port, type: 'touch', value: this.colliding ? 1 : 0, unit: '' };
        break;
    }
    this.sensorCache.set(port, r);
    return r;
  }

  /** Kod koloru pod czujnikiem (0 brak, 1 czarny ... 6 bialy, 7 brazowy). */
  colorCode(port: string): number {
    return this.readSensor(port)?.colorCode ?? 0;
  }

  snapshot(): SimSnapshot {
    const motors: MotorTelemetry[] = [...this.motors.values()].map(m => ({
      port: m.port,
      mode: m.mode,
      command: m.mode === 'direct' ? m.dutyCycleSp : m.mode === 'stop' ? 0 : m.speedSp,
      omega: m.omega,
      rpm: (m.omega * 60) / (2 * Math.PI),
      position: Math.trunc(m.revs * this.robot.ticksPerRev),
    }));
    const sensors = this.robot.sensors
      .map(s => this.readSensor(s.port))
      .filter((s): s is SensorTelemetry => s !== null);
    // predkosci z aktualnych obrotow kol (po stop() od razu 0)
    const R = this.robot.wheelRadius, L = this.robot.wheelBase;
    const wl = this.motor(this.robot.leftPort).omega, wr = this.motor(this.robot.rightPort).omega;
    const v = this.colliding ? 0 : ((wl + wr) * R) / 2;
    const w = this.colliding ? 0 : ((wr - wl) * R) / L;
    return {
      t: this.t, x: this.x, y: this.y, theta: this.theta, v, w,
      motors, sensors, colliding: this.colliding, collisions: this.collisions, pathLength: this.pathLength,
    };
  }
}
