import test from 'node:test'; import assert from 'node:assert/strict';
import { usageOf, lastUsage, glass, serve, say, words, blocks, bill, short, without, windowOf, ledger, waited } from '../web/core.js';
const NOW = Date.parse('2026-12-28T12:00:00Z'), MIN = 60e3;
const call = (ago, { read = 0, wrote = 0, hour = true, id = 'm' + ago, model = 'claude-opus-5-6', ...rest } = {}) => JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - ago * MIN).toISOString(), message: { id, model, usage: { input_tokens: 10, cache_read_input_tokens: read, cache_creation_input_tokens: wrote, cache_creation: { ephemeral_1h_input_tokens: hour ? wrote : 0, ephemeral_5m_input_tokens: hour ? 0 : wrote } } }, ...rest });
const session = (o) => ({ pid: 1, sessionId: 'a', name: 'Pricing page', status: 'idle', startedAt: 1, statusUpdatedAt: NOW - MIN, ...o });

test('a hot glass cools over the hour its cache lives', () => {
  const g = glass({ session: session(), tail: call(15, { read: 90000, wrote: 9990 }), now: NOW });
  assert.equal(g.heat, 0.75); assert.equal(g.tokens, 100000); assert.equal(g.state, 'done'); assert.equal(g.room, 0.9);
  assert.equal(say(g, words('en'), NOW).line, 'Goes cold in 45 min'); assert.equal(say(g, words('tr'), NOW).line, '45 dk sonra soğur');
});
test('a five minute cache is cold after five minutes', () => assert.equal(glass({ session: session(), tail: call(6, { wrote: 5000, hour: false }), now: NOW }).heat, 0));
test('a call that only read takes its lifetime from an older one', () => { const u = lastUsage([call(8, { wrote: 500, hour: false }), call(2, { read: 500 })].join('\n')); assert.equal(u.ttl, 5 * MIN); assert.equal(u.at, NOW - 2 * MIN); });
test('a cold glass says what continuing costs', () => { const s = say(glass({ session: session(), tail: call(90, { read: 212000 }), now: NOW }), words('tr'), NOW); assert.equal(s.line, 'Soğudu'); assert.deepEqual(s.more, ['Devam edersen 212 bin jeton baştan okunur']); });
test('states follow the registry, and running helpers keep a session working', () => {
  assert.equal(glass({ session: session({ status: 'waiting', waitingFor: 'permission' }), now: NOW }).state, 'asking');
  assert.equal(glass({ session: session({ status: 'busy' }), now: NOW }).state, 'working');
  assert.equal(say(glass({ session: session(), agents: 3, now: NOW }), words('en'), NOW).line, 'Working · 3 helpers');
});
test('side conversations, synthetic replies and broken lines are not calls', () => { assert.equal(usageOf(call(1, { isSidechain: true })), null); assert.equal(usageOf(call(1, { model: '<synthetic>' })), null); assert.equal(usageOf('{"type":"assistant","usage"'), null); assert.equal(lastUsage('x\n' + call(3) + '\n{half')?.at, NOW - 3 * MIN); });
test('a session with no reply yet is fresh, not cold', () => { const g = glass({ session: session(), now: NOW }); assert.equal(g.heat, 1); assert.equal(say(g, words('en'), NOW).line, 'Fresh'); });
test('the tray keeps the pressing ones and a steady order', () => {
  const all = Array.from({ length: 9 }, (_, i) => glass({ session: session({ sessionId: 's' + i, startedAt: i, status: i === 8 ? 'waiting' : 'idle' }), tail: call(i < 3 ? 100 : 10 + i, { read: 10 }), now: NOW }));
  const { shown, hidden } = serve(all); assert.equal(hidden, 3); assert.deepEqual(shown.map((g) => g.id), ['s3', 's4', 's5', 's6', 's7', 's8']);
});
test('collected blocks survive a broken one', () => { const out = `\u001e${JSON.stringify(session())}\u001f2\u001f${call(1)}\n\u001e{oops\u001f0\u001f\n`; const b = blocks(out); assert.equal(b.length, 1); assert.equal(b[0].agents, 2); assert.ok(lastUsage(b[0].tail)); });
test('the bill counts a glass as cold only when the prompt was written again', () => {
  const r = (at, o) => ({ session: 'a', name: 'A', id: String(at), at: at * MIN, wrote: 10, read: 1000, ttl: 60 * MIN, ...o });
  const b = bill([r(0), r(30), r(30), r(100, { wrote: 5000, read: 0 }), r(200), r(1000, { session: 'b', name: 'B' })]);
  assert.equal(b.cold, 1); assert.equal(b.again, 5000); assert.equal(b.list[0].calls, 4); assert.equal(b.list.length, 2);
});
test('numbers read like a person writes them', () => { assert.equal(short(212400, words('tr')), '212 bin'); assert.equal(short(1.26e6, words('tr')), '1,3 milyon'); assert.equal(short(1.26e6, words('en')), '1.3M'); });

