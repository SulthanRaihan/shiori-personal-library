import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react'
import { db, uid, assetUrl, IMAGE_TYPES, type Book, type Block, type Card, type CardType, type Chapter } from './db'
import { go } from './App'

export const TYPE_LABEL: Record<CardType, [string, string]> = {
  character: ['Character', 'Characters'],
  place: ['Place', 'Places'],
  thing: ['Thing', 'Things & lore'],
}
const TYPES = Object.keys(TYPE_LABEL) as CardType[]

// ── sebutan: nama atau alias muncul sebagai kata utuh (huruf besar/kecil tidak penting) ──
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function cardPattern(c: Card) {
  const names = [c.name, ...c.aliases].map((n) => n.trim()).filter((n) => n.length >= 2)
  if (!names.length) return null
  names.sort((a, b) => b.length - a.length)
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'iu')
}
export const blocksText = (title: string, blocks: Block[]) => [title, ...blocks.map((b) => ('text' in b ? b.text : b.type === 'image' ? b.caption : ''))].join('\n')
export function mentioned(cards: Card[], text: string) {
  return cards.filter((c) => cardPattern(c)?.test(text))
}

function Portrait({ card, size = 'md' }: { card: Card; size?: 'sm' | 'md' }) {
  return (
    <span className={`portrait ${size} t-${card.type}`}>
      {card.assetId ? <img src={assetUrl(card.assetId)} alt="" loading="lazy" /> : <span>{card.name.slice(0, 1).toUpperCase() || '?'}</span>}
    </span>
  )
}

