import { pageUser, pickDate } from '../../../lib/server/page';
import { requireUser, can } from '../../../lib/server/auth';
import { db, audit, now } from '../../../lib/server/db';
import { weekly, followUps } from '../../../lib/engine/analyze';
import { intentsInRange, INTENTS } from '../../../lib/engine/intents';
import { listGuides, listActions, listMeetings } from '../../../lib/server/guides';
import { loadScope, currentProgram } from '../../../lib/server/programs';
import { todayKST } from '../../../lib/engine/dates';
import { ACT_LABEL } from '../../../lib/engine/normalize';
import { revalidatePath } from 'next/cache';
import { WeekPicker } from '../../../components/Ui';

const s = (fd: FormData, k: string, max = 4000) => String(fd.get(k) ?? '').trim().slice(0, max);
async function addMeeting(fd: FormData) {
  'use server'; const u = await requireUser('meeting');
  await (await db()).run('INSERT INTO meetings (team_id, date, title, attendees, notes, week_start, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', u.teamId, s(fd, 'date', 10) || todayKST(), s(fd, 'title', 200) || '상담팀 주간 회의', s(fd, 'attendees', 300), s(fd, 'notes', 8000), s(fd, 'week', 10), u.id, now());
  audit(u.teamId, u.id, 'meeting_add'); revalidatePath('/meeting'); revalidatePath('/report');
}
async function saveGuide(fd: FormData) {
  'use server'; const u = await requireUser('meeting');
  const concept = s(fd, 'concept', 60), q = s(fd, 'question', 300), a = s(fd, 'answer'), checks = s(fd, 'checks', 500);
  if (!concept || !q || !a) return;
  // 반을 골라 둔 상태면 그 반 전용 문구, 전체면 공통 문구로 저장
  const prog = s(fd, 'scope') === 'program' ? await currentProgram(u.teamId) : null;
  const d = await db();
  if (prog) await d.run('DELETE FROM guides WHERE team_id = ? AND concept = ? AND program_id = ?', u.teamId, concept, prog.id);
  else await d.run('DELETE FROM guides WHERE team_id = ? AND concept = ? AND program_id IS NULL', u.teamId, concept);
  await d.run('INSERT INTO guides (team_id, concept, question, answer, checks, program_id, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?)', u.teamId, concept, q, a, checks, prog?.id ?? null, u.id, now());
  await audit(u.teamId, u.id, 'guide_save', { concept, program: prog?.name ?? '공통' }); revalidatePath('/meeting'); revalidatePath('/report');
}
async function dropProgramGuide(fd: FormData) {
  'use server'; const u = await requireUser('meeting');
  const prog = await currentProgram(u.teamId); const concept = s(fd, 'concept', 60);
  if (!prog || !concept) return;
  await (await db()).run('DELETE FROM guides WHERE team_id = ? AND concept = ? AND program_id = ?', u.teamId, concept, prog.id);
  await audit(u.teamId, u.id, 'guide_drop_program', { concept, program: prog.name }); revalidatePath('/meeting'); revalidatePath('/report');
}
async function addAction(fd: FormData) {
  'use server'; const u = await requireUser('meeting');
  const t = s(fd, 'title', 300); if (!t) return;
  await (await db()).run('INSERT INTO actions (team_id, meeting_id, title, owner, due, created_by, updated_at) VALUES (?,?,?,?,?,?,?)', u.teamId, Number(fd.get('meeting_id')) || null, t, s(fd, 'owner', 60), s(fd, 'due', 10) || null, u.id, now());
  audit(u.teamId, u.id, 'action_add'); revalidatePath('/meeting');
}
async function setActionStatus(fd: FormData) {
  'use server'; const u = await requireUser('meeting');
  const st = s(fd, 'status'); if (!['todo', 'doing', 'done'].includes(st)) return;
  await (await db()).run("UPDATE actions SET status = ?, updated_at = ? WHERE id = ? AND team_id = ?", st, now(), Number(fd.get('id')), u.teamId);
  revalidatePath('/meeting');
}

