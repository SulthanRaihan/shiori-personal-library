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

## Deploy ke laptop server

Shiori jalan **terpisah total dari Arise**: repo, container, data, dan alamatnya sendiri.
Container `ts` adalah "mesin Tailscale" milik Shiori, jadi alamatnya **https://shiori.pleco-tiyanki.ts.net**.
Container `shiori` hanya bisa dijangkau lewat `ts`. Ia tidak membuka port di laptop dan tidak bisa melihat container Arise.

```
HP / Mac ──HTTPS──▶ Tailscale Funnel ──▶ ts (mesin "shiori") ──▶ shiori:8080
```

Ingat aturan VPN di server: **Mullvad nyala** hanya saat `git clone` / `pull` / build, **mati** untuk pemakaian biasa.

1. **[browser] Buat auth key Tailscale:** https://login.tailscale.com/admin/settings/keys → *Generate auth key*.
   Biarkan *Reusable* dan *Ephemeral* **mati**, jangan pakai tag. Salin key-nya (`tskey-auth-...`).
   Key ini cuma dipakai sekali; setelah Shiori masuk tailnet, identitasnya tersimpan di volume Docker.
2. **[server] Ambil kode.** VPN nyala:
   ```bash
   git clone https://github.com/SulthanRaihan/shiro-personal-library.git ~/shiori && cd ~/shiori
   ```
3. **[server] Isi `.env`:**
   ```bash
   cp .env.example .env
   sed -i "s/^SHIORI_SECRET=.*/SHIORI_SECRET=$(openssl rand -hex 32)/" .env
   nano .env               # isi SHIORI_PASSWORD dan TS_AUTHKEY
   ```
4. **[server] Build & nyalakan.** VPN nyala saat build (npm, Docker Hub), lalu **matikan**:
   ```bash
   ./server.sh up
   ```
5. **[server] Cek** (VPN mati):
   ```bash
   ./server.sh status      # harus ada: https://shiori.pleco-tiyanki.ts.net (Funnel on)
   ```
6. Buka **https://shiori.pleco-tiyanki.ts.net** di Mac / iPad / iPhone dan masuk dengan password tadi.
   Di iPhone/iPad: Share → *Add to Home Screen* supaya terasa seperti app.
   Setelah berhasil, baris `TS_AUTHKEY` di `.env` boleh dikosongkan.

Kalau mesin baru di tailnet muncul sebagai `shiori-1`, hapus mesin `shiori` lama di
https://login.tailscale.com/admin/machines, lalu `docker compose down -v && ./server.sh up` dengan auth key baru.

### Sehari-hari

| Perintah | Fungsi |
|---|---|
| `./server.sh update` | ambil kode terbaru + build ulang (VPN nyala) |
| `./server.sh logs` | lihat log |
| `./server.sh stop` | matikan Shiori (Arise tetap jalan) |

Shiori menyala sendiri setelah laptop restart (`restart: unless-stopped`), tidak bergantung pada Arise.

### Backup

Semua data ada di `~/shiori/data/`. Salin folder itu (misalnya ke Google Drive) untuk backup penuh.
`data/backups/` berisi salinan database harian; gambar ada di `data/assets/`.

### Berbagi

Di halaman buku → **Share** → *Create link*. Siapa pun yang punya link bisa membaca buku itu (tanpa login).
Bab berstatus **idea** tidak ikut terlihat. *Turn off link* langsung mematikan link lama.

### Keamanan

- Pakai password panjang dan unik (misalnya 4–5 kata acak). Tidak ada 2FA, jadi password inilah kuncinya.
- HP hilang? Di rak buku → **Log out everywhere**: semua device harus login ulang.
- Upload hanya menerima JPG, PNG, WebP, GIF, HEIC, AVIF. SVG ditolak karena bisa berisi skrip.
- Folder `data/` tidak dienkripsi. Simpan salinan backup di tempat yang aman.
