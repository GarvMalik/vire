import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  // Loopback only. allowedHosts and cors stay at Vite's strict defaults (architecture.md section 9).
  server: { host: '127.0.0.1', port: Number(process.env.VIRE_DEV_PORT) || 4300, strictPort: true },
  resolve: { tsconfigPaths: true },
  // The security policy allows no data: addresses, so fonts and images stay separate files.
  build: { assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['@open-spaced-repetition/binding', '@yongsk0066/voikko'] },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    // Voikko reads its WASM and dictionary from disk, so the whole package has to be copied.
    nitro({
      // Closes the database and exits when the terminal that started the app goes away.
      plugins: ['./src/server/exit-plugin.server.ts'],
      traceDeps: ['@yongsk0066/voikko*', '@open-spaced-repetition/binding*', '@libsql/*', 'libsql'],
      // Static files are served before the request guard runs. They hold no data, but get the same headers.
      routeRules: {
        '/assets/**': { headers: { 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' } },
      },
    }),
    viteReact(),
  ],
})
