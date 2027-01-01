/**
 * Electronics worked out from what a machine has to do, and tried with it: the board and its pins, what feeds it, the program
 * that reads the sensors and steers the motors, and the same program written out for the real board, which has to build and to
 * decide the same.
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/electronics-3d.test.ts [words in the name of the ones to run]
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const only = process.argv.slice(2).join(" ");
async function test(name: string, fn: () => Promise<void> | void) {
  if (only && !name.includes(only)) return;
  const began = performance.now();
  try { await fn(); console.log(`  ok  ${name} (${((performance.now() - began) / 1000).toFixed(1)} s)`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const built = new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url);
if (!fs.existsSync(built)) {
  console.log("  skip  the 3D engine is not built (npm --prefix autora-3d run build:engine)");
  process.exit(0);
}
const core = await import(built.href);
await core.initManifold();
type Json = Record<string, any>;

/** A wheel on a post, and an arm beside it: enough machine for a motor, a servo and the sensors on them. */
const bench = (electronics: Json, scenes: Json[] = [], joints: Json[] = []): Json => ({
  "design.json": { format: "autora-3d/1", title: "Bench", assembly: "main.asm.json", params: { wheel_d: "200 mm" } },
  "main.asm.json": {
    assembly: "Bench", use: ["post", "wheel", "arm"].map((name) => ({ name, part: `parts/${name}.json` })),
    joints: [
      { name: "axle", kind: "revolute", a: "post", b: "wheel", point: [0, 0, 300], axis: [0, 1, 0], bearing: { kind: "ball", across: 12 } },
      { name: "elbow", kind: "revolute", a: "post", b: "arm", point: [300, 0, 300], axis: [0, 0, 1] }, ...joints,
    ],
  },
  "parts/post.json": { material: "aluminium", fixed: true, shapes: [{ kind: "box", name: "post", x: 150, y: 90, width: 500, depth: 40, height: 320, elevation: 0 }] },
  "parts/wheel.json": { material: "steel", shapes: [{ make: "rod", name: "wheel", diameter: "wheel_d", from: [0, 30, 300], to: [0, 50, 300] }] },
  "parts/arm.json": { material: "aluminium", shapes: [{ make: "bar", name: "arm", width: 20, height: 10, from: [300, 0, 300], to: [300, -150, 300] }] },
  "electronics.json": electronics,
  ...(scenes.length ? { "run.tab.json": { format: "autora-3d/1", title: "Run", scenes } } : {}),
});
const open = async (files: Json) => {
  const e = new core.Engine(core.emptyDoc());
  const set = await e.execute("design_set", { files });
  assert.ok(set.ok, `${set.error} ${set.hint ?? ""}`);
  const run = async (what: string): Promise<{ pass: boolean; text: string }> => {
    const r = await e.execute("design_run", { what: [what] });
    assert.ok(r.ok, `${r.error} ${r.hint ?? ""}`);
    return { pass: r.result.ran.every((x: Json) => x.pass), text: r.result.ran.flatMap((x: Json) => x.lines).join("\n") };
  };
  const file = async (name: string): Promise<string> => { const r = await e.execute("design_get", { file: name }); assert.ok(r.ok, r.error); return r.result.text; };
  return { set: set.result as Json, run, file };
};
const told = async (files: Json): Promise<string> => { const r = await new core.Engine(core.emptyDoc()).execute("design_set", { files }); assert.ok(!r.ok, "it should not be taken"); return `${r.error} ${r.hint ?? ""}`; };

const motor = { name: "motor", turns: "axle", volts: "12 V", speed: "300 rpm", torque: "2 N·m", driver: "bts7960", from: "its sheet" };
const battery = { cells: "3s2p 18650", bms: "20 A", charger: "12.6 V lithium charger" };
/** Holds a speed, whatever the battery does and whatever hangs on the wheel. */
const cruise: Json = {
  does: "holds the wheel at the speed the dial asks for", power: battery,
  controls: [{ name: "dial", kind: "dial", range: [0, 1] }],
  sensors: [{ name: "speed", is: "hall_switch", reads: "axle.speed", per_turn: 12 }],
  outputs: [motor],
  program: { every: "10 ms", keeps: { push: 0 }, does: ["want = dial * 200 rpm", "off = want - speed", "push = clamp(push + off * dt / 2, 0, 1)", "motor = clamp(push + off / 60 rpm * 0.2, 0, 1)"] },
};

