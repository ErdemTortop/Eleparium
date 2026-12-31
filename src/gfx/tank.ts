import * as THREE from 'three';
import { LAYER_TANK, U, patch, canvasTex } from './common';
import type { Mirror } from './pipeline';
import { BACKDROPS } from '../data/catalog';

export type Dims = { W: number; H: number; D: number };
const NOISE = /* glsl */ `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.03+17.; a*=.5; } return s; }`;

/** Glass box, water surface, side reflections, backdrop, algae film, room and table. */
export class Tank {
  group = new THREE.Group();
  water!: THREE.Mesh; sides: THREE.Mesh[] = []; front!: THREE.Mesh; back!: THREE.Mesh; room: THREE.Mesh; table!: THREE.Mesh;
  algaeTex: THREE.DataTexture; roomU = { uDay: { value: 0 }, uGlow: { value: new THREE.Color() }, uTime: U.uTime, uDims: { value: new THREE.Vector3() } };
  backU = { uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uC: { value: new THREE.Color() }, uPat: { value: 0 }, uLit: { value: 1 } };
  waterU: Record<string, THREE.IUniform>; glassU: Record<string, THREE.IUniform>;
  constructor(public scene: THREE.Scene, public mirrors: { top: Mirror; left: Mirror; right: Mirror }, public algae: { w: number; h: number; data: Float32Array }) {
    this.algaeTex = new THREE.DataTexture(algae.data as Float32Array<ArrayBuffer>, algae.w, algae.h, THREE.RedFormat, THREE.FloatType);
    this.algaeTex.minFilter = this.algaeTex.magFilter = THREE.LinearFilter; this.algaeTex.needsUpdate = true;
    this.waterU = { ...U, tM: { value: mirrors.top.rt.texture }, mM: { value: mirrors.top.matrix }, uRipple: { value: 1 }, uPanel: { value: new THREE.Color() }, uBk: this.backU.uA };
    this.glassU = { ...U, tAlgae: { value: this.algaeTex }, uAlgaeCol: { value: new THREE.Color(0.12, 0.22, 0.05) }, uLit: { value: 1 } };
    this.room = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: this.roomU,
      vertexShader: `varying vec3 p; void main(){ p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `varying vec3 p; uniform float uDay; uniform vec3 uGlow; ${NOISE}
        float streak(vec2 q,float o,float len){ float c=cos(.49),s=sin(.49); q=mat2(c,-s,s,c)*q; float d=abs(q.y-o); return smoothstep(.0035,0.,d)*smoothstep(-len,len*.8,q.x)*smoothstep(len,len*.75,q.x); }
        void main(){ vec2 q=p.xy; vec3 c=mix(vec3(.0022,.002,.0045),vec3(.035,.036,.045),uDay);
          c+=vec3(.03,.008,.1)*.38*exp(-dot(q-vec2(-.42,.35),q-vec2(-.42,.35))*7.); c+=vec3(.11,.006,.055)*.3*exp(-dot(q-vec2(.55,-.18),q-vec2(.55,-.18))*8.);
          c+=uGlow*.022*exp(-dot(q*vec2(.8,1.2),q*vec2(.8,1.2))*3.);
          c+=(vec3(.3,.03,.18)*streak(q-vec2(.5,.1),.05,.25)+vec3(.12,.06,.4)*streak(q-vec2(-.55,.05),-.02,.3)+vec3(.12,.06,.4)*streak(q-vec2(.6,.12),-.03,.2))*.16;
          c=mix(vec3(.0012,.0011,.0026)+vec3(.01,.01,.013)*uDay,c,smoothstep(-.1,.22,p.y)); c*=.9+.2*fbm(q*9.); gl_FragColor=vec4(c,1.); }` }));
    scene.add(this.room, this.group);
  }
  build({ W, H, D }: Dims) {
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); this.group.clear();
    this.roomU.uDims.value.set(W, H, D); U.uHalf.value.set(W / 2, D / 2);
    const g = this.group, hw = W / 2, hd = D / 2;
    // Table
    this.table = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShaderMaterial({ uniforms: this.roomU,
      vertexShader: `varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
      fragmentShader: /* glsl */ `varying vec3 w; uniform float uDay; uniform vec3 uGlow,uDims; ${NOISE}
        void main(){ vec2 d=max(abs(w.xz)-uDims.xz*.5,0.); float r=length(d); float grain=fbm(vec2(w.x*.7,w.z*9.))*.7+fbm(vec2(w.x*3.,w.z*40.))*.3;
          vec3 base=mix(vec3(.006,.005,.009),vec3(.05,.045,.05),uDay)*(.6+.8*grain);
          vec3 V=normalize(cameraPosition-w); float f=.04+.5*pow(1.-max(V.y,0.),4.);
          vec3 c=base*(.25+.75*smoothstep(0.,1.6,r)); c+=uGlow*(.05*exp(-r*.9)*(.5+grain)+f*.10*exp(-r*.55)*step(0.,w.z));
          c=mix(vec3(.0012,.0011,.0026)+vec3(.01,.01,.013)*uDay,c,smoothstep(15.,3.,length(w.xz))); gl_FragColor=vec4(c,1.); }` }));
    this.table.rotation.x = -Math.PI / 2; this.table.position.y = -0.28; g.add(this.table);
    // Base plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 0.24, 0.24, D + 0.24), new THREE.MeshStandardMaterial({ color: 0x0b0a0e, roughness: 0.35, metalness: 0.4 }));
    plinth.position.y = -0.16; g.add(plinth);
    // Glass: thick green-tinted edges
    const edge = new THREE.MeshStandardMaterial({ color: 0x0c2a24, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.8, emissive: 0x0b4436, emissiveIntensity: 0.16 });
    const T = 0.055, box = (x: number, y: number, z: number, px: number, py: number, pz: number, m: THREE.Material = edge) => { const b = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m); b.position.set(px, py, pz); g.add(b); return b; };
    for (const sx of [-1, 1]) { for (const sz of [-1, 1]) box(T, H, T, sx * (hw + T / 2), H / 2, sz * (hd + T / 2)); box(T, 0.035, D, sx * (hw + T / 2), H, 0); box(T, 0.05, D, sx * (hw + T / 2), 0, 0); }
    for (const sz of [-1, 1]) { box(W + 2 * T, 0.035, T, 0, H, sz * (hd + T / 2)); box(W + 2 * T, 0.05, T, 0, 0, sz * (hd + T / 2)); }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), patch(new THREE.MeshStandardMaterial({ color: 0x15201f, roughness: 0.3 }), { key: 'floor' }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; floor.receiveShadow = true; floor.layers.enable(LAYER_TANK); g.add(floor);
    // Backdrop
    this.back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.ShaderMaterial({ uniforms: { ...U, ...this.backU, uH: { value: H } },
      vertexShader: `varying vec3 w; varying vec2 vUv; void main(){ vUv=uv; vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
      fragmentShader: /* glsl */ `varying vec3 w; varying vec2 vUv; uniform vec3 uA,uB,uC,uLightCol; uniform float uPat,uLit,uWaterY,uTime,uH; uniform sampler2D uCaustic; uniform vec4 uSpot; ${NOISE}
        void main(){ float y=vUv.y; vec3 c=mix(uC,uB,smoothstep(0.,.5,y)); c=mix(c,uA,smoothstep(.42,1.,y));
          if(uPat>.5&&uPat<1.5){ float r=fbm(w.xy*vec2(1.1,1.7)+3.); float k=abs(fbm(w.xy*2.6)-.5); c*=.35+1.1*r; c*=.55+.45*smoothstep(0.,.09,k); }
          if(uPat>1.5&&uPat<2.5){ float n=fbm(vec2(w.x*.9,w.y*.25)+7.); float s=smoothstep(.42,.75,n)*smoothstep(1.,.2,y); c*=1.-.62*s; }
          if(uPat>2.5){ vec2 q=w.xy*3.2; vec2 i=floor(q); float s=step(.93,h21(i))*smoothstep(.13,.0,length(fract(q)-.5)); c+=s*vec3(.8,.75,1.)*(.4+.6*sin(uTime*.7+h21(i)*40.)); }
          float spx=(w.x-uSpot.x)/(uSpot.z*1.2);
          float lit=uLit*(.42+.58*y)*mix(1.,exp(-spx*spx),uSpot.w); float ca=textureLod(uCaustic,w.xy*vec2(.12,.05),3.).r;
          c*=lit*(.9+.18*ca*step(w.y,uWaterY)); gl_FragColor=vec4(c+c*uLightCol*.12*uLit,1.); }` }));
    this.back.position.set(0, H / 2, -hd - 0.01); this.back.layers.enable(LAYER_TANK); g.add(this.back);
    // Water surface
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(W, D, 1, 1), new THREE.ShaderMaterial({ uniforms: this.waterU, side: THREE.DoubleSide, transparent: true,
      vertexShader: `varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
      fragmentShader: /* glsl */ `varying vec3 w; uniform sampler2D tM; uniform mat4 mM; uniform float uTime,uRipple; uniform vec3 uBk,uPanel,uFogCol,uLightCol; uniform vec2 uHalf; uniform vec4 uSpot;
        vec2 wave(vec2 p){ vec2 n=vec2(0.); float t=uTime; vec2 k[6]; k[0]=vec2(1.7,.6);k[1]=vec2(-1.1,2.1);k[2]=vec2(3.1,-1.9);k[3]=vec2(-4.3,-2.2);k[4]=vec2(6.1,4.7);k[5]=vec2(-8.3,5.9);
          for(int i=0;i<6;i++){ float l=length(k[i]); n+=k[i]/l*cos(dot(p,k[i])+t*sqrt(l)*1.5+float(i)*1.7)/pow(l,.55); } return n; }
        void main(){ vec2 n=wave(w.xz*1.5)*.055*(.35+uRipple); vec3 N=normalize(vec3(-n.x,1.,-n.y)); vec3 V=normalize(cameraPosition-w);
          vec4 c=mM*vec4(w+vec3(n.x,0.,n.y)*1.5,1.); vec2 uv=c.xy/c.w;
          if(cameraPosition.y<w.y){ vec4 r4=texture2D(tM,clamp(uv,.002,.998)); vec3 r=mix(uFogCol*.6+uBk*.25,r4.rgb,r4.a); float ct=dot(V,-N); float win=smoothstep(.55,.8,ct);
            float glint=pow(max(0.,1.-length(vec2(n.x*9.-.35,n.y*9.+.1))),3.);
            vec3 o=r*.92+uFogCol*.12; o=mix(o,uPanel*.35,win*.8); o+=uPanel*glint*.10; gl_FragColor=vec4(o,1.); }
          else { float f=.02+.98*pow(1.-max(dot(V,N),0.),5.); vec3 R=reflect(-V,N); float panel=smoothstep(.72,.97,R.y); gl_FragColor=vec4(uPanel*panel*.5*f*4.+vec3(.03,.035,.05)*f+uLightCol*.012,clamp(f*1.2+.1,0.,.85)); } }` }));
    this.water.rotation.x = -Math.PI / 2; this.water.renderOrder = 5; g.add(this.water);
    // Total internal reflection on the side panes
    this.sides = [];
    for (const s of [-1, 1]) {
      const m = s < 0 ? this.mirrors.left : this.mirrors.right; m.point.set(s * hw, 0, 0);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(D, H), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { tM: { value: m.rt.texture }, mM: { value: m.matrix }, uWaterY: U.uWaterY },
        vertexShader: `varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
        fragmentShader: /* glsl */ `varying vec3 w; uniform sampler2D tM; uniform mat4 mM; uniform float uWaterY; void main(){ vec4 c=mM*vec4(w,1.); vec3 V=normalize(cameraPosition-w);
          float f=smoothstep(1.,.25,abs(V.x)); float a=w.y<uWaterY?.25+.6*f:.12; vec4 t=texture2D(tM,c.xy/c.w); gl_FragColor=vec4(t.rgb*vec3(.72,.82,.84),a*t.a); }` }));
      p.position.set(s * (hw - 0.004), H / 2, 0); p.rotation.y = -s * Math.PI / 2; p.renderOrder = 4; this.sides.push(p); g.add(p);
    }
    // Front pane: algae film, sheen, waterline
    this.front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.glassU, uS: { value: new THREE.Vector2(W, H) } },
      vertexShader: `varying vec2 vUv; varying vec3 w; void main(){ vUv=uv; vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 w; uniform sampler2D tAlgae; uniform vec3 uAlgaeCol,uLightCol; uniform float uWaterY,uLit; uniform vec2 uS; ${NOISE}
        void main(){ vec2 p=vUv*uS; float a=texture2D(tAlgae,vUv).r; float n=fbm(p*3.1)*.65+fbm(p*13.)*.35; float f=smoothstep(1.-a*1.05,1.35-a*.6,n+.25*a)*step(w.y,uWaterY);
          float spots=smoothstep(.72,.8,vn(p*22.))*smoothstep(.25,.9,a); f=clamp(f*.75+spots*.35*step(w.y,uWaterY),0.,.88);
          vec3 c=uAlgaeCol*(.35+.9*n)*(.25+uLit); float al=f;
          float wl=smoothstep(.022,.0,abs(w.y-uWaterY))*step(.05,uWaterY); c=mix(c,uLightCol*.25+vec3(.03,.05,.05),wl*(1.-al)); al=max(al,wl*.55);
          float sh=smoothstep(.0,.5,vUv.x*.7+vUv.y*.6-.75)*.012; gl_FragColor=vec4(c+vec3(sh),max(al,sh)); }` }));
    this.front.position.set(0, H / 2, hd + 0.02); this.front.renderOrder = 10; g.add(this.front);
  }
  setLevel(y: number) {
    U.uWaterY.value = y; this.water.position.y = y; this.water.visible = y > 0.03;
    this.mirrors.top.point.set(0, y, 0);
  }
  setBackdrop(id: string) {
    const b = BACKDROPS.find((x) => x.id === id) ?? BACKDROPS[0];
    this.backU.uA.value.set(b.a); this.backU.uB.value.set(b.b); this.backU.uC.value.set(b.c); this.backU.uPat.value = b.pat;
  }
}

/** The lamp above the tank plus every light source in the scene. */
export class Lamp {
  group = new THREE.Group(); sun = new THREE.DirectionalLight(0xffffff, 3); fill = new THREE.DirectionalLight(0xffffff, 0.5); hemi = new THREE.HemisphereLight(0xffffff, 0x221a10, 0.6);
  panel = new THREE.MeshBasicMaterial({ color: 0xffffff }); private led: THREE.Texture;
  constructor(scene: THREE.Scene) {
    scene.add(this.group, this.sun, this.sun.target, this.fill, this.hemi);
    for (const l of [this.sun, this.fill, this.hemi]) l.layers.enable(LAYER_TANK);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.02; this.sun.shadow.radius = 3; this.sun.shadow.intensity = 0.86;
    this.sun.shadow.camera.layers.enable(LAYER_TANK);
    this.led = canvasTex(64, 64, (c) => { c.fillStyle = '#b9b6ae'; c.fillRect(0, 0, 64, 64); const g = c.createRadialGradient(32, 32, 4, 32, 32, 30); g.addColorStop(0, '#fff'); g.addColorStop(0.6, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
    this.led.wrapS = this.led.wrapT = THREE.RepeatWrapping; this.panel.map = this.led;
  }
  build({ W, H, D }: Dims, type: string) {
    this.group.clear(); const g = this.group;
    const metal = new THREE.MeshStandardMaterial({ color: 0x34343a, roughness: 0.38, metalness: 0.85 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    if (type === 'spot') {
      const y = H + 1.1; add(new THREE.CylinderGeometry(0.02, 0.02, 4, 8), metal, 0, y + 2.3, 0);
      add(new THREE.CylinderGeometry(0.16, 0.5, 0.75, 40, 1, true), Object.assign(metal.clone(), { side: THREE.DoubleSide }), 0, y, 0);
      const d = add(new THREE.CircleGeometry(0.4, 40), this.panel, 0, y - 0.25, 0); d.rotation.x = Math.PI / 2; this.led.repeat.set(5, 5);
    } else {
      const slim = type === 'slim', w = W * 0.86, d = slim ? 0.45 : type === 'pro' ? D * 0.5 : D * 0.36, y = H + 0.42, t = slim ? 0.08 : 0.16;
      add(new THREE.BoxGeometry(w, t, d), metal, 0, y, 0);
      const p = add(new THREE.PlaneGeometry(w * 0.95, d * 0.84), this.panel, 0, y - t / 2 - 0.004, 0); p.rotation.x = Math.PI / 2; this.led.repeat.set(Math.round(w * 6), Math.max(2, Math.round(d * 6)));
      for (const s of [-1, 1]) for (const z of [-1, 1]) { const l = add(new THREE.CylinderGeometry(0.018, 0.018, 0.75, 8), metal, s * (W / 2 - (W / 2 - w / 2) / 2), H + 0.2, z * d * 0.4); l.rotation.z = s * 0.95; }
    }
    const s = this.sun, c = s.shadow.camera; s.position.set(0.5, H + 6, 1.5); s.target.position.set(0, 0, -0.15); s.target.updateMatrixWorld();
    c.left = -W / 2 - 0.6; c.right = W / 2 + 0.6; c.top = D / 2 + 1.6; c.bottom = -D / 2 - 1.6; c.near = 0.5; c.far = H + 8.5; c.updateProjectionMatrix();
    this.fill.position.set(-2, H * 0.7, 8);
  }
}
