// The tray on the website is the app's own tray, on a wooden table, with made-up sessions.
import * as T from 'three'; import { mount } from '../web/tray.js'; import { demo } from '../web/demo.js';
const root = document.getElementById('tray'), lang = document.documentElement.lang, at = import.meta.url;
let list = [];
const fresh = () => { list = demo(lang).map((g) => (g.id === '2' ? { ...g, state: 'done', why: '' } : g.id === '4' ? { ...g, heat: 0.07, coldAt: Date.now() + 4 * 60e3 } : g)); };
const show = () => api.show(list, Date.now);
const api = await mount(root, { lang, light: new URL('../web/assets/light.hdr', at).href, ratio: Math.min(devicePixelRatio, innerWidth < 860 ? 1.5 : 1.75), look: { exposure: 0.95 }, open: (g) => { location.href = '#film'; }, pour: async (g) => { list = list.filter((x) => x.id !== g.id); return ''; } });
const { scene } = api, load = new T.TextureLoader();
const wood = await Promise.all(['diff', 'nor_gl', 'rough'].map(async (n) => { const x = await load.loadAsync(new URL(`wood_${n}.jpg`, at).href); x.wrapS = x.wrapT = T.RepeatWrapping; x.repeat.set(3.2, 3.2); x.anisotropy = 8; if (n === 'diff') x.colorSpace = T.SRGBColorSpace; return x; }));
const table = new T.Mesh(new T.PlaneGeometry(260, 260), new T.MeshStandardMaterial({ map: wood[0], normalMap: wood[1], roughnessMap: wood[2], envMapIntensity: 0.55, color: 0xb08d76 }));
table.rotation.x = -Math.PI / 2; table.position.y = -0.66; table.receiveShadow = true; scene.scene.add(table); scene.scene.background = new T.Color(0x160e0a); scene.scene.fog = new T.Fog(0x160e0a, 80, 170);
const aim = () => { const a = innerWidth / root.clientHeight, narrow = innerWidth < 860, d = narrow ? Math.max(100, 63 / a) : Math.max(92, 150 / a), e = (narrow ? 38 : 32) * Math.PI / 180, to = narrow ? [0, 0, -d * 0.1] : [-Math.min(17, d * a * 0.1), 2.2, 0]; scene.view = { to, from: [to[0], to[1] + Math.sin(e) * d, to[2] + Math.cos(e) * d] }; api.wake(); };
addEventListener('resize', aim); aim(); fresh(); show(); root.classList.add('on');
const last = () => list.find((g) => g.id === '4') ?? list.at(-1);
const acts = {
  tap() { if (!list.length) fresh(); const g = list.find((x) => x.id === '3') ?? list[0]; list = list.map((x) => (x === g ? { ...x, state: x.state === 'asking' ? 'done' : 'asking', why: '' } : x)); show(); if (list.find((x) => x.id === g.id).state === 'asking') api.clink?.(3); },
  cold() { if (!list.length) fresh(); const g = last(); list = list.map((x) => (x === g ? { ...x, state: 'done', heat: 0, coldAt: Date.now() - 6e4 } : x)); show(); },
  pour() { if (!list.length) { fresh(); show(); } api.closeMenu(); api.openMenu(last().id); }, more() { api.closeMenu(); fresh(); show(); },
};
for (const b of document.querySelectorAll('.try button')) { b.disabled = false; b.onclick = (e) => { e.stopPropagation(); acts[b.dataset.act](); }; }
new IntersectionObserver(([e]) => api.pause(!e.isIntersecting)).observe(root); window.hazir = true;
