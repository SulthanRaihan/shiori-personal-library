import { useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { db, assetUrl, type Book, type Chapter } from './db'
import { go } from './App'
import { fmtDate } from './BookPage'

export type PrintSize = 'a5' | 'a4'
// bab yang dipilih di dialog Export disimpan sebentar di sessionStorage
export const printKey = (bookId: string) => `shiori-print-${bookId}`

// Versi cetak buku: dibuka lalu "Save as PDF" dari dialog cetak browser (iPhone: Share → Print → simpan PDF)
export default function PrintBook({ bookId, size }: { bookId: string; size: PrintSize }) {
  const [data, setData] = useState<{ book: Book; chapters: Chapter[] } | null>(null)
  const [ready, setReady] = useState(false)
  const printed = useRef(false)

  useEffect(() => {
    Promise.all([db.book(bookId), db.chapters(bookId)]).then(([book, chs]) => {
      if (!book) return go('/')
      const want: string[] = JSON.parse(sessionStorage.getItem(printKey(bookId)) ?? '[]')
      const chapters = chs
        .filter((c) => !want.length || want.includes(c.id))
        .sort((a, b) => (book.kind === 'journal' ? a.date - b.date : a.order - b.order))
      setData({ book, chapters })
    })
  }, [bookId])

  // tunggu semua gambar selesai dimuat, baru buka dialog cetak (sekali)
  useEffect(() => {
    if (!data) return
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.print-root img')]
    Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r)))))).then(() => {
      setReady(true)
      if (!printed.current) {
        printed.current = true
        setTimeout(() => print(), 300)
      }
    })
  }, [data])

  if (!data) return <div className="print-root" />
  const { book, chapters } = data
  const journal = book.kind === 'journal'

  return (
    <div className={`print-root size-${size}`}>
      <style>{`@page { size: ${size === 'a5' ? 'A5' : 'A4'} portrait; margin: ${size === 'a5' ? '16mm 14mm 18mm' : '22mm 22mm 24mm'}; }`}</style>
      <div className="print-bar">
        <button className="link" onClick={() => history.back()}>
          <ArrowLeft /> Back
        </button>
        <span className="muted small">
          {size.toUpperCase()} · {chapters.length} {journal ? 'entries' : 'chapters'}
        </span>
        <button className="primary-btn" disabled={!ready} onClick={() => print()}>
          {ready ? 'Save as PDF' : 'Loading images…'}
        </button>
      </div>
      <p className="print-tip">In the print dialog choose “Save as PDF”. On iPhone: tap Share, then Print, then share the preview as PDF.</p>

      <section className="pp cover-pp">
        {book.coverAssetId ? (
          <img className="pp-cover-img" src={assetUrl(book.coverAssetId)} alt="" />
        ) : (
          <div className="pp-title" style={{ '--c': book.color } as React.CSSProperties}>
            <span className="pp-kind">{journal ? 'Journal' : 'Novel'}</span>
            <h1>{book.title || 'Untitled'}</h1>
            <span className="pp-rule" />
          </div>
        )}
      </section>

      {chapters.length > 1 && (
        <section className="pp toc-pp">
          <h2 className="pp-toc-h">Contents</h2>
          <ol>
            {chapters.map((c, i) => (
              <li key={c.id}>
                <span>{c.title || (journal ? fmtDate(c.date) : `Chapter ${i + 1}`)}</span>
                {journal && c.title && <span className="pp-toc-date">{fmtDate(c.date)}</span>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {chapters.map((c, i) => (
        <section key={c.id} className="pp chapter-pp">
          {journal ? <p className="pp-kicker">{fmtDate(c.date)}</p> : <p className="pp-kicker">Chapter {i + 1}</p>}
          <h2 className="pp-ch-title">{c.title || (journal ? fmtDate(c.date) : `Chapter ${i + 1}`)}</h2>
          {c.blocks.map((b) => {
            if (b.type === 'divider') return <div key={b.id} className="pp-divider">✻</div>
            if (b.type === 'image')
              return (
                <figure key={b.id}>
                  <img src={assetUrl(b.assetId)} alt={b.caption} />
                  {b.caption && <figcaption>{b.caption}</figcaption>}
                </figure>
              )
            if (!b.text.trim()) return null
            if (b.type === 'heading') return <h3 key={b.id}>{b.text}</h3>
            if (b.type === 'quote') return <blockquote key={b.id}>{b.text}</blockquote>
            return <p key={b.id}>{b.text}</p>
          })}
        </section>
      ))}
    </div>
  )
}
