import type { Block } from './db'

// Kata umum yang tidak dihitung (Indonesia + Inggris)
const STOP = new Set(
  `yang dan di ke dari itu ini ada dengan untuk pada dalam tidak akan juga atau saya aku kamu dia ia kami kita mereka
  sudah telah masih belum bisa dapat harus lagi saja hanya karena jadi agar supaya seperti sangat lebih paling
  oleh bagi tentang antara setelah sebelum ketika saat sambil lalu tapi tetapi namun kalau jika maka pun nya
  apa siapa mana kenapa mengapa bagaimana sini sana situ begitu begini sebuah seorang satu dua para
  the and for that this with was were are is be been being have has had not but you your they them their
  she her him his its our out what when where who which will would can could just into than then there
  from about some all one two more very also only over after before because while said like dont didnt im`.split(/\s+/),
)

// Kata yang muncul >= min kali dalam satu bab, paling sering duluan
export function repeatedWords(blocks: Block[], min = 5, max = 8): [string, number][] {
  const counts = new Map<string, number>()
  for (const b of blocks) {
    if (!('text' in b)) continue
    for (const m of b.text.toLowerCase().matchAll(/[\p{L}\p{N}'’-]+/gu)) {
      const w = m[0].replace(/^['’-]+|['’-]+$/g, '').replace(/['’]/g, '')
      if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue
      counts.set(w, (counts.get(w) ?? 0) + 1)
    }
  }
  return [...counts]
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
}
