import { FieldKey } from './fields';
import { maskText, normPhone, hmac } from './pii';
import { parseDate, inferYear, dayDiff } from './dates';
import { segment, Segment, conceptsIn } from './text';

export type ActType = 'inquiry' | 'note' | 'no_answer' | 'visit_booked' | 'visited' | 'applied' | 'registered' | 'refunded' | 'hold' | 'recontact' | 'dnc' | 'other';

export const STATUS_MAP: [RegExp, ActType][] = [
  [/(연락\s?금지|재컨택\s?금지|재연락\s?금지|수신\s?거부|연락\s?원치)/, 'dnc'],
  [/환불/, 'refunded'],
  [/등록/, 'registered'],
  [/접수/, 'applied'],
  [/방문\s?(예약|약속)|예약/, 'visit_booked'],
  [/방문/, 'visited'],
  [/보류|고민|대기/, 'hold'],
  [/부재/, 'no_answer'],
];
export const ACT_LABEL: Record<ActType, string> = {
  inquiry: '최초 문의', note: '상담', no_answer: '부재', visit_booked: '방문 예약', visited: '방문 완료', applied: '접수',
  registered: '등록', refunded: '환불·취소', hold: '보류', recontact: '재컨택', dnc: '재컨택 금지', other: '기타',
};
export function statusType(raw: string): ActType {
  if (/^(상담\s?중|진행\s?중|신규|미등록|미정)$/.test(raw.trim())) return 'note';
  if (/취소/.test(raw)) return 'refunded';
  for (const [re, t] of STATUS_MAP) if (re.test(raw)) return t;
  return raw ? 'other' : 'note';
}
/** 이력 문장에서 사건 유형 추출 (여러 개 가능) */
export function eventTypesIn(text: string): ActType[] {
  const t: ActType[] = [];
  if (/(부재|미응답|안\s?받)/.test(text) && text.length < 30) t.push('no_answer');
  if (/방문\s?(상담)?\s?예약|방문\s?약속|투어\s?예약/.test(text)) t.push('visit_booked');
  else if (/(방문\s?(완료|함|하심|상담\s?진행)|내방)/.test(text)) t.push('visited');
  if (/(접수\s?(완료|함|하심)|원서\s?접수)/.test(text)) t.push('applied');
  if (/(등록\s?(완료|함|하심|확정)|결제\s?완료)/.test(text)) t.push('registered');
  if (/환불/.test(text)) t.push('refunded');
  if (/(연락\s?(하지\s?말|원치\s?않|금지)|수신\s?거부|재(연락|컨택)\s?(거부|금지|원치))/.test(text)) t.push('dnc');
  else if (/(재컨택|재연락|재통화|재상담\s?전화|다시\s?(전화|연락)\s?(함|드림|드렸))/.test(text)) t.push('recontact');
  return t;
}

export interface NormActivity {
  date: string | null; dateInferred: boolean; future: boolean; staff: string; type: ActType; source: 'summary' | 'history' | 'latest' | 'status' | 'visit' | 'recontact';
  text: string; segments: Segment[]; hash: string;
}
export interface NormRecord {
  rowIndex: number; course: string; registerType: string; recontactKind: string;
  /** 등록번호(등록한 반 코드) — 저장하지 않고 반 정하기에만 사용 */
  registerNo: string;
  /** 예전 방식 식별 키(찾기만, 새로 저장하지 않음) */
  legacyKeys: string[];
  /** 입소일, 퇴소(1~3차: 날짜·구분) — 마감보고 파일 */
  admitDate: string | null; exits: { date: string | null; kind: string }[];
  identKeys: string[];           // HMAC(연락처/고객번호)
  track: string; gender: string; schoolType: string; grade: string; channel: string;
  firstCounselor: string; assignee: string;
  statusRaw: string; statusType: ActType; statusDate: string | null; recontactDate: string | null; recontactRounds: (string | null)[];
  firstInquiryDate: string | null; firstInquiryEstimated: boolean;
  activities: NormActivity[];
  masked: number; warnings: string[];
}

// 줄 처음이 아니어도(예: "… / 12/1 상담원) …") 날짜+상담원+닫는 괄호 형태면 이력 항목으로 본다
const ENTRY_RE = /(?<![\d/.])(\d{1,2})\s*\/\s*(\d{1,2})\s*([가-힣]{2,4})?\s*\)\s*/g;