await test("a program holds a speed: the sensor is read, the motor is steered, and a load put on it is made up for", async () => {
  const load = { joint: "axle", effort: "if(time > 5 s, -0.5 N·m, 0 N·m)" };
  const b = await open(bench(cruise, [{ title: "Half way up", duration: 10, hands: { dial: 0.6 }, forces: [load], expect: ["value of speed near 120 rpm", "value of push over 0.3"] }, { title: "By itself", duration: 4, hands: { dial: 0 }, expect: ["value of speed near 0 rpm"] }]));
  const r = await b.run("scenes");
  assert.ok(r.pass, r.text);
  assert.match(r.text, /Program: \d+ times round on Arduino Nano/);
  assert.match(r.text, /Battery: down to/);
});

await test("the circuit works itself out: board and pins, fuse, regulator, wires by their amps, and a list that can be bought", async () => {
  const b = await open(bench(cruise));
  assert.match(b.set.electronics.board, /Nano/);
  const r = await b.run("electronics");
  assert.ok(r.pass, r.text);
  for (const like of [/Pin 2: speed, its pulses|Pin 3: speed, its pulses/, /Pin A\d: dial, its volts/, /\d+ A fuse/, /Step-down module to 5/, /battery protection board/i, /Buy 6 x 18650/, /BTS7960 module/, /From: Allegro A3144 datasheet/]) assert.match(r.text, like);
});

await test("what would not work in metal is said before anything is bought", async () => {
  const wrong = async (change: (e: Json) => void, like: RegExp) => { const e = structuredClone(cruise); change(e); const r = await (await open(bench(e))).run("electronics"); assert.ok(!r.pass, r.text); assert.match(r.text, like); };
  await wrong((e) => { e.power.cells = "8s1p 18650"; }, /stands 27(\.\d)? V, and motor hangs on 33\.6 V/);
  await wrong((e) => { e.power = { cells: "3s1p aa" }; }, /is too little left to make 5/);
  await wrong((e) => { delete e.power.bms; }, /MISSING: A lithium battery with nothing that watches its cells/);
  await wrong((e) => { delete e.power; }, /MISSING: Nothing feeds it/);
  await wrong((e) => { delete e.outputs[0].driver; }, /MISSING: Nothing lets the board steer motor/);
  await wrong((e) => { e.outputs[0].brushless = true; }, /brushless motor, and BTS7960 module \(IBT-2\) is for one with brushes/);
  await wrong((e) => { delete e.program; }, /MISSING: There is no program/);
  await wrong((e) => { e.controls[0].on = "remote"; }, /When the radio drops out the program carries on/);
  await wrong((e) => { e.controls[0].on = "remote"; e.board = "arduino_uno"; }, /has no esp-now radio/);
  await wrong((e) => { e.needs = ["camera"]; e.board = "arduino_uno"; }, /is too small for that/);
  await wrong((e) => { e.outputs[0].by = "amps"; e.program.does = ["motor = dial * 5 A"]; }, /cannot hold a current/);
  await wrong((e) => { e.power.fuse = "1 A"; }, /1(\.0+)? A fuse would blow/);
  const many = structuredClone(cruise);
  many.board = "arduino_nano";
  many.sensors = Array.from({ length: 4 }, (_, i) => ({ name: `s${i}`, is: "hall_switch", reads: "axle.speed", per_turn: 4 }));
  many.program.does = ["motor = 0"];
  const r = await (await open(bench(many))).run("electronics");
  assert.match(r.text, /has no pin left for s2/);
  assert.match(r.text, /board "arduino_mega"/);
});

