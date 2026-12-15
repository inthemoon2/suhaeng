'use strict';
// 학기 전체 성적표 + 세특 재료 자동 정리/생성
const S = require('./store');
const AI = require('./ai');
const D = require('./domain');
const U = require('./util');
const AS = require('./actions_assess');
const AT = require('./actions_team');

async function allAssess() {
  const list = (await S.listDocs('assess')).filter(a => !a.parent && !a.archived && a.status !== 'draft');
  list.sort((a, b) => a.order - b.order);
  return list;
}

async function scoreboard() {
  const [assessments, studs, atts, grades] = await Promise.all([allAssess(), S.listDocs('student'), S.listDocs('attempt'), S.listDocs('grade')]);
  const am = {}; (await S.listDocs('assess')).forEach(a => am[a.id] = a);
  const gm = {}; grades.forEach(g => gm[g.aid + ':' + g.sid] = g);
  const am2 = {}; atts.forEach(t => am2[t.aid + ':' + t.sid] = t);
  const teamRows = {};
  for (const a of assessments.filter(x => x.type === 'team')) {
    try { const r = await AT.helpers.teamScores(a); teamRows[a.id] = {}; r.rows.forEach(x => teamRows[a.id][x.sid] = x); } catch (e) { teamRows[a.id] = {}; }
  }
  const students = studs.map(s => s.sid).sort();
  const cells = {};
  for (const sid of students) {
    cells[sid] = {};
    for (const a of assessments) {
      let score = null, auto = null, status = 'none', edited = false;
      if (a.type === 'team') {
        const r = teamRows[a.id][sid];
        if (r) { score = r.total; status = r.complete ? 'done' : 'partial'; }
      } else {
        const att = am2[a.id + ':' + sid], g = gm[a.id + ':' + sid];
        if (att) status = att.status === 'submitted' ? 'submitted' : 'working';
        if (att && g) { const sc = AS.helpers.scoreOf(a, att, g); if (sc.graded) { score = sc.final; auto = sc.autoFinal; status = 'graded'; edited = Object.values(g.items).some(i => i.teacher != null); } }
      }
      cells[sid][a.id] = { score, auto, status, edited };
    }
  }
  const total = {};
  for (const sid of students) {
    let raw = 0, wt = 0, any = false;
    for (const a of assessments) {
      const c = cells[sid][a.id];
      if (c.score == null) continue; any = true;
      raw += c.score;
      if (a.settings.weight > 0) wt += c.score / a.settings.points * a.settings.weight;
    }
    total[sid] = any ? { raw: U.round1(raw), weighted: U.round1(wt) } : null;
  }
  const weightSum = U.round1(assessments.reduce((n, a) => n + (a.settings.weight || 0), 0));
  // 평가 기준(영역)별 점수표: 수행평가마다 열(기준)과 학생별 점수. 점수는 모두 그 수행평가의 100점 만점 기준으로 환산한 값
  const detail = {};
  for (const a of assessments) {
    const cols = [], rows = {};
    if (a.type === 'team') {
      const cfg = a.team, sc = cfg.scoring;
      const rubMax = cfg.reportRubric.reduce((x, r) => x + Math.max(...r.levels.map(l => l.score)), 0);
      cfg.reportRubric.forEach(r => cols.push({ key: 'r:' + r.id, label: r.name, group: '보고서', max: rubMax ? U.round1(Math.max(...r.levels.map(l => l.score)) / rubMax * sc.report) : 0 }));
      cols.push({ key: 'quiz', label: '역할 이해도 평가(별도)', group: '이해도', max: sc.quiz }, { key: 'quizCut', label: '이해도 차감(−)', group: '이해도', max: null }, { key: 'peer', label: '동료 평가', group: '동료', max: sc.peer }, { key: 'process', label: '과정 평가(별도)', group: '과정', max: sc.process }, { key: 'processCut', label: '과정 차감(−)', group: '과정', max: null }, { key: 'adj', label: '교사 보정(±)', group: '보정', max: null });
      const teams = {}; (await S.listDocs('team', a.id + ':')).forEach(t => teams[t.id] = t);
      for (const sid of students) {
        const r = teamRows[a.id][sid]; if (!r) { rows[sid] = null; continue; }
        const t = teams[r.teamId], g = t && t.grade, vals = {};
        cfg.reportRubric.forEach(x => { vals['r:' + x.id] = g && g.scores && g.scores[x.id] != null && rubMax ? U.round1(g.scores[x.id] / rubMax * sc.report) : null; });
        vals.quiz = r.parts.quiz; vals.quizCut = r.parts.quizCut ? -r.parts.quizCut : (r.parts.quiz != null ? 0 : null); vals.peer = r.parts.peer; vals.process = r.parts.process; vals.processCut = r.parts.processCut ? -r.parts.processCut : (r.parts.process != null ? 0 : null); vals.adj = r.parts.adj;
        rows[sid] = { vals, deduct: 0, final: r.total, team: r.teamId };
      }
    } else {
      const qs = (a.stages || []).flatMap(st => st.questions || []);
      const maxPts = qs.reduce((n, q) => n + (Number(q.points) || 0), 0), scale = maxPts ? a.settings.points / maxPts : 0;
      qs.forEach((q, i) => {
        if (!(Number(q.points) > 0)) return;   // 점수 없는 기록 문항은 평가 기준 표에서 제외
        const base = 'Q' + (i + 1);
        if (q.criteria && q.criteria.length) q.criteria.forEach(c => cols.push({ key: q.id + ':' + c.name, label: c.name, group: base + ' ' + String(q.prompt || '').replace(/\s+/g, ' ').slice(0, 16), max: U.round1(c.points * scale), q: q.id, area: c.name }));
        else cols.push({ key: q.id, label: base + ' ' + String(q.prompt || '').replace(/\s+/g, ' ').slice(0, 14), group: base, max: U.round1((Number(q.points) || 0) * scale), q: q.id });
      });
      for (const sid of students) {
        const att = am2[a.id + ':' + sid], g = gm[a.id + ':' + sid];
        if (!att || !g) { rows[sid] = null; continue; }
        const sc = AS.helpers.scoreOf(a, att, g), vals = {};
        for (const q of qs) {
          const it = g.items && g.items[q.id];
          const eff = it ? (it.teacher != null ? it.teacher : it.auto) : null;
          if (q.criteria && q.criteria.length) {
            const ar = it && it.areas || {}, tAr = ar.teacher || null, aAr = ar.auto || {};
            const autoSum = Object.values(aAr).reduce((x, y) => x + y, 0);
            q.criteria.forEach(c => {
              let v = null;
              if (tAr && tAr[c.name] != null) v = tAr[c.name]; else if (aAr[c.name] != null) v = (it.teacher != null && !tAr && autoSum > 0) ? aAr[c.name] * it.teacher / autoSum : aAr[c.name];
              vals[q.id + ':' + c.name] = v == null ? null : U.round1(v * scale);
            });
          } else vals[q.id] = eff == null ? null : U.round1(eff * scale);
        }
        rows[sid] = { vals, deduct: sc.deduct, final: sc.graded ? sc.final : null };
      }
    }
    detail[a.id] = { columns: cols, rows };
  }
  return { detail, students, assessments: assessments.map(a => ({ id: a.id, title: a.title, type: a.type, points: a.settings.points, weight: a.settings.weight })), cells, total, weightSum };
}

