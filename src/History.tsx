import { useEffect, useState } from 'react'
import { db, wordCount, type Block, type Chapter, type Scrap, type Snapshot } from './db'
import { ChapterBody } from './Reader'

const when = (t: number) =>
  new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const LABEL: Record<Snapshot['reason'], string> = { manual: 'Snapshot', beforeRestore: 'Before restore', beforeRevise: 'Before revising' }

// Panel samping di editor: snapshot bab ini & potongan (blok yang dihapus) dari buku ini
export default function History({
  chapter,
  flush,
  onClose,
  onRestored,
  onInsert,
  say,
}: {
  chapter: Chapter
  flush: () => Promise<void>
  onClose: () => void
  onRestored: (c: Chapter) => void
  onInsert: (blocks: Block[]) => void
  say: (msg: string) => void
}) {
  const [tab, setTab] = useState<'snapshots' | 'scraps'>('snapshots')
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null)
  const [scraps, setScraps] = useState<Scrap[] | null>(null)
  const [name, setName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const loadSnaps = () => db.snapshots(chapter.id).then(setSnaps, () => setSnaps([]))
  const loadScraps = () => db.scraps(chapter.bookId).then(setScraps, () => setScraps([]))
  useEffect(() => {
    loadSnaps()
    loadScraps()
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    await flush() // simpan ketikan terakhir dulu supaya snapshot berisi versi terbaru
    await db.saveSnapshot(chapter.id, name.trim())
    setName('')
    await loadSnaps()
    setBusy(false)
    say('Snapshot saved')
  }
  async function restore(s: Snapshot) {
    if (!confirm(`Restore “${s.name || LABEL[s.reason]}” from ${when(s.createdAt)}? Your current text is saved as a snapshot first.`)) return
    setBusy(true)
    await flush()
    const c = await db.restoreSnapshot(s.id)
    onRestored(c)
    await loadSnaps()
    setBusy(false)
  }
  async function removeSnap(s: Snapshot) {
    if (!confirm('Delete this snapshot?')) return
    await db.deleteSnapshot(s.id)
    loadSnaps()
  }
  async function removeScrap(s: Scrap) {
    await db.deleteScrap(s.id)
    loadScraps()
  }

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div className="seg small-seg">
            <button className={tab === 'snapshots' ? 'on' : ''} onClick={() => setTab('snapshots')}>
              Snapshots
            </button>
            <button className={tab === 'scraps' ? 'on' : ''} onClick={() => setTab('scraps')}>
              Scraps{scraps?.length ? ` · ${scraps.length}` : ''}
            </button>
          </div>
          <button className="link" onClick={onClose}>
            Close
          </button>
        </header>

        {tab === 'snapshots' ? (
          <>
            <p className="drawer-hint">A snapshot is a saved copy of this chapter. Restore one any time; your current text is kept too.</p>
            <form className="snap-form" onSubmit={save}>
              <input placeholder="Name (optional), e.g. before the big rewrite" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
              <button className="primary-btn" disabled={busy}>
                Save snapshot
              </button>
            </form>
            {snaps?.length === 0 && <p className="drawer-empty">No snapshots yet.</p>}
            <ul className="drawer-list">
              {snaps?.map((s) => (
                <li key={s.id} className={open === s.id ? 'open' : ''}>
                  <button className="item-main" onClick={() => setOpen(open === s.id ? null : s.id)}>
                    <strong>{s.name || LABEL[s.reason]}</strong>
                    <span className="muted small">
                      {when(s.createdAt)} · {wordCount(s.blocks).toLocaleString()} words
                    </span>
                  </button>
                  {open === s.id && (
                    <div className="item-preview sheet read">
                      <h3 className="preview-title">{s.title || 'Untitled'}</h3>
                      <ChapterBody ch={{ ...chapter, title: s.title, blocks: s.blocks }} />
                    </div>
                  )}
                  <div className="item-actions">
                    <button onClick={() => restore(s)} disabled={busy}>
                      Restore
                    </button>
                    <button className="danger-link" onClick={() => removeSnap(s)}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="drawer-hint">Blocks you delete in this book land here, so nothing is lost. Add one back to the end of this chapter.</p>
            {scraps?.length === 0 && <p className="drawer-empty">No scraps yet.</p>}
            <ul className="drawer-list">
              {scraps?.map((s) => (
                <li key={s.id}>
                  <div className="scrap-body">
                    <ChapterBody ch={{ ...chapter, blocks: s.blocks }} />
                  </div>
                  <span className="muted small">
                    from {s.source || 'Untitled'} · {when(s.createdAt)}
                  </span>
                  <div className="item-actions">
                    <button onClick={() => onInsert(s.blocks)}>Add to chapter</button>
                    <button className="danger-link" onClick={() => removeScrap(s)}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  )
}
