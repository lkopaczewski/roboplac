// Okno pomocy: co potrafi symulator i jak go uzywac. Otwierane ikona "?" w
// gornym pasku albo klawiszem "?" (poza polami tekstowymi i edytorem).
import { icons } from './icons';

const SECTIONS: { id: string; title: string; body: string }[] = [
  {
    id: 'start',
    title: 'Szybki start',
    body: `
      <p>RoboPlac to symulator robota LEGO EV3 z napędem różnicowym. Program w Pythonie,
      napisany na kostkę, działa tu <b>bez zmian</b>. Python uruchamia się w przeglądarce,
      a silniki, czujniki i <code>sleep()</code> są podłączone do symulacji.</p>
      <ol>
        <li>Wybierz program z listy <b>Przykłady…</b> nad edytorem. Wczyta się razem z pasującą planszą i czujnikami.</li>
        <li>Kliknij <b>Uruchom</b> albo naciśnij <kbd>⌘/Ctrl</kbd>+<kbd>↵</kbd>.</li>
        <li>Patrz na planszę i panel po prawej: pozycję, silniki, czujniki i wykresy.</li>
        <li>Zmień coś w kodzie (każdy przykład ma komentarz „Spróbuj:”) i uruchom ponownie.</li>
      </ol>`,
  },
  {
    id: 'run',
    title: 'Uruchamianie',
    body: `
      <ul>
        <li><b>Uruchom / Pauza</b> (<kbd>F8</kbd>) - start programu, a w trakcie: wstrzymanie i wznowienie.</li>
        <li><b>Stop</b> działa jak Ctrl+C na kostce: program dostaje <code>KeyboardInterrupt</code>, więc blok <code>finally:</code> się wykona.</li>
        <li><b>Reset</b> stawia robota z powrotem na starcie i czyści ślad.</li>
        <li><b>Prędkość</b> 0.5× … 10× albo <b>max</b> (bez czekania). Czas symulacji płynie tylko w <code>sleep()</code> programu, tak jak na kostce.</li>
        <li>Podczas symulacji plansza jest zablokowana. Edytować można po zatrzymaniu.</li>
      </ul>`,
  },
  {
    id: 'code',
    title: 'Program i pliki',
    body: `
      <ul>
        <li><b>Zakładki plików</b> nad edytorem: <b>+</b> dodaje plik, dwuklik zmienia nazwę, <b>▶</b> wybiera plik uruchamiany. W pliku głównym działa zwykłe <code>import robot</code>.</li>
        <li><b>Otwórz</b> wczytuje pliki <code>.py</code> z dysku, <b>Pobierz</b> zapisuje aktywny plik.</li>
        <li><b>Wersja API</b> (lista obok przykładów) działa jak system na kostce. <b>Auto</b> udostępnia wszystkie biblioteki i rozpoznaje wersję po importach.</li>
        <li><b>Konsola</b> pod edytorem pokazuje to, co wypisuje <code>print()</code>, i komunikaty błędów.</li>
      </ul>
      <table>
        <tr><th>Wersja</th><th>Import</th></tr>
        <tr><td>ev3dev v1 (jessie)</td><td><code>from ev3dev.ev3 import *</code></td></tr>
        <tr><td>ev3dev2 (stretch)</td><td><code>from ev3dev2.motor import …</code></td></tr>
        <tr><td>EV3 MicroPython (Pybricks)</td><td><code>from pybricks.ev3devices import …</code></td></tr>
      </table>`,
  },
  {
    id: 'debug',
    title: 'Debugger',
    body: `
      <ul>
        <li>Kliknij na lewym marginesie edytora, żeby postawić <b>punkt zatrzymania</b>.</li>
        <li><kbd>F10</kbd> - następna linia bez wchodzenia do funkcji. Przed startem uruchamia program i zatrzymuje go na 1. linii.</li>
        <li><kbd>F11</kbd> - następna linia z wejściem do funkcji.</li>
        <li><kbd>F8</kbd> - wznów / pauza.</li>
        <li>W czasie pauzy pod edytorem widać <b>zmienne lokalne</b> i pola obiektów. Pole „Filtruj zmienne” zawęża listę.</li>
      </ul>`,
  },
  {
    id: 'board',
    title: 'Plansza',
    body: `
      <ul>
        <li><b>Przeciągnij</b> element z palety <b>Dodaj</b> na planszę albo kliknij go, żeby dodać na środku: przeszkoda, walec, taśma, punkt X, boks.</li>
        <li>Zaznaczony element możesz <b>przesunąć</b>, zmienić jego <b>rozmiar</b> narożnikami i <b>obrócić</b> kółkiem u góry. W karcie właściwości ustawisz wymiary, kolor i podpis.</li>
        <li>Złap <b>robota</b>, żeby ustawić start. Kółkiem obracasz kierunek.</li>
        <li>Przeciąganie pustego miejsca przesuwa widok, a kółko myszy przybliża i oddala.</li>
        <li>Menu planszy (obok nazwy): <b>szablony</b>, <b>import</b> (.json albo .xml z pysimiam), <b>eksport</b> do .json, czyszczenie.</li>
        <li>Na dole: <b>przyciąganie</b> do siatki 5 cm i współrzędne kursora. W prawym dolnym rogu: śledzenie robota i zoom.</li>
        <li><b>Kolory</b> taśm i punktów rozpoznaje czujnik koloru. Kolor przeszkód jest tylko wizualny.</li>
      </ul>`,
  },
  {
    id: 'robot',
    title: 'Robot i czujniki',
    body: `
      <p>Zakładka <b>Robot</b> nad edytorem:</p>
      <ul>
        <li><b>Napęd</b>: promień koła R, rozstaw kół L, impulsy enkodera na obrót N, obroty przy 100% i porty silników.</li>
        <li><b>Realizm</b>: bezwładność silnika τ i losowy poślizg kół. Przy poślizgu odometria rozjeżdża się z rzeczywistością.</li>
        <li><b>Czujniki</b>: dodaj czujnik do portu in1-in4 i ustaw jego położenie oraz kąt względem osi kół.</li>
        <li><b>Gotowe konfiguracje</b>: EV3 z IR + US + IR, bez czujników, z czujnikiem koloru.</li>
      </ul>
      <table>
        <tr><th>Czujnik</th><th>Co zwraca</th></tr>
        <tr><td>Podczerwień (IR)</td><td><code>proximity</code> 0-100 (≈ cm / 0,7), zasięg 70 cm</td></tr>
        <tr><td>Ultradźwiękowy (US)</td><td>odległość w cm (Pybricks: mm), zasięg 255 cm</td></tr>
        <tr><td>Kolor</td><td>odbite światło w % (czarny ~6, podłoga ~62) albo kod koloru taśmy</td></tr>
        <tr><td>Żyroskop</td><td>kąt i prędkość obrotu</td></tr>
        <tr><td>Dotyk</td><td>wciśnięty, gdy robot uderzy w przeszkodę</td></tr>
      </table>`,
  },
  {
    id: 'telemetry',
    title: 'Panel danych',
    body: `
      <ul>
        <li><b>Pozycja</b> rzeczywista robota: x, y, kąt, prędkość.</li>
        <li><b>Silniki</b>: tryb, zadana moc, obroty i enkoder każdego koła.</li>
        <li><b>Czujniki</b>: aktualne odczyty wszystkich czujników.</li>
        <li><b>Zmienne programu</b>: wpisz dowolne wyrażenie Pythona (np. <code>robot.phi</code>), a jego wartość będzie odświeżana na żywo.</li>
        <li><b>Wykresy</b>: ruch, moc silników i czujniki w czasie.</li>
      </ul>`,
  },
  {
    id: 'result',
    title: 'Wynik i eksport',
    body: `
      <ul>
        <li>Po przebiegu pojawia się <b>Wynik</b>: czas, przebyta droga, liczba kolizji i końcowa pozycja.</li>
        <li>Jeśli na planszy jest boks z podpisem „Meta” (albo kilka boksów), wynik powie, czy robot w nim stanął i jak daleko od środka.</li>
        <li><b>PNG planszy</b>: obraz z jasnym tłem, śladem i wynikiem w nagłówku.</li>
        <li><b>CSV (Excel)</b>: dane co 0,05 s ze średnikiem i przecinkiem dziesiętnym. <b>CSV</b>: z przecinkiem i kropką (Python, Matlab).</li>
      </ul>`,
  },
  {
    id: 'share',
    title: 'Udostępnianie i zapis',
    body: `
      <ul>
        <li><b>Udostępnij</b> kopiuje link z programem (wszystkie pliki), planszą i robotem. Dane są skompresowane w części <code>#</code> adresu i nie trafiają na żaden serwer.</li>
        <li>Program, plansza i ustawienia zapisują się automatycznie w przeglądarce, więc po odświeżeniu strony wszystko zostaje.</li>
      </ul>`,
  },
  {
    id: 'keys',
    title: 'Skróty klawiszowe',
    body: `
      <div class="help-keys">
        <span><kbd>⌘/Ctrl</kbd> <kbd>↵</kbd></span><span>uruchom</span>
        <span><kbd>F8</kbd></span><span>wznów / pauza</span>
        <span><kbd>F10</kbd> / <kbd>F11</kbd></span><span>krok / krok z wejściem</span>
        <span><kbd>⌘/Ctrl</kbd> <kbd>Z</kbd></span><span>cofnij zmianę planszy</span>
        <span><kbd>⌘/Ctrl</kbd> <kbd>⇧</kbd> <kbd>Z</kbd></span><span>ponów</span>
        <span><kbd>⌘/Ctrl</kbd> <kbd>D</kbd></span><span>duplikuj element</span>
        <span><kbd>Del</kbd></span><span>usuń element</span>
        <span><kbd>R</kbd></span><span>obróć o 15°</span>
        <span><kbd>← ↑ → ↓</kbd></span><span>przesuń o 1 cm</span>
        <span><kbd>Alt</kbd></span><span>bez przyciągania do siatki</span>
        <span><kbd>F</kbd></span><span>dopasuj widok</span>
        <span><kbd>+</kbd> / <kbd>-</kbd></span><span>przybliż / oddal</span>
        <span><kbd>Esc</kbd></span><span>odznacz / zamknij okno</span>
        <span><kbd>?</kbd></span><span>ta pomoc</span>
      </div>`,
  },
];

