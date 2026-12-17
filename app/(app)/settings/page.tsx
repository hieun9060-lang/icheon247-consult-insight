import { pageUser } from '../../../lib/server/page';
import { requireUser, createUser, ROLE_LABEL, Role, hashPassword } from '../../../lib/server/auth';
import { db, audit, now } from '../../../lib/server/db';
import { purgeExpired, deleteAllTeamData } from '../../../lib/server/store';
import { externalAiStatus } from '../../../lib/server/ai';
import { DEFAULT_COMPETITORS } from '../../../lib/engine/lexicon';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes } from 'node:crypto';
import { listPrograms } from '../../../lib/server/programs';

async function saveProgram(fd: FormData) {
  'use server'; const u = await requireUser('manage_team');
  const name = String(fd.get('name') ?? '').trim().slice(0, 40); const id = Number(fd.get('id') ?? 0);
  const d = await db();
  if (id) {
    const active = String(fd.get('active') ?? '1') === '1' ? 1 : 0;
    const code = fd.has('code') ? String(fd.get('code') ?? '').replace(/\D/g, '').slice(0, 12) || null : undefined;
    if (code !== undefined) await d.run('UPDATE programs SET reg_code = ? WHERE id = ? AND team_id = ?', code, id, u.teamId);
    if (name) await d.run('UPDATE programs SET name = ?, active = ? WHERE id = ? AND team_id = ?', name, active, id, u.teamId);
    else await d.run('UPDATE programs SET active = ? WHERE id = ? AND team_id = ?', active, id, u.teamId);
  } else if (name) {
    const max = Number((await d.get<{ m: number }>('SELECT MAX(sort) AS m FROM programs WHERE team_id = ?', u.teamId))?.m ?? 0);
    await d.run('INSERT INTO programs (team_id, name, sort, active, created_at) VALUES (?,?,?,?,?)', u.teamId, name, max + 1, 1, now());
  }
  await audit(u.teamId, u.id, 'program_save', { id, name }); revalidatePath('/settings');
}

