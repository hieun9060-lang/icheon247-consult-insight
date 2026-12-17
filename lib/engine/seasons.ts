import type { Ctx } from './analyze';
import { period, periodSeries, cumulative } from './analyze';
import { intentsInRange } from './intents';
import { programCompare, scopeCtx, type ProgramLite } from './programs';
import { Unit, lastYearSame, seasonStart, addDays, periodStart, shiftPeriod } from './dates';

/** 한 모집 연도의 고객과 그 고객의 기록만 */
export function seasonCtx(ctx: Ctx, season: number): Ctx {
  const customers = ctx.customers.filter(c => (c.season ?? 0) === season);
  const ids = new Set(customers.map(c => c.id));
  return { ...ctx, customers, activities: ctx.activities.filter(a => ids.has(a.customerId)), moves: (ctx.moves ?? []).filter(m => ids.has(m.customerId)) };
}

/** 어느 날까지의 모습(그날 이후 기록과 그날 이후 처음 문의한 고객은 뺌) — '같은 시점까지' 누적 비교용 */
export function untilCtx(ctx: Ctx, to: string): Ctx {
  const activities = ctx.activities.filter(a => !a.date || a.date <= to);
  const ids = new Set(activities.filter(a => a.date).map(a => a.customerId));
  const customers = ctx.customers.filter(c => (c.firstInquiryDate ? c.firstInquiryDate <= to : ids.has(c.id)));
  const keep = new Set(customers.map(c => c.id));
  return { ...ctx, customers, activities: activities.filter(a => keep.has(a.customerId)), moves: (ctx.moves ?? []).filter(m => keep.has(m.customerId) && (!m.date || m.date <= to)) };
}

const KEYS = [
  ['newInquiries', '신규 문의 고객'], ['activeCustomers', '상담한 고객'], ['visit_booked', '방문 예약'], ['visited', '방문 완료'],
  ['registered', '등록'], ['refunded', '환불·취소'], ['recontact', '재컨택'], ['no_answer', '부재'], ['hold', '보류'],
] as const;

export type Pair = { key: string; label: string; cur: number; prev: number };

/** 기간 비교: 올해 기간 vs 전년 같은 시점 기간 */
export function yearPeriodCompare(cur: Ctx, prev: Ctx, unit: Unit, date: string, curSeason: number, programs?: ProgramLite[], curFull?: Ctx, prevFull?: Ctx) {
  const pdate = lastYearSame(unit, date);
  const a = period(cur, unit, date), b = period(prev, unit, pdate);
  const rows: Pair[] = KEYS.map(([k, label]) => ({ key: k, label, cur: (a.current as unknown as Record<string, number>)[k] ?? 0, prev: (b.current as unknown as Record<string, number>)[k] ?? 0 }));
  // 추이: 올해 기간 N개와 그 1년 전 기간 N개
  const n = unit === 'day' ? 14 : unit === 'week' ? 8 : 6;
  const sa = periodSeries(cur, unit, a.weekStart, n);
  const sb = periodSeries(prev, unit, b.weekStart, n);
  const trend = { labels: sa.map(x => x.short), newCur: sa.map(x => x.newInquiries), newPrev: sb.map(x => x.newInquiries), regCur: sa.map(x => x.registered), regPrev: sb.map(x => x.registered) };
  // 질문·고민 유형
  const ia = intentsInRange(cur, a.weekStart, a.weekEnd), ib = intentsInRange(prev, b.weekStart, b.weekEnd);
  const intents = [...new Set([...ia, ...ib].map(i => i.id))].map(id => {
    const x = ia.find(i => i.id === id), y = ib.find(i => i.id === id);
    return { id, label: (x ?? y)!.label, cur: x?.customers ?? 0, prev: y?.customers ?? 0 };
  }).sort((p, q) => Math.max(q.cur, q.prev) - Math.max(p.cur, p.prev));
  const channels = mergeCounts(Object.fromEntries(a.channels.map(x => [x.key, x.n])), Object.fromEntries(b.channels.map(x => [x.key, x.n])));
  const programRows = programs && curFull && prevFull
    ? (() => { const pa = programCompare(curFull, programs, unit, date), pb = programCompare(prevFull, programs, unit, pdate);
      return pa.map(r => { const o = pb.find(x => x.id === r.id)!; return { name: r.name, cur: r.m, prev: o.m }; }); })()
    : undefined;
  return { label: a.label, prevLabel: b.label, curSeason, rows, trend, intents, channels, programRows };
}

