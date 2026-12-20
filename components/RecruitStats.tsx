import type { recruitFromDays } from '../lib/engine/stats';
type RecruitStats = ReturnType<typeof recruitFromDays>;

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
      <p className="note">누적통계현황 숫자 그대로입니다. 모집 연도 시작(11/01)부터 기준일까지 더합니다.</p>
      <table className="t">
        <thead><tr><th></th>{list.map(s => <th key={s.season} className="n">{yy(s.season)}학년도 누적<br /><span className="note">{s.from.slice(2).replace(/-/g, '.')} ~ {s.asOf.slice(2).replace(/-/g, '.')}</span></th>)}</tr></thead>
        <tbody>{rows.map(([label, f, hl]) => <tr key={label} style={hl ? { background: 'var(--hl, #fff4dc)' } : undefined}><td>{label}</td>{list.map(s => <td key={s.season} className="n"><b>{f(s)}</b></td>)}</tr>)}</tbody>
      </table>
      <details className="note"><summary>세는 기준</summary>
        <ul>
          <li>학원 누적통계현황(일별 숫자)을 모집 연도 시작(11/01)부터 기준일까지 더한 값입니다. 상담일지로 다시 세지 않습니다.</li>
          <li>접수 = 전화 + 온라인(방문은 따로). 재원생 = 등록 − 취소 − 퇴소 − 제적.</li>
        </ul>
      </details>
    </div>
  );
}
