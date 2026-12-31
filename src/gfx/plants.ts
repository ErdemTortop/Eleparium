import * as THREE from 'three';
import { PLANTS, type LeafShape, type PlantDef } from '../data/catalog';
import { canvasTex, clamp, lerp, normalFrom, patch, rng, smooth } from './common';

const V = THREE.Vector3;
const SHAPE: Record<LeafShape, (t: number) => number> = {
  lance: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.95) * (1 - 0.15 * t),
  oval: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 0.72),
  round: (t) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)),
  needle: (t) => 0.35 + 0.65 * (1 - t),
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
type LeafOpt = { L: number; W: number; shape: LeafShape; bend: number; seg: number; a: THREE.Color; b: THREE.Color; k: number; s0: number; s1: number; wavy?: number; fold?: number; petiole?: number; roof?: number; ph?: number };
function leaf(b: Builder, base: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, o: LeafOpt) {
  const p = base.clone(), d = dir.clone().normalize(), s = side.clone().addScaledVector(d, -side.dot(d)).normalize().negate(), n = new V(), f = SHAPE[o.shape], fold = o.fold ?? 0.28, st = o.L / o.seg; let prev = -1;
  for (let j = 0; j <= o.seg; j++) {
    const t = j / o.seg, tl = o.petiole ? clamp((t - o.petiole) / (1 - o.petiole)) : t; n.crossVectors(s, d).normalize();
    const w = o.petiole && t < o.petiole ? 0.022 : Math.max(0.0015, f(tl) * o.W * 0.5), wav = (o.wavy ?? 0) * w * 0.35 * Math.sin(tl * 19 + (o.ph ?? 0));
    tmpC.copy(o.a).lerp(o.b, tl); const sw = lerp(o.s0, o.s1, t);
    const e1 = p.clone().addScaledVector(s, -w).addScaledVector(n, w * fold + wav), e2 = p.clone().addScaledVector(s, w).addScaledVector(n, w * fold - wav);
    const a = b.vert(e1, n.clone().addScaledVector(s, fold * 0.9).normalize(), 0, tl, tmpC, o.k, sw); b.vert(p, n, 0.5, tl, tmpC, o.k * 0.96, sw); b.vert(e2, n.clone().addScaledVector(s, -fold * 0.9).normalize(), 1, tl, tmpC, o.k, sw);
    if (prev >= 0) b.i.push(prev, prev + 1, a, prev + 1, a + 1, a, prev + 1, prev + 2, a + 1, prev + 2, a + 2, a + 1); prev = a;
    d.applyAxisAngle(s, (-o.bend / o.seg) * (o.petiole ? (t < o.petiole ? 0.25 : 1.9) : 0.5 + t)); p.addScaledVector(d, st); wall?.(p);
    if (o.roof !== undefined && p.y > o.roof) { p.y = o.roof - Math.random() * 0.002; d.y *= 0.05; d.normalize(); }
  }
}
function tube(b: Builder, pts: THREE.Vector3[], r0: number, r1: number, a: THREE.Color, c: THREE.Color, k: number, sway: (p: THREE.Vector3) => number) {
  const S = 5; let prev = -1; const d = new V(), u = new V(), w = new V();
  pts.forEach((p, i) => { d.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize(); u.set(1, 0, 0).addScaledVector(d, -d.x).normalize(); w.crossVectors(d, u); const t = i / (pts.length - 1), r = lerp(r0, r1, t); tmpC.copy(a).lerp(c, t); let first = -1;
    for (let q = 0; q < S; q++) { const an = (q / S) * Math.PI * 2, nn = u.clone().multiplyScalar(Math.cos(an)).addScaledVector(w, Math.sin(an)); const id = b.vert(p.clone().addScaledVector(nn, r), nn, 0.5, 0.02, tmpC, k * 0.8, sway(p)); if (first < 0) first = id; }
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
        const warm = r() * 0.4, colB = bot.clone().lerp(top, clamp(red * 0.9 + (r() - 0.5) * 0.35)).lerp(veinC, warm * 0.55), colT = bot.clone().lerp(top, clamp(red * 1.15 + (r() - 0.5) * 0.3)).lerp(veinC, warm * 0.2), k = GAIN * (0.72 + 0.4 * t + r() * 0.14);
        for (let l = 0; l < per; l++) { const a = rot0 + i * (per === 2 ? Math.PI / 2 : 0.7) + (l / per) * Math.PI * 2 + (r() - 0.5) * 0.7, out = new V(Math.cos(a), 0, Math.sin(a)), open = lerp(1.35, 0.62, young) + (r() - 0.5) * 0.7, dir = out.clone().addScaledVector(dd, open), side = new V().crossVectors(up, out); const s0 = swayAt(y.y);
          leaf(b, y, dir, side, { L: def.L * size, W: def.Wd * size, shape: def.shape, bend: def.bend * (0.6 + young) * (0.7 + r() * 0.6), seg: seg(def.shape === 'needle' ? 2 : def.L > 0.35 ? 8 : 5), a: colB, b: colT, k, s0, s1: s0 + def.L * size * 0.28, wavy: def.wavy, roof, ph: r() * 6 }); }
      }
      if (def.shape !== 'needle') for (let l = 0; l < 4; l++) { const a = l * 1.57 + rot0, out = new V(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35), y = pts[n], s0 = swayAt(y.y); leaf(b, y, out, new V(-Math.sin(a), 0, Math.cos(a)), { L: def.L * 0.42, W: def.Wd * 0.45, shape: def.shape, bend: 0.3, seg: 3, a: top, b: top, k: GAIN * 1.12, s0, s1: s0 + 0.08, roof }); }
    }
  } else if (def.kind === 'rosette') {
    const n = Math.max(4, Math.round(def.count * (0.25 + 0.75 * g))), pet = def.shape === 'heart' ? 0.52 : def.id === 'sword' ? 0.3 : def.id === 'crypt' ? 0.34 : 0;
    if (def.attach) { const pts = [-1, -0.5, 0, 0.5, 1].map((x) => new V(x * def.radius, 0.03 + Math.sin(x * 3) * 0.02, x * 0.1)); tube(b, pts, 0.045, 0.035, stemC, stemC, GAIN * 0.5, () => 0); }
    for (let i = 0; i < n; i++) {
      const u = i / n, a = i * 2.39996 + r() * 0.5, cen = def.radius * Math.sqrt(r()), spread = def.shape === 'ribbon' ? 0.1 + r() * 0.12 : lerp(0.08, def.attach ? 0.8 : 0.55, 1 - u) + r() * 0.22, size = (0.35 + 0.65 * g) * (0.55 + 0.45 * smooth(1, 0.6, u)) * (0.78 + r() * 0.36);
      const base = def.attach ? new V((r() - 0.5) * 2 * def.radius, 0.04, (r() - 0.5) * 0.15) : new V(Math.cos(a) * cen, -0.04, Math.sin(a) * cen), out = new V(Math.cos(a), 0, Math.sin(a)), dir = out.clone().multiplyScalar(spread).add(up), side = new V(-Math.sin(a), 0, Math.cos(a)).negate();
      const young = smooth(0.6, 1, u), cB = bot.clone().lerp(top, 0.25 + 0.5 * young + r() * 0.2), cT = bot.clone().lerp(top, 0.55 + 0.4 * young + (r() - 0.5) * 0.3), Lf = def.L * size;
      leaf(b, base, dir, side, { L: Lf, W: def.Wd * (0.6 + 0.4 * size), shape: def.shape, bend: def.bend * (0.7 + r() * 0.7) * (def.shape === 'ribbon' ? 0.5 : 1)  + (def.shape === 'heart' ? 0.45 : 0), seg: seg(def.shape === 'ribbon' ? 22 : def.shape === 'fern' ? 14 : 11), a: cB, b: cT, k: GAIN * (0.72 + r() * 0.4), s0: 0, s1: Lf * (def.shape === 'ribbon' ? 0.42 : def.attach ? 0.14 : 0.3), wavy: def.wavy, petiole: pet, roof, ph: r() * 6, fold: def.shape === 'ribbon' ? 0.15 : 0.3 });
    }
  } else if (def.kind === 'ball') {
    const R = 0.3 * (0.75 + 0.25 * g); const n = Math.round(def.count * (0.5 + 0.5 * detail));
    for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996, d = new V(Math.cos(a) * q, y, Math.sin(a) * q), base = d.clone().multiplyScalar(R * 0.8).add(new V(0, R * 0.9, 0)), side = new V(r() - 0.5, r() - 0.5, r() - 0.5); d.x += (r() - 0.5) * 0.7; d.y += (r() - 0.5) * 0.7; d.z += (r() - 0.5) * 0.7; leaf(b, base, d, side, { L: def.L * (0.7 + r() * 0.6), W: def.Wd * 1.6, shape: 'needle', bend: 0.6, seg: 2, a: bot, b: top, k: GAIN * (0.7 + 0.5 * r()), s0: 0.004, s1: 0.02 }); }
  } else if (def.kind === 'float') {
    const n = Math.max(2, Math.round(def.count * (0.3 + 0.7 * g)));
    for (let i = 0; i < n; i++) { const a = i * 2.39996, rad = 0.12 + def.radius * Math.sqrt(i / n), c = new V(Math.cos(a) * rad, 0.03 + r() * 0.02, Math.sin(a) * rad), out = new V(Math.cos(a + r() - 0.5), 0.06, Math.sin(a + r() - 0.5)), L = def.L * (0.6 + 0.5 * r()); leaf(b, c, out, new V(-out.z, 0, out.x).negate(), { L, W: def.Wd * (L / def.L), shape: 'round', bend: 0.15, seg: 8, a: top, b: top, k: GAIN * (0.85 + r() * 0.3), s0: 0.02, s1: 0.03, fold: 0.12 });
      for (let q = 0; q < 5; q++) { const rr = new V((r() - 0.5) * 0.2, -1, (r() - 0.5) * 0.2); leaf(b, c.clone().addScaledVector(out, L * 0.1), rr, new V(1, 0, 0), { L: (0.5 + r() * 0.7) * (0.4 + 0.6 * g), W: 0.02, shape: 'needle', bend: 0.3, seg: 5, a: brown, b: bot, k: GAIN * 0.7, s0: 0.02, s1: 0.5 }); } }
  }
  return b.geometry();
}

