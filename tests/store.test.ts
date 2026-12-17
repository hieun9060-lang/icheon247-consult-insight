import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { resetDbForTests, db as getDb, Db } from '../lib/server/db';
import { createTeam, createUser, login, userFromToken, can } from '../lib/server/auth';
import { importRows, loadCtx, deleteUpload, clearDnc, purgeExpired, statusHistory } from '../lib/server/store';
import { parseInput } from '../lib/engine/parse';
import { autoMap } from '../lib/engine/mapping';
import { cumulative, weekly, insights, followUps } from '../lib/engine/analyze';

const REF = '2026-12-06';
let A: number, B: number, ua: number, ub: number;
let D: Db;
const cnt = async (sql: string, ...p: (string|number)[]) => Number((await D.get<{n:number}>(sql, ...p))!.n);
const load = async (f: string) => {
  const buf = fs.readFileSync('samples/' + f);
  return parseInput({ filename: f, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer });
};

beforeAll(async () => {
  if (!process.env.DATABASE_URL) process.env.DATABASE_FILE = ':memory:';
  D = await resetDbForTests();
  A = await createTeam('이천247 상담팀'); B = await createTeam('다른 팀');
  ua = await createUser(A, 'a@test.local', '관리자A', 'admin', 'Passw0rd!!');
  ub = await createUser(B, 'b@test.local', '관리자B', 'admin', 'Passw0rd!!');
});

describe('업로드·upsert·검증', () => {
  it('1차(헤더 없는 TSV) 업로드', async () => {
    const t = await load('sample_1_headerless.tsv');
    const m = autoMap(t.rows, t.header);
    expect(m.method).toBe('preset');
    const r = await importRows(A, ua, t.rows, m.mapping, REF, t.source);
    expect(r.rowsRead).toBe(120);
    expect(r.customersNew).toBe(120);
    expect(r.verification.ok).toBe(true);
    expect(r.piiColumnsDropped).toEqual(expect.arrayContaining(['학생 이름', '학부모 연락처', '생년월일']));
  });
  it('2차(XLSX 갱신) — 기존 40명 갱신, 신규 40명, 중복 활동은 다시 안 들어감', async () => {
    const t = await load('sample_2_update.xlsx');
    const m = autoMap(t.rows, t.header);
    const r = await importRows(A, ua, t.rows, m.mapping, REF, t.source);
    expect(r.customersNew).toBe(40);
    expect(r.customersUpdated).toBe(40);
    expect(r.activitiesDuplicate).toBeGreaterThan(0);
    expect(r.dncNew).toBe(1);
    expect(r.verification.ok).toBe(true);
    expect(await cnt('SELECT COUNT(*) AS n FROM customers WHERE team_id=?', A)).toBe(160);
  });
  it('3차(헤더 있는 CSV) — 연락금지 고객 상태 자동 해제 차단, 완전 중복 행은 변화 없음', async () => {
    const t = await load('sample_3_with_header.csv');
    expect(t.header).not.toBeNull();
    const m = autoMap(t.rows, t.header);
    const before = await cnt('SELECT COUNT(*) AS n FROM activities WHERE team_id=?', A);
    const r = await importRows(A, ua, t.rows, m.mapping, REF, t.source);
    expect(r.customersNew).toBe(0);
    expect(r.dncBlocked).toBe(1);
    const after = await cnt('SELECT COUNT(*) AS n FROM activities WHERE team_id=?', A);
    expect(after - before).toBe(r.activitiesInserted);
    const dnc = await D.all<{id:number;current_status:string}>('SELECT id, dnc, current_status FROM customers WHERE team_id=? AND dnc=1', A);
    expect(dnc).toHaveLength(1);
    expect(dnc[0].current_status).toBe('dnc');
    expect((await statusHistory(A, Number(dnc[0].id))).some(h => Number(h.blocked))).toBe(true);
  });
  it('원본 개인정보가 DB 어디에도 없다', async () => {
    const t = await load('sample_1_headerless.tsv');
    const dump = JSON.stringify([
      await D.all('SELECT * FROM customers'), await D.all('SELECT * FROM activities'),
      await D.all('SELECT * FROM uploads'), await D.all('SELECT * FROM identifiers'),
    ]);
    for (const r of t.rows.slice(0, 120)) {
      expect(dump).not.toContain(r[7]); // 학생 연락처
      expect(dump).not.toContain(r[9]); // 학부모 연락처
      expect(dump).not.toContain(r[6]); // 생년월일
      expect(dump.includes(`"${r[0]}"`)).toBe(false); // 학생 이름(값으로)
    }
  });
});

