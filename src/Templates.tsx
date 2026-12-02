import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { db, uid, type Block, type Book, type BookKind, type Chapter, type Template, type TextBlock } from './db'
import { fmtDate } from './BookPage'

// ── template bawaan: judul + pertanyaan pemandu (heading) dengan paragraf kosong di bawahnya ──
const prompts = (...qs: string[]): TextBlock[] =>
  qs.flatMap((q) => [
    { id: '', type: 'heading' as const, text: q },
    { id: '', type: 'text' as const, text: '' },
  ])
const blank: TextBlock[] = [{ id: '', type: 'text', text: '' }]

export const BUILT_IN: Template[] = [
  { id: 'blank', name: 'Blank page', kind: 'journal', title: '', blocks: blank, builtIn: true, hint: 'Just a date and an empty page' },
  {
    id: 'daily',
    name: 'Daily reflection',
    kind: 'journal',
    title: '',
    builtIn: true,
    hint: 'Three questions for the end of the day',
    blocks: prompts('What happened today?', 'How did I feel?', 'One thing I want to remember'),
  },
  {
    id: 'gratitude',
    name: 'Gratitude',
    kind: 'journal',
    title: '{weekday} · grateful for',
    builtIn: true,
    hint: 'Three good things, small ones count',
    blocks: prompts('Three good things', 'Someone I appreciate today', 'Something I did well'),
  },
  {
    id: 'travel',
    name: 'Travel day',
    kind: 'journal',
    title: 'Day in …',
    builtIn: true,
    hint: 'Where, what you ate, a photo spot',
    blocks: [...prompts('Where I went', 'What I ate', 'The best moment'), { id: '', type: 'quote', text: '' }],
  },
  {
    id: 'dream',
    name: 'Dream log',
    kind: 'journal',
    title: 'Dream · {date}',
    builtIn: true,
    hint: 'Write it before it fades',
    blocks: prompts('The dream', 'People and places in it', 'How it felt when I woke up'),
  },
  {
    id: 'weekly',
    name: 'Weekly review',
    kind: 'journal',
    title: 'Week of {date}',
    builtIn: true,
    hint: 'Look back, then look ahead',
    blocks: prompts('What went well', 'What was hard', 'What I learned', 'Next week I want to…'),
  },
  { id: 'blank-novel', name: 'Blank chapter', kind: 'novel', title: '', blocks: blank, builtIn: true, hint: 'An empty chapter' },
  {
    id: 'scene',
    name: 'Scene card',
    kind: 'novel',
    title: '',
    builtIn: true,
    hint: 'Plan the scene, then write it below',
    blocks: [...prompts('Point of view', 'Goal', 'Conflict', 'Outcome'), { id: '', type: 'divider' }, { id: '', type: 'text', text: '' }],
  },
  {
    id: 'outline',
    name: 'Chapter outline',
    kind: 'novel',
    title: '',
    builtIn: true,
    hint: 'Beginning, middle, end, then draft',
    blocks: [...prompts('Opening', 'Turning point', 'Ending hook'), { id: '', type: 'divider' }, { id: '', type: 'text', text: '' }],
  },
]

// template → judul & blok baru (id baru, token tanggal diisi)
export function fillTemplate(t: Template, now = Date.now()): { title: string; blocks: Block[] } {
  const d = new Date(now)
  const title = t.title
    .replace(/\{date\}/g, fmtDate(now))
    .replace(/\{weekday\}/g, d.toLocaleDateString('en-GB', { weekday: 'long' }))
    .trim()
  return { title, blocks: t.blocks.map((b) => ({ ...b, id: uid() })) }
}

export const allTemplates = (mine: Template[], kind: BookKind) => [...BUILT_IN.filter((t) => t.kind === kind), ...mine.filter((t) => t.kind === kind)]

