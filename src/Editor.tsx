import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { db, uid, wordCount, IMAGE_TYPES, type Block, type Chapter } from './db'
import { go } from './App'
import { AssetImage } from './AssetImage'
import History from './History'

type TextType = 'text' | 'heading' | 'quote'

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
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number>(0)
  const say = (msg: string) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2400)
  }

  useEffect(() => {
    db.chapter(chapterId).then((c) => (c ? setCh(c) : go('/')))
  }, [chapterId])

  // Autosave: simpan ~0.8 detik setelah berhenti mengetik, dan saat keluar halaman
  const flush = async () => {
    clearTimeout(timer.current)
    if (latest.current) await db.putChapter(latest.current).then(() => setSaved(true))
  }
  useEffect(() => {
    addEventListener('beforeunload', flush)
    return () => {
      removeEventListener('beforeunload', flush)
      flush()
    }
  }, [])

  function update(fn: (c: Chapter) => Chapter) {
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
    <div className="paper editor page-enter">
      <nav className="topbar sticky">
        <button className="link" onClick={() => (flush(), go(`/book/${ch.bookId}`))}>
          ← Book
        </button>
        <span className="muted small">
          {wordCount(blocks).toLocaleString()} words · {saved ? 'Saved' : 'Saving…'}
        </span>
        <span className="topbar-right">
          <button className="link" onClick={() => setHistory(true)}>
            History
          </button>
          <button className="link" onClick={() => (flush(), go(`/read/${ch.id}`))}>
            Read
          </button>
        </span>
      </nav>

      <article
        className="sheet"
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          addImages(e.dataTransfer.files, blocks.length)
        }}
      >
        <AutoText
          className="ch-title"
          placeholder="Title"
          value={ch.title}
          onChange={(title) => update((c) => ({ ...c, title }))}
          onEnter={() => blocks[0] && setFocusId(blocks[0].id)}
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
                ⋮⋮
              </span>
              {'text' in b && (
                <select value={b.type} onChange={(e) => setBlocks((all) => all.map((x) => (x.id === b.id ? { ...b, type: e.target.value as TextType } : x)))}>
                  <option value="text">Text</option>
                  <option value="heading">Heading</option>
                  <option value="quote">Quote</option>
                </select>
              )}
              <button className="icon" onClick={() => removeBlock(b.id)} title="Delete block">
                ×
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
            />
            <Inserter onPick={(t) => pick(t, i + 1)} />
          </div>
        ))}
      </article>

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
        +
      </button>
      {open && (
        <div className="menu" onMouseLeave={() => setOpen(false)}>
          {(
            [
              ['text', 'Text'],
              ['heading', 'Heading'],
              ['quote', 'Quote'],
              ['image', 'Image'],
              ['divider', 'Divider'],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              onClick={() => {
                setOpen(false)
                onPick(t)
              }}
            >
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
}: {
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
      placeholder={block.type === 'heading' ? 'Heading' : block.type === 'quote' ? 'Quote' : 'Write something…'}
      value={block.text}
      focus={focus}
      onFocused={onFocused}
      onChange={(text) => onChange({ ...block, text })}
      onSplit={onSplit}
      onBackspaceEmpty={onBackspaceEmpty}
      onPasteImages={onPasteImages}
    />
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
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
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
