import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    plugins: [react(), tailwindcss()],
    // A Folder's page, and the window's own page around it.
    build: {
      rolldownOptions: {
        input: { index: resolve('src/renderer/index.html'), shell: resolve('src/renderer/shell.html') },
      },
    },
  },
})
