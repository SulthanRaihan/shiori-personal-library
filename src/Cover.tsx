import { Feather, Globe, Heart, Lock, NotebookPen } from 'lucide-react'
import type { BookKind } from './db'

// Angka acak tapi tetap untuk tiap buku (tinggi punggung, motif cover)
export function seeded(id: string, min: number, max: number) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0
  return min + (Math.abs(h) % (max - min + 1))
}

export const KindIcon = ({ kind }: { kind: BookKind }) => (kind === 'journal' ? <NotebookPen /> : <Feather />)

export type CoverBook = {
  id: string
  title: string
  kind: BookKind
  color: string
  finished?: boolean
  locked?: boolean
  visibility?: string
  author?: string
  likes?: number
}

// Sampul buku: gambar sendiri, atau sampul pastel dengan label putih (seperti buku di ikon Shiori)
export default function Cover({ book, src, className = '', badges = true }: { book: CoverBook; src?: string; className?: string; badges?: boolean }) {
  const journal = book.kind === 'journal'
  return (
    <span className={`bk-cover pat-${seeded(book.id, 0, 3)} ${src ? 'has-img' : ''} ${className}`} style={{ '--c': book.color } as React.CSSProperties}>
      {src ? (
        <img src={src} alt="" draggable={false} loading="lazy" />
      ) : (
        <span className="cover-label">
          <span className="cover-kind">{journal ? 'Journal' : 'Novel'}</span>
          <span className="cover-title">{book.title || 'Untitled'}</span>
        </span>
      )}
      {!src && <span className="cover-foot">{book.author ? `@${book.author}` : 'Shiori 栞'}</span>}
      {book.finished && <span className="cover-ribbon" aria-label="Finished" />}
      {badges && (
        <span className="cover-badges">
          {book.locked && (
            <span title="Locked with a PIN">
              <Lock />
            </span>
          )}
          {book.visibility === 'public' && (
            <span title="Public">
              <Globe />
            </span>
          )}
          {book.likes !== undefined && book.likes > 0 && (
            <span title={`${book.likes} likes`}>
              <Heart /> {book.likes}
            </span>
          )}
        </span>
      )}
    </span>
  )
}
