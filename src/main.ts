import './styles.css';
import type { ObjectKind, SimSnapshot } from './engine/types';
import { TEMPLATES } from './engine/world';
import { API_LABELS, detectApi, type ApiVersion, type DebugInfo, type RunLog, type RunResult } from './engine/runner';
import { boardPng, downloadBlob, logToCsv } from './ui/exporters';
import { clearHash, makeShareUrl, readShareFromHash, type SharePayload } from './ui/share';
import { store } from './ui/store';
import { Stage } from './ui/stage';
import { PropsCard } from './ui/props';
import { RobotPanel } from './ui/robotPanel';
import { Telemetry, esc, type RunSummary } from './ui/telemetry';
import { CodeEditor, MODULE_NAME } from './ui/editor';
import { SimClient, type SimPhase } from './ui/simClient';
import { icons } from './ui/icons';
import { initHelp } from './ui/help';
import { download, exportWorld, parseWorldFile, pickFile, pickFiles } from './ui/io';
import { toLocal, localBox } from './ui/view';
import { EXAMPLES, type Example } from './examples/catalog';
import { SENSOR_SPECS } from './engine/types';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

// ------------------------------------------------ link do udostepnienia (#p=...)
let sharedBackup: string | null = null;
let sharedError = '';
try {
  const p = await readShareFromHash();
  if (p) {
    sharedBackup = JSON.stringify({ files: store.files, main: store.main, world: store.world, robot: store.robot, watch: store.watch, api: store.api });
    applyShared(p);
  }
} catch (e) {
  sharedError = (e as Error).message;
}
if (location.hash.startsWith('#p=')) clearHash();

function applyShared(p: SharePayload) {
  store.files = p.files;
  store.main = p.main;
  store.active = p.main;
  store.world = p.world;
  store.robot = p.robot;
  store.watch = p.watch ?? store.watch;
  store.api = p.api ?? 'auto';
  store.breakpoints = [];
}

// ------------------------------------------------ izolacja (SharedArrayBuffer)
if (!self.crossOriginIsolated && 'serviceWorker' in navigator && location.protocol !== 'file:') {
  // hosting bez naglowkow COOP/COEP: dokladamy je service workerem i przeladowujemy raz
  navigator.serviceWorker.register(new URL('coi-serviceworker.js', document.baseURI)).then(reg => {
    if (sessionStorage.getItem('coi-reloaded')) return;
    sessionStorage.setItem('coi-reloaded', '1');
    if (reg.active || reg.installing || reg.waiting) location.reload();
  }).catch(() => {});
}

// ------------------------------------------------ ikony w statycznym HTML
const setIcon = (sel: string, icon: string, label?: string) => {
  const el = $(sel);
  el.innerHTML = icon + (label ? `<span>${label}</span>` : '');
};
setIcon('#btn-stop', icons.stop, 'Stop');
setIcon('#btn-reset', icons.reset, 'Reset');
setIcon('#btn-step-over', icons.stepOver);
setIcon('#btn-step-into', icons.stepInto);
setIcon('#btn-share', icons.share, 'Udostępnij');
setIcon('#open-py', icons.upload, 'Otwórz');
setIcon('#save-py', icons.download, 'Pobierz');
setIcon('#btn-undo', icons.undo);
setIcon('#btn-redo', icons.redo);
setIcon('#zoom-in', icons.plus);
setIcon('#zoom-out', icons.minus);
setIcon('#zoom-fit', icons.fit);
setIcon('#follow', icons.follow);
setIcon('#help', icons.help);
setIcon('#btn-help', icons.help);
initHelp($('#btn-help'));
setIcon('#hint-close', icons.close);
setIcon('#snap', icons.magnet, 'Siatka 5 cm');
setIcon('#board-menu summary', icons.board, 'Plansza');
$('[data-tab="code"][role="tab"]').innerHTML = `${icons.code}<span>Program</span>`;
$('[data-tab="robot"][role="tab"]').innerHTML = `${icons.robot}<span>Robot</span>`;
$('[data-act="import"]').innerHTML = `${icons.upload}<span>Importuj (.json, .xml z pysimiam)</span>`;
$('[data-act="export"]').innerHTML = `${icons.download}<span>Eksportuj do .json</span>`;
$('[data-act="clear"]').innerHTML = `${icons.trash}<span>Wyczyść planszę</span>`;
for (const b of document.querySelectorAll<HTMLElement>('#palette button')) {
  b.querySelector('span')!.innerHTML = icons[b.dataset.kind as 'rect'];
}

