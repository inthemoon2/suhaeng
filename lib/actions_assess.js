'use strict';
// 수행평가 생성·활동지·응시·이탈 감지·채점
const S = require('./store');
const C = require('./crypto');
const AI = require('./ai');
const D = require('./domain');
const U = require('./util');

const TYPES = ['solve', 'report_ai', 'team'];
const STATUS = ['draft', 'open', 'closed'];
const EVENT_TYPES = ['hidden', 'blur', 'fullscreen_exit', 'paste', 'copy', 'cut', 'contextmenu', 'shortcut', 'drop', 'offline'];

const defaultSettings = () => ({ points: 100, weight: 0, durationMin: 0, perRoleMin: 0, leaveDetect: true, deductUnit: 0, deductReason: '', autoDeduct: false, startPw: '', due: '', maxChars: 500 });

function defaultTeamCfg() {
  return {
    phase: 'profile', maxSize: 5, teamCount: 6, allowShareRole: true, maxRolesPerStudent: 2, maxPerRole: 2,   // 한 명이 최대 2개 역할, 한 역할은 최대 2명
    roles: [
      { id: 'lead', name: '조장(프로젝트 매니저)', desc: '일정을 관리하고 팀원의 결과물을 점검·수정합니다.', guide: '• 팀의 일정과 역할 분담을 점검합니다.\n• 차시마다 팀원 활동지와 파일의 오류를 확인하고 고칩니다.\n• 최종 보고서를 제출합니다.', tguide: '• 조장은 점검·수정·제출 권한을 가집니다. 차시마다 팀원 활동지 오류 점검 기록이 남는지 확인하세요.\n• 평가 관점: 일정 관리, 팀원 결과물 점검의 구체성, 최종 보고서 완성도.\n• 이해도 평가: “점검 기준과 실제로 고친 사례”를 묻는 문항을 권장합니다.', leader: true },
      { id: 'research', name: '자료 조사 담당', desc: '문제와 관련된 자료를 찾고 신뢰도를 검증합니다.', guide: '• 생성형 AI가 준 정보의 출처를 확인합니다.\n• 믿을 수 있는 자료만 팀에 공유합니다.', tguide: '• 평가 관점: 자료의 출처 확인, AI가 준 정보를 교차 검증한 근거.\n• 활동지는 “찾은 자료 → 신뢰도 판단 → 팀 공유 내용” 순서가 좋습니다.\n• 이해도 평가: 출처 검증 방법과 부정확한 정보를 걸러낸 사례를 묻습니다.' },
      { id: 'build', name: '제작·분석 담당', desc: '해결 방안을 실제로 만들거나 분석합니다.', guide: '• 해결책을 구체적인 결과물로 만듭니다.\n• 과정과 오류를 기록합니다.', tguide: '• 평가 관점: 해결책이 구체적 결과물로 나왔는지, 오류와 수정 과정이 기록됐는지.\n• 활동지는 “설계 → 제작·분석 → 결과 점검” 흐름을 권장합니다.\n• 이해도 평가: 선택한 방법의 이유와 한계를 묻습니다.' },
      { id: 'present', name: '디자인·발표 담당', desc: '결과물을 보기 좋게 정리하고 발표를 준비합니다.', guide: '• 보고서와 발표 자료의 디자인을 맡습니다.\n• 발표 흐름을 팀과 함께 정합니다.', tguide: '• 평가 관점: 정보 전달력, 발표 흐름, 팀 결과물의 일관성.\n• 활동지는 “핵심 메시지 → 자료 구성 → 발표 연습 피드백” 순서가 좋습니다.\n• 이해도 평가: 청중에게 전달할 핵심 3가지와 근거를 묻습니다.' },
      { id: 'ethics', name: 'AI 윤리·소통 담당', desc: '생성형 AI 활용의 윤리 점검과 팀 소통을 돕습니다.', guide: '• AI 활용 과정의 저작권·편향·개인정보 문제를 점검합니다.\n• 팀원 의견을 조율합니다.', tguide: '• 평가 관점: 저작권·편향·개인정보 점검의 구체성, 팀 의견 조율 사례.\n• 활동지는 “AI 활용 기록 → 윤리 점검 → 개선 제안” 흐름을 권장합니다.\n• 이해도 평가: 실제 점검 사례와 개선 방법을 묻습니다.' }
    ],
    planFields: [
      { id: 'problem', label: '해결하려는 문제', hint: '누가, 어떤 불편을 겪나요?' },
      { id: 'goal', label: '프로젝트 목표', hint: '무엇을 달성할 건가요?' },
      { id: 'schedule', label: '차시별 계획과 역할 분담', hint: '차시마다 누가 무엇을 하나요?' },
      { id: 'expect', label: '기대 결과', hint: '어떤 결과물이 나오나요?' }
    ],
    sessions: [
      { n: 1, kind: 'worksheet', title: '활동지 1차시' }, { n: 2, kind: 'worksheet', title: '활동지 2차시' }, { n: 3, kind: 'worksheet', title: '활동지 3차시' },
      { n: 4, kind: 'presentation', title: '발표 1차시' }, { n: 5, kind: 'presentation', title: '발표 2차시' },
      { n: 6, kind: 'quiz', title: '이해도 평가' }
    ],
    roleTasks: {},                  // 역할별 활동지 문항(AI 생성 또는 교사 업로드). 문항 종류: text(서술) · url(링크, 예: 코랩) · select(선택) / 조장만 작성(leaderOnly)
    leaderCheck: true,              // 담당이 아닌 역할의 활동지 끝에 '조장 점검' 칸을 자동으로 붙임
    genMode: 'ai',                  // 'ai' | 'upload'
    // 점수 구성은 평가계획서 기준이다. report·peer·process는 계획서의 만점 구성(합계=수행평가 만점)이고,
    // quiz는 계획서 구성과 별도로 두는 '이해도 점검 만점'이다(학생이 못 받은 만큼 전체 점수에서 차감). 값은 계획서로 확인할 때까지 임시값.
    scoring: { report: 50, peer: 50, process: 10, quiz: 10 }, scoringSource: 'default', scoringFound: {},
    reportRubric: [
      { id: 'r1', name: '문제 정의와 기획의 구체성', levels: [{ score: 10, desc: '매우 구체적' }, { score: 8, desc: '구체적' }, { score: 6, desc: '보통' }, { score: 4, desc: '미흡' }] },
      { id: 'r2', name: '역할별 결과물의 충실성', levels: [{ score: 20, desc: '충실' }, { score: 16, desc: '대체로 충실' }, { score: 12, desc: '보통' }, { score: 8, desc: '미흡' }] },
      { id: 'r3', name: '생성형 AI 활용의 비판적 검토', levels: [{ score: 10, desc: '근거와 검증 우수' }, { score: 8, desc: '검증함' }, { score: 6, desc: '일부 검증' }, { score: 4, desc: '검증 미흡' }] }
    ],
    peer: {
      targets: [{ id: 'mate', label: '조원 평가', weight: 30, on: true }, { id: 'class', label: '조별 발표 후 동료 평가', weight: 30, on: true }, { id: 'teacher', label: '교사 평가', weight: 40, on: true }],
      items: {}, maxScore: 20, bands: [{ min: 85, score: 20 }, { min: 70, score: 16 }, { min: 55, score: 12 }, { min: 0, score: 8 }]
    },
    presReleased: false
  };
}

