import { currentUser, verifyPassword, hashPassword, validatePassword } from '../../../lib/server/auth';
import { db, audit } from '../../../lib/server/db';
import { redirect } from 'next/navigation';
async function change(fd: FormData) {
  'use server';
  const u = await currentUser(); if (!u) redirect('/login');
  const cur = String(fd.get('current') ?? ''), nw = String(fd.get('next') ?? '');
  const row = await (await db()).get('SELECT pw_hash FROM users WHERE id = ?', u.id) as { pw_hash: string };
  if (!verifyPassword(cur, row.pw_hash)) redirect('/password?e=' + encodeURIComponent('현재 비밀번호가 다릅니다'));
  const err = validatePassword(nw); if (err) redirect('/password?e=' + encodeURIComponent(err));
  await (await db()).run('UPDATE users SET pw_hash = ?, must_change_pw = 0 WHERE id = ?', hashPassword(nw), u.id);
  await (await db()).run('DELETE FROM sessions WHERE user_id = ?', u.id);
  audit(u.teamId, u.id, 'password_change');
  redirect('/login?e=' + encodeURIComponent('비밀번호가 변경되었습니다. 다시 로그인하세요.'));
}
export default async function Pw({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const u = await currentUser(); if (!u) redirect('/login');
  const { e } = await searchParams;
  return (
    <div className="card" style={{ maxWidth: 420 }}>
      <h1>비밀번호 변경</h1>
      {u.mustChangePw && <p className="alert">처음 로그인했습니다. 임시 비밀번호를 바꿔야 다른 화면을 쓸 수 있습니다.</p>}
      {e && <p className="alert err">{e}</p>}
      <form action={change} className="grid">
        <label className="f">현재 비밀번호<input name="current" type="password" required /></label>
        <label className="f">새 비밀번호 (10자 이상, 영문+숫자)<input name="next" type="password" required minLength={10} /></label>
        <button className="btn primary">변경</button>
      </form>
    </div>
  );
}