export default async function Meeting({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser('meeting');
  const date = pickDate((await searchParams).week);
  const { ctx, program } = await loadScope(u.teamId);
  const w = weekly(ctx, date);
  const guides = await listGuides(u.teamId, program?.id ?? null), actions = await listActions(u.teamId), meetings = await listMeetings(u.teamId);
  const fu = can(u.role, 'view_customers') ? followUps(ctx, todayKST()).slice(0, 25) : [];
  const intents = intentsInRange(ctx, w.weekStart, w.weekEnd, guides);
  const agenda = [
    `[${w.label}] 신규 문의 ${w.current.newInquiries}명(지난주 ${w.previous.newInquiries}) · 방문 ${w.current.visited} · 등록 ${w.current.registered} · 환불 ${w.current.refunded}`,
    `많이 물은 주제: ${w.insights.questionConcepts.slice(0, 4).map(q => `${q.label} ${q.customers}명${q.gap ? '(안내 부족)' : ''}`).join(', ') || '없음'}`,
    `보류 사유: ${w.insights.holdReasons.map(h => `${h.key} ${h.customers}`).join(', ') || '없음'} / 비교 언급: ${w.insights.competitors.map(h => h.key).join(', ') || '없음'}`,
  ].join('\n');
  return (
    <>
      <div className="row"><div><h1>상담팀 회의 · 다음 상담 응대 가이드{program ? ` — ${program.name}` : ""}</h1><p className="sub">{w.label} 데이터로 회의 안건을 만들고, 답변 가이드와 실행과제를 기록합니다.</p></div><div className="spacer" /><WeekPicker value={date} path="/meeting" /></div>
      <div className="grid g2">
        <div className="card"><h2>회의 기록 추가</h2>
          <form action={addMeeting} className="grid">
            <input type="hidden" name="week" value={w.weekStart} />
            <div className="row"><label className="f">회의일<input type="date" name="date" defaultValue={todayKST()} /></label><label className="f" style={{ flex: 1 }}>제목<input name="title" defaultValue={`상담팀 주간 회의 ${w.label}`} /></label></div>
            <label className="f">참석자(직원)<input name="attendees" /></label>
            <label className="f">안건·결정 사항 (학생·학부모 개인정보는 쓰지 마세요)<textarea name="notes" rows={7} defaultValue={agenda + '\n\n결정 사항:\n- '} /></label>
            <button className="btn primary">회의 저장</button>
          </form></div>
        <div className="card"><h2>실행과제</h2>
          <form action={addAction} className="row" style={{ marginBottom: 10 }}>
            <input name="title" placeholder="과제" style={{ flex: 1, minWidth: 160 }} required /><input name="owner" placeholder="담당" size={6} /><input type="date" name="due" />
            <select name="meeting_id"><option value="">회의 연결 없음</option>{meetings.map(m => <option key={String(m.id)} value={String(m.id)}>{String(m.date)} {String(m.title).slice(0, 18)}</option>)}</select>
            <button className="btn">추가</button></form>
          <table className="t"><tbody>{actions.map(a => (
            <tr key={String(a.id)}><td style={{ textDecoration: a.status === 'done' ? 'line-through' : undefined }}>{String(a.title)}<div className="note">{a.meeting_title ? String(a.meeting_title) : ''}</div></td><td>{a.owner ? String(a.owner) : ''}</td><td>{a.due ? String(a.due) : ''}</td>
              <td><form action={setActionStatus} className="row"><input type="hidden" name="id" value={String(a.id)} />
                {(['todo', 'doing', 'done'] as const).map(st => <button key={st} name="status" value={st} className={`btn ${a.status === st ? 'primary' : ''}`} style={{ padding: '2px 8px' }}>{{ todo: '할 일', doing: '진행', done: '완료' }[st]}</button>)}</form></td></tr>))}</tbody></table>
          {!actions.length && <p className="note">아직 없음</p>}
          <p><a className="btn" href="/api/export?kind=actions-csv">실행과제 CSV</a></p></div>
      </div>

      <div className="card section"><div className="row"><h2 style={{ margin: 0 }}>다음 주 상담팀 권장 응대 가이드 — {program?.name ?? '전체'}</h2><div className="spacer" /><a className="btn" href={`/api/export?kind=guides-md&week=${w.weekStart}`}>가이드 내려받기</a></div>
        <p className="note">{w.label} 상담 기록에서 많이 나온 고객 질문·고민 유형 순서입니다. 문구를 고쳐 저장하면 팀 확정 문구로 바뀌어 보고서 3번과 다음 주 가이드에 그대로 실립니다. {program ? `지금은 ${program.name}을 보고 있어 저장하면 이 반 전용 문구가 됩니다(다른 반에는 공통 문구가 그대로 쓰입니다). 수업료·개강일처럼 반마다 다른 내용만 전용 문구로 두세요.` : '지금은 전체를 보고 있어 저장하면 모든 반의 공통 문구가 됩니다. 반 전용 문구는 위쪽에서 모집반을 고른 뒤 저장하세요.'} [확인: …] 부분은 학원 운영 정보로 채워 주세요.</p>
        {!intents.length && <p className="note">이번 주 상담 기록에서 찾은 유형이 없습니다.</p>}
        <div className="grid g2">{intents.map((it, i) => (
          <form key={it.id} action={saveGuide} className="card grid" style={{ padding: 12 }}>
            <div className="row"><b>Q{i + 1}. {it.label}</b><span className="tag">이번 주 {it.customers}명</span><span className="tag">지난주 {it.prevCustomers}명</span>{(() => { const g = guides.find(x => x.concept === `intent:${it.id}`); return !g ? <span className="tag warn">기본 문구</span> : g.program_id ? <span className="tag good">{program?.name} 전용 문구</span> : <span className="tag good">공통 문구</span>; })()}</div>
            {it.phrasings.length > 0 && <p className="ev">실제 표현: {it.phrasings.map(p => `“${p}”`).join(' · ')}</p>}
            <input type="hidden" name="concept" value={`intent:${it.id}`} />
            <input type="hidden" name="scope" value={program ? 'program' : 'common'} />
            <label className="f">고객 질문<input name="question" defaultValue={it.question} /></label>
            <label className="f">권장 응대<textarea name="answer" rows={5} defaultValue={it.answer} /></label>
            <label className="f">추가 확인<input name="checks" defaultValue={it.checks} /></label>
            <div className="row"><button className="btn">{program ? `${program.name} 전용으로 저장` : (it.teamEdited ? '공통 문구 저장' : '공통 문구로 확정')}</button>
              {program && guides.find(x => x.concept === `intent:${it.id}`)?.program_id ? <button className="btn" formAction={dropProgramGuide}>전용 문구 지우고 공통 문구 쓰기</button> : null}</div>
          </form>))}
        </div>
      </div>
      <details className="card section" id="all-guides">
        <summary style={{ fontSize: 14, color: 'var(--text-primary)', fontWeight: 600 }}>응대 문구 관리 — 모든 유형 {INTENTS.length}개 (이번 주에 안 나온 유형도 미리 확정)</summary>
        <p className="note">여기서 확정한 문구는 이 앱의 비공개 데이터베이스에만 저장되고, 유형이 나온 주의 보고서와 가이드에 실립니다. 수강료·장학·일정처럼 바뀌는 정보는 바뀔 때마다 고쳐 주세요.</p>
        <div className="grid g2">{INTENTS.map(it => { const g = guides.find(x => x.concept === `intent:${it.id}`); return (
          <form key={it.id} action={saveGuide} className="card grid" style={{ padding: 12 }} data-intent={it.id}>
            <div className="row"><b>{it.label}</b>{!g ? <span className="tag warn">기본 문구</span> : g.program_id ? <span className="tag good">{program?.name} 전용 · {g.updated_at}</span> : <span className="tag good">공통 · {g.updated_at}</span>}</div>
            <input type="hidden" name="concept" value={`intent:${it.id}`} />
            <input type="hidden" name="scope" value={program ? 'program' : 'common'} />
            <label className="f">고객 질문<input name="question" defaultValue={g?.question ?? it.question} /></label>
            <label className="f">권장 응대<textarea name="answer" rows={5} defaultValue={g?.answer ?? it.answer} /></label>
            <label className="f">추가 확인<input name="checks" defaultValue={g?.checks ?? it.checks} /></label>
            <div className="row"><button className="btn">{program ? `${program.name} 전용으로 저장` : (g ? '공통 문구 저장' : '공통 문구로 확정')}</button>
              {program && g?.program_id ? <button className="btn" formAction={dropProgramGuide}>전용 문구 지우고 공통 문구 쓰기</button> : null}</div>
          </form>); })}</div>
      </details>

      {can(u.role, 'view_customers') && <div className="card section"><div className="row"><h2 style={{ margin: 0 }}>다음 상담 대상</h2><div className="spacer" /><a className="btn" href="/api/export?kind=followups-csv">CSV</a></div>
        <p className="note">재컨택 금지 제외 · 재컨택 예정일이 지났거나 3일 안인 고객이 먼저, 그다음 미등록 중 7일 이상 연락 없음·보류·방문예약. 가명 ID와 ‘업로드#/데이터 행’으로 원본 상담일지에서 찾으세요.</p>
        <table className="t"><thead><tr><th>가명 ID</th><th>현재 상태</th><th>재컨택</th><th>재컨택 예정일</th><th>최근 활동</th><th className="n">경과일</th><th>경로</th></tr></thead>
          <tbody>{fu.map(c => <tr key={c.id}><td><a href={`/customers/${c.id}`}>{c.pseudo}</a></td><td>{c.currentStatusRaw || ACT_LABEL[c.currentStatus]}</td><td>{c.round ? `${c.round}회 · 마지막 ${c.lastRecontact?.outcome ?? ''}` : '-'}</td><td>{c.nextContactDate ?? '-'} {c.due === 'overdue' ? <span className="tag bad">지남</span> : c.due === 'soon' ? <span className="tag warn">임박</span> : null}</td><td>{c.lastActivityDate ?? '불명'}</td><td className="n">{c.idleDays ?? '불명'}</td><td>{c.channel || '불명'}</td></tr>)}</tbody></table></div>}

      <div className="card section"><h2>회의 기록</h2>
        {meetings.map(m => <details key={String(m.id)}><summary>{String(m.date)} · {String(m.title)}</summary><p className="note">참석: {String(m.attendees ?? '')}</p><pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>{String(m.notes ?? '')}</pre></details>)}
        {!meetings.length && <p className="note">아직 없음</p>}</div>
    </>
  );
}
