import { useEffect, useState } from 'react'
import { db, type Book, type Chapter } from './db'
import { go } from './App'
import { ChapterBody } from './Reader'
import { excerpt, fmtDate } from './BookPage'

// Halaman baca-saja untuk teman yang dikirimi link. Bab berstatus "idea" tidak ikut tampil.
export default function Shared({ token, chapterId }: { token: string; chapterId: string }) {
  const [data, setData] = useState<{ book: Book; chapters: Chapter[] } | null | undefined>()

  useEffect(() => {
    db.shared(token).then((d) => {
      if (!d) return setData(null)
      const chapters = d.chapters.filter((c) => c.status !== 'idea')
      if (d.book.kind === 'journal') chapters.sort((a, b) => a.date - b.date)
      else chapters.sort((a, b) => a.order - b.order)
      setData({ book: d.book, chapters })
    }, () => setData(null))
  }, [token])

  if (data === undefined) return <div className="paper" />
  if (data === null)
    return (
      <div className="paper">
        <p className="muted center" style={{ paddingTop: 120 }}>
          This link is no longer available.
        </p>
      </div>
    )

  const { book, chapters } = data
  const journal = book.kind === 'journal'
  const base = `#/s/${token}`
  const i = chapters.findIndex((c) => c.id === chapterId)
  const ch = chapters[i]

  if (!ch)
    return (
      <div className="paper page-enter">
        <header className="book-head" style={{ marginTop: 60 }}>
          <div className="mini-cover" style={{ '--c': book.color } as React.CSSProperties}>
            <span>{book.title}</span>
          </div>
          <div>
            <p className="eyebrow">{journal ? 'Journal' : 'Novel'}</p>
            <h1>{book.title}</h1>
            <p className="muted">
              {chapters.length} {journal ? 'entries' : 'chapters'}
            </p>
          </div>
        </header>
        <ol className="chapters">
          {chapters.map((c, n) => (
            <li key={c.id}>
              <button className="chapter-main" onClick={() => go(`/s/${token}/${c.id}`)}>
                <span className="ch-num">{journal ? '' : `${n + 1}.`}</span>
                <span className="ch-body">
                  <strong>{c.title || 'Untitled'}</strong>
                  <span className="muted">{excerpt(c)}</span>
                </span>
              </button>
              <span className="muted small">{fmtDate(c.date)}</span>
            </li>
          ))}
        </ol>
      </div>
    )

  const prev = chapters[i - 1]
  const next = chapters[i + 1]
  return (
    <div className="paper reader page-enter">
      <nav className="topbar">
        <a className="link" href={base}>
          ← {book.title}
        </a>
        <span className="muted small">
          {i + 1} / {chapters.length}
        </span>
        <span />
      </nav>
      <article className="sheet read">
        <p className="eyebrow center">{journal ? fmtDate(ch.date) : `Chapter ${i + 1}`}</p>
        <h1 className="read-title">{ch.title || 'Untitled'}</h1>
        <ChapterBody ch={ch} imgBase={`api/share/${token}/assets`} />
      </article>
      <footer className="read-nav">
        {prev ? (
          <a className="link" href={`${base}/${prev.id}`}>
            ← {prev.title || 'Previous'}
          </a>
        ) : (
          <span />
        )}
        {next ? (
          <a className="link" href={`${base}/${next.id}`}>
            {next.title || 'Next'} →
          </a>
        ) : (
          <span className="muted small">The end ✻</span>
        )}
      </footer>
    </div>
  )
}
