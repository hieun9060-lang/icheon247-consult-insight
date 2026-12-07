import { redirect } from 'next/navigation';
import { timingSafeEqual } from 'node:crypto';
import { db } from '../../lib/server/db';
import { createTeam, createUser, validatePassword } from '../../lib/server/auth';
export const dynamic = 'force-dynamic';

// 첫 관리자 만들기: 사용자가 한 명도 없고, 서버 환경변수 SETUP_TOKEN(없으면 HMAC_SECRET)과 일치할 때만 동작(이후 자동 잠김)
async function noUsers() { const r = await (await db()).get<{ n: number }>('SELECT COUNT(*) AS n FROM users'); return Number(r?.n ?? 0) === 0; }
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
async function setup(fd: FormData) {
  'use server';
  const tok = (process.env.SETUP_TOKEN || process.env.HMAC_SECRET || '').trim();
  if (!(await noUsers())) redirect('/login');
  if (tok.length < 16 || !same(String(fd.get('token') ?? '').trim(), tok)) redirect('/setup?e=' + encodeURIComponent('설치 토큰이 맞지 않습니다'));
  const pw = String(fd.get('password') ?? ''); const err = validatePassword(pw);
  if (err) redirect('/setup?e=' + encodeURIComponent(err));
  const team = await createTeam(String(fd.get('team') || '이투스247 이천기숙학원 상담팀').slice(0, 60));
  await createUser(team, String(fd.get('email')), String(fd.get('name') || '관리자').slice(0, 40), 'admin', pw, false);
  redirect('/login?e=' + encodeURIComponent('관리자 계정을 만들었습니다. 로그인하세요.'));
}
export default async function Setup({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  if (!(await noUsers())) redirect('/login');
  const { e } = await searchParams;
  const ready = (process.env.SETUP_TOKEN || process.env.HMAC_SECRET || '').trim().length >= 16;
  return (
    <div className="login card">
      <h1>첫 관리자 설정</h1>
      <p className="sub">사용자가 아직 없을 때 한 번만 열립니다.</p>
      {!ready && <p className="alert err">서버 환경변수 HMAC_SECRET(또는 SETUP_TOKEN)이 없어 설정할 수 없습니다.</p>}
      {e && <p className="alert err">{e}</p>}
      <form action={setup} className="grid">
        <label className="f">설치 토큰 (Vercel에 넣은 SETUP_TOKEN, 없으면 HMAC_SECRET 값)<input name="token" type="password" required /></label>
        <label className="f">팀 이름<input name="team" defaultValue="이투스247 이천기숙학원 상담팀" /></label>
        <label className="f">관리자 이름<input name="name" required /></label>
        <label className="f">관리자 이메일<input name="email" type="email" required /></label>
        <label className="f">비밀번호 (10자 이상, 영문+숫자)<input name="password" type="password" required minLength={10} /></label>
        <button className="btn primary" disabled={!ready}>관리자 만들기</button>
      </form>
    </div>
  );
}
