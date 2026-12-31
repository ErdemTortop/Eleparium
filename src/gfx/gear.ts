import * as THREE from 'three';
import type { State } from '../core/sim';
import { LAYER_TANK, patch } from './common';
import type { Dims } from './tank';
import type { World } from './world';

const glass = () => patch(new THREE.MeshPhysicalMaterial({ color: 0xcfe8e4, roughness: 0.04, transparent: true, opacity: 0.11, envMapIntensity: 0.5, side: THREE.DoubleSide, clearcoat: 1 }), { key: 'glass' });
const mat = (c: number, r = 0.4, m = 0.2) => patch(new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }), { key: 'gear' });
const tubeG = (p: [number, number, number][], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(...q))), 48, r, 14);

/** Pipes, heater, air stone, CO2 diffuser and feeder, with their bubbles. */
export class GearRig {
  root = new THREE.Group(); parts: Record<string, THREE.Group> = {}; dims!: Dims; led = new THREE.MeshBasicMaterial({ color: 0xff2200 });
  constructor(scene: THREE.Scene) { scene.add(this.root); }
  private make(id: string, H: number): THREE.Group {
    const g = new THREE.Group(), add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    if (id === 'filter') { const G = glass(); add(tubeG([[0.1, H * 0.6, -0.35], [0.1, H + 0.2, -0.35], [0.02, H + 0.34, -0.2], [0, H + 0.2, 0], [0, H * 0.86, 0], [-0.1, H * 0.8, 0], [-0.32, H * 0.79, 0]], 0.065), G); add(new THREE.CylinderGeometry(0.16, 0.07, 0.22, 24, 1, true).rotateZ(Math.PI / 2 - 0.15), G, -0.42, H * 0.795); add(tubeG([[0.1, H * 0.6, 0.15], [0.1, H + 0.2, 0.15], [0.08, H + 0.34, 0.3], [0.04, H + 0.2, 0.45], [0.04, H * 0.3, 0.45]], 0.065), G); add(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 18, 8), mat(0x1a1c1e, 0.6), 0.04, H * 0.28, 0.45); }
    if (id === 'heater') { add(new THREE.CylinderGeometry(0.085, 0.085, 1.9, 20), glass(), 0, 1.35); add(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 12), mat(0x5c5148, 0.7), 0, 1.15); add(new THREE.CylinderGeometry(0.1, 0.09, 0.32, 20), mat(0x101114, 0.4), 0, 2.42); add(new THREE.SphereGeometry(0.022, 10, 8), this.led, 0, 2.2, 0.085); }
    if (id === 'air') { add(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 18), mat(0x6f8fa8, 0.95, 0), 0, 0.07); add(tubeG([[0, 0.1, -0.05], [0.05, 0.4, -0.25], [0, H * 0.6, -0.32], [0, H + 0.1, -0.32]], 0.018), glass()); }
    if (id === 'co2') { add(new THREE.CylinderGeometry(0.15, 0.05, 0.2, 24, 1, true), glass(), 0, 0.55); add(new THREE.CylinderGeometry(0.145, 0.145, 0.025, 24), mat(0xe9e9e4, 0.9, 0), 0, 0.64); add(tubeG([[0, 0.45, 0], [0.06, 0.3, 0], [0.2, 0.4, -0.05], [0.22, H * 0.6, -0.1], [0.22, H - 0.3, -this.dims.D * 0.14 + 0.12], [0.22, H - 0.02, -this.dims.D * 0.14 + 0.1], [0.22, H + 0.06, -this.dims.D * 0.14], [0.22, H - 0.02, -this.dims.D * 0.14 - 0.1], [0.22, H - 0.3, -this.dims.D * 0.14 - 0.12], [0.22, 0.2, -this.dims.D * 0.14 - 0.16]], 0.02), glass()); }
    if (id === 'feeder') { add(new THREE.CylinderGeometry(0.3, 0.3, 0.36, 28).rotateX(Math.PI / 2), mat(0x17171b, 0.3, 0.5), 0, H + 0.42); add(new THREE.CylinderGeometry(0.22, 0.22, 0.37, 28).rotateX(Math.PI / 2), mat(0xa85a30, 0.8, 0), 0, H + 0.42); add(new THREE.BoxGeometry(0.3, 0.12, 0.7), mat(0x101013, 0.4), 0, H + 0.1, -0.1); }
    g.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.layers.enable(LAYER_TANK); m.castShadow = !(m.material as THREE.Material).transparent; m.receiveShadow = true; }); return g;
  }
  portrait(id: string) { const g = this.make(id, id === 'filter' ? 2.4 : 1.6); if (id === 'feeder') g.children.forEach((c) => (c.position.y -= 1.6)); return g; }
  build(d: Dims) { this.dims = d; this.root.clear(); const { W, H, D } = d, at: Record<string, [number, number]> = { filter: [W / 2 - 0.25, -D / 2 + 0.5], heater: [-W / 2 + 0.3, -D / 2 + 0.22], air: [-W * 0.36, -D * 0.34], co2: [W * 0.36, -D * 0.36], feeder: [W * 0.3, -D / 2 + 0.1] }; for (const [id, [x, z]] of Object.entries(at)) { const g = this.make(id, H); g.position.set(x, 0, z); this.parts[id] = g; this.root.add(g); } }
  update(s: State, dt: number, wy: number, w: World) {
    for (const [id, g] of Object.entries(this.parts)) { g.visible = s.gear[id as keyof State['gear']]; if (id !== 'filter' && id !== 'feeder') { const h = (g.position.y = w.soil.height(g.position.x, g.position.z)); for (const c of g.children) if (id !== 'heater' && (c as THREE.Mesh).geometry.type === 'TubeGeometry') c.scale.y = 1 - h / this.dims.H; } }
    this.led.color.setRGB(s.water.temp < 24.9 ? 5 : 0.1, s.water.temp < 24.9 ? 0.4 : 2.5, 0.1); if (wy < 1) return; const v = new THREE.Vector3(), P = (id: string, y: number) => v.copy(this.parts[id].position).setY(this.parts[id].position.y + y);
    if (s.gear.air) for (let i = 0; i < 2; i++) if (Math.random() < dt * 34) { P('air', 0.14); v.x += (Math.random() - 0.5) * 0.18; v.z += (Math.random() - 0.5) * 0.18; w.bubble(v, 0.016 + Math.random() * 0.026); }
    if (s.gear.co2 && w.power > 0.4 && Math.random() < dt * 30) { P('co2', 0.68); v.x += (Math.random() - 0.5) * 0.25; w.bubble(v, 0.007 + Math.random() * 0.006); }
  }
}
