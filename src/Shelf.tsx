import { useEffect, useMemo, useState } from 'react'
import { db, uid, wordCount, SPINE_COLORS, type Book, type BookKind, type PublicBook } from './db'
import { go, useMe } from './App'

type Filter = 'all' | BookKind
export type ShelfMode = { kind: 'mine' } | { kind: 'library' } | { kind: 'author'; username: string }
type AnyBook = (Book | PublicBook) & { author?: string; likes?: number; liked?: boolean }

// Angka acak tapi tetap untuk tiap buku, supaya tinggi punggung tidak berubah-ubah
function seeded(id: string, min: number, max: number) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0
  return min + (Math.abs(h) % (max - min + 1))
}

export default function Shelf({ mode }: { mode: ShelfMode }) {
  const me = useMe()
  const mine = mode.kind === 'mine'
  const [books, setBooks] = useState<AnyBook[] | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<string | null>(null)
  const [stats, setStats] = useState<{ chapters: number; words: number } | null>(null)
  const [dialog, setDialog] = useState<null | { book?: Book }>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  const load = () => {
    if (mode.kind === 'mine') return db.books().then(setBooks)
    if (mode.kind === 'library') return db.library().then(setBooks)
    return db.author(mode.username).then((r) => (r ? setBooks(r.books) : setMissing(true)))
  }
  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    setStats(null)
    if (!selected || !mine) return
    db.chapters(selected).then((cs) => setStats({ chapters: cs.length, words: cs.reduce((n, c) => n + wordCount(c.blocks), 0) }))
  }, [selected])

  const shown = useMemo(() => (books ?? []).filter((b) => filter === 'all' || b.kind === filter), [books, filter])
  const sel = books?.find((b) => b.id === selected)

  function open(b: AnyBook) {
    setOpening(b.id)
    setTimeout(() => go(mine ? `/book/${b.id}` : `/r/${b.id}`), 520)
  }

  async function remove(b: AnyBook) {
    if (!confirm(`Delete “${b.title}” and everything inside it? This can't be undone.`)) return
    await db.deleteBook(b.id)
    setSelected(null)
    load()
  }

  const brand =
    mode.kind === 'mine' ? ['Shiori 栞', `@${me.username}'s shelf`] : mode.kind === 'library' ? ['Shiori 栞', 'Shared Library'] : [`@${mode.username}`, 'Public books']

  return (
    <div className={`room ${opening ? 'is-opening' : ''}`} onClick={() => setSelected(null)}>
      <div className="lamp-glow" />
      <div className="window" aria-hidden>
        <div className="moon" />
        <div className="stars" />
        <div className="hills" />
      </div>

      <header className="room-nav" onClick={(e) => e.stopPropagation()}>
        <button className={mode.kind === 'mine' ? 'on' : ''} onClick={() => go('/')}>
          My shelf
        </button>
        <button className={mode.kind !== 'mine' ? 'on' : ''} onClick={() => go('/library')}>
          Library
        </button>
        <span className="nav-sep" />
        {(['all', 'journal', 'novel'] as Filter[]).map((f) => (
          <button key={f} className={`small-tab ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f === 'journal' ? 'Journals' : 'Novels'}
          </button>
        ))}
        <button className="logout" onClick={() => go('/account')}>
          @{me.username}
        </button>
      </header>

      <div className="bookcase">
        <div className="case-top">
          <div className="deco plant" aria-hidden>
            <span />
            <span />
            <span />
          </div>
          <img className="deco cat" src="icon.png" alt="" aria-hidden />
          <div className="deco candle" aria-hidden />
        </div>

        <div className="shelf">
          <div className="books" onClick={(e) => e.stopPropagation()}>
            {shown.map((b, i) => {
              const h = seeded(b.id, 235, 290)
              const w = Math.min(64, Math.max(44, 34 + b.title.length * 1.6))
              const isPublic = 'visibility' in b && b.visibility === 'public'
              return (
                <button
                  key={b.id}
                  className={`spine ${selected === b.id ? 'picked' : ''} ${selected && selected !== b.id ? 'dim' : ''} ${opening === b.id ? 'flying' : ''} ${b.finished ? 'finished' : ''}`}
                  style={{ '--c': b.color, height: h, width: w } as React.CSSProperties}
                  onClick={() => (selected === b.id ? open(b) : setSelected(b.id))}
                  title={b.title}
                >
                  <span className="num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="rule" />
                  <span className="title">{b.title || 'Untitled'}</span>
                  <span className="kind">{mine ? (isPublic ? '◉ Public' : b.kind === 'journal' ? 'Journal' : 'Novel') : `@${b.author}`}</span>
                </button>
              )
            })}
            {mine && (
              <button className="spine ghost" style={{ height: 250, width: 50 }} onClick={() => setDialog({})} title="New book">
                <span className="plus">+</span>
                <span className="title">New book</span>
              </button>
            )}
            <div className="leaning" aria-hidden />
          </div>
        </div>

        <div className="shelf lower" aria-hidden>
          <div className="books">
            {Array.from({ length: 16 }, (_, i) => (
              <div key={i} className="spine dark" style={{ height: 150 + ((i * 37) % 70), width: 30 + ((i * 13) % 22) }} />
            ))}
          </div>
        </div>
      </div>

      <div className="brand">
        <strong>{brand[0]}</strong>
        <span>{brand[1]}</span>
      </div>

      {books && shown.length === 0 && !dialog && (
        <p className="empty-hint">
          {missing
            ? 'This shelf does not exist.'
            : mine
              ? books.length === 0
                ? 'Your shelf is empty. Tap + to start your first book.'
                : 'No books here yet.'
              : 'No public books yet. Make one of yours public and publish a chapter to start the library.'}
        </p>
      )}

      {sel && (
        <div className="caption" onClick={(e) => e.stopPropagation()}>
          <h2>{sel.title || 'Untitled'}</h2>
          <p>
            {mine ? (
              <>
                {sel.kind === 'journal' ? 'Journal' : 'Novel'}
                {stats && ` · ${stats.chapters} ${sel.kind === 'journal' ? 'entries' : 'chapters'} · ${stats.words.toLocaleString()} words`}
                {'visibility' in sel && sel.visibility === 'public' && ' · public'}
              </>
            ) : (
              <>
                by{' '}
                <a className="author-link" href={`#/u/${sel.author}`}>
                  @{sel.author}
                </a>{' '}
                · {sel.kind === 'journal' ? 'Journal' : 'Novel'} · ♥ {sel.likes ?? 0}
              </>
            )}
            {sel.finished && ' · finished'}
          </p>
          <div className="caption-actions">
            <button className="primary" onClick={() => open(sel)}>
              {mine ? 'Open' : 'Read'}
            </button>
            {mine && (
              <>
                <button onClick={() => setDialog({ book: sel as Book })}>Edit</button>
                <button className="danger" onClick={() => remove(sel)}>
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {dialog && (
        <BookDialog
          book={dialog.book}
          onClose={() => setDialog(null)}
          onSaved={(b) => {
            setDialog(null)
            load()
            setSelected(b.id)
          }}
        />
      )}
    </div>
  )
}

function BookDialog({ book, onClose, onSaved }: { book?: Book; onClose: () => void; onSaved: (b: Book) => void }) {
  const [title, setTitle] = useState(book?.title ?? '')
  const [kind, setKind] = useState<BookKind>(book?.kind ?? 'journal')
  const [color, setColor] = useState(book?.color ?? SPINE_COLORS[Math.floor(Math.random() * SPINE_COLORS.length)])
  const [finished, setFinished] = useState(book?.finished ?? false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const now = Date.now()
    const b: Book = book
      ? { ...book, title: title.trim(), kind, color, finished }
      : { id: uid(), title: title.trim(), kind, color, finished: false, createdAt: now, updatedAt: now, visibility: 'private' }
    await db.putBook(b)
    onSaved(b)
  }

  return (
    <div className="scrim" onClick={(e) => (e.stopPropagation(), onClose())}>
      <form className="dialog" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{book ? 'Edit book' : 'New book'}</h3>
        <input autoFocus placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <div className="seg">
          {(['journal', 'novel'] as BookKind[]).map((k) => (
            <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
              {k === 'journal' ? 'Journal' : 'Novel'}
            </button>
          ))}
        </div>
        <div className="swatches">
          {SPINE_COLORS.map((c) => (
            <button type="button" key={c} style={{ background: c }} className={c === color ? 'on' : ''} onClick={() => setColor(c)} aria-label={c} />
          ))}
        </div>
        {book && (
          <label className="check">
            <input type="checkbox" checked={finished} onChange={(e) => setFinished(e.target.checked)} /> Finished
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">{book ? 'Save' : 'Create'}</button>
        </div>
      </form>
    </div>
  )
}
