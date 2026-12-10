// Karta wlasciwosci zaznaczonego obiektu / pozycji startowej robota.
import type { ColorId, ObjectKind, WorldObject } from '../engine/types';
import { COLORS } from '../engine/types';
import { isSolid } from '../engine/world';
import { store } from './store';
import { icons } from './icons';

export const KIND_LABEL: Record<ObjectKind, string> = {
  rect: 'Przeszkoda',
  circle: 'Walec',
  polygon: 'Przeszkoda (wielokąt)',
  line: 'Taśma',
  cross: 'Punkt X',
  bracket: 'Boks',
  floorPolygon: 'Kształt na podłodze',
};

type Field = { key: string; label: string; unit: string; get: () => number; set: (v: number) => void; min?: number; step?: number };

function fieldsFor(o: WorldObject): Field[] {
  const f = (key: keyof WorldObject, label: string, unit: string, min?: number): Field => ({
    key: key as string, label, unit, min,
    get: () => o[key] as number,
    set: v => { (o as unknown as Record<string, number>)[key as string] = v; },
  });
  const pos = [f('x', 'X', 'cm'), f('y', 'Y', 'cm')];
  const rot = f('rot', 'Obrót', '°');
  switch (o.kind) {
    case 'circle':
      return [...pos, { key: 'd', label: 'Średnica', unit: 'cm', min: 1, get: () => o.w, set: v => { o.w = o.h = v; } }];
    case 'line':
      return [...pos, rot, f('w', 'Długość', 'cm', 1), f('h', 'Grubość', 'cm', 0.5)];
    case 'polygon':
    case 'floorPolygon':
      return [...pos, rot];
    default:
      return [...pos, rot, f('w', 'Szerokość', 'cm', 1), f('h', 'Wysokość', 'cm', 1)];
  }
}

export class PropsCard {
  private lastKey = '';

  constructor(private el: HTMLElement, private actions: { duplicate(): void; locked(): boolean; selectionRect(): DOMRect | null }) {
    store.subscribe(() => this.render());
    this.render();
  }

