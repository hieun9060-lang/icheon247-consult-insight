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

// 학원 마스터 상담 시트(상담번호~최초 취소 시점) 열 이름 — 정확히 일치하면 이것이 우선. 'ignore' 는 개인정보·건강·성적·주소 등 분석에 쓰지 않는 열
const EXACT: Record<string, FieldKey> = {
  상담번호: 'ignore', 등록번호: 'register_no', 상담일: 'first_inquiry_date', 상담구분: 'channel', 등록구분: 'register_type', 방문일: 'visit_date', 반: 'track', 이름: 'student_name',
  잔액문자: 'ignore', 표준완납: 'ignore', 사용X: 'ignore', 성별: 'gender', 학교: 'school', 생년월일: 'birth', 학생번호: 'student_phone',
  대표보호자이름: 'parent_name', 대표보호자번호: 'parent_phone', 보호자이름: 'parent_name', 보호자번호: 'parent_phone', 현금영수증: 'ignore',
  상담자: 'first_counselor', 전화상담내용: 'inquiry_summary', 방문상담자: 'visit_counselor', 방문상담내용: 'visit_summary',
  재컨택일: 'recontact_on', 재컨택구분: 'recontact_round', '재컨택발신반영o': 'recontact_out', '재컨택수신재상담,반영x': 'recontact_in',
  최신등록일: 'register_date', 등록문자: 'ignore', 지난등록일: 'ignore', 예정일: 'ignore', 입소일: 'admit_date', 숙소확인: 'ignore',
  '코스픽기본/표준/밀착': 'course', 코스픽: 'course', 특이사항: 'latest_note', 수강료할인상세내역일회성할인프로모션적용후삭제함: 'latest_note', 수강료할인상세내역: 'latest_note',
  '메디컬룸O/X': 'ignore', 메디컬룸: 'ignore', 기타: 'ignore', 반배정기준: 'ignore', 국: 'ignore', 수: 'ignore', 영: 'ignore', 탐1: 'ignore', 탐2: 'ignore',
  제출한성적표: 'ignore', 사전조사: 'ignore', LMCT: 'ignore', 결핵검사: 'ignore', 공항픽업: 'ignore', 주소: 'ignore',
  '1차퇴소일': 'exit1_date', '1차구분': 'exit1_kind', '1차사유': 'ignore', '2차퇴소일': 'exit2_date', '2차구분': 'exit2_kind', '2차사유': 'ignore', '3차퇴소일': 'exit3_date', '3차구분': 'exit3_kind', '3차사유': 'ignore',
  입소전형: 'ignore', 재원기간: 'ignore', 최초취소시점: 'cancel_date',
};
export function exactHeaderKey(cell: string): FieldKey | undefined { return EXACT[cell.replace(/[\s()]/g, '')]; }

export function headerKey(cell: string): FieldKey | null {
  const c = cell.replace(/[\s()]/g, '');
  if (!c) return null;
  if (c in EXACT) return EXACT[c];
  if (c.length > 20) return null;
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
    const dataLike = cells.filter(c => /\d{3,}/.test(c) && !exactHeaderKey(c)).length; // 연락처·날짜 등 숫자가 많은 칸은 데이터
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
    else if (name.endsWith('.xlsb') || name.endsWith('.xls')) {
      // 첫 번째 상담 시트(없으면 첫 시트)
      const sheets = await readSheets(opts.filename, opts.data);
      const m = findMasterSheets(sheets)[0];
      if (m) return { rows: m.rows, header: m.header, source: 'xlsb' };
      rows = sheets[0]?.rows ?? []; source = 'xlsb';
    }
    else if (name.endsWith('.tsv') || name.endsWith('.txt')) { rows = parseDelimited(new TextDecoder().decode(opts.data), '\t'); source = 'tsv'; }
    else if (name.endsWith('.csv')) { rows = parseDelimited(decodeKorean(opts.data), ','); source = 'csv'; }
    else throw new Error('지원하지 않는 파일 형식입니다 (xlsx, xlsb, csv, tsv)');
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

/** 모든 시트를 2차원 배열로(병합 셀은 칸마다 같은 값, 수식은 계산 결과, 날짜는 'YYYY-MM-DD'). 인원현황 엑셀용 */
export async function workbookGrids(buf: ArrayBuffer): Promise<{ name: string; grid: (string | number | null)[][] }[]> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { await wb.xlsx.load(await stripComments(buf)); }
  const conv = (v: unknown): string | number | null => {
    if (v == null) return null;
    if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
    if (typeof v === 'number' || typeof v === 'string') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'object') {
      const o = v as { result?: unknown; richText?: { text: string }[]; text?: string; error?: string };
      if ('result' in o) return conv(o.result);
      if (o.richText) return o.richText.map(t => t.text).join('');
      if (typeof o.text === 'string') return o.text;
      if (o.error) return null;
    }
    return String(v);
  };
  return wb.worksheets.map(ws => {
    const grid: (string | number | null)[][] = [];
    const R = Math.min(ws.rowCount, 2000), C = Math.min(ws.columnCount, 200);
    for (let r = 1; r <= R; r++) {
      const row: (string | number | null)[] = [];
      for (let c = 1; c <= C; c++) { const cell = ws.getCell(r, c); row.push(conv(cell.isMerged ? cell.master.value : cell.value)); }
      grid.push(row);
    }
    return { name: ws.name, grid };
  });
}

