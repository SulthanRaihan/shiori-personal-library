import { useEffect, useRef, useState } from 'react'
import { db, type Thesaurus, type ThesaurusLang } from './db'

// Kata yang sedang dipilih di editor (blok + posisi), supaya sinonim bisa langsung menggantikannya
export type WordTarget = { blockId: string; start: number; end: number; word: string }

// kata di sekitar kursor: huruf/angka, tanda hubung & apostrof di tengah kata
export function wordAt(text: string, start: number, end: number) {
  if (start !== end) {
    const sel = text.slice(start, end)
    const lead = sel.length - sel.trimStart().length
    const trimmed = sel.trim()
    return trimmed && trimmed.length <= 40 ? { start: start + lead, end: start + lead + trimmed.length, word: trimmed } : null
  }
  const isW = (ch: string) => /[\p{L}\p{N}'’-]/u.test(ch)
  let a = start
  let b = start
  while (a > 0 && isW(text[a - 1])) a--
  while (b < text.length && isW(text[b])) b++
  const word = text.slice(a, b).replace(/^['’-]+|['’-]+$/g, '')
  if (!word) return null
  const s = a + text.slice(a, b).indexOf(word)
  return { start: s, end: s + word.length, word }
}

// samakan huruf besar: "Sedih" → "Murung", "SEDIH" → "MURUNG"
export function matchCase(original: string, next: string) {
  if (original.length > 1 && original === original.toUpperCase() && original !== original.toLowerCase()) return next.toUpperCase()
  if (original[0] && original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()) return next[0].toUpperCase() + next.slice(1)
  return next
}

export default function Synonyms({ target, onReplace, onClose }: { target: WordTarget | null; onReplace: (word: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(target?.word ?? '')
  const [res, setRes] = useState<Thesaurus | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function search(word: string) {
    const w = word.trim()
    setQ(w)
    if (!w) return setRes(null)
    setBusy(true)
    setFailed(false)
    try {
      setRes(await db.thesaurus(w))
    } catch {
      setRes(null)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (target?.word) search(target.word)
    else input.current?.focus()
  }, [target?.word, target?.start])
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  // dengan kata terpilih: klik = ganti. Tanpa: klik = cari kata itu
  const pick = (w: string) => (target ? onReplace(w) : search(w))
  const chip = (w: string, kind = '') => (
    <button key={kind + w} className={`syn-chip ${kind}`} onClick={() => pick(w)} title={target ? `Replace “${target.word}” with “${w}”` : `Look up “${w}”`}>
      {w}
    </button>
  )
  const block = (label: string, r: ThesaurusLang, other: string) =>
    r && (
      <section className="syn-lang" key={label}>
        {res?.id && res?.en && <p className="syn-lang-label">{label}</p>}
        {r.lemma !== res?.query && <p className="muted small">Showing “{r.lemma}”</p>}
        {r.best.length > 0 && <div className="syn-best">{r.best.map((w) => chip(w))}</div>}
        <ul className="syn-groups">
          {r.groups.map((g, i) => (
            <li key={i}>
              <p className="syn-meaning">
                <span className="syn-pos">{g.pos}</span>
                {g.translations.length > 0 && (
                  <>
                    {' '}
                    ≈ {other}:{' '}
                    {g.translations.map((t, j) => (
                      <button key={t} className="syn-tr" onClick={() => pick(t)}>
                        {t}
                        {j < g.translations.length - 1 ? ',' : ''}
                      </button>
                    ))}
                  </>
                )}
              </p>
              {g.synonyms.length > 0 && <div className="syn-row">{g.synonyms.map((w) => chip(w, 'soft'))}</div>}
            </li>
          ))}
        </ul>
      </section>
    )

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside className="drawer syn-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <strong>Synonyms</strong>
          <button className="link" onClick={onClose}>
            Close
          </button>
        </div>
        <form
          className="syn-search"
          onSubmit={(e) => {
            e.preventDefault()
            search(q)
          }}
        >
          <input ref={input} value={q} placeholder="Look up a word…" onChange={(e) => setQ(e.target.value)} />
        </form>
        <p className="drawer-hint">
          {target ? (
            <>
              Tap a word to replace <strong>“{target.word}”</strong> in your text.
            </>
          ) : (
            'Select a word in your writing first to swap it in with one tap.'
          )}
        </p>
        {busy && !res && <p className="drawer-empty">Looking up…</p>}
        {failed && !busy && (
          <p className="drawer-empty">
            Couldn’t reach the dictionary.{' '}
            <button className="link" onClick={() => search(q)}>
              Try again
            </button>
          </p>
        )}
        {res && !res.id && !res.en && <p className="drawer-empty">No synonyms found for “{res.query}”.</p>}
        {res && block('Indonesian', res.id, 'English')}
        {res && block('English', res.en, 'Indonesian')}
        <p className="syn-credit">Wordnet Bahasa · Princeton WordNet. Indonesian suggestions are partly automatic, so check the meaning.</p>
      </aside>
    </div>
  )
}
