import { NextResponse } from 'next/server';
import { requireUser } from '../../../lib/server/auth';
import { listPrograms, PROGRAM_COOKIE } from '../../../lib/server/programs';

export const runtime = 'nodejs';

/** 화면 위쪽 모집반 선택: 쿠키에 저장하고 보던 화면으로 돌아간다(id=0 이면 전체) */
export async function GET(req: Request) {
  const u = await requireUser();
  const url = new URL(req.url);
  const id = Number(url.searchParams.get('id') ?? 0);
  const back = url.searchParams.get('back') ?? '/dashboard';
  const safeBack = back.startsWith('/') && !back.startsWith('//') ? back : '/dashboard';
  const res = NextResponse.redirect(new URL(safeBack, url.origin), 303);
  const ok = id && (await listPrograms(u.teamId)).some(p => p.id === id);
  if (ok) res.cookies.set(PROGRAM_COOKIE, String(id), { httpOnly: true, sameSite: 'strict', secure: url.protocol === 'https:', path: '/', maxAge: 60 * 60 * 24 * 180 });
  else res.cookies.delete(PROGRAM_COOKIE);
  return res;
}
