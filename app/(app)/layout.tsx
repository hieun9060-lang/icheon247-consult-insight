import { Suspense } from 'react';
import { Nav } from '../../components/Nav';
import { ProgramBar } from '../../components/ProgramBar';
import { currentUser } from '../../lib/server/auth';
import { listPrograms, currentProgram, currentSeasonMode } from '../../lib/server/programs';
import { db } from '../../lib/server/db';
import { seasonOf, todayKST, BASE_SEASON } from '../../lib/engine/dates';
import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  if (!u) redirect('/login');
  const programs = await listPrograms(u.teamId), cur = await currentProgram(u.teamId);
  const sm = await currentSeasonMode(), nowSeason = seasonOf(todayKST());
  const rows = await (await db()).all<{ s: number | null }>('SELECT DISTINCT season AS s FROM customers WHERE team_id = ?', u.teamId);
  const seasons = [...new Set([nowSeason, sm.season, ...rows.map(r => (r.s == null ? BASE_SEASON : Number(r.s)))])].sort((a, b) => b - a);
  return <div className="shell"><Nav u={u} /><main><Suspense><ProgramBar programs={programs.map(p => ({ id: p.id, name: p.name }))} current={cur?.id ?? null} seasons={seasons} season={sm.season} compare={sm.compare} nowSeason={nowSeason} /></Suspense>{children}</main></div>;
}
