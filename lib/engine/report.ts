import { weekly, cumulative, insights, Ctx, MIN_N } from './analyze';

type Rate = { num: number; den: number; pct: number | null; small: boolean };
export const fmtRate = (r: Rate) => (r.den === 0 ? '불명(n=0)' : `${r.pct}% (${r.num}/${r.den})${r.small ? ' ⚠표본 부족' : ''}`);
const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export interface GuideRow { concept: string; question: string; answer: string }

export function directorReport(ctx: Ctx, anyDate: string, guides: GuideRow[] = [], withEvidence = true) {
  const w = weekly(ctx, anyDate);
  const c = cumulative(ctx);
  const ins = w.insights;
  const all = insights(ctx);
  const L: string[] = [];
  L.push(`# 이투스247 이천기숙학원 상담 인사이트 — 원장 보고`, '');
  L.push(`- 대상 주차: **${w.label}** (월~일) · 비교: ${w.prevLabel}`);
  L.push(`- 누적 범위: ${c.range.from ?? '불명'} ~ ${c.range.to ?? '불명'} · 고객 ${c.customers}명 · 상담 기록 ${c.activities}건`, '');
  L.push('## 1. 이번 주 핵심 수치 (지난주 대비)', '');
  L.push('| 지표 | 이번 주 | 지난주 | 증감 |', '|---|---:|---:|---:|');
  const rows: [string, keyof typeof w.current][] = [['신규 문의 고객', 'newInquiries'], ['상담한 고객', 'activeCustomers'], ['상담 기록', 'activities'], ['부재', 'no_answer'], ['재컨택', 'recontact'], ['재컨택 예정(이번 주)', 'recontactDue'], ['방문 예약', 'visit_booked'], ['방문 완료', 'visited'], ['접수', 'applied'], ['등록', 'registered'], ['환불', 'refunded'], ['보류', 'hold']];
  for (const [l, k] of rows) L.push(`| ${l} | ${w.current[k]} | ${w.previous[k]} | ${sign(w.delta[k])} |`);
  L.push('', `> 신규 문의 ${w.current.newInquiries}명 중 ${w.current.newInquiriesEstimated}명은 최초 문의일 칸이 없어 첫 상담 기록일로 추정했습니다.`, '');
  L.push('## 2. 이번 주 고객이 많이 물은 것 (소비자 직접 질문 기준)', '');
  if (!ins.questionConcepts.length) L.push('- 이번 주 분류된 질문 없음');
  for (const q of ins.questionConcepts.slice(0, 6)) {
    L.push(`- **${q.label}** — ${q.customers}명 / ${q.mentions}회${q.gap ? ' · ⚠ 안내 기록 부족' : ''}`);
    if (withEvidence) for (const e of q.evidence.slice(0, 2)) L.push(`  - 근거: ${e.pseudo} ${e.date ?? ''} "${e.text}"`);
  }
  L.push('', `> 질문 ${ins.questionSegments}건 중 ${ins.unclassifiedQuestions}건은 주제 분류 불명.`, '');
  L.push('## 3. 반응·보류·경쟁·프로모션 (이번 주, 규칙 기반 추정)', '');
  L.push(`- 반응: 긍정 ${ins.sentiment.positive} · 부정 ${ins.sentiment.negative} · 보류 ${ins.sentiment.hold} · 불명 ${ins.sentiment.unknown} (고객 수)`);
  L.push(`- 보류 사유: ${ins.holdReasons.map(h => `${h.key} ${h.customers}명`).join(', ') || '없음'}`);
  L.push(`- 타 기숙·브랜드 비교 언급: ${ins.competitors.map(h => `${h.key} ${h.customers}명`).join(', ') || '없음'}`);
  L.push(`- 프로모션 언급: ${ins.promotions.map(h => `${h.key} ${h.customers}명`).join(', ') || '없음'}`, '');
  L.push('## 4. 누적 현황', '');
  L.push('| 단계 | 고객 수 |', '|---|---:|');
  for (const f of c.funnel) L.push(`| ${f.label} | ${f.n} |`);
  L.push(`| 환불 | ${c.refunded} |`, '');
  L.push(`- 등록 대비 환불률: ${fmtRate(c.refundRate)}`);
  L.push(`- 접수 경로 불명 고객: ${c.unknownChannel}명 · 최초 문의일 추정 고객: ${c.estimatedFirstInquiry}명 · 재컨택 금지: ${c.dnc}명`, '');
  const rc = c.recontact;
  if (rc.recorded) {
    L.push('### 재컨택 결과 (누적)', '', `- 재컨택 ${rc.events}건 · 고객 ${rc.customers}명 · 재컨택한 고객 등록률 ${fmtRate(rc.regRecontacted)} / 재컨택 없는 고객 ${fmtRate(rc.regNotRecontacted)}`);
    L.push(`- 결과: ${rc.outcomes.map(o => `${o.key} ${o.n}`).join(', ')}`);
    if (rc.competitors.length) L.push(`- 타학원: ${rc.competitors.map(x => `${x.key} ${x.n}`).join(', ')}`);
    L.push('', '| 차수 | 고객 | 이후 방문 | 이후 등록 | 이후 등록률 |', '|---|---:|---:|---:|---|');
    for (const r of rc.rounds) L.push(`| ${r.round} | ${r.customers} | ${r.visitAfter} | ${r.registeredAfter} | ${fmtRate(r.regRate)} |`);
    L.push('');
  }
  const wr = w.recontact;
  if (wr.recorded) L.splice(L.indexOf('## 4. 누적 현황'), 0, '### 이번 주 재컨택', '', `- ${wr.events}건(고객 ${wr.customers}명): ${wr.outcomes.map(o => `${o.key} ${o.n}`).join(', ')}`, '');
  L.push('### 접수 경로별 등록률', '', '| 경로 | 고객 | 방문 | 등록 | 등록률 |', '|---|---:|---:|---:|---|');
  for (const b of c.byChannel) L.push(`| ${b.key} | ${b.customers} | ${b.visited} | ${b.registered} | ${fmtRate(b.regRate)} |`);
  L.push('', `## 5. 질문 주제별 등록률 (누적)`, '', '| 주제 | 물어본 고객 | 등록률 |', '|---|---:|---|');
  for (const q of all.questionConcepts.slice(0, 10)) L.push(`| ${q.label} | ${q.customers} | ${fmtRate(q.regRate)} |`);
  L.push('', `> 전체 등록률 ${fmtRate(all.overallRegRate)}. 표본 ${MIN_N}명 미만은 해석하지 마세요. 상관관계이며 원인이 아닙니다.`, '');
  L.push('## 6. AI 검색(AEO) 답변 콘텐츠 후보', '');
  for (const a of all.aeo.slice(0, 6)) {
    const g = guides.find(x => x.concept === a.concept);
    L.push(`- **${a.faq}** (${a.customers}명)${g ? ' · 팀 답변 있음' : ' · 답변 작성 필요'}`);
    if (withEvidence && a.realPhrasings.length) L.push(`  - 실제 표현: ${a.realPhrasings.slice(0, 3).map(p => `"${p}"`).join(', ')}`);
  }
  L.push('', '---', '근거 문장은 개인정보를 가린 상태이며, 고객은 가명 ID(C-…)로만 표시됩니다. 분류·감정은 규칙 기반 자동 추정이므로 근거를 함께 확인하세요.');
  return { markdown: L.join('\n'), weekly: w, cumulative: c, insightsAll: all };
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  // 엑셀에서 수식으로 해석되지 않도록(CSV 인젝션 방지)
  const safe = (v: unknown) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
  return '﻿' + rows.map(r => r.map(v => esc(safe(v))).join(',')).join('\r\n');
}

