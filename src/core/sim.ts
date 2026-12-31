/** The living part of the aquarium. Pure logic: no rendering, no DOM, so it can run tests and catch up on lost time. */
import { ANIMALS, LIGHTS, PLANTS, SOILS } from '../data/catalog.ts';

export const HOUR = 3600_000, DAY = 24 * HOUR;
export type Obj = { uid: number; cat: 'stone' | 'wood' | 'decor' | 'plant'; id: string; x: number; z: number; y: number; abs?: boolean; rot: number; tilt: number; roll: number; scale: number; seed: number; g?: number; hp?: number; cut?: number };
export type Tuft = { p: string; x: number; y: number; z: number; abs?: boolean; r: number; s: number; g: number; hp: number };
export type Animal = { uid: number; id: string; v: number; name: string; born: number; grow: number; hunger: number; hp: number; dead?: number };
export type Gear = { filter: boolean; heater: boolean; air: boolean; co2: boolean; feeder: boolean };
export type Water = { level: number; temp: number; nh3: number; no2: number; no3: number; o2: number; bac: number; algae: number; waste: number; cloud: number };
export type State = {
  v: 1; dims: { W: number; H: number; D: number }; created: number; time: number; real: number; next: number;
  water: Water; gear: Gear; filterDirt: number; light: { id: string; mode: 'auto' | 'on' | 'off'; from: number; to: number; dim: number }; backdrop: string;
  objs: Obj[]; tufts: Tuft[]; animals: Animal[]; soil: { h: string; t: string; f: string; l: string; r: string } | null; nutrient: number; lastFeedSlot: number;
  log: { t: number; k: string; a?: string }[]; gentle: boolean; caretaker: boolean; glass?: string;
};
export type SimEvent = { k: string; a?: string; uid?: number };

export function newState(W: number, H: number, D: number, now: number): State {
  return { v: 1, dims: { W, H, D }, created: now, time: now, real: now, next: 1,
    water: { level: 0, temp: 22, nh3: 0, no2: 0, no3: 3, o2: 8, bac: 0.02, algae: 0, waste: 0, cloud: 0 },
    gear: { filter: true, heater: true, air: false, co2: false, feeder: false }, filterDirt: 0, light: { id: 'basic', mode: 'auto', from: 9, to: 20, dim: 1 }, backdrop: 'deep',
    objs: [], tufts: [], animals: [], soil: null, nutrient: 0.2, lastFeedSlot: 0, log: [], gentle: true, caretaker: true };
}
export const localHour = (t: number) => { const d = new Date(t); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; };
export function lightOn(s: State, t = s.time) { const l = s.light; if (l.mode !== 'auto') return l.mode === 'on'; const h = localHour(t); return l.from <= l.to ? h >= l.from && h < l.to : h >= l.from || h < l.to; }
const animal = new Map(ANIMALS.map((a) => [a.id, a])), plant = new Map(PLANTS.map((p) => [p.id, p])), lamp = new Map(LIGHTS.map((l) => [l.id, l]));
export const litres = (s: State) => s.dims.W * s.dims.H * s.dims.D * 0.92;
export const bioload = (s: State) => s.animals.reduce((n, a) => n + (a.dead ? 0 : (animal.get(a.id)?.load ?? 1) * a.grow), 0);
/** 1 = comfortably stocked, above 1.4 = crowded */
export const stocking = (s: State) => bioload(s) / (litres(s) / 5.5);
export const plantMass = (s: State) => s.objs.reduce((n, o) => n + (o.cat === 'plant' ? (o.g ?? 0) * (o.hp ?? 1) * o.scale * o.scale : 0), 0) + s.tufts.reduce((n, t) => n + t.g * t.hp * 0.07, 0);
const mv = (v: number, to: number, k: number) => v + (to - v) * (1 - Math.exp(-k)), c01 = (v: number) => Math.min(1, Math.max(0, v));

