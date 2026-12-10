// Prosty wykres liniowy na canvasie (ostatnie N sekund, autoskalowanie).
export interface Series { name: string; unit: string; color: string }

export class LineChart {
  private t: number[] = [];
  private data: number[][];
  private ctx: CanvasRenderingContext2D;
  private dirty = true;
  windowSec = 20;

  constructor(private canvas: HTMLCanvasElement, private legend: HTMLElement, public series: Series[]) {
    this.ctx = canvas.getContext('2d')!;
    this.data = series.map(() => []);
    new ResizeObserver(() => { this.dirty = true; }).observe(canvas);
    const loop = () => {
      if (this.dirty && canvas.isConnected && canvas.offsetParent !== null) { this.dirty = false; this.draw(); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    this.renderLegend();
  }

  setSeries(series: Series[]) {
    this.series = series;
    this.clear();
  }

  clear() {
    this.t = [];
    this.data = this.series.map(() => []);
    this.dirty = true;
    this.renderLegend();
  }

  push(t: number, values: number[]) {
    if (this.t.length && t < this.t[this.t.length - 1]) this.clear();
    this.t.push(t);
    values.forEach((v, i) => this.data[i]?.push(v));
    const cut = t - this.windowSec * 1.5;
    let drop = 0;
    while (drop < this.t.length && this.t[drop] < cut) drop++;
    if (drop > 200) {
      this.t.splice(0, drop);
      this.data.forEach(d => d.splice(0, drop));
    }
    this.dirty = true;
    this.renderLegend();
  }

  private renderLegend() {
    this.legend.innerHTML = this.series.map((s, i) => {
      const arr = this.data[i] ?? [];
      const v = arr.length ? arr[arr.length - 1] : null;
      return `<span><i style="background:${s.color}"></i>${s.name} <b>${v === null ? '–' : fmt(v)}</b> ${s.unit}</span>`;
    }).join('');
  }

  private draw() {
    const c = this.canvas, ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cs = getComputedStyle(document.documentElement);
    const grid = cs.getPropertyValue('--border').trim();
    const muted = cs.getPropertyValue('--text-muted').trim();

    const tEnd = this.t.length ? this.t[this.t.length - 1] : 0;
    const t0 = Math.max(0, tEnd - this.windowSec), t1 = Math.max(this.windowSec, tEnd);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < this.t.length; i++) {
      if (this.t[i] < t0) continue;
      for (const d of this.data) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    if (!Number.isFinite(lo)) { lo = -1; hi = 1; }
    if (lo > 0) lo = 0;
    if (hi < 0) hi = 0;
    if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.1;
    lo -= pad; hi += pad;

    const L = 34, R = 6, T = 6, B = 16;
    const X = (t: number) => L + ((t - t0) / (t1 - t0)) * (w - L - R);
    const Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);

    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = muted;
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of ticks(lo, hi, 4)) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(w - R, y); ctx.stroke();
      ctx.fillText(fmt(v), L - 4, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const s of ticks(t0, t1, 5)) ctx.fillText(`${fmt(s)}s`, X(s), h - B + 3);

    this.series.forEach((s, si) => {
      const d = this.data[si];
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < this.t.length; i++) {
        if (this.t[i] < t0) continue;
        const x = X(this.t[i]), y = Y(d[i]);
        if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; }
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
    });
  }
}

function ticks(lo: number, hi: number, n: number): number[] {
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  return out;
}

export function fmt(v: number): string {
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
}
