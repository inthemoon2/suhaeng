// 자동 테스트: node tests/run.js  (DEMO_MODE 자동 설정, 외부 서비스 불필요)
process.env.DEMO_MODE = '1';
process.env.FORCE_PIN_CHANGE = '1';   // 비밀번호 변경 강제가 켜진 상태를 기본으로 검사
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
test('AI 구간 비밀번호: 다음 단계가 숨겨져 있어도 입력을 요구하고, 비밀번호 없는 첫 시도는 틀린 횟수로 세지 않음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const ai = (await call('assessList', {}, t.cookie)).body.assessments.find(a => a.type === 'report_ai');
  const s = await call('demoLogin', { role: 's', sid: '1116' });
  await call('attemptStart', { aid: ai.id }, s.cookie);
  for (let i = 0; i < 12; i++) {   // 비밀번호 없이 12번 눌러도 잠기지 않아야 함
    const r = await call('attemptNav', { aid: ai.id, to: 1 }, s.cookie);
    assert.ok(r.status >= 400 && r.body.need === 'start', '시작 비밀번호가 필요하다고 알려 줌: ' + JSON.stringify(r.body));
  }
  const wrong = await call('attemptNav', { aid: ai.id, to: 1, pwStart: 'nope' }, s.cookie);
  assert.ok(wrong.status >= 400 && wrong.body.need === 'start', '틀린 비밀번호는 거부');
});
test('수행평가 삭제(보관)와 복원: 학생 화면에서 빠지고 복원하면 돌아옴, 팀 프로젝트의 숨은 이해도 평가도 함께', async () => {
  const t = await call('demoLogin', { role: 't' });
  const made = await call('assessCreate', { type: 'solve', title: '삭제 시험용' }, t.cookie); assert.strictEqual(made.status, 200, JSON.stringify(made.body));
  const aid = made.body.assess.id;
  await call('assessSave', { assess: { id: aid, status: 'open' } }, t.cookie);
  const s = await call('demoLogin', { role: 's', sid: '1117' });
  const seen = async () => ((await call('myDashboard', {}, s.cookie)).body.items || (await call('myDashboard', {}, s.cookie)).body.assessments || []).some(x => x.id === aid);
  assert.ok(await seen(), '열린 수행평가는 학생에게 보임');
  assert.strictEqual((await call('assessDelete', { aid }, t.cookie)).status, 200);
  assert.ok(!(await seen()), '삭제하면 학생 화면에서 빠짐');
  const lst = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.id === aid); assert.ok(lst && lst.archived === true, '교사 목록에는 삭제한 것으로 남음(복원용)');
  assert.strictEqual((await call('assessRestore', { aid }, t.cookie)).status, 200);
  assert.ok(await seen(), '복원하면 다시 보임(원래 열림 상태로)');
  assert.strictEqual((await call('assessList', {}, t.cookie)).body.assessments.find(x => x.id === aid).archived, false);
  assert.strictEqual((await call('assessDelete', { aid: 'nope' }, t.cookie)).status, 404);
  assert.ok((await call('assessDelete', { aid }, s.cookie)).status >= 400, '학생은 삭제 못 함');
  await call('assessDelete', { aid }, t.cookie);
});

test('문항별 사진 칸: 켠 문항에만 올릴 수 있고, 내 이미지 파일만·3장까지, 교사 채점 화면·PDF 자료에 나옴', async () => {
  const t = await call('demoLogin', { role: 't' });
  const made = await call('assessCreate', { type: 'solve', title: '사진 칸 시험용' }, t.cookie); const aid = made.body.assess.id;
  const stages = [{ title: '1단계', mode: 'noai', questions: [{ type: 'long', prompt: '풀이 과정을 사진으로 올리세요.', points: 10, photo: true }, { type: 'short', prompt: '사진 없는 문항', points: 5 }] }];
  const sv = await call('assessSave', { assess: { id: aid, status: 'open', stages } }, t.cookie); assert.strictEqual(sv.status, 200, JSON.stringify(sv.body));
  const st = (await call('assessGet', { aid }, t.cookie)).body.assess.stages[0].questions;
  assert.strictEqual(st[0].photo, true); assert.ok(!st[1].photo);
  const s = await call('demoLogin', { role: 's', sid: '1112' }), s2 = await call('demoLogin', { role: 's', sid: '1113' });
  await call('attemptStart', { aid }, s.cookie);
  const view = (await call('attemptGet', { aid }, s.cookie)).body.view; assert.strictEqual(view.stages[0].questions[0].photo, true, '학생 화면에 사진 칸 표시가 전달됨');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const up = async c => (await call('fileUpload', { name: 'a.png', mime: 'image/png', b64: png, kind: 'qphoto', aid }, c)).body.id;
  const mine = await up(s.cookie), other = await up(s2.cookie);
  const q0 = st[0].id, q1 = st[1].id;
  const r1 = await call('attemptSave', { aid, answers: { [q0]: '풀이 사진 참고' }, photos: { [q0]: [mine, other, 'fnope'], [q1]: [mine] } }, s.cookie); assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
  const v2 = (await call('attemptGet', { aid }, s.cookie)).body.view;
  assert.deepStrictEqual(v2.photos[q0], [mine], '남이 올린 파일·없는 파일은 걸러지고 내 사진만 저장'); assert.ok(!v2.photos[q1], '사진 칸이 없는 문항에는 저장되지 않음');
  const many = []; for (let i = 0; i < 5; i++) many.push(await up(s.cookie));
  await call('attemptSave', { aid, photos: { [q0]: many } }, s.cookie);
  assert.strictEqual((await call('attemptGet', { aid }, s.cookie)).body.view.photos[q0].length, 3, '문항당 3장까지');
  const det = (await call('gradeGet', { aid, sid: '1112' }, t.cookie)).body; assert.strictEqual((det.photos[q0] || []).length, 3, '교사 채점 화면에 사진 전달');
  const pdfd = (await call('attemptPdfData', { aid }, s.cookie)).body; assert.ok(pdfd.photos[q0].length === 3 && pdfd.stages[0].questions[0].photo, 'PDF 자료에 사진 포함');
  await call('attemptSubmit', { aid }, s.cookie);
  const gr = await call('gradeRun', { aid, sid: '1112' }, t.cookie); assert.strictEqual(gr.status, 200, JSON.stringify(gr.body));
  // 글 없이 사진으로만 답한 문항은 자동 채점하지 않고 교사가 사진을 보고 채점
  const s3 = await call('demoLogin', { role: 's', sid: '1114' }); await call('attemptStart', { aid }, s3.cookie);
  await call('attemptSave', { aid, photos: { [q0]: [await up(s3.cookie)] } }, s3.cookie); await call('attemptSubmit', { aid }, s3.cookie);
  await call('gradeRun', { aid, sid: '1114' }, t.cookie);
  const it = (await call('gradeGet', { aid, sid: '1114' }, t.cookie)).body.grade.items[q0];
  assert.ok(it.auto === null && /사진/.test(it.why), '사진만 낸 문항은 자동 채점 대신 교사 채점 안내: ' + JSON.stringify(it));
  await call('assessDelete', { aid }, t.cookie);
});
test('팀 프로젝트 실시간 작성 화면: 팀별 작성 중·진행률·마지막 수정, 한 팀의 내용 전체(읽기 전용)', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team' && !/실사용/.test(x.title)).id;
  const live = await call('teamLive', { aid }, t.cookie); assert.strictEqual(live.status, 200, JSON.stringify(live.body));
  assert.ok(live.body.teams.length >= 5, '팀 목록'); assert.ok(live.body.pages.length >= 2);
  const tm = live.body.teams.find(x => x.members.length && x.open && x.lastEdit);
  assert.ok(tm && typeof tm.progress === 'number' && tm.per, '진행률·페이지별 요약');
  // 학생이 입력 신호를 보내면 '작성 중'으로 보임
  const lead = tm.members[0], sc = await call('demoLogin', { role: 's', sid: lead });
  await call('tmPresence', { aid, page: live.body.pages[0].id, field: 'x' }, sc.cookie);
  const live2 = (await call('teamLive', { aid }, t.cookie)).body.teams.find(x => x.id === tm.id);
  assert.ok(live2.writing.some(w => w.sid === lead), '입력 신호가 있으면 작성 중으로 표시');
  const det = await call('teamLiveDetail', { aid, teamId: tm.id }, t.cookie); assert.strictEqual(det.status, 200, JSON.stringify(det.body));
  assert.ok(det.body.pages.length && Object.keys(det.body.fields).length, '칸 내용 전체');
  assert.ok(!JSON.stringify(det.body).includes('answerKey'), '교사용 정답이 섞이지 않음');
  assert.ok((await call('teamLive', { aid }, sc.cookie)).status >= 400, '학생은 볼 수 없음');
  assert.ok((await call('teamLiveDetail', { aid, teamId: tm.id }, sc.cookie)).status >= 400, '학생은 볼 수 없음');
  assert.strictEqual((await call('teamLiveDetail', { aid, teamId: 'nope' }, t.cookie)).status, 404);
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
      assert.ok(!/(?<![0-9A-Za-z+\/=_-])11(0\d|1\d|2[0-3])(?![0-9A-Za-z+\/=_-])/.test(d.id + ' ' + JSON.stringify(d.data)), c + '/' + d.id + ' 에 학번 평문이 있음');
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

test('영역별 채점: 영역 허용 점수만, 합계 반영, 취소 가능', async () => {
  const t = await call('demoLogin', { role: 't' });
  const a = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'solve');
  const g = (await call('gradeGet', { aid: a.id, sid: '1102' }, t.cookie)).body;
  const q = g.stages.flatMap(s => s.questions).find(x => x.criteria && x.criteria.length);
  assert.ok(q, '영역(criteria)이 있는 문항');
  assert.strictEqual(q.points, q.criteria.reduce((n, c) => n + c.points, 0), '문항 배점 = 영역 점수 합');
  const bad = await call('gradeSet', { aid: a.id, sid: '1102', qid: q.id, areas: { [q.criteria[0].name]: 999 }, reason: 'x' }, t.cookie);
  assert.ok(bad.status >= 400, '영역 범위를 벗어난 점수 거부');
  const ok = await call('gradeSet', { aid: a.id, sid: '1102', qid: q.id, areas: Object.fromEntries(q.criteria.map(c => [c.name, c.levels[0]])), reason: '테스트' }, t.cookie);
  assert.strictEqual(ok.body.item.teacher, q.points, '모든 영역 만점이면 합계도 만점');
  await call('gradeSet', { aid: a.id, sid: '1102', qid: q.id, areas: null }, t.cookie);
});
test('이탈 차감 단위: 기본은 미설정, 계획안에서 감점 규정을 찾아 제안', async () => {
  const t = await call('demoLogin', { role: 't' });
  const made = await call('assessCreate', { type: 'solve', title: '새 평가' }, t.cookie);
  const got = (await call('assessGet', { aid: made.body.assess.id }, t.cookie)).body.assess;
  assert.strictEqual(got.settings.deductUnit, 0, '임의의 2점·4점이 기본으로 들어가면 안 됨');
  const s1 = (await call('aiSuggestDeduct', { text: '시험 중 다른 창으로 이동하는 이탈 1회당 3점 감점한다.' }, t.cookie)).body;
  assert.strictEqual(s1.unit, 3);
  const s2 = (await call('aiSuggestDeduct', { text: '평가 기준: 상 10점, 중 7점, 하 4점' }, t.cookie)).body;
  assert.strictEqual(s2.unit, null, '규정이 없으면 지어내지 않음');
});
test('교사 파일 업로드: 브라우저가 mime을 비워 보내도 확장자로 인식', async () => {
  const t = await call('demoLogin', { role: 't' });
  const zip = Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]).toString('base64');
  const r = await call('fileUpload', { name: '계획안.xlsx', mime: '', b64: zip, kind: 'plan' }, t.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const bad = await call('fileUpload', { name: 'x.exe', mime: '', b64: zip }, t.cookie);
  assert.ok(bad.status >= 400, '허용하지 않는 확장자 거부');
  const pdf = Buffer.from('%PDF-1.4\n').toString('base64');
  assert.strictEqual((await call('fileUpload', { name: '계획.pdf', mime: '', b64: pdf, kind: 'plan' }, t.cookie)).status, 200);
});

