import { can, SessionUser } from '../lib/server/auth';
import { Unit, UNIT_WORDS, shiftPeriod, wa } from '../lib/engine/dates';
export function Kpi({ label, value, delta, prevLabel }: { label: string; value: number | string; delta?: number; prevLabel?: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {delta != null && <div className={`delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}`}>{delta === 0 ? `${prevLabel ?? '지난주'}${wa(prevLabel ?? '지난주')} 같음` : `${Math.abs(delta)} ${prevLabel ?? '지난주'} 대비`}</div>}
    </div>
  );
}
type Ev = { pseudo: string; date: string | null; text: string };
export function Evidence({ items, u }: { items: Ev[]; u: SessionUser }) {
  if (!can(u.role, 'view_evidence') || !items.length) return null;
  return (
    <details><summary>근거 {items.length}건 보기</summary>
      {items.map((e, i) => <p key={i} className="ev"><b>{e.pseudo}</b> {e.date ?? '날짜 불명'} · “{e.text}”</p>)}
    </details>
  );
}
type Rate = { num: number; den: number; pct: number | null; small: boolean };
export function RateCell({ r }: { r: Rate }) {
  if (!r.den) return <span className="tag">불명 n=0</span>;
  return <span>{r.pct}% <span className="note">({r.num}/{r.den})</span>{r.small && <span className="tag warn" style={{ marginLeft: 4 }}>표본 부족</span>}</span>;
}
export function PeriodPicker({ unit, date, start, path, units = ['day', 'week', 'month'], extra = {} }: { unit: Unit; date: string; start: string; path: string; units?: Unit[]; extra?: Record<string, string> }) {
  const W = UNIT_WORDS[unit];
  const qs = Object.entries(extra).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  const href = (u: Unit, d: string) => `${path}?unit=${u}&date=${d}${qs}`;
  const prevW = { day: '전날', week: '이전 주', month: '이전 달' }[unit];
  return (
    <div className="row noprint" style={{ gap: 6, flexWrap: 'wrap' }}>
      {units.length > 0 && <div className="seg" role="group" aria-label="기간 단위">
        {units.map(u => <a key={u} href={href(u, date)} className={`btn ${u === unit ? 'primary' : ''}`} aria-current={u === unit ? 'true' : undefined}>{UNIT_WORDS[u].name}</a>)}
      </div>}
      <a className="btn" href={href(unit, shiftPeriod(unit, start, -1))}>← {prevW}</a>
      <a className="btn" href={href(unit, shiftPeriod(unit, start, 1))}>{W.next} →</a>
      <form className="row" action={path} style={{ gap: 6 }}>
        <input type="hidden" name="unit" value={unit} />
        {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className="f" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{unit === 'month' ? '그 달의 아무 날짜' : unit === 'week' ? '그 주의 아무 날짜' : '날짜'}<input type="date" name="date" defaultValue={date} /></label>
        <button className="btn">보기</button>
      </form>
    </div>
  );
}

export function WeekPicker({ value, path }: { value: string; path: string }) {
  return (
    <form className="row noprint" action={path}>
      <label className="f" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>주차 선택(그 주의 아무 날짜)<input type="date" name="week" defaultValue={value} /></label>
      <button className="btn">보기</button>
    </form>
  );
}
