import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { db } from './db'
import { go, useMe } from './App'
import { fmtDate } from './BookPage'

type Invite = Awaited<ReturnType<typeof db.admin.invites>>[number]
type User = Awaited<ReturnType<typeof db.admin.users>>[number]

const joinLink = (code: string) => `${location.origin}${location.pathname}#/join/${code}`

export default function Admin() {
  const me = useMe()
  const [invites, setInvites] = useState<Invite[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [copied, setCopied] = useState('')

  const load = () => {
    db.admin.invites().then(setInvites)
    db.admin.users().then(setUsers)
  }
  useEffect(load, [])

  async function copy(code: string) {
    await navigator.clipboard.writeText(joinLink(code))
    setCopied(code)
  }

  return (
    <div className="paper page-enter">
      <nav className="topbar">
        <button className="crumb" onClick={() => go('/account')}>
          <ArrowLeft /> Account
        </button>
      </nav>
      <div className="narrow">
        <p className="eyebrow">Admin</p>
        <h1 className="page-title">Members & invites</h1>

        <section className="card">
          <div className="card-head">
            <h3>Invites</h3>
            <button className="primary-btn" onClick={async () => (await copy((await db.admin.newInvite()).code), load())}>
              + New invite
            </button>
          </div>
          <p className="muted small">Each invite works once. Send the link to one friend; it opens the sign-up form with the code filled in.</p>
          <ul className="list">
            {invites.map((i) => (
              <li key={i.code}>
                <code>{i.code}</code>
                {i.usedBy ? (
                  <span className="muted small">
                    used by @{i.usedBy} · {fmtDate(i.usedAt!)}
                  </span>
                ) : (
                  <span className="row-actions">
                    <button className="link" onClick={() => copy(i.code)}>
                      {copied === i.code ? 'Link copied' : 'Copy link'}
                    </button>
                    <button className="link danger-link" onClick={() => db.admin.deleteInvite(i.code).then(load)}>
                      Delete
                    </button>
                  </span>
                )}
              </li>
            ))}
            {invites.length === 0 && <li className="muted small">No invites yet.</li>}
          </ul>
        </section>

        <section className="card">
          <h3>Members ({users.length})</h3>
          <ul className="list">
            {users.map((u) => (
              <li key={u.id} className={u.disabled ? 'disabled' : ''}>
                <span>
                  <a className="author-link" href={`#/u/${u.username}`}>
                    @{u.username}
                  </a>
                  {u.isAdmin ? ' · admin' : ''}
                  <span className="muted small">
                    {' '}
                    · {u.books} books · {(u.storage / 1024 / 1024).toFixed(1)} MB · joined {fmtDate(u.createdAt)}
                  </span>
                </span>
                {!u.isAdmin && u.id !== me.id && (
                  <button
                    className={`link ${u.disabled ? '' : 'danger-link'}`}
                    onClick={() =>
                      (u.disabled || confirm(`Disable @${u.username}? They are logged out and their public books disappear from the library.`)) &&
                      db.admin.setDisabled(u.id, !u.disabled).then(load)
                    }
                  >
                    {u.disabled ? 'Enable' : 'Disable'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
