// Tes keamanan: tiap akun hanya bisa melihat/mengubah miliknya sendiri, kecuali yang memang dipublish.
// Jalankan: pnpm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createApp } from './app.ts'

const dir = mkdtempSync(join(tmpdir(), 'shiori-test-'))
const { app } = createApp({
  dataDir: dir,
  secret: 'x'.repeat(40),
  secureCookie: false,
  adminUsername: 'admin',
  adminPassword: 'admin-pass-123',
  quotaBytes: 1000,
  loginDelay: false,
})
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

// klien kecil yang menyimpan cookie, seperti satu browser
function client() {
  let cookie = ''
  return async (method: string, path: string, body?: unknown, type = 'application/json') => {
    const res = await app.request(`/api/${path}`, {
      method,
      headers: { cookie, ...(body !== undefined ? { 'content-type': type } : {}) },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : (body as any),
    })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const buf = Buffer.from(await res.arrayBuffer())
    let json: any = null
    try {
      json = JSON.parse(buf.toString('utf8'))
    } catch {}
    return { status: res.status, json, buf, headers: res.headers }
  }
}

const book = (title: string, visibility = 'private') => ({ id: randomUUID(), title, kind: 'novel', color: '#fff', finished: false, createdAt: 1, updatedAt: 1, visibility })
const chapter = (bookId: string, published: boolean, extra: object = {}) => ({
  id: randomUUID(),
  bookId,
  title: 'Ch',
  date: 1,
  order: 0,
  status: 'draft',
  blocks: [],
  updatedAt: 1,
  published,
  ...extra,
})

const admin = client()
const alice = client()
const bob = client()
const stranger = client()

test('login & invites', async () => {
  assert.equal((await stranger('GET', 'books')).status, 401)
  assert.equal((await admin('POST', 'login', { username: 'admin', password: 'wrong' })).status, 401)
  assert.equal((await admin('POST', 'login', { username: 'admin', password: 'admin-pass-123' })).status, 200)
  assert.equal((await admin('GET', 'me')).json.isAdmin, true)

  assert.equal((await alice('POST', 'signup', { invite: 'nope', username: 'alice', password: 'alice-pass-1' })).status, 400)
  const inv1 = (await admin('POST', 'admin/invites')).json.code
  const inv2 = (await admin('POST', 'admin/invites')).json.code
  assert.equal((await alice('POST', 'signup', { invite: inv1, username: 'alice', password: 'alice-pass-1' })).status, 200)
  // undangan sekali pakai
  assert.equal((await bob('POST', 'signup', { invite: inv1, username: 'bob', password: 'bob-pass-12' })).status, 400)
  assert.equal((await bob('POST', 'signup', { invite: inv2, username: 'alice', password: 'bob-pass-12' })).status, 409)
  assert.equal((await bob('POST', 'signup', { invite: inv2, username: 'bob', password: 'bob-pass-12' })).status, 200)
  // bukan admin tidak bisa membuat undangan
  assert.equal((await alice('POST', 'admin/invites')).status, 403)
})

test('private books stay private', async () => {
  const b = book('Alice diary')
  assert.equal((await alice('PUT', `books/${b.id}`, b)).status, 200)
  const ch = chapter(b.id, true)
  assert.equal((await alice('PUT', `chapters/${ch.id}`, ch)).status, 200)

  assert.equal((await bob('GET', 'books')).json.length, 0)
  assert.equal((await bob('GET', `books/${b.id}`)).status, 404)
  assert.equal((await bob('GET', `books/${b.id}/chapters`)).status, 404)
  assert.equal((await bob('GET', `chapters/${ch.id}`)).status, 404)
  assert.equal((await bob('GET', `read/${b.id}`)).status, 404) // privat walau babnya dipublish
  // tidak bisa menimpa, menghapus, atau mengambil alih
  assert.equal((await bob('PUT', `books/${b.id}`, { ...b, title: 'hacked' })).status, 404)
  assert.equal((await bob('DELETE', `books/${b.id}`)).status, 404)
  assert.equal((await bob('PUT', `chapters/${ch.id}`, { ...ch, title: 'hacked' })).status, 404)
  const bobBook = book('Bob book')
  await bob('PUT', `books/${bobBook.id}`, bobBook)
  assert.equal((await bob('PUT', `chapters/${ch.id}`, { ...ch, bookId: bobBook.id })).status, 404) // pindahkan bab alice ke buku bob
  assert.equal((await bob('DELETE', `chapters/${ch.id}`)).status, 404)
  assert.equal((await bob('POST', `books/${b.id}/share`)).status, 404)
  assert.equal((await alice('GET', `chapters/${ch.id}`)).json.title, 'Ch')
  assert.equal((await alice('GET', `books/${b.id}`)).json.title, 'Alice diary')
})