/** One reusable clump for carpets and moss, drawn many times with instancing. */
export function tuftGeometry(def: PlantDef, detail = 1) {
  const r = rng(def.id.length * 77 + 3), b = new Builder(), top = new THREE.Color(def.top), bot = new THREE.Color(def.bot), up = new V(0, 1, 0), n = Math.round(def.count * (0.5 + 0.5 * detail));
  if (def.id === 'moss') {
    for (let i = 0; i < n; i++) { const a = r() * 6.28, el = r() * 1.2, d = new V(Math.cos(a) * Math.cos(el), Math.sin(el) + 0.15, Math.sin(a) * Math.cos(el)).normalize(), p = new V(d.x * 0.08, 0, d.z * 0.08); const len = 0.16 + r() * 0.22, st = 6;
      for (let j = 0; j < st; j++) { const t = j / st; p.addScaledVector(d, len / st); d.y -= 0.09; d.x += (r() - 0.5) * 0.4; d.z += (r() - 0.5) * 0.4; d.normalize(); for (const s of [-1, 1]) { const side = new V().crossVectors(d, up).normalize().multiplyScalar(s), dir = side.clone().add(d.clone().multiplyScalar(0.9)); leaf(b, p, dir, new V().crossVectors(dir, up), { L: def.L * (1 - t * 0.5) * (0.7 + r() * 0.6), W: def.Wd, shape: 'lance', bend: 0.4, seg: 2, a: bot, b: top, k: GAIN * (0.55 + 0.6 * t + r() * 0.25), s0: 0.01, s1: 0.04 }); } } }
  } else if (def.shape === 'needle') {
    for (let i = 0; i < n; i++) { const a = r() * 6.28, q = def.radius * Math.sqrt(r()), base = new V(Math.cos(a) * q, -0.03, Math.sin(a) * q), a2 = r() * 6.28; leaf(b, base, new V(Math.cos(a2) * 0.28, 1, Math.sin(a2) * 0.28), new V(-Math.sin(a2), 0, Math.cos(a2)).negate(), { L: def.L * (0.45 + r() * 0.7), W: def.Wd * 1.5, shape: 'needle', bend: 0.3 + r() * 0.5, seg: 4, a: bot, b: top, k: GAIN * (0.7 + r() * 0.45), s0: 0, s1: 0.12 }); }
  } else {
    for (let i = 0; i < n; i++) { const a = i * 2.39996 + r(), q = def.radius * Math.sqrt((i + 0.5) / n), h = def.h * (0.25 + 0.75 * r()) * (1 - 0.35 * (q / def.radius)), p = new V(Math.cos(a) * q, h, Math.sin(a) * q), a2 = r() * 6.28; const t = h / def.h;
      for (const s of [0, Math.PI]) { const out = new V(Math.cos(a2 + s), 0.35 + r() * 0.5, Math.sin(a2 + s)), sz = 0.75 + r() * 0.55; leaf(b, p, out, new V(-out.z, 0, out.x).negate(), { L: def.L * sz, W: def.Wd * sz, shape: 'round', bend: 0.6, seg: 5, a: bot.clone().lerp(top, t * 0.8), b: bot.clone().lerp(top, 0.2 + t * 0.8), k: GAIN * (0.5 + 0.6 * t + r() * 0.2), s0: 0.01, s1: 0.03 }); }
      if (i % 4 === 0) leaf(b, new V(p.x * 0.8, -0.02, p.z * 0.8), new V(p.x * 0.2, h, p.z * 0.2), new V(1, 0, 0), { L: h, W: 0.012, shape: 'needle', bend: 0, seg: 1, a: bot, b: bot, k: GAIN * 0.6, s0: 0, s1: 0.01 }); }
  }
  return b.geometry();
}

