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
  phrasal_verb: 'phrasal-verb',
  существительное: 'noun',
  глагол: 'verb',
  прилагательное: 'adj',
  наречие: 'adverb',
  предлог: 'preposition',
  герундий: 'gerund',
  инфинитив: 'infinitive',
  'фразовый глагол': 'phrasal-verb',
  артикль: 'article',
  местоимение: 'pronoun',
  союз: 'conjunction',
}

const POS_LABEL: Record<BreakdownPos, string> = {
  noun: 'Существительное',
  verb: 'Глагол',
  adj: 'Прилагательное',
  adverb: 'Наречие',
  preposition: 'Предлог',
  gerund: 'Герундий (-ing)',
  infinitive: 'Инфинитив',
  'phrasal-verb': 'Фразовый глагол',
  article: 'Артикль',
  pronoun: 'Местоимение',
  conjunction: 'Союз',
  other: 'Слово',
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
  const item = unwrap(raw)
  if (!item) return null
  const tense = readTense(item)
  if (!tense) return null

  const parsedBlocks = readBlocks(firstList(item, ['blocks', 'wordOrder', 'chunks', 'syntax']))
  let blocks = parsedBlocks.blocks
  if (!blocks.length && fallbackSentence.trim()) {
    blocks = [{ index: 0, role: 'Предложение', text: fallbackSentence.trim() }]
  }
  if (!blocks.length) return null

  const indexMap = blocks.length === parsedBlocks.blocks.length ? parsedBlocks.indexMap : new Map(blocks.map((block) => [block.index, block.index]))
  let tokens = readTokens(firstList(item, ['tokens', 'words', 'items']), { blocks, indexMap })
  if (!tokens.length) tokens = tokensFromSentence(fallbackSentence || joinBlocks(blocks), blocks)
  if (!tokens.length) return null

  const studyTips = readTips(item.studyTips ?? item.tips)
  const analyzedAt = typeof item.analyzedAt === 'number' && Number.isFinite(item.analyzedAt) ? item.analyzedAt : Date.now()
  const sourceSentence = textOf(item.sourceSentence, 400) || fallbackSentence.trim()
  return {
    tense,
    blocks,
    tokens,
    studyTips,
    analyzedAt,
    sourceSentence,
  }
}

function unwrap(raw: unknown): Record<string, unknown> | null {
  if (Array.isArray(raw)) return raw.length === 1 ? unwrap(raw[0]) : null
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (item.tense || item.blocks || item.tokens || item.wordOrder) return item
  for (const key of ['breakdown', 'analysis', 'result', 'data']) {
    const nested = unwrap(item[key])
    if (nested) return nested
  }
  return item
}

function readTense(item: Record<string, unknown>): SentenceBreakdown['tense'] | null {
  const raw = item.tense ?? item.time ?? item.grammar
  if (typeof raw === 'string' && raw.trim()) {
    return {
      name: raw.trim().slice(0, 80),
      formula: raw.trim().slice(0, 80),
      reason: 'В этом предложении использована эта грамматическая форма.',
    }
  }
  if (!raw || typeof raw !== 'object') {
    const name = textOf(item.tenseName ?? item.name, 80)
    if (!name) return null
    return {
      name,
      formula: textOf(item.formula ?? item.pattern, 80) || name,
      reason: textOf(item.reason ?? item.why, 400) || 'В этом предложении использована эта грамматическая форма.',
    }
  }
  const tense = raw as Record<string, unknown>
  const name = textOf(tense.name ?? tense.title ?? tense.tense, 80)
  const formula = textOf(tense.formula ?? tense.pattern ?? tense.scheme ?? tense.form, 80)
  const reason = textOf(tense.reason ?? tense.why ?? tense.explanation, 400)
  if (!name && !formula) return null
  return {
    name: name || formula,
    formula: formula || name,
    reason: reason || 'В этом предложении использована эта грамматическая форма.',
  }
}

function readBlocks(raw: unknown): { blocks: WordOrderBlock[]; indexMap: Map<number, number> } {
  const list = asList(raw)
  const parsed: { order: number; role: string; text: string; note?: string }[] = []
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      parsed.push({ order: parsed.length, role: `Блок ${parsed.length + 1}`, text: item.trim().slice(0, 240) })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const block = item as Record<string, unknown>
    const text = textOf(block.text ?? block.phrase ?? block.chunk ?? block.words ?? block.value, 240)
    if (!text) continue
    const role = textOf(block.role ?? block.label ?? block.name, 80) || `Блок ${parsed.length + 1}`
    const order = numberOf(block.index ?? block.chunkIndex) ?? parsed.length
    const note = textOf(block.note ?? block.why ?? block.explanation, 240)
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
  const tokens: BreakdownToken[] = []
  const max = Math.max(0, parsed.blocks.length - 1)
  for (const item of asList(raw)) {
    if (typeof item === 'string' && item.trim()) {
      tokens.push({
        text: item.trim().slice(0, 80),
        pos: 'other',
        roleLabel: POS_LABEL.other,
        explanation: 'Слово из этого предложения.',
        chunkIndex: 0,
      })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const token = item as Record<string, unknown>
    const text = textOf(token.text ?? token.word ?? token.token ?? token.value, 80)
    if (!text) continue
    const pos = readPos(token.pos ?? token.partOfSpeech ?? token.type)
    const roleLabel = textOf(token.roleLabel ?? token.label ?? token.role ?? token.tag, 60) || POS_LABEL[pos]
    const explanation = textOf(token.explanation ?? token.comment ?? token.why ?? token.note, 400) || roleLabel
    const chunk = numberOf(token.chunkIndex ?? token.blockIndex ?? token.block) ?? 0
    const mapped = parsed.indexMap.get(chunk)
    tokens.push({
      text,
      pos,
      roleLabel,
      explanation,
      chunkIndex: mapped ?? Math.min(max, Math.max(0, chunk)),
    })
  }
  return tokens
}

function tokensFromSentence(sentence: string, blocks: WordOrderBlock[]): BreakdownToken[] {
  const tokens: BreakdownToken[] = []
  for (const block of blocks) {
    const parts = block.text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []
    for (const text of parts) {
      tokens.push({
        text,
        pos: 'other',
        roleLabel: block.role,
        explanation: block.note || 'Слово из этого блока предложения.',
        chunkIndex: block.index,
      })
    }
  }
  if (tokens.length) return tokens
  return (sentence.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).map((text) => ({
    text,
    pos: 'other' as const,
    roleLabel: POS_LABEL.other,
    explanation: 'Слово из этого предложения.',
    chunkIndex: 0,
  }))
}

function readTips(raw: unknown): string[] {
  if (typeof raw === 'string') return raw.trim() ? [raw.trim().slice(0, 240)] : []
  return asList(raw).map((tip) => textOf(tip, 240)).filter(Boolean).slice(0, 2)
}

function firstList(item: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (item[key] != null) return item[key]
  }
  return []
}

function asList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (raw && typeof raw === 'object') return Object.values(raw as Record<string, unknown>)
  return []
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

function textOf(value: unknown, max: number): string {
  if (typeof value === 'string') return value.trim().slice(0, max)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, max)
  if (Array.isArray(value)) return value.map((item) => textOf(item, max)).filter(Boolean).join(' ').slice(0, max)
  return ''
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value)
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Math.round(Number(value))
  return null
}
