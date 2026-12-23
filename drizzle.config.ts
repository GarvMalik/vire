import { defineConfig } from 'drizzle-kit'

// Used only to generate migrations. The app applies them itself, after a backup (src/db).
export default defineConfig({ dialect: 'sqlite', schema: './src/db/schema.ts', out: './src/db/migrations' })
