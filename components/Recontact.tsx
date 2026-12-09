import { BarList } from './Charts';
import { Evidence, RateCell } from './Ui';
import type { SessionUser } from '../lib/server/auth';
import type { recontactAnalysis } from '../lib/engine/recontact';
import { OUTCOMES } from '../lib/engine/recontact';

type R = ReturnType<typeof recontactAnalysis>;
export function RecontactPanel({ r, u, scope, curLabel = '이번 주' }: { r: R; u: SessionUser; scope: 'week' | 'all'; curLabel?: string }) {
  if (!r.recorded) return (
    <div className="card section"><h2>재컨택 분석</h2>
      <p className="note">{scope === 'week' ? `${curLabel} 재컨택 기록이 없습니다.` : '아직 재컨택 기록이 없습니다.'} 상담 시트의 ‘재컨택일’과 ‘재컨택 구분’이 들어 있는 파일을 올리면, 올릴 때마다 그 시점의 재컨택이 이력으로 쌓입니다.</p></div>);
  return (
    <div className="card section">
      <h2>재컨택 분석 {scope === 'week' ? `(${curLabel})` : '(누적)'}</h2>
      <p className="note">재컨택 {r.events}건 · 고객 {r.customers}명 · 고객당 평균 {r.perCustomer}회{r.avgGapDays != null && scope === 'all' ? ` · 재컨택 간 평균 ${r.avgGapDays}일` : ''} · 재컨택한 고객 등록률 <RateCell r={r.regRecontacted} /> / 재컨택 없는 고객 <RateCell r={r.regNotRecontacted} /></p>
      <div className="grid g2">
        <div><h3>재컨택 결과 (재컨택 구분 기준)</h3>
          <BarList unit="건" items={r.outcomes.map(o => ({ label: o.key, value: o.n }))} />
          <Evidence u={u} items={r.outcomes.flatMap(o => o.evidence).slice(0, 8)} /></div>
        <div><h3>고객별 마지막 재컨택 결과</h3>
          <BarList items={r.latestOutcomes.map(o => ({ label: o.key, value: o.n }))} />
          {r.competitors.length > 0 && <><h3 style={{ marginTop: 12 }}>타학원으로 간·비교한 학원</h3>
            <BarList unit="건" items={r.competitors.map(c => ({ label: c.key, value: c.n }))} /></>}
        </div>
      </div>
      <h3 className="section">차수별 결과</h3>
      <table className="t"><thead><tr><th>차수</th><th className="n">고객</th>{OUTCOMES.map(o => <th key={o} className="n">{o}</th>)}<th className="n">이후 방문</th><th className="n">이후 등록</th><th>이후 등록률</th></tr></thead>
        <tbody>{r.rounds.map(x => <tr key={x.round}><td>{x.round}</td><td className="n">{x.customers}</td>
          {OUTCOMES.map(o => <td key={o} className="n">{x.outcomes.find(y => y.key === o)?.n ?? ''}</td>)}
          <td className="n">{x.visitAfter}</td><td className="n">{x.registeredAfter}</td><td><RateCell r={x.regRate} /></td></tr>)}</tbody></table>
      <p className="note">차수는 앱에 쌓인 재컨택 날짜 순서입니다(같은 날짜는 1건). 앱을 쓰기 전의 재컨택과, 두 번 업로드하는 사이에 덮어써진 재컨택은 ‘재컨택 발신’ 칸에 날짜를 붙여 적어 둔 경우에만 남습니다. ‘이후’는 그 재컨택 당일이나 그 뒤의 방문·등록입니다.</p>
    </div>
  );
}
