/** 학원 '인원현황' 엑셀(반별 시트, 날짜별 상담·등록·취소 집계 + 전년대비) 읽기와 모집 현황 표 계산.
 *  개인 정보 없이 날짜별 숫자만 다룬다. */
import { seasonStart, seasonEnd } from './dates';

export type Cell = string | number | null;
export type StatRow = { season: number; program: string; date: string; phone: number; visit: number; online: number; registered: number; cancelled: number; cum: number | null; source: 'direct' | 'prev' };
export type StatSheet = { sheet: string; season: number; program: string; cutoff: string | null; rows: StatRow[]; prevRows: number; note?: string };

/** 시트 이름 → 모집 연도·모집반. 예: "2028 PRE조기선발반" → 2028, 프리조기선발반 */
export function sheetProgram(name: string): { season: number; program: string } | null {
  const m = name.replace(/\s+/g, ' ').trim().match(/^(20\d\d)\s*(.*)$/);
  if (!m) return null;
  const rest = m[2].replace(/\s/g, '').toUpperCase();
  const program = /PRE|프리/.test(rest) ? '프리조기선발반' : /조기선발/.test(rest) ? '조기선발반' : /정규/.test(rest) ? '재수정규반' : null;
  return program ? { season: +m[1], program } : null;
}

const s = (v: Cell) => (v == null ? '' : String(v).replace(/\s+/g, '').trim());
const num = (v: Cell) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? +v : 0);
const isDate = (v: Cell) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const minusYear = (d: string) => `${+d.slice(0, 4) - 1}-${d.slice(5) === '02-29' ? '02-28' : d.slice(5)}`;

/** 한 시트 읽기. grid 는 병합 셀이 각 칸에 값이 채워진 2차원 배열(0부터), 날짜는 'YYYY-MM-DD' 문자열 */
export function parseStatSheet(name: string, grid: Cell[][]): StatSheet | { sheet: string; skipped: string } {
  const sp = sheetProgram(name);
  if (!sp) return { sheet: name, skipped: '시트 이름에서 모집 연도·모집반을 알 수 없음' };
  const h = grid.findIndex(r => s(r[0]) === '일자' && r.some(v => s(v) === '상담현황'));
  if (h < 0) return { sheet: name, skipped: "'일자'·'상담현황' 머리글을 찾지 못함" };
  const width = Math.max(...grid.slice(h, h + 3).map(r => r.length));
  const path = Array.from({ length: width }, (_, c) => [s(grid[h][c] ?? null), s(grid[h + 1]?.[c] ?? null), s(grid[h + 2]?.[c] ?? null)]);
  const find = (top: string, mid: ((x: string) => boolean) | null, leaf: ((x: string) => boolean) | null) =>
    path.findIndex(([a, b, c]) => a === top && (!mid || mid(b)) && (!leaf || leaf(c)));
  const eq = (t: string) => (x: string) => x === t, has = (t: string) => (x: string) => x.includes(t);
  const col = {
    phone: find('상담현황', null, has('전화')), visit: find('상담현황', null, has('방문')), online: find('상담현황', null, has('인터넷')),
    regA: find('재원생', eq('등록'), eq('합계')), regB: find('미재원생', eq('등원예정자'), eq('합계')),
    canA: find('재원생', eq('퇴원'), eq('합계')), canB: find('미재원생', eq('취소'), eq('합계')),
    cum: find('등록생', null, null),
    pPhone: find('전년대비', eq('상담현황'), has('전화')), pVisit: find('전년대비', eq('상담현황'), has('방문')), pOnline: find('전년대비', eq('상담현황'), has('인터넷')),
    pReg: find('전년대비', x => x.startsWith('등록('), eq('합계')), pCan: find('전년대비', eq('퇴원'), eq('합계')), pCum: find('전년대비', eq('등록생'), null),
  };
  if (col.phone < 0 || col.visit < 0) return { sheet: name, skipped: '상담현황(전화·방문) 칸을 찾지 못함' };
  const v = (r: Cell[], c: number) => (c < 0 ? 0 : num(r[c] ?? null));
  // 기준일: 'TODAY' 옆 날짜가 있으면 그날까지, 없으면 제목의 'YYYY년 M월 D일 마감기준'
  let cutoff: string | null = null;
  for (const r of grid.slice(0, h)) { const i = r.findIndex(x => s(x).toUpperCase() === 'TODAY'); if (i >= 0 && isDate(r[i + 1] ?? null)) cutoff = r[i + 1] as string; }
  if (!cutoff) { const t = s(grid[0]?.[0] ?? null).match(/(20\d\d)년(\d{1,2})월(\d{1,2})일/); if (t) cutoff = `${t[1]}-${t[2].padStart(2, '0')}-${t[3].padStart(2, '0')}`; }
  const rows: StatRow[] = [];
  let prevRows = 0, outside = 0;
  for (const r of grid.slice(h + 3)) {
    const d = r[0];
    if (!isDate(d)) continue;
    const date = d as string;
    if (cutoff && date > cutoff) continue;
    if (date < seasonStart(sp.season)) continue; // 모집 시작(11/1) 전 행은 제외
    if (date > seasonEnd(sp.season)) { outside++; continue; } // 시트 이름의 모집 연도(11/1~10/31) 밖 날짜
    rows.push({ season: sp.season, program: sp.program, date, phone: v(r, col.phone), visit: v(r, col.visit), online: v(r, col.online),
      registered: v(r, col.regA) + v(r, col.regB), cancelled: v(r, col.canA) + v(r, col.canB), cum: col.cum >= 0 ? v(r, col.cum) : null, source: 'direct' });
    if (col.pPhone >= 0 || col.pReg >= 0) {
      rows.push({ season: sp.season - 1, program: sp.program, date: minusYear(date), phone: v(r, col.pPhone), visit: v(r, col.pVisit), online: v(r, col.pOnline),
        registered: v(r, col.pReg), cancelled: v(r, col.pCan), cum: col.pCum >= 0 ? v(r, col.pCum) : null, source: 'prev' });
      prevRows++;
    }
  }
  return { sheet: name, season: sp.season, program: sp.program, cutoff, rows, prevRows, note: outside ? `${sp.season} 모집 기간(${sp.season - 2}.11~${sp.season - 1}.10) 밖 날짜 ${outside}일은 읽지 않음` : undefined };
}

