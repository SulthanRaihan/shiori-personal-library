// Menyalakan server Shiori: API (app.ts) + file web hasil build + backup harian.
// Jalan langsung dengan Node 24 (type stripping), tanpa langkah build.
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { existsSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { createApp } from './app.ts'

const DATA = process.env.DATA_DIR ?? './data'
const PORT = Number(process.env.PORT ?? 8787)
const SECRET = process.env.SHIORI_SECRET ?? ''
const PASSWORD = process.env.SHIORI_PASSWORD ?? ''
if (SECRET.length < 32) throw new Error('Set SHIORI_SECRET (32+ chars) in .env')
if (PASSWORD.length < 8) throw new Error('Set SHIORI_PASSWORD (8+ chars) in .env: the first admin account uses it')

const { app, db } = createApp({
  dataDir: DATA,
  secret: SECRET,
  secureCookie: process.env.COOKIE_SECURE !== '0',
  adminUsername: (process.env.SHIORI_ADMIN_USERNAME ?? 'admin').toLowerCase(),
  adminPassword: PASSWORD,
  quotaBytes: Number(process.env.SHIORI_QUOTA_MB ?? 1024) * 1024 * 1024,
})

// file web hasil `vite build`
app.use('/*', serveStatic({ root: './dist' }))
app.get('*', serveStatic({ path: './dist/index.html' }))

// backup harian jam 04: salinan database utuh, simpan 14 hari
const BACKUPS = join(DATA, 'backups')
let lastBackup = ''
setInterval(() => {
  const now = new Date()
  const day = now.toISOString().slice(0, 10)
  if (now.getHours() !== 4 || lastBackup === day) return
  lastBackup = day
  const file = join(BACKUPS, `shiori-${day}.db`)
  if (!existsSync(file)) db.exec(`VACUUM INTO '${file}'`)
  for (const f of readdirSync(BACKUPS).sort().slice(0, -14)) unlinkSync(join(BACKUPS, f))
  console.log(`backup written: ${file}`)
}, 5 * 60 * 1000)

serve({ fetch: app.fetch, port: PORT }, () => console.log(`Shiori on :${PORT}`))
