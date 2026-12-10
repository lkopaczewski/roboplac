# RoboPlac

Webowy symulator robota LEGO EV3 z napędem różnicowym. Program w Pythonie napisany
na kostkę (`from ev3dev.ev3 import *`) działa w przeglądarce **bez zmian**:
Python to Pyodide (w Web Workerze), a `LargeMotor`, czujniki i `sleep()` są
podłączone do symulacji fizyki.

## Uruchomienie

```bash
npm install        # kopiuje tez Pyodide do public/pyodide
npm run dev        # http://localhost:5173
npm run build      # wersja statyczna w dist/ (dowolny hosting, tez GitHub Pages)
```

## Testy

```bash
npm run test:engine   # Node: prawdziwy Pyodide, przyklady, API (+ ../zad2.py, ../zad3.py jesli sa)
npm run build && npm run test:e2e   # Chrome (Playwright): UI, drag & drop, pauza, stop...
```

## Jak to działa

- **Czas**: płynie tylko w `sleep()` programu. Po każdym kroku worker czeka tyle
  czasu rzeczywistego, ile trzeba (podzielone przez mnożnik prędkości), więc
  symulacja idzie w tempie programu - jak na kostce. Pętla czytająca enkoder bez
  `sleep()` też przesuwa czas.
- **Stop** działa jak Ctrl+C na kostce (`KeyboardInterrupt`), więc `finally:
  robot.stop()` się wykona.
- **Pauza, prędkość, podgląd zmiennych** idą przez `SharedArrayBuffer`
  (wymaga nagłówków COOP/COEP - `vite` je ustawia, a na hostingu statycznym
  dokłada je `public/coi-serviceworker.js`).

## Funkcje

- **Moduły**: zakładki plików nad edytorem (`+` nowy plik, dwuklik zmienia nazwę,
  ▶ wybiera plik uruchamiany). W pliku głównym zwykłe `import robot`.
- **Debugger**: klik na lewym marginesie = punkt zatrzymania. F10 - następna
  linia (przed startem: start i zatrzymanie na 1. linii), F11 - wejście do
  funkcji, F8 - wznów/pauza. W trakcie pauzy widać zmienne lokalne i pola obiektów.
- **Eksport**: po przebiegu „PNG planszy” (jasne tło, ślad, wynik w nagłówku) i
  CSV z danymi co 0,05 s - „CSV (Excel)” ze średnikiem i przecinkiem
  dziesiętnym, „CSV” z przecinkiem i kropką (Python, Matlab).
- **Udostępnij**: link z programem (wszystkie pliki), planszą i robotem.
  Dane są w części `#` adresu (skompresowane), nie trafiają na żaden serwer.

## Przykłady

Lista „Przykłady…” nad edytorem. Proste przykłady wczytują od razu pasującą
planszę i dokładają brakujące czujniki - wystarczy kliknąć Uruchom
(„Cofnij” w powiadomieniu przywraca poprzedni kod, planszę i robota).

| Przykład | Czego uczy | Plansza / czujniki |
|---|---|---|
| Stop przed ścianą | odczyt ultradźwięków, zwalnianie proporcjonalne | Ściana na wprost |
| Kwadrat na enkoderach | `run_to_rel_pos`, przeliczenie cm → stopnie koła | pusta |
| Koło i ósemka | napęd różnicowy: promień łuku z mocy kół | pusta |
| Jazda po linii | regulator P na czujniku koloru | Trasa z linią, kolor na in4 |
| Odbijanie od przeszkód | czujnik dotyku, losowy obrót | Arena z przeszkodami, dotyk na in4 |
| Kwadrat na żyroskopie | obrót o zadany kąt z żyroskopu | pusta, żyroskop na in4 |
| Jazda wzdłuż ściany | regulator P na bocznym IR + ultradźwięki z przodu | Pokój |

Każdy przykład ma w komentarzu „Spróbuj:” - co zmienić, żeby zobaczyć różnicę.
Testy (`npm run test:engine`) sprawdzają, że każdy robi to, co obiecuje.

## Kolory

Taśma, punkt X, boks i przeszkoda mają kolor do wyboru w karcie właściwości.
Czujnik koloru rozpoznaje kolory taśm jak EV3: `color` / `color_name` (v1, ev3dev2),
`color()` (Pybricks), a jasność odbitego światła zależy od barwy (czarny ~6%,
biała podłoga ~62%, czerwony ~44%...). Kolor przeszkód jest tylko wizualny.

## Wersje API (przełącznik nad edytorem)

| Wersja | Import | Co jest |
|---|---|---|
| ev3dev v1 (jessie) | `from ev3dev.ev3 import *` | jak niżej |
| ev3dev2 (stretch) | `from ev3dev2.motor import …` | `LargeMotor.on/off/on_for_*`, `SpeedPercent/RPM/DPS…`, `MoveTank`, `MoveSteering`, `MoveDifferential` (+ `ev3dev2.wheel`), `ev3dev2.sensor.lego` |
| EV3 MicroPython (Pybricks) | `from pybricks.ev3devices import …` | `Motor.run/run_angle/run_target/run_time/dc/angle`, `DriveBase` (mm, dodatni kąt = w prawo), czujniki (US w mm), `wait`, `StopWatch`, `EV3Brick` |

**Auto** udostępnia wszystkie biblioteki (wykrywa wersję po importach). Wybór
konkretnej wersji działa jak kostka z danym systemem - import innej biblioteki
kończy się `ModuleNotFoundError` z podpowiedzią.

## Obsługiwane API ev3dev v1

`LargeMotor`/`MediumMotor`: `run_direct`, `run_forever`, `run_timed`,
`run_to_abs_pos`, `run_to_rel_pos`, `stop`, `reset`, `position`, `speed`,
`duty_cycle_sp`, `state`, `wait_while/wait_until`.
`InfraredSensor.proximity` (0-100, ≈ cm/0,7), `UltrasonicSensor.distance_centimeters`,
`ColorSensor.reflected_light_intensity/color`, `GyroSensor.angle/rate`,
`TouchSensor.is_pressed`. `Sound`, `Leds`, `Button`, `Screen` - atrapy.

## Struktura

- `src/engine/` - fizyka, geometria, plansze, most Python↔symulacja (bez DOM)
- `src/worker.ts` - Pyodide + fizyka w Web Workerze
- `src/ui/` - edytor planszy (drag & drop), panele, wykresy, edytor kodu
- `src/examples/` - przykłady (.py) i ich katalog (`catalog.ts`)
