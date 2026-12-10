// Testy end-to-end w prawdziwym Chrome: start serwera (vite preview), Playwright.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const PORT = 4179;
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS ?? 'test-results';
mkdirSync(SHOTS, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((res, rej) => {
  server.stdout.on('data', d => { if (String(d).includes(String(PORT))) res(); });
  server.on('exit', c => rej(new Error('vite preview exit ' + c)));
  setTimeout(() => rej(new Error('vite preview timeout')), 20000);
});

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${info}`); if (!ok) failed++; };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });

const S = fn => page.evaluate(fn);
// zad2/zad3 nie sa juz przykladami - testy wczytuja je z katalogu nadrzednego (pysimiam/)
const fs = await import('node:fs');
const USER = { zad2: fs.readFileSync('../zad2.py', 'utf8'), zad3: fs.readFileSync('../zad3.py', 'utf8') };
const loadUser = async name => {
  await page.evaluate(code => window.__ev3sim.editor.setCode(code), USER[name]);
  await page.selectOption('#api', 'auto');
};
const statusText = () => page.textContent('#status-text');
const waitStatus = (re, timeout = 90000) => page.waitForFunction(
  r => new RegExp(r).test(document.querySelector('#status-text').textContent), re.source, { timeout });

try {
  await page.goto(URL);
  check('izolacja (SharedArrayBuffer)', await S(() => self.crossOriginIsolated));
  const t0 = Date.now();
  await waitStatus(/^Python \d|Gotowy/);
  check('Pyodide laduje sie', true, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.click('#hint-close');
  await loadUser('zad2');

  // ---------------------------------------------------------------- zad2, max
  await page.click('[data-speed="0"]');
  await page.click('#btn-run');
  await waitStatus(/Program zakończony/);
  const res = await page.textContent('.result');
  check('zad2: robot w boksie Meta', /Robot stoi w boksie „Meta”/.test(res), res.replace(/\s+/g, ' ').slice(0, 120));
  const cons = await page.textContent('#console');
  check('zad2: print w konsoli', cons.includes('Phi:') && cons.includes('[125, 200]'));
  const watch = await page.$$eval('.watch-row b', els => els.map(e => e.textContent));
  check('zad2: podglad zmiennych - wartosci koncowe', watch.length === 3 && Math.abs(parseFloat(watch[0]) - 125) < 3, JSON.stringify(watch));
  await page.screenshot({ path: `${SHOTS}/1-zad2-wynik.png` });

  // ---------------------------------------------------------------- czas rzeczywisty 1x, pauza, stop
  await page.click('[data-speed="1"]');
  await page.click('#btn-run');
  await page.waitForTimeout(3000);
  const tSim = parseFloat(await page.textContent('[data-ref="time"]'));
  check('1x: czas symulacji ~ czas rzeczywisty', Math.abs(tSim - 3) < 0.6, `po 3 s realnych: ${tSim.toFixed(2)} s`);
  await page.screenshot({ path: `${SHOTS}/2-zad2-w-trakcie.png` });
  await page.click('#btn-run'); // pauza
  await page.waitForTimeout(300);
  const p1 = parseFloat(await page.textContent('[data-ref="time"]'));
  await page.waitForTimeout(1200);
  const p2 = parseFloat(await page.textContent('[data-ref="time"]'));
  check('pauza zatrzymuje czas', p1 === p2 && (await statusText()).startsWith('Pauza'), `${p1} -> ${p2}`);
  await page.click('#btn-run'); // wznow
  await page.waitForTimeout(800);
  const p3 = parseFloat(await page.textContent('[data-ref="time"]'));
  check('wznowienie', p3 > p2 + 0.4, `${p2} -> ${p3}`);
  await page.click('[data-speed="10"]');
  await page.waitForTimeout(1000);
  const p4 = parseFloat(await page.textContent('[data-ref="time"]'));
  check('zmiana predkosci w trakcie (10x)', p4 - p3 > 6, `${p3} -> ${p4} w ~1 s`);
  await page.click('#btn-stop');
  await waitStatus(/Zatrzymany/, 5000);
  check('stop (KeyboardInterrupt)', true, await statusText());

  // ---------------------------------------------------------------- drag & drop
  await page.click('#btn-reset');
  const count = () => S(() => window.__ev3sim.store.world.objects.length);
  const n0 = await count();
  const box = await page.locator('#board').boundingBox();
  const pal = await page.locator('#palette [data-kind="rect"]').boundingBox();
  await page.mouse.move(pal.x + pal.width / 2, pal.y + pal.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y + 400, { steps: 12 });
  await page.screenshot({ path: `${SHOTS}/3-przeciaganie.png` });
  await page.mouse.up();
  check('drag z palety dodaje przeszkode', (await count()) === n0 + 1);
  const added = await S(() => { const s = window.__ev3sim.store; return { ...s.selectedObject }; });
  check('nowy obiekt zaznaczony i przyciagniety do siatki 5 cm', added.kind === 'rect' && added.x % 5 === 0 && added.y % 5 === 0, `(${added.x}, ${added.y})`);
  check('karta wlasciwosci widoczna', await page.isVisible('#props'));

  // przesuniecie obiektu
  const scr = await S(() => { const { stage, store } = window.__ev3sim; const o = store.selectedObject; return stage.cam.toScreen(o.x, o.y); });
  await page.mouse.move(box.x + scr.x, box.y + scr.y);
  await page.mouse.down();
  await page.mouse.move(box.x + scr.x + 80, box.y + scr.y - 40, { steps: 8 });
  await page.mouse.up();
  const moved = await S(() => ({ ...window.__ev3sim.store.selectedObject }));
  check('przesuwanie obiektu', moved.x > added.x && moved.y > added.y, `(${added.x},${added.y}) -> (${moved.x},${moved.y})`);

  // zmiana rozmiaru prawym gornym naroznikiem
  const corner = await S(() => { const { stage, store } = window.__ev3sim; const o = store.selectedObject; return stage.cam.toScreen(o.x + o.w / 2, o.y + o.h / 2); });
  await page.mouse.move(box.x + corner.x, box.y + corner.y);
  await page.mouse.down();
  await page.mouse.move(box.x + corner.x + 60, box.y + corner.y - 30, { steps: 8 });
  await page.mouse.up();
  const resized = await S(() => ({ ...window.__ev3sim.store.selectedObject }));
  check('zmiana rozmiaru naroznikiem', resized.w > moved.w && resized.h > moved.h, `${moved.w}x${moved.h} -> ${resized.w}x${resized.h}`);

  // obrot uchwytem
  const rh = await S(() => { const { stage, store } = window.__ev3sim; const o = store.selectedObject; return stage.cam.toScreen(o.x, o.y + o.h / 2 + 28 / stage.cam.scale); });
  const ctr = await S(() => { const { stage, store } = window.__ev3sim; const o = store.selectedObject; return stage.cam.toScreen(o.x, o.y); });
  await page.mouse.move(box.x + rh.x, box.y + rh.y);
  await page.mouse.down();
  await page.mouse.move(box.x + ctr.x + 70, box.y + ctr.y - 70, { steps: 8 });
  await page.mouse.up();
  const rotated = await S(() => window.__ev3sim.store.selectedObject.rot);
  check('obrot uchwytem (przyciaganie 15°)', rotated === -45, `rot=${rotated}`);
  await page.screenshot({ path: `${SHOTS}/4-edycja.png` });

  // skroty: duplikuj, usun, cofnij
  await page.locator('#board').focus();
  await page.keyboard.press('Control+d');
  check('Ctrl+D duplikuje', (await count()) === n0 + 2);
  await page.keyboard.press('Delete');
  check('Delete usuwa', (await count()) === n0 + 1);
  await page.keyboard.press('Control+z');
  check('Ctrl+Z przywraca', (await count()) === n0 + 2);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Control+z');
  check('cofniecie do stanu poczatkowego', (await count()) === n0, `${await count()} vs ${n0}`);

  // przeciaganie robota
  const rs = await S(() => { const { stage, store } = window.__ev3sim; return stage.cam.toScreen(store.world.start.x, store.world.start.y); });
  await page.mouse.move(box.x + rs.x, box.y + rs.y);
  await page.mouse.down();
  await page.mouse.move(box.x + rs.x + 50, box.y + rs.y, { steps: 6 });
  await page.mouse.up();
  const st = await S(() => ({ ...window.__ev3sim.store.world.start }));
  check('przeciaganie robota zmienia start', st.x > 0, `start=(${st.x}, ${st.y})`);
  await page.keyboard.press('Control+z');

  // ---------------------------------------------------------------- zad3 na arenie
  await page.keyboard.press('Escape');
  await page.click('#board-menu summary');
  await page.screenshot({ path: `${SHOTS}/4b-menu.png` });
  await page.click('#templates button:nth-child(2)');
  await loadUser('zad3');
  await page.click('[data-speed="5"]');
  await page.click('#btn-run');
  await page.waitForTimeout(6000);
  const col = await page.textContent('.tele-badges');
  const t3 = parseFloat(await page.textContent('[data-ref="time"]'));
  const sens = await page.$$eval('[data-sensor] [data-v="val"]', e => e.map(x => x.textContent));
  check('zad3: jezdzi 5x i czyta czujniki', t3 > 20 && sens.length === 3 && sens.every(v => v !== '–'), `t=${t3} czujniki=${sens}`);
  await page.click('.chart-tabs [data-tab="czujniki"]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/5-zad3.png` });
  await page.click('#btn-stop');
  await waitStatus(/Zatrzymany/, 5000);
  const coll = await page.$eval('.result', el => el.textContent);
  check('zad3: bez kolizji', /kolizje\s*0/.test(coll.replace(/\s+/g, ' ')), col);

  // ---------------------------------------------------------------- blad w programie
  await S(() => {});
  await S(() => window.__ev3sim.editor.setCode("from ev3dev.ev3 import *\nm = LargeMotor('outB')\nm.run_direct(duty_cycle_sp=30)\nx = 1 / 0\n"));
  await page.click('#btn-run');
  await waitStatus(/Błąd/, 15000);
  check('blad: podswietlona linia 4', await page.isVisible('.cm-error-line') && (await page.textContent('.cm-error-line')).includes('1 / 0'));
  check('blad: ZeroDivisionError w konsoli', (await page.textContent('#console')).includes('ZeroDivisionError'));
  await page.screenshot({ path: `${SHOTS}/6-blad.png` });

  // ---------------------------------------------------------------- petla bez sleep -> Stop
  await S(() => window.__ev3sim.editor.setCode('while True:\n    pass\n'));
  await page.click('#btn-run');
  await page.waitForTimeout(800);
  await page.click('#btn-stop');
  await waitStatus(/Zatrzymany|Gotowy/, 8000);
  check('Stop przerywa petle bez sleep()', true, await statusText());

  // ---------------------------------------------------------------- telefon
  const phone = await ctx.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(URL);
  await phone.waitForTimeout(1500);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('telefon: brak poziomego przewijania', !overflow);
  await phone.screenshot({ path: `${SHOTS}/7-telefon.png`, fullPage: false });
  await phone.close();

  // ---------------------------------------------------------------- 7: eksport CSV i PNG
  await page.click('#board-menu summary');
  await page.click('#templates button:nth-child(1)');
  await S(() => { const e = window.__ev3sim.editor; e.loadFiles([{ name: 'main.py', code: e.files[0].code }], 'main.py'); });
  await loadUser('zad2');
  await page.click('[data-speed="0"]');
  await page.click('#btn-run');
  await waitStatus(/Program zakończony/);
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('.result button:has-text("CSV (Excel)")')]);
  const csv = await (await import('node:fs')).promises.readFile(await csvDl.path(), 'utf8');
  const csvLines = csv.trim().split(/\r?\n/);
  check('CSV (Excel): naglowek, srednik, przecinek dziesietny', csvLines[0].includes('t_s;x_cm;y_cm') && /;125,0\d+;/.test(csvLines.at(-1)),
    `${csvLines.length} wierszy, ostatni: ${csvLines.at(-1).slice(0, 60)}`);
  const [pngDl] = await Promise.all([page.waitForEvent('download'), page.click('.result button:has-text("PNG planszy")')]);
  await pngDl.saveAs(`${SHOTS}/9-eksport-plansza.png`);
  const png = await (await import('node:fs')).promises.readFile(`${SHOTS}/9-eksport-plansza.png`);
  check('PNG planszy pobrany', png.length > 20000 && png[1] === 0x50, `${(png.length / 1024).toFixed(0)} kB, ${pngDl.suggestedFilename()}`);

  // ---------------------------------------------------------------- 1: moduly
  await page.click('#btn-reset');
  const nTabs = () => page.locator('.file-tab').count();
  const t0Tabs = await nTabs();
  await page.click('.file-add');
  check('+ dodaje zakladke pliku', (await nTabs()) === t0Tabs + 1);
  const newTab = page.locator('.file-tab').last();
  await newTab.dblclick();
  await page.fill('.file-rename', 'nawigacja');
  await page.keyboard.press('Enter');
  check('zmiana nazwy pliku (dopisuje .py)', (await page.locator('.file-tab .file-name').last().textContent()) === 'nawigacja.py');
  await S(() => window.__ev3sim.editor.setCode('from ev3dev.ev3 import *\nfrom time import sleep\n\ndef jedz(l, p, moc, t):\n    l.run_direct(duty_cycle_sp=moc)\n    p.run_direct(duty_cycle_sp=moc)\n    sleep(t)\n    l.stop(); p.stop()\n    return l.position\n'));
  await page.locator('.file-tab').first().click();
  await S(() => window.__ev3sim.editor.setCode('from ev3dev.ev3 import *\nimport nawigacja\nL = LargeMotor(\'outB\')\nP = LargeMotor(\'outC\')\nkat = nawigacja.jedz(L, P, 40, 2)\nprint(\'enkoder\', kat)\n'));
  await page.click('#btn-run');
  await waitStatus(/Program zakończony|Błąd/);
  check('import nawigacja z drugiej zakladki', (await page.textContent('#console')).includes('enkoder '), (await statusText()));

  // blad w module -> przelaczenie na zakladke modulu i podswietlenie
  await page.locator('.file-tab').last().click();
  await S(() => window.__ev3sim.editor.setCode('def jedz(*a):\n    return 1 / 0\n'));
  await page.locator('.file-tab').first().click();
  await page.click('#btn-run');
  await waitStatus(/Błąd/);
  const activeTab = await page.locator('.file-tab.active .file-name').textContent();
  check('blad w module: aktywna zakladka modulu + linia', activeTab === 'nawigacja.py' && await page.isVisible('.cm-error-line'), activeTab);

  // ---------------------------------------------------------------- 9: debugger
  await S(() => window.__ev3sim.editor.loadFiles([{ name: 'main.py', code: 'from time import sleep\nsuma = 0\nfor i in range(5):\n    suma += i\n    sleep(0.1)\nprint(\'suma\', suma)\n' }], 'main.py'));
  // punkt zatrzymania kliknieciem na marginesie linii 4
  const clickGutter = async n => {
    const line = await page.locator('.cm-line').nth(n - 1).boundingBox();
    const g = await page.locator('.cm-bp-gutter').boundingBox();
    await page.mouse.click(g.x + g.width / 2, line.y + line.height / 2);
  };
  await clickGutter(4);
  check('punkt zatrzymania na marginesie', (await page.locator('.cm-bp-dot').count()) === 1);
  await page.click('[data-speed="1"]');
  await page.click('#btn-run');
  await page.waitForSelector('#debug:not(.hidden)', { timeout: 10000 });
  check('zatrzymanie na punkcie: main.py:4', (await page.textContent('#debug-where')).includes('main.py:4'));
  check('podswietlona wykonywana linia', (await page.textContent('.cm-exec-line')).includes('suma += i'));
  const vars1 = await page.$$eval('#debug-vars .v', els => els.map(e => e.textContent));
  check('zmienne: i = 0, suma = 0', vars1.includes('i0') && vars1.includes('suma0'), JSON.stringify(vars1));
  await page.screenshot({ path: `${SHOTS}/10-debugger.png` });
  await page.keyboard.press('F10');
  await page.waitForFunction(() => document.querySelector('#debug-where')?.textContent.includes(':5'), null, { timeout: 5000 });
  check('F10: nastepna linia (5)', true);
  await page.keyboard.press('F8'); // wznow -> znowu linia 4 (i = 1)
  await page.waitForFunction(() => [...document.querySelectorAll('#debug-vars .v')].some(e => e.textContent === 'i1'), null, { timeout: 5000 });
  check('F8: wznowienie do kolejnego trafienia (i = 1)', true);
  await clickGutter(4); // usun punkt w trakcie
  await page.keyboard.press('F8');
  await waitStatus(/Program zakończony/, 10000);
  check('usuniecie punktu w trakcie -> program konczy', (await page.textContent('#console')).includes('suma 10'));
  // start krokowy: F10 gdy program nie dziala
  await page.keyboard.press('F10');
  await page.waitForSelector('#debug:not(.hidden)', { timeout: 10000 });
  check('F10 przed startem: zatrzymanie na 1. linii', (await page.textContent('#debug-where')).includes('main.py:1'));
  await page.click('#btn-stop');
  await waitStatus(/Zatrzymany/, 5000);

  // ---------------------------------------------------------------- 8: link
  await S(() => window.__ev3sim.editor.loadFiles([{ name: 'main.py', code: '# glowny\nimport pomoc\n' }, { name: 'pomoc.py', code: 'X = 42\n' }], 'main.py'));
  await page.click('#board-menu summary');
  await page.click('#templates button:nth-child(2)');
  await page.click('#btn-share');
  await page.waitForTimeout(300);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  check('link skopiowany', link.includes('#p='), `${link.length} znakow`);
  const other = await ctx.newPage();
  await other.goto(link);
  await other.waitForSelector('.file-tab');
  const otherTabs = await other.$$eval('.file-tab .file-name', e => e.map(x => x.textContent));
  const otherWorld = await other.evaluate(() => window.__ev3sim.store.world.name);
  check('link otwiera pliki i plansze', JSON.stringify(otherTabs) === '["main.py","pomoc.py"]' && otherWorld.includes('Arena'), `${otherTabs} / ${otherWorld}`);
  check('link: hash usuniety z paska adresu', !other.url().includes('#p='));
  check('link: toast z przywroceniem', (await other.textContent('#toast')).includes('Przywróć moje'));
  await other.screenshot({ path: `${SHOTS}/11-z-linku.png` });
  await other.close();

  // ---------------------------------------------------------------- wersje API
  await page.click('#board-menu summary');
  await page.click('#templates button:nth-child(1)');
  await S(() => window.__ev3sim.editor.loadFiles([{ name: 'main.py', code: '' }], 'main.py'));
  await page.selectOption('#api', 'auto');
  await page.click('[data-speed="0"]');
  for (const [ex, label, expect] of [['movetank', 'ev3dev2', 'koniec'], ['drivebase', 'Pybricks', 'bok 4']]) {
    await page.selectOption('#examples', ex);
    await page.waitForTimeout(400);
    const autoLabel = await page.$eval('#api option[value="auto"]', o => o.textContent);
    check(`Auto rozpoznaje ${label} z importow`, autoLabel.includes(label), autoLabel);
    await page.click('#btn-run');
    await waitStatus(/Program zakończony|Błąd/);
    check(`${ex}: przebieg do konca`, (await page.textContent('#console')).includes(expect), await statusText());
  }
  // wybrana wersja niezgodna z importem: ostrzezenie przy liscie i blad jak na kostce
  await page.selectOption('#api', 'v1');
  await page.waitForTimeout(100);
  check('niezgodna wersja: ostrzezenie przy wyborze', await page.$eval('#api', el => el.classList.contains('mismatch')));
  await page.click('#btn-run');
  await waitStatus(/Błąd/);
  check('niezgodna wersja: ModuleNotFoundError z podpowiedzia', (await page.textContent('#console')).includes("Biblioteki 'pybricks' nie ma na kostce"));
  await page.selectOption('#api', 'auto');
  // przyklad innej wersji przelacza wybor
  await page.selectOption('#api', 'v1');
  await page.selectOption('#examples', 'movetank');
  check('przyklad ev3dev2 przelacza wersje na ev3dev2', (await page.$eval('#api', el => el.value)) === 'v2');
  await page.click('#btn-run');
  await waitStatus(/Program zakończony|Błąd/);
  check('MoveTank/MoveSteering dziala', (await page.textContent('#console')).includes('koniec'), await statusText());
  await page.screenshot({ path: `${SHOTS}/12-wersje-api.png` });
  await page.selectOption('#api', 'auto');

  // ---------------------------------------------------------------- proste przyklady z plansza
  await page.selectOption('#examples', 'linia');
  const lw = await S(() => ({ name: window.__ev3sim.store.world.name, s: window.__ev3sim.store.robot.sensors.map(x => x.port + ':' + x.type).join(',') }));
  check('przyklad linia: plansza + czujnik koloru na in4', lw.name === 'Trasa z linią' && lw.s.includes('in4:color'), JSON.stringify(lw));
  await page.click('[data-speed="0"]');
  await page.click('#btn-run');
  await waitStatus(/Program zakończony|Błąd/);
  check('przyklad linia: przebieg bez bledu', (await statusText()).startsWith('Program zakończony'), await statusText());
  await page.screenshot({ path: `${SHOTS}/13-linia.png` });
  await page.selectOption('#examples', 'sciana');
  await page.click('#btn-run');
  await waitStatus(/Program zakończony|Błąd/);
  check('przyklad sciana: bez kolizji', /kolizje\s*0/.test((await page.textContent('.result')).replace(/\s+/g, ' ')));
  await page.screenshot({ path: `${SHOTS}/14-sciana.png` });
  // Cofnij przywraca plansze, kod i robota
  await page.selectOption('#examples', 'odbijanie');
  await page.click('#toast button');
  const back = await S(() => ({ name: window.__ev3sim.store.world.name, touch: window.__ev3sim.store.robot.sensors.some(x => x.type === 'touch') }));
  check('Cofnij po przykladzie przywraca plansze i czujniki', back.name.startsWith('Pokój') && !back.touch, JSON.stringify(back));

  // ---------------------------------------------------------------- kolor tasmy z karty wlasciwosci
  await page.click('#board-menu summary');
  await page.click('#templates button:nth-child(1)');
  await page.keyboard.press('Escape');
  const cross = await S(() => { const { stage, store } = window.__ev3sim; const o = store.world.objects.find(x => x.kind === 'cross'); return stage.cam.toScreen(o.x, o.y); });
  await page.mouse.click(box.x + cross.x, box.y + cross.y);
  await page.click('#props .swatch[title="Czerwony"]');
  const crossColor = await S(() => window.__ev3sim.store.selectedObject?.color);
  check('kolor punktu X z karty wlasciwosci', crossColor === 'red', String(crossColor));
  await page.screenshot({ path: `${SHOTS}/15-kolory.png` });
  // strzalka selecta nie przy samej krawedzi
  const pad = await page.$eval('#examples', el => getComputedStyle(el).paddingRight);
  check('select: odstep strzalki od krawedzi', parseFloat(pad) >= 28, pad);
  const title = await page.$eval('.palette-title', el => el.scrollWidth <= el.clientWidth);
  check('paleta: tytul miesci sie', title);

  // ciemny motyw
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('#board-menu summary');
  await page.click('#templates button:nth-child(1)');
  await loadUser('zad2');
  await page.click('[data-speed="0"]');
  await page.click('#btn-run');
  await waitStatus(/Program zakończony/);
  await page.screenshot({ path: `${SHOTS}/8-ciemny.png` });

  check('brak bledow JS na stronie', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
} catch (e) {
  failed++;
  console.log('FAIL wyjatek:', e.message);
  await page.screenshot({ path: `${SHOTS}/blad-testu.png` }).catch(() => {});
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? `\n${failed} test(y) nie przeszly` : '\nWszystkie testy E2E OK');
process.exit(failed ? 1 : 0);
