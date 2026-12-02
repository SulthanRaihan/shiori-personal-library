import { useEffect, useRef, useState } from 'react'
import { Search as SearchIcon } from 'lucide-react'
import { db, type SearchHit } from './db'
import { go } from './App'
import { fmtDate } from './BookPage'

// Tandai kata yang dicari di dalam potongan teks
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'))
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>
}

// Cari di semua buku sendiri: judul, tag, judul bab, isi tulisan
export default function Search({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) return setHits(null)
    const n = ++seq.current
    const t = setTimeout(() => db.search(term).then((h) => n === seq.current && setHits(h)), 220)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const term = q.trim()
  const books = hits?.filter((h) => h.type === 'book') ?? []
  const writing = hits?.filter((h) => h.type === 'chapter') ?? []

  return (
    <div className="scrim search-scrim" onClick={(e) => (e.stopPropagation(), onClose())}>
      <div className="search" onClick={(e) => e.stopPropagation()}>
        <div className="search-bar">
          <span className="search-icon" aria-hidden>
            <SearchIcon />
          </span>
          <input autoFocus placeholder="Search your books and writing…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="link" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="search-results">
          {hits === null ? (
            <p className="search-empty">Type at least two letters. Searches titles, tags and everything you wrote.</p>
          ) : hits.length === 0 ? (
            <p className="search-empty">Nothing found for “{term}”.</p>
          ) : (
            <>
              {books.length > 0 && <p className="search-group">Books</p>}
              {books.map(
                (h) =>
                  h.type === 'book' && (
                    <button key={h.bookId} className="hit" onClick={() => go(`/book/${h.bookId}`)}>
                      <span className="hit-dot" style={{ background: h.color }} />
                      <span className="hit-main">
                        <strong>
                          <Highlight text={h.bookTitle || 'Untitled'} q={term} />
                        </strong>
                        <span className="hit-meta">
                          {h.kind === 'journal' ? 'Journal' : 'Novel'}
                          {h.tags.length > 0 && ' · '}
                          {h.tags.map((t) => (
                            <span key={t} className="hit-tag">
                              #<Highlight text={t} q={term} />{' '}
                            </span>
                          ))}
                        </span>
                      </span>
                    </button>
                  ),
              )}
              {writing.length > 0 && <p className="search-group">Writing</p>}
              {writing.map(
                (h) =>
                  h.type === 'chapter' && (
                    <button key={h.chapterId} className="hit" onClick={() => go(`/write/${h.chapterId}`)}>
                      <span className="hit-dot" style={{ background: h.color }} />
                      <span className="hit-main">
                        <span className="hit-meta">
                          {h.bookTitle} · {fmtDate(h.date)}
                        </span>
                        <strong>
                          <Highlight text={h.title || 'Untitled'} q={term} />
                        </strong>
                        {h.snippet && (
                          <span className="hit-snippet">
                            <Highlight text={h.snippet} q={term} />
                          </span>
                        )}
                      </span>
                    </button>
                  ),
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
