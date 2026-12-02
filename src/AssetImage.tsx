import { assetUrl } from './db'

// `base` dipakai halaman berbagi, yang mengambil gambar lewat token, bukan lewat login
export function AssetImage({ id, alt = '', base }: { id: string; alt?: string; base?: string }) {
  return <img src={base ? `${base}/${id}` : assetUrl(id)} alt={alt} loading="lazy" />
}
