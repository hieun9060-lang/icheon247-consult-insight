import { describe, it, expect } from 'vitest';
import { parseDelimited } from '../lib/engine/parse';
import { autoMap, previewRows } from '../lib/engine/mapping';
import { normalizeRow, splitEntries } from '../lib/engine/normalize';
import { maskText } from '../lib/engine/pii';
import { weekStart, parseDate } from '../lib/engine/dates';
import { segment, sentimentOf } from '../lib/engine/text';
import { PRESET_ICHEON_21 } from '../lib/engine/fields';

// 실제 상담일지와 같은 21열 구조의 가짜(비식별) 행
const FAKE = [
  '가나다', '', '', '문과', '여', '검정고시', '09.02.03', '010-0000-1111', '가부모', '010-0000-2222', '', '', '·', '상담가',
  '개강일정 문의 / 베이직코스 비용, 수업 추가 비용안내 / 기숙사는 남여 분리가 완전히 되어있는지 / 모의고사는 매주 보는지 / 입소하면 결과는 좋은지 문의 후 종료',
  '담당자', ' ', '12/05', '등록',
  '"11/29 상담가) 부재\n12/5 상담나)학생이 문의전화함, 이투스기숙과 247기숙이 뭐가 다른지, 조기선발반 문의, 베이직코스와 픽에 따라 가격다른것 안내\n12/28 상담가) 부재"',
  '12/23 상담다) 2월 가장 빠른반 입소 희망 / 1월 10일 방문상담 예약',
].join('\t');
const REF = '2026-12-31';

describe('파싱·매핑', () => {
  const rows = parseDelimited(FAKE + '\n' + FAKE.replace('010-0000-1111', '010-0000-3333').replace('가나다', '라마바'));
  it('따옴표 안의 줄바꿈을 한 칸으로 읽는다', () => {
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveLength(21);
    expect(rows[0][19].split('\n')).toHaveLength(3);
  });
  it('헤더 없는 21열을 프리셋으로 자동 매핑', () => {
    const m = autoMap(rows, null);
    expect(m.method).toBe('preset');
    expect(m.mapping).toEqual(PRESET_ICHEON_21);
  });
  it('미리보기는 개인정보를 가린다', () => {
    const p = previewRows(rows, PRESET_ICHEON_21);
    const flat = JSON.stringify(p);
    expect(flat).not.toContain('가나다');
    expect(flat).not.toContain('0000-1111');
    expect(flat).not.toContain('09.02.03');
  });
});

describe('정규화', () => {
  const rows = parseDelimited(FAKE);
  const r = normalizeRow(rows[0], PRESET_ICHEON_21, 0, { secret: 't', ref: REF })!;
  it('연락처는 해시로만 남는다', () => {
    expect(r.identKeys).toHaveLength(2);
    expect(JSON.stringify(r)).not.toMatch(/0000-1111|가나다|가부모|09\.02\.03/);
  });
  it('최초 문의일(이력 최초일 추정)과 활동일을 분리', () => {
    expect(r.firstInquiryDate).toBe('2026-11-29');
    expect(r.firstInquiryEstimated).toBe(true);
    const types = r.activities.map(a => `${a.date}:${a.type}`);
    expect(types).toContain('2026-11-29:no_answer');
    expect(types).toContain('2026-12-23:visit_booked');
    expect(types).toContain('2026-12-05:registered');
  });
  it('상담 내용에서 소비자 질문과 상담원 안내를 분리', () => {
    const inq = r.activities.find(a => a.type === 'inquiry')!;
    const roles = inq.segments.map(s => `${s.role}:${s.text}`);
    expect(roles).toContain('question:개강일정 문의');
    expect(roles).toContain('guidance:수업 추가 비용안내');
    expect(roles).toContain('question:기숙사는 남여 분리가 완전히 되어있는지');
    const h = r.activities.find(a => a.date === '2026-12-05' && a.source === 'history')!;
    expect(h.segments.map(s => s.role)).toEqual(['event', 'question', 'question', 'guidance']);
  });
  it('질문 속 "좋은지"는 긍정으로 세지 않는다', () => {
    expect(sentimentOf(segment('입소하면 결과는 좋은지 문의')).label).toBe('unknown');
    expect(sentimentOf(segment('가격이 부담돼서 아버님과 상의 후 연락 준다고 함')).label).toBe('hold');
  });
});

