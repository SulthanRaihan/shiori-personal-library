import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Globe, Heart, Lock, LockKeyhole } from 'lucide-react'
import { db, wordCount, type BookKind, type Chapter } from './db'
import { go } from './App'
import { requestUnlock } from './Lock'
import { fmtDate } from './BookPage'
import Cover from './Cover'

export type StageBook = {
  id: string
  title: string
  kind: BookKind
  color: string
  finished?: boolean
  visibility?: string
  author?: string
  likes?: number
  coverAssetId?: string | null
  tags?: string[]
  locked?: boolean
  unlocked?: boolean
}

// start: masih di rak (punggung menghadap kita) · cover: ditarik keluar, cover terlihat
// open: cover terbuka jadi dua halaman · leave: buku mendekat lalu pindah halaman
type Phase = 'start' | 'cover' | 'open' | 'leave'

function useViewport() {
  const [size, setSize] = useState([innerWidth, innerHeight])
  useEffect(() => {
    const on = () => setSize([innerWidth, innerHeight])
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])
  return size
}

export default function BookStage({
  book,
  coverUrl,
  from,
  shape = 'spine',
  num,
  mine,
  onClose,
  onLanding,
  onEdit,
  onDelete,
}: {
  book: StageBook
  coverUrl?: string
  from: DOMRect
  shape?: 'spine' | 'cover'
  num: number
  mine: boolean
  onClose: () => void
  onLanding: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const [phase, setPhase] = useState<Phase>('start')
  const [closing, setClosing] = useState(false)
  const [landing, setLanding] = useState(false)
  const [chapters, setChapters] = useState<Chapter[] | null>(null)
  const [vw, vh] = useViewport()
  const timers = useRef<number[]>([])
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms))
  const journal = book.kind === 'journal'
  // buku terkunci (milik sendiri): isi baru dimuat setelah PIN benar
  const [closedBook, setClosedBook] = useState(mine && !!book.locked && !book.unlocked)

  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setPhase('cover')))
    return () => timers.current.forEach(clearTimeout)
  }, [])

  useEffect(() => {
    if (closedBook) return
    const load = mine ? db.chapters(book.id) : db.read(book.id).then((r) => r?.chapters ?? [])
    load.then(
      (cs) => setChapters(journal ? [...cs].sort((a, b) => b.date - a.date) : [...cs].sort((a, b) => a.order - b.order)),
      () => setChapters([]),
    )
  }, [book.id, closedBook])
  async function unlock() {
    if (await requestUnlock(book.id)) setClosedBook(false)
  }

  function close() {
    if (closing || phase === 'leave') return
    setClosing(true)
    // Terbang balik ke rak; di akhir, buku 3D memudar sementara punggung asli di rak muncul (crossfade)
    const fly = () => {
      setPhase('start')
      later(780, () => {
        setLanding(true)
        onLanding()
        later(220, onClose)
      })
    }
    if (phase === 'open') {
      setPhase('cover')
      later(480, fly) // mulai terbang sebelum cover benar-benar diam, supaya gerakannya menyambung
    } else fly()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  })

  function leave(path: string) {
    setPhase('leave')
    later(560, () => go(path))
  }

  // Ukuran buku: dua halaman harus muat di layar
  const W = Math.round(Math.min(330, (vw - 24) / 2))
  const H = Math.round(Math.min(W * 1.45, vh * 0.72))
  const D = 24 // tebal buku
  const fs = Math.max(10.5, (W / 330) * 15)
  const k = Math.max(1, Math.min(1.45, (vw * 0.7) / W, (vh * 0.72) / H)) // cover sedikit diperbesar di layar kecil

  // Titik putar ada di punggung buku; posisi awal = punggung di rak
  // dari rak sampul (tampilan Display): mulai dari sampulnya, menghadap depan
  const fromCover = shape === 'cover'
  const tx = fromCover ? from.left - (vw / 2 - W / 2) : from.left + from.width / 2 - (vw / 2 - W / 2)
  const ty = from.top + from.height / 2 - vh / 2
  const sc = from.height / H
  const transform = {
    start: fromCover
      ? `translate3d(${tx}px, ${ty}px, 0) rotateY(0deg) scale3d(${sc}, ${sc}, ${sc})`
      : `translate3d(${tx}px, ${ty}px, 0) rotateY(90deg) scale3d(${sc}, ${sc}, ${from.width / D})`,
    cover: `translate3d(${(-W / 2) * (k - 1)}px, 0, 0) rotateY(-14deg) scale3d(${k}, ${k}, 1)`,
    open: `translate3d(${W / 2}px, 0, 0) rotateY(0deg) scale3d(1, 1, 1)`,
    leave: `translate3d(${W / 2}px, 0, 160px) rotateY(0deg) scale3d(1, 1, 1)`,
  }[phase]
  const isOpen = phase === 'open' || phase === 'leave'
  const words = chapters?.reduce((n, c) => n + wordCount(c.blocks), 0) ?? 0
  const count = chapters?.length ?? 0
  const unit = journal ? (count === 1 ? 'entry' : 'entries') : count === 1 ? 'chapter' : 'chapters'
  const openPath = mine ? `/book/${book.id}` : `/r/${book.id}`
  const chapterPath = (c: Chapter) => (mine ? `/write/${c.id}` : `/r/${book.id}/${c.id}`)

  return (
    <div className={`stage ${phase} ${closing ? 'closing' : ''} ${landing ? 'landing' : ''}`}>
      <div className="stage-scrim" onClick={close} />
      <button className="stage-back" onClick={close}>
        <ArrowLeft /> Back
      </button>

      <div
        className="book3d"
        style={{ width: W, height: H, marginLeft: -W / 2, marginTop: -H / 2, transform, fontSize: fs, '--c': book.color, '--d': `${D}px` } as React.CSSProperties}
      >
        <div className="b-spine">
          <span>{book.title || 'Untitled'}</span>
        </div>
        <div className="b-edge" />
        <div className="b-back" />

        {/* halaman kanan: daftar isi */}
        <div className="b-page right">
          <p className="pg-eyebrow">Contents</p>
          {closedBook ? (
            <div className="pg-locked">
              <LockKeyhole />
              <p>This book is locked.</p>
              <button onClick={unlock} tabIndex={isOpen ? 0 : -1}>
                Enter PIN
              </button>
            </div>
          ) : chapters === null ? null : chapters.length === 0 ? (
            <p className="pg-empty">{mine ? 'Nothing written yet.' : 'No published chapters yet.'}</p>
          ) : (
            <ol className="pg-list">
              {chapters.slice(0, 9).map((c, i) => (
                <li key={c.id}>
                  <button onClick={() => leave(chapterPath(c))} tabIndex={isOpen ? 0 : -1}>
                    <span className="pg-n">{journal ? '' : `${i + 1}`}</span>
                    <span className="pg-t">{c.title || 'Untitled'}</span>
                    <span className="pg-d">{fmtDate(c.date)}</span>
                  </button>
                </li>
              ))}
              {chapters.length > 9 && <li className="pg-more">+ {chapters.length - 9} more</li>}
            </ol>
          )}
          <span className="pg-num">{String(num).padStart(2, '0')}</span>
        </div>

        {/* cover: depan = sampul, belakang = halaman kiri */}
        <div className="b-cover" style={{ transform: isOpen ? 'rotateY(-180deg)' : 'rotateY(0deg)' }}>
          <button className={`face front ${coverUrl ? 'has-img' : ''}`} onClick={() => phase === 'cover' && setPhase('open')} aria-label={`Open ${book.title}`} tabIndex={phase === 'cover' ? 0 : -1}>
            <Cover book={book} src={coverUrl} className="stage-cover" badges={false} />
          </button>

          <div className="face inside">
            <div className="pg-top">
              <span className="pg-eyebrow">{journal ? 'Journal' : 'Novel'}</span>
              <span className="pg-num-top">{String(num).padStart(2, '0')}</span>
            </div>
            <h2 className="pg-title">{book.title || 'Untitled'}</h2>
            <p className="pg-meta">
              {closedBook ? (
                <>
                  <Lock /> Locked
                </>
              ) : chapters ? (
                `${count} ${unit}`
              ) : (
                '…'
              )}
              {mine && chapters ? ` · ${words.toLocaleString()} words` : ''}
            </p>
            <p className="pg-meta">
              {mine ? (
                book.visibility === 'public' ? (
                  <>
                    <Globe /> Public
                  </>
                ) : (
                  <>
                    <Lock /> Private
                  </>
                )
              ) : (
                <>
                  by @{book.author} · <Heart /> {book.likes ?? 0}
                </>
              )}
              {book.finished ? ' · finished' : ''}
            </p>
            {mine && book.tags && book.tags.length > 0 && <p className="pg-tags">{book.tags.map((t) => `#${t}`).join('  ')}</p>}
            <div className="pg-actions">
              <button className="pg-primary" onClick={() => (closedBook ? unlock() : leave(openPath))} tabIndex={isOpen ? 0 : -1}>
                {closedBook ? 'Unlock' : mine ? 'Open book' : 'Read'}
              </button>
              {mine && !closedBook && (
                <>
                  <button onClick={onEdit} tabIndex={isOpen ? 0 : -1}>
                    Edit
                  </button>
                  <button className="pg-danger" onClick={onDelete} tabIndex={isOpen ? 0 : -1}>
                    Delete
                  </button>
                </>
              )}
            </div>
            <p className="pg-foot">Shiori 栞</p>
          </div>
        </div>
      </div>

      <p className="stage-hint">Tap the cover to open</p>
    </div>
  )
}
