import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BookCheck, Heart } from 'lucide-react'
import { db, assetUrl, type PublicBook, type Chapter } from './db'
import { go, useMe } from './App'
import { ChapterBody } from './Reader'
import { excerpt, fmtDate } from './BookPage'

type Data = { book: PublicBook; chapters: Chapter[] }

function sortChapters(d: Data): Data {
  const chapters = [...d.chapters]
  if (d.book.kind === 'journal') chapters.sort((a, b) => a.date - b.date)
  else chapters.sort((a, b) => a.order - b.order)
  return { ...d, chapters }
}

// Link berbagi: siapa saja yang punya link, tanpa login
export function SharedBook({ token, chapterId }: { token: string; chapterId: string }) {
  const [data, setData] = useState<Data | null | undefined>()
  useEffect(() => {
    db.shared(token).then((d) => setData(d ? sortChapters(d) : null), () => setData(null))
  }, [token])
  return <BookView data={data} chapterId={chapterId} base={`/s/${token}`} imgBase={`api/share/${token}/assets`} />
}

// Buku publik milik anggota lain, dibaca dari perpustakaan bersama
export function MemberBook({ bookId, chapterId }: { bookId: string; chapterId: string }) {
  const me = useMe()
  const [data, setData] = useState<Data | null | undefined>()
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    db.read(bookId).then((d) => setData(d ? sortChapters(d) : null), () => setData(null))
  }, [bookId])

  async function toggleLike() {
    if (!data) return
    const r = await db.like(bookId, !data.book.liked)
    setData({ ...data, book: { ...data.book, ...r } })
  }
  async function hide() {
    if (!confirm('Hide this book from the shared library? The author keeps it; only others stop seeing it.')) return
    await db.admin.setHidden(bookId, true)
    setHidden(true)
  }

  const own = data?.book.author === me.username
  return (
    <BookView
      data={data}
      chapterId={chapterId}
      base={`/r/${bookId}`}
      bookId={bookId}
      back={['Library', '/library']}
      extra={
        data && (
          <div className="book-actions">
            {!own && (
              <button className={`like ${data.book.liked ? 'on' : ''}`} onClick={toggleLike} aria-pressed={data.book.liked}>
                <Heart fill={data.book.liked ? 'currentColor' : 'none'} /> {data.book.likes}
              </button>
            )}
            {own && <span className="muted small like-own">
                <Heart /> {data.book.likes} · this is your book
              </span>}
            {me.isAdmin && !own && (
              <button className="link danger-link" onClick={hide} disabled={hidden}>
                {hidden ? 'Hidden from library' : 'Hide from library'}
              </button>
            )}
          </div>
        )
      }
    />
  )
}

function BookView({
  data,
  chapterId,
  base,
  imgBase,
  bookId,
  back,
  extra,
}: {
  data: Data | null | undefined
  chapterId: string
  base: string
  imgBase?: string
  bookId?: string
  back?: [string, string]
  extra?: React.ReactNode
}) {
  if (data === undefined) return <div className="paper" />
  if (data === null)
    return (
      <div className="paper">
        <p className="muted center" style={{ paddingTop: 120 }}>
          This book is not available.
        </p>
      </div>
    )

  const { book, chapters } = data
  const journal = book.kind === 'journal'
  const i = chapters.findIndex((c) => c.id === chapterId)
  const ch = chapters[i]

  if (!ch)
    return (
      <div className="paper page-enter">
        <nav className="topbar">{back ? <a className="crumb" href={`#${back[1]}`}>
              <ArrowLeft /> {back[0]}
            </a> : <span />}</nav>
        <header className="book-head">
          <div className="mini-cover" style={{ '--c': book.color } as React.CSSProperties}>
            {book.coverAssetId ? (
              <img src={imgBase ? `${imgBase}/${book.coverAssetId}` : assetUrl(book.coverAssetId, bookId)} alt="" />
            ) : (
              <span>{book.title}</span>
            )}
          </div>
          <div>
            <p className="eyebrow">
              {journal ? 'Journal' : 'Novel'} ·{' '}
              {back ? (
                <a className="author-link" href={`#/u/${book.author}`}>
                  @{book.author}
                </a>
              ) : (
                `@${book.author}`
              )}
            </p>
            <h1>{book.title}</h1>
            <p className="muted">
              {chapters.length} {journal ? (chapters.length === 1 ? 'entry' : 'entries') : chapters.length === 1 ? 'chapter' : 'chapters'}
            </p>
            {extra}
          </div>
        </header>
        <ol className="chapters">
          {chapters.map((c, n) => (
            <li key={c.id}>
              <button className="chapter-main" onClick={() => go(`${base}/${c.id}`)}>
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
        <a className="link" href={`#${base}`}>
          <ArrowLeft /> {book.title}
        </a>
        <span className="muted small">
          {i + 1} / {chapters.length}
        </span>
        <span className="muted small">@{book.author}</span>
      </nav>
      <article className="sheet read">
        <p className="eyebrow center">{journal ? fmtDate(ch.date) : `Chapter ${i + 1}`}</p>
        <h1 className="read-title">{ch.title || 'Untitled'}</h1>
        <ChapterBody ch={ch} imgBase={imgBase} bookId={bookId} />
      </article>
      <footer className="read-nav">
        {prev ? (
          <a className="link" href={`#${base}/${prev.id}`}>
            <ArrowLeft /> {prev.title || 'Previous'}
          </a>
        ) : (
          <span />
        )}
        {next ? (
          <a className="link" href={`#${base}/${next.id}`}>
            {next.title || 'Next'} <ArrowRight />
          </a>
        ) : (
          <span className="read-end">
            <BookCheck /> The end
          </span>
        )}
      </footer>
    </div>
  )
}