// 세특 근거 자료: 새로 지어내지 않고 실제 기록(답안·피드백·역할·차시 기록)만 모은다
async function evidenceFor(sid, a) {
  const b = U.bi(sid);
  const lines = [];
  if (a.type === 'team') {
    const t = await U.teamOf(a.id, sid);
    if (!t) return '';
    const roles = a.team.roles.filter(r => (t.roles[sid] || []).includes(r.id));
    lines.push(`[팀 프로젝트: ${a.title}] 영역 '${t.area}', 역할: ${roles.map(r => r.name).join('·') || '팀원'}${roles.some(r => r.leader) ? '(조장)' : ''}`);
    for (const pg of AT.helpers.pagesOf(a.team)) {
      if (!pg.open && !(t.roles[sid] || []).includes(pg.roleId)) continue;
      const txt = pg.fields.filter(f => f.type !== 'url').map(f => ((t.fields[pg.id + '.' + f.id] || {}).v || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ').slice(0, 260);
      if (txt) lines.push(`- ${pg.title}: ${txt}`);
    }
    const pl = await AT.helpers.processLines(a, sid);
    pl.filter(l => l.note).forEach(l => lines.push(`- 과정 관찰(${l.title}, 참여도 ${l.score}): ${l.note}`));
    Object.entries(t.review || {}).forEach(([k, r]) => { if (r.note) lines.push(`- 조장 점검 메모: ${r.note}`); });
    if (t.grade && t.grade.feedback) lines.push(`- 교사 피드백: ${t.grade.feedback}`);
    return lines.join('\n');
  }
  const att = await S.getDoc('attempt', AS.helpers.attId(a.id, b));
  if (!att) return '';
  const g = await S.getDoc('grade', AS.helpers.attId(a.id, b));
  lines.push(`[수행평가: ${a.title}] ${att.status === 'submitted' ? '제출 완료' : '작성 중'}`);
  const stages = U.effStages(a, att);
  const answered = stages.flatMap(s => s.questions.map(q => ({ q, ans: String(att.answers[q.id] || '').replace(/\s+/g, ' ').trim() }))).filter(x => x.ans);
  answered.sort((x, y) => y.ans.length - x.ans.length).slice(0, 3).forEach(x => lines.push(`- 문항 '${x.q.prompt.slice(0, 50)}'에 대한 서술: ${x.ans.slice(0, 160)}`));
  stages.filter(s => s.mode === 'ai').forEach(s => {
    const e = att.evidence[s.id];
    if (e && (e.prompt || e.links.length)) lines.push(`- 생성형 AI 활용: 핵심 질문 '${(e.prompt || '').replace(/\s+/g, ' ').slice(0, 140)}', 대화 기록 ${e.links.length}건 제출${e.note ? ', 검토 메모: ' + e.note.slice(0, 100) : ''}`);
  });
  if (g && g.feedback && (g.feedback.teacher || g.feedback.auto)) lines.push(`- 피드백: ${(g.feedback.teacher || g.feedback.auto).slice(0, 200)}`);
  return lines.join('\n');
}

// 수행평가별 미참여(결석 등) 학생: 한 반에서 아무도 참여하지 않은 평가는 제외하고, 반 일부만 빠진 경우만 학번순으로 보여 준다.
async function absentBoard() {
  const [assess, studs, atts] = await Promise.all([S.listDocs('assess'), S.listDocs('student'), S.listDocs('attempt')]);
  const list = assess.filter(a => !a.archived && a.status !== 'draft').sort((a, b) => (a.order || 0) - (b.order || 0));
  const students = studs.map(x => x.sid).sort();
  const started = {}; atts.forEach(t => { (started[t.aid] = started[t.aid] || new Set()).add(t.sid); });
  const out = [];
  for (const a of list) {
    let part;   // 참여한 학생 집합
    if (a.type === 'team' && !a.parent) { part = new Set(); for (const t of await S.listDocs('team', a.id + ':')) t.members.forEach(m => part.add(m)); }
    else part = started[a.id] || new Set();
    const groups = {};
    students.forEach(sid => { const c = U.clsOfSid(sid); const g = groups[c] = groups[c] || { cls: c, total: 0, joined: 0, absent: [] }; g.total++; if (part.has(sid)) g.joined++; else g.absent.push(sid); });
    const shown = Object.values(groups).filter(g => g.joined > 0 && g.absent.length > 0).sort((x, y) => x.cls.localeCompare(y.cls));
    if (shown.length) out.push({ aid: a.id, title: a.title, type: a.type, child: !!a.parent, what: a.type === 'team' && !a.parent ? '팀 편성 참여' : '시작함', groups: shown.map(g => ({ cls: g.cls, total: g.total, joined: g.joined, absent: g.absent })) });
  }
  return { assessments: out, students };
}

module.exports = function (A) {
  A.scoreboard = { auth: 't', fn: async () => ({ board: await scoreboard() }) };
  A.absentBoard = { auth: 't', fn: async () => absentBoard() };

  // 학생이 세특에 쓰고 싶은 평가를 직접 고른다(교사가 참고해 최종 결정)
  const mainAssess = async () => (await S.listDocs('assess')).filter(a => !a.parent && !a.archived && a.status !== 'draft').sort((x, y) => x.order - y.order);
  A.setukWishGet = { auth: 's', fn: async (p, u) => {
    const list = await mainAssess(), w = await S.getDoc('setukWish', u.bi);
    return { items: list.map(a => ({ id: a.id, title: a.title, type: a.type })), wish: w ? { aids: w.aids, note: w.note, t: w.t } : null };
  } };
  A.setukWishSet = { auth: 's', fn: async (p, u) => {
    await U.limit('wish:' + u.bi, 20, 3600);
    const ids = new Set((await mainAssess()).map(a => a.id));
    const aids = [...new Set((Array.isArray(p.aids) ? p.aids : []).map(x => U.str(x, 20)).filter(x => ids.has(x)))];
    await S.putDoc('setukWish', u.bi, { sid: u.sid, aids, note: U.text(p.note, 400), t: U.now() });
    return { ok: true, n: aids.length };
  } };

  A.finalOverview = { auth: 't', fn: async (p) => {
    const board = await scoreboard();
    const sets = await S.listDocs('setuk');
    const sm = {}; sets.forEach(s => sm[s.sid] = s);
    const logs = await S.listDocs('actlog');
    const lm = {}; logs.forEach(l => lm[l.sid] = l.entries);
    const wish = {}; (await S.listDocs('setukWish')).forEach(w => wish[w.sid] = { aids: w.aids, note: w.note, t: w.t });
    return { board, wish, setuk: Object.fromEntries(Object.entries(sm).map(([k, v]) => [k, { latest: v.versions[v.versions.length - 1], n: v.versions.length }])), actlog: lm };
  } };

  A.setukEvidence = { auth: 't', fn: async (p) => {
    const sid = U.normSid(p.sid);
    const list = await allAssess();
    const out = [];
    for (const a of list) { const t = await evidenceFor(sid, a); if (t) out.push({ aid: a.id, title: a.title, type: a.type, text: t }); }
    return { items: out };
  } };

  A.setukGenerate = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const sid = U.normSid(p.sid);
    const aids = (Array.isArray(p.aids) ? p.aids : []).map(x => U.str(x, 20));
    if (!aids.length) throw U.err('EMPTY', '세특에 쓸 수행평가를 하나 이상 선택해 주세요.');
    const maxChars = Math.max(100, Math.min(1500, Number(p.maxChars) || 500));
    let ev = '';
    for (const id of aids) { const a = await U.getAssess(id); ev += (await evidenceFor(sid, a)) + '\n\n'; }
    if (!ev.trim()) throw U.err('NODATA', '선택한 수행평가에 이 학생의 기록이 없어요.');
    const text = await AI.genSetuk({ evidence: ev, request: p.request, maxChars });
    const check = D.setukCheck(text, maxChars);
    await S.updateDoc('setuk', U.bi(sid), d => { d.versions.push({ t: U.now(), by: 'AI', aids, request: U.text(p.request, 400), text, flags: check.flags }); d.versions = d.versions.slice(-12); }, () => ({ sid, versions: [] }));
    await U.audit(u, 'setukGenerate', sid);
    return { text, check, mock: !AI.hasKey() };
  } };
  A.setukSave = { auth: 't', fn: async (p, u) => {
    const sid = U.normSid(p.sid), maxChars = Math.max(100, Math.min(1500, Number(p.maxChars) || 500));
    const text = U.text(p.text, 3000), check = D.setukCheck(text, maxChars);
    await S.updateDoc('setuk', U.bi(sid), d => { d.versions.push({ t: U.now(), by: '교사', aids: p.aids || [], request: '', text, flags: check.flags }); d.versions = d.versions.slice(-12); }, () => ({ sid, versions: [] }));
    return { check };
  } };
  A.setukGet = { auth: 't', fn: async (p) => {
    const sid = U.normSid(p.sid), d = await S.getDoc('setuk', U.bi(sid));
    return { versions: d ? d.versions : [] };
  } };
  A.setukCheck = { auth: 't', fn: async (p) => ({ check: D.setukCheck(U.str(p.text, 3000), Number(p.maxChars) || 500) }) };
};
module.exports.scoreboard = scoreboard;
