// server.js — 패키지니 독립 백엔드 (정적 서빙 + /db 데이터 조회 + /api LLM 중계)
//
// Vite 는 빌드(npm run build)에만 사용하고, 운영은 이 서버 '하나만' 실행한다.
//   npm run build && node server.js
// - /db/*  : DB 조회 — 기존 db/backends.js, sqlguard.js, tools.js 를 그대로 재사용
//            (기존 db/plugin.js 의 처리 로직을 독립 서버로 옮긴 것. plugin.js 는 더 이상 사용 안 함)
// - /api/* : 사내 LLM 게이트웨이 중계(CORS 회피). 티켓은 서버 env 로 주입 가능.
// - 그 외  : dist/ 정적 파일 서빙 (SPA — 미존재 경로는 index.html 폴백)
//
// 프록시 하위경로 대응: code-server(/proxy/5500, /absproxy/5500)나 사내 프록시가
// 접두어를 붙여 보내도 indexOf('/db/'), indexOf('/api/') 로 정규화해 처리한다.
//
// 환경변수(.env 또는 배포 플랫폼 Key/Value 주입):
//   PORT                  기본 5500
//   LLM_TICKET            서버가 주입할 x-dep-ticket (없으면 브라우저 헤더 그대로 통과)
//   VITE_LLM_PROXY_TARGET LLM 게이트웨이 (기본 http://apigw.samsungds.net:8000)
//   DB_*                  db/backends.js 접속정보 (서버 전용, 브라우저 비노출)

import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, normalize, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { sanitize, stripFences, SqlError } from './db/sqlguard.js'
import { createBackend } from './db/backends.js'
import { toolSpecs, executeTool, ToolError } from './db/tools.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST = join(__dirname, 'dist')

// .env 로드 — dotenv 없이 직접 파싱(추가 의존성 방지). 배포 플랫폼의 env 주입값이 우선.
function loadEnvFile() {
  const out = {}
  const p = join(__dirname, '.env')
  if (!existsSync(p)) return out
  for (const line of readFileSync(p, 'utf-8').split('\n')) {
    const s = line.trim()
    if (!s || s.startsWith('#')) continue
    const eq = s.indexOf('=')
    if (eq === -1) continue
    out[s.slice(0, eq).trim()] = s.slice(eq + 1).trim()
  }
  return out
}
const env = { ...loadEnvFile(), ...process.env } // 플랫폼 주입(process.env)이 .env 를 덮는다

const PORT = Number(env.PORT) || 5500
const LLM_TARGET = (env.VITE_LLM_PROXY_TARGET || 'http://apigw.samsungds.net:8000').replace(/\/+$/, '')
const LLM_TICKET = env.LLM_TICKET || env.VITE_LLM_TICKET || ''
const BODY_LIMIT = 64 * 1024 // /db 본문 상한(64KB)

// ---------------------------------------------------------------- 공통 유틸
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(body)
}

function readBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        reject(new Error('요청 본문이 너무 큽니다.'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

async function readJsonBody(req) {
  const buf = await readBody(req)
  try {
    return JSON.parse(buf.toString('utf-8') || '{}')
  } catch {
    throw new Error('본문을 JSON 으로 해석하지 못했습니다.')
  }
}

// ---------------------------------------------------------------- /db/* (plugin.js 이식)
let backendPromise = null
const getBackend = () => {
  if (!backendPromise) {
    backendPromise = createBackend(env).catch((err) => {
      backendPromise = null // 실패 시 다음 요청에서 재시도
      throw err
    })
  }
  return backendPromise
}

async function handleDb(req, res, url) {
  // url 은 '/db/...' 로 정규화되어 들어온다 (쿼리스트링 제거됨).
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
      // SQL 가드 스위치: DB_GUARD=off 면 검증 없이 실행(개발용). 사내 실DB 는 반드시 on(기본).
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

// ---------------------------------------------------------------- /api/* → LLM 게이트웨이
async function handleApi(req, res, url, search) {
  // '/api/foo' → '{LLM_TARGET}/foo' 로 중계. 헤더는 통과시키되 hop-by-hop 계열은 제거.
  const targetUrl = `${LLM_TARGET}${url.replace(/^\/api/, '')}${search}`
  const headers = {}
  for (const [k, v] of Object.entries(req.headers)) {
    const lk = k.toLowerCase()
    if (['host', 'connection', 'content-length', 'accept-encoding'].includes(lk)) continue
    headers[k] = v
  }
  // 브라우저가 티켓을 안 보냈고 서버 env 에 있으면 서버가 주입 (티켓 비노출 운영).
  if (!headers['x-dep-ticket'] && LLM_TICKET) headers['x-dep-ticket'] = LLM_TICKET

  let body
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    body = await readBody(req, 10 * 1024 * 1024) // LLM 요청은 넉넉히 10MB
  }

  try {
    const upstream = await fetch(targetUrl, { method: req.method, headers, body })
    res.statusCode = upstream.status
    upstream.headers.forEach((v, k) => {
      const lk = k.toLowerCase()
      if (['content-encoding', 'transfer-encoding', 'content-length', 'connection'].includes(lk)) return
      res.setHeader(k, v)
    })
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.end(buf)
  } catch (err) {
    sendJson(res, 502, { ok: false, error: `LLM 게이트웨이 중계 실패: ${err.message}` })
  }
}

// ---------------------------------------------------------------- 정적 서빙 (dist/)
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
}

function handleStatic(req, res, pathname) {
  if (!existsSync(DIST)) {
    return sendJson(res, 503, { ok: false, error: 'dist/ 가 없습니다. npm run build 를 먼저 실행하세요.' })
  }
  // 프록시 접두어가 붙어 있으면 dist 내 실제 파일 기준으로 끝에서부터 맞춰본다.
  // 예: /proxy/5500/assets/index-xxx.js → assets/index-xxx.js
  let rel = decodeURIComponent(pathname)
  const parts = rel.split('/').filter(Boolean)
  // 뒤에서부터 경로를 늘려가며 dist 에 존재하는 첫 파일을 찾는다.
  let filePath = null
  for (let i = 0; i < parts.length; i++) {
    const candidate = normalize(join(DIST, ...parts.slice(i)))
    if (!candidate.startsWith(DIST)) continue // 경로 탈출 방지
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      filePath = candidate
      break
    }
  }
  if (!filePath) filePath = join(DIST, 'index.html') // SPA 폴백

  try {
    const data = readFileSync(filePath)
    res.statusCode = 200
    res.setHeader('Content-Type', MIME[extname(filePath).toLowerCase()] || 'application/octet-stream')
    res.end(data)
  } catch (err) {
    sendJson(res, 500, { ok: false, error: `정적 파일 읽기 실패: ${err.message}` })
  }
}

// ---------------------------------------------------------------- 서버
const server = createServer(async (req, res) => {
  const raw = req.url || '/'
  const qIdx = raw.indexOf('?')
  const pathname = qIdx === -1 ? raw : raw.slice(0, qIdx)
  const search = qIdx === -1 ? '' : raw.slice(qIdx)

  // 프록시 접두어(/absproxy/5500 등)가 붙어 있어도 /db/, /api/ 위치로 정규화.
  const dbIdx = pathname.indexOf('/db/')
  if (dbIdx !== -1) return handleDb(req, res, pathname.slice(dbIdx))

  const apiIdx = pathname.indexOf('/api/')
  if (apiIdx !== -1) return handleApi(req, res, pathname.slice(apiIdx), search)

  return handleStatic(req, res, pathname)
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[packagenie] backend listening on http://0.0.0.0:${PORT}`)
  console.log(`[packagenie] LLM target: ${LLM_TARGET}`)
  console.log(`[packagenie] dist: ${existsSync(DIST) ? 'found' : 'NOT FOUND (npm run build 필요)'}`)
})