test('public books: only published chapters, only for members', async () => {
  const b = book('Alice novel', 'public')
  await alice('PUT', `books/${b.id}`, b)
  const pub = chapter(b.id, true, { title: 'Published' })
  const draft = chapter(b.id, false, { title: 'Draft' })
  await alice('PUT', `chapters/${pub.id}`, pub)
  await alice('PUT', `chapters/${draft.id}`, draft)

  const lib = (await bob('GET', 'library')).json
  assert.deepEqual(
    lib.map((x: any) => x.title),
    ['Alice novel'],
  )
  assert.equal(lib[0].author, 'alice')
  assert.equal(lib[0].shareToken, undefined)
  const read = (await bob('GET', `read/${b.id}`)).json
  assert.deepEqual(
    read.chapters.map((c: any) => c.title),
    ['Published'],
  )
  assert.equal((await stranger('GET', 'library')).status, 401)
  assert.equal((await stranger('GET', `read/${b.id}`)).status, 401)
  assert.deepEqual(
    (await bob('GET', 'u/alice')).json.books.map((x: any) => x.title),
    ['Alice novel'],
  )

  // like: sekali per orang, tidak bisa like buku sendiri
  assert.equal((await bob('POST', `books/${b.id}/like`)).json.likes, 1)
  assert.equal((await bob('POST', `books/${b.id}/like`)).json.likes, 1)
  assert.equal((await alice('POST', `books/${b.id}/like`)).status, 404)
  assert.equal((await bob('DELETE', `books/${b.id}/like`)).json.likes, 0)

  // admin menyembunyikan buku
  await admin('POST', `admin/books/${b.id}/hidden`, { hidden: true })
  assert.equal((await bob('GET', 'library')).json.length, 0)
  assert.equal((await bob('GET', `read/${b.id}`)).status, 404)
  await admin('POST', `admin/books/${b.id}/hidden`, { hidden: false })
  assert.equal((await bob('GET', 'library')).json.length, 1)
})

test('images: private unless used in a published chapter of a public book', async () => {
  const b = book('Pics', 'public')
  await alice('PUT', `books/${b.id}`, b)
  const shown = randomUUID()
  const secret = randomUUID()
  assert.equal((await alice('PUT', `assets/${shown}`, new Uint8Array(10), 'image/png')).status, 200)
  assert.equal((await alice('PUT', `assets/${secret}`, new Uint8Array(10), 'image/png')).status, 200)
  const ch = chapter(b.id, true, { blocks: [{ id: 'x', type: 'image', assetId: shown, caption: '' }] })
  assert.equal((await alice('PUT', `chapters/${ch.id}`, ch)).status, 200)

  assert.equal((await bob('GET', `assets/${secret}`)).status, 404)
  assert.equal((await bob('GET', `assets/${shown}`)).status, 404) // tanpa ?book=
  assert.equal((await bob('GET', `assets/${shown}?book=${b.id}`)).status, 200)
  assert.equal((await bob('GET', `assets/${secret}?book=${b.id}`)).status, 404)
  assert.equal((await alice('GET', `assets/${secret}`)).status, 200)
  // tidak bisa menimpa gambar orang lain, SVG ditolak, kuota berlaku
  assert.equal((await bob('PUT', `assets/${secret}`, new Uint8Array(10), 'image/png')).status, 409)
  assert.equal((await bob('PUT', `assets/${randomUUID()}`, '<svg/>', 'image/svg+xml')).status, 415)
  assert.equal((await bob('PUT', `assets/${randomUUID()}`, new Uint8Array(2000), 'image/png')).status, 413)
})

