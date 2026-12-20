import { describe, expect, it } from 'vitest'
import { breakdownIsStale, canBuildWordOrder, joinBlocks, readBreakdown, shuffleBlocks } from './breakdown'

const sample = {
  tense: {
    name: 'Present Simple',
    formula: 'S + V',
    reason: 'Речь о привычке.',
  },
  blocks: [
    { index: 1, role: 'Подлежащее (S)', text: 'She', note: 'Кто действует.' },
    { index: 2, role: 'Сказуемое (V)', text: 'looks forward to', note: 'Фразовый глагол.' },
    { index: 3, role: 'Дополнение (O)', text: 'the weekend.', note: 'После to нужен герундий или существительное.' },
  ],
  tokens: [
    { text: 'She', pos: 'pronoun', roleLabel: 'Местоимение', explanation: 'Подлежащее.', chunkIndex: 1 },
    { text: 'looks forward to', pos: 'phrasal-verb', roleLabel: 'Фразовый глагол', explanation: 'После to идёт существительное.', chunkIndex: 2 },
    { text: 'the', pos: 'article', roleLabel: 'Артикль', explanation: 'Конкретные выходные.', chunkIndex: 3 },
    { text: 'weekend.', pos: 'noun', roleLabel: 'Существительное', explanation: 'Дополнение.', chunkIndex: 3 },
  ],
  studyTips: ['Фразовые глаголы с to', 'Артикли'],
  analyzedAt: 10,
  sourceSentence: 'She looks forward to the weekend.',
}

describe('sentence breakdown', () => {
  it('reads a stored breakdown and remaps 1-based block indexes', () => {
    const breakdown = readBreakdown(sample)
    expect(breakdown?.blocks.map((block) => block.index)).toEqual([0, 1, 2])
    expect(breakdown?.tokens[1].chunkIndex).toBe(1)
    expect(breakdown?.sourceSentence).toBe('She looks forward to the weekend.')
  })

  it('drops a broken payload and keeps old cards without the field', () => {
    expect(readBreakdown(null)).toBeNull()
    expect(readBreakdown({ tense: { name: 'Present' } })).toBeNull()
    expect(canBuildWordOrder({})).toBe(false)
  })

  it('accepts a Yandex answer with missing labels and alternate keys', () => {
    const breakdown = readBreakdown({
      breakdown: {
        tense: 'Present Simple',
        wordOrder: [
          { role: 'Подлежащее (S)', phrase: 'She' },
          { role: 'Сказуемое (V)', phrase: 'looks forward to the weekend.' },
        ],
        words: [
          { word: 'She', pos: 'местоимение' },
          { word: 'looks forward to', pos: 'фразовый глагол', explanation: 'После to идёт существительное.' },
        ],
        tips: 'Фразовые глаголы с to',
      },
    }, 'She looks forward to the weekend.')
    expect(breakdown?.tense.name).toBe('Present Simple')
    expect(breakdown?.blocks).toHaveLength(2)
    expect(breakdown?.tokens[1].pos).toBe('phrasal-verb')
    expect(breakdown?.studyTips).toEqual(['Фразовые глаголы с to'])
  })

  it('fills tokens from the sentence when the model omitted them', () => {
    const breakdown = readBreakdown({
      tense: { name: 'Present Simple', formula: 'S + V' },
      blocks: [{ text: 'She looks forward to the weekend.' }],
    }, 'She looks forward to the weekend.')
    expect(breakdown?.tokens.map((token) => token.text)).toEqual(['She', 'looks', 'forward', 'to', 'the', 'weekend'])
  })

  it('notices when the example sentence was edited', () => {
    const breakdown = readBreakdown(sample)!
    expect(breakdownIsStale({ sentence: 'She looks forward to the weekend.', breakdown })).toBe(false)
    expect(breakdownIsStale({ sentence: 'She is looking forward to Friday.', breakdown })).toBe(true)
    expect(canBuildWordOrder({ breakdown })).toBe(true)
  })

  it('joins blocks back into the sentence and does not start shuffled in order', () => {
    const breakdown = readBreakdown(sample)!
    expect(joinBlocks(breakdown.blocks)).toBe('She looks forward to the weekend.')
    const shuffled = shuffleBlocks(breakdown.blocks, () => 0)
    expect(shuffled.map((block) => block.index)).not.toEqual([0, 1, 2])
    expect(shuffled.map((block) => block.index).sort()).toEqual([0, 1, 2])
  })
})
