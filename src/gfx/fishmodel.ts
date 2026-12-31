import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, clamp, lerp, patch, rng, smooth } from './common';
import { SHOTS, type Shot } from './fishdata';

/*
 * Fish are built from real side-view photographs. The back and belly line give a solid body, the photo is
 * projected onto it, and the same photo cut out by its own alpha becomes the fins.
 * Local space: nose at x=+0.5, tail root at x=-0.5, y up, z sideways.
 */
type Style = { width: number; edge?: number; join?: number; flow: number; pec: [string, number]; metal?: number; irid?: number; glow?: number; rough?: number; bump?: number };
const STYLE: Record<string, Style> = {
  neon: { width: 0.075, flow: 0.5, pec: ['#d8dcd8', 0.8], metal: 0.25, irid: 0.5, glow: 0.8 },
  rummy: { width: 0.07, flow: 0.5, pec: ['#dcdcd4', 0.8], metal: 0.3, irid: 0.3 },
  harlequin: { width: 0.08, flow: 0.5, pec: ['#e8b090', 0.9], metal: 0.3, irid: 0.25 },
  cherry: { width: 0.085, flow: 0.55, pec: ['#e88468', 0.9], metal: 0.2, irid: 0.2 },
  tiger: { width: 0.1, edge: 1.2, flow: 0.5, pec: ['#e8b070', 0.9], metal: 0.35, irid: 0.25 },
  guppy: { width: 0.08, flow: 0.8, pec: ['#d8d4c0', 0.8], metal: 0.25, irid: 0.5 },
  betta: { width: 0.092, edge: 1.1, join: 0.12, flow: 0.85, pec: ['#b8a8c0', 1.1], metal: 0.25, irid: 0.5 },
  angel: { width: 0.088, edge: 1.2, join: 0.17, flow: 0.45, pec: ['#e0dccc', 1.3], metal: 0.35, irid: 0.3 },
  gourami: { width: 0.09, edge: 1.15, join: 0.14, flow: 0.45, pec: ['#d8c8a8', 1.2], metal: 0.3, irid: 0.45 },
  discus: { width: 0.1, edge: 1.2, join: 0.17, flow: 0.3, pec: ['#c8b890', 1.3], metal: 0.15, irid: 0.35 },
  gold: { width: 0.14, flow: 0.7, pec: ['#f08030', 1.3], metal: 0.08, irid: 0.1, rough: 0.5 },
  cory: { width: 0.12, flow: 0.4, pec: ['#e4d4c0', 1.2], metal: 0.2, irid: 0.2 },
  loach: { width: 0.1, flow: 0.4, pec: ['#e85020', 1.1], metal: 0.15, irid: 0.1 },
};

const curve = (p: number[][], x: number) => { // Catmull-Rom through points sorted by x descending from the nose
  let i = 0; while (i < p.length - 2 && x < p[i + 1][0]) i++; const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)], t = clamp((x - b[0]) / (c[0] - b[0] || 1)), t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b[1] + (c[1] - a[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (3 * b[1] - a[1] - 3 * c[1] + d[1]) * t3);
};
/** Cross section at x. Where tall fins join, the section widens and thins out so the skin runs into the fin without a seam. */
function section(s: Shot, st: Style, x: number) {
  const X = Math.max(x, -0.5), a = curve(s.t, X), b = curve(s.d, X), f = s.t[0][0] - x, join = smooth(0.36, 0.12, x) * smooth(-0.5, -0.36, x), hh = (a - b) / 2;
  const w = Math.min(st.width * Math.pow(clamp(f * 3.4), 0.55) * (1 - 0.86 * Math.pow(clamp((f - 0.22) / 0.78), 1.25)), hh * 1.15);
  return { cy: (a + b) / 2, hh: Math.max(hh * (1 + (st.join ?? 0.04) * join), 0.002), w, p: (st.edge ?? 1) + (st.join ?? 0.04) * join * 5 };
}
const lens = (p: number, sin: number, c: number) => Math.pow(sin, p) * (1 - 0.12 * Math.abs(c));
const setUv = (s: Shot, uv: number[], x: number, y: number) => { const [x0, x1, y0, y1] = s.b; uv.push((x - x0) / (x1 - x0), (y - y0) / (y1 - y0)); };
const geo = (pos: number[], uv: number[], fin: number[], idx: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };

