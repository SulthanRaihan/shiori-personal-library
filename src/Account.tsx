import { useState } from 'react'
import { db } from './db'
import { go, useMe } from './App'

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`

export default function Account({ onChange }: { onChange: () => void }) {
  const me = useMe()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    const err = await db.changePassword(current, next)
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Password changed. Other devices are logged out.' })
    if (!err) {
      setCurrent('')
      setNext('')
    }
  }

  return (
    <div className="paper page-enter">
      <nav className="topbar">
        <button className="link" onClick={() => go('/')}>
          ← My shelf
        </button>
        {me.isAdmin && (
          <button className="link" onClick={() => go('/admin')}>
            Admin
          </button>
        )}
      </nav>
      <div className="narrow">
        <p className="eyebrow">Account</p>
        <h1 className="page-title">@{me.username}</h1>
        <p className="muted">
          <a className="author-link" href={`#/u/${me.username}`}>
            See your public shelf
          </a>
        </p>

        <section className="card">
          <h3>Storage</h3>
          <div className="meter">
            <span style={{ width: `${Math.min(100, (me.storageUsed / me.storageQuota) * 100)}%` }} />
          </div>
          <p className="muted small">
            {mb(me.storageUsed)} of {mb(me.storageQuota)} used by your images
          </p>
        </section>

        <form className="card" onSubmit={changePassword}>
          <h3>Change password</h3>
          <input type="password" autoComplete="current-password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          <input type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={next} onChange={(e) => setNext(e.target.value)} required />
          {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
          <button className="primary-btn">Change password</button>
        </form>

        <section className="card">
          <h3>Sessions</h3>
          <div className="row-actions">
            <button className="ghost-btn" onClick={() => db.logout().then(onChange)}>
              Log out
            </button>
            <button
              className="ghost-btn danger-link"
              onClick={() =>
                confirm('Log out on every device (Mac, iPad, iPhone…)? You will need your password again everywhere.') && db.logoutAll().then(onChange)
              }
            >
              Log out everywhere
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
