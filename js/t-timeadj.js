import { h, toast, modal, badge, fmtDur, loadingEl, mount, curCls, inCls } from './ui.js';
import { rpc } from './api.js';

const STATE = { none: '미시작', working: '작성 중', submitted: '제출' };

// 학생별 시험 시간 조정 창. preselect에 학번을 주면 그 학생이 미리 체크된다.
export async function timeAdjustDialog(aid, preselect = [], hooks = {}) {
  let d, picked = new Set(preselect), mode = 'add', closed = false;
  const body = h('div', null, loadingEl());
  const p = modal({ title: '⏱ 학생별 시험 시간 조정', body, wide: true, actions: [{ label: '닫기', kind: 'primary', value: true }] }).then(() => { closed = true; hooks.onClose && hooks.onClose(); });
  const minIn = h('input', { class: 'input', type: 'number', style: { width: '90px' }, value: 10, step: 5 });
  const reasonIn = h('input', { class: 'input', placeholder: '사유(선택) 예) 접속 장애, 학습 지원', maxlength: 100, style: { minWidth: '220px' } });
  const modeSel = h('select', { class: 'input', style: { width: 'auto' }, onchange: e => { mode = e.target.value; minIn.disabled = mode === 'clear'; minIn.value = mode === 'set' ? (d && d.baseMin) || 40 : mode === 'add' ? 10 : ''; hint.textContent = HINT[mode]; } },
    h('option', { value: 'add' }, '시간 더하기/빼기 (±분)'), h('option', { value: 'set' }, '총 시간으로 정하기 (분)'), h('option', { value: 'clear' }, '조정 없애기(기본 시간)'));
  const HINT = {
    add: '예) +10 → 기본 시간보다 10분 더 줘요. −5 → 5분 줄여요. 이미 시험 중인 학생에게는 바로 반영돼요.',
    set: '예) 60 → 이 학생의 총 시험 시간을 60분으로 정해요. 이미 시작했으면 시작 시각부터 계산해요.',
    clear: '이 학생에게 준 조정을 없애고 기본 시간으로 돌려요.'
  };
  const hint = h('div', { class: 'muted small' }, HINT.add);
  async function load() {
    try { d = await rpc('timeAdjList', { aid }); draw(); } catch (e) { mount(body, h('p', { class: 'bad' }, e.message)); }
  }
  function draw() {
    const rows = d.rows.filter(r => inCls(r.sid, curCls(d.rows.map(x => x.sid))));
    const all = h('input', { type: 'checkbox', title: '보이는 학생 모두 선택', checked: rows.length && rows.every(r => picked.has(r.sid)), onchange: e => { rows.forEach(r => e.target.checked ? picked.add(r.sid) : picked.delete(r.sid)); draw(); } });
    const tbl = h('div', { class: 'tbl-wrap', style: { maxHeight: '42vh', overflow: 'auto' } }, h('table', null,
      h('thead', null, h('tr', null, [all, '학번', '상태', '기본 시간', '조정', '적용 시간', '남은 시간'].map(x => h('th', null, x)))),
      h('tbody', null, rows.map(r => h('tr', { class: picked.has(r.sid) ? 'row-pick' : '' },
        h('td', null, h('input', { type: 'checkbox', checked: picked.has(r.sid), onchange: e => { e.target.checked ? picked.add(r.sid) : picked.delete(r.sid); upd(); } })),
        h('td', null, r.sid), h('td', null, STATE[r.status] || r.status),
        h('td', { class: 'num' }, r.baseMin ? r.baseMin + '분' : '제한 없음'),
        h('td', null, r.adj && r.adj.mode ? [badge(r.adj.mode === 'add' ? (r.adj.min > 0 ? '+' : '') + r.adj.min + '분' : '총 ' + r.adj.min + '분', 'warn'), r.adj.reason ? h('span', { class: 'muted small', title: r.adj.reason }, ' ' + r.adj.reason.slice(0, 18)) : ''] : '-'),
        h('td', { class: 'num' }, r.limitMin ? h('b', null, r.limitMin + '분') : '제한 없음', r.status === 'submitted' && r.adj && r.adj.mode && r.limitMin === r.baseMin ? h('div', { class: 'muted small' }, '제출 후라 반영 안 됨') : null),
        h('td', { class: 'num' }, r.status === 'working' && r.remainSec != null ? fmtDur(r.remainSec) : '-'))))));
    const cnt = h('b', null, picked.size + '명 선택');
    function upd() { cnt.textContent = picked.size + '명 선택'; all.checked = rows.length && rows.every(r => picked.has(r.sid)); }
    const apply = h('button', { class: 'btn primary', onclick: async () => {
      if (!picked.size) return toast('시간을 조정할 학생을 먼저 체크해 주세요.', 'bad');
      apply.disabled = true;
      try {
        const r = await rpc('timeAdjust', { aid, sids: [...picked], mode, min: mode === 'clear' ? undefined : Number(minIn.value), reason: reasonIn.value });
        const bad = r.results.filter(x => x.why);
        toast(r.results.length + '명의 시간을 조정했어요' + (bad.length ? ' (' + bad.length + '명 일부 제외: ' + bad[0].sid + ' ' + bad[0].why + ')' : ''), bad.length ? 'warn' : 'ok');
        picked.clear(); await load(); hooks.onChange && hooks.onChange();
      } catch (e) { toast(e.message, 'bad'); } finally { apply.disabled = false; }
    } }, '⏱ 선택한 학생에게 적용');
    mount(body,
      h('p', { class: 'muted small', style: { marginTop: 0 } }, d.title + ' · 학생을 체크하고 아래에서 조정 방식과 분을 정해 적용하세요. 시험 중인 학생의 화면에는 새 마감 시각이 자동으로 반영돼요. 제출을 마친 학생은 바꿀 수 없어요.'),
      tbl,
      h('div', { class: 'row', style: { marginTop: '12px', flexWrap: 'wrap', gap: '8px' } }, cnt, modeSel, minIn, h('span', null, '분'), reasonIn, apply),
      hint);
  }
  await load();
  await p;
}
