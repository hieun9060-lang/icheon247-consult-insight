import type { Ctx, Cust } from './analyze';
import { period, periodSeries, cumulative } from './analyze';
import { intentsInRange } from './intents';
import { programCompare, scopeCtx, type ProgramLite } from './programs';
import { Unit, lastYearSame, seasonStart, periodStart, shiftPeriod } from './dates';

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

export type Row = { key: string; label: string; vals: number[] };
export type SeasonData = { season: number; ctx: Ctx; full?: Ctx };

/** n년 전 같은 시점(일·주: 364일씩, 월: 1년씩) */
const back = (unit: Unit, d: string, n: number) => { let x = d; for (let i = 0; i < n; i++) x = lastYearSame(unit, x); return x; };
const backDay = (d: string, n: number) => { let x = d; for (let i = 0; i < n; i++) x = lastYearDay(x); return x; };
const vs = <T,>(xs: T[], f: (x: T) => number) => xs.map(f);
function unionRows(lists: { key: string; label: string; n: number }[][]): Row[] {
  const keys = [...new Set(lists.flat().map(x => x.key))];
  return keys.map(k => ({ key: k, label: lists.flat().find(x => x.key === k)!.label, vals: lists.map(l => l.find(x => x.key === k)?.n ?? 0) }))
    .sort((a, b) => Math.max(...b.vals) - Math.max(...a.vals));
}

/** 기간(일·주·월) 연도별 비교: list[0] = 올해, list[1] = 전년, list[2] = 2년 전 … 같은 시점끼리 */
export function multiPeriodCompare(list: SeasonData[], unit: Unit, date: string, programs?: ProgramLite[]) {
  const ps = list.map((x, i) => period(x.ctx, unit, back(unit, date, i)));
  const rows: Row[] = KEYS.map(([k, label]) => ({ key: k, label, vals: ps.map(p => (p.current as unknown as Record<string, number>)[k] ?? 0) }));
  const n = unit === 'day' ? 14 : unit === 'week' ? 8 : 6;
  const ser = list.map((x, i) => periodSeries(x.ctx, unit, ps[i].weekStart, n));
  const trend = { labels: ser[0].map(x => x.short), newInq: ser.map(s => s.map(x => x.newInquiries)), reg: ser.map(s => s.map(x => x.registered)) };
  const intents = unionRows(list.map((x, i) => intentsInRange(x.ctx, ps[i].weekStart, ps[i].weekEnd).map(t => ({ key: t.id, label: t.label, n: t.customers }))));
  const channels = unionRows(ps.map(p => p.channels.map(c => ({ key: c.key, label: c.key, n: c.n }))));
  const programRows = programs && list.every(x => x.full)
    ? (() => { const per = list.map((x, i) => programCompare(x.full!, programs, unit, back(unit, date, i)));
      return programs.map(p => ({ name: p.name, newInq: vs(per, r => r.find(y => y.id === p.id)!.m.newInquiries), visited: vs(per, r => r.find(y => y.id === p.id)!.m.visited), registered: vs(per, r => r.find(y => y.id === p.id)!.m.registered) })); })()
    : undefined;
  return { seasons: list.map(x => x.season), labels: ps.map(p => p.label), rows, trend, intents, channels, programRows };
}

/** 누적 연도별 비교: 각 모집 시작 ~ 같은 날(오늘, 1년 전 오늘, 2년 전 오늘 …). 지난 모집 연도는 최종(10/31) 결과도 함께 */
export function multiCumulativeCompare(list: SeasonData[], today: string, programs?: ProgramLite[]) {
  const days = list.map((x, i) => { const d = backDay(today, i); const st = seasonStart(x.season); return d < st ? st : d; });
  const cs = list.map((x, i) => cumulative(untilCtx(x.ctx, days[i])));
  const finals = list.map((x, i) => (i === 0 ? null : cumulative(x.ctx)));
  const fun = (c: ReturnType<typeof cumulative>) => { const f = Object.fromEntries(c.funnel.map(x => [x.key, x.n])) as Record<string, number>;
    return { customers: c.customers, visit_booked: f.visit_booked, visited: f.visited, registered: f.registered, refunded: c.refunded }; };
  const LAB: [keyof ReturnType<typeof fun>, string][] = [['customers', '문의 고객'], ['visit_booked', '방문 예약'], ['visited', '방문 완료'], ['registered', '등록'], ['refunded', '환불']];
  const funnel: Row[] = LAB.map(([k, label]) => ({ key: k, label, vals: cs.map(c => fun(c)[k]) }));
  const final: Row[] = LAB.map(([k, label]) => ({ key: k, label, vals: finals.map(c => (c ? fun(c)[k] : NaN)) }));
  const byChannel = (() => {
    const keys = [...new Set(cs.flatMap(c => c.byChannel.map(r => r.key)))];
    return keys.map(k => ({ label: k, vals: cs.map(c => c.byChannel.find(r => r.key === k)?.customers ?? 0), reg: cs.map(c => c.byChannel.find(r => r.key === k)?.registered ?? 0) }))
      .sort((a, b) => Math.max(...b.vals) - Math.max(...a.vals));
  })();
  const recontact = unionRows(cs.map(c => c.recontact.outcomes.map(o => ({ key: o.key, label: o.key, n: o.n }))));
  const intents = unionRows(list.map((x, i) => intentsInRange(untilCtx(x.ctx, days[i]), seasonStart(x.season), days[i]).map(t => ({ key: t.id, label: t.label, n: t.customers }))));
  const programRows = programs && list.every(x => x.full) ? programs.map(p => {
    const names = new Map(programs.map(x => [x.id, x.name]));
    const per = list.map((x, i) => fun(cumulative(untilCtx(scopeCtx(x.full!, p.id, names), days[i]))));
    return { name: p.name, customers: per.map(f => f.customers), visited: per.map(f => f.visited), registered: per.map(f => f.registered) };
  }) : undefined;
  return { seasons: list.map(x => x.season), days, funnel, final, byChannel, recontact, intents, programRows };
}

