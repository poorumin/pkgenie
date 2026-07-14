// 함수(tool) 레지스트리 — "모델은 선택만, 실행은 미들웨어가, 결과는 무가공 반환".
//
// 흐름: 프론트가 /db/tools 로 함수 목록을 받아 모델에 전달 → 모델이 tool_call 로 함수·인자 선택
//       → 프론트가 /db/tool 로 실행 요청 → 여기 정의된 SQL 템플릿 실행(파라미터 바인딩)
//       → {columns, rows} 그대로 프론트에 반환(모델에 결과를 보내지 않음 — 보안·무가공 원칙).
//
// 새 함수 추가: TOOLS 배열에 항목 하나만 추가하면 해당 카테고리 모드에 자동 노출된다.
//   { name, categories, description, parameters(JSON Schema), build(args, dialect) -> {sql, params} }
// 안전: SQL 은 여기 템플릿만 실행되고(모델·사용자 입력이 SQL 문자열이 되지 않음),
//       문자열 인자는 전부 ? 바인딩, 숫자 인자는 intArg 로 정수 강제.

const MAX_DAYS = 365

class ToolError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolError'
  }
}
export { ToolError }

function intArg(v, def, min, max) {
  const n = Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : def
  return Math.min(Math.max(n, min), max)
}

// 최근 N일 조건 (방언별 날짜 함수 차이). days 는 검증된 정수만 들어온다.
function sinceExpr(dialect, days, col) {
  if (dialect === 'MySQL') return `${col} >= DATE_SUB(CURDATE(), INTERVAL ${days} DAY)`
  return `${col} >= date('now', '-${days} day')`
}

// 한글 별칭 안전 인용 (MySQL=백틱, SQLite=쌍따옴표)
const q = (dialect, s) => (dialect === 'MySQL' ? `\`${s}\`` : `"${s}"`)