test('share links show only published chapters', async () => {
  const b = book('Shared')
  await alice('PUT', `books/${b.id}`, b)
  const out = chapter(b.id, true, { title: 'Out' })
  const hid = chapter(b.id, false, { title: 'Hidden' })
  await alice('PUT', `chapters/${out.id}`, out)
  await alice('PUT', `chapters/${hid.id}`, hid)
  const token = (await alice('POST', `books/${b.id}/share`)).json.shareToken
  const s = (await stranger('GET', `share/${token}`)).json
  assert.deepEqual(
    s.chapters.map((c: any) => c.title),
    ['Out'],
  )
  assert.equal((await bob('GET', 'library')).json.some((x: any) => x.title === 'Shared'), false) // link ≠ publik
})

test('cover images: own images only, visible with the book, replaced covers are deleted', async () => {
  const b = book('Covered', 'public')
  const cover = randomUUID()
  assert.equal((await alice('PUT', `assets/${cover}`, new Uint8Array(10), 'image/png')).status, 200)
  await alice('PUT', `books/${b.id}`, { ...b, coverAssetId: cover })
  const ch = chapter(b.id, true)
  await alice('PUT', `chapters/${ch.id}`, ch)
  assert.equal((await alice('GET', `books/${b.id}`)).json.coverAssetId, cover)
  // anggota lain melihat cover lewat buku publiknya
  assert.equal((await bob('GET', 'library')).json.find((x: any) => x.id === b.id).coverAssetId, cover)
  assert.equal((await bob('GET', `assets/${cover}?book=${b.id}`)).status, 200)
  // dan lewat link berbagi
  const token = (await alice('POST', `books/${b.id}/share`)).json.shareToken
  assert.equal((await stranger('GET', `share/${token}`)).json.book.coverAssetId, cover)
  assert.equal((await stranger('GET', `share/${token}/assets/${cover}`)).status, 200)

  // bob tidak bisa memakai gambar alice sebagai cover bukunya untuk membocorkannya
  const bb = book('Thief', 'public')
  await bob('PUT', `books/${bb.id}`, { ...bb, coverAssetId: cover })
  assert.equal((await bob('GET', `books/${bb.id}`)).json.coverAssetId, undefined)

  // cover diganti: yang lama dihapus
  const next = randomUUID()
  await alice('PUT', `assets/${next}`, new Uint8Array(10), 'image/png')
  await alice('PUT', `books/${b.id}`, { ...b, coverAssetId: next })
  assert.equal((await alice('GET', `assets/${cover}`)).status, 404)
  // buku dihapus: cover ikut terhapus
  await alice('DELETE', `books/${b.id}`)
  assert.equal((await alice('GET', `assets/${next}`)).status, 404)
})

test('search finds only your own writing; tags are cleaned', async () => {
  const b = book('Garden diary')
  await alice('PUT', `books/${b.id}`, { ...b, tags: [' Summer ', 'summer', 'Travel', 42, ''] })
  assert.deepEqual((await alice('GET', `books/${b.id}`)).json.tags, ['summer', 'travel'])
  const ch = chapter(b.id, false, { title: 'Tuesday', blocks: [{ id: 'p', type: 'text', text: 'The tomatoes finally turned red after the storm.' }] })
  await alice('PUT', `chapters/${ch.id}`, ch)
  const hits = (await alice('GET', 'search?q=TOMATOES')).json
  const hit = hits.find((h: any) => h.chapterId === ch.id)
  assert.ok(hit.snippet.toLowerCase().includes('tomatoes'))
  assert.ok((await alice('GET', 'search?q=travel')).json.some((h: any) => h.type === 'book' && h.bookId === b.id))
  // orang lain tidak bisa mencari tulisan alice, bahkan kalau dipublish
  assert.equal((await bob('GET', 'search?q=tomatoes')).json.length, 0)
  assert.equal((await stranger('GET', 'search?q=tomatoes')).status, 401)
  assert.equal((await alice('GET', 'search?q=t')).json.length, 0) // terlalu pendek
})