/** "11/29 안소나) 부재\n12/5 강희은)…" → 항목 배열. 항목 순서가 연말→연초로 넘어가면 연도 증가 */
export function splitEntries(cell: string, ref: string): { date: string | null; inferred: boolean; future: boolean; staff: string; text: string }[] {
  if (!cell) return [];
  const marks: { idx: number; end: number; m: number; d: number; staff: string }[] = [];
  let mm: RegExpExecArray | null;
  ENTRY_RE.lastIndex = 0;
  while ((mm = ENTRY_RE.exec(cell))) marks.push({ idx: mm.index, end: ENTRY_RE.lastIndex, m: +mm[1], d: +mm[2], staff: mm[3] ?? '' });
  if (!marks.length) return [{ date: null, inferred: false, future: false, staff: '', text: cell.trim() }];
  const out: { date: string | null; inferred: boolean; future: boolean; staff: string; text: string }[] = [];
  const lead = cell.slice(0, marks[0].idx).replace(/[\s/·,]+$/, '').trim();
  if (lead) out.push({ date: null, inferred: false, future: false, staff: '', text: lead }); // 첫 날짜 앞 내용도 버리지 않음
  let prev = null as string | null;
  for (let i = 0; i < marks.length; i++) {
    const k = marks[i];
    const text = cell.slice(k.end, i + 1 < marks.length ? marks[i + 1].idx : undefined).trim();
    let r = inferYear(k.m, k.d, ref);
    if (r && prev && dayDiff(r.date, prev) < -60) { // 연도 넘어감 보정
      const y: number = +prev.slice(0, 4) + 1;
      const date: string = `${y}-${String(k.m).padStart(2, '0')}-${String(k.d).padStart(2, '0')}`;
      r = { date, future: dayDiff(date, ref) > 0 };
    }
    if (r) prev = r.date;
    out.push({ date: r?.date ?? null, inferred: true, future: r?.future ?? false, staff: k.staff, text });
  }
  return out;
}

