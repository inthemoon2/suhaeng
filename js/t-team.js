import { h, mount, toast, modal, confirmBox, promptBox, badge, loadingEl, download, csv, clsLabel, fmtDate, fmtTime, safeLink } from './ui.js';
import { rpc } from './api.js';
import { extractForAI, downloadTeamTemplate, readTeamSheet } from './files.js';
import { recCard } from './recorder.js';

const PHASES = [['profile', '① 진로 입력'], ['forming', '② 팀 편성'], ['roles', '③ 역할 선택'], ['running', '④ 프로젝트 진행'], ['closed', '⑤ 종료']];
const saveTeam = async (aid, team) => { await rpc('assessSave', { assess: { id: aid, team } }); };
// 엑셀 양식을 올려 과제(kind 'tasks': 기획 칸+프로젝트 과제) 또는 이해도 문항(kind 'quiz')을 AI 없이 바로 옮긴다
async function importTeamSheet(cfg, kind, done) {
  const f = await new Promise(res => { const i = h('input', { type: 'file', accept: '.xlsx,.xls' }); i.onchange = () => res(i.files[0]); i.click(); });
  if (!f) return;
  try {
    const r = await readTeamSheet(f, cfg);
    const n = Object.values(r.tasks).reduce((m, x) => m + x.length, 0), qn = Object.values(r.quiz).reduce((m, x) => m + x.length, 0);
    const what = kind === 'quiz' ? (qn ? '이해도 문항 ' + qn + '개' : '')
      : [r.planFields ? '기획 칸 ' + r.planFields.length + '개' : '', n ? '프로젝트 과제 ' + n + '개' : ''].filter(Boolean).join(', ');
    if (!what) throw new Error(kind === 'quiz' ? '엑셀의 "이해도 문항" 시트에 옮길 문제가 없어요.' : '엑셀의 "과제" 시트에 옮길 문제가 없어요.');
    if (!(await confirmBox('엑셀의 ' + what + '로 바꿀까요?\n파일에 있는 역할만 바뀌어요.' + (kind === 'tasks' ? ' 학생이 이미 작성한 칸은 순서대로 연결돼요.' : '') + (r.warns.length ? '\n\n확인 필요: ' + r.warns.slice(0, 4).join(' / ') : ''), '바꾸기', 'danger'))) return;
    if (kind === 'tasks' && r.planFields) cfg.planFields = r.planFields;
    for (const id of Object.keys(kind === 'quiz' ? r.quiz : r.tasks)) {
      const rt = cfg.roleTasks[id] = cfg.roleTasks[id] || { tasks: [], quiz: [] };
      if (kind === 'quiz') rt.quiz = r.quiz[id]; else rt.tasks = r.tasks[id];
    }
    done(); toast('엑셀 내용을 옮겼어요. 확인한 뒤 저장 버튼을 눌러 주세요.', 'ok', 9000);
  } catch (e) { toast(e.message, 'bad', 9000); }
}
const sheetCard = (title, desc, cfg, kind, done) => h('div', { class: 'card' }, h('b', null, title), h('p', { class: 'muted small' }, desc),
  h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => downloadTeamTemplate(cfg).catch(e => toast(e.message, 'bad')) }, '📥 문제 엑셀 양식'), h('button', { class: 'btn hot', onclick: () => importTeamSheet(cfg, kind, done) }, '📤 엑셀로 바로 만들기')));
const F = (label, el, hint) => h('div', null, h('label', { class: 'lbl' }, label), el, hint ? h('div', { class: 'muted small' }, hint) : null);

export async function teamTab(tab, data, aid) {
  const holder = h('div');
  const draw = async () => {
    mount(holder, loadingEl());
    try {
      const d = await rpc('assessGet', { aid });
      const fn = { team: tTeams, tasks: tTasks, quizq: tQuizQ, sessions: tSessions, present: tPresent, peer: tPeer, score: tScore }[tab];
      mount(holder, await fn(d.assess, aid, draw));
    } catch (e) { mount(holder, h('div', { class: 'card' }, h('p', { class: 'bad' }, e.message))); }
  };
  await draw();
  return holder;
}

