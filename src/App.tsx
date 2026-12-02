import { useEffect, useState } from 'react'
import Shelf from './Shelf'
import BookPage from './BookPage'
import Editor from './Editor'
import Reader from './Reader'
import Shared from './Shared'
import Login from './Login'
import { db } from './db'

// Routing sederhana lewat hash: #/  #/book/:id  #/write/:id  #/read/:id  #/s/:token[/:chapterId]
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
  return { name, id, sub }
}

export const go = (path: string) => (location.hash = path)

export default function App() {
  const { name, id, sub } = useRoute()
  const [authed, setAuthed] = useState<boolean | null>(null)

  useEffect(() => {
    if (name === 's') return
    db.me().then(
      () => setAuthed(true),
      () => setAuthed(false),
    )
    const out = () => setAuthed(false)
    addEventListener('shiori:logout', out)
    return () => removeEventListener('shiori:logout', out)
  }, [name === 's'])

  // Halaman berbagi terbuka untuk siapa saja yang punya link
  if (name === 's') return <Shared key={id} token={id} chapterId={sub} />
  if (authed === null) return <div className="room" />
  if (!authed) return <Login onDone={() => setAuthed(true)} />

  if (name === 'book') return <BookPage key={id} bookId={id} />
  if (name === 'write') return <Editor key={id} chapterId={id} />
  if (name === 'read') return <Reader key={id} chapterId={id} />
  return <Shelf />
}
