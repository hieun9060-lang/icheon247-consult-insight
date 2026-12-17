import { pageUser, pickPeriod, noteKey, fitSeasonDate } from '../../../lib/server/page';
import { requireUser, can } from '../../../lib/server/auth';
import { db, audit, now } from '../../../lib/server/db';
import { loadScope } from '../../../lib/server/programs';
import { programCompare } from '../../../lib/engine/programs';
import { directorReport, mdToHtml } from '../../../lib/engine/report';
import { listGuides, listActions, getReportNotes } from '../../../lib/server/guides';
import { periodStart, todayKST, UNIT_WORDS, BASE_SEASON } from '../../../lib/engine/dates';
import { PeriodPicker } from '../../../components/Ui';
import { revalidatePath } from 'next/cache';

async function saveNotes(fd: FormData) {
  'use server';
  const u = await requireUser('meeting');
  const ws = String(fd.get('week') ?? ''); if (!/^(Y2\||S\d{4}\|)?(P\d+\|)?([DM]:)?\d{4}-\d{2}-\d{2}$/.test(ws)) return;
  const t = (k: string) => String(fd.get(k) ?? '').trim().slice(0, 6000);
  const d = await db();
  await d.run('DELETE FROM report_notes WHERE team_id = ? AND week_start = ?', u.teamId, ws);
  await d.run('INSERT INTO report_notes (team_id, week_start, highlights, improvements, plans, updated_by, updated_at) VALUES (?,?,?,?,?,?,?)', u.teamId, ws, t('highlights'), t('improvements'), t('plans'), u.id, now());
  await audit(u.teamId, u.id, 'report_notes', { ws });
  revalidatePath('/report');
}

export default async function Report({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser('view_evidence');
  const sp = await searchParams;
  const pp = pickPeriod(sp), unit = pp.unit;
  const { ctx, full, program, programs, prev, season, compare, years } = await loadScope(u.teamId);
  const date = fitSeasonDate(pp.date, season, sp);
  const start = periodStart(unit, date);
  const ws = (compare ? 'Y2|' : season !== BASE_SEASON ? `S${season}|` : '') + noteKey(unit, start, program?.id ?? null);
  const [guides, actions, notes] = await Promise.all([listGuides(u.teamId, program?.id ?? null), listActions(u.teamId), getReportNotes(u.teamId, ws)]);
  const r = directorReport(ctx, date, guides, true, notes, actions.map(a => ({ title: String(a.title), owner: a.owner as string, due: a.due as string, status: String(a.status) })), todayKST(), unit,
    { scopeName: `${compare ? years.map(y => `${y.season} 모집`).join(' vs ') : `${season} 모집`} · ${program?.name ?? '전체'}`, programRows: program ? undefined : programCompare(full, programs, unit, date), prevCtx: prev ?? undefined, season, years });
  const html = mdToHtml(r.markdown, '보고서');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  const editable = can(u.role, 'meeting');
  return (
    <>
      <div className="row noprint"><h1>{season} 모집{compare ? ` ${years.length}개년 비교` : ''} · {program?.name ?? '전체'} · {UNIT_WORDS[unit].name} 보고서</h1><div className="spacer" /><PeriodPicker unit={unit} date={date} start={start} path="/report" /></div>
      <div className="row noprint" style={{ margin: '8px 0 16px' }}>
        <a className="btn" href={`/api/export?kind=report-html&unit=${unit}&date=${date}`}>HTML 내려받기</a>
        <a className="btn" href={`/api/export?kind=report-md&unit=${unit}&date=${date}`}>Markdown 내려받기</a>
        <a className="btn" href={`/api/export?kind=weekly-csv&unit=${unit}&date=${date}`}>{UNIT_WORDS[unit].name} 수치 CSV</a>
        <a className="btn" href={`/api/export?kind=cumulative-csv`}>누적 CSV</a>
        <span className="note">인쇄(Ctrl+P)하면 메뉴 없이 출력됩니다.</span>
      </div>
      {editable && (
        <details className="card noprint" open={!notes.updatedAt} style={{ marginBottom: 16 }}>
          <summary style={{ fontSize: 14, color: 'var(--text-primary)', fontWeight: 600 }}>팀 코멘트 작성 — 보고서의 주요 실적·개선 필요사항·향후 대응방향에 함께 실립니다{notes.updatedAt ? ` (최종 수정 ${notes.updatedBy} ${notes.updatedAt})` : ''}</summary>
          <form action={saveNotes} className="grid" style={{ marginTop: 12 }}>
            <input type="hidden" name="week" value={ws} />
            <label className="f">주요 실적 코멘트 (예: 설명회 효과로 방문 예약 증가)<textarea name="highlights" rows={3} defaultValue={notes.highlights ?? ''} /></label>
            <div className="grid g2">
              <label className="f">개선 필요사항 (아래 자동 진단을 참고해 확정)<textarea name="improvements" rows={6} defaultValue={notes.improvements ?? ''} placeholder={r.issues.map((x, i) => `${i + 1}. ${x.title} — ${x.detail}`).join('\n')} /></label>
              <label className="f">향후 대응방향<textarea name="plans" rows={6} defaultValue={notes.plans ?? ''} placeholder={r.issues.map((x, i) => `${i + 1}. ${x.action}`).join('\n')} /></label>
            </div>
            <p className="note">비워 두면 자동 진단·제안만 실립니다. 학생·학부모 개인정보는 쓰지 마세요.</p>
            <div><button className="btn primary">코멘트 저장</button></div>
          </form>
        </details>
      )}
      <div className="card report-body" dangerouslySetInnerHTML={{ __html: body }} />
      <style>{`.report-body table{border-collapse:collapse;width:100%;margin:8px 0 16px}.report-body th,.report-body td{border-bottom:1px solid #e5e5e5;padding:6px 8px;text-align:left}.report-body td:not(:first-child){font-variant-numeric:tabular-nums}.report-body h1{font-size:22px}.report-body h2{font-size:17px;margin-top:28px;border-top:2px solid #191919;padding-top:10px}.report-body h3{font-size:14px;margin-top:18px}.report-body .note{color:#666}.report-body li.sub{color:#444;font-size:13px;list-style:circle;margin-left:18px}.report-body ol{padding-left:20px}`}</style>
    </>
  );
}