// ═════════ 팀·역할 ═════════
async function tTeams(a, aid, redraw) {
  const ov = await rpc('teamOverview', { aid });
  const cfg = ov.cfg;
  const classes = [...new Set(ov.students.map(s => s.cls))].sort();
  let cls = classes[0] || '';
  const maxSize = h('input', { class: 'input', type: 'number', min: 2, max: 8, value: cfg.maxSize, style: { width: '90px' } });
  const teamCount = h('input', { class: 'input', type: 'number', min: 1, max: 15, value: cfg.teamCount, style: { width: '90px' } });
  const maxRoles = h('input', { class: 'input', type: 'number', min: 1, max: 3, value: cfg.maxRolesPerStudent || 2, style: { width: '90px' } });
  const maxPer = h('input', { class: 'input', type: 'number', min: 1, max: 5, value: cfg.maxPerRole || 2, style: { width: '90px' } });
  const topic = h('input', { class: 'input', value: a.title || '', placeholder: '예) 우리 지역 쓰레기 문제를 데이터로 해결하기', 'aria-label': '프로젝트 주제' });
  const roles = JSON.parse(JSON.stringify(cfg.roles));
  roles.forEach(r => { r._orig = r.name; });
  // 역할별 저장 상태: 마지막으로 저장한 내용(_saved)과 지금 내용을 비교해 '저장 전 수정'을 알려 준다. _saved가 없으면 새 역할(저장 전).
  const snap = r => JSON.stringify({ name: r.name || '', desc: r.desc || '', guide: r.guide || '', tguide: r.tguide || '', leader: !!r.leader });
  const isDirty = r => r._saved === undefined || snap(r) !== r._saved;
  roles.forEach(r => { r._saved = snap(r); });
  const rolesBox = h('div'), sumBox = h('div');
  async function saveAllRoles(btn) {   // 수정한 역할(새 역할 포함)과 팀 규칙을 한 번에 저장
    const bad = roles.find(r => !String(r.name || '').trim());
    if (bad) return toast('이름이 비어 있는 역할이 있어요. 이름을 적거나 삭제해 주세요.', 'bad');
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      await saveTeam(aid, { maxSize: Number(maxSize.value), teamCount: Number(teamCount.value), maxRolesPerStudent: Number(maxRoles.value), maxPerRole: Number(maxPer.value), roles });
      toast('💾 모든 역할과 팀 규칙을 한 번에 저장했어요', 'ok'); redraw();
    } catch (e) { toast(e.message, 'bad', 9000); if (btn) { btn.disabled = false; btn.textContent = '💾 변경한 역할 모두 한번에 저장'; } }
  }
  const drawSum = () => { const n = roles.filter(isDirty).length; mount(sumBox, n ? h('div', { class: 'note warn', style: { margin: '8px 0', position: 'sticky', top: '8px', zIndex: 5 } }, h('div', { class: 'row sp' }, h('span', null, '✎ 저장 전 수정이 있는 역할이 ' + n + '개 있어요. 저장하지 않고 이 화면을 벗어나면 사라져요.'), h('button', { class: 'btn primary', onclick: ev => saveAllRoles(ev.target) }, '💾 변경한 역할 모두 한번에 저장'))) : h('p', { class: 'small ok' }, '✔ 모든 역할이 저장돼 있어요.')); };
  // 조장은 한 명만 가능: 서버가 정한 조장 상태를 다른 역할의 저장 기준에도 반영(저장 전 수정 중인 내용은 건드리지 않는다)
  function applyLeaders(leaders, except) {
    roles.forEach(q => {
      if (q === except || !(q.id in leaders) || q._saved === undefined) return;
      const wasDirty = snap(q) !== q._saved, o = JSON.parse(q._saved); o.leader = leaders[q.id]; q._saved = JSON.stringify(o);
      if (!wasDirty) q.leader = leaders[q.id];
    });
  }
  async function saveOne(r, btn) {
    if (!r.name.trim()) return toast('역할 이름을 적어 주세요.', 'bad');
    btn.disabled = true; btn.textContent = '저장 중…';
    try {
      const x = await rpc('teamRoleSave', { aid, role: { id: r.id, name: r.name, desc: r.desc, guide: r.guide, tguide: r.tguide || '', leader: !!r.leader } });
      Object.assign(r, { id: x.role.id, name: x.role.name, desc: x.role.desc, guide: x.role.guide, tguide: x.role.tguide, leader: x.role.leader });
      r._saved = snap(r); r._orig = r.name; applyLeaders(x.leaders, r);
      toast("💾 '" + r.name + "' 역할을 저장했어요", 'ok');
    } catch (e) { toast(e.message, 'bad', 9000); }
    drawRoles();
  }
  async function undoRole(r) {
    if (!(await confirmBox("'" + (r.name || '새 역할') + "' 역할의 수정 내용을 버리고 마지막 저장 상태로 되돌릴까요?", '되돌리기', 'danger'))) return;
    Object.assign(r, JSON.parse(r._saved)); r._orig = r.name; drawRoles();
  }
  async function removeRole(r) {
    const unsaved = r._saved === undefined;
    if (!(await confirmBox("'" + (r.name || '새 역할') + "' 역할을 지울까요?" + (unsaved ? '' : '\n저장된 역할이라 바로 지워져요. 이미 학생이 고른 역할이면 지워지지 않아요.'), '지우기', 'danger'))) return;
    if (!unsaved) {
      try { const x = await rpc('teamRoleDelete', { aid, id: r.id }); applyLeaders(x.leaders, null); }
      catch (e) { return toast(e.message, 'bad', 10000); }
    }
    roles.splice(roles.indexOf(r), 1);
    if (roles.length && !roles.some(q => q.leader)) roles[0].leader = true;
    drawRoles(); toast('역할을 지웠어요', 'ok');
  }
  async function aiGuide(r, btn) {   // 역할 이름에 맞게 안내(학생용·교사용) 다시 쓰기
    if (!r.name.trim()) return toast('역할 이름을 먼저 적어 주세요.', 'bad');
    if ((r.guide || r.tguide) && !(await confirmBox("'" + r.name + "' 역할의 설명·안내를 AI가 새로 쓴 내용으로 바꿀까요?", '바꾸기', 'danger'))) return;
    btn.disabled = true; btn.textContent = '✨ 만드는 중…';
    try { const x = await rpc('teamRoleGuide', { aid, name: r.name, desc: r.desc, topic: topic.value }); Object.assign(r, { desc: x.role.desc, guide: x.role.guide, tguide: x.role.tguide, _orig: r.name }); toast(x.mock ? '모의 AI로 만들었어요(Claude 키를 넣으면 주제에 더 정확해요). 확인 후 저장하세요.' : '역할 안내를 만들었어요. 확인 후 저장하세요.', 'ok'); }
    catch (e) { toast(e.message, 'bad'); }
    drawRoles();
  }
  async function suggestRoles(btn) {   // 프로젝트 주제를 파악해 역할 구성 제안: 마음에 드는 것만 가져오거나 요청을 적어 다시 추천받는다
    btn.disabled = true; btn.textContent = '✨ 주제를 분석하는 중…';
    try {
      let hint = '', x = await rpc('teamSuggestRoles', { aid, topic: topic.value });
      for (;;) {
        const picked = new Set(x.roles.map((_, i) => i));
        const hintIn = h('input', { class: 'input', value: hint, placeholder: '예) 역할을 6개로 / 발표 담당을 따로 / 데이터 분석 중심으로' });
        const list = x.roles.map((r, i) => h('div', { class: 'card', style: { marginBottom: '8px' } },
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: true, onchange: e => { if (e.target.checked) picked.add(i); else picked.delete(i); } }), h('b', null, r.name), r.leader ? badge('조장', 'warn') : null),
          h('p', { class: 'muted small' }, r.desc), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: 0 } }, r.guide)));
        const pick = await modal({ title: '🧭 이 프로젝트에 맞는 역할 구성 제안', wide: true, dismissable: false, body: [
          x.mock ? h('div', { class: 'note warn' }, '모의 AI 예시예요. Claude 키를 넣으면 계획서 내용에 맞게 만들어져요.') : null,
          h('div', { class: 'note' }, '📌 사회문제 정의는 팀원 모두가 함께 하는 활동(기획 페이지)이라 역할로 만들지 않아요. 데이터 수집과 전처리는 한 역할로 묶어서 추천돼요.'),
          h('p', { class: 'muted small' }, '마음에 드는 역할만 체크해서 가져오세요. 가져온 뒤에도 역할마다 고치고 하나씩 저장할 수 있어요. 마음에 들지 않으면 요청을 적고 다시 추천받으세요.'),
          list, F('다시 추천받을 때 요청 (선택)', hintIn)],
          actions: [{ label: '취소', value: null }, { label: '🔄 다시 추천', value: 'again' }, { label: '체크한 역할을 추가', value: 'add' }, { label: '체크한 역할로 전체 교체', kind: 'primary', value: 'replace' }] });
        hint = hintIn.value;
        if (pick === 'again') { btn.textContent = '🔄 다시 추천받는 중…'; x = await rpc('teamSuggestRoles', { aid, topic: topic.value, hint }); continue; }
        if (!pick) break;
        const chosen = x.roles.filter((_, i) => picked.has(i));
        if (!chosen.length) { toast('가져올 역할을 하나 이상 체크해 주세요.', 'bad'); continue; }
        const mk = (r, leader) => ({ id: 'r' + Math.random().toString(36).slice(2, 7), name: r.name, desc: r.desc, guide: r.guide, tguide: r.tguide || '', leader, _orig: r.name });
        if (pick === 'replace') {
          if (roles.length && !(await confirmBox('현재 역할 ' + roles.length + '개가 체크한 역할로 바뀌어요. 아래 [전체 저장]을 눌러야 확정돼요. 계속할까요?', '교체하기', 'danger'))) continue;
          const lead = chosen.findIndex(r => r.leader);
          roles.length = 0; chosen.forEach((r, i) => roles.push(mk(r, i === (lead >= 0 ? lead : 0))));
          toast('역할을 바꿨어요. 각 역할을 고친 뒤 [전체 저장]으로 확정하세요.', 'ok');
        } else {
          const room = 10 - roles.length; if (room <= 0) { toast('역할은 최대 10개예요. 먼저 지워 주세요.', 'bad'); continue; }
          const add = chosen.slice(0, room), hasLead = roles.some(q => q.leader);
          add.forEach((r, i) => roles.push(mk(r, !hasLead && i === 0)));
          toast(add.length + '개 역할을 추가했어요(저장 전). 각 역할 카드에서 [💾 이 역할 저장]을 눌러 주세요.' + (add.length < chosen.length ? ' (최대 10개라 일부만 추가)' : ''), 'ok');
        }
        drawRoles(); break;
      }
    } catch (e) { toast(e.message, 'bad'); }
    btn.disabled = false; btn.textContent = '✨ 주제에 맞는 역할 추천받기';
  }
  function drawRoles() {
    mount(rolesBox, roles.map((r, i) => {
      const stat = h('span'), warn = h('div');
      const gbtn = h('button', { class: 'btn sm', onclick: ev => aiGuide(r, ev.target) }, '✨ 이 역할 이름에 맞게 안내 쓰기');
      const saveBtn = h('button', { class: 'btn sm', title: '이 역할만 따로 저장해요. 한 번에 저장하려면 위쪽·아래쪽의 [변경한 역할 모두 한번에 저장]을 누르세요', onclick: ev => saveOne(r, ev.target) }, '이 역할만 저장');
      const undoBtn = h('button', { class: 'btn sm', onclick: () => undoRole(r) }, '↩ 되돌리기');
      const card = h('div', { class: 'card', style: { marginBottom: '10px' } });
      const refresh = () => {
        const d = isDirty(r), renamed = r._orig != null && r.name !== r._orig;
        mount(stat, d ? badge(r._saved === undefined ? '🆕 새 역할 · 저장 전' : '✎ 수정됨 · 저장 전', 'warn') : badge('✔ 저장됨', 'ok'));
        saveBtn.disabled = !d; undoBtn.style.display = d && r._saved !== undefined ? '' : 'none';
        gbtn.className = 'btn sm' + (renamed ? ' hot' : '');
        card.style.boxShadow = d ? 'inset 5px 0 0 var(--gold, #cba258)' : ''; card.style.borderColor = renamed ? 'var(--c1)' : '';
        mount(warn, renamed ? h('div', { class: 'note warn', style: { margin: '6px 0' } }, "⚠ 역할 이름이 '" + r._orig + "' → '" + r.name + "'(으)로 바뀌었어요. 설명·안내도 새 이름에 맞게 바꿔야 학생이 헷갈리지 않아요. 아래 [✨ 이 역할 이름에 맞게 안내 쓰기]를 눌러 보세요.") : null);
        drawSum();
      };
      const bind = k => e => { r[k] = e.target.value; refresh(); };
      mount(card,
        h('div', { class: 'row sp' }, h('div', { class: 'row' }, h('b', null, '역할 ' + (i + 1)), stat),
          h('div', { class: 'row' }, undoBtn, saveBtn, h('button', { class: 'btn sm danger', onclick: () => removeRole(r) }, '삭제'))),
        h('div', { class: 'grid g2' }, F('역할 이름', h('input', { class: 'input', value: r.name, onInput: bind('name') })), F('한 줄 설명', h('input', { class: 'input', value: r.desc, onInput: bind('desc') }))),
        warn,
        F('역할 안내(학생이 사전에 읽고, 이 역할의 활동지 맨 위에도 보여요)', h('textarea', { rows: 3, onInput: bind('guide') }, r.guide)),
        F('🧑‍🏫 교사용 가이드 (학생에게는 보이지 않아요)', h('textarea', { rows: 3, placeholder: '이 역할에서 기대할 결과물, 활동지·이해도 평가 문항 구성 팁, 평가 관점 등', onInput: bind('tguide') }, r.tguide || '')),
        h('div', { class: 'row' }, h('label', { class: 'chk' }, h('input', { type: 'radio', name: 'leader', checked: !!r.leader, onchange: () => { roles.forEach(x => { x.leader = x === r; }); drawRoles(); } }), '조장(점검·수정·제출 권한)'), gbtn));
      refresh();
      return card;
    }),
      h('button', { class: 'btn sm', onclick: () => { if (roles.length >= 10) return toast('역할은 최대 10개예요.', 'bad'); roles.push({ id: 'r' + Math.random().toString(36).slice(2, 7), name: '새 역할', desc: '', guide: '', tguide: '', leader: !roles.some(q => q.leader), _orig: '새 역할' }); drawRoles(); } }, '+ 역할 추가'));
    drawSum();
  }
  drawRoles();
  const board = h('div');
  function drawBoard() {
    const myTeams = ov.teams.filter(t => t.cls === cls);
    const un = ov.students.filter(s => s.cls === cls && !s.inTeam);
    const roleOpts = r => h('option', { value: r.id }, r.name.replace(/\(.*\)/, ''));
    // ✍ 진로·희망 역할을 입력한 학생 / 아직 입력하지 않은 학생
    const clsStud = ov.students.filter(s => s.cls === cls);
    const done = clsStud.filter(s => s.profile), todo = clsStud.filter(s => !s.profile);
    const roleNames = s => ((s.profile && s.profile.roles) || []).map(id => (cfg.roles.find(r => r.id === id) || {}).name).filter(Boolean).map(n => n.replace(/\(.*\)/, '')).join(', ');
    const statusCard = h('div', { class: 'card', style: { marginTop: '12px' } },
      h('div', { class: 'row sp' }, h('b', null, '✍ 진로·희망 역할 입력 현황'), h('span', { class: 'row' }, badge('입력 완료 ' + done.length + '명', 'ok'), badge('미입력 ' + todo.length + '명', todo.length ? 'warn' : ''))),
      todo.length ? h('div', { class: 'note warn', style: { margin: '8px 0' } }, '아직 입력하지 않은 학생이 있어요. 이 상태로 자동 편성하면 미입력 학생은 진로 정보 없이(분야 "미입력") 묶여요.') : (clsStud.length ? h('div', { class: 'note ok', style: { margin: '8px 0' } }, '✔ 우리 반 모두가 입력했어요. 팀을 편성해도 좋아요.') : null),
      h('div', { class: 'grid g2' },
        h('div', null, h('h4', { style: { margin: '6px 0' } }, '✅ 입력 완료 (' + done.length + ')'),
          done.length ? done.map(s => h('div', { class: 'row small', style: { margin: '3px 0' } }, h('span', { class: 'member' }, s.sid), h('span', { class: 'grow' }, s.profile.field + ' / ' + s.profile.major), roleNames(s) ? h('span', { class: 'muted' }, '희망: ' + roleNames(s)) : badge('희망 역할 없음', 'warn'), s.inTeam ? badge('팀 있음', 'info') : null)) : h('p', { class: 'muted small' }, '아직 없어요.')),
        h('div', null, h('div', { class: 'row sp' }, h('h4', { style: { margin: '6px 0' } }, '⏳ 아직 입력 안 함 (' + todo.length + ')'), todo.length ? h('button', { class: 'btn sm', title: '미입력 학번을 복사해 알림 메시지에 붙여 넣을 수 있어요', onclick: async () => { try { await navigator.clipboard.writeText(todo.map(s => s.sid).join(', ')); toast('미입력 학번 ' + todo.length + '개를 복사했어요', 'ok'); } catch (e) { toast('복사하지 못했어요', 'bad'); } } }, '학번 복사') : null),
          todo.length ? h('div', null, todo.map(s => h('span', { class: 'member', style: { background: 'var(--warn-bg, #fff3d6)' } }, s.sid, s.inTeam ? ' · 팀 있음' : ''))) : h('p', { class: 'muted small' }, '모두 입력했어요 🎉'))));
    mount(board,
      h('div', { class: 'row' }, h('b', null, '반 선택'), h('select', { onchange: e => { cls = e.target.value; drawBoard(); } }, classes.map(c => h('option', { value: c, selected: c === cls }, clsLabel(c)))),
        h('button', { class: 'btn hot', onclick: autoForm }, '🤖 진로·학과 분석으로 팀 자동 편성'), h('button', { class: 'btn sm', onclick: async () => { await rpc('teamEdit', { aid, op: 'add', cls, area: '새 팀' }); redraw(); } }, '+ 빈 팀')),
      statusCard,
      h('div', { class: 'grid g2', style: { marginTop: '12px' } }, myTeams.map(t => h('div', { class: 'card team-card' },
        h('div', { class: 'row sp' }, h('input', { class: 'input', style: { fontWeight: 800 }, value: t.area, onchange: async e => { await rpc('teamEdit', { aid, op: 'area', teamId: t.id, area: e.target.value }); toast('영역 이름 저장', 'ok'); } }), badge(t.members.length + '/' + cfg.maxSize + '명', t.members.length > cfg.maxSize ? 'bad' : '')),
        ['roles', 'running'].includes(ov.phase) && t.members.length ? h('div', { class: 'small', style: { margin: '4px 0' } }, t.open ? badge('🚀 프로젝트 열림', 'ok') : badge('⏳ 역할 선택 중 (' + t.members.filter(m => ((t.roles || {})[m] || []).length).length + '/' + t.members.length + '명)', 'warn')) : null,
        t.members.map(m => {
          const prof = ov.students.find(s => s.sid === m).profile;
          return h('div', { class: 'row', style: { margin: '6px 0' } }, h('span', { class: 'member' }, m), h('span', { class: 'muted small grow' }, prof ? prof.field + ' / ' + prof.major + ((prof.roles || []).length ? ' · 희망 ' + prof.roles.map(id => (cfg.roles.find(r => r.id === id) || {}).name).filter(Boolean).join(', ') : '') : '진로 미입력'),
            ...Array.from({ length: cfg.maxRolesPerStudent || 2 }, (_, k) => h('select', { title: '역할 ' + (k + 1), class: 'sm', onchange: async e => { const cur = [...(t.roles[m] || [])]; if (e.target.value) cur[k] = e.target.value; else cur.splice(k, 1); const ids = [...new Set(cur.filter(Boolean))]; try { await rpc('teamEdit', { aid, op: 'roles', sid: m, roleIds: ids }); t.roles[m] = ids; toast('역할 지정', 'ok'); drawBoard(); } catch (er) { toast(er.message, 'bad'); drawBoard(); } } }, h('option', { value: '' }, k === 0 ? '역할 없음' : '역할 2 없음'), cfg.roles.map(r => h('option', { value: r.id, selected: (t.roles[m] || [])[k] === r.id }, r.name.replace(/\(.*\)/, ''))))),
            h('select', { title: '다른 팀으로 이동', onchange: async e => { if (!e.target.value) return; try { await rpc('teamMove', { aid, sid: m, toTeam: e.target.value === '__none' ? null : e.target.value }); redraw(); } catch (er) { if (/최대 인원/.test(er.message) && await confirmBox(er.message, '강제 이동', 'danger')) { await rpc('teamMove', { aid, sid: m, toTeam: e.target.value, force: true }); redraw(); } else toast(er.message, 'bad'); } } }, h('option', { value: '' }, '이동…'), ov.teams.filter(x => x.cls === cls && x.id !== t.id).map(x => h('option', { value: x.id }, x.area + ' (' + x.members.length + ')')), h('option', { value: '__none' }, '팀 없음')));
        }),
        t.members.length === 0 ? h('button', { class: 'btn sm danger', onclick: async () => { await rpc('teamEdit', { aid, op: 'remove', teamId: t.id }); redraw(); } }, '빈 팀 지우기') : null,
        ['running', 'closed'].includes(ov.phase) ? h('div', { class: 'row small muted' }, '진행률 ' + Math.round(t.progress * 100) + '%', t.submittedAt ? badge('제출 ' + fmtDate(t.submittedAt), 'ok') : badge('작성 중'), t.submittedAt ? h('button', { class: 'btn sm', onclick: async () => { await rpc('teamEdit', { aid, op: 'unlock', teamId: t.id }); toast('제출을 풀었어요', 'ok'); redraw(); } }, '제출 풀기') : null) : null))),
      un.length ? h('div', { class: 'card', style: { marginTop: '12px' } }, h('b', null, '팀이 없는 학생 (' + un.length + ')'), h('div', null, un.map(s => h('span', { class: 'member' }, s.sid, ' ', h('select', { onchange: async e => { if (e.target.value) { try { await rpc('teamMove', { aid, sid: s.sid, toTeam: e.target.value }); redraw(); } catch (er) { toast(er.message, 'bad'); } } } }, h('option', { value: '' }, '배정…'), myTeams.map(x => h('option', { value: x.id }, x.area))))))) : null);
  }
  async function autoForm() {
    const miss = ov.students.filter(s => s.cls === cls && !s.profile).length;
    if (miss && !(await confirmBox('아직 진로를 입력하지 않은 학생이 ' + miss + '명 있어요.\n이대로 편성하면 그 학생들은 진로 정보 없이 묶여요. 그래도 편성할까요?', '그대로 편성', 'danger'))) return;
    if (ov.teams.some(t => t.cls === cls) && !(await confirmBox('이 반의 기존 팀 구성을 지우고 새로 편성할까요? (수동 이동 내용이 사라져요)', '새로 편성', 'danger'))) return;
    toast('🤖 진로 분야를 분석하는 중…');
    try { const r = await rpc('teamAutoForm', { aid, cls, maxSize: Number(maxSize.value), teamCount: Number(teamCount.value) }); toast(r.teams.length + '개 팀을 만들었어요' + (r.mock ? ' (모의 분석: 분야 키워드 기준)' : ''), 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); }
  }
  drawBoard();
  async function setPhase(p, force) {
    try { const r = await rpc('teamPhase', { aid, phase: p, force }); if (r.needForce) { if (await confirmBox('확인할 내용이 있어요:\n• ' + r.warns.join('\n• ') + '\n\n그래도 시작할까요?', '그대로 진행', 'danger')) return setPhase(p, true); return; } toast('단계를 바꿨어요: ' + PHASES.find(x => x[0] === p)[1], 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); }
  }
  return h('div', null,
    h('div', { class: 'card' }, h('div', { class: 'row sp' }, h('div', null, h('b', null, '🆕 실사용 팀 프로젝트 새로 만들기'), h('p', { class: 'muted small', style: { margin: '4px 0 0' } }, '지금 설정(역할·활동 문항·점수 구성·평가 기준·차시)만 복사해, 학생·팀·진로 기록이 하나도 없는 새 팀 프로젝트를 만들어요. 학생이 진로를 입력하고 팀과 역할을 고르는 단계부터 시작하고, 비공개 초안으로 만들어져요. 지금 이 테스트용 페이지는 그대로 남아요.')),
      h('button', { class: 'btn hot', onclick: async () => { if (!(await confirmBox('이 팀 프로젝트의 설정을 복사해, 진로 입력부터 시작하는 새 팀 프로젝트를 만들까요?\n(학생·팀·평가 기록은 복사되지 않고, 현재 페이지는 그대로 남아요)', '새로 만들기'))) return; try { const r = await rpc('teamCloneBlank', { aid }); toast('만들었어요: ' + r.assess.title + ' (비공개 초안)', 'ok'); location.hash = '#/a/' + r.assess.id + '/team'; } catch (e) { toast(e.message, 'bad'); } } }, '🆕 실사용용 새로 만들기'))),
    h('div', { class: 'card' }, h('h3', null, '진행 단계'), h('div', { class: 'row' }, PHASES.map(([k, l]) => h('button', { class: 'btn ' + (ov.phase === k ? 'primary' : ''), onclick: () => ov.phase !== k && setPhase(k) }, l))),
      h('p', { class: 'muted small' }, '① 학생이 진로 입력 → ② 팀 편성(반 전체가 볼 수 있음) → ③ 역할 안내 읽고 선택 → ④ 시작하면 팀끼리만 볼 수 있고 기획 페이지가 열려요. ※ 역할 선택 단계에서도 팀원 모두가 역할을 정한 팀은 자동으로 기획 페이지가 열려요(아래 팀 편성의 "열림" 표시).')),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '팀 규칙 · 역할'),
      h('div', { class: 'row' }, F('팀 최대 인원', maxSize), F('반별 팀 수(권장 6~7)', teamCount), F('한 명이 맡을 수 있는 역할 수', maxRoles, '기본 2개'), F('한 역할을 맡을 수 있는 인원', maxPer, '기본 2명')),
      h('div', { class: 'note', style: { margin: '10px 0' } }, h('b', null, '🧭 프로젝트 주제에 맞는 역할 구성'), h('p', { class: 'muted small' }, '프로젝트 주제를 적고 [역할 추천받기]를 누르면, 주제와 평가계획서를 바탕으로 이 프로젝트에 맞는 역할·학생 안내·교사 가이드를 만들어 드려요. 역할 이름을 직접 바꾸면 그 이름에 맞게 안내를 다시 쓰라고 알려 드려요.'), h('div', { class: 'row' }, h('div', { class: 'grow' }, topic), h('button', { class: 'btn hot', onclick: ev => suggestRoles(ev.target) }, '✨ 주제에 맞는 역할 추천받기'), h('button', { class: 'btn', title: '사회문제 정의 역할은 빼고(팀 공동 활동), 데이터 수집·전처리 역할은 하나로 합쳐요', onclick: () => tidyRolesFlow(aid, redraw) }, '🧹 공동 활동·중복 역할 정리')), h('p', { class: 'muted small', style: { marginTop: '6px' } }, '※ 사회문제 정의는 팀원 모두가 함께 하는 활동(기획 페이지)이에요. 특정 학생의 역할로 두지 않고, 데이터 수집과 전처리는 한 역할로 묶어요.')),
      sumBox, rolesBox, h('button', { class: 'btn primary', style: { marginTop: '10px' }, onclick: ev => saveAllRoles(ev.target) }, '💾 변경한 역할 모두 한번에 저장 (팀 규칙 포함)')),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '팀 편성 (영역 이름 수정 · 팀원 이동 가능)'), board));
}