// ── pemilih template saat membuat entri/bab baru ──
export function TemplatePicker({
  book,
  templates,
  onPick,
  onClose,
  onChanged,
}: {
  book: Book
  templates: Template[]
  onPick: (t: Template) => void
  onClose: () => void
  onChanged: () => void
}) {
  const journal = book.kind === 'journal'
  const list = allTemplates(templates, book.kind)
  const def = book.templateId ?? (journal ? 'blank' : 'blank-novel')
  const [always, setAlways] = useState(false)

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  async function pick(t: Template) {
    if (always && t.id !== def) await db.putBook({ ...book, templateId: t.id })
    onPick(t)
  }
  async function remove(t: Template) {
    if (!confirm(`Delete the template “${t.name}”? Entries made with it stay as they are.`)) return
    await db.deleteTemplate(t.id)
    if (book.templateId === t.id) await db.putBook({ ...book, templateId: null })
    onChanged()
  }

  return (
    <div className="scrim" onClick={onClose}>
      <div className="dialog tpl-dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{journal ? 'New entry from…' : 'New chapter from…'}</h3>
        <ul className="tpl-list">
          {list.map((t) => (
            <li key={t.id}>
              <button className={`tpl-item ${t.id === def ? 'on' : ''}`} onClick={() => pick(t)}>
                <strong>
                  {t.name}
                  {t.id === def && <span className="tpl-default">default</span>}
                </strong>
                <span className="muted small">
                  {t.hint ??
                    (t.blocks
                      .filter((b) => b.type === 'heading')
                      .map((b) => ('text' in b ? b.text : ''))
                      .join(' · ') ||
                      'Your template')}
                </span>
              </button>
              {!t.builtIn && (
                <button className="tpl-del" onClick={() => remove(t)} aria-label={`Delete ${t.name}`} title="Delete template">
                  <X />
                </button>
              )}
            </li>
          ))}
        </ul>
        <label className="check">
          <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> Use my choice as the default for this book
        </label>
        <p className="hint">Make your own: open any entry and choose “Save as template”.</p>
      </div>
    </div>
  )
}

// ── simpan bab sekarang sebagai template ──
export function SaveTemplate({ chapter, kind, onClose, say }: { chapter: Chapter; kind: BookKind; onClose: () => void; say: (m: string) => void }) {
  const [name, setName] = useState(chapter.title && kind === 'novel' ? chapter.title : '')
  const [keepText, setKeepText] = useState(false)
  const [error, setError] = useState('')
  const usable = chapter.blocks.filter((b): b is TextBlock => b.type !== 'image')
  const headings = usable.filter((b) => b.type === 'heading').length

  async function save(e: React.FormEvent) {
    e.preventDefault()
    // tanpa "simpan teks": judul bagian & kutipan tetap, isi paragraf dikosongkan (satu paragraf kosong per bagian)
    const blocks: TextBlock[] = keepText
      ? usable
      : usable
          .map((b) => (b.type === 'text' ? { ...b, text: '' } : b))
          .filter((b, i, all) => !(b.type === 'text' && all[i - 1]?.type === 'text'))
    try {
      await db.saveTemplate({ name: name.trim(), kind, title: '', blocks: blocks.length ? blocks : [{ id: '', type: 'text', text: '' }] })
      say(`Saved “${name.trim()}” as a template`)
      onClose()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="scrim" onClick={onClose}>
      <form className="dialog" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>Save as template</h3>
        <p className="hint">
          {headings
            ? `The ${headings} heading${headings === 1 ? '' : 's'} in this ${kind === 'journal' ? 'entry' : 'chapter'} become the prompts of the template.`
            : 'Tip: add headings as questions (“What happened today?”) — they become the prompts.'}{' '}
          Pictures are not included.
        </p>
        <input autoFocus placeholder="Template name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required />
        <label className="check">
          <input type="checkbox" checked={keepText} onChange={(e) => setKeepText(e.target.checked)} /> Keep the paragraph text too
        </label>
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim()}>
            Save template
          </button>
        </div>
      </form>
    </div>
  )
}
