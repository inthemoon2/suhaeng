'use strict';
// 순수 규칙 모음(저장소·네트워크 없음) — 테스트하기 쉽도록 분리
const SESSION_GUARD_MODES = ['noai', 'ai'];

// ─────────── 단계 이동 규칙 ───────────
// nav = { cur, max, floor } : cur 현재 단계, max 지금까지 열린 가장 먼 단계, floor 이 번호 미만은 잠김(수정·열람 불가)
// 규칙
//  1) 생성형 AI 금지(noai) 단계끼리는 floor 이상에서 앞뒤로 자유 이동
//  2) AI 단계로 들어갈 때 그 단계의 시작 비밀번호, AI 단계를 나갈 때 끝 비밀번호가 필요
//  3) AI 단계를 나가면 그 단계 이하는 모두 잠기고(floor 상승), 이후 되돌아갈 수 없음
//  4) 아직 열리지 않은 단계(> max)의 내용은 서버가 보내지 않음(미리보기 불가)
function newNav() { return { cur: 0, max: 0, floor: 0 }; }

function checkNav(stages, nav, to, pws, eq) {
  if (!Number.isInteger(to) || to < 0 || to >= stages.length) return { ok: false, error: '없는 단계입니다.' };
  if (to === nav.cur) return { ok: true, nav };
  const from = stages[nav.cur];
  if (to < nav.floor) return { ok: false, error: '이미 마친 구간은 다시 열 수 없어요.' };
  if (to > nav.cur + 1) return { ok: false, error: '한 단계씩만 이동할 수 있어요.' };
  const n = { cur: nav.cur, max: nav.max, floor: nav.floor };
  if (to < nav.cur) {                       // 뒤로
    if (from.mode === 'ai') return { ok: false, error: '생성형 AI 구간에서는 뒤로 갈 수 없어요. 끝 비밀번호로 구간을 마치세요.' };
    if (stages[to].mode === 'ai') return { ok: false, error: '마친 생성형 AI 구간으로는 돌아갈 수 없어요.' };
    n.cur = to; return { ok: true, nav: n };
  }
  // 앞으로 (to === cur + 1)
  const dest = stages[to];
  if (from.mode === 'ai') {
    if (!pws || !pws.end || !eq(pws.end, pws.expectEnd)) return { ok: false, need: 'end', error: '생성형 AI 구간 종료 비밀번호가 필요합니다.' };
    n.floor = nav.cur + 1;                  // AI 구간과 그 이전 전부 잠금
  }
  if (dest.mode === 'ai') {
    if (!pws || !pws.start || !eq(pws.start, pws.expectStart)) return { ok: false, need: 'start', error: '생성형 AI 구간 시작 비밀번호가 필요합니다.' };
  }
  n.cur = to; n.max = Math.max(nav.max, to);
  return { ok: true, nav: n };
}

// 학생에게 보내도 되는 단계 정보(열리지 않은 단계는 제목조차 숨김, 정답·채점기준 제거)
function stagesForStudent(stages, nav) {
  return stages.map((s, i) => {
    if (i > nav.max) return { id: s.id, locked: 'future', mode: null };
    if (i < nav.floor) return { id: s.id, title: s.title, mode: s.mode, locked: 'done' };
    return {
      id: s.id, title: s.title, mode: s.mode, intro: s.intro,
      questions: (s.questions || []).map(q => ({ id: q.id, type: q.type, prompt: q.prompt, points: q.points, choices: q.choices, photo: q.photo ? true : undefined, dataFile: q.dataFile ? true : undefined }))
    };
  });
}

// ─────────── 점수 급간 검증 ───────────
// 허용 점수 목록(levels)이 있으면 그 중 하나, 없으면 0..points의 0.5 단위
function allowedScores(q) {
  if (q.levels && q.levels.length) return q.levels.slice().sort((a, b) => b - a);
  return null;
}
function snapScore(q, v) {
  v = Number(v);
  if (!isFinite(v)) return 0;
  v = Math.max(0, Math.min(q.points, v));
  const al = allowedScores(q);
  if (!al) return Math.round(v * 2) / 2;
  // 가장 가까운 허용 점수(동점이면 낮은 쪽)
  return al.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) || (Math.abs(s - v) === Math.abs(best - v) && s < best)) ? s : best, al[0]);
}
function isAllowedScore(q, v) {
  v = Number(v);
  if (!isFinite(v) || v < 0 || v > q.points) return false;
  const al = allowedScores(q);
  return al ? al.includes(v) : (v * 2) % 1 === 0;
}

