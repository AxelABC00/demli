// The tray with its labels and menu. It does not know where the sessions come from: whoever creates it calls show().
import { Tray, MAX } from './scene.js';
import { serve, say, words, short } from './core.js';
import { clink, pouring } from './sound.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export async function mount(root, { lang = 'en', tray = 'copper', sound = true, light = './assets/light.hdr', open, pour, onLayout, ratio, look, drag, onFold } = {}) {
  root.classList.add('tray'); const canvas = root.appendChild(el('canvas')); canvas.setAttribute('role', 'img');
  const scene = new Tray(canvas, { ratio, look }); await scene.load(light); scene.setTray(tray);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let w = words(lang), shown = [], hidden = 0, clock = () => Date.now(), menu = null, bill = null, raf = 0, before = 0, slow = 0, paused = false, first = true, leaving = new Set(), time = 0, hot = 0;
  let was = '';
  const tags = new Map(), empty = root.appendChild(el('div', 'empty')), more = root.appendChild(el('div', 'more')); empty.hidden = more.hidden = true; let folded = false, all = [];
  const put = root.appendChild(el('button', 'fold')), badge = root.appendChild(el('span', 'badge')); put.hidden = !onFold; badge.hidden = true; put.setAttribute('aria-label', w.fold); put.title = w.fold; put.onclick = (e) => { e.stopPropagation(); onFold(true); };
  const grip = root.appendChild(el('div', 'grip')); grip.hidden = !drag; grip.title = w.size;
  const size = () => { const r = root.getBoundingClientRect(); if (r.width && r.height) { scene.size(r.width, r.height); root.classList.toggle('small', r.width < 620); root.classList.toggle('tiny', r.width < 400); wake(); } };

  function closeMenu(focus) { if (!menu) return; const id = menu.id; menu.box.remove(); menu = null; scene.hover(null); if (focus) tags.get(id)?.focus(); wake(); }
  function openMenu(id) {
    const again = menu?.id === id; closeMenu(); if (again) return; const g = shown.find((x) => x.id === id); if (!g) return;
    const box = root.appendChild(el('div', 'menu')), s = say(g, w, clock()); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', g.name); menu = { id, box };
    box.append(el('h2', '', g.name), el('p', 'now', s.line)); for (const t of s.more) box.append(el('p', '', t));
    const row = box.appendChild(el('div', 'row')), a = row.appendChild(el('button', 'main', w.open)), b = row.appendChild(el('button', 'pour', w.pour));
    a.onclick = () => { closeMenu(true); open?.(g); };
    b.onclick = () => {
      box.replaceChildren(el('h2', '', g.name), el('p', '', g.state === 'working' ? w.busy : w.sure)); const r = box.appendChild(el('div', 'row')), yes = r.appendChild(el('button', 'pour sure', w.pour)), no = r.appendChild(el('button', '', w.keep));
      no.onclick = () => closeMenu(true); no.focus(); place();
      yes.onclick = async () => { yes.disabled = no.disabled = true; const why = await pour?.(g); if (why) { box.querySelector('p').textContent = `${w.failed}: ${why}`; r.remove(); return; } closeMenu(); tip(id); };
    };
    scene.hover(id); place(); a.focus({ preventScroll: true }); wake();
  }
  async function tip(id) { leaving.add(id); tags.get(id)?.remove(); tags.delete(id); if (sound) pouring(); wake(); await scene.empty(id); leaving.delete(id); render(); }

  /** Labels must not cover each other: they slide down, or up beside the glass, until each has its own place. */
  function place() {
    const W = root.clientWidth, H = root.clientHeight, labels = [], put_ = { x: 0, y: 0, w: 28, h: 28 };
    const order = [...tags].map(([id, t]) => ({ id, t, a: scene.anchor(id) })).filter((x) => x.a).sort((p, q) => p.a.tag[1] - q.a.tag[1]);
    for (const { t, a } of order) {
      const tw = t.offsetWidth, th = t.offsetHeight, x = Math.max(4, Math.min(W - tw - 4, a.tag[0] - tw / 2)); let y = Math.min(H - th - 5, a.tag[1] + 2);
      for (const p of labels) if (x < p.x + p.w + 4 && x + tw + 4 > p.x && y < p.y + p.h + 3 && y + th + 3 > p.y) y = Math.min(H - th - 5, p.y + p.h + 3);
      t.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; t.style.opacity = a.shown; labels.push({ x, y, w: tw, h: th });
    }
    if (!put.hidden && !folded) { const o = outline(), x = o.x + o.rx * 0.8, y = o.y - o.ry * 0.86; put.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; put_.x = x; put_.y = y; }
    let hold = { x: -99, y: -99, w: 0, h: 0 }; if (!grip.hidden && !folded) { const o = outline(), x = o.x + o.rx * 0.76, y = o.y + o.ry * 0.7; grip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; hold = { x, y, w: 28, h: 28 }; }
    if (menu) { const a = scene.anchor(menu.id); if (a) { const bw = menu.box.offsetWidth, bh = menu.box.offsetHeight, right = a.top[0] < W / 2, x = right ? a.top[0] + W * 0.078 : a.top[0] - bw - W * 0.078; menu.box.style.left = Math.max(6, Math.min(W - bw - 6, x)) + 'px'; menu.box.style.top = Math.max(6, Math.min(H - bh - 6, a.top[1] - 10)) + 'px'; } }
    onLayout?.({ tray: folded ? { x: W / 2, y: H * 0.56, rx: W * 0.36, ry: H * 0.42 } : outline(), grip: hold, boxes: [...labels, ...(put.hidden || folded ? [] : [put_]), ...[menu?.box, bill, empty.hidden ? null : empty].filter(Boolean).map((b) => { const r = b.getBoundingClientRect(), o = root.getBoundingClientRect(); return { x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height }; })] });
  }
  const outline = () => { const r = scene.radius + 1.6, l = scene.project(-r, 1.2, 0), rr = scene.project(r, 1.2, 0), t = scene.project(0, 1.5, -r), b = scene.project(0, 0, r); return { x: (l[0] + rr[0]) / 2, y: (t[1] + b[1]) / 2, rx: (rr[0] - l[0]) / 2, ry: (b[1] - t[1]) / 2 }; };

  function render() {
    const now = clock(); badge.hidden = !folded || !all.length; badge.textContent = all.filter((g) => g.state === 'asking').length || all.length; badge.dataset.asks = all.some((g) => g.state === 'asking');
    const live = shown.filter((g) => !leaving.has(g.id)); scene.set(live.map((g) => ({ id: g.id, state: g.state, heat: g.heat, room: g.room, agents: g.agents })));
    for (const [id, t] of tags) if (!live.some((g) => g.id === id)) { t.remove(); tags.delete(id); }
    let key = `${hidden}`;
    for (const g of live) {
      let t = tags.get(g.id); if (!t) { t = el('button', 'tag'); t.append(el('b'), el('span')); t.onclick = (e) => { e.stopPropagation(); openMenu(g.id); }; root.insertBefore(t, empty); tags.set(g.id, t); }
      const s = say(g, w, now); if (t.firstChild.textContent !== g.name) t.firstChild.textContent = g.name; if (t.lastChild.textContent !== s.line) t.lastChild.textContent = s.line; t.dataset.state = g.state; t.dataset.cold = g.state === 'done' && g.heat <= 0 && g.coldAt > 0; key += g.id + s.line + g.name + g.state + g.agents;
    }
    if (menu && !live.some((g) => g.id === menu.id)) closeMenu();
    empty.hidden = folded || live.length > 0 || leaving.size > 0; empty.replaceChildren(el('b', '', w.empty), el('span', '', w.emptyHow)); more.hidden = folded || !hidden; more.textContent = w.more(hidden);
    canvas.setAttribute('aria-label', live.map((g) => `${g.name}: ${say(g, w, now).line}`).join('. ') || w.empty); if (key !== was) { was = key; wake(); } else if (!raf && !paused) raf = requestAnimationFrame(frame);
  }

  function frame(t) {
    raf = 0; if (paused) return; const gap = t - before, want = slow >= 1 || (t > hot && !scene.busy) ? 66 : 32; if (gap < want - 4) { raf = requestAnimationFrame(frame); return; } before = t;
    const dt = Math.min(0.1, gap / 1000); time += still.matches ? 0 : dt; const alive = scene.draw(time, still.matches ? 5 : dt); if (scene.moving || hot > t) place();
    // Steam alone needs fewer frames than a turning spoon.
    slow = shown.some((g) => g.state !== 'done') || leaving.size || menu ? 0 : Math.min(1, slow + dt / 3); if (still.matches && !menu && !leaving.size) return; if (alive || slow < 1) raf = requestAnimationFrame(frame);
  }
  const wake = () => { slow = 0; hot = performance.now() + 1500; if (!raf && !paused) raf = requestAnimationFrame(frame); };

  new ResizeObserver(size).observe(root); size();

  let down = null;
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; const r = canvas.getBoundingClientRect(); down = { x: e.screenX, y: e.screenY, id: scene.pick(e.clientX - r.x, e.clientY - r.y), moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); if (down) { return; } const id = scene.pick(e.clientX - r.x, e.clientY - r.y); for (const [k, t] of tags) t.classList.toggle('near', k === id); canvas.style.cursor = id ? 'pointer' : drag ? 'grab' : 'default'; if (!menu) { scene.hover(id); wake(); } });
  canvas.addEventListener('pointerup', (e) => { if (down && !down.moved && Math.hypot(e.screenX - down.x, e.screenY - down.y) < 5) { if (bill) closeBill(); else if (folded) onFold?.(false); else if (down.id) openMenu(down.id); else closeMenu(); } down = null; });
  canvas.addEventListener('pointerleave', () => { if (!menu) { scene.hover(null); wake(); } });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(true); closeBill(); } });
  const closeBill = () => { bill?.remove(); bill = null; wake(); };

  const api = {
    show(list, now) {
      if (now) clock = typeof now === 'function' ? now : () => now; const was = new Map(shown.map((g) => [g.id, g.state])); all = list; ({ shown, hidden } = serve(all, folded ? 1 : MAX));
      if (!first && sound && shown.some((g) => g.state === 'asking' && was.get(g.id) !== 'asking')) clink(); first = false; render();
    },
    set(o) { if (o.lang) w = words(o.lang); if (o.tray) scene.setTray(o.tray); if ('sound' in o) { if (o.sound && !sound && !o.quiet) clink(2); sound = o.sound; } render(); },
    fold(on) { if (on === folded) return; closeMenu(); closeBill(); folded = on; root.classList.toggle('folded', on); scene.fold(on); size(); api.show(all); },
    pause(p) { paused = p; if (!p) { before = performance.now(); wake(); } },
    bill(b, tr = w === words('tr')) {
      closeMenu(); closeBill(); bill = root.appendChild(el('section', 'bill')); const top = b.list.slice(0, 6), rest = b.list.length - top.length, calls = b.list.reduce((s, x) => s + x.calls, 0), dl = el('dl');
      for (const x of top) { const d = dl.appendChild(el('div')); d.append(el('dt', '', x.name), el('dd', '', tr ? `${x.calls} yudum` : `${x.calls} sips`)); }
      if (rest > 0) { const d = dl.appendChild(el('div')); d.append(el('dt', '', tr ? `${rest} bardak daha` : `${rest} more glasses`), el('dd', '', '')); }
      bill.append(el('h2', '', tr ? 'Adisyon' : 'The bill'), el('time', '', new Date(clock()).toLocaleDateString(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })), dl,
        el('p', '', b.list.length ? (tr ? `Bugün ${b.list.length} bardak, ${calls} yudum (model çağrısı). ` : `${b.list.length} glasses and ${calls} sips (model calls) today. `) + (b.cold ? (tr ? `${b.cold} kez çay soğudu, ${short(b.again, w)} jeton yeniden demlendi.` : `Tea went cold ${b.cold} times, ${short(b.again, w)} tokens were brewed again.`) : (tr ? 'Hiç çay soğumadı.' : 'Nothing went cold.')) : (tr ? 'Bugün henüz çay içilmedi.' : 'No tea yet today.')));
      const x = bill.appendChild(el('button', '', tr ? 'Kapat' : 'Close')); x.onclick = closeBill; x.focus({ preventScroll: true }); wake();
    },
    tip, openMenu, closeMenu, clink, scene, wake,
  };
  return api;
}
