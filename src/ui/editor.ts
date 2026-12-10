// Edytor kodu (CodeMirror 6, Python): wiele plikow w zakladkach, punkty
// zatrzymania na marginesie, podswietlenie wykonywanej linii i linii bledu.
import { EditorView, basicSetup } from 'codemirror';
import { python } from '@codemirror/lang-python';
import {
  Compartment, EditorState, RangeSet, StateEffect, StateField, type Extension,
} from '@codemirror/state';
import { Decoration, type DecorationSet, GutterMarker, gutter, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import type { UserFile } from '../engine/runner';
import { icons } from './icons';

// ---------------------------------------------------------------- linie (blad, wykonywana)

function lineField(cls: string, clearOnEdit: boolean) {
  const set = StateEffect.define<number | null>();
  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
      deco = deco.map(tr.changes);
      for (const e of tr.effects) {
        if (!e.is(set)) continue;
        if (e.value === null || e.value < 1 || e.value > tr.state.doc.lines) deco = Decoration.none;
        else deco = Decoration.set([Decoration.line({ class: cls }).range(tr.state.doc.line(e.value).from)]);
      }
      if (clearOnEdit && tr.docChanged) deco = Decoration.none;
      return deco;
    },
    provide: f => EditorView.decorations.from(f),
  });
  return { set, field };
}

const errorLine = lineField('cm-error-line', true);
const execLine = lineField('cm-exec-line', false);

// ---------------------------------------------------------------- punkty zatrzymania

const bpEffect = StateEffect.define<{ pos: number; on: boolean }>({
  map: (v, m) => ({ pos: m.mapPos(v.pos), on: v.on }),
});

const bpMarker = new (class extends GutterMarker {
  toDOM() {
    const d = document.createElement('div');
    d.className = 'cm-bp-dot';
    return d;
  }
})();

const bpSpacer = new (class extends GutterMarker {
  toDOM() {
    const d = document.createElement('div');
    d.style.width = '9px';
    return d;
  }
})();

const bpField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(bpEffect)) continue;
      if (e.value.on) set = set.update({ add: [bpMarker.range(e.value.pos)] });
      else set = set.update({ filter: from => from !== e.value.pos });
    }
    return set;
  },
});

function hasBp(state: EditorState, pos: number) {
  let has = false;
  state.field(bpField).between(pos, pos, () => { has = true; });
  return has;
}

function bpLines(state: EditorState): number[] {
  const out: number[] = [];
  const it = state.field(bpField).iter();
  while (it.value) {
    out.push(state.doc.lineAt(it.from).number);
    it.next();
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- motyw

const theme: Extension = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--surface)', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--text-muted)', border: 'none' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--selection) !important' },
  '.cm-error-line': { backgroundColor: 'var(--danger-soft)', boxShadow: 'inset 3px 0 0 var(--danger)' },
  '.cm-exec-line': { backgroundColor: 'var(--exec-line)', boxShadow: 'inset 3px 0 0 var(--warn)' },
  '.cm-bp-gutter': { width: '16px', cursor: 'pointer' },
  '.cm-bp-gutter .cm-gutterElement': { display: 'flex', alignItems: 'center', justifyContent: 'center' },
  '.cm-bp-dot': { width: '9px', height: '9px', borderRadius: '50%', backgroundColor: 'var(--danger)' },
  '.cm-bp-gutter .cm-gutterElement:not(:has(.cm-bp-dot)):hover::after': {
    content: '""', width: '9px', height: '9px', borderRadius: '50%', backgroundColor: 'var(--danger)', opacity: '0.3',
  },
  '&.cm-focused': { outline: 'none' },
});

export const MODULE_NAME = /^[A-Za-z_][A-Za-z0-9_]*\.py$/;

export interface EditorEvents {
  onFilesChange(files: UserFile[], main: string, active: string): void;
  onBreakpointsChange(list: string[]): void;
  onToast(text: string, undo?: () => void): void;
}

export class CodeEditor {
  view: EditorView;
  private ro = new Compartment();
  private readOnly = false;
  private states = new Map<string, EditorState>();
  private order: string[] = [];
  main: string;
  active: string;
  private exec: { file: string; line: number } | null = null;

  constructor(parent: HTMLElement, private tabs: HTMLElement, files: UserFile[], main: string,
              breakpoints: string[], private ev: EditorEvents) {
    this.main = main;
    this.active = main;
    for (const f of files) {
      this.order.push(f.name);
      this.states.set(f.name, this.makeState(f.code));
    }
    if (!this.states.has(main)) this.main = this.active = this.order[0];
    this.view = new EditorView({ parent, state: this.states.get(this.active)! });
    this.setBreakpoints(breakpoints);
    this.renderTabs();
  }