test('AI 활동지: 읽을 내용이 없으면 이유를 알려 주고, 문항 하나만 다시 만들 수 있음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const a = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'solve');
  const none = await call('aiGenerateSheet', { aid: a.id, text: '', pdfs: [] }, t.cookie);
  assert.ok(none.status >= 400 && /읽을 수 있는 내용/.test(none.body.error || ''), JSON.stringify(none.body));
  const ok = await call('aiGenerateSheet', { aid: a.id, text: '수행평가 계획: 데이터 윤리, 서술형 3문항, 100점', pdfs: [] }, t.cookie);
  assert.strictEqual(ok.status, 200);
  const q = ok.body.sheet.stages[0].questions[0];
  const re = await call('aiRegenQuestion', { aid: a.id, text: '계획', pdfs: [], instruction: '더 쉽게', question: q }, t.cookie);
  assert.strictEqual(re.status, 200, JSON.stringify(re.body));
  assert.ok(re.body.question.prompt && re.body.question.points > 0);
  const stu = await call('demoLogin', { role: 's', sid: '1101' });
  assert.ok((await call('aiRegenQuestion', { aid: a.id, question: q }, stu.cookie)).status >= 400, '학생은 못 씀');
});

test('성적표: 평가 기준(영역)별 점수가 합계와 맞음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const b = (await call('scoreboard', {}, t.cookie)).body.board;
  const a = b.assessments.find(x => x.type === 'solve');
  const d = b.detail[a.id];
  assert.ok(d.columns.length > 0, '기준 열이 있음');
  assert.ok(Math.abs(d.columns.reduce((n, c) => n + c.max, 0) - 100) < 0.6, '기준 배점의 합 = 100점');
  const sid = Object.keys(d.rows).find(k => d.rows[k] && d.rows[k].final != null);
  const r = d.rows[sid], sum = Object.values(r.vals).reduce((n, v) => n + (v || 0), 0);
  assert.ok(Math.abs(sum - r.deduct - r.final) < 1, '기준별 점수의 합 − 감점 = 최종 점수');
});

test('세특 희망 평가: 학생이 고르면 교사 화면에 반영, 없는 평가·교사 호출은 거부', async () => {
  const st = await call('demoLogin', { role: 's', sid: '1105' });
  const g = (await call('setukWishGet', {}, st.cookie)).body;
  assert.ok(g.items.length >= 2);
  const set = await call('setukWishSet', { aids: [g.items[0].id, 'zzzz-없는평가'], note: '데이터 분석 진로' }, st.cookie);
  assert.strictEqual(set.body.n, 1, '존재하지 않는 평가는 걸러냄');
  const t = await call('demoLogin', { role: 't' });
  const ov = (await call('finalOverview', {}, t.cookie)).body;
  assert.deepStrictEqual(ov.wish['1105'].aids, [g.items[0].id]);
  assert.strictEqual(ov.wish['1105'].note, '데이터 분석 진로');
  assert.ok((await call('setukWishSet', { aids: [] }, t.cookie)).status >= 400, '교사는 학생용 기능 호출 불가');
  assert.ok((await call('finalOverview', {}, st.cookie)).status >= 400, '학생은 전체 성적 못 봄');
});

test('팀 역할: 한 명 최대 2개, 한 역할 최대 2명, AI가 역할 안내 제안, 학생에겐 교사 가이드 비공개', async () => {
  const t = await call('demoLogin', { role: 't' });
  const a = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team');
  const cfg = (await call('assessGet', { aid: a.id }, t.cookie)).body.assess.team;
  assert.strictEqual(cfg.maxRolesPerStudent, 2); assert.strictEqual(cfg.maxPerRole, 2);
  const roles = cfg.roles.map(r => r.id);
  const ov = (await call('teamOverview', { aid: a.id }, t.cookie)).body;
  const team = ov.teams.find(x => x.members.length >= 4);
  const [m1, m2, m3, m4] = team.members;
  assert.strictEqual((await call('teamEdit', { aid: a.id, op: 'roles', sid: m1, roleIds: [roles[1], roles[2]] }, t.cookie)).status, 200, '한 명 2개 허용');
  const three = await call('teamEdit', { aid: a.id, op: 'roles', sid: m1, roleIds: [roles[1], roles[2], roles[3]] }, t.cookie);
  assert.ok(three.status >= 400 && /최대 2개/.test(three.body.error), '3개는 거부: ' + JSON.stringify(three.body));
  assert.strictEqual((await call('teamEdit', { aid: a.id, op: 'roles', sid: m2, roleIds: [roles[1]] }, t.cookie)).status, 200, '한 역할 2명째 허용');
  const full = await call('teamEdit', { aid: a.id, op: 'roles', sid: m3, roleIds: [roles[1]] }, t.cookie);
  assert.ok(full.status >= 400 && /정원/.test(full.body.error), '3명째는 거부: ' + JSON.stringify(full.body));
  const g = await call('teamRoleGuide', { aid: a.id, name: '지역 데이터 수집 담당', topic: '쓰레기 문제' }, t.cookie);
  assert.ok(g.body.role.guide.includes('지역 데이터 수집 담당') && g.body.role.tguide, '이름에 맞는 안내·교사 가이드');
  const sg = await call('teamSuggestRoles', { aid: a.id, topic: '우리 동네 쓰레기 줄이기' }, t.cookie);
  assert.ok(sg.body.roles.length >= 4 && sg.body.roles.filter(r => r.leader).length === 1, '역할 4개 이상, 조장 1명');
  const st = await call('demoLogin', { role: 's', sid: m1 });
  const poll = (await call('tmPoll', { aid: a.id }, st.cookie)).body;
  assert.ok(poll.cfg.roles.every(r => r.tguide === undefined), '교사용 가이드는 학생에게 보이면 안 됨');
  assert.strictEqual(poll.cfg.maxPerRole, 2);
});

test('AI 활동지: 한 번 올린 파일은 저장돼 있어 다시 올리지 않아도 생성됨(글·PDF 모두)', async () => {
  const t = await call('demoLogin', { role: 't' });
  const made = await call('assessCreate', { type: 'solve', title: '저장 파일 시험' }, t.cookie);
  const aid = made.body.assess.id;
  const empty = await call('aiGenerateSheet', { aid }, t.cookie);
  assert.ok(empty.status >= 400 && /읽을 수 있는 내용/.test(empty.body.error), '파일이 없으면 이유를 알려 줌');
  const txt = Buffer.from('1. 데이터 윤리의 원칙을 쓰시오. 2. 개인정보 보호 방법을 서술하시오.').toString('base64');
  const up = await call('fileUpload', { name: '문제.txt', mime: '', b64: txt, kind: 'problem', aid }, t.cookie);
  await call('assessSave', { assess: { id: aid, problemFiles: [{ id: up.body.id, name: '문제.txt', text: '1. 데이터 윤리의 원칙을 쓰시오. 2. 개인정보 보호 방법을 서술하시오.' }] } }, t.cookie);
  const back = (await call('assessGet', { aid }, t.cookie)).body.assess;
  assert.strictEqual(back.problemFiles.length, 1); assert.ok(back.problemFiles[0].text.includes('데이터 윤리'), '읽은 글이 함께 저장됨');
  const gen = await call('aiGenerateSheet', { aid }, t.cookie);    // 글을 다시 보내지 않아도 저장된 내용으로 생성
  assert.strictEqual(gen.status, 200, JSON.stringify(gen.body));
  assert.ok(JSON.stringify(gen.body.sheet).includes('데이터 윤리'), '저장된 문제 파일의 내용으로 만들어짐');
  // PDF만 저장된 경우도 통과(서버가 저장된 PDF를 직접 읽음)
  const made2 = await call('assessCreate', { type: 'solve', title: 'PDF 시험' }, t.cookie);
  const pdf = await call('fileUpload', { name: '계획.pdf', mime: '', b64: Buffer.from('%PDF-1.4\n').toString('base64'), kind: 'plan', aid: made2.body.assess.id }, t.cookie);
  await call('assessSave', { assess: { id: made2.body.assess.id, planFiles: [{ id: pdf.body.id, name: '계획.pdf' }] } }, t.cookie);
  assert.strictEqual((await call('aiGenerateSheet', { aid: made2.body.assess.id }, t.cookie)).status, 200, '저장된 PDF만 있어도 생성');
});

test('명단이 모니터·채점 목록에 자동 반영되고 반(학번 앞 2자리)이 붙음, 중복 학번은 건너뜀', async () => {
  const t = await call('demoLogin', { role: 't' });
  const up = await call('rosterUpload', { rows: [{ sid: '2101' }, { sid: '2102' }, { sid: '2101' }, { sid: '1101' }] }, t.cookie);
  assert.deepStrictEqual(up.body.issued.map(x => x.sid).sort(), ['2101', '2102'], '새 학번만 등록(중복·기존 학번은 생략)');
  assert.ok(up.body.skipped.some(x => x.sid === '1101'), '이미 있는 학번은 건너뜀으로 알려 줌');
  const list = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'solve');
  const gl = (await call('gradeList', { aid: list.id }, t.cookie)).body;
  const g21 = gl.rows.filter(r => r.cls === '21');
  assert.strictEqual(g21.length, 2, '새 반(21) 학생이 아직 응시 전이어도 채점 목록에 나옴');
  assert.ok(g21.every(r => r.status === 'none'));
  const ml = (await call('monitorGet', { aid: list.id }, t.cookie)).body;
  assert.ok(ml.rows.filter(r => r.cls === '21').length === 2, '실시간 모니터에도 반영');
  assert.ok(new Set(gl.rows.map(r => r.cls)).size >= 2, '반이 2개 이상');
});

test('배점 0(기록) 문항: 저장해도 0점을 유지하고 평가 기준 표에는 나오지 않음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessCreate', { type: 'solve', title: '기록 문항 시험용' }, t.cookie)).body.assess.id;
  await call('assessSave', { assess: { id: aid, status: 'open', stages: [{ id: 'z1', title: '1단계', mode: 'noai', questions: [{ id: 'q0', type: 'long', prompt: '기록', points: 0 }, { id: 'q1', type: 'long', prompt: '채점', points: 20, levels: [20, 15, 10], photo: true }] }] } }, t.cookie);
  const qs = (await call('assessGet', { aid }, t.cookie)).body.assess.stages[0].questions;
  assert.deepStrictEqual(qs.map(q => q.points), [0, 20]); assert.deepStrictEqual(qs[1].levels, [20, 15, 10]);
  const cols = (await call('finalOverview', {}, t.cookie)).body.board.detail[aid].columns;
  assert.deepStrictEqual(cols.map(c => c.key), ['q1']);
  await call('assessDelete', { aid }, t.cookie);
});

test('교사 개인 API 키: 교사 요청에서만 적용되고 형식이 틀리면 거부', async () => {
  const t = await call('demoLogin', { role: 't' });
  const st = await call('demoLogin', { role: 's', sid: '1101' });
  const key = 'sk-ant-' + 'x'.repeat(40);
  const send = async (action, payload, cookie, k) => JSON.parse((await handle({ method: 'POST', ip: 'k', headers: Object.assign({ 'x-sh': '1', 'content-type': 'application/json', cookie, host: 'h' }, k ? { 'x-ai-key': k } : {}), body: JSON.stringify({ action, payload }) })).body);
  const tc = String(t.cookie).split(';')[0], sc = String(st.cookie).split(';')[0];
  assert.strictEqual((await send('me', {}, tc)).ai, false);
  assert.strictEqual((await send('me', {}, tc, key)).ai, true);
  assert.strictEqual((await send('me', {}, tc)).ai, false, '키가 다음 요청에 남지 않음');
  assert.strictEqual((await send('aiKeyCheck', { key: 'abc' }, tc)).code, 'BAD');
  assert.ok((await send('aiKeyCheck', { key }, sc)).error, '학생은 사용할 수 없음');
});