describe('개인정보 마스킹', () => {
  it('연락처·주민번호·이메일·학교·호칭 앞 이름', () => {
    const t = maskText('홍길순 어머님 010-1234-5678 로 연락, 900101-2345678, a@b.com, 서울한빛고등학교 재학', []);
    expect(t.text).toBe('[이름] 어머님 [연락처] 로 연락, [주민번호], [이메일], [학교] 재학');
  });
});

describe('날짜', () => {
  it('월요일 시작 주', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // 일요일 → 그 주 월요일
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
  });
  it('연도 없는 날짜 추론 및 연말→연초 넘어감', () => {
    const e = splitEntries('12/28 가가) a\n1/3 나나) b', '2026-12-31');
    expect(e.map(x => x.date)).toEqual(['2026-12-28', '2027-01-03']);
    expect(parseDate('2026.11.02', REF)?.date).toBe('2026-11-02');
  });
});

describe('회귀', () => {
  it('"학부모님"은 이름으로 가리지 않는다', () => {
    expect(maskText('학부모님 더 이상 연락하지 말아 달라고 하심', []).text).toBe('학부모님 더 이상 연락하지 말아 달라고 하심');
  });
});

describe('실데이터 형태 회귀', () => {
  it('상담 내용 칸 중간의 "12/1 상담원)" 은 이력으로 분리되고 상담원 이름이 질문에 섞이지 않는다', () => {
    const row = Array(21).fill('');
    row[0] = '가나다'; row[7] = '010-0000-1234';
    row[14] = '개강일정 문의 / 12/1 상담라) 무시험 면접전형이 가능한지 문의';
    const r = normalizeRow(row, PRESET_ICHEON_21, 0, { secret: 't', ref: REF })!;
    const all = r.activities.flatMap(a => a.segments.map(s => s.text)).join('|');
    expect(all).not.toContain('상담라)');
    expect(r.activities.some(a => a.date === '2026-12-01' && a.staff === '상담라')).toBe(true);
    expect(r.activities.find(a => a.type === 'inquiry')!.segments.map(s => s.text)).toEqual(['개강일정 문의']);
  });
  it('이력 칸 첫 날짜 앞의 내용도 보존', () => {
    const e = splitEntries('신규 문의\n12/5 상담가) 부재', REF);
    expect(e[0]).toMatchObject({ date: null, text: '신규 문의' });
    expect(e[1].date).toBe('2026-12-05');
  });
  it('주제어 없는 접수 메모는 고객 질문으로 세지 않는다', () => {
    const row = Array(21).fill(''); row[0] = '가나다'; row[7] = '010-0000-1235';
    row[14] = '2학년 1학기 마치고 휴학중 / 기숙사 문의';
    const r = normalizeRow(row, PRESET_ICHEON_21, 0, { secret: 't', ref: REF })!;
    const seg = r.activities.find(a => a.type === 'inquiry')!.segments;
    expect(seg.find(s => s.text.includes('휴학'))!.role).toBe('note');
    expect(seg.find(s => s.text.includes('기숙사'))!.role).toBe('question');
  });
});

