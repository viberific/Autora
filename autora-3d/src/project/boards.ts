/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Boards and modules a person can buy by name, with what their datasheets say of them: only what has to be known to wire one up
 * and to try it out. Nothing here is a gadget to copy. A design may use any other part the same way, by writing its figures and
 * where they are from (project/electronics.ts).
 */
export interface Board {
  label: string;
  /** What its pins give and stand, V. */
  logic: number;
  /** What it is fed with: from, to, V; the rail that usually does it; and its own amps at their most. */
  feed: [number, number]; rail: number; amps: number;
  /** Each pin and what it can do: d on and off, p pulses out (a duty), a reads volts, i counts quick pulses, n only in. */
  pins: string;
  /** Kept for the two-wire bus that many sensors share. */
  bus: [string, string];
  /** How finely it reads volts, bits. */
  bits: number;
  radio: string[];
  code: 'arduino' | 'python';
  /** Long, wide, high, mm. */
  size: [number, number, number];
  good: string;
  from: string;
}

export const BOARDS: Record<string, Board> = {
  esp32: {
    label: 'ESP32 DevKit (ESP32-WROOM-32)', logic: 3.3, feed: [4.7, 5.5], rail: 5, amps: 0.5,
    pins: '13dpi 14dpi 16dpi 17dpi 18dpi 19dpi 23dpi 25dpi 26dpi 27dpi 4dpi 32dpai 33dpai 34ain 35ain 36ain 39ain', bus: ['21', '22'], bits: 12,
    radio: ['esp-now', 'wifi', 'bluetooth'], code: 'arduino', size: [55, 28, 13],
    good: 'most control, and anything by radio: Wi-Fi, Bluetooth and board to board are built in', from: 'Espressif ESP32-WROOM-32 datasheet',
  },
  arduino_nano: {
    label: 'Arduino Nano (ATmega328P)', logic: 5, feed: [4.7, 5.5], rail: 5, amps: 0.05,
    pins: '2di 3dpi 4d 5dp 6dp 7d 8d 9dp 10dp 11dp 12d A0da A1da A2da A3da A6an A7an', bus: ['A4', 'A5'], bits: 10,
    radio: [], code: 'arduino', size: [45, 18, 18], good: 'small simple control with 5 V parts', from: 'Arduino Nano and Microchip ATmega328P datasheets',
  },
  arduino_uno: {
    label: 'Arduino Uno R3 (ATmega328P)', logic: 5, feed: [4.7, 5.5], rail: 5, amps: 0.05,
    pins: '2di 3dpi 4d 5dp 6dp 7d 8d 9dp 10dp 11dp 12d A0da A1da A2da A3da', bus: ['A4', 'A5'], bits: 10,
    radio: [], code: 'arduino', size: [69, 54, 15], good: 'the same as a Nano, bigger, with sockets to plug wires into', from: 'Arduino Uno R3 and Microchip ATmega328P datasheets',
  },
  arduino_mega: {
    label: 'Arduino Mega 2560', logic: 5, feed: [4.7, 5.5], rail: 5, amps: 0.1,
    pins: '2dpi 3dpi 18di 19di 4dp 5dp 6dp 7dp 8dp 9dp 10dp 11dp 12dp 13dp 44dp 45dp 46dp 22d 23d 24d 25d 26d 27d 28d 29d 30d 31d 32d 33d 34d 35d 36d 37d 38d 39d 40d 41d 42d 43d A0da A1da A2da A3da A4da A5da A6da A7da A8da A9da A10da A11da A12da A13da A14da A15da', bus: ['20', '21'], bits: 10,
    radio: [], code: 'arduino', size: [102, 54, 15], good: 'many motors, switches and sensors at once', from: 'Arduino Mega 2560 datasheet',
  },
  pico: {
    label: 'Raspberry Pi Pico (RP2040)', logic: 3.3, feed: [1.8, 5.5], rail: 5, amps: 0.1,
    pins: '0dpi 1dpi 2dpi 3dpi 6dpi 7dpi 8dpi 9dpi 10dpi 11dpi 12dpi 13dpi 14dpi 15dpi 16dpi 17dpi 18dpi 19dpi 20dpi 21dpi 22dpi 26dpai 27dpai 28dpai', bus: ['4', '5'], bits: 12,
    radio: [], code: 'arduino', size: [51, 21, 4], good: 'quick, exact timing at a low price', from: 'Raspberry Pi Pico datasheet',
  },
  raspberry_pi: {
    label: 'Raspberry Pi 4 or 5', logic: 3.3, feed: [4.8, 5.25], rail: 5, amps: 3,
    pins: '4di 5di 6di 7d 8d 9di 10di 11di 12dpi 13dpi 16di 17di 18dpi 19dpi 20di 21di 22di 23di 24di 25di 26di 27di', bus: ['2', '3'], bits: 0,
    radio: ['wifi', 'bluetooth'], code: 'python', size: [85, 56, 20],
    good: 'a camera, a screen, a web page, or sums too heavy for a small board; it runs Linux, so it is not for exact timing', from: 'Raspberry Pi 4 Model B and 5 datasheets',
  },
};

