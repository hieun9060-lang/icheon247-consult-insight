import { describe, it, expect } from 'vitest';
import { parseStatSheet, parseIcheonSheet, splitByStarts, seriesOf, aggregate, ratio, sheetProgram, type StatSheet } from '../lib/engine/stats';

// 학원 인원현황 시트와 같은 모양의 가짜 시트(숫자는 임의)
function fakeSheet() {
  const W = 56; const row = (vals: Record<number, string | number>) => Array.from({ length: W }, (_, i) => vals[i] ?? null);
  const top: Record<number, string> = {}; const mid: Record<number, string> = {}; const leaf: Record<number, string> = {};
  const span = (from: number, to: number, t: Record<number, string>, v: string) => { for (let c = from; c <= to; c++) t[c] = v; };
  top[0] = mid[0] = leaf[0] = '일자';
  span(1, 9, top, '재원생'); span(1, 4, mid, '등록'); ['공통', '남자', '여자', '합계'].forEach((x, i) => (leaf[1 + i] = x)); span(5, 8, mid, '퇴원'); ['공통', '남자', '여자', '합계'].forEach((x, i) => (leaf[5 + i] = x));
  span(10, 30, top, '미재원생'); span(10, 13, mid, '등원예정자'); ['공통', '남자', '여자', '합계'].forEach((x, i) => (leaf[10 + i] = x));
  span(26, 29, mid, '취소'); ['공통', '남자', '여자', '합계'].forEach((x, i) => (leaf[26 + i] = x));
  top[31] = mid[31] = leaf[31] = '등록생';
  span(33, 35, top, '상담현황'); mid[33] = '상담'; span(34, 35, mid, '접수'); leaf[33] = '전화상담'; leaf[34] = '방문상담'; leaf[35] = '인터넷접수';
  span(37, 55, top, '전년대비'); span(37, 41, mid, '등록(재원+등원예정)'); leaf[41] = '합계'; span(47, 51, mid, '퇴원'); leaf[51] = '합계';
  mid[52] = leaf[52] = '등록생'; span(53, 55, mid, '상담현황'); leaf[53] = '전화상담'; leaf[54] = '방문상담'; leaf[55] = '인터넷접수';
  const g = [row({ 0: '2028 PRE조기선발반 이천점 인원현황 [2026년 12월 13일 마감기준]' }), row({ 34: 'TODAY', 35: '2026-12-03' }), row(top), row(mid), row(leaf), row({ 0: '전일' })];
  const days = ['2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-12-04'];
  days.forEach((d, i) => g.push(row({ 0: d, 4: i === 2 ? 1 : 0, 13: 1, 29: i === 3 ? 1 : 0, 31: 10 + i, 33: 2, 34: 1, 35: 1, 41: 2, 51: 0, 52: 20 + i, 53: 3, 54: 2, 55: 1 })));
  return g;
}