describe('제목 행 인식', () => {
  it('제목이 별칭과 조금 달라도, 위에 안내 행이 있어도, 중간에 반복돼도 처리', async () => {
    const { parseInput } = await import('../lib/engine/parse');
    const { autoMap } = await import('../lib/engine/mapping');
    const hdr = ['No', '학생 성명', '계열', '성별', '학력구분', '생년월일', '학생 휴대폰', '학부모 성함', '학부모 휴대폰', '유입 매체', '상담자', '상담 내용', '담당', '등록일', '진행 상태', '후속 상담', '특이사항'];
    const d1 = ['1', '가나다', '문과', '여', '졸업', '09.01.01', '010-0000-1111', '가부모', '010-0000-2222', '블로그', '상담가', '개강 문의', '상담나', '12/05', '등록', '12/5 상담가) 등록 완료', ''];
    const t = await parseInput({ text: ['2026 상담일지', hdr.join('\t'), d1.join('\t'), hdr.join('\t'), d1.join('\t').replace('1111', '3333')].join('\n') });
    expect(t.header).toEqual(hdr);
    expect(t.rows).toHaveLength(2);
    const m = autoMap(t.rows, t.header).mapping;
    expect(m).toEqual(['ignore', 'student_name', 'track', 'gender', 'school_type', 'birth', 'student_phone', 'parent_name', 'parent_phone', 'channel', 'first_counselor', 'inquiry_summary', 'assignee', 'status_date', 'status', 'history', 'latest_note']);
  });
});

