import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, Feather, Heart, ImagePlus, LayoutGrid, Library, Lock, NotebookPen, Plus, Search as SearchIcon, Tag, X } from 'lucide-react'
import { db, uid, assetUrl, IMAGE_TYPES, SPINE_COLORS, type Book, type BookKind, type PublicBook } from './db'
import { useMe } from './App'
import BookStage from './BookStage'
import Cover, { KindIcon, seeded } from './Cover'
import { openSearch } from './Shell'

type Filter = 'all' | BookKind
export type ShelfMode = { kind: 'mine' } | { kind: 'library' } | { kind: 'author'; username: string }
type AnyBook = (Book | PublicBook) & { author?: string; likes?: number; liked?: boolean }
type View = 'case' | 'display'
type Decor = 'plant' | 'mug' | 'books' | 'pencils' | 'cat' | 'lamp'

const VIEW_KEY = 'shiori:shelf-view'
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Writing late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

// lebar elemen (untuk membagi buku ke beberapa papan rak)
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}
function rows<T>(items: T[], widthOf: (t: T) => number, max: number, gap: number) {
  const out: T[][] = [[]]
  let used = 0
  for (const it of items) {
    const w = widthOf(it)
    if (out[out.length - 1].length && used + gap + w > max) {
      out.push([])
      used = 0
    }
    used += (out[out.length - 1].length ? gap : 0) + w
    out[out.length - 1].push(it)
  }
  return out
}