/** Things about this fish that make it unhappy right now. */
export function troubles(s: State, a: Animal): string[] {
  const d = animal.get(a.id)!, w = s.water, out: string[] = [];
  if (w.level < 0.45) out.push('lowwater'); if (a.hunger > 0.75) out.push('hungry'); if (w.nh3 > 0.35) out.push('nh3'); if (w.no2 > 0.6) out.push('no2'); if (w.no3 > 55) out.push('no3'); if (w.o2 < 4.6) out.push('o2');
  if (w.temp < d.temp[0] - 1) out.push('cold'); if (w.temp > d.temp[1] + 1) out.push('hot');
  if (d.min > 1 && s.animals.filter((b) => b.id === a.id && !b.dead).length < d.min) out.push('lonely');
  if (a.id === 'betta' && s.animals.filter((b) => b.id === 'betta' && !b.dead).length > 1) out.push('rival');
  if (d.longfin && s.animals.some((b) => !b.dead && animal.get(b.id)?.nippy)) out.push('nipped');
  if (stocking(s) > 1.5) out.push('crowded'); return out;
}
const HARM: Record<string, number> = { lowwater: 1.2, hungry: 0, nh3: 0.45, no2: 0.28, no3: 0.05, o2: 0.5, cold: 0.12, hot: 0.18, lonely: 0.012, rival: 0.12, nipped: 0.05, crowded: 0.04 };

