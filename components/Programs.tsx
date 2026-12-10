import type { programCompare, programCumulative } from '../lib/engine/programs';

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '–');

/** 전체 화면: 모집반별 비교(기간) */
export function ProgramCompareCard({ rows, cur }: { rows: ReturnType<typeof programCompare>; cur: string }) {
  if (!rows.length) return null;
  return (
    <div className="card section"><h2>모집반별 비교 ({cur})</h2>
      <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>모집반</th><th className="num">신규 문의</th><th className="num">상담한 고객</th><th className="num">방문 예약</th><th className="num">방문 완료</th><th className="num">등록</th><th className="num">부재</th><th className="num">재컨택</th><th className="num">다른 반으로 이동</th><th className="num">다른 반에서 이동</th><th>많이 물은 주제(고객 수)</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.id}><td><b>{r.name}</b></td><td className="num">{r.m.newInquiries}</td><td className="num">{r.m.activeCustomers}</td><td className="num">{r.m.visit_booked}</td><td className="num">{r.m.visited}</td><td className="num">{r.m.registered}</td>
            <td className="num">{r.m.no_answer}</td><td className="num">{r.m.recontact}</td><td className="num">{r.moves.out}{r.moves.outRegistered ? ` (등록 ${r.moves.outRegistered})` : ''}</td><td className="num">{r.moves.in}</td>
            <td>{r.topQuestions.join(', ') || '–'}</td></tr>))}</tbody></table></div>
      <p className="note">각 반의 숫자는 그 반 시트로 올린 상담 기록 기준입니다. 한 고객이 두 반에 기록이 있으면 반마다 한 번씩 세므로, 반별 숫자를 더한 값이 위의 전체 숫자보다 클 수 있습니다. ‘다른 반으로 이동’은 행이 다른 반 시트로 옮겨진 고객이고, 괄호 안은 옮겨 간 반에서 등록한 고객입니다.</p>
    </div>
  );
}

/** 전체 누적: 모집반별 누적 비교 + 반 이동 흐름 */
export function ProgramCumulativeCard({ data }: { data: ReturnType<typeof programCumulative> }) {
  if (!data.rows.length) return null;
  return (
    <div className="card section"><h2>모집반별 누적 비교</h2>
      <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>모집반</th><th className="num">문의 고객</th><th className="num">방문 예약</th><th className="num">방문 완료</th><th className="num">등록</th><th className="num">등록률</th><th className="num">환불</th><th className="num">다른 반으로 이동</th><th className="num">이동 후 등록</th><th className="num">다른 반에서 이동</th></tr></thead>
        <tbody>{data.rows.map(r => (
          <tr key={r.id}><td><b>{r.name}</b></td><td className="num">{r.customers}</td><td className="num">{r.visitBooked}</td><td className="num">{r.visited}</td><td className="num">{r.registered}</td><td className="num">{pct(r.registered, r.customers)}</td><td className="num">{r.refunded}</td>
            <td className="num">{r.moves.out}</td><td className="num">{r.moves.outRegistered}</td><td className="num">{r.moves.in}</td></tr>))}</tbody></table></div>
      <h3 className="section">반 이동 흐름</h3>
      {data.flows.length ? <table className="t"><thead><tr><th>처음 반</th><th>옮겨 간 반</th><th className="num">고객</th><th className="num">옮겨 간 반에서 등록</th><th className="num">등록 비율</th></tr></thead>
        <tbody>{data.flows.map((f, i) => <tr key={i}><td>{f.from}</td><td>{f.to}</td><td className="num">{f.customers}</td><td className="num">{f.registered}</td><td className="num">{pct(f.registered, f.customers)}</td></tr>)}</tbody></table>
        : <p className="note">아직 반 이동 기록이 없습니다. 고객 행을 다른 반 시트로 옮긴 뒤 그 반 시트를 올리면 여기에 쌓입니다.</p>}
      {data.unassigned > 0 && <p className="alert">반이 지정되지 않은 고객 {data.unassigned}명이 있습니다(모집반 기능 이전에 올린 자료). 반별 화면에는 나오지 않고 전체에만 포함됩니다. 반별 시트를 올리면 그 시트에 있는 고객은 자동으로 그 반으로 정리됩니다.</p>}
    </div>
  );
}
