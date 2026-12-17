import { NextResponse } from 'next/server';
import { requireUser, HttpError } from '../../../lib/server/auth';
import { workbookGrids } from '../../../lib/engine/parse';
import { parseStatSheet, parseIcheonSheet, StatSheet } from '../../../lib/engine/stats';
import { importStats } from '../../../lib/server/stats';

export const runtime = 'nodejs';
export const maxDuration = 60;
const MAX_BYTES = 4 * 1024 * 1024;

/** 인원현황 엑셀(반별 시트) 업로드: 날짜별 상담·등록·취소 숫자만 읽어 저장. 파일은 보관하지 않음 */
export async function POST(req: Request) {
  try {
    const u = await requireUser('upload');
    const fd = await req.formData();
    const file = fd.get('file');
    if (!(file instanceof File) || !file.size) throw new HttpError(400, '인원현황 엑셀 파일을 선택하세요');
    if (file.size > MAX_BYTES) throw new HttpError(413, '4MB 이하 파일만 올릴 수 있습니다');
    if (!/\.xlsx$/i.test(file.name)) throw new HttpError(400, '.xlsx 파일만 읽을 수 있습니다');
    const grids = await workbookGrids(await file.arrayBuffer());
    // 윈터스쿨 시트는 읽지 않음. '이천' 시트는 여러 해 N수반 합계(전체)로 읽음 — 반별 시트의 기준일까지만
    const parsed0 = grids.filter(g => !/윈터/.test(g.name) && g.name.trim() !== '이천').map(g => parseStatSheet(g.name, g.grid));
    const cutoff = parsed0.filter((p): p is StatSheet => !('skipped' in p)).map(p => p.cutoff).filter((x): x is string => !!x).sort().pop() ?? null;
    const ich = grids.find(g => g.name.trim() === '이천');
    const parsed = [...parsed0, ...(ich ? [parseIcheonSheet(ich.name, ich.grid, cutoff)] : [])];
    const winter = grids.filter(g => /윈터/.test(g.name)).map(g => ({ sheet: g.name, skipped: '윈터스쿨은 집계하지 않음' }));
    const ok = parsed.filter((p): p is StatSheet => !('skipped' in p));
    const skipped = [...parsed.filter((p): p is { sheet: string; skipped: string } => 'skipped' in p), ...winter];
    if (!ok.length) throw new HttpError(400, `읽을 수 있는 반별 시트가 없습니다(시트 이름 예: '2028 PRE조기선발반', '2028 재수조기선발반', '2028 재수정규반')`);
    const saved = await importStats(u.teamId, u.id, ok, file.name.slice(0, 80));
    return NextResponse.json({ ok: true, saved, skipped });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 400;
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : '오류' }, { status });
  }
}