// ───── 입력 정리(허용 항목만 남기고 길이 제한·개인정보 지우기) ─────
// 평가 영역(루브릭 항목): [{name, points, levels?}] — 있으면 문항 배점은 영역 점수의 합
// 요청에 담긴 PDF(최대 2개, 각 3MB 이하)
function pdfList(p) {
  const arr = [].concat(p.pdfs || [], p.pdfB64 || []).filter(Boolean).slice(0, 2).map(String);
  for (const x of arr) if (Buffer.from(x, 'base64').length > 3 * 1024 * 1024) throw U.err('SIZE', 'PDF는 3MB 이하만 쓸 수 있어요.');
  return arr;
}
function cleanCriteria(list) {
  return (Array.isArray(list) ? list : []).slice(0, 8).map(c => {
    const pts = Math.max(0, Math.min(100, Number(c && c.points) || 0));
    let lv = Array.isArray(c && c.levels) ? c.levels.map(Number).filter(x => isFinite(x) && x >= 0 && x <= pts) : [];
    lv = [...new Set(lv)].sort((a, b) => b - a);
    return { name: U.text(c && c.name, 40), points: pts, levels: lv.length ? lv : undefined };
  }).filter(c => c.name && c.points > 0);
}
function cleanQuestion(q, si, qi) {
  const type = ['short', 'long', 'mcq'].includes(q.type) ? q.type : 'short';
  const criteria = type === 'mcq' ? [] : cleanCriteria(q.criteria);
  const points = criteria.length ? Math.round(criteria.reduce((n, c) => n + c.points, 0) * 10) / 10 : Math.max(0, Math.min(100, Number(q.points) || 0));
  let levels = criteria.length ? [] : (Array.isArray(q.levels) ? q.levels.map(Number).filter(x => isFinite(x) && x >= 0 && x <= points) : []);
  levels = [...new Set(levels)].sort((a, b) => b - a);
  return {
    id: /^[\w-]{1,24}$/.test(q.id || '') ? q.id : 's' + (si + 1) + 'q' + (qi + 1) + C.rand(3),
    type, prompt: U.text(q.prompt, 2000), points,
    choices: type === 'mcq' ? (q.choices || []).slice(0, 8).map(c => U.text(c, 200)) : undefined,
    answerKey: U.text(q.answerKey, 2000), rubric: U.text(q.rubric, 2000), levels: levels.length ? levels : undefined,
    criteria: criteria.length ? criteria : undefined,
    photo: q.photo ? true : undefined,   // 📷 학생이 이 문항 바로 아래에 사진(캡처)을 올리는 칸
    dataFile: q.dataFile ? true : undefined   // 📎 CSV·엑셀 파일을 올리는 칸
  };
}
function cleanStages(stages) {
  return (stages || []).slice(0, 10).map((s, i) => ({
    id: /^[\w-]{1,24}$/.test(s.id || '') ? s.id : 's' + (i + 1) + C.rand(3),
    title: U.text(s.title, 80), mode: s.mode === 'ai' ? 'ai' : 'noai', intro: U.text(s.intro, 1500),
    role: s.role ? U.str(s.role, 24) : undefined,
    aiHint: s.mode === 'ai' ? U.text(s.aiHint, 600) : undefined,
    questions: (s.questions || []).slice(0, 40).map((q, j) => cleanQuestion(q, i, j))
  }));
}
// 이해도 평가 제한 시간: 역할 1개당 perRoleMin분 × 맡은 역할 수(0이면 모두 같은 고정 시간)
function limitMinFor(a, nRoles) {
  if (a.roleScoped) {
    const per = a.settings.perRoleMin != null ? a.settings.perRoleMin : 20;
    if (per > 0) return per * Math.max(1, nRoles || 1);
  }
  return a.settings.durationMin || 0;
}
// 교사가 학생 개인에게 준 시간 조정: mode 'add'(기본 시간에 ±분) | 'set'(총 시간 지정). 없으면 기본 시간 그대로.
function effLimit(base, adj) {
  if (!adj || !adj.mode) return base;
  if (adj.mode === 'set') return Math.max(1, Math.min(600, Math.round(adj.min)));
  if (!base) return base;                                   // 시간 제한이 없는 평가에는 ±분을 더할 수 없다
  return Math.max(1, Math.min(600, Math.round(base + adj.min)));
}
function cleanSettings(s, base) {
  s = s || {};
  const o = Object.assign({}, base);
  o.points = 100;   // 모든 수행평가 만점은 100점(학기 반영은 비율로)
  o.weight = Math.max(0, Math.min(100, Number(s.weight) || 0));
  o.durationMin = Math.max(0, Math.min(300, Math.round(Number(s.durationMin) || 0)));
  o.perRoleMin = Math.max(0, Math.min(120, Math.round(Number(s.perRoleMin) || 0)));   // 이해도 평가: 맡은 역할 1개당 시간(분), 0이면 고정 시간(durationMin)
  o.leaveDetect = s.leaveDetect !== false;
  o.testMode = s.testMode === undefined ? !!(base && base.testMode) : !!s.testMode;   // 테스트 모드: 학생 화면 점검용(전체화면 경고창 취소·시간 정지 허용). 실제 평가 때는 꺼 둔다.
  o.deductUnit = Math.max(0, Math.min(50, Number(s.deductUnit) || 0));
  o.deductReason = U.text(s.deductReason, 300);
  o.autoDeduct = !!s.autoDeduct;
  o.startPw = U.str(s.startPw, 40);
  o.due = U.str(s.due, 30);
  o.maxChars = Math.max(100, Math.min(2000, Number(s.maxChars) || 500));
  return o;
}
function cleanTeam(t, base) {
  t = t || {};
  const o = Object.assign({}, base);
  o.maxSize = Math.max(2, Math.min(8, Math.round(Number(t.maxSize) || 5)));
  o.teamCount = Math.max(1, Math.min(15, Math.round(Number(t.teamCount) || 6)));
  o.maxRolesPerStudent = Math.max(1, Math.min(3, Math.round(Number(t.maxRolesPerStudent) || base.maxRolesPerStudent || 2)));
  o.maxPerRole = Math.max(1, Math.min(5, Math.round(Number(t.maxPerRole) || base.maxPerRole || 2)));
  o.allowShareRole = o.maxPerRole > 1;
  o.genMode = t.genMode === 'upload' ? 'upload' : 'ai';
  o.presReleased = !!t.presReleased;
  if (Array.isArray(t.roles)) {
    const ids = new Set();
    o.roles = t.roles.slice(0, 10).map((r, i) => {
      let id = /^[a-z][\w]{0,15}$/.test(r.id || '') ? r.id : 'r' + C.rand(5).toLowerCase();
      if (ids.has(id)) id = id + i; ids.add(id);
      return { id, name: U.text(r.name, 40), desc: U.text(r.desc, 200), guide: U.text(r.guide, 1500), tguide: U.text(r.tguide, 1500), leader: !!r.leader };
    });
    if (!o.roles.some(r => r.leader) && o.roles[0]) o.roles[0].leader = true;
  }
  if (Array.isArray(t.planFields)) o.planFields = t.planFields.slice(0, 10).map((f, i) => ({ id: /^[\w]{1,16}$/.test(f.id || '') ? f.id : 'pf' + i + C.rand(2), label: U.text(f.label, 60), hint: U.text(f.hint, 120), attach: f.attach ? true : undefined, dataFile: f.dataFile ? true : undefined }));
  if (Array.isArray(t.sessions)) o.sessions = t.sessions.slice(0, 20).map((s, i) => ({ n: i + 1, kind: ['worksheet', 'presentation', 'quiz'].includes(s.kind) ? s.kind : 'worksheet', title: U.text(s.title, 40) }));
  if (t.scoring) {
    const sc = {};
    for (const k of ['report', 'quiz', 'peer', 'process']) sc[k] = Math.max(0, Math.min(200, Number(t.scoring[k]) || 0));
    const prev = base.scoring || {};
    const changed = ['report', 'quiz', 'peer', 'process'].some(k => sc[k] !== prev[k]);
    o.scoring = sc;
    // 출처: 계획서로 만든 값이면 'plan', 계획서 값이 아닌 숫자로 바뀌면 'manual'
    o.scoringSource = t.scoringSource === 'plan' ? 'plan' : changed ? 'manual' : (['plan', 'manual', 'default'].includes(base.scoringSource) ? base.scoringSource : 'default');
    o.scoringFound = o.scoringSource === 'plan' && t.scoringFound && typeof t.scoringFound === 'object'
      ? Object.fromEntries(['report', 'quiz', 'peer', 'process'].map(k => [k, !!t.scoringFound[k]])) : (o.scoringSource === 'plan' ? (base.scoringFound || {}) : {});
  }
  if (Array.isArray(t.reportRubric)) {
    o.reportRubric = t.reportRubric.slice(0, 10).map((r, i) => ({
      id: /^[\w]{1,12}$/.test(r.id || '') ? r.id : 'r' + i + C.rand(2), name: U.text(r.name, 80),
      levels: (r.levels || []).slice(0, 7).map(l => ({ score: Math.max(0, Number(l.score) || 0), desc: U.text(l.desc, 120) })).sort((a, b) => b.score - a.score)
    })).filter(r => r.levels.length >= 2);
  }
  if (t.leaderCheck != null) o.leaderCheck = !!t.leaderCheck;
  if (t.roleTasks && typeof t.roleTasks === 'object') {
    o.roleTasks = {};
    for (const r of o.roles) {
      const m = t.roleTasks[r.id]; if (!m) continue;
      o.roleTasks[r.id] = {
        tasks: (m.tasks || []).slice(0, 12).map((x, i) => {
          const options = x.type === 'select' ? (Array.isArray(x.options) ? x.options : []).slice(0, 8).map(o => U.text(o, 60).trim()).filter(Boolean) : [];
          const type = x.type === 'url' ? 'url' : (x.type === 'select' && options.length >= 2 ? 'select' : 'text');
          return { id: r.id + '_t' + (i + 1), prompt: U.text(x.prompt, 800), hint: U.text(x.hint, 300), type, options: type === 'select' ? options : undefined, required: !!x.required, leaderOnly: !!x.leaderOnly, attach: x.attach == null ? undefined : !!x.attach, dataFile: x.dataFile ? true : undefined };
        }),
        quiz: (m.quiz || []).slice(0, 8).map((x, i) => ({ id: r.id + '_q' + (i + 1), type: 'long', prompt: U.text(x.prompt, 800), points: Math.max(1, Math.min(30, Number(x.points) || 5)), answerKey: U.text(x.answerKey, 800), rubric: U.text(x.rubric, 800) }))
      };
    }
  }
  if (t.peer) {
    const p = {};
    p.targets = (t.peer.targets || base.peer.targets).slice(0, 5).map(x => ({ id: ['mate', 'class', 'teacher'].includes(x.id) ? x.id : 'mate', label: U.text(x.label, 30), weight: Math.max(0, Math.min(100, Number(x.weight) || 0)), on: x.on !== false }));
    p.maxScore = Math.max(1, Math.min(100, Number(t.peer.maxScore) || 20));
    p.bands = (t.peer.bands || []).slice(0, 8).map(b => ({ min: Number(b.min), score: Number(b.score) }));
    const bErr = D.validateBands(p.bands, p.maxScore);
    if (bErr) throw U.err('BANDS', '동료평가 급간 오류: ' + bErr);
    p.items = {};
    for (const tg of p.targets) {
      const arr = (t.peer.items && t.peer.items[tg.id]) || [];
      p.items[tg.id] = arr.slice(0, 10).map((q, i) => ({
        id: tg.id + '_' + (i + 1), prompt: U.text(q.prompt, 300),
        levels: (q.levels || []).slice(0, 7).map(l => ({ score: Number(l.score), desc: U.text(l.desc, 120) })).filter(l => isFinite(l.score) && l.score >= 0).sort((a, b) => b.score - a.score)
      })).filter(q => q.prompt && q.levels.length >= 2);
    }
    o.peer = p;
  }
  return o;
}

