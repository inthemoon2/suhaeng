import { h, mount, toast, modal, confirmBox, badge, loadingEl, TYPE_INFO, download, csv, clsLabel, promptBox, classBar, curCls, inCls } from './ui.js';
import { rpc, getAiKey, setAiKey } from './api.js';
import { readRoster, downloadRosterTemplate } from './files.js';
import { openLive } from './t-monitor.js';

// ───────────────── 교사 대시보드 ─────────────────
export async function homeView(root) {
  const [{ assessments, students }, { cfg }, me] = await Promise.all([rpc('assessList'), rpc('cfgGet'), rpc('me')]);
  const term = h('input', { class: 'input', value: cfg.term || '', placeholder: '예) 2026학년도 2학기 (학교 이름은 쓰지 마세요)', maxlength: 40 });
  mount(root,
    h('div', { class: 'row sp' }, h('div', null, h('h1', null, h('span', { class: 'grad' }, '내 수행평가'), ' 한눈에'), h('p', { class: 'muted' }, '한 학기 수행평가를 한 곳에서 만들고, 지켜보고, 채점하고, 세특까지 정리해요.')),
      h('div', { class: 'row' }, badge('👥 학생 ' + students + '명'), me.demo ? badge('🧪 체험 모드', 'warn') : null, badge(me.ai ? '🤖 Claude 연결됨' : '🤖 모의 AI(키 없음)', me.ai ? 'ok' : 'warn'), badge('💾 ' + (me.storage === 'appsscript' ? 'Apps Script 저장' : '임시 메모리 저장'), me.storage === 'appsscript' ? 'ok' : 'warn'))),
    aiKeyCard(root),
    students === 0 ? h('div', { class: 'note warn' }, '먼저 ', h('a', { href: '#/roster' }, '학생 명단'), '(엑셀)을 올려 주세요. 학번만 올리면 돼요.') : null,
    h('div', { class: 'card', style: { margin: '16px 0' } }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', { class: 'lbl', style: { margin: 0 } }, '학기 이름'), term), h('button', { class: 'btn', onclick: async () => { try { await rpc('cfgSave', { term: term.value }); toast('저장했어요', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '저장'))),
    h('div', { class: 'grid g2' },
      assessments.filter(a => !a.archived).map(a => {
        const ti = TYPE_INFO[a.type];
        return h('div', { class: 'card hover', style: { '--acc': ti.color }, onclick: () => { location.hash = '#/a/' + a.id; } },
          h('div', { class: 'row' }, h('div', { class: 'type-badge' }, ti.icon), h('div', { class: 'grow' }, h('h3', null, a.title), h('div', { class: 'row' }, badge(ti.name), badge(a.status === 'open' ? '진행 중' : a.status === 'draft' ? '준비 중' : '마감', a.status === 'open' ? 'ok' : a.status === 'draft' ? 'warn' : ''), a.released ? badge('결과 공개', 'info') : null))),
          h('div', { class: 'row sp', style: { marginTop: '10px' } }, h('span', { class: 'muted' }, a.type === 'team' ? '팀 프로젝트' : '제출 ' + a.submitted + ' / 시작 ' + a.started + ' · ' + a.points + '점'),
            h('span', { class: 'row' }, a.type !== 'team' ? [h('button', { class: 'btn sm hot', title: '별도 창에서 이탈·복붙을 한눈에 보고 관리해요', onclick: e => { e.stopPropagation(); openLive(a.id); } }, '🖥 실시간 모니터'), h('a', { class: 'btn sm', href: '#/a/' + a.id + '/grade', onclick: e => e.stopPropagation() }, '📝 채점')] : h('button', { class: 'btn sm hot', title: '별도 창에서 팀별로 지금 누가 무엇을 쓰고 있는지 봐요', onclick: e => { e.stopPropagation(); openLive(a.id, true); } }, '🖥 팀 작성 화면'),
              h('button', { class: 'btn sm danger', title: '이 수행평가를 목록에서 삭제해요(복원할 수 있어요)', 'aria-label': a.title + ' 삭제', onclick: async e => { e.stopPropagation(); await deleteAssess(a, root); } }, '🗑 삭제'))));
      }),
      h('div', { class: 'card hover', style: { '--acc': 'var(--c4)', borderStyle: 'dashed', display: 'grid', placeItems: 'center', minHeight: '150px' }, onclick: createFlow }, h('div', { class: 'center' }, h('div', { style: { fontSize: '40px' } }, '➕'), h('b', null, '새 수행평가 추가'), h('div', { class: 'muted small' }, '원하는 만큼 추가할 수 있어요')))),
    assessments.some(a => a.archived) ? h('details', { class: 'card', style: { marginTop: '16px' } }, h('summary', null, h('b', null, '🗑 삭제한 수행평가 (' + assessments.filter(a => a.archived).length + ')'), h('span', { class: 'muted small' }, ' · 눌러서 펼치면 복원할 수 있어요')),
      assessments.filter(a => a.archived).map(a => h('div', { class: 'row sp', style: { margin: '8px 0' } }, h('span', null, TYPE_INFO[a.type].icon + ' ' + a.title, ' ', h('span', { class: 'muted small' }, '제출 ' + a.submitted + ' / 시작 ' + a.started)),
        h('button', { class: 'btn sm', onclick: async () => { try { await rpc('assessRestore', { aid: a.id }); toast('복원했어요', 'ok'); homeView(root); } catch (e) { toast(e.message, 'bad'); } } }, '↩ 복원')))) : null);
}
// 🔑 내 Claude API 키: 이 탭에만 보관하고 서버에는 저장하지 않아요
function aiKeyCard(root) {
  const mine = getAiKey();
  const input = h('input', { class: 'input', type: 'password', autocomplete: 'off', spellcheck: 'false', maxlength: 300, placeholder: 'sk-ant-… (Claude API 키)', 'aria-label': '내 Claude API 키' });
  const save = async () => {
    const key = input.value.trim(); if (!key) return toast('API 키를 입력해 주세요.', 'bad');
    try { await rpc('aiKeyCheck', { key }); setAiKey(key); input.value = ''; toast('내 API 키를 연결했어요.', 'ok'); homeView(root); } catch (e) { toast(e.message, 'bad'); }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  return h('details', { class: 'card', style: { margin: '16px 0' } },
    h('summary', null, h('b', null, '🔑 내 Claude API 키'), ' ', mine ? badge('내 키 사용 중 (끝 ' + mine.slice(-4) + ')', 'ok') : badge('입력 안 함')),
    h('p', { class: 'muted small' }, '내 키를 넣으면 AI 활동지·채점·세특 만들기에 내 키를 써요. 키는 이 브라우저 탭에만 있고 서버에 저장하지 않아요. 로그아웃하거나 창을 닫으면 지워져서 다시 넣어야 해요. 사용 요금은 키 주인에게 청구돼요.'),
    mine ? h('button', { class: 'btn danger', onclick: () => { setAiKey(''); toast('내 키를 지웠어요.', 'ok'); homeView(root); } }, '내 키 지우기')
      : h('div', { class: 'row' }, h('div', { class: 'grow' }, input), h('button', { class: 'btn primary', onclick: save }, '확인하고 사용')));
}
// 삭제 = 목록에서 치우기. 답안·채점 기록은 남아서 복원할 수 있고, 학생 화면·성적·세특·미참여 집계에서는 빠져요.
async function deleteAssess(a, root) {
  const ok = await confirmBox('「' + a.title + '」을(를) 삭제할까요? 학생 화면과 전체 성적·세특·미참여 집계에서 빠져요.' + (a.started ? ' (지금까지 ' + a.started + '명이 시작했고 ' + a.submitted + '명이 제출했어요)' : '') + ' 학생 답안과 채점 기록은 저장소에 남아 있어서, 아래쪽 "삭제한 수행평가"에서 다시 복원할 수 있어요.', '삭제하기', 'danger');
  if (!ok) return;
  try { await rpc('assessDelete', { aid: a.id }); toast('삭제했어요. 아래쪽에서 복원할 수 있어요.', 'ok'); homeView(root); } catch (e) { toast(e.message, 'bad'); }
}
async function createFlow() {
  let type = null;
  const title = h('input', { class: 'input', placeholder: '예) 1단원 데이터와 사회 서술형', maxlength: 80 });
  const box = h('div', { class: 'grid' }, Object.entries(TYPE_INFO).map(([k, v]) => h('div', { class: 'card hover', style: { '--acc': v.color, padding: '14px' }, tabindex: 0, onclick: e => { type = k; [...box.children].forEach(c => c.style.outline = ''); e.currentTarget.style.outline = '3px solid ' + 'var(--c1)'; } }, h('div', { class: 'row' }, h('div', { class: 'type-badge' }, v.icon), h('div', null, h('b', null, v.name), h('div', { class: 'muted small' }, v.desc))))));
  const r = await modal({ title: '어떤 유형의 수행평가인가요?', wide: true, body: [box, h('label', { class: 'lbl' }, '이름'), title], actions: [{ label: '취소', value: false }, { label: '만들기', kind: 'primary', value: true, onClick: () => { if (!type) { toast('유형을 먼저 골라 주세요', 'bad'); return false; } } }] });
  if (r !== true) return;
  try { const { assess } = await rpc('assessCreate', { type, title: title.value }); location.hash = '#/a/' + assess.id; } catch (e) { toast(e.message, 'bad'); }
}

// ───────────────── 학생 명단 ─────────────────
export async function rosterView(root) {
  let lastIssued = [];   // 방금 만든 초기 비밀번호(화면을 다시 그려도 유지)
  async function draw() {
    const [{ students, pinMode }, { cfg }] = await Promise.all([rpc('rosterList'), rpc('cfgGet')]);
    const issuedBox = h('div'), pendBox = h('div');
    function showPending(name, sids) {
      const fresh = sids.filter(x => !students.some(st => st.sid === x)), dup = sids.length - fresh.length;
      mount(pendBox, h('div', { class: 'note ok', style: { marginTop: '10px' } },
        h('b', null, '📄 ' + name + ' — 학번 ' + sids.length + '명을 읽었어요'),
        h('div', { class: 'small' }, '새로 등록될 학번 ' + fresh.length + '명' + (dup ? ' · 이미 등록돼 건너뜀 ' + dup + '명' : '')),
        h('div', { class: 'small muted', style: { margin: '4px 0', maxHeight: '90px', overflow: 'auto' } }, sids.join(', ')),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', disabled: !fresh.length, onclick: async ev => {
            const btn = ev.target; btn.disabled = true;
            // 6명씩 나눠 저장(한 번에 많이 보내면 서버 제한 시간에 걸려 일부만 저장돼요)
            const queue = sids.filter(x => fresh.includes(x)), total = queue.length, issued = [], skipped = [];
            let failMsg = '';
            while (queue.length) {
              const batch = queue.splice(0, 6);
              btn.textContent = '저장 중… ' + issued.length + ' / ' + total;
              let r = null;
              for (let t = 0; t < 2 && !r; t++) { try { r = await rpc('rosterUpload', { rows: batch.map(x => ({ sid: x })) }); } catch (er) { if (t) failMsg = er.message; } }
              if (!r) { queue.unshift(...batch); break; }
              issued.push(...r.issued); skipped.push(...r.skipped);
              if (r.pending && r.pending.length) { if (r.pending.length >= batch.length && !r.issued.length) { queue.unshift(...r.pending); failMsg = '서버가 응답이 느려 잠시 멈췄어요.'; break; } queue.unshift(...r.pending); }
            }
            if (issued.length) lastIssued = [...lastIssued.filter(x => !issued.some(y => y.sid === x.sid)), ...issued];   // 이어서 저장해도 앞서 받은 비밀번호를 유지
            if (failMsg || queue.length) {
              toast('⚠ ' + issued.length + '명만 저장했어요 (남은 ' + queue.length + '명). ' + failMsg + ' 같은 파일을 다시 올리면 남은 학생만 이어서 저장돼요.', 'bad', 12000);
              btn.disabled = false; btn.textContent = '💾 명단 저장 (이어서)';
              if (issued.length) { await draw(); showIssued(lastIssued); }
              return;
            }
            toast('💾 ' + issued.length + '명을 저장했어요' + (skipped.length ? ' (건너뜀 ' + skipped.length + ')' : ''), 'ok');
            mount(pendBox); await draw(); showIssued(lastIssued);
          } }, '💾 명단 저장'),
          h('button', { class: 'btn', onclick: () => mount(pendBox) }, '취소')),
        h('div', { class: 'small muted' }, '저장하면 학생별 초기 비밀번호가 만들어져요. 저장 전에는 아무것도 등록되지 않아요.')));
    }
    const dz = h('div', { class: 'card', style: { borderStyle: 'dashed' } },
      h('h3', null, '📥 학생 명단 올리기 (엑셀·CSV)'), h('p', { class: 'muted' }, '학번 열만 읽어요. 이름은 읽지도, 저장하지도 않아요. 학번은 암호화되어 저장됩니다.'),
      h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => downloadRosterTemplate().catch(er => toast(er.message, 'bad')) }, '📄 명단 양식 내려받기')),
      h('input', { type: 'file', accept: '.xlsx,.xls,.csv', style: { marginTop: '8px' }, onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const sids = await readRoster(f); showPending(f.name, sids); }
        catch (er) { mount(pendBox, h('div', { class: 'note bad' }, h('b', null, '파일을 읽지 못했어요'), h('div', { class: 'small' }, er.message))); toast(er.message, 'bad', 9000); }
        e.target.value = '';
      } }),
      pendBox,
      h('p', { class: 'small muted' }, '학번은 4자리예요. 예: 1107 = 1학년 1반 7번. 열 머리글이 "학번"이면 자동으로 찾아요.'));
    function showIssued(list) {
      if (!list.length) return;
      mount(issuedBox, h('div', { class: 'card ai-zone', style: { margin: '14px 0' } }, h('h3', null, '🔑 초기 비밀번호 (이 화면에서만 보여요!)'), h('p', { class: 'bad small' }, '지금 내려받거나 인쇄해 학생에게 나눠 주세요. 다시는 볼 수 없고, 잊으면 재발급만 가능해요. 학생은 첫 로그인 때 바꿉니다.'),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => download('초기비밀번호.csv', csv([['학번', '초기 비밀번호'], ...list.map(x => [x.sid, x.pin])])) }, 'CSV 내려받기'), h('button', { class: 'btn', onclick: () => window.print() }, '인쇄')),
        h('div', { class: 'tbl-wrap', style: { marginTop: '10px', maxHeight: '260px' } }, h('table', null, h('thead', null, h('tr', null, h('th', null, '학번'), h('th', null, '초기 비밀번호'))), h('tbody', null, list.map(x => h('tr', null, h('td', null, x.sid), h('td', { style: { fontFamily: 'monospace', fontSize: '1.1rem' } }, x.pin))))))));
      issuedBox.scrollIntoView({ behavior: 'smooth' });
    }
    const listBox = h('div');
    const picked = new Set();   // 체크한 학생(다시 그려도 유지)
    async function resetMany(sidsAll, what) {   // 비밀번호 재발급(30명씩 나눠서)
      if (!sidsAll.length) return toast('재발급할 학생을 먼저 체크해 주세요.', 'bad');
      if (!(await confirmBox(what + ' ' + sidsAll.length + '명의 비밀번호를 초기 비밀번호로 되돌릴까요?\n학생이 이미 바꾼 비밀번호도 사라지고, 다음 로그인 때 다시 바꾸게 돼요.', '재발급', 'danger'))) return;
      const all = []; let done = 0;
      try {
        for (let i = 0; i < sidsAll.length; i += 30) {
          toast('비밀번호를 다시 만드는 중… ' + done + ' / ' + sidsAll.length);
          const r = await rpc('pinResetMany', { sids: sidsAll.slice(i, i + 30) }); all.push(...r.issued); done += r.issued.length;
        }
        lastIssued = [...lastIssued.filter(x => !all.some(y => y.sid === x.sid)), ...all];
        const fresh = await rpc('rosterList', {}); students.splice(0, students.length, ...fresh.students); picked.clear(); drawList(); showIssued(lastIssued);
        toast(all.length + '명의 비밀번호를 다시 만들었어요', 'ok');
      } catch (e) { toast('중간에 멈췄어요(' + done + '명 완료): ' + e.message, 'bad', 8000); }
    }
    const drawList = () => {
      const cur = curCls(students.map(x => x.sid)), shown = students.filter(x => inCls(x.sid, cur));
      const shownPicked = shown.filter(x => picked.has(x.sid)).length;
      const allBox = h('input', { type: 'checkbox', 'aria-label': '보이는 학생 모두 선택', checked: shown.length > 0 && shownPicked === shown.length, onchange: e => { shown.forEach(x => e.target.checked ? picked.add(x.sid) : picked.delete(x.sid)); drawList(); } });
      mount(listBox,
      h('h2', { style: { marginTop: '24px' } }, '등록된 학생 (' + (shown.length === students.length ? students.length + '명' : shown.length + ' / 전체 ' + students.length + '명') + ')'),
      students.length ? classBar(students.map(s => s.sid), () => drawList()) : null,
      students.length ? h('div', { class: 'row', style: { margin: '8px 0', flexWrap: 'wrap' } },
        h('button', { class: 'btn primary', disabled: !picked.size, title: '체크한 학생만 초기 비밀번호로 되돌려요', onclick: () => resetMany([...picked], '체크한') }, '🔑 선택한 학생 비밀번호 재발급 (' + picked.size + '명)'),
        h('button', { class: 'btn', title: '로그인이 안 되는 학생이 많을 때 한꺼번에 초기 비밀번호로 되돌려요', onclick: () => resetMany(shown.map(x => x.sid), '지금 보이는') }, '🔑 보이는 학생 전체 비밀번호 재발급'),
        picked.size ? h('button', { class: 'btn sm', onclick: () => { picked.clear(); drawList(); } }, '선택 해제') : null,
        h('span', { class: 'muted small' }, '환경변수 INITIAL_PIN이 설정돼 있으면 모두 그 값(예: test)으로 돼요.')) : null,
      students.length ? h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', { style: { width: '36px' } }, allBox), ...['학번', '반', '비밀번호 상태', ''].map(x => h('th', null, x)))),
        h('tbody', null, shown.map(s => h('tr', picked.has(s.sid) ? { style: { background: 'var(--soft, #f4f9f6)' } } : null,
          h('td', null, h('input', { type: 'checkbox', 'aria-label': s.sid + ' 선택', checked: picked.has(s.sid), onchange: e => { e.target.checked ? picked.add(s.sid) : picked.delete(s.sid); drawList(); } })),
          h('td', null, s.sid), h('td', null, s.label), h('td', null, s.mustChange ? badge('초기 상태', 'warn') : badge('변경 완료', 'ok')), h('td', null,
          h('button', { class: 'btn sm', onclick: async () => { try { const r = await rpc('pinReset', { sid: s.sid }); await modal({ title: '새 비밀번호', body: [h('p', null, s.sid + ' 학생의 새 비밀번호예요. 지금만 볼 수 있어요.'), h('p', { style: { fontFamily: 'monospace', fontSize: '1.6rem' } }, r.pin)] }); draw(); } catch (e) { toast(e.message, 'bad'); } } }, '비번 재발급'), ' ',
          h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(s.sid + ' 학생을 명단에서 지울까요? (제출 기록은 남아 있어요)', '지우기', 'danger')) { await rpc('rosterRemove', { sid: s.sid }); draw(); } } }, '삭제'))))))) : h('p', { class: 'muted' }, '아직 없어요.'));
    };
    mount(root,
      h('h1', null, '👥 학생 명단'),
      pinMode === 'fixed' ? h('div', { class: 'note', style: { margin: '8px 0' } }, '✔ 초기 비밀번호 방식: 서버에 설정한 고정 비밀번호(INITIAL_PIN)예요. 이 설정을 넣기 ', h('b', null, '전에'), ' 등록한 학생은 예전 비밀번호(무작위)를 쓰므로, 로그인이 안 되면 아래 [🔑 보이는 학생 전체 비밀번호 재발급]을 누르세요.')
        : pinMode === 'demo' ? null
        : h('div', { class: 'note warn', style: { margin: '8px 0' } }, pinMode === 'badlen' ? '⚠ 서버의 INITIAL_PIN이 4~32자가 아니어서 쓰이지 않고 있어요. 지금은 학생마다 무작위 6자리 비밀번호가 만들어져요.' : '⚠ 서버에 INITIAL_PIN이 설정돼 있지 않아요. 그래서 학생마다 무작위 6자리 비밀번호가 만들어져요(test가 아니에요). Vercel → Settings → Environment Variables에 INITIAL_PIN을 넣고 Redeploy한 뒤, 아래 [🔑 보이는 학생 전체 비밀번호 재발급]을 누르세요.'),
      dz,
      issuedBox,
      listBox);
    drawList();
    if (lastIssued.length) showIssued(lastIssued);
  }
  await draw();
}

