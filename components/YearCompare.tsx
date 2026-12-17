import type { multiPeriodCompare, multiCumulativeCompare, Row } from '../lib/engine/seasons';
import { Trend } from './Charts';

const arrow = (d: number) => (d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : '–');
const pct = (c: number, p: number) => (p ? `${c - p > 0 ? '+' : ''}${Math.round(((c - p) / p) * 1000) / 10}%` : c ? '새로 생김' : '–');
const rate = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '–');

/** 연도별 표: 올해 | 전년 | 2년 전 … | 전년 대비(증감, 증감률) */
function MultiTable({ rows, heads, first = '지표' }: { rows: Row[] | { label: string; vals: number[] }[]; heads: string[]; first?: string }) {
  return (
    <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>{first}</th>{heads.map((h, i) => <th key={i} className="num">{h}</th>)}<th className="num">전년 대비</th><th className="num">증감률</th></tr></thead>
      <tbody>{rows.map(r => (
        <tr key={r.label}><td>{r.label}</td>{r.vals.map((v, i) => <td key={i} className="num">{i === 0 ? <b>{v}</b> : Number.isNaN(v) ? '–' : v}</td>)}
          <td className="num">{arrow(r.vals[0] - r.vals[1])}</td><td className="num">{pct(r.vals[0], r.vals[1])}</td></tr>))}</tbody></table></div>
  );
}

/** 기간(일·주·월) 연도별 비교 */
export function YearPeriodCard({ d, curWord, scopeName }: { d: ReturnType<typeof multiPeriodCompare>; curWord: string; scopeName: string }) {
  const heads = d.seasons.map((s, i) => `${s} 모집 · ${d.labels[i]}`);
  const short = d.seasons.map(s => `${s} 모집`);
  const legend = short.map((s, i) => (i ? `${s}(같은 시점)` : s));
  return (
    <div className="card section" style={{ borderColor: 'var(--series-1)' }}>
      <h2>{d.seasons.length}개년 비교 — {scopeName} · {curWord}</h2>
      <p className="note">각 모집 연도의 같은 시점을 비교합니다. 일·주별은 요일을 맞춘 364일 전, 월별은 1년 전 같은 달입니다. ‘전년 대비’는 올해와 바로 전 모집 연도의 차이입니다.</p>
      <MultiTable rows={d.rows} heads={heads} />
      <div className="grid g2 section">
        <div><Trend title="신규 문의 고객 추이" points={d.trend.labels.map((l, i) => ({ label: l, value: d.trend.newInq[0][i] }))} compare={d.trend.newInq.slice(1)} legend={legend} highlight={d.trend.labels.length - 1} /></div>
        <div><Trend title="등록 고객 추이" points={d.trend.labels.map((l, i) => ({ label: l, value: d.trend.reg[0][i] }))} compare={d.trend.reg.slice(1)} legend={legend} highlight={d.trend.labels.length - 1} /></div>
      </div>
      {d.programRows && <>
        <h3 className="section">모집반별</h3>
        <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>모집반</th>
          {['신규 문의', '방문', '등록'].map(g => short.map((s, i) => <th key={g + i} className="num">{i === 0 ? `${g} ${s}` : s}</th>))}</tr></thead>
          <tbody>{d.programRows.map(r => <tr key={r.name}><td><b>{r.name}</b></td>
            {[r.newInq, r.visited, r.registered].map((xs, g) => xs.map((v, i) => <td key={`${g}-${i}`} className="num">{i === 0 ? <b>{v}</b> : v}</td>))}</tr>)}</tbody></table></div>
      </>}
      <div className="grid g2 section">
        <div><h3>고객 질문·고민 유형 (고객 수)</h3>{d.intents.length ? <MultiTable first="유형" rows={d.intents.slice(0, 10)} heads={short} /> : <p className="note">모두 없음</p>}</div>
        <div><h3>신규 문의 상담 구분</h3>{d.channels.length ? <MultiTable first="상담 구분" rows={d.channels} heads={short} /> : <p className="note">모두 없음</p>}</div>
      </div>
    </div>
  );
}