export type Wiring = 'volts' | 'switch' | 'pulses' | 'bus' | 'echo' | 'one wire' | 'serial' | 'camera';
/** What a sensor tells and how: only its figures; what it reads in the machine is the design's to say. */
export interface SensorModule { label: string; wiring: Wiring; range?: [string, string]; step?: string; every?: string; lag?: string; noise?: string; feed: [number, number]; gives: number | 'feed' | 'open'; amps: number; from: string; what: string }
export const SENSORS: Record<string, SensorModule> = {
  potentiometer: { label: 'Potentiometer, 10 kΩ', what: 'an angle or a slide', wiring: 'volts', feed: [3, 5.5], gives: 'feed', amps: 0.0005, from: 'any 10 kΩ linear pot' },
  hall_switch: { label: 'Hall switch (A3144 or US5881) and a magnet', what: 'a magnet going by: speed, or end of travel', wiring: 'pulses', feed: [4.5, 24], gives: 'open', amps: 0.009, from: 'Allegro A3144 datasheet' },
  encoder: { label: 'Magnetic or optical encoder, two channels', what: 'turning, both ways', wiring: 'pulses', feed: [3.3, 5.5], gives: 'feed', amps: 0.01, from: 'the encoder\'s own sheet: say per_turn' },
  button: { label: 'Push button or limit switch', what: 'pressed or not', wiring: 'switch', feed: [1, 24], gives: 'open', amps: 0, from: 'any' },
  as5600: { label: 'AS5600 magnetic angle sensor', what: 'the angle of a shaft over a whole turn', wiring: 'bus', step: '0.088 deg', every: '1 ms', feed: [3, 5.5], gives: 3.3, amps: 0.0065, from: 'ams AS5600 datasheet' },
  mpu6050: { label: 'MPU-6050 tilt and turn sensor', what: 'acceleration and turning rate; tilt from both', wiring: 'bus', every: '5 ms', lag: '5 ms', feed: [3, 5.5], gives: 3.3, amps: 0.004, from: 'InvenSense MPU-6050 datasheet' },
  hc_sr04: { label: 'HC-SR04 ultrasonic distance', what: 'how far something is', wiring: 'echo', range: ['20 mm', '4000 mm'], step: '3 mm', every: '60 ms', feed: [4.5, 5.5], gives: 5, amps: 0.015, from: 'HC-SR04 datasheet' },
  vl53l0x: { label: 'VL53L0X laser distance', what: 'how far something is, in a small spot', wiring: 'bus', range: ['30 mm', '2000 mm'], step: '1 mm', every: '33 ms', noise: '10 mm', feed: [2.8, 5.5], gives: 3.3, amps: 0.02, from: 'ST VL53L0X datasheet' },
  ds18b20: { label: 'DS18B20 thermometer', what: 'temperature, in water too', wiring: 'one wire', range: ['-55 °C', '125 °C'], step: '0.0625 K', every: '750 ms', lag: '5 s', feed: [3, 5.5], gives: 'open', amps: 0.0015, from: 'Maxim DS18B20 datasheet' },
  ntc: { label: 'NTC thermistor, 10 kΩ, with a 10 kΩ resistor', what: 'temperature, cheap and quick', wiring: 'volts', lag: '2 s', noise: '0.3 K', feed: [3, 5.5], gives: 'feed', amps: 0.0003, from: 'the thermistor\'s own sheet' },
  hx711: { label: 'Load cell with an HX711', what: 'a force or a weight', wiring: 'serial', every: '100 ms', feed: [2.7, 5.5], gives: 'feed', amps: 0.0015, from: 'Avia HX711 datasheet' },
  acs712: { label: 'ACS712 current sensor', what: 'amps in a wire, both ways', wiring: 'volts', feed: [4.5, 5.5], gives: 5, amps: 0.01, from: 'Allegro ACS712 datasheet' },
  bme280: { label: 'BME280 air sensor', what: 'pressure, temperature and damp', wiring: 'bus', every: '100 ms', lag: '1 s', feed: [1.8, 5.5], gives: 3.3, amps: 0.001, from: 'Bosch BME280 datasheet' },
  battery_volts: { label: 'Two resistors across the battery', what: 'the battery\'s own volts', wiring: 'volts', noise: '0.05 V', feed: [0, 1000], gives: 3.3, amps: 0.0001, from: 'two 1% resistors' },
  camera: { label: 'Camera', what: 'a picture', wiring: 'camera', every: '33 ms', feed: [3, 5.5], gives: 3.3, amps: 0.25, from: 'the camera\'s own sheet' },
};

