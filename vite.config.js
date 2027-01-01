import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Vercel builds the published commit. Keep the public source link on that exact revision.
if (process.env.VERCEL) {
  const revision = process.env.VERCEL_GIT_COMMIT_SHA
  if (!/^[0-9a-f]{40}$/.test(revision || '')) throw new Error('Vercel Git commit SHA is unavailable.')
  process.env.VITE_SOURCE_REVISION = revision
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
})
