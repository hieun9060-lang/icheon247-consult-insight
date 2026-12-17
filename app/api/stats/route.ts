import { NextResponse } from 'next/server';
import { requireUser, HttpError } from '../../../lib/server/auth';
import { workbookGrids } from '../../../lib/engine/parse';
import { parseStatSheet, StatSheet } from '../../../lib/engine/stats';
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
    const parsed = grids.map(g => parseStatSheet(g.name, g.grid));
    const ok = parsed.filter((p): p is StatSheet => !('skipped' in p));
    const skipped = parsed.filter((p): p is { sheet: string; skipped: string } => 'skipped' in p);
    if (!ok.length) throw new HttpError(400, `읽을 수 있는 반별 시트가 없습니다(시트 이름 예: '2028 PRE조기선발반', '2028 재수조기선발반', '2028 재수정규반')`);
    const saved = await importStats(u.teamId, u.id, ok, file.name.slice(0, 80));
    return NextResponse.json({ ok: true, saved, skipped });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 400;
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : '오류' }, { status });
  }
}
