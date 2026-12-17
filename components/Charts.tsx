'use client';
import { useState } from 'react';

// 단일 계열 차트만 사용(범례 불필요, 제목이 계열 이름). 막대 끝 4px 라운드, 호버 툴팁.
export function BarList({ items, unit = '명', empty = '데이터 없음' }: { items: { label: string; value: number; note?: string }[]; unit?: string; empty?: string }) {
  const max = Math.max(1, ...items.map(i => i.value));
  const [tip, setTip] = useState<{ x: number; y: number; t: string } | null>(null);
  if (!items.length) return <p className="note">{empty}</p>;
  return (
    <div style={{ position: 'relative' }} onMouseLeave={() => setTip(null)}>
      {items.map(i => (
        <div key={i.label} className="bar-row"
          onMouseMove={e => { const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect(); setTip({ x: e.clientX - r.left, y: e.clientY - r.top, t: `${i.label}: ${i.value}${unit}${i.note ? ' · ' + i.note : ''}` }); }}>
          <div className="bl" title={i.label}>{i.label}</div>
          <div className="track"><div className="fill" style={{ width: `${(i.value / max) * 100}%` }} /></div>
          <div className="bv">{i.value}{unit}{i.note ? <span className="tag warn" style={{ marginLeft: 4 }}>{i.note}</span> : null}</div>
        </div>
      ))}
      {tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.t}</div>}
    </div>
  );
}

/** compare: 같은 칸 수의 비교 계열(예: 전년 같은 시점). 회색 점선으로 겹쳐 그리고 범례를 붙인다 */
export function Trend({ points, title, highlight, compare: cmp, legend }: { points: { label: string; value: number }[]; title: string; highlight?: number; compare?: number[] | number[][]; legend?: string[] }) {
  const W = 520, H = 170, P = { l: 30, r: 12, t: 12, b: 34 };
  const sets: number[][] = !cmp ? [] : Array.isArray(cmp[0]) ? (cmp as number[][]) : [cmp as number[]];
  const STY = [{ c: '#8a8a8a', dash: '5 3' }, { c: '#bdbdbd', dash: '2 3' }];
  const compare = sets[0];
  const max = Math.max(1, ...points.map(p => p.value), ...sets.flat());
  const nice = Math.ceil(max / 5) * 5 || 5;
  const x = (i: number) => P.l + (i * (W - P.l - P.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - P.b - (v / nice) * (H - P.t - P.b);
  const [hover, setHover] = useState<number | null>(null);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  return (
    <figure style={{ margin: 0 }}>
      <figcaption style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{title}
        {compare && legend && <span style={{ fontWeight: 400, fontSize: 12, color: '#6b6b6b', marginLeft: 10 }}>
          <svg width="18" height="8" aria-hidden="true"><line x1="0" x2="18" y1="4" y2="4" stroke="var(--series-1)" strokeWidth="2" /></svg> {legend[0]}
          {sets.map((_, k) => <span key={k}><svg width="18" height="8" aria-hidden="true" style={{ marginLeft: 10 }}><line x1="0" x2="18" y1="4" y2="4" stroke={STY[k % 2].c} strokeWidth="2" strokeDasharray={STY[k % 2].dash} /></svg> {legend[k + 1]}</span>)}</span>}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={title} onMouseLeave={() => setHover(null)}>
        {[0, .5, 1].map(f => (
          <g key={f}><line x1={P.l} x2={W - P.r} y1={y(nice * f)} y2={y(nice * f)} stroke="#ececec" />
            <text x={P.l - 6} y={y(nice * f) + 4} fontSize="10" textAnchor="end" fill="#8a8a8a">{Math.round(nice * f)}</text></g>
        ))}
        {sets.map((set, k) => <path key={k} d={set.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')} fill="none" stroke={STY[k % 2].c} strokeWidth="2" strokeDasharray={STY[k % 2].dash} />)}
        <path d={d} fill="none" stroke="var(--series-1)" strokeWidth="2" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p.value)} r={i === highlight ? 5 : 4} fill={i === highlight ? 'var(--series-1)' : '#fff'} stroke="var(--series-1)" strokeWidth="2" />
            <text x={x(i)} y={H - 14} fontSize="10" textAnchor="middle" fill="#8a8a8a">{p.label.split('~')[0].replace('(월)', '')}</text>
            <rect x={x(i) - 22} y={0} width={44} height={H - 20} fill="transparent" onMouseEnter={() => setHover(i)} />
          </g>
        ))}
        {hover != null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="#bdbdbd" strokeDasharray="3 3" />
            <rect x={Math.min(x(hover) + 8, W - 150)} y={P.t} width="140" height={34 + sets.length * 14} rx="6" fill="#191919" />
            <text x={Math.min(x(hover) + 16, W - 142)} y={P.t + 14} fontSize="10" fill="#cfcfcf">{points[hover].label}</text>
            <text x={Math.min(x(hover) + 16, W - 142)} y={P.t + 27} fontSize="12" fill="#fff" fontWeight="600">{compare && legend ? `${legend[0]} ` : ''}{points[hover].value}</text>
            {legend && sets.map((set, k) => <text key={k} x={Math.min(x(hover) + 16, W - 142)} y={P.t + 41 + k * 14} fontSize="11" fill="#cfcfcf">{legend[k + 1]} {set[hover] ?? '–'}</text>)}
          </g>
        )}
      </svg>
    </figure>
  );
}