/** Advances the tank by dt ms (keep it under about 2 hours). */
export function step(s: State, dt: number, rnd: () => number, opt: { away?: boolean; care?: boolean; noDeath?: boolean } = {}): SimEvent[] {
  const ev: SimEvent[] = [], h = dt / HOUR, d = dt / DAY, w = s.water, L = litres(s) * Math.max(0.1, w.level); s.time += dt;
  const lit = lightOn(s) ? s.light.dim : 0, def = lamp.get(s.light.id)!, par = def.par * lit, wet = w.level > 0.2, pm = plantMass(s), dense = pm / (litres(s) / 20);
  // Temperature
  const room = 21.5 + 1.2 * Math.sin(((localHour(s.time) - 9) / 24) * Math.PI * 2); w.temp = mv(w.temp, s.gear.heater ? 25 : room + lit * 0.8, h * 0.28);
  if (!wet) { if (s.objs.some((o) => o.cat === 'plant') || s.tufts.length) { for (const o of s.objs) if (o.cat === 'plant') o.hp = Math.max(0.3, (o.hp ?? 1) - d * 0.03); } for (const a of s.animals) if (!a.dead) a.hp -= h * 0.3; }
  else {
    // Nitrogen cycle
    const load = bioload(s), dead = s.animals.filter((a) => a.dead).length; w.waste += (load * 0.05 + dead * 0.6 + s.objs.reduce((n, o) => n + (o.cat === 'plant' ? (1 - (o.hp ?? 1)) * 0.04 : 0), 0)) * d; const rot = w.waste * (1 - Math.exp(-d * 0.35)); w.waste -= rot;
    w.nh3 += ((load * 1.1 * d + rot * 3.2) / L) * 4.2; const uptake = Math.min(w.nh3, dense * (0.15 + lit * 0.5) * d * 0.5); w.nh3 -= uptake;
    const flt = s.gear.filter ? 1 - 0.7 * s.filterDirt : 0.18, eat = 1 - Math.exp(-w.bac * flt * 26 * d), a1 = w.nh3 * eat; w.nh3 -= a1; w.no2 += a1; const b1 = w.no2 * (1 - Math.exp(-w.bac * w.bac * flt * 24 * d)); w.no2 -= b1; w.no3 += b1 * 2.6;
    const food = c01((w.nh3 + w.no2 + a1 / Math.max(d, 1e-6) * 0.2) / 0.25); w.bac = c01(w.bac + (w.bac * (1 - w.bac) * (0.05 + food) * 0.3 - w.bac * (s.gear.filter ? 0.002 : 0.04)) * d); w.bac = Math.max(0.02, w.bac);
    w.no3 = Math.max(0, w.no3 - dense * (0.5 + lit * 3) * d * 0.8); s.filterDirt = c01(s.filterDirt + (0.006 + load * 0.0006 + w.waste * 0.004) * d * (s.gear.filter ? 1 : 0));
    // Oxygen, clarity, algae, evaporation
    const o2t = 8.1 - (w.temp - 25) * 0.15 - (load / L) * 9 - w.waste * 0.05 + (s.gear.air ? 1 : 0) + (s.gear.filter ? 0.5 : -0.9) + Math.min(1.6, dense * 0.7) * (lit ? 1 : -0.6) - (s.gear.co2 && !lit ? 0.5 : 0); w.o2 = Math.max(0.5, mv(w.o2, o2t, h * 0.6));
    w.cloud = c01(mv(w.cloud, c01((w.bac < 0.35 && load > 3 ? 0.35 : 0) + w.waste * 0.03 - (s.gear.filter ? 0.1 : 0)), d * 0.9));
    const grazers = s.animals.reduce((n, a) => n + (a.dead ? 0 : a.id === 'nerite' ? 1 : a.id === 'amano' ? 0.8 : a.id === 'shrimp' ? 0.25 : 0), 0);
    w.algae = c01(w.algae + (par * (0.35 + c01(w.no3 / 30)) * 0.085 * (1 - 0.65 * c01(dense)) - grazers * 0.006 * (w.algae > 0.05 ? 1 : 0)) * d); w.level = Math.max(0.3, w.level - d * 0.0035);
    s.nutrient = Math.max(0.05, s.nutrient - d * 0.002);
    // Plants
    const co2 = s.gear.co2 ? 1 : 0.32, fert = c01(0.35 + s.nutrient * 0.5 + w.no3 / 40), day = lit > 0 ? 1 : 0;
    const need = (id: string) => { const p = plant.get(id)!; return { p, q: c01((def.par * s.light.dim) / Math.max(0.05, p.light)) * c01(0.4 + co2 / Math.max(0.35, p.co2 + 0.35)) * fert }; };
    for (const o of s.objs) if (o.cat === 'plant' && plant.has(o.id)) { const { p, q } = need(o.id); o.g = Math.min(1, (o.g ?? 0.3) + (d / p.days) * 2.1 * q * day * (o.hp ?? 1)); const target = s.light.mode === 'off' ? 0.25 : c01(0.3 + q * 1.15); o.hp = Math.max(0.12, mv(o.hp ?? 1, target, d * 0.05)); }
    const fresh: Tuft[] = []; for (const t of s.tufts) { const { p, q } = need(t.p); t.g = Math.min(1, t.g + (d / p.days) * 2.1 * q * day * t.hp); t.hp = Math.max(0.12, mv(t.hp, s.light.mode === 'off' ? 0.25 : c01(0.3 + q * 1.15), d * 0.05));
      if (!t.abs && t.g > 0.8 && s.tufts.length + fresh.length < 900 && rnd() < d * 0.09 * q * day * 2) { const a = rnd() * 6.283, R = p.radius * 1.05, x = t.x + Math.cos(a) * R, z = t.z + Math.sin(a) * R; if (Math.abs(x) < s.dims.W / 2 - 0.12 && Math.abs(z) < s.dims.D / 2 - 0.12 && ![...s.tufts, ...fresh].some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < R * R * 0.62)) fresh.push({ p: t.p, x, z, y: 0, r: rnd() * 6.283, s: 0.85 + rnd() * 0.3, g: 0.15, hp: 1 }); } }
    if (fresh.length) { s.tufts.push(...fresh); ev.push({ k: 'spread' }); }
    // Animals
    const slot = Math.floor((s.time - new Date(s.time).getTimezoneOffset() * 60000) / (12 * HOUR)), auto = (s.gear.feeder || opt.care) && slot !== s.lastFeedSlot; if (auto) { s.lastFeedSlot = slot; }
    for (const a of s.animals) { if (a.dead) continue; const f = animal.get(a.id)!; a.hunger = Math.min(1, a.hunger + d * (f.body === 'fish' ? 0.42 : f.body === 'shrimp' ? 0.15 - Math.min(0.12, w.algae) : 0.07)); if (auto) { a.hunger = Math.max(0, a.hunger - 0.45); } if (f.body !== 'fish' && (w.algae > 0.08 || dense > 0.2)) a.hunger = Math.min(a.hunger, 0.4);
      const old = a.grow; a.grow = Math.min(1, a.grow + (d / 140) * (1 - a.hunger) * a.hp); if (old < 0.98 && a.grow >= 0.98) ev.push({ k: 'grown', a: a.id, uid: a.uid });
      let harm = 0; for (const t of troubles(s, a)) harm += HARM[t]; if (w.nh3 > 1) harm += (w.nh3 - 1) * 0.25; if (a.hunger >= 0.98) harm += 0.13; const age = (s.time - a.born) / DAY; if (age > f.life) harm += 0.06;
      a.hp += harm > 0 ? -harm * d : d * 0.22 * (1 - a.hunger * 0.8); a.hp = Math.min(1, a.hp); const floor = opt.noDeath ? 0.2 : 0; if (a.hp < floor) a.hp = floor;
      if (a.hp <= 0) { a.dead = s.time; ev.push({ k: 'died', a: a.id, uid: a.uid }); } }
    if (auto) w.waste += load * 0.01;
    for (const id of ['guppy', 'shrimp']) { const g = s.animals.filter((a) => a.id === id && !a.dead && a.grow > 0.8 && a.hp > 0.7 && a.hunger < 0.6); if (g.length >= 3 && s.animals.length < 60 && stocking(s) < 1.1 && rnd() < d * 0.05) { const n = 2 + Math.floor(rnd() * 3); for (let i = 0; i < n; i++) s.animals.push({ uid: s.next++, id, v: g[i % g.length].v, name: '', born: s.time, grow: 0.25, hunger: 0.2, hp: 1 }); ev.push({ k: 'born', a: id }); } }
    // Somebody looks after the tank while time flies
    if (opt.care) { if (w.no3 > 35 || w.nh3 > 0.4 || w.no2 > 0.5) waterChange(s, 0.35); if (w.level < 0.92) w.level = 1; if (w.algae > 0.4) w.algae = 0.12; if (s.filterDirt > 0.6) s.filterDirt = 0.05; const n = s.animals.length; s.animals = s.animals.filter((a) => !a.dead); if (n !== s.animals.length) ev.push({ k: 'removed' }); }
  }
  for (const e of ev) if (e.k !== 'spread') s.log.unshift({ t: s.time, k: e.k, a: e.a }); s.log.length = Math.min(s.log.length, 60); return ev;
}
export function waterChange(s: State, part: number) { const w = s.water, k = 1 - part; w.nh3 *= k; w.no2 *= k; w.no3 = w.no3 * k + 2 * part; w.waste *= 1 - part * 0.5; w.cloud *= k; w.temp = w.temp * (1 - part * 0.25) + 22 * part * 0.25; w.level = 1; }
/** Runs a long stretch of time in small steps. */
export function advance(s: State, ms: number, rnd: () => number, opt: Parameters<typeof step>[3] = {}) { const ev: SimEvent[] = []; const n = Math.max(1, Math.ceil(ms / (HOUR * (ms > 20 * DAY ? 2 : 1)))); for (let i = 0; i < n; i++) ev.push(...step(s, ms / n, rnd, opt)); return ev; }
/** Time that passed while the game was closed. */
export function catchUp(s: State, now: number, rnd: () => number) { const ms = Math.max(0, Math.min(now - s.real, 400 * DAY)); s.real = now; return ms > 1000 ? { ms, ev: advance(s, ms, rnd, { away: true, noDeath: s.gentle }) } : { ms: 0, ev: [] as SimEvent[] }; }
export const eat = (a: Animal, amount: number) => { a.hunger = Math.max(0, a.hunger - amount); };
export const soilNutrient = (id: string) => SOILS.find((x) => x.id === id)?.nutrient ?? 0.2;
/** The single most useful thing to tell the keeper. */
export function advice(s: State, hasSoil: boolean): string {
  const w = s.water, live = s.animals.filter((a) => !a.dead); if (!hasSoil) return 'soil'; if (w.level < 0.2) return s.objs.length + s.tufts.length < 2 ? 'scape' : 'fill'; if (s.animals.some((a) => a.dead)) return 'dead';
  if (live.some((a) => a.hunger > 0.75)) return 'hungry'; if (w.nh3 > 0.35 || w.no2 > 0.6) return 'toxic'; if (w.o2 < 4.8) return 'o2'; if (w.no3 > 45) return 'no3'; if (w.level < 0.9) return 'topup'; if (live.some((a) => troubles(s, a).includes('nipped'))) return 'nipped'; if (live.some((a) => troubles(s, a).includes('rival'))) return 'rival'; if (w.algae > 0.42) return 'algae'; if (s.filterDirt > 0.65) return 'filter'; if (stocking(s) > 1.5) return 'crowded'; if (live.some((a) => troubles(s, a).includes('lonely'))) return 'lonely'; if (w.waste > 6) return 'mulm';
  if (!s.objs.some((o) => o.cat === 'plant') && !s.tufts.length) return 'plants'; if (!live.length) return w.bac < 0.3 ? 'cycle' : 'fish'; return lightOn(s) ? 'happy' : 'night';
}
