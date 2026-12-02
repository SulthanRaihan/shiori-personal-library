// Data disimpan di server Shiori (lewat /api). Path relatif, jadi jalan di bawah /shiori/ maupun di root.

export type BookKind = 'journal' | 'novel'
export type ChapterStatus = 'idea' | 'draft' | 'revising' | 'done'

export type Book = {
  id: string
  title: string
  kind: BookKind
  color: string
  finished: boolean
  createdAt: number
  updatedAt: number
  visibility?: 'private' | 'public'
  hidden?: boolean
  shareToken?: string | null
  coverAssetId?: string | null
  tags?: string[]
  templateId?: string | null // template bawaan untuk entri/bab baru
  locked?: boolean // dikunci dengan PIN
  unlocked?: boolean // sudah dibuka di browser ini
  lastWrittenAt?: number | null // hanya dari daftar buku
  chapterCount?: number // hanya dari daftar buku
}
export type Recent = { chapterId: string; chapterTitle: string; updatedAt: number; bookId: string; bookTitle: string; kind: BookKind; color: string; coverAssetId: string | null }

export type Snapshot = { id: string; createdAt: number; name: string; reason: 'manual' | 'beforeRestore' | 'beforeRevise'; title: string; blocks: Block[] }
export type Scrap = { id: string; createdAt: number; blocks: Block[]; source: string }

export type TextBlock = Extract<Block, { type: 'text' | 'heading' | 'quote' }> | Extract<Block, { type: 'divider' }>
export type Template = { id: string; name: string; kind: BookKind; title: string; blocks: TextBlock[]; builtIn?: boolean; hint?: string }

export type Progress = {
  today: string // YYYY-MM-DD lokal
  goal: number
  total: number
  days: { day: string; words: number }[]
  books: { bookId: string | null; title: string; color: string; words: number }[]
}

export type ThesaurusLang = { lemma: string; best: string[]; groups: { pos: string; synonyms: string[]; translations: string[] }[] } | null
export type Thesaurus = { query: string; id: ThesaurusLang; en: ThesaurusLang }

export type CardType = 'character' | 'place' | 'thing'
export type Card = { id: string; bookId: string; type: CardType; name: string; aliases: string[]; summary: string; notes: string; assetId: string | null; createdAt?: number }

export type Idea = { id: string; text: string; bookId: string | null; createdAt: number }

export type SearchHit =
  | { type: 'book'; bookId: string; bookTitle: string; kind: BookKind; color: string; tags: string[] }
  | { type: 'chapter'; bookId: string; bookTitle: string; kind: BookKind; color: string; chapterId: string; title: string; date: number; snippet: string }

// buku orang lain (atau milik sendiri) seperti tampil di perpustakaan bersama
export type PublicBook = Pick<Book, 'id' | 'title' | 'kind' | 'color' | 'finished' | 'coverAssetId'> & { author: string; likes: number; liked: boolean }

export type Me = { id: number; username: string; isAdmin: boolean; storageUsed: number; storageQuota: number }

export type Block =
  | { id: string; type: 'text' | 'heading' | 'quote'; text: string }
  | { id: string; type: 'image'; assetId: string; caption: string }
  | { id: string; type: 'divider' }

export type Chapter = {
  id: string
  bookId: string
  title: string
  date: number
  order: number
  status: ChapterStatus
  blocks: Block[]
  updatedAt: number
  published?: boolean
  mode?: 'draft' | 'revise'
  resumeNote?: string
  versionName?: string // nama versi yang sedang aktif (kosong = belum pernah bercabang)
  versions?: number // jumlah versi lain, hanya dari daftar bab
}
export type Branch = { id: string; createdAt: number; updatedAt: number; name: string; title: string; blocks: Block[] }

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone

export class AuthError extends Error {}
export class LockedError extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  // zona waktu browser: server memakainya untuk menentukan "hari ini" di log progres
  const res = await fetch(`api/${path}`, { credentials: 'same-origin', ...init, headers: { ...init?.headers, 'X-Timezone': TZ } })
  if (res.status === 401) {
    dispatchEvent(new Event('shiori:logout'))
    throw new AuthError('Login required')
  }
  if (res.status === 423) {
    // buku terkunci: minta PIN (lihat Lock.tsx)
    const { bookId } = await res.json().catch(() => ({}))
    dispatchEvent(new CustomEvent('shiori:locked', { detail: { bookId } }))
    throw new LockedError('Book is locked')
  }
  if (res.status === 404) return undefined as T
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json()
}
const send = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const OFFLINE = 'Could not reach Shiori. Check your connection and try again.'
const offline = (): never => {
  throw new Error(OFFLINE)
}
async function post(path: string, method: string, body: unknown) {
  const res = await fetch(`api/${path}`, send(method, body)).catch(() => null)
  if (!res) return OFFLINE
  return res.ok ? null : ((await res.json().catch(() => ({}))).error ?? 'Something went wrong') as string
}