test('snapshots: save, restore (keeps the newest as a snapshot), private to the owner', async () => {
  const b = book('Draft novel')
  await alice('PUT', `books/${b.id}`, b)
  const ch = chapter(b.id, false, { title: 'One', blocks: [{ id: 'a', type: 'text', text: 'first version' }] })
  await alice('PUT', `chapters/${ch.id}`, ch)
  const snap = (await alice('POST', `chapters/${ch.id}/snapshots`, { name: 'before rewrite' })).json.id
  await alice('PUT', `chapters/${ch.id}`, { ...ch, blocks: [{ id: 'a', type: 'text', text: 'second version' }] })

  assert.equal((await bob('GET', `chapters/${ch.id}/snapshots`)).status, 404)
  assert.equal((await bob('POST', `snapshots/${snap}/restore`)).status, 404)
  assert.equal((await bob('DELETE', `snapshots/${snap}`)).status, 404)

  const restored = (await alice('POST', `snapshots/${snap}/restore`)).json
  assert.equal(restored.blocks[0].text, 'first version')
  assert.equal((await alice('GET', `chapters/${ch.id}`)).json.blocks[0].text, 'first version')
  const list = (await alice('GET', `chapters/${ch.id}/snapshots`)).json
  assert.equal(list.length, 2)
  // isi terbaru tidak hilang: ada snapshot otomatis sebelum pemulihan
  assert.ok(list.some((s: any) => s.reason === 'beforeRestore' && s.blocks[0].text === 'second version'))
  assert.ok(list.some((s: any) => s.name === 'before rewrite'))
  // alasan snapshot: hanya nilai yang dikenal
  await alice('POST', `chapters/${ch.id}/snapshots`, { reason: 'beforeRevise' })
  await alice('POST', `chapters/${ch.id}/snapshots`, { reason: 'hacked' })
  const reasons = (await alice('GET', `chapters/${ch.id}/snapshots`)).json.map((s: any) => s.reason)
  assert.ok(reasons.includes('beforeRevise'))
  assert.ok(!reasons.includes('hacked'))
})

test('scraps keep deleted blocks; images stay until nothing uses them', async () => {
  const b = book('Scrapbook')
  await alice('PUT', `books/${b.id}`, b)
  const img = randomUUID()
  await alice('PUT', `assets/${img}`, new Uint8Array(10), 'image/png')
  const ch = chapter(b.id, false, { blocks: [{ id: 'i', type: 'image', assetId: img, caption: '' }] })
  await alice('PUT', `chapters/${ch.id}`, ch)
  await alice('POST', `chapters/${ch.id}/snapshots`, {})
  // blok gambar dihapus dari bab dan masuk potongan
  await alice('PUT', `chapters/${ch.id}`, { ...ch, blocks: [] })
  await alice('POST', `books/${b.id}/scraps`, { blocks: [{ id: 'i', type: 'image', assetId: img, caption: '' }, { id: 'e', type: 'text', text: '  ' }], source: 'Ch' })
  const scraps = (await alice('GET', `books/${b.id}/scraps`)).json
  assert.equal(scraps.length, 1)
  assert.equal(scraps[0].blocks.length, 1) // blok kosong dibuang

  // masih dipakai potongan & snapshot: tidak boleh terhapus
  await alice('DELETE', `assets/${img}`)
  assert.equal((await alice('GET', `assets/${img}`)).status, 200)
  await alice('DELETE', `scraps/${scraps[0].id}`)
  assert.equal((await alice('GET', `assets/${img}`)).status, 200) // snapshot masih memakainya
  // bab dihapus: snapshot ikut hilang, gambar tidak dipakai lagi -> terhapus
  await alice('DELETE', `chapters/${ch.id}`)
  assert.equal((await alice('GET', `assets/${img}`)).status, 404)

  // orang lain tidak bisa melihat / menambah / menghapus potongan alice, atau menyelipkan gambar orang lain
  assert.equal((await bob('GET', `books/${b.id}/scraps`)).status, 404)
  assert.equal((await bob('POST', `books/${b.id}/scraps`, { blocks: [{ id: 'x', type: 'text', text: 'hi' }] })).status, 404)
  const bb = book('Bob scraps')
  await bob('PUT', `books/${bb.id}`, bb)
  const other = randomUUID()
  await alice('PUT', `assets/${other}`, new Uint8Array(10), 'image/png')
  await bob('POST', `books/${bb.id}/scraps`, { blocks: [{ id: 'x', type: 'image', assetId: other, caption: '' }] })
  assert.equal((await bob('GET', `books/${bb.id}/scraps`)).json.length, 0)
})

