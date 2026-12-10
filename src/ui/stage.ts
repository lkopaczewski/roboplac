// Plansza: canvas, kamera, petla rysowania i caly edytor drag & drop.
import type { ObjectKind, SensorTelemetry, Vec, WorldObject } from '../engine/types';
import { DEG, pointInPolygon, transform } from '../engine/geometry';
import { ROBOT_BODY, makeObject, newId } from '../engine/world';
import { Simulation } from '../engine/physics';
import { store } from './store';
import {
  Camera, HANDLE, canResize, handlesFor, hitObject, localBox, refreshTheme, render,
  robotRotateHandle, toLocal, worldBounds,
} from './view';

type Drag =
  | { type: 'pan'; sx: number; sy: number; cx: number; cy: number; moved: boolean; hit: boolean }
  | { type: 'move'; id: string; off: Vec; moved: boolean }
  | { type: 'resize'; id: string; hx: number; hy: number; anchor: Vec }
  | { type: 'rotate'; id: string | 'robot' }
  | { type: 'robot'; off: Vec; moved: boolean }
  | { type: 'palette'; kind: ObjectKind; sx: number; sy: number; moved: boolean };

export class Stage {
  cam = new Camera();
  private ctx: CanvasRenderingContext2D;
  private drag: Drag | null = null;
  private hovered: WorldObject | 'robot' | null = null;
  private ghost: WorldObject | null = null;
  private ghostChip: HTMLElement;
  private dirty = true;
  private preview: Simulation | null = null;
  private previewKey = '';

  // stan symulacji (z workera)
  running = false;
  pose: { x: number; y: number; theta: number } | null = null;
  sensors: SensorTelemetry[] = [];
  colliding = false;
  trail = new Float32Array(20000);
  trailLen = 0;

