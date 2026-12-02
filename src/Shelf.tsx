import { useEffect, useMemo, useState } from 'react'
import { db, uid, assetUrl, IMAGE_TYPES, SPINE_COLORS, type Book, type BookKind, type PublicBook } from './db'
import { go, useMe } from './App'
import BookStage from './BookStage'
import Search from './Search'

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
  const [stage, setStage] = useState<{ id: string; from: DOMRect; num: number; landed?: boolean } | null>(null)
  const [dialog, setDialog] = useState<null | { book?: Book }>(null)
  const [searching, setSearching] = useState(false)
  const [tag, setTag] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  const load = () => {
    if (mode.kind === 'mine') return db.books().then(setBooks)
    if (mode.kind === 'library') return db.library().then(setBooks)
    return db.author(mode.username).then((r) => (r ? setBooks(r.books) : setMissing(true)))
  }
  useEffect(() => {
    load()
  }, [])

  const shown = useMemo(
    () => (books ?? []).filter((b) => (filter === 'all' || b.kind === filter) && (!tag || ('tags' in b && b.tags?.includes(tag)))),
    [books, filter, tag],
  )
  const allTags = useMemo(() => (mine ? [...new Set((books ?? []).flatMap((b) => ('tags' in b && b.tags) || []))].sort() : []), [books])

  // ⌘K / Ctrl+K atau "/" membuka pencarian
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')
      if (((e.metaKey || e.ctrlKey) && e.key === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault()
        setSearching(true)
      }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  const staged = books?.find((b) => b.id === stage?.id)

  async function remove(b: AnyBook) {
    if (!confirm(`Delete “${b.title}” and everything inside it? This can't be undone.`)) return
    await db.deleteBook(b.id)
    setStage(null)
    load()
  }

  const brand =
    mode.kind === 'mine' ? ['Shiori 栞', `@${me.username}'s shelf`] : mode.kind === 'library' ? ['Shiori 栞', 'Shared Library'] : [`@${mode.username}`, 'Public books']

  return (
    <div className="room">
      <div className="lamp-glow" />
      <div className="window" aria-hidden>
        <div className="moon" />
        <div className="stars" />
        <div className="hills" />
      </div>

      <header className="room-nav">
        <button className={mode.kind === 'mine' ? 'on' : ''} onClick={() => go('/')}>
          My shelf
        </button>
        <button className={mode.kind !== 'mine' ? 'on' : ''} onClick={() => go('/library')}>
          Library
        </button>
        <button onClick={() => go('/inbox')}>Inbox</button>
        <button onClick={() => go('/log')}>Log</button>
        <span className="nav-sep" />
        {(['all', 'journal', 'novel'] as Filter[]).map((f) => (
          <button key={f} className={`small-tab ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f === 'journal' ? 'Journals' : 'Novels'}
          </button>
        ))}
        <button className="search-btn" onClick={() => setSearching(true)} title="Search (⌘K)">
          ⌕ Search
        </button>
        <button className="logout" onClick={() => go('/account')}>
          @{me.username}
        </button>
      </header>

      {allTags.length > 0 && (
        <div className="tag-row">
          {allTags.map((t) => (
            <button key={t} className={tag === t ? 'on' : ''} onClick={() => setTag(tag === t ? null : t)}>
              #{t}
            </button>
          ))}
        </div>
      )}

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
          <div className="books">
            {shown.map((b, i) => {
              const h = seeded(b.id, 235, 290)
              const w = Math.min(64, Math.max(44, 34 + b.title.length * 1.6))
              const isPublic = 'visibility' in b && b.visibility === 'public'
              return (
                <button
                  key={b.id}
                  className={`spine ${stage?.id === b.id && !stage.landed ? 'lifted' : ''} ${b.finished ? 'finished' : ''}`}
                  style={{ '--c': b.color, height: h, width: w } as React.CSSProperties}
                  onClick={(e) => setStage({ id: b.id, from: e.currentTarget.getBoundingClientRect(), num: i + 1 })}
                  title={b.title}
                >
                  <span className="num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="rule" />
                  <span className="title">{b.title || 'Untitled'}</span>
                  {'locked' in b && b.locked && <span className="spine-lock" aria-label="Locked">🔒</span>}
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

      {stage && staged && (
        <BookStage
          key={stage.id}
          book={staged}
          coverUrl={staged.coverAssetId ? assetUrl(staged.coverAssetId, mine ? undefined : staged.id) : undefined}
          from={stage.from}
          num={stage.num}
          mine={mine}
          onClose={() => setStage(null)}
          onLanding={() => setStage((s) => s && { ...s, landed: true })}
          onEdit={() => setDialog({ book: staged as Book })}
          onDelete={() => remove(staged)}
        />
      )}

      {searching && <Search onClose={() => setSearching(false)} />}

      {dialog && (
        <BookDialog
          book={dialog.book}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null)
            load()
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
  const [tags, setTags] = useState((book?.tags ?? []).join(', '))
  // cover: gambar langsung diupload saat dipilih; kalau dialog dibatalkan, gambar baru itu dihapus lagi
  const [cover, setCover] = useState<string | null>(book?.coverAssetId ?? null)
  const [preview, setPreview] = useState<string | null>(book?.coverAssetId ? assetUrl(book.coverAssetId) : null)
  const [uploading, setUploading] = useState(false)
  const [coverError, setCoverError] = useState('')
  const fresh = cover && cover !== book?.coverAssetId ? cover : null

  async function pickCover(file?: File) {
    if (!file) return
    setCoverError('')
    if (!IMAGE_TYPES.includes(file.type)) return setCoverError('Use a JPG, PNG, WebP, GIF, HEIC or AVIF image')
    setUploading(true)
    const id = uid()
    try {
      await db.putAsset(id, file)
      if (fresh) db.deleteAsset(fresh)
      setCover(id)
      setPreview(URL.createObjectURL(file))
    } catch (err) {
      setCoverError(err instanceof Error && err.message.includes('413') ? 'Not enough storage left' : 'Could not upload the image')
    }
    setUploading(false)
  }
  function removeCover() {
    if (fresh) db.deleteAsset(fresh)
    setCover(null)
    setPreview(null)
  }
  function cancel() {
    if (fresh) db.deleteAsset(fresh)
    onClose()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (uploading) return
    const now = Date.now()
    const tagList = [...new Set(tags.split(/[,#]/).map((t) => t.trim().toLowerCase().slice(0, 24)).filter(Boolean))].slice(0, 10)
    const b: Book = book
      ? { ...book, title: title.trim(), kind, color, finished, coverAssetId: cover, tags: tagList }
      : { id: uid(), title: title.trim(), kind, color, finished: false, createdAt: now, updatedAt: now, visibility: 'private', coverAssetId: cover, tags: tagList }
    await db.putBook(b)
    onSaved(b)
  }

  return (
    <div className="scrim" onClick={(e) => (e.stopPropagation(), cancel())}>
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
        <input placeholder="Tags, separated by commas (optional)" value={tags} onChange={(e) => setTags(e.target.value)} />
        <div className="cover-pick">
          <div className="cover-thumb" style={{ '--c': color } as React.CSSProperties}>
            {preview ? <img src={preview} alt="" /> : <span>{title || 'Title'}</span>}
          </div>
          <div className="cover-pick-actions">
            <label className={`ghost-btn ${uploading ? 'busy' : ''}`}>
              {uploading ? 'Uploading…' : preview ? 'Change cover' : 'Cover image'}
              <input type="file" accept={IMAGE_TYPES.join(',')} hidden disabled={uploading} onChange={(e) => pickCover(e.target.files?.[0])} />
            </label>
            {preview && !uploading && (
              <button type="button" className="link" onClick={removeCover}>
                Remove
              </button>
            )}
            <p className="hint">{coverError ? <span className="error">{coverError}</span> : 'Optional. Your drawing or a photo, portrait works best.'}</p>
          </div>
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
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary" disabled={uploading}>
            {book ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </div>
  )
}
