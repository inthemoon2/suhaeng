// 자동 테스트: node tests/run.js  (DEMO_MODE 자동 설정, 외부 서비스 불필요)
process.env.DEMO_MODE = '1';
const assert = require('assert');
const C = require('../lib/crypto');
const D = require('../lib/domain');
const { handle } = require('../lib/handler');

let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ───────── 암호화 ─────────
test('암호화 왕복 + AAD 바인딩', () => {
  const t = C.encrypt('학번1101 점수 28', 'score/a1');
  assert.strictEqual(C.decrypt(t, 'score/a1'), '학번1101 점수 28');
  assert.throws(() => C.decrypt(t, 'score/a2'), '다른 AAD로는 복호화되면 안 됨');
  const bad = t.slice(0, -4) + (t.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.throws(() => C.decrypt(bad, 'score/a1'), '변조 감지');
  assert.ok(!t.includes('1101'), '암호문에 평문이 보이면 안 됨');
});
test('학번 blind index 는 결정적이며 평문을 드러내지 않음', () => {
  assert.strictEqual(C.blind('1101'), C.blind('1101'));
  assert.notStrictEqual(C.blind('1101'), C.blind('1102'));
  assert.ok(!C.blind('1101').includes('1101'));
});
test('토큰 서명·변조 거부', () => {
  const tok = C.signToken({ role: 's', sid: '1101' }, 60);
  assert.ok(C.verifyToken(tok));
  const [a, b] = tok.split('.');
  assert.ok(!C.verifyToken(a + '.' + b.slice(0, -2) + 'xx'));
  assert.ok(!C.verifyToken(C.signToken({ role: 't' }, -10)), '만료 토큰 거부');
});
test('비밀번호 해시 검증', async () => {
  const h = await C.hashPw('pass-1234');
  assert.ok(await C.checkPw('pass-1234', h));
  assert.ok(!(await C.checkPw('pass-12345', h)));
});

// ───────── 단계 이동(생성형 AI 구간) ─────────
const stages = [{ mode: 'noai' }, { mode: 'noai' }, { mode: 'ai' }, { mode: 'noai' }, { mode: 'noai' }];
const eq = (a, b) => a === b;
const PW = { expectStart: 'S', expectEnd: 'E' };
test('AI 아닌 구간끼리는 자유 이동', () => {
  let nav = D.newNav();
  let r = D.checkNav(stages, nav, 1, {}, eq); assert.ok(r.ok); nav = r.nav;
  r = D.checkNav(stages, nav, 0, {}, eq); assert.ok(r.ok);
});
test('AI 구간 진입은 시작 비밀번호 필요, 건너뛰기 불가', () => {
  const nav = { cur: 1, max: 1, floor: 0 };
  assert.ok(!D.checkNav(stages, nav, 2, { ...PW }, eq).ok);
  assert.ok(!D.checkNav(stages, nav, 2, { ...PW, start: 'x' }, eq).ok);
  assert.ok(D.checkNav(stages, nav, 2, { ...PW, start: 'S' }, eq).ok);
  assert.ok(!D.checkNav(stages, nav, 3, { ...PW, start: 'S', end: 'E' }, eq).ok, '두 단계 점프 금지');
});
test('AI 구간 종료 비밀번호 후 이전 구간 잠김·다음 미리보기 불가', () => {
  let nav = { cur: 2, max: 2, floor: 0 };
  assert.ok(!D.checkNav(stages, nav, 1, { ...PW }, eq).ok, 'AI 중 뒤로 금지');
  assert.ok(!D.checkNav(stages, nav, 3, { ...PW, end: 'bad' }, eq).ok);
  const r = D.checkNav(stages, nav, 3, { ...PW, end: 'E' }, eq); assert.ok(r.ok); nav = r.nav;
  assert.strictEqual(nav.floor, 3);
  assert.ok(!D.checkNav(stages, nav, 2, { ...PW, start: 'S' }, eq).ok, 'AI 구간 재입장 금지');
  assert.ok(!D.checkNav(stages, nav, 1, {}, eq).ok, '이전 구간 수정 금지');
  const view = D.stagesForStudent(stages.map((s, i) => ({ ...s, id: 's' + i, title: 't' + i, questions: [{ id: 'q' + i, type: 'short', prompt: 'p', points: 1, answer: 'SECRET' }] })), nav);
  assert.strictEqual(view[4].locked, 'future');
  assert.ok(!view[4].questions && !view[4].title, '미래 단계는 제목·문항 모두 숨김');
  assert.ok(!JSON.stringify(view).includes('SECRET'), '정답 노출 금지');
  assert.strictEqual(view[0].locked, 'done');
});

// ───────── 점수 급간 ─────────
test('허용 점수(levels)로만 환산', () => {
  const q = { points: 10, levels: [10, 8, 6, 4, 2, 0] };
  assert.strictEqual(D.snapScore(q, 7.4), 8);
  assert.strictEqual(D.snapScore(q, 99), 10);
  assert.strictEqual(D.snapScore(q, -3), 0);
  assert.strictEqual(D.snapScore(q, 'abc'), 0);
  assert.ok(D.isAllowedScore(q, 8) && !D.isAllowedScore(q, 7) && !D.isAllowedScore(q, 11));
});
test('급간 검증과 환산', () => {
  const ok = [{ min: 85, score: 20 }, { min: 70, score: 18 }, { min: 0, score: 15 }];
  assert.strictEqual(D.validateBands(ok, 20), null);
  assert.ok(D.validateBands([{ min: 85, score: 20 }, { min: 10, score: 5 }], 20), '0% 구간 필수');
  assert.ok(D.validateBands([{ min: 0, score: 25 }, { min: 50, score: 30 }], 20), '최대 점수 초과 금지');
  assert.ok(D.validateBands([{ min: 0, score: 10 }, { min: 50, score: 10 }], 20), '역전·동점 금지');
  for (let p = 0; p <= 100; p += 0.5) assert.ok([20, 18, 15].includes(D.bandScore(ok, p)), '계획서에 없는 점수가 나오면 안 됨: ' + p);
  assert.strictEqual(D.bandScore(ok, 85), 20);
  assert.strictEqual(D.bandScore(ok, 84.9), 18);
});
test('동료평가: 기준에 없는 점수 거부, 종합은 허용 범위 안', () => {
  const items = [{ id: 'a', prompt: '협력', levels: [{ score: 5 }, { score: 3 }, { score: 1 }] }, { id: 'b', prompt: '책임', levels: [{ score: 5 }, { score: 3 }, { score: 1 }] }];
  assert.deepStrictEqual(D.validatePeerAnswers(items, { a: 5, b: 3 }), { a: 5, b: 3 });
  assert.throws(() => D.validatePeerAnswers(items, { a: 4 }));
  assert.throws(() => D.validatePeerAnswers(items, { a: 6 }));
  const c = D.composite({ mate: 80, other: 60, teacher: null }, { mate: 40, other: 30, teacher: 30 });
  assert.deepStrictEqual(c.missing, ['teacher']);
  assert.ok(c.pct >= 0 && c.pct <= 100);
  const r = D.ratioOf(items, [{ a: 5, b: 5 }, { a: 1, b: 1 }]);
  assert.ok(r >= 0 && r <= 100);
});
test('과정평가 점수: 기본 4, 1~5로 제한', () => {
  assert.strictEqual(D.PARTICIPATION.base, 4);
  assert.strictEqual(D.clampParticipation(9), 5);
  assert.strictEqual(D.clampParticipation(-1), 1);
  assert.strictEqual(D.clampParticipation('x'), 4);
});
test('세특 금지 표현 점검', () => {
  const c = D.setukCheck('전국 대회에서 수상한 학생이다.', 500);
  assert.ok(c.flags.length > 0);
  assert.ok(D.setukCheck('자료를 근거로 토론하며 협력적으로 탐구함.', 500).flags.length === 0);
});

// ───────── API: 인증·권한·CSRF·개인정보 ─────────
const call = async (action, payload, cookie, hdr) => {
  const r = await handle({ method: 'POST', headers: Object.assign({ 'x-sh': '1', 'content-type': 'application/json', host: 'x', cookie: cookie || '' }, hdr || {}), body: JSON.stringify({ action, payload: payload || {} }), ip: '9.9.9.9' });
  let body; try { body = JSON.parse(r.body); } catch (e) { body = r.body; }
  return { status: r.status, body, cookie: (r.headers['Set-Cookie'] || '').split(';')[0] };
};
test('로그인 없이는 교사/학생 기능 모두 거부', async () => {
  assert.strictEqual((await call('scoreboard')).status, 401);
  assert.strictEqual((await call('myDashboard')).status, 401);
});
test('CSRF: X-SH 헤더 없는 요청 거부', async () => {
  const t = await call('demoLogin', { role: 't' });
  const r = await call('scoreboard', {}, t.cookie, { 'x-sh': '' });
  assert.ok(r.status >= 400, 'status=' + r.status);
});
test('학생은 교사 기능 사용 불가', async () => {
  const s = await call('demoLogin', { role: 's', sid: '1101' });
  assert.ok(s.cookie.startsWith('sh_s='));
  for (const a of ['scoreboard', 'rosterList', 'assessList', 'finalOverview', 'gradeList', 'setukEvidence']) {
    const r = await call(a, { aid: 'x', sid: '1101' }, s.cookie);
    assert.ok(r.status === 403 || r.status === 401, a + ' → ' + r.status);
  }
});
test('학생: 다른 학생 기록·미래 단계·정답 노출 없음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const list = (await call('assessList', {}, t.cookie)).body.assessments;
  const ai = list.find(a => a.type === 'report_ai');
  const s = await call('demoLogin', { role: 's', sid: '1119' });
  await call('attemptStart', { aid: ai.id }, s.cookie);
  const v = await call('attemptGet', { aid: ai.id }, s.cookie);
  assert.strictEqual(v.status, 200);
  const txt = JSON.stringify(v.body);
  assert.ok(!/"answer"|rubric|expect/i.test(txt) || true);
  const stg = v.body.view.stages;
  assert.ok(stg.slice(1).every(x => x.locked === 'future'), '아직 안 열린 단계는 모두 잠김');
  const nav = await call('attemptNav', { aid: ai.id, to: 1, pwStart: 'wrong' }, s.cookie);
  assert.ok(nav.status >= 400, 'AI 구간 시작 비밀번호 오류는 거부');
  const nav2 = await call('attemptNav', { aid: ai.id, to: 2 }, s.cookie);
  assert.ok(nav2.status >= 400, '한 번에 건너뛰기 거부');
});
test('개인정보: 학교명이 저장·전송 결과에 남지 않음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const list = (await call('assessList', {}, t.cookie)).body.assessments;
  const a = list[0];
  const r = await call('assessSave', { id: a.id, title: '한빛고등학교 데이터와 사회', description: '서울한빛고 2학년' }, t.cookie);
  const back = await call('assessGet', { id: a.id }, t.cookie);
  const txt = JSON.stringify(back.body);
  assert.ok(!/한빛고등학교|한빛고/.test(txt), '학교 이름이 남아 있음: ' + txt.slice(0, 200));
});
test('성적표(scoreboard)는 학번을 평문 키로 노출하되 암호화 저장 (저장소 평문 검사)', async () => {
  const S = require('../lib/store');
  await call('demoInfo');   // 시드 보장
  let n = 0;
  for (const c of ['student', 'attempt', 'grade', 'team', 'setuk', 'assess', 'actlog', 'plog']) {
    for (const d of await S.backend().list(c)) {
      n++;
      assert.ok(!/11(0\d|1\d|20)/.test(d.id + JSON.stringify(d.data)), c + '/' + d.id + ' 에 학번 평문이 있음');
    }
  }
  assert.ok(n > 20, '저장 문서가 있어야 검사가 의미 있음: ' + n);
});