function veins(c: CanvasRenderingContext2D, def: PlantDef, w: number, h: number, col: string, wd: number) {
  c.strokeStyle = col; c.lineCap = 'round'; const mid = w / 2;
  c.lineWidth = wd * 2.4; c.beginPath(); c.moveTo(mid, h); c.lineTo(mid, 0); c.stroke();
  if (def.shape === 'needle' || def.shape === 'ribbon') { c.lineWidth = wd * 0.7; for (const x of [0.2, 0.35, 0.65, 0.8]) { c.beginPath(); c.moveTo(w * x, h); c.lineTo(w * x, 0); c.stroke(); } return; }
  const n = def.shape === 'round' ? 5 : 11;
  for (let i = 0; i < n; i++) { const y = h * (1 - (i + 0.3) / n); for (const s of [-1, 1]) { c.lineWidth = wd; c.beginPath(); c.moveTo(mid, y); c.quadraticCurveTo(mid + s * w * 0.28, y - h * 0.045, mid + s * w * 0.5, y - h * 0.15); c.stroke(); c.lineWidth = wd * 0.4; for (let k = 1; k < 4; k++) { const x = mid + s * w * 0.12 * k; c.beginPath(); c.moveTo(x, y - h * 0.018 * k); c.lineTo(x + s * w * 0.03, y - h * 0.018 * k - h * 0.07); c.stroke(); } } }
}
const mats = new Map<string, THREE.MeshStandardMaterial>();
export function plantMaterial(def: PlantDef) {
  let m = mats.get(def.id); if (m) return m;
  const W = 128, H = 256, top = new THREE.Color(def.top), vein = new THREE.Color(def.vein), base = 0.62, r = rng(9), rat = [vein.r / (top.r + 0.02), vein.g / (top.g + 0.02), vein.b / (top.b + 0.02)].map((v) => clamp(v * base * 1.0, 0.3, 1)) as [number, number, number], vc = `rgb(${rat.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255)).join()})`;
  const map = canvasTex(W, H, (c) => {
    const s = Math.round(Math.pow(base, 1 / 2.2) * 255); c.fillStyle = `rgb(${s},${s},${s})`; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) { const v = r() > 0.5 ? 255 : 0; c.fillStyle = `rgba(${v},${v},${v * 0.8},${0.03 + r() * 0.05})`; c.beginPath(); c.ellipse(r() * W, r() * H, 2 + r() * 12, 3 + r() * 18, r() * 3, 0, 7); c.fill(); }
    if (def.id === 'lotus' || def.id === 'crypt') for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(40,8,14,${0.1 + r() * 0.3})`; c.beginPath(); c.ellipse(r() * W, r() * H, 2 + r() * 7, 2 + r() * 10, r() * 3, 0, 7); c.fill(); }
    c.globalAlpha = 0.95; veins(c, def, W, H, vc, 2); c.globalAlpha = 1; const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(0,0,0,.22)'); g.addColorStop(0.14, 'rgba(0,0,0,0)'); g.addColorStop(0.86, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.22)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  });
  const nm = normalFrom(W, H, (c) => { c.fillStyle = '#888'; c.fillRect(0, 0, W, H); c.filter = 'blur(1.6px)'; veins(c, def, W, H, '#333', 2.4); c.filter = 'none'; }, 1.6);
  m = patch(new THREE.MeshStandardMaterial({ map, normalMap: nm, vertexColors: true, side: THREE.DoubleSide, roughness: def.id === 'anubias' ? 0.3 : 0.4 }), { sway: true, trans: 1.05, key: 'leaf' });
  mats.set(def.id, m); return m;
}
void PLANTS;
