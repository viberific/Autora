/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import type { Control, Electronics, Output, Sensor } from './electronics';
import type { Node } from './formula';

/**
 * The program of a design's electronics written out for the real board: the same lines that were tried with the machine, and
 * round them the reading of each sensor and the steering of each output on the pins that were given out. What it cannot write
 * by itself (a sensor it has no reading of) is left as one plain function that says so, and stops the build until it is filled in.
 */
const num = (v: number) => { const t = Number(v.toPrecision(7)).toString(); return /[.e]/.test(t) ? t : `${t}.0`; };
const float = (v: number) => `${num(v)}f`;

interface Way { num: (v: number) => string; fn: (f: string) => string; pick: (c: string, a: string, b: string) => string; truth: (c: string) => string }
const CPP: Way = { num: float, fn: (f) => ({ abs: 'fabsf', round: 'roundf', floor: 'floorf', ceil: 'ceilf', sqrt: 'sqrtf', cbrt: 'cbrtf', sin: 'sinf', cos: 'cosf', tan: 'tanf', asin: 'asinf', acos: 'acosf', atan: 'atanf', atan2: 'atan2f', sinh: 'sinhf', cosh: 'coshf', tanh: 'tanhf', exp: 'expf', ln: 'logf', log10: 'log10f', hypot: 'hypotf' })[f] ?? f, pick: (c, a, b) => `(${c} > 0 ? ${a} : ${b})`, truth: (c) => `(${c} ? 1.0f : 0.0f)` };
const PY: Way = { num, fn: (f) => ({ abs: 'abs', round: 'round', floor: 'math.floor', ceil: 'math.ceil', cbrt: 'math.cbrt', ln: 'math.log', min: 'min', max: 'max' })[f] ?? `math.${f}`, pick: (c, a, b) => `(${a} if ${c} > 0 else ${b})`, truth: (c) => `(1.0 if ${c} else 0.0)` };

/** One formula in the board's language. */
function expr(n: Node, w: Way, name: (s: string) => string): string {
  const go = (x: Node): string => expr(x, w, name);
  switch (n.op) {
    case 'num': return n.v < 0 ? `(${w.num(n.v)})` : w.num(n.v);
    case 'name': return name(n.name);
    case 'neg': return `(-${go(n.a)})`;
    case '^': return n.b.op === 'num' && n.b.v === 2 ? `sq(${go(n.a)})` : w === PY ? `(${go(n.a)} ** ${go(n.b)})` : `powf(${go(n.a)}, ${go(n.b)})`;
    case '+': case '-': case '*': case '/': return `(${go(n.a)} ${n.op} ${go(n.b)})`;
    case 'fn': {
      const a = n.args.map(go);
      if (n.f === 'if') {
        const c = n.args[0];
        // A plain comparison is asked as it stands.
        if ('b' in c && ['<', '>', '<=', '>='].includes(c.op)) { const q = `${go(c.a)} ${c.op} ${go(c.b)}`; return w === PY ? `(${a[1]} if ${q} else ${a[2]})` : `(${q} ? ${a[1]} : ${a[2]})`; }
        return w.pick(a[0], a[1], a[2]);
      }
      if (n.f === 'and' || n.f === 'or') return w.truth(a.map((x) => `${x} > 0`).join(w === PY ? ` ${n.f} ` : n.f === 'and' ? ' && ' : ' || '));
      if (n.f === 'not') return w.pick(a[0], w.num(0), w.num(1));
      if (n.f === 'clamp') return `limit(${a.join(', ')})`;
      if (n.f === 'mod') return `wrapped(${a.join(', ')})`;
      if (n.f === 'sign') return `sign(${a[0]})`;
      if (n.f === 'interp') return w === PY ? `between(${a.join(', ')})` : `between(${a[0]}, ${(a.length - 1) / 2}, (const float[]){${a.slice(1).join(', ')}})`;
      if ((n.f === 'min' || n.f === 'max' || n.f === 'hypot') && w !== PY) return a.slice(1).reduce((sum, x) => `${n.f === 'hypot' ? 'hypotf' : n.f === 'min' ? 'fminf' : 'fmaxf'}(${sum}, ${x})`, a[0]);
      return `${w.fn(n.f)}(${a.join(', ')})`;
    }
    default: return w.truth(`${go(n.a)} ${n.op} ${go(n.b)}`);
  }
}

