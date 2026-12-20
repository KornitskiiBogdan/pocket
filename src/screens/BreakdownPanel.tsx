import { useState } from 'react'
import type { BreakdownToken, Card } from '../types'
import { useDeck } from '../context'
import { breakdownIsStale, canBuildWordOrder } from '../lib/breakdown'
import { analyzeSentence } from '../lib/gemini'
import { hasYandex } from '../lib/yandex'
import { WordOrderBuilder } from './WordOrderBuilder'

const FOCUS = new Set(['gerund', 'preposition', 'phrasal-verb', 'infinitive'])

export function BreakdownPanel({ card }: { card: Card }) {
  const { cards, settings, updateCard } = useDeck()
  const [open, setOpen] = useState(true)
  const [picked, setPicked] = useState<number | null>(null)
  const [building, setBuilding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const sentence = card.sentence.trim()
  if (!sentence) return null

  const ready = hasYandex(settings)
  const stale = breakdownIsStale(card)
  const breakdown = card.breakdown
  const token = picked !== null ? breakdown?.tokens[picked] : undefined

  const run = async () => {
    if (!ready || busy) return
    setBusy(true)
    setFailure('')
    try {
      const next = await analyzeSentence(sentence, settings, card.sentenceTranslation, card.term)
      const latest = cards.find((item) => item.id === card.id) ?? card
      await updateCard({ ...latest, breakdown: next, updatedAt: Date.now() })
      setOpen(true)
      setPicked(null)
      setBuilding(false)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Разбор не получился')
    } finally {
      setBusy(false)
    }
  }

  if (!breakdown) {
    return (
      <div className="breakdown">
        <button
          className="ghost"
          type="button"
          disabled={!ready || busy}
          title={ready ? 'Разобрать грамматику предложения' : 'Для разбора нужны ключ Яндекса, каталог и адрес функции'}
          onClick={() => { void run() }}
        >
          {busy ? 'Разбираю…' : 'Разобрать грамматику'}
        </button>
        {!ready && <p className="hint">Для разбора нужны ключ Яндекса, каталог и адрес функции.</p>}
        {failure && <p className="leech" role="alert">{failure}</p>}
      </div>
    )
  }

  return (
    <div className="breakdown">
      <div className="breakdown-bar">
        <button className="ghost small" type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          Разбор
        </button>
        {(stale || ready) && (
          <button
            className="icon-button"
            type="button"
            disabled={!ready || busy}
            title={stale ? 'Предложение изменилось — обновить разбор' : 'Обновить разбор'}
            aria-label={stale ? 'Предложение изменилось — обновить разбор' : 'Обновить разбор'}
            onClick={() => { void run() }}
          >
            {busy ? '…' : '↻'}
          </button>
        )}
      </div>
      {stale && <p className="hint">Предложение на карточке изменилось. Обновите разбор, чтобы схема совпала с новым текстом.</p>}
      {!ready && stale && <p className="hint">Для обновления нужны ключ Яндекса, каталог и адрес функции.</p>}
      {failure && <p className="leech" role="alert">{failure}</p>}
      {open && (
        <>
          <div className="tense-card">
            <p className="eyebrow">{breakdown.tense.name}</p>
            <p className="tense-formula">{breakdown.tense.formula}</p>
            <p>{breakdown.tense.reason}</p>
            <ol className="block-chain">
              {breakdown.blocks.map((block) => (
                <li key={block.index}>
                  <small>{block.role}</small>
                  <span>{block.text}</span>
                </li>
              ))}
            </ol>
          </div>
          <p className="breakdown-sentence">
            {breakdown.tokens.map((item, index) => (
              <TokenChip
                key={`${item.text}-${index}`}
                token={item}
                on={picked === index}
                onPick={() => setPicked((current) => (current === index ? null : index))}
              />
            ))}
          </p>
          {token && (
            <div className="token-detail">
              <p className="eyebrow">{token.roleLabel}</p>
              <p>{token.explanation}</p>
            </div>
          )}
          {breakdown.studyTips.length > 0 && (
            <div className="study-tips">
              <p className="eyebrow">Что подучить</p>
              <ul>
                {breakdown.studyTips.map((tip) => <li key={tip}>{tip}</li>)}
              </ul>
            </div>
          )}
          {canBuildWordOrder(card) && !building && (
            <button className="ghost" type="button" onClick={() => setBuilding(true)}>Собрать порядок слов</button>
          )}
          {building && <WordOrderBuilder card={card} onClose={() => setBuilding(false)} />}
        </>
      )}
    </div>
  )
}

function TokenChip({ token, on, onPick }: { token: BreakdownToken; on: boolean; onPick: () => void }) {
  const focus = FOCUS.has(token.pos)
  return (
    <button
      type="button"
      className={['token', `pos-${token.pos}`, focus ? 'focus' : '', on ? 'on' : ''].filter(Boolean).join(' ')}
      aria-pressed={on}
      onClick={onPick}
    >
      {token.text}
    </button>
  )
}
