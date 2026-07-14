// 데이터 조회 클라이언트 — NL→SQL 은 프론트에서, 실행은 dev 서버 미들웨어(/db/*)에서.
//
// 흐름: ① /db/schema 로 스키마·방언 조회 → ② LLM 으로 SELECT 생성(실패 시 원인 주고 1회 재시도)
//       → ③ /db/query 로 실행(서버 측 sqlguard 검증) → ④ 결과 + 권장 차트 스펙 반환.
// DB 결과 행은 모델에 보내지 않는다(보안). 반환: { sql, columns, rows, row_count, chart }

import { chatCompletion, withBase } from './llm.js'

const SCHEMA_TTL_MS = 60 * 1000
let schemaCache = null
let schemaCachedAt = 0

export async function fetchJson(url, options = {}) {
  let res
  try {
    res = await fetch(withBase(url), options)
  } catch (err) {
    throw new Error('데이터 조회 서버에 연결하지 못했습니다. npm run dev 가 실행 중인지 확인하세요.', {
      cause: err,
    })
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    throw new Error((data && data.error) || `데이터 조회 서버 오류 (HTTP ${res.status}).`)
  }
  return data
}

async function getSchema(signal) {
  const now = Date.now()
  if (schemaCache && now - schemaCachedAt < SCHEMA_TTL_MS) return schemaCache
  const data = await fetchJson('/db/schema', { signal })
  if (!data.ok) throw new Error(data.error || '스키마 조회에 실패했습니다.')
  schemaCache = data
  schemaCachedAt = now
  return data
}

function sqlSystemPrompt(dialect) {
  return (
    `너는 ${dialect} 전용 SQL 생성기다. 주어진 스키마와 한국어 질문을 보고, ` +
    "질문에 답하는 '읽기 전용 SELECT 문 하나'만 출력한다. " +
    `${dialect} 문법과 날짜/집계 함수만 사용한다. ` +
    '설명·주석·마크다운(```)·세미콜론 없이 SQL 문자열만 출력한다. ' +
    '반드시 주어진 테이블과 컬럼만 사용한다. ' +
    "스키마에 '가능한 값'이 주어진 컬럼은 값을 지어내지 말고 그 목록의 값(언어·표기 그대로)만 WHERE 등에 사용한다."
  )
}

async function generateSql({ dialect, schema, question, fixHint, signal }) {
  let user = `[스키마]\n${schema}\n\n[질문]\n${question}`
  if (fixHint) {
    user += `\n\n[직전 시도가 실패했다. 원인]\n${fixHint}\n다시 올바른 SELECT 만 출력하라.`
  }
  const { content } = await chatCompletion(
    [
      { role: 'system', content: sqlSystemPrompt(dialect) },
      { role: 'user', content: user },
    ],
    { temperature: 0, signal },
  )
  return content.trim()
}

// 결과 형태로 권장 차트 스펙 판단 — 2열(라벨+숫자)일 때만.
// 첫 열이 날짜면 라인(추세), 아니면 막대(비교).
const DATE_RE = /^\d{4}-\d{2}-\d{2}/
export function recommendChart(columns, rows) {
  if (
    columns.length === 2 &&
    rows.length &&
    rows.every((r) => typeof r[1] === 'number' && Number.isFinite(r[1]))
  ) {
    const isDate = rows.every((r) => typeof r[0] === 'string' && DATE_RE.test(r[0]))
    return { type: isDate ? 'line' : 'bar', x: columns[0], y: columns[1] }
  }
  return { type: 'none' }
}

export async function dbAsk(question, { signal } = {}) {
  const q = (question || '').trim()
  if (!q) throw new Error('질문이 비어 있습니다.')

  const { dialect, schema } = await getSchema(signal)

  // SQL 생성 → 실행. 실패하면 원인을 주고 한 번 재시도.
  let fixHint = ''
  let result = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const sql = await generateSql({ dialect, schema, question: q, fixHint, signal })
    const data = await fetchJson('/db/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql }),
      signal,
    })
    if (data.ok) {
      result = data
      break
    }
    fixHint = data.error || '알 수 없는 오류'
    if (attempt === 1) throw new Error(`조회 실패: ${fixHint}`)
  }

  return { ...result, chart: recommendChart(result.columns, result.rows) }
}
