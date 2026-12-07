import { purgeAllTeams } from '../../../../lib/server/store';
export const runtime = 'nodejs';
export const maxDuration = 60;
// Vercel Cron 이 매일 호출. CRON_SECRET 이 맞을 때만 실행
export async function GET(req: Request) {
  // CRON_SECRET 이 있으면 Bearer 일치 필수. 없으면 Vercel Cron 호출만 허용(보존기간 지난 데이터만 지우는 정책 작업)
  const s = process.env.CRON_SECRET;
  const ok = s ? req.headers.get('authorization') === `Bearer ${s}` : (req.headers.get('user-agent') ?? '').startsWith('vercel-cron/') && !!process.env.VERCEL;
  if (!ok) return new Response('unauthorized', { status: 401 });
  return Response.json({ ok: true, result: await purgeAllTeams() });
}
