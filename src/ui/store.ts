// Stan aplikacji: plansza, robot, kod, zaznaczenie, historia (cofnij/ponow).
import type { RobotConfig, World, WorldObject } from '../engine/types';
import type { ApiVersion, UserFile } from '../engine/runner';
import { defaultRobot, templateTrack } from '../engine/world';
import START from '../examples/pusty.py?raw';

export type Selection = { kind: 'object'; id: string } | { kind: 'robot' } | null;

const KEY = 'ev3sim.v1.';

function load<T>(key: string, fallback: () => T): T {
  try {
    const s = localStorage.getItem(KEY + key);
    if (s) return JSON.parse(s) as T;
  } catch { /* brak dostepu do localStorage - domyslne */ }
  return fallback();
}

function save(key: string, value: unknown) {
  try { localStorage.setItem(KEY + key, JSON.stringify(value)); } catch { /* ignorujemy */ }
}

type Listener = () => void;

class Store {
  world: World = load('world', templateTrack);
  robot: RobotConfig = load('robot', defaultRobot);
  // pliki programu; migracja z wersji z jednym plikiem ("code")
  files: UserFile[] = load('files', () => [{ name: 'main.py', code: load('code', () => START) }]);
  main: string = load('main', () => 'main.py');
  active: string = load('active', () => 'main.py');
  breakpoints: string[] = load('breakpoints', () => []);
  api: ApiVersion = load('api', () => 'auto' as ApiVersion);
  watch: string[] = load('watch', () => ['robot.x', 'robot.y', 'robot.phi']);
  ui = load('ui', () => ({ snap: true, speed: 1, leftWidth: 0, follow: false, hintSeen: false }));
  selection: Selection = null;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners = new Set<Listener>();
  private saveTimer = 0;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.persist(), 300);
  }

  persist() {
    save('world', this.world);
    save('robot', this.robot);
    save('files', this.files);
    save('main', this.main);
    save('active', this.active);
    save('breakpoints', this.breakpoints);
    save('api', this.api);
    save('watch', this.watch);
    save('ui', this.ui);
  }

  // ---------------------------------------------------------- historia

  /** Wolane przy kazdej edycji planszy (np. czysci widok po przebiegu). */
  onEdit: () => void = () => {};

  /** Zapamietuje stan planszy przed zmiana (wolane na poczatku edycji). */
  checkpoint() {
    this.onEdit();
    this.undoStack.push(JSON.stringify(this.world));
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) return;
    this.onEdit();
    this.redoStack.push(JSON.stringify(this.world));
    this.world = JSON.parse(s);
    this.fixSelection();
    this.emit();
  }

  redo() {
    const s = this.redoStack.pop();
    if (!s) return;
    this.onEdit();
    this.undoStack.push(JSON.stringify(this.world));
    this.world = JSON.parse(s);
    this.fixSelection();
    this.emit();
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  private fixSelection() {
    const sel = this.selection;
    if (sel?.kind === 'object' && !this.world.objects.some(o => o.id === sel.id)) this.selection = null;
  }

  // ---------------------------------------------------------- plansza

  setWorld(w: World) {
    this.checkpoint();
    this.world = w;
    this.selection = null;
    this.emit();
  }

  object(id: string): WorldObject | undefined {
    return this.world.objects.find(o => o.id === id);
  }

  get selectedObject(): WorldObject | undefined {
    return this.selection?.kind === 'object' ? this.object(this.selection.id) : undefined;
  }

  select(sel: Selection) {
    this.selection = sel;
    this.emit();
  }

  addObject(o: WorldObject) {
    this.checkpoint();
    this.world.objects.push(o);
    this.selection = { kind: 'object', id: o.id };
    this.emit();
  }

  deleteSelected() {
    const o = this.selectedObject;
    if (!o) return;
    this.checkpoint();
    this.world.objects = this.world.objects.filter(x => x !== o);
    this.selection = null;
    this.emit();
  }
}

export const store = new Store();
