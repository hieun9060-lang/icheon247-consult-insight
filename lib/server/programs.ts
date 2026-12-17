import 'server-only';
import { cookies } from 'next/headers';
import { db, now, Row } from './db';

/** 모집반: 상담 시트가 반별로 나뉘어 있어(프리조기선발반·조기선발반·재수정규반 …) 업로드마다 반을 지정한다. */
export type Program = { id: number; name: string; sort: number; active: boolean; regCode: string | null };
export const DEFAULT_PROGRAMS = ['프리조기선발반', '조기선발반', '재수정규반'];
export const PROGRAM_COOKIE = 'ci_prog';
export const SEASON_COOKIE = 'ci_season';

const n = (v: unknown) => Number(v ?? 0);

/** 팀의 모집반 목록. 처음 부르면 기본 3개 반을 만든다. */
export async function listPrograms(teamId: number, includeHidden = false): Promise<Program[]> {
  const d = await db();
  let rows = await d.all<Row>('SELECT id, name, sort, active, reg_code FROM programs WHERE team_id = ? ORDER BY sort, id', teamId);
  if (!rows.length) {
    for (const [i, name] of DEFAULT_PROGRAMS.entries())
      await d.run('INSERT INTO programs (team_id, name, sort, active, created_at) VALUES (?,?,?,?,?)', teamId, name, i + 1, 1, now());
    rows = await d.all<Row>('SELECT id, name, sort, active, reg_code FROM programs WHERE team_id = ? ORDER BY sort, id', teamId);
  }
  return rows.map(r => ({ id: n(r.id), name: String(r.name), sort: n(r.sort), active: !!n(r.active), regCode: r.reg_code ? String(r.reg_code) : null })).filter(p => includeHidden || p.active);
}

export async function getProgram(teamId: number, id: number | null | undefined) {
  if (!id) return null;
  return (await listPrograms(teamId, true)).find(p => p.id === id) ?? null;
}

/** 화면 위쪽에서 고른 반(쿠키). 없거나 다른 팀 반이면 전체(null). */
export async function currentProgram(teamId: number): Promise<Program | null> {
  const v = Number((await cookies()).get(PROGRAM_COOKIE)?.value);
  if (!v) return null;
  return (await listPrograms(teamId)).find(p => p.id === v) ?? null;
}

/** 위쪽에서 고른 모집 연도: 숫자(그 연도만) 또는 'cmp'(올해 vs 전년). 기본은 오늘이 속한 모집 연도 */
export async function currentSeasonMode(): Promise<{ season: number; compare: boolean }> {
  const { seasonOf } = await import('../engine/dates');
  const { todayKST } = await import('../engine/dates');
  const cur = seasonOf(todayKST());
  const v = (await cookies()).get(SEASON_COOKIE)?.value ?? '';
  if (v === 'cmp') return { season: cur, compare: true };
  const n = Number(v);
  return { season: n >= 2020 && n <= 2100 ? n : cur, compare: false };
}

/** 화면용 데이터.
 *  ctx: 고른 모집 연도(비교 모드면 올해) + 고른 모집반으로 좁힌 자료
 *  prev: 비교 모드일 때 전년 모집 연도 + 같은 모집반 자료
 *  full / prevFull: 모집반을 좁히기 전(반별 비교 표용) */
export async function loadScope(teamId: number) {
  const { loadCtx } = await import('./store');
  const { scopeCtx } = await import('../engine/programs');
  const { seasonCtx } = await import('../engine/seasons');
  const all = await loadCtx(teamId);
  const programs = await listPrograms(teamId);
  const program = await currentProgram(teamId);
  const { season, compare } = await currentSeasonMode();
  const names = new Map((await listPrograms(teamId, true)).map(p => [p.id, p.name]));
  const seasons = [...new Set([season, ...all.customers.map(c => c.season ?? 0).filter(Boolean)])].sort((a, b) => b - a);
  const full = seasonCtx(all, season);
  const prevFull = compare ? seasonCtx(all, season - 1) : null;
  const narrow = (c: typeof all) => (program ? scopeCtx(c, program.id, names) : c);
  // 연도별 비교: 올해 + 자료가 있는 지난 모집 연도(최대 2개 → 3개년)
  const years = compare ? [0, 1, 2].map(i => season - i).filter((s, i) => i < 2 || seasons.includes(s)).map(s => { const f = seasonCtx(all, s); return { season: s, ctx: narrow(f), full: f }; }) : [];
  return { all, full, prevFull, programs, program, names, season, compare, seasons, years, ctx: narrow(full), prev: prevFull ? narrow(prevFull) : null };
}