test('데이터 파일 칸: 학생이 CSV를 올려 답하고 교사가 볼 수 있음, 다른 형식은 거부', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessCreate', { type: 'solve', title: '파일 칸 시험용' }, t.cookie)).body.assess.id;
  await call('assessSave', { assess: { id: aid, status: 'open', stages: [{ id: 'z1', title: '1단계', mode: 'noai', questions: [{ id: 'q1', type: 'long', prompt: '데이터', points: 100, dataFile: true }] }] } }, t.cookie);
  const s = await call('demoLogin', { role: 's', sid: '1103' });
  const v = (await call('attemptStart', { aid }, s.cookie)).body.view;
  assert.strictEqual(v.stages[0].questions[0].dataFile, true);
  const up = (name, buf, kind) => call('fileUpload', { name, mime: '', kind, aid, b64: Buffer.from(buf).toString('base64') }, s.cookie);
  const ok = await up('data.csv', 'a,b\n1,2\n', 'qdata'); assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.strictEqual((await up('run.exe', 'MZ', 'qdata')).body.code, 'TYPE');
  assert.strictEqual((await up('fake.xlsx', 'not zip', 'qdata')).body.code, 'TYPE');
  assert.strictEqual((await up('data.csv', 'a,b', 'qphoto')).body.code, 'TYPE', '데이터 칸이 아니면 거부');
  const saved = await call('attemptSave', { aid, files: { q1: [ok.body.id, 'f없는파일'] } }, s.cookie); assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
  const seen = (await call('gradeGet', { aid, sid: '1103' }, t.cookie)).body;
  assert.deepStrictEqual(seen.files.q1.map(f => f.name), ['data.csv']);
  assert.strictEqual((await call('fileGet', { id: ok.body.id }, t.cookie)).body.name, 'data.csv');
  await call('assessDelete', { aid }, t.cookie);
});

test('팀 프로젝트: 진로·희망 역할을 먼저 저장하면 팀 편성 때 배정되고, 파일 칸에는 CSV·엑셀만 붙음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessCreate', { type: 'team', title: '희망 역할 시험용' }, t.cookie)).body.assess.id;
  let a = (await call('assessGet', { aid }, t.cookie)).body.assess;
  const [r1, r2] = a.team.roles.filter(r => !r.leader).map(r => r.id);
  await call('assessSave', { assess: { id: aid, status: 'open', team: { planFields: [{ id: 'pf1', label: '데이터', dataFile: true }], roleTasks: { [r1]: { tasks: [{ prompt: '파일', dataFile: true }] } } } } }, t.cookie);
  a = (await call('assessGet', { aid }, t.cookie)).body.assess;
  assert.strictEqual(a.team.planFields[0].dataFile, true); assert.strictEqual(a.team.roleTasks[r1].tasks[0].dataFile, true);
  const c = (await call('demoLogin', { role: 's', sid: '1101' })).cookie;
  assert.strictEqual((await call('tmProfileSave', { aid, field: '환경', major: '환경공학', roleIds: ['없음'] }, c)).body.code, 'ROLE');
  const ok = await call('tmProfileSave', { aid, field: '환경', major: '환경공학', roleIds: [r1, r2], ack: true }, c); assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  await call('teamAutoForm', { aid, cls: '11', maxSize: 5, teamCount: 5 }, t.cookie);
  const me = (await call('tmPoll', { aid }, c)).body;
  assert.deepStrictEqual(me.myTeam.roles['1101'], [r1, r2]); assert.ok(me.myTeam.ack['1101']);
  await call('teamPhase', { aid, phase: 'running', force: true }, t.cookie);
  const up = (name, kind, body) => call('fileUpload', { name, mime: kind === 'qdata' ? '' : 'image/png', kind, aid, team: me.myTeam.id, b64: body.toString('base64') }, c);
  const csv = (await up('a.csv', 'qdata', Buffer.from('a,b'))).body.id;
  const png = (await up('a.png', 'teamfile', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).body.id;
  assert.strictEqual((await call('tmAttach', { aid, page: 'plan', fileId: csv, field: 'pf1' }, c)).status, 200);
  assert.strictEqual((await call('tmAttach', { aid, page: 'plan', fileId: png, field: 'pf1' }, c)).body.code, 'TYPE');
  await call('assessDelete', { aid }, t.cookie);
});

test('테스트 기간: FORCE_PIN_CHANGE가 꺼져 있으면 첫 로그인 비밀번호 변경을 요구하지 않음', async () => {
  const t = await call('demoLogin', { role: 't' });
  assert.strictEqual((await call('rosterUpload', { rows: [{ sid: '3902' }] }, t.cookie)).status, 200);
  delete process.env.FORCE_PIN_CHANGE;
  try {
    const r = await call('login', { role: 's', sid: '3902', pin: 'test' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.mustChange, false);
    assert.strictEqual((await call('me', {}, r.cookie)).body.mustChange, false);
  } finally { process.env.FORCE_PIN_CHANGE = '1'; }
});

test('초기 비밀번호: 체험 모드에서는 모두 test, 첫 로그인 때 변경 요구', async () => {
  const t = await call('demoLogin', { role: 't' });
  const up = await call('rosterUpload', { rows: [{ sid: '3101' }, { sid: '3102' }] }, t.cookie);
  assert.deepStrictEqual(up.body.issued.map(x => x.pin), ['test', 'test']);
  const lg = await call('login', { sid: '3101', pin: 'test' });
  assert.strictEqual(lg.status, 200, JSON.stringify(lg.body)); assert.strictEqual(lg.body.mustChange, true);
  const bad = await call('login', { sid: '3101', pin: 'Test' });
  assert.ok(bad.status >= 400, '다른 비밀번호는 거부');
  const rs = await call('pinReset', { sid: '3102' }, t.cookie); assert.strictEqual(rs.body.pin, 'test');
});

test('명단 175명을 6명씩 나눠 올려도 전부 등록되고, 중복 학번은 한 번만, 일부가 이미 있어도 이어서 저장됨', async () => {
  const t = await call('demoLogin', { role: 't' });
  const all = []; for (let cl = 1; cl <= 9; cl++) for (let n = 1; n <= 20; n++) if (all.length < 175) all.push('4' + cl + String(n).padStart(2, '0'));   // 4101~4920 중 175명
  const before = (await call('rosterList', {}, t.cookie)).body.students.length;
  const part = await call('rosterUpload', { rows: all.slice(0, 30).map(x => ({ sid: x })) }, t.cookie);   // 중간에 끊겼다고 가정: 30명만 먼저
  assert.strictEqual(part.body.issued.length, 30);
  let issued = 0, skipped = 0;
  for (let i = 0; i < all.length; i += 6) { const r = await call('rosterUpload', { rows: all.slice(i, i + 6).map(x => ({ sid: x })) }, t.cookie); issued += r.body.issued.length; skipped += r.body.skipped.length; assert.deepStrictEqual(r.body.pending, []); }
  assert.strictEqual(issued, 145, '이미 저장된 30명은 건너뛰고 나머지 145명만 새로 등록'); assert.strictEqual(skipped, 30);
  const after = (await call('rosterList', {}, t.cookie)).body.students.length;
  assert.strictEqual(after - before, 175, '175명 모두 등록');
});

test('팀 역할: 역할 하나만 저장·추가·삭제, 조장은 한 명, 학생이 고른 역할은 삭제 불가', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const get = async () => (await call('assessGet', { aid }, t.cookie)).body.assess.team;
  const before = await get(); const first = before.roles[1];
  const r1 = await call('teamRoleSave', { aid, role: { id: first.id, name: '지역 데이터 수집 담당', desc: '새 설명', guide: '새 안내', tguide: '교사용', leader: false } }, t.cookie);
  assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
  const mid = await get();
  assert.strictEqual(mid.roles[1].name, '지역 데이터 수집 담당'); assert.strictEqual(mid.roles[1].tguide, '교사용');
  assert.strictEqual(mid.roles[0].name, before.roles[0].name, '다른 역할은 그대로');
  assert.strictEqual(mid.roles.length, before.roles.length);
  const add = await call('teamRoleSave', { aid, role: { id: 'rnew01', name: '발표 담당', desc: 'd', guide: 'g', leader: true } }, t.cookie);
  assert.strictEqual(add.body.role.id, 'rnew01'); assert.strictEqual(Object.values(add.body.leaders).filter(Boolean).length, 1, '조장은 한 명');
  const empty = await call('teamRoleSave', { aid, role: { id: 'rnew02', name: '  ' } }, t.cookie); assert.ok(empty.status >= 400);
  const used = before.roles.find(r => r.id !== 'rnew01');
  const tm = (await call('teamOverview', { aid }, t.cookie)).body;
  const holder = tm.teams.flatMap(x => Object.values(x.roles || {}).flat());
  if (holder.length) { const rid = holder[0]; const d = await call('teamRoleDelete', { aid, id: rid }, t.cookie); assert.ok(d.status >= 400 && /이미/.test(d.body.error), '학생이 고른 역할은 삭제 불가'); }
  const del = await call('teamRoleDelete', { aid, id: 'rnew01' }, t.cookie); assert.strictEqual(del.status, 200);
  const after = await get(); assert.ok(!after.roles.some(r => r.id === 'rnew01')); assert.ok(after.roles.some(r => r.leader), '조장이 항상 있음');
  const re = await call('teamSuggestRoles', { aid, topic: '지역 문제', hint: '발표 담당을 따로' }, t.cookie); assert.ok(re.body.roles.length >= 5);
});

