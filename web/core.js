// Turns what Claude Code leaves on disk into glasses of tea. Pure functions: the Mac app and the Claude Code pane share them.
const HOUR = 3600e3, FIVE = 300e3;

/** What one line of a transcript says about the prompt cache, or null. */
export function usageOf(line) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  let d; try { d = JSON.parse(line); } catch { return null; }
  const u = d.message?.usage, at = Date.parse(d.timestamp);
  if (d.type !== 'assistant' || d.isSidechain || !u || !at || d.message.model === '<synthetic>') return null;
  const wrote = u.cache_creation_input_tokens ?? 0, hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return { id: d.message.id, at, tokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + wrote, wrote, read: u.cache_read_input_tokens ?? 0, ttl: wrote ? (hour ? HOUR : FIVE) : 0, model: d.message.model ?? '' };
}

/** When the request behind a reply was sent: the time of the line the model was answering (what the person wrote, or a tool's result). The cache's life is counted from there, not from the reply. */
function askedAt(lines, i, u) {
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j]; if (l.includes('"usage"') && l.includes(`"${u.id}"`)) continue; if (!l.includes('"type":"user"')) { if (usageOf(l)) return 0; continue; }
    let d; try { d = JSON.parse(l); } catch { return 0; } const at = Date.parse(d.timestamp);
    // A line from long before the reply is not its request (a retry, a resumed session): the reply's own time is the safe guess then.
    return d.type === 'user' && !d.isSidechain && at <= u.at && u.at - at < 20 * 60e3 ? at : 0;
  }
  return 0;
}

/** The newest call in a transcript's tail. A call that only read the cache does not name its lifetime, so an older one is asked. */
export function lastUsage(tail) {
  const lines = tail.split('\n'); let last = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const u = usageOf(lines[i]); if (!u) continue;
    last ??= { ...u, from: askedAt(lines, i, u) || u.at }; if (u.ttl) return { ...last, ttl: u.ttl };
  }
  return last && { ...last, ttl: HOUR };
}

// Context windows as Anthropic's model table lists them (platform.claude.com/docs/en/about-claude/models/overview, read 30 Dec 2026): 200K for Haiku 4.5, Opus 4 to 4.5, Sonnet 4 and 4.5 and the Claude 3 models; 1M for everything from 4.6 on.
const SMALL = /claude-3|haiku-4|(opus|sonnet)-4(-[0-5])?(-20\d{6}|@|$)/;
/** A prompt past 200K proves the large window. A model not named above is taken for a newer one, and those have all been 1M: guessing small would show a nearly full glass that is not. */
export const windowOf = (model, tokens, set) => set || (tokens <= 2e5 && SMALL.test(model) ? 2e5 : 1e6);

/** The tool call still running, as the collectors leave it at the end of a tail: its name and when it began, nothing of what it was given. */
export function doingOf(tail) {
  const i = tail.lastIndexOf('"call-started"'); if (i < 0) return null;
  let d; try { d = JSON.parse(tail.slice(tail.lastIndexOf('\n', i) + 1).split('\n')[0]); } catch { return null; }
  const at = Date.parse(d.timestamp); return d.type === 'call-started' && at ? { tool: String(d.name ?? ''), at } : null;
}

const KINDS = [['run', /^(Bash|BashOutput|KillShell|KillBash|PowerShell)$/], ['read', /^(Read|NotebookRead)$/], ['write', /^(Edit|Write|MultiEdit|NotebookEdit)$/], ['find', /^(Grep|Glob|LS|ToolSearch)$/], ['web', /^Web(Fetch|Search)$/], ['help', /^(Agent|Task)$/]];
/** Which plain word stands for a tool; anything not known, MCP tools among them, is just a tool. */
export const kindOf = (tool) => KINDS.find(([, re]) => re.test(tool))?.[0] ?? 'other';

/** One session file + its transcript tail → one glass. */
export function glass({ session: s, tail = '', agents = 0, now, window }) {
  const u = lastUsage(tail), age = u ? now - u.from : 0;
  const state = s.status === 'waiting' ? 'asking' : s.status === 'busy' || agents > 0 ? 'working' : 'done';
  // Only a busy session can be inside a call: one left open by an interrupted turn would otherwise run for ever.
  const doing = s.status === 'busy' ? doingOf(tail) : null;
  return {
    id: s.sessionId, pid: s.pid, name: (s.name || s.cwd?.split('/').pop() || 'Claude').trim(), state, why: s.status === 'waiting' ? String(s.waitingFor ?? '') : '',
    since: s.statusUpdatedAt ?? s.startedAt ?? now, started: s.startedAt ?? 0, agents, tokens: u?.tokens ?? 0,
    heat: u ? Math.max(0, Math.min(1, 1 - age / u.ttl)) : 1, coldAt: u ? u.from + u.ttl : 0,
    room: u ? Math.max(0.03, 1 - u.tokens / windowOf(u.model, u.tokens, window)) : 1, host: s.hostSessionId ?? '', tool: doing ? kindOf(doing.tool) : '', toolAt: doing?.at ?? 0,
  };
}

