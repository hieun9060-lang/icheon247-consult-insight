import type { yearPeriodCompare, yearCumulativeCompare } from '../lib/engine/seasons';
import { Trend } from './Charts';

const diff = (c: number, p: number) => {
  const d = c - p;
  const arrow = d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : '–';
  const pct = p ? `${d > 0 ? '+' : ''}${Math.round((d / p) * 1000) / 10}%` : c ? '새로 생김' : '–';
  return { arrow, pct };
};
const rate = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '–');

function PairTable({ rows, curH, prevH, first = '지표' }: { rows: { label: string; cur: number; prev: number }[]; curH: string; prevH: string; first?: string }) {
  return (
    <table className="t"><thead><tr><th>{first}</th><th className="num">{curH}</th><th className="num">{prevH}</th><th className="num">증감</th><th className="num">증감률</th></tr></thead>
      <tbody>{rows.map(r => { const x = diff(r.cur, r.prev); return (
        <tr key={r.label}><td>{r.label}</td><td className="num"><b>{r.cur}</b></td><td className="num">{r.prev}</td><td className="num">{x.arrow}</td><td className="num">{x.pct}</td></tr>); })}</tbody></table>
  );
}

/** 기간(일·주·월) 2개년 비교 */
export function YearPeriodCard({ d, curWord, scopeName }: { d: ReturnType<typeof yearPeriodCompare>; curWord: string; scopeName: string }) {
  const cs = d.curSeason, ps = cs - 1;
  const curH = `${cs} 모집 · ${d.label}`, prevH = `${ps} 모집 · ${d.prevLabel}`;
  return (
    <div className="card section" style={{ borderColor: 'var(--series-1)' }}>
      <h2>2개년 비교 — {scopeName} · {curWord}</h2>
      <p className="note">{cs} 모집({cs - 2}.11~{cs - 1}.10)의 {d.label}과 {ps} 모집의 같은 시점({d.prevLabel})을 비교합니다. 일·주별은 요일을 맞춘 364일 전, 월별은 1년 전 같은 달입니다.</p>
      <PairTable rows={d.rows} curH={curH} prevH={prevH} />
      <div className="grid g2 section">
        <div><Trend title="신규 문의 고객 추이" points={d.trend.labels.map((l, i) => ({ label: l, value: d.trend.newCur[i] }))} compare={d.trend.newPrev} legend={[`${cs} 모집`, `${ps} 모집(같은 시점)`]} highlight={d.trend.labels.length - 1} /></div>
        <div><Trend title="등록 고객 추이" points={d.trend.labels.map((l, i) => ({ label: l, value: d.trend.regCur[i] }))} compare={d.trend.regPrev} legend={[`${cs} 모집`, `${ps} 모집(같은 시점)`]} highlight={d.trend.labels.length - 1} /></div>
      </div>
      {d.programRows && <>
        <h3 className="section">모집반별</h3>
        <table className="t"><thead><tr><th>모집반</th><th className="num">신규 문의 {cs}</th><th className="num">{ps}</th><th className="num">방문 {cs}</th><th className="num">{ps}</th><th className="num">등록 {cs}</th><th className="num">{ps}</th><th className="num">등록 증감</th></tr></thead>
          <tbody>{d.programRows.map(r => <tr key={r.name}><td><b>{r.name}</b></td><td className="num"><b>{r.cur.newInquiries}</b></td><td className="num">{r.prev.newInquiries}</td><td className="num"><b>{r.cur.visited}</b></td><td className="num">{r.prev.visited}</td><td className="num"><b>{r.cur.registered}</b></td><td className="num">{r.prev.registered}</td><td className="num">{diff(r.cur.registered, r.prev.registered).arrow}</td></tr>)}</tbody></table>
      </>}
      <div className="grid g2 section">
        <div><h3>고객 질문·고민 유형 (고객 수)</h3>{d.intents.length ? <PairTable first="유형" rows={d.intents.slice(0, 10)} curH={String(cs)} prevH={String(ps)} /> : <p className="note">두 해 모두 없음</p>}</div>
        <div><h3>신규 문의 상담 구분</h3>{d.channels.length ? <PairTable first="상담 구분" rows={d.channels} curH={String(cs)} prevH={String(ps)} /> : <p className="note">두 해 모두 없음</p>}</div>
      </div>
    </div>
  );
}

