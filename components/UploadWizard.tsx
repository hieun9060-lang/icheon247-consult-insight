'use client';
import { useState } from 'react';
import { FIELDS, FieldKey, PII_FIELDS } from '../lib/engine/fields';

function mergeReports(reps: Report[], sheets: Sheets, skipped?: string[]): Report {
  const num = (k: string) => reps.reduce((a, r) => a + Number((r as unknown as Record<string, number>)[k] ?? 0), 0);
  const base = reps[0] as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(base)) if (typeof v === 'number' && k !== 'uploadId') out[k] = num(k);
  const tag = (i: number) => `[${sheets[i]?.sheet}] `;
  out.warnings = reps.flatMap((r, i) => ((r as unknown as { warnings?: { msg: string }[] }).warnings ?? []).map(w => ({ ...w, msg: tag(i) + w.msg })));
  const vs = reps.map(r => (r as unknown as { verification: { ok: boolean; checks: { name: string }[] } }).verification);
  out.verification = { ok: vs.every(v => v.ok), checks: vs.flatMap((v, i) => v.checks.map(c => ({ ...c, name: tag(i) + c.name }))) };
  out.sheets = sheets; out.skippedSheets = skipped;
  out.programName = String(base.programName ?? '').replace(/\(.*\)$/, `(${sheets.map(x => x.program).join('·')})`);
  return out as unknown as Report;
}
type Sheets = { sheet: string; program: string; rows: number }[];
type Preview = { sheets?: Sheets; skippedSheets?: string[]; rows: number; width: number; method: string; mapping: FieldKey[]; preview: string[][]; header: string[] | null; skipped: number; warnings: Record<string, number>; source: string;
  sample: { firstInquiryDate: string | null; estimated: boolean; status: string; activities: { date: string | null; type: string; staff: string; segments: { text: string; role: string }[] }[] } | null; dates: { future: number; undated: number } };
type Report = { uploadId: number; rowsRead: number; rowsSkipped: number; customersNew: number; customersUpdated: number; duplicateRowsMerged: number; activitiesInserted: number; activitiesDuplicate: number;
  statusChanges: number; dncBlocked: number; dncNew: number; piiColumnsDropped: string[]; ignoredColumns: number; maskedInText: number; warnings: { row: number; msg: string }[];
  verification: { ok: boolean; checks: { name: string; expected: number; actual: number; ok: boolean }[] }; programName?: string; programMovesIn?: number; programMovesBack?: number; activitiesAdopted?: number; autoSplit?: Record<string, number>; seasonSplit?: Record<string, number>; seasonMoved?: number; regCodeRows?: number; sheets?: Sheets; skippedSheets?: string[] };
const ROLE: Record<string, string> = { question: '고객 질문', guidance: '상담원 안내', event: '이벤트', note: '메모' };
const TYPE: Record<string, string> = { inquiry: '최초 문의', note: '상담', no_answer: '부재', visit_booked: '방문 예약', visited: '방문 완료', applied: '접수', registered: '등록', refunded: '환불', hold: '보류', recontact: '재컨택', dnc: '재컨택 금지', other: '기타' };
const METHOD: Record<string, string> = { master: '학원 마스터 상담 시트 열 이름으로 인식', preset: '이천247 상담일지(21열) 형식으로 인식', header: '첫 행 제목으로 인식', content: '내용 패턴으로 추정', manual: '직접 지정' };

