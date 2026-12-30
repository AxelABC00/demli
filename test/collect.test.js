// hooks/collect.sh against a made-up folder: the plugin has no other reader, and the Mac app must agree with it.
import test from 'node:test'; import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process'; import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { blocks, glass } from '../web/core.js';
const NOW = Date.now(), ID = '0a0a0a0a-1111-2222-3333-444444444444', at = (sec) => new Date(NOW - sec * 1000).toISOString();
const asks = (sec, id, name, mid) => JSON.stringify({ isSidechain: false, message: { id: mid, model: 'claude-opus-5-6', role: 'assistant', content: [{ type: 'tool_use', id, name, input: { command: 'secret', timestamp: '1999-01-01T00:00:00Z' } }], usage: { input_tokens: 10, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 } }, type: 'assistant', timestamp: at(sec) });
const starts = (sec, id, name) => JSON.stringify({ type: 'call-started', name, toolUseId: id, timestamp: at(sec) });
const ends = (sec, id, pad = 0) => JSON.stringify({ isSidechain: false, type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content: 'out "tool_use_id":"t3" ' + 'x'.repeat(pad) }] }, timestamp: at(sec) });
const says = (sec) => JSON.stringify({ isSidechain: false, type: 'user', message: { role: 'user', content: 'go on "type":"call-started"' }, timestamp: at(sec) });
/** One live session (this very process) with the given transcript lines; `more` fills its folder before the script runs. */
function collect(lines, more = () => {}) {
  const base = mkdtempSync(join(tmpdir(), 'demli-')); mkdirSync(join(base, 'sessions')); mkdirSync(join(base, 'projects', 'p', ID, 'subagents'), { recursive: true });
  try {
    writeFileSync(join(base, 'sessions', process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: ID, name: 'A', status: 'busy', startedAt: 1, statusUpdatedAt: NOW }));
    writeFileSync(join(base, 'projects', 'p', ID + '.jsonl'), lines.join('\n') + '\n'); more(join(base, 'projects', 'p', ID, 'subagents'));
    const out = execFileSync('/bin/sh', [new URL('../hooks/collect.sh', import.meta.url).pathname], { env: { ...process.env, CLAUDE_CONFIG_DIR: base }, encoding: 'utf8' }), [b] = blocks(out);
    return { g: glass({ ...b, now: NOW }), tail: b.tail };
  } finally { rmSync(base, { recursive: true, force: true }); }
}

test('collect.sh names the oldest tool call still running, and nothing of what it was given', () => {
  const done = [asks(400, 't1', 'Read', 'm1'), starts(399, 't1', 'Read'), ends(398, 't1', 300000), asks(300, 't2', 'Grep', 'm2'), ends(299, 't2')];
  const { g, tail } = collect([...done, asks(200, 't3', 'Bash', 'm3'), asks(200, 't4', 'mcp__mail__send', 'm3'), starts(170, 't4', 'mcp__mail__send'), starts(180, 't3', 'Bash'), starts(160, 't5', 'Edit'), ends(150, 't5')]);
  assert.equal(g.tool, 'run'); assert.equal(g.toolAt, Date.parse(at(180))); assert.ok(!tail.trim().split('\n').pop().includes('secret')); assert.match(tail.trim().split('\n').pop(), /^\{"type":"call-started","name":"Bash","timestamp":"[0-9TZ:.-]+"\}$/);
  assert.equal(collect(done).g.tool, '');
  // No start lines (an older Claude Code): the reply that asked for the tool stands in.
  const old = collect([...done.filter((l) => !l.includes('call-started')), asks(90, 't6', 'WebFetch', 'm6')]).g; assert.equal(old.tool, 'web'); assert.equal(old.toolAt, Date.parse(at(90)));
  // A call an interrupted turn left open is closed by the next thing the person writes.
  assert.equal(collect([asks(500, 't7', 'Bash', 'm7'), starts(499, 't7', 'Bash'), says(100), asks(95, 't8', 'Glob', 'm8'), starts(94, 't8', 'Glob'), ends(93, 't8')]).g.tool, '');
});

test('collect.sh counts a helper until its note says it finished', () => {
  const count = (helpers) => collect([], (dir) => { for (const [name, min, note] of helpers) {
    const f = join(dir, `agent-${name}.jsonl`); writeFileSync(f, '{}\n'); utimesSync(f, NOW / 1000 - min * 60, NOW / 1000 - min * 60); if (note) writeFileSync(join(dir, `agent-${name}.meta.json`), JSON.stringify(note));
  } }).g.agents;
  // Finished, however fresh its file: not running. A note without the word: running while the file moved in the last half hour.
  assert.equal(count([['done', 0, { agentType: 'x', finished: true }], ['long', 10, { agentType: 'x' }], ['longer', 25, { agentType: 'x' }], ['stale', 40, { agentType: 'x' }], ['donelongago', 50, { agentType: 'x', finished: true }]]), 2);
  // No note at all (an older Claude Code): the two minute rule.
  assert.equal(count([['new', 1], ['old', 5]]), 1);
  assert.equal(count([['done', 0, { finished: true }], ['long', 10, {}], ['new', 1], ...Array.from({ length: 200 }, (_, i) => ['heap' + i, 60 + i, { finished: true }])]), 2);
});
