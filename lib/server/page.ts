import 'server-only';
import { redirect } from 'next/navigation';
import { currentUser, can, Perm, SessionUser } from './auth';
import { todayKST, asUnit, Unit, seasonOf, seasonEnd } from '../engine/dates';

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

/** 대시보드·보고서 기간: ?unit=day|week|month&date=YYYY-MM-DD (예전 ?week= 도 받음) */
export function pickPeriod(sp: Record<string, string | string[] | undefined>) {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return { unit: asUnit(one(sp.unit)), date: pickDate(one(sp.date) ?? one(sp.week)) };
}
/** 보고서 팀 코멘트 저장 키: 주는 주 시작일 그대로(기존 자료 호환), 일·월은 접두어로 구분 */
export const noteKey = (unit: Unit, start: string, programId: number | null = null) => `${programId ? `P${programId}|` : ''}${unit === 'week' ? start : `${unit === 'day' ? 'D' : 'M'}:${start}`}`;
/** 지난 모집 연도를 볼 때 날짜를 따로 고르지 않았으면 그 모집 연도의 마지막 날을 기준으로 */
export function fitSeasonDate(date: string, season: number, sp: Record<string, string | string[] | undefined>) {
  if (sp.date || sp.week) return date;
  return seasonOf(date) === season ? date : seasonEnd(season);
}
