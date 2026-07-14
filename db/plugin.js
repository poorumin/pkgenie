// [사용 안 함] server.js(독립 백엔드)로 대체됨 — 참고용으로만 보존. vite.config.js 에서 더 이상 로드하지 않는다.
// 패키지니 데이터 조회 미들웨어 (Vite 플러그인).
//
// 별도 백엔드(FastAPI/Python) 없이, 이미 실행 중인 Vite dev 서버(Node)가
// DB 접속을 대신한다. `npm run dev` 하나로 화면 + 데이터 조회가 모두 동작.
// `vite preview` 에서도 동일하게 동작(configurePreviewServer).
//
// 엔드포인트:
//   GET  /db/schema        -> { ok, dialect, tables, schema }
//   POST /db/query {sql}   -> { ok, sql, columns, rows, row_count } | { ok:false, error }
//
// 흐름: 프론트가 LLM 으로 NL→SQL 생성 → 여기로 SQL 전송 → 서버 측 sqlguard 검증
//       → DB 실행(demo=sql.js 인메모리 / mysql=사내 VM) → 행 반환.
// 브라우저 쪽 검증은 우회 가능하므로 가드는 반드시 이 서버 측에서 수행한다.

import { sanitize, stripFences, SqlError } from './sqlguard.js'
import { createBackend } from './backends.js'
import { toolSpecs, executeTool, ToolError } from './tools.js'

const BODY_LIMIT = 64 * 1024 // SQL 본문 상한(64KB)

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > BODY_LIMIT) {
        reject(new Error('요청 본문이 너무 큽니다.'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}'))
      } catch {
        reject(new Error('본문을 JSON 으로 해석하지 못했습니다.'))
      }
    })
    req.on('error', reject)
  })
}

export default function packagenieDb(env) {
  // 백엔드는 첫 요청 시 1회 초기화(지연). 실패하면 다음 요청에서 재시도.
  let backendPromise = null
  const getBackend = () => {
    if (!backendPromise) {
      backendPromise = createBackend(env).catch((err) => {
        backendPromise = null
        throw err
      })
    }
    return backendPromise
  }

  async function handle(req, res, next) {
    const url = (req.url || '').split('?')[0]
    if (!url.startsWith('/db/')) return next()

    try {
      if (url === '/db/schema' && req.method === 'GET') {
        const be = await getBackend()
        const schema = await be.schemaText()
        return sendJson(res, 200, { ok: true, dialect: be.dialect, tables: be.tables, schema })
      }

      // 모드(카테고리)별 함수 목록 — 모델에 전달할 OpenAI 호환 tools 스펙.
      if (url === '/db/tools' && req.method === 'GET') {
        const query = new URLSearchParams((req.url || '').split('?')[1] || '')
        const category = query.get('category') || ''
        return sendJson(res, 200, { ok: true, tools: toolSpecs(category || undefined) })
      }

      // 모델이 선택한 함수를 실행하고 결과를 무가공 반환.
      if (url === '/db/tool' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const be = await getBackend()
        try {
          const { tool, sql, columns, rows } = await executeTool(body.name, body.arguments, be)
          return sendJson(res, 200, { ok: true, tool, sql, columns, rows, row_count: rows.length })
        } catch (err) {
          if (err instanceof ToolError) return sendJson(res, 200, { ok: false, error: err.message })
          return sendJson(res, 200, { ok: false, error: `함수 실행 실패: ${err.message}` })
        }
      }

      if (url === '/db/query' && req.method === 'POST') {
        const body = await readJsonBody(req)
        let safeSql
        // SQL 가드 스위치: .env 의 DB_GUARD=off 면 검증 없이 실행(개발용).
        // 사내 실DB 연결 시에는 반드시 on(기본값)으로 둘 것.
        const guardOn = (env.DB_GUARD || 'on').toLowerCase() !== 'off'
        if (guardOn) {
          try {
            safeSql = sanitize(body.sql)
          } catch (err) {
            if (err instanceof SqlError) return sendJson(res, 200, { ok: false, error: err.message })
            throw err
          }
        } else {
          safeSql = stripFences(String(body.sql || ''))
          if (!safeSql) return sendJson(res, 200, { ok: false, error: '빈 SQL 입니다.' })
        }
        const be = await getBackend()
        try {
          const { columns, rows } = await be.runSelect(safeSql)
          return sendJson(res, 200, { ok: true, sql: safeSql, columns, rows, row_count: rows.length })
        } catch (err) {
          // SQL 실행 오류(문법·없는 컬럼 등)는 프론트의 재시도 힌트로 쓰인다.
          return sendJson(res, 200, { ok: false, sql: safeSql, error: `SQL 실행 실패: ${err.message}` })
        }
      }

      return sendJson(res, 404, { ok: false, error: `알 수 없는 경로: ${req.method} ${url}` })
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message || String(err) })
    }
  }

  return {
    name: 'packagenie-db',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}
