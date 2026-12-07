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

describe('업로드용 양식', () => {
  it('양식 파일의 제목을 정확히 인식하고 날짜·상태를 읽는다', async () => {
    const fs = await import('node:fs');
    const { parseInput } = await import('../lib/engine/parse');
    const { autoMap } = await import('../lib/engine/mapping');
    const buf = fs.readFileSync('samples/sample_4_template_filled.xlsx');
    const t = await parseInput({ filename: 'x.xlsx', data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer });
    expect(t.rows).toHaveLength(4);
    const m = autoMap(t.rows, t.header);
    expect(m.mapping).toEqual(['student_name', 'parent_name', 'student_phone', 'parent_phone', 'first_inquiry_date', 'channel', 'track', 'gender', 'school_type',
      'consumer_question', 'counselor_guidance', 'first_counselor', 'status', 'status_date', 'recontact_1', 'recontact_2', 'recontact_3', 'recontact_date', 'history', 'assignee']);
    const recs = t.rows.map((r, i) => normalizeRow(r, m.mapping, i, { secret: 's', ref: '2026-12-07' })!);
    expect(recs[0].firstInquiryDate).toBe('2026-11-29');
    expect(recs[0].firstInquiryEstimated).toBe(false);
    expect(recs[0].statusType).toBe('visit_booked');
    expect(recs[1].statusType).toBe('registered');
    expect(recs[1].identKeys).toHaveLength(1); // 학부모 연락처만
    const q = recs[0].activities.find(a => a.type === 'inquiry')!.segments;
    expect(q.filter(s => s.role === 'question').map(s => s.text)).toEqual(['개강 일정', '기숙사 남녀 분리 여부']);
    expect(q.filter(s => s.role === 'guidance').map(s => s.text)).toEqual(['코스픽 비용 안내']);
    expect(JSON.stringify(recs)).not.toMatch(/가나다|0000-1111/);
    expect(recs[0].recontactDate).toBe('2026-12-05');
    expect(recs[2].statusType).toBe('dnc');
    expect(recs[3].activities.find(a => a.date === '2026-11-25' && a.source === 'history')!.type).toBe('recontact');
    expect(recs[2].recontactRounds).toEqual(['2026-11-15', '2026-11-22', '2026-12-05']);
    expect(recs[1].activities.filter(a => a.type === 'recontact').map(a => a.date)).toEqual(['2026-11-25', '2026-12-02']);
  });
});