/** 누적(모집 시작 ~ 같은 날) 연도별 비교 */
export function YearCumulativeCard({ d, scopeName }: { d: ReturnType<typeof multiCumulativeCompare>; scopeName: string }) {
  const short = d.seasons.map(s => `${s} 모집`);
  const heads = d.seasons.map((s, i) => `${s} 모집 (~${d.days[i].slice(2).replace(/-/g, '.')})`);
  const f = (k: string) => d.funnel.find(x => x.key === k)!.vals;
  const fin = (k: string) => d.final.find(x => x.key === k)!.vals;
  return (
    <div className="card section" style={{ borderColor: 'var(--series-1)' }}>
      <h2>{d.seasons.length}개년 누적 비교 — {scopeName}</h2>
      <p className="note">각 모집 시작(11월 1일)부터 같은 날까지를 비교합니다. 같은 학생도 모집 연도가 다르면 따로 셉니다.</p>
      <MultiTable first="단계" rows={d.funnel} heads={heads} />
      <p className="note">문의 대비 등록률: {d.seasons.map((s, i) => `${s} 모집 ${rate(f('registered')[i], f('customers')[i])}`).join(' · ')} — 방문 완료 대비 등록률: {d.seasons.map((s, i) => `${rate(f('registered')[i], f('visited')[i])}`).join(' · ')}</p>
      {d.seasons.length > 1 && <>
        <h3 className="section">지난 모집 연도 최종 결과와 올해 진행률</h3>
        <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>단계</th><th className="num">{short[0]} 현재</th>{short.slice(1).map((s, i) => <th key={i} className="num">{s} 최종(10/31)</th>)}<th className="num">전년 최종 대비 진행률</th></tr></thead>
          <tbody>{d.final.map(r => <tr key={r.key}><td>{r.label}</td><td className="num"><b>{f(r.key)[0]}</b></td>{r.vals.slice(1).map((v, i) => <td key={i} className="num">{v}</td>)}<td className="num">{rate(f(r.key)[0], fin(r.key)[1])}</td></tr>)}</tbody></table></div>
      </>}
      {d.programRows && <>
        <h3 className="section">모집반별 누적</h3>
        <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>모집반</th>
          {['문의', '방문', '등록'].map(g => short.map((s, i) => <th key={g + i} className="num">{i === 0 ? `${g} ${s}` : s}</th>))}{short.map((s, i) => <th key={'r' + i} className="num">등록률 {s}</th>)}</tr></thead>
          <tbody>{d.programRows.map(r => <tr key={r.name}><td><b>{r.name}</b></td>
            {[r.customers, r.visited, r.registered].map((xs, g) => xs.map((v, i) => <td key={`${g}-${i}`} className="num">{i === 0 ? <b>{v}</b> : v}</td>))}
            {r.customers.map((c, i) => <td key={'r' + i} className="num">{rate(r.registered[i], c)}</td>)}</tr>)}</tbody></table></div>
      </>}
      <div className="grid g2 section">
        <div><h3>상담 구분별 문의 (등록)</h3>
          <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>상담 구분</th>{short.map((s, i) => <th key={i} className="num">{s}</th>)}</tr></thead>
            <tbody>{d.byChannel.map(r => <tr key={r.label}><td>{r.label}</td>{r.vals.map((v, i) => <td key={i} className="num">{i === 0 ? <b>{v}</b> : v} <span className="note">({r.reg[i]})</span></td>)}</tr>)}</tbody></table></div></div>
        <div><h3>재컨택 결과 (건)</h3>{d.recontact.length ? <MultiTable first="결과" rows={d.recontact} heads={short} /> : <p className="note">재컨택 기록 없음</p>}
          <p className="note">지난 모집 연도 시트에 마지막 재컨택 값만 남아 있으면 그해 재컨택 건수는 실제보다 적게 잡힙니다(참고용).</p></div>
      </div>
      <h3 className="section">고객 질문·고민 유형 (누적 고객 수)</h3>
      {d.intents.length ? <MultiTable first="유형" rows={d.intents.slice(0, 14)} heads={short} /> : <p className="note">모두 없음</p>}
    </div>
  );
}