/** 한 모집반·모집 연도의 날짜별 숫자(같은 날 직접 시트 값이 전년대비 값보다 우선) */
export type Series = Map<string, StatRow>;
export function seriesOf(rows: StatRow[], season: number, program: string): Series {
  const m: Series = new Map();
  for (const r of rows.filter(x => x.season === season && x.program === program).sort((a, b) => (a.source === b.source ? 0 : a.source === 'prev' ? -1 : 1))) m.set(r.date, r);
  return m;
}

export type Agg = { inflow: number; visit: number; registered: number; cancelled: number; days: number };
/** 기간 합계. cumMode: 등록을 그 기간 마지막 날의 '등록생 누적'으로(없으면 합계) */
export function aggregate(ser: Series, from: string, to: string, cumMode = false): Agg {
  let inflow = 0, visit = 0, registered = 0, cancelled = 0, days = 0, lastCum: number | null = null;
  for (const [d, r] of [...ser.entries()].sort()) {
    if (d < from || d > to) continue;
    inflow += r.phone + r.online; visit += r.visit; registered += r.registered; cancelled += r.cancelled; days++;
    if (r.cum != null) lastCum = r.cum;
  }
  return { inflow, visit, registered: cumMode && lastCum != null ? lastCum : registered, cancelled, days };
}
/** n년 전 같은 날짜(달력 기준) */
export const yearsBack = (d: string, n: number) => `${+d.slice(0, 4) - n}-${d.slice(5) === '02-29' ? '02-28' : d.slice(5)}`;
export const ratio = (reg: number, a: Agg) => (a.inflow + a.visit ? Math.round((reg / (a.inflow + a.visit)) * 1000) / 10 : null);
export const change = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

