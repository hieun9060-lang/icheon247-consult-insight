import { NextResponse } from 'next/server';
import { requireUser, HttpError } from '../../../lib/server/auth';
import { parseInput, readSheets, findMasterSheets, programForSheet, sheetNames } from '../../../lib/engine/parse';
import { autoMap, previewRows } from '../../../lib/engine/mapping';
import { FIELDS, FieldKey } from '../../../lib/engine/fields';
import { importRows, normalizeAll } from '../../../lib/server/store';
import { todayKST, seasonOf } from '../../../lib/engine/dates';
import { listPrograms } from '../../../lib/server/programs';
import { listStarts } from '../../../lib/server/stats';
import { programByStarts, programByCode } from '../../../lib/engine/stats';
import type { NormRecord } from '../../../lib/engine/normalize';

export const runtime = 'nodejs';
export const maxDuration = 60;
// Vercel 함수 요청 본문 한도(4.5MB) 안쪽
const MAX_BYTES = 4 * 1024 * 1024;
const VALID = new Set(FIELDS.map(f => f.key));

// 원본 파일은 디스크에 쓰지 않고 요청 메모리 안에서만 파싱한다.
type Auto = { programFor?: (r: NormRecord, s: number) => number | null; seasonFor?: (r: NormRecord) => number; names: Map<number, string> } | undefined;

/** 마감보고 파일: 상담 시트(프리조기·재수조기·재수정규 …)를 찾아 시트마다 그 반으로 저장. 다른 시트(요약·총명단·윈터스쿨 등)는 읽지 않음 */
async function closingReport(u: { id: number; teamId: number }, mode: string, ref: string, season: number, file: FormDataEntryValue | null, given: FormDataEntryValue | null,
  progs: { id: number; name: string }[], auto: Auto, onlySheet: string | null = null) {
  if (!(file instanceof File) || !file.size) throw new HttpError(400, '마감보고 엑셀 파일을 선택하세요(xlsb·xlsx)');
  if (file.size > MAX_BYTES) throw new HttpError(413, '4MB 이하 파일만 올릴 수 있습니다');
  if (!/\.(xlsb|xlsx|xls)$/i.test(file.name)) throw new HttpError(400, '마감보고 파일은 엑셀(xlsb·xlsx) 그대로 올려 주세요');
  // 모집반 이름과 맞는 시트만 읽는다(요약·총명단·윈터·썸머 시트는 열지 않음 — 빠르게)
  const want = (n: string) => !!programForSheet(n, progs) && (!onlySheet || n === onlySheet);
  const buf = await file.arrayBuffer();
  const masters = findMasterSheets(await readSheets(file.name, buf, 20000, want));
  const used = masters.map(m => ({ ...m, program: programForSheet(m.sheet, progs) })).filter(m => m.program && m.rows.length);
  const skipped = onlySheet ? [] : (await sheetNames(file.name, buf)).filter(n => !used.some(x => x.sheet === n));
  if (!used.length) throw new HttpError(400, `모집반 이름과 맞는 상담 시트를 찾지 못했습니다(파일의 시트: ${(await sheetNames(file.name, buf)).join(', ')}). 설정 > 모집반 이름을 확인하세요`);
  // 반 순서대로(같은 학생이 두 시트에 있으면 뒤 반이 최종)
  used.sort((a, b) => progs.findIndex(p => p.id === a.program!.id) - progs.findIndex(p => p.id === b.program!.id));
  const first = used[0];
  let mapping: FieldKey[] = autoMap(first.rows, first.header).mapping;
  if (given) {
    const g = JSON.parse(String(given));
    if (!Array.isArray(g) || g.some((m: string) => !VALID.has(m as FieldKey))) throw new HttpError(400, '매핑 값이 올바르지 않습니다');
    mapping = g;
  }
  const mapFor = (m: typeof first) => (m.header.join('\u0001') === first.header.join('\u0001') ? mapping : autoMap(m.rows, m.header).mapping);
  const sheets = used.map(m => ({ sheet: m.sheet, program: m.program!.name, rows: m.rows.length }));
  if (mode === 'commit') {
    if (!mapping.some(m => m === 'student_phone' || m === 'parent_phone' || m === 'customer_id' || m === 'student_name'))
      throw new HttpError(400, '중복 고객 판별을 위해 연락처·이름 중 하나는 매핑해야 합니다');
    const reps: Awaited<ReturnType<typeof importRows>>[] = [];
    for (const m of used) reps.push(await importRows(u.teamId, u.id, m.rows, mapFor(m), ref, `xlsb:${m.sheet}`, m.program!.id, season, auto?.seasonFor ? { seasonFor: auto.seasonFor, names: auto.names } : undefined));
    const sum = (k: string) => reps.reduce((a, r) => a + Number((r as unknown as Record<string, number>)[k] ?? 0), 0);
    const merged = {
      ...reps[0],
      uploadId: reps.map(r => r.uploadId).join(', #') as unknown as number,
      ...Object.fromEntries(['rowsRead', 'rowsSkipped', 'customersNew', 'customersUpdated', 'duplicateRowsMerged', 'activitiesInserted', 'activitiesDuplicate', 'statusChanges', 'dncBlocked', 'dncNew', 'maskedInText', 'programMovesIn', 'programMovesBack', 'activitiesAdopted', 'seasonMoved'].map(k => [k, sum(k)])),
      warnings: reps.flatMap((r, i) => r.warnings.map(w => ({ ...w, msg: `[${used[i].sheet}] ${w.msg}` }))),
      verification: { ok: reps.every(r => r.verification.ok), checks: reps.flatMap((r, i) => r.verification.checks.map(c => ({ ...c, name: `[${used[i].sheet}] ${c.name}` }))) },
      seasonSplit: auto?.seasonFor ? reps.reduce((a, r) => { for (const [k, v] of Object.entries(r.seasonSplit ?? {})) a[k] = (a[k] ?? 0) + v; return a; }, {} as Record<string, number>) : undefined,
      sheets, skippedSheets: skipped,
      programName: `${season === 0 ? '모집 연도 자동' : `${season} 모집`} · 마감보고 파일(${sheets.map(x => x.program).join('·')})`,
    };
    return NextResponse.json({ ok: true, report: merged });
  }
  const { recs, skipped: sk } = normalizeAll(first.rows, mapping, ref);
  const warnCount: Record<string, number> = {};
  recs.forEach(r => r.warnings.forEach(w => { const k = w.replace(/\d{4}-\d{2}-\d{2}/, '날짜'); warnCount[k] = (warnCount[k] ?? 0) + 1; }));
  const sample = recs[0] ? { firstInquiryDate: recs[0].firstInquiryDate, estimated: recs[0].firstInquiryEstimated, status: recs[0].statusRaw,
    activities: recs[0].activities.map(a => ({ date: a.date, type: a.type, staff: a.staff, segments: a.segments })) } : null;
  return NextResponse.json({
    ok: true, programName: '마감보고 파일', source: 'xlsb', hasHeader: true, header: first.header, rows: used.reduce((a, m) => a + m.rows.length, 0), width: mapping.length,
    method: 'master', mapping, preview: previewRows(first.rows, mapping, 5), skipped: sk, warnings: warnCount, sample, sheets, skippedSheets: skipped,
    dates: { future: recs.flatMap(r => r.activities).filter(a => a.future).length, undated: recs.flatMap(r => r.activities).filter(a => !a.date).length },
  });
}

