// 패키지니 대화 이력·사용자명 저장 (브라우저 localStorage).
// 각 사용자의 자기 브라우저에만 저장되며 외부로 나가지 않는다(중앙 축적 없음).
// 나중에 서버 저장으로 바꾸려면 이 파일의 구현만 교체하면 된다(함수 시그니처 유지).
//
// 데이터 구조:
//   username : string
//   rooms    : [ { id, title, createdAt, updatedAt, pinned, messages:[{id,role,content,ts}] } ]

const K_USER = 'pkg.username.v1'
const K_ROOMS = 'pkg.rooms.v1'
const MAX_ROOMS = 100 // 브라우저당 최대 방 수(초과 시 오래된 것부터 정리, 고정은 우선 보존)

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function safeParse(str, fallback) {
  try {
    const v = JSON.parse(str)
    return v ?? fallback
  } catch {
    return fallback
  }
}

function loadRooms() {
  if (typeof localStorage === 'undefined') return []
  const rooms = safeParse(localStorage.getItem(K_ROOMS), [])
  return Array.isArray(rooms) ? rooms : []
}

function saveRooms(rooms) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(K_ROOMS, JSON.stringify(rooms))
}

// 정렬: 고정된 방이 먼저(각 그룹 내에서 최신순).
function sortRooms(rooms) {
  return rooms.slice().sort((a, b) => {
    const pa = a.pinned ? 1 : 0
    const pb = b.pinned ? 1 : 0
    if (pa !== pb) return pb - pa
    return b.updatedAt - a.updatedAt
  })
}

function summary(r) {
  return { id: r.id, title: r.title, updatedAt: r.updatedAt, pinned: !!r.pinned }
}

// ---- 사용자명 ----
export function getUsername() {
  if (typeof localStorage === 'undefined') return ''
  return localStorage.getItem(K_USER) || ''
}

export function setUsername(name) {
  if (typeof localStorage === 'undefined') return ''
  const clean = (name || '').trim().slice(0, 60)
  localStorage.setItem(K_USER, clean)
  return clean
}

// ---- 대화방 ----
export function listRooms() {
  return sortRooms(loadRooms()).map(summary)
}

export function getRoom(id) {
  return loadRooms().find((r) => r.id === id) || null
}

export function createRoom() {
  const rooms = loadRooms()
  const now = Date.now()
  const room = { id: newId(), title: '', createdAt: now, updatedAt: now, pinned: false, messages: [] }
  rooms.push(room)
  // 상한 정리: 고정된 방은 보존, 나머지 중 오래된 것부터 제거.
  if (rooms.length > MAX_ROOMS) {
    const pinned = rooms.filter((r) => r.pinned)
    const rest = sortRooms(rooms.filter((r) => !r.pinned)).slice(0, Math.max(0, MAX_ROOMS - pinned.length))
    saveRooms([...pinned, ...rest])
  } else {
    saveRooms(rooms)
  }
  return room.id
}

export function addMessage(roomId, role, content) {
  const rooms = loadRooms()
  const r = rooms.find((x) => x.id === roomId)
  if (!r) return null
  const msg = { id: newId(), role, content, ts: Date.now() }
  r.messages.push(msg)
  if (!r.title && role === 'user') r.title = content.slice(0, 40)
  r.updatedAt = Date.now()
  saveRooms(rooms)
  return msg
}

export function renameRoom(id, title) {
  const rooms = loadRooms()
  const r = rooms.find((x) => x.id === id)
  if (!r) return
  r.title = ((title || '').trim().slice(0, 60)) || '새 대화'
  saveRooms(rooms)
}

export function setPinned(id, pinned) {
  const rooms = loadRooms()
  const r = rooms.find((x) => x.id === id)
  if (!r) return
  r.pinned = !!pinned
  saveRooms(rooms)
}

export function deleteRoom(id) {
  saveRooms(loadRooms().filter((r) => r.id !== id))
}

// ---- 검색: 실제 대화 이력(제목 + 메시지 내용) 대상 ----
export function searchRooms(query) {
  const q = (query || '').trim()
  const rooms = loadRooms()
  if (!q) return sortRooms(rooms).map(summary)
  const hit = rooms.filter(
    (r) => (r.title && r.title.includes(q)) || r.messages.some((m) => m.content.includes(q)),
  )
  return sortRooms(hit).map(summary)
}
