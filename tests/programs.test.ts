import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { resetDbForTests, db as getDb } from '../lib/server/db';
import { createTeam, createUser } from '../lib/server/auth';
import { importRows, loadCtx, deleteUpload } from '../lib/server/store';
import { listPrograms } from '../lib/server/programs';
import { listGuides } from '../lib/server/guides';
import { parseInput } from '../lib/engine/parse';
import { autoMap } from '../lib/engine/mapping';
import { followUps, cumulative } from '../lib/engine/analyze';
import { scopeCtx, programCumulative, moveStats } from '../lib/engine/programs';
import { seasonCtx, multiPeriodCompare, multiCumulativeCompare, untilCtx } from '../lib/engine/seasons';
import { seasonOf, lastYearSame } from '../lib/engine/dates';

const REF = '2026-12-06';
let T: number, U: number, rows: string[][], header: string[] | null;
let P: { id: number; name: string }[];
const up = (rs: string[][], pid: number, ref = REF) => importRows(T, U, rs, autoMap(rs, header).mapping, ref, 'xlsx', pid);

beforeAll(async () => {
  if (!process.env.DATABASE_URL) process.env.DATABASE_FILE = ':memory:';
  await resetDbForTests();
  T = await createTeam('모집반 테스트'); U = await createUser(T, 'p@test.local', '관리자', 'admin', 'Passw0rd!!');
  const t = await parseInput({ text: fs.readFileSync('samples/sample_1_headerless.tsv', 'utf8') });
  rows = t.rows; header = t.header;
  P = await listPrograms(T);
});

