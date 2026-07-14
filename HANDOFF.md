# 패키지니(query-console) 인수인계 문서 — 사내 전용 빌드

다른 대화방/모델에서 이어서 작업할 때: 이 문서 + `CLAUDE.md`(프로젝트 규칙)를 먼저 읽으세요.
프로젝트 루트: `query-console`

> 이 패키지는 **사내 반입용**입니다. 사외 실험용 코드(Vercel 서버리스 `api/chat.js`, Groq/bearer/proxy 경로)는 제거되어
> LLM 호출은 **사내 게이트웨이(x-dep-ticket) 전용**입니다. `.env` 는 비밀값 없는 사내 템플릿(자리표시자)입니다.

---

## 0. 반입 후 처음 할 일
1. `.env` 의 자리표시자를 실제 값으로 교체: `VITE_LLM_TICKET`(사내 발급 티켓), `VITE_LLM_USER_ID`,
   그리고 MySQL 접속정보(`DB_HOST/DB_USER/DB_PASSWORD/DB_NAME`). `DB_GUARD=on` 유지.
2. `npm install` → (MySQL 준비됐으면) `npm run seed` → `npm run dev`.
3. 채팅/데이터 조회/설비 효율(tool-calling) 각 모드 라이브 확인.
   - tool-calling 모드에서 모델이 함수를 잘 고르는지 확인(사외 샌드박스에서 미검증 항목).

## 1. 프로젝트 개요
- **패키지니**: 반도체 패키지 부서 전용 LLM 콘솔(사내 업무 어시스턴트). Gemini 스타일 UI.
- 기반 모델: **GPT-OSS-120B** (사내 삼성DS 게이트웨이).
- 스택: **React + Vite** 단일 프로젝트. `npm run dev` 하나로 프론트·데이터 미들웨어가 함께 동작.
- 하드 보안 제약: **회사 데이터/파일을 외부로 업로드 금지.**
- 사내 DB 접속 방식: IP/포트로 MySQL 직접 접속(Node mysql2). 실행 계정은 SELECT 권한만 권장.

## 2. 아키텍처 (모두 `npm run dev` 하나로 동작)
- **채팅 흐름**: 프론트 → `/api` 프록시(vite dev 서버) → 사내 LLM 게이트웨이 → 답변 말풍선.
  - `/api` 대상은 `.env` `VITE_LLM_PROXY_TARGET`. 인증 헤더는 `x-dep-ticket` 방식(`src/lib/llm.js`).
- **데이터 조회 모드** (NL→SQL 자유 질의):
  ① `/db/schema` 로 스키마·방언 조회 → ② 프론트가 LLM 으로 SELECT 생성(실패 시 원인 주고 1회 재시도)
  → ③ `/db/query` 로 전송 → 서버 측 sqlguard 검증(DB_GUARD=on) → ④ DB 실행 → ⑤ 표·차트 렌더.
- **tool-calling 모드** (설비 효율/FDC 분석/수율 분석/공정 레시피):
  ① `/db/tools?category=모드` 로 함수 목록 → ② 모델에 질문+tools 전달 → ③-a 모델이 함수 선택(tool_call)
  → `/db/tool` 실행(서버 SQL 템플릿+파라미터 바인딩만) → **결과 무가공 반환** → 표·차트
  → ③-b 일반 질문이면 함수 없이 텍스트 답변.
- **공통 원칙**: DB 결과 행은 모델에 다시 보내지 않는다(무가공 표시 + 보안).
- **이력·사용자명**: 브라우저 localStorage(`src/lib/history.js`).

## 3. 주요 파일
### 데이터 계층 (`db/`, Node — Vite 플러그인, dev·preview 모두 동작)
- `plugin.js`: 미들웨어. `GET /db/schema`, `GET /db/tools`, `POST /db/tool {name,arguments}`, `POST /db/query {sql}`.
  **DB_GUARD 스위치**: `.env` `DB_GUARD=on|off`. 실DB 연결이므로 on 유지.
- `sqlguard.js`: SELECT 단일문·위험키워드 차단·자동 LIMIT (guard on 일 때 /db/query 에 적용).
- `backends.js`: `DB_BACKEND=demo|mysql`. demo=sql.js 인메모리(+시드 자동), mysql=mysql2 풀(dateStrings·decimalNumbers).
  스키마에 저카디널리티 텍스트 컬럼 '가능한 값' 힌트 포함.
- `tools.js`: **함수(tool) 레지스트리** 6개 — equipment_metric_daily/summary(설비·FDC), yield_trend/by_group(수율),
  defect_summary(수율·FDC), maintenance_history(설비). 새 함수는 TOOLS 배열에 항목 추가만 하면 자동 노출.
  탭별 참조 테이블은 각 함수의 `build()` SQL(FROM 절)과 `categories` 로 결정된다.
