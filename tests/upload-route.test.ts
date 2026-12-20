import { describe, it, expect, beforeAll, vi } from 'vitest';
import { resetDbForTests } from '../lib/server/db';
import { createTeam, createUser } from '../lib/server/auth';
import { loadCtx } from '../lib/server/store';
import { listPrograms } from '../lib/server/programs';

let T = 0, U = 0;
vi.mock('../lib/server/auth', async orig => {
  const m = await orig<typeof import('../lib/server/auth')>();
  return { ...m, requireUser: async () => ({ id: U, teamId: T, role: 'admin', name: '관리자', email: 'r@test.local' }) };
});

// 가상 마감보고 파일(요약 시트 + 반별 상담 시트 + 윈터스쿨)
async function fakeFile() {
  const X = await import('xlsx');
  const head = ['상담번호', '등록번호', '상담일', '상담\n구분', '등록\n구분', '방문일', '반', '이름', '성별', '학교', '생년월일', '학생번호', '대표보호자\n번호', '상담자', '전화 상담 내용', '최신 등록일', '주소'];
  const sheet = (rows: unknown[][]) => X.utils.aoa_to_sheet([...Array.from({ length: 13 }, () => ['요약']), head, ...rows, ...Array.from({ length: 20 }, (_, i) => [rows.length + i + 1])], { cellDates: true });
  const D = (s: string) => new Date(s + 'T00:00:00Z');
  const r = (no: number, code: string, d: string, nm: string, tel: string, reg?: string) => [no, code, D(d), '전화', reg ? '전화' : '', '', '', nm, '남', '가상고', '2009-01-01', tel, '', '상담원', '비용 문의 / 일정 안내', reg ? D(reg) : '', '가상시 1'];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['총 인원']]), '고등반');
  X.utils.book_append_sheet(wb, sheet([r(1, '1111', '2026-11-20', '가나', '010-9100-0001', '2026-11-25'), r(2, '', '2026-11-21', '다라', '010-9100-0002')]), '프리조기');
  X.utils.book_append_sheet(wb, sheet([r(1, '2222', '2026-12-10', '마바', '010-9100-0003', '2026-12-15')]), '재수조기');
  X.utils.book_append_sheet(wb, sheet([r(1, '', '2026-12-16', '사아', '010-9100-0004')]), '재수정규');
  X.utils.book_append_sheet(wb, sheet([r(1, '', '2026-05-19', '자차', '010-9100-0005')]), '윈터스쿨');
  return new File([X.write(wb, { bookType: 'xlsb', type: 'array' }) as ArrayBuffer], '마감보고.xlsb');
}

describe('업로드: 마감보고 파일 그대로', () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) process.env.DATABASE_FILE = ':memory:';
    await resetDbForTests();
    T = await createTeam('마감보고'); U = await createUser(T, 'closing@test.local', '관리자', 'admin', 'Passw0rd!!');
  });
  const call = async (mode: string, sheet?: string) => {
    const { POST } = await import('../app/api/upload/route');
    const fd = new FormData();
    fd.set('mode', mode); fd.set('ref', '2026-12-17'); fd.set('program', '-3'); fd.set('season', '2028'); fd.set('file', await fakeFile()); if (sheet) fd.set('sheet', sheet);
    return (await POST(new Request('http://x/api/upload', { method: 'POST', body: fd }))).json();
  };
  it('미리보기: 상담 시트 3개만 읽고 나머지 시트는 건너뜀', async () => {
    const j = await call('preview');
    expect(j.ok).toBe(true);
    expect(j.sheets).toEqual([{ sheet: '프리조기', program: '프리조기선발반', rows: 2 }, { sheet: '재수조기', program: '조기선발반', rows: 1 }, { sheet: '재수정규', program: '재수정규반', rows: 1 }]);
    expect(j.skippedSheets).toEqual(['고등반', '윈터스쿨']);
  });
  it('저장: 시트마다 그 반으로, 상담번호가 같아도 다른 고객', async () => {
    const j = await call('commit');
    expect(j.ok).toBe(true);
    expect(j.report.customersNew).toBe(4);
    expect(j.report.verification.ok).toBe(true);
    const ctx = await loadCtx(T), P = await listPrograms(T);
    const name = (id: number | null) => P.find(p => p.id === id)?.name;
    expect(ctx.customers.map(c => name(c.programId ?? null)).sort()).toEqual(['재수정규반', '조기선발반', '프리조기선발반', '프리조기선발반']);
    expect(ctx.customers.filter(c => c.season === 2028)).toHaveLength(4);
    // 시트 하나씩 다시 올려도(화면은 시트마다 따로 저장) 늘지 않음
    for (const sh of ['프리조기', '재수조기', '재수정규']) { const x = await call('commit', sh); expect(x.ok).toBe(true); expect(x.report.customersNew).toBe(0); }
    // 다시 올려도 늘지 않음
    const k = await call('commit');
    expect(k.report.customersNew).toBe(0);
    expect((await loadCtx(T)).customers).toHaveLength(4);
  });
});

