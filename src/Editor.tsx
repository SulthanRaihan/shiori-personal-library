import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { db, uid, wordCount, IMAGE_TYPES, type Block, type Book, type BookKind, type Chapter } from './db'
import { ArrowLeft, BookOpen, Check, GitBranch, GripVertical, Heading2, History as HistoryIcon, Image as ImageIcon, LayoutTemplate, Loader, Minus, PenLine, Plus, Quote, Replace, Sparkles, Type, Users, X } from 'lucide-react'
import { KindIcon } from './Cover'
import { go } from './App'
import { AssetImage } from './AssetImage'
import History from './History'
import Versions from './Versions'
import { CastDrawer } from './Cast'
import { SaveTemplate } from './Templates'
import Synonyms, { matchCase, wordAt, type WordTarget } from './Synonyms'
import { repeatedWords } from './repeated'

type TextType = 'text' | 'heading' | 'quote'

// simpanan terakhir yang masih berjalan; editor berikutnya menunggu ini dulu sebelum memuat bab
let pendingSave: Promise<unknown> = Promise.resolve()

export default function Editor({ chapterId }: { chapterId: string }) {
  const [ch, setCh] = useState<Chapter | null>(null)
  const [saved, setSaved] = useState(true)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const latest = useRef<Chapter | null>(null)
  const timer = useRef<number>(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const insertAt = useRef(0)
  const [history, setHistory] = useState(false)
  const [cast, setCast] = useState(false)
  const [versions, setVersions] = useState(false)
  const [syn, setSyn] = useState<WordTarget | null | false>(false) // false = tertutup, null = terbuka tanpa kata
  const lastSel = useRef<{ blockId: string; start: number; end: number } | null>(null)
  const [savingTpl, setSavingTpl] = useState<BookKind | null>(null)
  const [note, setNote] = useState<string | null>(null) // banner "lanjut dari sini"
  const [leaving, setLeaving] = useState<string | null>(null) // tujuan saat menanyakan catatan
  const edited = useRef(false)
  const hunt = useRef<Record<string, number>>({})
  const [toast, setToast] = useState('')
  const [book, setBook] = useState<Book | null>(null)
  const toastTimer = useRef<number>(0)
  const say = (msg: string) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2400)
  }

  useEffect(() => {
    pendingSave.then(() => db.chapter(chapterId)).then((c) => {
      if (!c) return go('/')
      setCh(c)
      if (c.resumeNote?.trim()) setNote(c.resumeNote)
      db.book(c.bookId).then((b) => setBook(b ?? null), () => {})
    })
  }, [chapterId])

  // Autosave: simpan ~0.8 detik setelah berhenti mengetik, dan saat keluar halaman
  const flush = async () => {
    clearTimeout(timer.current)
    if (!latest.current) return
    const p = db.putChapter(latest.current).then(() => setSaved(true))
    pendingSave = p.catch(() => {})
    await p
  }
  // ingat pilihan teks terakhir di sebuah blok (untuk kamus sinonim)
  useEffect(() => {
    const on = () => {
      const el = document.activeElement
      if (el instanceof HTMLTextAreaElement && el.dataset.block) lastSel.current = { blockId: el.dataset.block, start: el.selectionStart, end: el.selectionEnd }
    }
    document.addEventListener('selectionchange', on)
    return () => document.removeEventListener('selectionchange', on)
  }, [])

  useEffect(() => {
    addEventListener('beforeunload', flush)
    return () => {
      removeEventListener('beforeunload', flush)
      flush()
    }
  }, [])

  function update(fn: (c: Chapter) => Chapter, content = true) {
    if (content) edited.current = true
    setCh((prev) => {
      if (!prev) return prev
      const next = { ...fn(prev), updatedAt: Date.now() }
      latest.current = next
      return next
    })
    setSaved(false)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 800)
  }

  const setBlocks = (fn: (b: Block[]) => Block[]) => update((c) => ({ ...c, blocks: fn(c.blocks) }))

  if (!ch) return null
  const blocks = ch.blocks
  const mode = ch.mode ?? 'draft'
  const repeated = mode === 'revise' ? repeatedWords(blocks) : []

  // Draft -> Revisi: simpan snapshot dulu supaya versi draft selalu bisa dilihat lagi
  async function switchMode(next: 'draft' | 'revise') {
    if (next === mode) return
    if (next === 'revise') {
      await flush()
      await db.saveSnapshot(ch!.id, '', 'beforeRevise')
      say('Draft saved as a snapshot. Revising now.')
    }
    update((c) => ({ ...c, mode: next }), false)
  }

  // Keluar dari editor: kalau tadi menulis, tanya mau lanjut dari mana besok
  function leave(path: string) {
    if (edited.current) setLeaving(path)
    else (flush(), go(path))
  }
  async function finishLeave(text: string | null) {
    const path = leaving!
    if (text !== null) update((c) => ({ ...c, resumeNote: text.trim() }), false)
    await flush()
    go(path)
  }
  function closeNote() {
    setNote(null)
    update((c) => ({ ...c, resumeNote: '' }), false)
  }

  // Klik kata berulang: pilih kemunculan berikutnya di tulisan
  function findWord(word: string) {
    const areas = [...document.querySelectorAll<HTMLTextAreaElement>('.sheet .block-wrap textarea')]
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu')
    const hits: [HTMLTextAreaElement, number][] = []
    for (const a of areas) for (const m of a.value.matchAll(re)) hits.push([a, m.index!])
    if (!hits.length) return
    const n = (hunt.current[word] ?? -1) + 1
    hunt.current[word] = n % hits.length
    const [a, at] = hits[n % hits.length]
    a.focus()
    a.setSelectionRange(at, at + word.length)
    a.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  function openSynonyms() {
    const s = lastSel.current
    const b = s && ch!.blocks.find((x) => x.id === s.blockId)
    const w = b && 'text' in b ? wordAt(b.text, s!.start, s!.end) : null
    setSyn(w && s ? { blockId: s.blockId, ...w } : null)
  }
  function replaceWord(next: string) {
    if (!syn) return
    const b = ch!.blocks.find((x) => x.id === syn.blockId)
    if (!b || !('text' in b) || b.text.slice(syn.start, syn.end) !== syn.word) {
      say('That word has changed — select it again')
      return setSyn(null)
    }
    const word = matchCase(syn.word, next)
    const text = b.text.slice(0, syn.start) + word + b.text.slice(syn.end)
    setBlocks((all) => all.map((x) => (x.id === b.id ? { ...b, text } : x)))
    say(`“${syn.word}” → “${word}”`)
    const at = { blockId: b.id, start: syn.start, end: syn.start + word.length }
    setSyn(false)
    // pilih kata baru supaya mudah diganti lagi
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLTextAreaElement>(`textarea[data-block="${b.id}"]`)
      el?.focus()
      el?.setSelectionRange(at.start, at.end)
    })
  }

  function insert(index: number, block: Block) {
    setBlocks((b) => [...b.slice(0, index), block, ...b.slice(index)])
    if (block.type !== 'divider' && block.type !== 'image') setFocusId(block.id)
  }

  function removeBlock(id: string, focusPrev = false) {
    const i = blocks.findIndex((b) => b.id === id)
    const b = blocks[i]
    // blok yang dihapus tidak hilang: masuk ke Potongan buku ini (gambar tetap disimpan)
    if (b.type === 'image' || ('text' in b && b.text.trim())) {
      db.addScrap(ch!.bookId, [b], ch!.title)
      say('Moved to Scraps')
    }
    if (focusPrev) {
      const prev = blocks.slice(0, i).reverse().find((x) => 'text' in x)
      if (prev) setFocusId(prev.id + ':end')
    }
    setBlocks((all) => {
      const next = all.filter((x) => x.id !== id)
      return next.length ? next : [{ id: uid(), type: 'text', text: '' }]
    })
  }

  async function addImages(files: FileList | File[], index: number) {
    const imgs = [...files].filter((f) => IMAGE_TYPES.includes(f.type))
    if (imgs.length < [...files].length) alert('Some files were skipped. Use JPG, PNG, WebP, GIF, HEIC or AVIF images.')
    const made: Block[] = []
    for (const f of imgs) {
      const assetId = uid()
      await db.putAsset(assetId, f)
      made.push({ id: uid(), type: 'image', assetId, caption: '' })
    }
    if (made.length) setBlocks((b) => [...b.slice(0, index), ...made, ...b.slice(index)])
  }

  function drop(targetId: string) {
    if (!dragId || dragId === targetId) return
    setBlocks((all) => {
      const next = [...all]
      const [moved] = next.splice(
        next.findIndex((b) => b.id === dragId),
        1,
      )
      next.splice(
        next.findIndex((b) => b.id === targetId),
        0,
        moved,
      )
      return next
    })
  }

  return (
    <div className={`paper editor ${mode} page-enter`}>
      <nav className="ed-bar">
        <button className="ed-back" onClick={() => leave(`/book/${ch.bookId}`)} title="Back to the book">
          <ArrowLeft />
          <span>{book?.title || 'Book'}</span>
        </button>
        <span className="editor-status">
          <span className="seg small-seg mode-seg">
            <button className={mode === 'draft' ? 'on' : ''} onClick={() => switchMode('draft')} title="Write freely: no spell check, no word count">
              <PenLine /> Draft
            </button>
            <button className={mode === 'revise' ? 'on' : ''} onClick={() => switchMode('revise')} title="Polish: spell check, word count, repeated words">
              <Sparkles /> Revise
            </button>
          </span>
          {ch.versionName && (
            <button className="ver-chip" onClick={() => setVersions(true)} title="You're writing in this version">
              <GitBranch /> {ch.versionName}
            </button>
          )}
          <span className={`save-state ${saved ? '' : 'busy'}`}>
            {saved ? <Check /> : <Loader />}
            {mode === 'revise' && `${wordCount(blocks).toLocaleString()} words · `}
            {saved ? 'Saved' : 'Saving'}
          </span>
        </span>
        <span className="ed-tools">
          <button onMouseDown={(e) => e.preventDefault()} onClick={openSynonyms} title="Synonyms for the selected word">
            <Replace />
            <span>Synonyms</span>
          </button>
          <button onClick={() => setCast(true)} title="Characters, places and notes">
            <Users />
            <span>Cast</span>
          </button>
          <button onClick={() => setVersions(true)} title="Other versions of this chapter">
            <GitBranch />
            <span>Versions</span>
          </button>
          <button onClick={() => setHistory(true)} title="Snapshots of this chapter">
            <HistoryIcon />
            <span>History</span>
          </button>
          <button onClick={() => db.book(ch.bookId).then((b) => b && setSavingTpl(b.kind))} title="Save as template">
            <LayoutTemplate />
            <span>Template</span>
          </button>
          <button className="ed-read" onClick={() => leave(`/read/${ch.id}`)} title="Read this chapter">
            <BookOpen />
            <span>Read</span>
          </button>
        </span>
      </nav>

      {note && (
        <div className="resume-banner">
          <span className="resume-label">Pick up from here</span>
          <p>{note}</p>
          <button className="icon" onClick={closeNote} title="Done, hide this note">
            <X />
          </button>
        </div>
      )}

      {repeated.length > 0 && (
        <div className="repeated">
          <span className="muted small">Used often:</span>
          {repeated.map(([w, n]) => (
            <button key={w} onClick={() => findWord(w)} title="Show the next place this word appears">
              {w} <span>{n}×</span>
            </button>
          ))}
        </div>
      )}

      <article
        className="sheet"
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          addImages(e.dataTransfer.files, blocks.length)
        }}
      >
        {book && (
          <p className="sheet-eyebrow">
            <KindIcon kind={book.kind} />
            {book.title || 'Untitled'} · {new Date(ch.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        )}
        <AutoText
          className="ch-title"
          placeholder="Title"
          value={ch.title}
          onChange={(title) => update((c) => ({ ...c, title }))}
          onEnter={() => blocks[0] && setFocusId(blocks[0].id)}
          spellCheck={mode === 'revise'}
        />

        <Inserter onPick={(t) => pick(t, 0)} />
        {blocks.map((b, i) => (
          <div
            key={b.id}
            className={`block-wrap ${dragId === b.id ? 'dragging' : ''}`}
            onDragOver={(e) => dragId && e.preventDefault()}
            onDrop={() => drop(b.id)}
          >
            <div className="block-tools">
              <span className="handle" draggable onDragStart={() => setDragId(b.id)} onDragEnd={() => setDragId(null)} title="Drag to move">
                <GripVertical />
              </span>
              {'text' in b && (
                <select value={b.type} onChange={(e) => setBlocks((all) => all.map((x) => (x.id === b.id ? { ...b, type: e.target.value as TextType } : x)))}>
                  <option value="text">Text</option>
                  <option value="heading">Heading</option>
                  <option value="quote">Quote</option>
                </select>
              )}
              <button className="icon" onClick={() => removeBlock(b.id)} title="Delete block">
                <X />
              </button>
            </div>

            <BlockView
              block={b}
              focus={focusId?.startsWith(b.id) ? (focusId.endsWith(':end') ? 'end' : 'start') : null}
              onFocused={() => setFocusId(null)}
              onChange={(nb) => setBlocks((all) => all.map((x) => (x.id === b.id ? nb : x)))}
              onSplit={(before, after) => {
                const nb: Block = { id: uid(), type: 'text', text: after }
                setBlocks((all) => {
                  const j = all.findIndex((x) => x.id === b.id)
                  return [...all.slice(0, j), { ...(all[j] as Extract<Block, { text: string }>), text: before }, nb, ...all.slice(j + 1)]
                })
                setFocusId(nb.id)
              }}
              onBackspaceEmpty={() => i > 0 && removeBlock(b.id, true)}
              onPasteImages={(files) => addImages(files, i + 1)}
              spellCheck={mode === 'revise'}
            />
            <Inserter onPick={(t) => pick(t, i + 1)} />
          </div>
        ))}
      </article>

      {savingTpl && <SaveTemplate chapter={ch} kind={savingTpl} onClose={() => setSavingTpl(null)} say={say} />}
      {syn !== false && <Synonyms target={syn} onReplace={replaceWord} onClose={() => setSyn(false)} />}
      {cast && <CastDrawer chapter={ch} onClose={() => setCast(false)} />}
      {versions && (
        <Versions
          chapter={ch}
          flush={flush}
          onClose={() => setVersions(false)}
          onSwitched={(c, from) => {
            clearTimeout(timer.current)
            latest.current = null
            setCh(c)
            setSaved(true)
            say(`Now writing in “${c.versionName}”. “${from}” is kept under Versions.`)
          }}
          onRename={(versionName) => update((c) => ({ ...c, versionName }), false)}
          onInsert={(bs) => {
            setBlocks((all) => [...all, ...bs.map((x) => ({ ...x, id: uid() }))])
            say('Copied to the end of this version')
          }}
          say={say}
        />
      )}
      {history && (
        <History
          chapter={ch}
          flush={flush}
          onClose={() => setHistory(false)}
          onRestored={(c) => {
            clearTimeout(timer.current)
            latest.current = null
            setCh(c)
            setSaved(true)
            say('Restored. The previous text was kept as a snapshot.')
          }}
          onInsert={(bs) => {
            setBlocks((all) => {
              const empty = all.length === 1 && 'text' in all[0] && !all[0].text.trim() // bab kosong: ganti blok kosongnya
              return [...(empty ? [] : all), ...bs.map((x) => ({ ...x, id: uid() }))]
            })
            say('Added to the end of this chapter')
          }}
          say={say}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
      {leaving && <ResumePrompt initial={ch.resumeNote ?? ''} onDone={finishLeave} />}

      <input
        ref={fileInput}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) addImages(e.target.files, insertAt.current)
          e.target.value = ''
        }}
      />
    </div>
  )

  function pick(t: Block['type'], index: number) {
    if (t === 'image') {
      insertAt.current = index
      fileInput.current?.click()
    } else if (t === 'divider') insert(index, { id: uid(), type: 'divider' })
    else insert(index, { id: uid(), type: t, text: '' })
  }
}

