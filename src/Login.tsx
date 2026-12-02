import { useState } from 'react'
import { db } from './db'
import { go } from './App'

// Masuk, atau daftar kalau punya kode undangan (link #/join/<kode> langsung membuka mode daftar)
export default function Login({ invite, onDone }: { invite: string; onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>(invite ? 'signup' : 'login')
  const [code, setCode] = useState(invite)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const err = mode === 'login' ? await db.login(username, password) : await db.signup(code, username, password)
    setBusy(false)
    if (err) return setError(err)
    go('/')
    onDone()
  }

  return (
    <div className="room login">
      <div className="lamp-glow" />
      <form className="dialog" onSubmit={submit}>
        <img src="icon.png" alt="" className="login-icon" />
        <h3>{mode === 'login' ? 'Shiori 栞' : 'Join Shiori'}</h3>
        {mode === 'signup' && <input placeholder="Invite code" value={code} onChange={(e) => setCode(e.target.value.trim())} required />}
        <input
          placeholder="Username"
          autoComplete="username"
          autoCapitalize="none"
          value={username}
          onChange={(e) => setUsername(e.target.value.toLowerCase())}
          required
        />
        <input
          type="password"
          placeholder={mode === 'login' ? 'Password' : 'Password (8+ characters)'}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {mode === 'signup' && <p className="hint">Username: 3–20 lowercase letters, numbers or _. Others will see it on your public books.</p>}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="link" onClick={() => (setMode(mode === 'login' ? 'signup' : 'login'), setError(''))}>
            {mode === 'login' ? 'Have an invite?' : 'I already have an account'}
          </button>
          <button className="primary" disabled={busy}>
            {busy ? '…' : mode === 'login' ? 'Open library' : 'Create account'}
          </button>
        </div>
      </form>
    </div>
  )
}
