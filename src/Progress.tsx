import { useEffect, useMemo, useRef, useState } from 'react'
import { db, type Progress } from './db'
import { go } from './App'

// tanggal lokal <-> 'YYYY-MM-DD' (jam 12 siang supaya aman dari pergantian DST)
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)
const nice = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fmt = (n: number) => n.toLocaleString('en-US')

const WEEKS = 26

export default function ProgressPage() {
  const [p, setP] = useState<Progress | null>(null)
  const [goalInput, setGoalInput] = useState('')
  const [msg, setMsg] = useState('')
  const heatRef = useRef<HTMLDivElement>(null)
  // layar sempit: mulai dari minggu ini (paling kanan)
  useEffect(() => {
    if (heatRef.current) heatRef.current.scrollLeft = heatRef.current.scrollWidth
  }, [p])

  const load = () =>
    db.progress().then((x) => {
      setP(x)
      setGoalInput(x.goal ? String(x.goal) : '')
    })
  useEffect(() => {
    load()
  }, [])

  const stats = useMemo(() => {
    if (!p) return null
    const words = new Map(p.days.map((d) => [d.day, d.words]))
    const at = (d: Date) => words.get(key(d)) ?? 0
    const today = parse(p.today)
    // streak: hari berturut-turut dengan tulisan; hari ini belum menulis = streak kemarin masih hidup
    let streak = 0
    for (let d = at(today) ? today : addDays(today, -1); at(d) > 0; d = addDays(d, -1)) streak++
    let best = 0
    let run = 0
    let bestDay = { day: '', words: 0 }
    for (const d of p.days) if (d.words > bestDay.words) bestDay = d
    // streak terpanjang dalam data yang ada
    if (p.days.length) {
      for (let d = parse(p.days[0].day); d <= today; d = addDays(d, 1)) {
        run = at(d) > 0 ? run + 1 : 0
        best = Math.max(best, run)
      }
    }
    const sumFrom = (from: Date) => p.days.filter((d) => d.day >= key(from)).reduce((n, d) => n + d.words, 0)
    const monday = addDays(today, -((today.getDay() + 6) % 7))
    const last7 = Array.from({ length: 7 }, (_, i) => at(addDays(today, -i)))
    return {
      at,
      today,
      todayWords: at(today),
      streak,
      best,
      bestDay,
      week: sumFrom(monday),
      month: sumFrom(new Date(today.getFullYear(), today.getMonth(), 1, 12)),
      goalDays: p.goal ? last7.filter((w) => w >= p.goal).length : 0,
      max: Math.max(1, ...p.days.map((d) => d.words)),
    }
  }, [p])

  async function saveGoal(v = goalInput) {
    const n = Number(v || 0)
    const err = await db.setGoal(n)
    if (err) return setMsg(err)
    setMsg(n ? `Goal set: ${fmt(n)} words a day` : 'Goal removed')
    setGoalInput(n ? String(n) : '')
    load()
  }

  if (!p || !stats) return <div className="paper" />
  const { at, today } = stats
  const goal = p.goal
  // tingkat warna: relatif ke target kalau ada, kalau tidak ke hari terbaik
  const level = (w: number) => (!w ? 0 : Math.min(4, Math.max(1, Math.ceil((w / (goal || stats.max)) * (goal ? 3 : 4)))))

  // kalender: kolom = minggu (Senin di atas), 26 minggu terakhir sampai minggu ini
  const start = addDays(today, -((today.getDay() + 6) % 7) - (WEEKS - 1) * 7)
  const weeks = Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)))
  const pct = goal ? Math.min(100, Math.round((stats.todayWords / goal) * 100)) : 0
  const bookMax = Math.max(1, ...p.books.map((b) => b.words))

  return (
    <div className="paper page-enter">
      <nav className="topbar">
        <button className="link" onClick={() => go('/')}>
          ← My shelf
        </button>
        <span className="muted small">{fmt(p.total)} words written with Shiori</span>
      </nav>
      <div className="log">
        <p className="eyebrow">Writing log</p>
        <h1 className="page-title">Your progress</h1>

        <div className="log-stats">
          <div className="log-card today">
            <span className="log-label">Today</span>
            <strong>{fmt(stats.todayWords)}</strong>
            <span className="log-sub">{goal ? `of ${fmt(goal)} words` : 'words'}</span>
            {goal > 0 && (
              <span className="log-bar">
                <span style={{ width: `${pct}%` }} className={pct >= 100 ? 'done' : ''} />
              </span>
            )}
            {goal > 0 && stats.todayWords >= goal && <span className="log-sub done-msg">Goal reached ✻</span>}
          </div>
          <div className="log-card">
            <span className="log-label">Streak</span>
            <strong>{stats.streak}</strong>
            <span className="log-sub">{stats.streak === 1 ? 'day' : 'days'} in a row · best {stats.best}</span>
          </div>
          <div className="log-card">
            <span className="log-label">This week</span>
            <strong>{fmt(stats.week)}</strong>
            <span className="log-sub">{goal ? `goal met ${stats.goalDays} of the last 7 days` : 'words since Monday'}</span>
          </div>
          <div className="log-card">
            <span className="log-label">This month</span>
            <strong>{fmt(stats.month)}</strong>
            <span className="log-sub">{stats.bestDay.words ? `best day ${fmt(stats.bestDay.words)} · ${parse(stats.bestDay.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'words'}</span>
          </div>
        </div>

        <section className="log-section">
          <div className="log-section-head">
            <h2>Last 6 months</h2>
            <span className="log-legend">
              less
              {[0, 1, 2, 3, 4].map((l) => (
                <i key={l} className={`lv${l}`} />
              ))}
              more
            </span>
          </div>
          <div className="heat-scroll" ref={heatRef}>
            <div className="heat">
              <div className="heat-days" aria-hidden>
                <span />
                <span>Mon</span>
                <span />
                <span>Wed</span>
                <span />
                <span>Fri</span>
                <span />
                <span />
              </div>
              {weeks.map((week, i) => {
                const first = week.find((d) => d.getDate() === 1)
                return (
                  <div key={i} className="heat-col">
                    <span className="heat-month">{first || i === 0 ? (first ?? week[0]).toLocaleDateString('en-GB', { month: 'short' }) : ''}</span>
                    {week.map((d) => {
                      const w = at(d)
                      const future = d > today
                      return (
                        <i
                          key={key(d)}
                          className={`lv${future ? 'x' : level(w)} ${key(d) === p.today ? 'is-today' : ''}`}
                          title={future ? '' : `${nice(d)}: ${w ? `${fmt(w)} words` : 'no writing'}`}
                        />
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
          <p className="hint">Counts the words you add to paragraphs and quotes. Deleting while revising never lowers a day.</p>
        </section>

        <div className="log-two">
          <section className="log-section">
            <h2>Last 30 days by book</h2>
            {p.books.length === 0 ? (
              <p className="muted small">Nothing yet. Words show up here as soon as you write.</p>
            ) : (
              <ul className="log-books">
                {p.books.map((b, i) => (
                  <li key={(b.bookId ?? 'x') + i}>
                    <button disabled={!b.bookId} onClick={() => b.bookId && go(`/book/${b.bookId}`)}>
                      <span className="log-book-title">{b.title || 'Untitled'}</span>
                      <span className="log-book-bar">
                        <span style={{ width: `${(b.words / bookMax) * 100}%`, background: b.color }} />
                      </span>
                      <span className="muted small">{fmt(b.words)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="log-section">
            <h2>Daily goal</h2>
            <form
              className="goal-form"
              onSubmit={(e) => {
                e.preventDefault()
                saveGoal()
              }}
            >
              <input type="number" min={0} max={20000} step={50} placeholder="e.g. 500" value={goalInput} onChange={(e) => setGoalInput(e.target.value)} />
              <span className="muted small">words a day</span>
              <button className="primary-btn">Save</button>
            </form>
            <div className="goal-presets">
              {[250, 500, 1000, 1667].map((n) => (
                <button key={n} className={goal === n ? 'on' : ''} onClick={() => saveGoal(String(n))}>
                  {fmt(n)}
                </button>
              ))}
              {goal > 0 && (
                <button className="link" onClick={() => saveGoal('0')}>
                  No goal
                </button>
              )}
            </div>
            <p className="hint">{msg || '1,667 a day is the NaNoWriMo pace: a 50,000-word novel in a month.'}</p>
          </section>
        </div>
      </div>
    </div>
  )
}
