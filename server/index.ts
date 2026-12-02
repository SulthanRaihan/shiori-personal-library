// Shiori server: API kecil + file web hasil build. Satu pengguna (kamu), data di SQLite + folder gambar.
// Jalan langsung dengan Node 24 (type stripping), tanpa langkah build.
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DATA = process.env.DATA_DIR ?? './data'
const PORT = Number(process.env.PORT ?? 8787)
const PASSWORD = process.env.SHIORI_PASSWORD ?? ''
const SECRET = process.env.SHIORI_SECRET ?? ''
const SECURE = process.env.COOKIE_SECURE !== '0'
if (!PASSWORD || SECRET.length < 32) throw new Error('Set SHIORI_PASSWORD and SHIORI_SECRET (32+ chars) in .env')

const ASSETS = join(DATA, 'assets')
const BACKUPS = join(DATA, 'backups')
mkdirSync(ASSETS, { recursive: true })
mkdirSync(BACKUPS, { recursive: true })

const db = new DatabaseSync(join(DATA, 'shiori.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, data TEXT NOT NULL, share_token TEXT UNIQUE, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS chapters (id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, data TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS chapters_book ON chapters(book_id);
  CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT OR IGNORE INTO settings (key, value) VALUES ('session_epoch', '1');
`)

type Row = { data: string; share_token?: string | null }
const parse = (r: Row) => ({ ...JSON.parse(r.data), shareToken: r.share_token ?? null })
const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s)

// ── sesi: cookie bertanda tangan HMAC, berlaku 90 hari ──
// "epoch" disimpan di database. Menaikkannya membuat semua cookie lama tidak berlaku (logout semua device).
const sign = (v: string) => createHmac('sha256', SECRET).update(v).digest('base64url')
const epoch = () => (db.prepare(`SELECT value FROM settings WHERE key = 'session_epoch'`).get() as { value: string }).value
function sessionValid(c: Context) {
  const raw = getCookie(c, 'shiori_session') ?? ''
  const [exp, ep, sig] = raw.split('.')
  if (!exp || !ep || !sig || Number(exp) < Date.now() || ep !== epoch()) return false
  const a = Buffer.from(sig)
  const b = Buffer.from(sign(`${exp}.${ep}`))
  return a.length === b.length && timingSafeEqual(a, b)
}

// Hanya format gambar biasa. SVG ditolak karena bisa berisi skrip.
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif'])

const app = new Hono()
const api = new Hono()

// header keamanan untuk semua respons
app.use('*', async (c, next) => {
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Frame-Options', 'DENY')
  c.header('Referrer-Policy', 'no-referrer')
})

let failedLogins = 0
api.post('/login', async (c) => {
  // perlambat tebakan password berulang
  await new Promise((r) => setTimeout(r, Math.min(5000, 300 * 2 ** failedLogins)))
  const { password } = await c.req.json<{ password?: string }>().catch(() => ({ password: '' }))
  const a = Buffer.from(String(password ?? ''))
  const b = Buffer.from(PASSWORD)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    failedLogins = Math.min(failedLogins + 1, 6)
    return c.json({ error: 'Wrong password' }, 401)
  }
  failedLogins = 0
  const payload = `${Date.now() + 90 * 864e5}.${epoch()}`
  setCookie(c, 'shiori_session', `${payload}.${sign(payload)}`, { httpOnly: true, sameSite: 'Lax', secure: SECURE, path: '/', maxAge: 90 * 86400 })
  return c.json({ ok: true })
})
api.post('/logout', (c) => {
  deleteCookie(c, 'shiori_session', { path: '/' })
  return c.json({ ok: true })
})

// ── link berbagi (tanpa login, hanya baca) ──
function sharedBook(token: string) {
  return db.prepare('SELECT data, share_token FROM books WHERE share_token = ?').get(token) as Row | undefined
}
api.get('/share/:token', (c) => {
  const row = sharedBook(c.req.param('token'))
  if (!row) return c.json({ error: 'Not found' }, 404)
  const book = parse(row)
  // bab "idea" tetap privat walau bukunya dibagikan
  const chapters = (db.prepare('SELECT data FROM chapters WHERE book_id = ?').all(book.id) as Row[])
    .map((r) => JSON.parse(r.data))
    .filter((ch) => ch.status !== 'idea')
  return c.json({ book: { id: book.id, title: book.title, kind: book.kind, color: book.color }, chapters })
})
api.get('/share/:token/assets/:id', async (c) => {
  const row = sharedBook(c.req.param('token'))
  const id = c.req.param('id')
  if (!row || !isId(id)) return c.notFound()
  // gambar hanya boleh dibuka kalau memang dipakai di buku yang dibagikan
  const used = db
    .prepare(`SELECT 1 FROM chapters WHERE book_id = ? AND instr(data, ?) > 0 AND json_extract(data, '$.status') != 'idea'`)
    .get(parse(row).id, id)
  return used ? sendAsset(c, id) : c.notFound()
})

// ── semua di bawah ini butuh login ──
api.use('*', async (c, next) => (sessionValid(c) ? next() : c.json({ error: 'Login required' }, 401)))
api.get('/me', (c) => c.json({ ok: true }))
api.post('/logout-all', (c) => {
  db.prepare(`UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'session_epoch'`).run()
  deleteCookie(c, 'shiori_session', { path: '/' })
  return c.json({ ok: true })
})

api.get('/books', (c) => c.json((db.prepare('SELECT data, share_token FROM books').all() as Row[]).map(parse)))
api.get('/books/:id', (c) => {
  const row = db.prepare('SELECT data, share_token FROM books WHERE id = ?').get(c.req.param('id')) as Row | undefined
  return row ? c.json(parse(row)) : c.json(null, 404)
})
api.put('/books/:id', async (c) => {
  const id = c.req.param('id')
  const { shareToken: _ignored, ...book } = await c.req.json()
  if (!isId(id) || book.id !== id) return c.json({ error: 'Bad id' }, 400)
  db.prepare('INSERT INTO books (id, data, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(
    id,
    JSON.stringify(book),
    Date.now(),
  )
  return c.json({ ok: true })
})
api.delete('/books/:id', async (c) => {
  const id = c.req.param('id')
  const rows = db.prepare('SELECT data FROM chapters WHERE book_id = ?').all(id) as Row[]
  for (const r of rows) await removeAssetsOf(JSON.parse(r.data))
  db.prepare('DELETE FROM books WHERE id = ?').run(id)
  return c.json({ ok: true })
})
api.post('/books/:id/share', (c) => {
  const token = randomBytes(16).toString('base64url')
  db.prepare('UPDATE books SET share_token = ? WHERE id = ?').run(token, c.req.param('id'))
  return c.json({ shareToken: token })
})
api.delete('/books/:id/share', (c) => {
  db.prepare('UPDATE books SET share_token = NULL WHERE id = ?').run(c.req.param('id'))
  return c.json({ shareToken: null })
})

api.get('/books/:id/chapters', (c) =>
  c.json((db.prepare('SELECT data FROM chapters WHERE book_id = ?').all(c.req.param('id')) as Row[]).map((r) => JSON.parse(r.data))),
)
api.get('/chapters/:id', (c) => {
  const row = db.prepare('SELECT data FROM chapters WHERE id = ?').get(c.req.param('id')) as Row | undefined
  return row ? c.json(JSON.parse(row.data)) : c.json(null, 404)
})
api.put('/chapters/:id', async (c) => {
  const id = c.req.param('id')
  const ch = await c.req.json()
  if (!isId(id) || ch.id !== id || !isId(ch.bookId)) return c.json({ error: 'Bad id' }, 400)
  db.prepare('INSERT INTO chapters (id, book_id, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(
    id,
    ch.bookId,
    JSON.stringify(ch),
  )
  return c.json({ ok: true })
})
api.delete('/chapters/:id', async (c) => {
  const row = db.prepare('SELECT data FROM chapters WHERE id = ?').get(c.req.param('id')) as Row | undefined
  if (row) await removeAssetsOf(JSON.parse(row.data))
  db.prepare('DELETE FROM chapters WHERE id = ?').run(c.req.param('id'))
  return c.json({ ok: true })
})

api.put('/assets/:id', async (c) => {
  const id = c.req.param('id')
  const mime = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!isId(id) || !IMAGE_TYPES.has(mime)) return c.json({ error: 'Only JPG, PNG, WebP, GIF, HEIC or AVIF images' }, 415)
  const buf = Buffer.from(await c.req.arrayBuffer())
  if (buf.length > 20 * 1024 * 1024) return c.json({ error: 'Too large' }, 413)
  await writeFile(join(ASSETS, id), buf)
  db.prepare('INSERT OR REPLACE INTO assets (id, mime, size, created_at) VALUES (?, ?, ?, ?)').run(id, mime, buf.length, Date.now())
  return c.json({ ok: true })
})
api.get('/assets/:id', (c) => (isId(c.req.param('id')) ? sendAsset(c, c.req.param('id')) : c.notFound()))
api.delete('/assets/:id', async (c) => {
  await removeAsset(c.req.param('id'))
  return c.json({ ok: true })
})

async function sendAsset(c: Context, id: string) {
  const row = db.prepare('SELECT mime FROM assets WHERE id = ?').get(id) as { mime: string } | undefined
  if (!row || !IMAGE_TYPES.has(row.mime)) return c.notFound()
  const body = await readFile(join(ASSETS, id))
  return c.body(body, 200, { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=31536000, immutable' })
}
async function removeAsset(id: string) {
  if (!isId(id)) return
  db.prepare('DELETE FROM assets WHERE id = ?').run(id)
  await unlink(join(ASSETS, id)).catch(() => {})
}
async function removeAssetsOf(ch: { blocks?: { type: string; assetId?: string }[] }) {
  for (const b of ch.blocks ?? []) if (b.type === 'image' && b.assetId) await removeAsset(b.assetId)
}

app.route('/api', api)
// file web hasil `vite build`
app.use('/*', serveStatic({ root: './dist' }))
app.get('*', serveStatic({ path: './dist/index.html' }))

// ── backup harian jam 04: salinan database utuh, simpan 14 hari ──
let lastBackup = ''
setInterval(() => {
  const now = new Date()
  const day = now.toISOString().slice(0, 10)
  if (now.getHours() !== 4 || lastBackup === day) return
  lastBackup = day
  const file = join(BACKUPS, `shiori-${day}.db`)
  if (!existsSync(file)) db.exec(`VACUUM INTO '${file}'`)
  const old = readdirSync(BACKUPS).sort().slice(0, -14)
  for (const f of old) unlinkSync(join(BACKUPS, f))
  console.log(`backup written: ${file}`)
}, 5 * 60 * 1000)

serve({ fetch: app.fetch, port: PORT }, () => console.log(`Shiori on :${PORT}`))
