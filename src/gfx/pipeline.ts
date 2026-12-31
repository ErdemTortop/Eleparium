import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { LAYER_TANK, U } from './common';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`;
const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });

/** Animated tileable caustics, rendered once per frame and sampled by every underwater material. */
export class Caustics {
  rt = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false,
  });
  private q = new FullScreenQuad(mat(/* glsl */ `
    varying vec2 vUv; uniform float uTime;
    float layer(vec2 uv, float t){
      vec2 p = mod(uv*6.28318, 6.28318) - 250.0; vec2 i = p; float c = 1.0;
      for(int n=0;n<5;n++){ float tt = t*(1.0-(3.5/float(n+1)));
        i = p + vec2(cos(tt-i.x)+sin(tt+i.y), sin(tt-i.y)+cos(tt+i.x));
        c += 1.0/length(vec2(p.x/(sin(i.x+tt)/.005), p.y/(cos(i.y+tt)/.005))); }
      c /= 5.0; c = 1.17 - pow(c,1.4); return pow(abs(c),7.0);
    }
    void main(){ float a = layer(vUv, uTime*0.55+23.), b = layer(vUv*2.+.37, uTime*0.4+7.);
      gl_FragColor = vec4(vec3(clamp(a*0.85+b*0.3,0.,3.)),1.); }`, { uTime: U.uTime }));
  render(r: THREE.WebGLRenderer) { r.setRenderTarget(this.rt); this.q.render(r); U.uCaustic.value = this.rt.texture; }
}

/** Planar mirror that renders only the tank interior. */
export class Mirror {
  rt: THREE.WebGLRenderTarget; cam = new THREE.PerspectiveCamera(); matrix = new THREE.Matrix4();
  constructor(public normal: THREE.Vector3, public point: THREE.Vector3, public scale: number) {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
    this.cam.layers.set(LAYER_TANK);
  }
  resize(w: number, h: number) { this.rt.setSize(Math.max(4, (w * this.scale) | 0), Math.max(4, (h * this.scale) | 0)); }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, hide: THREE.Object3D[]) {
    const n = this.normal, p = this.point;
    const refl = (v: THREE.Vector3) => v.addScaledVector(n, -2 * v.dot(n));
    const pos = cam.getWorldPosition(new THREE.Vector3()).sub(p); refl(pos).add(p);
    const dir = refl(cam.getWorldDirection(new THREE.Vector3()));
    const up = refl(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())));
    const c = this.cam; c.position.copy(pos); c.up.copy(up); c.lookAt(pos.clone().add(dir));
    c.near = cam.near; c.far = cam.far; c.updateMatrixWorld(); c.projectionMatrix.copy(cam.projectionMatrix);
    c.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const vis = hide.map((o) => o.visible); hide.forEach((o) => (o.visible = false));
    const bg = scene.background; scene.background = null;
    r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, c);
    scene.background = bg; hide.forEach((o, i) => (o.visible = vis[i]));
  }
}

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export class Pipeline {
  main!: THREE.WebGLRenderTarget; ao: THREE.WebGLRenderTarget; ao2: THREE.WebGLRenderTarget; mips: THREE.WebGLRenderTarget[] = [];
  private aoM; private blurM; private downM; private upM; private compM; private q = new FullScreenQuad();
  bloom = 0.55; shafts = 1;
  constructor(public r: THREE.WebGLRenderer, public cam: THREE.PerspectiveCamera) {
    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.ao = new THREE.WebGLRenderTarget(4, 4, half); this.ao2 = new THREE.WebGLRenderTarget(4, 4, half);
    for (let i = 0; i < 6; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, half));
    this.aoM = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tDepth, uCaustic; uniform mat4 uPI, uP, uCW; uniform vec3 uCam; uniform vec2 uRes, uHalf; uniform float uTime, uWaterY, uFrame; uniform vec4 uSpot;
      vec3 vpos(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = uPI*vec4(vec3(uv,d)*2.-1.,1.); return p.xyz/p.w; }
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
      void main(){
        vec3 p = vpos(vUv); vec2 e = 1./uRes;
        vec3 r1 = vpos(vUv+vec2(e.x,0.))-p, r2 = p-vpos(vUv-vec2(e.x,0.)), u1 = vpos(vUv+vec2(0.,e.y))-p, u2 = p-vpos(vUv-vec2(0.,e.y));
        vec3 dx = abs(r1.z)<abs(r2.z)?r1:r2, dy = abs(u1.z)<abs(u2.z)?u1:u2;
        vec3 n = normalize(cross(dx,dy));
        float j = ign(gl_FragCoord.xy), occ = 0.;
        const int N = 14; float rad = 0.55;
        for(int i=0;i<N;i++){ float a = (float(i)+j)/float(N); float th = a*float(N)*2.39996+j*6.283; float rr = rad*sqrt(a);
          vec3 s = p + vec3(cos(th),sin(th),0.)*rr; vec4 c = uP*vec4(s,1.); vec2 suv = c.xy/c.w*.5+.5;
          vec3 q = vpos(suv)-p; float d2 = dot(q,q); float nd = dot(q,n)/sqrt(d2+1e-5);
          occ += max(nd-0.12,0.)*smoothstep(rad*rad*2.2,0.,d2); }
        float ao = clamp(1.-occ/float(N)*2.6,0.,1.);
        // Light shafts: march the water volume and pick up caustics.
        vec3 wp = (uCW*vec4(p,1.)).xyz; vec3 rd = wp-uCam; float L = length(rd); rd/=L;
        vec3 bmin = vec3(-uHalf.x,0.,-uHalf.y), bmax = vec3(uHalf.x,uWaterY,uHalf.y);
        vec3 t0=(bmin-uCam)/rd,t1=(bmax-uCam)/rd; vec3 mn=min(t0,t1),mx=max(t0,t1);
        float a=max(max(max(mn.x,mn.y),mn.z),0.), b=min(min(min(mx.x,mx.y),mx.z),L); float g=0.;
        if(b>a && uWaterY>0.1){ const int S=14; float st=(b-a)/float(S);
          for(int i=0;i<S;i++){ vec3 w=uCam+rd*(a+(float(i)+j)*st); float dp=uWaterY-w.y; vec2 sp=(w.xz-uSpot.xy)/(uSpot.z*(0.4+0.12*dp));
            g += textureLod(uCaustic,w.xz*0.17+vec2(0.02,0.05)*dp,2.6).r*exp(-dp*0.42)*st*mix(1.,exp(-dot(sp,sp)*1.8),uSpot.w); } }
        gl_FragColor = vec4(ao,g,-p.z,1.);
      }`, { tDepth: { value: null }, uCaustic: U.uCaustic, uPI: { value: new THREE.Matrix4() }, uP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() },
      uRes: { value: new THREE.Vector2() }, uHalf: U.uHalf, uTime: U.uTime, uWaterY: U.uWaterY, uSpot: U.uSpot, uFrame: { value: 0 } });
    this.blurM = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D t; uniform vec2 d;
      void main(){ vec4 c=texture2D(t,vUv); vec2 s=c.rg; float w=1.;
        for(int i=-4;i<=4;i++){ if(i==0) continue; vec4 q=texture2D(t,vUv+d*float(i)); float k=exp(-abs(q.b-c.b)*5.)*exp(-float(i*i)*.08); s+=q.rg*k; w+=k; }
        gl_FragColor=vec4(s/w,c.b,1.); }`, { t: { value: null }, d: { value: new THREE.Vector2() } });
    this.downM = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D t; uniform vec2 e; uniform float first;
      vec3 f(vec2 o){ vec3 c=min(texture2D(t,vUv+o*e).rgb,vec3(24.)); if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.75,2.2,l); } return c; }
      void main(){ vec3 c=f(vec2(0.))*4.; c+=f(vec2(-1.,-1.))+f(vec2(1.,-1.))+f(vec2(-1.,1.))+f(vec2(1.,1.)); gl_FragColor=vec4(c/8.,1.); }`,
      { t: { value: null }, e: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.upM = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D t; uniform vec2 e;
      void main(){ vec3 c=vec3(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ float w=(x==0?2.:1.)*(y==0?2.:1.); c+=texture2D(t,vUv+vec2(x,y)*e).rgb*w; } gl_FragColor=vec4(c/16.*.85,1.); }`,
      { t: { value: null }, e: { value: new THREE.Vector2() } });
    this.upM.blending = THREE.AdditiveBlending;
    this.compM = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMain,tAO,tBloom; uniform float uBloom,uShafts,uTime,uAOOn; uniform vec3 uLightCol;
      vec3 aces(vec3 c){ const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777); const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
        c=A*c; vec3 a=c*(c+.0245786)-.000090537; vec3 b=c*(.983729*c+.432951)+.238081; return clamp(B*(a/b),0.,1.); }
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec3 c=texture2D(tMain,vUv).rgb; vec4 a=texture2D(tAO,vUv);
        float l=max(c.r,max(c.g,c.b)); c*=mix(mix(1.,a.r,.85),1.,max(smoothstep(1.,3.,l),1.-uAOOn));
        c+=uLightCol*a.g*.011*uShafts; c+=texture2D(tBloom,vUv).rgb*uBloom*.22;
        c=aces(c*1.12); float g=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(g),c,1.12),0.);
        vec2 q=vUv-.5; c*=1.-dot(q,q)*.42;
        c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
        c+=(h(gl_FragCoord.xy+fract(uTime)*91.)-.5)*.012; gl_FragColor=vec4(c,1.); }`,
      { tMain: { value: null }, tAO: { value: null }, tBloom: { value: null }, uBloom: { value: 0.5 }, uShafts: { value: 1 }, uAOOn: { value: 1 }, uTime: U.uTime, uLightCol: U.uLightCol });
  }
  resize(w: number, h: number, samples: number) {
    this.main?.dispose(); this.main?.depthTexture?.dispose();
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
    this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.ao.setSize(hw, hh); this.ao2.setSize(hw, hh);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  private pass(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) { this.q.material = m; this.r.setRenderTarget(target); this.q.render(this.r); }
  render(scene: THREE.Scene, out: THREE.WebGLRenderTarget | null = null) {
    const { r, cam, main } = this; const ac = r.autoClear;
    r.setRenderTarget(main); r.setClearColor(0x05040a, 1); r.clear(); r.render(scene, cam);
    r.autoClear = false;
    const a = this.aoM.uniforms;
    a.tDepth.value = main.depthTexture; a.uPI.value.copy(cam.projectionMatrixInverse); a.uP.value.copy(cam.projectionMatrix); a.uCW.value.copy(cam.matrixWorld); a.uCam.value.copy(cam.position); a.uRes.value.set(this.ao.width, this.ao.height);
    this.pass(this.aoM, this.ao);
    const b = this.blurM.uniforms;
    b.t.value = this.ao.texture; b.d.value.set(1 / this.ao.width, 0); this.pass(this.blurM, this.ao2);
    b.t.value = this.ao2.texture; b.d.value.set(0, 1 / this.ao.height); this.pass(this.blurM, this.ao);
    let src: THREE.WebGLRenderTarget = main; const d = this.downM.uniforms;
    this.mips.forEach((m, i) => { d.t.value = src.texture; d.e.value.set(1 / src.width, 1 / src.height); d.first.value = i ? 0 : 1; this.pass(this.downM, m); src = m; });
    const u = this.upM.uniforms;
    for (let i = this.mips.length - 1; i > 0; i--) { const s = this.mips[i]; u.t.value = s.texture; u.e.value.set(1 / s.width, 1 / s.height); this.pass(this.upM, this.mips[i - 1]); }
    const c = this.compM.uniforms; c.tMain.value = main.texture; c.tAO.value = this.ao.texture; c.tBloom.value = this.mips[0].texture; c.uBloom.value = this.bloom; c.uShafts.value = this.shafts;
    this.pass(this.compM, out);
    r.autoClear = ac;
  }
}
