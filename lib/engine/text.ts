import { Concept, DEFAULT_CONCEPTS, DEFAULT_COMPETITORS, POSITIVE, NEGATIVE, HOLD, QUESTION_END, GUIDANCE, EVENT_NO_ANSWER } from './lexicon';

export type SegRole = 'question' | 'guidance' | 'event' | 'note';
export type Speaker = 'student' | 'parent' | 'unknown';
export interface Segment { text: string; role: SegRole }

/** "/", ",", 줄바꿈 기준으로 나눠 소비자 질문 / 상담원 안내 / 이벤트 / 메모로 분류 */
export function segment(text: string): Segment[] {
  if (!text) return [];
  return text.split(/\s*(?:\/|\n|,|·|;)\s*/).map(s => s.replace(/\s*후\s*종료\s*$/, '').trim()).filter(s => s.length > 1).map(s => {
    let role: SegRole = 'note';
    if (EVENT_NO_ANSWER.test(s) && s.length < 20) role = 'event';
    else if (GUIDANCE.test(s) && !/문의$/.test(s)) role = 'guidance';
    else if (QUESTION_END.test(s) || /문의/.test(s)) role = /문의\s*전화|문의전화|전화\s*옴/.test(s) && s.length < 16 ? 'event' : 'question';
    return { text: s, role };
  });
}

export function speakerOf(text: string): Speaker {
  if (/(학생이|학생\s*본인|본인이|학생\s*직접)/.test(text)) return 'student';
  if (/(어머님|아버님|어머니|아버지|학부모|부모님|모친|부친)/.test(text)) return 'parent';
  return 'unknown';
}

export function conceptsIn(text: string, concepts: Concept[] = DEFAULT_CONCEPTS): string[] {
  const out: string[] = [];
  const t2 = text.replace(/수업료/g, '수강료'); // '수업료'가 수업·강사로 잡히지 않게
  for (const c of concepts) if (c.terms.some(t => (t === '수업' ? t2 : text).includes(t))) out.push(c.id);
  return out;
}

export function competitorsIn(text: string, list = DEFAULT_COMPETITORS): string[] {
  const found = new Set<string>();
  for (const c of list) if (text.includes(c) && !new RegExp(c.replace(/\s/g, '\\s?') + '\\s?(콘텐츠|컨텐츠|교재|모의고사|자료|강의)').test(text)) found.add(c.replace(/\s/g, ''));
  if (found.has('이투스기숙')) found.delete('메가');
  return [...found];
}

export type Sentiment = 'positive' | 'negative' | 'hold' | 'unknown';
/** 질문 문장은 감정 판단에서 제외(예: "결과는 좋은지" 는 긍정이 아님) */
export function sentimentOf(segs: Segment[]): { label: Sentiment; evidence: string[] } {
  let pos = 0, neg = 0, hold = 0; const ev: string[] = [];
  for (const s of segs) {
    if (s.role === 'question') continue;
    const t = s.text;
    const h = HOLD.some(w => t.includes(w));
    const n = NEGATIVE.some(w => t.includes(w));
    const p = !n && POSITIVE.some(w => t.includes(w)) && !/(않|없|못)/.test(t);
    if (h) { hold++; ev.push(t); } else if (n) { neg++; ev.push(t); } else if (p) { pos++; ev.push(t); }
  }
  if (!pos && !neg && !hold) return { label: 'unknown', evidence: [] };
  const label: Sentiment = hold >= Math.max(pos, neg) && hold > 0 ? 'hold' : neg > pos ? 'negative' : 'positive';
  return { label, evidence: ev.slice(0, 3) };
}

export function holdReasons(text: string): string[] {
  const r: string[] = [];
  if (/(비싸|부담|가격|비용)/.test(text) && HOLD.some(w => text.includes(w)) ) r.push('비용 부담');
  if (/(상의|남편|아버님과|어머님과|가족)/.test(text)) r.push('가족 상의');
  if (/(비교|다른 기숙|타 기숙|알아보)/.test(text)) r.push('타 기숙 비교');
  if (/(성적|결과).*(보고|나오면|발표)/.test(text) || /(수능|성적)\s*(발표|나오)/.test(text)) r.push('수능 결과 대기');
  if (/(일정|시기|나중에|다음에)/.test(text)) r.push('시기 미정');
  if (/(학생이|본인이).*(싫|원하지|거부)/.test(text)) r.push('학생 의사');
  return r;
}

export function promoMentions(text: string): string[] {
  const m = text.match(/(\d{1,2}\s?%\s?할인|할인|조기등록|장학|혜택|이벤트|무료|선착순|감면)/g);
  return m ? [...new Set(m.map(s => s.replace(/\s/g, '')))] : [];
}
