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
