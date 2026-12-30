/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalcError, YIELD, over, safe, under, type Calc, type Need } from './calc';

const { PI } = Math;
const len = (what: string, or?: number): Need => ({ what, unit: 'mm', ...(or !== undefined ? { or } : {}) });

/** Where metals stand in sea water, volts: a pair far apart eats the lower one where both are wet. */
const VOLTS: [RegExp, number][] = [[/^magnesium/, -1.6], [/^zinc/, -1.0], [/^aluminium/, -0.8], [/^(steel|iron)/, -0.6], [/^(lead|tin)/, -0.45], [/^(brass|bronze|copper|beryllium)/, -0.3], [/^stainless/, -0.1], [/^(inconel|titanium)/, -0.05], [/^(silver|gold|graphite|carbon-fibre)/, 0.1]];
/** ISO 286: the sizes a tolerance is worked out for, mm, and the fits people use. */
const STEPS = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500];
const FITS: Record<string, { hole: number; shaft: number; at: (d: number) => number; is: string }> = {
  'H9/d9': { hole: 40, shaft: 40, at: (d) => -16 * d ** 0.44, is: 'runs loose' }, 'H8/f7': { hole: 25, shaft: 16, at: (d) => -5.5 * d ** 0.41, is: 'runs in oil' },
  'H7/g6': { hole: 16, shaft: 10, at: (d) => -2.5 * d ** 0.34, is: 'slides, no shake' }, 'H7/h6': { hole: 16, shaft: 10, at: () => 0, is: 'just goes in by hand' },
  'H7/k6': { hole: 16, shaft: 10, at: (d) => 0.6 * Math.cbrt(d), is: 'taps in, holds its place' }, 'H7/p6': { hole: 16, shaft: 10, at: (d) => 5.6 * d ** 0.41, is: 'is pressed in and stays' }, 'H7/s6': { hole: 16, shaft: 10, at: (d) => 16 * 0.45 * Math.cbrt(d) + 0.4 * d, is: 'is pressed hard, or shrunk on' },
};

