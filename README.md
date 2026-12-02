# Shiori 栞 (web)

Perpustakaan pribadi untuk jurnal dan mini novel: rak buku, editor blok (teks, judul, kutipan, gambar, pembatas), mode baca, dan link baca-saja untuk dibagikan.

- **Web:** React + Vite (`src/`)
- **Server:** Hono di Node 24, SQLite bawaan Node, gambar disimpan sebagai file (`server/index.ts`)
- **Data:** folder `data/` → `shiori.db`, `assets/` (gambar), `backups/` (salinan database harian jam 04, disimpan 14 hari)

## Jalan di Mac (development)

```bash
cp .env.example .env    # isi SHIORI_PASSWORD, SHIORI_SECRET (openssl rand -hex 32), tambah COOKIE_SECURE=0
pnpm install
pnpm server             # API di :8787
pnpm dev                # web di :5173, /api diteruskan ke :8787
```

## Deploy ke server Arise

Shiori punya container sendiri, tapi masuk ke jaringan Docker Arise (`arise_default`). Caddy Arise meneruskan
`https://arise.pleco-tiyanki.ts.net/shiori/` ke container ini, jadi tidak perlu port atau pengaturan Funnel baru.

```
HP / Mac ──HTTPS──▶ Tailscale Funnel ──▶ caddy (Arise) ──/shiori/*──▶ shiori:8080
                                                      └─ lainnya ───▶ Arise web / api
```

Ingat aturan VPN di server: **Mullvad nyala** hanya saat `git clone` / `pull` / build, **mati** untuk pemakaian biasa.

1. **[server] Perbarui Arise** (Caddyfile sekarang punya rute `/shiori/`). VPN nyala:
   ```bash
   cd ~/arise && ./scripts/server.sh update
   ```
2. **[server] Ambil kode Shiori.** VPN nyala:
   ```bash
   git clone https://github.com/SulthanRaihan/shiro-personal-library.git ~/shiori && cd ~/shiori
   ```
3. **[server] Isi `.env`:**
   ```bash
   cp .env.example .env
   sed -i "s/^SHIORI_SECRET=.*/SHIORI_SECRET=$(openssl rand -hex 32)/" .env
   nano .env               # isi SHIORI_PASSWORD
   ```
4. **[server] Build & nyalakan.** VPN nyala saat build (npm), lalu matikan:
   ```bash
   ./server.sh up
   ./server.sh status      # harus: shiori lewat caddy → 200
   ```
5. Buka **https://arise.pleco-tiyanki.ts.net/shiori/** di Mac / iPad / iPhone dan masuk dengan password tadi.
   Di iPhone/iPad: Share → *Add to Home Screen* supaya terasa seperti app.

### Sehari-hari

| Perintah | Fungsi |
|---|---|
| `./server.sh update` | ambil kode terbaru + build ulang (VPN nyala) |
| `./server.sh logs` | lihat log |
| `./server.sh stop` | matikan Shiori (Arise tetap jalan) |

Shiori menyala sendiri setelah laptop restart (`restart: unless-stopped`). Karena lewat Caddy Arise,
`/shiori/` hanya bisa dibuka kalau Arise juga menyala.

### Backup

Semua data ada di `~/shiori/data/`. Salin folder itu (misalnya ke Google Drive) untuk backup penuh.
`data/backups/` berisi salinan database harian; gambar ada di `data/assets/`.

### Berbagi

Di halaman buku → **Share** → *Create link*. Siapa pun yang punya link bisa membaca buku itu (tanpa login).
Bab berstatus **idea** tidak ikut terlihat. *Turn off link* langsung mematikan link lama.