function Inserter({ onPick }: { onPick: (t: Block['type']) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`inserter ${open ? 'open' : ''}`}>
      <button className="plus" onClick={() => setOpen(!open)} title="Insert block">
        <Plus />
      </button>
      {open && (
        <div className="menu" onMouseLeave={() => setOpen(false)}>
          {(
            [
              ['text', 'Text', Type],
              ['heading', 'Heading', Heading2],
              ['quote', 'Quote', Quote],
              ['image', 'Image', ImageIcon],
              ['divider', 'Divider', Minus],
            ] as const
          ).map(([t, label, Icon]) => (
            <button
              key={t}
              onClick={() => {
                setOpen(false)
                onPick(t)
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function BlockView({
  block,
  focus,
  onFocused,
  onChange,
  onSplit,
  onBackspaceEmpty,
  onPasteImages,
  spellCheck,
}: {
  spellCheck: boolean
  block: Block
  focus: 'start' | 'end' | null
  onFocused: () => void
  onChange: (b: Block) => void
  onSplit: (before: string, after: string) => void
  onBackspaceEmpty: () => void
  onPasteImages: (files: File[]) => void
}) {
  if (block.type === 'divider') return <hr className="divider" />
  if (block.type === 'image')
    return (
      <figure className="figure">
        <AssetImage id={block.assetId} />
        <input className="caption-input" placeholder="Add a caption (optional)" value={block.caption} onChange={(e) => onChange({ ...block, caption: e.target.value })} />
      </figure>
    )
  return (
    <AutoText
      className={`b-${block.type}`}
      blockId={block.id}
      placeholder={block.type === 'heading' ? 'Heading' : block.type === 'quote' ? 'Quote' : 'Write something…'}
      value={block.text}
      focus={focus}
      onFocused={onFocused}
      onChange={(text) => onChange({ ...block, text })}
      onSplit={onSplit}
      onBackspaceEmpty={onBackspaceEmpty}
      onPasteImages={onPasteImages}
      spellCheck={spellCheck}
    />
  )
}

// Ditanya saat keluar: "Besok lanjut dari mana?"
function ResumePrompt({ initial, onDone }: { initial: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(initial)
  return (
    <div className="scrim" onClick={() => onDone(null)}>
      <form
        className="dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          onDone(text)
        }}
      >
        <h3>Where to pick up next time?</h3>
        <textarea
          autoFocus
          rows={3}
          className="resume-input"
          placeholder="e.g. Mina finally opens the letter. Start with her hands shaking."
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
        />
        <p className="hint">Optional. It shows at the top of this chapter next time you open it.</p>
        <div className="dialog-actions">
          <button type="button" onClick={() => onDone(null)}>
            Skip
          </button>
          <button className="primary">Save note</button>
        </div>
      </form>
    </div>
  )
}

// Textarea yang tingginya mengikuti isi
function AutoText(props: {
  className: string
  placeholder: string
  value: string
  focus?: 'start' | 'end' | null
  onFocused?: () => void
  onChange: (v: string) => void
  onEnter?: () => void
  onSplit?: (before: string, after: string) => void
  onBackspaceEmpty?: () => void
  onPasteImages?: (files: File[]) => void
  spellCheck?: boolean
  blockId?: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const fit = () => {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 'px'
    }
    fit()
    // hitung ulang saat lebar layar berubah (HP diputar, jendela diubah)
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [props.value])
  useEffect(() => {
    if (!props.focus) return
    const el = ref.current!
    el.focus()
    const pos = props.focus === 'end' ? el.value.length : 0
    el.setSelectionRange(pos, pos)
    props.onFocused?.()
  }, [props.focus])

  return (
    <textarea
      ref={ref}
      rows={1}
      className={`autotext ${props.className}`}
      data-block={props.blockId}
      spellCheck={props.spellCheck ?? false}
      autoCorrect={props.spellCheck ? 'on' : 'off'}
      placeholder={props.placeholder}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onPaste={(e) => {
        const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
        if (files.length && props.onPasteImages) {
          e.preventDefault()
          props.onPasteImages(files)
        }
      }}
      onKeyDown={(e) => {
        const el = e.currentTarget
        // Enter = blok baru (dipecah di posisi kursor). Shift+Enter = baris baru biasa.
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault()
          if (props.onEnter) return props.onEnter()
          props.onSplit?.(el.value.slice(0, el.selectionStart), el.value.slice(el.selectionEnd))
        }
        if (e.key === 'Backspace' && el.value === '' && props.onBackspaceEmpty) {
          e.preventDefault()
          props.onBackspaceEmpty()
        }
      }}
    />
  )
}