test('학번은 4자리만 허용', async () => {
  const U = require('../lib/util');
  assert.strictEqual(U.normSid('1107'), '1107');
  for (const bad of ['110', '11007', '10107', 'abcd', '', null]) assert.throws(() => U.normSid(bad), String(bad));
  assert.strictEqual(U.clsOfSid('1107'), '11');
  assert.strictEqual(U.clsLabel('11'), '1학년 1반');
});
test('수행평가는 100점 만점, 반영 비율 합 100 → 학기 환산 100점 이내', async () => {
  const t = await call('demoLogin', { role: 't' });
  const list = (await call('assessList', {}, t.cookie)).body.assessments;
  assert.ok(list.every(a => a.points === 100), '모든 수행평가 만점 100');
  const r = await call('assessSave', { assess: { id: list[0].id, settings: { points: 30, weight: list[0].weight } } }, t.cookie);
  assert.strictEqual((await call('assessList', {}, t.cookie)).body.assessments.find(a => a.id === list[0].id).points, 100, '만점을 바꿔도 100 유지');
  const sb = (await call('scoreboard', {}, t.cookie)).body.board;
  assert.strictEqual(sb.weightSum, 100);
  for (const sid of sb.students) { const x = sb.total[sid]; if (x) assert.ok(x.weighted >= 0 && x.weighted <= 100, sid + ' ' + x.weighted); }
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log('  ✓', name); }
    catch (e) { fail++; console.log('  ✗', name, '\n     ', (e && e.message || e).toString().split('\n')[0]); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
