import type { Ctx, Cust } from './analyze';
import { period, cumulative } from './analyze';
import type { Unit } from './dates';

/** 모집반별 화면을 위한 범위 좁히기.
 *  - 상담 기록: 처음 올라온 업로드의 반 기준(행을 다른 반 시트로 옮겨도 원래 반에 남음)
 *  - 고객: 그 반에서 기록이 있거나 지금 그 반 시트에 있는 고객
 *  - 다른 반으로 옮겨 간 고객은 '현재 상태'를 "○○반으로 이동"으로 보여 주고 다음 상담 대상에서 뺀다
 *  - 다른 반에서 옮겨 온 고객은 최초 문의일을 그대로 두되, 이 반의 '신규 문의'로는 세지 않는다(처음 반에서 이미 셈) */
export function scopeCtx(ctx: Ctx, programId: number, names: Map<number, string>): Ctx {
  const acts = ctx.activities.filter(a => a.programId === programId);
  const ids = new Set(acts.map(a => a.customerId));
  for (const c of ctx.customers) if (c.programId === programId) ids.add(c.id);
  const moveIn = new Map<number, { date: string | null; from: number | null }>();
  for (const m of ctx.moves ?? []) if (m.to === programId && !moveIn.has(m.customerId)) moveIn.set(m.customerId, { date: m.date, from: m.from });
  const customers: Cust[] = ctx.customers.filter(c => ids.has(c.id)).map(c => {
    let x: Cust = c;
    if (c.programId && c.programId !== programId) {
      const to = names.get(c.programId) ?? '다른 반';
      x = { ...x, movedTo: to, currentStatus: 'other', currentStatusRaw: `${to}으로 이동`, nextContactDate: null };
    }
    if (c.firstProgramId && c.firstProgramId !== programId) {
      const mi = moveIn.get(c.id);
      x = { ...x, movedFrom: names.get(mi?.from ?? c.firstProgramId) ?? '다른 반' };
    }
    return x;
  });
  return { ...ctx, customers, activities: acts, moves: (ctx.moves ?? []).filter(m => m.to === programId || m.from === programId) };
}

const inR = (d: string | null, from?: string, to?: string) => !!d && (!from || d >= from) && (!to || d <= to);

/** 반 이동: 기간 안에 (이 반에서 나간 / 이 반으로 들어온) 고객 수와 그중 이동 뒤 등록한 고객 */
export function moveStats(ctx: Ctx, programId: number, from?: string, to?: string) {
  // 옮겨 간 반에서의 등록(이동 확인일은 업로드 기준일이라 실제 등록보다 늦을 수 있어 날짜로 거르지 않음)
  const regAfter = (cid: number, prog: number, _after: string | null) =>
    ctx.activities.some(a => a.customerId === cid && a.type === 'registered' && a.programId === prog);
  const out = (ctx.moves ?? []).filter(m => m.from === programId && inR(m.date, from, to));
  const inn = (ctx.moves ?? []).filter(m => m.to === programId && inR(m.date, from, to));
  return {
    out: new Set(out.map(m => m.customerId)).size, outRegistered: new Set(out.filter(m => regAfter(m.customerId, m.to, m.date)).map(m => m.customerId)).size,
    in: new Set(inn.map(m => m.customerId)).size, inRegistered: new Set(inn.filter(m => regAfter(m.customerId, programId, m.date)).map(m => m.customerId)).size,
  };
}

export type ProgramLite = { id: number; name: string };

/** 전체 화면의 반별 비교(기간) */
export function programCompare(ctx: Ctx, programs: ProgramLite[], unit: Unit, date: string) {
  const names = new Map(programs.map(p => [p.id, p.name]));
  return programs.map(p => {
    const sc = scopeCtx(ctx, p.id, names);
    const w = period(sc, unit, date);
    return { id: p.id, name: p.name, m: w.current, prev: w.previous, moves: moveStats(ctx, p.id, w.weekStart, w.weekEnd),
      topQuestions: w.insights.questionConcepts.slice(0, 3).map(q => `${q.label} ${q.customers}`) };
  });
}

/** 전체 화면의 반별 누적 비교 + 반 이동 흐름 */
export function programCumulative(ctx: Ctx, programs: ProgramLite[]) {
  const names = new Map(programs.map(p => [p.id, p.name]));
  const rows = programs.map(p => {
    const c = cumulative(scopeCtx(ctx, p.id, names));
    const f = Object.fromEntries(c.funnel.map(x => [x.key, x.n]));
    return { id: p.id, name: p.name, customers: c.customers, visitBooked: f.visit_booked, visited: f.visited, registered: f.registered, refunded: c.refunded, moves: moveStats(ctx, p.id) };
  });
  const flows = new Map<string, { from: string; to: string; customers: Set<number>; registered: Set<number> }>();
  for (const m of ctx.moves ?? []) {
    const k = `${m.from}>${m.to}`;
    const f = flows.get(k) ?? { from: names.get(m.from ?? -1) ?? '반 미지정', to: names.get(m.to) ?? '숨긴 반', customers: new Set(), registered: new Set() };
    f.customers.add(m.customerId);
    if (ctx.activities.some(a => a.customerId === m.customerId && a.type === 'registered' && a.programId === m.to)) f.registered.add(m.customerId);
    flows.set(k, f);
  }
  const unassigned = ctx.customers.filter(c => !c.programId).length;
  return { rows, flows: [...flows.values()].map(f => ({ from: f.from, to: f.to, customers: f.customers.size, registered: f.registered.size })).sort((a, b) => b.customers - a.customers), unassigned };
}
