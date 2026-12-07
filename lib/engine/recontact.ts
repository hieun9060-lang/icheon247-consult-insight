import type { Ctx } from './analyze';
import { competitorsIn } from './text';
import { DEFAULT_COMPETITORS } from './lexicon';

/**
 * 재컨택 분석.
 * 상담 시트는 '재컨택일'을 덮어쓰지만, 업로드할 때마다 그 시점의 (재컨택일, 재컨택 구분)을 기록해 두므로
 * 앱 안에서는 고객별 재컨택 이력이 차례로 쌓인다. 날짜가 다른 기록을 순서대로 1차·2차·3차…로 본다.
 * '재컨택 발신' 칸의 "12/5 상담원) 내용" 줄도 같은 이력으로 합친다(같은 날짜면 하나로).
 */
export const RESULT_PREFIX = '재컨택 결과: ';

export const OUTCOMES = ['등록', '방문·방문예약', '보류·고민', '성적 발표 후', '타학원', '비용 부담', '부재', '재컨택 금지', '기타'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export function outcomeOf(text: string): Outcome {
  const t = text.replace(/\s/g, '');
  if (/금지|거부|원치않|연락하지말/.test(t)) return '재컨택 금지';
  if (/등록(완료|함|확정)?$|^등록|결제완료/.test(t)) return '등록';
  if (/타학원|타기숙|다른(학원|기숙)|타지점/.test(t) || competitorsIn(text, DEFAULT_COMPETITORS).length) return '타학원';
  if (/방문|내방|투어|예약/.test(t)) return '방문·방문예약';
  if (/성적|수능|가채점|성적표|결과(후|이후|나오|발표)/.test(t)) return '성적 발표 후';
  if (/부재|안받|미응답|통화불가|연결안|무응답/.test(t)) return '부재';
  if (/비용|가격|비싸|부담|할인/.test(t)) return '비용 부담';
  if (/고민|보류|상의|생각|미정|검토|알아보/.test(t)) return '보류·고민';
  return '기타';
}

/** "타학원(메가스터디)" 같은 표기에서 학원 이름 추출 */
export function competitorOf(text: string): string | null {
  const m = text.match(/타\s?(?:학원|기숙)\s*[(\[]\s*([^)\]]+)\s*[)\]]/);
  if (m) return m[1].trim();
  const c = competitorsIn(text, DEFAULT_COMPETITORS);
  return c[0] ?? null;
}

export interface RcEvent { customerId: number; date: string; outcome: Outcome; raw: string; round: number }

export function recontactEvents(ctx: Ctx): Map<number, RcEvent[]> {
  const byCust = new Map<number, Map<string, { outcome: Outcome; raw: string; fromColumn: boolean }>>();
  for (const a of ctx.activities) {
    if (a.type !== 'recontact' || !a.date) continue;
    const fromColumn = a.text.startsWith(RESULT_PREFIX);
    const raw = fromColumn ? a.text.slice(RESULT_PREFIX.length) : a.text.replace(/^재컨택\s*\d?차?$/, '');
    const m = byCust.get(a.customerId) ?? new Map();
    const prev = m.get(a.date);
    // 같은 날짜면 '재컨택 구분' 칸의 결과를 우선
    if (!prev || (fromColumn && !prev.fromColumn)) m.set(a.date, { outcome: outcomeOf(raw || '기타'), raw: raw || '(내용 없음)', fromColumn });
    byCust.set(a.customerId, m);
  }
  const out = new Map<number, RcEvent[]>();
  for (const [cid, m] of byCust) {
    const evs = [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v], i) => ({ customerId: cid, date, outcome: v.outcome, raw: v.raw, round: i + 1 }));
    out.set(cid, evs);
  }
  return out;
}

const rate = (num: number, den: number) => ({ num, den, pct: den ? Math.round((num / den) * 1000) / 10 : null, small: den < 5 });

export function recontactAnalysis(ctx: Ctx, from?: string, to?: string) {
  const evMap = recontactEvents(ctx);
  const pseudo = new Map(ctx.customers.map(c => [c.id, c.pseudo]));
  const inRange = (d: string) => (!from || d >= from) && (!to || d <= to);
  const all = [...evMap.values()].flat().filter(e => inRange(e.date));
  const firstOf = (t: string) => { const m = new Map<number, string>(); for (const a of ctx.activities) if (a.type === t && a.date) { const p = m.get(a.customerId); if (!p || a.date < p) m.set(a.customerId, a.date); } return m; };
  const reg = firstOf('registered'), vis = firstOf('visited'), vb = firstOf('visit_booked');

  const countOutcomes = (evs: RcEvent[]) => OUTCOMES.map(o => ({ key: o, n: evs.filter(e => e.outcome === o).length })).filter(x => x.n);
  const evidence = (o: Outcome) => all.filter(e => e.outcome === o).slice(0, 4).map(e => ({ pseudo: pseudo.get(e.customerId) ?? '', date: e.date, text: e.raw }));

  const roundRows = [1, 2, 3].map(r => {
    const evs = all.filter(e => (r < 3 ? e.round === r : e.round >= 3));
    const custs = [...new Set(evs.map(e => e.customerId))];
    const after = (m: Map<number, string>) => custs.filter(c => { const d = m.get(c); const e = evs.find(x => x.customerId === c)!; return d && d >= e.date; }).length;
    return { round: r < 3 ? `${r}차` : '3차 이상', events: evs.length, customers: custs.length, outcomes: countOutcomes(evs),
      visitAfter: custs.filter(c => { const e = evs.find(x => x.customerId === c)!; return (vb.get(c) ?? '') >= e.date || (vis.get(c) ?? '') >= e.date; }).length,
      registeredAfter: after(reg), regRate: rate(after(reg), custs.length) };
  });

  const recontacted = new Set(all.map(e => e.customerId));
  const comp = new Map<string, number>();
  for (const e of all) if (e.outcome === '타학원') { const c = competitorOf(e.raw) ?? '학원명 미기재'; comp.set(c, (comp.get(c) ?? 0) + 1); }
  // 마지막 재컨택 결과(고객별 최신) — 지금 어디에 머물러 있는지
  const latest = [...evMap.values()].map(evs => evs.filter(e => inRange(e.date)).at(-1)).filter((e): e is RcEvent => !!e);
  const notRc = ctx.customers.filter(c => !evMap.has(c.id));
  const gaps: number[] = [];
  for (const evs of evMap.values()) for (let i = 1; i < evs.length; i++) gaps.push((Date.parse(evs[i].date) - Date.parse(evs[i - 1].date)) / 86400000);

  return {
    recorded: all.length > 0,
    events: all.length, customers: recontacted.size,
    perCustomer: recontacted.size ? Math.round((all.length / recontacted.size) * 10) / 10 : 0,
    outcomes: countOutcomes(all).map(x => ({ ...x, evidence: evidence(x.key as Outcome) })),
    latestOutcomes: countOutcomes(latest),
    rounds: roundRows,
    competitors: [...comp.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
    regRecontacted: rate([...recontacted].filter(c => reg.has(c)).length, recontacted.size),
    regNotRecontacted: rate(notRc.filter(c => reg.has(c.id)).length, notRc.length),
    avgGapDays: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
  };
}

/** 고객별 지금까지 재컨택 횟수와 마지막 결과 */
export function recontactStatus(ctx: Ctx) {
  const m = new Map<number, { rounds: number; last: RcEvent | null }>();
  for (const [cid, evs] of recontactEvents(ctx)) m.set(cid, { rounds: evs.length, last: evs.at(-1) ?? null });
  return m;
}
