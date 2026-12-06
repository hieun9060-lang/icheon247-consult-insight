import 'server-only';
import { db } from './db';
// 외부 AI 전송은 기본 차단. 서버 환경변수(ALLOW_EXTERNAL_AI=true) + 키 + 팀 관리자 허용 세 가지가 모두 있어야 켜진다.
// 켜져도 전송 대상은 마스킹된 '집계 질문 문장'뿐이며 고객 ID·원본 행은 보내지 않는다.
export async function externalAiStatus(teamId: number) {
  const env = process.env.ALLOW_EXTERNAL_AI === 'true';
  const key = !!process.env.ANTHROPIC_API_KEY;
  const t = await (await db()).get<{ allow_external_ai: number }>('SELECT allow_external_ai FROM teams WHERE id = ?', teamId);
  const team = !!Number(t?.allow_external_ai ?? 0);
  return { env, key, team, enabled: env && key && team };
}
export async function summarizeQuestions(teamId: number, maskedQuestions: string[]): Promise<string> {
  const s = await externalAiStatus(teamId);
  if (!s.enabled) throw new Error('외부 AI 전송이 허용되지 않았습니다(기본 차단)');
  const body = { model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 800,
    messages: [{ role: 'user', content: '다음은 개인정보를 제거한 기숙학원 상담 질문 목록입니다. 주제별로 묶고 상담팀이 준비할 답변 포인트를 한국어로 요약하세요.\n' + maskedQuestions.slice(0, 200).map(q => '- ' + q).join('\n') }] };
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('AI 요청 실패 ' + r.status);
  const j = await r.json() as { content: { text: string }[] };
  return j.content.map(c => c.text).join('\n');
}
