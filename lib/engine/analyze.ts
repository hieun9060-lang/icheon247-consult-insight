import { weekStart, addDays, weekLabel, dayDiff, Unit, periodStart, periodEnd, shiftPeriod, periodLabel, periodShort } from './dates';
import { DEFAULT_CONCEPTS, Concept, DEFAULT_COMPETITORS } from './lexicon';
import { conceptsIn, competitorsIn, sentimentOf, holdReasons, promoMentions, speakerOf, Segment, Sentiment } from './text';
import type { ActType } from './normalize';
import { recontactAnalysis, recontactStatus } from './recontact';

export interface Cust {
  id: number; pseudo: string; course?: string; recontactKind?: string; regType?: string; channel: string; track: string; gender: string; schoolType: string;
  firstInquiryDate: string | null; firstInquiryEstimated: boolean; lastActivityDate: string | null;
  currentStatus: ActType; currentStatusRaw: string; dnc: boolean; nextContactDate?: string | null; recontactRounds?: (string | null)[];
  /** 모집반: 현재 반(행이 들어 있는 시트) · 처음 들어온 반 · 반별 화면에서 다른 반으로 옮겨 간/옮겨 온 경우의 반 이름 */
  programId?: number | null; firstProgramId?: number | null; movedTo?: string; movedFrom?: string;
  /** 모집 연도(2028 = 2026.11~2027.10) */
  season?: number;
  /** 입소일 · 퇴소(1~3차 날짜·구분) */
  admitDate?: string | null; exits?: { date: string | null; kind: string }[];
}
export interface Act { customerId: number; date: string | null; type: ActType; staff: string; source: string; text: string; segments: Segment[]; programId?: number | null }
export interface Move { customerId: number; from: number | null; to: number; date: string | null }
export interface Ctx { customers: Cust[]; activities: Act[]; concepts?: Concept[]; competitors?: string[]; moves?: Move[] }

export const MIN_N = 5; // 이보다 작으면 '표본 부족' 표시
const UNKNOWN = '불명';
const EVENT_TYPES: ActType[] = ['no_answer', 'recontact', 'visit_booked', 'visited', 'applied', 'registered', 'refunded', 'hold'];

export interface WeekMetrics {
  newInquiries: number; newInquiriesEstimated: number; activeCustomers: number; activities: number;
  no_answer: number; recontact: number; recontactDue: number; visit_booked: number; visited: number; applied: number; registered: number; refunded: number; hold: number;
}

function metricsFor(ctx: Ctx, from: string, to: string): WeekMetrics {
  const inRange = (d: string | null) => !!d && d >= from && d <= to;
  // 다른 모집반에서 옮겨 온 고객은 이 반의 신규 문의로 세지 않는다(처음 반에서 이미 셈)
  const newC = ctx.customers.filter(c => !c.movedFrom && inRange(c.firstInquiryDate));
  const acts = ctx.activities.filter(a => inRange(a.date));
  const m: WeekMetrics = {
    newInquiries: newC.length, newInquiriesEstimated: newC.filter(c => c.firstInquiryEstimated).length,
    activeCustomers: new Set(acts.map(a => a.customerId)).size, activities: acts.length,
    no_answer: 0, recontact: 0, recontactDue: ctx.customers.filter(c => !c.dnc && inRange(c.nextContactDate ?? null)).length, visit_booked: 0, visited: 0, applied: 0, registered: 0, refunded: 0, hold: 0,
  };
  for (const t of EVENT_TYPES) (m as unknown as Record<string, number>)[t] = new Set(acts.filter(a => a.type === t).map(a => a.customerId)).size;
  return m;
}

/** 일·주·월 단위 기간 분석. 비교 대상은 바로 앞 기간(전날·지난주·지난달). */
export function period(ctx: Ctx, unit: Unit, anyDate: string) {
  const ws = periodStart(unit, anyDate), we = periodEnd(unit, ws);
  const ps = shiftPeriod(unit, ws, -1), pe = periodEnd(unit, ps);
  const cur = metricsFor(ctx, ws, we), prev = metricsFor(ctx, ps, pe);
  const delta = Object.fromEntries(Object.keys(cur).map(k => [k, (cur as unknown as Record<string, number>)[k] - (prev as unknown as Record<string, number>)[k]]));
  const newC = ctx.customers.filter(c => !c.movedFrom && c.firstInquiryDate && c.firstInquiryDate >= ws && c.firstInquiryDate <= we);
  const channels = countBy(newC.map(c => c.channel || UNKNOWN));
  const sub: Ctx = { ...ctx, activities: ctx.activities.filter(a => a.date && a.date >= ws && a.date <= we) };
  return { unit, weekStart: ws, weekEnd: we, prevStart: ps, prevEnd: pe, label: periodLabel(unit, ws), prevLabel: periodLabel(unit, ps), current: cur, previous: prev, delta, channels, insights: insights(sub), recontact: recontactAnalysis(ctx, ws, we) };
}
export const weekly = (ctx: Ctx, anyDateInWeek: string) => period(ctx, 'week', anyDateInWeek);