// ═════════ 프로젝트 과제(활동 문항) ═════════
async function tTasks(a, aid, redraw) {
  const cfg = JSON.parse(JSON.stringify(a.team));
  let mode = cfg.genMode;
  const sheetRoles = () => cfg.roles.filter(r => !r.leader);   // 조장(프로젝트 매니저)은 별도 활동지가 없어요
  const box = h('div'), ovBox = h('div');
  const savedRT = JSON.parse(JSON.stringify(a.team.roleTasks || {}));     // 마지막으로 저장된 문항(역할별 저장·"저장 전" 표시 기준)
  const sameRT = id => JSON.stringify(cfg.roleTasks[id] || { tasks: [], quiz: [] }) === JSON.stringify(savedRT[id] || { tasks: [], quiz: [] });
  // 생성된 문항 한눈에 보기: 역할별 문항 수·상태, 펼치면 문항 전체, 학생 화면 미리보기
  function drawOverview() {
    const rows = sheetRoles().map(r => {
      const rt = cfg.roleTasks[r.id] || { tasks: [], quiz: [] };
      const st = !rt.tasks.length ? badge('⚠ 프로젝트 과제 없음', 'bad') : !sameRT(r.id) ? badge('✎ 수정됨 · 저장 전', 'warn') : badge('✔ 저장됨', 'ok');
      return h('details', { class: 'card', style: { marginBottom: '6px', padding: '8px 12px' } },
        h('summary', { style: { cursor: 'pointer' } }, h('b', null, r.name), ' ', st, ' ', h('span', { class: 'muted small' }, '프로젝트 과제 ' + rt.tasks.length + '개')),
        h('div', { style: { margin: '8px 0' } }, h('b', null, '📝 학생이 수행할 프로젝트 과제'), rt.tasks.length ? h('ol', null, rt.tasks.map(t => h('li', null, t.prompt || h('span', { class: 'muted' }, '(빈 문항)'), t.hint ? h('div', { class: 'muted small' }, '산출물·작성 방법: ' + t.hint) : null))) : h('p', { class: 'muted small' }, '아직 없어요. 아래에서 AI로 만들거나 직접 추가하세요.'),
          h('button', { class: 'btn sm', onclick: () => { const el = document.getElementById('rolecard-' + r.id); el && el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, '✏️ 이 역할 문항 고치러 가기')));
    });
    const none = sheetRoles().filter(r => !(cfg.roleTasks[r.id] || { tasks: [] }).tasks.length).length;
    mount(ovBox, h('div', { class: 'card', style: { marginBottom: '14px' } }, h('div', { class: 'row sp' }, h('h3', null, '📋 생성된 프로젝트 과제 한눈에 보기'),
      h('button', { class: 'btn', onclick: previewStudent }, '👀 학생이 보는 활동지 미리보기')),
      none ? h('div', { class: 'note bad' }, '⚠ 프로젝트 과제가 없는 역할이 ' + none + '개예요. 과제가 없으면 학생의 해당 활동지 페이지가 비어 있어요. 아래에서 만들어 주세요.') : h('div', { class: 'note ok' }, '✔ 모든 역할에 프로젝트 과제가 있어요.'),
      rows));
  }
  // 👀 학생이 보는 화면 미리보기: 진로·역할 선택 → 기획 → 내 역할 활동지 → 이해도 문항 (저장 전 수정도 반영, 읽기만)
  function previewStudent() {
    let cur = 'setup'; const box = h('div'), tabsEl = h('div', { class: 'page-tabs', role: 'tablist' });
    const roles = sheetRoles();
    const tabList = () => [['setup', '🧭 진로·역할 선택'], ['plan', '📝 기획 (모두)'], ...roles.map(r => [r.id, '✏️ ' + r.name.replace(/\(.*\)/, '')]), ['quiz', '🧠 이해도 문항']];
    const noteDis = (t, withFile) => [attachGuess(t) ? badge('📷 사진·PDF 칸', 'info') : null, t.dataFile ? badge('📎 CSV·엑셀 칸', 'info') : null];
    const view = id => {
      if (id === 'setup') return h('div', null,
        h('div', { class: 'card' }, h('h3', null, '🧭 나의 진로를 알려 주세요'), h('label', { class: 'lbl' }, '진로 분야'), h('input', { class: 'input', disabled: true, placeholder: '예) 의료·보건, 컴퓨터·AI' }), h('label', { class: 'lbl' }, '희망 학과'), h('input', { class: 'input', disabled: true, placeholder: '예) 간호학과' }),
          h('h4', { style: { marginTop: '12px' } }, '🎭 하고 싶은 역할 (최대 ' + (cfg.maxRolesPerStudent || 2) + '개)'),
          h('div', { class: 'grid g3' }, cfg.roles.map(r => h('div', { class: 'role-card' }, h('b', null, r.name, r.leader ? ' (조장)' : ''), h('div', { class: 'muted small' }, r.desc)))),
          h('p', { class: 'muted small' }, '학생은 이 화면에서 진로·희망 역할을 저장하고, 팀이 편성되면 역할을 확인·선택한 뒤 자기 활동지로 바로 이동해요.')),
        h('div', { class: 'card', style: { marginTop: '8px' } }, h('b', null, '🎭 역할 안내'), cfg.roles.map(r => h('details', null, h('summary', null, r.name), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, r.guide || r.desc || '(안내 없음)')))));
      if (id === 'plan') return h('div', { class: 'card' }, h('b', null, '📝 프로젝트 기획 (모든 팀원이 함께 써요)'), cfg.planFields.length ? cfg.planFields.map((f, i) => h('div', { class: 'q' }, h('div', null, (i + 1) + '. ' + f.label), f.hint ? h('div', { class: 'muted small' }, f.hint) : null, h('textarea', { rows: 2, disabled: true }), noteDis(f))) : h('p', { class: 'muted small' }, '기획 칸이 없어요.'));
      if (id === 'quiz') return h('div', null, roles.map(r => { const q = (cfg.roleTasks[r.id] || {}).quiz || []; return h('div', { class: 'card', style: { marginBottom: '8px' } }, h('b', null, r.name + ' 이해도 문항'), q.length ? q.map((x, i) => h('div', { class: 'q' }, h('div', null, (i + 1) + '. ' + (x.prompt || '(빈 문항)')), h('textarea', { rows: 2, disabled: true }))) : h('p', { class: 'muted small' }, '이해도 문항이 아직 없어요.')); }));
      const r = roles.find(x => x.id === id), rt = cfg.roleTasks[id] || { tasks: [] };
      return h('div', { class: 'card' }, h('h3', null, r.name + ' 활동지'), r.desc ? h('p', { class: 'muted' }, r.desc) : null, r.guide ? h('details', { class: 'note', open: true }, h('summary', null, '🧭 ' + r.name + ' 역할 안내'), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, r.guide)) : null,
        rt.tasks.length ? rt.tasks.map((t, i) => h('div', { class: 'q' + (t.leaderOnly ? ' lead-q' : '') }, h('div', null, (i + 1) + '. ' + t.prompt), t.hint ? h('div', { class: 'muted small' }, t.hint) : null, h('textarea', { rows: 2, disabled: true }), noteDis(t)))
          : h('p', { class: 'bad small' }, '문항이 아직 없어요 → 학생에게 "준비되지 않았어요" 안내가 나와요.'));
    };
    const draw = () => { mount(tabsEl, tabList().map(([id, l]) => h('button', { class: 'page-tab' + (id === cur ? ' on' : ''), role: 'tab', onclick: () => { cur = id; draw(); } }, l))); mount(box, view(cur)); };
    draw();
    modal({ title: '👀 학생이 보는 화면 미리보기', wide: true, actions: [{ label: '닫기', kind: 'primary', value: true }], body: [h('p', { class: 'muted small' }, '역할을 고른 학생에게 보이는 모습이에요(저장 전 수정 내용도 반영돼요). 여기서는 입력할 수 없어요.'), tabsEl, box] });
  }
  // 캡처·그림 같은 파일을 문항 바로 아래에 올려야 하는 문항인지(교사가 고르지 않았으면 문구로 짐작)
  const attachGuess = t => t.attach != null ? !!t.attach : /캡처|캡쳐|스크린샷|화면|그래프|그림|사진|첨부/.test((t.prompt || '') + (t.hint || ''));
  let drag = null;
  async function regenTask(t) {
    const ask = await promptBox('어떻게 바꿀까요? (비워 두면 비슷한 수준으로 새로 써요)', { title: '✨ AI로 이 문항 다시' });
    if (ask == null) return;
    try {
      const r = await rpc('aiRegenQuestion', { aid, question: { type: 'long', prompt: t.prompt || '프로젝트 과제', rubric: t.hint || '', points: 10 }, instruction: ask });
      if (!(await confirmBox('이렇게 바꿀까요?\n\n' + r.question.prompt + (r.mock ? '\n\n(API 키가 없어 모의 AI가 만든 예시예요)' : ''), '바꾸기'))) return;
      t.prompt = r.question.prompt; drawEditor();
    } catch (e) { toast(e.message, 'bad'); }
  }
  const dropOn = (rt, i) => ({
    ondragover: e => { if (drag && drag.rt === rt) e.preventDefault(); },
    ondrop: e => { if (!drag || drag.rt !== rt) return; e.preventDefault(); const [x] = rt.tasks.splice(drag.i, 1); rt.tasks.splice(i, 0, x); drag = null; drawEditor(); }
  });
  const taskRow = (rt, t, i, moveCtl) => h('div', Object.assign({ class: 'q' + (t.leaderOnly ? ' lead-q' : ''), style: { margin: '6px 0' } }, dropOn(rt, i)),
    h('div', { class: 'row' }, h('textarea', { rows: 2, class: 'grow', placeholder: t.leaderOnly ? '조장 점검 칸 제목 예) (조장) 코랩 실행 점검 결과' : '과제 내용', onInput: e => t.prompt = e.target.value }, t.prompt), h('input', { class: 'input', style: { width: '200px' }, placeholder: '힌트', value: t.hint || '', onInput: e => t.hint = e.target.value }), moveCtl(rt.tasks, i, 'tasks'), h('button', { class: 'btn sm danger', onclick: () => { rt.tasks.splice(i, 1); drawEditor(); } }, '✕')),
    h('div', { class: 'row small', style: { marginTop: '4px' } },
      h('span', { class: 'btn sm', draggable: 'true', title: '끌어서 순서 바꾸기', style: { cursor: 'grab' }, ondragstart: e => { drag = { rt, i }; e.dataTransfer.setData('text/plain', String(i)); } }, '⠿ 끌어서 이동'),
      h('button', { class: 'btn sm', onclick: () => { rt.tasks.splice(i + 1, 0, JSON.parse(JSON.stringify(t))); drawEditor(); } }, '⧉ 복제'),
      h('button', { class: 'btn sm', onclick: () => regenTask(t) }, '✨ AI로 이 문항 다시'),
      h('select', { 'aria-label': '칸 종류', onchange: e => { t.type = e.target.value; drawEditor(); } }, [['text', '서술 칸'], ['url', '링크(URL) 칸'], ['select', '선택 칸']].map(([v, l]) => h('option', { value: v, selected: (t.type || 'text') === v }, l))),
      t.type === 'select' ? h('input', { class: 'input grow', placeholder: '선택지를 쉼표로 구분 예) 오류 없이 정상 실행됨, 오류가 있어 수정함', value: (t.options || []).join(', '), onInput: e => { t.options = e.target.value.split(',').map(x => x.trim()).filter(Boolean); } }) : null,
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!t.required, onchange: e => { t.required = e.target.checked; } }), ' 필수'),
      h('label', { class: 'chk', title: '학생이 이 문항 바로 아래에 캡처·그림 파일을 올릴 수 있어요(보고서에는 그림 그대로 들어가요)' }, h('input', { type: 'checkbox', checked: attachGuess(t), onchange: e => { t.attach = e.target.checked; } }), ' 📷 사진·PDF 올리기'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!t.dataFile, onchange: e => { t.dataFile = e.target.checked ? true : undefined; } }), ' 📎 CSV·엑셀 올리기'),
      h('label', { class: 'chk', title: '체크하면 조장만 쓸 수 있는 점검 칸이 돼요' }, h('input', { type: 'checkbox', checked: !!t.leaderOnly, onchange: e => { t.leaderOnly = e.target.checked; drawEditor(); } }), ' 🧐 조장만 작성(점검 칸)')));
  const addColab = (rt, role) => {
    rt.tasks.push(
      { prompt: role.name + ' 코랩 파일 링크 (구글 드라이브, 공유: 링크가 있는 모든 사용자)', hint: 'https://colab.research.google.com/…', type: 'url', required: true },
      { prompt: '(조장) 코랩 실행 점검 결과', hint: '조장이 이 파일을 코랩에서 직접 열어 실행해 보고 골라요.', type: 'select', options: ['오류 없이 정상 실행됨', '오류가 있어 수정함', '수정이 필요해 담당자에게 요청함'], leaderOnly: true },
      { prompt: '(조장) 발견한 오류와 수정한 내용', hint: '어떤 오류가 났고 어떻게 고쳤는지 적어요. 오류가 없었다면 "오류 없음"이라고 적어요.', leaderOnly: true },
      { prompt: '(조장) 수정이 끝난 코랩 파일 링크 (다음 역할에게 전달)', hint: 'https://colab.research.google.com/…', type: 'url', leaderOnly: true });
    drawEditor();
  };
  function drawEditor() {
    drawOverview();
    mount(box,
      h('div', { class: 'card', style: { marginBottom: '10px' } }, h('h3', null, '기획 페이지 칸 (모든 팀원이 함께 작성)'), cfg.planFields.map((f, i) => h('div', { class: 'row', style: { marginBottom: '6px' } }, h('input', { class: 'input grow', value: f.label, onInput: e => f.label = e.target.value }), h('input', { class: 'input grow', value: f.hint, placeholder: '힌트', onInput: e => f.hint = e.target.value }), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!f.attach, onchange: e => { f.attach = e.target.checked ? true : undefined; } }), ' 📷 사진'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!f.dataFile, onchange: e => { f.dataFile = e.target.checked ? true : undefined; } }), ' 📎 파일'), h('button', { class: 'btn sm danger', onclick: () => { cfg.planFields.splice(i, 1); drawEditor(); } }, '✕'))), h('button', { class: 'btn sm', onclick: () => { cfg.planFields.push({ id: 'pf' + Math.random().toString(36).slice(2, 5), label: '새 칸', hint: '' }); drawEditor(); } }, '+ 칸 추가')),
      h('div', { class: 'card', style: { marginBottom: '10px' } }, h('div', { class: 'row sp' }, h('div', null, h('b', null, '🧐 조장 점검 칸'), h('div', { class: 'muted small' }, '조장이 팀원이 한 내용(코랩 실행 결과 등)을 점검하는 칸이에요. 켜 두면 조장이 아닌 역할의 활동지 끝에 [점검 결과 선택·오류와 수정 내용·(링크 칸이 있으면) 수정 후 링크]가 자동으로 붙어요. 아래에서 직접 만든 조장 점검 칸이 있는 역할에는 붙지 않아요.')), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: cfg.leaderCheck !== false, onchange: async e => { try { cfg.leaderCheck = e.target.checked; await saveTeam(aid, { leaderCheck: cfg.leaderCheck }); toast(cfg.leaderCheck ? '조장 점검 칸을 켰어요' : '조장 점검 칸을 껐어요', 'ok'); } catch (er) { toast(er.message, 'bad'); } } }), ' 자동 추가'))),
      h('div', { class: 'note', style: { marginBottom: '10px' } }, '조장(프로젝트 매니저)은 별도 활동지가 없어요. 조장은 기획 페이지와 팀원 활동지 점검(조장 점검 칸)·제출을 맡아요. 조장 역할의 이해도 문항은 🧪 이해도 문항 탭에서 만들어요.'),
      sheetRoles().map(r => {
        const rt = cfg.roleTasks[r.id] = cfg.roleTasks[r.id] || { tasks: [], quiz: [] };
        // 문항 순서 바꾸기(▲▼)와 다른 역할로 옮기기
        const moveCtl = (arr, i, kind) => [
          h('button', { class: 'btn sm', title: '위로', 'aria-label': '위로', disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; drawEditor(); } }, '▲'),
          h('button', { class: 'btn sm', title: '아래로', 'aria-label': '아래로', disabled: i === arr.length - 1, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; drawEditor(); } }, '▼'),
          sheetRoles().length > 1 ? h('select', { class: 'sm', 'aria-label': '다른 역할로 옮기기', onchange: e => { const to = e.target.value; if (!to) return; const [x] = arr.splice(i, 1); (cfg.roleTasks[to] = cfg.roleTasks[to] || { tasks: [], quiz: [] })[kind].push(x); drawEditor(); } }, h('option', { value: '' }, '역할 이동…'), sheetRoles().filter(x => x.id !== r.id).map(x => h('option', { value: x.id }, x.name))) : null];
        return h('div', { class: 'card', id: 'rolecard-' + r.id, style: { marginBottom: '10px' } }, h('div', { class: 'row sp' }, h('h3', null, r.name, r.leader ? ' ' : '', r.leader ? badge('조장', 'warn') : null, ' ', sameRT(r.id) ? badge('저장됨', 'ok') : badge('✎ 수정됨 · 저장 전', 'warn')), h('div', { class: 'row' }, h('button', { class: 'btn sm primary', title: '이 역할의 문항만 저장해요(다른 역할의 저장 전 수정은 그대로 남아요)', onclick: () => saveRole(r.id) }, '💾 이 역할 과제 저장'), h('button', { class: 'btn sm', title: '저장하지 않은 수정을 버리고 마지막 저장 상태로 돌아가요', disabled: sameRT(r.id), onclick: () => { cfg.roleTasks[r.id] = JSON.parse(JSON.stringify(savedRT[r.id] || { tasks: [], quiz: [] })); drawEditor(); } }, '↩ 되돌리기'))),
          h('details', { open: true, class: 'note', style: { margin: '6px 0 10px' } }, h('summary', null, h('b', null, '🧑‍🏫 이 역할 가이드 (교사용)')), r.tguide ? h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: '4px 0' } }, r.tguide) : h('p', { class: 'muted small' }, '교사용 가이드가 아직 없어요. [팀·역할] 탭에서 ✨ 안내 쓰기를 눌러 만들 수 있어요.'), h('div', { class: 'small muted' }, '학생에게 보이는 안내: ', r.guide ? r.guide.replace(/\n/g, ' ').slice(0, 140) + (r.guide.length > 140 ? '…' : '') : '(없음)')),
          h('b', null, '📝 프로젝트 과제 (이 역할 담당 학생이 수행·작성)'), rt.tasks.map((t, i) => taskRow(rt, t, i, moveCtl)),
          h('div', { class: 'row', style: { marginTop: '6px' } },
            h('button', { class: 'btn sm', onclick: () => { rt.tasks.push({ prompt: '', hint: '' }); drawEditor(); } }, '+ 서술 문항'),
            h('button', { class: 'btn sm', title: '코랩·구글 드라이브 같은 파일 링크를 올리는 칸', onclick: () => { rt.tasks.push({ prompt: '', hint: 'https://colab.research.google.com/…', type: 'url' }); drawEditor(); } }, '+ 🔗 링크(URL) 칸'),
            h('button', { class: 'btn sm hot', title: '코랩 링크 칸과 조장 점검 칸(실행 점검 결과·오류와 수정 내용·수정 후 링크)을 한 번에 만들어요', onclick: () => { addColab(rt, r); } }, '+ 🧪 코랩 링크 + 조장 점검 칸')),
);
      }));
  }
  // 한 역할의 문항만 저장(저장된 다른 역할은 그대로 두고 이 역할만 바꾼다)
  async function saveRole(id) {
    try {
      const rts = JSON.parse(JSON.stringify(savedRT)); rts[id] = JSON.parse(JSON.stringify(cfg.roleTasks[id] || { tasks: [], quiz: [] }));
      await saveTeam(aid, { roleTasks: rts });
      savedRT[id] = JSON.parse(JSON.stringify(rts[id])); toast('이 역할의 프로젝트 과제를 저장했어요.', 'ok'); drawEditor();
    } catch (e) { toast(e.message, 'bad'); }
  }
  async function gen(kind, text) {
    toast('✨ AI가 프로젝트 과제를 만드는 중…');
    try {
      const r = await rpc('teamGenerate', { aid, mode: kind, text, kind: 'tasks' });
      if (Object.values(cfg.roleTasks).some(x => x.tasks.length) && !(await confirmBox('현재 프로젝트 과제를 새로 만든 과제로 바꿀까요?\n(이해도 평가 문항은 바뀌지 않아요)', '바꾸기', 'danger'))) return;
      sheetRoles().forEach(ro => { const rt = cfg.roleTasks[ro.id] = cfg.roleTasks[ro.id] || { tasks: [], quiz: [] }; rt.tasks = ((r.roleTasks[ro.id] || {}).tasks || rt.tasks); });
      drawEditor(); toast(r.mock ? '모의 AI로 만들었어요(Claude 키가 있으면 평가계획서 내용을 반영해 더 구체적으로 만들어요). 확인 후 저장하세요.' : '프로젝트 과제를 만들었어요. 확인·수정 후 저장하세요.', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
  }
  drawEditor();
  return h('div', null,
    ovBox,
    h('div', { class: 'card' }, h('h3', null, '역할별 프로젝트 과제 만들기'),
      h('div', { class: 'note' }, '🧩 여기는 ', h('b', null, '학생들이 실제로 진행할 프로젝트 내용을 교사가 문제(과제)로 제시하는 곳'), '이에요. 학생은 자기 역할의 활동지에서 이 과제를 해결해 작성해요. ', h('b', null, '이해도 평가 문항은 [🧪 이해도 문항] 탭에서 따로'), ' 만들어요.'),
      h('p', { class: 'muted' }, '두 가지 방법 중 선택하세요. 어느 쪽이든 아래에서 자유롭게 고칠 수 있어요.'),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('b', null, '① 평가계획서로 AI가 프로젝트 과제 생성'), h('p', { class: 'muted small' }, a.plan ? '⚙ 기본설정의 "평가 계획 내용"(' + a.plan.length + '자)을 바탕으로 해요.' : '⚠ 먼저 ⚙ 기본설정 탭에서 평가계획서를 올려 주세요.'), h('button', { class: 'btn hot', onclick: () => gen('ai') }, '✨ 계획서로 프로젝트 과제 만들기')),
        sheetCard('② 엑셀로 직접 문제 구성하기 (AI·API 키 없이)', '양식을 내려받으면 지금 과제가 채워져 있어요. 고치거나 새로 써서 올리면 그대로 과제가 돼요. 사진·PDF, CSV·엑셀 올리기 칸은 O 표시로 정해요.', cfg, 'tasks', drawEditor))),
    h('div', { style: { marginTop: '14px' } }, box),
    h('div', { style: { position: 'sticky', bottom: '12px', marginTop: '12px' } }, h('button', { class: 'btn primary', onclick: async () => { try { await saveTeam(aid, { planFields: cfg.planFields, roleTasks: cfg.roleTasks, genMode: mode }); Object.keys(savedRT).forEach(k => delete savedRT[k]); Object.assign(savedRT, JSON.parse(JSON.stringify(cfg.roleTasks))); toast('프로젝트 과제를 저장했어요.', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '💾 프로젝트 과제 저장')));
}

// ═════════ 이해도 평가 문항 (프로젝트 과제와 별도) ═════════
async function tQuizQ(a, aid, redraw) {
  const cfg = JSON.parse(JSON.stringify(a.team));
  const box = h('div'), ovBox = h('div');
  const savedRT = JSON.parse(JSON.stringify(a.team.roleTasks || {}));
  const get = id => (cfg.roleTasks[id] = cfg.roleTasks[id] || { tasks: [], quiz: [] });
  const same = id => JSON.stringify(get(id).quiz) === JSON.stringify((savedRT[id] || { quiz: [] }).quiz || []);
  const pts = rt => rt.quiz.reduce((n, q) => n + (Number(q.points) || 0), 0);
  function drawOverview() {
    const none = cfg.roles.filter(r => !get(r.id).quiz.length).length;
    mount(ovBox, h('div', { class: 'card', style: { marginBottom: '14px' } }, h('h3', null, '📋 이해도 평가 문항 한눈에 보기'),
      none ? h('div', { class: 'note bad' }, '⚠ 이해도 문항이 없는 역할이 ' + none + '개예요. 문항이 없는 역할의 학생은 이해도 평가를 칠 수 없어요.') : h('div', { class: 'note ok' }, '✔ 모든 역할에 이해도 문항이 있어요.'),
      h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['역할', '문항 수', '배점 합', '상태'].map(x => h('th', null, x)))),
        h('tbody', null, cfg.roles.map(r => { const rt = get(r.id); return h('tr', null, h('td', null, r.name), h('td', { class: 'num' }, rt.quiz.length), h('td', { class: 'num' }, pts(rt) + '점'), h('td', null, !rt.quiz.length ? badge('⚠ 문항 없음', 'bad') : same(r.id) ? badge('✔ 저장됨', 'ok') : badge('✎ 수정됨 · 저장 전', 'warn'))); })))),
      h('p', { class: 'muted small' }, '학생에게는 이해도 평가를 칠 때(생성형 AI·다른 창 금지) 자기 역할의 문항만 보여요. 점수는 이해도 평가 만점에 맞춰 환산돼요.')));
  }
  function drawEditor() {
    drawOverview();
    mount(box, cfg.roles.map(r => {
      const rt = get(r.id);
      const move = (i) => [
        h('button', { class: 'btn sm', title: '위로', 'aria-label': '위로', disabled: i === 0, onclick: () => { [rt.quiz[i - 1], rt.quiz[i]] = [rt.quiz[i], rt.quiz[i - 1]]; drawEditor(); } }, '▲'),
        h('button', { class: 'btn sm', title: '아래로', 'aria-label': '아래로', disabled: i === rt.quiz.length - 1, onclick: () => { [rt.quiz[i + 1], rt.quiz[i]] = [rt.quiz[i], rt.quiz[i + 1]]; drawEditor(); } }, '▼'),
        cfg.roles.length > 1 ? h('select', { class: 'sm', 'aria-label': '다른 역할로 옮기기', onchange: e => { const to = e.target.value; if (!to) return; const [x] = rt.quiz.splice(i, 1); get(to).quiz.push(x); drawEditor(); } }, h('option', { value: '' }, '역할 이동…'), cfg.roles.filter(x => x.id !== r.id).map(x => h('option', { value: x.id }, x.name))) : null];
      return h('div', { class: 'card', id: 'quizcard-' + r.id, style: { marginBottom: '10px' } },
        h('div', { class: 'row sp' }, h('h3', null, r.name, ' ', same(r.id) ? badge('저장됨', 'ok') : badge('✎ 수정됨 · 저장 전', 'warn')),
          h('div', { class: 'row' }, h('button', { class: 'btn sm primary', onclick: () => saveRole(r.id) }, '💾 이 역할 이해도 문항 저장'), h('button', { class: 'btn sm', disabled: same(r.id), title: '저장하지 않은 수정을 버려요', onclick: () => { rt.quiz = JSON.parse(JSON.stringify((savedRT[r.id] || {}).quiz || [])); drawEditor(); } }, '↩ 되돌리기'))),
        h('p', { class: 'muted small' }, '이 역할을 맡은 학생이 자기 역할의 내용을 충분히 이해했는지 확인하는 문제예요. 프로젝트 과제와 같은 문제를 반복하지 않아요.'),
        rt.quiz.map((q, i) => h('div', { class: 'q' }, h('div', { class: 'row' }, h('textarea', { rows: 2, class: 'grow', placeholder: '이해도 문제', onInput: e => q.prompt = e.target.value }, q.prompt), h('input', { class: 'input', type: 'number', style: { width: '80px' }, value: q.points, title: '배점', onInput: e => q.points = Number(e.target.value) }), move(i), h('button', { class: 'btn sm danger', onclick: () => { rt.quiz.splice(i, 1); drawEditor(); } }, '✕')),
          h('input', { class: 'input', placeholder: '정답·핵심 요소(AI 채점 기준)', value: q.answerKey || '', onInput: e => q.answerKey = e.target.value }),
          h('input', { class: 'input', style: { marginTop: '4px' }, placeholder: '채점 관점(선택) 예) 정확성 · 구체성', value: q.rubric || '', onInput: e => q.rubric = e.target.value }))),
        h('button', { class: 'btn sm', onclick: () => { rt.quiz.push({ prompt: '', points: 5, answerKey: '', rubric: '' }); drawEditor(); } }, '+ 이해도 문항'));
    }));
  }
  async function saveRole(id) {
    try {
      const rts = JSON.parse(JSON.stringify(savedRT)); const cur = rts[id] = rts[id] || { tasks: [], quiz: [] }; cur.quiz = JSON.parse(JSON.stringify(get(id).quiz));
      await saveTeam(aid, { roleTasks: rts }); savedRT[id] = JSON.parse(JSON.stringify(cur)); toast('이 역할의 이해도 문항을 저장했어요. 이해도 평가에 반영됐어요.', 'ok'); drawEditor();
    } catch (e) { toast(e.message, 'bad'); }
  }
  async function gen(kind, text) {
    toast('✨ AI가 이해도 문항을 만드는 중…');
    try {
      const r = await rpc('teamGenerate', { aid, mode: kind, text, kind: 'quiz' });
      if (cfg.roles.some(ro => get(ro.id).quiz.length) && !(await confirmBox('현재 이해도 문항을 새로 만든 문항으로 바꿀까요?\n(프로젝트 과제는 바뀌지 않아요)', '바꾸기', 'danger'))) return;
      cfg.roles.forEach(ro => { get(ro.id).quiz = ((r.roleTasks[ro.id] || {}).quiz || get(ro.id).quiz); });
      drawEditor(); toast(r.mock ? '모의 AI로 만들었어요(Claude 키가 있으면 평가계획서·프로젝트 과제를 반영해요). 확인 후 저장하세요.' : '이해도 문항을 만들었어요. 확인·수정 후 저장하세요.', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
  }
  drawEditor();
  return h('div', null, ovBox,
    h('div', { class: 'card' }, h('h3', null, '역할별 이해도 평가 문항 만들기'),
      h('div', { class: 'note' }, '🧪 이해도 평가는 ', h('b', null, '프로젝트 과제와 별도로'), ' 치르는 평가예요. 학생이 맡은 역할의 내용을 충분히 숙지했는지 확인하는 문제를 역할마다 만들어요. 프로젝트 과제는 [🧩 프로젝트 과제] 탭에서 만들어요.'),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('b', null, '① 평가계획서·프로젝트 과제로 AI가 생성'), h('p', { class: 'muted small' }, a.plan ? '⚙ 기본설정의 평가 계획 내용(' + a.plan.length + '자)과 저장된 프로젝트 과제를 참고해요.' : '⚠ 먼저 ⚙ 기본설정 탭에서 평가계획서를 올려 주세요.'), h('button', { class: 'btn hot', onclick: () => gen('ai') }, '✨ 이해도 문항 만들기')),
        sheetCard('② 엑셀로 직접 문제 구성하기 (AI·API 키 없이)', '양식의 "이해도 문항" 시트에 역할별 문제·정답·배점을 쓰면 그대로 이해도 문항이 돼요. 지금 문항이 채워진 양식을 내려받아 고쳐도 돼요.', cfg, 'quiz', drawEditor))),
    h('div', { style: { marginTop: '14px' } }, box),
    h('div', { style: { position: 'sticky', bottom: '12px', marginTop: '12px' } }, h('button', { class: 'btn primary', onclick: async () => { try { const rts = JSON.parse(JSON.stringify(savedRT)); cfg.roles.forEach(ro => { (rts[ro.id] = rts[ro.id] || { tasks: [], quiz: [] }).quiz = JSON.parse(JSON.stringify(get(ro.id).quiz)); }); await saveTeam(aid, { roleTasks: rts }); toast('이해도 문항을 모두 저장했어요. 이해도 평가에 반영됐어요.', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '💾 이해도 문항 모두 저장')));
}

// ═════════ 차시 · 과정평가 · 점수 구성 ═════════
async function tSessions(a, aid, redraw) {
  const ov = await rpc('teamOverview', { aid });
  const { logs, base } = await rpc('plogGet', { aid });
  const cfg = JSON.parse(JSON.stringify(a.team));
  const nW = h('input', { class: 'input', type: 'number', min: 0, max: 10, value: cfg.sessions.filter(s => s.kind === 'worksheet').length, style: { width: '70px' } });
  const nP = h('input', { class: 'input', type: 'number', min: 0, max: 10, value: cfg.sessions.filter(s => s.kind === 'presentation').length, style: { width: '70px' } });
  const nQ = h('input', { class: 'input', type: 'number', min: 0, max: 3, value: cfg.sessions.filter(s => s.kind === 'quiz').length, style: { width: '70px' } });
  const sessBox = h('div');
  const drawSess = () => mount(sessBox, cfg.sessions.map((s, i) => h('div', { class: 'row', style: { margin: '4px 0' } }, badge((i + 1) + '차시'), h('select', { onchange: e => s.kind = e.target.value }, [['worksheet', '활동지 작성'], ['presentation', '발표'], ['quiz', '이해도 평가']].map(([v, l]) => h('option', { value: v, selected: s.kind === v }, l))), h('input', { class: 'input grow', value: s.title, onInput: e => s.title = e.target.value }), h('button', { class: 'btn sm danger', onclick: () => { cfg.sessions.splice(i, 1); drawSess(); } }, '✕'))));
  drawSess();
  let rubRedraw = () => {};
  const sc = cfg.scoring;
  // 점수 구성은 평가계획서 기준이라 기본은 잠겨 있고, 계획서와 다르게 고치려면 잠금을 풀어야 한다
  let unlocked = false; const scInputs = [];
  const sumNow = () => sc.report + sc.peer;
  const scIn = k => { const el = h('input', { class: 'input', type: 'number', min: 0, value: sc[k], disabled: true, style: { width: '90px' }, onInput: e => { sc[k] = Number(e.target.value); sumEl.textContent = sumNow() + '점'; cfg.scoringSource = 'manual'; srcEl.replaceWith(srcEl = srcBadge()); rubRedraw(); } }); scInputs.push(el); return el; };
  const sumEl = h('b', null, sumNow() + '점');
  const srcBadge = () => cfg.scoringSource === 'plan' ? badge('✔ 평가계획서 기준', 'ok') : badge(cfg.scoringSource === 'manual' ? '⚠ 직접 고친 값(계획서와 다를 수 있음)' : '⚠ 임시 기본값 · 계획서로 확인 필요', 'warn');
  let srcEl = srcBadge();
  const teams = ov.teams.filter(t => t.members.length);
  const tbl = h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '팀'), h('th', null, '학번'), a.team.sessions.map(s => h('th', null, s.n + '. ' + s.title)), h('th', null, '평균'))),
    h('tbody', null, teams.flatMap(t => t.members.map(m => {
      const lg = logs[m] || {};
      const avg = a.team.sessions.length ? a.team.sessions.reduce((x, s) => x + (lg[s.n] ? lg[s.n].score : base.base), 0) / a.team.sessions.length : base.base;
      return h('tr', null, h('td', null, t.area), h('td', null, m), a.team.sessions.map(s => {
        const r = lg[s.n] || {};
        const sel = h('select', { style: { width: '60px' } }, [1, 2, 3, 4, 5].map(v => h('option', { value: v, selected: (r.score != null ? r.score : base.base) === v }, v + (v === 5 ? '★' : ''))));
        const note = h('input', { class: 'input', style: { minWidth: '150px' }, placeholder: r.score === 5 ? '5점 근거(필수)' : '관찰 기록', value: r.note || '' });
        const save = async () => { try { await rpc('plogSet', { aid, n: s.n, sid: m, score: Number(sel.value), note: note.value }); toast(m + ' ' + s.n + '차시 저장', 'ok', 1200); } catch (e) { toast(e.message, 'bad'); } };
        sel.onchange = save; note.onchange = save;
        return h('td', null, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, sel, note));
      }), h('td', { class: 'num' }, avg.toFixed(2)));
    })))));
  const rv = h('div', null, teams.map(t => { const items = Object.entries(t.review || {}).filter(([, r]) => r.note || r.ok); return items.length ? h('div', { class: 'small' }, h('b', null, t.area + ': '), items.map(([pg, r]) => (r.session ? r.session + '차시 ' : '') + pg + (r.ok ? ' ✔' : '') + (r.note ? ' — ' + r.note : '')).join(' / ')) : null; }));
  return h('div', null,
    h('div', { class: 'card' }, h('h3', null, '🗓 전체 차시 구성'),
      h('div', { class: 'row' }, '활동지 작성', nW, '차시 · 발표', nP, '차시 · 이해도 평가', nQ, '차시', h('button', { class: 'btn sm', onclick: () => { const mk = (k, n, t) => Array.from({ length: Number(n.value) || 0 }, (_, i) => ({ kind: k, title: t + ' ' + (i + 1) + '차시' })); cfg.sessions = [...mk('worksheet', nW, '활동지'), ...mk('presentation', nP, '발표'), ...mk('quiz', nQ, '이해도 평가')].map((s, i) => Object.assign(s, { n: i + 1 })); drawSess(); } }, '이 구성으로 만들기')),
      sessBox, h('button', { class: 'btn', onclick: () => { cfg.sessions.push({ n: cfg.sessions.length + 1, kind: 'worksheet', title: '새 차시' }); drawSess(); } }, '+ 차시')),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '🏆 점수 구성 (만점 ' + a.settings.points + '점)'),
      h('div', { class: 'row' }, h('button', { class: 'btn hot', onclick: () => genScoring(a, aid, redraw) }, '✨ 평가계획서로 점수 구성·평가 기준 만들기'), h('span', { class: 'muted small' }, '⚙ 기본설정의 평가계획서에서 배점·보고서 기준·동료평가 비율·급간을 읽어 와요. 계획서에 없는 값은 지어내지 않아요.')),
      h('div', { class: 'row' }, srcEl, h('button', { class: 'btn sm', onclick: async e => { if (!unlocked) { const ok = await confirmBox('점수 구성은 평가계획서 기준이어야 해요. 계획서와 다르게 직접 고칠까요?\n(고치면 "직접 고친 값"으로 표시되고 점수표에 경고가 떠요)', '잠금 풀기'); if (!ok) return; } unlocked = !unlocked; scInputs.forEach(i => i.disabled = !unlocked); e.target.textContent = unlocked ? '🔒 다시 잠그기' : '🔓 직접 고치기(계획서와 다르게)'; } }, '🔓 직접 고치기(계획서와 다르게)')),
      h('div', { class: 'row', style: { marginTop: '8px' } }, F('팀 보고서', scIn('report')), F('동료평가', scIn('peer')), h('div', null, h('div', { class: 'lbl' }, '구성 합계(= 수행평가 만점 ' + a.settings.points + '점)'), sumEl)),
      h('div', { class: 'note', style: { marginTop: '8px' } }, h('b', null, '개인 점수에서 차감되는 별도 항목 (구성 합계에 넣지 않아요)'), h('div', { class: 'row', style: { marginTop: '6px' } }, F('🗂 과정 평가 만점', scIn('process')), F('🧠 이해도 점검 만점', scIn('quiz'))), h('div', { class: 'muted small' }, '두 항목 모두 ', h('b', null, '못 받은 점수만큼 전체 점수에서 차감'), '해요. 예) 이해도 점검 10점 만점에 7점이면 합계에서 3점 차감. 과정 평가 = 평균 참여도(1~5) ÷ 5 × 만점이라, 기본 점수 4점이면 만점의 20%가 차감되고 5점(우수)이어야 차감이 없어요.')),
      h('p', { class: 'muted small' }, '구성 합계가 만점과 다르면 학기 성적 총괄에서 환산돼요. 팀 보고서와 동료평가의 합이 수행평가 만점(100점)이 되도록 맞춰 주세요.'),
      h('button', { class: 'btn primary', onclick: async () => { try { await saveTeam(aid, { sessions: cfg.sessions, scoring: cfg.scoring }); toast('저장했어요', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '차시·점수 구성 저장')),
    rubricCard(cfg, aid, redraw, fn => { rubRedraw = fn; }),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '🗂 과정 중심 평가 기록 (차시별)'),
      h('p', { class: 'muted' }, '참여도 기본 점수는 ', h('b', null, '4점'), '이에요. 5점(★)은 특별히 우수한 학생을 위해 비워 둔 점수라 근거 메모가 필요해요. 여기에 기록한 내용이 학생의 마지막 과정 평가 정리와 세특 재료에 ', h('b', null, '그대로'), ' 모여요(새로 지어내지 않아요).'),
      h('div', { class: 'note' }, h('b', null, '조장 점검 기록 (참고)'), rv), tbl));
}