/** '이천' 시트: 해마다 '20XX 누적통계현황' 블록(1/1~12/31 날짜 행)에 전화·방문·온라인·등록·퇴원이 윈터스쿨/N수반으로 나뉘어 있다.
 *  윈터스쿨은 빼고 N수반(재수 과정 합계) 숫자만 '전체'로 읽는다. 날짜는 블록 제목 연도 + 행 순서로 정한다(일자 칸 수식이 틀린 해가 있어서). */
export const TOTAL_PROGRAM = '전체';
export function parseIcheonSheet(name: string, grid: Cell[][], cutoff: string | null): StatSheet | { sheet: string; skipped: string } {
  const hr = grid.findIndex(r => r.some(v => s(v) === '일자'));
  if (hr < 0) return { sheet: name, skipped: "'일자' 머리글을 찾지 못함" };
  const top = grid[hr], sub = grid[hr + 1] ?? [];
  const rows: StatRow[] = [];
  for (let c = 0; c < top.length; c++) {
    if (s(top[c]) !== '일자' || (c > 0 && s(top[c - 1]) === '일자')) continue;
    // 블록 제목에서 연도
    let year = 0;
    for (let r = hr - 1; r >= 0 && !year; r--) { const m = s(grid[r]?.[c] ?? null).match(/(20\d\d)/); if (m) year = +m[1]; }
    if (!year) continue;
    const colOf = (t: string) => { for (let k = c + 1; k < Math.min(top.length, c + 25); k++) { if (s(top[k]) === '일자') break; if (s(top[k]).startsWith(t) && s(sub[k]).startsWith('N수')) return k; } return -1; };
    const cp = colOf('전화'), cv = colOf('방문'), co = colOf('온라인'), cr = colOf('등록'), cq = colOf('퇴원');
    if (cp < 0 && cv < 0) continue;
    // 첫 날짜 행: 머리글 아래에서 처음으로 날짜가 있는 행
    const first = grid.findIndex((r, i) => i > hr && isDate(r[c] ?? null));
    if (first < 0) continue;
    const days = year % 4 === 0 ? 366 : 365;
    for (let i = 0; i < days; i++) {
      const r = grid[first + i]; if (!r) break;
      const dt = new Date(Date.UTC(year, 0, 1 + i)), date = dt.toISOString().slice(0, 10);
      if (cutoff && date > cutoff) break;
      const v = (k: number) => (k < 0 ? 0 : num(r[k] ?? null));
      rows.push({ season: seasonOfDate(date), program: TOTAL_PROGRAM, date, phone: v(cp), visit: v(cv), online: v(co), registered: v(cr), cancelled: v(cq), cum: null, source: 'direct' });
    }
  }
  if (!rows.length) return { sheet: name, skipped: 'N수반 숫자를 찾지 못함' };
  const yrs = [...new Set(rows.map(r => r.date.slice(0, 4)))];
  return { sheet: name, season: 0, program: TOTAL_PROGRAM, cutoff, rows, prevRows: 0, note: `${yrs[0]}~${yrs[yrs.length - 1]}년 N수반 합계(윈터스쿨 제외)` };
}
const seasonOfDate = (d: string) => +d.slice(0, 4) + (+d.slice(5, 7) >= 11 ? 2 : 1);

/** '이천' 시트 N수반 합계를 반 개강일로 나눈다: 날짜마다 '다음에 개강하는 반'의 숫자로 본다.
 *  예) 11/1~프리조기 개강 전날 → 프리조기선발반, 프리조기 개강일~조기 개강 전날 → 조기선발반, 조기 개강일부터 → 그다음 반(재수정규반).
 *  order: 반 순서(설정 순서), starts: 그 모집 연도의 반별 개강일 */