const back = (m: string, ok = false) => redirect(`/settings?${ok ? 'ok' : 'e'}=${encodeURIComponent(m)}`);
// 임시 비밀번호는 주소(URL)에 넣지 않는다(방문 기록·서버 로그에 남음). 1분짜리 httpOnly 쿠키로 이 화면에만 한 번 전달
async function showSecret(email: string, temp: string): Promise<never> {
  (await cookies()).set('ci_flash_pw', JSON.stringify({ email, temp }), { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1', path: '/settings', maxAge: 60 });
  redirect('/settings?issued=1');
}
async function addMember(fd: FormData) {
  'use server'; const u = await requireUser('manage_team');
  const role = String(fd.get('role')) as Role; if (!(role in ROLE_LABEL)) return;
  const temp = randomBytes(6).toString('base64url') + '7a';
  try { createUser(u.teamId, String(fd.get('email')), String(fd.get('name')).slice(0, 40), role, temp, true); } catch (e) { back((e as Error).message); }
  audit(u.teamId, u.id, 'member_add', { email: String(fd.get('email')), role });
  await showSecret(String(fd.get('email')).toLowerCase().trim(), temp);
}
async function updateMember(fd: FormData) {
  'use server'; const u = await requireUser('manage_team');
  const id = Number(fd.get('id')); if (id === u.id) back('본인 계정은 여기서 바꿀 수 없습니다');
  const op = String(fd.get('op'));
  if (op === 'role') { const r = String(fd.get('role')); if (r in ROLE_LABEL) await (await db()).run('UPDATE users SET role = ? WHERE id = ? AND team_id = ?', r, id, u.teamId); }
  if (op === 'toggle') { await (await db()).run('UPDATE users SET active = 1 - active WHERE id = ? AND team_id = ?', id, u.teamId); await (await db()).run('DELETE FROM sessions WHERE user_id = ?', id); }
  if (op === 'reset') { const temp = randomBytes(6).toString('base64url') + '7a'; await (await db()).run('UPDATE users SET pw_hash = ?, must_change_pw = 1 WHERE id = ? AND team_id = ?', hashPassword(temp), id, u.teamId); await (await db()).run('DELETE FROM sessions WHERE user_id = ?', id); audit(u.teamId, u.id, 'member_reset', { id }); await showSecret(String((await (await db()).get<{ email: string }>('SELECT email FROM users WHERE id = ?', id))?.email ?? ''), temp); }
  audit(u.teamId, u.id, 'member_update', { id, op }); revalidatePath('/settings');
}
async function saveTeam(fd: FormData) {
  'use server'; const u = await requireUser('manage_team');
  const days = Math.max(30, Math.min(3650, Number(fd.get('retention')) || 730));
  const comps = String(fd.get('competitors') ?? '').split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 60);
  const ai = fd.get('ai') === 'on' ? 1 : 0;
  await (await db()).run('UPDATE teams SET retention_days = ?, competitors_json = ?, allow_external_ai = ? WHERE id = ?', days, JSON.stringify(comps), ai, u.teamId);
  audit(u.teamId, u.id, 'team_settings', { days, ai, comps: comps.length }); back('저장했습니다', true);
}
async function purge() {
  'use server'; const u = await requireUser('delete_data');
  const r = await purgeExpired(u.teamId, undefined, u.id); back(`보존기간(${r.cutoff} 이전) 경과: 고객 ${r.customersDeleted}명 삭제, 재컨택 금지 ${r.dncKeptScrubbed}명은 보호 표시만 유지`, true);
}
async function wipe(fd: FormData) {
  'use server'; const u = await requireUser('delete_data');
  if (String(fd.get('confirm')) !== '전체 삭제') back('확인 문구가 다릅니다');
  await deleteAllTeamData(u.teamId, u.id); back('팀의 상담 데이터를 모두 삭제했습니다', true);
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string; issued?: string }> }) {
  const u = await pageUser('manage_team');
  const { e, ok, issued } = await searchParams;
  let flash: { email: string; temp: string } | null = null;
  if (issued) { try { flash = JSON.parse((await cookies()).get('ci_flash_pw')?.value ?? 'null'); } catch { flash = null; } }
  const users = await (await db()).all('SELECT id, email, name, role, active, created_at FROM users WHERE team_id = ? ORDER BY id', u.teamId) as Record<string, string | number>[];
  const t = await (await db()).get('SELECT * FROM teams WHERE id = ?', u.teamId) as Record<string, string | number | null>;
  const ai = await externalAiStatus(u.teamId);
  const programsAll = await listPrograms(u.teamId, true);
  const comps: string[] = t.competitors_json ? JSON.parse(String(t.competitors_json)) : DEFAULT_COMPETITORS;
  return (
    <>
      <h1>설정 · 권한 · 삭제 정책</h1>
      {e && <p className="alert err">{e}</p>}{ok && <p className="alert ok">{ok}</p>}
      {issued && (flash ? <p className="alert ok">{flash.email} 임시 비밀번호: <b style={{ fontFamily: 'monospace', fontSize: 15 }}>{flash.temp}</b> — 본인에게 직접 전달하세요(첫 로그인 때 바꿔야 함). 1분 뒤에는 다시 볼 수 없습니다.</p>
        : <p className="alert">임시 비밀번호 표시 시간이 지났습니다. 필요하면 ‘비밀번호 초기화’로 다시 발급하세요.</p>)}
      <div className="card section"><h2>팀원과 권한</h2>
        <table className="t"><thead><tr><th>이름</th><th>이메일</th><th>역할</th><th>상태</th><th></th></tr></thead>
          <tbody>{users.map(m => <tr key={m.id}><td>{m.name}</td><td>{m.email}</td>
            <td><form action={updateMember} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="op" value="role" />
              <select name="role" defaultValue={String(m.role)} disabled={m.id === u.id}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>{m.id !== u.id && <button className="btn">변경</button>}</form></td>
            <td>{m.active ? '사용' : <span className="tag bad">중지</span>}</td>
            <td>{m.id !== u.id && <div className="row">
              <form action={updateMember}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="op" value="toggle" /><button className="btn">{m.active ? '사용 중지' : '다시 사용'}</button></form>
              <form action={updateMember}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="op" value="reset" /><button className="btn">비밀번호 초기화</button></form></div>}</td></tr>)}</tbody></table>
        <form action={addMember} className="row section"><input name="name" placeholder="이름" required /><input name="email" type="email" placeholder="이메일" required />
          <select name="role">{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><button className="btn primary">팀원 추가</button></form>
        <p className="note">관리자: 전체 · 원장: 대시보드·보고서·회의(근거 문장 포함, 고객 목록 제외) · 상담팀: 업로드·고객 상태·회의 · 열람자: 집계 수치만. 재컨택 금지 해제와 데이터 삭제는 관리자만.</p>
      </div>
      <div className="card section"><h2>모집반</h2>
        <p className="note">상담 시트가 반별로 나뉘어 있어 업로드할 때 반을 고릅니다. 이름을 바꿔도 기존 자료는 그대로 그 반에 남습니다. 모집이 끝난 반은 ‘숨기기’하면 선택 목록에서 빠지고 자료는 보존됩니다. <b>등록번호</b>: 상담일지 ‘등록번호’ 열에 이 번호가 있으면 그 반 등록생으로 봅니다(개강일 기준 자동 나누기에서 날짜보다 우선).</p>
        <table className="t"><thead><tr><th>모집반</th><th>상태</th><th></th></tr></thead><tbody>
          {programsAll.map(p => <tr key={p.id}><td>
            <form action={saveProgram} className="row"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? '1' : '0'} /><input name="name" defaultValue={p.name} maxLength={40} /><input name="code" defaultValue={p.regCode ?? ''} placeholder="등록번호" inputMode="numeric" maxLength={12} style={{ width: 90 }} /><button className="btn">저장</button></form></td>
            <td>{p.active ? <span className="tag good">사용 중</span> : <span className="tag">숨김</span>}</td>
            <td><form action={saveProgram}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? '0' : '1'} /><button className="btn">{p.active ? '숨기기' : '다시 사용'}</button></form></td></tr>)}
        </tbody></table>
        <form action={saveProgram} className="row section"><input name="name" placeholder="새 모집반 이름 (예: 반수반)" maxLength={40} required /><button className="btn">모집반 추가</button></form>
      </div>
      <form action={saveTeam} className="card section grid"><h2>분석·보존 설정</h2>
        <label className="f">보존기간(일) — 마지막 활동 후 이 기간이 지나면 삭제 대상<input type="number" name="retention" min={30} max={3650} defaultValue={Number(t.retention_days)} style={{ width: 120 }} /></label>
        <label className="f">경쟁·비교 키워드(쉼표 구분)<textarea name="competitors" rows={2} defaultValue={comps.join(', ')} /></label>
        <label className="row"><input type="checkbox" name="ai" defaultChecked={!!t.allow_external_ai} disabled={!ai.env || !ai.key} /> 외부 AI 요약 허용 (마스킹된 집계 질문만 전송)</label>
        <p className="note">서버 설정: ALLOW_EXTERNAL_AI={ai.env ? 'true' : 'false'} · API 키 {ai.key ? '있음(서버 전용)' : '없음'} → 현재 {ai.enabled ? '허용됨' : '차단됨'}. 서버 설정이 꺼져 있으면 이 체크는 켤 수 없습니다.</p>
        <div><button className="btn primary">저장</button></div></form>
      <div className="card section grid"><h2>삭제</h2>
        <p className="note">원본 파일은 저장하지 않습니다. 저장되는 것은 가명 고객, 개인정보를 가린 상담 문장, 연락처 해시뿐입니다. 재컨택 금지 고객은 재연락 방지를 위해 해시와 표시만 남깁니다.</p>
        <form action={purge}><button className="btn">보존기간 지난 데이터 지금 삭제</button></form>
        <form action={wipe} className="row"><input name="confirm" placeholder="‘전체 삭제’ 입력" /><button className="btn danger">팀 상담 데이터 전체 삭제</button></form>
      </div>
    </>
  );
}
