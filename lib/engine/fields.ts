// 상담일지 컬럼 정의. pii=true 인 필드는 저장하지 않는다(식별키 HMAC 생성·본문 마스킹에만 메모리에서 사용).
export type FieldKey =
  | 'ignore'
  | 'student_name' | 'parent_name' | 'student_phone' | 'parent_phone' | 'birth' | 'school'
  | 'customer_id'
  | 'track' | 'gender' | 'school_type' | 'grade'
  | 'channel' | 'first_inquiry_date'
  | 'first_counselor' | 'inquiry_summary' | 'consumer_question' | 'counselor_guidance'
  | 'assignee' | 'status_date' | 'status' | 'recontact_1' | 'recontact_2' | 'recontact_3' | 'recontact_date' | 'history' | 'latest_note'
  | 'visit_date' | 'visit_counselor' | 'visit_summary' | 'recontact_on' | 'recontact_round' | 'recontact_out' | 'recontact_in'
  | 'register_date' | 'cancel_date' | 'course' | 'register_type' | 'register_no'
  | 'admit_date' | 'exit1_date' | 'exit1_kind' | 'exit2_date' | 'exit2_kind' | 'exit3_date' | 'exit3_kind';

export interface FieldDef { key: FieldKey; label: string; pii: boolean; hint: string }

export const FIELDS: FieldDef[] = [
  { key: 'ignore', label: '사용 안 함(삭제)', pii: false, hint: '저장하지 않음' },
  { key: 'student_name', label: '학생 이름', pii: true, hint: '저장 안 함 · 본문 마스킹에만 사용' },
  { key: 'parent_name', label: '학부모 이름', pii: true, hint: '저장 안 함 · 본문 마스킹에만 사용' },
  { key: 'student_phone', label: '학생 연락처', pii: true, hint: '저장 안 함 · 중복 고객 판별용 해시만 저장' },
  { key: 'parent_phone', label: '학부모 연락처', pii: true, hint: '저장 안 함 · 중복 고객 판별용 해시만 저장' },
  { key: 'birth', label: '생년월일', pii: true, hint: '저장 안 함' },
  { key: 'school', label: '학교명', pii: true, hint: '저장 안 함' },
  { key: 'customer_id', label: '고객번호(내부)', pii: false, hint: '해시로 변환해 중복 판별' },
  { key: 'track', label: '학급 반(입소생)', pii: false, hint: '입소생의 학급 반 이름 — 분석에는 쓰지 않음' },
  { key: 'gender', label: '성별', pii: false, hint: '남/여 (숙소 분석용)' },
  { key: 'school_type', label: '학력 구분', pii: false, hint: '재학/졸업/검정고시/N수' },
  { key: 'grade', label: '학년/수능 응시 횟수', pii: false, hint: '' },
  { key: 'channel', label: '상담 구분', pii: false, hint: '상담 방식: 전화/방문/온라인' },
  { key: 'first_inquiry_date', label: '최초 문의일', pii: false, hint: '없으면 이력의 가장 이른 날짜로 추정' },
  { key: 'first_counselor', label: '최초 상담원', pii: false, hint: '내부 직원' },
  { key: 'inquiry_summary', label: '상담 내용(혼합)', pii: false, hint: '질문/안내를 자동 분리' },
  { key: 'consumer_question', label: '소비자 질문(별도 칸)', pii: false, hint: '' },
  { key: 'counselor_guidance', label: '상담원 안내(별도 칸)', pii: false, hint: '' },
  { key: 'assignee', label: '담당자', pii: false, hint: '내부 직원' },
  { key: 'status_date', label: '상태 일자', pii: false, hint: 'MM/DD 가능' },
  { key: 'status', label: '상태', pii: false, hint: '등록/환불/방문/접수/보류/부재/재컨택금지' },
  { key: 'recontact_1', label: '재컨택 1차', pii: false, hint: '1차 재컨택한 날' },
  { key: 'recontact_2', label: '재컨택 2차', pii: false, hint: '2차 재컨택한 날' },
  { key: 'recontact_3', label: '재컨택 3차', pii: false, hint: '3차 재컨택한 날' },
  { key: 'recontact_date', label: '재컨택 예정일', pii: false, hint: '다음에 다시 연락할 날' },
  { key: 'history', label: '후속 상담 이력', pii: false, hint: '"12/5 상담원) 내용" 여러 줄' },
  { key: 'latest_note', label: '최근 메모·특이사항', pii: false, hint: '여러 열 가능' },
  { key: 'visit_date', label: '방문일', pii: false, hint: '방문상담한 날' },
  { key: 'visit_counselor', label: '방문 상담자', pii: false, hint: '내부 직원' },
  { key: 'visit_summary', label: '방문 상담 내용', pii: false, hint: '질문/안내 자동 분리' },
  { key: 'recontact_on', label: '재컨택일', pii: false, hint: '가장 최근 재컨택한 날' },
  { key: 'recontact_round', label: '재컨택 구분', pii: false, hint: '구분별 결과 분석(1차/2차 등이면 재컨택일과 묶어 차수로도 사용)' },
  { key: 'recontact_out', label: '재컨택 발신(반영)', pii: false, hint: '우리가 건 재컨택 — 재컨택으로 집계' },
  { key: 'recontact_in', label: '재컨택 수신(재상담, 미반영)', pii: false, hint: '고객이 다시 건 상담 — 재컨택으로 세지 않음' },
  { key: 'register_type', label: '등록 구분', pii: false, hint: '등록한 방식: 전화/방문/온라인 — 값이 있으면 등록' },
  { key: 'admit_date', label: '입소일', pii: false, hint: '입소 인원·재원생 집계' },
  { key: 'exit1_date', label: '1차 퇴소일', pii: false, hint: '퇴소·제적 집계' },
  { key: 'exit1_kind', label: '1차 구분(퇴소·제적 등)', pii: false, hint: '제적이면 제적, 그 밖의 퇴소는 퇴소로 셈(등원전환불은 취소)' },
  { key: 'exit2_date', label: '2차 퇴소일', pii: false, hint: '' },
  { key: 'exit2_kind', label: '2차 구분', pii: false, hint: '' },
  { key: 'exit3_date', label: '3차 퇴소일', pii: false, hint: '' },
  { key: 'exit3_kind', label: '3차 구분', pii: false, hint: '' },
  { key: 'register_no', label: '등록번호(등록 반)', pii: false, hint: '설정 > 모집반의 등록번호와 같으면 그 반 등록생(개강일 자동 나누기에서 날짜보다 우선)' },
  { key: 'register_date', label: '최신 등록일', pii: false, hint: '등록한 날' },
  { key: 'cancel_date', label: '최초 취소 시점', pii: false, hint: '취소·환불한 날' },
  { key: 'course', label: '코스픽(기본/표준/밀착)', pii: false, hint: '코스별 분석' },
];

export const PII_FIELDS = new Set(FIELDS.filter(f => f.pii).map(f => f.key));
export const fieldLabel = (k: FieldKey) => FIELDS.find(f => f.key === k)?.label ?? k;

// 붙여주신 상담일지(헤더 없음, 21열) 기본 프리셋. 확인되지 않은 열은 '사용 안 함'으로 두어 저장되지 않게 한다.
export const PRESET_ICHEON_21: FieldKey[] = [
  'student_name', 'ignore', 'ignore', 'track', 'gender', 'school_type', 'birth',
  'student_phone', 'parent_name', 'parent_phone', 'ignore', 'ignore', 'channel',
  'first_counselor', 'inquiry_summary', 'assignee', 'ignore', 'status_date', 'status',
  'history', 'latest_note',
];