describe('모집반(반별 시트) 업로드', () => {
  it('기본 3개 반이 만들어진다', () => {
    expect(P.map(p => p.name)).toEqual(['프리조기선발반', '조기선발반', '재수정규반']);
  });
  it('프리 시트 → 조기 시트로 옮긴 행은 반 이동으로 기록되고 상담 기록은 원래 반에 남는다', async () => {
    const r1 = await up(rows.slice(0, 10), P[0].id);
    expect(r1.programMovesIn).toBe(0);
    const r2 = await up(rows.slice(8, 16), P[1].id, '2026-12-08');
    expect(r2.programMovesIn).toBe(2);
    const ctx = await loadCtx(T);
    const names = new Map(P.map(p => [p.id, p.name]));
    const moved = ctx.customers.filter(c => c.firstProgramId === P[0].id && c.programId === P[1].id);
    expect(moved).toHaveLength(2);
    // 옮겨진 고객의 기존 기록은 프리 반 기록으로 유지
    const pre = scopeCtx(ctx, P[0].id, names), early = scopeCtx(ctx, P[1].id, names);
    expect(pre.customers).toHaveLength(10);
    expect(pre.customers.filter(c => c.movedTo === '조기선발반')).toHaveLength(2);
    expect(followUps(pre, REF).some(c => c.movedTo)).toBe(false);
    expect(early.customers.filter(c => c.movedFrom === '프리조기선발반')).toHaveLength(2);
    expect(pre.activities.every(a => a.programId === P[0].id)).toBe(true);
    // 전체는 한 사람을 한 번만, 반별 합계는 옮겨진 고객만큼 더 큼
    expect(cumulative(ctx).customers).toBe(16);
    expect(cumulative(pre).customers + cumulative(early).customers).toBe(18);
    const pc = programCumulative(ctx, P);
    expect(pc.flows[0]).toMatchObject({ from: '프리조기선발반', to: '조기선발반', customers: 2 });
    expect(moveStats(ctx, P[0].id).out).toBe(2);
  });
  it('옮겨 간 행이 예전 반 시트에 다시 있으면 확인 필요로 알리고, 그 업로드를 지우면 되돌린다', async () => {
    const r3 = await up(rows.slice(0, 10), P[0].id, '2026-12-09');
    expect(r3.programMovesBack).toBe(2);
    expect(r3.warnings.some(w => w.msg.includes('복사'))).toBe(true);
    await deleteUpload(T, r3.uploadId, U);
    const ctx = await loadCtx(T);
    expect(ctx.customers.filter(c => c.firstProgramId === P[0].id && c.programId === P[1].id)).toHaveLength(2);
  });
  it('반 지정 없이 올린 예전 기록은 지우지 않아도 반별 시트를 올리면 그 반으로 정리된다', async () => {
    const T2 = await createTeam('예전 자료'); const U2 = await createUser(T2, 'old@test.local', '관리자', 'admin', 'Passw0rd!!');
    const P2 = await listPrograms(T2);
    const m = autoMap(rows, header).mapping;
    await importRows(T2, U2, rows.slice(0, 20), m, REF, 'tsv', null);          // 모집반 기능 이전(반 미지정)
    const r = await importRows(T2, U2, rows.slice(0, 12), m, REF, 'tsv', P2[0].id); // 프리 시트
    expect(r.activitiesInserted).toBe(0);
    expect(r.activitiesAdopted).toBeGreaterThan(0);
    const ctx = await loadCtx(T2);
    const names = new Map(P2.map(p => [p.id, p.name]));
    expect(scopeCtx(ctx, P2[0].id, names).customers).toHaveLength(12);
    expect(cumulative(ctx).customers).toBe(20);
    expect(programCumulative(ctx, P2).unassigned).toBe(8);
  });
  it('모집 연도: 11월~다음 해 10월, 연도가 다르면 같은 학생도 따로 세고 같은 시점끼리 비교한다', async () => {
    expect(seasonOf('2026-11-01')).toBe(2028); expect(seasonOf('2026-10-31')).toBe(2027); expect(seasonOf('2025-11-15')).toBe(2027);
    expect(lastYearSame('week', '2026-12-14')).toBe('2025-12-15'); expect(lastYearSame('month', '2026-12-09')).toBe('2025-12-01');
    const T3 = await createTeam('2개년'); const U3 = await createUser(T3, 'y@test.local', '관리자', 'admin', 'Passw0rd!!');
    const P3 = await listPrograms(T3); const m = autoMap(rows, header).mapping;
    await importRows(T3, U3, rows.slice(0, 30), m, REF, 'tsv', P3[0].id, 2028);
    const r = await importRows(T3, U3, rows.slice(0, 30), m, REF, 'tsv', P3[0].id, 2027); // 같은 행을 전년도로 → 따로 셈
    expect(r.customersNew).toBe(30);
    const ctx = await loadCtx(T3);
    const a = seasonCtx(ctx, 2028), b = seasonCtx(ctx, 2027);
    expect(a.customers).toHaveLength(30); expect(b.customers).toHaveLength(30);
    expect(r.warnings.some(w => w.msg.includes('모집 연도를 잘못'))).toBe(true);
    await importRows(T3, U3, rows.slice(0, 10), m, '2024-12-06', 'tsv', P3[1].id, 2026); // 3개년
    const ctx3 = await loadCtx(T3); const c3 = seasonCtx(ctx3, 2026);
    expect(c3.customers).toHaveLength(10);
    const years = [{ season: 2028, ctx: a, full: a }, { season: 2027, ctx: b, full: b }, { season: 2026, ctx: c3, full: c3 }];
    const y = multiPeriodCompare(years, 'month', '2026-11-20', P3);
    expect(y.rows.find(x => x.key === 'newInquiries')!.vals).toHaveLength(3);
    expect(y.programRows).toHaveLength(3);
    const c = multiCumulativeCompare(years, '2026-12-06', P3);
    expect(c.days).toEqual(['2026-12-06', '2025-12-06', '2024-12-06']);
    expect(c.funnel[0].vals[0]).toBe(untilCtx(a, '2026-12-06').customers.length);
    expect(c.final[0].vals[2]).toBe(10);
  });
  it('개강일 기준 자동 나누기: 등록한 고객은 등록일, 아니면 상담일로 다음에 개강하는 반', async () => {
    const T4 = await createTeam('자동'); const U4 = await createUser(T4, 'auto-split@test.local', '관리자', 'admin', 'Passw0rd!!');
    const P4 = await listPrograms(T4);
    const st = new Map([[P4[0].id, '2026-12-05'], [P4[1].id, '2027-01-02']]);
    const { programByStarts } = await import('../lib/engine/stats');
    const order = P4.map(p => p.id);
    const m = ['customer_id', 'first_inquiry_date', 'student_name', 'parent_phone', 'inquiry_summary', 'register_date'] as const;
    const rs = [
      ['A1', '2026-11-20', '가', '010-1111-0001', '비용 문의', ''],            // 상담 11/20 → 프리조기
      ['A2', '2026-12-19', '나', '010-1111-0002', '일정 문의', '2026-12-25'],  // 등록 12/25 → 조기
      ['A3', '2026-12-19', '다', '010-1111-0003', '기숙사 문의', '2027-01-19'], // 등록 1/19 → 재수정규
      ['A4', '2026-12-10', '라', '010-1111-0004', '수업 문의', ''],            // 상담 12/10 → 조기
    ];
    const names = new Map(P4.map(p => [p.id, p.name]));
    const r = await importRows(T4, U4, rs, [...m], '2026-12-30', 'tsv', null, 2028, {
      names, programFor: rec => { const reg = rec.activities.filter(a => a.type === 'registered' && a.date).map(a => a.date!).sort().pop(); const d = reg ?? rec.firstInquiryDate; return d ? programByStarts(d, order, st) : null; } });
    expect(r.autoSplit).toEqual({ 프리조기선발반: 1, 조기선발반: 2, 재수정규반: 1 });
    const ctx = await loadCtx(T4);
    const byPseudo = ctx.customers.map(c => names.get(c.programId!)).sort();
    expect(byPseudo).toEqual(['재수정규반', '조기선발반', '조기선발반', '프리조기선발반']);
    // 이 파일의 상담 기록도 그 반으로
    const reg3 = ctx.customers.find(c => names.get(c.programId!) === '재수정규반')!;
    expect(ctx.activities.filter(a => a.customerId === reg3.id).every(a => a.programId === reg3.programId)).toBe(true);
    // 같은 파일을 다시 올려도(이번엔 A4가 1/5 등록) 반을 다시 정하고 기존 기록도 옮김
    rs[3][5] = '2027-01-05';
    await importRows(T4, U4, rs, [...m], '2027-01-10', 'tsv', null, 2028, { names, programFor: rec => { const reg = rec.activities.filter(a => a.type === 'registered' && a.date).map(a => a.date!).sort().pop(); return programByStarts(reg ?? rec.firstInquiryDate!, order, st); } });
    const ctx2 = await loadCtx(T4);
    const a4 = ctx2.customers.find(c => c.firstInquiryDate === '2026-12-10')!;
    expect(names.get(a4.programId!)).toBe('재수정규반');
    expect(ctx2.activities.filter(a => a.customerId === a4.id).every(a => a.programId === a4.programId)).toBe(true);
  });
  it('모집 연도 자동 나누기: 날짜로 모집 연도와 반을 함께 정하고, 예전에 다른 연도로 올린 고객은 옮긴다', async () => {
    const T5 = await createTeam('연도자동'); const U5 = await createUser(T5, 'season-split@test.local', '관리자', 'admin', 'Passw0rd!!');
    const P5 = await listPrograms(T5);
    const { programByStarts } = await import('../lib/engine/stats');
    const { seasonOf } = await import('../lib/engine/dates');
    const order = P5.map(p => p.id), names = new Map(P5.map(p => [p.id, p.name]));
    const sb = new Map([[2027, new Map([[P5[0].id, '2025-12-06'], [P5[1].id, '2026-01-03']])], [2028, new Map([[P5[0].id, '2026-12-05'], [P5[1].id, '2027-01-02']])]]);
    const m = ['customer_id', 'first_inquiry_date', 'student_name', 'parent_phone', 'inquiry_summary', 'register_date'] as const;
    const rs = [
      ['B1', '2025-11-20', '가', '010-2222-0001', '비용 문의', ''],            // 2027 · 프리조기
      ['B2', '2025-12-19', '나', '010-2222-0002', '일정 문의', '2025-12-26'],  // 2027 · 조기
      ['B3', '2026-03-02', '다', '010-2222-0003', '기숙사 문의', ''],          // 2027 · 재수정규
      ['B4', '2026-11-10', '라', '010-2222-0004', '수업 문의', ''],            // 2028 · 프리조기
    ];
    // 예전처럼 모두 2028로 잘못 올린 상태
    await importRows(T5, U5, rs, [...m], '2026-11-19', 'tsv', null, 2028);
    const kd = (rec: import('../lib/engine/normalize').NormRecord) => rec.activities.filter(a => a.type === 'registered' && a.date).map(a => a.date!).sort().pop() ?? rec.firstInquiryDate;
    const r = await importRows(T5, U5, rs, [...m], '2026-11-19', 'tsv', null, 0, {
      names, seasonFor: rec => seasonOf(kd(rec)!), programFor: (rec, s) => programByStarts(kd(rec)!, order, sb.get(s)!) });
    expect(r.seasonSplit).toEqual({ 2027: 3, 2028: 1 });
    expect(r.seasonMoved).toBe(3);
    expect(r.autoSplit).toEqual({ '2027 모집 · 프리조기선발반': 1, '2027 모집 · 조기선발반': 1, '2027 모집 · 재수정규반': 1, '2028 모집 · 프리조기선발반': 1 });
    const ctx = await loadCtx(T5);
    expect(ctx.customers).toHaveLength(4); // 중복 고객이 생기지 않음
    expect(ctx.customers.map(c => `${c.season}:${names.get(c.programId!)}`).sort()).toEqual(['2027:재수정규반', '2027:조기선발반', '2027:프리조기선발반', '2028:프리조기선발반']);
    const acts = ctx.activities.length;
    // 같은 파일을 다시 올려도 그대로
    await importRows(T5, U5, rs, [...m], '2026-11-19', 'tsv', null, 0, { names, seasonFor: rec => seasonOf(kd(rec)!), programFor: (rec, s) => programByStarts(kd(rec)!, order, sb.get(s)!) });
    const ctx2 = await loadCtx(T5);
    expect(ctx2.customers).toHaveLength(4);
    expect(ctx2.activities.length).toBe(acts);
  });
  it('응대 문구: 반 전용 문구가 공통 문구를 대신한다', async () => {
    const d = await getDb();
    await d.run("INSERT INTO guides (team_id, concept, question, answer, program_id, updated_at) VALUES (?, 'intent:cost', '비용 문의', '공통 답', NULL, 'x')", T);
    await d.run("INSERT INTO guides (team_id, concept, question, answer, program_id, updated_at) VALUES (?, 'intent:cost', '비용 문의', '조기 답', ?, 'x')", T, P[1].id);
    expect((await listGuides(T, null)).find(g => g.concept === 'intent:cost')?.answer).toBe('공통 답');
    expect((await listGuides(T, P[1].id)).find(g => g.concept === 'intent:cost')?.answer).toBe('조기 답');
    expect((await listGuides(T, P[0].id)).find(g => g.concept === 'intent:cost')?.answer).toBe('공통 답');
  });
});
