import { pageUser } from '../../../lib/server/page';
import { UploadWizard } from '../../../components/UploadWizard';
import { todayKST, seasonOf, BASE_SEASON } from '../../../lib/engine/dates';
import { db } from '../../../lib/server/db';
import { can } from '../../../lib/server/auth';
import { deleteUpload, deleteAllUploads } from '../../../lib/server/store';
import { revalidatePath } from 'next/cache';
import { requireUser } from '../../../lib/server/auth';
import { listPrograms, currentProgram } from '../../../lib/server/programs';

async function del(fd: FormData) {
  'use server';
  const u = await requireUser('delete_data');
  if (String(fd.get('confirm')) !== '삭제') return;
  await deleteUpload(u.teamId, Number(fd.get('id')), u.id);
  revalidatePath('/upload');
}
async function delAll(fd: FormData) {
  'use server';
  const u = await requireUser('delete_data');
  if (String(fd.get('confirm')) !== '업로드 모두 삭제') return;
  await deleteAllUploads(u.teamId, u.id);
  revalidatePath('/upload');
}
export default async function Upload() {
  const u = await pageUser('upload');
  const programs = await listPrograms(u.teamId), cur = await currentProgram(u.teamId);
  const names = new Map((await listPrograms(u.teamId, true)).map(p => [p.id, p.name]));
  const ups = await (await db()).all(`SELECT up.id, up.program_id, up.season, up.source, up.row_count, up.ref_date, up.created_at, us.name, up.report_json FROM uploads up LEFT JOIN users us ON us.id = up.user_id WHERE up.team_id = ? ORDER BY up.id DESC LIMIT 50`, u.teamId) as Record<string, string>[];
  return (
    <>
      <h1>상담 자료 업로드</h1>
      <p className="sub">학원 <b>마감보고 파일</b>(xlsb·xlsx)을 열 정리 없이 그대로 올립니다. 앱이 상담 시트(프리조기·재수조기·재수정규)만 찾아 시트 이름으로 반을 정하고, 분석에 필요한 열만 읽습니다. 요약·총명단·윈터스쿨·썸머스쿨 시트와 주소·생년월일·학교·건강·성적 열은 읽지 않으며, 이름·연락처는 저장하지 않습니다(같은 고객 묶기용 암호값만). 같은 파일을 매일 다시 올려도 이미 있는 기록은 다시 쌓이지 않습니다.</p>
      {ups.some(x => !x.program_id) && <p className="alert">모집반을 지정하지 않고 올린 업로드가 {ups.filter(x => !x.program_id).length}건 있습니다(모집반 기능 이전 자료). <b>지우지 말고 그대로 두세요.</b> 앞으로 반별 시트를 올리면 그 시트에 들어 있는 고객과 상담 기록이 자동으로 그 반으로 정리됩니다. 어느 반 시트에도 없는 기록만 ‘반 미지정’으로 남아 전체(누적) 화면에 포함됩니다.</p>}
      <UploadWizard today={todayKST()} programs={programs.map(p => ({ id: p.id, name: p.name }))} defaultProgram={cur?.id ?? null} seasons={[seasonOf(todayKST()), seasonOf(todayKST()) - 1, seasonOf(todayKST()) - 2]} defaultSeason={seasonOf(todayKST())} />
      <div className="card section"><h2>업로드 이력</h2>
        <table className="t"><thead><tr><th>#</th><th>모집 연도</th><th>모집반</th><th>일시(UTC)</th><th>올린 사람</th><th>형식</th><th className="n">행</th><th>기준일</th><th>결과</th><th></th></tr></thead>
          <tbody>{ups.map(x => { const r = x.report_json ? JSON.parse(x.report_json) : null; return (
            <tr key={x.id}><td>{x.id}</td><td>{x.season == null ? BASE_SEASON : Number(x.season) === 0 ? '자동' : x.season}</td><td>{x.program_id ? names.get(Number(x.program_id)) ?? '숨긴 반' : <span className="tag warn">미지정</span>}</td><td>{x.created_at}</td><td>{x.name}</td><td>{x.source}</td><td className="n">{x.row_count}</td><td>{x.ref_date}</td>
              <td>{r ? `신규 ${r.customersNew} · 갱신 ${r.customersUpdated} · 기록 +${r.activitiesInserted}${r.programMovesIn ? ` · 다른 반에서 이동 ${r.programMovesIn}` : ''}` : ''} {r && (r.verification.ok ? <span className="tag good">검증 통과</span> : <span className="tag bad">검증 불일치</span>)}</td>
              <td>{can(u.role, 'delete_data') && <form action={del} className="row"><input type="hidden" name="id" value={x.id} /><input name="confirm" placeholder="‘삭제’ 입력" size={7} /><button className="btn danger">이 업로드 삭제</button></form>}</td></tr>); })}</tbody></table>
        <p className="note">업로드를 삭제하면 그 업로드로 생긴 상담 기록이 지워지고, 기록이 남지 않은 고객도 삭제됩니다(재컨택 금지 고객은 보호 목록으로 유지).</p>
        {can(u.role, 'delete_data') && ups.length > 0 && <form action={delAll} className="row section"><input name="confirm" placeholder="‘업로드 모두 삭제’ 입력" size={16} /><button className="btn danger">업로드 모두 삭제(다시 올리기 전)</button>
          <span className="note">모든 업로드를 위와 같은 방식으로 지웁니다. 재컨택 금지 고객, 회의 기록, 응대 문구, 실행과제, 반 개강일, 인원현황은 남습니다.</span></form>}
      </div>
    </>
  );
}