describe('업로드용 양식(마스터 시트 순서)', () => {
  it('양식 제목을 정확히 인식하고 방문·재컨택·등록·취소를 읽는다', async () => {
    const fs = await import('node:fs');
    const { parseInput } = await import('../lib/engine/parse');
    const { autoMap } = await import('../lib/engine/mapping');
    const buf = fs.readFileSync('samples/sample_4_template_filled.xlsx');
    const t = await parseInput({ filename: 'x.xlsx', data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer });
    expect(t.rows).toHaveLength(4);
    const m = autoMap(t.rows, t.header);
    expect(m.method).toBe('master');
    expect(m.mapping).toEqual(['customer_id', 'first_inquiry_date', 'channel', 'status', 'visit_date', 'track', 'student_name', 'gender', 'student_phone',
      'parent_name', 'parent_phone', 'parent_name', 'parent_phone', 'first_counselor', 'inquiry_summary', 'visit_counselor', 'visit_summary',
      'recontact_1', 'recontact_2', 'recontact_3', 'recontact_round', 'recontact_out', 'recontact_in', 'register_date', 'course', 'latest_note', 'latest_note', 'cancel_date']);
    const recs = t.rows.map((r, i) => normalizeRow(r, m.mapping, i, { secret: 's', ref: '2026-12-07' })!);
    expect(recs[0].identKeys).toHaveLength(3); // 상담번호 + 학생번호 + 대표보호자 번호
    expect(recs[0].firstInquiryDate).toBe('2026-11-29');
    expect(recs[0].statusType).toBe('visit_booked');
    expect(recs[0].recontactKind).toBe('1차');
    expect(recs[0].recontactRounds).toEqual(['2026-12-01', null, null]);
    const t0 = recs[0].activities.map(a => `${a.date}:${a.type}:${a.source}`);
    expect(t0).toContain('2026-12-01:recontact:history');   // 발신 → 재컨택
    expect(t0).toContain('2026-12-03:note:history');        // 수신(재상담) → 재컨택 아님
    const q = recs[0].activities.find(a => a.type === 'inquiry')!.segments;
    expect(q.filter(s => s.role === 'question').map(s => s.text)).toEqual(['개강일정 문의', '기숙사 남녀 분리 여부 문의']);
    expect(q.filter(s => s.role === 'guidance').map(s => s.text)).toEqual(['코스픽 비용 안내']);
    // 등록: 최신 등록일이 상태 일자로, 방문일·방문 상담 내용 반영, 할인 내역은 메모로
    expect(recs[1].statusType).toBe('registered');
    expect(recs[1].statusDate).toBe('2026-12-06');
    expect(recs[1].course).toBe('밀착');
    expect(recs[1].activities.some(a => a.type === 'visited' && a.date === '2026-11-28')).toBe(true);
    expect(recs[1].activities.some(a => a.source === 'visit' && a.segments.some(s => s.role === 'guidance' && s.text === '4중관리 안내'))).toBe(true);
    expect(recs[1].activities.some(a => a.text.includes('30% 할인'))).toBe(true);
    expect(recs[2].statusType).toBe('dnc');
    expect(recs[2].recontactRounds).toEqual(['2026-11-15', '2026-11-22', '2026-12-05']);
    // 취소: 최초 취소 시점이 상태 일자
    expect(recs[3].statusType).toBe('refunded');
    expect(recs[3].statusDate).toBe('2026-12-04');
    expect(JSON.stringify(recs)).not.toMatch(/가나다|0000-1111|가부모/);
  });

  it('마스터 시트를 통째로 올려도 개인정보·건강·성적·주소 열은 버린다', async () => {
    const { parseInput } = await import('../lib/engine/parse');
    const { autoMap } = await import('../lib/engine/mapping');
    const hdr = ['상담번호', '등록번호', '상담일', '상담\n구분', '등록\n구분', '방문일', '반', '이름', '잔액\n문자', '표준\n완납', '사용X', '성별', '학교', '생년월일', '학생번호',
      '대표보호자\n이름', '대표보호자\n번호', '보호자\n이름', '보호자\n번호', '현금영수증', '상담자', '전화 상담 내용', '방문\n상담자', '방문 상담 내용', '재컨택일', '재컨택 구분',
      '재컨택 발신 (반영 o)', '재컨택 수신(재상담, 반영 x)', '최신 등록일', '등록문자', '지난 등록일', '지난 등록일', '예정일', '입소일', '숙소 확인', '코스픽\n(기본/표준/밀착)',
      '특이사항', '수강료 할인 상세내역\n일회성 할인(프로모션) 적용 후 삭제함', '메디컬룸\nO / X', '기타', '반배정 기준', '기타', '국', '수', '영', '탐1', '탐2', '제출한 성적표',
      '사전\n조사', 'LM\nCT', '결핵\n검사', '공항\n픽업', '주소', '1차 퇴소일', '1차 구분', '1차 사유', '2차 퇴소일', '2차 구분', '2차 사유', '3차 퇴소일', '3차 구분', '3차 사유',
      '반', '입소 전형', '재원기간', '최초 취소 시점'];
    const q = (v: string) => (/[\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const row = hdr.map(() => '');
    const set = (h: string, v: string) => { row[hdr.indexOf(h)] = v; };
    set('상담번호', 'M-1'); set('이름', '가나다'); set('학생번호', '010-0000-7777'); set('등록\n구분', '등록'); set('최신 등록일', '2026-12-01');
    set('재컨택일', '2026-11-20'); set('재컨택 구분', '2차'); set('주소', '경기도 어딘가 1-2'); set('결핵\n검사', 'O'); set('메디컬룸\nO / X', 'O'); set('국', '3');
    set('1차 구분', '자퇴'); set('현금영수증', '010-0000-9999');
    const t = await parseInput({ text: [hdr.map(q).join('\t'), row.map(q).join('\t')].join('\n') });
    expect(t.header).toHaveLength(hdr.length);
    const m = autoMap(t.rows, t.header);
    expect(m.method).toBe('master');
    const at = (h: string) => m.mapping[hdr.indexOf(h)];
    for (const h of ['등록번호', '주소', '결핵\n검사', '메디컬룸\nO / X', '국', '1차 구분', '1차 사유', '현금영수증', '지난 등록일', '제출한 성적표', '입소 전형']) expect(at(h)).toBe('ignore');
    expect(at('재컨택일')).toBe('recontact_on'); expect(at('재컨택 구분')).toBe('recontact_round');
    const r = normalizeRow(t.rows[0], m.mapping, 0, { secret: 's', ref: '2026-12-07' })!;
    expect(r.recontactRounds).toEqual([null, '2026-11-20', null]);
    expect(r.statusDate).toBe('2026-12-01');
    expect(JSON.stringify(r)).not.toMatch(/경기도|자퇴|0000-9999|가나다/);
  });
});
