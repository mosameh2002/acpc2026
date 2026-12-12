import { defineConfig, loadEnv } from 'vite'

// UI development uses the isolated preview accounts. --mode live opts into real data.
export default defineConfig(({ mode }) => {
  const apiTarget = mode === 'live' ? 'http://127.0.0.1:3001' : 'http://127.0.0.1:3002'
  // Vercel hosts only this site, so a build there must know where the backend is.
  if (process.env.VERCEL && !/^https:\/\/[^/\s]+\/?$/.test((process.env.VITE_API_URL || '').trim())) {
    throw new Error('Set VITE_API_URL in the Vercel project to the HTTPS address of the backend, for example https://mc.example.com')
  }
  // A separate backend: connect to it while the page loads, so the first request skips that setup.
  const apiOrigin = /^https?:\/\/[^/\s]+/.exec((loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL || '').trim())?.[0]
  return {
    plugins: [{
      name: 'preconnect-api',
      transformIndexHtml: () => apiOrigin ? [{ tag: 'link', attrs: { rel: 'preconnect', href: apiOrigin, crossorigin: true }, injectTo: 'head' as const }] : [],
    }],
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