  render() {
    const sel = store.selection;
    const o = store.selectedObject;
    if (!sel || this.actions.locked() || (sel.kind === 'object' && !o)) {
      this.el.classList.add('hidden');
      this.lastKey = '';
      return;
    }
    this.el.classList.remove('hidden');
    const key = sel.kind === 'robot' ? 'robot' : `${o!.id}:${o!.kind}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.build();
    }
    this.sync();
    this.place();
  }

  /** Jesli karta zaslania zaznaczony obiekt - przenosimy ja na druga strone. */
  private place() {
    const sel = this.actions.selectionRect();
    if (!sel) return;
    this.el.classList.remove('alt');
    const card = this.el.getBoundingClientRect();
    const hit = !(sel.right < card.left || sel.left > card.right || sel.bottom < card.top || sel.top > card.bottom);
    if (hit) this.el.classList.add('alt');
  }

  /** Odswieza wartosci pol bez przebudowy (np. przy przeciaganiu). */
  private sync() {
    for (const input of this.el.querySelectorAll<HTMLInputElement>('input[data-field]')) {
      if (document.activeElement === input) continue;
      const v = (input as unknown as { _get?: () => number | string })._get?.();
      if (v !== undefined) input.value = typeof v === 'number' ? String(Math.round(v * 10) / 10) : v;
    }
  }

  private build() {
    const el = this.el;
    el.innerHTML = '';
    const sel = store.selection!;
    const head = document.createElement('div');
    head.className = 'props-head';
    const body = document.createElement('div');
    body.className = 'props-grid';
    el.append(head, body);

    const numberInput = (f: Field) => {
      const wrap = document.createElement('label');
      wrap.className = 'num';
      wrap.innerHTML = `<span>${f.label}</span>`;
      const input = document.createElement('input');
      input.type = 'number';
      input.step = String(f.step ?? 1);
      if (f.min !== undefined) input.min = String(f.min);
      input.dataset.field = f.key;
      (input as unknown as { _get: () => number })._get = f.get;
      input.value = String(Math.round(f.get() * 10) / 10);
      input.addEventListener('focus', () => store.checkpoint());
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        if (!Number.isFinite(v)) return;
        f.set(f.min !== undefined ? Math.max(f.min, v) : v);
        store.emit();
      });
      const unit = document.createElement('em');
      unit.textContent = f.unit;
      wrap.append(input, unit);
      return wrap;
    };

    if (sel.kind === 'robot') {
      head.innerHTML = `<span class="props-icon">${icons.robot}</span><b>Start robota</b>`;
      const s = store.world.start;
      for (const f of [
        { key: 'x', label: 'X', unit: 'cm', get: () => s.x, set: (v: number) => { s.x = v; } },
        { key: 'y', label: 'Y', unit: 'cm', get: () => s.y, set: (v: number) => { s.y = v; } },
        { key: 'theta', label: 'Kąt φ', unit: '°', get: () => s.theta, set: (v: number) => { s.theta = v; } },
      ] as Field[]) body.append(numberInput(f));
      body.append(this.directionButtons(v => { s.theta = v; }, 'Kierunek'));
      const note = document.createElement('p');
      note.className = 'props-note';
      note.textContent = 'Tu robot zaczyna każdy przebieg. Odometria w programie startuje od (0, 0, 0).';
      el.append(note);
      return;
    }

    const o = store.selectedObject!;
    head.innerHTML = `<span class="props-icon">${icons[iconFor(o.kind)]}</span><b>${KIND_LABEL[o.kind]}</b>`;
    const tools = document.createElement('div');
    tools.className = 'props-tools';
    tools.append(
      iconButton(icons.copy, 'Duplikuj (Ctrl/⌘+D)', () => this.actions.duplicate()),
      iconButton(icons.trash, 'Usuń (Delete)', () => store.deleteSelected(), 'danger'),
    );
    head.append(tools);

    if (o.kind === 'cross' || o.kind === 'bracket') {
      const wrap = document.createElement('label');
      wrap.className = 'text-field';
      wrap.innerHTML = '<span>Etykieta</span>';
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'np. Meta';
      input.dataset.field = 'label';
      (input as unknown as { _get: () => string })._get = () => o.label ?? '';
      input.value = o.label ?? '';
      input.addEventListener('focus', () => store.checkpoint());
      input.addEventListener('input', () => { o.label = input.value; store.emit(); });
      wrap.append(input);
      el.insertBefore(wrap, body);
    }
    for (const f of fieldsFor(o)) body.append(numberInput(f));
    body.append(this.colorRow(o));
    if (o.kind === 'bracket') {
      // boks otwarty w strone lokalnego +x
      body.append(this.directionButtons(v => { o.rot = v; }, 'Otwarty w'));
    }
  }

  /** Kolor: tasmy rozpoznawane przez czujnik koloru, przeszkody tylko wizualnie. */
  private colorRow(o: WorldObject) {
    const row = document.createElement('div');
    row.className = 'swatches';
    row.innerHTML = `<span>${isSolid(o) ? 'Kolor' : 'Kolor (widzi go czujnik koloru)'}</span>`;
    const add = (id: ColorId | undefined, title: string, bg?: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch' + (id ? '' : ' default') + ((o.color ?? undefined) === id ? ' on' : '');
      if (bg) b.style.background = bg;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', () => {
        store.checkpoint();
        if (id) o.color = id; else delete o.color;
        store.emit();
        for (const x of row.querySelectorAll('.swatch')) x.classList.toggle('on', x === b);
      });
      row.append(b);
    };
    if (isSolid(o)) add(undefined, 'Domyślny (szary)');
    for (const [id, c] of Object.entries(COLORS) as [ColorId, (typeof COLORS)[ColorId]][]) {
      // czarny = domyslny kolor tasmy
      const isDefaultTape = !isSolid(o) && id === 'black';
      add(isDefaultTape ? undefined : id, c.label, c.hex);
    }
    return row;
  }

  private directionButtons(set: (deg: number) => void, label: string) {
    const row = document.createElement('div');
    row.className = 'dir-row';
    row.innerHTML = `<span>${label}</span>`;
    const dirs: [string, number, string][] = [
      [icons.arrowRight, 0, 'prawo (+x)'], [icons.arrowUp, 90, 'górę (+y)'],
      [icons.arrowLeft, 180, 'lewo (−x)'], [icons.arrowDown, -90, 'dół (−y)'],
    ];
    for (const [ic, deg, title] of dirs) {
      row.append(iconButton(ic, title, () => { store.checkpoint(); set(deg); store.emit(); }));
    }
    return row;
  }
}

export function iconFor(kind: ObjectKind): keyof typeof icons {
  switch (kind) {
    case 'circle': return 'circle';
    case 'line': return 'line';
    case 'cross': return 'cross';
    case 'bracket': return 'bracket';
    default: return 'rect';
  }
}

export function iconButton(icon: string, title: string, onClick: () => void, cls = '') {
  const b = document.createElement('button');
  b.className = `icon-btn ${cls}`;
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = icon;
  b.addEventListener('click', onClick);
  return b;
}
