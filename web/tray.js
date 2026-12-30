// The tray with its labels and menu. It does not know where the sessions come from: whoever creates it calls show().
import { Tray, MAX } from './scene.js';
import { serve, say, words, short, without } from './core.js';
import { clink, pouring } from './sound.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export async function mount(root, { lang = 'en', tray = 'copper', sound = true, light = './assets/light.hdr', open, pour, onLayout, ratio, look, drag, onFold } = {}) {
  root.classList.add('tray'); const canvas = root.appendChild(el('canvas')); canvas.setAttribute('role', 'img');
  const steam = root.appendChild(el('canvas', 'steam')), scene = new Tray(canvas, { ratio, look, steam }); await scene.load(light); scene.setTray(tray);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let w = words(lang), shown = [], hidden = 0, clock = () => Date.now(), menu = null, bill = null, raf = 0, timer = 0, before = 0, slow = 0, paused = false, first = true, leaving = new Set(), poured = new Map(), listed = [], time = 0, hot = 0;
  let was = '';
  const tags = new Map(), empty = root.appendChild(el('div', 'empty')), more = root.appendChild(el('div', 'more')); empty.hidden = more.hidden = true; let folded = false, all = [];
  const put = root.appendChild(el('button', 'fold')), badge = root.appendChild(el('span', 'badge')); put.hidden = !onFold; badge.hidden = true; put.setAttribute('aria-label', w.fold); put.title = w.fold; put.onclick = (e) => { e.stopPropagation(); onFold(true); };
  const rim = root.insertBefore(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), empty); rim.setAttribute('class', 'rim'); rim.append(document.createElementNS('http://www.w3.org/2000/svg', 'ellipse')); let near = null;
  // A canvas goes blank when its size changes, and this is called after the frame was drawn: without drawing again here the tray flickers while it is pulled.
  const size = () => { const r = root.getBoundingClientRect(); if (r.width && r.height) { scene.size(r.width, r.height); root.classList.toggle('small', r.width < 620); root.classList.toggle('tiny', r.width < 400); wake(); if (scene.glasses.size) { scene.draw(time, 0); place(); } } };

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
  async function tip(id) { if (poured.has(id)) return; poured.set(id, Date.now()); leaving.add(id); if (sound) pouring(); const gone = scene.empty(id); api.show(listed); wake(); await gone; leaving.delete(id); render(); }

  /** Every label gets a place of its own, the pressing ones first. One that finds none steps back until its glass is pointed at. */
  function place() {
    const W = root.clientWidth, H = root.clientHeight, labels = [], put_ = { x: 0, y: 0, w: 30, h: 30, fixed: 1 }, order = { asking: 0, working: 1, done: 2 };
    const list = [...tags].map(([id, t]) => ({ id, t, a: scene.anchor(id), g: shown.find((g) => g.id === id) })).filter((x) => x.a && x.g).sort((p, q) => (q.id === near) - (p.id === near) || order[p.g.state] - order[q.g.state] || q.g.heat - p.g.heat || q.a.tag[1] - p.a.tag[1]);
    root.classList.toggle('tight', list.length > (W < 380 ? 2 : W < 560 ? 4 : 6));
    const hits = (x, y, w, h, p) => Math.max(0, Math.min(x + w, p.x + p.w) - Math.max(x, p.x)) * Math.max(0, Math.min(y + h, p.y + p.h) - Math.max(y, p.y));
    const bodies = list.map(({ id, a }) => { const w = Math.abs(a.side - a.top[0]) * 1.35, y = a.top[1]; return { id, x: a.top[0] - w / 2, y, w, h: a.foot - y }; });
    for (const { id, t, a } of list) {
      const w = t.offsetWidth, h = t.offsetHeight; let best = null;
      for (const [dx, dy] of [[0, 0], [0, 0.45], [-0.45, 0.1], [0.45, 0.1], [-0.6, -0.55], [0.6, -0.55], [0, 1.1], [-0.55, 0.9], [0.55, 0.9]]) {
        const x = Math.max(3, Math.min(W - w - 3, a.tag[0] - w / 2 + dx * w)), y = Math.max(3, Math.min(H - h - 4, a.tag[1] - 2 + dy * h));
        if (labels.some((p) => hits(x - 3, y - 2, w + 6, h + 4, p) > 0)) continue;
        const cost = bodies.reduce((s, p) => s + hits(x, y, w, h, p) * (p.id === id ? 1.5 : 1), 0) / (w * h) + (Math.abs(dx) + Math.abs(dy)) * 0.16; if (!best || cost < best.cost) best = { x, y, cost };
      }
      const show = best && (best.cost < 0.75 || id === near || t.dataset.state === 'asking'); t.style.opacity = show ? a.shown : 0; t.style.pointerEvents = show ? '' : 'none'; if (!show) continue;
      t.style.transform = `translate(${best.x.toFixed(1)}px, ${best.y.toFixed(1)}px)`; labels.push({ x: best.x, y: best.y, w, h });
    }
    if (!put.hidden && !folded) { const o = outline(), x = Math.min(W - 32, o.x + o.rx * 0.775 - 15), y = o.y - o.ry * 0.632 - 15; put.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; put_.x = x; put_.y = y; const e = rim.firstChild; e.setAttribute('cx', o.x); e.setAttribute('cy', o.y); e.setAttribute('rx', o.rx - 1); e.setAttribute('ry', o.ry - 1); }
    if (menu) { const a = scene.anchor(menu.id); if (a) { const bw = menu.box.offsetWidth, bh = menu.box.offsetHeight, right = a.top[0] < W / 2, x = right ? a.top[0] + W * 0.078 : a.top[0] - bw - W * 0.078; menu.box.style.left = Math.max(6, Math.min(W - bw - 6, x)) + 'px'; menu.box.style.top = Math.max(6, Math.min(H - bh - 6, a.top[1] - 10)) + 'px'; } }
    onLayout?.({ tray: folded ? { x: W / 2, y: H * 0.56, rx: W * 0.36, ry: H * 0.42 } : outline(), boxes: [...labels, ...(put.hidden || folded ? [] : [put_]), ...[menu?.box, bill, empty.hidden ? null : empty].filter(Boolean).map((b) => { const r = b.getBoundingClientRect(), o = root.getBoundingClientRect(); return { x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height, fixed: 1 }; })] });
  }
  /** The lip of the tray as it is seen: a circle in perspective is an ellipse, so its bounds are enough. */
  const outline = () => { const p = Array.from({ length: 48 }, (_, i) => scene.project(Math.cos(i * Math.PI / 24) * (scene.radius + 1.55), 1.5, Math.sin(i * Math.PI / 24) * (scene.radius + 1.55))), X = p.map((q) => q[0]), Y = p.map((q) => q[1]), l = Math.min(...X), r = Math.max(...X), t = Math.min(...Y), b = Math.max(...Y); return { x: (l + r) / 2, y: (t + b) / 2, rx: (r - l) / 2, ry: (b - t) / 2 }; };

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
    empty.hidden = live.length > 0 || leaving.size > 0; empty.replaceChildren(el('b', '', w.empty), el('span', '', w.emptyHow)); more.hidden = folded || !hidden; more.textContent = w.more(hidden);
    canvas.setAttribute('aria-label', live.map((g) => `${g.name}: ${say(g, w, now).line}`).join('. ') || w.empty); if (key !== was) { was = key; wake(); } else if (!raf && !paused) raf = requestAnimationFrame(frame);
  }

  function frame(t) {
    raf = 0; if (paused) return; const gap = t - before; before = t;
    const dt = Math.min(0.1, gap / 1000); time += still.matches ? 0 : dt; const alive = scene.draw(time, still.matches ? 5 : dt); if (scene.moving || hot > t) place();
    // Steam alone needs fewer frames than a turning spoon.
    slow = shown.some((g) => g.state !== 'done') || leaving.size || menu ? 0 : Math.min(1, slow + dt / 3); if (still.matches && !menu && !leaving.size) return; if (alive || slow < 1) next(t < hot || scene.quick || (scene.busy && root.clientWidth > 640) ? 33 : 66);
  }
  /** The next frame, no sooner than needed: asking the screen for every frame and skipping most of them costs almost as much as drawing. */
  function next(ms) { if (raf || paused) return; raf = -1; timer = setTimeout(() => { raf = requestAnimationFrame(frame); }, ms - 3); }
  const wake = () => { slow = 0; hot = performance.now() + 1500; if (raf < 0) { clearTimeout(timer); raf = 0; } if (!raf && !paused) raf = requestAnimationFrame(frame); };

  new ResizeObserver(size).observe(root); size();

  // A press that carried the tray is not a click, whatever it ended on.
  let down = null, carried = false;
  addEventListener('pointerdown', () => { carried = false; }, true); addEventListener('pointerup', () => setTimeout(() => { carried = false; }), true); addEventListener('click', (e) => { if (carried) { e.stopPropagation(); e.preventDefault(); } }, true);
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; const r = canvas.getBoundingClientRect(); down = { x: e.screenX, y: e.screenY, id: scene.pick(e.clientX - r.x, e.clientY - r.y), moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); if (down) { return; } const id = scene.pick(e.clientX - r.x, e.clientY - r.y); point(e.clientX - r.x, e.clientY - r.y, id); });
  canvas.addEventListener('pointerup', (e) => { if (down && !carried && Math.hypot(e.screenX - down.x, e.screenY - down.y) < 5) { if (bill) closeBill(); else if (folded) onFold?.(false); else if (down.id) openMenu(down.id); else closeMenu(); } down = null; });
  root.addEventListener('pointerleave', () => point(null));
  const atEdge = (x, y) => { const o = outline(), k = Math.hypot((x - o.x) / o.rx, (y - o.y) / o.ry); return drag && !folded && Math.abs(k - 1) * Math.min(o.rx, o.ry) < 9; };
  /** What the pointer is over: a glass shows its label in full, the edge lights up to be pulled, and the fold button appears. */
  function point(x, y, id = x === null ? null : scene.pick(x, y)) {
    const on = x !== null, edge = on && !id && atEdge(x, y); if (root.classList.contains('over') !== on) root.classList.toggle('over', on); root.classList.toggle('edge', edge);
    canvas.style.cursor = id ? 'pointer' : edge ? 'nwse-resize' : drag ? 'grab' : 'default'; if (id === near) return; near = id; for (const [k, t] of tags) t.classList.toggle('near', k === id); if (!menu) scene.hover(id); place(); wake();
  }
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(true); closeBill(); } });
  const closeBill = () => { bill?.remove(); bill = null; wake(); };

  const api = {
    show(list, now) {
      if (now) clock = typeof now === 'function' ? now : () => now; const was = new Map(shown.map((g) => [g.id, g.state])); listed = list; all = without(list, poured, Date.now()); ({ shown, hidden } = serve(all, folded ? 1 : MAX));
      if (!first && sound && shown.some((g) => g.state === 'asking' && was.get(g.id) !== 'asking')) clink(); first = false; render();
    },
    set(o) { if (o.lang) w = words(o.lang); if (o.tray) scene.setTray(o.tray); if ('sound' in o) { if (o.sound && !sound && !o.quiet) clink(2); sound = o.sound; } render(); },
    fold(on) { if (on === folded) return; closeMenu(); closeBill(); folded = on; root.classList.toggle('folded', on); scene.fold(on); size(); api.show(listed); },
    pause(p) { paused = p; if (!p) { before = performance.now(); wake(); } },
    bill(b, tr = w === words('tr')) {
      closeMenu(); closeBill(); bill = root.appendChild(el('section', 'bill')); const box = bill, calls = b.calls ?? b.list.reduce((s, x) => s + x.calls, 0), dl = el('dl'), day = el('div'), nav = el('nav'), head = el('header'), fits = () => box.scrollHeight <= box.clientHeight + 1;
      const rows = (n) => {
        dl.replaceChildren(); const rest = b.list.length - n;
        for (const x of b.list.slice(0, n)) { const d = dl.appendChild(el('div')); d.append(el('dt', '', x.name), el('dd', '', (tr ? `${x.calls} yudum` : `${x.calls} sips`) + (x.side ? (tr ? ` · yardımcılar ${x.side}` : ` · helpers ${x.side}`) : ''))); }
        if (rest > 0) { const d = dl.appendChild(el('div')); d.append(el('dt', '', tr ? `${rest} bardak daha` : `${rest} more glasses`), el('dd', '', '')); }
      };
      // As many glasses as the paper holds without scrolling; the rest are one line.
      const fit = () => { let n = Math.min(6, b.list.length); do rows(n); while (!fits() && --n > 0); };
      const said = !b.list.length ? [tr ? 'Bugün henüz çay içilmedi.' : 'No tea yet today.'] : [
        (tr ? `Bugün ${b.list.length} bardak, ${calls} yudum (model çağrısı)` : `${b.list.length} glasses and ${calls} sips (model calls) today`) + (b.side ? (tr ? `; yardımcılar ${b.side} yudum daha aldı. ` : `; helpers took ${b.side} more. `) : '. ')
          + (b.cold ? (tr ? `${b.cold} kez çay soğudu, ${short(b.again, w)} jeton yeniden demlendi.` : `Tea went cold ${b.cold} times, ${short(b.again, w)} tokens were brewed again.`) : (tr ? 'Hiç çay soğumadı.' : 'Nothing went cold.')),
        b.compact > 0 && (tr ? `Dolan sohbet ${b.compact} kez kendiliğinden sıkıştırıldı.` : (b.compact === 1 ? 'One conversation filled up and was compacted.' : `${b.compact} times a conversation filled up and was compacted.`))];
      head.append(el('h2', '', tr ? 'Adisyon' : 'The bill'), nav); day.append(dl, ...said.filter(Boolean).map((t) => el('p', '', t)));
      box.append(head, el('time', '', new Date(clock()).toLocaleDateString(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })), day);
      const x = box.appendChild(el('button', '', tr ? 'Kapat' : 'Close')); x.onclick = closeBill; x.focus({ preventScroll: true }); fit(); wake();
      /** The week arrives after the day: under it where the paper is long enough, behind a small switch where it is not. */
      box.week = (days) => {
        if (box.querySelector('table')) return; const t = el('table'), names = tr ? ['', 'Bardak', 'Yudum', 'Yardımcı', 'Soğuyan'] : ['', 'Glasses', 'Sips', 'Helpers', 'Cold'];
        t.appendChild(el('tr')).append(...names.map((n) => el('th', '', n)));
        days.forEach((d, i) => { const name = i ? new Date(d.day).toLocaleDateString(tr ? 'tr-TR' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : tr ? 'Bugün' : 'Today'; t.appendChild(el('tr')).append(el('td', '', name), ...[d.glasses, d.calls, d.side, d.cold].map((n) => el('td', n ? '' : 'none', n ? n.toLocaleString(tr ? 'tr-TR' : 'en-GB') : '–'))); });
        x.before(t); rows(Math.min(6, b.list.length)); if (fits()) return wake();
        const tabs = [tr ? 'Bugün' : 'Today', tr ? 'Hafta' : 'Week'].map((n) => nav.appendChild(el('button', '', n))), turn = (week) => { day.hidden = week; t.hidden = !week; tabs.forEach((k, i) => k.setAttribute('aria-pressed', String(!!i === week))); if (!week) fit(); wake(); };
        tabs.forEach((k, i) => { k.onclick = () => turn(!!i); }); turn(false);
      };
    },
    week(days) { bill?.week(days); },
    point, carried() { carried = true; }, tip, openMenu, closeMenu, clink, scene, wake,
  };
  return api;
}
