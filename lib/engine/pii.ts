import { createHmac } from 'node:crypto';

// 자유 텍스트에서 개인정보 패턴을 지운다. 저장 전 모든 본문에 적용.
const RULES: [RegExp, string][] = [
  [/\b\d{6}\s*[-–]\s*[1-4]\d{6}\b/g, '[주민번호]'],
  [/(?:\+?82[-. ]?)?0?1[016789][-. ]?\d{3,4}[-. ]?\d{4}/g, '[연락처]'],
  [/\b0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}\b/g, '[연락처]'],
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, '[이메일]'],
  [/\b(?:19|20)?\d{2}[./년]\s?\d{1,2}[./월]\s?\d{1,2}일?생/g, '[생년월일]'],
  [/[가-힣]{2,10}(?:고등학교|여자고등학교|중학교|여고|외고|과학고|국제고)/g, '[학교]'],
  [/(?:카톡|카카오톡|인스타|ID|아이디)\s*[:：]?\s*[A-Za-z0-9_.]{3,}/gi, '[계정]'],
  [/\d{2,3}-\d{2,6}-\d{2,6}(?:-\d{1,3})?(?=\s*(?:계좌|은행|입금))/g, '[계좌]'],
];
// "홍길동 학생", "김OO 어머님" 처럼 호칭 앞 이름
const HONORIFIC = /([가-힣]{2,4})\s?(학생|어머님|아버님|어머니|아버지|학부모님|학부모|부모님|님)(?=[\s,.)/]|$)/g;
const NOT_NAMES = new Set(['재수', '학원', '기숙', '선생', '상담', '담당', '원장', '실장', '고객', '문의', '등록', '해당', '다른', '남자', '여자', '이투스', '수험', '학부모', '부모', '어머', '아버', '담임', '상담사', '상담원', '실장', '강사', '학생', '본인', '원생']);

export function maskText(text: string, knownNames: string[]): { text: string; count: number } {
  if (!text) return { text: '', count: 0 };
  let out = text, count = 0;
  for (const [re, rep] of RULES) out = out.replace(re, () => { count++; return rep; });
  for (const n of knownNames) {
    if (!n || n.length < 2) continue;
    const re = new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    out = out.replace(re, () => { count++; return '[이름]'; });
  }
  out = out.replace(HONORIFIC, (m, name: string, h: string) => {
    if (NOT_NAMES.has(name) || name.startsWith('[')) return m;
    count++; return `[이름] ${h}`;
  });
  return { text: out, count };
}

export function normPhone(v: string): string {
  let d = (v || '').replace(/\D/g, '').replace(/^82/, '0');
  // 엑셀이 숫자로 저장해 앞의 0이 빠진 휴대폰 번호(10xxxxxxxx)
  if (d.length === 10 && d.startsWith('10')) d = '0' + d;
  return d.length >= 9 ? d : '';
}

export function hmac(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

// 화면에 보이는 고객 가명 ID (원본 역추적 불가)
export function pseudoId(customerKey: string): string {
  return 'C-' + customerKey.slice(0, 8).toUpperCase();
}
