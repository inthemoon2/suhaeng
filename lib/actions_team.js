'use strict';
// 팀 프로젝트: 진로 입력 → AI 팀 편성 → 역할 선택 → 팀 작업 → 조장 점검 → 보고서 → 동료평가 → 과정평가
const S = require('./store');
const C = require('./crypto');
const AI = require('./ai');
const D = require('./domain');
const U = require('./util');
const AS = require('./actions_assess');

const PHASES = ['profile', 'forming', 'roles', 'running', 'closed'];
const tkey = (aid, tid) => aid + ':' + tid;

// 칸 종류: text(서술) · url(링크, 예: 코랩 파일) · select(선택). leaderOnly는 조장만 쓰는 점검 칸, optional은 비워도 되는 칸
const fieldOf = t => {
  const type = t.type === 'url' ? 'url' : (t.type === 'select' && (t.options || []).length >= 2 ? 'select' : 'text');
  // 캡처·그림을 문항 바로 아래에 올릴 칸: 교사가 정했으면 그대로, 아니면 문항 문구에 캡처·화면·그래프 등이 있으면 켠다
  const attach = type === 'select' ? false : (t.attach != null ? !!t.attach : /캡처|캡쳐|스크린샷|화면|그래프|그림|사진|첨부/.test(String(t.prompt || '') + String(t.hint || '')));
  const dataFile = type !== 'select' && !!t.dataFile;   // CSV·엑셀 올리기 칸
  return { id: t.id, label: t.prompt, hint: t.hint, type, options: type === 'select' ? t.options : undefined, required: !!t.required, leaderOnly: !!t.leaderOnly, attach, dataFile };
};
// 조장 점검 칸: 담당이 아닌 역할의 활동지 끝에 붙는다(교사가 직접 조장 점검 칸을 만든 역할에는 붙이지 않음)
function leaderCheckFields(tasks) {
  const f = [
    { id: '_lc1', label: '(조장 점검) 팀원이 한 내용 점검 결과', hint: '팀원의 결과를 직접 확인한 뒤 골라요.', type: 'select', options: ['오류 없이 잘 되어 있음', '오류를 찾아 고쳤음', '보완이 필요해 담당자에게 요청했음'], leaderOnly: true, optional: true },
    { id: '_lc2', label: '(조장 점검) 발견한 오류와 수정한 내용', hint: '어떤 오류가 있었고 어떻게 고쳤는지 적어요. 오류가 없었다면 "오류 없음"이라고 적어요.', type: 'text', leaderOnly: true, optional: true }
  ];
  if (tasks.some(t => t.type === 'url')) f.push({ id: '_lc3', label: '(조장 점검) 수정이 끝난 결과물 링크', hint: 'https://…', type: 'url', leaderOnly: true, optional: true });
  return f;
}
function pagesOf(cfg) {
  return [
    { id: 'plan', title: '프로젝트 기획', open: true, fields: cfg.planFields.map(f => ({ id: f.id, label: f.label, hint: f.hint, type: 'text', attach: !!f.attach, dataFile: !!f.dataFile })) },
    // 조장(프로젝트 매니저)은 별도 활동지가 없어요: 기획 페이지·팀원 활동지 점검·제출을 맡아요
    ...cfg.roles.filter(r => !r.leader).map(r => {
      const tasks = (cfg.roleTasks[r.id] || {}).tasks || [];
      const fields = tasks.map(fieldOf);
      if (cfg.leaderCheck !== false && !r.leader && tasks.length && !tasks.some(t => t.leaderOnly)) fields.push(...leaderCheckFields(tasks));
      return { id: 'role_' + r.id, title: r.name + ' 활동지', roleId: r.id, fields };
    })
  ];
}
// 팀원 모두가 역할을 1개 이상 맡으면(역할 선택 단계) 그 팀은 교사가 단계를 바꾸지 않아도 바로 프로젝트(기획 페이지)로 들어간다
const teamReady = t => t.members.length > 0 && t.members.every(m => (t.roles[m] || []).length > 0);
// 팀이 편성된 뒤(편성·역할 선택 단계)에는 팀원 모두가 역할을 고르면 그 팀은 바로 프로젝트가 열린다. 교사가 '프로젝트 시작'으로 바꾸면 모든 팀이 열린다.
const ROLE_PHASES = ['forming', 'roles'];
// 팀에 들어온 학생에게 미리 고른 희망 역할을 배정(정원·1인 최대 개수 안에서). 이미 역할이 있으면 그대로 둔다.
function applyPref(t, cfg, prof, sid) {
  if (!prof || !(prof.roles || []).length || (t.roles[sid] || []).length) return;
  const got = [];
  for (const rid of prof.roles) {
    if (got.length >= (cfg.maxRolesPerStudent || 2) || !cfg.roles.some(r => r.id === rid)) continue;
    if (t.members.filter(m => m !== sid && (t.roles[m] || []).includes(rid)).length >= (cfg.maxPerRole || 2)) continue;
    got.push(rid);
  }
  if (got.length) t.roles[sid] = got;
  if (prof.ack) (t.ack = t.ack || {})[sid] = U.now();
}
// 내 역할을 고른 학생은 팀원이 다 고르지 않아도 내 활동지를 열 수 있어요
const myOpen = (t, cfg, sid) => teamOpen(t, cfg) || (ROLE_PHASES.includes(cfg.phase) && (t.roles[sid] || []).length > 0);
const teamOpen = (t, cfg) => cfg.phase === 'running' || (ROLE_PHASES.includes(cfg.phase) && teamReady(t));
function leaderRoleId(cfg) { const r = cfg.roles.find(x => x.leader); return r ? r.id : null; }
const isLeader = (team, cfg, sid) => (team.roles[sid] || []).includes(leaderRoleId(cfg));
function canEdit(team, cfg, page, sid) {
  if (!team.members.includes(sid)) return { ok: false };
  if (team.status === 'submitted') return { ok: false, why: '제출 후에는 수정할 수 없어요.' };
  if (page.open) return { ok: true };
  if ((team.roles[sid] || []).includes(page.roleId)) return { ok: true };
  if (isLeader(team, cfg, sid)) return { ok: true, byLeader: true };    // 조장 점검·수정
  return { ok: false, why: '이 페이지는 담당 역할만 작성할 수 있어요.' };
}
const progressOf = (team, cfg) => {
  const pages = pagesOf(cfg);
  let total = 0, done = 0;
  for (const pg of pages) for (const f of pg.fields) { if (f.optional) continue; total++; if (((team.fields[pg.id + '.' + f.id] || {}).v || '').trim()) done++; }
  return total ? done / total : 0;
};

async function getTeam(aid, tid) {
  const t = await S.getDoc('team', tkey(aid, U.str(tid, 30)));
  if (!t) throw U.err('NOT_FOUND', '팀을 찾을 수 없습니다.');
  return t;
}
async function teamAssess(aid) {
  const a = await U.getAssess(aid);
  if (a.type !== 'team') throw U.err('TYPE', '팀 프로젝트가 아닙니다.');
  return a;
}
const publicTeam = (t, cfg, forSid) => ({
  id: t.id, cls: t.cls, area: t.area, name: t.name || '', members: t.members, roles: t.roles, status: t.status,
  leader: t.members.find(s => isLeader(t, cfg, s)) || null
});

async function processLines(a, sid) {
  const log = (await S.getDoc('plog', tkey(a.id, U.bi(sid)))) || { sessions: {} };
  return a.team.sessions.map(s => {
    const r = log.sessions[s.n] || {};
    return { n: s.n, kind: s.kind, title: s.title, score: r.score != null ? r.score : D.PARTICIPATION.base, note: r.note || '', recorded: r.score != null || !!r.note };
  });
}
const avgPart = lines => lines.length ? lines.reduce((x, l) => x + l.score, 0) / lines.length : D.PARTICIPATION.base;