test('character & world cards: private, validated, images cleaned up', async () => {
  const b = book('Cast book')
  await alice('PUT', `books/${b.id}`, b)
  const img = randomUUID()
  await alice('PUT', `assets/${img}`, new Uint8Array(10), 'image/png')
  const id = randomUUID()
  const card = { bookId: b.id, type: 'character', name: '  Mira  ', aliases: ['the keeper', 'the keeper', ' ', 'M'], summary: 'Lights the lantern', notes: 'Hates rain', assetId: img }
  assert.equal((await alice('PUT', `cards/${id}`, { ...card, name: ' ' })).status, 400)
  await alice('PUT', `cards/${id}`, card)
  await alice('PUT', `cards/${randomUUID()}`, { bookId: b.id, type: 'weird', name: 'Ashford' })
  let cards = (await alice('GET', `books/${b.id}/cards`)).json
  assert.deepEqual(cards.map((k: { name: string }) => k.name), ['Ashford', 'Mira'])
  assert.equal(cards[0].type, 'character') // tipe aneh -> character
  assert.deepEqual(cards[1].aliases, ['the keeper', 'M'])
  assert.equal(cards[1].assetId, img)

  // gambar dipakai kartu: tidak terhapus lewat DELETE /assets
  await alice('DELETE', `assets/${img}`)
  assert.equal((await alice('GET', `assets/${img}`)).status, 200)

  // bob tidak bisa melihat, mengubah, menghapus, atau memindahkan kartu ke bukunya
  assert.equal((await bob('GET', `books/${b.id}/cards`)).status, 404)
  assert.equal((await bob('PUT', `cards/${id}`, { ...card, name: 'Hacked' })).status, 404)
  const bb = book('Bob cast')
  await bob('PUT', `books/${bb.id}`, bb)
  assert.equal((await bob('PUT', `cards/${id}`, { ...card, bookId: bb.id })).status, 404)
  assert.equal((await bob('DELETE', `cards/${id}`)).status, 404)
  // bob tidak bisa memakai gambar alice
  const bid = randomUUID()
  await bob('PUT', `cards/${bid}`, { bookId: bb.id, name: 'Thief', assetId: img })
  assert.equal((await bob('GET', `books/${bb.id}/cards`)).json[0].assetId, null)

  // ganti gambar: yang lama dihapus
  const img2 = randomUUID()
  await alice('PUT', `assets/${img2}`, new Uint8Array(10), 'image/png')
  await alice('PUT', `cards/${id}`, { ...card, assetId: img2 })
  assert.equal((await alice('GET', `assets/${img}`)).status, 404)
  // hapus kartu: gambarnya ikut terhapus
  await alice('DELETE', `cards/${id}`)
  assert.equal((await alice('GET', `assets/${img2}`)).status, 404)
  cards = (await alice('GET', `books/${b.id}/cards`)).json
  assert.equal(cards.length, 1)

  // hapus buku: kartu & gambarnya hilang
  const img3 = randomUUID()
  await alice('PUT', `assets/${img3}`, new Uint8Array(10), 'image/png')
  await alice('PUT', `cards/${cards[0].id}`, { ...cards[0], assetId: img3 })
  await alice('DELETE', `books/${b.id}`)
  assert.equal((await alice('GET', `assets/${img3}`)).status, 404)
})