async function tidyRolesFlow(aid, redraw) {
  let r;
  try { r = await rpc('teamRoleTidy', { aid }); } catch (e) { return toast(e.message, 'bad'); }
  if (!r.changed) return toast('정리할 역할이 없어요. (문제 정의 역할 없음 · 데이터 수집/전처리 역할이 하나이거나 이미 합쳐져 있어요)', 'ok', 5000);
  const P = r.preview;
  const ok = await modal({ title: '🧹 공동 활동·중복 역할 정리', wide: true, body: [
    P.droppedNames.length ? h('p', null, '역할에서 뺄 항목(팀 전체가 함께 하는 활동): ', h('b', null, P.droppedNames.join(', '))) : null,
    P.mergedNames.length ? h('p', null, '하나로 합칠 역할: ', h('b', null, P.mergedNames.join(' + ')), ' → ', h('b', null, '데이터 수집·전처리 담당')) : null,
    h('p', { class: 'muted small' }, '정리 후 역할: ' + P.roles.join(' / ')),
    h('p', { class: 'muted small' }, '이미 학생이 고른 역할은 합쳐진 역할로 옮겨 주고, 활동지·이해도 문항도 합쳐요. 뺀 역할의 문항은 삭제돼요.')
  ], actions: [{ label: '취소', value: false }, { label: '정리하기', kind: 'primary', value: true }] });
  if (!ok) return;
  try { await rpc('teamRoleTidy', { aid, apply: true }); toast('역할을 정리했어요', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); }
}

