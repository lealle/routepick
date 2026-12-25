import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { isLocalApi } from './src/lib/demoPlaces.js'

const api = process.env.ROUTEPICK_API || 'http://localhost:8080'
// 빌드한 화면을 바깥 주소로 열 때만 쓴다(compose.trip.yaml). 예: .trycloudflare.com
const hosts = (process.env.ROUTEPICK_HOSTS || '').split(',').map((host) => host.trim()).filter(Boolean)

// 임시 터널은 주소가 매번 바뀌어 Spring의 허용 목록에 적을 수 없다. 이 화면에서 보낸 요청이면 Origin을 빼고,
// 다른 사이트에서 보낸 요청은 그대로 넘겨 Spring이 거절하게 한다.
const dropOwnOrigin = (proxy) => proxy.on('proxyReq', (proxyReq, req) => {
  const { origin, host } = req.headers
  if (origin === `https://${host}` || origin === `http://${host}`) proxyReq.removeHeader('origin')
})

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
      ...(hosts.length && { configure: dropOwnOrigin }),
    },
  }
},
  preview: hosts.length ? { allowedHosts: hosts } : {},
  // vitest 설정: 순수 로직만 테스트하므로 DOM 없는 node 환경을 쓴다. tests/는 node --test가 돌린다.
  test: {
    environment: 'node',
    include: ['src/**/*.test.{js,jsx}'],
  },
}))

