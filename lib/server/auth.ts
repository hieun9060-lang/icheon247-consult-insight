import 'server-only';
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { db, audit, now } from './db';

export type Role = 'admin' | 'director' | 'counselor' | 'viewer';
export const ROLE_LABEL: Record<Role, string> = { admin: '관리자', director: '원장', counselor: '상담팀', viewer: '열람자' };

export type Perm = 'upload' | 'view_evidence' | 'view_customers' | 'meeting' | 'change_status' | 'clear_dnc' | 'manage_team' | 'delete_data' | 'export';
const PERMS: Record<Role, Perm[]> = {
  admin: ['upload', 'view_evidence', 'view_customers', 'meeting', 'change_status', 'clear_dnc', 'manage_team', 'delete_data', 'export'],
  director: ['view_evidence', 'meeting', 'export'],
  counselor: ['upload', 'view_evidence', 'view_customers', 'meeting', 'change_status', 'export'],
  viewer: [],
};
export const can = (role: Role, p: Perm) => PERMS[role].includes(p);

export interface SessionUser { id: number; teamId: number; email: string; name: string; role: Role; teamName: string; mustChangePw: boolean }

const COOKIE = 'ci_session';
const TTL_HOURS = 12;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, s, h] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(h, 'base64');
  const got = scryptSync(pw, Buffer.from(s, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(want, got);
}
export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return '비밀번호는 10자 이상이어야 합니다';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return '영문과 숫자를 함께 사용하세요';
  return null;
}
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createTeam(name: string) {
  return (await db()).insert('INSERT INTO teams (name, created_at) VALUES (?,?)', name, now());
}
export async function createUser(teamId: number, email: string, name: string, role: Role, pw: string, mustChange = true) {
  const err = validatePassword(pw); if (err) throw new Error(err);
  const d = await db();
  if (await d.get('SELECT id FROM users WHERE email = ?', email.toLowerCase().trim())) throw new Error('이미 등록된 이메일입니다');
  return d.insert('INSERT INTO users (team_id, email, name, role, pw_hash, must_change_pw, created_at) VALUES (?,?,?,?,?,?,?)',
    teamId, email.toLowerCase().trim(), name, role, hashPassword(pw), mustChange ? 1 : 0, now());
}

export async function login(email: string, pw: string): Promise<{ token: string } | { error: string }> {
  const d = await db();
  const u = await d.get<Record<string, unknown>>('SELECT * FROM users WHERE email = ?', email.toLowerCase().trim());
  if (!u || !u.active) return { error: '이메일 또는 비밀번호가 올바르지 않습니다' };
  if (u.locked_until && String(u.locked_until) > new Date().toISOString()) return { error: '로그인 시도가 많아 15분간 잠겼습니다' };
  if (!verifyPassword(pw, String(u.pw_hash))) {
    const failed = Number(u.failed) + 1;
    const lock = failed >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null;
    await d.run('UPDATE users SET failed = ?, locked_until = ? WHERE id = ?', lock ? 0 : failed, lock, Number(u.id));
    await audit(Number(u.team_id), Number(u.id), 'login_failed');
    return { error: '이메일 또는 비밀번호가 올바르지 않습니다' };
  }
  await d.run('UPDATE users SET failed = 0, locked_until = NULL WHERE id = ?', Number(u.id));
  const token = randomBytes(32).toString('base64url');
  const exp = new Date(Date.now() + TTL_HOURS * 3600000).toISOString();
  await d.run('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?,?,?,?)', sha(token), Number(u.id), exp, now());
  await audit(Number(u.team_id), Number(u.id), 'login');
  return { token };
}

export async function userFromToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const r = await (await db()).get<Record<string, unknown>>(`SELECT u.id, u.team_id, u.email, u.name, u.role, u.must_change_pw, t.name AS team_name, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN teams t ON t.id = u.team_id WHERE s.token_hash = ? AND u.active = 1`, sha(token));
  if (!r || String(r.expires_at) < new Date().toISOString()) return null;
  return { id: Number(r.id), teamId: Number(r.team_id), email: String(r.email), name: String(r.name), role: r.role as Role, teamName: String(r.team_name), mustChangePw: !!r.must_change_pw };
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1', path: '/', maxAge: TTL_HOURS * 3600 });
}
export async function logout() {
  const c = await cookies(); const t = c.get(COOKIE)?.value;
  if (t) await (await db()).run('DELETE FROM sessions WHERE token_hash = ?', sha(t));
  c.delete(COOKIE);
}
export async function currentUser(): Promise<SessionUser | null> {
  return userFromToken((await cookies()).get(COOKIE)?.value);
}

export class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }
export async function requireUser(perm?: Perm): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, '로그인이 필요합니다');
  if (perm && !can(u.role, perm)) throw new HttpError(403, '권한이 없습니다');
  return u;
}