const rank = (g) => (g.state === 'asking' ? 0 : g.state === 'working' ? 1 : g.heat > 0 ? 2 : 3);
/** The glasses that fit on the tray, most pressing first in line, but kept in a steady order so they do not jump around. */
export function serve(all, max = 6) {
  const list = [...all].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? a.coldAt - b.coldAt : b.since - a.since));
  return { shown: list.slice(0, max).sort((a, b) => a.started - b.started || (a.id < b.id ? -1 : 1)), hidden: Math.max(0, list.length - max) };
}

const TEXT = {
  tr: { lang: 'tr', asks: 'Seni bekliyor', works: 'Çalışıyor', cools: (m) => `${m} dk sonra soğur`, cold: 'Soğudu', fresh: 'Taze', helpers: (n) => `${n} yardımcı`, again: (t) => `Devam edersen ${t} jeton baştan okunur`, room: (p) => `%${p} yer kaldı`, k: ' bin', m: ' milyon', open: 'Aç', pour: 'Dök', keep: 'Vazgeç', sure: 'Sohbet durur. Yazışma silinmez, sonra kaldığın yerden açarsın.', busy: 'Hâlâ çalışıyor, işi yarım kalır. Yazışma silinmez.', empty: 'Tepsi boş', emptyHow: 'Claude Code’da bir sohbet aç, çayı gelir.', more: (n) => `ve ${n} sohbet daha`, fold: 'Tek bardağa küçült', soon: 'birazdan soğuyacak', failed: 'Dökülemedi', tools: { run: 'komut', read: 'okuma', write: 'yazma', find: 'arama', web: 'web', help: 'yardımcı', other: 'araç' }, mins: (m) => `${m} dk`, hours: (h) => `${h} sa` },
  en: { lang: 'en', asks: 'Waiting for you', works: 'Working', cools: (m) => `Goes cold in ${m} min`, cold: 'Gone cold', fresh: 'Fresh', helpers: (n) => `${n} helper${n > 1 ? 's' : ''}`, again: (t) => `Continuing re-reads ${t} tokens`, room: (p) => `${p}% room left`, k: 'K', m: 'M', open: 'Open', pour: 'Pour out', keep: 'Keep', sure: 'Stops the session. The conversation is kept, you can resume it later.', busy: 'Still working, its task will be cut short. The conversation is kept.', empty: 'The tray is empty', emptyHow: 'Start a Claude Code session and its tea arrives.', more: (n) => `and ${n} more`, fold: 'Fold to one glass', soon: 'is about to go cold', failed: 'Could not pour it out', tools: { run: 'command', read: 'reading', write: 'writing', find: 'search', web: 'web', help: 'helper', other: 'tool' }, mins: (m) => `${m} min`, hours: (h) => `${h} h` },
};
export const words = (lang) => TEXT[lang] ?? TEXT.en;
export const short = (n, w) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', w.m === 'M' ? '.' : ',') + w.m : n >= 1e3 ? Math.round(n / 1e3) + w.k : String(n));

