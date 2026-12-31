import * as THREE from 'three';
import { PLANTS, type LeafShape, type PlantDef } from '../data/catalog';
import { canvasTex, clamp, lerp, normalFrom, patch, rng, smooth } from './common';

const V = THREE.Vector3;
const SHAPE: Record<LeafShape, (t: number) => number> = {
  lance: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.95) * (1 - 0.15 * t),
  oval: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.92)), 0.62),
  round: (t) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)),
  needle: (t) => Math.max(0.05, 1 - t * t * t) * (0.75 + 0.25 * (1 - t)),
  ribbon: (t) => (t < 0.05 ? 0.7 + t * 6 : 1) * (t > 0.9 ? Math.sqrt(Math.max(0, (1 - t) / 0.1)) : 1),
  heart: (t) => (t < 0.12 ? Math.sqrt(t / 0.12) * 0.86 : 0.86 + 0.14 * Math.sin(((t - 0.12) / 0.3) * Math.PI * 0.5)) * Math.pow(Math.max(0, 1 - t), 0.5) * 1.12,
  fern: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.7) * (1 + 0.12 * Math.sin(t * 34)),
};

class Builder {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; s: number[] = []; i: number[] = [];
  vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color, k: number, sway: number) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(c.r * k, c.g * k, c.b * k); this.s.push(sway); return this.s.length - 1; }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1)); g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}