describe('분석', () => {
  it('누적·주차·인사이트·다음 상담 대상', async () => {
    const ctx = await loadCtx(A);
    const c = cumulative(ctx);
    expect(c.customers).toBe(160);
    expect(c.funnel[0].n).toBe(160);
    expect(c.funnel.every((f, i, a) => i === 0 || f.n <= a[0].n)).toBe(true);
    const w = weekly(ctx, '2026-12-06');
    expect(w.label).toBe('11/30(월)~12/6(일)');
    const ins = insights(ctx);
    expect(ins.questionConcepts.length).toBeGreaterThan(5);
    expect(ins.questionConcepts[0].evidence.length).toBeGreaterThan(0);
    expect(ins.aeo[0].faq).toContain('이투스247 이천기숙학원');
    const f = followUps(ctx, REF);
    expect(f.every(x => !x.dnc)).toBe(true);
  });
  it('수동 계산과 일치 (등록 고객 수)', async () => {
    const manual = await cnt("SELECT COUNT(DISTINCT customer_id) AS n FROM activities WHERE team_id=? AND type='registered'", A);
    expect(cumulative(await loadCtx(A)).funnel.find(f => f.key === 'registered')!.n).toBe(manual);
  });
});

describe('팀 격리·권한', () => {
  it('다른 팀은 데이터가 보이지 않는다', async () => {
    expect((await loadCtx(B)).customers).toHaveLength(0);
    await expect(deleteUpload(B, 1, ub)).rejects.toThrow();
  });
  it('같은 연락처라도 팀이 다르면 다른 고객(해시 분리)', async () => {
    const t = await load('sample_3_with_header.csv');
    const r = await importRows(B, ub, t.rows, autoMap(t.rows, t.header).mapping, REF, 'csv');
    expect(r.customersNew).toBe(6);
    expect((await loadCtx(A)).customers).toHaveLength(160);
  });
  it('역할 권한', () => {
    expect(can('viewer', 'view_customers')).toBe(false);
    expect(can('director', 'upload')).toBe(false);
    expect(can('counselor', 'clear_dnc')).toBe(false);
    expect(can('admin', 'clear_dnc')).toBe(true);
  });
  it('로그인·세션·잠금', async () => {
    const ok = await login('a@test.local', 'Passw0rd!!');
    expect('token' in ok).toBe(true);
    expect((await userFromToken((ok as {token:string}).token))?.teamId).toBe(A);
    for (let i = 0; i < 5; i++) await login('a@test.local', 'wrong');
    expect('error' in await login('a@test.local', 'Passw0rd!!')).toBe(true);
  });
});

describe('삭제 정책·연락금지 해제', () => {
  it('연락금지 해제는 사유 필요', async () => {
    const c = (await D.get<{id:number}>('SELECT id FROM customers WHERE team_id=? AND dnc=1', A))!;
    await expect(clearDnc(A, c.id, ua, '')).rejects.toThrow();
    await clearDnc(A, c.id, ua, '학부모 재문의로 본인 요청 확인');
    expect(String((await statusHistory(A, c.id)).at(-1)?.reason)).toContain('재문의');
  });
  it('업로드 삭제 시 그 업로드에서만 생긴 고객은 삭제', async () => {
    const up = (await D.get<{id:number}>('SELECT id FROM uploads WHERE team_id=? ORDER BY id LIMIT 1 OFFSET 1', A))!;
    const r = await deleteUpload(A, Number(up.id), ua);
    expect(r.customersDeleted).toBe(40);
    expect((await loadCtx(A)).customers).toHaveLength(120);
  });
  it('보존기간 경과 삭제', async () => {
    await D.run('UPDATE teams SET retention_days = 30 WHERE id = ?', A);
    // 올해·전년 모집 연도 자료는 2개년 비교용으로 보존
    expect((await purgeExpired(A, '2027-06-01')).customersDeleted).toBe(0);
    const r = await purgeExpired(A, '2029-12-01');
    expect(r.customersDeleted).toBe(120);
  });
});