await test("a mistake in the file is told with what can be written instead", async () => {
  const like = async (change: (e: Json) => void, re: RegExp) => { const e = structuredClone(cruise); change(e); assert.match(await told(bench(e)), re); };
  await like((e) => { e.program.does = ["motor = axle.speed / 300 rpm"]; }, /nothing is called "axle.speed".*knows only through a sensor/s);
  await like((e) => { e.program.does = ["motor = want"]; }, /nothing is called "want".*speed, dial, push/s);
  await like((e) => { e.program.does = ["if (speed > 3) motor = 1"]; }, /is not "name = formula".*if\(condition/s);
  await like((e) => { e.program.does = ["speed = 3 rpm"]; }, /a sensor or a control: it can be read, not set/);
  await like((e) => { e.program.does = ["motor = speed"]; }, /motor is a plain number or an angle, and this gives spin/);
  await like((e) => { e.outputs[0].turns = "wheel_axis"; }, /"wheel_axis" is not a joint that turns.*axle, elbow/s);
  await like((e) => { e.sensors[0].is = "banana"; }, /no sensor called "banana".*hall_switch/s);
  await like((e) => { e.board = "zx81"; }, /no board called "zx81".*esp32/s);
  await like((e) => { e.outputs[0].driver = "magic"; }, /no driver called "magic".*bts7960/s);
  await like((e) => { e.power.cells = "many"; }, /10s2p 18650/);
});

await test("a radio that drops out stops it, and a board whose volts sag starts again", async () => {
  const e = structuredClone(cruise);
  e.controls[0].on = "remote";
  e.program.does = ["want = if(remote.lost, 0, dial) * 200 rpm", ...e.program.does.slice(1)];
  const far = await (await open(bench(e, [{ title: "Out of reach", duration: 9, hands: { dial: 0.6 }, radio: "time < 4 s", expect: ["highest of speed over 100 rpm", "value of want near 0 rpm", "value of speed under 40 rpm"] }]))).run("scenes");
  assert.ok(far.pass, far.text);
  assert.match(far.text, /on ESP32.*the radio was gone for 4\.\d+ s/);
  const weak = structuredClone(cruise);
  weak.power = { cells: "4s1p", cell: { volts: [4, 1.5, 1.6], ah: 0.1, ohms: "1.2 ohm", most: 1, lithium: false, from: "tired" }, fuse: 20 };
  weak.power.cell.volts = [1, 1.5, 1.6];
  const sag = await (await open(bench(weak, [{ title: "Tired cells", duration: 3, hands: { dial: 1 } }]))).run("scenes");
  assert.match(sag.text, /the board stopped \d+ times? for want of volts/, sag.text);
});

await test("a servo goes to the angle it is told, and a distance sensor sees only as often and as far as the real one", async () => {
  const files = bench({
    power: { adapter: "5 V", amps: 4 }, sensors: [{ name: "gap", is: "hc_sr04", reads: "400 mm + 200 mm * sin(time * 1 rad / 1 s)" }],
    outputs: [{ name: "servo", is: "mg996r", turns: "elbow" }], program: { every: "20 ms", does: ["servo = clamp((gap - 300 mm) / 300 mm, 0, 1) * 60 deg"] },
  }, [{ title: "Follow", duration: 3, expect: ["joint of elbow over 10 deg", "value of gap over 400 mm"] }]);
  const r = await (await open(files)).run("scenes");
  assert.ok(r.pass, r.text);
});

await test("the program for the real board builds, and decides what was tried", async () => {
  if (spawnSync("g++", ["--version"]).status !== 0) { console.log("  skip  no C++ compiler here"); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-sketch-"));
  // As much of the Arduino and its libraries as the programs use.
  fs.writeFileSync(path.join(dir, "Arduino.h"), `#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#define IRAM_ATTR
#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define RISING 1
#define FALLING 2
#define CHANGE 3
#define SERIAL_8N1 0
enum { A0 = 100, A1, A2, A3, A4, A5, A6, A7 };
inline unsigned long micros() { return 0; } inline unsigned long millis() { return 0; } inline void delay(int) {} inline void delayMicroseconds(int) {}
inline void pinMode(int, int) {} inline int digitalRead(int) { return 0; } inline void digitalWrite(int, int) {} inline int analogRead(int) { return 0; } inline void analogWrite(int, int) {} inline void analogReadResolution(int) {}
inline unsigned long pulseIn(int, int, unsigned long) { return 0; } inline int digitalPinToInterrupt(int p) { return p; } inline void attachInterrupt(int, void (*)(), int) {} inline void interrupts() {} inline void noInterrupts() {}
struct Port { void begin(long, int = 0, int = 0, int = 0) {} }; static Port Serial, Serial2; struct Esp { void restart() {} }; static Esp ESP;
`);
  fs.writeFileSync(path.join(dir, "WiFi.h"), "#pragma once\n#define WIFI_STA 1\nstruct Net { void mode(int) {} }; static Net WiFi;\n");
  fs.writeFileSync(path.join(dir, "esp_now.h"), "#pragma once\n#include <cstdint>\n#define ESP_OK 0\nstruct esp_now_recv_info_t {}; struct esp_now_peer_info_t { uint8_t peer_addr[6]; };\ntemplate <class F> void esp_now_register_recv_cb(F) {} inline int esp_now_init() { return 0; } inline void esp_now_add_peer(esp_now_peer_info_t *) {} inline void esp_now_send(uint8_t *, const uint8_t *, int) {}\n");
  fs.writeFileSync(path.join(dir, "VescUart.h"), "#pragma once\nstruct VescUart { void setSerialPort(Port *) {} void setCurrent(float) {} void setDuty(float) {} };\n");
  fs.writeFileSync(path.join(dir, "Wire.h"), "#pragma once\nstruct Bus { void begin(int = 0, int = 0) {} void beginTransmission(int) {} void write(int) {} void endTransmission(bool = true) {} void requestFrom(int, int) {} int read() { return 0; } }; static Bus Wire;\n");
  for (const n of ["Servo.h", "ESP32Servo.h"]) fs.writeFileSync(path.join(dir, n), "#pragma once\nstruct Servo { void attach(int, int, int) {} void writeMicroseconds(int) {} };\n");
  const builds = (name: string, code: string, main = "int main() { setup(); loop(); }") => {
    fs.writeFileSync(path.join(dir, `${name}.cpp`), `${code}\n${main}\n`);
    const r = spawnSync("g++", ["-std=c++17", "-Wall", "-Werror", "-Wno-unused-function", "-Wno-unused-variable", "-Wno-unused-but-set-variable", "-Wno-class-memaccess", "-I", dir, "-o", path.join(dir, name), path.join(dir, `${name}.cpp`)], { encoding: "utf8" });
    assert.equal(r.status, 0, `${name}: ${r.stderr.slice(0, 2000)}\n${code}`);
    return path.join(dir, name);
  };
  // Every kind of sensor and output it can write out by itself, on a board with and one without a radio.
  const all: Json = {
    board: "esp32", power: battery, remote: { by: "esp-now" }, controls: [{ name: "stick", on: "remote" }, { name: "go", kind: "button", on: "remote" }, { name: "knob", kind: "dial" }],
    sensors: [
      { name: "speed", is: "hall_switch", reads: "axle.speed", per_turn: 6 }, { name: "turned", is: "encoder", reads: "axle", per_turn: 400 }, { name: "elbow_at", is: "as5600", reads: "elbow" }, { name: "lean", is: "mpu6050", reads: "arm.pitch" }, { name: "turning", is: "mpu6050", reads: "arm.wy" },
      { name: "gap", is: "hc_sr04", reads: "0.5 m" }, { name: "stop", is: "button", reads: "elbow > 1 rad" }, { name: "volts", is: "battery_volts", reads: "battery.volts", range: ["0 V", "20 V"] },
    ],
    outputs: [{ ...motor, by: "duty" }, { name: "servo", is: "sg90", turns: "elbow" }, { name: "lamp", kind: "lamp", volts: "12 V", watts: "10 W" }],
    program: { every: "5 ms", keeps: { level: 0, held: "0 deg" }, does: [
      "safe = and(not(remote.lost), stop < 0.5, volts > 9 V)", "level = level + clamp(stick - level, -2 * dt / 1 s, 1 * dt / 1 s)", "push = interp(abs(level), 0, 0, 0.5, 0.2, 1, 1) * sign(level)",
      "motor = if(safe > 0, push, 0) * (1 - 0.1 * sin(lean)^2) * clamp(speed / 10 rpm + 1, 0, 1)", "held = mod(held + turning * dt + 0.001 * (turned + elbow_at) / 1, 360 deg)", "servo = max(-60 deg, min(60 deg, held * knob))", "lamp = if(gap < 300 mm, 1, go * 0.5)",
    ] },
  };
  const b = await open(bench(all));
  const code = await b.file("program.ino");
  builds("all", code);
  builds("remote", await b.file("remote.ino"));
  const plainBoard = structuredClone(cruise);
  plainBoard.outputs.push({ name: "stage", kind: "stepper", turns: "elbow", torque: "0.4 N·m" }, { name: "little", turns: "elbow", volts: "6 V", speed: "200 rpm", torque: "0.1 N·m", driver: "drv8833" });
  plainBoard.board = "arduino_mega";
  plainBoard.program.does.push("stage = speed * 1 s", "little = -motor");
  builds("plain", await (await open(bench(plainBoard))).file("program.ino"));
  // The same inputs, the same answers: the lines as the simulation runs them, and as the board will.
  const into: Json = { speed: 12.5, turned: 3.1, elbow_at: 0.4, lean: 0.2, turning: 1.5, gap: 0.25, stop: 0, volts: 11.1, stick: 0.8, go: 1, knob: 0.5 };
  const out = ["safe", "level", "push", "motor", "held", "servo", "lamp"];
  const exe = builds("same", code, `int main() { ${Object.entries(into).map(([k, v]) => `${k} = ${v};`).join(" ")} remote_lost = 0; remote_age = 0; for (int i = 0; i < 40; i++) decide(); printf("${out.map(() => "%.5f").join(" ")}\\n", ${out.join(", ")}); }`);
  const real = execFileSync(exe, { encoding: "utf8" }).trim().split(" ").map(Number);
  const spin = [0, 0, -1] as [number, number, number], length = [1, 0, 0] as [number, number, number], plain = [0, 0, 0] as [number, number, number];
  const reads = new Map(Object.keys(into).map((k) => [k, k === "speed" || k === "turning" ? spin : k === "gap" ? length : k === "volts" ? [2, 1, -3, 0, -1] as [number, number, number, number, number] : plain]));
  reads.set("remote.lost", plain); reads.set("remote.age", [0, 0, 1]);
  const program = new core.Program(all.program, reads, new Map(["motor", "servo", "lamp"].map((k) => [k, plain])), () => undefined);
  for (const [k, v] of Object.entries(into)) program.set(k, v);
  for (let i = 0; i < 40; i++) assert.ok(program.tick(i * 0.005));
  const tried = out.map((k) => program.get(k));
  tried.forEach((v, i) => assert.ok(Math.abs(v - real[i]) < 1e-3 * Math.max(1, Math.abs(v)), `${out[i]}: ${real[i]} on the board, ${v} as it was tried`));
  assert.ok(Math.abs(tried[2]) > 0.01 && Math.abs(tried[4]) > 0.1, "it really works something out");
  // And a Raspberry Pi's is Python that reads.
  const pi: Json = { board: "raspberry_pi", power: { adapter: "5 V", amps: 5 }, sensors: [{ name: "gap", is: "hc_sr04", reads: "0.5 m" }, { name: "wheel", is: "hall_switch", reads: "axle.speed", per_turn: 4 }], outputs: [{ name: "servo", is: "sg90", turns: "elbow" }], program: { does: ["servo = if(gap < 300 mm, 40 deg, clamp(wheel * 1 s, 0, 1 rad))"] } };
  const py = await (await open(bench(pi))).file("program.py");
  assert.match(py, /AngularServo/);
  if (spawnSync("python3", ["--version"]).status === 0) { fs.writeFileSync(path.join(dir, "p.py"), py); const r = spawnSync("python3", ["-I", "-c", "import ast, sys; ast.parse(open(sys.argv[1]).read())", path.join(dir, "p.py")], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); }
  fs.rmSync(dir, { recursive: true, force: true });
});
console.log("electronics-3d: all ok");