/** Keeps leaves inside the glass while a plant is being built. */
let wall: ((p: THREE.Vector3) => void) | null = null;
const tmpC = new THREE.Color(), GAIN = 1.65;
type LeafOpt = { L: number; W: number; shape: LeafShape; bend: number; seg: number; a: THREE.Color; b: THREE.Color; k: number; s0: number; s1: number; wavy?: number; fold?: number; petiole?: number; roof?: number; ph?: number; twist?: number; lobe?: number; across?: number; rim?: THREE.Color };
const cross = new V(), e1 = new V(), e2 = new V();
/** A living blade: cupped along the midrib, rippled at the rim, twisted and bent, with normals taken from the real surface. */
function leaf(b: Builder, base: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, o: LeafOpt) {
  const d = dir.clone().normalize(), s = side.clone().addScaledVector(d, -side.dot(d)).normalize().negate(), p = base.clone(), n = new V(), f = SHAPE[o.shape], fold = o.fold ?? 0.28, thin = o.shape === 'needle', K = o.across ?? (thin ? 1 : 4), ph = o.ph ?? 0, wav = o.wavy ?? 0, row = K + 1, np = o.petiole ? Math.max(3, Math.round(o.seg * 0.22)) : 0, at01 = (j: number) => (np ? (j <= np ? (o.petiole! * j) / np : o.petiole! + ((1 - o.petiole!) * (j - np)) / (o.seg - np)) : j / o.seg), P: THREE.Vector3[] = [], T: number[] = [];
  for (let j = 0; j <= o.seg; j++) {
    const t = at01(j), dt = at01(j + 1) - t, tl = o.petiole ? clamp((t - o.petiole) / (1 - o.petiole)) : t; n.crossVectors(s, d).normalize();
    const w = o.petiole && t < o.petiole ? 0.016 + 0.012 * (1 - t / o.petiole) : Math.max(0.0012, f(tl) * o.W * 0.5), env = Math.sin(Math.PI * Math.min(1, tl * 1.05)), back = (o.lobe ?? 0) * o.W * Math.pow(1 - tl, 5) * (tl > 0 ? 1 : 0);
    for (let q = 0; q <= K; q++) { const c = (q / K) * 2 - 1, ac = Math.abs(c);
      const rip = thin ? 0 : env * ac * ac * (wav * o.W * 0.17 * (Math.sin(tl * 15 + ph + (c > 0 ? 1.9 : 0)) + 0.45 * Math.sin(tl * 25 + ph * 2 + c)) + o.W * 0.04 * Math.sin(tl * 7 + ph * 1.7 + (c > 0 ? 2.4 : 0)));
      P.push(p.clone().addScaledVector(s, c * w).addScaledVector(n, w * fold * Math.pow(ac, 1.5) + rip).addScaledVector(d, -back * Math.pow(ac, 1.6))); }
    T.push(tl); d.applyAxisAngle(s, -o.bend * dt * (o.petiole ? (t < o.petiole ? 0.25 : 1.9) : 0.5 + t)); if (o.twist) s.applyAxisAngle(d, o.twist * dt); p.addScaledVector(d, o.L * dt); wall?.(p);
    if (o.roof !== undefined && p.y > o.roof) { p.y = o.roof - Math.random() * 0.002; d.y *= 0.05; d.normalize(); }
  }
  const at = (j: number, q: number) => P[Math.min(o.seg, Math.max(0, j)) * row + Math.min(K, Math.max(0, q))], first = b.s.length;
  for (let j = 0; j <= o.seg; j++) for (let q = 0; q <= K; q++) { const c = Math.abs((q / K) * 2 - 1), tl = T[j]; e1.copy(at(j + 1, q)).sub(at(j - 1, q)); e2.copy(at(j, q + 1)).sub(at(j, q - 1)); cross.crossVectors(e2, e1); if (cross.lengthSq() < 1e-16) cross.set(0, 1, 0); cross.normalize();
    tmpC.copy(o.a).lerp(o.b, tl); if (o.rim) tmpC.lerp(o.rim, c * c * 0.45 * smooth(0.05, 0.5, tl)); b.vert(at(j, q), cross, q / K, tl, tmpC, o.k * (0.93 + 0.07 * c), lerp(o.s0, o.s1, at01(j))); }
  for (let j = 0; j < o.seg; j++) for (let q = 0; q < K; q++) { const i = first + j * row + q, k = i + row; b.i.push(i, i + 1, k, i + 1, k + 1, k); }
}
/** Finely divided leaf: a midrib with paired threads, as on Limnophila. */
function feather(b: Builder, base: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, o: LeafOpt, pairs: number) {
  leaf(b, base, dir, side, o); if (pairs < 1) return; const d = dir.clone().normalize(), s = side.clone().addScaledVector(d, -side.dot(d)).normalize(), ax = s.clone(), p = base.clone(), step = o.L / (pairs + 1.3);
  for (let i = 1; i <= pairs; i++) { d.applyAxisAngle(ax, (o.bend / (pairs + 1)) * 0.9); p.addScaledVector(d, step); const l = o.L * 0.42 * (1 - 0.45 * (i / pairs)); for (const q of [-1, 1]) leaf(b, p, d.clone().multiplyScalar(1).addScaledVector(s, q * 0.85), new V().crossVectors(d, s).multiplyScalar(q), { ...o, L: l, W: o.W * 0.8, seg: 1, s0: lerp(o.s0, o.s1, i / pairs), s1: o.s1 }); }
}
function tube(b: Builder, pts: THREE.Vector3[], r0: number, r1: number, a: THREE.Color, c: THREE.Color, k: number, sway: (p: THREE.Vector3) => number) {
  const S = 8; let prev = -1; const d = new V(), u = new V(), w = new V();
  pts.forEach((p, i) => { d.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize(); u.set(1, 0, 0).addScaledVector(d, -d.x).normalize(); w.crossVectors(d, u); const t = i / (pts.length - 1), r = lerp(r0, r1, t) * (i % 2 ? 0.9 : 1.12); tmpC.copy(a).lerp(c, t); let first = -1;
    for (let q = 0; q < S; q++) { const an = (q / S) * Math.PI * 2, nn = u.clone().multiplyScalar(Math.cos(an)).addScaledVector(w, Math.sin(an)); const id = b.vert(p.clone().addScaledVector(nn, r), nn, 0.1 + 0.3 * Math.abs(1 - (2 * q) / S), (i * 0.13) % 1, tmpC, k * 0.8, sway(p)); if (first < 0) first = id; }
    if (prev >= 0) for (let q = 0; q < S; q++) { const q1 = (q + 1) % S; b.i.push(prev + q, first + q, prev + q1, prev + q1, first + q, first + q1); } prev = first; });
}
const swayAt = (y: number) => Math.pow(Math.max(0, y) / 2.6, 1.35) * 1.6;
const brown = new THREE.Color('#6b5526');

