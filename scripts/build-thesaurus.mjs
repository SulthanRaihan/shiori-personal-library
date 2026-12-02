// Membuat server/data/thesaurus.json.gz dari data Open Multilingual Wordnet:
//   Wordnet Bahasa (Indonesia, MIT) + Princeton WordNet 3.0 (Inggris), keduanya memakai ID synset yang sama.
// Unduh: https://github.com/omwn/omw-data  wns/msa/wn-data-ind.tab  dan  wns/eng/wn-data-eng.tab
//        (opsional) wns/msa/wn-freq-ind.tab: seberapa sering kata Indonesia dipakai dengan makna itu
// Jalankan: node scripts/build-thesaurus.mjs <wn-data-ind.tab> <wn-data-eng.tab> [wn-freq-ind.tab]
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const [ind, eng, freqFile] = process.argv.slice(2)
if (!ind || !eng) throw new Error('usage: node scripts/build-thesaurus.mjs <wn-data-ind.tab> <wn-data-eng.tab>')

const synsets = new Map() // "00001740-a" -> { en: Set, id: Set }
function read(file, lang, kind) {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue
    const [syn, type, lemma] = line.split('\t')
    if (type !== kind || !lemma) continue
    const word = lemma.replace(/_/g, ' ').trim()
    if (!word || word.length > 40) continue
    if (!synsets.has(syn)) synsets.set(syn, { en: new Set(), id: new Set() })
    synsets.get(syn)[lang].add(word)
  }
}
read(ind, 'id', 'ind:lemma')
read(eng, 'en', 'lemma')

// frekuensi makna (synset + kata Indonesia) dari korpus
const freq = new Map()
if (freqFile)
  for (const line of readFileSync(freqFile, 'utf8').split('\n')) {
    const [syn, lemma, n] = line.split('\t')
    if (syn && lemma && Number(n) > 0) freq.set(syn, [...(freq.get(syn) ?? []), `${lemma}:${Number(n)}`])
  }

// simpan hanya synset yang berguna: ada sinonim (2+ kata satu bahasa) atau padanan dua bahasa
const out = []
for (const [syn, { en, id }] of [...synsets].sort(([a], [b]) => a.localeCompare(b))) {
  if (en.size + id.size < 2) continue
  const f = freq.get(syn)
  out.push(f ? [syn.slice(-1), [...en].join('|'), [...id].join('|'), f.join('|')] : [syn.slice(-1), [...en].join('|'), [...id].join('|')])
}
const json = JSON.stringify({ source: 'Wordnet Bahasa (MIT) + Princeton WordNet 3.0 via OMW', synsets: out })
writeFileSync('server/data/thesaurus.json.gz', gzipSync(json, { level: 9 }))
console.log(`${out.length} synsets, ${(json.length / 1e6).toFixed(1)} MB json`)