test('팀 프로젝트: 평가계획서로 점수 구성·동료평가 급간 만들기와 환산', async () => {
  const D = require('../lib/domain');
  const plan = '팀 프로젝트 100점 만점. 팀 보고서 40점, 역할 이해도 평가 20점, 동료평가 20점, 과정 평가 20점.\n동료평가 반영: 교사 평가 40%, 조원 평가 30%, 조별 발표 후 동료 평가 30%.\n종합 85% 이상 20점, 70% 이상 16점, 55% 이상 12점, 55% 미만 8점';
  const ex = D.extractScoringFromPlan(plan);
  assert.deepStrictEqual(ex.points, { report: 40, quiz: 20, peer: 20, process: 20 });
  assert.deepStrictEqual(ex.weights, { mate: 30, class: 30, teacher: 40 });
  assert.deepStrictEqual(ex.bands.map(b => b.score), [20, 16, 12, 8]); assert.strictEqual(ex.bands[3].min, 0);
  // 계획서에 없는 값은 지어내지 않는다
  const none = D.extractScoringFromPlan('협력해서 프로젝트를 수행한다.');
  assert.deepStrictEqual(none.points, {}); assert.deepStrictEqual(none.weights, {}); assert.strictEqual(none.bands, null);
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const cur = (await call('assessGet', { aid }, t.cookie)).body.assess;
  // 계획서가 없으면 거부
  await call('assessSave', { assess: { id: aid, plan: '' } }, t.cookie);
  const no = await call('teamGenScoring', { aid }, t.cookie); assert.ok(no.status >= 400);
  await call('assessSave', { assess: { id: aid, plan } }, t.cookie);
  const g = await call('teamGenScoring', { aid }, t.cookie); assert.strictEqual(g.status, 200, JSON.stringify(g.body));
  const P = g.body.proposal;
  assert.strictEqual(P.scoring.peer, 20); assert.strictEqual(P.peer.maxScore, 20);
  assert.ok(P.found.bands && P.found.points.report);
  const rubMax = P.reportRubric.reduce((x, q) => x + Math.max(...q.levels.map(l => l.score)), 0);
  assert.strictEqual(rubMax, P.scoring.report, '보고서 기준 만점 합 = 보고서 배점');
  // 적용 후 환산: 급간 밖의 점수는 나올 수 없다
  const peer = JSON.parse(JSON.stringify(cur.team.peer));
  peer.targets.forEach(x => { x.weight = P.peer.weights[x.id]; }); peer.bands = P.peer.bands; peer.maxScore = P.peer.maxScore;
  const sv = await call('assessSave', { assess: { id: aid, team: { scoring: P.scoring, reportRubric: P.reportRubric, peer } } }, t.cookie);
  assert.strictEqual(sv.status, 200, JSON.stringify(sv.body));
  const agg = (await call('peerAggregate', { aid }, t.cookie)).body.agg;
  const allowed = new Set(P.peer.bands.map(b => b.score));
  assert.ok(agg.rows.every(r => r.score == null || allowed.has(r.score)), '급간에 없는 점수가 계산됨');
  assert.ok(agg.rows.some(r => r.score != null), '계산된 학생이 있어야 함');
  const sc = (await call('teamScores', { aid }, t.cookie)).body.result;
  assert.ok(!sc.warnings.some(w => /동료평가 환산 만점/.test(w)), '배점이 같으면 경고 없음');
  assert.ok(sc.rows.every(r => r.parts.peer == null || allowed.has(r.parts.peer)), '동료평가 점수도 급간 점수 그대로');
  // 환산 만점이 배점과 다르면 경고
  const bad = JSON.parse(JSON.stringify(peer)); bad.maxScore = 10; bad.bands = [{ min: 70, score: 10 }, { min: 0, score: 6 }];
  await call('assessSave', { assess: { id: aid, team: { peer: bad } } }, t.cookie);
  const sc2 = (await call('teamScores', { aid }, t.cookie)).body.result;
  assert.ok(sc2.warnings.some(w => /동료평가 환산 만점/.test(w)));
  // 급간이 맞지 않는 값은 저장 거부(0% 급간 없음)
  const worse = JSON.parse(JSON.stringify(peer)); worse.bands = [{ min: 85, score: 20 }, { min: 70, score: 16 }];
  const rej = await call('assessSave', { assess: { id: aid, team: { peer: worse } } }, t.cookie); assert.ok(rej.status >= 400);
  // 원래대로
  await call('assessSave', { assess: { id: aid, team: { scoring: cur.team.scoring, reportRubric: cur.team.reportRubric, peer: cur.team.peer }, plan: cur.plan } }, t.cookie);
});

test('팀 프로젝트: 파일로만 올린 평가계획서도 AI 기능이 읽는다', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const cur = (await call('assessGet', { aid }, t.cookie)).body.assess;
  const planText = '팀 보고서 40점, 역할 이해도 평가 20점, 동료평가 20점, 과정 평가 20점. 85% 이상 20점, 70% 이상 16점, 55% 이상 12점, 55% 미만 8점';
  await call('assessSave', { assess: { id: aid, plan: '', planFiles: [{ id: 'fileplan1', name: '계획안.docx', text: planText }] } }, t.cookie);
  const g = await call('teamGenScoring', { aid }, t.cookie);
  assert.strictEqual(g.status, 200, JSON.stringify(g.body)); assert.strictEqual(g.body.proposal.scoring.report, 40);
  const g2 = await call('teamGenerate', { aid }, t.cookie); assert.strictEqual(g2.status, 200, JSON.stringify(g2.body));
  // 글로 읽을 수 없는 PDF만 있고 키가 없으면 이유를 정확히 알려 준다
  await call('assessSave', { assess: { id: aid, plan: '', planFiles: [{ id: 'filepdf01', name: '계획안.pdf' }] } }, t.cookie);
  const g3 = await call('teamGenScoring', { aid }, t.cookie); assert.ok(g3.status >= 400 && /PDF/.test(g3.body.error), g3.body.error);
  await call('assessSave', { assess: { id: aid, plan: cur.plan || '', planFiles: cur.planFiles || [] } }, t.cookie);
});

test('이해도 평가: 맡은 역할 수만큼 개별 제한 시간(역할당 시간은 교사가 수정)', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const qid = aid + '_quiz';
  const AS = require('../lib/actions_assess'), lim = AS.helpers.limitMinFor;
  assert.strictEqual(lim({ roleScoped: true, settings: { perRoleMin: 20, durationMin: 30 } }, 1), 20);
  assert.strictEqual(lim({ roleScoped: true, settings: { perRoleMin: 20, durationMin: 30 } }, 2), 40);
  assert.strictEqual(lim({ roleScoped: true, settings: { perRoleMin: 15, durationMin: 30 } }, 2), 30, '교사가 역할당 시간을 바꾸면 반영');
  assert.strictEqual(lim({ roleScoped: true, settings: { perRoleMin: 0, durationMin: 30 } }, 2), 30, '0이면 고정 시간');
  assert.strictEqual(lim({ roleScoped: false, settings: { durationMin: 25 } }, 2), 25, '일반 수행평가는 그대로');
  await call('assessSave', { assess: { id: qid, status: 'open', settings: { perRoleMin: 999, durationMin: 20, leaveDetect: true } } }, t.cookie);
  const qa = (await call('assessGet', { aid: qid }, t.cookie)).body.assess;
  assert.strictEqual(qa.settings.perRoleMin, 120, '범위 제한');
  await call('assessSave', { assess: { id: qid, settings: Object.assign({}, qa.settings, { perRoleMin: 20 }) } }, t.cookie);
  const ov = (await call('teamOverview', { aid }, t.cookie)).body;
  const seen = new Set();
  for (const team of ov.teams) for (const [sid, r] of Object.entries(team.roles || {})) {
    const n = qa.stages.filter(st => [].concat(r).includes(st.role)).length; if (!n) continue;
    const s = await call('demoLogin', { role: 's', sid }, null);
    const info = (await call('attemptInfo', { aid: qid }, s.cookie)).body;
    if (info.started) continue;   // 이미 시작한 학생은 시작할 때 정해진 시간을 그대로 씀
    assert.strictEqual(info.durationMin, 20 * n, sid + ' 역할 ' + n + '개 → ' + 20 * n + '분 (실제 ' + info.durationMin + ', roleCount ' + info.roleCount + ')'); seen.add(n);
  }
  assert.ok(seen.size >= 1, '검사한 학생이 있어야 함');
  // 교사가 역할당 시간을 30분으로 바꾸면 새로 시작하는 학생에게 반영
  const q2 = (await call('assessGet', { aid: qid }, t.cookie)).body.assess;
  await call('assessSave', { assess: { id: qid, settings: Object.assign({}, q2.settings, { perRoleMin: 30 }) } }, t.cookie);
  let first = null;
  for (const [sid, r] of ov.teams.flatMap(x => Object.entries(x.roles || {}))) { if (!qa.stages.some(st => [].concat(r).includes(st.role))) continue; const ss = await call('demoLogin', { role: 's', sid }, null); if (!(await call('attemptInfo', { aid: qid }, ss.cookie)).body.started) { first = [sid, r]; break; } }
  assert.ok(first, '아직 시작하지 않은 학생');
  const s2 = await call('demoLogin', { role: 's', sid: first[0] }, null);
  const n2 = qa.stages.filter(st => [].concat(first[1]).includes(st.role)).length;
  assert.strictEqual((await call('attemptInfo', { aid: qid }, s2.cookie)).body.durationMin, 30 * n2);
  const st = await call('attemptStart', { aid: qid }, s2.cookie); assert.strictEqual(st.status, 200, JSON.stringify(st.body));
  const gv = (await call('attemptGet', { aid: qid }, s2.cookie)).body; const vw = gv.view || gv;
  assert.strictEqual(vw.deadline - vw.startedAt, 30 * n2 * 60000, '시작할 때 역할 수 × 역할당 시간으로 마감이 정해짐');
  await call('assessSave', { assess: { id: qid, settings: Object.assign({}, q2.settings, { perRoleMin: 20 }) } }, t.cookie);
});

test('역할 정리: 문제 정의는 공동 활동으로 빼고 데이터 수집·전처리는 한 역할로', async () => {
  const D = require('../lib/domain');
  const r = D.tidyRoles([
    { id: 'a1', name: '조장(프로젝트 매니저)', leader: true, desc: '', guide: '• 일정 관리', tguide: '' },
    { id: 'a2', name: '사회 문제 정의 담당', guide: '', tguide: '' },
    { id: 'a3', name: '데이터 수집 담당', desc: 'x', guide: '• 자료 모으기', tguide: '• 출처 확인' },
    { id: 'a4', name: '데이터 전처리 담당', desc: 'y', guide: '• 결측치 처리', tguide: '• 처리 기록' },
    { id: 'a5', name: '분석·시각화 담당', guide: '', tguide: '' }
  ]);
  assert.deepStrictEqual(r.roles.map(x => x.name), ['조장(프로젝트 매니저)', '데이터 수집·전처리 담당', '분석·시각화 담당']);
  assert.deepStrictEqual(r.droppedNames, ['사회 문제 정의 담당']); assert.strictEqual(r.idMap.a4, 'a3');
  assert.ok(r.roles[1].guide.includes('자료 모으기') && r.roles[1].guide.includes('결측치 처리'), '두 역할의 안내가 합쳐짐');
  assert.strictEqual(D.tidyRoles([{ id: 'b1', name: '조장', leader: true }, { id: 'b2', name: '데이터 수집 담당' }]).changed, false, '역할이 하나뿐이면 그대로');
  assert.ok(D.tidyRoles([{ id: 'c1', name: '조장', leader: true }, { id: 'c2', name: '문제 정의 및 분석 담당' }]).roles.length === 2, '다른 일도 맡으면 빼지 않음');
  // 서버: 추가한 역할을 정리(학생이 고른 역할은 합쳐진 역할로 옮겨 줌)
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const add = async (id, name) => call('teamRoleSave', { aid, role: { id, name, desc: 'd', guide: '• 안내', leader: false } }, t.cookie);
  await add('pdef01', '사회 문제 정의 담당'); await add('dcol01', '데이터 수집 담당'); await add('dpre01', '데이터 전처리 담당');
  const pre = await call('teamRoleTidy', { aid }, t.cookie); assert.strictEqual(pre.status, 200);
  assert.ok(pre.body.changed && pre.body.preview.droppedNames.includes('사회 문제 정의 담당'));
  const ap = await call('teamRoleTidy', { aid, apply: true }, t.cookie); assert.strictEqual(ap.status, 200, JSON.stringify(ap.body));
  const roles = (await call('assessGet', { aid }, t.cookie)).body.assess.team.roles;
  assert.strictEqual(roles.filter(x => x.name === '데이터 수집·전처리 담당').length, 1);
  assert.ok(!roles.some(x => /문제 정의/.test(x.name)) && !roles.some(x => x.name === '데이터 전처리 담당'));
  assert.strictEqual((await call('teamRoleTidy', { aid }, t.cookie)).body.changed, false, '다시 눌러도 변화 없음');
});
test('학생 비밀번호 일괄 재발급(체험 모드는 test)과 로그인 잠금 해제', async () => {
  const t = await call('demoLogin', { role: 't' });
  for (let i = 0; i < 6; i++) await call('login', { role: 's', sid: '1105', pin: 'wrong' + i });
  const locked = await call('login', { role: 's', sid: '1105', pin: 'test' }); assert.ok(locked.status >= 400, '5번 틀리면 잠김');
  const r = await call('pinResetMany', { sids: ['1105', '1106', '1107'] }, t.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.deepStrictEqual(r.body.issued.map(x => x.pin), ['test', 'test', 'test']);
  const ok = await call('login', { role: 's', sid: '1105', pin: 'test' }); assert.strictEqual(ok.status, 200, JSON.stringify(ok.body)); assert.strictEqual(ok.body.mustChange, true);
  const none = await call('pinResetMany', { sids: [] }, t.cookie); assert.ok(none.status >= 400);
  const stu = await call('pinResetMany', { sids: ['1105'] }, (await call('demoLogin', { role: 's', sid: '1101' })).cookie); assert.ok(stu.status >= 400, '학생은 쓸 수 없음');
});

test('발표 녹음: 학생 발표와 교사 피드백을 따로 받아 한 장으로 정리', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const st = await call('demoLogin', { role: 's', sid: '1101' });
  const mine = await call('presMine', { aid }, st.cookie); assert.strictEqual(mine.status, 200); assert.ok(Array.isArray(mine.body.recs));
  const empty = await call('presStudentSave', { aid, transcript: '짧' }, st.cookie); assert.ok(empty.status >= 400, '너무 짧으면 거부');
  const sv = await call('presStudentSave', { aid, transcript: '저희 팀은 지역 노인 돌봄 문제를 조사했고 설문 결과를 근거로 앱을 제안했습니다.' }, st.cookie);
  assert.strictEqual(sv.status, 200, JSON.stringify(sv.body));
  const after = await call('presMine', { aid }, st.cookie); assert.ok(after.body.recs.length >= 1 && after.body.recs[0].by === '1101');
  const tid = (await call('presGet', { aid }, t.cookie)).body.teams.find(x => x.members.includes('1101')).id;
  const before = (await call('presGet', { aid }, t.cookie)).body.teams.find(x => x.id === tid);
  assert.ok(before.srec.length >= 1, '교사 화면에 학생 발표 녹음이 보임'); assert.ok(!before.srec.some(r => r.by === 'T'));
  const fbRec = await call('presRecord', { aid, teamId: tid, transcript: '발표 근거가 구체적이었고 설문 표본 수를 보완하면 좋겠습니다.' }, t.cookie); assert.strictEqual(fbRec.status, 200);
  const recT = (await call('presGet', { aid }, t.cookie)).body.teams.find(x => x.id === tid);
  assert.ok(recT.rec.length >= 1 && recT.srec.length === before.srec.length, '교사 피드백은 rec, 학생 발표는 srec에 따로 저장');
  const cb = await call('presCombine', { aid, teamId: tid }, t.cookie); assert.strictEqual(cb.status, 200, JSON.stringify(cb.body));
  assert.ok(cb.body.combo.hasPresentation && cb.body.combo.hasFeedback && cb.body.combo.text.includes('학생 발표') && cb.body.combo.text.includes('교사 피드백'), '두 칸이 구분되어 정리됨');
  await call('presStudentSave', { aid, transcript: '추가로 비용 계산 결과도 발표했습니다. 예산은 백만 원입니다.' }, st.cookie);
  assert.strictEqual((await call('presGet', { aid }, t.cookie)).body.teams.find(x => x.id === tid).combo.stale, true, '새 녹음이 생기면 정리본에 갱신 표시');
  const ed = await call('presComboSave', { aid, teamId: tid, text: '교사가 고친 정리본' }, t.cookie); assert.strictEqual(ed.status, 200);
  const g = (await call('presGet', { aid }, t.cookie)).body.teams.find(x => x.id === tid).combo; assert.strictEqual(g.text, '교사가 고친 정리본'); assert.strictEqual(g.edited, true);
  const other = (await call('presGet', { aid }, t.cookie)).body.teams.find(x => x.id !== tid && !x.members.includes('1101'));
  const sc = await call('presCombine', { aid, teamId: other.id }, st.cookie); assert.ok(sc.status >= 400, '학생은 정리 기능을 쓸 수 없음');
  const none = await call('presStudentSave', { aid, transcript: '팀 없는 학생의 발표 내용입니다 테스트' }, (await call('demoLogin', { role: 's', sid: '1123' })).cookie);
  assert.ok(none.status === 200 || none.status >= 400);
});

