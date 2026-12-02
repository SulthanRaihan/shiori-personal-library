// Perbandingan kata per kata antara dua versi (untuk tampilan "Compare").
import type { Block } from './db'

export type Piece = { text: string; changed: boolean }

export const plainText = (blocks: Block[]) =>
  blocks
    .map((b) => (b.type === 'divider' ? '* * *' : b.type === 'image' ? `[picture${b.caption ? `: ${b.caption}` : ''}]` : b.text))
    .filter((t) => t.trim())
    .join('\n\n')

// token = kata + spasi sesudahnya; dibandingkan tanpa spasi
const tokens = (s: string) => s.match(/\s+|\S+\s*/g) ?? []

export function diffWords(a: string, b: string): { left: Piece[]; right: Piece[]; same: boolean } {
  const A = tokens(a)
  const B = tokens(b)
  const eq = (i: number, j: number) => A[i].trim() === B[j].trim()
  let pre = 0
  while (pre < A.length && pre < B.length && eq(pre, pre)) pre++
  let suf = 0
  while (suf < A.length - pre && suf < B.length - pre && eq(A.length - 1 - suf, B.length - 1 - suf)) suf++
  const n = A.length - pre - suf
  const m = B.length - pre - suf
  const keepA = new Array<boolean>(A.length).fill(true)
  const keepB = new Array<boolean>(B.length).fill(true)
  if (n * m > 3_000_000) {
    // terlalu panjang untuk dibandingkan rinci: bagian tengah ditandai berubah semua
    for (let i = 0; i < n; i++) keepA[pre + i] = false
    for (let j = 0; j < m; j++) keepB[pre + j] = false
  } else {
    // LCS klasik pada bagian tengah
    const w = m + 1
    const L = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i * w + j] = eq(pre + i, pre + j) ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1])
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (eq(pre + i, pre + j)) (i++, j++)
      else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) keepA[pre + i++] = false
      else keepB[pre + j++] = false
    }
    while (i < n) keepA[pre + i++] = false
    while (j < m) keepB[pre + j++] = false
  }
  const join = (T: string[], keep: boolean[]) => {
    const out: Piece[] = []
    const push = (text: string, changed: boolean) => {
      const last = out[out.length - 1]
      if (last && last.changed === changed) last.text += text
      else if (text) out.push({ text, changed })
    }
    T.forEach((t, k) => {
      // tandai katanya saja, spasi sesudahnya tidak
      const word = t.trimEnd()
      push(word, !keep[k] && !!word)
      push(t.slice(word.length), false)
    })
    // spasi di antara dua bagian yang berubah ikut ditandai (sorotan tidak putus-putus), kecuali ganti paragraf
    for (let k = out.length - 2; k > 0; k--)
      if (out[k - 1].changed && out[k + 1].changed && !out[k].changed && /^[ \t]+$/.test(out[k].text)) {
        out[k - 1].text += out[k].text + out[k + 1].text
        out.splice(k, 2)
      }
    return out
  }
  return { left: join(A, keepA), right: join(B, keepB), same: keepA.every(Boolean) && keepB.every(Boolean) }
}