export const uid = () => crypto.randomUUID()

// pastel dari ikon Shiori: periwinkle, pink, kuning mentega, mint, lilac, peach…
export const SPINE_COLORS = ['#8f9cf0', '#f5a3c0', '#f7d27a', '#9fdcc0', '#c6b3f3', '#f9bf98', '#9ed2f2', '#f4e3c6', '#f39a8e', '#c3dba6', '#ffc9d9', '#b9c3f7']

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif']

// gambar di buku orang lain dibuka lewat bukunya (server memeriksa buku itu publik & babnya dipublish)
export const assetUrl = (id: string, bookId?: string) => `api/assets/${id}${bookId ? `?book=${bookId}` : ''}`

export const db = {
  me: () => call<Me>('me'),
  login: async (username: string, password: string) => {
    const res = await fetch('api/login', send('POST', { username, password }))
    return res.ok ? null : ((await res.json().catch(() => ({}))).error ?? 'Could not log in')
  },
  signup: async (invite: string, username: string, password: string) => {
    const res = await fetch('api/signup', send('POST', { invite, username, password }))
    return res.ok ? null : ((await res.json().catch(() => ({}))).error ?? 'Could not sign up')
  },
  changePassword: async (current: string, next: string) => {
    const res = await fetch('api/password', send('POST', { current, next }))
    return res.ok ? null : ((await res.json().catch(() => ({}))).error ?? 'Could not change password')
  },
  logout: () => fetch('api/logout', { method: 'POST' }),
  logoutAll: () => fetch('api/logout-all', { method: 'POST' }),

  books: () => call<Book[]>('books').then((b) => b.sort((a, c) => a.createdAt - c.createdAt)),
  book: (id: string) => call<Book | undefined>(`books/${id}`),
  recent: () => call<Recent | null>('recent'),
  putBook: (b: Book) => call(`books/${b.id}`, send('PUT', { ...b, updatedAt: Date.now() })),
  deleteBook: (id: string) => call(`books/${id}`, { method: 'DELETE' }),
  share: (id: string) => call<{ shareToken: string }>(`books/${id}/share`, { method: 'POST' }),
  unshare: (id: string) => call(`books/${id}/share`, { method: 'DELETE' }),

  chapters: (bookId: string) => call<Chapter[]>(`books/${bookId}/chapters`).then((c) => c.sort((a, b) => a.order - b.order)),
  chapter: (id: string) => call<Chapter | undefined>(`chapters/${id}`),
  putChapter: (c: Chapter) => call(`chapters/${c.id}`, send('PUT', c)),
  deleteChapter: (c: Chapter) => call(`chapters/${c.id}`, { method: 'DELETE' }),

  putAsset: async (id: string, file: Blob) => {
    if (!IMAGE_TYPES.includes(file.type)) throw new Error('Only JPG, PNG, WebP, GIF, HEIC or AVIF images')
    const blob = await shrink(file)
    return call(`assets/${id}`, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob })
  },
  deleteAsset: (id: string) => call(`assets/${id}`, { method: 'DELETE' }),

  shared: (token: string) => call<{ book: PublicBook; chapters: Chapter[] } | undefined>(`share/${token}`),

  snapshots: (chapterId: string) => call<Snapshot[]>(`chapters/${chapterId}/snapshots`),
  saveSnapshot: (chapterId: string, name = '', reason: 'manual' | 'beforeRevise' = 'manual') =>
    call<{ id: string }>(`chapters/${chapterId}/snapshots`, send('POST', { name, reason })),
  restoreSnapshot: (id: string) => call<Chapter>(`snapshots/${id}/restore`, { method: 'POST' }),
  deleteSnapshot: (id: string) => call(`snapshots/${id}`, { method: 'DELETE' }),
  branches: (chapterId: string) => call<Branch[]>(`chapters/${chapterId}/branches`),
  addBranch: async (chapterId: string, name: string, blank = false) => {
    const res = await fetch(`api/chapters/${chapterId}/branches`, send('POST', { name, blank })).catch(offline)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error ?? 'Could not create the version')
    return j as Branch
  },
  renameBranch: (id: string, name: string) => post(`branches/${id}`, 'PUT', { name }),
  switchBranch: (id: string) => call<Chapter>(`branches/${id}/switch`, { method: 'POST' }),
  deleteBranch: (id: string) => call(`branches/${id}`, { method: 'DELETE' }),
  scraps: (bookId: string) => call<Scrap[]>(`books/${bookId}/scraps`),
  addScrap: (bookId: string, blocks: Block[], source: string) => call(`books/${bookId}/scraps`, send('POST', { blocks, source })),
  deleteScrap: (id: string) => call(`scraps/${id}`, { method: 'DELETE' }),
  cards: (bookId: string) => call<Card[]>(`books/${bookId}/cards`),
  putCard: async (c: Card) => {
    const res = await fetch(`api/cards/${c.id}`, send('PUT', c)).catch(offline)
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not save')
  },
  deleteCard: (id: string) => call(`cards/${id}`, { method: 'DELETE' }),
  // kunci buku: mengembalikan pesan error, atau null kalau berhasil
  lock: (id: string, pin: string) => post(`books/${id}/lock`, 'POST', { pin }),
  unlock: (id: string, pin: string) => post(`books/${id}/unlock`, 'POST', { pin }),
  relock: (id: string) => post(`books/${id}/relock`, 'POST', {}),
  removeLock: (id: string, password?: string) => post(`books/${id}/lock`, 'DELETE', { password }),
  templates: () => call<Template[]>('templates'),
  saveTemplate: async (t: Omit<Template, 'id'>) => {
    const res = await fetch('api/templates', send('POST', t)).catch(offline)
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not save')
  },
  deleteTemplate: (id: string) => call(`templates/${id}`, { method: 'DELETE' }),
  progress: () => call<Progress>('progress'),
  setGoal: (goal: number) => post('progress/goal', 'PUT', { goal }),
  thesaurus: (q: string) => call<Thesaurus>(`thesaurus?q=${encodeURIComponent(q)}`),
  ideas: () => call<Idea[]>('ideas'),
  addIdea: async (text: string, bookId: string | null) => {
    const res = await fetch('api/ideas', send('POST', { text, bookId })).catch(offline)
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not save')
    return (await res.json()) as { id: string }
  },
  putIdea: (i: Idea) => call(`ideas/${i.id}`, send('PUT', { text: i.text, bookId: i.bookId })),
  deleteIdea: (id: string) => call(`ideas/${id}`, { method: 'DELETE' }),
  search: (q: string) => call<SearchHit[]>(`search?q=${encodeURIComponent(q)}`),
  library: () => call<PublicBook[]>('library'),
  author: (username: string) => call<{ username: string; books: PublicBook[] } | undefined>(`u/${username}`),
  read: (bookId: string) => call<{ book: PublicBook; chapters: Chapter[] } | undefined>(`read/${bookId}`),
  like: (bookId: string, on: boolean) => call<{ likes: number; liked: boolean }>(`books/${bookId}/like`, { method: on ? 'POST' : 'DELETE' }),

  admin: {
    invites: () => call<{ code: string; createdAt: number; usedAt: number | null; usedBy: string | null }[]>('admin/invites'),
    newInvite: () => call<{ code: string }>('admin/invites', { method: 'POST' }),
    deleteInvite: (code: string) => call(`admin/invites/${code}`, { method: 'DELETE' }),
    users: () =>
      call<{ id: number; username: string; isAdmin: number; disabled: number; createdAt: number; books: number; storage: number }[]>('admin/users'),
    setDisabled: (id: number, disabled: boolean) => call(`admin/users/${id}/disabled`, send('POST', { disabled })),
    setHidden: (bookId: string, hidden: boolean) => call(`admin/books/${bookId}/hidden`, send('POST', { hidden })),
  },
}

// Foto besar dari HP diperkecil dulu (sisi terpanjang 2400px) supaya upload cepat di internet lambat
async function shrink(file: Blob): Promise<Blob> {
  if (file.type === 'image/gif' || file.size < 1.5 * 1024 * 1024) return file
  try {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, 2400 / Math.max(img.width, img.height))
    const canvas = new OffscreenCanvas(Math.round(img.width * scale), Math.round(img.height * scale))
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const out = await canvas.convertToBlob({ type: 'image/webp', quality: 0.88 })
    return out.size < file.size ? out : file
  } catch {
    return file
  }
}

export function wordCount(blocks: Block[]) {
  return blocks.reduce((n, b) => n + ('text' in b ? b.text.split(/\s+/).filter(Boolean).length : 0), 0)
}
