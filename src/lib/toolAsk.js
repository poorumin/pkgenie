// 모드별 tool-calling 클라이언트 — "모델은 함수 선택만, 실행은 미들웨어, 결과는 무가공 표시".
//
// 흐름: ① /db/tools?category=... 로 함수 목록 조회 → ② 모델에 질문+함수 목록 전달
//       → ③-a 모델이 함수를 고르면 /db/tool 로 실행 → 결과(표·차트)를 그대로 렌더
//       → ③-b 일반 질문이면 함수 없이 텍스트 답변.
// 함수 실행 결과는 모델에 다시 보내지 않는다(무가공·보안 원칙).
//
// 반환: { content } (텍스트 답변) 또는 { content:'', data:{tool, sql, columns, rows, rowCount, chart} }

import { chatCompletion } from './llm.js'
import { fetchJson, recommendChart } from './dbAsk.js'

// tool-calling 을 쓰는 모드 (통합=일반 채팅, 데이터 조회=NL→SQL 은 별도 경로)
export const TOOL_CATEGORIES = ['설비 효율', 'FDC 분석', '수율 분석', '공정 레시피']

const TOOLS_TTL_MS = 60 * 1000
const toolsCache = new Map() // category -> { tools, at }

async function getTools(category, signal) {
  const hit = toolsCache.get(category)
  if (hit && Date.now() - hit.at < TOOLS_TTL_MS) return hit.tools
  const data = await fetchJson(`/db/tools?category=${encodeURIComponent(category)}`, { signal })
  if (!data.ok) throw new Error(data.error || '함수 목록 조회에 실패했습니다.')
  toolsCache.set(category, { tools: data.tools, at: Date.now() })
  return data.tools
}

function toolSystemPrompt(basePrompt) {
  return (
    basePrompt +
    ' 데이터에 대한 질문이면 제공된 함수(tools) 중 가장 적합한 하나를 호출하라.' +
    ' 함수 결과는 사용자에게 표와 차트로 직접 표시되므로 네가 결과를 요약하거나 설명할 필요 없다.' +
    ' 데이터와 무관한 일반 질문은 함수를 호출하지 말고 한국어로 간결하게 답하라.' +
    ' 함수 인자를 지어내지 말고 enum 에 있는 값만 사용하라.'
  )
}

// messages: 이전 대화(텍스트만) 배열 [{role, content}], question: 이번 질문.
export async function toolAsk(question, { category, systemPrompt, history = [], signal } = {}) {
  const tools = await getTools(category, signal)

  const messages = [
    { role: 'system', content: tools.length ? toolSystemPrompt(systemPrompt) : systemPrompt },
    ...history.filter((m) => m.content), // 표/차트 메시지(content='')는 문맥에서 제외
    { role: 'user', content: question },
  ]

  const { content, toolCalls } = await chatCompletion(messages, {
    temperature: 0.2,
    signal,
    ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
  })

  // 함수 미선택 → 일반 텍스트 답변
  if (!toolCalls.length) return { content }

  const call = toolCalls[0]
  let args = {}
  try {
    args = JSON.parse(call.function?.arguments || '{}')
  } catch {
    args = {}
  }

  const data = await fetchJson('/db/tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: call.function?.name, arguments: args }),
    signal,
  })
  if (!data.ok) throw new Error(data.error || '함수 실행에 실패했습니다.')

  return {
    content: '',
    data: {
      tool: data.tool,
      sql: data.sql,
      columns: data.columns,
      rows: data.rows,
      rowCount: data.row_count,
      chart: recommendChart(data.columns, data.rows),
    },
  }
}