/** 누적 비교: 모집 시작 ~ 오늘 vs 전년 모집 시작 ~ 1년 전 같은 날 */
export function yearCumulativeCompare(cur: Ctx, prev: Ctx, today: string, curSeason: number, programs?: ProgramLite[], curFull?: Ctx, prevFull?: Ctx) {
  const prevDay = addDays(today, -364) < seasonStart(curSeason - 1) ? seasonStart(curSeason - 1) : lastYearDay(today);
  const ca = cumulative(untilCtx(cur, today)), cb = cumulative(untilCtx(prev, prevDay));
  const f = (c: ReturnType<typeof cumulative>) => Object.fromEntries(c.funnel.map(x => [x.key, x.n])) as Record<string, number>;
  const fa = f(ca), fb = f(cb);
  const funnel = [['customers', '문의 고객', ca.customers, cb.customers], ['visit_booked', '방문 예약', fa.visit_booked, fb.visit_booked], ['visited', '방문 완료', fa.visited, fb.visited],
    ['registered', '등록', fa.registered, fb.registered], ['refunded', '환불', ca.refunded, cb.refunded]].map(([key, label, c, p]) => ({ key: String(key), label: String(label), cur: Number(c), prev: Number(p) }));
  const byChannel = mergeRows(ca.byChannel, cb.byChannel);
  const recontact = mergeCounts(Object.fromEntries(ca.recontact.outcomes.map(o => [o.key, o.n])), Object.fromEntries(cb.recontact.outcomes.map(o => [o.key, o.n])));
  const ia = intentsInRange(untilCtx(cur, today), seasonStart(curSeason), today), ib = intentsInRange(untilCtx(prev, prevDay), seasonStart(curSeason - 1), prevDay);
  const intents = [...new Set([...ia, ...ib].map(i => i.id))].map(id => {
    const x = ia.find(i => i.id === id), y = ib.find(i => i.id === id);
    return { id, label: (x ?? y)!.label, cur: x?.customers ?? 0, prev: y?.customers ?? 0 };
  }).sort((p, q) => Math.max(q.cur, q.prev) - Math.max(p.cur, p.prev));
  const programRows = programs && curFull && prevFull ? programs.map(p => {
    const names = new Map(programs.map(x => [x.id, x.name]));
    const a = cumulative(untilCtx(scopeCtx(curFull, p.id, names), today)), b = cumulative(untilCtx(scopeCtx(prevFull, p.id, names), prevDay));
    const g = (c: typeof a) => Object.fromEntries(c.funnel.map(x => [x.key, x.n])) as Record<string, number>;
    return { name: p.name, cur: { customers: a.customers, visited: g(a).visited, registered: g(a).registered }, prev: { customers: b.customers, visited: g(b).visited, registered: g(b).registered } };
  }) : undefined;
  return { today, prevDay, funnel, byChannel, recontact, intents, programRows };
}

/** 1년 전 같은 날(2/29 → 2/28) */
function lastYearDay(d: string) {
  const y = +d.slice(0, 4) - 1, md = d.slice(5) === '02-29' ? '02-28' : d.slice(5);
  return `${y}-${md}`;
}
function mergeCounts(a: Record<string, number>, b: Record<string, number>) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => ({ label: k, cur: a[k] ?? 0, prev: b[k] ?? 0 })).sort((p, q) => q.cur + q.prev - p.cur - p.prev);
}
function mergeRows(a: { key: string; customers: number; registered: number }[], b: { key: string; customers: number; registered: number }[]) {
  return [...new Set([...a, ...b].map(r => r.key))].map(k => {
    const x = a.find(r => r.key === k), y = b.find(r => r.key === k);
    return { label: k, cur: x?.customers ?? 0, curReg: x?.registered ?? 0, prev: y?.customers ?? 0, prevReg: y?.registered ?? 0 };
  }).sort((p, q) => q.cur + q.prev - p.cur - p.prev);
}
export { periodStart, shiftPeriod };
