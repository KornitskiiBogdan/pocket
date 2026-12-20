import { describe, expect, it } from 'vitest'
import { createCard } from './card'
import { mergeByRecency, parseDeckFile, serializeDeck } from './deckFile'

describe('deck file', () => {
  it('keeps the newer copy when the same card arrives from another device', () => {
    const older = createCard({ term: 'reluctant', sentence: 'She was reluctant.', now: 10, createdAt: 10 })
    older.translation = 'старое'
    older.updatedAt = 10
    const newer = { ...older, translation: 'неохотно', updatedAt: 20, step: 3 }
    const localOnly = createCard({ term: 'nudge', sentence: 'A small nudge.', now: 15, createdAt: 15 })
    const merged = mergeByRecency([older, localOnly], [newer])
    const terms = Object.fromEntries(merged.map((card) => [card.term, card.translation || card.step]))
    expect(terms.reluctant).toBe('неохотно')
    expect(merged.map((card) => card.term).sort()).toEqual(['nudge', 'reluctant'])
  })

  it('reads a deck file back with the schedule intact', () => {
    const card = createCard({ term: 'outcome', sentence: 'The outcome was fair.', now: 5, createdAt: 5 })
    card.step = 4
    card.intervalMinutes = 1440
    const parsed = parseDeckFile(serializeDeck([card], 8))
    expect(parsed.dailyNewLimit).toBe(8)
    expect(parsed.cards[0].step).toBe(4)
    expect(parsed.cards[0].term).toBe('outcome')
    expect(parsed.cards[0].breakdown).toBeUndefined()
  })

  it('keeps a cached sentence breakdown and still reads an old deck', () => {
    const card = createCard({ term: 'weekend', sentence: 'She looks forward to the weekend.', now: 5, createdAt: 5 })
    card.breakdown = {
      tense: { name: 'Present Simple', formula: 'S + V', reason: 'Привычка.' },
      blocks: [
        { index: 0, role: 'Подлежащее (S)', text: 'She' },
        { index: 1, role: 'Сказуемое (V)', text: 'looks forward to' },
        { index: 2, role: 'Дополнение (O)', text: 'the weekend.' },
      ],
      tokens: [
        { text: 'She', pos: 'pronoun', roleLabel: 'Местоимение', explanation: 'Подлежащее.', chunkIndex: 0 },
        { text: 'looks forward to', pos: 'phrasal-verb', roleLabel: 'Фразовый глагол', explanation: 'Устойчивая связка.', chunkIndex: 1 },
      ],
      studyTips: ['Фразовые глаголы'],
      analyzedAt: 9,
      sourceSentence: 'She looks forward to the weekend.',
    }
    const parsed = parseDeckFile(serializeDeck([card], 8))
    expect(parsed.cards[0].breakdown?.tense.name).toBe('Present Simple')
    expect(parsed.cards[0].breakdown?.blocks).toHaveLength(3)

    const legacy = parseDeckFile({
      cards: [{ id: 'old', term: 'nudge', sentence: 'A small nudge.' }],
    })
    expect(legacy.cards[0].breakdown).toBeUndefined()
  })
})