// ───── 학생에게 보여 줄 화면 데이터 ─────
function curStage(stages, nav) { return stages[Math.min(nav.cur, stages.length - 1)]; }
function studentView(assess, att, secretsHint) {
  const stages = U.effStages(assess, att);
  const sv = D.stagesForStudent(stages, att.nav);
  const vis = new Set();
  sv.forEach((s, i) => { if (s.questions) s.questions.forEach(q => vis.add(q.id)); });
  const answers = {}; for (const k of vis) if (att.answers[k] != null) answers[k] = att.answers[k];
  const photos = {}; for (const k of vis) if ((att.photos || {})[k] && att.photos[k].length) photos[k] = att.photos[k];
  const files = {}; for (const k of vis) if ((att.files || {})[k] && att.files[k].length) files[k] = att.files[k];
  const evidence = {};
  stages.forEach((s, i) => { if (i >= att.nav.floor && i <= att.nav.max && att.evidence[s.id]) evidence[s.id] = att.evidence[s.id]; });
  const cur = curStage(stages, att.nav);
  return {
    aid: assess.id, title: assess.title, type: assess.type, intro: assess.intro, status: att.status,
    stages: sv, nav: att.nav, answers, photos, files, evidence, mode: cur ? cur.mode : 'noai',
    leaveDetect: assess.settings.leaveDetect !== false, testMode: !!assess.settings.testMode, paused: !!att.pausedAt, startedAt: att.startedAt, deadline: att.deadline || null,
    serverNow: U.now(), submittedAt: att.submittedAt || null, points: assess.settings.points
  };
}
const attId = (aid, b) => aid + ':' + b;

function deductOf(assess, att) {
  const unit = assess.settings.deductUnit || 0;
  const counted = (att.events || []).filter(e => e.status === 'counted').length;
  return { counted, unit, manual: att.manualDeduct || 0, total: Math.round((counted * unit + (att.manualDeduct || 0)) * 10) / 10 };
}
function questionsOf(assess, att) { return U.effStages(assess, att).flatMap(s => s.questions || []); }
function scoreOf(assess, att, grade) {
  const qs = questionsOf(assess, att);
  const max = qs.reduce((a, q) => a + q.points, 0);
  let raw = 0, autoRaw = 0, graded = 0;
  for (const q of qs) {
    const it = grade && grade.items && grade.items[q.id];
    if (!it) continue;
    const a = it.auto == null ? 0 : it.auto;
    autoRaw += a; raw += (it.teacher != null ? it.teacher : a); if (it.auto != null || it.teacher != null) graded++;
  }
  const P = assess.settings.points;
  const scale = max ? P / max : 0;
  const d = deductOf(assess, att);
  const base = U.round1(raw * scale), autoBase = U.round1(autoRaw * scale);
  return { max, raw, base, autoBase, deduct: d.total, final: Math.max(0, U.round1(base - d.total)), autoFinal: Math.max(0, U.round1(autoBase - d.total)), graded, total: qs.length, points: P };
}

