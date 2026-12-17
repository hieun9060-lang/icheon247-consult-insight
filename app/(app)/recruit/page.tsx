import { pageUser, pickPeriod } from '../../../lib/server/page';
import { loadStats, clearStats } from '../../../lib/server/stats';
import { listPrograms, currentProgram } from '../../../lib/server/programs';
import { requireUser, can } from '../../../lib/server/auth';
import { seriesOf, aggregate, yearsBack, ratio, change, TOTAL_PROGRAM, type Agg, type StatRow } from '../../../lib/engine/stats';
import { periodStart, periodEnd, seasonOf, seasonStart, UNIT_WORDS } from '../../../lib/engine/dates';
import { PeriodPicker } from '../../../components/Ui';
import { StatsUpload } from '../../../components/StatsUpload';
import { revalidatePath } from 'next/cache';

export const dynamic = 'force-dynamic';

async function clearAll() {
  'use server';
  const u = await requireUser('manage_team');
  await clearStats(u.teamId, u.id); revalidatePath('/recruit');
}

const yy = (d: string) => `${d.slice(2, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;
const md = (d: string) => `${+d.slice(5, 7)}.${d.slice(8, 10)}`;
const pctTxt = (v: number | null) => (v == null ? '–' : `${v}%`);
const chg = (c: number, p: number) => { const v = change(c, p); return v == null ? '–' : v > 0 ? `▲${v}%` : v < 0 ? `▼${-v}%` : '0%'; };
const ROMAN = ['II', 'III', 'IV', 'V', 'VI'];

function sumAgg(xs: Agg[]): Agg {
  return xs.reduce((a, b) => ({ inflow: a.inflow + b.inflow, visit: a.visit + b.visit, registered: a.registered + b.registered, cancelled: a.cancelled + b.cancelled, days: Math.max(a.days, b.days) }), { inflow: 0, visit: 0, registered: 0, cancelled: 0, days: 0 });
}

export default async function Recruit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await pageUser();
  const sp = await searchParams;
  const rows = await loadStats(u.teamId);
  const programs = (await listPrograms(u.teamId)).map(p => p.name);
  const picked = await currentProgram(u.teamId);
  const pp = pickPeriod({ unit: sp.unit ?? 'week', date: sp.date });
  const unit = pp.unit;
  // 기준 모집 연도 = 자료가 있는 가장 최근 모집 연도, 기본 날짜 = 그 연도 자료의 마지막 날
  const direct = rows.filter(r => r.source === 'direct');
  const curSeason = direct.length ? Math.max(...direct.map(r => r.season)) : seasonOf(pp.date);
  const lastDate = direct.filter(r => r.season === curSeason).reduce((a, r) => (r.date > a ? r.date : a), '');
  const date = sp.date ? pp.date : lastDate || pp.date;
  const start = periodStart(unit, date);
  const end0 = periodEnd(unit, start);
  const end = lastDate && end0 > lastDate && start <= lastDate ? lastDate : end0; // 진행 중인 기간은 자료 기준일까지
  const cumFrom = seasonStart(curSeason);
  const nYears = [2, 3, 5, 10].includes(Number(sp.years)) ? Number(sp.years) : 3;
  const seasons = [...new Set(rows.map(r => r.season))].filter(s => s <= curSeason).sort((a, b) => a - b).slice(-nYears);
  const progs = picked ? [picked.name] : programs.filter(p => rows.some(r => r.program === p));
  const hasIcheon = rows.some(r => r.program === TOTAL_PROGRAM);
  const back = (d: string, s: number) => yearsBack(d, curSeason - s);

  const calc = (pg: string, s: number) => {
    const ser = seriesOf(rows as StatRow[], s, pg);
    return { per: aggregate(ser, back(start, s), back(end, s)), cum: aggregate(ser, back(cumFrom, s), back(end, s), true), has: ser.size > 0 };
  };
  const blocks0 = progs.map(pg => ({ name: pg, bySeason: seasons.map(s => ({ s, ...calc(pg, s) })) }));
  // 고른 기간·누적 어디에도 자료가 없는 모집 연도는 표에서 뺀다
  const keep = new Set(seasons.filter(s => s === curSeason || blocks0.some(b => { const x = b.bySeason.find(y => y.s === s)!; return x.per.days > 0 || x.cum.days > 0; })));
  const blocks = blocks0.map(b => ({ ...b, bySeason: b.bySeason.filter(x => keep.has(x.s)) }));
  // 전체: '이천' 시트(N수반 합계, 여러 해)가 있으면 그것으로, 없으면 반별 합계
  const icheon = !picked && hasIcheon ? { name: '전체', icheon: true, bySeason: seasons.map(s => ({ s, ...calc(TOTAL_PROGRAM, s) })).filter(x => x.per.days > 0 || x.cum.days > 0 || x.s === curSeason) } : null;
  const total = icheon ?? (!picked && blocks.length > 1 ? { name: '전체', bySeason: seasons.filter(s => keep.has(s)).map(s => ({ s, per: sumAgg(blocks.map(b => b.bySeason.find(x => x.s === s)!.per)), cum: sumAgg(blocks.map(b => b.bySeason.find(x => x.s === s)!.cum)), has: blocks.some(b => b.bySeason.find(x => x.s === s)!.has) })) } : null);
  const canClear = can(u.role, 'manage_team');

  return (
    <>
      <div className="row"><div><h1>모집 인원 현황 비교</h1>
        <p className="sub">학원 인원현황 엑셀의 날짜별 숫자 기준 · {seasons.length ? `${seasons.filter(s => keep.has(s)).map(s => `${s % 100} 모집`).join(' / ')} 같은 날짜끼리 비교` : '아직 올린 자료 없음'}{lastDate ? ` · 자료 기준일 ${lastDate}` : ''}</p></div>
        <div className="spacer" />{rows.length > 0 && <PeriodPicker unit={unit} date={date} start={start} path="/recruit" extra={{ years: String(nYears) }} />}</div>
      {rows.length > 0 && <div className="row noprint" style={{ gap: 6 }}><span className="note" style={{ margin: 0 }}>비교 연도 수</span>
        {[2, 3, 5, 10].map(n => <a key={n} className={`btn ${n === nYears ? 'primary' : ''}`} href={`/recruit?unit=${unit}&date=${date}&years=${n}`}>{n}개년</a>)}
        <span className="note" style={{ margin: 0 }}>반별 표는 반별 시트에 자료가 있는 해만, 전체 표는 ‘이천’ 시트의 여러 해 자료로 나옵니다.</span></div>}
      {rows.length === 0 && <p className="note section">아래에서 인원현황 엑셀을 올리면 반별로 올해와 지난 모집 연도를 비교한 표가 나옵니다.</p>}
      {[...blocks, ...(total ? [total] : [])].map((b, i) => {
        const cur = b.bySeason[b.bySeason.length - 1], prev = b.bySeason[b.bySeason.length - 2];
        const no = ROMAN[i] ?? String(i + 2);
        const ich = 'icheon' in b;
        const canH = ich ? '퇴원(참고)' : '취소';
        return (
          <section key={b.name} className="card section">
            <h2>{no}. {b.name} 모집 현황 비교 [{yy(start)} – {yy(end)}]{ich ? <span className="note" style={{ fontWeight: 400 }}> · 이천 시트(N수반 합계)</span> : null}</h2>
            <table className="t"><thead><tr><th>구분</th><th className="num">유입 (전화 + 온라인)</th><th className="num">방문 (예정)</th><th className="num">등록</th><th className="num">{canH}</th><th className="num">상담 접점 대비 등록 비율*</th></tr></thead>
              <tbody>{b.bySeason.map(x => (
                <tr key={x.s}><td>{x.s % 100} {b.name}</td>{x.has && x.per.days > 0 ? <><td className="num">{x.per.inflow}</td><td className="num">{x.per.visit}</td><td className="num">{x.per.registered}</td><td className="num">{x.per.cancelled || ''}</td><td className="num">{pctTxt(ratio(x.per.registered, x.per))}</td></> : <td colSpan={5} className="note">그 기간 자료 없음</td>}</tr>))}</tbody></table>
            <p className="note">*유입+방문 총 상담 대비 등록. 유입과 방문을 같이 한 인원은 두 번 들어갑니다. {x(b.bySeason.length)}</p>

            <h2 className="section">{no}-①. {b.name} 모집 현황 [{yy(cumFrom)}-현재 누적({md(end)})]</h2>
            <table className="t"><thead><tr><th>구분</th><th className="num">유입 (전화 + 온라인)</th><th className="num">방문 (예정)</th><th className="num">등록</th><th className="num">{canH}</th><th>비고</th></tr></thead>
              <tbody>{b.bySeason.map(x => (
                <tr key={x.s}><td>{x.s % 100} {b.name}</td>{x.has && x.cum.days > 0 ? <><td className="num">{x.cum.inflow}</td><td className="num">{x.cum.visit}</td><td className="num">{x.cum.registered}</td><td className="num">{x.cum.cancelled || '-'}</td><td /></> : <td colSpan={5} className="note">그 기간 자료 없음</td>}</tr>))}
                {prev && prev.has && cur.has && prev.cum.days > 0 && cur.cum.days > 0 && <tr><td><b>작년 모집 대비</b></td><td className="num"><b>{chg(cur.cum.inflow, prev.cum.inflow)}</b></td><td className="num"><b>{chg(cur.cum.visit, prev.cum.visit)}</b></td><td className="num"><b>{chg(cur.cum.registered, prev.cum.registered)}</b></td><td className="num"><b>{prev.cum.cancelled ? chg(cur.cum.cancelled, prev.cum.cancelled) : '-'}</b></td><td /></tr>}</tbody></table>
            <p className="note">{ich ? '‘이천’ 시트의 N수반 합계(윈터스쿨 제외) 기준입니다. 등록은 11월 1일부터 날짜별 등록을 더한 값이고, 퇴원은 재원생 퇴원까지 들어 있어 참고용입니다.' : '누적 등록은 기간 마지막 날의 ‘등록생’ 누적 인원(취소·퇴원 반영 후)입니다. 유입·방문·취소는 11월 1일부터 더한 값입니다.'}</p>
          </section>
        );
      })}
      <StatsUpload />
      {canClear && rows.length > 0 && <form action={clearAll} className="noprint section"><button className="btn">올린 인원현황 숫자 모두 지우기</button></form>}
    </>
  );

  function x(n: number) { return n > 1 ? `지난 모집 연도는 같은 날짜(1년 전)의 값입니다. ${UNIT_WORDS[unit].name} 보기에서 진행 중인 기간은 자료 기준일까지만 셉니다.` : ''; }
}