describe('인원현황 엑셀', () => {
  it('시트 이름 → 모집 연도·반', () => {
    expect(sheetProgram('2028 PRE조기선발반')).toEqual({ season: 2028, program: '프리조기선발반' });
    expect(sheetProgram('2028 재수조기선발반')).toEqual({ season: 2028, program: '조기선발반' });
    expect(sheetProgram('2027 재수정규반')).toEqual({ season: 2027, program: '재수정규반' });
    expect(sheetProgram('이천')).toBeNull();
  });
  it('날짜별 상담·등록·취소와 전년대비를 읽고, 모집 시작 전·기준일 뒤는 뺀다', () => {
    const p = parseStatSheet('2028 PRE조기선발반', fakeSheet()) as StatSheet;
    expect(p.cutoff).toBe('2026-12-03');
    const cur = p.rows.filter(r => r.source === 'direct');
    expect(cur.map(r => r.date)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
    expect(cur[1]).toMatchObject({ phone: 2, visit: 1, online: 1, registered: 2, cancelled: 0, cum: 12 });
    expect(p.rows.filter(r => r.source === 'prev')[0]).toMatchObject({ season: 2027, date: '2025-11-01', phone: 3, visit: 2, online: 1, registered: 2, cum: 21 });
    const a = aggregate(seriesOf(p.rows, 2028, '프리조기선발반'), '2026-11-01', '2026-11-03');
    expect(a).toMatchObject({ inflow: 9, visit: 3, registered: 4, cancelled: 1 });
    expect(aggregate(seriesOf(p.rows, 2028, '프리조기선발반'), '2026-11-01', '2026-11-03', true).registered).toBe(13);
    expect(ratio(a.registered, a)).toBe(33.3);
  });
  it("'이천' 시트: 해마다 블록, 윈터스쿨은 빼고 N수반만, 날짜는 블록 연도 + 행 순서", () => {
    const head = ['일자', '전화상담(상담)', '전화상담(상담)', '방문상담(접수)', '방문상담(접수)', '온라인접수', '온라인접수', '등록', '등록', '퇴원', '퇴원'];
    const sub = ['일자', '윈터스쿨', 'N수반', '윈터스쿨', 'N수반', '윈터스쿨', 'N수반', '윈터스쿨', 'N수반', '윈터스쿨', 'N수반'];
    const W = head.length * 2 + 1;
    const g: (string | number | null)[][] = [Array(W).fill(null), Array(W).fill(null), Array(W).fill(null)];
    g[0][0] = '2025 누적통계현황'; g[0][12] = '2026 누적통계현황';
    head.forEach((h, i) => { g[1][i] = h; g[1][12 + i] = h; }); sub.forEach((h, i) => { g[2][i] = h; g[2][12 + i] = h; });
    for (let d = 0; d < 366; d++) { const r: (string | number | null)[] = Array(W).fill(null); r[0] = '2020-01-01'; r[12] = '2020-01-01'; [1, 3, 5, 7].forEach(k => { r[k] = 9; r[12 + k] = 9; }); r[2] = 1; r[4] = 2; r[6] = 3; r[8] = 1; r[10] = 0; r[14] = 2; r[16] = 1; r[18] = 1; r[20] = 1; r[22] = 5; g.push(r); }
    const p = parseIcheonSheet('이천', g, '2026-01-10') as StatSheet;
    const rs = p.rows;
    expect(rs[0]).toMatchObject({ date: '2025-01-01', season: 2026, program: '전체', phone: 1, visit: 2, online: 3, registered: 1 });
    expect(rs.find(r => r.date === '2025-11-01')!.season).toBe(2027);
    expect(rs[rs.length - 1].date).toBe('2026-01-10');
    const a = aggregate(seriesOf(rs, 2027, '전체'), '2025-11-01', '2025-11-30');
    expect(a).toMatchObject({ inflow: 120, visit: 60, registered: 30 });
  });
  it('이천 합계를 개강일로 나눈다: 다음에 개강하는 반의 숫자', () => {
    const mk = (date: string) => ({ season: 2027, program: '전체', date, phone: 1, visit: 0, online: 0, registered: 0, cancelled: 0, cum: null, source: 'direct' as const });
    const rs = ['2025-11-01', '2025-12-05', '2025-12-06', '2026-01-02', '2026-01-03', '2026-03-01'].map(mk);
    const out = splitByStarts(rs, 2027, ['프리조기선발반', '조기선발반', '재수정규반'], new Map([['프리조기선발반', '2025-12-06'], ['조기선발반', '2026-01-03']]));
    expect(out.map(r => r.program)).toEqual(['프리조기선발반', '프리조기선발반', '조기선발반', '조기선발반', '재수정규반', '재수정규반']);
    expect(splitByStarts(rs, 2027, ['프리조기선발반'], new Map())).toEqual([]);
  });
});

describe('등록번호로 반 정하기', () => {
  it('반 번호와 같거나 그 번호로 시작하면 그 반', async () => {
    const { programByCode } = await import('../lib/engine/stats');
    const codes: [string, string][] = [['1111', 'PRE'], ['2222', 'EARLY'], ['3333', 'REG']];
    expect(programByCode('1111', codes)).toBe('PRE');
    expect(programByCode(' 3333 ', codes)).toBe('REG');
    expect(programByCode('2222-07', codes)).toBe('EARLY');
    expect(programByCode('', codes)).toBeNull();
    expect(programByCode('9999', codes)).toBeNull();
  });
  it('상담일지의 등록번호 열을 읽는다(저장하지 않음)', async () => {
    const { normalizeRow } = await import('../lib/engine/normalize');
    const { autoMap } = await import('../lib/engine/mapping');
    const header = ['상담번호', '등록번호', '상담일', '이름', '학생번호'];
    const m = autoMap([['A1', '3333', '2026-12-19', '가', '010-0000-0001']], header).mapping;
    expect(m[1]).toBe('register_no');
    const r = normalizeRow(['A1', '3333', '2026-12-19', '가', '010-0000-0001'], m, 0, { secret: 'x'.repeat(32), ref: '2026-12-30' })!;
    expect(r.registerNo).toBe('3333');
  });
});

describe('마감보고 파일(여러 시트) 읽기', () => {
  async function fakeClosingReport(bookType: 'xlsb' | 'xlsx') {
    const X = await import('xlsx');
    const head = ['상담번호', '등록번호', '상담일', '상담\n구분', '등록\n구분', '방문일', '반', '이름', '잔액\n문자', '표준\n완납', '사용X', '성별', '학교', '생년월일', '학생번호',
      '대표보호자\n이름', '대표보호자\n번호', '보호자\n이름', '보호자\n번호', '현금영수증', '상담자', '전화 상담 내용', '방문\n상담자', '방문 상담 내용', '재컨택일', '재컨택 구분',
      '재컨택 발신 (반영 o)', '재컨택 수신(재상담, 반영 x)', '최신 등록일', '주소', '최초 취소 시점'];
    const sheet = (rows: (string | number | Date)[][]) => {
      // 위쪽 요약 13행 + 제목 + 데이터 + 번호만 있는 빈 행
      const top = Array.from({ length: 13 }, (_, i) => (i === 1 ? ['등록번호', '', '남', '여', '계'] : ['', '', '', '', '']));
      const blanks = Array.from({ length: 30 }, (_, i) => [rows.length + i + 1]);
      return X.utils.aoa_to_sheet([...top, head, ...rows, ...blanks], { cellDates: true });
    };
    const row = (no: number, code: string, d: string, name: string, tel: string, reg = '') =>
      [no, code, new Date(d + 'T00:00:00Z'), '전화', reg ? '전화' : '', '', '', name, '', '', '', '남', '가상고', '2009-01-01', tel, '', '', '', '', '', '상담원', '비용 문의 / 일정 안내', '', '', '', '', '', '', reg ? new Date(reg + 'T00:00:00Z') : '', '가상시 가상로 1', ''];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['총 인원'], ['예비고1', 3]]), '고등반');
    X.utils.book_append_sheet(wb, sheet([row(1, '1111', '2026-11-20', '가나', '010-9000-0001', '2026-11-25'), row(2, '', '2026-11-21', '다라', '010-9000-0002')]), '프리조기');
    X.utils.book_append_sheet(wb, sheet([row(1, '2222', '2026-12-10', '마바', '010-9000-0003', '2026-12-15')]), '재수조기');
    X.utils.book_append_sheet(wb, sheet([row(1, '', '2026-12-16', '사아', '010-9000-0004')]), '재수정규');
    X.utils.book_append_sheet(wb, sheet([row(1, '', '2026-05-19', '자차', '010-9000-0005')]), '윈터스쿨');
    const out = X.write(wb, { bookType, type: 'array' }) as ArrayBuffer;
    return out;
  }
  for (const bt of ['xlsb', 'xlsx'] as const) it(`${bt}: 상담 시트만 찾아 시트 이름으로 반을 정하고, 번호만 있는 빈 행은 버린다`, async () => {
    const { readSheets, findMasterSheets, programForSheet } = await import('../lib/engine/parse');
    const { autoMap } = await import('../lib/engine/mapping');
    const ms = findMasterSheets(await readSheets(`f.${bt}`, await fakeClosingReport(bt)));
    const progs = [{ name: '프리조기선발반' }, { name: '조기선발반' }, { name: '재수정규반' }];
    expect(ms.map(m => [m.sheet, programForSheet(m.sheet, progs)?.name ?? null, m.rows.length])).toEqual([
      ['프리조기', '프리조기선발반', 2], ['재수조기', '조기선발반', 1], ['재수정규', '재수정규반', 1], ['윈터스쿨', null, 1]]);
    const m = ms[0], map = autoMap(m.rows, m.header).mapping;
    expect(map[m.header.indexOf('상담번호')]).toBe('ignore'); // 시트마다 1부터 다시 매기는 행 번호라 고객 묶기에 쓰지 않음
    expect(map[m.header.indexOf('주소')]).toBe('ignore');
    expect(map[m.header.indexOf('등록번호')]).toBe('register_no');
    expect(m.rows[0][m.header.indexOf('상담일')]).toBe('2026-11-20');
    expect(m.rows[0][m.header.indexOf('최신 등록일')]).toBe('2026-11-25');
  });
  it('상담번호가 같아도 다른 시트의 다른 학생은 다른 고객', async () => {
    const { normalizeRow } = await import('../lib/engine/normalize');
    const { autoMap } = await import('../lib/engine/mapping');
    const header = ['상담번호', '상담일', '이름', '학생번호'];
    const m = autoMap([], header).mapping;
    const a = normalizeRow(['1', '2026-11-20', '가나', '010-9000-0001'], m, 0, { secret: 'x'.repeat(32), ref: '2026-12-30' })!;
    const b = normalizeRow(['1', '2026-12-10', '마바', '010-9000-0003'], m, 0, { secret: 'x'.repeat(32), ref: '2026-12-30' })!;
    expect(a.identKeys.some(k => b.identKeys.includes(k))).toBe(false);
    // 엑셀이 숫자로 바꿔 앞의 0이 빠진 번호도 같은 사람
    const c = normalizeRow(['', '2026-12-10', '마바', '1090000003'], m, 0, { secret: 'x'.repeat(32), ref: '2026-12-30' })!;
    expect(c.identKeys.some(k => b.identKeys.includes(k))).toBe(true);
  });
});

