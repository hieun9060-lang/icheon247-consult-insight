import { purgeAllTeams } from '../../../../lib/server/store';
export const runtime = 'nodejs';
export const maxDuration = 60;
// Vercel Cron 이 매일 호출. CRON_SECRET 이 맞을 때만 실행
export async function GET(req: Request) {
  const s = process.env.CRON_SECRET;
  if (!s || req.headers.get('authorization') !== `Bearer ${s}`) return new Response('unauthorized', { status: 401 });
  return Response.json({ ok: true, result: await purgeAllTeams() });
}
