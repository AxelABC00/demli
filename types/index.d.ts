export type Glass = {
  id: string; pid: number; name: string; state: 'asking' | 'working' | 'done'; why: string; since: number; started: number
  agents: number; tokens: number; heat: number; coldAt: number; room: number; host: string
  /** The kind of tool a busy session is inside ('' when none), and when that call began. */
  tool: '' | 'run' | 'read' | 'write' | 'find' | 'web' | 'help' | 'other'; toolAt: number
}
export type Tray = { isRead: boolean; lang: string; now: number; hidden: number; glasses: Glass[] }

declare module 'claude-code' {
  interface PluginState {
    demli: { tray: Shaped<Tray>; asked: string; failed: string }
  }
}
