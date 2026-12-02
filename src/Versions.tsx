import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { db, wordCount, type Block, type Branch, type Chapter } from './db'
import { diffWords, plainText } from './diff'

export const MAIN = 'Main version'
const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Panel "Versions": bab punya satu versi yang sedang ditulis + versi lain di samping.
// Hanya versi yang sedang ditulis yang tampil di pembaca, export, dan buku yang dibagikan.
export default function Versions({
  chapter,
  flush,
  onClose,
  onSwitched,
  onRename,
  onInsert,
  say,
}: {
  chapter: Chapter
  flush: () => Promise<void>
  onClose: () => void
  onSwitched: (c: Chapter, from: string) => void
  onRename: (name: string) => void
  onInsert: (blocks: Block[]) => void
  say: (msg: string) => void
}) {
  const [list, setList] = useState<Branch[] | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null) // id branch, atau 'current'
  const [newName, setNewName] = useState('')
  const [comparing, setComparing] = useState<Branch | null>(null)
  const current = chapter.versionName || MAIN

  const [loadFailed, setLoadFailed] = useState(false)
  // gagal memuat ≠ tidak ada versi: jangan sampai terlihat seolah versi lain hilang
  const load = () =>
    db.branches(chapter.id).then(
      (x) => (setList(x ?? []), setLoadFailed(false)),
      () => setLoadFailed(true),
    )
  useEffect(() => {
    load()
    const on = (e: KeyboardEvent) => e.key === 'Escape' && !comparing && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [comparing])

  // versi baru langsung dibuka untuk ditulis; versi sekarang tetap aman di daftar
  async function create(blank: boolean) {
    setBusy(true)
    setError('')
    try {
      await flush()
      const b = await db.addBranch(chapter.id, name, blank)
      setName('')
      await switchTo(b)
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  async function switchTo(b: Branch) {
    setBusy(true)
    try {
      await flush() // ketikan terakhir ikut tersimpan di versi yang ditinggalkan
      const c = await db.switchBranch(b.id)
      if (c) onSwitched(c, current)
      setComparing(null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  async function rename(id: string) {
    const n = newName.trim()
    setRenaming(null)
    if (!n) return
    if (id === 'current') return onRename(n)
    const err = await db.renameBranch(id, n)
    if (err) return setError(err)
    load()
  }
  async function remove(b: Branch) {
    if (!confirm(`Delete the version “${b.name}”? This can’t be undone.`)) return
    await db.deleteBranch(b.id)
    say(`Deleted “${b.name}”`)
    load()
  }

  const nameField = (id: string, initial: string) =>
    renaming === id ? (
      <form
        className="ver-rename"
        onSubmit={(e) => {
          e.preventDefault()
          rename(id)
        }}
      >
        <input autoFocus value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} onBlur={() => rename(id)} />
      </form>
    ) : (
      <button
        className="ver-name"
        title="Rename"
        onClick={() => {
          setNewName(initial)
          setRenaming(id)
        }}
      >
        {initial}
      </button>
    )

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <strong>Versions</strong>
          <button className="link" onClick={onClose}>
            Close
          </button>
        </header>
        <p className="drawer-hint">
          Try a scene another way without losing the one you have. Only the version you’re writing in shows when reading, sharing and exporting.
        </p>

        <ul className="drawer-list">
          <li className="ver-current">
            <div className="ver-row">
              {nameField('current', current)}
              <span className="ver-badge">Writing now</span>
            </div>
            <span className="muted small">{wordCount(chapter.blocks).toLocaleString()} words</span>
          </li>
        </ul>

        <form
          className="snap-form ver-form"
          onSubmit={(e) => {
            e.preventDefault()
            create(false)
          }}
        >
          <input placeholder="New version name, e.g. Mina says no" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <div className="ver-new">
            <button className="primary-btn" disabled={busy}>
              Copy this text
            </button>
            <button type="button" className="ghost-btn" disabled={busy} onClick={() => create(true)}>
              Start blank
            </button>
          </div>
        </form>
        {error && <p className="error">{error}</p>}

        {loadFailed ? (
          <p className="drawer-empty">
            Couldn’t load the other versions. They’re safe.{' '}
            <button className="link" onClick={load}>
              Try again
            </button>
          </p>
        ) : (
          list?.length === 0 && <p className="drawer-empty">No other versions yet.</p>
        )}
        <ul className="drawer-list">
          {list?.map((b) => (
            <li key={b.id}>
              <div className="ver-row">{nameField(b.id, b.name)}</div>
              <span className="muted small">
                {b.title || 'Untitled'} · {wordCount(b.blocks).toLocaleString()} words · {when(b.updatedAt ?? b.createdAt)}
              </span>
              <div className="item-actions">
                <button onClick={() => switchTo(b)} disabled={busy}>
                  Write in this
                </button>
                <button onClick={() => setComparing(b)}>Compare</button>
                <button
                  onClick={() => {
                    onInsert(b.blocks)
                    onClose()
                  }}
                  title="Copy its text to the end of the version you’re writing in"
                >
                  Copy in
                </button>
                <button className="danger-link" onClick={() => remove(b)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      </aside>
      {comparing && (
        <Compare current={{ name: current, title: chapter.title, blocks: chapter.blocks }} other={comparing} busy={busy} onUse={() => switchTo(comparing)} onClose={() => setComparing(null)} />
      )}
    </div>
  )
}

// berdampingan: kiri versi yang sedang ditulis, kanan versi lain; kata yang berbeda ditandai
function Compare({
  current,
  other,
  busy,
  onUse,
  onClose,
}: {
  current: { name: string; title: string; blocks: Block[] }
  other: Branch
  busy: boolean
  onUse: () => void
  onClose: () => void
}) {
  const d = useMemo(
    () => diffWords(`${current.title}\n\n${plainText(current.blocks)}`, `${other.title}\n\n${plainText(other.blocks)}`),
    [current, other],
  )
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  const col = (label: string, words: number, pieces: typeof d.left, kind: 'old' | 'new') => (
    <section className={`cmp-col ${kind}`}>
      <header>
        <strong>{label}</strong>
        <span className="muted small">{words.toLocaleString()} words</span>
      </header>
      <div className="cmp-text">
        {pieces.map((p, i) => (p.changed ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
      </div>
    </section>
  )
  return (
    <div className="cmp" onClick={(e) => e.stopPropagation()}>
      <div className="cmp-bar">
        <button className="link" onClick={onClose}>
          <ArrowLeft /> Back
        </button>
        <span className="muted small">{d.same ? 'These two versions are the same.' : 'Highlighted words are only in that version.'}</span>
        <button className="primary-btn" disabled={busy} onClick={onUse}>
          Write in “{other.name}”
        </button>
      </div>
      <div className="cmp-cols">
        {col(`${current.name} · writing now`, wordCount(current.blocks), d.left, 'old')}
        {col(other.name, wordCount(other.blocks), d.right, 'new')}
      </div>
    </div>
  )
}
