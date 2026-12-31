import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DECORS, type ModelDef } from '../data/catalog';
import { patch } from './common';
import { driftwood } from './driftwood';
import { rng } from './common';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<THREE.Group>>();
const texL = new THREE.TextureLoader();
const tex = (f: string, srgb = false) => { const t = texL.load(`textures/${f}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };

const TRI = /* glsl */ `
uniform sampler2D tD,tN; uniform float uTri; varying vec3 vOP; varying vec3 vON;
vec3 triW(){ vec3 w=pow(abs(normalize(vON)),vec3(5.)); return w/(w.x+w.y+w.z); }
vec3 tri(sampler2D t){ vec3 w=triW(),p=vOP*uTri; return texture2D(t,p.zy).rgb*w.x+texture2D(t,p.xz).rgb*w.y+texture2D(t,p.xy).rgb*w.z; }`;
let mTorii: THREE.Material, mStone: THREE.Material;
function triMat(name: string, scale: number, extra: string, key: string) {
  return patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }), { key, uniforms: { tD: { value: tex(name + '_diff', true) }, tN: { value: tex(name + '_nor') }, uTri: { value: scale } },
    vertPars: 'varying vec3 vOP; varying vec3 vON;', vert: 'vOP=position; vON=normal;', fragPars: TRI, fragColor: `{ vec3 t=tri(tD); ${extra} }`,
    fragNormal: `{ vec3 t=tri(tN)*2.-1.; vec3 a=normalize(cross(normal,vec3(.31,.9,.2))); normal=normalize(normal+a*t.x*.8+cross(normal,a)*t.y*.8); }` });
}
const toriiMat = () => (mTorii ??= triMat('wood_peeling_paint_weathered', 0.75, `float l=dot(t,vec3(.3,.5,.2)); float paint=smoothstep(.0,.05,t.r-t.g*1.15+.02); vec3 red=vec3(.95,.085,.025)*(.35+2.4*l); vec3 wood=vec3(.42,.32,.22)*(.25+1.6*l); float e=smoothstep(.62,.8,sin(vOP.x*3.1+vOP.z*7.)*sin(vOP.y*2.3+1.)*.5+.5+.5*(l-.2)); diffuseColor.rgb=mix(red,wood,e*.85)*mix(.7,1.,paint);`, 'torii'));
const stoneMat = () => (mStone ??= triMat('castle_wall_slates', 0.8, `float moss=smoothstep(.55,.95,normalize(vON).y)*.5; diffuseColor.rgb=mix(t*vec3(.95,.92,.85),vec3(.07,.13,.03)*(.5+t.g*2.),moss);`, 'stoneP'));

const bx = (w: number, h: number, d: number, x: number, y: number, z = 0, rz = 0, seg = 1) => { const g = new THREE.BoxGeometry(w, h, d, Math.max(1, seg), 1, 1); g.rotateZ(rz).translate(x, y, z); return g.toNonIndexed(); };
const cy = (r0: number, r1: number, h: number, x: number, y: number, z = 0, s = 24, rx = 0) => { const g = new THREE.CylinderGeometry(r0, r1, h, s, 4); g.rotateX(rx).translate(x, y, z); return g.toNonIndexed(); };
function rough(g: THREE.BufferGeometry, a: number) { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const n = (q: number) => Math.sin(x * 9.1 + q) * Math.sin(y * 7.3 + q * 2) * Math.sin(z * 11.7 + q * 3); p.setXYZ(i, x + n(1) * a, y + n(2) * a, z + n(4) * a); } g.computeVertexNormals(); return g; }
function procedural(kind: string): THREE.Mesh {
  if (['spider', 'horn', 'tangle', 'manzanita', 'stump', 'bridge'].includes(kind)) return driftwood(kind);
  let g: THREE.BufferGeometry;
  if (kind === 'torii') {
    const beam = (w: number, h: number, d: number, y: number, curve: number) => { const q = bx(w, h, d, 0, 0, 0, 0, 28), p = q.getAttribute('position'); for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w / 2); p.setY(i, p.getY(i) + y + curve * x * x * Math.abs(x)); if (p.getY(i) > y) p.setX(i, p.getX(i) * 1.03); } return q; };
    g = mergeGeometries([cy(0.17, 0.2, 3.4, -1.15, 1.7), cy(0.17, 0.2, 3.4, 1.15, 1.7), cy(0.23, 0.23, 0.14, -1.15, 3.2), cy(0.23, 0.23, 0.14, 1.15, 3.2), beam(3.6, 0.2, 0.32, 3.38, 0.12), beam(4.1, 0.24, 0.42, 3.6, 0.17), beam(4.3, 0.09, 0.56, 3.77, 0.2), bx(3.3, 0.24, 0.17, 0, 2.55), bx(0.3, 0.62, 0.2, 0, 2.98), ...[-1.15, 1.15].flatMap((x) => [bx(0.13, 0.09, 0.36, x - 0.24, 2.7), bx(0.13, 0.09, 0.36, x + 0.24, 2.7), cy(0.25, 0.27, 0.3, x, 0.1)])])!;
    g = rough(g, 0.012); return new THREE.Mesh(g, toriiMat());
  }
  const P: THREE.BufferGeometry[] = [], r = rng(8);
  if (kind === 'arch') {
    for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) P.push(cy(0.3 - i * 0.008, 0.31 - i * 0.008, 0.46, s * 1.1 + (r() - 0.5) * 0.04, 0.35 + i * 0.47, 0, 18)); P.push(bx(0.85, 0.2, 0.85, s * 1.1, 0.08), bx(0.78, 0.16, 0.78, s * 1.1, 2.7)); }
    for (let i = 0; i < 11; i++) { if (i === 8) continue; const a = (i / 10) * Math.PI, q = bx(0.36, 0.46, 0.62, 0, 0); q.rotateZ(a - Math.PI / 2).translate(Math.cos(a) * 1.1, 2.85 + Math.sin(a) * 1.1, (r() - 0.5) * 0.05); P.push(q); }
    P.push(bx(0.4, 0.4, 0.5, 0.35, 0.18, 0.5, 0.5));
  } else if (kind === 'castle') {
    const tower = (x: number, z: number, R: number, H: number) => { const n = 16, rows = Math.round(H / 0.24); for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { if (j > rows - 4 && r() < 0.25 + (j - rows + 4) * 0.17) continue; const a = ((i + (j % 2) * 0.5) / n) * Math.PI * 2; if (j > 1 && j < 5 && Math.abs(Math.sin(a) - 1) < 0.12) continue; if (j === 8 && i % 5 === 0) continue; const q = bx((R * 6.28) / n - 0.02, 0.225, 0.22, 0, 0); q.rotateY(Math.PI / 2 - a).translate(x + Math.cos(a) * R, 0.12 + j * 0.24, z + Math.sin(a) * R); P.push(q); } };
    tower(-0.8, 0, 0.72, 3.4); tower(0.95, -0.15, 0.55, 2.3); for (let j = 0; j < 6; j++) for (let i = 0; i < 4; i++) if (j < 4 || r() > 0.5) P.push(bx(0.34, 0.225, 0.24, -0.25 + i * 0.36 + (j % 2) * 0.1, 0.12 + j * 0.24, 0.15));
    for (let i = 0; i < 9; i++) { const q = bx(0.28, 0.2, 0.22, 0, 0); q.rotateY(r() * 3).rotateZ(r()).translate((r() - 0.5) * 3, 0.08, 0.8 + r() * 0.5); P.push(q); }
  } else {
    P.push(cy(0.42, 0.5, 0.16, 0, 0.08, 0, 6), cy(0.15, 0.2, 0.95, 0, 0.6, 0, 16), cy(0.42, 0.26, 0.18, 0, 1.15, 0, 6), cy(0.62, 0.7, 0.07, 0, 1.78, 0, 6), cy(0.14, 0.64, 0.32, 0, 1.96, 0, 6), cy(0.02, 0.1, 0.2, 0, 2.2, 0, 12));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; P.push(cy(0.05, 0.05, 0.5, Math.cos(a) * 0.32, 1.48, Math.sin(a) * 0.32, 8)); }
  }
  g = rough(mergeGeometries(P)!, 0.018); return new THREE.Mesh(g, stoneMat());
}

/** Loads a model, recentres it on its base, scales its longest side to 1 and shades it for water. */
export function loadModel(def: ModelDef & { proc?: string }): Promise<THREE.Group> {
  const key = def.id + def.file; let p = cache.get(key); if (p) return p;
  p = (async () => {
    const inner = def.proc ? procedural(def.proc) : (await loader.loadAsync(`models/${def.file}.glb`)).scene;
    if (def.rot) inner.rotation.set(...def.rot); const g = new THREE.Group(); g.add(inner); g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g, true), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), k = 1 / Math.max(s.x, s.y, s.z);
    inner.position.sub(new THREE.Vector3(c.x, box.min.y, c.z)); const root = new THREE.Group(); g.scale.setScalar(k); root.add(g);
    root.userData.size = s.multiplyScalar(k);
    if (def.glow) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.4, 0.7) })); f.position.y = 1.48; inner.add(f); }
    if (!def.proc) root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const src = m.material as THREE.MeshStandardMaterial; const mat = src.clone(); mat.metalness = def.id === 'whale' ? 0.7 : 0; if (def.id !== 'whale') mat.metalnessMap = null; if (def.rough) mat.roughness = def.rough;
      const t = new THREE.Color(def.tint ?? '#ffffff'); m.material = patch(mat, { key: 'hard', uniforms: { uTint: { value: new THREE.Vector4(t.r, t.g, t.b, def.tintAmt ?? 0) } }, fragPars: 'uniform vec4 uTint;',
        fragColor: 'float lm=dot(diffuseColor.rgb,vec3(.3,.55,.15)); diffuseColor.rgb=mix(diffuseColor.rgb,uTint.rgb*(lm*2.6+.06),uTint.a);' }); });
    return root;
  })(); cache.set(key, p); return p;
}
void DECORS;
