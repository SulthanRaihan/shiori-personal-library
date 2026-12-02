import { useState } from 'react'
import { db } from './db'

export default function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const ok = await db.login(password).catch(() => false)
    setBusy(false)
    if (ok) onDone()
    else setError('Wrong password')
  }

  return (
    <div className="room login">
      <div className="lamp-glow" />
      <form className="dialog" onSubmit={submit}>
        <img src="icon.png" alt="" className="login-icon" />
        <h3>Shiori 栞</h3>
        <input type="password" autoFocus autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button className="primary" disabled={busy || !password}>
            {busy ? 'Opening…' : 'Open library'}
          </button>
        </div>
      </form>
    </div>
  )
}
