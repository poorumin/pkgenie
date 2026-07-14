// 패키지니 모델 호출 계층 (GPT-OSS-120B, OpenAI 호환 /v1/chat/completions)
//
// 사내 게이트웨이(ticket) 전용. 요청 헤더에 x-dep-ticket + Send-System_Name/User-Id/User-Type 를 붙인다.
// 엔드포인트·티켓·모델명은 .env(VITE_*)로 분리하며 .env 는 git에 커밋되지 않는다.
// (사외 실험용 bearer/proxy 경로는 사내 반입 시 제거됨 — 이 파일은 사내 호출만 수행한다.)
// 현재는 비스트리밍(Accept: application/json)만 지원.

const cfg = {
  baseUrl: import.meta.env.VITE_LLM_BASE_URL ?? '/api',
  path: import.meta.env.VITE_LLM_PATH ?? '/gpt-oss-playground/1/v1/chat/completions',
  model: import.meta.env.VITE_LLM_MODEL ?? 'gpt-oss-120b',
  // 사내 게이트웨이 자격/식별 값
  ticket: import.meta.env.VITE_LLM_TICKET ?? '',
  systemName: import.meta.env.VITE_LLM_SYSTEM_NAME ?? 'playground',
  userId: import.meta.env.VITE_LLM_USER_ID ?? 'username',
  userType: import.meta.env.VITE_LLM_USER_TYPE ?? ' ',
}

// 호출 실패를 한 종류의 에러로 정규화한다. UI가 message를 그대로 보여줄 수 있게.
export class LlmError extends Error {
  constructor(message, { status = null, cause = null } = {}) {
    super(message)
    this.name = 'LlmError'
    this.status = status
    this.cause = cause
  }
}

// 프록시 하위경로(/proxy/5500/) 뒤에서도 동작하도록, 절대경로(/api, /db)를
// 현재 페이지(document.baseURI) 기준 상대 URL 로 변환한다. vite base:'./' 와 짝을 이룬다.
// 전체 URL(http...)이면 그대로 둔다.
export function withBase(u) {
  if (/^https?:\/\//i.test(u)) return u
  if (typeof document === 'undefined') return u
  return new URL(String(u).replace(/^\/+/, ''), document.baseURI).href
}

function endpointUrl() {
  // baseUrl이 전체 URL(http...)이면 그대로, /api 같은 상대경로면 프록시 접두어에 맞춰 결합.
  const base = cfg.baseUrl.replace(/\/+$/, '')
  const path = cfg.path.startsWith('/') ? cfg.path : `/${cfg.path}`
  return withBase(`${base}${path}`)
}

function requestId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  // 구형 환경 폴백
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

// 사내 게이트웨이 헤더.
function buildHeaders() {
  return {
    'completion-Msg-Id': requestId(),
    Accept: 'application/json',
    'Content-Type': 'application/json',
    // 티켓이 로컬 .env 에 있으면 브라우저가 보내고, 없으면 server.js 가 서버 env 로 주입.
    ...(cfg.ticket ? { 'x-dep-ticket': cfg.ticket } : {}),
    'Send-System_Name': cfg.systemName,
    'User-Id': cfg.userId,
    'User-Type': cfg.userType,
  }
}


// messages: [{ role: 'system'|'user'|'assistant', content: string }, ...]
// options: { temperature, top_p, max_tokens, signal, timeoutMs, ...extraBody }
// 반환: { content, toolCalls, raw }  — content는 어시스턴트 답변 문자열, raw는 원본 응답.
export async function chatCompletion(messages, options = {}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new LlmError('messages는 비어 있지 않은 배열이어야 합니다.')
  }
  for (const m of messages) {
    if (!m || typeof m.role !== 'string' || typeof m.content !== 'string') {
      throw new LlmError('각 message는 { role: string, content: string } 형태여야 합니다.')
    }
  }

  const {
    temperature,
    top_p,
    max_tokens,
    signal: externalSignal,
    timeoutMs = 60000,
    ...extraBody
  } = options

  const payload = {
    model: cfg.model,
    messages,
    stream: false,
    ...(temperature !== undefined ? { temperature } : {}),
    ...(top_p !== undefined ? { top_p } : {}),
    ...(max_tokens !== undefined ? { max_tokens } : {}),
    ...extraBody,
  }

  // 타임아웃 + 외부 취소 신호를 함께 처리.
  const timeoutCtl = new AbortController()
  const timer = setTimeout(() => timeoutCtl.abort(), timeoutMs)
  const onExternalAbort = () => timeoutCtl.abort()
  if (externalSignal) {
    if (externalSignal.aborted) timeoutCtl.abort()
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  let res
  try {
    res = await fetch(endpointUrl(), {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
      signal: timeoutCtl.signal,
    })
  } catch (err) {
    if (timeoutCtl.signal.aborted) {
      const aborted = externalSignal && externalSignal.aborted
      throw new LlmError(aborted ? '요청이 취소되었습니다.' : `요청이 시간 초과되었습니다(${timeoutMs}ms).`, { cause: err })
    }
    throw new LlmError('네트워크 오류로 모델에 연결하지 못했습니다. 엔드포인트/프록시 설정을 확인하세요.', { cause: err })
  } finally {
    clearTimeout(timer)
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort)
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new LlmError(`모델 서버 오류 (HTTP ${res.status}). ${body.slice(0, 300)}`.trim(), { status: res.status })
  }

  let data
  try {
    data = await res.json()
  } catch (err) {
    throw new LlmError('응답을 JSON으로 해석하지 못했습니다.', { cause: err })
  }

  const msg = data?.choices?.[0]?.message
  const content = typeof msg?.content === 'string' ? msg.content : ''
  // tool-calling: options 로 tools 를 넘기면 모델이 함수 호출을 선택할 수 있다.
  const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : []
  if (!content && toolCalls.length === 0) {
    throw new LlmError('응답에서 답변 내용을 찾지 못했습니다(content/tool_calls 없음).', { cause: data })
  }

  return { content, toolCalls, raw: data }
}

export const llmConfig = cfg