// ───────────────── 사용 안내 ─────────────────
export async function guideView(root) {
  const sec = (t, ...c) => h('div', { class: 'card', style: { marginBottom: '14px' } }, h('h3', null, t), c);
  const ul = items => h('ul', null, items.map(i => h('li', null, i)));
  mount(root, h('h1', null, '📖 사용 안내'),
    sec('1. 이렇게 시작하세요', ul(['학생 명단(엑셀) 올리기 → 초기 비밀번호 나눠 주기', '대시보드에서 ➕ 새 수행평가 → 유형 선택(문제 풀이 / AI 활용 보고서 / 팀 프로젝트)', '문제·계획 파일 올리기 → "AI로 활동지 만들기" → 문항 다듬기 → 상태를 "진행 중"으로 바꾸기', '모니터에서 이탈·진행 시간 확인, 사건별로 면제/차감 → 채점(자동 채점 후 교사가 수정) → 결과 공개', '마지막 "성적·세특" 화면에서 점수 총괄과 세특 초안 만들기'])),
    sec('2. 이탈 감지 — 이렇게 동작하고, 이런 한계가 있어요', ul([
      '감지: 탭·창 전환(hidden), 창 포커스 이탈(blur), 전체화면 해제, 복사·붙여넣기·우클릭·단축키 시도.',
      '팝업 오탐 줄이기: 1.5초 이내 포커스 이탈은 "참고(info)"로만 기록해요. 시작 전 점검에서 방해 금지(집중 지원) 모드와 알림 끄기를 체크하게 해요.',
      '한계: 웹페이지는 운영체제 알림/팝업을 직접 막을 수 없어요. 그래서 모든 사건은 교사가 "차감/면제"로 최종 결정해요. 가장 확실한 방법은 시험용 크롬북·학교 관리 PC의 방해 금지 설정이에요.',
      '생성형 AI 허용 구간에서는 감지가 꺼지고(서버도 이 구간의 신호는 버려요), 금지 구간으로 돌아오면 다시 켜져요.',
      'AI 구간 입장·종료에는 교사가 정한 비밀번호가 필요하고, 종료하면 이전 문제는 잠기며 다음 문제는 미리 볼 수 없어요(서버가 내용을 보내지 않아요).'])),
    sec('3. 발표 녹음 → 요약 (구현됨, 조건 있음)', ul([
      '발표 학생은 교실 앞에서, 교사는 뒤에서 피드백하므로 녹음을 따로 받아요. 학생은 자기 활동지의 [🎤 발표] 탭에서 [발표 내용 저장], 교사는 팀 프로젝트 → 발표·녹음에서 해당 팀 카드의 [교사 피드백 저장]을 누르세요. 팀마다 "학생 발표 내용"과 "교사 피드백" 칸이 따로 정리돼요.',
      '[학생 발표 + 교사 피드백 합쳐 정리]를 누르면 두 기록이 한 장으로 모이고(세특 참고 포인트 포함), 고쳐서 저장할 수 있어요. 브라우저의 음성 인식(Web Speech API, 한국어)이 말을 글자로 바꾸고 Claude가 요약해요.',
      '조건: 크롬/엣지 권장, 마이크 허용, 인터넷 필요. 음성 인식은 브라우저 제공 회사의 서버에서 처리될 수 있으니 학생 이름·학교명을 말하지 않도록 안내하세요.',
      '개인정보 보호를 위해 오디오 파일은 저장하지 않고, 글자(전사)와 요약만 암호화해서 저장해요. 정확도가 중요하면 인식된 글을 직접 고친 뒤 요약하세요.'])),
    sec('4. 보안은 이렇게 지켜요', ul([
      '학번·점수·답안 등 모든 기록은 AES-256-GCM으로 암호화해서 저장해요(구글 시트에는 알아볼 수 없는 글자만). 키(DATA_KEY)는 Vercel에만 있고, Apps Script는 암호를 풀 수 없어요.',
      '학생 이름은 받지 않고 학번만 써요. 학교 이름은 입력란이 없고, 글에 학교명이 보이면 [학교]로 자동 치환해 저장하고 AI에도 보내지 않아요. (REDACT_TERMS에 학교 이름을 넣으면 더 확실해요)',
      '로그인은 서버 서명 쿠키(HttpOnly, SameSite=Strict), 비밀번호는 scrypt 해시, 5번 실패하면 10분 잠금, 모든 권한 판단은 서버에서 해요.',
      'Claude API 키는 서버 환경변수에만 있어 브라우저로 나가지 않아요. AI에 보내는 글에서 학교명·연락처는 먼저 지워요.'])),
    sec('5. 추천 도구', ul(['Claude Code 플러그인/스킬: school-member-site(구글 시트·Apps Script 구조), claude-api(모델·프롬프트 캐싱 참고), pdf·xlsx·docx(파일 읽기·쓰기), code-review/security-review(배포 전 점검).', 'Vercel CLI(`npm i -g vercel`) 또는 GitHub 연동으로 자동 배포.'])));
}