/** Builds one plant. g: growth 0..1, hp: health 0..1, roof: distance to the water surface. */
export function buildPlant(def: PlantDef, seed: number, g: number, hp: number, roof: number, detail = 1, bounds: ((p: THREE.Vector3) => void) | null = null) {
  wall = bounds; try { return build(def, seed, g, hp, roof, detail); } finally { wall = null; }
}
function build(def: PlantDef, seed: number, g: number, hp: number, roof: number, detail: number) {
  const r = rng(seed), b = new Builder(), up = new V(0, 1, 0), sick = (1 - hp) * 0.75;
  const top = new THREE.Color(def.top).lerp(brown, sick), bot = new THREE.Color(def.bot).lerp(brown, sick), stemC = new THREE.Color(def.stem ?? def.bot).lerp(brown, sick);
  const veinC = new THREE.Color(def.vein).lerp(brown, sick); roof = Math.max(0.3, roof - 0.05); const seg = (n: number) => Math.max(2, Math.round(n * detail));
  if (def.kind === 'stem') {
    const node = def.node!, per = def.per!;
    for (let q = 0; q < def.count; q++) {
      const an = q * 2.4 + r(), rad = def.radius * Math.sqrt((q + 0.4) / def.count), base = new V(Math.cos(an) * rad, -0.06, Math.sin(an) * rad), born = (q / def.count) * 0.45, gg = clamp((g - born * 0.6) / (1 - born * 0.6)), tall = def.h * (0.72 + r() * 0.36) * (0.12 + 0.88 * gg);
      const lean = new V(Math.cos(an) * 0.17 + (r() - 0.5) * 0.24, 1, Math.sin(an) * 0.17 + (r() - 0.5) * 0.24), ph = r() * 6, rot0 = r() * 6; const n = Math.max(3, Math.round(tall / node)); if (g < born * 0.5) continue;
      const pts: THREE.Vector3[] = [], p = base.clone(), d = new V();
      for (let i = 0; i <= n; i++) { pts.push(p.clone()); d.copy(lean).normalize(); d.x += Math.sin(i * 0.33 + ph) * 0.07; d.z += Math.cos(i * 0.29 + ph) * 0.07; if (p.y > roof - 0.15) { d.y = p.y < roof ? 0.12 : -0.05; d.x += Math.cos(ph) * 0.8; d.z += Math.sin(ph) * 0.4; } p.addScaledVector(d.normalize(), tall / n); wall?.(p); }
      tube(b, pts, 0.026, 0.014, stemC, stemC.clone().lerp(top, 0.4), GAIN * 0.8, (v) => swayAt(v.y));
      for (let i = 1; i <= n; i++) {
        const t = i / n, fromTop = n - i, y = pts[i], dd = pts[i].clone().sub(pts[i - 1]).normalize(), young = smooth(0, 4.5, fromTop + 0.6), size = (0.38 + 0.62 * young) * (0.72 + 0.28 * smooth(0, 0.35, t)) * (0.85 + r() * 0.3), red = smooth(0.25, 0.95, t);
        if (t < 0.25 && r() > hp + 0.15) continue;
        const warm = r() * 0.4, rim = bot.clone().lerp(top, clamp(red * 1.25)), colB = bot.clone().lerp(top, clamp(red * 0.9 + (r() - 0.5) * 0.35)).lerp(veinC, warm * 0.55), colT = bot.clone().lerp(top, clamp(red * 1.15 + (r() - 0.5) * 0.3)).lerp(veinC, warm * 0.2), k = GAIN * (0.72 + 0.4 * t + r() * 0.14);
        for (let l = 0; l < per; l++) { const a = rot0 + i * (per === 2 ? Math.PI / 2 : 0.7) + (l / per) * Math.PI * 2 + (r() - 0.5) * 0.7, out = new V(Math.cos(a), 0, Math.sin(a)), open = lerp(1.35, 0.62, young) + (r() - 0.5) * 0.7, dir = out.clone().addScaledVector(dd, open), side = new V().crossVectors(up, out); const s0 = swayAt(y.y);
          (def.shape === 'needle' ? feather : leaf)(b, y, dir, side, { L: def.L * size, W: def.Wd * size, shape: def.shape, bend: def.bend * (0.6 + young) * (0.7 + r() * 0.6), seg: seg(def.shape === 'needle' ? 3 : def.L > 0.35 ? 11 : 6), across: detail < 0.7 ? 2 : def.L > 0.35 ? 4 : 2, a: colB, b: colT, rim, twist: (r() - 0.5) * 0.9, k, s0, s1: s0 + def.L * size * 0.28, wavy: def.wavy ?? 0.25, roof, ph: r() * 6 }, detail < 0.7 ? 1 : 3); }
      }
      if (def.shape !== 'needle') for (let l = 0; l < 8; l++) { const lv = l >> 1, a = (l & 1) * Math.PI + lv * 1.57 + rot0 + r() * 0.3, o1 = 0.95 - lv * 0.22, out = new V(Math.cos(a) * o1, 1, Math.sin(a) * o1), y = pts[n], s0 = swayAt(y.y), z = 0.46 - lv * 0.1; leaf(b, y, out, new V(-Math.sin(a), 0, Math.cos(a)), { L: def.L * z, W: def.Wd * z, shape: def.shape, bend: 0.75 - lv * 0.3, seg: 5, across: 2, a: bot.clone().lerp(top, 0.8), b: top, k: GAIN * (1.02 + lv * 0.05), s0, s1: s0 + 0.08, roof, ph: r() * 6 }); }
    }
  } else if (def.kind === 'rosette') {
    const n = Math.max(4, Math.round(def.count * (0.25 + 0.75 * g))), pet = def.shape === 'heart' ? 0.52 : def.id === 'sword' ? 0.3 : def.id === 'crypt' ? 0.34 : 0;
    if (def.attach) { const pts = [-1, -0.5, 0, 0.5, 1].map((x) => new V(x * def.radius, 0.03 + Math.sin(x * 3) * 0.02, x * 0.1)); tube(b, pts, 0.045, 0.035, stemC, stemC, GAIN * 0.5, () => 0); }
    for (let i = 0; i < n; i++) {
      const u = i / n, a = i * 2.39996 + r() * 0.5, cen = def.radius * Math.sqrt(r()), spread = def.shape === 'ribbon' ? 0.1 + r() * 0.12 : lerp(0.08, def.attach ? 0.8 : 0.55, 1 - u) + r() * 0.22, size = (0.35 + 0.65 * g) * (0.55 + 0.45 * smooth(1, 0.6, u)) * (0.78 + r() * 0.36);
      const base = def.attach ? new V((r() - 0.5) * 2 * def.radius, 0.04, (r() - 0.5) * 0.15) : new V(Math.cos(a) * cen, -0.04, Math.sin(a) * cen), out = new V(Math.cos(a), 0, Math.sin(a)), dir = out.clone().multiplyScalar(spread).add(up), side = new V(-Math.sin(a), 0, Math.cos(a)).negate();
      const young = smooth(0.6, 1, u), cB = bot.clone().lerp(top, 0.25 + 0.5 * young + r() * 0.2), cT = bot.clone().lerp(top, 0.55 + 0.4 * young + (r() - 0.5) * 0.3), Lf = def.L * size;
      leaf(b, base, dir, side, { L: Lf, W: def.Wd * (0.6 + 0.4 * size), shape: def.shape, bend: def.bend * (0.7 + r() * 0.7) * (def.shape === 'ribbon' ? 0.5 : 1)  + (def.shape === 'heart' ? 0.45 : 0), seg: seg(def.shape === 'ribbon' ? 30 : def.shape === 'fern' ? 26 : 30), across: detail < 0.7 ? 2 : def.shape === 'ribbon' ? 2 : 6, twist: def.shape === 'ribbon' ? (r() - 0.5) * 3.2 : (r() - 0.5) * 0.8, lobe: def.id === 'lotus' ? 0.42 : def.id === 'anubias' ? 0.16 : 0, rim: top, a: cB, b: cT, k: GAIN * (0.72 + r() * 0.4), s0: 0, s1: Lf * (def.shape === 'ribbon' ? 0.42 : def.attach ? 0.14 : 0.3), wavy: def.wavy ?? 0.3, petiole: pet, roof, ph: r() * 6, fold: def.shape === 'ribbon' ? 0.15 : 0.3 });
    }
  } else if (def.kind === 'ball') {
    const R = 0.3 * (0.75 + 0.25 * g); const n = Math.round(def.count * (0.5 + 0.5 * detail));
    for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996, d = new V(Math.cos(a) * q, y, Math.sin(a) * q), base = d.clone().multiplyScalar(R * 0.8).add(new V(0, R * 0.9, 0)), side = new V(r() - 0.5, r() - 0.5, r() - 0.5); d.x += (r() - 0.5) * 0.7; d.y += (r() - 0.5) * 0.7; d.z += (r() - 0.5) * 0.7; leaf(b, base, d, side, { L: def.L * (0.7 + r() * 0.6), W: def.Wd * 1.6, shape: 'needle', bend: 0.6, seg: 2, a: bot, b: top, k: GAIN * (0.7 + 0.5 * r()), s0: 0.004, s1: 0.02 }); }
  } else if (def.kind === 'float') {
    const n = Math.max(2, Math.round(def.count * (0.3 + 0.7 * g)));
    for (let i = 0; i < n; i++) { const a = i * 2.39996, rad = 0.12 + def.radius * Math.sqrt(i / n), c = new V(Math.cos(a) * rad, 0.03 + r() * 0.02, Math.sin(a) * rad), out = new V(Math.cos(a + r() - 0.5), 0.06, Math.sin(a + r() - 0.5)), L = def.L * (0.6 + 0.5 * r()); leaf(b, c, out, new V(-out.z, 0, out.x).negate(), { L, W: def.Wd * (L / def.L), shape: 'round', bend: 0.15, seg: 12, across: 6, lobe: 0.2, a: top, b: top, k: GAIN * (0.85 + r() * 0.3), s0: 0.02, s1: 0.03, fold: 0.12 });
      for (let q = 0; q < 5; q++) { const rr = new V((r() - 0.5) * 0.2, -1, (r() - 0.5) * 0.2); leaf(b, c.clone().addScaledVector(out, L * 0.1), rr, new V(1, 0, 0), { L: (0.5 + r() * 0.7) * (0.4 + 0.6 * g), W: 0.02, shape: 'needle', bend: 0.3, seg: 5, a: brown, b: bot, k: GAIN * 0.7, s0: 0.02, s1: 0.5 }); } }
  }
  return b.geometry();
}

