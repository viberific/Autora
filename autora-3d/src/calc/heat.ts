/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { tyreStiffness, tyreUnder } from '../physics/tyre';
import { C0, OUTSIDE, runSteady, type CylinderSpec } from '../physics/gas';
import { ROOM_C, strengthLeft, type Matter } from '../physics/matter';
import { figure } from '../project/quantity';
import { CalcError, YIELD, hotStrength, over, safe, under, warmLimit, type Calc, type Given, type Need } from './calc';
import { camCurve } from './cam';

const { PI } = Math;
const len = (what: string, or?: number): Need => ({ what, unit: 'mm', ...(or !== undefined ? { or } : {}) });
const mat = (what: string, or?: string): Need => ({ what, material: true, ...(or ? { or } : {}) });
const conducts = (m: Matter) => m.conducts ?? (() => { throw new CalcError(`How well ${m.name} conducts heat is not known here.`); })();

/** What runs in pipes: kg/m³ and Pa·s. */
const FLUIDS: Record<string, [number, number]> = { water: [998, 0.001], oil: [870, 0.1], hot_oil: [820, 0.012], petrol: [740, 0.0006], coolant: [1060, 0.0035], air: [1.2, 0.0000181] };

const ENGINE: Record<string, Need> = {
  bore: len('cylinder across'), stroke: len('how far the piston goes'), cylinders: { what: 'how many', or: 1 }, compression: { what: 'compression ratio', or: 8 }, speed: { what: 'speed', unit: 'rpm' },
  manifold: { what: 'pressure it breathes in (0.95 bar: open throttle, 0.35 bar: idling)', unit: 'bar', or: 0.95 }, octane: { what: "the fuel's octane number", or: 95 }, spark: { what: 'degrees the spark comes before the top', or: 22 }, burn: { what: 'degrees the burn takes', or: 55 }, mixture: { what: 'air over what the fuel needs (1: just enough)', or: 1 }, rod: { what: 'connecting rod between its eyes (1.75 strokes unless said)', unit: 'mm', may: true }, wall: { what: 'cylinder wall', unit: 'C', or: 180 },
};
/** An engine's cylinder from what the sum was given, and the same run to steady running. */
function engine(g: Given) {
  const [B, S, cr] = [g.n('bore') / 1000, g.n('stroke') / 1000, g.n('compression')];
  if (cr < 3 || cr > 16) throw new CalcError('compression is 3 to 16 for a petrol engine.');
  const swept = (PI / 4) * B * B * S;
  const spec: CylinderSpec = { bore: B, swept, clearance: swept / (cr - 1), intake: 0.42 * B, exhaust: 0.36 * B, manifold: g.n('manifold') * 1e5, inletK: 305, wallK: g.n('wall') + C0, spark: g.n('spark'), burn: g.n('burn'), lambda: g.n('mixture'), octane: g.n('octane') };
  const rod = (g.maybe('rod') ?? 1.75 * g.n('stroke')) / 1000;
  if (rod < 1.2 * S) throw new CalcError('The connecting rod is too short for the stroke: at least 1.2 strokes.');
  const run = runSteady(spec, { stroke: S, rod, rpm: g.n('speed'), lift: 0.105 * B, opens: 250, peak: 110 });
  const rubs = (0.97e5 + (0.15e5 * g.n('speed')) / 1000) * swept * (g.n('speed') / 120);
  return { B, S, cr, swept, rod, run, rubs, area: (PI / 4) * B * B };
}
const LEAN = 'One evenly mixed zone, a normal burn and valve timing: about a tenth out for an ordinary four-stroke. Rubbing and pumps are taken off by the usual rule (about 1 bar and rising with speed).';

