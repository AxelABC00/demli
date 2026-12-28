import type { Glass } from '../types'
type Words = { [k: string]: string } & { more: (n: number) => string }
export function blocks(out: string): { session: Record<string, unknown>; agents: number; tail: string }[]
export function glass(raw: { session: Record<string, unknown>; agents: number; tail: string; now: number; window?: number }): Glass
export function serve(all: Glass[], max?: number): { shown: Glass[]; hidden: number }
export function words(lang: string): Words
export function say(g: Glass, w: Words, now: number): { line: string; more: string[] }
