import { defineConfig } from 'vite'

// UI development uses the isolated preview accounts. --mode live opts into real data.
export default defineConfig(({ mode }) => {
  const apiTarget = mode === 'live' ? 'http://127.0.0.1:3001' : 'http://127.0.0.1:3002'
  return {
    server: {
      host: '0.0.0.0',
      proxy: { '/api': apiTarget },
    },
    preview: {
      host: '0.0.0.0',
      proxy: { '/api': apiTarget },
    },
  }
})