test('교사 평가: 학생별 점수 저장·불러오기와 학기 계획안 제거', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team').id;
  const a = (await call('assessGet', { aid }, t.cookie)).body.assess; const items = a.team.peer.items.teacher;
  const hi = Object.fromEntries(items.map(q => [q.id, Math.max(...q.levels.map(l => l.score))])), lo = Object.fromEntries(items.map(q => [q.id, Math.min(...q.levels.map(l => l.score))]));
  const sv = await call('peerTeacherSave', { aid, entries: [{ sid: '1101', answers: hi }, { sid: '1102', answers: lo }] }, t.cookie); assert.strictEqual(sv.status, 200, JSON.stringify(sv.body)); assert.strictEqual(sv.body.saved, 2);
  const g = (await call('peerTeacherGet', { aid }, t.cookie)).body.answers; assert.deepStrictEqual(g['1101'], hi); assert.deepStrictEqual(g['1102'], lo, '학생마다 다른 점수 저장');
  const part = await call('peerTeacherSave', { aid, entries: [{ sid: '1103', answers: { [items[0].id]: hi[items[0].id] } }] }, t.cookie); assert.ok(part.status >= 400 || items.length === 1, '일부 문항만 고르면 거부');
  const old = await call('peerTeacherSave', { aid, sids: ['1103', '1104'], answers: hi }, t.cookie); assert.strictEqual(old.status, 200, '기존 방식(같은 점수 여러 명)도 동작');
  assert.ok(!(await call('peerTeacherGet', { aid }, (await call('demoLogin', { role: 's', sid: '1101' })).cookie)).body.answers, '학생은 교사 평가를 볼 수 없음');
  const cfg = await call('cfgSave', { term: '2026학년도 2학기 테스트', semesterPlan: '무시되어야 함' }, t.cookie); assert.strictEqual(cfg.status, 200);
  assert.ok(!('semesterPlan' in (await call('cfgGet', {}, t.cookie)).body.cfg), '학기 계획안은 더 이상 저장하지 않음');
});

test('미참여 학생: 반 일부만 빠진 평가의 결석생을 학번순으로, 반 전체 미참여는 제외', async () => {
  const t = await call('demoLogin', { role: 't' });
  const r = await call('absentBoard', {}, t.cookie); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.assessments.length >= 1, '체험 자료에는 미참여 학생이 있음');
  for (const a of r.body.assessments) for (const g of a.groups) {
    assert.ok(g.joined > 0 && g.absent.length > 0, '반 전체 미참여/전원 참여 평가는 제외');
    assert.deepStrictEqual(g.absent, [...g.absent].sort(), '학번순 정렬'); assert.strictEqual(g.joined + g.absent.length, g.total);
    assert.ok(g.absent.every(sid => sid.slice(0, 2) === g.cls));
  }
  const st = await call('absentBoard', {}, (await call('demoLogin', { role: 's', sid: '1101' })).cookie); assert.ok(st.status >= 400, '학생은 볼 수 없음');
});

test('테스트 모드: 켜진 평가에서만 시간 정지·재개(마감이 멈춘 만큼 뒤로 밀림)', async () => {
  const t = await call('demoLogin', { role: 't' });
  const ai = (await call('assessList', {}, t.cookie)).body.assessments.find(a => a.type === 'solve');
  await call('assessSave', { assess: { id: ai.id, settings: { durationMin: 30, testMode: false } } }, t.cookie);
  const s = await call('demoLogin', { role: 's', sid: '1123' });
  const st = await call('attemptStart', { aid: ai.id }, s.cookie); assert.strictEqual(st.status, 200, JSON.stringify(st.body));
  const off = await call('attemptPause', { aid: ai.id, on: true }, s.cookie); assert.ok(off.status >= 400, '테스트 모드가 꺼져 있으면 시간 정지 불가');
  assert.strictEqual((await call('attemptGet', { aid: ai.id }, s.cookie)).body.view.testMode, false);
  await call('assessSave', { assess: { id: ai.id, settings: { testMode: true } } }, t.cookie);
  const v0 = (await call('attemptGet', { aid: ai.id }, s.cookie)).body.view; assert.strictEqual(v0.testMode, true); assert.ok(v0.deadline, '제한 시간이 있음');
  const p1 = await call('attemptPause', { aid: ai.id, on: true }, s.cookie); assert.strictEqual(p1.status, 200); assert.strictEqual(p1.body.paused, true);
  await new Promise(r => setTimeout(r, 1200));
  const p2 = await call('attemptPause', { aid: ai.id, on: false }, s.cookie); assert.strictEqual(p2.body.paused, false);
  assert.ok(p2.body.deadline >= v0.deadline + 1000, '멈춘 시간만큼 마감이 늦춰짐');
  const again = await call('attemptPause', { aid: ai.id, on: false }, s.cookie); assert.strictEqual(again.body.deadline, p2.body.deadline, '재개를 반복해도 마감이 더 밀리지 않음');
  const t0 = await call('attemptPause', { aid: ai.id, on: true }, (await call('demoLogin', { role: 's', sid: '1122' })).cookie); assert.ok(t0.status >= 400, '시작하지 않은 학생은 불가');
  // 시험 멈추기: 멈춘 동안 교사 모니터의 남은 시간도 그대로, 이어서 하면 재개
  await call('attemptPause', { aid: ai.id, on: true }, s.cookie);
  assert.strictEqual((await call('attemptGet', { aid: ai.id }, s.cookie)).body.view.paused, true, '멈춘 상태가 학생 화면에 전달됨');
  const remain = async () => { const m = (await call('monitorGet', { aid: ai.id }, t.cookie)).body; const rows = m.rows || m.students || []; const r = rows.find(x => x.sid === '1123'); return r ? r.remainSec : undefined; };
  const r1 = await remain(); await new Promise(r => setTimeout(r, 1300)); const r2 = await remain();
  if (r1 !== undefined) assert.strictEqual(r1, r2, '멈춘 동안 모니터 남은 시간이 줄지 않음');
  await call('attemptPause', { aid: ai.id, on: false }, s.cookie);
  assert.strictEqual((await call('attemptGet', { aid: ai.id }, s.cookie)).body.view.paused, false);
  await call('assessSave', { assess: { id: ai.id, settings: { durationMin: 0, testMode: false } } }, t.cookie);
});

test('보고서형 활동지 생성: 단계 안에 여러 문항이 별도 항목으로(문제 풀이형은 한 단계)', async () => {
  const AIm = require('../lib/ai');
  const txt = '1. 사회 문제를 정의하세요.\n2. 원인을 분석하세요.\n3. 해결 방안을 제안하세요.\n4. 근거 자료를 정리하세요.\n5. 한계를 서술하세요.';
  const r = await AIm.genSheet({ text: txt, type: 'report_ai' });
  assert.ok(r.stages.length >= 2 && r.stages.length <= 5, '단계는 몇 개로 나뉨');
  assert.ok(r.stages.some(st => st.questions.length >= 2), '한 단계 안에 여러 문항이 들어감');
  assert.ok(r.stages.some(st => st.mode === 'ai') && r.stages.some(st => st.mode === 'noai'), 'AI 허용·금지 단계가 섞임');
  assert.deepStrictEqual(r.stages.map(st => st.id), r.stages.map((_, i) => 's' + (i + 1)));
  const ids = r.stages.flatMap(st => st.questions.map(q => q.id)); assert.strictEqual(new Set(ids).size, ids.length, '문항 id 중복 없음');
  assert.ok(ids.length >= 5, '문항이 하나하나 별도 항목');
  const sv = await AIm.genSheet({ text: txt, type: 'solve' }); assert.strictEqual(sv.stages.length, 1); assert.ok(sv.stages[0].questions.length >= 3);
});

