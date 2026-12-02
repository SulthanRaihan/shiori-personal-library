// Membuat file EPUB 3 dari satu buku. Tanpa library: zip ditulis sendiri (semua file "stored", tidak dikompres),
// karena EPUB mewajibkan file "mimetype" di urutan pertama tanpa kompresi.
import { crc32 } from 'node:zlib'

type Block =
  | { type: 'text' | 'heading' | 'quote'; text: string }
  | { type: 'image'; assetId: string; caption?: string }
  | { type: 'divider' }
  | { type: string; [k: string]: unknown }

export type EpubChapter = { title: string; date: number; blocks: Block[] }
export type EpubImage = { data: Buffer; mime: string }

// Jenis gambar yang didukung pembaca EPUB (HEIC/AVIF tidak)
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' }

const esc = (s: string) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // karakter kontrol tidak boleh ada di XML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
const lines = (s: string) => esc(s).replace(/\n/g, '<br/>')
const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// Tebak bahasa dari isi: Indonesia atau Inggris
function guessLang(chapters: EpubChapter[]) {
  const text = chapters
    .flatMap((c) => c.blocks.map((b) => ('text' in b ? String(b.text) : '')))
    .join(' ')
    .toLowerCase()
  const id = (text.match(/\b(yang|dan|di|itu|aku|tidak|dengan|ini)\b/g) ?? []).length
  const en = (text.match(/\b(the|and|was|that|with|this|she|he)\b/g) ?? []).length
  return id > en ? 'id' : 'en'
}

