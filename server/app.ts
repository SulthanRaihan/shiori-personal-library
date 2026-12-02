// Shiori server: perpustakaan bersama kecil. Tiap akun punya rak sendiri; buku bisa privat atau publik
// (publik = terlihat oleh sesama pemilik akun, bukan seluruh internet). Bab baru terlihat orang lain setelah dipublish.
import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { buildEpub, type EpubImage } from './epub.ts'
import { lookup } from './thesaurus.ts'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Options = {
  dataDir: string
  secret: string
  secureCookie: boolean
  adminUsername: string
  adminPassword: string
  quotaBytes: number
  loginDelay?: boolean
}

type User = { id: number; username: string; is_admin: number; disabled: number; epoch: number }
type BookRow = { id: string; owner_id: number; data: string; visibility: string; hidden: number; share_token: string | null }

export const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif'])
const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s)
const USERNAME = /^[a-z0-9_]{3,20}$/

export function openDb(dataDir: string) {
  mkdirSync(join(dataDir, 'assets'), { recursive: true })
  mkdirSync(join(dataDir, 'backups'), { recursive: true })
  const db = new DatabaseSync(join(dataDir, 'shiori.db'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS invites (
      code TEXT PRIMARY KEY, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      used_by INTEGER, used_at INTEGER);
    CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, data TEXT NOT NULL, share_token TEXT UNIQUE, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chapters (id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS chapters_book ON chapters(book_id);
    CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS likes (
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL, PRIMARY KEY (book_id, user_id));
    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS snapshots_chapter ON snapshots(chapter_id);
    CREATE TABLE IF NOT EXISTS scraps (
      id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS scraps_book ON scraps(book_id);
    CREATE TABLE IF NOT EXISTS ideas (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL,
      book_id TEXT REFERENCES books(id) ON DELETE SET NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ideas_user ON ideas(user_id);
    CREATE TABLE IF NOT EXISTS cards (
      id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS cards_book ON cards(book_id);
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS templates_user ON templates(user_id);
    CREATE TABLE IF NOT EXISTS progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, book_id TEXT NOT NULL, words INTEGER NOT NULL,
      PRIMARY KEY (user_id, day, book_id));
    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS branches_chapter ON branches(chapter_id);
    CREATE TABLE IF NOT EXISTS book_locks (
      book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
  `)
  // migrasi dari versi satu pengguna: tambah kolom pemilik & visibilitas
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name)
  if (!cols('books').includes('owner_id')) {
    db.exec(`ALTER TABLE books ADD COLUMN owner_id INTEGER REFERENCES users(id);
             ALTER TABLE books ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private';
             ALTER TABLE books ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
             CREATE INDEX IF NOT EXISTS books_owner ON books(owner_id);`)
  }
  if (!cols('users').includes('daily_goal')) db.exec(`ALTER TABLE users ADD COLUMN daily_goal INTEGER NOT NULL DEFAULT 0`)
  if (!cols('assets').includes('owner_id')) db.exec(`ALTER TABLE assets ADD COLUMN owner_id INTEGER REFERENCES users(id)`)
  return db
}

export function hashPassword(pw: string) {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 32).toString('base64')}`
}
function checkPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split('$')
  if (!salt || !hash) return false
  const a = scryptSync(pw, Buffer.from(salt, 'base64'), 32)
  const b = Buffer.from(hash, 'base64')
  return a.length === b.length && timingSafeEqual(a, b)
}
// kata "tulisan" saja (paragraf & kutipan): judul bagian dari template tidak dihitung
function proseWords(blocks: unknown) {
  if (!Array.isArray(blocks)) return 0
  return blocks.reduce((n: number, b: { type?: string; text?: unknown }) =>
    (b?.type === 'text' || b?.type === 'quote') && typeof b.text === 'string' ? n + b.text.split(/\s+/).filter(Boolean).length : n, 0)
}
// tanggal lokal YYYY-MM-DD menurut header X-Timezone dari browser (zona tidak dikenal → UTC)
function localDay(c: Context, t = Date.now()) {
  const tz = c.req.header('x-timezone') || 'UTC'
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t)
  } catch {
    return new Date(t).toISOString().slice(0, 10)
  }
}

// hash palsu supaya login username yang tidak ada butuh waktu yang sama (tidak membocorkan username mana yang terdaftar)
const DUMMY_HASH = hashPassword(randomBytes(8).toString('hex'))

export function createApp(opts: Options) {
  const db = openDb(opts.dataDir)
  const ASSETS = join(opts.dataDir, 'assets')

  // Akun admin pertama dari .env; buku lama (versi satu pengguna) jadi milik admin
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    if (!USERNAME.test(opts.adminUsername)) throw new Error('SHIORI_ADMIN_USERNAME: 3-20 chars, a-z 0-9 _')
    db.prepare('INSERT INTO users (username, pass_hash, is_admin, created_at) VALUES (?, ?, 1, ?)').run(
      opts.adminUsername,
      hashPassword(opts.adminPassword),
      Date.now(),
    )
  }
  const admin = db.prepare('SELECT id FROM users WHERE is_admin = 1 ORDER BY id LIMIT 1').get() as { id: number }
  db.prepare('UPDATE books SET owner_id = ? WHERE owner_id IS NULL').run(admin.id)
  db.prepare('UPDATE assets SET owner_id = ? WHERE owner_id IS NULL').run(admin.id)

  // ── sesi: cookie "userId.kedaluwarsa.epoch.tanda-tangan". Epoch per akun → "log out everywhere" ──
  const sign = (v: string) => createHmac('sha256', opts.secret).update(v).digest('base64url')
  function currentUser(c: Context): User | null {
    const [uid, exp, ep, sig] = (getCookie(c, 'shiori_session') ?? '').split('.')
    if (!uid || !exp || !ep || !sig || Number(exp) < Date.now()) return null
    const a = Buffer.from(sig)
    const b = Buffer.from(sign(`${uid}.${exp}.${ep}`))
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const u = db.prepare('SELECT id, username, is_admin, disabled, epoch FROM users WHERE id = ?').get(Number(uid)) as User | undefined
    return u && !u.disabled && String(u.epoch) === ep ? u : null
  }
  function startSession(c: Context, u: { id: number; epoch: number }) {
    const payload = `${u.id}.${Date.now() + 90 * 864e5}.${u.epoch}`
    setCookie(c, 'shiori_session', `${payload}.${sign(payload)}`, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: opts.secureCookie,
      path: '/',
      maxAge: 90 * 86400,
    })
  }

  // ── bantuan data ──
  const bookRow = (id: string) =>
    db.prepare('SELECT id, owner_id, data, visibility, hidden, share_token FROM books WHERE id = ?').get(id) as BookRow | undefined
  const author = (id: number) => (db.prepare('SELECT username FROM users WHERE id = ?').get(id) as { username: string } | undefined)?.username ?? '?'
  const likeInfo = (bookId: string, userId: number) => ({
    likes: (db.prepare('SELECT COUNT(*) n FROM likes WHERE book_id = ?').get(bookId) as { n: number }).n,
    liked: !!db.prepare('SELECT 1 FROM likes WHERE book_id = ? AND user_id = ?').get(bookId, userId),
  })
  // versi lengkap untuk pemilik
  const ownBook = (r: BookRow) => ({ ...JSON.parse(r.data), id: r.id, visibility: r.visibility, hidden: !!r.hidden, shareToken: r.share_token })
  // versi untuk pembaca lain: tanpa token berbagi
  const coverOf = (r: BookRow): string | null => {
    const id = JSON.parse(r.data).coverAssetId
    return typeof id === 'string' && isId(id) ? id : null
  }
  const publicBook = (r: BookRow, viewerId: number) => {
    const d = JSON.parse(r.data)
    return { id: r.id, title: d.title, kind: d.kind, color: d.color, finished: !!d.finished, coverAssetId: coverOf(r), author: author(r.owner_id), ...likeInfo(r.id, viewerId) }
  }
  const publishedChapters = (bookId: string) =>
    (db.prepare(`SELECT data FROM chapters WHERE book_id = ? AND json_extract(data, '$.published') = 1`).all(bookId) as { data: string }[]).map(
      (r) => {
        // catatan pribadi penulis tidak ikut ke pembaca
        const { resumeNote: _n, versionName: _v, mode: _m, ...ch } = JSON.parse(r.data)
        return ch
      },
    )
  // buku publik yang boleh dilihat sesama anggota
  const isVisiblePublic = (r: BookRow) =>
    r.visibility === 'public' && !r.hidden && !(db.prepare('SELECT disabled FROM users WHERE id = ?').get(r.owner_id) as { disabled: number }).disabled

  async function removeAsset(id: string) {
    if (!isId(id)) return
    db.prepare('DELETE FROM assets WHERE id = ?').run(id)
    await unlink(join(ASSETS, id)).catch(() => {})
  }
  // Gambar bisa dipakai di bab, snapshot, potongan, kartu, atau cover. File baru dihapus kalau sudah tidak dipakai di mana pun.
  const assetIdsIn = (json: string) => [...json.matchAll(/"assetId":"([0-9a-f-]{36})"/g)].map((m) => m[1])
  const assetInUse = (id: string, ownerId: number) =>
    !!(
      db.prepare('SELECT 1 FROM chapters c JOIN books b ON b.id = c.book_id WHERE b.owner_id = ? AND instr(c.data, ?) > 0').get(ownerId, id) ||
      db
        .prepare('SELECT 1 FROM snapshots s JOIN chapters c ON c.id = s.chapter_id JOIN books b ON b.id = c.book_id WHERE b.owner_id = ? AND instr(s.data, ?) > 0')
        .get(ownerId, id) ||
      db.prepare('SELECT 1 FROM scraps s JOIN books b ON b.id = s.book_id WHERE b.owner_id = ? AND instr(s.data, ?) > 0').get(ownerId, id) ||
      db
        .prepare('SELECT 1 FROM branches v JOIN chapters c ON c.id = v.chapter_id JOIN books b ON b.id = c.book_id WHERE b.owner_id = ? AND instr(v.data, ?) > 0')
        .get(ownerId, id) ||
      db.prepare('SELECT 1 FROM cards k JOIN books b ON b.id = k.book_id WHERE b.owner_id = ? AND instr(k.data, ?) > 0').get(ownerId, id) ||
      db.prepare(`SELECT 1 FROM books WHERE owner_id = ? AND json_extract(data, '$.coverAssetId') = ?`).get(ownerId, id)
    )
  async function removeUnused(ids: (string | null | undefined)[], ownerId: number) {
    for (const id of new Set(ids))
      if (id && isId(id) && db.prepare('SELECT 1 FROM assets WHERE id = ? AND owner_id = ?').get(id, ownerId) && !assetInUse(id, ownerId))
        await removeAsset(id)
  }
  async function sendAsset(c: Context, id: string) {
    const row = db.prepare('SELECT mime FROM assets WHERE id = ?').get(id) as { mime: string } | undefined
    if (!row || !IMAGE_TYPES.has(row.mime)) return c.notFound()
    const body = await readFile(join(ASSETS, id))
    return c.body(body, 200, { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=31536000, immutable' })
  }
  // gambar boleh dibuka orang lain hanya kalau jadi cover buku itu atau dipakai di bab yang dipublish,
  // dan gambarnya memang milik pemilik buku
  const usedInPublished = (bookId: string, assetId: string) =>
    !!db.prepare(`SELECT 1 FROM chapters WHERE book_id = ? AND json_extract(data, '$.published') = 1 AND instr(data, ?) > 0`).get(bookId, assetId)
  const shownInBook = (r: BookRow, assetId: string) =>
    !!db.prepare('SELECT 1 FROM assets WHERE id = ? AND owner_id = ?').get(assetId, r.owner_id) && (coverOf(r) === assetId || usedInPublished(r.id, assetId))

  const app = new Hono()
  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('X-Frame-Options', 'DENY')
    c.header('Referrer-Policy', 'no-referrer')
  })

  const api = new Hono<{ Variables: { user: User } }>()
  // data API tidak boleh disimpan cache browser (kecuali yang menentukan sendiri, mis. gambar)
  api.use('*', async (c, next) => {
    await next()
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store')
  })

  // ── login, daftar ──
  const failures = new Map<string, number>()
  const slow = (key: string) =>
    opts.loginDelay === false ? Promise.resolve() : new Promise((r) => setTimeout(r, Math.min(5000, 300 * 2 ** (failures.get(key) ?? 0))))

  api.post('/login', async (c) => {
    const { username = '', password = '' } = await c.req.json<Record<string, string>>().catch(() => ({}) as Record<string, string>)
    const name = String(username).trim().toLowerCase()
    await slow(name)
    const u = db.prepare('SELECT id, pass_hash, disabled, epoch FROM users WHERE username = ?').get(name) as
      | { id: number; pass_hash: string; disabled: number; epoch: number }
      | undefined
    const ok = checkPassword(String(password), u?.pass_hash ?? DUMMY_HASH) && u && !u.disabled
    if (!ok) {
      failures.set(name, Math.min((failures.get(name) ?? 0) + 1, 6))
      return c.json({ error: 'Wrong username or password' }, 401)
    }
    failures.delete(name)
    startSession(c, u)
    return c.json({ ok: true })
  })

  api.post('/signup', async (c) => {
    const { invite = '', username = '', password = '' } = await c.req.json<Record<string, string>>().catch(() => ({}) as Record<string, string>)
    const name = String(username).trim().toLowerCase()
    await slow('signup')
    const inv = db.prepare('SELECT code FROM invites WHERE code = ? AND used_by IS NULL').get(String(invite).trim()) as { code: string } | undefined
    if (!inv) {
      failures.set('signup', Math.min((failures.get('signup') ?? 0) + 1, 6))
      return c.json({ error: 'This invite code is not valid or was already used' }, 400)
    }
    if (!USERNAME.test(name)) return c.json({ error: 'Username: 3–20 characters, lowercase letters, numbers or _' }, 400)
    if (String(password).length < 8) return c.json({ error: 'Password needs at least 8 characters' }, 400)
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(name)) return c.json({ error: 'That username is taken' }, 409)
    db.exec('BEGIN')
    try {
      const res = db.prepare('INSERT INTO users (username, pass_hash, created_at) VALUES (?, ?, ?)').run(name, hashPassword(String(password)), Date.now())
      const used = db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ? AND used_by IS NULL').run(res.lastInsertRowid, Date.now(), inv.code)
      if (used.changes !== 1) throw new Error('invite race')
      db.exec('COMMIT')
      failures.delete('signup')
      startSession(c, { id: Number(res.lastInsertRowid), epoch: 1 })
      return c.json({ ok: true })
    } catch {
      db.exec('ROLLBACK')
      return c.json({ error: 'This invite code is not valid or was already used' }, 400)
    }
  })

  api.post('/logout', (c) => {
    deleteCookie(c, 'shiori_session', { path: '/' })
    deleteCookie(c, 'shiori_unlock', { path: '/' })
    return c.json({ ok: true })
  })

  // ── link berbagi (tanpa login, hanya bab yang dipublish) ──
  const sharedRow = (token: string) =>
    db.prepare('SELECT id, owner_id, data, visibility, hidden, share_token FROM books WHERE share_token = ?').get(token) as BookRow | undefined
  api.get('/share/:token', (c) => {
    const r = sharedRow(c.req.param('token'))
    if (!r || r.hidden) return c.json({ error: 'Not found' }, 404)
    const d = JSON.parse(r.data)
    return c.json({
      book: { id: r.id, title: d.title, kind: d.kind, color: d.color, coverAssetId: coverOf(r), author: author(r.owner_id) },
      chapters: publishedChapters(r.id),
    })
  })
  api.get('/share/:token/assets/:id', async (c) => {
    const r = sharedRow(c.req.param('token'))
    const id = c.req.param('id')
    if (!r || r.hidden || !isId(id) || !shownInBook(r, id)) return c.notFound()
    return sendAsset(c, id)
  })

  // ── semua di bawah ini butuh login ──
  api.use('*', async (c, next) => {
    const u = currentUser(c)
    if (!u) return c.json({ error: 'Login required' }, 401)
    c.set('user', u)
    await next()
  })
  const me = (c: Context<{ Variables: { user: User } }>) => c.get('user')

  // ── kunci buku ──
  // Buku terkunci: isinya (bab, snapshot, potongan, kartu, export) hanya keluar setelah PIN benar.
  // Status "terbuka" disimpan di cookie sesi (hilang saat browser ditutup), berlaku 30 menit sejak aktivitas terakhir.
  // Tanda tangannya memuat epoch akun & hash PIN: log out everywhere / ganti PIN = semua yang terbuka terkunci lagi.
  const UNLOCK_MS = 30 * 60 * 1000
  const lockHash = (bookId: string) => (db.prepare('SELECT hash FROM book_locks WHERE book_id = ?').get(bookId) as { hash: string } | undefined)?.hash
  const unlockCache = new WeakMap<Context, Map<string, string>>()
  const unlockSig = (u: User, bookId: string, exp: string, hash: string) => sign(`unlock.${u.id}.${u.epoch}.${bookId}.${exp}.${hash}`)
  function unlocks(c: Context) {
    let m = unlockCache.get(c)
    if (!m) {
      m = new Map()
      for (const e of (getCookie(c, 'shiori_unlock') ?? '').split(',')) {
        const [id, exp, sig] = e.split('.')
        if (id && exp && sig && Number(exp) > Date.now()) m.set(id, `${exp}.${sig}`)
      }
      unlockCache.set(c, m)
    }
    return m
  }
  function writeUnlocks(c: Context) {
    const v = [...unlocks(c)].slice(-20).map(([id, rest]) => `${id}.${rest}`).join(',')
    if (!v) return deleteCookie(c, 'shiori_unlock', { path: '/' })
    setCookie(c, 'shiori_unlock', v, { httpOnly: true, sameSite: 'Lax', secure: opts.secureCookie, path: '/' })
  }
  function openUnlock(c: Context, bookId: string, hash: string) {
    const exp = String(Date.now() + UNLOCK_MS)
    unlocks(c).set(bookId, `${exp}.${unlockSig(me(c), bookId, exp, hash)}`)
    writeUnlocks(c)
  }
  // true = buku tidak dikunci, atau sudah dibuka di browser ini. refresh: perpanjang 30 menit
  function isOpen(c: Context, bookId: string, refresh = true) {
    const hash = lockHash(bookId)
    if (!hash) return true
    const [exp, sig] = (unlocks(c).get(bookId) ?? '').split('.')
    if (!exp || !sig) return false
    const a = Buffer.from(sig)
    const b = Buffer.from(unlockSig(me(c), bookId, exp, hash))
    if (a.length !== b.length || !timingSafeEqual(a, b)) return false
    if (refresh && Number(exp) - Date.now() < UNLOCK_MS - 60_000) openUnlock(c, bookId, hash) // perpanjang paling sering tiap menit
    return true
  }
  const lockedRes = (c: Context, bookId: string) => c.json({ error: 'locked', bookId }, 423)
  // penjaga untuk semua route isi buku: hanya berlaku untuk pemilik (orang lain tetap dapat 404 dari route-nya)
  const guard = (find: (id: string) => { book_id: string; owner_id: number } | undefined) =>
    async (c: Context<{ Variables: { user: User } }>, next: () => Promise<void>) => {
      const row = find(c.req.param('id') ?? '')
      if (row && row.owner_id === me(c).id && !isOpen(c, row.book_id)) return lockedRes(c, row.book_id)
      await next()
    }
  const bookOwner = (id: string) => db.prepare('SELECT id book_id, owner_id FROM books WHERE id = ?').get(id) as { book_id: string; owner_id: number } | undefined
  const viaChapter = (id: string) =>
    db.prepare('SELECT c.book_id, b.owner_id FROM chapters c JOIN books b ON b.id = c.book_id WHERE c.id = ?').get(id) as { book_id: string; owner_id: number } | undefined
  const via = (table: string) => (id: string) =>
    db.prepare(`SELECT x.book_id, b.owner_id FROM ${table} x JOIN books b ON b.id = x.book_id WHERE x.id = ?`).get(id) as { book_id: string; owner_id: number } | undefined
  const viaSnapshot = (id: string) =>
    db
      .prepare('SELECT c.book_id, b.owner_id FROM snapshots s JOIN chapters c ON c.id = s.chapter_id JOIN books b ON b.id = c.book_id WHERE s.id = ?')
      .get(id) as { book_id: string; owner_id: number } | undefined
  const viaBranch = (id: string) =>
    db
      .prepare('SELECT c.book_id, b.owner_id FROM branches v JOIN chapters c ON c.id = v.chapter_id JOIN books b ON b.id = c.book_id WHERE v.id = ?')
      .get(id) as { book_id: string; owner_id: number } | undefined
  for (const path of ['/books/:id/chapters', '/books/:id/export.epub', '/books/:id/scraps', '/books/:id/cards']) api.use(path, guard(bookOwner))
  api.on(['PUT', 'DELETE'], '/books/:id', guard(bookOwner))
  api.use('/chapters/:id', guard(viaChapter))
  api.use('/chapters/:id/*', guard(viaChapter))
  api.use('/snapshots/:id', guard(viaSnapshot))
  api.use('/snapshots/:id/*', guard(viaSnapshot))
  api.use('/scraps/:id', guard(via('scraps')))
  api.use('/branches/:id', guard(viaBranch))
  api.use('/branches/:id/*', guard(viaBranch))
  api.use('/cards/:id', guard(via('cards')))

  const PIN_RULE = 'Use 4–64 characters'
  const pinOk = (pin: unknown): pin is string => typeof pin === 'string' && pin.length >= 4 && pin.length <= 64
  // pasang atau ganti PIN. Mengganti PIN hanya bisa saat buku sedang terbuka. Buku terkunci selalu privat & tanpa link berbagi.
  api.post('/books/:id/lock', async (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json({ error: 'Not found' }, 404)
    if (!isOpen(c, r.id, false)) return lockedRes(c, r.id)
    const { pin } = await c.req.json<{ pin?: unknown }>().catch(() => ({}) as { pin?: unknown })
    if (!pinOk(pin)) return c.json({ error: PIN_RULE }, 400)
    const hash = hashPassword(pin)
    db.prepare('INSERT INTO book_locks (book_id, hash, created_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET hash = excluded.hash').run(r.id, hash, Date.now())
    db.prepare("UPDATE books SET visibility = 'private', share_token = NULL WHERE id = ?").run(r.id)
    openUnlock(c, r.id, hash) // yang baru memasang PIN tetap di dalam
    return c.json({ ok: true })
  })
  api.post('/books/:id/unlock', async (c) => {
    const r = bookRow(c.req.param('id'))
    const u = me(c)
    if (!r || r.owner_id !== u.id) return c.json({ error: 'Not found' }, 404)
    const hash = lockHash(r.id)
    if (!hash) return c.json({ ok: true })
    const key = `lock:${u.id}:${r.id}`
    await slow(key)
    const { pin } = await c.req.json<{ pin?: unknown }>().catch(() => ({}) as { pin?: unknown })
    if (typeof pin !== 'string' || !checkPassword(pin, hash)) {
      failures.set(key, Math.min((failures.get(key) ?? 0) + 1, 6))
      return c.json({ error: 'Wrong PIN' }, 400)
    }
    failures.delete(key)
    openUnlock(c, r.id, hash)
    return c.json({ ok: true })
  })
  // kunci lagi sekarang (di browser ini)
  api.post('/books/:id/relock', (c) => {
    unlocks(c).delete(c.req.param('id'))
    writeUnlocks(c)
    return c.json({ ok: true })
  })
  // lepas kunci: saat buku terbuka, atau dengan password akun kalau PIN lupa
  api.delete('/books/:id/lock', async (c) => {
    const r = bookRow(c.req.param('id'))
    const u = me(c)
    if (!r || r.owner_id !== u.id) return c.json({ error: 'Not found' }, 404)
    if (!isOpen(c, r.id, false)) {
      const { password } = await c.req.json<{ password?: unknown }>().catch(() => ({}) as { password?: unknown })
      await slow(u.username)
      const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(u.id) as { pass_hash: string }
      if (typeof password !== 'string' || !checkPassword(password, row.pass_hash)) {
        failures.set(u.username, Math.min((failures.get(u.username) ?? 0) + 1, 6))
        return c.json({ error: 'Wrong password' }, 400)
      }
      failures.delete(u.username)
    }
    db.prepare('DELETE FROM book_locks WHERE book_id = ?').run(r.id)
    unlocks(c).delete(r.id)
    writeUnlocks(c)
    return c.json({ ok: true })
  })
  const withLock = (c: Context, b: ReturnType<typeof ownBook>) => {
    const locked = !!lockHash(b.id)
    return { ...b, locked, unlocked: locked && isOpen(c, b.id, false) }
  }

  api.get('/me', (c) => {
    const u = me(c)
    const used = (db.prepare('SELECT COALESCE(SUM(size), 0) n FROM assets WHERE owner_id = ?').get(u.id) as { n: number }).n
    return c.json({ id: u.id, username: u.username, isAdmin: !!u.is_admin, storageUsed: used, storageQuota: opts.quotaBytes })
  })
  api.post('/logout-all', (c) => {
    db.prepare('UPDATE users SET epoch = epoch + 1 WHERE id = ?').run(me(c).id)
    deleteCookie(c, 'shiori_session', { path: '/' })
    return c.json({ ok: true })
  })
  api.post('/password', async (c) => {
    const { current = '', next = '' } = await c.req.json<Record<string, string>>().catch(() => ({}) as Record<string, string>)
    const u = me(c)
    await slow(u.username)
    const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(u.id) as { pass_hash: string }
    if (!checkPassword(String(current), row.pass_hash)) {
      failures.set(u.username, Math.min((failures.get(u.username) ?? 0) + 1, 6))
      return c.json({ error: 'Current password is wrong' }, 400)
    }
    if (String(next).length < 8) return c.json({ error: 'New password needs at least 8 characters' }, 400)
    // password baru → semua sesi lama berakhir, sesi ini diperbarui
    db.prepare('UPDATE users SET pass_hash = ?, epoch = epoch + 1 WHERE id = ?').run(hashPassword(String(next)), u.id)
    startSession(c, { id: u.id, epoch: u.epoch + 1 })
    return c.json({ ok: true })
  })

  // ── rak sendiri ──
  // + kapan terakhir menulis & jumlah bab (untuk urutan rak "Lanjut menulis")
  api.get('/books', (c) => {
    const rows = db
      .prepare(
        `SELECT b.id, b.owner_id, b.data, b.visibility, b.hidden, b.share_token,
           (SELECT max(json_extract(c.data, '$.updatedAt')) FROM chapters c WHERE c.book_id = b.id) last_written,
           (SELECT count(*) FROM chapters c WHERE c.book_id = b.id) n
         FROM books b WHERE b.owner_id = ?`,
      )
      .all(me(c).id) as (BookRow & { last_written: number | null; n: number })[]
    return c.json(rows.map((r) => ({ ...withLock(c, ownBook(r)), lastWrittenAt: r.last_written ?? null, chapterCount: r.n })))
  })
  // bab yang terakhir ditulis (kartu "Lanjut menulis"); buku terkunci yang belum dibuka dilewati
  api.get('/recent', (c) => {
    const rows = db
      .prepare(
        `SELECT c.data, b.id book_id FROM chapters c JOIN books b ON b.id = c.book_id
         WHERE b.owner_id = ? ORDER BY json_extract(c.data, '$.updatedAt') DESC LIMIT 20`,
      )
      .all(me(c).id) as { data: string; book_id: string }[]
    for (const r of rows) {
      if (!isOpen(c, r.book_id, false)) continue
      const ch = JSON.parse(r.data)
      const b = JSON.parse(bookRow(r.book_id)!.data)
      return c.json({
        chapterId: ch.id,
        chapterTitle: ch.title ?? '',
        updatedAt: ch.updatedAt ?? 0,
        bookId: r.book_id,
        bookTitle: b.title ?? '',
        kind: b.kind,
        color: b.color,
        coverAssetId: b.coverAssetId ?? null,
      })
    }
    return c.json(null)
  })
  api.get('/books/:id', (c) => {
    const r = bookRow(c.req.param('id'))
    return r && r.owner_id === me(c).id ? c.json(withLock(c, ownBook(r))) : c.json(null, 404)
  })
  api.put('/books/:id', async (c) => {
    const id = c.req.param('id')
    const body = await c.req.json()
    const { shareToken: _s, visibility, hidden: _h, id: bodyId, locked: _l, unlocked: _u, lastWrittenAt: _w, chapterCount: _n, ...data } = body
    if (!isId(id) || bodyId !== id) return c.json({ error: 'Bad id' }, 400)
    const vis = visibility === 'public' && !lockHash(id) ? 'public' : 'private' // buku terkunci selalu privat
    const existing = bookRow(id)
    if (existing && existing.owner_id !== me(c).id) return c.json({ error: 'Not found' }, 404)
    data.id = id
    // cover hanya boleh gambar milik sendiri; cover lama dihapus kalau diganti
    const ownsAsset = (a: unknown) => typeof a === 'string' && isId(a) && !!db.prepare('SELECT 1 FROM assets WHERE id = ? AND owner_id = ?').get(a, me(c).id)
    if (!ownsAsset(data.coverAssetId)) delete data.coverAssetId
    // tag: huruf kecil, unik, maks 10 tag @ 24 karakter
    data.tags = Array.isArray(data.tags)
      ? [...new Set((data.tags as unknown[]).filter((t): t is string => typeof t === 'string').map((t) => t.trim().toLowerCase().slice(0, 24)).filter(Boolean))].slice(0, 10)
      : []
    const oldCover = existing && coverOf(existing)
    if (existing) db.prepare('UPDATE books SET data = ?, visibility = ? WHERE id = ?').run(JSON.stringify(data), vis, id)
    else
      db.prepare('INSERT INTO books (id, data, created_at, owner_id, visibility) VALUES (?, ?, ?, ?, ?)').run(
        id,
        JSON.stringify(data),
        Date.now(),
        me(c).id,
        vis,
      )
    if (oldCover && oldCover !== data.coverAssetId) await removeUnused([oldCover], me(c).id)
    return c.json({ ok: true })
  })
  api.delete('/books/:id', async (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json({ error: 'Not found' }, 404)
    const used = [
      coverOf(r),
      ...(db.prepare('SELECT data FROM chapters WHERE book_id = ?').all(r.id) as { data: string }[]).flatMap((x) => assetIdsIn(x.data)),
      ...(db.prepare('SELECT s.data FROM snapshots s JOIN chapters c ON c.id = s.chapter_id WHERE c.book_id = ?').all(r.id) as { data: string }[]).flatMap((x) =>
        assetIdsIn(x.data),
      ),
      ...(db.prepare('SELECT data FROM scraps WHERE book_id = ?').all(r.id) as { data: string }[]).flatMap((x) => assetIdsIn(x.data)),
      ...(db.prepare('SELECT v.data FROM branches v JOIN chapters c ON c.id = v.chapter_id WHERE c.book_id = ?').all(r.id) as { data: string }[]).flatMap((x) =>
        assetIdsIn(x.data),
      ),
      ...(db.prepare('SELECT data FROM cards WHERE book_id = ?').all(r.id) as { data: string }[]).flatMap((x) => assetIdsIn(x.data)),
    ]
    db.prepare('DELETE FROM books WHERE id = ?').run(r.id) // bab, snapshot, potongan & kartu ikut terhapus (cascade)
    await removeUnused(used, r.owner_id)
    return c.json({ ok: true })
  })
  api.post('/books/:id/share', (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json({ error: 'Not found' }, 404)
    if (lockHash(r.id)) return c.json({ error: 'Locked books cannot be shared' }, 400)
    const token = randomBytes(16).toString('base64url')
    db.prepare('UPDATE books SET share_token = ? WHERE id = ?').run(token, r.id)
    return c.json({ shareToken: token })
  })
  api.delete('/books/:id/share', (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json({ error: 'Not found' }, 404)
    db.prepare('UPDATE books SET share_token = NULL WHERE id = ?').run(r.id)
    return c.json({ shareToken: null })
  })

  // bab milik sendiri
  api.get('/books/:id/chapters', (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json([], 404)
    const rows = db
      .prepare('SELECT c.data, (SELECT count(*) FROM branches v WHERE v.chapter_id = c.id) n FROM chapters c WHERE c.book_id = ?')
      .all(r.id) as { data: string; n: number }[]
    return c.json(rows.map((x) => ({ ...JSON.parse(x.data), versions: x.n })))
  })
  // pencarian, hanya di buku sendiri: judul buku, tag, judul bab, isi teks & caption gambar
  api.get('/search', (c) => {
    const q = (c.req.query('q') ?? '').trim().toLowerCase()
    if (q.length < 2 || q.length > 100) return c.json([])
    const rows = db.prepare('SELECT id, owner_id, data, visibility, hidden, share_token FROM books WHERE owner_id = ?').all(me(c).id) as BookRow[]
    const books: object[] = []
    const chapters: { date: number }[] = []
    for (const r of rows) {
      const b = JSON.parse(r.data)
      const tags: string[] = Array.isArray(b.tags) ? b.tags : []
      if (String(b.title ?? '').toLowerCase().includes(q) || tags.some((t) => t.includes(q)))
        books.push({ type: 'book', bookId: r.id, bookTitle: b.title, kind: b.kind, color: b.color, tags })
      if (!isOpen(c, r.id, false)) continue // isi buku terkunci tidak ikut dicari
      for (const x of db.prepare('SELECT data FROM chapters WHERE book_id = ?').all(r.id) as { data: string }[]) {
        const ch = JSON.parse(x.data)
        const text = ((ch.blocks ?? []) as { text?: string; caption?: string }[])
          .map((bl) => bl.text || bl.caption || '')
          .filter(Boolean)
          .join(' · ')
        const at = text.toLowerCase().indexOf(q)
        if (at < 0 && !String(ch.title ?? '').toLowerCase().includes(q)) continue
        const from = Math.max(0, at - 60)
        const snippet = at < 0 ? text.slice(0, 140) : (from > 0 ? '…' : '') + text.slice(from, at + q.length + 90) + (at + q.length + 90 < text.length ? '…' : '')
        chapters.push({ type: 'chapter', bookId: r.id, bookTitle: b.title, kind: b.kind, color: b.color, chapterId: ch.id, title: ch.title, date: ch.date ?? 0, snippet } as never)
      }
    }
    chapters.sort((a, b) => b.date - a.date)
    return c.json([...books, ...chapters].slice(0, 60))
  })

  const chapterOwned = (id: string, userId: number) =>
    db.prepare('SELECT c.data, c.book_id FROM chapters c JOIN books b ON b.id = c.book_id WHERE c.id = ? AND b.owner_id = ?').get(id, userId) as
      | { data: string; book_id: string }
      | undefined
  api.get('/chapters/:id', (c) => {
    const row = chapterOwned(c.req.param('id'), me(c).id)
    return row ? c.json(JSON.parse(row.data)) : c.json(null, 404)
  })
  api.put('/chapters/:id', async (c) => {
    const id = c.req.param('id')
    const ch = await c.req.json()
    const u = me(c)
    if (!isId(id) || ch.id !== id || !isId(ch.bookId)) return c.json({ error: 'Bad id' }, 400)
    const book = bookRow(ch.bookId)
    if (!book || book.owner_id !== u.id) return c.json({ error: 'Not found' }, 404)
    if (!isOpen(c, book.id)) return lockedRes(c, book.id)
    // id bab yang sudah ada harus milik sendiri juga (tidak boleh "mengambil alih" bab orang lain)
    const exists = db.prepare('SELECT book_id FROM chapters WHERE id = ?').get(id) as { book_id: string } | undefined
    if (exists && bookRow(exists.book_id)?.owner_id !== u.id) return c.json({ error: 'Not found' }, 404)
    ch.published = ch.published === true
    delete ch.versions // hitungan dari daftar bab, bukan bagian isi
    if (ch.versionName !== undefined) ch.versionName = str(ch.versionName, 60)
    const before = db.prepare('SELECT data FROM chapters WHERE id = ?').get(id) as { data: string } | undefined
    const added = proseWords(ch.blocks) - (before ? proseWords(JSON.parse(before.data).blocks) : 0)
    if (added > 0)
      db.prepare('INSERT INTO progress (user_id, day, book_id, words) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, day, book_id) DO UPDATE SET words = words + excluded.words').run(
        u.id,
        localDay(c),
        book.id,
        added,
      )
    db.prepare('INSERT INTO chapters (id, book_id, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, book_id = excluded.book_id').run(
      id,
      ch.bookId,
      JSON.stringify(ch),
    )
    return c.json({ ok: true })
  })
  api.delete('/chapters/:id', async (c) => {
    const u = me(c)
    const row = chapterOwned(c.req.param('id'), u.id)
    if (!row) return c.json({ error: 'Not found' }, 404)
    const used = [
      ...assetIdsIn(row.data),
      ...(db.prepare('SELECT data FROM snapshots WHERE chapter_id = ?').all(c.req.param('id')) as { data: string }[]).flatMap((x) => assetIdsIn(x.data)),
      ...(db.prepare('SELECT data FROM branches WHERE chapter_id = ?').all(c.req.param('id')) as { data: string }[]).flatMap((x) => assetIdsIn(x.data)),
    ]
    db.prepare('DELETE FROM chapters WHERE id = ?').run(c.req.param('id'))
    await removeUnused(used, u.id)
    return c.json({ ok: true })
  })

  // ── export EPUB (hanya pemilik buku). ?ch=id,id memilih bab; kosong = semua ──
  api.get('/books/:id/export.epub', async (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json({ error: 'Not found' }, 404)
    const b = JSON.parse(r.data)
    const want = new Set((c.req.query('ch') ?? '').split(',').filter(isId))
    const chapters = (db.prepare('SELECT data FROM chapters WHERE book_id = ?').all(r.id) as { data: string }[])
      .map((x) => JSON.parse(x.data))
      .filter((ch) => !want.size || want.has(ch.id))
      .sort((a, z) => (b.kind === 'journal' ? a.date - z.date : a.order - z.order))
    if (!chapters.length) return c.json({ error: 'No chapters to export' }, 400)
    const images = new Map<string, EpubImage>()
    for (const id of [coverOf(r), ...chapters.flatMap((ch) => assetIdsIn(JSON.stringify(ch)))]) {
      if (!id || images.has(id)) continue
      const a = db.prepare('SELECT mime FROM assets WHERE id = ? AND owner_id = ?').get(id, r.owner_id) as { mime: string } | undefined
      if (!a) continue
      const data = await readFile(join(ASSETS, id)).catch(() => null)
      if (data) images.set(id, { data, mime: a.mime })
    }
    const file = buildEpub({ id: r.id, title: b.title, author: author(r.owner_id), kind: b.kind, chapters, images, coverAssetId: coverOf(r) })
    const name = String(b.title || 'book').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'book'
    return c.body(file, 200, {
      'Content-Type': 'application/epub+zip',
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.epub"; filename*=UTF-8''${encodeURIComponent(name)}.epub`,
      'Cache-Control': 'no-store',
    })
  })

  // ── snapshot: salinan isi bab yang bisa dipulihkan ──
  const MAX_SNAPSHOTS = 40
  function takeSnapshot(chapterId: string, data: string, name: string, reason: string) {
    const ch = JSON.parse(data)
    const id = randomUUID()
    db.prepare('INSERT INTO snapshots (id, chapter_id, data, created_at) VALUES (?, ?, ?, ?)').run(
      id,
      chapterId,
      JSON.stringify({ name: String(name ?? '').slice(0, 80), reason, title: ch.title ?? '', blocks: ch.blocks ?? [] }),
      Date.now(),
    )
    return id
  }
  async function trimSnapshots(chapterId: string, ownerId: number) {
    const old = db
      .prepare('SELECT id, data FROM snapshots WHERE chapter_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?')
      .all(chapterId, MAX_SNAPSHOTS) as { id: string; data: string }[]
    for (const o of old) db.prepare('DELETE FROM snapshots WHERE id = ?').run(o.id)
    await removeUnused(old.flatMap((o) => assetIdsIn(o.data)), ownerId)
  }
  const snapshotOwned = (id: string, userId: number) =>
    db
      .prepare('SELECT s.id, s.chapter_id, s.data FROM snapshots s JOIN chapters c ON c.id = s.chapter_id JOIN books b ON b.id = c.book_id WHERE s.id = ? AND b.owner_id = ?')
      .get(id, userId) as { id: string; chapter_id: string; data: string } | undefined
  const snapshotOut = (r: { id: string; data: string; created_at: number }) => ({ id: r.id, createdAt: r.created_at, ...JSON.parse(r.data) })

  api.get('/chapters/:id/snapshots', (c) => {
    if (!chapterOwned(c.req.param('id'), me(c).id)) return c.json([], 404)
    const rows = db.prepare('SELECT id, data, created_at FROM snapshots WHERE chapter_id = ? ORDER BY created_at DESC').all(c.req.param('id'))
    return c.json((rows as { id: string; data: string; created_at: number }[]).map(snapshotOut))
  })
  api.post('/chapters/:id/snapshots', async (c) => {
    const row = chapterOwned(c.req.param('id'), me(c).id)
    if (!row) return c.json({ error: 'Not found' }, 404)
    const { name = '', reason } = await c.req.json<Record<string, string>>().catch(() => ({}) as Record<string, string>)
    const id = takeSnapshot(c.req.param('id'), row.data, name, reason === 'beforeRevise' ? 'beforeRevise' : 'manual')
    await trimSnapshots(c.req.param('id'), me(c).id)
    return c.json({ id })
  })
  // pulihkan: isi sekarang disimpan dulu sebagai snapshot, baru diganti
  api.post('/snapshots/:id/restore', async (c) => {
    const snap = snapshotOwned(c.req.param('id'), me(c).id)
    if (!snap) return c.json({ error: 'Not found' }, 404)
    const row = chapterOwned(snap.chapter_id, me(c).id)!
    takeSnapshot(snap.chapter_id, row.data, '', 'beforeRestore')
    const s2 = JSON.parse(snap.data)
    const ch = { ...JSON.parse(row.data), title: s2.title, blocks: s2.blocks, updatedAt: Date.now() }
    db.prepare('UPDATE chapters SET data = ? WHERE id = ?').run(JSON.stringify(ch), snap.chapter_id)
    await trimSnapshots(snap.chapter_id, me(c).id)
    return c.json(ch)
  })
  api.delete('/snapshots/:id', async (c) => {
    const snap = snapshotOwned(c.req.param('id'), me(c).id)
    if (!snap) return c.json({ error: 'Not found' }, 404)
    db.prepare('DELETE FROM snapshots WHERE id = ?').run(snap.id)
    await removeUnused(assetIdsIn(snap.data), me(c).id)
    return c.json({ ok: true })
  })

  // ── versi (branch cerita): bab punya satu versi aktif (isi bab) + versi lain yang disimpan di samping ──
  // Tukar versi = isi aktif pindah ke baris branch, isi branch jadi isi bab. Tidak ada yang hilang, tidak dihitung sebagai kata baru.
  const MAX_BRANCHES = 20
  const branchOwned = (id: string, userId: number) =>
    db
      .prepare('SELECT v.id, v.chapter_id, v.data, v.created_at FROM branches v JOIN chapters c ON c.id = v.chapter_id JOIN books b ON b.id = c.book_id WHERE v.id = ? AND b.owner_id = ?')
      .get(id, userId) as { id: string; chapter_id: string; data: string; created_at: number } | undefined
  const branchOut = (r: { id: string; data: string; created_at: number }) => ({ id: r.id, createdAt: r.created_at, ...JSON.parse(r.data) })
  const versionOf = (ch: { versionName?: string; title?: string; blocks?: unknown }, name: string) =>
    JSON.stringify({ name, title: ch.title ?? '', blocks: ch.blocks ?? [], updatedAt: Date.now() })
  const MAIN = 'Main version'

  api.get('/chapters/:id/branches', (c) => {
    if (!chapterOwned(c.req.param('id'), me(c).id)) return c.json([], 404)
    const rows = db.prepare('SELECT id, data, created_at FROM branches WHERE chapter_id = ? ORDER BY created_at').all(c.req.param('id'))
    return c.json((rows as { id: string; data: string; created_at: number }[]).map(branchOut))
  })
  // versi baru: salinan isi sekarang (atau halaman kosong)
  api.post('/chapters/:id/branches', async (c) => {
    const row = chapterOwned(c.req.param('id'), me(c).id)
    if (!row) return c.json({ error: 'Not found' }, 404)
    const n = (db.prepare('SELECT count(*) n FROM branches WHERE chapter_id = ?').get(c.req.param('id')) as { n: number }).n
    if (n >= MAX_BRANCHES) return c.json({ error: `A chapter can have up to ${MAX_BRANCHES + 1} versions` }, 400)
    const body = await c.req.json<{ name?: unknown; blank?: unknown }>().catch(() => ({}) as { name?: unknown; blank?: unknown })
    const name = str(body.name, 60).trim() || `Version ${n + 2}`
    const ch = JSON.parse(row.data)
    const id = randomUUID()
    const data = body.blank === true ? versionOf({ title: ch.title, blocks: [{ id: randomUUID(), type: 'text', text: '' }] }, name) : versionOf(ch, name)
    db.prepare('INSERT INTO branches (id, chapter_id, data, created_at) VALUES (?, ?, ?, ?)').run(id, c.req.param('id'), data, Date.now())
    return c.json(branchOut({ id, data, created_at: Date.now() }))
  })
  api.put('/branches/:id', async (c) => {
    const v = branchOwned(c.req.param('id'), me(c).id)
    if (!v) return c.json({ error: 'Not found' }, 404)
    const body = await c.req.json<{ name?: unknown }>().catch(() => ({}) as { name?: unknown })
    const name = str(body.name, 60).trim()
    if (!name) return c.json({ error: 'Give the version a name' }, 400)
    db.prepare('UPDATE branches SET data = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(v.data), name }), v.id)
    return c.json({ ok: true })
  })
  api.post('/branches/:id/switch', (c) => {
    const v = branchOwned(c.req.param('id'), me(c).id)
    if (!v) return c.json({ error: 'Not found' }, 404)
    const row = chapterOwned(v.chapter_id, me(c).id)!
    const ch = JSON.parse(row.data)
    const b = JSON.parse(v.data)
    const next = { ...ch, title: b.title, blocks: b.blocks, versionName: b.name, updatedAt: Date.now() }
    db.exec('BEGIN')
    try {
      db.prepare('UPDATE branches SET data = ? WHERE id = ?').run(versionOf(ch, ch.versionName || MAIN), v.id)
      db.prepare('UPDATE chapters SET data = ? WHERE id = ?').run(JSON.stringify(next), v.chapter_id)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return c.json(next)
  })
  api.delete('/branches/:id', async (c) => {
    const v = branchOwned(c.req.param('id'), me(c).id)
    if (!v) return c.json({ error: 'Not found' }, 404)
    db.prepare('DELETE FROM branches WHERE id = ?').run(v.id)
    await removeUnused(assetIdsIn(v.data), me(c).id)
    return c.json({ ok: true })
  })

  // ── potongan: blok yang dihapus dari editor, per buku ──
  const MAX_SCRAPS = 300
  api.get('/books/:id/scraps', (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json([], 404)
    const rows = db.prepare('SELECT id, data, created_at FROM scraps WHERE book_id = ? ORDER BY created_at DESC').all(r.id) as {
      id: string
      data: string
      created_at: number
    }[]
    return c.json(rows.map((x) => ({ id: x.id, createdAt: x.created_at, ...JSON.parse(x.data) })))
  })
  api.post('/books/:id/scraps', async (c) => {
    const r = bookRow(c.req.param('id'))
    const u = me(c)
    if (!r || r.owner_id !== u.id) return c.json({ error: 'Not found' }, 404)
    const body = await c.req.json<{ blocks?: unknown; source?: unknown }>().catch(() => ({}) as { blocks?: unknown; source?: unknown })
    // hanya blok teks/gambar yang wajar; gambar harus milik sendiri
    const blocks = (Array.isArray(body.blocks) ? body.blocks : []).slice(0, 50).filter((b: { type?: string; text?: unknown; assetId?: unknown }) =>
      ['text', 'heading', 'quote'].includes(b?.type ?? '')
        ? typeof b.text === 'string' && b.text.trim() && b.text.length <= 50000
        : b?.type === 'image' && typeof b.assetId === 'string' && !!db.prepare('SELECT 1 FROM assets WHERE id = ? AND owner_id = ?').get(b.assetId, u.id),
    )
    if (!blocks.length) return c.json({ ok: true })
    db.prepare('INSERT INTO scraps (id, book_id, data, created_at) VALUES (?, ?, ?, ?)').run(
      randomUUID(),
      r.id,
      JSON.stringify({ blocks, source: String(body.source ?? '').slice(0, 200) }),
      Date.now(),
    )
    const old = db.prepare('SELECT id, data FROM scraps WHERE book_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?').all(r.id, MAX_SCRAPS) as {
      id: string
      data: string
    }[]
    for (const o of old) db.prepare('DELETE FROM scraps WHERE id = ?').run(o.id)
    await removeUnused(old.flatMap((o) => assetIdsIn(o.data)), u.id)
    return c.json({ ok: true })
  })
  api.delete('/scraps/:id', async (c) => {
    const row = db.prepare('SELECT s.id, s.data FROM scraps s JOIN books b ON b.id = s.book_id WHERE s.id = ? AND b.owner_id = ?').get(c.req.param('id'), me(c).id) as
      | { id: string; data: string }
      | undefined
    if (!row) return c.json({ error: 'Not found' }, 404)
    db.prepare('DELETE FROM scraps WHERE id = ?').run(row.id)
    await removeUnused(assetIdsIn(row.data), me(c).id)
    return c.json({ ok: true })
  })

  // ── kartu karakter & dunia (pribadi, per buku) ──
  const CARD_TYPES = new Set(['character', 'place', 'thing'])
  const MAX_CARDS = 500
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  api.get('/books/:id/cards', (c) => {
    const r = bookRow(c.req.param('id'))
    if (!r || r.owner_id !== me(c).id) return c.json([], 404)
    const rows = db.prepare('SELECT id, data, created_at FROM cards WHERE book_id = ?').all(r.id) as { id: string; data: string; created_at: number }[]
    return c.json(
      rows.map((x) => ({ ...JSON.parse(x.data), id: x.id, bookId: r.id, createdAt: x.created_at })).sort((a, b) => a.name.localeCompare(b.name)),
    )
  })
  api.put('/cards/:id', async (c) => {
    const id = c.req.param('id')
    const u = me(c)
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    const r = bookRow(String(body.bookId ?? ''))
    if (!isId(id) || !r || r.owner_id !== u.id) return c.json({ error: 'Not found' }, 404)
    if (!isOpen(c, r.id)) return lockedRes(c, r.id)
    const old = db.prepare('SELECT book_id, data FROM cards WHERE id = ?').get(id) as { book_id: string; data: string } | undefined
    if (old && old.book_id !== r.id) return c.json({ error: 'Not found' }, 404)
    const name = str(body.name, 80)
    if (!name) return c.json({ error: 'Give the card a name' }, 400)
    const assetId =
      typeof body.assetId === 'string' && db.prepare('SELECT 1 FROM assets WHERE id = ? AND owner_id = ?').get(body.assetId, u.id) ? body.assetId : null
    const aliases = [...new Set((Array.isArray(body.aliases) ? body.aliases : []).map((a) => str(a, 40)).filter(Boolean))].slice(0, 10)
    const data = JSON.stringify({
      type: CARD_TYPES.has(String(body.type)) ? body.type : 'character',
      name,
      aliases,
      summary: str(body.summary, 300),
      notes: str(body.notes, 20000),
      assetId,
    })
    if (old) db.prepare('UPDATE cards SET data = ? WHERE id = ?').run(data, id)
    else {
      if ((db.prepare('SELECT COUNT(*) n FROM cards WHERE book_id = ?').get(r.id) as { n: number }).n >= MAX_CARDS)
        return c.json({ error: 'This book has too many cards' }, 400)
      db.prepare('INSERT INTO cards (id, book_id, data, created_at) VALUES (?, ?, ?, ?)').run(id, r.id, data, Date.now())
    }
    if (old) await removeUnused(assetIdsIn(old.data), u.id) // gambar lama yang diganti
    return c.json({ ok: true })
  })
  api.delete('/cards/:id', async (c) => {
    const row = db.prepare('SELECT k.id, k.data FROM cards k JOIN books b ON b.id = k.book_id WHERE k.id = ? AND b.owner_id = ?').get(c.req.param('id'), me(c).id) as
      | { id: string; data: string }
      | undefined
    if (!row) return c.json({ error: 'Not found' }, 404)
    db.prepare('DELETE FROM cards WHERE id = ?').run(row.id)
    await removeUnused(assetIdsIn(row.data), me(c).id)
    return c.json({ ok: true })
  })

  // ── template entri/bab milik akun (hanya teks: judul, paragraf, kutipan, pemisah) ──
  const MAX_TEMPLATES = 50
  api.get('/templates', (c) =>
    c.json(
      (db.prepare('SELECT id, data, created_at FROM templates WHERE user_id = ? ORDER BY created_at').all(me(c).id) as { id: string; data: string; created_at: number }[]).map(
        (x) => ({ ...JSON.parse(x.data), id: x.id, createdAt: x.created_at }),
      ),
    ),
  )
  api.post('/templates', async (c) => {
    const u = me(c)
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    const name = str(body.name, 60)
    if (!name) return c.json({ error: 'Give the template a name' }, 400)
    const blocks = (Array.isArray(body.blocks) ? body.blocks : [])
      .slice(0, 60)
      .filter((b: { type?: unknown }) => ['text', 'heading', 'quote', 'divider'].includes(String(b?.type)))
      .map((b: { type: string; text?: unknown }) => (b.type === 'divider' ? { id: randomUUID(), type: 'divider' } : { id: randomUUID(), type: b.type, text: str(b.text, 5000) }))
    if (!blocks.length) return c.json({ error: 'The template is empty' }, 400)
    if ((db.prepare('SELECT COUNT(*) n FROM templates WHERE user_id = ?').get(u.id) as { n: number }).n >= MAX_TEMPLATES)
      return c.json({ error: 'You have too many templates — delete one first' }, 400)
    const id = randomUUID()
    const data = { name, kind: body.kind === 'novel' ? 'novel' : 'journal', title: str(body.title, 120), blocks }
    db.prepare('INSERT INTO templates (id, user_id, data, created_at) VALUES (?, ?, ?, ?)').run(id, u.id, JSON.stringify(data), Date.now())
    return c.json({ id })
  })
  api.delete('/templates/:id', (c) => {
    db.prepare('DELETE FROM templates WHERE id = ? AND user_id = ?').run(c.req.param('id'), me(c).id)
    return c.json({ ok: true })
  })

  // ── log progres: kata yang ditulis per hari (hari menurut zona waktu browser) ──
  api.get('/progress', (c) => {
    const u = me(c)
    const since = localDay(c, Date.now() - 400 * 864e5)
    const days = db.prepare('SELECT day, SUM(words) words FROM progress WHERE user_id = ? AND day >= ? GROUP BY day ORDER BY day').all(u.id, since)
    const from30 = localDay(c, Date.now() - 29 * 864e5)
    const books = (
      db.prepare('SELECT book_id, SUM(words) words FROM progress WHERE user_id = ? AND day >= ? GROUP BY book_id ORDER BY words DESC').all(u.id, from30) as {
        book_id: string
        words: number
      }[]
    ).map((x) => {
      const r = bookRow(x.book_id)
      const d = r && r.owner_id === u.id ? JSON.parse(r.data) : null
      return { bookId: d ? x.book_id : null, title: d?.title ?? 'Deleted book', color: d?.color ?? '#d9cfc0', words: x.words }
    })
    const goal = (db.prepare('SELECT daily_goal FROM users WHERE id = ?').get(u.id) as { daily_goal: number }).daily_goal
    const total = (db.prepare('SELECT COALESCE(SUM(words), 0) n FROM progress WHERE user_id = ?').get(u.id) as { n: number }).n
    return c.json({ today: localDay(c), goal, total, days, books })
  })
  api.put('/progress/goal', async (c) => {
    const { goal } = await c.req.json<{ goal?: unknown }>().catch(() => ({}) as { goal?: unknown })
    const n = Math.round(Number(goal))
    if (!Number.isFinite(n) || n < 0 || n > 20000) return c.json({ error: 'Pick a goal between 0 and 20,000 words' }, 400)
    db.prepare('UPDATE users SET daily_goal = ? WHERE id = ?').run(n, me(c).id)
    return c.json({ ok: true })
  })

  // ── kamus sinonim (offline) ──
  api.get('/thesaurus', (c) => {
    const q = (c.req.query('q') ?? '').trim()
    if (!q || q.length > 40) return c.json({ query: q, id: null, en: null })
    return c.json(lookup(q))
  })

  // ── inbox ide: catatan cepat, nanti dipindah ke buku ──
  const MAX_IDEAS = 1000
  const ideaJson = (x: { id: string; text: string; book_id: string | null; created_at: number }) => ({ id: x.id, text: x.text, bookId: x.book_id, createdAt: x.created_at })
  // buku tujuan harus milik sendiri; selain itu dikosongkan
  const ideaBook = (id: unknown, userId: number) => {
    const r = typeof id === 'string' ? bookRow(id) : undefined
    return r && r.owner_id === userId ? r.id : null
  }
  api.get('/ideas', (c) =>
    c.json((db.prepare('SELECT id, text, book_id, created_at FROM ideas WHERE user_id = ? ORDER BY created_at DESC').all(me(c).id) as Parameters<typeof ideaJson>[0][]).map(ideaJson)),
  )
  api.post('/ideas', async (c) => {
    const u = me(c)
    const body = await c.req.json<{ text?: unknown; bookId?: unknown }>().catch(() => ({}) as { text?: unknown; bookId?: unknown })
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text || text.length > 5000) return c.json({ error: 'Write something (max 5000 characters)' }, 400)
    if ((db.prepare('SELECT COUNT(*) n FROM ideas WHERE user_id = ?').get(u.id) as { n: number }).n >= MAX_IDEAS)
      return c.json({ error: 'Your inbox is full — sort some ideas first' }, 400)
    const id = randomUUID()
    db.prepare('INSERT INTO ideas (id, user_id, text, book_id, created_at) VALUES (?, ?, ?, ?, ?)').run(id, u.id, text, ideaBook(body.bookId, u.id), Date.now())
    return c.json({ id })
  })
  api.put('/ideas/:id', async (c) => {
    const u = me(c)
    const body = await c.req.json<{ text?: unknown; bookId?: unknown }>().catch(() => ({}) as { text?: unknown; bookId?: unknown })
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text || text.length > 5000) return c.json({ error: 'Write something (max 5000 characters)' }, 400)
    const r = db.prepare('UPDATE ideas SET text = ?, book_id = ? WHERE id = ? AND user_id = ?').run(text, ideaBook(body.bookId, u.id), c.req.param('id'), u.id)
    return r.changes ? c.json({ ok: true }) : c.json({ error: 'Not found' }, 404)
  })
  api.delete('/ideas/:id', (c) => {
    db.prepare('DELETE FROM ideas WHERE id = ? AND user_id = ?').run(c.req.param('id'), me(c).id)
    return c.json({ ok: true })
  })

  // gambar
  api.put('/assets/:id', async (c) => {
    const id = c.req.param('id')
    const u = me(c)
    const mime = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!isId(id) || !IMAGE_TYPES.has(mime)) return c.json({ error: 'Only JPG, PNG, WebP, GIF, HEIC or AVIF images' }, 415)
    if (db.prepare('SELECT 1 FROM assets WHERE id = ?').get(id)) return c.json({ error: 'Exists' }, 409)
    const buf = Buffer.from(await c.req.arrayBuffer())
    if (buf.length > 20 * 1024 * 1024) return c.json({ error: 'Image is larger than 20 MB' }, 413)
    const used = (db.prepare('SELECT COALESCE(SUM(size), 0) n FROM assets WHERE owner_id = ?').get(u.id) as { n: number }).n
    if (used + buf.length > opts.quotaBytes) return c.json({ error: 'Your storage is full' }, 413)
    await writeFile(join(ASSETS, id), buf)
    db.prepare('INSERT INTO assets (id, mime, size, created_at, owner_id) VALUES (?, ?, ?, ?, ?)').run(id, mime, buf.length, Date.now(), u.id)
    return c.json({ ok: true })
  })
  api.get('/assets/:id', async (c) => {
    const id = c.req.param('id')
    const u = me(c)
    if (!isId(id)) return c.notFound()
    const a = db.prepare('SELECT owner_id FROM assets WHERE id = ?').get(id) as { owner_id: number } | undefined
    if (!a) return c.notFound()
    if (a.owner_id === u.id) return sendAsset(c, id)
    // gambar orang lain: hanya lewat bukunya yang publik, ?book=<id>
    const r = bookRow(c.req.query('book') ?? '')
    if (r && isVisiblePublic(r) && shownInBook(r, id)) return sendAsset(c, id)
    return c.notFound()
  })
  api.delete('/assets/:id', async (c) => {
    const id = c.req.param('id')
    await removeUnused([id], me(c).id) // tidak dihapus kalau masih dipakai (bab, snapshot, potongan, cover)
    return c.json({ ok: true })
  })

  // ── perpustakaan bersama ──
  const PUBLIC_BOOKS = `SELECT b.id, b.owner_id, b.data, b.visibility, b.hidden, b.share_token FROM books b JOIN users u ON u.id = b.owner_id
    WHERE b.visibility = 'public' AND b.hidden = 0 AND u.disabled = 0
      AND EXISTS (SELECT 1 FROM chapters c WHERE c.book_id = b.id AND json_extract(c.data, '$.published') = 1)`
  api.get('/library', (c) => {
    const rows = db.prepare(`${PUBLIC_BOOKS} ORDER BY b.created_at DESC`).all() as BookRow[]
    return c.json(rows.map((r) => publicBook(r, me(c).id)))
  })
  api.get('/u/:username', (c) => {
    const u = db.prepare('SELECT id, username FROM users WHERE username = ? AND disabled = 0').get(c.req.param('username')) as
      | { id: number; username: string }
      | undefined
    if (!u) return c.json(null, 404)
    const rows = db.prepare(`${PUBLIC_BOOKS} AND b.owner_id = ? ORDER BY b.created_at DESC`).all(u.id) as BookRow[]
    return c.json({ username: u.username, books: rows.map((r) => publicBook(r, me(c).id)) })
  })
  api.get('/read/:bookId', (c) => {
    const r = bookRow(c.req.param('bookId'))
    if (!r || !isVisiblePublic(r)) return c.json(null, 404)
    const chapters = publishedChapters(r.id)
    if (!chapters.length) return c.json(null, 404)
    return c.json({ book: publicBook(r, me(c).id), chapters })
  })
  api.post('/books/:id/like', (c) => {
    const r = bookRow(c.req.param('id'))
    const u = me(c)
    if (!r || !isVisiblePublic(r) || r.owner_id === u.id) return c.json({ error: 'Not found' }, 404)
    db.prepare('INSERT OR IGNORE INTO likes (book_id, user_id, created_at) VALUES (?, ?, ?)').run(r.id, u.id, Date.now())
    return c.json(likeInfo(r.id, u.id))
  })
  api.delete('/books/:id/like', (c) => {
    const id = c.req.param('id')
    db.prepare('DELETE FROM likes WHERE book_id = ? AND user_id = ?').run(id, me(c).id)
    return c.json(likeInfo(id, me(c).id))
  })

  // ── admin ──
  const adminOnly = new Hono<{ Variables: { user: User } }>()
  adminOnly.use('*', async (c, next) => (c.get('user').is_admin ? next() : c.json({ error: 'Admins only' }, 403)))
  adminOnly.get('/invites', (c) =>
    c.json(
      db
        .prepare(
          `SELECT i.code, i.created_at createdAt, i.used_at usedAt, u.username usedBy FROM invites i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.created_at DESC`,
        )
        .all(),
    ),
  )
  adminOnly.post('/invites', (c) => {
    const code = randomBytes(9).toString('base64url')
    db.prepare('INSERT INTO invites (code, created_by, created_at) VALUES (?, ?, ?)').run(code, c.get('user').id, Date.now())
    return c.json({ code })
  })
  adminOnly.delete('/invites/:code', (c) => {
    db.prepare('DELETE FROM invites WHERE code = ? AND used_by IS NULL').run(c.req.param('code'))
    return c.json({ ok: true })
  })
  adminOnly.get('/users', (c) =>
    c.json(
      db
        .prepare(
          `SELECT u.id, u.username, u.is_admin isAdmin, u.disabled, u.created_at createdAt,
             (SELECT COUNT(*) FROM books b WHERE b.owner_id = u.id) books,
             (SELECT COALESCE(SUM(size), 0) FROM assets a WHERE a.owner_id = u.id) storage
           FROM users u ORDER BY u.id`,
        )
        .all(),
    ),
  )
  adminOnly.post('/users/:id/disabled', async (c) => {
    const { disabled } = await c.req.json<{ disabled: boolean }>()
    const id = Number(c.req.param('id'))
    if (id === c.get('user').id) return c.json({ error: "You can't disable yourself" }, 400)
    db.prepare('UPDATE users SET disabled = ?, epoch = epoch + 1 WHERE id = ? AND is_admin = 0').run(disabled ? 1 : 0, id)
    return c.json({ ok: true })
  })
  adminOnly.post('/books/:id/hidden', async (c) => {
    const { hidden } = await c.req.json<{ hidden: boolean }>()
    db.prepare('UPDATE books SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, c.req.param('id'))
    return c.json({ ok: true })
  })
  api.route('/admin', adminOnly)

  app.route('/api', api)
  // alamat API yang tidak ada: 404 JSON, bukan halaman web
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
  return { app, db }
}
