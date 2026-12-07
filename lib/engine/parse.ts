import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import { FIELDS, FieldKey } from './fields';

export interface ParsedTable { rows: string[][]; header: string[] | null; source: string }

const clean = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) {
    const m = v.getUTCMonth() + 1, d = v.getUTCDate();
    return `${v.getUTCFullYear()}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map(r => r.text).join('');
    if ('text' in o) return String(o.text);
    if ('result' in o) return clean(o.result);
    return '';
  }
  return String(v).replace(/\r\n?/g, '\n').trim();
};

export function parseDelimited(text: string, delimiter?: string): string[][] {
  const body = text.replace(/^﻿/, '');
  const delim = delimiter ?? (body.split('\n', 5).join('\n').includes('\t') ? '\t' : ',');
  const res = Papa.parse<string[]>(body, { delimiter: delim, skipEmptyLines: 'greedy' });
  return res.data.map(r => r.map(clean));
}

// 셀 메모(코멘트)가 있는 파일을 exceljs 가 못 읽는 경우가 있어, 실패하면 메모만 떼어 내고 다시 읽는다(셀 값은 그대로)
async function stripComments(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/comments\d*\.xml$|^xl\/threadedComments\/|^xl\/persons\/|^xl\/drawings\/vmlDrawing\d*\.vml$/.test(name)) zip.remove(name);
    else if (/^xl\/worksheets\/_rels\/.*\.rels$/.test(name)) {
      const x = await zip.file(name)!.async('string');
      zip.file(name, x.replace(/<Relationship[^>]*Type="[^"]*\/(comments|vmlDrawing|threadedComment)"[^>]*\/>/g, ''));
    } else if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) {
      const x = await zip.file(name)!.async('string');
      zip.file(name, x.replace(/<legacyDrawing[^>]*\/>/g, ''));
    } else if (name === '[Content_Types].xml') {
      const x = await zip.file(name)!.async('string');
      zip.file(name, x.replace(/<Override[^>]*PartName="\/xl\/(comments\d*\.xml|threadedComments[^"]*|persons[^"]*)"[^>]*\/>/g, ''));
    }
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}

export async function parseXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { await wb.xlsx.load(await stripComments(buf)); }
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, row => {
    const vals = row.values as unknown[]; // 1-indexed
    const out: string[] = [];
    for (let i = 1; i < vals.length; i++) out.push(clean(vals[i]));
    rows.push(out);
  });
  return rows;
}

// 헤더 행 판별: 첫 행 셀 중 필드 라벨/별칭과 일치하는 비율이 높으면 헤더로 본다.
const HEADER_ALIASES: Record<string, FieldKey> = {
  '이름': 'student_name', '학생명': 'student_name', '학생이름': 'student_name', '학부모': 'parent_name', '학부모명': 'parent_name', '보호자': 'parent_name',
  '연락처': 'student_phone', '학생연락처': 'student_phone', '학생전화': 'student_phone', '학부모연락처': 'parent_phone', '보호자연락처': 'parent_phone',
  '생년월일': 'birth', '학교': 'school', '학교명': 'school', '고객번호': 'customer_id', '계열': 'track', '성별': 'gender', '학력': 'school_type', '구분': 'school_type',
  '접수경로': 'channel', '유입경로': 'channel', '경로': 'channel', '문의일': 'first_inquiry_date', '최초문의일': 'first_inquiry_date', '접수일': 'first_inquiry_date',
  '상담원': 'first_counselor', '최초상담원': 'first_counselor', '상담내용': 'inquiry_summary', '문의내용': 'inquiry_summary', '질문': 'consumer_question', '고객질문': 'consumer_question',
  '안내내용': 'counselor_guidance', '담당자': 'assignee', '담당': 'assignee', '상태일': 'status_date', '등록일': 'status_date', '상태': 'status', '진행상태': 'status',
  '이력': 'history', '후속상담': 'history', '상담이력': 'history', '메모': 'latest_note', '최근메모': 'latest_note', '비고': 'latest_note',
};
for (const f of FIELDS) HEADER_ALIASES[f.label.replace(/\s/g, '')] = f.key;

// 정확히 일치하지 않아도 제목에 들어 있는 낱말로 추정(순서 중요: 더 구체적인 것 먼저)
const HEADER_KEYWORDS: [RegExp, FieldKey][] = [
  [/(학부모|보호자|부모|어머|아버).*(연락|전화|휴대|번호|핸드폰)/, 'parent_phone'],
  [/(학생|본인).*(연락|전화|휴대|번호|핸드폰)/, 'student_phone'],
  [/(연락처|전화번호|휴대폰|핸드폰|^전화$|^번호$)/, 'student_phone'],
  [/(학부모|보호자|부모)(명|이름|성함)?$/, 'parent_name'],
  [/(학생|원생)?(이름|성명|성함)$|^학생$/, 'student_name'],
  [/(생년|생일|출생)/, 'birth'],
  [/(학교|출신교)/, 'school'],
  [/(고객|회원|원생)\s*(번호|ID|코드)/i, 'customer_id'],
  [/(계열|문이과|문\/이과)/, 'track'],
  [/(성별)/, 'gender'],
  [/(학력|재학|졸업|구분|신분|N수|응시)/, 'school_type'],
  [/(경로|매체|유입|채널|접수방법|인지)/, 'channel'],
  [/(재컨택|재연락|재통화|다음연락|팔로업|follow).*(예정|일|날짜)/i, 'recontact_date'],
  [/(최초|첫).*(문의|상담|접수).*(일|날짜)|(문의|접수)(일|일자|날짜)$/, 'first_inquiry_date'],
  [/(상태|결과|진행|단계|등록여부)(일|일자|날짜)/, 'status_date'],
  [/(등록일|등록일자|처리일)/, 'status_date'],
  [/(상태|결과|진행|단계|등록여부)/, 'status'],
  [/(후속|이력|히스토리|재상담|추가상담|팔로우|f\/?u)/i, 'history'],
  [/(최근|최종).*(메모|상담|내용)|(비고|특이|메모)/, 'latest_note'],
  [/(질문|궁금)/, 'consumer_question'],
  [/(안내|답변)/, 'counselor_guidance'],
  [/(상담|문의).*(내용|요약)|^내용$/, 'inquiry_summary'],
  [/(담당)/, 'assignee'],
  [/(상담자|상담원|상담사|접수자|응대자|최초상담)/, 'first_counselor'],
];

export function headerKey(cell: string): FieldKey | null {
  const c = cell.replace(/[\s()]/g, '');
  if (!c || c.length > 20) return null;
  // 재컨택 1차/2차/3차 (실시일)
  const rd = c.match(/(?:재컨택|재연락|재통화|리콜)([123])차|([123])차(?:재컨택|재연락|재통화|리콜)/);
  if (rd) return `recontact_${rd[1] ?? rd[2]}` as FieldKey;
  if (HEADER_ALIASES[c]) return HEADER_ALIASES[c];
  for (const [re, k] of HEADER_KEYWORDS) if (re.test(c)) return k;
  return null;
}

/** 첫 5행 중 제목 행으로 보이는 행의 위치(없으면 -1) */
export function findHeaderRow(rows: string[][]): number {
  let best = -1, bestHits = 1;
  rows.slice(0, 5).forEach((r, i) => {
    const cells = r.filter(Boolean);
    if (!cells.length) return;
    const hits = cells.filter(c => headerKey(c)).length;
    const dataLike = cells.filter(c => /\d{3,}|\n/.test(c)).length; // 연락처·여러 줄은 데이터
    if (hits >= 2 && hits > bestHits && hits >= cells.length * 0.25 && dataLike <= 1) { best = i; bestHits = hits; }
  });
  return best;
}
export function detectHeader(rows: string[][]): boolean { return findHeaderRow(rows) >= 0; }

export async function parseInput(opts: { filename?: string; data?: ArrayBuffer; text?: string }): Promise<ParsedTable> {
  let rows: string[][];
  let source: string;
  if (opts.text != null) { rows = parseDelimited(opts.text); source = 'paste'; }
  else if (opts.data && opts.filename) {
    const name = opts.filename.toLowerCase();
    if (name.endsWith('.xlsx')) { rows = await parseXlsx(opts.data); source = 'xlsx'; }
    else if (name.endsWith('.tsv') || name.endsWith('.txt')) { rows = parseDelimited(new TextDecoder().decode(opts.data), '\t'); source = 'tsv'; }
    else if (name.endsWith('.csv')) { rows = parseDelimited(decodeKorean(opts.data), ','); source = 'csv'; }
    else throw new Error('지원하지 않는 파일 형식입니다 (xlsx, csv, tsv)');
  } else throw new Error('입력이 없습니다');
  rows = rows.filter(r => r.some(c => c && c !== '·'));
  const width = Math.max(0, ...rows.map(r => r.length));
  rows = rows.map(r => [...r, ...Array(width - r.length).fill('')]);
  const h = findHeaderRow(rows);
  if (h < 0) return { rows, header: null, source };
  const header = rows[h];
  const sig = header.join('\u0001');
  // 제목 행 위의 안내 문구 행과, 중간에 반복되는 제목 행(월별 구간 등)은 데이터에서 뺀다
  const data = rows.slice(h + 1).filter(r => r.join('\u0001') !== sig);
  return { rows: data, header, source };
}

// 엑셀에서 저장한 CSV는 CP949(EUC-KR)인 경우가 많다.
function decodeKorean(buf: ArrayBuffer): string {
  const utf = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf.includes('�')) return utf;
  try { return new TextDecoder('euc-kr').decode(buf); } catch { return utf; }
}
