// 데모(demo 백엔드) 시드 데이터 — server/seed.py 포팅.
// 반도체 패키지 부서 맥락의 4개 테이블. 시드 고정 PRNG 로 매번 같은 데이터가 생성된다.

const EQUIPMENTS = ['EQ001', 'EQ002', 'EQ003', 'EQ004', 'EQ005', 'EQ006']
const METRICS = ['가동률', '온도', '압력', '알람수']
const LINES = ['L1', 'L2', 'L3', 'L4']
const PRODUCTS = ['BGA', 'QFN', 'LGA', 'FCBGA']
const DEFECTS = ['크랙', '보이드', '솔더볼', '딜라미네이션']
const ACTIONS = ['예방정비', '부품교체', '정기점검', '긴급수리']
const ENGINEERS = ['김민수', '이지은', '박철수', '정하늘', '최유리']
const DAYS = 60

// SQLite(sql.js) 용 DDL — demo 모드 전용.
export const DDL = {
  equipment_log:
    'CREATE TABLE equipment_log (id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id TEXT NOT NULL, ' +
    'metric TEXT NOT NULL, value REAL NOT NULL, ts TEXT NOT NULL)',
  yield_log:
    'CREATE TABLE yield_log (id INTEGER PRIMARY KEY AUTOINCREMENT, line TEXT NOT NULL, product TEXT NOT NULL, ' +
    'yield_pct REAL NOT NULL, date TEXT NOT NULL)',
  defect_log:
    'CREATE TABLE defect_log (id INTEGER PRIMARY KEY AUTOINCREMENT, line TEXT NOT NULL, product TEXT NOT NULL, ' +
    'defect_type TEXT NOT NULL, count INTEGER NOT NULL, date TEXT NOT NULL)',
  maintenance_log:
    'CREATE TABLE maintenance_log (id INTEGER PRIMARY KEY AUTOINCREMENT, equipment_id TEXT NOT NULL, ' +
    'action TEXT NOT NULL, engineer TEXT NOT NULL, ts TEXT NOT NULL)',
}

export const INSERTS = {
  equipment_log: 'INSERT INTO equipment_log (equipment_id, metric, value, ts) VALUES (?,?,?,?)',
  yield_log: 'INSERT INTO yield_log (line, product, yield_pct, date) VALUES (?,?,?,?)',
  defect_log: 'INSERT INTO defect_log (line, product, defect_type, count, date) VALUES (?,?,?,?,?)',
  maintenance_log: 'INSERT INTO maintenance_log (equipment_id, action, engineer, ts) VALUES (?,?,?,?)',
}

// 시드 고정 PRNG (mulberry32) — 결과 재현 가능.
function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pad = (n) => String(n).padStart(2, '0')
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// 표준정규 근사 (Box-Muller)
function gauss(rand, mean, std) {
  const u = Math.max(rand(), 1e-9)
  const v = rand()
  return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function generateData() {
  const rand = mulberry32(42)
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  const uniform = (a, b) => a + rand() * (b - a)
  const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits

  const today = new Date()
  const eq = []
  const yl = []
  const df = []
  for (let d = 0; d < DAYS; d++) {
    const day = new Date(today)
    day.setDate(today.getDate() - d)
    const dayS = dateStr(day)
    for (const e of EQUIPMENTS) {
      for (const m of METRICS) {
        let v
        if (m === '가동률') v = round(uniform(70, 99), 1)
        else if (m === '온도') v = round(uniform(20, 80), 1)
        else if (m === '압력') v = round(uniform(1, 5), 2)
        else v = Math.floor(uniform(0, 13))
        eq.push([e, m, v, dayS])
      }
    }
    for (const ln of LINES) {
      for (const p of PRODUCTS) {
        yl.push([ln, p, round(uniform(85, 99.5), 2), dayS])
        for (const dt of DEFECTS) {
          const cnt = Math.max(0, Math.trunc(gauss(rand, 4, 3)))
          if (cnt > 0) df.push([ln, p, dt, cnt, dayS])
        }
      }
    }
  }

  const mt = []
  for (let d = 0; d < DAYS; d++) {
    const t = new Date(today.getTime() - d * 86400000)
    const ts = `${dateStr(t)} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
    const n = Math.floor(uniform(0, 3))
    for (let i = 0; i < n; i++) {
      mt.push([pick(EQUIPMENTS), pick(ACTIONS), pick(ENGINEERS), ts])
    }
  }

  return { equipment_log: eq, yield_log: yl, defect_log: df, maintenance_log: mt }
}

// ---------------------------------------------------------------- rpa_eccml
// 사내 테이블(rpa_eccml)과 같은 구조의 실험용 더미 데이터.
// 컬럼: CHECKSTARTDATE, WEEK, WONUM, LINE, SUB_LINE, CHEMICALSFLOOR, AREA, BAY,
//       ASSET, CHECKBY, NNONE, COMP, ALLCHECK, NA, CHECKYN, COMPYN, MOBILE_YN, LASTUPDATE

const SUB_LINES = ['A', 'B', 'C']
const FLOORS = ['1F', '2F', '3F']
const AREAS = ['A구역', 'B구역', 'C구역', 'D구역']

// ISO 주차 계산
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  return Math.ceil(((t - yearStart) / 86400000 + 1) / 7)
}

export function generateRpaEccml() {
  const rand = mulberry32(7)
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  const uniform = (a, b) => a + rand() * (b - a)
  const yn = (p) => (rand() < p ? 'Y' : 'N')

  const today = new Date()
  const rows = []
  let wo = 1
  for (let d = 0; d < DAYS; d++) {
    const day = new Date(today)
    day.setDate(today.getDate() - d)
    const dayS = dateStr(day)
    const week = isoWeek(day)
    const n = 3 + Math.floor(uniform(0, 5)) // 하루 3~7건
    for (let i = 0; i < n; i++) {
      const line = pick(LINES)
      const allcheck = 10 + Math.floor(uniform(0, 21)) // 10~30
      const na = Math.floor(uniform(0, 4))
      const comp = Math.max(0, allcheck - na - Math.floor(uniform(0, 6)))
      const nnone = allcheck - na - comp
      const compyn = comp + na >= allcheck ? 'Y' : 'N'
      const ts = `${dayS} ${String(Math.floor(uniform(8, 20))).padStart(2, '0')}:${String(Math.floor(uniform(0, 60))).padStart(2, '0')}:00`
      rows.push([
        dayS, // CHECKSTARTDATE
        week, // WEEK
        `WO${day.getFullYear()}-${String(wo++).padStart(5, '0')}`, // WONUM
        line, // LINE
        `${line}-${pick(SUB_LINES)}`, // SUB_LINE
        pick(FLOORS), // CHEMICALSFLOOR
        pick(AREAS), // AREA
        `BAY${String(1 + Math.floor(uniform(0, 8))).padStart(2, '0')}`, // BAY
        pick(EQUIPMENTS), // ASSET
        pick(ENGINEERS), // CHECKBY
        nnone, // NNONE
        comp, // COMP
        allcheck, // ALLCHECK
        na, // NA
        yn(0.9), // CHECKYN
        compyn, // COMPYN
        yn(0.6), // MOBILE_YN
        ts, // LASTUPDATE
      ])
    }
  }
  return rows
}
