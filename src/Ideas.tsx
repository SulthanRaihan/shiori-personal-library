import { useEffect, useMemo, useRef, useState } from 'react'
import { Lightbulb } from 'lucide-react'
import { db, uid, type Block, type Book, type Idea } from './db'
import { go } from './App'
import { fmtDate } from './BookPage'

// teks ide → blok paragraf (dipisah baris kosong)
const toBlocks = (text: string): Block[] =>
  text
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({ id: uid(), type: 'text' as const, text: t }))

function useToast() {
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const t = useRef(0)
  const show = (text: string, undo?: () => void) => {
    clearTimeout(t.current)
    setToast({ text, undo })
    t.current = window.setTimeout(() => setToast(null), undo ? 5000 : 1800)
  }
  const el = toast && (
    <div className="toast">
      {toast.text}
      {toast.undo && (
        <button
          className="toast-undo"
          onClick={() => {
            toast.undo!()
            setToast(null)
          }}
        >
          Undo
        </button>
      )}
    </div>
  )
  return [show, el] as const
}

function BookSelect({ books, value, onChange }: { books: Book[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <select className="idea-book" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Unsorted</option>
      {books.map((b) => (
        <option key={b.id} value={b.id}>
          {b.title || 'Untitled'}
        </option>
      ))}
    </select>
  )
}

// Tombol ✎ melayang + tombol "I": catat ide tanpa meninggalkan halaman
export function QuickIdea({ bookId, chapterId }: { bookId?: string; chapterId?: string }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [target, setTarget] = useState<string | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [err, setErr] = useState('')
  const [toast, toastEl] = useToast()

  function start() {
    setTarget(bookId ?? null)
    // di editor: buku dari bab yang sedang ditulis
    if (chapterId) db.chapter(chapterId).then((c) => c && setTarget(c.bookId), () => {})
    setErr('')
    setOpen(true)
    db.books().then(setBooks, () => {})
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')
      if (!typing && !open && (e.key === 'i' || e.key === 'I') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        start()
      }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  })

  async function save() {
    if (!text.trim()) return setOpen(false)
    try {
      await db.addIdea(text, target)
      setText('')
      setOpen(false)
      toast('Saved to Inbox')
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <>
      {!open && (
        <button className="idea-fab" onClick={start} title="Quick idea (I)" aria-label="Quick idea">
          <Lightbulb />
        </button>
      )}
      {open && (
        <div className="idea-pop" role="dialog" aria-label="Quick idea">
          <textarea
            autoFocus
            value={text}
            placeholder="An idea, a line, a name…"
            rows={4}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false) // teks disimpan sampai dibuka lagi
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
            }}
          />
          {err && <p className="error small">{err}</p>}
          <div className="idea-pop-row">
            <BookSelect books={books} value={target} onChange={setTarget} />
            <button className="link" onClick={() => go('/inbox')}>
              Inbox
            </button>
            <button className="link" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="primary-btn" onClick={save} disabled={!text.trim()}>
              Save
            </button>
          </div>
          <p className="idea-pop-hint">
            <kbd>⌘</kbd> <kbd>Enter</kbd> to save · <kbd>Esc</kbd> to close
          </p>
        </div>
      )}
      {toastEl}
    </>
  )
}