export function normalizeRow(row: string[], mapping: FieldKey[], rowIndex: number, opts: { secret: string; ref: string }): NormRecord | null {
  const get = (k: FieldKey) => { const i = mapping.indexOf(k); return i >= 0 ? (row[i] ?? '').trim() : ''; };
  const getAll = (k: FieldKey) => mapping.map((m, i) => (m === k ? (row[i] ?? '').trim() : '')).filter(Boolean);
  const names = [...getAll('student_name'), ...getAll('parent_name')].filter(n => n.length >= 2);
  const warnings: string[] = [];
  let masked = 0;
  const mask = (t: string) => { const r = maskText(t, names); masked += r.count; return r.text; };

  // 같은 고객 판별: 학생 번호, 보호자 번호+학생 이름(형제·쌍둥이가 보호자 번호를 같이 써도 다른 고객으로), 고객번호
  const sname = get('student_name').replace(/\s/g, '');
  const parentTels = getAll('parent_phone').map(normPhone).filter(Boolean);
  const identKeys = [
    ...getAll('student_phone').map(normPhone).filter(Boolean).map(p => hmac(opts.secret, 'tel:' + p)),
    ...parentTels.map(p => hmac(opts.secret, sname ? `tel:${p}|n:${sname}` : 'tel:' + p)),
    ...getAll('customer_id').map(c => hmac(opts.secret, 'id:' + c.trim())),
  ];
  // 예전 방식(보호자 번호만)으로 저장된 고객을 찾을 때만 쓰는 키
  const legacyKeys = sname ? parentTels.map(p => hmac(opts.secret, 'tel:' + p)) : [];
  if (!identKeys.length) {
    if (!names.length) return null;
    warnings.push('연락처·고객번호가 없어 중복 판별이 약합니다(이름 해시 사용)');
    identKeys.push(hmac(opts.secret, 'name:' + names.join('|') + '|' + get('birth')));
  }

  const activities: NormActivity[] = [];
  const addAct = (a: Omit<NormActivity, 'hash' | 'segments'>) => {
    const segs: Segment[] = a.source === 'status' || a.source === 'recontact' ? [{ text: a.text, role: 'event' }] : segment(a.text);
    const hash = hmac(opts.secret, ['act', a.date, a.staff, a.source === 'status' ? a.type : '', a.text.replace(/\s/g, '')].join('|'));
    if (activities.some(x => x.hash === hash)) return;
    activities.push({ ...a, segments: segs, hash });
  };

  const summary = [get('inquiry_summary'), get('consumer_question'), get('counselor_guidance')];
  for (const e of splitEntries(get('history'), opts.ref)) {
    const text = mask(e.text);
    const types = eventTypesIn(text);
    addAct({ date: e.date, dateInferred: e.inferred, future: e.future, staff: e.staff, type: types[0] ?? 'note', source: 'history', text });
  }
  for (const e of splitEntries(getAll('latest_note').join('\n'), opts.ref)) {
    const text = mask(e.text);
    const types = eventTypesIn(text);
    addAct({ date: e.date, dateInferred: e.inferred, future: e.future, staff: e.staff, type: types[0] ?? 'note', source: 'latest', text });
  }

  // 방문 상담: 방문일 + 방문 상담자 + 방문 상담 내용
  const vd = get('visit_date') ? parseDate(get('visit_date'), opts.ref) : null;
  if (get('visit_date') && !vd) warnings.push(`방문일 "${get('visit_date')}" 을(를) 날짜로 읽지 못함`);
  // 방문일만 있고 방문 상담자·방문 상담 내용이 모두 비어 있으면 설명회 등 참석으로 보고 방문 상담으로 세지 않는다(마감보고 기준)
  const visitCols = mapping.includes('visit_counselor') || mapping.includes('visit_summary');
  const visitCounted = !!vd && (!visitCols || !!get('visit_counselor').trim() || !!get('visit_summary').trim());
  if (vd && visitCounted) addAct({ date: vd.date, dateInferred: vd.inferred, future: vd.future, staff: get('visit_counselor'), type: 'visited', source: 'status', text: '방문 상담' });
  else if (vd) addAct({ date: vd.date, dateInferred: vd.inferred, future: vd.future, staff: '', type: 'other', source: 'status', text: '방문일만 기록(설명회 등 — 방문 상담 집계 제외)' });
  const vs = get('visit_summary');
  if (vs) for (const e of splitEntries(vs, opts.ref)) {
    const text = mask(e.text);
    const segs = segment(text).map(s => (s.role === 'note' && conceptsIn(s.text).length ? { ...s, role: 'question' as const } : s));
    const hash = hmac(opts.secret, ['act', e.date ?? vd?.date ?? null, 'visit', text.replace(/\s/g, '')].join('|'));
    if (!activities.some(a => a.hash === hash)) activities.push({ date: e.date ?? vd?.date ?? null, dateInferred: e.date ? e.inferred : !!vd?.inferred, future: e.future, staff: e.staff || get('visit_counselor'), type: 'note', source: 'visit', text, segments: segs, hash });
  }
  // 재컨택: 재컨택일 + 구분(1차/2차/3차) → 차수 날짜, 발신 내용은 재컨택으로 집계, 수신(재상담)은 상담으로만 기록
  const ro = get('recontact_on') ? parseDate(get('recontact_on'), opts.ref) : null;
  if (get('recontact_on') && !ro) warnings.push(`재컨택일 "${get('recontact_on')}" 을(를) 날짜로 읽지 못함`);
  // 재컨택일 + 재컨택 구분(결과): 업로드할 때마다 그 시점의 값을 기록 → 시트에서 덮어써도 앱에 이력이 쌓임
  const rkind = mask(get('recontact_round'));
  if (ro) addAct({ date: ro.date, dateInferred: ro.inferred, future: ro.future, staff: '', type: /금지|거부/.test(rkind) ? 'dnc' : 'recontact', source: 'recontact', text: `재컨택 결과: ${rkind || '(구분 없음)'}` });
  if (!ro && rkind) warnings.push('재컨택 구분은 있는데 재컨택일이 없음');
  for (const e of splitEntries(get('recontact_out'), opts.ref)) {
    const text = mask(e.text); const t = eventTypesIn(text);
    addAct({ date: e.date ?? ro?.date ?? null, dateInferred: e.date ? e.inferred : !!ro?.inferred, future: e.future, staff: e.staff, type: t.includes('dnc') ? 'dnc' : 'recontact', source: 'history', text });
  }
  for (const e of splitEntries(get('recontact_in'), opts.ref)) {
    const text = mask(e.text); const t = eventTypesIn(text).filter(x => x !== 'recontact');
    addAct({ date: e.date, dateInferred: e.inferred, future: e.future, staff: e.staff, type: t[0] ?? 'note', source: 'history', text });
  }
  // 등록일·취소 시점
  const rgd = get('register_date') ? parseDate(get('register_date'), opts.ref) : null;
  const regType = get('register_type').replace(/^[·\-]$/, '');
  if (rgd || regType) addAct({ date: rgd?.date ?? null, dateInferred: !!rgd?.inferred, future: !!rgd?.future, staff: '', type: 'registered', source: 'status', text: regType ? `등록(${regType})` : '등록' });
  if (regType && !rgd) warnings.push('등록 구분은 있는데 최신 등록일이 없음(등록 날짜 불명)');
  // 최초 취소 시점 칸은 날짜가 아닌 숫자(일수 등)가 들어 있기도 하다 → 날짜로 읽히는 것만 취소 날짜로
  const cnd = /^\d{1,3}(\.0+)?$|^-$/.test(get('cancel_date').trim()) ? null : get('cancel_date') ? parseDate(get('cancel_date'), opts.ref) : null;
  // 1~3차 퇴소 구분: 등원 전 환불 = 취소, 그 밖(퇴소·제적)은 기록으로 남김
  for (const i of [1, 2, 3] as const) {
    const kind = get(`exit${i}_kind` as FieldKey).trim(); if (!kind || kind === '-') continue;
    const ed = get(`exit${i}_date` as FieldKey) ? parseDate(get(`exit${i}_date` as FieldKey), opts.ref) : null;
    const refund = /환불/.test(kind);
    addAct({ date: ed?.date ?? null, dateInferred: !!ed?.inferred, future: !!ed?.future, staff: '', type: refund ? 'refunded' : 'other', source: 'status', text: refund ? `취소(${kind})` : `${i}차 ${kind}` });
  }
  if (cnd) addAct({ date: cnd.date, dateInferred: cnd.inferred, future: cnd.future, staff: '', type: 'refunded', source: 'status', text: '취소·환불' });

  const fiRaw = get('first_inquiry_date');
  const fi = fiRaw ? parseDate(fiRaw, opts.ref) : null;
  const dated = activities.map(a => a.date).filter((d): d is string => !!d).sort();
  const firstInquiryDate = fi?.date ?? dated[0] ?? null;
  const firstInquiryEstimated = !fi;
  if (fiRaw && !fi) warnings.push(`최초 문의일 "${fiRaw}" 을(를) 날짜로 읽지 못함 — 연도까지 날짜 형식으로 입력`);
  if (!firstInquiryDate) warnings.push('최초 문의일을 알 수 없음(불명)');

  // 최초 상담 내용 = 최초 문의 활동
  // 상담 내용 칸에도 "12/1 상담원) …" 이력이 섞여 있으면 그 부분은 이력으로 옮기고, 나머지만 최초 문의로 본다
  if (summary[0] && /(?<![\d/.])\d{1,2}\s*\/\s*\d{1,2}\s*[가-힣]{0,4}\s*\)/.test(summary[0])) {
    const parts = splitEntries(summary[0], opts.ref);
    const lead = parts[0] && parts[0].date === null ? parts.shift()!.text : '';
    // 위에서 lead 를 최초 문의 내용으로 쓰므로 이력에는 넣지 않는다
    for (const e of parts) {
      const text = mask(e.text);
      const types = eventTypesIn(text);
      addAct({ date: e.date, dateInferred: e.inferred, future: e.future, staff: e.staff, type: types[0] ?? 'note', source: 'history', text });
    }
    summary[0] = lead;
  }
  const qText = summary[1] ? mask(summary[1]) : '';
  const gText = summary[2] ? mask(summary[2]) : '';
  const sText = summary[0] ? mask(summary[0]) : '';
  if (sText || qText || gText) {
    const segs: Segment[] = [
      // 접수 메모의 명사형 항목은 상담 주제어(비용·일정 등)가 있을 때만 고객 관심 주제로 간주
      ...segment(sText).map(s => (s.role === 'note' && conceptsIn(s.text).length ? { ...s, role: 'question' as const } : s)),
      ...segment(qText).map(s => ({ ...s, role: 'question' as const })),
      ...segment(gText).map(s => ({ ...s, role: 'guidance' as const })),
    ];
    const text = [sText, qText, gText].filter(Boolean).join(' / ');
    const hash = hmac(opts.secret, ['act', firstInquiryDate, 'summary', text.replace(/\s/g, '')].join('|'));
    if (!activities.some(a => a.hash === hash)) activities.unshift({ date: firstInquiryDate, dateInferred: firstInquiryEstimated, future: false, staff: get('first_counselor'), type: 'inquiry', source: 'summary', text, segments: segs, hash });
  }

  // 상태 칸이 없는 마스터 시트 형식: 취소 시점 > 등록(등록 구분·등록일) > 방문일 순으로 현재 상태를 만든다
  const exitRefund = ([1, 2, 3] as const).some(i => /환불/.test(get(`exit${i}_kind` as FieldKey)));
  const statusRaw = get('status') || (mapping.includes('status') ? '' : cnd || exitRefund ? '취소' : (regType || rgd) ? (regType ? `등록(${regType})` : '등록') : visitCounted ? '방문' : '');
  const st = statusType(statusRaw);
  const sd0 = get('status_date') ? parseDate(get('status_date'), opts.ref) : null;
  // 상태 일자 칸이 없으면 등록은 최신 등록일, 취소·환불은 최초 취소 시점, 방문은 방문일을 상태 일자로 사용
  const sd = sd0 ?? (st === 'registered' ? rgd : st === 'refunded' ? cnd : st === 'visited' ? vd : null);
  if (statusRaw && st !== 'note' && st !== 'other') {
    addAct({ date: sd?.date ?? null, dateInferred: sd?.inferred ?? false, future: sd?.future ?? false, staff: get('assignee'), type: st, source: 'status', text: `상태: ${statusRaw}` });
    if (!sd) warnings.push('상태 일자 불명');
  }
  for (const a of activities) if (a.future) warnings.push(`기준일 이후 날짜 ${a.date} (연도 확인 필요)`);
  if (st === 'other') warnings.push(`알 수 없는 상태값 "${statusRaw}"`);
  const recontactRounds: (string | null)[] = [];
  (['recontact_1', 'recontact_2', 'recontact_3'] as FieldKey[]).forEach((k, i) => {
    const raw = get(k);
    const p = raw ? parseDate(raw, opts.ref) : null;
    if (raw && !p) warnings.push(`재컨택 ${i + 1}차 "${raw}" 을(를) 날짜로 읽지 못함`);
    recontactRounds.push(p?.date ?? null);
    if (p) addAct({ date: p.date, dateInferred: p.inferred, future: p.future, staff: '', type: 'recontact', source: 'status', text: `재컨택 ${i + 1}차` });
  });
  for (let i = 1; i < 3; i++) if (recontactRounds[i] && recontactRounds[i - 1] && recontactRounds[i]! < recontactRounds[i - 1]!) warnings.push(`재컨택 ${i + 1}차 날짜가 ${i}차보다 이름`);
  if (recontactRounds[1] && !recontactRounds[0]) warnings.push('재컨택 1차 없이 2차가 있음');
  const rcRaw = get('recontact_date');
  const rc = rcRaw ? parseDate(rcRaw, opts.ref) : null;
  if (rcRaw && !rc) warnings.push(`재컨택 예정일 "${rcRaw}" 을(를) 날짜로 읽지 못함`);

  return {
    rowIndex, identKeys, legacyKeys, registerType: regType, registerNo: get('register_no').trim(),
    admitDate: get('admit_date') ? parseDate(get('admit_date'), opts.ref)?.date ?? null : null,
    exits: ([1, 2, 3] as const).map(i => ({ date: get(`exit${i}_date` as FieldKey) ? parseDate(get(`exit${i}_date` as FieldKey), opts.ref)?.date ?? null : null, kind: get(`exit${i}_kind` as FieldKey).trim() }))
      .filter(x => x.date || (x.kind && x.kind !== '-' && x.kind !== '·')),
    track: get('track'), course: get('course'), recontactKind: get('recontact_round'), gender: get('gender'), schoolType: get('school_type'), grade: get('grade'),
    channel: get('channel').replace(/^[·\-]$/, ''),
    firstCounselor: get('first_counselor'), assignee: get('assignee'),
    statusRaw, statusType: st, statusDate: sd?.date ?? null, recontactDate: rc?.date ?? null, recontactRounds,
    firstInquiryDate, firstInquiryEstimated, activities, masked, warnings,
  };
}
