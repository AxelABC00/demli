// Inside the Mac app: native code sends the sessions, this page draws them and sends back what was clicked.
import { mount } from './tray.js'; import { glass, bill, ledger, waited, words, notes } from './core.js'; import { demo, demoBill, demoWeek } from './demo.js';
const q = new URLSearchParams(location.search), native = window.webkit?.messageHandlers?.demli, send = (m) => native?.postMessage(m) ?? Promise.resolve(null);
const lang = q.get('lang') ?? (navigator.language.startsWith('tr') ? 'tr' : 'en'); if (q.get('bg')) document.body.style.background = q.get('bg');
let last = '', told = new Map(), warn = q.get('warn') === '1', ask = q.get('ask') === '1', asked = new Map(), day = [], w = words(lang), n = notes(lang), sample = null;
const api = await mount(document.getElementById('tray'), {
  lang, tray: q.get('tray') ?? 'copper', sound: q.get('sound') !== '0', ratio: q.get('ratio') ? +q.get('ratio') : undefined, drag: !!native || q.has('grip'), onFold: (on) => { if (native) send({ type: 'fold', on }); else api.fold(on); },
  open: (g) => send({ type: 'open', id: g.id }), pour: async (g) => { if (sample || !native) { sample = sample?.filter((x) => x.id !== g.id); return ''; } return (await send({ type: 'pour', id: g.id })) || ''; },
  onLayout: (l) => { const s = JSON.stringify([l.tray, ...l.boxes].map((o) => Object.values(o).map(Math.round))); if (s !== last) { last = s; send({ type: 'shape', shape: s }); } },
});
window.demli = {
  /** raw: [{session, agents, tail}] */
  show(raw, window_) {
    if (sample) return api.show(sample, Date.now); const now = Date.now(), all = raw.map((r) => glass({ ...r, now, window: window_ })); api.show(all, Date.now);
    for (const g of all) { const left = g.coldAt - now; if (warn && g.state !== 'working' && left > 0 && left < 10 * 60e3 && told.get(g.id) !== g.coldAt) { told.set(g.id, g.coldAt); send({ type: 'notify', id: g.id, title: g.name, text: `${lang === 'tr' ? 'Çayı' : 'Its tea'} ${w.soon}. ${w.again(Math.round(g.tokens / 1000) + w.k)}.` }); } }
    if (ask) for (const g of waited(all, asked, now)) send({ type: 'notify', id: g.id, title: g.name, text: n.waited });
    send({ type: 'count', asking: all.filter((g) => g.state === 'asking').length, all: all.length });
  },
  set(o) { if ('warn' in o) warn = o.warn; if ('ask' in o) ask = o.ask; api.set(o); }, pause: (p) => api.pause(p), fold: (on) => api.fold(on), carried: () => api.carried(), point: (x, y) => api.point(x, y), bill(rows) { day = rows; api.bill(sample ? demoBill(lang) : bill(rows)); if (sample) api.week(demoWeek()); },
  /** rows: the six days before today; today's are the ones the open bill was made of. */
  week(rows) { if (!sample) api.week(ledger([...rows, ...day], Date.now())); }, poured: (id) => api.tip(id),
  demo(on) { sample = on ? demo(lang, Date.now(), +(q.get('n') ?? 4)) : null; if (on) api.show(sample, Date.now); }, api,
};
if (q.get('demo')) window.demli.demo(true); if (q.get('fold')) api.fold(true); if (q.get('point')) setTimeout(() => api.point(...q.get('point').split(',').map(Number)), 900); if (q.get('menu')) setTimeout(() => api.openMenu(q.get('menu')), 900); if (q.get('tip')) setTimeout(() => { api.tip(q.get('tip')); }, 900); if (q.get('bill')) setTimeout(() => window.demli.bill([]), 900);
send({ type: 'ready' }); setTimeout(() => { window.hazir = true; }, +(q.get('wait') ?? 2200));
