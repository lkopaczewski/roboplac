// Katalog przykladow: plik, wersja API, plansza i czujniki, ktorych potrzebuje.
// Kod (.py) wczytywany osobno - przez Vite w aplikacji, z dysku w testach.
import type { ApiVersion } from '../engine/runner';
import type { SensorConfig } from '../engine/types';

export interface Example {
  id: string;
  file: string;
  label: string;
  group: string;
  api: Exclude<ApiVersion, 'auto'>;
  /** id szablonu planszy (TEMPLATES) wczytywanego razem z przykladem */
  world?: string;
  /** czujniki dokladane do robota, jesli ich brakuje */
  sensors?: SensorConfig[];
}

const COLOR: SensorConfig = { port: 'in4', type: 'color', x: 9, y: 0, angle: 0 };
const TOUCH: SensorConfig = { port: 'in4', type: 'touch', x: 10.5, y: 0, angle: 0 };
const GYRO: SensorConfig = { port: 'in4', type: 'gyro', x: 0, y: 0, angle: 0 };

const SIMPLE = 'ev3dev v1 (jessie) - z planszą';
const V2 = 'ev3dev2 (stretch)';
const PB = 'EV3 MicroPython (Pybricks)';

export const EXAMPLES: Example[] = [
  { id: 'stop', file: 'stop_przed_sciana.py', label: 'Stop przed ścianą (ultradźwięki)', group: SIMPLE, api: 'v1', world: 'wall' },
  { id: 'kwadrat', file: 'kwadrat.py', label: 'Kwadrat na enkoderach', group: SIMPLE, api: 'v1', world: 'empty' },
  { id: 'kolo', file: 'kolo_osemka.py', label: 'Koło i ósemka (różne moce kół)', group: SIMPLE, api: 'v1', world: 'empty' },
  { id: 'linia', file: 'linia.py', label: 'Jazda po linii (czujnik koloru, regulator P)', group: SIMPLE, api: 'v1', world: 'line', sensors: [COLOR] },
  { id: 'odbijanie', file: 'odbijanie.py', label: 'Odbijanie od przeszkód (czujnik dotyku)', group: SIMPLE, api: 'v1', world: 'arena', sensors: [TOUCH] },
  { id: 'zyroskop', file: 'zyroskop.py', label: 'Kwadrat na żyroskopie', group: SIMPLE, api: 'v1', world: 'empty', sensors: [GYRO] },
  { id: 'sciana', file: 'wzdluz_sciany.py', label: 'Jazda wzdłuż ściany (IR + ultradźwięki)', group: SIMPLE, api: 'v1', world: 'room' },
  { id: 'pusty', file: 'pusty.py', label: 'Prosty start - jazda i obrót', group: SIMPLE, api: 'v1' },
  { id: 'movetank', file: 'movetank.py', label: 'MoveTank i MoveSteering - kwadrat', group: V2, api: 'v2', world: 'empty' },
  { id: 'drivebase', file: 'drivebase.py', label: 'DriveBase - kwadrat i czujnik', group: PB, api: 'pybricks', world: 'wall' },
];
