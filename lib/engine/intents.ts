import type { Ctx } from './analyze';

/**
 * 고객 의도(질문·고민) 유형과 기본 권장 응대.
 * - Q1~Q5 는 상담팀이 직접 작성한 문구를 그대로 기본값으로 사용
 * - 나머지는 같은 말투의 초안. 학원 사실 정보(일정·시설·금액 등)는 지어내지 않고 [확인: …] 으로 비워 둠
 * - 팀이 상담팀 회의 화면에서 고치면 그 문구가 우선(guides 테이블, concept = 'intent:<id>')
 */
export interface Intent { id: string; label: string; question: string; answer: string; checks: string; triggers: RegExp }

export const INTENTS: Intent[] = [
  { id: 'self_study', label: '수업 필요성·독학 가능 여부', question: '수업을 꼭 들어야 하나요? 독학도 가능한가요?',
    answer: '저희 학원은 자기주도학습을 중심으로 운영하면서 학생에게 필요한 과목의 현장강의를 선택할 수 있도록 하고 있습니다. 학생마다 필요한 수업의 양이 다르기 때문에 기존에 어떻게 공부했는지, 어떤 과목의 보완이 필요한지를 확인한 후 학습 방향을 안내해 드리고 있습니다.',
    checks: '기존 독학 경험, 인강 활용 여부, 취약 과목, 희망 자습시간',
    triggers: /독학|자습\s?(위주|만|중심|시간)|수업\s?(을\s?)?(꼭|필수|안\s?들|선택|빼|안\s?듣)|인강|자기\s?주도/ },
  { id: 'tutoring_style', label: '과외형·개별 수업 선호', question: '판서형 강의보다는 과외형 수업이 잘 맞아요.',
    answer: '학생마다 수업을 이해하고 받아들이는 방식이 다를 수 있습니다. 저희는 현장강의 외에도 소그룹 수업과 1:1 수업 프로그램을 운영하고 있습니다. 어떤 과목에서 개별적인 설명이나 피드백이 필요한지 확인하면 학생에게 적합한 수업 방식을 안내해 드릴 수 있습니다.',
    checks: '과외 경험, 질문 빈도, 취약 단원, 개별 수업 필요성 및 비용',
    triggers: /과외|1\s?:\s?1|일대일|소그룹|개별\s?(수업|지도|관리|피드백)|판서|맞춤\s?수업|질의\s?응답|질문.{0,6}(받|할\s?수)/ },
  { id: 'prev_mgmt', label: '이전 학원 관리 불만', question: '이전 학원에서는 관리가 제대로 되지 않았어요.',
    answer: '이전에 학원을 다니면서 어떤 부분의 관리가 가장 아쉬웠을까요? 학습 계획을 세우는 부분인지, 계획대로 공부하는 과정인지, 과목별 피드백이 부족했던 것인지에 따라 필요한 관리 방식이 다를 수 있습니다. 해당 부분을 확인하고 저희 학원의 관리 프로그램과 연결해서 설명해 드리겠습니다.',
    checks: '이전 학원 불만, 학습 습관, 계획 이행 여부, 원하는 관리 강도',
    triggers: /(이전|전에|다니던|다니고\s?있는|기존|작년).{0,12}(학원|기숙|재종).{0,20}(관리|아쉬|불만|별로|안\s?(됐|되)|옮기|노후)|관리.{0,6}(때문에|부족|안\s?(돼|됐|되))|옮기고\s?싶/ },
  { id: 'comparing', label: '다른 학원과 비교 중', question: '다른 학원도 상담받고 결정하려고요.',
    answer: '여러 학원을 비교해 보시면서 학생에게 적합한 곳을 선택하는 것이 중요합니다. 비교하실 때 수업 방식과 자습시간, 학습관리 및 과목별 피드백이 어떻게 이루어지는지를 함께 확인해 보시면 좋겠습니다. 학생이 학원을 선택할 때 가장 중요하게 생각하는 부분은 어떤 것일까요?',
    checks: '비교학원, 학생과 학부모의 선택 기준, 결정 예정일',
    triggers: /비교|다른\s?(학원|기숙|곳)|타\s?(학원|기숙|지점)|알아보(는|고)|여러\s?(곳|군데|학원)|상담\s?받(고|아\s?보)|뭐가\s?다른|차이/ },
  { id: 'info_gap', label: '기숙학원·입시 정보 부족', question: '기숙학원이나 입시 정보를 잘 몰라요.',
    answer: '처음 기숙학원을 알아보시는 경우에는 학원별 운영 방식이나 수업 구성을 비교하기 어려우실 수 있습니다. 학생의 현재 성적과 학습 방법을 먼저 확인한 후 기숙학원의 학습 및 생활 방식, 필요한 수업과 비용 등을 순서대로 설명해 드리겠습니다.',
    checks: '현재 성적, 목표, 기숙 생활 경험 유무, 결정 시기',
    triggers: /처음.{0,8}(알아|기숙|재수)|잘\s?(몰|모르)|정보(가|를)?\s?(없|부족|모르)|입시\s?(정보|제도|전략)|어떻게\s?(진행|운영|되는)|시스템\s?(이|을)?\s?(궁금|문의)|수업\s?시스템|표준\s?일과/ },
  { id: 'cost', label: '수업료·비용 부담', question: '수업료가 얼마인가요? 비용이 부담돼요.',
    answer: '수업료는 학생이 선택하는 코스(기본·표준·밀착)와 필요한 수업에 따라 달라집니다. 학생에게 필요한 관리 수준과 수업을 먼저 확인한 뒤 정확한 금액과 지금 적용할 수 있는 할인 조건을 안내해 드리겠습니다. [확인: 이번 주 기준 코스별 금액·할인 조건]',
    checks: '예산, 분납 희망 여부, 할인 대상 여부, 비용 결정권자',
    triggers: /비용|가격|수업료|수강료|학원비|금액|얼마|비싸|부담|분납|할인|장학/ },
  { id: 'results', label: '성적 향상·입시 결과 기대', question: '들어가면 성적이 오를까요? 결과는 좋은가요?',
    answer: '성적이 얼마나 오르는지는 학생의 현재 위치와 공부하는 양, 취약 과목에 따라 달라서 미리 단정해서 말씀드리기는 어렵습니다. 대신 지금 성적과 목표를 확인하고, 비슷한 성적대 학생들이 어떤 방식으로 공부했는지를 함께 안내해 드리겠습니다. [확인: 공개 가능한 성적 향상 사례]',
    checks: '현재 등급(과목별), 목표 대학·등급, 취약 과목, 이전 학습량',
    triggers: /결과|성적.{0,6}(오르|향상|올라)|합격|실적|효과|등급/ },
  { id: 'schedule', label: '입소 시기·일정', question: '언제부터 입소할 수 있나요?',
    answer: '학생이 원하는 시작 시기와 지금 학습 상황을 먼저 확인한 뒤, 가장 빠르게 입소할 수 있는 반과 일정을 안내해 드리겠습니다. [확인: 이번 주 기준 개강·조기 입소 일정]',
    checks: '희망 입소 시기, 수능 응시 여부, 성적 발표 후 결정 여부',
    triggers: /개강|입소\s?(일|시기|가능|희망|날짜)|빠른\s?반|언제\s?(부터|시작|들어)|조기\s?선발|중도\s?입소|일정/ },
  { id: 'dorm_life', label: '기숙사·생활 걱정', question: '기숙사 생활은 어떤가요? 남녀가 분리되어 있나요?',
    answer: '처음 기숙 생활을 하는 학생은 생활 환경을 가장 많이 걱정합니다. 숙소 구성과 생활 규칙, 식사와 건강 관리를 순서대로 설명드리고, 방문상담 때 생활 공간을 직접 보여 드리겠습니다. [확인: 남녀 생활 공간 분리 방식·숙소 타입]',
    checks: '기숙 생활 경험, 생활 면에서 걱정되는 점, 식사·건강 관련 요청',
    triggers: /기숙사|숙소|남녀|남여|생활|식사|급식|방\s?배정|룸/ },
  { id: 'phone_rules', label: '휴대폰·외출·생활 규칙', question: '휴대폰이나 외출·외박은 어떻게 관리하나요?',
    answer: '공부에 집중할 수 있도록 휴대폰과 외출·외박은 정해진 기준에 따라 관리하고 있습니다. 학생이 걱정하는 부분이 연락 문제인지, 생활 규칙의 강도인지 확인한 뒤 자세히 안내해 드리겠습니다. [확인: 휴대폰 보관·외박 주기 규정]',
    checks: '학생의 휴대폰 사용 습관, 보호자 연락 필요, 원하는 관리 강도',
    triggers: /휴대폰|핸드폰|폰|외출|외박|체벌|벌점|규칙|통제/ },
  { id: 'wait_score', label: '성적 발표 후 결정', question: '수능 성적 나오면 결정할게요.',
    answer: '성적을 보고 결정하시는 것이 좋습니다. 성적 발표 직후에는 반 배정과 입소 일정이 빠르게 정해지므로, 발표 다음 날 연락드려 성적에 맞는 반과 일정을 바로 안내해 드려도 될까요?',
    checks: '가채점 결과, 성적 발표 후 연락 가능한 날짜·시간, 희망 반',
    triggers: /성적.{0,8}(나오|발표|보고)|가채점|수능\s?(끝|보고|이후|후)|결과\s?(보고|나오|후)/ },
  { id: 'family', label: '가족과 상의 후 결정', question: '부모님(가족)과 상의해 보고 연락드릴게요.',
    answer: '중요한 결정이니 함께 상의하시는 것이 좋습니다. 상의하실 때 도움이 되도록 오늘 말씀드린 내용을 정리해 보내 드리고, 가능하시면 학생과 보호자가 함께 방문상담을 받으시는 것을 권해 드립니다.',
    checks: '최종 결정권자, 상의 후 연락 예정일, 동반 방문 가능 여부',
    triggers: /상의|남편|아내|아버님과|어머님과|부모님과|가족과|의논/ },
];

