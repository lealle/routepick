import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
  proxy: {
    '/sts': {
      target: process.env.ROUTEPICK_API || 'http://localhost:8080',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/sts/, ''),
    },
  }
}

})

