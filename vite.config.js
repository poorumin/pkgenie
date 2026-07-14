import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Vite 는 이제 '개발/빌드 도구'로만 쓴다. DB(/db)와 LLM 중계(/api)는 server.js(독립 백엔드)가 담당.
// - 개발: 터미널1 `npm run server`(8500) + 터미널2 `npm run dev`(5500). dev 프록시가 /db,/api 를 백엔드로 넘김.
// - 운영: `npm run build` 후 `node server.js` 하나만 실행 (Vite 없음).
// - base: code-server(IDE)에선 .env 에 VITE_BASE=/absproxy/5500/ 지정. 로컬/운영은 없음 → '/'.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.BACKEND_URL || 'http://localhost:8500'

  return {
    plugins: [react()],
    // 환경별 base. 코드 무수정, .env 값만 바꿔 이식.
    base: env.VITE_BASE || '/',
    server: {
      // 0.0.0.0 바인딩 — 사내 IDE 프리뷰/포트포워딩이 접근 가능하게.
      host: true,
      // 포트 5500 고정.
      port: 5500,
      // 포트 선점 시 다른 포트로 튀지 않고 에러 — 프리뷰 URL 고정.
      strictPort: true,
      // 프리뷰/포트포워딩 호스트 차단 해제 (사내 도메인 전체).
      allowedHosts: ['.samsungds.net'],
      proxy: {
        // '^' 시작 → 정규식 키. code-server 접두어(/absproxy/5500 등)가 붙어도 매칭.
        // rewrite 로 접두어를 떼고 /db/... , /api/... 만 백엔드로 전달.
        '^.*/db/': {
          target: backend,
          changeOrigin: true,
          rewrite: (p) => p.slice(p.indexOf('/db/')),
        },
        '^.*/api/': {
          target: backend,
          changeOrigin: true,
          rewrite: (p) => p.slice(p.indexOf('/api/')),
        },
      },
    },
  }
})
