import { useState } from 'react'
import { useDeck } from '../context'
import { attemptsForReview, loadReport, saveReport, type MistakeReport } from '../lib/attempts'
import { reviewMistakes } from '../lib/gemini'
import { hasYandex } from '../lib/yandex'

const WHEN = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

export function Mistakes() {
  const { attempts, settings, markAttemptsSeen } = useDeck()
  const [report, setReport] = useState<MistakeReport | null>(() => loadReport())
  const [looking, setLooking] = useState(false)
  const [failure, setFailure] = useState('')
  const fresh = attemptsForReview(attempts)
  const recent = [...attempts].reverse().slice(0, 12)

  const look = async () => {
    if (!fresh.length || looking) return
    if (!hasYandex(settings)) {
      setFailure('Для разбора нужны ключ Яндекса, каталог и адрес функции')
      return
    }
    setLooking(true)
    setFailure('')
    try {
      const notes = await reviewMistakes(fresh, settings)
      const next = { at: Date.now(), through: attempts.at(-1)?.at ?? Date.now(), notes }
      saveReport(next)
      markAttemptsSeen(next.through)
      setReport(next)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Разбор не удался')
    } finally {
      setLooking(false)
    }
  }

  return (
    <section className="panel">
      <p className="eyebrow">После «Трудно» и «Снова»</p>
      <h1>Разбор ошибок</h1>
      <p className="lead">
        Сюда попадает фраза, которую вы собрали сами. Разбор пропускает опечатки и называет грамматику: предлог, время, согласование. В следующий раз правится само правило.
      </p>
      {!attempts.length ? (
        <p className="hint">Пока пусто. В повторе включите «Вслух», нажмите «Трудно» или «Снова» и соберите фразу своими словами.</p>
      ) : (
        <>
          <div className="row-actions">
            <button className="primary" type="button" disabled={looking} onClick={() => { void look() }}>
              {looking ? 'Смотрю фразы…' : 'Разобрать'}
            </button>
          </div>
          <p className="hint">Собрано {attempts.length}. За раз разбираются последние {fresh.length}.</p>
          {failure && <p className="leech" role="alert">{failure}</p>}
          {report && (
            <div className="mistake-report">
              <p className="hint">Разбор от {WHEN.format(report.at)}. Опечатки пропущены.</p>
              {report.notes.length === 0 ? (
                <p className="lead">В этих фразах нет грамматики, которую стоит учить отдельно. Отличия похожи на опечатки или на другую верную формулировку.</p>
              ) : (
                <ul className="mistake-list">
                  {report.notes.map((note) => (
                    <li key={`${note.kind}:${note.rule}`} className="mistake">
                      <p className="eyebrow">{note.kind}</p>
                      <p>{note.rule}</p>
                      <ul>
                        {note.examples.map((example) => (
                          <li key={`${example.said}:${example.fix}`}>
                            <p className="mistake-said">{example.said}</p>
                            <p className="mistake-fix">{example.fix}</p>
                            {example.why && <p className="hint">{example.why}</p>}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <h2>Как собрали</h2>
          <ul className="attempt-list">
            {recent.map((item) => (
              <li key={item.id} className="attempt">
                {item.russian && <small>{item.russian}</small>}
                <p>{item.said}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