export async function POST(req: Request) {
  try {
    const u = await requireUser('upload');
    const fd = await req.formData();
    const mode = String(fd.get('mode') ?? 'preview');
    const ref = /^\d{4}-\d{2}-\d{2}$/.test(String(fd.get('ref') ?? '')) ? String(fd.get('ref')) : todayKST();
    const programId = Number(fd.get('program') ?? 0);
    // -3 = 마감보고 파일 그대로: 시트 이름으로 반을 정해 시트마다 저장
    // -1 = 여러 반이 섞인 파일(반 미지정): 전체 화면에만 반영
    const prog = programId === -3 ? { id: null as number | null, name: '마감보고 파일(시트별 반)' } : programId === -1 ? { id: null as number | null, name: '반 미지정' } : programId === -2 ? { id: null as number | null, name: '개강일 기준 자동 나누기' } : (await listPrograms(u.teamId)).find(p => p.id === programId);
    if (!prog) throw new HttpError(400, '모집반을 선택하세요(이 파일이 어느 반 상담 시트인지)');
    const nowS = seasonOf(todayKST());
    // 0 = 모집 연도 자동 나누기(여러 모집 연도가 한 시트에 섞인 파일)
    const season = Number(fd.get('season') ?? nowS);
    const seasonAuto = season === 0;
    if (!seasonAuto && !(season >= nowS - 3 && season <= nowS + 1)) throw new HttpError(400, '모집 연도를 확인하세요');
    // 고객마다 기준 날짜 하나: 등록한 고객은 (최신) 등록일, 아니면 상담일(최초 문의일)
    const keyDate = (r: NormRecord) => r.activities.filter(a => a.type === 'registered' && a.date).map(a => a.date!).sort().pop() ?? r.firstInquiryDate ?? null;
    const seasonFor = (r: NormRecord) => { const d = keyDate(r); return d ? seasonOf(d) : (seasonAuto ? nowS : season); };
    // 개강일 기준 자동 나누기: 기준 날짜 다음에 개강하는 반
    let auto: Auto;
    const progs = await listPrograms(u.teamId);
    if (seasonAuto) auto = { seasonFor, names: new Map(progs.map(p => [p.id, p.name])) };
    let startsBySeason: Map<number, Map<number, string>> | null = null;
    let codeHits = 0;
    if (programId === -2) {
      startsBySeason = new Map();
      for (const x of await listStarts(u.teamId)) (startsBySeason.get(x.season) ?? startsBySeason.set(x.season, new Map()).get(x.season)!).set(x.programId, x.date);
      if (!seasonAuto && !startsBySeason.get(season)?.size) throw new HttpError(400, `${season} 모집의 반 개강일이 없습니다. '모집 인원 현황' 화면 아래 '반 개강일'에 먼저 넣어 주세요`);
      const order = progs.map(p => p.id), sb = startsBySeason;
      // 등록번호가 반의 등록번호와 같으면 그 반 등록생(날짜보다 우선)
      const codes = progs.filter(p => p.regCode).map(p => [p.regCode!, p.id] as [string, number]);
      auto = {
        ...auto, names: new Map(progs.map(p => [p.id, p.name])),
        programFor: (r, s) => {
          const c = programByCode(r.registerNo, codes);
          if (c) { codeHits++; return c; }
          const d = keyDate(r), st = sb.get(s); return d && st?.size ? programByStarts(d, order, st) : null;
        },
      };
    }
    const file = fd.get('file');
    const text = fd.get('text');
    if (programId === -3) return await closingReport(u, mode, ref, season, file, fd.get('mapping'), progs, auto, fd.get('sheet') ? String(fd.get('sheet')) : null);
    let table;
    if (file instanceof File && file.size) {
      if (file.size > MAX_BYTES) throw new HttpError(413, '4MB 이하 파일만 올릴 수 있습니다(나눠서 올려 주세요)');
      table = await parseInput({ filename: file.name, data: await file.arrayBuffer() });
    } else if (typeof text === 'string' && text.trim()) {
      if (text.length > MAX_BYTES) throw new HttpError(413, '붙여넣기 내용이 너무 깁니다');
      table = await parseInput({ text });
    } else throw new HttpError(400, '파일을 선택하거나 내용을 붙여넣으세요');
    if (!table.rows.length) throw new HttpError(400, '읽을 수 있는 행이 없습니다');
    if (table.rows.length > 20000) throw new HttpError(413, '한 번에 20,000행까지 올릴 수 있습니다');

    let mapping: FieldKey[];
    let method = 'manual';
    const given = fd.get('mapping');
    if (given) {
      mapping = JSON.parse(String(given));
      if (!Array.isArray(mapping) || mapping.some(m => !VALID.has(m))) throw new HttpError(400, '매핑 값이 올바르지 않습니다');
    } else { const a = autoMap(table.rows, table.header); mapping = a.mapping; method = a.method; }

    if (mode === 'commit' && seasonAuto && startsBySeason) {
      // 파일에 나오는 모집 연도마다 개강일이 있어야 반을 나눌 수 있다
      const need = [...new Set(normalizeAll(table.rows, mapping, ref).recs.map(seasonFor))].sort();
      const missing = need.filter(s => !startsBySeason!.get(s)?.size);
      if (missing.length) throw new HttpError(400, `이 파일에는 ${need.map(s => `${s} 모집`).join(', ')} 상담이 있습니다. ${missing.map(s => `${s} 모집`).join(', ')}의 반 개강일을 '모집 인원 현황' 화면 아래 '반 개강일'에 먼저 넣어 주세요`);
    }
    if (mode === 'commit') {
      if (!mapping.some(m => m === 'student_phone' || m === 'parent_phone' || m === 'customer_id' || m === 'student_name'))
        throw new HttpError(400, '중복 고객 판별을 위해 연락처·고객번호·이름 중 하나는 매핑해야 합니다');
      const rep = await importRows(u.teamId, u.id, table.rows, mapping, ref, table.source, prog.id, season, auto);
      return NextResponse.json({ ok: true, report: { ...rep, regCodeRows: startsBySeason ? codeHits : undefined, programName: `${seasonAuto ? '모집 연도 자동' : `${season} 모집`} · ${prog.name}` } });
    }
    // 미리보기: 마스킹된 값 + 정규화 결과 요약만 반환
    const { recs, skipped } = normalizeAll(table.rows, mapping, ref);
    const warnCount: Record<string, number> = {};
    recs.forEach(r => r.warnings.forEach(w => { const k = w.replace(/\d{4}-\d{2}-\d{2}/, '날짜'); warnCount[k] = (warnCount[k] ?? 0) + 1; }));
    const sample = recs[0] ? {
      firstInquiryDate: recs[0].firstInquiryDate, estimated: recs[0].firstInquiryEstimated, status: recs[0].statusRaw,
      activities: recs[0].activities.map(a => ({ date: a.date, type: a.type, staff: a.staff, segments: a.segments })),
    } : null;
    return NextResponse.json({
      ok: true, programName: prog.name, source: table.source, hasHeader: !!table.header, header: table.header, rows: table.rows.length, width: mapping.length,
      method, mapping, preview: previewRows(table.rows, mapping, 5), skipped, warnings: warnCount, sample,
      dates: { future: recs.flatMap(r => r.activities).filter(a => a.future).length, undated: recs.flatMap(r => r.activities).filter(a => !a.date).length },
    });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 400;
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : '오류' }, { status });
  }
}