export const TOOLS = [
  {
    name: 'equipment_metric_daily',
    categories: ['설비 효율', 'FDC 분석'],
    description:
      '설비 지표(가동률/온도/압력/알람수)의 일별 평균 추세를 조회한다. equipment_id 를 주면 특정 설비, 생략하면 전체 설비 평균. 추세·변화 질문에 사용.',
    parameters: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['가동률', '온도', '압력', '알람수'], description: '조회할 지표' },
        equipment_id: { type: 'string', description: '설비 ID (예: EQ001). 생략 가능.' },
        days: { type: 'integer', description: '최근 N일 (기본 30)' },
      },
      required: ['metric'],
    },
    build({ metric, equipment_id, days }, dialect) {
      const d = intArg(days, 30, 1, MAX_DAYS)
      const params = [String(metric)]
      let where = `metric = ? AND ${sinceExpr(dialect, d, 'ts')}`
      if (equipment_id) {
        where += ' AND equipment_id = ?'
        params.push(String(equipment_id))
      }
      const val = q(dialect, `평균 ${metric}`)
      return {
        sql: `SELECT ts AS ${q(dialect, '날짜')}, ROUND(AVG(value), 2) AS ${val} FROM equipment_log WHERE ${where} GROUP BY ts ORDER BY ts LIMIT 400`,
        params,
      }
    },
  },
  {
    name: 'equipment_metric_summary',
    categories: ['설비 효율', 'FDC 분석'],
    description:
      '설비별 지표 요약(평균/최소/최대)을 조회한다. 설비 간 비교, "어느 설비가 높나/낮나/많나" 질문에 사용.',
    parameters: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['가동률', '온도', '압력', '알람수'], description: '조회할 지표' },
        days: { type: 'integer', description: '최근 N일 (기본 30)' },
      },
      required: ['metric'],
    },
    build({ metric, days }, dialect) {
      const d = intArg(days, 30, 1, MAX_DAYS)
      return {
        sql:
          `SELECT equipment_id AS ${q(dialect, '설비')}, ROUND(AVG(value), 2) AS ${q(dialect, '평균')}, ` +
          `ROUND(MIN(value), 2) AS ${q(dialect, '최소')}, ROUND(MAX(value), 2) AS ${q(dialect, '최대')} ` +
          `FROM equipment_log WHERE metric = ? AND ${sinceExpr(dialect, d, 'ts')} ` +
          'GROUP BY equipment_id ORDER BY 2 DESC LIMIT 100',
        params: [String(metric)],
      }
    },
  },
  {
    name: 'yield_trend',
    categories: ['수율 분석'],
    description: '일별 평균 수율(%) 추세를 조회한다. line/product 로 좁힐 수 있다. 수율 추세·변화 질문에 사용.',
    parameters: {
      type: 'object',
      properties: {
        line: { type: 'string', enum: ['L1', 'L2', 'L3', 'L4'], description: '라인 (생략 가능)' },
        product: { type: 'string', enum: ['BGA', 'QFN', 'LGA', 'FCBGA'], description: '제품 (생략 가능)' },
        days: { type: 'integer', description: '최근 N일 (기본 30)' },
      },
    },
    build({ line, product, days }, dialect) {
      const d = intArg(days, 30, 1, MAX_DAYS)
      const params = []
      let where = sinceExpr(dialect, d, 'date')
      if (line) {
        where += ' AND line = ?'
        params.push(String(line))
      }
      if (product) {
        where += ' AND product = ?'
        params.push(String(product))
      }
      return {
        sql: `SELECT date AS ${q(dialect, '날짜')}, ROUND(AVG(yield_pct), 2) AS ${q(dialect, '평균 수율(%)')} FROM yield_log WHERE ${where} GROUP BY date ORDER BY date LIMIT 400`,
        params,
      }
    },
  },
  {
    name: 'yield_by_group',
    categories: ['수율 분석'],
    description: '라인별 또는 제품별 평균 수율(%)을 비교한다. "라인별/제품별 수율" 같은 비교 질문에 사용.',
    parameters: {
      type: 'object',
      properties: {
        group_by: { type: 'string', enum: ['line', 'product'], description: '집계 기준' },
        days: { type: 'integer', description: '최근 N일 (기본 30)' },
      },
      required: ['group_by'],
    },
    build({ group_by, days }, dialect) {
      const col = { line: 'line', product: 'product' }[group_by]
      if (!col) throw new ToolError(`group_by 는 line 또는 product 만 가능합니다: ${group_by}`)
      const d = intArg(days, 30, 1, MAX_DAYS)
      const label = q(dialect, group_by === 'line' ? '라인' : '제품')
      return {
        sql: `SELECT ${col} AS ${label}, ROUND(AVG(yield_pct), 2) AS ${q(dialect, '평균 수율(%)')} FROM yield_log WHERE ${sinceExpr(dialect, d, 'date')} GROUP BY ${col} ORDER BY 2 DESC LIMIT 100`,
        params: [],
      }
    },
  },
  {
    name: 'defect_summary',
    categories: ['수율 분석', 'FDC 분석'],
    description: '불량 유형별 발생 건수 합계를 조회한다. line/product 로 좁힐 수 있다. 불량·결함 질문에 사용.',
    parameters: {
      type: 'object',
      properties: {
        line: { type: 'string', enum: ['L1', 'L2', 'L3', 'L4'], description: '라인 (생략 가능)' },
        product: { type: 'string', enum: ['BGA', 'QFN', 'LGA', 'FCBGA'], description: '제품 (생략 가능)' },
        days: { type: 'integer', description: '최근 N일 (기본 30)' },
      },
    },
    build({ line, product, days }, dialect) {
      const d = intArg(days, 30, 1, MAX_DAYS)
      const params = []
      let where = sinceExpr(dialect, d, 'date')
      if (line) {
        where += ' AND line = ?'
        params.push(String(line))
      }
      if (product) {
        where += ' AND product = ?'
        params.push(String(product))
      }
      return {
        sql: `SELECT defect_type AS ${q(dialect, '불량 유형')}, SUM(count) AS ${q(dialect, '건수')} FROM defect_log WHERE ${where} GROUP BY defect_type ORDER BY 2 DESC LIMIT 100`,
        params,
      }
    },
  },
  {
    name: 'maintenance_history',
    categories: ['설비 효율', 'FDC 분석'],
    description: '설비 정비 이력(일시/설비/조치/담당)을 최신순으로 조회한다. 정비·수리·점검 질문에 사용.',
    parameters: {
      type: 'object',
      properties: {
        equipment_id: { type: 'string', description: '설비 ID (예: EQ001). 생략하면 전체.' },
        days: { type: 'integer', description: '최근 N일 (기본 30)' },
      },
    },
    build({ equipment_id, days }, dialect) {
      const d = intArg(days, 30, 1, MAX_DAYS)
      const params = []
      let where = sinceExpr(dialect, d, 'ts')
      if (equipment_id) {
        where += ' AND equipment_id = ?'
        params.push(String(equipment_id))
      }
      return {
        sql: `SELECT ts AS ${q(dialect, '일시')}, equipment_id AS ${q(dialect, '설비')}, action AS ${q(dialect, '조치')}, engineer AS ${q(dialect, '담당')} FROM maintenance_log WHERE ${where} ORDER BY ts DESC LIMIT 100`,
        params,
      }
    },
  },
  // 공정 레시피: demo 데이터에 레시피 테이블이 없어 아직 함수 없음(일반 채팅으로 동작).
  // 실DB 연결 시 위 형식대로 항목을 추가하면 된다.
]

// OpenAI 호환 tools 스펙으로 변환. category 를 주면 해당 모드 함수만.
export function toolSpecs(category) {
  const list = category ? TOOLS.filter((t) => t.categories.includes(category)) : TOOLS
  return list.map(({ name, description, parameters }) => ({
    type: 'function',
    function: { name, description, parameters },
  }))
}

// 함수 실행: 이름·인자 검증 → SQL 템플릿 생성 → 백엔드 실행.
export async function executeTool(name, args, backend) {
  const tool = TOOLS.find((t) => t.name === name)
  if (!tool) throw new ToolError(`알 수 없는 함수: ${name}`)
  const { sql, params } = tool.build(args || {}, backend.dialect)
  const { columns, rows } = await backend.runSelect(sql, params)
  return { tool: name, sql, columns, rows }
}