export function mdToHtml(md: string, title: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const out: string[] = []; let table: string[][] | null = null; let list = false;
  const flushTable = () => { if (!table) return; const [h, , ...b] = table; out.push('<table><thead><tr>' + h.map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' + b.map(r => '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>'); table = null; };
  for (const line of md.split('\n')) {
    if (line.startsWith('|')) { if (list) { out.push('</ul>'); list = false; } (table ??= []).push(line.split('|').slice(1, -1).map(s => s.trim())); continue; }
    flushTable();
    const m = line.match(/^(#{1,3}) (.*)/);
    if (m) { if (list) { out.push('</ul>'); list = false; } out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if (/^\s*- /.test(line)) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li${line.startsWith('  ') ? ' class="sub"' : ''}>${inline(line.replace(/^\s*- /, ''))}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (line.startsWith('> ')) out.push(`<p class="note">${inline(line.slice(2))}</p>`);
    else if (line === '---') out.push('<hr>');
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flushTable(); if (list) out.push('</ul>');
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font-family:Pretendard,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#191919;line-height:1.6}
table{border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:14px}th,td{border-bottom:1px solid #e5e5e5;padding:6px 8px;text-align:left}td:not(:first-child){font-variant-numeric:tabular-nums}
h1{font-size:24px}h2{font-size:18px;margin-top:28px;border-top:2px solid #191919;padding-top:12px}.note{color:#666;font-size:13px}li.sub{color:#555;font-size:13px;list-style:circle;margin-left:18px}
@media print{body{margin:0}}</style></head><body>${out.join('\n')}</body></html>`;
}
