'use client';
import { usePathname, useSearchParams } from 'next/navigation';

/** 모든 화면 위쪽: 모집 연도(올해·전년·2개년 비교)와 모집반(전체·반별) 선택. 선택은 다른 메뉴로 옮겨도 유지 */
export function ProgramBar({ programs, current, seasons, season, compare, nowSeason }: {
  programs: { id: number; name: string }[]; current: number | null; seasons: number[]; season: number; compare: boolean; nowSeason: number;
}) {
  const path = usePathname();
  const sp = useSearchParams();
  const back = encodeURIComponent(path + (sp.toString() ? `?${sp}` : ''));
  const items = [{ id: 0, name: '전체(누적)' }, ...programs];
  const hasPrev = seasons.includes(nowSeason - 1);
  return (
    <div className="progbar noprint" role="navigation" aria-label="모집 연도·모집반 선택">
      <span className="note" style={{ margin: 0 }}>모집 연도</span>
      {seasons.map(s => (
        <a key={s} href={`/api/program?season=${s === nowSeason ? 'cur' : s}&back=${back}`} className={`btn ${!compare && season === s ? 'primary' : ''}`}
          title={`${s - 2}.11 ~ ${s - 1}.10`}>{s} 모집{s === nowSeason ? '(올해)' : ''}</a>
      ))}
      <a href={hasPrev ? `/api/program?season=cmp&back=${back}` : undefined} aria-disabled={!hasPrev} className={`btn ${compare ? 'primary' : ''}`}
        title={hasPrev ? `올해와 지난 모집 연도(자료가 있으면 2년 전까지)를 같은 시점끼리 비교` : '전년도 자료를 올리면 쓸 수 있습니다'} style={hasPrev ? undefined : { opacity: .45, pointerEvents: 'none' }}>연도별 비교{seasons.includes(nowSeason - 2) ? '(3개년)' : ''}</a>
      <span className="note" style={{ margin: '0 0 0 14px' }}>모집반</span>
      {items.map(p => (
        <a key={p.id} href={`/api/program?id=${p.id}&back=${back}`} className={`btn ${(current ?? 0) === p.id ? 'primary' : ''}`}
          aria-current={(current ?? 0) === p.id ? 'true' : undefined}>{p.name}</a>
      ))}
    </div>
  );
}
