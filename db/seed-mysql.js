// 실험용 MySQL 시드 스크립트 — 회사와 똑같은 방식(IP/포트로 MySQL 접속)으로 개발하기 위한 준비.
//
// 하는 일: .env 의 DB_HOST/PORT/USER/PASSWORD/NAME 으로 접속해
//          rpa_eccml(사내 테이블과 같은 구조) + 데모 4개 테이블을 생성하고 더미 데이터를 적재한다.
//
// 실행:
//   1) MySQL 설치·DB 생성 (HANDOFF.md 5장 참고)
//   2) .env 에 DB_BACKEND=mysql 및 접속정보 입력 (시드는 쓰기 권한 계정 필요)
//   3) npm run seed
//
// 주의: 기존 동명 테이블은 DROP 후 재생성한다. 실험용 DB 에서만 사용할 것.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import mysql from 'mysql2/promise'
import { generateData, generateRpaEccml, INSERTS } from './seedData.js'

// ---- .env 로더 (외부 의존성 없이 최소 구현) ----
function loadEnv() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const envPath = path.join(here, '..', '.env')
  const out = {}
  try {
    for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
      const s = line.trim()
      if (!s || s.startsWith('#')) continue
      const i = s.indexOf('=')
      if (i < 0) continue
      out[s.slice(0, i).trim()] = s.slice(i + 1).trim()
    }
  } catch {
    console.error('.env 파일을 찾지 못했습니다. 프로젝트 루트에 .env 를 만들어 주세요.')
    process.exit(1)
  }
  return out
}

// ---- MySQL DDL ----
const DDL_MYSQL = {
  rpa_eccml:
    `CREATE TABLE rpa_eccml (
      id INT AUTO_INCREMENT PRIMARY KEY,
      CHECKSTARTDATE DATE NOT NULL,
      WEEK INT NOT NULL,
      WONUM VARCHAR(20) NOT NULL,
      LINE VARCHAR(10) NOT NULL,
      SUB_LINE VARCHAR(10) NOT NULL,
      CHEMICALSFLOOR VARCHAR(10) NOT NULL,
      AREA VARCHAR(20) NOT NULL,
      BAY VARCHAR(10) NOT NULL,
      ASSET VARCHAR(20) NOT NULL,
      CHECKBY VARCHAR(30) NOT NULL,
      NNONE INT NOT NULL,
      COMP INT NOT NULL,
      ALLCHECK INT NOT NULL,
      NA INT NOT NULL,
      CHECKYN VARCHAR(1) NOT NULL,
      COMPYN VARCHAR(1) NOT NULL,
      MOBILE_YN VARCHAR(1) NOT NULL,
      LASTUPDATE DATETIME NOT NULL
    )`,
  equipment_log:
    'CREATE TABLE equipment_log (id INT AUTO_INCREMENT PRIMARY KEY, equipment_id VARCHAR(20) NOT NULL, ' +
    'metric VARCHAR(20) NOT NULL, value DOUBLE NOT NULL, ts DATE NOT NULL)',
  yield_log:
    'CREATE TABLE yield_log (id INT AUTO_INCREMENT PRIMARY KEY, line VARCHAR(10) NOT NULL, product VARCHAR(20) NOT NULL, ' +
    'yield_pct DOUBLE NOT NULL, date DATE NOT NULL)',
  defect_log:
    'CREATE TABLE defect_log (id INT AUTO_INCREMENT PRIMARY KEY, line VARCHAR(10) NOT NULL, product VARCHAR(20) NOT NULL, ' +
    'defect_type VARCHAR(20) NOT NULL, count INT NOT NULL, date DATE NOT NULL)',
  maintenance_log:
    'CREATE TABLE maintenance_log (id INT AUTO_INCREMENT PRIMARY KEY, equipment_id VARCHAR(20) NOT NULL, ' +
    'action VARCHAR(20) NOT NULL, engineer VARCHAR(30) NOT NULL, ts DATETIME NOT NULL)',
}

const INSERT_RPA =
  'INSERT INTO rpa_eccml (CHECKSTARTDATE, WEEK, WONUM, LINE, SUB_LINE, CHEMICALSFLOOR, AREA, BAY, ASSET, CHECKBY, ' +
  'NNONE, COMP, ALLCHECK, NA, CHECKYN, COMPYN, MOBILE_YN, LASTUPDATE) VALUES ?'

async function main() {
  const env = loadEnv()
  const cfg = {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || '',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || '',
    multipleStatements: false,
  }
  if (!cfg.user || !cfg.database) {
    console.error('.env 의 DB_USER / DB_NAME 을 확인하세요. (예: HANDOFF.md 5장)')
    process.exit(1)
  }

  console.log(`MySQL 접속: ${cfg.host}:${cfg.port} / DB=${cfg.database}`)
  const conn = await mysql.createConnection(cfg)

  const bulk = (rows) => [rows] // VALUES ? 벌크 바인딩

  try {
    // 테이블 재생성
    for (const [table, ddl] of Object.entries(DDL_MYSQL)) {
      await conn.query(`DROP TABLE IF EXISTS \`${table}\``)
      await conn.query(ddl)
      console.log(`테이블 생성: ${table}`)
    }

    // rpa_eccml
    const rpa = generateRpaEccml()
    await conn.query(INSERT_RPA, bulk(rpa))
    console.log(`rpa_eccml 적재: ${rpa.length}행`)

    // 데모 4개 테이블
    const data = generateData()
    for (const [table, rows] of Object.entries(data)) {
      const cols = INSERTS[table].match(/\(([^)]+)\)/)[1] // 컬럼 목록 재사용
      await conn.query(`INSERT INTO \`${table}\` (${cols}) VALUES ?`, bulk(rows))
      console.log(`${table} 적재: ${rows.length}행`)
    }

    console.log('\n완료. .env 확인사항:')
    console.log('  DB_BACKEND=mysql')
    console.log('  DB_ALLOWED_TABLES=rpa_eccml,equipment_log,yield_log,defect_log,maintenance_log')
    console.log('이후 npm run dev 재시작.')
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error(`시드 실패: ${err.message}`)
  process.exit(1)
})
