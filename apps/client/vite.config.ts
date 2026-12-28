import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Относительные пути к бандлу и ассетам: сборка работает и в корне домена, и в подпапке
  // (например, GitHub Pages /repo/ или itch.io), без привязки к конкретному хосту.
  base: './',
  plugins: [react()],
})