// 급간 환산: bands=[{min:85,score:20},...]  pct → 허용 점수만 반환
function validateBands(bands, maxScore) {
  if (!Array.isArray(bands) || bands.length < 2) return '급간은 2개 이상 필요합니다.';
  const s = bands.slice().sort((a, b) => b.min - a.min);
  if (s[s.length - 1].min !== 0) return '가장 낮은 급간의 기준은 0%여야 합니다.';
  for (let i = 0; i < s.length; i++) {
    if (!isFinite(s[i].min) || s[i].min < 0 || s[i].min > 100) return '급간 기준(%)은 0~100이어야 합니다.';
    if (!isFinite(s[i].score) || s[i].score < 0 || s[i].score > maxScore) return '급간 점수는 0~' + maxScore + '이어야 합니다.';
    if (i && s[i].min === s[i - 1].min) return '급간 기준이 겹칩니다.';
    if (i && s[i].score >= s[i - 1].score) return '높은 급간일수록 점수가 커야 합니다.';
  }
  return null;
}
function bandScore(bands, pct) {
  const s = bands.slice().sort((a, b) => b.min - a.min);
  for (const b of s) if (pct + 1e-9 >= b.min) return b.score;
  return s[s.length - 1].score;
}

// ─────────── 동료평가 계산 ───────────
// rubric 문항 점수는 반드시 그 문항 levels에 있는 값이어야 한다
function validatePeerAnswers(items, ans) {
  const out = {};
  for (const q of items) {
    if (ans[q.id] == null) continue;
    const v = Number(ans[q.id]);
    if (!q.levels.some(l => l.score === v)) throw new Error('평가 기준에 없는 점수입니다: ' + q.prompt.slice(0, 20));
    out[q.id] = v;
  }
  return out;
}
const maxOf = items => items.reduce((a, q) => a + Math.max(...q.levels.map(l => l.score)), 0);
const minOf = items => items.reduce((a, q) => a + Math.min(...q.levels.map(l => l.score)), 0);
// 받은 평가들의 비율(0~100)
function ratioOf(items, answersList) {
  if (!answersList.length) return null;
  const mx = maxOf(items), mn = minOf(items);
  const vals = answersList.map(a => {
    let sum = 0, got = 0;
    for (const q of items) if (a[q.id] != null) { sum += a[q.id]; got += Math.max(...q.levels.map(l => l.score)) - 0; }
    return got ? (sum / got) * 100 : null;
  }).filter(v => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
// 가중합(없는 평가는 가중치 재정규화) → 급간 점수
function composite(parts, weights) {
  let wsum = 0, acc = 0; const used = [];
  for (const k of Object.keys(weights)) {
    if (parts[k] == null || !(weights[k] > 0)) continue;
    wsum += weights[k]; acc += weights[k] * parts[k]; used.push(k);
  }
  return { pct: wsum ? Math.round((acc / wsum + 1e-9) * 10) / 10 : null, used, missing: Object.keys(weights).filter(k => weights[k] > 0 && !used.includes(k)) };
}

// ─────────── 과정 평가(차시 기록) ───────────
const PARTICIPATION = { min: 1, max: 5, base: 4 };   // 기본 4점, 5점대는 우수 학생을 위해 비워 둠
function clampParticipation(v) {
  v = Math.round(Number(v));
  if (!isFinite(v)) return PARTICIPATION.base;
  return Math.max(PARTICIPATION.min, Math.min(PARTICIPATION.max, v));
}

// ─────────── 세특 점검 ───────────
const SETUK_BANNED = [
  [/토익|토플|텝스|TOEIC|TOEFL|TEPS|HSK|JLPT|DELF|공인\s?어학/i, '공인어학시험 명칭'],
  [/학원|과외|사교육|인강|선행학습/, '사교육 관련 표현'],
  [/교외|전국\s?대회|경시대회|올림피아드|공모전.*수상|수상\s?경력\s?외/, '교외 대회·수상 표현'],
  [/부모|아버지|어머니|아빠|엄마|학부모|가정\s?형편/, '부모·가정 관련 표현'],
  [/[가-힣]{2,}(초등학교|중학교|고등학교|대학교)/, '학교·대학교 명칭'],
  [/서울대|연세대|고려대|카이스트|KAIST|포항공대|POSTECH|하버드|MIT/i, '대학명'],
  [/(삼성|LG|엘지|네이버|카카오|구글|Google|현대|SK|쿠팡|배달의민족)/, '기업·기관명(검토 필요)'],
  [/유튜브|유튜버|인스타|틱톡/, '특정 플랫폼 상호(검토 필요)'],
  [/아이큐|IQ|장애|질병|우울|가난/, '민감 정보 가능성']
];
function setukCheck(text, maxChars) {
  const flags = [];
  for (const [re, label] of SETUK_BANNED) { const m = String(text).match(re); if (m) flags.push({ word: m[0], label }); }
  const bytes = Buffer.byteLength(String(text), 'utf8');
  return { flags, chars: String(text).length, bytes, over: String(text).length > maxChars };
}


// ─────────── 평가계획서 → 점수 구성·평가 기준 ───────────
// 계획서 글에서 "찾을 수 있는 것만" 뽑는다(없으면 null — 지어내지 않는다).
function extractScoringFromPlan(plan) {
  const t = String(plan || '').replace(/\r/g, '');
  const out = { points: {}, weights: {}, bands: null };
  const near = (labels, unit) => {
    const m = t.match(new RegExp('(?:' + labels + ')[^\\d\\n]{0,14}(\\d{1,3})\\s*' + unit));
    return m ? Number(m[1]) : null;
  };
  const PT = { report: '보고서|결과물|산출물', quiz: '이해도|역할\\s*이해', peer: '동료\\s*평가|상호\\s*평가', process: '과정\\s*(?:중심\\s*)?평가|참여도|수업\\s*참여' };
  for (const k of Object.keys(PT)) { const v = near(PT[k], '점'); if (v != null && v > 0 && v <= 200) out.points[k] = v; }
  const WT = { mate: '조원\\s*평가|모둠원\\s*평가|팀원\\s*평가|조원\\s*상호', class: '조별\\s*발표|발표\\s*후\\s*동료|다른\\s*(?:조|팀)|반\\s*친구', teacher: '교사\\s*평가' };
  for (const k of Object.keys(WT)) { const v = near(WT[k], '%'); if (v != null && v >= 0 && v <= 100) out.weights[k] = v; }
  const up = []; let m; const re = /(\d{1,3}(?:\.\d+)?)\s*%?\s*이상[^\d\n]{0,8}(\d{1,3})\s*점/g;
  while ((m = re.exec(t))) up.push({ min: Number(m[1]), score: Number(m[2]) });
  const lowRe = /(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:미만|이하)[^\d\n]{0,8}(\d{1,3})\s*점/g; let low = null;
  while ((m = lowRe.exec(t))) if (low == null || Number(m[2]) < low) low = Number(m[2]);
  if (up.length && low != null) up.push({ min: 0, score: low });
  const seen = new Set(); const bands = up.filter(b => !seen.has(b.min) && seen.add(b.min));
  if (bands.length >= 2) out.bands = bands.sort((a, b) => b.min - a.min);
  return out;
}
// 기준표(rubric) 만점 합을 total 에 맞게 비례 환산(정수, 단계가 겹치면 합침)
function scaleRubric(rubric, total) {
  const mx = r => Math.max(...r.levels.map(l => l.score));
  const sum = rubric.reduce((a, r) => a + mx(r), 0);
  if (!rubric.length || !sum || !(total > 0)) return rubric;
  let left = total;
  return rubric.map((r, i) => {
    const m0 = mx(r), m1 = i === rubric.length - 1 ? left : Math.max(1, Math.round(total * m0 / sum));
    left -= m1;
    const seen = new Set();
    const levels = r.levels.map(l => ({ score: Math.round(l.score / m0 * m1), desc: l.desc })).filter(l => !seen.has(l.score) && seen.add(l.score));
    return { id: r.id, name: r.name, levels };
  });
}
function scaleBands(bands, oldMax, newMax) {
  if (!(oldMax > 0) || oldMax === newMax) return bands.map(b => ({ min: b.min, score: b.score }));
  return bands.map(b => ({ min: b.min, score: Math.round(b.score / oldMax * newMax) }));
}
// ai·계획서 글에서 뽑은 값(heur)·현재 설정(cur)을 합쳐 "제안"을 만든다. 찾은 것과 기본값을 구분해서 알려 준다.
function buildScoringProposal(ai, heur, cur) {
  ai = ai || {}; heur = heur || { points: {}, weights: {}, bands: null };
  const found = { points: {}, weights: {}, rubric: false, bands: false }, warnings = [];
  const pick = (a, b) => (a != null && isFinite(Number(a)) && Number(a) >= 0) ? Number(a) : (b != null ? Number(b) : null);
  const scoring = {};
  for (const k of ['report', 'quiz', 'peer', 'process']) {
    const v = pick((ai.points || {})[k], heur.points[k]);
    found.points[k] = v != null; scoring[k] = v != null ? Math.min(200, Math.round(v)) : cur.scoring[k];
  }
  const weights = {};
  for (const k of ['mate', 'class', 'teacher']) {
    const cw = (cur.peer.targets.find(t => t.id === k) || {}).weight || 0;
    const v = pick((ai.peerWeights || {})[k], heur.weights[k]);
    found.weights[k] = v != null; weights[k] = v != null ? Math.min(100, v) : cw;
  }
  let rubric = null;
  if (Array.isArray(ai.rubric) && ai.rubric.length) {
    const r = ai.rubric.slice(0, 10).map((x, i) => ({
      id: 'r' + (i + 1), name: String(x.name || '').slice(0, 80),
      levels: (x.levels || []).slice(0, 7).map(l => ({ score: Math.max(0, Number(l.score) || 0), desc: String(l.desc || '').slice(0, 120) })).filter(l => isFinite(l.score)).sort((a, b) => b.score - a.score)
    })).filter(x => x.name && x.levels.length >= 2);
    if (r.length) { rubric = r; found.rubric = true; }
  }
  if (!rubric) { rubric = scaleRubric(cur.reportRubric, scoring.report); }
  const rubMax = rubric.reduce((a, r) => a + Math.max(...r.levels.map(l => l.score)), 0);
  if (rubMax !== scoring.report) warnings.push('보고서 평가 기준의 만점 합(' + rubMax + '점)이 보고서 배점(' + scoring.report + '점)과 달라요. 맞춰 주세요.');
  const oldMax = cur.peer.maxScore;
  let bands = ai.bands || heur.bands || null, bandMax = scoring.peer;
  if (bands && !D_validOrNull(bands, bandMax)) found.bands = true;
  else if (bands) { warnings.push('계획서에서 읽은 급간이 동료평가 배점(' + bandMax + '점)과 맞지 않아 쓰지 않았어요.'); bands = null; }
  if (!bands) {
    const sc = scaleBands(cur.peer.bands, oldMax, bandMax);
    bands = D_validOrNull(sc, bandMax) ? null : sc;
    warnings.push(bands ? '평가계획서에서 동료평가 급간을 찾지 못해 기존 급간을 배점에 맞춰 환산했어요. 계획서와 같은지 꼭 확인하세요.' : '평가계획서에서 동료평가 급간을 찾지 못했어요. 급간은 직접 입력해 주세요(현재 값은 그대로 둬요).');
  }
  const wsum = weights.mate + weights.class + weights.teacher;
  if (!wsum) warnings.push('동료평가 반영 비율이 모두 0이에요.');
  return { scoring, reportRubric: rubric, peer: { weights, maxScore: bands ? bandMax : oldMax, bands: bands || null }, found, warnings };
}
function D_validOrNull(bands, maxScore) { return validateBands(bands, maxScore); }

// ─────────── 역할 정리 ───────────
// · 사회문제 정의(주제 선정)는 팀원 모두가 함께 하는 활동(기획 페이지)이라 특정 학생의 역할로 두지 않는다.
// · 데이터 수집과 데이터 전처리는 하나의 역할로 묶는다.
const PROBLEM_DEF_RE = /(문제\s*(정의|선정|설정)|주제\s*선정)/;
const OTHER_JOB_RE = /(분석|제작|발표|조사|수집|전처리|검증|윤리|디자인|관리|조장|매니저|개발|시각화|설계|기획|소통)/;
const DATA_ROLE_RE = /데이터\s*수집|전처리/;
const DATA_ROLE_NAME = '데이터 수집·전처리 담당';
function tidyRoles(roles) {
  const out = [], dropped = [], idMap = {};
  let data = null; const mergedNames = [];
  for (const r of roles) {
    const nm = String(r.name || '');
    if (PROBLEM_DEF_RE.test(nm) && !OTHER_JOB_RE.test(nm) && !r.leader) { dropped.push(r); continue; }
    if (DATA_ROLE_RE.test(nm) && !r.leader) {
      if (!data) { data = Object.assign({}, r); data._from = [r]; out.push(data); }
      else {
        data._from.push(r);
        const cat = (a, b) => [...new Set(String(a || '').split('\n').concat(String(b || '').split('\n')).filter(Boolean))].join('\n');
        data.guide = cat(data.guide, r.guide).slice(0, 1500); data.tguide = cat(data.tguide, r.tguide).slice(0, 1500);
        if (r.id) idMap[r.id] = data.id;
      }
      continue;
    }
    out.push(r);
  }
  if (data && data._from.length > 1) {
    data.name = DATA_ROLE_NAME; data.desc = '데이터를 모으고, 분석에 쓸 수 있게 정리(전처리)하는 일까지 함께 맡아요.';
    mergedNames.push(...data._from.map(x => x.name));
  }
  if (data) delete data._from;
  const droppedIds = dropped.map(r => r.id).filter(Boolean);
  const changed = dropped.length > 0 || mergedNames.length > 0;
  if (out.length && !out.some(r => r.leader)) out[0].leader = true;
  return { roles: out, idMap, droppedIds, mergedNames, droppedNames: dropped.map(r => r.name), changed };
}

module.exports = { tidyRoles, extractScoringFromPlan, scaleRubric, scaleBands, buildScoringProposal, newNav, checkNav, stagesForStudent, allowedScores, snapScore, isAllowedScore, validateBands, bandScore, validatePeerAnswers, maxOf, minOf, ratioOf, composite, PARTICIPATION, clampParticipation, setukCheck, SESSION_GUARD_MODES };
