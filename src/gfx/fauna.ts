import * as THREE from 'three';
import { ANIMALS, byId, type FishDef } from '../data/catalog';
import type { Animal, State } from '../core/sim';
import { LAYER_TANK, clamp, lerp } from './common';
import { creature, swimDepth, variants, type CreatureMesh } from './fishmodel';

export type Food = { p: THREE.Vector3; v: THREE.Vector3; amount: number; age: number; kind: number };
export type Obstacle = { x: number; y: number; z: number; r: number };
type Body = { a: Animal; def: FishDef; p: THREE.Vector3; v: THREE.Vector3; yaw: number; pitch: number; phase: number; beat: number; bend: number; amp: number; goal: THREE.Vector3; timer: number; dart: number; rest: number; seed: number; roll: number };
const CAP = 64;
/** Deep-bodied fish barely bend. */
const STIFF: Record<string, number> = { angel: 0.5, discus: 0.45, gourami: 0.7, tiger: 0.8 };
type Batch = { meshes: THREE.InstancedMesh[]; swim: THREE.InstancedBufferAttribute; ids: number[]; n: number; c: CreatureMesh };

/** Moves every animal: schooling, wandering, feeding, sleeping, crawling. */
export class Fauna {
  bodies = new Map<number, Body>(); food: Food[] = []; obstacles: Obstacle[] = []; private batches = new Map<string, Batch>(); group = new THREE.Group();
  onEat: (a: Animal, amount: number) => void = () => {}; ground: (x: number, z: number) => number = () => 0; attract: THREE.Vector3 | null = null;
  constructor(scene: THREE.Scene) { scene.add(this.group); }
  private batch(id: string, v: number) {
    const k = id + ':' + (v % variants(id)); let b = this.batches.get(k); if (b) return b; const c = creature(id, v), swim = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); swim.setUsage(THREE.DynamicDrawUsage);
    b = { c, swim, ids: [], n: 0, meshes: c.parts.map((p) => { const g = p.geo.clone(); g.setAttribute('iSwim', swim); const m = new THREE.InstancedMesh(g, p.mat, CAP); m.frustumCulled = false; m.castShadow = p.shadow; m.receiveShadow = true; if (c.swim) m.customDepthMaterial = p.depth ?? swimDepth; m.layers.enable(LAYER_TANK); m.userData.batch = k; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); this.group.add(m); return m; }) };
    this.batches.set(k, b); return b;
  }
  private spawn(a: Animal, s: State): Body { const def = byId(ANIMALS, a.id), { W, D } = s.dims, x = (Math.random() - 0.5) * W * 0.6, z = (Math.random() - 0.5) * D * 0.5, wy = s.water.level * s.dims.H * 0.93; const p = new THREE.Vector3(x, def.bottom ? this.ground(x, z) + 0.05 : Math.max(this.ground(x, z) + 0.4, wy * lerp(def.zone[0], def.zone[1], Math.random())), z); return { a, def, p, v: new THREE.Vector3(Math.random() - 0.5, 0, 0), yaw: Math.random() * 6, pitch: 0, phase: Math.random() * 6, beat: 0, bend: 0, amp: 0.5, goal: p.clone(), timer: 0, dart: 0, rest: 0, seed: Math.random(), roll: 0 }; }
  update(s: State, dt: number, waterY: number, lit: boolean) {
    dt = Math.min(dt, 0.05); const { W, D } = s.dims, hw = W / 2 - 0.16, hd = D / 2 - 0.16, live = new Set(s.animals.map((a) => a.uid)); for (const k of this.bodies.keys()) if (!live.has(k)) this.bodies.delete(k);
    for (const a of s.animals) { const b = this.bodies.get(a.uid); if (!b) this.bodies.set(a.uid, this.spawn(a, s)); else b.a = a; }
    this.stepFood(dt, waterY, hw, hd); const all = [...this.bodies.values()], F = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3();
    for (const b of all) { const { a, def, p, v } = b, len = def.size * (0.45 + 0.55 * a.grow), gy = this.ground(p.x, p.z);
      if (a.dead) { p.y = Math.min(waterY - 0.05, p.y + dt * 0.25); v.multiplyScalar(0.97); p.addScaledVector(v, dt); b.roll = lerp(b.roll, Math.PI * 0.93, dt * 0.8); b.amp = lerp(b.amp, 0, dt * 2); b.pitch *= 0.98; p.x = clamp(p.x, -hw, hw); p.z = clamp(p.z, -hd, hd); continue; } b.roll = 0;
      const vigor = (0.45 + 0.55 * a.hp) * (lit ? 1 : 0.35), sp = def.speed * (0.32 + 0.22 * Math.min(len, 1.2)) * vigor; b.timer -= dt; b.dart = Math.max(0, b.dart - dt * 0.8); F.set(0, 0, 0);
      // Food first
      let f: Food | null = null, best = 1e9; if (a.hunger > 0.06 && this.food.length) for (const o of this.food) { const dd = o.p.distanceToSquared(p); if (dd < best && (!def.bottom || o.p.y < this.ground(o.p.x, o.p.z) + 0.25)) { best = dd; f = o; } }
      if (f && best < 60) { b.goal.copy(f.p); b.timer = 0.4; b.dart = Math.max(b.dart, 0.55); b.rest = 0; d.set(Math.cos(b.yaw), 0, -Math.sin(b.yaw)).multiplyScalar(len * 0.42).add(p); if (d.distanceTo(f.p) < 0.1 + len * 0.16) { f.amount -= 0.09; this.onEat(a, 0.09 / Math.max(0.5, Math.sqrt(def.load) * 0.7)); if (f.amount <= 0) this.food.splice(this.food.indexOf(f), 1); } }
      else if (this.attract && !def.bottom && b.seed > 0.35) { b.goal.copy(this.attract); b.timer = 0.5; }
      else if (b.timer <= 0 || p.distanceTo(b.goal) < len * 0.6) { b.timer = 3 + Math.random() * 7 + (def.bottom ? 3 : 0); b.rest = def.bottom && Math.random() < 0.45 ? 1 : 0; const x = (Math.random() * 2 - 1) * hw * 0.92, z = (Math.random() * 2 - 1) * hd * 0.8, g = this.ground(x, z); b.goal.set(x, def.bottom ? g : clamp(waterY * lerp(def.zone[0], def.zone[1], Math.random()), g + len * 0.45, waterY - len * 0.3), z); }
      d.copy(b.goal).sub(p); const dist = d.length(); F.addScaledVector(d.normalize(), b.rest ? 0 : f ? 2.4 : 0.8);
      // Schooling with own kind, personal space with everyone
      let n = 0; const co = q.set(0, 0, 0), al = new THREE.Vector3(); for (const o of all) { if (o === b || o.a.dead) continue; const dx = p.x - o.p.x, dy = p.y - o.p.y, dz = p.z - o.p.z, r2 = dx * dx + dy * dy + dz * dz, min = (len + o.def.size) * 0.42; if (r2 < min * min) { const r = Math.sqrt(r2) + 1e-3; F.x += (dx / r) * (1 - r / min) * 2.2; F.y += (dy / r) * (1 - r / min) * 1.2; F.z += (dz / r) * (1 - r / min) * 2.2; } if (o.def === def && def.school > 0 && r2 < 9) { co.add(o.p); al.add(o.v); n++; } }
      if (n && !f) { co.multiplyScalar(1 / n).sub(p); const cl = co.length(); if (cl > len * 1.3) F.addScaledVector(co.normalize(), def.school * 0.75 * Math.min(1, cl)); F.addScaledVector(al.multiplyScalar(1 / n), def.school * 0.9); }
      for (const o of this.obstacles) { const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z, r = Math.hypot(dx, dy, dz), R = o.r + len * 0.4; if (r < R && r > 1e-3) { const k = (1 - r / R) * 4; F.x += (dx / r) * k; F.y += def.bottom ? 0 : (dy / r) * k; F.z += (dz / r) * k; } }
      const wall = 0.3 + len * 0.45, W1 = (x: number, h: number) => (x > h - wall ? -((x - h + wall) / wall) : x < -h + wall ? (-x - h + wall) / wall : 0); F.x += W1(p.x, hw) * 3; F.z += W1(p.z, hd) * 3; if (!def.bottom) { const lo = gy + len * 0.35, hi = waterY - len * 0.22; if (p.y < lo + 0.25) F.y += ((lo + 0.25 - p.y) / 0.25) * 2; if (p.y > hi - 0.2) F.y -= ((p.y - hi + 0.2) / 0.2) * 2; }
      F.y *= 0.55; const want = b.rest ? 0 : sp * (1 + b.dart * 1.7) * (dist < 0.4 && !f ? 0.5 : 1); if (def.bottom && !f) F.y = 0; const fl = F.length(); if (fl > 1e-4) F.multiplyScalar(want / Math.max(fl, 0.6)); else F.set(0, 0, 0);
      const acc = def.body === 'fish' ? 1.6 + b.dart * 2 : 2.5; v.x += (F.x - v.x) * Math.min(1, dt * acc); v.y += (F.y - v.y) * Math.min(1, dt * acc); v.z += (F.z - v.z) * Math.min(1, dt * acc);
      p.addScaledVector(v, dt); p.x = clamp(p.x, -hw, hw); p.z = clamp(p.z, -hd, hd); const g2 = this.ground(p.x, p.z);
      if (def.bottom) { const hop = def.body === 'fish' ? len * 0.13 + (b.rest ? 0 : 0.05 + 0.05 * Math.sin(b.phase * 0.4)) : 0; p.y = lerp(p.y, f && f.p.y > g2 + 0.3 ? p.y : g2 + hop, Math.min(1, dt * 5)); if (p.y < g2) p.y = g2; } else p.y = clamp(p.y, g2 + len * 0.22, Math.max(g2 + len * 0.22, waterY - len * 0.17));
      const hs = Math.hypot(v.x, v.z), ty = hs > 0.012 ? Math.atan2(-v.z, v.x) : b.yaw; let dy = ty - b.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); const turn = clamp(dy * 3.2, -3.4, 3.4) * dt; b.yaw += turn; b.bend = lerp(b.bend, clamp(turn / Math.max(dt, 1e-3) * 0.35, -0.9, 0.9), dt * 6);
      let tp = clamp(Math.atan2(v.y, Math.max(hs, 0.12)) * 0.8, -0.6, 0.6); if (def.bottom && def.body !== 'fish') { const e = 0.14; tp = Math.atan2(this.ground(p.x + Math.cos(b.yaw) * e, p.z - Math.sin(b.yaw) * e) - g2, e); } else if (def.id === 'cory' && b.rest) tp = -0.12; b.pitch = lerp(b.pitch, tp, dt * 3.5);
      const rel = v.length() / Math.max(len, 0.2); b.beat = lerp(b.beat, 3.2 + rel * 10, dt * 3); b.phase += b.beat * dt; b.amp = lerp(b.amp, clamp(0.28 + rel * 0.75, 0.25, 1.35) * (def.body === 'fish' ? 1 : 0.12), dt * 3);
    }
    this.draw(all);
  }
  private draw(all: Body[]) {
    for (const b of this.batches.values()) { b.n = 0; b.ids.length = 0; } const m = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, 'YZX'), Q = new THREE.Quaternion(), S = new THREE.Vector3();
    for (const o of all) { const b = this.batch(o.def.id, o.a.v); if (b.n >= CAP) continue; const len = o.def.size * (0.45 + 0.55 * o.a.grow); e.set(o.roll + (o.a.dead ? 0 : Math.sin(o.phase * 0.21) * 0.04), o.yaw, o.pitch); m.compose(o.p, Q.setFromEuler(e), S.setScalar(len * (o.def.body === 'fish' ? 0.8 : 1))); for (const k of b.meshes) k.setMatrixAt(b.n, m); b.swim.setXYZW(b.n, o.phase, o.amp * (STIFF[o.def.id] ?? 1), o.bend, o.phase * 0.8 + o.seed * 6); b.ids.push(o.a.uid); b.n++; }
    for (const b of this.batches.values()) { for (const k of b.meshes) { k.count = b.n; k.visible = b.n > 0 && b.c.ready; k.instanceMatrix.needsUpdate = true; } b.swim.needsUpdate = true; }
  }
  private stepFood(dt: number, wy: number, hw: number, hd: number) { for (let i = this.food.length - 1; i >= 0; i--) { const f = this.food[i]; f.age += dt; const g = this.ground(f.p.x, f.p.z) + 0.02; if (f.age > 2.2 || f.p.y < wy - 0.1) { f.v.y = lerp(f.v.y, -0.2 - f.kind * 0.12, dt); f.p.x += Math.sin(f.age * 2 + i) * dt * 0.06; } else { f.p.y = Math.max(f.p.y - dt * 2.5, wy - 0.02); f.v.y = 0; } if (f.p.y > g) f.p.addScaledVector(f.v, dt); else f.p.y = g; f.p.x = clamp(f.p.x, -hw, hw); f.p.z = clamp(f.p.z, -hd, hd); } }
  /** Nearest animal to a screen ray, generous enough for small moving fish. */
  pick(ray: THREE.Ray): Animal | null { let best = 1e9, hit: Animal | null = null; const c = new THREE.Vector3(); for (const b of this.bodies.values()) { const len = b.def.size * (0.45 + 0.55 * b.a.grow), r = Math.max(0.11, len * 0.34); ray.closestPointToPoint(b.p, c); const d = c.distanceTo(b.p), t = c.distanceTo(ray.origin); if (d < r && t < best) { best = t; hit = b.a; } } return hit; }
  scare(p: THREE.Vector3) { for (const b of this.bodies.values()) if (b.p.distanceTo(p) < 1.8 && !b.def.bottom) { b.dart = 1.6; b.timer = 1.5; b.goal.copy(b.p).add(b.p.clone().sub(p).normalize().multiplyScalar(2.5)); } }
}