export function periodSeries(ctx: Ctx, unit: Unit, endDate: string, n: number) {
  const last = periodStart(unit, endDate);
  return Array.from({ length: n }, (_, i) => {
    const ws = shiftPeriod(unit, last, -(n - 1 - i));
    return { weekStart: ws, label: periodLabel(unit, ws), short: periodShort(unit, ws), ...metricsFor(ctx, ws, periodEnd(unit, ws)) };
  });
}
export const weeklySeries = (ctx: Ctx, endDate: string, weeks = 8) => periodSeries(ctx, 'week', endDate, weeks);

function countBy(xs: string[]) {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n);
}

const everHad = (ctx: Ctx, t: ActType) => new Set(ctx.activities.filter(a => a.type === t).map(a => a.customerId));

function rate(num: number, den: number) {
  return { num, den, pct: den ? Math.round((num / den) * 1000) / 10 : null, small: den < MIN_N };
}

function breakdown(ctx: Ctx, keyOf: (c: Cust) => string) {
  const reg = everHad(ctx, 'registered'), vis = everHad(ctx, 'visited'), vb = everHad(ctx, 'visit_booked'), ref = everHad(ctx, 'refunded'), app = everHad(ctx, 'applied');
  const groups = new Map<string, Cust[]>();
  for (const c of ctx.customers) { const k = keyOf(c) || UNKNOWN; groups.set(k, [...(groups.get(k) ?? []), c]); }
  return [...groups.entries()].map(([key, cs]) => ({
    key, customers: cs.length,
    visitBooked: cs.filter(c => vb.has(c.id)).length, visited: cs.filter(c => vis.has(c.id)).length,
    applied: cs.filter(c => app.has(c.id)).length, registered: cs.filter(c => reg.has(c.id)).length, refunded: cs.filter(c => ref.has(c.id)).length,
    regRate: rate(cs.filter(c => reg.has(c.id)).length, cs.length),
  })).sort((a, b) => b.customers - a.customers);
}

export function cumulative(ctx: Ctx) {
  const n = ctx.customers.length;
  const funnel = [
    { key: 'inquiry', label: '문의 고객', n },
    { key: 'visit_booked', label: '방문 예약', n: everHad(ctx, 'visit_booked').size },
    { key: 'visited', label: '방문 완료', n: everHad(ctx, 'visited').size },
    { key: 'applied', label: '접수', n: everHad(ctx, 'applied').size },
    { key: 'registered', label: '등록', n: everHad(ctx, 'registered').size },
  ];
  const refunded = everHad(ctx, 'refunded').size;
  return {
    customers: n, activities: ctx.activities.length, refunded, dnc: ctx.customers.filter(c => c.dnc).length,
    unknownFirstInquiry: ctx.customers.filter(c => !c.firstInquiryDate).length,
    estimatedFirstInquiry: ctx.customers.filter(c => c.firstInquiryEstimated).length,
    unknownChannel: ctx.customers.filter(c => !c.channel).length,
    funnel, refundRate: rate(refunded, everHad(ctx, 'registered').size),
    status: countBy(ctx.customers.map(c => c.currentStatusRaw || UNKNOWN)),
    byChannel: breakdown(ctx, c => c.channel), byTrack: breakdown(ctx, c => c.track),
    byGender: breakdown(ctx, c => c.gender), byCourse: breakdown(ctx, c => c.course ?? ''), byRecontactKind: breakdown(ctx, c => c.recontactKind ?? ''), byRegType: breakdown(ctx, c => c.regType ?? ''), bySchoolType: breakdown(ctx, c => c.schoolType),
    range: dateRange(ctx),
    recontact: recontactAnalysis(ctx),
  };
}

function dateRange(ctx: Ctx) {
  const ds = ctx.activities.map(a => a.date).filter((d): d is string => !!d).sort();
  return { from: ds[0] ?? null, to: ds[ds.length - 1] ?? null, undated: ctx.activities.filter(a => !a.date).length };
}

interface Evid { pseudo: string; date: string | null; text: string }

