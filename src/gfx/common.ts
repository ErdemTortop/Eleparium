import * as THREE from 'three';

/** Everything inside the tank lives on this layer so mirror passes can skip the room. */
export const LAYER_TANK = 1;

/** Uniforms shared by every underwater material. */
export const U = {
  uTime: { value: 0 },
  uWaterY: { value: 4 },
  uHalf: { value: new THREE.Vector2(4.5, 2.25) },
  uCaustic: { value: null as THREE.Texture | null },
  uCausticAmt: { value: 1 },
  uFogCol: { value: new THREE.Color(0.02, 0.06, 0.07) },
  uFogDen: { value: 0.03 },
  uAbsorb: { value: new THREE.Vector3(0.05, 0.018, 0.014) },
  uFlow: { value: 1 },
  uLightCol: { value: new THREE.Color(1, 1, 1) },
  /** x, z, radius, amount: narrows the light to a cone. */
  uSpot: { value: new THREE.Vector4(0, 0, 2, 0) },
  uUV: { value: 0 },
};

export type PatchOpts = {
  /** Thin translucent surface: amount of light passing through from behind. */
  trans?: number;
  /** Vertex attribute `aSway` bends the mesh with the current. */
  sway?: boolean;
  /** Extra GLSL. */
  vertPars?: string; vertNormal?: string; vert?: string;
  fragPars?: string; fragColor?: string; fragNormal?: string; fragRough?: string; fragEmissive?: string;
  uniforms?: Record<string, THREE.IUniform>;
  key?: string;
};

const SWAY_PARS = /* glsl */ `
attribute float aSway;
uniform float uTime; uniform float uFlow;
vec3 swayOffset(vec3 wp, float w){
  float t = uTime;
  float a = sin(t*0.9 + wp.x*0.9 + wp.z*1.3) + 0.5*sin(t*1.7 + wp.x*2.1 - wp.z*0.7 + wp.y*1.4);
  float b = sin(t*0.7 + wp.z*1.1 + wp.x*0.4) + 0.5*sin(t*1.3 + wp.x*1.7 + wp.y*1.9);
  return vec3(a, -0.12*abs(a), b*0.6) * w * (0.035 + 0.03*uFlow);
}`;
const SWAY = /* glsl */ `
{
  mat4 mm = modelMatrix;
  #ifdef USE_INSTANCING
    mm = mm * instanceMatrix;
  #endif
  vec3 wp0 = (mm * vec4(transformed,1.)).xyz;
  vec3 off = swayOffset(wp0, aSway);
  float s2 = max(dot(mm[0].xyz,mm[0].xyz),1e-5);
  transformed += (transpose(mat3(mm)) * off) / s2;
}`;

