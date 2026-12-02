import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Lock, LockKeyhole, LockOpen } from 'lucide-react'
import { db, type Book } from './db'
import { go } from './App'

// ── minta PIN ──
// Dipicu dua cara: server menjawab 423 (db.ts mengirim event 'shiori:locked'), atau requestUnlock() dari rak.
type Ask = { bookId: string; resolve?: (ok: boolean) => void }
export function requestUnlock(bookId: string) {
  return new Promise<boolean>((resolve) => dispatchEvent(new CustomEvent('shiori:locked', { detail: { bookId, resolve } })))
}

// dipasang sekali di App. onUnlocked: halaman dimuat ulang supaya isi buku terambil lagi
export function LockLayer({ onUnlocked }: { onUnlocked: () => void }) {
  const [ask, setAsk] = useState<Ask | null>(null)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Ask>).detail
      if (d?.bookId) setAsk((cur) => cur ?? d) // beberapa permintaan sekaligus: cukup satu dialog
    }
    addEventListener('shiori:locked', on)
    return () => removeEventListener('shiori:locked', on)
  }, [])
  if (!ask) return null
  const done = (ok: boolean) => {
    setAsk(null)
    if (ask.resolve) return ask.resolve(ok)
    if (ok) onUnlocked()
    else go('/') // batal dari dalam buku: kembali ke rak
  }
  return <UnlockPrompt key={ask.bookId} bookId={ask.bookId} onDone={done} />
}

function UnlockPrompt({ bookId, onDone }: { bookId: string; onDone: (ok: boolean) => void }) {
  const [title, setTitle] = useState('')
  const [pin, setPin] = useState('')
  const [forgot, setForgot] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    db.book(bookId).then((b) => b && setTitle(b.title), () => {})
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onDone(false)
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const err = forgot ? await db.removeLock(bookId, password) : await db.unlock(bookId, pin)
    setBusy(false)
    if (!err) return onDone(true)
    setError(err)
    setShake((n) => n + 1)
    setPin('')
    input.current?.focus()
  }

  return (
    <div className="scrim lock-scrim" onClick={() => onDone(false)}>
      <form className="dialog lock-dialog" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="lock-icon" key={shake} data-shake={shake > 0}>
          <LockKeyhole />
        </div>
        <h3>{title ? `“${title}” is locked` : 'This book is locked'}</h3>
        {!forgot ? (
          <>
            <input
              ref={input}
              autoFocus
              type="password"
              autoComplete="off"
              placeholder="PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="pin-input"
            />
            {error && <p className="error">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="link lock-forgot" onClick={() => (setForgot(true), setError(''))}>
                Forgot PIN?
              </button>
              <button type="button" onClick={() => onDone(false)}>
                Cancel
              </button>
              <button className="primary" disabled={busy || !pin}>
                {busy ? 'Checking…' : 'Unlock'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="hint">Enter your account password to remove the lock from this book. Your writing stays as it is; you can set a new PIN afterwards.</p>
            <input
              autoFocus
              type="password"
              autoComplete="current-password"
              placeholder="Account password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && <p className="error">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="link lock-forgot" onClick={() => (setForgot(false), setError(''))}>
                <ArrowLeft /> Use PIN
              </button>
              <button className="primary" disabled={busy || !password}>
                {busy ? 'Checking…' : 'Remove lock'}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}

// ── pengaturan kunci di halaman buku ──
export function LockDialog({ book, onClose, onChanged }: { book: Book; onClose: () => void; onChanged: () => void }) {
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = !!book.locked

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (pin.length < 4) return setError('Use at least 4 characters')
    if (pin !== again) return setError("The two PINs don't match")
    setBusy(true)
    const err = await db.lock(book.id, pin)
    setBusy(false)
    if (err) return setError(err)
    onChanged()
  }
  async function remove() {
    if (!confirm(`Remove the lock from “${book.title}”? Anyone using this account will be able to open it.`)) return
    const err = await db.removeLock(book.id)
    if (err) return setError(err)
    onChanged()
  }
  async function lockNow() {
    await db.relock(book.id)
    go('/')
  }

  return (
    <div className="scrim" onClick={onClose}>
      <form className="dialog lock-dialog" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="lock-icon">{locked ? <LockKeyhole /> : <LockOpen />}</div>
        <h3>{locked ? 'Book lock' : 'Lock this book'}</h3>
        <p className="hint">
          {locked
            ? 'The book opens with its PIN and closes again after 30 minutes without activity, or when the browser is closed.'
            : 'Ask for a PIN before this book opens, even on a device where you stay logged in. A locked book is always private and its share link is turned off.'}
        </p>
        <input autoFocus type="password" autoComplete="new-password" placeholder={locked ? 'New PIN' : 'PIN (at least 4 characters)'} value={pin} onChange={(e) => setPin(e.target.value)} />
        <input type="password" autoComplete="new-password" placeholder="Repeat PIN" value={again} onChange={(e) => setAgain(e.target.value)} />
        {error ? <p className="error">{error}</p> : <p className="hint">Forgot it later? Your account password can remove the lock.</p>}
        <div className="dialog-actions">
          {locked && (
            <button type="button" className="danger-link" style={{ marginRight: 'auto' }} onClick={remove}>
              Remove lock
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !pin || !again}>
            {locked ? 'Change PIN' : 'Lock'}
          </button>
        </div>
        {locked && (
          <button type="button" className="lock-now" onClick={lockNow}>
            <Lock /> Lock now and go to the shelf
          </button>
        )}
      </form>
    </div>
  )
}
