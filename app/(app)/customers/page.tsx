import { pageUser } from '../../../lib/server/page';
import { db } from '../../../lib/server/db';
import { currentProgram, listPrograms, currentSeasonMode } from '../../../lib/server/programs';
import { BASE_SEASON } from '../../../lib/engine/dates';
import { ACT_LABEL, ActType } from '../../../lib/engine/normalize';
import Link from 'next/link';

export default async function Customers({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser('view_customers');
  const sp = await searchParams;
  const st = sp.status ?? ''; const q = (sp.q ?? '').toUpperCase().slice(0, 12);
  const where = ['team_id = ?']; const args: (string | number)[] = [u.teamId];
  if (st === 'dnc') where.push('dnc = 1'); else if (st) { where.push('current_status = ?'); args.push(st); }
  if (q) { where.push('pseudo LIKE ?'); args.push(`%${q}%`); }
  const program = await currentProgram(u.teamId);
  const { season } = await currentSeasonMode();
  where.push('COALESCE(season, ?) = ?'); args.push(BASE_SEASON, season);
  const names = new Map((await listPrograms(u.teamId, true)).map(p => [p.id, p.name]));
  // 반을 고르면: 지금 그 반 시트에 있거나, 그 반 시트로 올린 기록이 있는 고객
  if (program) { where.push('(program_id = ? OR id IN (SELECT a.customer_id FROM activities a LEFT JOIN uploads up ON up.id = a.upload_id WHERE a.team_id = ? AND COALESCE(a.program_id, up.program_id) = ?))'); args.push(program.id, u.teamId, program.id); }
  const rows = await (await db()).all(`SELECT id, pseudo, channel, program_id, current_status, current_status_raw, first_inquiry_date, first_inquiry_estimated, last_activity_date, dnc, last_upload_id, last_row FROM customers WHERE ${where.join(' AND ')} ORDER BY last_activity_date DESC NULLS LAST LIMIT 300`, ...args) as Record<string, string | number | null>[];
  return (
    <>
      <h1>고객 · 상태 이력 — {season} 모집{program ? ` · ${program.name}` : ''}</h1>
      <p className="sub">이름·연락처 없이 가명 ID로만 표시합니다. 원본 상담일지에서 찾을 때는 ‘업로드# / 데이터 행’을 쓰세요.</p>
      <form className="row card noprint" style={{ padding: 12 }}>
        <input name="q" placeholder="가명 ID (C-…)" defaultValue={sp.q ?? ''} />
        <select name="status" defaultValue={st}><option value="">전체 상태</option>{(Object.keys(ACT_LABEL) as ActType[]).filter(k => k !== 'dnc').map(k => <option key={k} value={k}>{ACT_LABEL[k]}</option>)}<option value="dnc">재컨택 금지</option></select>
        <button className="btn">검색</button></form>
      <table className="t section"><thead><tr><th>가명 ID</th><th>현재 상태</th><th>최초 문의일</th><th>최근 활동일</th><th>상담 구분</th><th>현재 모집반</th><th>원본 찾기</th></tr></thead>
        <tbody>{rows.map(r => <tr key={String(r.id)}><td><Link href={`/customers/${r.id}`}>{String(r.pseudo)}</Link> {r.dnc ? <span className="tag bad">재컨택 금지</span> : null}</td>
          <td>{String(r.current_status_raw || ACT_LABEL[r.current_status as ActType])}</td><td>{r.first_inquiry_date ?? <span className="tag">불명</span>}{r.first_inquiry_estimated ? <span className="note"> (추정)</span> : null}</td>
          <td>{r.last_activity_date ?? '불명'}</td><td>{r.channel || <span className="tag">불명</span>}</td><td>{r.program_id ? (names.get(Number(r.program_id)) ?? '-') : <span className="tag">미지정</span>}{program && r.program_id && Number(r.program_id) !== program.id ? <span className="tag warn">이동</span> : null}</td><td className="note">#{r.last_upload_id} / {r.last_row}행</td></tr>)}</tbody></table>
      <p className="note">최대 300명 표시</p>
    </>
  );
}
