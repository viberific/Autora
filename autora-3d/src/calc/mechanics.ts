/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Matter } from '../physics/matter';
import { CalcError, YIELD, hotStrength, over, safe, shearStiff, under, warmLimit, type Calc, type Given, type Need } from './calc';

const { PI } = Math;
const material = (what: string, or?: string): Need => ({ what, material: true, ...(or ? { or } : {}) });
const len = (what: string, or?: number): Need => ({ what, unit: 'mm', ...(or !== undefined ? { or } : {}) });
const SAFETY = (or: number): Need => ({ what: 'safety factor wanted', or });
const HOT: Need = { what: 'how hot it works', unit: 'C', or: 20 };

/** A bar's cross-section: area mm², second moment mm⁴ (its weaker way), and how far its edge is from the middle, mm. */
const SECTION: Record<string, Need> = {
  diameter: { what: 'round: across', unit: 'mm', may: true }, bore: { what: 'round: the hole down it', unit: 'mm', or: 0 },
  width: { what: 'square-edged: across the load', unit: 'mm', may: true }, height: { what: 'square-edged: along the load', unit: 'mm', may: true },
};
function section(g: Given, weaker = false) {
  const [d, b, h] = [g.maybe('diameter'), g.maybe('width'), g.maybe('height')];
  if (d !== null) {
    const i = g.n('bore');
    if (i >= d) throw new CalcError('bore must be smaller than diameter.');
    return { area: (PI / 4) * (d * d - i * i), second: (PI / 64) * (d ** 4 - i ** 4), edge: d / 2 };
  }
  if (b === null || h === null) throw new CalcError('Say the section: diameter (and bore), or width and height.');
  const [w, t] = weaker && b < h ? [h, b] : [b, h];
  return { area: w * t, second: (w * t ** 3) / 12, edge: t / 2 };
}

/** Coarse metric threads: pitch, mm. */
const PITCH: Record<string, number> = { M2: 0.4, 'M2.5': 0.45, M3: 0.5, M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M14: 2, M16: 2, M20: 2.5, M24: 3, M30: 3.5, M36: 4 };
/** What a bolt's class takes: proof and breaking stress, MPa. */
const CLASS: Record<string, [number, number]> = { 4.6: [225, 400], 5.8: [380, 520], 8.8: [600, 830], 10.9: [830, 1040], 12.9: [970, 1220], 'A2-70': [450, 700] };
/** Plain bearings run dry or barely wet: the most pressure MPa, rubbing speed m/s, and the two together, MPa·m/s. */
const RUBS: Record<string, [number, number, number]> = { bronze: [28, 3.8, 2.6], 'iron-grey': [3.5, 4, 1.7], nylon: [7, 1.8, 0.1], pom: [7, 3, 0.1], ptfe: [3.4, 0.5, 0.06], peek: [30, 2, 0.35], oak: [14, 10, 0.4], graphite: [4, 13, 0.5] };

/** The bending stress at a gear's tooth (Lewis, with Barth's factor for speed) and the pressing at its face (Hertz), MPa. */
export function toothStress(o: { teeth: number; mate: number; module: number; width: number; torqueNm: number; rpm: number; matter: Matter; internal?: boolean }) {
  const d = o.module * o.teeth;
  const force = (2000 * o.torqueNm) / d;
  const speed = (PI * d * o.rpm) / 60000;
  const quick = (6.1 + speed) / 6.1;
  const shape = 0.484 - 2.865 / o.teeth;
  const i = o.mate / o.teeth;
  const face = ((Math.cos(PI / 9) * Math.sin(PI / 9)) / 2) * (i / (o.internal ? Math.max(1e-6, i - 1) : i + 1));
  const press = Math.sqrt(o.matter.stiff / (2 * PI * (1 - o.matter.narrows ** 2)));
  return { d, force, speed, bends: (force * quick) / (o.width * o.module * shape), presses: press * Math.sqrt((force * quick) / (o.width * d * face)) };
}