test('a poured glass stays off the tray until its session is gone, and returns if it never ended', () => {
  const poured = new Map([['a', 1000]]), ids = (l, t) => without(l, poured, t).map((g) => g.id).join();
  assert.equal(ids([{ id: 'a' }, { id: 'b' }], 3000), 'b');
  assert.equal(ids([{ id: 'b' }], 5000), 'b'); assert.equal(poured.size, 0);
  assert.equal(ids([{ id: 'a' }, { id: 'b' }], 6000), 'a,b');
  poured.set('a', 7000); assert.equal(ids([{ id: 'a' }], 28000), 'a');
});

test('the context window follows the model, and a prompt past 200K proves a large one', () => {
  for (const m of ['claude-haiku-4-5-20251001', 'claude-opus-4-5-20251101', 'claude-sonnet-4-5-20250929', 'claude-opus-4-1-20250805', 'claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219']) assert.equal(windowOf(m, 1000), 2e5, m);
  for (const m of ['claude-fable-5-2', 'claude-opus-5-6', 'claude-opus-4-6', 'claude-sonnet-4-6', 'claude-sonnet-5', 'claude-haiku-5-5', 'claude-opus-4-8']) assert.equal(windowOf(m, 1000), 1e6, m);
  assert.equal(windowOf('claude-sonnet-4-5-20250929', 250000), 1e6); assert.equal(windowOf('claude-haiku-4-5', 1000, 400000), 400000);
  // A name this file has never seen is most likely a newer model, and every model since 4.6 came with the large window.
  assert.equal(windowOf('claude-next-9', 1000), 1e6); assert.equal(windowOf('', 1000), 1e6);
});
test('warmth runs from the start of the request, not from its reply', () => {
  const asked = (ago, o) => JSON.stringify({ type: 'user', timestamp: new Date(NOW - ago * MIN).toISOString(), message: { role: 'user', content: 'x' }, ...o });
  const g = glass({ session: session(), tail: [call(40, { read: 500 }), asked(19), call(15, { read: 90000, wrote: 9990, id: 'a' }), call(15, { read: 90000, wrote: 9990, id: 'a' })].join('\n'), now: NOW });
  assert.equal(g.coldAt, NOW + 41 * MIN); assert.equal(say(g, words('en'), NOW).line, 'Goes cold in 41 min');
  // Nothing before the reply, a side conversation's line, or a line too far back to be its request: the reply's own time, as before.
  for (const tail of [call(15, { wrote: 10 }), [asked(19, { isSidechain: true }), call(15, { wrote: 10 })].join('\n'), [asked(50), call(15, { wrote: 10 })].join('\n'), [asked(19), call(17, { id: 'other' }), call(15, { wrote: 10 })].join('\n')]) assert.equal(glass({ session: session(), tail, now: NOW }).coldAt, NOW + 45 * MIN);
  assert.equal(glass({ session: session(), tail: [asked(7), call(4, { wrote: 10, hour: false })].join('\n'), now: NOW }).heat, 0);
});