function page(lang: string, title: string, body: string, type = '') {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body${type ? ` epub:type="${type}"` : ''}>
${body}
</body>
</html>
`
}

const CSS = `body { font-family: serif; line-height: 1.6; margin: 0 5%; }
h1 { font-size: 1.6em; text-align: center; margin: 2.5em 0 .3em; }
.date { text-align: center; color: #777; font-size: .85em; margin: 0 0 2em; font-style: italic; }
.kicker { text-align: center; color: #777; font-size: .8em; letter-spacing: .15em; text-transform: uppercase; margin-top: 3em; }
p { margin: 0 0 .9em; text-indent: 0; }
h2 { font-size: 1.25em; margin: 1.6em 0 .6em; }
blockquote { margin: 1.2em 1.5em; font-style: italic; color: #444; }
figure { margin: 1.5em 0; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 90vh; }
figcaption { font-size: .85em; font-style: italic; color: #666; margin-top: .4em; }
hr { border: 0; text-align: center; margin: 2em 0; }
hr:after { content: "✻"; color: #999; }
.titlepage { text-align: center; padding-top: 30%; }
.titlepage h1 { font-size: 2.2em; margin: 0 0 .5em; }
.titlepage .by { font-style: italic; color: #555; }
.coverpage { text-align: center; margin: 0; padding: 0; }
.coverpage img { max-width: 100%; max-height: 100vh; }
nav ol { list-style: none; padding: 0; }
nav li { margin: .5em 0; }
nav a { text-decoration: none; }
`

export function buildEpub(o: {
  id: string
  title: string
  author: string
  kind: 'journal' | 'novel'
  chapters: EpubChapter[]
  images: Map<string, EpubImage>
  coverAssetId?: string | null
}) {
  const lang = guessLang(o.chapters)
  const journal = o.kind === 'journal'
  const title = o.title || 'Untitled'
  const files: { name: string; data: Buffer }[] = []
  const add = (name: string, s: string | Buffer) => files.push({ name, data: typeof s === 'string' ? Buffer.from(s, 'utf8') : s })

  const imgName = (id: string) => {
    const im = o.images.get(id)
    return im && EXT[im.mime] ? `images/${id}.${EXT[im.mime]}` : null
  }
  const cover = o.coverAssetId ? imgName(o.coverAssetId) : null

  const chTitle = (c: EpubChapter, i: number) => c.title || (journal ? fmtDate(c.date) : `Chapter ${i + 1}`)
  const chapterPages = o.chapters.map((c, i) => {
    const body = c.blocks
      .map((b) => {
        if (b.type === 'text') return `<p>${lines((b as { text: string }).text)}</p>`
        if (b.type === 'heading') return `<h2>${esc((b as { text: string }).text)}</h2>`
        if (b.type === 'quote') return `<blockquote><p>${lines((b as { text: string }).text)}</p></blockquote>`
        if (b.type === 'divider') return '<hr/>'
        if (b.type === 'image') {
          const im = b as { assetId: string; caption?: string }
          const src = imgName(im.assetId)
          const cap = im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''
          return src ? `<figure><img src="${src}" alt="${esc(im.caption ?? '')}"/>${cap}</figure>` : cap ? `<p><em>${esc(im.caption!)}</em></p>` : ''
        }
        return ''
      })
      .join('\n')
    const head = journal
      ? `<h1>${esc(chTitle(c, i))}</h1>${c.title ? `<p class="date">${esc(fmtDate(c.date))}</p>` : ''}`
      : `<p class="kicker">Chapter ${i + 1}</p><h1>${esc(chTitle(c, i))}</h1>`
    return page(lang, chTitle(c, i), `<section epub:type="chapter">\n${head}\n${body}\n</section>`)
  })

  // urutan file: mimetype harus paling depan
  add('mimetype', 'application/epub+zip')
  add(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`,
  )
  add('OEBPS/style.css', CSS)
  add(
    'OEBPS/cover.xhtml',
    cover
      ? page(lang, title, `<div class="coverpage"><img src="${cover}" alt="${esc(title)}"/></div>`, 'cover')
      : page(lang, title, `<div class="titlepage"><h1>${esc(title)}</h1><p class="by">${esc(o.author)}</p></div>`, 'titlepage'),
  )
  add(
    'OEBPS/nav.xhtml',
    page(
      lang,
      'Contents',
      `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>
${o.chapters.map((c, i) => `<li><a href="ch${i + 1}.xhtml">${esc(chTitle(c, i))}</a></li>`).join('\n')}
</ol></nav>`,
    ),
  )
  add(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="urn:uuid:${o.id}"/></head>
<docTitle><text>${esc(title)}</text></docTitle>
<navMap>
${o.chapters.map((c, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(chTitle(c, i))}</text></navLabel><content src="ch${i + 1}.xhtml"/></navPoint>`).join('\n')}
</navMap>
</ncx>
`,
  )
  chapterPages.forEach((p, i) => add(`OEBPS/ch${i + 1}.xhtml`, p))
  const used = [...o.images.keys()].filter((id) => imgName(id))
  for (const id of used) add(`OEBPS/${imgName(id)}`, o.images.get(id)!.data)

  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:identifier id="uid">urn:uuid:${o.id}</dc:identifier>
  <dc:title>${esc(title)}</dc:title>
  <dc:creator>${esc(o.author)}</dc:creator>
  <dc:language>${lang}</dc:language>
  <meta property="dcterms:modified">${modified}</meta>
  ${cover ? '<meta name="cover" content="cover-img"/>' : ''}
</metadata>
<manifest>
  <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
  <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
  <item id="css" href="style.css" media-type="text/css"/>
  <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
${o.chapters.map((_, i) => `  <item id="ch${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
${used.map((id) => `  <item id="${id === o.coverAssetId ? 'cover-img' : `img-${id}`}" href="${imgName(id)}" media-type="${o.images.get(id)!.mime}"${id === o.coverAssetId ? ' properties="cover-image"' : ''}/>`).join('\n')}
</manifest>
<spine toc="ncx">
  <itemref idref="cover"/>
  <itemref idref="nav"/>
${o.chapters.map((_, i) => `  <itemref idref="ch${i + 1}"/>`).join('\n')}
</spine>
</package>
`
  add('OEBPS/content.opf', opf)
  return zip(files)
}

// ZIP sederhana: semua entri "stored" (tanpa kompresi), nama UTF-8
function zip(files: { name: string; data: Buffer }[]) {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  const DOS_DATE = (0 << 9) | (1 << 5) | 1 // 1 Jan 1980
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const crc = crc32(f.data) >>> 0
    const size = f.data.length
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // nama UTF-8
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, name, f.data)

    const cen = Buffer.alloc(46)
    cen.writeUInt32LE(0x02014b50, 0)
    cen.writeUInt16LE(20, 4)
    cen.writeUInt16LE(20, 6)
    cen.writeUInt16LE(0x0800, 8)
    cen.writeUInt16LE(0, 10)
    cen.writeUInt16LE(0, 12)
    cen.writeUInt16LE(DOS_DATE, 14)
    cen.writeUInt32LE(crc, 16)
    cen.writeUInt32LE(size, 20)
    cen.writeUInt32LE(size, 24)
    cen.writeUInt16LE(name.length, 28)
    cen.writeUInt32LE(offset, 42)
    central.push(cen, name)
    offset += 30 + name.length + size
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dir, end])
}