/** What lets a board's signal steer something: a motor's driver, or a switch for anything that is on or off. */
export interface DriverModule { label: string; feed: [number, number]; amps: number; ohms: number; /** It holds its own current, and can be told amps. */ limits?: boolean; both: boolean; /** What its signal must be at least, V. */ signal: number; pins: string; hertz: number; channels: number; from: string; max_motor?: 'brushless' }
export const DRIVERS: Record<string, DriverModule> = {
  tb6612: { label: 'TB6612FNG, two motors', feed: [4.5, 13.5], amps: 1.2, ohms: 0.5, both: true, signal: 2, pins: 'pdd', hertz: 20000, channels: 2, from: 'Toshiba TB6612FNG datasheet' },
  drv8833: { label: 'DRV8833, two small motors', feed: [2.7, 10.8], amps: 1.5, ohms: 0.36, limits: true, both: true, signal: 2, pins: 'pp', hertz: 20000, channels: 2, from: 'Texas Instruments DRV8833 datasheet' },
  l298n: { label: 'L298N, two motors (old: it loses about 2 V)', feed: [7, 35], amps: 2, ohms: 1, both: true, signal: 2.3, pins: 'pdd', hertz: 5000, channels: 2, from: 'ST L298 datasheet' },
  bts7960: { label: 'BTS7960 module (IBT-2)', feed: [5.5, 27], amps: 20, ohms: 0.016, both: true, signal: 1.75, pins: 'ppd', hertz: 20000, channels: 1, from: 'Infineon BTS7960 datasheet; 20 A with its heat sink' },
  speed_controller: { label: 'Speed controller that holds a current (VESC type)', feed: [10, 57], amps: 50, ohms: 0.006, limits: true, both: true, signal: 2, pins: 's', hertz: 20000, channels: 1, from: 'VESC 6 hardware page', max_motor: 'brushless' },
  hobby_esc: { label: 'Hobby speed controller, one way', feed: [6, 26], amps: 30, ohms: 0.01, both: false, signal: 2.5, pins: 'p', hertz: 50, channels: 1, from: 'its own sheet', max_motor: 'brushless' },
  mosfet: { label: 'Logic MOSFET module, on and off or dimmed', feed: [0, 30], amps: 10, ohms: 0.03, both: false, signal: 2.8, pins: 'p', hertz: 1000, channels: 1, from: 'for example an IRLB8721 datasheet' },
  relay: { label: 'Relay module', feed: [0, 30], amps: 10, ohms: 0.05, both: false, signal: 2.5, pins: 'd', hertz: 0, channels: 1, from: 'its own sheet' },
  a4988: { label: 'A4988 stepper driver', feed: [8, 35], amps: 1, ohms: 0.6, limits: true, both: true, signal: 2.1, pins: 'pd', hertz: 20000, channels: 1, from: 'Allegro A4988 datasheet; 1 A without a heat sink' },
};

/** Servos by name: it is told an angle and goes there by itself. */
export interface ServoModule { label: string; feed: [number, number]; torque: string; speed: string; range: string; amps: number; size: [number, number, number]; from: string }
export const SERVOS: Record<string, ServoModule> = {
  sg90: { label: 'SG90 micro servo', feed: [4.8, 6], torque: '0.17 N·m', speed: '600 deg/s', range: '180 deg', amps: 0.7, size: [23, 12, 29], from: 'Tower Pro SG90 sheet' },
  mg996r: { label: 'MG996R servo', feed: [4.8, 7.2], torque: '0.92 N·m', speed: '315 deg/s', range: '180 deg', amps: 2.5, size: [41, 20, 43], from: 'Tower Pro MG996R sheet' },
};

/** Cells and packs. Volts: empty, usual, full. `most`: amps one gives without harm. */
export interface Cell { label: string; volts: [number, number, number]; ah: number; ohms: number; most: number; kg: number; size: [number, number, number]; lithium?: boolean; from: string }
export const CELLS: Record<string, Cell> = {
  '18650': { label: '18650 lithium-ion cell', volts: [3, 3.6, 4.2], ah: 2.5, ohms: 0.025, most: 20, kg: 0.045, size: [18.5, 18.5, 65], lithium: true, from: 'Samsung INR18650-25R datasheet' },
  '21700': { label: '21700 lithium-ion cell', volts: [3, 3.6, 4.2], ah: 4, ohms: 0.015, most: 30, kg: 0.07, size: [21.5, 21.5, 70], lithium: true, from: 'Samsung INR21700-40T datasheet' },
  lipo: { label: 'Lithium-polymer cell', volts: [3.3, 3.7, 4.2], ah: 2.2, ohms: 0.008, most: 44, kg: 0.05, size: [105, 34, 8], lithium: true, from: 'the pack\'s own sheet' },
  lifepo4: { label: 'Lithium iron phosphate cell', volts: [2.5, 3.2, 3.65], ah: 6, ohms: 0.008, most: 18, kg: 0.14, size: [33, 33, 70], lithium: true, from: 'the cell\'s own sheet' },
  aa: { label: 'AA NiMH cell', volts: [1, 1.2, 1.4], ah: 2, ohms: 0.04, most: 4, kg: 0.03, size: [14.5, 14.5, 50], from: 'Panasonic Eneloop datasheet' },
  lead: { label: 'Lead-acid battery, 12 V', volts: [10.5, 12, 12.8], ah: 7, ohms: 0.025, most: 50, kg: 2.2, size: [151, 65, 95], from: 'the battery\'s own sheet' },
};