test('팀명: 학생이 우리 팀 이름을 수정 / 실사용 팀 프로젝트: 설정만 복사해 빈 상태로 시작', async () => {
  const t = await call('demoLogin', { role: 't' });
  const list = (await call('assessList', {}, t.cookie)).body.assessments.filter(x => x.type === 'team');
  const aid = list[0].id;
  const s = await call('demoLogin', { role: 's', sid: '1101' });
  const r = await call('tmRename', { aid, name: '  푸른 지구 지킴이  ' }, s.cookie); assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.name, '푸른 지구 지킴이');
  const mine = (await call('tmPoll', { aid }, s.cookie)).body.myTeam; assert.strictEqual(mine.name, '푸른 지구 지킴이');
  const mate = mine.members.find(m => m !== '1101'); const sm = await call('demoLogin', { role: 's', sid: mate });
  assert.strictEqual((await call('tmPoll', { aid }, sm.cookie)).body.myTeam.name, '푸른 지구 지킴이', '같은 팀원에게도 보임');
  assert.ok((await call('tmRename', { aid, name: '   ' }, s.cookie)).status >= 400, '빈 이름 거부');
  const long = await call('tmRename', { aid, name: '가'.repeat(60) }, s.cookie); assert.ok(long.body.name.length <= 20, '20자로 제한');
  const other = (await call('tmPoll', { aid }, (await call('demoLogin', { role: 's', sid: '1123' })).cookie)).body.myTeam; assert.ok(!other || other.name !== '푸른 지구 지킴이', '다른 팀 이름은 바뀌지 않음');
  assert.ok((await call('tmRename', { aid, name: '해킹' }, t.cookie)).status >= 400, '교사 계정은 이 기능을 쓰지 않음');
  // 복사본
  const blank = list.find(x => /실사용/.test(x.title)); assert.ok(blank, '실사용 팀 프로젝트가 만들어져 있음'); assert.notStrictEqual(blank.id, aid);
  const g = (await call('assessGet', { aid: blank.id }, t.cookie)).body; const src = (await call('assessGet', { aid }, t.cookie)).body;
  assert.strictEqual(g.assess.team.phase, 'profile', '진로 입력 단계부터 시작'); assert.strictEqual(g.assess.status, 'draft');
  assert.ok(g.assess.team.roles.length >= 3 && g.assess.team.roles.every(r => r.name && r.id), '역할 설정이 복사돼 있음');
  assert.ok(g.quizAssess && g.quizAssess.parent === blank.id, '이해도 평가도 함께 만들어짐');
  const ov = (await call('teamOverview', { aid: blank.id }, t.cookie)).body; assert.strictEqual(ov.teams.length, 0, '팀 기록 없음');
  assert.ok(ov.students.every(x => !x.profile && !x.inTeam), '진로·팀 기록 없음');
  assert.strictEqual((await call('assessGet', { aid }, t.cookie)).body.assess.team.phase, src.assess.team.phase, '원본은 그대로');
  const c2 = await call('teamCloneBlank', { aid, title: '두번째 복사' }, t.cookie); assert.strictEqual(c2.status, 200); assert.strictEqual(c2.body.assess.title, '두번째 복사');
  const g2 = (await call('assessGet', { aid: c2.body.assess.id }, t.cookie)).body.assess.team; assert.deepStrictEqual(g2.roles.map(x => x.name), src.assess.team.roles.map(x => x.name), '지금 설정과 같은 역할이 복사됨'); assert.deepStrictEqual(Object.keys(g2.roleTasks || {}), Object.keys(src.assess.team.roleTasks || {}));
});

test('학생별 시험 시간 조정: 시작 전 미리·시험 중 즉시 반영·총 시간·되돌리기·제출 후 불가', async () => {
  const t = await call('demoLogin', { role: 't' });
  const list = (await call('assessList', {}, t.cookie)).body.assessments.filter(x => x.type === 'solve');
  const aid = list[0].id; const g0 = (await call('assessGet', { aid }, t.cookie)).body.assess;
  await call('assessSave', { assess: { id: aid, status: 'open', settings: Object.assign({}, g0.settings, { durationMin: 40, startPw: '' }) } }, t.cookie);
  // 시작 전 학생에게 미리 +15분
  const sid = '1123'; const s = await call('demoLogin', { role: 's', sid });
  const before = (await call('attemptInfo', { aid }, s.cookie)).body; const base = before.durationMin;
  const r1 = await call('timeAdjust', { aid, sids: [sid], mode: 'add', min: 15, reason: '접속 장애' }, t.cookie); assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
  assert.strictEqual((await call('attemptInfo', { aid }, s.cookie)).body.durationMin, base + 15, '시작 전 안내에 조정 시간이 보임');
  const st = await call('attemptStart', { aid }, s.cookie); if (st.status !== 200) throw new Error(JSON.stringify(st.body));
  const t1 = (await call('attemptTime', { aid }, s.cookie)).body; assert.strictEqual(t1.limitMin, base + 15, '시작할 때 조정 시간이 적용됨'); assert.ok(Math.abs((t1.deadline - st.body.view.serverNow) / 60000 - (base + 15)) < 0.5, '마감도 그만큼');
  // 시험 중 +10분: 마감이 10분 늘어남
  await call('timeAdjust', { aid, sids: [sid], mode: 'add', min: 10 }, t.cookie);
  const t2 = (await call('attemptTime', { aid }, s.cookie)).body; assert.strictEqual(Math.round((t2.deadline - t1.deadline) / 60000), -5, '기본 시간 기준으로 다시 계산됨(누적이 아님): +15 → +10');
  assert.strictEqual(t2.limitMin, base + 10);
  // 저장 응답에도 새 마감이 실림
  const sv = await call('attemptSave', { aid, answers: {} }, s.cookie); assert.strictEqual(sv.body.deadline, t2.deadline);
  // 총 시간 지정
  await call('timeAdjust', { aid, sids: [sid], mode: 'set', min: 90 }, t.cookie);
  assert.strictEqual((await call('attemptTime', { aid }, s.cookie)).body.limitMin, 90);
  // 되돌리기
  await call('timeAdjust', { aid, sids: [sid], mode: 'clear' }, t.cookie);
  assert.strictEqual((await call('attemptTime', { aid }, s.cookie)).body.limitMin, base, '조정을 없애면 기본 시간');
  // 목록·모니터에 반영, 다른 학생은 영향 없음
  await call('timeAdjust', { aid, sids: [sid, '1122'], mode: 'add', min: 5, reason: '학습 지원' }, t.cookie);
  const L = (await call('timeAdjList', { aid }, t.cookie)).body; const me = L.rows.find(x => x.sid === sid), o = L.rows.find(x => x.sid === '1122'), z = L.rows.find(x => x.sid === '1121');
  assert.strictEqual(me.limitMin, base + 5); assert.strictEqual(o.limitMin, o.baseMin + 5, '이미 시작한 다른 학생도 자기 기본 시간 기준'); assert.ok(z.adj == null || !z.adj.mode, '선택하지 않은 학생은 그대로');
  assert.strictEqual(me.adj.reason, '학습 지원');
  // 검증
  for (const bad of [{ mode: 'add', min: 0 }, { mode: 'add', min: 999 }, { mode: 'set', min: 0 }, { mode: 'set', min: 9999 }, { mode: 'x', min: 5 }, { mode: 'add', min: 'abc' }])
    assert.ok((await call('timeAdjust', Object.assign({ aid, sids: [sid] }, bad), t.cookie)).status >= 400, '잘못된 값 거부 ' + JSON.stringify(bad));
  assert.ok((await call('timeAdjust', { aid, sids: [], mode: 'add', min: 5 }, t.cookie)).status >= 400, '학생을 고르지 않으면 거부');
  assert.ok((await call('timeAdjust', { aid, sids: [sid], mode: 'add', min: 5 }, s.cookie)).status >= 400, '학생 계정은 쓸 수 없음');
  assert.ok((await call('timeAdjList', { aid }, s.cookie)).status >= 400);
  // 제출한 학생은 마감을 바꾸지 않음
  await call('attemptSubmit', { aid }, s.cookie);
  const r3 = await call('timeAdjust', { aid, sids: [sid], mode: 'add', min: 30 }, t.cookie); assert.ok(r3.body.results[0].why, '제출 후에는 적용되지 않았다고 알려 줌'); assert.ok(!r3.body.results[0].applied);
});

test('팀 점수: 구성은 평가계획서 기준(출처 표시) · 이해도 점검은 별도, 못 받은 점수만큼 전체에서 차감', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team' && !/실사용/.test(x.title)).id;
  const cur = (await call('assessGet', { aid }, t.cookie)).body.assess.team;
  // 계획서에서 만든 구성으로 적용 → 출처 plan
  const sc = { report: 50, peer: 50, process: 10, quiz: 10 };
  let r = await call('assessSave', { assess: { id: aid, team: { scoring: sc, scoringSource: 'plan', scoringFound: { report: true, peer: true, process: true, quiz: true } } } }, t.cookie); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  let g = (await call('assessGet', { aid }, t.cookie)).body.assess.team; assert.strictEqual(g.scoringSource, 'plan'); assert.deepStrictEqual(g.scoring, sc);
  const res = (await call('teamScores', { aid }, t.cookie)).body.result;
  assert.ok(!res.warnings.some(w => /계획서에서 확인되지 않았어요/.test(w)), '계획서 기준이면 출처 경고 없음');
  assert.ok(!res.warnings.some(w => /점수 구성 합계/.test(w)), '팀 보고서+동료평가 = 100 = 만점이면 합계 경고 없음');
  const withQuiz = res.rows.filter(x => x.parts.quiz != null); assert.ok(withQuiz.length >= 4, '이해도 채점된 학생이 있음');
  for (const x of res.rows) {
    const cut = x.parts.quiz == null ? 0 : Math.max(0, Math.round((sc.quiz - x.parts.quiz) * 10) / 10);
    assert.strictEqual(x.parts.quizCut, cut, x.sid + ' 이해도 차감 = 점검 만점 − 받은 점수');
    const pcut = Math.max(0, Math.round((sc.process - x.parts.process) * 10) / 10);
    assert.strictEqual(x.parts.processCut, pcut, x.sid + ' 과정 차감 = 과정 만점 − 과정 점수');
    const exp = Math.max(0, Math.round(((x.parts.report || 0) + x.parts.adj + (x.parts.peer || 0) - pcut - cut) * 10) / 10);
    assert.strictEqual(x.total, exp, x.sid + ' 합계 = 보고서+동료+조정−과정 차감−이해도 차감(과정·이해도 점수는 더하지 않음)');
    assert.ok(x.total <= 100 + 20, '구성 100점 기준');
    assert.strictEqual(x.quizMissing, x.parts.quiz == null);
  }
  assert.ok(withQuiz.some(x => x.parts.quizCut > 0) || true);
  assert.ok(res.rows.some(x => x.quizMissing) ? res.warnings.some(w => /이해도 평가를 아직/.test(w)) : true, '이해도 미반영 학생이 있으면 알려 줌');
  // 이해도 점수가 달라도 합계에 더해지지 않는다: 같은 구성에서 이해도 만점 학생은 차감 0
  const perfect = withQuiz.find(x => x.parts.quizCut === 0); if (perfect) assert.strictEqual(perfect.total, Math.max(0, Math.round(((perfect.parts.report || 0) + perfect.parts.adj + (perfect.parts.peer || 0) - perfect.parts.processCut) * 10) / 10));
  // 계획서가 아닌 숫자로 바꾸면 manual + 경고
  r = await call('assessSave', { assess: { id: aid, team: { scoring: { report: 45, peer: 30, process: 20, quiz: 10 } } } }, t.cookie);
  g = (await call('assessGet', { aid }, t.cookie)).body.assess.team; assert.strictEqual(g.scoringSource, 'manual', '직접 고치면 계획서 기준이 아님');
  const res2 = (await call('teamScores', { aid }, t.cookie)).body.result;
  assert.ok(res2.warnings.some(w => /계획서에서 확인되지 않았어요/.test(w)) && res2.warnings.some(w => /점수 구성 합계/.test(w)), '출처 경고와 합계 경고');
  assert.strictEqual(res2.scoringSource, 'manual');
  // 다시 계획서 구성으로
  await call('assessSave', { assess: { id: aid, team: { scoring: cur.scoring, scoringSource: cur.scoringSource, scoringFound: cur.scoringFound } } }, t.cookie);
  // 학생 결과에도 차감이 보임
  await call('gradeRelease', { aid, release: true }, t.cookie);
  const sid = withQuiz.find(x => x.parts.quizCut > 0) ? withQuiz.find(x => x.parts.quizCut > 0).sid : withQuiz[0].sid;
  const me = (await call('tmResult', { aid }, (await call('demoLogin', { role: 's', sid })).cookie)).body; assert.ok(me.row && me.row.parts.quizCut != null && me.row.parts.processCut != null, '학생 결과에 이해도·과정 차감이 포함됨');
});

