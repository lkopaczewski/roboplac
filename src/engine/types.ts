// Wspolne typy symulatora. Jednostki: cm, sekundy, katy w stopniach w danych
// zapisywanych (plansza, konfiguracja), radiany w obliczeniach.

export type Vec = { x: number; y: number };

/** Rodzaje obiektow na planszy. */
export type ObjectKind =
  | 'rect'          // przeszkoda prostokatna (sciana, klocek)
  | 'circle'        // przeszkoda okragla (walec)
  | 'polygon'       // przeszkoda wielokatna (np. z importu XML)
  | 'line'          // tasma na podlodze
  | 'cross'         // punkt X na podlodze
  | 'bracket'       // boks (3 boki, otwarty w strone +x lokalnie)
  | 'floorPolygon'; // dowolny ksztalt na podlodze

export interface WorldObject {
  id: string;
  kind: ObjectKind;
  x: number;        // srodek [cm]
  y: number;
  rot: number;      // [stopnie]
  w: number;        // szerokosc (lokalnie wzdluz x) [cm]
  h: number;        // wysokosc (lokalnie wzdluz y) [cm]
  points?: Vec[];   // dla polygon/floorPolygon - wierzcholki lokalne [cm]
  label?: string;
  color?: ColorId;  // brak = domyslny (czarna tasma / szara przeszkoda)
}

/** Kolory rozpoznawane przez czujnik koloru EV3 (kody jak w ev3dev). */
export type ColorId = 'black' | 'blue' | 'green' | 'yellow' | 'red' | 'white' | 'brown';

export const COLORS: Record<ColorId, { label: string; hex: string; code: number; reflect: number }> = {
  black: { label: 'Czarny', hex: '#1d2128', code: 1, reflect: 6 },
  blue: { label: 'Niebieski', hex: '#2563eb', code: 2, reflect: 14 },
  green: { label: 'Zielony', hex: '#16a34a', code: 3, reflect: 18 },
  yellow: { label: 'Żółty', hex: '#eab308', code: 4, reflect: 56 },
  red: { label: 'Czerwony', hex: '#dc2626', code: 5, reflect: 44 },
  white: { label: 'Biały', hex: '#ffffff', code: 6, reflect: 80 },
  brown: { label: 'Brązowy', hex: '#8b5a2b', code: 7, reflect: 22 },
};
/** Podloga planszy - biala, odbija ok. 62%. */
export const FLOOR_REFLECT = 62;
export const COLOR_NAMES = ['NoColor', 'Black', 'Blue', 'Green', 'Yellow', 'Red', 'White', 'Brown'];

export interface Pose {
  x: number;
  y: number;
  theta: number; // [stopnie] w danych planszy
}

export interface World {
  name: string;
  start: Pose;
  objects: WorldObject[];
}

export type SensorType = 'ir' | 'us' | 'color' | 'gyro' | 'touch';

export interface SensorConfig {
  port: string;     // in1..in4
  type: SensorType;
  x: number;        // polozenie w ukladzie robota [cm]
  y: number;
  angle: number;    // [stopnie]
}

export interface RobotConfig {
  wheelRadius: number;   // R [cm]
  wheelBase: number;     // L [cm]
  ticksPerRev: number;   // N
  maxRpm: number;        // obroty kola przy 100% mocy
  motorTau: number;      // stala czasowa silnika [s] (0 = natychmiast)
  slip: number;          // szum poslizgu kol [%] (wplywa na ruch, nie na enkoder)
  leftPort: string;
  rightPort: string;
  sensors: SensorConfig[];
}

/** Zakresy i stozki czujnikow (jak w EV3). */
export const SENSOR_SPECS: Record<SensorType, { range: number; cone: number; label: string }> = {
  ir: { range: 70, cone: 10, label: 'Podczerwien (IR)' },
  us: { range: 255, cone: 20, label: 'Ultradzwiekowy (US)' },
  color: { range: 0, cone: 0, label: 'Kolor / swiatlo' },
  gyro: { range: 0, cone: 0, label: 'Zyroskop' },
  touch: { range: 0, cone: 0, label: 'Dotyk' },
};

export interface MotorTelemetry {
  port: string;
  mode: string;
  command: number;   // duty [%] albo speed_sp [deg/s]
  omega: number;     // rzeczywista predkosc katowa kola [rad/s]
  rpm: number;
  position: number;  // enkoder [stopnie]
}

export interface SensorTelemetry {
  port: string;
  type: SensorType;
  value: number;      // to, co zwroci glowna wlasciwosc czujnika
  unit: string;
  distance?: number;  // zmierzona odleglosc [cm] (IR/US) - do rysowania stozka
  hit?: boolean;      // czy cos jest w zasiegu
  colorCode?: number; // czujnik koloru: kod koloru pod czujnikiem (6 = biala podloga)
}

export interface SimSnapshot {
  t: number;
  x: number;
  y: number;
  theta: number;     // [rad]
  v: number;         // [cm/s]
  w: number;         // [rad/s]
  motors: MotorTelemetry[];
  sensors: SensorTelemetry[];
  colliding: boolean;
  collisions: number;
  pathLength: number;
}
