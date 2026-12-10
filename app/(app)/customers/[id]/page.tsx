import { pageUser } from '../../../../lib/server/page';
import { requireUser, can } from '../../../../lib/server/auth';
import { db, audit } from '../../../../lib/server/db';
import { setStatusManual, clearDnc, statusHistory } from '../../../../lib/server/store';
import { ACT_LABEL, ActType, statusType } from '../../../../lib/engine/normalize';
import { todayKST } from '../../../../lib/engine/dates';
import { listPrograms } from '../../../../lib/server/programs';
import { revalidatePath } from 'next/cache';
import { redirect, notFound } from 'next/navigation';

const ROLE: Record<string, string> = { question: '고객 질문', guidance: '상담원 안내', event: '이벤트', note: '메모' };

async function changeStatus(fd: FormData) {
  'use server'; const u = await requireUser('change_status');
  const id = Number(fd.get('id')); const raw = String(fd.get('status') ?? '').slice(0, 30); const reason = String(fd.get('reason') ?? '').slice(0, 300);
  const t = /금지/.test(raw) ? 'dnc' : statusType(raw);
  try { await setStatusManual(u.teamId, id, u.id, t as ActType, raw, reason); }
  catch (e) { redirect(`/customers/${id}?e=${encodeURIComponent((e as Error).message)}`); }
  revalidatePath(`/customers/${id}`);
}
async function unDnc(fd: FormData) {
  'use server'; const u = await requireUser('clear_dnc');
  const id = Number(fd.get('id'));
  try { clearDnc(u.teamId, id, u.id, String(fd.get('reason') ?? '')); } catch (e) { redirect(`/customers/${id}?e=${encodeURIComponent((e as Error).message)}`); }
  revalidatePath(`/customers/${id}`);
}

export default async function CustomerDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string }> }) {
  const u = await pageUser('view_customers');
  const id = Number((await params).id); const { e } = await searchParams;
  const c = await (await db()).get('SELECT * FROM customers WHERE id = ? AND team_id = ?', id, u.teamId) as Record<string, string | number | null> | undefined;
  if (!c) notFound();
  const acts = await (await db()).all('SELECT a.date, a.type, a.staff, a.source, a.text, a.segments_json, a.upload_id, COALESCE(a.program_id, up.program_id) AS program_id FROM activities a LEFT JOIN uploads up ON up.id = a.upload_id WHERE a.customer_id = ? AND a.team_id = ? ORDER BY a.date IS NULL, a.date, a.id', id, u.teamId) as Record<string, string | number | null>[];
  const names = new Map((await listPrograms(u.teamId, true)).map(p => [p.id, p.name]));
  const pn = (v: unknown) => (v == null ? '반 미지정' : names.get(Number(v)) ?? '숨긴 반');
  const moves = await (await db()).all('SELECT from_program, to_program, at_date, upload_id FROM program_moves WHERE customer_id = ? AND team_id = ? ORDER BY id', id, u.teamId) as Record<string, string | number | null>[];
  const hist = await statusHistory(u.teamId, id);
  return (
    <>
      <h1>{String(c.pseudo)} {c.dnc ? <span className="tag bad">재컨택 금지 · 재컨택 보호</span> : null}</h1>
      <p className="sub">최초 문의일 {c.first_inquiry_date ?? '불명'}{c.first_inquiry_estimated ? '(추정)' : ''} · 최근 활동일 {c.last_activity_date ?? '불명'} · 현재 상태 {String(c.current_status_raw || ACT_LABEL[c.current_status as ActType])} · 재컨택 예정일 {c.next_contact_date ?? '-'} · 경로 {c.channel || '불명'} · 원본 #{c.last_upload_id}/{c.last_row}행</p>
      {e && <p className="alert err">{e}</p>}
      {c.dnc ? <p className="alert">이 고객은 재컨택 금지 상태입니다. 업로드로 상태가 바뀌어도 자동 해제되지 않고, 다음 상담 대상·내보내기에서 제외됩니다.</p> : null}
      <div className="grid g2">
        <div className="card"><h2>상담 기록 (활동일 순)</h2>
          {acts.map((a, i) => <div key={i} className="ev" style={{ marginBottom: 8 }}><b>{a.date ?? '날짜 불명'}</b> · {a.staff || '—'} · <span className="tag">{ACT_LABEL[a.type as ActType]}</span> <span className="tag">{pn(a.program_id)}</span> <span className="note">업로드#{a.upload_id}</span>
            <div>{(JSON.parse(String(a.segments_json ?? '[]')) as { text: string; role: string }[]).map((s, j) => <div key={j}><span className="note">{ROLE[s.role]}</span> {s.text}</div>)}</div></div>)}</div>
        <div className="grid">
          <div className="card"><h2>모집반</h2><p>현재 반: <b>{pn(c.program_id)}</b>{c.first_program_id && c.first_program_id !== c.program_id ? <> · 처음 반: {pn(c.first_program_id)}</> : null}</p>
            {moves.length ? <table className="t"><thead><tr><th>확인일</th><th>이동</th><th>업로드</th></tr></thead><tbody>{moves.map((m, i) => <tr key={i}><td>{String(m.at_date ?? '')}</td><td>{pn(m.from_program)} → {pn(m.to_program)}</td><td className="note">#{m.upload_id}</td></tr>)}</tbody></table> : <p className="note">반 이동 기록 없음</p>}
            <p className="note">확인일은 다른 반 시트에서 이 고객 행이 처음 올라온 업로드의 기준일입니다.</p></div>
          <div className="card"><h2>상태 변경 이력</h2>
            <table className="t"><thead><tr><th>일자</th><th>변경</th><th>주체</th><th>사유</th></tr></thead>
              <tbody>{hist.map((h, i) => <tr key={i}><td>{String(h.at_date ?? '')}</td><td>{ACT_LABEL[h.from_status as ActType] ?? String(h.from_status)} → {String(h.raw ?? h.to_status)} {h.blocked ? <span className="tag bad">차단됨</span> : null}</td><td className="note">{String(h.changed_by)}</td><td className="note">{String(h.reason ?? '')}</td></tr>)}</tbody></table></div>
          {can(u.role, 'change_status') && !c.dnc && <form action={changeStatus} className="card grid"><h2>상태 직접 변경</h2><input type="hidden" name="id" value={id} />
            <select name="status">{['상담중', '부재', '보류', '방문예약', '방문', '접수', '등록', '환불', '재컨택금지'].map(s => <option key={s}>{s}</option>)}</select>
            <input name="reason" placeholder="사유(선택, 개인정보 쓰지 않기)" /><button className="btn">변경 기록</button></form>}
          {can(u.role, 'clear_dnc') && c.dnc ? <form action={unDnc} className="card grid"><h2>재컨택 금지 해제 (관리자)</h2><input type="hidden" name="id" value={id} />
            <input name="reason" placeholder="해제 사유 (예: 학부모 본인 재문의 확인)" required minLength={5} /><button className="btn danger">해제</button></form> : null}
        </div>
      </div>
    </>
  );
}