describe('업로드 모두 삭제', () => {
  it('업로드와 상담 기록은 지우고 재컨택 금지 고객은 남긴다', async () => {
    const { deleteAllUploads, importRows } = await import('../lib/server/store');
    const T2 = await createTeam('전체삭제'); const U2 = await createUser(T2, 'wipe@test.local', '관리자', 'admin', 'Passw0rd!!');
    const m = ['first_inquiry_date', 'student_name', 'student_phone', 'inquiry_summary', 'status'] as const;
    await importRows(T2, U2, [['2026-11-20', '가나', '010-9200-0001', '비용 문의', ''], ['2026-11-21', '다라', '010-9200-0002', '연락하지 말아 달라', '재컨택금지']], [...m], '2026-12-17', 'tsv', null, 2028);
    expect(await deleteAllUploads(T2, U2)).toBe(1);
    const ctx = await loadCtx(T2);
    expect(ctx.activities).toHaveLength(0);
    expect(ctx.customers.map(c => c.dnc)).toEqual([true]);
  });
});

describe('모집 누적 통계(마감보고 누적통계현황 기준)', () => {
  it('접수·방문·등록·취소·입소·퇴소·제적·재원생', async () => {
    const { importRows } = await import('../lib/server/store');
    const { seasonCtx, recruitStats } = await import('../lib/engine/seasons');
    const T3 = await createTeam('누적통계'); const U3 = await createUser(T3, 'stats@test.local', '관리자', 'admin', 'Passw0rd!!');
    const head = ['상담일', '상담구분', '등록구분', '방문일', '이름', '학생번호', '방문상담자', '방문 상담 내용', '전화 상담 내용', '최신 등록일', '입소일', '1차 퇴소일', '1차 구분', '최초 취소 시점'];
    const { autoMap } = await import('../lib/engine/mapping');
    const rows = [
      ['2026-11-03', '전화', '전화', '', '가', '010-9300-0001', '', '', '등록', '2026-11-20', '2026-12-05', '', '', ''],        // 같은 날 등록 1
      ['2026-11-04', '전화', '전화', '', '나', '010-9300-0002', '', '', '등록', '2026-11-20', '2026-12-05', '2026-12-10', '제적', ''], // 같은 날 등록 2, 제적
      ['2026-10-20', '전화', '방문', '2026-11-08', '다', '010-9300-0003', '상담원', '시설 투어', '비용 문의', '2026-11-08', '', '', '', '35'], // 10월 문의 → 접수 아님, 등록은 셈
      ['2026-11-21', '온라인', '', '2026-12-12', '라', '010-9300-0004', '', '', '설명회 예약', '', '', '', '', ''],             // 설명회만 → 방문 아님
      ['2026-12-12', '방문', '', '2026-12-12', '마', '010-9300-0005', '상담원', '직접 방문', '', '', '', '', '', ''],            // 직접 방문 → 접수 아님, 방문
      ['2026-12-01', '전화', '전화', '', '바', '010-9300-0006', '', '', '환불 규정 문의', '2026-12-03', '', '2026-12-14', '등원전환불', '4'], // 취소
    ];
    await importRows(T3, U3, rows, autoMap(rows, head).mapping, '2026-12-20', 'xlsb', null, 2028);
    const s = recruitStats(seasonCtx(await loadCtx(T3), 2028), 2028, '2026-12-20');
    expect({ 접수: s.inquiry, 방문: s.visit, 등록: s.registered, 취소: s.cancelled, 입소: s.admitted, 퇴소: s.left, 제적: s.expelled, 재원생: s.enrolled })
      .toEqual({ 접수: 4, 방문: 2, 등록: 4, 취소: 1, 입소: 2, 퇴소: 0, 제적: 1, 재원생: 2 });
    // 1년 전 같은 날 기준으로 자르기
    expect(recruitStats(seasonCtx(await loadCtx(T3), 2028), 2028, '2026-11-30').registered).toBe(3);
  });
});

describe('누적통계현황 올리기(/api/stats)', () => {
  it('HTML 파일을 읽어 저장한다', async () => {
    T = await createTeam('누적통계 올리기'); U = await createUser(T, 'cum@test.local', '관리자', 'admin', 'Passw0rd!!');
    const { POST } = await import('../app/api/stats/route');
    const { loadRecruitDays } = await import('../lib/server/stats');
    const html = '<table><tr><td>28학년도 누적통계현황</td></tr><tr>' + ['전화', '방문', '온라인', '등록', '취소', '입소', '퇴소', '제적'].map(x => `<td>${x}</td>`).join('') + '</tr>'
      + '<tr><td>2026-11-01</td><td>2</td><td>1</td><td>1</td><td>1</td><td></td><td></td><td></td><td></td><td>1</td></tr></table>';
    const fd = new FormData(); fd.set('file', new File([html], '누적3년.html', { type: 'text/html' }));
    const j = await (await POST(new Request('http://x/api/stats', { method: 'POST', body: fd }))).json();
    expect(j.ok).toBe(true);
    expect(j.recruit).toEqual([{ season: 2028, days: 1 }]);
    expect((await loadRecruitDays(T))[0]).toMatchObject({ phone: 2, visit: 1, online: 1, registered: 1 });
  });
});