function bodyGeometry(s: Shot, st: Style) {
  const NX = 60, NA = 32, pos: number[] = [], uv: number[] = [], idx: number[] = [], x0 = s.t[0][0], len = x0 + 0.52;
  for (let i = 0; i <= NX; i++) {
    const t = i / NX, x = x0 - (t < 0.15 ? Math.pow(t / 0.15, 1.8) * 0.15 : t) * len, q0 = section(s, st, x), cy = q0.cy, end = smooth(-0.535, -0.33, x), hh = i ? Math.max(q0.hh * (0.55 + 0.45 * smooth(-0.52, -0.46, x)), 0.002) : 0.0005, w = q0.w * end + 0.001;
    for (let j = 0; j <= NA; j++) { const an = (j / NA) * Math.PI * 2, c = Math.cos(an), q = Math.sin(an), y = cy + hh * c; pos.push(x, y, w * Math.sign(q) * lens(q0.p, Math.abs(q), c)); setUv(s, uv, x, cy + (y - cy) * 0.975); }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j, b = a + NA + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = geo(pos, uv, new Array((pos.length / 3) * 2).fill(0), idx), n = g.getAttribute('normal');
  for (let i = 0; i <= NX; i++) { const a = i * (NA + 1), b = a + NA, v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  // Ease the shading towards the flat fins along the rim so the two read as one skin.
  for (let i = 0; i <= NX; i++) for (let j = 0; j <= NA; j++) { const k = i * (NA + 1) + j, an = (j / NA) * Math.PI * 2, q = Math.sin(an), v = new THREE.Vector3(n.getX(k), n.getY(k), n.getZ(k)); v.y *= 0.45 + 0.55 * Math.min(1, Math.abs(q) * 1.5); v.z += Math.sign(q || 1) * 0.12; v.normalize(); n.setXYZ(k, v.x, v.y, v.z); }
  return g;
}
/** The whole cut-out as one supple sheet through the middle of the body. aFin.x grows with distance from the body. */
function sheetGeometry(s: Shot, st: Style) {
  const [x0, x1, y0, y1] = s.b, NU = Math.round(clamp((x1 - x0) * 40, 30, 80)), NV = Math.round(clamp((y1 - y0) * 36, 16, 64)), pos: number[] = [], uv: number[] = [], fin: number[] = [], idx: number[] = [];
  for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
    const x = lerp(x0, x1, i / NU), y = lerp(y0, y1, j / NV), X = clamp(x, -0.5, s.t[0][0]), dy = Math.max(y - curve(s.t, X), curve(s.d, X) - y, 0), dx = Math.max(-0.5 - x, 0), d = Math.hypot(dx, dy), w = smooth(0, 0.7, d) * 1.5 * st.flow * (x > 0.3 ? 0.4 : 1);
    pos.push(x, y, w * 0.045 * Math.sin(x * 11 + y * 15) + w * 0.03 * Math.sin(y * 31 - x * 7)); setUv(s, uv, x, y); fin.push(w, 0);
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const p = i * (NV + 1) + j, q = p + NV + 1; idx.push(p, q, p + 1, q, q + 1, p + 1); }
  return geo(pos, uv, fin, idx);
}
/** Half thickness of the body at a point of the side view. */
const skinZ = (s: Shot, st: Style, x: number, y: number) => { const q = section(s, st, x), c = clamp((y - q.cy) / q.hh, -0.97, 0.97); return q.w * lens(q.p, Math.sqrt(1 - c * c), c); };
/** Glossy, slightly bulging lenses over the photographed eyes. */
function eyeGeometry(s: Shot, st: Style) {
  const [x, y, r] = s.e, pos: number[] = [], uv: number[] = [], idx: number[] = [], R = 8, A = 28;
  for (const d of [-1, 1]) { const o = pos.length / 3; for (let i = 0; i <= R; i++) for (let j = 0; j <= A; j++) { const k = (i / R) * 1.08, an = (j / A) * Math.PI * 2, px = x + Math.cos(an) * r * k, py = y + Math.sin(an) * r * k; pos.push(px, py, d * (skinZ(s, st, px, py) + r * 0.34 * Math.sqrt(Math.max(0, 1.166 - k * k)) - r * 0.04)); setUv(s, uv, px, py); }
    for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) { const p = o + i * (A + 1) + j, q = p + A + 1; if (d > 0) idx.push(p, q, p + 1, q, q + 1, p + 1); else idx.push(p, p + 1, q, q, p + 1, q + 1); } }
  return geo(pos, uv, new Array((pos.length / 3) * 2).fill(0), idx);
}
/** Clear, always beating pectoral fins on both sides. */
function pectoralGeometry(s: Shot, st: Style) {
  const NU = 14, NV = 8, x = 0.2, a = curve(s.t, x), b = curve(s.d, x), hh = (a - b) / 2, y = (a + b) / 2 - hh * 0.38, L = 0.13 * st.pec[1], pos: number[] = [], uv: number[] = [], fin: number[] = [], idx: number[] = [], z = skinZ(s, st, x, y);
  for (const d of [-1, 1]) { const o = pos.length / 3; for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const u = i / NU, v = j / NV, an = lerp(0.35, -0.95, u), l = L * v * (0.72 + 0.28 * Math.sin(u * Math.PI)); pos.push(x - Math.cos(an) * l, y + Math.sin(an) * l + (0.5 - u) * 0.028, d * (z + v * 0.05)); uv.push(u * 0.55, v); fin.push(v * 0.08, d * v); }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const p = o + i * (NV + 1) + j, q = p + NV + 1; idx.push(p, q, p + 1, q, q + 1, p + 1); } }
  return geo(pos, uv, fin, idx);
}