export function insights(ctx: Ctx) {
  const concepts = ctx.concepts ?? DEFAULT_CONCEPTS;
  const comps = ctx.competitors ?? DEFAULT_COMPETITORS;
  const byId = new Map(ctx.customers.map(c => [c.id, c]));
  const reg = everHad({ ...ctx, activities: ctx.activities }, 'registered');
  const q = new Map<string, { customers: Set<number>; segs: number; ev: Evid[]; student: number; parent: number }>();
  const g = new Map<string, { customers: Set<number>; segs: number; ev: Evid[] }>();
  const compM = new Map<string, { customers: Set<number>; ev: Evid[] }>();
  const promoM = new Map<string, { customers: Set<number>; ev: Evid[] }>();
  const holdM = new Map<string, { customers: Set<number>; ev: Evid[] }>();
  const perCustSegs = new Map<number, Segment[]>();
  const questionsRaw: { concept: string; text: string }[] = [];
  let qSegs = 0, gSegs = 0, unclassifiedQ = 0;

  for (const a of ctx.activities) {
    const c = byId.get(a.customerId); if (!c) continue;
    const ev = (text: string): Evid => ({ pseudo: c.pseudo, date: a.date, text });
    perCustSegs.set(c.id, [...(perCustSegs.get(c.id) ?? []), ...a.segments]);
    const sp = speakerOf(a.text);
    for (const s of a.segments) {
      const cs = conceptsIn(s.text, concepts);
      if (s.role === 'question') {
        qSegs++;
        if (!cs.length) unclassifiedQ++;
        for (const k of cs) {
          const e = q.get(k) ?? { customers: new Set(), segs: 0, ev: [], student: 0, parent: 0 };
          e.customers.add(c.id); e.segs++; if (e.ev.length < 4) e.ev.push(ev(s.text));
          if (sp === 'student') e.student++; else if (sp === 'parent') e.parent++;
          q.set(k, e); questionsRaw.push({ concept: k, text: s.text });
        }
      } else if (s.role === 'guidance') {
        gSegs++;
        for (const k of cs) {
          const e = g.get(k) ?? { customers: new Set(), segs: 0, ev: [] };
          e.customers.add(c.id); e.segs++; if (e.ev.length < 3) e.ev.push(ev(s.text)); g.set(k, e);
        }
      }
      if (s.role !== 'guidance') for (const comp of competitorsIn(s.text, comps)) {
        const e = compM.get(comp) ?? { customers: new Set(), ev: [] }; e.customers.add(c.id); if (e.ev.length < 3) e.ev.push(ev(s.text)); compM.set(comp, e);
      }
      for (const p of promoMentions(s.text)) {
        const e = promoM.get(p) ?? { customers: new Set(), ev: [] }; e.customers.add(c.id); if (e.ev.length < 3) e.ev.push(ev(s.text)); promoM.set(p, e);
      }
      if (s.role !== 'question') for (const r of holdReasons(s.text)) {
        const e = holdM.get(r) ?? { customers: new Set(), ev: [] }; e.customers.add(c.id); if (e.ev.length < 3) e.ev.push(ev(s.text)); holdM.set(r, e);
      }
    }
  }

  const label = (id: string) => concepts.find(c => c.id === id)?.label ?? id;
  const total = ctx.customers.length;
  const overallReg = rate(ctx.customers.filter(c => reg.has(c.id)).length, total);
  const questionConcepts = [...q.entries()].map(([id, e]) => {
    const asked = [...e.customers];
    return {
      id, label: label(id), customers: e.customers.size, mentions: e.segs, student: e.student, parent: e.parent,
      guidanceMentions: g.get(id)?.segs ?? 0,
      gap: (g.get(id)?.segs ?? 0) < Math.ceil(e.segs / 3), // 질문 대비 안내 기록이 1/3 미만
      regRate: rate(asked.filter(x => reg.has(x)).length, asked.length),
      evidence: e.ev,
    };
  }).sort((a, b) => b.customers - a.customers);

  const sentiment: Record<Sentiment, number> = { positive: 0, negative: 0, hold: 0, unknown: 0 };
  const sentimentEvidence: Record<Sentiment, Evid[]> = { positive: [], negative: [], hold: [], unknown: [] };
  const custIds = new Set(ctx.activities.map(a => a.customerId));
  for (const id of custIds) {
    const r = sentimentOf(perCustSegs.get(id) ?? []);
    sentiment[r.label]++;
    if (r.evidence.length && sentimentEvidence[r.label].length < 3) sentimentEvidence[r.label].push({ pseudo: byId.get(id)!.pseudo, date: null, text: r.evidence[0] });
  }

  const toList = (m: Map<string, { customers: Set<number>; ev: Evid[] }>) =>
    [...m.entries()].map(([key, e]) => ({ key, customers: e.customers.size, regRate: rate([...e.customers].filter(x => reg.has(x)).length, e.customers.size), evidence: e.ev })).sort((a, b) => b.customers - a.customers);

  const promos = toList(promoM);
  const promoCust = new Set([...promoM.values()].flatMap(e => [...e.customers]));
  const nonPromo = ctx.customers.filter(c => !promoCust.has(c.id));

  return {
    customersInScope: custIds.size, totalCustomers: total, overallRegRate: overallReg,
    questionSegments: qSegs, guidanceSegments: gSegs, unclassifiedQuestions: unclassifiedQ,
    questionConcepts,
    guidanceConcepts: [...g.entries()].map(([id, e]) => ({ id, label: label(id), customers: e.customers.size, mentions: e.segs, evidence: e.ev })).sort((a, b) => b.mentions - a.mentions),
    sentiment, sentimentEvidence,
    holdReasons: toList(holdM), competitors: toList(compM), promotions: promos,
    promoEffect: { mentioned: rate([...promoCust].filter(x => reg.has(x)).length, promoCust.size), notMentioned: rate(nonPromo.filter(c => reg.has(c.id)).length, nonPromo.length) },
    aeo: aeoCandidates(questionConcepts, questionsRaw),
  };
}

