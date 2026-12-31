import * as THREE from 'three';
import { SOILS } from '../data/catalog';
import { LAYER_TANK, clamp, patch, rng } from './common';
import type { Dims } from './tank';

const NX = 144, NZ = 64, LV = 64, MAXH = 2.4;
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Height field of poured grains. Each cell remembers its top soil, each glass column its layers. */
export class Substrate {
  h = new Float32Array(NX * NZ); type = new Uint8Array(NX * NZ); layers = new Uint8Array(NX * LV); sideL = new Uint8Array(NZ * LV); sideR = new Uint8Array(NZ * LV);
  group = new THREE.Group(); surface!: THREE.Mesh; private skirt!: THREE.Mesh; grains!: THREE.InstancedMesh;
  private tTop; private tFront; private tL; private tR; private mat: THREE.MeshStandardMaterial; dims!: Dims; dirty = true; settling = 0; version = 0;
  constructor(scene: THREE.Scene) {
    const tex = (d: Uint8Array, w: number, h: number) => { const t = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, w, h, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.NearestFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
    this.tTop = tex(this.type, NX, NZ); this.tFront = tex(this.layers, NX, LV); this.tL = tex(this.sideL, NZ, LV); this.tR = tex(this.sideR, NZ, LV);
    const N = SOILS.length, cols = (k: number) => SOILS.map((s) => new THREE.Color(s.c[k]));
    this.mat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), {
      key: 'soil',
      uniforms: { tTop: { value: this.tTop }, tFront: { value: this.tFront }, tL: { value: this.tL }, tR: { value: this.tR }, sA: { value: cols(0) }, sB: { value: cols(1) }, sC: { value: cols(2) }, sP: { value: SOILS.map((s) => new THREE.Vector2(s.scale, s.rough)) } },
      vertPars: 'attribute float aFace; varying float vFace;', vert: 'vFace = aFace;',
      fragPars: /* glsl */ `
        varying float vFace; uniform sampler2D tTop,tFront,tL,tR; uniform vec3 sA[${N}],sB[${N}],sC[${N}]; uniform vec2 sP[${N}];
        vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
        int soilAt(vec3 w){ vec2 uv=w.xz/(uHalf*2.)+.5; float y=w.y/${MAXH.toFixed(1)}; float v;
          if(vFace<.5) v=texture2D(tTop,uv).r; else if(vFace<1.5) v=texture2D(tFront,vec2(uv.x,y)).r; else if(vFace<2.5) v=texture2D(tL,vec2(uv.y,y)).r; else v=texture2D(tR,vec2(uv.y,y)).r;
          if(v>.9) v=texture2D(tTop,uv).r; return clamp(int(v*255.+.5),0,${N - 1}); }
        vec3 gN; float gRough; float gEdge;
        vec3 grain(vec3 w){
          vec3 jit=vec3(sin(w.y*31.+w.z*17.)+sin(w.x*47.+w.z*23.),sin(w.x*29.+w.z*13.)+sin(w.x*61.+w.y*19.),sin(w.x*37.+w.y*11.)+sin(w.x*53.+w.z*7.))*.035; int s=soilAt(w+jit); float sc=sP[s].x; vec3 p=w*sc; vec3 ip=floor(p),f=p-ip; float d1=9.,d2=9.; vec3 c1=vec3(0.),id=vec3(0.);
          vec3 b=step(vec3(.5),f)*2.-1.;
          for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){ vec3 g=vec3(i,j,k); if(dot(g*b,vec3(1.))<-1.5) continue; vec3 o=h33(ip+g)*.8+.1; vec3 r=g+o-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;c1=r;id=ip+g;} else if(d<d2) d2=d; }
          vec3 r=h33(id+7.7); vec3 col=mix(sA[s],sB[s],r.x); col=mix(col,sC[s],smoothstep(.55,1.,r.y)*.85); col*=.75+.5*r.z;
          float px=length(fwidth(p)); float fade=smoothstep(1.3,.35,px); gEdge=mix(.62,smoothstep(.02,.32,sqrt(d2)-sqrt(d1))*.75+.25,fade);
          gN=-c1*1.5*fade; gRough=sP[s].y; col*=.85+.3*h33(floor(w*70.)).x; return mix(mix(sA[s],sB[s],.45)*.85,col,.35+.65*fade)*gEdge; }`,
      fragColor: 'diffuseColor.rgb = grain(vWPos);',
      fragNormal: `{ vec3 wn = inverseTransformDirection(normal, viewMatrix); vec3 g = gN - wn*dot(gN,wn); normal = normalize((viewMatrix*vec4(normalize(wn + g*1.25),0.)).xyz); }`,
      fragRough: 'roughnessFactor = gRough;',
    });
    scene.add(this.group);
  }
  get empty() { let s = 0; for (let i = 0; i < this.h.length; i += 7) s += this.h[i]; return s < 1; }
  build(d: Dims) {
    this.dims = d; this.group.clear();
    const g = new THREE.PlaneGeometry(d.W, d.D, NX - 1, NZ - 1).rotateX(-Math.PI / 2); g.setAttribute('aFace', new THREE.BufferAttribute(new Float32Array(NX * NZ), 1));
    this.surface = new THREE.Mesh(g, this.mat); this.surface.frustumCulled = false;
    // Skirt: front (1), left (2), right (3)
    const R = 6, cols = NX + NZ * 2, pos = new Float32Array(cols * R * 3), nor = new Float32Array(cols * R * 3), face = new Float32Array(cols * R), idx: number[] = [];
    for (let c = 0; c < cols; c++) for (let r = 0; r < R; r++) { const i = c * R + r, f = c < NX ? 1 : c < NX + NZ ? 2 : 3; face[i] = f; nor.set(f === 1 ? [0, 0, 1] : f === 2 ? [-1, 0, 0] : [1, 0, 0], i * 3); if (r < R - 1 && c !== NX - 1 && c !== NX + NZ - 1 && c !== cols - 1) { const a = i, b = i + R; if (f === 3) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1); } }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); sg.setAttribute('aFace', new THREE.BufferAttribute(face, 1)); sg.setIndex(idx);
    const sm = this.mat.clone(); sm.onBeforeCompile = this.mat.onBeforeCompile; sm.customProgramCacheKey = this.mat.customProgramCacheKey; sm.side = THREE.DoubleSide;
    this.skirt = new THREE.Mesh(sg, sm); this.skirt.frustumCulled = false;
    const gg = new THREE.IcosahedronGeometry(1, 1); const pa = gg.getAttribute('position'); const rr = rng(5); for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), k = 0.88 + 0.12 * Math.sin(x * 4 + y * 3 + z * 5); pa.setXYZ(i, x * k, y * k * 0.8, z * k); } gg.computeVertexNormals(); void rr;
    this.grains = new THREE.InstancedMesh(gg, patch(new THREE.MeshStandardMaterial({ roughness: 0.85 }), { key: 'grain' }), 9000); this.grains.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(27000), 3); this.grains.frustumCulled = false; this.grains.count = 0;
    for (const m of [this.surface, this.skirt, this.grains]) { m.receiveShadow = true; m.layers.enable(LAYER_TANK); this.group.add(m); }
    this.surface.castShadow = true; this.dirty = true;
  }
  private cell(x: number, z: number) { return [clamp((x / this.dims.W + 0.5) * (NX - 1), 0, NX - 1), clamp((z / this.dims.D + 0.5) * (NZ - 1), 0, NZ - 1)]; }
  height(x: number, z: number) {
    const [fx, fz] = this.cell(x, z), i = Math.min(NX - 2, fx | 0), j = Math.min(NZ - 2, fz | 0), u = fx - i, v = fz - j, h = this.h, k = j * NX + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + NX] * (1 - u) + h[k + NX + 1] * u) * v;
  }
  soil(x: number, z: number) { const [a, b] = this.cell(x, z); return SOILS[this.type[Math.round(b) * NX + Math.round(a)]] ?? SOILS[0]; }
  /** amount > 0 pours, < 0 digs */
  brush(x: number, z: number, radius: number, amount: number, soil: number, mode: 'pour' | 'dig' | 'smooth' = 'pour') {
    const [cx, cz] = this.cell(x, z), rx = (radius / this.dims.W) * NX, rz = (radius / this.dims.D) * NZ, maxH = Math.min(MAXH - 0.05, this.dims.H * 0.55);
    for (let j = Math.max(0, Math.ceil(cz - rz * 1.6)); j <= Math.min(NZ - 1, cz + rz * 1.6); j++) for (let i = Math.max(0, Math.ceil(cx - rx * 1.6)); i <= Math.min(NX - 1, cx + rx * 1.6); i++) {
      const d2 = ((i - cx) / rx) ** 2 + ((j - cz) / rz) ** 2, w = Math.exp(-d2 * 2.2), k = j * NX + i; if (w < 0.02) continue;
      if (mode === 'smooth') { const a = this.h, l = a[k - (i ? 1 : 0)], r = a[k + (i < NX - 1 ? 1 : 0)], u = a[k - (j ? NX : 0)], d = a[k + (j < NZ - 1 ? NX : 0)]; a[k] += ((l + r + u + d) / 4 - a[k]) * w * 0.8; }
      else { const n = 0.75 + Math.random() * 0.5; this.h[k] = clamp(this.h[k] + amount * w * n, 0, maxH); if (amount > 0 && (w > 0.35 || Math.random() < w * 0.5)) this.type[k] = soil; }
    }
    this.dirty = true; this.settling = 30;
  }
  /** Lays an even bed, slightly higher at the back. */
  fill(soil: number, front: number, back: number, seed = 1) {
    const r = rng(seed), p = [r() * 6, r() * 6, r() * 6];
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const u = i / NX, v = j / NZ, n = Math.sin(u * 7 + p[0]) * 0.05 + Math.sin(u * 15 + v * 4 + p[1]) * 0.025 + Math.sin(v * 9 + u * 3 + p[2]) * 0.03; const k = j * NX + i, nh = Math.max(0.05, front + (back - front) * (1 - v) ** 1.4 + n); if (nh > this.h[k]) { this.h[k] = nh; this.type[k] = soil; } }
    this.dirty = true; this.settling = 5;
  }
  clear() { this.h.fill(0); this.type.fill(0); this.layers.fill(0); this.sideL.fill(0); this.sideR.fill(0); this.dirty = true; }
  /** Slides grains down any slope steeper than the angle of repose. */
  private relax() {
    const { h, type } = this, dx = this.dims.W / (NX - 1), dz = this.dims.D / (NZ - 1); let moved = 0;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = j * NX + i;
      for (const [a, b] of DIRS) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= NX || y >= NZ) continue; const q = y * NX + x, lim = (a ? dx : dz) * 0.72, d = h[k] - h[q]; if (d > lim) { const m = (d - lim) * 0.28; h[k] -= m; h[q] += m; if (m > 0.004) type[q] = type[k]; moved += m; } } }
    return moved;
  }
  update() {
    if (this.settling > 0) { let m = 0; for (let i = 0; i < 3; i++) m += this.relax(); this.settling = m < 0.01 ? 0 : this.settling - 1; this.dirty = true; }
    if (!this.dirty) return false; this.dirty = false; this.version++;
    const { h, type, layers, dims } = this;
    const stamp = (L: Uint8Array, n: number, get: (i: number) => number) => { for (let i = 0; i < n; i++) { const k = get(i), top = Math.min(LV - 1, Math.floor((h[k] / MAXH) * LV)); for (let y = LV - 1; y > top + 1; y--) L[y * n + i] = 255; for (let y = 0; y <= top + 1 && y < LV; y++) if (L[y * n + i] === 255 || (y >= top && h[k] > 0.02)) L[y * n + i] = type[k]; } };
    stamp(layers, NX, (i) => (NZ - 1) * NX + i); stamp(this.sideL, NZ, (j) => j * NX); stamp(this.sideR, NZ, (j) => j * NX + NX - 1);
    this.tTop.needsUpdate = this.tFront.needsUpdate = this.tL.needsUpdate = this.tR.needsUpdate = true;
    const p = this.surface.geometry.getAttribute('position') as THREE.BufferAttribute, n = this.surface.geometry.getAttribute('normal') as THREE.BufferAttribute, dx = dims.W / (NX - 1), dz = dims.D / (NZ - 1);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = j * NX + i; p.setY(k, h[k] < 0.012 ? -0.05 : h[k]); const l = h[k - (i ? 1 : 0)], r = h[k + (i < NX - 1 ? 1 : 0)], u = h[k - (j ? NX : 0)], d = h[k + (j < NZ - 1 ? NX : 0)]; const nx = (l - r) / (2 * dx), nz = (u - d) / (2 * dz), q = 1 / Math.hypot(nx, 1, nz); n.setXYZ(k, nx * q, q, nz * q); }
    p.needsUpdate = n.needsUpdate = true;
    const sp = this.skirt.geometry.getAttribute('position') as THREE.BufferAttribute, R = 6;
    for (let c = 0; c < NX + NZ * 2; c++) for (let r = 0; r < R; r++) { let x, z, k; if (c < NX) { x = -dims.W / 2 + c * dx; z = dims.D / 2; k = (NZ - 1) * NX + c; } else if (c < NX + NZ) { const j = c - NX; x = -dims.W / 2; z = -dims.D / 2 + j * dz; k = j * NX; } else { const j = c - NX - NZ; x = dims.W / 2; z = -dims.D / 2 + j * dz; k = j * NX + NX - 1; } sp.setXYZ(c * R + r, x, (h[k] * r) / (R - 1), z); }
    sp.needsUpdate = true; this.scatter(); return true;
  }
  /** Real 3D grains on the surface give the bed a believable silhouette. */
  private scatter() {
    const r = rng(42), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color(), a = new THREE.Color(); let n = 0;
    for (let i = 0; i < 9000; i++) {
      const x = (r() - 0.5) * this.dims.W * 0.995, z = this.dims.D * (0.5 - r() ** 1.5 * 0.99) - 0.02, k0 = r(), k1 = r(), k2 = r(), k3 = r(), hh = this.height(x, z); if (hh < 0.03) continue;
      const S = this.soil(x, z); if (k0 > S.grains) continue; const sz = (0.42 / S.scale) * (0.6 + k1 * 0.7);
      e.set(k1 * 6, k2 * 6, k3 * 6); v.set(x, hh + sz * 0.25, z); s.setScalar(sz); m.compose(v, q.setFromEuler(e), s); this.grains.setMatrixAt(n, m); c.set(S.c[0]).lerp(a.set(S.c[1]), k2); if (k3 > 0.7) c.lerp(a.set(S.c[2]), 0.7); c.multiplyScalar(0.7 + k1 * 0.4); this.grains.setColorAt(n, c); n++;
    }
    this.grains.count = n; this.grains.instanceMatrix.needsUpdate = true; this.grains.instanceColor!.needsUpdate = true;
  }
  serialize() { const q = new Uint8Array(NX * NZ * 2); for (let i = 0; i < this.h.length; i++) { const v = Math.round((this.h[i] / MAXH) * 65535); q[i * 2] = v & 255; q[i * 2 + 1] = v >> 8; } return { h: b64(q), t: b64(this.type), f: b64(this.layers), l: b64(this.sideL), r: b64(this.sideR) }; }
  load(d: { h: string; t: string; f: string; l: string; r: string }) { const q = un64(d.h); for (let i = 0; i < this.h.length; i++) this.h[i] = ((q[i * 2] | (q[i * 2 + 1] << 8)) / 65535) * MAXH; this.type.set(un64(d.t)); this.layers.set(un64(d.f)); this.sideL.set(un64(d.l)); this.sideR.set(un64(d.r)); this.dirty = true; }
}
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const un64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