/** Swimming: a travelling wave along the spine. iSwim = (phase, amplitude, bend, fin beat). */
const SWIM_PARS = 'attribute vec2 aFin; attribute vec4 iSwim;';
const SWIM = /* glsl */ `
{ float s = 0.5 - position.x; float s1 = min(s,1.); float env = 0.012 + 0.10*s1*s1 + 0.09*(s-s1);
  float ph = iSwim.x - s*4.6; float dz = env*iSwim.y*sin(ph) - iSwim.z*(s-0.2)*abs(s-0.2)*0.55;
  float slope = iSwim.y*(0.2*s*sin(ph) - env*4.6*cos(ph)) - iSwim.z*abs(s-0.2)*1.1;
  float c = cos(slope*.8), n = sin(slope*.8);
  transformed.x -= transformed.z*n*-1.; transformed.z = transformed.z*c + dz;
  transformed.z += aFin.x*(0.06*sin(iSwim.x*.55 - s*4.5 + position.y*5.) + 0.02*sin(iSwim.x*.9 - s*3. + position.y*9.));
  transformed.y += aFin.x*0.035*sin(iSwim.x*.45 - s*4.); transformed.x += aFin.x*0.02*sin(iSwim.x*.4+position.y*6.);
  float fl = aFin.y; transformed.z += fl*0.05*(1.+sin(iSwim.w)); transformed.x += abs(fl)*0.035*sin(iSwim.w+1.); }`;
const SWIM_N = /* glsl */ `{ float s = 0.5 - position.x; float ph = iSwim.x - s*4.6; float s1=min(s,1.); float env=0.012+0.10*s1*s1+0.09*(s-s1); float sl = iSwim.y*(0.2*s*sin(ph) - env*4.6*cos(ph)) - iSwim.z*abs(s-0.2)*1.1; objectNormal = normalize(vec3(objectNormal.x + objectNormal.z*sl, objectNormal.y, objectNormal.z - objectNormal.x*sl)); }`;
const swimmingDepth = (m: THREE.MeshDepthMaterial) => { m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SWIM_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWIM); }; m.customProgramCacheKey = () => 'swimd'; return m; };
export const swimDepth = swimmingDepth(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }));


