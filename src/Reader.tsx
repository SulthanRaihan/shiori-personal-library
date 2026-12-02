import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BookCheck } from 'lucide-react'
import { db, type Book, type Chapter } from './db'
import { go } from './App'
import { AssetImage } from './AssetImage'
import { fmtDate } from './BookPage'

export default function Reader({ chapterId }: { chapterId: string }) {
  const [ch, setCh] = useState<Chapter | null>(null)
  const [book, setBook] = useState<Book | null>(null)
  const [siblings, setSiblings] = useState<Chapter[]>([])

  useEffect(() => {
    db.chapter(chapterId).then(async (c) => {
      if (!c) return go('/')
      const b = await db.book(c.bookId)
      const all = await db.chapters(c.bookId)
      // Jurnal dibaca dari entri terlama ke terbaru
      if (b?.kind === 'journal') all.sort((x, y) => x.date - y.date)
      setCh(c)
      setBook(b ?? null)
      setSiblings(all)
    })
  }, [chapterId])

  if (!ch || !book) return null
  const i = siblings.findIndex((c) => c.id === ch.id)
  const prev = siblings[i - 1]
  const next = siblings[i + 1]

  return (
    <div className="paper reader page-enter">
      <nav className="topbar">
        <button className="link" onClick={() => go(`/book/${book.id}`)}>
          <ArrowLeft /> {book.title}
        </button>
        <span className="muted small">
          {i + 1} / {siblings.length}
        </span>
        <button className="link" onClick={() => go(`/write/${ch.id}`)}>
          Edit
        </button>
      </nav>

      <article className="sheet read">
        <p className="eyebrow center">{book.kind === 'journal' ? fmtDate(ch.date) : `Chapter ${i + 1}`}</p>
        <h1 className="read-title">{ch.title || 'Untitled'}</h1>
        <ChapterBody ch={ch} />
      </article>

      <footer className="read-nav">
        {prev ? (
          <button className="link" onClick={() => go(`/read/${prev.id}`)}>
            <ArrowLeft /> {prev.title || 'Previous'}
          </button>
        ) : (
          <span />
        )}
        {next ? (
          <button className="link" onClick={() => go(`/read/${next.id}`)}>
            {next.title || 'Next'} <ArrowRight />
          </button>
        ) : (
          <span className="read-end">
            <BookCheck /> The end
          </span>
        )}
      </footer>
    </div>
  )
}

export function ChapterBody({ ch, imgBase, bookId }: { ch: Chapter; imgBase?: string; bookId?: string }) {
  return (
    <>
      {ch.blocks.map((b) => {
        if (b.type === 'divider') return <div key={b.id} className="read-divider" />
        if (b.type === 'image')
          return (
            <figure key={b.id} className="figure">
              <AssetImage id={b.assetId} alt={b.caption} base={imgBase} bookId={bookId} />
              {b.caption && <figcaption>{b.caption}</figcaption>}
            </figure>
          )
        if (!b.text.trim()) return null
        if (b.type === 'heading') return <h2 key={b.id}>{b.text}</h2>
        if (b.type === 'quote') return <blockquote key={b.id}>{b.text}</blockquote>
        return <p key={b.id}>{b.text}</p>
      })}
    </>
  )
}
