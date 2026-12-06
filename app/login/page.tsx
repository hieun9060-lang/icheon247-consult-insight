import { login, setSessionCookie, currentUser } from '../../lib/server/auth';
import { redirect } from 'next/navigation';
import { db } from '../../lib/server/db';
export const dynamic = 'force-dynamic';
async function doLogin(fd: FormData) {
  'use server';
  const r = await login(String(fd.get('email') ?? ''), String(fd.get('password') ?? ''));
  if ('error' in r) redirect('/login?e=' + encodeURIComponent(r.error));
  await setSessionCookie(r.token);
  redirect('/dashboard');
}
export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  if (await currentUser()) redirect('/dashboard');
  const none = Number((await (await db()).get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))?.n ?? 0) === 0;
  if (none) redirect('/setup');
  const { e } = await searchParams;
  return (
    <div className="login card">
      <h1>상담 인사이트</h1>
      <p className="sub">이투스247 이천기숙학원 내부 전용 · 권한 있는 팀원만 접속</p>
      {e && <p className="alert err">{e}</p>}
      <form action={doLogin} className="grid">
        <label className="f">이메일<input name="email" type="email" required autoComplete="username" /></label>
        <label className="f">비밀번호<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="btn primary" type="submit">로그인</button>
      </form>
      <p className="note" style={{ marginTop: 14 }}>학생·학부모 개인정보는 업로드 단계에서 제거되며 이 앱에 저장되지 않습니다.</p>
    </div>
  );
}
