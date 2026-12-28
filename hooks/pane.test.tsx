import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-12-28T12:00:00Z')
const PANE = { plugin: 'demli', component: 'Pane', requestId: 'demli', surface: 'desktop', props: { title: 'Demli', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} } } as const
const call = (minutes: number, tokens: number) => JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - minutes * 60e3).toISOString(), message: { id: `m${minutes}`, model: 'claude-opus-5-6', usage: { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: tokens, cache_creation: { ephemeral_1h_input_tokens: tokens } } } })
const live = (pid: number, id: string, name: string, status: string, tail: string, host = '') => `\u001e${JSON.stringify({ pid, sessionId: id, name, status, startedAt: pid, statusUpdatedAt: NOW, hostSessionId: host })}\u001f0\u001f${tail}\n`

function stage(on: any, out: () => string, ran: string[][]) {
  on('command.register', () => ({ value: { command: 'demli' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'mine' }))
  on('settings.read', () => ({ value: {} }))
  on('clock.now', () => ({ value: NOW }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgo=' } }))
  on('process.run', (_: unknown, e: any) => {
    ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: e.argv[0] === '/bin/sh' ? out() : '', stderr: '' } }
  })
}

test('each session is a glass, with what it is doing and what that costs', async ($, on) => {
  const ran: string[][] = []
  stage(on, () => 'en' + live(11, 'mine', 'Here', 'busy', call(1, 1000)) + live(12, 'b', 'Move', 'waiting', call(10, 5000), 'local_x') + live(13, 'c', 'Report', 'idle', call(90, 212000)), ran)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'demli', args: '' } as any)
  const ui = await $.ui.mount(PANE as any)
  for (const text of [/^Here$/, /^This session$/, /^Waiting for you$/, /^Goes cold in 50 min$/, /^Gone cold$/, /^Continuing re-reads 212K tokens$/]) expect((await ui.find({ type: 'Text', text }))?.text !== undefined).toBe(true)
  expect(await ui.find({ type: 'Button', key: 'pour-mine' })).toBe(undefined)
  await ui.unmount()
})

test('a glass is poured out only after a second yes, and only if its number still belongs to it', async ($, on) => {
  const ran: string[][] = []
  let isThere = true
  stage(on, () => 'en' + live(isThere ? 13 : 99, 'c', 'Report', 'idle', call(5, 1000)), ran)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'demli', args: '' } as any)
  const ui = await $.ui.mount(PANE as any)
  const kills = () => ran.filter(a => a[0] === '/bin/kill')
  await ui.press({ key: 'pour-c' })
  expect(kills().length).toBe(0)
  isThere = false
  await ui.press({ key: 'yes-c' })
  expect(kills().length).toBe(0)
  isThere = true
  await $.command.run({ command: 'demli', args: '' } as any)
  await ui.press({ key: 'pour-c' })
  await ui.press({ key: 'yes-c' })
  expect(kills()).toEqual([['/bin/kill', '-TERM', '13']])
  await ui.unmount()
})