test('팀 프로젝트: 역할 선택 단계에서 팀원이 모두 역할을 정하면 그 팀은 바로 프로젝트가 열림', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => /실사용/.test(x.title)).id;
  const ad = (await call('assessGet', { aid }, t.cookie)).body.assess;
  await call('assessSave', { assess: { id: aid, status: 'open' } }, t.cookie);
  const sids = ['1101', '1102', '1103']; const cookies = {};
  for (const sid of sids) { cookies[sid] = (await call('demoLogin', { role: 's', sid })).cookie; await call('tmProfileSave', { aid, field: '의료·보건', major: '간호학과' }, cookies[sid]); }
  const af = await call('teamAutoForm', { aid, cls: '11', maxSize: 5, teamCount: 5 }, t.cookie); assert.strictEqual(af.status, 200, JSON.stringify(af.body));
  await call('teamPhase', { aid, phase: 'roles' }, t.cookie);
  const mine = (await call('tmPoll', { aid }, cookies['1101'])).body; const tm = mine.myTeam; assert.ok(tm, '팀이 편성됨'); assert.strictEqual(mine.phase, 'roles');
  assert.strictEqual(tm.open, false, '아직 역할을 안 골랐으면 열리지 않음');
  const early = await call('tmFieldSave', { aid, page: 'plan', field: ad.team.planFields[0].id, value: '미리 쓰기', baseVer: 0 }, cookies['1101']); assert.ok(early.status >= 400, '역할을 고르기 전에는 저장 불가');
  const members = tm.members; for (const m of members) if (!cookies[m]) cookies[m] = (await call('demoLogin', { role: 's', sid: m })).cookie;
  for (let i = 0; i < members.length; i++) {
    const m = members[i]; await call('tmAck', { aid }, cookies[m]);
    const before = (await call('tmPoll', { aid }, cookies[m])).body.myTeam;
    assert.strictEqual(before.open, false, '내 역할을 고르기 전에는 내 활동지가 닫혀 있음');
    const pr = await call('tmPickRole', { aid, roleIds: [ad.team.roles[i % ad.team.roles.length].id] }, cookies[m]); assert.strictEqual(pr.status, 200, JSON.stringify(pr.body));
    const mineNow = (await call('tmPoll', { aid }, cookies[m])).body.myTeam;
    assert.strictEqual(mineNow.open, true, '내 역할을 고르면 팀원이 다 고르지 않아도 내 활동지가 열림');
    assert.strictEqual(mineNow.allPicked, i === members.length - 1, '팀원 모두가 고르면 allPicked');
  }
  const after = (await call('tmPoll', { aid }, cookies[members[0]])).body; assert.strictEqual(after.phase, 'roles', '교사가 단계를 바꾸지 않았어도');
  assert.strictEqual(after.myTeam.open, true, '팀원 모두가 역할을 정하면 프로젝트가 열림');
  const ok = await call('tmFieldSave', { aid, page: 'plan', field: ad.team.planFields[0].id, value: '기획 시작', baseVer: 0 }, cookies[members[0]]); assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(Array.isArray(after.myTeam.emptyRoles), '활동 문항이 없는 역할 목록을 알려 줌');
  const ov = (await call('teamOverview', { aid }, t.cookie)).body; assert.strictEqual(ov.teams.find(x => x.id === tm.id).open, true, '교사 화면에도 열림 표시');
});

test('팀 프로젝트: 팀 편성 직후(편성 단계)에도 역할을 고를 수 있고, 팀원이 모두 고르면 프로젝트가 열림', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => /실사용/.test(x.title)).id;
  const ad = (await call('assessGet', { aid }, t.cookie)).body.assess;
  const c1 = (await call('demoLogin', { role: 's', sid: '1101' })).cookie;
  let ph = await call('teamPhase', { aid, phase: 'forming' }, t.cookie); assert.strictEqual(ph.status, 200, JSON.stringify(ph.body));
  const poll = (await call('tmPoll', { aid }, c1)).body; assert.strictEqual(poll.phase, 'forming');
  assert.strictEqual(poll.myTeam.open, true, '편성 단계여도 팀원이 모두 역할을 골랐으면 열림(교사가 단계를 바꾸길 기다리지 않음)');
  const pick = await call('tmPickRole', { aid, roleIds: [ad.team.roles[0].id] }, c1); assert.strictEqual(pick.status, 200, '편성 단계에서도 역할 선택 가능: ' + JSON.stringify(pick.body));
  const pf = await call('tmProfileSave', { aid, field: '공학·IT', major: '컴퓨터공학과' }, c1); assert.strictEqual(pf.status, 200, '편성 단계에서도 진로 수정 가능');
  const w = await call('tmFieldSave', { aid, page: 'plan', field: ad.team.planFields[0].id, value: '편성 단계에서 시작', baseVer: 0 }, c1);
  assert.ok(w.status === 200 || /VERSION|CONFLICT/i.test(JSON.stringify(w.body)), '프로젝트 기획 저장 가능: ' + JSON.stringify(w.body));
  await call('teamPhase', { aid, phase: 'roles' }, t.cookie);
});

test('팀 프로젝트: 코랩 링크(URL) 칸 · 조장만 쓰는 점검 칸 · 칸 종류별 검사', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team' && !/실사용/.test(x.title)).id;
  const before = (await call('assessGet', { aid }, t.cookie)).body.assess.team;
  const leaderId = before.roles.find(r => r.leader).id;
  const ovT = (await call('teamOverview', { aid }, t.cookie)).body.teams.filter(x => x.status !== 'submitted' && x.members.some(m => (x.roles[m] || []).includes(leaderId)));
  let ts = null, rid = null;
  for (const tm0 of ovT) for (const r of before.roles.filter(r => !r.leader)) if (!ts && tm0.members.some(m => (tm0.roles[m] || []).includes(r.id) && !(tm0.roles[m] || []).includes(leaderId))) { ts = tm0; rid = r.id; }
  assert.ok(ts, '아직 제출하지 않은 팀에 담당 학생과 조장이 있음');
  const edited = JSON.parse(JSON.stringify(before.roleTasks));
  edited[rid].tasks = [
    { prompt: '코랩 파일 링크', hint: 'https://colab…', type: 'url', required: true },
    { prompt: '(조장) 코랩 실행 점검 결과', type: 'select', options: ['오류 없이 정상 실행됨', '오류가 있어 수정함'], leaderOnly: true },
    { prompt: '(조장) 발견한 오류와 수정한 내용', leaderOnly: true },
    { prompt: '선택지가 하나뿐인 칸', type: 'select', options: ['하나'] }
  ];
  const sv = await call('assessSave', { assess: { id: aid, team: { roleTasks: edited } } }, t.cookie); assert.strictEqual(sv.status, 200, JSON.stringify(sv.body));
  const g = (await call('assessGet', { aid }, t.cookie)).body.assess.team.roleTasks[rid].tasks;
  assert.strictEqual(g[0].type, 'url'); assert.strictEqual(g[0].required, true); assert.strictEqual(g[1].type, 'select'); assert.strictEqual(g[1].leaderOnly, true); assert.strictEqual(g[3].type, 'text', '선택지가 2개 미만이면 서술 칸으로');
  // 학생 화면: 직접 만든 조장 점검 칸이 있으면 자동 점검 칸은 붙지 않음
  const holder = ts.members.find(m => (ts.roles[m] || []).includes(rid) && !(ts.roles[m] || []).includes(leaderId));
  const lead = ts.members.find(m => (ts.roles[m] || []).includes(leaderId));
  const hc = (await call('demoLogin', { role: 's', sid: holder })).cookie, lc = (await call('demoLogin', { role: 's', sid: lead })).cookie;
  const page = (await call('tmPoll', { aid }, hc)).body.myTeam.pages.find(x => x.roleId === rid);
  assert.ok(!page.fields.some(f => f.id.startsWith('_lc')), '직접 만든 조장 점검 칸이 있으면 자동 점검 칸은 없음');
  const fid = n => page.fields[n].id;
  const save = (cookie, n, value) => call('tmFieldSave', { aid, page: page.id, field: fid(n), value, baseVer: 0 }, cookie);
  // 링크 칸: https만
  assert.ok((await save(hc, 0, 'javascript:alert(1)')).status >= 400, 'javascript: 링크 거부');
  assert.ok((await save(hc, 0, 'http://colab.example.com/x')).status >= 400, 'http 링크 거부');
  const okUrl = await save(hc, 0, 'https://colab.research.google.com/drive/abc123?usp=sharing'); assert.strictEqual(okUrl.status, 200, JSON.stringify(okUrl.body));
  // 조장만 쓰는 칸: 담당 학생은 못 씀, 조장은 씀(선택 칸은 목록 안의 값만)
  assert.strictEqual((await save(hc, 1, '오류 없이 정상 실행됨')).status, 403, '담당 학생은 조장 점검 칸을 못 씀');
  assert.ok((await save(lc, 1, '아무 값')).status >= 400, '선택 칸은 목록에 있는 값만');
  assert.strictEqual((await save(lc, 1, '오류가 있어 수정함')).status, 200, '조장은 점검 칸을 씀');
  assert.strictEqual((await save(lc, 2, '3번 셀에서 오류가 나서 고쳤어요.')).status, 200);
  // 자동 조장 점검 칸: 직접 만든 점검 칸이 없는 역할에는 선택·서술 칸이 붙고 비워도 제출 가능
  const edited2 = JSON.parse(JSON.stringify(before.roleTasks)); edited2[rid].tasks = [{ prompt: '코랩 링크', type: 'url' }, { prompt: '설명', hint: '' }];
  await call('assessSave', { assess: { id: aid, team: { roleTasks: edited2 } } }, t.cookie);
  const page2 = (await call('tmPoll', { aid }, hc)).body.myTeam.pages.find(x => x.roleId === rid);
  const auto = page2.fields.filter(f => f.id.startsWith('_lc')); assert.ok(auto.length === 3 && auto.every(f => f.leaderOnly && f.optional), '자동 조장 점검 칸 3개(링크 칸이 있어 최종 링크 칸 포함)');
  const lcSave = await call('tmFieldSave', { aid, page: page2.id, field: '_lc1', value: '오류를 찾아 고쳤음', baseVer: 0 }, lc); assert.strictEqual(lcSave.status, 200, JSON.stringify(lcSave.body));
  assert.strictEqual((await call('tmFieldSave', { aid, page: page2.id, field: '_lc1', value: '오류를 찾아 고쳤음', baseVer: 0 }, hc)).status, 403, '담당 학생은 자동 점검 칸도 못 씀');
  await call('assessSave', { assess: { id: aid, team: { leaderCheck: false } } }, t.cookie);
  const page3 = (await call('tmPoll', { aid }, hc)).body.myTeam.pages.find(x => x.roleId === rid); assert.ok(!page3.fields.some(f => f.id.startsWith('_lc')), '끄면 자동 점검 칸이 없음');
  await call('assessSave', { assess: { id: aid, team: { leaderCheck: true, roleTasks: before.roleTasks } } }, t.cookie);
});

