'use client';
import { usePathname, useSearchParams } from 'next/navigation';

/** 모든 화면 위쪽: 전체 / 모집반별 보기 전환(선택은 다른 메뉴로 옮겨도 유지) */
export function ProgramBar({ programs, current }: { programs: { id: number; name: string }[]; current: number | null }) {
  const path = usePathname();
  const sp = useSearchParams();
  const back = encodeURIComponent(path + (sp.toString() ? `?${sp}` : ''));
  const items = [{ id: 0, name: '전체(누적)' }, ...programs];
  return (
    <div className="progbar noprint" role="navigation" aria-label="모집반 선택">
      <span className="note" style={{ margin: 0 }}>모집반</span>
      {items.map(p => (
        <a key={p.id} href={`/api/program?id=${p.id}&back=${back}`} className={`btn ${(current ?? 0) === p.id ? 'primary' : ''}`}
          aria-current={(current ?? 0) === p.id ? 'true' : undefined}>{p.name}</a>
      ))}
    </div>
  );
}
