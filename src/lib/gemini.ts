import type { SentenceBreakdown, Settings } from '../types'
import { readBreakdown } from './breakdown'
import { complete } from './yandex'
import { DEFAULT_SETTINGS, textModel } from './settings'

export interface Enriched {
  partOfSpeech: string
  translation: string
  sentence: string
  sentenceTranslation: string
  imagePrompt: string
  imageQuery: string
  abstract: boolean
}

const SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          partOfSpeech: { type: 'string' },
          translation: { type: 'string' },
          sentence: { type: 'string' },
          sentenceTranslation: { type: 'string' },
          imagePrompt: { type: 'string' },
          abstract: { type: 'boolean' },
        },
        required: ['term', 'partOfSpeech', 'translation', 'sentence', 'sentenceTranslation', 'imagePrompt', 'abstract'],
      },
    },
  },
  required: ['cards'],
}

export function localImagePrompt(term: string, sentence: string): string {
  return `A simple everyday scene that makes the meaning of "${term}" obvious. Context: ${sentence || term}.`
}

export async function enrich(
  items: { term: string; sentence: string; gloss?: string }[],
  settings: Settings,
  onProgress?: (done: number, total: number) => void,
): Promise<Enriched[]> {
  const size = 6
  const chunks: { term: string; sentence: string; gloss?: string }[][] = []
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size))
  const results: Enriched[][] = new Array(chunks.length)
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < chunks.length) {
      const index = next++
      results[index] = await enrichChunk(chunks[index], settings)
      done += chunks[index].length
      onProgress?.(done, items.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(ENRICH_PARALLEL, chunks.length) }, worker))
  return results.flat()
}

const ENRICH_PARALLEL = 1

export interface SentenceCheck {
  ok: boolean
  corrected: string
  natural: string
  comment: string
}

const CHECK_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    corrected: { type: 'string' },
    natural: { type: 'string' },
    comment: { type: 'string' },
  },
  required: ['ok', 'corrected', 'natural', 'comment'],
}

export async function checkSentence(
  card: { term: string; translation: string },
  text: string,
  settings: Settings,
  aim?: { sentence: string; sentenceTranslation: string },
): Promise<SentenceCheck> {
  const task = aim
    ? `The learner sees only this Russian sentence and is trying to say it in English: ${JSON.stringify(aim.sentenceTranslation)}
The English sentence from the card is: ${JSON.stringify(aim.sentence)}
The target expression "${card.term}" should appear. Accept small speech-to-text mistakes. ok is true when the meaning matches and the target is used.`
    : `The learner wrote or said one sentence to practise the target expression.
Target: "${card.term}"${card.translation ? ` (meaning: ${card.translation})` : ''}`
  const prompt = `You are a friendly English tutor for a Russian speaker moving from B1 to B2.
${task}
Learner sentence: ${JSON.stringify(text)}

Return JSON:
- ok: ${aim
    ? 'true when the spoken sentence matches the Russian meaning and uses the target, even with small recognition errors'
    : 'true only if the sentence is grammatical AND uses the target with the right meaning'}
- corrected: the learner sentence with the minimum changes needed; copy it unchanged if it is already correct
- natural: how a native speaker would most likely say the same idea, keeping the target expression
- comment: in Russian, at most two short sentences. Name the main mistake and the rule, or say what is good. Do not repeat the corrected sentence.`
  let parsed: unknown
  try {
    parsed = parseJson(await generate(settings, prompt, CHECK_SCHEMA))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!/schema|mime|json|invalid|unknown/i.test(message)) throw error
    parsed = parseJson(await generate(settings, prompt, null))
  }
  const raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  const corrected = clip(raw.corrected, 400) || text.trim()
  return {
    ok: raw.ok === true,
    corrected,
    natural: clip(raw.natural, 400) || corrected,
    comment: clip(raw.comment, 400),
  }
}

const BREAKDOWN_SCHEMA = {
  type: 'object',
  properties: {
    tense: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        formula: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['name', 'formula', 'reason'],
    },
    blocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'number' },
          role: { type: 'string' },
          text: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['index', 'role', 'text'],
      },
    },
    tokens: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          pos: { type: 'string' },
          roleLabel: { type: 'string' },
          explanation: { type: 'string' },
          chunkIndex: { type: 'number' },
        },
        required: ['text', 'pos', 'roleLabel', 'explanation', 'chunkIndex'],
      },
    },
    studyTips: { type: 'array', items: { type: 'string' } },
  },
  required: ['tense', 'blocks', 'tokens', 'studyTips'],
}