/** The two lines a person reads: what it is doing, and what that costs. */
export function say(g, w, now) {
  const minutes = Math.max(1, Math.round((g.coldAt - now) / 60e3)), cold = g.coldAt > 0 && g.heat <= 0;
  // Whole minutes, and none for the first half minute: most calls end in seconds, and words that change every second redraw the tray every second.
  const tool = g.state === 'working' && g.tool ? w.tools[g.tool] ?? w.tools.other : '', ran = tool ? Math.round((now - g.toolAt) / 60e3) : 0, time = ran < 1 ? '' : ran < 60 ? w.mins(ran) : w.hours(Math.floor(ran / 60));
  // The label is one short line that gets cut, so it holds two things at most: once there is a clock, the tool's word stands for "working". Helpers are counted before a tool is named, and their clock is shown only when the call running is the one that sent them.
  const named = [tool, time].filter(Boolean).join(' · ').replace(/^./, (c) => c.toLocaleUpperCase(w.lang)), rest = g.agents && g.tool !== 'help' ? named : '';
  const doing = g.agents ? (g.tool === 'help' && time ? `${w.helpers(g.agents)} · ${time}` : `${w.works} · ${w.helpers(g.agents)}`) : time ? named : [w.works, tool].filter(Boolean).join(' · ');
  const line = g.state === 'asking' ? w.asks : g.state === 'working' ? doing : cold ? w.cold : g.coldAt ? w.cools(minutes) : w.fresh;
  const more = [rest, g.state === 'asking' && g.why, g.state !== 'done' && g.coldAt && !cold && g.state !== 'working' && w.cools(minutes), cold ? w.again(short(g.tokens, w)) : w.room(Math.round(g.room * 100))].filter(Boolean);
  return { line, more };
}

/** Splits what collect.sh prints: one block per live session. */
export function blocks(out) {
  return out.split('\u001e').slice(1).flatMap((b) => {
    const [head, agents, ...tail] = b.split('\u001f');
    try { return [{ session: JSON.parse(head), agents: Number(agents) || 0, tail: tail.join('') }]; } catch { return []; }
  });
}

/** The day's bill from rows of every session, sorted by time: model calls {session, name, id, at, wrote, read, ttl}, helpers' calls (side: true) and compactions (compact: true). */
export function bill(rows) {
  const by = new Map(), seen = new Set(); let compact = 0;
  for (const r of rows) {
    if (r.compact) { compact++; continue; }
    if (r.id && seen.has(r.id)) continue; seen.add(r.id);
    const b = by.get(r.session) ?? { name: r.name, calls: 0, side: 0, cold: 0, again: 0, last: null }; by.set(r.session, b);
    // A helper keeps a cache of its own: its calls neither warm the glass nor show that it went cold.
    if (r.side) { b.side++; continue; }
    // Cold means: longer than the cache lives, and the prompt was in fact written again instead of read.
    if (b.last && r.at - b.last.at > (b.last.ttl || HOUR) && r.wrote > r.read) { b.cold++; b.again += r.wrote; }
    b.calls++; b.last = { at: r.at, ttl: r.ttl || b.last?.ttl };
  }
  const list = [...by.values()].map(({ last, ...b }) => b).sort((a, b) => b.calls - a.calls || b.side - a.side), sum = (k) => list.reduce((s, b) => s + b[k], 0);
  return { list, calls: sum('calls'), side: sum('side'), cold: sum('cold'), again: sum('again'), compact };
}

/** The last days' bills in one line each, today first: [{day, glasses, calls, side, cold, compact}]. A day is the person's own, midnight to midnight. */
export function ledger(rows, now, days = 7, dayOf = (at) => new Date(at).setHours(0, 0, 0, 0)) {
  const by = new Map(), out = [];
  for (const r of [...rows].sort((a, b) => a.at - b.at)) { const d = dayOf(r.at); by.get(d)?.push(r) ?? by.set(d, [r]); }
  // Noon of the day before is always inside that day, also when a day has 23 or 25 hours.
  for (let day = dayOf(now); out.length < days; day = dayOf(day - 12 * HOUR)) { const { list, calls, side, cold, compact } = bill(by.get(day) ?? []); out.push({ day, glasses: list.length, calls, side, cold, compact }); }
  return out;
}

/** The sessions that have now waited for an answer longer than `after`. Each wait is told once: `told` remembers it by when it began, and forgets it when the session moves on. */
export function waited(all, told, now, after = 60e3) {
  const asking = all.filter((g) => g.state === 'asking'); for (const id of told.keys()) if (!asking.some((g) => g.id === id)) told.delete(id);
  return asking.filter((g) => now - g.since >= after && told.get(g.id) !== g.since && told.set(g.id, g.since));
}

/** A poured session takes a moment to end and is still listed meanwhile: leave it out until it is gone, or until it clearly did not end. */
export function without(list, poured, now, wait = 20e3) {
  for (const [id, at] of poured) if (now - at > wait || !list.some((g) => g.id === id)) poured.delete(id);
  return list.filter((g) => !poured.has(g.id));
}

// What the notices say. Apart from TEXT: the pane never shows these.
const NOTES = { tr: { waited: 'Bir dakikadır seni bekliyor.' }, en: { waited: 'Has been waiting for you for a minute.' } };
export const notes = (lang) => NOTES[lang] ?? NOTES.en;