// Halaman Inbox: semua ide, disaring per buku, lalu dipindah ke bab baru atau potongan
export default function Inbox({ filter }: { filter: string }) {
  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [text, setText] = useState('')
  const [target, setTarget] = useState<string | null>(filter && filter !== 'unsorted' ? filter : null)
  const [toast, toastEl] = useToast()

  const load = () => db.ideas().then(setIdeas)
  useEffect(() => {
    load()
    db.books().then(setBooks)
  }, [])

  const bookOf = (id: string | null) => books.find((b) => b.id === id)
  const shown = useMemo(
    () => (ideas ?? []).filter((i) => !filter || (filter === 'unsorted' ? !i.bookId : i.bookId === filter)),
    [ideas, filter],
  )
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of ideas ?? []) m.set(i.bookId ?? 'unsorted', (m.get(i.bookId ?? 'unsorted') ?? 0) + 1)
    return m
  }, [ideas])

  async function add(e?: React.FormEvent) {
    e?.preventDefault()
    if (!text.trim()) return
    await db.addIdea(text, target)
    setText('')
    load()
  }
  async function update(i: Idea) {
    setIdeas((xs) => xs && xs.map((x) => (x.id === i.id ? i : x)))
    await db.putIdea(i).catch(() => (toast('Could not save — try again'), load()))
  }
  async function remove(i: Idea) {
    setIdeas((xs) => xs && xs.filter((x) => x.id !== i.id))
    try {
      await db.deleteIdea(i.id)
    } catch {
      toast('Could not delete — try again')
      return load()
    }
    toast('Idea deleted', () => db.addIdea(i.text, i.bookId).then(load))
  }
  async function toChapter(i: Idea) {
    const b = bookOf(i.bookId)
    if (!b) return
    const now = Date.now()
    const order = (await db.chapters(b.id)).length
    const id = uid()
    await db.putChapter({
      id,
      bookId: b.id,
      title: b.kind === 'journal' ? fmtDate(now) : '',
      date: now,
      order,
      status: 'idea',
      blocks: toBlocks(i.text),
      updatedAt: now,
    })
    await db.deleteIdea(i.id)
    go(`/write/${id}`)
  }
  async function toScraps(i: Idea) {
    const b = bookOf(i.bookId)
    if (!b) return
    await db.addScrap(b.id, toBlocks(i.text), 'Inbox')
    await db.deleteIdea(i.id)
    setIdeas((xs) => xs && xs.filter((x) => x.id !== i.id))
    toast(`Moved to Scraps of “${b.title || 'Untitled'}”`)
  }

  const chips: [string, string][] = [
    ['', `All ${ideas?.length ?? ''}`],
    ['unsorted', `Unsorted ${counts.get('unsorted') ?? 0}`],
    ...books.filter((b) => counts.has(b.id) || b.id === filter).map((b): [string, string] => [b.id, `${b.title || 'Untitled'} ${counts.get(b.id) ?? 0}`]),
  ]

  return (
    <div className="paper page-enter">
      <nav className="topbar">
        <span />
        <span className="muted small">Press I anywhere to catch an idea</span>
      </nav>
      <div className="narrow inbox">
        <p className="eyebrow">Inbox</p>
        <h1 className="page-title">Ideas</h1>

        <form className="idea-new" onSubmit={add}>
          <textarea
            value={text}
            rows={3}
            placeholder="What just came to mind?"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && add()}
          />
          <div className="idea-pop-row">
            <BookSelect books={books} value={target} onChange={setTarget} />
            <button className="primary-btn" disabled={!text.trim()}>
              Save idea
            </button>
          </div>
        </form>

        <div className="idea-chips">
          {chips.map(([id, label]) => (
            <button key={id || 'all'} className={filter === id ? 'on' : ''} onClick={() => go(id ? `/inbox/${id}` : '/inbox')}>
              {label}
            </button>
          ))}
        </div>

        {ideas && shown.length === 0 && (
          <div className="idea-empty">
            <img src="clay/plant.webp" alt="" />
            <p className="muted">{ideas.length ? 'Nothing here.' : 'No ideas yet. They land here when you press I.'}</p>
          </div>
        )}
        <ul className="idea-list">
          {shown.map((i) => (
            <IdeaCard
              key={i.id}
              idea={i}
              books={books}
              book={bookOf(i.bookId)}
              onChange={update}
              onDelete={() => remove(i)}
              onChapter={() => toChapter(i)}
              onScraps={() => toScraps(i)}
            />
          ))}
        </ul>
      </div>
      {toastEl}
    </div>
  )
}

function IdeaCard({
  idea,
  books,
  book,
  onChange,
  onDelete,
  onChapter,
  onScraps,
}: {
  idea: Idea
  books: Book[]
  book?: Book
  onChange: (i: Idea) => void
  onDelete: () => void
  onChapter: () => void
  onScraps: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(idea.text)
  const finish = () => {
    setEditing(false)
    if (draft.trim() && draft !== idea.text) onChange({ ...idea, text: draft })
    else setDraft(idea.text)
  }
  return (
    <li className="idea-card">
      {editing ? (
        <textarea
          autoFocus
          className="idea-edit"
          value={draft}
          rows={Math.min(12, draft.split('\n').length + 1)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={finish}
          onKeyDown={(e) => (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) && finish()}
        />
      ) : (
        <p className="idea-text" onClick={() => setEditing(true)} title="Click to edit">
          {idea.text}
        </p>
      )}
      <div className="idea-meta">
        <span className="muted small">{fmtDate(idea.createdAt)}</span>
        <BookSelect books={books} value={idea.bookId} onChange={(bookId) => onChange({ ...idea, bookId })} />
        <span className="idea-actions">
          <button className="link" disabled={!book} onClick={onChapter} title={book ? '' : 'Pick a book first'}>
            {book?.kind === 'journal' ? 'New entry' : 'New chapter'}
          </button>
          <button className="link" disabled={!book} onClick={onScraps} title={book ? '' : 'Pick a book first'}>
            To scraps
          </button>
          <button className="link danger-link" onClick={onDelete}>
            Delete
          </button>
        </span>
      </div>
    </li>
  )
}
