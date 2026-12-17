import { period, periodSeries, cumulative, insights, followUps, Ctx, MIN_N } from './analyze';
import { recontactAnalysis, OUTCOMES } from './recontact';
import { conceptsIn } from './text';
import { DEFAULT_CONCEPTS } from './lexicon';
import { addDays, Unit, UNIT_WORDS, shiftPeriod, lastYearSame } from './dates';
import { multiCumulativeCompare, type SeasonData } from './seasons';
import { intentsInRange } from './intents';

type Rate = { num: number; den: number; pct: number | null; small: boolean };
export const fmtRate = (r: Rate) => (r.den === 0 ? '불명(n=0)' : `${r.pct}% (${r.num}/${r.den})${r.small ? ' ⚠표본 부족' : ''}`);
const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export interface GuideRow { concept: string; question: string; answer: string; checks?: string | null }
export interface ReportNotes { highlights?: string; improvements?: string; plans?: string; updatedBy?: string; updatedAt?: string }
export interface ActionRow { title: string; owner?: string | null; due?: string | null; status: string }

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
const pctTxt = (n: number, d: number) => (d ? `${pct(n, d)}% (${n}/${d})` : '불명(n=0)');
const arrow = (d: number) => (d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : '–');

/** 해당 주에 소비자가 직접 한 질문을 주제별로 추림(중복 제거, 구체적인 문장 우선) */
export function weekQuestions(ctx: Ctx, from: string, to: string, perTopic = 3) {
  const concepts = ctx.concepts ?? DEFAULT_CONCEPTS;
  const byTopic = new Map<string, Map<string, { text: string; customers: Set<number> }>>();
  const unclassified = new Map<string, { text: string; customers: Set<number> }>();
  for (const a of ctx.activities) {
    if (!a.date || a.date < from || a.date > to) continue;
    for (const sg of a.segments) {
      if (sg.role !== 'question') continue;
      const text = sg.text.replace(/\s*(문의|문의함|문의하심|여부)\s*$/, '').trim();
      if (text.length < 3) continue;
      const key = text.replace(/\s/g, '');
      const cs = conceptsIn(sg.text, concepts);
      const targets = cs.length ? cs.map(c => byTopic.get(c) ?? byTopic.set(c, new Map()).get(c)!) : [unclassified];
      for (const m of targets) { const e = m.get(key) ?? { text, customers: new Set<number>() }; e.customers.add(a.customerId); m.set(key, e); }
    }
  }
  const pick = (m: Map<string, { text: string; customers: Set<number> }>) =>
    [...m.values()].sort((x, y) => y.customers.size - x.customers.size || y.text.length - x.text.length).slice(0, perTopic).map(e => ({ text: e.text, customers: e.customers.size }));
  const topics = [...byTopic.entries()].map(([id, m]) => ({ id, label: concepts.find(c => c.id === id)?.label ?? id, customers: new Set([...m.values()].flatMap(e => [...e.customers])).size, samples: pick(m) }))
    .sort((x, y) => y.customers - x.customers);
  return { topics, unclassified: pick(unclassified) };
}

