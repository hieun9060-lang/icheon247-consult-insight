import { pageUser } from '../../../lib/server/page';
import { loadScope } from '../../../lib/server/programs';
import { multiCumulativeCompare, recruitStatsCompare, seasonCtx } from '../../../lib/engine/seasons';
import { scopeCtx } from '../../../lib/engine/programs';
import { RecruitStatsCard } from '../../../components/RecruitStats';
import { YearCumulativeCard } from '../../../components/YearCompare';
import { todayKST } from '../../../lib/engine/dates';
import { programCumulative } from '../../../lib/engine/programs';
import { ProgramCumulativeCard } from '../../../components/Programs';
import { cumulative, MIN_N } from '../../../lib/engine/analyze';
import { BarList } from '../../../components/Charts';
import { Kpi, RateCell } from '../../../components/Ui';
import { RecontactPanel } from '../../../components/Recontact';

type B = ReturnType<typeof cumulative>['byChannel'];
function Breakdown({ title, rows }: { title: string; rows: B }) {
  return (
    <div className="card"><h2>{title}</h2>
      <table className="t"><thead><tr><th>구분</th><th className="n">고객</th><th className="n">방문예약</th><th className="n">방문</th><th className="n">접수</th><th className="n">등록</th><th className="n">환불</th><th>등록률</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.key}><td>{r.key === '불명' ? <span className="tag">불명</span> : r.key}</td><td className="n">{r.customers}</td><td className="n">{r.visitBooked}</td><td className="n">{r.visited}</td><td className="n">{r.applied}</td><td className="n">{r.registered}</td><td className="n">{r.refunded}</td><td><RateCell r={r.regRate} /></td></tr>)}</tbody>
      </table>
    </div>
  );
}
export default async function Cumulative({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const u = await pageUser();
  const { ctx, full, program, programs, prev, season, compare, years, all, names, seasons } = await loadScope(u.teamId);
  // 올해 + 자료가 있는 지난 모집 연도(최대 2개)의 같은 날
  const narrow = (s: number) => { const f = seasonCtx(all, s); return program ? scopeCtx(f, program.id, names) : f; };
  const statYears = [season, season - 1, season - 2].filter((s, i) => i === 0 || seasons.includes(s)).map(s => ({ season: s, ctx: s === season ? ctx : narrow(s) }));
  // 기준일: 고른 날짜, 없으면 올해 모집 자료의 마지막 날짜(오늘 이전) — 마감보고처럼 '자료가 있는 마지막 날'
  const today = todayKST(), end = `${season - 1}-10-31`;
  const lastData = full.activities.reduce((m, a) => (a.date && a.date <= today && a.date > m ? a.date : m), '');
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.asof ?? '') ? sp.asof! : [lastData || today, end].sort()[0];
  const prevAsOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.prev ?? '') ? sp.prev! : null;
  const stats = recruitStatsCompare(statYears, asOf, prevAsOf).reverse();
  const c = cumulative(ctx);
  const moved = ctx.customers.filter(x => x.movedTo).length, came = ctx.customers.filter(x => x.movedFrom).length;
  return (
    <>
      <h1>{season} 모집 · {program ? `${program.name} 누적 현황` : '전체 누적 현황'}</h1>
      <p className="sub">{program ? `${program.name} 시트로 올린 상담 기록 기준` : '모든 모집반을 합친 기록 기준(같은 고객은 한 번만)'} · {c.range.from ?? '불명'} ~ {c.range.to ?? '불명'} · 날짜 불명 기록 {c.range.undated}건 · 주차별 수치와 섞지 않음</p>
      <form className="row section" method="get"><label className="f">{season} 모집 기준일<input type="date" name="asof" defaultValue={asOf} /></label>
        <label className="f">비교할 작년 날짜(비우면 1년 전 같은 날)<input type="date" name="prev" defaultValue={prevAsOf ?? ''} /></label><button className="btn">다시 계산</button>
        <span className="note">기준일은 처음에 올린 자료의 마지막 날짜({lastData || '없음'})로 잡힙니다.</span></form>
      <RecruitStatsCard list={stats} scopeName={program?.name ?? '전체'} />
      <div className="grid g5">
        <Kpi label="누적 문의 고객" value={c.customers} />
        <Kpi label="누적 상담 기록" value={c.activities} />
        <Kpi label="등록 고객" value={c.funnel[4].n} />
        <Kpi label="환불 고객" value={c.refunded} />
        <Kpi label="재컨택 금지(보호)" value={c.dnc} />
      </div>
      {program && (moved > 0 || came > 0) && <p className="note section">다른 반으로 옮겨 간 고객 {moved}명(현재 상태에 ‘○○으로 이동’으로 표시) · 다른 반에서 옮겨 온 고객 {came}명.</p>}
      {compare && prev && <YearCumulativeCard d={multiCumulativeCompare(years, todayKST(), program ? undefined : programs)} scopeName={program?.name ?? '전체'} />}
      {!program && <ProgramCumulativeCard data={programCumulative(full, programs)} />}
      <div className="grid g2 section">
        <div className="card"><h2>단계별 고객 수 (한 번이라도 도달)</h2><BarList items={c.funnel.map(f => ({ label: f.label, value: f.n }))} />
          <p className="note">등록 대비 환불률 <RateCell r={c.refundRate} /></p></div>
        <div className="card"><h2>현재 상태(원본 표기)</h2><BarList items={c.status.slice(0, 10).map(s => ({ label: s.key, value: s.n }))} /></div>
      </div>
      <div className="alert section">데이터 품질: 상담 구분 불명 {c.unknownChannel}명 · 최초 문의일 없음 {c.unknownFirstInquiry}명 · 최초 문의일 추정 {c.estimatedFirstInquiry}명. 비율은 표본 {MIN_N}명 미만이면 ‘표본 부족’으로 표시합니다.</div>
      <RecontactPanel r={c.recontact} u={u} scope="all" />
      <div className="grid section"><Breakdown title="상담 구분(전화·방문·온라인)별" rows={c.byChannel} /></div>
      {c.byRegType.some(b => b.key !== '불명') && <div className="grid section"><Breakdown title="등록 구분(등록한 방식)별" rows={c.byRegType} /></div>}
      {c.byRecontactKind.some(b => b.key !== '불명') && <div className="grid section"><Breakdown title="재컨택 구분별" rows={c.byRecontactKind} /></div>}
      <div className="grid g2 section"><Breakdown title="코스픽(기본/표준/밀착)별" rows={c.byCourse} /><Breakdown title="학력 구분별" rows={c.bySchoolType} /></div>
      <div className="grid section"><Breakdown title="성별(숙소 수요 참고)" rows={c.byGender} /></div>
    </>
  );
}