// ── halaman Karakter & Dunia ──
export default function CastPage({ bookId, openId }: { bookId: string; openId?: string }) {
  const [book, setBook] = useState<Book | null>(null)
  const [cards, setCards] = useState<Card[] | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [tab, setTab] = useState<CardType | 'all'>('all')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Card | null>(null)

  const load = () => db.cards(bookId).then((cs) => setCards(cs ?? []))
  useEffect(() => {
    db.book(bookId).then((b) => (b ? setBook(b) : go('/')))
    db.chapters(bookId).then(setChapters, () => {})
    load()
  }, [bookId])
  // dibuka dari editor dengan kartu tertentu
  useEffect(() => {
    const c = openId && cards?.find((x) => x.id === openId)
    if (c) setEditing(c)
  }, [openId, cards === null])

  const texts = useMemo(() => chapters.map((c) => ({ ch: c, text: blocksText(c.title, c.blocks) })), [chapters])
  const appearsIn = (c: Card) => {
    const re = cardPattern(c)
    return re ? texts.filter((t) => re.test(t.text)).map((t) => t.ch) : []
  }
  const shown = (cards ?? []).filter(
    (c) => (tab === 'all' || c.type === tab) && (!q || [c.name, ...c.aliases, c.summary].join(' ').toLowerCase().includes(q.toLowerCase())),
  )
  const count = (t: CardType) => (cards ?? []).filter((c) => c.type === t).length

  function newCard() {
    setEditing({ id: uid(), bookId, type: tab === 'all' ? 'character' : tab, name: '', aliases: [], summary: '', notes: '', assetId: null })
  }

  if (!book) return <div className="paper" />
  return (
    <div className="paper page-enter">
      <nav className="topbar">
        <button className="crumb" onClick={() => go(`/book/${bookId}`)}>
          <ArrowLeft /> {book.title || 'Untitled'}
        </button>
        <button className="primary-btn" onClick={newCard}>
          <Plus /> New card
        </button>
      </nav>
      <div className="cast">
        <p className="eyebrow">{book.title || 'Untitled'}</p>
        <h1 className="page-title">{book.kind === 'journal' ? 'People & places' : 'Cast & world'}</h1>
        <p className="muted">Keep names, looks and details straight. Only you can see these cards.</p>

        <div className="cast-bar">
          <div className="idea-chips">
            <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>
              All {cards?.length ?? ''}
            </button>
            {TYPES.map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {TYPE_LABEL[t][1]} {count(t)}
              </button>
            ))}
          </div>
          <input className="cast-search" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {cards && cards.length === 0 && (
          <div className="cast-empty">
            <p>No cards yet.</p>
            <p className="muted small">Add your characters, places and the rules of your world. In the editor, the Cast panel shows who appears in the chapter you're writing.</p>
            <button className="primary-btn" onClick={newCard}>
              Add the first card
            </button>
          </div>
        )}
        <ul className="cast-grid">
          {shown.map((c) => {
            const n = appearsIn(c).length
            return (
              <li key={c.id}>
                <button className="cast-card" onClick={() => setEditing(c)}>
                  <Portrait card={c} />
                  <span className="cast-body">
                    <span className="cast-type">{TYPE_LABEL[c.type][0]}</span>
                    <strong>{c.name}</strong>
                    {c.aliases.length > 0 && <span className="cast-alias">also {c.aliases.join(', ')}</span>}
                    {c.summary && <span className="cast-sum">{c.summary}</span>}
                    <span className="cast-seen">{n ? `In ${n} ${n === 1 ? 'chapter' : 'chapters'}` : 'Not mentioned yet'}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {editing && (
        <CardDialog
          card={editing}
          isNew={!cards?.some((c) => c.id === editing.id)}
          appears={appearsIn(editing)}
          onClose={() => {
            setEditing(null)
            if (openId) history.replaceState(null, '', `#/cast/${bookId}`)
          }}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </div>
  )
}

function CardDialog({ card, isNew, appears, onClose, onSaved }: { card: Card; isNew: boolean; appears: Chapter[]; onClose: () => void; onSaved: () => void }) {
  const [c, setC] = useState(card)
  const [aliases, setAliases] = useState(card.aliases.join(', '))
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const fresh = c.assetId && c.assetId !== card.assetId ? c.assetId : null // gambar baru yang belum disimpan
  const set = (p: Partial<Card>) => setC((x) => ({ ...x, ...p }))

  async function pick(file?: File) {
    if (!file) return
    setError('')
    if (!IMAGE_TYPES.includes(file.type)) return setError('Use a JPG, PNG, WebP, GIF, HEIC or AVIF image')
    setUploading(true)
    const id = uid()
    try {
      await db.putAsset(id, file)
      if (fresh) db.deleteAsset(fresh)
      set({ assetId: id })
    } catch (err) {
      setError(err instanceof Error && err.message.includes('413') ? 'Not enough storage left' : 'Could not upload the image')
    }
    setUploading(false)
  }
  function cancel() {
    if (fresh) db.deleteAsset(fresh)
    onClose()
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (uploading) return
    try {
      await db.putCard({ ...c, name: c.name.trim(), aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean) })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    }
  }
  async function remove() {
    if (!confirm(`Delete the card “${card.name}”? This can't be undone.`)) return
    if (fresh) db.deleteAsset(fresh)
    await db.deleteCard(card.id)
    onSaved()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && cancel()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  })

  return (
    <div className="scrim" onClick={cancel}>
      <form className="dialog card-dialog" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{isNew ? 'New card' : 'Edit card'}</h3>
        <div className="seg">
          {TYPES.map((t) => (
            <button type="button" key={t} className={c.type === t ? 'on' : ''} onClick={() => set({ type: t })}>
              {TYPE_LABEL[t][0]}
            </button>
          ))}
        </div>
        <div className="cover-pick">
          <Portrait card={c} />
          <div className="cover-pick-actions">
            <label className={`ghost-btn ${uploading ? 'busy' : ''}`}>
              {uploading ? 'Uploading…' : c.assetId ? 'Change picture' : 'Add picture'}
              <input type="file" accept={IMAGE_TYPES.join(',')} hidden disabled={uploading} onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {c.assetId && !uploading && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  if (fresh) db.deleteAsset(fresh)
                  set({ assetId: null })
                }}
              >
                Remove
              </button>
            )}
            <p className="hint">{error ? <span className="error">{error}</span> : 'A sketch, a face claim, a map.'}</p>
          </div>
        </div>
        <input autoFocus={isNew} placeholder="Name" value={c.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} required />
        <input placeholder="Other names, comma separated (nicknames, titles)" value={aliases} onChange={(e) => setAliases(e.target.value)} />
        <input placeholder="One line: who or what is this?" value={c.summary} maxLength={300} onChange={(e) => set({ summary: e.target.value })} />
        <textarea
          className="card-notes"
          placeholder="Notes: looks, voice, history, rules, things not to forget…"
          value={c.notes}
          rows={6}
          onChange={(e) => set({ notes: e.target.value })}
        />
        {appears.length > 0 && (
          <div className="card-appears">
            <span className="muted small">Appears in</span>
            {appears.slice(0, 12).map((ch) => (
              <button type="button" key={ch.id} className="link" onClick={() => go(`/write/${ch.id}`)}>
                {ch.title || 'Untitled'}
              </button>
            ))}
            {appears.length > 12 && <span className="muted small">+{appears.length - 12}</span>}
          </div>
        )}
        <div className="dialog-actions">
          {!isNew && (
            <button type="button" className="danger-link" onClick={remove} style={{ marginRight: 'auto' }}>
              Delete
            </button>
          )}
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary" disabled={uploading || !c.name.trim()}>
            Save
          </button>
        </div>
      </form>
    </div>
  )
}