export function directorReport(ctx: Ctx, anyDate: string, guides: GuideRow[] = [], withEvidence = true, notes: ReportNotes = {}, actions: ActionRow[] = [], today?: string, unit: Unit = 'week',
  extra: { scopeName?: string; prevCtx?: Ctx; season?: number; years?: SeasonData[]; programRows?: { name: string; m: { newInquiries: number; activeCustomers: number; visit_booked: number; visited: number; registered: number; recontact: number }; moves: { out: number; outRegistered: number; in: number }; topQuestions: string[] }[] } = {}) {
  const W = UNIT_WORDS[unit];
  const w = period(ctx, unit, anyDate);
  const c = cumulative(ctx);
  const ins = w.insights;
  const all = insights(ctx);
  const series = periodSeries(ctx, unit, w.weekStart, W.avgN + 1);
  const prev4 = series.slice(0, W.avgN);
  const avg4 = (k: keyof typeof w.current) => Math.round((prev4.reduce((s, x) => s + (x as unknown as Record<string, number>)[k], 0) / W.avgN) * 10) / 10;
  // 최근 N기간 / 그 전 N기간 (신규 문의 묶음 전환율용)
  const recentFrom = shiftPeriod(unit, w.weekStart, -(W.avgN - 1)), beforeFrom = shiftPeriod(unit, w.weekStart, -(2 * W.avgN - 1)), beforeTo = addDays(recentFrom, -1);
  const prevIns = insights({ ...ctx, activities: ctx.activities.filter(a => a.date && a.date >= w.prevStart && a.date <= w.prevEnd) });
  const prevRc = recontactAnalysis(ctx, w.prevStart, w.prevEnd);
  const wq = weekQuestions(ctx, w.weekStart, w.weekEnd);
  const fu = followUps(ctx, today ?? w.weekEnd);
  const cur = w.current, prv = w.previous;

  // ---------- 자동 진단(개선 필요사항 / 대응 방향 초안) ----------
  const issues: { title: string; detail: string; action: string }[] = [];
  const gapTopics = ins.questionConcepts.filter(q => q.gap && q.customers >= 2);
  if (gapTopics.length) issues.push({ title: '질문은 많은데 안내 기록이 부족한 주제', detail: gapTopics.map(q => `${q.label}(${q.customers}명 질문, 안내 ${q.guidanceMentions}회)`).join(', '),
    action: `상담팀 회의에서 ${gapTopics.map(q => q.label).join('·')} 표준 답변을 정해 응대 가이드에 등록하고, 홈페이지 FAQ·블로그 콘텐츠로 선제 안내` });
  const noGuide = intentsInRange(ctx, w.weekStart, w.weekEnd, guides, { from: w.prevStart, to: w.prevEnd }).slice(0, 5).filter(it => !it.teamEdited);
  if (noGuide.length) issues.push({ title: '자주 나온 질문·고민 중 팀 확정 응대 문구가 없는 것', detail: noGuide.map(it => `${it.label}(${it.customers}명)`).join(', '), action: '상담팀 회의에서 3번 권장 응대 문구를 검토·확정해 상담원 간 안내 내용을 통일' });
  if (cur.activeCustomers >= 5 && cur.no_answer / cur.activeCustomers >= 0.3) issues.push({ title: '부재 비율이 높음', detail: `${W.cur} 상담 고객 ${cur.activeCustomers}명 중 부재 ${cur.no_answer}명(${pct(cur.no_answer, cur.activeCustomers)}%)`,
    action: '통화 시간대를 오후·저녁으로 분산하고, 부재 시 문자(방문 예약 링크) 후속 안내' });
  const coh = (() => { const ids = new Set(ctx.customers.filter(x => !x.movedFrom && x.firstInquiryDate && x.firstInquiryDate >= recentFrom && x.firstInquiryDate <= w.weekEnd).map(x => x.id)); const v = new Set(ctx.activities.filter(a => ids.has(a.customerId) && (a.type === 'visit_booked' || a.type === 'visited')).map(a => a.customerId)); return { n: ids.size, v: v.size }; })();
  if (coh.n >= 10 && coh.v / coh.n < 0.25) issues.push({ title: '문의 대비 방문 전환이 낮음', detail: `${W.recent} 신규 문의 ${coh.n}명 중 방문(예약 포함) ${coh.v}명(${pct(coh.v, coh.n)}%)`,
    action: '첫 상담 마무리에서 방문상담 날짜를 바로 잡도록 스크립트 보강, 방문 예약자 대상 전일 확인 연락' });
  const rcTa = w.recontact.outcomes.find(o => o.key === '타학원')?.n ?? 0;
  if (rcTa > 0) issues.push({ title: '재컨택 중 타학원 이탈 발생', detail: `${W.cur} ${rcTa}건${w.recontact.competitors.length ? ` (${w.recontact.competitors.map(x => x.key).join(', ')})` : ''}`,
    action: '이탈 학원과의 차이(관리·시설·코스픽·수강료) 비교 자료를 상담 자료에 추가하고, 비교 중 고객에게 우선 재컨택' });
  const rcScore = w.recontact.outcomes.find(o => o.key === '성적 발표 후')?.n ?? 0;
  if (rcScore > 0) issues.push({ title: '성적 발표 후 결정하겠다는 고객', detail: `${W.cur} ${rcScore}건`, action: '성적 발표 직후 1~2일 안에 재컨택 일정을 잡고, 성적대별 반·코스 안내 자료 준비' });
  const hold = ins.holdReasons.filter(h => h.customers >= 2);
  if (hold.length) issues.push({ title: '보류 사유', detail: hold.map(h => `${h.key} ${h.customers}명`).join(', '),
    action: hold.map(h => h.key === '비용 부담' ? '할인·분납 안내 스크립트 정리' : h.key === '가족 상의' ? '부모 동반 방문상담 제안' : h.key === '타 기숙 비교' ? '비교표 제공' : h.key === '수능 결과 대기' ? '성적 발표 후 재컨택 예약' : '재컨택 일정 지정').join(' · ') });
  const overdue = fu.filter(x => x.due === 'overdue').length;
  const stale = fu.filter(x => (x.idleDays ?? 0) >= 14).length;
  if (overdue || stale) issues.push({ title: '연락이 밀린 고객', detail: `재컨택 예정일 지남 ${overdue}명 · 2주 이상 연락 없음 ${stale}명`, action: '다음 상담 대상 목록 기준으로 담당자별 배분 후 빠른 시일 안에 연락' });
  if (c.unknownChannel / Math.max(1, c.customers) > 0.3) issues.push({ title: '데이터 품질: 상담 구분 미기재', detail: `전체 ${c.customers}명 중 ${c.unknownChannel}명`, action: '상담 시트 상담 구분(전화·방문·온라인) 칸 필수 입력' });

  const L: string[] = [];
  L.push(`# 이투스247 이천기숙학원 상담 ${W.reportTitle}${extra.scopeName ? ` — ${extra.scopeName}` : ''}`, '');
  L.push(`- 대상 기간: **${w.label}** · 비교: ${W.prev}(${w.prevLabel}), ${W.avg}`);
  L.push(`- 자료 범위: ${c.range.from ?? '불명'} ~ ${c.range.to ?? '불명'} · 누적 고객 ${c.customers}명`, '');

  // 전체 보고서: 모집반별 요약
  if (extra.programRows?.length) {
    L.push(`## 모집반별 요약 (${W.cur})`, '', '| 모집반 | 신규 문의 | 상담한 고객 | 방문 예약 | 방문 완료 | 등록 | 재컨택 | 다른 반으로 이동 | 다른 반에서 이동 | 많이 물은 주제 |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---|');
    for (const r of extra.programRows) L.push(`| ${r.name} | ${r.m.newInquiries} | ${r.m.activeCustomers} | ${r.m.visit_booked} | ${r.m.visited} | ${r.m.registered} | ${r.m.recontact} | ${r.moves.out}${r.moves.outRegistered ? `(등록 ${r.moves.outRegistered})` : ''} | ${r.moves.in} | ${r.topQuestions.join(', ') || '-'} |`);
    L.push('', '> 반별 숫자는 그 반 시트로 올린 기록 기준입니다. 두 반에 기록이 있는 고객은 반마다 세므로 반별 합계가 아래 전체 숫자보다 클 수 있습니다.', '');
  }

  // 1. 주요 실적
  L.push('## 1. 주요 실적', '');
  // 2개년 비교: 전년 모집 연도의 같은 시점 기간
  const ly = extra.prevCtx ? period(extra.prevCtx, unit, lastYearSame(unit, anyDate)) : null;
  if (ly) L.push(`| 지표 | ${W.cur} | ${W.prev} | 증감 | ${W.avg} | 전년 동기(${ly.label}) | 전년 대비 |`, '|---|---:|---:|---:|---:|---:|---:|');
  else L.push(`| 지표 | ${W.cur} | ${W.prev} | 증감 | ${W.avg} |`, '|---|---:|---:|---:|---:|');
  const rows: [string, keyof typeof cur][] = [['신규 문의 고객', 'newInquiries'], ['상담한 고객', 'activeCustomers'], ['방문 예약', 'visit_booked'], ['방문 완료', 'visited'], ['접수', 'applied'], ['등록', 'registered'], ['환불·취소', 'refunded'], ['재컨택', 'recontact'], ['부재', 'no_answer']];
  for (const [l, k] of rows) L.push(`| ${l} | ${cur[k]} | ${prv[k]} | ${arrow(w.delta[k])} | ${avg4(k)} |${ly ? ` ${ly.current[k]} | ${arrow(cur[k] - ly.current[k])} |` : ''}`);
  L.push('');
  // 전환율은 같은 고객 집단(최초 문의 시점 기준)으로 계산 — 주 단위 건수끼리 나누면 100%를 넘을 수 있음
  const cohort = (from: string, to: string) => {
    const ids = new Set(ctx.customers.filter(x => !x.movedFrom && x.firstInquiryDate && x.firstInquiryDate >= from && x.firstInquiryDate <= to).map(x => x.id));
    const had = (t: string) => new Set(ctx.activities.filter(a => ids.has(a.customerId) && a.type === t).map(a => a.customerId));
    const v = new Set([...had('visit_booked'), ...had('visited')]);
    return { n: ids.size, visit: v.size, reg: had('registered').size };
  };
  const c1 = cohort(w.weekStart, w.weekEnd), c4 = cohort(recentFrom, w.weekEnd), c4p = cohort(beforeFrom, beforeTo);
  L.push(`- ${W.cur} 신규 문의 ${c1.n}명 → 현재까지 방문(예약 포함) ${pctTxt(c1.visit, c1.n)} · 등록 ${pctTxt(c1.reg, c1.n)}`);
  L.push(`- ${W.recent} 신규 문의 ${c4.n}명 → 방문(예약 포함) ${pctTxt(c4.visit, c4.n)} · 등록 ${pctTxt(c4.reg, c4.n)} (${W.before}: 방문 ${pctTxt(c4p.visit, c4p.n)} · 등록 ${pctTxt(c4p.reg, c4p.n)})`);
  L.push(`- 누적: 문의 ${c.funnel[0].n} → 방문 예약 ${c.funnel[1].n} → 방문 ${c.funnel[2].n} → 접수 ${c.funnel[3].n} → 등록 ${c.funnel[4].n} (문의 대비 등록 ${pctTxt(c.funnel[4].n, c.funnel[0].n)}) · 환불·취소 ${c.refunded}`);
  if (c.byRegType.some(b => b.key !== '불명')) L.push(`- 누적 등록 구분: ${c.byRegType.filter(b => b.key !== '불명').map(b => `${b.key} ${b.registered}명`).join(', ')}`);
  if (w.channels.length) L.push(`- ${W.cur} 신규 문의 상담 구분: ${w.channels.map(x => `${x.key} ${x.n}`).join(', ')}`);
  L.push('');
  if (notes.highlights) L.push('**팀 코멘트**', '', notes.highlights, '');

  // 2. 주요 소비자 변화
  L.push(`## 2. 주요 소비자 변화 (${W.prev} 대비)`, '');
  const prevMap = new Map(prevIns.questionConcepts.map(q => [q.id, q.customers]));
  const changes = ins.questionConcepts.map(q => ({ label: q.label, now: q.customers, before: prevMap.get(q.id) ?? 0 }))
    .concat(prevIns.questionConcepts.filter(q => !ins.questionConcepts.some(x => x.id === q.id)).map(q => ({ label: q.label, now: 0, before: q.customers })))
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before));
  if (changes.length) {
    L.push(`| 관심 주제 | ${W.cur} | ${W.prev} | 변화 |`, '|---|---:|---:|---|');
    for (const x of changes.slice(0, 8)) L.push(`| ${x.label} | ${x.now}명 | ${x.before}명 | ${x.before === 0 && x.now > 0 ? '새로 등장' : arrow(x.now - x.before)} |`);
    L.push('');
  } else L.push('- 두 기간 모두 분류된 질문 없음', '');
  const s0 = ins.sentiment, s1 = prevIns.sentiment;
  L.push(`- 반응(고객 수): 긍정 ${s0.positive}(${arrow(s0.positive - s1.positive)}) · 부정 ${s0.negative}(${arrow(s0.negative - s1.negative)}) · 보류 ${s0.hold}(${arrow(s0.hold - s1.hold)}) · 불명 ${s0.unknown}`);
  L.push(`- 보류 사유: ${ins.holdReasons.map(h => `${h.key} ${h.customers}명`).join(', ') || '없음'}`);
  L.push(`- 타 기숙·브랜드 비교: ${ins.competitors.map(h => `${h.key} ${h.customers}명`).join(', ') || '없음'} (${W.prev} ${prevIns.competitors.reduce((s, h) => s + h.customers, 0)}명)`);
  L.push(`- 할인·프로모션 언급: ${ins.promotions.map(h => `${h.key} ${h.customers}명`).join(', ') || '없음'}`);
  const st = ins.questionConcepts.reduce((a, q) => ({ s: a.s + q.student, p: a.p + q.parent }), { s: 0, p: 0 });
  if (st.s + st.p) L.push(`- 질문한 사람: 학생 ${st.s} · 학부모 ${st.p} (화자가 드러난 문장 기준)`);
  L.push('');

  // 3. 이번 주 고객 질문과 권장 응대 — 질문 현황 · 응대 가이드 · 상담팀 확인 사항을 한 곳에
  const intents = intentsInRange(ctx, w.weekStart, w.weekEnd, guides, { from: w.prevStart, to: w.prevEnd }).slice(0, 10);
  const cell = (s: string) => s.replace(/\r?\n+/g, ' ').replace(/\|/g, '／').trim();
  L.push(`## 3. ${W.cur} 고객 질문과 권장 응대`, '');
  if (!intents.length && !wq.unclassified.length) L.push(`- ${W.cur} 상담 기록에서 찾은 고객 질문·고민 없음`, '');
  if (intents.length) {
    L.push('### 질문 유형 및 발생 현황', '', `| 구분 | 학생·학부모 질문 | ${W.cur} 문의 | ${W.prev} 대비 | 유형 | 문구 상태 |`, '|---|---|---:|---:|---|---|');
    intents.forEach((it, i) => { const d = it.customers - it.prevCustomers;
      L.push(`| Q${i + 1} | ${cell(it.question)} | ${it.customers}명 | ${arrow(d)}${d ? '명' : ''} | ${it.label} | ${it.teamEdited ? '팀 확정 문구' : '기본 문구·팀 검토 필요'} |`); });
    L.push('', '### 권장 응대', '', '| 구분 | 실제 문의 표현 예시 | 권장 응대 |', '|---|---|---|');
    intents.forEach((it, i) => L.push(`| Q${i + 1} | ${it.phrasings.length ? it.phrasings.slice(0, 3).map(p => `"${cell(p)}"`).join('<br>') : '-'} | ${cell(it.answer)} |`));
    L.push('');
  }
  if (intents.length || wq.unclassified.length) {
    L.push('### 상담팀 확인 사항', '');
    if (intents.length) {
      L.push('| 구분 | 유형 | 상담 때 추가로 확인할 것 |', '|---|---|---|');
      intents.forEach((it, i) => L.push(`| Q${i + 1} | ${it.label} | ${cell(it.checks) || '-'} |`));
      L.push('');
      const draft = intents.map((it, i) => ({ it, q: `Q${i + 1}` })).filter(x => !x.it.teamEdited);
      const blanks = intents.map((it, i) => ({ it, q: `Q${i + 1}` })).filter(x => /\[확인:/.test(x.it.answer));
      if (draft.length) L.push(`- **응대 문구 확정 필요**: ${draft.map(x => `${x.q} ${x.it.label}`).join(', ')} — 기본 문구라 상담팀 회의에서 검토 후 확정`);
      if (blanks.length) L.push(`- **학원 정보 채우기**: ${blanks.map(x => x.q).join(', ')} — 문구의 [확인: …] 부분을 수강료·일정 같은 운영 정보로 채우기`);
    }
    if (wq.unclassified.length) {
      L.push('- **유형에 들어가지 않은 질문** — 응대 문구를 따로 정해야 하는지 확인');
      for (const q of wq.unclassified) L.push(`  - "${q.text}"${q.customers > 1 ? ` — ${q.customers}명` : ''}`);
    }
    L.push('', `> 질문 ${ins.questionSegments}건(주제 불명 ${ins.unclassifiedQuestions}건). 실제 표현은 개인정보를 가린 원문입니다. 응대 문구는 '상담팀 회의' 화면에서 확정하면 다음 보고서부터 그대로 실립니다.`, '');
  }

  // 4. 재컨택 결과
  L.push('## 4. 재컨택 결과', '');
  const wr = w.recontact;
  if (wr.recorded) {
    L.push(`- ${W.cur} ${wr.events}건(고객 ${wr.customers}명) · ${W.prev} ${prevRc.events}건`);
    L.push('', `| 결과 | ${W.cur} | ${W.prev} |`, '|---|---:|---:|');
    for (const o of OUTCOMES) { const a = wr.outcomes.find(x => x.key === o)?.n ?? 0, b = prevRc.outcomes.find(x => x.key === o)?.n ?? 0; if (a || b) L.push(`| ${o} | ${a} | ${b} |`); }
    if (wr.competitors.length) L.push('', `- 타학원: ${wr.competitors.map(x => `${x.key} ${x.n}`).join(', ')}`);
  } else L.push(`- ${W.cur} 재컨택 기록 없음`);
  const rc = c.recontact;
  if (rc.recorded) {
    L.push('', `- 누적: 재컨택 ${rc.events}건 · 고객 ${rc.customers}명 · 재컨택한 고객 등록률 ${fmtRate(rc.regRecontacted)} / 재컨택 없는 고객 ${fmtRate(rc.regNotRecontacted)}`);
    L.push('', '| 차수 | 고객 | 이후 방문 | 이후 등록 | 이후 등록률 |', '|---|---:|---:|---:|---|');
    for (const r of rc.rounds) L.push(`| ${r.round} | ${r.customers} | ${r.visitAfter} | ${r.registeredAfter} | ${fmtRate(r.regRate)} |`);
  }
  L.push('');

  // 5. 개선 필요사항
  L.push('## 5. 개선 필요사항', '');
  if (notes.improvements) L.push(notes.improvements, '');
  if (issues.length) {
    if (notes.improvements) L.push('**데이터에서 발견된 항목(자동)**', '');
    issues.forEach((x, i) => L.push(`${i + 1}. **${x.title}** — ${x.detail}`));
  } else if (!notes.improvements) L.push(`- ${W.cur} 자동 진단 항목 없음`);
  L.push('');

  // 6. 향후 대응방향
  L.push('## 6. 향후 대응방향', '');
  if (notes.plans) L.push(notes.plans, '');
  if (issues.length) {
    if (notes.plans) L.push('**제안(자동)**', '');
    issues.forEach((x, i) => L.push(`${i + 1}. ${x.action}`));
  }
  const open = actions.filter(a => a.status !== 'done');
  if (open.length) {
    L.push('', '**진행 중인 실행과제**', '', '| 과제 | 담당 | 기한 | 상태 |', '|---|---|---|---|');
    for (const a of open.slice(0, 10)) L.push(`| ${a.title} | ${a.owner ?? ''} | ${a.due ?? ''} | ${a.status === 'doing' ? '진행' : '할 일'} |`);
  }
  L.push('');

  // 부록
  // 연도별 비교 요약(비교 모드에서만)
  if (extra.years && extra.years.length > 1) {
    const y = multiCumulativeCompare(extra.years, today && today < w.weekEnd ? today : w.weekEnd);
    const pc = (c: number, p: number) => (p ? `${c - p >= 0 ? '+' : ''}${Math.round(((c - p) / p) * 1000) / 10}%` : c ? '새로 생김' : '–');
    L.push(`## 7. ${y.seasons.length}개년 비교 — ${y.seasons.map(s => `${s} 모집`).join(' vs ')} (같은 시점까지 누적)`, '');
    L.push(`- 기준: ${y.seasons.map((s, i) => `${s} 모집 ${s - 2}-11-01 ~ ${y.days[i]}`).join(' / ')}`, '');
    L.push(`| 단계 | ${y.seasons.map(s => `${s} 모집`).join(' | ')} | 전년 대비 | 증감률 |`, `|---|${y.seasons.map(() => '---:').join('|')}|---:|---:|`);
    for (const f of y.funnel) L.push(`| ${f.label} | ${f.vals.join(' | ')} | ${arrow(f.vals[0] - f.vals[1])} | ${pc(f.vals[0], f.vals[1])} |`);
    L.push('', `| 지난 모집 연도 최종(10/31) | ${y.seasons.slice(1).map(s => `${s} 모집`).join(' | ')} | ${y.seasons[0]} 모집 진행률(전년 최종 대비) |`, `|---|${y.seasons.slice(1).map(() => '---:').join('|')}|---:|`);
    for (const f of y.final) { const cur = y.funnel.find(x => x.key === f.key)!.vals[0]; L.push(`| ${f.label} | ${f.vals.slice(1).join(' | ')} | ${f.vals[1] ? `${Math.round((cur / f.vals[1]) * 1000) / 10}%` : '–'} |`); }
    const up = y.intents.filter(i => i.vals[0] > i.vals[1]).sort((a, b) => (b.vals[0] - b.vals[1]) - (a.vals[0] - a.vals[1])).slice(0, 3);
    const down = y.intents.filter(i => i.vals[0] < i.vals[1]).sort((a, b) => (a.vals[0] - a.vals[1]) - (b.vals[0] - b.vals[1])).slice(0, 3);
    L.push('');
    if (up.length) L.push(`- 전년보다 늘어난 고객 질문·고민: ${up.map(i => `${i.label} ${i.vals.slice().reverse().join('→')}명`).join(', ')}`);
    if (down.length) L.push(`- 전년보다 줄어든 고객 질문·고민: ${down.map(i => `${i.label} ${i.vals.slice().reverse().join('→')}명`).join(', ')}`);
    L.push('', '> 같은 학생도 모집 연도가 다르면 따로 셉니다. 지난 모집 연도 재컨택은 시트에 남은 값 기준이라 참고용입니다.', '');
  }

  L.push('## 부록 A. 누적 세부', '');
  L.push('### 상담 구분(전화·방문·온라인)별', '', '| 상담 구분 | 고객 | 방문 | 등록 | 등록률 |', '|---|---:|---:|---:|---|');
  for (const b of c.byChannel) L.push(`| ${b.key} | ${b.customers} | ${b.visited} | ${b.registered} | ${fmtRate(b.regRate)} |`);
  if (c.byCourse.some(b => b.key !== '불명')) { L.push('', '### 코스픽별', '', '| 코스 | 고객 | 방문 | 등록 | 환불·취소 |', '|---|---:|---:|---:|---:|'); for (const b of c.byCourse) L.push(`| ${b.key} | ${b.customers} | ${b.visited} | ${b.registered} | ${b.refunded} |`); }
  L.push('', '### 질문 주제별 등록률', '', '| 주제 | 물어본 고객 | 등록률 |', '|---|---:|---|');
  for (const q of all.questionConcepts.slice(0, 10)) L.push(`| ${q.label} | ${q.customers} | ${fmtRate(q.regRate)} |`);
  L.push('', `> 전체 등록률 ${fmtRate(all.overallRegRate)}. 표본 ${MIN_N}명 미만은 해석하지 마세요. 상관관계이며 원인이 아닙니다.`, '');
  L.push('## 부록 B. AI 검색(AEO) 답변 콘텐츠 후보', '');
  for (const a of all.aeo.slice(0, 6)) {
    const g = guides.find(x => x.concept === a.concept);
    L.push(`- **${a.faq}** (${a.customers}명)${g ? ' · 팀 답변 있음' : ' · 답변 작성 필요'}`);
    if (withEvidence && a.realPhrasings.length) L.push(`  - 실제 표현: ${a.realPhrasings.slice(0, 3).map(p => `"${p}"`).join(', ')}`);
  }
  L.push('', '---', `데이터 품질: 최초 상담일 추정 ${c.estimatedFirstInquiry}명 · 상담 구분 미기재 ${c.unknownChannel}명 · 재컨택 금지 ${c.dnc}명. 고객은 가명으로만 다루고 문장은 개인정보를 가렸습니다. 분류·반응·자동 진단은 규칙 기반 추정이므로 원문 근거와 함께 판단하세요.`);
  if (notes.updatedAt) L.push(`팀 코멘트 최종 수정: ${notes.updatedBy ?? ''} ${notes.updatedAt}`);
  return { markdown: L.join('\n'), weekly: w, cumulative: c, insightsAll: all, issues, questions: wq, intents };
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  // 엑셀에서 수식으로 해석되지 않도록(CSV 인젝션 방지)
  const safe = (v: unknown) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
  return '﻿' + rows.map(r => r.map(v => esc(safe(v))).join(',')).join('\r\n');
}

