import { Suspense } from 'react';
import { Nav } from '../../components/Nav';
import { ProgramBar } from '../../components/ProgramBar';
import { currentUser } from '../../lib/server/auth';
import { listPrograms, currentProgram } from '../../lib/server/programs';
import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  if (!u) redirect('/login');
  const programs = await listPrograms(u.teamId), cur = await currentProgram(u.teamId);
  return <div className="shell"><Nav u={u} /><main><Suspense><ProgramBar programs={programs.map(p => ({ id: p.id, name: p.name }))} current={cur?.id ?? null} /></Suspense>{children}</main></div>;
}