/** One reusable clump for carpets and moss, drawn many times with instancing. */
export function tuftGeometry(def: PlantDef, detail = 1) {
  const r = rng(def.id.length * 77 + 3), b = new Builder(), top = new THREE.Color(def.top), bot = new THREE.Color(def.bot), up = new V(0, 1, 0), n = Math.round(def.count * (0.5 + 0.5 * detail));
  if (def.id === 'moss') {
    for (let i = 0; i < n; i++) { const a = r() * 6.28, el = r() * 1.2, d = new V(Math.cos(a) * Math.cos(el), Math.sin(el) + 0.15, Math.sin(a) * Math.cos(el)).normalize(), p = new V(d.x * 0.08, 0, d.z * 0.08); const len = 0.16 + r() * 0.22, st = 6;
      for (let j = 0; j < st; j++) { const t = j / st; p.addScaledVector(d, len / st); d.y -= 0.09; d.x += (r() - 0.5) * 0.4; d.z += (r() - 0.5) * 0.4; d.normalize(); for (const s of [-1, 1]) { const side = new V().crossVectors(d, up).normalize().multiplyScalar(s), dir = side.clone().add(d.clone().multiplyScalar(0.9)); leaf(b, p, dir, new V().crossVectors(dir, up), { L: def.L * (1 - t * 0.5) * (0.7 + r() * 0.6), W: def.Wd, shape: 'lance', bend: 0.4, seg: 2, across: 2, a: bot, b: top, k: GAIN * (0.55 + 0.6 * t + r() * 0.25), s0: 0.01, s1: 0.04 }); } } }
  } else if (def.shape === 'needle') {
    for (let i = 0; i < n; i++) { const a = r() * 6.28, q = def.radius * Math.sqrt(r()), base = new V(Math.cos(a) * q, -0.03, Math.sin(a) * q), a2 = r() * 6.28; leaf(b, base, new V(Math.cos(a2) * 0.28, 1, Math.sin(a2) * 0.28), new V(-Math.sin(a2), 0, Math.cos(a2)).negate(), { L: def.L * (0.45 + r() * 0.7), W: def.Wd * 1.5, shape: 'needle', bend: 0.3 + r() * 0.5, seg: 4, a: bot, b: top, k: GAIN * (0.7 + r() * 0.45), s0: 0, s1: 0.12 }); }
  } else {
    for (let i = 0; i < n; i++) { const a = i * 2.39996 + r(), q = def.radius * Math.sqrt((i + 0.5) / n), h = def.h * (0.25 + 0.75 * r()) * (1 - 0.35 * (q / def.radius)), p = new V(Math.cos(a) * q, h, Math.sin(a) * q), a2 = r() * 6.28; const t = h / def.h;
      for (const s of [0, Math.PI]) { const out = new V(Math.cos(a2 + s), 0.35 + r() * 0.5, Math.sin(a2 + s)), sz = 0.75 + r() * 0.55; leaf(b, p, out, new V(-out.z, 0, out.x).negate(), { L: def.L * sz, W: def.Wd * sz, shape: 'round', bend: 0.7, seg: detail < 0.7 ? 3 : 5, across: 2, fold: -0.22, a: bot.clone().lerp(top, t * 0.8), b: bot.clone().lerp(top, 0.2 + t * 0.8), k: GAIN * (0.5 + 0.6 * t + r() * 0.2), s0: 0.01, s1: 0.03 }); }
      if (i % 4 === 0) leaf(b, new V(p.x * 0.8, -0.02, p.z * 0.8), new V(p.x * 0.2, h, p.z * 0.2), new V(1, 0, 0), { L: h, W: 0.012, shape: 'needle', bend: 0, seg: 1, a: bot, b: bot, k: GAIN * 0.6, s0: 0, s1: 0.01 }); }
  }
  return b.geometry();
}