// ═════════ 평가계획서 → 점수 구성·평가 기준 ═════════
async function genScoring(a, aid, redraw) {
  let r;
  try { toast('✨ 평가계획서를 읽는 중…'); r = await rpc('teamGenScoring', { aid }); } catch (e) { return toast(e.message, 'bad'); }
  const P = r.proposal, f = P.found;
  const tag = ok => badge(ok ? '계획서에서 찾음' : '기본값 유지', ok ? 'ok' : 'warn');
  const PL = { report: '팀 보고서', peer: '동료평가', process: '과정 평가 (구성과 별도 · 못 받은 점수만큼 차감)', quiz: '역할 이해도 점검 (구성과 별도 · 못 받은 점수만큼 차감)' };
  const WL = { mate: '조원 평가', class: '조별 발표 후 동료 평가', teacher: '교사 평가' };
  const mx = q => Math.max(0, ...q.levels.map(l => l.score));
  const rubMax = P.reportRubric.reduce((x, q) => x + mx(q), 0);
  const body = [
    r.mock ? h('div', { class: 'note' }, '모의 AI(키 없음)라 계획서 글에서 규칙으로 읽을 수 있는 숫자만 가져왔어요. 못 찾은 값은 기존 값을 그대로 둬요.') : null,
    P.warnings.map(w => h('div', { class: 'note bad' }, '⚠ ' + w)),
    h('h4', null, '① 점수 구성 (팀 보고서 + 동료평가 = ' + (P.scoring.report + P.scoring.peer) + '점, 수행평가 만점 ' + a.settings.points + '점)'),
    P.scoring.report + P.scoring.peer !== a.settings.points ? h('div', { class: 'note bad' }, '⚠ 팀 보고서와 동료평가의 합이 ' + (P.scoring.report + P.scoring.peer) + '점으로 만점 ' + a.settings.points + '점과 달라요. 계획서의 배점을 확인하거나 적용 후 고쳐 주세요.') : null,
    h('div', { class: 'tbl-wrap' }, h('table', null, h('tbody', null, Object.keys(PL).map(k => h('tr', null, h('td', null, PL[k]), h('td', { class: 'num' }, h('b', null, P.scoring[k] + '점')), h('td', null, tag(f.points[k]))))))),
    h('h4', null, '② 보고서 평가 기준 (만점 합 ' + rubMax + '점)'), h('div', { class: 'row' }, tag(f.rubric)),
    h('div', { class: 'tbl-wrap' }, h('table', null, h('tbody', null, P.reportRubric.map(q => h('tr', null, h('td', null, q.name), h('td', null, q.levels.map(l => l.score + '점 ' + l.desc).join(' / '))))))),
    h('h4', null, '③ 동료평가 반영 비율'),
    h('div', { class: 'tbl-wrap' }, h('table', null, h('tbody', null, Object.keys(WL).map(k => h('tr', null, h('td', null, WL[k]), h('td', { class: 'num' }, h('b', null, P.peer.weights[k] + '%')), h('td', null, tag(f.weights[k]))))))),
    h('h4', null, '④ 동료평가 환산 급간 (만점 ' + P.peer.maxScore + '점)'), h('div', { class: 'row' }, tag(f.bands)),
    P.peer.bands ? h('div', { class: 'small' }, P.peer.bands.map(b => '종합 ' + b.min + '% 이상 → ' + b.score + '점').join(' · ')) : h('div', { class: 'small muted' }, '급간은 바꾸지 않아요. 동료평가 탭에서 직접 입력해 주세요.')
  ];
  const pick = await modal({ title: '🏆 평가계획서로 만든 점수 구성', wide: true, dismissable: false, body, actions: [{ label: '취소', value: null }, { label: '이 구성으로 적용', kind: 'primary', value: 'ok' }] });
  if (pick !== 'ok') return;
  const peer = JSON.parse(JSON.stringify(a.team.peer));
  peer.targets.forEach(t => { if (P.peer.weights[t.id] != null) t.weight = P.peer.weights[t.id]; });
  if (P.peer.bands) { peer.bands = P.peer.bands; peer.maxScore = P.peer.maxScore; }
  const allFound = ['report', 'peer'].every(k => f.points[k]);
  try { await saveTeam(aid, { scoring: P.scoring, scoringSource: allFound ? 'plan' : 'manual', scoringFound: f.points, reportRubric: P.reportRubric, peer }); if (!allFound) toast('계획서에서 못 찾은 점수 구성이 있어 "계획서 기준"으로 표시하지 못했어요. 계획서를 확인해 주세요.', 'bad', 6000); toast('점수 구성과 평가 기준을 적용했어요. 내용을 확인·수정하세요.', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); }
}
function rubricCard(cfg, aid, redraw, reg) {
  const box = h('div');
  const mx = q => Math.max(0, ...q.levels.map(l => l.score));
  const draw = () => {
    const total = cfg.reportRubric.reduce((x, q) => x + mx(q), 0), ok = total === cfg.scoring.report;
    mount(box,
      h('div', { class: ok ? 'note ok' : 'note bad' }, ok ? '✔ 평가 기준 만점 합 ' + total + '점 = 보고서 배점' : '⚠ 평가 기준 만점 합 ' + total + '점 ≠ 보고서 배점 ' + cfg.scoring.report + '점 (달라도 저장되지만 비례 환산돼요)'),
      cfg.reportRubric.map((q, i) => h('div', { class: 'q' },
        h('div', { class: 'row' }, h('input', { class: 'input grow', value: q.name, placeholder: '평가 기준 이름', onInput: e => { q.name = e.target.value; } }), h('b', null, '최대 ' + mx(q) + '점'), h('button', { class: 'btn sm danger', onclick: () => { cfg.reportRubric.splice(i, 1); draw(); } }, '기준 삭제')),
        q.levels.map((l, j) => h('div', { class: 'row', style: { margin: '3px 0' } },
          h('input', { class: 'input', type: 'number', min: 0, style: { width: '80px' }, value: l.score, onchange: e => { l.score = Number(e.target.value); draw(); } }),
          h('input', { class: 'input grow', value: l.desc, placeholder: '수준 설명', onInput: e => { l.desc = e.target.value; } }),
          h('button', { class: 'btn sm danger', onclick: () => { q.levels.splice(j, 1); draw(); } }, '✕'))),
        h('button', { class: 'btn sm', onclick: () => { q.levels.push({ score: 0, desc: '' }); draw(); } }, '+ 단계'))),
      h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => { cfg.reportRubric.push({ id: 'r' + (cfg.reportRubric.length + 1) + Math.random().toString(36).slice(2, 4), name: '', levels: [{ score: 4, desc: '우수' }, { score: 2, desc: '보통' }] }); draw(); } }, '+ 평가 기준'),
        h('button', { class: 'btn primary', onclick: async () => {
          const bad = cfg.reportRubric.find(q => !q.name.trim() || q.levels.length < 2 || new Set(q.levels.map(l => l.score)).size !== q.levels.length);
          if (bad) return toast('각 평가 기준에 이름이 있어야 하고, 점수 단계는 2개 이상이며 점수가 겹치면 안 돼요.', 'bad');
          try { await saveTeam(aid, { reportRubric: cfg.reportRubric }); toast('보고서 평가 기준을 저장했어요', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); }
        } }, '💾 평가 기준 저장')));
  };
  reg(draw); draw();
  return h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '📘 보고서 평가 기준 (루브릭)'),
    h('p', { class: 'muted small' }, '팀 보고서를 채점할 때 쓰는 기준이에요. 단계 점수는 평가계획서의 급간과 같게 넣으세요. 채점 화면에서는 여기 있는 점수만 고를 수 있어요.'), box);
}

