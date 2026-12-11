import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    base: '/var_energy/',
    plugins: [react()],
    server: {
      proxy: {
        '/api/entsoe': {
          target: 'https://web-api.tp.entsoe.eu',
          changeOrigin: true,
          rewrite: (path) => {
            const rewritten = path.replace(/^\/api\/entsoe/, '/api')
            if (!env.ENTSOE_API_KEY || rewritten.includes('securityToken=')) {
              return rewritten
            }
            const separator = rewritten.includes('?') ? '&' : '?'
            return `${rewritten}${separator}securityToken=${encodeURIComponent(env.ENTSOE_API_KEY)}`
          },
        },
        '/api/preisenergie': {
          target: 'https://portal.preisenergie.de',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/preisenergie/, ''),
          ...(env.PREISENERGIE_API_KEY
            ? { headers: { 'x-pe-tenant-api-key': env.PREISENERGIE_API_KEY } }
            : {}),
        },
      },
    },
  }
})