/** Grammar of the card's example sentence, for a B1 learner moving to B2. */
export async function analyzeSentence(
  sentence: string,
  settings: Settings,
  translation?: string,
  targetWord?: string,
): Promise<SentenceBreakdown> {
  const source = sentence.trim()
  if (!source) throw new Error('На карточке нет предложения')
  const prompt = `You explain one English sentence to a Russian speaker moving from B1 to B2.
Analyse the model sentence, not a learner attempt. Use the Russian translation only to confirm the meaning.

English sentence: ${JSON.stringify(source)}
Russian translation: ${JSON.stringify(translation?.trim() || '')}
Target expression on the card: ${JSON.stringify(targetWord?.trim() || '')}

Return only JSON, with these exact keys:
{
  "tense": { "name": "Present Simple", "formula": "S + V", "reason": "..." },
  "blocks": [{ "index": 0, "role": "Подлежащее (S)", "text": "She", "note": "..." }],
  "tokens": [{ "text": "She", "pos": "pronoun", "roleLabel": "Местоимение", "explanation": "...", "chunkIndex": 0 }],
  "studyTips": ["..."]
}
- tense.name: the tense or construction in English, for example "Present Perfect Continuous" or "to-infinitive after adjective"
- tense.formula: a short pattern, for example "have/has + been + V-ing"
- tense.reason: in simple Russian, why this form is used here
- blocks: syntactic chunks in the exact word order of the sentence. Roles in Russian, for example "Подлежащее (S)", "Сказуемое (V)", "Дополнение (O)", "Обстоятельство места/времени (M)". Join block.text values with spaces and you must recover the original sentence, including punctuation attached to the neighbouring words. index starts at 0. note: one short Russian sentence why this chunk sits in this place.
- tokens: words or fixed phrases such as "look forward to" or "avoiding". pos must be one of: noun, verb, adj, adverb, preposition, gerund, infinitive, phrasal-verb, article, pronoun, conjunction, other. Pay special attention to gerunds, infinitives, dependent prepositions after verbs and adjectives, and phrasal verbs. roleLabel is a short Russian tag, for example "Герундий (-ing)", "Зависимый предлог", "Фразовый глагол". explanation is 1–2 simple Russian sentences about the rule that B1 learners often miss. chunkIndex is the index of the block that contains this token.
- studyTips: 1 or 2 short Russian topics worth revising from this sentence.

Write reason, note, roleLabel, explanation and studyTips in plain Russian. Focus on rules that cause mistakes at B1→B2.`
  const breakdown = await requestBreakdown(settings, prompt, source)
  if (breakdown) return breakdown
  const retry = `${prompt}

The previous answer was incomplete or used different keys. Return the full JSON object again, with tense, blocks, tokens and studyTips. Do not wrap it in markdown.`
  const second = await requestBreakdown(settings, retry, source)
  if (!second) throw new Error('Яндекс прислал неполный разбор')
  return second
}

async function requestBreakdown(settings: Settings, prompt: string, source: string): Promise<SentenceBreakdown | null> {
  let parsed: unknown
  try {
    parsed = parseJson(await generate(settings, prompt, BREAKDOWN_SCHEMA, 'smart', 6000))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!/schema|mime|json|invalid|unknown|не json/i.test(message)) throw error
    try {
      parsed = parseJson(await generate(settings, prompt, null, 'smart', 6000))
    } catch {
      return null
    }
  }
  const breakdown = readBreakdown(parsed, source)
  return breakdown ? { ...breakdown, analyzedAt: Date.now(), sourceSentence: source } : null
}

const READING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    paragraphs: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'paragraphs'],
}

export async function generateReading(
  request: { topic: string; words: string[]; length: 'short' | 'long' },
  settings: Settings,
): Promise<{ title: string; body: string }> {
  const size = request.length === 'short' ? '150-180' : '280-320'
  const weave = request.words.length
    ? `Use each of these expressions naturally at least once, exactly as written or in a natural grammatical form: ${request.words.map((word) => `"${word}"`).join(', ')}. Do not highlight them or explain them.`
    : ''
  const prompt = `Write an original reading text for a Russian speaker learning English, level B1+ moving to B2.
Topic: ${request.topic || 'everyday life'}.
Length: ${size} words, 3-5 short paragraphs. Natural modern English, like a magazine article or a blog post, with a few useful phrasal verbs and collocations a B2 learner should know. Avoid rare idioms and long academic words.
${weave}
Return JSON: "title" — a short English title, "paragraphs" — the paragraphs as separate strings.`
  let parsed: unknown
  try {
    parsed = parseJson(await generate(settings, prompt, READING_SCHEMA))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!/schema|mime|json|invalid|unknown/i.test(message)) throw error
    parsed = parseJson(await generate(settings, prompt, null))
  }
  const raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  const paragraphs = Array.isArray(raw.paragraphs)
    ? raw.paragraphs.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
    : []
  if (!paragraphs.length) throw new Error('Яндекс не прислал текст')
  return { title: clip(raw.title, 120) || request.topic || 'Текст', body: paragraphs.join('\n\n') }
}

