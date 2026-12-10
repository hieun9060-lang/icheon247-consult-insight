import 'server-only';
import { db } from './db';
export type Guide = { id: number; concept: string; question: string; answer: string; checks: string | null; updated_at: string; program_id: number | null };
/** 응대 문구: 공통 문구(program_id 없음) + 모집반 전용 문구. 반을 고르면 같은 유형은 반 전용 문구가 공통 문구를 대신한다. */
export async function listGuides(teamId: number, programId: number | null = null) {
  const rows = await (await db()).all<Guide>('SELECT id, concept, question, answer, checks, updated_at, program_id FROM guides WHERE team_id = ? AND (program_id IS NULL OR program_id = ?) ORDER BY concept, id', teamId, programId ?? -1);
  const by = new Map<string, Guide>();
  for (const g of rows) { const cur = by.get(g.concept); if (!cur || (g.program_id != null && cur.program_id == null)) by.set(g.concept, { ...g, program_id: g.program_id == null ? null : Number(g.program_id) }); }
  return [...by.values()];
}
export async function listActions(teamId: number) {
  return (await db()).all<Record<string, string | number | null>>("SELECT a.*, m.title AS meeting_title FROM actions a LEFT JOIN meetings m ON m.id = a.meeting_id WHERE a.team_id = ? ORDER BY CASE a.status WHEN 'done' THEN 1 ELSE 0 END, CASE WHEN a.due IS NULL THEN 1 ELSE 0 END, a.due, a.id DESC", teamId);
}
export async function getReportNotes(teamId: number, weekStart: string) {
  const r = await (await db()).get<Record<string, string | null>>('SELECT n.highlights, n.improvements, n.plans, n.updated_at, u.name FROM report_notes n LEFT JOIN users u ON u.id = n.updated_by WHERE n.team_id = ? AND n.week_start = ?', teamId, weekStart);
  return r ? { highlights: r.highlights ?? '', improvements: r.improvements ?? '', plans: r.plans ?? '', updatedAt: r.updated_at ?? '', updatedBy: r.name ?? '' } : {};
}
export async function listMeetings(teamId: number) {
  return (await db()).all<Record<string, string | number | null>>('SELECT * FROM meetings WHERE team_id = ? ORDER BY date DESC, id DESC LIMIT 30', teamId);
}
