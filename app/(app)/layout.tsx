import { Nav } from '../../components/Nav';
import { currentUser } from '../../lib/server/auth';
import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  if (!u) redirect('/login');
  return <div className="shell"><Nav u={u} /><main>{children}</main></div>;
}