module.exports = function (A) {
  // ═══════ 교사: 수행평가 관리 ═══════
  A.assessCreate = { auth: 't', fn: async (p, u) => {
    if (!TYPES.includes(p.type)) throw U.err('TYPE', '유형을 선택해 주세요.');
    const id = 'a' + C.rand(7).toLowerCase();
    const a = {
      id, type: p.type, title: U.text(p.title, 80) || '새 수행평가', intro: '', status: 'draft', released: false, plan: '',
      settings: defaultSettings(), stages: [], created: U.now(), order: U.now()
    };
    if (p.type === 'team') { a.team = defaultTeamCfg(); a.settings.leaveDetect = false; }
    await S.putDoc('assess', id, a);
    await S.putDoc('assessSecret', id, { pw: {} });
    await U.audit(u, 'assessCreate', a.title);
    return { assess: a };
  } };
  A.assessList = { auth: 't', fn: async () => {
    const list = (await S.listDocs('assess')).filter(a => !a.parent);
    list.sort((a, b) => a.order - b.order);
    const atts = await S.listDocs('attempt');
    const students = (await S.listDocs('student')).length;
    return {
      students, assessments: list.map(a => {
        const mine = atts.filter(t => t.aid === a.id || (a.type === 'team' && t.aid === a.id + '_quiz'));
        return { id: a.id, type: a.type, title: a.title, status: a.status, points: a.settings.points, weight: a.settings.weight, due: a.settings.due, released: !!a.released, started: mine.length, submitted: mine.filter(t => t.status === 'submitted').length, stages: a.stages.length, archived: !!a.archived };
      })
    };
  } };
  A.assessGet = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const sec = (await S.getDoc('assessSecret', a.id)) || { pw: {} };
    const child = a.type === 'team' ? await S.getDoc('assess', a.id + '_quiz') : null;
    return { assess: a, secrets: sec.pw, quizAssess: child };
  } };
  A.assessSave = { auth: 't', fn: async (p, u) => {
    const inp = p.assess || {};
    const upd = await S.updateDoc('assess', U.str(inp.id, 20), a => {
      if (inp.title != null) a.title = U.text(inp.title, 80);
      if (inp.intro != null) a.intro = U.text(inp.intro, 3000);
      if (inp.plan != null) a.plan = U.text(inp.plan, 20000);
      if (inp.status != null) { if (!STATUS.includes(inp.status)) throw U.err('STATUS', '상태 값 오류'); a.status = inp.status; }
      if (inp.settings) a.settings = cleanSettings(inp.settings, a.settings);
      if (inp.stages) a.stages = cleanStages(inp.stages);
      if (inp.team && a.type === 'team') a.team = cleanTeam(Object.assign({}, inp.team, { phase: undefined }), a.team);
      for (const k of ['planFiles', 'problemFiles']) if (Array.isArray(inp[k])) a[k] = inp[k].slice(0, 6).map(f => ({ id: U.str(f.id, 30), name: U.text(f.name, 80), text: f.text ? U.text(f.text, 12000) : undefined })).filter(f => f.id);   // text: 파일에서 읽은 글(다시 올리거나 내려받지 않아도 AI가 씀)
      if (inp.links) a.links = (inp.links || []).slice(0, 10).map(l => ({ label: U.text(l.label, 40), url: U.isHttpUrl(l.url) ? U.str(l.url, 400) : '' })).filter(l => l.url);
      a.updated = U.now();
      // AI 단계는 학생에게 비밀번호를 받아야 하므로 비밀번호 설정 여부를 확인할 수 있게 표시만 남김
    });
    if (!upd) throw U.err('NOT_FOUND', '수행평가를 찾을 수 없습니다.');
    if (p.secrets && typeof p.secrets === 'object') {
      const pw = {};
      for (const k of Object.keys(p.secrets).slice(0, 12)) { const v = p.secrets[k] || {}; pw[U.str(k, 24)] = { start: U.str(v.start, 40), end: U.str(v.end, 40) }; }
      await S.putDoc('assessSecret', upd.id, { pw });
    }
    if (upd.type === 'team') await syncQuizAssess(upd);
    await U.audit(u, 'assessSave', upd.title);
    return { assess: upd };
  } };
  // 삭제 = 목록에서 치우기(보관). 학생 답안·채점·팀 기록은 저장소에 그대로 남아서 복원할 수 있어요. 팀 프로젝트의 숨은 이해도 평가도 함께 처리.
  const setArchived = async (aid, on) => {
    const all = await S.listDocs('assess');
    const ids = [aid, ...all.filter(x => x.parent === aid).map(x => x.id)];
    for (const id of ids) await S.updateDoc('assess', id, a => {
      if (on) { if (!a.archived) a.prevStatus = a.status; a.status = 'closed'; a.archived = true; a.archivedAt = U.now(); }
      else { a.archived = false; a.status = a.prevStatus || 'draft'; delete a.archivedAt; }
    });
  };
  A.assessDelete = { auth: 't', fn: async (p, u) => {
    const aid = U.str(p.aid, 20); if (!(await S.getDoc('assess', aid))) throw U.err('NOT_FOUND', '없는 수행평가예요.');
    await setArchived(aid, true);
    await U.audit(u, 'assessArchive', aid);
    return { ok: true };
  } };
  A.assessRestore = { auth: 't', fn: async (p, u) => {
    const aid = U.str(p.aid, 20); if (!(await S.getDoc('assess', aid))) throw U.err('NOT_FOUND', '없는 수행평가예요.');
    await setArchived(aid, false);
    await U.audit(u, 'assessRestore', aid);
    return { ok: true };
  } };

  // 팀 프로젝트의 이해도 평가는 숨은 하위 수행평가(`<aid>_quiz`)로 관리 → 이탈 감지·채점·PDF를 그대로 재사용
  async function syncQuizAssess(a) {
    const roles = a.team.roles;
    const stages = roles.filter(r => (a.team.roleTasks[r.id] || {}).quiz && a.team.roleTasks[r.id].quiz.length).map((r, i) => ({
      id: 'q' + r.id, title: r.name + ' 이해도 점검', mode: 'noai', role: r.id, intro: '내 역할에 대한 이해를 확인하는 문제예요. 생성형 AI·다른 창을 사용할 수 없습니다.',
      questions: a.team.roleTasks[r.id].quiz.map(q => ({ id: q.id, type: 'long', prompt: q.prompt, points: q.points, answerKey: q.answerKey, rubric: q.rubric }))
    }));
    const id = a.id + '_quiz';
    await S.updateDoc('assess', id, q => {
      q.title = a.title + ' — 이해도 평가'; q.stages = stages; q.parent = a.id; q.roleScoped = true; q.intro = q.intro || '';
      q.settings.points = a.team.scoring.quiz || 20;
      if (q.settings.perRoleMin == null) q.settings.perRoleMin = 20;
    }, () => ({ id, type: 'solve', title: '', status: 'draft', released: false, intro: '', plan: '', settings: Object.assign(defaultSettings(), { leaveDetect: true, deductUnit: 2, durationMin: 20, perRoleMin: 20, points: 20 }), stages: [], created: U.now(), order: U.now() }));
  }

  // ═══════ 교사: AI 활동지 생성 ═══════
  // 저장해 둔 PDF(계획안·문제 파일)를 서버가 직접 읽어 AI에 전달: 화면에서 다시 올리거나 내려받을 필요 없음
  async function storedPdfs(a, kinds) {
    const out = [];
    for (const f of kinds.flatMap(k => a[k] || [])) {
      if (out.length >= 2) break;
      try { const x = await S.getFile(f.id); if (x && x.meta.mime === 'application/pdf' && x.buf.length <= 3 * 1024 * 1024) out.push(x.buf.toString('base64')); } catch (e) { /* 못 읽는 파일은 건너뜀 */ }
    }
    return out;
  }
  module.exports.helpers.storedPdfs = storedPdfs;
  module.exports.helpers.syncQuizAssess = syncQuizAssess;
  A.aiSuggestDeduct = { auth: 't', fn: async (p) => {
    await U.limit('ai:deduct', 60, 3600);
    let pdf = p.pdfB64 ? String(p.pdfB64).slice(0, 4.5e6) : undefined;
    if (!pdf && p.aid) { const a = await U.getAssess(p.aid); pdf = (await storedPdfs(a, ['planFiles']))[0]; }
    return AI.suggestDeduct({ text: U.str(p.text, 30000), pdfB64: pdf });
  } };
  A.aiGenerateSheet = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const a = await U.getAssess(p.aid);
    const pdfs = [...pdfList(p), ...(await storedPdfs(a, ['problemFiles', 'planFiles']))].slice(0, 2);
    // 화면에서 보낸 글이 없으면 저장된 계획안·문제 파일의 글을 서버가 모은다
    let text = String(p.text || '');
    if (!text.trim()) text = [a.plan ? '[평가 계획안]\n' + a.plan : '', ...(a.planFiles || []).concat(a.problemFiles || []).filter(f => f.text).map(f => '[' + f.name + ']\n' + f.text)].filter(Boolean).join('\n\n');
    p = Object.assign({}, p, { text });
    if (!text.trim() && !pdfs.length) throw U.err('EMPTY', '저장된 계획안·문제 파일에서 읽을 수 있는 내용이 없어요. 한글(hwp) 파일은 읽을 수 없으니 PDF로 저장해 올려 주시거나, 계획 내용 칸에 글을 넣어 주세요.');
    const r = await AI.genSheet({ text: p.text, pdfB64: pdfs, type: a.type, hint: p.hint });
    await U.audit(u, 'aiGenerateSheet', a.title);
    return { sheet: r, mock: !AI.hasKey() };
  } };
  A.aiRegenQuestion = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 120, 3600);
    const a = await U.getAssess(p.aid);
    const q = cleanQuestion(p.question || {}, 0, 0);
    const r = await AI.regenQuestion({ text: p.text, pdfB64: [...pdfList(p), ...(await storedPdfs(a, ['problemFiles', 'planFiles']))].slice(0, 2), question: q, instruction: U.text(p.instruction, 400), type: a.type });
    await U.audit(u, 'aiRegenQuestion', a.title);
    return { question: r, mock: !AI.hasKey() };
  } };

  // ═══════ 학생: 대시보드·응시 ═══════
  A.myDashboard = { auth: 's', fn: async (p, u) => {
    const list = (await S.listDocs('assess')).filter(a => !a.archived && a.status !== 'draft');
    list.sort((a, b) => a.order - b.order);
    const out = [];
    for (const a of list) {
      const att = await S.getDoc('attempt', attId(a.id, u.bi));
      let score = null;
      if (a.released && att && att.status === 'submitted' && a.type !== 'team') {
        const g = await S.getDoc('grade', attId(a.id, u.bi));
        if (g) score = scoreOf(a, att, g).final;
      }
      out.push({ id: a.id, parent: a.parent || null, type: a.type, title: a.title, status: a.status, due: a.settings.due, points: a.settings.points, mine: att ? att.status : 'none', released: !!a.released, score });
    }
    return { items: out };
  } };

  async function loadAttempt(aid, u) {
    const a = await U.getAssess(aid);
    const att = await S.getDoc('attempt', attId(a.id, u.bi));
    return { a, att };
  }

  A.attemptStart = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    if (a.archived || a.status !== 'open') throw U.err('CLOSED', a.status === 'draft' ? '아직 열리지 않은 수행평가예요.' : '마감된 수행평가예요.');
    if (!a.stages.length) throw U.err('EMPTY', '활동지가 아직 준비되지 않았어요.');
    let att = await S.getDoc('attempt', attId(a.id, u.bi));
    if (!att) {
      await U.limit('start:' + u.bi + ':' + a.id, 8, 600, '시작 비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.');
      if (a.settings.startPw && !C.safeEq(String(p.startPw || ''), a.settings.startPw)) throw U.err('PW', '시작 비밀번호가 올바르지 않아요.');
      let stageIds;
      if (a.roleScoped) {
        const t = await U.teamOf(a.parent, u.sid);
        const roles = (t && t.roles[u.sid]) || [];
        stageIds = a.stages.filter(s => roles.includes(s.role)).map(s => s.id);
        if (!stageIds.length) throw U.err('NO_ROLE', '내 역할의 이해도 평가 문항이 아직 없어요.');
      }
      const t0 = U.now();
      const baseMin = limitMinFor(a, stageIds ? stageIds.length : 0);
      const adj = await S.getDoc('tadj', attId(a.id, u.bi));
      const limitMin = effLimit(baseMin, adj);
      att = {
        sid: u.sid, aid: a.id, status: 'working', startedAt: t0, nav: D.newNav(), answers: {}, evidence: {}, events: [], manualDeduct: 0,
        limitMin, baseLimitMin: baseMin, deadline: limitMin ? t0 + limitMin * 60000 : null, stageIds
      };
      await S.putDoc('attempt', attId(a.id, u.bi), att);
    }
    return { view: studentView(a, att) };
  } };

  // 학생 화면이 마감 시각을 다시 확인할 때 쓴다(교사가 시간을 조정했을 수 있음)
  A.attemptTime = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const att = await S.getDoc('attempt', attId(a.id, u.bi));
    if (!att) throw U.err('NONE', '시작하지 않은 평가예요.');
    return { deadline: att.deadline || null, limitMin: att.limitMin != null ? att.limitMin : null, status: att.status, paused: !!att.pausedAt, serverNow: U.now() };
  } };
  // 시작 전 안내에 필요한 정보(정답·비밀번호는 없음)
  A.attemptInfo = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    if (a.archived || a.status === 'draft') throw U.err('CLOSED', '아직 열리지 않은 수행평가예요.');
    const att = await S.getDoc('attempt', attId(a.id, u.bi));
    let nRoles = 0;
    if (a.roleScoped) { const t = await U.teamOf(a.parent, u.sid); const roles = (t && t.roles[u.sid]) || []; nRoles = a.stages.filter(s => roles.includes(s.role)).length; }
    const adjDoc = att ? null : await S.getDoc('tadj', attId(a.id, u.bi));
    const myMin = att && att.limitMin != null ? att.limitMin : effLimit(limitMinFor(a, nRoles), adjDoc);
    return { title: a.title, intro: a.intro, status: a.status, leaveDetect: a.settings.leaveDetect !== false, durationMin: myMin, roleCount: a.roleScoped ? nRoles : null, perRoleMin: a.roleScoped ? (a.settings.perRoleMin != null ? a.settings.perRoleMin : 20) : null, hasAI: a.stages.some(s => s.mode === 'ai'), needsPw: !!a.settings.startPw && !att, started: !!att, mine: att ? att.status : 'none', points: a.settings.points, qCount: a.stages.reduce((n, s) => n + s.questions.length, 0), stageCount: a.stages.length };
  } };
  // 제출용 PDF를 만들기 위한 전체 내용 (마지막 단계에 도달했거나 제출한 뒤에만)
  A.attemptPdfData = { auth: 's', fn: async (p, u) => {
    const { a, att } = await (async () => { const a = await U.getAssess(p.aid); return { a, att: await S.getDoc('attempt', attId(a.id, u.bi)) }; })();
    if (!att) throw U.err('NONE', '시작하지 않았어요.');
    const stages = U.effStages(a, att);
    if (att.status !== 'submitted' && att.nav.cur !== stages.length - 1) throw U.err('EARLY', '마지막 단계에서만 PDF를 만들 수 있어요.');
    return { title: a.title, sid: u.sid, startedAt: att.startedAt, stages: stages.map(s => ({ id: s.id, title: s.title, mode: s.mode, questions: s.questions.map(q => ({ id: q.id, type: q.type, prompt: q.prompt, choices: q.choices, points: q.points, photo: q.photo ? true : undefined })) })), answers: att.answers, files: att.files || {}, photos: att.photos || {}, evidence: att.evidence };
  } };
  A.attemptGet = { auth: 's', fn: async (p, u) => {
    const { a, att } = await loadAttempt(p.aid, u);
    if (!att) throw U.err('NONE', '아직 시작하지 않았어요.');
    return { view: studentView(a, att) };
  } };

  // 테스트 모드에서만: 전체화면 경고창이 떠 있는 동안 시간을 멈추고, 닫으면 멈춘 만큼 마감을 뒤로 민다.
  A.attemptPause = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    if (!a.settings.testMode) throw U.err('NOTEST', '테스트 모드가 아니에요. 선생님이 설정에서 켜야 해요.');
    const upd = await S.updateDoc('attempt', attId(a.id, u.bi), att => {
      if (att.status !== 'working') return;
      const now = U.now();
      if (p.on) { if (!att.pausedAt) att.pausedAt = now; }
      else if (att.pausedAt) { if (att.deadline) att.deadline += Math.max(0, now - att.pausedAt); att.pausedAt = 0; }
    });
    if (!upd) throw U.err('NONE', '아직 시작하지 않았어요.');
    return { deadline: upd.deadline || null, paused: !!upd.pausedAt, serverNow: U.now() };
  } };
  A.attemptSave = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const photoMeta = {};   // 올린 사진 파일 정보(소유자·형식)를 미리 읽어 둠
    for (const ids of Object.values(p.photos || {})) for (const id of (Array.isArray(ids) ? ids : []).slice(0, 3)) { const k = U.str(id, 30); if (k && !photoMeta[k]) photoMeta[k] = await S.getDoc('file', k); }
    for (const ids of Object.values(p.files || {})) for (const id of (Array.isArray(ids) ? ids : []).slice(0, 2)) { const k = U.str(id, 30); if (k && !photoMeta[k]) photoMeta[k] = await S.getDoc('file', k); }
    const upd = await S.updateDoc('attempt', attId(a.id, u.bi), att => {
      if (att.status !== 'working') throw U.err('LOCKED', '이미 제출했어요.');
      if (att.deadline && U.now() > att.deadline + 60000) throw U.err('TIME', '시간이 끝났어요. 제출해 주세요.');
      const stages = U.effStages(a, att);
      const cur = stages[att.nav.cur];
      const editable = new Set();
      stages.forEach((s, i) => {
        if (i < att.nav.floor || i > att.nav.max) return;
        if (cur.mode === 'ai' && i !== att.nav.cur) return;   // AI 구간에서는 이전 문제 수정 불가
        s.questions.forEach(q => editable.add(q.id));
      });
      const qmap = {}; stages.forEach(s => s.questions.forEach(q => qmap[q.id] = q));
      for (const [qid, val] of Object.entries(p.answers || {})) {
        if (!editable.has(qid)) continue;
        const q = qmap[qid];
        att.answers[qid] = q.type === 'mcq' ? U.str(val, 4) : U.text(val, 8000);
      }
      // 📷 문항별 사진: 사진 칸이 켜진 문항에만, 내가 올린 이미지 파일만, 문항당 3장까지
      const pend = [];
      for (const [qid, ids] of Object.entries(p.photos || {})) {
        if (!editable.has(qid) || !qmap[qid] || !qmap[qid].photo || !Array.isArray(ids)) continue;
        pend.push([qid, ids.slice(0, 3).map(x => U.str(x, 30))]);
      }
      for (const [qid, ids] of pend) {
        const ok = [];
        for (const id of ids) { const m = photoMeta[id]; if (m && m.owner === u.bi && /^image\//.test(m.mime || '')) ok.push(id); }
        (att.photos = att.photos || {})[qid] = ok;
      }
      // 📎 문항별 데이터 파일: 파일 칸이 켜진 문항에만, 내가 올린 CSV·엑셀만, 문항당 2개까지
      for (const [qid, ids] of Object.entries(p.files || {})) {
        if (!editable.has(qid) || !qmap[qid] || !qmap[qid].dataFile || !Array.isArray(ids)) continue;
        const ok = [];
        for (const x of ids.slice(0, 2)) { const id = U.str(x, 30), m = photoMeta[id]; if (m && m.owner === u.bi && m.kind === 'qdata') ok.push({ id, name: m.name }); }
        (att.files = att.files || {})[qid] = ok;
      }
      const ev = p.evidence || {};
      for (const [sid, e] of Object.entries(ev)) {
        const st = stages.find(s => s.id === sid);
        if (!st || st.mode !== 'ai' || stages[att.nav.cur].id !== sid) continue;
        att.evidence[sid] = {
          links: (e.links || []).slice(0, 5).map(l => U.str(l, 400)).filter(U.isHttpUrl),
          prompt: U.text(e.prompt, 4000), note: U.text(e.note, 2000),
          images: (e.images || []).slice(0, 6).map(x => U.str(x, 30))
        };
      }
      att.savedAt = U.now();
    });
    if (!upd) throw U.err('NONE', '시작하지 않은 평가예요.');
    // 증거 이미지는 본인 소유 파일만 인정
    return { ok: true, savedAt: upd.savedAt, deadline: upd.deadline || null, limitMin: upd.limitMin != null ? upd.limitMin : null };
  } };

  A.attemptNav = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const sec = (await S.getDoc('assessSecret', a.id)) || { pw: {} };
    let res;
    const att = await S.updateDoc('attempt', attId(a.id, u.bi), att => {
      if (att.status !== 'working') throw U.err('LOCKED', '이미 제출했어요.');
      const stages = U.effStages(a, att);
      const to = Number(p.to);
      const from = stages[att.nav.cur], dest = stages[to];
      const pws = {
        start: p.pwStart, end: p.pwEnd,
        expectStart: dest && sec.pw[dest.id] ? sec.pw[dest.id].start || '' : '',
        expectEnd: from && sec.pw[from.id] ? sec.pw[from.id].end || '' : ''
      };
      const needPw = (to === att.nav.cur + 1) && ((from.mode === 'ai') || (dest && dest.mode === 'ai'));
      res = D.checkNav(stages, att.nav, to, pws, (given, expected) => !!expected && C.safeEq(given, expected));
      if (!res.ok) { res.needPw = needPw; if (res.need) res.noPw = res.need === 'start' ? !pws.expectStart : !pws.expectEnd; return false; }
      att.nav = res.nav;
      att.navLog = (att.navLog || []).concat([{ t: U.now(), to }]).slice(-60);
    });
    if (!res.ok) {
      if (res.need && (res.need === 'start' ? p.pwStart : p.pwEnd)) await U.limit('nav:' + u.bi + ':' + a.id, 10, 600, '비밀번호를 여러 번 틀렸어요. 선생님께 문의하세요.');   // 비밀번호를 아직 안 넣은 첫 시도는 횟수에 세지 않음
      const e = U.err('NAV', res.error + (res.noPw ? ' (교사가 비밀번호를 아직 정하지 않았어요)' : ''));
      e.need = res.need; throw e;
    }
    return { view: studentView(a, att) };
  } };

  // 이탈 감지 기록 (서버가 현재 단계를 직접 확인 — AI 허용 구간에서 온 신호는 버림)
  A.eventLog = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const type = U.str(p.type, 20);
    if (!EVENT_TYPES.includes(type)) throw U.err('TYPE', '알 수 없는 이벤트');
    await U.limit('ev:' + u.bi + ':' + a.id, 120, 600, '이벤트가 너무 많아요.');
    let ignored = false;
    await S.updateDoc('attempt', attId(a.id, u.bi), att => {
      if (att.status !== 'working') { ignored = true; return false; }
      const stages = U.effStages(a, att);
      if (!a.settings.leaveDetect || stages[att.nav.cur].mode === 'ai') { ignored = true; return false; }
      const last = (att.events || [])[att.events.length - 1];
      if (last && last.type === type && U.now() - last.t < 1500) { ignored = true; return false; }
      const severe = p.severity === 'violation';
      att.events.push({
        id: 'e' + C.rand(5), t: U.now(), type, detail: U.str(p.detail, 120), stage: att.nav.cur, ms: Math.max(0, Math.min(36e5, Number(p.ms) || 0)),
        status: severe ? (a.settings.autoDeduct ? 'counted' : 'pending') : 'info'
      });
      att.events = att.events.slice(-300);
    });
    return { ok: true, ignored };
  } };
  A.beat = { auth: 's', fn: async (p, u) => {
    await S.emerge('beats:' + U.str(p.aid, 20), u.bi, { t: U.now(), away: !!p.away, stage: Number(p.stage) || 0, sid: u.sid }, 180);
    return { ok: true, now: U.now() };
  } };

  A.attemptSubmit = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    let pdfId = null;
    if (p.pdfB64) {
      const buf = Buffer.from(String(p.pdfB64), 'base64');
      if (buf.length > 3 * 1024 * 1024 || !(buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46)) throw U.err('PDF', 'PDF 파일 형식이 올바르지 않거나 너무 커요.');
      pdfId = 'f' + C.rand(14);
      await S.putFile(pdfId, buf, { name: 'answer.pdf', mime: 'application/pdf', kind: 'answer-pdf', owner: u.bi, aid: a.id });
    }
    const sec = (await S.getDoc('assessSecret', a.id)) || { pw: {} };
    const upd = await S.updateDoc('attempt', attId(a.id, u.bi), att => {
      if (att.status !== 'working') throw U.err('LOCKED', '이미 제출했어요.');
      const st = U.effStages(a, att), curS = st[att.nav.cur];
      if (curS && curS.mode === 'ai') {   // 마지막 단계가 AI 구간이면 끝 비밀번호가 있어야 제출 가능
        const exp = (sec.pw[curS.id] || {}).end || '';
        if (!exp || !C.safeEq(String(p.pwEnd || ''), exp)) throw U.err('NAV', '생성형 AI 구간 종료 비밀번호가 필요합니다.');
      }
      att.status = 'submitted'; att.submittedAt = U.now(); att.pdfId = pdfId;
      att.late = !!(att.deadline && att.submittedAt > att.deadline + 60000);
    });
    if (!upd) throw U.err('NONE', '시작하지 않은 평가예요.');
    await S.emerge('beats:' + a.id, u.bi, null, 180);
    await U.record(u.sid, a.id, a.title, { key: 'submit', text: '수행평가 제출 완료(소요 ' + Math.max(1, Math.round((upd.submittedAt - upd.startedAt) / 60000)) + '분).' });
    return { ok: true, submittedAt: upd.submittedAt, pdfId };
  } };

  A.myResult = { auth: 's', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const att = await S.getDoc('attempt', attId(a.id, u.bi));
    if (!att || att.status !== 'submitted') throw U.err('NONE', '제출한 기록이 없어요.');
    if (!a.released) return { released: false, submittedAt: att.submittedAt, pdfId: att.pdfId };
    const g = (await S.getDoc('grade', attId(a.id, u.bi))) || { items: {} };
    const stages = U.effStages(a, att);
    const items = stages.flatMap(s => s.questions.map(q => {
      const it = g.items[q.id] || {};
      return { id: q.id, stage: s.title, prompt: q.prompt, type: q.type, choices: q.choices, points: q.points, answer: att.answers[q.id] || '', photos: (att.photos || {})[q.id] || [], files: (att.files || {})[q.id] || [], score: it.teacher != null ? it.teacher : (it.auto || 0), why: it.why || '', changed: it.teacher != null,
        areas: q.criteria && q.criteria.length ? q.criteria.map(c => ({ name: c.name, points: c.points, score: (it.areas && it.areas.teacher && it.areas.teacher[c.name] != null) ? it.areas.teacher[c.name] : ((it.areas && it.areas.auto && it.areas.auto[c.name]) || 0) })) : undefined };
    }));
    const ev = {};
    stages.filter(s => s.mode === 'ai').forEach(s => { if (att.evidence[s.id]) ev[s.title] = att.evidence[s.id]; });
    return { released: true, title: a.title, items, score: scoreOf(a, att, g), feedback: (g.feedback && (g.feedback.teacher || g.feedback.auto)) || '', evidence: ev, pdfId: att.pdfId, deduct: deductOf(a, att), submittedAt: att.submittedAt };
  } };

  // ═══════ 교사: 모니터링 ═══════
  // ── 학생 개인별 시험 시간 조정(교사) ──
  A.timeAdjList = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const [atts, studs, adjs, teams] = await Promise.all([S.listDocs('attempt', a.id + ':'), S.listDocs('student'), S.listDocs('tadj', a.id + ':'), a.roleScoped ? S.listDocs('team', a.parent + ':') : Promise.resolve([])]);
    const by = {}; atts.forEach(t => by[t.sid] = t);
    const adjBy = {}; adjs.forEach(x => adjBy[x.sid] = x);
    const rows = studs.map(s => {
      const t = by[s.sid], adj = adjBy[s.sid] || null;
      let nRoles = 0;
      if (a.roleScoped) { const tm = teams.find(x => x.members.includes(s.sid)); const roles = (tm && tm.roles[s.sid]) || []; nRoles = a.stages.filter(st => roles.includes(st.role)).length; if (!t && !nRoles) return null; }
      const base = t ? (t.baseLimitMin != null ? t.baseLimitMin : (t.limitMin || 0)) : limitMinFor(a, nRoles);
      const eff = t ? (t.limitMin != null ? t.limitMin : base) : effLimit(base, adj);
      return { sid: s.sid, cls: s.cls, status: t ? t.status : 'none', baseMin: base, limitMin: eff, adj: adj ? { mode: adj.mode, min: adj.min, reason: adj.reason, at: adj.at } : null,
        remainSec: t && t.status === 'working' && t.deadline ? Math.max(0, Math.round((t.deadline - (t.pausedAt || U.now())) / 1000)) : null };
    }).filter(Boolean).sort((x, y) => x.sid.localeCompare(y.sid));
    return { rows, title: a.title, baseMin: a.roleScoped ? null : limitMinFor(a, 0), now: U.now() };
  } };
  A.timeAdjust = { auth: 't', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const mode = p.mode;
    if (!['add', 'set', 'clear'].includes(mode)) throw U.err('MODE', '조정 방식을 골라 주세요.');
    const sids = [...new Set((Array.isArray(p.sids) ? p.sids : []).map(x => U.normSid(x)).filter(Boolean))].slice(0, 60);
    if (!sids.length) throw U.err('NONE', '시간을 조정할 학생을 골라 주세요.');
    let min = Number(p.min);
    if (mode !== 'clear') {
      if (!isFinite(min)) throw U.err('MIN', '분 단위 숫자를 입력해 주세요.');
      min = Math.round(min);
      if (mode === 'add' && (min < -240 || min > 240 || min === 0)) throw U.err('MIN', '추가 시간은 −240분에서 +240분 사이(0 제외)로 입력해 주세요.');
      if (mode === 'set' && (min < 1 || min > 600)) throw U.err('MIN', '총 시간은 1분에서 600분 사이로 입력해 주세요.');
    }
    const reason = U.text(p.reason, 200);
    const results = [];
    for (const sid of sids) {
      const bi = U.bi(sid);
      if (!(await S.getDoc('student', bi))) { results.push({ sid, ok: false, why: '명단에 없어요' }); continue; }
      const key = attId(a.id, bi);
      const prev = await S.getDoc('tadj', key);
      const hist = ((prev && prev.hist) || []).slice(-19);
      hist.push({ t: U.now(), mode, min: mode === 'clear' ? 0 : min, reason });
      await S.putDoc('tadj', key, { sid, aid: a.id, mode: mode === 'clear' ? null : mode, min: mode === 'clear' ? 0 : min, reason, at: U.now(), hist });
      // 이미 시작한 학생이면 마감 시각에 바로 반영(제출한 학생은 바꾸지 않는다)
      let limit = null, applied = false, why = '';
      const upd = await S.updateDoc('attempt', key, att => {
        if (att.status !== 'working') { why = '이미 제출했어요'; return; }
        if (att.baseLimitMin == null) att.baseLimitMin = att.limitMin || 0;
        const nl = effLimit(att.baseLimitMin, mode === 'clear' ? null : { mode, min });
        if (mode === 'add' && !att.baseLimitMin) { why = '시간 제한이 없는 평가는 "총 시간"으로 정해 주세요'; return; }
        const old = att.limitMin || 0;
        att.limitMin = nl;
        if (!nl) att.deadline = null;
        else if (att.deadline) att.deadline += (nl - old) * 60000;
        else att.deadline = att.startedAt + nl * 60000;
        att.timeAdj = { by: 'T', at: U.now(), mode, min: mode === 'clear' ? 0 : min, from: old, to: nl, reason };
        limit = nl; applied = true;
      });
      results.push({ sid, ok: !why || applied, applied, limitMin: limit, why: upd ? why : '', saved: true });
    }
    await U.audit(u, 'timeAdjust', a.title + ' ' + sids.length + '명 ' + mode + ' ' + (mode === 'clear' ? '' : min + '분') + (reason ? ' / ' + reason : ''));
    return { results };
  } };

  A.monitorGet = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const [atts, studs, beats] = await Promise.all([S.listDocs('attempt', a.id + ':'), S.listDocs('student'), S.eget('beats:' + a.id)]);
    const by = {}; atts.forEach(t => by[t.sid] = t);
    const now = U.now();
    const rows = studs.map(s => {
      const t = by[s.sid];
      if (a.roleScoped) { /* 이해도 평가: 해당 역할이 있는 학생만 표시 */ }
      const b = beats && beats[U.bi(s.sid)];
      if (!t) return { sid: s.sid, cls: s.cls, status: 'none' };
      const stages = U.effStages(a, t);
      const ev = t.events || [];
      const qs = stages.flatMap(x => x.questions || []);
      const answered = qs.filter(q => (t.answers[q.id] || '').toString().trim()).length;
      return {
        sid: s.sid, cls: s.cls, status: t.status, startedAt: t.startedAt, submittedAt: t.submittedAt || null,
        elapsedSec: Math.round(((t.submittedAt || now) - t.startedAt) / 1000), stageIdx: t.nav.cur, stageTitle: (stages[t.nav.cur] || {}).title, mode: (stages[t.nav.cur] || {}).mode,
        away: !!(b && b.away && now - b.t < 30000), lastBeatSec: b ? Math.round((now - b.t) / 1000) : null,
        ev: { pending: ev.filter(e => e.status === 'pending').length, counted: ev.filter(e => e.status === 'counted').length, waived: ev.filter(e => e.status === 'waived').length, info: ev.filter(e => e.status === 'info').length },
        deduct: deductOf(a, t).total, progress: qs.length ? answered / qs.length : 0, late: !!t.late,
        // 실시간 감시판용: 이탈/복붙 건수(차감 대상 사건만), 누적 이탈 시간, 남은 시간
        leaveN: ev.filter(e => e.status !== 'info' && ['hidden', 'blur', 'fullscreen_exit', 'offline'].includes(e.type)).length,
        pasteN: ev.filter(e => e.status !== 'info' && ['paste', 'copy', 'cut', 'drop'].includes(e.type)).length,
        otherN: ev.filter(e => e.status !== 'info' && !['hidden', 'blur', 'fullscreen_exit', 'offline', 'paste', 'copy', 'cut', 'drop'].includes(e.type)).length,
        awaySec: Math.round(ev.reduce((n, e) => n + (e.ms || 0), 0) / 1000) + ((b && b.away && now - b.t < 30000) ? Math.round((now - ((ev.filter(e => e.status !== 'info').slice(-1)[0] || {}).t || b.t)) / 1000) : 0),
        remainSec: t.status === 'working' && (t.deadline || a.settings.durationMin) ? Math.max(0, t.deadline ? Math.round((t.deadline - (t.pausedAt || now)) / 1000) : a.settings.durationMin * 60 - Math.round((now - t.startedAt) / 1000)) : null, limitMin: t.limitMin != null ? t.limitMin : (a.settings.durationMin || null), lastEventAt: ev.length ? ev[ev.length - 1].t : null
      };
    }).sort((x, y) => x.sid.localeCompare(y.sid));
    return { rows, now, title: a.title, unit: a.settings.deductUnit, deductReason: a.settings.deductReason || '', leaveDetect: a.settings.leaveDetect, durationMin: a.settings.durationMin };
  } };

  A.attemptView = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const sid = U.normSid(p.sid);
    const att = await S.getDoc('attempt', attId(a.id, U.bi(sid)));
    if (!att) throw U.err('NONE', '아직 시작하지 않은 학생입니다.');
    const stages = U.effStages(a, att);
    const beats = await S.eget('beats:' + a.id);
    const b = beats && beats[U.bi(sid)];
    return {
      sid, status: att.status, nav: att.nav, stages: stages.map(s => ({ id: s.id, title: s.title, mode: s.mode, questions: s.questions.map(q => ({ id: q.id, type: q.type, prompt: q.prompt, points: q.points, choices: q.choices })) })),
      answers: att.answers, photos: att.photos || {}, files: att.files || {}, evidence: att.evidence, events: att.events, startedAt: att.startedAt, submittedAt: att.submittedAt || null, savedAt: att.savedAt || null,
      beat: b || null, deduct: deductOf(a, att), pdfId: att.pdfId || null, serverNow: U.now(), navLog: att.navLog || []
    };
  } };
  A.eventAct = { auth: 't', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    if (!['counted', 'waived', 'pending'].includes(p.act)) throw U.err('ACT', '동작 오류');
    const sid = U.normSid(p.sid);
    const att = await S.updateDoc('attempt', attId(a.id, U.bi(sid)), t => {
      const e = (t.events || []).find(x => x.id === p.eventId);
      if (!e) throw U.err('NOT_FOUND', '이벤트가 없습니다.');
      e.status = p.act; e.by = 't'; e.byAt = U.now();
    });
    await U.audit(u, 'eventAct', sid + ' ' + p.act);
    return { deduct: deductOf(a, att), events: att.events };
  } };
  A.deductManual = { auth: 't', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const sid = U.normSid(p.sid);
    const step = Number(p.delta);
    if (!isFinite(step) || Math.abs(step) > 50) throw U.err('NUM', '숫자를 확인해 주세요.');
    const att = await S.updateDoc('attempt', attId(a.id, U.bi(sid)), t => {
      t.manualDeduct = Math.max(0, Math.round(((t.manualDeduct || 0) + step) * 10) / 10);
      (t.deductLog = t.deductLog || []).push({ t: U.now(), delta: step, reason: U.text(p.reason, 120) });
    });
    await U.audit(u, 'deductManual', sid + ' ' + step);
    return { deduct: deductOf(a, att) };
  } };

  // ═══════ 교사: 채점 ═══════
  A.gradeRun = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:grade', 400, 3600);
    const a = await U.getAssess(p.aid);
    const sid = U.normSid(p.sid), b = U.bi(sid);
    const att = await S.getDoc('attempt', attId(a.id, b));
    if (!att) throw U.err('NONE', '응시 기록이 없습니다.');
    if (att.status !== 'submitted' && !p.force) throw U.err('NOTSUB', '제출 전입니다.');
    const stages = U.effStages(a, att);
    const qs = stages.flatMap(s => s.questions);
    const results = {};
    const queue = qs.slice();
    async function worker() {
      while (queue.length) {
        const q = queue.shift();
        try {
          if (q.photo && !String(att.answers[q.id] || '').trim() && ((att.photos || {})[q.id] || []).length) { results[q.id] = { auto: null, why: '사진으로 답한 문항이라 자동 채점을 하지 않았어요. 사진을 보고 점수를 입력해 주세요.' }; continue; }
          if (q.dataFile && !String(att.answers[q.id] || '').trim() && ((att.files || {})[q.id] || []).length) { results[q.id] = { auto: null, why: '파일로 답한 문항이라 자동 채점을 하지 않았어요. 파일을 보고 점수를 입력해 주세요.' }; continue; }
          const r = await AI.gradeQuestion({ q, answer: att.answers[q.id] });
          if (q.criteria && q.criteria.length) {
            const areas = {}; let sum = 0;
            for (const c of q.criteria) { areas[c.name] = D.snapScore(c, (r.areas || {})[c.name]); sum += areas[c.name]; }
            results[q.id] = { auto: Math.round(sum * 10) / 10, areas, why: U.text(r.why, 400) };
          } else results[q.id] = { auto: D.snapScore(q, r.score), why: U.text(r.why, 400) };
        }
        catch (e) { results[q.id] = { auto: null, why: '자동 채점 실패: ' + U.str(e.message, 80) }; }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    const g = await S.updateDoc('grade', attId(a.id, b), g => {
      for (const q of qs) {
        const it = g.items[q.id] || (g.items[q.id] = { auto: null, teacher: null, why: '', reason: '' });
        const r = results[q.id];
        if (it.auto !== r.auto) g.history.push({ t: U.now(), qid: q.id, kind: 'auto', from: it.auto, to: r.auto, by: 'AI' });
        it.auto = r.auto; it.why = r.why; if (r.areas) it.areas = Object.assign({}, it.areas, { auto: r.areas });
      }
      g.gradedAt = U.now();
    }, () => ({ sid, aid: a.id, items: {}, history: [], feedback: { auto: '', teacher: '' } }));
    if (!g.feedback.auto) {
      const items = qs.map(q => ({ prompt: q.prompt, points: q.points, score: (g.items[q.id].teacher != null ? g.items[q.id].teacher : g.items[q.id].auto) || 0, why: g.items[q.id].why }));
      try { const fb = await AI.overallFeedback({ title: a.title, items }); await S.updateDoc('grade', attId(a.id, b), x => { x.feedback.auto = fb; }); g.feedback.auto = fb; } catch (e) { /* 피드백 초안 실패는 무시 */ }
    }
    return { score: scoreOf(a, att, g) };
  } };
  A.gradeList = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const [atts, grades, studs] = await Promise.all([S.listDocs('attempt', a.id + ':'), S.listDocs('grade', a.id + ':'), S.listDocs('student')]);
    const gm = {}; grades.forEach(g => gm[g.sid] = g);
    const have = new Set(atts.map(t => t.sid));
    const rows = atts.map(t => {
      const g = gm[t.sid];
      const sc = g ? scoreOf(a, t, g) : null;
      return { sid: t.sid, cls: U.clsOfSid(t.sid), status: t.status, graded: !!g && sc.graded === sc.total && sc.total > 0, autoFinal: sc ? sc.autoFinal : null, final: sc ? sc.final : null, deduct: deductOf(a, t).total, edited: g ? Object.values(g.items).some(i => i.teacher != null) : false };
    });
    // 명단에 있지만 아직 응시하지 않은 학생도 목록에 넣는다(명단이 자동으로 채점 화면에 반영)
    studs.filter(st => !have.has(st.sid)).forEach(st => rows.push({ sid: st.sid, cls: st.cls, status: 'none', graded: false, autoFinal: null, final: null, deduct: 0, edited: false }));
    rows.sort((x, y) => x.sid.localeCompare(y.sid));
    return { rows, released: !!a.released, points: a.settings.points, title: a.title };
  } };
  A.gradeGet = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const sid = U.normSid(p.sid), b = U.bi(sid);
    const att = await S.getDoc('attempt', attId(a.id, b));
    if (!att) throw U.err('NONE', '응시 기록이 없습니다.');
    const g = (await S.getDoc('grade', attId(a.id, b))) || { items: {}, history: [], feedback: { auto: '', teacher: '' } };
    const stages = U.effStages(a, att);
    return {
      sid, status: att.status, stages: stages.map(s => ({ id: s.id, title: s.title, mode: s.mode, questions: s.questions })),
      answers: att.answers, photos: att.photos || {}, files: att.files || {}, evidence: att.evidence, grade: g, score: scoreOf(a, att, g), deduct: deductOf(a, att), pdfId: att.pdfId || null, events: att.events
    };
  } };
  A.gradeSet = { auth: 't', fn: async (p, u) => {
    const a = await U.getAssess(p.aid);
    const sid = U.normSid(p.sid), b = U.bi(sid);
    const att = await S.getDoc('attempt', attId(a.id, b));
    if (!att) throw U.err('NONE', '응시 기록이 없습니다.');
    const q = questionsOf(a, att).find(x => x.id === p.qid);
    if (!q) throw U.err('NOT_FOUND', '문항을 찾을 수 없습니다.');
    const hasAreas = !!(q.criteria && q.criteria.length);
    const revert = hasAreas ? (p.areas == null) : (p.score === null || p.score === '');
    if (hasAreas && !revert) {
      for (const c of q.criteria) {
        if (p.areas[c.name] == null || p.areas[c.name] === '') continue;
        if (!D.isAllowedScore(c, p.areas[c.name])) throw U.err('BAND', '「' + c.name + '」 영역에서 줄 수 없는 점수입니다. 허용 점수: ' + (c.levels ? c.levels.join(', ') : '0~' + c.points + ' (0.5 단위)'));
      }
    } else if (!revert && !D.isAllowedScore(q, p.score)) throw U.err('BAND', '이 문항에서 줄 수 없는 점수입니다. 허용 점수: ' + (q.levels ? q.levels.join(', ') : '0~' + q.points + ' (0.5 단위)'));
    const g = await S.updateDoc('grade', attId(a.id, b), g => {
      const it = g.items[q.id] || (g.items[q.id] = { auto: null, teacher: null, why: '', reason: '' });
      const prev = it.teacher != null ? it.teacher : it.auto;
      if (hasAreas) {
        const auto = (it.areas && it.areas.auto) || {}, teach = revert ? null : Object.assign({}, (it.areas && it.areas.teacher) || {});
        if (teach) { for (const c of q.criteria) { const v = p.areas[c.name]; if (v === '' ) delete teach[c.name]; else if (v != null) teach[c.name] = Number(v); } }
        it.areas = Object.assign({}, it.areas, { teacher: teach && Object.keys(teach).length ? teach : null });
        const tt = it.areas.teacher;
        it.teacher = tt ? Math.round(q.criteria.reduce((n, c) => n + (tt[c.name] != null ? tt[c.name] : (auto[c.name] || 0)), 0) * 10) / 10 : null;
        if (!tt) { /* 영역 수정이 모두 취소됨 */ }
      } else it.teacher = revert ? null : Number(p.score);
      it.reason = revert || it.teacher == null ? '' : U.text(p.reason, 200);
      g.history.push({ t: U.now(), qid: q.id, kind: 'teacher', from: prev, to: it.teacher != null ? it.teacher : it.auto, by: '교사', reason: it.reason, revert: revert || it.teacher == null });
    }, () => ({ sid, aid: a.id, items: {}, history: [], feedback: { auto: '', teacher: '' } }));
    await U.audit(u, 'gradeSet', sid + ' ' + q.id);
    return { score: scoreOf(a, att, g), item: g.items[q.id] };
  } };
  A.gradeFeedback = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid), sid = U.normSid(p.sid);
    await S.updateDoc('grade', attId(a.id, U.bi(sid)), g => { g.feedback.teacher = U.text(p.text, 3000); g.feedback.editedAt = U.now(); }, () => ({ sid, aid: a.id, items: {}, history: [], feedback: { auto: '', teacher: '' } }));
    return { ok: true };
  } };
  A.gradeRelease = { auth: 't', fn: async (p, u) => {
    const a = await S.updateDoc('assess', U.str(p.aid, 24), x => { x.released = !!p.release; });
    await U.audit(u, 'gradeRelease', a.title + ' ' + !!p.release);
    return { released: a.released };
  } };

  // 학생 답안 PDF(교사 다운로드용): 복호화는 fileGet이 담당
  A.pdfOf = { auth: 't', fn: async (p) => {
    const a = await U.getAssess(p.aid);
    const att = await S.getDoc('attempt', attId(a.id, U.bi(U.normSid(p.sid))));
    return { pdfId: att ? att.pdfId || null : null };
  } };
};
module.exports.helpers = { limitMinFor, defaultTeamCfg, scoreOf, deductOf, studentView, attId, questionsOf, cleanTeam, cleanStages };