const texL = new THREE.TextureLoader();
let rays: THREE.Texture;
const finRays = () => (rays ??= canvasTex(256, 128, (c) => { c.clearRect(0, 0, 256, 128); c.fillStyle = 'rgba(215,215,215,.34)'; c.fillRect(0, 0, 256, 128); for (let i = 0; i < 24; i++) { const x = (i + 0.5) * (256 / 24); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, 128); c.lineTo(x, 60); c.stroke(); c.lineWidth = 1; for (const d of [-3, -1, 1, 3]) { c.beginPath(); c.moveTo(x, 64); c.lineTo(x + d, 0); c.stroke(); } } const g = c.createLinearGradient(0, 128, 0, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.8, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,.95)'); c.globalCompositeOperation = 'destination-out'; c.fillStyle = g; c.fillRect(0, 0, 256, 128); }));

export type CreatureMesh = { parts: { geo: THREE.BufferGeometry; mat: THREE.Material; shadow: boolean; depth?: THREE.Material }[]; swim: boolean; ready: boolean; wait: Promise<void> };
const now = { ready: true, wait: Promise.resolve() };
const PEC_IN_PHOTO = new Set(['discus0', 'discus1', 'discus2', 'cory0', 'loach0']);
const PEC_TINT: Record<string, string> = { gold1: '#d8d0d0', angel1: '#d8d4cc' };
function fish(id: string, key: string): CreatureMesh {
  const s = SHOTS[key], st = STYLE[id], swimming = { vertPars: SWIM_PARS, vertNormal: SWIM_N, vert: SWIM }; let done = () => {}; const wait = new Promise<void>((r) => (done = r));
  const out: CreatureMesh = { swim: true, ready: false, wait, parts: [] }, map = texL.load(`fish/${key}.webp`, () => { out.ready = true; done(); }, undefined, () => done()); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16;
  const skin = patch(new THREE.MeshPhysicalMaterial({ map, bumpMap: map, bumpScale: st.bump ?? 1.2, roughness: st.rough ?? 0.38, metalness: st.metal ?? 0.2, clearcoat: 0.45, clearcoatRoughness: 0.22, iridescence: st.irid ?? 0, iridescenceIOR: 1.35, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 420 }), { key: 'fish' + (st.glow ?? 0), ...swimming, fragColor: 'if (diffuseColor.a < .3) discard; diffuseColor.a = 1.; diffuseColor.rgb *= 1.12;', fragNormal: 'normal = normalize(normal + (viewMatrix*vec4(0.,1.,0.,0.)).xyz*.3);',
    fragEmissive: st.glow ? `{ float hi = max(diffuseColor.b,diffuseColor.r), lo = min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b)); totalEmissiveRadiance += diffuseColor.rgb*(hi-lo)*(hi-lo)*${st.glow.toFixed(2)}; }` : '' });
  const fins = patch(new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, transparent: true, roughness: 0.62, alphaTest: 0.06 }), { key: 'fins', trans: 0.9, ...swimming, fragColor: 'diffuseColor.rgb *= 1.15;' });
  const eye = patch(new THREE.MeshPhysicalMaterial({ map, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03 }), { key: 'eye', ...swimming, fragColor: 'diffuseColor.a = 1.; diffuseColor.rgb *= 1.25;' });
  const pec = patch(new THREE.MeshStandardMaterial({ map: finRays(), color: PEC_TINT[key] ?? st.pec[0], side: THREE.DoubleSide, transparent: true, roughness: 0.4, alphaTest: 0.04, depthWrite: false }), { key: 'pec', trans: 0.9, ...swimming });
  out.parts = [{ geo: bodyGeometry(s, st), mat: skin, shadow: true }, { geo: eyeGeometry(s, st), mat: eye, shadow: false }, { geo: sheetGeometry(s, st), mat: fins, shadow: true, depth: swimmingDepth(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, map, alphaTest: 0.4 })) }, ...(PEC_IN_PHOTO.has(key) ? [] : [{ geo: pectoralGeometry(s, st), mat: pec, shadow: false }])];
  return out;
}
function withFin(g: THREE.BufferGeometry, col: THREE.Color, flut = 0) { const n = g.getAttribute('position').count; g.deleteAttribute('uv'); if (!g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => col.toArray()[i % 3]), 3)); g.setAttribute('aFin', new THREE.Float32BufferAttribute(Array.from({ length: n * 2 }, (_, i) => (i % 2 ? 0 : flut)), 2)); return g.index ? g.toNonIndexed() : g; }
function shrimp(col: string, op: number): CreatureMesh {
  const parts: THREE.BufferGeometry[] = [], c = new THREE.Color(col), d = c.clone().multiplyScalar(0.6), spine = (t: number) => new THREE.Vector3(0.42 - t * 0.86, 0.16 + 0.1 * Math.sin(t * 2.6) - (t > 0.72 ? (t - 0.72) * 0.55 : 0), 0);
  const N = 22, A = 14, pos: number[] = [], idx: number[] = [], cols: number[] = [], r = rng(4); for (let i = 0; i <= N; i++) { const t = i / N, p = spine(t), seg = t > 0.38 ? 1 + 0.07 * Math.sin(((t - 0.38) / 0.62) * 6 * Math.PI * 2) : 1, R = 0.088 * Math.pow(Math.sin(Math.PI * clamp(0.06 + t * 0.86)), 0.55) * (t > 0.4 ? 1 - (t - 0.4) * 0.75 : 1) * seg; for (let j = 0; j <= A; j++) { const a = (j / A) * 6.2832; pos.push(p.x, p.y + Math.cos(a) * R * 1.12, p.z + Math.sin(a) * R * 0.8); const k = 0.75 + r() * 0.5; cols.push(c.r * k, c.g * k, c.b * k); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setIndex(idx); g.computeVertexNormals(); parts.push(withFin(g, c));
  const rod = (a: THREE.Vector3, b: THREE.Vector3, w: number, k: THREE.Color, f = 0) => { const l = a.distanceTo(b), q = new THREE.CylinderGeometry(w * 0.5, w, l, 4); q.translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())).translate(a.x, a.y, a.z); parts.push(withFin(q, k, f)); };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) { const x = 0.26 - i * 0.075; rod(v(x, 0.11, s * 0.04), v(x + 0.03, 0.08, s * 0.13), 0.008, c); rod(v(x + 0.03, 0.08, s * 0.13), v(x + 0.045 - i * 0.02, 0, s * 0.16), 0.006, d); } for (let i = 0; i < 5; i++) rod(v(-0.02 - i * 0.075, 0.15, s * 0.025), v(-0.05 - i * 0.075, 0.07, s * 0.035), 0.012, c, 0.25); rod(v(0.42, 0.19, s * 0.02), v(0.78, 0.33, s * 0.16), 0.004, c, 0.3); rod(v(0.42, 0.18, s * 0.02), v(0.7, 0.1, s * 0.2), 0.003, c, 0.3); const e = new THREE.SphereGeometry(0.02, 8, 6); e.translate(0.39, 0.225, s * 0.052); parts.push(withFin(e, new THREE.Color(0.004, 0.004, 0.006))); for (const q of [0.4, 1]) { const f = new THREE.CircleGeometry(0.055, 8); f.scale(1.5, 0.6, 1).rotateX(1.2).rotateY(s * q * 0.5).translate(-0.5, 0.05, s * 0.03 * q); parts.push(withFin(f, c, 0.1)); } } rod(v(0.38, 0.23, 0), v(0.56, 0.255, 0), 0.014, c);
  const m = patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.25, clearcoat: 0.5, transparent: op < 1, opacity: op }), { key: 'shr', trans: 0.9, vertPars: SWIM_PARS, vertNormal: SWIM_N, vert: SWIM });
  return { swim: true, ...now, parts: [{ geo: mergeGeometries(parts)!, mat: m, shadow: true }] };
}
function snail(): CreatureMesh {
  const N = 110, A = 16, pos: number[] = [], col: number[] = [], idx: number[] = []; for (let i = 0; i <= N; i++) { const t = i / N, a = t * Math.PI * 2 * 2.6, k = Math.pow(t, 1.7), R = 0.29 * k + 0.004, cr = 0.255 * k, cx = Math.cos(a) * cr, cy = Math.sin(a) * cr; for (let j = 0; j <= A; j++) { const b = (j / A) * 6.2832; const rr = R * (0.92 + 0.08 * Math.cos(b * 2)); pos.push(cx + Math.cos(a) * Math.cos(b) * rr, 0.36 + cy + Math.sin(a) * Math.cos(b) * rr, (1 - k) * 0.22 + Math.sin(b) * rr * 0.9 - 0.04); const st = Math.sin(t * 95 + Math.sin(b * 3) * 1.3) > 0.1; const q = st ? [0.02, 0.018, 0.014] : [0.62, 0.42, 0.14]; col.push(...q); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); const foot = new THREE.SphereGeometry(0.3, 16, 8); foot.scale(1.45, 0.24, 0.72).translate(0.08, 0.05, 0); const fc = new THREE.Color(0.13, 0.11, 0.08), P = [withFin(g, fc), withFin(foot, fc)]; for (const s of [-1, 1]) { const q = new THREE.CylinderGeometry(0.008, 0.018, 0.24, 5); q.rotateZ(-1).rotateY(s * 0.4).translate(0.55, 0.13, s * 0.09); P.push(withFin(q, fc)); }
  return { swim: false, ...now, parts: [{ geo: mergeGeometries(P)!, mat: patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 0.6, side: THREE.DoubleSide }), { key: 'snl', vertPars: 'attribute vec2 aFin; attribute vec4 iSwim;' }), shadow: true }] };
}
const cache = new Map<string, CreatureMesh>();
const COUNT: Record<string, number> = {};
for (const k of Object.keys(SHOTS)) { const id = k.replace(/\d$/, ''); COUNT[id] = (COUNT[id] ?? 0) + 1; }
export const variants = (id: string) => COUNT[id] ?? (id === 'shrimp' ? 3 : 1);
export function creature(id: string, variant: number): CreatureMesh {
  const v = variant % variants(id), k = id + v; let c = cache.get(k); if (c) return c;
  c = id === 'shrimp' ? shrimp(['#d8200c', '#e8a010', '#1c50b8'][v], 1) : id === 'amano' ? shrimp('#a8a08c', 0.72) : id === 'nerite' ? snail() : fish(id, k); cache.set(k, c); return c;
}
