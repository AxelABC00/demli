// The tray: every glass is one session. No state is kept here beyond what is needed to move smoothly.
import * as T from 'three';
import { HDRLoader } from './lib/HDRLoader.js';

export const MAX = 6;
const LAYOUT = {
  0: { r: 10, p: [] },
  1: { r: 8.6, p: [[0, 0]] },
  2: { r: 11.8, p: [[-5.1, 0.9], [5.1, -0.9]] },
  3: { r: 14.2, p: [[-7.2, 2.6], [0, -4.6], [7.2, 2.6]] },
  4: { r: 17, p: [[-9.8, 1.4], [-3.4, -7], [3.2, 5], [9.7, -3.8]] },
  5: { r: 18.6, p: [[-11.4, -2.4], [-5.6, 7.2], [0, -7.6], [5.6, 7.2], [11.4, -2.4]] },
  6: { r: 20.4, p: [[-13.2, 0.6], [-7.6, 9.4], [-4.4, -8.6], [2, 4], [6.6, -9.4], [12.4, 2.4]] },
};
const RIM = 8.1, STIR = 2.8, KNOCK = 3.6; // radians a second; seconds from one knocking to the next
const PROFILE = new T.CatmullRomCurve3([[1.72, 0.62], [2.3, 1.12], [2.6, 2.15], [2.36, 3.5], [1.94, 4.75], [1.95, 5.75], [2.28, 6.95], [2.7, RIM]].map(([x, y]) => new T.Vector3(x, y, 0))).getPoints(80);
const radius = (y) => { const i = Math.max(1, PROFILE.findIndex((p) => p.y >= y)); const a = PROFILE[i - 1], b = PROFILE[i]; return y >= RIM ? 2.7 : a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y); };
const WALL = 0.13, FLOOR = 0.78, N = 32;
const inner = Float32Array.from({ length: N }, (_, i) => radius(FLOOR + (RIM - FLOOR) * i / (N - 1)) - WALL);
const lathe = (pts, mat, seg = 128) => new T.Mesh(new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), seg), mat);
const mix = (a, b, k) => a + (b - a) * k;
const ease = (dt, speed) => 1 - Math.exp(-dt * speed);