// ═════════ 발표 · 녹음 ═════════
// 학생 발표(팀원이 녹음)와 교사 피드백(교사가 뒤에서 녹음)은 따로 만들어지므로, 팀마다 두 칸으로 나눠 보여 주고 한 장으로 합쳐 정리한다.
async function tPresent(a, aid, redraw) {
  const d = await rpc('presGet', { aid });
  const box = (title, tone, ...kids) => h('div', { class: 'card', style: { flex: '1 1 320px', minWidth: 0, boxShadow: tone === 's' ? 'inset 0 4px 0 var(--c1)' : 'inset 0 4px 0 var(--gold, #cba258)' } }, h('b', null, title), ...kids);
  const recList = (arr, empty) => arr.length ? arr.slice().reverse().map(r => h('details', null, h('summary', null, '🎧 ' + fmtDate(r.t) + (r.by ? ' · ' + r.by : '')), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, r.summary), h('details', null, h('summary', { class: 'muted small' }, '받아 적은 원문'), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' }, class: 'small' }, r.transcript)))) : h('div', { class: 'muted small', style: { margin: '6px 0' } }, empty);
  const cards = d.teams.map(t => {
    const fb = h('textarea', { rows: 2, placeholder: '이 팀 발표에 대한 교사 피드백(글)', maxlength: 600 });
    const comboBox = h('div');
    const drawCombo = c => mount(comboBox, c ? h('div', null,
      h('div', { class: 'row sp' }, h('b', null, '📋 팀 발표 정리 (학생 발표 + 교사 피드백)'), h('span', { class: 'small muted' }, fmtDate(c.t) + (c.edited ? ' · 직접 수정함' : ''))),
      c.stale ? h('div', { class: 'note warn', style: { margin: '6px 0' } }, '정리한 뒤에 새 녹음이나 피드백이 추가됐어요. [다시 합쳐 정리]를 눌러 반영하세요.') : null,
      h('textarea', { rows: 9, id: 'combo-' + t.id, style: { width: '100%' } }, c.text),
      h('div', { class: 'row', style: { marginTop: '6px' } },
        h('button', { class: 'btn sm primary', onclick: async () => { try { await rpc('presComboSave', { aid, teamId: t.id, text: document.getElementById('combo-' + t.id).value }); toast('정리본을 저장했어요', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '💾 고친 내용 저장'),
        h('button', { class: 'btn sm', onclick: () => combine() }, '🔄 다시 합쳐 정리'))) : null);
    async function combine() { try { toast('학생 발표와 교사 피드백을 합쳐 정리하는 중…'); const r = await rpc('presCombine', { aid, teamId: t.id }); drawCombo(r.combo); toast('정리했어요', 'ok'); } catch (e) { toast(e.message, 'bad', 8000); } }
    drawCombo(d_combo(t));
    function d_combo(x) { return x.combo; }
    return h('div', { class: 'card', style: { marginBottom: '14px' } },
      h('div', { class: 'row sp' }, h('h3', null, (t.name ? t.name + ' · ' : '') + t.area + ' 팀 (' + t.id + ')'), h('span', { class: 'muted small' }, t.members.join(', '))),
      h('div', { class: 'row', style: { alignItems: 'stretch', gap: '12px', flexWrap: 'wrap', margin: '8px 0' } },
        box('👩‍🎓 학생 발표 내용', 's',
          h('p', { class: 'muted small' }, '팀원이 자기 활동지의 발표 탭에서 녹음하면 여기에 들어와요.'),
          recList(t.srec || [], '아직 학생 발표 녹음이 없어요.'),
          recCard({ saveLabel: '이 팀 발표 내용으로 저장(대신 녹음)', hint: '학생이 녹음하지 못했을 때 교사가 직접 녹음하거나 붙여 넣을 수도 있어요.', rows: 3, onSave: async text => { await rpc('presRecord', { aid, teamId: t.id, transcript: text, kind: 'presentation' }); toast('학생 발표 내용으로 저장했어요', 'ok'); redraw(); } })),
        box('🧑‍🏫 교사 피드백', 't',
          h('div', null, t.fb.length ? t.fb.map(f => h('div', { class: 'small' }, badge(f.by === 'T' ? '교사' : '학생 ' + (f.who || ''), f.by === 'T' ? 'info' : ''), ' ', f.text)) : h('div', { class: 'muted small' }, '아직 피드백 글이 없어요')),
          h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'grow' }, fb), h('button', { class: 'btn sm primary', onclick: async () => { try { await rpc('presSave', { aid, teamId: t.id, text: fb.value, public: false }); toast('저장', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '피드백 저장')),
          recList(t.rec || [], '아직 교사 피드백 녹음이 없어요.'),
          recCard({ saveLabel: '교사 피드백 저장', hint: '발표가 끝난 뒤 뒤쪽에서 이 팀의 [녹음 시작]을 누르고 피드백을 말해 주세요.', rows: 3, onSave: async text => { await rpc('presRecord', { aid, teamId: t.id, transcript: text }); toast('교사 피드백을 저장했어요', 'ok'); redraw(); } }))),
      h('button', { class: 'btn hot', onclick: () => combine() }, '📋 학생 발표 + 교사 피드백 합쳐 정리'),
      comboBox);
  });
  return h('div', null,
    h('div', { class: 'card' }, h('h3', null, '🎤 발표 녹음 · 피드백 정리'), h('p', { class: 'muted' }, '교실 앞에서 발표하는 학생과 뒤에서 피드백하는 교사가 같은 기기로 녹음하기 어려우니, 두 녹음을 따로 받아요. 학생은 자기 활동지의 발표 탭에서 녹음하고, 교사는 이 화면에서 해당 팀 카드의 [교사 피드백 녹음]을 누르세요. 팀마다 두 칸이 따로 정리되고, [합쳐 정리]를 누르면 한 장으로 모여요. 소리 파일은 저장하지 않고 글과 요약만 암호화해서 저장해요.'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: d.released, onchange: async e => { try { await saveTeam(aid, { presReleased: e.target.checked }); toast(e.target.checked ? '각 팀이 받은 피드백을 볼 수 있어요' : '비공개로 바꿨어요', 'ok'); } catch (er) { toast(er.message, 'bad'); } } }), '팀에게 받은 피드백 공개(교사 피드백과 공개한 학생 피드백)')),
    h('div', { style: { marginTop: '12px' } }, cards.length ? cards : h('p', { class: 'muted' }, '아직 팀이 없어요.')));
}

// ═════════ 동료평가 ═════════
async function tPeer(a, aid, redraw) {
  const cfg = JSON.parse(JSON.stringify(a.team.peer));
  const items = cfg.items;
  const wBox = h('div');
  const wrap = h('div');
  const sumEl = h('b');
  const explBox = h('div');
  const mxOf = arr => (arr || []).reduce((x, q) => x + Math.max(0, ...q.levels.map(l => l.score)), 0);
  function drawExpl() {
    const on = cfg.targets.filter(t => t.on), planPts = a.team.scoring.peer, wsum = on.reduce((x, t) => x + t.weight, 0);
    mount(explBox,
      h('div', { class: 'note' }, h('b', null, '📌 누가 누구를 평가하나요? '), h('ul', { style: { margin: '4px 0 0 18px' } },
        h('li', null, h('b', null, '조원 평가'), ': 같은 조 학생이 조원을 평가해요.'),
        h('li', null, h('b', null, '조별 발표 후 동료 평가'), ': 학생이 다른 조의 발표를 보고 평가해요(우리 조는 제외).'),
        h('li', null, h('b', null, '교사 평가'), ': ', h('b', null, '교사가 발표한 학생을 평가'), '해요. 교사를 평가하는 게 아니고, 학생 화면에는 나오지 않아요. 아래 "교사 평가 입력"에서 선생님이 직접 입력해요.'))),
      h('p', { class: 'small' }, '평가마다 만점이 달라서(조원 평가·발표 평가·교사 평가) 먼저 ', h('b', null, '자기 만점 대비 비율(%)'), '로 맞춘 뒤 비중대로 합쳐요. 그 종합(%)이 들어가는 급간의 점수가 동료평가 점수가 돼요.'),
      h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['평가', '만점(문항 합)', '비중', '비율 계산'].map(x => h('th', null, x)))),
        h('tbody', null, on.map(t => h('tr', null, h('td', null, t.label), h('td', { class: 'num' }, mxOf(items[t.id]) || '문항 없음'), h('td', { class: 'num' }, t.weight + '%' + (wsum ? ' (' + Math.round(t.weight / wsum * 1000) / 10 + '%)' : '')),
          h('td', { class: 'small' }, t.id === 'mate' ? '내가 받은 조원 평가 점수의 평균 ÷ 만점' : t.id === 'class' ? '우리 조가 다른 조에게 받은 발표 평가의 건당 평균 ÷ 만점' : '교사가 그 학생에게 준 점수 ÷ 만점')))))),
      h('p', { class: 'small muted' }, '종합(%) = Σ(비중 × 비율) ÷ Σ(점수가 있는 평가의 비중) → 급간 → 환산 점수(만점 ' + cfg.maxScore + '점). 빠진 평가가 있으면 남은 평가의 비중으로 다시 계산하고 비고에 표시해요.'),
      cfg.maxScore === planPts ? h('div', { class: 'note ok' }, '✔ 환산 만점 ' + cfg.maxScore + '점 = 점수 구성의 동료평가 배점이에요. 급간 점수가 그대로 학생 점수가 돼요.')
        : h('div', { class: 'note bad' }, '⚠ 환산 만점(' + cfg.maxScore + '점)이 점수 구성의 동료평가 배점(' + planPts + '점)과 달라요. 이대로면 비례 환산돼서 평가계획서에 없는 점수가 나올 수 있어요. ',
          h('button', { class: 'btn sm', onclick: () => { cfg.maxScore = planPts; drawCfg(); drawExpl(); } }, '환산 만점을 ' + planPts + '점으로 맞추기'), ' (급간 점수도 ' + planPts + '점 이하로 고쳐야 해요)'));
  }
  function bandErr() {
    const b = cfg.bands.slice().sort((x, y) => y.min - x.min);
    if (b.length < 2) return '급간은 2개 이상 필요해요.';
    if (b[b.length - 1].min !== 0) return '가장 낮은 급간의 기준은 0%여야 해요.';
    for (let i = 0; i < b.length; i++) { if (b[i].score > cfg.maxScore || b[i].score < 0) return '급간 점수는 0~' + cfg.maxScore + '이어야 해요.'; if (i && (b[i].min === b[i - 1].min || b[i].score >= b[i - 1].score)) return '높은 급간일수록 점수가 커야 하고 기준이 겹치면 안 돼요.'; }
    return '';
  }
  function drawCfg() {
    const err = bandErr();
    mount(wBox,
      h('div', { class: 'grid g3' }, cfg.targets.map(t => h('div', { class: 'card' }, h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: t.on, onchange: e => { t.on = e.target.checked; drawCfg(); } }), h('b', null, t.label)), F('비중(%)', h('input', { class: 'input', type: 'number', min: 0, max: 100, value: t.weight, onInput: e => { t.weight = Number(e.target.value); sumEl.textContent = cfg.targets.filter(x => x.on).reduce((s, x) => s + x.weight, 0) + '%'; } }))))),
      h('div', { class: 'row small' }, '켜진 평가의 비중 합계: ', sumEl, h('span', { class: 'muted' }, ' (합이 100이 아니어도 비율로 계산해요. 빠진 평가가 있으면 남은 비중으로 자동 재계산)')),
      h('h4', { style: { marginTop: '14px' } }, '급간 → 환산 점수 (평가계획서의 급간과 똑같이 맞추세요. 여기에 없는 점수는 절대 계산되지 않아요)'),
      h('div', { class: 'row' }, F('환산 만점', h('input', { class: 'input', type: 'number', value: cfg.maxScore, style: { width: '90px' }, onInput: e => { cfg.maxScore = Number(e.target.value); drawCfg(); } }))),
      h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '종합 점수(%) 이상'), h('th', null, '→ 환산 점수'), h('th', null, ''))), h('tbody', null, cfg.bands.map((b, i) => h('tr', null, h('td', null, h('input', { class: 'input', type: 'number', value: b.min, style: { width: '90px' }, onchange: e => { b.min = Number(e.target.value); drawCfg(); } })), h('td', null, h('input', { class: 'input', type: 'number', value: b.score, style: { width: '90px' }, onchange: e => { b.score = Number(e.target.value); drawCfg(); } })), h('td', null, h('button', { class: 'btn sm danger', onclick: () => { cfg.bands.splice(i, 1); drawCfg(); } }, '✕'))))))),
      h('button', { class: 'btn sm', onclick: () => { cfg.bands.push({ min: 50, score: 0 }); drawCfg(); } }, '+ 급간'), err ? h('div', { class: 'note bad' }, '⚠ ' + err) : h('div', { class: 'note ok' }, '✔ 가능한 환산 점수: ' + cfg.bands.map(b => b.score).sort((x, y) => y - x).join(' / ') + '점 (이 외의 점수는 나오지 않아요)'));
    sumEl.textContent = cfg.targets.filter(x => x.on).reduce((s, x) => s + x.weight, 0) + '%';
    drawItems(); drawExpl();
  }
  function drawItems() {
    mount(wrap, cfg.targets.filter(t => t.on).map(t => {
      const arr = items[t.id] = items[t.id] || [];
      return h('div', { class: 'card', style: { marginBottom: '10px' } }, h('h3', null, t.label + ' 문항'),
        arr.map((q, i) => h('div', { class: 'q' }, h('div', { class: 'row' }, h('textarea', { rows: 2, class: 'grow', onInput: e => q.prompt = e.target.value }, q.prompt), h('button', { class: 'btn sm danger', onclick: () => { arr.splice(i, 1); drawItems(); } }, '✕')),
          h('div', { class: 'small muted' }, '점수 단계 (점수·설명)'), q.levels.map((l, j) => h('div', { class: 'row', style: { margin: '3px 0' } }, h('input', { class: 'input', type: 'number', style: { width: '80px' }, value: l.score, onchange: e => l.score = Number(e.target.value) }), h('input', { class: 'input grow', value: l.desc, onInput: e => l.desc = e.target.value }), h('button', { class: 'btn sm', onclick: () => { q.levels.splice(j, 1); drawItems(); } }, '✕'))),
          h('button', { class: 'btn sm', onclick: () => { q.levels.push({ score: 0, desc: '' }); drawItems(); } }, '+ 단계'))),
        h('button', { class: 'btn sm', onclick: () => { arr.push({ prompt: '', levels: [{ score: 4, desc: '매우 우수' }, { score: 3, desc: '우수' }, { score: 2, desc: '보통' }, { score: 1, desc: '노력 필요' }] }); drawItems(); } }, '+ 문항'));
    }));
  }
  drawCfg();
  drawExpl();
  const up = h('input', { type: 'file', accept: '.txt,.md,.csv,.docx,.xlsx', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { const x = await extractForAI(f); await gen('upload', x.text); } catch (er) { toast(er.message, 'bad'); } e.target.value = ''; } });
  async function gen(mode, text) {
    toast('✨ 평가 문항을 만드는 중…');
    try { const r = await rpc('teamGenPeer', { aid, mode, text }); for (const k of Object.keys(r.items)) items[k] = r.items[k]; drawItems(); toast(r.mock ? '모의 AI로 만들었어요. 확인·수정 후 저장하세요.' : '문항을 만들었어요. 확인·수정 후 저장하세요.', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  }
  // 교사 평가 입력 + 집계
  const ov = await rpc('teamOverview', { aid });
  const teacherItems = (a.team.peer.items.teacher || []);
  const aggBox = h('div');
  const savedT = (await rpc('peerTeacherGet', { aid })).answers || {};
  const leaderIds = new Set((a.team.roles || []).filter(r => r.leader).map(r => r.id));
  const leaderOf = t => t.members.find(m => ((t.roles || {})[m] || []).some(id => leaderIds.has(id)));
  const rowsBy = {};   // 학번 → { sels, touched }
  const readAns = sid => Object.fromEntries(teacherItems.map((q, i) => [q.id, rowsBy[sid].sels[i].value === '' ? null : Number(rowsBy[sid].sels[i].value)]).filter(([, v]) => v !== null));
  const complete = sid => Object.keys(readAns(sid)).length === teacherItems.length;
  async function saveSids(sids, label) {
    const miss = sids.filter(sid => !complete(sid));
    if (miss.length) return toast('모든 문항을 고르지 않은 학생이 있어요: ' + miss.join(', '), 'bad', 7000);
    try { await rpc('peerTeacherSave', { aid, entries: sids.map(sid => ({ sid, answers: readAns(sid) })) }); toast('💾 ' + label + ' 저장했어요', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  }
  function applyToTeam(t, from, force) {   // from 학생의 점수를 같은 팀 다른 학생에게 복사(force가 아니면 교사가 직접 고른 학생은 건드리지 않는다)
    t.members.forEach(m => { if (m === from || (!force && rowsBy[m].touched)) return; teacherItems.forEach((q, i) => { rowsBy[m].sels[i].value = rowsBy[from].sels[i].value; }); if (force) rowsBy[m].touched = false; });
  }
  const trs = [];
  ov.teams.filter(t => t.members.length).forEach(t => {
    const lead = leaderOf(t);
    t.members.forEach((m, idx) => {
      const sa = savedT[m] || {};
      const sels = teacherItems.map((q, i) => h('select', { onchange: () => { if (m === lead) applyToTeam(t, m, false); else rowsBy[m].touched = true; } },
        h('option', { value: '' }, '-'), q.levels.map(l => h('option', { value: l.score, selected: sa[q.id] === l.score }, l.score + ' ' + l.desc))));
      rowsBy[m] = { sels, touched: false };
      trs.push(h('tr', lead === m ? { style: { background: 'var(--soft, #f4f9f6)' } } : null,
        h('td', null, idx === 0 ? h('div', null, t.area, h('br'), h('button', { class: 'btn sm', title: '이 팀 학생 전체를 한 번에 저장해요', onclick: () => saveSids(t.members, t.area + ' 팀 전체를') }, '💾 팀 전체 저장')) : ''),
        h('td', null, m, lead === m ? ' ' : '', lead === m ? badge('조장', 'info') : null),
        sels.map(sl => h('td', null, sl)),
        h('td', null, h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => saveSids([m], m + ' 점수를') }, '저장'),
          h('button', { class: 'btn sm', title: '이 학생의 점수를 같은 팀 모든 학생에게 복사해요', onclick: () => { if (!complete(m)) return toast('먼저 이 학생의 모든 문항을 골라 주세요.', 'bad'); applyToTeam(t, m, true); toast(t.area + ' 팀 전체에 같은 점수를 넣었어요(저장 전)', 'ok'); } }, '⇒ 팀 전체에 적용')))));
    });
  });
  const teacherCard = a.team.peer.targets.some(t => t.id === 'teacher' && t.on) && teacherItems.length ? h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '🧑‍🏫 교사 평가 입력 (교사가 발표·활동 학생을 평가)'),
    h('p', { class: 'muted small' }, '선생님이 학생의 발표와 활동을 보고 점수를 주는 곳이에요(교사를 평가하는 칸이 아니에요). 학생 화면에는 나오지 않아요.'),
    h('div', { class: 'note', style: { margin: '8px 0' } }, '💡 ', h('b', null, '조장'), '에게 점수를 고르면 같은 팀 학생들에게 같은 점수가 자동으로 들어가요. 학생별로 다르게 주려면 그 학생의 칸을 직접 바꾸세요(직접 바꾼 학생은 이후 조장 점수가 바뀌어도 그대로 유지돼요). 바꾼 뒤에는 [저장]이나 [팀 전체 저장]을 눌러야 반영돼요. 조장이 정해지지 않은 팀은 한 학생을 고른 뒤 [⇒ 팀 전체에 적용]을 쓰세요.'),
    h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '팀'), h('th', null, '학번'), teacherItems.map(q => h('th', null, q.prompt.slice(0, 14))), h('th', null, ''))), h('tbody', null, trs)))) : null;
  async function aggregate() {
    try {
      const { agg } = await rpc('peerAggregate', { aid });
      const mx = Math.max(1, ...Object.values(agg.dist));
      mount(aggBox, h('div', { class: 'card ai-zone' }, h('div', { class: 'row sp' }, h('h3', null, '📊 동료평가 집계'), h('button', { class: 'btn sm', onclick: () => download('동료평가집계.csv', csv([['학번', '팀', '조원평가%', '반친구평가%', '교사평가%', '종합%', '환산점수', '비고'], ...agg.rows.map(r => [r.sid, r.area, r.parts.mate == null ? '' : r.parts.mate.toFixed(1), r.parts.class == null ? '' : r.parts.class.toFixed(1), r.parts.teacher == null ? '' : r.parts.teacher.toFixed(1), r.pct == null ? '' : r.pct, r.score == null ? '' : r.score, r.missing.join('·')])])) }, 'CSV')),
        h('div', { class: 'band-dist' }, Object.entries(agg.dist).sort((x, y) => y[0] - x[0]).map(([s, n]) => h('div', null, h('i', { style: { height: Math.round(n / mx * 70) + 'px' } }), s + '점', h('br'), n + '명'))),
        h('p', { class: 'ok small' }, '✔ 모든 환산 점수는 설정한 급간 점수(' + agg.bands.map(b => b.score).join('/') + ')에 속해요. 응답 ' + agg.responded + '건.'),
        h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['학번', '팀', '조원(받은 수)', '반 친구(받은 수)', '교사', '종합%', '환산 점수', '비고'].map(x => h('th', null, x)))), h('tbody', null, agg.rows.map(r => h('tr', null, h('td', null, r.sid), h('td', null, r.area), h('td', { class: 'num' }, r.parts.mate == null ? '-' : r.parts.mate.toFixed(1) + '% (' + r.counts.mate + ')'), h('td', { class: 'num' }, r.parts.class == null ? '-' : r.parts.class.toFixed(1) + '% (' + r.counts.class + ')'), h('td', { class: 'num' }, r.parts.teacher == null ? '-' : r.parts.teacher.toFixed(1) + '%'), h('td', { class: 'num' }, r.pct == null ? '-' : r.pct + '%'), h('td', { class: 'num' }, r.score == null ? '-' : h('b', null, r.score)), h('td', null, r.missing.length ? badge('없는 평가: ' + r.missing.map(m => ({ mate: '조원', class: '반친구', teacher: '교사' }[m])).join('·'), 'warn') : ''))))))));
    } catch (e) { toast(e.message, 'bad'); }
  }
  return h('div', null,
    h('div', { class: 'card' }, h('h3', null, '⭐ 평가 대상 · 비중 · 급간'), wBox),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '🧮 동료평가 환산 방식 (조원 · 조별 발표 후 동료 · 교사)'), explBox),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '평가 문항'),
      h('div', { class: 'grid g2' }, h('div', { class: 'card' }, h('b', null, '① 평가계획으로 AI가 자동 생성'), h('div', null, h('button', { class: 'btn hot', style: { marginTop: '6px' }, onclick: () => gen('ai') }, '✨ 문항 만들기')), h('p', { class: 'muted small' }, '평가계획(⚙ 기본설정의 계획 내용)의 평가 기준 급간을 반영해요.')),
        h('div', { class: 'card' }, h('b', null, '② 내가 만든 평가 문항 파일 올리기'), h('div', { style: { marginTop: '6px' } }, up), h('p', { class: 'muted small' }, 'docx·txt·xlsx의 문항을 읽어 점수 단계로 구성해요.'))), wrap,
      h('button', { class: 'btn primary', style: { marginTop: '10px' }, onclick: async () => { const e = bandErr(); if (e) return toast(e, 'bad'); try { await saveTeam(aid, { peer: cfg }); toast('저장했어요', 'ok'); redraw(); } catch (er) { toast(er.message, 'bad'); } } }, '💾 평가 설정 저장')),
    teacherCard, h('div', { style: { margin: '14px 0' } }, h('button', { class: 'btn hot', onclick: aggregate }, '📊 자동 집계하기')), aggBox);
}

