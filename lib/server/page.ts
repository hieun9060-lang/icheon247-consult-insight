import 'server-only';
import { redirect } from 'next/navigation';
import { currentUser, can, Perm, SessionUser } from './auth';
import { todayKST } from '../engine/dates';

export async function pageUser(perm?: Perm): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect('/login');
  if (u.mustChangePw) redirect('/password');
  if (perm && !can(u.role, perm)) redirect('/dashboard?denied=1');
  return u;
}

export function pickDate(v: string | string[] | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : todayKST();
}