describe('외부 AI 기본 차단', () => {
  it('환경변수·팀 허용 없으면 전송 거부', async () => {
    const { externalAiStatus, summarizeQuestions } = await import('../lib/server/ai');
    expect((await externalAiStatus(A)).enabled).toBe(false);
    await expect(summarizeQuestions(A, ['테스트'])).rejects.toThrow('허용되지 않았습니다');
  });
});

describe('재컨택 이력 누적(시트에서 재컨택일을 덮어써도)', () => {
  it('업로드마다 재컨택일·구분을 쌓아 차수와 결과를 분석', async () => {
    const T = await createTeam('재컨택 테스트');
    const U = await createUser(T, 'rc@test.local', '관리자', 'admin', 'Passw0rd!!');
    const t1 = await load('sample_4_template_filled.xlsx');
    const r1 = await importRows(T, U, t1.rows, autoMap(t1.rows, t1.header).mapping, '2026-11-30', 'xlsx');
    const t2 = await load('sample_5_template_week2.xlsx');
    const r2 = await importRows(T, U, t2.rows, autoMap(t2.rows, t2.header).mapping, '2026-12-07', 'xlsx');
    expect(r1.verification.ok && r2.verification.ok).toBe(true);
    expect(r2.customersNew).toBe(0);
    expect(r2.dncNew).toBe(1);
    const ctx = await loadCtx(T);
    const { recontactEvents } = await import('../lib/engine/recontact');
    const ev = recontactEvents(ctx);
    const byPseudoRounds = [...ev.values()].map(e => e.map(x => `${x.round}:${x.date}:${x.outcome}`));
    // T-001: 11/24 부재(1차) → 11/29 타학원(2차)  (시트에선 11/24가 덮어써졌지만 앱엔 남음)
    expect(byPseudoRounds).toContainEqual(['1:2026-11-24:부재', '2:2026-11-29:타학원']);
    // T-002: 11/24 성적 발표 후 → 12/1 부재(발신 칸) → 12/5 방문 예약(구분 칸이 우선)
    expect(byPseudoRounds).toContainEqual(['1:2026-11-24:성적 발표 후', '2:2026-12-01:부재', '3:2026-12-05:방문·방문예약']);
    // T-003: 같은 날짜가 두 번 올라와도 1건
    expect(byPseudoRounds).toContainEqual(['1:2026-11-24:등록']);
    const rc = cumulative(ctx).recontact;
    expect(rc.events).toBe(6);
    expect(rc.customers).toBe(3);
    expect(rc.competitors).toEqual([{ key: '메가스터디', n: 1 }]);
    expect(rc.rounds[0].customers).toBe(3);
    expect(rc.rounds[0].registeredAfter).toBe(1);
    expect(rc.latestOutcomes.find(o => o.key === '타학원')!.n).toBe(1);
    // 재컨택 금지(재컨택 구분 '재컨택 거부')는 재컨택 건수가 아니라 금지로 처리되고 대상에서 제외
    const f = followUps(ctx, '2026-12-07');
    expect(f.some(c => c.dnc)).toBe(false);
    const { recontactStatus } = await import('../lib/engine/recontact');
    expect([...recontactStatus(ctx).values()].find(v => v.rounds === 3)!.last!.outcome).toBe('방문·방문예약');
    const w = weekly(ctx, '2026-12-03');
    expect(w.recontact.events).toBe(2); // 12/1, 12/5
  });
});