const TAKEN = new Set('int float double char bool void loop setup pin time abs round min max delay if else for while return class new delete this map random tone signed unsigned short long static const switch case break default register volatile auto enum struct union and or not in is None True False pass import from as def lambda print speed_t'.split(' '));
const cname = (n: string) => { const s = n.replace(/\W/g, '_'); return TAKEN.has(s) ? `${s}_` : s; };
const comment = (s: string) => s.replace(/[\r\n]+/g, ' ');

/** What the files for its boards are called, and what is in them. */
export function sketches(doc: Doc, e: Electronics, title: string): Record<string, string> {
  if (e.board.code === 'python') return { 'program.py': python(doc, e, title) };
  return { 'program.ino': arduino(doc, e, title), ...(e.remote?.by === 'esp-now' ? { 'remote.ino': remoteSketch(e, title) } : {}) };
}

const CARE = (c: string) => [
  `${c} Written by Autora from electronics.json: change it there, not here, or the two come apart.`,
  `${c} It was tried with a simulated machine only. First run it with the wheels off the ground, a fuse in place and a hand on the switch.`,
];

function pinsOf(e: Electronics, who: string): string[] { return e.pins.filter((p) => p.who === who).map((p) => p.pin); }

// ---------------------------------------------------------------------------------------------------- Arduino --

