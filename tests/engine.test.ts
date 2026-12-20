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
  it('양식 제목을 마스터 시트와 같게 인식하고 재컨택 결과를 기록한다', async () => {
    const fs = await import('node:fs');
    const { parseInput } = await import('../lib/engine/parse');
    const { autoMap } = await import('../lib/engine/mapping');
    const buf = fs.readFileSync('samples/sample_4_template_filled.xlsx');
    const t = await parseInput({ filename: 'x.xlsx', data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer });
    expect(t.rows).toHaveLength(4);
    const m = autoMap(t.rows, t.header);
    expect(m.method).toBe('master');
    expect(m.mapping).toEqual(['ignore', 'first_inquiry_date', 'channel', 'register_type', 'visit_date', 'track', 'student_name', 'gender', 'student_phone',
      'parent_name', 'parent_phone', 'parent_name', 'parent_phone', 'first_counselor', 'inquiry_summary', 'visit_counselor', 'visit_summary',
      'recontact_on', 'recontact_round', 'recontact_out', 'recontact_in', 'register_date', 'course', 'latest_note', 'latest_note', 'cancel_date']);
    const recs = t.rows.map((r, i) => normalizeRow(r, m.mapping, i, { secret: 's', ref: '2026-12-07' })!);
    expect(recs[0].activities.find(a => a.source === 'recontact')).toMatchObject({ date: '2026-11-24', type: 'recontact', text: '재컨택 결과: 부재' });
    expect(recs[2].statusType).toBe('registered');
    expect(recs[2].statusRaw).toBe('등록(방문)');
    expect(recs[2].statusDate).toBe('2026-11-24');
    expect(recs[0].statusRaw).toBe('');
    expect(recs[3].activities.some(a => a.source === 'recontact')).toBe(false);
    expect(JSON.stringify(recs)).not.toMatch(/가나다|0000-1111/);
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
    set('1차 사유', '자퇴'); set('현금영수증', '010-0000-9999');
    const t = await parseInput({ text: [hdr.map(q).join('\t'), row.map(q).join('\t')].join('\n') });
    expect(t.header).toHaveLength(hdr.length);
    const m = autoMap(t.rows, t.header);
    expect(m.method).toBe('master');
    const at = (h: string) => m.mapping[hdr.indexOf(h)];
    for (const h of ['주소', '결핵\n검사', '메디컬룸\nO / X', '국', '1차 사유', '현금영수증', '지난 등록일', '제출한 성적표', '입소 전형']) expect(at(h)).toBe('ignore');
    expect(at('1차 구분')).toBe('exit1_kind'); expect(at('입소일')).toBe('admit_date');
    expect(at('등록번호')).toBe('register_no');
    expect(at('재컨택일')).toBe('recontact_on'); expect(at('재컨택 구분')).toBe('recontact_round');
    const r = normalizeRow(t.rows[0], m.mapping, 0, { secret: 's', ref: '2026-12-07' })!;
    expect(r.activities.find(a => a.source === 'recontact')!.text).toBe('재컨택 결과: 2차');
    expect(r.statusDate).toBe('2026-12-01');
    expect(JSON.stringify(r)).not.toMatch(/경기도|자퇴|0000-9999|가나다/);
  });
});

describe('재컨택 결과 분류', () => {
  it('재컨택 구분 표기를 결과 유형으로 묶는다', async () => {
    const { outcomeOf, competitorOf } = await import('../lib/engine/recontact');
    expect(outcomeOf('등록')).toBe('등록');
    expect(outcomeOf('성적표 이후 재컨택')).toBe('성적 발표 후');
    expect(outcomeOf('부재')).toBe('부재');
    expect(outcomeOf('타학원(메가스터디)')).toBe('타학원');
    expect(competitorOf('타학원(메가스터디)')).toBe('메가스터디');
    expect(outcomeOf('재컨택 거부')).toBe('재컨택 금지');
    expect(outcomeOf('방문 예약')).toBe('방문·방문예약');
  });
});