  private makeState(doc: string) {
    return EditorState.create({
      doc,
      extensions: [
        gutter({
          class: 'cm-bp-gutter',
          renderEmptyElements: true,
          markers: v => v.state.field(bpField),
          initialSpacer: () => bpSpacer,
          domEventHandlers: {
            mousedown: (view, line) => {
              view.dispatch({ effects: bpEffect.of({ pos: line.from, on: !hasBp(view.state, line.from) }) });
              this.ev.onBreakpointsChange(this.breakpointList());
              return true;
            },
          },
        }),
        basicSetup,
        keymap.of([indentWithTab]),
        python(),
        theme,
        bpField,
        errorLine.field,
        execLine.field,
        this.ro.of(EditorView.editable.of(!this.readOnly)),
        EditorView.updateListener.of(u => {
          if (u.docChanged) {
            this.states.set(this.active, u.state);
            this.emitFiles();
          }
        }),
      ],
    });
  }

  private emitFiles() {
    this.ev.onFilesChange(this.files, this.main, this.active);
  }

  // ------------------------------------------------------------ pliki

  get files(): UserFile[] {
    this.states.set(this.active, this.view.state);
    return this.order.map(name => ({ name, code: this.states.get(name)!.doc.toString() }));
  }

  get code() { return this.view.state.doc.toString(); }

  select(name: string) {
    if (!this.states.has(name) || name === this.active) return;
    this.states.set(this.active, this.view.state);
    this.active = name;
    this.view.setState(this.states.get(name)!);
    this.view.dispatch({ effects: this.ro.reconfigure(EditorView.editable.of(!this.readOnly)) });
    if (this.exec?.file === name) this.view.dispatch({ effects: execLine.set.of(this.exec.line) });
    this.renderTabs();
    this.emitFiles();
  }

