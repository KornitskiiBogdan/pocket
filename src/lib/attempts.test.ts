import { describe, expect, it } from 'vitest'
import type { SentenceAttempt } from '../types'
import { addAttempt, ATTEMPT_LIMIT, normalizeAttempts, readNotes } from './attempts'

function attempt(over: Partial<SentenceAttempt> = {}): SentenceAttempt {
  return {
    id: 'a1',
    cardId: 'card',
    term: 'reluctant',
    said: 'She is reluctant leave',
    target: 'She was reluctant to leave.',
    russian: 'Она не хотела уходить.',
    grade: 'hard',
    at: 10,
    ...over,
  }
}

describe('sentence attempts', () => {
  it('keeps a real miss and drops an exact copy or a double tap', () => {
    const first = addAttempt([], attempt())
    expect(first).toHaveLength(1)
    expect(addAttempt(first, attempt({ id: 'a2', said: 'She was reluctant to leave.', at: 11 }))).toBe(first)
    expect(addAttempt(first, attempt({ id: 'a3', at: 12 }))).toBe(first)
    const next = addAttempt(first, attempt({ id: 'a4', said: 'She reluctant to leave', at: 13 }))
    expect(next.map((item) => item.id)).toEqual(['a1', 'a4'])
  })

  it('keeps only the latest attempts', () => {
    const many = Array.from({ length: ATTEMPT_LIMIT + 5 }, (_, index) => attempt({
      id: `id${index}`,
      said: `She go ${index}`,
      at: index + 1,
    }))
    const stored = many.reduce(addAttempt, [] as SentenceAttempt[])
    expect(stored).toHaveLength(ATTEMPT_LIMIT)
    expect(stored[0].id).toBe('id5')
  })

  it('drops junk, exact matches and notes that are only typos', () => {
    const clean = normalizeAttempts([
      attempt(),
      { said: 'She was reluctant to leave', target: 'She was reluctant to leave.', grade: 'again', at: 2 },
      { said: 'no grade', target: 'She left.', at: 3 },
      null,
    ])
    expect(clean.map((item) => item.said)).toEqual(['She is reluctant leave'])

    const notes = readNotes({
      notes: [
        { kind: 'Опечатка', rule: 'Буква.', examples: [{ said: 'reluctent', fix: 'reluctant', why: '' }] },
        {
          kind: 'Предлог',
          rule: 'После reluctant нужен to и инфинитив.',
          examples: [
            { said: 'reluctant leave', fix: 'reluctant to leave', why: 'Пропущен to.' },
            { said: 'to leave', fix: 'to leave', why: 'То же самое.' },
          ],
        },
        { kind: 'Время', rule: '', examples: [{ said: 'is', fix: 'was', why: '' }] },
      ],
    })
    expect(notes).toEqual([
      {
        kind: 'Предлог',
        rule: 'После reluctant нужен to и инфинитив.',
        examples: [{ said: 'reluctant leave', fix: 'reluctant to leave', why: 'Пропущен to.' }],
      },
    ])
  })
})