describe('고객 질문·고민 유형(권장 응대 가이드)', () => {
  it('상담 문장에서 유형을 찾고, 팀 확정 문구가 기본 문구보다 우선', async () => {
    const { intentsInRange, INTENTS } = await import('../lib/engine/intents');
    const seg = (text: string, role: 'question' | 'note' | 'guidance' = 'question') => ({ text, role });
    const act = (cid: number, date: string, segs: { text: string; role: 'question' | 'note' | 'guidance' }[]) => ({ customerId: cid, date, type: 'note' as const, staff: '', source: 'history', text: segs.map(s => s.text).join(' / '), segments: segs });
    const ctx = { customers: [], activities: [
      act(1, '2026-12-01', [seg('수업 꼭 들어야 하는지, 독학 위주로 하고 싶음')]),
      act(2, '2026-12-02', [seg('판서식 강의보다 과외처럼 1:1로 봐주는 수업 원함')]),
      act(3, '2026-12-02', [seg('다니던 기숙학원이 관리가 안 돼서 옮기고 싶어함', 'note')]),
      act(4, '2026-12-03', [seg('다른 학원도 상담받고 결정하겠다고 함', 'note')]),
      act(5, '2026-12-04', [seg('기숙학원이 처음이라 잘 모르신다고 함', 'note')]),
      act(6, '2026-12-04', [seg('코스픽 비용 차이 안내', 'guidance')]),   // 상담원 안내는 제외
      act(7, '2026-11-25', [seg('다른 기숙도 알아보는 중')]),             // 지난주
    ] } as never;
    const r = intentsInRange(ctx, '2026-11-30', '2026-12-06', [{ concept: 'intent:comparing', question: '다른 데도 보고 정하려고요.', answer: '팀 문구', checks: '비교학원' }]);
    const ids = r.map(x => x.id);
    for (const id of ['self_study', 'tutoring_style', 'prev_mgmt', 'comparing', 'info_gap']) expect(ids).toContain(id);
    expect(ids).not.toContain('cost');
    const cmp = r.find(x => x.id === 'comparing')!;
    expect(cmp).toMatchObject({ answer: '팀 문구', teamEdited: true, customers: 1, prevCustomers: 1 });
    expect(r.find(x => x.id === 'self_study')!.answer).toBe(INTENTS[0].answer);
    expect(r.find(x => x.id === 'self_study')!.checks).toBe('기존 독학 경험, 인강 활용 여부, 취약 과목, 희망 자습시간');
  });
});

describe('응대 문구 기본값(공개 저장소용)', () => {
  it('학원 내부 정보는 기본값에 넣지 않고 [확인]으로 비워 둔다', async () => {
    const { INTENTS } = await import('../lib/engine/intents');
    const all = INTENTS.map(i => i.answer).join(' ');
    expect(all).not.toMatch(/\d+만원|\d+,\d{3},\d{3}|\d{1,2}월\s?\d{1,2}일/);
    for (const id of ['cost', 'scholarship', 'schedule', 'dorm_life', 'phone_rules']) expect(INTENTS.find(i => i.id === id)!.answer).toContain('[확인');
  });
  it('새 유형(통합수능 불안·장학) 인식, 콘텐츠로서의 학원 이름은 경쟁 언급으로 세지 않음', async () => {
    const { INTENTS } = await import('../lib/engine/intents');
    expect(INTENTS.find(i => i.id === 'new_exam')!.triggers.test('새 수능이라 재수하면 불리한지 문의')).toBe(true);
    expect(INTENTS.find(i => i.id === 'scholarship')!.triggers.test('장학금 기준 문의')).toBe(true);
    const { competitorsIn } = await import('../lib/engine/text');
    expect(competitorsIn('시대인재 콘텐츠 추천 안내')).toEqual([]);
    expect(competitorsIn('시대인재 기숙이랑 비교 중')).toEqual(['시대인재']);
  });
});

describe('기간 단위(일·주·월)', () => {
  it('기간 시작·끝·이동·이름', async () => {
    const { periodStart, periodEnd, shiftPeriod, periodLabel } = await import('../lib/engine/dates');
    expect(periodStart('month', '2026-12-09')).toBe('2026-12-01');
    expect(periodEnd('month', '2026-02-01')).toBe('2026-02-28');
    expect(shiftPeriod('month', '2026-01-01', -1)).toBe('2025-12-01');
    expect(shiftPeriod('month', '2026-12-01', 1)).toBe('2027-01-01');
    expect(periodStart('week', '2026-12-09')).toBe('2026-12-07');
    expect(periodEnd('day', '2026-12-09')).toBe('2026-12-09');
    expect(periodLabel('day', '2026-12-09')).toBe('12/9(수)');
    expect(periodLabel('month', '2026-12-01')).toBe('2026년 12월');
  });
});
