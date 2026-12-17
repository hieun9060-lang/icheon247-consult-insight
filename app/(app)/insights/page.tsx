import { pageUser, pickDate } from '../../../lib/server/page';
import { asUnit, periodStart, periodEnd, periodLabel, UNIT_WORDS, todayKST } from '../../../lib/engine/dates';
import { loadScope } from '../../../lib/server/programs';
import { insights } from '../../../lib/engine/analyze';
import { BarList } from '../../../components/Charts';
import { Evidence, RateCell, PeriodPicker } from '../../../components/Ui';
import { externalAiStatus } from '../../../lib/server/ai';

export default async function Insights({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser();
  const sp = await searchParams;
  // 기간: ?unit=day|week|month&date= (일·주·월 단위) 또는 ?from=&to= (직접 지정)
  const unit = sp.unit ? asUnit(sp.unit) : null;
  const pdate = pickDate(sp.date);
  const pstart = unit ? periodStart(unit, pdate) : '';
  const from = unit ? pstart : /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from : '';
  const to = unit ? periodEnd(unit, pstart) : /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to : '';
  const today = todayKST();
  const { ctx, program, season } = await loadScope(u.teamId);
  const sub = { ...ctx, activities: ctx.activities.filter(a => (!from || (a.date && a.date >= from)) && (!to || (a.date && a.date <= to))) };
  const ins = insights(sub);
  const ai = await externalAiStatus(u.teamId);
  return (
    <>
      <h1>{season} 모집 · {program ? `${program.name} 인사이트 분석` : '인사이트 분석(전체)'}</h1>
      <p className="sub">소비자 직접 질문과 상담원 안내를 분리해 의미 묶음으로 집계 · 모든 수치에 표본 수 표시 · 근거 문장은 개인정보 마스킹</p>
      <div className="card noprint" style={{ padding: 12 }}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="note" style={{ margin: 0 }}>보는 기간</span>
          <a className={`btn ${!unit && !from && !to ? 'primary' : ''}`} href="/insights">전체 기간</a>
          {(['day', 'week', 'month'] as const).map(x => <a key={x} className={`btn ${unit === x ? 'primary' : ''}`} href={`/insights?unit=${x}&date=${unit ? pdate : today}`}>{UNIT_WORDS[x].name}</a>)}
          <div className="spacer" /><span className="tag">{ai.enabled ? '외부 AI 사용 가능(관리자 허용)' : '외부 AI 전송 차단됨(기본값) · 규칙 기반 분석'}</span>
        </div>
        {unit && <div className="row section" style={{ gap: 6 }}><b>{periodLabel(unit, pstart)}</b><div className="spacer" /><PeriodPicker unit={unit} date={pdate} start={pstart} path="/insights" units={[]} /></div>}
        <form className="row section" style={{ gap: 6 }}>
          <label className="f">시작일<input type="date" name="from" defaultValue={from} /></label>
          <label className="f">종료일<input type="date" name="to" defaultValue={to} /></label>
          <button className="btn">직접 지정한 기간 적용</button>
        </form>
      </div>
      <p className="note">범위 내 상담 고객 {ins.customersInScope}명 · 질문 {ins.questionSegments}건(주제 불명 {ins.unclassifiedQuestions}) · 안내 {ins.guidanceSegments}건 · 전체 등록률 <RateCell r={ins.overallRegRate} /></p>

      <div className="card section"><h2>소비자가 직접 물은 주제</h2>
        <table className="t"><thead><tr><th>주제</th><th className="n">고객</th><th className="n">언급</th><th className="n">학생/학부모</th><th className="n">상담원 안내 기록</th><th>물어본 고객 등록률</th><th>근거</th></tr></thead>
          <tbody>{ins.questionConcepts.map(q => (
            <tr key={q.id}><td>{q.label} {q.gap && <span className="tag warn">안내 기록 부족</span>}</td><td className="n">{q.customers}</td><td className="n">{q.mentions}</td>
              <td className="n">{q.student}/{q.parent}</td><td className="n">{q.guidanceMentions}</td><td><RateCell r={q.regRate} /></td><td><Evidence u={u} items={q.evidence} /></td></tr>))}</tbody></table>
        <p className="note">학생/학부모는 문장에서 화자가 드러난 경우만 집계(나머지 불명). 등록률은 상관관계이며 원인이 아닙니다.</p>
      </div>
      <div className="grid g2 section">
        <div className="card"><h2>상담원이 안내한 주제</h2><BarList unit="회" items={ins.guidanceConcepts.map(g => ({ label: g.label, value: g.mentions }))} /></div>
        <div className="card"><h2>고객 반응(규칙 기반 추정, 고객 수)</h2>
          <BarList items={[['긍정', 'positive'], ['부정', 'negative'], ['보류', 'hold'], ['불명', 'unknown']].map(([l, k]) => ({ label: l, value: ins.sentiment[k as 'positive'] }))} />
          <p className="note">질문 문장(예: “결과는 좋은지”)은 감정 판단에서 제외합니다.</p>
          <Evidence u={u} items={[...ins.sentimentEvidence.positive, ...ins.sentimentEvidence.negative, ...ins.sentimentEvidence.hold]} /></div>
      </div>
      <div className="grid g3 section">
        {([['보류 사유', ins.holdReasons], ['타 기숙·브랜드 비교', ins.competitors], ['프로모션 언급', ins.promotions]] as const).map(([t, list]) => (
          <div className="card" key={t}><h2>{t}</h2>
            <table className="t"><tbody>{list.map(h => <tr key={h.key}><td>{h.key}</td><td className="n">{h.customers}명</td><td><RateCell r={h.regRate} /></td></tr>)}</tbody></table>
            {!list.length && <p className="note">없음</p>}
            <Evidence u={u} items={list.flatMap(h => h.evidence).slice(0, 6)} /></div>))}
      </div>
      <div className="card section"><h2>프로모션 반응</h2>
        <p>할인·혜택을 언급한 고객 등록률 <RateCell r={ins.promoEffect.mentioned} /> · 언급 없는 고객 등록률 <RateCell r={ins.promoEffect.notMentioned} /></p></div>
      <div className="card section"><h2>AI 검색(AEO/GEO)용 FAQ 후보</h2>
        <p className="note">실제 고객 질문 표현을 근거로, 학원명·프로그램명 표기를 통일한 질문 문장. 답변은 ‘상담팀 회의·응대 가이드’에서 작성하면 보고서에 연결됩니다.</p>
        <table className="t"><thead><tr><th>FAQ 질문 제안</th><th className="n">고객</th><th>실제 표현</th><th>상태</th></tr></thead>
          <tbody>{ins.aeo.map(a => <tr key={a.concept}><td>{a.faq}</td><td className="n">{a.customers}</td><td className="note">{a.realPhrasings.slice(0, 3).join(' · ')}</td><td>{a.needsAnswer ? <span className="tag warn">답변 보강 필요</span> : <span className="tag good">안내 기록 있음</span>}</td></tr>)}</tbody></table>
      </div>
    </>
  );
}
