import { pageUser, pickDate } from '../../../lib/server/page';
import { loadCtx } from '../../../lib/server/store';
import { directorReport } from '../../../lib/engine/report';
import { listGuides } from '../../../lib/server/guides';
import { WeekPicker } from '../../../components/Ui';
import { mdToHtml } from '../../../lib/engine/report';

export default async function Report({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser('view_evidence');
  const date = pickDate((await searchParams).week);
  const r = directorReport(await loadCtx(u.teamId), date, await listGuides(u.teamId));
  const html = mdToHtml(r.markdown, '원장 보고서');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  return (
    <>
      <div className="row noprint"><h1>원장 보고서</h1><div className="spacer" /><WeekPicker value={date} path="/report" /></div>
      <div className="row noprint" style={{ margin: '8px 0 16px' }}>
        <a className="btn" href={`/api/export?kind=report-html&week=${date}`}>HTML 내려받기</a>
        <a className="btn" href={`/api/export?kind=report-md&week=${date}`}>Markdown 내려받기</a>
        <a className="btn" href={`/api/export?kind=weekly-csv&week=${date}`}>주차별 수치 CSV</a>
        <a className="btn" href={`/api/export?kind=cumulative-csv`}>누적 경로별 CSV</a>
        <span className="note">인쇄(Ctrl+P)하면 메뉴 없이 출력됩니다.</span>
      </div>
      <div className="card report-body" dangerouslySetInnerHTML={{ __html: body }} />
      <style>{`.report-body table{border-collapse:collapse;width:100%;margin:8px 0 16px}.report-body th,.report-body td{border-bottom:1px solid #e5e5e5;padding:6px 8px;text-align:left}.report-body h1{font-size:22px}.report-body h2{font-size:16px;margin-top:24px;border-top:2px solid #191919;padding-top:10px}.report-body .note{color:#666}.report-body li.sub{color:#555;font-size:12px;list-style:circle;margin-left:18px}`}</style>
    </>
  );
}