export interface IntentWeek {
  id: string; label: string; question: string; answer: string; checks: string; teamEdited: boolean;
  customers: number; prevCustomers: number; phrasings: string[];
}

/** 해당 기간 상담 기록에서 의도 유형별 고객 수와 실제 표현. 고객 질문·메모·재컨택 내용 모두 대상(상담원 안내 문장은 제외) */
export function intentsInRange(ctx: Ctx, from: string, to: string, guides: { concept: string; question: string; answer: string; checks?: string | null }[] = []): IntentWeek[] {
  const prevFrom = shift(from, -7), prevTo = shift(to, -7);
  const count = (f: string, t: string) => {
    const m = new Map<string, { cs: Set<number>; ph: Map<string, number> }>();
    for (const a of ctx.activities) {
      if (!a.date || a.date < f || a.date > t) continue;
      if (a.source === 'status') continue; // '상태: 등록' 같은 시스템 문구 제외
      const texts = a.source === 'recontact' ? [a.text.replace(/^재컨택 결과:\s*/, '')]
        : a.segments.length ? a.segments.filter(s => s.role !== 'guidance').map(s => s.text) : [a.text];
      for (const tx of texts) for (const it of INTENTS) if (it.triggers.test(tx)) {
        const e = m.get(it.id) ?? { cs: new Set(), ph: new Map() };
        e.cs.add(a.customerId); const k = tx.trim(); e.ph.set(k, (e.ph.get(k) ?? 0) + 1); m.set(it.id, e);
      }
    }
    return m;
  };
  const cur = count(from, to), prev = count(prevFrom, prevTo);
  return INTENTS.filter(it => cur.has(it.id)).map(it => {
    const g = guides.find(x => x.concept === `intent:${it.id}`);
    const e = cur.get(it.id)!;
    return {
      id: it.id, label: it.label,
      question: g?.question || it.question, answer: g?.answer || it.answer, checks: (g?.checks ?? '') || it.checks, teamEdited: !!g,
      customers: e.cs.size, prevCustomers: prev.get(it.id)?.cs.size ?? 0,
      phrasings: [...e.ph.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 3).map(([t]) => t.replace(/\s*후\s*종료$/, '')),
    };
  }).sort((a, b) => b.customers - a.customers);
}

function shift(d: string, n: number) {
  const t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}