export function patch<T extends THREE.Material>(mat: T, o: PatchOpts = {}): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, o.uniforms ?? {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${o.sway ? SWAY_PARS : 'uniform float uTime;'}\n${o.vertPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vertNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert ?? ''}\n${o.sway ? SWAY : ''}`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        { vec4 w4 = vec4(transformed,1.);
          #ifdef USE_INSTANCING
            w4 = instanceMatrix * w4;
          #endif
          vWPos = (modelMatrix * w4).xyz; }`);
    let f = sh.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWPos;
        uniform float uTime, uWaterY, uCausticAmt, uFogDen; uniform vec2 uHalf; uniform sampler2D uCaustic;
        uniform vec3 uFogCol, uAbsorb; uniform vec4 uSpot; uniform float uUV;
        ${o.fragPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.fragColor ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.fragNormal ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.fragRough ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.fragEmissive ?? ''}`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        {
          float under = smoothstep(0.02, -0.02, vWPos.y - uWaterY) * step(0.02, uWaterY);
          float depth = max(uWaterY - vWPos.y, 0.) * under;
          vec3 att = exp(-uAbsorb * depth * 1.6);
          vec2 cuv = vWPos.xz*0.17 + vec2(0.02,0.05)*depth;
          float lod = 0.6 + depth*0.35;
          float ca = textureLod(uCaustic, cuv, lod).r;
          float c = mix(1., 0.45 + ca*1.5, uCausticAmt*under*(1.-0.35*smoothstep(0.,5.,depth)));
          vec2 sp = (vWPos.xz-uSpot.xy)/(uSpot.z*(0.55+0.5*clamp(1.-vWPos.y/max(uHalf.x*0.5,1.),0.,1.)));
          c *= mix(1., exp(-dot(sp,sp)*1.6), uSpot.w);
          vec3 vivid = pow(diffuseColor.rgb, vec3(1.6));
          totalEmissiveRadiance += vivid*uUV*c;
          c *= exp(-depth*0.17);
          reflectedLight.directDiffuse *= att*c;
          reflectedLight.directSpecular *= att*c;
          float amb = mix(0.45, 1., smoothstep(0., 3.5, vWPos.y));
          reflectedLight.indirectDiffuse *= att*amb;
          reflectedLight.indirectSpecular *= mix(1., 0.55, under);
        }`)
      .replace('#include <opaque_fragment>', /* glsl */ `#include <opaque_fragment>
        {
          // Water between the eye and this fragment: absorb and scatter.
          vec3 ro = cameraPosition; vec3 rd = vWPos - ro; float L = length(rd); rd /= L;
          vec3 bmin = vec3(-uHalf.x,0.,-uHalf.y), bmax = vec3(uHalf.x,uWaterY,uHalf.y);
          vec3 t0 = (bmin-ro)/rd, t1 = (bmax-ro)/rd; vec3 mn = min(t0,t1), mx = max(t0,t1);
          float a = max(max(max(mn.x,mn.y),mn.z),0.), b = min(min(min(mx.x,mx.y),mx.z), L);
          float d = max(b-a,0.) * step(0.02,uWaterY);
          vec3 tr = exp(-(uAbsorb + uFogDen)*d);
          float h = clamp(vWPos.y/max(uWaterY,0.1),0.,1.);
          gl_FragColor.rgb = gl_FragColor.rgb*tr + uFogCol*(0.35+0.65*h)*(1.-exp(-uFogDen*2.2*d))*gl_FragColor.a;
          // One broken or blinding sample would bloom into a star.
          gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0., 24.);
          if (!(gl_FragColor.r + gl_FragColor.g + gl_FragColor.b < 100.)) gl_FragColor.rgb = vec3(0.);
        }`);
    if (o.trans) {
      f = f.replace('#include <lights_physical_pars_fragment>', /* glsl */ `#include <lights_physical_pars_fragment>
        void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 gp, const in vec3 gn, const in vec3 gv, const in vec3 gc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight){
          RE_Direct_Physical(directLight, gp, gn, gv, gc, material, reflectedLight);
          float back = saturate(-dot(gn, directLight.direction)*0.85+0.15);
          vec3 c = material.diffuseContribution;
          reflectedLight.directDiffuse += directLight.color * back * ${o.trans.toFixed(2)} * RECIPROCAL_PI * c * (0.6 + 1.1*c/(max(c.r,max(c.g,c.b))+0.02));
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Leaf`);
    }
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => (o.key ?? '') + (o.trans ?? 0) + (o.sway ? 's' : '');
  return mat;
}

/** Depth material for shadows of swaying plants. */
export const swayDepth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
swayDepth.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, U);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${SWAY_PARS}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
};

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d', { willReadFrequently: true })!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}
/** Turns a grey height canvas into a normal map. */
export function normalFrom(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, strength = 2) {
  const src = document.createElement('canvas'); src.width = w; src.height = h;
  const c = src.getContext('2d', { willReadFrequently: true })!; draw(c);
  const d = c.getImageData(0, 0, w, h).data;
  return canvasTex(w, h, (o) => {
    const im = o.createImageData(w, h);
    const H = (x: number, y: number) => d[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = 1 / Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      im.data[i] = (dx * l * 0.5 + 0.5) * 255; im.data[i + 1] = (dy * l * 0.5 + 0.5) * 255; im.data[i + 2] = (l * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
    }
    o.putImageData(im, 0, 0);
  }, false);
}