test('helpers’ sips are counted apart and never warm or cool the glass', () => {
  const r = (at, o) => ({ session: 'a', name: 'A', id: 'r' + at + (o?.side ? 's' : ''), at: at * MIN, wrote: 10, read: 1000, ttl: 60 * MIN, ...o });
  // The helper's call at 90 does not keep the main cache alive: the call at 100 still finds it cold.
  const b = bill([r(0), r(90, { side: true, wrote: 9000, read: 0 }), r(90, { side: true, wrote: 9000, read: 0 }), r(100, { wrote: 5000, read: 0 }), r(101, { side: true }), r(500, { session: 'b', name: 'B', side: true })]);
  assert.deepEqual(b.list.map((x) => [x.name, x.calls, x.side]), [['A', 2, 2], ['B', 0, 1]]); assert.equal(b.cold, 1); assert.equal(b.again, 5000); assert.equal(b.calls, 2); assert.equal(b.side, 3);
  // A helper's long silence is not a cold glass either.
  assert.equal(bill([r(0, { side: true }), r(200, { side: true, wrote: 5000, read: 0 })]).cold, 0);
});
test('the bill counts the times a full conversation was squeezed on its own', () => {
  const b = bill([{ session: 'a', name: 'A', id: '1', at: 1, wrote: 0, read: 5, ttl: 0 }, { session: 'a', at: 2, compact: true }, { session: 'c', at: 3, compact: true }]);
  assert.equal(b.compact, 2); assert.equal(b.list.length, 1); assert.equal(b.list[0].calls, 1); assert.equal(bill([]).compact, 0);
});
test('the week’s ledger has a line for each day, newest first, empty days too', () => {
  const day = (back, h, m = 0) => new Date(2026, 11, 28 - back, h, m).getTime(), now = day(0, 15);
  const r = (at, o) => ({ session: 'a', name: 'A', id: 'w' + at + (o?.side ? 's' : ''), at, wrote: 10, read: 1000, ttl: 60 * MIN, ...o });
  const l = ledger([r(day(0, 9)), r(day(0, 10), { session: 'b' }), r(day(0, 11), { side: true }), r(day(1, 23, 50)), r(day(1, 8)), r(day(1, 12), { wrote: 7000, read: 0 }), { session: 'a', at: day(1, 13), compact: true }, r(day(6, 0, 1)), r(day(7, 23, 59)), r(day(-1, 1))], now);
  assert.equal(l.length, 7); assert.deepEqual(l.map((d) => d.day), [0, 1, 2, 3, 4, 5, 6].map((b) => day(b, 0)));
  assert.deepEqual(l.map((d) => [d.glasses, d.calls, d.side, d.cold, d.compact]), [[2, 2, 1, 0, 0], [1, 3, 0, 1, 1], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [1, 1, 0, 0, 0]]);
});
test('a session that has waited over a minute is told once per wait', () => {
  const told = new Map(), g = (id, state, since) => ({ id, state, since }), ids = (all, now) => waited(all, told, now).map((x) => x.id).join();
  assert.equal(ids([g('a', 'asking', NOW - 59e3), g('b', 'working', NOW - 9 * MIN), g('c', 'done', NOW - 9 * MIN)], NOW), '');
  assert.equal(ids([g('a', 'asking', NOW - 59e3)], NOW + 2e3), 'a'); assert.equal(ids([g('a', 'asking', NOW - 59e3)], NOW + 9e3), '');
  // Answered and asking again is a new wait; a finished session is never one.
  assert.equal(ids([g('a', 'working', NOW + 10e3)], NOW + 11e3), ''); assert.equal(ids([g('a', 'asking', NOW + 20e3)], NOW + 70e3), ''); assert.equal(ids([g('a', 'asking', NOW + 20e3)], NOW + 81e3), 'a');
  assert.equal(ids([g('a', 'done', NOW + 90e3)], NOW + 5 * MIN), ''); assert.equal(ids([], NOW + 6 * MIN), ''); assert.equal(told.size, 0);
  assert.equal(waited([g('a', 'asking', NOW)], new Map(), NOW + 5 * MIN, 10 * MIN).length, 0);
});
test('a working session says which kind of tool is running and for how long, and the words change at most once a minute', () => {
  const started = (sec, name = 'Bash') => JSON.stringify({ type: 'call-started', name, timestamp: new Date(NOW - sec * 1000).toISOString() });
  const line = (tail, o = {}, lang = 'en', now = NOW) => say(glass({ session: session({ status: 'busy' }), tail, now, ...o }), words(lang), now).line;
  assert.equal(line([call(5), started(180)].join('\n')), 'Command · 3 min'); assert.equal(line(started(180), {}, 'tr'), 'Komut · 3 dk');
  // Most calls end within seconds: a clock on those would only flicker. The label is cut at 136 to 168 px, so the clock takes the place of 'Working'.
  assert.equal(line(started(29)), 'Working · command'); assert.equal(line(started(30)), 'Command · 1 min');
  const seen = new Set(); for (let s = 30; s < 150; s++) seen.add(line(started(0), {}, 'en', NOW + s * 1000)); assert.deepEqual([...seen], ['Command · 1 min', 'Command · 2 min']);
  assert.equal(line(started(200 * 60, 'Read')), 'Reading · 3 h');
  for (const [name, word] of [['Read', 'okuma'], ['Edit', 'yazma'], ['Write', 'yazma'], ['NotebookEdit', 'yazma'], ['Grep', 'arama'], ['Glob', 'arama'], ['WebFetch', 'web'], ['WebSearch', 'web'], ['Agent', 'yardımcı'], ['Task', 'yardımcı'], ['mcp__mail__send', 'araç'], ['TaskCreate', 'araç'], ['', 'araç']]) assert.equal(line(started(5, name), {}, 'tr'), `Çalışıyor · ${word}`, name);
  // Helpers and a clock do not both fit on the label: the count wins, and the clock joins it only when it is the helpers' own.
  assert.equal(line(started(240, 'Agent'), { agents: 3 }), '3 helpers · 4 min'); assert.equal(line(started(240, 'Agent'), { agents: 3 }, 'tr'), '3 yardımcı · 4 dk'); assert.equal(line(started(10, 'Agent'), { agents: 1 }), 'Working · 1 helper');
  const both = say(glass({ session: session({ status: 'busy' }), tail: started(120), agents: 2, now: NOW }), words('tr'), NOW); assert.equal(both.line, 'Çalışıyor · 2 yardımcı'); assert.equal(both.more[0], 'Komut · 2 dk');
  // A call left open by a session that is no longer busy is not running, and a line that is not a call names no tool.
  const idle = glass({ session: session(), tail: started(180), agents: 1, now: NOW }); assert.equal(idle.tool, ''); assert.equal(say(idle, words('en'), NOW).line, 'Working · 1 helper');
  assert.equal(line('{"type":"call-started"'), 'Working'); assert.equal(line(started(-600)), 'Working · command');
});