export const HEAT: Record<string, Calc> = {
  pressure_wall: {
    about: 'A pipe, cylinder or tank under pressure: how thick its wall and end must be, and the pressure that bursts it',
    needs: { bore: len('across inside'), pressure: { what: 'pressure inside, above outside', unit: 'bar' }, wall: { what: 'wall thickness (left out: the least that does)', unit: 'mm', may: true }, material: mat('wall'), at: { what: 'how hot the wall is', unit: 'C', or: 20 }, safety: { what: 'safety factor (4 is usual; gas needs it)', or: 4 } },
    work: (g) => {
      const [d, p, m, f] = [g.n('bore'), g.n('pressure') / 10, g.m('material'), g.n('safety')];
      const S = hotStrength(m, g.n('at'));
      // Lamé's thick wall: what bends is judged by von Mises with closed ends, what breaks by its hoop pull.
      const stress = (t: number) => { const k2 = ((d + 2 * t) / d) ** 2; return m.crush ? (p * (k2 + 1)) / (k2 - 1) : (Math.sqrt(3) * p * k2) / (k2 - 1); };
      const allow = S / f;
      const k2 = m.crush ? (allow + p) / (allow - p) : allow / (allow - Math.sqrt(3) * p);
      const least = k2 > 1 ? (d * (Math.sqrt(k2) - 1)) / 2 : Infinity;
      const wall = g.maybe('wall');
      if (wall === null && !Number.isFinite(least)) throw new CalcError(`No thickness of ${m.name} holds ${g.n('pressure')} bar ${figure(f)} times over.`, 'Take a stronger material or a lower pressure.');
      const t = wall ?? least;
      const Su = ((m.ultimate ?? m.strength) * S) / m.strength;
      const burst = m.crush ? Su * ((((d + 2 * t) / d) ** 2 - 1) / (((d + 2 * t) / d) ** 2 + 1)) : ((2 * S) / Math.sqrt(3)) * (2 - S / Su) * Math.log((d + 2 * t) / d);
      return {
        gives: [['least wall', least, 'mm'], ['worked with', t, 'mm'], ['stress in the wall', stress(t), 'MPa'], [m.crush ? 'breaks at' : 'bends for good at', (g.n('pressure') * S) / stress(t), 'bar'], ['bursts at about', burst * 10, 'bar'], ['flat end, built in at its edge: least', d * Math.sqrt((0.1875 * p) / allow), 'mm'], ['pushes on the end', p * (PI / 4) * d * d, 'N']],
        checks: [safe('wall', S / stress(t), f), ...warmLimit(m, g.n('at'))],
        assumes: ['A round, seamless wall with no holes (a hole can treble the stress beside it).', 'Pressure that comes and goes cracks it sooner: see fatigue.', 'A tank of gas that bursts can kill. Test it full of water, never air, and follow the pressure-vessel rules where you are.', YIELD],
      };
    },
  },
  heat_through: {
    about: 'Heat going through a wall from something hot to something cold: how much, and how hot each face gets',
    needs: { area: { what: 'area', unit: 'mm^2' }, thickness: len('wall'), material: mat('wall'), hot: { what: 'the hot side', unit: 'C' }, cold: { what: 'the cold side', unit: 'C', or: 20 }, hot_film: { what: 'how well the hot side passes heat, W/m²·K (burning gas 300, water 1000, still air 10)', or: 300 }, cold_film: { what: 'the same for the cold side (still air 10, wind 60, water 1000)', or: 60 } },
    work: (g) => {
      const [m, a] = [g.m('material'), g.n('area') * 1e-6];
      const [r1, r2, r3] = [1 / g.n('hot_film'), g.n('thickness') / 1000 / conducts(m), 1 / g.n('cold_film')];
      const q = (g.n('hot') - g.n('cold')) / (r1 + r2 + r3);
      const face = g.n('hot') - q * r1;
      return { gives: [['heat', q * a, 'W'], ['hot face', face, '°C'], ['cold face', g.n('cold') + q * r3, '°C'], ['strength left at the hot face', 100 * strengthLeft(m, face), '%']], checks: warmLimit(m, face), assumes: ['Steady, straight through. Hot parts glow heat away too, which is left out.'] };
    },
  },
  fins: {
    about: 'Cooling fins round a hot cylinder: how much heat they shed, and whether that is enough',
    needs: { diameter: len('cylinder at the root of the fins'), length: len('how much of it has fins'), height: len('how far they stand out'), thickness: len('fin thickness'), gap: len('space between them'), wind: { what: 'air speed past them', unit: 'm/s' }, root: { what: 'how hot the root may be', unit: 'C', or: 200 }, air: { what: 'air', unit: 'C', or: 25 }, shed: { what: 'heat to get rid of', unit: 'W', or: 0 }, material: mat('fins', 'aluminium-cast') },
    work: (g) => {
      const [m, D, H, t, gap] = [g.m('material'), g.n('diameter') / 1000, g.n('height') / 1000, g.n('thickness') / 1000, g.n('gap') / 1000];
      const Re = (Math.max(0.5, g.n('wind')) * D * 1.2) / 0.0000205;
      const Nu = 0.134 * Re ** 0.681 * 0.89 * (gap / H) ** 0.2 * (gap / t) ** 0.1134;
      const h = (Nu * 0.028) / D;
      const n = Math.floor(g.n('length') / 1000 / (t + gap));
      const out = D + 2 * H + t;
      const mH = Math.sqrt((2 * h) / (conducts(m) * t)) * (H + t / 2) * (1 + 0.35 * Math.log(out / D));
      const good = Math.tanh(mH) / mH;
      const heat = h * (n * 2 * (PI / 4) * (out ** 2 - D ** 2) * good + n * PI * D * gap) * (g.n('root') - g.n('air'));
      return { gives: [['fins', n], ['heat they shed', heat, 'W'], ['how well each fin works', good * 100, '%'], ['film', h, 'W/m²·K']], checks: [...(g.n('shed') ? [over('heat shed', heat, g.n('shed'), ' W')] : []), { line: `gap of ${g.n('gap')} mm lets the air through (2 mm or more)`, pass: gap >= 0.002 }, ...warmLimit(m, g.n('root'))], assumes: ['Round fins with the wind straight across (Briggs and Young): the sheltered side is worse without a baffle.'] };
    },
  },
  warm_up: {
    about: 'How long something takes to heat or cool',
    needs: { mass: { what: 'mass', unit: 'kg' }, area: { what: 'its surface', unit: 'mm^2' }, material: mat('it'), from: { what: 'starts at', unit: 'C', or: 20 }, to: { what: 'to reach', unit: 'C' }, around: { what: 'what is round it', unit: 'C' }, film: { what: 'how well heat passes, W/m²·K (still air 10, wind 60, water 1000)', or: 10 } },
    work: (g) => {
      const m = g.m('material');
      const share = (g.n('to') - g.n('around')) / (g.n('from') - g.n('around'));
      if (!(share > 0 && share <= 1)) throw new CalcError('It can only get to somewhere between where it starts and what is round it.');
      const tau = (g.n('mass') * (m.heats ?? 900)) / (g.n('film') * g.n('area') * 1e-6);
      const melt = m.meltC !== undefined && g.n('around') > m.meltC;
      return { gives: [['takes', -tau * Math.log(share), 's'], ['two thirds of the way in', tau, 's'], ...(melt ? [['would melt at', m.meltC!, '°C'] as [string, number, string]] : [])], checks: warmLimit(m, Math.max(g.n('from'), g.n('to'))), assumes: ['Warm all through at once: true when it is thin, or a good conductor.'] };
    },
  },
  running_fit: {
    about: 'A clearance that changes with heat (a piston in its cylinder, a shaft in its bush): what is left when hot',
    needs: { diameter: len('the hole, cold'), gap: { what: 'clearance across, cold', unit: 'mm' }, inner: mat('what is inside'), outer: mat('what is round it'), inner_at: { what: 'inside part, running', unit: 'C' }, outer_at: { what: 'outside part, running', unit: 'C' }, least: { what: 'least clearance wanted when hot (a thousandth of the hole unless said)', unit: 'mm', may: true } },
    work: (g) => {
      const [d, a, b] = [g.n('diameter'), g.m('inner'), g.m('outer')];
      const [ga, gb] = [(d - g.n('gap')) * a.expand * 1e-6 * (g.n('inner_at') - ROOM_C), d * b.expand * 1e-6 * (g.n('outer_at') - ROOM_C)];
      const hot = g.n('gap') + gb - ga;
      const least = g.maybe('least') ?? d / 1000;
      return { gives: [['inside grows', ga, 'mm'], ['outside grows', gb, 'mm'], ['clearance when hot', hot, 'mm'], ['clearance to give it cold', least + ga - gb, 'mm']], checks: [over('clearance when hot', hot, least, ' mm'), ...warmLimit(a, g.n('inner_at')), ...warmLimit(b, g.n('outer_at'))], assumes: ['Each part at one temperature all through; made at 20 °C.'] };
    },
  },
  held_from_growing: {
    about: 'Something that warms but cannot grow: the stress that makes',
    needs: { material: mat('part'), rise: { what: 'how much it warms, °C' }, safety: { what: 'safety factor wanted', or: 1.5 } },
    work: (g) => {
      const [m, dt] = [g.m('material'), g.n('rise')];
      const stress = m.stiff * m.expand * 1e-6 * dt;
      return { gives: [['stress', stress, 'MPa'], ['it would have grown', m.expand * dt * 1e-3, 'mm a metre']], checks: [safe('held', hotStrength(m, ROOM_C + dt) / Math.max(1e-9, stress), g.n('safety'))], assumes: ['Held perfectly stiffly at both ends; a slot or a bend lets it go.', YIELD] };
    },
  },
  tyre: {
    about: 'A tyre blown up: how far it goes down, the patch it stands on, the pressure it wants, the pull in its casing',
    needs: { load: { what: 'weight on this one tyre', unit: 'N' }, pressure: { what: 'air in it over the air outside (psi, bar, kPa)', unit: 'bar' }, diameter: len('across the tyre'), width: len('width of the tyre'), sag: { what: 'most it should go down, of its width', or: 0.15 } },
    work: (g) => {
      const [F, p, R, w, most] = [g.n('load'), g.n('pressure'), g.n('diameter') / 2, g.n('width'), g.n('sag')];
      const t = tyreUnder(p, R, w, F);
      const least = (p * t.share) / most;
      return {
        gives: [['goes down', t.sag, 'mm'], ['of its width', t.share * 100, '%'], ['patch on the road', t.patch / 100, 'cm²'], ['patch is long', t.long, 'mm'], ['stiffness', tyreStiffness(p, R, w), 'N/mm'], ['pressure', p * 14.5038, 'psi'], ['least pressure for this load', least, 'bar'], ['least pressure for this load, in psi', least * 14.5038, 'psi'], ['pull in the casing', (p * 0.1 * w) / 2, 'N/mm']],
        checks: [under('goes down, of its width', t.share * 100, most * 100, ' %')],
        assumes: ['A plain casing: about a third out either way. Never blow a tyre up past the figure on its side wall, whatever this says.', 'Pressure rises by about a third of a hundredth for each °C it warms.'],
      };
    },
  },
  pipe_flow: {
    about: 'Something flowing in a pipe: the pressure it takes, and the pump',
    needs: { bore: len('across inside'), length: len('length'), flow: { what: 'flow, litres a minute' }, fluid: { what: 'what flows', pick: Object.keys(FLUIDS), or: 'water' }, rough: { what: 'roughness of the wall', unit: 'mm', or: 0.01 } },
    work: (g) => {
      const [rho, mu] = FLUIDS[g.s('fluid')];
      const [d, q] = [g.n('bore') / 1000, g.n('flow') / 60000];
      const v = q / ((PI / 4) * d * d);
      const Re = (rho * v * d) / mu;
      const f = Re < 2300 ? 64 / Re : (-1.8 * Math.log10((g.n('rough') / g.n('bore') / 3.7) ** 1.11 + 6.9 / Re)) ** -2;
      const dp = (f * (g.n('length') / g.n('bore')) * rho * v * v) / 2;
      const most = g.s('fluid') === 'air' ? 30 : 5;
      return { gives: [['speed', v, 'm/s'], ['Reynolds number', Re], ['flow is', Re < 2300 ? 'smooth' : 'stirred up'], ['pressure lost', dp / 1e5, 'bar'], ['pump (6 in 10 of its power used)', (dp * q) / 0.6, 'W']], checks: [under('speed', v, most, ' m/s')], assumes: ['A straight, full pipe; add about 30 bores of length for each sharp bend.'] };
    },
  },
  propeller: {
    about: 'A propeller or fan: its thrust, tip speed, and the load it puts on what turns it',
    needs: { diameter: len('across'), speed: { what: 'its speed', unit: 'rpm' }, power: { what: 'power put into it', unit: 'W' }, forward: { what: 'speed through the air', unit: 'm/s', or: 0 }, good: { what: 'how near it comes to a perfect one', or: 0.7 } },
    work: (g) => {
      const [d, P, v, w] = [g.n('diameter') / 1000, g.n('power') * g.n('good'), g.n('forward'), (g.n('speed') * 2 * PI) / 60];
      const A = (PI / 4) * d * d;
      // Momentum theory: P = T (v + vi), T = 2 rho A vi (v + vi).
      let T = Math.cbrt(2 * 1.225 * A * P * P);
      for (let i = 0; i < 60; i++) T = (T + P / (v / 2 + Math.sqrt((v * v) / 4 + T / (2 * 1.225 * A)))) / 2;
      const tip = Math.hypot((w * d) / 2, v);
      return { gives: [['thrust', T, 'N'], ['tip speed', tip, 'm/s'], ['torque it takes', g.n('power') / w, 'N·m'], ['for a scene\'s load, "square"', `${((g.n('power') / w ** 3)).toPrecision(4)} N·m·s^2`]], checks: [under('tip speed (faster is loud and wasteful)', tip, 270, ' m/s')], assumes: ['Sea-level air, blades that suit the job. Load goes as the square of the speed.'] };
    },
  },
  engine_size: {
    about: 'A four-stroke petrol engine to give a power: how big, and what the rest should be',
    needs: { power: { what: 'power wanted at the shaft', unit: 'W' }, speed: { what: 'at this speed', unit: 'rpm' }, cylinders: { what: 'how many', or: 1 }, square: { what: 'stroke over bore', or: 1 }, bmep: { what: 'mean pressure at the shaft it can give (8 bar is ordinary)', unit: 'bar', or: 8 } },
    work: (g) => {
      const V = (g.n('power') * 120) / (g.n('bmep') * 1e5 * g.n('speed'));
      const B = Math.cbrt((4 * V) / (PI * g.n('cylinders') * g.n('square')));
      const S = B * g.n('square');
      const mm = (share: number) => B * 1000 * share;
      return {
        gives: [['swept in all', V * 1e6, 'cc'], ['bore', mm(1), 'mm'], ['stroke', S * 1000, 'mm'], ['crank throw', S * 500, 'mm'], ['connecting rod', S * 1750, 'mm'], ['gudgeon pin', mm(0.24), 'mm across'], ['crankpin', mm(0.55), 'mm across'], ['main bearing', mm(0.6), 'mm across'], ['piston height', mm(0.8), 'mm'], ['piston crown', mm(0.08), 'mm thick'], ['inlet valve', mm(0.42), 'mm across'], ['exhaust valve', mm(0.36), 'mm across'], ['valve lift', mm(0.105), 'mm']],
        checks: [under('mean piston speed', (S * g.n('speed')) / 30, 18, ' m/s')], assumes: ['Usual proportions, to start drawing from: then engine_cycle for what it gives, engine_loads for what its parts stand.'],
      };
    },
  },
  engine_cycle: {
    about: 'A four-stroke petrol engine running: power, torque, fuel, pressures, temperatures, and whether it knocks',
    needs: ENGINE,
    work: (g) => {
      const { S, swept, run, rubs } = engine(g);
      const n = g.n('cylinders');
      if (!run.fired) throw new CalcError('It does not fire: too little charge, or too little fuel in it.', 'Raise manifold, or bring mixture nearer 1.');
      const brake = (run.indicated - rubs) * n;
      return {
        gives: [
          ['swept in all', swept * n * 1e6, 'cc'], ['power at the shaft', brake, 'W'], ['torque at the shaft', brake / ((g.n('speed') * 2 * PI) / 60), 'N·m'], ['work of the gas', run.indicated * n, 'W'], ['lost to rubbing and pumps', rubs * n, 'W'], ['fuel', run.fuelKgH * n, 'kg/h'], ['air', run.airKgH * n, 'kg/h'],
          ['of the fuel\'s heat, at the shaft', (100 * brake) / (run.fuel * n), '%'], ['heat into the cylinder walls', run.walls * n, 'W'], ['heat out of the exhaust', run.exhaust * n, 'W'], ['peak pressure', run.peakP / 1e5, 'bar'], ['peak gas temperature', run.peakT - C0, '°C'], ['mean pressure of the gas', run.meanPressure / 1e5, 'bar'], ['fills', run.fills * 100, '% of its volume'], ['knock (over 1 it knocks)', run.knock],
        ],
        checks: [under('knock', run.knock, 1), { line: `gives power (${figure(brake)} W at the shaft)`, pass: brake > 0 }, under('mean piston speed', (S * g.n('speed')) / 30, 18, ' m/s')],
        assumes: [LEAN],
      };
    },
  },
  engine_loads: {
    about: "The forces in an engine's piston, pin, rod and crank from burning and from speed",
    needs: { ...ENGINE, piston: { what: 'piston with its pin and rings', unit: 'kg' }, rod_mass: { what: 'connecting rod', unit: 'kg' }, pin: { what: 'gudgeon pin across', unit: 'mm', may: true }, crankpin: { what: 'crankpin across', unit: 'mm', may: true }, crankpin_length: { what: "crankpin's bearing length", unit: 'mm', may: true } },
    work: (g) => {
      const { B, S, rod, run, area } = engine(g);
      const [r, w] = [S / 2, (g.n('speed') * 2 * PI) / 60];
      const back = (g.n('piston') + g.n('rod_mass') / 3) * r * w * w;
      const gas = (run.peakP - OUTSIDE) * area;
      const pull = back * (1 + r / rod);
      const turn = ((2 * g.n('rod_mass')) / 3) * r * w * w;
      const squeeze = Math.max(gas, pull);
      const [pin, big, bl] = [g.maybe('pin') ?? 240 * B, g.maybe('crankpin') ?? 550 * B, g.maybe('crankpin_length') ?? 280 * B];
      return {
        gives: [['burning pushes the piston with', gas, 'N'], ['the rod is squeezed by', squeeze, 'N'], ['the rod is pulled by (top, breathing out)', pull, 'N'], ['piston pushes the wall with about', 0.3 * gas * Math.tan(Math.asin(r / rod)), 'N'], ['pressure in the small end', squeeze / (pin * 0.35 * B * 1000), 'MPa'], ['pressure in the big end', (squeeze + turn) / (big * bl), 'MPa'], ['peak torque on one throw about', 0.35 * gas * r, 'N·m'], ['counterweight (kg·mm for this throw)', (2 * g.n('rod_mass') / 3 + 0.5 * (g.n('piston') + g.n('rod_mass') / 3)) * r * 1000]],
        checks: [under('small end pressure', squeeze / (pin * 0.35 * B * 1000), 90, ' MPa'), under('big end pressure', (squeeze + turn) / (big * bl), 50, ' MPa')],
        assumes: ['Test the rod both ways: squeezed (column, and a saved test) and pulled (its eyes, and fatigue).', LEAN],
      };
    },
  },
  cam: {
    about: 'A cam and its follower: whether the shape can be made, and the spring that keeps them touching',
    needs: { base: len('base circle radius'), lift: len('lift'), opens: { what: 'degrees of cam from shut to shut' }, roller: len('follower roller radius (0: a flat follower)', 0), speed: { what: "the cam's own speed (half the crank's in a four-stroke)", unit: 'rpm' }, mass: { what: 'what it moves, all told', unit: 'kg' }, preload: { what: 'spring force when shut', unit: 'N', or: 0 }, rate: { what: 'spring rate', unit: 'N/mm', or: 0 } },
    work: (g) => {
      const c = camCurve({ base: g.n('base'), lift: g.n('lift'), opens: g.n('opens'), roller: g.n('roller') });
      const deg = g.n('speed') * 6;
      let [need, worst] = [0, Infinity];
      for (const p of c.points) {
        const f = (-p.bends * deg * deg * g.n('mass')) / 1000;
        need = Math.max(need, f);
        if (f > 0) worst = Math.min(worst, (g.n('preload') + g.n('rate') * p.lift) / f);
      }
      return { gives: [['spring force it needs at most', need, 'N'], ['tightest bend of the cam', c.tightest, 'mm'], ['steepest push', c.steepest, '°'], ...(g.n('roller') ? [] : [['flat follower at least', c.reach * 2, 'mm across'] as [string, number, string]])], checks: [over('tightest bend', c.tightest, 1, ' mm'), ...(g.n('roller') ? [under('push off the line of travel', c.steepest, 30, '°')] : []), ...(g.n('preload') || g.n('rate') ? [safe('the spring keeps them touching', worst, 1.3)] : [])], assumes: ["The curve the \"cam\" shape makes: no jumps, and gentle over the nose."] };
    },
  },
};