export function splitByStarts(rows: StatRow[], season: number, order: string[], starts: Map<string, string>): StatRow[] {
  if (!order.some(p => starts.has(p))) return [];
  return rows.filter(r => r.program === TOTAL_PROGRAM && r.season === season).map(r => ({ ...r, program: programByStarts(r.date, order, starts)!, source: 'direct' as const }));
}
/** 날짜 → 그다음에 개강하는 반(개강일이 하나도 없으면 null). 마지막으로 아는 반이 개강한 뒤는 그다음 반 */
export function programByStarts<T extends string | number>(date: string, order: T[], starts: Map<T, string>): T | null {
  const known = order.filter(p => starts.has(p));
  if (!known.length) return null;
  const t = order.find(p => starts.has(p) && date < starts.get(p)!);
  if (t) return t;
  const last = known[known.length - 1];
  return order[order.indexOf(last) + 1] ?? last;
}

/** 등록번호(예: 반마다 정한 번호) → 반. 숫자만 비교하고, 반 번호로 시작하면 같은 반으로 본다 */
export function programByCode<T>(value: string, codes: [string, T][]): T | null {
  const dg = (value ?? '').replace(/\D/g, '');
  if (!dg) return null;
  return codes.find(([c]) => c && (dg === c || dg.startsWith(c)))?.[1] ?? null;
}

// ---------- 누적통계현황(일별: 전화·방문·온라인·등록·취소·입소·퇴소·제적) ----------
export type RecruitDay = { season: number; date: string; phone: number; visit: number; online: number; registered: number; cancelled: number; admitted: number; left: number; expelled: number };
const CUM_KEYS = ['전화', '방문', '온라인', '등록', '취소', '입소', '퇴소', '제적'];
/** 학년도별 누적통계현황 표(일자 다음에 전화·방문·온라인·등록·취소·입소·퇴소·제적 순서)를 읽는다. 표가 아니면 null */
export function parseCumulativeGrid(grid: Cell[][]): RecruitDay[] | null {
  const head = grid.slice(0, 40).some(r => CUM_KEYS.every(k => r.some(c => s(c) === k)));
  if (!head) return null;
  const out: RecruitDay[] = [], seen = new Set<string>();
  for (const r of grid) for (let i = 0; i < r.length; i++) {
    const x = s(r[i] ?? null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x) || seen.has(x)) continue;
    const v = r.slice(i + 1, i + 9);
    if (v.length < 8 || !v.every(y => y == null || typeof y === 'number' || /^-?\d*(\.\d+)?$/.test(String(y).trim()))) continue;
    const n = v.map(y => Math.round(num(y ?? null)));
    seen.add(x);
    out.push({ season: seasonOfDate(x), date: x, phone: n[0], visit: n[1], online: n[2], registered: n[3], cancelled: n[4], admitted: n[5], left: n[6], expelled: n[7] });
  }
  return out.length ? out : null;
}
/** 모집 연도 시작(11/01)부터 asOf 까지 합계. 접수 = 전화 + 온라인(방문은 따로), 재원생 = 등록 − 취소 − 퇴소 − 제적 */
export function recruitFromDays(days: RecruitDay[], season: number, asOf: string) {
  const from = seasonStart(season);
  const t = { inquiry: 0, visit: 0, registered: 0, cancelled: 0, admitted: 0, left: 0, expelled: 0 };
  for (const d of days) if (d.season === season && d.date >= from && d.date <= asOf) {
    t.inquiry += d.phone + d.online; t.visit += d.visit; t.registered += d.registered; t.cancelled += d.cancelled; t.admitted += d.admitted; t.left += d.left; t.expelled += d.expelled;
  }
  const r = (a: number, b: number) => (b ? a / b : null);
  return { season, asOf, from, ...t, enrolled: t.registered - t.cancelled - t.left - t.expelled, regRate: r(t.registered, t.inquiry), cancelRate: r(t.cancelled, t.registered), leaveRate: r(t.left, t.admitted) };
}
/** 숫자가 있는 마지막 날(asOf 이하) */
export function lastRecruitDay(days: RecruitDay[], season: number, max: string) {
  return days.filter(d => d.season === season && d.date <= max && (d.phone || d.visit || d.online || d.registered || d.cancelled || d.admitted || d.left || d.expelled)).reduce((m, d) => (d.date > m ? d.date : m), '');
}