export function UploadWizard({ today, programs, defaultProgram, seasons, defaultSeason }: { today: string; programs: { id: number; name: string }[]; defaultProgram: number | null; seasons: number[]; defaultSeason: number }) {
  const [prog, setProg] = useState<number>(-3);
  const [season, setSeason] = useState<number>(defaultSeason);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [ref, setRef] = useState(today);
  const [pv, setPv] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<FieldKey[]>([]);
  const [rep, setRep] = useState<Report | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');

  const post = async (mode: 'preview' | 'commit', m?: FieldKey[], sheet?: string) => {
    const fd = new FormData();
    fd.set('mode', mode); fd.set('ref', ref); fd.set('program', String(prog)); fd.set('season', String(season));
    if (file) fd.set('file', file); else fd.set('text', text);
    if (m) fd.set('mapping', JSON.stringify(m));
    if (sheet) fd.set('sheet', sheet);
    const r = await fetch('/api/upload', { method: 'POST', body: fd });
    const body = await r.text();
    let j: { ok?: boolean; error?: string; report?: Report } & Record<string, unknown>;
    try { j = JSON.parse(body); } catch {
      throw new Error(r.status === 504 || /timeout|time.?out/i.test(body) ? '서버 처리 시간이 초과되었습니다. 잠시 뒤 다시 올려 주세요(이미 저장된 시트는 다시 올려도 두 번 쌓이지 않습니다).'
        : r.status === 413 ? '파일이 너무 큽니다(4MB 이하).' : `서버 오류(${r.status})가 났습니다. 잠시 뒤 다시 올려 주세요.`);
    }
    if (!j.ok) throw new Error(j.error);
    return j;
  };
  const send = async (mode: 'preview' | 'commit', m?: FieldKey[]) => {
    setBusy(true); setErr(''); setProgress('');
    try {
      if (mode === 'preview') { const j = await post('preview', m); setPv(j as unknown as Preview); setMapping((j as unknown as Preview).mapping); setRep(null); }
      else if (prog === -3 && pv?.sheets?.length) {
        // 마감보고 파일: 시트마다 따로 저장(한 번에 오래 걸리지 않게)
        const reps: Report[] = [];
        for (const [i, sh] of pv.sheets.entries()) {
          setProgress(`${sh.sheet} 저장 중… (${i + 1}/${pv.sheets.length})`);
          try { reps.push((await post('commit', m, sh.sheet)).report!); }
          catch (e) { throw new Error(`${reps.length ? `${reps.map((_, k) => pv.sheets![k].sheet).join(', ')} 시트는 저장했습니다. ` : ''}${sh.sheet} 시트에서 멈췄습니다: ${e instanceof Error ? e.message : '오류'}`); }
        }
        setRep(mergeReports(reps, pv.sheets, pv.skippedSheets)); setPv(null); setFile(null); setText('');
      } else { const j = await post('commit', m); setRep(j.report!); setPv(null); setFile(null); setText(''); }
    } catch (e) { setErr(e instanceof Error ? e.message : '오류'); }
    setBusy(false); setProgress('');
  };

  return (
    <div className="grid">
      {!pv && !rep && (
        <div className="card grid">
          <h2>1. 자료 넣기</h2>
          <div className="row" style={{ gap: 12 }}>
          <label className="f">모집 연도 (상담일이 속한 모집 기간)<select value={season} onChange={e => setSeason(Number(e.target.value))}>
            {seasons.map(s => <option key={s} value={s}>{s} 모집 ({s - 2}.11 ~ {s - 1}.10){s === defaultSeason ? ' — 올해' : ''}</option>)}
            <option value={0}>여러 모집 연도가 한 시트에 — 날짜 기준 자동 나누기(등록한 고객은 등록일, 아니면 상담일)</option></select></label>
          <label className="f">모집반 (필수 — 이 파일이 어느 반 상담 시트인지)<select value={prog} onChange={e => setProg(Number(e.target.value))} required>
            <option value={-3}>마감보고 파일 그대로 — 시트 이름으로 반 자동(프리조기·재수조기·재수정규)</option>
            <option value={0}>— 한 반 시트만 올릴 때: 모집반 선택 —</option>{programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value={-2}>여러 반이 한 시트에 — 개강일 기준 자동 나누기(등록한 고객은 등록일, 아니면 상담일)</option>
            <option value={-1}>여러 반이 섞인 파일(반 미지정 — 전체 화면에만 반영)</option></select></label>
          </div>
          <div className="row">
            <label className="f">파일 (마감보고 XLSB · XLSX · CSV, 4MB 이하)<input type="file" accept=".xlsb,.xlsx,.xls,.csv,.tsv,.txt" onChange={e => { setFile(e.target.files?.[0] ?? null); }} /></label>
            <label className="f">기준일 (연도 없는 “12/5” 날짜 해석 기준 — 보통 자료를 뽑은 날)<input type="date" value={ref} onChange={e => setRef(e.target.value)} /></label>
          </div>
          <label className="f">또는 엑셀에서 행을 복사해 그대로 붙여넣기 (제목 행 없어도 됨)
            <textarea rows={6} value={text} onChange={e => setText(e.target.value)} placeholder="상담일지 행을 붙여넣으세요" disabled={!!file} /></label>
          <p className="note">원본은 서버 메모리에서만 읽고 저장하지 않습니다. 이름·연락처·생년월일·학교는 저장 전에 제거되고, 연락처는 중복 고객 판별용 암호화 해시로만 남습니다.</p>
          <div><button className="btn primary" disabled={busy || !prog || (!file && !text.trim())} onClick={() => send('preview')}>{busy ? '읽는 중…' : '미리보기'}</button></div>
        </div>
      )}
      {err && <p className="alert err">{err}</p>}
      {pv && (
        <div className="card grid">
          <div className="row"><h2 style={{ margin: 0 }}>2. 컬럼 매핑 확인</h2><span className="tag good">{season === 0 ? '모집 연도 자동' : `${season} 모집`} · {prog === -3 ? '마감보고 파일(시트별 반)' : prog === -1 ? '반 미지정' : prog === -2 ? '개강일 기준 자동 나누기' : programs.find(p => p.id === prog)?.name}</span><span className="tag">{METHOD[pv.method] ?? pv.method}</span><span className="tag">{pv.rows}행 · {pv.width}열</span><div className="spacer" />
            <button className="btn" onClick={() => setPv(null)}>처음으로</button></div>
          {pv.sheets && <p className="alert ok">읽을 상담 시트: {pv.sheets.map(x => `${x.sheet} → ${x.program} ${x.rows}행`).join(' · ')}{pv.skippedSheets?.length ? ` (읽지 않는 시트: ${pv.skippedSheets.join(', ')})` : ''}. 아래 매핑은 첫 시트 기준이며 모든 상담 시트에 똑같이 적용됩니다.</p>}
          <p className="note">각 열이 무엇인지 확인하세요. <span className="pii">개인정보</span> 표시 열은 저장되지 않습니다. 모르는 열은 ‘사용 안 함’으로 두면 버려집니다. 미리보기 값은 가려진 상태입니다.</p>
          <div className="mapping"><table className="t"><thead><tr>{mapping.map((m, i) => (
            <th key={i}><div className="note">{pv.header?.[i] ?? `${i + 1}열`}</div>
              <select value={m} onChange={e => { const n = [...mapping]; n[i] = e.target.value as FieldKey; setMapping(n); }}>
                {FIELDS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</select>
              {PII_FIELDS.has(m) && <div className="pii">개인정보 · 저장 안 함</div>}</th>))}</tr></thead>
            <tbody>{pv.preview.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}><div className="cell">{c}</div></td>)}</tr>)}</tbody></table></div>
          <div className="grid g2">
            <div><h3>첫 행 해석 결과</h3>
              {pv.sample ? <>
                <p className="note">최초 문의일 {pv.sample.firstInquiryDate ?? '불명'}{pv.sample.estimated ? ' (첫 기록일로 추정)' : ''} · 상태 “{pv.sample.status || '없음'}”</p>
                {pv.sample.activities.map((a, i) => <div key={i} className="ev"><b>{a.date ?? '날짜 불명'}</b> {a.staff} [{TYPE[a.type] ?? a.type}] {a.segments.map(s => `${ROLE[s.role]}: ${s.text}`).join(' | ')}</div>)}
              </> : <p className="note">없음</p>}</div>
            <div><h3>확인할 점</h3>
              <ul className="note">
                <li>건너뛸 행(식별 정보 없음): {pv.skipped}</li>
                <li>기준일 이후 날짜: {pv.dates.future}건 — 많다면 기준일을 조정하세요</li>
                <li>날짜 없는 기록: {pv.dates.undated}건</li>
                {Object.entries(pv.warnings).slice(0, 8).map(([k, n]) => <li key={k}>{k}: {n}건</li>)}
              </ul></div>
          </div>
          <div className="row"><button className="btn" disabled={busy} onClick={() => send('preview', mapping)}>매핑 바꾼 대로 다시 미리보기</button>
            <button className="btn primary" disabled={busy} onClick={() => send('commit', mapping)}>{busy ? (progress || '저장 중…') : '3. 저장(누적 반영)'}</button></div>
        </div>
      )}
      {rep && (
        <div className="card grid">
          <h2>업로드 결과 #{rep.uploadId} · {rep.programName}</h2>
          <p className={`alert ${rep.verification.ok ? 'ok' : 'err'}`}>{rep.verification.ok ? '계산 검증 통과' : '검증 불일치 — 관리자 확인 필요'}</p>
          <table className="t"><tbody>
            <tr><td>읽은 행 / 건너뛴 행</td><td className="n">{rep.rowsRead} / {rep.rowsSkipped}</td></tr>
            <tr><td>신규 고객 / 기존 고객 갱신 / 파일 내 중복 병합</td><td className="n">{rep.customersNew} / {rep.customersUpdated} / {rep.duplicateRowsMerged}</td></tr>
            <tr><td>새 상담 기록 / 이미 있던 기록(중복 제외)</td><td className="n">{rep.activitiesInserted} / {rep.activitiesDuplicate}</td></tr>
            {rep.sheets && <tr><td>시트별로 저장한 행</td><td className="n">{rep.sheets.map(x => `${x.sheet} → ${x.program} ${x.rows}`).join(' · ')}{rep.skippedSheets?.length ? ` (읽지 않은 시트: ${rep.skippedSheets.join(', ')})` : ''}</td></tr>}
            {rep.seasonSplit && <tr><td>모집 연도별로 나눈 결과(행 수)</td><td className="n">{Object.entries(rep.seasonSplit).sort().map(([k, v]) => `${k} 모집 ${v}`).join(' · ')}{rep.seasonMoved ? ` (예전에 다른 모집 연도로 올라간 고객 ${rep.seasonMoved}명을 옮김)` : ''}</td></tr>}
            {rep.autoSplit && <tr><td>개강일 기준으로 나눈 결과(행 수)</td><td className="n">{Object.entries(rep.autoSplit).map(([k, v]) => `${k} ${v}`).join(' · ')}{rep.regCodeRows != null ? ` (그중 등록번호로 정한 행 ${rep.regCodeRows})` : ''}</td></tr>}
            <tr><td>반 지정 없이 올렸던 기존 상담 기록 중 이 반으로 정리된 건수</td><td className="n">{rep.activitiesAdopted ?? 0}</td></tr>
            <tr><td>다른 반 시트에서 옮겨 온 고객 / 그중 다시 돌아온 고객(확인 필요)</td><td className="n">{rep.programMovesIn ?? 0} / {rep.programMovesBack ?? 0}</td></tr>
            <tr><td>상태 변경 / 신규 재컨택 금지 / 재컨택 금지 보호로 차단된 변경</td><td className="n">{rep.statusChanges} / {rep.dncNew} / {rep.dncBlocked}</td></tr>
            <tr><td>제거한 개인정보 열</td><td>{rep.piiColumnsDropped.join(', ') || '없음'} (+사용 안 함 {rep.ignoredColumns}열)</td></tr>
            <tr><td>본문에서 가린 개인정보</td><td className="n">{rep.maskedInText}곳</td></tr>
          </tbody></table>
          <h3>계산 검증</h3>
          <table className="t"><thead><tr><th>항목</th><th className="n">기대</th><th className="n">실제</th><th></th></tr></thead>
            <tbody>{rep.verification.checks.map(c => <tr key={c.name}><td>{c.name}</td><td className="n">{c.expected}</td><td className="n">{c.actual}</td><td>{c.ok ? <span className="tag good">일치</span> : <span className="tag bad">불일치</span>}</td></tr>)}</tbody></table>
          {rep.warnings.length > 0 && <details><summary>행별 경고 {rep.warnings.length}건</summary>{rep.warnings.slice(0, 100).map((w, i) => <p key={i} className="ev">데이터 {w.row}행: {w.msg}</p>)}</details>}
          <div className="row"><a className="btn primary" href="/dashboard">대시보드 보기</a><button className="btn" onClick={() => setRep(null)}>추가 업로드</button></div>
        </div>
      )}
    </div>
  );
}