function paint(w, h, f, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d', { willReadFrequently: true }), w, h);
  const t = new T.CanvasTexture(c); t.anisotropy = 16; if (srgb) t.colorSpace = T.SRGBColorSpace; return t;
}
/** Turns a painted height field into a normal map. */
function normals(size, strength, f) {
  return paint(size, size, (x, w) => {
    f(x, w);
    const src = x.getImageData(0, 0, w, w).data, out = x.createImageData(w, w), at = (i, j) => src[(((j + w) % w) * w + ((i + w) % w)) * 4];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const dx = (at(i - 1, j) - at(i + 1, j)) * strength / 255, dy = (at(i, j + 1) - at(i, j - 1)) * strength / 255, l = Math.hypot(dx, dy, 1), k = (j * w + i) * 4;
      out.data[k] = (dx / l * 0.5 + 0.5) * 255; out.data[k + 1] = (dy / l * 0.5 + 0.5) * 255; out.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; out.data[k + 3] = 255;
    }
    x.putImageData(out, 0, 0);
  }, false);
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function hammered(x, w) {
  seed = 7;
  const c = w / 2; x.fillStyle = '#909090'; x.fillRect(0, 0, w, w);
  // Planished with a round hammer: every cell is one blow, a shallow bowl meeting its neighbours in soft ridges.
  const im = x.getImageData(0, 0, w, w), q = im.data, n = 64, cell = w / n, px = Float32Array.from({ length: n * n * 2 }, () => rnd());
  for (let v = 0; v < w; v++) for (let u = 0; u < w; u++) {
    const r = Math.hypot(u - c, v - c) / c; if (r > 0.82) continue;
    const a = u / cell | 0, b = v / cell | 0; let d1 = 9, d2 = 9;
    for (let j = Math.max(0, b - 1); j <= Math.min(n - 1, b + 1); j++) for (let i = Math.max(0, a - 1); i <= Math.min(n - 1, a + 1); i++) { const k = (j * n + i) * 2, d = Math.hypot(u / cell - i - 0.2 - px[k] * 0.6, v / cell - j - 0.2 - px[k + 1] * 0.6); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    const h = 144 + (d1 * d1 * 0.9 - 0.25) * 62 * (1 - Math.exp(-(d2 - d1) * 9) * 0.15) * Math.min(1, (0.82 - r) * 26), k = (v * w + u) * 4; q[k] = q[k + 1] = q[k + 2] = h;
  }
  x.putImageData(im, 0, 0);
  // Chased border: two rings with a chain of tulips between them.
  x.translate(c, c); x.lineCap = 'round';
  for (const [r, l] of [[0.955, 5], [0.94, 2.5], [0.835, 2.5], [0.82, 5]]) { x.strokeStyle = 'rgba(20,20,20,.9)'; x.lineWidth = l * w / 2048; x.beginPath(); x.arc(0, 0, c * r, 0, 7); x.stroke(); }
  for (let i = 0; i < 44; i++) {
    x.save(); x.rotate(i * Math.PI / 22); x.translate(0, -c * 0.888); x.scale(w / 2048, w / 2048); x.strokeStyle = 'rgba(15,15,15,.92)'; x.lineWidth = 5;
    x.beginPath(); x.moveTo(0, 38); x.bezierCurveTo(-34, 18, -26, -14, -15, -38); x.quadraticCurveTo(-8, -20, 0, -42); x.quadraticCurveTo(8, -20, 15, -38); x.bezierCurveTo(26, -14, 34, 18, 0, 38); x.moveTo(0, 38); x.lineTo(0, 2); x.stroke();
    x.beginPath(); x.arc(73, 0, 6, 0, 7); x.stroke(); x.restore();
  }
}

const TEA_VERT = 'varying vec3 vP, vN, vW; void main(){ vP=position; vN=normal; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';
const TEA_FRAG = `
precision highp float;
uniform sampler2D env; uniform float turn, level, heat, stir, time, inner[${N}]; uniform vec3 eye, tray;
varying vec3 vP, vN, vW;
float rad(float y){ float k=clamp((y-${FLOOR.toFixed(2)})/${(RIM - FLOOR).toFixed(2)},0.,1.)*${(N - 1).toFixed(1)}; int i=int(k); return mix(inner[i], inner[min(i+1,${N - 1})], fract(k)); }
vec3 sky(vec3 d, float lod){ float a=atan(d.z,d.x)+turn; return min(textureLod(env, vec2(a*.15915494+.5, asin(clamp(d.y,-1.,1.))*.31830989+.5), lod).rgb, vec3(9.)); }
void main(){
  vec3 n=normalize(vN), v=normalize(vW-eye); bool top=vN.y>.9;
  if(top){ float q=length(vP.xz), a=atan(vP.z,vP.x);
    n.xz+=normalize(vP.xz+1e-4)*(.05*stir*q + .16*smoothstep(rad(level)-.22, rad(level), q));
    n.xz+=.028*stir*vec2(sin(a*2.-time*7.+q*4.),cos(a*3.-time*9.+q*3.)); n=normalize(n); }
  vec3 d=refract(v,n,1./1.33); if(dot(d,d)<.1) d=v;
  vec3 p=vP; float len=0.; const float S=.24;
  for(int i=0;i<26;i++){ p+=d*S; if(p.y<${FLOOR.toFixed(2)}||p.y>level||length(p.xz)>rad(p.y)) break; len+=S; }
  vec3 o=normalize(vec3(p.x,.0,p.z)); vec3 e=refract(d,-o,1.33); if(dot(e,e)<.1) e=reflect(d,-o);
  vec3 back;
  if(e.y<0.){ vec3 w=vW+(p-vP); float t=(w.y-.5)/max(-e.y,.02); float r=length((p.xz+e.xz*t)); back=mix(vec3(.86,.83,.78), tray, smoothstep(3.6,4.5,r))*min(vec3(1.05),.3+.5*sky(vec3(0.,1.,0.),7.)); }
  else back=min(sky(e,2.6),vec3(1.7));
  if(p.y<=${(FLOOR + 0.05).toFixed(2)}) back=vec3(.9,.87,.82)*min(vec3(1.),.35+.45*sky(vec3(0.,1.,0.),7.));
  vec3 sigma=mix(vec3(.62,1.5,2.9), vec3(.13,.86,2.7), heat);
  vec3 c=back*exp(-sigma*len);
  c+=mix(vec3(.030,.012,.005), vec3(.105,.016,.001), heat)*(1.-exp(-len*.55))*min(vec3(1.4),.5+.6*sky(normalize(vec3(-.5,.7,.4)),6.));
  float f=.02+.98*pow(1.-max(dot(-v,n),0.),5.);
  if(top) c=mix(c, sky(reflect(v,n), mix(3.5,.6,heat)), f*(heat>.5?1.:.8));
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const STEAM_FRAG = `
precision highp float; varying vec2 u; uniform float time; varying float amount, seed;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+17.; a*=.5; } return s; }
void main(){
  float y=u.y; vec2 p=vec2((u.x-.5)*2.,y);
  p.x+=(fbm(vec2(y*2.2-time*.32,seed))-.5)*1.5*y; p.x+=.16*y*sin(y*5.-time*.9+seed);
  float w=mix(.34,.62,y), d=exp(-pow(abs(p.x)/w,2.)*2.4);
  float k=fbm(vec2(p.x*2.6+seed, y*2.4-time*.42)+fbm(vec2(p.x*3.,y*3.-time*.5))*1.1);
  d*=smoothstep(.36,.82,k)*smoothstep(0.,.09,y)*pow(1.-y,1.35);
  float a=clamp(d*amount*1.15,0.,.62); gl_FragColor=vec4(vec3(.97,.975,.98)*a,a);
}`;

function spoonGeometry() {
  // Outline and depth along the length: bowl, neck, handle.
  const L = 7.9, A = 90, B = 14, pos = [], idx = [];
  const width = (t) => t < 0.235 ? 0.74 * Math.pow(Math.sin(Math.PI * Math.min(1, t / 0.235 * 0.93 + 0.03)), 0.62) : mix(0.13, 0.3, T.MathUtils.smoothstep(t, 0.3, 0.97)) * (t > 0.965 ? Math.sqrt(Math.max(0.02, 1 - ((t - 0.965) / 0.035) ** 2)) : 1);
  const deep = (t) => t < 0.235 ? 0.36 * Math.sin(Math.PI * t / 0.235) : 0;
  const bend = (t) => 0.3 * T.MathUtils.smoothstep(t, 0.12, 0.34) - 0.22 * T.MathUtils.smoothstep(t, 0.45, 1);
  for (const side of [1, -1]) for (let i = 0; i <= A; i++) for (let j = 0; j <= B; j++) {
    const t = i / A, u = j / B * 2 - 1, w = Math.max(width(t), t > 0.2 && t < 0.35 ? 0.125 : 0), th = 0.045 + (t > 0.2 ? 0.03 : 0);
    pos.push(u * w, t * L, bend(t) - deep(t) * (1 - u * u) + side * th * Math.sqrt(1 - u * u * 0.96));
  }
  const S = (A + 1) * (B + 1);
  for (let s = 0; s < 2; s++) for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) { const a = s * S + i * (B + 1) + j, b = a + B + 1; s ? idx.push(a, b, a + 1, b, b + 1, a + 1) : idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function cubeGeometry() {
  const g = new T.BoxGeometry(1, 0.78, 1, 10, 10, 10), p = g.attributes.position, v = new T.Vector3(), c = new T.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); c.set(T.MathUtils.clamp(v.x, -0.42, 0.42), T.MathUtils.clamp(v.y, -0.31, 0.31), T.MathUtils.clamp(v.z, -0.42, 0.42)); v.sub(c); if (v.length() > 0) v.setLength(0.08); v.add(c); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;
}

export const TRAYS = { copper: { color: 0xd98a5c, rough: 0.3, tint: [0.62, 0.3, 0.16] }, silver: { color: 0xd5d8dc, rough: 0.24, tint: [0.6, 0.61, 0.63] }, brass: { color: 0xe0b661, rough: 0.27, tint: [0.66, 0.47, 0.17] } };

export class Tray {
  constructor(canvas, { ratio = Math.min(devicePixelRatio, 2), look = {}, steam } = {}) {
    // Steam moves all the time and lies over everything else: on a sheet of its own it leaves the rest of the picture alone.
    if (steam) { this.mist = new T.Scene(); this.air = new T.WebGLRenderer({ canvas: steam, alpha: true, powerPreference: 'low-power' }); this.air.setPixelRatio(1); }
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    r.setPixelRatio(ratio); r.transmissionResolutionScale = 0.6; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(24, 1, 1, 400); this.glasses = new Map(); this.radius = LAYOUT[0].r; this.sway = 0;
    this.look = { metal: 0.92, env: 0.85, key: 2.6, exposure: 1.02, turn: 3.4, ...look };
    // On a transparent page three.js fills what glass sees behind it with half white, which looks like fog. Clear means clear.
    const clear = r.setClearColor.bind(r); r.setClearColor = (c, a) => (c === 0xffffff && a === 0.5 ? clear(0x000000, 0) : clear(c, a)); r.toneMappingExposure = this.look.exposure; this.eye = { value: this.cam.position }; this.trayTint = { value: new T.Vector3(...TRAYS.copper.tint) }; this.time = { value: 0 };
  }

  async load(hdr) {
    const tex = await new HDRLoader().loadAsync(hdr);
    tex.mapping = T.EquirectangularReflectionMapping; tex.wrapS = T.RepeatWrapping; tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter; tex.magFilter = T.LinearFilter; tex.needsUpdate = true;
    const pm = new T.PMREMGenerator(this.r); this.scene.environment = pm.fromEquirectangular(tex).texture; pm.dispose();
    this.turn = this.look.turn; this.scene.environmentRotation.set(0, this.turn, 0); this.scene.environmentIntensity = this.look.env; this.env = { value: tex };
    this.build();
  }

  build() {
    const key = this.key = new T.DirectionalLight(0xfff1dc, this.look.key); key.position.set(-20, 34, 12); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
    Object.assign(key.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 5, far: 90 }); this.scene.add(key);
    const nm = normals(1536, 7, hammered);
    const age = paint(1536, 1536, (x, w) => { hammered(x, w); x.setTransform(1, 0, 0, 1, 0, 0); const im = x.getImageData(0, 0, w, w), q = im.data; for (let i = 0; i < q.length; i += 4) { const k = Math.min(1, 0.42 + Math.max(0, (q[i] - 20) / 92) * 0.58); q[i] = 255 * k; q[i + 1] = 255 * Math.pow(k, 1.12); q[i + 2] = 255 * Math.pow(k, 1.2); q[i + 3] = 255; } x.putImageData(im, 0, 0); });
    const smudge = paint(512, 512, (x, w) => { x.fillStyle = '#8f8f8f'; x.fillRect(0, 0, w, w); for (let i = 0; i < 90; i++) { const u = rnd() * w, v = rnd() * w, r = 20 + rnd() * 90, g = x.createRadialGradient(u, v, 0, u, v, r), k = rnd() > 0.5 ? '255,255,255' : '60,60,60'; g.addColorStop(0, `rgba(${k},.16)`); g.addColorStop(1, `rgba(${k},0)`); x.fillStyle = g; x.fillRect(0, 0, w, w); } }, false);
    this.metal = new T.MeshPhysicalMaterial({ metalness: 1, color: TRAYS.copper.color, map: age, roughness: 0.62, roughnessMap: smudge, normalMap: nm, normalScale: new T.Vector2(0.4, 0.4), envMapIntensity: this.look.metal });
    this.edge = new T.MeshPhysicalMaterial({ metalness: 1, color: TRAYS.copper.color, roughness: 0.2, side: T.DoubleSide, envMapIntensity: this.look.metal * 1.3 });
    this.plate = new T.Group(); this.scene.add(this.plate);
    const floor = new T.Mesh(new T.CircleGeometry(1, 160), this.metal); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.plate.add(floor); this.floor = floor;
    this.wall = new T.Mesh(new T.BufferGeometry(), this.edge); this.wall.castShadow = this.wall.receiveShadow = true; this.plate.add(this.wall);
    const blob = paint(256, 256, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, w * 0.18, w / 2, w / 2, w / 2); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(0.55, 'rgba(0,0,0,.36)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
    this.blob = new T.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.75, toneMapped: false });
    this.under = new T.Mesh(new T.PlaneGeometry(1, 1), this.blob.clone()); this.under.material.opacity = 0.6; this.under.rotation.x = -Math.PI / 2; this.under.position.y = -0.6; this.scene.add(this.under);
    const cast = new T.Mesh(new T.PlaneGeometry(140, 140), new T.ShadowMaterial({ opacity: 0.3 })); cast.rotation.x = -Math.PI / 2; cast.position.y = -0.62; cast.receiveShadow = true; this.scene.add(cast);

    // Glass: one closed shell with a thick foot, so light bends at both faces.
    const shell = [[0, 0.02], [1.5, 0.02], [1.78, 0.08], [1.86, 0.24], [1.74, 0.45], ...PROFILE.map((p) => [p.x, p.y]), [2.69, RIM + 0.05], [2.635, RIM + 0.07], [2.58, RIM + 0.03], ...PROFILE.slice().reverse().filter((p) => p.y > FLOOR).map((p) => [p.x - WALL, p.y]), [1.45, FLOOR - 0.04], [0, FLOOR - 0.1]];
    this.g = {
      shell: new T.LatheGeometry(shell.map(([x, y]) => new T.Vector2(x, y)), 128), spoon: spoonGeometry(), cube: cubeGeometry(),
      saucer: new T.LatheGeometry([[0, 0.06], [2.2, 0.06], [2.3, 0], [2.55, 0], [2.7, 0.1], [4.15, 0.62], [4.36, 0.74], [4.4, 0.8], [4.34, 0.83], [4.1, 0.74], [2.75, 0.24], [2.2, 0.17], [2.05, 0.2], [0, 0.2]].map(([x, y]) => new T.Vector2(x, y)), 128),
      skin: new T.LatheGeometry([[1.79, 0.1], [1.86, 0.24], [1.74, 0.45], ...PROFILE.map((p) => [p.x, p.y])].map(([x, y]) => new T.Vector2(x + 0.012, y)), 160),
      steam: new T.PlaneGeometry(6.6, 11.5), gold: new T.TorusGeometry(2.655, 0.022, 8, 128), disc: new T.PlaneGeometry(1, 1),
    };
    const uv = this.g.saucer.attributes.uv, sp = this.g.saucer.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + sp.getX(i) / 8.9, 0.5 + sp.getZ(i) / 8.9);
    const china = paint(1024, 1024, (x, w) => {
      const c = w / 2; x.fillStyle = '#f7f4ee'; x.fillRect(0, 0, w, w); x.translate(c, c);
      const ring = (r, l, k) => { x.strokeStyle = k; x.lineWidth = l; x.beginPath(); x.arc(0, 0, c * r, 0, 7); x.stroke(); };
      ring(0.972, 13, '#b98a34'); ring(0.935, 4, '#a81824'); ring(0.655, 4, '#a81824'); ring(0.635, 2, '#b98a34');
      for (let i = 0; i < 20; i++) { x.save(); x.rotate(i * Math.PI / 10); x.translate(0, -c * 0.795); x.fillStyle = '#b01c28'; x.beginPath(); x.moveTo(0, -50); x.bezierCurveTo(40, -20, 30, 26, 0, 50); x.bezierCurveTo(-30, 26, -40, -20, 0, -50); x.fill(); x.fillStyle = '#f7f4ee'; x.beginPath(); x.moveTo(0, -27); x.bezierCurveTo(17, -8, 13, 12, 0, 28); x.bezierCurveTo(-13, 12, -17, -8, 0, -27); x.fill(); x.fillStyle = '#b98a34'; x.beginPath(); x.arc(0, 2, 5.5, 0, 7); x.fill(); x.rotate(Math.PI / 20); x.restore(); x.save(); x.rotate((i + 0.5) * Math.PI / 10); x.fillStyle = '#a81824'; x.beginPath(); x.arc(0, -c * 0.8, 6, 0, 7); x.fill(); x.restore(); }
    });
    const grain = normals(256, 2.2, (x, w) => { for (let i = 0; i < 5200; i++) { const k = 90 + rnd() * 150 | 0; x.fillStyle = `rgb(${k},${k},${k})`; x.fillRect(rnd() * w, rnd() * w, 3 + rnd() * 5, 3 + rnd() * 5); } });
    const glow = paint(256, 256, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); g.addColorStop(0, 'rgba(255,120,40,1)'); g.addColorStop(0.3, 'rgba(230,70,14,.55)'); g.addColorStop(1, 'rgba(180,30,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
    this.m = {
      glass: new T.MeshPhysicalMaterial({ transmission: 1, thickness: 0.22, ior: 1.5, roughness: 0, specularIntensity: 1, envMapIntensity: 0.9, attenuationColor: new T.Color(0xe9f5f2), attenuationDistance: 9 }),
      // Real glass reads by its edges: this thin layer carries the bright and dark lines of the silhouette.
      line: new T.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, vertexShader: 'varying vec3 n,w; void main(){ vec4 m=modelViewMatrix*instanceMatrix*vec4(position,1.); n=normalMatrix*mat3(instanceMatrix)*normal; w=-m.xyz; gl_Position=projectionMatrix*m; }',
        fragmentShader: `varying vec3 n,w; void main(){ vec3 N=normalize(n); float f=1.-abs(dot(N,normalize(w))); float hi=smoothstep(.62,.86,f)*(1.-smoothstep(.88,.97,f)), dk=smoothstep(.9,1.,f);
          float s=smoothstep(.075,.0,abs(N.x+.56))*.55+smoothstep(.03,.0,abs(N.x-.7))*.35; s*=step(0.,N.z)*smoothstep(-.4,.1,N.y+.35);
          float a=clamp(hi*.42+s,0.,.8); vec3 c=vec3(.96,.985,1.)*a; float b=dk*.55; gl_FragColor=vec4(c+vec3(.10,.13,.14)*b*(1.-a), a+b*(1.-a)); }` }),
      china: new T.MeshPhysicalMaterial({ map: china, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.85 }),
      steel: new T.MeshPhysicalMaterial({ metalness: 1, color: 0xf0f1f3, roughness: 0.2, envMapIntensity: 1.7 }),
      gold: new T.MeshStandardMaterial({ metalness: 1, color: 0xe7bd62, roughness: 0.2 }),
      sugar: new T.MeshPhysicalMaterial({ color: 0xf3f0e8, roughness: 0.8, normalMap: grain, normalScale: new T.Vector2(0.7, 0.7), sheen: 0.5, sheenRoughness: 0.4 }),
      glow: new T.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0.34 }),
    };
    const SU = 'varying vec2 u; varying float amount, seed; attribute vec2 puff; void main(){ u=uv; amount=puff.x; seed=puff.y; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }';
    this.puff = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 2); this.g.steam.setAttribute('puff', this.puff);
    this.m.steam = new T.ShaderMaterial({ uniforms: { time: this.time }, transparent: true, depthWrite: false, premultipliedAlpha: true, vertexShader: SU, fragmentShader: STEAM_FRAG });
    // What every glass has alike is drawn for all of them in one go: asking the graphics card is what costs the processor, not the drawing.
    const row = (name, geometry, material, { n = MAX * 2, order = 0, cast = false, catches = false, scene = this.scene } = {}) => { const m = new T.InstancedMesh(geometry, material, n); m.count = 0; m.frustumCulled = false; m.renderOrder = order; m.castShadow = cast; m.receiveShadow = catches; scene.add(m); return [name, m]; };
    const { g, m } = this; this.rows = Object.fromEntries([row('shade', g.disc, this.blob), row('saucer', g.saucer, m.china, { cast: true, catches: true }), row('glow', g.disc, m.glow, { order: 1 }), row('glass', g.shell, m.glass), row('line', g.skin, m.line, { order: 3 }), row('gold', g.gold, m.gold), row('spoon', g.spoon, m.steel, { cast: true }), row('sugar', g.cube, m.sugar, { n: MAX * 8, cast: true, catches: true }), row('steam', g.steam, m.steam, { order: 5, scene: this.mist ?? this.scene })]);
    // On its own sheet the steam still has to pass behind the glasses in front of it.
    if (this.mist) { const solid = new T.MeshBasicMaterial({ colorWrite: false }); this.front = [['glass', g.shell], ['spoon', g.spoon]].map(([k, shape]) => { const [, x] = row(k, shape, solid, { scene: this.mist }); x.instanceMatrix = this.rows[k].instanceMatrix; return [k, x]; }); }
    this.shape(this.radius);
  }

  setTray(name) { const t = TRAYS[name] ?? TRAYS.copper; this.metal.color.set(t.color); this.edge.color.set(t.color); this.edge.roughness = t.rough * 0.7; this.trayTint.value.set(...t.tint); this.dirty = true; }

  shape(r) {
    this.radius = r; this.floor.scale.setScalar(r); this.wall.geometry.dispose();
    this.wall.geometry = new T.LatheGeometry([[r - 0.05, 0], [r + 0.35, 0.1], [r + 0.72, 0.5], [r + 0.98, 1.15], [r + 1.2, 1.5], [r + 1.42, 1.62], [r + 1.6, 1.56], [r + 1.66, 1.42], [r + 1.5, 1.36], [r + 1.22, 1.2], [r + 0.95, 0.5], [r + 0.5, -0.25], [r - 0.4, -0.35], [0, -0.35]].map(([x, y]) => new T.Vector2(x, y)), 220);
    this.under.scale.setScalar(r * 2.75);
    // Frame the tray, leaving air above it for the steam.
    this.plate.visible = !this.folded; this.under.visible = !this.folded;
    const a = this.cam.aspect, half = Math.tan(T.MathUtils.degToRad(12)), d = this.folded ? 7.6 / half / Math.min(1, a) : Math.max((r + 2) / (half * a), (r * 0.62 + 5.4) / half) * 1.02; this.dist = d;
  }

  /** Folded, the tray is put away and one glass stays out. */
  fold(on) { this.folded = on; if (on) for (const g of this.glasses.values()) this.drop(g); this.placed = false; }

  drop(g) { this.scene.remove(g.G); g.liquid.geometry.dispose(); g.liquid.material.dispose(); g.stream?.geometry.dispose(); g.stream?.material.dispose(); this.glasses.delete(g.id); this.dirty = true; }

  size(w, h) { this.w = w; this.h = h; this.r.setSize(w, h, false); this.air?.setSize(w, h, false); this.dirty = true; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.floor) this.shape(this.radius); }

  pour(id) {
    const G = new T.Group(), body = new T.Group(); body.position.y = 0.2; G.add(body);
    // Only where each part stands: rows() draws them.
    const part = (name, to = G) => { const o = new T.Object3D(); o.name = name; to.add(o); return o; };
    const shade = part('shade'), glow = part('glow'), steam = part('steam'), spoon = part('spoon', body), gold = part('gold', body); part('saucer'); part('glass', body); part('line', body);
    shade.rotation.x = -Math.PI / 2; shade.scale.setScalar(12.4); shade.position.y = 0.012;
    glow.rotation.x = -Math.PI / 2; glow.rotation.z = -0.5; glow.scale.set(6.4, 4.2, 1); glow.position.set(2.3, 0.86, -1.1); gold.rotation.x = Math.PI / 2; gold.position.y = RIM - 0.2;
    const u = { env: this.env, turn: { value: -this.turn }, level: { value: 5 }, heat: { value: 1 }, stir: { value: 0 }, time: this.time, inner: { value: inner }, eye: this.eye, tray: this.trayTint };
    const liquid = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ uniforms: u, vertexShader: TEA_VERT, fragmentShader: TEA_FRAG })); liquid.castShadow = true; body.add(liquid);
    const su = { amount: { value: 0 }, seed: { value: Math.random() * 40 } };
    this.scene.add(G); this.dirty = true;
    return { id, G, body, liquid, spoon, steam, glow, u, su, sugar: [], level: 0, at: 0, heat: 0, stir: 0, born: 0, phase: Math.random() * 6 };
  }

  /** sessions: [{id, state: 'working'|'asking'|'done', heat 0..1, room 0..1, agents}] */
  set(sessions) {
    const list = sessions.slice(0, MAX), plan = LAYOUT[list.length]; this.goal = plan.r;
    if (!this.placed) { this.shape(plan.r); this.placed = true; }
    const seen = new Set();
    list.forEach((s, i) => {
      seen.add(s.id); let g = this.glasses.get(s.id);
      if (!g) { g = this.pour(s.id); this.glasses.set(s.id, g); g.G.position.set(plan.p[i][0], 0, plan.p[i][1]); g.G.scale.setScalar(0.001); }
      g.s = s; g.gone = false; g.goal = plan.p[i];
      const n = Math.min(4, s.agents ?? 0);
      if (g.sugar.length !== n) this.dirty = true;
      while (g.sugar.length < n) { const k = g.sugar.length, c = new T.Object3D(); c.name = 'sugar'; const a = 2.75 + k * 0.42; c.position.set(Math.cos(a) * 3.25, 0.82, Math.sin(a) * 3.25); c.rotation.set(0.1, 0.4 + k * 1.3, 0.12); c.scale.setScalar(0.9); g.G.add(c); g.sugar.push(c); }
      while (g.sugar.length > n) g.G.remove(g.sugar.pop());
    });
    for (const g of this.glasses.values()) if (!seen.has(g.id) && g.tip === undefined) g.gone = true;
  }

  /** Tips the glass over the edge of the tray until it is empty; resolves when it has left. */
  empty(id) { const g = this.glasses.get(id); if (!g) return Promise.resolve(); g.tip = 0; return new Promise((done) => { g.done = done; }); }

  tipping(g, dt) {
    g.tip += dt; const t = g.tip, S = T.MathUtils.smoothstep, side = g.goal[0] >= 0 ? 1 : -1, lift = S(t, 0, 0.45), out = S(t, 0.1, 0.75), lean = S(t, 0.55, 1.35) * (1 - S(t, 1.9, 2.4));
    g.body.position.set(side * out * Math.max(0, this.radius - 1.4 - Math.abs(g.goal[0])), 0.2 + lift * 4.2, 0); g.body.rotation.z = -side * lean * 1.75; g.spoon.visible = t < 0.25;
    g.level = Math.max(0, (g.full ??= g.level) * (1 - S(t, 0.8, 1.5))); g.steam.visible = false; g.shine *= 0.9;
    const flow = S(t, 0.82, 0.95) * (1 - S(t, 1.45, 1.75));
    if (!g.stream) { g.stream = new T.Mesh(new T.CylinderGeometry(0.2, 0.09, 1, 20, 1), new T.MeshPhysicalMaterial({ color: 0xb02a05, roughness: 0.05, transparent: true, opacity: 0.88, envMapIntensity: 1.4 })); g.G.add(g.stream); }
    const lip = new T.Vector3(side * 2.5, RIM - 0.1, 0).applyEuler(g.body.rotation).add(g.body.position), fall = 15 * S(t, 0.82, 1.15); g.stream.visible = flow > 0.01; g.stream.scale.set(flow, Math.max(0.01, fall), flow); g.stream.position.set(lip.x + side * 0.1, lip.y - fall / 2, lip.z);
    if (t > 2.3) { g.gone = true; g.done?.(); g.done = null; }
  }

  fill(g, h) {
    if (Math.abs(h - g.at) < 0.004) return; g.at = h; g.u.level.value = h;
    const pts = [[0.001, FLOOR]]; for (let i = 0; i <= 40; i++) { const y = FLOOR + (h - FLOOR) * i / 40; pts.push([radius(y) - WALL - 0.006, y]); }
    // Side and surface in one piece; the shader tells them apart by which way they face.
    const side = new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), 72), top = new T.CircleGeometry(radius(h) - WALL - 0.006, 72), one = new T.BufferGeometry(), shift = side.attributes.position.count; top.rotateX(-Math.PI / 2); top.translate(0, h, 0);
    for (const k of ['position', 'normal']) one.setAttribute(k, new T.Float32BufferAttribute([...side.attributes[k].array, ...top.attributes[k].array], 3)); one.setIndex([...side.index.array, ...Array.from(top.index.array, (i) => i + shift)]);
    g.liquid.geometry.dispose(); g.liquid.geometry = one;
  }

  /** Where the spoon belongs: stirring, knocking on the glass, or laid on the saucer. */
  pose(g, t) {
    const s = g.s.state, foot = new T.Vector3(), tip = new T.Vector3(), z = new T.Vector3(0, 0, 1);
    if (s === 'done') { foot.set(-2.2, 1.12, 3.28); tip.set(4.9, 1.2, 1.7); z.set(0, 1, 0); }
    else if (s === 'working') { const a = t * STIR + g.phase; foot.set(Math.cos(a) * 0.8 - 0.1, 1.3, Math.sin(a) * 0.8); tip.set(1.75 + Math.cos(a) * 0.22, 8.3, -0.55 + Math.sin(a) * 0.22); }
    else { const k = (t + g.phase) % KNOCK, tap = k < 0.84 ? Math.abs(Math.sin(k * Math.PI / 0.28)) * (1 - k * 0.7) : 0; foot.set(-0.9, 1.2, 0.3); tip.set(2.3 - tap * 0.75, 8, -0.7 + tap * 0.2); }
    const y = tip.sub(foot).normalize(), x = new T.Vector3().crossVectors(y, z).normalize(); z.crossVectors(x, y);
    return { p: foot, q: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z)) };
  }

  /** Follows its place exactly, and is lifted over the rim when that place changes. */
  spoonTo(g, t, dt) {
    const to = this.pose(g, t);
    if (g.was !== g.s.state) { if (g.was) { g.from = { p: g.spoon.position.clone(), q: g.spoon.quaternion.clone() }; g.carry = 0; } g.was = g.s.state; }
    if (g.carry !== undefined && g.carry < 1) {
      g.carry = Math.min(1, g.carry + dt / 1.1); const e = T.MathUtils.smootherstep(g.carry, 0, 1), side = T.MathUtils.smoothstep(g.carry, 0.3, 0.75), up = Math.sin(Math.PI * g.carry) ** 0.7 * 8.6;
      g.spoon.position.lerpVectors(g.from.p, to.p, side); g.spoon.position.y = mix(g.from.p.y, to.p.y, e) + up; g.spoon.quaternion.slerpQuaternions(g.from.q, to.q, side);
    } else { g.spoon.position.copy(to.p); g.spoon.quaternion.copy(to.q); }
  }

  /** Returns true while something still moves. */
  draw(t, dt) {
    this.time.value = t; const k = ease(dt, 5);
    if (Math.abs((this.goal ?? this.radius) - this.radius) > 0.01) this.shape(mix(this.radius, this.goal, ease(dt, 3)));
    let alive = false, moving = Math.abs((this.goal ?? this.radius) - this.radius) > 0.01;
    for (const g of this.glasses.values()) {
      const s = g.s; g.born = mix(g.born, g.gone ? 0 : 1, ease(dt, g.gone ? 9 : 6));
      if (g.gone && g.born < 0.02) { this.drop(g); continue; }
      g.G.scale.setScalar(Math.max(0.001, g.born)); g.G.position.x = mix(g.G.position.x, g.goal[0], k); g.G.position.z = mix(g.G.position.z, g.goal[1], k);
      if (g.tip === undefined) g.level = mix(g.level, s.room, ease(dt, 2)); g.heat = mix(g.heat, s.heat, ease(dt, 2)); g.stir = mix(g.stir, s.state === 'working' ? 1 : 0, ease(dt, 3));
      if (g.tip !== undefined) this.tipping(g, dt);
      this.fill(g, FLOOR + 0.35 + g.level * 5.95); const warm = T.MathUtils.smoothstep(g.heat, 0, 0.12); g.u.heat.value = warm; g.u.stir.value = g.stir;
      this.spoonTo(g, t, dt);
      g.su.amount.value = warm * mix(0.3, 1, g.heat); g.steam.position.set(0, g.at + 5.7, 0); g.steam.visible = g.heat > 0.01 && g.tip === undefined; g.steam.quaternion.setFromEuler(new T.Euler(0, Math.atan2(this.cam.position.x - g.G.position.x, this.cam.position.z - g.G.position.z), 0)); g.shine = warm;
      if (g.hover !== undefined && g.tip === undefined) g.body.position.y = 0.2 + (g.lift = mix(g.lift ?? 0, g.hover ? 0.35 : 0, ease(dt, 10)));
      moving ||= g.born < 0.99 || g.tip !== undefined || Math.hypot(g.goal[0] - g.G.position.x, g.goal[1] - g.G.position.z) > 0.02;
      alive ||= g.tip !== undefined || g.carry < 1 || g.lift > 0.01 || s.state !== 'done' || g.heat > 0.01 || g.born < 0.99;
    }
    const tipping = [...this.glasses.values()].some((g) => g.tip !== undefined); this.back = mix(this.back ?? 1, tipping ? 1.24 : 1, ease(dt, 4)); this.moving = moving ||= Math.abs(this.back - 1) > 0.002; alive ||= moving;
    const e = 0.62, y = Math.sin(e) * this.dist * this.back, z = Math.cos(e) * this.dist * this.back; this.cam.position.set(Math.sin(this.sway) * z, y, Math.cos(this.sway) * z); this.cam.lookAt(0, this.folded ? 5 : 2.9 + this.radius * 0.02, 0); this.cam.updateMatrixWorld();
    const all = [...this.glasses.values()], taps = all.some((g) => g.s.state === 'asking' && (t + g.phase) % KNOCK < 0.9), stirs = all.some((g) => g.s.state === 'working');
    // quick: the eye follows it. busy: something besides the steam moves.
    this.quick = moving || taps || all.some((g) => g.carry < 1 || Math.abs((g.lift ?? 0) - (g.hover ? 0.35 : 0)) > 0.01); this.busy = this.quick || stirs; this.moving = moving; this.tick = (this.tick ?? 0) + 1;
    if (this.view) { this.cam.position.set(...this.view.from); this.cam.lookAt(...this.view.to); this.cam.updateMatrixWorld(); }
    this.rowsUp(all);
    // The picture is drawn again only when something in it moved; every few seconds anyway, for what cannot be seen from here.
    const now = [...this.cam.position, ...this.cam.quaternion, ...all.flatMap((g) => [g.at, g.u.heat.value * 0.2, g.stir])], same = now.length === this.seen?.length && now.every((v, i) => Math.abs(v - this.seen[i]) < 0.004);
    if (this.busy || this.dirty || !same || !this.mist || this.tick < 8 || t - this.last > 4) {
      this.r.shadowMap.autoUpdate = false; if (moving || this.dirty || this.tick < 8 || this.tick % 3 === 0 || !this.busy) this.r.shadowMap.needsUpdate = true;
      this.r.render(this.scene, this.cam); this.seen = now; this.last = t; this.dirty = false;
    }
    if (this.mist && (this.rows.steam.count || this.steamed) && (moving || !this.busy || this.tick % 2)) { this.steamed = this.rows.steam.count > 0; this.air.render(this.mist, this.cam); }
    return alive;
  }

  /** Tells the rows where the parts of each glass stand now. */
  rowsUp(all) {
    const n = {}, moved = new Set(), white = new T.Color();
    const put = (o, g) => {
      const m = this.rows[o.name]; if (!m || !o.visible) return; const i = n[o.name] = (n[o.name] ?? -1) + 1, a = m.instanceMatrix.array, e = o.matrixWorld.elements;
      if (i * 16 >= a.length) return; for (let k = 0; k < 16; k++) if (Math.abs(a[i * 16 + k] - e[k]) > 1e-5) { m.setMatrixAt(i, o.matrixWorld); moved.add(m); break; }
      if (o.name === 'glow') { if (!(Math.abs(g.shine - g.shone) < 0.02)) { g.shone = g.shine; this.dirty = true; } m.setColorAt(i, white.setScalar(g.shine)); }
      if (o.name === 'steam') { this.puff.setXY(i, g.su.amount.value, g.su.seed.value); this.puff.needsUpdate = true; }
    };
    for (const g of all) { g.G.updateMatrixWorld(); g.G.traverse((o) => put(o, g)); }
    for (const [k, m] of Object.entries(this.rows)) { const c = Math.min((n[k] ?? -1) + 1, m.instanceMatrix.count); if (m.count !== c) { m.count = c; if (k !== 'steam') this.dirty = true; } if (moved.has(m)) m.instanceMatrix.needsUpdate = true; m.visible = c > 0; }
    if (this.dirty && this.rows.glow.instanceColor) this.rows.glow.instanceColor.needsUpdate = true;
    for (const [k, x] of this.front ?? []) { x.count = this.rows[k].count; x.visible = x.count > 0; }
  }

  project(x, y, z) { const v = new T.Vector3(x, y, z).project(this.cam); return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h]; }
  anchor(id) { const g = this.glasses.get(id); if (!g || g.gone) return null; const p = g.G.position; return { tag: this.project(p.x, 0.2, p.z + 4.7), top: this.project(p.x, RIM + 0.4, p.z), side: this.project(p.x + 2.7, RIM, p.z)[0], foot: this.project(p.x, 0.3, p.z + 1.9)[1], shown: g.born }; }
  pick(px, py) {
    let best = null; for (const g of this.glasses.values()) { if (g.gone) continue; const p = g.G.position, [x0, y0] = this.project(p.x, RIM, p.z), [x1, y1] = this.project(p.x, 0, p.z + 3.6), [xe] = this.project(p.x + 3.9, 0, p.z), w = Math.abs(xe - x1); if (Math.abs(px - (x0 + x1) / 2) < w && py > y0 - w * 0.35 && py < y1 + 4 && (!best || p.z > best.G.position.z)) best = g; }
    return best?.id ?? null;
  }
  hover(id) { for (const g of this.glasses.values()) g.hover = g.id === id; }
  dispose() { for (const r of [this.r, this.air]) { r?.dispose(); r?.forceContextLoss(); } }
}