// ═════════ 점수 · 결과 ═════════
async function tScore(a, aid, redraw) {
  const [ov, sc] = await Promise.all([rpc('teamOverview', { aid }), rpc('teamScores', { aid })]);
  const rub = a.team.reportRubric;
  const rubMax = rub.reduce((x, r) => x + Math.max(...r.levels.map(l => l.score)), 0);
  const cards = ov.teams.filter(t => t.members.length).map(t => {
    const g = t.grade || { scores: {}, feedback: '' };
    const sels = rub.map(r => h('select', null, h('option', { value: '' }, '-'), r.levels.map(l => h('option', { value: l.score, selected: g.scores[r.id] === l.score }, l.score + ' · ' + l.desc))));
    const fb = h('textarea', { rows: 2, placeholder: '팀 피드백(학생에게 공개)' }, g.feedback || '');
    return h('div', { class: 'card', style: { marginBottom: '10px' } }, h('div', { class: 'row sp' }, h('b', null, t.area + ' (' + t.id + ')'), t.submittedAt ? badge('제출 ' + fmtDate(t.submittedAt), 'ok') : badge('미제출', 'warn')),
      h('div', { class: 'grid g3' }, rub.map((r, i) => F(r.name + ' (최대 ' + Math.max(...r.levels.map(l => l.score)) + ')', sels[i]))), fb,
      h('div', { class: 'row', style: { marginTop: '6px' } }, h('button', { class: 'btn sm primary', onclick: async () => { try { const scores = Object.fromEntries(rub.map((r, i) => [r.id, sels[i].value]).filter(([, v]) => v !== '')); await rpc('teamGradeSet', { aid, teamId: t.id, scores, feedback: fb.value }); toast('저장했어요', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '저장'), h('span', { class: 'muted small' }, '점수는 평가 기준의 단계 값만 고를 수 있어요. 루브릭 만점 ' + rubMax + '점 → ' + a.team.scoring.report + '점으로 환산')));
  });
  const parts = ['report', 'peer', 'adj', 'process', 'processCut', 'quiz', 'quizCut'], pl = { report: '보고서', peer: '동료평가', adj: '개인조정', process: '과정평가(별도)', processCut: '과정 차감(−)', quiz: '이해도(별도)', quizCut: '이해도 차감(−)' };
  const tbl = h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '학번'), h('th', null, '팀'), parts.map(p => h('th', { class: 'num' }, pl[p])), h('th', { class: 'num' }, '합계'), h('th', null, ''))),
    h('tbody', null, sc.result.rows.map(r => h('tr', null, h('td', null, r.sid), h('td', null, r.area), parts.map(p => h('td', { class: 'num' }, r.parts[p] == null ? '-' : (p === 'quizCut' || p === 'processCut') && r.parts[p] ? '−' + r.parts[p] : r.parts[p])), h('td', { class: 'num' }, h('b', null, r.total)), h('td', null, r.complete ? '' : badge(r.quizMissing ? '이해도 미반영' : '일부 미입력', 'warn'), ' ', h('button', { class: 'btn sm', onclick: async () => { const v = await promptBox('개인 조정 점수(−20~+20, 0이면 없음)', { value: r.parts.adj || '0', title: r.sid + ' 개인 조정' }); if (v == null) return; const reason = Number(v) !== 0 ? await promptBox('조정 사유(필수, 기록으로 남아요)') : ''; if (Number(v) !== 0 && !reason) return; try { await rpc('teamAdjust', { aid, sid: r.sid, delta: Number(v), reason }); toast('저장', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, '조정')))))));
  return h('div', null,
    h('div', { class: 'card' }, h('div', { class: 'row sp' }, h('h3', null, '📘 팀 보고서 채점'), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { try { const r = await rpc('gradeRelease', { aid, release: !a.released }); toast(r.released ? '결과를 공개했어요 🎉' : '비공개로 바꿨어요', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, a.released ? '결과 비공개로' : '📢 결과 공개'), h('button', { class: 'btn', onclick: () => download('팀프로젝트_점수.csv', csv([['학번', '팀', ...parts.map(p => pl[p]), '합계'], ...sc.result.rows.map(r => [r.sid, r.area, ...parts.map(p => r.parts[p] == null ? '' : r.parts[p]), r.total])])) }, 'CSV'))),
      h('p', { class: 'muted small' }, '보고서 점수는 팀 단위로 채점하고, 개인 차이는 이해도·동료평가·과정평가와 개인 조정(사유 기록)으로 반영해요.')),
    h('div', { style: { marginTop: '10px' } }, cards.length ? cards : h('p', { class: 'muted' }, '팀이 없어요.')),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '🏆 학생별 점수 (만점 ' + a.settings.points + ')'), (sc.result.warnings || []).map(w => h('div', { class: 'note bad' }, '⚠ ' + w)), tbl));
}
