import { pageUser, pickDate } from '../../../lib/server/page';
import { loadCtx } from '../../../lib/server/store';
import { weekly, weeklySeries } from '../../../lib/engine/analyze';
import { addDays } from '../../../lib/engine/dates';
import { BarList, Trend } from '../../../components/Charts';
import { Kpi, Evidence, WeekPicker } from '../../../components/Ui';
import { RecontactPanel } from '../../../components/Recontact';
import { intentsInRange } from '../../../lib/engine/intents';
import { listGuides } from '../../../lib/server/guides';
import Link from 'next/link';

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser();
  const sp = await searchParams;
  const date = pickDate(sp.week);
  const ctx = await loadCtx(u.teamId);
  if (!ctx.customers.length) return <><h1>주차별 대시보드</h1><p className="sub">아직 업로드된 상담 자료가 없습니다. <Link href="/upload">상담 자료 업로드</Link>에서 시작하세요.</p></>;
  const w = weekly(ctx, date);
  const intents = intentsInRange(ctx, w.weekStart, w.weekEnd, await listGuides(u.teamId));
  const series = weeklySeries(ctx, w.weekStart, 8);
  const c = w.current, d = w.delta;
  return (
    <>
      {sp.denied && <p className="alert err">해당 화면 권한이 없습니다.</p>}
      <div className="row"><div><h1>주차별 대시보드</h1><p className="sub">{w.label} · 지난주({w.prevLabel})와 비교 · 월요일 시작</p></div><div className="spacer" />
        <Link className="btn noprint" href={`/dashboard?week=${addDays(w.weekStart, -7)}`}>← 이전 주</Link>
        <Link className="btn noprint" href={`/dashboard?week=${addDays(w.weekStart, 7)}`}>다음 주 →</Link>
        <WeekPicker value={date} path="/dashboard" /></div>
      <div className="grid g5">
        <Kpi label="신규 문의 고객" value={c.newInquiries} delta={d.newInquiries} />
        <Kpi label="상담한 고객(활동)" value={c.activeCustomers} delta={d.activeCustomers} />
        <Kpi label="방문 예약" value={c.visit_booked} delta={d.visit_booked} />
        <Kpi label="방문 완료" value={c.visited} delta={d.visited} />
        <Kpi label="등록" value={c.registered} delta={d.registered} />
      </div>
      <div className="grid g3 section" style={{ gridTemplateColumns: 'repeat(6, minmax(0,1fr))' }}>
        <Kpi label="상담 기록 건수" value={c.activities} delta={d.activities} />
        <Kpi label="부재" value={c.no_answer} delta={d.no_answer} />
        <Kpi label="재컨택(실시)" value={c.recontact} delta={d.recontact} />
        <Kpi label="접수" value={c.applied} delta={d.applied} />
        <Kpi label="보류" value={c.hold} delta={d.hold} />
        <Kpi label="환불" value={c.refunded} delta={d.refunded} />
      </div>
      <div className="grid g3 section">
        <Kpi label="이번 주 재컨택 예정" value={c.recontactDue} delta={d.recontactDue} />
      </div>
      <p className="note">신규 문의는 <b>최초 문의일</b> 기준, 나머지는 해당 주의 <b>활동일</b> 기준(고객 수, 중복 제거). 이번 주 신규 중 {c.newInquiriesEstimated}명은 최초 문의일 칸이 없어 첫 기록일로 추정.</p>
      <div className="grid g2 section">
        <div className="card"><Trend title="최근 8주 신규 문의 고객" points={series.map(s => ({ label: s.label, value: s.newInquiries }))} highlight={7} /></div>
        <div className="card"><Trend title="최근 8주 등록 고객" points={series.map(s => ({ label: s.label, value: s.registered }))} highlight={7} /></div>
      </div>
      <div className="grid g2 section">
        <div className="card"><h2>이번 주 신규 문의 상담 구분(전화·방문·온라인)</h2><BarList items={w.channels.map(x => ({ label: x.key, value: x.n }))} /></div>
        <div className="card"><h2>이번 주 고객이 직접 물은 주제</h2>
          <BarList items={w.insights.questionConcepts.slice(0, 8).map(q => ({ label: q.label, value: q.customers, note: q.gap ? '안내 부족' : undefined }))} />
          <p className="note">질문 {w.insights.questionSegments}건 · 주제 불명 {w.insights.unclassifiedQuestions}건</p>
        </div>
      </div>
      <div className="grid g3 section">
        <div className="card"><h2>반응(규칙 기반 추정)</h2>
          <BarList items={[['긍정', 'positive'], ['부정', 'negative'], ['보류', 'hold'], ['불명', 'unknown']].map(([l, k]) => ({ label: l, value: w.insights.sentiment[k as 'positive'] }))} />
          <Evidence u={u} items={[...w.insights.sentimentEvidence.negative, ...w.insights.sentimentEvidence.hold]} /></div>
        <div className="card"><h2>보류 사유</h2><BarList items={w.insights.holdReasons.map(h => ({ label: h.key, value: h.customers }))} empty="이번 주 없음" />
          <Evidence u={u} items={w.insights.holdReasons.flatMap(h => h.evidence)} /></div>
        <div className="card"><h2>타 기숙·브랜드 비교 언급</h2><BarList items={w.insights.competitors.map(h => ({ label: h.key, value: h.customers }))} empty="이번 주 없음" />
          <Evidence u={u} items={w.insights.competitors.flatMap(h => h.evidence)} /></div>
      </div>
      <div className="card section"><div className="row"><h2 style={{ margin: 0 }}>이번 주 고객 질문·고민 유형</h2><div className="spacer" /><a className="btn noprint" href={`/meeting?week=${w.weekStart}`}>권장 응대 가이드 보기</a></div>
        <BarList items={intents.map(it => ({ label: it.label, value: it.customers, note: it.teamEdited ? undefined : '응대 문구 미확정' }))} empty="이번 주 찾은 유형 없음" />
        <p className="note">독학·과외형 선호·이전 학원 불만·비교 중·정보 부족 등 고객 의도를 상담 기록 문장에서 찾아 셉니다(고객 수). 지난주: {intents.map(it => `${it.label} ${it.prevCustomers}`).join(', ') || '없음'}</p></div>
      <RecontactPanel r={w.recontact} u={u} scope="week" />
    </>
  );
}
