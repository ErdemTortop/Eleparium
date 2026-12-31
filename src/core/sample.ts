import type { World } from '../gfx/world';
import { newState, type Obj, type State } from './sim';
import { rng } from '../gfx/common';
import { SOILS } from '../data/catalog';

const sid = (id: string) => SOILS.findIndex((s) => s.id === id);
/** A finished, planted tank to look at, learn from or start with. */
export function sampleTank(w: World, now: number, kind: 'garden' | 'torii' = 'torii'): State {
  const s = newState(9, 4.6, 4.2, now), r = rng(11); w.rebuild(s); const soil = w.soil; soil.fill(sid('aqua'), 0.42, 1.15, 3); soil.update(); for (let i = 0; i < 40; i++) soil.brush(-3 + r() * 1.2, -1 + r() * 0.8, 0.8, 0.02, 0); for (let i = 0; i < 40; i++) soil.brush(2.6 + r() * 1.2, -1 + r() * 0.8, 0.9, 0.022, 0);
  if (kind === 'garden') { const p = sid('sand'); for (let i = 0; i < 60; i++) { const t = i / 60; soil.brush(-0.6 + Math.sin(t * 3) * 0.9, 2 - t * 3.4, 0.55 - t * 0.25, 0.012, p); } }
  for (let i = 0; i < 12; i++) soil.update();
  const add = (cat: Obj['cat'], id: string, x: number, z: number, o: Partial<Obj> = {}) => s.objs.push({ uid: s.next++, cat, id, x, z, y: 0, rot: r() * 6, tilt: 0, roll: 0, scale: 1, seed: (r() * 1e6) | 0, ...(cat === 'plant' ? { g: 0.85 + r() * 0.15, hp: 1 } : {}), ...o });
  const tuft = (p: string, n: number, f: (x: number, z: number) => boolean) => { let k = 0; for (let i = 0; i < n * 30 && k < n; i++) { const x = (r() - 0.5) * 8.5, z = (r() - 0.5) * 3.72; if (!f(x, z) || s.tufts.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 0.036)) continue; s.tufts.push({ p, x, z, y: 0, r: r() * 6.28, s: 0.85 + r() * 0.35, g: 0.7 + r() * 0.3, hp: 1 }); k++; } };
  if (kind === 'torii') {
    add('decor', 'torii', 0.25, -0.35, { rot: 0.06 }); for (const [x, z] of [[-3.1, -1], [-2.5, -0.6], [-2.0, -1.3]]) add('plant', 'hygro', x, z); for (const [x, z] of [[2.5, -0.9], [3.1, -0.4], [3.5, -1.2], [2.9, -1.5]]) add('plant', 'ludwigia', x, z, { scale: 1.02 }); add('plant', 'rotala', -3.9, -1.5); add('plant', 'crypt', -1.6, 0.1, { scale: 0.7 }); add('plant', 'crypt', 1.75, 0.2, { scale: 0.75 }); add('stone', 'seiryu', -3.3, 0.55, { scale: 0.6, rot: 1 }); add('stone', 'seiryu', 3.5, 0.75, { scale: 0.5, rot: 2.4 });
    tuft('monte', 460, () => true);
    for (let i = 0; i < 6; i++) pet(s, 'tiger', now); for (let i = 0; i < 4; i++) pet(s, 'loach', now, 0.45); for (let i = 0; i < 5; i++) pet(s, 'cherry', now); for (let i = 0; i < 4; i++) pet(s, 'amano', now); s.light.id = 'basic'; s.backdrop = 'dusk';
  } else {
    add('wood', 'spider', -1.9, -0.5, { rot: 0.5, scale: 1.05 }); add('wood', 'manzanita', 2.1, -0.8, { rot: 2.4, scale: 0.85 }); add('stone', 'dragon', -3.2, 0.5, { scale: 0.75 }); add('stone', 'dragon', -2.2, 1.0, { scale: 0.45 }); add('stone', 'dragon', 2.5, 0.35, { scale: 0.7, rot: 2 }); add('stone', 'dragon', 3.5, 0.9, { scale: 0.45, rot: 4 }); add('decor', 'elephant', 1.3, 0.75, { rot: -0.5, scale: 0.8 });
    for (const [x, z] of [[-3.9, -1.5], [-3.3, -1.7], [3.7, -1.6]]) add('plant', 'vallis', x, z); for (const [x, z] of [[-2.4, -1.6], [-1.7, -1.7]]) add('plant', 'rotala', x, z); for (const [x, z] of [[2.7, -1.6], [2.0, -1.7]]) add('plant', 'ludwigia', x, z, { g: 0.7 }); add('plant', 'limno', 0.9, -1.75, { g: 0.6 }); add('plant', 'reineckii', -1.0, -0.8, { scale: 0.8 }); add('plant', 'lotus', 3.1, -0.4, { scale: 0.75 }); add('plant', 'crypt', -3.7, 0.9, { scale: 0.7 }); add('plant', 'anubias', -2.6, 0.3); add('plant', 'anubias', 1.9, 0.1, { scale: 0.9 }); add('plant', 'fern', -1.5, -0.2, { scale: 0.6 }); add('plant', 'frogbit', -3.4, 0.2);
    const path = (x: number, z: number) => Math.abs(x - (-0.6 + Math.sin(((2 - z) / 3.4) * 3) * 0.9)) > 0.75 - (2 - z) * 0.08; tuft('monte', 260, (x, z) => path(x, z) && z > -1.2); tuft('hairgrass', 120, (x, z) => path(x, z) && z < 0.2);
    for (let i = 0; i < 14; i++) pet(s, 'neon', now); for (let i = 0; i < 2; i++) pet(s, 'angel', now); for (let i = 0; i < 5; i++) pet(s, 'cory', now); for (let i = 0; i < 6; i++) pet(s, 'shrimp', now); pet(s, 'gourami', now); pet(s, 'nerite', now); s.light.id = 'daylight'; s.backdrop = 'deep'; s.gear.co2 = true;
  }
  Object.assign(s.water, { level: 1, temp: 25, bac: 0.95, no3: 8 }); s.nutrient = 0.9; s.soil = soil.serialize(); return s;
}
export function pet(s: State, id: string, now: number, grow = 0.85, v = (Math.random() * 100) | 0) { s.animals.push({ uid: s.next++, id, v, name: '', born: now - 60 * 86400e3, grow, hunger: 0.3, hp: 1 }); }