// AI 검색(AEO/GEO)용 FAQ 후보: 실제 질문 표현을 근거로, 학원명·프로그램명 표기를 통일한 질문 문장 제안
const FAQ_TEMPLATES: Record<string, string> = {
  cost: '이투스247 이천기숙학원 수업료는 얼마이고, 코스별로 비용이 어떻게 다른가요?',
  schedule: '이투스247 이천기숙학원 개강일과 가장 빠른 입소 시기는 언제인가요?',
  dorm: '이투스247 이천기숙학원 기숙사는 남녀가 완전히 분리되어 있나요?',
  manage: '이투스247 이천기숙학원은 휴대폰·외출 등 생활관리를 어떻게 하나요?',
  exam: '이투스247 이천기숙학원은 모의고사를 얼마나 자주 보나요?',
  result: '이투스247 이천기숙학원 재원생의 성적 향상·입시 결과는 어떤가요?',
  program: '이투스247 이천기숙학원 베이직코스와 코스픽 프로그램은 어떻게 다른가요?',
  class: '이투스247 이천기숙학원 수업과 강사진은 어떻게 구성되나요?',
  visit: '이투스247 이천기숙학원 방문상담은 어떻게 예약하나요?',
  brand: '이투스247 이천기숙학원과 다른 이투스 기숙학원은 무엇이 다른가요?',
  transport: '이투스247 이천기숙학원 위치와 셔틀·귀가 교통편은 어떻게 되나요?',
  promo: '이투스247 이천기숙학원 조기등록 할인·장학 혜택은 무엇인가요?',
};
function aeoCandidates(qc: { id: string; label: string; customers: number; mentions: number; gap: boolean }[], raw: { concept: string; text: string }[]) {
  return qc.slice(0, 10).map(c => ({
    concept: c.id, label: c.label, customers: c.customers, mentions: c.mentions,
    faq: FAQ_TEMPLATES[c.id] ?? `이투스247 이천기숙학원 ${c.label} 관련 자주 묻는 질문`,
    realPhrasings: [...new Set(raw.filter(r => r.concept === c.id).map(r => r.text))].slice(0, 4),
    needsAnswer: c.gap,
  }));
}

/** 다음 상담 대상: 재컨택 금지 제외 · 미등록 · (재컨택 예정일 도래/임박 또는 보류·방문예약 또는 최근 활동 후 경과) */
export function followUps(ctx: Ctx, today: string, staleDays = 7) {
  const reg = everHad(ctx, 'registered');
  const rs = recontactStatus(ctx);
  const soon = addDays(today, 3);
  return ctx.customers
    .filter(c => !c.dnc && !c.movedTo && c.currentStatus !== 'refunded' && (!reg.has(c.id) || (c.nextContactDate && c.nextContactDate <= soon)))
    .map(c => ({ ...c, idleDays: c.lastActivityDate ? dayDiff(today, c.lastActivityDate) : null,
      round: rs.get(c.id)?.rounds ?? 0, lastRecontact: rs.get(c.id)?.last ?? null,
      due: c.nextContactDate ? (c.nextContactDate < today ? 'overdue' : c.nextContactDate <= soon ? 'soon' : 'later') as 'overdue' | 'soon' | 'later' : null }))
    .filter(c => c.due === 'overdue' || c.due === 'soon' || (c.due !== 'later' && (c.idleDays == null || c.idleDays >= staleDays || c.currentStatus === 'hold' || c.currentStatus === 'visit_booked')))
    .sort((a, b) => {
      const rank = (x: typeof a) => (x.due === 'overdue' ? 0 : x.due === 'soon' ? 1 : 2);
      return rank(a) - rank(b) || (a.nextContactDate ?? '9').localeCompare(b.nextContactDate ?? '9') || (b.idleDays ?? 999) - (a.idleDays ?? 999);
    });
}
