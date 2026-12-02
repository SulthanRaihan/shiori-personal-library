import { assetUrl } from './db'

// `base`: halaman link berbagi (gambar lewat token). `bookId`: buku orang lain di perpustakaan bersama.
export function AssetImage({ id, alt = '', base, bookId }: { id: string; alt?: string; base?: string; bookId?: string }) {
  return <img src={base ? `${base}/${id}` : assetUrl(id, bookId)} alt={alt} loading="lazy" />
}