// ── panel di editor: siapa/apa yang disebut di bab ini ──
export function CastDrawer({ chapter, onClose }: { chapter: Chapter; onClose: () => void }) {
  const [cards, setCards] = useState<Card[] | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    db.cards(chapter.bookId).then((cs) => setCards(cs ?? []), () => setCards([]))
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const here = useMemo(() => (cards ? mentioned(cards, blocksText(chapter.title, chapter.blocks)) : []), [cards, chapter])
  const rest = (cards ?? []).filter((c) => !here.includes(c) && (!q || [c.name, ...c.aliases].join(' ').toLowerCase().includes(q.toLowerCase())))
  const item = (c: Card) => (
    <li key={c.id} className={`cast-item ${open === c.id ? 'open' : ''}`}>
      <button className="cast-item-head" onClick={() => setOpen(open === c.id ? null : c.id)}>
        <Portrait card={c} size="sm" />
        <span>
          <strong>{c.name}</strong>
          <span className="muted small">{c.summary || TYPE_LABEL[c.type][0]}</span>
        </span>
      </button>
      {open === c.id && (
        <div className="cast-item-body">
          {c.aliases.length > 0 && <p className="muted small">Also: {c.aliases.join(', ')}</p>}
          {c.notes ? <p className="cast-notes">{c.notes}</p> : <p className="muted small">No notes yet.</p>}
          <button className="link" onClick={() => go(`/cast/${chapter.bookId}/${c.id}`)}>
            Edit card <ArrowRight />
          </button>
        </div>
      )}
    </li>
  )

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <strong>Cast & world</strong>
          <button className="link" onClick={onClose}>
            Close
          </button>
        </div>
        {cards === null ? null : cards.length === 0 ? (
          <>
            <p className="drawer-empty">No cards for this book yet.</p>
            <button className="link" onClick={() => go(`/cast/${chapter.bookId}`)}>
              Create cards <ArrowRight />
            </button>
          </>
        ) : (
          <>
            <p className="drawer-hint">In this chapter</p>
            {here.length ? <ul className="drawer-list">{here.map(item)}</ul> : <p className="drawer-empty">No one from your cards is mentioned yet.</p>}
            <p className="drawer-hint cast-others">
              Everyone else
              <input className="cast-search" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />
            </p>
            <ul className="drawer-list">{rest.map(item)}</ul>
            <button className="link cast-all" onClick={() => go(`/cast/${chapter.bookId}`)}>
              Open all cards <ArrowRight />
            </button>
          </>
        )}
      </aside>
    </div>
  )
}
