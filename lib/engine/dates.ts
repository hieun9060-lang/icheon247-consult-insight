// 날짜는 모두 'YYYY-MM-DD' 문자열(KST 기준)로 다룬다.
export const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const toUTC = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const dayDiff = (a: string, b: string) => Math.round((toUTC(a) - toUTC(b)) / 86400000);
export const addDays = (s: string, n: number) => { const d = new Date(toUTC(s) + n * 86400000); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };

/** 월요일 시작 주. 주 시작일(월) 반환 */
export function weekStart(s: string): string {
  const dow = new Date(toUTC(s)).getUTCDay(); // 0=일
  return addDays(s, -((dow + 6) % 7));
}
export const weekEnd = (ws: string) => addDays(ws, 6);
export function weekLabel(ws: string) {
  const we = weekEnd(ws);
  return `${+ws.slice(5, 7)}/${+ws.slice(8, 10)}(월)~${+we.slice(5, 7)}/${+we.slice(8, 10)}(일)`;
}

export function todayKST(): string {
  const d = new Date(Date.now() + 9 * 3600000);
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function valid(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1;
}

/**
 * 연도 없는 MM/DD 를 기준일에 가장 가까운 연도로 해석.
 * 기준일보다 미래인 날짜는 flag 로 표시(검증 화면에서 확인).
 */
export function inferYear(m: number, d: number, ref: string): { date: string; future: boolean } | null {
  const ry = +ref.slice(0, 4);
  let best: string | null = null, bestScore = Infinity;
  for (const y of [ry - 1, ry, ry + 1]) {
    if (!valid(y, m, d)) continue;
    const c = iso(y, m, d);
    const diff = dayDiff(c, ref);
    const score = diff > 0 ? diff * 3 : -diff; // 미래 쪽은 덜 선호
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best ? { date: best, future: dayDiff(best, ref) > 0 } : null;
}

/** 다양한 날짜 표기 → ISO. 연도 없으면 inferYear */
export function parseDate(raw: string, ref: string): { date: string; inferred: boolean; future: boolean } | null {
  const s = (raw || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/);
  if (m && valid(+m[1], +m[2], +m[3])) { const date = iso(+m[1], +m[2], +m[3]); return { date, inferred: false, future: dayDiff(date, ref) > 0 }; }
  m = s.match(/^(\d{2})[.\-](\d{1,2})[.\-](\d{1,2})$/);
  if (m) { const y = 2000 + +m[1]; if (valid(y, +m[2], +m[3])) { const date = iso(y, +m[2], +m[3]); return { date, inferred: false, future: dayDiff(date, ref) > 0 }; } }
  m = s.match(/^(\d{1,2})\s*[/월.]\s*(\d{1,2})/);
  if (m) { const r = inferYear(+m[1], +m[2], ref); if (r) return { date: r.date, inferred: true, future: r.future }; }
  return null;
}

// ---------- 기간 단위(일·주·월) ----------
export type Unit = 'day' | 'week' | 'month';
export const UNITS: Unit[] = ['day', 'week', 'month'];
export const asUnit = (v: unknown): Unit => (v === 'day' || v === 'month' ? v : 'week');
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function periodStart(u: Unit, s: string) { return u === 'day' ? s : u === 'week' ? weekStart(s) : monthStart(s); }
export function periodEnd(u: Unit, start: string) {
  if (u === 'day') return start;
  if (u === 'week') return addDays(start, 6);
  return iso(+start.slice(0, 4), +start.slice(5, 7), lastDay(+start.slice(0, 4), +start.slice(5, 7)));
}
/** 기간 시작일을 n 단위만큼 이동 */
export function shiftPeriod(u: Unit, start: string, n: number) {
  if (u === 'day') return addDays(start, n);
  if (u === 'week') return addDays(start, 7 * n);
  const y = +start.slice(0, 4), m = +start.slice(5, 7) - 1 + n;
  return iso(y + Math.floor(m / 12), ((m % 12) + 12) % 12 + 1, 1);
}
export function periodLabel(u: Unit, start: string) {
  if (u === 'week') return weekLabel(start);
  if (u === 'month') return `${start.slice(0, 4)}년 ${+start.slice(5, 7)}월`;
  return `${+start.slice(5, 7)}/${+start.slice(8, 10)}(${DOW[new Date(toUTC(start)).getUTCDay()]})`;
}
/** 화면·보고서 문구 */
export const UNIT_WORDS: Record<Unit, { name: string; cur: string; prev: string; prevShort: string; next: string; avgN: number; avg: string; recent: string; before: string; series: number; seriesTitle: string; reportTitle: string }> = {
  day: { name: '일별', cur: '이날', prev: '전날', prevShort: '전날', next: '다음 날', avgN: 7, avg: '직전 7일 평균', recent: '최근 7일', before: '그 전 7일', series: 14, seriesTitle: '최근 14일', reportTitle: '일일 보고' },
  week: { name: '주별', cur: '이번 주', prev: '지난주', prevShort: '지난주', next: '다음 주', avgN: 4, avg: '직전 4주 평균', recent: '최근 4주', before: '그 전 4주', series: 8, seriesTitle: '최근 8주', reportTitle: '주간 보고' },
  month: { name: '월별', cur: '이번 달', prev: '지난달', prevShort: '지난달', next: '다음 달', avgN: 3, avg: '직전 3개월 평균', recent: '최근 3개월', before: '그 전 3개월', series: 6, seriesTitle: '최근 6개월', reportTitle: '월간 보고' },
};
/** 차트 축용 짧은 이름 */
export function periodShort(u: Unit, start: string) {
  if (u === 'month') return `${+start.slice(5, 7)}월`;
  if (u === 'day') return `${+start.slice(5, 7)}/${+start.slice(8, 10)}`;
  return weekLabel(start);
}
/** 받침에 따라 '와/과' */
export const wa = (word: string) => { const c = word.charCodeAt(word.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '과' : '와'; };

// ---------- 모집 연도(시즌): 11월 1일 ~ 다음 해 10월 31일 ----------
/** 앱이 처음 쓰인 모집 연도. 이 연도 고객은 예전 방식 그대로 식별(기존 자료와 이어지도록) */
export const BASE_SEASON = 2028;
/** 2026-11-01 ~ 2027-10-31 → 2028 모집 */
export const seasonOf = (d: string) => +d.slice(0, 4) + (+d.slice(5, 7) >= 11 ? 2 : 1);
export const seasonStart = (s: number) => `${s - 2}-11-01`;
export const seasonEnd = (s: number) => `${s - 1}-10-31`;
export const seasonLabel = (s: number) => `${s} 모집`;
export const seasonRange = (s: number) => `${s - 2}.11 ~ ${s - 1}.10`;
/** 전년 같은 시점: 월별은 1년 전 같은 달, 일·주별은 요일을 맞춰 364일 전 */
export function lastYearSame(u: Unit, d: string) {
  if (u === 'month') return `${+d.slice(0, 4) - 1}${d.slice(4, 8)}01`;
  return addDays(d, -364);
}