describe('누적통계현황(일별) 읽기', () => {
  it('HTML 표에서 학년도별 일별 숫자를 읽어 기준일까지 더한다', async () => {
    const { htmlTableGrid } = await import('../lib/engine/parse');
    const { parseCumulativeGrid, recruitFromDays, lastRecruitDay } = await import('../lib/engine/stats');
    const head = '<tr><td>27학년도 누적통계현황</td><td></td><td>28학년도 누적통계현황</td></tr>'
      + '<tr>' + ['전화', '방문', '온라인', '등록', '취소', '입소', '퇴소', '제적', '', '전화', '방문', '온라인', '등록', '취소', '입소', '퇴소', '제적'].map(x => `<td>${x}</td>`).join('') + '</tr>';
    const row = (a: string, va: number[], b: string, vb: number[]) => '<tr>' + [a, ...va, b, ...vb].map(x => `<td>${x === 0 ? '' : x}</td>`).join('') + '</tr>';
    const html = `<table>${head}${row('2025-11-01', [1, 0, 2, 1, 0, 0, 0, 0, 1], '2026-11-01', [2, 1, 1, 1, 0, 0, 0, 0, 1])}${row('2025-11-02', [3, 2, 1, 0, 1, 1, 0, 0, 0], '2026-11-02', [1, 0, 0, 1, 0, 1, 0, 1, 0])}${row('2025-11-03', [5, 0, 0, 2, 0, 0, 1, 0, 0], '2026-11-03', [0, 0, 0, 0, 0, 0, 0, 0, 0])}</table>`;
    const days = parseCumulativeGrid(htmlTableGrid(html))!;
    expect(days).toHaveLength(6);
    expect(lastRecruitDay(days, 2028, '2026-12-31')).toBe('2026-11-02');
    const a = recruitFromDays(days, 2027, '2025-11-02');
    expect([a.inquiry, a.visit, a.registered, a.cancelled, a.admitted, a.left, a.expelled, a.enrolled]).toEqual([7, 2, 1, 1, 1, 0, 0, 0]);
    const b = recruitFromDays(days, 2028, '2026-11-03');
    expect([b.inquiry, b.registered, b.expelled, b.enrolled]).toEqual([4, 2, 1, 1]);
  });
});
