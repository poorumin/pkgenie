// SQL 안전 가드 (Node 미들웨어 측 — server/sqlguard.py 포팅).
//
// 모델이 생성해 브라우저가 보낸 SQL 을 실행 전에 검증한다.
// 브라우저 쪽 검증은 우회될 수 있으므로 반드시 이 서버 측 가드를 거친다.
//  - 단일 문장만 허용(세미콜론으로 여러 문장 금지)
//  - SELECT(또는 WITH ... SELECT) 로만 시작
//  - 쓰기/DDL 키워드 차단
//  - 자동 LIMIT 부여(없으면)
// 추가로 DB 계정 자체를 읽기전용(SELECT 권한만)으로 두어 이중 안전장치가 된다.

const BLOCKED = [
  'insert', 'update', 'delete', 'drop', 'alter', 'create', 'replace',
  'truncate', 'attach', 'detach', 'pragma', 'vacuum', 'reindex',
  'grant', 'revoke', 'commit', 'rollback', 'begin',
  'load_file', 'outfile', 'dumpfile', 'sleep', 'benchmark',
]

export const DEFAULT_LIMIT = 200

export class SqlError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SqlError'
  }
}

// 모델이 ```sql ... ``` 로 감싸 보낼 때 코드펜스를 제거.
export function stripFences(sql) {
  let s = sql.trim()
  if (s.startsWith('```')) {
    s = s.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '')
  }
  return s.trim()
}

// 검증 후 실행 가능한 안전한 SQL 문자열을 반환. 위반 시 SqlError.
export function sanitize(sql) {
  if (!sql || !String(sql).trim()) {
    throw new SqlError('빈 SQL 입니다.')
  }

  let s = stripFences(String(sql)).trim().replace(/;+\s*$/, '').trim()

  // 여러 문장 금지 (내부 세미콜론 존재 시)
  if (s.includes(';')) {
    throw new SqlError('여러 문장은 허용되지 않습니다(단일 SELECT만).')
  }

  const lowered = s.toLowerCase()

  // SELECT 또는 WITH...SELECT 로 시작
  if (!(lowered.startsWith('select') || lowered.startsWith('with'))) {
    throw new SqlError('읽기 전용 SELECT 문만 허용됩니다.')
  }

  // 위험 키워드 차단(단어 경계)
  for (const kw of BLOCKED) {
    if (new RegExp(`\\b${kw}\\b`).test(lowered)) {
      throw new SqlError(`허용되지 않는 키워드가 포함되어 있습니다: ${kw}`)
    }
  }

  // WITH 사용 시 반드시 SELECT 를 포함해야 함
  if (lowered.startsWith('with') && !lowered.includes('select')) {
    throw new SqlError('WITH 절에는 SELECT 가 필요합니다.')
  }

  // 자동 LIMIT
  if (!/\blimit\b/.test(lowered)) {
    s = `${s}\nLIMIT ${DEFAULT_LIMIT}`
  }

  return s
}
