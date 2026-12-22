import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { isLocalApi } from './src/lib/demoPlaces.js'

const api = process.env.ROUTEPICK_API || 'http://localhost:8080'

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [react()],
  // 예제 모드 허용 여부. 기본값은 어느 DB인지 알 수 없으므로 직접 지정한 대상만 인정하고, 주소 대신 참·거짓만 넘긴다.
  define: command === 'serve' ? { 'import.meta.env.ROUTEPICK_LOCAL_API': JSON.stringify(isLocalApi(process.env.ROUTEPICK_API)) } : {},
  server: {
  proxy: {
    '/sts': {
      target: api,
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/sts/, ''),
    },
  }
},
  // vitest 설정: 순수 로직만 테스트하므로 DOM 없는 node 환경을 쓴다. tests/는 node --test가 돌린다.
  test: {
    environment: 'node',
    include: ['src/**/*.test.{js,jsx}'],
  },
}))