// ---------- 마감보고 파일(여러 시트) ----------
export type SheetRows = { name: string; rows: string[][] };
export type MasterSheet = { sheet: string; header: string[]; rows: string[][] };

const ymd = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

/** 시트 이름만(빠르게) */
export async function sheetNames(filename: string, buf: ArrayBuffer): Promise<string[]> {
  const mod = await import('xlsx');
  const X = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
  return X.read(new Uint8Array(buf), { type: 'array', bookSheets: true }).SheetNames;
}

/** 통합 문서의 모든 시트를 문자열 표로 읽는다. xlsb·xls 는 SheetJS, xlsx 는 ExcelJS */
export async function readSheets(filename: string, buf: ArrayBuffer, maxRows = 20000, only?: (sheet: string) => boolean): Promise<SheetRows[]> {
  const name = filename.toLowerCase();
  if (name.endsWith('.xlsb') || name.endsWith('.xls')) {
    const mod = await import('xlsx');
    const X = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
    const data = new Uint8Array(buf);
    const names = only ? X.read(data, { type: 'array', bookSheets: true }).SheetNames.filter(only) : undefined;
    if (names && !names.length) return [];
    const wb = X.read(data, { type: 'array', cellNF: true, cellText: false, cellFormula: false, cellHTML: false, ...(names ? { sheets: names } : {}) });
    return wb.SheetNames.filter(sn => !names || names.includes(sn)).map(sn => {
      const ws = wb.Sheets[sn];
      if (!ws || !ws['!ref']) return { name: sn, rows: [] };
      const R = X.utils.decode_range(ws['!ref']);
      const rows: string[][] = [];
      for (let r = R.s.r; r <= Math.min(R.e.r, R.s.r + maxRows); r++) {
        const row: string[] = [];
        for (let c = 0; c <= Math.min(R.e.c, 200); c++) {
          const cell = ws[X.utils.encode_cell({ r, c })];
          if (!cell || cell.v == null) { row.push(''); continue; }
          if (cell.t === 'd' && cell.v instanceof Date) row.push(ymd(cell.v));
          else if (cell.t === 'n' && cell.z && X.SSF.is_date(String(cell.z))) row.push(ymd(new Date(Math.round((Number(cell.v) - 25569) * 864e5))));
          else if (cell.t === 'e') row.push('');
          else row.push(String(cell.v).replace(/\r\n?/g, '\n').trim());
        }
        rows.push(row);
      }
      return { name: sn, rows };
    });
  }
  if (name.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf); } catch { await wb.xlsx.load(await stripComments(buf)); }
    return wb.worksheets.filter(ws => !only || only(ws.name)).map(ws => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        if (n > maxRows) return;
        const vals = row.values as unknown[];
        const out: string[] = [];
        for (let i = 1; i < vals.length; i++) out.push(clean(vals[i]));
        rows.push(out);
      });
      return { name: ws.name, rows };
    });
  }
  throw new Error('통합 문서(xlsx·xlsb·xls)만 시트별로 읽을 수 있습니다');
}

/** 마감보고 상담 시트 찾기: 위쪽 40행 안에 마스터 상담 시트 제목 행(정확히 맞는 열 10개 이상)이 있는 시트.
 *  데이터는 제목 아래 행 중 상담일·이름·연락처 등 실제 내용이 있는 행만(미리 번호만 매겨 둔 빈 행은 버림) */
export function findMasterSheets(sheets: SheetRows[]): MasterSheet[] {
  const out: MasterSheet[] = [];
  for (const sh of sheets) {
    const h = sh.rows.slice(0, 40).findIndex(r => r.filter(c => c && exactHeaderKey(c)).length >= 10);
    if (h < 0) continue;
    const width = sh.rows[h].length;
    let last = width; while (last > 0 && !sh.rows[h][last - 1]) last--;
    const header = sh.rows[h].slice(0, last);
    const keys = header.map(c => headerKey(c) ?? 'ignore');
    const useful = keys.map((k, i) => (k !== 'ignore' && k !== 'customer_id' && k !== 'register_no' ? i : -1)).filter(i => i >= 0);
    const sig = header.join('\u0001');
    const rows = sh.rows.slice(h + 1)
      .map(r => { const x = r.slice(0, last); while (x.length < last) x.push(''); return x; })
      .filter(r => r.join('\u0001') !== sig && useful.some(i => r[i] && r[i] !== '·' && r[i] !== '0'));
    out.push({ sheet: sh.name, header, rows });
  }
  return out;
}

/** 시트 이름 ↔ 모집반 이름: 공백·'재수'·'선발'·'반'을 빼고 비교(재수조기 ↔ 조기선발반, 재수정규 ↔ 재수정규반) */
export const programKey = (s: string) => s.replace(/\s|재수|선발|반/g, '');
export function programForSheet<T extends { name: string }>(sheet: string, programs: T[]): T | null {
  const k = programKey(sheet);
  if (!k) return null;
  return programs.find(p => programKey(p.name) === k) ?? null;
}

/** 구글 시트 등에서 내려받은 HTML 표를 문자열 표로(셀 순서 그대로, 빈 칸은 '') */
export function htmlTableGrid(html: string): string[][] {
  const un = (t: string) => t.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => un(c[1])));
}