test('ideas inbox: private, book must be your own, cleared book becomes unsorted', async () => {
  const b = book('Idea target')
  await alice('PUT', `books/${b.id}`, b)
  const bb = book('Bob idea book')
  await bob('PUT', `books/${bb.id}`, bb)

  assert.equal((await alice('POST', 'ideas', { text: '   ' })).status, 400)
  // respons API tidak di-cache; alamat API yang tidak ada = 404 JSON
  assert.equal((await alice('GET', 'ideas')).headers.get('cache-control'), 'no-store')
  const missing = await alice('GET', 'no-such-thing')
  assert.equal(missing.status, 404)
  assert.equal(missing.json.error, 'Not found')
  const { id } = (await alice('POST', 'ideas', { text: '  a dragon who hates fire ', bookId: b.id })).json
  const other = (await alice('POST', 'ideas', { text: 'sneaky', bookId: bb.id })).json.id
  let list = (await alice('GET', 'ideas')).json
  assert.equal(list.length, 2)
  assert.equal(list.find((x: { id: string }) => x.id === id).text, 'a dragon who hates fire')
  assert.equal(list.find((x: { id: string }) => x.id === id).bookId, b.id)
  assert.equal(list.find((x: { id: string }) => x.id === other).bookId, null) // buku bob tidak boleh

  // bob tidak bisa melihat, mengubah atau menghapus ide alice
  assert.equal((await bob('GET', 'ideas')).json.length, 0)
  assert.equal((await bob('PUT', `ideas/${id}`, { text: 'mine now' })).status, 404)
  await bob('DELETE', `ideas/${id}`)
  assert.equal((await alice('GET', 'ideas')).json.length, 2)

  await alice('PUT', `ideas/${id}`, { text: 'a dragon who loves rain', bookId: b.id })
  await alice('DELETE', `books/${b.id}`)
  list = (await alice('GET', 'ideas')).json
  assert.deepEqual(
    list.find((x: { id: string }) => x.id === id),
    { ...list.find((x: { id: string }) => x.id === id), text: 'a dragon who loves rain', bookId: null },
  )
  await alice('DELETE', `ideas/${id}`)
  await alice('DELETE', `ideas/${other}`)
  assert.equal((await alice('GET', 'ideas')).json.length, 0)
})

test('EPUB export: owner only, valid zip with mimetype first, chapters in order', async () => {
  const b = book('My <Novel> & me')
  await alice('PUT', `books/${b.id}`, b)
  const one = chapter(b.id, false, { title: 'Beginning', order: 0, blocks: [{ id: 'p', type: 'text', text: 'Once upon a time & more' }] })
  const two = chapter(b.id, false, { title: 'Ending', order: 1, blocks: [{ id: 'q', type: 'quote', text: 'The end' }] })
  await alice('PUT', `chapters/${two.id}`, two)
  await alice('PUT', `chapters/${one.id}`, one)

  assert.equal((await bob('GET', `books/${b.id}/export.epub`)).status, 404)
  const res = await alice('GET', `books/${b.id}/export.epub`)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/epub+zip')
  const z = res.buf
  assert.equal(z.readUInt32LE(0), 0x04034b50) // zip
  assert.equal(z.readUInt16LE(8), 0) // tidak dikompres
  assert.equal(z.subarray(30, 38).toString(), 'mimetype')
  assert.equal(z.subarray(38, 58).toString(), 'application/epub+zip')
  const all = z.toString('utf8')
  assert.ok(all.indexOf('Beginning') < all.indexOf('Ending')) // urutan bab
  assert.ok(all.includes('My &lt;Novel&gt; &amp; me')) // judul di-escape
  // pilih satu bab saja
  const only = (await alice('GET', `books/${b.id}/export.epub?ch=${two.id}`)).buf.toString('utf8')
  assert.ok(only.includes('Ending') && !only.includes('Once upon a time'))
})

test('log out everywhere, password change, disabled accounts', async () => {
  const alice2 = client()
  await alice2('POST', 'login', { username: 'alice', password: 'alice-pass-1' })
  assert.equal((await alice2('GET', 'me')).status, 200)
  await alice('POST', 'logout-all')
  assert.equal((await alice2('GET', 'me')).status, 401)

  await alice('POST', 'login', { username: 'alice', password: 'alice-pass-1' })
  assert.equal((await alice('POST', 'password', { current: 'nope', next: 'new-pass-123' })).status, 400)
  assert.equal((await alice('POST', 'password', { current: 'alice-pass-1', next: 'new-pass-123' })).status, 200)
  assert.equal((await alice('GET', 'me')).status, 200) // sesi ini tetap jalan
  assert.equal((await alice2('POST', 'login', { username: 'alice', password: 'alice-pass-1' })).status, 401)

  const bobId = (await bob('GET', 'me')).json.id
  await admin('POST', `admin/users/${bobId}/disabled`, { disabled: true })
  assert.equal((await bob('GET', 'me')).status, 401)
  assert.equal((await bob('POST', 'login', { username: 'bob', password: 'bob-pass-12' })).status, 401)
})
