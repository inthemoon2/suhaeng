import { h, mount, toast, modal, loadingEl, clsLabel } from './ui.js';
import { rpc, clearSWR } from './api.js';

const app = document.getElementById('app');
const S = { user: null, demo: null };
let cleanup = null;
export const getUser = () => S.user;

// ── 테마 ──
try { const t = localStorage.getItem('sh-theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) { /* 저장소 사용 불가 */ }
function toggleTheme() {
  const cur = document.documentElement.dataset.theme || 'light';
  const n = cur === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = n;
  try { localStorage.setItem('sh-theme', n); } catch (e) { }
}

// ── 로그인 ──
async function loginView() {
  let role = 's';
  let info = { demo: false };
  try { info = await rpc('demoInfo'); } catch (e) { }
  const box = h('div');
  const sid = h('input', { class: 'input', inputmode: 'numeric', autocomplete: 'username', placeholder: '예) 1107', 'aria-label': '학번', maxlength: 4 });
  const pin = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: '선생님께 받은 비밀번호', 'aria-label': '비밀번호' });
  const msg = h('p', { class: 'bad small', role: 'alert' });
  async function go(kind, extra) {
    msg.textContent = '';
    try {
      const r = kind === 'demo' ? await rpc('demoLogin', extra) : await rpc('login', role === 't' ? { role: 't', password: pin.value } : { role: 's', sid: sid.value.trim(), pin: pin.value });
      clearSWR(); S.user = await rpc('me'); location.hash = '#/'; render(); preloadModules();
      if (S.user.role === 's' && S.user.mustChange) forcePinChange();
    } catch (e) { msg.textContent = e.message; }
  }
  const form = h('form', { class: 'card', onsubmit: e => { e.preventDefault(); go(); } });
  function draw() {
    mount(form,
      h('div', { class: 'role-switch' }, h('button', { type: 'button', class: role === 's' ? 'on' : '', onclick: () => { role = 's'; draw(); } }, '🎒 학생'), h('button', { type: 'button', class: role === 't' ? 'on' : '', onclick: () => { role = 't'; draw(); } }, '🧑‍🏫 교사')),
      role === 's' ? [h('label', { class: 'lbl' }, '학번'), sid] : null,
      h('label', { class: 'lbl' }, role === 't' ? '교사 비밀번호' : '비밀번호'), pin, role === 't' ? h('p', { class: 'small muted' }, '🧪 테스트 안내: 아래 비밀번호를 입력해 주세요 → ', h('b', null, 'test1234!@#$')) : h('p', { class: 'small muted' }, '🧪 테스트 안내: 학번은 ', h('b', null, '1101 ~ 1122'), ' 중 하나, 비밀번호는 모두 ', h('b', null, 'test'), ' 를 입력해 주세요.'), msg,
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '14px' }, type: 'submit' }, '입장하기 ✨'),
      h('p', { class: 'muted small' }, '🔒 학번과 점수는 암호화되어 저장되고, 학교 이름은 어디에도 기록되지 않아요.'),
      info.demo ? h('div', { class: 'note' }, h('b', null, '🧪 체험 모드'), ' — 가상 학생 23명으로 둘러볼 수 있어요.',
        h('div', { class: 'demo-chips' }, h('button', { type: 'button', class: 'chip', onclick: () => go('demo', { role: 't' }) }, '🧑‍🏫 교사로 입장'), (info.sids || []).map(s => h('button', { type: 'button', class: 'chip', onclick: () => go('demo', { role: 's', sid: s }) }, s)))) : null);
  }
  draw();
  mount(app, h('div', { class: 'hero' }, h('div', { class: 'login' },
    h('div', { class: 'hero-copy' },
      h('h1', null, h('span', { class: 'grad' }, '한 학기 수행평가'), h('br'), '링크 하나로 끝!'),
      h('p', { class: 'muted' }, '활동지 만들기부터 이탈 감지, AI 채점, 팀 프로젝트, 세특 정리까지. 선생님도 학생도 한 곳에서.'),
      h('div', { class: 'floaters' }, h('span', { class: 'floater' }, '🧮 문제 풀이'), h('span', { class: 'floater' }, '🤖 AI 활용 보고서'), h('span', { class: 'floater' }, '🚀 팀 프로젝트'))),
    form)));
}
async function forcePinChange() {
  // 비밀번호를 바꿀 때는 입력하는 글자가 그대로 보이게 한다(오타 방지). 로그인 칸은 기존대로 가린다.
  const o = h('input', { class: 'input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), n = h('input', { class: 'input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const err = h('p', { class: 'bad small' });
  await modal({
    title: '🔑 새 비밀번호를 정해요', dismissable: false, body: [h('p', { class: 'muted' }, '처음 로그인했어요. 나만 아는 비밀번호로 바꿔 주세요. (6자 이상, 영문+숫자)'), h('label', { class: 'lbl' }, '지금 비밀번호'), o, h('label', { class: 'lbl' }, '새 비밀번호'), n, err],
    actions: [{ label: '바꾸기', kind: 'primary', onClick: async () => { try { await rpc('pinChange', { oldPin: o.value, newPin: n.value }); toast('비밀번호를 바꿨어요 👍', 'ok'); } catch (e) { err.textContent = e.message; return false; } } }]
  });
}

// ── 라우터 ──
const ID = /^[\w-]{1,40}$/;
async function route() {
  if (cleanup) { try { cleanup(); } catch (e) { } cleanup = null; }
  if (!S.user) return loginView();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/').filter(Boolean);
  const isT = S.user.role === 't';
  // 실시간 감시판: 상단 메뉴 없이 별도 창 전용 화면
  if (isT && (parts[0] === 'live' || parts[0] === 'livet') && parts[1] && ID.test(parts[1])) {
    const lroot = h('main', { class: 'live' }, loadingEl()); document.documentElement.classList.add('live-mode'); mount(app, lroot);
    try { const c = parts[0] === 'livet' ? (await import('./t-teamlive.js')).teamLiveView(lroot, parts[1], parts[2]) : (await import('./t-live.js')).liveView(lroot, parts[1], parts[2]); if (typeof c === 'function') cleanup = c; } catch (e) { mount(lroot, h('p', { class: 'live-err' }, e.message)); }
    return;
  }
  document.documentElement.classList.remove('live-mode');
  const root = h('main', { class: 'page' + (isT ? ' wide' : '') }, loadingEl());
  shell(root, parts);
  window.scrollTo(0, 0);
  try {
    let mod, fn, args = [];
    const id = parts[1] && ID.test(parts[1]) ? parts[1] : null;
    if (isT) {
      if (parts[0] === 'roster') { mod = await import('./teacher.js'); fn = mod.rosterView; }
      else if (parts[0] === 'guide') { mod = await import('./teacher.js'); fn = mod.guideView; }
      else if (parts[0] === 'final') { mod = await import('./t-final.js'); fn = mod.finalView; }
      else if (parts[0] === 'absent') { mod = await import('./t-absent.js'); fn = mod.absentView; }
      else if (parts[0] === 'a' && id) { mod = await import('./t-assess.js'); fn = mod.assessView; args = [id, parts[2] || 'edit', parts[3]]; }
      else { mod = await import('./teacher.js'); fn = mod.homeView; }
    } else {
      if (parts[0] === 'a' && id) { mod = await import('./student.js'); fn = mod.attemptView; args = [id]; }
      else if (parts[0] === 'r' && id) { mod = await import('./student.js'); fn = mod.resultView; args = [id]; }
      else if (parts[0] === 'team' && id) { mod = await import('./team-student.js'); fn = mod.teamView; args = [id, parts[2]]; }
      else { mod = await import('./student.js'); fn = mod.homeView; }
    }
    const c = await fn(root, ...args);
    if (typeof c === 'function') cleanup = c;
  } catch (e) { mount(root, h('div', { class: 'card' }, h('h3', null, '😵 문제가 생겼어요'), h('p', null, e.message), h('a', { class: 'btn', href: '#/' }, '처음으로'))); }
}
function shell(root, parts) {
  const isT = S.user.role === 't';
  const items = isT ? [['', '대시보드'], ['roster', '학생 명단'], ['final', '성적·세특'], ['absent', '미참여 학생'], ['guide', '사용 안내']] : [['', '내 수행평가']];
  const nav = h('nav', { class: 'nav', 'aria-label': '메뉴' }, items.map(([k, l]) => h('a', { href: '#/' + k, class: (parts[0] || '') === k || (k === '' && ['a', 'r', 'team'].includes(parts[0])) ? 'on' : '' }, l)));
  const navM = h('nav', { class: 'nav-m', 'aria-label': '메뉴' }, items.map(([k, l]) => h('a', { href: '#/' + k, class: (parts[0] || '') === k ? 'on' : '' }, l)));
  const bar = h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/' }, h('span', { class: 'logo' }, '✓'), '수행평가'), nav, h('span', { class: 'spacer' }), navM,
    h('span', { class: 'badge info' }, isT ? '🧑‍🏫 교사' : '🎒 ' + S.user.sid + (S.user.clsLabel ? ' · ' + S.user.clsLabel : '')),
    h('button', { class: 'btn sm ghost', onclick: toggleTheme, 'aria-label': '밝기 바꾸기', title: '밝게/어둡게' }, '🌓'),
    h('button', { class: 'btn sm', onclick: logout }, '나가기'));
  mount(app, bar, root);
}
async function logout() { try { await rpc('logout'); } catch (e) { } clearSWR(); S.user = null; location.hash = ''; render(); }
function render() { route(); }
window.addEventListener('hashchange', () => { if (S.user) route(); });

// ⬆ 페이지가 길어지면 화면 오른쪽 아래에 '맨 위로' 버튼이 나타나요(모든 화면 공통)
(function topButton() {
  const b = h('button', { class: 'to-top', type: 'button', title: '맨 위로', 'aria-label': '맨 위로 이동', hidden: true, onclick: () => window.scrollTo({ top: 0, behavior: 'smooth' }) }, '↑', h('span', null, '맨 위'));
  document.body.append(b);
  const upd = () => { b.hidden = window.scrollY < 400; };
  window.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); upd();
})();
window.addEventListener('sh-logout', () => { clearSWR(); if (S.user) { S.user = null; toast('로그인이 만료되었어요. 다시 입장해 주세요.', 'bad'); render(); } });

// 자주 쓰는 화면 코드를 미리 받아 둔다(화면을 열 때 코드 내려받기를 기다리지 않게)
function preloadModules() {
  if (!S.user) return;
  const list = S.user.role === 't' ? ['./teacher.js', './t-assess.js', './t-team.js', './t-monitor.js', './t-final.js'] : ['./student.js', './team-student.js', './guard.js', './files.js'];
  const go = () => list.forEach((m, i) => setTimeout(() => import(m).catch(() => { }), i * 120));
  (window.requestIdleCallback || (f => setTimeout(f, 400)))(go);
}
(async function boot() {
  try { S.user = await rpc('me'); } catch (e) { S.user = null; }
  render(); preloadModules();
  if (S.user && S.user.role === 's' && S.user.mustChange) forcePinChange();
})();