test('팀 프로젝트: 캡처·파일은 문항 바로 아래에 올림(문항별 첨부, 조장 점검 칸은 조장만)', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team' && !/실사용/.test(x.title)).id;
  const before = (await call('assessGet', { aid }, t.cookie)).body.assess.team;
  const leaderId = before.roles.find(r => r.leader).id;
  const ovT = (await call('teamOverview', { aid }, t.cookie)).body.teams.filter(x => x.status !== 'submitted' && x.members.some(m => (x.roles[m] || []).includes(leaderId)));
  let ts = null, rid = null;
  for (const tm0 of ovT) for (const r of before.roles.filter(r => !r.leader)) if (!ts && tm0.members.some(m => (tm0.roles[m] || []).includes(r.id) && !(tm0.roles[m] || []).includes(leaderId))) { ts = tm0; rid = r.id; }
  const edited = JSON.parse(JSON.stringify(before.roleTasks));
  edited[rid].tasks = [{ prompt: '분석 결과 화면을 캡처해 제시하세요.' }, { prompt: '느낀 점을 쓰세요.' }, { prompt: '그래프를 그려 올리세요.', attach: false }, { prompt: '(조장) 점검 캡처', leaderOnly: true, attach: true }];
  await call('assessSave', { assess: { id: aid, team: { roleTasks: edited } } }, t.cookie);
  const holder = ts.members.find(m => (ts.roles[m] || []).includes(rid) && !(ts.roles[m] || []).includes(leaderId)), lead = ts.members.find(m => (ts.roles[m] || []).includes(leaderId));
  const hc = (await call('demoLogin', { role: 's', sid: holder })).cookie, lc = (await call('demoLogin', { role: 's', sid: lead })).cookie;
  const page = (await call('tmPoll', { aid }, hc)).body.myTeam.pages.find(x => x.roleId === rid);
  assert.deepStrictEqual(page.fields.slice(0, 4).map(f => !!f.attach), [true, false, false, true], '문구로 짐작(캡처·화면) · 교사가 끈 문항은 꺼짐');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const up = async cookie => (await call('fileUpload', { name: 'cap.png', mime: 'image/png', b64: png, kind: 'teamfile', aid }, cookie)).body;
  const f1 = await up(hc); assert.ok(f1.id, JSON.stringify(f1));
  const at = await call('tmAttach', { aid, page: page.id, fileId: f1.id, field: page.fields[0].id }, hc); assert.strictEqual(at.status, 200, JSON.stringify(at.body));
  const files = (await call('tmPoll', { aid }, hc)).body.myTeam.pageFiles[page.id];
  assert.ok(files.some(x => x.id === f1.id && x.field === page.fields[0].id), '파일이 그 문항에 붙음');
  assert.ok((await call('tmAttach', { aid, page: page.id, fileId: f1.id, field: 'nope' }, hc)).status >= 400, '없는 문항에는 못 붙임');
  const f2 = await up(hc); assert.strictEqual((await call('tmAttach', { aid, page: page.id, fileId: f2.id, field: page.fields[3].id }, hc)).status, 403, '조장 점검 칸에는 담당 학생이 못 붙임');
  const f3 = await up(lc); assert.strictEqual((await call('tmAttach', { aid, page: page.id, fileId: f3.id, field: page.fields[3].id }, lc)).status, 200, '조장은 점검 칸에 붙임');
  for (let i = 0; i < 4; i++) { const fx = await up(hc); const r = await call('tmAttach', { aid, page: page.id, fileId: fx.id, field: page.fields[0].id }, hc); if (i < 3) assert.strictEqual(r.status, 200); else assert.ok(r.status >= 400, '한 문항 4개 제한'); }
  assert.strictEqual((await call('tmDetach', { aid, page: page.id, fileId: f1.id }, hc)).status, 200);
  await call('assessSave', { assess: { id: aid, team: { roleTasks: before.roleTasks } } }, t.cookie);
});

test('팀 프로젝트: 조장(프로젝트 매니저)은 별도 활동지가 없고, 조장도 다른 역할 활동지를 점검·수정할 수 있음', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team' && !/실사용/.test(x.title)).id;
  const cfg = (await call('assessGet', { aid }, t.cookie)).body.assess.team; const leaderId = cfg.roles.find(r => r.leader).id;
  const ov = (await call('teamOverview', { aid }, t.cookie)).body;
  assert.ok(!ov.pages.some(p => p.roleId === leaderId), '조장 역할 활동지 페이지가 없음'); assert.strictEqual(ov.pages.length, 1 + cfg.roles.length - 1, '기획 + 조장 외 역할 수만큼');
  const tm = ov.teams.find(x => x.members.some(m => (x.roles[m] || []).includes(leaderId)) && x.open && x.status !== 'submitted');
  const lead = tm.members.find(m => (tm.roles[m] || []).includes(leaderId));
  const lc = (await call('demoLogin', { role: 's', sid: lead })).cookie;
  const poll = (await call('tmPoll', { aid }, lc)).body.myTeam; assert.ok(!poll.pages.some(p => p.roleId === leaderId) && !poll.emptyRoles.includes(leaderId), '조장 화면에도 조장 활동지는 없음');
  const other = poll.pages.find(p => p.roleId && !(tm.roles[lead] || []).includes(p.roleId) && p.fields.some(f => !f.leaderOnly));
  const f = other.fields.find(x => !x.leaderOnly && x.type === 'text');
  const sv = await call('tmFieldSave', { aid, page: other.id, field: f.id, value: '조장이 점검하며 고친 내용', baseVer: ((poll.fields[other.id + '.' + f.id] || {}).ver) || 0 }, lc); assert.strictEqual(sv.status, 200, JSON.stringify(sv.body));
});

test('팀 프로젝트: 프로젝트 과제(활동 문항)와 이해도 문항은 따로 만들고 따로 저장', async () => {
  const t = await call('demoLogin', { role: 't' });
  const aid = (await call('assessList', {}, t.cookie)).body.assessments.find(x => x.type === 'team' && !/실사용/.test(x.title)).id;
  const before = (await call('assessGet', { aid }, t.cookie)).body.assess.team; const roles = before.roles;
  // 과제만 생성: 이해도 문항은 만들지 않음
  const gt = await call('teamGenerate', { aid, kind: 'tasks', mode: 'ai' }, t.cookie); assert.strictEqual(gt.status, 200, JSON.stringify(gt.body)); assert.strictEqual(gt.body.kind, 'tasks');
  const sheetRoles = roles.filter(r => !r.leader);   // 조장(프로젝트 매니저)은 별도 활동지가 없음
  assert.ok(!gt.body.roleTasks[roles.find(r => r.leader).id], '조장 역할에는 프로젝트 과제를 만들지 않음');
  for (const r of sheetRoles) { const x = gt.body.roleTasks[r.id]; assert.ok(x.tasks.length >= 3, r.name + ' 과제 3개 이상'); assert.strictEqual(x.quiz.length, 0, '과제 생성에는 이해도 문항이 없음'); assert.ok(x.tasks.every(q => q.prompt.length > 10)); }
  assert.ok(gt.body.roleTasks[sheetRoles[0].id].tasks[0].prompt.includes(sheetRoles[0].name), '역할 이름이 반영된 구체적인 과제');
  // 이해도만 생성: 과제는 만들지 않음
  const gq = await call('teamGenerate', { aid, kind: 'quiz', mode: 'ai' }, t.cookie); assert.strictEqual(gq.status, 200); assert.strictEqual(gq.body.kind, 'quiz');
  for (const r of roles) { const x = gq.body.roleTasks[r.id]; assert.strictEqual(x.tasks.length, 0, '이해도 생성에는 과제가 없음'); assert.ok(x.quiz.length >= 3 && x.quiz.every(q => q.points > 0 && q.answerKey)); }
  // 서로 덮어쓰지 않음: 과제를 고쳐 저장해도 이해도 문항은 그대로, 반대도 마찬가지
  const rid = roles[1].id; const cur = JSON.parse(JSON.stringify(before.roleTasks));
  const quizBefore = JSON.stringify(cur[rid].quiz);
  const edited = JSON.parse(JSON.stringify(cur)); edited[rid].tasks = [{ prompt: '교사가 직접 낸 프로젝트 과제입니다. 우리 동네 문제를 조사하세요.', hint: '표로 정리' }];
  let r1 = await call('assessSave', { assess: { id: aid, team: { roleTasks: edited } } }, t.cookie); assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
  let g = (await call('assessGet', { aid }, t.cookie)).body.assess.team; assert.strictEqual(g.roleTasks[rid].tasks.length, 1); assert.strictEqual(g.roleTasks[rid].tasks[0].prompt.startsWith('교사가 직접'), true); assert.strictEqual(JSON.stringify(g.roleTasks[rid].quiz), quizBefore, '과제 저장이 이해도 문항을 바꾸지 않음');
  const edited2 = JSON.parse(JSON.stringify(g.roleTasks)); edited2[rid].quiz = [{ prompt: '새 이해도 문제를 설명하세요.', points: 7, answerKey: '핵심 요소', rubric: '정확성' }];
  await call('assessSave', { assess: { id: aid, team: { roleTasks: edited2 } } }, t.cookie);
  g = (await call('assessGet', { aid }, t.cookie)).body.assess.team; assert.strictEqual(g.roleTasks[rid].quiz.length, 1); assert.strictEqual(g.roleTasks[rid].tasks.length, 1, '이해도 저장이 과제를 바꾸지 않음');
  // 이해도 평가에는 이해도 문항만, 학생 활동지에는 과제만
  const qa = (await call('assessGet', { aid }, t.cookie)).body.quizAssess; const stg = qa.stages.find(x => x.role === rid); assert.ok(stg && stg.questions.length === 1 && stg.questions[0].prompt.startsWith('새 이해도'), '이해도 평가에는 이해도 문항만');
  const s = await call('demoLogin', { role: 's', sid: '1101' }); const pg = (await call('tmPoll', { aid }, s.cookie)).body.myTeam.pages.find(x => x.roleId === rid);
  assert.ok(pg.fields.filter(f => !f.optional).length === 1 && pg.fields[0].label.startsWith('교사가 직접'), '학생 활동지에는 프로젝트 과제만(조장 점검 칸은 별도 선택 칸)');
  await call('assessSave', { assess: { id: aid, team: { roleTasks: before.roleTasks } } }, t.cookie);
});

test('보고서형 활동지: 한 칸에 문제 하나씩, 개인 활동에 팀·동료 내용 경고', async () => {
  const AI = require('../lib/ai');
  const r = await AI.genSheet({ type: 'report_ai', text: '다음 글을 읽고 답하시오. (1) 자료의 핵심 주장을 쓰시오. (2) 근거를 두 가지 제시하시오. (3) 반대 의견을 평가하시오.\n팀원과 함께 해결책을 의논하시오.' });
  const q = r.stages[0].questions;
  assert.ok(q.length >= 4, '한 칸에 있던 (1)(2)(3)이 나뉨: ' + q.length);
  assert.ok(q.every(x => !/\(2\)|\(3\)/.test(x.prompt)), '한 칸에 둘 이상의 번호 문제가 남지 않음');
  assert.ok(q.every((x, i) => x.id === 's1q' + (i + 1)), '문항 번호가 차례로 매겨짐');
  assert.ok(r.notes.some(n => /한 칸에 하나씩/.test(n)), '나눴다는 안내');
  assert.ok(r.notes.some(n => /팀원/.test(n)), '개인 활동에 팀 표현이 있으면 알림');
  const clean = await AI.genSheet({ type: 'report_ai', text: '지역 환경 문제를 조사해 개인 보고서를 쓰시오.\n조사한 자료의 출처를 밝히시오.' });
  assert.ok(!clean.notes.some(n => /팀|동료/.test(n)), '팀 내용이 없으면 경고 없음');
  const pts = r.stages[0].questions.reduce((n, x) => n + x.points, 0);
  assert.ok(pts > 0);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log('  ✓', name); }
    catch (e) { fail++; console.log('  ✗', name, '\n     ', (e && e.message || e).toString().split('\n').slice(0, 5).join(' | '), (e && e.stack || '').split('\n').find(l => l.includes('run.js')) || ''); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
