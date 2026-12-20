import type { BreakdownPos, BreakdownToken, Card, SentenceBreakdown, WordOrderBlock } from '../types'

export const BREAKDOWN_POS: BreakdownPos[] = [
  'noun',
  'verb',
  'adj',
  'adverb',
  'preposition',
  'gerund',
  'infinitive',
  'phrasal-verb',
  'article',
  'pronoun',
  'conjunction',
  'other',
]

const POS = new Set<string>(BREAKDOWN_POS)

const POS_ALIAS: Record<string, BreakdownPos> = {
  adjective: 'adj',
  'phrasal verb': 'phrasal-verb',
  phrasalverb: 'phrasal-verb',
  'phrasal_verb': 'phrasal-verb',
}

export function sameSentence(left: string, right: string): boolean {
  return foldSentence(left) === foldSentence(right)
}

export function breakdownIsStale(card: Pick<Card, 'sentence' | 'breakdown'>): boolean {
  const source = card.breakdown?.sourceSentence?.trim()
  if (!card.breakdown || !source) return false
  return !sameSentence(source, card.sentence)
}

export function canBuildWordOrder(card: Pick<Card, 'breakdown'>): boolean {
  return (card.breakdown?.blocks.length ?? 0) >= 3
}

export function joinBlocks(blocks: WordOrderBlock[]): string {
  return blocks.map((block) => block.text.trim()).filter(Boolean).join(' ')
}

export function shuffleBlocks(blocks: WordOrderBlock[], random: () => number = Math.random): WordOrderBlock[] {
  const next = [...blocks]
  for (let index = next.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1))
    const current = next[index]
    next[index] = next[swap]
    next[swap] = current
  }
  if (next.length > 1 && next.every((block, index) => block.index === blocks[index].index)) {
    const first = next[0]
    next[0] = next[1]
    next[1] = first
  }
  return next
}

export function readBreakdown(raw: unknown, fallbackSentence = ''): SentenceBreakdown | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const tenseRaw = item.tense && typeof item.tense === 'object' ? (item.tense as Record<string, unknown>) : null
  const name = clip(tenseRaw?.name, 80)
  const formula = clip(tenseRaw?.formula, 80)
  const reason = clip(tenseRaw?.reason, 400)
  if (!name || !formula || !reason) return null

  const parsedBlocks = readBlocks(item.blocks)
  if (parsedBlocks.blocks.length < 2) return null
  const tokens = readTokens(item.tokens, parsedBlocks)
  if (!tokens.length) return null

  const studyTips = (Array.isArray(item.studyTips) ? item.studyTips : [])
    .map((tip) => clip(tip, 240))
    .filter(Boolean)
    .slice(0, 2)

  const analyzedAt = typeof item.analyzedAt === 'number' && Number.isFinite(item.analyzedAt) ? item.analyzedAt : Date.now()
  const sourceSentence = clip(item.sourceSentence, 400) || fallbackSentence.trim()
  return {
    tense: { name, formula, reason },
    blocks: parsedBlocks.blocks,
    tokens,
    studyTips,
    analyzedAt,
    sourceSentence,
  }
}

function readBlocks(raw: unknown): { blocks: WordOrderBlock[]; indexMap: Map<number, number> } {
  if (!Array.isArray(raw)) return { blocks: [], indexMap: new Map() }
  const parsed: { order: number; role: string; text: string; note?: string }[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const block = item as Record<string, unknown>
    const text = clip(block.text, 240)
    const role = clip(block.role, 80)
    if (!text || !role) continue
    const order = typeof block.index === 'number' && Number.isFinite(block.index) ? block.index : parsed.length
    const note = clip(block.note, 240)
    parsed.push(note ? { order, role, text, note } : { order, role, text })
  }
  parsed.sort((a, b) => a.order - b.order)
  const indexMap = new Map<number, number>()
  const blocks = parsed.map((block, index) => {
    indexMap.set(block.order, index)
    return block.note
      ? { index, role: block.role, text: block.text, note: block.note }
      : { index, role: block.role, text: block.text }
  })
  return { blocks, indexMap }
}

function readTokens(raw: unknown, parsed: { blocks: WordOrderBlock[]; indexMap: Map<number, number> }): BreakdownToken[] {
  if (!Array.isArray(raw)) return []
  const tokens: BreakdownToken[] = []
  const max = parsed.blocks.length - 1
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const token = item as Record<string, unknown>
    const text = clip(token.text, 80)
    const roleLabel = clip(token.roleLabel, 60)
    const explanation = clip(token.explanation, 400)
    if (!text || !roleLabel || !explanation) continue
    const chunk = typeof token.chunkIndex === 'number' && Number.isFinite(token.chunkIndex)
      ? Math.round(token.chunkIndex)
      : 0
    const mapped = parsed.indexMap.get(chunk)
    tokens.push({
      text,
      pos: readPos(token.pos),
      roleLabel,
      explanation,
      chunkIndex: mapped ?? Math.min(max, Math.max(0, chunk)),
    })
  }
  return tokens
}

function readPos(value: unknown): BreakdownPos {
  if (typeof value !== 'string') return 'other'
  const key = value.trim().toLowerCase()
  if (POS.has(key)) return key as BreakdownPos
  return POS_ALIAS[key] ?? 'other'
}

function foldSentence(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