export function mdToHtml(md: string, title: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const out: string[] = []; let table: string[][] | null = null; let list = false; let ol = false;
  const closeOl = () => { if (ol) { out.push('</ol>'); ol = false; } };
  const flushTable = () => { if (!table) return; const [h, , ...b] = table; const td = (c: string) => inline(c).replace(/&lt;br&gt;/g, '<br>'); out.push('<table><thead><tr>' + h.map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' + b.map(r => '<tr>' + r.map(c => `<td>${td(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>'); table = null; };
  for (const line of md.split('\n')) {
    if (/^\d+\. /.test(line)) { if (list) { out.push('</ul>'); list = false; } flushTable(); if (!ol) { out.push('<ol>'); ol = true; } out.push(`<li>${inline(line.replace(/^\d+\. /, ''))}</li>`); continue; }
    closeOl();
    if (line.startsWith('|')) { if (list) { out.push('</ul>'); list = false; } (table ??= []).push(line.split('|').slice(1, -1).map(s => s.trim())); continue; }
    flushTable();
    const m = line.match(/^(#{1,3}) (.*)/);
    if (m) { if (list) { out.push('</ul>'); list = false; } out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if (/^\s*- /.test(line)) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li${line.startsWith('  ') ? ' class="sub"' : ''}>${inline(line.replace(/^\s*- /, ''))}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (line.startsWith('> ')) out.push(`<p class="note">${inline(line.slice(2))}</p>`);
    else if (line === '---') out.push('<hr>');
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flushTable(); if (list) out.push('</ul>'); closeOl();
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font-family:Pretendard,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#191919;line-height:1.6}
table{border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:14px}th,td{border-bottom:1px solid #e5e5e5;padding:6px 8px;text-align:left}td:not(:first-child){font-variant-numeric:tabular-nums}
h1{font-size:24px}h2{font-size:18px;margin-top:28px;border-top:2px solid #191919;padding-top:12px}.note{color:#666;font-size:13px}li.sub{color:#555;font-size:13px;list-style:circle;margin-left:18px}
@media print{body{margin:0}}</style></head><body>${out.join('\n')}</body></html>`;
}