  onCursor: (p: Vec | null) => void = () => {};
  onRunCleared: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    this.ghostChip = document.createElement('div');
    this.ghostChip.className = 'drag-chip';
    document.body.appendChild(this.ghostChip);

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    store.subscribe(() => this.invalidate());
    store.onEdit = () => { if (!this.running && this.pose) { this.resetRun(); this.onRunCleared(); } };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      refreshTheme();
      this.invalidate();
    });

    canvas.addEventListener('pointerdown', e => this.onDown(e));
    window.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointerup', e => this.onUp(e));
    canvas.addEventListener('pointerleave', () => {
      this.onCursor(null);
      if (this.hovered) { this.hovered = null; this.invalidate(); }
    });
    canvas.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    canvas.addEventListener('dblclick', e => this.onDouble(e));
    window.addEventListener('keydown', e => this.onKey(e));

    const loop = () => {
      if (this.dirty) {
        this.dirty = false;
        this.draw();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  invalidate() { this.dirty = true; }

  private resize() {
    const r = this.host.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const first = this.cam.w <= 1;
    this.cam.w = Math.max(1, r.width);
    this.cam.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.cam.w * dpr);
    this.canvas.height = Math.round(this.cam.h * dpr);
    this.canvas.style.width = `${this.cam.w}px`;
    this.canvas.style.height = `${this.cam.h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (first && r.width > 1) this.fit();
    this.invalidate();
  }

  fit() {
    this.cam.fit(worldBounds(store.world));
    this.invalidate();
  }

  zoom(factor: number) {
    this.cam.zoomAt(this.cam.w / 2, this.cam.h / 2, factor);
    this.invalidate();
  }

  resetRun() {
    this.pose = null;
    this.sensors = [];
    this.colliding = false;
    this.trailLen = 0;
    this.invalidate();
  }

  addTrail(pts: number[]) {
    if (this.trailLen + pts.length > this.trail.length) {
      const bigger = new Float32Array(this.trail.length * 2);
      bigger.set(this.trail);
      this.trail = bigger;
    }
    this.trail.set(pts, this.trailLen);
    this.trailLen += pts.length;
  }

  /** Podglad czujnikow w pozycji startowej (bez uruchamiania programu). */
  private previewSensors(): SensorTelemetry[] {
    const key = JSON.stringify([store.world, store.robot]);
    if (key !== this.previewKey) {
      this.previewKey = key;
      this.preview = new Simulation(structuredClone(store.world), structuredClone(store.robot));
    }
    return this.preview!.snapshot().sensors;
  }

  private draw() {
    const w = store.world;
    const sel = store.selection;
    const pose = this.pose ?? { x: w.start.x, y: w.start.y, theta: w.start.theta * DEG };
    if (this.running && store.ui.follow && this.pose) {
      this.cam.cx = this.pose.x;
      this.cam.cy = this.pose.y;
    }
    render(this.ctx, this.cam, {
      world: w,
      robot: store.robot,
      pose,
      sensors: this.pose ? this.sensors : this.previewSensors(),
      trail: this.trail,
      trailLen: this.trailLen,
      selected: sel?.kind === 'robot' ? 'robot' : store.selectedObject ?? null,
      hovered: this.hovered,
      ghost: this.ghost,
      running: this.running,
      colliding: this.colliding,
      start: w.start,
      showStartGhost: !!this.pose,
    });
  }

  // ------------------------------------------------------------ pomocnicze

  private get locked() { return this.running; }

  private point(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { sx, sy, w: this.cam.toWorld(sx, sy), inside: sx >= 0 && sy >= 0 && sx <= r.width && sy <= r.height };
  }

  private snap(v: number, e: { altKey: boolean }, step = 5) {
    return store.ui.snap && !e.altKey ? Math.round(v / step) * step : Math.round(v * 10) / 10;
  }

  private near(a: Vec, b: Vec) {
    const sa = this.cam.toScreen(a.x, a.y), sb = this.cam.toScreen(b.x, b.y);
    return Math.hypot(sa.x - sb.x, sa.y - sb.y) <= HANDLE;
  }

  private robotHit(p: Vec) {
    const s = store.world.start;
    return pointInPolygon(p, transform(ROBOT_BODY, s.x, s.y, s.theta * DEG));
  }

  private cursorFor(e: PointerEvent) {
    const { w } = this.point(e);
    const h = this.handleAt(w);
    if (h === 'rotate') return 'grab';
    if (h) {
      const o = store.selectedObject!;
      const ang = Math.atan2(h.hy, h.hx) + o.rot * DEG;
      const deg = ((ang / DEG) % 180 + 180) % 180;
      return ['ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'][Math.round(deg / 45) % 4];
    }
    if (!this.locked && (this.robotHit(w) || hitObject(store.world, w, this.cam))) return 'move';
    return 'default';
  }

  private handleAt(p: Vec): { hx: number; hy: number } | 'rotate' | null {
    if (this.locked) return null;
    const sel = store.selection;
    if (sel?.kind === 'robot') {
      return this.near(p, robotRotateHandle(store.world.start, this.cam)) ? 'rotate' : null;
    }
    const o = store.selectedObject;
    if (!o) return null;
    const hs = handlesFor(o, this.cam);
    if (this.near(p, hs.rotate)) return 'rotate';
    for (const h of hs.resize) if (this.near(p, h.p)) return { hx: h.sx, hy: h.sy };
    return null;
  }

  // ------------------------------------------------------------ zdarzenia

  /** Start przeciagania z palety (wolane z paska narzedzi). */
  startPaletteDrag(kind: ObjectKind, e: PointerEvent) {
    if (this.locked) return;
    e.preventDefault();
    this.drag = { type: 'palette', kind, sx: e.clientX, sy: e.clientY, moved: false };
    this.ghostChip.textContent = (e.currentTarget as HTMLElement).dataset.label ?? '';
  }

  private onDown(e: PointerEvent) {
    if (e.button === 1 || e.button === 2) {
      this.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, cx: this.cam.cx, cy: this.cam.cy, moved: false, hit: false };
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    this.canvas.focus();
    const { w } = this.point(e);
    const h = this.handleAt(w);
    if (h === 'rotate') {
      store.checkpoint();
      this.drag = { type: 'rotate', id: store.selection?.kind === 'robot' ? 'robot' : store.selectedObject!.id };
    } else if (h) {
      const o = store.selectedObject!;
      const b = localBox(o);
      const ax = h.hx < 0 ? b.x1 : h.hx > 0 ? b.x0 : (b.x0 + b.x1) / 2;
      const ay = h.hy < 0 ? b.y1 : h.hy > 0 ? b.y0 : (b.y0 + b.y1) / 2;
      store.checkpoint();
      this.drag = { type: 'resize', id: o.id, hx: h.hx, hy: h.hy, anchor: transform([{ x: ax, y: ay }], o.x, o.y, o.rot * DEG)[0] };
    } else if (!this.locked && this.robotHit(w)) {
      store.select({ kind: 'robot' });
      const s = store.world.start;
      this.drag = { type: 'robot', off: { x: w.x - s.x, y: w.y - s.y }, moved: false };
    } else {
      const o = this.locked ? null : hitObject(store.world, w, this.cam);
      if (o) {
        store.select({ kind: 'object', id: o.id });
        this.drag = { type: 'move', id: o.id, off: { x: w.x - o.x, y: w.y - o.y }, moved: false };
      } else {
        this.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, cx: this.cam.cx, cy: this.cam.cy, moved: false, hit: false };
        this.canvas.classList.add('panning');
      }
    }
    this.canvas.setPointerCapture(e.pointerId);
  }

  private onMove(e: PointerEvent) {
    const pt = this.point(e);
    if (pt.inside) this.onCursor(pt.w);
    const d = this.drag;
    if (!d) {
      if (pt.inside && e.target === this.canvas) {
        this.canvas.style.cursor = this.cursorFor(e);
        const hov = this.locked ? null : this.robotHit(pt.w) ? 'robot' as const : hitObject(store.world, pt.w, this.cam);
        if (hov !== this.hovered) { this.hovered = hov; this.invalidate(); }
      }
      return;
    }
    switch (d.type) {
      case 'pan': {
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        this.cam.cx = d.cx - dx / this.cam.scale;
        this.cam.cy = d.cy + dy / this.cam.scale;
        break;
      }
      case 'move': {
        const o = store.object(d.id);
        if (!o) break;
        if (!d.moved) { store.checkpoint(); d.moved = true; }
        o.x = this.snap(pt.w.x - d.off.x, e);
        o.y = this.snap(pt.w.y - d.off.y, e);
        store.emit();
        break;
      }
      case 'robot': {
        const s = store.world.start;
        if (!d.moved) { store.checkpoint(); d.moved = true; }
        s.x = this.snap(pt.w.x - d.off.x, e);
        s.y = this.snap(pt.w.y - d.off.y, e);
        store.emit();
        break;
      }
      case 'rotate': {
        const target = d.id === 'robot' ? store.world.start : store.object(d.id);
        if (!target) break;
        const cx = target.x, cy = target.y;
        let ang = Math.atan2(pt.w.y - cy, pt.w.x - cx) / DEG;
        if (d.id !== 'robot') ang -= 90;  // uchwyt obiektu jest "nad" nim
        ang = store.ui.snap && !e.altKey ? Math.round(ang / 15) * 15 : Math.round(ang);
        ang = ((ang + 180) % 360 + 360) % 360 - 180;
        if (d.id === 'robot') store.world.start.theta = ang;
        else (target as WorldObject).rot = ang;
        this.canvas.style.cursor = 'grabbing';
        store.emit();
        break;
      }
      case 'resize': {
        const o = store.object(d.id);
        if (!o) break;
        const a = o.rot * DEG;
        const anchorL = { x: 0, y: 0 };
        const pl = toLocal({ x: d.anchor.x, y: d.anchor.y, rot: o.rot }, pt.w);
        let w = o.w, h = o.h;
        if (d.hx !== 0) w = Math.max(2, this.snap(Math.abs(pl.x), e, 1));
        if (d.hy !== 0) h = Math.max(2, this.snap(Math.abs(pl.y), e, 1));
        if (o.kind === 'circle' && d.hx !== 0 && d.hy !== 0 && !e.shiftKey) w = h = Math.max(w, h);
        if (e.shiftKey && d.hx !== 0 && d.hy !== 0 && o.kind !== 'circle') {
          const ratio = o.w / o.h;
          if (w / h > ratio) h = w / ratio; else w = h * ratio;
        }
        // nowy srodek: od kotwicy w strone uchwytu
        const sxDir = d.hx !== 0 ? Math.sign(pl.x || d.hx) : 0;
        const syDir = d.hy !== 0 ? Math.sign(pl.y || d.hy) : 0;
        const cl = {
          x: anchorL.x + (d.hx !== 0 ? (sxDir * w) / 2 : 0),
          y: anchorL.y + (d.hy !== 0 ? (syDir * h) / 2 : 0),
        };
        // dla uchwytow krawedziowych kotwica lezy na srodku krawedzi - srodek tylko przesuwa sie wzdluz jednej osi
        const c = transform([cl], d.anchor.x, d.anchor.y, a)[0];
        o.w = w;
        o.h = h;
        o.x = Math.round(c.x * 10) / 10;
        o.y = Math.round(c.y * 10) / 10;
        store.emit();
        break;
      }
      case 'palette': {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) d.moved = true;
        if (!d.moved) break;
        if (pt.inside) {
          this.ghostChip.style.display = 'none';
          const o = this.ghost?.kind === d.kind ? this.ghost : makeObject(d.kind, 0, 0);
          o.x = this.snap(pt.w.x, e);
          o.y = this.snap(pt.w.y, e);
          this.ghost = o;
          this.canvas.style.cursor = 'copy';
        } else {
          this.ghost = null;
          this.ghostChip.style.display = 'block';
          this.ghostChip.style.left = `${e.clientX + 12}px`;
          this.ghostChip.style.top = `${e.clientY + 12}px`;
        }
        this.invalidate();
        break;
      }
    }
    this.invalidate();
  }

  private onUp(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.canvas.classList.remove('panning');
    if (this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (d.type === 'pan' && !d.moved && e.button === 0 && store.selection) store.select(null);
    if (d.type === 'palette') {
      this.ghostChip.style.display = 'none';
      const pt = this.point(e);
      if (this.ghost && pt.inside) {
        const o = this.ghost;
        o.id = newId();
        store.addObject(o);
      } else if (!d.moved) {
        // klik na palecie = dodaj na srodku widoku
        const c = this.cam.toWorld(this.cam.w / 2, this.cam.h / 2);
        const o = makeObject(d.kind, this.snap(c.x, e), this.snap(c.y, e));
        while (store.world.objects.some(x => Math.hypot(x.x - o.x, x.y - o.y) < 1)) { o.x += 10; o.y -= 10; }
        store.addObject(o);
      }
      this.ghost = null;
    }
    this.canvas.style.cursor = this.cursorFor(e);
    this.invalidate();
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const { sx, sy } = this.point(e);
    const k = e.deltaMode === 1 ? 0.05 : 0.0018;
    this.cam.zoomAt(sx, sy, Math.exp(-e.deltaY * k * (e.ctrlKey ? 4 : 1)));
    this.invalidate();
  }

  private onDouble(e: MouseEvent) {
    const { w } = this.point(e);
    const o = this.locked ? null : hitObject(store.world, w, this.cam);
    if (o && (o.kind === 'cross' || o.kind === 'bracket')) {
      const input = document.querySelector<HTMLInputElement>('#props [data-field="label"]');
      input?.focus();
      input?.select();
    }
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, .cm-editor, [contenteditable="true"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (this.locked) return;
      if (e.shiftKey) store.redo(); else store.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!this.locked) store.redo(); return; }
    if (e.key === 'f' && !mod) { this.fit(); return; }
    if (e.key === '+' || e.key === '=') { this.zoom(1.2); return; }
    if (e.key === '-') { this.zoom(1 / 1.2); return; }
    if (this.locked) return;
    const o = store.selectedObject;
    const sel = store.selection;
    if (e.key === 'Escape') { store.select(null); return; }
    if (mod && e.key.toLowerCase() === 'd' && o) {
      e.preventDefault();
      this.duplicate();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && o) { e.preventDefault(); store.deleteSelected(); return; }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && sel) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const target = sel.kind === 'robot' ? store.world.start : o!;
      store.checkpoint();
      target.x += arrows[e.key][0] * step;
      target.y += arrows[e.key][1] * step;
      store.emit();
      return;
    }
    if (e.key.toLowerCase() === 'r' && sel) {
      store.checkpoint();
      const d = e.shiftKey ? -15 : 15;
      if (sel.kind === 'robot') store.world.start.theta = norm(store.world.start.theta + d);
      else if (o) o.rot = norm(o.rot + d);
      store.emit();
    }
  }

  duplicate() {
    const o = store.selectedObject;
    if (!o) return;
    const c: WorldObject = structuredClone(o);
    c.id = newId();
    c.x += 10;
    c.y -= 10;
    store.addObject(c);
  }

  /** Prostokat zaznaczenia (z uchwytami) w pikselach okna. */
  selectionScreenRect(): DOMRect | null {
    const r = this.canvas.getBoundingClientRect();
    let pts: Vec[] = [];
    const sel = store.selection;
    if (sel?.kind === 'robot') {
      const s = store.world.start;
      pts = [{ x: s.x - 15, y: s.y - 15 }, { x: s.x + 15, y: s.y + 15 }, robotRotateHandle(s, this.cam)];
    } else {
      const o = store.selectedObject;
      if (!o) return null;
      const h = handlesFor(o, this.cam);
      pts = [...h.resize.map(x => x.p), h.rotate, { x: o.x, y: o.y }];
    }
    const sp = pts.map(p => this.cam.toScreen(p.x, p.y));
    const xs = sp.map(p => p.x), ys = sp.map(p => p.y);
    const pad = 12;
    return new DOMRect(r.left + Math.min(...xs) - pad, r.top + Math.min(...ys) - pad,
      Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad);
  }

  canResizeSelected() {
    const o = store.selectedObject;
    return !!o && canResize(o);
  }
}

function norm(a: number) {
  return ((a + 180) % 360 + 360) % 360 - 180;
}
