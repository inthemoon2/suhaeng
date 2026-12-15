import { h, mount, toast, modal, promptBox, confirmBox, loadingEl, badge, ring, confetti, fmtDur, fmtDate, fmtTime, TYPE_INFO, debounce, safeLink, download } from './ui.js';
import { rpc, rpcSWR, uploadFile, fileDataUrl, fileBlob } from './api.js';
import { createGuard, preflightCheck } from './guard.js';
import { domToPdf, fileButtons } from './files.js';
import { getUser } from './main.js';

// ───────────────── 학생 홈: 한 학기 수행평가 한눈에 ─────────────────
const AI_PW_HINT = '🧪 테스트 안내: 비밀번호는 test 예요.';

export async function homeView(root) {
  let alive = true;
  const first = await rpcSWR('myDashboard', {}, r => { if (alive) paint(r.items); });   // 이전 결과를 바로 보여 주고 뒤에서 새로 고침
  const u = getUser();
  // 세특에 쓰고 싶은 평가 고르기
  const wishBox = h('div', { class: 'card', style: { marginTop: '18px' } });
  (async () => {
    try {
      const { items: all, wish } = await rpc('setukWishGet');
      if (!all.length) return;
      const picks = new Set(wish ? wish.aids : []);
      const note = h('textarea', { rows: 2, maxlength: 400, placeholder: '예) 희망 진로가 데이터 분석이라 1번 평가를 중심으로 써 주세요 (선택)' }, wish ? wish.note : '');
      mount(wishBox, h('h3', null, '📝 세특에 담고 싶은 평가 고르기'), h('p', { class: 'muted small' }, '학교생활기록부 세부능력 및 특기사항(세특)에 쓰고 싶은 수행평가만 골라 주세요. 선생님이 참고해 작성해요. 고르지 않으면 선생님이 정해요. 언제든 바꿀 수 있어요.'),
        all.map(x => h('label', { class: 'chk', style: { display: 'block', margin: '4px 0' } }, h('input', { type: 'checkbox', checked: picks.has(x.id), onchange: e => e.target.checked ? picks.add(x.id) : picks.delete(x.id) }), ' ' + x.title)),
        h('label', { class: 'lbl' }, '강조하고 싶은 점 (선택)'), note,
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn primary', onclick: async () => { try { const r = await rpc('setukWishSet', { aids: [...picks], note: note.value }); toast('저장했어요 (' + r.n + '개 선택)', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '💾 저장'), wish ? h('span', { class: 'muted small' }, '이전에 저장한 선택이 있어요') : null));
    } catch (e) { /* 선택 기능을 못 불러와도 홈은 그대로 */ }
  })();
  function paint(items) {
    const main = items.filter(x => !x.parent);
    const done = main.filter(x => x.mine === 'submitted' || x.mine === 'done').length;
  mount(root,
      h('div', { class: 'row sp' },
        h('div', null, h('h1', null, '안녕하세요, ', h('span', { class: 'grad' }, u.sid), ' 님 👋'), h('p', { class: 'muted' }, '이번 학기 수행평가를 여기서 한눈에 볼 수 있어요.')),
        h('div', { class: 'row' }, ring(main.length ? done / main.length : 0, done + '/' + main.length, 84), h('span', { class: 'muted small' }, '제출 완료'))),
      main.length ? h('div', { class: 'grid g2' }, main.map(card)) : h('div', { class: 'card center' }, h('h3', null, '아직 열린 수행평가가 없어요 🌱'), h('p', { class: 'muted' }, '선생님이 수행평가를 열면 여기에 나타나요.')),
      wishBox);
  }
  paint(first.items);
  return () => { alive = false; };
  function card(a) {
    const ti = TYPE_INFO[a.type];
    const closed = a.status === 'closed';
    let label, href, kind = 'primary';
    if (a.type === 'team') { label = '프로젝트 열기 🚀'; href = '#/team/' + a.id; }
    else if (a.mine === 'submitted') { label = a.released ? '결과 보기 🎉' : '제출 완료 ✔'; href = a.released ? '#/r/' + a.id : '#/a/' + a.id; kind = a.released ? 'hot' : ''; }
    else if (a.mine === 'working') { label = '이어서 하기 ✏️'; href = '#/a/' + a.id; }
    else { label = closed ? '마감됨' : '시작하기 🚀'; href = closed ? null : '#/a/' + a.id; }
    const el = h('div', { class: 'card hover', style: { '--acc': ti.color }, onclick: () => href && (location.hash = href) },
      h('div', { class: 'row' }, h('div', { class: 'type-badge' }, ti.icon), h('div', { class: 'grow' }, h('h3', null, a.title), h('div', { class: 'row' }, badge(ti.name), a.due ? badge('마감 ' + a.due) : null, a.score != null ? badge('내 점수 ' + a.score + ' / ' + a.points, 'ok') : null))),
      h('p', { class: 'muted' }, ti.desc),
      a.type === 'team'
        ? h('div', { class: 'row', style: { marginTop: '8px' } },
          h('button', { class: 'btn', title: '진로를 입력하고 역할을 골라요', onclick: e => { e.stopPropagation(); location.hash = '#/team/' + a.id + '/setup'; } }, '🧭 진로·역할 선택'),
          h('button', { class: 'btn ' + kind, title: '팀이 정해지고 팀원 모두 역할을 고르면 열려요', onclick: e => { e.stopPropagation(); location.hash = '#/team/' + a.id; } }, label))
        : h('button', { class: 'btn ' + kind, disabled: !href, style: { marginTop: '8px' } }, label));
    return el;
  }
}

// ───────────────── 수행평가 응시 ─────────────────
export async function attemptView(root, aid) {
  let view = null, guard = null, beatT = null, timerT = null, destroyed = false, saveStatus = null, lastSaved = 0, busy = false;
  let dirty = {}, evDirty = null, pdfBlob = null;
  const info = await rpc('attemptInfo', { aid });
  const cleanup = () => { destroyed = true; clearInterval(beatT); clearInterval(timerT); flushSave(); if (guard) guard.destroy(); };

  if (info.mine === 'submitted') { await submittedScreen(); return cleanup; }
  if (info.status !== 'open' && !info.started) { mount(root, h('div', { class: 'card center' }, h('h2', null, '마감된 수행평가예요'), h('a', { class: 'btn', href: '#/' }, '돌아가기'))); return cleanup; }

  const resuming = info.started;
  const steps = [['🧭', '단계별 미션', '한 단계씩 풀어요. 다음 단계는 앞 단계를 마쳐야 열려요.'], ['💾', '자동 저장', '쓰는 내용은 몇 초마다 저장돼요. 창을 닫아도 이어서 할 수 있어요.']];
  if (info.hasAI) steps.push(['🤖', 'AI 활용 구간', '선생님이 열어 준 구간에서만 생성형 AI를 쓸 수 있어요. 시작·종료 비밀번호가 필요해요.']);
  if (info.leaveDetect) steps.push(['🔒', '이탈 감지', '다른 창·탭으로 나가거나 복사·붙여넣기를 하면 기록돼요.']);
  steps.push(['🏁', '최종 제출', '마지막 미션에서 제출하면 답안이 PDF로 저장돼요.']);
  mount(root, h('div', { class: 'lp' },
    h('section', { class: 'lp-hero' },
      h('div', { class: 'lp-shapes', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
      h('div', { class: 'lp-hero-in' },
        h('div', { class: 'lp-eyebrow' }, resuming ? 'MISSION CONTINUE' : 'MISSION BRIEFING'),
        h('h1', null, info.title), info.intro ? h('p', { class: 'lp-lead' }, info.intro) : null,
        h('div', { class: 'lp-stats' },
          h('div', null, h('b', null, info.qCount), h('span', null, '문항')),
          h('div', null, h('b', null, info.points), h('span', null, '점 만점')),
          info.durationMin ? h('div', null, h('b', null, info.durationMin), h('span', null, '분' + (info.roleCount ? ' (역할 ' + info.roleCount + '개)' : ''))) : null),
        h('div', { class: 'lp-tags' }, info.leaveDetect ? h('span', null, '🔒 이탈 감지') : null, info.hasAI ? h('span', null, '🤖 AI 활용 구간 있음') : null),
        h('button', { class: 'btn lp-cta', onclick: begin }, resuming ? '이어서 하기 ▶' : '미션 시작하기 🚀'),
        h('p', { class: 'lp-sub' }, resuming ? '쓰던 내용 그대로 이어서 할 수 있어요.' : '준비가 되면 시작 버튼을 눌러 주세요.'))),
    h('section', { class: 'lp-how' }, h('h2', null, '이렇게 진행돼요'),
      h('div', { class: 'lp-steps' }, steps.map(([ic, t, d], i) => h('div', { class: 'lp-step', style: { '--i': i } }, h('div', { class: 'lp-step-ic' }, ic), h('b', null, (i + 1) + '. ' + t), h('p', null, d)))))));

  async function begin() {
    if (!(await preflightCheck({ title: info.title, leaveDetect: info.leaveDetect, hasAI: info.hasAI, limitMin: info.durationMin }))) return;
    let startPw;
    for (let t = 0; t < 3; t++) {
      try { const r = await rpc('attemptStart', { aid, startPw }); setView(r.view); break; }
      catch (e) { if (e.code === 'PW') { startPw = await promptBox('선생님이 알려 준 시작 비밀번호', { type: 'password', title: '시작 비밀번호' }); if (startPw == null) return; } else { toast(e.message, 'bad'); return; } }
    }
    if (!view) return;
    guard = createGuard({ report: (type, detail, severity, ms) => rpc('eventLog', { aid, type, detail, severity, ms }).catch(() => { }), onFullscreenLost: () => showFsOverlay() });
    const wasStopped = !!(view.testMode && view.paused);   // 테스트 모드에서 일부러 멈췄다가 돌아온 경우는 이탈로 기록하지 않는다
    if (resuming && info.leaveDetect && !wasStopped) rpc('eventLog', { aid, type: 'hidden', detail: '재접속(새로고침 또는 다시 열기)', severity: 'violation' }).catch(() => { });
    if (wasStopped) await setPause(false);
    await applyMode();
    beatT = setInterval(() => rpc('beat', { aid, away: guard.away, stage: view.nav.cur }).catch(() => { }), 10000);
    rpc('beat', { aid, away: false, stage: view.nav.cur }).catch(() => { });
    timerT = setInterval(tick, 500);
    draw();
  }
  async function applyMode() {
    if (!view.leaveDetect) return;
    if (view.mode === 'ai') await guard.deactivate(); else await guard.activate({ fullscreen: true });
  }
  let pausedAtMs = 0;   // 테스트 모드: 경고창이 떠 있는 동안 화면 시간을 멈춘다
  async function setPause(on) {
    try {
      const r = await rpc('attemptPause', { aid, on });
      if (r.deadline) view.deadline = r.deadline;
      if (on) pausedAtMs = Date.now() + skew(); else pausedAtMs = 0;
    } catch (e) { pausedAtMs = 0; toast(e.message, 'bad'); }
  }
  // 테스트 모드: 시험을 멈추고 목록으로 나간다. 답안은 저장하고 시간은 멈춘 채로 두며, [이어서 하기]로 들어오면 멈춘 만큼 마감이 늦춰진다.
  async function stopExam() {
    if (!view || !view.testMode) return;
    try { await flushSave(); await setPause(true); } catch (e) { /* 저장 실패해도 나갈 수 있게 */ }
    const ov = document.getElementById('fs-ov'); if (ov) ov.remove();
    toast('시험을 멈췄어요. 목록에서 [이어서 하기]로 계속할 수 있어요.', 'ok');
    location.hash = '#/';
  }
  function showFsOverlay() {
    if (document.getElementById('fs-ov')) return;
    const close = async () => { ov.remove(); if (view && view.testMode) await setPause(false); };
    const ov = h('div', { class: 'overlay', id: 'fs-ov' }, h('div', { class: 'modal' }, h('h3', null, '⚠ 전체화면이 해제되었어요'),
      h('p', null, '이 기록은 선생님에게 전달돼요. 다시 전체화면으로 돌아가 계속 풀어 주세요.'),
      view && view.testMode ? h('p', { class: 'small muted' }, '🧪 테스트 모드: 이 창이 떠 있는 동안 시간이 멈춰 있어요.') : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: async () => { await guard.refullscreen(); await close(); } }, '전체화면으로 돌아가기'),
        view && view.testMode ? h('button', { class: 'btn', onclick: close }, '취소 (테스트)') : null,
        view && view.testMode ? h('button', { class: 'btn danger', title: '시험을 잠시 멈추고 목록으로 나가요. 작성한 내용은 저장되고 시간은 멈춰 있어요. 목록에서 [이어서 하기]로 다시 들어오세요.', onclick: stopExam }, '⏸ 시험 멈추기 (테스트)') : null)));
    document.body.append(ov);
    if (view && view.testMode) setPause(true);
  }

  // ── 저장 ──
  let photoDirty = {}, fileDirty = {};
  const doSave = async () => {
    if (!view || view.status !== 'working' || (!Object.keys(dirty).length && !evDirty && !Object.keys(photoDirty).length && !Object.keys(fileDirty).length)) return;
    const answers = dirty, evidence = evDirty ? { [evDirty.stage]: evDirty.data } : undefined, photos = photoDirty, files = fileDirty;
    dirty = {}; photoDirty = {}; fileDirty = {}; const ev0 = evDirty; evDirty = null;
    try { setSave('저장 중…'); const r = await rpc('attemptSave', { aid, answers, evidence, photos, files }); lastSaved = r.savedAt; setSave('저장됨 ✓ ' + fmtTime(r.savedAt)); adoptDeadline(r.deadline); }
    catch (e) { Object.assign(dirty, answers, dirty); Object.assign(photoDirty, photos, photoDirty); Object.assign(fileDirty, files, fileDirty); if (!evDirty) evDirty = ev0; setSave('⚠ 저장 실패: ' + e.message); if (e.code === 'TIME') toast(e.message, 'bad'); }
  };
  const saveSoon = debounce(doSave, 1500);
  async function flushSave() { saveSoon.cancel(); await doSave(); }
  function setSave(t) { if (saveStatus) saveStatus.textContent = t; }

  // ── 시간 ──
  let timerEl = null, autoSubmitted = false, lastDlCheck = 0;
  // 교사가 시험 시간을 조정하면 새 마감 시각을 받아 온다(저장할 때, 그리고 끝나기 2분 전부터 15초마다 확인)
  function adoptDeadline(d) {
    if (!d || !view || view.status !== 'working' || d === view.deadline || pausedAtMs) return;
    const more = d > view.deadline;
    view.deadline = d; autoSubmitted = false;
    toast(more ? '⏱ 선생님이 시험 시간을 늘려 주셨어요.' : '⏱ 선생님이 시험 시간을 조정하셨어요.', more ? 'ok' : 'bad');
  }
  async function checkDeadline() {
    lastDlCheck = Date.now();
    try { const r = await rpc('attemptTime', { aid }); if (r.status === 'working') adoptDeadline(r.deadline); } catch (e) { /* 네트워크 오류는 다음에 다시 */ }
  }
  function tick() {
    if (!view || !view.deadline || !timerEl) return;
    const left = (view.deadline - (pausedAtMs || (Date.now() + skew()))) / 1000;
    if (left < 120 && !pausedAtMs && view.status === 'working' && Date.now() - lastDlCheck > 15000) checkDeadline();
    timerEl.textContent = '⏱ ' + fmtDur(left); timerEl.classList.toggle('low', left < 300);
    if (left <= 0 && !pausedAtMs && !autoSubmitted && view.status === 'working') {
      autoSubmitted = true;
      checkDeadline().then(() => { if (view.status === 'working' && (view.deadline - (Date.now() + skew())) / 1000 <= 0) { toast('시간이 끝나 자동으로 제출해요.', 'bad'); submit(true); } });
    }
  }
  let skewMs = 0;
  const skew = () => skewMs;
  function setView(v) { view = v; skewMs = v.serverNow - Date.now(); }
  let drawAt = Date.now();

  // ── 화면 ──
  function qInput(q) {
    const cur = view.answers[q.id] != null ? view.answers[q.id] : '';
    const onIn = v => { view.answers[q.id] = v; dirty[q.id] = v; setSave('입력 중…'); saveSoon(); markDone(q); };
    const withPhoto = node => q.photo || q.dataFile ? h('div', null, node, q.photo ? photoBox(q) : null, q.dataFile ? dataBox(q) : null) : node;
    if (q.type === 'mcq') return withPhoto(h('div', null, (q.choices || []).map((c, i) => h('label', { class: 'choice' }, h('input', { type: 'radio', name: q.id, checked: String(cur) === String(i), onchange: () => onIn(String(i)) }), c))));
    const el = q.type === 'short' ? h('input', { class: 'input', value: cur, maxlength: 300, autocomplete: 'off', spellcheck: 'false' }) : h('textarea', { rows: 7, maxlength: 8000, spellcheck: 'false', autocomplete: 'off' }, cur);
    const cnt = h('span', { class: 'muted small' }, (cur.length || 0) + '자');
    el.addEventListener('input', () => { cnt.textContent = el.value.length + '자'; onIn(el.value); });
    return withPhoto(h('div', null, el, q.type === 'long' ? cnt : null));
  }
  // 📷 문항 바로 아래에 사진(캡처·풀이 사진) 올리기 — 문항당 3장
  function photoBox(q) {
    view.photos = view.photos || {};
    const ids = () => view.photos[q.id] = view.photos[q.id] || [];
    const list = h('div', { class: 'thumbs' }), count = h('span', { class: 'muted small' });
    const push = () => { photoDirty[q.id] = ids().slice(); setSave('입력 중…'); saveSoon(); markDone(q); };
    async function draw() {
      count.textContent = ids().length ? ids().length + '장 올림 (최대 3장)' : '아직 올린 사진이 없어요';
      mount(list, await Promise.all(ids().map(async id => h('div', null, h('img', { alt: '문항 ' + q.id + ' 사진', src: await fileDataUrl(id).catch(() => '') }), h('br'), h('button', { class: 'btn sm', 'aria-label': '이 사진 빼기', onclick: () => { view.photos[q.id] = ids().filter(x => x !== id); push(); draw(); } }, '✕ 빼기')))));
    }
    const file = h('input', { type: 'file', accept: 'image/*', 'aria-label': '이 문항에 올릴 사진', onchange: async () => {
      const f = file.files[0]; if (!f) return;
      if (ids().length >= 3) { file.value = ''; return toast('사진은 문항마다 3장까지 올릴 수 있어요.', 'bad'); }
      try { const r = await uploadFile(f, { kind: 'qphoto', aid }); ids().push(r.id); push(); await draw(); toast('사진을 올렸어요 📷', 'ok'); } catch (e) { toast(e.message, 'bad'); }
      file.value = '';
    } });
    draw();
    return h('div', { class: 'attach-box', style: { margin: '8px 0' } }, h('div', { class: 'row small' }, h('b', null, '📷 이 문항의 사진'), count), file, list);
  }
  // 📎 CSV·엑셀 파일 올리기 — 문항당 2개
  function dataBox(q) {
    view.files = view.files || {};
    const items = () => view.files[q.id] = view.files[q.id] || [];
    const list = h('div'), count = h('span', { class: 'muted small' });
    const push = () => { fileDirty[q.id] = items().map(x => x.id); setSave('입력 중…'); saveSoon(); markDone(q); };
    function draw() {
      count.textContent = items().length ? items().length + '개 올림 (최대 2개)' : '아직 올린 파일이 없어요';
      mount(list, items().map(f => h('div', { class: 'row', style: { margin: '4px 0' } }, h('span', { class: 'grow' }, '📎 ' + f.name), h('button', { class: 'btn sm', 'aria-label': f.name + ' 빼기', onclick: () => { view.files[q.id] = items().filter(x => x.id !== f.id); push(); draw(); } }, '✕ 빼기'))));
    }
    const file = h('input', { type: 'file', accept: '.csv,.xlsx,.xls', 'aria-label': '이 문항에 올릴 데이터 파일', onchange: async () => {
      const f = file.files[0]; if (!f) return;
      if (items().length >= 2) { file.value = ''; return toast('파일은 문항마다 2개까지 올릴 수 있어요.', 'bad'); }
      try { const r = await uploadFile(f, { kind: 'qdata', aid }); items().push({ id: r.id, name: f.name }); push(); draw(); toast('파일을 올렸어요 📎', 'ok'); } catch (e) { toast(e.message, 'bad'); }
      file.value = '';
    } });
    draw();
    return h('div', { class: 'attach-box', style: { margin: '8px 0' } }, h('div', { class: 'row small' }, h('b', null, '📎 데이터 파일 (CSV·엑셀, 3MB 이하)'), count), h('p', { class: 'muted small' }, '파일 안에 이름·학교명·연락처를 넣지 마세요.'), file, list);
  }
  function evidencePanel(stage) {
    const ev = (view.evidence[stage.id] = view.evidence[stage.id] || { links: [], prompt: '', note: '', images: [] });
    const push = () => { evDirty = { stage: stage.id, data: ev }; setSave('입력 중…'); saveSoon(); };
    const linksBox = h('div'), thumbs = h('div', { class: 'thumbs' });
    function drawLinks() {
      mount(linksBox, (ev.links.length ? ev.links : ['']).map((l, i) => h('div', { class: 'row', style: { marginBottom: '6px' } },
        h('input', { class: 'input grow', value: l, placeholder: 'https://… (공유 링크)', inputmode: 'url', onchange: e => { const arr = ev.links.slice(); arr[i] = e.target.value.trim(); ev.links = arr.filter(Boolean); push(); } }),
        l ? h('button', { class: 'btn sm', onclick: () => { ev.links = ev.links.filter((_, j) => j !== i); push(); drawLinks(); } }, '삭제') : null)));
      if (ev.links.length < 5) linksBox.append(h('button', { class: 'btn sm', onclick: () => { ev.links.push(''); drawLinks(); } }, '+ 링크 추가'));
    }
    async function drawThumbs() { mount(thumbs, await Promise.all(ev.images.map(async id => { const im = h('img', { alt: '프롬프트 캡처', src: await fileDataUrl(id).catch(() => '') }); return h('div', null, im, h('br'), h('button', { class: 'btn sm', onclick: () => { ev.images = ev.images.filter(x => x !== id); push(); drawThumbs(); } }, '삭제')); }))); }
    drawLinks(); drawThumbs();
    const file = h('input', { type: 'file', accept: 'image/*', multiple: true, onchange: async () => {
      for (const f of file.files) { if (ev.images.length >= 6) break; try { const r = await uploadFile(f, { kind: 'evidence', aid }); ev.images.push(r.id); } catch (e) { toast(e.message, 'bad'); } }
      file.value = ''; push(); drawThumbs();
    } });
    return h('div', { class: 'ai-zone' },
      h('h3', null, '🤖 생성형 AI 활용 기록'), stage.aiHint ? h('p', { class: 'muted' }, stage.aiHint) : null,
      h('label', { class: 'lbl' }, '① AI 대화 공유 링크 (검색·대화 내용을 볼 수 있는 링크)'), linksBox,
      h('label', { class: 'lbl' }, '② 내가 쓴 핵심 프롬프트(질문) 내용'), h('textarea', { rows: 4, maxlength: 4000, placeholder: 'AI에게 가장 중요하게 물어본 질문을 그대로 붙여 넣어 주세요.', onInput: e => { ev.prompt = e.target.value; push(); } }, ev.prompt),
      h('label', { class: 'lbl' }, '③ 핵심 프롬프트 화면 캡처 (그림 그대로 보고서에 들어가요)'), file, thumbs,
      h('label', { class: 'lbl' }, '④ AI 답변을 어떻게 검토했나요? (선택)'), h('textarea', { rows: 3, maxlength: 2000, onInput: e => { ev.note = e.target.value; push(); } }, ev.note));
  }
  // ── 랜딩 페이지형 활동지: 미션 헤더·진행 막대·문항 카드 ──
  const answered = q => { const v = view.answers[q.id]; return (v != null && String(v).trim() !== '') || !!((view.photos || {})[q.id] || []).length || !!((view.files || {})[q.id] || []).length; };
  function progress() {
    const { stages, nav } = view, qs = stages[nav.cur].questions || [];
    const inStage = qs.length ? qs.filter(answered).length / qs.length : 1;
    return Math.min(1, (nav.cur + inStage) / stages.length);
  }
  let barFill = null, barLabel = null;
  function paintProgress() {
    if (!barFill) return;
    const qs = view.stages[view.nav.cur].questions || [];
    barFill.style.width = Math.round(progress() * 100) + '%';
    barLabel.textContent = '이번 미션 ' + qs.filter(answered).length + ' / ' + qs.length + '문항';
  }
  function markDone(q) {
    const card = root.querySelector('[data-qid="' + q.id + '"]');
    if (card) card.classList.toggle('done', answered(q));
    paintProgress();
  }
  function stageBody() {
    const st = view.stages[view.nav.cur];
    const isAI = st.mode === 'ai';
    return h('div', null,
      h('header', { class: 'lp-mission' + (isAI ? ' ai' : '') },
        h('div', { class: 'lp-mission-no', 'aria-hidden': 'true' }, String(view.nav.cur + 1).padStart(2, '0')),
        h('div', null,
          h('div', { class: 'lp-eyebrow' }, 'MISSION ' + String(view.nav.cur + 1).padStart(2, '0') + ' / ' + String(view.stages.length).padStart(2, '0')),
          h('h2', null, st.title), st.intro ? h('p', null, st.intro) : null,
          h('div', { class: 'lp-tags' }, h('span', null, isAI ? '🤖 AI 활용 가능' : '🔒 AI 금지'), h('span', null, (st.questions || []).length + '문항')))),
      isAI ? h('div', { class: 'note ok' }, '지금은 생성형 AI를 사용할 수 있는 구간이에요. 새 탭에서 AI를 사용하고, 아래에 기록을 남겨 주세요. 이 구간을 마치면 이전 문제는 수정할 수 없어요.') : null,
      (st.questions || []).map((q, i) => h('div', { class: 'q lp-q' + (answered(q) ? ' done' : ''), 'data-qid': q.id, style: { '--i': i } },
        h('div', { class: 'lp-q-no', 'aria-hidden': 'true' }, i + 1),
        h('div', { class: 'lp-q-body' },
          h('div', { class: 'q-head' }, h('span', null, h('span', { class: 'q-no' }, 'Q' + (i + 1) + '. '), q.prompt), q.points ? h('span', { class: 'lp-pts' }, q.points + '점') : null),
          qInput(q)))),
      isAI ? evidencePanel(st) : null);
  }
  // 문항 카드가 화면에 들어올 때 살짝 떠오르게(움직임 줄이기 설정이면 바로 보임)
  function revealCards() {
    const cards = root.querySelectorAll('.lp-q');
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) { cards.forEach(c => c.classList.add('in')); return; }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -40px 0px' });
    cards.forEach(c => io.observe(c));
  }
  function draw() {
    if (destroyed) return;
    drawAt = Date.now();
    const { stages, nav } = view, last = nav.cur === stages.length - 1;
    const cur = stages[nav.cur];
    const canBack = nav.cur - 1 >= nav.floor && cur.mode !== 'ai' && stages[nav.cur - 1] && stages[nav.cur - 1].mode !== 'ai' && !stages[nav.cur - 1].locked;
    timerEl = view.deadline ? h('span', { class: 'timer' }, '⏱ …') : null;
    saveStatus = h('span', { class: 'muted small', role: 'status' }, lastSaved ? '저장됨 ✓' : '자동 저장돼요');
    barFill = h('div', { class: 'lp-bar-fill' }); barLabel = h('span', { class: 'small muted' });
    const topbar = document.querySelector('.topbar'), guardOn = view.leaveDetect && cur.mode !== 'ai';
    mount(root, h('div', { class: 'lp lp-work' + (cur.mode === 'ai' ? ' ai' : ''), style: { '--lp-top': ((topbar ? topbar.offsetHeight : 0) + (guardOn ? 30 : 0)) + 'px', marginTop: guardOn ? '28px' : 0 } },
      h('div', { class: 'lp-bar' },
        h('div', { class: 'row sp' }, h('b', { class: 'lp-bar-title' }, view.title), h('div', { class: 'row' }, barLabel, timerEl, saveStatus)),
        h('div', { class: 'lp-bar-track', role: 'progressbar', 'aria-label': '전체 진행률' }, barFill)),
      h('ol', { class: 'lp-rail' }, stages.map((s, i) => h('li', { class: 'lp-node' + (i === nav.cur ? ' cur' : '') + (i < nav.cur ? ' past' : '') + (s.mode === 'ai' ? ' ai' : '') + (s.locked === 'future' ? ' future' : ''), title: s.locked === 'future' ? (i + 1) + '단계 (아직 열리지 않았어요)' : (i + 1) + '. ' + s.title },
        h('span', { class: 'lp-dot' }, s.locked === 'future' ? '🔒' : i < nav.cur ? '✔' : s.mode === 'ai' ? '🤖' : String(i + 1)),
        h('span', { class: 'lp-node-t' }, s.locked === 'future' ? (i + 1) + '단계' : s.title)))),
      h('div', { class: 'lp-stage' }, stageBody()),
      h('div', { class: 'row sp lp-nav' },
        h('button', { class: 'btn', disabled: !canBack || busy, onclick: () => go(nav.cur - 1) }, '← 이전 미션'),
        last ? h('button', { class: 'btn hot', disabled: busy, onclick: () => submit(false) }, '최종 제출 ✅') : h('button', { class: 'btn primary', disabled: busy, onclick: () => go(nav.cur + 1) }, cur.mode === 'ai' ? 'AI 구간 마치고 다음 미션 →' : (stages[nav.cur + 1] && stages[nav.cur + 1].mode === 'ai' ? '🤖 AI 구간으로 →' : '다음 미션 →')))));
    paintProgress(); revealCards();
    tick();
  }
  async function go(to) {
    busy = true; await flushSave();
    const from = view.stages[view.nav.cur], dest = view.stages[to];
    const body = { aid, to };
    try {
      if (to > view.nav.cur) {
        if (from.mode === 'ai') { const pw = await promptBox('생성형 AI 구간을 마치는 비밀번호 (선생님이 알려 줘요)', { type: 'password', title: '🔑 AI 구간 종료', hint: AI_PW_HINT + ' 마치면 이전 문제는 다시 수정할 수 없어요.' }); if (pw == null) { busy = false; return; } body.pwEnd = pw; }
        if (dest.mode === 'ai') { const pw = await promptBox('생성형 AI 구간을 시작하는 비밀번호 (선생님이 알려 줘요)', { type: 'password', title: '🔑 AI 구간 시작', hint: AI_PW_HINT }); if (pw == null) { busy = false; return; } body.pwStart = pw; }
      }
      // 다음 단계는 미리 볼 수 없게 숨겨 두어서 AI 구간인지 화면이 모를 수 있어요 → 서버가 비밀번호가 필요하다고 하면 그때 입력칸을 띄워요
      let r;
      for (let tries = 0; tries < 3 && !r; tries++) {
        try { r = await rpc('attemptNav', body); }
        catch (e) {
          const key = e.need === 'start' ? 'pwStart' : e.need === 'end' ? 'pwEnd' : null;
          if (!key || body[key] != null) throw e;   // 이미 입력했는데 틀렸으면 그대로 알려요
          const pw = await promptBox(e.need === 'start' ? '생성형 AI 구간을 시작하는 비밀번호 (선생님이 알려 줘요)' : '생성형 AI 구간을 마치는 비밀번호 (선생님이 알려 줘요)', { type: 'password', title: e.need === 'start' ? '🔑 AI 구간 시작' : '🔑 AI 구간 종료', hint: e.need === 'start' ? AI_PW_HINT : AI_PW_HINT + ' 마치면 이전 문제는 다시 수정할 수 없어요.' });
          if (pw == null) { busy = false; draw(); return; }
          body[key] = pw;
        }
      }
      setView(r.view); await applyMode();
    } catch (e) { toast(e.message, 'bad'); }
    busy = false; draw(); window.scrollTo(0, 0);
  }
  async function submit(auto) {
    if (!auto && !(await confirmBox('최종 제출하면 더 이상 수정할 수 없어요. 제출할까요?', '제출하기', 'hot'))) return;
    busy = true; draw(); await flushSave();
    try {
      let pwEnd;
      if (view.stages[view.nav.cur].mode === 'ai') { pwEnd = await promptBox('생성형 AI 구간을 마치는 비밀번호', { type: 'password', title: '🔑 AI 구간 종료', hint: AI_PW_HINT }); if (pwEnd == null) { busy = false; draw(); return; } }
      toast('답안을 PDF로 만드는 중…');
      const pdf = await buildPdf();
      const r = await rpc('attemptSubmit', { aid, pdfB64: pdf.b64, pwEnd });
      pdfBlob = pdf.blob;
      if (guard) await guard.deactivate();
      clearInterval(beatT); clearInterval(timerT);
      confetti(); await submittedScreen(true);
    } catch (e) { toast(e.message, 'bad'); busy = false; draw(); }
  }
  async function buildPdf() {
    const d = await rpc('attemptPdfData', { aid });
    const node = h('div', { class: 'report-doc offscreen' }, h('h1', null, d.title), h('p', null, '학번 ' + d.sid + ' · 제출 ' + new Date().toLocaleString('ko-KR')));
    for (const s of d.stages) {
      node.append(h('h2', null, s.title + (s.mode === 'ai' ? ' (생성형 AI 활용 구간)' : '')));
      for (const [i, q] of s.questions.entries()) {
        let ans = d.answers[q.id] || '(무응답)';
        if (q.type === 'mcq') ans = q.choices && q.choices[Number(ans)] != null ? (Number(ans) + 1) + '번. ' + q.choices[Number(ans)] : '(무응답)';
        node.append(h('div', { class: 'qa' }, h('b', null, 'Q' + (i + 1) + '. ' + q.prompt + (q.points ? ' (' + q.points + '점)' : '')), h('pre', null, ans)));
        for (const id of (d.photos || {})[q.id] || []) { try { node.append(h('img', { src: await fileDataUrl(id), alt: '문항 ' + (i + 1) + ' 사진' })); } catch (er) { } }   // 사진은 이 문항 바로 아래에 그림 그대로
        const df = (d.files || {})[q.id] || [];
        if (df.length) node.append(h('p', null, '📎 첨부 파일: ' + df.map(f => f.name).join(', ')));
      }
      const e = d.evidence[s.id];
      if (e) {
        node.append(h('div', { class: 'qa' }, h('b', null, '생성형 AI 활용 기록'), h('pre', null, '공유 링크: ' + (e.links.join(', ') || '없음') + '\n핵심 프롬프트: ' + (e.prompt || '없음') + (e.note ? '\n검토 메모: ' + e.note : ''))));
        for (const id of e.images) { try { node.append(h('img', { src: await fileDataUrl(id), alt: '프롬프트 캡처' })); } catch (er) { } }
      }
    }
    document.body.append(node);
    await new Promise(r => setTimeout(r, 200));
    try { return await domToPdf(node); } finally { node.remove(); }
  }
  async function submittedScreen(justNow) {
    mount(root, h('div', { class: 'lp' }, h('section', { class: 'lp-hero lp-done' },
      h('div', { class: 'lp-shapes', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
      h('div', { class: 'lp-hero-in' },
        h('div', { class: 'lp-badge', 'aria-hidden': 'true' }, '🏆'),
        h('div', { class: 'lp-eyebrow' }, 'MISSION COMPLETE'),
        h('h1', null, '제출 완료!'), h('p', { class: 'lp-lead' }, (info.title ? info.title + ' · ' : '') + '답안은 PDF로 저장되었어요. 결과는 선생님이 공개하면 이 화면에서 볼 수 있어요.'),
        h('div', { class: 'row', style: { justifyContent: 'center' } },
          h('button', { class: 'btn lp-ghost', onclick: async () => { try { if (pdfBlob) return download('내_답안.pdf', pdfBlob); const d = await rpc('myResult', { aid }); if (!d.pdfId) return toast('PDF가 없어요', 'bad'); const f = await fileBlob(d.pdfId); download('내_답안.pdf', f.blob); } catch (e) { toast(e.message, 'bad'); } } }, '📄 내 답안 PDF 받기'),
          h('a', { class: 'btn lp-cta', href: '#/' }, '내 수행평가로'))))));
  }
  return cleanup;
}


// 📷 문항에 올린 사진 보여 주기(사진은 비동기로 채워요)
function photoThumbs(ids) {
  if (!ids || !ids.length) return null;
  const box = h('div', { class: 'thumbs' });
  ids.forEach(async id => { box.append(h('img', { class: 'report-img', alt: '문항에 올린 사진', src: await fileDataUrl(id).catch(() => '') })); });
  return box;
}

// ───────────────── 결과(보고서 + 채점 + 피드백) ─────────────────
export async function resultView(root, aid) {
  const r = await rpc('myResult', { aid });
  if (!r.released) { mount(root, h('div', { class: 'card center' }, h('h2', null, '아직 결과가 공개되지 않았어요 ⏳'), h('p', { class: 'muted' }, '선생님이 채점을 마치고 공개하면 볼 수 있어요.'), h('a', { class: 'btn', href: '#/' }, '돌아가기'))); return; }
  const sc = r.score;
  const evBlocks = await Promise.all(Object.entries(r.evidence).map(async ([title, e]) => h('div', { class: 'card ai-zone' }, h('h3', null, '🤖 ' + title), e.links.length ? h('p', null, '공유 링크: ', e.links.map(l => [safeLink(l), ' '])) : null, e.prompt ? h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, '핵심 프롬프트: ' + e.prompt) : null, h('div', { class: 'thumbs' }, await Promise.all(e.images.map(async id => h('img', { class: 'report-img', alt: '프롬프트 캡처', src: await fileDataUrl(id).catch(() => '') })))))));
  mount(root,
    h('a', { href: '#/', class: 'muted' }, '← 내 수행평가'),
    h('div', { class: 'card', style: { marginTop: '10px' } }, h('div', { class: 'row sp' }, h('div', null, h('h1', null, r.title), h('p', { class: 'muted' }, '제출 ' + fmtDate(r.submittedAt))),
      h('div', { class: 'center' }, h('div', { class: 'score-big grad' }, sc.final + ' / ' + sc.points), sc.deduct ? h('div', { class: 'bad small' }, '이탈 차감 −' + sc.deduct + '점 반영') : null))),
    r.feedback ? h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '💬 피드백'), h('p', { style: { whiteSpace: 'pre-wrap' } }, r.feedback)) : null,
    h('h2', { style: { marginTop: '22px' } }, '📄 내 보고서와 채점'),
    r.items.map((q, i) => h('div', { class: 'q' }, h('div', { class: 'q-head' }, h('span', null, h('span', { class: 'q-no' }, 'Q' + (i + 1) + '. '), q.prompt), h('span', { class: 'row' }, q.changed ? badge('선생님 조정', 'info') : null, badge(q.score + ' / ' + q.points + '점', q.score >= q.points * .8 ? 'ok' : q.score < q.points * .5 ? 'bad' : 'warn'))),
      h('p', { style: { whiteSpace: 'pre-wrap' } }, q.type === 'mcq' ? (q.choices && q.choices[Number(q.answer)] != null ? q.choices[Number(q.answer)] : '(무응답)') : (q.answer || '(무응답)')), photoThumbs(q.photos), fileButtons(q.files), q.areas ? h('div', { class: 'tbl-wrap', style: { margin: '6px 0' } }, h('table', null, h('thead', null, h('tr', null, h('th', null, '평가 영역'), h('th', { class: 'num' }, '점수'))), h('tbody', null, q.areas.map(a => h('tr', null, h('td', null, a.name), h('td', { class: 'num' }, a.score + ' / ' + a.points)))))) : null, q.why ? h('p', { class: 'muted small' }, '채점 근거: ' + q.why) : null)),
    evBlocks,
    h('div', { class: 'row', style: { marginTop: '14px' } }, r.pdfId ? h('button', { class: 'btn', onclick: async () => { const f = await fileBlob(r.pdfId); download('내_답안.pdf', f.blob); } }, '📄 제출한 답안 PDF') : null));
}