/** 1년 전 같은 날(2/29 → 2/28) */
function lastYearDay(d: string) {
  const y = +d.slice(0, 4) - 1, md = d.slice(5) === '02-29' ? '02-28' : d.slice(5);
  return `${y}-${md}`;
}
export { periodStart, shiftPeriod };

// ---------- 모집 누적 통계(마감보고 '누적통계현황'과 같은 기준) ----------
export type RecruitStats = {
  season: number; asOf: string; from: string;
  inquiry: number; visit: number; registered: number; cancelled: number; admitted: number; left: number; expelled: number; enrolled: number;
  regRate: number | null; cancelRate: number | null; leaveRate: number | null;
};
const isExpel = (k: string) => /제적/.test(k);
const isRefundBeforeEntry = (k: string) => /등원\s?전\s?환불|입소\s?전\s?환불/.test(k);
/** 모집 연도 시작(11/01)부터 asOf 까지.
 *  접수 = 그 기간에 처음 상담한 고객(상담 구분 '방문' = 직접 찾아온 경우는 방문으로만 셈) · 방문 = 방문 상담(설명회 참석만은 제외)
 *  등록 = 등록일이 asOf 이전(취소한 고객 포함, 9~10월에 문의하고 11월에 등록해도 포함) · 취소 = 최초 취소 시점
 *  입소 = 입소일 · 퇴소/제적 = 1~3차 퇴소 구분(제적은 제적, 등원 전 환불은 취소로 이미 셈) · 재원생 = 등록 − 취소 − 퇴소 − 제적 */
export function recruitStats(ctx: Ctx, season: number, asOf: string): RecruitStats {
  const from = seasonStart(season);
  const inWin = (d: string | null | undefined) => !!d && d >= from && d <= asOf;
  const upTo = (d: string | null | undefined) => !!d && d <= asOf;
  // 등록·취소는 시트의 칸(최신 등록일·등록 구분·최초 취소 시점·상태)으로만 센다 — 상담 문장 속 '환불 규정 문의' 같은 말은 세지 않음
  const firstOf = (t: string) => { const m = new Map<number, string>(); for (const a of ctx.activities) if (a.type === t && a.source === 'status' && a.date && (!m.has(a.customerId) || a.date < m.get(a.customerId)!)) m.set(a.customerId, a.date); return m; };
  const reg = firstOf('registered'), ref = firstOf('refunded'), vis = new Set(ctx.activities.filter(a => a.type === 'visited' && inWin(a.date)).map(a => a.customerId));
  // 반별 화면: 접수는 처음 문의한 반에서, 등록·입소 등은 지금 있는 반에서 센다
  const inquiry = ctx.customers.filter(c => !c.movedFrom && inWin(c.firstInquiryDate) && c.channel.trim() !== '방문').length;
  const cs = ctx.customers.filter(c => !c.movedTo);
  const registered = cs.filter(c => upTo(reg.get(c.id))).length;
  const cancelled = cs.filter(c => upTo(ref.get(c.id))).length; // 최초 취소 시점(날짜) 또는 1~3차 구분 '등원전환불'
  const admitted = cs.filter(c => upTo(c.admitDate)).length;
  const exitsOf = (c: Cust) => (c.exits ?? []).filter(x => !x.date || upTo(x.date));
  const expelled = cs.filter(c => exitsOf(c).some(x => isExpel(x.kind) && x.date)).length;
  const left = cs.filter(c => !exitsOf(c).some(x => isExpel(x.kind)) && exitsOf(c).some(x => x.date && !isRefundBeforeEntry(x.kind))).length;
  const r = (a: number, b: number) => (b ? a / b : null);
  return { season, asOf, from, inquiry, visit: cs.filter(c => vis.has(c.id)).length, registered, cancelled, admitted, left, expelled,
    enrolled: registered - cancelled - left - expelled, regRate: r(registered, inquiry), cancelRate: r(cancelled, registered), leaveRate: r(left, admitted) };
}
/** 올해(asOf)와 지난 모집 연도들의 1년 전 같은 날 */
export function recruitStatsCompare(list: { season: number; ctx: Ctx }[], asOf: string, prevAsOf?: string | null): RecruitStats[] {
  // 지난 연도 기준일: 직접 고른 날(작년), 없으면 1년 전 같은 날. 2년 전은 그 날에서 다시 1년 전
  return list.map((x, i) => { let d = i >= 1 && prevAsOf ? prevAsOf : asOf; for (let k = prevAsOf ? 1 : 0; k < i; k++) d = lastYearDay(d); return recruitStats(x.ctx, x.season, d); });
}