const helpers = { pagesOf, processLines, avgPart, tkey };
module.exports = function (A) {
  // ═══════ 학생 ═══════
  A.tmProfileSave = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    if (!['profile', 'forming', 'roles'].includes(a.team.phase)) throw U.err('PHASE', '진로 입력 기간이 끝났어요.');
    const field = U.text(p.field, 60), major = U.text(p.major, 60);
    if (!field.trim() || !major.trim()) throw U.err('EMPTY', '진로 분야와 희망 학과를 모두 입력해 주세요.');
    const prev = (await S.getDoc('tprofile', tkey(a.id, u.bi))) || {};
    let roles = prev.roles || [], ack = !!prev.ack;
    if (Array.isArray(p.roleIds)) {   // 희망 역할: 팀이 편성되면 그대로 배정돼요
      const valid = a.team.roles.map(r => r.id);
      roles = [...new Set(p.roleIds.map(x => U.str(x, 20)))];
      if (roles.some(x => !valid.includes(x))) throw U.err('ROLE', '없는 역할입니다.');
      if (roles.length > (a.team.maxRolesPerStudent || 2)) throw U.err('MAXROLES', '한 사람이 맡을 수 있는 역할은 최대 ' + (a.team.maxRolesPerStudent || 2) + '개예요.');
      ack = !!p.ack;
    }
    await S.putDoc('tprofile', tkey(a.id, u.bi), { sid: u.sid, field, major, roles, ack, t: U.now() });
    return { ok: true };
  } };

  // 학생이 우리 팀 이름을 직접 정한다(팀원 누구나, 프로젝트가 끝나기 전까지). 학교명 등은 가려서 저장한다.
  A.tmRename = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    if (a.team.phase === 'closed') throw U.err('PHASE', '프로젝트가 끝난 뒤에는 팀 이름을 바꿀 수 없어요.');
    await U.limit('rn:' + u.bi, 20, 600, '팀 이름을 너무 자주 바꿨어요. 잠시 뒤에 다시 해 주세요.');
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '아직 팀이 없어요. 팀이 편성된 뒤에 정할 수 있어요.');
    const name = AI.redact(U.text(p.name, 20)).trim();
    if (!name) throw U.err('EMPTY', '팀 이름을 입력해 주세요.');
    await S.updateDoc('team', tkey(a.id, mine.id), t => { t.name = name; t.nameBy = u.sid; });
    return { name };
  } };
  // 교사: 현재 팀 프로젝트의 설정(역할·프로젝트 과제·이해도 문항·점수·평가 기준·차시)만 복사해 학생·팀·진로 기록이 없는 새 팀 프로젝트를 만든다(진로 입력부터 시작, 비공개 초안).
  A.teamCloneBlank = { auth: 't', fn: async (p, u) => {
    const src = await teamAssess(p.aid);
    const id = 'a' + C.rand(7).toLowerCase();
    const team = JSON.parse(JSON.stringify(src.team));
    Object.assign(team, { phase: 'profile', presReleased: false });
    const a = {
      id, type: 'team', title: U.text(String(p.title || ''), 80) || (src.title.replace(/\s*\(실사용\)$/, '') + ' (실사용)'), intro: src.intro || '', status: 'draft', released: false,
      plan: src.plan || '', planFiles: JSON.parse(JSON.stringify(src.planFiles || [])), settings: JSON.parse(JSON.stringify(src.settings)), stages: [], created: U.now(), order: U.now(), team
    };
    await S.putDoc('assess', id, a);
    await S.putDoc('assessSecret', id, { pw: {} });
    await AS.helpers.syncQuizAssess(a);
    await U.audit(u, 'teamCloneBlank', a.title);
    return { assess: { id: a.id, title: a.title } };
  } };
  A.tmPoll = { auth: 's', fn: async (p, u) => {
    // 서로 기다릴 필요 없는 읽기는 한꺼번에(저장소 왕복 횟수를 줄여 화면 전환을 빠르게)
    const [a, st, teams, prof] = await Promise.all([teamAssess(p.aid), S.getDoc('student', u.bi), S.listDocs('team', U.str(p.aid, 24) + ':'), S.getDoc('tprofile', tkey(U.str(p.aid, 24), u.bi))]);
    const cfg = a.team;
    const mine = teams.find(t => t.members.includes(u.sid)) || null;
    const out = {
      aid: a.id, title: a.title, intro: a.intro, status: a.status, phase: cfg.phase, serverNow: U.now(), me: u.sid,
      cfg: { maxSize: cfg.maxSize, maxRolesPerStudent: cfg.maxRolesPerStudent || 2, maxPerRole: cfg.maxPerRole || 2, allowShareRole: (cfg.maxPerRole || 2) > 1, roles: cfg.roles.map(r => ({ id: r.id, name: r.name, desc: r.desc, guide: r.guide, leader: r.leader })), planFields: cfg.planFields, sessions: cfg.sessions, scoring: cfg.scoring, peerOn: cfg.peer.targets.filter(t => t.on).map(t => t.id) },
      profile: prof ? { field: prof.field, major: prof.major, roles: prof.roles || [], ack: !!prof.ack } : null, cls: st ? st.cls : ''
    };
    if (cfg.phase === 'forming' || cfg.phase === 'roles') {
      out.classTeams = teams.filter(t => t.cls === (st && st.cls)).map(t => publicTeam(t, cfg));
    }
    if (mine) {
      const t = mine;
      const [pres, presRaw] = await Promise.all([S.getDoc('pres', tkey(a.id, t.id)), S.eget('pres:' + a.id + ':' + t.id)]);
      const presenceMap = presRaw || {};
      const nowT = U.now();
      out.myTeam = Object.assign(publicTeam(t, cfg), {
        fields: t.fields, review: t.review || {}, pageFiles: t.pageFiles || {}, ack: t.ack || {}, submittedAt: t.submittedAt || null, pdfId: t.pdfId || null,
        pages: pagesOf(cfg), presence: Object.entries(presenceMap).filter(([, v]) => nowT - v.t < 25000).map(([bi, v]) => ({ sid: v.sid, page: v.page, field: v.field })),
        iAmLeader: isLeader(t, cfg, u.sid), progress: progressOf(t, cfg), open: myOpen(t, cfg, u.sid), allPicked: teamReady(t),
        emptyRoles: cfg.roles.filter(r => !r.leader && !((cfg.roleTasks[r.id] || {}).tasks || []).length).map(r => r.id)
      });
      if (cfg.presReleased && pres) out.myTeam.feedback = pres.fb.filter(f => f.by === 'T' || f.public).map(f => ({ by: f.by === 'T' ? '교사' : '친구', text: f.text }));
    }
    return out;
  } };

  // 한 학생 최대 N개 역할, 한 역할 최대 M명(기본 2·2)
  function checkRoleLimits(t, cfg, sid, ids) {
    const maxR = cfg.maxRolesPerStudent || 2, maxP = cfg.maxPerRole || 2, uniq = [...new Set(ids)];
    if (uniq.length > maxR) throw U.err('MAXROLES', '한 사람이 맡을 수 있는 역할은 최대 ' + maxR + '개예요.');
    for (const rid of uniq) {
      const holders = t.members.filter(m => m !== sid && (t.roles[m] || []).includes(rid));
      if (holders.length >= maxP) { const nm = (cfg.roles.find(r => r.id === rid) || {}).name || rid; throw U.err('TAKEN', `'${nm}' 역할은 이미 ${holders.length}명(${holders.join(', ')})이 맡아 정원(${maxP}명)이 찼어요.`); }
    }
  }
  A.tmAck = { auth: 's', fn: async (p, u) => {      // 역할 안내를 읽었다는 확인
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '아직 팀이 정해지지 않았어요.');
    await S.updateDoc('team', tkey(a.id, mine.id), t => { (t.ack = t.ack || {})[u.sid] = U.now(); });
    return { ok: true };
  } };
  A.tmPickRole = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    if (!ROLE_PHASES.includes(a.team.phase)) throw U.err('PHASE', '역할을 고르는 기간이 아니에요.');
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '아직 팀이 정해지지 않았어요.');
    const ids = (Array.isArray(p.roleIds) ? p.roleIds : []).map(x => U.str(x, 20));
    const valid = a.team.roles.map(r => r.id);
    if (ids.some(x => !valid.includes(x))) throw U.err('ROLE', '없는 역할입니다.');
    const t = await S.updateDoc('team', tkey(a.id, mine.id), t => {
      if (!(t.ack || {})[u.sid]) throw U.err('ACK', '먼저 역할 안내를 읽고 확인해 주세요.');
      checkRoleLimits(t, a.team, u.sid, ids);
      t.roles[u.sid] = [...new Set(ids)];
    });
    return { roles: t.roles };
  } };

  A.tmPresence = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) return { ok: false };
    await S.emerge('pres:' + a.id + ':' + mine.id, u.bi, { sid: u.sid, page: U.str(p.page, 30), field: U.str(p.field, 30), t: U.now() }, 60);
    return { ok: true };
  } };

  A.tmFieldSave = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '팀이 없습니다.');
    if (!myOpen(mine, a.team, u.sid)) throw U.err('PHASE', ROLE_PHASES.includes(a.team.phase) ? '먼저 내 역할을 골라 주세요.' : '프로젝트가 아직 시작되지 않았거나 끝났어요.');
    const page = pagesOf(a.team).find(x => x.id === p.page);
    const field = page && page.fields.find(f => f.id === p.field);
    if (!field) throw U.err('NOT_FOUND', '없는 칸입니다.');
    const key = page.id + '.' + field.id;
    // 칸 종류별 검사: 링크는 https 주소만, 선택 칸은 정해진 선택지만
    let value = U.text(p.value, 8000);
    if (field.type === 'url') {
      value = String(p.value == null ? '' : p.value).trim().slice(0, 500);
      if (value) { let ok = false; try { const x = new URL(value); ok = x.protocol === 'https:' && !/\s/.test(value); } catch (e) { } if (!ok) throw U.err('URL', 'https:// 로 시작하는 링크를 넣어 주세요. (예: 구글 코랩 공유 링크)'); }
    } else if (field.type === 'select') {
      value = String(p.value == null ? '' : p.value).trim();
      if (value && !(field.options || []).includes(value)) throw U.err('OPTION', '목록에 있는 선택지만 고를 수 있어요.');
    }
    let conflict = null;
    const t = await S.updateDoc('team', tkey(a.id, mine.id), t => {
      const perm = canEdit(t, a.team, page, u.sid);
      if (!perm.ok) throw U.err('FORBIDDEN', perm.why || '수정 권한이 없어요.');
      if (field.leaderOnly && !isLeader(t, a.team, u.sid)) throw U.err('FORBIDDEN', '🧐 조장 점검 칸은 조장만 쓸 수 있어요.');
      const cur = t.fields[key] || { ver: 0, v: '' };
      if ((Number(p.baseVer) || 0) !== cur.ver) { conflict = cur; return false; }
      t.fields[key] = { v: value, ver: cur.ver + 1, by: u.sid, t: U.now(), byLeader: !!perm.byLeader };
      (t.hist = t.hist || []).push({ t: U.now(), sid: u.sid, key, byLeader: !!perm.byLeader, len: (t.fields[key].v || '').length });
      t.hist = t.hist.slice(-150);
    });
    if (conflict) return { conflict: true, current: conflict };
    return { ok: true, ver: t.fields[key].ver };
  } };

  A.tmAttach = { auth: 's', fn: async (p, u) => {   // 역할 페이지에 결과 파일(이미지·PDF) 붙이기
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '팀이 없습니다.');
    const page = pagesOf(a.team).find(x => x.id === p.page);
    if (!page || (page.open && !p.field)) throw U.err('NOT_FOUND', '없는 페이지입니다.');
    const fld = p.field ? page.fields.find(f => f.id === U.str(p.field, 24)) : null;   // 문항 바로 아래에 붙이는 파일이면 그 문항
    if (p.field && !fld) throw U.err('NOT_FOUND', '없는 문항입니다.');
    const meta = await S.getDoc('file', U.str(p.fileId, 30));
    if (!meta || meta.owner !== u.bi) throw U.err('FORBIDDEN', '내가 올린 파일만 붙일 수 있어요.');
    if (meta.kind === 'qdata' ? !(fld && fld.dataFile) : !!(fld && fld.dataFile && !fld.attach)) throw U.err('TYPE', meta.kind === 'qdata' ? '이 칸에는 CSV·엑셀 파일을 올릴 수 없어요.' : '이 칸에는 CSV·엑셀 파일만 올릴 수 있어요.');
    await S.updateDoc('team', tkey(a.id, mine.id), t => {
      const perm = canEdit(t, a.team, page, u.sid);
      if (!perm.ok) throw U.err('FORBIDDEN', perm.why || '권한이 없어요.');
      if (fld && fld.leaderOnly && !isLeader(t, a.team, u.sid)) throw U.err('FORBIDDEN', '🧐 조장 점검 칸은 조장만 쓸 수 있어요.');
      const arr = (t.pageFiles = t.pageFiles || {})[page.id] = (t.pageFiles[page.id] || []);
      if (arr.length >= 24) throw U.err('LIMIT', '파일은 페이지마다 24개까지 붙일 수 있어요.');
      if (fld && arr.filter(x => x.field === fld.id).length >= 4) throw U.err('LIMIT', '한 문항에는 파일을 4개까지 붙일 수 있어요.');
      arr.push({ id: p.fileId, name: meta.name, mime: meta.mime, by: u.sid, field: fld ? fld.id : undefined });
    });
    return { ok: true };
  } };
  A.tmDetach = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '팀이 없습니다.');
    const page = pagesOf(a.team).find(x => x.id === p.page);
    await S.updateDoc('team', tkey(a.id, mine.id), t => {
      const perm = canEdit(t, a.team, page || {}, u.sid);
      if (!perm.ok) throw U.err('FORBIDDEN', perm.why || '권한이 없어요.');
      t.pageFiles[page.id] = (t.pageFiles[page.id] || []).filter(f => f.id !== p.fileId);
    });
    return { ok: true };
  } };

  A.tmReview = { auth: 's', fn: async (p, u) => {       // 조장 점검 기록
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine || !isLeader(mine, a.team, u.sid)) throw U.err('FORBIDDEN', '조장만 점검 기록을 남길 수 있어요.');
    const page = pagesOf(a.team).find(x => x.id === p.page);
    if (!page) throw U.err('NOT_FOUND', '없는 페이지입니다.');
    const sn = a.team.sessions.some(s => s.n === Number(p.session)) ? Number(p.session) : 0;
    await S.updateDoc('team', tkey(a.id, mine.id), t => {
      (t.review = t.review || {})[page.id] = { ok: !!p.ok, note: U.text(p.note, 600), by: u.sid, t: U.now(), session: sn };
    });
    return { ok: true };
  } };

  A.tmSubmit = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine || !isLeader(mine, a.team, u.sid)) throw U.err('FORBIDDEN', '조장만 제출할 수 있어요.');
    if (!teamOpen(mine, a.team)) throw U.err('PHASE', '프로젝트 진행 기간이 아니에요.');
    let pdfId = null;
    if (p.pdfB64) {
      const buf = Buffer.from(String(p.pdfB64), 'base64');
      if (buf.length > 3 * 1024 * 1024 || buf.subarray(0, 4).toString() !== '%PDF') throw U.err('PDF', 'PDF 형식이 올바르지 않거나 너무 커요.');
      pdfId = 'f' + C.rand(14);
      await S.putFile(pdfId, buf, { name: 'team-report.pdf', mime: 'application/pdf', kind: 'team-pdf', owner: u.bi, aid: a.id, team: mine.id });
    }
    let missing = [];
    const t = await S.updateDoc('team', tkey(a.id, mine.id), t => {
      if (t.status === 'submitted') throw U.err('LOCKED', '이미 제출했어요.');
      for (const pg of pagesOf(a.team)) for (const f of pg.fields) if (!f.optional && !((t.fields[pg.id + '.' + f.id] || {}).v || '').trim()) missing.push(pg.title + ' · ' + f.label.slice(0, 20));
      if (missing.length && !p.force) { return false; }
      t.status = 'submitted'; t.submittedAt = U.now(); t.pdfId = pdfId;
    });
    if (!t) return { needForce: true, missing: missing.slice(0, 30) };
    for (const sid of t.members) {
      const role = a.team.roles.filter(r => (t.roles[sid] || []).includes(r.id)).map(r => r.name).join('·') || '팀원';
      const pg = pagesOf(a.team).filter(x => x.roleId && (t.roles[sid] || []).includes(x.roleId));
      const excerpt = pg.flatMap(x => x.fields.map(f => ((t.fields[x.id + '.' + f.id] || {}).v || ''))).join(' ').replace(/\s+/g, ' ').slice(0, 220);
      await U.record(sid, a.id, a.title, { key: 'team', text: `팀 프로젝트(${t.area}) ${role} 역할 수행. ${excerpt}` });
    }
    return { ok: true, pdfId };
  } };

  // ── 동료평가 ──
  A.peerGet = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '팀이 없습니다.');
    if (mine.status !== 'submitted') throw U.err('EARLY', '팀 보고서를 제출한 뒤에 평가할 수 있어요.');
    const cfg = a.team.peer;
    const teams = (await S.listDocs('team', a.id + ':')).filter(t => t.cls === mine.cls && t.id !== mine.id);
    const mine2 = await S.getDoc('peer', tkey(a.id, u.bi));
    const on = id => cfg.targets.some(t => t.id === id && t.on) && (cfg.items[id] || []).length;
    return {
      targets: cfg.targets.filter(t => t.on && t.id !== 'teacher'), items: { mate: cfg.items.mate || [], class: cfg.items.class || [] },
      mates: on('mate') ? mine.members.filter(m => m !== u.sid) : [], teams: on('class') ? teams.map(t => ({ id: t.id, area: t.area })) : [],
      saved: mine2 ? { mate: mine2.mate, class: mine2.class, comment: mine2.comment, t: mine2.t } : null, open: a.team.phase === 'running'
    };
  } };
  A.peerSubmit = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    if (a.team.phase !== 'running') throw U.err('PHASE', '평가 기간이 아니에요.');
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine || mine.status !== 'submitted') throw U.err('EARLY', '팀 보고서 제출 후에 평가할 수 있어요.');
    const cfg = a.team.peer;
    const out = { sid: u.sid, mate: {}, class: {}, comment: {}, t: U.now() };
    const mateOn = cfg.targets.some(t => t.id === 'mate' && t.on) && (cfg.items.mate || []).length;
    const classOn = cfg.targets.some(t => t.id === 'class' && t.on) && (cfg.items.class || []).length;
    if (mateOn) for (const m of mine.members.filter(x => x !== u.sid)) {
      const ans = D.validatePeerAnswers(cfg.items.mate, (p.mate || {})[m] || {});
      if (Object.keys(ans).length !== cfg.items.mate.length) throw U.err('INCOMPLETE', m + ' 학생 평가를 모두 선택해 주세요.');
      out.mate[m] = ans;
    }
    if (classOn) {
      const teams = (await S.listDocs('team', a.id + ':')).filter(t => t.cls === mine.cls && t.id !== mine.id);
      for (const t of teams) {
        const ans = D.validatePeerAnswers(cfg.items.class, (p.class || {})[t.id] || {});
        if (Object.keys(ans).length !== cfg.items.class.length) throw U.err('INCOMPLETE', t.area + ' 팀 평가를 모두 선택해 주세요.');
        out.class[t.id] = ans;
      }
    }
    for (const [k, v] of Object.entries(p.comment || {}).slice(0, 12)) out.comment[U.str(k, 30)] = U.text(v, 400);
    await S.putDoc('peer', tkey(a.id, u.bi), out);
    return { ok: true };
  } };
  // 교사 평가 점수 불러오기(학번 → 문항별 점수)
  A.peerTeacherGet = { auth: 't', fn: async (p) => {
    const a = await teamAssess(p.aid);
    const out = {};
    for (const t of await S.listDocs('team', a.id + ':')) for (const m of t.members) { const d = await S.getDoc('peerT', tkey(a.id, U.bi(m))); if (d && d.answers) out[m] = d.answers; }
    return { answers: out };
  } };
  // 저장: {sids, answers}(여러 학생에게 같은 점수) 또는 {entries:[{sid, answers}]}(학생마다 다른 점수)
  A.peerTeacherSave = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const items = a.team.peer.items.teacher || [];
    if (!items.length) throw U.err('NOITEM', '교사 평가 문항이 없어요.');
    const list = Array.isArray(p.entries) ? p.entries.slice(0, 40).map(e => ({ sid: e.sid, answers: e.answers || {} })) : (p.sids || []).slice(0, 40).map(sid => ({ sid, answers: p.answers || {} }));
    if (!list.length) throw U.err('EMPTY', '저장할 학생이 없어요.');
    const checked = list.map(e => { const ans = D.validatePeerAnswers(items, e.answers); if (Object.keys(ans).length !== items.length) throw U.err('INCOMPLETE', e.sid + ': 모든 문항을 선택해 주세요.'); return { sid: U.normSid(e.sid), ans }; });
    for (const e of checked) await S.putDoc('peerT', tkey(a.id, U.bi(e.sid)), { sid: e.sid, answers: e.ans, t: U.now() });
    await U.audit(u, 'peerTeacherSave', checked.length + '명');
    return { ok: true, saved: checked.length };
  } };

  async function aggregatePeer(a) {
    const cfg = a.team.peer;
    const [teams, evals, tevals] = await Promise.all([S.listDocs('team', a.id + ':'), S.listDocs('peer', a.id + ':'), S.listDocs('peerT', a.id + ':')]);
    const weights = {}; cfg.targets.forEach(t => { if (t.on && (cfg.items[t.id] || []).length) weights[t.id] = t.weight; });
    const tmap = {}; tevals.forEach(x => tmap[x.sid] = x);
    const rows = [];
    for (const t of teams) for (const sid of t.members) {
      const parts = {}, counts = {};
      if (weights.mate != null) {
        const got = evals.filter(e => e.mate && e.mate[sid]).map(e => e.mate[sid]);
        counts.mate = got.length; parts.mate = D.ratioOf(cfg.items.mate, got);
      }
      if (weights.class != null) {
        const got = evals.filter(e => e.class && e.class[t.id]).map(e => e.class[t.id]);
        counts.class = got.length; parts.class = D.ratioOf(cfg.items.class, got);
      }
      if (weights.teacher != null) { const te = tmap[sid]; counts.teacher = te ? 1 : 0; parts.teacher = te ? D.ratioOf(cfg.items.teacher, [te.answers]) : null; }
      const comp = D.composite(parts, weights);
      const score = comp.pct == null ? null : D.bandScore(cfg.bands, comp.pct);
      if (score != null && !cfg.bands.some(b => b.score === score)) throw new Error('급간 밖의 점수가 계산되었습니다(내부 오류).');
      rows.push({ sid, teamId: t.id, area: t.area, parts, counts, pct: comp.pct, missing: comp.missing, score });
    }
    rows.sort((x, y) => x.sid.localeCompare(y.sid));
    const dist = {}; cfg.bands.forEach(b => dist[b.score] = 0); rows.forEach(r => { if (r.score != null) dist[r.score]++; });
    return { rows, dist, weights, bands: cfg.bands, maxScore: cfg.maxScore, responded: evals.length };
  }
  A.peerAggregate = { auth: 't', fn: async (p) => ({ agg: await aggregatePeer(await teamAssess(p.aid)) }) };

  // ── 발표 피드백·녹음 ──
  A.presSave = { auth: 'any', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const tid = U.str(p.teamId, 30);
    const t = await getTeam(a.id, tid);
    if (u.role === 's') {
      const mine = await U.teamOf(a.id, u.sid);
      if (!mine || mine.cls !== t.cls || mine.id === t.id) throw U.err('FORBIDDEN', '우리 반의 다른 팀에만 피드백을 쓸 수 있어요.');
    }
    const txt = U.text(p.text, 600);
    if (!txt.trim()) throw U.err('EMPTY', '내용을 입력해 주세요.');
    await S.updateDoc('pres', tkey(a.id, tid), d => {
      const k = u.role === 't' ? 'T' : u.sid;
      d.fb = d.fb.filter(f => !(f.by === 'S' && f.who === u.sid)); // 학생은 팀마다 피드백 1개(수정 가능)
      d.fb.push({ by: u.role === 't' ? 'T' : 'S', who: u.role === 't' ? 'T' : u.sid, text: txt, t: U.now(), public: !!p.public });
      d.fb = d.fb.slice(-80);
    }, () => ({ fb: [], rec: [] }));
    return { ok: true };
  } };
  A.presMine = { auth: 's', fn: async (p, u) => {     // 내가 쓴 피드백 + 평가 대상 팀 목록
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) return { teams: [], recs: [] };
    const myPres = await S.getDoc('pres', tkey(a.id, mine.id));
    const recs = ((myPres && myPres.srec) || []).slice().reverse().map(r => ({ t: r.t, by: r.by, summary: r.summary, transcript: r.transcript }));
    const teams = (await S.listDocs('team', a.id + ':')).filter(t => t.cls === mine.cls && t.id !== mine.id);
    const out = [];
    for (const t of teams) { const d = await S.getDoc('pres', tkey(a.id, t.id)); const my = d && d.fb.find(f => f.who === u.sid); out.push({ id: t.id, area: t.area, name: t.name || '', text: my ? my.text : '' }); }
    return { teams: out, recs };
  } };
  A.presGet = { auth: 't', fn: async (p) => {
    const a = await teamAssess(p.aid);
    const teams = await S.listDocs('team', a.id + ':');
    const out = [];
    for (const t of teams) { const d = (await S.getDoc('pres', tkey(a.id, t.id))) || { fb: [], rec: [] }; out.push({ id: t.id, cls: t.cls, area: t.area, name: t.name || '', members: t.members, fb: d.fb, rec: d.rec, srec: d.srec || [], combo: d.combo || null }); }
    out.sort((x, y) => x.id.localeCompare(y.id, 'ko', { numeric: true }));
    return { teams: out, released: !!a.team.presReleased };
  } };
  // 학생이 교실 앞에서 발표하는 동안 팀원이 녹음한 발표 내용(글)을 저장한다. 교사 피드백 녹음과는 따로 저장되고 교사 화면에서 합쳐 보여 준다.
  A.presStudentSave = { auth: 's', fn: async (p, u) => {
    await U.limit('ai:s:' + u.bi, 20, 3600);
    const a = await teamAssess(p.aid);
    const mine = await U.teamOf(a.id, u.sid);
    if (!mine) throw U.err('NOTEAM', '팀이 있어야 발표 내용을 저장할 수 있어요.');
    if (!['running', 'closed'].includes(a.team.phase)) throw U.err('PHASE', '프로젝트가 시작된 뒤에 저장할 수 있어요.');
    const transcript = U.text(p.transcript, 20000);
    if (transcript.trim().length < 5) throw U.err('EMPTY', '녹음된 내용이 거의 없어요.');
    const summary = await AI.summarizeStudentPresentation(transcript, mine.area);
    const t = U.now();
    await S.updateDoc('pres', tkey(a.id, mine.id), d => { d.srec = (d.srec || []).concat([{ t, by: u.sid, transcript, summary }]).slice(-10); d.combo = d.combo ? Object.assign(d.combo, { stale: true }) : d.combo; }, () => ({ fb: [], rec: [], srec: [] }));
    return { summary, t };
  } };
  // 교사: 한 팀의 학생 발표 내용 + 교사 피드백(글·녹음)을 한 장으로 정리
  A.presCombine = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    const t = await getTeam(a.id, p.teamId);
    const d = (await S.getDoc('pres', tkey(a.id, t.id))) || { fb: [], rec: [], srec: [] };
    const presentation = (d.srec || []).map(r => r.transcript).join('\n');
    const feedback = [...(d.rec || []).map(r => r.transcript), ...(d.fb || []).filter(f => f.by === 'T').map(f => f.text)].join('\n');
    if (!presentation.trim() && !feedback.trim()) throw U.err('EMPTY', '이 팀의 발표 녹음이나 교사 피드백이 아직 없어요.');
    const text = await AI.summarizePresentation({ presentation, feedback, teamLabel: t.area + ' 팀' });
    const combo = { t: U.now(), text, stale: false, hasPresentation: !!presentation.trim(), hasFeedback: !!feedback.trim() };
    await S.updateDoc('pres', tkey(a.id, t.id), x => { x.combo = combo; }, () => ({ fb: [], rec: [], srec: [] }));
    await U.audit(u, 'presCombine', t.id);
    return { combo };
  } };
  A.presComboSave = { auth: 't', fn: async (p, u) => {          // 교사가 정리본을 고쳐서 저장
    const a = await teamAssess(p.aid);
    const t = await getTeam(a.id, p.teamId);
    const text = U.text(p.text, 6000);
    await S.updateDoc('pres', tkey(a.id, t.id), x => { x.combo = Object.assign({}, x.combo || {}, { t: U.now(), text, stale: false, edited: true }); }, () => ({ fb: [], rec: [], srec: [] }));
    return { ok: true };
  } };
  A.presRecord = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    const t = await getTeam(a.id, p.teamId);
    const transcript = U.text(p.transcript, 20000);
    if (transcript.trim().length < 5) throw U.err('EMPTY', '인식된 내용이 거의 없어요.');
    if (p.kind === 'presentation') {      // 교사가 대신 녹음한 학생 발표 내용
      const sm = await AI.summarizeStudentPresentation(transcript, t.area);
      await S.updateDoc('pres', tkey(a.id, t.id), d => { d.srec = (d.srec || []).concat([{ t: U.now(), by: '교사 대신 녹음', transcript, summary: sm }]).slice(-10); if (d.combo) d.combo.stale = true; }, () => ({ fb: [], rec: [], srec: [] }));
      await U.audit(u, 'presRecord', t.id + ':presentation');
      return { summary: sm };
    }
    const summary = await AI.summarizeTranscript(transcript, t.area);
    await S.updateDoc('pres', tkey(a.id, t.id), d => { d.rec.push({ t: U.now(), transcript, summary }); d.rec = d.rec.slice(-20); if (d.combo) d.combo.stale = true; }, () => ({ fb: [], rec: [], srec: [] }));
    await U.audit(u, 'presRecord', t.id);
    return { summary };
  } };

  // ═══════ 교사: 팀 관리 ═══════
  // ═══════ 교사: 팀 프로젝트 실시간 작성 화면 ═══════
  // 팀별로 지금 누가 어느 페이지를 쓰고 있는지, 진행률, 마지막 수정 시각을 한눈에 보여 준다(25초 안에 입력 신호가 있으면 '작성 중').
  A.teamLive = { auth: 't', fn: async (p) => {
    const a = await teamAssess(p.aid);
    const teams = await S.listDocs('team', a.id + ':');
    const pages = pagesOf(a.team), now = U.now();
    const presAll = await Promise.all(teams.map(t => S.eget('pres:' + a.id + ':' + t.id)));
    return {
      now, phase: a.team.phase, title: a.title,
      pages: pages.map(pg => ({ id: pg.id, title: pg.title })),
      teams: teams.map((t, i) => {
        const writing = Object.values(presAll[i] || {}).filter(v => now - v.t < 25000).map(v => ({ sid: v.sid, page: v.page, field: v.field }));
        let last = 0; const per = {};
        for (const pg of pages) {
          const need = pg.fields.filter(f => !f.optional);
          const done = need.filter(f => String(((t.fields || {})[pg.id + '.' + f.id] || {}).v || '').trim()).length;
          let lt = 0, by = '';
          for (const f of pg.fields) { const x = (t.fields || {})[pg.id + '.' + f.id]; if (x && x.t > lt) { lt = x.t; by = x.by || ''; } }
          per[pg.id] = { done, total: need.length, t: lt, by }; if (lt > last) last = lt;
        }
        return Object.assign(publicTeam(t, a.team), { open: teamOpen(t, a.team), progress: progressOf(t, a.team), submittedAt: t.submittedAt || null, writing, lastEdit: last, per });
      }).sort((x, y) => (x.cls || '').localeCompare(y.cls || '') || (x.name || '').localeCompare(y.name || ''))
    };
  } };
  // 한 팀이 지금 쓰고 있는 내용 전체(읽기 전용): 페이지별 칸 내용, 누가 언제 썼는지, 올린 사진·파일
  A.teamLiveDetail = { auth: 't', fn: async (p) => {
    const a = await teamAssess(p.aid);
    const t = await S.getDoc('team', tkey(a.id, U.str(p.teamId, 30)));
    if (!t) throw U.err('NOT_FOUND', '팀을 찾을 수 없어요.');
    const pres = (await S.eget('pres:' + a.id + ':' + t.id)) || {}, now = U.now();
    return {
      now, team: publicTeam(t, a.team), open: teamOpen(t, a.team), submittedAt: t.submittedAt || null, pdfId: t.pdfId || null,
      pages: pagesOf(a.team).map(pg => ({ id: pg.id, title: pg.title, roleId: pg.roleId, fields: pg.fields.map(f => ({ id: f.id, label: f.label, type: f.type, leaderOnly: !!f.leaderOnly, optional: !!f.optional })) })),
      fields: t.fields || {}, pageFiles: t.pageFiles || {}, review: t.review || {},
      writing: Object.values(pres).filter(v => now - v.t < 25000).map(v => ({ sid: v.sid, page: v.page, field: v.field }))
    };
  } };

  A.teamOverview = { auth: 't', fn: async (p) => {
    const a = await teamAssess(p.aid);
    const [teams, profs, studs, atts] = await Promise.all([S.listDocs('team', a.id + ':'), S.listDocs('tprofile', a.id + ':'), S.listDocs('student'), S.listDocs('attempt', a.id + '_quiz:')]);
    const pm = {}; profs.forEach(x => pm[x.sid] = x);
    const inTeam = new Set(teams.flatMap(t => t.members));
    return {
      phase: a.team.phase, cfg: a.team, pages: pagesOf(a.team),
      teams: teams.map(t => Object.assign(publicTeam(t, a.team), { open: teamOpen(t, a.team), progress: progressOf(t, a.team), review: t.review || {}, submittedAt: t.submittedAt || null, pdfId: t.pdfId || null, grade: t.grade || null, adj: t.adj || {}, hist: (t.hist || []).slice(-30) })).sort((x, y) => x.id.localeCompare(y.id, 'ko', { numeric: true })),
      students: studs.map(s => ({ sid: s.sid, cls: s.cls, profile: pm[s.sid] ? { field: pm[s.sid].field, major: pm[s.sid].major, roles: pm[s.sid].roles || [] } : null, inTeam: inTeam.has(s.sid) })).sort((x, y) => x.sid.localeCompare(y.sid))
    };
  } };
  A.teamAutoForm = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    if (['running', 'closed'].includes(a.team.phase)) throw U.err('PHASE', '프로젝트 시작 후에는 자동 편성을 할 수 없어요.');
    const cls = U.str(p.cls, 8);
    const maxSize = Math.max(2, Math.min(8, Number(p.maxSize) || a.team.maxSize));
    const teamCount = Math.max(1, Math.min(15, Number(p.teamCount) || a.team.teamCount));
    const studs = (await S.listDocs('student')).filter(s => s.cls === cls).sort((x, y) => x.sid.localeCompare(y.sid));
    if (!studs.length) throw U.err('EMPTY', '그 반 학생이 없어요.');
    const profs = {}; (await S.listDocs('tprofile', a.id + ':')).forEach(x => profs[x.sid] = x);
    const list = studs.map((s, i) => ({ id: String(i + 1), sid: s.sid, field: (profs[s.sid] || {}).field || '미입력', major: (profs[s.sid] || {}).major || '미입력' }));
    const groups = await AI.groupTeams({ profiles: list.map(({ id, field, major }) => ({ id, field, major })), maxSize, teamCount });
    // 기존 같은 반 팀 교체
    for (const t of (await S.listDocs('team', a.id + ':')).filter(t => t.cls === cls)) await S.delDoc('team', tkey(a.id, t.id));
    const byId = {}; list.forEach(x => byId[x.id] = x.sid);
    const made = [];
    for (let i = 0; i < groups.length; i++) {
      const members = groups[i].ids.map(id => byId[id]).sort();
      const tid = cls + '-' + (i + 1);
      const team = { id: tid, aid: a.id, cls, area: U.text(groups[i].area, 30), members, roles: {}, ack: {}, fields: {}, review: {}, status: 'forming', created: U.now() };
      for (const sid of members) applyPref(team, a.team, profs[sid], sid);
      await S.putDoc('team', tkey(a.id, tid), team); made.push(publicTeam(team, a.team));
    }
    await S.updateDoc('assess', a.id, x => { x.team.maxSize = maxSize; x.team.teamCount = teamCount; if (x.team.phase === 'profile') x.team.phase = 'forming'; });
    await U.audit(u, 'teamAutoForm', cls + ' ' + made.length + '팀');
    return { teams: made, mock: !AI.hasKey() };
  } };
  A.teamMove = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const sid = U.normSid(p.sid);
    const teams = await S.listDocs('team', a.id + ':');
    const from = teams.find(t => t.members.includes(sid));
    const to = p.toTeam ? teams.find(t => t.id === p.toTeam) : null;
    if (p.toTeam && !to) throw U.err('NOT_FOUND', '이동할 팀이 없습니다.');
    if (to && to.members.length >= a.team.maxSize && !p.force) throw U.err('FULL', '팀 최대 인원(' + a.team.maxSize + '명)을 넘어요. 교사가 허용하려면 "강제 이동"을 선택하세요.');
    if (from) await S.updateDoc('team', tkey(a.id, from.id), t => { t.members = t.members.filter(x => x !== sid); delete t.roles[sid]; });
    const pref = to ? await S.getDoc('tprofile', tkey(a.id, U.bi(sid))) : null;
    if (to) await S.updateDoc('team', tkey(a.id, to.id), t => { if (!t.members.includes(sid)) t.members.push(sid); t.members.sort(); applyPref(t, a.team, pref, sid); });
    await U.audit(u, 'teamMove', sid + '→' + (p.toTeam || '미배정'));
    return { ok: true };
  } };
  A.teamEdit = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    if (p.op === 'area') { await S.updateDoc('team', tkey(a.id, U.str(p.teamId, 30)), t => { t.area = U.text(p.area, 30); }); return { ok: true }; }
    if (p.op === 'add') {
      const cls = U.str(p.cls, 8); const ts = (await S.listDocs('team', a.id + ':')).filter(t => t.cls === cls);
      const n = ts.reduce((m, t) => Math.max(m, parseInt(t.id.split('-')[1], 10) || 0), 0) + 1;
      const tid = cls + '-' + n;
      await S.putDoc('team', tkey(a.id, tid), { id: tid, aid: a.id, cls, area: U.text(p.area, 30) || '새 팀', members: [], roles: {}, ack: {}, fields: {}, review: {}, status: 'forming', created: U.now() });
      return { id: tid };
    }
    if (p.op === 'remove') {
      const t = await getTeam(a.id, p.teamId);
      if (t.members.length) throw U.err('NOTEMPTY', '팀원이 있는 팀은 지울 수 없어요. 먼저 팀원을 옮겨 주세요.');
      await S.delDoc('team', tkey(a.id, t.id)); return { ok: true };
    }
    if (p.op === 'roles') {    // 교사가 직접 역할 지정
      const sid = U.normSid(p.sid), valid = a.team.roles.map(r => r.id);
      const ids = (p.roleIds || []).filter(x => valid.includes(x));
      const mine = await U.teamOf(a.id, sid); if (!mine) throw U.err('NOTEAM', '팀이 없는 학생입니다.');
      await S.updateDoc('team', tkey(a.id, mine.id), t => { checkRoleLimits(t, a.team, sid, ids); t.roles[sid] = [...new Set(ids)]; });
      return { ok: true };
    }
    if (p.op === 'unlock') { await S.updateDoc('team', tkey(a.id, U.str(p.teamId, 30)), t => { t.status = 'forming'; t.submittedAt = null; }); return { ok: true }; }
    throw U.err('OP', '알 수 없는 동작');
  } };
  A.teamPhase = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const phase = U.str(p.phase, 12);
    if (!PHASES.includes(phase)) throw U.err('PHASE', '단계 값 오류');
    const warns = [];
    if (phase === 'running') {
      const teams = await S.listDocs('team', a.id + ':');
      if (!teams.length) throw U.err('NOTEAM', '팀이 아직 없어요.');
      for (const t of teams) for (const r of a.team.roles) if (!t.members.some(m => (t.roles[m] || []).includes(r.id))) warns.push(`${t.area}(${t.id}) 팀: '${r.name}' 담당자 없음`);
      for (const r of a.team.roles) if (!(a.team.roleTasks[r.id] || {}).tasks) warns.push(`'${r.name}' 활동지 문항이 비어 있음`);
      if (warns.length && !p.force) return { needForce: true, warns: warns.slice(0, 30) };
    }
    await S.updateDoc('assess', a.id, x => { x.team.phase = phase; if (phase === 'running' && x.status === 'draft') x.status = 'open'; });
    await U.audit(u, 'teamPhase', phase);
    return { ok: true, phase };
  } };
  // 평가계획서: 직접 적은 글 + 올린 파일에서 읽은 글을 모두 합친다. 글로 못 읽는 PDF는 Claude가 직접 읽도록 넘긴다.
  async function planOf(a, extraText) {
    const have = a.plan || '', parts = [have.trim()].filter(Boolean);
    for (const f of a.planFiles || []) if (f.text && !have.includes(f.text.trim().slice(0, 60))) parts.push(f.text);
    if (extraText) parts.push(extraText);
    const text = parts.join('\n\n').slice(0, 30000);
    const hasPdfFile = (a.planFiles || []).some(f => /\.pdf$/i.test(f.name || ''));
    const pdfs = hasPdfFile && AI.hasKey() ? await AS.helpers.storedPdfs(a, ['planFiles']) : [];
    return { text, pdfs, hasPdfFile };
  }
  function needPlan(pi, minLen) {
    if (pi.text.trim().length >= (minLen || 20) || pi.pdfs.length) return;
    if (pi.hasPdfFile) throw U.err('PDFPLAN', 'PDF 평가계획서는 Claude(API 키)가 있어야 읽을 수 있어요. 지금은 모의 AI라 읽지 못해요. 계획서를 docx·txt로 올리거나 ⚙ 기본설정의 계획 내용 칸에 붙여 넣어 주세요.');
    throw U.err('NOPLAN', '평가계획서 내용이 없어요. ⚙ 기본설정에 계획서를 올리거나 붙여 넣어 주세요. (올린 파일이 한글(hwp)이면 PDF나 docx로 바꿔 올려 주세요)');
  }
  A.teamRoleGuide = { auth: 't', fn: async (p, u) => {          // 역할 이름·프로젝트 주제에 맞는 역할 안내(학생용+교사용) 만들기
    await U.limit('ai:t', 120, 3600);
    const a = await teamAssess(p.aid);
    const name = U.text(p.name, 40); if (!name) throw U.err('EMPTY', '역할 이름을 먼저 적어 주세요.');
    const pi = await planOf(a);
    const r = await AI.genRoleGuide({ plan: pi.text, pdfB64: pi.pdfs, title: a.title, topic: U.text(p.topic, 200), role: { name, desc: U.text(p.desc, 200) } });
    return { role: r, mock: !AI.hasKey() };
  } };
  // 역할 하나만 저장(새 역할이면 추가). 다른 역할의 저장 전 수정에는 영향을 주지 않는다.
  A.teamRoleSave = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const inp = p.role || {};
    const name = U.text(inp.name, 40);
    if (!name.trim()) throw U.err('EMPTY', '역할 이름을 적어 주세요.');
    let saved = null, leaders = {};
    const upd = await S.updateDoc('assess', a.id, x => {
      const roles = x.team.roles;
      const wanted = /^[a-z][\w]{0,15}$/.test(inp.id || '') ? inp.id : null;
      const clean = { name, desc: U.text(inp.desc, 200), guide: U.text(inp.guide, 1500), tguide: U.text(inp.tguide, 1500), leader: !!inp.leader };
      let r = wanted ? roles.find(q => q.id === wanted) : null;
      if (r) Object.assign(r, clean);
      else {
        if (roles.length >= 10) throw U.err('LIMIT', '역할은 최대 10개까지 만들 수 있어요.');
        r = Object.assign({ id: wanted || 'r' + C.rand(5).toLowerCase() }, clean); roles.push(r);
      }
      if (r.leader) roles.forEach(q => { if (q !== r) q.leader = false; });
      else if (!roles.some(q => q.leader)) roles[0].leader = true;
      x.updated = U.now(); saved = Object.assign({}, r); leaders = Object.fromEntries(roles.map(q => [q.id, !!q.leader]));
    });
    if (!upd) throw U.err('NOT_FOUND', '수행평가를 찾을 수 없습니다.');
    await U.audit(u, 'teamRoleSave', a.id + ' ' + saved.id);
    return { role: saved, leaders };
  } };
  // 역할 하나 삭제. 이미 학생이 고른 역할이면 막는다(선택이 사라지는 사고 방지).
  // 공동 활동(사회문제 정의)은 역할에서 빼고, 데이터 수집·전처리 역할은 하나로 합친다. apply가 없으면 미리보기만.
  A.teamRoleTidy = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const res = D.tidyRoles(JSON.parse(JSON.stringify(a.team.roles)));
    if (!res.changed) return { changed: false };
    const info = { mergedNames: res.mergedNames, droppedNames: res.droppedNames, roles: res.roles.map(r => r.name) };
    if (!p.apply) return { changed: true, preview: info };
    const keep = new Set(res.roles.map(r => r.id)), remap = id => res.idMap[id] || id;
    await S.updateDoc('assess', a.id, x => {
      const tasks = x.team.roleTasks || {}, nt = {};
      for (const r of res.roles) nt[r.id] = tasks[r.id] ? JSON.parse(JSON.stringify(tasks[r.id])) : undefined;
      for (const [old, to] of Object.entries(res.idMap)) {
        const t = tasks[old]; if (!t) continue;
        const dst = nt[to] || (nt[to] = { tasks: [], quiz: [] });
        dst.tasks = (dst.tasks || []).concat(t.tasks || []).slice(0, 8); dst.quiz = (dst.quiz || []).concat(t.quiz || []).slice(0, 8);
      }
      x.team.roleTasks = Object.fromEntries(Object.entries(nt).filter(([, v]) => v));
      x.team.roles = res.roles; x.updated = U.now();
    });
    for (const t of await S.listDocs('team', a.id + ':')) {
      const changed = Object.entries(t.roles || {}).some(([, ids]) => (ids || []).some(i => !keep.has(i)));
      if (!changed) continue;
      await S.updateDoc('team', tkey(a.id, t.id), x => { for (const sid of Object.keys(x.roles || {})) x.roles[sid] = [...new Set((x.roles[sid] || []).map(remap).filter(i => keep.has(i)))]; });
    }
    await AS.helpers.syncQuizAssess(await teamAssess(p.aid));
    await U.audit(u, 'teamRoleTidy', a.id);
    return { changed: true, applied: true, preview: info };
  } };
  A.teamRoleDelete = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const id = U.str(p.id, 24);
    if (!a.team.roles.some(r => r.id === id)) return { ok: true, leaders: Object.fromEntries(a.team.roles.map(q => [q.id, !!q.leader])) };
    if (a.team.roles.length <= 1) throw U.err('LAST', '역할은 최소 1개가 있어야 해요.');
    const holders = (await S.listDocs('team', a.id + ':')).flatMap(t => Object.entries(t.roles || {}).filter(([sid, ids]) => (ids || []).includes(id)).map(([sid]) => sid));
    if (holders.length) throw U.err('IN_USE', '이미 ' + holders.length + '명(' + holders.slice(0, 4).join(', ') + (holders.length > 4 ? ' 외' : '') + ')이 이 역할을 골랐어요. [팀 편성]에서 그 학생들의 역할을 먼저 바꾼 뒤 지워 주세요.');
    let leaders = {};
    await S.updateDoc('assess', a.id, x => {
      x.team.roles = x.team.roles.filter(r => r.id !== id);
      if (x.team.roleTasks) delete x.team.roleTasks[id];
      if (!x.team.roles.some(r => r.leader)) x.team.roles[0].leader = true;
      x.updated = U.now(); leaders = Object.fromEntries(x.team.roles.map(q => [q.id, !!q.leader]));
    });
    await U.audit(u, 'teamRoleDelete', a.id + ' ' + id);
    return { ok: true, leaders };
  } };
  A.teamSuggestRoles = { auth: 't', fn: async (p, u) => {       // 프로젝트 주제를 파악해 역할 구성 제안
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    const topic = U.text(p.topic, 200);
    const pi = await planOf(a);
    if (!topic) needPlan(pi, 1);
    const roles = await AI.suggestRoles({ plan: pi.text, pdfB64: pi.pdfs, title: a.title, topic, hint: U.text(p.hint, 400) });
    return { roles, mock: !AI.hasKey() };
  } };
  A.teamGenScoring = { auth: 't', fn: async (p, u) => {          // 평가계획서로 점수 구성·평가 기준·동료평가 환산 기준 제안
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    const pi = p.mode === 'upload' ? { text: U.text(p.text, 20000), pdfs: [], hasPdfFile: false } : await planOf(a);
    needPlan(pi);
    const proposal = await AI.genTeamScoring({ plan: pi.text, pdfB64: pi.pdfs, cur: { scoring: a.team.scoring, reportRubric: a.team.reportRubric, peer: a.team.peer } });
    return { proposal, mock: !AI.hasKey() };
  } };
  // 역할별 프로젝트 과제(kind 'tasks') 또는 이해도 평가 문항(kind 'quiz')을 따로 만든다. 서로 섞지 않는다.
  A.teamGenerate = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    const kind = p.kind === 'quiz' ? 'quiz' : 'tasks';
    const upload = p.mode === 'upload';
    const pi = upload ? { text: U.text(p.text, 20000), pdfs: [], hasPdfFile: false } : await planOf(a);
    if (upload && pi.text.trim().length < 20) throw U.err('NOPLAN', '올린 파일에서 내용을 읽지 못했어요.');
    needPlan(pi);
    const src = upload ? 'upload' : 'plan';
    const r = kind === 'quiz'
      ? await AI.genRoleQuiz({ plan: pi.text, title: a.title, roles: a.team.roles, tasks: a.team.roleTasks, pdfB64: pi.pdfs, source: src })
      : await AI.genProjectTasks({ plan: pi.text, title: a.title, roles: a.team.roles.filter(r => !r.leader), sessions: a.team.sessions, pdfB64: pi.pdfs, source: src });
    return { kind, roleTasks: r, mock: !AI.hasKey() };
  } };
  A.teamGenPeer = { auth: 't', fn: async (p, u) => {
    await U.limit('ai:t', 60, 3600);
    const a = await teamAssess(p.aid);
    const pi = p.mode === 'upload' ? { text: U.text(p.text, 12000), pdfs: [], hasPdfFile: false } : await planOf(a);
    const items = await AI.genPeerQuestions({ plan: pi.text, pdfB64: pi.pdfs, targets: a.team.peer.targets.filter(t => t.on) });
    return { items, mock: !AI.hasKey() };
  } };

  // ── 과정 평가(차시별 기록) ──
  A.plogGet = { auth: 't', fn: async (p) => {
    const a = await teamAssess(p.aid);
    const logs = await S.listDocs('plog', a.id + ':');
    const m = {}; logs.forEach(l => m[l.sid] = l.sessions);
    return { logs: m, base: D.PARTICIPATION };
  } };
  A.plogSet = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const sid = U.normSid(p.sid), n = Number(p.n);
    if (!a.team.sessions.some(s => s.n === n)) throw U.err('SESSION', '없는 차시입니다.');
    const score = D.clampParticipation(p.score);
    const note = U.text(p.note, 600);
    if (score === 5 && !note.trim()) throw U.err('REASON', '5점(우수)은 근거 메모를 함께 써 주세요.');
    await S.updateDoc('plog', tkey(a.id, U.bi(sid)), d => { d.sessions[n] = { score, note, t: U.now() }; }, () => ({ sid, sessions: {} }));
    return { ok: true, score };
  } };
  // 과정 평가 종합: 새로 쓰지 않고 차시별 기록을 그대로 모아서 보여 줌
  A.processSummary = { auth: 'any', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const sid = u.role === 's' ? u.sid : U.normSid(p.sid);
    if (u.role === 's' && !a.released) throw U.err('NOTYET', '아직 공개되지 않았어요.');
    const lines = await processLines(a, sid);
    const t = await U.teamOf(a.id, sid);
    const rev = [];
    if (t) for (const pg of pagesOf(a.team)) { const r = (t.review || {})[pg.id]; if (r && (sid === t.members.find(m => (t.roles[m] || []).includes(pg.roleId)) || pg.open)) rev.push({ page: pg.title, ok: r.ok, note: r.note }); }
    return { lines, avg: Math.round(avgPart(lines) * 100) / 100, review: rev };
  } };

  // ── 채점(보고서 루브릭·개인 조정) ──
  A.teamGradeSet = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    const rub = a.team.reportRubric;
    const scores = {};
    for (const r of rub) {
      if (p.scores[r.id] == null || p.scores[r.id] === '') continue;
      const v = Number(p.scores[r.id]);
      if (!r.levels.some(l => l.score === v)) throw U.err('BAND', `'${r.name}'에서 줄 수 없는 점수입니다. (가능: ${r.levels.map(l => l.score).join(', ')})`);
      scores[r.id] = v;
    }
    await S.updateDoc('team', tkey(a.id, U.str(p.teamId, 30)), t => {
      const prev = t.grade || { history: [] };
      t.grade = { scores, feedback: U.text(p.feedback, 3000), history: prev.history.concat([{ t: U.now(), scores, by: '교사' }]).slice(-30) };
    });
    return { ok: true };
  } };
  A.teamAdjust = { auth: 't', fn: async (p, u) => {
    const a = await teamAssess(p.aid), sid = U.normSid(p.sid), d = Number(p.delta);
    if (!isFinite(d) || Math.abs(d) > 20) throw U.err('NUM', '조정 값은 ±20 이내입니다.');
    if (d !== 0 && !String(p.reason || '').trim()) throw U.err('REASON', '개인 조정에는 사유가 필요해요.');
    const mine = await U.teamOf(a.id, sid); if (!mine) throw U.err('NOTEAM', '팀이 없는 학생입니다.');
    await S.updateDoc('team', tkey(a.id, mine.id), t => { (t.adj = t.adj || {})[sid] = { delta: d, reason: U.text(p.reason, 200), t: U.now() }; });
    await U.audit(u, 'teamAdjust', sid + ' ' + d);
    return { ok: true };
  } };

  async function teamScores(a) {
    const cfg = a.team, sc = cfg.scoring;
    const [teams, agg, quizAtt, quizGr] = await Promise.all([S.listDocs('team', a.id + ':'), aggregatePeer(a), S.listDocs('attempt', a.id + '_quiz:'), S.listDocs('grade', a.id + '_quiz:')]);
    const qa = await S.getDoc('assess', a.id + '_quiz');
    const pm = {}; agg.rows.forEach(r => pm[r.sid] = r);
    const rubMax = cfg.reportRubric.reduce((x, r) => x + Math.max(...r.levels.map(l => l.score)), 0);
    const rows = [];
    for (const t of teams) for (const sid of t.members) {
      const g = t.grade;
      const raw = g ? Object.values(g.scores).reduce((x, y) => x + y, 0) : null;
      const rep = raw == null ? null : (rubMax === sc.report ? raw : U.round1(rubMax ? raw / rubMax * sc.report : 0));
      const adj = (t.adj || {})[sid] ? t.adj[sid].delta : 0;
      let quiz = null;
      if (qa) { const att = quizAtt.find(x => x.sid === sid), gr = quizGr.find(x => x.sid === sid); if (att && gr) quiz = AS.helpers.scoreOf(qa, att, gr).final; }
      const pe = pm[sid] && pm[sid].score != null ? (agg.maxScore === sc.peer ? pm[sid].score : U.round1(pm[sid].score / agg.maxScore * sc.peer)) : null;
      const lines = await processLines(a, sid), proc = U.round1(avgPart(lines) / D.PARTICIPATION.max * sc.process);
      // 계획서 점수 구성은 팀 보고서 + 동료평가(= 수행평가 만점 100)다. 과정 평가와 이해도 점검은 구성과 별도로 남기고,
      // 개인별로 '못 받은 점수'만큼 전체에서 차감한다. 합계 = 보고서 + 동료 + 개인조정 − 과정 차감 − 이해도 차감
      const procCut = U.round1(Math.max(0, sc.process - proc));
      const quizCut = quiz == null ? 0 : U.round1(Math.max(0, sc.quiz - quiz));
      const parts = { report: rep, peer: pe, adj, process: proc, processCut: procCut, quiz, quizCut };
      const total = U.round1(Math.max(0, (rep || 0) + adj + (pe || 0) - procCut - quizCut));
      rows.push({ sid, teamId: t.id, area: t.area, parts, total, complete: rep != null && quiz != null && pe != null, quizMissing: quiz == null });
    }
    rows.sort((x, y) => x.sid.localeCompare(y.sid));
    const warnings = [];
    if (rubMax !== sc.report) warnings.push('보고서 평가 기준 만점 합(' + rubMax + '점)이 보고서 배점(' + sc.report + '점)과 달라 비례 환산했어요. 계획서의 점수와 다를 수 있으니 기준을 맞춰 주세요.');
    if (agg.maxScore !== sc.peer) warnings.push('동료평가 환산 만점(' + agg.maxScore + '점)이 점수 구성의 동료평가 배점(' + sc.peer + '점)과 달라 비례 환산했어요. 급간 점수가 계획서와 다를 수 있어요.');
    const sumPts = sc.report + sc.peer;
    if (cfg.scoringSource !== 'plan') warnings.push('점수 구성이 평가계획서에서 확인되지 않았어요(' + (cfg.scoringSource === 'manual' ? '직접 고친 값' : '임시 기본값') + '). 점수 구성은 평가계획서 기준이어야 하니 [평가계획서로 점수 구성·평가 기준 만들기]로 확인해 주세요.');
    if (sumPts !== a.settings.points) warnings.push('점수 구성 합계(팀 보고서+동료평가 ' + sumPts + '점)가 수행평가 만점(' + a.settings.points + '점)과 달라요. 과정 평가(' + sc.process + '점)와 이해도 점검(' + sc.quiz + '점)은 이 합계에 넣지 않고 개인별로 못 받은 점수만큼 차감해요.');
    const noQuiz = rows.filter(r => r.quizMissing).length;
    if (noQuiz) warnings.push('이해도 평가를 아직 채점하지 않았거나 응시하지 않은 학생이 ' + noQuiz + '명이에요. 이 학생들은 이해도 차감이 아직 반영되지 않았어요.');
    return { rows, scoring: sc, scoringSource: cfg.scoringSource || 'default', points: a.settings.points, warnings };
  }
  helpers.teamScores = teamScores; helpers.aggregatePeer = aggregatePeer;
  A.teamScores = { auth: 't', fn: async (p) => ({ result: await teamScores(await teamAssess(p.aid)) }) };

  // 학생에게 공개된 팀 프로젝트 결과
  A.tmResult = { auth: 's', fn: async (p, u) => {
    const a = await teamAssess(p.aid);
    if (!a.released) return { released: false };
    const r = await teamScores(a);
    const row = r.rows.find(x => x.sid === u.sid);
    const t = await U.teamOf(a.id, u.sid);
    const lines = await processLines(a, u.sid);
    return { released: true, row, scoring: r.scoring, feedback: t && t.grade ? t.grade.feedback : '', process: lines, avg: Math.round(avgPart(lines) * 100) / 100 };
  } };
};
module.exports.helpers = helpers;
