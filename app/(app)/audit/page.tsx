import { pageUser } from '../../../lib/server/page';
import { db } from '../../../lib/server/db';
export default async function Audit() {
  const u = await pageUser('manage_team');
  const rows = await (await db()).all('SELECT a.created_at, a.action, a.detail, us.name FROM audit a LEFT JOIN users us ON us.id = a.user_id WHERE a.team_id = ? ORDER BY a.id DESC LIMIT 300', u.teamId) as Record<string, string>[];
  return (<><h1>감사 로그</h1><p className="sub">로그인·업로드·내보내기·상태 변경·삭제 기록 (최근 300건, UTC)</p>
    <table className="t"><thead><tr><th>일시</th><th>사용자</th><th>작업</th><th>내용</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.created_at}</td><td>{r.name ?? '-'}</td><td>{r.action}</td><td className="note">{r.detail}</td></tr>)}</tbody></table></>);
}
