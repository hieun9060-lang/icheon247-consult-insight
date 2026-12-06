import { can, SessionUser } from '../lib/server/auth';
export function Kpi({ label, value, delta, prevLabel }: { label: string; value: number | string; delta?: number; prevLabel?: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {delta != null && <div className={`delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}`}>{delta === 0 ? `${prevLabel ?? '지난주'}와 같음` : `${Math.abs(delta)} ${prevLabel ?? '지난주'} 대비`}</div>}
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
export function WeekPicker({ value, path }: { value: string; path: string }) {
  return (
    <form className="row noprint" action={path}>
      <label className="f" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>주차 선택(그 주의 아무 날짜)<input type="date" name="week" defaultValue={value} /></label>
      <button className="btn">보기</button>
    </form>
  );
}
