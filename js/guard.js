// 이탈 감지(시험 감독) 모듈
// - 생성형 AI 금지 구간에서만 켜지고, AI 허용 구간에서는 꺼졌다가 금지 구간으로 돌아오면 다시 켜집니다.
// - 브라우저가 알 수 있는 것: 탭 전환/최소화(hidden), 창 포커스 잃음(blur), 전체화면 해제, 복사·붙여넣기·우클릭·단축키.
// - 운영체제 알림 팝업은 웹페이지가 막을 수 없으므로 ① 1.5초 이내 포커스 이탈은 '참고(info)'로만 기록하고
//   ② 시작 전 점검(방해 금지 모드 켜기)을 요구하며 ③ 교사가 사건별로 면제·차감을 최종 결정합니다.
import { h, modal } from './ui.js';

export const GRACE_MS = 1500;
const BLOCK_KEYS = new Set(['c', 'v', 'x', 'p', 's', 'u', 'f', 'g', 'o']);

export function createGuard({ report, onFullscreenLost }) {
  let active = false, wantFs = true, blurTimer = null, blurAt = 0, hiddenAt = 0, bar = null, away = false;

  function post(type, detail, severity = 'violation', ms = 0) { if (active) report(type, detail || '', severity, ms); }

  const onVis = () => {
    if (!active) return;
    if (document.hidden) { hiddenAt = Date.now(); away = true; post('hidden', '다른 탭/창으로 이동'); }
    else { if (hiddenAt) { const ms = Date.now() - hiddenAt; post('hidden', '돌아옴 ' + Math.round(ms / 1000) + '초', 'info', ms); } hiddenAt = 0; away = false; }
  };
  const onBlur = () => {
    if (!active || document.hidden) return;
    blurAt = Date.now(); away = true;
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => { if (blurAt) post('blur', '창 포커스 이탈 1.5초 초과', 'violation', Date.now() - blurAt); }, GRACE_MS);
  };
  const onFocus = () => {
    if (!active) return;
    clearTimeout(blurTimer);
    if (blurAt) { const ms = Date.now() - blurAt; if (ms <= GRACE_MS) post('blur', '짧은 포커스 이탈(' + ms + 'ms) — 알림 팝업일 수 있음', 'info', ms); }
    blurAt = 0; if (!document.hidden) away = false;
  };
  const onFs = () => {
    if (!active || !wantFs) return;
    if (!document.fullscreenElement) { away = true; post('fullscreen_exit', '전체화면 해제'); onFullscreenLost && onFullscreenLost(); }
    else away = false;
  };
  const block = (type, label) => e => {
    if (!active) return;
    const t = e.target;
    e.preventDefault(); e.stopPropagation();
    let d = label;
    if (type === 'paste') { const n = ((e.clipboardData && e.clipboardData.getData('text')) || '').length; d = '붙여넣기 시도(' + n + '자)'; }
    post(type, d);
    flash(label + '은(는) 지금 쓸 수 없어요. 기록됩니다.');
  };
  const onKey = e => {
    if (!active) return;
    const k = (e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const bad = (mod && BLOCK_KEYS.has(k)) || k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || k === 'printscreen' || k === 'meta' || k === 'os' || (e.altKey && k === 'tab');
    if (bad) { e.preventDefault(); e.stopPropagation(); post('shortcut', '단축키 ' + (mod ? 'Ctrl+' : '') + e.key); flash('단축키는 쓸 수 없어요. 기록됩니다.'); }
  };
  const onOffline = () => post('offline', '인터넷 연결 끊김', 'info');
  const ev = [
    [document, 'visibilitychange', onVis], [window, 'blur', onBlur], [window, 'focus', onFocus], [document, 'fullscreenchange', onFs],
    [document, 'copy', block('copy', '복사')], [document, 'cut', block('cut', '잘라내기')], [document, 'paste', block('paste', '붙여넣기')],
    [document, 'drop', block('drop', '끌어다 놓기')], [document, 'contextmenu', block('contextmenu', '우클릭')],
    [document, 'dragstart', e => active && e.preventDefault()], [document, 'keydown', onKey], [window, 'offline', onOffline]
  ];
  ev.forEach(([t, n, f]) => t.addEventListener(n, f, true));

  function flash(msg) {
    if (!bar) return;
    bar.textContent = '⚠ ' + msg; bar.classList.add('warn');
    clearTimeout(flash.t); flash.t = setTimeout(() => { bar.textContent = '🔒 감독 중 — 이 화면 안에서만 작성해 주세요'; bar.classList.remove('warn'); }, 2600);
  }
  function showBar(on) {
    if (on && !bar) { bar = h('div', { class: 'guard-bar', role: 'status' }, '🔒 감독 중 — 이 화면 안에서만 작성해 주세요'); document.body.append(bar); }
    if (!on && bar) { bar.remove(); bar = null; }
  }
  async function enterFs() { try { if (!document.fullscreenElement) await Promise.race([document.documentElement.requestFullscreen({ navigationUI: 'hide' }), new Promise(r => setTimeout(r, 2500))]); /* 일부 브라우저·내장 창은 응답이 없어 시험이 멈추지 않게 2.5초만 기다림 */ } catch (e) { /* 허용 안 됨 */ } try { navigator.keyboard && navigator.keyboard.lock && navigator.keyboard.lock(['Escape']).catch(() => { }); } catch (e) { } }
  async function exitFs() { try { navigator.keyboard && navigator.keyboard.unlock && navigator.keyboard.unlock(); if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { } }

  return {
    // 금지 구간 시작: 전체화면 + 감지 켜기
    async activate({ fullscreen = true } = {}) {
      wantFs = fullscreen; active = false; away = false;
      if (fullscreen) await enterFs();
      active = true; showBar(true);
    },
    // AI 허용 구간: 감지를 끄고 전체화면도 풉니다
    async deactivate() { active = false; showBar(false); clearTimeout(blurTimer); blurAt = 0; away = false; await exitFs(); },
    get active() { return active; },
    get away() { return away || document.hidden || (active && wantFs && !document.fullscreenElement); },
    refullscreen: enterFs,
    destroy() { active = false; showBar(false); clearTimeout(blurTimer); ev.forEach(([t, n, f]) => t.removeEventListener(n, f, true)); exitFs(); }
  };
}

// 시작 전 점검(알림·팝업이 이탈로 잡히지 않게 준비)
export async function preflightCheck({ title, leaveDetect, hasAI, limitMin }) {
  const items = [
    '컴퓨터의 알림·방해 금지(집중 지원) 모드를 켰어요. (Windows: 설정 → 시스템 → 집중 지원 / Mac: 집중 모드)',
    '메신저·메일·채팅 등 알림이 뜨는 프로그램을 모두 닫았어요.',
    '시험 화면 밖의 다른 창과 탭은 모두 닫았어요.',
    '복사·붙여넣기, 다른 창 이동, 전체화면 해제는 기록되고 교사가 점수를 차감할 수 있다는 것을 알아요.'
  ];
  const checks = items.map(t => h('input', { type: 'checkbox' }));
  const startBtnState = { ok: false };
  const body = h('div', null,
    h('p', null, '「', title, '」을(를) 시작합니다.', limitMin ? ` 제한 시간은 ${limitMin}분이에요.` : ''),
    leaveDetect ? h('div', { class: 'note warn' }, '이 평가는 이탈 감지가 켜져 있어요. 시작하면 전체화면으로 바뀝니다.') : null,
    hasAI ? h('div', { class: 'note ok' }, '🤖 생성형 AI를 쓰는 구간에서는 감지가 꺼지고, 비밀번호는 선생님이 알려 주세요. 구간이 끝나면 다시 감지가 켜져요.') : null,
    leaveDetect ? h('div', { class: 'checks' }, items.map((t, i) => h('label', { class: 'chk' }, checks[i], t))) : null);
  const r = await modal({ title: '시작 전 점검', body, actions: [{ label: '아직 안 할래요', value: false }, { label: '시작하기 🚀', kind: 'primary', value: true, onClick: () => { if (leaveDetect && checks.some(c => !c.checked)) { body.append(h('p', { class: 'bad small' }, '모든 항목을 확인해 주세요.')); return false; } } }], wide: true, dismissable: false });
  return r === true;
}
