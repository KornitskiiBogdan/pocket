import type { SentenceAttempt } from '../types'

const KEY = 'pocket.attempts'
const SEEN_KEY = 'pocket.attemptsSeen'
const REPORT_KEY = 'pocket.mistakeReport'

export const ATTEMPT_LIMIT = 80
export const REVIEW_LIMIT = 20

export type AttemptDraft = Omit<SentenceAttempt, 'id' | 'at'>

export interface MistakeExample {
  said: string
  fix: string
  why: string
}

export interface MistakeNote {
  kind: string
  rule: string
  examples: MistakeExample[]
}

export interface MistakeReport {
  at: number
  through: number
  notes: MistakeNote[]
}

export function phraseKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function loadAttempts(): SentenceAttempt[] {
  try {
    return normalizeAttempts(JSON.parse(localStorage.getItem(KEY) || '[]'))
  } catch {
    return []
  }
}

export function saveAttempts(list: SentenceAttempt[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function loadAttemptsSeen(): number {
  const value = Number(localStorage.getItem(SEEN_KEY))
  return Number.isFinite(value) && value > 0 ? value : 0
}

export function saveAttemptsSeen(at: number) {
  localStorage.setItem(SEEN_KEY, String(at))
}

export function unseenCount(attempts: SentenceAttempt[], seenAt: number): number {
  return attempts.reduce((count, item) => count + (item.at > seenAt ? 1 : 0), 0)
}

/** Keeps a sentence the learner actually built. An exact match and a double tap are not new evidence. */
export function addAttempt(list: SentenceAttempt[], next: SentenceAttempt): SentenceAttempt[] {
  const said = phraseKey(next.said)
  const target = phraseKey(next.target)
  if (!said || !target || said === target) return list
  const last = list.at(-1)
  if (last && last.cardId === next.cardId && phraseKey(last.said) === said) return list
  const clean: SentenceAttempt = {
    id: next.id,
    cardId: next.cardId,
    term: next.term.trim(),
    said: next.said.trim(),
    target: next.target.trim(),
    russian: next.russian.trim(),
    grade: next.grade,
    at: next.at,
  }
  return [...list, clean].slice(-ATTEMPT_LIMIT)
}

export function attemptsForReview(attempts: SentenceAttempt[]): SentenceAttempt[] {
  return attempts.slice(-REVIEW_LIMIT)
}

export function normalizeAttempts(raw: unknown): SentenceAttempt[] {
  if (!Array.isArray(raw)) return []
  const out: SentenceAttempt[] = []
  for (const item of raw) {
    const attempt = readAttempt(item)
    if (attempt) out.push(attempt)
  }
  return out.slice(-ATTEMPT_LIMIT)
}

export function readNotes(raw: unknown): MistakeNote[] {
  const root = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const list = Array.isArray(raw) ? raw : Array.isArray(root.notes) ? root.notes : []
  const notes: MistakeNote[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const note = item as Record<string, unknown>
    const kind = clip(note.kind, 40)
    const rule = clip(note.rule, 400)
    if (!kind || !rule || /опечат|typo|spelling/i.test(kind)) continue
    const examples = (Array.isArray(note.examples) ? note.examples : [])
      .map(readExample)
      .filter((example): example is MistakeExample => example !== null)
      .slice(0, 3)
    if (!examples.length) continue
    notes.push({ kind, rule, examples })
    if (notes.length === 6) break
  }
  return notes
}

export function loadReport(): MistakeReport | null {
  try {
    return readReport(JSON.parse(localStorage.getItem(REPORT_KEY) || 'null'))
  } catch {
    return null
  }
}

export function saveReport(report: MistakeReport) {
  localStorage.setItem(REPORT_KEY, JSON.stringify(report))
}

function readReport(raw: unknown): MistakeReport | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const at = typeof item.at === 'number' && Number.isFinite(item.at) ? item.at : 0
  const through = typeof item.through === 'number' && Number.isFinite(item.through) ? item.through : 0
  if (!at) return null
  return { at, through, notes: readNotes(item) }
}

function readAttempt(item: unknown): SentenceAttempt | null {
  if (!item || typeof item !== 'object') return null
  const raw = item as Record<string, unknown>
  const said = clip(raw.said, 400)
  const target = clip(raw.target, 400)
  if (!phraseKey(said) || !phraseKey(target) || phraseKey(said) === phraseKey(target)) return null
  const grade = raw.grade === 'hard' ? 'hard' : raw.grade === 'again' ? 'again' : null
  if (!grade) return null
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0
  if (!at) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    cardId: clip(raw.cardId, 80),
    term: clip(raw.term, 120),
    said,
    target,
    russian: clip(raw.russian, 400),
    grade,
    at,
  }
}

function readExample(item: unknown): MistakeExample | null {
  if (!item || typeof item !== 'object') return null
  const raw = item as Record<string, unknown>
  const said = clip(raw.said, 240)
  const fix = clip(raw.fix, 240)
  if (!said || !fix || phraseKey(said) === phraseKey(fix)) return null
  return { said, fix, why: clip(raw.why, 240) }
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
