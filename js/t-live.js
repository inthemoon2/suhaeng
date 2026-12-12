// 실시간 감시판: 별도 창(#/live/<수행평가id>)에서 학생별 이탈·복사/붙여넣기·제출 상태를 카드로 한눈에 봅니다.
import { h, mount, toast, promptBox, fmtDur, fmtTime, loadingEl, classBar, curCls, inCls } from './ui.js';
import { timeAdjustDialog } from './t-timeadj.js';
import { rpc } from './api.js';
import { studentModal } from './t-monitor.js';

export function liveView(root, aid, clsParam) {
  if (/^\d{2}$/.test(clsParam || '')) { try { sessionStorage.setItem('sh_cls', clsParam); } catch (e) { } }
  let timer = null, dead = false, last = null, skew = 0, filter = 'all', sound = false, modalOpen = false, bar = null;
  const prevCount = {};
  const grid = h('div', { class: 'live-grid' }, loadingEl());
  const head = h('div', { class: 'live-head' });
  const note = h('div', { class: 'live-note' });
  mount(root, head, note, grid);
  let audio = null;
  function beep() {
    if (!sound) return;
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = .06; o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + .18); } catch (e) { /* 소리 불가 */ }
  }
  async function load() {
    try {
      last = await rpc('monitorGet', { aid }); skew = last.now - Date.now();
      let fresh = false;
      for (const r of last.rows) { const n = (r.leaveN || 0) + (r.pasteN || 0) + (r.otherN || 0); if (prevCount[r.sid] != null && n > prevCount[r.sid]) fresh = true; prevCount[r.sid] = n; }
      if (fresh) beep();
      draw();
    } catch (e) { if (!dead) mount(grid, h('p', { class: 'live-err' }, e.message)); }
  }
  const stateOf = r => r.status === 'none' ? 'none' : r.status === 'submitted' ? 'done' : r.away ? 'away' : 'work';
  async function deduct(sid, delta) {
    try { await rpc('deductManual', { aid, sid, delta, reason: delta > 0 ? '감시판 수동 차감' : '차감 되돌림' }); toast(sid + (delta > 0 ? ' −' + delta + '점 차감' : ' 차감 되돌림'), 'ok'); load(); }
    catch (e) { toast(e.message, 'bad'); }
  }
  async function minus(sid) {
    let u = last.unit;
    if (!u) {
      const v = await promptBox('차감할 점수', { type: 'number', title: sid + ' 점수 차감', hint: '이 수행평가의 차감 단위가 아직 설정되지 않았어요. 평가계획안 기준으로 정한 점수를 입력하세요. (설정 화면에서 단위를 정해 두면 한 번에 차감돼요)' });
      u = Number(v); if (!v || !isFinite(u) || u <= 0) return;
    }
    deduct(sid, u);
  }
  function draw() {
    const all = last.rows.map(r => r.sid);
    if (!bar) bar = classBar(all, () => draw()); else bar.redraw();
    const cur = curCls(all);
    const rows = last.rows.filter(r => inCls(r.sid, cur));
    const cnt = f => rows.filter(f).length;
    const awayN = cnt(r => stateOf(r) === 'away'), pasteN = cnt(r => r.pasteN > 0), leaveN = cnt(r => r.leaveN > 0);
    const F = [['all', '전체 ' + rows.length], ['work', '작성 중 ' + cnt(r => r.status === 'working')], ['away', '이탈 중 ' + awayN], ['leave', '이탈 기록 ' + leaveN], ['paste', '복붙 기록 ' + pasteN], ['done', '제출 ' + cnt(r => r.status === 'submitted')]];
    mount(head,
      h('div', { class: 'live-title' }, h('b', null, '🖥 ' + last.title), h('span', { class: 'live-sub' }, '갱신 ' + fmtTime(Date.now()) + ' · 3초마다 자동')),
      bar,
      h('div', { class: 'live-filters' }, F.map(([k, l]) => h('button', { class: 'live-chip' + (filter === k ? ' on' : '') + (k === 'away' && awayN ? ' hot' : ''), onclick: () => { filter = k; draw(); } }, l)),
        h('button', { class: 'live-chip' + (sound ? ' on' : ''), onclick: () => { sound = !sound; if (sound) beep(); draw(); }, title: '새 이탈·복붙이 생기면 소리' }, sound ? '🔔 알림음 켬' : '🔕 알림음 끔')));
    mount(note, !last.leaveDetect ? h('span', null, '⚠ 이 수행평가는 이탈 감지가 꺼져 있어요.') : null,
      last.unit ? h('span', null, '이탈 1건 차감 단위: −' + last.unit + '점' + (last.deductReason ? ' (근거: ' + last.deductReason.slice(0, 60) + ')' : '')) : h('span', { class: 'warn' }, '⚠ 차감 단위가 아직 정해지지 않았어요. 평가계획안을 올리고 설정에서 정하세요. (지금은 − 를 누를 때 점수를 직접 입력해요)'),
      h('span', null, '카드의 학번을 누르면 학생 화면을 볼 수 있어요.'));
    const show = rows.filter(r => filter === 'all' || (filter === 'work' && r.status === 'working') || (filter === 'away' && stateOf(r) === 'away') || (filter === 'leave' && r.leaveN > 0) || (filter === 'paste' && r.pasteN > 0) || (filter === 'done' && r.status === 'submitted'));
    mount(grid, show.length ? show.map(card) : h('p', { class: 'live-empty' }, '해당하는 학생이 없어요.'));
  }
  function card(r) {
    const st = stateOf(r), now = Date.now() + skew;
    const awaySec = (r.awaySec || 0) + (st === 'away' ? 0 : 0);
    const total = (r.leaveN || 0), pastes = r.pasteN || 0;
    const cls = 'lcard ' + st + (pastes ? ' pasted' : '') + (total && st !== 'away' ? ' left' : '');
    const stateText = st === 'none' ? '미시작' : st === 'done' ? '✓ 제출 완료' : st === 'away' ? '⚠ 지금 이탈 중' : '✎ 작성 중';
    const remain = st === 'done' ? '⏱ 시험 시간 종료' : st === 'none' ? '' : r.remainSec != null ? '⏱ 남은 시험 시간 ' + fmtDur(Math.max(0, r.remainSec - Math.round((now - last.now) / 1000))) : '⏱ 진행 ' + fmtDur((now - r.startedAt) / 1000);
    return h('div', { class: cls },
      h('button', { class: 'lcard-sid', onclick: () => { if (st === 'none') return; modalOpen = true; studentModal(aid, r.sid, { onChange: load, onClose: () => { modalOpen = false; } }); }, title: st === 'none' ? '' : '클릭하면 학생이 작성 중인 화면을 봐요' }, r.sid),
      st === 'none' ? h('div', { class: 'lcard-none' }, '대기') : [
        h('div', { class: 'lcard-big' }, h('span', { class: 'n' }, total), h('span', { class: 'u' }, '회'), r.deduct ? h('span', { class: 'cut', title: '누적 차감' }, '−' + r.deduct) : null),
        h('div', { class: 'lcard-label' }, '이탈'),
        h('div', { class: 'lcard-time' }, fmtDur(awaySec).padStart(5, '0')),
        h('div', { class: 'lcard-paste' + (pastes ? ' on' : '') }, '📋 복사·붙여넣기 ', h('b', null, pastes + '회')),
        h('div', { class: 'lcard-state' }, stateText),
        h('div', { class: 'lcard-remain' }, remain),
        h('div', { class: 'lcard-btns' }, r.status !== 'submitted' ? h('button', { class: 'lcard-time', title: '이 학생의 시험 시간 조정', onclick: () => { modalOpen = true; timeAdjustDialog(aid, [r.sid], { onChange: load, onClose: () => { modalOpen = false; load(); } }); } }, '⏱') : null, ...(r.status === 'working' || r.status === 'submitted' ? [h('button', { class: 'lcard-minus', title: '차감 (' + (last.unit ? '−' + last.unit + '점' : '점수 입력') + ')', onclick: () => minus(r.sid) }, '−'), r.deduct ? h('button', { class: 'lcard-plus', title: '차감 되돌리기', onclick: () => deduct(r.sid, -(last.unit || 1)) }, '+') : null] : []))]);
  }
  load(); timer = setInterval(() => { if (!dead && !modalOpen) load(); }, 3000);
  return () => { dead = true; clearInterval(timer); };
}