/** 누적(모집 시작 ~ 같은 날) 2개년 비교 */
export function YearCumulativeCard({ d, curSeason, scopeName }: { d: ReturnType<typeof yearCumulativeCompare>; curSeason: number; scopeName: string }) {
  const cs = curSeason, ps = cs - 1;
  const fc = Object.fromEntries(d.funnel.map(f => [f.key, f])) as Record<string, { cur: number; prev: number }>;
  return (
    <div className="card section" style={{ borderColor: 'var(--series-1)' }}>
      <h2>2개년 누적 비교 — {scopeName}</h2>
      <p className="note">{cs} 모집 시작({cs - 2}-11-01) ~ {d.today} 과 {ps} 모집 시작({ps - 2}-11-01) ~ {d.prevDay} 를 비교합니다(같은 시점까지). 같은 학생도 모집 연도가 다르면 따로 셉니다.</p>
      <PairTable first="단계" rows={d.funnel} curH={`${cs} 모집`} prevH={`${ps} 모집 같은 시점`} />
      <p className="note">문의 대비 등록률: {cs} 모집 {rate(fc.registered.cur, fc.customers.cur)} · {ps} 모집 {rate(fc.registered.prev, fc.customers.prev)} — 방문 완료 대비 등록률: {rate(fc.registered.cur, fc.visited.cur)} · {rate(fc.registered.prev, fc.visited.prev)}</p>
      {d.programRows && <>
        <h3 className="section">모집반별 누적</h3>
        <table className="t"><thead><tr><th>모집반</th><th className="num">문의 {cs}</th><th className="num">{ps}</th><th className="num">방문 {cs}</th><th className="num">{ps}</th><th className="num">등록 {cs}</th><th className="num">{ps}</th><th className="num">등록률 {cs}</th><th className="num">{ps}</th></tr></thead>
          <tbody>{d.programRows.map(r => <tr key={r.name}><td><b>{r.name}</b></td><td className="num"><b>{r.cur.customers}</b></td><td className="num">{r.prev.customers}</td><td className="num"><b>{r.cur.visited}</b></td><td className="num">{r.prev.visited}</td><td className="num"><b>{r.cur.registered}</b></td><td className="num">{r.prev.registered}</td><td className="num">{rate(r.cur.registered, r.cur.customers)}</td><td className="num">{rate(r.prev.registered, r.prev.customers)}</td></tr>)}</tbody></table>
      </>}
      <div className="grid g2 section">
        <div><h3>상담 구분별 (문의 / 등록)</h3>
          <table className="t"><thead><tr><th>상담 구분</th><th className="num">{cs} 문의</th><th className="num">등록</th><th className="num">{ps} 문의</th><th className="num">등록</th></tr></thead>
            <tbody>{d.byChannel.map(r => <tr key={r.label}><td>{r.label}</td><td className="num"><b>{r.cur}</b></td><td className="num">{r.curReg}</td><td className="num">{r.prev}</td><td className="num">{r.prevReg}</td></tr>)}</tbody></table></div>
        <div><h3>재컨택 결과 (건)</h3>{d.recontact.length ? <PairTable first="결과" rows={d.recontact} curH={String(cs)} prevH={String(ps)} /> : <p className="note">두 해 모두 재컨택 기록 없음</p>}
          <p className="note">전년도 시트에 마지막 재컨택 값만 남아 있으면 전년 재컨택 건수는 실제보다 적게 잡힙니다(참고용).</p></div>
      </div>
      <h3 className="section">고객 질문·고민 유형 (누적 고객 수)</h3>
      {d.intents.length ? <PairTable first="유형" rows={d.intents.slice(0, 14)} curH={String(cs)} prevH={String(ps)} /> : <p className="note">두 해 모두 없음</p>}
    </div>
  );
}
