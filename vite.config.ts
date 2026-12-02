import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // relatif: app bisa dipasang di /shiori/ (di belakang Caddy Arise) atau di root
  base: './',
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
})
