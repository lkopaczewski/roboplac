// Panel parametrow robota na zywo: pozycja, ruch, silniki, czujniki,
// podglad zmiennych programu, wykresy i wynik przebiegu.
import type { RobotConfig, SimSnapshot } from '../engine/types';
import { COLORS, SENSOR_SPECS } from '../engine/types';

const COLOR_PL = ['brak', ...Object.values(COLORS).map(c => c.label.toLowerCase())];
import { LineChart, fmt, type Series } from './chart';
import { store } from './store';
import { icons } from './icons';

const RAD = 180 / Math.PI;

type ChartTab = 'ruch' | 'moc' | 'czujniki';

export interface RunSummary {
  status: string;
  time: number;
  x: number; y: number; theta: number;
  path: number;
  collisions: number;
  goal?: { label: string; dist: number; inside: boolean };
  note?: string;
}

export class Telemetry {
  private el: HTMLElement;
  private lastDom = 0;
  private chart!: LineChart;
  private tab: ChartTab = 'ruch';
  private watchValues: string[] = [];
  private refs: Record<string, HTMLElement> = {};

  constructor(el: HTMLElement) {
    this.el = el;
    this.build();
  }

  private colors() {
    const cs = getComputedStyle(document.documentElement);
    return [1, 2, 3, 4].map(i => cs.getPropertyValue(`--series-${i}`).trim());
  }

  private seriesFor(tab: ChartTab, robot: RobotConfig): Series[] {
    const c = this.colors();
    if (tab === 'ruch') return [
      { name: 'v', unit: 'cm/s', color: c[0] },
      { name: 'ω', unit: '°/s', color: c[1] },
    ];
    if (tab === 'moc') return [
      { name: `L (${robot.leftPort})`, unit: '%', color: c[0] },
      { name: `P (${robot.rightPort})`, unit: '%', color: c[1] },
    ];
    return robot.sensors
      .filter(s => s.type === 'ir' || s.type === 'us' || s.type === 'color' || s.type === 'gyro')
      .slice(0, 4)
      .map((s, i) => ({ name: s.port, unit: s.type === 'us' ? 'cm' : s.type === 'gyro' ? '°' : '%', color: c[i] }));
  }