function arduino(doc: Doc, e: Electronics, title: string): string {
  const { program, sensors, outputs, controls, remote, board } = e;
  const esp = board.key === 'esp32';
  const top: string[] = [], vars: string[] = [], funcs: string[] = [], setup: string[] = [], read: string[] = [], write: string[] = [], often: string[] = [];
  const libs = new Set<string>();
  const need = (lib: string, from: string) => libs.add(`#include <${lib}>${from ? `  // library: ${from}` : ''}`);
  const input = (s: Sensor) => cname(s.name);
  for (const n of program.slots.keys()) if (!n.startsWith('remote.') && n !== 'time' && n !== 'dt') {
    const fixed = program.figures.get(n);
    vars.push(fixed !== undefined ? `const float ${cname(n)} = ${float(fixed)};` : `float ${cname(n)} = ${float(program.keeps.get(n)?.value ?? 0)};`);
  }
  vars.push(`float time_ = 0;`, `const float dt = ${float(program.every)};  // seconds from one go to the next`);

  // Sensors.
  const analog = (pin: string, lo: number, hi: number) => `${float(lo)} + ${float(hi - lo)} * analogRead(${pin}) / ${float(2 ** board.bits - 1)}`;
  if (sensors.some((s) => s.wiring === 'bus')) { need('Wire.h', ''); setup.push(esp ? `Wire.begin(${board.bus.join(', ')});` : 'Wire.begin();'); funcs.push('int16_t word16(uint8_t at, uint8_t reg) {\n  Wire.beginTransmission(at); Wire.write(reg); Wire.endTransmission(false);\n  Wire.requestFrom((int)at, 2);\n  int16_t hi = Wire.read();\n  return (hi << 8) | (Wire.read() & 0xFF);\n}'); }
  for (const s of sensors) {
    const v = input(s);
    const P = pinsOf(e, s.name);
    const label = comment(`${s.label}: ${s.reads}`);
    const range = s.range ? [s.range[0].value, s.range[1].value] : null;
    if (s.wiring === 'volts') {
      top.push(`const int ${v}_pin = ${P[0]};  // ${label}`);
      read.push(`${v} = ${analog(`${v}_pin`, range?.[0] ?? 0, range?.[1] ?? 1)};`);
      if (esp) setup.push('analogReadResolution(12);');
      if (!range) read.push(`// ${v}: say its range in electronics.json (what it reads at no volts and at full volts)`);
    } else if (s.wiring === 'switch') {
      top.push(`const int ${v}_pin = ${P[0]};  // ${label}`); setup.push(`pinMode(${v}_pin, INPUT_PULLUP);`);
      read.push(`${v} = digitalRead(${v}_pin) == LOW ? 1.0f : 0.0f;`);
    } else if (s.wiring === 'pulses') {
      const spins = program.dims.get(s.name)?.[2] === -1;
      const attr = esp ? 'IRAM_ATTR ' : '';
      top.push(`const int ${v}_pin = ${P[0]};  // ${label}`);
      if (P[1]) top.push(`const int ${v}_pin2 = ${P[1]};`);
      vars.push(`volatile long ${v}_count = 0;`, `volatile unsigned long ${v}_at = 0, ${v}_gap = 0;`, ...(P[1] ? [`volatile int ${v}_way = 1;`] : []));
      funcs.push(`void ${attr}${v}_pulse() {\n  unsigned long now = micros();\n  ${v}_gap = now - ${v}_at; ${v}_at = now;\n  ${P[1] ? `${v}_way = digitalRead(${v}_pin2) ? 1 : -1; ${v}_count += ${v}_way;` : `${v}_count++;`}\n}`);
      setup.push(`pinMode(${v}_pin, INPUT_PULLUP);`, ...(P[1] ? [`pinMode(${v}_pin2, INPUT_PULLUP);`] : []), `attachInterrupt(digitalPinToInterrupt(${v}_pin), ${v}_pulse, ${P[1] ? 'RISING' : 'FALLING'});`);
      const each = float((2 * Math.PI) / s.perTurn);
      if (spins) read.push(`{\n    noInterrupts(); unsigned long gap = ${v}_gap, since = micros() - ${v}_at; interrupts();\n    if (since > gap) gap = since;  // it is slowing: the next pulse is already late\n    ${v} = (gap == 0 || since > 500000UL) ? 0 : ${P[1] ? `${v}_way * ` : ''}${each} / (gap * 1e-6f);  // rad/s\n  }`);
      else read.push(`noInterrupts(); ${v} = ${v}_count * ${each}; interrupts();  // rad`);
      if (!P[1] && spins) read.push(`// one channel does not tell which way it turns`);
    } else if (s.wiring === 'echo') {
      top.push(`const int ${v}_trigger = ${P[0]}, ${v}_echo = ${P[1]};  // ${label}`); setup.push(`pinMode(${v}_trigger, OUTPUT); pinMode(${v}_echo, INPUT);`);
      vars.push(`unsigned long ${v}_next = 0;`);
      read.push(`if (millis() >= ${v}_next) {\n    ${v}_next = millis() + 60;\n    digitalWrite(${v}_trigger, LOW); delayMicroseconds(2); digitalWrite(${v}_trigger, HIGH); delayMicroseconds(10); digitalWrite(${v}_trigger, LOW);\n    unsigned long us = pulseIn(${v}_echo, HIGH, 25000UL);\n    ${v} = us ? us * 1e-6f * 343.0f / 2 : ${float(range?.[1] ?? 4)};  // m\n  }`);
    } else if (/AS5600/i.test(s.label)) read.push(`${v} = (word16(0x36, 0x0C) & 0x0FFF) * ${float((2 * Math.PI) / 4096)};  // ${label}, rad`);
    else if (/MPU-6050/i.test(s.label)) {
      if (!setup.some((x) => x.includes('0x68'))) setup.push('Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission();  // wake the tilt sensor');
      const rate = /\.w([xyz])$/.exec(s.reads);
      const lean = /\.(roll|pitch|tilt)$/.exec(s.reads);
      if (rate) read.push(`${v} = word16(0x68, ${{ x: '0x43', y: '0x45', z: '0x47' }[rate[1]]}) / 131.0f * ${float(Math.PI / 180)};  // ${label}, rad/s`);
      else if (lean) {
        const [num_, den, gyro, sgn] = lean[1] === 'roll' ? ['ay', 'az', '0x43', ''] : ['ax', 'az', '0x45', '-'];
        // The accelerometer knows which way is down, the gyro what just changed: each for what it is good at.
        read.push(`{\n    float ax = word16(0x68, 0x3B), ay = word16(0x68, 0x3D), az = word16(0x68, 0x3F);\n    (void)ax; (void)ay;\n    float turn = word16(0x68, ${gyro}) / 131.0f * ${float(Math.PI / 180)};\n    ${v} = 0.98f * (${v} + turn * dt) + 0.02f * atan2f(${sgn}${num_}, ${den});  // ${label}, rad\n  }`);
      } else unread(s, v);
    } else if (/DS18B20/i.test(s.label)) { need('OneWire.h', 'OneWire'); need('DallasTemperature.h', 'DallasTemperature'); top.push(`OneWire ${v}_wire(${P[0]});  // ${label}`, `DallasTemperature ${v}_sensor(&${v}_wire);`); setup.push(`${v}_sensor.begin(); ${v}_sensor.setWaitForConversion(false); ${v}_sensor.requestTemperatures();`); vars.push(`unsigned long ${v}_next = 800;`); read.push(`if (millis() >= ${v}_next) { ${v}_next = millis() + 800; ${v} = ${v}_sensor.getTempCByIndex(0) + 273.15f; ${v}_sensor.requestTemperatures(); }  // K`); }
    else if (/VL53L0X/i.test(s.label)) { need('Adafruit_VL53L0X.h', 'Adafruit VL53L0X'); top.push(`Adafruit_VL53L0X ${v}_sensor;  // ${label}`); setup.push(`${v}_sensor.begin(); ${v}_sensor.startRangeContinuous();`); read.push(`if (${v}_sensor.isRangeComplete()) ${v} = ${v}_sensor.readRange() * 0.001f;  // m`); }
    else if (/BME280/i.test(s.label)) { need('Adafruit_BME280.h', 'Adafruit BME280 Library'); top.push(`Adafruit_BME280 ${v}_sensor;  // ${label}`); setup.push(`${v}_sensor.begin(0x76);`); read.push(program.dims.get(s.name)?.[3] === 1 ? `${v} = ${v}_sensor.readTemperature() + 273.15f;  // K` : `${v} = ${v}_sensor.readPressure();  // Pa`); }
    else if (/HX711/i.test(s.label)) { need('HX711.h', 'HX711 Arduino Library'); top.push(`HX711 ${v}_sensor;  // ${label}`, `const float ${v}_scale = 1.0f;  // SET THIS: what one count is, from a weight you know`); setup.push(`${v}_sensor.begin(${P[1]}, ${P[0]}); ${v}_sensor.tare();`); read.push(`if (${v}_sensor.is_ready()) ${v} = (${v}_sensor.read() - ${v}_sensor.get_offset()) * ${v}_scale;`); }
    else unread(s, v);
  }
  function unread(s: Sensor, v: string) {
    funcs.push(`float read_${v}() {\n  // ${comment(`${s.label}: read it as its own sheet says, in SI units (${s.reads})`)}.\n  #error "Write read_${v}(): how ${comment(s.label).replace(/"/g, '')} is read is not known here."\n  return 0;\n}`);
    read.push(`${v} = read_${v}();`);
  }

  // What hands do, here or from afar.
  const far = controls.filter((c) => c.remote);
  for (const c of controls.filter((x) => !x.remote)) {
    const v = cname(c.name);
    top.push(`const int ${v}_pin = ${pinsOf(e, c.name)[0]};  // ${c.kind}`);
    if (c.kind === 'switch') { setup.push(`pinMode(${v}_pin, INPUT_PULLUP);`); read.push(`${v} = digitalRead(${v}_pin) == LOW ? ${float(c.range[1])} : ${float(c.range[0])};`); } else { if (esp) setup.push('analogReadResolution(12);'); read.push(`${v} = ${analog(`${v}_pin`, c.range[0], c.range[1])};`); }
  }
  if (remote) {
    vars.push('volatile unsigned long heard = 0;  // when the remote was last heard, ms', 'float remote_age = 1e6f, remote_lost = 1;');
    read.push(`remote_age = heard ? (millis() - heard) * 0.001f : 1e6f;`, `remote_lost = remote_age > ${float(remote.lostAfter)} ? 1.0f : 0.0f;`);
    if (remote.by === 'esp-now') {
      need('WiFi.h', ''); need('esp_now.h', '');
      top.push(packet(far));
      vars.push('volatile Packet got = {};');
      funcs.push(`#if ESP_ARDUINO_VERSION_MAJOR >= 3\nvoid onPacket(const esp_now_recv_info_t *, const uint8_t *data, int length) {\n#else\nvoid onPacket(const uint8_t *, const uint8_t *data, int length) {\n#endif\n  Packet p;\n  if (length != sizeof p) return;\n  memcpy(&p, data, sizeof p);\n  if (p.key != PAIR) return;  // somebody else's remote\n  memcpy((void *)&got, &p, sizeof p);\n  heard = millis();\n}`);
      setup.push('WiFi.mode(WIFI_STA);', 'if (esp_now_init() == ESP_OK) esp_now_register_recv_cb(onPacket);');
      far.forEach((c, i) => read.push(`${cname(c.name)} = limit(got.value[${i}], ${float(c.range[0])}, ${float(c.range[1])});`));
    } else if (remote.by === 'rc') far.forEach((c) => {
      const v = cname(c.name);
      top.push(`const int ${v}_pin = ${pinsOf(e, c.name)[0]};  // its channel on the receiver`);
      vars.push(`volatile unsigned long ${v}_rose = 0, ${v}_wide = 1500;`);
      funcs.push(`void ${esp ? 'IRAM_ATTR ' : ''}${v}_edge() {\n  unsigned long now = micros();\n  if (digitalRead(${v}_pin)) ${v}_rose = now; else { ${v}_wide = now - ${v}_rose; heard = millis(); }\n}`);
      setup.push(`pinMode(${v}_pin, INPUT);`, `attachInterrupt(digitalPinToInterrupt(${v}_pin), ${v}_edge, CHANGE);`);
      read.push(`${v} = limit(${float(c.range[0])} + ${float(c.range[1] - c.range[0])} * (${v}_wide - 1000.0f) / 1000.0f, ${float(c.range[0])}, ${float(c.range[1])});`);
    });
    else { funcs.push(`void listen() {\n  #error "Write listen(): receiving by ${remote.by} is not written out here; remote.by esp-now is."\n}`); often.push('listen();'); }
  }

  // What it moves.
  for (const o of outputs) drive(o);
  function drive(o: Output) {
    const v = cname(o.name);
    const P = pinsOf(e, o.name);
    const key = o.driver?.key ?? '';
    const pwm = (pin: string, share: string) => `duty(${pin}, ${share});`;
    const slides = (doc.joints ?? []).find((j) => j.id === o.joint)?.kind === 'slider';
    if (o.kind === 'servo' || key === 'hobby_esc') {
      need(esp ? 'ESP32Servo.h' : 'Servo.h', esp ? 'ESP32Servo' : 'Servo');
      top.push(`Servo ${v}_servo;  // ${comment(o.label)}`, `const int ${v}_pin = ${P[0]};`);
      setup.push(`${v}_servo.attach(${v}_pin, ${o.kind === 'servo' ? '500, 2500' : '1000, 2000'});`);
      if (o.kind === 'servo') { const [lo, hi] = o.range ?? [-90, 90]; const k = slides ? 1e3 : 180 / Math.PI; write.push(`${v}_servo.writeMicroseconds(500 + 2000 * limit((${v} * ${float(k)} - ${float(lo)}) / ${float(hi - lo)}, 0, 1));  // ${lo} to ${hi} ${slides ? 'mm' : 'degrees'} over its whole travel: check it by hand`); }
      else write.push(`${v}_servo.writeMicroseconds(1000 + 1000 * limit(${v}, 0, 1));`);
      return;
    }
    if (o.kind === 'stepper') {
      top.push(`const int ${v}_step = ${P[0]}, ${v}_dir = ${P[1]};  // ${comment(o.driver?.label ?? 'step and direction')}`);
      vars.push(`long ${v}_at = 0;  // steps from where it was switched on`, `unsigned long ${v}_next = 0;`);
      setup.push(`pinMode(${v}_step, OUTPUT); pinMode(${v}_dir, OUTPUT);`);
      const gap = Math.max(100, Math.round(1e6 / ((o.speed / 60) * 200)));
      often.push(`if (micros() - ${v}_next >= ${gap}UL) {\n    long want = lroundf(${v} * ${float(200 / (2 * Math.PI))});  // 200 steps a turn: change it for microsteps\n    if (want != ${v}_at) { digitalWrite(${v}_dir, want > ${v}_at); digitalWrite(${v}_step, HIGH); delayMicroseconds(3); digitalWrite(${v}_step, LOW); ${v}_at += want > ${v}_at ? 1 : -1; ${v}_next = micros(); }\n  }`);
      return;
    }
    if (key === 'speed_controller') {
      need('VescUart.h', 'VescUart');
      top.push(`VescUart ${v}_driver;  // ${comment(o.driver!.label)}`);
      setup.push(esp ? `Serial2.begin(115200, SERIAL_8N1, ${P[1]}, ${P[0]}); ${v}_driver.setSerialPort(&Serial2);` : `Serial.begin(115200); ${v}_driver.setSerialPort(&Serial);`);
      write.push(o.by === 'amps' ? `${v}_driver.setCurrent(limit(${v}, ${float(-o.most)}, ${float(o.most)}));  // amps` : `${v}_driver.setDuty(limit(${v}, -1, 1));`);
      return;
    }
    const kinds = o.driver?.pins ?? 'd';
    top.push(...P.map((p, i) => `const int ${v}_pin${P.length > 1 ? i + 1 : ''} = ${p};${i === 0 ? `  // ${comment(o.driver?.label ?? o.label)}` : ''}`));
    setup.push(...P.map((_, i) => `pinMode(${v}_pin${P.length > 1 ? i + 1 : ''}, OUTPUT);`));
    const share = o.by === 'amps' ? `${v} / ${float(o.most)}` : v;
    if (o.by === 'amps') write.push(`// ${v} is in amps, and this driver is told a share of the volts: a rough stand-in`);
    if (kinds === 'ppd') write.push(pwm(`${v}_pin1`, `fmaxf(0, ${share})`), pwm(`${v}_pin2`, `fmaxf(0, -(${share}))`), `digitalWrite(${v}_pin3, HIGH);`);
    else if (kinds === 'pp') write.push(pwm(`${v}_pin1`, `fmaxf(0, ${share})`), pwm(`${v}_pin2`, `fmaxf(0, -(${share}))`));
    else if (kinds === 'pdd') write.push(`digitalWrite(${v}_pin2, ${v} > 0); digitalWrite(${v}_pin3, ${v} < 0);`, pwm(`${v}_pin1`, `fabsf(${share})`));
    else if (kinds === 'pd') write.push(`digitalWrite(${v}_pin2, ${v} > 0);`, pwm(`${v}_pin1`, `fabsf(${share})`));
    else if (kinds === 'p') write.push(pwm(`${v}_pin`, `fmaxf(0, ${share})`));
    else write.push(`digitalWrite(${v}_pin, ${v} > 0.5f);`);
  }

  const say = (n: string) => (n === 'time' ? 'time_' : cname(n));
  const lines = program.lines.map((l) => `${cname(l.name)} = ${expr(l.node, CPP, say)};  // ${comment(l.src)}`);
  const uniq = (x: string[]) => [...new Set(x)];
  const body = (x: string[]) => uniq(x).map((l) => `  ${l}`).join('\n');
  return `${[`// ${comment(title)}: the program for its ${board.label}.`, ...CARE('//'), '// Everything here is in SI units: metres, radians, seconds, amps, volts, kelvin.'].join('\n')}
#include <Arduino.h>
${[...libs].join('\n')}

${[...uniq(top), ...uniq(vars)].join('\n')}

float limit(float x, float lo, float hi) { return fmaxf(lo, fminf(hi, x)); }
float wrapped(float a, float b) { return a - b * floorf(a / b); }
float sign(float x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
float between(float x, int n, const float *at) {
  if (x <= at[0]) return at[1];
  for (int i = 1; i < n; i++) if (x <= at[2 * i]) return at[2 * i - 1] + (at[2 * i + 1] - at[2 * i - 1]) * (x - at[2 * i - 2]) / (at[2 * i] - at[2 * i - 2]);
  return at[2 * n - 1];
}
#ifndef sq
#define sq(x) ((x) * (x))
#endif
void duty(int pin, float share) { analogWrite(pin, (int)lroundf(255 * limit(share, 0, 1))); }
${uniq(funcs).join('\n')}

void readSensors() {
${body(read)}
}

// The rules, line for line as they were tried.
void decide() {
${body(lines)}
}

void drive() {
${body(write)}
}

void setup() {
${body(setup)}
}

void loop() {
  static unsigned long next = 0;
${often.length ? `${body(often)}\n` : ''}  if (micros() - next < ${Math.round(program.every * 1e6)}UL) return;
  next = micros();
  time_ = millis() * 0.001f;
  readSensors();
  decide();
  drive();
}
`;
}

const packet = (far: Control[]) => `const uint32_t PAIR = 0x41555430;  // the same figure in the remote: change it in both, and only yours is heard\nstruct Packet { uint32_t key; float value[${Math.max(1, far.length)}]; };`;

/** The other half of it: the board in the hand. */
function remoteSketch(e: Electronics, title: string): string {
  const far = e.controls.filter((c) => c.remote);
  const sticks = ['32', '33', '34', '35', '36', '39'], buttons = ['25', '26', '27', '14', '13', '4'];
  const pin = far.map((c) => (c.kind === 'switch' ? buttons : sticks).shift() ?? '0');
  return `// ${comment(title)}: the remote, on a second ESP32 with its own small battery.
${CARE('//').join('\n')}
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>

${packet(far)}
${far.map((c, i) => `const int ${cname(c.name)}_pin = ${pin[i]};  // ${c.kind}: ${c.kind === 'switch' ? 'the other side to minus' : 'the middle of a 10 kOhm stick, its ends to 3.3 V and minus'}`).join('\n')}
uint8_t everybody[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

// A stick at rest is never quite in the middle: a small part round it counts as rest.
float stick(int pin, float lo, float hi, float rest) {
  float v = lo + (hi - lo) * analogRead(pin) / 4095.0f;
  return fabsf(v - rest) < 0.06f * (hi - lo) ? rest : v;
}

void setup() {
  analogReadResolution(12);
${far.filter((c) => c.kind === 'switch').map((c) => `  pinMode(${cname(c.name)}_pin, INPUT_PULLUP);\n`).join('')}  WiFi.mode(WIFI_STA);
  if (esp_now_init() != ESP_OK) ESP.restart();
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, everybody, 6);
  esp_now_add_peer(&peer);
}

void loop() {
  Packet p;
  p.key = PAIR;
${far.map((c, i) => (c.kind === 'switch' ? `  p.value[${i}] = digitalRead(${cname(c.name)}_pin) == LOW ? ${float(c.range[1])} : ${float(c.range[0])};` : `  p.value[${i}] = stick(${cname(c.name)}_pin, ${float(c.range[0])}, ${float(c.range[1])}, ${float(c.rest)});`)).join('\n') || '  p.value[0] = 0;'}
  esp_now_send(everybody, (const uint8_t *)&p, sizeof p);
  delay(${Math.round((e.remote?.every ?? 0.02) * 1000)});
}
`;
}

// ------------------------------------------------------------------------------------------- Raspberry Pi --

function python(doc: Doc, e: Electronics, title: string): string {
  const { program, sensors, outputs, controls, remote } = e;
  void doc;
  const from = new Set<string>();
  const make: string[] = [], read: string[] = [], write: string[] = [], todo: string[] = [];
  const say = (n: string) => (n === 'time' ? 'now' : n === 'dt' ? 'DT' : n === 'remote.lost' ? 'remote_lost' : n === 'remote.age' ? 'remote_age' : cname(n));
  for (const s of sensors) {
    const v = cname(s.name); const P = pinsOf(e, s.name);
    if (s.wiring === 'switch') { from.add('Button'); make.push(`${v}_in = Button(${P[0]})  # ${comment(s.label)}`); read.push(`${v} = 1.0 if ${v}_in.is_pressed else 0.0`); }
    else if (s.wiring === 'echo') { from.add('DistanceSensor'); make.push(`${v}_in = DistanceSensor(echo=${P[1]}, trigger=${P[0]}, max_distance=4)  # ${comment(s.label)}`); read.push(`${v} = ${v}_in.distance  # m`); }
    else if (s.wiring === 'pulses') { from.add('DigitalInputDevice'); make.push(`${v}_in = DigitalInputDevice(${P[0]}, pull_up=True)  # ${comment(s.label)}`, `${v}_seen = Pulses(${v}_in, ${s.perTurn})`); read.push(`${v} = ${v}_seen.${program.dims.get(s.name)?.[2] === -1 ? 'speed()  # rad/s' : 'angle()  # rad'}`); }
    else { todo.push(`def read_${v}():\n    """${comment(s.label)}, in SI units (${s.reads})."""\n    raise NotImplementedError("Write read_${v}(): ${comment(s.label).replace(/"/g, '')} is read as its own sheet says.")`); read.push(`${v} = read_${v}()`); }
  }
  for (const c of controls) if (!c.remote && c.kind === 'switch') { from.add('Button'); const v = cname(c.name); make.push(`${v}_in = Button(${pinsOf(e, c.name)[0]})`); read.push(`${v} = ${num(c.range[1])} if ${v}_in.is_pressed else ${num(c.range[0])}`); } else { const v = cname(c.name); todo.push(`def read_${v}():\n    """${c.kind}, ${c.range[0]} to ${c.range[1]}${c.remote ? `, over ${remote?.by}` : ''}."""\n    raise NotImplementedError("Write read_${v}(): where the Pi gets it from.")`); read.push(`${v} = read_${v}()`); }
  if (remote) read.push('remote_age = 0.0  # set this from when the remote was last heard', `remote_lost = 1.0 if remote_age > ${num(remote.lostAfter)} else 0.0`);
  for (const o of outputs) {
    const v = cname(o.name); const P = pinsOf(e, o.name);
    if (o.kind === 'servo') { from.add('AngularServo'); const [lo, hi] = o.range ?? [-90, 90]; make.push(`${v}_out = AngularServo(${P[0]}, min_angle=${lo}, max_angle=${hi}, min_pulse_width=0.0005, max_pulse_width=0.0025)`); write.push(`${v}_out.angle = limit(math.degrees(${v}), ${lo}, ${hi})`); }
    else if (o.kind === 'motor' && o.driver && P.length >= 2) { from.add('Motor'); const [a, b] = o.driver.pins === 'pdd' ? [P[1], P[2]] : [P[0], P[1]]; make.push(`${v}_out = Motor(forward=${a}, backward=${b}${o.driver.pins === 'pdd' ? `, enable=${P[0]}` : ''})  # ${comment(o.driver.label)}`); write.push(`${v}_out.value = limit(${v}${o.by === 'amps' ? ` / ${num(o.most)}` : ''}, -1, 1)`); }
    else { from.add('PWMOutputDevice'); make.push(`${v}_out = PWMOutputDevice(${P[0]})`); write.push(`${v}_out.value = limit(${v}, 0, 1)`); }
  }
  const starts = [...program.slots.keys()].filter((n) => !n.startsWith('remote.') && n !== 'time' && n !== 'dt').map((n) => `${cname(n)} = ${num(program.figures.get(n) ?? program.keeps.get(n)?.value ?? 0)}`);
  return `# ${comment(title)}: the program for its ${e.board.label}.
${CARE('#').join('\n')}
# Everything here is in SI units: metres, radians, seconds, amps, volts, kelvin.
import math
import time
from gpiozero import ${[...from].sort().join(', ') || 'Device'}

DT = ${num(program.every)}


def limit(x, lo, hi):
    return max(lo, min(hi, x))


def wrapped(a, b):
    return a - b * math.floor(a / b)


def sign(x):
    return (x > 0) - (x < 0)


def sq(x):
    return x * x


def between(x, *at):
    if x <= at[0]:
        return at[1]
    for i in range(1, len(at) // 2):
        if x <= at[2 * i]:
            return at[2 * i - 1] + (at[2 * i + 1] - at[2 * i - 1]) * (x - at[2 * i - 2]) / (at[2 * i] - at[2 * i - 2])
    return at[-1]


class Pulses:
    def __init__(self, pin, per_turn):
        self.each, self.count, self.at, self.gap = 2 * math.pi / per_turn, 0, 0.0, 0.0
        pin.when_activated = self.seen

    def seen(self):
        now = time.monotonic()
        self.gap, self.at, self.count = now - self.at, now, self.count + 1

    def speed(self):
        since = time.monotonic() - self.at
        gap = max(self.gap, since)
        return 0.0 if gap <= 0 or since > 0.5 else self.each / gap

    def angle(self):
        return self.count * self.each


${todo.length ? `${todo.join('\n\n\n')}\n\n\n` : ''}${make.join('\n')}
${starts.join('\n')}

while True:
    now = time.monotonic()
${[...read, '# The rules, line for line as they were tried.', ...program.lines.map((l) => `${cname(l.name)} = ${expr(l.node, PY, say)}  # ${comment(l.src)}`), ...write].map((l) => `    ${l}`).join('\n')}
    time.sleep(max(0, DT - (time.monotonic() - now)))
`;
}