describe('원장 보고서', () => {
  it('주요 실적·소비자 변화·대표 질문·재컨택·개선 필요사항·대응방향이 들어간다', async () => {
    const { directorReport, mdToHtml } = await import('../lib/engine/report');
    const T = await createTeam('보고서 테스트');
    const U = await createUser(T, 'rp@test.local', '관리자', 'admin', 'Passw0rd!!');
    for (const f of ['sample_1_headerless.tsv', 'sample_2_update.xlsx']) {
      const t = await load(f); await importRows(T, U, t.rows, autoMap(t.rows, t.header).mapping, '2026-12-06', 'x');
    }
    const ctx = await loadCtx(T);
    const r = directorReport(ctx, '2026-12-03', [], true, { highlights: '설명회 효과 확인', plans: '성적 발표 직후 재컨택 집중' }, [{ title: '응대 가이드 정비', owner: '상담일', due: '2026-12-10', status: 'todo' }], '2026-12-07');
    const md = r.markdown;
    for (const h of ['### 질문 유형 및 발생 현황', '### 권장 응대', '### 상담팀 확인 사항', '| 구분 | 실제 문의 표현 예시 | 권장 응대 |', '## 1. 주요 실적', '## 2. 주요 소비자 변화', '## 3. 이번 주 고객 질문과 권장 응대', '## 4. 재컨택 결과', '## 5. 개선 필요사항', '## 6. 향후 대응방향', '직전 4주 평균', '방문 전환', '설명회 효과 확인', '성적 발표 직후 재컨택 집중', '응대 가이드 정비'])
      expect(md).toContain(h);
    expect(r.questions.topics.length).toBeGreaterThan(2);
    expect(r.questions.topics[0].samples.length).toBeGreaterThan(0);
    expect(md).toMatch(/\| Q1 \| "[^"]+"/); // 실제 표현 원문
    expect(md).not.toContain('## 7.');
    expect(r.issues.length).toBeGreaterThan(0);
    expect(md).not.toMatch(/010-0000-\d{4}/);
    const mo = directorReport(ctx, '2026-12-03', [], true, {}, [], '2026-12-07', 'month').markdown;
    for (const h of ['월간 보고', '2026년 12월', '이번 달', '지난달', '직전 3개월 평균', '최근 3개월']) expect(mo).toContain(h);
    expect(mo).not.toContain('이번 주');
    const dy = directorReport(ctx, '2026-12-03', [], true, {}, [], '2026-12-07', 'day').markdown;
    for (const h of ['일일 보고', '12/3(목)', '전날', '직전 7일 평균']) expect(dy).toContain(h);
    const html = mdToHtml(md, 't');
    expect(html).toContain('<ol>');
    expect(html).not.toContain('<script');
  });
});

describe('업로드 삭제 시 기록 없는 고객 정리', () => {
  it('상담 기록이 없는 고객도 함께 지워지고 재컨택 금지 고객은 남는다', async () => {
    const T = await createTeam('삭제 테스트');
    const U = await createUser(T, 'del@test.local', '관리자', 'admin', 'Passw0rd!!');
    const t = await load('sample_5_template_week2.xlsx');
    const r = await importRows(T, U, t.rows, autoMap(t.rows, t.header).mapping, '2026-12-07', 'xlsx');
    const D2 = await import('../lib/server/db').then(m => m.db());
    // 기록 없는 고객 1명 추가(연락처만)
    const t2 = await (await import('../lib/engine/parse')).parseInput({ text: '상담번호\t이름\t학생번호\nT-009\t가가가\t010-0000-9999' });
    await importRows(T, U, t2.rows, autoMap(t2.rows, t2.header).mapping, '2026-12-07', 'tsv');
    const before = Number((await D2.get<{ n: number }>('SELECT COUNT(*) AS n FROM customers WHERE team_id = ?', T))!.n);
    expect(before).toBe(5);
    for (const u of await D2.all<{ id: number }>('SELECT id FROM uploads WHERE team_id = ?', T)) await deleteUpload(T, Number(u.id), U);
    const left = await D2.all<{ dnc: number }>('SELECT dnc FROM customers WHERE team_id = ?', T);
    expect(left).toHaveLength(1);           // 재컨택 금지 1명만 보호 목록으로 남음
    expect(Number(left[0].dnc)).toBe(1);
    expect(r.verification.ok).toBe(true);
  });
});
