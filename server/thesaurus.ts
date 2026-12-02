// Kamus sinonim offline: Wordnet Bahasa (Indonesia) + Princeton WordNet 3.0 (Inggris).
// Data dibuat oleh scripts/build-thesaurus.mjs → server/data/thesaurus.json.gz (lisensi: server/data/THESAURUS-LICENSE.txt).
// Dimuat sekali saat pertama dipakai. Tidak ada kata yang dikirim ke layanan luar.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'

type Lang = 'id' | 'en'
type Synset = { pos: string; en: string[]; id: string[]; freq?: Map<string, number> }
export type Group = { pos: string; synonyms: string[]; translations: string[] }
export type LangResult = { lemma: string; best: string[]; groups: Group[] } | null

let data: { synsets: Synset[]; index: Record<Lang, Map<string, number[]>> } | null = null

function load() {
  if (data) return data
  const raw = JSON.parse(gunzipSync(readFileSync(join(import.meta.dirname, 'data', 'thesaurus.json.gz'))).toString('utf8')) as {
    synsets: [string, string, string, string?][]
  }
  const synsets = raw.synsets.map(([pos, en, id, f]) => ({
    pos,
    en: en ? en.split('|') : [],
    id: id ? id.split('|') : [],
    freq: f ? new Map(f.split('|').map((x) => [x.slice(0, x.lastIndexOf(':')).toLowerCase(), Number(x.slice(x.lastIndexOf(':') + 1))])) : undefined,
  }))
  const index: Record<Lang, Map<string, number[]>> = { id: new Map(), en: new Map() }
  synsets.forEach((s, i) => {
    for (const lang of ['id', 'en'] as const)
      for (const w of s[lang]) {
        const k = w.toLowerCase()
        const list = index[lang].get(k)
        if (list) list.push(i)
        else index[lang].set(k, [i])
      }
  })
  return (data = { synsets, index })
}

// bentuk dasar sederhana: walked → walk, rumahnya → rumah
function variants(word: string, lang: Lang) {
  const out = [word]
  if (lang === 'id') {
    for (const suf of ['nya', 'lah', 'kah', 'pun']) if (word.endsWith(suf) && word.length > suf.length + 2) out.push(word.slice(0, -suf.length))
  } else {
    const rules: [string, string][] = [
      ['ies', 'y'],
      ['es', ''],
      ['s', ''],
      ['ied', 'y'],
      ['ed', ''],
      ['ed', 'e'],
      ['ing', ''],
      ['ing', 'e'],
      ['er', ''],
      ['est', ''],
      ['ly', ''],
    ]
    for (const [suf, rep] of rules) if (word.endsWith(suf) && word.length > suf.length + 2) out.push(word.slice(0, -suf.length) + rep)
    // running → run
    const m = word.match(/^(.+)([bdgmnprt])\2(ing|ed)$/)
    if (m) out.push(m[1] + m[2])
  }
  return out
}

const POS: Record<string, string> = { n: 'noun', v: 'verb', a: 'adjective', s: 'adjective', r: 'adverb' }

function lookupLang(word: string, lang: Lang): LangResult {
  const { synsets, index } = load()
  const other: Lang = lang === 'id' ? 'en' : 'id'
  for (const w of variants(word, lang)) {
    const hits = index[lang].get(w)
    if (!hits) continue
    // Urutan makna (data tidak punya peringkat makna yang andal, jadi pakai petunjuk):
    //  - Indonesia: makna yang tercatat sering di korpus dulu; lalu makna yang padanan Inggrisnya sedikit (spesifik).
    //    Kelompok "go" yang sangat umum (go = die, go = fail…) turun ke bawah.
    //  - Inggris: makna yang punya banyak padanan Indonesia biasanya makna utama yang umum.
    const score = (s: Synset) =>
      lang === 'id' ? (s.freq?.get(w) ?? 0) * 100 - s.en.length : s.id.length * 10 + Math.min(s.en.length, 5)
    const ranked = [...hits].sort((a, b) => score(synsets[b]) - score(synsets[a]))
    // sinonim terbaik: kata yang muncul bersama di beberapa makna, ditimbang dengan peringkat makna
    const weight = new Map<string, number>()
    ranked.forEach((i, rank) => {
      for (const x of synsets[i][lang]) {
        const k = x.toLowerCase()
        if (k !== w) weight.set(x, (weight.get(x) ?? 0) + (x.includes(' ') ? 0.6 : 1) / (1 + rank) ** 1.5)
      }
    })
    const best = [...weight].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([x]) => x)
    const seen = new Set<string>([w, ...best.map((x) => x.toLowerCase())])
    const groups: Group[] = []
    for (const i of ranked) {
      const s = synsets[i]
      const synonyms = s[lang].filter((x) => {
        const k = x.toLowerCase()
        if (k === w) return false
        const fresh = !seen.has(k) || best.includes(x)
        seen.add(k)
        return fresh
      })
      const translations = s[other].slice(0, 6)
      if (synonyms.length || translations.length) groups.push({ pos: POS[s.pos] ?? s.pos, synonyms, translations })
    }
    return { lemma: w, best, groups: groups.slice(0, 10) }
  }
  return null
}

export function lookup(q: string) {
  const word = q.trim().toLowerCase().replace(/\s+/g, ' ')
  return { query: word, id: lookupLang(word, 'id'), en: lookupLang(word, 'en') }
}