function blade(w: number, h: number, draw: (c: CanvasRenderingContext2D, wd: number) => void) { return canvasTex(w, h, (c) => { const s = Math.round(Math.pow(0.6, 1 / 2.2) * 255), r = rng(9); c.fillStyle = `rgb(${s},${s},${s})`; c.fillRect(0, 0, w, h); for (let i = 0; i < 300; i++) { const v = r() > 0.5 ? 255 : 0; c.fillStyle = `rgba(${v},${v},${v * 0.8},${0.02 + r() * 0.05})`; c.beginPath(); c.ellipse(r() * w, r() * h, 2 + r() * 9, 6 + r() * 40, 0, 0, 7); c.fill(); } draw(c, 1); }); }
/** Parallel veins with faint cross veins, for ribbons and grasses. */
const ribbonVeins = (w: number, h: number, col: string) => (c: CanvasRenderingContext2D) => { c.strokeStyle = col; const r = rng(3); for (let i = 1; i < 10; i++) { c.lineWidth = i === 5 ? w * 0.05 : i % 2 ? w * 0.022 : w * 0.01; c.beginPath(); c.moveTo((w * i) / 10, 0); c.lineTo((w * i) / 10, h); c.stroke(); } c.lineWidth = 0.8; c.globalAlpha *= 0.5; for (let i = 0; i < 90; i++) { const x = ((r() * 9) | 0) / 10 + 0.1, y = r() * h; c.beginPath(); c.moveTo(w * x, y); c.lineTo(w * (x + 0.1), y - 3); c.stroke(); } };
/** Scanned leaf used for each plant. */
const SCAN: Record<string, string> = { hygro: 'lance', ludwigia: 'oval', rotala: 'lance', reineckii: 'red', sword: 'arc', crypt: 'beech', lotus: 'heart', anubias: 'heart', fern: 'lance', monte: 'beech', frogbit: 'arc' };
const texL = new THREE.TextureLoader(), texs = new Map<string, THREE.Texture>(), waits: Promise<unknown>[] = [];
const scan = (f: string, srgb: boolean) => { let t = texs.get(f); if (!t) { waits.push(new Promise((r) => { t = texL.load(`leaf/${f}.webp`, r, undefined, r); })); t!.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t!.anisotropy = 8; t!.flipY = true; texs.set(f, t!); } return t!; };
/** Resolves once every leaf scan asked for so far has arrived. */
export const leavesReady = () => Promise.all(waits);
const mats = new Map<string, THREE.MeshStandardMaterial>();
export function plantMaterial(def: PlantDef) {
  let m = mats.get(def.id); if (m) return m; const f = SCAN[def.id], W = 64, H = 256;
  const map = f ? scan(f, true) : blade(W, H, (c) => { c.globalAlpha = 0.5; if (def.shape === 'ribbon') ribbonVeins(W, H, '#fff')(c); });
  const normalMap = f ? scan(f + '_n', false) : normalFrom(W, H, (c) => { c.fillStyle = '#888'; c.fillRect(0, 0, W, H); if (def.shape === 'ribbon') ribbonVeins(W, H, '#444')(c); }, 1.2);
  const gloss = def.id === 'anubias' ? 0.32 : def.id === 'monte' || def.id === 'moss' ? 0.62 : 0.42, blotch = def.id === 'lotus' ? 0.85 : def.id === 'crypt' ? 0.4 : def.id === 'sword' || def.id === 'hygro' ? 0.12 : 0;
  m = patch(new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.9, 0.9), vertexColors: true, side: THREE.DoubleSide, roughness: gloss }), { sway: true, trans: 1.15, key: 'leaf' + (f ? 1 : 0) + blotch, uniforms: { uVein: { value: new THREE.Color(def.vein) } }, fragPars: 'uniform vec3 uVein; float lh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); } float ln(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(lh(i),lh(i+vec2(1,0)),f.x),mix(lh(i+vec2(0,1)),lh(i+vec2(1,1)),f.x),f.y); }',
    fragColor: `{ ${f ? 'float vn = smoothstep(.72,1.05,dot(texture2D(map,vMapUv).rgb,vec3(.34))); diffuseColor.rgb = mix(diffuseColor.rgb, uVein*1.05, vn*.55);' : ''}
      ${blotch ? `float bl = smoothstep(.5,.62,ln(vMapUv*vec2(7.,11.)+floor(vColor.rg*37.))*.65+ln(vMapUv*vec2(19.,27.))*.35); diffuseColor.rgb *= mix(vec3(1.),vec3(.34,.2,.24),bl*${blotch.toFixed(2)});` : ''}
      float age = ln(vWPos.xz*3.+vWPos.y*2.); diffuseColor.rgb *= .86+.28*age;
      if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb,vec3(.33)))*vec3(1.1,1.05,.95), .22)*1.12; }` });
  mats.set(def.id, m); return m;
}
void PLANTS;
