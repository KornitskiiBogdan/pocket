import { useMemo, useState } from 'react'
import type { Card, WordOrderBlock } from '../types'
import { shuffleBlocks } from '../lib/breakdown'

export function WordOrderBuilder({ card, onClose }: { card: Card; onClose: () => void }) {
  const blocks = card.breakdown?.blocks ?? []
  const prompt = card.sentenceTranslation.trim() || card.translation.trim()
  const [hintRoles, setHintRoles] = useState(true)
  const [pool, setPool] = useState(() => shuffleBlocks(blocks))
  const [placed, setPlaced] = useState<(WordOrderBlock | null)[]>(() => blocks.map(() => null))
  const [miss, setMiss] = useState<{ slot: number; note: string } | null>(null)
  const done = placed.every((block, index) => block?.index === blocks[index]?.index)
  const nextEmpty = placed.findIndex((block) => !block)

  const remaining = useMemo(() => {
    const used = new Set(placed.filter((block): block is WordOrderBlock => Boolean(block)).map((block) => block.index))
    return pool.filter((block) => !used.has(block.index))
  }, [placed, pool])

  if (blocks.length < 2) return null

  const place = (block: WordOrderBlock) => {
    if (done || nextEmpty < 0) return
    const expected = blocks[nextEmpty]
    const next = [...placed]
    next[nextEmpty] = block
    setPlaced(next)
    if (block.index !== expected.index) {
      setMiss({
        slot: nextEmpty,
        note: expected.note || `На этом месте нужен блок «${expected.role}».`,
      })
      return
    }
    setMiss(null)
  }

  const takeBack = (slot: number) => {
    if (!placed[slot]) return
    const next = [...placed]
    next[slot] = null
    setPlaced(next)
    setMiss(null)
  }

  const reset = () => {
    setPool(shuffleBlocks(blocks))
    setPlaced(blocks.map(() => null))
    setMiss(null)
  }

  return (
    <div className="word-order">
      <p className="eyebrow">Порядок слов</p>
      {prompt && <p className="word-order-prompt">{prompt}</p>}
      <label className="check">
        <input type="checkbox" checked={hintRoles} onChange={(event) => setHintRoles(event.target.checked)} />
        Подсказывать роли блоков
      </label>
      <ol className="word-slots">
        {blocks.map((block, index) => {
          const current = placed[index]
          const wrong = Boolean(current && current.index !== block.index)
          const right = Boolean(current && current.index === block.index)
          return (
            <li key={block.index}>
              <button
                type="button"
                className={['word-slot', current ? 'filled' : '', right ? 'ok' : '', wrong ? 'bad' : '', miss?.slot === index ? 'shake' : ''].filter(Boolean).join(' ')}
                onClick={() => takeBack(index)}
                disabled={!current}
              >
                <small>{hintRoles ? block.role : `Место ${index + 1}`}</small>
                <span>{current ? current.text : '…'}</span>
              </button>
            </li>
          )
        })}
      </ol>
      {miss && <p className="word-order-note" role="status">{miss.note}</p>}
      {done && <p className="word-order-ok" role="status">Порядок верный. Можно завершить проверку.</p>}
      <div className="word-tiles">
        {remaining.map((block) => (
          <button key={block.index} type="button" className="word-tile" onClick={() => place(block)}>
            {block.text}
          </button>
        ))}
      </div>
      <div className="row-actions">
        {done ? (
          <button className="primary" type="button" onClick={onClose}>Завершить проверку</button>
        ) : (
          <button className="ghost" type="button" onClick={reset}>Перемешать заново</button>
        )}
        <button className="text-button" type="button" onClick={onClose}>Закрыть</button>
      </div>
    </div>
  )
}
