import 'server-only';
import { cookies } from 'next/headers';
import { db, now, Row } from './db';

/** 모집반: 상담 시트가 반별로 나뉘어 있어(프리조기선발반·조기선발반·재수정규반 …) 업로드마다 반을 지정한다. */
export type Program = { id: number; name: string; sort: number; active: boolean };
export const DEFAULT_PROGRAMS = ['프리조기선발반', '조기선발반', '재수정규반'];
export const PROGRAM_COOKIE = 'ci_prog';

const n = (v: unknown) => Number(v ?? 0);

/** 팀의 모집반 목록. 처음 부르면 기본 3개 반을 만든다. */
export async function listPrograms(teamId: number, includeHidden = false): Promise<Program[]> {
  const d = await db();
  let rows = await d.all<Row>('SELECT id, name, sort, active FROM programs WHERE team_id = ? ORDER BY sort, id', teamId);
  if (!rows.length) {
    for (const [i, name] of DEFAULT_PROGRAMS.entries())
      await d.run('INSERT INTO programs (team_id, name, sort, active, created_at) VALUES (?,?,?,?,?)', teamId, name, i + 1, 1, now());
    rows = await d.all<Row>('SELECT id, name, sort, active FROM programs WHERE team_id = ? ORDER BY sort, id', teamId);
  }
  return rows.map(r => ({ id: n(r.id), name: String(r.name), sort: n(r.sort), active: !!n(r.active) })).filter(p => includeHidden || p.active);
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

/** 화면용 데이터: 고른 모집반이 있으면 그 반으로 좁힌 ctx, 없으면 전체. full 은 반별 비교용 전체 ctx */
export async function loadScope(teamId: number) {
  const { loadCtx } = await import('./store');
  const { scopeCtx } = await import('../engine/programs');
  const full = await loadCtx(teamId);
  const programs = await listPrograms(teamId);
  const program = await currentProgram(teamId);
  const names = new Map((await listPrograms(teamId, true)).map(p => [p.id, p.name]));
  return { full, programs, program, names, ctx: program ? scopeCtx(full, program.id, names) : full };
}
