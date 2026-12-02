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
  shareToken?: string | null
}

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
}

export class AuthError extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`api/${path}`, { credentials: 'same-origin', ...init })
  if (res.status === 401) {
    dispatchEvent(new Event('shiori:logout'))
    throw new AuthError('Login required')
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

export const uid = () => crypto.randomUUID()

export const SPINE_COLORS = ['#e9b98a', '#f1d9a8', '#e8a98f', '#f3e4c2', '#c9d4b6', '#f0cf7a', '#d9dde3', '#efc9a0', '#b9c7e8', '#f2b6c6']

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif']

export const assetUrl = (id: string) => `api/assets/${id}`

export const db = {
  me: () => call<{ ok: true }>('me'),
  login: async (password: string) => {
    const res = await fetch('api/login', send('POST', { password }))
    return res.ok
  },
  logout: () => fetch('api/logout', { method: 'POST' }),
  logoutAll: () => fetch('api/logout-all', { method: 'POST' }),

  books: () => call<Book[]>('books').then((b) => b.sort((a, c) => a.createdAt - c.createdAt)),
  book: (id: string) => call<Book | undefined>(`books/${id}`),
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

  shared: (token: string) => call<{ book: Book; chapters: Chapter[] } | undefined>(`share/${token}`),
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