  private build() {
    this.el.innerHTML = `
      <div class="tele-head">
        <div class="tele-time"><span data-ref="time">0.00</span><small>s</small></div>
        <div class="tele-badges" data-ref="badges"></div>
      </div>
      <section class="card">
        <h3>Pozycja <small class="muted">rzeczywista</small></h3>
        <div class="stats">
          <div><span>x</span><b data-ref="x">–</b><em>cm</em></div>
          <div><span>y</span><b data-ref="y">–</b><em>cm</em></div>
          <div><span>φ</span><b data-ref="phi">–</b><em>°</em></div>
          <div><span>v</span><b data-ref="v">–</b><em>cm/s</em></div>
          <div><span>ω</span><b data-ref="w">–</b><em>°/s</em></div>
          <div><span>droga</span><b data-ref="path">–</b><em>cm</em></div>
        </div>
      </section>
      <section class="card">
        <h3>Silniki</h3>
        <div data-ref="motors" class="rows"></div>
      </section>
      <section class="card">
        <h3>Czujniki</h3>
        <div data-ref="sensors" class="rows"></div>
      </section>
      <section class="card">
        <h3>Zmienne programu <small class="muted">wyrażenia Pythona</small></h3>
        <div data-ref="watch" class="watch"></div>
        <form data-ref="watchForm" class="watch-add">
          <input type="text" placeholder="np. robot.x albo error" spellcheck="false" autocomplete="off">
          <button class="icon-btn" type="submit" title="Dodaj">${icons.plus}</button>
        </form>
      </section>
      <section class="card chart-card">
        <div class="chart-tabs" data-ref="tabs">
          <button data-tab="ruch" class="active">Ruch</button>
          <button data-tab="moc">Moc silników</button>
          <button data-tab="czujniki">Czujniki</button>
        </div>
        <canvas data-ref="chart"></canvas>
        <div class="chart-legend" data-ref="legend"></div>
      </section>
      <section class="card result hidden" data-ref="result"></section>
    `;
    for (const n of this.el.querySelectorAll<HTMLElement>('[data-ref]')) this.refs[n.dataset.ref!] = n;
    this.chart = new LineChart(this.refs.chart as HTMLCanvasElement, this.refs.legend, this.seriesFor('ruch', store.robot));

    this.refs.tabs.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      this.tab = b.dataset.tab as ChartTab;
      for (const x of this.refs.tabs.querySelectorAll('button')) x.classList.toggle('active', x === b);
      this.chart.setSeries(this.seriesFor(this.tab, store.robot));
    });

    this.refs.watchForm.addEventListener('submit', e => {
      e.preventDefault();
      const input = this.refs.watchForm.querySelector('input')!;
      const v = input.value.trim();
      if (!v) return;
      store.watch.push(v);
      input.value = '';
      this.onWatchChanged();
      store.emit();
    });
    this.renderWatch();
    this.renderStatic(store.robot);
  }

  onWatchChanged: () => void = () => {};

  private renderWatch() {
    const w = this.refs.watch;
    w.innerHTML = '';
    if (!store.watch.length) w.innerHTML = '<p class="muted">Dodaj wyrażenie, np. <code>robot.phi</code>.</p>';
    store.watch.forEach((expr, i) => {
      const row = document.createElement('div');
      row.className = 'watch-row';
      const val = this.watchValues[i];
      const err = val?.startsWith('! ');
      row.innerHTML = `<code>${esc(expr)}</code><b class="${err ? 'err' : ''}" title="${esc(val ?? '')}">${esc(val === undefined ? '–' : err ? val.slice(2).split(':')[0] : val)}</b>`;
      const rm = document.createElement('button');
      rm.className = 'icon-btn tiny';
      rm.title = 'Usuń';
      rm.innerHTML = icons.close;
      rm.addEventListener('click', () => {
        store.watch.splice(i, 1);
        this.watchValues.splice(i, 1);
        this.renderWatch();
        this.onWatchChanged();
        store.emit();
      });
      row.append(rm);
      w.append(row);
    });
  }

  setWatchValues(values: string[]) {
    this.watchValues = values;
    this.renderWatch();
  }

  /** Wiersze silnikow i czujnikow (struktura zalezna od konfiguracji robota). */
  renderStatic(robot: RobotConfig) {
    this.refs.motors.innerHTML = [robot.leftPort, robot.rightPort].map((p, i) => `
      <div class="row" data-motor="${p}">
        <div class="row-label"><b>${i ? 'Prawy' : 'Lewy'}</b><small>${p}</small></div>
        <div class="bar bipolar"><i></i></div>
        <div class="row-vals"><b data-v="cmd">0</b><small data-v="rpm">0 RPM · enc 0</small></div>
      </div>`).join('');
    this.refs.sensors.innerHTML = robot.sensors.length ? robot.sensors.map(s => `
      <div class="row" data-sensor="${s.port}">
        <div class="row-label"><b>${s.port}</b><small>${SENSOR_SPECS[s.type].label}</small></div>
        <div class="bar"><i></i></div>
        <div class="row-vals"><b data-v="val">–</b><small data-v="unit"></small></div>
      </div>`).join('') : '<p class="muted">Robot nie ma czujników.</p>';
    if (this.chart) this.chart.setSeries(this.seriesFor(this.tab, robot));
  }

  clear() {
    this.chart.clear();
    for (const k of ['x', 'y', 'phi', 'v', 'w', 'path']) this.refs[k].textContent = '–';
    this.refs.time.textContent = '0.00';
    this.renderStatic(store.robot);
    this.setBadges('');
    this.refs.result.classList.add('hidden');
    this.watchValues = [];
    this.renderWatch();
  }

  setBadges(html: string) {
    this.refs.badges.innerHTML = html;
  }

  update(s: SimSnapshot, robot: RobotConfig, force = false) {
    // wykres: kazda klatka
    const motor = (p: string) => s.motors.find(m => m.port === p);
    if (this.tab === 'ruch') this.chart.push(s.t, [s.v, s.w * RAD]);
    else if (this.tab === 'moc') {
      const duty = (p: string) => {
        const m = motor(p);
        return m ? (m.omega / ((robot.maxRpm * 2 * Math.PI) / 60)) * 100 : 0;
      };
      this.chart.push(s.t, [duty(robot.leftPort), duty(robot.rightPort)]);
    } else {
      const ids = this.chart.series.map(x => x.name);
      this.chart.push(s.t, ids.map(id => s.sensors.find(x => x.port === id)?.value ?? 0));
    }

    const now = performance.now();
    if (!force && now - this.lastDom < 66) return;
    this.lastDom = now;
    const r = this.refs;
    r.time.textContent = s.t.toFixed(2);
    r.x.textContent = s.x.toFixed(1);
    r.y.textContent = s.y.toFixed(1);
    r.phi.textContent = (s.theta * RAD).toFixed(1);
    r.v.textContent = fmt(s.v);
    r.w.textContent = fmt(s.w * RAD);
    r.path.textContent = s.pathLength.toFixed(0);

    const maxOmega = (robot.maxRpm * 2 * Math.PI) / 60;
    for (const row of r.motors.querySelectorAll<HTMLElement>('[data-motor]')) {
      const m = motor(row.dataset.motor!);
      const pct = m ? (m.omega / maxOmega) * 100 : 0;
      const bar = row.querySelector<HTMLElement>('.bar i')!;
      bar.style.left = pct >= 0 ? '50%' : `${50 + pct / 2}%`;
      bar.style.width = `${Math.abs(pct) / 2}%`;
      row.querySelector('[data-v="cmd"]')!.textContent = m
        ? m.mode === 'direct' ? `${m.command}%` : m.mode === 'stop' ? 'stop' : `${m.command}°/s`
        : '–';
      row.querySelector('[data-v="rpm"]')!.textContent = m ? `${m.rpm.toFixed(0)} RPM · enc ${m.position}` : '';
    }
    for (const row of r.sensors.querySelectorAll<HTMLElement>('[data-sensor]')) {
      const v = s.sensors.find(x => x.port === row.dataset.sensor);
      if (!v) continue;
      const max = v.type === 'us' ? 255 : v.type === 'gyro' ? 360 : v.type === 'touch' ? 1 : 100;
      const bar = row.querySelector<HTMLElement>('.bar i')!;
      bar.style.width = `${Math.min(100, (Math.abs(v.value) / max) * 100)}%`;
      bar.classList.toggle('hot', !!v.hit);
      row.querySelector('[data-v="val"]')!.textContent = v.type === 'us' ? v.value.toFixed(1) : String(v.value);
      row.querySelector('[data-v="unit"]')!.textContent =
        v.type === 'ir' ? `≈ ${(v.value * 0.7).toFixed(0)} cm`
          : v.type === 'us' ? 'cm' : v.type === 'color' ? `% · ${COLOR_PL[v.colorCode ?? 0]}` : v.type === 'gyro' ? '° (zgodnie z zegarem)' : 'wciśnięty';
    }
  }

  showResult(r: RunSummary, exports: { icon: string; label: string; title: string; run: () => void }[] = []) {
    const el = this.refs.result;
    el.classList.remove('hidden');
    const goal = r.goal
      ? `<div class="res-goal ${r.goal.inside ? 'ok' : 'bad'}">
           ${r.goal.inside ? icons.check : icons.close}
           <span>${r.goal.inside ? `Robot stoi w boksie „${esc(r.goal.label)}”` : `Poza boksem „${esc(r.goal.label)}”`}</span>
           <b>${r.goal.dist.toFixed(1)} cm</b><small>od środka</small>
         </div>` : '';
    el.innerHTML = `
      <h3>Wynik przebiegu <small class="muted">${esc(r.status)}</small></h3>
      ${goal}
      <div class="stats">
        <div><span>czas</span><b>${r.time.toFixed(2)}</b><em>s</em></div>
        <div><span>droga</span><b>${r.path.toFixed(0)}</b><em>cm</em></div>
        <div><span>kolizje</span><b>${r.collisions}</b><em></em></div>
        <div><span>x</span><b>${r.x.toFixed(1)}</b><em>cm</em></div>
        <div><span>y</span><b>${r.y.toFixed(1)}</b><em>cm</em></div>
        <div><span>φ</span><b>${(r.theta * RAD).toFixed(1)}</b><em>°</em></div>
      </div>
      ${r.note ? `<p class="warn-note">${esc(r.note)}</p>` : ''}
      <div class="export-row"></div>
    `;
    const row = el.querySelector('.export-row')!;
    for (const x of exports) {
      const b = document.createElement('button');
      b.className = 'btn small';
      b.title = x.title;
      b.innerHTML = `${x.icon}<span>${x.label}</span>`;
      b.addEventListener('click', x.run);
      row.append(b);
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

export function esc(s: string) {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}
