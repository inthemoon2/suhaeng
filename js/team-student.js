import { h, mount, toast, modal, confirmBox, promptBox, loadingEl, badge, ring, confetti, fmtDate, debounce, download, safeLink } from './ui.js';
import { rpc, rpcSWR, uploadFile, fileDataUrl, fileBlob } from './api.js';
import { domToPdf, fileButtons } from './files.js';
import { getUser } from './main.js';
import { recCard } from './recorder.js';

export async function teamView(root, aid, pageId) {
  root.classList.add('wide');   // 팀 화면은 넓게 써서 메뉴가 한 줄에 보이게
  let pending = null, ready = false, applyFresh = () => { };
  let st = await rpcSWR('tmPoll', { aid }, n => { if (ready) applyFresh(n); else pending = n; });   // 이전 결과를 바로 보여 주고 뒤에서 새로 고침
  const me = getUser().sid;
  let timer = null, sig = '', refs = {}, presT = null, focusKey = null, destroyed = false;
  const roleName = id => (st.cfg.roles.find(r => r.id === id) || {}).name || id;
  const myRoles = () => (st.myTeam && st.myTeam.roles[me]) || [];
  // 내 역할 활동지(역할을 고르지 않았으면 기획 페이지)의 주소
  const myPageHash = () => {
    const t = st.myTeam, p = t && t.pages.find(x => !x.open && myRoles().includes(x.roleId));
    return '#/team/' + aid + '/' + (p ? p.id : 'plan');
  };
  const goMyPage = () => { toast('역할을 정했어요! 내 활동지로 이동할게요 🚀', 'ok'); location.hash = myPageHash(); };

  const header = () => h('section', { class: 'lp-team-hero' },
    h('div', { class: 'lp-shapes', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
    h('div', { class: 'lp-team-copy' }, h('div', { class: 'lp-eyebrow' }, 'TEAM PROJECT'), h('h1', null, st.title), st.intro ? h('p', null, st.intro) : null),
    st.myTeam ? h('div', { class: 'row lp-team-card' }, ring(st.myTeam.progress, null, 70), h('div', null,
      h('div', { class: 'row' }, h('b', { style: { fontSize: '1.15rem' } }, st.myTeam.name || st.myTeam.area), h('button', { class: 'btn sm', title: '우리 팀 이름을 정하거나 바꿔요', onclick: renameTeam }, st.myTeam.name ? '✏️ 팀명 수정' : '✏️ 팀명 정하기')),
      h('div', { class: 'muted small' }, (st.myTeam.name ? st.myTeam.area + ' · ' : '') + '팀 ' + st.myTeam.id))) : null);
  async function renameTeam() {
    const v = await promptBox('우리 팀 이름 (20자 이내, 학교 이름은 쓰지 마세요)', { value: (st.myTeam && st.myTeam.name) || '', title: '✏️ 팀 이름' });
    if (v == null || !String(v).trim()) return;
    try { await rpc('tmRename', { aid, name: v }); toast('팀 이름을 바꿨어요 🎉', 'ok'); st = await rpc('tmPoll', { aid }); render(); } catch (e) { toast(e.message, 'bad'); }
  }

  const phaseSig = () => JSON.stringify([st.phase, st.myTeam && st.myTeam.open, st.myTeam && st.myTeam.name, st.myTeam && st.myTeam.status, st.myTeam && st.myTeam.members, st.myTeam && st.myTeam.roles, st.myTeam && st.myTeam.ack, st.classTeams, st.profile, !!st.cfg.roles.length]);
  async function render() {
    sig = phaseSig(); refs = {};
    if (pageId === 'setup') return mount(root, header(), navBar(), setupPage());
    // 진로를 입력하고 팀이 편성된 뒤에 프로젝트로 들어가요
    if (!st.myTeam || (!st.myTeam.open && st.phase !== 'closed') || (!st.profile && inRolePhase())) return mount(root, header(), navBar(), notOpenCard());
    return mount(root, header(), navBar(), await workspace());
  }


  // ── 진로·역할 선택 페이지(프로젝트와 따로 열려요) ──
  const inRolePhase = () => ['forming', 'roles'].includes(st.phase);
  function navBar() {
    const setup = pageId === 'setup';
    return h('div', { class: 'row', style: { margin: '8px 0' } },
      h('a', { class: 'btn sm' + (setup ? ' primary' : ''), href: '#/team/' + aid + '/setup' }, '🧭 진로·역할 선택'),
      h('a', { class: 'btn sm' + (!setup ? ' primary' : ''), href: '#/team/' + aid }, '🚀 프로젝트 열기'),
      h('a', { class: 'btn sm ghost', href: '#/' }, '← 내 수행평가'));
  }
  function stepBadges() {
    const t = st.myTeam, picked = !!(t && (myRoles().length || t.open));
    const b = (ok, label) => h('span', { class: 'badge ' + (ok ? 'ok' : 'warn') }, (ok ? '✔ ' : '○ ') + label);
    return h('div', { class: 'row', style: { margin: '8px 0' } }, b(!!st.profile, '진로 입력'), b(!!t, '팀 편성'), b(picked, '내 역할 선택'), b(!!(t && t.open), '내 활동지 열림'));
  }
  function notOpenCard() {
    const t = st.myTeam, left = t ? t.members.filter(m => !(t.roles[m] || []).length) : [];
    const why = !st.profile && st.phase !== 'running' && st.phase !== 'closed' ? '먼저 진로와 역할을 입력해 주세요.'
      : st.phase === 'profile' ? '진로 입력 기간이에요. 선생님이 팀을 편성하면 팀이 정해져요.'
      : !t ? '아직 팀이 정해지지 않았어요. 선생님이 팀을 편성하면 알려 드려요.'
      : left.length ? '먼저 내 역할을 골라 주세요. (아직 고르지 않은 팀원 ' + left.length + '명: ' + left.join(', ') + ')'
      : '곧 열려요. 잠시만 기다려 주세요.';
    return h('div', { class: 'card center' }, h('h2', null, '🚀 프로젝트가 아직 열리지 않았어요'), stepBadges(), h('p', { class: 'muted' }, why), h('a', { class: 'btn primary', href: '#/team/' + aid + '/setup' }, '🧭 진로·역할 선택하러 가기'), h('p', { class: 'muted small' }, '(이 화면은 자동으로 바뀌어요)'));
  }
  function setupPage() {
    const t = st.myTeam;
    const head = h('div', { class: 'card' }, h('h2', null, '🧭 진로·역할 선택'), stepBadges(),
      t && t.open ? h('div', { class: 'row' }, h('span', { class: 'ok' }, '🎉 내 활동지가 열렸어요!'), h('a', { class: 'btn hot', href: myPageHash() }, '📝 내 활동지로 가기'))
        : h('p', { class: 'muted small' }, '① 진로 입력 → ② 선생님이 팀 편성 → ③ 내 역할 선택 → 내 활동지로 이동해요. 역할은 한 사람이 최대 ' + (st.cfg.maxRolesPerStudent || 2) + '개 맡을 수 있어요.'));
    const editable = st.phase === 'profile' || st.phase === 'forming' || st.phase === 'roles';
    const prof = editable ? profileForm()
      : h('div', { class: 'card', style: { marginTop: '14px' } }, h('b', null, '🧭 내 진로와 역할'),
        h('p', null, st.profile ? st.profile.field + ' · ' + st.profile.major : '입력한 진로가 없어요'),
        h('p', null, '역할: ' + (myRoles().map(roleName).join(', ') || '없음')),
        h('p', { class: 'muted small' }, '프로젝트가 이미 시작되어 여기서는 바꿀 수 없어요.'));
    const team = !t ? h('div', { class: 'card center' }, h('h3', null, '팀 편성을 기다리고 있어요 ⏳'), h('p', { class: 'muted' }, '선생님이 팀을 만들면 여기에 나타나요. (이 화면은 자동으로 바뀌어요)')) : null;
    return h('div', null, head, prof, team, t && inRolePhase() ? rolesStep() : null, classOverview());
  }

  // ── 1. 진로 입력 ──
  function profileForm() {
    // 팀이 정해지기 전에는 희망 역할도 함께 고른다(팀이 정해진 뒤에는 아래 '역할 선택'에서 바꿈)
    const needRole = !st.myTeam && st.cfg.roles.length > 0, maxR = st.cfg.maxRolesPerStudent || 2;
    const sel = new Set((st.profile && st.profile.roles) || []);
    let ack = !!(st.profile && st.profile.ack);
    const pick = h('div');
    const drawPick = () => mount(pick, h('h3', { style: { marginTop: '14px' } }, '🎭 하고 싶은 역할 (최대 ' + maxR + '개, 지금 ' + sel.size + '개)'),
      h('div', { class: 'grid g3' }, st.cfg.roles.map(r => h('div', { class: 'role-card' + (sel.has(r.id) ? ' sel' : ''), tabindex: 0, role: 'checkbox', 'aria-checked': sel.has(r.id), onclick: () => {
        if (sel.has(r.id)) sel.delete(r.id); else { if (sel.size >= maxR) return toast('역할은 최대 ' + maxR + '개까지 고를 수 있어요.', 'bad'); sel.add(r.id); }
        drawPick();
      } }, h('b', null, r.name, r.leader ? ' (조장)' : ''), h('div', { class: 'muted small' }, r.desc), sel.has(r.id) ? h('div', { class: 'ok small' }, '✔ 선택함') : null))),
      h('details', { style: { margin: '8px 0' } }, h('summary', null, '📖 역할 안내 읽기'), st.cfg.roles.map(r => h('div', null, h('b', null, r.name), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: '2px 0 8px' } }, r.guide || r.desc)))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: ack, onchange: e => { ack = e.target.checked; } }), ' 역할 안내를 읽었어요'),
      h('p', { class: 'muted small' }, '팀이 편성되면 고른 역할이 배정돼요. 정원이 차면 그때 다시 고를 수 있어요.'));
    if (needRole) drawPick();
    const f = h('input', { class: 'input', value: st.profile ? st.profile.field : '', placeholder: '예) 의료·보건, 컴퓨터·AI, 환경·에너지', maxlength: 60 });
    const m = h('input', { class: 'input', value: st.profile ? st.profile.major : '', placeholder: '예) 간호학과, 인공지능학과', maxlength: 60 });
    return h('div', { class: 'card' }, h('h2', null, '🧭 나의 진로를 알려 주세요'), h('p', { class: 'muted' }, '비슷한 진로의 친구들과 한 팀이 되도록 AI가 도와줘요. 나중에 바뀌어도 괜찮아요!'),
      h('label', { class: 'lbl' }, '진로 분야'), f, h('label', { class: 'lbl' }, '희망 학과'), m, needRole ? pick : null,
      h('button', { class: 'btn primary', style: { marginTop: '14px' }, onclick: async () => { try {
        if (needRole && !sel.size) return toast('하고 싶은 역할을 1개 이상 골라 주세요.', 'bad');
        if (needRole && !ack) return toast('역할 안내를 읽고 확인란에 표시해 주세요.', 'bad');
        await rpc('tmProfileSave', Object.assign({ aid, field: f.value, major: m.value }, needRole ? { roleIds: [...sel], ack } : {})); toast('저장했어요 ✨', 'ok'); st = await rpc('tmPoll', { aid }); render(); } catch (e) { toast(e.message, 'bad'); } } }, st.profile ? '수정하기' : '저장하기'),
      st.profile ? h('p', { class: 'ok small' }, '✔ 입력 완료! 선생님이 팀을 편성하면 알려 드릴게요.') : null);
  }

  // ── 2. 반 전체 팀 보기 ──
  function classOverview() {
    if (!st.classTeams || !st.classTeams.length) return h('div');
    return h('div', null, h('h2', { style: { marginTop: '22px' } }, '👥 우리 반 팀 구성'), h('div', { class: 'grid g3' }, st.classTeams.map(t => h('div', { class: 'card team-card' + (st.myTeam && st.myTeam.id === t.id ? ' hover' : '') },
      h('h3', null, t.name || t.area, st.myTeam && st.myTeam.id === t.id ? ' ' : '', st.myTeam && st.myTeam.id === t.id ? badge('우리 팀', 'info') : null),
      t.members.map(m => h('span', { class: 'member' + (m === me ? ' me' : '') }, m, (t.roles[m] || []).length ? ' · ' + (t.roles[m] || []).map(roleName).join('·').replace(/\(.*\)/, '') : ''))))));
  }

  // ── 3. 역할 안내 → 선택 ──
  function rolesStep() {
    const t = st.myTeam, acked = !!t.ack[me];
    const maxR = st.cfg.maxRolesPerStudent || 2, maxP = st.cfg.maxPerRole || 2;
    const holders = {}; t.members.forEach(m => (t.roles[m] || []).forEach(r => { if (m !== me) (holders[r] = holders[r] || []).push(m); }));
    let sel = new Set(myRoles());
    const box = h('div');
    function drawPick() {
      mount(box, h('p', { class: 'muted small' }, '한 사람이 최대 ' + maxR + '개 역할을 맡을 수 있고, 한 역할은 최대 ' + maxP + '명까지 맡을 수 있어요. (지금 ' + sel.size + '/' + maxR + '개 선택)'), h('div', { class: 'grid g3' }, st.cfg.roles.map(r => {
        const hs = holders[r.id] || [], full = hs.length >= maxP && !sel.has(r.id);
        return h('div', { class: 'role-card' + (sel.has(r.id) ? ' sel' : '') + (full ? ' taken' : ''), tabindex: full ? -1 : 0, role: 'checkbox', 'aria-checked': sel.has(r.id), onclick: () => {
          if (full) return toast('이 역할은 정원(' + maxP + '명)이 찼어요.', 'bad');
          if (sel.has(r.id)) sel.delete(r.id); else { if (sel.size >= maxR) return toast('역할은 최대 ' + maxR + '개까지만 고를 수 있어요. 다른 역할을 먼저 해제해 주세요.', 'bad'); sel.add(r.id); }
          drawPick();
        } },
          h('b', null, r.name), h('div', { class: 'muted small' }, r.desc), h('div', { class: 'small ' + (full ? 'bad' : 'muted') }, (hs.length + (sel.has(r.id) ? 1 : 0)) + '/' + maxP + '명' + (hs.length ? ' · ' + hs.join(', ') : '')), sel.has(r.id) ? h('div', { class: 'ok small' }, '✔ 내가 선택') : null);
      })),
        h('button', { class: 'btn primary', style: { marginTop: '12px' }, disabled: !acked, onclick: async () => { try { await rpc('tmPickRole', { aid, roleIds: [...sel] }); st = await rpc('tmPoll', { aid }); if (sel.size && st.myTeam && st.myTeam.open) return goMyPage(); toast('역할을 저장했어요 ✅', 'ok'); render(); } catch (e) { toast(e.message, 'bad'); } } }, '이 역할로 정했어요'));
    }
    drawPick();
    return h('div', { class: 'card', style: { marginTop: '14px' } }, h('h2', null, '🎭 역할 안내를 읽고 내 역할을 골라요'),
      h('div', { class: 'grid g2' }, st.cfg.roles.map(r => h('div', { class: 'card' }, h('h3', null, r.name, r.leader ? ' ' : '', r.leader ? badge('조장', 'warn') : null), h('p', { class: 'muted' }, r.desc), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: 0 } }, r.guide)))),
      acked ? h('p', { class: 'ok' }, '✔ 안내를 읽었다고 확인했어요.') : h('label', { class: 'chk' }, h('input', { type: 'checkbox', onchange: async e => { if (e.target.checked) { try { await rpc('tmAck', { aid }); st = await rpc('tmPoll', { aid }); render(); } catch (er) { toast(er.message, 'bad'); e.target.checked = false; } } } }), '모든 역할의 안내를 읽었어요. (확인해야 역할을 고를 수 있어요)'),
      box);
  }

  // 역할 활동지가 시작되는 곳에 그 역할의 안내를 보여 준다
  function roleGuideCard(roleId) {
    const r = st.cfg.roles.find(x => x.id === roleId); if (!r || !(r.guide || r.desc)) return null;
    return h('details', { class: 'note', open: true, style: { margin: '8px 0' } }, h('summary', null, h('b', null, '🧭 ' + r.name + ' 역할 안내')),
      r.desc ? h('p', { class: 'muted', style: { margin: '4px 0' } }, r.desc) : null, r.guide ? h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: '4px 0' } }, r.guide) : null);
  }
  // ── 4. 팀 작업 공간 ──
  async function workspace() {
    const t = st.myTeam;
    const tabs = [['plan', '📝 기획'], ...t.pages.filter(p => !p.open).map(p => [p.id, (myRoles().includes(p.roleId) ? '✏️ ' : '') + p.title.replace(' 활동지', '')])];
    tabs.push(['report', '📘 보고서·제출']);
    if (t.status === 'submitted') tabs.push(['peer', '⭐ 동료평가'], ['pres', '🎤 발표 피드백']);
    tabs.push(['quiz', '🧠 이해도 평가'], ['result', '🏁 결과']);
    if (inRolePhase()) tabs.unshift(['roles', '🎭 역할 확인·변경']);
    const cur = tabs.some(x => x[0] === pageId) ? pageId : 'plan';
    const body = h('div', { class: 'card' }, loadingEl());
    const out = h('div', null,
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'muted small' }, '팀원:'), t.members.map(m => h('span', { class: 'member' + (m === me ? ' me' : '') }, m + ' · ' + ((t.roles[m] || []).map(roleName).join('·') || '역할 없음')))),
      h('div', { class: 'page-tabs', role: 'tablist' }, tabs.map(([id, label]) => h('button', { class: 'page-tab' + (id === cur ? ' on' : ''), role: 'tab', onclick: () => { location.hash = '#/team/' + aid + '/' + id; } }, label))),
      inRolePhase() ? h('div', { class: 'note ok' }, '🎉 내 역할을 정했어요! 활동지가 열렸어요. 역할을 바꾸고 싶으면 [🎭 역할 확인·변경] 탭에서 바꿀 수 있어요.') : null,
      t.emptyRoles && t.emptyRoles.length ? h('div', { class: 'note warn' }, '⚠ 아직 프로젝트 과제가 준비되지 않은 역할이 있어요(' + t.emptyRoles.map(roleName).join(', ') + '). 선생님이 문항을 만들면 해당 활동지에 나타나요.') : null,
      t.status === 'submitted' ? h('div', { class: 'note ok' }, '✔ 팀 보고서를 제출했어요. 이제 내용은 수정할 수 없어요.') : null,
      body);
    (async () => {
      try {
        if (cur === 'roles') mount(body, rolesStep());
        else if (cur === 'report') mount(body, await reportTab());
        else if (cur === 'peer') mount(body, await peerTab());
        else if (cur === 'pres') mount(body, await presTab());
        else if (cur === 'quiz') mount(body, await quizTab());
        else if (cur === 'result') mount(body, await resultTab());
        else mount(body, pageTab(t.pages.find(p => p.id === cur)));
      } catch (e) { mount(body, h('p', { class: 'bad' }, e.message)); }
    })();
    return out;
  }

  function canEditPage(p) {
    const t = st.myTeam;
    if (t.status === 'submitted' || !t.open) return { ok: false, why: t.status === 'submitted' ? '제출 후에는 수정할 수 없어요.' : '지금은 수정할 수 없어요.' };
    if (p.open || myRoles().includes(p.roleId)) return { ok: true };
    if (t.iAmLeader) return { ok: true, byLeader: true };
    return { ok: false, why: '🔒 ' + roleName(p.roleId) + ' 담당만 작성할 수 있어요.' };
  }
  function pageTab(p) {
    const t = st.myTeam, perm = canEditPage(p);
    const owner = p.roleId ? t.members.filter(m => (t.roles[m] || []).includes(p.roleId)) : [];
    const pages = t.pages.filter(x => x.open).concat(t.pages.filter(x => !x.open)), pIdx = pages.findIndex(x => x.id === p.id);
    const mine = p.open || myRoles().includes(p.roleId);
    const wrap = h('div', { class: 'lp lp-team-page' },
      h('header', { class: 'lp-mission' + (mine ? '' : ' other') },
        h('div', { class: 'lp-mission-no', 'aria-hidden': 'true' }, String(pIdx + 1).padStart(2, '0')),
        h('div', null,
          h('div', { class: 'lp-eyebrow' }, 'MISSION ' + String(pIdx + 1).padStart(2, '0') + ' / ' + String(pages.length).padStart(2, '0')),
          h('h2', null, p.title),
          h('p', null, p.open ? '팀원 모두가 함께 쓰는 페이지예요. 누가 쓰고 있는지 실시간으로 보여요.' : '담당: ' + (owner.join(', ') || '아직 없음')),
          h('div', { class: 'lp-tags' }, h('span', null, p.open ? '👥 함께 쓰기' : mine ? '✏️ 내 역할' : perm.ok ? '🧐 조장 점검' : '👀 읽기 전용'), h('span', null, p.fields.filter(f => !f.optional).length + '칸'), h('span', { class: 'lp-page-prog' })))),
      p.roleId ? roleGuideCard(p.roleId) : null,
      perm.byLeader ? h('div', { class: 'note warn' }, '🧐 조장 점검 모드: 팀원의 오류를 고칠 수 있어요. 수정한 사람 표시가 남아요.') : null,
      !perm.ok ? h('div', { class: 'note' }, perm.why) : null);
    if (!p.fields.length) wrap.append(h('div', { class: 'note warn' }, '이 역할의 프로젝트 과제가 아직 준비되지 않았어요. 선생님이 과제를 올리면 여기에 나타나요.'));
    let leadHead = false, fieldNo = 0;
    p.fields.forEach(f => {
      const key = p.id + '.' + f.id, cur = t.fields[key] || { v: '', ver: 0 };
      const can = perm.ok && (!f.leaderOnly || t.iAmLeader);   // 🧐 조장 점검 칸은 조장만 쓴다
      let ta;
      if (f.type === 'select') { ta = h('select', { disabled: !can }, h('option', { value: '' }, '선택하세요'), (f.options || []).map(o => h('option', { value: o }, o))); ta.value = cur.v; }
      else if (f.type === 'url') ta = h('input', { class: 'input', type: 'url', inputmode: 'url', maxlength: 500, disabled: !can, spellcheck: 'false', placeholder: f.hint || 'https://…', value: cur.v });
      else ta = h('textarea', { rows: 5, maxlength: 8000, disabled: !can, spellcheck: 'false', placeholder: f.hint || '' }, cur.v);
      const who = h('div', { class: 'who' });
      const linkBox = f.type === 'url' ? h('div', { class: 'small', style: { margin: '4px 0' } }) : null;
      const paintLink = () => { if (!linkBox) return; const v = String(ta.value || '').trim(); linkBox.replaceChildren(...(/^https:\/\/\S+$/i.test(v) ? [safeLink(v, '🔗 새 창에서 열어 보기')] : [])); };
      const meta = { ta, who, ver: cur.ver, dirty: false, key, p, f };
      refs[key] = meta;
      const save = debounce(async () => {
        const v = ta.value;
        try {
          const r = await rpc('tmFieldSave', { aid, page: p.id, field: f.id, value: v, baseVer: meta.ver });
          if (r.conflict) {
            const choice = await modal({ title: '⚠ 같은 칸을 동시에 고쳤어요', body: [h('p', null, '다른 팀원이 먼저 저장했어요. 어떻게 할까요?'), h('b', null, (r.current.by || '') + ' 님의 내용'), h('pre', { style: { whiteSpace: 'pre-wrap' } }, r.current.v), h('b', null, '내 내용'), h('pre', { style: { whiteSpace: 'pre-wrap' } }, v)], actions: [{ label: '상대 내용 쓰기', value: 'theirs' }, { label: '둘 다 합치기', value: 'both' }, { label: '내 내용으로', kind: 'primary', value: 'mine' }], dismissable: false, wide: true });
            if (choice === 'theirs') { ta.value = r.current.v; meta.ver = r.current.ver; }
            else { ta.value = choice === 'both' ? r.current.v + '\n' + v : v; meta.ver = r.current.ver; save(); }
          } else { meta.ver = r.ver; meta.dirty = false; who.textContent = '✔ 저장됨'; }
        } catch (e) { who.textContent = '⚠ ' + e.message; }
      }, 1200);
      const onEdit = () => { meta.dirty = true; who.textContent = '✎ 입력 중…'; paintLink(); save(); sendPresence(p.id, f.id); markField(meta); };
      ta.addEventListener('input', onEdit); if (f.type === 'select') ta.addEventListener('change', onEdit);
      ta.addEventListener('sh-sync', () => { paintLink(); markField(meta); });
      ta.addEventListener('focus', () => { focusKey = key; sendPresence(p.id, f.id); clearInterval(presT); presT = setInterval(() => sendPresence(p.id, f.id), 6000); });
      ta.addEventListener('blur', () => { if (focusKey === key) focusKey = null; clearInterval(presT); save.flush(); });
      if (f.leaderOnly && !leadHead) { leadHead = true; wrap.append(h('h3', { class: 'lead-head' }, '🧐 조장 점검 ', h('span', { class: 'muted small' }, t.iAmLeader ? '(조장인 내가 쓰는 칸이에요)' : '(조장만 쓸 수 있어요. 담당 학생은 조장의 점검 결과를 읽어요)'))); }
      paintLink();
      fieldNo++;
      wrap.append(meta.card = h('div', { class: 'field lp-field' + (can ? '' : ' locked') + (f.leaderOnly ? ' lead-field' : '') + (String(cur.v || '').trim() ? ' done' : ''), style: { '--i': fieldNo - 1 } }, h('label', { class: 'lbl' }, h('span', { class: 'lp-fno', 'aria-hidden': 'true' }, fieldNo), f.label, f.required ? ' ' : '', f.required ? badge('필수', 'warn') : null), ta, linkBox, who, f.attach || f.dataFile ? fieldFilesBox(p, f, can) : null));
    });
    if (!p.open && !p.fields.some(f => f.attach || f.dataFile)) wrap.append(filesBox(p, perm));   // 문항 아래에 올리는 칸이 없는 페이지만 맨 아래에 모아서 올림
    paintPresence(); paintPageProg(wrap);
    return wrap;
  }
  // 칸을 채우면 번호가 초록 ✔로 바뀌고, 페이지 머리의 "채운 칸" 수가 올라가요
  function markField(meta) {
    if (!meta.card) return;
    meta.card.classList.toggle('done', !!String(meta.ta.value || '').trim());
    paintPageProg(meta.card.closest('.lp-team-page'));
  }
  function paintPageProg(wrap) {
    const el = wrap && wrap.querySelector('.lp-page-prog'); if (!el) return;
    const all = wrap.querySelectorAll('.lp-field:not(.lead-field)'), done = wrap.querySelectorAll('.lp-field.done:not(.lead-field)');
    el.textContent = '채운 칸 ' + done.length + ' / ' + all.length;
  }
  const sendPresence = (page, field) => rpc('tmPresence', { aid, page, field }).catch(() => { });
  function paintPresence() {
    const pres = (st.myTeam && st.myTeam.presence) || [];
    for (const [key, m] of Object.entries(refs)) {
      const other = pres.find(x => x.sid !== me && x.page === m.p.id && x.field === m.f.id);
      const cur = st.myTeam.fields[key];
      if (other) m.who.innerHTML = '', m.who.append(h('span', { class: 'typing' }, '✎ ' + other.sid + ' 님이 작성 중…'));
      else if (!m.dirty && cur && cur.by) m.who.textContent = '마지막 수정: ' + cur.by + (cur.byLeader ? ' (조장 수정)' : '');
    }
  }
  function patchFromPoll() {
    for (const m of Object.values(refs)) {
      const cur = st.myTeam.fields[m.key];
      if (cur && cur.ver > m.ver && document.activeElement !== m.ta && !m.dirty) { m.ta.value = cur.v; m.ver = cur.ver; m.ta.dispatchEvent(new Event('sh-sync')); }
    }
    paintPresence();
  }
  // 문항 바로 아래에 캡처·그림 파일 올리기(맨 마지막에 몰아서 올리지 않음)
  function fieldFilesBox(p, f, can) {
    const list = h('div', { class: 'thumbs' });
    const mine = () => ((st.myTeam.pageFiles || {})[p.id] || []).filter(x => x.field === f.id);
    const countEl = h('span', { class: 'muted small' });
    async function draw() {
      const files = mine(); countEl.textContent = files.length ? files.length + '개 올림 (최대 4개)' : '아직 올린 파일이 없어요';
      const items = [];
      for (const fl of files) {
        const del = can ? h('button', { class: 'btn sm', 'aria-label': '이 파일 빼기', onclick: async () => { try { await rpc('tmDetach', { aid, page: p.id, fileId: fl.id }); st = await rpc('tmPoll', { aid }); draw(); } catch (e) { toast(e.message, 'bad'); } } }, '✕ 빼기') : null;
        if (/^image\//.test(fl.mime)) { let src = ''; try { src = await fileDataUrl(fl.id); } catch (e) { } items.push(h('div', null, h('img', { alt: fl.name, src }), h('div', { class: 'small muted' }, fl.by), del)); }
        else items.push(h('div', null, fileButtons([fl]), h('div', { class: 'small muted' }, fl.by), del));
      }
      mount(list, ...items);
    }
    const accept = [f.attach ? 'image/*,application/pdf' : '', f.dataFile ? '.csv,.xlsx,.xls' : ''].filter(Boolean).join(',');
    const what = [f.attach ? '사진·PDF' : '', f.dataFile ? 'CSV·엑셀' : ''].filter(Boolean).join(' / ');
    const inp = h('input', { type: 'file', accept, disabled: !can, 'aria-label': what + ' 올리기', onchange: async () => {
      const file = inp.files[0]; if (!file) return;
      try { const kind = f.dataFile && /\.(csv|xlsx|xls)$/i.test(file.name) ? 'qdata' : 'teamfile'; const r = await uploadFile(file, { kind, aid, team: st.myTeam.id }); await rpc('tmAttach', { aid, page: p.id, fileId: r.id, field: f.id }); toast('이 문항에 파일을 붙였어요 📎', 'ok'); st = await rpc('tmPoll', { aid }); draw(); } catch (e) { toast(e.message, 'bad'); }
      inp.value = '';
    } });
    draw();
    return h('div', { class: 'attach-box', style: { margin: '6px 0' } }, h('div', { class: 'row small' }, h('b', null, '📎 이 문항의 파일 (' + what + ')'), countEl), inp, list);
  }
  function filesBox(p, perm) {
    const files = (st.myTeam.pageFiles || {})[p.id] || [];
    const list = h('div', { class: 'thumbs' });
    (async () => { for (const f of files) { if (/^image\//.test(f.mime)) { list.append(h('div', null, h('img', { alt: f.name, src: await fileDataUrl(f.id).catch(() => '') }), h('div', { class: 'small muted' }, f.by), perm.ok ? h('button', { class: 'btn sm', onclick: async () => { await rpc('tmDetach', { aid, page: p.id, fileId: f.id }).catch(e => toast(e.message, 'bad')); st = await rpc('tmPoll', { aid }); render(); } }, '삭제') : null)); } else list.append(h('div', null, h('button', { class: 'btn sm', onclick: async () => { const b = await fileBlob(f.id); download(f.name, b.blob); } }, '📎 ' + f.name))); } })();
    const inp = h('input', { type: 'file', accept: 'image/*,application/pdf', disabled: !perm.ok, onchange: async () => {
      const f = inp.files[0]; if (!f) return;
      try { const r = await uploadFile(f, { kind: 'teamfile', aid, team: st.myTeam.id }); await rpc('tmAttach', { aid, page: p.id, fileId: r.id }); toast('파일을 붙였어요 📎', 'ok'); st = await rpc('tmPoll', { aid }); render(); } catch (e) { toast(e.message, 'bad'); }
    } });
    return h('div', { class: 'field' }, h('label', { class: 'lbl' }, '결과 파일·그림 (이미지는 보고서에 그림 그대로 들어가요)'), inp, list);
  }

  // ── 보고서 / 제출 ──
  async function compose(forPdf) {
    const t = st.myTeam;
    const node = h('div', { class: forPdf ? 'report-doc' : 'report-doc-view' }, h('h1', null, st.title + ' — ' + t.area + ' 팀 보고서'), h('p', null, '팀 ' + t.id + ' · 팀원 ' + t.members.map(m => m + '(' + ((t.roles[m] || []).map(roleName).join('·') || '-') + ')').join(', ')));
    for (const p of t.pages) {
      node.append(h('h2', null, p.title));
      for (const f of p.fields) {
        const v = (t.fields[p.id + '.' + f.id] || {}).v || ''; const fl = ((t.pageFiles || {})[p.id] || []).filter(x => x.field === f.id);
        if (f.optional && !v.trim() && !fl.length) continue;
        node.append(h('div', { class: 'qa' }, h('b', null, f.label), h('pre', null, v || '(작성 안 함)')));
        for (const x of fl) if (/^image\//.test(x.mime)) { try { node.append(h('img', { class: 'report-img', src: await fileDataUrl(x.id), alt: x.name })); } catch (e) { } } else node.append(h('p', null, '첨부 파일: ' + x.name));   // 그 문항 바로 아래에 그림 그대로
      }
      for (const f of ((t.pageFiles || {})[p.id] || []).filter(x => !x.field)) if (/^image\//.test(f.mime)) { try { node.append(h('img', { class: 'report-img', src: await fileDataUrl(f.id), alt: f.name })); } catch (e) { } } else node.append(h('p', null, '첨부 파일: ' + f.name));
    }
    return node;
  }
  async function reportTab() {
    const t = st.myTeam;
    const preview = h('div', { class: 'card', style: { background: '#fff', color: '#111', overflow: 'auto' } }, await compose(false));
    const prog = t.progress;
    return h('div', null, h('h2', null, '📘 팀 보고서'), h('p', { class: 'muted' }, '각 역할이 쓴 내용이 그대로 모여 보고서가 돼요. (새로 지어내지 않아요)'),
      h('div', { class: 'row' }, badge('작성률 ' + Math.round(prog * 100) + '%'),
        t.status === 'submitted' ? [badge('제출 완료 ' + fmtDate(t.submittedAt), 'ok'), t.pdfId ? h('button', { class: 'btn sm', onclick: async () => { const f = await fileBlob(t.pdfId); download('팀보고서.pdf', f.blob); } }, '📄 PDF') : null]
          : (t.iAmLeader ? h('button', { class: 'btn hot', onclick: submitReport }, '보고서 제출 (조장) 🚀') : badge('제출은 조장만 할 수 있어요', 'warn'))),
      preview);
    async function submitReport() {
      if (!(await confirmBox('제출하면 팀 전체가 더 이상 수정할 수 없어요. 팀원 점검은 끝났나요?', '제출하기', 'hot'))) return;
      try {
        toast('보고서를 PDF로 만드는 중…');
        const node = await compose(true); node.classList.add('offscreen'); document.body.append(node);
        await new Promise(r => setTimeout(r, 200));
        let pdf; try { pdf = await domToPdf(node); } finally { node.remove(); }
        let r = await rpc('tmSubmit', { aid, pdfB64: pdf.b64 });
        if (r.needForce) { if (!(await confirmBox('비어 있는 칸이 있어요:\n' + r.missing.slice(0, 8).join('\n') + '\n그래도 제출할까요?', '그래도 제출', 'danger'))) return; r = await rpc('tmSubmit', { aid, pdfB64: pdf.b64, force: true }); }
        confetti(); toast('제출 완료! 🎉', 'ok'); st = await rpc('tmPoll', { aid }); render();
      } catch (e) { toast(e.message, 'bad'); }
    }
  }

  // ── 동료평가 ──
  async function peerTab() {
    const d = await rpc('peerGet', { aid });
    const ans = { mate: JSON.parse(JSON.stringify((d.saved && d.saved.mate) || {})), class: JSON.parse(JSON.stringify((d.saved && d.saved.class) || {})) };
    const comment = Object.assign({}, (d.saved && d.saved.comment) || {});
    const section = (title, id, items, store) => h('div', { class: 'card', style: { marginBottom: '12px' } }, h('h3', null, title), items.map(q => {
      return h('div', { class: 'field' }, h('b', null, q.prompt), h('div', { class: 'row', style: { marginTop: '6px' } }, q.levels.map(l => h('label', { class: 'choice' }, h('input', { type: 'radio', name: id + q.id, checked: (store[q.id]) === l.score, onchange: () => { store[q.id] = l.score; } }), l.score + '점 · ' + l.desc))));
    }));
    const body = h('div', null, h('h2', null, '⭐ 동료평가'), h('p', { class: 'muted' }, '솔직하고 공정하게 평가해 주세요. 점수는 평가 기준에 있는 값만 선택할 수 있어요. (평가는 비공개로 집계돼요)'), d.saved ? h('div', { class: 'note ok' }, '이미 제출했어요. 수정해서 다시 제출할 수 있어요.') : null);
    d.mates.forEach(m => { ans.mate[m] = ans.mate[m] || {}; body.append(section('👤 조원 ' + m + ' (' + ((st.myTeam.roles[m] || []).map(roleName).join('·') || '팀원') + ')', 'm' + m, d.items.mate, ans.mate[m])); });
    d.teams.forEach(t => { ans.class[t.id] = ans.class[t.id] || {}; body.append(section('🎤 ' + t.area + ' 팀 발표', 'c' + t.id, d.items.class, ans.class[t.id])); });
    if (!d.mates.length && !d.teams.length) body.append(h('p', { class: 'muted' }, '학생이 평가할 항목이 없어요.'));
    body.append(h('label', { class: 'lbl' }, '하고 싶은 말 (선택, 선생님만 봐요)'), h('textarea', { rows: 3, maxlength: 400, onInput: e => { comment.all = e.target.value; } }, comment.all || ''),
      h('button', { class: 'btn primary', style: { marginTop: '12px' }, onclick: async () => { try { await rpc('peerSubmit', { aid, mate: ans.mate, class: ans.class, comment }); confetti(); toast('평가를 제출했어요 👏', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '평가 제출'));
    return body;
  }

  // ── 발표 피드백 ──
  async function presTab() {
    const d = await rpc('presMine', { aid });
    const box = h('div', null, h('h2', null, '🎤 발표'));
    // 우리 팀 발표 녹음: 발표하는 팀원이 휴대폰·노트북으로 녹음. 교사의 피드백 녹음과는 따로 저장되고 교사 화면에서 합쳐져요.
    const mine = h('div', { class: 'card ai-zone', style: { marginBottom: '14px' } });
    const drawMine = recs => mount(mine, h('h3', null, '🎙 우리 팀 발표 녹음'),
      h('p', { class: 'muted' }, '발표하는 사람이 [녹음 시작]을 누르고 발표하세요. 말한 내용이 글로 바뀌고, [저장]하면 선생님 화면의 우리 팀 발표 내용 칸에 들어가요. 소리 파일은 저장하지 않고 글만 암호화해서 저장해요. 선생님의 피드백은 선생님이 따로 녹음하세요.'),
      recCard({ saveLabel: '발표 내용 저장', placeholder: '발표를 녹음하면 여기에 글로 쌓여요. 잘못 인식된 부분은 고쳐도 돼요.', onSave: async text => { await rpc('presStudentSave', { aid, transcript: text }); toast('발표 내용을 저장했어요 🎙', 'ok'); const d2 = await rpc('presMine', { aid }); drawMine(d2.recs || []); } }),
      recs.length ? h('div', { style: { marginTop: '10px' } }, h('b', { class: 'small' }, '저장한 발표 기록 ' + recs.length + '건'), recs.map(r => h('details', null, h('summary', null, fmtDate(r.t) + ' · ' + r.by), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, r.summary), h('details', null, h('summary', { class: 'muted small' }, '받아 적은 원문'), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' }, class: 'small' }, r.transcript))))) : null);
    drawMine(d.recs || []);
    box.append(mine, h('h3', null, '다른 팀 발표 피드백'), h('p', { class: 'muted' }, '다른 팀의 발표를 보며 잘한 점과 보완할 점을 남겨 주세요.'));
    d.teams.forEach(t => {
      const ta = h('textarea', { rows: 3, maxlength: 600, placeholder: '잘한 점 / 보완할 점' }, t.text);
      box.append(h('div', { class: 'card', style: { marginBottom: '10px' } }, h('h3', null, (t.name || t.area) + ' 팀'), ta, h('button', { class: 'btn sm primary', style: { marginTop: '8px' }, onclick: async () => { try { await rpc('presSave', { aid, teamId: t.id, text: ta.value, public: false }); toast('저장했어요', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '저장')));
    });
    if (st.myTeam.feedback && st.myTeam.feedback.length) box.append(h('div', { class: 'card ai-zone' }, h('h3', null, '💌 우리 팀이 받은 피드백'), st.myTeam.feedback.map(f => h('p', null, badge(f.by), ' ', f.text))));
    return box;
  }

  // ── 이해도 평가(하위 수행평가로 이동) ──
  async function quizTab() {
    const { items } = await rpc('myDashboard');
    const q = items.find(x => x.parent === aid);
    return h('div', null, h('h2', null, '🧠 내 역할 이해도 평가'), h('p', { class: 'muted' }, '내 역할에 대해 얼마나 이해했는지 확인하는 평가예요. 이 시간에는 생성형 AI와 다른 창을 쓸 수 없고, 이탈은 기록돼요.'),
      !q ? h('div', { class: 'note' }, '아직 열리지 않았어요. 선생님이 시작을 알리면 여기서 시작해요.') :
        h('div', { class: 'card' }, h('h3', null, q.title), h('div', { class: 'row' }, badge(q.mine === 'submitted' ? '제출 완료' : q.mine === 'working' ? '작성 중' : '시작 전', q.mine === 'submitted' ? 'ok' : ''), q.released && q.score != null ? badge('내 점수 ' + q.score + '/' + q.points, 'ok') : null),
          h('a', { class: 'btn primary', style: { marginTop: '10px' }, href: q.mine === 'submitted' && q.released ? '#/r/' + q.id : '#/a/' + q.id }, q.mine === 'submitted' ? (q.released ? '결과 보기' : '제출 완료') : (q.mine === 'working' ? '이어서 하기' : '시작하기 🚀'))));
  }

  // ── 결과 ──
  async function resultTab() {
    const r = await rpc('tmResult', { aid });
    if (!r.released) return h('div', { class: 'center' }, h('h2', null, '아직 결과가 공개되지 않았어요 ⏳'), h('p', { class: 'muted' }, '선생님이 평가를 마치면 여기에 나타나요.'));
    const row = r.row, labels = { report: '팀 보고서', adj: '개인 조정', quiz: '이해도 점검(별도)', quizCut: '이해도 점검에서 못 받은 점수(차감)', peer: '동료평가', process: '과정 평가(별도)', processCut: '과정 평가에서 못 받은 점수(차감)' };
    return h('div', null, h('h2', null, '🏁 내 결과'),
      h('div', { class: 'center' }, h('div', { class: 'score-big grad' }, (row ? row.total : '-') + ' 점')),
      row ? h('div', { class: 'grid g3' }, Object.entries(row.parts).filter(([k, v]) => v != null && !(k === 'adj' && v === 0) && !(k === 'quizCut' && !v) && !(k === 'processCut' && !v)).map(([k, v]) => h('div', { class: 'card center' }, h('div', { class: 'muted small' }, labels[k]), h('div', { class: 'score-big' }, v)))) : null,
      r.feedback ? h('div', { class: 'card', style: { marginTop: '12px' } }, h('h3', null, '💬 팀 피드백'), h('p', { style: { whiteSpace: 'pre-wrap' } }, r.feedback)) : null,
      h('h3', { style: { marginTop: '18px' } }, '🗂 나의 차시별 과정 기록'), h('p', { class: 'muted small' }, '선생님이 차시마다 남긴 기록을 그대로 모았어요. 기본 점수는 4점이에요.'),
      h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['차시', '활동', '참여도', '선생님 기록'].map(x => h('th', null, x)))), h('tbody', null, r.process.map(l => h('tr', null, h('td', null, l.n), h('td', null, l.title), h('td', null, l.score), h('td', { class: 'wrap' }, l.note || '-')))))));
  }

  // ── 폴링 ──
  await render();
  applyFresh = n => { if (destroyed) return; st = n; if (phaseSig() !== sig) { if (!focusKey) render(); } else if (st.myTeam && st.myTeam.open) patchFromPoll(); };
  ready = true; if (pending) { const n = pending; pending = null; applyFresh(n); }
  timer = setInterval(async () => {
    if (destroyed || document.hidden) return;
    try {
      const n = await rpc('tmPoll', { aid }); st = n;
      if (phaseSig() !== sig) { if (!focusKey) render(); } else if (st.myTeam && st.myTeam.open) patchFromPoll();
    } catch (e) { /* 일시 오류 무시 */ }
  }, 7000);
  return () => { destroyed = true; clearInterval(timer); clearInterval(presT); };
}