const TRANSLATION_SCHEMA = {
  type: 'object',
  properties: {
    paragraphs: { type: 'array', items: { type: 'string' } },
  },
  required: ['paragraphs'],
}

export function textParagraphs(body: string): string[] {
  return body.split(/\n\s*\n|\r?\n/).map((item) => item.trim()).filter(Boolean)
}

/** Russian translation of a reading text, one paragraph per source paragraph. */
export async function translateReading(body: string, settings: Settings): Promise<string> {
  const paragraphs = textParagraphs(body)
  if (!paragraphs.length) throw new Error('Нечего переводить')
  const prompt = `Translate this English text into natural Russian for a learner who sometimes understands every word and still misses the sentence.
Return JSON with "paragraphs": exactly ${paragraphs.length} strings, one Russian paragraph per input paragraph, same order. No titles, no notes, no vocabulary list.

Input paragraphs:
${JSON.stringify(paragraphs)}`
  let parsed: unknown
  try {
    parsed = parseJson(await generate(settings, prompt, TRANSLATION_SCHEMA))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!/schema|mime|json|invalid|unknown/i.test(message)) throw error
    parsed = parseJson(await generate(settings, prompt, null))
  }
  const raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  const russian = Array.isArray(raw.paragraphs)
    ? raw.paragraphs.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
    : []
  if (!russian.length) throw new Error('Яндекс не прислал перевод')
  return russian.join('\n\n')
}

async function enrichChunk(items: { term: string; sentence: string; gloss?: string }[], settings: Settings): Promise<Enriched[]> {
  const prompt = `You create Russian glosses for an English learner moving from B1 to B2.
Return JSON with a "cards" array of the same length and order as the input.
For each item:
- term: copy the input term exactly
- partOfSpeech: a short Russian label, one of: сущ., гл., прил., нареч., местоим., предл., союз, фраза
- translation: a short natural Russian translation of the term only, not of the whole sentence. If "gloss" is present, it is the English definition and decides the meaning
- sentence: if the input sentence is non-empty, copy it exactly. If it is empty, write ONE clear English sentence at B1–B2 level that contains the term exactly as written. Never copy "gloss" into the sentence
- sentenceTranslation: a natural Russian translation of that sentence
- imagePrompt: one English sentence describing a simple concrete scene that makes the term's meaning obvious. No text in the scene.
- abstract: true if a photo found by searching the term itself would NOT show the meaning: feelings, attitudes, qualities, ideas, abstract verbs and linking phrases (e.g. "reluctant", "outcome", "tend to", "get round to", "nevertheless"). false for things, people, places and visible actions (e.g. "bridesmaid", "plastic bag", "doze off").

Input:
${JSON.stringify(items)}`
  let parsed: unknown
  try {
    parsed = parseJson(await generate(settings, prompt, SCHEMA, 'fast'))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!/schema|mime|json|invalid|unknown/i.test(message)) throw error
    parsed = parseJson(await generate(settings, prompt, null, 'fast'))
  }
  const cards = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
      ? (parsed as { cards: unknown[] }).cards
      : []
  return items.map((item, index) => blend(item, cards[index]))
}

function blend(item: { term: string; sentence: string }, raw: unknown): Enriched {
  const ai = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const sentence = item.sentence.trim() || clip(ai.sentence, 400)
  return {
    partOfSpeech: clip(ai.partOfSpeech, 24),
    translation: clip(ai.translation, 200),
    sentence,
    sentenceTranslation: clip(ai.sentenceTranslation, 400),
    imagePrompt: clip(ai.imagePrompt, 500) || localImagePrompt(item.term, sentence),
    imageQuery: item.term,
    abstract: ai.abstract === true,
  }
}

async function generate(settings: Settings, prompt: string, schema: object | null, tier: 'smart' | 'fast' = 'smart', maxTokens = 4000): Promise<string> {
  const model = textModel(tier === 'fast' ? settings.fastModel : settings.textModel, tier === 'fast' ? DEFAULT_SETTINGS.fastModel : DEFAULT_SETTINGS.textModel)
  try {
    return await complete(prompt, settings, model, schema, maxTokens)
  } catch (error) {
    const fast = textModel(settings.fastModel, DEFAULT_SETTINGS.fastModel)
    if (tier === 'fast' || model === fast) throw error
    return complete(prompt, settings, fast, schema, maxTokens)
  }
}

export function parseJson(text: string): unknown {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    return JSON.parse(clean)
  } catch {
    const start = clean.search(/[{[]/)
    const end = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'))
    if (start >= 0 && end > start) return JSON.parse(clean.slice(start, end + 1))
    throw new Error('Яндекс прислал не json')
  }
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
