import { useEffect, useState } from 'react'
import { db, uid, wordCount, assetUrl, type Book, type Chapter, type ChapterStatus, type Template } from './db'
import { go } from './App'
import { ArrowLeft, BookOpen, CalendarDays, ChevronDown, Clock, Download, EyeOff, FileText, GitBranch, Globe, GripVertical, LayoutTemplate, Lightbulb, Link2, Lock, LockOpen, PenLine, Plus, Trash2, Users } from 'lucide-react'
import Cover, { KindIcon } from './Cover'
import { LockDialog } from './Lock'
import { TemplatePicker, allTemplates, fillTemplate } from './Templates'
import { printKey, type PrintSize } from './Print'

const STATUSES: ChapterStatus[] = ['idea', 'draft', 'revising', 'done']
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export function excerpt(c: Chapter, n = 140) {
  const t = c.blocks.map((b) => ('text' in b ? b.text : '')).join(' ').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n) + '…' : t
}

export default function BookPage({ bookId }: { bookId: string }) {
  const [book, setBook] = useState<Book | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [dragId, setDragId] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [ideaCount, setIdeaCount] = useState(0)
  const [templates, setTemplates] = useState<Template[]>([])
  const [picking, setPicking] = useState(false)
  const [lockOpen, setLockOpen] = useState(false)

  const load = () => db.chapters(bookId).then(setChapters)
  useEffect(() => {
    db.book(bookId).then((b) => (b ? setBook(b) : go('/')))
    load()
    db.ideas().then((xs) => setIdeaCount(xs.filter((i) => i.bookId === bookId).length), () => {})
    db.templates().then(setTemplates, () => {})
  }, [bookId])

  if (!book) return null
  const journal = book.kind === 'journal'
  // Jurnal: terbaru di atas, urut tanggal. Novel: urutan manual (drag).
  const list = journal ? [...chapters].sort((a, b) => b.date - a.date) : chapters
  const words = chapters.reduce((n, c) => n + wordCount(c.blocks), 0)
  const published = chapters.filter((c) => c.published).length

  // template bawaan buku ini (atau halaman kosong)
  const choices = allTemplates(templates, book.kind)
  const defTemplate = choices.find((t) => t.id === book.templateId) ?? choices[0]
  async function add(t = defTemplate) {
    const now = Date.now()
    const { title, blocks } = fillTemplate(t, now)
    const c: Chapter = {
      id: uid(),
      bookId,
      title: title || (journal ? fmtDate(now) : ''),
      date: now,
      order: chapters.length,
      status: 'draft',
      blocks,
      updatedAt: now,
    }
    await db.putChapter(c)
    go(`/write/${c.id}`)
  }

  async function setStatus(c: Chapter, status: ChapterStatus) {
    await db.putChapter({ ...c, status })
    load()
  }

  async function setPublished(c: Chapter, on: boolean) {
    await db.putChapter({ ...c, published: on })
    load()
  }

  async function setVisibility(v: 'private' | 'public') {
    if (!book) return
    if (v === 'public' && !confirm('Make this book public? Everyone with a Shiori account will see its published chapters in the Library.')) return
    const next = { ...book, visibility: v }
    await db.putBook(next)
    setBook(next)
  }

  async function remove(c: Chapter) {
    if (!confirm(`Delete “${c.title || 'Untitled'}”? This can't be undone.`)) return
    await db.deleteChapter(c)
    load()
  }

  async function drop(targetId: string) {
    if (!dragId || dragId === targetId) return
    const next = [...chapters]
    const from = next.findIndex((c) => c.id === dragId)
    const [moved] = next.splice(from, 1)
    next.splice(
      next.findIndex((c) => c.id === targetId),
      0,
      moved,
    )
    const renumbered = next.map((c, i) => ({ ...c, order: i }))
    setChapters(renumbered)
    await Promise.all(renumbered.map((c) => db.putChapter(c)))
  }

  const lastWritten = chapters.reduce((n, c) => Math.max(n, c.updatedAt ?? 0), 0)
  const unit = journal ? (chapters.length === 1 ? 'entry' : 'entries') : chapters.length === 1 ? 'chapter' : 'chapters'

  return (
    <div className="book-page page-enter">
      <button className="crumb" onClick={() => go('/')}>
        <ArrowLeft /> My shelf
      </button>

      <header className="bp-hero">
        <Cover book={book} src={book.coverAssetId ? assetUrl(book.coverAssetId) : undefined} className="bp-cover" badges={false} />
        <div className="bp-info">
          <p className="eyebrow bp-kind">
            <KindIcon kind={book.kind} /> {journal ? 'Journal' : 'Novel'}
            {book.finished && <span className="bp-done">Finished</span>}
          </p>
          <h1>{book.title || 'Untitled'}</h1>
          <div className="bp-stats">
            <span>
              <FileText /> <b>{chapters.length}</b> {unit}
            </span>
            <span>
              <PenLine /> <b>{words.toLocaleString()}</b> words
            </span>
            {published > 0 && (
              <span>
                <Globe /> <b>{published}</b> published
              </span>
            )}
            {lastWritten > 0 && (
              <span>
                <Clock /> {fmtDate(lastWritten)}
              </span>
            )}
          </div>

          {book.locked ? (
            <p className="bp-note">
              <Lock /> Locked with a PIN and private. It locks again after 30 minutes away.
            </p>
          ) : (
            <div className="bp-vis">
              <div className="seg small-seg">
                {(['private', 'public'] as const).map((v) => (
                  <button key={v} className={(book.visibility ?? 'private') === v ? 'on' : ''} onClick={() => setVisibility(v)}>
                    {v === 'private' ? <Lock /> : <Globe />}
                    {v === 'private' ? 'Private' : 'Public'}
                  </button>
                ))}
              </div>
              <span className="muted small">
                {book.visibility === 'public'
                  ? `Members see the ${published} published ${published === 1 ? 'chapter' : 'chapters'} in the Library.`
                  : 'Only you can see this book.'}
              </span>
            </div>
          )}

          <div className="bp-actions">
            {chapters.length > 0 && (
              <button onClick={() => go(`/read/${list[journal ? list.length - 1 : 0].id}`)}>
                <BookOpen /> Read
              </button>
            )}
            <button onClick={() => go(`/cast/${bookId}`)}>
              <Users /> {journal ? 'People' : 'Cast'}
            </button>
            {ideaCount > 0 && (
              <button onClick={() => go(`/inbox/${bookId}`)}>
                <Lightbulb /> Ideas <span className="count">{ideaCount}</span>
              </button>
            )}
            {chapters.length > 0 && (
              <button onClick={() => setExporting(true)}>
                <Download /> Export
              </button>
            )}
            <button className={book.locked ? 'on' : ''} onClick={() => setLockOpen(true)}>
              {book.locked ? <Lock /> : <LockOpen />} {book.locked ? 'Locked' : 'Lock'}
            </button>
            {!book.locked && (
              <button className={book.shareToken || shareOpen ? 'on' : ''} onClick={() => setShareOpen(!shareOpen)}>
                <Link2 /> {book.shareToken ? 'Shared' : 'Share'}
              </button>
            )}
          </div>
        </div>
      </header>

      {exporting && <ExportDialog book={book} chapters={list} onClose={() => setExporting(false)} />}
      {lockOpen && (
        <LockDialog
          book={book}
          onClose={() => setLockOpen(false)}
          onChanged={() => {
            setLockOpen(false)
            setShareOpen(false)
            db.book(bookId).then((b) => b && setBook(b))
          }}
        />
      )}
      {shareOpen && !book.locked && <SharePanel book={book} onChange={setBook} />}

      <div className="bp-list-head">
        <h2>{journal ? 'Entries' : 'Chapters'}</h2>
        <div className="add-wrap">
          <button className="primary-btn add-row" onClick={() => add()}>
            <Plus /> {journal ? "Today's entry" : 'New chapter'}
            {!defTemplate.id.startsWith('blank') && <span className="add-tpl">· {defTemplate.name}</span>}
          </button>
          <button className="ghost-btn add-pick" onClick={() => setPicking(true)} title="Choose a template">
            <LayoutTemplate /> Templates <ChevronDown />
          </button>
        </div>
      </div>
      {picking && (
        <TemplatePicker
          book={book}
          templates={templates}
          onClose={() => setPicking(false)}
          onPick={(t) => (setPicking(false), add(t))}
          onChanged={() => {
            db.templates().then(setTemplates)
            db.book(bookId).then((b) => b && setBook(b))
          }}
        />
      )}

      {list.length === 0 && (
        <div className="bp-empty">
          <img src="clay/pencils.webp" alt="" />
          <p>{journal ? 'No entries yet. Write about today.' : 'No chapters yet. Start the first one.'}</p>
        </div>
      )}

      <ol className="chapters">
        {list.map((c, i) => (
          <li
            key={c.id}
            draggable={!journal}
            onDragStart={() => setDragId(c.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => drop(c.id)}
            onDragEnd={() => setDragId(null)}
            className={dragId === c.id ? 'dragging' : ''}
          >
            {!journal && (
              <span className="handle" title="Drag to reorder">
                <GripVertical />
              </span>
            )}
            <button className="chapter-main" onClick={() => go(`/write/${c.id}`)}>
              <span className="ch-num">{journal ? <CalendarDays /> : i + 1}</span>
              <span className="ch-body">
                <strong>
                  {c.title || 'Untitled'}
                  {!!c.versions && (
                    <span className="ch-versions" title={`${c.versions + 1} versions — writing in “${c.versionName || 'Main version'}”`}>
                      <GitBranch /> {c.versions + 1}
                    </span>
                  )}
                </strong>
                <span className="ch-excerpt">{excerpt(c) || 'Empty'}</span>
                <span className="ch-sub">
                  {fmtDate(c.date)} · {wordCount(c.blocks).toLocaleString()} words
                </span>
              </span>
            </button>
            <div className="ch-meta">
              <button
                className={`pub ${c.published ? 'on' : ''}`}
                onClick={() => setPublished(c, !c.published)}
                title={c.published ? 'Published: readers can see this' : 'Not published: only you can see this'}
              >
                {c.published ? <Globe /> : <EyeOff />}
                <span>{c.published ? 'Published' : 'Publish'}</span>
              </button>
              <select value={c.status || 'draft'} onChange={(e) => setStatus(c, e.target.value as ChapterStatus)} className={`status s-${c.status || 'draft'}`}>
                {STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <button className="icon ch-del" onClick={() => remove(c)} title="Delete">
                <Trash2 />
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

function SharePanel({ book, onChange }: { book: Book; onChange: (b: Book) => void }) {
  const [copied, setCopied] = useState(false)
  const url = book.shareToken ? `${location.origin}${location.pathname}#/s/${book.shareToken}` : ''

  async function toggle() {
    if (book.shareToken) {
      if (!confirm('Turn off the link? Anyone who has it will no longer be able to read this book.')) return
      await db.unshare(book.id)
      onChange({ ...book, shareToken: null })
    } else {
      const { shareToken } = await db.share(book.id)
      onChange({ ...book, shareToken })
    }
  }

  return (
    <div className="share-panel">
      {book.shareToken ? (
        <>
          <p>Anyone with this link can read the published chapters of this book, even without an account.</p>
          <div className="share-row">
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(url)
                setCopied(true)
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <button className="link danger-link" onClick={toggle}>
            Turn off link
          </button>
        </>
      ) : (
        <>
          <p>This book is private. Create a read-only link to share it with friends.</p>
          <button className="primary-btn" onClick={toggle}>
            Create link
          </button>
        </>
      )}
    </div>
  )
}

// Export: PDF lewat halaman cetak, EPUB dibuat di server
function ExportDialog({ book, chapters, onClose }: { book: Book; chapters: Chapter[]; onClose: () => void }) {
  const journal = book.kind === 'journal'
  const ordered = [...chapters].sort((a, b) => (journal ? a.date - b.date : a.order - b.order))
  const [format, setFormat] = useState<'pdf' | 'epub'>('pdf')
  const [size, setSize] = useState<PrintSize>('a5')
  const [picked, setPicked] = useState<Set<string>>(new Set(ordered.map((c) => c.id)))
  const all = picked.size === ordered.length
  const ids = ordered.filter((c) => picked.has(c.id)).map((c) => c.id)

  function toggle(id: string) {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }
  function go_() {
    if (format === 'pdf') {
      sessionStorage.setItem(printKey(book.id), JSON.stringify(all ? [] : ids))
      go(`/print/${book.id}/${size}`)
    } else {
      const a = document.createElement('a')
      a.href = `api/books/${book.id}/export.epub${all ? '' : `?ch=${ids.join(',')}`}`
      a.download = ''
      a.click()
      onClose()
    }
  }

  return (
    <div className="scrim" onClick={onClose}>
      <div className="dialog export-dialog" onClick={(e) => e.stopPropagation()}>
        <h3>Export “{book.title || 'Untitled'}”</h3>
        <div className="seg">
          <button className={format === 'pdf' ? 'on' : ''} onClick={() => setFormat('pdf')}>
            PDF
          </button>
          <button className={format === 'epub' ? 'on' : ''} onClick={() => setFormat('epub')}>
            EPUB
          </button>
        </div>
        {format === 'pdf' ? (
          <div className="export-row">
            <span className="muted small">Page size</span>
            <div className="seg small-seg">
              <button className={size === 'a5' ? 'on' : ''} onClick={() => setSize('a5')}>
                A5 · book
              </button>
              <button className={size === 'a4' ? 'on' : ''} onClick={() => setSize('a4')}>
                A4
              </button>
            </div>
          </div>
        ) : (
          <p className="hint">For Apple Books, Kindle (via Send to Kindle) and other e-readers. Includes the cover and images.</p>
        )}
        <div className="export-list-head">
          <span className="muted small">
            {picked.size} of {ordered.length} {journal ? 'entries' : 'chapters'}
          </span>
          <button className="link small" onClick={() => setPicked(all ? new Set() : new Set(ordered.map((c) => c.id)))}>
            {all ? 'Select none' : 'Select all'}
          </button>
        </div>
        <ul className="export-list">
          {ordered.map((c, i) => (
            <li key={c.id}>
              <label className="check">
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                <span>{c.title || (journal ? fmtDate(c.date) : `Chapter ${i + 1}`)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!picked.size} onClick={go_}>
            {format === 'pdf' ? 'Open print view' : 'Download EPUB'}
          </button>
        </div>
      </div>
    </div>
  )
}
