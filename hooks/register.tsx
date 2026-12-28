import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Glass, Tray } from '../types'
import { blocks, glass, say, serve, words } from '../web/core.js'

const PANE = 'demli'
const tray = atom({ plugin: 'demli', key: 'tray' } as const, { isRead: false, lang: 'en', now: 0, hidden: 0, glasses: [] } as Tray, { shape: 'tray-1' })
const asked = atom({ plugin: 'demli', key: 'asked' } as const, '')
const failed = atom({ plugin: 'demli', key: 'failed' } as const, '')

/** The still that looks most like this glass; hooks/glass holds one for each state, warmth and level. */
const picture = (g: Glass) =>
  `${g.state}-${g.heat <= 0 ? 'cold' : g.heat < 0.5 ? 'warm' : 'hot'}-${g.room < 0.33 ? 15 : g.room < 0.67 ? 50 : 85}`

const pictures = new Map<string, string>()
let timer: { cancel: () => void } | undefined
let isReading = false

async function look($: EngineInterface) {
  if (isReading) return
  isReading = true
  try {
    const [{ stdout }, now, settings] = await Promise.all([
      $.process.run(['/bin/sh', `${$.plugin.root}/hooks/collect.sh`], { timeoutMs: 15000 }),
      $.clock.now(),
      $.settings.read().catch(() => ({})),
    ])
    const window = (settings as { autoCompactWindow?: number }).autoCompactWindow
    const { shown, hidden } = serve(blocks(stdout).map(raw => glass({ ...raw, now, window })), 8)
    for (const name of new Set(shown.map(picture))) {
      if (!pictures.has(name)) {
        const { base64 } = await $.fs.read(`${$.plugin.root}/hooks/glass/${name}.png`, { as: 'bytes' })
        pictures.set(name, base64)
      }
    }
    await update($, tray, () => ({ isRead: true, lang: stdout.startsWith('tr') ? 'tr' : 'en', now, hidden, glasses: shown }))
  } finally {
    isReading = false
  }
}

async function open($: EngineInterface) {
  await $.ui.open({ id: PANE, title: 'Demli' })
  timer?.cancel()
  timer = $.clock.every(4000, () => void look($).catch(() => {}))
  await look($)
}

async function pour($: EngineInterface, g: Glass) {
  // The list may be seconds old: the number is only used if the same session still holds it.
  const { stdout } = await $.process.run(['/bin/sh', `${$.plugin.root}/hooks/collect.sh`])
  const isSame = blocks(stdout).some(b => b.session.sessionId === g.id && b.session.pid === g.pid)
  const { exitCode, stderr } = isSame ? await $.process.run(['/bin/kill', '-TERM', String(g.pid)]) : { exitCode: 0, stderr: '' }
  await update($, asked, () => '')
  await update($, failed, () => (exitCode === 0 ? '' : stderr.trim() || String(exitCode)))
  await $.clock.sleep(700)
  await look($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'demli', description: 'Show your open Claude Code sessions as glasses of tea' })
    return next(e)
  })

  on('command.run', { command: 'demli' }, async $ => {
    await open($)
    const { glasses, lang } = await read($, tray)
    const asking = glasses.filter(g => g.state === 'asking').length
    return { text: lang === 'tr' ? `Tepside ${glasses.length} bardak var${asking ? `, ${asking} tanesi seni bekliyor` : ''}.` : `${glasses.length} glass${glasses.length === 1 ? '' : 'es'} on the tray${asking ? `, ${asking} waiting for you` : ''}.` }
  })

  on('ui.close', { id: PANE }, ($, e, next) => {
    timer?.cancel()
    timer = undefined
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Image, Text } = $.ui.resolve(e)
    const { isRead, lang, now, hidden, glasses } = await read($, tray)
    const sure = await read($, asked)
    const why = await read($, failed)
    const w = words(lang) as Record<string, any>
    const mine = await $.session.id()

    return (
      <Box flexDirection="column" gap={1}>
        {why !== '' && <Text color="error">{w.failed}: {why}</Text>}
        {isRead && glasses.length === 0 && <Text bold>{w.empty}</Text>}
        {isRead && glasses.length === 0 && <Text dimColor>{w.emptyHow}</Text>}
        {glasses.map(g => {
          const { line, more } = say(g, w as any, now)
          const png = pictures.get(picture(g))
          return (
            <Box key={g.id} gap={1} alignItems="center">
              {png !== undefined && <Image source={{ png }} columns={12} rows={6} alt=" " />}
              <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                <Text bold wrap="truncate-end">{g.name}</Text>
                <Text color={g.state === 'asking' ? 'warning' : undefined} bold={g.state === 'asking'}>{line}</Text>
                {sure === g.id
                  ? <Text dimColor>{g.state === 'working' ? w.busy : w.sure}</Text>
                  : more.map(t => <Text dimColor>{t}</Text>)}
                {g.id === mine
                  ? <Text dimColor>{lang === 'tr' ? 'Bu sohbet' : 'This session'}</Text>
                  : <Box gap={1}>
                      {sure !== g.id && g.host !== '' && <Button key={`open-${g.id}`} label={w.open} onPress={async () => { await $.process.run(['/usr/bin/open', `claude://claude.ai/epitaxy/${g.host}`]) }} />}
                      {sure !== g.id && <Button key={`pour-${g.id}`} label={w.pour} onPress={() => update($, asked, () => g.id)} />}
                      {sure === g.id && <Button key={`yes-${g.id}`} label={w.pour} onPress={() => pour($, g)} />}
                      {sure === g.id && <Button key={`no-${g.id}`} label={w.keep} onPress={() => update($, asked, () => '')} />}
                    </Box>}
              </Box>
            </Box>
          )
        })}
        {hidden > 0 && <Text dimColor>{w.more(hidden)}</Text>}
      </Box>
    )
  })
}
