import { pageUser, pickPeriod } from '../../../lib/server/page';
import { loadStats, clearStats, listStarts, saveStart } from '../../../lib/server/stats';
import { listPrograms, currentProgram } from '../../../lib/server/programs';
import { requireUser, can } from '../../../lib/server/auth';
import { seriesOf, aggregate, yearsBack, ratio, change, TOTAL_PROGRAM, splitByStarts, type Agg, type StatRow } from '../../../lib/engine/stats';
import { periodStart, periodEnd, seasonOf, seasonStart, UNIT_WORDS } from '../../../lib/engine/dates';
import { PeriodPicker } from '../../../components/Ui';
import { StatsUpload } from '../../../components/StatsUpload';
import { revalidatePath } from 'next/cache';

export const dynamic = 'force-dynamic';

async function saveStarts(fd: FormData) {
  'use server';
  const u = await requireUser('manage_team');
  const season = Number(fd.get('season'));
  if (!(season >= 2015 && season <= 2100)) return;
  for (const p of await listPrograms(u.teamId)) {
    const v = String(fd.get(`p${p.id}`) ?? '');
    await saveStart(u.teamId, u.id, season, p.id, /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  }
  revalidatePath('/recruit');
}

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
  const rawRows = await loadStats(u.teamId);
  const progList = await listPrograms(u.teamId);
  const programs = progList.map(p => p.name);
  const starts = await listStarts(u.teamId);
  // 반 개강일이 있는 모집 연도는 '이천' 시트 N수반 합계를 개강일로 나눠 반별 숫자를 만들 수 있다
  const startSeasons = [...new Set(starts.map(x => x.season))];
  const splitRows = startSeasons.flatMap(season => splitByStarts(rawRows, season, programs, new Map(starts.filter(x => x.season === season).map(x => [x.program, x.date]))));
  const src = sp.src === 'sheet' ? 'sheet' : sp.src === 'icheon' ? 'icheon' : splitRows.length ? 'icheon' : 'sheet';
  // 반별 표에 쓸 행: 이천 기준이면 개강일로 나눈 값(반별 시트 값은 빼고), 아니면 반별 시트 값
  const rows: StatRow[] = src === 'icheon' ? [...rawRows.filter(r => r.program === TOTAL_PROGRAM), ...splitRows] : rawRows;
  const picked = await currentProgram(u.teamId);
  const pp = pickPeriod({ unit: sp.unit ?? 'week', date: sp.date });
  const unit = pp.unit;
  // 기준 모집 연도 = 자료가 있는 가장 최근 모집 연도, 기본 날짜 = 그 연도 자료의 마지막 날
  const direct = rawRows.filter(r => r.source === 'direct' && r.program !== TOTAL_PROGRAM);
  const curSeason = direct.length ? Math.max(...direct.map(r => r.season)) : rawRows.length ? Math.max(...rawRows.map(r => r.season)) : seasonOf(pp.date);
  const lastDate = (direct.length ? direct : rawRows).filter(r => r.season === curSeason).reduce((a, r) => (r.date > a ? r.date : a), '');
  const date = sp.date ? pp.date : lastDate || pp.date;
  const start = periodStart(unit, date);
  const end0 = periodEnd(unit, start);
  const end = lastDate && end0 > lastDate && start <= lastDate ? lastDate : end0; // 진행 중인 기간은 자료 기준일까지
  const cumFrom = seasonStart(curSeason);
  const nYears = [2, 3, 5, 10].includes(Number(sp.years)) ? Number(sp.years) : 3;
  const seasons = [...new Set(rawRows.map(r => r.season))].filter(s => s <= curSeason).sort((a, b) => a - b).slice(-nYears);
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
  const icheon = !picked && hasIcheon ? { name: '전체', icheon: true as boolean, bySeason: seasons.map(s => ({ s, ...calc(TOTAL_PROGRAM, s) })).filter(x => x.per.days > 0 || x.cum.days > 0 || x.s === curSeason) } : null;
  const total = icheon ?? (!picked && blocks.length > 1 ? { name: '전체', bySeason: seasons.filter(s => keep.has(s)).map(s => ({ s, per: sumAgg(blocks.map(b => b.bySeason.find(x => x.s === s)!.per)), cum: sumAgg(blocks.map(b => b.bySeason.find(x => x.s === s)!.cum)), has: blocks.some(b => b.bySeason.find(x => x.s === s)!.has) })) } : null);
  const canClear = can(u.role, 'manage_team');

  return (
    <>
      <div className="row"><div><h1>모집 인원 현황 비교</h1>
        <p className="sub">학원 인원현황 엑셀의 날짜별 숫자 기준 · {seasons.length ? `${seasons.filter(s => keep.has(s)).map(s => `${s % 100} 모집`).join(' / ')} 같은 날짜끼리 비교` : '아직 올린 자료 없음'}{lastDate ? ` · 자료 기준일 ${lastDate}` : ''}</p></div>
        <div className="spacer" />{rows.length > 0 && <PeriodPicker unit={unit} date={date} start={start} path="/recruit" extra={{ years: String(nYears), src }} />}</div>
      {rawRows.length > 0 && <div className="row noprint" style={{ gap: 6, flexWrap: 'wrap' }}><span className="note" style={{ margin: 0 }}>반별 숫자 기준</span>
        <a className={`btn ${src === 'icheon' ? 'primary' : ''}`} href={`/recruit?unit=${unit}&date=${date}&years=${nYears}&src=icheon`} aria-disabled={!splitRows.length} style={splitRows.length ? undefined : { opacity: .45, pointerEvents: 'none' }}>이천 시트(개강일로 나눔)</a>
        <a className={`btn ${src === 'sheet' ? 'primary' : ''}`} href={`/recruit?unit=${unit}&date=${date}&years=${nYears}&src=sheet`}>반별 시트</a>
        <span className="note" style={{ margin: '0 0 0 14px' }}>비교 연도 수</span>
        {[2, 3, 5, 10].map(n => <a key={n} className={`btn ${n === nYears ? 'primary' : ''}`} href={`/recruit?unit=${unit}&date=${date}&years=${n}&src=${src}`}>{n}개년</a>)}</div>}
      {rawRows.length > 0 && <p className="note">{src === 'icheon'
        ? `반별 표: ‘이천’ 시트 N수반 합계를 날짜마다 ‘다음에 개강하는 반’으로 나눈 값입니다(모집 시작~프리조기 개강 전날 → 프리조기선발반, 프리조기 개강일~조기 개강 전날 → 조기선발반, 조기 개강일부터 → 재수정규반). 개강일을 넣은 모집 연도(${startSeasons.sort().map(s => s % 100).join('·')} 모집)만 나옵니다.`
        : '반별 표: 반별 시트(2028 PRE조기선발반 등)와 그 시트의 ‘전년대비’ 칸 기준입니다.'} 전체 표는 ‘이천’ 시트의 여러 해 자료입니다.</p>}
      {rows.length === 0 && <p className="note section">아래에서 인원현황 엑셀을 올리면 반별로 올해와 지난 모집 연도를 비교한 표가 나옵니다.</p>}
      {[...blocks, ...(total ? [total] : [])].map((b, i) => {
        const cur = b.bySeason[b.bySeason.length - 1], prev = b.bySeason[b.bySeason.length - 2];
        const no = ROMAN[i] ?? String(i + 2);
        const ich = 'icheon' in b || src === 'icheon';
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
      {canClear && <StartsForm seasons={[...new Set([curSeason, curSeason - 1, ...startSeasons])].sort((a, b) => b - a)} programs={progList.map(p => ({ id: p.id, name: p.name }))} starts={starts} />}
      {canClear && rows.length > 0 && <form action={clearAll} className="noprint section"><button className="btn">올린 인원현황 숫자 모두 지우기</button></form>}
    </>
  );

  function StartsForm({ seasons: ss, programs: ps, starts: st }: { seasons: number[]; programs: { id: number; name: string }[]; starts: { season: number; programId: number; date: string }[] }) {
    return (
      <div className="card section noprint"><h2>반 개강일</h2>
        <p className="note">‘이천’ 시트의 N수반 합계를 반별로 나누는 기준입니다. 날짜마다 그다음에 개강하는 반의 숫자로 봅니다. 마지막으로 넣은 반의 개강일부터는 그다음 반(예: 조기선발반 개강 뒤 → 재수정규반)으로 들어갑니다. 학원 일정이라 이 앱 데이터베이스에만 저장됩니다.</p>
        {ss.map(season => (
          <form key={season} action={saveStarts} className="row section" style={{ gap: 10, flexWrap: 'wrap' }}>
            <input type="hidden" name="season" value={season} /><b style={{ minWidth: 70 }}>{season} 모집</b>
            {ps.map(p => <label key={p.id} className="f" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{p.name}<input type="date" name={`p${p.id}`} defaultValue={st.find(x => x.season === season && x.programId === p.id)?.date ?? ''} /></label>)}
            <button className="btn">저장</button>
          </form>))}
      </div>
    );
  }
  function x(n: number) { return n > 1 ? `지난 모집 연도는 같은 날짜(1년 전)의 값입니다. ${UNIT_WORDS[unit].name} 보기에서 진행 중인 기간은 자료 기준일까지만 셉니다.` : ''; }
}
