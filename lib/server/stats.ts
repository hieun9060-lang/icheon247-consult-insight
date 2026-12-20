import 'server-only';
import { db, now, audit, Row } from './db';
import { listPrograms } from './programs';
import type { StatRow, StatSheet, RecruitDay } from '../engine/stats';

/** 인원현황(날짜별 집계) 저장. 같은 모집 연도·모집반·날짜는 새 값으로 바꾼다(직접 시트 값과 전년대비 값은 따로 보관) */
export async function importStats(teamId: number, userId: number, sheets: StatSheet[], label: string) {
  const programs = await listPrograms(teamId, true);
  // '전체'(이천 시트 N수반 합계)는 program_id 0
  const pid = (name: string) => (name === '전체' ? 0 : programs.find(p => p.name === name)?.id ?? programs.find(p => p.name.includes(name.replace('반', '')))?.id ?? null);
  const d = await db();
  const out: { sheet: string; season: number; program: string; days: number; prevDays: number; cutoff: string | null; note?: string }[] = [];
  await d.tx(async t => {
    for (const sh of sheets) {
      const p = pid(sh.program);
      if (p == null) continue;
      for (const src of ['direct', 'prev'] as const) for (const season of [...new Set(sh.rows.map(r => r.season))]) {
        const rs = sh.rows.filter(r => r.source === src && r.season === season);
        if (!rs.length) continue;
        const from = rs.reduce((a, r) => (r.date < a ? r.date : a), rs[0].date), to = rs.reduce((a, r) => (r.date > a ? r.date : a), rs[0].date);
        await t.run('DELETE FROM stat_days WHERE team_id = ? AND season = ? AND program_id = ? AND source = ? AND date >= ? AND date <= ?', teamId, season, p, src, from, to);
        for (let i = 0; i < rs.length; i += 100) {
          const b = rs.slice(i, i + 100);
          await t.run(`INSERT INTO stat_days (team_id, season, program_id, date, phone, visit, online, registered, cancelled, cum, source, upload_label, updated_at) VALUES ${b.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',')}`,
            ...b.flatMap(r => [teamId, r.season, p, r.date, r.phone, r.visit, r.online, r.registered, r.cancelled, r.cum, src, label, now()]));
        }
      }
      out.push({ sheet: sh.sheet, season: sh.season, program: sh.program, days: sh.rows.filter(r => r.source === 'direct').length, prevDays: sh.prevRows, cutoff: sh.cutoff, note: sh.note });
    }
    await audit(teamId, userId, 'stats_upload', { label, sheets: out.length }, t);
  });
  return out;
}

export async function loadStats(teamId: number): Promise<StatRow[]> {
  const names = new Map((await listPrograms(teamId, true)).map(p => [p.id, p.name]));
  const rows = await (await db()).all<Row>('SELECT season, program_id, date, phone, visit, online, registered, cancelled, cum, source FROM stat_days WHERE team_id = ?', teamId);
  return rows.map(r => ({ season: Number(r.season), program: Number(r.program_id) === 0 ? '전체' : names.get(Number(r.program_id)) ?? '?', date: String(r.date), phone: Number(r.phone), visit: Number(r.visit), online: Number(r.online),
    registered: Number(r.registered), cancelled: Number(r.cancelled), cum: r.cum == null ? null : Number(r.cum), source: r.source as 'direct' | 'prev' }));
}

export async function clearStats(teamId: number, userId: number) {
  const n = await (await db()).run('DELETE FROM stat_days WHERE team_id = ?', teamId) + await (await db()).run('DELETE FROM recruit_days WHERE team_id = ?', teamId);
  await audit(teamId, userId, 'stats_clear', { rows: n });
  return n;
}

/** 모집 연도별 반 개강일(학원 일정이라 코드가 아닌 DB에만 둔다) */
export async function listStarts(teamId: number) {
  const names = new Map((await listPrograms(teamId, true)).map(p => [p.id, p.name]));
  return (await (await db()).all<Row>('SELECT season, program_id, start_date FROM program_starts WHERE team_id = ? ORDER BY season, start_date', teamId))
    .map(r => ({ season: Number(r.season), programId: Number(r.program_id), program: names.get(Number(r.program_id)) ?? '?', date: String(r.start_date) }));
}
export async function saveStart(teamId: number, userId: number, season: number, programId: number, date: string | null) {
  const d = await db();
  await d.run('DELETE FROM program_starts WHERE team_id = ? AND season = ? AND program_id = ?', teamId, season, programId);
  if (date) await d.run('INSERT INTO program_starts (team_id, season, program_id, start_date, updated_at) VALUES (?,?,?,?,?)', teamId, season, programId, date, now());
  await audit(teamId, userId, 'program_start', { season, programId, date });
}

/** 누적통계현황(일별) 저장: 올린 표에 있는 모집 연도는 통째로 새 값으로 바꾼다 */
export async function importRecruitDays(teamId: number, userId: number, rows: RecruitDay[], label: string) {
  const d = await db();
  const seasons = [...new Set(rows.map(r => r.season))].sort();
  await d.tx(async t => {
    for (const se of seasons) {
      await t.run('DELETE FROM recruit_days WHERE team_id = ? AND season = ?', teamId, se);
      const rs = rows.filter(r => r.season === se);
      for (let i = 0; i < rs.length; i += 100) {
        const b = rs.slice(i, i + 100);
        await t.run(`INSERT INTO recruit_days (team_id, season, date, phone, visit, online, registered, cancelled, admitted, left_n, expelled, upload_label, updated_at) VALUES ${b.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',')}`,
          ...b.flatMap(r => [teamId, r.season, r.date, r.phone, r.visit, r.online, r.registered, r.cancelled, r.admitted, r.left, r.expelled, label, now()]));
      }
    }
    await audit(teamId, userId, 'recruit_days_upload', { label, seasons }, t);
  });
  return seasons.map(se => ({ season: se, days: rows.filter(r => r.season === se).length }));
}
export async function loadRecruitDays(teamId: number): Promise<RecruitDay[]> {
  return (await (await db()).all<Row>('SELECT season, date, phone, visit, online, registered, cancelled, admitted, left_n, expelled FROM recruit_days WHERE team_id = ?', teamId))
    .map(r => ({ season: Number(r.season), date: String(r.date), phone: Number(r.phone), visit: Number(r.visit), online: Number(r.online), registered: Number(r.registered),
      cancelled: Number(r.cancelled), admitted: Number(r.admitted), left: Number(r.left_n), expelled: Number(r.expelled) }));
}
