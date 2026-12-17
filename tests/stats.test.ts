import { describe, it, expect } from 'vitest';
import { parseStatSheet, seriesOf, aggregate, ratio, sheetProgram, type StatSheet } from '../lib/engine/stats';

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
});
