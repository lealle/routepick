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
},
  // vitest 설정: 인터셉터 분기 같은 순수 로직만 테스트하므로 DOM 없는 node 환경을 쓴다.
  test: {
    environment: 'node',
    include: ['src/**/*.test.{js,jsx}'],
  },
})

