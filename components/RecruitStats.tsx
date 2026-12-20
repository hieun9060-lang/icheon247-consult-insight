import type { RecruitStats } from '../lib/engine/seasons';

const pct = (r: number | null) => (r == null ? '—' : `${(r * 100).toFixed(2)}%`);
/** 마감보고 '누적통계현황'과 같은 기준의 표: 올해(오늘)와 지난 모집 연도의 같은 날 */
export function RecruitStatsCard({ list, scopeName }: { list: RecruitStats[]; scopeName: string }) {
  const rows: [string, (s: RecruitStats) => string, boolean?][] = [
    ['접수', s => String(s.inquiry)], ['등록', s => String(s.registered)], ['접수 대비 등록률', s => pct(s.regRate), true],
    ['취소', s => String(s.cancelled)], ['등록 대비 취소율', s => pct(s.cancelRate), true],
    ['입소', s => String(s.admitted)], ['퇴소', s => String(s.left)], ['입소 대비 퇴소율', s => pct(s.leaveRate), true],
    ['제적', s => String(s.expelled)], ['재원생(입소+예정)', s => String(s.enrolled)], ['방문 상담', s => String(s.visit)],
  ];
  const yy = (n: number) => String(n).slice(2);
  return (
    <div className="card section">
      <h2>모집 누적 통계 · {scopeName}</h2>
      <p className="note">마감보고 ‘누적통계현황’과 같은 기준입니다. 모집 연도 시작(11/01)부터 기준일까지이며, 지난 연도는 1년 전 같은 날까지 셉니다.</p>
      <table className="t">
        <thead><tr><th></th>{list.map(s => <th key={s.season} className="n">{yy(s.season)}학년도 누적<br /><span className="note">{s.from.slice(2).replace(/-/g, '.')} ~ {s.asOf.slice(2).replace(/-/g, '.')}</span></th>)}</tr></thead>
        <tbody>{rows.map(([label, f, hl]) => <tr key={label} style={hl ? { background: 'var(--hl, #fff4dc)' } : undefined}><td>{label}</td>{list.map(s => <td key={s.season} className="n"><b>{f(s)}</b></td>)}</tr>)}</tbody>
      </table>
      <details className="note"><summary>세는 기준</summary>
        <ul>
          <li>접수: 기간 안에 처음 상담한 고객. 상담 구분이 ‘방문’(직접 찾아온 경우)이면 접수가 아니라 방문으로만 셉니다. 9~10월에 미리 문의한 고객은 접수에 넣지 않습니다.</li>
          <li>등록: 최신 등록일이 기준일까지인 고객(취소한 고객 포함). 9~10월에 문의하고 11월에 등록해도 들어갑니다.</li>
          <li>취소: 1~3차 구분 ‘등원전환불’(또는 날짜로 적힌 최초 취소 시점). 퇴소: 그 밖의 퇴소. 제적: 구분 ‘제적’.</li>
          <li>입소: 입소일이 있는 고객. 재원생 = 등록 − 취소 − 퇴소 − 제적.</li>
          <li>방문 상담: 방문일이 있고 방문 상담자나 방문 상담 내용이 적힌 고객(설명회 참석만 한 경우 제외).</li>
        </ul>
      </details>
    </div>
  );
}