// ------------------------------------------------ toast
const toastEl = $('#toast');
let toastTimer = 0;
function toast(text: string, action?: { label: string; run: () => void }, ms = 5000) {
  toastEl.innerHTML = `<span>${esc(text)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.addEventListener('click', () => { action.run(); toastEl.classList.add('hidden'); });
    toastEl.append(b);
  }
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), ms);
}

// ------------------------------------------------ edytor i konsola
let apiHintTimer = 0;
const editor = new CodeEditor($('#editor'), $('#file-tabs'), store.files, store.main, store.breakpoints, {
  onFilesChange: (files, main, active) => {
    store.files = files;
    store.main = main;
    store.active = active;
    store.persist();
    clearTimeout(apiHintTimer);
    apiHintTimer = window.setTimeout(() => updateApiHint(), 300);
  },
  onBreakpointsChange: list => {
    store.breakpoints = list;
    sim.setBreakpoints(list);
    store.persist();
  },
  onToast: (text, undo) => toast(text, undo ? { label: 'Cofnij', run: undo } : undefined),
});
if (store.active !== store.main) editor.select(store.active);
const consoleEl = $('#console');
function log(text: string, cls = '') {
  const span = document.createElement('span');
  if (cls) span.className = cls;
  span.textContent = text;
  consoleEl.append(span);
  // ograniczenie dlugosci konsoli
  while (consoleEl.childNodes.length > 2000) consoleEl.firstChild!.remove();
  consoleEl.scrollTop = consoleEl.scrollHeight;
}
$('#clear-console').addEventListener('click', () => { consoleEl.innerHTML = ''; });

// przyklady: katalog + kod z plikow .py
const EXAMPLE_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('./examples/*.py', { query: '?raw', import: 'default', eager: true }))
    .map(([path, src]) => [path.replace('./examples/', ''), src as string]),
);
{
  const sel = $<HTMLSelectElement>('#examples');
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const ex of EXAMPLES) {
    let g = groups.get(ex.group);
    if (!g) {
      g = document.createElement('optgroup');
      g.label = ex.group;
      groups.set(ex.group, g);
      sel.append(g);
    }
    g.append(new Option(ex.label, ex.id));
  }
}
$<HTMLSelectElement>('#examples').addEventListener('change', e => {
  const sel = e.target as HTMLSelectElement;
  const ex = EXAMPLES.find(x => x.id === sel.value);
  sel.value = '';
  if (!ex || stage.running) return;
  loadExample(ex);
});

function loadExample(ex: Example) {
  const before = {
    file: editor.active, code: editor.code, api: store.api, robot: structuredClone(store.robot),
    hadWorld: !!ex.world,
  };
  editor.setCode(EXAMPLE_CODE[ex.file]);
  const parts = [`Wczytano „${ex.label}”`];
  if (store.api !== 'auto' && store.api !== ex.api) {
    setApi(ex.api);
    parts.push(`wersja ${API_LABELS[ex.api]}`);
  }
  if (ex.world) {
    const t = TEMPLATES.find(x => x.id === ex.world)!;
    store.setWorld(t.make());
    stage.fit();
    parts.push(`plansza „${t.name}”`);
  }
  const added: string[] = [];
  for (const sc of ex.sensors ?? []) {
    const cur = store.robot.sensors.find(x => x.port === sc.port);
    if (cur?.type === sc.type) continue;
    store.robot.sensors = [...store.robot.sensors.filter(x => x.port !== sc.port), structuredClone(sc)];
    added.push(`${SENSOR_SPECS[sc.type].label.toLowerCase()} na ${sc.port}`);
  }
  if (added.length) {
    robotPanel.build();
    parts.push(`czujnik: ${added.join(', ')}`);
  }
  store.emit();
  toast(parts.join(' · ') + '. Kliknij Uruchom.', {
    label: 'Cofnij',
    run: () => {
      editor.select(before.file);
      editor.setCode(before.code);
      setApi(before.api);
      if (before.hadWorld) store.undo();
      store.robot = before.robot;
      robotPanel.build();
      store.emit();
      stage.fit();
    },
  }, 8000);
}

// ------------------------------------------------ wersja API (ev3dev v1 / ev3dev2 / Pybricks)
const apiSel = $<HTMLSelectElement>('#api');
apiSel.value = store.api;
function setApi(api: ApiVersion) {
  store.api = api;
  apiSel.value = api;
  updateApiHint();
  store.persist();
}
/** Auto: pokazuje wykryta wersje; wybrana wersja niezgodna z importami: ostrzezenie. */
function updateApiHint() {
  const found = detectApi(editor.files);
  const auto = apiSel.querySelector<HTMLOptionElement>('option[value="auto"]')!;
  const SHORT = { v1: 'ev3dev v1', v2: 'ev3dev2', pybricks: 'Pybricks' } as const;
  auto.textContent = found ? `Auto · ${SHORT[found]}` : 'Auto';
  const mismatch = store.api !== 'auto' && !!found && found !== store.api;
  apiSel.classList.toggle('mismatch', mismatch);
  apiSel.title = mismatch
    ? `Program importuje ${API_LABELS[found!]}, a wybrana wersja to ${API_LABELS[store.api as Exclude<ApiVersion, 'auto'>]} - import się nie powiedzie, jak na prawdziwej kostce.`
    : 'Wersja oprogramowania na kostce. Auto - wszystkie biblioteki, rozpoznawane po importach.';
}
apiSel.addEventListener('change', () => setApi(apiSel.value as ApiVersion));
$('#open-py').addEventListener('click', async () => {
  const files = await pickFiles('.py,text/x-python,text/plain');
  if (!files.length) return;
  const before = editor.files, main = editor.main;
  for (const f of files) {
    let name = f.name.replace(/\s+/g, '_');
    if (!MODULE_NAME.test(name)) name = 'plik_' + name.replace(/[^A-Za-z0-9_.]/g, '_');
    if (!name.endsWith('.py')) name += '.py';
    editor.addFile(name, f.text);
  }
  toast(files.length === 1 ? `Wczytano ${files[0].name}.` : `Wczytano ${files.length} pliki.`,
    { label: 'Cofnij', run: () => editor.loadFiles(before, main) });
});
$('#save-py').addEventListener('click', () => download(editor.active, editor.code, 'text/x-python'));

// ------------------------------------------------ zakladki lewego panelu
for (const tab of document.querySelectorAll<HTMLElement>('.tabs [data-tab]')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('.tabs [data-tab]')) t.classList.toggle('active', t === tab);
    for (const b of document.querySelectorAll<HTMLElement>('.tab-body')) b.classList.toggle('hidden', b.dataset.tab !== tab.dataset.tab);
  });
}

// ------------------------------------------------ plansza
const stage = new Stage($<HTMLCanvasElement>('#board'), $('#stage'));
const props = new PropsCard($('#props'), {
  duplicate: () => stage.duplicate(),
  locked: () => stage.running,
  selectionRect: () => stage.selectionScreenRect(),
});
const robotPanel = new RobotPanel($('#robot-panel'));
const telemetry = new Telemetry($('#telemetry'));
telemetry.onWatchChanged = () => sim.setWatch(store.watch);

const coords = $('#coords');
stage.onCursor = p => { coords.textContent = p ? `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)} cm` : 'x –  y –'; };
stage.onRunCleared = () => { telemetry.clear(); updateButtons(); };

for (const b of document.querySelectorAll<HTMLElement>('#palette button')) {
  b.addEventListener('pointerdown', e => stage.startPaletteDrag(b.dataset.kind as ObjectKind, e));
}

const boardName = $<HTMLInputElement>('#board-name');
boardName.addEventListener('input', () => { store.world.name = boardName.value; store.persist(); });

const tplEl = $('#templates');
for (const t of TEMPLATES) {
  const b = document.createElement('button');
  b.innerHTML = `${icons.board}<span>${t.name}</span>`;
  b.addEventListener('click', () => {
    store.setWorld(t.make());
    closeMenu();
    stage.fit();
    toast(`Wczytano szablon „${t.name}”.`, { label: 'Cofnij', run: () => store.undo() });
  });
  tplEl.append(b);
}
const menu = $<HTMLDetailsElement>('#board-menu');
const closeMenu = () => { menu.open = false; };
document.addEventListener('pointerdown', e => { if (!menu.contains(e.target as Node)) closeMenu(); });
$('[data-act="import"]').addEventListener('click', async () => {
  closeMenu();
  const f = await pickFile('.json,.xml,application/json,text/xml');
  if (!f) return;
  try {
    store.setWorld(parseWorldFile(f.name, f.text));
    stage.fit();
    toast(`Zaimportowano ${f.name}.`, { label: 'Cofnij', run: () => store.undo() });
  } catch (err) {
    toast(`Nie udało się wczytać: ${(err as Error).message}`);
  }
});
$('[data-act="export"]').addEventListener('click', () => {
  closeMenu();
  const name = (store.world.name || 'plansza').replace(/[^\p{L}\p{N}_-]+/gu, '_');
  download(`${name}.json`, exportWorld(store.world), 'application/json');
});
$('[data-act="clear"]').addEventListener('click', () => {
  closeMenu();
  store.setWorld({ ...store.world, objects: [] });
  toast('Wyczyszczono planszę.', { label: 'Cofnij', run: () => store.undo() });
});

$('#btn-undo').addEventListener('click', () => store.undo());
$('#btn-redo').addEventListener('click', () => store.redo());
$('#zoom-in').addEventListener('click', () => stage.zoom(1.25));
$('#zoom-out').addEventListener('click', () => stage.zoom(0.8));
$('#zoom-fit').addEventListener('click', () => stage.fit());
$('#follow').addEventListener('click', () => {
  store.ui.follow = !store.ui.follow;
  store.emit();
});
$('#snap').addEventListener('click', () => {
  store.ui.snap = !store.ui.snap;
  store.emit();
});

const hint = $('#hint');
const showHint = (v: boolean) => hint.classList.toggle('hidden', !v);
showHint(!store.ui.hintSeen);
$('#hint-close').addEventListener('click', () => { showHint(false); store.ui.hintSeen = true; store.persist(); });
$('#help').addEventListener('click', () => showHint(hint.classList.contains('hidden')));

// zoom label odswiezany z petla
setInterval(() => { $('#zoom-label').textContent = `${Math.round(stage.cam.scale * 50)}%`; }, 200);

// ------------------------------------------------ przeciagany podzial paneli
{
  const left = $('#left');
  const split = $('#splitter');
  if (store.ui.leftWidth) left.style.width = `${store.ui.leftWidth}px`;
  split.addEventListener('pointerdown', e => {
    split.setPointerCapture(e.pointerId);
    split.classList.add('active');
    const move = (ev: PointerEvent) => {
      const w = Math.max(280, Math.min(window.innerWidth * 0.6, ev.clientX - left.getBoundingClientRect().left));
      left.style.width = `${w}px`;
    };
    const up = () => {
      split.classList.remove('active');
      split.removeEventListener('pointermove', move);
      split.removeEventListener('pointerup', up);
      store.ui.leftWidth = left.getBoundingClientRect().width;
      store.persist();
    };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', up);
  });
}

// ------------------------------------------------ symulacja
let runNo = 0;
let lastSnap: SimSnapshot | null = null;
let lastLog: RunLog | null = null;
let debugInfo: DebugInfo | null = null;
let robotKey = JSON.stringify(store.robot);

const sim = new SimClient({
  onPhase: (p, text) => setStatus(p, text),
  onFrame: (snap, trail, line) => {
    lastSnap = snap;
    if (sim.phase === 'running' && sim.canDebug) editor.setExecLine(line ?? null);
    stage.pose = { x: snap.x, y: snap.y, theta: snap.theta };
    stage.sensors = snap.sensors;
    stage.colliding = snap.colliding;
    stage.addTrail(trail);
    stage.invalidate();
    telemetry.update(snap, store.robot);
    telemetry.setBadges(snap.colliding ? '<span class="badge danger">Kolizja</span>' : '');
    statusTime(snap.t);
  },
  onStdout: text => log(text),
  onWatch: values => telemetry.setWatchValues(values),
  onDebug: info => showDebug(info),
  onDone: res => finishRun(res),
});

// ------------------------------------------------ debugger
const debugEl = $('#debug');
const debugVars = $('#debug-vars');
const debugFilter = $<HTMLInputElement>('#debug-filter');
function showDebug(info: DebugInfo) {
  debugInfo = info;
  editor.setExecLine({ file: info.file, line: info.line }, true);
  debugEl.classList.remove('hidden');
  $('#debug-where').innerHTML = `Zatrzymano: <code>${esc(info.file)}:${info.line}</code>`;
  renderDebugVars();
  updateButtons();
}
function renderDebugVars() {
  if (!debugInfo) return;
  const f = debugFilter.value.trim().toLowerCase();
  const rows = debugInfo.vars.filter(([k]) => !f || k.toLowerCase().includes(f));
  debugVars.innerHTML = rows.length
    ? rows.map(([k, v]) => `<div class="v"><span class="${k.includes('.') ? 'attr' : ''}" title="${esc(k)}">${esc(k)}</span><b title="${esc(v)}">${esc(v)}</b></div>`).join('')
    : `<p>${f ? 'Brak pasujących zmiennych.' : 'Brak zmiennych w tym miejscu.'}</p>`;
}
debugFilter.addEventListener('input', renderDebugVars);
function hideDebug() {
  debugInfo = null;
  debugEl.classList.add('hidden');
}
function step(mode: 1 | 2) {
  if (sim.phase === 'ready') { startRun(true); return; }
  if (sim.phase !== 'paused') return;
  hideDebug();
  sim.step(mode);
}
$('#btn-step-over').addEventListener('click', () => step(2));
$('#btn-step-into').addEventListener('click', () => step(1));

function setStatus(p: SimPhase, text?: string) {
  const el = $('#status');
  el.dataset.phase = p;
  const labels: Record<SimPhase, string> = {
    loading: 'Ładowanie Pythona…', ready: 'Gotowy', running: 'Symulacja', paused: 'Pauza',
    stopping: 'Zatrzymywanie…', error: 'Błąd',
  };
  $('#status-text').textContent = p === 'ready' && !stage.pose ? (text ?? labels.ready) : labels[p] + (p === 'error' && text ? `: ${text}` : '');
  updateButtons();
}

function statusTime(t: number) {
  if (sim.phase === 'running' || sim.phase === 'paused') $('#status-text').textContent = `${sim.phase === 'paused' ? 'Pauza' : 'Symulacja'} · ${t.toFixed(1)} s`;
}

function updateButtons() {
  const p = sim.phase;
  const run = $<HTMLButtonElement>('#btn-run');
  if (p === 'running') run.innerHTML = `${icons.pause}<span>Pauza</span>`;
  else if (p === 'paused') run.innerHTML = `${icons.play}<span>Wznów</span>`;
  else run.innerHTML = `${icons.play}<span>Uruchom</span>`;
  run.disabled = p === 'loading' || p === 'stopping' || p === 'error' || (p === 'running' && !sim.shared);
  $<HTMLButtonElement>('#btn-stop').disabled = !(p === 'running' || p === 'paused');
  const canStep = sim.canDebug && (p === 'ready' || p === 'paused');
  $<HTMLButtonElement>('#btn-step-over').disabled = !canStep;
  $<HTMLButtonElement>('#btn-step-into').disabled = !(sim.canDebug && p === 'paused');
  $<HTMLButtonElement>('#btn-reset').disabled = !(stage.pose || p === 'running' || p === 'paused');
  const busy = p === 'running' || p === 'paused' || p === 'stopping';
  $('#palette').classList.toggle('disabled', busy);
  $('#lock-badge').classList.toggle('hidden', !busy);
  $<HTMLButtonElement>('#btn-undo').disabled = busy || !store.canUndo;
  $<HTMLButtonElement>('#btn-redo').disabled = busy || !store.canRedo;
  robotPanel.setDisabled(busy);
  editor.setReadOnly(busy);
}

function startRun(stepFirst = false) {
  if (sim.phase !== 'ready') return;
  runNo++;
  stage.resetRun();
  stage.running = true;
  telemetry.clear();
  editor.showError(null, null);
  editor.setExecLine(null);
  hideDebug();
  store.select(null);
  log(`\n▶ Przebieg ${runNo} - ${new Date().toLocaleTimeString('pl-PL')}\n`, 'sys');
  lastSnap = null;
  lastLog = null;
  sim.run(editor.files, editor.main, structuredClone(store.world), structuredClone(store.robot), store.watch,
    editor.breakpointList(), store.api, stepFirst);
  updateButtons();
}

$('#btn-run').addEventListener('click', () => {
  if (sim.phase === 'running') sim.pause();
  else if (sim.phase === 'paused') { hideDebug(); sim.resume(); }
  else startRun();
});
$('#btn-stop').addEventListener('click', () => sim.stop());
$('#btn-reset').addEventListener('click', () => {
  if (sim.phase === 'running' || sim.phase === 'paused') {
    resetAfterStop = true;
    sim.stop();
    return;
  }
  stage.resetRun();
  telemetry.clear();
  setStatus(sim.phase);
});
let resetAfterStop = false;

window.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    $('#btn-run').click();
  }
  // debugger: F8 wznow/pauza, F10 przeskocz, F11 wejdz
  if (e.key === 'F8') { e.preventDefault(); $('#btn-run').click(); }
  if (e.key === 'F10') { e.preventDefault(); step(2); }
  if (e.key === 'F11') { e.preventDefault(); step(1); }
});

for (const b of document.querySelectorAll<HTMLElement>('#speed button')) {
  b.addEventListener('click', () => {
    store.ui.speed = Number(b.dataset.speed);
    sim.setSpeed(store.ui.speed);
    store.emit();
  });
}
sim.setSpeed(store.ui.speed);

function finishRun(res: RunResult) {
  stage.running = false;
  hideDebug();
  editor.setExecLine(null);
  const snap = res.snap ?? lastSnap;
  lastLog = res.log ?? null;
  if (resetAfterStop) {
    resetAfterStop = false;
    stage.resetRun();
    telemetry.clear();
    log('■ Zatrzymano i zresetowano\n', 'sys');
    setStatus(sim.phase);
    return;
  }
  if (snap) {
    stage.pose = { x: snap.x, y: snap.y, theta: snap.theta };
    stage.sensors = snap.sensors;
    telemetry.update(snap, store.robot, true);
  }
  stage.invalidate();

  const statusLabel = res.status === 'finished' ? 'program zakończony' : res.status === 'stopped' ? 'zatrzymany' : 'błąd';
  if (res.status === 'error') {
    log(res.error ?? 'Błąd', 'err');
    editor.showError(res.errorFile ?? null, res.errorLine ?? null);
    toast(res.errorLine ? `Błąd: ${res.errorFile}, linia ${res.errorLine} - szczegóły w konsoli.` : 'Błąd programu - szczegóły w konsoli.');
  } else {
    log(`■ ${statusLabel[0].toUpperCase() + statusLabel.slice(1)} po ${snap ? snap.t.toFixed(2) : '?'} s\n`, 'sys');
  }

  if (snap) {
    const summary: RunSummary = {
      status: statusLabel, time: snap.t, x: snap.x, y: snap.y, theta: snap.theta,
      path: snap.pathLength, collisions: snap.collisions,
    };
    // boks z etykieta "Meta" (albo ostatni boks) = cel
    const boxes = store.world.objects.filter(o => o.kind === 'bracket');
    const goal = boxes.find(o => /meta|cel|finish|goal/i.test(o.label ?? '')) ?? (boxes.length > 1 ? boxes[boxes.length - 1] : undefined);
    if (goal) {
      const l = toLocal(goal, { x: snap.x, y: snap.y });
      const b = localBox(goal);
      summary.goal = {
        label: goal.label || 'boks',
        dist: Math.hypot(snap.x - goal.x, snap.y - goal.y),
        inside: l.x >= b.x0 && l.x <= b.x1 && l.y >= b.y0 && l.y <= b.y1,
      };
    }
    if (res.motorsStillRunning) summary.note = 'Program się skończył, ale silniki nadal miały zadaną moc - na EV3 robot jechałby dalej. Dodaj stop() na końcu.';
    telemetry.showResult(summary, exportActions(summary));
  }
  setStatus(sim.phase);
  if (res.status === 'error') $('#status').dataset.phase = 'error';
  if (snap) $('#status-text').textContent = `${statusLabel[0].toUpperCase() + statusLabel.slice(1)} · ${snap.t.toFixed(1)} s`;
}

// ------------------------------------------------ eksport (PNG planszy, CSV z danymi)
function fileStem() {
  const d = new Date();
  const ts = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return `${(store.world.name || 'przebieg').replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${ts}`;
}
function exportActions(r: RunSummary) {
  const out = [{
    icon: icons.image, label: 'PNG planszy', title: 'Obraz planszy ze śladem przejazdu (jasne tło, do druku)',
    run: async () => {
      const lines = [
        `czas ${r.time.toFixed(2)} s`, `droga ${r.path.toFixed(0)} cm`,
        `koniec: x = ${r.x.toFixed(1)} cm, y = ${r.y.toFixed(1)} cm, φ = ${r.theta.toFixed(3)} rad`,
      ];
      if (r.goal) lines.push(`${r.goal.inside ? 'w boksie' : 'poza boksem'} „${r.goal.label}”, ${r.goal.dist.toFixed(1)} cm od środka`);
      if (r.collisions) lines.push(`kolizje: ${r.collisions}`);
      const blob = await boardPng(store.world, store.robot, stage.trail, stage.trailLen, stage.pose,
        { title: `${store.world.name} - ${editor.main}`, lines });
      downloadBlob(`${fileStem()}.png`, blob);
    },
  }];
  if (lastLog) {
    const log = lastLog;
    out.push(
      { icon: icons.table, label: 'CSV (Excel)', title: 'Dane co 0,05 s: średnik i przecinek dziesiętny - otwiera się w polskim Excelu', run: async () => download(`${fileStem()}.csv`, logToCsv(log, true), 'text/csv') },
      { icon: icons.table, label: 'CSV', title: 'Dane co 0,05 s: przecinek i kropka dziesiętna - do Pythona, Matlaba', run: async () => download(`${fileStem()}-dane.csv`, logToCsv(log, false), 'text/csv') },
    );
  }
  return out;
}

// ------------------------------------------------ udostepnianie
$('#btn-share').addEventListener('click', async () => {
  try {
    const url = await makeShareUrl({
      v: 1, files: editor.files, main: editor.main, world: store.world, robot: store.robot, watch: store.watch,
      api: store.api,
    });
    await navigator.clipboard.writeText(url);
    toast(`Skopiowano link (${(url.length / 1024).toFixed(1)} kB) - program, plansza i robot.`);
  } catch (e) {
    toast(`Nie udało się skopiować linku: ${(e as Error).message}`);
  }
});

// ------------------------------------------------ synchronizacja UI ze stanem
store.subscribe(() => {
  if (document.activeElement !== boardName) boardName.value = store.world.name;
  $('#snap').classList.toggle('on', store.ui.snap);
  $('#follow').classList.toggle('on', store.ui.follow);
  for (const b of document.querySelectorAll<HTMLElement>('#speed button')) b.classList.toggle('active', Number(b.dataset.speed) === store.ui.speed);
  const rk = JSON.stringify(store.robot);
  if (rk !== robotKey) {
    robotKey = rk;
    telemetry.renderStatic(store.robot);
  }
  updateButtons();
});
store.emit();
updateApiHint();
void props;

if (!sim.shared) {
  log('[symulator] Przeglądarka nie udostępnia SharedArrayBuffer - pauza i zmiana prędkości w trakcie przebiegu są wyłączone, Stop restartuje Pythona.\n', 'sys');
}

// dostep dla testow E2E i konsoli deweloperskiej
(window as unknown as { __ev3sim: unknown }).__ev3sim = { store, stage, sim, editor };

if (sharedBackup) {
  const backup = sharedBackup;
  stage.fit();
  toast('Wczytano program i planszę z linku.', {
    label: 'Przywróć moje',
    run: () => {
      applyShared({ v: 1, ...JSON.parse(backup) });
      editor.loadFiles(store.files, store.main);
      apiSel.value = store.api;
      updateApiHint();
      robotPanel.build();
      store.emit();
      stage.fit();
    },
  }, 12000);
} else if (sharedError) {
  toast(`Nie udało się otworzyć linku: ${sharedError}`);
}
