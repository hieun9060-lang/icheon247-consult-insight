'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Res = { ok: boolean; error?: string; saved?: { sheet: string; season: number; program: string; days: number; prevDays: number; cutoff: string | null; note?: string }[]; skipped?: { sheet: string; skipped: string }[]; recruit?: { season: number; days: number }[] };

/** 인원현황 엑셀 업로드(반별 시트의 날짜별 숫자만 읽음) */
export function StatsUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Res | null>(null);
  const router = useRouter();
  async function send() {
    if (!file) return;
    setBusy(true); setRes(null);
    const fd = new FormData(); fd.set('file', file);
    try { const r = await fetch('/api/stats', { method: 'POST', body: fd }); setRes(await r.json()); router.refresh(); }
    catch { setRes({ ok: false, error: '업로드하지 못했습니다' }); }
    finally { setBusy(false); }
  }
  return (
    <div className="card section noprint">
      <h2>인원현황 엑셀 올리기</h2>
      <p className="note">학원 인원현황 파일(예: 이천_2026년_인원현황_날짜.xlsx)이나 학년도별 <b>누적통계현황</b>(구글 시트에서 내려받은 .html 또는 .xlsx)을 그대로 올리면 됩니다. 누적통계현황은 누적 현황 화면의 ‘모집 누적 통계’에 쓰입니다. ‘2028 PRE조기선발반’, ‘2028 재수조기선발반’, ‘2028 재수정규반’처럼 연도와 반이 이름에 있는 시트의 날짜별 상담·등록·취소 숫자와 ‘전년대비’ 숫자, 그리고 ‘이천’ 시트의 해마다 N수반 합계(전체 비교용)를 읽습니다. 윈터스쿨은 읽지 않습니다. 이름·연락처는 없고 숫자만 저장하며, 같은 날짜는 새로 올린 값으로 바뀝니다.</p>
      <div className="row"><input type="file" accept=".xlsx,.html,.htm" onChange={e => setFile(e.target.files?.[0] ?? null)} />
        <button className="btn primary" disabled={!file || busy} onClick={send}>{busy ? '읽는 중…' : '올리기'}</button></div>
      {res && !res.ok && <p className="alert">{res.error}</p>}
      {res?.ok && !!res.recruit?.length && <p className="alert ok">누적통계현황을 읽었습니다: {res.recruit.map(r => `${r.season} 모집 ${r.days}일`).join(' · ')} → 누적 현황의 ‘모집 누적 통계’에 반영</p>}
      {res?.ok && !!res.saved?.length && <>
        <table className="t section"><thead><tr><th>시트</th><th>모집 연도·반</th><th className="num">날짜 수</th><th className="num">전년대비 날짜 수</th><th>자료 기준일</th></tr></thead>
          <tbody>{res.saved!.map(s => <tr key={s.sheet}><td>{s.sheet}</td><td>{s.season ? `${s.season} 모집` : '여러 해'} · {s.program}</td><td className="num">{s.days}</td><td className="num">{s.prevDays}</td><td>{s.cutoff ?? '-'}{s.note ? <div className="note">{s.note}</div> : null}</td></tr>)}</tbody></table>
        {!!res.skipped?.length && <details className="section"><summary className="note">읽지 않은 시트 {res.skipped.length}개</summary>
          <ul className="note">{res.skipped.map(s => <li key={s.sheet}>{s.sheet} — {s.skipped}</li>)}</ul></details>}
      </>}
    </div>
  );
}