export default function Shelf({ mode }: { mode: ShelfMode }) {
  const me = useMe()
  const mine = mode.kind === 'mine'
  const [books, setBooks] = useState<AnyBook[] | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'display' ? 'display' : 'case'))
  const [stage, setStage] = useState<{ id: string; from: DOMRect; num: number; shape: 'spine' | 'cover'; landed?: boolean } | null>(null)
  const [dialog, setDialog] = useState<null | { book?: Book }>(null)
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
  function pickView(v: View) {
    setView(v)
    localStorage.setItem(VIEW_KEY, v)
  }

  const shown = useMemo(
    () => (books ?? []).filter((b) => (filter === 'all' || b.kind === filter) && (!tag || ('tags' in b && b.tags?.includes(tag)))),
    [books, filter, tag],
  )
  const allTags = useMemo(() => (mine ? [...new Set((books ?? []).flatMap((b) => ('tags' in b && b.tags) || []))].sort() : []), [books])
  const staged = books?.find((b) => b.id === stage?.id)
  const coverOf = (b: AnyBook) => (b.coverAssetId ? assetUrl(b.coverAssetId, mine ? undefined : b.id) : undefined)
  const open = (b: AnyBook, el: HTMLElement, shape: 'spine' | 'cover') =>
    setStage({ id: b.id, from: el.getBoundingClientRect(), num: (books ?? []).indexOf(b) + 1, shape })

  async function remove(b: AnyBook) {
    if (!confirm(`Delete “${b.title}” and everything inside it? This can't be undone.`)) return
    await db.deleteBook(b.id)
    setStage(null)
    load()
  }

  const title = mode.kind === 'mine' ? 'My shelf' : mode.kind === 'library' ? 'Shared library' : `@${mode.username}`
  const eyebrow = mode.kind === 'mine' ? `${greeting()}, @${me.username}` : mode.kind === 'library' ? 'Books other members made public' : 'Public books'
  const empty = books !== null && shown.length === 0

  return (
    <div className="shelf-page page-enter">
      <header className="shelf-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="page-title">{title}</h1>
        </div>
        <div className="shelf-tools">
          <button className="search-field" onClick={openSearch}>
            <SearchIcon />
            <span>Search your writing…</span>
            <kbd>⌘K</kbd>
          </button>
          <div className="seg view-seg" role="group" aria-label="Shelf view">
            <button className={view === 'case' ? 'on' : ''} onClick={() => pickView('case')} title="Bookcase: spines on shelves">
              <Library /> <span>Bookcase</span>
            </button>
            <button className={view === 'display' ? 'on' : ''} onClick={() => pickView('display')} title="Display: covers facing out">
              <LayoutGrid /> <span>Display</span>
            </button>
          </div>
          {mine && (
            <button className="primary-btn new-book" onClick={() => setDialog({})}>
              <Plus /> <span>New book</span>
            </button>
          )}
        </div>
      </header>

      <div className="chip-row">
        {(['all', 'journal', 'novel'] as Filter[]).map((f) => (
          <button key={f} className={`chip ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'journal' && <NotebookPen />}
            {f === 'novel' && <Feather />}
            {f === 'all' ? 'All books' : f === 'journal' ? 'Journals' : 'Novels'}
          </button>
        ))}
        {allTags.length > 0 && <span className="chip-sep" />}
        {allTags.map((t) => (
          <button key={t} className={`chip tag ${tag === t ? 'on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>
            <Tag />
            {t}
          </button>
        ))}
      </div>

      {missing ? (
        <EmptyState text="This shelf does not exist." />
      ) : empty && (books!.length === 0 || !mine) ? (
        <EmptyState
          text={
            mine
              ? 'Your shelf is empty. Start a journal for your days, or a novel for a story.'
              : 'No public books yet. Make one of yours public and publish a chapter to start the library.'
          }
          action={mine ? () => setDialog({}) : undefined}
        />
      ) : view === 'case' ? (
        <Bookcase books={shown} mine={mine} stage={stage} onOpen={(b, el) => open(b, el, 'spine')} onNew={() => setDialog({})} />
      ) : (
        <Display books={shown} mine={mine} library={mode.kind === 'library'} stage={stage} coverOf={coverOf} onOpen={(b, el) => open(b, el, 'cover')} />
      )}
      {empty && books!.length > 0 && mine && <p className="muted center small">No books match this filter.</p>}

      {stage && staged && (
        <BookStage
          key={stage.id}
          book={staged}
          coverUrl={coverOf(staged)}
          from={stage.from}
          shape={stage.shape}
          num={stage.num}
          mine={mine}
          onClose={() => setStage(null)}
          onLanding={() => setStage((s) => s && { ...s, landed: true })}
          onEdit={() => setDialog({ book: staged as Book })}
          onDelete={() => remove(staged)}
        />
      )}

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

function EmptyState({ text, action }: { text: string; action?: () => void }) {
  return (
    <div className="empty-state">
      <img src="clay/hero.webp" alt="" />
      <p>{text}</p>
      {action && (
        <button className="primary-btn" onClick={action}>
          <Plus /> New book
        </button>
      )}
    </div>
  )
}

const DecorImg = ({ name, className = '' }: { name: Decor; className?: string }) => (
  <img className={`decor decor-${name} ${className}`} src={`clay/${name}.webp`} alt="" aria-hidden draggable={false} />
)
const DECOR_W: Record<Decor, number> = { plant: 92, mug: 88, books: 120, pencils: 76, cat: 96, lamp: 92 }

type StageRef = { id: string; landed?: boolean } | null

// ── tampilan 1: lemari buku, punggung buku berjajar di beberapa papan ──
function Bookcase({ books, mine, stage, onOpen, onNew }: { books: AnyBook[]; mine: boolean; stage: StageRef; onOpen: (b: AnyBook, el: HTMLElement) => void; onNew: () => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  type Item = { book: AnyBook; w: number; h: number } | { ghost: true; w: number } | { decor: Decor; w: number }
  const GAP = 4
  const items: Item[] = books.map((b) => ({ book: b, w: Math.round(Math.min(58, Math.max(40, 30 + b.title.length * 1.5))), h: seeded(b.id, 196, 236) }))
  if (mine) items.push({ ghost: true, w: 48 })
  const inner = width - 28
  const shelves = width ? rows(items, (i) => i.w, inner, GAP) : [items]
  // papan yang masih lega diberi dekorasi; minimal dua papan
  const fill: Decor[] = ['books', 'mug', 'pencils', 'plant']
  while (shelves.length < 2) shelves.push([])
  if (width)
    shelves.forEach((row, i) => {
      const used = row.reduce((n, it) => n + it.w + GAP, 0)
      const d = fill[i % fill.length]
      if (inner - used > DECOR_W[d] + 24) row.push({ decor: d, w: DECOR_W[d] })
      const extra: Decor = d === 'pencils' ? 'mug' : 'pencils'
      if (!row.some((it) => 'book' in it || 'ghost' in it) && inner - used > DECOR_W[d] + DECOR_W[extra] + 60) row.push({ decor: extra, w: DECOR_W[extra] })
    })

  return (
    <div className="case">
      <div className="case-top">
        <DecorImg name="plant" className="top-left" />
        <DecorImg name="lamp" className="top-mid" />
        <DecorImg name="cat" className="top-right" />
      </div>
      <div className="case-body" ref={ref}>
        {shelves.map((row, r) => (
          <div className="case-shelf" key={r}>
            <div className="case-books">
              {row.map((it) =>
                'book' in it ? (
                  <button
                    key={it.book.id}
                    className={`spine ${stage?.id === it.book.id && !stage.landed ? 'lifted' : ''}`}
                    style={{ '--c': it.book.color, height: it.h, width: it.w } as React.CSSProperties}
                    onClick={(e) => onOpen(it.book, e.currentTarget)}
                    title={it.book.author ? `${it.book.title} · @${it.book.author}` : it.book.title}
                  >
                    <span className="spine-band" />
                    <span className="spine-label">
                      <span className="spine-title">{it.book.title || 'Untitled'}</span>
                    </span>
                    <span className="spine-foot">
                      {'locked' in it.book && it.book.locked ? <Lock /> : mine ? <KindIcon kind={it.book.kind} /> : <Heart />}
                    </span>
                    {it.book.finished && <span className="spine-ribbon" />}
                  </button>
                ) : 'ghost' in it ? (
                  <button key="ghost" className="spine ghost" style={{ height: 206, width: it.w }} onClick={onNew} title="New book">
                    <Plus />
                    <span className="spine-title">New book</span>
                  </button>
                ) : (
                  <DecorImg key={`d-${it.decor}`} name={it.decor} className="on-shelf" />
                ),
              )}
            </div>
            <div className="plank" />
          </div>
        ))}
      </div>
    </div>
  )
}

// ── tampilan 2: sampul menghadap depan, dikelompokkan per rak ──
function Display({
  books,
  mine,
  library,
  stage,
  coverOf,
  onOpen,
}: {
  books: AnyBook[]
  mine: boolean
  library: boolean
  stage: StageRef
  coverOf: (b: AnyBook) => string | undefined
  onOpen: (b: AnyBook, el: HTMLElement) => void
}) {
  const sections: { title: string; books: AnyBook[]; note?: (b: AnyBook) => string }[] = []
  if (mine) {
    const written = (b: AnyBook) => ('lastWrittenAt' in b && b.lastWrittenAt) || 0
    const recent = books
      .filter((b) => !b.finished && written(b))
      .sort((a, b) => written(b) - written(a))
      .slice(0, 6)
    const rest = books.filter((b) => !recent.includes(b))
    sections.push({ title: 'Continue writing', books: recent, note: (b) => ago(written(b)) })
    sections.push({ title: 'Journals', books: rest.filter((b) => b.kind === 'journal' && !b.finished) })
    sections.push({ title: 'Novels', books: rest.filter((b) => b.kind === 'novel' && !b.finished) })
    sections.push({ title: 'Finished', books: rest.filter((b) => b.finished) })
  } else if (library) {
    const loved = books
      .filter((b) => (b.likes ?? 0) > 0)
      .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
      .slice(0, 6)
    sections.push({ title: 'Most loved', books: loved })
    sections.push({ title: 'All books', books: books.filter((b) => !loved.includes(b)) })
  } else sections.push({ title: 'Books', books })

  const decor: Decor[] = ['plant', 'cat', 'mug', 'pencils']
  return (
    <div className="display">
      {sections
        .filter((s) => s.books.length)
        .map((s, i) => (
          <DisplayShelf key={s.title} {...s} decor={decor[i % decor.length]} stage={stage} coverOf={coverOf} onOpen={onOpen} />
        ))}
    </div>
  )
}

function DisplayShelf({
  title,
  books,
  note,
  decor,
  stage,
  coverOf,
  onOpen,
}: {
  title: string
  books: AnyBook[]
  note?: (b: AnyBook) => string
  decor: Decor
  stage: StageRef
  coverOf: (b: AnyBook) => string | undefined
  onOpen: (b: AnyBook, el: HTMLElement) => void
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const small = width > 0 && width < 520
  const W = small ? 92 : 116
  const GAP = small ? 16 : 26
  type Item = AnyBook | { decor: Decor }
  const inner = width - 32
  const lines: Item[][] = width ? rows<Item>(books, () => W, inner, GAP) : [books]
  const last = lines[lines.length - 1]
  if (width && inner - last.length * (W + GAP) > DECOR_W[decor] + 10) last.push({ decor })
  return (
    <section className="ds">
      <header className="ds-head">
        <h2>{title}</h2>
        <span className="count">{books.length}</span>
      </header>
      <div className="ds-rows" ref={ref} style={{ '--cw': `${W}px`, '--gap': `${GAP}px` } as React.CSSProperties}>
        {lines.map((line, i) => (
          <div className="ds-row" key={i}>
            <div className="ds-books">
              {line.map((b) =>
                'decor' in b ? (
                  <DecorImg key="decor" name={b.decor} className="on-shelf" />
                ) : (
                  <div className="ds-item" key={b.id}>
                    <button
                      className={`ds-book ${stage?.id === b.id && !stage.landed ? 'lifted' : ''}`}
                      onClick={(e) => onOpen(b, e.currentTarget)}
                      title={b.author ? `${b.title} · @${b.author}` : b.title}
                      aria-label={b.title}
                    >
                      <Cover book={b} src={coverOf(b)} />
                    </button>
                    {note && <span className="ds-note">{note(b)}</span>}
                  </div>
                ),
              )}
            </div>
            <div className="plank" />
          </div>
        ))}
      </div>
    </section>
  )
}

// ── buat / ubah buku ──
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

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && cancel()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  })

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

  const tagPreview = [
    ...new Set(
      tags
        .split(/[,#]/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ]

  return (
    <div className="scrim" onClick={(e) => (e.stopPropagation(), cancel())}>
      <form className="dialog book-dialog" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <button type="button" className="dialog-x" onClick={cancel} aria-label="Close">
          <X />
        </button>
        <div className="bd-preview">
          <Cover book={{ id: book?.id ?? 'new', title: title || 'Title', kind, color, finished }} src={preview ?? undefined} badges={false} />
          <div className="bd-cover-actions">
            <label className={`ghost-btn ${uploading ? 'busy' : ''}`}>
              <ImagePlus />
              {uploading ? 'Uploading…' : preview ? 'Change image' : 'Cover image'}
              <input type="file" accept={IMAGE_TYPES.join(',')} hidden disabled={uploading} onChange={(e) => pickCover(e.target.files?.[0])} />
            </label>
            {preview && !uploading && (
              <button type="button" className="link" onClick={removeCover}>
                Remove image
              </button>
            )}
          </div>
          {coverError ? <p className="error">{coverError}</p> : <p className="hint center">Optional: your drawing or a photo.</p>}
        </div>

        <div className="bd-fields">
          <h3>{book ? 'Edit book' : 'New book'}</h3>
          <label className="field">
            <span>Title</span>
            <input autoFocus placeholder="e.g. Summer in Seoul" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} />
          </label>

          <div className="field">
            <span>Kind</span>
            <div className="kind-pick">
              {(['journal', 'novel'] as BookKind[]).map((k) => (
                <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                  <KindIcon kind={k} />
                  <strong>{k === 'journal' ? 'Journal' : 'Novel'}</strong>
                  <span>{k === 'journal' ? 'Dated entries for your days' : 'Chapters that tell a story'}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span>Color</span>
            <div className="swatches">
              {SPINE_COLORS.map((c) => (
                <button type="button" key={c} style={{ background: c }} className={c === color ? 'on' : ''} onClick={() => setColor(c)} aria-label={c}>
                  {c === color && <Check />}
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span>Tags</span>
            <input placeholder="travel, korea (optional)" value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
          {tagPreview.length > 0 && (
            <span className="tag-preview">
              {tagPreview.map((t) => (
                <span key={t} className="chip tag on">
                  <Tag />
                  {t}
                </span>
              ))}
            </span>
          )}

          {book && (
            <label className="check">
              <input type="checkbox" checked={finished} onChange={(e) => setFinished(e.target.checked)} /> Finished — it moves to the Finished shelf
            </label>
          )}
          <div className="dialog-actions">
            <button type="button" onClick={cancel}>
              Cancel
            </button>
            <button className="primary" disabled={uploading || !title.trim()}>
              {book ? 'Save' : 'Create book'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