  /** Podmienia tresc aktywnego pliku (np. przyklad). */
  setCode(code: string) {
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: code } });
  }

  addFile(name: string, code: string, select = true) {
    if (this.states.has(name)) {
      if (select) this.select(name);
      this.setCodeOf(name, code);
    } else {
      this.order.push(name);
      this.states.set(name, this.makeState(code));
      if (select) this.select(name);
    }
    this.renderTabs();
    this.emitFiles();
  }

  private setCodeOf(name: string, code: string) {
    if (name === this.active) this.setCode(code);
    else {
      const s = this.states.get(name)!;
      this.states.set(name, s.update({ changes: { from: 0, to: s.doc.length, insert: code } }).state);
    }
  }

  /** Zastepuje wszystkie pliki (link do udostepnienia, cofanie). */
  loadFiles(files: UserFile[], main: string) {
    this.states.clear();
    this.order = [];
    for (const f of files) {
      this.order.push(f.name);
      this.states.set(f.name, this.makeState(f.code));
    }
    this.main = this.states.has(main) ? main : this.order[0];
    this.active = this.main;
    this.view.setState(this.states.get(this.active)!);
    this.renderTabs();
    this.emitFiles();
    this.ev.onBreakpointsChange(this.breakpointList());
  }

  private newFileName() {
    const base = ['robot', 'pid', 'nawigacja', 'modul'];
    for (const b of base) if (!this.states.has(`${b}.py`)) return `${b}.py`;
    let i = 2;
    while (this.states.has(`modul${i}.py`)) i++;
    return `modul${i}.py`;
  }

  private removeFile(name: string) {
    if (this.order.length <= 1) return;
    const idx = this.order.indexOf(name);
    const code = this.states.get(name)!.doc.toString();
    const wasMain = name === this.main;
    this.order.splice(idx, 1);
    this.states.delete(name);
    if (wasMain) this.main = this.order[0];
    if (this.active === name) {
      this.active = this.order[Math.max(0, idx - 1)];
      this.view.setState(this.states.get(this.active)!);
    }
    this.renderTabs();
    this.emitFiles();
    this.ev.onBreakpointsChange(this.breakpointList());
    this.ev.onToast(`Usunięto ${name}.`, () => {
      this.order.splice(idx, 0, name);
      this.states.set(name, this.makeState(code));
      if (wasMain) this.main = name;
      this.renderTabs();
      this.emitFiles();
    });
  }

  private rename(oldName: string, input: string) {
    let name = input.trim();
    if (name && !name.endsWith('.py')) name += '.py';
    if (!name || name === oldName) return this.renderTabs();
    if (!MODULE_NAME.test(name)) {
      this.ev.onToast('Nazwa modułu: litery, cyfry i _, bez spacji i polskich znaków (np. robot_pid.py).');
      return this.renderTabs();
    }
    if (this.states.has(name)) {
      this.ev.onToast(`Plik ${name} już istnieje.`);
      return this.renderTabs();
    }
    this.states.set(this.active, this.view.state);
    const st = this.states.get(oldName)!;
    this.states.delete(oldName);
    this.states.set(name, st);
    this.order[this.order.indexOf(oldName)] = name;
    if (this.main === oldName) this.main = name;
    if (this.active === oldName) this.active = name;
    this.renderTabs();
    this.emitFiles();
    this.ev.onBreakpointsChange(this.breakpointList());
  }

  setMain(name: string) {
    this.main = name;
    this.renderTabs();
    this.emitFiles();
  }

  private renderTabs() {
    const el = this.tabs;
    el.innerHTML = '';
    for (const name of this.order) {
      const tab = document.createElement('div');
      tab.className = 'file-tab' + (name === this.active ? ' active' : '') + (name === this.main ? ' main' : '');
      tab.title = name === this.main ? `${name} - plik uruchamiany` : `${name} - moduł (import ${name.replace(/\.py$/, '')})`;
      tab.setAttribute('role', 'tab');
      tab.tabIndex = 0;
      const label = document.createElement('span');
      label.className = 'file-name';
      label.textContent = name;
      if (name === this.main) {
        const ic = document.createElement('i');
        ic.className = 'main-ic';
        ic.innerHTML = icons.play;
        tab.append(ic);
      } else {
        const mk = document.createElement('button');
        mk.className = 'tab-act set-main';
        mk.title = 'Uruchamiaj ten plik';
        mk.innerHTML = icons.play;
        mk.addEventListener('click', e => { e.stopPropagation(); this.setMain(name); });
        tab.append(mk);
      }
      tab.append(label);
      if (this.order.length > 1) {
        const x = document.createElement('button');
        x.className = 'tab-act close';
        x.title = `Usuń ${name}`;
        x.innerHTML = icons.close;
        x.addEventListener('click', e => { e.stopPropagation(); if (!this.readOnly) this.removeFile(name); });
        tab.append(x);
      }
      tab.addEventListener('click', () => this.select(name));
      tab.addEventListener('keydown', e => { if (e.key === 'Enter') this.select(name); });
      tab.addEventListener('dblclick', () => {
        if (this.readOnly) return;
        const input = document.createElement('input');
        input.className = 'file-rename';
        input.value = name;
        input.spellcheck = false;
        label.replaceWith(input);
        input.focus();
        input.setSelectionRange(0, name.length - 3);
        let done = false;
        const commit = (ok: boolean) => {
          if (done) return;
          done = true;
          if (ok) this.rename(name, input.value); else this.renderTabs();
        };
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter') commit(true);
          if (e.key === 'Escape') commit(false);
          e.stopPropagation();
        });
        input.addEventListener('blur', () => commit(true));
      });
      el.append(tab);
    }
    const add = document.createElement('button');
    add.className = 'file-add';
    add.title = 'Nowy plik (moduł)';
    add.innerHTML = icons.plus;
    add.disabled = this.readOnly;
    add.addEventListener('click', () => {
      const name = this.newFileName();
      const mod = name.replace(/\.py$/, '');
      this.addFile(name, `# Modul ${mod} - w pliku glownym: import ${mod}\n\n`);
      this.view.focus();
    });
    el.append(add);
  }

  // ------------------------------------------------------------ stan

  setReadOnly(ro: boolean) {
    if (ro === this.readOnly) return;
    this.readOnly = ro;
    this.view.dispatch({ effects: this.ro.reconfigure(EditorView.editable.of(!ro)) });
    this.tabs.classList.toggle('locked', ro);
    this.renderTabs();
  }

  private applyTo(name: string, effects: StateEffect<unknown>[]) {
    if (name === this.active) this.view.dispatch({ effects });
    else {
      const s = this.states.get(name);
      if (s) this.states.set(name, s.update({ effects }).state);
    }
  }

  showError(file: string | null, line: number | null) {
    for (const n of this.order) this.applyTo(n, [errorLine.set.of(null)]);
    if (!file || !line || !this.states.has(file)) return;
    this.select(file);
    this.view.dispatch({ effects: errorLine.set.of(line) });
    if (line <= this.view.state.doc.lines) {
      this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.doc.line(line).from, { y: 'center' }) });
    }
  }

  /** Wykonywana linia. reveal = przelacz zakladke i przewin (pauza / krok). */
  setExecLine(pos: { file: string; line: number } | null, reveal = false) {
    const prev = this.exec;
    if (prev && pos && prev.file === pos.file && prev.line === pos.line && !reveal) return;
    this.exec = pos;
    if (prev && prev.file !== pos?.file) this.applyTo(prev.file, [execLine.set.of(null)]);
    if (!pos || !this.states.has(pos.file)) return;
    if (reveal) this.select(pos.file);
    this.applyTo(pos.file, [execLine.set.of(pos.line)]);
    if (reveal && pos.file === this.active && pos.line <= this.view.state.doc.lines) {
      this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.doc.line(pos.line).from, { y: 'nearest', yMargin: 60 }) });
    }
  }

  breakpointList(): string[] {
    this.states.set(this.active, this.view.state);
    const out: string[] = [];
    for (const name of this.order) for (const l of bpLines(this.states.get(name)!)) out.push(`${name}:${l}`);
    return out;
  }

  private setBreakpoints(list: string[]) {
    for (const item of list) {
      const i = item.lastIndexOf(':');
      const file = item.slice(0, i), line = Number(item.slice(i + 1));
      const s = file === this.active ? this.view.state : this.states.get(file);
      if (!s || !(line >= 1 && line <= s.doc.lines)) continue;
      this.applyTo(file, [bpEffect.of({ pos: s.doc.line(line).from, on: true })]);
    }
  }
}
