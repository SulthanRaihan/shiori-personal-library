import { createContext, Fragment, useContext, useEffect, useState } from 'react'
import Shelf from './Shelf'
import BookPage from './BookPage'
import Editor from './Editor'
import Reader from './Reader'
import { SharedBook, MemberBook } from './Shared'
import Login from './Login'
import Account from './Account'
import Admin from './Admin'
import PrintBook from './Print'
import Inbox, { QuickIdea } from './Ideas'
import CastPage from './Cast'
import { LockLayer } from './Lock'
import ProgressPage from './Progress'
import Shell, { type Section } from './Shell'
import { db, type Me } from './db'

// Routing lewat hash:
//   #/  #/library  #/u/:username  #/r/:bookId[/:chapterId]   (perlu login)
//   #/book/:id  #/write/:id  #/read/:id  #/account  #/admin  #/print/:id/:a5|a4  #/inbox[/:bookId|unsorted]  #/cast/:bookId[/:cardId]  #/log   (perlu login)
//   #/s/:token[/:chapterId]   link berbagi (tanpa login)    #/join/:code   daftar dengan undangan
function useRoute() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => {
      setHash(location.hash)
      scrollTo(0, 0)
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const [, name = '', id = '', sub = ''] = hash.replace(/^#/, '').split('/')
  return { name, id: decodeURIComponent(id), sub }
}

export const go = (path: string) => (location.hash = path)

const MeContext = createContext<Me | null>(null)
export const useMe = () => useContext(MeContext)!

export default function App() {
  const { name, id, sub } = useRoute()
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [gen, setGen] = useState(0) // naik setelah buku dibuka dengan PIN: halaman dimuat ulang

  const refresh = () => db.me().then(setMe, () => setMe(null))
  useEffect(() => {
    refresh()
    const out = () => setMe(null)
    addEventListener('shiori:logout', out)
    return () => removeEventListener('shiori:logout', out)
  }, [])

  // Link berbagi terbuka untuk siapa saja yang punya link
  if (name === 's') return <SharedBook key={id} token={id} chapterId={sub} />
  if (me === undefined) return <div className="room" />
  if (!me) return <Login invite={name === 'join' ? id : ''} onDone={refresh} />

  let page
  if (name === 'book') page = <BookPage key={id} bookId={id} />
  else if (name === 'write') page = <Editor key={id} chapterId={id} />
  else if (name === 'read') page = <Reader key={id} chapterId={id} />
  else if (name === 'r') page = <MemberBook key={id} bookId={id} chapterId={sub} />
  else if (name === 'library') page = <Shelf key="library" mode={{ kind: 'library' }} />
  else if (name === 'u') page = <Shelf key={`u-${id}`} mode={{ kind: 'author', username: id }} />
  else if (name === 'account') page = <Account onChange={refresh} />
  else if (name === 'admin' && me.isAdmin) page = <Admin />
  else if (name === 'print') page = <PrintBook key={id} bookId={id} size={sub === 'a4' ? 'a4' : 'a5'} />
  else if (name === 'log') page = <ProgressPage />
  else if (name === 'cast') page = <CastPage key={id} bookId={id} openId={sub} />
  else if (name === 'inbox') page = <Inbox key={id} filter={id} />
  else page = <Shelf key="mine" mode={{ kind: 'mine' }} />
  // halaman dengan sidebar/tab bar; editor, pembaca & cetak layar penuh
  const section: Section | undefined = (
    {
      '': 'shelf',
      book: 'shelf',
      cast: 'shelf',
      library: 'library',
      u: 'library',
      inbox: 'inbox',
      log: 'log',
      account: 'account',
      admin: 'account',
    } as Record<string, Section>
  )[name] ?? (['write', 'read', 'r', 'print'].includes(name) ? undefined : 'shelf')
  const content = <Fragment key={gen}>{page}</Fragment>
  return (
    <MeContext.Provider value={me}>
      {section !== undefined ? <Shell section={section}>{content}</Shell> : content}
      <LockLayer onUnlocked={() => setGen((g) => g + 1)} />
      {name !== 'print' && name !== 'inbox' && <QuickIdea bookId={name === 'book' ? id : undefined} chapterId={name === 'write' ? id : undefined} />}
    </MeContext.Provider>
  )
}
