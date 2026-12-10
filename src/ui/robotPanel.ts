// Zakladka "Robot": wymiary, silniki, czujniki.
import type { RobotConfig, SensorConfig, SensorType } from '../engine/types';
import { SENSOR_SPECS } from '../engine/types';
import { defaultRobot } from '../engine/world';
import { store } from './store';
import { icons } from './icons';
import { iconButton } from './props';

const OUT_PORTS = ['outA', 'outB', 'outC', 'outD'];
const IN_PORTS = ['in1', 'in2', 'in3', 'in4'];

export class RobotPanel {
  constructor(private el: HTMLElement) {
    this.build();
  }

  setDisabled(d: boolean) {
    this.el.classList.toggle('disabled', d);
    for (const i of this.el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button')) {
      i.disabled = d;
    }
  }

  build() {
    const r = store.robot;
    this.el.innerHTML = '';
    const changed = () => store.emit();

    const section = (title: string, desc?: string) => {
      const s = document.createElement('section');
      s.className = 'form-section';
      s.innerHTML = `<h3>${title}</h3>${desc ? `<p class="muted">${desc}</p>` : ''}`;
      this.el.append(s);
      return s;
    };

    const num = (parent: HTMLElement, label: string, unit: string, key: keyof RobotConfig, step = 0.1, min = 0, hint = '') => {
      const l = document.createElement('label');
      l.className = 'num';
      l.title = hint;
      l.innerHTML = `<span>${label}</span>`;
      const i = document.createElement('input');
      i.type = 'number';
      i.step = String(step);
      i.min = String(min);
      i.value = String(r[key]);
      i.addEventListener('input', () => {
        const v = parseFloat(i.value);
        if (Number.isFinite(v)) { (r as unknown as Record<string, number>)[key] = Math.max(min, v); changed(); }
      });
      const u = document.createElement('em');
      u.textContent = unit;
      l.append(i, u);
      parent.append(l);
    };

    const select = (label: string, options: string[], value: string, onChange: (v: string) => void) => {
      const l = document.createElement('label');
      l.className = 'num';
      l.innerHTML = `<span>${label}</span>`;
      const s = document.createElement('select');
      for (const o of options) s.add(new Option(o, o, false, o === value));
      s.addEventListener('change', () => { onChange(s.value); changed(); });
      l.append(s);
      return l;
    };

    // --- naped
    const drive = section('Napęd', 'Typowy robot EV3: R = 2,8 cm, L = 11,8 cm, N = 360.');
    const g1 = document.createElement('div');
    g1.className = 'form-grid';
    drive.append(g1);
    num(g1, 'Promień koła R', 'cm', 'wheelRadius', 0.1, 0.5);
    num(g1, 'Rozstaw kół L', 'cm', 'wheelBase', 0.1, 2);
    num(g1, 'Impulsy / obrót N', '', 'ticksPerRev', 1, 1);
    num(g1, 'Obroty przy 100%', 'RPM', 'maxRpm', 1, 1, 'Duży silnik EV3: ok. 160–175 RPM');
    g1.append(
      select('Lewy silnik', OUT_PORTS, r.leftPort, v => { r.leftPort = v; }),
      select('Prawy silnik', OUT_PORTS, r.rightPort, v => { r.rightPort = v; }),
    );

    const real = section('Realizm', 'Domyślnie 0 - robot idealny, jak w pysimiam.');
    const g2 = document.createElement('div');
    g2.className = 'form-grid';
    real.append(g2);
    num(g2, 'Bezwładność silnika τ', 's', 'motorTau', 0.01, 0, 'Stała czasowa rozpędzania (np. 0,08)');
    num(g2, 'Poślizg kół', '%', 'slip', 0.5, 0, 'Losowy poślizg - odometria zaczyna się rozjeżdżać z rzeczywistością');

    // --- czujniki
    const sens = section('Czujniki', 'Położenie w układzie robota: x do przodu, y w lewo, od osi kół [cm].');
    const list = document.createElement('div');
    list.className = 'sensor-list';
    sens.append(list);
    const renderList = () => {
      list.innerHTML = '';
      if (!r.sensors.length) list.innerHTML = '<p class="muted">Brak czujników.</p>';
      r.sensors.forEach((s, idx) => list.append(this.sensorRow(s, () => { r.sensors.splice(idx, 1); renderList(); changed(); }, changed)));
    };
    renderList();
    const add = document.createElement('button');
    add.className = 'btn small';
    add.innerHTML = `${icons.plus}<span>Dodaj czujnik</span>`;
    add.addEventListener('click', () => {
      const free = IN_PORTS.find(p => !r.sensors.some(s => s.port === p)) ?? 'in4';
      r.sensors.push({ port: free, type: 'us', x: 10, y: 0, angle: 0 });
      renderList();
      changed();
    });
    sens.append(add);

    // --- presety
    const pre = section('Gotowe konfiguracje');
    const row = document.createElement('div');
    row.className = 'btn-row';
    const preset = (label: string, make: () => RobotConfig) => {
      const b = document.createElement('button');
      b.className = 'btn small';
      b.textContent = label;
      b.addEventListener('click', () => { store.robot = make(); this.build(); changed(); });
      row.append(b);
    };
    preset('EV3: IR + US + IR', defaultRobot);
    preset('Bez czujników', () => ({ ...defaultRobot(), sensors: [] }));
    preset('Z czujnikiem koloru', () => ({
      ...defaultRobot(),
      sensors: [...defaultRobot().sensors, { port: 'in4', type: 'color', x: 9, y: 0, angle: 0 }],
    }));
    pre.append(row);
  }

  private sensorRow(s: SensorConfig, remove: () => void, changed: () => void) {
    const row = document.createElement('div');
    row.className = 'sensor-row';
    const port = document.createElement('select');
    for (const p of IN_PORTS) port.add(new Option(p, p, false, p === s.port));
    port.addEventListener('change', () => { s.port = port.value; changed(); });
    const type = document.createElement('select');
    for (const t of Object.keys(SENSOR_SPECS) as SensorType[]) type.add(new Option(SENSOR_SPECS[t].label, t, false, t === s.type));
    type.addEventListener('change', () => { s.type = type.value as SensorType; changed(); });
    const n = (key: 'x' | 'y' | 'angle', label: string) => {
      const l = document.createElement('label');
      l.className = 'mini';
      l.innerHTML = `<span>${label}</span>`;
      const i = document.createElement('input');
      i.type = 'number';
      i.step = key === 'angle' ? '5' : '0.5';
      i.value = String(s[key]);
      i.addEventListener('input', () => { const v = parseFloat(i.value); if (Number.isFinite(v)) { s[key] = v; changed(); } });
      l.append(i);
      return l;
    };
    const top = document.createElement('div');
    top.className = 'sensor-top';
    top.append(port, type, iconButton(icons.trash, 'Usuń czujnik', remove, 'danger'));
    const bottom = document.createElement('div');
    bottom.className = 'sensor-bottom';
    bottom.append(n('x', 'x'), n('y', 'y'), n('angle', 'kąt°'));
    row.append(top, bottom);
    return row;
  }
}
