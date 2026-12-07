import { pageUser } from '../../../lib/server/page';
import { loadCtx } from '../../../lib/server/store';
import { cumulative, MIN_N } from '../../../lib/engine/analyze';
import { BarList } from '../../../components/Charts';
import { Kpi, RateCell } from '../../../components/Ui';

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
export default async function Cumulative() {
  const u = await pageUser();
  const c = cumulative(await loadCtx(u.teamId));
  return (
    <>
      <h1>누적 현황</h1>
      <p className="sub">업로드된 모든 상담 기록 기준 · {c.range.from ?? '불명'} ~ {c.range.to ?? '불명'} · 날짜 불명 기록 {c.range.undated}건 · 주차별 수치와 섞지 않음</p>
      <div className="grid g5">
        <Kpi label="누적 문의 고객" value={c.customers} />
        <Kpi label="누적 상담 기록" value={c.activities} />
        <Kpi label="등록 고객" value={c.funnel[4].n} />
        <Kpi label="환불 고객" value={c.refunded} />
        <Kpi label="재컨택 금지(보호)" value={c.dnc} />
      </div>
      <div className="grid g2 section">
        <div className="card"><h2>단계별 고객 수 (한 번이라도 도달)</h2><BarList items={c.funnel.map(f => ({ label: f.label, value: f.n }))} />
          <p className="note">등록 대비 환불률 <RateCell r={c.refundRate} /></p></div>
        <div className="card"><h2>현재 상태(원본 표기)</h2><BarList items={c.status.slice(0, 10).map(s => ({ label: s.key, value: s.n }))} /></div>
      </div>
      <div className="alert section">데이터 품질: 접수 경로 불명 {c.unknownChannel}명 · 최초 문의일 없음 {c.unknownFirstInquiry}명 · 최초 문의일 추정 {c.estimatedFirstInquiry}명. 비율은 표본 {MIN_N}명 미만이면 ‘표본 부족’으로 표시합니다.</div>
      <div className="card section"><h2>재컨택 차수별 결과</h2>
        {!c.recontactRounds.recorded ? <p className="note">아직 재컨택 1·2·3차 날짜가 기록된 자료가 없습니다. 업로드 양식의 ‘재컨택 1차/2차/3차’ 칸에 실제로 연락한 날을 적으면 여기 집계됩니다.</p> : <>
        <table className="t"><thead><tr><th>차수</th><th className="n">재컨택한 고객</th><th className="n">이후 방문예약</th><th className="n">이후 방문</th><th className="n">이후 등록</th><th>이후 등록률</th><th className="n">이 차수에서 멈춤</th><th className="n">재컨택 금지</th></tr></thead>
          <tbody>{c.recontactRounds.rounds.map(r => <tr key={r.round}><td>{r.round}차</td><td className="n">{r.customers}</td><td className="n">{r.visitBookedAfter}</td><td className="n">{r.visitedAfter}</td><td className="n">{r.registeredAfter}</td><td><RateCell r={r.regRate} /></td><td className="n">{r.stoppedHere}</td><td className="n">{r.dnc}</td></tr>)}
            <tr><td>재컨택 없음</td><td className="n">{c.recontactRounds.noRecontact.customers}</td><td /><td /><td /><td><RateCell r={c.recontactRounds.noRecontact.regRate} /></td><td /><td /></tr></tbody></table>
        <p className="note">‘이후’는 그 차수 재컨택 날짜 당일 또는 그 뒤에 일어난 방문·등록입니다. 평균 간격: 1차→2차 {c.recontactRounds.avgGapDays['1→2'] ?? '불명'}일, 2차→3차 {c.recontactRounds.avgGapDays['2→3'] ?? '불명'}일.</p></>}
      </div>
      <div className="grid section"><Breakdown title="상담 구분(접수 경로)별" rows={c.byChannel} /></div>
      {c.byRecontactKind.some(b => b.key !== '불명') && <div className="grid section"><Breakdown title="재컨택 구분별" rows={c.byRecontactKind} /></div>}
      <div className="grid g2 section"><Breakdown title="코스픽(기본/표준/밀착)별" rows={c.byCourse} /><Breakdown title="계열·반별" rows={c.byTrack} /></div>
      <div className="grid g2 section"><Breakdown title="학력 구분별" rows={c.bySchoolType} /></div>
      <div className="grid section"><Breakdown title="성별(숙소 수요 참고)" rows={c.byGender} /></div>
    </>
  );
}