export function initHelp(button: HTMLElement) {
  const dlg = document.createElement('dialog');
  dlg.className = 'help-dialog';
  dlg.setAttribute('aria-labelledby', 'help-title');
  dlg.innerHTML = `
    <header class="help-head">
      <h2 id="help-title">Jak korzystać z RoboPlac</h2>
      <button class="icon-btn" data-close title="Zamknij (Esc)" aria-label="Zamknij">${icons.close}</button>
    </header>
    <div class="help-main">
      <nav class="help-nav">
        ${SECTIONS.map(s => `<a href="#help-${s.id}">${s.title}</a>`).join('')}
      </nav>
      <div class="help-body">
        ${SECTIONS.map(s => `<section id="help-${s.id}"><h3>${s.title}</h3>${s.body}</section>`).join('')}
      </div>
    </div>`;
  document.body.append(dlg);

  const body = dlg.querySelector<HTMLElement>('.help-body')!;
  dlg.querySelector('[data-close]')!.addEventListener('click', () => dlg.close());
  // klik w tlo (poza oknem) zamyka
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  // spis tresci: przewijanie wewnatrz okna, bez zmiany adresu (# trzyma link udostepniania)
  dlg.querySelectorAll<HTMLAnchorElement>('.help-nav a').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const target = body.querySelector<HTMLElement>(a.getAttribute('href')!);
    if (target) body.scrollTo({ top: target.offsetTop - body.offsetTop, behavior: 'smooth' });
  }));

  const open = () => { if (!dlg.open) { dlg.showModal(); body.scrollTop = 0; } };
  button.addEventListener('click', open);
  window.addEventListener('keydown', e => {
    if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, [contenteditable="true"], .cm-editor')) return;
    e.preventDefault();
    open();
  });
}
