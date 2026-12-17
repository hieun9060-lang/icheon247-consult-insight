import { NextResponse } from 'next/server';
import { requireUser, HttpError } from '../../../lib/server/auth';
import { parseInput } from '../../../lib/engine/parse';
import { autoMap, previewRows } from '../../../lib/engine/mapping';
import { FIELDS, FieldKey } from '../../../lib/engine/fields';
import { importRows, normalizeAll } from '../../../lib/server/store';
import { todayKST, seasonOf } from '../../../lib/engine/dates';
import { listPrograms } from '../../../lib/server/programs';
import { listStarts } from '../../../lib/server/stats';
import { programByStarts } from '../../../lib/engine/stats';
import type { NormRecord } from '../../../lib/engine/normalize';

export const runtime = 'nodejs';
export const maxDuration = 60;
// Vercel 함수 요청 본문 한도(4.5MB) 안쪽
const MAX_BYTES = 4 * 1024 * 1024;
const VALID = new Set(FIELDS.map(f => f.key));

// 원본 파일은 디스크에 쓰지 않고 요청 메모리 안에서만 파싱한다.
export async function POST(req: Request) {
  try {
    const u = await requireUser('upload');
    const fd = await req.formData();
    const mode = String(fd.get('mode') ?? 'preview');
    const ref = /^\d{4}-\d{2}-\d{2}$/.test(String(fd.get('ref') ?? '')) ? String(fd.get('ref')) : todayKST();
    const programId = Number(fd.get('program') ?? 0);
    // -1 = 여러 반이 섞인 파일(반 미지정): 전체 화면에만 반영
    const prog = programId === -1 ? { id: null as number | null, name: '반 미지정' } : programId === -2 ? { id: null as number | null, name: '개강일 기준 자동 나누기' } : (await listPrograms(u.teamId)).find(p => p.id === programId);
    if (!prog) throw new HttpError(400, '모집반을 선택하세요(이 파일이 어느 반 상담 시트인지)');
    const nowS = seasonOf(todayKST());
    const season = Number(fd.get('season') ?? nowS);
    if (!(season >= nowS - 3 && season <= nowS + 1)) throw new HttpError(400, '모집 연도를 확인하세요');
    // 개강일 기준 자동 나누기: 등록한 고객은 (최신) 등록일, 아니면 상담일이 '다음에 개강하는 반'
    let auto: { programFor: (r: NormRecord) => number | null; names: Map<number, string> } | undefined;
    if (programId === -2) {
      const progs = await listPrograms(u.teamId);
      const st = new Map((await listStarts(u.teamId)).filter(x => x.season === season).map(x => [x.programId, x.date] as [number, string]));
      if (!st.size) throw new HttpError(400, `${season} 모집의 반 개강일이 없습니다. '모집 인원 현황' 화면 아래 '반 개강일'에 먼저 넣어 주세요`);
      const order = progs.map(p => p.id);
      auto = {
        names: new Map(progs.map(p => [p.id, p.name])),
        programFor: r => {
          const reg = r.activities.filter(a => a.type === 'registered' && a.date).map(a => a.date!).sort().pop();
          const d = reg ?? r.firstInquiryDate;
          return d ? programByStarts(d, order, st) : null;
        },
      };
    }
    const file = fd.get('file');
    const text = fd.get('text');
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

    if (mode === 'commit') {
      if (!mapping.some(m => m === 'student_phone' || m === 'parent_phone' || m === 'customer_id' || m === 'student_name'))
        throw new HttpError(400, '중복 고객 판별을 위해 연락처·고객번호·이름 중 하나는 매핑해야 합니다');
      const rep = await importRows(u.teamId, u.id, table.rows, mapping, ref, table.source, prog.id, season, auto);
      return NextResponse.json({ ok: true, report: { ...rep, programName: `${season} 모집 · ${prog.name}` } });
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
