'use strict';
// 체험(데모) 모드용 가상 데이터: 학생 20명(1학년 1반 1101~1120) + 수행평가 3종
// ※ 실제 학생 정보가 아닌 가상의 학번입니다. DEMO_MODE=1 일 때만 메모리에 만들어집니다.
const S = require('./store');
const C = require('./crypto');
const AI = require('./ai');
const U = require('./util');

const FIELDS = [
  ['의료·보건', '의예과'], ['의료·보건', '간호학과'], ['의료·보건', '약학과'], ['의료·보건', '물리치료학과'], ['공학·IT', '컴퓨터공학과'],
  ['공학·IT', '인공지능학과'], ['공학·IT', '소프트웨어학과'], ['공학·IT', '전자공학과'], ['환경·에너지', '환경공학과'], ['환경·에너지', '에너지공학과'],
  ['환경·에너지', '지구과학교육과'], ['환경·에너지', '식품공학과'], ['사회·교육', '교육학과'], ['사회·교육', '심리학과'], ['사회·교육', '사회복지학과'],
  ['사회·교육', '행정학과'], ['예술·미디어', '시각디자인학과'], ['예술·미디어', '영상학과'], ['예술·미디어', '건축학과'], ['예술·미디어', '게임콘텐츠학과']
];

async function seed() {
  const { A } = require('./handler');
  const T = { role: 't' };
  const sids = Array.from({ length: 20 }, (_, i) => '11' + String(i + 1).padStart(2, '0'));
  const stu = sid => ({ role: 's', sid, bi: U.bi(sid) });
  const pinHash = C.hashPw('demo-pin-1234');
  await S.putDoc('meta', 'cfg', { term: '체험 학기 (가상 데이터)', createdAt: U.now() });
  for (const sid of sids) await S.putDoc('student', U.bi(sid), { sid, cls: U.clsOfSid(sid), pinHash, mustChange: false, created: U.now() });

  // ── ① 문제 풀이형 ──
  let r = await A.assessCreate.fn({ type: 'solve', title: '데이터와 사회 단원 평가' }, T);
  const a1 = r.assess.id;
  const sheet1 = AI.normalizeSheet({
    title: '데이터와 사회', intro: '문제를 읽고 답하세요. 다른 창이나 복사·붙여넣기는 기록됩니다.', stages: [{
      title: '문제 풀이', mode: 'noai', questions: [
        { type: 'mcq', prompt: '다음 중 개인정보 비식별화 방법이 아닌 것은?', choices: ['가명처리', '범주화', '데이터 삭제', '원본 공개'], points: 10, answerKey: '원본 공개', levels: [10, 0] },
        { type: 'mcq', prompt: '데이터 편향이 생기는 가장 직접적인 원인은?', choices: ['표본이 한쪽으로 치우침', '컴퓨터 속도', '화면 크기', '파일 이름'], points: 10, answerKey: '표본이 한쪽으로 치우침', levels: [10, 0] },
        { type: 'short', prompt: '결측치를 처리하는 방법 두 가지를 쓰세요.', points: 20, answerKey: '삭제 평균 대체 보간', rubric: '두 가지 이상 정확히 쓰면 만점', levels: [20, 15, 10, 5, 0] },
        { type: 'long', prompt: '데이터 수집 과정에서 지켜야 할 윤리적 원칙을 사례와 함께 설명하세요.', points: 30, answerKey: '동의 최소수집 목적 보안 익명화', rubric: '원칙 2개 이상, 사례, 이유', criteria: [{ name: '원칙 이해', points: 15, levels: [15, 10, 5, 0] }, { name: '사례 적절성', points: 10, levels: [10, 7, 4, 0] }, { name: '논리·표현', points: 5, levels: [5, 3, 1, 0] }] },
        { type: 'long', prompt: '우리 학교 급식 잔반을 줄이기 위해 어떤 데이터를 모으고 어떻게 분석할지 계획을 쓰세요.', points: 30, answerKey: '잔반량 메뉴 요일 선호도 분석 개선', rubric: '데이터 종류, 분석 방법, 활용', criteria: [{ name: '데이터 선정', points: 10, levels: [10, 7, 4, 0] }, { name: '분석 방법', points: 10, levels: [10, 7, 4, 0] }, { name: '활용 방안', points: 10, levels: [10, 7, 4, 0] }] }
      ]
    }]
  }, 'solve');
  await A.assessSave.fn({ assess: { id: a1, title: sheet1.title, intro: sheet1.intro, stages: sheet1.stages, status: 'open', settings: { points: 100, weight: 30, durationMin: 25, leaveDetect: true, deductUnit: 2, deductReason: '(체험 데이터) 계획안의 감점 규정 예시', autoDeduct: false, startPw: '' } } }, T);

  // ── ② 보고서형(중간에 생성형 AI) ──
  r = await A.assessCreate.fn({ type: 'report_ai', title: '생성형 AI 활용 탐구 보고서' }, T);
  const a2 = r.assess.id;
  const sheet2 = AI.normalizeSheet({
    title: '생성형 AI 활용 탐구 보고서', intro: '1단계와 3단계에서는 생성형 AI를 쓸 수 없어요. 2단계는 선생님이 알려 주는 비밀번호로 입장합니다.', stages: [
      { title: '1단계 · 나의 생각 정리 (AI 금지)', mode: 'noai', intro: '스스로 먼저 생각해 보세요.', questions: [{ type: 'long', prompt: '기후 위기를 줄이기 위해 학교에서 실천할 수 있는 방법을 내 생각으로 쓰세요.', points: 30, answerKey: '에너지 절약 분리배출 텀블러 캠페인', rubric: '구체성·실현 가능성', levels: [30, 24, 18, 12, 6, 0] }] },
      { title: '2단계 · 생성형 AI 활용', mode: 'ai', intro: '생성형 AI에게 질문해 내 생각을 보완하세요. 대화 공유 링크와 핵심 프롬프트 캡처를 올립니다.', aiHint: 'ChatGPT·Gemini·Claude 등 사용 가능', questions: [{ type: 'long', prompt: 'AI에게서 얻은 새로운 아이디어와 그 중 내가 선택한 것을 정리하세요.', points: 30, answerKey: '아이디어 선택 이유', rubric: '선택의 근거', levels: [30, 24, 18, 12, 6, 0] }] },
      { title: '3단계 · 비판적 검토 (AI 금지)', mode: 'noai', intro: 'AI의 답을 검증하고 최종 의견을 쓰세요.', questions: [{ type: 'long', prompt: 'AI 답변에서 사실 확인이 필요했던 부분과 확인 방법, 최종 결론을 쓰세요.', points: 40, answerKey: '출처 확인 검증 결론', rubric: '검증 과정의 타당성', levels: [40, 32, 24, 16, 8, 0] }] }
    ]
  }, 'report_ai');
  const s2 = sheet2.stages;
  await A.assessSave.fn({ assess: { id: a2, title: sheet2.title, intro: sheet2.intro, stages: s2, status: 'open', settings: { points: 100, weight: 30, durationMin: 0, leaveDetect: true, deductUnit: 2, autoDeduct: false } } }, T);
  const saved2 = await S.getDoc('assess', a2);
  const aiStage = saved2.stages[1];
  await A.assessSave.fn({ assess: { id: a2 }, secrets: { [aiStage.id]: { start: 'ai-start', end: 'ai-end' } } }, T);

  // 응시 기록(제출·작성 중·미응시 섞기)
  const ansFor = q => {
    const base = '학교에서는 불필요한 전등 끄기, 분리배출 철저히 하기, 일회용품 줄이기 캠페인을 할 수 있다고 생각한다. 구체적으로 점심시간 교실 소등과 텀블러 사용을 실천하고 그 결과를 기록해 개선하면 좋다.';
    if (q.type === 'mcq') return q.answerKey && q.choices ? String(q.choices.indexOf(q.answerKey)) : '0';
    if (q.type === 'short') return '결측치는 삭제하거나 평균값으로 대체하는 방법이 있고 보간으로 채우기도 한다.';
    return base + ' 개인정보는 동의를 받고 최소한만 수집하며 익명화하여 보호해야 한다.';
  };
  const full1 = (await S.getDoc('assess', a1));
  for (let i = 0; i < 16; i++) {
    const sid = sids[i], u = stu(sid);
    await A.attemptStart.fn({ aid: a1 }, u);
    const answers = {};
    full1.stages[0].questions.forEach((q, j) => { if (i < 12 || j < 2) answers[q.id] = (i % 5 === 4 && q.type !== 'mcq') ? '잘 모르겠다' : ansFor(q); });
    await A.attemptSave.fn({ aid: a1, answers }, u);
    if (i === 2) for (const t of ['hidden', 'blur', 'paste']) { await A.eventLog.fn({ aid: a1, type: t, detail: '데모', severity: 'violation' }, u); await new Promise(x => setTimeout(x, 5)); }
    if (i === 2) { /* 같은 종류 연속 기록 방지(1.5초)를 우회하기 위해 서로 다른 종류를 사용 */ }
    if (i === 6) await A.eventLog.fn({ aid: a1, type: 'fullscreen_exit', detail: '데모', severity: 'violation' }, u);
    if (i === 8) await A.eventLog.fn({ aid: a1, type: 'blur', detail: '1초 미만', severity: 'info', ms: 900 }, u);
    if (i < 12) await A.attemptSubmit.fn({ aid: a1 }, u);
    else await A.beat.fn({ aid: a1, away: i === 13, stage: 0 }, u);
  }
  for (const sid of sids.slice(0, 6)) await A.gradeRun.fn({ aid: a1, sid }, T);
  // 교사가 한 문항 점수를 직접 고친 예
  const g0 = await A.gradeGet.fn({ aid: a1, sid: sids[1] }, T);
  const qLong = g0.stages[0].questions.find(q => q.type === 'long');
  await A.gradeSet.fn({ aid: a1, sid: sids[1], qid: qLong.id, areas: { '사례 적절성': 10 }, reason: '사례가 구체적이라 상향' }, T);

  const full2 = await S.getDoc('assess', a2);
  for (let i = 0; i < 6; i++) {
    const sid = sids[i], u = stu(sid);
    await A.attemptStart.fn({ aid: a2 }, u);
    const st = full2.stages;
    await A.attemptSave.fn({ aid: a2, answers: { [st[0].questions[0].id]: ansFor(st[0].questions[0]) } }, u);
    if (i < 5) {
      await A.attemptNav.fn({ aid: a2, to: 1, pwStart: 'ai-start' }, u);
      await A.attemptSave.fn({ aid: a2, answers: { [st[1].questions[0].id]: 'AI가 제안한 \"교실 에너지 지킴이\" 아이디어를 선택했다. 실천 비용이 낮고 효과를 측정할 수 있기 때문이다.' }, evidence: { [st[1].id]: { links: ['https://example.com/share/demo-chat'], prompt: '고등학생이 교실에서 할 수 있는 에너지 절약 방법을 측정 가능한 목표와 함께 5가지 알려줘', note: '대화 중 1개 수치는 근거가 없어 제외' } } }, u);
    }
    if (i < 3) {
      await A.attemptNav.fn({ aid: a2, to: 2, pwEnd: 'ai-end' }, u);
      await A.attemptSave.fn({ aid: a2, answers: { [st[2].questions[0].id]: ansFor(st[2].questions[0]) + ' 통계 수치는 환경부 공개 자료로 확인했고 근거 없는 수치는 제외했다.' } }, u);
      await A.attemptSubmit.fn({ aid: a2 }, u);
    }
  }
  await A.gradeRun.fn({ aid: a2, sid: sids[0] }, T);

  // ── ③ 팀 프로젝트 ──
  r = await A.assessCreate.fn({ type: 'team', title: '사회문제 해결 팀 프로젝트' }, T);
  const a3 = r.assess.id;
  const base = await S.getDoc('assess', a3);
  const roleTasks = await AI.genRoleTasks({ plan: '', roles: base.team.roles, sessions: base.team.sessions });
  const items = await AI.genPeerQuestions({ plan: '', targets: base.team.peer.targets });
  await A.assessSave.fn({ assess: { id: a3, intro: '우리 동네의 사회문제를 생성형 AI와 함께 조사하고 해결 방안을 제안합니다.', plan: '사회문제 해결 팀 프로젝트: 역할별 활동지 3차시, 발표 2차시, 이해도 평가 1차시. 평가요소는 보고서(40), 이해도(20), 동료평가(20), 과정평가(20).', status: 'open', settings: { points: 100, weight: 40, leaveDetect: false }, team: { roleTasks, peer: Object.assign({}, base.team.peer, { items }) } } }, T);
  for (let i = 0; i < 20; i++) await S.putDoc('tprofile', a3 + ':' + U.bi(sids[i]), { sid: sids[i], field: FIELDS[i][0], major: FIELDS[i][1], t: U.now() });
  const sorted = sids.slice();
  const groups = [['의료·보건', 0, 4], ['공학·IT', 4, 8], ['환경·에너지', 8, 12], ['사회·교육', 12, 15], ['예술·미디어', 15, 20]];
  const roleIds = base.team.roles.map(x => x.id);
  let n = 0;
  for (const [area, s, e] of groups) {
    n++;
    const members = sorted.slice(s, e), roles = {};
    members.forEach((m, k) => { roles[m] = [roleIds[k % roleIds.length]]; });
    await S.putDoc('team', a3 + ':11-' + n, { id: '11-' + n, aid: a3, cls: '11', area, members, roles, ack: Object.fromEntries(members.map(m => [m, U.now()])), fields: {}, review: {}, status: 'forming', created: U.now() });
  }
  await A.teamPhase.fn({ aid: a3, phase: 'running', force: true }, T);
  // 팀 1~2 작성 내용 채우기
  const cfg3 = (await S.getDoc('assess', a3)).team;
  const pages = require('./actions_team').helpers.pagesOf(cfg3);
  for (const tn of [1, 2]) {
    const t = await S.getDoc('team', a3 + ':11-' + tn);
    for (const pg of pages) for (const f of pg.fields) {
      if (tn === 2 && !pg.open && pg.roleId !== 'lead') continue;
      const owner = pg.open ? t.members[0] : t.members.find(m => t.roles[m].includes(pg.roleId));
      if (!owner) continue;
      await A.tmFieldSave.fn({ aid: a3, page: pg.id, field: f.id, value: `[${t.area}] ${f.label.slice(0, 30)}에 대한 우리 팀의 정리: 생성형 AI로 조사한 뒤 출처를 확인하고 팀원과 토의해 정리했다.`, baseVer: 0 }, stu(owner));
    }
    await A.tmReview.fn({ aid: a3, page: 'plan', ok: true, note: '문제 정의가 구체적임', session: 1 }, stu(t.members.find(m => t.roles[m].includes('lead'))));
  }
  const t1 = await S.getDoc('team', a3 + ':11-1'), t2 = await S.getDoc('team', a3 + ':11-2');
  await A.tmSubmit.fn({ aid: a3, force: true }, stu(t1.members.find(m => t1.roles[m].includes('lead'))));
  await A.tmSubmit.fn({ aid: a3, force: true }, stu(t2.members.find(m => t2.roles[m].includes('lead'))));
  // 동료평가 몇 건
  const peerCfg = (await S.getDoc('assess', a3)).team.peer;
  const pick = (itemsArr, k) => Object.fromEntries(itemsArr.map((q, i) => [q.id, q.levels[(i + k) % 2].score]));
  for (const [k, sid] of t1.members.entries()) {
    const mate = {}; t1.members.filter(m => m !== sid).forEach((m, j) => mate[m] = pick(peerCfg.items.mate, j + k));
    const cl = {}; for (const tid of ['11-2', '11-3', '11-4', '11-5']) cl[tid] = pick(peerCfg.items.class, k);
    try { await A.peerSubmit.fn({ aid: a3, mate, class: cl }, stu(sid)); } catch (e) { /* 다른 팀이 제출 전이면 일부는 건너뜀 */ }
  }
  await A.peerTeacherSave.fn({ aid: a3, sids: t1.members, answers: pick(peerCfg.items.teacher, 0) }, T);
  // 차시 기록(과정 평가)
  for (const sid of t1.members) {
    await A.plogSet.fn({ aid: a3, sid, n: 1, score: 4, note: '' }, T);
  }
  await A.plogSet.fn({ aid: a3, sid: t1.members[0], n: 2, score: 5, note: '팀 회의를 이끌며 역할별 일정을 조정함' }, T);
  await A.plogSet.fn({ aid: a3, sid: t1.members[1], n: 2, score: 4, note: '자료 출처를 스스로 확인하고 수정함' }, T);
  await A.presSave.fn({ aid: a3, teamId: '11-2', text: '문제 정의가 분명하고 근거 자료가 좋았어요. 발표 속도를 조금만 늦춰 주세요.' }, T);
  await A.presSave.fn({ aid: a3, teamId: '11-2', text: '해결 방안이 현실적이었어요.' }, stu(sorted[0]));
  // 이해도 평가(하위 수행평가) 열기 + 응시 2명
  const quiz = await S.getDoc('assess', a3 + '_quiz');
  if (quiz) {
    await S.updateDoc('assess', quiz.id, q => { q.status = 'open'; });
    const qs = (await S.getDoc('assess', quiz.id));
    for (const sid of [t1.members[0], t1.members[1]]) {
      const u = stu(sid);
      await A.attemptStart.fn({ aid: quiz.id }, u);
      const v = (await A.attemptGet.fn({ aid: quiz.id }, u)).view;
      const ans = {}; v.stages.forEach(s => (s.questions || []).forEach(q => ans[q.id] = '내 역할의 책임과 다른 역할과의 협력 방법을 설명하면, 출처를 확인하고 소통하며 검증하는 것이 핵심이다.'));
      await A.attemptSave.fn({ aid: quiz.id, answers: ans }, u);
      await A.attemptSubmit.fn({ aid: quiz.id }, u);
      await A.gradeRun.fn({ aid: quiz.id, sid }, T);
    }
  }
}
module.exports = { seed };
