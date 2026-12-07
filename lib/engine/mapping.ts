import { FieldKey, PRESET_ICHEON_21, PII_FIELDS } from './fields';
import { headerKey, exactHeaderKey } from './parse';
import { maskText } from './pii';

const PHONE = /^0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}$/;
const NAME = /^[가-힣]{2,4}$/;
const DOB = /^\d{2}[./-]\d{1,2}[./-]\d{1,2}$/;
const MMDD = /^\d{1,2}\/\d{1,2}$/;
const ENTRY = /\d{1,2}\/\d{1,2}\s*[가-힣]{2,4}\s*\)/;
const TRACKS = new Set(['문과', '이과', '예체능', '인문', '자연', '통합', '미정']);
const GENDERS = new Set(['남', '여', '남자', '여자']);
const SCHOOL_TYPES = /^(재학|재학생|졸업|졸업생|검정고시|검고|재수|삼수|N수|n수|반수|고3|고2)$/;
const STATUSES = /^(등록|환불|방문|방문예약|방문완료|접수|보류|부재|상담중|진행중|연락금지|재컨택금지|수신거부|취소|대기)$/;

export interface MappingResult { mapping: FieldKey[]; method: 'header' | 'master' | 'preset' | 'content'; confidence: number[] }

function share(col: string[], test: (v: string) => boolean) {
  const vals = col.filter(v => v && v !== '·');
  if (!vals.length) return 0;
  return vals.filter(test).length / vals.length;
}

export function autoMap(rows: string[][], header: string[] | null): MappingResult {
  const width = rows[0]?.length ?? header?.length ?? 0;
  if (header) {
    const mapping = header.map(h => headerKey(h) ?? 'ignore');
    const exact = header.filter(h => exactHeaderKey(h)).length >= 10;
    return { mapping, method: exact ? 'master' : 'header', confidence: mapping.map(m => (m === 'ignore' ? 0 : 1)) };
  }
  const cols = Array.from({ length: width }, (_, i) => rows.map(r => r[i] ?? ''));
  const mapping: FieldKey[] = Array(width).fill('ignore');
  const confidence: number[] = Array(width).fill(0);
  const set = (i: number, k: FieldKey, c: number) => { mapping[i] = k; confidence[i] = c; };

  const phoneCols: number[] = [];
  cols.forEach((c, i) => {
    let s: number;
    if ((s = share(c, v => PHONE.test(v))) > 0.6) phoneCols.push(i);
    else if ((s = share(c, v => DOB.test(v))) > 0.6) set(i, 'birth', s);
    else if ((s = share(c, v => TRACKS.has(v))) > 0.6) set(i, 'track', s);
    else if ((s = share(c, v => GENDERS.has(v))) > 0.6) set(i, 'gender', s);
    else if ((s = share(c, v => SCHOOL_TYPES.test(v))) > 0.6) set(i, 'school_type', s);
    else if ((s = share(c, v => STATUSES.test(v))) > 0.6) set(i, 'status', s);
    else if ((s = share(c, v => MMDD.test(v) || /^\d{4}-\d{2}-\d{2}$/.test(v))) > 0.6) set(i, 'status_date', s);
    else if ((s = share(c, v => ENTRY.test(v) && v.includes('\n'))) > 0.3) set(i, 'history', s);
    else if ((s = share(c, v => ENTRY.test(v))) > 0.5) set(i, 'latest_note', s);
    else if ((s = share(c, v => v.length > 15)) > 0.6) set(i, 'inquiry_summary', s);
  });
  phoneCols.forEach((p, n) => set(p, n === 0 ? 'student_phone' : 'parent_phone', 0.9));
  // 연락처 바로 앞쪽 이름 열 = 해당 연락처의 주인
  phoneCols.forEach((p, n) => {
    for (let j = p - 1; j >= 0 && j >= p - 7; j--) {
      if (mapping[j] !== 'ignore') continue;
      if (share(cols[j], v => NAME.test(v)) > 0.8) { set(j, n === 0 ? 'student_name' : 'parent_name', 0.7); break; }
    }
  });
  // 남은 이름 열: 상담내용 앞 = 최초 상담원, 뒤 = 담당자
  const summary = mapping.indexOf('inquiry_summary');
  cols.forEach((c, i) => {
    if (mapping[i] !== 'ignore' || share(c, v => NAME.test(v)) < 0.8) return;
    if (summary >= 0 && i < summary && !mapping.includes('first_counselor')) set(i, 'first_counselor', 0.6);
    else if (summary >= 0 && i > summary && !mapping.includes('assignee')) set(i, 'assignee', 0.6);
  });

  // 붙여주신 21열 형식과 신호가 맞으면 프리셋을 우선 적용
  if (width === PRESET_ICHEON_21.length) {
    const agree = PRESET_ICHEON_21.filter((k, i) => k === mapping[i] && k !== 'ignore').length;
    if (agree >= 6) return { mapping: [...PRESET_ICHEON_21], method: 'preset', confidence: PRESET_ICHEON_21.map((k, i) => (k === mapping[i] ? Math.max(confidence[i], 0.9) : 0.5)) };
  }
  return { mapping, method: 'content', confidence };
}

// 미리보기: PII 필드는 마스킹, 그 외 본문도 마스킹된 값만 보낸다.
export function previewRows(rows: string[][], mapping: FieldKey[], limit = 5) {
  return rows.slice(0, limit).map(r => r.map((v, i) => {
    const k = mapping[i];
    if (!v) return '';
    if (k && PII_FIELDS.has(k)) return k.endsWith('phone') ? v.replace(/\d(?=\d{0,3}$)/g, '*').replace(/^(\d{3})[-. ]?\d{3,4}/, '$1-****') : '●●●';
    if (k === 'ignore' && (NAME.test(v) || PHONE.test(v) || DOB.test(v))) return '●●● (저장 안 함)';
    return maskText(v, []).text.slice(0, 120);
  }));
}
