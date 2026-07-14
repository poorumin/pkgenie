// DB 백엔드 — .env 의 DB_BACKEND 로 전환 (server/db.py 포팅).
//   demo  (기본): sql.js(SQLite WASM) 인메모리 DB 를 시드 데이터로 생성. 외부 접속 불필요.
//   mysql       : VM/사내 MySQL 에 접속. 접속정보는 .env(DB_HOST/PORT/USER/PASSWORD/NAME).
//
// 사내 전환은 코드 수정 없이 .env 값만 바꾸면 된다.
// 안전: demo 는 인메모리 사본이라 원본 훼손 여지가 없고, MySQL 은 반드시
//       'SELECT 권한만 가진 읽기전용 계정'을 쓸 것. 여기에 sqlguard 가 더해진다.
//
// 백엔드 공통 인터페이스: { dialect, tables, schemaText(), runSelect(sql) }
//   runSelect(sql) -> { columns: string[], rows: any[][] }

// 스키마의 '가능한 값' 힌트 대상: 고유값이 이 개수 이하인 텍스트 컬럼만.
const HINT_MAX_VALUES = 24
const SCHEMA_CACHE_MS = 10 * 60 * 1000

function parseTables(env) {
  const raw = env.DB_ALLOWED_TABLES || 'equipment_log,yield_log,defect_log,maintenance_log'
  return raw.split(',').map((t) => t.trim()).filter(Boolean)
}

// ---------------------------------------------------------------- demo (sql.js)
async function createDemoBackend(env) {
  const [{ default: initSqlJs }, seed, { createRequire }] = await Promise.all([
    import('sql.js'),
    import('./seedData.js'),
    import('node:module'),
  ])
  const require = createRequire(import.meta.url)
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const SQL = await initSqlJs({ locateFile: () => wasmPath })

  const db = new SQL.Database()
  const data = seed.generateData()
  for (const [table, ddl] of Object.entries(seed.DDL)) {
    db.run(ddl)
    const stmt = db.prepare(seed.INSERTS[table])
    for (const row of data[table]) stmt.run(row)
    stmt.free()
  }

  const tables = parseTables(env)

  function exec(sql, params) {
    const res = db.exec(sql, params)
    if (!res.length) return { columns: [], rows: [] }
    return { columns: res[0].columns, rows: res[0].values }
  }

  function schemaText() {
    const lines = []
    for (const t of tables) {
      const info = exec(`SELECT name, type FROM pragma_table_info('${t}')`)
      if (!info.rows.length) continue
      const cols = info.rows.map(([name, type]) => `${name} ${type}`)
      lines.push(`테이블 ${t}(${cols.join(', ')})`)
      for (const [name, type] of info.rows) {
        if (!/text/i.test(type) || name === 'id') continue
        const cnt = exec(`SELECT COUNT(DISTINCT "${name}") FROM "${t}"`).rows[0][0]
        if (cnt > 0 && cnt <= HINT_MAX_VALUES) {
          const vals = exec(`SELECT DISTINCT "${name}" FROM "${t}" ORDER BY 1 LIMIT ${HINT_MAX_VALUES}`)
          lines.push(`  - ${name} 가능한 값: ${vals.rows.map((r) => r[0]).join(', ')}`)
        }
      }
    }
    return lines.join('\n')
  }

  const cachedSchema = schemaText() // demo 데이터는 불변 → 1회 생성
  return {
    dialect: 'SQLite',
    tables,
    schemaText: async () => cachedSchema,
    runSelect: async (sql, params = []) => exec(sql, params),
  }
}

// ---------------------------------------------------------------- mysql (mysql2)
async function createMysqlBackend(env) {
  const { default: mysql } = await import('mysql2/promise')

  const database = env.DB_NAME || ''
  if (!env.DB_HOST || !env.DB_USER || !database) {
    throw new Error('MySQL 설정이 부족합니다. .env 의 DB_HOST/DB_USER/DB_NAME 을 확인하세요.')
  }

  const pool = mysql.createPool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD || '',
    database,
    connectionLimit: 4,
    connectTimeout: Number(env.DB_TIMEOUT || 30) * 1000,
    // 날짜를 'YYYY-MM-DD' 문자열 그대로 받는다(차트 날짜 판단·JSON 직렬화에 유리).
    dateStrings: true,
    // DECIMAL 을 문자열 대신 숫자로 받는다(차트 숫자 판단에 필요).
    decimalNumbers: true,
  })

  const tables = parseTables(env)
  let schemaCache = null
  let schemaCachedAt = 0

  async function schemaText() {
    const now = Date.now()
    if (schemaCache && now - schemaCachedAt < SCHEMA_CACHE_MS) return schemaCache

    const lines = []
    for (const t of tables) {
      const [cols] = await pool.query(
        'SELECT COLUMN_NAME AS name, DATA_TYPE AS type FROM information_schema.COLUMNS ' +
          'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [database, t],
      )
      if (!cols.length) continue
      lines.push(`테이블 ${t}(${cols.map((c) => `${c.name} ${c.type}`).join(', ')})`)
      for (const c of cols) {
        if (!/char|text|enum/i.test(c.type) || c.name === 'id') continue
        const [[{ cnt }]] = await pool.query(
          `SELECT COUNT(DISTINCT \`${c.name}\`) AS cnt FROM \`${t}\``,
        )
        if (cnt > 0 && cnt <= HINT_MAX_VALUES) {
          const [vals] = await pool.query(
            `SELECT DISTINCT \`${c.name}\` AS v FROM \`${t}\` ORDER BY 1 LIMIT ${HINT_MAX_VALUES}`,
          )
          lines.push(`  - ${c.name} 가능한 값: ${vals.map((r) => r.v).join(', ')}`)
        }
      }
    }
    schemaCache = lines.join('\n')
    schemaCachedAt = now
    return schemaCache
  }

  async function runSelect(sql, params = []) {
    const [rows, fields] = await pool.query({ sql, rowsAsArray: true, values: params })
    return { columns: (fields || []).map((f) => f.name), rows }
  }

  return { dialect: 'MySQL', tables, schemaText, runSelect }
}

// ---------------------------------------------------------------- factory
export async function createBackend(env) {
  const backend = (env.DB_BACKEND || 'demo').toLowerCase()
  if (backend === 'mysql') return createMysqlBackend(env)
  if (backend === 'demo' || backend === 'sqlite') return createDemoBackend(env)
  throw new Error(`알 수 없는 DB_BACKEND: ${backend} (demo | mysql)`)
}