export const MECHANICS: Record<string, Calc> = {
  power: {
    about: 'Power, torque and speed: any two give the third',
    needs: { power: { what: 'power', unit: 'W', may: true }, torque: { what: 'torque', unit: 'N·m', may: true }, speed: { what: 'speed', unit: 'rpm', may: true } },
    work: (g) => {
      const [p, t, s] = [g.maybe('power'), g.maybe('torque'), g.maybe('speed')];
      if ([p, t, s].filter((v) => v === null).length !== 1) throw new CalcError('Give two of power, torque and speed.');
      const w = ((s ?? 0) * 2 * PI) / 60;
      const [P, T] = p === null ? [t! * w, t!] : t === null ? [p, p / w] : [p, t];
      return { gives: [['power', P, 'W'], ['torque', T, 'N·m'], ['speed', s ?? (P / T) * (60 / (2 * PI)), 'rpm']], assumes: ['Steady running, nothing lost.'] };
    },
  },
  gear_pair: {
    about: 'Two spur gears: sizes, how far apart, how they turn, and whether the teeth stand the torque',
    needs: {
      teeth: { what: 'teeth of the gear that drives' }, mate: { what: 'teeth of the one it drives' }, module: len('module (tooth size: diameter over teeth)'), width: len('face width'),
      torque: { what: 'torque on the driving gear', unit: 'N·m', or: 0 }, speed: { what: 'its speed', unit: 'rpm', or: 0 }, material: material('both gears', 'steel-4140'), internal: { what: 'the mate is a ring gear round it', pick: ['yes', 'no'], or: 'no' }, safety: SAFETY(1.5),
    },
    work: (g) => {
      const [z1, z2, m, w, f, matter, internal] = [g.n('teeth'), g.n('mate'), g.n('module'), g.n('width'), g.n('safety'), g.m('material'), g.s('internal') === 'yes'];
      if (![z1, z2].every((z) => Number.isInteger(z) && z >= 6)) throw new CalcError('teeth and mate are whole numbers, 6 or more.');
      if (internal && z2 <= z1) throw new CalcError('A ring gear has more teeth than the gear inside it.');
      const [r1, r2, a] = [(m * z1) / 2, (m * z2) / 2, (m * (internal ? z2 - z1 : z1 + z2)) / 2];
      const [s, c] = [Math.sin(PI / 9), Math.cos(PI / 9)];
      const reach = (r: number, tip: number) => Math.sqrt(Math.max(0, tip * tip - (r * c) ** 2));
      const contact = internal ? (reach(r1, r1 + m) - reach(r2, r2 - m) + a * s) / (PI * m * c) : (reach(r1, r1 + m) + reach(r2, r2 + m) - a * s) / (PI * m * c);
      const t = toothStress({ teeth: z1, mate: z2, module: m, width: w, torqueNm: g.n('torque'), rpm: g.n('speed'), matter, internal });
      const bends = hotStrength(matter, 20);
      // Through-hardened steel's allowable pressing goes by its hardness, which goes by where it parts.
      const face = matter.id.startsWith('steel') && matter.ultimate ? 0.643 * matter.ultimate + 200 : null;
      return {
        gives: [
          ['distance between centres', a, 'mm'], ['driving gear across (pitch, tips)', `${(2 * r1).toFixed(2)}, ${(2 * r1 + 2 * m).toFixed(2)} mm`], ['its mate across (pitch, tips)', `${(2 * r2).toFixed(2)}, ${(2 * r2 + (internal ? -2 : 2) * m).toFixed(2)} mm`],
          ['follows ratio for the joints', ((internal ? 1 : -1) * z1) / z2], ['teeth in mesh', contact], ...(t.force ? [['force on a tooth', t.force, 'N'], ['its root bends at', t.bends, 'MPa'], ['its face presses at', t.presses, 'MPa']] as [string, number, string][] : []),
        ],
        checks: [
          over('teeth in mesh', contact, 1.2), over('teeth on the smaller gear (fewer are undercut at the root)', Math.min(z1, z2), internal ? 12 : 17),
          ...(internal ? [over('teeth the ring has more (fewer foul at the tips)', z2 - z1, 12)] : []), { line: `face width ${w} mm is 6 to 16 modules`, pass: w >= 6 * m - 1e-9 && w <= 16 * m + 1e-9 },
          ...(t.force ? [safe('tooth root', bends / t.bends, f), ...(face ? [safe('tooth face', (face / t.presses) ** 2, 1)] : [])] : []),
        ],
        assumes: ['Full-depth teeth at 20°, cut well, lined up and oiled.', YIELD],
      };
    },
  },
  spring: {
    about: 'A coil spring pushed short: how stiff, its stress, whether it closes up, bows or surges',
    needs: {
      wire: len('wire diameter'), coil: len('coil diameter, middle of the wire'), rate: { what: 'how stiff it should be (or give turns)', unit: 'N/mm', may: true }, turns: { what: 'turns that work', may: true },
      free: len('length with no load'), pushed: len('how far it is pushed at the most'), cycles: { what: 'whether it works over and over', pick: ['yes', 'no'], or: 'yes' }, speed: { what: 'how often it is pushed', unit: 'rpm', or: 0 }, material: material('wire', 'steel-spring'),
    },
    work: (g) => {
      const [d, D, L, x, m, rate] = [g.n('wire'), g.n('coil'), g.n('free'), g.n('pushed'), g.m('material'), g.maybe('rate')];
      const G = shearStiff(m);
      const n = g.maybe('turns') ?? (rate ? (G * d ** 4) / (8 * D ** 3 * rate) : NaN);
      if (Number.isNaN(n)) throw new CalcError('Give rate or turns.');
      const k = (G * d ** 4) / (8 * D ** 3 * n);
      const C = D / d;
      const wahl = (4 * C - 1) / (4 * C - 4) + 0.615 / C;
      const force = k * x;
      const stress = (8 * force * D * wahl) / (PI * d ** 3);
      // Thin drawn wire is stronger than the bar: ASTM A401's figures for steel.
      const parts = m.id === 'steel-spring' ? 1974 / d ** 0.108 : m.ultimate ?? m.strength;
      const most = parts * (g.s('cycles') === 'yes' ? 0.35 : 0.5);
      const solid = (n + 2) * d;
      const kg = m.density * 1e-9 * ((PI * d * d) / 4) * PI * D * n;
      const surge = 30 * Math.sqrt((k * 1000) / kg);
      const speed = g.n('speed');
      return {
        gives: [['rate', k, 'N/mm'], ['turns that work', n], ['turns in all', n + 2], ['force pushed', force, 'N'], ['stress in the wire', stress, 'MPa'], ['closed up at', solid, 'mm'], ['outside across', D + d, 'mm'], ['surges at', surge, 'rpm']],
        checks: [
          under('stress in the wire', stress, most, ' MPa'), over('length left when pushed', L - x, solid + 0.1 * n * d, ' mm'), { line: `coil is ${C.toFixed(1)} times the wire (4 to 12 can be wound)`, pass: C >= 4 && C <= 12 },
          under('free length over coil (more bows sideways without a guide)', L / D, 4), ...(speed ? [over('surge over working speed', surge / speed, 13)] : []),
        ],
        assumes: ['Closed and ground ends (two turns that do not work).', 'Shear stress with Wahl\'s factor; over and over: 35% of where the wire parts, else 50%.'],
      };
    },
  },
  shaft: {
    about: 'A turning shaft under torque and bending: how thick, how much it twists, and the speed it whirls at',
    needs: { torque: { what: 'torque', unit: 'N·m' }, bending: { what: 'bending moment', unit: 'N·m', or: 0 }, length: len('between its bearings'), diameter: { what: 'across (left out: the least that does)', unit: 'mm', may: true }, notch: { what: 'how much a step or keyway multiplies stress', or: 2 }, speed: { what: 'its speed', unit: 'rpm', or: 0 }, material: material('shaft', 'steel-1045'), at: HOT, safety: SAFETY(2) },
    work: (g) => {
      const [T, M, L, kt, f, m] = [g.n('torque') * 1000, g.n('bending') * 1000, g.n('length'), g.n('notch'), g.n('safety'), g.m('material')];
      const Sy = hotStrength(m, g.n('at'));
      const Su = ((m.ultimate ?? m.strength) * Sy) / m.strength;
      const Se = (0.68 * (m.fatigue ?? 0.4 * Su) * Sy) / m.strength;
      const factor = (d: number) => {
        const [back, steady] = [(32 * kt * M) / (PI * d ** 3), (Math.sqrt(3) * 16 * T) / (PI * d ** 3)];
        return Math.min(1 / (back / Se + steady / Su), Sy / Math.hypot(back, steady));
      };
      const least = Math.cbrt(f / factor(1));
      const d = g.maybe('diameter') ?? Math.ceil(least * 2) / 2;
      const twist = ((T * L) / (shearStiff(m) * ((PI * d ** 4) / 32))) * (180 / PI);
      const whirl = (PI / L) ** 2 * Math.sqrt((m.stiff * 1e6 * ((PI * d ** 4) / 64) * 1e-12) / (m.density * ((PI * d * d) / 4) * 1e-6)) * 1e6 * (60 / (2 * PI));
      return {
        gives: [['least across', least, 'mm'], ['worked with', d, 'mm'], ['twists', twist, '°'], ['whirls at', whirl, 'rpm']],
        checks: [safe('turning and bending, for ever', factor(d), f), ...(g.n('speed') ? [over('whirl over working speed', whirl / g.n('speed'), 1.3)] : []), ...warmLimit(m, g.n('at'))],
        assumes: ['Steady torque, bending that turns over each turn (Goodman), a machined finish.', 'Whirl of the bare shaft between two bearings; weights on it bring that down.', YIELD],
      };
    },
  },
  beam: {
    about: 'A bar with a load on it: how much it bends and whether it holds',
    needs: { load: { what: 'force on it', unit: 'N' }, length: len('its length'), held: { what: 'how it is held: one end built in with the load on the other, or the ends resting or built in with the load in the middle', pick: ['one_end', 'ends_rest', 'ends_fixed'], or: 'one_end' }, ...SECTION, material: material('bar', 'steel'), at: HOT, safety: SAFETY(2) },
    work: (g) => {
      const [F, L, m] = [g.n('load'), g.n('length'), g.m('material')];
      const { second, edge } = section(g);
      const [bend, sag] = { one_end: [1, 3], ends_rest: [1 / 4, 48], ends_fixed: [1 / 8, 192] }[g.s('held')]!;
      const stress = (F * L * bend * edge) / second;
      return { gives: [['stress', stress, 'MPa'], ['bends', (F * L ** 3) / (sag * m.stiff * second), 'mm']], checks: [safe('bending', hotStrength(m, g.n('at')) / stress, g.n('safety')), ...warmLimit(m, g.n('at'))], assumes: ['A straight, slender bar and a steady load.', YIELD] };
    },
  },
  column: {
    about: 'A rod or leg that is squeezed: the load it bows out at',
    needs: { load: { what: 'force along it', unit: 'N' }, length: len('its length'), ends: { what: 'its ends', pick: ['pinned', 'fixed', 'one_free'], or: 'pinned' }, ...SECTION, material: material('rod', 'steel'), at: HOT, safety: SAFETY(3) },
    work: (g) => {
      const [F, m, { area, second }] = [g.n('load'), g.m('material'), section(g, true)];
      const Sy = m.crush ?? hotStrength(m, g.n('at'));
      const slender = (g.n('length') * { pinned: 1, fixed: 0.65, one_free: 2.1 }[g.s('ends')]!) / Math.sqrt(second / area);
      const turn = Math.sqrt((2 * PI * PI * m.stiff) / Sy);
      const stress = slender > turn ? (PI * PI * m.stiff) / slender ** 2 : Sy * (1 - (Sy * slender ** 2) / (4 * PI * PI * m.stiff));
      return { gives: [['bows out at', stress * area, 'N'], ['slenderness', slender]], checks: [safe('squeezed', (stress * area) / F, g.n('safety'))], assumes: ['Straight, and loaded down its middle (Euler when slender, Johnson when stout).', YIELD] };
    },
  },
  bolt: {
    about: 'Bolts that hold two things together against a pull: how tight, and whether they hold and stay shut',
    needs: { size: { what: 'thread', pick: Object.keys(PITCH) }, class: { what: 'strength class', pick: Object.keys(CLASS), or: '8.8' }, count: { what: 'how many', or: 1 }, pull: { what: 'force pulling the joint apart, on them all', unit: 'N' }, into: material('what they screw into', 'steel'), depth: { what: 'how deep they screw in', unit: 'mm', may: true }, safety: SAFETY(1.5) },
    work: (g) => {
      const d = Number(g.s('size').slice(1));
      const area = (PI / 4) * (d - 0.9382 * PITCH[g.s('size')]) ** 2;
      const [proof, parts] = CLASS[g.s('class')];
      const each = g.n('pull') / g.n('count');
      const tight = 0.75 * proof * area;
      const m = g.m('into');
      const least = Math.max(d, (2 * area * parts) / (0.577 * PI * d * (m.ultimate ?? m.strength)));
      return {
        gives: [['pull on each', each, 'N'], ['each holds (proof)', proof * area, 'N'], ['tighten to', (0.2 * tight * d) / 1000, 'N·m'], ['which squeezes with', tight, 'N'], ['least thread depth in it', least, 'mm']],
        checks: [safe('stays shut', tight / each, g.n('safety')), safe('bolt', (proof * area) / (tight + 0.25 * each), 1), ...(g.maybe('depth') !== null ? [over('thread depth', g.n('depth'), least, ' mm')] : [])],
        assumes: ['Coarse thread, dry, tightened to 75% of proof; a quarter of the pull reaches the bolt.'],
      };
    },
  },
  ball_bearing: {
    about: 'A ball or roller bearing: how many hours it lasts',
    needs: { load: { what: 'force on it', unit: 'N' }, rating: { what: "its dynamic rating C, from the maker's table", unit: 'N' }, speed: { what: 'speed', unit: 'rpm' }, kind: { what: 'kind', pick: ['ball', 'roller'], or: 'ball' }, hours: { what: 'hours wanted', or: 5000 } },
    work: (g) => {
      const h = ((g.n('rating') / g.n('load')) ** (g.s('kind') === 'ball' ? 3 : 10 / 3) * 1e6) / (60 * g.n('speed'));
      return { gives: [['lasts (9 in 10 of them)', h, 'hours']], checks: [over('life', h, g.n('hours'), ' h')], assumes: ['ISO 281 basic life: clean, oiled, well fitted, load straight across.'] };
    },
  },
  plain_bearing: {
    about: 'A shaft turning in a plain bush: pressure, rubbing speed, heat, and whether oil can carry it',
    needs: { load: { what: 'force on it', unit: 'N' }, diameter: len('shaft'), length: len('bush length'), speed: { what: 'speed', unit: 'rpm' }, bush: { what: 'bush', pick: Object.keys(RUBS), or: 'bronze' }, oil: { what: 'whether oil is pumped to it', pick: ['yes', 'no'], or: 'no' }, thick: { what: 'oil thickness when hot, Pa·s (SAE 30 at 90 °C is about 0.012)', or: 0.012 } },
    work: (g) => {
      const [d, oil] = [g.n('diameter'), g.s('oil') === 'yes'];
      const p = g.n('load') / (d * g.n('length'));
      const v = (PI * d * g.n('speed')) / 60000;
      const [pm, vm, pvm] = RUBS[g.s('bush')];
      // Sommerfeld's number, with a gap of a thousandth of the shaft all round.
      const film = (1e6 * g.n('thick') * (g.n('speed') / 60)) / (p * 1e6);
      return {
        gives: [['pressure', p, 'MPa'], ['rubbing speed', v, 'm/s'], ['pressure times speed', p * v, 'MPa·m/s'], ['heat it makes', (oil ? 0.005 : 0.12) * g.n('load') * v, 'W']],
        checks: oil ? [under('pressure', p, pm, ' MPa'), over('oil film number (Sommerfeld)', film, 0.08)] : [under('pressure', p, pm, ' MPa'), under('rubbing speed', v, vm, ' m/s'), under('pressure times speed', p * v, pvm, ' MPa·m/s')],
        assumes: [oil ? 'Oil all round it, clearance about a thousandth of the shaft. Give the average load: a peak that lasts a moment (burning in an engine) is carried by oil that has no time to leave.' : 'Barely wet or dry: friction 0.12.'],
      };
    },
  },
  press_fit: {
    about: 'A hub pressed on a solid shaft: how hard it grips, whether it splits, and how hot to warm it to slip on',
    needs: { diameter: len('shaft'), hub: len('hub outside'), length: len('how long they touch'), tight: { what: 'how much bigger the shaft is than the hole', unit: 'mm' }, shaft: material('shaft', 'steel-1045'), material: material('hub', 'steel'), torque: { what: 'torque it must carry', unit: 'N·m', or: 0 }, grip: { what: 'friction between them', or: 0.15 }, safety: SAFETY(1.5) },
    work: (g) => {
      const [d, D, L, x, s, h] = [g.n('diameter'), g.n('hub'), g.n('length'), g.n('tight'), g.m('shaft'), g.m('material')];
      if (D <= d) throw new CalcError('hub must be bigger than the shaft.');
      const k = (D * D + d * d) / (D * D - d * d);
      const p = x / (d * ((k + h.narrows) / h.stiff + (1 - s.narrows) / s.stiff));
      const carries = (PI * g.n('grip') * p * d * d * L) / 2000;
      const T = g.n('torque');
      const pulls = h.crush ? p * k : Math.sqrt((p * k) ** 2 + p * p + p * p * k);
      return { gives: [['they press at', p, 'MPa'], ['carries', carries, 'N·m'], ['press it on with', PI * g.n('grip') * p * d * L, 'N'], ['hub stress', pulls, 'MPa'], ['or warm the hub by', (x + d / 1000) / (h.expand * 1e-6 * d), '°C']], checks: [safe('hub', h.strength / pulls, g.n('safety')), ...(T ? [safe('grip', carries / T, g.n('safety'))] : [])], assumes: ['Both springy, smooth and at one temperature.', YIELD] };
    },
  },
  fatigue: {
    about: 'A load that comes and goes: whether it cracks in the end, and after how many times',
    needs: { most: { what: 'highest stress', unit: 'MPa' }, least: { what: 'lowest stress (below 0 when squeezed)', unit: 'MPa', or: 0 }, notch: { what: 'how much a corner or hole multiplies it', or: 1 }, finish: { what: 'surface', pick: ['polished', 'machined', 'rough', 'printed'], or: 'machined' }, material: material('part'), at: HOT, safety: SAFETY(1.5) },
    work: (g) => {
      const m = g.m('material');
      if (!m.fatigue || !m.ultimate) throw new CalcError(`${m.name} has no fatigue figure here.`);
      const hot = hotStrength(m, g.n('at')) / m.strength;
      const Se = m.fatigue * hot * 0.85 * { polished: 1, machined: 0.8, rough: 0.55, printed: 0.4 }[g.s('finish')]!;
      const Su = m.ultimate * hot;
      const [back, mid] = [((g.n('most') - g.n('least')) / 2) * g.n('notch'), Math.max(0, (g.n('most') + g.n('least')) / 2)];
      const factor = 1 / (back / Se + mid / Su);
      const full = mid < Su ? back / (1 - mid / Su) : Infinity;
      const b = -Math.log10((0.9 * Su) / Se) / 3;
      const times = full <= Se ? Infinity : full >= 0.9 * Su ? 1000 : (full / ((0.9 * Su) ** 2 / Se)) ** (1 / b);
      return { gives: [['swings by', back, 'MPa each way'], ['stands for ever', Se, 'MPa each way'], ['cracks after about', Number.isFinite(times) ? times.toExponential(1).replace('e+', ' x 10^') : 'never (over 10 million)', Number.isFinite(times) ? 'times' : '']], checks: [safe('for ever (Goodman)', factor, g.n('safety'))], assumes: ['No rust, no cracks to start with. Aluminium has no true "for ever": its figure is for some hundred million times.'] };
    },
  },
  roller_contact: {
    about: 'A roller or ball pressed on something (a cam and its follower): the pressing at the spot where they meet',
    needs: { load: { what: 'force', unit: 'N' }, radius: len('its radius'), on: { what: "radius of what it rolls on (left out: flat; below 0: a hollow)", unit: 'mm', may: true }, width: { what: 'length of the line they touch along (left out: a ball)', unit: 'mm', may: true }, material: material('both', 'steel-bearing') },
    work: (g) => {
      const [F, m, r2, w] = [g.n('load'), g.m('material'), g.maybe('on'), g.maybe('width')];
      const R = 1 / (1 / g.n('radius') + (r2 ? 1 / r2 : 0));
      if (!(R > 0)) throw new CalcError('A hollow must be wider than what rolls in it.');
      const E = m.stiff / (2 * (1 - m.narrows ** 2));
      const p = w ? Math.sqrt((F * E) / (PI * w * R)) : Math.cbrt((6 * F * E * E) / (PI ** 3 * R * R));
      return { gives: [['presses at', p, 'MPa']], checks: [under('pressing', p, (w ? 1.67 : 1.6) * m.strength, ' MPa')], assumes: ['Smooth and clean (Hertz); the limit is where it first dents below the skin. Pits come sooner when it rolls for long.'] };
    },
  },
  flywheel: {
    about: 'A round wheel: how much energy it holds, and the speed it would fly apart at',
    needs: { diameter: len('across'), thickness: len('thickness'), speed: { what: 'speed', unit: 'rpm' }, material: material('wheel', 'steel'), safety: SAFETY(3) },
    work: (g) => {
      const [m, r, w] = [g.m('material'), g.n('diameter') / 2000, (g.n('speed') * 2 * PI) / 60];
      const kg = PI * r * r * (g.n('thickness') / 1000) * m.density;
      const inertia = (kg * r * r) / 2;
      const stress = (((3 + m.narrows) / 8) * m.density * (w * r) ** 2) / 1e6;
      return { gives: [['weighs', kg, 'kg'], ['inertia', inertia, 'kg·m²'], ['holds', (inertia * w * w) / 2, 'J'], ['rim speed', w * r, 'm/s'], ['stress at its middle', stress, 'MPa'], ['bends for good at', g.n('speed') * Math.sqrt(m.strength / stress), 'rpm']], checks: [safe('flying apart', m.strength / stress, g.n('safety'))], assumes: ['A solid disc; even a small hole in its middle doubles the stress there.', YIELD] };
    },
  },
  drop: {
    about: 'Something dropped or knocked: how much harder it hits than it weighs',
    needs: { mass: { what: 'what falls', unit: 'kg' }, height: len('how far it falls'), gives: { what: 'how far what it lands on gives under its plain weight', unit: 'mm' } },
    work: (g) => {
      const k = 1 + Math.sqrt(1 + (2 * g.n('height')) / g.n('gives'));
      return { gives: [['times its weight', k], ['hits with', k * g.n('mass') * 9.80665, 'N']], assumes: ['What it lands on springs, and takes all the energy.'] };
    },
  },
};