- `seedData.js`: 데모 4테이블 + **rpa_eccml**(사내 구조 18컬럼) 더미 생성기(시드 고정 PRNG).
- `seed-mysql.js`: `npm run seed` — .env 접속정보로 MySQL 에 5개 테이블 생성·적재(기존 테이블 DROP 주의).

### 프론트 (`src/`)
- `lib/llm.js`: OpenAI 호환 호출, `{content, toolCalls, raw}` 반환. **사내 ticket 전용**(x-dep-ticket).
- `lib/dbAsk.js`: 데이터 조회 오케스트레이션(NL→SQL). `fetchJson`·`recommendChart` export.
- `lib/toolAsk.js`: tool-calling 오케스트레이션. `TOOL_CATEGORIES` 정의.
- `ResultTable.jsx`: 추천 차트 문구+선택 버튼(막대/라인/스캐터/파이/표), Plotly 지연 로딩, CSV, SQL 보기.
- `App.jsx`: 메인 UI. send() 분기: 데이터 조회→dbAsk, tool 모드→toolAsk, 그 외→chatCompletion.

## 4. 로컬 실행
```
cd query-console
npm install
npm run dev
```
- `.env` `VITE_LLM_TICKET` 에 사내 티켓 필요. `.env` 변경 시 dev 서버 재시작.
- 접속 없이 UI만 보려면 `DB_BACKEND=demo` 로 두면 됨(내장 시드).

## 5. MySQL 준비 (회사와 같은 방식: IP/포트 직접 접속)
1. DB·계정 생성(예):
   ```sql
   CREATE DATABASE packagenie DEFAULT CHARACTER SET utf8mb4;
   CREATE USER 'pkg'@'%' IDENTIFIED BY '****';
   GRANT SELECT ON packagenie.* TO 'pkg'@'%';   -- 앱 실행 계정은 SELECT 만
   ```
   (시드 실행 계정은 CREATE/INSERT 권한 필요 — 별도 관리자 계정 사용 권장.)
2. `.env` 에 `DB_BACKEND=mysql` 및 접속정보 입력, `DB_GUARD=on`.
3. `npm run seed` → 5개 테이블 생성+적재.
4. `npm run dev` → '데이터 조회'/'설비 효율' 등 테스트.

## 6. 남은 작업 / TODO
- [ ] 사내 티켓/User-Id 실제 값 적용, 사내 MySQL 실연결 검증.
- [ ] tool-calling 라이브 검증: 설비 효율 모드 "EQ003 최근 2주 가동률 추세" → 함수 선택되는지. 이상하면 toolAsk.js 프롬프트 조정.
- [ ] rpa_eccml 용 전용 tool 함수 추가 검토(현재는 '데이터 조회' NL→SQL 로 조회 가능).
- [ ] FDC Simulator tool/function 연동(현재 + > 도구 새 탭).
- [ ] App.jsx 도구 목록의 외부 링크('논문조회' → 공개 URL)는 사내망에서 접근 불가할 수 있음 → 필요 시 교체/제거.
- [ ] 대화 이력의 차트/표 데이터는 세션 한정(재로딩 시 텍스트만).

## 7. 개발 팁 / 주의
- 규칙: 중요 결정은 팝업으로 먼저, 코드는 전체 파일 출력, 한국어 소통 — `CLAUDE.md`.
- `.env` 는 gitignore 됨. 티켓·비밀번호 등 비밀값을 커밋하지 말 것.
- 사외 실험 경로(Groq/Vercel)는 이 빌드에서 제거됨. 필요 시 원본 저장소(사외)에서 참조.

## 변경 이력
- (사내 반입 빌드): **사외용 코드 제거** — Vercel 서버리스 `api/chat.js` 삭제, `src/lib/llm.js` 의 bearer/proxy 분기 제거(ticket 전용),
  `.env`/`.env.example` 사내 템플릿화(Groq 키·로컬 비밀번호 제거, DB_GUARD=on). node_modules/.git/dist 미포함.
- 2026-07-12 (4): 로컬 MySQL 실험 준비 — `.env` mysql 전환. 시드 실행 확인.
- 2026-07-12 (3): **DB_GUARD 스위치** + **`npm run seed`**(rpa_eccml 사내 구조 + 데모 4테이블).
- 2026-07-12 (2): **tool-calling 추가** — 설비 효율/FDC/수율 모드에서 모델이 함수 선택 → 실행 → 무가공 표시.
- 2026-07-12 (1): **Python/FastAPI 백엔드 제거** — Vite 미들웨어(`db/`)로 이전. NL→SQL·차트추천 프론트, SQL 가드 Node, demo 내장(sql.js).
