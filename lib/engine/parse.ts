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

export async function parseXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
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

export function headerKey(cell: string): FieldKey | null {
  return HEADER_ALIASES[cell.replace(/[\s()]/g, '')] ?? null;
}

export function detectHeader(rows: string[][]): boolean {
  if (!rows.length) return false;
  const first = rows[0].filter(Boolean);
  if (!first.length) return false;
  const hits = first.filter(c => headerKey(c)).length;
  return hits >= Math.max(2, Math.ceil(first.length * 0.3));
}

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
  const hasHeader = detectHeader(rows);
  return { rows: hasHeader ? rows.slice(1) : rows, header: hasHeader ? rows[0] : null, source };
}

// 엑셀에서 저장한 CSV는 CP949(EUC-KR)인 경우가 많다.
function decodeKorean(buf: ArrayBuffer): string {
  const utf = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf.includes('�')) return utf;
  try { return new TextDecoder('euc-kr').decode(buf); } catch { return utf; }
}