/** What a builder asks next: fits, rust, wires, belts, welds and rams. */
export const PRACTICE: Record<string, Calc> = {
  fit: {
    about: 'A shaft in a hole made to ISO limits: the sizes to make them, and how loose or tight that is',
    needs: { size: len('the size of both'), fit: { what: Object.entries(FITS).map(([k, f]) => `${k} ${f.is}`).join(', '), pick: Object.keys(FITS) } },
    work: (g) => {
      const top = STEPS.findIndex((s) => g.n('size') <= s);
      if (top < 0 || g.n('size') < 1) throw new CalcError('size is 1 to 500 mm.');
      const d = Math.sqrt((top ? STEPS[top - 1] : 1) * STEPS[top]);
      const i = 0.45 * Math.cbrt(d) + 0.001 * d;
      const f = FITS[g.s('fit')];
      const near = f.at(d);
      const [lo, hi] = near < 0 || f.at(1) === 0 ? [near - f.shaft * i, near] : [near, near + f.shaft * i];
      const um = (v: number) => `${v >= 0 ? '+' : ''}${(v / 1000).toFixed(3)}`;
      return { gives: [['hole', `${g.n('size')} ${um(0)} / ${um(f.hole * i)} mm`], ['shaft', `${g.n('size')} ${um(lo)} / ${um(hi)} mm`], ['loosest', (f.hole * i - lo) / 1000, 'mm gap'], ['tightest', -hi / 1000, 'mm gap (below 0: it squeezes)'], ['it', f.is]], assumes: ['Worked from the ISO 286 formulas: the printed tables round to a micron or two. A 3D print holds about 0.2 mm, so leave that much instead.'] };
    },
  },
  corrosion: {
    about: 'Two metals touching in the wet: whether one eats the other',
    needs: { one: { what: 'a metal', material: true }, other: { what: 'the other', material: true }, where: { what: 'where it lives', pick: ['dry', 'outdoors', 'sea'], or: 'outdoors' } },
    work: (g) => {
      const volts = (k: string) => VOLTS.find(([re]) => re.test(g.m(k).id))?.[1] ?? (() => { throw new CalcError(`${g.m(k).name} does not take part: it is no metal.`); })();
      const [a, b] = [volts('one'), volts('other')];
      return { gives: [['apart by', Math.abs(a - b), 'V'], ['the one that goes', a === b ? 'neither' : g.m(a < b ? 'one' : 'other').name]], checks: [under('apart', Math.abs(a - b), { dry: 0.5, outdoors: 0.25, sea: 0.15 }[g.s('where')]!, ' V')], assumes: ['Too far apart: paint both, or put plastic between them, and never a small part of the weaker metal in a big one of the stronger.'] };
    },
  },
  wire: {
    about: 'A copper wire carrying current: the voltage it loses and whether it runs hot',
    needs: { current: { what: 'amperes' }, length: { what: 'one way', unit: 'mm' }, area: { what: 'copper across', unit: 'mm^2' }, volts: { what: 'supply voltage' } },
    work: (g) => {
      const [I, A] = [g.n('current'), g.n('area')];
      const drop = (I * 0.0175 * 2 * g.n('length')) / 1000 / A;
      return { gives: [['loses', drop, 'V'], ['of the supply', (100 * drop) / g.n('volts'), '%'], ['heat in the wire', drop * I, 'W']], checks: [under('current for its size', I / A, 6 + 6 / A, ' A/mm²'), under('voltage lost', (100 * drop) / g.n('volts'), 5, ' %')], assumes: ['Copper, there and back, one wire in open air. In a bundle or a wall, halve the current. Mains wiring follows the rules where you are.'] };
    },
  },
  belt: {
    about: 'A toothed or vee belt between two pulleys: its length, how it grips, and the pull on the shafts',
    needs: { small: len('small pulley across'), large: len('large pulley across'), apart: len('between centres'), power: { what: 'power', unit: 'W' }, speed: { what: "the small pulley's speed", unit: 'rpm' }, kind: { what: 'belt', pick: ['toothed', 'vee', 'flat'], or: 'toothed' } },
    work: (g) => {
      const [d, D, c] = [g.n('small'), g.n('large'), g.n('apart')];
      if (c <= (d + D) / 2) throw new CalcError('The pulleys touch: put them further apart.');
      const wrap = PI - 2 * Math.asin((D - d) / (2 * c));
      const v = (PI * d * g.n('speed')) / 60000;
      const pull = g.n('power') / v;
      const grips = Math.exp({ toothed: 6, vee: 0.51 / Math.sin((19 * PI) / 180) / 3, flat: 0.3 }[g.s('kind')]! * wrap);
      const slack = pull / (grips - 1);
      return { gives: [['belt length', 2 * c * Math.sin(wrap / 2) + (D * (2 * PI - wrap) + d * wrap) / 2, 'mm'], ['follows ratio for the joints', d / D], ['wraps the small one by', (wrap * 180) / PI, '°'], ['belt speed', v, 'm/s'], ['belt pulls', pull, 'N'], ['pull on each shaft', 2 * slack + pull, 'N']], checks: [over('wrap', (wrap * 180) / PI, 120, '°'), under('belt speed', v, 30, ' m/s')], assumes: ['Tight enough and lined up. How much a belt of a given width carries is in its maker\'s table.'] };
    },
  },
  weld: {
    about: 'A fillet weld: whether it stands the force',
    needs: { load: { what: 'force along or across it', unit: 'N' }, leg: len('leg of the weld'), length: len('its length, all told'), material: { what: 'what is welded', material: true, or: 'steel' }, repeats: { what: 'whether the load comes back over and over', pick: ['yes', 'no'], or: 'no' }, safety: { what: 'safety factor', or: 2 } },
    work: (g) => {
      const m = g.m('material');
      const stress = g.n('load') / (0.707 * g.n('leg') * g.n('length'));
      const softer = m.id.startsWith('aluminium') ? 0.45 : m.id === 'steel' || m.id === 'steel-hsla' || m.id.startsWith('stainless-3') ? 1 : 0.6;
      const stands = g.s('repeats') === 'yes' ? 35 * (m.stiff / 200000) : 0.577 * m.strength * softer;
      return { gives: [['stress in its throat', stress, 'MPa'], ['it stands', stands, 'MPa']], checks: [safe('weld', stands / stress, g.n('safety'))], assumes: ['A sound weld with matching filler; heat softens hardened steel and aluminium beside it, which is counted.', YIELD] };
    },
  },
  ram: {
    about: 'A hydraulic or air cylinder: its push, its pull, and the flow it takes',
    needs: { bore: len('across inside'), rod: len('its rod', 0), pressure: { what: 'pressure', unit: 'bar' }, travel: len('how far it goes'), seconds: { what: 'in how long', unit: 's', or: 1 } },
    work: (g) => {
      const [a, b] = [(PI / 4) * g.n('bore') ** 2, (PI / 4) * (g.n('bore') ** 2 - g.n('rod') ** 2)];
      const p = g.n('pressure') / 10;
      return { gives: [['pushes', p * a, 'N'], ['pulls', p * b, 'N'], ['takes', (a * g.n('travel') * 6e-5) / g.n('seconds'), 'litres a minute'], ['power', (p * a * g.n('travel')) / 1000 / g.n('seconds'), 'W']], assumes: ['No loss at the seals (about a tenth in air). Its tube is pressure_wall, its rod column.'] };
    },
  },
};
