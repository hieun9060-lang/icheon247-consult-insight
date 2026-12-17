import { requireUser, HttpError } from '../../../lib/server/auth';
import { loadScope } from '../../../lib/server/programs';
import { programCompare } from '../../../lib/engine/programs';
import { directorReport, toCsv, mdToHtml, fmtRate } from '../../../lib/engine/report';
import { periodSeries, cumulative, followUps } from '../../../lib/engine/analyze';
import { listGuides, listActions, getReportNotes } from '../../../lib/server/guides';
import { todayKST, weekStart, addDays, asUnit, periodStart, UNIT_WORDS, seasonOf, seasonEnd, BASE_SEASON } from '../../../lib/engine/dates';
import { noteKey } from '../../../lib/server/page';
import { audit, db } from '../../../lib/server/db';
import { intentsInRange } from '../../../lib/engine/intents';
import { ACT_LABEL } from '../../../lib/engine/normalize';

export const runtime = 'nodejs';
const file = (body: string, name: string, type: string) => new Response(body, { headers: {
  'content-type': `${type}; charset=utf-8`, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'cache-control': 'no-store' } });

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const kind = url.searchParams.get('kind') ?? '';
    const wk = url.searchParams.get('date') ?? url.searchParams.get('week');
    const unit = asUnit(url.searchParams.get('unit'));
    const date0 = wk && /^\d{4}-\d{2}-\d{2}$/.test(wk) ? wk : todayKST();
    const u = await requireUser(kind === 'followups-csv' ? 'view_customers' : 'export');
    const { ctx, full, program, programs, prev, season, compare, years } = await loadScope(u.teamId);
    const date = wk ? date0 : seasonOf(date0) === season ? date0 : seasonEnd(season);
    const pid = program?.id ?? null, pname = `${season}모집${compare ? '_연도별비교' : ''}_${program?.name ?? '전체'}`;
    const nk = (compare ? 'Y2|' : season !== BASE_SEASON ? `S${season}|` : '') + noteKey(unit, periodStart(unit, date), pid);
    audit(u.teamId, u.id, 'export', { kind, date });
    switch (kind) {
      case 'report-md': case 'report-html': {
        const acts = (await listActions(u.teamId)).map(a => ({ title: String(a.title), owner: a.owner as string, due: a.due as string, status: String(a.status) }));
        const md = directorReport(ctx, date, await listGuides(u.teamId, pid), true, await getReportNotes(u.teamId, nk), acts, todayKST(), unit,
          { scopeName: `${compare ? years.map(y => `${y.season} 모집`).join(' vs ') : `${season} 모집`} · ${program?.name ?? '전체'}`, programRows: program ? undefined : programCompare(full, programs, unit, date), prevCtx: prev ?? undefined, season, years }).markdown;
        return kind === 'report-md' ? file(md, `보고서_${pname}_${UNIT_WORDS[unit].name}_${date}.md`, 'text/markdown') : file(mdToHtml(md, `보고서 ${date}`), `보고서_${pname}_${UNIT_WORDS[unit].name}_${date}.html`, 'text/html');
      }
      case 'weekly-csv': {
        const s = periodSeries(ctx, unit, date, unit === 'day' ? 31 : 12);
        return file(toCsv([[{ day: '날짜', week: '주차', month: '월' }[unit], '신규문의', '신규(추정)', '상담고객', '상담기록', '부재', '재컨택', '재컨택예정', '방문예약', '방문', '접수', '등록', '환불', '보류'],
          ...s.map(w => [w.label, w.newInquiries, w.newInquiriesEstimated, w.activeCustomers, w.activities, w.no_answer, w.recontact, w.recontactDue, w.visit_booked, w.visited, w.applied, w.registered, w.refunded, w.hold])]), `${pname}_${UNIT_WORDS[unit].name}_${date}.csv`, 'text/csv');
      }
      case 'cumulative-csv': {
        const c = cumulative(ctx);
        const rows: (string | number)[][] = [['구분', '값', '고객', '방문예약', '방문', '접수', '등록', '환불', '등록률']];
        for (const [g, list] of [['접수경로', c.byChannel], ['코스픽', c.byCourse], ['등록구분', c.byRegType], ['재컨택구분', c.byRecontactKind], ['학력', c.bySchoolType], ['성별', c.byGender]] as const)
          for (const b of list) rows.push([g, b.key, b.customers, b.visitBooked, b.visited, b.applied, b.registered, b.refunded, fmtRate(b.regRate)]);
        return file(toCsv(rows), `누적현황_${pname}_${todayKST()}.csv`, 'text/csv');
      }
      case 'guides-md': {
        const g = await listGuides(u.teamId, pid);
        const its = intentsInRange(ctx, weekStart(date), addDays(weekStart(date), 6), g);
        const rest = g.filter(x => !its.some(i => `intent:${i.id}` === x.concept));
        const md = [`# 다음 주 상담팀 권장 응대 가이드 — ${pname}`, '', ...its.flatMap((x, i) => [`## Q${i + 1}. ${x.question}`, '', `(이번 주 ${x.customers}명 · ${x.teamEdited ? '팀 확정' : '기본 문구'})`, '', '**권장 응대**', '', x.answer, '', `**추가 확인:** ${x.checks}`, '']),
          ...(rest.length ? ['# 그 밖의 팀 확정 문구', '', ...rest.flatMap(x => [`## ${x.question}`, '', x.answer, '', x.checks ? `**추가 확인:** ${x.checks}` : '', ''])] : [])];
        return file(md.join('\n'), `응대가이드_${pname}_${date}.md`, 'text/markdown');
      }
      case 'actions-csv': {
        const a = await listActions(u.teamId);
        return file(toCsv([['과제', '담당', '기한', '상태', '회의'], ...a.map(x => [x.title, x.owner, x.due, x.status, x.meeting_title])]), `실행과제_${todayKST()}.csv`, 'text/csv');
      }
      case 'followups-csv': {
        const f = followUps(ctx, todayKST());
        const up = new Map((await (await db()).all('SELECT id, last_upload_id, last_row FROM customers WHERE team_id = ?', u.teamId) as { id: number; last_upload_id: number; last_row: number }[]).map(r => [r.id, r]));
        return file(toCsv([['가명ID', '현재상태', '재컨택횟수', '마지막재컨택결과', '재컨택예정일', '최근활동일', '경과일', '접수경로', '원본 찾기(업로드#/데이터행)'],
          ...f.map(c => [c.pseudo, c.currentStatusRaw || ACT_LABEL[c.currentStatus], c.round || '', c.lastRecontact?.outcome ?? '', c.nextContactDate ?? '', c.lastActivityDate, c.idleDays, c.channel || '불명', `#${up.get(c.id)?.last_upload_id}/${up.get(c.id)?.last_row}행`])]), `다음상담대상_${todayKST()}.csv`, 'text/csv');
      }
      default: throw new HttpError(400, '알 수 없는 내보내기');
    }
  } catch (e) {
    return new Response(e instanceof Error ? e.message : '오류', { status: e instanceof HttpError ? e.status : 400 });
  }
}
