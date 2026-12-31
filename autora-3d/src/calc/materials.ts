/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MATTER, strengthLeft, type Matter } from '../physics/matter';
import { figure } from '../project/quantity';
import { CalcError, type Calc } from './calc';

const melts = (m: Matter) => (m.meltC !== undefined ? `melts at ${m.meltC} °C` : `does not melt: soft or charred at ${m.softenC} °C`);
const FAMILIES = ['metal', 'plastic', 'composite', 'rubber', 'ceramic', 'wood', 'liquid', 'any'];

/** Looking a material up, and choosing one. */
export const MATERIAL_CALCS: Record<string, Calc> = {
  material: {
    about: 'Everything known about one material, at a temperature: strength, melting point, heat, weight, stiffness',
    needs: { material: { what: 'its name or grade', material: true }, at: { what: 'its temperature', unit: 'C', or: 20 } },
    work: (g) => {
      const [m, t] = [g.m('material'), g.n('at')];
      const k = strengthLeft(m, t);
      return {
        gives: [
          ['name', m.name], ['id', m.id],
          [m.crush ? 'breaks when pulled at' : 'bends for good at', m.strength * k, 'MPa'],
          ...(m.crush ? [['crushes at', m.crush * k, 'MPa'] as [string, number, string]] : []),
          ...(m.ultimate ? [['parts at', m.ultimate * k, 'MPa'] as [string, number, string]] : []),
          ...(m.fatigue ? [['stands for ever, back and forth', m.fatigue * k, 'MPa'] as [string, number, string]] : []),
          ['strength left at that temperature', k * 100, '%'],
          ['stiffness', m.stiff / 1000, 'GPa'], ["Poisson's ratio", m.narrows], ['density', m.density, 'kg/m³'],
          ['heat', melts(m)], ['softens at', m.softenC, '°C'], ['works for long up to', m.hotC ?? '', m.hotC === undefined ? '' : '°C'],
          ['conducts heat', m.conducts ?? 'not known', m.conducts ? 'W/m·K' : ''], ['heat to warm it', m.heats ?? 'not known', m.heats ? 'J/kg·K' : ''],
          ['grows', m.expand, 'µm/m per °C'], ['grip', m.friction],
        ],
        checks: t > 20 && m.hotC !== undefined ? [{ line: `working for long at ${figure(t)} °C (it works up to ${m.hotC} °C)`, pass: t <= m.hotC }] : [],
        assumes: ['The usual grade and temper, rounded handbook figures.'],
      };
    },
  },
  materials: {
    about: 'The list of every material there is, with its strength and melting point',
    needs: { family: { what: 'only this kind', pick: FAMILIES, or: 'any' } },
    work: (g) => ({
      gives: MATTER.filter((m) => g.s('family') === 'any' || m.family === g.s('family')).map((m) => [m.id, `${m.name}: ${m.strength} MPa, ${m.density} kg/m³, works to ${m.hotC} °C, ${melts(m)}`]),
      assumes: ['Any of these, or a grade written the usual way ("6061-T6", "4340", "cast iron"), can be a part\'s material.'],
    }),
  },
  choose_material: {
    about: 'Which materials would do for a stress at a temperature, lightest for its strength first',
    needs: {
      stress: { what: 'the stress it must stand', unit: 'MPa' }, at: { what: 'how hot it works', unit: 'C', or: 20 }, safety: { what: 'safety factor', or: 2 },
      family: { what: 'only this kind', pick: FAMILIES, or: 'any' }, repeats: { what: 'whether the load comes back millions of times', pick: ['yes', 'no'], or: 'no' },
    },
    work: (g) => {
      const [stress, t, f, repeats] = [g.n('stress'), g.n('at'), g.n('safety'), g.s('repeats') === 'yes'];
      const stands = (m: Matter) => (repeats ? m.fatigue ?? 0 : m.strength) * strengthLeft(m, t);
      const fit = MATTER.filter((m) => (g.s('family') === 'any' || m.family === g.s('family')) && t <= (m.hotC ?? m.softenC) && stands(m) >= stress * f)
        .sort((a, b) => stands(b) / b.density - stands(a) / a.density).slice(0, 12);
      if (!fit.length) throw new CalcError(`Nothing here stands ${figure(stress)} MPa ${figure(f)} times over at ${figure(t)} °C.`, 'Make the part bigger, or keep it cooler.');
      return { gives: fit.map((m) => [m.id, `${m.name}: stands ${figure(stands(m))} MPa there (${figure(stands(m) / stress)} times), ${m.density} kg/m³`]), assumes: ['Ranked by strength for its weight; price, wear, rust and how it is made are yours to weigh.'] };
    },
  },
};
